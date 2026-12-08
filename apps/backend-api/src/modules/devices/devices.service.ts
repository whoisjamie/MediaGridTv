import { jwtVerify, SignJWT } from "jose";
import { AppError } from "@mediagrid/backend-core";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  DeviceAlreadyRevokedError,
  DeviceEnrollmentAlreadyReviewedError,
  DeviceEnrollmentNotFoundError,
  DeviceNotFoundError,
  InvalidDeviceAccessTokenError,
  InvalidDeviceBootstrapSecretError,
  InvalidDeviceRefreshTokenError,
} from "./devices.errors";
import { assertDeviceCanAuthenticate } from "./devices.policy";
import type {
  AdminDevicesRepository,
  DeviceEnrollmentsRepository,
  DevicesRepository,
} from "./devices.repository";
import type {
  DeviceAuthResponse,
  DeviceEnrollmentRecord,
  DeviceEnrollmentListFilters,
  DeviceListFilters,
  DeviceRegistrationInput,
  DeviceRegistrationResult,
  DeviceTokenConfig,
  PublicDevice,
  PublicDeviceEnrollment,
  RegisteredDevice,
  AdminUpdateDeviceInput,
  AdminRevokeDeviceInput,
} from "./devices.types";

type DeviceAuditLogger = {
  createAuditLog(input: {
    adminUserId?: string;
    action: string;
    entityType: string;
    entityId?: string;
    beforeData?: unknown;
    afterData?: unknown;
    ipAddress?: string;
    requestId?: string;
  }): Promise<void>;
};

export class DevicesService {
  private readonly accessSecret: Uint8Array;

  constructor(
    private readonly devicesRepository: DevicesRepository,
    private readonly tokenConfig: DeviceTokenConfig,
    private readonly auditLogger?: DeviceAuditLogger,
  ) {
    this.accessSecret = new TextEncoder().encode(tokenConfig.accessSecret);
  }

  async register(
    bootstrapSecret: string,
    input: DeviceRegistrationInput,
    metadata: { requestIpAddress?: string } = {},
  ): Promise<DeviceRegistrationResult> {
    if (!secretsEqual(bootstrapSecret, this.tokenConfig.bootstrapSecret)) {
      throw new InvalidDeviceBootstrapSecretError();
    }

    const existingDevice = await this.devicesRepository.findByUuid(input.deviceUuid);

    if (existingDevice) {
      assertDeviceCanAuthenticate(existingDevice);
      const refreshToken = createRefreshToken();
      const now = new Date();
      const nextDevice = await this.devicesRepository.rotateCredential(
        existingDevice.id,
        hashDeviceRefreshToken(refreshToken),
        addSeconds(now, this.tokenConfig.refreshTokenTtlSeconds),
      );

      return {
        type: "authenticated",
        auth: await this.toAuthResponse(nextDevice, refreshToken),
      };
    }

    if (this.tokenConfig.enrollmentMode === "approval_required") {
      const enrollment = await this.getDeviceEnrollmentsRepository().upsertPendingEnrollment({
        ...input,
        requestIpAddress: metadata.requestIpAddress,
        now: new Date(),
      });

      return {
        type: "pending",
        enrollment: toPublicEnrollment(enrollment),
      };
    }

    const now = new Date();
    const refreshToken = createRefreshToken();
    const device = await this.devicesRepository.registerOrUpdate({
      ...input,
      credentialHash: hashDeviceRefreshToken(refreshToken),
      credentialExpiresAt: addSeconds(now, this.tokenConfig.refreshTokenTtlSeconds),
      now,
    });

    assertDeviceCanAuthenticate(device);

    return {
      type: "authenticated",
      auth: await this.toAuthResponse(device, refreshToken),
    };
  }

  async refresh(deviceUuid: string, refreshToken: string): Promise<DeviceAuthResponse> {
    const device = await this.devicesRepository.findByUuid(deviceUuid);

    if (!device || !device.credentialHash || !device.credentialExpiresAt) {
      throw new InvalidDeviceRefreshTokenError();
    }

    assertDeviceCanAuthenticate(device);

    const now = new Date();

    if (
      device.credentialExpiresAt.getTime() <= now.getTime() ||
      !secretsEqual(hashDeviceRefreshToken(refreshToken), device.credentialHash)
    ) {
      throw new InvalidDeviceRefreshTokenError();
    }

    const nextRefreshToken = createRefreshToken();
    const nextDevice = await this.devicesRepository.rotateCredential(
      device.id,
      hashDeviceRefreshToken(nextRefreshToken),
      addSeconds(now, this.tokenConfig.refreshTokenTtlSeconds),
    );

    return this.toAuthResponse(nextDevice, nextRefreshToken);
  }

  async getAuthenticatedDevice(accessToken: string): Promise<PublicDevice> {
    const verifiedToken = await this.verifyAccessToken(accessToken);
    const device = await this.devicesRepository.findActiveById(verifiedToken.deviceId);

    if (
      !device ||
      device.deviceUuid !== verifiedToken.deviceUuid ||
      device.credentialVersion !== verifiedToken.credentialVersion
    ) {
      throw new InvalidDeviceAccessTokenError();
    }

    assertDeviceCanAuthenticate(device);

    return toPublicDevice(device);
  }

  async markOnline(deviceId: string, now = new Date()): Promise<void> {
    await this.devicesRepository.setPresence(deviceId, "ONLINE", now);
  }

  async markOffline(deviceId: string, now = new Date()): Promise<void> {
    await this.devicesRepository.setPresence(deviceId, "OFFLINE", now);
  }

  async listAdminDevices(input: Partial<DeviceListFilters> = {}) {
    const page = input.page ?? 1;
    const limit = input.limit ?? 50;
    const result = await this.getAdminDevicesRepository().listAdminDevices({
      page,
      limit,
      status: input.status,
      platform: input.platform,
      search: input.search,
    });

    return {
      devices: result.devices.map(toAdminDeviceResponse),
      pagination: {
        page,
        limit,
        totalItems: result.totalItems,
        totalPages: result.totalItems === 0 ? 0 : Math.ceil(result.totalItems / limit),
      },
    };
  }

  async getAdminDevice(deviceId: string) {
    const device = await this.getAdminDevicesRepository().findAdminDeviceById(deviceId);

    if (!device) {
      throw new DeviceNotFoundError();
    }

    return toAdminDeviceResponse(device);
  }

  async updateAdminDevice(deviceId: string, input: AdminUpdateDeviceInput) {
    const currentDevice = await this.getAdminDevicesRepository().findAdminDeviceById(deviceId);

    if (!currentDevice) {
      throw new DeviceNotFoundError();
    }

    if (currentDevice.revokedAt) {
      throw new DeviceAlreadyRevokedError();
    }

    const change = await this.getAdminDevicesRepository().updateAdminDevice(deviceId, input);

    if (!change) {
      throw new DeviceNotFoundError();
    }

    await this.auditLogger?.createAuditLog({
      adminUserId: input.adminUserId,
      action: "DEVICE_UPDATED",
      entityType: "Device",
      entityId: deviceId,
      beforeData: toAdminDeviceResponse(change.before),
      afterData: toAdminDeviceResponse(change.after),
      ipAddress: input.ipAddress,
      requestId: input.requestId,
    });

    return toAdminDeviceResponse(change.after);
  }

  async revokeAdminDevice(deviceId: string, input: AdminRevokeDeviceInput) {
    const currentDevice = await this.getAdminDevicesRepository().findAdminDeviceById(deviceId);

    if (!currentDevice) {
      throw new DeviceNotFoundError();
    }

    if (currentDevice.revokedAt) {
      throw new DeviceAlreadyRevokedError();
    }

    const change = await this.getAdminDevicesRepository().revokeAdminDevice(deviceId, new Date());

    if (!change) {
      throw new DeviceNotFoundError();
    }

    await this.auditLogger?.createAuditLog({
      adminUserId: input.adminUserId,
      action: "DEVICE_REVOKED",
      entityType: "Device",
      entityId: deviceId,
      beforeData: toAdminDeviceResponse(change.before),
      afterData: toAdminDeviceResponse(change.after),
      ipAddress: input.ipAddress,
      requestId: input.requestId,
    });

    return toAdminDeviceResponse(change.after);
  }

  async deleteAdminDevice(deviceId: string, input: AdminRevokeDeviceInput) {
    // Unlike revoke/update, delete is valid for any status — including
    // REVOKED, since clearing out revoked devices is the point.
    const deleted = await this.getAdminDevicesRepository().deleteAdminDevice(deviceId);

    if (!deleted) {
      throw new DeviceNotFoundError();
    }

    await this.auditLogger?.createAuditLog({
      adminUserId: input.adminUserId,
      action: "DEVICE_DELETED",
      entityType: "Device",
      entityId: deviceId,
      beforeData: toAdminDeviceResponse(deleted),
      ipAddress: input.ipAddress,
      requestId: input.requestId,
    });

    return toAdminDeviceResponse(deleted);
  }

  async clearRevokedAdminDevices(input: AdminRevokeDeviceInput) {
    const deviceIds = await this.getAdminDevicesRepository().listRevokedAdminDeviceIds();
    const devices: ReturnType<typeof toAdminDeviceResponse>[] = [];

    for (const deviceId of deviceIds) {
      try {
        devices.push(await this.deleteAdminDevice(deviceId, input));
      } catch (error) {
        // A device deleted concurrently is already the desired outcome.
        if (!(error instanceof DeviceNotFoundError)) {
          throw error;
        }
      }
    }

    return {
      deletedCount: devices.length,
      devices,
    };
  }

  async listDeviceEnrollments(input: Partial<DeviceEnrollmentListFilters> = {}) {
    const page = input.page ?? 1;
    const limit = input.limit ?? 50;
    const result = await this.getDeviceEnrollmentsRepository().listDeviceEnrollments({
      page,
      limit,
      status: input.status,
      platform: input.platform,
    });

    return {
      enrollments: result.enrollments.map(toPublicEnrollment),
      pagination: {
        page,
        limit,
        totalItems: result.totalItems,
        totalPages: result.totalItems === 0 ? 0 : Math.ceil(result.totalItems / limit),
      },
    };
  }

  async approveDeviceEnrollment(
    enrollmentId: string,
    input: AdminRevokeDeviceInput,
  ): Promise<{
    enrollment: ReturnType<typeof toPublicEnrollment>;
    device: ReturnType<typeof toAdminDeviceResponse>;
  }> {
    const enrollmentRepository = this.getDeviceEnrollmentsRepository();
    const enrollment = await enrollmentRepository.findDeviceEnrollmentById(enrollmentId);

    if (!enrollment) {
      throw new DeviceEnrollmentNotFoundError();
    }

    if (enrollment.status !== "PENDING") {
      throw new DeviceEnrollmentAlreadyReviewedError();
    }

    const currentDevice = await this.devicesRepository.findByUuid(enrollment.deviceUuid);

    if (currentDevice?.revokedAt || currentDevice?.status === "REVOKED") {
      throw new DeviceAlreadyRevokedError();
    }

    const approval = await enrollmentRepository.approveDeviceEnrollment({
      enrollmentId,
      reviewedByAdminUserId: input.adminUserId,
      reviewedAt: new Date(),
    });

    if (!approval) {
      throw new DeviceEnrollmentNotFoundError();
    }

    await this.auditLogger?.createAuditLog({
      adminUserId: input.adminUserId,
      action: "DEVICE_ENROLLMENT_APPROVED",
      entityType: "DeviceEnrollmentRequest",
      entityId: enrollmentId,
      beforeData: toPublicEnrollment(enrollment),
      afterData: toPublicEnrollment(approval.enrollment),
      ipAddress: input.ipAddress,
      requestId: input.requestId,
    });

    return {
      enrollment: toPublicEnrollment(approval.enrollment),
      device: toAdminDeviceResponse(approval.device),
    };
  }

  async rejectDeviceEnrollment(
    enrollmentId: string,
    input: AdminRevokeDeviceInput & { rejectionReason?: string },
  ): Promise<ReturnType<typeof toPublicEnrollment>> {
    const enrollmentRepository = this.getDeviceEnrollmentsRepository();
    const enrollment = await enrollmentRepository.findDeviceEnrollmentById(enrollmentId);

    if (!enrollment) {
      throw new DeviceEnrollmentNotFoundError();
    }

    if (enrollment.status !== "PENDING") {
      throw new DeviceEnrollmentAlreadyReviewedError();
    }

    const rejectedEnrollment = await enrollmentRepository.rejectDeviceEnrollment({
      enrollmentId,
      reviewedByAdminUserId: input.adminUserId,
      reviewedAt: new Date(),
      rejectionReason: input.rejectionReason,
    });

    if (!rejectedEnrollment) {
      throw new DeviceEnrollmentNotFoundError();
    }

    await this.auditLogger?.createAuditLog({
      adminUserId: input.adminUserId,
      action: "DEVICE_ENROLLMENT_REJECTED",
      entityType: "DeviceEnrollmentRequest",
      entityId: enrollmentId,
      beforeData: toPublicEnrollment(enrollment),
      afterData: toPublicEnrollment(rejectedEnrollment),
      ipAddress: input.ipAddress,
      requestId: input.requestId,
    });

    return toPublicEnrollment(rejectedEnrollment);
  }

  private getAdminDevicesRepository(): AdminDevicesRepository {
    const maybeAdminRepository = this.devicesRepository as Partial<AdminDevicesRepository>;

    if (
      !maybeAdminRepository.listAdminDevices ||
      !maybeAdminRepository.findAdminDeviceById ||
      !maybeAdminRepository.updateAdminDevice ||
      !maybeAdminRepository.revokeAdminDevice ||
      !maybeAdminRepository.deleteAdminDevice ||
      !maybeAdminRepository.listRevokedAdminDeviceIds
    ) {
      throw new AppError(
        "DEVICE_ADMIN_REPOSITORY_UNAVAILABLE",
        "Device admin repository is not configured.",
        500,
      );
    }

    return maybeAdminRepository as AdminDevicesRepository;
  }

  private getDeviceEnrollmentsRepository(): DeviceEnrollmentsRepository {
    const maybeEnrollmentRepository = this
      .devicesRepository as Partial<DeviceEnrollmentsRepository>;

    if (
      !maybeEnrollmentRepository.upsertPendingEnrollment ||
      !maybeEnrollmentRepository.listDeviceEnrollments ||
      !maybeEnrollmentRepository.findDeviceEnrollmentById ||
      !maybeEnrollmentRepository.approveDeviceEnrollment ||
      !maybeEnrollmentRepository.rejectDeviceEnrollment
    ) {
      throw new AppError(
        "DEVICE_ENROLLMENT_REPOSITORY_UNAVAILABLE",
        "Device enrollment repository is not configured.",
        500,
      );
    }

    return maybeEnrollmentRepository as DeviceEnrollmentsRepository;
  }

  private async toAuthResponse(
    device: RegisteredDevice,
    refreshToken: string,
  ): Promise<DeviceAuthResponse> {
    return {
      device: toPublicDevice(device),
      tokens: {
        accessToken: await this.createAccessToken(device),
        refreshToken,
        expiresIn: this.tokenConfig.accessTokenTtlSeconds,
      },
    };
  }

  private async createAccessToken(device: RegisteredDevice): Promise<string> {
    return new SignJWT({
      deviceUuid: device.deviceUuid,
      platform: device.platform,
      credentialVersion: device.credentialVersion,
    })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(device.id)
      .setIssuedAt()
      .setIssuer(this.tokenConfig.issuer)
      .setAudience(this.tokenConfig.audience)
      .setExpirationTime(`${this.tokenConfig.accessTokenTtlSeconds}s`)
      .sign(this.accessSecret);
  }

  private async verifyAccessToken(accessToken: string): Promise<{
    deviceId: string;
    deviceUuid: string;
    credentialVersion: number;
  }> {
    try {
      const { payload } = await jwtVerify(accessToken, this.accessSecret, {
        issuer: this.tokenConfig.issuer,
        audience: this.tokenConfig.audience,
      });

      if (
        typeof payload.sub !== "string" ||
        typeof payload.deviceUuid !== "string" ||
        typeof payload.credentialVersion !== "number"
      ) {
        throw new InvalidDeviceAccessTokenError();
      }

      return {
        deviceId: payload.sub,
        deviceUuid: payload.deviceUuid,
        credentialVersion: payload.credentialVersion,
      };
    } catch (error) {
      if (error instanceof InvalidDeviceAccessTokenError) {
        throw error;
      }

      throw new InvalidDeviceAccessTokenError();
    }
  }
}

export function hashDeviceRefreshToken(refreshToken: string): string {
  return createHash("sha256").update(refreshToken).digest("hex");
}

function createRefreshToken(): string {
  return randomBytes(48).toString("base64url");
}

function addSeconds(date: Date, seconds: number): Date {
  return new Date(date.getTime() + seconds * 1000);
}

function toPublicDevice(device: RegisteredDevice): PublicDevice {
  return {
    id: device.id,
    deviceUuid: device.deviceUuid,
    platform: device.platform,
    status: device.status,
    credentialVersion: device.credentialVersion,
    remoteConfigurationVersion: device.remoteConfigurationVersion,
  };
}

function toAdminDeviceResponse(device: {
  id: string;
  deviceUuid: string;
  name: string | null;
  platform: string;
  manufacturer: string | null;
  model: string | null;
  osVersion: string | null;
  appVersion: string | null;
  appVersionCode: number | null;
  status: string;
  capabilities: unknown;
  credentialVersion: number;
  remoteConfigurationVersion: number;
  lastSeenAt: Date | null;
  registeredAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: device.id,
    deviceUuid: device.deviceUuid,
    name: device.name,
    platform: device.platform,
    manufacturer: device.manufacturer,
    model: device.model,
    osVersion: device.osVersion,
    appVersion: device.appVersion,
    appVersionCode: device.appVersionCode,
    status: device.status,
    capabilities: device.capabilities ?? null,
    credentialVersion: device.credentialVersion,
    remoteConfigurationVersion: device.remoteConfigurationVersion,
    lastSeenAt: device.lastSeenAt?.toISOString() ?? null,
    registeredAt: device.registeredAt.toISOString(),
    revokedAt: device.revokedAt?.toISOString() ?? null,
    createdAt: device.createdAt.toISOString(),
    updatedAt: device.updatedAt.toISOString(),
  };
}

function toPublicEnrollment(deviceEnrollment: DeviceEnrollmentRecord): PublicDeviceEnrollment {
  return {
    id: deviceEnrollment.id,
    deviceUuid: deviceEnrollment.deviceUuid,
    platform: deviceEnrollment.platform,
    manufacturer: deviceEnrollment.manufacturer ?? null,
    model: deviceEnrollment.model ?? null,
    osVersion: deviceEnrollment.osVersion ?? null,
    appVersion: deviceEnrollment.appVersion ?? null,
    appVersionCode: deviceEnrollment.appVersionCode ?? null,
    status: deviceEnrollment.status,
    deviceId: deviceEnrollment.deviceId,
    reviewedByAdminUserId: deviceEnrollment.reviewedByAdminUserId,
    reviewedAt: deviceEnrollment.reviewedAt?.toISOString() ?? null,
    rejectionReason: deviceEnrollment.rejectionReason,
    lastRequestedAt: deviceEnrollment.lastRequestedAt.toISOString(),
    createdAt: deviceEnrollment.createdAt.toISOString(),
    updatedAt: deviceEnrollment.updatedAt.toISOString(),
  };
}

function secretsEqual(left: string, right: string): boolean {
  const leftHash = Buffer.from(createHash("sha256").update(left).digest("hex"));
  const rightHash = Buffer.from(createHash("sha256").update(right).digest("hex"));

  return timingSafeEqual(leftHash, rightHash);
}

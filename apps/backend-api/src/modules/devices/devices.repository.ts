import type { PrismaClient } from "@mediagrid/database";
import type {
  AdminDevice,
  AdminDeviceChangeResult,
  AdminUpdateDeviceInput,
  DeviceEnrollmentApprovalResult,
  DeviceEnrollmentListFilters,
  DeviceEnrollmentListResult,
  DeviceEnrollmentRecord,
  DeviceListFilters,
  DeviceListResult,
  DeviceRegistrationInput,
  RegisteredDevice,
} from "./devices.types";

export interface DevicesRepository {
  findByUuid(deviceUuid: string): Promise<RegisteredDevice | null>;
  findActiveById(deviceId: string): Promise<RegisteredDevice | null>;
  registerOrUpdate(
    input: DeviceRegistrationInput & {
      credentialHash: string;
      credentialExpiresAt: Date;
      now: Date;
    },
  ): Promise<RegisteredDevice>;
  rotateCredential(
    deviceId: string,
    credentialHash: string,
    credentialExpiresAt: Date,
  ): Promise<RegisteredDevice>;
  setPresence(deviceId: string, status: "ONLINE" | "OFFLINE", now: Date): Promise<void>;
}

export interface AdminDevicesRepository extends DevicesRepository {
  listAdminDevices(filters: DeviceListFilters): Promise<DeviceListResult>;
  findAdminDeviceById(deviceId: string): Promise<AdminDevice | null>;
  updateAdminDevice(
    deviceId: string,
    input: Pick<AdminUpdateDeviceInput, "name" | "status">,
  ): Promise<AdminDeviceChangeResult | null>;
  revokeAdminDevice(deviceId: string, revokedAt: Date): Promise<AdminDeviceChangeResult | null>;
  deleteAdminDevice(deviceId: string): Promise<AdminDevice | null>;
  listRevokedAdminDeviceIds(): Promise<string[]>;
}

export interface DeviceEnrollmentsRepository extends DevicesRepository {
  upsertPendingEnrollment(
    input: DeviceRegistrationInput & {
      requestIpAddress?: string;
      now: Date;
    },
  ): Promise<DeviceEnrollmentRecord>;
  listDeviceEnrollments(filters: DeviceEnrollmentListFilters): Promise<DeviceEnrollmentListResult>;
  findDeviceEnrollmentById(enrollmentId: string): Promise<DeviceEnrollmentRecord | null>;
  approveDeviceEnrollment(input: {
    enrollmentId: string;
    reviewedByAdminUserId: string;
    reviewedAt: Date;
  }): Promise<DeviceEnrollmentApprovalResult | null>;
  rejectDeviceEnrollment(input: {
    enrollmentId: string;
    reviewedByAdminUserId: string;
    reviewedAt: Date;
    rejectionReason?: string;
  }): Promise<DeviceEnrollmentRecord | null>;
}

export class PrismaDevicesRepository implements AdminDevicesRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findByUuid(deviceUuid: string): Promise<RegisteredDevice | null> {
    return this.prisma.device.findUnique({
      where: { deviceUuid },
      select: deviceSelect,
    });
  }

  async findActiveById(deviceId: string): Promise<RegisteredDevice | null> {
    return this.prisma.device.findFirst({
      where: {
        id: deviceId,
        revokedAt: null,
      },
      select: deviceSelect,
    });
  }

  async listAdminDevices(filters: DeviceListFilters): Promise<DeviceListResult> {
    const where = {
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.platform ? { platform: filters.platform } : {}),
      ...(filters.search
        ? {
            OR: [
              { name: { contains: filters.search, mode: "insensitive" as const } },
              { deviceUuid: { contains: filters.search, mode: "insensitive" as const } },
              { manufacturer: { contains: filters.search, mode: "insensitive" as const } },
              { model: { contains: filters.search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };
    const skip = (filters.page - 1) * filters.limit;
    const [devices, totalItems] = await this.prisma.$transaction([
      this.prisma.device.findMany({
        where,
        select: adminDeviceSelect,
        orderBy: [{ registeredAt: "desc" }, { id: "asc" }],
        skip,
        take: filters.limit,
      }),
      this.prisma.device.count({ where }),
    ]);

    return { devices, totalItems };
  }

  async findAdminDeviceById(deviceId: string): Promise<AdminDevice | null> {
    return this.prisma.device.findUnique({
      where: { id: deviceId },
      select: adminDeviceSelect,
    });
  }

  async registerOrUpdate(
    input: DeviceRegistrationInput & {
      credentialHash: string;
      credentialExpiresAt: Date;
      now: Date;
    },
  ): Promise<RegisteredDevice> {
    return this.prisma.device.upsert({
      where: { deviceUuid: input.deviceUuid },
      create: {
        deviceUuid: input.deviceUuid,
        platform: input.platform,
        manufacturer: input.manufacturer,
        model: input.model,
        osVersion: input.osVersion,
        appVersion: input.appVersion,
        appVersionCode: input.appVersionCode,
        capabilities:
          input.capabilities === undefined
            ? undefined
            : JSON.parse(JSON.stringify(input.capabilities)),
        credentialHash: input.credentialHash,
        credentialExpiresAt: input.credentialExpiresAt,
        credentialVersion: 1,
        status: "OFFLINE",
        lastSeenAt: input.now,
      },
      update: {
        platform: input.platform,
        manufacturer: input.manufacturer,
        model: input.model,
        osVersion: input.osVersion,
        appVersion: input.appVersion,
        appVersionCode: input.appVersionCode,
        capabilities:
          input.capabilities === undefined
            ? undefined
            : JSON.parse(JSON.stringify(input.capabilities)),
        credentialHash: input.credentialHash,
        credentialExpiresAt: input.credentialExpiresAt,
        credentialVersion: { increment: 1 },
        lastSeenAt: input.now,
      },
      select: deviceSelect,
    });
  }

  async rotateCredential(
    deviceId: string,
    credentialHash: string,
    credentialExpiresAt: Date,
  ): Promise<RegisteredDevice> {
    return this.prisma.device.update({
      where: { id: deviceId },
      data: {
        credentialHash,
        credentialExpiresAt,
        credentialVersion: { increment: 1 },
        lastSeenAt: new Date(),
      },
      select: deviceSelect,
    });
  }

  async setPresence(deviceId: string, status: "ONLINE" | "OFFLINE", now: Date): Promise<void> {
    // Presence must never resurrect a disabled or revoked device.
    await this.prisma.device.updateMany({
      where: { id: deviceId, status: { in: ["ONLINE", "OFFLINE"] } },
      data: { status, lastSeenAt: now },
    });
  }

  async upsertPendingEnrollment(
    input: DeviceRegistrationInput & {
      requestIpAddress?: string;
      now: Date;
    },
  ): Promise<DeviceEnrollmentRecord> {
    const data = {
      platform: input.platform,
      manufacturer: input.manufacturer,
      model: input.model,
      osVersion: input.osVersion,
      appVersion: input.appVersion,
      appVersionCode: input.appVersionCode,
      capabilities:
        input.capabilities === undefined
          ? undefined
          : JSON.parse(JSON.stringify(input.capabilities)),
      status: "PENDING" as const,
      deviceId: null,
      reviewedByAdminUserId: null,
      reviewedAt: null,
      rejectionReason: null,
      requestIpAddress: input.requestIpAddress,
      lastRequestedAt: input.now,
    };

    return this.prisma.deviceEnrollmentRequest.upsert({
      where: { deviceUuid: input.deviceUuid },
      create: {
        deviceUuid: input.deviceUuid,
        ...data,
      },
      update: data,
      select: deviceEnrollmentSelect,
    });
  }

  async listDeviceEnrollments(
    filters: DeviceEnrollmentListFilters,
  ): Promise<DeviceEnrollmentListResult> {
    const where = {
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.platform ? { platform: filters.platform } : {}),
    };
    const skip = (filters.page - 1) * filters.limit;
    const [enrollments, totalItems] = await this.prisma.$transaction([
      this.prisma.deviceEnrollmentRequest.findMany({
        where,
        select: deviceEnrollmentSelect,
        orderBy: [{ lastRequestedAt: "desc" }, { id: "asc" }],
        skip,
        take: filters.limit,
      }),
      this.prisma.deviceEnrollmentRequest.count({ where }),
    ]);

    return { enrollments, totalItems };
  }

  async findDeviceEnrollmentById(enrollmentId: string): Promise<DeviceEnrollmentRecord | null> {
    return this.prisma.deviceEnrollmentRequest.findUnique({
      where: { id: enrollmentId },
      select: deviceEnrollmentSelect,
    });
  }

  async approveDeviceEnrollment(input: {
    enrollmentId: string;
    reviewedByAdminUserId: string;
    reviewedAt: Date;
  }): Promise<DeviceEnrollmentApprovalResult | null> {
    return this.prisma.$transaction(async (prisma) => {
      const enrollment = await prisma.deviceEnrollmentRequest.findUnique({
        where: { id: input.enrollmentId },
        select: deviceEnrollmentSelect,
      });

      if (!enrollment) {
        return null;
      }

      const device = await prisma.device.upsert({
        where: { deviceUuid: enrollment.deviceUuid },
        create: {
          deviceUuid: enrollment.deviceUuid,
          platform: enrollment.platform,
          manufacturer: enrollment.manufacturer,
          model: enrollment.model,
          osVersion: enrollment.osVersion,
          appVersion: enrollment.appVersion,
          appVersionCode: enrollment.appVersionCode,
          capabilities:
            enrollment.capabilities === undefined
              ? undefined
              : JSON.parse(JSON.stringify(enrollment.capabilities)),
          status: "OFFLINE",
        },
        update: {
          platform: enrollment.platform,
          manufacturer: enrollment.manufacturer,
          model: enrollment.model,
          osVersion: enrollment.osVersion,
          appVersion: enrollment.appVersion,
          appVersionCode: enrollment.appVersionCode,
          capabilities:
            enrollment.capabilities === undefined
              ? undefined
              : JSON.parse(JSON.stringify(enrollment.capabilities)),
          remoteConfigurationVersion: { increment: 1 },
        },
        select: adminDeviceSelect,
      });

      const approvedEnrollment = await prisma.deviceEnrollmentRequest.update({
        where: { id: input.enrollmentId },
        data: {
          status: "APPROVED",
          deviceId: device.id,
          reviewedByAdminUserId: input.reviewedByAdminUserId,
          reviewedAt: input.reviewedAt,
          rejectionReason: null,
        },
        select: deviceEnrollmentSelect,
      });

      return {
        enrollment: approvedEnrollment,
        device,
      };
    });
  }

  async rejectDeviceEnrollment(input: {
    enrollmentId: string;
    reviewedByAdminUserId: string;
    reviewedAt: Date;
    rejectionReason?: string;
  }): Promise<DeviceEnrollmentRecord | null> {
    return this.prisma.deviceEnrollmentRequest.update({
      where: { id: input.enrollmentId },
      data: {
        status: "REJECTED",
        reviewedByAdminUserId: input.reviewedByAdminUserId,
        reviewedAt: input.reviewedAt,
        rejectionReason: input.rejectionReason,
      },
      select: deviceEnrollmentSelect,
    });
  }

  async updateAdminDevice(
    deviceId: string,
    input: Pick<AdminUpdateDeviceInput, "name" | "status">,
  ): Promise<AdminDeviceChangeResult | null> {
    const before = await this.findAdminDeviceById(deviceId);

    if (!before) {
      return null;
    }

    const statusChanged = input.status !== undefined && input.status !== before.status;
    const after = await this.prisma.device.update({
      where: { id: deviceId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        remoteConfigurationVersion: { increment: 1 },
        ...(statusChanged ? { credentialVersion: { increment: 1 } } : {}),
      },
      select: adminDeviceSelect,
    });

    return { before, after };
  }

  async revokeAdminDevice(
    deviceId: string,
    revokedAt: Date,
  ): Promise<AdminDeviceChangeResult | null> {
    const before = await this.findAdminDeviceById(deviceId);

    if (!before) {
      return null;
    }

    const after = await this.prisma.device.update({
      where: { id: deviceId },
      data: {
        status: "REVOKED",
        revokedAt,
        credentialHash: null,
        credentialExpiresAt: null,
        credentialVersion: { increment: 1 },
        remoteConfigurationVersion: { increment: 1 },
      },
      select: adminDeviceSelect,
    });

    return { before, after };
  }

  async deleteAdminDevice(deviceId: string): Promise<AdminDevice | null> {
    const before = await this.findAdminDeviceById(deviceId);

    if (!before) {
      return null;
    }

    // The enrollment relation is onDelete: SetNull, so remove the enrollment
    // row explicitly — otherwise an orphaned APPROVED request lingers in the
    // enrollment list. Every other child relation cascades.
    await this.prisma.$transaction([
      this.prisma.deviceEnrollmentRequest.deleteMany({
        where: { deviceUuid: before.deviceUuid },
      }),
      this.prisma.device.delete({ where: { id: deviceId } }),
    ]);

    return before;
  }

  async listRevokedAdminDeviceIds(): Promise<string[]> {
    const devices = await this.prisma.device.findMany({
      where: { status: "REVOKED" },
      select: { id: true },
      orderBy: [{ registeredAt: "asc" }, { id: "asc" }],
    });

    return devices.map((device) => device.id);
  }
}

const adminDeviceSelect = {
  id: true,
  deviceUuid: true,
  name: true,
  platform: true,
  manufacturer: true,
  model: true,
  osVersion: true,
  appVersion: true,
  appVersionCode: true,
  status: true,
  capabilities: true,
  credentialVersion: true,
  remoteConfigurationVersion: true,
  lastSeenAt: true,
  registeredAt: true,
  revokedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

const deviceSelect = {
  id: true,
  deviceUuid: true,
  platform: true,
  manufacturer: true,
  model: true,
  osVersion: true,
  appVersion: true,
  appVersionCode: true,
  credentialVersion: true,
  credentialHash: true,
  credentialExpiresAt: true,
  status: true,
  capabilities: true,
  remoteConfigurationVersion: true,
  lastSeenAt: true,
  registeredAt: true,
  revokedAt: true,
} as const;

const deviceEnrollmentSelect = {
  id: true,
  deviceUuid: true,
  platform: true,
  manufacturer: true,
  model: true,
  osVersion: true,
  appVersion: true,
  appVersionCode: true,
  capabilities: true,
  status: true,
  deviceId: true,
  reviewedByAdminUserId: true,
  reviewedAt: true,
  rejectionReason: true,
  requestIpAddress: true,
  lastRequestedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

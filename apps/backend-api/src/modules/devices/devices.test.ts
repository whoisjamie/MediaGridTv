import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildApp } from "../../app";
import type { AuthRepository } from "../auth/auth.repository";
import { hashPassword } from "../auth/auth.service";
import type { AdminAuthUser, AdminSession, AuditLogInput } from "../auth/auth.types";
import type { AdminDevicesRepository } from "./devices.repository";
import type {
  AdminDevice,
  AdminDeviceChangeResult,
  AdminUpdateDeviceInput,
  DeviceListFilters,
  DeviceListResult,
  DeviceRegistrationInput,
  RegisteredDevice,
} from "./devices.types";

const adminId = "11111111-1111-4111-8111-111111111111";
const deviceUuid = "22222222-2222-4222-8222-222222222222";

describe("device routes", () => {
  it("registers a device with the bootstrap secret and returns device credentials", async () => {
    const { app, repository } = await buildDevicesApp();

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/device/register",
      headers: {
        "x-device-bootstrap-secret": "replace-with-local-dev-secret",
      },
      payload: {
        deviceUuid,
        platform: "ANDROID_TV",
        manufacturer: "Acme",
        model: "TV Box",
        osVersion: "14",
        appVersion: "0.0.1",
        appVersionCode: 1,
        capabilities: {
          hls: true,
        },
      },
    });

    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: {
        device: {
          deviceUuid,
          platform: "ANDROID_TV",
          status: "OFFLINE",
          credentialVersion: 1,
          remoteConfigurationVersion: 1,
        },
        tokens: {
          accessToken: expect.any(String),
          refreshToken: expect.any(String),
          expiresIn: 900,
        },
      },
    });
    expect(repository.devices.get(deviceUuid)?.credentialHash).not.toBe(
      response.json().data.tokens.refreshToken,
    );
  });

  it("rejects registration with an invalid bootstrap secret", async () => {
    const { app } = await buildDevicesApp();

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/device/register",
      headers: {
        "x-device-bootstrap-secret": "wrong-secret",
      },
      payload: {
        deviceUuid,
        platform: "ANDROID_TV",
      },
    });

    await app.close();

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({
      error: {
        code: "DEVICE_INVALID_BOOTSTRAP_SECRET",
      },
    });
  });

  it("rotates device refresh credentials and rejects the previous refresh credential", async () => {
    const { app } = await buildDevicesApp();
    const registerResponse = await registerDevice(app);
    const firstRefreshToken = registerResponse.json().data.tokens.refreshToken;

    const refreshResponse = await app.inject({
      method: "POST",
      url: "/api/v1/device/token/refresh",
      payload: {
        deviceUuid,
        refreshToken: firstRefreshToken,
      },
    });
    const nextRefreshToken = refreshResponse.json().data.tokens.refreshToken;
    const staleRefreshResponse = await app.inject({
      method: "POST",
      url: "/api/v1/device/token/refresh",
      payload: {
        deviceUuid,
        refreshToken: firstRefreshToken,
      },
    });

    await app.close();

    expect(refreshResponse.statusCode).toBe(200);
    expect(refreshResponse.json().data.device.credentialVersion).toBe(2);
    expect(nextRefreshToken).not.toBe(firstRefreshToken);
    expect(staleRefreshResponse.statusCode).toBe(401);
    expect(staleRefreshResponse.json()).toMatchObject({
      error: {
        code: "DEVICE_INVALID_REFRESH_TOKEN",
      },
    });
  });

  it("returns protected device config for a valid device access token", async () => {
    const { app } = await buildDevicesApp();
    const registerResponse = await registerDevice(app);
    const accessToken = registerResponse.json().data.tokens.accessToken;

    const configResponse = await app.inject({
      method: "GET",
      url: "/api/v1/device/config",
      headers: {
        authorization: `Bearer ${accessToken}`,
      },
    });

    await app.close();

    expect(configResponse.statusCode).toBe(200);
    expect(configResponse.json()).toMatchObject({
      data: {
        device: {
          deviceUuid,
          platform: "ANDROID_TV",
        },
        commandWebSocketPath: "/api/v1/device/ws",
      },
    });
    expect(Date.parse(configResponse.json().data.serverTime)).not.toBeNaN();
  });

  it("rejects protected device config after credential rotation", async () => {
    const { app } = await buildDevicesApp();
    const registerResponse = await registerDevice(app);
    const staleAccessToken = registerResponse.json().data.tokens.accessToken;
    await app.inject({
      method: "POST",
      url: "/api/v1/device/token/refresh",
      payload: {
        deviceUuid,
        refreshToken: registerResponse.json().data.tokens.refreshToken,
      },
    });

    const configResponse = await app.inject({
      method: "GET",
      url: "/api/v1/device/config",
      headers: {
        authorization: `Bearer ${staleAccessToken}`,
      },
    });

    await app.close();

    expect(configResponse.statusCode).toBe(401);
    expect(configResponse.json()).toMatchObject({
      error: {
        code: "DEVICE_INVALID_ACCESS_TOKEN",
      },
    });
  });

  it("lists registered devices for authenticated administrators", async () => {
    const { app } = await buildDevicesApp();
    await registerDevice(app, {
      deviceUuid,
      manufacturer: "Acme",
      model: "Lobby TV",
    });
    await registerDevice(app, {
      deviceUuid: "33333333-3333-4333-8333-333333333333",
      platform: "TIZEN",
      manufacturer: "Samsung",
      model: "Boardroom",
    });
    const accessToken = await loginAdmin(app);

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/admin/devices?platform=TIZEN&search=board",
      headers: {
        authorization: `Bearer ${accessToken}`,
      },
    });

    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: {
        devices: [
          {
            deviceUuid: "33333333-3333-4333-8333-333333333333",
            platform: "TIZEN",
            manufacturer: "Samsung",
            model: "Boardroom",
            status: "OFFLINE",
          },
        ],
      },
      pagination: {
        page: 1,
        limit: 50,
        totalItems: 1,
        totalPages: 1,
      },
    });
    expect(response.json().data.devices[0].credentialHash).toBeUndefined();
  });

  it("returns a device detail for authenticated administrators", async () => {
    const { app } = await buildDevicesApp();
    const registerResponse = await registerDevice(app, {
      manufacturer: "Acme",
      model: "Entrance display",
      capabilities: {
        hls: true,
      },
    });
    const deviceId = registerResponse.json().data.device.id;
    const accessToken = await loginAdmin(app);

    const response = await app.inject({
      method: "GET",
      url: `/api/v1/admin/devices/${deviceId}`,
      headers: {
        authorization: `Bearer ${accessToken}`,
      },
    });

    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: {
        device: {
          id: deviceId,
          deviceUuid,
          platform: "ANDROID_TV",
          manufacturer: "Acme",
          model: "Entrance display",
          capabilities: {
            hls: true,
          },
        },
      },
    });
    expect(response.json().data.device.credentialHash).toBeUndefined();
  });

  it("updates device management fields, audits the change, and invalidates stale access tokens", async () => {
    const { app, authRepository } = await buildDevicesApp();
    const registerResponse = await registerDevice(app);
    const deviceId = registerResponse.json().data.device.id;
    const staleDeviceAccessToken = registerResponse.json().data.tokens.accessToken;
    const adminAccessToken = await loginAdmin(app);

    const updateResponse = await app.inject({
      method: "PATCH",
      url: `/api/v1/admin/devices/${deviceId}`,
      headers: {
        authorization: `Bearer ${adminAccessToken}`,
      },
      payload: {
        name: "Main lobby screen",
        status: "DISABLED",
      },
    });
    const staleConfigResponse = await app.inject({
      method: "GET",
      url: "/api/v1/device/config",
      headers: {
        authorization: `Bearer ${staleDeviceAccessToken}`,
      },
    });

    await app.close();

    expect(updateResponse.statusCode).toBe(200);
    expect(updateResponse.json()).toMatchObject({
      data: {
        device: {
          id: deviceId,
          name: "Main lobby screen",
          status: "DISABLED",
          credentialVersion: 2,
          remoteConfigurationVersion: 2,
        },
      },
    });
    expect(staleConfigResponse.statusCode).toBe(401);
    expect(authRepository.auditLogs).toContainEqual(
      expect.objectContaining({
        adminUserId: adminId,
        action: "DEVICE_UPDATED",
        entityType: "Device",
        entityId: deviceId,
      }),
    );
  });

  it("revokes devices, audits the action, and rejects stale credentials", async () => {
    const { app, authRepository } = await buildDevicesApp();
    const registerResponse = await registerDevice(app);
    const deviceId = registerResponse.json().data.device.id;
    const refreshToken = registerResponse.json().data.tokens.refreshToken;
    const accessToken = registerResponse.json().data.tokens.accessToken;
    const adminAccessToken = await loginAdmin(app);

    const revokeResponse = await app.inject({
      method: "POST",
      url: `/api/v1/admin/devices/${deviceId}/revoke`,
      headers: {
        authorization: `Bearer ${adminAccessToken}`,
      },
    });
    const refreshResponse = await app.inject({
      method: "POST",
      url: "/api/v1/device/token/refresh",
      payload: {
        deviceUuid,
        refreshToken,
      },
    });
    const configResponse = await app.inject({
      method: "GET",
      url: "/api/v1/device/config",
      headers: {
        authorization: `Bearer ${accessToken}`,
      },
    });

    await app.close();

    expect(revokeResponse.statusCode).toBe(200);
    expect(revokeResponse.json()).toMatchObject({
      data: {
        device: {
          id: deviceId,
          status: "REVOKED",
          revokedAt: expect.any(String),
          credentialVersion: 2,
        },
      },
    });
    expect(refreshResponse.statusCode).toBe(401);
    expect(configResponse.statusCode).toBe(401);
    expect(authRepository.auditLogs).toContainEqual(
      expect.objectContaining({
        adminUserId: adminId,
        action: "DEVICE_REVOKED",
        entityType: "Device",
        entityId: deviceId,
      }),
    );
  });

  it("deletes devices, audits the action, and rejects stale credentials", async () => {
    const { app, repository, authRepository } = await buildDevicesApp();
    const registerResponse = await registerDevice(app);
    const deviceId = registerResponse.json().data.device.id;
    const refreshToken = registerResponse.json().data.tokens.refreshToken;
    const accessToken = registerResponse.json().data.tokens.accessToken;
    const adminAccessToken = await loginAdmin(app);

    const deleteResponse = await app.inject({
      method: "DELETE",
      url: `/api/v1/admin/devices/${deviceId}`,
      headers: {
        authorization: `Bearer ${adminAccessToken}`,
      },
    });
    const detailResponse = await app.inject({
      method: "GET",
      url: `/api/v1/admin/devices/${deviceId}`,
      headers: {
        authorization: `Bearer ${adminAccessToken}`,
      },
    });
    const refreshResponse = await app.inject({
      method: "POST",
      url: "/api/v1/device/token/refresh",
      payload: {
        deviceUuid,
        refreshToken,
      },
    });
    const configResponse = await app.inject({
      method: "GET",
      url: "/api/v1/device/config",
      headers: {
        authorization: `Bearer ${accessToken}`,
      },
    });

    await app.close();

    expect(deleteResponse.statusCode).toBe(200);
    expect(deleteResponse.json()).toMatchObject({
      data: {
        device: {
          id: deviceId,
          deviceUuid,
        },
      },
    });
    expect(repository.devices.size).toBe(0);
    expect(detailResponse.statusCode).toBe(404);
    expect(refreshResponse.statusCode).toBe(401);
    expect(configResponse.statusCode).toBe(401);
    expect(authRepository.auditLogs).toContainEqual(
      expect.objectContaining({
        adminUserId: adminId,
        action: "DEVICE_DELETED",
        entityType: "Device",
        entityId: deviceId,
      }),
    );
  });

  it("deletes revoked devices without an already-revoked error", async () => {
    const { app, repository } = await buildDevicesApp();
    const registerResponse = await registerDevice(app);
    const deviceId = registerResponse.json().data.device.id;
    const adminAccessToken = await loginAdmin(app);

    const revokeResponse = await app.inject({
      method: "POST",
      url: `/api/v1/admin/devices/${deviceId}/revoke`,
      headers: {
        authorization: `Bearer ${adminAccessToken}`,
      },
    });
    const deleteResponse = await app.inject({
      method: "DELETE",
      url: `/api/v1/admin/devices/${deviceId}`,
      headers: {
        authorization: `Bearer ${adminAccessToken}`,
      },
    });

    await app.close();

    expect(revokeResponse.statusCode).toBe(200);
    expect(deleteResponse.statusCode).toBe(200);
    expect(deleteResponse.json().data.device.status).toBe("REVOKED");
    expect(repository.devices.size).toBe(0);
  });

  it("returns not found when deleting an unknown device", async () => {
    const { app } = await buildDevicesApp();
    const adminAccessToken = await loginAdmin(app);

    const response = await app.inject({
      method: "DELETE",
      url: "/api/v1/admin/devices/44444444-4444-4444-8444-444444444444",
      headers: {
        authorization: `Bearer ${adminAccessToken}`,
      },
    });

    await app.close();

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({
      error: {
        code: "DEVICE_NOT_FOUND",
      },
    });
  });

  it("clears only revoked devices and audits each deletion", async () => {
    const { app, repository, authRepository } = await buildDevicesApp();
    const firstUuid = "33333333-3333-4333-8333-333333333331";
    const secondUuid = "33333333-3333-4333-8333-333333333332";
    const activeUuid = "33333333-3333-4333-8333-333333333333";
    const firstId = (await registerDevice(app, { deviceUuid: firstUuid })).json().data.device.id;
    const secondId = (await registerDevice(app, { deviceUuid: secondUuid })).json().data.device.id;
    const activeId = (await registerDevice(app, { deviceUuid: activeUuid })).json().data.device.id;
    const adminAccessToken = await loginAdmin(app);

    for (const deviceId of [firstId, secondId]) {
      await app.inject({
        method: "POST",
        url: `/api/v1/admin/devices/${deviceId}/revoke`,
        headers: {
          authorization: `Bearer ${adminAccessToken}`,
        },
      });
    }

    const clearResponse = await app.inject({
      method: "POST",
      url: "/api/v1/admin/devices/clear-revoked",
      headers: {
        authorization: `Bearer ${adminAccessToken}`,
      },
    });

    await app.close();

    expect(clearResponse.statusCode).toBe(200);
    expect(clearResponse.json().data.deletedCount).toBe(2);
    expect(
      clearResponse
        .json()
        .data.devices.map((device: { id: string }) => device.id)
        .sort(),
    ).toEqual([firstId, secondId].sort());
    expect([...repository.devices.values()].map((device) => device.id)).toEqual([activeId]);
    expect(
      authRepository.auditLogs.filter((entry) => entry.action === "DEVICE_DELETED"),
    ).toHaveLength(2);
  });

  it("rejects administrator device management without an access token", async () => {
    const { app } = await buildDevicesApp();

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/admin/devices",
    });

    await app.close();

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({
      error: {
        code: "AUTH_MISSING_ACCESS_TOKEN",
      },
    });
  });

  it("returns not found for unknown administrator device updates", async () => {
    const { app } = await buildDevicesApp();
    const adminAccessToken = await loginAdmin(app);

    const response = await app.inject({
      method: "PATCH",
      url: "/api/v1/admin/devices/44444444-4444-4444-8444-444444444444",
      headers: {
        authorization: `Bearer ${adminAccessToken}`,
      },
      payload: {
        name: "Missing screen",
      },
    });

    await app.close();

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({
      error: {
        code: "DEVICE_NOT_FOUND",
      },
    });
  });
});

async function buildDevicesApp(): Promise<{
  app: Awaited<ReturnType<typeof buildApp>>;
  repository: InMemoryDevicesRepository;
  authRepository: InMemoryAuthRepository;
}> {
  const repository = new InMemoryDevicesRepository();
  const authRepository = new InMemoryAuthRepository([
    {
      id: adminId,
      email: "admin@example.com",
      username: "admin",
      passwordHash: await hashPassword("correct-password"),
      role: "SUPER_ADMIN",
      isActive: true,
    },
  ]);
  const app = await buildApp({
    enableInfrastructure: false,
    authRepository,
    devicesRepository: repository,
  });

  return { app, repository, authRepository };
}

async function registerDevice(
  app: Awaited<ReturnType<typeof buildApp>>,
  overrides: Partial<DeviceRegistrationInput> = {},
) {
  return app.inject({
    method: "POST",
    url: "/api/v1/device/register",
    headers: {
      "x-device-bootstrap-secret": "replace-with-local-dev-secret",
    },
    payload: {
      deviceUuid: overrides.deviceUuid ?? deviceUuid,
      platform: overrides.platform ?? "ANDROID_TV",
      manufacturer: overrides.manufacturer,
      model: overrides.model,
      osVersion: overrides.osVersion,
      appVersion: overrides.appVersion,
      appVersionCode: overrides.appVersionCode,
      capabilities: overrides.capabilities,
    },
  });
}

async function loginAdmin(app: Awaited<ReturnType<typeof buildApp>>): Promise<string> {
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/admin/auth/login",
    payload: {
      login: "admin",
      password: "correct-password",
    },
  });

  return response.json().data.tokens.accessToken;
}

type StoredDevice = RegisteredDevice &
  Omit<AdminDevice, keyof RegisteredDevice | "credentialHash" | "credentialExpiresAt">;

class InMemoryDevicesRepository implements AdminDevicesRepository {
  async setPresence(): Promise<void> {
    // Presence is not exercised in these tests.
  }

  readonly devices = new Map<string, StoredDevice>();

  async findByUuid(deviceUuid: string): Promise<RegisteredDevice | null> {
    return this.devices.get(deviceUuid) ?? null;
  }

  async findActiveById(deviceId: string): Promise<RegisteredDevice | null> {
    return (
      [...this.devices.values()].find((device) => device.id === deviceId && !device.revokedAt) ??
      null
    );
  }

  async registerOrUpdate(
    input: DeviceRegistrationInput & {
      credentialHash: string;
      credentialExpiresAt: Date;
      now: Date;
    },
  ): Promise<RegisteredDevice> {
    const existingDevice = this.devices.get(input.deviceUuid);
    const device: StoredDevice = {
      id: existingDevice?.id ?? randomUUID(),
      deviceUuid: input.deviceUuid,
      name: existingDevice?.name ?? null,
      platform: input.platform,
      manufacturer: input.manufacturer ?? null,
      model: input.model ?? null,
      osVersion: input.osVersion ?? null,
      appVersion: input.appVersion ?? null,
      appVersionCode: input.appVersionCode ?? null,
      credentialVersion: existingDevice ? existingDevice.credentialVersion + 1 : 1,
      credentialHash: input.credentialHash,
      credentialExpiresAt: input.credentialExpiresAt,
      status: existingDevice?.status ?? "OFFLINE",
      capabilities: input.capabilities,
      remoteConfigurationVersion: existingDevice?.remoteConfigurationVersion ?? 1,
      lastSeenAt: input.now,
      registeredAt: existingDevice?.registeredAt ?? input.now,
      revokedAt: existingDevice?.revokedAt ?? null,
      createdAt: existingDevice?.createdAt ?? input.now,
      updatedAt: input.now,
    };

    this.devices.set(input.deviceUuid, device);

    return device;
  }

  async rotateCredential(
    deviceId: string,
    credentialHash: string,
    credentialExpiresAt: Date,
  ): Promise<RegisteredDevice> {
    const currentDevice = [...this.devices.values()].find((device) => device.id === deviceId);

    if (!currentDevice) {
      throw new Error(`Missing test device ${deviceId}`);
    }

    const nextDevice: StoredDevice = {
      ...currentDevice,
      credentialHash,
      credentialExpiresAt,
      credentialVersion: currentDevice.credentialVersion + 1,
      lastSeenAt: new Date(),
      updatedAt: new Date(),
    };

    this.devices.set(nextDevice.deviceUuid, nextDevice);

    return nextDevice;
  }

  async listAdminDevices(filters: DeviceListFilters): Promise<DeviceListResult> {
    const search = filters.search?.toLowerCase();
    const allDevices = [...this.devices.values()]
      .filter((device) => !filters.status || device.status === filters.status)
      .filter((device) => !filters.platform || device.platform === filters.platform)
      .filter((device) => {
        if (!search) {
          return true;
        }

        return [device.name, device.deviceUuid, device.manufacturer, device.model].some((value) =>
          value?.toLowerCase().includes(search),
        );
      })
      .sort((left, right) => right.registeredAt.getTime() - left.registeredAt.getTime());
    const startIndex = (filters.page - 1) * filters.limit;

    return {
      devices: allDevices.slice(startIndex, startIndex + filters.limit).map(toAdminDevice),
      totalItems: allDevices.length,
    };
  }

  async findAdminDeviceById(deviceId: string): Promise<AdminDevice | null> {
    const device = [...this.devices.values()].find((candidate) => candidate.id === deviceId);

    return device ? toAdminDevice(device) : null;
  }

  async updateAdminDevice(
    deviceId: string,
    input: Pick<AdminUpdateDeviceInput, "name" | "status">,
  ): Promise<AdminDeviceChangeResult | null> {
    const currentDevice = [...this.devices.values()].find((device) => device.id === deviceId);

    if (!currentDevice) {
      return null;
    }

    const before = toAdminDevice(currentDevice);
    const statusChanged = input.status !== undefined && input.status !== currentDevice.status;
    const nextDevice: StoredDevice = {
      ...currentDevice,
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      credentialVersion: statusChanged
        ? currentDevice.credentialVersion + 1
        : currentDevice.credentialVersion,
      remoteConfigurationVersion: currentDevice.remoteConfigurationVersion + 1,
      updatedAt: new Date(),
    };

    this.devices.set(nextDevice.deviceUuid, nextDevice);

    return {
      before,
      after: toAdminDevice(nextDevice),
    };
  }

  async revokeAdminDevice(
    deviceId: string,
    revokedAt: Date,
  ): Promise<AdminDeviceChangeResult | null> {
    const currentDevice = [...this.devices.values()].find((device) => device.id === deviceId);

    if (!currentDevice) {
      return null;
    }

    const before = toAdminDevice(currentDevice);
    const nextDevice: StoredDevice = {
      ...currentDevice,
      status: "REVOKED",
      revokedAt,
      credentialHash: null,
      credentialExpiresAt: null,
      credentialVersion: currentDevice.credentialVersion + 1,
      remoteConfigurationVersion: currentDevice.remoteConfigurationVersion + 1,
      updatedAt: revokedAt,
    };

    this.devices.set(nextDevice.deviceUuid, nextDevice);

    return {
      before,
      after: toAdminDevice(nextDevice),
    };
  }

  async deleteAdminDevice(deviceId: string): Promise<AdminDevice | null> {
    const currentDevice = [...this.devices.values()].find((device) => device.id === deviceId);

    if (!currentDevice) {
      return null;
    }

    this.devices.delete(currentDevice.deviceUuid);

    return toAdminDevice(currentDevice);
  }

  async listRevokedAdminDeviceIds(): Promise<string[]> {
    return [...this.devices.values()]
      .filter((device) => device.status === "REVOKED")
      .map((device) => device.id);
  }
}

function toAdminDevice(device: StoredDevice): AdminDevice {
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
    lastSeenAt: device.lastSeenAt,
    registeredAt: device.registeredAt,
    revokedAt: device.revokedAt,
    createdAt: device.createdAt,
    updatedAt: device.updatedAt,
  };
}

class InMemoryAuthRepository implements AuthRepository {
  readonly auditLogs: AuditLogInput[] = [];
  private readonly admins: AdminAuthUser[];
  private readonly sessions = new Map<string, AdminSession>();

  constructor(admins: AdminAuthUser[]) {
    this.admins = admins;
  }

  async findActiveAdminByLogin(login: string): Promise<AdminAuthUser | null> {
    const normalizedLogin = login.toLowerCase();

    return (
      this.admins.find(
        (admin) =>
          admin.isActive &&
          (admin.email.toLowerCase() === normalizedLogin || admin.username === login),
      ) ?? null
    );
  }

  async findActiveAdminById(adminUserId: string): Promise<AdminAuthUser | null> {
    return this.admins.find((admin) => admin.isActive && admin.id === adminUserId) ?? null;
  }

  async updateLastLoginAt(): Promise<void> {}

  async createSession(input: {
    adminUserId: string;
    refreshTokenHash: string;
    expiresAt: Date;
  }): Promise<AdminSession> {
    const session: AdminSession = {
      id: randomUUID(),
      adminUserId: input.adminUserId,
      refreshTokenHash: input.refreshTokenHash,
      expiresAt: input.expiresAt,
      revokedAt: null,
    };

    this.sessions.set(session.id, session);

    return session;
  }

  async findActiveSessionById(sessionId: string, now: Date): Promise<AdminSession | null> {
    const session = this.sessions.get(sessionId);

    if (!session || session.revokedAt || session.expiresAt.getTime() <= now.getTime()) {
      return null;
    }

    return session;
  }

  async findActiveSessionByRefreshHash(
    refreshTokenHash: string,
    now: Date,
  ): Promise<AdminSession | null> {
    return (
      [...this.sessions.values()].find(
        (session) =>
          session.refreshTokenHash === refreshTokenHash &&
          !session.revokedAt &&
          session.expiresAt.getTime() > now.getTime(),
      ) ?? null
    );
  }

  async rotateSession(
    sessionId: string,
    refreshTokenHash: string,
    expiresAt: Date,
  ): Promise<AdminSession> {
    const currentSession = this.sessions.get(sessionId);

    if (!currentSession) {
      throw new Error(`Missing test session ${sessionId}`);
    }

    const nextSession = {
      ...currentSession,
      refreshTokenHash,
      expiresAt,
    };

    this.sessions.set(sessionId, nextSession);

    return nextSession;
  }

  async revokeSession(sessionId: string, revokedAt: Date): Promise<void> {
    const currentSession = this.sessions.get(sessionId);

    if (currentSession) {
      this.sessions.set(sessionId, { ...currentSession, revokedAt });
    }
  }

  async createAuditLog(input: AuditLogInput): Promise<void> {
    this.auditLogs.push(input);
  }
}

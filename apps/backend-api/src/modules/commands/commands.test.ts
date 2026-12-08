import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildApp } from "../../app";
import type { AuthRepository } from "../auth/auth.repository";
import { hashPassword } from "../auth/auth.service";
import type { AdminAuthUser, AdminSession, AuditLogInput } from "../auth/auth.types";
import type { DevicesRepository } from "../devices/devices.repository";
import type { DeviceRegistrationInput, RegisteredDevice } from "../devices/devices.types";
import type {
  CommandDeliveryRouteInput,
  CommandDeliveryRouter,
} from "./commands.delivery-router";
import { CommandDispatcher } from "./commands.dispatcher";
import {
  processCommandDispatchJob,
  type CommandDispatchJob,
  type CommandDispatchQueue,
} from "./commands.queue";
import type { CommandsRepository } from "./commands.repository";
import type {
  CommandResultStatus,
  CommandTarget,
  CreateCommandInput,
  DeviceCommand,
} from "./commands.types";
import { DeviceCommandSocketRegistry, type CommandWebSocket } from "./commands.websockets";

const adminId = "11111111-1111-4111-8111-111111111111";
const deviceId = "33333333-3333-4333-8333-333333333333";
const deviceUuid = "22222222-2222-4222-8222-222222222222";

describe("command routes", () => {
  it("persists an admin command and exposes it through device pending commands", async () => {
    const { app, commandDispatchQueue } = await buildCommandsApp();
    const adminAccessToken = await loginAdmin(app);
    const deviceAccessToken = await registerDevice(app);

    const createResponse = await app.inject({
      method: "POST",
      url: `/api/v1/admin/devices/${deviceId}/commands`,
      headers: {
        authorization: `Bearer ${adminAccessToken}`,
      },
      payload: {
        commandType: "PAUSE",
        payload: { reason: "operator-request" },
        idempotencyKey: "pause-command-1",
        priority: 10,
        expiresAt: futureIso(),
      },
    });
    const pendingResponse = await app.inject({
      method: "GET",
      url: "/api/v1/device/commands/pending",
      headers: {
        authorization: `Bearer ${deviceAccessToken}`,
      },
    });

    await app.close();

    expect(createResponse.statusCode).toBe(200);
    expect(createResponse.json()).toMatchObject({
      data: {
        command: {
          commandType: "PAUSE",
          idempotencyKey: "pause-command-1",
          priority: 10,
          status: "QUEUED",
        },
      },
    });
    expect(commandDispatchQueue.jobs).toHaveLength(1);
    expect(pendingResponse.statusCode).toBe(200);
    expect(pendingResponse.json().data.commands).toHaveLength(1);
    expect(pendingResponse.json().data.commands[0]).toMatchObject({
      id: createResponse.json().data.command.id,
      commandType: "PAUSE",
    });
  });

  it("returns the existing command for a duplicate idempotency key", async () => {
    const { app, commandDispatchQueue } = await buildCommandsApp();
    const adminAccessToken = await loginAdmin(app);
    const payload = {
      commandType: "REQUEST_STATUS",
      payload: {},
      idempotencyKey: "status-command-1",
      expiresAt: futureIso(),
    };

    const firstResponse = await app.inject({
      method: "POST",
      url: `/api/v1/admin/devices/${deviceId}/commands`,
      headers: {
        authorization: `Bearer ${adminAccessToken}`,
      },
      payload,
    });
    const secondResponse = await app.inject({
      method: "POST",
      url: `/api/v1/admin/devices/${deviceId}/commands`,
      headers: {
        authorization: `Bearer ${adminAccessToken}`,
      },
      payload,
    });

    await app.close();

    expect(firstResponse.statusCode).toBe(200);
    expect(secondResponse.statusCode).toBe(200);
    expect(secondResponse.json().data.command.id).toBe(firstResponse.json().data.command.id);
    expect(commandDispatchQueue.jobs).toHaveLength(1);
  });

  it("stores device acknowledgements and execution results", async () => {
    const { app } = await buildCommandsApp();
    const adminAccessToken = await loginAdmin(app);
    const deviceAccessToken = await registerDevice(app);
    const createResponse = await app.inject({
      method: "POST",
      url: `/api/v1/admin/devices/${deviceId}/commands`,
      headers: {
        authorization: `Bearer ${adminAccessToken}`,
      },
      payload: {
        commandType: "RELOAD_CONFIGURATION",
        payload: {},
        idempotencyKey: "reload-command-1",
        expiresAt: futureIso(),
      },
    });
    const commandId = createResponse.json().data.command.id;

    const ackResponse = await app.inject({
      method: "POST",
      url: `/api/v1/device/commands/${commandId}/ack`,
      headers: {
        authorization: `Bearer ${deviceAccessToken}`,
      },
    });
    const resultResponse = await app.inject({
      method: "POST",
      url: `/api/v1/device/commands/${commandId}/result`,
      headers: {
        authorization: `Bearer ${deviceAccessToken}`,
      },
      payload: {
        status: "SUCCEEDED",
        result: {
          applied: true,
        },
      },
    });
    const pendingResponse = await app.inject({
      method: "GET",
      url: "/api/v1/device/commands/pending",
      headers: {
        authorization: `Bearer ${deviceAccessToken}`,
      },
    });

    await app.close();

    expect(ackResponse.statusCode).toBe(200);
    expect(ackResponse.json().data.command.status).toBe("RECEIVED");
    expect(resultResponse.statusCode).toBe(200);
    expect(resultResponse.json().data.command.status).toBe("SUCCEEDED");
    expect(pendingResponse.statusCode).toBe(200);
    expect(pendingResponse.json().data.commands).toEqual([]);
  });

  it("rejects command acknowledgements from devices that were not targeted", async () => {
    const { app } = await buildCommandsApp({
      extraDevice: {
        id: "44444444-4444-4444-8444-444444444444",
        deviceUuid: "55555555-5555-4555-8555-555555555555",
      },
    });
    const adminAccessToken = await loginAdmin(app);
    const secondDeviceAccessToken = await registerDevice(app, {
      deviceUuid: "55555555-5555-4555-8555-555555555555",
    });
    const createResponse = await app.inject({
      method: "POST",
      url: `/api/v1/admin/devices/${deviceId}/commands`,
      headers: {
        authorization: `Bearer ${adminAccessToken}`,
      },
      payload: {
        commandType: "PAUSE",
        payload: {},
        idempotencyKey: "pause-command-2",
        expiresAt: futureIso(),
      },
    });

    const ackResponse = await app.inject({
      method: "POST",
      url: `/api/v1/device/commands/${createResponse.json().data.command.id}/ack`,
      headers: {
        authorization: `Bearer ${secondDeviceAccessToken}`,
      },
    });

    await app.close();

    expect(ackResponse.statusCode).toBe(404);
    expect(ackResponse.json()).toMatchObject({
      error: {
        code: "COMMAND_NOT_FOUND",
      },
    });
  });

  it("dispatches queued commands over the registered device socket", async () => {
    const { app, commandDispatchQueue, commandsRepository, commandSocketRegistry } =
      await buildCommandsApp();
    const adminAccessToken = await loginAdmin(app);
    const fakeSocket = new FakeCommandSocket();
    commandSocketRegistry.register(deviceId, fakeSocket);
    const createResponse = await app.inject({
      method: "POST",
      url: `/api/v1/admin/devices/${deviceId}/commands`,
      headers: {
        authorization: `Bearer ${adminAccessToken}`,
      },
      payload: {
        commandType: "PAUSE",
        payload: {},
        idempotencyKey: "pause-command-3",
        expiresAt: futureIso(),
      },
    });
    const dispatcher = new CommandDispatcher(commandsRepository, commandSocketRegistry);
    const dispatchResult = await dispatcher.dispatch(commandDispatchQueue.jobs[0]);

    await app.close();

    expect(createResponse.statusCode).toBe(200);
    expect(dispatchResult.status).toBe("DISPATCHED");
    expect(fakeSocket.sentMessages).toHaveLength(1);
    expect(JSON.parse(fakeSocket.sentMessages[0])).toMatchObject({
      type: "DEVICE_COMMAND",
      command: {
        id: createResponse.json().data.command.id,
        status: "QUEUED",
      },
    });
    expect(
      (await commandsRepository.findByIdForDevice(createResponse.json().data.command.id, deviceId))
        ?.status,
    ).toBe("DISPATCHED");
  });

  it("fails offline command dispatch jobs so BullMQ can retry them", async () => {
    const { app, commandDispatchQueue, commandsRepository, commandSocketRegistry } =
      await buildCommandsApp();
    const adminAccessToken = await loginAdmin(app);
    const createResponse = await app.inject({
      method: "POST",
      url: `/api/v1/admin/devices/${deviceId}/commands`,
      headers: {
        authorization: `Bearer ${adminAccessToken}`,
      },
      payload: {
        commandType: "PAUSE",
        payload: {},
        idempotencyKey: "pause-command-offline-retry",
        expiresAt: futureIso(),
      },
    });
    const dispatcher = new CommandDispatcher(commandsRepository, commandSocketRegistry);

    await expect(
      processCommandDispatchJob(dispatcher, { data: commandDispatchQueue.jobs[0] }),
    ).rejects.toThrow("retrying dispatch");
    await app.close();

    expect(createResponse.statusCode).toBe(200);
    expect(
      (await commandsRepository.findByIdForDevice(createResponse.json().data.command.id, deviceId))
        ?.status,
    ).toBe("QUEUED");
  });

  it("routes queued command dispatch to another API instance when the local socket is absent", async () => {
    const { app, commandDispatchQueue, commandsRepository, commandSocketRegistry } =
      await buildCommandsApp();
    const adminAccessToken = await loginAdmin(app);
    const remoteRouter = new InMemoryCommandDeliveryRouter(true);
    const createResponse = await app.inject({
      method: "POST",
      url: `/api/v1/admin/devices/${deviceId}/commands`,
      headers: {
        authorization: `Bearer ${adminAccessToken}`,
      },
      payload: {
        commandType: "REQUEST_STATUS",
        payload: {},
        idempotencyKey: "routed-command-1",
        expiresAt: futureIso(),
      },
    });
    const dispatcher = new CommandDispatcher(
      commandsRepository,
      commandSocketRegistry,
      remoteRouter,
    );
    const dispatchResult = await dispatcher.dispatch(commandDispatchQueue.jobs[0]);

    await app.close();

    expect(createResponse.statusCode).toBe(200);
    expect(dispatchResult.status).toBe("DISPATCHED");
    expect(remoteRouter.requests).toHaveLength(1);
    expect(remoteRouter.requests[0]).toMatchObject({
      commandId: createResponse.json().data.command.id,
      deviceId,
    });
    expect(
      (await commandsRepository.findByIdForDevice(createResponse.json().data.command.id, deviceId))
        ?.status,
    ).toBe("DISPATCHED");
  });

  it("keeps routed command dispatch retryable when no API instance acknowledges delivery", async () => {
    const { app, commandDispatchQueue, commandsRepository, commandSocketRegistry } =
      await buildCommandsApp();
    const adminAccessToken = await loginAdmin(app);
    const remoteRouter = new InMemoryCommandDeliveryRouter(false);
    const createResponse = await app.inject({
      method: "POST",
      url: `/api/v1/admin/devices/${deviceId}/commands`,
      headers: {
        authorization: `Bearer ${adminAccessToken}`,
      },
      payload: {
        commandType: "REQUEST_STATUS",
        payload: {},
        idempotencyKey: "routed-command-offline",
        expiresAt: futureIso(),
      },
    });
    const dispatcher = new CommandDispatcher(
      commandsRepository,
      commandSocketRegistry,
      remoteRouter,
    );

    await expect(
      processCommandDispatchJob(dispatcher, { data: commandDispatchQueue.jobs[0] }),
    ).rejects.toThrow("retrying dispatch");
    await app.close();

    expect(createResponse.statusCode).toBe(200);
    expect(remoteRouter.requests).toHaveLength(1);
    expect(
      (await commandsRepository.findByIdForDevice(createResponse.json().data.command.id, deviceId))
        ?.status,
    ).toBe("QUEUED");
  });

  it("skips expired command dispatch jobs and marks them expired", async () => {
    const { app, commandsRepository, commandSocketRegistry } = await buildCommandsApp();
    const expiredCommand = await commandsRepository.createForDevice({
      deviceId,
      commandType: "REQUEST_STATUS",
      payload: {},
      idempotencyKey: "expired-command-dispatch",
      priority: 0,
      expiresAt: new Date(Date.now() - 1_000),
      createdBy: adminId,
    });
    await commandsRepository.markQueued(expiredCommand.id, deviceId);
    const dispatcher = new CommandDispatcher(commandsRepository, commandSocketRegistry);
    const result = await processCommandDispatchJob(dispatcher, {
      data: {
        commandId: expiredCommand.id,
        deviceId,
        priority: 0,
        expiresAt: expiredCommand.expiresAt.toISOString(),
        enqueuedAt: new Date().toISOString(),
      },
    });

    await app.close();

    expect(result).toMatchObject({
      status: "SKIPPED",
      reason: "command-not-actionable",
    });
    expect((await commandsRepository.findByIdForDevice(expiredCommand.id, deviceId))?.status).toBe(
      "EXPIRED",
    );
  });

  it("authenticates device websocket connections without URL tokens", async () => {
    const { app } = await buildCommandsApp();
    const deviceAccessToken = await registerDevice(app);
    await app.ready();
    const socket = await app.injectWS("/api/v1/device/ws");
    const messagePromise = waitForSocketMessage(socket);

    socket.send(
      JSON.stringify({
        type: "AUTHENTICATE",
        accessToken: deviceAccessToken,
      }),
    );

    const message = await messagePromise;
    socket.terminate();
    await app.close();

    expect(message).toMatchObject({
      type: "AUTHENTICATED",
      deviceId,
    });
  });
});

async function buildCommandsApp(
  options: {
    extraDevice?: { id: string; deviceUuid: string };
  } = {},
): Promise<{
  app: Awaited<ReturnType<typeof buildApp>>;
  authRepository: InMemoryAuthRepository;
  devicesRepository: InMemoryDevicesRepository;
  commandsRepository: InMemoryCommandsRepository;
  commandDispatchQueue: InMemoryCommandDispatchQueue;
  commandSocketRegistry: DeviceCommandSocketRegistry;
}> {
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
  const devicesRepository = new InMemoryDevicesRepository([
    createTestDevice(deviceId, deviceUuid),
    ...(options.extraDevice
      ? [createTestDevice(options.extraDevice.id, options.extraDevice.deviceUuid)]
      : []),
  ]);
  const commandsRepository = new InMemoryCommandsRepository(devicesRepository);
  const commandDispatchQueue = new InMemoryCommandDispatchQueue();
  const commandSocketRegistry = new DeviceCommandSocketRegistry();
  const app = await buildApp({
    enableInfrastructure: false,
    authRepository,
    devicesRepository,
    commandsRepository,
    commandDispatchQueue,
    commandSocketRegistry,
  });

  return {
    app,
    authRepository,
    devicesRepository,
    commandsRepository,
    commandDispatchQueue,
    commandSocketRegistry,
  };
}

async function loginAdmin(app: Awaited<ReturnType<typeof buildApp>>): Promise<string> {
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/admin/auth/login",
    payload: {
      login: "admin@example.com",
      password: "correct-password",
    },
  });

  return response.json().data.tokens.accessToken;
}

async function registerDevice(
  app: Awaited<ReturnType<typeof buildApp>>,
  options: { deviceUuid?: string } = {},
): Promise<string> {
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/device/register",
    headers: {
      "x-device-bootstrap-secret": "replace-with-local-dev-secret",
    },
    payload: {
      deviceUuid: options.deviceUuid ?? deviceUuid,
      platform: "ANDROID_TV",
    },
  });

  return response.json().data.tokens.accessToken;
}

function futureIso(): string {
  return new Date(Date.now() + 60_000).toISOString();
}

async function waitForSocketMessage(socket: {
  once(event: "message", listener: (message: Buffer) => void): void;
}): Promise<unknown> {
  return new Promise((resolve) => {
    socket.once("message", (message) => {
      resolve(JSON.parse(message.toString("utf8")));
    });
  });
}

function createTestDevice(id: string, uuid: string): RegisteredDevice {
  const now = new Date();

  return {
    id,
    deviceUuid: uuid,
    platform: "ANDROID_TV",
    manufacturer: null,
    model: null,
    osVersion: null,
    appVersion: null,
    appVersionCode: null,
    credentialVersion: 1,
    credentialHash: null,
    credentialExpiresAt: null,
    status: "OFFLINE",
    capabilities: null,
    remoteConfigurationVersion: 1,
    lastSeenAt: null,
    registeredAt: now,
    revokedAt: null,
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

class InMemoryDevicesRepository implements DevicesRepository {
  async setPresence(): Promise<void> {
    // Presence is not exercised in these tests.
  }

  readonly devices = new Map<string, RegisteredDevice>();

  constructor(devices: RegisteredDevice[]) {
    for (const device of devices) {
      this.devices.set(device.deviceUuid, device);
    }
  }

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
    const device = {
      ...createTestDevice(existingDevice?.id ?? randomUUID(), input.deviceUuid),
      ...existingDevice,
      platform: input.platform,
      credentialHash: input.credentialHash,
      credentialExpiresAt: input.credentialExpiresAt,
      credentialVersion: existingDevice ? existingDevice.credentialVersion + 1 : 1,
      lastSeenAt: input.now,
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

    const nextDevice = {
      ...currentDevice,
      credentialHash,
      credentialExpiresAt,
      credentialVersion: currentDevice.credentialVersion + 1,
      lastSeenAt: new Date(),
    };

    this.devices.set(nextDevice.deviceUuid, nextDevice);

    return nextDevice;
  }
}

class InMemoryCommandsRepository implements CommandsRepository {
  private readonly commands = new Map<string, DeviceCommand>();

  constructor(private readonly devicesRepository: InMemoryDevicesRepository) {}

  async deviceExists(targetDeviceId: string): Promise<boolean> {
    return [...this.devicesRepository.devices.values()].some(
      (device) => device.id === targetDeviceId && !device.revokedAt,
    );
  }

  async findByIdempotencyKey(idempotencyKey: string): Promise<DeviceCommand | null> {
    return (
      [...this.commands.values()].find((command) => command.idempotencyKey === idempotencyKey) ??
      null
    );
  }

  async createForDevice(input: CreateCommandInput): Promise<DeviceCommand> {
    const commandId = randomUUID();
    const now = new Date();
    const command: DeviceCommand = {
      id: commandId,
      commandType: input.commandType,
      payload: input.payload,
      idempotencyKey: input.idempotencyKey,
      priority: input.priority,
      expiresAt: input.expiresAt,
      status: "PENDING",
      createdBy: input.createdBy ?? null,
      createdAt: now,
      targets: [
        {
          id: randomUUID(),
          commandId,
          deviceId: input.deviceId,
          status: "PENDING",
          dispatchedAt: null,
          receivedAt: null,
          completedAt: null,
          result: null,
          error: null,
        },
      ],
    };

    this.commands.set(commandId, command);

    return command;
  }

  async findByIdForDevice(
    commandId: string,
    targetDeviceId: string,
  ): Promise<DeviceCommand | null> {
    const command = this.commands.get(commandId);

    if (!command || !command.targets.some((target) => target.deviceId === targetDeviceId)) {
      return null;
    }

    return command;
  }

  async findPendingForDevice(targetDeviceId: string, now: Date): Promise<DeviceCommand[]> {
    return [...this.commands.values()]
      .filter(
        (command) =>
          command.expiresAt.getTime() > now.getTime() &&
          !["SUCCEEDED", "FAILED", "EXPIRED", "CANCELLED"].includes(command.status) &&
          command.targets.some(
            (target) =>
              target.deviceId === targetDeviceId &&
              !["SUCCEEDED", "FAILED", "EXPIRED", "CANCELLED"].includes(target.status),
          ),
      )
      .sort(
        (left, right) =>
          right.priority - left.priority || left.createdAt.getTime() - right.createdAt.getTime(),
      );
  }

  async markQueued(commandId: string, targetDeviceId: string): Promise<DeviceCommand> {
    return this.updateCommand(commandId, targetDeviceId, {
      status: "QUEUED",
    });
  }

  async markDispatched(
    commandId: string,
    targetDeviceId: string,
    dispatchedAt: Date,
  ): Promise<DeviceCommand> {
    return this.updateCommand(commandId, targetDeviceId, {
      status: "DISPATCHED",
      dispatchedAt,
    });
  }

  async markReceived(
    commandId: string,
    targetDeviceId: string,
    receivedAt: Date,
  ): Promise<DeviceCommand> {
    return this.updateCommand(commandId, targetDeviceId, {
      status: "RECEIVED",
      receivedAt,
    });
  }

  async storeResult(input: {
    commandId: string;
    deviceId: string;
    status: CommandResultStatus;
    result?: unknown;
    error?: unknown;
    completedAt: Date;
  }): Promise<DeviceCommand> {
    return this.updateCommand(input.commandId, input.deviceId, {
      status: input.status,
      result: input.result,
      error: input.error,
      completedAt: input.completedAt,
    });
  }

  async expireStaleForDevice(targetDeviceId: string, now: Date): Promise<void> {
    for (const command of this.commands.values()) {
      if (command.expiresAt.getTime() > now.getTime()) {
        continue;
      }

      const target = command.targets.find((candidate) => candidate.deviceId === targetDeviceId);

      if (target && !["SUCCEEDED", "FAILED", "EXPIRED", "CANCELLED"].includes(target.status)) {
        target.status = "EXPIRED";
        command.status = "EXPIRED";
      }
    }
  }

  private updateCommand(
    commandId: string,
    targetDeviceId: string,
    targetPatch: Partial<CommandTarget>,
  ): DeviceCommand {
    const command = this.commands.get(commandId);

    if (!command) {
      throw new Error(`Missing test command ${commandId}`);
    }

    command.targets = command.targets.map((target) =>
      target.deviceId === targetDeviceId ? { ...target, ...targetPatch } : target,
    );
    command.status = targetPatch.status ?? command.status;
    this.commands.set(commandId, command);

    return command;
  }
}

class InMemoryCommandDispatchQueue implements CommandDispatchQueue {
  readonly jobs: CommandDispatchJob[] = [];

  async enqueue(input: CommandDispatchJob): Promise<void> {
    if (
      !this.jobs.some((job) => job.commandId === input.commandId && job.deviceId === input.deviceId)
    ) {
      this.jobs.push(input);
    }
  }
}

class InMemoryCommandDeliveryRouter implements CommandDeliveryRouter {
  readonly requests: CommandDeliveryRouteInput[] = [];

  constructor(private readonly delivered: boolean) {}

  async deliver(input: CommandDeliveryRouteInput): Promise<boolean> {
    this.requests.push(input);

    return this.delivered;
  }
}

class FakeCommandSocket implements CommandWebSocket {
  readyState = 1;
  readonly sentMessages: string[] = [];
  private closeListener: (() => void) | null = null;

  send(data: string): void {
    this.sentMessages.push(data);
  }

  close(): void {
    this.readyState = 3;
    this.closeListener?.();
  }

  on(event: "close", listener: () => void): void;
  on(event: "message", listener: (message: unknown) => void): void;
  on(event: "close" | "message", listener: (() => void) | ((message: unknown) => void)): void {
    if (event === "close") {
      this.closeListener = listener as () => void;
    }
  }
}

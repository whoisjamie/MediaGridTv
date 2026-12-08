import { AppError } from "@mediagrid/backend-core";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { readApiEnv } from "../../core/config/env";
import { MissingAccessTokenError } from "../auth/auth.errors";
import { PrismaAuthRepository, type AuthRepository } from "../auth/auth.repository";
import { AuthService } from "../auth/auth.service";
import { MissingDeviceAccessTokenError } from "../devices/devices.errors";
import { PrismaDevicesRepository, type DevicesRepository } from "../devices/devices.repository";
import { DevicesService } from "../devices/devices.service";
import { RedisCommandDeliveryRouter, type CommandDeliveryRouter } from "./commands.delivery-router";
import { CommandDispatcher } from "./commands.dispatcher";
import {
  BullMqCommandDispatchQueue,
  createCommandDispatchWorker,
  redisConnectionFromUrl,
  type CommandDispatchQueue,
} from "./commands.queue";
import { PrismaCommandsRepository, type CommandsRepository } from "./commands.repository";
import {
  AdminCreateCommandBodySchema,
  AdminCreateCommandParamsSchema,
  CommandResponseSchema,
  CommandResultBodySchema,
  PendingCommandsResponseSchema,
} from "./commands.schemas";
import { CommandsService } from "./commands.service";
import type { CommandResultStatus } from "./commands.types";
import {
  DeviceCommandSocketRegistry,
  sendAuthenticated,
  sendPong,
  type CommandWebSocket,
} from "./commands.websockets";

type CommandsRoutesOptions = {
  authRepository?: AuthRepository;
  devicesRepository?: DevicesRepository;
  commandsRepository?: CommandsRepository;
  commandDispatchQueue?: CommandDispatchQueue;
  commandSocketRegistry?: DeviceCommandSocketRegistry;
  commandDeliveryRouter?: CommandDeliveryRouter;
};

type CreateCommandParams = {
  id: string;
};

type CreateCommandBody = {
  commandType: string;
  payload: unknown;
  idempotencyKey: string;
  priority?: number;
  expiresAt: string;
};

type CommandParams = {
  id: string;
};

type CommandResultBody = {
  status: CommandResultStatus;
  result?: unknown;
  error?: unknown;
};

type DeviceWebSocketClientMessage =
  | {
      type: "AUTHENTICATE";
      accessToken: string;
    }
  | {
      type: "PING";
    };

export async function registerCommandsRoutes(
  app: FastifyInstance,
  options: CommandsRoutesOptions = {},
): Promise<void> {
  const env = readApiEnv();
  const commandSocketRegistry = options.commandSocketRegistry ?? new DeviceCommandSocketRegistry();
  const commandDispatchQueue =
    options.commandDispatchQueue ?? createCommandDispatchQueue(app, env.redisUrl);
  const commandDeliveryRouter =
    options.commandDeliveryRouter ??
    (await createCommandDeliveryRouter(app, commandSocketRegistry));
  const commandsService = new CommandsService(
    options.commandsRepository ?? createCommandsRepository(app),
    commandDispatchQueue,
  );
  const authService = new AuthService(options.authRepository ?? createAuthRepository(app), {
    accessSecret: env.jwtAccessSecret,
    issuer: env.jwtIssuer,
    audience: env.jwtAudience,
    accessTokenTtlSeconds: env.accessTokenTtlSeconds,
    refreshTokenTtlSeconds: env.refreshTokenTtlSeconds,
  });
  const devicesService = new DevicesService(
    options.devicesRepository ?? createDevicesRepository(app),
    {
      bootstrapSecret: env.deviceBootstrapSecret,
      accessSecret: env.deviceAccessSecret,
      issuer: env.jwtIssuer,
      audience: "mediagrid-device",
      accessTokenTtlSeconds: env.deviceTokenTtlSeconds,
      refreshTokenTtlSeconds: env.deviceRefreshTtlSeconds,
    },
  );
  const commandsRepository = options.commandsRepository ?? createCommandsRepository(app);

  registerCommandDispatcher(app, {
    redisUrl: env.redisUrl,
    commandsRepository,
    commandSocketRegistry,
    commandDeliveryRouter,
    commandDispatchQueue: options.commandDispatchQueue,
  });

  app.post<{ Params: CreateCommandParams; Body: CreateCommandBody }>(
    "/api/v1/admin/devices/:id/commands",
    {
      schema: {
        params: AdminCreateCommandParamsSchema,
        body: AdminCreateCommandBodySchema,
        response: {
          200: CommandResponseSchema,
        },
      },
    },
    async (request) => {
      const admin = await authService.getAuthorizedAdmin(
        getAdminBearerToken(request),
        "COMMAND_DISPATCH",
      );

      return {
        data: {
          command: await commandsService.createForDevice({
            deviceId: request.params.id,
            commandType: request.body.commandType,
            payload: request.body.payload,
            idempotencyKey: request.body.idempotencyKey,
            priority: request.body.priority,
            expiresAt: new Date(request.body.expiresAt),
            createdBy: admin.id,
          }),
        },
      };
    },
  );

  app.get(
    "/api/v1/device/commands/pending",
    {
      schema: {
        response: {
          200: PendingCommandsResponseSchema,
        },
      },
    },
    async (request) => {
      const device = await devicesService.getAuthenticatedDevice(getDeviceBearerToken(request));

      return {
        data: {
          commands: await commandsService.getPendingForDevice(device.id),
        },
      };
    },
  );

  app.post<{ Params: CommandParams }>(
    "/api/v1/device/commands/:id/ack",
    {
      schema: {
        params: AdminCreateCommandParamsSchema,
        response: {
          200: CommandResponseSchema,
        },
      },
    },
    async (request) => {
      const device = await devicesService.getAuthenticatedDevice(getDeviceBearerToken(request));

      return {
        data: {
          command: await commandsService.acknowledge(request.params.id, device.id),
        },
      };
    },
  );

  app.post<{ Params: CommandParams; Body: CommandResultBody }>(
    "/api/v1/device/commands/:id/result",
    {
      schema: {
        params: AdminCreateCommandParamsSchema,
        body: CommandResultBodySchema,
        response: {
          200: CommandResponseSchema,
        },
      },
    },
    async (request) => {
      const device = await devicesService.getAuthenticatedDevice(getDeviceBearerToken(request));

      return {
        data: {
          command: await commandsService.storeResult({
            commandId: request.params.id,
            deviceId: device.id,
            status: request.body.status,
            result: request.body.result,
            error: request.body.error,
          }),
        },
      };
    },
  );

  app.get(
    "/api/v1/device/ws",
    {
      websocket: true,
    },
    (socket) => {
      const commandSocket = socket as CommandWebSocket;
      let authenticatedDeviceId: string | null = null;
      const authTimeout = setTimeout(() => {
        if (!authenticatedDeviceId) {
          commandSocket.close(1008, "Authentication required.");
        }
      }, 10_000);

      commandSocket.on("close", () => {
        clearTimeout(authTimeout);
      });

      commandSocket.on("message", (message) => {
        void handleDeviceWebSocketMessage({
          message,
          socket: commandSocket,
          devicesService,
          commandSocketRegistry,
          getAuthenticatedDeviceId: () => authenticatedDeviceId,
          setAuthenticatedDeviceId: (deviceId) => {
            authenticatedDeviceId = deviceId;
            clearTimeout(authTimeout);
          },
        });
      });
    },
  );
}

function createCommandDispatchQueue(
  app: FastifyInstance,
  redisUrl: string,
): CommandDispatchQueue | undefined {
  if (!app.redis) {
    return undefined;
  }

  const queue = new BullMqCommandDispatchQueue(redisConnectionFromUrl(redisUrl));
  app.addHook("onClose", async () => {
    await queue.close();
  });

  return queue;
}

function registerCommandDispatcher(
  app: FastifyInstance,
  options: {
    redisUrl: string;
    commandsRepository: CommandsRepository;
    commandSocketRegistry: DeviceCommandSocketRegistry;
    commandDeliveryRouter?: CommandDeliveryRouter;
    commandDispatchQueue?: CommandDispatchQueue;
  },
): void {
  if (!app.redis || options.commandDispatchQueue) {
    return;
  }

  const dispatcher = new CommandDispatcher(
    options.commandsRepository,
    options.commandSocketRegistry,
    options.commandDeliveryRouter,
  );
  const worker = createCommandDispatchWorker(redisConnectionFromUrl(options.redisUrl), dispatcher);

  app.addHook("onClose", async () => {
    await worker.close();
  });
}

async function createCommandDeliveryRouter(
  app: FastifyInstance,
  commandSocketRegistry: DeviceCommandSocketRegistry,
): Promise<CommandDeliveryRouter | undefined> {
  if (!app.redis) {
    return undefined;
  }

  const router = new RedisCommandDeliveryRouter(
    app.redis.duplicate(),
    app.redis.duplicate(),
    commandSocketRegistry,
  );
  await router.start();
  app.addHook("onClose", async () => {
    await router.close();
  });

  return router;
}

async function handleDeviceWebSocketMessage(input: {
  message: unknown;
  socket: CommandWebSocket;
  devicesService: DevicesService;
  commandSocketRegistry: DeviceCommandSocketRegistry;
  getAuthenticatedDeviceId(): string | null;
  setAuthenticatedDeviceId(deviceId: string): void;
}): Promise<void> {
  const clientMessage = parseClientMessage(input.message);

  if (!clientMessage) {
    input.socket.close(1008, "Invalid message.");

    return;
  }

  if (clientMessage.type === "PING") {
    const deviceId = input.getAuthenticatedDeviceId();

    if (!deviceId) {
      input.socket.close(1008, "Authentication required.");

      return;
    }

    // Heartbeat keeps lastSeenAt fresh so the scheduler's stale sweep skips this device.
    await input.devicesService.markOnline(deviceId).catch(() => undefined);
    sendPong(input.socket);

    return;
  }

  try {
    const device = await input.devicesService.getAuthenticatedDevice(clientMessage.accessToken);
    input.commandSocketRegistry.register(device.id, input.socket);
    input.setAuthenticatedDeviceId(device.id);
    await input.devicesService.markOnline(device.id).catch(() => undefined);

    // Registered after the registry's own close listener, so hasConnection reflects
    // the post-removal state: only the device's last socket flips it OFFLINE.
    input.socket.on("close", () => {
      if (!input.commandSocketRegistry.hasConnection(device.id)) {
        void input.devicesService.markOffline(device.id).catch(() => undefined);
      }
    });

    sendAuthenticated(input.socket, device.id);
  } catch {
    input.socket.close(1008, "Authentication failed.");
  }
}

function parseClientMessage(message: unknown): DeviceWebSocketClientMessage | null {
  try {
    const parsed = JSON.parse(messageToString(message)) as Partial<DeviceWebSocketClientMessage>;

    if (parsed.type === "PING") {
      return { type: "PING" };
    }

    if (parsed.type === "AUTHENTICATE" && typeof parsed.accessToken === "string") {
      return {
        type: "AUTHENTICATE",
        accessToken: parsed.accessToken,
      };
    }

    return null;
  } catch {
    return null;
  }
}

function messageToString(message: unknown): string {
  if (typeof message === "string") {
    return message;
  }

  if (Buffer.isBuffer(message)) {
    return message.toString("utf8");
  }

  if (message instanceof ArrayBuffer) {
    return Buffer.from(message).toString("utf8");
  }

  if (Array.isArray(message) && message.every((item) => Buffer.isBuffer(item))) {
    return Buffer.concat(message).toString("utf8");
  }

  return "";
}

function getAdminBearerToken(request: FastifyRequest): string {
  const token = getBearerToken(request);

  if (!token) {
    throw new MissingAccessTokenError();
  }

  return token;
}

function getDeviceBearerToken(request: FastifyRequest): string {
  const token = getBearerToken(request);

  if (!token) {
    throw new MissingDeviceAccessTokenError();
  }

  return token;
}

function getBearerToken(request: FastifyRequest): string | null {
  const authorizationHeader = request.headers.authorization;

  if (!authorizationHeader) {
    return null;
  }

  const [scheme, token, extra] = authorizationHeader.split(" ");

  if (scheme !== "Bearer" || !token || extra) {
    return null;
  }

  return token;
}

function createAuthRepository(app: FastifyInstance): AuthRepository {
  if (!app.prisma) {
    throw new AppError("PRISMA_UNAVAILABLE", "Prisma is not registered.", 500);
  }

  return new PrismaAuthRepository(app.prisma);
}

function createDevicesRepository(app: FastifyInstance): DevicesRepository {
  if (!app.prisma) {
    throw new AppError("PRISMA_UNAVAILABLE", "Prisma is not registered.", 500);
  }

  return new PrismaDevicesRepository(app.prisma);
}

function createCommandsRepository(app: FastifyInstance): CommandsRepository {
  if (!app.prisma) {
    throw new AppError("PRISMA_UNAVAILABLE", "Prisma is not registered.", 500);
  }

  return new PrismaCommandsRepository(app.prisma);
}

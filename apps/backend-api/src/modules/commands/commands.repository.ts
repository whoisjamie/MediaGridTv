import { Prisma, type PrismaClient } from "@mediagrid/database";
import type {
  CommandResultStatus,
  CommandTarget,
  CreateCommandInput,
  DeviceCommand,
} from "./commands.types";

export interface CommandsRepository {
  deviceExists(deviceId: string): Promise<boolean>;
  findByIdempotencyKey(idempotencyKey: string): Promise<DeviceCommand | null>;
  createForDevice(input: CreateCommandInput): Promise<DeviceCommand>;
  findByIdForDevice(commandId: string, deviceId: string): Promise<DeviceCommand | null>;
  findPendingForDevice(deviceId: string, now: Date): Promise<DeviceCommand[]>;
  markQueued(commandId: string, deviceId: string): Promise<DeviceCommand>;
  markDispatched(commandId: string, deviceId: string, dispatchedAt: Date): Promise<DeviceCommand>;
  markReceived(commandId: string, deviceId: string, receivedAt: Date): Promise<DeviceCommand>;
  storeResult(input: {
    commandId: string;
    deviceId: string;
    status: CommandResultStatus;
    result?: unknown;
    error?: unknown;
    completedAt: Date;
  }): Promise<DeviceCommand>;
  expireStaleForDevice(deviceId: string, now: Date): Promise<void>;
}

export class PrismaCommandsRepository implements CommandsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async deviceExists(deviceId: string): Promise<boolean> {
    const device = await this.prisma.device.findFirst({
      where: {
        id: deviceId,
        revokedAt: null,
      },
      select: {
        id: true,
      },
    });

    return Boolean(device);
  }

  async findByIdempotencyKey(idempotencyKey: string): Promise<DeviceCommand | null> {
    return this.prisma.deviceCommand.findUnique({
      where: { idempotencyKey },
      select: commandSelect,
    });
  }

  async createForDevice(input: CreateCommandInput): Promise<DeviceCommand> {
    return this.prisma.deviceCommand.create({
      data: {
        commandType: input.commandType,
        payload: toJson(input.payload),
        idempotencyKey: input.idempotencyKey,
        priority: input.priority,
        expiresAt: input.expiresAt,
        status: "PENDING",
        createdBy: input.createdBy ?? null,
        targets: {
          create: {
            deviceId: input.deviceId,
            status: "PENDING",
          },
        },
      },
      select: commandSelect,
    });
  }

  async findByIdForDevice(commandId: string, deviceId: string): Promise<DeviceCommand | null> {
    return this.prisma.deviceCommand.findFirst({
      where: {
        id: commandId,
        targets: {
          some: {
            deviceId,
          },
        },
      },
      select: commandSelect,
    });
  }

  async findPendingForDevice(deviceId: string, now: Date): Promise<DeviceCommand[]> {
    return this.prisma.deviceCommand.findMany({
      where: {
        expiresAt: { gt: now },
        status: {
          in: ["PENDING", "QUEUED", "DISPATCHED", "RECEIVED", "EXECUTING"],
        },
        targets: {
          some: {
            deviceId,
            status: {
              in: ["PENDING", "QUEUED", "DISPATCHED", "RECEIVED", "EXECUTING"],
            },
          },
        },
      },
      orderBy: [{ priority: "desc" }, { createdAt: "asc" }],
      select: commandSelect,
    });
  }

  async markQueued(commandId: string, deviceId: string): Promise<DeviceCommand> {
    await this.prisma.$transaction([
      this.prisma.commandTarget.updateMany({
        where: {
          commandId,
          deviceId,
          status: "PENDING",
        },
        data: {
          status: "QUEUED",
        },
      }),
      this.prisma.deviceCommand.updateMany({
        where: {
          id: commandId,
          status: "PENDING",
        },
        data: {
          status: "QUEUED",
        },
      }),
    ]);

    return this.findRequiredForDevice(commandId, deviceId);
  }

  async markDispatched(
    commandId: string,
    deviceId: string,
    dispatchedAt: Date,
  ): Promise<DeviceCommand> {
    await this.prisma.$transaction([
      this.prisma.commandTarget.updateMany({
        where: {
          commandId,
          deviceId,
          status: {
            in: ["PENDING", "QUEUED"],
          },
        },
        data: {
          status: "DISPATCHED",
          dispatchedAt,
        },
      }),
      this.prisma.deviceCommand.updateMany({
        where: {
          id: commandId,
          status: {
            in: ["PENDING", "QUEUED"],
          },
        },
        data: {
          status: "DISPATCHED",
        },
      }),
    ]);

    return this.findRequiredForDevice(commandId, deviceId);
  }

  async markReceived(
    commandId: string,
    deviceId: string,
    receivedAt: Date,
  ): Promise<DeviceCommand> {
    await this.prisma.commandTarget.update({
      where: {
        commandId_deviceId: {
          commandId,
          deviceId,
        },
      },
      data: {
        status: "RECEIVED",
        receivedAt,
      },
    });

    return this.prisma.deviceCommand.update({
      where: { id: commandId },
      data: {
        status: "RECEIVED",
      },
      select: commandSelect,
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
    await this.prisma.commandTarget.update({
      where: {
        commandId_deviceId: {
          commandId: input.commandId,
          deviceId: input.deviceId,
        },
      },
      data: {
        status: input.status,
        result: input.result === undefined ? undefined : toNullableJson(input.result),
        error: input.error === undefined ? undefined : toNullableJson(input.error),
        completedAt: input.completedAt,
      },
    });

    return this.prisma.deviceCommand.update({
      where: { id: input.commandId },
      data: {
        status: input.status,
      },
      select: commandSelect,
    });
  }

  async expireStaleForDevice(deviceId: string, now: Date): Promise<void> {
    const staleCommands = await this.prisma.deviceCommand.findMany({
      where: {
        expiresAt: { lte: now },
        status: {
          in: ["PENDING", "QUEUED", "DISPATCHED", "RECEIVED", "EXECUTING"],
        },
        targets: {
          some: {
            deviceId,
            status: {
              in: ["PENDING", "QUEUED", "DISPATCHED", "RECEIVED", "EXECUTING"],
            },
          },
        },
      },
      select: {
        id: true,
      },
    });

    if (staleCommands.length === 0) {
      return;
    }

    const commandIds = staleCommands.map((command) => command.id);
    await this.prisma.$transaction([
      this.prisma.commandTarget.updateMany({
        where: {
          commandId: { in: commandIds },
          deviceId,
        },
        data: {
          status: "EXPIRED",
        },
      }),
      this.prisma.deviceCommand.updateMany({
        where: {
          id: { in: commandIds },
        },
        data: {
          status: "EXPIRED",
        },
      }),
    ]);
  }

  private async findRequiredForDevice(commandId: string, deviceId: string): Promise<DeviceCommand> {
    const command = await this.findByIdForDevice(commandId, deviceId);

    if (!command) {
      throw new Error(`Command ${commandId} was not found for device ${deviceId}.`);
    }

    return command;
  }
}

const commandSelect = {
  id: true,
  commandType: true,
  payload: true,
  idempotencyKey: true,
  priority: true,
  expiresAt: true,
  status: true,
  createdBy: true,
  createdAt: true,
  targets: {
    select: {
      id: true,
      commandId: true,
      deviceId: true,
      status: true,
      dispatchedAt: true,
      receivedAt: true,
      completedAt: true,
      result: true,
      error: true,
    },
  },
} as const;

function toJson(value: unknown): Prisma.InputJsonValue | Prisma.JsonNullValueInput {
  if (value === undefined) {
    return Prisma.JsonNull;
  }

  const normalized = JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue | null;

  return normalized === null ? Prisma.JsonNull : normalized;
}

function toNullableJson(value: unknown): Prisma.NullableJsonNullValueInput | Prisma.InputJsonValue {
  if (value === undefined || value === null) {
    return Prisma.JsonNull;
  }

  const normalized = JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue | null;

  return normalized === null ? Prisma.JsonNull : normalized;
}

export function getTargetForDevice(command: DeviceCommand, deviceId: string): CommandTarget | null {
  return command.targets.find((target) => target.deviceId === deviceId) ?? null;
}

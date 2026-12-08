import { Prisma, type PrismaClient } from "@mediagrid/database";

export interface SchedulerRepository {
  findActiveSchedules(): Promise<ActiveScheduleRecord[]>;
  hasBroadcastEventInMinute(
    scheduleId: string,
    minuteStart: Date,
    minuteEnd: Date,
  ): Promise<boolean>;
  createScheduleBroadcastEvent(input: { videoId: string; scheduleId: string }): Promise<{
    id: string;
  }>;
  listOnlineDeviceIds(): Promise<string[]>;
  createOrFindDeviceCommand(
    input: CreateScheduledDeviceCommandInput,
  ): Promise<ScheduledDeviceCommand>;
  markCommandQueued(commandId: string, deviceId: string): Promise<void>;
}

export type ActiveScheduleRecord = {
  id: string;
  videoId: string;
  daysOfWeek: number[];
  timeOfDay: string;
};

export type CreateScheduledDeviceCommandInput = {
  deviceId: string;
  commandType: string;
  payload: unknown;
  idempotencyKey: string;
  priority: number;
  expiresAt: Date;
  createdBy?: string | null;
};

export type ScheduledDeviceCommand = {
  id: string;
  priority: number;
  expiresAt: Date;
  targetStatus: ScheduledCommandStatus | null;
};

type ScheduledCommandStatus =
  | "PENDING"
  | "QUEUED"
  | "DISPATCHED"
  | "RECEIVED"
  | "EXECUTING"
  | "SUCCEEDED"
  | "FAILED"
  | "EXPIRED"
  | "CANCELLED";

export class PrismaSchedulerRepository implements SchedulerRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findActiveSchedules(): Promise<ActiveScheduleRecord[]> {
    return this.prisma.videoSchedule.findMany({
      where: {
        isActive: true,
        video: {
          deletedAt: null,
          status: "PUBLISHED",
        },
      },
      select: {
        id: true,
        videoId: true,
        daysOfWeek: true,
        timeOfDay: true,
      },
    });
  }

  async hasBroadcastEventInMinute(
    scheduleId: string,
    minuteStart: Date,
    minuteEnd: Date,
  ): Promise<boolean> {
    const existing = await this.prisma.broadcastEvent.findFirst({
      where: {
        scheduleId,
        triggeredAt: {
          gte: minuteStart,
          lt: minuteEnd,
        },
      },
      select: { id: true },
    });

    return Boolean(existing);
  }

  async createScheduleBroadcastEvent(input: {
    videoId: string;
    scheduleId: string;
  }): Promise<{ id: string }> {
    return this.prisma.broadcastEvent.create({
      data: {
        videoId: input.videoId,
        scheduleId: input.scheduleId,
        triggerSource: "SCHEDULE",
      },
      select: { id: true },
    });
  }

  async listOnlineDeviceIds(): Promise<string[]> {
    const devices = await this.prisma.device.findMany({
      where: {
        status: "ONLINE",
        revokedAt: null,
      },
      select: {
        id: true,
      },
    });

    return devices.map((device) => device.id);
  }

  async createOrFindDeviceCommand(
    input: CreateScheduledDeviceCommandInput,
  ): Promise<ScheduledDeviceCommand> {
    const existingCommand = await this.prisma.deviceCommand.findUnique({
      where: {
        idempotencyKey: input.idempotencyKey,
      },
      select: scheduledCommandSelect(input.deviceId),
    });

    if (existingCommand) {
      return toScheduledDeviceCommand(existingCommand);
    }

    try {
      const command = await this.prisma.deviceCommand.create({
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
        select: scheduledCommandSelect(input.deviceId),
      });

      return toScheduledDeviceCommand(command);
    } catch (error) {
      if (!isUniqueConstraintError(error)) {
        throw error;
      }

      const command = await this.prisma.deviceCommand.findUnique({
        where: {
          idempotencyKey: input.idempotencyKey,
        },
        select: scheduledCommandSelect(input.deviceId),
      });

      if (!command) {
        throw error;
      }

      return toScheduledDeviceCommand(command);
    }
  }

  async markCommandQueued(commandId: string, deviceId: string): Promise<void> {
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
  }
}

function scheduledCommandSelect(deviceId: string) {
  return {
    id: true,
    priority: true,
    expiresAt: true,
    targets: {
      where: {
        deviceId,
      },
      take: 1,
      select: {
        status: true,
      },
    },
  } as const;
}

function toScheduledDeviceCommand(command: {
  id: string;
  priority: number;
  expiresAt: Date;
  targets: Array<{ status: ScheduledCommandStatus }>;
}): ScheduledDeviceCommand {
  return {
    id: command.id,
    priority: command.priority,
    expiresAt: command.expiresAt,
    targetStatus: command.targets[0]?.status ?? null,
  };
}

function toJson(value: unknown): Prisma.InputJsonValue | Prisma.JsonNullValueInput {
  if (value === undefined) {
    return Prisma.JsonNull;
  }

  const normalized = JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue | null;

  return normalized === null ? Prisma.JsonNull : normalized;
}

function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

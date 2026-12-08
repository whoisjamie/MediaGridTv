import {
  createPlayVideoCommandPayload,
  playVideoCommandIdempotencyKey,
  playVideoCommandPriority,
  type CommandDispatchJob,
} from "@mediagrid/command-contracts";
import type { SchedulerRepository } from "./scheduler.repository";
import type { SchedulerRunResult } from "./scheduler.types";

export interface SchedulerCommandDispatchQueue {
  enqueue(input: CommandDispatchJob): Promise<void>;
}

const defaultBroadcastTimezone = "Asia/Tashkent";

export class SchedulerService {
  private readonly timezone: string;

  constructor(
    private readonly schedulerRepository: SchedulerRepository,
    private readonly commandDispatchQueue?: SchedulerCommandDispatchQueue,
    options: {
      timezone?: string;
    } = {},
  ) {
    this.timezone = options.timezone ?? defaultBroadcastTimezone;
  }

  async runDueTransitions(now = new Date()): Promise<SchedulerRunResult> {
    const schedules = await this.schedulerRepository.findActiveSchedules();
    const { dayOfWeek, timeOfDay } = zonedDayAndTime(now, this.timezone);
    const dueSchedules = schedules.filter(
      (schedule) => schedule.daysOfWeek.includes(dayOfWeek) && schedule.timeOfDay === timeOfDay,
    );

    let broadcastsFired = 0;
    let commandsQueued = 0;

    for (const schedule of dueSchedules) {
      const minuteStart = startOfMinuteUtc(now);
      const minuteEnd = new Date(minuteStart.getTime() + 60_000);
      const alreadyFired = await this.schedulerRepository.hasBroadcastEventInMinute(
        schedule.id,
        minuteStart,
        minuteEnd,
      );

      if (alreadyFired) {
        continue;
      }

      const broadcastEvent = await this.schedulerRepository.createScheduleBroadcastEvent({
        videoId: schedule.videoId,
        scheduleId: schedule.id,
      });
      broadcastsFired += 1;

      const payload = createPlayVideoCommandPayload(
        { broadcastEventId: broadcastEvent.id, videoId: schedule.videoId },
        { serverTime: now },
      );
      const expiresAt = new Date(now.getTime() + 2 * 60 * 1000);
      const deviceIds = await this.schedulerRepository.listOnlineDeviceIds();

      for (const deviceId of deviceIds) {
        const command = await this.schedulerRepository.createOrFindDeviceCommand({
          deviceId,
          commandType: "PLAY_VIDEO",
          payload,
          idempotencyKey: playVideoCommandIdempotencyKey(broadcastEvent.id, deviceId),
          priority: playVideoCommandPriority(),
          expiresAt,
        });

        if (command.targetStatus !== "PENDING" || command.expiresAt.getTime() <= now.getTime()) {
          continue;
        }

        if (this.commandDispatchQueue) {
          await this.commandDispatchQueue.enqueue({
            commandId: command.id,
            deviceId,
            priority: command.priority,
            expiresAt: command.expiresAt.toISOString(),
            enqueuedAt: now.toISOString(),
          });
          await this.schedulerRepository.markCommandQueued(command.id, deviceId);
          commandsQueued += 1;
        }
      }
    }

    return { broadcastsFired, commandsQueued };
  }
}

const weekdayIndex: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

function zonedDayAndTime(now: Date, timezone: string): { dayOfWeek: number; timeOfDay: string } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const weekday = parts.find((part) => part.type === "weekday")?.value ?? "Sun";
  const rawHour = parts.find((part) => part.type === "hour")?.value ?? "00";
  const minute = parts.find((part) => part.type === "minute")?.value ?? "00";
  // Some locales render midnight as "24" under hour12:false.
  const hour = rawHour === "24" ? "00" : rawHour.padStart(2, "0");

  return {
    dayOfWeek: weekdayIndex[weekday] ?? 0,
    timeOfDay: `${hour}:${minute.padStart(2, "0")}`,
  };
}

function startOfMinuteUtc(now: Date): Date {
  return new Date(Math.floor(now.getTime() / 60_000) * 60_000);
}

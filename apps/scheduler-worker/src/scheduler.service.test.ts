import { describe, expect, it } from "vitest";
import type { CommandDispatchJob } from "@mediagrid/command-contracts";
import type {
  ActiveScheduleRecord,
  CreateScheduledDeviceCommandInput,
  ScheduledDeviceCommand,
  SchedulerRepository,
} from "./scheduler.repository";
import { SchedulerService, type SchedulerCommandDispatchQueue } from "./scheduler.service";

const scheduleId = "11111111-1111-4111-8111-111111111111";
const deviceId = "22222222-2222-4222-8222-222222222222";
const videoId = "33333333-3333-4333-8333-333333333333";

// 2026-07-02 is a Thursday.
const thursdayAt1800Utc = new Date("2026-07-02T18:00:03.000Z");

describe("SchedulerService", () => {
  it("fires a due schedule and dispatches PLAY_VIDEO to online devices", async () => {
    const repository = new InMemorySchedulerRepository({
      schedules: [videoSchedule()],
      onlineDeviceIds: [deviceId],
    });
    const commandDispatchQueue = new InMemoryCommandDispatchQueue();
    const result = await new SchedulerService(repository, commandDispatchQueue, {
      timezone: "UTC",
    }).runDueTransitions(thursdayAt1800Utc);

    expect(result).toEqual({ broadcastsFired: 1, commandsQueued: 1 });
    expect(repository.createdBroadcastEvents).toEqual([{ videoId, scheduleId }]);
    expect(repository.createdCommands[0]).toMatchObject({
      commandType: "PLAY_VIDEO",
      idempotencyKey: `broadcast:broadcast-1:${deviceId}`,
    });
    expect(repository.createdCommands[0]?.payload).toMatchObject({
      broadcastEventId: "broadcast-1",
      videoId,
      countdownSeconds: 5,
      serverTime: thursdayAt1800Utc.toISOString(),
    });
    expect(commandDispatchQueue.jobs).toEqual([
      {
        commandId: "command-1",
        deviceId,
        priority: 100,
        expiresAt: new Date(thursdayAt1800Utc.getTime() + 2 * 60 * 1000).toISOString(),
        enqueuedAt: thursdayAt1800Utc.toISOString(),
      },
    ]);
  });

  it("does not fire a schedule on a day it is not configured for", async () => {
    const repository = new InMemorySchedulerRepository({
      schedules: [videoSchedule({ daysOfWeek: [1, 2] })], // Mon, Tue only
      onlineDeviceIds: [deviceId],
    });
    const result = await new SchedulerService(repository, undefined, {
      timezone: "UTC",
    }).runDueTransitions(thursdayAt1800Utc);

    expect(result).toEqual({ broadcastsFired: 0, commandsQueued: 0 });
    expect(repository.createdBroadcastEvents).toEqual([]);
  });

  it("does not fire a schedule outside its configured minute", async () => {
    const repository = new InMemorySchedulerRepository({
      schedules: [videoSchedule({ timeOfDay: "18:01" })],
      onlineDeviceIds: [deviceId],
    });
    const result = await new SchedulerService(repository, undefined, {
      timezone: "UTC",
    }).runDueTransitions(thursdayAt1800Utc);

    expect(result).toEqual({ broadcastsFired: 0, commandsQueued: 0 });
  });

  it("does not double-fire a schedule that already broadcast within the same minute", async () => {
    const repository = new InMemorySchedulerRepository({
      schedules: [videoSchedule()],
      onlineDeviceIds: [deviceId],
      alreadyFired: true,
    });
    const result = await new SchedulerService(repository, undefined, {
      timezone: "UTC",
    }).runDueTransitions(thursdayAt1800Utc);

    expect(result).toEqual({ broadcastsFired: 0, commandsQueued: 0 });
    expect(repository.createdBroadcastEvents).toEqual([]);
  });

  it("fires correctly across a UTC day boundary for a timezone ahead of UTC", async () => {
    // 23:30 Asia/Tashkent (UTC+5) on Thursday 2026-07-02 is 18:30 UTC the same day.
    const repository = new InMemorySchedulerRepository({
      schedules: [videoSchedule({ timeOfDay: "23:30" })],
      onlineDeviceIds: [deviceId],
    });
    const result = await new SchedulerService(repository, undefined, {
      timezone: "Asia/Tashkent",
    }).runDueTransitions(new Date("2026-07-02T18:30:00.000Z"));

    expect(result).toEqual({ broadcastsFired: 1, commandsQueued: 0 });
  });

  it("does not requeue commands that were already queued by an earlier retry", async () => {
    const repository = new InMemorySchedulerRepository({
      schedules: [videoSchedule()],
      onlineDeviceIds: [deviceId],
      existingCommandStatus: "QUEUED",
    });
    const commandDispatchQueue = new InMemoryCommandDispatchQueue();
    const result = await new SchedulerService(repository, commandDispatchQueue, {
      timezone: "UTC",
    }).runDueTransitions(thursdayAt1800Utc);

    expect(result).toEqual({ broadcastsFired: 1, commandsQueued: 0 });
    expect(commandDispatchQueue.jobs).toEqual([]);
  });

  it("defaults scheduler ticks to the current time", async () => {
    const repository = new InMemorySchedulerRepository();

    await new SchedulerService(repository).runDueTransitions();

    expect(repository.findActiveSchedulesCallCount).toBe(1);
  });
});

class InMemorySchedulerRepository implements SchedulerRepository {
  readonly createdBroadcastEvents: Array<{ videoId: string; scheduleId: string }> = [];
  readonly createdCommands: CreateScheduledDeviceCommandInput[] = [];
  readonly queuedCommands: Array<{ commandId: string; deviceId: string }> = [];
  findActiveSchedulesCallCount = 0;
  private commandCounter = 0;
  private broadcastCounter = 0;

  constructor(
    private readonly options: {
      schedules?: ActiveScheduleRecord[];
      onlineDeviceIds?: string[];
      alreadyFired?: boolean;
      existingCommandStatus?: ScheduledDeviceCommand["targetStatus"];
    } = {},
  ) {}

  async findActiveSchedules(): Promise<ActiveScheduleRecord[]> {
    this.findActiveSchedulesCallCount += 1;

    return this.options.schedules ?? [];
  }

  async hasBroadcastEventInMinute(): Promise<boolean> {
    return this.options.alreadyFired ?? false;
  }

  async createScheduleBroadcastEvent(input: {
    videoId: string;
    scheduleId: string;
  }): Promise<{ id: string }> {
    this.createdBroadcastEvents.push(input);
    this.broadcastCounter += 1;

    return { id: `broadcast-${this.broadcastCounter}` };
  }

  async listOnlineDeviceIds(): Promise<string[]> {
    return this.options.onlineDeviceIds ?? [];
  }

  async createOrFindDeviceCommand(
    input: CreateScheduledDeviceCommandInput,
  ): Promise<ScheduledDeviceCommand> {
    this.createdCommands.push(input);
    this.commandCounter += 1;

    return {
      id: `command-${this.commandCounter}`,
      priority: input.priority,
      expiresAt: input.expiresAt,
      targetStatus: this.options.existingCommandStatus ?? "PENDING",
    };
  }

  async markCommandQueued(commandId: string, deviceId: string): Promise<void> {
    this.queuedCommands.push({ commandId, deviceId });
  }
}

class InMemoryCommandDispatchQueue implements SchedulerCommandDispatchQueue {
  readonly jobs: CommandDispatchJob[] = [];

  async enqueue(input: CommandDispatchJob): Promise<void> {
    this.jobs.push(input);
  }
}

function videoSchedule(overrides: Partial<ActiveScheduleRecord> = {}): ActiveScheduleRecord {
  return {
    id: scheduleId,
    videoId,
    daysOfWeek: overrides.daysOfWeek ?? [4], // Thursday
    timeOfDay: overrides.timeOfDay ?? "18:00",
  };
}

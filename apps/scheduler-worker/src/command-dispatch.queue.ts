import { Queue, type JobsOptions } from "bullmq";
import {
  commandDispatchJobName,
  commandDispatchQueueName,
  type CommandDispatchJob,
} from "@mediagrid/command-contracts";
import type { RedisOptions } from "ioredis";
import type { SchedulerCommandDispatchQueue } from "./scheduler.service";

export class BullMqSchedulerCommandDispatchQueue implements SchedulerCommandDispatchQueue {
  private readonly queue: Queue<CommandDispatchJob>;

  constructor(connection: RedisOptions) {
    this.queue = new Queue<CommandDispatchJob>(commandDispatchQueueName, {
      connection,
      defaultJobOptions: commandDispatchJobOptions,
    });
    // An unobserved "error" event kills the process; log and keep working.
    this.queue.on("error", (error) => {
      console.error({ queue: commandDispatchQueueName, error: error.message }, "Queue error");
    });
  }

  async enqueue(input: CommandDispatchJob): Promise<void> {
    await this.queue.add(commandDispatchJobName, input, {
      ...commandDispatchJobOptions,
      jobId: `${input.commandId}:${input.deviceId}`,
      priority: toBullMqPriority(input.priority),
    });
  }

  async close(): Promise<void> {
    await this.queue.close();
  }
}

function toBullMqPriority(priority: number): number {
  return Math.max(1, 101 - Math.max(0, Math.min(priority, 100)));
}

const commandDispatchRemoveOnComplete = {
  age: 3_600,
  count: 10_000,
};

const commandDispatchJobOptions: JobsOptions = {
  attempts: 5,
  backoff: {
    type: "exponential",
    delay: 1_000,
  },
  removeOnComplete: commandDispatchRemoveOnComplete,
  removeOnFail: false,
};

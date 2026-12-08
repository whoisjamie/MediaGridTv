import { Queue, Worker, type Job, type JobsOptions } from "bullmq";
import {
  commandDispatchJobName,
  commandDispatchQueueName,
  type CommandDispatchJob,
} from "@mediagrid/command-contracts";
import type { RedisOptions } from "ioredis";
import type { CommandDispatcher, CommandDispatchResult } from "./commands.dispatcher";

export type { CommandDispatchJob } from "@mediagrid/command-contracts";

export interface CommandDispatchQueue {
  enqueue(input: CommandDispatchJob): Promise<void>;
  close?(): Promise<void>;
}

export class BullMqCommandDispatchQueue implements CommandDispatchQueue {
  private readonly queue: Queue<CommandDispatchJob>;

  constructor(connection: RedisOptions) {
    this.queue = new Queue<CommandDispatchJob>(commandDispatchQueueName, {
      connection,
      defaultJobOptions: commandDispatchJobOptions,
    });
    // An unobserved "error" event kills the process; log and keep serving.
    this.queue.on("error", (error) => {
      console.error({ queue: commandDispatchQueueName, error: error.message }, "Queue error");
    });
  }

  async enqueue(input: CommandDispatchJob): Promise<void> {
    await this.queue.add(commandDispatchJobName, input, {
      ...commandDispatchJobOptions,
      // BullMQ rejects custom job IDs containing ":" unless they have exactly
      // three segments (a legacy repeatable-job format); UUIDs never contain
      // ":", so this separator is unambiguous and safe.
      jobId: `${input.commandId}__${input.deviceId}`,
      priority: toBullMqPriority(input.priority),
    });
  }

  async close(): Promise<void> {
    await this.queue.close();
  }
}

export function createCommandDispatchWorker(
  connection: RedisOptions,
  dispatcher: CommandDispatcher,
): Worker<CommandDispatchJob> {
  const worker = new Worker<CommandDispatchJob>(
    commandDispatchQueueName,
    async (job: Job<CommandDispatchJob>) => processCommandDispatchJob(dispatcher, job),
    {
      connection,
      concurrency: 50,
      maxStalledCount: 2,
      removeOnComplete: commandDispatchRemoveOnComplete,
    },
  );

  // An unobserved "error" event kills the process; log and keep serving.
  worker.on("error", (error) => {
    console.error(
      { worker: commandDispatchQueueName, error: error.message },
      "Command dispatch worker error",
    );
  });

  return worker;
}

export async function processCommandDispatchJob(
  dispatcher: CommandDispatcher,
  job: Pick<Job<CommandDispatchJob>, "data">,
  timeoutMs = 5_000,
): Promise<CommandDispatchResult> {
  const result = await withTimeout(dispatcher.dispatch(job.data), timeoutMs);

  if (result.status === "OFFLINE") {
    throw new Error(
      `Device ${job.data.deviceId} is offline for command ${job.data.commandId}; retrying dispatch.`,
    );
  }

  return result;
}

export function redisConnectionFromUrl(redisUrl: string): RedisOptions {
  const parsedRedisUrl = new URL(redisUrl);

  return {
    host: parsedRedisUrl.hostname,
    port: Number(parsedRedisUrl.port || 6379),
    username: parsedRedisUrl.username || undefined,
    password: parsedRedisUrl.password || undefined,
    maxRetriesPerRequest: null,
  };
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

async function withTimeout<T>(operation: Promise<T>, timeoutMs: number): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined;

  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => {
          reject(new Error(`Command dispatch timed out after ${timeoutMs}ms.`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timeout) {
      clearTimeout(timeout);
    }
  }
}

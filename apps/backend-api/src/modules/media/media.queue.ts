import {
  mediaProcessingJobName,
  mediaProcessingQueueName,
  type MediaProcessingJob,
} from "@mediagrid/media-contracts";
import { Queue } from "bullmq";
import type { RedisOptions } from "ioredis";

export interface MediaProcessingQueue {
  enqueue(input: MediaProcessingJob, options?: { jobId?: string }): Promise<void>;
  close?(): Promise<void>;
}

export class BullMqMediaProcessingQueue implements MediaProcessingQueue {
  private readonly queue: Queue<MediaProcessingJob>;

  constructor(connection: RedisOptions) {
    this.queue = new Queue<MediaProcessingJob>(mediaProcessingQueueName, {
      connection,
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: "exponential",
          delay: 5_000,
        },
        removeOnComplete: {
          age: 86_400,
          count: 10_000,
        },
        removeOnFail: false,
      },
    });
    // An unobserved "error" event kills the process; log and keep serving.
    this.queue.on("error", (error) => {
      console.error({ queue: mediaProcessingQueueName, error: error.message }, "Queue error");
    });
  }

  async enqueue(input: MediaProcessingJob, options?: { jobId?: string }): Promise<void> {
    // The default jobId deduplicates first-time processing per video; retries
    // must pass a distinct jobId because BullMQ ignores adds that collide
    // with a retained failed job.
    await this.queue.add(mediaProcessingJobName, input, {
      jobId: options?.jobId ?? input.videoId,
    });
  }

  async close(): Promise<void> {
    await this.queue.close();
  }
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

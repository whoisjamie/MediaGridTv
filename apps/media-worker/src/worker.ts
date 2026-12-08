import { createPrismaClient } from "@mediagrid/database";
import {
  mediaProcessingJobName,
  mediaProcessingQueueName,
  uploadCleanupJobName,
  type MediaProcessingJob,
} from "@mediagrid/media-contracts";
import { S3CompatibleObjectStorage } from "@mediagrid/storage";
import { Queue, Worker, type Job } from "bullmq";
import { readMediaWorkerEnv } from "./env";
import { ChildProcessMediaRunner } from "./process-runner";
import { MediaProcessor } from "./processor";
import { PrismaMediaWorkerRepository } from "./repository";
import { LocalMediaStorage, S3MediaStorage } from "./storage";
import { AbandonedUploadCleaner } from "./upload-cleanup";
import { cleanStaleWorkspaces } from "./workspace-cleanup";

const env = readMediaWorkerEnv();
const prisma = createPrismaClient(env.databaseUrl);
const workerRepository = new PrismaMediaWorkerRepository(prisma);
const processor = new MediaProcessor(
  workerRepository,
  createMediaStorage(),
  new ChildProcessMediaRunner(),
  {
    ffmpegPath: env.ffmpegPath,
    ffprobePath: env.ffprobePath,
    probeTimeoutMs: env.probeTimeoutMs,
    transcodeTimeoutMs: env.transcodeTimeoutMs,
  },
);
const uploadCleaner = new AbandonedUploadCleaner(
  workerRepository,
  env.mediaStorageDriver === "s3"
    ? new S3CompatibleObjectStorage({
        endpoint: env.s3Endpoint,
        region: env.s3Region,
        accessKeyId: env.s3AccessKeyId,
        secretAccessKey: env.s3SecretAccessKey,
        bucketOriginals: env.s3BucketOriginals,
        bucketHls: env.s3BucketHls,
      })
    : null,
  env.s3BucketOriginals,
);
const worker = new Worker<MediaProcessingJob>(
  mediaProcessingQueueName,
  async (job: Job<MediaProcessingJob>) => {
    if (job.name === uploadCleanupJobName) {
      // Sweep crashed-worker workspace leftovers first so an upload-cleanup
      // failure cannot starve disk reclamation.
      const workspaces = await cleanStaleWorkspaces({
        workRoot: env.mediaWorkRoot,
        maxAgeMs: env.workspaceMaxAgeMs,
      });
      const uploads = await uploadCleaner.clean();

      return { uploads, workspaces };
    }

    if (job.name !== mediaProcessingJobName) {
      throw new Error(`Unsupported media-processing job: ${job.name}`);
    }

    return processor.process(job.data);
  },
  {
    connection: redisConnectionFromUrl(env.redisUrl),
    concurrency: env.workerConcurrency,
    maxStalledCount: 2,
    removeOnComplete: {
      age: 86_400,
      count: 10_000,
    },
  },
);
const mediaQueue = new Queue(mediaProcessingQueueName, {
  connection: redisConnectionFromUrl(env.redisUrl),
});

// Unobserved BullMQ "error" events kill the process; log and keep working.
worker.on("error", (error) => {
  console.error({ error: error.message }, "Media processing worker error");
});
mediaQueue.on("error", (error) => {
  console.error({ error: error.message }, "Media processing queue error");
});

void mediaQueue
  .upsertJobScheduler(
    "abandoned-upload-cleanup",
    { every: env.uploadCleanupIntervalMs },
    { name: uploadCleanupJobName, data: {} },
  )
  .catch((error: unknown) => {
    console.error({ error }, "Failed to register abandoned-upload cleanup schedule");
  });

async function shutdown(signal: string): Promise<void> {
  console.info({ signal }, "Shutting down media worker");
  await worker.close();
  await mediaQueue.close();
  await prisma.$disconnect();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

console.info(
  {
    queue: mediaProcessingQueueName,
    concurrency: env.workerConcurrency,
    storageRoot: env.mediaStorageRoot,
  },
  "Media worker started",
);

function redisConnectionFromUrl(redisUrl: string): {
  host: string;
  port: number;
  username?: string;
  password?: string;
  maxRetriesPerRequest: null;
} {
  const parsedRedisUrl = new URL(redisUrl);

  return {
    host: parsedRedisUrl.hostname,
    port: Number(parsedRedisUrl.port || 6379),
    username: parsedRedisUrl.username || undefined,
    password: parsedRedisUrl.password || undefined,
    maxRetriesPerRequest: null,
  };
}

function createMediaStorage(): LocalMediaStorage | S3MediaStorage {
  if (env.mediaStorageDriver === "s3") {
    return new S3MediaStorage(
      {
        endpoint: env.s3Endpoint,
        region: env.s3Region,
        accessKeyId: env.s3AccessKeyId,
        secretAccessKey: env.s3SecretAccessKey,
        bucketOriginals: env.s3BucketOriginals,
        bucketHls: env.s3BucketHls,
      },
      env.mediaWorkRoot,
    );
  }

  return new LocalMediaStorage(env.mediaStorageRoot, env.mediaWorkRoot);
}

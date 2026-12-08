import { Worker } from "bullmq";
import { createPrismaClient } from "@mediagrid/database";
import { readOptionalEnv, readRequiredEnv } from "@mediagrid/configuration";
import { AnalyticsAggregator } from "./analytics-aggregator";
import { BullMqSchedulerCommandDispatchQueue } from "./command-dispatch.queue";
import { PrismaSchedulerRepository } from "./scheduler.repository";
import { SchedulerService } from "./scheduler.service";

const redisUrl = readOptionalEnv("REDIS_URL", "redis://localhost:6379");
const databaseUrl = readRequiredEnv("DATABASE_URL");
const schedulerIntervalMs = readSchedulerIntervalMs();
const analyticsAggregationIntervalMs = readAnalyticsAggregationIntervalMs();
const deviceOfflineThresholdMs = readDeviceOfflineThresholdMs();
const broadcastTimezone = readOptionalEnv("BROADCAST_TIMEZONE", "Asia/Tashkent");
const parsedRedisUrl = new URL(redisUrl);
const connection = {
  host: parsedRedisUrl.hostname,
  port: Number(parsedRedisUrl.port || 6379),
  password: parsedRedisUrl.password || undefined,
  maxRetriesPerRequest: null,
};
const prisma = createPrismaClient(databaseUrl);
const commandDispatchQueue = new BullMqSchedulerCommandDispatchQueue(connection);
const schedulerService = new SchedulerService(
  new PrismaSchedulerRepository(prisma),
  commandDispatchQueue,
  { timezone: broadcastTimezone },
);
const analyticsAggregator = new AnalyticsAggregator(prisma);

function readSchedulerIntervalMs(): number {
  const value = Number(readOptionalEnv("SCHEDULER_INTERVAL_MS", "15000"));

  if (!Number.isInteger(value) || value < 1_000) {
    throw new Error("SCHEDULER_INTERVAL_MS must be an integer of at least 1000.");
  }

  return value;
}

function readAnalyticsAggregationIntervalMs(): number {
  const value = Number(readOptionalEnv("ANALYTICS_AGGREGATION_INTERVAL_MS", "3600000"));

  if (!Number.isInteger(value) || value < 60_000) {
    throw new Error("ANALYTICS_AGGREGATION_INTERVAL_MS must be an integer of at least 60000.");
  }

  return value;
}

function readDeviceOfflineThresholdMs(): number {
  const value = Number(readOptionalEnv("DEVICE_OFFLINE_THRESHOLD_MS", "90000"));

  if (!Number.isInteger(value) || value < 30_000) {
    throw new Error("DEVICE_OFFLINE_THRESHOLD_MS must be an integer of at least 30000.");
  }

  return value;
}

async function runSchedulerTick(source: string): Promise<void> {
  const result = await schedulerService.runDueTransitions();
  console.info({ source, result }, "Scheduler transitions completed");
  await sweepStaleDevices(source);
}

// Devices heartbeat over the command WebSocket every ~25s; anything ONLINE that
// has not been seen within the threshold lost its socket without a clean close.
async function sweepStaleDevices(source: string): Promise<void> {
  const cutoff = new Date(Date.now() - deviceOfflineThresholdMs);
  const result = await prisma.device.updateMany({
    where: { status: "ONLINE", lastSeenAt: { lt: cutoff } },
    data: { status: "OFFLINE" },
  });

  if (result.count > 0) {
    console.info({ source, devicesMarkedOffline: result.count }, "Stale devices marked offline");
  }
}

async function runAnalyticsAggregationTick(source: string): Promise<void> {
  const results = await analyticsAggregator.catchUp();
  console.info({ source, daysAggregated: results.length }, "Analytics aggregation completed");
}

const worker = new Worker(
  "scheduler",
  async (job) => {
    const result = await schedulerService.runDueTransitions();
    console.info({ jobId: job.id, jobName: job.name, result }, "Scheduler job completed");
    return result;
  },
  {
    connection,
    concurrency: 1,
  },
);

// An unobserved BullMQ "error" event kills the process; log and keep working.
worker.on("error", (error) => {
  console.error({ error: error.message }, "Scheduler worker error");
});

const interval = setInterval(() => {
  void runSchedulerTick("interval").catch((error) => {
    console.error({ error }, "Scheduler interval tick failed");
  });
}, schedulerIntervalMs);

const analyticsAggregationInterval = setInterval(() => {
  void runAnalyticsAggregationTick("interval").catch((error) => {
    console.error({ error }, "Analytics aggregation tick failed");
  });
}, analyticsAggregationIntervalMs);

async function shutdown(signal: string): Promise<void> {
  console.info({ signal }, "Shutting down scheduler worker");
  clearInterval(interval);
  clearInterval(analyticsAggregationInterval);
  await worker.close();
  await commandDispatchQueue.close();
  await prisma.$disconnect();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

console.info(
  {
    schedulerIntervalMs,
    analyticsAggregationIntervalMs,
  },
  "Scheduler worker started",
);
void runSchedulerTick("startup").catch((error) => {
  console.error({ error }, "Scheduler startup tick failed");
});
void runAnalyticsAggregationTick("startup").catch((error) => {
  console.error({ error }, "Analytics aggregation startup tick failed");
});

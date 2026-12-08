import { readOptionalEnv, readRequiredEnv } from "@mediagrid/configuration";

export type MediaWorkerEnv = {
  nodeEnv: "development" | "test" | "production";
  databaseUrl: string;
  redisUrl: string;
  mediaStorageDriver: "local" | "s3";
  mediaStorageRoot: string;
  mediaWorkRoot: string;
  s3Endpoint: string;
  s3Region: string;
  s3AccessKeyId: string;
  s3SecretAccessKey: string;
  s3BucketOriginals: string;
  s3BucketHls: string;
  ffmpegPath: string;
  ffprobePath: string;
  workerConcurrency: number;
  probeTimeoutMs: number;
  transcodeTimeoutMs: number;
  uploadCleanupIntervalMs: number;
  workspaceMaxAgeMs: number;
};

export function readMediaWorkerEnv(source: NodeJS.ProcessEnv = process.env): MediaWorkerEnv {
  const nodeEnv = readOptionalEnv("NODE_ENV", "development", source) as MediaWorkerEnv["nodeEnv"];

  return {
    nodeEnv,
    databaseUrl:
      nodeEnv === "production"
        ? readRequiredEnv("DATABASE_URL", source)
        : readOptionalEnv(
            "DATABASE_URL",
            "postgresql://mediagrid:mediagrid_dev_password@localhost:5432/mediagrid?schema=public",
            source,
          ),
    redisUrl: readOptionalEnv("REDIS_URL", "redis://localhost:6379", source),
    mediaStorageDriver: readMediaStorageDriver(
      readOptionalEnv("MEDIA_STORAGE_DRIVER", nodeEnv === "production" ? "s3" : "local", source),
    ),
    mediaStorageRoot: readOptionalEnv("MEDIA_STORAGE_ROOT", ".mediagrid/storage", source),
    mediaWorkRoot: readOptionalEnv("MEDIA_WORK_ROOT", ".mediagrid/media-worker", source),
    s3Endpoint: readOptionalEnv("S3_ENDPOINT", "http://localhost:8333", source),
    s3Region: readOptionalEnv("S3_REGION", "local", source),
    s3AccessKeyId:
      nodeEnv === "production"
        ? readRequiredEnv("S3_ACCESS_KEY_ID", source)
        : readOptionalEnv("S3_ACCESS_KEY_ID", "mediagrid", source),
    s3SecretAccessKey: readSecretEnvWithPlaceholder(
      "S3_SECRET_ACCESS_KEY",
      "mediagrid_dev_secret",
      nodeEnv,
      source,
    ),
    s3BucketOriginals: readOptionalEnv("S3_BUCKET_ORIGINALS", "mediagrid-originals", source),
    s3BucketHls: readOptionalEnv("S3_BUCKET_HLS", "mediagrid-hls", source),
    ffmpegPath: readOptionalEnv("FFMPEG_PATH", "ffmpeg", source),
    ffprobePath: readOptionalEnv("FFPROBE_PATH", "ffprobe", source),
    workerConcurrency: readPositiveInteger(source.MEDIA_WORKER_CONCURRENCY, 1),
    probeTimeoutMs: readPositiveInteger(source.MEDIA_PROBE_TIMEOUT_MS, 30_000),
    transcodeTimeoutMs: readPositiveInteger(source.MEDIA_TRANSCODE_TIMEOUT_MS, 3_600_000),
    uploadCleanupIntervalMs: readPositiveInteger(source.UPLOAD_CLEANUP_INTERVAL_MS, 900_000),
    workspaceMaxAgeMs: readPositiveInteger(source.MEDIA_WORKSPACE_MAX_AGE_MS, 86_400_000),
  };
}

function readMediaStorageDriver(value: string): MediaWorkerEnv["mediaStorageDriver"] {
  if (value === "local" || value === "s3") {
    return value;
  }

  throw new Error(`Unsupported MEDIA_STORAGE_DRIVER: ${value}`);
}

function readSecretEnvWithPlaceholder(
  name: string,
  placeholder: string,
  nodeEnv: MediaWorkerEnv["nodeEnv"],
  source: NodeJS.ProcessEnv,
): string {
  const value =
    nodeEnv === "production"
      ? readRequiredEnv(name, source)
      : readOptionalEnv(name, placeholder, source);

  if (nodeEnv === "production" && value === placeholder) {
    throw new Error(`${name} must be changed before production startup.`);
  }

  return value;
}

function readPositiveInteger(value: string | undefined, fallback: number): number {
  if (!value) {
    return fallback;
  }

  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Expected positive integer environment value, received: ${value}`);
  }

  return parsed;
}

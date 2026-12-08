import { readOptionalEnv, readRequiredEnv } from "@mediagrid/configuration";

export type ApiEnv = {
  nodeEnv: "development" | "test" | "production";
  logLevel: string;
  host: string;
  port: number;
  databaseUrl: string;
  redisUrl: string;
  jwtAccessSecret: string;
  jwtIssuer: string;
  jwtAudience: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
  adminSessionMaxLifetimeSeconds: number;
  deviceBootstrapSecret: string;
  deviceAccessSecret: string;
  deviceEnrollmentMode: "auto" | "approval_required";
  deviceTokenTtlSeconds: number;
  deviceRefreshTtlSeconds: number;
  playbackTokenSecret: string;
  playbackTokenTtlSeconds: number;
  uploadMultipartThresholdBytes: number;
  uploadMultipartPartSizeBytes: number;
  uploadSessionTtlSeconds: number;
  s3Endpoint: string;
  s3PublicEndpoint: string | undefined;
  s3Region: string;
  s3AccessKeyId: string;
  s3SecretAccessKey: string;
  s3BucketOriginals: string;
  s3BucketHls: string;
};

export function readApiEnv(source: NodeJS.ProcessEnv = process.env): ApiEnv {
  const nodeEnv = readOptionalEnv("NODE_ENV", "development", source) as ApiEnv["nodeEnv"];

  return {
    nodeEnv,
    logLevel: readOptionalEnv("LOG_LEVEL", nodeEnv === "test" ? "silent" : "info", source),
    host: readOptionalEnv("API_HOST", "0.0.0.0", source),
    port: Number(readOptionalEnv("API_PORT", "4000", source)),
    databaseUrl: readOptionalEnv(
      "DATABASE_URL",
      "postgresql://mediagrid:mediagrid_dev_password@localhost:5432/mediagrid?schema=public",
      source,
    ),
    redisUrl: readOptionalEnv("REDIS_URL", "redis://localhost:6379", source),
    jwtAccessSecret: readSecretEnv("JWT_ACCESS_SECRET", nodeEnv, source),
    jwtIssuer: readOptionalEnv("JWT_ISSUER", "mediagrid", source),
    jwtAudience: readOptionalEnv("JWT_AUDIENCE", "mediagrid-admin", source),
    accessTokenTtlSeconds: Number(readOptionalEnv("ACCESS_TOKEN_TTL_SECONDS", "900", source)),
    refreshTokenTtlSeconds: Number(readOptionalEnv("REFRESH_TOKEN_TTL_SECONDS", "2592000", source)),
    adminSessionMaxLifetimeSeconds: Number(
      readOptionalEnv("ADMIN_SESSION_MAX_LIFETIME_SECONDS", "43200", source),
    ),
    deviceBootstrapSecret: readSecretEnv("DEVICE_BOOTSTRAP_SECRET", nodeEnv, source),
    deviceAccessSecret: readSecretEnv("DEVICE_ACCESS_SECRET", nodeEnv, source),
    deviceEnrollmentMode: readDeviceEnrollmentMode(nodeEnv, source),
    deviceTokenTtlSeconds: Number(readOptionalEnv("DEVICE_TOKEN_TTL_SECONDS", "900", source)),
    deviceRefreshTtlSeconds: Number(
      readOptionalEnv("DEVICE_REFRESH_TTL_SECONDS", "2592000", source),
    ),
    playbackTokenSecret: readSecretEnv("PLAYBACK_TOKEN_SECRET", nodeEnv, source),
    playbackTokenTtlSeconds: Number(readOptionalEnv("PLAYBACK_TOKEN_TTL_SECONDS", "900", source)),
    uploadMultipartThresholdBytes: Number(
      readOptionalEnv("UPLOAD_MULTIPART_THRESHOLD_BYTES", "67108864", source),
    ),
    uploadMultipartPartSizeBytes: Number(
      readOptionalEnv("UPLOAD_MULTIPART_PART_SIZE_BYTES", "67108864", source),
    ),
    uploadSessionTtlSeconds: Number(readOptionalEnv("UPLOAD_SESSION_TTL_SECONDS", "86400", source)),
    s3Endpoint: readOptionalEnv("S3_ENDPOINT", "http://localhost:8333", source),
    s3PublicEndpoint: readOptionalEnv("S3_PUBLIC_ENDPOINT", "", source) || undefined,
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
  };
}

function readDeviceEnrollmentMode(
  nodeEnv: ApiEnv["nodeEnv"],
  source: NodeJS.ProcessEnv,
): ApiEnv["deviceEnrollmentMode"] {
  const value = readOptionalEnv(
    "DEVICE_ENROLLMENT_MODE",
    nodeEnv === "production" ? "approval_required" : "auto",
    source,
  );

  if (value !== "auto" && value !== "approval_required") {
    throw new Error("DEVICE_ENROLLMENT_MODE must be auto or approval_required.");
  }

  if (nodeEnv === "production" && value !== "approval_required") {
    throw new Error("DEVICE_ENROLLMENT_MODE must be approval_required in production.");
  }

  return value;
}

function readSecretEnv(
  name: string,
  nodeEnv: ApiEnv["nodeEnv"],
  source: NodeJS.ProcessEnv,
): string {
  const value =
    nodeEnv === "production"
      ? readRequiredEnv(name, source)
      : readOptionalEnv(name, "replace-with-local-dev-secret", source);

  if (nodeEnv === "production" && value === "replace-with-local-dev-secret") {
    throw new Error(`${name} must be changed before production startup.`);
  }

  return value;
}

function readSecretEnvWithPlaceholder(
  name: string,
  placeholder: string,
  nodeEnv: ApiEnv["nodeEnv"],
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

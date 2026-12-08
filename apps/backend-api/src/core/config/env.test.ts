import { describe, expect, it } from "vitest";
import { readApiEnv } from "./env";

describe("API environment", () => {
  it("allows local development defaults for JWT signing", () => {
    const env = readApiEnv({ NODE_ENV: "development" });

    expect(env.jwtAccessSecret).toBe("replace-with-local-dev-secret");
    expect(env.deviceBootstrapSecret).toBe("replace-with-local-dev-secret");
    expect(env.deviceAccessSecret).toBe("replace-with-local-dev-secret");
    expect(env.playbackTokenSecret).toBe("replace-with-local-dev-secret");
  });

  it("requires a production JWT signing secret", () => {
    expect(() => readApiEnv({ NODE_ENV: "production" })).toThrow(
      "Missing required environment variable: JWT_ACCESS_SECRET",
    );
  });

  it("rejects the local placeholder JWT signing secret in production", () => {
    expect(() =>
      readApiEnv({
        NODE_ENV: "production",
        JWT_ACCESS_SECRET: "replace-with-local-dev-secret",
      }),
    ).toThrow("JWT_ACCESS_SECRET must be changed before production startup.");
  });

  it("requires production device secrets", () => {
    expect(() =>
      readApiEnv({
        NODE_ENV: "production",
        JWT_ACCESS_SECRET: "production-jwt-secret",
      }),
    ).toThrow("Missing required environment variable: DEVICE_BOOTSTRAP_SECRET");
  });

  it("rejects placeholder object-storage secrets in production", () => {
    expect(() =>
      readApiEnv({
        NODE_ENV: "production",
        JWT_ACCESS_SECRET: "production-jwt-secret",
        DEVICE_BOOTSTRAP_SECRET: "production-bootstrap-secret",
        DEVICE_ACCESS_SECRET: "production-device-secret",
        PLAYBACK_TOKEN_SECRET: "production-playback-secret",
        S3_ACCESS_KEY_ID: "production-access-key-id",
        S3_SECRET_ACCESS_KEY: "mediagrid_dev_secret",
      }),
    ).toThrow("S3_SECRET_ACCESS_KEY must be changed before production startup.");
  });
});

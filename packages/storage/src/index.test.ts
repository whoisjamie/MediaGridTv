import { afterEach, describe, expect, it, vi } from "vitest";
import {
  S3CompatibleObjectStorage,
  contentTypeFromPath,
  normalizeObjectKey,
  type S3ObjectStorageConfig,
} from "./index";

const config: S3ObjectStorageConfig = {
  endpoint: "http://localhost:8333",
  region: "local",
  accessKeyId: "mediagrid",
  secretAccessKey: "test-secret-not-in-url",
  bucketOriginals: "mediagrid-originals",
  bucketHls: "mediagrid-hls",
};

describe("S3CompatibleObjectStorage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("creates temporary presigned PUT URLs without exposing the secret", () => {
    const storage = new S3CompatibleObjectStorage(config);

    const authorization = storage.createPresignedPutUrl({
      bucket: config.bucketOriginals,
      key: "originals/2026-07-02/video.mp4",
      contentType: "video/mp4",
      expiresInSeconds: 900,
      metadata: {
        "mediagrid-sha256": "a".repeat(64),
        "mediagrid-size-bytes": "1048576",
      },
      now: new Date("2026-07-02T00:00:00.000Z"),
    });
    const url = new URL(authorization.url);

    expect(authorization.method).toBe("PUT");
    expect(authorization.expiresAt).toBe("2026-07-02T00:15:00.000Z");
    expect(authorization.headers).toMatchObject({
      "content-type": "video/mp4",
      "x-amz-meta-mediagrid-sha256": "a".repeat(64),
      "x-amz-meta-mediagrid-size-bytes": "1048576",
    });
    expect(url.origin).toBe("http://localhost:8333");
    expect(url.pathname).toBe("/mediagrid-originals/originals/2026-07-02/video.mp4");
    expect(url.searchParams.get("X-Amz-Algorithm")).toBe("AWS4-HMAC-SHA256");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("900");
    expect(url.searchParams.get("X-Amz-Credential")).toContain("mediagrid/");
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe(
      "content-type;host;x-amz-meta-mediagrid-sha256;x-amz-meta-mediagrid-size-bytes",
    );
    expect(url.searchParams.get("X-Amz-Signature")).toMatch(/^[a-f0-9]{64}$/);
    expect(authorization.url).not.toContain(config.secretAccessKey);
  });

  it("rejects absolute and parent-traversal object keys", () => {
    expect(() => normalizeObjectKey("/absolute/video.mp4")).toThrow(
      "Object key must be a relative private storage key.",
    );
    expect(() => normalizeObjectKey("../video.mp4")).toThrow(
      "Object key must be a relative private storage key.",
    );
    expect(() => normalizeObjectKey("originals/../video.mp4")).toThrow(
      "Object key must be a relative private storage key.",
    );
  });

  it("maps media output file extensions to delivery content types", () => {
    expect(contentTypeFromPath("master.m3u8")).toBe("application/vnd.apple.mpegurl");
    expect(contentTypeFromPath("segment_00000.ts")).toBe("video/mp2t");
    expect(contentTypeFromPath("poster.jpg")).toBe("image/jpeg");
    expect(contentTypeFromPath("unknown.bin")).toBe("application/octet-stream");
  });

  it("downloads private objects through temporary presigned GET URLs", async () => {
    const storage = new S3CompatibleObjectStorage(config);
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("playlist", {
        status: 200,
        headers: {
          "content-type": "application/vnd.apple.mpegurl",
        },
      }),
    );

    const object = await storage.getObject({
      bucket: config.bucketHls,
      key: "hls/video/master.m3u8",
    });
    const requestUrl = String(fetchSpy.mock.calls[0][0]);

    expect(new TextDecoder().decode(object.body)).toBe("playlist");
    expect(object.contentType).toBe("application/vnd.apple.mpegurl");
    expect(requestUrl).toContain("/mediagrid-hls/hls/video/master.m3u8");
    expect(requestUrl).toContain("X-Amz-Expires=900");
    expect(requestUrl).not.toContain(config.secretAccessKey);
  });

  it("retries transient gateway errors and returns the object once the upstream recovers", async () => {
    const storage = new S3CompatibleObjectStorage(config);
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(null, { status: 502 }))
      .mockResolvedValueOnce(
        new Response("poster-bytes", { status: 200, headers: { "content-type": "image/jpeg" } }),
      );

    const object = await storage.getObject({
      bucket: config.bucketHls,
      key: "thumbnails/video/poster.jpg",
    });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(new TextDecoder().decode(object.body)).toBe("poster-bytes");
  });

  it("does not retry non-transient failures", async () => {
    const storage = new S3CompatibleObjectStorage(config);
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 404 }));

    await expect(
      storage.getObject({ bucket: config.bucketHls, key: "thumbnails/video/poster.jpg" }),
    ).rejects.toThrow("Object download failed for mediagrid-hls/thumbnails/video/poster.jpg: 404");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("gives up after repeated transient gateway errors", async () => {
    const storage = new S3CompatibleObjectStorage(config);
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 502 }));

    await expect(
      storage.getObject({ bucket: config.bucketHls, key: "thumbnails/video/poster.jpg" }),
    ).rejects.toThrow("Object download failed for mediagrid-hls/thumbnails/video/poster.jpg: 502");
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });
});

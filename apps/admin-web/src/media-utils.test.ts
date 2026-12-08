import { describe, expect, it } from "vitest";
import {
  buildCreateUploadPayload,
  buildVideoListPath,
  formatDuration,
  formatFileSize,
  formatMediaStatus,
  getUploadContentType,
  mergeUploadAuthorizationHeaders,
  normalizeVideoUploadTitle,
  summarizeVideos,
} from "./media-utils";

describe("admin media utilities", () => {
  it("builds admin video list query paths from active filters", () => {
    expect(
      buildVideoListPath({
        search: " lobby intro ",
        status: "PUBLISHED",
        page: 1,
      }),
    ).toBe("/api/v1/admin/videos?page=1&limit=50&search=lobby+intro&status=PUBLISHED");
  });

  it("omits inactive video filters", () => {
    expect(
      buildVideoListPath({
        search: "  ",
        status: "ALL",
        page: 1,
      }),
    ).toBe("/api/v1/admin/videos?page=1&limit=50");
  });

  it("summarizes videos by status", () => {
    expect(
      summarizeVideos([
        { status: "READY" },
        { status: "READY" },
        { status: "PUBLISHED" },
        { status: "FAILED" },
      ]),
    ).toMatchObject({
      READY: 2,
      PUBLISHED: 1,
      FAILED: 1,
      UPLOADING: 0,
    });
  });

  it("formats media display values", () => {
    expect(formatMediaStatus("PROCESSING")).toBe("Processing");
    expect(formatFileSize("1048576")).toBe("1.0 MB");
    expect(formatFileSize(null)).toBe("Unknown size");
    expect(formatDuration(125_000)).toBe("2:05");
    expect(formatDuration(null)).toBe("Unknown duration");
  });

  it("builds upload creation payloads from file metadata", () => {
    expect(
      buildCreateUploadPayload({
        title: "  ",
        description: " Lobby intro ",
        file: {
          name: "main_lobby_intro.mp4",
          type: "video/mp4",
          size: 4096,
        },
        checksumSha256: "a".repeat(64),
      }),
    ).toEqual({
      titleEn: "main lobby intro",
      descriptionEn: "Lobby intro",
      sourceFilename: "main_lobby_intro.mp4",
      sourceContentType: "video/mp4",
      sourceSizeBytes: "4096",
      sourceChecksumSha256: "a".repeat(64),
    });
  });

  it("normalizes upload titles and authorization headers", () => {
    expect(normalizeVideoUploadTitle(" Safety Loop ", "unused.mp4")).toBe("Safety Loop");
    expect(normalizeVideoUploadTitle("", "fallback-video.mp4")).toBe("fallback video");
    expect(
      mergeUploadAuthorizationHeaders({
        "content-type": "video/mp4",
        empty: "",
      }),
    ).toEqual({
      "content-type": "video/mp4",
    });
  });

  it("infers upload content type from supported video file extensions", () => {
    expect(getUploadContentType({ name: "clip.mkv", type: "", size: 10 })).toBe("video/x-matroska");
    expect(getUploadContentType({ name: "clip.avi", type: "", size: 10 })).toBe("video/x-msvideo");
    expect(getUploadContentType({ name: "clip.webm", type: "", size: 10 })).toBe(
      "application/octet-stream",
    );
  });
});

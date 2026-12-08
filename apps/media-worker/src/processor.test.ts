import type { MediaProcessingJob } from "@mediagrid/media-contracts";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { MediaProcessRunner, ProcessRunOptions, ProcessRunResult } from "./process-runner";
import { MediaProcessor } from "./processor";
import type { MediaWorkerRepository, MediaWorkerVideo, ReadyMediaOutput } from "./repository";
import { LocalMediaStorage } from "./storage";

const videoId = "11111111-1111-4111-8111-111111111111";
const sourceObjectKey = "originals/2026-07-02/source.mp4";
const sourceContent = "fake-video";
const checksum = createHash("sha256").update(sourceContent).digest("hex");

describe("MediaProcessor", () => {
  let rootPath: string;
  let storageRoot: string;
  let workRoot: string;

  beforeEach(async () => {
    rootPath = await mkdtemp(path.join(os.tmpdir(), "mediagrid-media-worker-"));
    storageRoot = path.join(rootPath, "storage");
    workRoot = path.join(rootPath, "work");
    await mkdir(path.dirname(path.join(storageRoot, sourceObjectKey)), { recursive: true });
    await writeFile(path.join(storageRoot, sourceObjectKey), sourceContent);
  });

  afterEach(async () => {
    await rm(rootPath, { force: true, recursive: true });
  });

  it("processes a queued upload into verified HLS outputs and ready metadata", async () => {
    const repository = new InMemoryMediaWorkerRepository(createVideo());
    const runner = new FakeMediaProcessRunner();
    const processor = createProcessor(repository, runner);

    const result = await processor.process(createJob());

    expect(result).toEqual({
      status: "READY",
      videoId,
      renditions: 3,
    });
    expect(repository.statusTransitions).toEqual(["INSPECTING", "PROCESSING", "READY"]);
    expect(repository.readyOutput).toMatchObject({
      videoId,
      durationMs: 123_456,
      renditions: [
        {
          resolution: "360p",
          videoCodec: "h264",
          audioCodec: "aac",
        },
        {
          resolution: "480p",
        },
        {
          resolution: "720p",
        },
      ],
      thumbnail: {
        type: "POSTER",
        objectKey: `thumbnails/${videoId}/poster.jpg`,
      },
    });
    expect(runner.commands.map((command) => command.command)).toEqual([
      "ffprobe",
      "ffmpeg",
      "ffmpeg",
      "ffmpeg",
      "ffmpeg",
    ]);
  });

  it("marks the video failed and rethrows when transcoding fails", async () => {
    const repository = new InMemoryMediaWorkerRepository(createVideo());
    const runner = new FakeMediaProcessRunner({ failFfmpeg: true });
    const processor = createProcessor(repository, runner);

    await expect(processor.process(createJob())).rejects.toThrow("ffmpeg failed");

    expect(repository.statusTransitions).toEqual(["INSPECTING", "PROCESSING", "FAILED"]);
    expect(repository.failureMessage).toContain("ffmpeg failed");
    expect(repository.readyOutput).toBeNull();
  });

  it("skips already-ready videos without starting media processes", async () => {
    const repository = new InMemoryMediaWorkerRepository({
      ...createVideo(),
      status: "READY",
    });
    const runner = new FakeMediaProcessRunner();
    const processor = createProcessor(repository, runner);

    const result = await processor.process(createJob());

    expect(result).toEqual({
      status: "SKIPPED",
      videoId,
      reason: "already-ready",
    });
    expect(runner.commands).toEqual([]);
    expect(repository.statusTransitions).toEqual([]);
  });

  it("cleans up the workspace when probing fails", async () => {
    const repository = new InMemoryMediaWorkerRepository(createVideo());
    const runner = new FakeMediaProcessRunner({ failFfprobe: true });
    const storage = new TrackingLocalMediaStorage(storageRoot, workRoot);
    const processor = new MediaProcessor(repository, storage, runner, {
      ffmpegPath: "ffmpeg",
      ffprobePath: "ffprobe",
      probeTimeoutMs: 30_000,
      transcodeTimeoutMs: 60_000,
    });

    await expect(processor.process(createJob())).rejects.toThrow("ffprobe failed");

    expect(storage.cleanedWorkspaces).toHaveLength(1);
    expect(repository.statusTransitions).toEqual(["INSPECTING", "FAILED"]);
  });

  function createProcessor(
    repository: InMemoryMediaWorkerRepository,
    runner: FakeMediaProcessRunner,
  ): MediaProcessor {
    return new MediaProcessor(repository, new LocalMediaStorage(storageRoot, workRoot), runner, {
      ffmpegPath: "ffmpeg",
      ffprobePath: "ffprobe",
      probeTimeoutMs: 30_000,
      transcodeTimeoutMs: 60_000,
    });
  }
});

function createVideo(): MediaWorkerVideo {
  return {
    id: videoId,
    sourceObjectKey,
    sourceChecksumSha256: checksum,
    sourceSizeBytes: 10n,
    status: "QUEUED",
  };
}

function createJob(): MediaProcessingJob {
  return {
    videoId,
    sourceObjectKey,
    sourceChecksumSha256: checksum,
    sourceSizeBytes: "10",
    enqueuedAt: new Date("2026-07-02T00:00:00.000Z").toISOString(),
  };
}

class InMemoryMediaWorkerRepository implements MediaWorkerRepository {
  readonly statusTransitions: string[] = [];
  readyOutput: ReadyMediaOutput | null = null;
  failureMessage: string | null = null;

  constructor(private video: MediaWorkerVideo) {}

  async findVideo(videoIdInput: string): Promise<MediaWorkerVideo | null> {
    return this.video.id === videoIdInput ? this.video : null;
  }

  async markInspecting(): Promise<void> {
    this.video = {
      ...this.video,
      status: "INSPECTING",
    };
    this.statusTransitions.push("INSPECTING");
  }

  async markProcessing(): Promise<void> {
    this.video = {
      ...this.video,
      status: "PROCESSING",
    };
    this.statusTransitions.push("PROCESSING");
  }

  async replaceOutputsAndMarkReady(input: ReadyMediaOutput): Promise<void> {
    this.video = {
      ...this.video,
      status: "READY",
    };
    this.readyOutput = input;
    this.statusTransitions.push("READY");
  }

  async markFailed(videoIdInput: string, error: string): Promise<void> {
    if (videoIdInput !== this.video.id) {
      throw new Error(`Unexpected video id ${videoIdInput}`);
    }

    this.video = {
      ...this.video,
      status: "FAILED",
    };
    this.failureMessage = error;
    this.statusTransitions.push("FAILED");
  }

  async findAbandonedUploads(): Promise<[]> {
    return [];
  }

  async markUploadAbandoned(): Promise<void> {
    throw new Error("Abandoned uploads are not used in processor tests.");
  }

  async createSystemAuditLog(): Promise<void> {}
}

class TrackingLocalMediaStorage extends LocalMediaStorage {
  readonly cleanedWorkspaces: string[] = [];

  override async cleanupWorkspace(
    workspace: Parameters<LocalMediaStorage["cleanupWorkspace"]>[0],
  ): Promise<void> {
    this.cleanedWorkspaces.push(workspace.rootPath);
    await super.cleanupWorkspace(workspace);
  }
}

class FakeMediaProcessRunner implements MediaProcessRunner {
  readonly commands: Array<{ command: string; args: string[]; options: ProcessRunOptions }> = [];

  constructor(private readonly options: { failFfmpeg?: boolean; failFfprobe?: boolean } = {}) {}

  async run(
    command: string,
    args: string[],
    options: ProcessRunOptions,
  ): Promise<ProcessRunResult> {
    this.commands.push({ command, args, options });

    if (command === "ffprobe") {
      if (this.options.failFfprobe) {
        throw new Error("ffprobe failed");
      }

      return {
        stdout: JSON.stringify({
          streams: [{ codec_type: "video" }, { codec_type: "audio" }],
          format: { duration: "123.456" },
        }),
        stderr: "",
      };
    }

    if (this.options.failFfmpeg) {
      throw new Error("ffmpeg failed");
    }

    const hlsSegmentPatternIndex = args.indexOf("-hls_segment_filename");

    if (hlsSegmentPatternIndex !== -1) {
      const segmentPath = args[hlsSegmentPatternIndex + 1].replace("%05d", "00000");
      const playlistPath = args.at(-1);

      if (!playlistPath) {
        throw new Error("Missing fake HLS playlist path.");
      }

      await mkdir(path.dirname(segmentPath), { recursive: true });
      await writeFile(segmentPath, "segment");
      await writeFile(playlistPath, "#EXTM3U\n#EXTINF:6.0,\nsegment_00000.ts\n");

      return { stdout: "", stderr: "" };
    }

    const thumbnailPath = args.at(-1);

    if (!thumbnailPath) {
      throw new Error("Missing fake thumbnail path.");
    }

    await mkdir(path.dirname(thumbnailPath), { recursive: true });
    await writeFile(thumbnailPath, "thumbnail");

    return { stdout: "", stderr: "" };
  }
}

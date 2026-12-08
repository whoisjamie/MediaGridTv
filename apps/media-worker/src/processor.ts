import {
  initialHlsRenditionProfiles,
  type HlsRenditionProfile,
  type MediaProcessingJob,
} from "@mediagrid/media-contracts";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { access, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { MediaProcessRunner } from "./process-runner";
import type { MediaWorkerRepository, MediaWorkerVideoStatus } from "./repository";
import type { MediaStorage, MediaWorkspace } from "./storage";

export type MediaProcessorOptions = {
  ffmpegPath: string;
  ffprobePath: string;
  probeTimeoutMs: number;
  transcodeTimeoutMs: number;
};

export type MediaProcessingResult =
  | { status: "READY"; videoId: string; renditions: number }
  | { status: "SKIPPED"; videoId: string; reason: string };

type ProbeResult = {
  durationMs: number | null;
  hasAudio: boolean;
};

export class MediaProcessor {
  constructor(
    private readonly repository: MediaWorkerRepository,
    private readonly storage: MediaStorage,
    private readonly runner: MediaProcessRunner,
    private readonly options: MediaProcessorOptions,
  ) {}

  async process(job: MediaProcessingJob): Promise<MediaProcessingResult> {
    const video = await this.repository.findVideo(job.videoId);

    if (!video) {
      return { status: "SKIPPED", videoId: job.videoId, reason: "video-not-found" };
    }

    if (video.status === "READY" || video.status === "PUBLISHED") {
      return { status: "SKIPPED", videoId: job.videoId, reason: "already-ready" };
    }

    if (!isProcessableStatus(video.status)) {
      return { status: "SKIPPED", videoId: job.videoId, reason: "status-not-processable" };
    }

    try {
      assertJobMatchesVideo(job, video);
      await this.repository.markInspecting(video.id, new Date());

      const workspace = await this.storage.createWorkspace(video.id);

      try {
        const sourcePath = await this.storage.prepareSource({
          objectKey: job.sourceObjectKey,
          workspace,
        });
        await assertFileExists(sourcePath);
        await verifySourceIntegrity(sourcePath, job);
        const probe = await this.probeSource(sourcePath);

        await this.repository.markProcessing(video.id);
        await this.transcodeRenditions(sourcePath, workspace);
        await this.generateThumbnail(sourcePath, workspace.thumbnailPath);
        await writeMasterPlaylist(workspace.hlsPath, initialHlsRenditionProfiles, probe.hasAudio);
        await verifyHlsOutput(workspace, initialHlsRenditionProfiles);

        const committed = await this.storage.commitWorkspace({
          videoId: video.id,
          workspace,
          renditions: initialHlsRenditionProfiles.map((profile) => ({
            resolution: profile.resolution,
            width: profile.width,
            height: profile.height,
            bitrate: profile.videoBitrateKbps * 1_000,
          })),
        });

        await this.repository.replaceOutputsAndMarkReady({
          videoId: video.id,
          durationMs: probe.durationMs,
          completedAt: new Date(),
          renditions: committed.renditions.map((rendition) => ({
            ...rendition,
            videoCodec: "h264",
            audioCodec: probe.hasAudio ? "aac" : "none",
          })),
          thumbnail: committed.thumbnail,
        });
      } finally {
        await this.storage.cleanupWorkspace(workspace);
      }

      return {
        status: "READY",
        videoId: video.id,
        renditions: initialHlsRenditionProfiles.length,
      };
    } catch (error) {
      await this.repository.markFailed(video.id, toErrorMessage(error), new Date());
      throw error;
    }
  }

  private async probeSource(sourcePath: string): Promise<ProbeResult> {
    const result = await this.runner.run(
      this.options.ffprobePath,
      ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", sourcePath],
      {
        timeoutMs: this.options.probeTimeoutMs,
      },
    );
    const probe = parseProbeJson(result.stdout);

    if (!probe.hasVideo) {
      throw new Error("Uploaded media does not contain a video stream.");
    }

    return {
      durationMs: probe.durationMs,
      hasAudio: probe.hasAudio,
    };
  }

  private async transcodeRenditions(sourcePath: string, workspace: MediaWorkspace): Promise<void> {
    for (const profile of initialHlsRenditionProfiles) {
      const renditionPath = path.join(workspace.hlsPath, profile.resolution);
      await mkdir(renditionPath, { recursive: true });

      const renditionsCount = initialHlsRenditionProfiles.length;
      const profileIndex = initialHlsRenditionProfiles.indexOf(profile) + 1;
      const startTime = Date.now();

      console.info(
        { resolution: profile.resolution, index: `${profileIndex}/${renditionsCount}` },
        "Starting transcode rendition",
      );

      await this.runner.run(
        this.options.ffmpegPath,
        [
          "-y",
          "-i",
          sourcePath,
          "-map",
          "0:v:0",
          "-map",
          "0:a:0?",
          "-c:v",
          "libx264",
          "-threads",
          "2",
          "-profile:v",
          "main",
          "-preset",
          "veryfast",
          "-vf",
          `scale=w=${profile.width}:h=${profile.height}:force_original_aspect_ratio=decrease,pad=${profile.width}:${profile.height}:(ow-iw)/2:(oh-ih)/2,format=yuv420p`,
          "-b:v",
          `${profile.videoBitrateKbps}k`,
          "-maxrate",
          `${profile.videoBitrateKbps}k`,
          "-bufsize",
          `${profile.videoBitrateKbps * 2}k`,
          "-c:a",
          "aac",
          "-b:a",
          `${profile.audioBitrateKbps}k`,
          "-ac",
          "2",
          "-f",
          "hls",
          "-hls_time",
          "6",
          "-hls_playlist_type",
          "vod",
          "-hls_segment_filename",
          path.join(renditionPath, "segment_%05d.ts"),
          path.join(renditionPath, "index.m3u8"),
        ],
        {
          timeoutMs: this.options.transcodeTimeoutMs,
        },
      );

      const elapsed = ((Date.now() - startTime) / 1000 / 60).toFixed(1);
      console.info(
        { resolution: profile.resolution, elapsedMinutes: elapsed },
        "Finished transcode rendition",
      );
    }
  }

  private async generateThumbnail(sourcePath: string, thumbnailPath: string): Promise<void> {
    await this.runner.run(
      this.options.ffmpegPath,
      [
        "-y",
        "-ss",
        "00:00:01",
        "-i",
        sourcePath,
        "-frames:v",
        "1",
        "-vf",
        "scale=640:360:force_original_aspect_ratio=decrease,pad=640:360:(ow-iw)/2:(oh-ih)/2,format=yuvj420p",
        thumbnailPath,
      ],
      {
        timeoutMs: this.options.probeTimeoutMs,
      },
    );
  }
}

async function writeMasterPlaylist(
  hlsPath: string,
  profiles: HlsRenditionProfile[],
  hasAudio: boolean,
): Promise<void> {
  const lines = ["#EXTM3U", "#EXT-X-VERSION:3"];

  for (const profile of profiles) {
    const bandwidth = (profile.videoBitrateKbps + (hasAudio ? profile.audioBitrateKbps : 0)) * 1_000;
    const codecs = hasAudio
      ? `CODECS="avc1.4d401f,mp4a.40.2"`
      : `CODECS="avc1.4d401f"`;
    lines.push(
      `#EXT-X-STREAM-INF:BANDWIDTH=${bandwidth},RESOLUTION=${profile.width}x${profile.height},${codecs}`,
      `${profile.resolution}/index.m3u8`,
    );
  }

  await writeFile(path.join(hlsPath, "master.m3u8"), `${lines.join("\n")}\n`, "utf8");
}

async function verifyHlsOutput(
  workspace: MediaWorkspace,
  profiles: HlsRenditionProfile[],
): Promise<void> {
  await assertFileExists(path.join(workspace.hlsPath, "master.m3u8"));
  await assertFileExists(workspace.thumbnailPath);

  for (const profile of profiles) {
    const renditionPath = path.join(workspace.hlsPath, profile.resolution);
    const playlistPath = path.join(renditionPath, "index.m3u8");
    await assertFileExists(playlistPath);

    const playlist = await readFile(playlistPath, "utf8");

    if (!playlist.includes("#EXTM3U")) {
      throw new Error(`HLS playlist is not readable for ${profile.resolution}.`);
    }

    const segments = (await readdir(renditionPath)).filter((entry) => entry.endsWith(".ts"));

    if (segments.length === 0) {
      throw new Error(`No HLS media segments were generated for ${profile.resolution}.`);
    }
  }
}

async function verifySourceIntegrity(
  sourcePath: string,
  job: Pick<MediaProcessingJob, "sourceSizeBytes" | "sourceChecksumSha256">,
): Promise<void> {
  const fileStat = await stat(sourcePath);

  if (fileStat.size.toString() !== job.sourceSizeBytes) {
    throw new Error(
      `Source file is ${fileStat.size} bytes but the upload declared ${job.sourceSizeBytes} bytes.`,
    );
  }

  const hash = createHash("sha256");

  for await (const chunk of createReadStream(sourcePath)) {
    hash.update(chunk as Buffer);
  }

  if (hash.digest("hex") !== job.sourceChecksumSha256.toLowerCase()) {
    throw new Error("Source file checksum does not match the declared SHA-256 checksum.");
  }
}

async function assertFileExists(filePath: string): Promise<void> {
  try {
    await access(filePath);
  } catch {
    throw new Error(`Required media file is missing: ${filePath}`);
  }
}

function parseProbeJson(stdout: string): {
  hasVideo: boolean;
  hasAudio: boolean;
  durationMs: number | null;
} {
  const parsed = JSON.parse(stdout) as {
    streams?: Array<{
      codec_type?: string;
      duration?: string;
    }>;
    format?: {
      duration?: string;
    };
  };
  const videoStream = parsed.streams?.find((stream) => stream.codec_type === "video");
  const audioStream = parsed.streams?.find((stream) => stream.codec_type === "audio");
  const durationSeconds = Number(parsed.format?.duration ?? videoStream?.duration);

  return {
    hasVideo: Boolean(videoStream),
    hasAudio: Boolean(audioStream),
    durationMs: Number.isFinite(durationSeconds) ? Math.round(durationSeconds * 1_000) : null,
  };
}

function assertJobMatchesVideo(
  job: MediaProcessingJob,
  video: {
    sourceObjectKey: string | null;
    sourceChecksumSha256: string | null;
    sourceSizeBytes: bigint | null;
  },
): void {
  if (!video.sourceObjectKey || video.sourceObjectKey !== job.sourceObjectKey) {
    throw new Error("Media processing job does not match the video source object.");
  }

  if (!video.sourceChecksumSha256 || video.sourceChecksumSha256 !== job.sourceChecksumSha256) {
    throw new Error("Media processing job does not match the video checksum.");
  }

  if (!video.sourceSizeBytes || video.sourceSizeBytes.toString() !== job.sourceSizeBytes) {
    throw new Error("Media processing job does not match the video size.");
  }
}

function isProcessableStatus(status: MediaWorkerVideoStatus): boolean {
  return ["UPLOADED", "QUEUED", "INSPECTING", "PROCESSING", "FAILED"].includes(status);
}

function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}

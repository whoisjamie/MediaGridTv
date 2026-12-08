import type { PrismaClient } from "@mediagrid/database";

export type MediaWorkerVideoStatus =
  | "UPLOADING"
  | "UPLOADED"
  | "QUEUED"
  | "INSPECTING"
  | "PROCESSING"
  | "VERIFYING"
  | "READY"
  | "PUBLISHED"
  | "EXPIRED"
  | "FAILED"
  | "ARCHIVED"
  | "DELETED";

export type MediaWorkerVideo = {
  id: string;
  sourceObjectKey: string | null;
  sourceChecksumSha256: string | null;
  sourceSizeBytes: bigint | null;
  status: MediaWorkerVideoStatus;
};

export type ReadyMediaOutput = {
  videoId: string;
  durationMs: number | null;
  completedAt: Date;
  renditions: Array<{
    resolution: string;
    width: number;
    height: number;
    bitrate: number;
    videoCodec: string;
    audioCodec: string;
    playlistObjectKey: string;
    sizeBytes: bigint;
  }>;
  thumbnail: {
    type: string;
    objectKey: string;
    width: number;
    height: number;
  };
};

export type AbandonedUpload = {
  id: string;
  sourceObjectKey: string | null;
  uploadMultipartId: string | null;
};

export interface MediaWorkerRepository {
  findVideo(videoId: string): Promise<MediaWorkerVideo | null>;
  markInspecting(videoId: string, startedAt: Date): Promise<void>;
  markProcessing(videoId: string): Promise<void>;
  replaceOutputsAndMarkReady(input: ReadyMediaOutput): Promise<void>;
  markFailed(videoId: string, error: string, failedAt: Date): Promise<void>;
  findAbandonedUploads(now: Date, limit: number): Promise<AbandonedUpload[]>;
  markUploadAbandoned(videoId: string, failedAt: Date): Promise<void>;
  createSystemAuditLog(input: {
    action: string;
    entityType: string;
    entityId: string;
    afterData?: unknown;
  }): Promise<void>;
}

export class PrismaMediaWorkerRepository implements MediaWorkerRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findVideo(videoId: string): Promise<MediaWorkerVideo | null> {
    return this.prisma.video.findFirst({
      where: {
        id: videoId,
        deletedAt: null,
      },
      select: {
        id: true,
        sourceObjectKey: true,
        sourceChecksumSha256: true,
        sourceSizeBytes: true,
        status: true,
      },
    });
  }

  async markInspecting(videoId: string, startedAt: Date): Promise<void> {
    await this.prisma.video.update({
      where: { id: videoId },
      data: {
        status: "INSPECTING",
        processingStartedAt: startedAt,
        processingError: null,
      },
    });
  }

  async markProcessing(videoId: string): Promise<void> {
    await this.prisma.video.update({
      where: { id: videoId },
      data: {
        status: "PROCESSING",
      },
    });
  }

  async replaceOutputsAndMarkReady(input: ReadyMediaOutput): Promise<void> {
    await this.prisma.$transaction(async (transaction) => {
      await transaction.videoRendition.deleteMany({
        where: {
          videoId: input.videoId,
        },
      });
      // Replace only worker-generated posters; admin-uploaded CUSTOM
      // thumbnails must survive reprocessing.
      await transaction.thumbnail.deleteMany({
        where: {
          videoId: input.videoId,
          type: input.thumbnail.type,
        },
      });
      await transaction.videoRendition.createMany({
        data: input.renditions.map((rendition) => ({
          videoId: input.videoId,
          resolution: rendition.resolution,
          width: rendition.width,
          height: rendition.height,
          bitrate: rendition.bitrate,
          videoCodec: rendition.videoCodec,
          audioCodec: rendition.audioCodec,
          playlistObjectKey: rendition.playlistObjectKey,
          sizeBytes: rendition.sizeBytes,
          processingStatus: "READY",
        })),
      });
      await transaction.thumbnail.create({
        data: {
          videoId: input.videoId,
          type: input.thumbnail.type,
          objectKey: input.thumbnail.objectKey,
          width: input.thumbnail.width,
          height: input.thumbnail.height,
        },
      });
      await transaction.video.update({
        where: {
          id: input.videoId,
        },
        data: {
          durationMs: input.durationMs,
          status: "READY",
          processingCompletedAt: input.completedAt,
          processingError: null,
        },
      });
    });
  }

  async markFailed(videoId: string, error: string, failedAt: Date): Promise<void> {
    await this.prisma.video.update({
      where: { id: videoId },
      data: {
        status: "FAILED",
        processingCompletedAt: failedAt,
        processingError: error.slice(0, 4_000),
      },
    });
  }

  async findAbandonedUploads(now: Date, limit: number): Promise<AbandonedUpload[]> {
    return this.prisma.video.findMany({
      where: {
        status: "UPLOADING",
        deletedAt: null,
        uploadExpiresAt: {
          lt: now,
        },
      },
      select: {
        id: true,
        sourceObjectKey: true,
        uploadMultipartId: true,
      },
      orderBy: { uploadExpiresAt: "asc" },
      take: limit,
    });
  }

  async markUploadAbandoned(videoId: string, failedAt: Date): Promise<void> {
    await this.prisma.video.update({
      where: { id: videoId },
      data: {
        status: "FAILED",
        processingCompletedAt: failedAt,
        processingError: "Upload was abandoned and its storage was cleaned up.",
      },
    });
  }

  async createSystemAuditLog(input: {
    action: string;
    entityType: string;
    entityId: string;
    afterData?: unknown;
  }): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        afterData: input.afterData === undefined ? undefined : (input.afterData as object),
      },
    });
  }
}

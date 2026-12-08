import type { PrismaClient } from "@mediagrid/database";
import type {
  AdminMediaChangeResult,
  AdminUpdateMediaInput,
  BroadcastDelivery,
  BroadcastEvent,
  BroadcastTriggerSource,
  CompleteMediaUploadInput,
  CreateMediaUploadInput,
  CreateVideoScheduleInput,
  MediaListFilters,
  MediaListResult,
  MediaThumbnail,
  MediaUpload,
  PlayableMedia,
  UpdateVideoScheduleInput,
  VideoSchedule,
} from "./media.types";

export interface MediaRepository {
  createUpload(input: CreateMediaUploadInput): Promise<MediaUpload>;
  listAdminVideos(filters: MediaListFilters): Promise<MediaListResult>;
  findAdminVideoById(videoId: string): Promise<MediaUpload | null>;
  findUploadById(uploadId: string): Promise<MediaUpload | null>;
  findPlayableByIdForDevice(input: {
    videoId: string;
    deviceId: string;
    now: Date;
  }): Promise<PlayableMedia | null>;
  listPlayableForDevice(input: { deviceId: string; now: Date }): Promise<PlayableMedia[]>;
  updateAdminVideo(
    videoId: string,
    input: Omit<AdminUpdateMediaInput, "adminUserId" | "ipAddress" | "requestId">,
  ): Promise<AdminMediaChangeResult | null>;
  deleteAdminVideo(videoId: string, deletedAt: Date): Promise<AdminMediaChangeResult | null>;
  markUploadCompleted(input: CompleteMediaUploadInput): Promise<MediaUpload>;
  markProcessingQueued(uploadId: string, queuedAt: Date): Promise<MediaUpload>;
  extendUploadExpiry(uploadId: string, uploadExpiresAt: Date): Promise<void>;
  markUploadAborted(uploadId: string, abortedAt: Date): Promise<MediaUpload>;
  listThumbnails(videoId: string): Promise<MediaThumbnail[]>;
  findThumbnailById(videoId: string, thumbnailId: string): Promise<MediaThumbnail | null>;
  createThumbnail(input: {
    videoId: string;
    type: string;
    objectKey: string;
  }): Promise<MediaThumbnail>;
  deleteThumbnail(thumbnailId: string): Promise<void>;
  listSchedules(videoId: string): Promise<VideoSchedule[]>;
  findScheduleById(videoId: string, scheduleId: string): Promise<VideoSchedule | null>;
  createSchedule(videoId: string, input: CreateVideoScheduleInput): Promise<VideoSchedule>;
  updateSchedule(
    videoId: string,
    scheduleId: string,
    input: UpdateVideoScheduleInput,
  ): Promise<VideoSchedule>;
  deleteSchedule(scheduleId: string): Promise<void>;
  listOnlineDeviceIds(): Promise<string[]>;
  createBroadcastEvent(input: {
    videoId: string;
    triggerSource: BroadcastTriggerSource;
    scheduleId?: string | null;
    triggeredBy?: string | null;
  }): Promise<BroadcastEvent>;
  getLatestBroadcastEvent(): Promise<BroadcastEvent | null>;
  getLatestBroadcastEventForVideo(videoId: string): Promise<BroadcastEvent | null>;
  getBroadcastDelivery(broadcastEventId: string): Promise<BroadcastDelivery>;
}

export class PrismaMediaRepository implements MediaRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async createUpload(input: CreateMediaUploadInput): Promise<MediaUpload> {
    return this.prisma.video.create({
      data: {
        titleUz: input.titleUz,
        titleRu: input.titleRu,
        titleEn: input.titleEn,
        descriptionUz: input.descriptionUz,
        descriptionRu: input.descriptionRu,
        descriptionEn: input.descriptionEn,
        sourceFilename: input.sourceFilename,
        sourceObjectKey: input.sourceObjectKey,
        sourceContentType: input.sourceContentType,
        sourceSizeBytes: input.sourceSizeBytes,
        sourceChecksumSha256: input.sourceChecksumSha256,
        uploadMultipartId: input.uploadMultipartId,
        uploadPartSizeBytes: input.uploadPartSizeBytes,
        uploadExpiresAt: input.uploadExpiresAt,
        status: "UPLOADING",
      },
      select: mediaSelect,
    });
  }

  async findUploadById(uploadId: string): Promise<MediaUpload | null> {
    return this.prisma.video.findFirst({
      where: {
        id: uploadId,
        deletedAt: null,
      },
      select: mediaSelect,
    });
  }

  async listAdminVideos(filters: MediaListFilters): Promise<MediaListResult> {
    const where = {
      deletedAt: null,
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.search
        ? {
            OR: [
              { titleUz: { contains: filters.search, mode: "insensitive" as const } },
              { titleRu: { contains: filters.search, mode: "insensitive" as const } },
              { titleEn: { contains: filters.search, mode: "insensitive" as const } },
              { sourceFilename: { contains: filters.search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };
    const skip = (filters.page - 1) * filters.limit;
    const [videos, totalItems] = await this.prisma.$transaction([
      this.prisma.video.findMany({
        where,
        select: mediaSelect,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip,
        take: filters.limit,
      }),
      this.prisma.video.count({ where }),
    ]);

    return { videos, totalItems };
  }

  async findAdminVideoById(videoId: string): Promise<MediaUpload | null> {
    return this.prisma.video.findFirst({
      where: {
        id: videoId,
        deletedAt: null,
      },
      select: mediaSelect,
    });
  }

  async findPlayableByIdForDevice(input: {
    videoId: string;
    deviceId: string;
    now: Date;
  }): Promise<PlayableMedia | null> {
    return this.prisma.video.findFirst({
      where: {
        id: input.videoId,
        ...this.buildPlayableWhere(input.now),
      },
      select: playableMediaSelect,
    });
  }

  async listPlayableForDevice(input: { deviceId: string; now: Date }): Promise<PlayableMedia[]> {
    return this.prisma.video.findMany({
      where: {
        ...this.buildPlayableWhere(input.now),
        renditions: {
          some: {},
        },
      },
      orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
      select: playableMediaSelect,
    });
  }

  /**
   * Where-clause shared by playback authorization and the device catalog: a
   * single global channel, so every video visible to one device is visible
   * to all of them — no per-device targeting.
   */
  private buildPlayableWhere(now: Date) {
    return {
      deletedAt: null,
      status: "PUBLISHED" as const,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    };
  }

  async markUploadCompleted(input: CompleteMediaUploadInput): Promise<MediaUpload> {
    return this.prisma.video.update({
      where: {
        id: input.uploadId,
      },
      data: {
        sourceSizeBytes: input.sourceSizeBytes,
        sourceChecksumSha256: input.sourceChecksumSha256,
        status: "UPLOADED",
        uploadCompletedAt: input.completedAt,
      },
      select: mediaSelect,
    });
  }

  async markProcessingQueued(uploadId: string, queuedAt: Date): Promise<MediaUpload> {
    return this.prisma.video.update({
      where: {
        id: uploadId,
      },
      data: {
        status: "QUEUED",
        processingQueuedAt: queuedAt,
      },
      select: mediaSelect,
    });
  }

  async extendUploadExpiry(uploadId: string, uploadExpiresAt: Date): Promise<void> {
    await this.prisma.video.update({
      where: {
        id: uploadId,
      },
      data: {
        uploadExpiresAt,
      },
      select: { id: true },
    });
  }

  async markUploadAborted(uploadId: string, abortedAt: Date): Promise<MediaUpload> {
    return this.prisma.video.update({
      where: {
        id: uploadId,
      },
      data: {
        status: "DELETED",
        deletedAt: abortedAt,
      },
      select: mediaSelect,
    });
  }

  async updateAdminVideo(
    videoId: string,
    input: Omit<AdminUpdateMediaInput, "adminUserId" | "ipAddress" | "requestId">,
  ): Promise<AdminMediaChangeResult | null> {
    const before = await this.findAdminVideoById(videoId);

    if (!before) {
      return null;
    }

    const after = await this.prisma.video.update({
      where: { id: videoId },
      data: {
        ...(input.titleUz !== undefined ? { titleUz: input.titleUz } : {}),
        ...(input.titleRu !== undefined ? { titleRu: input.titleRu } : {}),
        ...(input.titleEn !== undefined ? { titleEn: input.titleEn } : {}),
        ...(input.descriptionUz !== undefined ? { descriptionUz: input.descriptionUz } : {}),
        ...(input.descriptionRu !== undefined ? { descriptionRu: input.descriptionRu } : {}),
        ...(input.descriptionEn !== undefined ? { descriptionEn: input.descriptionEn } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.autoplayEnabled !== undefined ? { autoplayEnabled: input.autoplayEnabled } : {}),
        ...(input.status === "PUBLISHED" && !before.publishedAt
          ? { publishedAt: input.publishedAt ?? new Date() }
          : input.publishedAt !== undefined
            ? { publishedAt: input.publishedAt }
            : {}),
        ...(input.expiresAt !== undefined ? { expiresAt: input.expiresAt } : {}),
      },
      select: mediaSelect,
    });

    return { before, after };
  }

  async listThumbnails(videoId: string): Promise<MediaThumbnail[]> {
    return this.prisma.thumbnail.findMany({
      where: { videoId },
      select: thumbnailSelect,
      orderBy: [{ type: "asc" }, { id: "asc" }],
    });
  }

  async findThumbnailById(videoId: string, thumbnailId: string): Promise<MediaThumbnail | null> {
    return this.prisma.thumbnail.findFirst({
      where: { id: thumbnailId, videoId },
      select: thumbnailSelect,
    });
  }

  async createThumbnail(input: {
    videoId: string;
    type: string;
    objectKey: string;
  }): Promise<MediaThumbnail> {
    return this.prisma.thumbnail.create({
      data: {
        videoId: input.videoId,
        type: input.type,
        objectKey: input.objectKey,
      },
      select: thumbnailSelect,
    });
  }

  async deleteThumbnail(thumbnailId: string): Promise<void> {
    await this.prisma.thumbnail.delete({
      where: { id: thumbnailId },
      select: { id: true },
    });
  }

  async listSchedules(videoId: string): Promise<VideoSchedule[]> {
    return this.prisma.videoSchedule.findMany({
      where: { videoId },
      select: scheduleSelect,
      orderBy: [{ createdAt: "asc" }],
    });
  }

  async findScheduleById(videoId: string, scheduleId: string): Promise<VideoSchedule | null> {
    return this.prisma.videoSchedule.findFirst({
      where: { id: scheduleId, videoId },
      select: scheduleSelect,
    });
  }

  async createSchedule(videoId: string, input: CreateVideoScheduleInput): Promise<VideoSchedule> {
    return this.prisma.videoSchedule.create({
      data: {
        videoId,
        daysOfWeek: input.daysOfWeek,
        timeOfDay: input.timeOfDay,
        isActive: input.isActive ?? true,
        createdBy: input.createdBy,
      },
      select: scheduleSelect,
    });
  }

  async updateSchedule(
    videoId: string,
    scheduleId: string,
    input: UpdateVideoScheduleInput,
  ): Promise<VideoSchedule> {
    return this.prisma.videoSchedule.update({
      where: { id: scheduleId, videoId },
      data: {
        ...(input.daysOfWeek !== undefined ? { daysOfWeek: input.daysOfWeek } : {}),
        ...(input.timeOfDay !== undefined ? { timeOfDay: input.timeOfDay } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
      select: scheduleSelect,
    });
  }

  async deleteSchedule(scheduleId: string): Promise<void> {
    await this.prisma.videoSchedule.delete({
      where: { id: scheduleId },
      select: { id: true },
    });
  }

  async listOnlineDeviceIds(): Promise<string[]> {
    const devices = await this.prisma.device.findMany({
      where: { status: "ONLINE", revokedAt: null },
      select: { id: true },
    });

    return devices.map((device) => device.id);
  }

  async createBroadcastEvent(input: {
    videoId: string;
    triggerSource: BroadcastTriggerSource;
    scheduleId?: string | null;
    triggeredBy?: string | null;
  }): Promise<BroadcastEvent> {
    return this.prisma.broadcastEvent.create({
      data: {
        videoId: input.videoId,
        triggerSource: input.triggerSource,
        scheduleId: input.scheduleId ?? null,
        triggeredBy: input.triggeredBy ?? null,
      },
      select: broadcastEventSelect,
    });
  }

  async getLatestBroadcastEvent(): Promise<BroadcastEvent | null> {
    return this.prisma.broadcastEvent.findFirst({
      orderBy: { triggeredAt: "desc" },
      select: broadcastEventSelect,
    });
  }

  async getLatestBroadcastEventForVideo(videoId: string): Promise<BroadcastEvent | null> {
    return this.prisma.broadcastEvent.findFirst({
      where: { videoId },
      orderBy: { triggeredAt: "desc" },
      select: broadcastEventSelect,
    });
  }

  async getBroadcastDelivery(broadcastEventId: string): Promise<BroadcastDelivery> {
    const broadcast = await this.prisma.broadcastEvent.findUnique({
      where: { id: broadcastEventId },
      select: broadcastEventSelect,
    });

    if (!broadcast) {
      return { broadcast: null, devices: [] };
    }

    const [devices, targets, sessions] = await Promise.all([
      this.prisma.device.findMany({
        where: { revokedAt: null },
        select: { id: true, name: true, platform: true },
        orderBy: { name: "asc" },
      }),
      this.prisma.commandTarget.findMany({
        where: { command: { idempotencyKey: { startsWith: `broadcast:${broadcastEventId}:` } } },
        select: { deviceId: true },
      }),
      this.prisma.playbackSession.findMany({
        where: { broadcastEventId },
        select: { deviceId: true, startedAt: true },
        orderBy: { startedAt: "asc" },
      }),
    ]);

    return {
      broadcast,
      devices: classifyBroadcastDelivery(devices, targets, sessions),
    };
  }

  async deleteAdminVideo(videoId: string, deletedAt: Date): Promise<AdminMediaChangeResult | null> {
    const before = await this.findAdminVideoById(videoId);

    if (!before) {
      return null;
    }

    const after = await this.prisma.video.update({
      where: { id: videoId },
      data: {
        status: "DELETED",
        deletedAt,
      },
      select: mediaSelect,
    });

    return { before, after };
  }
}

const mediaSelect = {
  id: true,
  titleUz: true,
  titleRu: true,
  titleEn: true,
  descriptionUz: true,
  descriptionRu: true,
  descriptionEn: true,
  durationMs: true,
  sourceFilename: true,
  sourceObjectKey: true,
  sourceContentType: true,
  sourceSizeBytes: true,
  sourceChecksumSha256: true,
  uploadMultipartId: true,
  uploadPartSizeBytes: true,
  uploadExpiresAt: true,
  status: true,
  autoplayEnabled: true,
  publishedAt: true,
  expiresAt: true,
  uploadCompletedAt: true,
  processingQueuedAt: true,
  processingStartedAt: true,
  processingCompletedAt: true,
  processingError: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
} as const;

const thumbnailSelect = {
  id: true,
  type: true,
  objectKey: true,
  width: true,
  height: true,
} as const;

const scheduleSelect = {
  id: true,
  videoId: true,
  daysOfWeek: true,
  timeOfDay: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const;

const broadcastEventSelect = {
  id: true,
  videoId: true,
  triggerSource: true,
  scheduleId: true,
  triggeredAt: true,
  triggeredBy: true,
} as const;

export function classifyBroadcastDelivery(
  devices: { id: string; name: string | null; platform: string }[],
  targets: { deviceId: string }[],
  sessions: { deviceId: string; startedAt: Date }[],
): BroadcastDelivery["devices"] {
  const targetedDeviceIds = new Set(targets.map((target) => target.deviceId));
  const playedAtByDevice = new Map<string, Date>();

  for (const session of sessions) {
    const earliest = playedAtByDevice.get(session.deviceId);

    if (!earliest || session.startedAt < earliest) {
      playedAtByDevice.set(session.deviceId, session.startedAt);
    }
  }

  return devices.map((device) => {
    const playedAt = playedAtByDevice.get(device.id) ?? null;

    return {
      deviceId: device.id,
      name: device.name,
      platform: device.platform,
      status: playedAt ? "PLAYED" : targetedDeviceIds.has(device.id) ? "PENDING" : "NOT_REACHED",
      playedAt,
    };
  });
}

const playableMediaSelect = {
  id: true,
  titleUz: true,
  titleRu: true,
  titleEn: true,
  durationMs: true,
  status: true,
  publishedAt: true,
  expiresAt: true,
  renditions: {
    select: {
      id: true,
      resolution: true,
      width: true,
      height: true,
      bitrate: true,
      videoCodec: true,
      audioCodec: true,
      playlistObjectKey: true,
      sizeBytes: true,
      processingStatus: true,
    },
    orderBy: {
      height: "asc",
    },
  },
  thumbnails: {
    select: {
      id: true,
      type: true,
      objectKey: true,
      width: true,
      height: true,
    },
  },
} as const;

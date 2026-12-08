import { randomUUID } from "node:crypto";
import {
  createPlayVideoCommandPayload,
  playVideoCommandIdempotencyKey,
  playVideoCommandPriority,
} from "@mediagrid/command-contracts";
import type { CommandsService } from "../commands/commands.service";
import {
  InvalidMediaChecksumError,
  InvalidMediaFileSizeError,
  InvalidMediaStatusTransitionError,
  MediaAssetStorageUnavailableError,
  MediaMultipartUnavailableError,
  MediaProcessingNotRetryableError,
  MediaQueueUnavailableError,
  MediaThumbnailNotDeletableError,
  MediaThumbnailNotFoundError,
  MediaUploadNotAbortableError,
  MediaUploadNotCompletableError,
  MediaUploadNotFoundError,
  MediaUploadNotMultipartError,
  VideoNotPublishedError,
  VideoScheduleNotFoundError,
} from "./media.errors";
import {
  assertRequestedPartNumbers,
  assertThumbnailUpload,
  assertUploadPolicy,
  assertUploadedPartsMatchDeclaredSource,
  assertVideoScheduleInput,
  isMultipartUpload,
  planMultipartUpload,
  thumbnailFileExtensions,
} from "./media.policy";
import type { MediaProcessingQueue } from "./media.queue";
import type { MediaRepository } from "./media.repository";
import type { MediaAssetStorage, MultipartUploadStorage, UploadAuthorizer } from "./media.storage";
import type {
  AbortUploadInput,
  AdminDeleteMediaInput,
  AdminUpdateMediaInput,
  BroadcastEvent,
  BroadcastTriggerSource,
  MediaAsset,
  MediaAssetAdminContext,
  MediaListFilters,
  MediaThumbnail,
  MediaUpload,
  MultipartUploadPlan,
  PublicBroadcastDelivery,
  PublicBroadcastEvent,
  PublicMediaThumbnail,
  PublicMediaUpload,
  PublicVideoSchedule,
  UpdateVideoScheduleInput,
  UploadAuthorization,
  UploadPartAuthorization,
  UploadedPart,
  VideoSchedule,
} from "./media.types";

type MediaAuditLogger = {
  createAuditLog(input: {
    adminUserId?: string;
    action: string;
    entityType: string;
    entityId?: string;
    beforeData?: unknown;
    afterData?: unknown;
    ipAddress?: string;
    requestId?: string;
  }): Promise<void>;
};

export type MediaUploadConfig = {
  multipartThresholdBytes: bigint;
  multipartPartSizeBytes: number;
  uploadSessionTtlSeconds: number;
};

const defaultUploadConfig: MediaUploadConfig = {
  multipartThresholdBytes: 64n * 1024n * 1024n,
  multipartPartSizeBytes: 64 * 1024 * 1024,
  uploadSessionTtlSeconds: 86_400,
};

export class MediaService {
  private readonly uploadConfig: MediaUploadConfig;

  constructor(
    private readonly mediaRepository: MediaRepository,
    private readonly uploadAuthorizer: UploadAuthorizer,
    private readonly processingQueue?: MediaProcessingQueue,
    private readonly auditLogger?: MediaAuditLogger,
    private readonly multipartStorage?: MultipartUploadStorage,
    private readonly assetStorage?: MediaAssetStorage,
    uploadConfig?: MediaUploadConfig,
    private readonly commandsService?: CommandsService,
  ) {
    this.uploadConfig = uploadConfig ?? defaultUploadConfig;
  }

  async createUpload(input: {
    titleUz?: string;
    titleRu?: string;
    titleEn: string;
    descriptionUz?: string;
    descriptionRu?: string;
    descriptionEn?: string;
    sourceFilename: string;
    sourceContentType: string;
    sourceSizeBytes: string;
    sourceChecksumSha256: string;
  }): Promise<{
    upload: PublicMediaUpload;
    authorization?: UploadAuthorization;
    multipart?: MultipartUploadPlan;
  }> {
    const sourceSizeBytes = parseSizeBytes(input.sourceSizeBytes);
    assertUploadPolicy({
      sourceContentType: input.sourceContentType,
      sourceSizeBytes,
    });

    const sourceObjectKey = createSourceObjectKey(input.sourceFilename);
    const uploadExpiresAt = this.nextUploadExpiry();
    const wantsMultipart = isMultipartUpload({
      sourceSizeBytes,
      multipartThresholdBytes: this.uploadConfig.multipartThresholdBytes,
    });

    if (wantsMultipart && !this.multipartStorage) {
      throw new MediaMultipartUnavailableError();
    }

    if (wantsMultipart && this.multipartStorage) {
      const plan = planMultipartUpload({
        sourceSizeBytes,
        partSizeBytes: this.uploadConfig.multipartPartSizeBytes,
      });
      const multipartUploadId = await this.multipartStorage.createMultipartUpload({
        objectKey: sourceObjectKey,
        contentType: input.sourceContentType,
        checksumSha256: input.sourceChecksumSha256,
        sizeBytes: sourceSizeBytes,
      });
      const upload = await this.mediaRepository.createUpload({
        titleUz: input.titleUz,
        titleRu: input.titleRu,
        titleEn: input.titleEn,
        descriptionUz: input.descriptionUz,
        descriptionRu: input.descriptionRu,
        descriptionEn: input.descriptionEn,
        sourceFilename: input.sourceFilename,
        sourceContentType: input.sourceContentType,
        sourceSizeBytes,
        sourceChecksumSha256: input.sourceChecksumSha256,
        sourceObjectKey,
        uploadMultipartId: multipartUploadId,
        uploadPartSizeBytes: plan.partSizeBytes,
        uploadExpiresAt,
      });

      return {
        upload: toPublicMediaUpload(upload),
        multipart: plan,
      };
    }

    const upload = await this.mediaRepository.createUpload({
      titleUz: input.titleUz,
      titleRu: input.titleRu,
      titleEn: input.titleEn,
      descriptionUz: input.descriptionUz,
      descriptionRu: input.descriptionRu,
      descriptionEn: input.descriptionEn,
      sourceFilename: input.sourceFilename,
      sourceContentType: input.sourceContentType,
      sourceSizeBytes,
      sourceChecksumSha256: input.sourceChecksumSha256,
      sourceObjectKey,
      uploadExpiresAt,
    });

    return {
      upload: toPublicMediaUpload(upload),
      authorization: this.uploadAuthorizer.createUploadAuthorization({
        objectKey: sourceObjectKey,
        contentType: input.sourceContentType,
        checksumSha256: input.sourceChecksumSha256,
        sizeBytes: sourceSizeBytes,
      }),
    };
  }

  async createUploadPartAuthorizations(
    uploadId: string,
    partNumbers: number[],
  ): Promise<{ parts: UploadPartAuthorization[] }> {
    const { upload, multipartStorage, plan } = await this.getResumableUpload(uploadId);
    assertRequestedPartNumbers(partNumbers, plan.partCount);

    if (upload.status !== "UPLOADING") {
      throw new MediaUploadNotCompletableError();
    }

    // Sliding deadline: part activity keeps the session out of abandoned-upload cleanup.
    await this.mediaRepository.extendUploadExpiry(upload.id, this.nextUploadExpiry());

    return {
      parts: partNumbers.map((partNumber) =>
        multipartStorage.createUploadPartAuthorization({
          objectKey: upload.sourceObjectKey ?? "",
          multipartUploadId: upload.uploadMultipartId ?? "",
          partNumber,
        }),
      ),
    };
  }

  async listUploadedParts(uploadId: string): Promise<{
    partSizeBytes: number;
    partCount: number;
    parts: UploadedPart[];
  }> {
    const { upload, multipartStorage, plan } = await this.getResumableUpload(uploadId);
    const parts = await multipartStorage.listUploadedParts({
      objectKey: upload.sourceObjectKey ?? "",
      multipartUploadId: upload.uploadMultipartId ?? "",
    });

    return {
      partSizeBytes: plan.partSizeBytes,
      partCount: plan.partCount,
      parts: parts.map((part) => ({
        partNumber: part.partNumber,
        sizeBytes: part.sizeBytes.toString(),
      })),
    };
  }

  async abortUpload(uploadId: string, input: AbortUploadInput): Promise<PublicMediaUpload> {
    const upload = await this.mediaRepository.findUploadById(uploadId);

    if (!upload) {
      throw new MediaUploadNotFoundError();
    }

    if (upload.status !== "UPLOADING" && upload.status !== "UPLOADED") {
      throw new MediaUploadNotAbortableError();
    }

    if (upload.uploadMultipartId && upload.sourceObjectKey) {
      if (!this.multipartStorage) {
        throw new MediaMultipartUnavailableError();
      }

      await this.multipartStorage.abortMultipartUpload({
        objectKey: upload.sourceObjectKey,
        multipartUploadId: upload.uploadMultipartId,
      });
    }

    const aborted = await this.mediaRepository.markUploadAborted(uploadId, new Date());

    await this.auditLogger?.createAuditLog({
      adminUserId: input.adminUserId,
      action: "VIDEO_UPLOAD_ABORTED",
      entityType: "Video",
      entityId: uploadId,
      beforeData: toPublicMediaUpload(upload),
      afterData: toPublicMediaUpload(aborted),
      ipAddress: input.ipAddress,
      requestId: input.requestId,
    });

    return toPublicMediaUpload(aborted);
  }

  private async finishMultipartUpload(upload: MediaUpload, sourceSizeBytes: bigint): Promise<void> {
    const { multipartStorage, plan } = await this.getResumableUpload(upload.id);
    const parts = await multipartStorage.listUploadedParts({
      objectKey: upload.sourceObjectKey ?? "",
      multipartUploadId: upload.uploadMultipartId ?? "",
    });

    assertUploadedPartsMatchDeclaredSource({
      parts,
      partSizeBytes: plan.partSizeBytes,
      partCount: plan.partCount,
      sourceSizeBytes,
    });

    await multipartStorage.completeMultipartUpload({
      objectKey: upload.sourceObjectKey ?? "",
      multipartUploadId: upload.uploadMultipartId ?? "",
      parts: parts.map((part) => ({ partNumber: part.partNumber, etag: part.etag })),
    });
  }

  private async getResumableUpload(uploadId: string): Promise<{
    upload: MediaUpload;
    multipartStorage: MultipartUploadStorage;
    plan: MultipartUploadPlan;
  }> {
    const upload = await this.mediaRepository.findUploadById(uploadId);

    if (!upload) {
      throw new MediaUploadNotFoundError();
    }

    if (!upload.uploadMultipartId || !upload.uploadPartSizeBytes || !upload.sourceObjectKey) {
      throw new MediaUploadNotMultipartError();
    }

    if (!this.multipartStorage) {
      throw new MediaMultipartUnavailableError();
    }

    if (upload.sourceSizeBytes === null) {
      throw new MediaUploadNotCompletableError();
    }

    return {
      upload,
      multipartStorage: this.multipartStorage,
      plan: planMultipartUpload({
        sourceSizeBytes: upload.sourceSizeBytes,
        partSizeBytes: upload.uploadPartSizeBytes,
      }),
    };
  }

  private nextUploadExpiry(): Date {
    return new Date(Date.now() + this.uploadConfig.uploadSessionTtlSeconds * 1000);
  }

  async completeUpload(input: {
    uploadId: string;
    sourceSizeBytes: string;
    sourceChecksumSha256: string;
  }): Promise<PublicMediaUpload> {
    if (!this.processingQueue) {
      throw new MediaQueueUnavailableError();
    }

    const upload = await this.mediaRepository.findUploadById(input.uploadId);

    if (!upload) {
      throw new MediaUploadNotFoundError();
    }

    const sourceSizeBytes = parseSizeBytes(input.sourceSizeBytes);

    if (upload.sourceSizeBytes !== null && upload.sourceSizeBytes !== sourceSizeBytes) {
      throw new InvalidMediaFileSizeError();
    }

    if (upload.sourceChecksumSha256 !== input.sourceChecksumSha256) {
      throw new InvalidMediaChecksumError();
    }

    if (isUploadAlreadyCompleted(upload.status)) {
      return toPublicMediaUpload(upload);
    }

    if (upload.status !== "UPLOADING" && upload.status !== "UPLOADED") {
      throw new MediaUploadNotCompletableError();
    }

    if (upload.status === "UPLOADING" && upload.uploadMultipartId) {
      await this.finishMultipartUpload(upload, sourceSizeBytes);
    }

    const uploaded =
      upload.status === "UPLOADED"
        ? upload
        : await this.mediaRepository.markUploadCompleted({
            uploadId: input.uploadId,
            sourceSizeBytes,
            sourceChecksumSha256: input.sourceChecksumSha256,
            completedAt: new Date(),
          });

    if (!uploaded.sourceObjectKey || !uploaded.sourceChecksumSha256 || !uploaded.sourceSizeBytes) {
      throw new MediaUploadNotCompletableError();
    }

    await this.processingQueue.enqueue({
      videoId: uploaded.id,
      sourceObjectKey: uploaded.sourceObjectKey,
      sourceChecksumSha256: uploaded.sourceChecksumSha256,
      sourceSizeBytes: uploaded.sourceSizeBytes.toString(),
      enqueuedAt: new Date().toISOString(),
    });

    return toPublicMediaUpload(
      await this.mediaRepository.markProcessingQueued(uploaded.id, new Date()),
    );
  }

  async retryProcessing(
    videoId: string,
    context: MediaAssetAdminContext,
  ): Promise<PublicMediaUpload> {
    if (!this.processingQueue) {
      throw new MediaQueueUnavailableError();
    }

    const video = await this.getExistingVideo(videoId);

    if (
      video.status !== "FAILED" ||
      !video.uploadCompletedAt ||
      !video.sourceObjectKey ||
      !video.sourceChecksumSha256 ||
      !video.sourceSizeBytes
    ) {
      throw new MediaProcessingNotRetryableError();
    }

    await this.processingQueue.enqueue(
      {
        videoId: video.id,
        sourceObjectKey: video.sourceObjectKey,
        sourceChecksumSha256: video.sourceChecksumSha256,
        sourceSizeBytes: video.sourceSizeBytes.toString(),
        enqueuedAt: new Date().toISOString(),
      },
      // The original jobId may survive as a retained failed job; a fresh
      // jobId ensures BullMQ actually accepts the retry.
      { jobId: `${video.id}-retry-${Date.now()}` },
    );

    const queued = await this.mediaRepository.markProcessingQueued(video.id, new Date());

    await this.auditLogger?.createAuditLog({
      adminUserId: context.adminUserId,
      action: "VIDEO_PROCESSING_RETRIED",
      entityType: "Video",
      entityId: video.id,
      beforeData: toPublicMediaUpload(video),
      afterData: toPublicMediaUpload(queued),
      ipAddress: context.ipAddress,
      requestId: context.requestId,
    });

    return toPublicMediaUpload(queued);
  }

  async getUploadStatus(uploadId: string): Promise<PublicMediaUpload> {
    const upload = await this.mediaRepository.findUploadById(uploadId);

    if (!upload) {
      throw new MediaUploadNotFoundError();
    }

    return toPublicMediaUpload(upload);
  }

  async listThumbnails(videoId: string): Promise<{ thumbnails: PublicMediaThumbnail[] }> {
    await this.getExistingVideo(videoId);

    return {
      thumbnails: (await this.mediaRepository.listThumbnails(videoId)).map(toPublicThumbnail),
    };
  }

  async uploadThumbnail(
    videoId: string,
    input: { body: Uint8Array; contentType: string },
    context: MediaAssetAdminContext,
  ): Promise<PublicMediaThumbnail> {
    await this.getExistingVideo(videoId);
    assertThumbnailUpload({ contentType: input.contentType, sizeBytes: input.body.byteLength });
    const assetStorage = this.getAssetStorage();
    const extension = thumbnailFileExtensions[input.contentType];
    const objectKey = `thumbnails/${videoId}/custom-${randomUUID()}.${extension}`;

    await assetStorage.writeAsset({
      objectKey,
      body: input.body,
      contentType: input.contentType,
    });

    // A video keeps at most one custom thumbnail; replace any previous one.
    const previousCustom = (await this.mediaRepository.listThumbnails(videoId)).filter(
      (thumbnail) => thumbnail.type === "CUSTOM",
    );

    for (const thumbnail of previousCustom) {
      await this.mediaRepository.deleteThumbnail(thumbnail.id);
      await this.deleteAssetBestEffort(thumbnail.objectKey);
    }

    const created = await this.mediaRepository.createThumbnail({
      videoId,
      type: "CUSTOM",
      objectKey,
    });

    await this.auditLogger?.createAuditLog({
      adminUserId: context.adminUserId,
      action: "VIDEO_THUMBNAIL_UPLOADED",
      entityType: "Video",
      entityId: videoId,
      beforeData: previousCustom.map(toPublicThumbnail),
      afterData: toPublicThumbnail(created),
      ipAddress: context.ipAddress,
      requestId: context.requestId,
    });

    return toPublicThumbnail(created);
  }

  async readThumbnailImage(videoId: string, thumbnailId: string): Promise<MediaAsset> {
    const thumbnail = await this.mediaRepository.findThumbnailById(videoId, thumbnailId);

    if (!thumbnail) {
      throw new MediaThumbnailNotFoundError();
    }

    return this.getAssetStorage().readAsset(thumbnail.objectKey);
  }

  async deleteThumbnail(
    videoId: string,
    thumbnailId: string,
    context: MediaAssetAdminContext,
  ): Promise<void> {
    const thumbnail = await this.mediaRepository.findThumbnailById(videoId, thumbnailId);

    if (!thumbnail) {
      throw new MediaThumbnailNotFoundError();
    }

    if (thumbnail.type !== "CUSTOM") {
      throw new MediaThumbnailNotDeletableError();
    }

    await this.mediaRepository.deleteThumbnail(thumbnailId);
    await this.deleteAssetBestEffort(thumbnail.objectKey);

    await this.auditLogger?.createAuditLog({
      adminUserId: context.adminUserId,
      action: "VIDEO_THUMBNAIL_DELETED",
      entityType: "Video",
      entityId: videoId,
      beforeData: toPublicThumbnail(thumbnail),
      ipAddress: context.ipAddress,
      requestId: context.requestId,
    });
  }

  async listSchedules(videoId: string): Promise<{ schedules: PublicVideoSchedule[] }> {
    await this.getExistingVideo(videoId);

    return {
      schedules: (await this.mediaRepository.listSchedules(videoId)).map(toPublicSchedule),
    };
  }

  async createSchedule(
    videoId: string,
    input: { daysOfWeek: number[]; timeOfDay: string; isActive?: boolean },
    context: MediaAssetAdminContext,
  ): Promise<PublicVideoSchedule> {
    await this.getExistingVideo(videoId);
    assertVideoScheduleInput(input);

    const created = await this.mediaRepository.createSchedule(videoId, {
      daysOfWeek: input.daysOfWeek,
      timeOfDay: input.timeOfDay,
      isActive: input.isActive,
      createdBy: context.adminUserId,
    });

    await this.auditLogger?.createAuditLog({
      adminUserId: context.adminUserId,
      action: "VIDEO_SCHEDULE_CREATED",
      entityType: "Video",
      entityId: videoId,
      afterData: toPublicSchedule(created),
      ipAddress: context.ipAddress,
      requestId: context.requestId,
    });

    return toPublicSchedule(created);
  }

  async updateSchedule(
    videoId: string,
    scheduleId: string,
    input: UpdateVideoScheduleInput,
    context: MediaAssetAdminContext,
  ): Promise<PublicVideoSchedule> {
    const schedule = await this.mediaRepository.findScheduleById(videoId, scheduleId);

    if (!schedule) {
      throw new VideoScheduleNotFoundError();
    }

    assertVideoScheduleInput({
      daysOfWeek: input.daysOfWeek ?? schedule.daysOfWeek,
      timeOfDay: input.timeOfDay ?? schedule.timeOfDay,
    });

    const updated = await this.mediaRepository.updateSchedule(videoId, scheduleId, input);

    await this.auditLogger?.createAuditLog({
      adminUserId: context.adminUserId,
      action: "VIDEO_SCHEDULE_UPDATED",
      entityType: "Video",
      entityId: videoId,
      beforeData: toPublicSchedule(schedule),
      afterData: toPublicSchedule(updated),
      ipAddress: context.ipAddress,
      requestId: context.requestId,
    });

    return toPublicSchedule(updated);
  }

  async deleteSchedule(
    videoId: string,
    scheduleId: string,
    context: MediaAssetAdminContext,
  ): Promise<void> {
    const schedule = await this.mediaRepository.findScheduleById(videoId, scheduleId);

    if (!schedule) {
      throw new VideoScheduleNotFoundError();
    }

    await this.mediaRepository.deleteSchedule(scheduleId);

    await this.auditLogger?.createAuditLog({
      adminUserId: context.adminUserId,
      action: "VIDEO_SCHEDULE_DELETED",
      entityType: "Video",
      entityId: videoId,
      beforeData: toPublicSchedule(schedule),
      ipAddress: context.ipAddress,
      requestId: context.requestId,
    });
  }

  async replayVideo(
    videoId: string,
    context: MediaAssetAdminContext,
  ): Promise<PublicBroadcastEvent> {
    const video = await this.getExistingVideo(videoId);

    if (video.status !== "PUBLISHED") {
      throw new VideoNotPublishedError();
    }

    const broadcastEvent = await this.triggerBroadcast({
      videoId,
      triggerSource: "MANUAL_REPLAY",
      triggeredBy: context.adminUserId,
    });

    await this.auditLogger?.createAuditLog({
      adminUserId: context.adminUserId,
      action: "VIDEO_REPLAYED",
      entityType: "Video",
      entityId: videoId,
      afterData: broadcastEvent,
      ipAddress: context.ipAddress,
      requestId: context.requestId,
    });

    return broadcastEvent;
  }

  async getLatestBroadcast(): Promise<{ broadcast: PublicBroadcastEvent | null }> {
    const broadcastEvent = await this.mediaRepository.getLatestBroadcastEvent();

    return { broadcast: broadcastEvent ? toPublicBroadcastEvent(broadcastEvent) : null };
  }

  async getBroadcastDelivery(videoId: string): Promise<PublicBroadcastDelivery> {
    const latest = await this.mediaRepository.getLatestBroadcastEventForVideo(videoId);

    if (!latest) {
      return { broadcast: null, devices: [] };
    }

    const delivery = await this.mediaRepository.getBroadcastDelivery(latest.id);

    return {
      broadcast: delivery.broadcast ? toPublicBroadcastEvent(delivery.broadcast) : null,
      devices: delivery.devices.map((device) => ({
        deviceId: device.deviceId,
        name: device.name,
        platform: device.platform,
        status: device.status,
        playedAt: device.playedAt ? device.playedAt.toISOString() : null,
      })),
    };
  }

  private async triggerBroadcast(input: {
    videoId: string;
    triggerSource: BroadcastTriggerSource;
    scheduleId?: string | null;
    triggeredBy?: string | null;
  }): Promise<PublicBroadcastEvent> {
    const broadcastEvent = await this.mediaRepository.createBroadcastEvent(input);

    if (this.commandsService) {
      const deviceIds = await this.mediaRepository.listOnlineDeviceIds();
      const payload = createPlayVideoCommandPayload({
        broadcastEventId: broadcastEvent.id,
        videoId: input.videoId,
      });
      const expiresAt = new Date(Date.now() + 2 * 60 * 1000);

      await Promise.all(
        deviceIds.map((deviceId) =>
          this.commandsService!.createForDevice({
            deviceId,
            commandType: "PLAY_VIDEO",
            payload,
            idempotencyKey: playVideoCommandIdempotencyKey(broadcastEvent.id, deviceId),
            priority: playVideoCommandPriority(),
            expiresAt,
            createdBy: input.triggeredBy,
          }),
        ),
      );
    }

    return toPublicBroadcastEvent(broadcastEvent);
  }

  private getAssetStorage(): MediaAssetStorage {
    if (!this.assetStorage) {
      throw new MediaAssetStorageUnavailableError();
    }

    return this.assetStorage;
  }

  private async getExistingVideo(videoId: string): Promise<MediaUpload> {
    const video = await this.mediaRepository.findAdminVideoById(videoId);

    if (!video) {
      throw new MediaUploadNotFoundError();
    }

    return video;
  }

  private async deleteAssetBestEffort(objectKey: string): Promise<void> {
    try {
      await this.getAssetStorage().deleteAsset(objectKey);
    } catch {
      // The database row is already gone; an orphaned private object is
      // acceptable and will not be served to any client.
    }
  }

  async listAdminVideos(input: Partial<MediaListFilters> = {}) {
    const page = input.page ?? 1;
    const limit = input.limit ?? 50;
    const result = await this.mediaRepository.listAdminVideos({
      page,
      limit,
      status: input.status,
      search: input.search,
    });

    return {
      videos: result.videos.map(toPublicMediaUpload),
      pagination: {
        page,
        limit,
        totalItems: result.totalItems,
        totalPages: result.totalItems === 0 ? 0 : Math.ceil(result.totalItems / limit),
      },
    };
  }

  async getAdminVideo(videoId: string): Promise<PublicMediaUpload> {
    const video = await this.mediaRepository.findAdminVideoById(videoId);

    if (!video) {
      throw new MediaUploadNotFoundError();
    }

    return toPublicMediaUpload(video);
  }

  async updateAdminVideo(
    videoId: string,
    input: AdminUpdateMediaInput,
  ): Promise<PublicMediaUpload> {
    const currentVideo = await this.mediaRepository.findAdminVideoById(videoId);

    if (!currentVideo) {
      throw new MediaUploadNotFoundError();
    }

    assertAdminStatusTransition(currentVideo, input.status);

    const change = await this.mediaRepository.updateAdminVideo(videoId, {
      titleUz: normalizeNullableText(input.titleUz),
      titleRu: normalizeNullableText(input.titleRu),
      titleEn: input.titleEn?.trim(),
      descriptionUz: normalizeNullableText(input.descriptionUz),
      descriptionRu: normalizeNullableText(input.descriptionRu),
      descriptionEn: normalizeNullableText(input.descriptionEn),
      status: input.status,
      autoplayEnabled: input.autoplayEnabled,
      publishedAt: input.publishedAt,
      expiresAt: input.expiresAt,
    });

    if (!change) {
      throw new MediaUploadNotFoundError();
    }

    await this.auditLogger?.createAuditLog({
      adminUserId: input.adminUserId,
      action: "VIDEO_UPDATED",
      entityType: "Video",
      entityId: videoId,
      beforeData: toPublicMediaUpload(change.before),
      afterData: toPublicMediaUpload(change.after),
      ipAddress: input.ipAddress,
      requestId: input.requestId,
    });

    const isNewlyPublished =
      currentVideo.status !== "PUBLISHED" && change.after.status === "PUBLISHED";
    const isFutureDated =
      change.after.publishedAt !== null && change.after.publishedAt.getTime() > Date.now();

    if (isNewlyPublished && change.after.autoplayEnabled && !isFutureDated) {
      await this.triggerBroadcast({
        videoId,
        triggerSource: "PUBLISH",
        triggeredBy: input.adminUserId,
      });
    }

    return toPublicMediaUpload(change.after);
  }

  async deleteAdminVideo(
    videoId: string,
    input: AdminDeleteMediaInput,
  ): Promise<PublicMediaUpload> {
    const change = await this.mediaRepository.deleteAdminVideo(videoId, new Date());

    if (!change) {
      throw new MediaUploadNotFoundError();
    }

    await this.auditLogger?.createAuditLog({
      adminUserId: input.adminUserId,
      action: "VIDEO_DELETED",
      entityType: "Video",
      entityId: videoId,
      beforeData: toPublicMediaUpload(change.before),
      afterData: toPublicMediaUpload(change.after),
      ipAddress: input.ipAddress,
      requestId: input.requestId,
    });

    return toPublicMediaUpload(change.after);
  }
}

export function toPublicMediaUpload(upload: MediaUpload): PublicMediaUpload {
  return {
    id: upload.id,
    title: {
      uz: upload.titleUz,
      ru: upload.titleRu,
      en: upload.titleEn,
    },
    description: {
      uz: upload.descriptionUz,
      ru: upload.descriptionRu,
      en: upload.descriptionEn,
    },
    durationMs: upload.durationMs,
    source: {
      filename: upload.sourceFilename,
      objectKey: upload.sourceObjectKey,
      contentType: upload.sourceContentType,
      sizeBytes: upload.sourceSizeBytes?.toString() ?? null,
      checksumSha256: upload.sourceChecksumSha256,
    },
    status: upload.status,
    autoplayEnabled: upload.autoplayEnabled,
    publishedAt: upload.publishedAt?.toISOString() ?? null,
    expiresAt: upload.expiresAt?.toISOString() ?? null,
    uploadCompletedAt: upload.uploadCompletedAt?.toISOString() ?? null,
    processingQueuedAt: upload.processingQueuedAt?.toISOString() ?? null,
    processingStartedAt: upload.processingStartedAt?.toISOString() ?? null,
    processingCompletedAt: upload.processingCompletedAt?.toISOString() ?? null,
    processingError: upload.processingError,
    createdAt: upload.createdAt.toISOString(),
    updatedAt: upload.updatedAt.toISOString(),
    deletedAt: upload.deletedAt?.toISOString() ?? null,
  };
}

function toPublicThumbnail(thumbnail: MediaThumbnail): PublicMediaThumbnail {
  return {
    id: thumbnail.id,
    type: thumbnail.type,
    width: thumbnail.width,
    height: thumbnail.height,
  };
}

function toPublicSchedule(schedule: VideoSchedule): PublicVideoSchedule {
  return {
    id: schedule.id,
    videoId: schedule.videoId,
    daysOfWeek: schedule.daysOfWeek,
    timeOfDay: schedule.timeOfDay,
    isActive: schedule.isActive,
    createdAt: schedule.createdAt.toISOString(),
    updatedAt: schedule.updatedAt.toISOString(),
  };
}

function toPublicBroadcastEvent(broadcastEvent: BroadcastEvent): PublicBroadcastEvent {
  return {
    id: broadcastEvent.id,
    videoId: broadcastEvent.videoId,
    triggerSource: broadcastEvent.triggerSource,
    triggeredAt: broadcastEvent.triggeredAt.toISOString(),
  };
}

function parseSizeBytes(value: string): bigint {
  if (!/^[1-9][0-9]*$/.test(value)) {
    throw new InvalidMediaFileSizeError();
  }

  return BigInt(value);
}

function createSourceObjectKey(filename: string): string {
  const safeFilename = filename.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 180);

  return `originals/${new Date().toISOString().slice(0, 10)}/${randomUUID()}-${safeFilename}`;
}

function isUploadAlreadyCompleted(status: MediaUpload["status"]): boolean {
  return ["QUEUED", "INSPECTING", "PROCESSING", "VERIFYING", "READY", "PUBLISHED"].includes(status);
}

function assertAdminStatusTransition(
  video: MediaUpload,
  nextStatus: AdminUpdateMediaInput["status"],
): void {
  if (!nextStatus || nextStatus === video.status) {
    return;
  }

  if (nextStatus === "PUBLISHED" && !["READY", "PUBLISHED"].includes(video.status)) {
    throw new InvalidMediaStatusTransitionError();
  }

  if (nextStatus === "READY" && !["READY", "PUBLISHED", "ARCHIVED"].includes(video.status)) {
    throw new InvalidMediaStatusTransitionError();
  }
}

function normalizeNullableText(value: string | null | undefined): string | null | undefined {
  if (value === undefined || value === null) {
    return value;
  }

  const trimmed = value.trim();

  return trimmed ? trimmed : null;
}

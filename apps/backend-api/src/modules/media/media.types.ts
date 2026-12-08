export type MediaStatus =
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

export type MediaUpload = {
  id: string;
  titleUz: string | null;
  titleRu: string | null;
  titleEn: string;
  descriptionUz: string | null;
  descriptionRu: string | null;
  descriptionEn: string | null;
  durationMs: number | null;
  sourceFilename: string | null;
  sourceObjectKey: string | null;
  sourceContentType: string | null;
  sourceSizeBytes: bigint | null;
  sourceChecksumSha256: string | null;
  uploadMultipartId: string | null;
  uploadPartSizeBytes: number | null;
  uploadExpiresAt: Date | null;
  status: MediaStatus;
  autoplayEnabled: boolean;
  publishedAt: Date | null;
  expiresAt: Date | null;
  uploadCompletedAt: Date | null;
  processingQueuedAt: Date | null;
  processingStartedAt: Date | null;
  processingCompletedAt: Date | null;
  processingError: string | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
};

export type PublicMediaUpload = {
  id: string;
  title: {
    uz: string | null;
    ru: string | null;
    en: string;
  };
  description: {
    uz: string | null;
    ru: string | null;
    en: string | null;
  };
  durationMs: number | null;
  source: {
    filename: string | null;
    objectKey: string | null;
    contentType: string | null;
    sizeBytes: string | null;
    checksumSha256: string | null;
  };
  status: MediaStatus;
  autoplayEnabled: boolean;
  publishedAt: string | null;
  expiresAt: string | null;
  uploadCompletedAt: string | null;
  processingQueuedAt: string | null;
  processingStartedAt: string | null;
  processingCompletedAt: string | null;
  processingError: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
};

export type CreateMediaUploadInput = {
  titleUz?: string;
  titleRu?: string;
  titleEn: string;
  descriptionUz?: string;
  descriptionRu?: string;
  descriptionEn?: string;
  sourceFilename: string;
  sourceContentType: string;
  sourceSizeBytes: bigint;
  sourceChecksumSha256: string;
  sourceObjectKey: string;
  uploadMultipartId?: string;
  uploadPartSizeBytes?: number;
  uploadExpiresAt?: Date;
};

export type CompleteMediaUploadInput = {
  uploadId: string;
  sourceSizeBytes: bigint;
  sourceChecksumSha256: string;
  completedAt: Date;
};

export type MediaListFilters = {
  page: number;
  limit: number;
  status?: MediaStatus;
  search?: string;
};

export type MediaListResult = {
  videos: MediaUpload[];
  totalItems: number;
};

export type AdminMediaChangeResult = {
  before: MediaUpload;
  after: MediaUpload;
};

export type AdminUpdateMediaInput = {
  titleUz?: string | null;
  titleRu?: string | null;
  titleEn?: string;
  descriptionUz?: string | null;
  descriptionRu?: string | null;
  descriptionEn?: string | null;
  status?: Extract<MediaStatus, "READY" | "PUBLISHED" | "ARCHIVED">;
  autoplayEnabled?: boolean;
  publishedAt?: Date | null;
  expiresAt?: Date | null;
  adminUserId: string;
  ipAddress?: string;
  requestId?: string;
};

export type AdminDeleteMediaInput = {
  adminUserId: string;
  ipAddress?: string;
  requestId?: string;
};

export type UploadAuthorization = {
  method: "PUT";
  url: string;
  expiresAt: string;
  headers: Record<string, string>;
};

export type MultipartUploadPlan = {
  partSizeBytes: number;
  partCount: number;
};

export type UploadPartAuthorization = {
  partNumber: number;
  method: "PUT";
  url: string;
  expiresAt: string;
};

export type UploadedPart = {
  partNumber: number;
  sizeBytes: string;
};

export type AbortUploadInput = {
  adminUserId: string;
  ipAddress?: string;
  requestId?: string;
};

export type MediaRendition = {
  id: string;
  resolution: string;
  width: number;
  height: number;
  bitrate: number;
  videoCodec: string;
  audioCodec: string;
  playlistObjectKey: string;
  sizeBytes: bigint | null;
  processingStatus: string;
};

export type MediaThumbnail = {
  id: string;
  type: string;
  objectKey: string;
  width: number | null;
  height: number | null;
};

export type PublicMediaThumbnail = {
  id: string;
  type: string;
  width: number | null;
  height: number | null;
};

export type MediaAssetAdminContext = {
  adminUserId: string;
  ipAddress?: string;
  requestId?: string;
};

export type PlayableMedia = {
  id: string;
  titleUz: string | null;
  titleRu: string | null;
  titleEn: string;
  durationMs: number | null;
  status: MediaStatus;
  publishedAt: Date | null;
  expiresAt: Date | null;
  renditions: MediaRendition[];
  thumbnails: MediaThumbnail[];
};

export type PublicPlaybackAuthorization = {
  playback: {
    videoId: string;
    manifestUrl: string;
    thumbnailUrl: string | null;
    expiresAt: string;
    renditions: Array<{
      resolution: string;
      width: number;
      height: number;
      bitrate: number;
      videoCodec: string;
      audioCodec: string;
    }>;
  };
};

export type VideoSchedule = {
  id: string;
  videoId: string;
  daysOfWeek: number[];
  timeOfDay: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type PublicVideoSchedule = {
  id: string;
  videoId: string;
  daysOfWeek: number[];
  timeOfDay: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type CreateVideoScheduleInput = {
  daysOfWeek: number[];
  timeOfDay: string;
  isActive?: boolean;
  createdBy?: string;
};

export type UpdateVideoScheduleInput = {
  daysOfWeek?: number[];
  timeOfDay?: string;
  isActive?: boolean;
};

export type BroadcastTriggerSource = "PUBLISH" | "SCHEDULE" | "MANUAL_REPLAY";

export type BroadcastEvent = {
  id: string;
  videoId: string;
  triggerSource: BroadcastTriggerSource;
  scheduleId: string | null;
  triggeredAt: Date;
  triggeredBy: string | null;
};

export type PublicBroadcastEvent = {
  id: string;
  videoId: string;
  triggerSource: BroadcastTriggerSource;
  triggeredAt: string;
};

export type BroadcastDeliveryStatus = "PLAYED" | "PENDING" | "NOT_REACHED";

export type BroadcastDeliveryDevice = {
  deviceId: string;
  name: string | null;
  platform: string;
  status: BroadcastDeliveryStatus;
  playedAt: Date | null;
};

export type BroadcastDelivery = {
  broadcast: BroadcastEvent | null;
  devices: BroadcastDeliveryDevice[];
};

export type PublicBroadcastDeliveryDevice = {
  deviceId: string;
  name: string | null;
  platform: string;
  status: BroadcastDeliveryStatus;
  playedAt: string | null;
};

export type PublicBroadcastDelivery = {
  broadcast: PublicBroadcastEvent | null;
  devices: PublicBroadcastDeliveryDevice[];
};

export type PublicDeviceCatalogVideo = {
  id: string;
  titleUz: string | null;
  titleRu: string | null;
  titleEn: string;
  durationMs: number | null;
  publishedAt: string | null;
  thumbnailUrl: string | null;
};

export type MediaAsset = {
  body: Uint8Array;
  contentType: string;
};

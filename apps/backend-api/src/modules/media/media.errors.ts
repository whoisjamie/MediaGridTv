import { AppError } from "@mediagrid/backend-core";

export const mediaErrorCodes = {
  uploadNotFound: "MEDIA_UPLOAD_NOT_FOUND",
  uploadNotCompletable: "MEDIA_UPLOAD_NOT_COMPLETABLE",
  unsupportedContentType: "MEDIA_UNSUPPORTED_CONTENT_TYPE",
  invalidFileSize: "MEDIA_INVALID_FILE_SIZE",
  invalidChecksum: "MEDIA_INVALID_CHECKSUM",
  mediaQueueUnavailable: "MEDIA_QUEUE_UNAVAILABLE",
  invalidStatusTransition: "MEDIA_INVALID_STATUS_TRANSITION",
  playbackNotFound: "MEDIA_PLAYBACK_NOT_FOUND",
  playbackTokenInvalid: "MEDIA_PLAYBACK_TOKEN_INVALID",
  assetNotFound: "MEDIA_ASSET_NOT_FOUND",
  invalidAssetPath: "MEDIA_INVALID_ASSET_PATH",
  uploadNotMultipart: "MEDIA_UPLOAD_NOT_MULTIPART",
  invalidUploadPart: "MEDIA_UPLOAD_PART_INVALID",
  uploadPartsIncomplete: "MEDIA_UPLOAD_PARTS_INCOMPLETE",
  uploadNotAbortable: "MEDIA_UPLOAD_NOT_ABORTABLE",
  multipartUnavailable: "MEDIA_MULTIPART_UNAVAILABLE",
  assetStorageUnavailable: "MEDIA_ASSET_STORAGE_UNAVAILABLE",
  thumbnailNotFound: "MEDIA_THUMBNAIL_NOT_FOUND",
  thumbnailNotDeletable: "MEDIA_THUMBNAIL_NOT_DELETABLE",
  processingNotRetryable: "MEDIA_PROCESSING_NOT_RETRYABLE",
  scheduleNotFound: "MEDIA_SCHEDULE_NOT_FOUND",
  scheduleInvalid: "MEDIA_SCHEDULE_INVALID",
  videoNotPublished: "MEDIA_VIDEO_NOT_PUBLISHED",
} as const;

export class MediaUploadNotFoundError extends AppError {
  constructor() {
    super(mediaErrorCodes.uploadNotFound, "Media upload was not found.", 404);
  }
}

export class MediaUploadNotCompletableError extends AppError {
  constructor() {
    super(mediaErrorCodes.uploadNotCompletable, "Media upload cannot be completed.", 409);
  }
}

export class UnsupportedMediaContentTypeError extends AppError {
  constructor(contentType: string) {
    super(mediaErrorCodes.unsupportedContentType, "Media content type is not supported.", 422, {
      contentType,
    });
  }
}

export class InvalidMediaFileSizeError extends AppError {
  constructor() {
    super(mediaErrorCodes.invalidFileSize, "Media file size is invalid.", 422);
  }
}

export class InvalidMediaChecksumError extends AppError {
  constructor() {
    super(
      mediaErrorCodes.invalidChecksum,
      "Media checksum does not match the upload session.",
      409,
    );
  }
}

export class MediaQueueUnavailableError extends AppError {
  constructor() {
    super(mediaErrorCodes.mediaQueueUnavailable, "Media processing queue is unavailable.", 503);
  }
}

export class InvalidMediaStatusTransitionError extends AppError {
  constructor() {
    super(
      mediaErrorCodes.invalidStatusTransition,
      "Media status cannot be changed from its current state.",
      409,
    );
  }
}

export class MediaPlaybackNotFoundError extends AppError {
  constructor() {
    super(mediaErrorCodes.playbackNotFound, "Playable media was not found.", 404);
  }
}

export class InvalidPlaybackTokenError extends AppError {
  constructor() {
    super(
      mediaErrorCodes.playbackTokenInvalid,
      "Playback authorization is invalid or expired.",
      401,
    );
  }
}

export class MediaAssetNotFoundError extends AppError {
  constructor() {
    super(mediaErrorCodes.assetNotFound, "Media asset was not found.", 404);
  }
}

export class InvalidMediaAssetPathError extends AppError {
  constructor() {
    super(mediaErrorCodes.invalidAssetPath, "Media asset path is invalid.", 422);
  }
}

export class MediaUploadNotMultipartError extends AppError {
  constructor() {
    super(
      mediaErrorCodes.uploadNotMultipart,
      "Media upload is not a resumable multipart upload.",
      409,
    );
  }
}

export class InvalidUploadPartError extends AppError {
  constructor(message = "Upload part numbers are invalid for this upload.") {
    super(mediaErrorCodes.invalidUploadPart, message, 422);
  }
}

export class MediaUploadPartsIncompleteError extends AppError {
  constructor(message = "Uploaded parts do not match the declared upload.") {
    super(mediaErrorCodes.uploadPartsIncomplete, message, 409);
  }
}

export class MediaUploadNotAbortableError extends AppError {
  constructor() {
    super(
      mediaErrorCodes.uploadNotAbortable,
      "Media upload can no longer be aborted.",
      409,
    );
  }
}

export class MediaMultipartUnavailableError extends AppError {
  constructor() {
    super(
      mediaErrorCodes.multipartUnavailable,
      "Multipart upload storage is unavailable.",
      503,
    );
  }
}

export class MediaAssetStorageUnavailableError extends AppError {
  constructor() {
    super(
      mediaErrorCodes.assetStorageUnavailable,
      "Media asset storage is unavailable.",
      503,
    );
  }
}

export class MediaThumbnailNotFoundError extends AppError {
  constructor() {
    super(mediaErrorCodes.thumbnailNotFound, "Media thumbnail was not found.", 404);
  }
}

export class MediaThumbnailNotDeletableError extends AppError {
  constructor() {
    super(
      mediaErrorCodes.thumbnailNotDeletable,
      "Generated thumbnails cannot be deleted; upload a custom thumbnail to replace them.",
      409,
    );
  }
}

export class MediaProcessingNotRetryableError extends AppError {
  constructor() {
    super(
      mediaErrorCodes.processingNotRetryable,
      "Only failed videos with a completed upload can be reprocessed.",
      409,
    );
  }
}

export class VideoScheduleNotFoundError extends AppError {
  constructor() {
    super(mediaErrorCodes.scheduleNotFound, "Video schedule was not found.", 404);
  }
}

export class InvalidVideoScheduleError extends AppError {
  constructor(message = "Video schedule is invalid.") {
    super(mediaErrorCodes.scheduleInvalid, message, 422);
  }
}

export class VideoNotPublishedError extends AppError {
  constructor() {
    super(
      mediaErrorCodes.videoNotPublished,
      "Only a published video can be replayed.",
      409,
    );
  }
}

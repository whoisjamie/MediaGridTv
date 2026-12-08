import { Type } from "@sinclair/typebox";

const MediaStatusSchema = Type.Union([
  Type.Literal("UPLOADING"),
  Type.Literal("UPLOADED"),
  Type.Literal("QUEUED"),
  Type.Literal("INSPECTING"),
  Type.Literal("PROCESSING"),
  Type.Literal("VERIFYING"),
  Type.Literal("READY"),
  Type.Literal("PUBLISHED"),
  Type.Literal("EXPIRED"),
  Type.Literal("FAILED"),
  Type.Literal("ARCHIVED"),
  Type.Literal("DELETED"),
]);

const MediaUploadSchema = Type.Object({
  id: Type.String({ format: "uuid" }),
  title: Type.Object({
    uz: Type.Union([Type.String(), Type.Null()]),
    ru: Type.Union([Type.String(), Type.Null()]),
    en: Type.String(),
  }),
  description: Type.Object({
    uz: Type.Union([Type.String(), Type.Null()]),
    ru: Type.Union([Type.String(), Type.Null()]),
    en: Type.Union([Type.String(), Type.Null()]),
  }),
  durationMs: Type.Union([Type.Integer({ minimum: 0 }), Type.Null()]),
  source: Type.Object({
    filename: Type.Union([Type.String(), Type.Null()]),
    objectKey: Type.Union([Type.String(), Type.Null()]),
    contentType: Type.Union([Type.String(), Type.Null()]),
    sizeBytes: Type.Union([Type.String(), Type.Null()]),
    checksumSha256: Type.Union([Type.String(), Type.Null()]),
  }),
  status: MediaStatusSchema,
  autoplayEnabled: Type.Boolean(),
  publishedAt: Type.Union([Type.String({ format: "date-time" }), Type.Null()]),
  expiresAt: Type.Union([Type.String({ format: "date-time" }), Type.Null()]),
  uploadCompletedAt: Type.Union([Type.String({ format: "date-time" }), Type.Null()]),
  processingQueuedAt: Type.Union([Type.String({ format: "date-time" }), Type.Null()]),
  processingStartedAt: Type.Union([Type.String({ format: "date-time" }), Type.Null()]),
  processingCompletedAt: Type.Union([Type.String({ format: "date-time" }), Type.Null()]),
  processingError: Type.Union([Type.String(), Type.Null()]),
  createdAt: Type.String({ format: "date-time" }),
  updatedAt: Type.String({ format: "date-time" }),
  deletedAt: Type.Union([Type.String({ format: "date-time" }), Type.Null()]),
});

export const AdminVideoListQuerySchema = Type.Object({
  page: Type.Optional(Type.Integer({ minimum: 1, default: 1 })),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100, default: 50 })),
  status: Type.Optional(MediaStatusSchema),
  search: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
});

export const AdminVideoParamsSchema = Type.Object({
  id: Type.String({ format: "uuid" }),
});

const AdminVideoWritableStatusSchema = Type.Union([
  Type.Literal("READY"),
  Type.Literal("PUBLISHED"),
  Type.Literal("ARCHIVED"),
]);

export const AdminUpdateVideoBodySchema = Type.Object(
  {
    titleUz: Type.Optional(
      Type.Union([Type.String({ minLength: 1, maxLength: 200 }), Type.Null()]),
    ),
    titleRu: Type.Optional(
      Type.Union([Type.String({ minLength: 1, maxLength: 200 }), Type.Null()]),
    ),
    titleEn: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
    descriptionUz: Type.Optional(Type.Union([Type.String({ maxLength: 2_000 }), Type.Null()])),
    descriptionRu: Type.Optional(Type.Union([Type.String({ maxLength: 2_000 }), Type.Null()])),
    descriptionEn: Type.Optional(Type.Union([Type.String({ maxLength: 2_000 }), Type.Null()])),
    status: Type.Optional(AdminVideoWritableStatusSchema),
    autoplayEnabled: Type.Optional(Type.Boolean()),
    publishedAt: Type.Optional(Type.Union([Type.String({ format: "date-time" }), Type.Null()])),
    expiresAt: Type.Optional(Type.Union([Type.String({ format: "date-time" }), Type.Null()])),
  },
  { minProperties: 1 },
);

export const CreateUploadBodySchema = Type.Object({
  titleUz: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
  titleRu: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
  titleEn: Type.String({ minLength: 1, maxLength: 200 }),
  descriptionUz: Type.Optional(Type.String({ maxLength: 2_000 })),
  descriptionRu: Type.Optional(Type.String({ maxLength: 2_000 })),
  descriptionEn: Type.Optional(Type.String({ maxLength: 2_000 })),
  sourceFilename: Type.String({ minLength: 1, maxLength: 240 }),
  sourceContentType: Type.String({ minLength: 1, maxLength: 120 }),
  sourceSizeBytes: Type.String({ pattern: "^[1-9][0-9]*$" }),
  sourceChecksumSha256: Type.String({ pattern: "^[a-fA-F0-9]{64}$" }),
});

export const CompleteUploadBodySchema = Type.Object({
  sourceSizeBytes: Type.String({ pattern: "^[1-9][0-9]*$" }),
  sourceChecksumSha256: Type.String({ pattern: "^[a-fA-F0-9]{64}$" }),
});

export const UploadParamsSchema = Type.Object({
  id: Type.String({ format: "uuid" }),
});

export const CreateUploadResponseSchema = Type.Object({
  data: Type.Object({
    upload: MediaUploadSchema,
    authorization: Type.Optional(
      Type.Object({
        method: Type.Literal("PUT"),
        url: Type.String(),
        expiresAt: Type.String({ format: "date-time" }),
        headers: Type.Record(Type.String(), Type.String()),
      }),
    ),
    multipart: Type.Optional(
      Type.Object({
        partSizeBytes: Type.Integer({ minimum: 1 }),
        partCount: Type.Integer({ minimum: 1 }),
      }),
    ),
  }),
});

export const RequestUploadPartsBodySchema = Type.Object({
  partNumbers: Type.Array(Type.Integer({ minimum: 1, maximum: 10_000 }), {
    minItems: 1,
    maxItems: 20,
  }),
});

export const UploadPartAuthorizationsResponseSchema = Type.Object({
  data: Type.Object({
    parts: Type.Array(
      Type.Object({
        partNumber: Type.Integer({ minimum: 1 }),
        method: Type.Literal("PUT"),
        url: Type.String(),
        expiresAt: Type.String({ format: "date-time" }),
      }),
    ),
  }),
});

export const UploadedPartsResponseSchema = Type.Object({
  data: Type.Object({
    partSizeBytes: Type.Integer({ minimum: 1 }),
    partCount: Type.Integer({ minimum: 1 }),
    parts: Type.Array(
      Type.Object({
        partNumber: Type.Integer({ minimum: 1 }),
        sizeBytes: Type.String({ pattern: "^[0-9]+$" }),
      }),
    ),
  }),
});

export const UploadStatusResponseSchema = Type.Object({
  data: Type.Object({
    upload: MediaUploadSchema,
  }),
});

export const AdminVideoResponseSchema = Type.Object({
  data: Type.Object({
    video: MediaUploadSchema,
  }),
});

export const AdminVideoListResponseSchema = Type.Object({
  data: Type.Object({
    videos: Type.Array(MediaUploadSchema),
  }),
  pagination: Type.Object({
    page: Type.Integer({ minimum: 1 }),
    limit: Type.Integer({ minimum: 1 }),
    totalItems: Type.Integer({ minimum: 0 }),
    totalPages: Type.Integer({ minimum: 0 }),
  }),
});

const AdminThumbnailSchema = Type.Object({
  id: Type.String({ format: "uuid" }),
  type: Type.String(),
  width: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()]),
  height: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()]),
});

export const AdminThumbnailsResponseSchema = Type.Object({
  data: Type.Object({
    thumbnails: Type.Array(AdminThumbnailSchema),
  }),
});

export const AdminThumbnailResponseSchema = Type.Object({
  data: Type.Object({
    thumbnail: AdminThumbnailSchema,
  }),
});

export const AdminThumbnailParamsSchema = Type.Object({
  id: Type.String({ format: "uuid" }),
  thumbnailId: Type.String({ format: "uuid" }),
});

const AdminVideoScheduleSchema = Type.Object({
  id: Type.String({ format: "uuid" }),
  videoId: Type.String({ format: "uuid" }),
  daysOfWeek: Type.Array(Type.Integer({ minimum: 0, maximum: 6 })),
  timeOfDay: Type.String({ pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" }),
  isActive: Type.Boolean(),
  createdAt: Type.String({ format: "date-time" }),
  updatedAt: Type.String({ format: "date-time" }),
});

export const AdminVideoSchedulesResponseSchema = Type.Object({
  data: Type.Object({
    schedules: Type.Array(AdminVideoScheduleSchema),
  }),
});

export const AdminVideoScheduleResponseSchema = Type.Object({
  data: Type.Object({
    schedule: AdminVideoScheduleSchema,
  }),
});

export const AdminVideoScheduleParamsSchema = Type.Object({
  id: Type.String({ format: "uuid" }),
  scheduleId: Type.String({ format: "uuid" }),
});

export const CreateVideoScheduleBodySchema = Type.Object({
  daysOfWeek: Type.Array(Type.Integer({ minimum: 0, maximum: 6 }), { minItems: 1, maxItems: 7 }),
  timeOfDay: Type.String({ pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" }),
  isActive: Type.Optional(Type.Boolean()),
});

export const UpdateVideoScheduleBodySchema = Type.Object(
  {
    daysOfWeek: Type.Optional(
      Type.Array(Type.Integer({ minimum: 0, maximum: 6 }), { minItems: 1, maxItems: 7 }),
    ),
    timeOfDay: Type.Optional(Type.String({ pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" })),
    isActive: Type.Optional(Type.Boolean()),
  },
  { minProperties: 1 },
);

const BroadcastEventSchema = Type.Object({
  id: Type.String({ format: "uuid" }),
  videoId: Type.String({ format: "uuid" }),
  triggerSource: Type.Union([
    Type.Literal("PUBLISH"),
    Type.Literal("SCHEDULE"),
    Type.Literal("MANUAL_REPLAY"),
  ]),
  triggeredAt: Type.String({ format: "date-time" }),
});

export const ReplayVideoResponseSchema = Type.Object({
  data: Type.Object({
    broadcast: BroadcastEventSchema,
  }),
});

export const LatestBroadcastResponseSchema = Type.Object({
  data: Type.Object({
    broadcast: Type.Union([BroadcastEventSchema, Type.Null()]),
  }),
});

export const BroadcastDeliveryResponseSchema = Type.Object({
  data: Type.Object({
    broadcast: Type.Union([BroadcastEventSchema, Type.Null()]),
    devices: Type.Array(
      Type.Object({
        deviceId: Type.String({ format: "uuid" }),
        name: Type.Union([Type.String(), Type.Null()]),
        platform: Type.String(),
        status: Type.Union([
          Type.Literal("PLAYED"),
          Type.Literal("PENDING"),
          Type.Literal("NOT_REACHED"),
        ]),
        playedAt: Type.Union([Type.String({ format: "date-time" }), Type.Null()]),
      }),
    ),
  }),
});

export const PlaybackVideoParamsSchema = Type.Object({
  id: Type.String({ format: "uuid" }),
});

export const DeviceVideoListResponseSchema = Type.Object({
  data: Type.Object({
    videos: Type.Array(
      Type.Object({
        id: Type.String({ format: "uuid" }),
        titleUz: Type.Union([Type.String(), Type.Null()]),
        titleRu: Type.Union([Type.String(), Type.Null()]),
        titleEn: Type.String(),
        durationMs: Type.Union([Type.Number(), Type.Null()]),
        publishedAt: Type.Union([Type.String({ format: "date-time" }), Type.Null()]),
        thumbnailUrl: Type.Union([Type.String(), Type.Null()]),
      }),
    ),
  }),
});

export const PlaybackMediaParamsSchema = Type.Object({
  id: Type.String({ format: "uuid" }),
});

export const PlaybackRenditionParamsSchema = Type.Object({
  id: Type.String({ format: "uuid" }),
  resolution: Type.String({ pattern: "^[0-9]{3,4}p$" }),
});

export const PlaybackSegmentParamsSchema = Type.Object({
  id: Type.String({ format: "uuid" }),
  resolution: Type.String({ pattern: "^[0-9]{3,4}p$" }),
  segment: Type.String({ pattern: "^[A-Za-z0-9._-]+\\.ts$" }),
});

export const PlaybackTokenQuerySchema = Type.Object({
  token: Type.String({ minLength: 1 }),
});

export const PlaybackAuthorizationResponseSchema = Type.Object({
  data: Type.Object({
    playback: Type.Object({
      videoId: Type.String({ format: "uuid" }),
      manifestUrl: Type.String(),
      thumbnailUrl: Type.Union([Type.String(), Type.Null()]),
      expiresAt: Type.String({ format: "date-time" }),
      renditions: Type.Array(
        Type.Object({
          resolution: Type.String(),
          width: Type.Number(),
          height: Type.Number(),
          bitrate: Type.Number(),
          videoCodec: Type.String(),
          audioCodec: Type.String(),
        }),
      ),
    }),
  }),
});

export const HlsPlaylistResponseSchema = Type.String({
  contentMediaType: "application/vnd.apple.mpegurl",
});

export const HlsSegmentResponseSchema = Type.String({
  contentEncoding: "binary",
  contentMediaType: "video/mp2t",
});

export const ThumbnailResponseSchema = Type.String({
  contentEncoding: "binary",
  contentMediaType: "image/jpeg",
});

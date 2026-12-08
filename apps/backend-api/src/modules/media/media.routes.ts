import { AppError } from "@mediagrid/backend-core";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { readApiEnv } from "../../core/config/env";
import { MissingAccessTokenError } from "../auth/auth.errors";
import { PrismaAuthRepository, type AuthRepository } from "../auth/auth.repository";
import { AuthService } from "../auth/auth.service";
import { CommandsService } from "../commands/commands.service";
import {
  BullMqCommandDispatchQueue,
  redisConnectionFromUrl as commandRedisConnectionFromUrl,
  type CommandDispatchQueue,
} from "../commands/commands.queue";
import { PrismaCommandsRepository, type CommandsRepository } from "../commands/commands.repository";
import { MissingDeviceAccessTokenError } from "../devices/devices.errors";
import { PrismaDevicesRepository, type DevicesRepository } from "../devices/devices.repository";
import { DevicesService } from "../devices/devices.service";
import {
  BullMqMediaProcessingQueue,
  redisConnectionFromUrl,
  type MediaProcessingQueue,
} from "./media.queue";
import { MediaPlaybackService } from "./media.playback.service";
import { PrismaMediaRepository, type MediaRepository } from "./media.repository";
import { maxThumbnailSizeBytes, thumbnailFileExtensions } from "./media.policy";
import {
  AdminThumbnailParamsSchema,
  AdminThumbnailResponseSchema,
  AdminThumbnailsResponseSchema,
  AdminUpdateVideoBodySchema,
  AdminVideoListQuerySchema,
  AdminVideoListResponseSchema,
  AdminVideoParamsSchema,
  AdminVideoResponseSchema,
  AdminVideoScheduleParamsSchema,
  AdminVideoScheduleResponseSchema,
  AdminVideoSchedulesResponseSchema,
  CompleteUploadBodySchema,
  BroadcastDeliveryResponseSchema,
  CreateUploadBodySchema,
  CreateUploadResponseSchema,
  CreateVideoScheduleBodySchema,
  DeviceVideoListResponseSchema,
  HlsPlaylistResponseSchema,
  HlsSegmentResponseSchema,
  LatestBroadcastResponseSchema,
  RequestUploadPartsBodySchema,
  UploadPartAuthorizationsResponseSchema,
  UploadedPartsResponseSchema,
  PlaybackAuthorizationResponseSchema,
  PlaybackMediaParamsSchema,
  PlaybackRenditionParamsSchema,
  PlaybackSegmentParamsSchema,
  PlaybackTokenQuerySchema,
  PlaybackVideoParamsSchema,
  ReplayVideoResponseSchema,
  ThumbnailResponseSchema,
  UpdateVideoScheduleBodySchema,
  UploadParamsSchema,
  UploadStatusResponseSchema,
} from "./media.schemas";
import { MediaService } from "./media.service";
import {
  S3MediaAssetReader,
  S3MultipartUploadStorage,
  S3PresignedUploadAuthorizer,
  type MediaAssetReader,
  type MediaAssetStorage,
  type MultipartUploadStorage,
  type UploadAuthorizer,
} from "./media.storage";

type MediaRoutesOptions = {
  authRepository?: AuthRepository;
  devicesRepository?: DevicesRepository;
  mediaRepository?: MediaRepository;
  mediaProcessingQueue?: MediaProcessingQueue;
  uploadAuthorizer?: UploadAuthorizer;
  multipartUploadStorage?: MultipartUploadStorage;
  mediaAssetReader?: MediaAssetReader;
  mediaAssetStorage?: MediaAssetStorage;
  commandsRepository?: CommandsRepository;
  commandDispatchQueue?: CommandDispatchQueue;
};

type RequestUploadPartsBody = {
  partNumbers: number[];
};

type CreateUploadBody = {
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
};

type CompleteUploadBody = {
  sourceSizeBytes: string;
  sourceChecksumSha256: string;
};

type UploadParams = {
  id: string;
};

type PlaybackVideoParams = {
  id: string;
};

type PlaybackMediaParams = {
  id: string;
};

type PlaybackRenditionParams = {
  id: string;
  resolution: string;
};

type PlaybackSegmentParams = {
  id: string;
  resolution: string;
  segment: string;
};

type PlaybackTokenQuery = {
  token: string;
};

type AdminVideoListQuery = {
  page?: number;
  limit?: number;
  status?:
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
  search?: string;
};

type AdminVideoParams = {
  id: string;
};

type AdminThumbnailParams = {
  id: string;
  thumbnailId: string;
};

type AdminVideoScheduleParams = {
  id: string;
  scheduleId: string;
};

type CreateVideoScheduleBody = {
  daysOfWeek: number[];
  timeOfDay: string;
  isActive?: boolean;
};

type UpdateVideoScheduleBody = {
  daysOfWeek?: number[];
  timeOfDay?: string;
  isActive?: boolean;
};

type AdminUpdateVideoBody = {
  titleUz?: string | null;
  titleRu?: string | null;
  titleEn?: string;
  descriptionUz?: string | null;
  descriptionRu?: string | null;
  descriptionEn?: string | null;
  status?: "READY" | "PUBLISHED" | "ARCHIVED";
  autoplayEnabled?: boolean;
  publishedAt?: string | null;
  expiresAt?: string | null;
};

export async function registerMediaRoutes(
  app: FastifyInstance,
  options: MediaRoutesOptions = {},
): Promise<void> {
  const env = readApiEnv();
  const storageConfig = {
    endpoint: env.s3Endpoint,
    publicEndpoint: env.s3PublicEndpoint,
    region: env.s3Region,
    accessKeyId: env.s3AccessKeyId,
    secretAccessKey: env.s3SecretAccessKey,
    bucketOriginals: env.s3BucketOriginals,
    bucketHls: env.s3BucketHls,
  };
  const authRepository = options.authRepository ?? createAuthRepository(app);
  const authService = new AuthService(authRepository, {
    accessSecret: env.jwtAccessSecret,
    issuer: env.jwtIssuer,
    audience: env.jwtAudience,
    accessTokenTtlSeconds: env.accessTokenTtlSeconds,
    refreshTokenTtlSeconds: env.refreshTokenTtlSeconds,
  });
  const mediaRepository = options.mediaRepository ?? createMediaRepository(app);
  const mediaAssetStorage = options.mediaAssetStorage ?? new S3MediaAssetReader(storageConfig);
  const commandsRepository = options.commandsRepository ?? (app.prisma ? createCommandsRepository(app) : undefined);
  const commandsService = commandsRepository
    ? new CommandsService(
        commandsRepository,
        options.commandDispatchQueue ?? createCommandDispatchQueue(app, env.redisUrl),
      )
    : undefined;
  const mediaService = new MediaService(
    mediaRepository,
    options.uploadAuthorizer ?? new S3PresignedUploadAuthorizer(storageConfig),
    options.mediaProcessingQueue ?? createMediaProcessingQueue(app, env.redisUrl),
    authRepository,
    options.multipartUploadStorage ?? new S3MultipartUploadStorage(storageConfig),
    mediaAssetStorage,
    {
      multipartThresholdBytes: BigInt(env.uploadMultipartThresholdBytes),
      multipartPartSizeBytes: env.uploadMultipartPartSizeBytes,
      uploadSessionTtlSeconds: env.uploadSessionTtlSeconds,
    },
    commandsService,
  );
  const playbackService = new MediaPlaybackService(
    mediaRepository,
    options.mediaAssetReader ?? mediaAssetStorage,
    {
      secret: env.playbackTokenSecret,
      issuer: env.jwtIssuer,
      audience: "mediagrid-playback",
      ttlSeconds: env.playbackTokenTtlSeconds,
    },
  );

  // Custom thumbnails arrive as raw image bytes; parse them into a Buffer.
  for (const imageContentType of Object.keys(thumbnailFileExtensions)) {
    if (!app.hasContentTypeParser(imageContentType)) {
      app.addContentTypeParser(
        imageContentType,
        { parseAs: "buffer", bodyLimit: maxThumbnailSizeBytes },
        (_request, body, done) => {
          done(null, body);
        },
      );
    }
  }

  app.post<{ Body: CreateUploadBody }>(
    "/api/v1/admin/uploads",
    {
      schema: {
        body: CreateUploadBodySchema,
        response: {
          200: CreateUploadResponseSchema,
        },
      },
    },
    async (request) => {
      await authService.getAuthorizedAdmin(getBearerToken(request), "MEDIA_UPLOAD");

      return {
        data: await mediaService.createUpload(request.body),
      };
    },
  );

  app.post<{ Params: UploadParams; Body: RequestUploadPartsBody }>(
    "/api/v1/admin/uploads/:id/parts",
    {
      schema: {
        params: UploadParamsSchema,
        body: RequestUploadPartsBodySchema,
        response: {
          200: UploadPartAuthorizationsResponseSchema,
        },
      },
    },
    async (request) => {
      await authService.getAuthorizedAdmin(getBearerToken(request), "MEDIA_UPLOAD");

      return {
        data: await mediaService.createUploadPartAuthorizations(
          request.params.id,
          request.body.partNumbers,
        ),
      };
    },
  );

  app.get<{ Params: UploadParams }>(
    "/api/v1/admin/uploads/:id/parts",
    {
      schema: {
        params: UploadParamsSchema,
        response: {
          200: UploadedPartsResponseSchema,
        },
      },
    },
    async (request) => {
      await authService.getAuthorizedAdmin(getBearerToken(request), "MEDIA_UPLOAD");

      return {
        data: await mediaService.listUploadedParts(request.params.id),
      };
    },
  );

  app.post<{ Params: UploadParams }>(
    "/api/v1/admin/uploads/:id/abort",
    {
      schema: {
        params: UploadParamsSchema,
        response: {
          200: UploadStatusResponseSchema,
        },
      },
    },
    async (request) => {
      const admin = await authService.getAuthorizedAdmin(getBearerToken(request), "MEDIA_UPLOAD");

      return {
        data: {
          upload: await mediaService.abortUpload(request.params.id, {
            adminUserId: admin.id,
            ipAddress: request.ip,
            requestId: request.id,
          }),
        },
      };
    },
  );

  app.get<{ Querystring: AdminVideoListQuery }>(
    "/api/v1/admin/videos",
    {
      schema: {
        querystring: AdminVideoListQuerySchema,
        response: {
          200: AdminVideoListResponseSchema,
        },
      },
    },
    async (request) => {
      await authService.getAuthorizedAdmin(getBearerToken(request), "MEDIA_READ");
      const result = await mediaService.listAdminVideos(request.query);

      return {
        data: {
          videos: result.videos,
        },
        pagination: result.pagination,
      };
    },
  );

  app.get<{ Params: AdminVideoParams }>(
    "/api/v1/admin/videos/:id",
    {
      schema: {
        params: AdminVideoParamsSchema,
        response: {
          200: AdminVideoResponseSchema,
        },
      },
    },
    async (request) => {
      await authService.getAuthorizedAdmin(getBearerToken(request), "MEDIA_READ");

      return {
        data: {
          video: await mediaService.getAdminVideo(request.params.id),
        },
      };
    },
  );

  app.patch<{ Params: AdminVideoParams; Body: AdminUpdateVideoBody }>(
    "/api/v1/admin/videos/:id",
    {
      schema: {
        params: AdminVideoParamsSchema,
        body: AdminUpdateVideoBodySchema,
        response: {
          200: AdminVideoResponseSchema,
        },
      },
    },
    async (request) => {
      const admin = await authService.getAuthorizedAdmin(getBearerToken(request), "MEDIA_UPDATE");

      return {
        data: {
          video: await mediaService.updateAdminVideo(request.params.id, {
            ...request.body,
            publishedAt:
              request.body.publishedAt === undefined
                ? undefined
                : request.body.publishedAt
                  ? new Date(request.body.publishedAt)
                  : null,
            expiresAt:
              request.body.expiresAt === undefined
                ? undefined
                : request.body.expiresAt
                  ? new Date(request.body.expiresAt)
                  : null,
            adminUserId: admin.id,
            ipAddress: request.ip,
            requestId: String(request.id),
          }),
        },
      };
    },
  );

  app.delete<{ Params: AdminVideoParams }>(
    "/api/v1/admin/videos/:id",
    {
      schema: {
        params: AdminVideoParamsSchema,
        response: {
          200: AdminVideoResponseSchema,
        },
      },
    },
    async (request) => {
      const admin = await authService.getAuthorizedAdmin(getBearerToken(request), "MEDIA_DELETE");

      return {
        data: {
          video: await mediaService.deleteAdminVideo(request.params.id, {
            adminUserId: admin.id,
            ipAddress: request.ip,
            requestId: String(request.id),
          }),
        },
      };
    },
  );

  app.post<{ Params: AdminVideoParams }>(
    "/api/v1/admin/videos/:id/retry-processing",
    {
      schema: {
        params: AdminVideoParamsSchema,
        response: {
          200: AdminVideoResponseSchema,
        },
      },
    },
    async (request) => {
      const admin = await authService.getAuthorizedAdmin(getBearerToken(request), "MEDIA_UPDATE");

      return {
        data: {
          video: await mediaService.retryProcessing(request.params.id, {
            adminUserId: admin.id,
            ipAddress: request.ip,
            requestId: String(request.id),
          }),
        },
      };
    },
  );

  app.get<{ Params: AdminVideoParams }>(
    "/api/v1/admin/videos/:id/thumbnails",
    {
      schema: {
        params: AdminVideoParamsSchema,
        response: {
          200: AdminThumbnailsResponseSchema,
        },
      },
    },
    async (request) => {
      await authService.getAuthorizedAdmin(getBearerToken(request), "MEDIA_READ");

      return {
        data: await mediaService.listThumbnails(request.params.id),
      };
    },
  );

  app.post<{ Params: AdminVideoParams; Body: Buffer }>(
    "/api/v1/admin/videos/:id/thumbnail",
    {
      bodyLimit: maxThumbnailSizeBytes,
      schema: {
        params: AdminVideoParamsSchema,
        response: {
          200: AdminThumbnailResponseSchema,
        },
      },
    },
    async (request) => {
      const admin = await authService.getAuthorizedAdmin(getBearerToken(request), "MEDIA_UPDATE");
      const contentType = (request.headers["content-type"] ?? "").split(";")[0].trim();

      return {
        data: {
          thumbnail: await mediaService.uploadThumbnail(
            request.params.id,
            {
              body: request.body,
              contentType,
            },
            {
              adminUserId: admin.id,
              ipAddress: request.ip,
              requestId: String(request.id),
            },
          ),
        },
      };
    },
  );

  app.get<{ Params: AdminThumbnailParams }>(
    "/api/v1/admin/videos/:id/thumbnails/:thumbnailId/image",
    {
      schema: {
        params: AdminThumbnailParamsSchema,
        response: {
          200: ThumbnailResponseSchema,
        },
      },
    },
    async (request, reply) => {
      await authService.getAuthorizedAdmin(getBearerToken(request), "MEDIA_READ");
      const asset = await mediaService.readThumbnailImage(
        request.params.id,
        request.params.thumbnailId,
      );

      return reply.type(asset.contentType).send(Buffer.from(asset.body));
    },
  );

  app.delete<{ Params: AdminThumbnailParams }>(
    "/api/v1/admin/videos/:id/thumbnails/:thumbnailId",
    {
      schema: {
        params: AdminThumbnailParamsSchema,
        response: {
          200: AdminThumbnailsResponseSchema,
        },
      },
    },
    async (request) => {
      const admin = await authService.getAuthorizedAdmin(getBearerToken(request), "MEDIA_UPDATE");
      await mediaService.deleteThumbnail(request.params.id, request.params.thumbnailId, {
        adminUserId: admin.id,
        ipAddress: request.ip,
        requestId: String(request.id),
      });

      return {
        data: await mediaService.listThumbnails(request.params.id),
      };
    },
  );

  app.get<{ Params: AdminVideoParams }>(
    "/api/v1/admin/videos/:id/schedules",
    {
      schema: {
        params: AdminVideoParamsSchema,
        response: {
          200: AdminVideoSchedulesResponseSchema,
        },
      },
    },
    async (request) => {
      await authService.getAuthorizedAdmin(getBearerToken(request), "MEDIA_READ");

      return {
        data: await mediaService.listSchedules(request.params.id),
      };
    },
  );

  app.post<{ Params: AdminVideoParams; Body: CreateVideoScheduleBody }>(
    "/api/v1/admin/videos/:id/schedules",
    {
      schema: {
        params: AdminVideoParamsSchema,
        body: CreateVideoScheduleBodySchema,
        response: {
          200: AdminVideoScheduleResponseSchema,
        },
      },
    },
    async (request) => {
      const admin = await authService.getAuthorizedAdmin(getBearerToken(request), "MEDIA_UPDATE");

      return {
        data: {
          schedule: await mediaService.createSchedule(request.params.id, request.body, {
            adminUserId: admin.id,
            ipAddress: request.ip,
            requestId: String(request.id),
          }),
        },
      };
    },
  );

  app.patch<{ Params: AdminVideoScheduleParams; Body: UpdateVideoScheduleBody }>(
    "/api/v1/admin/videos/:id/schedules/:scheduleId",
    {
      schema: {
        params: AdminVideoScheduleParamsSchema,
        body: UpdateVideoScheduleBodySchema,
        response: {
          200: AdminVideoScheduleResponseSchema,
        },
      },
    },
    async (request) => {
      const admin = await authService.getAuthorizedAdmin(getBearerToken(request), "MEDIA_UPDATE");

      return {
        data: {
          schedule: await mediaService.updateSchedule(
            request.params.id,
            request.params.scheduleId,
            request.body,
            {
              adminUserId: admin.id,
              ipAddress: request.ip,
              requestId: String(request.id),
            },
          ),
        },
      };
    },
  );

  app.delete<{ Params: AdminVideoScheduleParams }>(
    "/api/v1/admin/videos/:id/schedules/:scheduleId",
    {
      schema: {
        params: AdminVideoScheduleParamsSchema,
        response: {
          200: AdminVideoSchedulesResponseSchema,
        },
      },
    },
    async (request) => {
      const admin = await authService.getAuthorizedAdmin(getBearerToken(request), "MEDIA_UPDATE");
      await mediaService.deleteSchedule(request.params.id, request.params.scheduleId, {
        adminUserId: admin.id,
        ipAddress: request.ip,
        requestId: String(request.id),
      });

      return {
        data: await mediaService.listSchedules(request.params.id),
      };
    },
  );

  app.post<{ Params: AdminVideoParams }>(
    "/api/v1/admin/videos/:id/replay",
    {
      schema: {
        params: AdminVideoParamsSchema,
        response: {
          200: ReplayVideoResponseSchema,
        },
      },
    },
    async (request) => {
      const admin = await authService.getAuthorizedAdmin(getBearerToken(request), "MEDIA_UPDATE");

      return {
        data: {
          broadcast: await mediaService.replayVideo(request.params.id, {
            adminUserId: admin.id,
            ipAddress: request.ip,
            requestId: String(request.id),
          }),
        },
      };
    },
  );

  app.get<{ Params: AdminVideoParams }>(
    "/api/v1/admin/videos/:id/broadcast-delivery",
    {
      schema: {
        params: AdminVideoParamsSchema,
        response: {
          200: BroadcastDeliveryResponseSchema,
        },
      },
    },
    async (request) => {
      await authService.getAuthorizedAdmin(getBearerToken(request), "MEDIA_READ");

      return {
        data: await mediaService.getBroadcastDelivery(request.params.id),
      };
    },
  );

  app.get(
    "/api/v1/device/broadcasts/latest",
    {
      schema: {
        response: {
          200: LatestBroadcastResponseSchema,
        },
      },
    },
    async (request) => {
      const devicesService = createDevicesService(app, options, env);
      await devicesService.getAuthenticatedDevice(getDeviceBearerToken(request));

      return {
        data: await mediaService.getLatestBroadcast(),
      };
    },
  );

  app.post<{ Params: UploadParams; Body: CompleteUploadBody }>(
    "/api/v1/admin/uploads/:id/complete",
    {
      schema: {
        params: UploadParamsSchema,
        body: CompleteUploadBodySchema,
        response: {
          200: UploadStatusResponseSchema,
        },
      },
    },
    async (request) => {
      await authService.getAuthorizedAdmin(getBearerToken(request), "MEDIA_UPLOAD");

      return {
        data: {
          upload: await mediaService.completeUpload({
            uploadId: request.params.id,
            sourceSizeBytes: request.body.sourceSizeBytes,
            sourceChecksumSha256: request.body.sourceChecksumSha256,
          }),
        },
      };
    },
  );

  app.get<{ Params: UploadParams }>(
    "/api/v1/admin/uploads/:id/status",
    {
      schema: {
        params: UploadParamsSchema,
        response: {
          200: UploadStatusResponseSchema,
        },
      },
    },
    async (request) => {
      await authService.getAuthorizedAdmin(getBearerToken(request), "MEDIA_READ");

      return {
        data: {
          upload: await mediaService.getUploadStatus(request.params.id),
        },
      };
    },
  );

  app.get(
    "/api/v1/device/videos",
    {
      schema: {
        response: {
          200: DeviceVideoListResponseSchema,
        },
      },
    },
    async (request) => {
      const devicesService = createDevicesService(app, options, env);
      const device = await devicesService.getAuthenticatedDevice(getDeviceBearerToken(request));

      return {
        data: {
          videos: await playbackService.listDeviceCatalog(device.id),
        },
      };
    },
  );

  app.post<{ Params: PlaybackVideoParams }>(
    "/api/v1/device/videos/:id/playback-token",
    {
      schema: {
        params: PlaybackVideoParamsSchema,
        response: {
          200: PlaybackAuthorizationResponseSchema,
        },
      },
    },
    async (request) => {
      const devicesService = createDevicesService(app, options, env);
      const device = await devicesService.getAuthenticatedDevice(getDeviceBearerToken(request));

      return {
        data: await playbackService.createPlaybackAuthorization({
          deviceId: device.id,
          videoId: request.params.id,
        }),
      };
    },
  );

  app.get<{ Params: PlaybackMediaParams; Querystring: PlaybackTokenQuery }>(
    "/api/v1/device/media/:id/master.m3u8",
    {
      schema: {
        params: PlaybackMediaParamsSchema,
        querystring: PlaybackTokenQuerySchema,
        response: {
          200: HlsPlaylistResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const asset = await playbackService.readMasterPlaylist({
        videoId: request.params.id,
        token: request.query.token,
      });

      return reply.type(asset.contentType).send(new TextDecoder().decode(asset.body));
    },
  );

  app.get<{ Params: PlaybackRenditionParams; Querystring: PlaybackTokenQuery }>(
    "/api/v1/device/media/:id/:resolution/index.m3u8",
    {
      schema: {
        params: PlaybackRenditionParamsSchema,
        querystring: PlaybackTokenQuerySchema,
        response: {
          200: HlsPlaylistResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const asset = await playbackService.readRenditionPlaylist({
        videoId: request.params.id,
        resolution: request.params.resolution,
        token: request.query.token,
      });

      return reply.type(asset.contentType).send(new TextDecoder().decode(asset.body));
    },
  );

  app.get<{ Params: PlaybackSegmentParams; Querystring: PlaybackTokenQuery }>(
    "/api/v1/device/media/:id/:resolution/:segment",
    {
      schema: {
        params: PlaybackSegmentParamsSchema,
        querystring: PlaybackTokenQuerySchema,
        response: {
          200: HlsSegmentResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const asset = await playbackService.readSegment({
        videoId: request.params.id,
        resolution: request.params.resolution,
        segment: request.params.segment,
        token: request.query.token,
      });

      return reply.type(asset.contentType).send(Buffer.from(asset.body));
    },
  );

  app.get<{ Params: PlaybackMediaParams; Querystring: PlaybackTokenQuery }>(
    "/api/v1/device/media/:id/thumbnail",
    {
      schema: {
        params: PlaybackMediaParamsSchema,
        querystring: PlaybackTokenQuerySchema,
        response: {
          200: ThumbnailResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const asset = await playbackService.readThumbnail({
        videoId: request.params.id,
        token: request.query.token,
      });

      return reply.type(asset.contentType).send(Buffer.from(asset.body));
    },
  );

}

function createMediaProcessingQueue(
  app: FastifyInstance,
  redisUrl: string,
): MediaProcessingQueue | undefined {
  if (!app.redis) {
    return undefined;
  }

  const queue = new BullMqMediaProcessingQueue(redisConnectionFromUrl(redisUrl));
  app.addHook("onClose", async () => {
    await queue.close();
  });

  return queue;
}

function createCommandDispatchQueue(
  app: FastifyInstance,
  redisUrl: string,
): CommandDispatchQueue | undefined {
  if (!app.redis) {
    return undefined;
  }

  const queue = new BullMqCommandDispatchQueue(commandRedisConnectionFromUrl(redisUrl));
  app.addHook("onClose", async () => {
    await queue.close();
  });

  return queue;
}

function createCommandsRepository(app: FastifyInstance): CommandsRepository {
  if (!app.prisma) {
    throw new AppError("PRISMA_UNAVAILABLE", "Prisma is not registered.", 500);
  }

  return new PrismaCommandsRepository(app.prisma);
}

function getBearerToken(request: FastifyRequest): string {
  const authorizationHeader = request.headers.authorization;

  if (!authorizationHeader) {
    throw new MissingAccessTokenError();
  }

  const [scheme, token, extra] = authorizationHeader.split(" ");

  if (scheme !== "Bearer" || !token || extra) {
    throw new MissingAccessTokenError();
  }

  return token;
}

function getDeviceBearerToken(request: FastifyRequest): string {
  try {
    return getBearerToken(request);
  } catch {
    throw new MissingDeviceAccessTokenError();
  }
}

function createAuthRepository(app: FastifyInstance): AuthRepository {
  if (!app.prisma) {
    throw new AppError("PRISMA_UNAVAILABLE", "Prisma is not registered.", 500);
  }

  return new PrismaAuthRepository(app.prisma);
}

function createMediaRepository(app: FastifyInstance): MediaRepository {
  if (!app.prisma) {
    throw new AppError("PRISMA_UNAVAILABLE", "Prisma is not registered.", 500);
  }

  return new PrismaMediaRepository(app.prisma);
}

function createDevicesRepository(app: FastifyInstance): DevicesRepository {
  if (!app.prisma) {
    throw new AppError("PRISMA_UNAVAILABLE", "Prisma is not registered.", 500);
  }

  return new PrismaDevicesRepository(app.prisma);
}

function createDevicesService(
  app: FastifyInstance,
  options: MediaRoutesOptions,
  env: ReturnType<typeof readApiEnv>,
): DevicesService {
  return new DevicesService(options.devicesRepository ?? createDevicesRepository(app), {
    bootstrapSecret: env.deviceBootstrapSecret,
    accessSecret: env.deviceAccessSecret,
    issuer: env.jwtIssuer,
    audience: "mediagrid-device",
    accessTokenTtlSeconds: env.deviceTokenTtlSeconds,
    refreshTokenTtlSeconds: env.deviceRefreshTtlSeconds,
  });
}

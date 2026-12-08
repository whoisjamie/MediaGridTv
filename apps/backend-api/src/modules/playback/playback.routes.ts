import { AppError } from "@mediagrid/backend-core";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { readApiEnv } from "../../core/config/env";
import { MissingDeviceAccessTokenError } from "../devices/devices.errors";
import { PrismaDevicesRepository, type DevicesRepository } from "../devices/devices.repository";
import { DevicesService } from "../devices/devices.service";
import { PrismaMediaRepository, type MediaRepository } from "../media/media.repository";
import { PrismaPlaybackRepository, type PlaybackRepository } from "./playback.repository";
import {
  CompletePlaybackSessionBodySchema,
  CompletePlaybackSessionParamsSchema,
  CreatePlaybackSessionBodySchema,
  PlaybackEventsBodySchema,
  PlaybackEventsResponseSchema,
  PlaybackSessionResponseSchema,
} from "./playback.schemas";
import { PlaybackService } from "./playback.service";
import type { PlaybackEventInput } from "./playback.types";

type PlaybackRoutesOptions = {
  devicesRepository?: DevicesRepository;
  mediaRepository?: MediaRepository;
  playbackRepository?: PlaybackRepository;
};

type CreatePlaybackSessionBody = {
  videoId: string;
  broadcastEventId?: string;
  startedAt?: string;
  startupTimeMs?: number;
  positionMs?: number;
};

type PlaybackEventsBody = {
  events: PlaybackEventInput[];
};

type CompletePlaybackSessionParams = {
  id: string;
};

type CompletePlaybackSessionBody = {
  endedAt?: string;
  positionMs?: number;
  completed?: boolean;
};

export async function registerPlaybackRoutes(
  app: FastifyInstance,
  options: PlaybackRoutesOptions = {},
): Promise<void> {
  const env = readApiEnv();
  const devicesService = new DevicesService(options.devicesRepository ?? createDevicesRepository(app), {
    bootstrapSecret: env.deviceBootstrapSecret,
    accessSecret: env.deviceAccessSecret,
    issuer: env.jwtIssuer,
    audience: "mediagrid-device",
    accessTokenTtlSeconds: env.deviceTokenTtlSeconds,
    refreshTokenTtlSeconds: env.deviceRefreshTtlSeconds,
  });
  const playbackService = new PlaybackService(
    options.playbackRepository ?? createPlaybackRepository(app),
    options.mediaRepository ?? createMediaRepository(app),
  );

  app.post<{ Body: CreatePlaybackSessionBody }>(
    "/api/v1/device/playback/session",
    {
      schema: {
        body: CreatePlaybackSessionBodySchema,
        response: {
          200: PlaybackSessionResponseSchema,
        },
      },
    },
    async (request) => {
      const device = await devicesService.getAuthenticatedDevice(getBearerToken(request));

      return {
        data: {
          session: await playbackService.createSession({
            deviceId: device.id,
            videoId: request.body.videoId,
            broadcastEventId: request.body.broadcastEventId,
            startedAt: request.body.startedAt,
            startupTimeMs: request.body.startupTimeMs,
            positionMs: request.body.positionMs,
          }),
        },
      };
    },
  );

  app.post<{ Body: PlaybackEventsBody }>(
    "/api/v1/device/playback/events",
    {
      schema: {
        body: PlaybackEventsBodySchema,
        response: {
          200: PlaybackEventsResponseSchema,
        },
      },
    },
    async (request) => {
      const device = await devicesService.getAuthenticatedDevice(getBearerToken(request));

      return {
        data: await playbackService.recordEvents({
          deviceId: device.id,
          events: request.body.events,
        }),
      };
    },
  );

  app.post<{ Params: CompletePlaybackSessionParams; Body: CompletePlaybackSessionBody }>(
    "/api/v1/device/playback/session/:id/complete",
    {
      schema: {
        params: CompletePlaybackSessionParamsSchema,
        body: CompletePlaybackSessionBodySchema,
        response: {
          200: PlaybackSessionResponseSchema,
        },
      },
    },
    async (request) => {
      const device = await devicesService.getAuthenticatedDevice(getBearerToken(request));

      return {
        data: {
          session: await playbackService.completeSession({
            deviceId: device.id,
            sessionId: request.params.id,
            endedAt: request.body.endedAt,
            positionMs: request.body.positionMs,
            completed: request.body.completed,
          }),
        },
      };
    },
  );
}

function getBearerToken(request: FastifyRequest): string {
  const authorizationHeader = request.headers.authorization;

  if (!authorizationHeader) {
    throw new MissingDeviceAccessTokenError();
  }

  const [scheme, token, extra] = authorizationHeader.split(" ");

  if (scheme !== "Bearer" || !token || extra) {
    throw new MissingDeviceAccessTokenError();
  }

  return token;
}

function createDevicesRepository(app: FastifyInstance): DevicesRepository {
  if (!app.prisma) {
    throw new AppError("PRISMA_UNAVAILABLE", "Prisma is not registered.", 500);
  }

  return new PrismaDevicesRepository(app.prisma);
}

function createMediaRepository(app: FastifyInstance): MediaRepository {
  if (!app.prisma) {
    throw new AppError("PRISMA_UNAVAILABLE", "Prisma is not registered.", 500);
  }

  return new PrismaMediaRepository(app.prisma);
}

function createPlaybackRepository(app: FastifyInstance): PlaybackRepository {
  if (!app.prisma) {
    throw new AppError("PRISMA_UNAVAILABLE", "Prisma is not registered.", 500);
  }

  return new PrismaPlaybackRepository(app.prisma);
}

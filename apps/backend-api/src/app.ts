import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import websocket from "@fastify/websocket";
import fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import { registerErrorHandler } from "./core/errors/error-handler";
import { readApiEnv } from "./core/config/env";
import { registerPrisma } from "./core/plugins/prisma";
import { registerRedis } from "./core/plugins/redis";
import { registerSwagger } from "./core/plugins/swagger";
import { registerAuthRoutes } from "./modules/auth/auth.routes";
import type { AuthRepository } from "./modules/auth/auth.repository";
import { registerAnalyticsRoutes } from "./modules/analytics/analytics.routes";
import type { AnalyticsRepository } from "./modules/analytics/analytics.repository";
import { registerCommandsRoutes } from "./modules/commands/commands.routes";
import type { CommandDispatchQueue } from "./modules/commands/commands.queue";
import type { CommandsRepository } from "./modules/commands/commands.repository";
import { DeviceCommandSocketRegistry } from "./modules/commands/commands.websockets";
import { registerDevicesRoutes } from "./modules/devices/devices.routes";
import type { DevicesRepository } from "./modules/devices/devices.repository";
import { registerHealthRoutes } from "./modules/health/health.routes";
import { registerMediaRoutes } from "./modules/media/media.routes";
import type { MediaProcessingQueue } from "./modules/media/media.queue";
import type { MediaRepository } from "./modules/media/media.repository";
import type { MediaAssetReader, UploadAuthorizer } from "./modules/media/media.storage";
import { registerPlaybackRoutes } from "./modules/playback/playback.routes";
import type { PlaybackRepository } from "./modules/playback/playback.repository";

export type BuildAppOptions = {
  enableInfrastructure?: boolean;
  authRepository?: AuthRepository;
  analyticsRepository?: AnalyticsRepository;
  devicesRepository?: DevicesRepository;
  commandsRepository?: CommandsRepository;
  commandDispatchQueue?: CommandDispatchQueue;
  commandSocketRegistry?: DeviceCommandSocketRegistry;
  mediaRepository?: MediaRepository;
  mediaProcessingQueue?: MediaProcessingQueue;
  uploadAuthorizer?: UploadAuthorizer;
  mediaAssetReader?: MediaAssetReader;
  playbackRepository?: PlaybackRepository;
};

export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const enableInfrastructure = options.enableInfrastructure ?? true;
  const env = enableInfrastructure ? readApiEnv() : undefined;

  const app = fastify({
    logger: {
      level: env?.logLevel ?? "silent",
      serializers: {
        req: serializeRequestForLogs,
      },
      redact: {
        paths: [
          "req.headers.authorization",
          "req.headers.cookie",
          "request.headers.authorization",
          "request.headers.cookie",
        ],
        remove: true,
      },
    },
    genReqId: () => crypto.randomUUID(),
  });

  app.addContentTypeParser("application/json", { parseAs: "string", bodyLimit: 10 * 1024 * 1024 },
    (_req: FastifyRequest, body: string, done: (err: Error | null, result?: unknown) => void) => {
      if (body === "") {
        done(null, null);
      } else {
        try {
          done(null, JSON.parse(body));
        } catch (err: unknown) {
          done(err instanceof Error ? err : new Error(String(err)), undefined);
        }
      }
    },
  );

  registerErrorHandler(app);

  // @fastify/cors only allows GET/HEAD/POST by default, which silently breaks
  // admin PATCH/PUT/DELETE whenever admin-web is served from another origin.
  await app.register(cors, {
    origin: true,
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  });
  await app.register(rateLimit, { max: 100, timeWindow: "1 minute" });
  await app.register(websocket);
  await registerSwagger(app);

  if (enableInfrastructure && env) {
    await registerPrisma(app, env.databaseUrl);
    await registerRedis(app, env.redisUrl);
  }

  await registerHealthRoutes(app);

  if (enableInfrastructure || options.authRepository) {
    await registerAuthRoutes(app, { authRepository: options.authRepository });
  }

  if (enableInfrastructure || options.analyticsRepository) {
    await registerAnalyticsRoutes(app, {
      authRepository: options.authRepository,
      analyticsRepository: options.analyticsRepository,
    });
  }

  // One registry shared by commands (socket lifecycle) and devices (force-close
  // on delete), so an admin delete can immediately drop a live device socket.
  const commandSocketRegistry = options.commandSocketRegistry ?? new DeviceCommandSocketRegistry();

  if (enableInfrastructure || options.devicesRepository) {
    await registerDevicesRoutes(app, {
      authRepository: options.authRepository,
      devicesRepository: options.devicesRepository,
      commandSocketRegistry,
    });
  }

  if (enableInfrastructure || options.commandsRepository) {
    await registerCommandsRoutes(app, {
      authRepository: options.authRepository,
      devicesRepository: options.devicesRepository,
      commandsRepository: options.commandsRepository,
      commandDispatchQueue: options.commandDispatchQueue,
      commandSocketRegistry,
    });
  }

  if (enableInfrastructure || options.mediaRepository) {
    await registerMediaRoutes(app, {
      authRepository: options.authRepository,
      devicesRepository: options.devicesRepository,
      mediaRepository: options.mediaRepository,
      mediaProcessingQueue: options.mediaProcessingQueue,
      uploadAuthorizer: options.uploadAuthorizer,
      mediaAssetReader: options.mediaAssetReader,
      commandsRepository: options.commandsRepository,
      commandDispatchQueue: options.commandDispatchQueue,
    });
  }

  if (enableInfrastructure || options.playbackRepository) {
    await registerPlaybackRoutes(app, {
      devicesRepository: options.devicesRepository,
      mediaRepository: options.mediaRepository,
      playbackRepository: options.playbackRepository,
    });
  }

  return app;
}

function serializeRequestForLogs(request: FastifyRequest): Record<string, unknown> {
  return {
    method: request.method,
    url: redactSensitiveUrl(request.url),
    host: request.hostname,
    remoteAddress: request.ip,
    remotePort: request.socket.remotePort,
  };
}

function redactSensitiveUrl(url: string): string {
  try {
    const parsedUrl = new URL(url, "http://mediagrid.local");

    for (const key of ["token", "accessToken", "refreshToken", "password"]) {
      if (parsedUrl.searchParams.has(key)) {
        parsedUrl.searchParams.set(key, "[REDACTED]");
      }
    }

    return `${parsedUrl.pathname}${parsedUrl.search}`;
  } catch {
    return url.replace(/([?&](?:token|accessToken|refreshToken|password)=)[^&]+/gi, "$1[REDACTED]");
  }
}

import { AppError } from "@mediagrid/backend-core";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { readApiEnv } from "../../core/config/env";
import { MissingAccessTokenError } from "../auth/auth.errors";
import { PrismaAuthRepository, type AuthRepository } from "../auth/auth.repository";
import { AuthService } from "../auth/auth.service";
import { PrismaAnalyticsRepository, type AnalyticsRepository } from "./analytics.repository";
import {
  DailyAnalyticsOverviewQuerySchema,
  DailyAnalyticsOverviewResponseSchema,
  AnalyticsExportQuerySchema,
  AnalyticsExportResponseSchema,
  AnalyticsErrorOverviewQuerySchema,
  AnalyticsErrorOverviewResponseSchema,
  AnalyticsOverviewQuerySchema,
  AnalyticsOverviewResponseSchema,
} from "./analytics.schemas";
import { AnalyticsService } from "./analytics.service";
import type { AnalyticsRangeInput } from "./analytics.types";

type AnalyticsRoutesOptions = {
  authRepository?: AuthRepository;
  analyticsRepository?: AnalyticsRepository;
};

export async function registerAnalyticsRoutes(
  app: FastifyInstance,
  options: AnalyticsRoutesOptions = {},
): Promise<void> {
  const env = readApiEnv();
  const authService = new AuthService(options.authRepository ?? createAuthRepository(app), {
    accessSecret: env.jwtAccessSecret,
    issuer: env.jwtIssuer,
    audience: env.jwtAudience,
    accessTokenTtlSeconds: env.accessTokenTtlSeconds,
    refreshTokenTtlSeconds: env.refreshTokenTtlSeconds,
  });
  const analyticsService = new AnalyticsService(
    options.analyticsRepository ?? createAnalyticsRepository(app),
  );

  app.get<{ Querystring: AnalyticsRangeInput }>(
    "/api/v1/admin/analytics",
    {
      schema: {
        querystring: AnalyticsOverviewQuerySchema,
        response: {
          200: AnalyticsOverviewResponseSchema,
        },
      },
    },
    async (request) => {
      await authService.getAuthorizedAdmin(getBearerToken(request), "ANALYTICS_READ");

      return {
        data: {
          analytics: await analyticsService.getOverview(request.query),
        },
      };
    },
  );

  app.get<{ Querystring: AnalyticsRangeInput }>(
    "/api/v1/admin/analytics/export",
    {
      schema: {
        querystring: AnalyticsExportQuerySchema,
        response: {
          200: AnalyticsExportResponseSchema,
        },
      },
    },
    async (request, reply) => {
      await authService.getAuthorizedAdmin(getBearerToken(request), "ANALYTICS_EXPORT");

      const exportFile = await analyticsService.getSessionExportCsv(request.query);

      reply
        .header("content-type", "text/csv; charset=utf-8")
        .header("content-disposition", `attachment; filename="${exportFile.filename}"`);

      return exportFile.csv;
    },
  );

  app.get<{ Querystring: AnalyticsRangeInput }>(
    "/api/v1/admin/analytics/errors",
    {
      schema: {
        querystring: AnalyticsErrorOverviewQuerySchema,
        response: {
          200: AnalyticsErrorOverviewResponseSchema,
        },
      },
    },
    async (request) => {
      await authService.getAuthorizedAdmin(getBearerToken(request), "ANALYTICS_READ");

      return {
        data: {
          errors: await analyticsService.getErrorOverview(request.query),
        },
      };
    },
  );

  app.get<{ Querystring: { from?: string; to?: string } }>(
    "/api/v1/admin/analytics/daily",
    {
      schema: {
        querystring: DailyAnalyticsOverviewQuerySchema,
        response: {
          200: DailyAnalyticsOverviewResponseSchema,
        },
      },
    },
    async (request) => {
      await authService.getAuthorizedAdmin(getBearerToken(request), "ANALYTICS_READ");

      return {
        data: {
          daily: await analyticsService.getDailyAggregates(request.query),
        },
      };
    },
  );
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

function createAuthRepository(app: FastifyInstance): AuthRepository {
  if (!app.prisma) {
    throw new AppError("PRISMA_UNAVAILABLE", "Prisma is not registered.", 500);
  }

  return new PrismaAuthRepository(app.prisma);
}

function createAnalyticsRepository(app: FastifyInstance): AnalyticsRepository {
  if (!app.prisma) {
    throw new AppError("PRISMA_UNAVAILABLE", "Prisma is not registered.", 500);
  }

  return new PrismaAnalyticsRepository(app.prisma);
}

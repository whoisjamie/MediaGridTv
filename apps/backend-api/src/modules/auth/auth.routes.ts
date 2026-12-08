import { AppError } from "@mediagrid/backend-core";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { readApiEnv } from "../../core/config/env";
import { PrismaAuthRepository, type AuthRepository } from "./auth.repository";
import {
  AdminUserListResponseSchema,
  AdminUserParamsSchema,
  AdminUserResponseSchema,
  AuthMeResponseSchema,
  AuthResponseSchema,
  ChangePasswordBodySchema,
  CreateAdminUserBodySchema,
  CreateAdminUserResponseSchema,
  LoginBodySchema,
  LogoutBodySchema,
  LogoutResponseSchema,
  PasswordChangeResponseSchema,
  RefreshBodySchema,
  ResetAdminPasswordResponseSchema,
  UpdateAdminUserBodySchema,
} from "./auth.schemas";
import { AuthService } from "./auth.service";
import { MissingAccessTokenError } from "./auth.errors";
import type { AuthRequestMetadata } from "./auth.types";

type AuthRoutesOptions = {
  authRepository?: AuthRepository;
};

type LoginBody = {
  login: string;
  password: string;
};

type RefreshBody = {
  refreshToken: string;
};

type ChangePasswordBody = {
  currentPassword: string;
  newPassword: string;
};

type AdminUserParams = {
  id: string;
};

type CreateAdminUserBody = {
  email: string;
  username: string;
  role: "SUPER_ADMIN" | "CONTENT_MANAGER" | "FLEET_OPERATOR" | "ANALYST" | "SUPPORT_VIEWER";
  isActive?: boolean;
};

type UpdateAdminUserBody = {
  role?: "SUPER_ADMIN" | "CONTENT_MANAGER" | "FLEET_OPERATOR" | "ANALYST" | "SUPPORT_VIEWER";
  isActive?: boolean;
};

export async function registerAuthRoutes(
  app: FastifyInstance,
  options: AuthRoutesOptions = {},
): Promise<void> {
  const env = readApiEnv();
  const authRepository = options.authRepository ?? createPrismaRepository(app);
  const authService = new AuthService(authRepository, {
    accessSecret: env.jwtAccessSecret,
    issuer: env.jwtIssuer,
    audience: env.jwtAudience,
    accessTokenTtlSeconds: env.accessTokenTtlSeconds,
    refreshTokenTtlSeconds: env.refreshTokenTtlSeconds,
    sessionMaxLifetimeSeconds: env.adminSessionMaxLifetimeSeconds,
  });

  app.post<{ Body: LoginBody }>(
    "/api/v1/admin/auth/login",
    {
      schema: {
        body: LoginBodySchema,
        response: {
          200: AuthResponseSchema,
        },
      },
    },
    async (request) => ({
      data: await authService.login(
        request.body.login,
        request.body.password,
        getRequestMetadata(request),
      ),
    }),
  );

  app.post<{ Body: RefreshBody }>(
    "/api/v1/admin/auth/refresh",
    {
      schema: {
        body: RefreshBodySchema,
        response: {
          200: AuthResponseSchema,
        },
      },
    },
    async (request) => ({
      data: await authService.refresh(request.body.refreshToken, getRequestMetadata(request)),
    }),
  );

  app.get(
    "/api/v1/admin/auth/me",
    {
      schema: {
        response: {
          200: AuthMeResponseSchema,
        },
      },
    },
    async (request) => ({
      data: {
        user: await authService.getAuthenticatedAdmin(getBearerToken(request)),
      },
    }),
  );

  app.post<{ Body: ChangePasswordBody }>(
    "/api/v1/admin/auth/change-password",
    {
      schema: {
        body: ChangePasswordBodySchema,
        response: {
          200: PasswordChangeResponseSchema,
        },
      },
    },
    async (request) => ({
      data: await authService.changeAuthenticatedAdminPassword({
        accessToken: getBearerToken(request),
        currentPassword: request.body.currentPassword,
        newPassword: request.body.newPassword,
        metadata: getRequestMetadata(request),
      }),
    }),
  );

  app.get(
    "/api/v1/admin/users",
    {
      schema: {
        response: {
          200: AdminUserListResponseSchema,
        },
      },
    },
    async (request) => {
      await authService.getAuthorizedAdmin(getBearerToken(request), "ADMIN_SECURITY_MANAGE");

      return {
        data: {
          admins: await authService.listManagedAdminUsers(),
        },
      };
    },
  );

  app.post<{ Body: CreateAdminUserBody }>(
    "/api/v1/admin/users",
    {
      schema: {
        body: CreateAdminUserBodySchema,
        response: {
          201: CreateAdminUserResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const actor = await authService.getAuthorizedAdmin(
        getBearerToken(request),
        "ADMIN_SECURITY_MANAGE",
      );

      const created = await authService.createManagedAdminUser({
        email: request.body.email,
        username: request.body.username,
        role: request.body.role,
        isActive: request.body.isActive,
        actorAdminUserId: actor.id,
        metadata: getRequestMetadata(request),
      });

      return reply.code(201).send({
        data: created,
      });
    },
  );

  app.post<{ Params: AdminUserParams }>(
    "/api/v1/admin/users/:id/reset-password",
    {
      schema: {
        params: AdminUserParamsSchema,
        response: {
          200: ResetAdminPasswordResponseSchema,
        },
      },
    },
    async (request) => {
      const actor = await authService.getAuthorizedAdmin(
        getBearerToken(request),
        "ADMIN_SECURITY_MANAGE",
      );

      return {
        data: await authService.resetManagedAdminPassword({
          adminUserId: request.params.id,
          actorAdminUserId: actor.id,
          metadata: getRequestMetadata(request),
        }),
      };
    },
  );

  app.patch<{ Params: AdminUserParams; Body: UpdateAdminUserBody }>(
    "/api/v1/admin/users/:id",
    {
      schema: {
        params: AdminUserParamsSchema,
        body: UpdateAdminUserBodySchema,
        response: {
          200: AdminUserResponseSchema,
        },
      },
    },
    async (request) => {
      const actor = await authService.getAuthorizedAdmin(
        getBearerToken(request),
        "ADMIN_SECURITY_MANAGE",
      );

      return {
        data: {
          admin: await authService.updateManagedAdminUser({
            adminUserId: request.params.id,
            actorAdminUserId: actor.id,
            role: request.body.role,
            isActive: request.body.isActive,
            metadata: getRequestMetadata(request),
          }),
        },
      };
    },
  );

  app.post<{ Body: RefreshBody }>(
    "/api/v1/admin/auth/logout",
    {
      schema: {
        body: LogoutBodySchema,
        response: {
          200: LogoutResponseSchema,
        },
      },
    },
    async (request) => ({
      data: await authService.logout(request.body.refreshToken, getRequestMetadata(request)),
    }),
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

function createPrismaRepository(app: FastifyInstance): AuthRepository {
  if (!app.prisma) {
    throw new AppError("PRISMA_UNAVAILABLE", "Prisma is not registered.", 500);
  }

  return new PrismaAuthRepository(app.prisma);
}

function getRequestMetadata(request: FastifyRequest): AuthRequestMetadata {
  const userAgentHeader = request.headers["user-agent"];

  return {
    ipAddress: request.ip,
    userAgent: Array.isArray(userAgentHeader) ? userAgentHeader.join(", ") : userAgentHeader,
    requestId: request.id,
  };
}

import { AppError } from "@mediagrid/backend-core";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { readApiEnv } from "../../core/config/env";
import { MissingAccessTokenError } from "../auth/auth.errors";
import { PrismaAuthRepository, type AuthRepository } from "../auth/auth.repository";
import { AuthService } from "../auth/auth.service";
import { MissingDeviceAccessTokenError } from "./devices.errors";
import { PrismaDevicesRepository, type DevicesRepository } from "./devices.repository";
import type { DeviceCommandSocketRegistry } from "../commands/commands.websockets";
import {
  AdminClearRevokedDevicesResponseSchema,
  AdminDeviceListQuerySchema,
  AdminDeviceListResponseSchema,
  AdminDeviceEnrollmentApprovalResponseSchema,
  AdminDeviceEnrollmentListQuerySchema,
  AdminDeviceEnrollmentListResponseSchema,
  AdminDeviceEnrollmentResponseSchema,
  AdminDeviceParamsSchema,
  AdminDeviceResponseSchema,
  AdminUpdateDeviceBodySchema,
  DeviceAuthResponseSchema,
  DeviceConfigResponseSchema,
  DeviceEnrollmentParamsSchema,
  DeviceEnrollmentPendingResponseSchema,
  DeviceRefreshBodySchema,
  DeviceRegisterBodySchema,
  RejectDeviceEnrollmentBodySchema,
} from "./devices.schemas";
import { DevicesService } from "./devices.service";
import type { DeviceRegistrationInput } from "./devices.types";

type DevicesRoutesOptions = {
  authRepository?: AuthRepository;
  devicesRepository?: DevicesRepository;
  commandSocketRegistry?: DeviceCommandSocketRegistry;
};

type RefreshBody = {
  deviceUuid: string;
  refreshToken: string;
};

type AdminDeviceParams = {
  id: string;
};

type AdminDeviceListQuery = {
  page?: number;
  limit?: number;
  status?: "ONLINE" | "OFFLINE" | "DISABLED" | "REVOKED";
  platform?: "ANDROID_TV" | "FIRE_TV" | "TIZEN" | "WEBOS";
  search?: string;
};

type AdminDeviceEnrollmentListQuery = {
  page?: number;
  limit?: number;
  status?: "PENDING" | "APPROVED" | "REJECTED";
  platform?: "ANDROID_TV" | "FIRE_TV" | "TIZEN" | "WEBOS";
};

type AdminUpdateDeviceBody = {
  name?: string | null;
  status?: "OFFLINE" | "DISABLED";
};

type DeviceEnrollmentParams = {
  id: string;
};

type RejectDeviceEnrollmentBody = {
  reason?: string;
};

export async function registerDevicesRoutes(
  app: FastifyInstance,
  options: DevicesRoutesOptions = {},
): Promise<void> {
  const env = readApiEnv();
  const devicesRepository = options.devicesRepository ?? createPrismaRepository(app);
  const authRepository = options.authRepository ?? (app.prisma ? createAuthRepository(app) : null);
  const devicesService = new DevicesService(
    devicesRepository,
    {
      bootstrapSecret: env.deviceBootstrapSecret,
      accessSecret: env.deviceAccessSecret,
      enrollmentMode: env.deviceEnrollmentMode,
      issuer: env.jwtIssuer,
      audience: "mediagrid-device",
      accessTokenTtlSeconds: env.deviceTokenTtlSeconds,
      refreshTokenTtlSeconds: env.deviceRefreshTtlSeconds,
    },
    authRepository ?? undefined,
  );
  const authService = authRepository
    ? new AuthService(authRepository, {
        accessSecret: env.jwtAccessSecret,
        issuer: env.jwtIssuer,
        audience: env.jwtAudience,
        accessTokenTtlSeconds: env.accessTokenTtlSeconds,
        refreshTokenTtlSeconds: env.refreshTokenTtlSeconds,
      })
    : null;

  app.post<{ Body: DeviceRegistrationInput }>(
    "/api/v1/device/register",
    {
      schema: {
        body: DeviceRegisterBodySchema,
        response: {
          200: DeviceAuthResponseSchema,
          202: DeviceEnrollmentPendingResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const result = await devicesService.register(getBootstrapSecret(request), request.body, {
        requestIpAddress: request.ip,
      });

      if (result.type === "pending") {
        return reply.code(202).send({
          data: {
            enrollment: result.enrollment,
          },
        });
      }

      return {
        data: result.auth,
      };
    },
  );

  app.post<{ Body: RefreshBody }>(
    "/api/v1/device/token/refresh",
    {
      schema: {
        body: DeviceRefreshBodySchema,
        response: {
          200: DeviceAuthResponseSchema,
        },
      },
    },
    async (request) => ({
      data: await devicesService.refresh(request.body.deviceUuid, request.body.refreshToken),
    }),
  );

  app.get(
    "/api/v1/device/config",
    {
      schema: {
        response: {
          200: DeviceConfigResponseSchema,
        },
      },
    },
    async (request) => ({
      data: {
        device: await devicesService.getAuthenticatedDevice(getBearerToken(request)),
        serverTime: new Date().toISOString(),
        commandWebSocketPath: "/api/v1/device/ws",
      },
    }),
  );

  if (!authService) {
    return;
  }

  app.get<{ Querystring: AdminDeviceListQuery }>(
    "/api/v1/admin/devices",
    {
      schema: {
        querystring: AdminDeviceListQuerySchema,
        response: {
          200: AdminDeviceListResponseSchema,
        },
      },
    },
    async (request) => {
      await authService.getAuthorizedAdmin(getAdminBearerToken(request), "DEVICE_READ");
      const result = await devicesService.listAdminDevices(request.query);

      return {
        data: {
          devices: result.devices,
        },
        pagination: result.pagination,
      };
    },
  );

  app.get<{ Querystring: AdminDeviceEnrollmentListQuery }>(
    "/api/v1/admin/device-enrollments",
    {
      schema: {
        querystring: AdminDeviceEnrollmentListQuerySchema,
        response: {
          200: AdminDeviceEnrollmentListResponseSchema,
        },
      },
    },
    async (request) => {
      await authService.getAuthorizedAdmin(
        getAdminBearerToken(request),
        "DEVICE_ENROLLMENT_MANAGE",
      );
      const result = await devicesService.listDeviceEnrollments(request.query);

      return {
        data: {
          enrollments: result.enrollments,
        },
        pagination: result.pagination,
      };
    },
  );

  app.post<{ Params: DeviceEnrollmentParams }>(
    "/api/v1/admin/device-enrollments/:id/approve",
    {
      schema: {
        params: DeviceEnrollmentParamsSchema,
        response: {
          200: AdminDeviceEnrollmentApprovalResponseSchema,
        },
      },
    },
    async (request) => {
      const admin = await authService.getAuthorizedAdmin(
        getAdminBearerToken(request),
        "DEVICE_ENROLLMENT_MANAGE",
      );
      const result = await devicesService.approveDeviceEnrollment(request.params.id, {
        adminUserId: admin.id,
        ...getRequestMetadata(request),
      });

      return {
        data: result,
      };
    },
  );

  app.post<{ Params: DeviceEnrollmentParams; Body: RejectDeviceEnrollmentBody }>(
    "/api/v1/admin/device-enrollments/:id/reject",
    {
      schema: {
        params: DeviceEnrollmentParamsSchema,
        body: RejectDeviceEnrollmentBodySchema,
        response: {
          200: AdminDeviceEnrollmentResponseSchema,
        },
      },
    },
    async (request) => {
      const admin = await authService.getAuthorizedAdmin(
        getAdminBearerToken(request),
        "DEVICE_ENROLLMENT_MANAGE",
      );
      const enrollment = await devicesService.rejectDeviceEnrollment(request.params.id, {
        adminUserId: admin.id,
        rejectionReason: request.body.reason,
        ...getRequestMetadata(request),
      });

      return {
        data: {
          enrollment,
        },
      };
    },
  );

  app.get<{ Params: AdminDeviceParams }>(
    "/api/v1/admin/devices/:id",
    {
      schema: {
        params: AdminDeviceParamsSchema,
        response: {
          200: AdminDeviceResponseSchema,
        },
      },
    },
    async (request) => {
      await authService.getAuthorizedAdmin(getAdminBearerToken(request), "DEVICE_READ");

      return {
        data: {
          device: await devicesService.getAdminDevice(request.params.id),
        },
      };
    },
  );

  app.patch<{ Params: AdminDeviceParams; Body: AdminUpdateDeviceBody }>(
    "/api/v1/admin/devices/:id",
    {
      schema: {
        params: AdminDeviceParamsSchema,
        body: AdminUpdateDeviceBodySchema,
        response: {
          200: AdminDeviceResponseSchema,
        },
      },
    },
    async (request) => {
      const admin = await authService.getAuthorizedAdmin(
        getAdminBearerToken(request),
        "DEVICE_UPDATE",
      );

      return {
        data: {
          device: await devicesService.updateAdminDevice(request.params.id, {
            ...request.body,
            adminUserId: admin.id,
            ...getRequestMetadata(request),
          }),
        },
      };
    },
  );

  app.post<{ Params: AdminDeviceParams }>(
    "/api/v1/admin/devices/:id/revoke",
    {
      schema: {
        params: AdminDeviceParamsSchema,
        response: {
          200: AdminDeviceResponseSchema,
        },
      },
    },
    async (request) => {
      const admin = await authService.getAuthorizedAdmin(
        getAdminBearerToken(request),
        "DEVICE_REVOKE",
      );

      return {
        data: {
          device: await devicesService.revokeAdminDevice(request.params.id, {
            adminUserId: admin.id,
            ...getRequestMetadata(request),
          }),
        },
      };
    },
  );

  app.delete<{ Params: AdminDeviceParams }>(
    "/api/v1/admin/devices/:id",
    {
      schema: {
        params: AdminDeviceParamsSchema,
        response: {
          200: AdminDeviceResponseSchema,
        },
      },
    },
    async (request) => {
      const admin = await authService.getAuthorizedAdmin(
        getAdminBearerToken(request),
        "DEVICE_REVOKE",
      );

      const device = await devicesService.deleteAdminDevice(request.params.id, {
        adminUserId: admin.id,
        ...getRequestMetadata(request),
      });

      // Best-effort, per-process: a socket held by another instance is not
      // reachable here; that device self-heals on its next 401 instead.
      options.commandSocketRegistry?.closeAll(request.params.id);

      return {
        data: {
          device,
        },
      };
    },
  );

  app.post(
    "/api/v1/admin/devices/clear-revoked",
    {
      schema: {
        response: {
          200: AdminClearRevokedDevicesResponseSchema,
        },
      },
    },
    async (request) => {
      const admin = await authService.getAuthorizedAdmin(
        getAdminBearerToken(request),
        "DEVICE_REVOKE",
      );

      const result = await devicesService.clearRevokedAdminDevices({
        adminUserId: admin.id,
        ...getRequestMetadata(request),
      });

      for (const device of result.devices) {
        options.commandSocketRegistry?.closeAll(device.id);
      }

      return {
        data: result,
      };
    },
  );
}

function getBootstrapSecret(request: FastifyRequest): string {
  const header = request.headers["x-device-bootstrap-secret"];

  if (Array.isArray(header)) {
    return header[0] ?? "";
  }

  return header ?? "";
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

function getAdminBearerToken(request: FastifyRequest): string {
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

function createPrismaRepository(app: FastifyInstance): DevicesRepository {
  if (!app.prisma) {
    throw new AppError("PRISMA_UNAVAILABLE", "Prisma is not registered.", 500);
  }

  return new PrismaDevicesRepository(app.prisma);
}

function createAuthRepository(app: FastifyInstance): AuthRepository {
  if (!app.prisma) {
    throw new AppError("PRISMA_UNAVAILABLE", "Prisma is not registered.", 500);
  }

  return new PrismaAuthRepository(app.prisma);
}

function getRequestMetadata(request: FastifyRequest): { ipAddress?: string; requestId?: string } {
  return {
    ipAddress: request.ip,
    requestId: request.id,
  };
}

import { Type } from "@sinclair/typebox";

const DevicePlatformSchema = Type.Union([
  Type.Literal("ANDROID_TV"),
  Type.Literal("FIRE_TV"),
  Type.Literal("TIZEN"),
  Type.Literal("WEBOS"),
]);

const DeviceStatusSchema = Type.Union([
  Type.Literal("ONLINE"),
  Type.Literal("OFFLINE"),
  Type.Literal("DISABLED"),
  Type.Literal("REVOKED"),
]);

const DeviceEnrollmentStatusSchema = Type.Union([
  Type.Literal("PENDING"),
  Type.Literal("APPROVED"),
  Type.Literal("REJECTED"),
]);

const PublicDeviceSchema = Type.Object({
  id: Type.String({ format: "uuid" }),
  deviceUuid: Type.String({ format: "uuid" }),
  platform: DevicePlatformSchema,
  status: DeviceStatusSchema,
  credentialVersion: Type.Integer({ minimum: 1 }),
  remoteConfigurationVersion: Type.Integer({ minimum: 1 }),
});

const AdminDeviceSchema = Type.Object({
  id: Type.String({ format: "uuid" }),
  deviceUuid: Type.String({ format: "uuid" }),
  name: Type.Union([Type.String(), Type.Null()]),
  platform: DevicePlatformSchema,
  manufacturer: Type.Union([Type.String(), Type.Null()]),
  model: Type.Union([Type.String(), Type.Null()]),
  osVersion: Type.Union([Type.String(), Type.Null()]),
  appVersion: Type.Union([Type.String(), Type.Null()]),
  appVersionCode: Type.Union([Type.Integer(), Type.Null()]),
  status: DeviceStatusSchema,
  capabilities: Type.Unknown(),
  credentialVersion: Type.Integer({ minimum: 1 }),
  remoteConfigurationVersion: Type.Integer({ minimum: 1 }),
  lastSeenAt: Type.Union([Type.String({ format: "date-time" }), Type.Null()]),
  registeredAt: Type.String({ format: "date-time" }),
  revokedAt: Type.Union([Type.String({ format: "date-time" }), Type.Null()]),
  createdAt: Type.String({ format: "date-time" }),
  updatedAt: Type.String({ format: "date-time" }),
});

const DeviceTokenPairSchema = Type.Object({
  accessToken: Type.String(),
  refreshToken: Type.String(),
  expiresIn: Type.Integer(),
});

const DeviceEnrollmentSchema = Type.Object({
  id: Type.String({ format: "uuid" }),
  deviceUuid: Type.String({ format: "uuid" }),
  platform: DevicePlatformSchema,
  manufacturer: Type.Union([Type.String(), Type.Null()]),
  model: Type.Union([Type.String(), Type.Null()]),
  osVersion: Type.Union([Type.String(), Type.Null()]),
  appVersion: Type.Union([Type.String(), Type.Null()]),
  appVersionCode: Type.Union([Type.Integer(), Type.Null()]),
  status: DeviceEnrollmentStatusSchema,
  deviceId: Type.Union([Type.String({ format: "uuid" }), Type.Null()]),
  reviewedByAdminUserId: Type.Union([Type.String({ format: "uuid" }), Type.Null()]),
  reviewedAt: Type.Union([Type.String({ format: "date-time" }), Type.Null()]),
  rejectionReason: Type.Union([Type.String(), Type.Null()]),
  lastRequestedAt: Type.String({ format: "date-time" }),
  createdAt: Type.String({ format: "date-time" }),
  updatedAt: Type.String({ format: "date-time" }),
});

export const DeviceRegisterBodySchema = Type.Object({
  deviceUuid: Type.String({ format: "uuid" }),
  platform: DevicePlatformSchema,
  manufacturer: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
  model: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
  osVersion: Type.Optional(Type.String({ minLength: 1, maxLength: 80 })),
  appVersion: Type.Optional(Type.String({ minLength: 1, maxLength: 80 })),
  appVersionCode: Type.Optional(Type.Integer({ minimum: 1 })),
  capabilities: Type.Optional(Type.Unknown()),
});

export const DeviceRefreshBodySchema = Type.Object({
  deviceUuid: Type.String({ format: "uuid" }),
  refreshToken: Type.String({ minLength: 32 }),
});

export const AdminDeviceParamsSchema = Type.Object({
  id: Type.String({ format: "uuid" }),
});

export const AdminDeviceListQuerySchema = Type.Object({
  page: Type.Optional(Type.Integer({ minimum: 1, default: 1 })),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100, default: 50 })),
  status: Type.Optional(DeviceStatusSchema),
  platform: Type.Optional(DevicePlatformSchema),
  search: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
});

export const AdminUpdateDeviceBodySchema = Type.Object(
  {
    name: Type.Optional(Type.Union([Type.String({ minLength: 1, maxLength: 120 }), Type.Null()])),
    status: Type.Optional(Type.Union([Type.Literal("OFFLINE"), Type.Literal("DISABLED")])),
  },
  { minProperties: 1 },
);

export const DeviceEnrollmentParamsSchema = Type.Object({
  id: Type.String({ format: "uuid" }),
});

export const AdminDeviceEnrollmentListQuerySchema = Type.Object({
  page: Type.Optional(Type.Integer({ minimum: 1, default: 1 })),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100, default: 50 })),
  status: Type.Optional(DeviceEnrollmentStatusSchema),
  platform: Type.Optional(DevicePlatformSchema),
});

export const RejectDeviceEnrollmentBodySchema = Type.Object({
  reason: Type.Optional(Type.String({ minLength: 1, maxLength: 500 })),
});

export const DeviceAuthResponseSchema = Type.Object({
  data: Type.Object({
    device: PublicDeviceSchema,
    tokens: DeviceTokenPairSchema,
  }),
});

export const DeviceEnrollmentPendingResponseSchema = Type.Object({
  data: Type.Object({
    enrollment: DeviceEnrollmentSchema,
  }),
});

export const DeviceConfigResponseSchema = Type.Object({
  data: Type.Object({
    device: PublicDeviceSchema,
    serverTime: Type.String({ format: "date-time" }),
    commandWebSocketPath: Type.String(),
  }),
});

export const AdminDeviceResponseSchema = Type.Object({
  data: Type.Object({
    device: AdminDeviceSchema,
  }),
});

export const AdminClearRevokedDevicesResponseSchema = Type.Object({
  data: Type.Object({
    deletedCount: Type.Integer({ minimum: 0 }),
    devices: Type.Array(AdminDeviceSchema),
  }),
});

export const AdminDeviceListResponseSchema = Type.Object({
  data: Type.Object({
    devices: Type.Array(AdminDeviceSchema),
  }),
  pagination: Type.Object({
    page: Type.Integer({ minimum: 1 }),
    limit: Type.Integer({ minimum: 1 }),
    totalItems: Type.Integer({ minimum: 0 }),
    totalPages: Type.Integer({ minimum: 0 }),
  }),
});

export const AdminDeviceEnrollmentListResponseSchema = Type.Object({
  data: Type.Object({
    enrollments: Type.Array(DeviceEnrollmentSchema),
  }),
  pagination: Type.Object({
    page: Type.Integer({ minimum: 1 }),
    limit: Type.Integer({ minimum: 1 }),
    totalItems: Type.Integer({ minimum: 0 }),
    totalPages: Type.Integer({ minimum: 0 }),
  }),
});

export const AdminDeviceEnrollmentResponseSchema = Type.Object({
  data: Type.Object({
    enrollment: DeviceEnrollmentSchema,
  }),
});

export const AdminDeviceEnrollmentApprovalResponseSchema = Type.Object({
  data: Type.Object({
    enrollment: DeviceEnrollmentSchema,
    device: AdminDeviceSchema,
  }),
});

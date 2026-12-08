import { Type } from "@sinclair/typebox";

const AdminRoleSchema = Type.Union([
  Type.Literal("SUPER_ADMIN"),
  Type.Literal("CONTENT_MANAGER"),
  Type.Literal("FLEET_OPERATOR"),
  Type.Literal("ANALYST"),
  Type.Literal("SUPPORT_VIEWER"),
]);

const AdminPermissionSchema = Type.Union([
  Type.Literal("ADMIN_SECURITY_MANAGE"),
  Type.Literal("ANALYTICS_READ"),
  Type.Literal("ANALYTICS_EXPORT"),
  Type.Literal("COMMAND_DISPATCH"),
  Type.Literal("DEVICE_READ"),
  Type.Literal("DEVICE_UPDATE"),
  Type.Literal("DEVICE_REVOKE"),
  Type.Literal("DEVICE_ENROLLMENT_MANAGE"),
  Type.Literal("MEDIA_READ"),
  Type.Literal("MEDIA_UPLOAD"),
  Type.Literal("MEDIA_UPDATE"),
  Type.Literal("MEDIA_DELETE"),
  Type.Literal("RELEASE_MANAGE"),
]);

const PublicAdminUserSchema = Type.Object({
  id: Type.String({ format: "uuid" }),
  email: Type.String({ format: "email" }),
  username: Type.String(),
  role: AdminRoleSchema,
  permissions: Type.Array(AdminPermissionSchema),
});

const ManagedAdminUserSchema = Type.Object({
  id: Type.String({ format: "uuid" }),
  email: Type.String({ format: "email" }),
  username: Type.String(),
  role: AdminRoleSchema,
  permissions: Type.Array(AdminPermissionSchema),
  isActive: Type.Boolean(),
  lastLoginAt: Type.Union([Type.String({ format: "date-time" }), Type.Null()]),
  createdAt: Type.String({ format: "date-time" }),
  updatedAt: Type.String({ format: "date-time" }),
});

const TokenPairSchema = Type.Object({
  accessToken: Type.String(),
  refreshToken: Type.String(),
  expiresIn: Type.Integer(),
});

export const LoginBodySchema = Type.Object({
  login: Type.String({ minLength: 1, maxLength: 320 }),
  password: Type.String({ minLength: 8, maxLength: 256 }),
});

export const RefreshBodySchema = Type.Object({
  refreshToken: Type.String({ minLength: 32 }),
});

export const LogoutBodySchema = Type.Object({
  refreshToken: Type.String({ minLength: 32 }),
});

export const ChangePasswordBodySchema = Type.Object({
  currentPassword: Type.String({ minLength: 8, maxLength: 256 }),
  newPassword: Type.String({ minLength: 12, maxLength: 256 }),
});

export const AdminUserParamsSchema = Type.Object({
  id: Type.String({ format: "uuid" }),
});

export const CreateAdminUserBodySchema = Type.Object({
  email: Type.String({ format: "email", maxLength: 320 }),
  username: Type.String({ minLength: 1, maxLength: 80 }),
  role: AdminRoleSchema,
  isActive: Type.Optional(Type.Boolean()),
});

export const UpdateAdminUserBodySchema = Type.Object(
  {
    role: Type.Optional(AdminRoleSchema),
    isActive: Type.Optional(Type.Boolean()),
  },
  { minProperties: 1 },
);

export const AuthResponseSchema = Type.Object({
  data: Type.Object({
    user: PublicAdminUserSchema,
    tokens: TokenPairSchema,
  }),
});

export const AuthMeResponseSchema = Type.Object({
  data: Type.Object({
    user: PublicAdminUserSchema,
  }),
});

export const LogoutResponseSchema = Type.Object({
  data: Type.Object({
    revoked: Type.Boolean(),
  }),
});

export const PasswordChangeResponseSchema = Type.Object({
  data: Type.Object({
    changed: Type.Literal(true),
    sessionsRevoked: Type.Integer({ minimum: 0 }),
  }),
});

export const AdminUserListResponseSchema = Type.Object({
  data: Type.Object({
    admins: Type.Array(ManagedAdminUserSchema),
  }),
});

export const AdminUserResponseSchema = Type.Object({
  data: Type.Object({
    admin: ManagedAdminUserSchema,
  }),
});

export const CreateAdminUserResponseSchema = Type.Object({
  data: Type.Object({
    admin: ManagedAdminUserSchema,
    temporaryPassword: Type.String({ minLength: 12 }),
  }),
});

export const ResetAdminPasswordResponseSchema = Type.Object({
  data: Type.Object({
    admin: ManagedAdminUserSchema,
    temporaryPassword: Type.String({ minLength: 12 }),
    sessionsRevoked: Type.Integer({ minimum: 0 }),
  }),
});

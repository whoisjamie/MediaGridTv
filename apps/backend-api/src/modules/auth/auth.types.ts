import type { AdminRole } from "@mediagrid/domain-types";
import type { AdminPermission } from "./auth.policy";

export type { AdminRole };

export type AdminAuthUser = {
  id: string;
  email: string;
  username: string;
  passwordHash: string;
  role: AdminRole;
  isActive: boolean;
};

export type AdminSession = {
  id: string;
  adminUserId: string;
  refreshTokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  // Login time; rotation reuses the session row, so this anchors the absolute lifetime cap.
  // Optional because in-memory test fakes predate the cap; Prisma always returns it.
  createdAt?: Date;
};

export type PublicAdminUser = {
  id: string;
  email: string;
  username: string;
  role: AdminRole;
  permissions: AdminPermission[];
};

export type AdminUserSummary = {
  id: string;
  email: string;
  username: string;
  role: AdminRole;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type PublicManagedAdminUser = {
  id: string;
  email: string;
  username: string;
  role: AdminRole;
  permissions: AdminPermission[];
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CreatedManagedAdminUser = {
  admin: PublicManagedAdminUser;
  temporaryPassword: string;
};

export type PasswordChangeResult = {
  changed: true;
  sessionsRevoked: number;
};

export type AdminPasswordResetResult = {
  admin: PublicManagedAdminUser;
  temporaryPassword: string;
  sessionsRevoked: number;
};

export type CreateAdminUserInput = {
  email: string;
  username: string;
  role: AdminRole;
  isActive: boolean;
  passwordHash: string;
};

export type AdminUserChangeResult = {
  before: AdminUserSummary;
  after: AdminUserSummary;
};

export type AuthTokenPair = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
};

export type AuthResponse = {
  user: PublicAdminUser;
  tokens: AuthTokenPair;
};

export type AuthRequestMetadata = {
  ipAddress?: string;
  userAgent?: string;
  requestId?: string;
};

export type AuditLogInput = {
  adminUserId?: string;
  action: string;
  entityType: string;
  entityId?: string;
  beforeData?: unknown;
  afterData?: unknown;
  ipAddress?: string;
  requestId?: string;
};

export type TokenServiceConfig = {
  accessSecret: string;
  issuer: string;
  audience: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
  sessionMaxLifetimeSeconds?: number;
};

import type { AdminRole } from "@mediagrid/domain-types";
import type { AdminAuthUser } from "./auth.types";
import { InactiveAdminError, InsufficientAdminPermissionError } from "./auth.errors";

export const adminPermissions = [
  "ADMIN_SECURITY_MANAGE",
  "ANALYTICS_READ",
  "ANALYTICS_EXPORT",
  "COMMAND_DISPATCH",
  "DEVICE_READ",
  "DEVICE_UPDATE",
  "DEVICE_REVOKE",
  "DEVICE_ENROLLMENT_MANAGE",
  "MEDIA_READ",
  "MEDIA_UPLOAD",
  "MEDIA_UPDATE",
  "MEDIA_DELETE",
  "RELEASE_MANAGE",
] as const;

export type AdminPermission = (typeof adminPermissions)[number];

const allAdminPermissions = adminPermissions;

const rolePermissions = {
  SUPER_ADMIN: allAdminPermissions,
  CONTENT_MANAGER: ["MEDIA_READ", "MEDIA_UPLOAD", "MEDIA_UPDATE", "MEDIA_DELETE"],
  FLEET_OPERATOR: [
    "COMMAND_DISPATCH",
    "DEVICE_READ",
    "DEVICE_UPDATE",
    "DEVICE_REVOKE",
    "DEVICE_ENROLLMENT_MANAGE",
  ],
  ANALYST: ["ANALYTICS_READ", "ANALYTICS_EXPORT", "DEVICE_READ", "MEDIA_READ"],
  SUPPORT_VIEWER: ["DEVICE_READ"],
} as const satisfies Record<AdminRole, readonly AdminPermission[]>;

export function assertAdminCanLogin(admin: AdminAuthUser): void {
  if (!admin.isActive) {
    throw new InactiveAdminError();
  }
}

export function assertAdminHasPermission(
  admin: Pick<AdminAuthUser, "role">,
  permission: AdminPermission,
): void {
  if (!getPermissionsForRole(admin.role).includes(permission)) {
    throw new InsufficientAdminPermissionError(permission);
  }
}

export function getPermissionsForRole(role: AdminRole): AdminPermission[] {
  return [...rolePermissions[role]];
}

export function isAdminRole(value: unknown): value is AdminRole {
  return typeof value === "string" && value in rolePermissions;
}

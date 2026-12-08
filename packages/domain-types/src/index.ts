export const supportedLanguages = ["uz", "ru", "en"] as const;
export type SupportedLanguage = (typeof supportedLanguages)[number];

export const tvPlatforms = ["ANDROID_TV", "FIRE_TV", "TIZEN", "WEBOS"] as const;
export type TvPlatform = (typeof tvPlatforms)[number];

export const adminRoles = [
  "SUPER_ADMIN",
  "CONTENT_MANAGER",
  "FLEET_OPERATOR",
  "ANALYST",
  "SUPPORT_VIEWER",
] as const;
export type AdminRole = (typeof adminRoles)[number];

export const videoStatuses = [
  "UPLOADING",
  "UPLOADED",
  "QUEUED",
  "INSPECTING",
  "PROCESSING",
  "VERIFYING",
  "READY",
  "PUBLISHED",
  "EXPIRED",
  "FAILED",
  "ARCHIVED",
  "DELETED",
] as const;
export type VideoStatus = (typeof videoStatuses)[number];

export const assignmentUrgencies = [
  "NORMAL_NOTIFICATION",
  "IMMEDIATE_INTERRUPTION",
  "SCHEDULED_SYNCHRONIZED",
] as const;
export type AssignmentUrgency = (typeof assignmentUrgencies)[number];

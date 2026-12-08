export type DevicePlatform = "ANDROID_TV" | "FIRE_TV" | "TIZEN" | "WEBOS";

export type DeviceStatus = "ONLINE" | "OFFLINE" | "DISABLED" | "REVOKED";
export type DeviceEnrollmentStatus = "PENDING" | "APPROVED" | "REJECTED";
export type DeviceEnrollmentMode = "auto" | "approval_required";

export type RegisteredDevice = {
  id: string;
  deviceUuid: string;
  platform: DevicePlatform;
  manufacturer: string | null;
  model: string | null;
  osVersion: string | null;
  appVersion: string | null;
  appVersionCode: number | null;
  credentialVersion: number;
  credentialHash: string | null;
  credentialExpiresAt: Date | null;
  status: DeviceStatus;
  capabilities: unknown;
  remoteConfigurationVersion: number;
  lastSeenAt: Date | null;
  registeredAt: Date;
  revokedAt: Date | null;
};

export type PublicDevice = {
  id: string;
  deviceUuid: string;
  platform: DevicePlatform;
  status: DeviceStatus;
  credentialVersion: number;
  remoteConfigurationVersion: number;
};

export type DeviceRegistrationInput = {
  deviceUuid: string;
  platform: DevicePlatform;
  manufacturer?: string;
  model?: string;
  osVersion?: string;
  appVersion?: string;
  appVersionCode?: number;
  capabilities?: unknown;
};

export type DeviceEnrollmentRecord = {
  id: string;
  deviceUuid: string;
  platform: DevicePlatform;
  manufacturer: string | null;
  model: string | null;
  osVersion: string | null;
  appVersion: string | null;
  appVersionCode: number | null;
  capabilities: unknown;
  status: DeviceEnrollmentStatus;
  deviceId: string | null;
  reviewedByAdminUserId: string | null;
  reviewedAt: Date | null;
  rejectionReason: string | null;
  requestIpAddress: string | null;
  lastRequestedAt: Date;
  createdAt: Date;
  updatedAt: Date;
};

export type PublicDeviceEnrollment = {
  id: string;
  deviceUuid: string;
  platform: DevicePlatform;
  manufacturer: string | null;
  model: string | null;
  osVersion: string | null;
  appVersion: string | null;
  appVersionCode: number | null;
  status: DeviceEnrollmentStatus;
  deviceId: string | null;
  reviewedByAdminUserId: string | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
  lastRequestedAt: string;
  createdAt: string;
  updatedAt: string;
};

export type DeviceEnrollmentListFilters = {
  page: number;
  limit: number;
  status?: DeviceEnrollmentStatus;
  platform?: DevicePlatform;
};

export type DeviceEnrollmentListResult = {
  enrollments: DeviceEnrollmentRecord[];
  totalItems: number;
};

export type DeviceEnrollmentApprovalResult = {
  enrollment: DeviceEnrollmentRecord;
  device: AdminDevice;
};

export type AdminDevice = {
  id: string;
  deviceUuid: string;
  name: string | null;
  platform: DevicePlatform;
  manufacturer: string | null;
  model: string | null;
  osVersion: string | null;
  appVersion: string | null;
  appVersionCode: number | null;
  status: DeviceStatus;
  capabilities: unknown;
  credentialVersion: number;
  remoteConfigurationVersion: number;
  lastSeenAt: Date | null;
  registeredAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type DeviceListFilters = {
  page: number;
  limit: number;
  status?: DeviceStatus;
  platform?: DevicePlatform;
  search?: string;
};

export type DeviceListResult = {
  devices: AdminDevice[];
  totalItems: number;
};

export type AdminUpdateDeviceInput = {
  name?: string | null;
  status?: Extract<DeviceStatus, "OFFLINE" | "DISABLED">;
  adminUserId: string;
  ipAddress?: string;
  requestId?: string;
};

export type AdminRevokeDeviceInput = {
  adminUserId: string;
  ipAddress?: string;
  requestId?: string;
};

export type AdminDeviceChangeResult = {
  before: AdminDevice;
  after: AdminDevice;
};

export type DeviceTokenPair = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
};

export type DeviceAuthResponse = {
  device: PublicDevice;
  tokens: DeviceTokenPair;
};

export type DeviceRegistrationResult =
  | {
      type: "authenticated";
      auth: DeviceAuthResponse;
    }
  | {
      type: "pending";
      enrollment: PublicDeviceEnrollment;
    };

export type DeviceTokenConfig = {
  bootstrapSecret: string;
  accessSecret: string;
  enrollmentMode?: DeviceEnrollmentMode;
  issuer: string;
  audience: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
};

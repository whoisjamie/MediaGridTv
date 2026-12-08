export type DevicePlatform = "ANDROID_TV" | "FIRE_TV" | "TIZEN" | "WEBOS";
export type DeviceStatus = "ONLINE" | "OFFLINE" | "DISABLED" | "REVOKED";
export type DeviceEnrollmentStatus = "PENDING" | "APPROVED" | "REJECTED";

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
  lastSeenAt: string | null;
  registeredAt: string;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type DeviceFilters = {
  search: string;
  platform: "ALL" | DevicePlatform;
  status: "ALL" | DeviceStatus;
  page: number;
};

export type DeviceEnrollment = {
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

export type DeviceEnrollmentFilters = {
  status: "ALL" | DeviceEnrollmentStatus;
  platform: "ALL" | DevicePlatform;
  page: number;
};

export const defaultFilters: DeviceFilters = {
  search: "",
  platform: "ALL",
  status: "ALL",
  page: 1,
};

export const defaultEnrollmentFilters: DeviceEnrollmentFilters = {
  status: "PENDING",
  platform: "ALL",
  page: 1,
};

export function buildDeviceListPath(filters: DeviceFilters): string {
  const params = new URLSearchParams({
    page: filters.page.toString(),
    limit: "50",
  });

  if (filters.search.trim()) {
    params.set("search", filters.search.trim());
  }

  if (filters.platform !== "ALL") {
    params.set("platform", filters.platform);
  }

  if (filters.status !== "ALL") {
    params.set("status", filters.status);
  }

  return `/api/v1/admin/devices?${params.toString()}`;
}

export function buildDeviceEnrollmentListPath(filters: DeviceEnrollmentFilters): string {
  const params = new URLSearchParams({
    page: filters.page.toString(),
    limit: "25",
  });

  if (filters.status !== "ALL") {
    params.set("status", filters.status);
  }

  if (filters.platform !== "ALL") {
    params.set("platform", filters.platform);
  }

  return `/api/v1/admin/device-enrollments?${params.toString()}`;
}

export function summarizeDevices(
  devices: Array<Pick<AdminDevice, "status">>,
): Record<DeviceStatus, number> {
  return devices.reduce<Record<DeviceStatus, number>>(
    (summary, device) => ({
      ...summary,
      [device.status]: summary[device.status] + 1,
    }),
    {
      ONLINE: 0,
      OFFLINE: 0,
      DISABLED: 0,
      REVOKED: 0,
    },
  );
}

export function formatPlatform(platform: DevicePlatform): string {
  const labels: Record<DevicePlatform, string> = {
    ANDROID_TV: "Android TV",
    FIRE_TV: "Fire TV",
    TIZEN: "Tizen",
    WEBOS: "webOS",
  };

  return labels[platform];
}

export function formatEnrollmentStatus(status: DeviceEnrollmentStatus): string {
  const labels: Record<DeviceEnrollmentStatus, string> = {
    PENDING: "Pending",
    APPROVED: "Approved",
    REJECTED: "Rejected",
  };

  return labels[status];
}

export function formatDeviceModel(device: Pick<AdminDevice, "manufacturer" | "model">): string {
  return [device.manufacturer, device.model].filter(Boolean).join(" ") || "Unknown model";
}

export function formatAppVersion(
  device: Pick<AdminDevice, "appVersion" | "appVersionCode">,
): string {
  if (!device.appVersion && !device.appVersionCode) {
    return "Unknown";
  }

  return [device.appVersion, device.appVersionCode ? `(${device.appVersionCode})` : null]
    .filter(Boolean)
    .join(" ");
}

export function shortUuid(value: string): string {
  return value.slice(0, 8);
}

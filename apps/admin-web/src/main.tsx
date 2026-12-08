import {
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { createSHA256 } from "hash-wasm";
import React, { useMemo, useState } from "react";
import ReactDOM from "react-dom/client";
import {
  createBrowserRouter,
  Link,
  RouterProvider,
  useLocation,
  useNavigate,
} from "react-router-dom";
import {
  buildAnalyticsErrorsPath,
  buildAnalyticsExportPath,
  buildAnalyticsPath,
  defaultAnalyticsFilters,
  formatMilliseconds,
  formatPercentage,
  formatWatchTime,
  getLargestAnalyticsCount,
  type AnalyticsDeviceSummary,
  type AnalyticsErrorOverview,
  type AnalyticsEventCount,
  type AnalyticsFilters,
  type AnalyticsOverview,
  type AnalyticsRangePreset,
  type AnalyticsSessionSummary,
  type AnalyticsVideoSummary,
} from "./analytics-utils";
import {
  buildDeviceEnrollmentListPath,
  buildDeviceListPath,
  defaultEnrollmentFilters,
  defaultFilters,
  formatEnrollmentStatus,
  formatAppVersion,
  formatDeviceModel,
  formatPlatform,
  shortUuid,
  summarizeDevices,
  type AdminDevice,
  type DeviceEnrollment,
  type DeviceEnrollmentFilters,
  type DeviceEnrollmentStatus,
  type DeviceFilters,
  type DevicePlatform,
  type DeviceStatus,
} from "./device-utils";
import {
  buildCreateUploadPayload,
  buildVideoListPath,
  defaultVideoFilters,
  formatDuration,
  formatFileSize,
  formatMediaStatus,
  mediaStatuses,
  mergeUploadAuthorizationHeaders,
  summarizeVideos,
  weekdayLabels,
  type AdminVideo,
  type BroadcastEvent,
  type MediaStatus,
  type VideoFilters,
  type VideoSchedule,
} from "./media-utils";
import { getLanguage, languages, setLanguage, tr, type Language } from "./i18n";
import { localeForLanguage } from "./datetime-field-utils";
import "./styles.css";

type HealthResponse = {
  data: {
    status: "ok";
    service: string;
    timestamp: string;
  };
};

type AdminAuthResponse = {
  data: {
    user: {
      id: string;
      email: string;
      username: string;
      role: AdminRole;
      permissions: string[];
    };
    tokens: {
      accessToken: string;
      refreshToken: string;
      expiresIn: number;
    };
  };
};

type AdminRole =
  "SUPER_ADMIN" | "CONTENT_MANAGER" | "FLEET_OPERATOR" | "ANALYST" | "SUPPORT_VIEWER";

type ManagedAdminUser = {
  id: string;
  email: string;
  username: string;
  role: AdminRole;
  permissions: string[];
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
};

type AdminUserListResponse = {
  data: {
    admins: ManagedAdminUser[];
  };
};

type AdminUserResponse = {
  data: {
    admin: ManagedAdminUser;
  };
};

type CreateAdminUserResponse = {
  data: {
    admin: ManagedAdminUser;
    temporaryPassword: string;
  };
};

type PasswordChangeResponse = {
  data: {
    changed: true;
    sessionsRevoked: number;
  };
};

type ResetAdminPasswordResponse = {
  data: {
    admin: ManagedAdminUser;
    temporaryPassword: string;
    sessionsRevoked: number;
  };
};

type LogoutResponse = {
  data: {
    revoked: boolean;
  };
};

type DeviceListResponse = {
  data: {
    devices: AdminDevice[];
  };
  pagination: {
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
  };
};

type DeviceResponse = {
  data: {
    device: AdminDevice;
  };
};

type ClearRevokedDevicesResponse = {
  data: {
    deletedCount: number;
    devices: AdminDevice[];
  };
};

type DeviceEnrollmentListResponse = {
  data: {
    enrollments: DeviceEnrollment[];
  };
  pagination: {
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
  };
};

type DeviceEnrollmentResponse = {
  data: {
    enrollment: DeviceEnrollment;
  };
};

type DeviceEnrollmentApprovalResponse = {
  data: {
    enrollment: DeviceEnrollment;
    device: AdminDevice;
  };
};

type VideoListResponse = {
  data: {
    videos: AdminVideo[];
  };
  pagination: {
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
  };
};

type VideoResponse = {
  data: {
    video: AdminVideo;
  };
};

type CreateUploadResponse = {
  data: {
    upload: AdminVideo;
    authorization?: {
      method: "PUT";
      url: string;
      expiresAt: string;
      headers: Record<string, string>;
    };
    multipart?: {
      partSizeBytes: number;
      partCount: number;
    };
  };
};

type UploadPartAuthorizationsResponse = {
  data: {
    parts: Array<{
      partNumber: number;
      method: "PUT";
      url: string;
      expiresAt: string;
    }>;
  };
};

type UploadStatusResponse = {
  data: {
    upload: AdminVideo;
  };
};

type VideoThumbnail = {
  id: string;
  type: string;
  width: number | null;
  height: number | null;
};

type VideoThumbnailsResponse = {
  data: {
    thumbnails: VideoThumbnail[];
  };
};

type VideoThumbnailResponse = {
  data: {
    thumbnail: VideoThumbnail;
  };
};

type AnalyticsOverviewResponse = {
  data: {
    analytics: AnalyticsOverview;
  };
};

type SessionState = {
  userId: string;
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: string;
  username: string;
  role: AdminRole;
  permissions: string[];
};

type ApiErrorBody = {
  error?: {
    code?: string;
    message?: string;
  };
};

const queryClient = new QueryClient();
const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:4000";
const adminSessionStorageKey = "mediagrid.admin.session.v1";
const adminIdleTimeoutMs = readAdminIdleTimeoutMs();

function readAdminIdleTimeoutMs(): number {
  const configuredSeconds = Number(import.meta.env.VITE_ADMIN_IDLE_TIMEOUT_SECONDS ?? "1800");

  return Number.isFinite(configuredSeconds) && configuredSeconds > 0
    ? configuredSeconds * 1000
    : 1_800_000;
}
const adminRoles: AdminRole[] = [
  "SUPER_ADMIN",
  "CONTENT_MANAGER",
  "FLEET_OPERATOR",
  "ANALYST",
  "SUPPORT_VIEWER",
];

function readStoredSession(): SessionState | null {
  const storedSession = window.sessionStorage.getItem(adminSessionStorageKey);

  if (!storedSession) {
    return null;
  }

  try {
    const parsed = JSON.parse(storedSession) as Partial<SessionState>;

    if (
      typeof parsed.accessToken === "string" &&
      typeof parsed.refreshToken === "string" &&
      typeof parsed.accessTokenExpiresAt === "string" &&
      typeof parsed.username === "string"
    ) {
      return {
        userId: typeof parsed.userId === "string" ? parsed.userId : "",
        accessToken: parsed.accessToken,
        refreshToken: parsed.refreshToken,
        accessTokenExpiresAt: parsed.accessTokenExpiresAt,
        username: parsed.username,
        role: isAdminRole(parsed.role) ? parsed.role : "SUPPORT_VIEWER",
        permissions: Array.isArray(parsed.permissions)
          ? parsed.permissions.filter(
              (permission): permission is string => typeof permission === "string",
            )
          : [],
      };
    }
  } catch {
    window.sessionStorage.removeItem(adminSessionStorageKey);
  }

  return null;
}

function storeSession(session: SessionState | null): void {
  if (!session) {
    window.sessionStorage.removeItem(adminSessionStorageKey);
    return;
  }

  window.sessionStorage.setItem(adminSessionStorageKey, JSON.stringify(session));
}

function sessionFromAuthResponse(response: AdminAuthResponse): SessionState {
  return {
    userId: response.data.user.id,
    accessToken: response.data.tokens.accessToken,
    refreshToken: response.data.tokens.refreshToken,
    accessTokenExpiresAt: new Date(
      Date.now() + response.data.tokens.expiresIn * 1000,
    ).toISOString(),
    username: response.data.user.username,
    role: response.data.user.role,
    permissions: response.data.user.permissions,
  };
}

async function apiRequest<TResponse>(
  path: string,
  options: RequestInit & { accessToken?: string } = {},
): Promise<TResponse> {
  const headers = new Headers(options.headers);

  if (options.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }

  if (options.accessToken) {
    headers.set("authorization", `Bearer ${options.accessToken}`);
  }

  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...options,
    headers,
  });

  if (!response.ok) {
    let message = tr("Request failed with {status}.", { status: response.status });

    try {
      const body = (await response.json()) as ApiErrorBody;
      message = body.error?.message ?? body.error?.code ?? message;
    } catch {
      // Keep the status-derived message.
    }

    throw new Error(message);
  }

  return response.json() as Promise<TResponse>;
}

async function fetchHealth(): Promise<HealthResponse> {
  return apiRequest<HealthResponse>("/health");
}

async function loginAdmin(input: { login: string; password: string }): Promise<AdminAuthResponse> {
  return apiRequest<AdminAuthResponse>("/api/v1/admin/auth/login", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

async function refreshAdminSession(refreshToken: string): Promise<AdminAuthResponse> {
  return apiRequest<AdminAuthResponse>("/api/v1/admin/auth/refresh", {
    method: "POST",
    body: JSON.stringify({ refreshToken }),
  });
}

async function logoutAdmin(refreshToken: string): Promise<LogoutResponse> {
  return apiRequest<LogoutResponse>("/api/v1/admin/auth/logout", {
    method: "POST",
    body: JSON.stringify({ refreshToken }),
  });
}

async function changeAdminPassword(input: {
  accessToken: string;
  currentPassword: string;
  newPassword: string;
}): Promise<PasswordChangeResponse> {
  return apiRequest<PasswordChangeResponse>("/api/v1/admin/auth/change-password", {
    accessToken: input.accessToken,
    method: "POST",
    body: JSON.stringify({
      currentPassword: input.currentPassword,
      newPassword: input.newPassword,
    }),
  });
}

async function fetchAdminUsers(accessToken: string): Promise<AdminUserListResponse> {
  return apiRequest<AdminUserListResponse>("/api/v1/admin/users", { accessToken });
}

async function createAdminUser(input: {
  accessToken: string;
  email: string;
  username: string;
  role: AdminRole;
  isActive: boolean;
}): Promise<CreateAdminUserResponse> {
  return apiRequest<CreateAdminUserResponse>("/api/v1/admin/users", {
    accessToken: input.accessToken,
    method: "POST",
    body: JSON.stringify({
      email: input.email,
      username: input.username,
      role: input.role,
      isActive: input.isActive,
    }),
  });
}

async function updateAdminUser(input: {
  accessToken: string;
  adminUserId: string;
  role?: AdminRole;
  isActive?: boolean;
}): Promise<AdminUserResponse> {
  return apiRequest<AdminUserResponse>(`/api/v1/admin/users/${input.adminUserId}`, {
    accessToken: input.accessToken,
    method: "PATCH",
    body: JSON.stringify({
      ...(input.role !== undefined ? { role: input.role } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    }),
  });
}

async function resetAdminPassword(input: {
  accessToken: string;
  adminUserId: string;
}): Promise<ResetAdminPasswordResponse> {
  return apiRequest<ResetAdminPasswordResponse>(
    `/api/v1/admin/users/${input.adminUserId}/reset-password`,
    {
      accessToken: input.accessToken,
      method: "POST",
    },
  );
}

async function fetchDevices(
  accessToken: string,
  filters: DeviceFilters,
): Promise<DeviceListResponse> {
  return apiRequest<DeviceListResponse>(buildDeviceListPath(filters), { accessToken });
}

async function fetchDevice(accessToken: string, deviceId: string): Promise<DeviceResponse> {
  return apiRequest<DeviceResponse>(`/api/v1/admin/devices/${deviceId}`, { accessToken });
}

async function fetchDeviceEnrollments(
  accessToken: string,
  filters: DeviceEnrollmentFilters,
): Promise<DeviceEnrollmentListResponse> {
  return apiRequest<DeviceEnrollmentListResponse>(buildDeviceEnrollmentListPath(filters), {
    accessToken,
  });
}

async function approveDeviceEnrollment(input: {
  accessToken: string;
  enrollmentId: string;
}): Promise<DeviceEnrollmentApprovalResponse> {
  return apiRequest<DeviceEnrollmentApprovalResponse>(
    `/api/v1/admin/device-enrollments/${input.enrollmentId}/approve`,
    {
      accessToken: input.accessToken,
      method: "POST",
    },
  );
}

async function rejectDeviceEnrollment(input: {
  accessToken: string;
  enrollmentId: string;
  reason?: string;
}): Promise<DeviceEnrollmentResponse> {
  return apiRequest<DeviceEnrollmentResponse>(
    `/api/v1/admin/device-enrollments/${input.enrollmentId}/reject`,
    {
      accessToken: input.accessToken,
      method: "POST",
      body: JSON.stringify({
        ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}),
      }),
    },
  );
}

async function updateDevice(input: {
  accessToken: string;
  deviceId: string;
  name?: string | null;
  status?: "OFFLINE" | "DISABLED";
}): Promise<DeviceResponse> {
  return apiRequest<DeviceResponse>(`/api/v1/admin/devices/${input.deviceId}`, {
    accessToken: input.accessToken,
    method: "PATCH",
    body: JSON.stringify({
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.status ? { status: input.status } : {}),
    }),
  });
}

async function revokeDevice(input: {
  accessToken: string;
  deviceId: string;
}): Promise<DeviceResponse> {
  return apiRequest<DeviceResponse>(`/api/v1/admin/devices/${input.deviceId}/revoke`, {
    accessToken: input.accessToken,
    method: "POST",
  });
}

async function deleteDevice(input: {
  accessToken: string;
  deviceId: string;
}): Promise<DeviceResponse> {
  return apiRequest<DeviceResponse>(`/api/v1/admin/devices/${input.deviceId}`, {
    accessToken: input.accessToken,
    method: "DELETE",
  });
}

async function clearRevokedDevices(input: {
  accessToken: string;
}): Promise<ClearRevokedDevicesResponse> {
  return apiRequest<ClearRevokedDevicesResponse>("/api/v1/admin/devices/clear-revoked", {
    accessToken: input.accessToken,
    method: "POST",
  });
}

async function fetchVideos(accessToken: string, filters: VideoFilters): Promise<VideoListResponse> {
  return apiRequest<VideoListResponse>(buildVideoListPath(filters), { accessToken });
}

async function fetchVideo(accessToken: string, videoId: string): Promise<VideoResponse> {
  return apiRequest<VideoResponse>(`/api/v1/admin/videos/${videoId}`, { accessToken });
}

async function updateVideo(input: {
  accessToken: string;
  videoId: string;
  titleEn?: string;
  descriptionEn?: string | null;
  status?: "READY" | "PUBLISHED" | "ARCHIVED";
  autoplayEnabled?: boolean;
  expiresAt?: string | null;
}): Promise<VideoResponse> {
  return apiRequest<VideoResponse>(`/api/v1/admin/videos/${input.videoId}`, {
    accessToken: input.accessToken,
    method: "PATCH",
    body: JSON.stringify({
      ...(input.titleEn !== undefined ? { titleEn: input.titleEn } : {}),
      ...(input.descriptionEn !== undefined ? { descriptionEn: input.descriptionEn } : {}),
      ...(input.status ? { status: input.status } : {}),
      ...(input.autoplayEnabled !== undefined ? { autoplayEnabled: input.autoplayEnabled } : {}),
      ...(input.expiresAt !== undefined ? { expiresAt: input.expiresAt } : {}),
    }),
  });
}

type VideoSchedulesResponse = {
  data: {
    schedules: VideoSchedule[];
  };
};

type VideoScheduleResponse = {
  data: {
    schedule: VideoSchedule;
  };
};

type ReplayVideoResponse = {
  data: {
    broadcast: BroadcastEvent;
  };
};

type BroadcastDeliveryDevice = {
  deviceId: string;
  name: string | null;
  platform: DevicePlatform;
  status: "PLAYED" | "PENDING" | "NOT_REACHED";
  playedAt: string | null;
};

type BroadcastDeliveryResponse = {
  data: {
    broadcast: BroadcastEvent | null;
    devices: BroadcastDeliveryDevice[];
  };
};

async function fetchVideoSchedules(
  accessToken: string,
  videoId: string,
): Promise<VideoSchedulesResponse> {
  return apiRequest<VideoSchedulesResponse>(`/api/v1/admin/videos/${videoId}/schedules`, {
    accessToken,
  });
}

async function createVideoSchedule(input: {
  accessToken: string;
  videoId: string;
  daysOfWeek: number[];
  timeOfDay: string;
}): Promise<VideoScheduleResponse> {
  return apiRequest<VideoScheduleResponse>(`/api/v1/admin/videos/${input.videoId}/schedules`, {
    accessToken: input.accessToken,
    method: "POST",
    body: JSON.stringify({
      daysOfWeek: input.daysOfWeek,
      timeOfDay: input.timeOfDay,
    }),
  });
}

async function deleteVideoSchedule(input: {
  accessToken: string;
  videoId: string;
  scheduleId: string;
}): Promise<VideoSchedulesResponse> {
  return apiRequest<VideoSchedulesResponse>(
    `/api/v1/admin/videos/${input.videoId}/schedules/${input.scheduleId}`,
    {
      accessToken: input.accessToken,
      method: "DELETE",
    },
  );
}

async function replayVideo(input: {
  accessToken: string;
  videoId: string;
}): Promise<ReplayVideoResponse> {
  return apiRequest<ReplayVideoResponse>(`/api/v1/admin/videos/${input.videoId}/replay`, {
    accessToken: input.accessToken,
    method: "POST",
  });
}

async function fetchBroadcastDelivery(
  accessToken: string,
  videoId: string,
): Promise<BroadcastDeliveryResponse> {
  return apiRequest<BroadcastDeliveryResponse>(`/api/v1/admin/videos/${videoId}/broadcast-delivery`, {
    accessToken,
  });
}

async function deleteVideo(input: {
  accessToken: string;
  videoId: string;
}): Promise<VideoResponse> {
  return apiRequest<VideoResponse>(`/api/v1/admin/videos/${input.videoId}`, {
    accessToken: input.accessToken,
    method: "DELETE",
  });
}

async function retryVideoProcessing(input: {
  accessToken: string;
  videoId: string;
}): Promise<VideoResponse> {
  return apiRequest<VideoResponse>(`/api/v1/admin/videos/${input.videoId}/retry-processing`, {
    accessToken: input.accessToken,
    method: "POST",
  });
}

async function fetchVideoThumbnails(
  accessToken: string,
  videoId: string,
): Promise<VideoThumbnailsResponse> {
  return apiRequest<VideoThumbnailsResponse>(`/api/v1/admin/videos/${videoId}/thumbnails`, {
    accessToken,
  });
}

async function uploadVideoThumbnail(input: {
  accessToken: string;
  videoId: string;
  file: File;
}): Promise<VideoThumbnailResponse> {
  return apiRequest<VideoThumbnailResponse>(`/api/v1/admin/videos/${input.videoId}/thumbnail`, {
    accessToken: input.accessToken,
    method: "POST",
    headers: { "content-type": input.file.type },
    body: input.file,
  });
}

async function deleteVideoThumbnail(input: {
  accessToken: string;
  videoId: string;
  thumbnailId: string;
}): Promise<VideoThumbnailsResponse> {
  return apiRequest<VideoThumbnailsResponse>(
    `/api/v1/admin/videos/${input.videoId}/thumbnails/${input.thumbnailId}`,
    {
      accessToken: input.accessToken,
      method: "DELETE",
    },
  );
}

async function fetchVideoThumbnailImageUrl(input: {
  accessToken: string;
  videoId: string;
  thumbnailId: string;
}): Promise<string> {
  const response = await fetch(
    `${apiBaseUrl}/api/v1/admin/videos/${input.videoId}/thumbnails/${input.thumbnailId}/image`,
    {
      headers: { authorization: `Bearer ${input.accessToken}` },
    },
  );

  if (!response.ok) {
    throw new Error(tr("Thumbnail preview failed with {status}.", { status: response.status }));
  }

  return URL.createObjectURL(await response.blob());
}

async function uploadVideo(input: {
  accessToken: string;
  title: string;
  description: string;
  file: File;
  onProgress?: (progress: UploadProgress) => void;
}): Promise<UploadStatusResponse> {
  input.onProgress?.({ phase: "hashing", uploadedBytes: 0, totalBytes: input.file.size });
  const checksumSha256 = await calculateFileSha256(input.file);
  const createResponse = await apiRequest<CreateUploadResponse>("/api/v1/admin/uploads", {
    accessToken: input.accessToken,
    method: "POST",
    body: JSON.stringify(
      buildCreateUploadPayload({
        title: input.title,
        description: input.description,
        file: input.file,
        checksumSha256,
      }),
    ),
  });
  const uploadId = createResponse.data.upload.id;

  try {
    if (createResponse.data.multipart) {
      await uploadFileInParts({
        accessToken: input.accessToken,
        uploadId,
        file: input.file,
        partSizeBytes: createResponse.data.multipart.partSizeBytes,
        partCount: createResponse.data.multipart.partCount,
        onProgress: input.onProgress,
      });
    } else if (createResponse.data.authorization) {
      const uploadAuthorization = createResponse.data.authorization;
      input.onProgress?.({ phase: "uploading", uploadedBytes: 0, totalBytes: input.file.size });
      const uploadResponse = await fetch(uploadAuthorization.url, {
        method: uploadAuthorization.method,
        headers: mergeUploadAuthorizationHeaders(uploadAuthorization.headers),
        body: input.file,
      });

      if (!uploadResponse.ok) {
        throw new Error(
          tr("Object upload failed with {status}.", { status: uploadResponse.status }),
        );
      }
    } else {
      throw new Error(tr("Upload session returned no usable upload authorization."));
    }

    input.onProgress?.({
      phase: "finalizing",
      uploadedBytes: input.file.size,
      totalBytes: input.file.size,
    });

    return await apiRequest<UploadStatusResponse>(`/api/v1/admin/uploads/${uploadId}/complete`, {
      accessToken: input.accessToken,
      method: "POST",
      body: JSON.stringify({
        sourceSizeBytes: input.file.size.toString(),
        sourceChecksumSha256: checksumSha256,
      }),
    });
  } catch (error) {
    await apiRequest(`/api/v1/admin/uploads/${uploadId}/abort`, {
      accessToken: input.accessToken,
      method: "POST",
    }).catch(() => {
      // The abandoned-upload cleanup sweep removes sessions this abort could not reach.
    });
    throw error;
  }
}

type UploadProgress = {
  phase: "hashing" | "uploading" | "finalizing";
  uploadedBytes: number;
  totalBytes: number;
};

const uploadPartBatchSize = 10;
const uploadPartAttempts = 3;

async function uploadFileInParts(input: {
  accessToken: string;
  uploadId: string;
  file: File;
  partSizeBytes: number;
  partCount: number;
  onProgress?: (progress: UploadProgress) => void;
}): Promise<void> {
  let uploadedBytes = 0;

  const reportProgress = (): void => {
    input.onProgress?.({
      phase: "uploading",
      uploadedBytes,
      totalBytes: input.file.size,
    });
  };

  reportProgress();

  for (
    let batchStartPart = 1;
    batchStartPart <= input.partCount;
    batchStartPart += uploadPartBatchSize
  ) {
    const partNumbers = Array.from(
      { length: Math.min(uploadPartBatchSize, input.partCount - batchStartPart + 1) },
      (_, index) => batchStartPart + index,
    );
    const authorizations = await apiRequest<UploadPartAuthorizationsResponse>(
      `/api/v1/admin/uploads/${input.uploadId}/parts`,
      {
        accessToken: input.accessToken,
        method: "POST",
        body: JSON.stringify({ partNumbers }),
      },
    );

    for (const part of authorizations.data.parts) {
      const startByte = (part.partNumber - 1) * input.partSizeBytes;
      const chunk = input.file.slice(
        startByte,
        Math.min(startByte + input.partSizeBytes, input.file.size),
      );

      await uploadPartWithRetry(part.url, chunk, part.partNumber);
      uploadedBytes += chunk.size;
      reportProgress();
    }
  }
}

async function uploadPartWithRetry(url: string, chunk: Blob, partNumber: number): Promise<void> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= uploadPartAttempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        method: "PUT",
        body: chunk,
      });

      if (response.ok) {
        return;
      }

      lastError = new Error(`Upload part ${partNumber} failed with ${response.status}.`);
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error(`Upload part ${partNumber} failed after ${uploadPartAttempts} attempts.`);
}

const hashChunkSizeBytes = 32 * 1024 * 1024;

async function calculateFileSha256(file: File): Promise<string> {
  // Streamed hashing keeps memory flat for multi-gigabyte originals.
  const hasher = await createSHA256();
  hasher.init();

  for (let offset = 0; offset < file.size; offset += hashChunkSizeBytes) {
    const chunk = await file.slice(offset, offset + hashChunkSizeBytes).arrayBuffer();
    hasher.update(new Uint8Array(chunk));
  }

  return hasher.digest("hex");
}

async function fetchAnalytics(
  accessToken: string,
  filters: AnalyticsFilters,
): Promise<AnalyticsOverviewResponse> {
  return apiRequest<AnalyticsOverviewResponse>(buildAnalyticsPath(filters), { accessToken });
}

type AnalyticsErrorOverviewResponse = {
  data: {
    errors: AnalyticsErrorOverview;
  };
};

async function fetchAnalyticsErrors(
  accessToken: string,
  filters: AnalyticsFilters,
): Promise<AnalyticsErrorOverviewResponse> {
  return apiRequest<AnalyticsErrorOverviewResponse>(buildAnalyticsErrorsPath(filters), {
    accessToken,
  });
}

async function downloadAnalyticsCsv(input: {
  accessToken: string;
  filters: AnalyticsFilters;
}): Promise<void> {
  const response = await fetch(`${apiBaseUrl}${buildAnalyticsExportPath(input.filters)}`, {
    headers: {
      authorization: `Bearer ${input.accessToken}`,
    },
  });

  if (!response.ok) {
    throw new Error(tr("Analytics export failed with {status}.", { status: response.status }));
  }

  const blob = await response.blob();
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  const contentDisposition = response.headers.get("content-disposition");
  const filename =
    contentDisposition?.match(/filename="([^"]+)"/)?.[1] ?? "mediagrid-playback-sessions.csv";

  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
}


type ToastTone = "success" | "error";

type ToastItem = {
  id: number;
  message: string;
  tone: ToastTone;
  leaving: boolean;
};

const TOAST_EXIT_MS = 180;
const TOAST_DURATION_MS: Record<ToastTone, number> = {
  success: 4000,
  error: 6000,
};

const ToastContext = React.createContext<(message: string, tone?: ToastTone) => void>(() => {});

/** Returns a `showToast(message, tone?)` function; tone defaults to success. */
function useToast(): (message: string, tone?: ToastTone) => void {
  return React.useContext(ToastContext);
}

function ToastIcon({ tone }: { tone: ToastTone }) {
  if (tone === "error") {
    return (
      <svg aria-hidden="true" className="toastIcon" fill="none" height="18" viewBox="0 0 20 20" width="18">
        <circle cx="10" cy="10" fill="currentColor" opacity="0.16" r="10" />
        <path d="M10 5.5v5" stroke="currentColor" strokeLinecap="round" strokeWidth="1.6" />
        <circle cx="10" cy="13.6" fill="currentColor" r="1" />
      </svg>
    );
  }

  return (
    <svg aria-hidden="true" className="toastIcon" fill="none" height="18" viewBox="0 0 20 20" width="18">
      <circle cx="10" cy="10" fill="currentColor" opacity="0.16" r="10" />
      <path
        d="M6.2 10.3l2.4 2.4 5.2-5.2"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.6"
      />
    </svg>
  );
}

function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextIdRef = React.useRef(0);
  const timersRef = React.useRef(new Map<number, number[]>());

  const removeToast = React.useCallback((id: number) => {
    timersRef.current.delete(id);
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const startExit = React.useCallback(
    (id: number) => {
      setToasts((current) =>
        current.map((toast) => (toast.id === id ? { ...toast, leaving: true } : toast)),
      );
      const removeTimer = window.setTimeout(() => removeToast(id), TOAST_EXIT_MS);
      timersRef.current.set(id, [removeTimer]);
    },
    [removeToast],
  );

  const dismissToast = React.useCallback(
    (id: number) => {
      for (const timer of timersRef.current.get(id) ?? []) {
        window.clearTimeout(timer);
      }
      startExit(id);
    },
    [startExit],
  );

  const showToast = React.useCallback(
    (message: string, tone: ToastTone = "success"): void => {
      nextIdRef.current += 1;
      const id = nextIdRef.current;
      setToasts((current) => [...current, { id, message, tone, leaving: false }]);
      const exitTimer = window.setTimeout(() => startExit(id), TOAST_DURATION_MS[tone] - TOAST_EXIT_MS);
      timersRef.current.set(id, [exitTimer]);
    },
    [startExit],
  );

  return (
    <ToastContext.Provider value={showToast}>
      {children}
      <div aria-live="polite" className="toastStack" role="status">
        {toasts.map((toast) => (
          <div
            className={`toast toast-${toast.tone}`}
            data-leaving={toast.leaving ? "true" : undefined}
            key={toast.id}
          >
            <ToastIcon tone={toast.tone} />
            <p className="toastMessage">{toast.message}</p>
            <button
              aria-label={tr("Dismiss notification")}
              className="toastDismiss"
              onClick={() => dismissToast(toast.id)}
              type="button"
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

function AdminApp() {
  const [session, setSession] = useState<SessionState | null>(() => readStoredSession());
  const [language, setLanguageState] = useState<Language>(() => getLanguage());
  const navigate = useNavigate();
  const lastActivityAtRef = React.useRef(Date.now());

  const handleLanguageChange = React.useCallback((next: Language): void => {
    setLanguage(next);
    setLanguageState(next);
  }, []);

  const handleSessionChange = React.useCallback(
    (nextSession: SessionState | null): void => {
      storeSession(nextSession);
      setSession(nextSession);

      if (!nextSession) {
        queryClient.clear();
        navigate("/", { replace: true });
      }
    },
    [navigate],
  );

  const handleSignOut = React.useCallback((): void => {
    const refreshToken = session?.refreshToken;
    handleSessionChange(null);

    if (refreshToken) {
      void logoutAdmin(refreshToken).catch(() => {
        // Local sign-out has already cleared the browser session.
      });
    }
  }, [handleSessionChange, session]);

  React.useEffect(() => {
    if (!session) {
      return;
    }

    const expiresAtMs = Date.parse(session.accessTokenExpiresAt);

    if (!Number.isFinite(expiresAtMs)) {
      handleSessionChange(null);
      return;
    }

    const refreshDelayMs = Math.max(expiresAtMs - Date.now() - 60_000, 0);
    const refreshTimer = window.setTimeout(() => {
      void refreshAdminSession(session.refreshToken)
        .then((response) => handleSessionChange(sessionFromAuthResponse(response)))
        .catch(() => handleSessionChange(null));
    }, refreshDelayMs);

    return () => window.clearTimeout(refreshTimer);
  }, [handleSessionChange, session]);

  React.useEffect(() => {
    const recordActivity = (): void => {
      lastActivityAtRef.current = Date.now();
    };
    const activityEvents = ["pointerdown", "keydown", "wheel", "touchstart"] as const;

    for (const eventName of activityEvents) {
      window.addEventListener(eventName, recordActivity, { passive: true });
    }

    return () => {
      for (const eventName of activityEvents) {
        window.removeEventListener(eventName, recordActivity);
      }
    };
  }, []);

  React.useEffect(() => {
    if (!session) {
      return;
    }

    const idleTimer = window.setInterval(() => {
      if (Date.now() - lastActivityAtRef.current >= adminIdleTimeoutMs) {
        handleSignOut();
      }
    }, 30_000);

    return () => window.clearInterval(idleTimer);
  }, [handleSignOut, session]);

  // Remount on language change so every tr() call re-evaluates.
  if (!session) {
    return (
      <React.Fragment key={language}>
        <LoginScreen
          language={language}
          onAuthenticated={handleSessionChange}
          onLanguageChange={handleLanguageChange}
        />
      </React.Fragment>
    );
  }

  return (
    <React.Fragment key={language}>
      <DashboardShell
        language={language}
        onLanguageChange={handleLanguageChange}
        onSignOut={handleSignOut}
        session={session}
      />
    </React.Fragment>
  );
}

function LanguageSwitcher({
  language,
  onChange,
}: {
  language: Language;
  onChange: (language: Language) => void;
}) {
  return (
    <div aria-label="Language" className="languageSwitcher" role="group">
      {languages.map((option) => (
        <button
          key={option}
          className={option === language ? "langButton activeLangButton" : "langButton"}
          onClick={() => onChange(option)}
          type="button"
        >
          {option.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

function BrandMark({ className }: { className?: string }) {
  return (
    <div className={className ? `brand ${className}` : "brand"}>
      <svg aria-hidden="true" width="32" height="32" viewBox="0 0 26 26">
        <rect
          x="1"
          y="1"
          width="24"
          height="24"
          rx="7"
          fill="var(--accent-tint-strong)"
          stroke="var(--accent)"
          strokeWidth="1.5"
        />
        <rect x="6" y="6" width="6" height="6" rx="1.6" fill="var(--accent)" />
        <rect x="14" y="6" width="6" height="6" rx="1.6" fill="var(--accent)" opacity="0.45" />
        <rect x="6" y="14" width="6" height="6" rx="1.6" fill="var(--accent)" opacity="0.45" />
        <rect x="14" y="14" width="6" height="6" rx="1.6" fill="var(--accent)" />
      </svg>
      <span className="brandText">
        <span className="brandName">MediaGrid</span>
        <span className="brandTag">CONTROL</span>
      </span>
    </div>
  );
}

function LoginScreen({
  language,
  onAuthenticated,
  onLanguageChange,
}: {
  language: Language;
  onAuthenticated: (session: SessionState) => void;
  onLanguageChange: (language: Language) => void;
}) {
  const [login, setLogin] = useState("admin");
  const [password, setPassword] = useState("");
  const loginMutation = useMutation({
    mutationFn: loginAdmin,
    onSuccess(response) {
      onAuthenticated(sessionFromAuthResponse(response));
    },
  });

  return (
    <main className="loginShell">
      <form
        className="loginPanel"
        onSubmit={(event) => {
          event.preventDefault();
          loginMutation.mutate({ login, password });
        }}
      >
        <div>
          <BrandMark className="loginBrand" />
          <h1>{tr("Sign in to your workspace")}</h1>
          <p>{tr("Private enterprise administration panel for the television fleet.")}</p>
        </div>
        <label>
          {tr("Login")}
          <input
            value={login}
            onChange={(event) => setLogin(event.target.value)}
            autoComplete="username"
          />
        </label>
        <label>
          {tr("Password")}
          <input
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            type="password"
            autoComplete="current-password"
          />
        </label>
        {loginMutation.isError ? <p className="formError">{loginMutation.error.message}</p> : null}
        <button
          className="primaryButton"
          type="submit"
          disabled={loginMutation.isPending || !login || !password}
        >
          {loginMutation.isPending ? tr("Signing in") : tr("Sign in")}
        </button>
        <LanguageSwitcher language={language} onChange={onLanguageChange} />
      </form>
    </main>
  );
}

function DashboardShell({
  language,
  onLanguageChange,
  onSignOut,
  session,
}: {
  language: Language;
  onLanguageChange: (language: Language) => void;
  onSignOut: () => void;
  session: SessionState;
}) {
  const location = useLocation();
  const activePath = location.pathname === "/" ? "/devices" : location.pathname;
  const canManageAdmins = hasPermission(session, "ADMIN_SECURITY_MANAGE");

  return (
    <main className="appShell">
      <aside className="sidebar">
        <BrandMark />
        <nav aria-label={tr("Primary")}>
          <Link aria-current={activePath === "/devices" ? "page" : undefined} to="/devices">
            {tr("Devices")}
          </Link>
          <Link aria-current={activePath === "/videos" ? "page" : undefined} to="/videos">
            {tr("Videos")}
          </Link>
          <Link aria-current={activePath === "/analytics" ? "page" : undefined} to="/analytics">
            {tr("Analytics")}
          </Link>
          {canManageAdmins ? (
            <Link aria-current={activePath === "/admins" ? "page" : undefined} to="/admins">
              {tr("Admins")}
            </Link>
          ) : null}
          <Link aria-current={activePath === "/account" ? "page" : undefined} to="/account">
            {tr("Account")}
          </Link>
        </nav>
        <div className="sidebarFooter">
          <LanguageSwitcher language={language} onChange={onLanguageChange} />
          <span>
            {tr("Signed in as {name}", { name: session.username })}
            <small>{tr(formatAdminRole(session.role))}</small>
          </span>
          <button className="linkButton" onClick={onSignOut} type="button">
            {tr("Sign out")}
          </button>
        </div>
      </aside>
      <section className="content">
        {activePath === "/account" ? (
          <AccountPage session={session} onPasswordChanged={onSignOut} />
        ) : activePath === "/admins" && canManageAdmins ? (
          <AdminUsersPage session={session} />
        ) : activePath === "/analytics" ? (
          <AnalyticsPage session={session} />
        ) : activePath === "/videos" ? (
          <MediaLibraryPage session={session} />
        ) : (
          <DeviceManagementPage session={session} />
        )}
      </section>
    </main>
  );
}

function AccountPage({
  session,
  onPasswordChanged,
}: {
  session: SessionState;
  onPasswordChanged: () => void;
}) {
  const [draft, setDraft] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });
  const changeMutation = useMutation({
    mutationFn: changeAdminPassword,
    onSuccess() {
      onPasswordChanged();
    },
  });
  const passwordsMatch = draft.newPassword === draft.confirmPassword;
  const canSubmit =
    draft.currentPassword.length > 0 && draft.newPassword.length >= 12 && passwordsMatch;

  return (
    <>
      <header className="pageHeader">
        <div>
          <p>{tr("Account security")}</p>
          <h1>{tr("Account")}</h1>
        </div>
      </header>

      <section className="accountPanel">
        <div className="panelHeader">
          <h2>{tr("Change password")}</h2>
        </div>
        <form
          className="accountPasswordForm"
          onSubmit={(event) => {
            event.preventDefault();
            changeMutation.mutate({
              accessToken: session.accessToken,
              currentPassword: draft.currentPassword,
              newPassword: draft.newPassword,
            });
          }}
        >
          <label>
            {tr("Current password")}
            <input
              autoComplete="current-password"
              type="password"
              value={draft.currentPassword}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  currentPassword: event.target.value,
                }))
              }
            />
          </label>
          <label>
            {tr("New password")}
            <input
              autoComplete="new-password"
              type="password"
              value={draft.newPassword}
              onChange={(event) =>
                setDraft((current) => ({ ...current, newPassword: event.target.value }))
              }
            />
          </label>
          <label>
            {tr("Confirm new password")}
            <input
              autoComplete="new-password"
              type="password"
              value={draft.confirmPassword}
              onChange={(event) =>
                setDraft((current) => ({ ...current, confirmPassword: event.target.value }))
              }
            />
          </label>
          {!passwordsMatch ? (
            <p className="formError">{tr("New passwords do not match.")}</p>
          ) : null}
          {changeMutation.isError ? (
            <p className="formError">{changeMutation.error.message}</p>
          ) : null}
          <p className="mutedNote">
            {tr(
              "Changing your password revokes active administrator sessions and signs this browser out.",
            )}
          </p>
          <button
            className="primaryButton"
            disabled={!canSubmit || changeMutation.isPending}
            type="submit"
          >
            {changeMutation.isPending ? tr("Changing") : tr("Change password")}
          </button>
        </form>
      </section>
    </>
  );
}

function AdminUsersPage({ session }: { session: SessionState }) {
  const client = useQueryClient();
  const [createDraft, setCreateDraft] = useState({
    email: "",
    username: "",
    role: "SUPPORT_VIEWER" as AdminRole,
    isActive: true,
  });
  const [createdCredential, setCreatedCredential] = useState<{
    admin: ManagedAdminUser;
    temporaryPassword: string;
  } | null>(null);
  const admins = useQuery({
    queryKey: ["admin-users"],
    queryFn: () => fetchAdminUsers(session.accessToken),
  });
  const createMutation = useMutation({
    mutationFn: createAdminUser,
    onSuccess(response) {
      setCreatedCredential(response.data);
      setCreateDraft({
        email: "",
        username: "",
        role: "SUPPORT_VIEWER",
        isActive: true,
      });
      client.setQueryData<AdminUserListResponse>(["admin-users"], (current) => {
        if (!current) {
          return {
            data: {
              admins: [response.data.admin],
            },
          };
        }

        return {
          data: {
            admins: current.data.admins.some((admin) => admin.id === response.data.admin.id)
              ? current.data.admins
              : [...current.data.admins, response.data.admin],
          },
        };
      });
    },
  });
  const updateMutation = useMutation({
    mutationFn: updateAdminUser,
    onSuccess(response) {
      client.setQueryData<AdminUserListResponse>(["admin-users"], (current) => {
        if (!current) {
          return current;
        }

        return {
          data: {
            admins: current.data.admins.map((admin) =>
              admin.id === response.data.admin.id ? response.data.admin : admin,
            ),
          },
        };
      });
    },
  });
  const resetMutation = useMutation({
    mutationFn: resetAdminPassword,
    onSuccess(response) {
      setCreatedCredential({
        admin: response.data.admin,
        temporaryPassword: response.data.temporaryPassword,
      });
      client.setQueryData<AdminUserListResponse>(["admin-users"], (current) => {
        if (!current) {
          return current;
        }

        return {
          data: {
            admins: current.data.admins.map((admin) =>
              admin.id === response.data.admin.id ? response.data.admin : admin,
            ),
          },
        };
      });
    },
  });
  const adminRows = admins.data?.data.admins ?? [];
  const activeAdmins = adminRows.filter((admin) => admin.isActive).length;
  const pendingAdminId = updateMutation.variables?.adminUserId ?? null;
  const pendingPasswordResetId = resetMutation.variables?.adminUserId ?? null;
  const canCreateAdmin =
    createDraft.email.trim().length > 0 && createDraft.username.trim().length > 0;

  return (
    <>
      <header className="pageHeader">
        <div>
          <p>{tr("Security operations")}</p>
          <h1>{tr("Administrators")}</h1>
        </div>
      </header>

      <section className="metricStrip" aria-label={tr("Administrator summary")}>
        <Metric label={tr("Total")} value={adminRows.length} />
        <Metric label={tr("Active")} value={activeAdmins} />
        <Metric label={tr("Inactive")} value={adminRows.length - activeAdmins} />
        <Metric label={tr("Roles")} value={new Set(adminRows.map((admin) => admin.role)).size} />
        <Metric
          label={tr("Security admins")}
          value={
            adminRows.filter((admin) => admin.permissions.includes("ADMIN_SECURITY_MANAGE")).length
          }
        />
      </section>

      <section className="adminUsersPanel">
        <div className="panelHeader adminUsersHeader">
          <div>
            <h2>{tr("Admin accounts")}</h2>
            <p>
              {tr(
                "Role and active-state changes are audited. Self role and active-state edits are blocked.",
              )}
            </p>
          </div>
          <span>{admins.isFetching ? tr("Refreshing") : tr("Current")}</span>
        </div>
        <form
          className="adminCreateForm"
          onSubmit={(event) => {
            event.preventDefault();
            setCreatedCredential(null);
            createMutation.mutate({
              accessToken: session.accessToken,
              email: createDraft.email,
              username: createDraft.username,
              role: createDraft.role,
              isActive: createDraft.isActive,
            });
          }}
        >
          <div>
            <h3>{tr("Create administrator")}</h3>
            <p>{tr("Creates an account and returns a one-time temporary password.")}</p>
          </div>
          <label>
            {tr("Email")}
            <input
              autoComplete="off"
              type="email"
              value={createDraft.email}
              onChange={(event) =>
                setCreateDraft((current) => ({ ...current, email: event.target.value }))
              }
            />
          </label>
          <label>
            {tr("Username")}
            <input
              autoComplete="off"
              value={createDraft.username}
              onChange={(event) =>
                setCreateDraft((current) => ({ ...current, username: event.target.value }))
              }
            />
          </label>
          <label>
            {tr("Role")}
            <select
              value={createDraft.role}
              onChange={(event) =>
                setCreateDraft((current) => ({
                  ...current,
                  role: event.target.value as AdminRole,
                }))
              }
            >
              {adminRoles.map((role) => (
                <option key={role} value={role}>
                  {tr(formatAdminRole(role))}
                </option>
              ))}
            </select>
          </label>
          <label className="checkboxLabel">
            <input
              checked={createDraft.isActive}
              onChange={(event) =>
                setCreateDraft((current) => ({ ...current, isActive: event.target.checked }))
              }
              type="checkbox"
            />
            {tr("Active")}
          </label>
          <button
            className="primaryButton"
            disabled={!canCreateAdmin || createMutation.isPending}
            type="submit"
          >
            {createMutation.isPending ? tr("Creating") : tr("Create administrator")}
          </button>
        </form>
        {createdCredential ? (
          <div className="temporaryPasswordNotice">
            <div>
              <strong>
                {tr("{name} temporary password", { name: createdCredential.admin.username })}
              </strong>
              <code>{createdCredential.temporaryPassword}</code>
            </div>
            <button
              className="secondaryButton compactButton"
              onClick={() =>
                void navigator.clipboard.writeText(createdCredential.temporaryPassword)
              }
              type="button"
            >
              {tr("Copy")}
            </button>
          </div>
        ) : null}
        {createMutation.isError ? (
          <p className="formError adminFormError">{createMutation.error.message}</p>
        ) : null}
        {admins.isError ? (
          <div className="tableState errorState">{admins.error.message}</div>
        ) : admins.isLoading ? (
          <div className="tableState">{tr("Loading administrators")}</div>
        ) : adminRows.length === 0 ? (
          <div className="tableState">{tr("No administrator accounts are available.")}</div>
        ) : (
          <div className="tableScroller">
            <table className="adminUsersTable">
              <thead>
                <tr>
                  <th>{tr("Administrator")}</th>
                  <th>{tr("Role")}</th>
                  <th>{tr("Status")}</th>
                  <th>{tr("Permissions")}</th>
                  <th>{tr("Password")}</th>
                  <th>{tr("Last login")}</th>
                  <th>{tr("Updated")}</th>
                </tr>
              </thead>
              <tbody>
                {adminRows.map((admin) => {
                  const isSelf = admin.id === session.userId;
                  const isPending = updateMutation.isPending && pendingAdminId === admin.id;
                  const isResetting =
                    resetMutation.isPending && pendingPasswordResetId === admin.id;

                  return (
                    <tr key={admin.id}>
                      <td>
                        <strong>{admin.username}</strong>
                        <span className="subtleCell">{admin.email}</span>
                        {isSelf ? (
                          <span className="subtleCell">{tr("Current session")}</span>
                        ) : null}
                      </td>
                      <td>
                        <select
                          className="adminRoleSelect"
                          disabled={isSelf || isPending}
                          value={admin.role}
                          onChange={(event) =>
                            updateMutation.mutate({
                              accessToken: session.accessToken,
                              adminUserId: admin.id,
                              role: event.target.value as AdminRole,
                            })
                          }
                        >
                          {adminRoles.map((role) => (
                            <option key={role} value={role}>
                              {tr(formatAdminRole(role))}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <button
                          className={
                            admin.isActive
                              ? "secondaryButton compactButton"
                              : "dangerButton compactButton"
                          }
                          disabled={isSelf || isPending}
                          onClick={() =>
                            updateMutation.mutate({
                              accessToken: session.accessToken,
                              adminUserId: admin.id,
                              isActive: !admin.isActive,
                            })
                          }
                          type="button"
                        >
                          {isPending
                            ? tr("Saving")
                            : admin.isActive
                              ? tr("Active")
                              : tr("Inactive")}
                        </button>
                      </td>
                      <td>
                        <span className="subtleCell">
                          {admin.permissions.length} permission
                          {admin.permissions.length === 1 ? "" : "s"}
                        </span>
                      </td>
                      <td>
                        <button
                          className="secondaryButton compactButton"
                          disabled={isSelf || isResetting}
                          onClick={() => {
                            setCreatedCredential(null);
                            resetMutation.mutate({
                              accessToken: session.accessToken,
                              adminUserId: admin.id,
                            });
                          }}
                          type="button"
                        >
                          {isResetting ? tr("Resetting") : isSelf ? tr("Use Account") : tr("Reset")}
                        </button>
                      </td>
                      <td>{formatDateTime(admin.lastLoginAt)}</td>
                      <td>{formatDateTime(admin.updatedAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {updateMutation.isError ? <p className="formError">{updateMutation.error.message}</p> : null}
      {resetMutation.isError ? <p className="formError">{resetMutation.error.message}</p> : null}
    </>
  );
}

function AnalyticsPage({ session }: { session: SessionState }) {
  const [filters, setFilters] = useState<AnalyticsFilters>(defaultAnalyticsFilters);
  const [tab, setTab] = useState<"overview" | "errors">("overview");
  const analytics = useQuery({
    queryKey: ["admin-analytics", filters],
    queryFn: () => fetchAnalytics(session.accessToken, filters),
    enabled: tab === "overview",
  });
  const errorAnalytics = useQuery({
    queryKey: ["admin-analytics-errors", filters],
    queryFn: () => fetchAnalyticsErrors(session.accessToken, filters),
    enabled: tab === "errors",
  });
  const overview = analytics.data?.data.analytics ?? null;
  const errorOverview = errorAnalytics.data?.data.errors ?? null;

  const exportMutation = useMutation({
    mutationFn: downloadAnalyticsCsv,
  });

  const devices = useQuery({
    queryKey: ["devices-all"],
    queryFn: () => fetchDevices(session.accessToken, defaultFilters),
  });
  const videos = useQuery({
    queryKey: ["videos-all"],
    queryFn: () => fetchVideos(session.accessToken, defaultVideoFilters),
  });

  return (
    <>
      <header className="pageHeader">
        <div>
          <p>{tr("Playback intelligence")}</p>
          <h1>{tr("Analytics")}</h1>
        </div>
        <nav className="subTabs" aria-label={tr("Analytics tabs")}>
          <button
            className={`subTab${tab === "overview" ? " activeSubTab" : ""}`}
            onClick={() => setTab("overview")}
            type="button"
          >
            {tr("Overview")}
          </button>
          <button
            className={`subTab${tab === "errors" ? " activeSubTab" : ""}`}
            onClick={() => setTab("errors")}
            type="button"
          >
            {tr("Errors")}
          </button>
        </nav>
      </header>

      <AnalyticsFiltersBar
        filters={filters}
        isLoading={tab === "overview" ? analytics.isFetching : errorAnalytics.isFetching}
        isExporting={exportMutation.isPending}
        devices={devices.data?.data.devices ?? null}
        videos={videos.data?.data.videos ?? null}
        onChange={setFilters}
        onExport={() => exportMutation.mutate({ accessToken: session.accessToken, filters })}
      />
      {exportMutation.isError ? <p className="formError">{exportMutation.error.message}</p> : null}

      {tab === "overview" ? (
        analytics.isError ? (
          <div className="tableState errorState">{analytics.error.message}</div>
        ) : analytics.isLoading || !overview ? (
          <div className="tableState">{tr("Loading analytics")}</div>
        ) : (
          <>
            <section className="metricStrip" aria-label={tr("Playback analytics summary")}>
              <Metric label={tr("Sessions")} value={overview.summary.totalSessions} />
              <Metric label={tr("Views")} value={overview.summary.totalViews} />
              <Metric label={tr("Completions")} value={overview.summary.completedSessions} />
              <Metric label={tr("Devices")} value={overview.summary.uniqueDevices} />
              <Metric label={tr("Events")} value={overview.summary.totalEvents} />
            </section>

            <section className="analyticsOverviewGrid">
              <AnalyticsSummaryPanel overview={overview} />
              <AnalyticsEventPanel events={overview.eventCounts} />
            </section>

            <section className="analyticsTables">
              <AnalyticsTopVideosTable videos={overview.topVideos} />
              <AnalyticsTopDevicesTable devices={overview.topDevices} />
            </section>

            <AnalyticsRecentSessionsTable sessions={overview.recentSessions} />
          </>
        )
      ) : errorAnalytics.isError ? (
        <div className="tableState errorState">{errorAnalytics.error.message}</div>
      ) : errorAnalytics.isLoading || !errorOverview ? (
        <div className="tableState">{tr("Loading error analytics")}</div>
      ) : (
        <>
          <section className="metricStrip" aria-label={tr("Error analytics summary")}>
            <Metric label={tr("Total errors")} value={errorOverview.summary.totalErrors} />
            <Metric label={tr("Devices with errors")} value={errorOverview.summary.uniqueDevices} />
            <Metric label={tr("Resolved")} value={errorOverview.summary.resolvedCount} />
            <Metric label={tr("Unresolved")} value={errorOverview.summary.unresolvedCount} />
          </section>

          <section className="analyticsOverviewGrid">
            <AnalyticsErrorSeverityPanel severities={errorOverview.summary.bySeverity} />
            <AnalyticsErrorTrendPanel trend={errorOverview.errorTrend} />
          </section>

          <section className="analyticsTables">
            <AnalyticsTopErrorCodesTable codes={errorOverview.topErrorCodes} />
          </section>

          <AnalyticsRecentErrorsTable errors={errorOverview.recentErrors} />
        </>
      )}
    </>
  );
}

function AnalyticsFiltersBar({
  filters,
  isExporting,
  isLoading,
  devices,
  videos,
  onChange,
  onExport,
}: {
  filters: AnalyticsFilters;
  isExporting: boolean;
  isLoading: boolean;
  devices: AdminDevice[] | null;
  videos: AdminVideo[] | null;
  onChange: (filters: AnalyticsFilters) => void;
  onExport: () => void;
}) {
  return (
    <div className="filtersBar analyticsFiltersBar">
      <label>
        {tr("Range")}
        <select
          value={filters.preset}
          onChange={(event) =>
            onChange({ ...filters, preset: event.target.value as AnalyticsRangePreset })
          }
        >
          <option value="24H">{tr("Last 24 hours")}</option>
          <option value="7D">{tr("Last 7 days")}</option>
          <option value="30D">{tr("Last 30 days")}</option>
        </select>
      </label>
      <label>
        {tr("Rows")}
        <select
          value={filters.limit}
          onChange={(event) => onChange({ ...filters, limit: Number(event.target.value) })}
        >
          <option value={5}>5</option>
          <option value={10}>10</option>
          <option value={20}>20</option>
        </select>
      </label>
      <label>
        {tr("Device")}
        <select
          value={filters.deviceId}
          onChange={(event) => onChange({ ...filters, deviceId: event.target.value })}
        >
          <option value="">{tr("All")}</option>
          {(devices ?? []).map((device) => (
            <option key={device.id} value={device.id}>
              {device.name ?? device.deviceUuid}
            </option>
          ))}
        </select>
      </label>
      <label>
        {tr("Video")}
        <select
          value={filters.videoId}
          onChange={(event) => onChange({ ...filters, videoId: event.target.value })}
        >
          <option value="">{tr("All")}</option>
          {(videos ?? []).map((video) => (
            <option key={video.id} value={video.id}>
              {video.title.en}
            </option>
          ))}
        </select>
      </label>
      <span className="filterState">{isLoading ? tr("Refreshing") : tr("Current")}</span>
      <button className="secondaryButton" disabled={isExporting} onClick={onExport} type="button">
        {isExporting ? tr("Exporting") : tr("Export CSV")}
      </button>
    </div>
  );
}

function AnalyticsSummaryPanel({ overview }: { overview: AnalyticsOverview }) {
  return (
    <section className="uploadPanel analyticsPanel" aria-label={tr("Playback quality summary")}>
      <div className="panelHeader">
        <h2>{tr("Quality")}</h2>
      </div>
      <div className="detailsGrid analyticsDetailsGrid">
        <Detail
          label={tr("Average watched")}
          value={formatPercentage(overview.summary.averageWatchedPercentage)}
        />
        <Detail
          label={tr("Average startup")}
          value={formatMilliseconds(overview.summary.averageStartupTimeMs)}
        />
        <Detail label={tr("Unique videos")} value={overview.summary.uniqueVideos.toString()} />
        <Detail label={tr("Window start")} value={formatDateTime(overview.summary.from)} />
        <Detail label={tr("Window end")} value={formatDateTime(overview.summary.to)} />
      </div>
    </section>
  );
}

function AnalyticsEventPanel({ events }: { events: AnalyticsEventCount[] }) {
  const largestCount = getLargestAnalyticsCount(events, (event) => event.count);

  return (
    <section className="uploadPanel analyticsPanel" aria-label={tr("Playback event mix")}>
      <div className="panelHeader">
        <h2>{tr("Event mix")}</h2>
      </div>
      {events.length === 0 ? (
        <div className="tableState">{tr("No playback events in this range.")}</div>
      ) : (
        <div className="barList">
          {events.map((event) => (
            <AnalyticsBar
              key={event.type}
              label={event.type.toLowerCase().replaceAll("_", " ")}
              value={event.count}
              largestValue={largestCount}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function AnalyticsBar({
  label,
  value,
  largestValue,
}: {
  label: string;
  value: number;
  largestValue: number;
}) {
  const width = largestValue > 0 ? `${Math.max((value / largestValue) * 100, 4)}%` : "0%";

  return (
    <div className="analyticsBar">
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
      </div>
      <div className="analyticsBarTrack" aria-hidden="true">
        <span style={{ width }} />
      </div>
    </div>
  );
}

function AnalyticsTopVideosTable({ videos }: { videos: AnalyticsVideoSummary[] }) {
  if (videos.length === 0) {
    return (
      <section className="uploadPanel analyticsPanel">
        <div className="panelHeader">
          <h2>{tr("Top videos")}</h2>
        </div>
        <div className="tableState">{tr("No video sessions in this range.")}</div>
      </section>
    );
  }

  return (
    <section className="uploadPanel analyticsPanel">
      <div className="panelHeader">
        <h2>{tr("Top videos")}</h2>
      </div>
      <div className="tableScroller">
        <table>
          <thead>
            <tr>
              <th>{tr("Video")}</th>
              <th>{tr("Sessions")}</th>
              <th>{tr("Views")}</th>
              <th>{tr("Avg watched")}</th>
              <th>{tr("Watch time")}</th>
            </tr>
          </thead>
          <tbody>
            {videos.map((video) => (
              <tr key={video.videoId}>
                <td>
                  <strong>{video.title}</strong>
                  <span className="subtleCell">{video.videoId.slice(0, 8)}</span>
                </td>
                <td>{video.sessionCount}</td>
                <td>{video.viewCount}</td>
                <td>{formatPercentage(video.averageWatchedPercentage)}</td>
                <td>{formatWatchTime(video.totalWatchTimeMs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function AnalyticsTopDevicesTable({ devices }: { devices: AnalyticsDeviceSummary[] }) {
  if (devices.length === 0) {
    return (
      <section className="uploadPanel analyticsPanel">
        <div className="panelHeader">
          <h2>{tr("Top devices")}</h2>
        </div>
        <div className="tableState">{tr("No device playback in this range.")}</div>
      </section>
    );
  }

  return (
    <section className="uploadPanel analyticsPanel">
      <div className="panelHeader">
        <h2>{tr("Top devices")}</h2>
      </div>
      <div className="tableScroller">
        <table>
          <thead>
            <tr>
              <th>{tr("Device")}</th>
              <th>{tr("Platform")}</th>
              <th>{tr("Sessions")}</th>
              <th>{tr("Events")}</th>
              <th>{tr("Last seen")}</th>
            </tr>
          </thead>
          <tbody>
            {devices.map((device) => (
              <tr key={device.deviceId}>
                <td>
                  <strong>{device.name ?? tr("Unnamed device")}</strong>
                  <span className="subtleCell">{device.deviceUuid}</span>
                </td>
                <td>{tr(formatPlatform(device.platform))}</td>
                <td>{device.sessionCount}</td>
                <td>{device.eventCount}</td>
                <td>{formatDateTime(device.lastSeenAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function AnalyticsRecentSessionsTable({ sessions }: { sessions: AnalyticsSessionSummary[] }) {
  return (
    <section className="uploadPanel analyticsPanel">
      <div className="panelHeader">
        <h2>{tr("Recent sessions")}</h2>
      </div>
      {sessions.length === 0 ? (
        <div className="tableState">{tr("No recent playback sessions in this range.")}</div>
      ) : (
        <div className="tableScroller">
          <table>
            <thead>
              <tr>
                <th>{tr("Started")}</th>
                <th>{tr("Device")}</th>
                <th>{tr("Video")}</th>
                <th>{tr("Watched")}</th>
                <th>{tr("View")}</th>
                <th>{tr("Completed")}</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((session) => (
                <tr key={session.id}>
                  <td>{formatDateTime(session.startedAt)}</td>
                  <td>
                    <strong>{session.device.name ?? tr("Unnamed device")}</strong>
                    <span className="subtleCell">{shortUuid(session.device.deviceUuid)}</span>
                  </td>
                  <td>{session.video.title}</td>
                  <td>{formatPercentage(session.watchedPercentage)}</td>
                  <td>{session.countedAsView ? tr("Yes") : tr("No")}</td>
                  <td>{session.completed ? tr("Yes") : tr("No")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function AnalyticsErrorSeverityPanel({
  severities,
}: {
  severities: AnalyticsErrorOverview["summary"]["bySeverity"];
}) {
  const largestCount = getLargestAnalyticsCount(severities, (s) => s.count);

  return (
    <section className="uploadPanel analyticsPanel" aria-label={tr("Error severity breakdown")}>
      <div className="panelHeader">
        <h2>{tr("Errors by severity")}</h2>
      </div>
      {severities.length === 0 ? (
        <div className="tableState">{tr("No errors in this range.")}</div>
      ) : (
        <div className="barList">
          {severities.map((s) => (
            <AnalyticsBar
              key={s.severity}
              label={s.severity.toLowerCase()}
              value={s.count}
              largestValue={largestCount}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function AnalyticsErrorTrendPanel({ trend }: { trend: AnalyticsErrorOverview["errorTrend"] }) {
  const largestCount = getLargestAnalyticsCount(trend, (t) => t.count);

  return (
    <section className="uploadPanel analyticsPanel" aria-label={tr("Error trend")}>
      <div className="panelHeader">
        <h2>{tr("Error trend")}</h2>
      </div>
      {trend.length === 0 ? (
        <div className="tableState">{tr("No errors in this range.")}</div>
      ) : (
        <div className="barList">
          {trend.map((point) => (
            <AnalyticsBar
              key={point.date}
              label={formatDate(point.date)}
              value={point.count}
              largestValue={largestCount}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function AnalyticsTopErrorCodesTable({
  codes,
}: {
  codes: AnalyticsErrorOverview["topErrorCodes"];
}) {
  if (codes.length === 0) {
    return (
      <section className="uploadPanel analyticsPanel">
        <div className="panelHeader">
          <h2>{tr("Top error codes")}</h2>
        </div>
        <div className="tableState">{tr("No errors in this range.")}</div>
      </section>
    );
  }

  return (
    <section className="uploadPanel analyticsPanel">
      <div className="panelHeader">
        <h2>{tr("Top error codes")}</h2>
      </div>
      <div className="tableScroller">
        <table>
          <thead>
            <tr>
              <th>{tr("Code")}</th>
              <th>{tr("Severity")}</th>
              <th>{tr("Count")}</th>
            </tr>
          </thead>
          <tbody>
            {codes.map((code, i) => (
              <tr key={`${code.code}-${i}`}>
                <td>
                  <strong>{code.code}</strong>
                </td>
                <td>{code.severity.toLowerCase()}</td>
                <td>{code.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function AnalyticsRecentErrorsTable({
  errors,
}: {
  errors: AnalyticsErrorOverview["recentErrors"];
}) {
  return (
    <section className="uploadPanel analyticsPanel">
      <div className="panelHeader">
        <h2>{tr("Recent device errors")}</h2>
      </div>
      {errors.length === 0 ? (
        <div className="tableState">{tr("No errors in this range.")}</div>
      ) : (
        <div className="tableScroller">
          <table>
            <thead>
              <tr>
                <th>{tr("Time")}</th>
                <th>{tr("Device")}</th>
                <th>{tr("Severity")}</th>
                <th>{tr("Code")}</th>
                <th>{tr("Message")}</th>
                <th>{tr("Video")}</th>
                <th>{tr("Resolved")}</th>
              </tr>
            </thead>
            <tbody>
              {errors.map((error) => (
                <tr key={error.id}>
                  <td>{formatDateTime(error.occurredAt)}</td>
                  <td>
                    <strong>{error.deviceName ?? error.deviceUuid.slice(0, 8)}</strong>
                  </td>
                  <td>{error.severity.toLowerCase()}</td>
                  <td>
                    <code>{error.code}</code>
                  </td>
                  <td className="errorMessage">{error.message}</td>
                  <td>{error.videoTitle ?? "—"}</td>
                  <td>{error.resolvedAt ? formatDateTime(error.resolvedAt) : tr("No")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function formatDate(isoDate: string): string {
  const d = new Date(isoDate);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function DeviceManagementPage({ session }: { session: SessionState }) {
  const [filters, setFilters] = useState<DeviceFilters>(defaultFilters);
  const [enrollmentFilters, setEnrollmentFilters] =
    useState<DeviceEnrollmentFilters>(defaultEnrollmentFilters);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [confirmClearRevoked, setConfirmClearRevoked] = useState(false);
  const deferredFilters = useMemo(() => filters, [filters]);
  const deferredEnrollmentFilters = useMemo(() => enrollmentFilters, [enrollmentFilters]);
  const client = useQueryClient();
  const showToast = useToast();
  const health = useQuery({
    queryKey: ["health"],
    queryFn: fetchHealth,
    retry: 1,
  });
  const devices = useQuery({
    queryKey: ["admin-devices", deferredFilters],
    queryFn: () => fetchDevices(session.accessToken, deferredFilters),
  });
  const enrollments = useQuery({
    queryKey: ["admin-device-enrollments", deferredEnrollmentFilters],
    queryFn: () => fetchDeviceEnrollments(session.accessToken, deferredEnrollmentFilters),
  });
  const selectedDevice = useQuery({
    queryKey: ["admin-device", selectedDeviceId],
    queryFn: () => fetchDevice(session.accessToken, selectedDeviceId!),
    enabled: Boolean(selectedDeviceId),
  });
  const handleDeviceDeleted = (deviceIds: string[]) => {
    setSelectedDeviceId((current) => (current && deviceIds.includes(current) ? null : current));

    for (const deviceId of deviceIds) {
      client.removeQueries({ queryKey: ["admin-device", deviceId] });
    }

    void client.invalidateQueries({ queryKey: ["admin-devices"] });
    void client.invalidateQueries({ queryKey: ["admin-device-enrollments"] });
  };
  const clearRevokedMutation = useMutation({
    mutationFn: clearRevokedDevices,
    onSuccess(response) {
      setConfirmClearRevoked(false);
      showToast(tr("Revoked devices deleted: {count}", { count: response.data.deletedCount }));
      handleDeviceDeleted(response.data.devices.map((device) => device.id));
    },
  });
  const deviceRows = devices.data?.data.devices ?? [];
  const selected =
    selectedDevice.data?.data.device ??
    deviceRows.find((device) => device.id === selectedDeviceId) ??
    null;
  const counts = summarizeDevices(deviceRows);

  return (
    <>
      <header className="pageHeader">
        <div>
          <p>{tr("Fleet operations")}</p>
          <h1>{tr("Devices")}</h1>
        </div>
        <div
          className="apiStatus"
          data-status={health.isSuccess ? "online" : health.isError ? "offline" : "checking"}
        >
          <span>{tr("Backend API")}</span>
          <strong>
            {health.isSuccess ? tr("online") : health.isError ? tr("offline") : tr("checking")}
          </strong>
        </div>
      </header>

      <section className="metricStrip" aria-label={tr("Device summary")}>
        <Metric
          label={tr("Total")}
          value={devices.data?.pagination.totalItems ?? deviceRows.length}
        />
        <Metric label={tr("Online")} value={counts.ONLINE} />
        <Metric label={tr("Offline")} value={counts.OFFLINE} />
        <Metric label={tr("Disabled")} value={counts.DISABLED} />
        <Metric label={tr("Revoked")} value={counts.REVOKED} />
      </section>

      {counts.REVOKED > 0 ? (
        <section className="actionStack" aria-label={tr("Fleet cleanup")}>
          <button
            className="dangerButton"
            disabled={clearRevokedMutation.isPending}
            onClick={() => {
              if (confirmClearRevoked) {
                clearRevokedMutation.mutate({ accessToken: session.accessToken });
              } else {
                setConfirmClearRevoked(true);
              }
            }}
            type="button"
          >
            {clearRevokedMutation.isPending
              ? tr("Deleting")
              : confirmClearRevoked
                ? tr("Confirm clear")
                : tr("Clear revoked devices")}
          </button>
          {confirmClearRevoked && !clearRevokedMutation.isPending ? (
            <button
              className="secondaryButton"
              onClick={() => setConfirmClearRevoked(false)}
              type="button"
            >
              {tr("Cancel")}
            </button>
          ) : null}
          {clearRevokedMutation.isError ? (
            <p className="formError">{clearRevokedMutation.error.message}</p>
          ) : null}
        </section>
      ) : null}

      <section className="deviceWorkspace">
        <div className="deviceListPanel">
          <DeviceFiltersBar
            filters={filters}
            onChange={(updated) => setFilters({ ...updated, page: 1 })}
            isLoading={devices.isFetching}
          />
          <DeviceEnrollmentPanel
            accessToken={session.accessToken}
            enrollments={enrollments.data?.data.enrollments ?? []}
            error={enrollments.error?.message}
            filters={enrollmentFilters}
            isLoading={enrollments.isLoading}
            isRefreshing={enrollments.isFetching}
            onChangeFilters={setEnrollmentFilters}
            onReviewed={(deviceId) => {
              void client.invalidateQueries({ queryKey: ["admin-device-enrollments"] });
              void client.invalidateQueries({ queryKey: ["admin-devices"] });

              if (deviceId) {
                setSelectedDeviceId(deviceId);
                void client.invalidateQueries({ queryKey: ["admin-device", deviceId] });
              }
            }}
          />
          <DeviceTable
            devices={deviceRows}
            isLoading={devices.isLoading}
            error={devices.error?.message}
            selectedDeviceId={selectedDeviceId}
            onSelect={setSelectedDeviceId}
          />
          <PaginationBar
            page={filters.page}
            totalPages={devices.data?.pagination.totalPages ?? 1}
            totalItems={devices.data?.pagination.totalItems ?? deviceRows.length}
            isLoading={devices.isFetching}
            onPageChange={(newPage) => setFilters((current) => ({ ...current, page: newPage }))}
          />
        </div>
        <DeviceDetailsPanel
          accessToken={session.accessToken}
          device={selected}
          isLoading={selectedDevice.isFetching}
          onUpdated={(device) => {
            client.setQueryData<DeviceResponse>(["admin-device", device.id], { data: { device } });
            void client.invalidateQueries({ queryKey: ["admin-devices"] });
          }}
          onDeleted={(deviceId) => handleDeviceDeleted([deviceId])}
        />
      </section>
    </>
  );
}

function DeviceEnrollmentPanel({
  accessToken,
  enrollments,
  error,
  filters,
  isLoading,
  isRefreshing,
  onChangeFilters,
  onReviewed,
}: {
  accessToken: string;
  enrollments: DeviceEnrollment[];
  error?: string;
  filters: DeviceEnrollmentFilters;
  isLoading: boolean;
  isRefreshing: boolean;
  onChangeFilters: (filters: DeviceEnrollmentFilters) => void;
  onReviewed: (deviceId?: string | null) => void;
}) {
  const [rejectingEnrollmentId, setRejectingEnrollmentId] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const showToast = useToast();
  const approveMutation = useMutation({
    mutationFn: approveDeviceEnrollment,
    onSuccess(response) {
      onReviewed(response.data.device.id);
      showToast(tr("Device approved — it can now sign in."));
    },
  });
  const rejectMutation = useMutation({
    mutationFn: rejectDeviceEnrollment,
    onSuccess() {
      setRejectingEnrollmentId(null);
      setRejectionReason("");
      onReviewed(null);
      showToast(tr("Enrollment rejected"));
    },
  });
  const pendingActionId =
    approveMutation.variables?.enrollmentId ?? rejectMutation.variables?.enrollmentId ?? null;
  const isActing = approveMutation.isPending || rejectMutation.isPending;

  return (
    <section className="enrollmentPanel" aria-label={tr("Device enrollment requests")}>
      <div className="panelHeader enrollmentHeader">
        <div>
          <h2>{tr("Enrollment requests")}</h2>
          <p>{tr("Approve televisions before durable device credentials are issued.")}</p>
        </div>
        <span>
          {isRefreshing ? tr("Refreshing") : tr("{count} shown", { count: enrollments.length })}
        </span>
      </div>
      <div className="enrollmentFilters">
        <label>
          {tr("Status")}
          <select
            value={filters.status}
            onChange={(event) =>
              onChangeFilters({
                ...filters,
                status: event.target.value as DeviceEnrollmentFilters["status"],
              })
            }
          >
            <option value="PENDING">{tr("Pending")}</option>
            <option value="APPROVED">{tr("Approved")}</option>
            <option value="REJECTED">{tr("Rejected")}</option>
            <option value="ALL">{tr("All")}</option>
          </select>
        </label>
        <label>
          {tr("Platform")}
          <select
            value={filters.platform}
            onChange={(event) =>
              onChangeFilters({
                ...filters,
                platform: event.target.value as DeviceEnrollmentFilters["platform"],
              })
            }
          >
            <option value="ALL">{tr("All")}</option>
            <option value="ANDROID_TV">{tr("Android TV")}</option>
            <option value="FIRE_TV">{tr("Fire TV")}</option>
            <option value="TIZEN">{tr("Tizen")}</option>
            <option value="WEBOS">{tr("webOS")}</option>
          </select>
        </label>
      </div>
      {isLoading ? (
        <div className="tableState">{tr("Loading enrollment requests")}</div>
      ) : error ? (
        <div className="tableState errorState">{error}</div>
      ) : enrollments.length === 0 ? (
        <div className="tableState">{tr("No enrollment requests match the current filters.")}</div>
      ) : (
        <div className="tableScroller">
          <table className="enrollmentTable">
            <thead>
              <tr>
                <th>{tr("Device")}</th>
                <th>{tr("Platform")}</th>
                <th>{tr("Status")}</th>
                <th>{tr("Requested")}</th>
                <th>{tr("Action")}</th>
              </tr>
            </thead>
            <tbody>
              {enrollments.map((enrollment) => {
                const isRejecting = rejectingEnrollmentId === enrollment.id;
                const isPending = enrollment.status === "PENDING";

                return (
                  <tr key={enrollment.id}>
                    <td>
                      <div className="stackedCell">
                        <strong>{formatDeviceModel(enrollment)}</strong>
                        <span>{shortUuid(enrollment.deviceUuid)}</span>
                      </div>
                    </td>
                    <td>{tr(formatPlatform(enrollment.platform))}</td>
                    <td>
                      <EnrollmentStatusBadge status={enrollment.status} />
                    </td>
                    <td>{formatDateTime(enrollment.lastRequestedAt)}</td>
                    <td>
                      {isPending ? (
                        <div className="enrollmentActions">
                          <button
                            className="secondaryButton compactButton"
                            disabled={isActing && pendingActionId === enrollment.id}
                            onClick={() =>
                              approveMutation.mutate({
                                accessToken,
                                enrollmentId: enrollment.id,
                              })
                            }
                            type="button"
                          >
                            {tr("Approve")}
                          </button>
                          {isRejecting ? (
                            <form
                              className="inlineRejectForm"
                              onSubmit={(event) => {
                                event.preventDefault();
                                rejectMutation.mutate({
                                  accessToken,
                                  enrollmentId: enrollment.id,
                                  reason: rejectionReason,
                                });
                              }}
                            >
                              <input
                                aria-label={tr("Rejection reason")}
                                value={rejectionReason}
                                onChange={(event) => setRejectionReason(event.target.value)}
                                placeholder={tr("Reason")}
                              />
                              <button
                                className="dangerButton compactButton"
                                disabled={isActing && pendingActionId === enrollment.id}
                                type="submit"
                              >
                                {tr("Confirm")}
                              </button>
                              <button
                                className="linkButton"
                                onClick={() => {
                                  setRejectingEnrollmentId(null);
                                  setRejectionReason("");
                                }}
                                type="button"
                              >
                                {tr("Cancel")}
                              </button>
                            </form>
                          ) : (
                            <button
                              className="dangerButton compactButton"
                              disabled={isActing && pendingActionId === enrollment.id}
                              onClick={() => {
                                setRejectingEnrollmentId(enrollment.id);
                                setRejectionReason("");
                              }}
                              type="button"
                            >
                              {tr("Reject")}
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="mutedNote">
                          {enrollment.reviewedAt
                            ? formatDateTime(enrollment.reviewedAt)
                            : "Reviewed"}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {approveMutation.isError ? (
        <p className="formError">{approveMutation.error.message}</p>
      ) : null}
      {rejectMutation.isError ? <p className="formError">{rejectMutation.error.message}</p> : null}
    </section>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <article className="metric">
      <span>{label}</span>
      <strong>{value}</strong>
    </article>
  );
}

function DeviceFiltersBar({
  filters,
  isLoading,
  onChange,
}: {
  filters: DeviceFilters;
  isLoading: boolean;
  onChange: (filters: DeviceFilters) => void;
}) {
  return (
    <div className="filtersBar">
      <label className="searchField">
        {tr("Search")}
        <input
          value={filters.search}
          onChange={(event) => onChange({ ...filters, search: event.target.value })}
          placeholder={tr("Name, UUID, maker, model")}
        />
      </label>
      <label>
        {tr("Platform")}
        <select
          value={filters.platform}
          onChange={(event) =>
            onChange({ ...filters, platform: event.target.value as DeviceFilters["platform"] })
          }
        >
          <option value="ALL">{tr("All")}</option>
          <option value="ANDROID_TV">{tr("Android TV")}</option>
          <option value="FIRE_TV">{tr("Fire TV")}</option>
          <option value="TIZEN">{tr("Tizen")}</option>
          <option value="WEBOS">{tr("webOS")}</option>
        </select>
      </label>
      <label>
        {tr("Status")}
        <select
          value={filters.status}
          onChange={(event) =>
            onChange({ ...filters, status: event.target.value as DeviceFilters["status"] })
          }
        >
          <option value="ALL">{tr("All")}</option>
          <option value="ONLINE">{tr("Online")}</option>
          <option value="OFFLINE">{tr("Offline")}</option>
          <option value="DISABLED">{tr("Disabled")}</option>
          <option value="REVOKED">{tr("Revoked")}</option>
        </select>
      </label>
      <span className="filterState">{isLoading ? tr("Refreshing") : tr("Current")}</span>
    </div>
  );
}

function DeviceTable({
  devices,
  error,
  isLoading,
  selectedDeviceId,
  onSelect,
}: {
  devices: AdminDevice[];
  error?: string;
  isLoading: boolean;
  selectedDeviceId: string | null;
  onSelect: (deviceId: string) => void;
}) {
  if (isLoading) {
    return <div className="tableState">{tr("Loading devices")}</div>;
  }

  if (error) {
    return <div className="tableState errorState">{error}</div>;
  }

  if (devices.length === 0) {
    return <div className="tableState">{tr("No devices match the current filters.")}</div>;
  }

  return (
    <div className="tableScroller">
      <table className="deviceTable">
        <thead>
          <tr>
            <th>{tr("Name")}</th>
            <th>{tr("Platform")}</th>
            <th>{tr("Status")}</th>
            <th>{tr("Model")}</th>
            <th>{tr("Last seen")}</th>
            <th>{tr("Config")}</th>
          </tr>
        </thead>
        <tbody>
          {devices.map((device) => (
            <tr
              className={device.id === selectedDeviceId ? "selectedRow" : undefined}
              key={device.id}
              onClick={() => onSelect(device.id)}
            >
              <td>
                <button className="rowButton" type="button" onClick={() => onSelect(device.id)}>
                  <strong>{device.name ?? tr("Unnamed device")}</strong>
                  <span>{shortUuid(device.deviceUuid)}</span>
                </button>
              </td>
              <td>{tr(formatPlatform(device.platform))}</td>
              <td>
                <StatusBadge status={device.status} />
              </td>
              <td>{formatDeviceModel(device)}</td>
              <td>{formatDateTime(device.lastSeenAt)}</td>
              <td>v{device.remoteConfigurationVersion}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DeviceDetailsPanel({
  accessToken,
  device,
  isLoading,
  onUpdated,
  onDeleted,
}: {
  accessToken: string;
  device: AdminDevice | null;
  isLoading: boolean;
  onUpdated: (device: AdminDevice) => void;
  onDeleted: (deviceId: string) => void;
}) {
  const [draftName, setDraftName] = useState("");
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [confirmDisable, setConfirmDisable] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const showToast = useToast();
  const updateMutation = useMutation({
    mutationFn: updateDevice,
    onSuccess(response) {
      onUpdated(response.data.device);
      setDraftName(response.data.device.name ?? "");
      showToast(tr("Device settings saved."));
    },
  });
  const revokeMutation = useMutation({
    mutationFn: revokeDevice,
    onSuccess(response) {
      onUpdated(response.data.device);
      setConfirmRevoke(false);
      showToast(tr("Device credentials revoked"));
    },
  });
  const deleteMutation = useMutation({
    mutationFn: deleteDevice,
    onSuccess(response) {
      setConfirmDelete(false);
      showToast(tr("Device deleted"));
      onDeleted(response.data.device.id);
    },
  });

  React.useEffect(() => {
    setDraftName(device?.name ?? "");
    setConfirmRevoke(false);
    setConfirmDisable(false);
    setConfirmDelete(false);
  }, [device?.id, device?.name]);

  if (!device) {
    return (
      <aside className="detailsPanel emptyDetails">
        {tr("Select a device to inspect credentials, status, and controls.")}
      </aside>
    );
  }

  const isRevoked = device.status === "REVOKED";
  const nextStatus = device.status === "DISABLED" ? "OFFLINE" : "DISABLED";

  return (
    <aside className="detailsPanel" aria-busy={isLoading}>
      <div className="detailsHeader">
        <div>
          <span>{tr("Selected device")}</span>
          <h2>{device.name ?? tr("Unnamed device")}</h2>
          <p>{device.deviceUuid}</p>
        </div>
        <StatusBadge status={device.status} />
      </div>

      <div className="detailsGrid">
        <Detail label={tr("Platform")} value={tr(formatPlatform(device.platform))} />
        <Detail label={tr("Model")} value={formatDeviceModel(device)} />
        <Detail label={tr("App")} value={formatAppVersion(device)} />
        <Detail label={tr("Last seen")} value={formatDateTime(device.lastSeenAt)} />
        <Detail label={tr("Credential")} value={`v${device.credentialVersion}`} />
        <Detail label={tr("Remote config")} value={`v${device.remoteConfigurationVersion}`} />
      </div>

      <form
        className="managementForm"
        onSubmit={(event) => {
          event.preventDefault();
          updateMutation.mutate({
            accessToken,
            deviceId: device.id,
            name: draftName.trim() ? draftName.trim() : null,
          });
        }}
      >
        <label>
          {tr("Display name")}
          <input
            value={draftName}
            onChange={(event) => setDraftName(event.target.value)}
            disabled={isRevoked}
          />
        </label>
        <button
          className="secondaryButton"
          type="submit"
          disabled={isRevoked || updateMutation.isPending}
        >
          {tr("Save name")}
        </button>
      </form>

      <div className="actionStack">
        {confirmDisable ? (
          <button
            className="dangerButton"
            disabled={updateMutation.isPending}
            onClick={() => {
              updateMutation.mutate({ accessToken, deviceId: device.id, status: nextStatus });
              setConfirmDisable(false);
            }}
            type="button"
          >
            {updateMutation.isPending ? tr("Saving") : tr("Yes, disable device")}
          </button>
        ) : (
          <button
            className={device.status === "DISABLED" ? "primaryButton" : "secondaryButton"}
            disabled={isRevoked || updateMutation.isPending}
            onClick={() => {
              if (device.status === "DISABLED") {
                updateMutation.mutate({ accessToken, deviceId: device.id, status: nextStatus });
              } else {
                setConfirmDisable(true);
              }
            }}
            type="button"
          >
            {device.status === "DISABLED" ? tr("Re-enable device") : tr("Disable device")}
          </button>
        )}
        {confirmDisable ? (
          <button
            className="secondaryButton"
            disabled={isRevoked}
            onClick={() => setConfirmDisable(false)}
            type="button"
          >
            {tr("Cancel")}
          </button>
        ) : null}
        <button
          className="dangerButton"
          disabled={isRevoked || revokeMutation.isPending}
          onClick={() => {
            if (confirmRevoke) {
              revokeMutation.mutate({ accessToken, deviceId: device.id });
            } else {
              setConfirmRevoke(true);
            }
          }}
          type="button"
        >
          {confirmRevoke ? tr("Yes, revoke credentials") : tr("Revoke device")}
        </button>
        <button
          className="dangerButton"
          disabled={deleteMutation.isPending}
          onClick={() => {
            if (confirmDelete) {
              deleteMutation.mutate({ accessToken, deviceId: device.id });
            } else {
              setConfirmDelete(true);
            }
          }}
          type="button"
        >
          {deleteMutation.isPending
            ? tr("Deleting")
            : confirmDelete
              ? tr("Yes, delete device")
              : tr("Delete device")}
        </button>
        {confirmDelete && !deleteMutation.isPending ? (
          <button className="secondaryButton" onClick={() => setConfirmDelete(false)} type="button">
            {tr("Cancel")}
          </button>
        ) : null}
      </div>

      {updateMutation.isError ? <p className="formError">{updateMutation.error.message}</p> : null}
      {revokeMutation.isError ? <p className="formError">{revokeMutation.error.message}</p> : null}
      {deleteMutation.isError ? <p className="formError">{deleteMutation.error.message}</p> : null}
      {isRevoked ? (
        <p className="mutedNote">
          {tr("This device is revoked and cannot receive new credentials.")}
        </p>
      ) : null}
    </aside>
  );
}

function MediaLibraryPage({ session }: { session: SessionState }) {
  const [filters, setFilters] = useState<VideoFilters>(defaultVideoFilters);
  const [selectedVideoId, setSelectedVideoId] = useState<string | null>(null);
  const client = useQueryClient();
  const videos = useQuery({
    queryKey: ["admin-videos", filters],
    queryFn: () => fetchVideos(session.accessToken, filters),
  });
  const selectedVideo = useQuery({
    queryKey: ["admin-video", selectedVideoId],
    queryFn: () => fetchVideo(session.accessToken, selectedVideoId!),
    enabled: Boolean(selectedVideoId),
  });
  const videoRows = videos.data?.data.videos ?? [];
  const selected =
    selectedVideo.data?.data.video ??
    videoRows.find((video) => video.id === selectedVideoId) ??
    null;
  const counts = summarizeVideos(videoRows);

  return (
    <>
      <header className="pageHeader">
        <div>
          <p>{tr("Content operations")}</p>
          <h1>{tr("Videos")}</h1>
        </div>
      </header>

      <section className="metricStrip" aria-label={tr("Video summary")}>
        <Metric
          label={tr("Total")}
          value={videos.data?.pagination.totalItems ?? videoRows.length}
        />
        <Metric label={tr("Ready")} value={counts.READY} />
        <Metric label={tr("Published")} value={counts.PUBLISHED} />
        <Metric
          label={tr("Processing")}
          value={counts.PROCESSING + counts.QUEUED + counts.VERIFYING}
        />
        <Metric label={tr("Failed")} value={counts.FAILED} />
      </section>

      <VideoUploadPanel
        accessToken={session.accessToken}
        onUploaded={(video) => {
          setSelectedVideoId(video.id);
          client.setQueryData<VideoResponse>(["admin-video", video.id], {
            data: { video },
          });
          void client.invalidateQueries({ queryKey: ["admin-videos"] });
        }}
      />

      <section className="deviceWorkspace">
        <div className="deviceListPanel">
          <VideoFiltersBar
            filters={filters}
            onChange={(updated) => setFilters({ ...updated, page: 1 })}
            isLoading={videos.isFetching}
          />
          <VideoTable
            videos={videoRows}
            isLoading={videos.isLoading}
            error={videos.error?.message}
            selectedVideoId={selectedVideoId}
            onSelect={setSelectedVideoId}
          />
          <PaginationBar
            page={filters.page}
            totalPages={videos.data?.pagination.totalPages ?? 1}
            totalItems={videos.data?.pagination.totalItems ?? videoRows.length}
            isLoading={videos.isFetching}
            onPageChange={(newPage) => setFilters((current) => ({ ...current, page: newPage }))}
          />
        </div>
        <VideoDetailsPanel
          accessToken={session.accessToken}
          isLoading={selectedVideo.isFetching}
          video={selected}
          onDeleted={() => {
            setSelectedVideoId(null);
            void client.invalidateQueries({ queryKey: ["admin-videos"] });
          }}
          onUpdated={(video) => {
            client.setQueryData<VideoResponse>(["admin-video", video.id], { data: { video } });
            void client.invalidateQueries({ queryKey: ["admin-videos"] });
          }}
        />
      </section>
    </>
  );
}

function VideoUploadPanel({
  accessToken,
  onUploaded,
}: {
  accessToken: string;
  onUploaded: (video: AdminVideo) => void;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const showToast = useToast();
  const uploadMutation = useMutation({
    mutationFn: uploadVideo,
    onSuccess(response) {
      onUploaded(response.data.upload);
      setTitle("");
      setDescription("");
      setFile(null);
      setFileInputKey((key) => key + 1);
      showToast(tr("Upload complete — processing has started."));
    },
    onSettled() {
      setProgress(null);
    },
  });
  const selectedFileLabel = file
    ? `${file.name} · ${formatFileSize(file.size.toString())}`
    : tr("No file selected");

  return (
    <section className="uploadPanel" aria-label={tr("Upload video")}>
      <form
        className="uploadGrid"
        onSubmit={(event) => {
          event.preventDefault();

          if (!file) {
            return;
          }

          uploadMutation.mutate({
            accessToken,
            title,
            description,
            file,
            onProgress: setProgress,
          });
        }}
      >
        <div>
          <h2>{tr("Upload video")}</h2>
          <p>{selectedFileLabel}</p>
        </div>
        <label>
          {tr("Video file")}
          <input
            key={fileInputKey}
            accept="video/mp4,video/quicktime,video/x-matroska,video/x-msvideo"
            disabled={uploadMutation.isPending}
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            type="file"
          />
        </label>
        <label>
          {tr("English title")}
          <input
            disabled={uploadMutation.isPending}
            onChange={(event) => setTitle(event.target.value)}
            placeholder={file ? file.name.replace(/\.[^.]+$/, "") : tr("Title")}
            value={title}
          />
        </label>
        <label>
          {tr("English description")}
          <input
            disabled={uploadMutation.isPending}
            onChange={(event) => setDescription(event.target.value)}
            placeholder={tr("Optional")}
            value={description}
          />
        </label>
        <button
          className="primaryButton"
          disabled={!file || uploadMutation.isPending}
          type="submit"
        >
          {uploadMutation.isPending ? tr("Uploading") : tr("Upload")}
        </button>
      </form>
      {uploadMutation.isError ? <p className="formError">{uploadMutation.error.message}</p> : null}
      {uploadMutation.isPending ? (
        <p className="mutedNote">{formatUploadProgress(progress)}</p>
      ) : null}
    </section>
  );
}

function formatUploadProgress(progress: UploadProgress | null): string {
  if (!progress || progress.phase === "hashing") {
    return tr("Computing checksum before upload.");
  }

  if (progress.phase === "finalizing") {
    return tr("Finishing upload and enqueueing processing.");
  }

  const percent =
    progress.totalBytes > 0 ? Math.floor((progress.uploadedBytes / progress.totalBytes) * 100) : 0;

  return tr("Uploading to private storage: {percent}% ({done} of {total}).", {
    percent,
    done: formatFileSize(progress.uploadedBytes.toString()),
    total: formatFileSize(progress.totalBytes.toString()),
  });
}

function VideoFiltersBar({
  filters,
  isLoading,
  onChange,
}: {
  filters: VideoFilters;
  isLoading: boolean;
  onChange: (filters: VideoFilters) => void;
}) {
  return (
    <div className="filtersBar">
      <label className="searchField">
        {tr("Search")}
        <input
          value={filters.search}
          onChange={(event) => onChange({ ...filters, search: event.target.value })}
          placeholder={tr("Title or source filename")}
        />
      </label>
      <label>
        {tr("Status")}
        <select
          value={filters.status}
          onChange={(event) =>
            onChange({ ...filters, status: event.target.value as VideoFilters["status"] })
          }
        >
          <option value="ALL">{tr("All")}</option>
          {mediaStatuses.map((status) => (
            <option key={status} value={status}>
              {tr(formatMediaStatus(status))}
            </option>
          ))}
        </select>
      </label>
      <span className="filterState">{isLoading ? tr("Refreshing") : tr("Current")}</span>
    </div>
  );
}

function VideoTable({
  videos,
  error,
  isLoading,
  selectedVideoId,
  onSelect,
}: {
  videos: AdminVideo[];
  error?: string;
  isLoading: boolean;
  selectedVideoId: string | null;
  onSelect: (videoId: string) => void;
}) {
  if (isLoading) {
    return <div className="tableState">{tr("Loading videos")}</div>;
  }

  if (error) {
    return <div className="tableState errorState">{error}</div>;
  }

  if (videos.length === 0) {
    return <div className="tableState">{tr("No videos match the current filters.")}</div>;
  }

  return (
    <div className="tableScroller">
      <table>
        <thead>
          <tr>
            <th>{tr("Title")}</th>
            <th>{tr("Status")}</th>
            <th>{tr("Source")}</th>
            <th>{tr("Duration")}</th>
            <th>{tr("Updated")}</th>
          </tr>
        </thead>
        <tbody>
          {videos.map((video) => (
            <tr
              className={video.id === selectedVideoId ? "selectedRow" : undefined}
              key={video.id}
              onClick={() => onSelect(video.id)}
            >
              <td>
                <button className="rowButton" type="button" onClick={() => onSelect(video.id)}>
                  <strong>{video.title.en}</strong>
                  <span>{video.id.slice(0, 8)}</span>
                </button>
              </td>
              <td>
                <MediaStatusBadge status={video.status} />
              </td>
              <td>
                <span className="stackedCell">
                  <strong>{video.source.filename ?? tr("Unknown file")}</strong>
                  <span>{formatFileSize(video.source.sizeBytes)}</span>
                </span>
              </td>
              <td>{formatDuration(video.durationMs)}</td>
              <td>{formatDateTime(video.updatedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function VideoDetailsPanel({
  accessToken,
  video,
  isLoading,
  onDeleted,
  onUpdated,
}: {
  accessToken: string;
  video: AdminVideo | null;
  isLoading: boolean;
  onDeleted: () => void;
  onUpdated: (video: AdminVideo) => void;
}) {
  const [draftTitle, setDraftTitle] = useState("");
  const [draftDescription, setDraftDescription] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [confirmReplay, setConfirmReplay] = useState(false);
  const showToast = useToast();
  const updateMutation = useMutation({
    mutationFn: updateVideo,
    onSuccess(response, variables) {
      onUpdated(response.data.video);
      setDraftTitle(response.data.video.title.en);
      setDraftDescription(response.data.video.description.en ?? "");
      showToast(
        variables.status === "PUBLISHED"
          ? tr("Video published — it is now broadcasting to every online screen.")
          : variables.status === "ARCHIVED"
            ? tr("Video archived")
            : variables.autoplayEnabled !== undefined
              ? tr("Autoplay setting saved")
              : tr("Metadata saved"),
      );
    },
  });
  const deleteMutation = useMutation({
    mutationFn: deleteVideo,
    onSuccess() {
      setConfirmDelete(false);
      onDeleted();
      showToast(tr("Video deleted"));
    },
  });
  const retryMutation = useMutation({
    mutationFn: retryVideoProcessing,
    onSuccess(response) {
      onUpdated(response.data.video);
      showToast(tr("Processing requeued"));
    },
  });
  const replayMutation = useMutation({
    mutationFn: replayVideo,
    onSuccess() {
      setConfirmReplay(false);
      showToast(tr("Replaying — now broadcasting to all online screens."));
    },
  });

  React.useEffect(() => {
    setDraftTitle(video?.title.en ?? "");
    setDraftDescription(video?.description.en ?? "");
    setConfirmDelete(false);
    setConfirmPublish(false);
    setConfirmArchive(false);
    setConfirmReplay(false);
  }, [video?.id, video?.title.en, video?.description.en]);

  if (!video) {
    return (
      <aside className="detailsPanel emptyDetails">
        {tr("Select a video to inspect and manage it.")}
      </aside>
    );
  }

  const canPublish = video.status === "READY";
  const canArchive = video.status === "READY" || video.status === "PUBLISHED";

  return (
    <aside className="detailsPanel" aria-busy={isLoading}>
      <div className="detailsHeader">
        <div>
          <span>{tr("Selected video")}</span>
          <h2>{video.title.en}</h2>
          <p>{video.source.filename ?? video.id}</p>
        </div>
        <MediaStatusBadge status={video.status} />
      </div>

      <div className="detailsGrid">
        <Detail label={tr("Size")} value={formatFileSize(video.source.sizeBytes)} />
        <Detail label={tr("Duration")} value={formatDuration(video.durationMs)} />
        <Detail label={tr("Published")} value={formatDateTime(video.publishedAt)} />
        <Detail label={tr("Expires")} value={formatDateTime(video.expiresAt)} />
        <Detail label={tr("Queued")} value={formatDateTime(video.processingQueuedAt)} />
        <Detail label={tr("Completed")} value={formatDateTime(video.processingCompletedAt)} />
      </div>

      {video.processingError ? <p className="formError">{video.processingError}</p> : null}

      <form
        className="managementForm"
        onSubmit={(event) => {
          event.preventDefault();
          updateMutation.mutate({
            accessToken,
            videoId: video.id,
            titleEn: draftTitle.trim(),
            descriptionEn: draftDescription.trim() || null,
          });
        }}
      >
        <label>
          {tr("English title")}
          <input value={draftTitle} onChange={(event) => setDraftTitle(event.target.value)} />
        </label>
        <label>
          {tr("English description")}
          <textarea
            value={draftDescription}
            onChange={(event) => setDraftDescription(event.target.value)}
            rows={4}
          />
        </label>
        <button
          className="secondaryButton"
          type="submit"
          disabled={updateMutation.isPending || !draftTitle.trim()}
        >
          {tr("Save metadata")}
        </button>
      </form>

      <section className="managementForm" aria-label={tr("Publish configuration")}>
        <h3>{tr("Publish configuration")}</h3>
        <label className="checkboxLabel">
          <input
            type="checkbox"
            checked={video.autoplayEnabled}
            disabled={updateMutation.isPending}
            onChange={(event) =>
              updateMutation.mutate({
                accessToken,
                videoId: video.id,
                autoplayEnabled: event.target.checked,
              })
            }
          />
          {tr("Autoplay: broadcast this video to every screen when published or scheduled")}
        </label>
      </section>

      <VideoThumbnailManager accessToken={accessToken} videoId={video.id} />
      <VideoScheduleManager accessToken={accessToken} videoId={video.id} />
      <BroadcastDeliveryPanel accessToken={accessToken} videoId={video.id} />

      <div className="actionStack">
        {video.status === "PUBLISHED" ? (
          confirmReplay ? (
            <>
              <button
                className="primaryButton"
                disabled={replayMutation.isPending}
                onClick={() => replayMutation.mutate({ accessToken, videoId: video.id })}
                type="button"
              >
                {replayMutation.isPending ? tr("Replaying") : tr("Confirm replay")}
              </button>
              <button
                className="secondaryButton"
                onClick={() => setConfirmReplay(false)}
                type="button"
              >
                {tr("Cancel")}
              </button>
            </>
          ) : (
            <button
              className="secondaryButton"
              disabled={replayMutation.isPending}
              onClick={() => setConfirmReplay(true)}
              type="button"
            >
              {tr("Replay now")}
            </button>
          )
        ) : null}
        {video.status === "FAILED" ? (
          <button
            className="secondaryButton"
            disabled={retryMutation.isPending}
            onClick={() => retryMutation.mutate({ accessToken, videoId: video.id })}
            type="button"
          >
            {retryMutation.isPending ? tr("Requeuing…") : tr("Retry processing")}
          </button>
        ) : null}
        {canPublish ? (
          confirmPublish ? (
            <>
              <button
                className="primaryButton"
                disabled={updateMutation.isPending}
                onClick={() => {
                  updateMutation.mutate({ accessToken, videoId: video.id, status: "PUBLISHED" });
                  setConfirmPublish(false);
                }}
                type="button"
              >
                {updateMutation.isPending ? tr("Publishing") : tr("Confirm publish")}
              </button>
              <button
                className="secondaryButton"
                onClick={() => setConfirmPublish(false)}
                type="button"
              >
                {tr("Cancel")}
              </button>
            </>
          ) : (
            <button
              className="secondaryButton"
              disabled={updateMutation.isPending}
              onClick={() => setConfirmPublish(true)}
              type="button"
            >
              {tr("Publish video")}
            </button>
          )
        ) : null}
        {canArchive ? (
          confirmArchive ? (
            <>
              <button
                className="dangerButton"
                disabled={updateMutation.isPending}
                onClick={() => {
                  updateMutation.mutate({ accessToken, videoId: video.id, status: "ARCHIVED" });
                  setConfirmArchive(false);
                }}
                type="button"
              >
                {updateMutation.isPending ? tr("Archiving") : tr("Confirm archive")}
              </button>
              <button
                className="secondaryButton"
                onClick={() => setConfirmArchive(false)}
                type="button"
              >
                {tr("Cancel")}
              </button>
            </>
          ) : (
            <button
              className="secondaryButton"
              disabled={updateMutation.isPending}
              onClick={() => setConfirmArchive(true)}
              type="button"
            >
              {tr("Archive video")}
            </button>
          )
        ) : null}
        <button
          className="dangerButton"
          disabled={deleteMutation.isPending}
          onClick={() => {
            if (confirmDelete) {
              deleteMutation.mutate({ accessToken, videoId: video.id });
            } else {
              setConfirmDelete(true);
            }
          }}
          type="button"
        >
          {confirmDelete ? tr("Confirm delete") : tr("Delete video")}
        </button>
      </div>

      {updateMutation.isError ? <p className="formError">{updateMutation.error.message}</p> : null}
      {deleteMutation.isError ? <p className="formError">{deleteMutation.error.message}</p> : null}
      {retryMutation.isError ? <p className="formError">{retryMutation.error.message}</p> : null}
      {replayMutation.isError ? <p className="formError">{replayMutation.error.message}</p> : null}
      <p className="mutedNote">
        {tr("Deletes are soft deletes; private source and HLS storage remain server-side.")}
      </p>
    </aside>
  );
}

function VideoThumbnailManager({ accessToken, videoId }: { accessToken: string; videoId: string }) {
  const client = useQueryClient();
  const thumbnails = useQuery({
    queryKey: ["video-thumbnails", videoId],
    queryFn: () => fetchVideoThumbnails(accessToken, videoId),
  });
  const rows = thumbnails.data?.data.thumbnails ?? [];
  const customThumbnail = rows.find((thumbnail) => thumbnail.type === "CUSTOM") ?? null;
  const effectiveThumbnail = customThumbnail ?? rows[0] ?? null;
  const preview = useQuery({
    queryKey: ["video-thumbnail-image", videoId, effectiveThumbnail?.id],
    enabled: Boolean(effectiveThumbnail),
    queryFn: () =>
      fetchVideoThumbnailImageUrl({
        accessToken,
        videoId,
        thumbnailId: effectiveThumbnail?.id ?? "",
      }),
  });

  React.useEffect(() => {
    const objectUrl = preview.data;

    return () => {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [preview.data]);

  const invalidate = () => {
    void client.invalidateQueries({ queryKey: ["video-thumbnails", videoId] });
  };
  const showToast = useToast();
  const uploadMutation = useMutation({
    mutationFn: uploadVideoThumbnail,
    onSuccess() {
      invalidate();
      showToast(tr("Thumbnail updated"));
    },
  });
  const deleteMutation = useMutation({
    mutationFn: deleteVideoThumbnail,
    onSuccess() {
      invalidate();
      showToast(tr("Thumbnail removed"));
    },
  });

  return (
    <section className="managementForm" aria-label={tr("Thumbnail")}>
      <h3>{tr("Thumbnail")}</h3>
      {preview.data ? (
        <img
          src={preview.data}
          alt="Video thumbnail preview"
          style={{ maxWidth: "100%", borderRadius: 8 }}
        />
      ) : (
        <p className="mutedNote">
          {effectiveThumbnail ? tr("Loading thumbnail preview…") : tr("No thumbnail yet.")}
        </p>
      )}
      <p className="mutedNote">
        {customThumbnail
          ? tr("Custom thumbnail is active and replaces the generated poster.")
          : tr("The poster is generated during processing. Upload an image to replace it.")}
      </p>
      <div className="rowActions">
        <label className="secondaryButton compactButton">
          {uploadMutation.isPending ? tr("Uploading…") : tr("Upload thumbnail")}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            style={{ display: "none" }}
            disabled={uploadMutation.isPending}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";

              if (file) {
                uploadMutation.mutate({ accessToken, videoId, file });
              }
            }}
          />
        </label>
        {customThumbnail ? (
          <button
            className="secondaryButton compactButton"
            type="button"
            disabled={deleteMutation.isPending}
            onClick={() =>
              deleteMutation.mutate({ accessToken, videoId, thumbnailId: customThumbnail.id })
            }
          >
            {tr("Remove custom thumbnail")}
          </button>
        ) : null}
      </div>
      {uploadMutation.isError ? <p className="formError">{uploadMutation.error.message}</p> : null}
      {deleteMutation.isError ? <p className="formError">{deleteMutation.error.message}</p> : null}
    </section>
  );
}

function BroadcastDeliveryPanel({ accessToken, videoId }: { accessToken: string; videoId: string }) {
  const delivery = useQuery({
    queryKey: ["video-broadcast-delivery", videoId],
    queryFn: () => fetchBroadcastDelivery(accessToken, videoId),
    refetchInterval: 10_000,
  });
  const data = delivery.data?.data;

  return (
    <section className="managementForm" aria-label={tr("Broadcast delivery")}>
      <h3>{tr("Broadcast delivery")}</h3>
      {delivery.isLoading ? (
        <p className="mutedNote">{tr("Loading delivery")}</p>
      ) : !data?.broadcast ? (
        <p className="mutedNote">{tr("This video has not been broadcast yet.")}</p>
      ) : (
        <>
          <p className="mutedNote">
            {tr("Last broadcast {time}", { time: formatDateTime(data.broadcast.triggeredAt) })}
          </p>
          <ul className="scheduleList">
            {data.devices.map((device) => (
              <li key={device.deviceId}>
                <span>
                  {device.name ?? tr("Unnamed device")}
                  <span className="mutedNote"> · {tr(formatPlatform(device.platform))}</span>
                </span>
                {device.status === "PLAYED" ? (
                  <span className="statusBadge" data-status="ONLINE">
                    {tr("Played {time}", { time: formatDateTime(device.playedAt) })}
                  </span>
                ) : device.status === "PENDING" ? (
                  <span className="statusBadge" data-status="PENDING">
                    {tr("Delivered — not played yet")}
                  </span>
                ) : (
                  <span className="statusBadge" data-status="OFFLINE">
                    {tr("Not reached (offline)")}
                  </span>
                )}
              </li>
            ))}
            {data.devices.length === 0 ? (
              <li>
                <span className="mutedNote">{tr("No registered devices.")}</span>
              </li>
            ) : null}
          </ul>
        </>
      )}
    </section>
  );
}

function VideoScheduleManager({ accessToken, videoId }: { accessToken: string; videoId: string }) {
  const client = useQueryClient();
  const [selectedDays, setSelectedDays] = useState<number[]>([]);
  const [timeOfDay, setTimeOfDay] = useState("09:00");
  const schedules = useQuery({
    queryKey: ["video-schedules", videoId],
    queryFn: () => fetchVideoSchedules(accessToken, videoId),
  });
  const rows = schedules.data?.data.schedules ?? [];
  const invalidate = () => {
    void client.invalidateQueries({ queryKey: ["video-schedules", videoId] });
  };
  const showToast = useToast();
  const createMutation = useMutation({
    mutationFn: createVideoSchedule,
    onSuccess() {
      invalidate();
      setSelectedDays([]);
      showToast(tr("Recurring schedule added"));
    },
  });
  const deleteMutation = useMutation({
    mutationFn: deleteVideoSchedule,
    onSuccess() {
      invalidate();
      showToast(tr("Schedule removed"));
    },
  });

  const toggleDay = (day: number) => {
    setSelectedDays((current) =>
      current.includes(day) ? current.filter((value) => value !== day) : [...current, day].sort(),
    );
  };

  return (
    <section className="managementForm" aria-label={tr("Recurring schedule")}>
      <h3>{tr("Recurring schedule")}</h3>
      <p className="mutedNote">
        {tr("The video broadcasts automatically to every online screen on the days and time below.")}
      </p>
      {rows.length > 0 ? (
        <ul className="scheduleList">
          {rows.map((schedule) => (
            <li key={schedule.id}>
              <span>
                {schedule.daysOfWeek
                  .map((day) => tr(weekdayLabels[day]))
                  .join(", ")}{" "}
                — {schedule.timeOfDay}
              </span>
              <button
                className="secondaryButton compactButton"
                type="button"
                disabled={deleteMutation.isPending}
                onClick={() =>
                  deleteMutation.mutate({ accessToken, videoId, scheduleId: schedule.id })
                }
              >
                {tr("Remove")}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mutedNote">{tr("No recurring schedule yet.")}</p>
      )}
      <form
        className="rowActions"
        onSubmit={(event) => {
          event.preventDefault();

          if (selectedDays.length === 0) {
            return;
          }

          createMutation.mutate({ accessToken, videoId, daysOfWeek: selectedDays, timeOfDay });
        }}
      >
        <div className="weekdayChips">
          {weekdayLabels.map((label, day) => (
            <button
              key={label}
              type="button"
              className={`weekdayChip${selectedDays.includes(day) ? " weekdayChipActive" : ""}`}
              onClick={() => toggleDay(day)}
            >
              {tr(label)}
            </button>
          ))}
        </div>
        <label>
          {tr("Time")}
          <input
            type="time"
            value={timeOfDay}
            onChange={(event) => setTimeOfDay(event.target.value)}
          />
        </label>
        <button
          className="secondaryButton compactButton"
          type="submit"
          disabled={createMutation.isPending || selectedDays.length === 0}
        >
          {tr("Add schedule")}
        </button>
      </form>
      {createMutation.isError ? <p className="formError">{createMutation.error.message}</p> : null}
      {deleteMutation.isError ? <p className="formError">{deleteMutation.error.message}</p> : null}
    </section>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="detailItem">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function MediaStatusBadge({ status }: { status: MediaStatus }) {
  return (
    <span className="statusBadge" data-status={status}>
      {tr(formatMediaStatus(status))}
    </span>
  );
}

function EnrollmentStatusBadge({ status }: { status: DeviceEnrollmentStatus }) {
  return (
    <span className="statusBadge" data-status={status}>
      {tr(formatEnrollmentStatus(status))}
    </span>
  );
}

function StatusBadge({ status }: { status: DeviceStatus }) {
  return (
    <span className="statusBadge" data-status={status}>
      {status.toLowerCase()}
    </span>
  );
}

function hasPermission(session: SessionState, permission: string): boolean {
  return session.permissions.includes(permission);
}

function isAdminRole(value: unknown): value is AdminRole {
  return typeof value === "string" && adminRoles.includes(value as AdminRole);
}

function formatAdminRole(role: AdminRole): string {
  return role
    .toLowerCase()
    .split("_")
    .map((part) => part[0]?.toUpperCase() + part.slice(1))
    .join(" ");
}

function formatDateTime(value: string | null): string {
  if (!value) {
    return tr("Never");
  }

  return new Intl.DateTimeFormat(localeForLanguage(getLanguage()), {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function PaginationBar({
  page,
  totalPages,
  totalItems,
  isLoading,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  totalItems: number;
  isLoading: boolean;
  onPageChange: (page: number) => void;
}) {
  if (totalPages <= 1) return null;

  return (
    <div className="paginationBar">
      <span className="paginationInfo">
        {tr("Page {page} of {total} ({items} total)", {
          page,
          total: totalPages,
          items: totalItems,
        })}
      </span>
      <div className="paginationControls">
        <button
          className="secondaryButton compactButton"
          disabled={page <= 1 || isLoading}
          onClick={() => onPageChange(page - 1)}
          type="button"
        >
          {tr("Previous")}
        </button>
        <button
          className="secondaryButton compactButton"
          disabled={page >= totalPages || isLoading}
          onClick={() => onPageChange(page + 1)}
          type="button"
        >
          {tr("Next")}
        </button>
      </div>
    </div>
  );
}

const router = createBrowserRouter([
  {
    path: "*",
    element: <AdminApp />,
  },
]);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>
  </React.StrictMode>,
);

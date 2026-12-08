export type MediaStatus =
  | "UPLOADING"
  | "UPLOADED"
  | "QUEUED"
  | "INSPECTING"
  | "PROCESSING"
  | "VERIFYING"
  | "READY"
  | "PUBLISHED"
  | "EXPIRED"
  | "FAILED"
  | "ARCHIVED"
  | "DELETED";

export type AdminVideo = {
  id: string;
  title: {
    uz: string | null;
    ru: string | null;
    en: string;
  };
  description: {
    uz: string | null;
    ru: string | null;
    en: string | null;
  };
  durationMs: number | null;
  source: {
    filename: string | null;
    objectKey: string | null;
    contentType: string | null;
    sizeBytes: string | null;
    checksumSha256: string | null;
  };
  status: MediaStatus;
  autoplayEnabled: boolean;
  publishedAt: string | null;
  expiresAt: string | null;
  uploadCompletedAt: string | null;
  processingQueuedAt: string | null;
  processingStartedAt: string | null;
  processingCompletedAt: string | null;
  processingError: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
};

export type VideoSchedule = {
  id: string;
  videoId: string;
  daysOfWeek: number[];
  timeOfDay: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type BroadcastEvent = {
  id: string;
  videoId: string;
  triggerSource: "PUBLISH" | "SCHEDULE" | "MANUAL_REPLAY";
  triggeredAt: string;
};

export const weekdayLabels = [
  "Sun",
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
] as const;

export type VideoFilters = {
  search: string;
  status: "ALL" | MediaStatus;
  page: number;
};

export type UploadFileInfo = {
  name: string;
  type: string;
  size: number;
};

export type CreateUploadPayload = {
  titleEn: string;
  descriptionEn?: string;
  sourceFilename: string;
  sourceContentType: string;
  sourceSizeBytes: string;
  sourceChecksumSha256: string;
};

export const defaultVideoFilters: VideoFilters = {
  search: "",
  status: "ALL",
  page: 1,
};

export const mediaStatuses: MediaStatus[] = [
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
];

export function buildVideoListPath(filters: VideoFilters): string {
  const params = new URLSearchParams({
    page: filters.page.toString(),
    limit: "50",
  });

  if (filters.search.trim()) {
    params.set("search", filters.search.trim());
  }

  if (filters.status !== "ALL") {
    params.set("status", filters.status);
  }

  return `/api/v1/admin/videos?${params.toString()}`;
}

export function summarizeVideos(
  videos: Array<Pick<AdminVideo, "status">>,
): Record<MediaStatus, number> {
  return videos.reduce<Record<MediaStatus, number>>(
    (summary, video) => ({
      ...summary,
      [video.status]: summary[video.status] + 1,
    }),
    Object.fromEntries(mediaStatuses.map((status) => [status, 0])) as Record<MediaStatus, number>,
  );
}

export function formatMediaStatus(status: MediaStatus): string {
  return status
    .toLowerCase()
    .split("_")
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join(" ");
}

export function formatFileSize(sizeBytes: string | null): string {
  if (!sizeBytes) {
    return "Unknown size";
  }

  const size = Number(sizeBytes);

  if (!Number.isFinite(size)) {
    return "Unknown size";
  }

  if (size < 1024 * 1024) {
    return `${Math.round(size / 1024)} KB`;
  }

  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

export function formatDuration(durationMs: number | null): string {
  if (!durationMs) {
    return "Unknown duration";
  }

  const totalSeconds = Math.round(durationMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export function normalizeVideoUploadTitle(title: string, filename: string): string {
  const normalizedTitle = title.trim();

  if (normalizedTitle) {
    return normalizedTitle;
  }

  const fallback = filename
    .replace(/\.[^.]+$/, "")
    .replace(/[_-]+/g, " ")
    .trim();

  return fallback || filename;
}

export function buildCreateUploadPayload(input: {
  title: string;
  description: string;
  file: UploadFileInfo;
  checksumSha256: string;
}): CreateUploadPayload {
  const description = input.description.trim();

  return {
    titleEn: normalizeVideoUploadTitle(input.title, input.file.name),
    ...(description ? { descriptionEn: description } : {}),
    sourceFilename: input.file.name,
    sourceContentType: getUploadContentType(input.file),
    sourceSizeBytes: input.file.size.toString(),
    sourceChecksumSha256: input.checksumSha256,
  };
}

export function getUploadContentType(file: UploadFileInfo): string {
  if (file.type) {
    return file.type;
  }

  const extension = file.name.split(".").pop()?.toLowerCase();
  const inferredTypes: Record<string, string> = {
    avi: "video/x-msvideo",
    mkv: "video/x-matroska",
    mov: "video/quicktime",
    mp4: "video/mp4",
  };

  return extension
    ? (inferredTypes[extension] ?? "application/octet-stream")
    : "application/octet-stream";
}

export function mergeUploadAuthorizationHeaders(
  headers: Record<string, string>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).filter(([name, value]) => name.trim() && value.trim()),
  );
}

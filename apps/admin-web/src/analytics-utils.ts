export type AnalyticsRangePreset = "24H" | "7D" | "30D";

export type AnalyticsFilters = {
  preset: AnalyticsRangePreset;
  limit: number;
  deviceId: string;
  videoId: string;
};

export type AnalyticsOverview = {
  summary: AnalyticsSummary;
  topVideos: AnalyticsVideoSummary[];
  topDevices: AnalyticsDeviceSummary[];
  eventCounts: AnalyticsEventCount[];
  recentSessions: AnalyticsSessionSummary[];
};

export type AnalyticsSummary = {
  from: string;
  to: string;
  totalSessions: number;
  completedSessions: number;
  totalViews: number;
  totalEvents: number;
  uniqueDevices: number;
  uniqueVideos: number;
  averageWatchedPercentage: number;
  averageStartupTimeMs: number | null;
};

export type AnalyticsVideoSummary = {
  videoId: string;
  title: string;
  sessionCount: number;
  viewCount: number;
  completedCount: number;
  averageWatchedPercentage: number;
  totalWatchTimeMs: number;
};

export type AnalyticsDeviceSummary = {
  deviceId: string;
  deviceUuid: string;
  name: string | null;
  platform: "ANDROID_TV" | "FIRE_TV" | "TIZEN" | "WEBOS";
  sessionCount: number;
  eventCount: number;
  lastSeenAt: string | null;
};

export type AnalyticsEventCount = {
  type: string;
  count: number;
};

export type AnalyticsSessionSummary = {
  id: string;
  broadcastEventId: string | null;
  startedAt: string;
  endedAt: string | null;
  maximumPositionMs: number;
  watchedPercentage: number;
  countedAsView: boolean;
  completed: boolean;
  startupTimeMs: number | null;
  device: {
    id: string;
    deviceUuid: string;
    name: string | null;
    platform: "ANDROID_TV" | "FIRE_TV" | "TIZEN" | "WEBOS";
  };
  video: {
    id: string;
    title: string;
  };
};

export const defaultAnalyticsFilters: AnalyticsFilters = {
  preset: "7D",
  limit: 10,
  deviceId: "",
  videoId: "",
};

const presetDurationsMs: Record<AnalyticsRangePreset, number> = {
  "24H": 24 * 60 * 60 * 1_000,
  "7D": 7 * 24 * 60 * 60 * 1_000,
  "30D": 30 * 24 * 60 * 60 * 1_000,
};

export function buildAnalyticsPath(filters: AnalyticsFilters, now = new Date()): string {
  return buildAnalyticsQueryPath("/api/v1/admin/analytics", filters, now);
}

export function buildAnalyticsExportPath(filters: AnalyticsFilters, now = new Date()): string {
  return buildAnalyticsQueryPath("/api/v1/admin/analytics/export", filters, now);
}

function buildAnalyticsQueryPath(
  basePath: "/api/v1/admin/analytics" | "/api/v1/admin/analytics/export",
  filters: AnalyticsFilters,
  now: Date,
): string {
  const to = now.toISOString();
  const from = new Date(now.getTime() - presetDurationsMs[filters.preset]).toISOString();
  const query = new URLSearchParams({
    from,
    to,
    limit: filters.limit.toString(),
  });

  if (filters.deviceId) {
    query.set("deviceId", filters.deviceId);
  }

  if (filters.videoId) {
    query.set("videoId", filters.videoId);
  }

  return `${basePath}?${query.toString()}`;
}

export function formatPercentage(value: number): string {
  return `${Math.round(value * 10) / 10}%`;
}

export function formatMilliseconds(value: number | null): string {
  if (value === null) {
    return "No data";
  }

  if (value < 1_000) {
    return `${Math.round(value)} ms`;
  }

  return `${Math.round((value / 1_000) * 10) / 10} s`;
}

export function formatWatchTime(value: number): string {
  const totalSeconds = Math.round(value / 1_000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  if (minutes === 0) {
    return `${seconds}s`;
  }

  return `${minutes}m ${seconds.toString().padStart(2, "0")}s`;
}

export function getLargestAnalyticsCount<T>(items: T[], readCount: (item: T) => number): number {
  return items.reduce((largest, item) => Math.max(largest, readCount(item)), 0);
}

export type DailyAggregateRow = {
  date: string;
  totalSessions: number;
  completedSessions: number;
  totalViews: number;
  totalEvents: number;
  uniqueDevices: number;
  uniqueVideos: number;
  averageWatchedPercentage: number;
  averageStartupTimeMs: number | null;
  totalErrors: number;
  resolvedErrors: number;
  uniqueErrorDevices: number;
  topVideos: { videoId: string; title: string; sessionCount: number; averageWatchedPercentage: number; totalWatchTimeMs: number }[];
  topDevices: { deviceId: string; deviceName: string | null; sessionCount: number }[];
  eventTypeCounts: { type: string; count: number }[];
  errorSeverityCounts: { severity: string; count: number }[];
  topErrorCodes: { code: string; severity: string; count: number }[];
};

export type DailyAnalyticsOverview = {
  aggregates: DailyAggregateRow[];
  summary: {
    totalSessions: number;
    completedSessions: number;
    totalViews: number;
    totalEvents: number;
    uniqueDevices: number;
    uniqueVideos: number;
    averageWatchedPercentage: number;
    averageStartupTimeMs: number | null;
    totalErrors: number;
    totalDays: number;
  };
  topVideos: { videoId: string; title: string; sessionCount: number; averageWatchedPercentage: number; totalWatchTimeMs: number }[];
  eventTypeCounts: { type: string; count: number }[];
  topErrorCodes: { code: string; severity: string; count: number }[];
};

export function buildDailyAnalyticsPath(filters: AnalyticsFilters, now = new Date()): string {
  const to = now.toISOString();
  const from = new Date(now.getTime() - presetDurationsMs[filters.preset]).toISOString();
  const query = new URLSearchParams({ from: from.slice(0, 10), to: to.slice(0, 10) });

  return `/api/v1/admin/analytics/daily?${query.toString()}`;
}

export type AnalyticsErrorOverview = {
  summary: AnalyticsErrorSummary;
  errorTrend: AnalyticsErrorTrendPoint[];
  topErrorCodes: AnalyticsErrorCodeSummary[];
  recentErrors: AnalyticsErrorRow[];
};

export type AnalyticsErrorSummary = {
  totalErrors: number;
  uniqueDevices: number;
  bySeverity: AnalyticsErrorSeverityCount[];
  resolvedCount: number;
  unresolvedCount: number;
};

export type AnalyticsErrorSeverityCount = {
  severity: string;
  count: number;
};

export type AnalyticsErrorTrendPoint = {
  date: string;
  count: number;
};

export type AnalyticsErrorCodeSummary = {
  code: string;
  severity: string;
  count: number;
};

export type AnalyticsErrorRow = {
  id: string;
  deviceId: string;
  deviceUuid: string;
  deviceName: string | null;
  videoId: string | null;
  videoTitle: string | null;
  severity: string;
  code: string;
  message: string;
  appVersion: string | null;
  occurredAt: string;
  resolvedAt: string | null;
};

export function buildAnalyticsErrorsPath(filters: AnalyticsFilters, now = new Date()): string {
  const to = now.toISOString();
  const from = new Date(now.getTime() - presetDurationsMs[filters.preset]).toISOString();
  const query = new URLSearchParams({
    from,
    to,
    limit: filters.limit.toString(),
  });

  if (filters.deviceId) query.set("deviceId", filters.deviceId);
  if (filters.videoId) query.set("videoId", filters.videoId);

  return `/api/v1/admin/analytics/errors?${query.toString()}`;
}

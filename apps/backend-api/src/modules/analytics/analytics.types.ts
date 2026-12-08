export type AnalyticsRangeInput = {
  from?: string;
  to?: string;
  limit?: number;
  deviceId?: string;
  videoId?: string;
  severity?: string;
};

export type AnalyticsRange = {
  from: Date;
  to: Date;
  limit: number;
  deviceId?: string;
  videoId?: string;
};

export type AnalyticsOverview = {
  summary: AnalyticsSummary;
  topVideos: AnalyticsVideoSummary[];
  topDevices: AnalyticsDeviceSummary[];
  eventCounts: AnalyticsEventCount[];
  recentSessions: AnalyticsSessionSummary[];
};

export type AnalyticsSummary = {
  from: Date;
  to: Date;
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
  lastSeenAt: Date | null;
};

export type AnalyticsEventCount = {
  type: string;
  count: number;
};

export type AnalyticsSessionSummary = {
  id: string;
  broadcastEventId: string | null;
  startedAt: Date;
  endedAt: Date | null;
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

export type AnalyticsSessionExportRow = AnalyticsSessionSummary & {
  eventCount: number;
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
  occurredAt: Date;
  resolvedAt: Date | null;
};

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

export type PublicDailyAnalyticsOverview = DailyAnalyticsOverview;

export type PublicAnalyticsErrorOverview = {
  summary: PublicAnalyticsErrorSummary;
  errorTrend: AnalyticsErrorTrendPoint[];
  topErrorCodes: AnalyticsErrorCodeSummary[];
  recentErrors: PublicAnalyticsErrorRow[];
};

export type PublicAnalyticsErrorSummary = Omit<AnalyticsErrorSummary, "bySeverity"> & {
  bySeverity: PublicAnalyticsErrorSeverityCount[];
};

export type PublicAnalyticsErrorSeverityCount = {
  severity: string;
  count: number;
};

export type PublicAnalyticsErrorRow = Omit<AnalyticsErrorRow, "occurredAt" | "resolvedAt"> & {
  occurredAt: string;
  resolvedAt: string | null;
};

export type PublicAnalyticsOverview = {
  summary: PublicAnalyticsSummary;
  topVideos: AnalyticsVideoSummary[];
  topDevices: PublicAnalyticsDeviceSummary[];
  eventCounts: AnalyticsEventCount[];
  recentSessions: PublicAnalyticsSessionSummary[];
};

export type PublicAnalyticsSummary = Omit<AnalyticsSummary, "from" | "to"> & {
  from: string;
  to: string;
};

export type PublicAnalyticsDeviceSummary = Omit<AnalyticsDeviceSummary, "lastSeenAt"> & {
  lastSeenAt: string | null;
};

export type PublicAnalyticsSessionSummary = Omit<
  AnalyticsSessionSummary,
  "startedAt" | "endedAt" | "device"
> & {
  startedAt: string;
  endedAt: string | null;
  device: AnalyticsSessionSummary["device"];
};

import { Type } from "@sinclair/typebox";

const DevicePlatformSchema = Type.Union([
  Type.Literal("ANDROID_TV"),
  Type.Literal("FIRE_TV"),
  Type.Literal("TIZEN"),
  Type.Literal("WEBOS"),
]);

const AnalyticsSummarySchema = Type.Object({
  from: Type.String({ format: "date-time" }),
  to: Type.String({ format: "date-time" }),
  totalSessions: Type.Integer({ minimum: 0 }),
  completedSessions: Type.Integer({ minimum: 0 }),
  totalViews: Type.Integer({ minimum: 0 }),
  totalEvents: Type.Integer({ minimum: 0 }),
  uniqueDevices: Type.Integer({ minimum: 0 }),
  uniqueVideos: Type.Integer({ minimum: 0 }),
  averageWatchedPercentage: Type.Number({ minimum: 0, maximum: 100 }),
  averageStartupTimeMs: Type.Union([Type.Number({ minimum: 0 }), Type.Null()]),
});

const AnalyticsVideoSummarySchema = Type.Object({
  videoId: Type.String({ format: "uuid" }),
  title: Type.String(),
  sessionCount: Type.Integer({ minimum: 0 }),
  viewCount: Type.Integer({ minimum: 0 }),
  completedCount: Type.Integer({ minimum: 0 }),
  averageWatchedPercentage: Type.Number({ minimum: 0, maximum: 100 }),
  totalWatchTimeMs: Type.Integer({ minimum: 0 }),
});

const AnalyticsDeviceSummarySchema = Type.Object({
  deviceId: Type.String({ format: "uuid" }),
  deviceUuid: Type.String({ format: "uuid" }),
  name: Type.Union([Type.String(), Type.Null()]),
  platform: DevicePlatformSchema,
  sessionCount: Type.Integer({ minimum: 0 }),
  eventCount: Type.Integer({ minimum: 0 }),
  lastSeenAt: Type.Union([Type.String({ format: "date-time" }), Type.Null()]),
});

const AnalyticsEventCountSchema = Type.Object({
  type: Type.String(),
  count: Type.Integer({ minimum: 0 }),
});

const AnalyticsSessionSummarySchema = Type.Object({
  id: Type.String({ format: "uuid" }),
  broadcastEventId: Type.Union([Type.String({ format: "uuid" }), Type.Null()]),
  startedAt: Type.String({ format: "date-time" }),
  endedAt: Type.Union([Type.String({ format: "date-time" }), Type.Null()]),
  maximumPositionMs: Type.Integer({ minimum: 0 }),
  watchedPercentage: Type.Number({ minimum: 0, maximum: 100 }),
  countedAsView: Type.Boolean(),
  completed: Type.Boolean(),
  startupTimeMs: Type.Union([Type.Number({ minimum: 0 }), Type.Null()]),
  device: Type.Object({
    id: Type.String({ format: "uuid" }),
    deviceUuid: Type.String({ format: "uuid" }),
    name: Type.Union([Type.String(), Type.Null()]),
    platform: DevicePlatformSchema,
  }),
  video: Type.Object({
    id: Type.String({ format: "uuid" }),
    title: Type.String(),
  }),
});

export const AnalyticsOverviewQuerySchema = Type.Object({
  from: Type.Optional(Type.String({ format: "date-time" })),
  to: Type.Optional(Type.String({ format: "date-time" })),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 25, default: 10 })),
  deviceId: Type.Optional(Type.String({ format: "uuid" })),
  videoId: Type.Optional(Type.String({ format: "uuid" })),
});

export const AnalyticsExportQuerySchema = Type.Object({
  from: Type.Optional(Type.String({ format: "date-time" })),
  to: Type.Optional(Type.String({ format: "date-time" })),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 5_000, default: 1_000 })),
  deviceId: Type.Optional(Type.String({ format: "uuid" })),
  videoId: Type.Optional(Type.String({ format: "uuid" })),
});

export const AnalyticsOverviewResponseSchema = Type.Object({
  data: Type.Object({
    analytics: Type.Object({
      summary: AnalyticsSummarySchema,
      topVideos: Type.Array(AnalyticsVideoSummarySchema),
      topDevices: Type.Array(AnalyticsDeviceSummarySchema),
      eventCounts: Type.Array(AnalyticsEventCountSchema),
      recentSessions: Type.Array(AnalyticsSessionSummarySchema),
    }),
  }),
});

export const AnalyticsExportResponseSchema = Type.String({
  contentMediaType: "text/csv",
});

const AnalyticsErrorSeverityCountSchema = Type.Object({
  severity: Type.String(),
  count: Type.Integer({ minimum: 0 }),
});

const AnalyticsErrorTrendPointSchema = Type.Object({
  date: Type.String(),
  count: Type.Integer({ minimum: 0 }),
});

const AnalyticsErrorCodeSummarySchema = Type.Object({
  code: Type.String(),
  severity: Type.String(),
  count: Type.Integer({ minimum: 0 }),
});

const AnalyticsErrorRowSchema = Type.Object({
  id: Type.String({ format: "uuid" }),
  deviceId: Type.String({ format: "uuid" }),
  deviceUuid: Type.String({ format: "uuid" }),
  deviceName: Type.Union([Type.String(), Type.Null()]),
  videoId: Type.Union([Type.String({ format: "uuid" }), Type.Null()]),
  videoTitle: Type.Union([Type.String(), Type.Null()]),
  severity: Type.String(),
  code: Type.String(),
  message: Type.String(),
  appVersion: Type.Union([Type.String(), Type.Null()]),
  occurredAt: Type.String({ format: "date-time" }),
  resolvedAt: Type.Union([Type.String({ format: "date-time" }), Type.Null()]),
});

const AnalyticsErrorSummarySchema = Type.Object({
  totalErrors: Type.Integer({ minimum: 0 }),
  uniqueDevices: Type.Integer({ minimum: 0 }),
  bySeverity: Type.Array(AnalyticsErrorSeverityCountSchema),
  resolvedCount: Type.Integer({ minimum: 0 }),
  unresolvedCount: Type.Integer({ minimum: 0 }),
});

export const AnalyticsErrorOverviewQuerySchema = Type.Object({
  from: Type.Optional(Type.String({ format: "date-time" })),
  to: Type.Optional(Type.String({ format: "date-time" })),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100, default: 20 })),
  deviceId: Type.Optional(Type.String({ format: "uuid" })),
  videoId: Type.Optional(Type.String({ format: "uuid" })),
  severity: Type.Optional(Type.String()),
});

export const AnalyticsErrorOverviewResponseSchema = Type.Object({
  data: Type.Object({
    errors: Type.Object({
      summary: AnalyticsErrorSummarySchema,
      errorTrend: Type.Array(AnalyticsErrorTrendPointSchema),
      topErrorCodes: Type.Array(AnalyticsErrorCodeSummarySchema),
      recentErrors: Type.Array(AnalyticsErrorRowSchema),
    }),
  }),
});

const DailyAggregateRowSchema = Type.Object({
  date: Type.String({ format: "date" }),
  totalSessions: Type.Integer({ minimum: 0 }),
  completedSessions: Type.Integer({ minimum: 0 }),
  totalViews: Type.Integer({ minimum: 0 }),
  totalEvents: Type.Integer({ minimum: 0 }),
  uniqueDevices: Type.Integer({ minimum: 0 }),
  uniqueVideos: Type.Integer({ minimum: 0 }),
  averageWatchedPercentage: Type.Number({ minimum: 0, maximum: 100 }),
  averageStartupTimeMs: Type.Union([Type.Number({ minimum: 0 }), Type.Null()]),
  totalErrors: Type.Integer({ minimum: 0 }),
  resolvedErrors: Type.Integer({ minimum: 0 }),
  uniqueErrorDevices: Type.Integer({ minimum: 0 }),
  topVideos: Type.Array(
    Type.Object({
      videoId: Type.String({ format: "uuid" }),
      title: Type.String(),
      sessionCount: Type.Integer({ minimum: 0 }),
      averageWatchedPercentage: Type.Number({ minimum: 0, maximum: 100 }),
      totalWatchTimeMs: Type.Integer({ minimum: 0 }),
    }),
  ),
  eventTypeCounts: Type.Array(
    Type.Object({
      type: Type.String(),
      count: Type.Integer({ minimum: 0 }),
    }),
  ),
  topErrorCodes: Type.Array(
    Type.Object({
      code: Type.String(),
      severity: Type.String(),
      count: Type.Integer({ minimum: 0 }),
    }),
  ),
});

export const DailyAnalyticsOverviewQuerySchema = Type.Object({
  from: Type.Optional(Type.String({ format: "date" })),
  to: Type.Optional(Type.String({ format: "date" })),
});

export const DailyAnalyticsOverviewResponseSchema = Type.Object({
  data: Type.Object({
    daily: Type.Object({
      aggregates: Type.Array(DailyAggregateRowSchema),
      summary: Type.Object({
        totalSessions: Type.Integer({ minimum: 0 }),
        completedSessions: Type.Integer({ minimum: 0 }),
        totalViews: Type.Integer({ minimum: 0 }),
        totalEvents: Type.Integer({ minimum: 0 }),
        uniqueDevices: Type.Integer({ minimum: 0 }),
        uniqueVideos: Type.Integer({ minimum: 0 }),
        averageWatchedPercentage: Type.Number({ minimum: 0, maximum: 100 }),
        averageStartupTimeMs: Type.Union([Type.Number({ minimum: 0 }), Type.Null()]),
        totalErrors: Type.Integer({ minimum: 0 }),
        totalDays: Type.Integer({ minimum: 0 }),
      }),
      topVideos: Type.Array(
        Type.Object({
          videoId: Type.String({ format: "uuid" }),
          title: Type.String(),
          sessionCount: Type.Integer({ minimum: 0 }),
          averageWatchedPercentage: Type.Number({ minimum: 0, maximum: 100 }),
          totalWatchTimeMs: Type.Integer({ minimum: 0 }),
        }),
      ),
      eventTypeCounts: Type.Array(
        Type.Object({
          type: Type.String(),
          count: Type.Integer({ minimum: 0 }),
        }),
      ),
      topErrorCodes: Type.Array(
        Type.Object({
          code: Type.String(),
          severity: Type.String(),
          count: Type.Integer({ minimum: 0 }),
        }),
      ),
    }),
  }),
});

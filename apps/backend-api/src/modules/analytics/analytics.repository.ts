import type { PrismaClient } from "@mediagrid/database";
import type {
  AnalyticsDeviceSummary,
  AnalyticsErrorCodeSummary,
  AnalyticsErrorOverview,
  AnalyticsErrorRow,
  AnalyticsErrorSeverityCount,
  AnalyticsErrorTrendPoint,
  AnalyticsEventCount,
  AnalyticsOverview,
  AnalyticsRange,
  AnalyticsSessionExportRow,
  AnalyticsSessionSummary,
  AnalyticsVideoSummary,
  DailyAnalyticsOverview,
  DailyAggregateRow,
} from "./analytics.types";

export interface AnalyticsRepository {
  getOverview(range: AnalyticsRange): Promise<AnalyticsOverview>;
  listSessionExportRows(range: AnalyticsRange): Promise<AnalyticsSessionExportRow[]>;
  getErrorOverview(range: AnalyticsRange): Promise<AnalyticsErrorOverview>;
  getDailyAggregates(from: Date, to: Date): Promise<DailyAnalyticsOverview>;
}

export class PrismaAnalyticsRepository implements AnalyticsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async getOverview(range: AnalyticsRange): Promise<AnalyticsOverview> {
    const filter = buildSessionFilter(range);
    const eventFilter = buildEventFilter(range);
    const sessionWhere = {
      startedAt: {
        gte: range.from,
        lte: range.to,
      },
      ...filter,
    };
    const eventWhere = {
      occurredAt: {
        gte: range.from,
        lte: range.to,
      },
      ...eventFilter,
    };

    const [
      sessionAggregate,
      completedSessions,
      totalViews,
      totalEvents,
      uniqueDeviceGroups,
      uniqueVideoGroups,
      videoGroups,
      videoViewGroups,
      videoCompletedGroups,
      deviceGroups,
      deviceEventGroups,
      eventGroups,
      recentSessions,
    ] = await Promise.all([
      this.prisma.playbackSession.aggregate({
        where: sessionWhere,
        _count: { _all: true },
        _avg: {
          watchedPercentage: true,
          startupTimeMs: true,
        },
      }),
      this.prisma.playbackSession.count({
        where: {
          ...sessionWhere,
          completed: true,
        },
      }),
      this.prisma.playbackSession.count({
        where: {
          ...sessionWhere,
          countedAsView: true,
        },
      }),
      this.prisma.playbackEvent.count({ where: eventWhere }),
      this.prisma.playbackSession.groupBy({
        by: ["deviceId"],
        where: sessionWhere,
      }),
      this.prisma.playbackSession.groupBy({
        by: ["videoId"],
        where: sessionWhere,
      }),
      this.prisma.playbackSession.groupBy({
        by: ["videoId"],
        where: sessionWhere,
        _count: { _all: true },
        _sum: { maximumPositionMs: true },
        _avg: { watchedPercentage: true },
      }),
      this.prisma.playbackSession.groupBy({
        by: ["videoId"],
        where: {
          ...sessionWhere,
          countedAsView: true,
        },
        _count: { _all: true },
      }),
      this.prisma.playbackSession.groupBy({
        by: ["videoId"],
        where: {
          ...sessionWhere,
          completed: true,
        },
        _count: { _all: true },
      }),
      this.prisma.playbackSession.groupBy({
        by: ["deviceId"],
        where: sessionWhere,
        _count: { _all: true },
      }),
      this.prisma.playbackEvent.groupBy({
        by: ["deviceId"],
        where: eventWhere,
        _count: { _all: true },
      }),
      this.prisma.playbackEvent.groupBy({
        by: ["type"],
        where: eventWhere,
        _count: { _all: true },
      }),
      this.prisma.playbackSession.findMany({
        where: sessionWhere,
        orderBy: { startedAt: "desc" },
        take: range.limit,
        select: {
          id: true,
          broadcastEventId: true,
          startedAt: true,
          endedAt: true,
          maximumPositionMs: true,
          watchedPercentage: true,
          countedAsView: true,
          completed: true,
          startupTimeMs: true,
          device: {
            select: {
              id: true,
              deviceUuid: true,
              name: true,
              platform: true,
            },
          },
          video: {
            select: {
              id: true,
              titleEn: true,
            },
          },
        },
      }),
    ]);

    const topVideoGroups = [...videoGroups]
      .sort((left, right) => right._count._all - left._count._all)
      .slice(0, range.limit);
    const topDeviceGroups = [...deviceGroups]
      .sort((left, right) => right._count._all - left._count._all)
      .slice(0, range.limit);
    const videoIds = topVideoGroups.map((group) => group.videoId);
    const deviceIds = topDeviceGroups.map((group) => group.deviceId);
    const [videos, devices] = await Promise.all([
      videoIds.length
        ? this.prisma.video.findMany({
            where: { id: { in: videoIds } },
            select: {
              id: true,
              titleEn: true,
            },
          })
        : [],
      deviceIds.length
        ? this.prisma.device.findMany({
            where: { id: { in: deviceIds } },
            select: {
              id: true,
              deviceUuid: true,
              name: true,
              platform: true,
              lastSeenAt: true,
            },
          })
        : [],
    ]);
    const videoTitles = new Map(videos.map((video) => [video.id, video.titleEn]));
    const deviceRecords = new Map(devices.map((device) => [device.id, device]));
    const videoViews = new Map(videoViewGroups.map((group) => [group.videoId, group._count._all]));
    const videoCompletions = new Map(
      videoCompletedGroups.map((group) => [group.videoId, group._count._all]),
    );
    const deviceEvents = new Map(
      deviceEventGroups.map((group) => [group.deviceId, group._count._all]),
    );

    return {
      summary: {
        from: range.from,
        to: range.to,
        totalSessions: sessionAggregate._count._all,
        completedSessions,
        totalViews,
        totalEvents,
        uniqueDevices: uniqueDeviceGroups.length,
        uniqueVideos: uniqueVideoGroups.length,
        averageWatchedPercentage: roundMetric(sessionAggregate._avg.watchedPercentage ?? 0),
        averageStartupTimeMs:
          sessionAggregate._avg.startupTimeMs === null
            ? null
            : roundMetric(sessionAggregate._avg.startupTimeMs),
      },
      topVideos: topVideoGroups.map<AnalyticsVideoSummary>((group) => ({
        videoId: group.videoId,
        title: videoTitles.get(group.videoId) ?? "Unknown video",
        sessionCount: group._count._all,
        viewCount: videoViews.get(group.videoId) ?? 0,
        completedCount: videoCompletions.get(group.videoId) ?? 0,
        averageWatchedPercentage: roundMetric(group._avg.watchedPercentage ?? 0),
        totalWatchTimeMs: group._sum.maximumPositionMs ?? 0,
      })),
      topDevices: topDeviceGroups.flatMap<AnalyticsDeviceSummary>((group) => {
        const device = deviceRecords.get(group.deviceId);

        if (!device) {
          return [];
        }

        return [
          {
            deviceId: device.id,
            deviceUuid: device.deviceUuid,
            name: device.name,
            platform: device.platform,
            sessionCount: group._count._all,
            eventCount: deviceEvents.get(group.deviceId) ?? 0,
            lastSeenAt: device.lastSeenAt,
          },
        ];
      }),
      eventCounts: eventGroups
        .map<AnalyticsEventCount>((group) => ({
          type: group.type,
          count: group._count._all,
        }))
        .sort((left, right) => right.count - left.count || left.type.localeCompare(right.type)),
      recentSessions: recentSessions.map<AnalyticsSessionSummary>((session) => ({
        id: session.id,
        broadcastEventId: session.broadcastEventId,
        startedAt: session.startedAt,
        endedAt: session.endedAt,
        maximumPositionMs: session.maximumPositionMs,
        watchedPercentage: session.watchedPercentage,
        countedAsView: session.countedAsView,
        completed: session.completed,
        startupTimeMs: session.startupTimeMs,
        device: {
          id: session.device.id,
          deviceUuid: session.device.deviceUuid,
          name: session.device.name,
          platform: session.device.platform,
        },
        video: {
          id: session.video.id,
          title: session.video.titleEn,
        },
      })),
    };
  }

  async listSessionExportRows(range: AnalyticsRange): Promise<AnalyticsSessionExportRow[]> {
    const filter = buildSessionFilter(range);
    const sessions = await this.prisma.playbackSession.findMany({
      where: {
        startedAt: {
          gte: range.from,
          lte: range.to,
        },
        ...filter,
      },
      orderBy: { startedAt: "desc" },
      take: range.limit,
      select: {
        id: true,
        broadcastEventId: true,
        startedAt: true,
        endedAt: true,
        maximumPositionMs: true,
        watchedPercentage: true,
        countedAsView: true,
        completed: true,
        startupTimeMs: true,
        device: {
          select: {
            id: true,
            deviceUuid: true,
            name: true,
            platform: true,
          },
        },
        video: {
          select: {
            id: true,
            titleEn: true,
          },
        },
        _count: {
          select: {
            events: true,
          },
        },
      },
    });

    return sessions.map<AnalyticsSessionExportRow>((session) => ({
      id: session.id,
      broadcastEventId: session.broadcastEventId,
      startedAt: session.startedAt,
      endedAt: session.endedAt,
      maximumPositionMs: session.maximumPositionMs,
      watchedPercentage: session.watchedPercentage,
      countedAsView: session.countedAsView,
      completed: session.completed,
      startupTimeMs: session.startupTimeMs,
      eventCount: session._count.events,
      device: {
        id: session.device.id,
        deviceUuid: session.device.deviceUuid,
        name: session.device.name,
        platform: session.device.platform,
      },
      video: {
        id: session.video.id,
        title: session.video.titleEn,
      },
    }));
  }

  async getErrorOverview(range: AnalyticsRange): Promise<AnalyticsErrorOverview> {
    const errorWhere = {
      occurredAt: {
        gte: range.from,
        lte: range.to,
      },
      ...buildDeviceErrorFilter(range),
    };

    const [
      totalErrors,
      uniqueDeviceGroups,
      severityGroups,
      codeGroups,
      resolvedCount,
      unresolvedCount,
      recentErrors,
    ] = await Promise.all([
      this.prisma.deviceError.count({ where: errorWhere }),
      this.prisma.deviceError.groupBy({
        by: ["deviceId"],
        where: errorWhere,
      }),
      this.prisma.deviceError.groupBy({
        by: ["severity"],
        where: errorWhere,
        _count: { _all: true },
      }),
      this.prisma.deviceError.groupBy({
        by: ["code", "severity"],
        where: errorWhere,
        _count: { _all: true },
      }),
      this.prisma.deviceError.count({
        where: {
          ...errorWhere,
          resolvedAt: { not: null },
        },
      }),
      this.prisma.deviceError.count({
        where: {
          ...errorWhere,
          resolvedAt: null,
        },
      }),
      this.prisma.deviceError.findMany({
        where: errorWhere,
        orderBy: { occurredAt: "desc" },
        take: range.limit,
        select: {
          id: true,
          deviceId: true,
          videoId: true,
          severity: true,
          code: true,
          message: true,
          appVersion: true,
          occurredAt: true,
          resolvedAt: true,
          device: {
            select: {
              deviceUuid: true,
              name: true,
            },
          },
          video: {
            select: {
              titleEn: true,
            },
          },
        },
      }),
    ]);

    // Build error trend from recent errors
    const trendMap = new Map<string, number>();
    for (const error of recentErrors) {
      const dateKey = error.occurredAt.toISOString().slice(0, 10);
      trendMap.set(dateKey, (trendMap.get(dateKey) ?? 0) + 1);
    }
    const errorTrend: AnalyticsErrorTrendPoint[] = [];
    for (const [date, count] of trendMap) {
      errorTrend.push({ date, count });
    }
    errorTrend.sort((a, b) => a.date.localeCompare(b.date));

    return {
      summary: {
        totalErrors,
        uniqueDevices: uniqueDeviceGroups.length,
        bySeverity: severityGroups.map<AnalyticsErrorSeverityCount>((group) => ({
          severity: group.severity,
          count: group._count._all,
        })),
        resolvedCount,
        unresolvedCount,
      },
      errorTrend,
      topErrorCodes: [...codeGroups]
        .sort((left, right) => right._count._all - left._count._all)
        .slice(0, 10)
        .map<AnalyticsErrorCodeSummary>((group) => ({
          code: group.code,
          severity: group.severity,
          count: group._count._all,
        })),
      recentErrors: recentErrors.map<AnalyticsErrorRow>((error) => ({
        id: error.id,
        deviceId: error.deviceId,
        deviceUuid: error.device.deviceUuid,
        deviceName: error.device.name,
        videoId: error.videoId,
        videoTitle: error.video?.titleEn ?? null,
        severity: error.severity,
        code: error.code,
        message: error.message,
        appVersion: error.appVersion,
        occurredAt: error.occurredAt,
        resolvedAt: error.resolvedAt,
      })),
    };
  }

  async getDailyAggregates(from: Date, to: Date): Promise<DailyAnalyticsOverview> {
    const dayEnd = new Date(to.getTime() + 86_400_000);
    const aggregates = await this.prisma.dailyAnalyticsAggregate.findMany({
      where: {
        date: {
          gte: from,
          lt: dayEnd,
        },
      },
      orderBy: { date: "asc" },
    });

    const rows: DailyAggregateRow[] = aggregates.map((agg) => {
      const topVideosArr: DailyAggregateRow["topVideos"] = [];
      const topDevicesArr: DailyAggregateRow["topDevices"] = [];
      const eventTypeArr: DailyAggregateRow["eventTypeCounts"] = [];
      const errorCodesArr: DailyAggregateRow["topErrorCodes"] = [];
      const errSeverityArr: { severity: string; count: number }[] = [];

      if (Array.isArray(agg.topVideos)) {
        for (const v of agg.topVideos as Array<Record<string, unknown>>) {
          topVideosArr.push({
            videoId: String(v.videoId ?? ""),
            title: String(v.title ?? ""),
            sessionCount: Number(v.sessionCount ?? 0),
            averageWatchedPercentage: Number(v.averageWatchedPercentage ?? 0),
            totalWatchTimeMs: Number(v.totalWatchTimeMs ?? 0),
          });
        }
      }

      if (Array.isArray(agg.topDevices)) {
        for (const d of agg.topDevices as Array<Record<string, unknown>>) {
          topDevicesArr.push({
            deviceId: String(d.deviceId ?? ""),
            deviceName: d.deviceName != null ? String(d.deviceName) : null,
            sessionCount: Number(d.sessionCount ?? 0),
          });
        }
      }

      if (Array.isArray(agg.eventTypeCounts)) {
        for (const e of agg.eventTypeCounts as Array<Record<string, unknown>>) {
          eventTypeArr.push({
            type: String(e.type ?? ""),
            count: Number(e.count ?? 0),
          });
        }
      }

      if (Array.isArray(agg.topErrorCodes)) {
        for (const e of agg.topErrorCodes as Array<Record<string, unknown>>) {
          errorCodesArr.push({
            code: String(e.code ?? ""),
            severity: String(e.severity ?? ""),
            count: Number(e.count ?? 0),
          });
        }
      }

      if (Array.isArray(agg.errorSeverityCounts)) {
        for (const e of agg.errorSeverityCounts as Array<Record<string, unknown>>) {
          errSeverityArr.push({
            severity: String(e.severity ?? ""),
            count: Number(e.count ?? 0),
          });
        }
      }

      return {
        date: agg.date.toISOString(),
        totalSessions: agg.totalSessions,
        completedSessions: agg.completedSessions,
        totalViews: agg.totalViews,
        totalEvents: agg.totalEvents,
        uniqueDevices: agg.uniqueDevices,
        uniqueVideos: agg.uniqueVideos,
        averageWatchedPercentage: agg.averageWatchedPercentage,
        averageStartupTimeMs: agg.averageStartupTimeMs,
        totalErrors: agg.totalErrors,
        resolvedErrors: agg.resolvedErrors,
        uniqueErrorDevices: agg.uniqueErrorDevices,
        topVideos: topVideosArr,
        topDevices: topDevicesArr,
        eventTypeCounts: eventTypeArr,
        errorSeverityCounts: errSeverityArr,
        topErrorCodes: errorCodesArr,
      };
    });

    // Compute rolled-up summary across all days
    let totalSessions = 0;
    let completedSessions = 0;
    let totalViews = 0;
    let totalEvents = 0;
    const uniqueDeviceSet = new Set<string>();
    const uniqueVideoSet = new Set<string>();
    let totalWatchedPctAccum = 0;
    let startupTimeCount = 0;
    let startupTimeMsSum = 0;
    let totalErrorsAccum = 0;

    const videoSessionMap = new Map<string, { title: string; sessionCount: number; averageWatchedPercentage: number; totalWatchTimeMs: number }>();
    const eventTypeAccum = new Map<string, number>();
    const errorCodeAccum = new Map<string, { severity: string; count: number }>();

    for (const row of rows) {
      totalSessions += row.totalSessions;
      completedSessions += row.completedSessions;
      totalViews += row.totalViews;
      totalEvents += row.totalEvents;
      totalErrorsAccum += row.totalErrors;

      // Merge unique device/video counts across days (approximation)
      for (const v of row.topVideos) {
        const existing = videoSessionMap.get(v.videoId);
        if (existing) {
          existing.sessionCount += v.sessionCount;
          existing.totalWatchTimeMs += v.totalWatchTimeMs;
          existing.averageWatchedPercentage = Math.max(existing.averageWatchedPercentage, v.averageWatchedPercentage);
        } else {
          videoSessionMap.set(v.videoId, { ...v });
        }
      }

      for (const e of row.eventTypeCounts) {
        eventTypeAccum.set(e.type, (eventTypeAccum.get(e.type) ?? 0) + e.count);
      }

      for (const e of row.topErrorCodes) {
        const key = `${e.code}:${e.severity}`;
        const existing = errorCodeAccum.get(key);
        if (existing) {
          existing.count += e.count;
        } else {
          errorCodeAccum.set(key, { severity: e.severity, count: e.count });
        }
      }

      // Approximate: count unique per day in aggregate (true cross-day dedup needs raw data)
      uniqueDeviceSet.add(`day_${row.date}`);
      uniqueVideoSet.add(`day_${row.date}`);
    }

    // Weighted average watched percentage
    if (totalSessions > 0) {
      for (const row of rows) {
        totalWatchedPctAccum += row.averageWatchedPercentage * row.totalSessions;
      }
    }

    if (startupTimeCount > 0) {
      for (const row of rows) {
        if (row.averageStartupTimeMs !== null && row.totalSessions > 0) {
          startupTimeMsSum += row.averageStartupTimeMs * row.totalSessions;
          startupTimeCount += row.totalSessions;
        }
      }
    }

    // Merge top videos across days, sorted by total session count
    const mergedTopVideos = [...videoSessionMap.entries()]
      .map(([videoId, info]) => ({ videoId, ...info }))
      .sort((a, b) => b.sessionCount - a.sessionCount)
      .slice(0, 10);

    const mergedEventTypes = [...eventTypeAccum.entries()]
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => b.count - a.count);

    const mergedErrorCodes = [...errorCodeAccum.entries()]
      .map(([key, info]) => ({ code: key.split(":")[0], severity: info.severity, count: info.count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    return {
      aggregates: rows,
      summary: {
        totalSessions,
        completedSessions,
        totalViews,
        totalEvents,
        uniqueDevices: rows.reduce((s, r) => Math.max(s, r.uniqueDevices), 0),
        uniqueVideos: rows.reduce((s, r) => Math.max(s, r.uniqueVideos), 0),
        averageWatchedPercentage:
          totalSessions > 0 ? Math.round((totalWatchedPctAccum / totalSessions) * 10) / 10 : 0,
        averageStartupTimeMs:
          startupTimeCount > 0
            ? Math.round((startupTimeMsSum / startupTimeCount) * 10) / 10
            : null,
        totalErrors: totalErrorsAccum,
        totalDays: rows.length,
      },
      topVideos: mergedTopVideos,
      eventTypeCounts: mergedEventTypes,
      topErrorCodes: mergedErrorCodes,
    };
  }
}

function buildSessionFilter(
  range: AnalyticsRange,
): Record<string, unknown> {
  const filter: Record<string, unknown> = {};

  if (range.deviceId) {
    filter.deviceId = range.deviceId;
  }

  if (range.videoId) {
    filter.videoId = range.videoId;
  }

  return filter;
}

function buildEventFilter(
  range: AnalyticsRange,
): Record<string, unknown> {
  const filter: Record<string, unknown> = {};

  if (range.deviceId) {
    filter.deviceId = range.deviceId;
  }

  if (range.videoId) {
    filter.videoId = range.videoId;
  }

  return filter;
}

function buildDeviceErrorFilter(
  range: AnalyticsRange,
): Record<string, unknown> {
  const filter: Record<string, unknown> = {};

  if (range.deviceId) {
    filter.deviceId = range.deviceId;
  }

  if (range.videoId) {
    filter.videoId = range.videoId;
  }

  return filter;
}

function roundMetric(value: number): number {
  return Math.round(value * 10) / 10;
}

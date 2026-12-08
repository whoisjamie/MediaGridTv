import type { PrismaClient } from "@mediagrid/database";

export type AnalyticsAggregateResult = {
  date: string;
  totalSessions: number;
  totalErrors: number;
  completedAt: string;
};

export class AnalyticsAggregator {
  constructor(private readonly prisma: PrismaClient) {}

  /**
   * Compute daily aggregates for the given date (UTC) and upsert into
   * DailyAnalyticsAggregate. Skips if already computed for that date.
   */
  async aggregateDay(date: Date): Promise<AnalyticsAggregateResult> {
    const dayStart = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
    const dayEnd = new Date(dayStart.getTime() + 86_400_000);

    const [
      sessionAgg,
      completedSessions,
      totalViews,
      totalEvents,
      uniqueDeviceGroups,
      uniqueVideoGroups,
      eventGroups,
      errorCount,
      resolvedErrors,
      errorDeviceGroups,
      errorSeverityGroups,
      errorCodeGroups,
      videoGroups,
    ] = await Promise.all([
      this.prisma.playbackSession.aggregate({
        where: { startedAt: { gte: dayStart, lt: dayEnd } },
        _count: { _all: true },
        _avg: { watchedPercentage: true, startupTimeMs: true },
      }),
      this.prisma.playbackSession.count({
        where: { startedAt: { gte: dayStart, lt: dayEnd }, completed: true },
      }),
      this.prisma.playbackSession.count({
        where: { startedAt: { gte: dayStart, lt: dayEnd }, countedAsView: true },
      }),
      this.prisma.playbackEvent.count({
        where: { occurredAt: { gte: dayStart, lt: dayEnd } },
      }),
      this.prisma.playbackSession.groupBy({
        by: ["deviceId"],
        where: { startedAt: { gte: dayStart, lt: dayEnd } },
      }),
      this.prisma.playbackSession.groupBy({
        by: ["videoId"],
        where: { startedAt: { gte: dayStart, lt: dayEnd } },
      }),
      this.prisma.playbackEvent.groupBy({
        by: ["type"],
        where: { occurredAt: { gte: dayStart, lt: dayEnd } },
        _count: { _all: true },
      }),
      this.prisma.deviceError.count({
        where: { occurredAt: { gte: dayStart, lt: dayEnd } },
      }),
      this.prisma.deviceError.count({
        where: { occurredAt: { gte: dayStart, lt: dayEnd }, resolvedAt: { not: null } },
      }),
      this.prisma.deviceError.groupBy({
        by: ["deviceId"],
        where: { occurredAt: { gte: dayStart, lt: dayEnd } },
      }),
      this.prisma.deviceError.groupBy({
        by: ["severity"],
        where: { occurredAt: { gte: dayStart, lt: dayEnd } },
        _count: { _all: true },
      }),
      this.prisma.deviceError.groupBy({
        by: ["code", "severity"],
        where: { occurredAt: { gte: dayStart, lt: dayEnd } },
        _count: { _all: true },
      }),
      this.prisma.playbackSession.groupBy({
        by: ["videoId"],
        where: { startedAt: { gte: dayStart, lt: dayEnd } },
        _count: { _all: true },
        _avg: { watchedPercentage: true },
        _sum: { maximumPositionMs: true },
      }),
    ]);

    // Fetch video titles for top videos
    const videoIdList = [...videoGroups]
      .sort((a, b) => b._count._all - a._count._all)
      .slice(0, 10)
      .map((g) => g.videoId);
    const videos = videoIdList.length
      ? await this.prisma.video.findMany({
          where: { id: { in: videoIdList } },
          select: { id: true, titleEn: true },
        })
      : [];
    const videoTitles = new Map(videos.map((v) => [v.id, v.titleEn]));
    const totalSessions = sessionAgg._count._all;

    const topVideos = videoGroups
      .sort((a, b) => b._count._all - a._count._all)
      .slice(0, 10)
      .map((g) => ({
        videoId: g.videoId,
        title: videoTitles.get(g.videoId) ?? "Unknown video",
        sessionCount: g._count._all,
        averageWatchedPercentage: Math.round((g._avg.watchedPercentage ?? 0) * 10) / 10,
        totalWatchTimeMs: g._sum.maximumPositionMs ?? 0,
      }));

    const eventTypeCounts = eventGroups
      .map((g) => ({ type: g.type, count: g._count._all }))
      .sort((a, b) => b.count - a.count);

    const errorSeverityCounts = errorSeverityGroups
      .map((g) => ({ severity: g.severity, count: g._count._all }))
      .sort((a, b) => b.count - a.count);

    const topErrorCodes = [...errorCodeGroups]
      .sort((a, b) => b._count._all - a._count._all)
      .slice(0, 10)
      .map((g) => ({ code: g.code, severity: g.severity, count: g._count._all }));

    const payload = {
      totalSessions,
      completedSessions,
      totalViews,
      totalEvents,
      uniqueDevices: uniqueDeviceGroups.length,
      uniqueVideos: uniqueVideoGroups.length,
      averageWatchedPercentage:
        totalSessions > 0 ? Math.round((sessionAgg._avg.watchedPercentage ?? 0) * 10) / 10 : 0,
      averageStartupTimeMs:
        sessionAgg._avg.startupTimeMs === null
          ? null
          : Math.round((sessionAgg._avg.startupTimeMs ?? 0) * 10) / 10,
      totalErrors: errorCount,
      resolvedErrors,
      uniqueErrorDevices: errorDeviceGroups.length,
      topVideos,
      topDevices: [],
      eventTypeCounts,
      errorSeverityCounts,
      topErrorCodes,
    };

    await this.prisma.dailyAnalyticsAggregate.upsert({
      where: { date: dayStart },
      create: { date: dayStart, ...payload },
      update: payload,
    });

    return {
      date: dayStart.toISOString(),
      totalSessions,
      totalErrors: errorCount,
      completedAt: new Date().toISOString(),
    };
  }

  /**
   * Aggregate all days from the latest existing aggregate to yesterday.
   * Returns results for each day that was aggregated.
   */
  async catchUp(now = new Date()): Promise<AnalyticsAggregateResult[]> {
    // Find the latest aggregate date
    const latest = await this.prisma.dailyAnalyticsAggregate.findFirst({
      orderBy: { date: "desc" },
      select: { date: true },
    });

    const startDate = latest
      ? new Date(latest.date.getTime() + 86_400_000)
      : new Date(Date.UTC(2026, 0, 1));

    const yesterday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

    if (startDate >= yesterday) {
      return [];
    }

    const results: AnalyticsAggregateResult[] = [];
    const cursor = new Date(startDate);

    while (cursor < yesterday) {
      const result = await this.aggregateDay(cursor);
      results.push(result);
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    return results;
  }
}

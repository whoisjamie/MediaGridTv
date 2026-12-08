import { assertAnalyticsRange } from "./analytics.policy";
import type { AnalyticsRepository } from "./analytics.repository";
import type {
  AnalyticsRange,
  AnalyticsRangeInput,
  AnalyticsSessionExportRow,
  PublicAnalyticsErrorOverview,
  PublicAnalyticsOverview,
  PublicDailyAnalyticsOverview,
} from "./analytics.types";

const defaultRangeMs = 7 * 24 * 60 * 60 * 1_000;

export class AnalyticsService {
  constructor(private readonly analyticsRepository: AnalyticsRepository) {}

  async getOverview(input: AnalyticsRangeInput): Promise<PublicAnalyticsOverview> {
    const range = normalizeRange(input);
    const overview = await this.analyticsRepository.getOverview(range);

    return {
      summary: {
        ...overview.summary,
        from: overview.summary.from.toISOString(),
        to: overview.summary.to.toISOString(),
      },
      topVideos: overview.topVideos,
      topDevices: overview.topDevices.map((device) => ({
        ...device,
        lastSeenAt: device.lastSeenAt?.toISOString() ?? null,
      })),
      eventCounts: overview.eventCounts,
      recentSessions: overview.recentSessions.map((session) => ({
        ...session,
        startedAt: session.startedAt.toISOString(),
        endedAt: session.endedAt?.toISOString() ?? null,
      })),
    };
  }

  async getSessionExportCsv(input: AnalyticsRangeInput): Promise<{
    filename: string;
    csv: string;
  }> {
    const range = normalizeRange({
      ...input,
      limit: input.limit ?? 1_000,
    });
    const rows = await this.analyticsRepository.listSessionExportRows(range);

    return {
      filename: `mediagrid-playback-sessions-${range.from.toISOString().slice(0, 10)}-${range.to
        .toISOString()
        .slice(0, 10)}.csv`,
      csv: toSessionCsv(rows),
    };
  }

  async getErrorOverview(input: AnalyticsRangeInput): Promise<PublicAnalyticsErrorOverview> {
    const range = normalizeRange(input);
    const errorOverview = await this.analyticsRepository.getErrorOverview(range);

    return {
      summary: {
        totalErrors: errorOverview.summary.totalErrors,
        uniqueDevices: errorOverview.summary.uniqueDevices,
        bySeverity: errorOverview.summary.bySeverity.map((s) => ({
          severity: s.severity,
          count: s.count,
        })),
        resolvedCount: errorOverview.summary.resolvedCount,
        unresolvedCount: errorOverview.summary.unresolvedCount,
      },
      errorTrend: errorOverview.errorTrend,
      topErrorCodes: errorOverview.topErrorCodes,
      recentErrors: errorOverview.recentErrors.map((error) => ({
        ...error,
        occurredAt: error.occurredAt.toISOString(),
        resolvedAt: error.resolvedAt?.toISOString() ?? null,
      })),
    };
  }

  async getDailyAggregates(input: {
    from?: string;
    to?: string;
  }): Promise<PublicDailyAnalyticsOverview> {
    const to = input.to ? new Date(input.to) : new Date();
    const from = input.from ? new Date(input.from) : new Date(to.getTime() - 7 * 86_400_000);

    return this.analyticsRepository.getDailyAggregates(from, to);
  }
}

function normalizeRange(input: AnalyticsRangeInput): AnalyticsRange {
  const to = input.to ? new Date(input.to) : new Date();
  const from = input.from ? new Date(input.from) : new Date(to.getTime() - defaultRangeMs);
  const range: AnalyticsRange = {
    from,
    to,
    limit: input.limit ?? 10,
  };

  if (input.deviceId) {
    range.deviceId = input.deviceId;
  }

  if (input.videoId) {
    range.videoId = input.videoId;
  }

  assertAnalyticsRange(range);

  return range;
}

function toSessionCsv(rows: AnalyticsSessionExportRow[]): string {
  const header = [
    "session_id",
    "broadcast_event_id",
    "started_at",
    "ended_at",
    "device_id",
    "device_uuid",
    "device_name",
    "platform",
    "video_id",
    "video_title",
    "maximum_position_ms",
    "watched_percentage",
    "counted_as_view",
    "completed",
    "startup_time_ms",
    "event_count",
  ];
  const body = rows.map((row) =>
    [
      row.id,
      row.broadcastEventId ?? "",
      row.startedAt.toISOString(),
      row.endedAt?.toISOString() ?? "",
      row.device.id,
      row.device.deviceUuid,
      row.device.name ?? "",
      row.device.platform,
      row.video.id,
      row.video.title,
      row.maximumPositionMs.toString(),
      row.watchedPercentage.toString(),
      row.countedAsView ? "true" : "false",
      row.completed ? "true" : "false",
      row.startupTimeMs?.toString() ?? "",
      row.eventCount.toString(),
    ]
      .map(escapeCsvCell)
      .join(","),
  );

  return [header.join(","), ...body].join("\n");
}

function escapeCsvCell(value: string): string {
  if (!/[",\n\r]/.test(value)) {
    return value;
  }

  return `"${value.replaceAll('"', '""')}"`;
}

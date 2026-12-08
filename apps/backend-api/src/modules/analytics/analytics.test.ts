import { describe, expect, it } from "vitest";
import { buildApp } from "../../app";
import type { AuthRepository } from "../auth/auth.repository";
import { hashPassword } from "../auth/auth.service";
import type { AdminAuthUser, AdminSession } from "../auth/auth.types";
import type { AnalyticsRepository } from "./analytics.repository";
import type {
  AnalyticsErrorOverview,
  AnalyticsOverview,
  AnalyticsRange,
  AnalyticsSessionExportRow,
  DailyAnalyticsOverview,
} from "./analytics.types";

const adminId = "11111111-1111-4111-8111-111111111111";
const sessionId = "22222222-2222-4222-8222-222222222222";

describe("admin analytics routes", () => {
  it("returns playback analytics for authenticated administrators", async () => {
    const { app, analyticsRepository } = await buildAnalyticsApp();
    const accessToken = await loginAdmin(app);

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/admin/analytics?from=2026-07-01T00:00:00.000Z&to=2026-07-03T00:00:00.000Z&limit=5",
      headers: {
        authorization: `Bearer ${accessToken}`,
      },
    });

    await app.close();

    expect(response.statusCode).toBe(200);
    expect(analyticsRepository.lastRange).toMatchObject({
      from: new Date("2026-07-01T00:00:00.000Z"),
      to: new Date("2026-07-03T00:00:00.000Z"),
      limit: 5,
    });
    expect(response.json()).toMatchObject({
      data: {
        analytics: {
          summary: {
            from: "2026-07-01T00:00:00.000Z",
            to: "2026-07-03T00:00:00.000Z",
            totalSessions: 3,
            completedSessions: 2,
            totalViews: 2,
            totalEvents: 7,
            uniqueDevices: 2,
            uniqueVideos: 1,
            averageWatchedPercentage: 76.7,
            averageStartupTimeMs: 420,
          },
          topVideos: [
            {
              title: "Safety loop",
              sessionCount: 3,
              viewCount: 2,
            },
          ],
          topDevices: [
            {
              deviceUuid: "33333333-3333-4333-8333-333333333333",
              name: "Lobby TV",
              eventCount: 5,
              lastSeenAt: "2026-07-03T09:00:00.000Z",
            },
          ],
          eventCounts: [
            {
              type: "PROGRESS",
              count: 4,
            },
          ],
          recentSessions: [
            {
              device: {
                name: "Lobby TV",
              },
              video: {
                title: "Safety loop",
              },
              countedAsView: true,
            },
          ],
        },
      },
    });
  });

  it("requires administrator authentication", async () => {
    const { app } = await buildAnalyticsApp();

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/admin/analytics",
    });

    await app.close();

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({
      error: {
        code: "AUTH_MISSING_ACCESS_TOKEN",
      },
    });
  });

  it("exports bounded playback sessions as CSV for authenticated administrators", async () => {
    const { app, analyticsRepository } = await buildAnalyticsApp();
    const accessToken = await loginAdmin(app);

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/admin/analytics/export?from=2026-07-01T00:00:00.000Z&to=2026-07-03T00:00:00.000Z&limit=50",
      headers: {
        authorization: `Bearer ${accessToken}`,
      },
    });

    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toContain("text/csv");
    expect(response.headers["content-disposition"]).toContain(
      'attachment; filename="mediagrid-playback-sessions-2026-07-01-2026-07-03.csv"',
    );
    expect(analyticsRepository.lastExportRange).toMatchObject({
      from: new Date("2026-07-01T00:00:00.000Z"),
      to: new Date("2026-07-03T00:00:00.000Z"),
      limit: 50,
    });
    expect(response.body).toContain(
      "session_id,broadcast_event_id,started_at,ended_at,device_id,device_uuid,device_name,platform,video_id,video_title,maximum_position_ms,watched_percentage,counted_as_view,completed,startup_time_ms,event_count",
    );
    expect(response.body).toContain(
      '66666666-6666-4666-8666-666666666666,77777777-7777-4777-8777-777777777777,2026-07-03T08:00:00.000Z,2026-07-03T08:01:00.000Z,55555555-5555-4555-8555-555555555555,33333333-3333-4333-8333-333333333333,"Lobby, East TV",TIZEN,44444444-4444-4444-8444-444444444444,"Safety ""Loop""",60000,100,true,true,300,6',
    );
  });

  it("rejects invalid date ranges", async () => {
    const { app } = await buildAnalyticsApp();
    const accessToken = await loginAdmin(app);

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/admin/analytics?from=2026-07-03T00:00:00.000Z&to=2026-07-01T00:00:00.000Z",
      headers: {
        authorization: `Bearer ${accessToken}`,
      },
    });

    await app.close();

    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({
      error: {
        code: "ANALYTICS_INVALID_RANGE",
      },
    });
  });
});

async function buildAnalyticsApp(): Promise<{
  app: Awaited<ReturnType<typeof buildApp>>;
  analyticsRepository: InMemoryAnalyticsRepository;
}> {
  const authRepository = new InMemoryAuthRepository();
  const analyticsRepository = new InMemoryAnalyticsRepository();
  const app = await buildApp({
    enableInfrastructure: false,
    authRepository,
    analyticsRepository,
  });

  return { app, analyticsRepository };
}

async function loginAdmin(app: Awaited<ReturnType<typeof buildApp>>): Promise<string> {
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/admin/auth/login",
    payload: {
      login: "admin",
      password: "correct-password",
    },
  });

  return response.json().data.tokens.accessToken;
}

class InMemoryAnalyticsRepository implements AnalyticsRepository {
  lastRange: AnalyticsRange | null = null;
  lastExportRange: AnalyticsRange | null = null;

  async getOverview(range: AnalyticsRange): Promise<AnalyticsOverview> {
    this.lastRange = range;

    return {
      summary: {
        from: range.from,
        to: range.to,
        totalSessions: 3,
        completedSessions: 2,
        totalViews: 2,
        totalEvents: 7,
        uniqueDevices: 2,
        uniqueVideos: 1,
        averageWatchedPercentage: 76.7,
        averageStartupTimeMs: 420,
      },
      topVideos: [
        {
          videoId: "44444444-4444-4444-8444-444444444444",
          title: "Safety loop",
          sessionCount: 3,
          viewCount: 2,
          completedCount: 2,
          averageWatchedPercentage: 76.7,
          totalWatchTimeMs: 180_000,
        },
      ],
      topDevices: [
        {
          deviceId: "55555555-5555-4555-8555-555555555555",
          deviceUuid: "33333333-3333-4333-8333-333333333333",
          name: "Lobby TV",
          platform: "TIZEN",
          sessionCount: 2,
          eventCount: 5,
          lastSeenAt: new Date("2026-07-03T09:00:00.000Z"),
        },
      ],
      eventCounts: [
        {
          type: "PROGRESS",
          count: 4,
        },
      ],
      recentSessions: [
        {
          id: "66666666-6666-4666-8666-666666666666",
          broadcastEventId: "77777777-7777-4777-8777-777777777777",
          startedAt: new Date("2026-07-03T08:00:00.000Z"),
          endedAt: new Date("2026-07-03T08:01:00.000Z"),
          maximumPositionMs: 60_000,
          watchedPercentage: 100,
          countedAsView: true,
          completed: true,
          startupTimeMs: 300,
          device: {
            id: "55555555-5555-4555-8555-555555555555",
            deviceUuid: "33333333-3333-4333-8333-333333333333",
            name: "Lobby TV",
            platform: "TIZEN",
            },
          video: {
            id: "44444444-4444-4444-8444-444444444444",
            title: "Safety loop",
          },
        },
      ],
    };
  }

  async listSessionExportRows(range: AnalyticsRange): Promise<AnalyticsSessionExportRow[]> {
    this.lastExportRange = range;

    return [
      {
        id: "66666666-6666-4666-8666-666666666666",
        broadcastEventId: "77777777-7777-4777-8777-777777777777",
        startedAt: new Date("2026-07-03T08:00:00.000Z"),
        endedAt: new Date("2026-07-03T08:01:00.000Z"),
        maximumPositionMs: 60_000,
        watchedPercentage: 100,
        countedAsView: true,
        completed: true,
        startupTimeMs: 300,
        eventCount: 6,
        device: {
          id: "55555555-5555-4555-8555-555555555555",
          deviceUuid: "33333333-3333-4333-8333-333333333333",
          name: "Lobby, East TV",
          platform: "TIZEN",
        },
        video: {
          id: "44444444-4444-4444-8444-444444444444",
          title: 'Safety "Loop"',
        },
      },
    ];
  }

  async getErrorOverview(range: AnalyticsRange): Promise<AnalyticsErrorOverview> {
    this.lastRange = range;

    return {
      summary: {
        totalErrors: 5,
        uniqueDevices: 2,
        bySeverity: [
          { severity: "ERROR", count: 3 },
          { severity: "WARNING", count: 2 },
        ],
        resolvedCount: 1,
        unresolvedCount: 4,
      },
      errorTrend: [
        { date: "2026-07-03", count: 3 },
        { date: "2026-07-04", count: 2 },
      ],
      topErrorCodes: [
        { code: "NETWORK_TIMEOUT", severity: "ERROR", count: 2 },
        { code: "BUFFER_UNDERRUN", severity: "WARNING", count: 2 },
        { code: "DECODE_FAILURE", severity: "ERROR", count: 1 },
      ],
      recentErrors: [
        {
          id: "error-1",
          deviceId: "55555555-5555-4555-8555-555555555555",
          deviceUuid: "33333333-3333-4333-8333-333333333333",
          deviceName: "Lobby TV",
          videoId: "44444444-4444-4444-8444-444444444444",
          videoTitle: "Safety loop",
          severity: "ERROR",
          code: "NETWORK_TIMEOUT",
          message: "Connection timed out after 30s",
          appVersion: "1.0.0",
          occurredAt: new Date("2026-07-04T10:00:00.000Z"),
          resolvedAt: null,
        },
        {
          id: "error-2",
          deviceId: "55555555-5555-4555-8555-555555555555",
          deviceUuid: "33333333-3333-4333-8333-333333333333",
          deviceName: "Lobby TV",
          videoId: null,
          videoTitle: null,
          severity: "WARNING",
          code: "BUFFER_UNDERRUN",
          message: "Buffer level dropped below threshold",
          appVersion: "1.0.0",
          occurredAt: new Date("2026-07-03T14:30:00.000Z"),
          resolvedAt: new Date("2026-07-03T15:00:00.000Z"),
        },
      ],
    };
  }

  async getDailyAggregates(): Promise<DailyAnalyticsOverview> {
    return {
      aggregates: [],
      summary: {
        totalSessions: 0,
        completedSessions: 0,
        totalViews: 0,
        totalEvents: 0,
        uniqueDevices: 0,
        uniqueVideos: 0,
        averageWatchedPercentage: 0,
        averageStartupTimeMs: null,
        totalErrors: 0,
        totalDays: 0,
      },
      topVideos: [],
      eventTypeCounts: [],
      topErrorCodes: [],
    };
  }
}

class InMemoryAuthRepository implements AuthRepository {
  private admin?: AdminAuthUser;
  private session?: AdminSession;

  async findActiveAdminByLogin(): Promise<AdminAuthUser | null> {
    this.admin ??= {
      id: adminId,
      email: "admin@example.test",
      username: "admin",
      passwordHash: await hashPassword("correct-password"),
      role: "SUPER_ADMIN",
      isActive: true,
    };

    return this.admin;
  }

  async findActiveAdminById(adminUserId: string): Promise<AdminAuthUser | null> {
    return this.admin && this.admin.id === adminUserId ? this.admin : null;
  }

  async updateLastLoginAt(): Promise<void> {}

  async createSession(input: {
    adminUserId: string;
    refreshTokenHash: string;
    expiresAt: Date;
  }): Promise<AdminSession> {
    this.session = {
      id: sessionId,
      adminUserId: input.adminUserId,
      refreshTokenHash: input.refreshTokenHash,
      expiresAt: input.expiresAt,
      revokedAt: null,
    };

    return this.session;
  }

  async findActiveSessionById(id: string, now: Date): Promise<AdminSession | null> {
    if (!this.session || this.session.id !== id || this.session.expiresAt <= now) {
      return null;
    }

    return this.session;
  }

  async findActiveSessionByRefreshHash(): Promise<AdminSession | null> {
    return null;
  }

  async rotateSession(): Promise<AdminSession> {
    throw new Error("Not implemented.");
  }

  async revokeSession(): Promise<void> {}

  async createAuditLog(): Promise<void> {}
}

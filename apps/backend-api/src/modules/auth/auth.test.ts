import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildApp } from "../../app";
import { getPermissionsForRole } from "./auth.policy";
import type { AuthRepository } from "./auth.repository";
import { hashPassword } from "./auth.service";
import type { AdminAuthUser, AdminSession, AuditLogInput } from "./auth.types";

const adminId = "11111111-1111-4111-8111-111111111111";

describe("auth routes", () => {
  it("logs in an active administrator and returns tokens without password data", async () => {
    const { app, repository } = await buildAuthApp();

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/admin/auth/login",
      payload: {
        login: "admin@example.com",
        password: "correct-password",
      },
    });

    await app.close();

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.data.user).toEqual({
      id: adminId,
      email: "admin@example.com",
      username: "admin",
      role: "SUPER_ADMIN",
      permissions: getPermissionsForRole("SUPER_ADMIN"),
    });
    expect(body.data.user.passwordHash).toBeUndefined();
    expect(body.data.tokens.accessToken).toEqual(expect.any(String));
    expect(body.data.tokens.refreshToken).toEqual(expect.any(String));
    expect(body.data.tokens.expiresIn).toBe(900);
    expect(repository.auditLogs.map((entry) => entry.action)).toContain("ADMIN_LOGIN_SUCCEEDED");
  });

  it("rejects invalid administrator credentials with a generic auth error", async () => {
    const { app, repository } = await buildAuthApp();

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/admin/auth/login",
      payload: {
        login: "admin@example.com",
        password: "wrong-password",
      },
    });

    await app.close();

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({
      error: {
        code: "AUTH_INVALID_CREDENTIALS",
      },
    });
    expect(repository.auditLogs.map((entry) => entry.action)).toContain("ADMIN_LOGIN_FAILED");
  });

  it("rotates refresh tokens and rejects the previous refresh token", async () => {
    const { app } = await buildAuthApp();
    const loginResponse = await app.inject({
      method: "POST",
      url: "/api/v1/admin/auth/login",
      payload: {
        login: "admin",
        password: "correct-password",
      },
    });
    const originalRefreshToken = loginResponse.json().data.tokens.refreshToken;

    const refreshResponse = await app.inject({
      method: "POST",
      url: "/api/v1/admin/auth/refresh",
      payload: {
        refreshToken: originalRefreshToken,
      },
    });
    const nextRefreshToken = refreshResponse.json().data.tokens.refreshToken;

    const staleRefreshResponse = await app.inject({
      method: "POST",
      url: "/api/v1/admin/auth/refresh",
      payload: {
        refreshToken: originalRefreshToken,
      },
    });

    await app.close();

    expect(refreshResponse.statusCode).toBe(200);
    expect(nextRefreshToken).not.toBe(originalRefreshToken);
    expect(staleRefreshResponse.statusCode).toBe(401);
    expect(staleRefreshResponse.json()).toMatchObject({
      error: {
        code: "AUTH_INVALID_REFRESH_TOKEN",
      },
    });
  });

  it("returns the current administrator for a valid bearer access token", async () => {
    const { app } = await buildAuthApp();
    const loginResponse = await app.inject({
      method: "POST",
      url: "/api/v1/admin/auth/login",
      payload: {
        login: "admin@example.com",
        password: "correct-password",
      },
    });
    const accessToken = loginResponse.json().data.tokens.accessToken;

    const meResponse = await app.inject({
      method: "GET",
      url: "/api/v1/admin/auth/me",
      headers: {
        authorization: `Bearer ${accessToken}`,
      },
    });

    await app.close();

    expect(meResponse.statusCode).toBe(200);
    expect(meResponse.json()).toEqual({
      data: {
        user: {
          id: adminId,
          email: "admin@example.com",
          username: "admin",
          role: "SUPER_ADMIN",
          permissions: getPermissionsForRole("SUPER_ADMIN"),
        },
      },
    });
  });

  it("rejects current administrator requests without a bearer access token", async () => {
    const { app } = await buildAuthApp();

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/admin/auth/me",
    });

    await app.close();

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({
      error: {
        code: "AUTH_MISSING_ACCESS_TOKEN",
      },
    });
  });

  it("rejects access tokens after the backing session is revoked", async () => {
    const { app } = await buildAuthApp();
    const loginResponse = await app.inject({
      method: "POST",
      url: "/api/v1/admin/auth/login",
      payload: {
        login: "admin@example.com",
        password: "correct-password",
      },
    });
    const accessToken = loginResponse.json().data.tokens.accessToken;
    const refreshToken = loginResponse.json().data.tokens.refreshToken;
    await app.inject({
      method: "POST",
      url: "/api/v1/admin/auth/logout",
      payload: {
        refreshToken,
      },
    });

    const meResponse = await app.inject({
      method: "GET",
      url: "/api/v1/admin/auth/me",
      headers: {
        authorization: `Bearer ${accessToken}`,
      },
    });

    await app.close();

    expect(meResponse.statusCode).toBe(401);
    expect(meResponse.json()).toMatchObject({
      error: {
        code: "AUTH_INVALID_ACCESS_TOKEN",
      },
    });
  });

  it("revokes active sessions on logout", async () => {
    const { app } = await buildAuthApp();
    const loginResponse = await app.inject({
      method: "POST",
      url: "/api/v1/admin/auth/login",
      payload: {
        login: "admin@example.com",
        password: "correct-password",
      },
    });
    const refreshToken = loginResponse.json().data.tokens.refreshToken;

    const logoutResponse = await app.inject({
      method: "POST",
      url: "/api/v1/admin/auth/logout",
      payload: {
        refreshToken,
      },
    });
    const secondLogoutResponse = await app.inject({
      method: "POST",
      url: "/api/v1/admin/auth/logout",
      payload: {
        refreshToken,
      },
    });

    await app.close();

    expect(logoutResponse.statusCode).toBe(200);
    expect(logoutResponse.json()).toEqual({ data: { revoked: true } });
    expect(secondLogoutResponse.statusCode).toBe(200);
    expect(secondLogoutResponse.json()).toEqual({ data: { revoked: false } });
  });
});

async function buildAuthApp(): Promise<{
  app: Awaited<ReturnType<typeof buildApp>>;
  repository: InMemoryAuthRepository;
}> {
  const repository = new InMemoryAuthRepository([
    {
      id: adminId,
      email: "admin@example.com",
      username: "admin",
      passwordHash: await hashPassword("correct-password"),
      role: "SUPER_ADMIN",
      isActive: true,
    },
  ]);
  const app = await buildApp({ enableInfrastructure: false, authRepository: repository });

  return { app, repository };
}

class InMemoryAuthRepository implements AuthRepository {
  readonly auditLogs: AuditLogInput[] = [];
  private readonly admins: AdminAuthUser[];
  private readonly sessions = new Map<string, AdminSession>();

  constructor(admins: AdminAuthUser[]) {
    this.admins = admins;
  }

  async findActiveAdminByLogin(login: string): Promise<AdminAuthUser | null> {
    const normalizedLogin = login.toLowerCase();

    return (
      this.admins.find(
        (admin) =>
          admin.isActive &&
          (admin.email.toLowerCase() === normalizedLogin || admin.username === login),
      ) ?? null
    );
  }

  async findActiveAdminById(adminUserId: string): Promise<AdminAuthUser | null> {
    return this.admins.find((admin) => admin.isActive && admin.id === adminUserId) ?? null;
  }

  async updateLastLoginAt(): Promise<void> {}

  async createSession(input: {
    adminUserId: string;
    refreshTokenHash: string;
    expiresAt: Date;
  }): Promise<AdminSession> {
    const session: AdminSession = {
      id: randomUUID(),
      adminUserId: input.adminUserId,
      refreshTokenHash: input.refreshTokenHash,
      expiresAt: input.expiresAt,
      revokedAt: null,
    };

    this.sessions.set(session.id, session);

    return session;
  }

  async findActiveSessionById(sessionId: string, now: Date): Promise<AdminSession | null> {
    const session = this.sessions.get(sessionId);

    if (!session || session.revokedAt || session.expiresAt.getTime() <= now.getTime()) {
      return null;
    }

    return session;
  }

  async findActiveSessionByRefreshHash(
    refreshTokenHash: string,
    now: Date,
  ): Promise<AdminSession | null> {
    return (
      [...this.sessions.values()].find(
        (session) =>
          session.refreshTokenHash === refreshTokenHash &&
          !session.revokedAt &&
          session.expiresAt.getTime() > now.getTime(),
      ) ?? null
    );
  }

  async rotateSession(
    sessionId: string,
    refreshTokenHash: string,
    expiresAt: Date,
  ): Promise<AdminSession> {
    const currentSession = this.sessions.get(sessionId);

    if (!currentSession) {
      throw new Error(`Missing test session ${sessionId}`);
    }

    const nextSession = {
      ...currentSession,
      refreshTokenHash,
      expiresAt,
    };

    this.sessions.set(sessionId, nextSession);

    return nextSession;
  }

  async revokeSession(sessionId: string, revokedAt: Date): Promise<void> {
    const currentSession = this.sessions.get(sessionId);

    if (currentSession) {
      this.sessions.set(sessionId, { ...currentSession, revokedAt });
    }
  }

  async createAuditLog(input: AuditLogInput): Promise<void> {
    this.auditLogs.push(input);
  }
}

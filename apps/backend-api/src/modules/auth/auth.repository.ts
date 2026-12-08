import { Prisma, type PrismaClient } from "@mediagrid/database";
import type {
  AdminAuthUser,
  AdminRole,
  AdminSession,
  AdminUserChangeResult,
  AdminUserSummary,
  AuditLogInput,
  CreateAdminUserInput,
} from "./auth.types";
import { AdminUserConflictError } from "./auth.errors";

export interface AuthRepository {
  findActiveAdminByLogin(login: string): Promise<AdminAuthUser | null>;
  findActiveAdminById(adminUserId: string): Promise<AdminAuthUser | null>;
  updateLastLoginAt(adminUserId: string, loggedInAt: Date): Promise<void>;
  createSession(input: {
    adminUserId: string;
    refreshTokenHash: string;
    ipAddress?: string;
    userAgent?: string;
    expiresAt: Date;
  }): Promise<AdminSession>;
  findActiveSessionById(sessionId: string, now: Date): Promise<AdminSession | null>;
  findActiveSessionByRefreshHash(refreshTokenHash: string, now: Date): Promise<AdminSession | null>;
  rotateSession(
    sessionId: string,
    refreshTokenHash: string,
    expiresAt: Date,
  ): Promise<AdminSession>;
  revokeSession(sessionId: string, revokedAt: Date): Promise<void>;
  createAuditLog(input: AuditLogInput): Promise<void>;
}

export interface AdminManagementRepository extends AuthRepository {
  listAdminUsers(): Promise<AdminUserSummary[]>;
  findAdminUserById(adminUserId: string): Promise<AdminUserSummary | null>;
  findAdminUserByEmailOrUsername(input: {
    email: string;
    username: string;
  }): Promise<AdminUserSummary | null>;
  createAdminUser(input: CreateAdminUserInput): Promise<AdminUserSummary>;
  updateAdminPassword(adminUserId: string, passwordHash: string): Promise<AdminUserSummary | null>;
  revokeAdminSessions(adminUserId: string, revokedAt: Date): Promise<number>;
  updateAdminUserSecurity(
    adminUserId: string,
    input: {
      role?: AdminRole;
      isActive?: boolean;
    },
  ): Promise<AdminUserChangeResult | null>;
}

export class PrismaAuthRepository implements AuthRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findActiveAdminByLogin(login: string): Promise<AdminAuthUser | null> {
    const normalizedLogin = login.toLowerCase();

    return this.prisma.adminUser.findFirst({
      where: {
        isActive: true,
        OR: [{ email: normalizedLogin }, { username: login }],
      },
      select: {
        id: true,
        email: true,
        username: true,
        passwordHash: true,
        role: true,
        isActive: true,
      },
    });
  }

  async findActiveAdminById(adminUserId: string): Promise<AdminAuthUser | null> {
    return this.prisma.adminUser.findFirst({
      where: {
        id: adminUserId,
        isActive: true,
      },
      select: {
        id: true,
        email: true,
        username: true,
        passwordHash: true,
        role: true,
        isActive: true,
      },
    });
  }

  async listAdminUsers(): Promise<AdminUserSummary[]> {
    return this.prisma.adminUser.findMany({
      select: adminUserSummarySelect,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
  }

  async findAdminUserById(adminUserId: string): Promise<AdminUserSummary | null> {
    return this.prisma.adminUser.findUnique({
      where: { id: adminUserId },
      select: adminUserSummarySelect,
    });
  }

  async findAdminUserByEmailOrUsername(input: {
    email: string;
    username: string;
  }): Promise<AdminUserSummary | null> {
    return this.prisma.adminUser.findFirst({
      where: {
        OR: [{ email: input.email }, { username: input.username }],
      },
      select: adminUserSummarySelect,
    });
  }

  async createAdminUser(input: CreateAdminUserInput): Promise<AdminUserSummary> {
    try {
      return await this.prisma.adminUser.create({
        data: {
          email: input.email,
          username: input.username,
          passwordHash: input.passwordHash,
          role: input.role,
          isActive: input.isActive,
        },
        select: adminUserSummarySelect,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new AdminUserConflictError();
      }

      throw error;
    }
  }

  async updateAdminUserSecurity(
    adminUserId: string,
    input: {
      role?: AdminRole;
      isActive?: boolean;
    },
  ): Promise<AdminUserChangeResult | null> {
    const before = await this.findAdminUserById(adminUserId);

    if (!before) {
      return null;
    }

    const after = await this.prisma.adminUser.update({
      where: { id: adminUserId },
      data: {
        ...(input.role !== undefined ? { role: input.role } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
      select: adminUserSummarySelect,
    });

    return { before, after };
  }

  async updateAdminPassword(
    adminUserId: string,
    passwordHash: string,
  ): Promise<AdminUserSummary | null> {
    const existingAdmin = await this.findAdminUserById(adminUserId);

    if (!existingAdmin) {
      return null;
    }

    return this.prisma.adminUser.update({
      where: { id: adminUserId },
      data: { passwordHash },
      select: adminUserSummarySelect,
    });
  }

  async revokeAdminSessions(adminUserId: string, revokedAt: Date): Promise<number> {
    const result = await this.prisma.adminSession.updateMany({
      where: {
        adminUserId,
        revokedAt: null,
        expiresAt: { gt: revokedAt },
      },
      data: { revokedAt },
    });

    return result.count;
  }

  async updateLastLoginAt(adminUserId: string, loggedInAt: Date): Promise<void> {
    await this.prisma.adminUser.update({
      where: { id: adminUserId },
      data: { lastLoginAt: loggedInAt },
    });
  }

  async createSession(input: {
    adminUserId: string;
    refreshTokenHash: string;
    ipAddress?: string;
    userAgent?: string;
    expiresAt: Date;
  }): Promise<AdminSession> {
    return this.prisma.adminSession.create({
      data: input,
      select: {
        id: true,
        adminUserId: true,
        refreshTokenHash: true,
        expiresAt: true,
        revokedAt: true,
        createdAt: true,
      },
    });
  }

  async findActiveSessionById(sessionId: string, now: Date): Promise<AdminSession | null> {
    return this.prisma.adminSession.findFirst({
      where: {
        id: sessionId,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      select: {
        id: true,
        adminUserId: true,
        refreshTokenHash: true,
        expiresAt: true,
        revokedAt: true,
        createdAt: true,
      },
    });
  }

  async findActiveSessionByRefreshHash(
    refreshTokenHash: string,
    now: Date,
  ): Promise<AdminSession | null> {
    return this.prisma.adminSession.findFirst({
      where: {
        refreshTokenHash,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      select: {
        id: true,
        adminUserId: true,
        refreshTokenHash: true,
        expiresAt: true,
        revokedAt: true,
        createdAt: true,
      },
    });
  }

  async rotateSession(
    sessionId: string,
    refreshTokenHash: string,
    expiresAt: Date,
  ): Promise<AdminSession> {
    return this.prisma.adminSession.update({
      where: { id: sessionId },
      data: {
        refreshTokenHash,
        expiresAt,
      },
      select: {
        id: true,
        adminUserId: true,
        refreshTokenHash: true,
        expiresAt: true,
        revokedAt: true,
        createdAt: true,
      },
    });
  }

  async revokeSession(sessionId: string, revokedAt: Date): Promise<void> {
    await this.prisma.adminSession.update({
      where: { id: sessionId },
      data: { revokedAt },
    });
  }

  async createAuditLog(input: AuditLogInput): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        adminUserId: input.adminUserId,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        beforeData:
          input.beforeData === undefined ? undefined : JSON.parse(JSON.stringify(input.beforeData)),
        afterData:
          input.afterData === undefined ? undefined : JSON.parse(JSON.stringify(input.afterData)),
        ipAddress: input.ipAddress,
        requestId: input.requestId,
      },
    });
  }
}

const adminUserSummarySelect = {
  id: true,
  email: true,
  username: true,
  role: true,
  isActive: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

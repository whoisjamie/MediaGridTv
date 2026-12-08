import bcrypt from "bcryptjs";
import { jwtVerify, SignJWT } from "jose";
import { createHash, randomBytes } from "node:crypto";
import {
  assertAdminCanLogin,
  assertAdminHasPermission,
  getPermissionsForRole,
  isAdminRole,
  type AdminPermission,
} from "./auth.policy";
import {
  AdminUserConflictError,
  AdminSelfManagementDeniedError,
  AdminUserNotFoundError,
  InvalidAdminUserInputError,
  InvalidAccessTokenError,
  InvalidCredentialsError,
  InvalidRefreshTokenError,
} from "./auth.errors";
import type { AdminManagementRepository, AuthRepository } from "./auth.repository";
import type { AdminAuthUser, AdminRole } from "./auth.types";
import type {
  AdminPasswordResetResult,
  AuthRequestMetadata,
  AuthResponse,
  CreatedManagedAdminUser,
  PasswordChangeResult,
  PublicManagedAdminUser,
  PublicAdminUser,
  TokenServiceConfig,
} from "./auth.types";

const defaultSessionMaxLifetimeSeconds = 43_200;

export class AuthService {
  private readonly accessSecret: Uint8Array;

  constructor(
    private readonly authRepository: AuthRepository,
    private readonly tokenConfig: TokenServiceConfig,
  ) {
    this.accessSecret = new TextEncoder().encode(tokenConfig.accessSecret);
  }

  async login(
    login: string,
    password: string,
    metadata: AuthRequestMetadata,
  ): Promise<AuthResponse> {
    const admin = await this.authRepository.findActiveAdminByLogin(login);

    if (!admin || !(await bcrypt.compare(password, admin.passwordHash))) {
      await this.authRepository.createAuditLog({
        action: "ADMIN_LOGIN_FAILED",
        entityType: "AdminUser",
        ipAddress: metadata.ipAddress,
        requestId: metadata.requestId,
      });
      throw new InvalidCredentialsError();
    }

    assertAdminCanLogin(admin);

    const now = new Date();
    const refreshToken = createRefreshToken();
    const refreshTokenHash = hashRefreshToken(refreshToken);
    const expiresAt = addSeconds(now, this.tokenConfig.refreshTokenTtlSeconds);

    const session = await this.authRepository.createSession({
      adminUserId: admin.id,
      refreshTokenHash,
      ipAddress: metadata.ipAddress,
      userAgent: metadata.userAgent,
      expiresAt,
    });

    await this.authRepository.updateLastLoginAt(admin.id, now);
    await this.authRepository.createAuditLog({
      adminUserId: admin.id,
      action: "ADMIN_LOGIN_SUCCEEDED",
      entityType: "AdminSession",
      entityId: session.id,
      ipAddress: metadata.ipAddress,
      requestId: metadata.requestId,
    });

    return {
      user: toPublicAdminUser(admin),
      tokens: {
        accessToken: await this.createAccessToken(admin, session.id),
        refreshToken,
        expiresIn: this.tokenConfig.accessTokenTtlSeconds,
      },
    };
  }

  async refresh(refreshToken: string, metadata: AuthRequestMetadata): Promise<AuthResponse> {
    const now = new Date();
    const session = await this.authRepository.findActiveSessionByRefreshHash(
      hashRefreshToken(refreshToken),
      now,
    );

    if (!session) {
      throw new InvalidRefreshTokenError();
    }

    const sessionMaxLifetimeSeconds =
      this.tokenConfig.sessionMaxLifetimeSeconds ?? defaultSessionMaxLifetimeSeconds;

    if (session.createdAt && now >= addSeconds(session.createdAt, sessionMaxLifetimeSeconds)) {
      await this.authRepository.revokeSession(session.id, now);
      await this.authRepository.createAuditLog({
        adminUserId: session.adminUserId,
        action: "ADMIN_SESSION_LIFETIME_EXCEEDED",
        entityType: "AdminSession",
        entityId: session.id,
        ipAddress: metadata.ipAddress,
        requestId: metadata.requestId,
      });
      throw new InvalidRefreshTokenError();
    }

    const admin = await this.authRepository.findActiveAdminById(session.adminUserId);

    if (!admin) {
      throw new InvalidRefreshTokenError();
    }

    assertAdminCanLogin(admin);

    const nextRefreshToken = createRefreshToken();
    const nextExpiresAt = addSeconds(now, this.tokenConfig.refreshTokenTtlSeconds);
    await this.authRepository.rotateSession(
      session.id,
      hashRefreshToken(nextRefreshToken),
      nextExpiresAt,
    );
    await this.authRepository.createAuditLog({
      adminUserId: admin.id,
      action: "ADMIN_SESSION_REFRESHED",
      entityType: "AdminSession",
      entityId: session.id,
      ipAddress: metadata.ipAddress,
      requestId: metadata.requestId,
    });

    return {
      user: toPublicAdminUser(admin),
      tokens: {
        accessToken: await this.createAccessToken(admin, session.id),
        refreshToken: nextRefreshToken,
        expiresIn: this.tokenConfig.accessTokenTtlSeconds,
      },
    };
  }

  async logout(refreshToken: string, metadata: AuthRequestMetadata): Promise<{ revoked: boolean }> {
    const session = await this.authRepository.findActiveSessionByRefreshHash(
      hashRefreshToken(refreshToken),
      new Date(),
    );

    if (!session) {
      return { revoked: false };
    }

    await this.authRepository.revokeSession(session.id, new Date());
    await this.authRepository.createAuditLog({
      adminUserId: session.adminUserId,
      action: "ADMIN_LOGOUT",
      entityType: "AdminSession",
      entityId: session.id,
      ipAddress: metadata.ipAddress,
      requestId: metadata.requestId,
    });

    return { revoked: true };
  }

  async getAuthenticatedAdmin(accessToken: string): Promise<PublicAdminUser> {
    const { admin } = await this.authenticateAccessToken(accessToken);

    return toPublicAdminUser(admin);
  }

  async getAuthorizedAdmin(
    accessToken: string,
    permission: AdminPermission,
  ): Promise<PublicAdminUser> {
    const admin = await this.getAuthenticatedAdmin(accessToken);

    assertAdminHasPermission(admin, permission);

    return admin;
  }

  async listManagedAdminUsers(): Promise<PublicManagedAdminUser[]> {
    const admins = await this.getAdminManagementRepository().listAdminUsers();

    return admins.map(toPublicManagedAdminUser);
  }

  async createManagedAdminUser(input: {
    email: string;
    username: string;
    role: AdminRole;
    isActive?: boolean;
    actorAdminUserId: string;
    metadata: AuthRequestMetadata;
  }): Promise<CreatedManagedAdminUser> {
    const adminRepository = this.getAdminManagementRepository();
    const email = normalizeEmail(input.email);
    const username = normalizeUsername(input.username);

    if (!email || !username) {
      throw new InvalidAdminUserInputError();
    }

    const existingAdmin = await adminRepository.findAdminUserByEmailOrUsername({ email, username });

    if (existingAdmin) {
      throw new AdminUserConflictError();
    }

    const temporaryPassword = createTemporaryPassword();
    const created = await adminRepository.createAdminUser({
      email,
      username,
      role: input.role,
      isActive: input.isActive ?? true,
      passwordHash: await hashPassword(temporaryPassword),
    });
    const publicAdmin = toPublicManagedAdminUser(created);

    await this.authRepository.createAuditLog({
      adminUserId: input.actorAdminUserId,
      action: "ADMIN_USER_CREATED",
      entityType: "AdminUser",
      entityId: created.id,
      afterData: publicAdmin,
      ipAddress: input.metadata.ipAddress,
      requestId: input.metadata.requestId,
    });

    return {
      admin: publicAdmin,
      temporaryPassword,
    };
  }

  async changeAuthenticatedAdminPassword(input: {
    accessToken: string;
    currentPassword: string;
    newPassword: string;
    metadata: AuthRequestMetadata;
  }): Promise<PasswordChangeResult> {
    const { admin } = await this.authenticateAccessToken(input.accessToken);

    if (
      input.newPassword.length < 12 ||
      input.newPassword.length > 256 ||
      input.currentPassword === input.newPassword
    ) {
      throw new InvalidAdminUserInputError();
    }

    if (!(await bcrypt.compare(input.currentPassword, admin.passwordHash))) {
      await this.authRepository.createAuditLog({
        adminUserId: admin.id,
        action: "ADMIN_PASSWORD_CHANGE_FAILED",
        entityType: "AdminUser",
        entityId: admin.id,
        ipAddress: input.metadata.ipAddress,
        requestId: input.metadata.requestId,
      });
      throw new InvalidCredentialsError();
    }

    const adminRepository = this.getAdminManagementRepository();
    const updatedAdmin = await adminRepository.updateAdminPassword(
      admin.id,
      await hashPassword(input.newPassword),
    );

    if (!updatedAdmin) {
      throw new AdminUserNotFoundError();
    }

    const sessionsRevoked = await adminRepository.revokeAdminSessions(admin.id, new Date());
    await this.authRepository.createAuditLog({
      adminUserId: admin.id,
      action: "ADMIN_PASSWORD_CHANGED",
      entityType: "AdminUser",
      entityId: admin.id,
      ipAddress: input.metadata.ipAddress,
      requestId: input.metadata.requestId,
    });

    return {
      changed: true,
      sessionsRevoked,
    };
  }

  async resetManagedAdminPassword(input: {
    adminUserId: string;
    actorAdminUserId: string;
    metadata: AuthRequestMetadata;
  }): Promise<AdminPasswordResetResult> {
    if (input.adminUserId === input.actorAdminUserId) {
      throw new AdminSelfManagementDeniedError();
    }

    const adminRepository = this.getAdminManagementRepository();
    const current = await adminRepository.findAdminUserById(input.adminUserId);

    if (!current) {
      throw new AdminUserNotFoundError();
    }

    const temporaryPassword = createTemporaryPassword();
    const updatedAdmin = await adminRepository.updateAdminPassword(
      input.adminUserId,
      await hashPassword(temporaryPassword),
    );

    if (!updatedAdmin) {
      throw new AdminUserNotFoundError();
    }

    const sessionsRevoked = await adminRepository.revokeAdminSessions(
      input.adminUserId,
      new Date(),
    );
    const publicAdmin = toPublicManagedAdminUser(updatedAdmin);

    await this.authRepository.createAuditLog({
      adminUserId: input.actorAdminUserId,
      action: "ADMIN_PASSWORD_RESET",
      entityType: "AdminUser",
      entityId: input.adminUserId,
      beforeData: toPublicManagedAdminUser(current),
      afterData: publicAdmin,
      ipAddress: input.metadata.ipAddress,
      requestId: input.metadata.requestId,
    });

    return {
      admin: publicAdmin,
      temporaryPassword,
      sessionsRevoked,
    };
  }

  async updateManagedAdminUser(input: {
    adminUserId: string;
    actorAdminUserId: string;
    role?: AdminRole;
    isActive?: boolean;
    metadata: AuthRequestMetadata;
  }): Promise<PublicManagedAdminUser> {
    const adminRepository = this.getAdminManagementRepository();
    const current = await adminRepository.findAdminUserById(input.adminUserId);

    if (!current) {
      throw new AdminUserNotFoundError();
    }

    if (
      current.id === input.actorAdminUserId &&
      (input.role !== undefined || input.isActive !== undefined)
    ) {
      throw new AdminSelfManagementDeniedError();
    }

    const change = await adminRepository.updateAdminUserSecurity(input.adminUserId, {
      role: input.role,
      isActive: input.isActive,
    });

    if (!change) {
      throw new AdminUserNotFoundError();
    }

    await this.authRepository.createAuditLog({
      adminUserId: input.actorAdminUserId,
      action: "ADMIN_USER_SECURITY_UPDATED",
      entityType: "AdminUser",
      entityId: input.adminUserId,
      beforeData: toPublicManagedAdminUser(change.before),
      afterData: toPublicManagedAdminUser(change.after),
      ipAddress: input.metadata.ipAddress,
      requestId: input.metadata.requestId,
    });

    return toPublicManagedAdminUser(change.after);
  }

  private async createAccessToken(admin: AdminAuthUser, sessionId: string): Promise<string> {
    return new SignJWT({
      role: admin.role,
      sessionId,
      username: admin.username,
    })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(admin.id)
      .setIssuedAt()
      .setIssuer(this.tokenConfig.issuer)
      .setAudience(this.tokenConfig.audience)
      .setExpirationTime(`${this.tokenConfig.accessTokenTtlSeconds}s`)
      .sign(this.accessSecret);
  }

  private getAdminManagementRepository(): AdminManagementRepository {
    const candidate = this.authRepository as Partial<AdminManagementRepository>;

    if (
      typeof candidate.listAdminUsers !== "function" ||
      typeof candidate.findAdminUserById !== "function" ||
      typeof candidate.findAdminUserByEmailOrUsername !== "function" ||
      typeof candidate.createAdminUser !== "function" ||
      typeof candidate.updateAdminPassword !== "function" ||
      typeof candidate.revokeAdminSessions !== "function" ||
      typeof candidate.updateAdminUserSecurity !== "function"
    ) {
      throw new Error("Auth repository does not support administrator management.");
    }

    return candidate as AdminManagementRepository;
  }

  private async authenticateAccessToken(
    accessToken: string,
  ): Promise<{ admin: AdminAuthUser; session: { id: string } }> {
    const verifiedToken = await this.verifyAccessToken(accessToken);
    const now = new Date();
    const session = await this.authRepository.findActiveSessionById(verifiedToken.sessionId, now);

    if (!session || session.adminUserId !== verifiedToken.adminUserId) {
      throw new InvalidAccessTokenError();
    }

    const admin = await this.authRepository.findActiveAdminById(verifiedToken.adminUserId);

    if (!admin || admin.role !== verifiedToken.role) {
      throw new InvalidAccessTokenError();
    }

    assertAdminCanLogin(admin);

    return {
      admin,
      session,
    };
  }

  private async verifyAccessToken(
    accessToken: string,
  ): Promise<{ adminUserId: string; role: AdminAuthUser["role"]; sessionId: string }> {
    try {
      const { payload } = await jwtVerify(accessToken, this.accessSecret, {
        issuer: this.tokenConfig.issuer,
        audience: this.tokenConfig.audience,
      });

      if (
        typeof payload.sub !== "string" ||
        !isAdminRole(payload.role) ||
        typeof payload.sessionId !== "string"
      ) {
        throw new InvalidAccessTokenError();
      }

      return {
        adminUserId: payload.sub,
        role: payload.role,
        sessionId: payload.sessionId,
      };
    } catch (error) {
      if (error instanceof InvalidAccessTokenError) {
        throw error;
      }

      throw new InvalidAccessTokenError();
    }
  }
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export function hashRefreshToken(refreshToken: string): string {
  return createHash("sha256").update(refreshToken).digest("hex");
}

function createRefreshToken(): string {
  return randomBytes(48).toString("base64url");
}

function createTemporaryPassword(): string {
  return randomBytes(18).toString("base64url");
}

function addSeconds(date: Date, seconds: number): Date {
  return new Date(date.getTime() + seconds * 1000);
}

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

function normalizeUsername(value: string): string {
  return value.trim();
}

function toPublicAdminUser(admin: AdminAuthUser): PublicAdminUser {
  return {
    id: admin.id,
    email: admin.email,
    username: admin.username,
    role: admin.role,
    permissions: getPermissionsForRole(admin.role),
  };
}

function toPublicManagedAdminUser(admin: {
  id: string;
  email: string;
  username: string;
  role: AdminRole;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}): PublicManagedAdminUser {
  return {
    id: admin.id,
    email: admin.email,
    username: admin.username,
    role: admin.role,
    permissions: getPermissionsForRole(admin.role),
    isActive: admin.isActive,
    lastLoginAt: admin.lastLoginAt?.toISOString() ?? null,
    createdAt: admin.createdAt.toISOString(),
    updatedAt: admin.updatedAt.toISOString(),
  };
}

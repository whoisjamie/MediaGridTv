import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildApp } from "../../app";
import type { AuthRepository } from "../auth/auth.repository";
import { hashPassword } from "../auth/auth.service";
import type { AdminAuthUser, AdminSession } from "../auth/auth.types";
import type { MediaProcessingQueue } from "./media.queue";
import type { MediaRepository } from "./media.repository";
import type { UploadAuthorizer } from "./media.storage";
import type { MediaProcessingJob } from "@mediagrid/media-contracts";
import type {
  AdminMediaChangeResult,
  AdminUpdateMediaInput,
  BroadcastDelivery,
  BroadcastEvent,
  BroadcastTriggerSource,
  CompleteMediaUploadInput,
  CreateMediaUploadInput,
  MediaListFilters,
  MediaListResult,
  MediaThumbnail,
  MediaUpload,
  PlayableMedia,
  UploadAuthorization,
  VideoSchedule,
} from "./media.types";

const adminId = "11111111-1111-4111-8111-111111111111";
const checksum = "a".repeat(64);

describe("media upload routes", () => {
  it("creates a private upload session for an authenticated administrator", async () => {
    const { app } = await buildMediaApp();
    const accessToken = await loginAdmin(app);

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/admin/uploads",
      headers: {
        authorization: `Bearer ${accessToken}`,
      },
      payload: createUploadPayload(),
    });

    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: {
        upload: {
          title: {
            en: "Launch video",
          },
          source: {
            filename: "launch.mp4",
            contentType: "video/mp4",
            sizeBytes: "1048576",
            checksumSha256: checksum,
          },
          status: "UPLOADING",
        },
        authorization: {
          method: "PUT",
        },
      },
    });
    expect(response.json().data.authorization.url).toContain("private-test-upload://");
  });

  it("completes an upload and enqueues media processing", async () => {
    const { app, mediaProcessingQueue } = await buildMediaApp();
    const accessToken = await loginAdmin(app);
    const createResponse = await createUpload(app, accessToken);
    const uploadId = createResponse.json().data.upload.id;

    const completeResponse = await app.inject({
      method: "POST",
      url: `/api/v1/admin/uploads/${uploadId}/complete`,
      headers: {
        authorization: `Bearer ${accessToken}`,
      },
      payload: {
        sourceSizeBytes: "1048576",
        sourceChecksumSha256: checksum,
      },
    });
    const statusResponse = await app.inject({
      method: "GET",
      url: `/api/v1/admin/uploads/${uploadId}/status`,
      headers: {
        authorization: `Bearer ${accessToken}`,
      },
    });

    await app.close();

    expect(completeResponse.statusCode).toBe(200);
    expect(completeResponse.json().data.upload).toMatchObject({
      id: uploadId,
      status: "QUEUED",
      source: {
        sizeBytes: "1048576",
        checksumSha256: checksum,
      },
    });
    expect(statusResponse.statusCode).toBe(200);
    expect(statusResponse.json().data.upload.status).toBe("QUEUED");
    expect(mediaProcessingQueue.jobs).toHaveLength(1);
    expect(mediaProcessingQueue.jobs[0]).toMatchObject({
      videoId: uploadId,
      sourceChecksumSha256: checksum,
      sourceSizeBytes: "1048576",
    });
  });

  it("treats repeated completion as idempotent after processing is queued", async () => {
    const { app, mediaProcessingQueue } = await buildMediaApp();
    const accessToken = await loginAdmin(app);
    const createResponse = await createUpload(app, accessToken);
    const uploadId = createResponse.json().data.upload.id;

    const payload = {
      sourceSizeBytes: "1048576",
      sourceChecksumSha256: checksum,
    };
    await app.inject({
      method: "POST",
      url: `/api/v1/admin/uploads/${uploadId}/complete`,
      headers: {
        authorization: `Bearer ${accessToken}`,
      },
      payload,
    });
    const retryResponse = await app.inject({
      method: "POST",
      url: `/api/v1/admin/uploads/${uploadId}/complete`,
      headers: {
        authorization: `Bearer ${accessToken}`,
      },
      payload,
    });

    await app.close();

    expect(retryResponse.statusCode).toBe(200);
    expect(retryResponse.json().data.upload.status).toBe("QUEUED");
    expect(mediaProcessingQueue.jobs).toHaveLength(1);
  });

  it("rejects completion when the checksum does not match the upload session", async () => {
    const { app } = await buildMediaApp();
    const accessToken = await loginAdmin(app);
    const createResponse = await createUpload(app, accessToken);

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/admin/uploads/${createResponse.json().data.upload.id}/complete`,
      headers: {
        authorization: `Bearer ${accessToken}`,
      },
      payload: {
        sourceSizeBytes: "1048576",
        sourceChecksumSha256: "b".repeat(64),
      },
    });

    await app.close();

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      error: {
        code: "MEDIA_INVALID_CHECKSUM",
      },
    });
  });

  it("rejects unsupported upload content types", async () => {
    const { app } = await buildMediaApp();
    const accessToken = await loginAdmin(app);

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/admin/uploads",
      headers: {
        authorization: `Bearer ${accessToken}`,
      },
      payload: {
        ...createUploadPayload(),
        sourceContentType: "application/pdf",
      },
    });

    await app.close();

    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({
      error: {
        code: "MEDIA_UNSUPPORTED_CONTENT_TYPE",
      },
    });
  });

  it("requires administrator authentication", async () => {
    const { app } = await buildMediaApp();

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/admin/uploads",
      payload: createUploadPayload(),
    });

    await app.close();

    expect(response.statusCode).toBe(401);
  });

  it("lists and filters administrator videos", async () => {
    const { app } = await buildMediaApp();
    const accessToken = await loginAdmin(app);
    await createUpload(app, accessToken);
    await createUpload(app, accessToken, {
      titleEn: "Training clip",
      sourceFilename: "training.mp4",
    });

    const response = await app.inject({
      method: "GET",
      url: "/api/v1/admin/videos?search=training&page=1&limit=10",
      headers: {
        authorization: `Bearer ${accessToken}`,
      },
    });

    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: {
        videos: [
          {
            title: {
              en: "Training clip",
            },
            source: {
              filename: "training.mp4",
            },
            status: "UPLOADING",
          },
        ],
      },
      pagination: {
        page: 1,
        limit: 10,
        totalItems: 1,
        totalPages: 1,
      },
    });
  });

  it("updates administrator video metadata and audits the change", async () => {
    const { app, authRepository } = await buildMediaApp();
    const accessToken = await loginAdmin(app);
    const createResponse = await createUpload(app, accessToken);
    const videoId = createResponse.json().data.upload.id;

    const response = await app.inject({
      method: "PATCH",
      url: `/api/v1/admin/videos/${videoId}`,
      headers: {
        authorization: `Bearer ${accessToken}`,
      },
      payload: {
        titleEn: "Updated launch video",
        descriptionEn: "Shown in the main lobby.",
      },
    });

    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.json().data.video).toMatchObject({
      id: videoId,
      title: {
        en: "Updated launch video",
      },
      description: {
        en: "Shown in the main lobby.",
      },
    });
    expect(authRepository.auditLogs).toContainEqual(
      expect.objectContaining({
        adminUserId: adminId,
        action: "VIDEO_UPDATED",
        entityType: "Video",
        entityId: videoId,
      }),
    );
  });

  it("prevents publishing videos that are not ready", async () => {
    const { app } = await buildMediaApp();
    const accessToken = await loginAdmin(app);
    const createResponse = await createUpload(app, accessToken);

    const response = await app.inject({
      method: "PATCH",
      url: `/api/v1/admin/videos/${createResponse.json().data.upload.id}`,
      headers: {
        authorization: `Bearer ${accessToken}`,
      },
      payload: {
        status: "PUBLISHED",
      },
    });

    await app.close();

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      error: {
        code: "MEDIA_INVALID_STATUS_TRANSITION",
      },
    });
  });

  it("soft deletes administrator videos and hides them from future lists", async () => {
    const { app, authRepository } = await buildMediaApp();
    const accessToken = await loginAdmin(app);
    const createResponse = await createUpload(app, accessToken);
    const videoId = createResponse.json().data.upload.id;

    const deleteResponse = await app.inject({
      method: "DELETE",
      url: `/api/v1/admin/videos/${videoId}`,
      headers: {
        authorization: `Bearer ${accessToken}`,
      },
    });
    const listResponse = await app.inject({
      method: "GET",
      url: "/api/v1/admin/videos",
      headers: {
        authorization: `Bearer ${accessToken}`,
      },
    });

    await app.close();

    expect(deleteResponse.statusCode).toBe(200);
    expect(deleteResponse.json().data.video).toMatchObject({
      id: videoId,
      status: "DELETED",
    });
    expect(deleteResponse.json().data.video.deletedAt).toEqual(expect.any(String));
    expect(listResponse.json().data.videos).toEqual([]);
    expect(authRepository.auditLogs).toContainEqual(
      expect.objectContaining({
        action: "VIDEO_DELETED",
        entityId: videoId,
      }),
    );
  });
});

async function buildMediaApp(): Promise<{
  app: Awaited<ReturnType<typeof buildApp>>;
  authRepository: InMemoryAuthRepository;
  mediaRepository: InMemoryMediaRepository;
  mediaProcessingQueue: InMemoryMediaProcessingQueue;
}> {
  const authRepository = new InMemoryAuthRepository([
    {
      id: adminId,
      email: "admin@example.com",
      username: "admin",
      passwordHash: await hashPassword("correct-password"),
      role: "SUPER_ADMIN",
      isActive: true,
    },
  ]);
  const mediaRepository = new InMemoryMediaRepository();
  const mediaProcessingQueue = new InMemoryMediaProcessingQueue();
  const app = await buildApp({
    enableInfrastructure: false,
    authRepository,
    mediaRepository,
    mediaProcessingQueue,
    uploadAuthorizer: new TestUploadAuthorizer(),
  });

  return { app, authRepository, mediaRepository, mediaProcessingQueue };
}

async function loginAdmin(app: Awaited<ReturnType<typeof buildApp>>): Promise<string> {
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/admin/auth/login",
    payload: {
      login: "admin@example.com",
      password: "correct-password",
    },
  });

  return response.json().data.tokens.accessToken;
}

async function createUpload(
  app: Awaited<ReturnType<typeof buildApp>>,
  accessToken: string,
  overrides: Partial<ReturnType<typeof createUploadPayload>> = {},
): Promise<ReturnType<typeof app.inject>> {
  return app.inject({
    method: "POST",
    url: "/api/v1/admin/uploads",
    headers: {
      authorization: `Bearer ${accessToken}`,
    },
    payload: {
      ...createUploadPayload(),
      ...overrides,
    },
  });
}

function createUploadPayload(): {
  titleEn: string;
  sourceFilename: string;
  sourceContentType: string;
  sourceSizeBytes: string;
  sourceChecksumSha256: string;
} {
  return {
    titleEn: "Launch video",
    sourceFilename: "launch.mp4",
    sourceContentType: "video/mp4",
    sourceSizeBytes: "1048576",
    sourceChecksumSha256: checksum,
  };
}

class InMemoryAuthRepository implements AuthRepository {
  private readonly admins: AdminAuthUser[];
  private readonly sessions = new Map<string, AdminSession>();
  readonly auditLogs: Array<{
    adminUserId?: string;
    action: string;
    entityType: string;
    entityId?: string;
    beforeData?: unknown;
    afterData?: unknown;
    ipAddress?: string;
    requestId?: string;
  }> = [];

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

  async createAuditLog(input: {
    adminUserId?: string;
    action: string;
    entityType: string;
    entityId?: string;
    beforeData?: unknown;
    afterData?: unknown;
    ipAddress?: string;
    requestId?: string;
  }): Promise<void> {
    this.auditLogs.push(input);
  }
}

class InMemoryMediaRepository implements MediaRepository {
  private readonly uploads = new Map<string, MediaUpload>();

  async createUpload(input: CreateMediaUploadInput): Promise<MediaUpload> {
    const now = new Date();
    const upload: MediaUpload = {
      id: randomUUID(),
      titleUz: input.titleUz ?? null,
      titleRu: input.titleRu ?? null,
      titleEn: input.titleEn,
      descriptionUz: input.descriptionUz ?? null,
      descriptionRu: input.descriptionRu ?? null,
      descriptionEn: input.descriptionEn ?? null,
      durationMs: null,
      sourceFilename: input.sourceFilename,
      sourceObjectKey: input.sourceObjectKey,
      sourceContentType: input.sourceContentType,
      sourceSizeBytes: input.sourceSizeBytes,
      sourceChecksumSha256: input.sourceChecksumSha256,
      uploadMultipartId: input.uploadMultipartId ?? null,
      uploadPartSizeBytes: input.uploadPartSizeBytes ?? null,
      uploadExpiresAt: input.uploadExpiresAt ?? null,
      status: "UPLOADING",
      autoplayEnabled: true,
      publishedAt: null,
      expiresAt: null,
      uploadCompletedAt: null,
      processingQueuedAt: null,
      processingStartedAt: null,
      processingCompletedAt: null,
      processingError: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };

    this.uploads.set(upload.id, upload);

    return upload;
  }

  async findUploadById(uploadId: string): Promise<MediaUpload | null> {
    const upload = this.uploads.get(uploadId);

    return upload && !upload.deletedAt ? upload : null;
  }

  async listAdminVideos(filters: MediaListFilters): Promise<MediaListResult> {
    const normalizedSearch = filters.search?.toLowerCase();
    const videos = [...this.uploads.values()].filter((upload) => {
      if (upload.deletedAt) {
        return false;
      }

      if (filters.status && upload.status !== filters.status) {
        return false;
      }

      if (!normalizedSearch) {
        return true;
      }

      return [upload.titleUz, upload.titleRu, upload.titleEn, upload.sourceFilename].some((value) =>
        value?.toLowerCase().includes(normalizedSearch),
      );
    });
    const skip = (filters.page - 1) * filters.limit;

    return {
      videos: videos.slice(skip, skip + filters.limit),
      totalItems: videos.length,
    };
  }

  async findAdminVideoById(videoId: string): Promise<MediaUpload | null> {
    return this.findUploadById(videoId);
  }

  async findPlayableByIdForDevice(): Promise<PlayableMedia | null> {
    return null;
  }

  async listPlayableForDevice(): Promise<PlayableMedia[]> {
    return [];
  }

  async listThumbnails(): Promise<MediaThumbnail[]> {
    throw new Error("Media asset management is not used in media upload tests.");
  }

  async findThumbnailById(): Promise<MediaThumbnail | null> {
    throw new Error("Media asset management is not used in media upload tests.");
  }

  async createThumbnail(): Promise<MediaThumbnail> {
    throw new Error("Media asset management is not used in media upload tests.");
  }

  async deleteThumbnail(): Promise<void> {
    throw new Error("Media asset management is not used in media upload tests.");
  }

  async listSchedules(): Promise<VideoSchedule[]> {
    throw new Error("Media asset management is not used in media upload tests.");
  }

  async findScheduleById(): Promise<VideoSchedule | null> {
    throw new Error("Media asset management is not used in media upload tests.");
  }

  async createSchedule(): Promise<VideoSchedule> {
    throw new Error("Media asset management is not used in media upload tests.");
  }

  async updateSchedule(): Promise<VideoSchedule> {
    throw new Error("Media asset management is not used in media upload tests.");
  }

  async deleteSchedule(): Promise<void> {
    throw new Error("Media asset management is not used in media upload tests.");
  }

  async listOnlineDeviceIds(): Promise<string[]> {
    return [];
  }

  async createBroadcastEvent(input: {
    videoId: string;
    triggerSource: BroadcastTriggerSource;
    scheduleId?: string | null;
    triggeredBy?: string | null;
  }): Promise<BroadcastEvent> {
    return {
      id: randomUUID(),
      videoId: input.videoId,
      triggerSource: input.triggerSource,
      scheduleId: input.scheduleId ?? null,
      triggeredAt: new Date(),
      triggeredBy: input.triggeredBy ?? null,
    };
  }

  async getLatestBroadcastEvent(): Promise<BroadcastEvent | null> {
    return null;
  }

  async getLatestBroadcastEventForVideo(): Promise<BroadcastEvent | null> {
    throw new Error("Broadcast delivery is not used in media upload tests.");
  }

  async getBroadcastDelivery(): Promise<BroadcastDelivery> {
    throw new Error("Broadcast delivery is not used in media upload tests.");
  }

  async extendUploadExpiry(uploadId: string, uploadExpiresAt: Date): Promise<void> {
    const upload = this.getRequiredUpload(uploadId);
    this.uploads.set(uploadId, { ...upload, uploadExpiresAt, updatedAt: new Date() });
  }

  async markUploadAborted(uploadId: string, abortedAt: Date): Promise<MediaUpload> {
    const upload = this.getRequiredUpload(uploadId);
    const nextUpload: MediaUpload = {
      ...upload,
      status: "DELETED",
      deletedAt: abortedAt,
      updatedAt: abortedAt,
    };

    this.uploads.set(uploadId, nextUpload);

    return nextUpload;
  }

  async markUploadCompleted(input: CompleteMediaUploadInput): Promise<MediaUpload> {
    const upload = this.getRequiredUpload(input.uploadId);
    const nextUpload: MediaUpload = {
      ...upload,
      sourceSizeBytes: input.sourceSizeBytes,
      sourceChecksumSha256: input.sourceChecksumSha256,
      status: "UPLOADED",
      uploadCompletedAt: input.completedAt,
      updatedAt: input.completedAt,
    };

    this.uploads.set(nextUpload.id, nextUpload);

    return nextUpload;
  }

  async markProcessingQueued(uploadId: string, queuedAt: Date): Promise<MediaUpload> {
    const upload = this.getRequiredUpload(uploadId);
    const nextUpload: MediaUpload = {
      ...upload,
      status: "QUEUED",
      processingQueuedAt: queuedAt,
      updatedAt: queuedAt,
    };

    this.uploads.set(nextUpload.id, nextUpload);

    return nextUpload;
  }

  async updateAdminVideo(
    videoId: string,
    input: Omit<AdminUpdateMediaInput, "adminUserId" | "ipAddress" | "requestId">,
  ): Promise<AdminMediaChangeResult | null> {
    const before = await this.findAdminVideoById(videoId);

    if (!before) {
      return null;
    }

    const after: MediaUpload = {
      ...before,
      titleUz: input.titleUz !== undefined ? input.titleUz : before.titleUz,
      titleRu: input.titleRu !== undefined ? input.titleRu : before.titleRu,
      titleEn: input.titleEn !== undefined ? input.titleEn : before.titleEn,
      descriptionUz: input.descriptionUz !== undefined ? input.descriptionUz : before.descriptionUz,
      descriptionRu: input.descriptionRu !== undefined ? input.descriptionRu : before.descriptionRu,
      descriptionEn: input.descriptionEn !== undefined ? input.descriptionEn : before.descriptionEn,
      status: input.status !== undefined ? input.status : before.status,
      publishedAt:
        input.status === "PUBLISHED" && !before.publishedAt
          ? (input.publishedAt ?? new Date())
          : input.publishedAt !== undefined
            ? input.publishedAt
            : before.publishedAt,
      expiresAt: input.expiresAt !== undefined ? input.expiresAt : before.expiresAt,
      updatedAt: new Date(),
    };

    this.uploads.set(after.id, after);

    return { before, after };
  }

  async deleteAdminVideo(videoId: string, deletedAt: Date): Promise<AdminMediaChangeResult | null> {
    const before = await this.findAdminVideoById(videoId);

    if (!before) {
      return null;
    }

    const after: MediaUpload = {
      ...before,
      status: "DELETED",
      deletedAt,
      updatedAt: deletedAt,
    };

    this.uploads.set(after.id, after);

    return { before, after };
  }

  private getRequiredUpload(uploadId: string): MediaUpload {
    const upload = this.uploads.get(uploadId);

    if (!upload) {
      throw new Error(`Missing test upload ${uploadId}`);
    }

    return upload;
  }
}

class InMemoryMediaProcessingQueue implements MediaProcessingQueue {
  readonly jobs: MediaProcessingJob[] = [];

  async enqueue(input: MediaProcessingJob): Promise<void> {
    this.jobs.push(input);
  }
}

class TestUploadAuthorizer implements UploadAuthorizer {
  createUploadAuthorization(input: {
    objectKey: string;
    contentType: string;
    checksumSha256: string;
    sizeBytes: bigint;
  }): UploadAuthorization {
    return {
      method: "PUT",
      url: `private-test-upload://${input.objectKey}`,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      headers: {
        "content-type": input.contentType,
        "x-mediagrid-checksum-sha256": input.checksumSha256,
        "x-mediagrid-size-bytes": input.sizeBytes.toString(),
      },
    };
  }
}

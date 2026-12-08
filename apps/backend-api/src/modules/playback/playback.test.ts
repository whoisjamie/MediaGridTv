import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildApp } from "../../app";
import type { AuthRepository } from "../auth/auth.repository";
import type { AdminAuthUser, AdminSession } from "../auth/auth.types";
import type { DevicesRepository } from "../devices/devices.repository";
import type { DeviceRegistrationInput, RegisteredDevice } from "../devices/devices.types";
import type { MediaProcessingQueue } from "../media/media.queue";
import type { MediaRepository } from "../media/media.repository";
import type { MediaAssetReader, UploadAuthorizer } from "../media/media.storage";
import type {
  AdminMediaChangeResult,
  BroadcastDelivery,
  BroadcastEvent,
  BroadcastTriggerSource,
  MediaAsset,
  MediaListResult,
  MediaThumbnail,
  MediaUpload,
  PlayableMedia,
  UploadAuthorization,
  VideoSchedule,
} from "../media/media.types";
import type { PlaybackRepository } from "./playback.repository";
import type { PlaybackEventInput, PlaybackSessionRecord } from "./playback.types";

const assignedDeviceUuid = "22222222-2222-4222-8222-222222222222";
const otherDeviceUuid = "55555555-5555-4555-8555-555555555555";
const assignedDeviceId = "33333333-3333-4333-8333-333333333333";
const otherDeviceId = "44444444-4444-4444-8444-444444444444";
const videoId = "77777777-7777-4777-8777-777777777777";
const broadcastEventId = "99999999-9999-4999-8999-999999999999";

describe("playback analytics routes", () => {
  it("creates a device playback session for playable media", async () => {
    const { app } = await buildPlaybackApp();
    const accessToken = await registerDevice(app, assignedDeviceUuid);

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/device/playback/session",
      headers: {
        authorization: `Bearer ${accessToken}`,
      },
      payload: {
        videoId,
        broadcastEventId,
        startedAt: "2026-07-02T00:00:00.000Z",
        startupTimeMs: 450,
        positionMs: 10_000,
      },
    });

    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      data: {
        session: {
          deviceId: assignedDeviceId,
          videoId,
          broadcastEventId,
          startedAt: "2026-07-02T00:00:00.000Z",
          startupTimeMs: 450,
          maximumPositionMs: 10_000,
          watchedPercentage: 16,
          countedAsView: false,
          completed: false,
        },
      },
    });
  });

  it("rejects session creation when the device is not assigned to the media", async () => {
    const { app } = await buildPlaybackApp();
    const accessToken = await registerDevice(app, otherDeviceUuid);

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/device/playback/session",
      headers: {
        authorization: `Bearer ${accessToken}`,
      },
      payload: {
        videoId,
      },
    });

    await app.close();

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({
      error: {
        code: "PLAYBACK_MEDIA_NOT_PLAYABLE",
      },
    });
  });

  it("stores playback events and counts views after fifty percent watched", async () => {
    const { app, playbackRepository } = await buildPlaybackApp();
    const accessToken = await registerDevice(app, assignedDeviceUuid);
    const createResponse = await createSession(app, accessToken);
    const sessionId = createResponse.json().data.session.id;

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/device/playback/events",
      headers: {
        authorization: `Bearer ${accessToken}`,
      },
      payload: {
        events: [
          {
            sessionId,
            videoId,
            type: "PLAY",
            positionMs: 1_000,
            occurredAt: "2026-07-02T00:00:01.000Z",
          },
          {
            sessionId,
            videoId,
            type: "PROGRESS",
            positionMs: 30_000,
            details: {
              bufferedMs: 10_000,
            },
            occurredAt: "2026-07-02T00:00:30.000Z",
          },
          {
            sessionId,
            videoId,
            type: "BUFFERING",
            positionMs: 5_000,
            occurredAt: "2026-07-02T00:00:31.000Z",
          },
        ],
      },
    });

    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      data: {
        accepted: 3,
      },
    });
    expect(playbackRepository.events).toHaveLength(3);
    expect(playbackRepository.sessions.get(sessionId)).toMatchObject({
      maximumPositionMs: 30_000,
      watchedPercentage: 50,
      countedAsView: true,
    });
  });

  it("completes sessions idempotently while preserving maximum progress", async () => {
    const { app } = await buildPlaybackApp();
    const accessToken = await registerDevice(app, assignedDeviceUuid);
    const createResponse = await createSession(app, accessToken);
    const sessionId = createResponse.json().data.session.id;

    const firstResponse = await app.inject({
      method: "POST",
      url: `/api/v1/device/playback/session/${sessionId}/complete`,
      headers: {
        authorization: `Bearer ${accessToken}`,
      },
      payload: {
        endedAt: "2026-07-02T00:01:00.000Z",
        positionMs: 59_000,
        completed: true,
      },
    });
    const retryResponse = await app.inject({
      method: "POST",
      url: `/api/v1/device/playback/session/${sessionId}/complete`,
      headers: {
        authorization: `Bearer ${accessToken}`,
      },
      payload: {
        endedAt: "2026-07-02T00:01:05.000Z",
        positionMs: 1_000,
      },
    });

    await app.close();

    expect(firstResponse.statusCode).toBe(200);
    expect(firstResponse.json().data.session).toMatchObject({
      maximumPositionMs: 59_000,
      watchedPercentage: 98,
      countedAsView: true,
      completed: true,
    });
    expect(retryResponse.statusCode).toBe(200);
    expect(retryResponse.json().data.session).toMatchObject({
      maximumPositionMs: 59_000,
      watchedPercentage: 98,
      countedAsView: true,
      completed: true,
    });
  });

  it("rejects event writes for sessions owned by another device", async () => {
    const { app } = await buildPlaybackApp();
    const assignedAccessToken = await registerDevice(app, assignedDeviceUuid);
    const otherAccessToken = await registerDevice(app, otherDeviceUuid);
    const createResponse = await createSession(app, assignedAccessToken);
    const sessionId = createResponse.json().data.session.id;

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/device/playback/events",
      headers: {
        authorization: `Bearer ${otherAccessToken}`,
      },
      payload: {
        events: [
          {
            sessionId,
            videoId,
            type: "PROGRESS",
            positionMs: 10_000,
          },
        ],
      },
    });

    await app.close();

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({
      error: {
        code: "PLAYBACK_SESSION_NOT_FOUND",
      },
    });
  });
});

async function buildPlaybackApp(): Promise<{
  app: Awaited<ReturnType<typeof buildApp>>;
  playbackRepository: InMemoryPlaybackRepository;
}> {
  const mediaRepository = new InMemoryMediaRepository();
  mediaRepository.setVideo(createPlayableVideo(videoId));
  const playbackRepository = new InMemoryPlaybackRepository();
  const app = await buildApp({
    enableInfrastructure: false,
    authRepository: new EmptyAuthRepository(),
    devicesRepository: new InMemoryDevicesRepository(),
    mediaRepository,
    mediaProcessingQueue: new NoopMediaProcessingQueue(),
    uploadAuthorizer: new NoopUploadAuthorizer(),
    mediaAssetReader: new NoopMediaAssetReader(),
    playbackRepository,
  });

  return { app, playbackRepository };
}

async function registerDevice(
  app: Awaited<ReturnType<typeof buildApp>>,
  deviceUuid: string,
): Promise<string> {
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/device/register",
    headers: {
      "x-device-bootstrap-secret": "replace-with-local-dev-secret",
    },
    payload: {
      deviceUuid,
      platform: "ANDROID_TV",
    },
  });

  return response.json().data.tokens.accessToken;
}

async function createSession(app: Awaited<ReturnType<typeof buildApp>>, accessToken: string) {
  return app.inject({
    method: "POST",
    url: "/api/v1/device/playback/session",
    headers: {
      authorization: `Bearer ${accessToken}`,
    },
    payload: {
      videoId,
      broadcastEventId,
      startedAt: "2026-07-02T00:00:00.000Z",
    },
  });
}

function createPlayableVideo(id: string): TestPlayableMedia {
  return {
    id,
    titleUz: null,
    titleRu: null,
    titleEn: "Launch video",
    durationMs: 60_000,
    status: "READY",
    publishedAt: null,
    expiresAt: null,
    renditions: [
      {
        id: randomUUID(),
        resolution: "360p",
        width: 640,
        height: 360,
        bitrate: 600_000,
        videoCodec: "h264",
        audioCodec: "aac",
        playlistObjectKey: `hls/${id}/360p/index.m3u8`,
        sizeBytes: 1024n,
        processingStatus: "READY",
      },
    ],
    thumbnails: [],
    authorizedDeviceIds: new Set([assignedDeviceId]),
  };
}

type TestPlayableMedia = PlayableMedia & {
  authorizedDeviceIds: Set<string>;
};

class InMemoryMediaRepository implements MediaRepository {
  private readonly videos = new Map<string, TestPlayableMedia>();

  setVideo(video: TestPlayableMedia): void {
    this.videos.set(video.id, video);
  }

  async findPlayableByIdForDevice(input: {
    videoId: string;
    deviceId: string;
  }): Promise<PlayableMedia | null> {
    const video = this.videos.get(input.videoId);

    if (!video || !video.authorizedDeviceIds.has(input.deviceId)) {
      return null;
    }

    return {
      id: video.id,
      titleUz: video.titleUz,
      titleRu: video.titleRu,
      titleEn: video.titleEn,
      durationMs: video.durationMs,
      status: video.status,
      publishedAt: video.publishedAt,
      expiresAt: video.expiresAt,
      renditions: video.renditions,
      thumbnails: video.thumbnails,
    };
  }

  async listPlayableForDevice(input: { deviceId: string }): Promise<PlayableMedia[]> {
    const playable: PlayableMedia[] = [];
    for (const video of this.videos.values()) {
      const found = await this.findPlayableByIdForDevice({
        videoId: video.id,
        deviceId: input.deviceId,
      });
      if (found) {
        playable.push(found);
      }
    }
    return playable;
  }

  async createUpload(): Promise<MediaUpload> {
    throw new Error("Uploads are not used in playback tests.");
  }

  async findUploadById(): Promise<MediaUpload | null> {
    return null;
  }

  async listAdminVideos(): Promise<MediaListResult> {
    return {
      videos: [],
      totalItems: 0,
    };
  }

  async findAdminVideoById(): Promise<MediaUpload | null> {
    return null;
  }

  async updateAdminVideo(): Promise<AdminMediaChangeResult | null> {
    return null;
  }

  async deleteAdminVideo(): Promise<AdminMediaChangeResult | null> {
    return null;
  }

  async markUploadCompleted(): Promise<MediaUpload> {
    throw new Error("Uploads are not used in playback tests.");
  }

  async markProcessingQueued(): Promise<MediaUpload> {
    throw new Error("Uploads are not used in playback tests.");
  }

  async extendUploadExpiry(): Promise<void> {
    throw new Error("Uploads are not used in playback tests.");
  }

  async markUploadAborted(): Promise<MediaUpload> {
    throw new Error("Uploads are not used in playback tests.");
  }

  async listThumbnails(): Promise<MediaThumbnail[]> {
    throw new Error("Media asset management is not used in playback tests.");
  }

  async findThumbnailById(): Promise<MediaThumbnail | null> {
    throw new Error("Media asset management is not used in playback tests.");
  }

  async createThumbnail(): Promise<MediaThumbnail> {
    throw new Error("Media asset management is not used in playback tests.");
  }

  async deleteThumbnail(): Promise<void> {
    throw new Error("Media asset management is not used in playback tests.");
  }

  async listSchedules(): Promise<VideoSchedule[]> {
    throw new Error("Media asset management is not used in playback tests.");
  }

  async findScheduleById(): Promise<VideoSchedule | null> {
    throw new Error("Media asset management is not used in playback tests.");
  }

  async createSchedule(): Promise<VideoSchedule> {
    throw new Error("Media asset management is not used in playback tests.");
  }

  async updateSchedule(): Promise<VideoSchedule> {
    throw new Error("Media asset management is not used in playback tests.");
  }

  async deleteSchedule(): Promise<void> {
    throw new Error("Media asset management is not used in playback tests.");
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
    return null;
  }

  async getBroadcastDelivery(): Promise<BroadcastDelivery> {
    return { broadcast: null, devices: [] };
  }
}

class InMemoryPlaybackRepository implements PlaybackRepository {
  readonly sessions = new Map<string, PlaybackSessionRecord>();
  readonly events: PlaybackEventInput[] = [];

  async createSession(input: {
    deviceId: string;
    videoId: string;
    broadcastEventId?: string;
    startedAt: Date;
    maximumPositionMs: number;
    watchedPercentage: number;
    countedAsView: boolean;
    startupTimeMs?: number;
  }): Promise<PlaybackSessionRecord> {
    const session: PlaybackSessionRecord = {
      id: randomUUID(),
      deviceId: input.deviceId,
      videoId: input.videoId,
      broadcastEventId: input.broadcastEventId ?? null,
      startedAt: input.startedAt,
      endedAt: null,
      maximumPositionMs: input.maximumPositionMs,
      watchedPercentage: input.watchedPercentage,
      countedAsView: input.countedAsView,
      completed: false,
      startupTimeMs: input.startupTimeMs ?? null,
      videoDurationMs: 60_000,
    };

    this.sessions.set(session.id, session);

    return session;
  }

  async findSessionForDevice(
    sessionId: string,
    deviceId: string,
  ): Promise<PlaybackSessionRecord | null> {
    const session = this.sessions.get(sessionId);

    return session?.deviceId === deviceId ? session : null;
  }

  async storeEvents(input: {
    events: PlaybackEventInput[];
    sessionProgress: Map<
      string,
      {
        maximumPositionMs: number;
        watchedPercentage: number;
        countedAsView: boolean;
      }
    >;
  }): Promise<number> {
    this.events.push(...input.events);

    for (const [sessionId, progress] of input.sessionProgress) {
      const session = this.sessions.get(sessionId);

      if (session) {
        this.sessions.set(sessionId, {
          ...session,
          ...progress,
        });
      }
    }

    return input.events.length;
  }

  async completeSession(input: {
    sessionId: string;
    endedAt: Date;
    maximumPositionMs: number;
    watchedPercentage: number;
    countedAsView: boolean;
    completed: boolean;
  }): Promise<PlaybackSessionRecord> {
    const session = this.sessions.get(input.sessionId);

    if (!session) {
      throw new Error(`Missing test playback session ${input.sessionId}`);
    }

    const nextSession: PlaybackSessionRecord = {
      ...session,
      endedAt: input.endedAt,
      maximumPositionMs: input.maximumPositionMs,
      watchedPercentage: input.watchedPercentage,
      countedAsView: input.countedAsView,
      completed: input.completed,
    };

    this.sessions.set(nextSession.id, nextSession);

    return nextSession;
  }
}

class InMemoryDevicesRepository implements DevicesRepository {
  async setPresence(): Promise<void> {
    // Presence is not exercised in these tests.
  }

  readonly devices = new Map<string, RegisteredDevice>();

  async findByUuid(deviceUuid: string): Promise<RegisteredDevice | null> {
    return this.devices.get(deviceUuid) ?? null;
  }

  async findActiveById(deviceId: string): Promise<RegisteredDevice | null> {
    return (
      [...this.devices.values()].find((device) => device.id === deviceId && !device.revokedAt) ??
      null
    );
  }

  async registerOrUpdate(
    input: DeviceRegistrationInput & {
      credentialHash: string;
      credentialExpiresAt: Date;
      now: Date;
    },
  ): Promise<RegisteredDevice> {
    const existingDevice = this.devices.get(input.deviceUuid);
    const device: RegisteredDevice = {
      id: existingDevice?.id ?? deviceIdForUuid(input.deviceUuid),
      deviceUuid: input.deviceUuid,
      platform: input.platform,
      manufacturer: input.manufacturer ?? null,
      model: input.model ?? null,
      osVersion: input.osVersion ?? null,
      appVersion: input.appVersion ?? null,
      appVersionCode: input.appVersionCode ?? null,
      credentialVersion: existingDevice ? existingDevice.credentialVersion + 1 : 1,
      credentialHash: input.credentialHash,
      credentialExpiresAt: input.credentialExpiresAt,
      status: existingDevice?.status ?? "OFFLINE",
      capabilities: input.capabilities,
      remoteConfigurationVersion: existingDevice?.remoteConfigurationVersion ?? 1,
      lastSeenAt: input.now,
      registeredAt: existingDevice?.registeredAt ?? input.now,
      revokedAt: existingDevice?.revokedAt ?? null,
    };

    this.devices.set(input.deviceUuid, device);

    return device;
  }

  async rotateCredential(
    deviceId: string,
    credentialHash: string,
    credentialExpiresAt: Date,
  ): Promise<RegisteredDevice> {
    const currentDevice = [...this.devices.values()].find((device) => device.id === deviceId);

    if (!currentDevice) {
      throw new Error(`Missing test device ${deviceId}`);
    }

    const nextDevice: RegisteredDevice = {
      ...currentDevice,
      credentialHash,
      credentialExpiresAt,
      credentialVersion: currentDevice.credentialVersion + 1,
      lastSeenAt: new Date(),
    };

    this.devices.set(nextDevice.deviceUuid, nextDevice);

    return nextDevice;
  }
}

function deviceIdForUuid(deviceUuid: string): string {
  return deviceUuid === assignedDeviceUuid ? assignedDeviceId : otherDeviceId;
}

class EmptyAuthRepository implements AuthRepository {
  async findActiveAdminByLogin(): Promise<AdminAuthUser | null> {
    return null;
  }

  async findActiveAdminById(): Promise<AdminAuthUser | null> {
    return null;
  }

  async updateLastLoginAt(): Promise<void> {}

  async createSession(): Promise<AdminSession> {
    throw new Error("Admin sessions are not used in playback tests.");
  }

  async findActiveSessionById(): Promise<AdminSession | null> {
    return null;
  }

  async findActiveSessionByRefreshHash(): Promise<AdminSession | null> {
    return null;
  }

  async rotateSession(): Promise<AdminSession> {
    throw new Error("Admin sessions are not used in playback tests.");
  }

  async revokeSession(): Promise<void> {}

  async createAuditLog(): Promise<void> {}
}

class NoopUploadAuthorizer implements UploadAuthorizer {
  createUploadAuthorization(input: {
    objectKey: string;
    contentType: string;
    checksumSha256: string;
    sizeBytes: bigint;
  }): UploadAuthorization {
    return {
      method: "PUT",
      url: `test://${input.objectKey}`,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      headers: {
        "content-type": input.contentType,
        "x-mediagrid-checksum-sha256": input.checksumSha256,
        "x-mediagrid-size-bytes": input.sizeBytes.toString(),
      },
    };
  }
}

class NoopMediaAssetReader implements MediaAssetReader {
  async readAsset(): Promise<MediaAsset> {
    throw new Error("Media asset reads are not used in playback tests.");
  }
}

class NoopMediaProcessingQueue implements MediaProcessingQueue {
  async enqueue(): Promise<void> {}
}

import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildApp } from "../../app";
import type { AuthRepository } from "../auth/auth.repository";
import type { AdminAuthUser, AdminSession } from "../auth/auth.types";
import type { DevicesRepository } from "../devices/devices.repository";
import type { DeviceRegistrationInput, RegisteredDevice } from "../devices/devices.types";
import type { MediaProcessingQueue } from "./media.queue";
import type { MediaRepository } from "./media.repository";
import type { MediaAssetReader, UploadAuthorizer } from "./media.storage";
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
} from "./media.types";

const deviceUuid = "22222222-2222-4222-8222-222222222222";
const assignedDeviceId = "33333333-3333-4333-8333-333333333333";
const videoId = "77777777-7777-4777-8777-777777777777";
const otherVideoId = "88888888-8888-4888-8888-888888888888";

describe("media playback routes", () => {
  it("issues temporary playback authorization and proxies private HLS assets", async () => {
    const { app } = await buildPlaybackApp();
    const deviceAccessToken = await registerDevice(app);

    const authorizationResponse = await app.inject({
      method: "POST",
      url: `/api/v1/device/videos/${videoId}/playback-token`,
      headers: {
        authorization: `Bearer ${deviceAccessToken}`,
      },
    });
    const playback = authorizationResponse.json().data.playback;
    const token = new URL(`http://mediagrid.local${playback.manifestUrl}`).searchParams.get(
      "token",
    );
    const masterResponse = await app.inject({
      method: "GET",
      url: playback.manifestUrl,
    });
    const renditionResponse = await app.inject({
      method: "GET",
      url: `/api/v1/device/media/${videoId}/360p/index.m3u8?token=${encodeURIComponent(
        token ?? "",
      )}`,
    });
    const segmentResponse = await app.inject({
      method: "GET",
      url: `/api/v1/device/media/${videoId}/360p/segment_00000.ts?token=${encodeURIComponent(
        token ?? "",
      )}`,
    });
    const thumbnailResponse = await app.inject({
      method: "GET",
      url: playback.thumbnailUrl,
    });

    await app.close();

    expect(authorizationResponse.statusCode).toBe(200);
    expect(playback).toMatchObject({
      videoId,
      manifestUrl: expect.stringContaining(`/api/v1/device/media/${videoId}/master.m3u8?token=`),
      thumbnailUrl: expect.stringContaining(`/api/v1/device/media/${videoId}/thumbnail?token=`),
      renditions: [
        {
          resolution: "360p",
          videoCodec: "h264",
          audioCodec: "aac",
        },
      ],
    });
    expect(playback.manifestUrl).not.toContain("mediagrid_dev_secret");
    expect(masterResponse.statusCode).toBe(200);
    expect(masterResponse.headers["content-type"]).toContain("application/vnd.apple.mpegurl");
    expect(masterResponse.body).toContain("360p/index.m3u8?token=");
    expect(renditionResponse.statusCode).toBe(200);
    expect(renditionResponse.body).toContain("segment_00000.ts?token=");
    expect(segmentResponse.statusCode).toBe(200);
    expect(segmentResponse.body).toBe("segment-bytes");
    expect(thumbnailResponse.statusCode).toBe(200);
    expect(thumbnailResponse.body).toBe("poster-bytes");
  });

  it("rejects playback token requests for media that is not ready", async () => {
    const { app, mediaRepository } = await buildPlaybackApp();
    mediaRepository.setVideo({
      ...createPlayableVideo(otherVideoId),
      status: "PROCESSING",
      authorizedDeviceIds: new Set([assignedDeviceId]),
    });
    const deviceAccessToken = await registerDevice(app);

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/device/videos/${otherVideoId}/playback-token`,
      headers: {
        authorization: `Bearer ${deviceAccessToken}`,
      },
    });

    await app.close();

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({
      error: {
        code: "MEDIA_PLAYBACK_NOT_FOUND",
      },
    });
  });

  it("rejects playback token requests for media not assigned to the device", async () => {
    const { app, mediaRepository } = await buildPlaybackApp();
    mediaRepository.setVideo({
      ...createPlayableVideo(otherVideoId),
      authorizedDeviceIds: new Set(),
    });
    const deviceAccessToken = await registerDevice(app);

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/device/videos/${otherVideoId}/playback-token`,
      headers: {
        authorization: `Bearer ${deviceAccessToken}`,
      },
    });

    await app.close();

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({
      error: {
        code: "MEDIA_PLAYBACK_NOT_FOUND",
      },
    });
  });

  it("revokes playlist access after assignment eligibility changes", async () => {
    const { app, mediaRepository } = await buildPlaybackApp();
    const deviceAccessToken = await registerDevice(app);
    const authorizationResponse = await app.inject({
      method: "POST",
      url: `/api/v1/device/videos/${videoId}/playback-token`,
      headers: {
        authorization: `Bearer ${deviceAccessToken}`,
      },
    });
    const playback = authorizationResponse.json().data.playback;

    mediaRepository.setVideo({
      ...createPlayableVideo(videoId),
      authorizedDeviceIds: new Set(),
    });

    const response = await app.inject({
      method: "GET",
      url: playback.manifestUrl,
    });

    await app.close();

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({
      error: {
        code: "MEDIA_PLAYBACK_NOT_FOUND",
      },
    });
  });

  it("rejects playback tokens when they are replayed for a different video", async () => {
    const { app } = await buildPlaybackApp();
    const deviceAccessToken = await registerDevice(app);
    const authorizationResponse = await app.inject({
      method: "POST",
      url: `/api/v1/device/videos/${videoId}/playback-token`,
      headers: {
        authorization: `Bearer ${deviceAccessToken}`,
      },
    });
    const playback = authorizationResponse.json().data.playback;
    const token = new URL(`http://mediagrid.local${playback.manifestUrl}`).searchParams.get(
      "token",
    );

    const response = await app.inject({
      method: "GET",
      url: `/api/v1/device/media/${otherVideoId}/master.m3u8?token=${encodeURIComponent(
        token ?? "",
      )}`,
    });

    await app.close();

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({
      error: {
        code: "MEDIA_PLAYBACK_TOKEN_INVALID",
      },
    });
  });
});

async function buildPlaybackApp(): Promise<{
  app: Awaited<ReturnType<typeof buildApp>>;
  mediaRepository: InMemoryPlaybackMediaRepository;
}> {
  const mediaRepository = new InMemoryPlaybackMediaRepository();
  mediaRepository.setVideo(createPlayableVideo(videoId));
  const mediaAssetReader = new InMemoryMediaAssetReader(
    new Map([
      [
        `hls/${videoId}/master.m3u8`,
        textAsset(
          "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=600000,RESOLUTION=640x360\n360p/index.m3u8\n",
        ),
      ],
      [
        `hls/${videoId}/360p/index.m3u8`,
        textAsset("#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXTINF:6.000,\nsegment_00000.ts\n"),
      ],
      [`hls/${videoId}/360p/segment_00000.ts`, textAsset("segment-bytes", "video/mp2t")],
      [`thumbnails/${videoId}/poster.jpg`, textAsset("poster-bytes", "image/jpeg")],
    ]),
  );
  const app = await buildApp({
    enableInfrastructure: false,
    authRepository: new EmptyAuthRepository(),
    devicesRepository: new InMemoryDevicesRepository(),
    mediaRepository,
    mediaProcessingQueue: new NoopMediaProcessingQueue(),
    uploadAuthorizer: new NoopUploadAuthorizer(),
    mediaAssetReader,
  });

  return { app, mediaRepository };
}

async function registerDevice(app: Awaited<ReturnType<typeof buildApp>>): Promise<string> {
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

function createPlayableVideo(id: string): TestPlayableMedia {
  return {
    id,
    titleUz: null,
    titleRu: null,
    titleEn: "Launch video",
    durationMs: 12_000,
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
    thumbnails: [
      {
        id: randomUUID(),
        type: "POSTER",
        objectKey: `thumbnails/${id}/poster.jpg`,
        width: 640,
        height: 360,
      },
    ],
    authorizedDeviceIds: new Set([assignedDeviceId]),
  };
}

function textAsset(body: string, contentType = "application/vnd.apple.mpegurl"): MediaAsset {
  return {
    body: new TextEncoder().encode(body),
    contentType,
  };
}

type TestPlayableMedia = PlayableMedia & {
  authorizedDeviceIds: Set<string>;
};

class InMemoryPlaybackMediaRepository implements MediaRepository {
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

    return toPlayableMedia(video);
  }

  async listPlayableForDevice(input: { deviceId: string }): Promise<PlayableMedia[]> {
    return [...this.videos.values()]
      .filter((video) => video.authorizedDeviceIds.has(input.deviceId))
      .map(toPlayableMedia);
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

function toPlayableMedia(video: TestPlayableMedia): PlayableMedia {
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

class InMemoryMediaAssetReader implements MediaAssetReader {
  constructor(private readonly assets: Map<string, MediaAsset>) {}

  async readAsset(objectKey: string): Promise<MediaAsset> {
    const asset = this.assets.get(objectKey);

    if (!asset) {
      throw new Error(`Missing test media asset ${objectKey}`);
    }

    return asset;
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
      id: existingDevice?.id ?? assignedDeviceId,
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

class NoopMediaProcessingQueue implements MediaProcessingQueue {
  async enqueue(): Promise<void> {}
}

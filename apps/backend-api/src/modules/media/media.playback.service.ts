import { jwtVerify, SignJWT } from "jose";
import {
  InvalidMediaAssetPathError,
  InvalidPlaybackTokenError,
  MediaAssetNotFoundError,
  MediaPlaybackNotFoundError,
} from "./media.errors";
import type { MediaRepository } from "./media.repository";
import type { MediaAssetReader } from "./media.storage";
import type {
  MediaAsset,
  PlayableMedia,
  PublicDeviceCatalogVideo,
  PublicPlaybackAuthorization,
} from "./media.types";

export type PlaybackTokenConfig = {
  secret: string;
  issuer: string;
  audience: string;
  ttlSeconds: number;
};

export class MediaPlaybackService {
  private readonly secret: Uint8Array;

  constructor(
    private readonly mediaRepository: MediaRepository,
    private readonly assetReader: MediaAssetReader,
    private readonly tokenConfig: PlaybackTokenConfig,
  ) {
    this.secret = new TextEncoder().encode(tokenConfig.secret);
  }

  async createPlaybackAuthorization(input: {
    deviceId: string;
    videoId: string;
  }): Promise<PublicPlaybackAuthorization> {
    const media = await this.getPlayableMedia({
      videoId: input.videoId,
      deviceId: input.deviceId,
    });
    const token = await this.createToken({
      deviceId: input.deviceId,
      videoId: media.id,
    });
    const expiresAt = new Date(Date.now() + this.tokenConfig.ttlSeconds * 1000).toISOString();
    const encodedToken = encodeURIComponent(token);

    return {
      playback: {
        videoId: media.id,
        manifestUrl: `/api/v1/device/media/${media.id}/master.m3u8?token=${encodedToken}`,
        thumbnailUrl:
          media.thumbnails.length === 0
            ? null
            : `/api/v1/device/media/${media.id}/thumbnail?token=${encodedToken}`,
        expiresAt,
        renditions: media.renditions.map((rendition) => ({
          resolution: rendition.resolution,
          width: rendition.width,
          height: rendition.height,
          bitrate: rendition.bitrate,
          videoCodec: rendition.videoCodec,
          audioCodec: rendition.audioCodec,
        })),
      },
    };
  }

  /**
   * The device home catalog: every video this device can currently play.
   * Thumbnail URLs carry a per-video playback token so the TV can render the
   * grid without a separate authorization round-trip per tile.
   */
  async listDeviceCatalog(deviceId: string): Promise<PublicDeviceCatalogVideo[]> {
    const videos = await this.mediaRepository.listPlayableForDevice({
      deviceId,
      now: new Date(),
    });

    return Promise.all(
      videos.map(async (video) => {
        const hasThumbnail = video.thumbnails.length > 0;
        const token = hasThumbnail
          ? encodeURIComponent(await this.createToken({ deviceId, videoId: video.id }))
          : null;

        return {
          id: video.id,
          titleUz: video.titleUz,
          titleRu: video.titleRu,
          titleEn: video.titleEn,
          durationMs: video.durationMs,
          publishedAt: video.publishedAt?.toISOString() ?? null,
          thumbnailUrl: token ? `/api/v1/device/media/${video.id}/thumbnail?token=${token}` : null,
        };
      }),
    );
  }

  async readMasterPlaylist(input: { videoId: string; token: string }): Promise<MediaAsset> {
    const deviceId = await this.verifyToken(input.token, input.videoId);
    await this.getPlayableMedia({
      videoId: input.videoId,
      deviceId,
    });

    return this.readPlaylistAsset(`hls/${input.videoId}/master.m3u8`, input.token);
  }

  async readRenditionPlaylist(input: {
    videoId: string;
    resolution: string;
    token: string;
  }): Promise<MediaAsset> {
    const deviceId = await this.verifyToken(input.token, input.videoId);
    const media = await this.getPlayableMedia({
      videoId: input.videoId,
      deviceId,
    });
    const rendition = media.renditions.find(
      (candidate) => candidate.resolution === input.resolution,
    );

    if (!rendition) {
      throw new MediaAssetNotFoundError();
    }

    return this.readPlaylistAsset(rendition.playlistObjectKey, input.token);
  }

  async readSegment(input: {
    videoId: string;
    resolution: string;
    segment: string;
    token: string;
  }): Promise<MediaAsset> {
    const deviceId = await this.verifyToken(input.token, input.videoId);
    const media = await this.getPlayableMedia({
      videoId: input.videoId,
      deviceId,
    });

    if (!isSafeHlsSegmentName(input.segment)) {
      throw new InvalidMediaAssetPathError();
    }

    if (!media.renditions.some((rendition) => rendition.resolution === input.resolution)) {
      throw new MediaAssetNotFoundError();
    }

    return this.readAsset(`hls/${input.videoId}/${input.resolution}/${input.segment}`);
  }

  async readThumbnail(input: { videoId: string; token: string }): Promise<MediaAsset> {
    const deviceId = await this.verifyToken(input.token, input.videoId);
    const media = await this.getPlayableMedia({
      videoId: input.videoId,
      deviceId,
    });
    const thumbnail =
      media.thumbnails.find((candidate) => candidate.type === "CUSTOM") ??
      media.thumbnails.find((candidate) => candidate.type === "POSTER") ??
      media.thumbnails[0];

    if (!thumbnail) {
      throw new MediaAssetNotFoundError();
    }

    return this.readAsset(thumbnail.objectKey);
  }

  private async getPlayableMedia(input: {
    videoId: string;
    deviceId: string;
  }): Promise<PlayableMedia> {
    const media = await this.mediaRepository.findPlayableByIdForDevice({
      videoId: input.videoId,
      deviceId: input.deviceId,
      now: new Date(),
    });

    if (
      !media ||
      !["READY", "PUBLISHED"].includes(media.status) ||
      media.renditions.length === 0 ||
      (media.expiresAt && media.expiresAt.getTime() <= Date.now())
    ) {
      throw new MediaPlaybackNotFoundError();
    }

    return media;
  }

  private async createToken(input: { deviceId: string; videoId: string }): Promise<string> {
    return new SignJWT({
      scope: "media:read",
      videoId: input.videoId,
    })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(input.deviceId)
      .setIssuedAt()
      .setIssuer(this.tokenConfig.issuer)
      .setAudience(this.tokenConfig.audience)
      .setExpirationTime(`${this.tokenConfig.ttlSeconds}s`)
      .sign(this.secret);
  }

  private async verifyToken(token: string, videoId: string): Promise<string> {
    try {
      const { payload } = await jwtVerify(token, this.secret, {
        issuer: this.tokenConfig.issuer,
        audience: this.tokenConfig.audience,
      });

      if (
        payload.scope !== "media:read" ||
        payload.videoId !== videoId ||
        typeof payload.sub !== "string"
      ) {
        throw new InvalidPlaybackTokenError();
      }

      return payload.sub;
    } catch (error) {
      if (error instanceof InvalidPlaybackTokenError) {
        throw error;
      }

      throw new InvalidPlaybackTokenError();
    }
  }

  private async readPlaylistAsset(objectKey: string, token: string): Promise<MediaAsset> {
    const asset = await this.readAsset(objectKey);
    const playlist = new TextDecoder().decode(asset.body);

    return {
      body: new TextEncoder().encode(appendTokenToPlaylistUris(playlist, token)),
      contentType: "application/vnd.apple.mpegurl",
    };
  }

  private async readAsset(objectKey: string): Promise<MediaAsset> {
    try {
      return await this.assetReader.readAsset(objectKey);
    } catch {
      throw new MediaAssetNotFoundError();
    }
  }
}

function appendTokenToPlaylistUris(playlist: string, token: string): string {
  const tokenQuery = `token=${encodeURIComponent(token)}`;

  return playlist
    .split("\n")
    .map((line) => {
      const trimmed = line.trim();

      if (!trimmed || trimmed.startsWith("#")) {
        return line;
      }

      const separator = trimmed.includes("?") ? "&" : "?";

      return `${trimmed}${separator}${tokenQuery}`;
    })
    .join("\n");
}

function isSafeHlsSegmentName(segment: string): boolean {
  return /^[A-Za-z0-9._-]+\.ts$/.test(segment);
}

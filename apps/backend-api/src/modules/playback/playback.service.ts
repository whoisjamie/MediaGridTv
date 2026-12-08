import type { MediaRepository } from "../media/media.repository";
import {
  InvalidPlaybackEventBatchError,
  PlaybackMediaNotPlayableError,
  PlaybackSessionNotFoundError,
} from "./playback.errors";
import type { PlaybackRepository } from "./playback.repository";
import type { PlaybackEventInput, PlaybackSessionRecord, PublicPlaybackSession } from "./playback.types";

export class PlaybackService {
  constructor(
    private readonly playbackRepository: PlaybackRepository,
    private readonly mediaRepository: MediaRepository,
  ) {}

  async createSession(input: {
    deviceId: string;
    videoId: string;
    broadcastEventId?: string;
    startedAt?: string;
    startupTimeMs?: number;
    positionMs?: number;
  }): Promise<PublicPlaybackSession> {
    const now = new Date();
    const media = await this.mediaRepository.findPlayableByIdForDevice({
      videoId: input.videoId,
      deviceId: input.deviceId,
      now,
    });

    if (!media) {
      throw new PlaybackMediaNotPlayableError();
    }

    const maximumPositionMs = normalizePosition(input.positionMs);
    const watchedPercentage = calculateWatchedPercentage(maximumPositionMs, media.durationMs);
    const session = await this.playbackRepository.createSession({
      deviceId: input.deviceId,
      videoId: input.videoId,
      broadcastEventId: input.broadcastEventId,
      startedAt: input.startedAt ? new Date(input.startedAt) : now,
      maximumPositionMs,
      watchedPercentage,
      countedAsView: watchedPercentage >= 50,
      startupTimeMs: input.startupTimeMs,
    });

    return toPublicPlaybackSession(session);
  }

  async recordEvents(input: {
    deviceId: string;
    events: PlaybackEventInput[];
  }): Promise<{ accepted: number }> {
    if (input.events.length === 0 || input.events.length > 100) {
      throw new InvalidPlaybackEventBatchError();
    }

    const sessionProgress = new Map<
      string,
      {
        maximumPositionMs: number;
        watchedPercentage: number;
        countedAsView: boolean;
      }
    >();

    for (const event of input.events) {
      const positionMs = normalizePosition(event.positionMs);

      if (event.sessionId) {
        const session = await this.playbackRepository.findSessionForDevice(
          event.sessionId,
          input.deviceId,
        );

        if (!session || session.videoId !== event.videoId) {
          throw new PlaybackSessionNotFoundError();
        }

        const previousProgress = sessionProgress.get(session.id);
        const maximumPositionMs = Math.max(
          previousProgress?.maximumPositionMs ?? session.maximumPositionMs,
          positionMs,
        );
        const watchedPercentage = calculateWatchedPercentage(
          maximumPositionMs,
          session.videoDurationMs,
        );
        sessionProgress.set(session.id, {
          maximumPositionMs,
          watchedPercentage,
          countedAsView:
            session.countedAsView ||
            previousProgress?.countedAsView === true ||
            watchedPercentage >= 50,
        });
        continue;
      }

      const playableMedia = await this.mediaRepository.findPlayableByIdForDevice({
        videoId: event.videoId,
        deviceId: input.deviceId,
        now: new Date(),
      });

      if (!playableMedia) {
        throw new PlaybackMediaNotPlayableError();
      }
    }

    return {
      accepted: await this.playbackRepository.storeEvents({
        deviceId: input.deviceId,
        events: input.events.map((event) => ({
          ...event,
          positionMs: event.positionMs === undefined ? undefined : normalizePosition(event.positionMs),
        })),
        sessionProgress,
      }),
    };
  }

  async completeSession(input: {
    deviceId: string;
    sessionId: string;
    endedAt?: string;
    positionMs?: number;
    completed?: boolean;
  }): Promise<PublicPlaybackSession> {
    const session = await this.playbackRepository.findSessionForDevice(
      input.sessionId,
      input.deviceId,
    );

    if (!session) {
      throw new PlaybackSessionNotFoundError();
    }

    const maximumPositionMs = Math.max(
      session.maximumPositionMs,
      normalizePosition(input.positionMs),
    );
    const watchedPercentage = calculateWatchedPercentage(maximumPositionMs, session.videoDurationMs);
    const completed = session.completed || input.completed === true || watchedPercentage >= 95;
    const countedAsView = session.countedAsView || watchedPercentage >= 50;

    return toPublicPlaybackSession(
      await this.playbackRepository.completeSession({
        sessionId: session.id,
        endedAt: input.endedAt ? new Date(input.endedAt) : new Date(),
        maximumPositionMs,
        watchedPercentage,
        countedAsView,
        completed,
      }),
    );
  }
}

export function toPublicPlaybackSession(session: PlaybackSessionRecord): PublicPlaybackSession {
  return {
    id: session.id,
    deviceId: session.deviceId,
    videoId: session.videoId,
    broadcastEventId: session.broadcastEventId,
    startedAt: session.startedAt.toISOString(),
    endedAt: session.endedAt?.toISOString() ?? null,
    maximumPositionMs: session.maximumPositionMs,
    watchedPercentage: session.watchedPercentage,
    countedAsView: session.countedAsView,
    completed: session.completed,
    startupTimeMs: session.startupTimeMs,
  };
}

function calculateWatchedPercentage(positionMs: number, durationMs: number | null): number {
  if (!durationMs || durationMs <= 0) {
    return 0;
  }

  return Math.min(100, Math.floor((positionMs / durationMs) * 100));
}

function normalizePosition(positionMs: number | undefined): number {
  if (positionMs === undefined) {
    return 0;
  }

  return Math.max(0, Math.floor(positionMs));
}

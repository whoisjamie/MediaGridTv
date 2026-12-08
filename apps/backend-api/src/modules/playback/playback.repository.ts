import type { PrismaClient } from "@mediagrid/database";
import type { PlaybackEventInput, PlaybackSessionRecord } from "./playback.types";

export interface PlaybackRepository {
  createSession(input: {
    deviceId: string;
    videoId: string;
    broadcastEventId?: string;
    startedAt: Date;
    maximumPositionMs: number;
    watchedPercentage: number;
    countedAsView: boolean;
    startupTimeMs?: number;
  }): Promise<PlaybackSessionRecord>;
  findSessionForDevice(sessionId: string, deviceId: string): Promise<PlaybackSessionRecord | null>;
  storeEvents(input: {
    deviceId: string;
    events: PlaybackEventInput[];
    sessionProgress: Map<
      string,
      {
        maximumPositionMs: number;
        watchedPercentage: number;
        countedAsView: boolean;
      }
    >;
  }): Promise<number>;
  completeSession(input: {
    sessionId: string;
    endedAt: Date;
    maximumPositionMs: number;
    watchedPercentage: number;
    countedAsView: boolean;
    completed: boolean;
  }): Promise<PlaybackSessionRecord>;
}

export class PrismaPlaybackRepository implements PlaybackRepository {
  constructor(private readonly prisma: PrismaClient) {}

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
    const session = await this.prisma.playbackSession.create({
      data: {
        deviceId: input.deviceId,
        videoId: input.videoId,
        broadcastEventId: input.broadcastEventId,
        startedAt: input.startedAt,
        maximumPositionMs: input.maximumPositionMs,
        watchedPercentage: input.watchedPercentage,
        countedAsView: input.countedAsView,
        startupTimeMs: input.startupTimeMs,
      },
      select: playbackSessionSelect,
    });

    return toPlaybackSessionRecord(session);
  }

  async findSessionForDevice(
    sessionId: string,
    deviceId: string,
  ): Promise<PlaybackSessionRecord | null> {
    const session = await this.prisma.playbackSession.findFirst({
      where: {
        id: sessionId,
        deviceId,
      },
      select: playbackSessionSelect,
    });

    return session ? toPlaybackSessionRecord(session) : null;
  }

  async storeEvents(input: {
    deviceId: string;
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
    await this.prisma.$transaction(async (transaction) => {
      for (const event of input.events) {
        await transaction.playbackEvent.create({
          data: {
            playbackSessionId: event.sessionId,
            deviceId: input.deviceId,
            videoId: event.videoId,
            type: event.type,
            positionMs: event.positionMs,
            details:
              event.details === undefined ? undefined : JSON.parse(JSON.stringify(event.details)),
            occurredAt: event.occurredAt ? new Date(event.occurredAt) : new Date(),
          },
        });
      }

      for (const [sessionId, progress] of input.sessionProgress) {
        await transaction.playbackSession.update({
          where: {
            id: sessionId,
          },
          data: {
            maximumPositionMs: progress.maximumPositionMs,
            watchedPercentage: progress.watchedPercentage,
            countedAsView: progress.countedAsView,
          },
        });
      }
    });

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
    const session = await this.prisma.playbackSession.update({
      where: {
        id: input.sessionId,
      },
      data: {
        endedAt: input.endedAt,
        maximumPositionMs: input.maximumPositionMs,
        watchedPercentage: input.watchedPercentage,
        countedAsView: input.countedAsView,
        completed: input.completed,
      },
      select: playbackSessionSelect,
    });

    return toPlaybackSessionRecord(session);
  }
}

const playbackSessionSelect = {
  id: true,
  deviceId: true,
  videoId: true,
  broadcastEventId: true,
  startedAt: true,
  endedAt: true,
  maximumPositionMs: true,
  watchedPercentage: true,
  countedAsView: true,
  completed: true,
  startupTimeMs: true,
  video: {
    select: {
      durationMs: true,
    },
  },
} as const;

function toPlaybackSessionRecord(session: {
  id: string;
  deviceId: string;
  videoId: string;
  broadcastEventId: string | null;
  startedAt: Date;
  endedAt: Date | null;
  maximumPositionMs: number;
  watchedPercentage: number;
  countedAsView: boolean;
  completed: boolean;
  startupTimeMs: number | null;
  video: {
    durationMs: number | null;
  };
}): PlaybackSessionRecord {
  return {
    id: session.id,
    deviceId: session.deviceId,
    videoId: session.videoId,
    broadcastEventId: session.broadcastEventId,
    startedAt: session.startedAt,
    endedAt: session.endedAt,
    maximumPositionMs: session.maximumPositionMs,
    watchedPercentage: session.watchedPercentage,
    countedAsView: session.countedAsView,
    completed: session.completed,
    startupTimeMs: session.startupTimeMs,
    videoDurationMs: session.video.durationMs,
  };
}

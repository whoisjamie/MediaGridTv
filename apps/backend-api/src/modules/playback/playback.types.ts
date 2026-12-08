export type PlaybackSessionRecord = {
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
  videoDurationMs: number | null;
};

export type PublicPlaybackSession = {
  id: string;
  deviceId: string;
  videoId: string;
  broadcastEventId: string | null;
  startedAt: string;
  endedAt: string | null;
  maximumPositionMs: number;
  watchedPercentage: number;
  countedAsView: boolean;
  completed: boolean;
  startupTimeMs: number | null;
};

export type PlaybackEventInput = {
  sessionId?: string;
  videoId: string;
  type: string;
  positionMs?: number;
  details?: unknown;
  occurredAt?: string;
};

export type StoredPlaybackEvent = {
  id: string;
  playbackSessionId: string | null;
  deviceId: string;
  videoId: string;
  type: string;
  positionMs: number | null;
  details: unknown;
  occurredAt: Date;
};

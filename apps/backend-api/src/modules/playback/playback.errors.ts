import { AppError } from "@mediagrid/backend-core";

export const playbackErrorCodes = {
  mediaNotPlayable: "PLAYBACK_MEDIA_NOT_PLAYABLE",
  sessionNotFound: "PLAYBACK_SESSION_NOT_FOUND",
  invalidEventBatch: "PLAYBACK_INVALID_EVENT_BATCH",
} as const;

export class PlaybackMediaNotPlayableError extends AppError {
  constructor() {
    super(playbackErrorCodes.mediaNotPlayable, "Media is not playable by this device.", 404);
  }
}

export class PlaybackSessionNotFoundError extends AppError {
  constructor() {
    super(playbackErrorCodes.sessionNotFound, "Playback session was not found.", 404);
  }
}

export class InvalidPlaybackEventBatchError extends AppError {
  constructor() {
    super(playbackErrorCodes.invalidEventBatch, "Playback event batch is invalid.", 422);
  }
}

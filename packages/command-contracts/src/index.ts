export const commandTypes = [
  "REQUEST_STATUS",
  "PLAY_VIDEO",
  "PAUSE",
  "RESUME",
  "RESTART_CURRENT",
  "STOP",
  "SEEK",
  "SET_VOLUME",
  "MUTE",
  "UNMUTE",
  "REFRESH_CATALOG",
  "RELOAD_CONFIGURATION",
  "CLEAR_CACHE",
  "RELOAD_APPLICATION",
  "CHECK_FOR_UPDATE",
  "DOWNLOAD_UPDATE",
  "INSTALL_UPDATE_WHERE_SUPPORTED",
] as const;

export type CommandType = (typeof commandTypes)[number];

export const commandDispatchQueueName = "device-command-dispatch";
export const commandDispatchJobName = "dispatch-device-command";

export type CommandDispatchJob = {
  commandId: string;
  deviceId: string;
  priority: number;
  expiresAt: string;
  enqueuedAt: string;
};

export type PlayVideoCommandInput = {
  broadcastEventId: string;
  videoId: string;
};

export type PlayVideoCommandPayload = {
  broadcastEventId: string;
  videoId: string;
  countdownSeconds: number;
  serverTime: string;
};

export function createPlayVideoCommandPayload(
  input: PlayVideoCommandInput,
  options: {
    serverTime?: Date;
    countdownSeconds?: number;
  } = {},
): PlayVideoCommandPayload {
  return {
    broadcastEventId: input.broadcastEventId,
    videoId: input.videoId,
    countdownSeconds: options.countdownSeconds ?? 5,
    serverTime: (options.serverTime ?? new Date()).toISOString(),
  };
}

export function playVideoCommandIdempotencyKey(broadcastEventId: string, deviceId: string): string {
  return `broadcast:${broadcastEventId}:${deviceId}`;
}

export function playVideoCommandPriority(): number {
  return 100;
}

export type DeviceCommandEnvelope = {
  id: string;
  type: CommandType;
  version: 1;
  timestamp: string;
  correlationId: string;
  idempotencyKey: string;
  expiresAt: string;
  payload: unknown;
};

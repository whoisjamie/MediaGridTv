import type { PlayVideoCommandPayload } from "@mediagrid/command-contracts";

export type TvPlatformAdapter = {
  platformName: "tizen" | "webos";
  supportsPersistentCache: boolean;
  playHls(manifestUrl: string, options?: TvPlayHlsOptions): Promise<void>;
  stopPlayback?(): Promise<void>;
  getPlaybackPositionMs?(): Promise<number>;
  clearPrivateCache?(): Promise<void>;
  reloadConfiguration?(): Promise<void>;
  getDeviceStatus?(): Promise<Record<string, unknown>>;
  readPrivateValue(key: string): Promise<string | null>;
  writePrivateValue(key: string, value: string): Promise<void>;
  removePrivateValue?(key: string): Promise<void>;
};

export type FocusDirection = "up" | "down" | "left" | "right";

export type TvPlayHlsOptions = {
  onEnded?: () => void | Promise<void>;
};

export type TvPrivateStorageAdapter = Pick<
  TvPlatformAdapter,
  "readPrivateValue" | "writePrivateValue" | "removePrivateValue"
>;

export type TvPlaybackTimeout = number | ReturnType<typeof setTimeout>;

export type TvPlaybackTimerOptions = {
  setTimeoutFn?: (callback: () => void, delayMs: number) => TvPlaybackTimeout;
  clearTimeoutFn?: (timeoutId: TvPlaybackTimeout) => void;
};

export type TizenAvPlayApi = {
  open(url: string): void;
  prepareAsync(successCallback: () => void, errorCallback?: (error: unknown) => void): void;
  play(): void;
  stop(): void;
  close(): void;
  getCurrentTime?(): number;
  seekTo?(milliseconds: number): void;
  setDisplayRect?(x: number, y: number, width: number, height: number): void;
  setListener?(listener: Record<string, (...args: unknown[]) => void>): void;
};

export type TizenAvPlayAdapterOptions = TvPrivateStorageAdapter &
  TvPlaybackTimerOptions & {
    avplay?: TizenAvPlayApi | null;
    displayRect?: {
      x: number;
      y: number;
      width: number;
      height: number;
    };
  };

export type HtmlVideoPlaybackAdapterOptions = TvPrivateStorageAdapter &
  TvPlaybackTimerOptions & {
    platformName: "webos";
    document?: Document;
    videoElement?: HTMLVideoElement;
  };

export type TvCommandStatus =
  | "PENDING"
  | "QUEUED"
  | "DISPATCHED"
  | "RECEIVED"
  | "EXECUTING"
  | "SUCCEEDED"
  | "FAILED"
  | "EXPIRED"
  | "CANCELLED";

export type PublicTvCommand = {
  id: string;
  commandType: string;
  payload: unknown;
  idempotencyKey: string;
  priority: number;
  expiresAt: string;
  status: TvCommandStatus;
  createdAt: string;
};

export type TvCommandResultStatus = "SUCCEEDED" | "FAILED";

export type TvCommandExecutionResult = {
  status: TvCommandResultStatus;
  result?: unknown;
  error?: unknown;
};

export type TvCommandHandler = (
  command: PublicTvCommand,
) => Promise<TvCommandExecutionResult> | TvCommandExecutionResult;

export type TvCommandHandlers = Partial<Record<string, TvCommandHandler>> & {
  fallback?: TvCommandHandler;
};

export type TvCommandHandlerFactory = {
  handlers: TvCommandHandlers;
  checkForMissedBroadcast: () => Promise<void>;
};

export type DeviceCommandServerMessage =
  | {
      type: "DEVICE_COMMAND";
      version: 1;
      command: PublicTvCommand;
    }
  | {
      type: "AUTHENTICATED";
      version: 1;
      deviceId: string;
    }
  | {
      type: "PONG";
      version: 1;
      timestamp: string;
    };

export type TvCommandConnectionStatus = "idle" | "connecting" | "authenticated" | "disconnected";

export type TvCommandClientState = {
  connectionStatus: TvCommandConnectionStatus;
  authenticatedDeviceId: string | null;
  pendingCommandCount: number;
  completedCommandCount: number;
  lastError: string | null;
  nextReconnectDelayMs: number | null;
};

export type TvCommandSocket = {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(event: "open", listener: () => void): void;
  addEventListener(event: "message", listener: (event: { data: unknown }) => void): void;
  addEventListener(event: "close", listener: () => void): void;
  addEventListener(event: "error", listener: () => void): void;
};

export type TvCommandClientOptions = {
  apiBaseUrl: string;
  accessToken: TvAccessTokenProvider;
  handlers: TvCommandHandlers;
  checkForMissedBroadcast?: () => Promise<void>;
  fetcher?: TvCommandFetch;
  socketFactory?: (url: string) => TvCommandSocket;
  reconnect?: boolean;
  reconnectBaseDelayMs?: number;
  reconnectMaxDelayMs?: number;
  reconnectJitterRatio?: number;
  random?: () => number;
  setTimeoutFn?: (callback: () => void, delayMs: number) => TvReconnectTimeout;
  clearTimeoutFn?: (timeoutId: TvReconnectTimeout) => void;
  completedCommandLimit?: number;
  onStateChange?: (state: TvCommandClientState) => void;
};

export type TvCommandFetch = (input: URL, init?: RequestInit) => Promise<Response>;
export type TvAccessTokenProvider = string | (() => string | Promise<string>);
type TvReconnectTimeout = number | ReturnType<typeof setTimeout>;

export type TvDeviceRegistrationPlatform = "ANDROID_TV" | "FIRE_TV" | "TIZEN" | "WEBOS";

export type TvDeviceRegistrationProfile = {
  deviceUuid?: string;
  platform: TvDeviceRegistrationPlatform;
  manufacturer?: string;
  model?: string;
  osVersion?: string;
  appVersion?: string;
  appVersionCode?: number;
  capabilities?: unknown;
};

export type TvRegisteredDevice = {
  id: string;
  deviceUuid: string;
  platform: TvDeviceRegistrationPlatform;
  status: "ONLINE" | "OFFLINE" | "DISABLED" | "REVOKED";
  credentialVersion: number;
  remoteConfigurationVersion: number;
};

export type TvDeviceEnrollment = {
  id: string;
  deviceUuid: string;
  platform: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
};

export type TvDeviceTokens = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
};

export type TvDeviceAuthResponse = {
  device: TvRegisteredDevice;
  tokens: TvDeviceTokens;
};

export type TvStoredDeviceCredentials = TvDeviceAuthResponse & {
  accessTokenExpiresAt: string;
};

export type TvDeviceConfig = {
  device: TvRegisteredDevice;
  serverTime: string;
  commandWebSocketPath: string;
};

export type TvDeviceCredentialManagerOptions = {
  adapter: Pick<TvPlatformAdapter, "readPrivateValue" | "writePrivateValue" | "removePrivateValue">;
  apiBaseUrl: string;
  bootstrapSecret?: string;
  registration: TvDeviceRegistrationProfile;
  fetcher?: TvCommandFetch;
  now?: () => Date;
  uuidFactory?: () => string;
  refreshSkewMs?: number;
};

export type TvDeviceCommandRuntimeStatus =
  "idle" | "authenticating" | "running" | "stopped" | "error";

export type TvDeviceCommandRuntimeState = {
  runtimeStatus: TvDeviceCommandRuntimeStatus;
  deviceId: string | null;
  credentialVersion: number | null;
  remoteConfigurationVersion: number | null;
  serverTime: string | null;
  commandWebSocketPath: string | null;
  commandClient: TvCommandClientState;
  lastError: string | null;
};

export type TvDeviceCommandRuntimeOptions = Omit<
  TvCommandClientOptions,
  "accessToken" | "onStateChange"
> & {
  credentialManager: Pick<TvDeviceCredentialManager, "getAccessToken" | "getDeviceConfig">;
  onStateChange?: (state: TvDeviceCommandRuntimeState) => void;
};

export type TvDeviceCommandRuntimeListener = (state: TvDeviceCommandRuntimeState) => void;

export type PlaybackAuthorization = {
  playback: {
    videoId: string;
    manifestUrl: string;
    thumbnailUrl: string | null;
    expiresAt: string;
    renditions: Array<{
      resolution: string;
      width: number;
      height: number;
      bitrate: number;
      videoCodec: string;
      audioCodec: string;
    }>;
  };
};

export type TvPlaybackSession = {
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

export type TvPlaybackAnalyticsEvent = {
  sessionId?: string;
  videoId: string;
  type: string;
  positionMs?: number;
  details?: unknown;
  occurredAt?: string;
};

export type TvPlaybackAnalyticsClientOptions = {
  apiBaseUrl: string;
  accessToken: TvAccessTokenProvider;
  fetcher?: TvCommandFetch;
  now?: () => Date;
};

export type TvCommandHandlerFactoryOptions = {
  adapter: TvPlatformAdapter;
  apiBaseUrl: string;
  accessToken: TvAccessTokenProvider;
  fetcher?: TvCommandFetch;
  playbackAnalytics?: TvPlaybackAnalyticsClient;
  now?: () => Date;
  setTimeoutFn?: (callback: () => void, delayMs: number) => TvPlaybackTimeout;
  clearTimeoutFn?: (timeoutId: TvPlaybackTimeout) => void;
  onBroadcastStarted?: (input: {
    broadcastEventId: string;
    playback: PlaybackAuthorization["playback"];
    playbackSessionId?: string;
  }) => void | Promise<void>;
  onBroadcastEnded?: () => void | Promise<void>;
  onCountdownTick?: (secondsRemaining: number) => void;
};

type ActiveBroadcastSession = {
  broadcastEventId: string;
  videoId: string;
  sessionId: string;
};

type BroadcastPlaybackCommandOptions = TvCommandHandlerFactoryOptions & {
  fetcher: TvCommandFetch;
  onPlaybackSessionChanged?: (session: ActiveBroadcastSession | null) => void;
};

const deviceCredentialStorageKey = "mediagrid.tv.deviceCredentials.v1";
const deviceUuidStorageKey = "mediagrid.tv.deviceUuid.v1";
const defaultRefreshSkewMs = 60_000;

export class TvDeviceCredentialManager {
  private readonly fetcher: TvCommandFetch;
  private readonly now: () => Date;
  private readonly uuidFactory: () => string;
  private readonly refreshSkewMs: number;

  constructor(private readonly options: TvDeviceCredentialManagerOptions) {
    this.fetcher = options.fetcher ?? fetch;
    this.now = options.now ?? (() => new Date());
    this.uuidFactory = options.uuidFactory ?? defaultUuidFactory;
    this.refreshSkewMs = options.refreshSkewMs ?? defaultRefreshSkewMs;
  }

  async getStoredCredentials(): Promise<TvStoredDeviceCredentials | null> {
    const storedValue = await this.options.adapter.readPrivateValue(deviceCredentialStorageKey);

    if (!storedValue) {
      return null;
    }

    try {
      const parsed = JSON.parse(storedValue) as TvStoredDeviceCredentials;

      if (!isStoredDeviceCredentials(parsed)) {
        return null;
      }

      return parsed;
    } catch {
      return null;
    }
  }

  async ensureAuthenticated(): Promise<TvStoredDeviceCredentials> {
    const storedCredentials = await this.getStoredCredentials();

    if (storedCredentials && this.hasUsableAccessToken(storedCredentials)) {
      return storedCredentials;
    }

    if (storedCredentials?.tokens.refreshToken) {
      try {
        return await this.refresh(
          storedCredentials.device.deviceUuid,
          storedCredentials.tokens.refreshToken,
        );
      } catch {
        await this.clearStoredCredentials();
      }
    }

    return this.register();
  }

  async getAccessToken(): Promise<string> {
    const credentials = await this.ensureAuthenticated();

    return credentials.tokens.accessToken;
  }

  async getDeviceConfig(): Promise<TvDeviceConfig> {
    const accessToken = await this.getAccessToken();
    const response = await tvApiRequest<{ data: TvDeviceConfig }>("/api/v1/device/config", {
      apiBaseUrl: this.options.apiBaseUrl,
      accessToken,
      fetcher: this.fetcher,
    });

    return response.data;
  }

  async clearStoredCredentials(): Promise<void> {
    await this.removePrivateValue(deviceCredentialStorageKey);
  }

  private async register(): Promise<TvStoredDeviceCredentials> {
    if (!this.options.bootstrapSecret) {
      throw new Error("Device bootstrap credential is required for first registration.");
    }

    const deviceUuid = this.options.registration.deviceUuid ?? (await this.getOrCreateDeviceUuid());
    const response = await this.requestDeviceAuth("/api/v1/device/register", {
      method: "POST",
      headers: {
        "x-device-bootstrap-secret": this.options.bootstrapSecret,
      },
      body: JSON.stringify({
        ...this.options.registration,
        deviceUuid,
      }),
    });

    return this.storeCredentials(response);
  }

  private async refresh(
    deviceUuid: string,
    refreshToken: string,
  ): Promise<TvStoredDeviceCredentials> {
    const response = await this.requestDeviceAuth("/api/v1/device/token/refresh", {
      method: "POST",
      body: JSON.stringify({
        deviceUuid,
        refreshToken,
      }),
    });

    return this.storeCredentials(response);
  }

  private async requestDeviceAuth(path: string, init: RequestInit): Promise<TvDeviceAuthResponse> {
    const headers = new Headers(init.headers);
    headers.set("content-type", "application/json");

    const response = await this.fetcher(new URL(path, this.options.apiBaseUrl), {
      ...init,
      headers,
    });

    if (!response.ok) {
      throw new Error(`Device authentication request failed with ${response.status}.`);
    }

    const parsed = (await response.json()) as {
      data: TvDeviceAuthResponse | { enrollment?: TvDeviceEnrollment };
    };

    if (isTvDeviceAuthResponse(parsed.data)) {
      return parsed.data;
    }

    if (parsed.data.enrollment) {
      throw new Error(
        `Device enrollment is ${parsed.data.enrollment.status.toLowerCase()}; administrator approval is required.`,
      );
    }

    throw new Error("Device authentication response did not include credentials.");
  }

  private async storeCredentials(
    response: TvDeviceAuthResponse,
  ): Promise<TvStoredDeviceCredentials> {
    const credentials: TvStoredDeviceCredentials = {
      ...response,
      accessTokenExpiresAt: new Date(
        this.now().getTime() + response.tokens.expiresIn * 1_000,
      ).toISOString(),
    };

    await this.options.adapter.writePrivateValue(
      deviceCredentialStorageKey,
      JSON.stringify(credentials),
    );
    await this.options.adapter.writePrivateValue(deviceUuidStorageKey, response.device.deviceUuid);

    return credentials;
  }

  private async getOrCreateDeviceUuid(): Promise<string> {
    const storedDeviceUuid = await this.options.adapter.readPrivateValue(deviceUuidStorageKey);

    if (storedDeviceUuid) {
      return storedDeviceUuid;
    }

    const deviceUuid = this.uuidFactory();
    await this.options.adapter.writePrivateValue(deviceUuidStorageKey, deviceUuid);

    return deviceUuid;
  }

  private hasUsableAccessToken(credentials: TvStoredDeviceCredentials): boolean {
    return Date.parse(credentials.accessTokenExpiresAt) > this.now().getTime() + this.refreshSkewMs;
  }

  private async removePrivateValue(key: string): Promise<void> {
    if (this.options.adapter.removePrivateValue) {
      await this.options.adapter.removePrivateValue(key);

      return;
    }

    await this.options.adapter.writePrivateValue(key, "");
  }
}

export class TvDeviceCommandRuntime {
  private commandClient: TvCommandClient | null = null;
  private readonly listeners = new Set<TvDeviceCommandRuntimeListener>();
  private startToken = 0;
  private state: TvDeviceCommandRuntimeState = {
    runtimeStatus: "idle",
    deviceId: null,
    credentialVersion: null,
    remoteConfigurationVersion: null,
    serverTime: null,
    commandWebSocketPath: null,
    commandClient: createInitialCommandClientState(),
    lastError: null,
  };

  constructor(private readonly options: TvDeviceCommandRuntimeOptions) {}

  getState(): TvDeviceCommandRuntimeState {
    return cloneDeviceCommandRuntimeState(this.state);
  }

  subscribe(listener: TvDeviceCommandRuntimeListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());

    return () => {
      this.listeners.delete(listener);
    };
  }

  async start(): Promise<void> {
    const currentStartToken = this.startToken + 1;
    this.startToken = currentStartToken;
    this.commandClient?.stop();
    this.commandClient = null;
    this.setState({
      runtimeStatus: "authenticating",
      commandClient: createInitialCommandClientState(),
      lastError: null,
    });

    try {
      const config = await this.options.credentialManager.getDeviceConfig();

      if (this.startToken !== currentStartToken) {
        return;
      }

      const commandClient = new TvCommandClient({
        ...this.options,
        accessToken: () => this.options.credentialManager.getAccessToken(),
        onStateChange: (commandState) => {
          this.setState({
            commandClient: commandState,
            runtimeStatus:
              this.state.runtimeStatus === "authenticating" ? "running" : this.state.runtimeStatus,
          });
        },
      });
      this.commandClient = commandClient;
      this.setState({
        runtimeStatus: "running",
        deviceId: config.device.id,
        credentialVersion: config.device.credentialVersion,
        remoteConfigurationVersion: config.device.remoteConfigurationVersion,
        serverTime: config.serverTime,
        commandWebSocketPath: config.commandWebSocketPath,
      });

      await commandClient.start();
    } catch (error) {
      if (this.startToken !== currentStartToken) {
        return;
      }

      this.commandClient?.stop();
      this.commandClient = null;
      this.setState({
        runtimeStatus: "error",
        commandClient: createInitialCommandClientState(),
        lastError: extractErrorMessage(error),
      });
    }
  }

  stop(): void {
    this.startToken += 1;
    this.commandClient?.stop();
    this.commandClient = null;
    this.setState({
      runtimeStatus: "stopped",
      commandClient: createInitialCommandClientState(),
    });
  }

  private setState(nextState: Partial<TvDeviceCommandRuntimeState>): void {
    this.state = {
      ...this.state,
      ...nextState,
      commandClient: nextState.commandClient
        ? { ...nextState.commandClient }
        : this.state.commandClient,
    };
    this.options.onStateChange?.(this.getState());
    const currentState = this.getState();

    for (const listener of this.listeners) {
      listener(currentState);
    }
  }
}

export class TvPlaybackAnalyticsClient {
  private readonly fetcher: TvCommandFetch;
  private readonly now: () => Date;

  constructor(private readonly options: TvPlaybackAnalyticsClientOptions) {
    this.fetcher = options.fetcher ?? fetch;
    this.now = options.now ?? (() => new Date());
  }

  async createSession(input: {
    videoId: string;
    broadcastEventId?: string;
    startedAt?: string;
    startupTimeMs?: number;
    positionMs?: number;
  }): Promise<TvPlaybackSession> {
    const response = await tvApiRequest<{ data: { session: TvPlaybackSession } }>(
      "/api/v1/device/playback/session",
      {
        apiBaseUrl: this.options.apiBaseUrl,
        accessToken: this.options.accessToken,
        fetcher: this.fetcher,
      },
      {
        method: "POST",
        body: JSON.stringify({
          startedAt: this.now().toISOString(),
          ...input,
        }),
      },
    );

    return response.data.session;
  }

  async recordEvents(events: TvPlaybackAnalyticsEvent[]): Promise<{ accepted: number }> {
    if (events.length === 0) {
      return { accepted: 0 };
    }

    const response = await tvApiRequest<{ data: { accepted: number } }>(
      "/api/v1/device/playback/events",
      {
        apiBaseUrl: this.options.apiBaseUrl,
        accessToken: this.options.accessToken,
        fetcher: this.fetcher,
      },
      {
        method: "POST",
        body: JSON.stringify({
          events: events.map((event) => ({
            occurredAt: this.now().toISOString(),
            ...event,
          })),
        }),
      },
    );

    return response.data;
  }

  async completeSession(input: {
    sessionId: string;
    endedAt?: string;
    positionMs?: number;
    completed?: boolean;
  }): Promise<TvPlaybackSession> {
    const response = await tvApiRequest<{ data: { session: TvPlaybackSession } }>(
      `/api/v1/device/playback/session/${input.sessionId}/complete`,
      {
        apiBaseUrl: this.options.apiBaseUrl,
        accessToken: this.options.accessToken,
        fetcher: this.fetcher,
      },
      {
        method: "POST",
        body: JSON.stringify({
          endedAt: this.now().toISOString(),
          positionMs: input.positionMs,
          completed: input.completed,
          ...(input.endedAt ? { endedAt: input.endedAt } : {}),
        }),
      },
    );

    return response.data.session;
  }
}

export function createTizenAvPlayAdapter(options: TizenAvPlayAdapterOptions): TvPlatformAdapter {
  function getAvPlay(): TizenAvPlayApi {
    if (!options.avplay) {
      throw new Error("Tizen AVPlay is not available in this runtime.");
    }

    return options.avplay;
  }

  return {
    platformName: "tizen",
    supportsPersistentCache: false,
    async playHls(manifestUrl, playOptions = {}) {
      const avplay = getAvPlay();
      safeCall(() => avplay.stop());
      safeCall(() => avplay.close());
      avplay.open(manifestUrl);

      const displayRect = options.displayRect ?? { x: 0, y: 0, width: 1920, height: 1080 };
      avplay.setDisplayRect?.(displayRect.x, displayRect.y, displayRect.width, displayRect.height);
      avplay.setListener?.({
        onstreamcompleted: () => {
          void playOptions.onEnded?.();
        },
      });

      await new Promise<void>((resolve, reject) => {
        avplay.prepareAsync(resolve, reject);
      });

      avplay.play();
    },
    async stopPlayback() {
      if (!options.avplay) {
        return;
      }

      safeCall(() => options.avplay?.stop());
      safeCall(() => options.avplay?.close());
    },
    async getPlaybackPositionMs() {
      return Math.max(0, Math.floor(options.avplay?.getCurrentTime?.() ?? 0));
    },
    async getDeviceStatus() {
      return {
        playbackBackend: options.avplay ? "tizen-avplay" : "unavailable",
        supportsAvPlay: Boolean(options.avplay),
      };
    },
    readPrivateValue: options.readPrivateValue,
    writePrivateValue: options.writePrivateValue,
    removePrivateValue: options.removePrivateValue,
  };
}

export function createHtmlVideoPlaybackAdapter(
  options: HtmlVideoPlaybackAdapterOptions,
): TvPlatformAdapter {
  let ownedVideoElement: HTMLVideoElement | null = null;
  let currentEndedListener: (() => void) | null = null;

  function getVideoElement(): HTMLVideoElement {
    if (options.videoElement) {
      return options.videoElement;
    }

    const documentRef = options.document ?? globalThis.document;

    if (!documentRef) {
      throw new Error("HTML video playback is not available in this runtime.");
    }

    if (!ownedVideoElement) {
      ownedVideoElement = documentRef.createElement("video");
      ownedVideoElement.setAttribute("playsinline", "true");
      ownedVideoElement.autoplay = false;
      ownedVideoElement.controls = false;
      ownedVideoElement.preload = "auto";
      ownedVideoElement.style.position = "fixed";
      ownedVideoElement.style.inset = "0";
      ownedVideoElement.style.width = "100vw";
      ownedVideoElement.style.height = "100vh";
      ownedVideoElement.style.objectFit = "contain";
      ownedVideoElement.style.background = "#000";
      ownedVideoElement.style.zIndex = "0";
      ownedVideoElement.style.display = "none";
      documentRef.body.append(ownedVideoElement);
    }

    return ownedVideoElement;
  }

  return {
    platformName: options.platformName,
    supportsPersistentCache: false,
    async playHls(manifestUrl, playOptions = {}) {
      const video = getVideoElement();
      if (currentEndedListener) {
        video.removeEventListener("ended", currentEndedListener);
        currentEndedListener = null;
      }
      video.pause();
      video.src = manifestUrl;
      video.load();
      video.style.display = "";

      currentEndedListener = () => {
        video.style.display = "none";
        void playOptions.onEnded?.();
      };
      video.addEventListener("ended", currentEndedListener);

      void video.play();
    },
    async stopPlayback() {
      const video = getVideoElement();
      if (currentEndedListener) {
        video.removeEventListener("ended", currentEndedListener);
        currentEndedListener = null;
      }
      video.pause();
      video.removeAttribute("src");
      video.load();
      video.style.display = "none";
    },
    async getPlaybackPositionMs() {
      return Math.max(0, Math.floor(getVideoElement().currentTime * 1_000));
    },
    async getDeviceStatus() {
      const video = getVideoElement();

      return {
        playbackBackend: "html-video",
        nativeHls: video.canPlayType("application/vnd.apple.mpegurl") || "unknown",
      };
    },
    readPrivateValue: options.readPrivateValue,
    writePrivateValue: options.writePrivateValue,
    removePrivateValue: options.removePrivateValue,
  };
}

const lastSeenBroadcastStorageKey = "mediagrid.tv.lastSeenBroadcastEventId.v1";

export function createTvCommandHandlers(
  options: TvCommandHandlerFactoryOptions,
): TvCommandHandlerFactory {
  const fetcher = options.fetcher ?? fetch;
  let activeBroadcastSession: ActiveBroadcastSession | null = null;
  const broadcastOptions: BroadcastPlaybackCommandOptions = {
    ...options,
    fetcher,
    onPlaybackSessionChanged(session) {
      activeBroadcastSession = session;
    },
  };

  const handlers: TvCommandHandlers = {
    REQUEST_STATUS: async () => ({
      status: "SUCCEEDED",
      result: {
        platformName: options.adapter.platformName,
        supportsPersistentCache: options.adapter.supportsPersistentCache,
        ...(options.adapter.getDeviceStatus ? await options.adapter.getDeviceStatus() : {}),
      },
    }),
    RELOAD_CONFIGURATION: async () => {
      await options.adapter.reloadConfiguration?.();

      return {
        status: "SUCCEEDED",
        result: {
          reloaded: Boolean(options.adapter.reloadConfiguration),
        },
      };
    },
    CLEAR_CACHE: async () => {
      if (!options.adapter.clearPrivateCache) {
        return {
          status: "FAILED",
          error: {
            code: "CACHE_CLEAR_UNSUPPORTED",
          },
        };
      }

      await options.adapter.clearPrivateCache();

      return {
        status: "SUCCEEDED",
        result: {
          cleared: true,
        },
      };
    },
    PLAY_VIDEO: async (command) => {
      return playVideoCommand(command.payload, broadcastOptions, { countdown: true });
    },
    STOP: async () => {
      const completedSessionAnalytics = activeBroadcastSession
        ? await completeActiveBroadcastSession({
            activeBroadcastSession,
            adapter: options.adapter,
            playbackAnalytics: options.playbackAnalytics,
            reason: "STOP_COMMAND",
          })
        : null;

      await options.adapter.stopPlayback?.();
      activeBroadcastSession = null;

      return {
        status: "SUCCEEDED",
        result: {
          stopped: Boolean(options.adapter.stopPlayback),
          ...playbackAnalyticsMetadata({
            sessionId: completedSessionAnalytics?.completedSessionId,
            error: completedSessionAnalytics?.error,
          }),
        },
      };
    },
  };

  return {
    handlers,
    checkForMissedBroadcast: () => checkForMissedBroadcast(broadcastOptions),
  };
}

export class TvCommandClient {
  private readonly fetcher: TvCommandFetch;
  private readonly socketFactory: (url: string) => TvCommandSocket;
  private readonly completedCommandIds: string[] = [];
  private readonly completedCommandSet = new Set<string>();
  private socket: TvCommandSocket | null = null;
  private reconnectTimeoutId: TvReconnectTimeout | null = null;
  private reconnectAttempt = 0;
  private stopped = true;
  private state: TvCommandClientState = {
    connectionStatus: "idle",
    authenticatedDeviceId: null,
    pendingCommandCount: 0,
    completedCommandCount: 0,
    lastError: null,
    nextReconnectDelayMs: null,
  };

  constructor(private readonly options: TvCommandClientOptions) {
    this.fetcher = options.fetcher ?? fetch;
    this.socketFactory =
      options.socketFactory ??
      ((url) => {
        if (typeof WebSocket === "undefined") {
          throw new Error("WebSocket is not available in this environment.");
        }

        return new WebSocket(url);
      });
  }

  getState(): TvCommandClientState {
    return { ...this.state };
  }

  async start(): Promise<void> {
    this.stopped = false;
    this.connectWebSocket();
    await this.reconcilePendingCommands();
    await this.options.checkForMissedBroadcast?.();
  }

  stop(): void {
    this.stopped = true;
    this.clearReconnect();
    this.socket?.close(1000, "TV command client stopped.");
    this.socket = null;
    this.setState({
      connectionStatus: "idle",
      authenticatedDeviceId: null,
      nextReconnectDelayMs: null,
    });
  }

  async reconcilePendingCommands(): Promise<void> {
    const response = await this.requestJson<{ data: { commands: PublicTvCommand[] } }>(
      "/api/v1/device/commands/pending",
    );
    this.setState({ pendingCommandCount: response.data.commands.length });

    for (const command of response.data.commands) {
      await this.executeCommand(command);
    }

    this.setState({ pendingCommandCount: 0 });
  }

  async handleServerMessage(message: unknown): Promise<void> {
    const parsed = parseDeviceCommandServerMessage(message);

    if (!parsed) {
      this.setState({ lastError: "Invalid command WebSocket message." });

      return;
    }

    if (parsed.type === "AUTHENTICATED") {
      this.reconnectAttempt = 0;
      this.setState({
        connectionStatus: "authenticated",
        authenticatedDeviceId: parsed.deviceId,
        nextReconnectDelayMs: null,
      });
      await this.reconcilePendingCommands();
      await this.options.checkForMissedBroadcast?.();

      return;
    }

    if (parsed.type === "DEVICE_COMMAND") {
      await this.executeCommand(parsed.command);
    }
  }

  async executeCommand(command: PublicTvCommand): Promise<TvCommandExecutionResult> {
    if (this.completedCommandSet.has(command.id)) {
      return {
        status: "SUCCEEDED",
        result: {
          duplicate: true,
        },
      };
    }

    await this.acknowledge(command.id);

    const execution = await this.runHandler(command);
    await this.storeResult(command.id, execution);
    this.rememberCompletedCommand(command.id);

    return execution;
  }

  private connectWebSocket(): void {
    this.clearReconnect();
    this.setState({
      connectionStatus: "connecting",
      lastError: null,
      nextReconnectDelayMs: null,
    });

    const socket = this.socketFactory(createDeviceWebSocketUrl(this.options.apiBaseUrl));
    this.socket = socket;

    socket.addEventListener("open", () => {
      void this.authenticateSocket(socket);
    });
    socket.addEventListener("message", (event) => {
      void this.handleServerMessage(event.data);
    });
    socket.addEventListener("close", () => {
      this.socket = null;

      if (this.stopped) {
        return;
      }

      this.setState({ connectionStatus: "disconnected", authenticatedDeviceId: null });
      this.scheduleReconnect();
    });
    socket.addEventListener("error", () => {
      this.setState({ lastError: "Command WebSocket error." });
    });
  }

  private scheduleReconnect(): void {
    if (this.options.reconnect === false) {
      return;
    }

    const delayMs = calculateReconnectDelayMs(this.reconnectAttempt, {
      baseDelayMs: this.options.reconnectBaseDelayMs,
      maxDelayMs: this.options.reconnectMaxDelayMs,
      jitterRatio: this.options.reconnectJitterRatio,
      random: this.options.random,
    });
    this.reconnectAttempt += 1;
    this.setState({ nextReconnectDelayMs: delayMs });
    this.reconnectTimeoutId = (this.options.setTimeoutFn ?? setTimeout)(() => {
      this.reconnectTimeoutId = null;
      this.connectWebSocket();
    }, delayMs);
  }

  private clearReconnect(): void {
    if (this.reconnectTimeoutId === null) {
      return;
    }

    (this.options.clearTimeoutFn ?? clearTimeout)(this.reconnectTimeoutId);
    this.reconnectTimeoutId = null;
  }

  private async acknowledge(commandId: string): Promise<void> {
    await this.requestJson(`/api/v1/device/commands/${commandId}/ack`, {
      method: "POST",
    });
  }

  private async storeResult(commandId: string, execution: TvCommandExecutionResult): Promise<void> {
    await this.requestJson(`/api/v1/device/commands/${commandId}/result`, {
      method: "POST",
      body: JSON.stringify(execution),
    });
  }

  private async runHandler(command: PublicTvCommand): Promise<TvCommandExecutionResult> {
    const handler = this.options.handlers[command.commandType] ?? this.options.handlers.fallback;

    if (!handler) {
      return {
        status: "FAILED",
        error: {
          code: "UNSUPPORTED_COMMAND",
          commandType: command.commandType,
        },
      };
    }

    try {
      return await handler(command);
    } catch (error) {
      return {
        status: "FAILED",
        error: serializeCommandError(error),
      };
    }
  }

  private async requestJson<TResponse = unknown>(
    path: string,
    init: RequestInit = {},
  ): Promise<TResponse> {
    const headers = new Headers(init.headers);
    headers.set("authorization", `Bearer ${await this.getAccessToken()}`);

    if (init.body && !headers.has("content-type")) {
      headers.set("content-type", "application/json");
    }

    const response = await this.fetcher(new URL(path, this.options.apiBaseUrl), {
      ...init,
      headers,
    });

    if (!response.ok) {
      throw new Error(`Command API request failed with ${response.status}.`);
    }

    return (await response.json()) as TResponse;
  }

  private async authenticateSocket(socket: TvCommandSocket): Promise<void> {
    try {
      socket.send(
        JSON.stringify({
          type: "AUTHENTICATE",
          accessToken: await this.getAccessToken(),
        }),
      );
    } catch (error) {
      this.setState({ lastError: String(serializeCommandError(error).message) });
      socket.close(1008, "Device authentication failed.");
    }
  }

  private async getAccessToken(): Promise<string> {
    return resolveAccessToken(this.options.accessToken);
  }

  private rememberCompletedCommand(commandId: string): void {
    if (this.completedCommandSet.has(commandId)) {
      return;
    }

    const limit = this.options.completedCommandLimit ?? 500;
    this.completedCommandIds.push(commandId);
    this.completedCommandSet.add(commandId);

    while (this.completedCommandIds.length > limit) {
      const removedCommandId = this.completedCommandIds.shift();

      if (removedCommandId) {
        this.completedCommandSet.delete(removedCommandId);
      }
    }

    this.setState({ completedCommandCount: this.completedCommandIds.length });
  }

  private setState(nextState: Partial<TvCommandClientState>): void {
    this.state = {
      ...this.state,
      ...nextState,
    };
    this.options.onStateChange?.(this.getState());
  }
}

export function createDeviceWebSocketUrl(apiBaseUrl: string): string {
  const url = new URL("/api/v1/device/ws", apiBaseUrl);

  if (url.protocol === "https:") {
    url.protocol = "wss:";
  } else {
    url.protocol = "ws:";
  }

  return url.toString();
}

export function calculateReconnectDelayMs(
  attempt: number,
  options: {
    baseDelayMs?: number;
    maxDelayMs?: number;
    jitterRatio?: number;
    random?: () => number;
  } = {},
): number {
  const baseDelayMs = options.baseDelayMs ?? 1_000;
  const maxDelayMs = options.maxDelayMs ?? 30_000;
  const jitterRatio = options.jitterRatio ?? 0.2;
  const random = options.random ?? Math.random;
  const exponentialDelayMs = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
  const jitterMs = exponentialDelayMs * jitterRatio * random();

  return Math.round(Math.min(maxDelayMs, exponentialDelayMs + jitterMs));
}

async function playVideoCommand(
  payload: unknown,
  options: BroadcastPlaybackCommandOptions,
  config: { countdown: boolean },
): Promise<TvCommandExecutionResult> {
  if (!isPlayVideoCommandPayload(payload)) {
    return {
      status: "FAILED",
      error: {
        code: "INVALID_PLAY_VIDEO_PAYLOAD",
      },
    };
  }

  const alreadySeen = await hasSeenBroadcast(payload.broadcastEventId, options.adapter);

  if (alreadySeen) {
    return {
      status: "SUCCEEDED",
      result: {
        duplicate: true,
        broadcastEventId: payload.broadcastEventId,
      },
    };
  }

  await options.adapter.writePrivateValue(lastSeenBroadcastStorageKey, payload.broadcastEventId);

  if (config.countdown && payload.countdownSeconds > 0) {
    await runCountdown(payload.countdownSeconds, options);
  } else {
    options.onCountdownTick?.(0);
  }

  return startBroadcastPlayback({
    broadcastEventId: payload.broadcastEventId,
    videoId: payload.videoId,
    options,
  });
}

async function checkForMissedBroadcast(options: BroadcastPlaybackCommandOptions): Promise<void> {
  const response = await tvApiRequest<{
    data: { broadcast: { id: string; videoId: string; triggeredAt: string } | null };
  }>("/api/v1/device/broadcasts/latest", options);
  const broadcast = response.data.broadcast;

  if (!broadcast) {
    return;
  }

  const alreadySeen = await hasSeenBroadcast(broadcast.id, options.adapter);

  if (alreadySeen) {
    return;
  }

  await options.adapter.writePrivateValue(lastSeenBroadcastStorageKey, broadcast.id);

  // Catch-up: play immediately, no countdown — the broadcast already happened elsewhere.
  await startBroadcastPlayback({
    broadcastEventId: broadcast.id,
    videoId: broadcast.videoId,
    options,
  });
}

async function hasSeenBroadcast(
  broadcastEventId: string,
  adapter: TvPlatformAdapter,
): Promise<boolean> {
  const lastSeenId = await adapter.readPrivateValue(lastSeenBroadcastStorageKey);

  return lastSeenId === broadcastEventId;
}

async function runCountdown(
  seconds: number,
  options: TvCommandHandlerFactoryOptions,
): Promise<void> {
  for (let remaining = seconds; remaining > 0; remaining -= 1) {
    options.onCountdownTick?.(remaining);
    await sleep(1_000, options);
  }

  options.onCountdownTick?.(0);
}

function sleep(
  delayMs: number,
  options: Pick<TvCommandHandlerFactoryOptions, "setTimeoutFn" | "clearTimeoutFn">,
): Promise<void> {
  return new Promise((resolve) => {
    (options.setTimeoutFn ?? setTimeout)(resolve, delayMs);
  });
}

async function startBroadcastPlayback(input: {
  broadcastEventId: string;
  videoId: string;
  options: BroadcastPlaybackCommandOptions;
}): Promise<TvCommandExecutionResult> {
  const playback = await requestPlaybackAuthorization(input.videoId, input.options);
  const analyticsResult = await startPlaybackAnalyticsSession({
    broadcastEventId: input.broadcastEventId,
    videoId: input.videoId,
    options: input.options,
  });
  const playbackSessionId = analyticsResult.sessionId;

  await input.options.adapter.playHls(playback.playback.manifestUrl, {
    onEnded: async () => {
      if (playbackSessionId) {
        await completeActiveBroadcastSession({
          activeBroadcastSession: {
            broadcastEventId: input.broadcastEventId,
            videoId: input.videoId,
            sessionId: playbackSessionId,
          },
          adapter: input.options.adapter,
          playbackAnalytics: input.options.playbackAnalytics,
          reason: "PLAYBACK_ENDED",
          completed: true,
        });
      }

      input.options.onPlaybackSessionChanged?.(null);
      await input.options.onBroadcastEnded?.();
    },
  });

  if (playbackSessionId) {
    input.options.onPlaybackSessionChanged?.({
      broadcastEventId: input.broadcastEventId,
      videoId: input.videoId,
      sessionId: playbackSessionId,
    });
  }

  await input.options.onBroadcastStarted?.({
    broadcastEventId: input.broadcastEventId,
    playback: playback.playback,
    playbackSessionId,
  });

  return {
    status: "SUCCEEDED",
    result: {
      broadcastEventId: input.broadcastEventId,
      videoId: input.videoId,
      manifestUrl: playback.playback.manifestUrl,
      ...playbackAnalyticsMetadata(analyticsResult),
    },
  };
}

async function startPlaybackAnalyticsSession(input: {
  broadcastEventId: string;
  videoId: string;
  options: TvCommandHandlerFactoryOptions & {
    fetcher: TvCommandFetch;
  };
}): Promise<{ sessionId?: string; error?: Record<string, unknown> }> {
  if (!input.options.playbackAnalytics) {
    return {};
  }

  try {
    const session = await input.options.playbackAnalytics.createSession({
      videoId: input.videoId,
      broadcastEventId: input.broadcastEventId,
    });
    await input.options.playbackAnalytics.recordEvents([
      {
        sessionId: session.id,
        videoId: input.videoId,
        type: "PLAY_STARTED",
        details: {
          broadcastEventId: input.broadcastEventId,
        },
      },
    ]);

    return { sessionId: session.id };
  } catch (error) {
    return { error: serializeCommandError(error) };
  }
}

async function completeActiveBroadcastSession(input: {
  activeBroadcastSession: ActiveBroadcastSession;
  adapter: TvPlatformAdapter;
  playbackAnalytics?: TvPlaybackAnalyticsClient;
  reason: string;
  completed?: boolean;
}): Promise<{ completedSessionId?: string; error?: Record<string, unknown> } | null> {
  if (!input.playbackAnalytics) {
    return null;
  }

  try {
    const positionMs = await input.adapter.getPlaybackPositionMs?.();
    await input.playbackAnalytics.recordEvents([
      {
        sessionId: input.activeBroadcastSession.sessionId,
        videoId: input.activeBroadcastSession.videoId,
        type: input.completed ? "PLAYBACK_COMPLETED" : "PLAY_STOP_REQUESTED",
        positionMs,
        details: {
          broadcastEventId: input.activeBroadcastSession.broadcastEventId,
          reason: input.reason,
        },
      },
    ]);
    const completedSession = await input.playbackAnalytics.completeSession({
      sessionId: input.activeBroadcastSession.sessionId,
      positionMs,
      completed: input.completed ?? false,
    });

    return { completedSessionId: completedSession.id };
  } catch (error) {
    return { error: serializeCommandError(error) };
  }
}

function playbackAnalyticsMetadata(input: {
  sessionId?: string;
  error?: Record<string, unknown>;
}): Record<string, unknown> {
  return {
    ...(input.sessionId ? { playbackSessionId: input.sessionId } : {}),
    ...(input.error ? { analyticsError: input.error } : {}),
  };
}


async function requestPlaybackAuthorization(
  videoId: string,
  options: TvCommandHandlerFactoryOptions & {
    fetcher: TvCommandFetch;
  },
): Promise<PlaybackAuthorization> {
  const response = await tvApiRequest<{ data: PlaybackAuthorization }>(
    `/api/v1/device/videos/${videoId}/playback-token`,
    options,
    {
      method: "POST",
    },
  );

  return response.data;
}

async function tvApiRequest<TResponse = unknown>(
  path: string,
  options: Pick<TvCommandHandlerFactoryOptions, "apiBaseUrl" | "accessToken"> & {
    fetcher: TvCommandFetch;
  },
  init: RequestInit = {},
): Promise<TResponse> {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${await resolveAccessToken(options.accessToken)}`);

  if (init.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }

  const response = await options.fetcher(new URL(path, options.apiBaseUrl), {
    ...init,
    headers,
  });

  if (!response.ok) {
    throw new Error(`TV API request failed with ${response.status}.`);
  }

  return (await response.json()) as TResponse;
}

async function resolveAccessToken(accessToken: TvAccessTokenProvider): Promise<string> {
  if (typeof accessToken === "function") {
    return accessToken();
  }

  return accessToken;
}


function parseDeviceCommandServerMessage(message: unknown): DeviceCommandServerMessage | null {
  try {
    const parsed = (
      typeof message === "string" || message instanceof ArrayBuffer
        ? JSON.parse(messageToString(message))
        : message
    ) as Partial<DeviceCommandServerMessage>;

    if (
      parsed.type === "AUTHENTICATED" &&
      parsed.version === 1 &&
      typeof parsed.deviceId === "string"
    ) {
      return {
        type: "AUTHENTICATED",
        version: 1,
        deviceId: parsed.deviceId,
      };
    }

    if (parsed.type === "PONG" && parsed.version === 1 && typeof parsed.timestamp === "string") {
      return {
        type: "PONG",
        version: 1,
        timestamp: parsed.timestamp,
      };
    }

    if (
      parsed.type === "DEVICE_COMMAND" &&
      parsed.version === 1 &&
      isPublicTvCommand(parsed.command)
    ) {
      return {
        type: "DEVICE_COMMAND",
        version: 1,
        command: parsed.command,
      };
    }

    return null;
  } catch {
    return null;
  }
}

function isPublicTvCommand(value: unknown): value is PublicTvCommand {
  if (!value || typeof value !== "object") {
    return false;
  }

  const command = value as Partial<PublicTvCommand>;

  return (
    typeof command.id === "string" &&
    typeof command.commandType === "string" &&
    typeof command.idempotencyKey === "string" &&
    typeof command.priority === "number" &&
    typeof command.expiresAt === "string" &&
    typeof command.status === "string" &&
    typeof command.createdAt === "string"
  );
}

function createInitialCommandClientState(): TvCommandClientState {
  return {
    connectionStatus: "idle",
    authenticatedDeviceId: null,
    pendingCommandCount: 0,
    completedCommandCount: 0,
    lastError: null,
    nextReconnectDelayMs: null,
  };
}

function cloneDeviceCommandRuntimeState(
  state: TvDeviceCommandRuntimeState,
): TvDeviceCommandRuntimeState {
  return {
    ...state,
    commandClient: {
      ...state.commandClient,
    },
  };
}

function extractErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return "TV command runtime failed.";
}

function safeCall(callback: () => void): void {
  try {
    callback();
  } catch {
    // Platform media APIs often throw when already stopped or not opened.
  }
}

function isStoredDeviceCredentials(value: unknown): value is TvStoredDeviceCredentials {
  if (!value || typeof value !== "object") {
    return false;
  }

  const credentials = value as Partial<TvStoredDeviceCredentials>;
  const device = credentials.device as Partial<TvRegisteredDevice> | undefined;
  const tokens = credentials.tokens as Partial<TvDeviceTokens> | undefined;

  return (
    Boolean(device) &&
    typeof device?.id === "string" &&
    typeof device.deviceUuid === "string" &&
    typeof device.platform === "string" &&
    typeof device.status === "string" &&
    typeof device.credentialVersion === "number" &&
    typeof device.remoteConfigurationVersion === "number" &&
    Boolean(tokens) &&
    typeof tokens?.accessToken === "string" &&
    typeof tokens.refreshToken === "string" &&
    typeof tokens.expiresIn === "number" &&
    typeof credentials.accessTokenExpiresAt === "string"
  );
}

function isTvDeviceAuthResponse(value: unknown): value is TvDeviceAuthResponse {
  if (!value || typeof value !== "object") {
    return false;
  }

  const response = value as Partial<TvDeviceAuthResponse>;
  const device = response.device as Partial<TvRegisteredDevice> | undefined;
  const tokens = response.tokens as Partial<TvDeviceTokens> | undefined;

  return (
    Boolean(device) &&
    typeof device?.id === "string" &&
    typeof device.deviceUuid === "string" &&
    Boolean(tokens) &&
    typeof tokens?.accessToken === "string" &&
    typeof tokens.refreshToken === "string" &&
    typeof tokens.expiresIn === "number"
  );
}

function isPlayVideoCommandPayload(value: unknown): value is PlayVideoCommandPayload {
  if (!value || typeof value !== "object") {
    return false;
  }

  const payload = value as Partial<PlayVideoCommandPayload>;

  return (
    typeof payload.broadcastEventId === "string" &&
    typeof payload.videoId === "string" &&
    typeof payload.countdownSeconds === "number" &&
    typeof payload.serverTime === "string"
  );
}

function messageToString(message: unknown): string {
  if (typeof message === "string") {
    return message;
  }

  if (message instanceof ArrayBuffer) {
    return new TextDecoder().decode(message);
  }

  return "";
}

function serializeCommandError(error: unknown): Record<string, unknown> {
  if (error instanceof Error) {
    return {
      message: error.message,
      name: error.name,
    };
  }

  return {
    message: "Command handler failed.",
  };
}

function defaultUuidFactory(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }

  return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (character) =>
    (
      Number(character) ^
      (Math.floor(Math.random() * 256) & (15 >> (Number(character) / 4)))
    ).toString(16),
  );
}

export type TvUiLanguage = "en" | "ru" | "uz";

export type TvStatusScreenStrings = {
  deviceReadinessTitle: string;
  labelPlatformAdapter: string;
  labelMediaBackend: string;
  labelPlaybackPlan: string;
  labelStartDelay: string;
  labelDriftAction: string;
  labelCommandSync: string;
  labelCredentials: string;
  labelRuntime: string;
  labelWebSocketPath: string;
  labelCommandHandlers: string;
  credentialRegisteredTemplate: string;
  credentialBootstrapRequired: string;
  webosNotice: string;
  tizenNotice: string;
};

export const tvStatusScreenStrings: Record<TvUiLanguage, TvStatusScreenStrings> = {
  en: {
    deviceReadinessTitle: "Device readiness",
    labelPlatformAdapter: "Platform adapter",
    labelMediaBackend: "Media backend",
    labelPlaybackPlan: "Playback plan",
    labelStartDelay: "Start delay",
    labelDriftAction: "Drift action",
    labelCommandSync: "Command sync",
    labelCredentials: "Credentials",
    labelRuntime: "Runtime",
    labelWebSocketPath: "WebSocket path",
    labelCommandHandlers: "Command handlers",
    credentialRegisteredTemplate: "registered v{version}",
    credentialBootstrapRequired: "bootstrap required",
    webosNotice:
      "LG playback uses the platform HTML media pipeline. Physical LG TV validation is pending.",
    tizenNotice:
      "Samsung TV playback uses AVPlay when available. Physical Samsung TV validation is pending.",
  },
  ru: {
    deviceReadinessTitle: "Готовность устройства",
    labelPlatformAdapter: "Платформенный адаптер",
    labelMediaBackend: "Медиа-бэкенд",
    labelPlaybackPlan: "План воспроизведения",
    labelStartDelay: "Задержка старта",
    labelDriftAction: "Коррекция дрейфа",
    labelCommandSync: "Синхронизация команд",
    labelCredentials: "Учётные данные",
    labelRuntime: "Среда выполнения",
    labelWebSocketPath: "Путь WebSocket",
    labelCommandHandlers: "Обработчики команд",
    credentialRegisteredTemplate: "зарегистрировано, v{version}",
    credentialBootstrapRequired: "требуется bootstrap-секрет",
    webosNotice:
      "Воспроизведение на LG использует HTML-медиаконвейер платформы. Проверка на физическом LG TV ещё впереди.",
    tizenNotice:
      "Воспроизведение на Samsung TV использует AVPlay, если он доступен. Проверка на физическом Samsung TV ещё впереди.",
  },
  uz: {
    deviceReadinessTitle: "Qurilma tayyorligi",
    labelPlatformAdapter: "Platforma adapteri",
    labelMediaBackend: "Media backend",
    labelPlaybackPlan: "Ijro rejasi",
    labelStartDelay: "Boshlash kechikishi",
    labelDriftAction: "Driftni tuzatish",
    labelCommandSync: "Buyruqlar sinxronizatsiyasi",
    labelCredentials: "Hisob maʼlumotlari",
    labelRuntime: "Ish muhiti",
    labelWebSocketPath: "WebSocket yoʻli",
    labelCommandHandlers: "Buyruq ishlovchilari",
    credentialRegisteredTemplate: "roʻyxatdan oʻtgan, v{version}",
    credentialBootstrapRequired: "bootstrap-sir talab qilinadi",
    webosNotice:
      "LG’da ijro platformaning HTML media quvuridan foydalanadi. Jismoniy LG TV’da tekshirish hali oldinda.",
    tizenNotice:
      "Samsung TV’da ijro mavjud boʻlsa AVPlay’dan foydalanadi. Jismoniy Samsung TV’da tekshirish hali oldinda.",
  },
};

export function detectTvUiLanguage(candidates: readonly string[]): TvUiLanguage {
  for (const candidate of candidates) {
    const code = candidate.toLowerCase();

    if (code.startsWith("uz")) {
      return "uz";
    }

    if (code.startsWith("ru")) {
      return "ru";
    }

    if (code.startsWith("en")) {
      return "en";
    }
  }

  return "en";
}

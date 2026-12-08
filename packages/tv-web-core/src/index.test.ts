import { describe, expect, it } from "vitest";
import {
  detectTvUiLanguage,
  calculateReconnectDelayMs,
  createDeviceWebSocketUrl,
  createHtmlVideoPlaybackAdapter,
  createTizenAvPlayAdapter,
  createTvCommandHandlers,
  TvCommandClient,
  TvDeviceCommandRuntime,
  TvDeviceCredentialManager,
  TvPlaybackAnalyticsClient,
} from "./index";
import type {
  PublicTvCommand,
  TvCommandFetch,
  TvCommandSocket,
  TvPlatformAdapter,
  TvPlayHlsOptions,
} from "./index";
import type { PlayVideoCommandPayload } from "@mediagrid/command-contracts";

describe("TV playback adapters", () => {
  it("uses Samsung AVPlay for HLS playback", async () => {
    const avplay = new FakeTizenAvPlay();
    const adapter = createTizenAvPlayAdapter({
      ...privateStorageAdapter(),
      avplay,
    });

    await adapter.playHls("https://api.example.test/master.m3u8");

    expect(avplay.calls).toEqual([
      "stop",
      "close",
      "open:https://api.example.test/master.m3u8",
      "setDisplayRect:0,0,1920,1080",
      "setListener",
      "prepareAsync",
      "play",
    ]);

    await adapter.stopPlayback?.();

    expect(avplay.calls.slice(-2)).toEqual(["stop", "close"]);
  });

  it("forwards Samsung AVPlay stream completion to playback options", async () => {
    const avplay = new FakeTizenAvPlay();
    const ended: string[] = [];
    const adapter = createTizenAvPlayAdapter({
      ...privateStorageAdapter(),
      avplay,
    });

    await adapter.playHls("https://api.example.test/master.m3u8", {
      onEnded: () => {
        ended.push("ended");
      },
    });
    avplay.completeStream();

    expect(ended).toEqual(["ended"]);
  });

  it("fails clearly when Tizen AVPlay is unavailable", async () => {
    const adapter = createTizenAvPlayAdapter({
      ...privateStorageAdapter(),
      avplay: null,
    });

    await expect(adapter.playHls("https://api.example.test/master.m3u8")).rejects.toThrow(
      "Tizen AVPlay is not available in this runtime.",
    );
    await expect(adapter.getDeviceStatus?.()).resolves.toMatchObject({
      playbackBackend: "unavailable",
      supportsAvPlay: false,
    });
  });

  it("uses an HTML video element for webOS HLS playback and cleanup", async () => {
    const video = new FakeHtmlVideoElement();
    const adapter = createHtmlVideoPlaybackAdapter({
      ...privateStorageAdapter(),
      platformName: "webos",
      videoElement: video as unknown as HTMLVideoElement,
    });

    await adapter.playHls("https://api.example.test/master.m3u8");

    expect(video.src).toBe("https://api.example.test/master.m3u8");
    expect(video.calls).toEqual(["pause", "load", "addEventListener:ended", "play"]);

    await adapter.stopPlayback?.();

    expect(video.calls.slice(-3)).toEqual(["pause", "removeAttribute:src", "load"]);
    await expect(adapter.getDeviceStatus?.()).resolves.toMatchObject({
      playbackBackend: "html-video",
      nativeHls: "probably",
    });
  });

  it("forwards HTML video ended events to playback options", async () => {
    const video = new FakeHtmlVideoElement();
    const ended: string[] = [];
    const adapter = createHtmlVideoPlaybackAdapter({
      ...privateStorageAdapter(),
      platformName: "webos",
      videoElement: video as unknown as HTMLVideoElement,
    });

    await adapter.playHls("https://api.example.test/master.m3u8", {
      onEnded: () => {
        ended.push("ended");
      },
    });
    video.dispatch("ended");

    expect(ended).toEqual(["ended"]);

    await adapter.stopPlayback?.();
    video.dispatch("ended");

    expect(ended).toEqual(["ended"]);
  });
});

describe("TV web command client", () => {
  it("authenticates the WebSocket and reconciles missed REST commands", async () => {
    const command = tvCommand({ id: "command-1", commandType: "REQUEST_STATUS" });
    const fetcher = new FakeCommandFetch([command]);
    const socket = new FakeCommandSocket();
    const handledCommands: PublicTvCommand[] = [];
    const client = new TvCommandClient({
      apiBaseUrl: "https://api.example.test",
      accessToken: "device-access-token",
      fetcher: fetcher.fetch,
      socketFactory: () => socket,
      reconnect: false,
      handlers: {
        REQUEST_STATUS(commandToHandle) {
          handledCommands.push(commandToHandle);

          return {
            status: "SUCCEEDED",
            result: {
              ready: true,
            },
          };
        },
      },
    });

    await client.start();
    socket.open();
    await client.handleServerMessage({
      type: "AUTHENTICATED",
      version: 1,
      deviceId: "device-1",
    });

    expect(socket.sentMessages).toEqual([
      JSON.stringify({
        type: "AUTHENTICATE",
        accessToken: "device-access-token",
      }),
    ]);
    expect(handledCommands).toEqual([command]);
    expect(fetcher.requests.map((request) => `${request.method} ${request.path}`)).toEqual([
      "GET /api/v1/device/commands/pending",
      "POST /api/v1/device/commands/command-1/ack",
      "POST /api/v1/device/commands/command-1/result",
      "GET /api/v1/device/commands/pending",
    ]);
    expect(JSON.parse(fetcher.requests[2]?.body ?? "{}")).toEqual({
      status: "SUCCEEDED",
      result: {
        ready: true,
      },
    });
    expect(client.getState()).toMatchObject({
      connectionStatus: "authenticated",
      authenticatedDeviceId: "device-1",
      completedCommandCount: 1,
      pendingCommandCount: 0,
    });
  });

  it("acks WebSocket commands and stores failed results for unsupported command types", async () => {
    const fetcher = new FakeCommandFetch([]);
    const socket = new FakeCommandSocket();
    const client = new TvCommandClient({
      apiBaseUrl: "http://localhost:3000",
      accessToken: "device-access-token",
      fetcher: fetcher.fetch,
      socketFactory: () => socket,
      reconnect: false,
      handlers: {},
    });

    await client.start();
    await client.handleServerMessage({
      type: "DEVICE_COMMAND",
      version: 1,
      command: tvCommand({ id: "command-2", commandType: "RELOAD_CONFIGURATION" }),
    });

    expect(fetcher.requests.map((request) => `${request.method} ${request.path}`)).toEqual([
      "GET /api/v1/device/commands/pending",
      "POST /api/v1/device/commands/command-2/ack",
      "POST /api/v1/device/commands/command-2/result",
    ]);
    expect(JSON.parse(fetcher.requests.at(-1)?.body ?? "{}")).toEqual({
      status: "FAILED",
      error: {
        code: "UNSUPPORTED_COMMAND",
        commandType: "RELOAD_CONFIGURATION",
      },
    });
  });

  it("ignores duplicate completed commands without reposting acknowledgements", async () => {
    const command = tvCommand({ id: "command-3", commandType: "PING_COMMAND" });
    const fetcher = new FakeCommandFetch([]);
    const client = new TvCommandClient({
      apiBaseUrl: "https://api.example.test",
      accessToken: "device-access-token",
      fetcher: fetcher.fetch,
      socketFactory: () => new FakeCommandSocket(),
      reconnect: false,
      handlers: {
        PING_COMMAND: () => ({ status: "SUCCEEDED" }),
      },
    });

    await client.executeCommand(command);
    await client.executeCommand(command);

    expect(fetcher.requests.map((request) => `${request.method} ${request.path}`)).toEqual([
      "POST /api/v1/device/commands/command-3/ack",
      "POST /api/v1/device/commands/command-3/result",
    ]);
  });

  it("builds device WebSocket URLs and exponential reconnect delays", () => {
    expect(createDeviceWebSocketUrl("https://api.example.test")).toBe(
      "wss://api.example.test/api/v1/device/ws",
    );
    expect(createDeviceWebSocketUrl("http://localhost:3000")).toBe(
      "ws://localhost:3000/api/v1/device/ws",
    );
    expect(
      calculateReconnectDelayMs(2, {
        baseDelayMs: 1_000,
        maxDelayMs: 30_000,
        jitterRatio: 0.2,
        random: () => 0.5,
      }),
    ).toBe(4_400);
  });

  it("uses an async access-token provider for WebSocket authentication and REST calls", async () => {
    const command = tvCommand({ id: "command-token-provider", commandType: "REQUEST_STATUS" });
    const fetcher = new FakeCommandFetch([command]);
    const socket = new FakeCommandSocket();
    let tokenRequests = 0;
    const client = new TvCommandClient({
      apiBaseUrl: "https://api.example.test",
      accessToken: async () => {
        tokenRequests += 1;

        return `device-access-token-${tokenRequests}`;
      },
      fetcher: fetcher.fetch,
      socketFactory: () => socket,
      reconnect: false,
      handlers: {
        REQUEST_STATUS: () => ({ status: "SUCCEEDED" }),
      },
    });

    await client.start();
    socket.open();
    await flushAsyncWork();

    expect(socket.sentMessages).toEqual([
      JSON.stringify({
        type: "AUTHENTICATE",
        accessToken: "device-access-token-4",
      }),
    ]);
    expect(fetcher.requests.map((request) => request.authorization)).toEqual([
      "Bearer device-access-token-1",
      "Bearer device-access-token-2",
      "Bearer device-access-token-3",
    ]);
  });
});

describe("TV device credential manager", () => {
  it("registers a device with a bootstrap credential and stores per-device credentials", async () => {
    const adapter = new FakeTvAdapter();
    const fetcher = new FakeDeviceAuthFetch();
    const manager = new TvDeviceCredentialManager({
      adapter,
      apiBaseUrl: "https://api.example.test",
      bootstrapSecret: "signed-build-bootstrap-secret",
      uuidFactory: () => "00000000-0000-4000-8000-000000000001",
      now: () => new Date("2026-07-02T12:00:00.000Z"),
      registration: {
        platform: "TIZEN",
        manufacturer: "Samsung",
        appVersion: "1.0.0",
      },
      fetcher: fetcher.fetch,
    });

    const credentials = await manager.ensureAuthenticated();
    const storedCredentials = await manager.getStoredCredentials();

    expect(credentials).toMatchObject({
      device: {
        deviceUuid: "00000000-0000-4000-8000-000000000001",
        platform: "TIZEN",
        credentialVersion: 1,
      },
      tokens: {
        accessToken: "access-token-v1",
        refreshToken: "refresh-token-v1",
      },
      accessTokenExpiresAt: "2026-07-02T12:15:00.000Z",
    });
    expect(storedCredentials).toEqual(credentials);
    expect(fetcher.requests).toEqual([
      {
        method: "POST",
        path: "/api/v1/device/register",
        bootstrapSecret: "signed-build-bootstrap-secret",
        body: {
          deviceUuid: "00000000-0000-4000-8000-000000000001",
          platform: "TIZEN",
          manufacturer: "Samsung",
          appVersion: "1.0.0",
        },
      },
    ]);
  });

  it("rotates expired access credentials with the stored refresh token", async () => {
    const adapter = new FakeTvAdapter();
    const fetcher = new FakeDeviceAuthFetch();
    const manager = new TvDeviceCredentialManager({
      adapter,
      apiBaseUrl: "https://api.example.test",
      bootstrapSecret: "signed-build-bootstrap-secret",
      uuidFactory: () => "00000000-0000-4000-8000-000000000001",
      now: () => new Date("2026-07-02T12:00:00.000Z"),
      registration: {
        platform: "WEBOS",
      },
      fetcher: fetcher.fetch,
    });

    await manager.ensureAuthenticated();
    fetcher.nextCredentialVersion = 2;
    const refreshingManager = new TvDeviceCredentialManager({
      adapter,
      apiBaseUrl: "https://api.example.test",
      now: () => new Date("2026-07-02T12:14:30.000Z"),
      registration: {
        platform: "WEBOS",
      },
      fetcher: fetcher.fetch,
    });

    const accessToken = await refreshingManager.getAccessToken();

    expect(accessToken).toBe("access-token-v2");
    expect(fetcher.requests.at(-1)).toEqual({
      method: "POST",
      path: "/api/v1/device/token/refresh",
      bootstrapSecret: null,
      body: {
        deviceUuid: "00000000-0000-4000-8000-000000000001",
        refreshToken: "refresh-token-v1",
      },
    });
  });

  it("does not register a new device without a bootstrap credential", async () => {
    const manager = new TvDeviceCredentialManager({
      adapter: new FakeTvAdapter(),
      apiBaseUrl: "https://api.example.test",
      registration: {
        platform: "TIZEN",
      },
      fetcher: new FakeDeviceAuthFetch().fetch,
    });

    await expect(manager.ensureAuthenticated()).rejects.toThrow(
      "Device bootstrap credential is required for first registration.",
    );
  });
});

describe("TV device command runtime", () => {
  it("authenticates, starts command reconciliation, and emits runtime state", async () => {
    const fetcher = new FakeCommandFetch([]);
    const socket = new FakeCommandSocket();
    const observedStates: string[] = [];
    const subscribedStates: string[] = [];
    const runtime = new TvDeviceCommandRuntime({
      apiBaseUrl: "https://api.example.test",
      credentialManager: new FakeRuntimeCredentialManager(),
      fetcher: fetcher.fetch,
      socketFactory: () => socket,
      reconnect: false,
      handlers: {
        REQUEST_STATUS: () => ({ status: "SUCCEEDED" }),
      },
      onStateChange: (state) => {
        observedStates.push(`${state.runtimeStatus}:${state.commandClient.connectionStatus}`);
      },
    });
    const unsubscribe = runtime.subscribe((state) => {
      subscribedStates.push(`${state.runtimeStatus}:${state.commandClient.connectionStatus}`);
    });

    await runtime.start();
    socket.open();
    await flushAsyncWork();

    expect(runtime.getState()).toMatchObject({
      runtimeStatus: "running",
      deviceId: "device-runtime-1",
      credentialVersion: 3,
      remoteConfigurationVersion: 7,
      commandWebSocketPath: "/api/v1/device/ws",
      commandClient: {
        connectionStatus: "connecting",
        pendingCommandCount: 0,
      },
    });
    expect(socket.sentMessages).toEqual([
      JSON.stringify({
        type: "AUTHENTICATE",
        accessToken: "runtime-access-token",
      }),
    ]);
    expect(fetcher.requests.map((request) => `${request.method} ${request.path}`)).toEqual([
      "GET /api/v1/device/commands/pending",
    ]);
    expect(fetcher.requests[0]?.authorization).toBe("Bearer runtime-access-token");
    expect(observedStates).toContain("authenticating:idle");
    expect(observedStates).toContain("running:connecting");
    expect(subscribedStates).toContain("idle:idle");
    expect(subscribedStates).toContain("running:connecting");

    runtime.stop();
    unsubscribe();

    expect(socket.closed).toBe(true);
    expect(runtime.getState()).toMatchObject({
      runtimeStatus: "stopped",
      commandClient: {
        connectionStatus: "idle",
      },
    });
  });

  it("does not create a command socket when credential configuration fails", async () => {
    let socketCreated = false;
    const runtime = new TvDeviceCommandRuntime({
      apiBaseUrl: "https://api.example.test",
      credentialManager: {
        async getAccessToken() {
          return "unused-access-token";
        },
        async getDeviceConfig() {
          throw new Error("Device bootstrap credential is required for first registration.");
        },
      },
      socketFactory: () => {
        socketCreated = true;

        return new FakeCommandSocket();
      },
      reconnect: false,
      handlers: {},
    });

    await runtime.start();

    expect(socketCreated).toBe(false);
    expect(runtime.getState()).toMatchObject({
      runtimeStatus: "error",
      lastError: "Device bootstrap credential is required for first registration.",
      commandClient: {
        connectionStatus: "idle",
      },
    });
  });
});

describe("TV command handlers", () => {
  it("reports platform status and clears cache through adapter capabilities", async () => {
    const adapter = new FakeTvAdapter();
    const { handlers } = createTvCommandHandlers({
      adapter,
      apiBaseUrl: "https://api.example.test",
      accessToken: "device-access-token",
      fetcher: new FakeCommandFetch([]).fetch,
    });

    const statusResult = await handlers.REQUEST_STATUS?.(tvCommand());
    const clearResult = await handlers.CLEAR_CACHE?.(tvCommand({ commandType: "CLEAR_CACHE" }));

    expect(statusResult).toEqual({
      status: "SUCCEEDED",
      result: {
        platformName: "tizen",
        supportsPersistentCache: true,
        freeMemoryMb: 512,
      },
    });
    expect(clearResult).toEqual({
      status: "SUCCEEDED",
      result: {
        cleared: true,
      },
    });
    expect(adapter.cacheCleared).toBe(true);
  });

  it("counts down, requests playback authorization, starts HLS, and reports broadcast start", async () => {
    const adapter = new FakeTvAdapter();
    const fetcher = new FakeCommandFetch([]);
    const startedBroadcasts: string[] = [];
    const countdownTicks: number[] = [];
    const scheduledCallbacks: Array<() => void> = [];
    const { handlers } = createTvCommandHandlers({
      adapter,
      apiBaseUrl: "https://api.example.test",
      accessToken: "device-access-token",
      fetcher: fetcher.fetch,
      playbackAnalytics: new TvPlaybackAnalyticsClient({
        apiBaseUrl: "https://api.example.test",
        accessToken: "device-access-token",
        fetcher: fetcher.fetch,
        now: () => new Date("2026-07-02T12:00:06.000Z"),
      }),
      setTimeoutFn: (callback) => {
        scheduledCallbacks.push(callback);

        return scheduledCallbacks.length;
      },
      onCountdownTick: (remaining) => {
        countdownTicks.push(remaining);
      },
      onBroadcastStarted: ({ broadcastEventId }) => {
        startedBroadcasts.push(broadcastEventId);
      },
    });

    const resultPromise = handlers.PLAY_VIDEO?.(
      tvCommand({
        commandType: "PLAY_VIDEO",
        payload: playVideoPayload({
          broadcastEventId: "broadcast-1",
          videoId: "video-1",
          countdownSeconds: 2,
        }),
      }),
    );

    // Each countdown second schedules one timer via setTimeoutFn; flush a
    // microtask tick before each one becomes available, then resolve it.
    for (let tick = 0; tick < 2; tick += 1) {
      await flushAsyncWork();
      scheduledCallbacks.shift()?.();
    }

    await flushAsyncWork();
    const result = await resultPromise;

    expect(countdownTicks).toEqual([2, 1, 0]);
    expect(result).toMatchObject({
      status: "SUCCEEDED",
      result: {
        broadcastEventId: "broadcast-1",
        videoId: "video-1",
        manifestUrl: "/api/v1/device/media/video-1/master.m3u8?token=playback-token",
        playbackSessionId: "playback-session-id",
      },
    });
    expect(adapter.playCalls).toEqual([
      {
        manifestUrl: "/api/v1/device/media/video-1/master.m3u8?token=playback-token",
      },
    ]);
    expect(startedBroadcasts).toEqual(["broadcast-1"]);
    expect(fetcher.requests.map((request) => `${request.method} ${request.path}`)).toEqual([
      "POST /api/v1/device/videos/video-1/playback-token",
      "POST /api/v1/device/playback/session",
      "POST /api/v1/device/playback/events",
    ]);
    expect(JSON.parse(fetcher.requests[1]?.body ?? "{}")).toEqual({
      videoId: "video-1",
      broadcastEventId: "broadcast-1",
      startedAt: "2026-07-02T12:00:06.000Z",
    });
    expect(JSON.parse(fetcher.requests[2]?.body ?? "{}")).toEqual({
      events: [
        {
          sessionId: "playback-session-id",
          videoId: "video-1",
          type: "PLAY_STARTED",
          details: {
            broadcastEventId: "broadcast-1",
          },
          occurredAt: "2026-07-02T12:00:06.000Z",
        },
      ],
    });
    expect(adapter.privateValues.get("mediagrid.tv.lastSeenBroadcastEventId.v1")).toBe(
      "broadcast-1",
    );
  });

  it("does not replay a broadcast the device has already seen", async () => {
    const adapter = new FakeTvAdapter();
    adapter.privateValues.set("mediagrid.tv.lastSeenBroadcastEventId.v1", "broadcast-1");
    const fetcher = new FakeCommandFetch([]);
    const { handlers } = createTvCommandHandlers({
      adapter,
      apiBaseUrl: "https://api.example.test",
      accessToken: "device-access-token",
      fetcher: fetcher.fetch,
    });

    const result = await handlers.PLAY_VIDEO?.(
      tvCommand({
        commandType: "PLAY_VIDEO",
        payload: playVideoPayload({ broadcastEventId: "broadcast-1", videoId: "video-1" }),
      }),
    );

    expect(result).toEqual({
      status: "SUCCEEDED",
      result: {
        duplicate: true,
        broadcastEventId: "broadcast-1",
      },
    });
    expect(adapter.playCalls).toEqual([]);
    expect(fetcher.requests).toEqual([]);
  });

  it("completes the analytics session and stops playback on STOP", async () => {
    const adapter = new FakeTvAdapter();
    const fetcher = new FakeCommandFetch([]);
    const { handlers } = createTvCommandHandlers({
      adapter,
      apiBaseUrl: "https://api.example.test",
      accessToken: "device-access-token",
      fetcher: fetcher.fetch,
      playbackAnalytics: new TvPlaybackAnalyticsClient({
        apiBaseUrl: "https://api.example.test",
        accessToken: "device-access-token",
        fetcher: fetcher.fetch,
        now: () => new Date("2026-07-02T12:05:00.000Z"),
      }),
      now: () => new Date("2026-07-02T12:00:05.000Z"),
    });

    await handlers.PLAY_VIDEO?.(
      tvCommand({
        commandType: "PLAY_VIDEO",
        payload: playVideoPayload({
          broadcastEventId: "broadcast-1",
          videoId: "video-1",
          countdownSeconds: 0,
        }),
      }),
    );
    fetcher.requests.length = 0;
    adapter.playbackPositionMs = 42_000;

    const result = await handlers.STOP?.(tvCommand({ commandType: "STOP", payload: {} }));

    expect(result).toEqual({
      status: "SUCCEEDED",
      result: {
        stopped: true,
        playbackSessionId: "playback-session-id",
      },
    });
    expect(adapter.stopped).toBe(true);
    expect(fetcher.requests.map((request) => `${request.method} ${request.path}`)).toEqual([
      "POST /api/v1/device/playback/events",
      "POST /api/v1/device/playback/session/playback-session-id/complete",
    ]);
    expect(JSON.parse(fetcher.requests[0]?.body ?? "{}")).toEqual({
      events: [
        {
          sessionId: "playback-session-id",
          videoId: "video-1",
          type: "PLAY_STOP_REQUESTED",
          positionMs: 42_000,
          details: {
            broadcastEventId: "broadcast-1",
            reason: "STOP_COMMAND",
          },
          occurredAt: "2026-07-02T12:05:00.000Z",
        },
      ],
    });
    expect(JSON.parse(fetcher.requests[1]?.body ?? "{}")).toEqual({
      endedAt: "2026-07-02T12:05:00.000Z",
      positionMs: 42_000,
      completed: false,
    });
  });

  it("plays the latest broadcast immediately with no countdown when it was missed", async () => {
    const adapter = new FakeTvAdapter();
    const fetcher = new FakeCommandFetch([], {
      broadcast: { id: "broadcast-2", videoId: "video-2", triggeredAt: "2026-07-02T12:00:00.000Z" },
    });
    const countdownTicks: number[] = [];
    const { checkForMissedBroadcast } = createTvCommandHandlers({
      adapter,
      apiBaseUrl: "https://api.example.test",
      accessToken: "device-access-token",
      fetcher: fetcher.fetch,
      onCountdownTick: (remaining) => countdownTicks.push(remaining),
    });

    await checkForMissedBroadcast();

    expect(countdownTicks).toEqual([]);
    expect(adapter.playCalls).toEqual([
      {
        manifestUrl: "/api/v1/device/media/video-2/master.m3u8?token=playback-token",
      },
    ]);
    expect(adapter.privateValues.get("mediagrid.tv.lastSeenBroadcastEventId.v1")).toBe(
      "broadcast-2",
    );
  });

  it("does nothing when there is no broadcast or it was already seen", async () => {
    const adapterWithNoBroadcast = new FakeTvAdapter();
    const noBroadcastFetcher = new FakeCommandFetch([], { broadcast: null });
    const { checkForMissedBroadcast: checkWithNone } = createTvCommandHandlers({
      adapter: adapterWithNoBroadcast,
      apiBaseUrl: "https://api.example.test",
      accessToken: "device-access-token",
      fetcher: noBroadcastFetcher.fetch,
    });

    await checkWithNone();

    expect(adapterWithNoBroadcast.playCalls).toEqual([]);

    const adapterAlreadySeen = new FakeTvAdapter();
    adapterAlreadySeen.privateValues.set("mediagrid.tv.lastSeenBroadcastEventId.v1", "broadcast-3");
    const seenFetcher = new FakeCommandFetch([], {
      broadcast: { id: "broadcast-3", videoId: "video-3", triggeredAt: "2026-07-02T12:00:00.000Z" },
    });
    const { checkForMissedBroadcast: checkWithSeen } = createTvCommandHandlers({
      adapter: adapterAlreadySeen,
      apiBaseUrl: "https://api.example.test",
      accessToken: "device-access-token",
      fetcher: seenFetcher.fetch,
    });

    await checkWithSeen();

    expect(adapterAlreadySeen.playCalls).toEqual([]);
  });
});

function tvCommand(overrides: Partial<PublicTvCommand> = {}): PublicTvCommand {
  return {
    id: "command-id",
    commandType: "REQUEST_STATUS",
    payload: {},
    idempotencyKey: "command-idempotency-key",
    priority: 50,
    expiresAt: "2026-07-02T13:00:00.000Z",
    status: "QUEUED",
    createdAt: "2026-07-02T12:00:00.000Z",
    ...overrides,
  };
}

class FakeCommandFetch {
  readonly requests: Array<{
    method: string;
    path: string;
    authorization: string | null;
    body: string | null;
  }> = [];

  constructor(
    private readonly pendingCommands: PublicTvCommand[],
    private readonly latestBroadcast: {
      broadcast: { id: string; videoId: string; triggeredAt: string } | null;
    } = { broadcast: null },
  ) {}

  readonly fetch: TvCommandFetch = async (input, init = {}) => {
    const url = new URL(input.toString());
    const method = init.method ?? "GET";
    const headers = new Headers(init.headers);
    const body = init.body ? String(init.body) : null;
    this.requests.push({
      method,
      path: url.pathname,
      authorization: headers.get("authorization"),
      body,
    });

    if (method === "GET" && url.pathname === "/api/v1/device/commands/pending") {
      return jsonResponse({
        data: {
          commands: this.pendingCommands,
        },
      });
    }

    if (method === "GET" && url.pathname === "/api/v1/device/broadcasts/latest") {
      return jsonResponse({
        data: {
          broadcast: this.latestBroadcast.broadcast,
        },
      });
    }

    const playbackMatch = url.pathname.match(/^\/api\/v1\/device\/videos\/(.+)\/playback-token$/);

    if (method === "POST" && playbackMatch) {
      const videoId = playbackMatch[1];

      return jsonResponse({
        data: {
          playback: {
            videoId,
            manifestUrl: `/api/v1/device/media/${videoId}/master.m3u8?token=playback-token`,
            thumbnailUrl: null,
            expiresAt: "2026-07-02T12:10:00.000Z",
            renditions: [
              {
                resolution: "1080p",
                width: 1920,
                height: 1080,
                bitrate: 4_000_000,
                videoCodec: "h264",
                audioCodec: "aac",
              },
            ],
          },
        },
      });
    }

    if (method === "POST" && url.pathname === "/api/v1/device/playback/session") {
      const payload = body ? (JSON.parse(body) as Record<string, unknown>) : {};

      return jsonResponse({
        data: {
          session: fakePlaybackSession({
            videoId: typeof payload.videoId === "string" ? payload.videoId : "video-id",
            broadcastEventId:
              typeof payload.broadcastEventId === "string" ? payload.broadcastEventId : null,
            startedAt:
              typeof payload.startedAt === "string"
                ? payload.startedAt
                : "2026-07-02T12:00:00.000Z",
            maximumPositionMs: typeof payload.positionMs === "number" ? payload.positionMs : 0,
            startupTimeMs: typeof payload.startupTimeMs === "number" ? payload.startupTimeMs : null,
          }),
        },
      });
    }

    if (method === "POST" && url.pathname === "/api/v1/device/playback/events") {
      const payload = body ? (JSON.parse(body) as { events?: unknown[] }) : {};

      return jsonResponse({
        data: {
          accepted: payload.events?.length ?? 0,
        },
      });
    }

    const completeSessionMatch = url.pathname.match(
      /^\/api\/v1\/device\/playback\/session\/(.+)\/complete$/,
    );

    if (method === "POST" && completeSessionMatch) {
      const payload = body ? (JSON.parse(body) as Record<string, unknown>) : {};

      return jsonResponse({
        data: {
          session: fakePlaybackSession({
            id: completeSessionMatch[1],
            endedAt:
              typeof payload.endedAt === "string" ? payload.endedAt : "2026-07-02T12:05:00.000Z",
            maximumPositionMs: typeof payload.positionMs === "number" ? payload.positionMs : 0,
            completed: payload.completed === true,
          }),
        },
      });
    }

    return jsonResponse({
      data: {
        command: {},
      },
    });
  };
}

class FakeDeviceAuthFetch {
  nextCredentialVersion = 1;
  readonly requests: Array<{
    method: string;
    path: string;
    bootstrapSecret: string | null;
    body: unknown;
  }> = [];

  readonly fetch: TvCommandFetch = async (input, init = {}) => {
    const url = new URL(input.toString());
    const method = init.method ?? "GET";
    const headers = new Headers(init.headers);
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    this.requests.push({
      method,
      path: url.pathname,
      bootstrapSecret: headers.get("x-device-bootstrap-secret"),
      body,
    });

    if (url.pathname === "/api/v1/device/config") {
      return jsonResponse({
        data: {
          device: this.deviceResponse(readDeviceUuid(body)),
          serverTime: "2026-07-02T12:00:00.000Z",
          commandWebSocketPath: "/api/v1/device/ws",
        },
      });
    }

    const deviceUuid = readDeviceUuid(body);

    return jsonResponse({
      data: {
        device: this.deviceResponse(deviceUuid),
        tokens: {
          accessToken: `access-token-v${this.nextCredentialVersion}`,
          refreshToken: `refresh-token-v${this.nextCredentialVersion}`,
          expiresIn: 900,
        },
      },
    });
  };

  private deviceResponse(deviceUuid: string) {
    return {
      id: "00000000-0000-4000-8000-000000000101",
      deviceUuid,
      platform: "TIZEN",
      status: "OFFLINE",
      credentialVersion: this.nextCredentialVersion,
      remoteConfigurationVersion: 1,
    };
  }
}

function privateStorageAdapter(): Pick<
  TvPlatformAdapter,
  "readPrivateValue" | "writePrivateValue" | "removePrivateValue"
> {
  const values = new Map<string, string>();

  return {
    async readPrivateValue(key) {
      return values.get(key) ?? null;
    },
    async writePrivateValue(key, value) {
      values.set(key, value);
    },
    async removePrivateValue(key) {
      values.delete(key);
    },
  };
}

class FakeTizenAvPlay {
  readonly calls: string[] = [];
  currentTime = 0;
  private listener: Record<string, (...args: unknown[]) => void> | null = null;

  open(url: string): void {
    this.calls.push(`open:${url}`);
  }

  prepareAsync(successCallback: () => void): void {
    this.calls.push("prepareAsync");
    successCallback();
  }

  play(): void {
    this.calls.push("play");
  }

  stop(): void {
    this.calls.push("stop");
  }

  close(): void {
    this.calls.push("close");
  }

  getCurrentTime(): number {
    return this.currentTime;
  }

  seekTo(milliseconds: number): void {
    this.calls.push(`seekTo:${milliseconds}`);
  }

  setDisplayRect(x: number, y: number, width: number, height: number): void {
    this.calls.push(`setDisplayRect:${x},${y},${width},${height}`);
  }

  setListener(listener: Record<string, (...args: unknown[]) => void>): void {
    this.calls.push("setListener");
    this.listener = listener;
  }

  completeStream(): void {
    this.listener?.onstreamcompleted?.();
  }
}

class FakeHtmlVideoElement {
  readonly calls: string[] = [];
  private readonly eventListeners = new Map<string, Array<() => void>>();
  src = "";
  currentTime = 0;
  autoplay = false;
  controls = false;
  preload = "";
  readonly style = {
    position: "",
    inset: "",
    width: "",
    height: "",
    objectFit: "",
    background: "",
    zIndex: "",
  };

  pause(): void {
    this.calls.push("pause");
  }

  load(): void {
    this.calls.push("load");
  }

  async play(): Promise<void> {
    this.calls.push("play");
  }

  removeAttribute(name: string): void {
    this.calls.push(`removeAttribute:${name}`);

    if (name === "src") {
      this.src = "";
    }
  }

  canPlayType(type: string): string {
    return type === "application/vnd.apple.mpegurl" ? "probably" : "";
  }

  addEventListener(event: string, listener: () => void): void {
    const listeners = this.eventListeners.get(event) ?? [];
    listeners.push(listener);
    this.eventListeners.set(event, listeners);
    this.calls.push(`addEventListener:${event}`);
  }

  removeEventListener(event: string, listener: () => void): void {
    const listeners = this.eventListeners.get(event) ?? [];
    this.eventListeners.set(
      event,
      listeners.filter((candidate) => candidate !== listener),
    );
    this.calls.push(`removeEventListener:${event}`);
  }

  dispatch(event: string): void {
    for (const listener of this.eventListeners.get(event) ?? []) {
      listener();
    }
  }
}

class FakeRuntimeCredentialManager {
  async getAccessToken(): Promise<string> {
    return "runtime-access-token";
  }

  async getDeviceConfig() {
    return {
      device: {
        id: "device-runtime-1",
        deviceUuid: "00000000-0000-4000-8000-000000000201",
        platform: "TIZEN" as const,
        status: "OFFLINE" as const,
        credentialVersion: 3,
        remoteConfigurationVersion: 7,
      },
      serverTime: "2026-07-02T12:00:00.000Z",
      commandWebSocketPath: "/api/v1/device/ws",
    };
  }
}

async function flushAsyncWork(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function readDeviceUuid(body: Record<string, unknown> | null): string {
  return typeof body?.deviceUuid === "string"
    ? body.deviceUuid
    : "00000000-0000-4000-8000-000000000001";
}

class FakeTvAdapter implements TvPlatformAdapter {
  readonly platformName = "tizen";
  readonly supportsPersistentCache = true;
  readonly playCalls: Array<{
    manifestUrl: string;
  }> = [];
  private currentEndedCallback: (() => void | Promise<void>) | null = null;
  readonly privateValues = new Map<string, string>();
  cacheCleared = false;
  playbackPositionMs = 0;
  stopped = false;

  async playHls(manifestUrl: string, options: TvPlayHlsOptions = {}): Promise<void> {
    this.currentEndedCallback = options.onEnded ?? null;
    this.playCalls.push({
      manifestUrl,
    });
  }

  async finishPlayback(): Promise<void> {
    await this.currentEndedCallback?.();
  }

  async readPrivateValue(key: string): Promise<string | null> {
    return this.privateValues.get(key) ?? null;
  }

  async writePrivateValue(key: string, value: string): Promise<void> {
    this.privateValues.set(key, value);
  }

  async removePrivateValue(key: string): Promise<void> {
    this.privateValues.delete(key);
  }

  async clearPrivateCache(): Promise<void> {
    this.cacheCleared = true;
  }

  async stopPlayback(): Promise<void> {
    this.stopped = true;
  }

  async getPlaybackPositionMs(): Promise<number> {
    return this.playbackPositionMs;
  }

  async getDeviceStatus(): Promise<Record<string, unknown>> {
    return {
      freeMemoryMb: 512,
    };
  }
}

function playVideoPayload(
  overrides: Partial<PlayVideoCommandPayload> = {},
): PlayVideoCommandPayload {
  return {
    broadcastEventId: overrides.broadcastEventId ?? "broadcast-id",
    videoId: overrides.videoId ?? "video-id",
    countdownSeconds: overrides.countdownSeconds ?? 0,
    serverTime: overrides.serverTime ?? "2026-07-02T12:00:00.000Z",
  };
}

function fakePlaybackSession(
  overrides: Partial<{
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
  }> = {},
) {
  return {
    id: overrides.id ?? "playback-session-id",
    deviceId: overrides.deviceId ?? "device-id",
    videoId: overrides.videoId ?? "video-id",
    broadcastEventId: overrides.broadcastEventId ?? null,
    startedAt: overrides.startedAt ?? "2026-07-02T12:00:00.000Z",
    endedAt: overrides.endedAt ?? null,
    maximumPositionMs: overrides.maximumPositionMs ?? 0,
    watchedPercentage: overrides.watchedPercentage ?? 0,
    countedAsView: overrides.countedAsView ?? false,
    completed: overrides.completed ?? false,
    startupTimeMs: overrides.startupTimeMs ?? null,
  };
}

class FakeCommandSocket implements TvCommandSocket {
  readonly readyState = 1;
  readonly sentMessages: string[] = [];
  closed = false;
  private readonly listeners = {
    open: [] as Array<() => void>,
    message: [] as Array<(event: { data: unknown }) => void>,
    close: [] as Array<() => void>,
    error: [] as Array<() => void>,
  };

  send(data: string): void {
    this.sentMessages.push(data);
  }

  close(): void {
    this.closed = true;
    this.listeners.close.forEach((listener) => listener());
  }

  addEventListener(event: "open", listener: () => void): void;
  addEventListener(event: "message", listener: (event: { data: unknown }) => void): void;
  addEventListener(event: "close", listener: () => void): void;
  addEventListener(event: "error", listener: () => void): void;
  addEventListener(
    event: "open" | "message" | "close" | "error",
    listener: (() => void) | ((event: { data: unknown }) => void),
  ): void {
    if (event === "message") {
      this.listeners.message.push(listener as (event: { data: unknown }) => void);

      return;
    }

    this.listeners[event].push(listener as () => void);
  }

  open(): void {
    this.listeners.open.forEach((listener) => listener());
  }

  async receive(message: unknown): Promise<void> {
    await Promise.all(
      this.listeners.message.map(async (listener) => {
        listener({
          data: JSON.stringify(message),
        });
      }),
    );
    await Promise.resolve();
  }
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: {
      "content-type": "application/json",
    },
  });
}

describe("detectTvUiLanguage", () => {
  it("prefers the first supported language in the candidate list", () => {
    expect(detectTvUiLanguage(["uz-UZ", "ru-RU"])).toBe("uz");
    expect(detectTvUiLanguage(["ru-RU", "en-US"])).toBe("ru");
    expect(detectTvUiLanguage(["de-DE", "ru-RU"])).toBe("ru");
    expect(detectTvUiLanguage(["de-DE"])).toBe("en");
    expect(detectTvUiLanguage([])).toBe("en");
  });
});

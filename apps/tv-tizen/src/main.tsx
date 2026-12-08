import React, { useCallback, useEffect, useRef, useState } from "react";
import ReactDOM from "react-dom/client";
import {
  createTizenAvPlayAdapter,
  createTvCommandHandlers,
  TvDeviceCommandRuntime,
  TvDeviceCredentialManager,
  TvPlaybackAnalyticsClient,
  type TizenAvPlayApi,
  type TvDeviceCommandRuntimeState,
  type TvPrivateStorageAdapter,
} from "@mediagrid/tv-web-core";
import "./styles.css";

type CatalogVideo = {
  id: string;
  titleUz: string | null;
  titleRu: string | null;
  titleEn: string;
  durationMs: number | null;
  publishedAt: string | null;
  thumbnailUrl: string | null;
};

type Screen = "home" | "player";

const catalogRefreshIntervalMs = 60_000;

const privateStorage: TvPrivateStorageAdapter = {
  async readPrivateValue(key: string) {
    return window.localStorage.getItem(key);
  },
  async writePrivateValue(key: string, value: string) {
    window.localStorage.setItem(key, value);
  },
  async removePrivateValue(key: string) {
    window.localStorage.removeItem(key);
  },
};
const tizenAvPlay = (window as unknown as { webapis?: { avplay?: TizenAvPlayApi } }).webapis
  ?.avplay;
const tizenAdapter = createTizenAvPlayAdapter({
  ...privateStorage,
  avplay: tizenAvPlay ?? null,
});

const apiBaseUrl = import.meta.env.VITE_MEDIAGRID_API_BASE_URL ?? "http://localhost:4000";
const bootstrapSecret = import.meta.env.VITE_MEDIAGRID_DEVICE_BOOTSTRAP_SECRET || undefined;
const appVersion = import.meta.env.VITE_MEDIAGRID_TV_APP_VERSION ?? "0.0.0";
const credentialManager = new TvDeviceCredentialManager({
  adapter: tizenAdapter,
  apiBaseUrl,
  bootstrapSecret,
  registration: {
    platform: "TIZEN",
    manufacturer: "Samsung",
    appVersion,
    capabilities: {
      hls: Boolean(tizenAvPlay),
      avplay: Boolean(tizenAvPlay),
      dpadNavigation: true,
      persistentCache: tizenAdapter.supportsPersistentCache,
    },
  },
});
const accessTokenProvider = () => credentialManager.getAccessToken();
const playbackAnalytics = new TvPlaybackAnalyticsClient({
  apiBaseUrl,
  accessToken: accessTokenProvider,
});

function App() {
  const [runtimeState, setRuntimeState] = useState<TvDeviceCommandRuntimeState | null>(null);
  const [screen, setScreen] = useState<Screen>("home");
  const [countdown, setCountdown] = useState<number | null>(null);
  const [nowPlayingVideoId, setNowPlayingVideoId] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<CatalogVideo[]>([]);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [focusedIndex, setFocusedIndex] = useState(0);
  const runtimeRef = useRef<TvDeviceCommandRuntime | null>(null);

  if (!runtimeRef.current) {
    const commandHandlerFactory = createTvCommandHandlers({
      adapter: tizenAdapter,
      apiBaseUrl,
      accessToken: accessTokenProvider,
      playbackAnalytics,
      onCountdownTick: (remaining) => setCountdown(remaining > 0 ? remaining : null),
      onBroadcastStarted: ({ playback }) => {
        setCountdown(null);
        setNowPlayingVideoId(playback.videoId);
        setScreen("player");
      },
      onBroadcastEnded: () => {
        setScreen("home");
        setNowPlayingVideoId(null);
      },
    });
    runtimeRef.current = new TvDeviceCommandRuntime({
      apiBaseUrl,
      credentialManager,
      handlers: commandHandlerFactory.handlers,
      checkForMissedBroadcast: commandHandlerFactory.checkForMissedBroadcast,
    });
  }

  const runtime = runtimeRef.current;
  const isReady = runtimeState?.runtimeStatus === "running";

  useEffect(() => {
    const unsubscribe = runtime.subscribe(setRuntimeState);
    void runtime.start();

    return () => {
      unsubscribe();
      runtime.stop();
    };
  }, [runtime]);

  const refreshCatalog = useCallback(async () => {
    try {
      const accessToken = await accessTokenProvider();
      const response = await fetch(new URL("/api/v1/device/videos", apiBaseUrl), {
        headers: { authorization: `Bearer ${accessToken}` },
      });

      if (!response.ok) {
        throw new Error(`Catalog request failed with ${response.status}.`);
      }

      const body = (await response.json()) as { data: { videos: CatalogVideo[] } };
      setCatalog(body.data.videos);
      setCatalogError(null);
    } catch (error) {
      setCatalogError(error instanceof Error ? error.message : "Failed to load the catalog.");
    }
  }, []);

  useEffect(() => {
    if (!isReady || screen !== "home") {
      return;
    }

    void refreshCatalog();
    const interval = setInterval(() => void refreshCatalog(), catalogRefreshIntervalMs);

    return () => clearInterval(interval);
  }, [isReady, screen, refreshCatalog]);

  const playLocal = useCallback(async (video: CatalogVideo) => {
    try {
      const accessToken = await accessTokenProvider();
      const response = await fetch(
        new URL(`/api/v1/device/videos/${video.id}/playback-token`, apiBaseUrl),
        {
          method: "POST",
          headers: { authorization: `Bearer ${accessToken}` },
        },
      );

      if (!response.ok) {
        throw new Error(`Playback authorization failed with ${response.status}.`);
      }

      const body = (await response.json()) as { data: { playback: { manifestUrl: string } } };
      setNowPlayingVideoId(video.id);
      setScreen("player");
      await tizenAdapter.playHls(body.data.playback.manifestUrl, {
        onEnded: () => {
          setScreen("home");
          setNowPlayingVideoId(null);
        },
      });
    } catch (error) {
      setCatalogError(error instanceof Error ? error.message : "Failed to start playback.");
    }
  }, []);

  return (
    <main className="tvShell">
      <header className="tvBrand">
        <BrandMark />
        <div>
          <span className="tvBrandName">MediaGrid</span>
          <span className="tvBrandTag">Samsung Tizen</span>
        </div>
        <span className="connectionPill" data-status={runtimeState?.runtimeStatus ?? "idle"}>
          {runtimeState?.runtimeStatus ?? "idle"}
        </span>
      </header>

      {countdown !== null ? (
        <div className="broadcastOverlay" role="alert">
          <p className="eyebrow">New broadcast starting</p>
          <p className="countdownNumber">{countdown}</p>
        </div>
      ) : null}

      {screen === "home" ? (
        <HomeScreen
          catalog={catalog}
          error={catalogError}
          isReady={isReady}
          focusedIndex={focusedIndex}
          onFocusChange={setFocusedIndex}
          onSelect={(video) => void playLocal(video)}
        />
      ) : (
        <section className="playerOverlay" aria-label="Now playing">
          <p className="eyebrow">Now playing</p>
          <h1>
            {catalog.find((video) => video.id === nowPlayingVideoId)?.titleEn ?? "Broadcast"}
          </h1>
          {!tizenAvPlay ? (
            <p className="notice noticeError">
              Samsung AVPlay is not available in this runtime; physical Samsung TV validation is
              pending.
            </p>
          ) : null}
        </section>
      )}
    </main>
  );
}

function HomeScreen({
  catalog,
  error,
  isReady,
  focusedIndex,
  onFocusChange,
  onSelect,
}: {
  catalog: CatalogVideo[];
  error: string | null;
  isReady: boolean;
  focusedIndex: number;
  onFocusChange: (index: number) => void;
  onSelect: (video: CatalogVideo) => void;
}) {
  const columns = 4;

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (catalog.length === 0) {
      return;
    }

    if (event.key === "ArrowRight") {
      onFocusChange(Math.min(catalog.length - 1, focusedIndex + 1));
      event.preventDefault();
    } else if (event.key === "ArrowLeft") {
      onFocusChange(Math.max(0, focusedIndex - 1));
      event.preventDefault();
    } else if (event.key === "ArrowDown") {
      onFocusChange(Math.min(catalog.length - 1, focusedIndex + columns));
      event.preventDefault();
    } else if (event.key === "ArrowUp") {
      onFocusChange(Math.max(0, focusedIndex - columns));
      event.preventDefault();
    } else if (event.key === "Enter") {
      const video = catalog[focusedIndex];

      if (video) {
        onSelect(video);
      }

      event.preventDefault();
    }
  };

  return (
    <section className="homeScreen" aria-label="Video library">
      <h1>Library</h1>
      {!isReady ? (
        <p className="notice">Connecting to MediaGrid…</p>
      ) : error ? (
        <p className="notice noticeError">{error}</p>
      ) : catalog.length === 0 ? (
        <p className="notice">No published videos yet.</p>
      ) : (
        <div className="homeGrid" role="list" tabIndex={0} onKeyDown={handleKeyDown}>
          {catalog.map((video, index) => (
            <button
              key={video.id}
              type="button"
              role="listitem"
              className={`videoTile${index === focusedIndex ? " videoTileFocused" : ""}`}
              onClick={() => onSelect(video)}
              onFocus={() => onFocusChange(index)}
            >
              <span className="videoTileThumb">
                {video.thumbnailUrl ? (
                  <img src={video.thumbnailUrl} alt="" />
                ) : (
                  <span className="videoTileThumbFallback" aria-hidden="true" />
                )}
              </span>
              <span className="videoTileTitle">{video.titleEn}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function BrandMark() {
  return (
    <svg aria-hidden="true" width="48" height="48" viewBox="0 0 26 26">
      <rect
        x="1"
        y="1"
        width="24"
        height="24"
        rx="7"
        fill="var(--accent-tint)"
        stroke="var(--accent)"
        strokeWidth="1.4"
      />
      <rect x="6" y="6" width="6" height="6" rx="1.6" fill="var(--accent)" />
      <rect x="14" y="6" width="6" height="6" rx="1.6" fill="var(--accent)" opacity="0.45" />
      <rect x="6" y="14" width="6" height="6" rx="1.6" fill="var(--accent)" opacity="0.45" />
      <rect x="14" y="14" width="6" height="6" rx="1.6" fill="var(--accent)" />
    </svg>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

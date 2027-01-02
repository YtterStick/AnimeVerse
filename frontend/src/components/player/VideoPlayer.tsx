import { useRef, useEffect, useState, useMemo, useCallback, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Expand,
  Film,
  Flag,
  Home,
  Lock,
  Play,
  RefreshCw,
  Shrink,
  SlidersHorizontal,
  Subtitles,
  Sun,
  Unlock,
  Volume2,
  X,
} from "lucide-react";
import { Capacitor } from "@capacitor/core";
import { ScreenOrientation } from "@capacitor/screen-orientation";
import Hls from "hls.js";
import {
  MediaPlayer,
  MediaProvider,
  Menu,
  Time,
  Track,
  isHLSProvider,
  type MediaProviderAdapter,
} from "@vidstack/react";
import {
  defaultLayoutIcons,
  DefaultMenuButton,
  DefaultMenuRadioGroup,
  DefaultVideoLayout,
  DefaultTooltip,
} from "@vidstack/react/player/layouts/default";

// Import Vidstack default styles + AniVerse player-only styles (lazy-loaded with VideoPlayer)
import "@vidstack/react/player/styles/default/theme.css";
import "@vidstack/react/player/styles/default/layouts/video.css";
import "./player.css";
import type { SubtitleTrack } from "@/types";
import {
  extractProxyTargetHost,
  toRenderFallbackProxyUrl,
  type SkipInterval,
} from "@/lib/api";
import { parseCues, refineSkips, applySafeSkipBaseline, buildChaptersVtt } from "@/lib/skipTimes";
import { getCleanServerName } from "@/lib/serverNames";

const WORKER_HOST_BYPASS_TTL_MS = 15 * 60_000;
const WORKER_HOST_BYPASS_STORAGE_KEY = "aniverse:worker-blocked-hosts";

type SubtitleBgPreset = "none" | "light" | "dark" | "solid";
type SubtitleEdgePreset = "outline" | "shadow" | "none";

interface SubtitleStylePrefs {
  size: number; // percentage: 60..200, default 100
  background: SubtitleBgPreset;
  edge: SubtitleEdgePreset;
  color: string;
}

const SUBTITLE_STYLE_STORAGE_KEY = "aniverse:subtitle-style";
const PAUSE_OVERLAY_IDLE_MS = 10_000;

function getDefaultSubtitleSize(): number {
  if (typeof window === "undefined") return 125;
  const bridge = (window as Window & { AniVerseNative?: { isAndroidTv?: () => boolean } }).AniVerseNative;
  if (window.location.pathname.startsWith("/tv") || bridge?.isAndroidTv?.()) {
    return 135;
  }
  if (Capacitor.isNativePlatform()) return 100;
  const isDesktop =
    typeof window.matchMedia === "function"
      ? window.matchMedia("(min-width: 768px) and (pointer: fine)").matches
      : window.innerWidth >= 768;
  return isDesktop ? 125 : 100;
}

function getDefaultSubtitleStyle(): SubtitleStylePrefs {
  return {
    size: getDefaultSubtitleSize(),
    background: "none",
    edge: "outline",
    color: "#ffffff",
  };
}

const SUBTITLE_BG_OPTIONS: {
  value: SubtitleBgPreset;
  label: string;
  bg: string;
  backdrop: string;
  padY: string;
  padX: string;
}[] = [
  { value: "none", label: "None", bg: "transparent", backdrop: "none", padY: "0.04em", padX: "0.18em" },
  { value: "light", label: "Light", bg: "rgba(0, 0, 0, 0.45)", backdrop: "blur(6px)", padY: "0.18em", padX: "0.48em" },
  { value: "dark", label: "Dark", bg: "rgba(0, 0, 0, 0.78)", backdrop: "blur(6px)", padY: "0.2em", padX: "0.52em" },
  { value: "solid", label: "Solid", bg: "rgba(0, 0, 0, 0.96)", backdrop: "none", padY: "0.2em", padX: "0.52em" },
];

const SUBTITLE_EDGE_OPTIONS: { value: SubtitleEdgePreset; label: string; shadow: string }[] = [
  {
    value: "outline",
    label: "Outline",
    shadow:
      "0 0 3px rgba(0, 0, 0, 0.98), -1.5px -1.5px 0 rgba(0, 0, 0, 0.95), 1.5px -1.5px 0 rgba(0, 0, 0, 0.95), -1.5px 1.5px 0 rgba(0, 0, 0, 0.95), 1.5px 1.5px 0 rgba(0, 0, 0, 0.95), 0 2px 6px rgba(0, 0, 0, 0.9)",
  },
  {
    value: "shadow",
    label: "Shadow",
    shadow: "0 2px 4px rgba(0, 0, 0, 0.95), 0 4px 12px rgba(0, 0, 0, 0.85)",
  },
  { value: "none", label: "None", shadow: "none" },
];

const SUBTITLE_COLOR_OPTIONS: { value: string; label: string }[] = [
  { value: "#ffffff", label: "White" },
  { value: "#fde047", label: "Yellow" },
  { value: "#67e8f9", label: "Cyan" },
  { value: "#e4e4e7", label: "Gray" },
];

const SUBTITLE_SIZE_PRESETS = [75, 100, 125, 150];

function loadSubtitleStyle(): SubtitleStylePrefs {
  const defaults = getDefaultSubtitleStyle();
  try {
    const raw = window.localStorage?.getItem(SUBTITLE_STYLE_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<SubtitleStylePrefs> & { customized?: boolean };
    // Migrate uncustomized users who had the previous auto-saved 100% default
    if (
      parsed.customized !== true &&
      parsed.size === 100 &&
      parsed.background === "none" &&
      parsed.edge === "outline" &&
      parsed.color === "#ffffff"
    ) {
      window.localStorage?.removeItem(SUBTITLE_STYLE_STORAGE_KEY);
      return defaults;
    }
    const size =
      typeof parsed.size === "number" && Number.isFinite(parsed.size)
        ? Math.min(200, Math.max(60, Math.round(parsed.size)))
        : defaults.size;
    const background = SUBTITLE_BG_OPTIONS.some((o) => o.value === parsed.background)
      ? (parsed.background as SubtitleBgPreset)
      : defaults.background;
    const edge = SUBTITLE_EDGE_OPTIONS.some((o) => o.value === parsed.edge)
      ? (parsed.edge as SubtitleEdgePreset)
      : defaults.edge;
    const color = SUBTITLE_COLOR_OPTIONS.some((o) => o.value === parsed.color)
      ? (parsed.color as string)
      : defaults.color;
    return { size, background, edge, color };
  } catch {
    return defaults;
  }
}

function loadWorkerBlockedHosts(): Map<string, number> {
  const map = new Map<string, number>();
  const now = Date.now();
  try {
    const raw = window.sessionStorage?.getItem(WORKER_HOST_BYPASS_STORAGE_KEY);
    if (!raw) return map;
    const parsed = JSON.parse(raw) as Record<string, number>;
    for (const [host, until] of Object.entries(parsed || {})) {
      if (typeof until === "number" && until > now) {
        map.set(host, until);
      }
    }
  } catch {
    // Ignore storage unavailability
  }
  return map;
}

const workerBlockedHostsUntil = loadWorkerBlockedHosts();

function persistWorkerBlockedHosts(): void {
  try {
    const now = Date.now();
    const obj: Record<string, number> = {};
    for (const [host, until] of workerBlockedHostsUntil.entries()) {
      if (until > now) obj[host] = until;
      else workerBlockedHostsUntil.delete(host);
    }
    window.sessionStorage?.setItem(WORKER_HOST_BYPASS_STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // Ignore storage unavailability
  }
}

function markWorkerHostBypassed(host: string): void {
  workerBlockedHostsUntil.set(host, Date.now() + WORKER_HOST_BYPASS_TTL_MS);
  persistWorkerBlockedHosts();
}

function clearWorkerHostBypass(host: string): void {
  workerBlockedHostsUntil.delete(host);
  persistWorkerBlockedHosts();
}

function isWorkerHostTemporarilyBypassed(proxyUrl: string): boolean {
  const host = extractProxyTargetHost(proxyUrl);
  if (!host) return false;
  const until = workerBlockedHostsUntil.get(host);
  if (!until) return false;
  if (Date.now() >= until) {
    clearWorkerHostBypass(host);
    return false;
  }
  return true;
}

/**
 * Creates a resilient hls.js XHR loader that fails over a single blocked Cloudflare Worker
 * chunk/playlist (403/429/5xx) immediately to Render's IPv4 proxy without stalling 60s on retries.
 */
function createResilientHlsLoader(): any {
  const DefaultLoader = Hls.DefaultConfig.loader as any;

  return class ProxyFallbackLoader {
    private hlsConfig: any;
    private delegate: any;

    constructor(hlsConfig: any) {
      this.hlsConfig = hlsConfig;
      this.delegate = new DefaultLoader(hlsConfig);
    }

    get context() {
      return this.delegate?.context ?? null;
    }

    get stats() {
      return this.delegate?.stats;
    }

    getCacheAge() {
      return this.delegate?.getCacheAge?.() ?? null;
    }

    getResponseHeader(name: string) {
      return this.delegate?.getResponseHeader?.(name) ?? null;
    }

    abort() {
      this.delegate?.abort?.();
    }

    destroy() {
      this.delegate?.destroy?.();
    }

    load(context: any, config: any, callbacks: any) {
      const originalUrl: string = context.url;
      const targetHost = extractProxyTargetHost(originalUrl);
      const renderFallbackUrl = toRenderFallbackProxyUrl(originalUrl);
      const preemptiveFallback = isWorkerHostTemporarilyBypassed(originalUrl)
        ? renderFallbackUrl
        : null;

      if (preemptiveFallback) {
        context.url = preemptiveFallback;
        let retriedWorker = false;
        this.delegate.load(context, config, {
          ...callbacks,
          onError: (error: { code: number; text: string }, ctx: any, networkDetails: any, stats: any) => {
            if (!retriedWorker && targetHost) {
              retriedWorker = true;
              clearWorkerHostBypass(targetHost);
              this.delegate?.destroy?.();
              this.delegate = new DefaultLoader(this.hlsConfig);
              ctx.url = originalUrl;
              this.delegate.load(ctx, config, callbacks);
              return;
            }
            callbacks.onError?.(error, ctx, networkDetails, stats);
          },
        });
        return;
      }

      let fallbackAttempted = false;

      const wrappedCallbacks = {
        ...callbacks,
        onSuccess: (response: any, stats: any, ctx: any, networkDetails: any) => {
          // If Cloudflare Worker returned a 307 redirect to Render to avoid upstream WAF 403s,
          // xhr.responseURL points to Render's /api/stream/proxy endpoint. Cache the host bypass
          // briefly so subsequent chunks skip the extra 307 round-trip without logging 403s.
          if (
            renderFallbackUrl &&
            targetHost &&
            typeof response?.url === "string" &&
            response.url.includes("/api/stream/proxy")
          ) {
            markWorkerHostBypassed(targetHost);
          }
          callbacks.onSuccess?.(response, stats, ctx, networkDetails);
        },
        onError: (error: { code: number; text: string }, ctx: any, networkDetails: any, stats: any) => {
          const shouldTryRender =
            !fallbackAttempted &&
            (error.code === 403 || error.code === 429 || error.code >= 500 || error.code === 0);
          const fallbackUrl = shouldTryRender ? renderFallbackUrl : null;

          if (!fallbackUrl) {
            callbacks.onError?.(error, ctx, networkDetails, stats);
            return;
          }

          fallbackAttempted = true;
          this.delegate?.destroy?.();
          this.delegate = new DefaultLoader(this.hlsConfig);
          ctx.url = fallbackUrl;

          this.delegate.load(ctx, config, {
            ...callbacks,
            onSuccess: (response: any, fbStats: any, fbCtx: any, fbDetails: any) => {
              // Worker blocked this upstream CDN host from the user's edge POP while Render succeeded:
              // bypass Worker for this specific CDN hostname briefly to stop repeated 403 console errors.
              if ((error.code === 403 || error.code === 429) && targetHost) {
                markWorkerHostBypassed(targetHost);
              }
              callbacks.onSuccess?.(response, fbStats, fbCtx, fbDetails);
            },
          });
        },
      };

      this.delegate.load(context, config, wrappedCallbacks);
    }
  };
}

function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const remainingS = s % 60;
  return `${m}:${remainingS < 10 ? "0" : ""}${remainingS}`;
}

export interface PlayerEpisodeItem {
  episode_number: number;
  title?: string | null;
  title_japanese?: string | null;
  aired?: string | null;
  filler?: boolean;
  recap?: boolean;
  isWatched?: boolean;
  progressPercent?: number;
  thumbnail?: string | null;
  synopsis?: string | null;
  duration?: string | null;
}

export interface PlayerSeasonItem {
  mal_id: number;
  label: string;
  is_current?: boolean;
}

export interface PlayerEpisodeArc {
  label: string;
  start: number;
  end: number;
}

interface VideoPlayerProps {
  src: string;
  type?: "hls" | "mp4";
  category?: string;
  title: string;
  animeTitle?: string;
  episodeTitle?: string;
  poster?: string;
  /** True while resolving stream servers for a new episode (keeps <MediaPlayer> mounted so fullscreen never exits) */
  isLoadingStream?: boolean;
  /** Error message when no stream servers could be resolved for this episode */
  streamError?: string | null;
  /** Friendly non-error state for theatrical movies awaiting official digital/Blu-ray release */
  theatricalNotice?: {
    title: string;
    releaseDate?: string | null;
    trailerUrl?: string | null;
  } | null;
  onProgress?: (currentTime: number, duration: number) => void;
  initialTime?: number;
  subtitles?: SubtitleTrack[];
  /** Selectable MP4 quality options (e.g. 1080p, 720p, 480p, 360p) */
  qualities?: Array<{ label: string; url: string }>;
  /** WebVTT storyboard thumbnail URL for scrubbing/hovering preview */
  thumbnails?: string;
  /** Intro/outro/recap intervals in seconds */
  skips?: SkipInterval[];
  /** Automatically jump past intros/outros after a 10s countdown */
  autoSkip?: boolean;
  /** Automatically advance to the next episode after a 10s countdown during outro */
  autoNext?: boolean;
  /** Current episode number (used to prevent prologue skipping on episode 1) */
  episodeNumber?: number;
  onQualitiesDetected?: (heights: number[]) => void;
  onError?: (errorDetail?: any) => void;
  onRetry?: () => void;
  onEnded?: () => void;
  onPrevEpisode?: () => void;
  onNextEpisode?: () => void;
  episodes?: PlayerEpisodeItem[];
  onSelectEpisode?: (episodeNumber: number) => void;
  seasons?: PlayerSeasonItem[];
  onSelectSeason?: (seasonId: number) => void;
  episodeArcs?: PlayerEpisodeArc[];
  episodeDuration?: string | null;
  animeSynopsis?: string | null;
  serverName?: string;
  availableServers?: Array<{ id: string; name: string; category?: string }>;
  onSelectServer?: (index: number) => void;
  onReport?: () => void;
}

const SKIP_LABELS: Record<string, string> = {
  op: "Skip Intro",
  ed: "Skip Outro",
  recap: "Skip Recap",
};

function NetflixRewind10Icon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className || "w-5 h-5"}
    >
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
      <text
        x="12"
        y="15.5"
        fontSize="7.5"
        fontWeight="800"
        fontFamily="sans-serif"
        fill="currentColor"
        stroke="none"
        textAnchor="middle"
      >
        10
      </text>
    </svg>
  );
}

function NetflixForward10Icon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className || "w-5 h-5"}
    >
      <path d="M21 12a9 9 0 1 1-9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
      <path d="M21 3v5h-5" />
      <text
        x="12"
        y="15.5"
        fontSize="7.5"
        fontWeight="800"
        fontFamily="sans-serif"
        fill="currentColor"
        stroke="none"
        textAnchor="middle"
      >
        10
      </text>
    </svg>
  );
}

function NextEpisodeIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className || "w-6 h-6"}
    >
      <polygon points="4 5 15 12 4 19 4 5" />
      <line x1="19" y1="5" x2="19" y2="19" />
    </svg>
  );
}

function NetflixEpisodesIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className || "w-6 h-6"}
    >
      <rect x="3" y="10" width="13" height="10" rx="1.5" />
      <path d="M6 7h12a1.5 1.5 0 0 1 1.5 1.5V17" />
      <path d="M9 4h11a1.5 1.5 0 0 1 1.5 1.5V14" />
    </svg>
  );
}

function formatAiredDate(raw?: string | null): string | null {
  if (!raw) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function VideoPlayer({
  src,
  type = "hls",
  category = "SUB",
  title,
  animeTitle,
  episodeTitle,
  poster,
  isLoadingStream = false,
  streamError = null,
  theatricalNotice = null,
  onProgress,
  initialTime = 0,
  subtitles = [],
  qualities,
  thumbnails,
  skips = [],
  autoSkip = false,
  autoNext = true,
  episodeNumber,
  onQualitiesDetected,
  onError,
  onRetry,
  onEnded,
  onPrevEpisode: _onPrevEpisode,
  onNextEpisode,
  episodes,
  onSelectEpisode,
  seasons,
  onSelectSeason,
  episodeArcs,
  episodeDuration,
  animeSynopsis,
  serverName,
  availableServers,
  onSelectServer,
  onReport,
}: VideoPlayerProps) {
  const isNativeApp = Capacitor.isNativePlatform();
  const isIosApp = Capacitor.getPlatform() === "ios";
  const isIosBrowser =
    !isNativeApp &&
    typeof navigator !== "undefined" &&
    (/iPhone|iPod|iPad/i.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
  const playerRef = useRef<any>(null);
  const hlsInstanceRef = useRef<Hls | null>(null);
  const onQualitiesDetectedRef = useRef(onQualitiesDetected);
  onQualitiesDetectedRef.current = onQualitiesDetected;
  const autoSkippedRef = useRef<Set<string>>(new Set());
  const dismissedSkipRef = useRef<Set<string>>(new Set());
  const hasSeekedInitialRef = useRef(false);
  const hasCanPlayRef = useRef(false);
  const startupWatchdogRef = useRef<number | undefined>(undefined);
  const onErrorRef = useRef(onError);
  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);
  const shouldAutoPlayOnLoadRef = useRef(true);
  const lastPlaybackTimeRef = useRef<number>(initialTime > 0 ? initialTime : 0);
  const recoveryAttemptsRef = useRef<number>(0);
  const lastRecoveryAtTimeRef = useRef<number>(0);
  const resumeOverrideRef = useRef<number | null>(null);
  const recoveryTimerRef = useRef<number | null>(null);
  const [activeSkip, setActiveSkip] = useState<SkipInterval | null>(null);
  const [skipCountdown, setSkipCountdown] = useState<{
    key: string;
    action: "skip" | "next";
    secondsLeft: number;
  } | null>(null);
  const [autoSkipToast, setAutoSkipToast] = useState<string | null>(null);
  const [duration, setDuration] = useState<number>(0);
  const [detectedHeight, setDetectedHeight] = useState<number | null>(null);
  const [hlsLevelCount, setHlsLevelCount] = useState<number>(0);
  const [selectedQualityUrl, setSelectedQualityUrl] = useState<string | null>(null);
  const [isEpisodesOpen, setIsEpisodesOpen] = useState(false);
  const [audioSubView, setAudioSubView] = useState<null | "tracks" | "style">(null);
  const [activeSubTrackIdx, setActiveSubTrackIdx] = useState<number>(-1);
  const defaultSubtitleStyle = useMemo(() => getDefaultSubtitleStyle(), []);
  const [subtitleStyle, setSubtitleStyle] = useState<SubtitleStylePrefs>(() => loadSubtitleStyle());

  const updateSubtitleStyle = useCallback(
    (updater: (prev: SubtitleStylePrefs) => SubtitleStylePrefs) => {
      setSubtitleStyle((prev) => {
        const next = updater(prev);
        try {
          window.localStorage?.setItem(
            SUBTITLE_STYLE_STORAGE_KEY,
            JSON.stringify({ ...next, customized: true })
          );
        } catch {
          // Ignore storage errors
        }
        return next;
      });
    },
    []
  );

  const resetSubtitleStyle = useCallback(() => {
    setSubtitleStyle(defaultSubtitleStyle);
    try {
      window.localStorage?.removeItem(SUBTITLE_STYLE_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }, [defaultSubtitleStyle]);
  const [isSeasonMenuOpen, setIsSeasonMenuOpen] = useState(false);
  const [activeEpChunkIdx, setActiveEpChunkIdx] = useState(0);
  const [expandedDrawerEp, setExpandedDrawerEp] = useState<number | null>(episodeNumber ?? null);
  const [isDesktopEpisodesMode, setIsDesktopEpisodesMode] = useState<boolean>(() => {
    if (typeof window === "undefined" || Capacitor.isNativePlatform()) return false;
    return window.matchMedia("(min-width: 768px) and (min-height: 521px) and (pointer: fine)").matches;
  });
  const episodesDrawerRef = useRef<HTMLDivElement | null>(null);
  const audioSubDrawerRef = useRef<HTMLDivElement | null>(null);
  const episodesRowRef = useRef<HTMLDivElement | null>(null);
  const activeDrawerEpRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (isNativeApp || typeof window === "undefined" || typeof window.matchMedia !== "function") {
      setIsDesktopEpisodesMode(false);
      return;
    }
    const mq = window.matchMedia("(min-width: 768px) and (min-height: 521px) and (pointer: fine)");
    const sync = () => setIsDesktopEpisodesMode(mq.matches);
    sync();
    mq.addEventListener?.("change", sync);
    return () => mq.removeEventListener?.("change", sync);
  }, [isNativeApp]);
  const [isPaused, setIsPaused] = useState(false);
  const [hasStartedPlayback, setHasStartedPlayback] = useState(false);
  const [showPauseOverlay, setShowPauseOverlay] = useState(false);
  const pauseIdleTimerRef = useRef<number | null>(null);
  const [playbackError, setPlaybackError] = useState<string | null>(null);

  const clearPauseIdleTimer = useCallback(() => {
    if (pauseIdleTimerRef.current !== null) {
      window.clearTimeout(pauseIdleTimerRef.current);
      pauseIdleTimerRef.current = null;
    }
  }, []);

  const schedulePauseOverlay = useCallback(
    (delayMs = PAUSE_OVERLAY_IDLE_MS) => {
      clearPauseIdleTimer();
      pauseIdleTimerRef.current = window.setTimeout(() => {
        const menuOpen = Boolean(
          playerRef.current?.el?.querySelector(".vds-menu-items[data-open]") ||
            document.querySelector(".vds-settings-menu-items[data-open]")
        );
        if (menuOpen) {
          schedulePauseOverlay(PAUSE_OVERLAY_IDLE_MS);
          return;
        }
        setShowPauseOverlay(true);
      }, delayMs);
    },
    [clearPauseIdleTimer]
  );

  useEffect(() => {
    setIsEpisodesOpen(false);
    setIsSeasonMenuOpen(false);
    setAudioSubView(null);
  }, [episodeNumber]);

  const getPlayerSubtitleTracks = useCallback(() => {
    const player = playerRef.current;
    if (!player?.textTracks) return [] as Array<{ track: any; label: string; lang: string }>;
    try {
      return Array.from(player.textTracks as Iterable<any>)
        .filter((t) => t && t.kind !== "chapters" && t.kind !== "metadata")
        .map((t, idx) => ({
          track: t,
          label: (t.label || t.language || `Subtitle ${idx + 1}`).trim(),
          lang: (t.language || "").trim(),
        }));
    } catch {
      return [];
    }
  }, []);

  const syncActiveSubTrackIndex = useCallback(() => {
    const list = getPlayerSubtitleTracks();
    const showingIdx = list.findIndex((item) => item.track.mode === "showing");
    setActiveSubTrackIdx(showingIdx);
  }, [getPlayerSubtitleTracks]);

  const handleSelectSubtitleTrack = useCallback(
    (targetIdx: number) => {
      const list = getPlayerSubtitleTracks();
      list.forEach((item, idx) => {
        try {
          item.track.mode = idx === targetIdx ? "showing" : "hidden";
        } catch {
          // Ignore readonly track errors
        }
      });
      setActiveSubTrackIdx(targetIdx);
    },
    [getPlayerSubtitleTracks]
  );

  useEffect(() => {
    if (!audioSubView) return;
    syncActiveSubTrackIndex();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (audioSubView === "style") {
          setAudioSubView("tracks");
        } else {
          setAudioSubView(null);
        }
        e.stopPropagation();
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (!isDesktopEpisodesMode) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (audioSubDrawerRef.current?.contains(target)) return;
      if (target.closest('[data-av-audiosub-toggle="true"]')) return;
      setAudioSubView(null);
    };
    window.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [audioSubView, syncActiveSubTrackIndex, isDesktopEpisodesMode]);

  const audioOptions = useMemo(() => {
    const curCat = (category || "SUB").toUpperCase();
    const servers = availableServers || [];
    const subIdx = servers.findIndex((s) => (s.category || "SUB").toUpperCase() !== "DUB");
    const dubIdx = servers.findIndex((s) => (s.category || "SUB").toUpperCase() === "DUB");
    const opts: Array<{ key: string; label: string; active: boolean; onSelect: () => void }> = [];

    if (subIdx !== -1 || curCat !== "DUB") {
      opts.push({
        key: "sub",
        label: "Japanese [Original]",
        active: curCat !== "DUB",
        onSelect: () => {
          if (curCat === "DUB" && subIdx !== -1 && onSelectServer) {
            onSelectServer(subIdx);
          }
        },
      });
    }
    if (dubIdx !== -1 || curCat === "DUB") {
      opts.push({
        key: "dub",
        label: "English",
        active: curCat === "DUB",
        onSelect: () => {
          if (curCat !== "DUB" && dubIdx !== -1 && onSelectServer) {
            onSelectServer(dubIdx);
          }
        },
      });
    }
    return opts;
  }, [category, availableServers, onSelectServer]);

  const episodeChunks = useMemo(() => {
    if (!episodes || episodes.length === 0) return null;
    if (episodeArcs && episodeArcs.length > 0) {
      return episodeArcs
        .map((arc) => ({
          label: arc.label,
          start: arc.start,
          end: arc.end,
          items: episodes.filter(
            (ep) => ep.episode_number >= arc.start && ep.episode_number <= arc.end
          ),
        }))
        .filter((c) => c.items.length > 0);
    }
    if (episodes.length <= 50) return null;
    const chunks: Array<{ label: string; start: number; end: number; items: PlayerEpisodeItem[] }> = [];
    for (let i = 0; i < episodes.length; i += 50) {
      const slice = episodes.slice(i, i + 50);
      const start = slice[0].episode_number;
      const end = slice[slice.length - 1].episode_number;
      chunks.push({ label: `Episodes ${start}–${end}`, start, end, items: slice });
    }
    return chunks;
  }, [episodes, episodeArcs]);

  useEffect(() => {
    if (!episodeChunks || episodeNumber == null) return;
    const idx = episodeChunks.findIndex((c) => episodeNumber >= c.start && episodeNumber <= c.end);
    if (idx !== -1) setActiveEpChunkIdx(idx);
  }, [episodeChunks, episodeNumber]);

  const visibleOverlayEpisodes = useMemo(() => {
    if (!episodes || episodes.length === 0) return [];
    if (episodeChunks && episodeChunks[activeEpChunkIdx]) {
      return episodeChunks[activeEpChunkIdx].items;
    }
    return episodes;
  }, [episodes, episodeChunks, activeEpChunkIdx]);

  const formattedDurationLabel = useMemo(() => {
    if (!episodeDuration) return "24m";
    const match = episodeDuration.match(/(\d+)\s*(?:min|m)/i);
    if (match) return `${match[1]}m`;
    const hrMatch = episodeDuration.match(/(\d+)\s*hr/i);
    if (hrMatch) return `${hrMatch[1]}h`;
    return episodeDuration.trim() || "24m";
  }, [episodeDuration]);

  const useArcSwitcher = Boolean(episodeArcs && episodeArcs.length > 0 && episodeChunks && episodeChunks.length > 0);

  const currentSeasonLabel = useMemo(() => {
    if (useArcSwitcher && episodeChunks && episodeChunks[activeEpChunkIdx]) {
      return episodeChunks[activeEpChunkIdx].label;
    }
    if (seasons && seasons.length > 0) {
      const cur = seasons.find((s) => s.is_current) || seasons[0];
      if (cur?.label) return cur.label;
    }
    if (episodeChunks && episodeChunks[activeEpChunkIdx]) {
      return episodeChunks[activeEpChunkIdx].label;
    }
    return animeTitle || title.split(/\s+[—–-]\s+Episode\s+\d+/i)[0]?.trim() || title;
  }, [useArcSwitcher, seasons, episodeChunks, activeEpChunkIdx, animeTitle, title]);

  useEffect(() => {
    if (!isEpisodesOpen) {
      setIsSeasonMenuOpen(false);
      return;
    }
    setExpandedDrawerEp(episodeNumber ?? null);
    const raf = window.requestAnimationFrame(() => {
      activeDrawerEpRef.current?.scrollIntoView({
        inline: "center",
        block: "nearest",
        behavior: "instant" as ScrollBehavior,
      });
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (isSeasonMenuOpen) {
          setIsSeasonMenuOpen(false);
        } else {
          setIsEpisodesOpen(false);
        }
        e.stopPropagation();
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (!isDesktopEpisodesMode) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (episodesDrawerRef.current?.contains(target)) return;
      if (target.closest('[data-av-episodes-toggle="true"]')) return;
      setIsEpisodesOpen(false);
    };
    window.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [isEpisodesOpen, isSeasonMenuOpen, isDesktopEpisodesMode]);

  const scrollEpisodesRow = useCallback((dir: "left" | "right") => {
    const el = episodesRowRef.current;
    if (!el) return;
    const step = Math.max(280, Math.round(el.clientWidth * 0.72));
    el.scrollBy({ left: dir === "left" ? -step : step, behavior: "smooth" });
  }, []);
  const [refinedSkips, setRefinedSkips] = useState<SkipInterval[]>(() =>
    applySafeSkipBaseline(skips, episodeNumber)
  );
  const [sliderEl, setSliderEl] = useState<HTMLElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [iosLandscapeFs, setIosLandscapeFs] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [unlockStep, setUnlockStep] = useState<"hidden" | "prompt" | "confirm">("hidden");
  const [videoFit, setVideoFit] = useState<"contain" | "widescreen" | "cover">("contain");
  const [isClassic43, setIsClassic43] = useState(false);
  const [brightness, setBrightness] = useState(1);
  const [gestureHud, setGestureHud] = useState<{
    text: string;
    kind: "seek" | "brightness" | "volume" | "fit";
    value?: number;
  } | null>(null);
  const [seekRipple, setSeekRipple] = useState<{
    side: "left" | "right";
    seconds: number;
    seq: number;
  } | null>(null);
  const [seekKick, setSeekKick] = useState<{
    side: "left" | "right";
    seq: number;
  } | null>(null);

  const unlockTimerRef = useRef<number | null>(null);
  const hudTimerRef = useRef<number | null>(null);
  const seekRippleTimerRef = useRef<number | null>(null);
  const seekKickTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ time: number; side: "left" | "right" | "center" } | null>(null);
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const pinchStartDistanceRef = useRef<number | null>(null);
  const pinchActionRef = useRef<"contain" | "cover" | null>(null);
  const pinchCooldownUntilRef = useRef<number>(0);
  const swipeRef = useRef<{
    startX: number;
    startY: number;
    side: "left" | "right";
    startVal: number;
    active: boolean;
  } | null>(null);

  const getNativeBridge = () =>
    (
      window as Window & {
        AniVerseNative?: {
          enterFullscreenLandscape?: () => void;
          exitFullscreenPortrait?: () => void;
          setPlayerLocked?: (locked: boolean) => void;
          setVideoPlaying?: (playing: boolean) => void;
          enterPictureInPicture?: () => void;
        };
      }
    ).AniVerseNative;

  const scheduleUnlockAutoHide = useCallback(() => {
    if (unlockTimerRef.current) window.clearTimeout(unlockTimerRef.current);
    unlockTimerRef.current = window.setTimeout(() => {
      setUnlockStep("hidden");
      unlockTimerRef.current = null;
    }, 3000);
  }, []);

  const showUnlockPrompt = useCallback(() => {
    setUnlockStep("prompt");
    scheduleUnlockAutoHide();
  }, [scheduleUnlockAutoHide]);

  const showUnlockConfirm = useCallback(() => {
    setUnlockStep("confirm");
    scheduleUnlockAutoHide();
  }, [scheduleUnlockAutoHide]);

  const lockScreen = useCallback(() => {
    setIsEpisodesOpen(false);
    setAudioSubView(null);
    setIsLocked(true);
    setUnlockStep("prompt");
    scheduleUnlockAutoHide();
  }, [scheduleUnlockAutoHide]);

  const showHud = useCallback(
    (text: string, kind: "seek" | "brightness" | "volume" | "fit", value?: number) => {
      setGestureHud({ text, kind, value });
      if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
      hudTimerRef.current = window.setTimeout(() => {
        setGestureHud(null);
      }, 950);
    },
    []
  );

  const triggerSeekFeedback = useCallback((delta: number) => {
    const side: "left" | "right" = delta < 0 ? "left" : "right";
    const absDelta = Math.abs(delta);

    setSeekRipple((prev) => ({
      side,
      seconds: prev && prev.side === side ? prev.seconds + absDelta : absDelta,
      seq: (prev?.seq ?? 0) + 1,
    }));
    setSeekKick((prev) => ({
      side,
      seq: (prev?.seq ?? 0) + 1,
    }));

    if (seekRippleTimerRef.current) window.clearTimeout(seekRippleTimerRef.current);
    seekRippleTimerRef.current = window.setTimeout(() => {
      setSeekRipple(null);
      seekRippleTimerRef.current = null;
    }, 850);

    if (seekKickTimerRef.current) window.clearTimeout(seekKickTimerRef.current);
    seekKickTimerRef.current = window.setTimeout(() => {
      setSeekKick(null);
      seekKickTimerRef.current = null;
    }, 360);
  }, []);

  const seekBySeconds = useCallback(
    (delta: number) => {
      const player = playerRef.current;
      if (!player) return;
      const dur = Number(player.duration || duration || 0);
      const cur = Number(player.currentTime || 0);
      const target =
        dur > 0
          ? Math.max(0, Math.min(dur - 0.5, cur + delta))
          : Math.max(0, cur + delta);
      player.currentTime = target;
      triggerSeekFeedback(delta);
    },
    [duration, triggerSeekFeedback]
  );

  useEffect(() => {
    getNativeBridge()?.setPlayerLocked?.(isLocked);
    if (!isLocked) {
      setUnlockStep("hidden");
      if (unlockTimerRef.current) {
        window.clearTimeout(unlockTimerRef.current);
        unlockTimerRef.current = null;
      }
    }
  }, [isLocked]);

  useEffect(() => {
    const onExitFs = () => {
      playerRef.current?.exitFullscreen?.().catch?.(() => {});
    };
    const onPipChange = (e: Event) => {
      const active = Boolean((e as CustomEvent<{ active?: boolean }>).detail?.active);
      document.documentElement.classList.toggle("aniverse-pip", active);
      if (active) {
        // Ensure playback keeps running smoothly inside the PiP mini-player
        void playerRef.current?.play?.().catch?.(() => {});
      }
    };
    const onPipDismissed = () => {
      document.documentElement.classList.remove("aniverse-pip");
      void playerRef.current?.pause?.().catch?.(() => {});
    };
    window.addEventListener("aniverse:exit-fullscreen", onExitFs);
    window.addEventListener("aniverse:pip-change", onPipChange);
    window.addEventListener("aniverse:pip-dismissed", onPipDismissed);
    return () => {
      window.removeEventListener("aniverse:exit-fullscreen", onExitFs);
      window.removeEventListener("aniverse:pip-change", onPipChange);
      window.removeEventListener("aniverse:pip-dismissed", onPipDismissed);
      document.documentElement.classList.remove("aniverse-pip");
      document.documentElement.classList.remove("aniverse-ios-landscape-fs");
      if (unlockTimerRef.current) window.clearTimeout(unlockTimerRef.current);
      if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
      if (seekRippleTimerRef.current) window.clearTimeout(seekRippleTimerRef.current);
      if (seekKickTimerRef.current) window.clearTimeout(seekKickTimerRef.current);
      getNativeBridge()?.setVideoPlaying?.(false);
      getNativeBridge()?.exitFullscreenPortrait?.();
    };
  }, []);

  const handleFullscreenChange = useCallback((fs: boolean) => {
    setIsFullscreen(fs);
    if (fs && isNativeApp) {
      setVideoFit((prev) => (isClassic43 ? "widescreen" : prev === "contain" ? "cover" : prev));
      if (isIosApp) {
        void ScreenOrientation.lock({ orientation: "landscape" }).catch((error: unknown) => {
          console.error("Could not lock iOS orientation for fullscreen playback.", error);
        });
      } else {
        getNativeBridge()?.enterFullscreenLandscape?.();
      }
    } else if (fs && !isNativeApp) {
      const orientationApi = (
        window.screen as Screen & {
          orientation?: ScreenOrientation & {
            lock?: (o: string) => Promise<void>;
            unlock?: () => void;
          };
        }
      )?.orientation;

      if (typeof orientationApi?.lock === "function" && !isIosBrowser) {
        void orientationApi.lock("landscape").catch(() => {
          // Ignore browsers that block orientation lock outside user gestures
        });
      } else if (isIosBrowser) {
        setIosLandscapeFs(true);
        document.documentElement.classList.add("aniverse-ios-landscape-fs");
      }
    } else if (!fs) {
      setIsLocked(false);
      setIosLandscapeFs(false);
      document.documentElement.classList.remove("aniverse-ios-landscape-fs");
      if (isNativeApp) {
        if (isIosApp) {
          void ScreenOrientation.unlock().catch((error: unknown) => {
            console.error("Could not unlock iOS orientation after fullscreen playback.", error);
          });
        } else {
          getNativeBridge()?.exitFullscreenPortrait?.();
        }
      } else {
        try {
          (
            window.screen as Screen & {
              orientation?: ScreenOrientation & { unlock?: () => void };
            }
          )?.orientation?.unlock?.();
        } catch {
          // Ignore browsers without orientation unlock
        }
      }
    }
  }, [isIosApp, isIosBrowser, isNativeApp]);

  useEffect(() => {
    const syncNativeFs = () => {
      const fsEl =
        document.fullscreenElement ||
        (document as Document & { webkitFullscreenElement?: Element | null })
          .webkitFullscreenElement ||
        null;
      const playerEl = playerRef.current?.el as HTMLElement | null;
      if (fsEl && playerEl && (fsEl === playerEl || playerEl.contains(fsEl))) {
        setIsFullscreen(true);
      } else if (!fsEl && !iosLandscapeFs) {
        setIsFullscreen(false);
      }
    };
    document.addEventListener("fullscreenchange", syncNativeFs);
    document.addEventListener("webkitfullscreenchange", syncNativeFs);
    return () => {
      document.removeEventListener("fullscreenchange", syncNativeFs);
      document.removeEventListener("webkitfullscreenchange", syncNativeFs);
    };
  }, [iosLandscapeFs]);

  // Native non-passive capture listeners for 2-finger pinch-to-Fill/Fit so mobile browsers
  // never treat pinch as a native "exit fullscreen" or back-navigation gesture.
  useEffect(() => {
    const el = playerContainerRef.current;
    if (!el || isLocked || (!isFullscreen && !isNativeApp)) return;

    const onTouchStartNative = (e: TouchEvent) => {
      if (e.touches.length < 2) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("button, a, input, [role='slider'], .vds-menu")) return;

      if (e.cancelable) e.preventDefault();
      e.stopPropagation();

      const [first, second] = [e.touches[0], e.touches[1]];
      pinchStartDistanceRef.current = Math.hypot(
        first.clientX - second.clientX,
        first.clientY - second.clientY
      );
      pinchActionRef.current = null;
      swipeRef.current = null;
      lastTapRef.current = null;
    };

    const onTouchMoveNative = (e: TouchEvent) => {
      if (pinchStartDistanceRef.current === null) return;

      if (e.cancelable) e.preventDefault();
      e.stopPropagation();

      if (e.touches.length < 2) return;

      const [first, second] = [e.touches[0], e.touches[1]];
      const distance = Math.hypot(
        first.clientX - second.clientX,
        first.clientY - second.clientY
      );
      const initialDistance = pinchStartDistanceRef.current;
      const nextFit =
        distance > initialDistance * 1.12
          ? "cover"
          : isFullscreen && distance < initialDistance * 0.88
            ? "contain"
            : null;
      if (nextFit && pinchActionRef.current !== nextFit) {
        pinchActionRef.current = nextFit;
        if (isFullscreen || nextFit === "cover") setVideoFit(nextFit);
        showHud(nextFit === "cover" ? "Fill screen" : "Fit video", "fit");
      }
    };

    const finishPinch = (e: TouchEvent) => {
      if (pinchStartDistanceRef.current === null) return;

      if (e.cancelable) e.preventDefault();
      e.stopPropagation();

      if (e.touches.length === 0) {
        const pinchAction = pinchActionRef.current;
        pinchStartDistanceRef.current = null;
        pinchActionRef.current = null;
        swipeRef.current = null;
        lastTapRef.current = null;
        pinchCooldownUntilRef.current = Date.now() + 400;

        if (isNativeApp && !isFullscreen && pinchAction === "cover") {
          setVideoFit("cover");
          const player = playerRef.current;
          if (typeof player?.enterFullscreen === "function") {
            void player.enterFullscreen("prefer-media", e).catch((error: unknown) => {
              console.error("Could not enter fullscreen from the pinch gesture.", error);
            });
          }
        }
      }
    };

    const opts: AddEventListenerOptions = { passive: false, capture: true };
    el.addEventListener("touchstart", onTouchStartNative, opts);
    el.addEventListener("touchmove", onTouchMoveNative, opts);
    el.addEventListener("touchend", finishPinch, opts);
    el.addEventListener("touchcancel", finishPinch, opts);

    return () => {
      el.removeEventListener("touchstart", onTouchStartNative, opts);
      el.removeEventListener("touchmove", onTouchMoveNative, opts);
      el.removeEventListener("touchend", finishPinch, opts);
      el.removeEventListener("touchcancel", finishPinch, opts);
    };
  }, [isFullscreen, isNativeApp, isLocked, showHud]);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (isLocked) return;
    if (pinchStartDistanceRef.current !== null || Date.now() < pinchCooldownUntilRef.current) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, a, input, [role='slider'], .vds-menu")) return;
    if (e.touches.length !== 1) return;

    const touch = e.touches[0];
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (touch.clientX - rect.left) / Math.max(1, rect.width);
    const side: "left" | "right" = relX < 0.5 ? "left" : "right";
    swipeRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      side,
      startVal: side === "left" ? brightness : Number(playerRef.current?.volume ?? 1),
      active: false,
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (isLocked) return;
    if (pinchStartDistanceRef.current !== null || Date.now() < pinchCooldownUntilRef.current) return;
    if (!isFullscreen || !swipeRef.current || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = touch.clientX - swipeRef.current.startX;
    const dy = swipeRef.current.startY - touch.clientY;
    if (!swipeRef.current.active) {
      if (Math.abs(dy) > 18 && Math.abs(dy) > Math.abs(dx) * 1.4) {
        swipeRef.current.active = true;
      } else {
        return;
      }
    }
    const delta = dy / 200;
    if (swipeRef.current.side === "left") {
      const next = Math.min(1, Math.max(0.25, swipeRef.current.startVal + delta));
      setBrightness(next);
      const level = Math.max(0, Math.min(1, (next - 0.25) / 0.75));
      showHud(`${Math.round(level * 100)}%`, "brightness", level);
    } else if (playerRef.current) {
      const next = Math.min(1, Math.max(0, swipeRef.current.startVal + delta));
      playerRef.current.volume = next;
      if (next > 0 && playerRef.current.muted) playerRef.current.muted = false;
      showHud(`${Math.round(next * 100)}%`, "volume", next);
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (pinchStartDistanceRef.current !== null || Date.now() < pinchCooldownUntilRef.current) return;
    if (isLocked) return;
    const wasSwipe = swipeRef.current?.active;
    swipeRef.current = null;
    if (wasSwipe) return;

    const target = e.target as HTMLElement | null;
    if (target?.closest("button, a, input, [role='slider'], .vds-menu")) return;

    const touch = e.changedTouches[0];
    if (!touch) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (touch.clientX - rect.left) / Math.max(1, rect.width);
    const tapSide: "left" | "right" | "center" =
      relX < 0.34 ? "left" : relX > 0.66 ? "right" : "center";
    const now = Date.now();
    const prev = lastTapRef.current;

    if (prev && prev.side === tapSide && tapSide !== "center" && now - prev.time < 280) {
      lastTapRef.current = null;
      const delta = tapSide === "left" ? -10 : 10;
      seekBySeconds(delta);
    } else {
      lastTapRef.current = { time: now, side: tapSide };
    }
  };

  const effectiveStartTime =
    resumeOverrideRef.current !== null ? resumeOverrideRef.current : initialTime;

  const activeSrc = isLoadingStream || !src ? "" : src;
  const effectiveSrc = selectedQualityUrl || activeSrc;

  // Clear error and per-source state whenever the stream URL changes (without unmounting <MediaPlayer>)
  useEffect(() => {
    setPlaybackError(null);
    recoveryAttemptsRef.current = 0;
    lastRecoveryAtTimeRef.current = 0;
    resumeOverrideRef.current = null;
    lastPlaybackTimeRef.current = initialTime > 0 ? initialTime : 0;
    hlsInstanceRef.current = null;
    autoSkippedRef.current = new Set();
    hasSeekedInitialRef.current = false;
    setActiveSkip(null);
    setDuration(0);
    setDetectedHeight(null);
    setHlsLevelCount(0);
    setSelectedQualityUrl(null);
    if (src) {
      shouldAutoPlayOnLoadRef.current = true;
    }
    if (recoveryTimerRef.current) {
      window.clearTimeout(recoveryTimerRef.current);
      recoveryTimerRef.current = null;
    }
  }, [src]);

  useEffect(() => {
    return () => {
      if (recoveryTimerRef.current) {
        window.clearTimeout(recoveryTimerRef.current);
      }
    };
  }, []);

  const handleProviderChange = useCallback((provider: MediaProviderAdapter | null) => {
    if (isHLSProvider(provider)) {
      // Pass bundled Hls constructor synchronously so setup() + autoPlay never race an async script load
      provider.library = Hls;
      provider.config = {
        loader: createResilientHlsLoader(),
        // Always start at highest quality (1080p) on both desktop & mobile instead of
        // hls.js's 500 Kbps default estimate; ABR still steps down automatically if real
        // internet bandwidth drops. Never cap 1080p to mobile CSS viewport width.
        capLevelToPlayerSize: false,
        abrEwmaDefaultEstimate: 6_000_000,
        abrBandWidthFactor: 0.95,
        abrBandWidthUpFactor: 0.85,
        maxBufferLength: 60,
        maxMaxBufferLength: 180,
        backBufferLength: 60,
        maxBufferHole: 0.5,
        nudgeOffset: 0.2,
        nudgeMaxRetry: 10,
        manifestLoadingTimeOut: 15000,
        manifestLoadingMaxRetry: 3,
        manifestLoadingRetryDelay: 800,
        levelLoadingTimeOut: 15000,
        levelLoadingMaxRetry: 3,
        levelLoadingRetryDelay: 800,
        fragLoadingTimeOut: 20000,
        fragLoadingMaxRetry: 4,
        fragLoadingRetryDelay: 800,
        fragLoadingMaxRetryTimeout: 4000,
        startFragPrefetch: true,
      };
      provider.onInstance((hls) => {
        hlsInstanceRef.current = hls;
        hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
          const levels = data?.levels || [];
          const heights = Array.from(
            new Set(
              levels
                .map((lvl: any) => Number(lvl?.height))
                .filter((h: number) => Number.isFinite(h) && h > 0)
            )
          ).sort((a, b) => a - b);

          // Force initial startLevel to highest available resolution (e.g. 1080p) while
          // leaving ABR auto-adaptation enabled if the user's connection slows down.
          if (levels.length > 1) {
            let bestIdx = 0;
            for (let i = 1; i < levels.length; i++) {
              const curH = Number(levels[i]?.height) || 0;
              const bestH = Number(levels[bestIdx]?.height) || 0;
              const curB = Number(levels[i]?.bitrate) || 0;
              const bestB = Number(levels[bestIdx]?.bitrate) || 0;
              if (curH > bestH || (curH === bestH && curB > bestB)) {
                bestIdx = i;
              }
            }
            hls.startLevel = bestIdx;
          }

          if (heights.length > 0) {
            setHlsLevelCount(heights.length);
            setDetectedHeight(heights[heights.length - 1]);
            onQualitiesDetectedRef.current?.(heights);
          }
        });
        hls.on(Hls.Events.LEVEL_SWITCHED, (_event, data) => {
          const h = Number(hls.levels?.[data.level]?.height);
          if (Number.isFinite(h) && h > 0) {
            setDetectedHeight(h);
          }
        });
      });
    } else {
      hlsInstanceRef.current = null;
    }
  }, []);

  const attemptRecovery = useCallback(() => {
    const resumeAt = lastPlaybackTimeRef.current;
    const targetTime = Math.max(0, resumeAt - 0.5);
    setPlaybackError(null);

    if (type === "hls" && hlsInstanceRef.current) {
      const hls = hlsInstanceRef.current;
      try {
        hls.recoverMediaError();
      } catch {
        hls.startLoad(Math.floor(targetTime));
      }
      playerRef.current?.play?.()?.catch?.(() => {});
      return;
    }

    // Direct MP4 native video recovery:
    // Nudge currentTime and resume without unmounting or resetting src
    const videoEl =
      (playerRef.current?.el?.querySelector("video") as HTMLVideoElement | null) ||
      (playerRef.current?.provider?.video as HTMLVideoElement | null);

    if (videoEl) {
      try {
        videoEl.currentTime = targetTime;
        const playPromise = videoEl.play();
        if (playPromise) {
          playPromise.catch(() => {
            try {
              videoEl.load();
              videoEl.currentTime = targetTime;
              videoEl.play().catch(() => {});
            } catch {}
          });
        }
      } catch {
        try {
          videoEl.load();
          videoEl.currentTime = targetTime;
          videoEl.play().catch(() => {});
        } catch {}
      }
    }
  }, [type]);

  const handleMediaError = (event: any) => {
    // Ignore transient abort events while switching episodes
    if (!activeSrc || isLoadingStream) return;

    const errorMsg = event?.detail?.message || "Stream loading error";
    const resumeAt = lastPlaybackTimeRef.current;

    // Auto-recover silently mid-episode (e.g. TCP reset, Apache 5s keepalive timeout, or segment hiccup)
    if (resumeAt > 3 && recoveryAttemptsRef.current < 6) {
      recoveryAttemptsRef.current += 1;
      lastRecoveryAtTimeRef.current = resumeAt;
      const attempt = recoveryAttemptsRef.current;

      console.warn(
        `[VideoPlayer] Mid-stream hiccup at ${Math.round(resumeAt)}s (attempt ${attempt}/6), auto-recovering:`,
        errorMsg
      );

      if (recoveryTimerRef.current) {
        window.clearTimeout(recoveryTimerRef.current);
      }

      recoveryTimerRef.current = window.setTimeout(() => {
        attemptRecovery();
      }, 350 * Math.min(attempt, 3));

      return;
    }

    // Only report error to parent (for automatic server failover) if the stream failed at the start
    if (resumeAt <= 3) {
      console.warn("[VideoPlayer] Initial stream load failed:", errorMsg, src);
      setPlaybackError(errorMsg);
      onError?.(event);
    } else {
      // If mid-stream and auto-recovery exhausted (e.g. user temporarily lost internet connection):
      // Keep player intact and show an in-place "Resume Playback" button at the exact second
      console.warn("[VideoPlayer] Stream paused mid-episode:", errorMsg);
      setPlaybackError("Playback paused due to a network connection drop.");
    }
  };

  // Keep refinedSkips in sync with props as baseline (applying episode-1 recap & positional safety bounds)
  useEffect(() => {
    setRefinedSkips(applySafeSkipBaseline(skips, episodeNumber, duration));
  }, [skips, episodeNumber, duration]);

  // Attempt to refine skip times to frame-accurate timestamps using dialogue subtitle cues
  useEffect(() => {
    let cancelled = false;
    const engSub =
      subtitles.find(
        (s) =>
          (s.lang === "en" || /english/i.test(s.label)) &&
          !/signs\s*&?\s*songs/i.test(s.label || "")
      ) ||
      subtitles.find((s) => s.lang === "en" || /english/i.test(s.label)) ||
      subtitles[0];

    if (!engSub?.url) {
      setRefinedSkips(applySafeSkipBaseline(skips, episodeNumber, duration));
      return;
    }

    fetch(engSub.url)
      .then((res) => (res.ok ? res.text() : ""))
      .then((text) => {
        if (cancelled || !text) return;
        const cues = parseCues(text);
        if (cues.length > 0) {
          const accurate = refineSkips(skips, cues, duration, episodeNumber);
          setRefinedSkips(accurate);
        }
      })
      .catch(() => {
        // Fall back to baseline skips if subtitle fetch fails
      });

    return () => {
      cancelled = true;
    };
  }, [subtitles, skips, duration, episodeNumber]);

  // Reset skip dismissal & countdown state whenever switching episode or stream
  useEffect(() => {
    dismissedSkipRef.current.clear();
    autoSkippedRef.current.clear();
    setSkipCountdown(null);
    setActiveSkip(null);
  }, [effectiveSrc, episodeNumber]);

  // Keep activeSkip synced immediately whenever refinedSkips updates (even while paused inside the OP/ED)
  useEffect(() => {
    const player = playerRef.current;
    if (!player || !activeSrc || isLoadingStream) {
      setActiveSkip(null);
      return;
    }
    const t = Number(player.currentTime) || 0;
    const current =
      refinedSkips.find(
        (s) =>
          t >= s.start &&
          t < s.end - 0.5 &&
          !dismissedSkipRef.current.has(`${s.type}:${s.start}`)
      ) || null;
    setActiveSkip(current);
  }, [refinedSkips, activeSrc, isLoadingStream]);

  // Locate the Vidstack seekbar element in the player DOM to mount yellow skip lines
  useEffect(() => {
    const locateSlider = () => {
      const root = playerRef.current?.el || playerRef.current;
      const el = root?.querySelector?.(".vds-time-slider");
      if (el && el !== sliderEl) {
        setSliderEl(el as HTMLElement);
      }
    };
    locateSlider();
    const timer = setInterval(locateSlider, 800);
    return () => clearInterval(timer);
  }, [sliderEl]);

  // Strictly restrict seekbar clicks, taps, and drags to the visible timeline track itself.
  // Prevents empty space above/below the bar or hovering/sliding from outside from seeking.
  useEffect(() => {
    if (!sliderEl) return;

    let isTrackDragActive = false;

    const isPointOnTrack = (
      clientX: number,
      clientY: number,
      target: EventTarget | null,
      isTouch: boolean
    ): boolean => {
      const targetEl = target instanceof HTMLElement ? target : null;
      if (targetEl?.closest(".vds-slider-preview, .vds-slider-thumbnail, .vds-slider-value")) {
        return false;
      }
      const trackEl =
        (sliderEl.querySelector(".vds-slider-chapters") as HTMLElement | null) ||
        (sliderEl.querySelector(".vds-slider-track") as HTMLElement | null) ||
        sliderEl;
      const rect = trackEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      const verticalPad = isTouch ? 11 : 8;
      const horizontalPad = 8;
      return (
        clientX >= rect.left - horizontalPad &&
        clientX <= rect.right + horizontalPad &&
        clientY >= rect.top - verticalPad &&
        clientY <= rect.bottom + verticalPad
      );
    };

    const onPointerDown = (e: PointerEvent) => {
      const isTouch = e.pointerType === "touch";
      if (!isPointOnTrack(e.clientX, e.clientY, e.target, isTouch)) {
        isTrackDragActive = false;
        e.stopImmediatePropagation();
        if (e.cancelable) e.preventDefault();
        return;
      }
      isTrackDragActive = true;
    };

    const onPointerMove = (e: PointerEvent) => {
      // Allow desktop hover preview when no mouse button is pressed; block off-track drags/slides.
      if (e.pointerType === "mouse" && e.buttons === 0) return;
      if (!isTrackDragActive) {
        e.stopImmediatePropagation();
        if (e.cancelable) e.preventDefault();
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      if (!isPointOnTrack(t.clientX, t.clientY, e.target, true)) {
        isTrackDragActive = false;
        e.stopImmediatePropagation();
        if (e.cancelable) e.preventDefault();
        return;
      }
      isTrackDragActive = true;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!isTrackDragActive) {
        e.stopImmediatePropagation();
        if (e.cancelable) e.preventDefault();
      }
    };

    const endDrag = () => {
      isTrackDragActive = false;
    };

    sliderEl.addEventListener("pointerdown", onPointerDown, true);
    sliderEl.addEventListener("pointermove", onPointerMove, true);
    sliderEl.addEventListener("touchstart", onTouchStart, { capture: true, passive: false });
    sliderEl.addEventListener("touchmove", onTouchMove, { capture: true, passive: false });
    window.addEventListener("pointerup", endDrag, true);
    window.addEventListener("pointercancel", endDrag, true);
    window.addEventListener("touchend", endDrag, true);
    window.addEventListener("touchcancel", endDrag, true);

    return () => {
      sliderEl.removeEventListener("pointerdown", onPointerDown, true);
      sliderEl.removeEventListener("pointermove", onPointerMove, true);
      sliderEl.removeEventListener("touchstart", onTouchStart, true);
      sliderEl.removeEventListener("touchmove", onTouchMove, true);
      window.removeEventListener("pointerup", endDrag, true);
      window.removeEventListener("pointercancel", endDrag, true);
      window.removeEventListener("touchend", endDrag, true);
      window.removeEventListener("touchcancel", endDrag, true);
    };
  }, [sliderEl]);

  // Generate WebVTT chapters so Vidstack renders chapter divisions & tooltips
  const chaptersUrl = useMemo(() => {
    if (!duration || refinedSkips.length === 0) return null;
    const vtt = buildChaptersVtt(refinedSkips, duration);
    if (!vtt) return null;
    const blob = new Blob([vtt], { type: "text/vtt" });
    return URL.createObjectURL(blob);
  }, [refinedSkips, duration]);

  useEffect(() => {
    return () => {
      if (chaptersUrl) {
        URL.revokeObjectURL(chaptersUrl);
      }
    };
  }, [chaptersUrl]);

  useEffect(() => {
    if (!autoSkipToast) return;
    const t = window.setTimeout(() => setAutoSkipToast(null), 2000);
    return () => window.clearTimeout(t);
  }, [autoSkipToast]);

  const isSubMode = category !== "DUB";

  // Find first English subtitle track index (or 0 as fallback)
  const defaultSubIndex = subtitles.findIndex(
    (s) => s.lang === "en" || /english/i.test(s.label)
  );
  const activeDefaultSubIndex = defaultSubIndex !== -1 ? defaultSubIndex : 0;

  const syncSubtitleTrackMode = () => {
    const player = playerRef.current;
    if (!player?.textTracks) return;

    try {
      const tracks = Array.from(player.textTracks as Iterable<any>);
      if (!tracks.length) return;

      if (!isSubMode) {
        // In DUB mode, keep subtitles hidden unless user turns them on manually
        for (const t of tracks) {
          if (t.mode === "showing") t.mode = "disabled";
        }
        return;
      }

      // In SUB mode, ensure an English subtitle track is actively showing
      const alreadyShowing = tracks.some((t) => t.mode === "showing");
      if (!alreadyShowing) {
        const engTrack =
          tracks.find(
            (t) =>
              t.language === "en" ||
              /english/i.test(t.label || "")
          ) || tracks[0];
        if (engTrack) {
          engTrack.mode = "showing";
        }
      }
    } catch {
      // Ignore track manipulation errors during initialization
    }
  };

  useEffect(() => {
    if (!activeSrc) return;
    const timer = window.setTimeout(syncSubtitleTrackMode, 400);
    return () => window.clearTimeout(timer);
  }, [activeSrc, category, subtitles]);

  // Imperatively seek to initial position as soon as player is ready
  const seekToInitialIfReady = () => {
    if (hasSeekedInitialRef.current) return;
    const player = playerRef.current;
    if (!player) return;

    if (!effectiveStartTime || effectiveStartTime <= 0) {
      hasSeekedInitialRef.current = true;
      return;
    }

    try {
      player.currentTime = effectiveStartTime;
      hasSeekedInitialRef.current = true;
    } catch {
      // player may still be initializing
    }
  };

  // If initialTime updates after mount (e.g. async history fetch or server switch), seek immediately
  useEffect(() => {
    if (activeSrc && effectiveStartTime > 0 && !hasSeekedInitialRef.current) {
      seekToInitialIfReady();
    }
  }, [activeSrc, effectiveStartTime]);

  // Seek to initial position, activate subtitles, and ensure playback starts on episode transitions
  const handleCanPlay = () => {
    if (!activeSrc) return;
    hasCanPlayRef.current = true;
    if (startupWatchdogRef.current) {
      window.clearTimeout(startupWatchdogRef.current);
      startupWatchdogRef.current = undefined;
    }
    seekToInitialIfReady();
    if (playerRef.current?.duration) {
      setDuration(playerRef.current.duration);
    }
    syncSubtitleTrackMode();
    if (shouldAutoPlayOnLoadRef.current) {
      shouldAutoPlayOnLoadRef.current = false;
      Promise.resolve(playerRef.current?.play?.()).catch(() => {});
    }
  };

  // Startup watchdog: if the active server stalls for >8.5s without producing a playable frame
  // and another server is available, automatically fail over instead of waiting 20-40s.
  const serverCount = availableServers?.length || 0;
  useEffect(() => {
    hasCanPlayRef.current = false;
    if (startupWatchdogRef.current) {
      window.clearTimeout(startupWatchdogRef.current);
      startupWatchdogRef.current = undefined;
    }
    if (!activeSrc || isLoadingStream || serverCount <= 1) return;

    startupWatchdogRef.current = window.setTimeout(() => {
      if (!hasCanPlayRef.current && lastPlaybackTimeRef.current <= 0.5) {
        console.warn("[VideoPlayer] Server startup exceeded 8.5s — triggering fast failover");
        onErrorRef.current?.({ detail: { message: "Server startup timed out" } });
      }
    }, 8500);

    return () => {
      if (startupWatchdogRef.current) {
        window.clearTimeout(startupWatchdogRef.current);
        startupWatchdogRef.current = undefined;
      }
    };
  }, [activeSrc, isLoadingStream, serverCount]);

  const handleLoadedMetadata = () => {
    if (!activeSrc) return;
    seekToInitialIfReady();
    if (playerRef.current?.duration) {
      setDuration(playerRef.current.duration);
    }
    if (type !== "hls") {
      const videoEl = playerRef.current?.el?.querySelector?.("video");
      const vh = Number(videoEl?.videoHeight);
      if (Number.isFinite(vh) && vh > 0) {
        setDetectedHeight(vh);
        onQualitiesDetectedRef.current?.([vh]);
      }
    }
  };

  const skipKey = (s: SkipInterval) => `${s.type}:${s.start}`;

  const seekPast = useCallback(
    (interval: SkipInterval) => {
      const player = playerRef.current;
      if (!player) return;
      const key = skipKey(interval);
      dismissedSkipRef.current.add(key);
      autoSkippedRef.current.add(key);
      const dur = Number(player.duration) || duration;
      // Intro: always leave a 5s safety buffer before the intro finishes so we never cut anime dialogue.
      // Outro/Recap: clamp so an outro running to the very end doesn't overshoot.
      const target =
        interval.type === "op"
          ? Math.max(interval.start + 15, interval.end - 5)
          : dur > 0
            ? Math.min(interval.end, dur - 0.25)
            : interval.end;
      player.currentTime = target;
      setActiveSkip(null);
      setSkipCountdown(null);
    },
    [duration]
  );

  // Start Netflix-style 10-second countdown when entering a skippable Outro (Next Ep) or Intro/Recap (when autoSkip is on)
  useEffect(() => {
    if (!activeSkip || !activeSrc || isLoadingStream) {
      setSkipCountdown(null);
      return;
    }
    const key = skipKey(activeSkip);
    if (dismissedSkipRef.current.has(key)) {
      setSkipCountdown(null);
      return;
    }
    let action: "skip" | "next" | null = null;
    if (activeSkip.type === "ed" && onNextEpisode && (autoNext || autoSkip)) {
      action = "next";
    } else if (
      autoSkip &&
      (activeSkip.type === "op" || activeSkip.type === "ed" || activeSkip.type === "recap")
    ) {
      action = "skip";
    }
    if (!action) {
      setSkipCountdown(null);
      return;
    }
    setSkipCountdown((prev) =>
      prev && prev.key === key && prev.action === action ? prev : { key, action, secondsLeft: 10 }
    );
  }, [activeSkip, activeSrc, isLoadingStream, autoNext, autoSkip, onNextEpisode]);

  // Tick the 10s countdown once per second while video is actively playing
  useEffect(() => {
    if (!skipCountdown || isPaused || isLoadingStream) return;
    const timer = window.setTimeout(() => {
      if (skipCountdown.secondsLeft <= 1) {
        if (skipCountdown.action === "next" && onNextEpisode) {
          dismissedSkipRef.current.add(skipCountdown.key);
          setSkipCountdown(null);
          setActiveSkip(null);
          onNextEpisode();
        } else if (skipCountdown.action === "skip" && activeSkip) {
          seekPast(activeSkip);
          setAutoSkipToast(
            activeSkip.type === "ed"
              ? "Outro skipped"
              : activeSkip.type === "recap"
                ? "Recap skipped"
                : "Intro skipped"
          );
        } else {
          setSkipCountdown(null);
        }
        return;
      }
      setSkipCountdown((prev) =>
        prev && prev.key === skipCountdown.key
          ? { ...prev, secondsLeft: prev.secondsLeft - 1 }
          : prev
      );
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [skipCountdown, isPaused, isLoadingStream, activeSkip, onNextEpisode, seekPast]);

  const handleTimeUpdate = () => {
    if (!playerRef.current || !activeSrc || isLoadingStream) return;
    const { currentTime, duration: currentDuration } = playerRef.current;
    if (currentDuration && currentDuration !== duration) {
      setDuration(currentDuration);
    }
    // If playback progressed past initial time, mark initial seek as completed
    if (currentTime > 0 && (!effectiveStartTime || currentTime >= effectiveStartTime - 1)) {
      hasSeekedInitialRef.current = true;
    }
    if (currentTime > 0) {
      lastPlaybackTimeRef.current = currentTime;
      // Once playback advances cleanly for 10+ seconds past a recovery point, reset the recovery counter
      if (
        recoveryAttemptsRef.current > 0 &&
        currentTime - lastRecoveryAtTimeRef.current >= 10
      ) {
        recoveryAttemptsRef.current = 0;
        resumeOverrideRef.current = null;
      }
    }
    if (currentTime && currentDuration && onProgress) {
      onProgress(currentTime, currentDuration);
    }

    // Allow re-skipping if the user explicitly seeks back before an interval's start
    for (const s of refinedSkips) {
      const k = skipKey(s);
      if (currentTime < s.start - 2 && dismissedSkipRef.current.has(k)) {
        dismissedSkipRef.current.delete(k);
        autoSkippedRef.current.delete(k);
      }
    }

    // Find a skippable interval we're currently inside (skipping dismissed/already-skipped intervals)
    const current =
      refinedSkips.find(
        (s) =>
          currentTime >= s.start &&
          currentTime < s.end - 0.5 &&
          !dismissedSkipRef.current.has(skipKey(s))
      ) || null;

    if (current?.start !== activeSkip?.start || current?.type !== activeSkip?.type) {
      setActiveSkip(current);
    }
  };

  const handleEnded = () => {
    if (!activeSrc || isLoadingStream) return;
    onEnded?.();
  };

  const handleSelectMp4Quality = (qUrl: string) => {
    if (!qUrl || qUrl === effectiveSrc) return;
    const current = Number(playerRef.current?.currentTime) || lastPlaybackTimeRef.current || 0;
    if (current > 0) {
      resumeOverrideRef.current = current;
    }
    hasSeekedInitialRef.current = false;
    shouldAutoPlayOnLoadRef.current = true;
    setSelectedQualityUrl(qUrl);
  };

  const handleExitFullscreen = () => {
    if (playerRef.current?.exitFullscreen) {
      Promise.resolve(playerRef.current.exitFullscreen()).catch(() => {});
    }
    if (iosLandscapeFs) {
      setIosLandscapeFs(false);
      document.documentElement.classList.remove("aniverse-ios-landscape-fs");
    }
  };

  // Explicitly tell Vidstack about the HLS format so it initializes hls.js
  const mimeType = type === "hls" ? "application/x-mpegurl" : "video/mp4";
  const mediaSource = effectiveSrc
    ? {
        src: effectiveSrc,
        type: mimeType as "application/x-mpegurl" | "video/mp4",
      }
    : "";

  // Omit crossOrigin on direct external MP4s without external subtitle/thumbnail tracks
  // so native <video> streams directly from the CDN (0 MB proxy bandwidth) without CORS blocks.
  const needsCors =
    Boolean(effectiveSrc) &&
    (type === "hls" ||
      subtitles.length > 0 ||
      Boolean(thumbnails) ||
      effectiveSrc.includes("/proxy?"));

  const activeErrorMessage = !isLoadingStream ? streamError || playbackError : null;

  useEffect(() => {
    setHasStartedPlayback(false);
    setIsPaused(false);
    setShowPauseOverlay(false);
    clearPauseIdleTimer();
  }, [effectiveSrc, episodeNumber, clearPauseIdleTimer]);

  useEffect(() => {
    if (
      isPaused &&
      hasStartedPlayback &&
      !isEpisodesOpen &&
      Boolean(activeSrc) &&
      !isLoadingStream &&
      !activeErrorMessage &&
      !isLocked
    ) {
      schedulePauseOverlay(PAUSE_OVERLAY_IDLE_MS);
    } else {
      clearPauseIdleTimer();
      setShowPauseOverlay(false);
    }
    return () => clearPauseIdleTimer();
  }, [
    isPaused,
    hasStartedPlayback,
    isEpisodesOpen,
    activeSrc,
    isLoadingStream,
    activeErrorMessage,
    isLocked,
    schedulePauseOverlay,
    clearPauseIdleTimer,
  ]);

  const handlePauseActivity = useCallback(
    (e?: { target: EventTarget | null }) => {
      if ((e?.target as HTMLElement | null)?.closest?.(".av-nf-pause-overlay")) {
        return;
      }
      if (
        isPaused &&
        hasStartedPlayback &&
        !isEpisodesOpen &&
        Boolean(activeSrc) &&
        !isLoadingStream &&
        !activeErrorMessage &&
        !isLocked
      ) {
        setShowPauseOverlay(false);
        schedulePauseOverlay(PAUSE_OVERLAY_IDLE_MS);
      }
    },
    [
      isPaused,
      hasStartedPlayback,
      isEpisodesOpen,
      activeSrc,
      isLoadingStream,
      activeErrorMessage,
      isLocked,
      schedulePauseOverlay,
    ]
  );

  const isPauseScreenVisible =
    showPauseOverlay &&
    isPaused &&
    hasStartedPlayback &&
    !isEpisodesOpen &&
    Boolean(activeSrc) &&
    !isLoadingStream &&
    !activeErrorMessage &&
    !isLocked;

  const toggleVideoFit = useCallback(() => {
    setVideoFit((fit) => {
      if (isClassic43) {
        const next =
          fit === "contain" ? "widescreen" : fit === "widescreen" ? "cover" : "contain";
        showHud(
          next === "widescreen" ? "16:9 Zoom" : next === "cover" ? "Fill screen" : "Fit video",
          "fit"
        );
        return next;
      }
      const next = fit === "contain" ? "cover" : "contain";
      showHud(next === "cover" ? "Fill screen" : "Fit video", "fit");
      return next;
    });
  }, [isClassic43, showHud]);

  const fitBtnNextLabel = isClassic43
    ? videoFit === "contain"
      ? "16:9"
      : videoFit === "widescreen"
        ? "Fill"
        : "Fit"
    : videoFit === "cover"
      ? "Fit"
      : "Fill";

  useEffect(() => {
    const applyFit = () => {
      const playerEl = playerRef.current?.el as HTMLElement | null;
      const providerEl =
        (playerEl?.querySelector("[data-media-provider]") as HTMLElement | null) || null;
      const videoEl = playerEl?.querySelector("video") as HTMLVideoElement | null;
      if (!videoEl) return;

      if (!isFullscreen) {
        if (providerEl) {
          providerEl.style.width = "";
          providerEl.style.height = "";
          providerEl.style.overflow = "";
        }
        videoEl.style.objectFit = "";
        videoEl.style.width = "";
        videoEl.style.height = "";
        videoEl.style.aspectRatio = "";
        videoEl.style.transform = "";
        videoEl.style.transformOrigin = "";
        return;
      }

      if (providerEl) {
        providerEl.style.width = "100%";
        providerEl.style.height = "100%";
        providerEl.style.overflow = "hidden";
      }

      const measureEl = providerEl || playerEl;
      const containerW = measureEl?.clientWidth || window.innerWidth || 0;
      const containerH = measureEl?.clientHeight || window.innerHeight || 0;
      const hasDims = videoEl.videoWidth > 0 && videoEl.videoHeight > 0;
      const videoRatio = hasDims ? videoEl.videoWidth / videoEl.videoHeight : 16 / 9;
      const detected43 = hasDims && videoRatio < 1.52;
      setIsClassic43((prev) => (prev === detected43 ? prev : detected43));

      videoEl.style.objectFit = "contain";
      videoEl.style.width = "100%";
      videoEl.style.height = "100%";
      videoEl.style.aspectRatio = "auto";

      if (videoFit === "widescreen" && containerW > 0 && containerH > 0) {
        const containerRatio = containerW / containerH;
        const targetRatio = Math.min(16 / 9, containerRatio);
        const zoomScale = targetRatio / videoRatio;
        // Bias framing slightly upward so characters' heads stay in frame on 4:3 anime
        videoEl.style.transformOrigin = "center 32%";
        videoEl.style.transform =
          Number.isFinite(zoomScale) && zoomScale > 1.005
            ? `scale(${zoomScale.toFixed(4)})`
            : "";
      } else if (videoFit === "cover" && containerW > 0 && containerH > 0) {
        const containerRatio = containerW / containerH;
        const fillScale = Math.max(containerRatio / videoRatio, videoRatio / containerRatio);
        videoEl.style.transformOrigin = detected43 ? "center 32%" : "center center";
        videoEl.style.transform =
          Number.isFinite(fillScale) && fillScale > 1.005
            ? `scale(${fillScale.toFixed(4)})`
            : "";
      } else {
        videoEl.style.transformOrigin = "center center";
        videoEl.style.transform = "";
      }
    };

    applyFit();
    const raf = window.requestAnimationFrame(applyFit);
    const t1 = window.setTimeout(applyFit, 120);
    const t2 = window.setTimeout(applyFit, 350);

    const playerEl = playerRef.current?.el as HTMLElement | null;
    const providerEl =
      (playerEl?.querySelector("[data-media-provider]") as HTMLElement | null) || null;
    const videoEl = playerEl?.querySelector("video") as HTMLVideoElement | null;
    const resizeObserver =
      typeof ResizeObserver !== "undefined" && providerEl
        ? new ResizeObserver(() => applyFit())
        : null;
    if (resizeObserver && providerEl) resizeObserver.observe(providerEl);

    window.addEventListener("resize", applyFit);
    window.addEventListener("orientationchange", applyFit);
    window.visualViewport?.addEventListener("resize", applyFit);
    videoEl?.addEventListener("loadedmetadata", applyFit);

    return () => {
      resizeObserver?.disconnect();
      window.cancelAnimationFrame(raf);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener("resize", applyFit);
      window.removeEventListener("orientationchange", applyFit);
      window.visualViewport?.removeEventListener("resize", applyFit);
      videoEl?.removeEventListener("loadedmetadata", applyFit);
    };
  }, [isFullscreen, videoFit, effectiveSrc, iosLandscapeFs]);

  const resolutionBadge = detectedHeight
    ? detectedHeight >= 2160
      ? "4K"
      : detectedHeight >= 1080
        ? "1080p"
        : detectedHeight >= 720
          ? "720p"
          : `${detectedHeight}p`
    : null;
  const resolutionBadgeLabel = resolutionBadge
    ? `${resolutionBadge}${detectedHeight && detectedHeight >= 720 && detectedHeight < 2160 ? " HD" : ""}`
    : null;

  const mp4QualityOptions = useMemo(() => {
    if (!qualities || qualities.length <= 1) return [];
    const parseHeight = (label: string) => {
      const m = label.match(/(\d{3,4})/);
      return m ? parseInt(m[1], 10) : 0;
    };
    return [...qualities]
      .sort((a, b) => parseHeight(b.label) - parseHeight(a.label))
      .map((q) => {
        const h = parseHeight(q.label);
        const hasSuffix = /\b(hd|fhd|uhd|4k)\b/i.test(q.label);
        const formatted = h >= 720 && h < 2160 && !hasSuffix ? `${q.label} HD` : q.label;
        return { label: formatted, value: q.url };
      });
  }, [qualities]);

  const activeMp4QualityLabel =
    mp4QualityOptions.find((o) => o.value === effectiveSrc)?.label ||
    resolutionBadgeLabel ||
    mp4QualityOptions[0]?.label ||
    "Auto";

  const qualitySubmenuNode =
    mp4QualityOptions.length > 1 && hlsLevelCount <= 1 ? (
      <Menu.Root className="vds-quality-menu vds-menu">
        <DefaultMenuButton
          label="Quality"
          hint={activeMp4QualityLabel}
          Icon={defaultLayoutIcons.Menu.QualityUp}
        />
        <Menu.Content className="vds-menu-items">
          <DefaultMenuRadioGroup
            value={effectiveSrc}
            options={mp4QualityOptions}
            onChange={(val) => {
              if (val) handleSelectMp4Quality(val);
            }}
          />
        </Menu.Content>
      </Menu.Root>
    ) : resolutionBadgeLabel && hlsLevelCount <= 1 ? (
      <Menu.Root className="vds-quality-menu vds-menu">
        <DefaultMenuButton
          label="Quality"
          hint={`${resolutionBadgeLabel} (Native)`}
          Icon={defaultLayoutIcons.Menu.QualityUp}
          disabled
        />
      </Menu.Root>
    ) : null;

  const activeSubBg =
    SUBTITLE_BG_OPTIONS.find((o) => o.value === subtitleStyle.background) || SUBTITLE_BG_OPTIONS[0];
  const activeSubEdge =
    SUBTITLE_EDGE_OPTIONS.find((o) => o.value === subtitleStyle.edge) || SUBTITLE_EDGE_OPTIONS[0];

  const subtitleCssVars = useMemo(
    () =>
      ({
        "--av-sub-scale": String(subtitleStyle.size / 100),
        "--av-sub-color": subtitleStyle.color,
        "--av-sub-bg": activeSubBg.bg,
        "--av-sub-backdrop": activeSubBg.backdrop,
        "--av-sub-pad-y": activeSubBg.padY,
        "--av-sub-pad-x": activeSubBg.padX,
        "--av-sub-shadow": activeSubEdge.shadow,
      }) as CSSProperties & Record<`--${string}`, string | number>,
    [subtitleStyle.size, subtitleStyle.color, activeSubBg, activeSubEdge]
  );

  const isDefaultSubtitleStyle =
    subtitleStyle.size === defaultSubtitleStyle.size &&
    subtitleStyle.background === defaultSubtitleStyle.background &&
    subtitleStyle.edge === defaultSubtitleStyle.edge &&
    subtitleStyle.color === defaultSubtitleStyle.color;

  const previewFontSize = Math.min(26, Math.max(13, Math.round(18 * (subtitleStyle.size / 100))));

  const subtitleStyleSubmenuNode = (
    <button
      type="button"
      className="w-full flex items-center gap-2.5 px-2.5 py-2.5 rounded-lg text-left text-[14px] font-medium text-white/95 hover:bg-white/[0.09] transition-colors cursor-pointer"
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        setIsEpisodesOpen(false);
        setAudioSubView("style");
      }}
    >
      <SlidersHorizontal className="h-[18px] w-[18px] shrink-0 text-white/90" />
      <span className="flex-1 truncate font-semibold">Subtitle Style</span>
      <span className="text-[13px] text-white/55 shrink-0 tabular-nums">{subtitleStyle.size}%</span>
      <ChevronRight className="h-4 w-4 text-white/50 shrink-0" />
    </button>
  );

  const resolutionBadgeNode = resolutionBadgeLabel ? (
    <span
      title={
        hlsLevelCount > 1 || mp4QualityOptions.length > 1
          ? `Currently playing ${resolutionBadgeLabel} — switch quality in Settings`
          : `Playing native ${resolutionBadgeLabel} stream at full quality`
      }
      className="av-nf-res-badge"
    >
      {resolutionBadgeLabel}
    </span>
  ) : null;

  const displaySeriesTitle =
    animeTitle || title.replace(/\s*[—-]\s*Episode\s+\d+$/i, "").trim() || title;

  const netflixTitleNode = (
    <div className="av-nf-title-bar" title={title}>
      <span className="av-nf-series-title">{displaySeriesTitle}</span>
      {episodeNumber != null && (
        <span className="av-nf-ep-meta">
          E{episodeNumber}
          {episodeTitle ? ` ${episodeTitle}` : ""}
        </span>
      )}
    </div>
  );

  return (
    <div
      ref={playerContainerRef}
      data-native-app={isNativeApp ? "true" : undefined}
      data-ios-landscape-fs={iosLandscapeFs ? "true" : undefined}
      data-video-fit={videoFit}
      data-aniverse-player="true"
      data-locked={isLocked ? "true" : undefined}
      data-pause-screen={isPauseScreenVisible ? "true" : undefined}
      style={subtitleCssVars}
      onClickCapture={(e) => {
        if (Date.now() < pinchCooldownUntilRef.current) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
      onPointerMoveCapture={handlePauseActivity}
      onPointerDownCapture={handlePauseActivity}
      onTouchStartCapture={handlePauseActivity}
      onKeyDownCapture={handlePauseActivity}
      onWheelCapture={handlePauseActivity}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      className="w-full aspect-video rounded-xl overflow-hidden shadow-2xl bg-black border border-border/40 relative select-none"
    >
      {/* Keep <MediaPlayer> persistently mounted across episode & server transitions so Fullscreen NEVER exits */}
      <MediaPlayer
        ref={playerRef}
        title={title}
        style={subtitleCssVars}
        data-video-fit={videoFit}
        src={mediaSource as any}
        onProviderChange={handleProviderChange}
        onCanPlay={handleCanPlay}
        onLoadedMetadata={handleLoadedMetadata}
        onTimeUpdate={handleTimeUpdate}
        onFullscreenChange={handleFullscreenChange}
        fullscreenOrientation="landscape"
        playsInline
        onPlay={() => {
          getNativeBridge()?.setVideoPlaying?.(true);
          setHasStartedPlayback(true);
          setIsPaused(false);
          setShowPauseOverlay(false);
          clearPauseIdleTimer();
        }}
        onPause={() => {
          getNativeBridge()?.setVideoPlaying?.(false);
          setIsPaused(true);
        }}
        onError={handleMediaError}
        onEnd={() => {
          getNativeBridge()?.setVideoPlaying?.(false);
          setIsPaused(false);
          setShowPauseOverlay(false);
          clearPauseIdleTimer();
          handleEnded();
        }}
        className="w-full h-full relative"
        data-locked={isLocked ? "true" : undefined}
        autoPlay={Boolean(activeSrc)}
        preload={activeSrc ? "auto" : "none"}
        load={activeSrc ? "eager" : "idle"}
        crossOrigin={needsCors ? "anonymous" : undefined}
      >
        <MediaProvider>
          {activeSrc &&
            subtitles.map((subtitle, index) => (
              <Track
                key={`${effectiveSrc}-${subtitle.id || `${subtitle.lang}-${index}`}`}
                src={subtitle.url}
                kind="subtitles"
                label={subtitle.label}
                lang={subtitle.lang}
                type="vtt"
                default={isSubMode && index === activeDefaultSubIndex}
              />
            ))}
          {activeSrc && chaptersUrl && (
            <Track
              key={`chapters-${effectiveSrc}`}
              src={chaptersUrl}
              kind="chapters"
              default
            />
          )}
        </MediaProvider>
        <DefaultVideoLayout
          icons={defaultLayoutIcons}
          thumbnails={activeSrc ? thumbnails : undefined}
          seekStep={10}
          noScrubGesture
          slots={{
            beforeSettingsMenu: resolutionBadgeNode,
            settingsMenuItemsStart: qualitySubmenuNode,
            settingsMenuItemsEnd: subtitleStyleSubmenuNode,
            largeLayout: {
              beforeSettingsMenu: null,
              topControlsGroupStart: isFullscreen ? (
                <DefaultTooltip content="Exit Fullscreen" placement="bottom start">
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleExitFullscreen();
                    }}
                    className="vds-button av-nf-top-btn"
                    aria-label="Exit Fullscreen"
                  >
                    <ArrowLeft className="av-nf-top-icon" />
                  </button>
                </DefaultTooltip>
              ) : null,
              topControlsGroupEnd: (
                <div className="flex items-center gap-1.5">
                  {isFullscreen && (
                    <button
                      type="button"
                      title="Lock controls"
                      onPointerDown={(e) => e.stopPropagation()}
                      onTouchStart={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        lockScreen();
                      }}
                      className="av-nf-pill-btn"
                      aria-label="Lock playback controls"
                    >
                      <Lock className="h-4 w-4" />
                      <span>Lock</span>
                    </button>
                  )}
                  {isFullscreen && (
                    <button
                      type="button"
                      title={
                        fitBtnNextLabel === "Fit"
                          ? "Fit full video"
                          : fitBtnNextLabel === "16:9"
                            ? "16:9 Smart Zoom"
                            : "Fill screen"
                      }
                      onPointerDown={(e) => e.stopPropagation()}
                      onTouchStart={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleVideoFit();
                      }}
                      className="av-nf-pill-btn"
                      aria-label={
                        fitBtnNextLabel === "Fit"
                          ? "Fit full video on screen"
                          : fitBtnNextLabel === "16:9"
                            ? "Zoom 4:3 video to 16:9"
                            : "Fill screen and crop edges"
                      }
                    >
                      {fitBtnNextLabel === "Fit" ? (
                        <Shrink className="h-4 w-4" />
                      ) : (
                        <Expand className="h-4 w-4" />
                      )}
                      <span>{fitBtnNextLabel}</span>
                    </button>
                  )}
                  {onReport && (
                    <DefaultTooltip content="Report an issue" placement="bottom end">
                      <button
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          onReport();
                        }}
                        className="vds-button av-nf-top-btn"
                        aria-label="Report an issue"
                      >
                        <Flag className="av-nf-top-icon" />
                      </button>
                    </DefaultTooltip>
                  )}
                </div>
              ),
              afterTimeSlider: (
                <div className="av-nf-time-end">
                  <Time className="vds-time" type="current" remainder toggle />
                </div>
              ),
              beforePlayButton: null,
              afterPlayButton: (
                <>
                  <DefaultTooltip content="Rewind 10s" placement="top">
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onTouchStart={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        seekBySeconds(-10);
                      }}
                      className="av-seek-btn vds-button"
                      aria-label="Rewind 10 Seconds"
                    >
                      <span
                        key={seekKick?.side === "left" ? `dk-l-${seekKick.seq}` : "dk-l"}
                        className={`inline-flex items-center justify-center ${
                          seekKick?.side === "left" ? "av-spin-ccw" : ""
                        }`}
                      >
                        <NetflixRewind10Icon className="av-nf-footer-icon" />
                      </span>
                    </button>
                  </DefaultTooltip>
                  <DefaultTooltip content="Fast Forward 10s" placement="top">
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onTouchStart={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        seekBySeconds(10);
                      }}
                      className="av-seek-btn vds-button"
                      aria-label="Fast Forward 10 Seconds"
                    >
                      <span
                        key={seekKick?.side === "right" ? `dk-r-${seekKick.seq}` : "dk-r"}
                        className={`inline-flex items-center justify-center ${
                          seekKick?.side === "right" ? "av-spin-cw" : ""
                        }`}
                      >
                        <NetflixForward10Icon className="av-nf-footer-icon" />
                      </span>
                    </button>
                  </DefaultTooltip>
                </>
              ),
              currentTime: null,
              timeDivider: null,
              endTime: null,
              chapterTitle: netflixTitleNode,
              beforeCaptionButton: (
                <>
                  {onNextEpisode && (
                    <button
                      type="button"
                      title="Next Episode"
                      onPointerDown={(e) => e.stopPropagation()}
                      onTouchStart={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onNextEpisode();
                      }}
                      className="vds-button"
                      aria-label="Next Episode"
                    >
                      <NextEpisodeIcon className="av-nf-footer-icon" />
                    </button>
                  )}
                  {episodes && episodes.length > 0 && onSelectEpisode && (
                    <button
                      type="button"
                      title="Episodes"
                      data-av-episodes-toggle="true"
                      onPointerDown={(e) => e.stopPropagation()}
                      onTouchStart={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsEpisodesOpen((prev) => !prev);
                      }}
                      className={`vds-button ${isEpisodesOpen ? "text-white scale-110" : ""}`}
                      aria-label="Episodes"
                      aria-expanded={isEpisodesOpen}
                    >
                      <NetflixEpisodesIcon className="av-nf-footer-icon" />
                    </button>
                  )}
                </>
              ),
              captionButton: (
                <button
                  type="button"
                  title="Audio & Subtitles"
                  data-av-audiosub-toggle="true"
                  onPointerDown={(e) => e.stopPropagation()}
                  onTouchStart={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsEpisodesOpen(false);
                    setAudioSubView((prev) => (prev ? null : "tracks"));
                  }}
                  className={`vds-button ${audioSubView ? "text-white scale-110" : ""}`}
                  aria-label="Audio and Subtitles"
                  aria-expanded={Boolean(audioSubView)}
                >
                  <Subtitles className="av-nf-footer-icon" />
                </button>
              ),
              pipButton: null,
              airPlayButton: null,
              googleCastButton: null,
              downloadButton: null,
            },
            smallLayout: {
              beforeSettingsMenu: null,
              airPlayButton: null,
              googleCastButton: null,
              downloadButton: null,
              chaptersMenu: null,
              pipButton: null,
              captionButton: (
                <button
                  type="button"
                  title="Audio & Subtitles"
                  data-av-audiosub-toggle="true"
                  onPointerDown={(e) => e.stopPropagation()}
                  onTouchStart={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsEpisodesOpen(false);
                    setAudioSubView((prev) => (prev ? null : "tracks"));
                  }}
                  className="vds-button"
                  aria-label="Audio and Subtitles"
                  aria-expanded={Boolean(audioSubView)}
                >
                  <Subtitles className="h-5 w-5" />
                </button>
              ),
              settingsMenuItemsStart: qualitySubmenuNode,
              settingsMenuItemsEnd: subtitleStyleSubmenuNode,
              topControlsGroupStart: isFullscreen ? (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onTouchStart={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleExitFullscreen();
                    }}
                    className="vds-button av-nf-top-btn shrink-0"
                    aria-label="Exit Fullscreen"
                  >
                    <ArrowLeft className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onTouchStart={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleVideoFit();
                    }}
                    className="av-nf-pill-btn av-nf-pill-btn-sm shrink-0"
                    aria-label={
                      fitBtnNextLabel === "Fit"
                        ? "Fit full video on screen"
                        : fitBtnNextLabel === "16:9"
                          ? "Zoom 4:3 video to 16:9"
                          : "Fill screen and crop edges"
                    }
                  >
                    {fitBtnNextLabel === "Fit" ? (
                      <Shrink className="h-3.5 w-3.5" />
                    ) : (
                      <Expand className="h-3.5 w-3.5" />
                    )}
                    <span>{fitBtnNextLabel}</span>
                  </button>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onTouchStart={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      lockScreen();
                    }}
                    className="av-nf-pill-btn av-nf-pill-btn-sm shrink-0"
                    aria-label="Lock playback controls"
                  >
                    <Lock className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : null,
              topControlsGroupEnd: (
                <div className="flex items-center gap-1">
                  {onNextEpisode && (
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onTouchStart={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onNextEpisode();
                      }}
                      className="vds-button"
                      aria-label="Next Episode"
                    >
                      <NextEpisodeIcon className="h-5 w-5" />
                    </button>
                  )}
                  {episodes && episodes.length > 0 && onSelectEpisode && (
                    <button
                      type="button"
                      data-av-episodes-toggle="true"
                      onPointerDown={(e) => e.stopPropagation()}
                      onTouchStart={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsEpisodesOpen((prev) => !prev);
                      }}
                      className="vds-button"
                      aria-label="Episodes"
                      aria-expanded={isEpisodesOpen}
                    >
                      <NetflixEpisodesIcon className="h-5 w-5" />
                    </button>
                  )}
                </div>
              ),
              currentTime: null,
              timeDivider: null,
              endTime: (
                <div className="av-nf-time-end">
                  <Time className="vds-time" type="current" remainder toggle />
                </div>
              ),
              chapterTitle: (
                <div className="av-nf-mobile-ep-label">
                  {episodeNumber != null
                    ? `E${episodeNumber}${episodeTitle ? ` · ${episodeTitle}` : ""}`
                    : displaySeriesTitle}
                </div>
              ),
              beforePlayButton: (
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onTouchStart={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    seekBySeconds(-10);
                  }}
                  className="av-seek-btn av-seek-btn-mobile vds-button"
                  aria-label="Rewind 10 Seconds"
                >
                  <span
                    key={seekKick?.side === "left" ? `mb-l-${seekKick.seq}` : "mb-l"}
                    className={`inline-flex items-center justify-center ${
                      seekKick?.side === "left" ? "av-spin-ccw" : ""
                    }`}
                  >
                    <NetflixRewind10Icon className="h-6 w-6" />
                  </span>
                </button>
              ),
              afterPlayButton: (
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onTouchStart={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    seekBySeconds(10);
                  }}
                  className="av-seek-btn av-seek-btn-mobile vds-button"
                  aria-label="Fast Forward 10 Seconds"
                >
                  <span
                    key={seekKick?.side === "right" ? `mb-r-${seekKick.seq}` : "mb-r"}
                    className={`inline-flex items-center justify-center ${
                      seekKick?.side === "right" ? "av-spin-cw" : ""
                    }`}
                  >
                    <NetflixForward10Icon className="h-6 w-6" />
                  </span>
                </button>
              ),
            },
          }}
        />

        {/* Brightness Dimmer Overlay */}
        {brightness < 0.99 && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-20 bg-black"
            style={{ opacity: Math.min(0.75, 1 - brightness) }}
          />
        )}

        {/* Netflix-Style Pause Info Screen (appears smoothly after 10s idle while paused) */}
        {isPauseScreenVisible && (
          <div
            className="av-nf-pause-overlay absolute inset-0 z-30 flex flex-col justify-center cursor-pointer"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              setShowPauseOverlay(false);
              Promise.resolve(playerRef.current?.play?.()).catch(() => {});
            }}
          >
            <div className="av-nf-pause-inner">
              <p className="av-nf-pause-kicker">You&apos;re watching</p>
              <h2 className="av-nf-pause-title">{displaySeriesTitle}</h2>
              {(episodeTitle || episodeNumber != null) && (
                <p className="av-nf-pause-ep">
                  {episodeTitle
                    ? `${episodeTitle}${episodeNumber != null ? `: Ep. ${episodeNumber}` : ""}`
                    : `Episode ${episodeNumber}`}
                </p>
              )}
              {animeSynopsis && (
                <p className="av-nf-pause-desc line-clamp-3">{animeSynopsis}</p>
              )}
            </div>
            <span className="av-nf-pause-status">Paused</span>
          </div>
        )}

        {/* Netflix-style Directional Seek Ripple Overlay (Left Rewind / Right Fast Forward) */}
        {seekRipple && (
          <div
            key={`ripple-${seekRipple.seq}`}
            aria-hidden="true"
            className={`pointer-events-none absolute inset-y-0 z-30 flex w-2/5 items-center justify-center ${
              seekRipple.side === "left"
                ? "left-0 av-seek-ripple-left"
                : "right-0 av-seek-ripple-right"
            }`}
          >
            <div className="flex flex-col items-center gap-1.5 rounded-2xl border border-white/15 bg-[hsl(240_10%_7%/0.86)] px-4 py-2.5 shadow-[0_8px_32px_rgba(0,0,0,0.65)] backdrop-blur-md">
              {seekRipple.side === "left" ? (
                <NetflixRewind10Icon className="h-7 w-7 text-primary av-spin-ccw" />
              ) : (
                <NetflixForward10Icon className="h-7 w-7 text-primary av-spin-cw" />
              )}
              <span className="font-mono text-xs font-bold tracking-wide text-white tabular-nums">
                {seekRipple.side === "left" ? `-${seekRipple.seconds}s` : `+${seekRipple.seconds}s`}
              </span>
            </div>
          </div>
        )}

        {/* Netflix-style Vertical Brightness (Left) & Volume (Right) Bars + Fit HUD */}
        {gestureHud && gestureHud.kind === "brightness" && (
          <div className="pointer-events-none absolute left-5 top-1/2 -translate-y-1/2 z-40 flex flex-col items-center gap-2 rounded-2xl bg-[hsl(240_10%_7%/0.88)] border border-white/15 px-2.5 py-3 shadow-[0_12px_36px_rgba(0,0,0,0.7)] backdrop-blur-md">
            <Sun className="w-4 h-4 text-accent" />
            <div className="relative h-28 w-1.5 overflow-hidden rounded-full bg-white/20">
              <div
                className="absolute bottom-0 left-0 right-0 rounded-full bg-accent shadow-[0_0_10px_hsl(38_92%_52%/0.65)] transition-[height] duration-75"
                style={{ height: `${Math.round((gestureHud.value ?? 1) * 100)}%` }}
              />
            </div>
            <span className="font-mono text-[11px] font-bold text-white tabular-nums">
              {gestureHud.text}
            </span>
          </div>
        )}

        {gestureHud && gestureHud.kind === "volume" && (
          <div className="pointer-events-none absolute right-5 top-1/2 -translate-y-1/2 z-40 flex flex-col items-center gap-2 rounded-2xl bg-[hsl(240_10%_7%/0.88)] border border-white/15 px-2.5 py-3 shadow-[0_12px_36px_rgba(0,0,0,0.7)] backdrop-blur-md">
            <Volume2 className="w-4 h-4 text-primary" />
            <div className="relative h-28 w-1.5 overflow-hidden rounded-full bg-white/20">
              <div
                className="absolute bottom-0 left-0 right-0 rounded-full bg-primary shadow-[0_0_10px_hsl(355_82%_56%/0.65)] transition-[height] duration-75"
                style={{ height: `${Math.round((gestureHud.value ?? 1) * 100)}%` }}
              />
            </div>
            <span className="font-mono text-[11px] font-bold text-white tabular-nums">
              {gestureHud.text}
            </span>
          </div>
        )}

        {gestureHud && gestureHud.kind === "fit" && (
          <div className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-40 inline-flex items-center gap-2 rounded-xl bg-[hsl(240_10%_7%/0.88)] border border-white/15 px-3.5 py-2 text-xs font-bold text-white shadow-[0_8px_32px_rgba(0,0,0,0.65)] backdrop-blur-md">
            {gestureHud.text === "Fill screen"
              ? <Expand className="w-4 h-4 text-primary" />
              : <Shrink className="w-4 h-4 text-primary" />}
            <span className="tabular-nums">{gestureHud.text}</span>
          </div>
        )}

        {/* Netflix-Style Two-Step Screen Lock Shield & Unlock Prompt */}
        {isLocked && (
          <div
            className="av-lock-shield"
            onPointerDown={(e) => {
              e.stopPropagation();
            }}
            onTouchStart={(e) => {
              e.stopPropagation();
            }}
            onTouchMove={(e) => {
              e.stopPropagation();
              if (e.cancelable) e.preventDefault();
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (unlockStep === "hidden") {
                showUnlockPrompt();
              } else {
                setUnlockStep("hidden");
                if (unlockTimerRef.current) {
                  window.clearTimeout(unlockTimerRef.current);
                  unlockTimerRef.current = null;
                }
              }
            }}
          >
            {unlockStep !== "hidden" && (
              <div
                className="av-lock-prompt-wrap"
                onPointerDown={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
              >
                {unlockStep === "prompt" ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      showUnlockConfirm();
                    }}
                    aria-label="Tap to confirm unlock"
                    className="av-lock-circle-btn"
                  >
                    <Lock className="h-6 w-6 stroke-[2]" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsLocked(false);
                    }}
                    aria-label="Unlock playback controls"
                    className="av-lock-pill-btn"
                  >
                    <Unlock className="h-5 w-5 stroke-[2] shrink-0" />
                    <span>Unlock controls?</span>
                  </button>
                )}

                <div className="text-center select-none pointer-events-none">
                  <p className="text-[15px] font-bold text-white leading-tight drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)]">
                    Screen Locked
                  </p>
                  <p className="text-[12px] font-medium text-white/90 mt-0.5 drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)]">
                    Tap to Unlock
                  </p>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Yellow Intro & Outro Timeline Highlights rendered right on the seekbar */}
        {activeSrc && sliderEl && duration > 0 && refinedSkips.length > 0 && createPortal(
          <div className="vds-skip-highlights-overlay">
            {refinedSkips.map((skip, idx) => {
              const left = Math.min(100, Math.max(0, (skip.start / duration) * 100));
              const width = Math.min(100 - left, Math.max(0.6, ((skip.end - skip.start) / duration) * 100));
              return (
                <div
                  key={`${skip.type}-${idx}`}
                  className="vds-skip-indicator-bar"
                  title={`${skip.type === "ed" ? "Outro" : skip.type === "recap" ? "Recap" : "Intro"} (${Math.round(skip.start)}s - ${Math.round(skip.end)}s)`}
                  style={{
                    left: `${left}%`,
                    width: `${width}%`,
                  }}
                />
              );
            })}
          </div>,
          sliderEl
        )}

        {/* Netflix-Style Skip Intro / Outro / Next Episode Countdown (stays interactive even while Screen Locked) */}
        {activeSrc && !isLoadingStream && activeSkip && !isPauseScreenVisible && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="av-nf-skip-wrap"
          >
            {activeSkip.type === "ed" && onNextEpisode ? (
              skipCountdown?.action === "next" ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      dismissedSkipRef.current.add(skipKey(activeSkip));
                      setSkipCountdown(null);
                      setActiveSkip(null);
                    }}
                    className="av-nf-skip-btn av-nf-skip-secondary"
                  >
                    Watch Credits
                  </button>
                  {duration > 0 && duration - activeSkip.end > 25 && (
                    <button
                      type="button"
                      onClick={() => seekPast(activeSkip)}
                      className="av-nf-skip-btn av-nf-skip-secondary"
                    >
                      Skip Outro
                    </button>
                  )}
                  <button
                    key={skipCountdown.key}
                    type="button"
                    onClick={() => {
                      dismissedSkipRef.current.add(skipKey(activeSkip));
                      setSkipCountdown(null);
                      setActiveSkip(null);
                      onNextEpisode();
                    }}
                    data-paused={isPaused ? "true" : undefined}
                    className="av-nf-skip-btn av-nf-skip-countdown"
                  >
                    <span className="av-nf-skip-label inline-flex items-center gap-2">
                      <NextEpisodeIcon className="h-4 w-4" />
                      <span>Next Episode in {skipCountdown.secondsLeft}s</span>
                    </span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => seekPast(activeSkip)}
                    className="av-nf-skip-btn av-nf-skip-secondary"
                  >
                    Skip Outro
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      dismissedSkipRef.current.add(skipKey(activeSkip));
                      setActiveSkip(null);
                      onNextEpisode();
                    }}
                    className="av-nf-skip-btn av-nf-skip-primary"
                  >
                    <NextEpisodeIcon className="h-4 w-4" />
                    <span>Next Episode</span>
                  </button>
                </>
              )
            ) : skipCountdown?.action === "skip" ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    dismissedSkipRef.current.add(skipKey(activeSkip));
                    setSkipCountdown(null);
                  }}
                  className="av-nf-skip-btn av-nf-skip-secondary"
                >
                  Cancel
                </button>
                <button
                  key={skipCountdown.key}
                  type="button"
                  onClick={() => seekPast(activeSkip)}
                  data-paused={isPaused ? "true" : undefined}
                  className="av-nf-skip-btn av-nf-skip-countdown"
                >
                  <span className="av-nf-skip-label">
                    {SKIP_LABELS[activeSkip.type] || "Skip"} in {skipCountdown.secondsLeft}s
                  </span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => seekPast(activeSkip)}
                className="av-nf-skip-btn av-nf-skip-primary"
              >
                {SKIP_LABELS[activeSkip.type] || "Skip"}
              </button>
            )}
          </div>
        )}

        {autoSkipToast && (
          <div className="pointer-events-none absolute top-4 right-4 z-40 rounded-md bg-black/70 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-sm">
            {autoSkipToast}
          </div>
        )}

        {/* Netflix-Style Episodes Menu: Desktop Web floating bottom-right drawer vs Mobile full-screen horizontal overlay */}
        {isEpisodesOpen && episodes && episodes.length > 0 && onSelectEpisode && (
          isDesktopEpisodesMode ? (
            <div
              ref={episodesDrawerRef}
              className="av-nf-episodes-desktop-drawer"
              onPointerDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onWheel={(e) => e.stopPropagation()}
            >
              {/* Desktop Header: ← Season / Series Title */}
              <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-white/10 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if ((seasons && seasons.length > 1) || (episodeChunks && episodeChunks.length > 1)) {
                      setIsSeasonMenuOpen((prev) => !prev);
                    } else {
                      setIsEpisodesOpen(false);
                    }
                  }}
                  className="flex items-center gap-3 text-left text-white hover:text-white/85 transition-colors cursor-pointer min-w-0"
                >
                  <ArrowLeft className="h-5 w-5 shrink-0" />
                  <span className="text-[19px] font-bold truncate leading-snug">
                    {isSeasonMenuOpen
                      ? useArcSwitcher
                        ? "Select Arc"
                        : "Select Season"
                      : currentSeasonLabel}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsEpisodesOpen(false)}
                  aria-label="Close episodes"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-white/70 hover:bg-white/10 hover:text-white transition-colors cursor-pointer shrink-0"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {isSeasonMenuOpen ? (
                <div className="flex-1 overflow-y-auto py-2">
                  {!useArcSwitcher && seasons && seasons.length > 1 && onSelectSeason
                    ? seasons.map((season) => (
                        <button
                          key={season.mal_id}
                          type="button"
                          onClick={() => {
                            setIsSeasonMenuOpen(false);
                            if (!season.is_current) {
                              setIsEpisodesOpen(false);
                              onSelectSeason(season.mal_id);
                            }
                          }}
                          className={`w-full flex items-center justify-between gap-3 px-5 py-3 text-left text-[15px] transition-colors cursor-pointer ${
                            season.is_current
                              ? "bg-white/10 text-white font-bold"
                              : "text-white/80 hover:bg-white/[0.06] hover:text-white"
                          }`}
                        >
                          <span className="truncate">{season.label}</span>
                          {season.is_current && <Check className="h-4 w-4 text-[#e50914] shrink-0" />}
                        </button>
                      ))
                    : episodeChunks?.map((chunk, idx) => (
                        <button
                          key={chunk.label}
                          type="button"
                          onClick={() => {
                            setActiveEpChunkIdx(idx);
                            setIsSeasonMenuOpen(false);
                          }}
                          className={`w-full flex items-center justify-between gap-3 px-5 py-3 text-left text-[15px] transition-colors cursor-pointer ${
                            idx === activeEpChunkIdx
                              ? "bg-white/10 text-white font-bold"
                              : "text-white/80 hover:bg-white/[0.06] hover:text-white"
                          }`}
                        >
                          <span className="truncate">{chunk.label}</span>
                          {idx === activeEpChunkIdx && <Check className="h-4 w-4 text-[#e50914] shrink-0" />}
                        </button>
                      ))}
                </div>
              ) : (
                <div className="av-nf-episodes-list flex-1 overflow-y-auto">
                  {visibleOverlayEpisodes.map((ep) => {
                    const isPlaying = ep.episode_number === episodeNumber;
                    const isExpanded =
                      expandedDrawerEp !== null
                        ? ep.episode_number === expandedDrawerEp
                        : isPlaying;
                    const epLabel = ep.title?.trim() || `Episode ${ep.episode_number}`;
                    const barPct = ep.isWatched
                      ? 100
                      : Math.min(100, Math.max(0, ep.progressPercent || 0));
                    const thumbSrc = ep.thumbnail || poster;
                    const epDesc =
                      ep.synopsis?.trim() ||
                      animeSynopsis?.trim() ||
                      ep.title_japanese?.trim() ||
                      (isPlaying
                        ? `Currently playing Episode ${ep.episode_number}.`
                        : `Episode ${ep.episode_number} of ${displaySeriesTitle}.`);

                    if (isExpanded) {
                      return (
                        <div
                          key={ep.episode_number}
                          ref={(el) => {
                            if (isPlaying) activeDrawerEpRef.current = el;
                          }}
                          className="border-2 border-white bg-[#141414] px-5 py-4"
                        >
                          <div className="flex items-center gap-3.5 mb-3.5">
                            <span className="text-[15.5px] font-bold text-white min-w-[26px] tabular-nums shrink-0">
                              {ep.episode_number}
                            </span>
                            <span className="text-[15.5px] font-bold text-white truncate flex-1">
                              {epLabel}
                            </span>
                            {ep.duration && (
                              <span className="text-xs font-medium text-white/50 tabular-nums shrink-0">
                                {ep.duration}
                              </span>
                            )}
                            <div className="w-[82px] h-[2.5px] bg-white/25 overflow-hidden shrink-0">
                              {(barPct > 0 || isPlaying) && (
                                <div
                                  className="h-full bg-[#e50914]"
                                  style={{ width: `${isPlaying ? Math.max(barPct, 8) : barPct}%` }}
                                />
                              )}
                            </div>
                          </div>

                          <div className="flex gap-4 items-start">
                            {isPlaying ? (
                              <div className="relative w-[205px] aspect-video rounded-sm overflow-hidden bg-black shrink-0 border border-white/10">
                                {thumbSrc && (
                                  <img
                                    src={thumbSrc}
                                    alt={epLabel}
                                    className="w-full h-full object-cover opacity-55"
                                  />
                                )}
                                <div className="absolute inset-0 bg-black/35 flex items-center justify-center gap-2 px-2">
                                  <div className="av-nf-eq-bars" aria-hidden="true">
                                    <span className="av-nf-eq-bar" />
                                    <span className="av-nf-eq-bar" />
                                    <span className="av-nf-eq-bar" />
                                    <span className="av-nf-eq-bar" />
                                  </div>
                                  <span className="text-[13px] font-bold text-white tracking-tight whitespace-nowrap drop-shadow">
                                    Now Playing
                                  </span>
                                </div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  onSelectEpisode(ep.episode_number);
                                  setIsEpisodesOpen(false);
                                }}
                                aria-label={`Play Episode ${ep.episode_number}`}
                                className="group/playthumb relative w-[205px] aspect-video rounded-sm overflow-hidden bg-black shrink-0 border border-white/15 hover:border-white/70 transition-colors cursor-pointer"
                              >
                                {thumbSrc && (
                                  <img
                                    src={thumbSrc}
                                    alt={epLabel}
                                    className="w-full h-full object-cover group-hover/playthumb:scale-105 transition-transform duration-200"
                                  />
                                )}
                                <div className="absolute inset-0 bg-black/30 group-hover/playthumb:bg-black/15 transition-colors flex items-center justify-center">
                                  <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-black/60 border-2 border-white text-white shadow-lg group-hover/playthumb:scale-110 transition-transform">
                                    <Play className="h-5 w-5 fill-white ml-0.5" />
                                  </span>
                                </div>
                              </button>
                            )}

                            <p className="min-w-0 flex-1 text-[13.5px] leading-relaxed text-white/85 line-clamp-5">
                              {epDesc}
                            </p>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <button
                        key={ep.episode_number}
                        type="button"
                        onClick={() => setExpandedDrawerEp(ep.episode_number)}
                        className="w-full flex items-center gap-3.5 px-5 py-4 text-left border-b border-white/[0.08] bg-transparent hover:bg-white/[0.08] transition-colors cursor-pointer"
                      >
                        <span className="text-[15.5px] font-bold text-white/90 min-w-[26px] tabular-nums shrink-0">
                          {ep.episode_number}
                        </span>
                        <span className="text-[15.5px] font-semibold text-white/90 truncate flex-1">
                          {epLabel}
                        </span>
                        <div className="w-[82px] h-[2.5px] bg-white/25 overflow-hidden shrink-0">
                          {barPct > 0 && (
                            <div
                              className="h-full bg-[#e50914]"
                              style={{ width: `${barPct}%` }}
                            />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div
              ref={episodesDrawerRef}
              className="av-nf-episodes-overlay"
            onPointerDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onTouchMove={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              if (isSeasonMenuOpen) setIsSeasonMenuOpen(false);
            }}
            onWheel={(e) => e.stopPropagation()}
          >
            {/* Top Header: Back Arrow (left) + Season Selector Dropdown (right) */}
            <div className="av-nf-episodes-header">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsEpisodesOpen(false);
                }}
                aria-label="Back to video"
                className="inline-flex h-10 w-10 items-center justify-center rounded-full text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
              >
                <ArrowLeft className="h-6 w-6" />
              </button>

              <div className="relative">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if ((seasons && seasons.length > 1) || (episodeChunks && episodeChunks.length > 1)) {
                      setIsSeasonMenuOpen((prev) => !prev);
                    }
                  }}
                  aria-haspopup="listbox"
                  aria-expanded={isSeasonMenuOpen}
                  className="inline-flex items-center gap-2.5 rounded-md bg-[#26262b] hover:bg-[#32323a] border border-white/12 px-4 py-2 text-[14px] sm:text-[15px] font-semibold text-white transition-colors cursor-pointer max-w-[65vw]"
                >
                  <span className="truncate">{currentSeasonLabel}</span>
                  <ChevronDown
                    className={`h-4 w-4 text-white/80 shrink-0 transition-transform duration-150 ${
                      isSeasonMenuOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {isSeasonMenuOpen && (
                  <div
                    role="listbox"
                    onClick={(e) => e.stopPropagation()}
                    className="absolute right-0 mt-2 w-64 max-h-[55vh] overflow-y-auto rounded-lg border border-white/15 bg-[#18181d]/98 shadow-2xl backdrop-blur-md py-1.5 z-30"
                  >
                    {!useArcSwitcher && seasons && seasons.length > 1 && onSelectSeason
                      ? seasons.map((season) => (
                          <button
                            key={season.mal_id}
                            type="button"
                            onClick={() => {
                              setIsSeasonMenuOpen(false);
                              if (!season.is_current) {
                                setIsEpisodesOpen(false);
                                onSelectSeason(season.mal_id);
                              }
                            }}
                            className={`w-full flex items-center justify-between gap-2 px-4 py-2.5 text-left text-sm transition-colors cursor-pointer ${
                              season.is_current
                                ? "bg-white/10 text-white font-bold"
                                : "text-white/80 hover:bg-white/[0.07] hover:text-white"
                            }`}
                          >
                            <span className="truncate">{season.label}</span>
                            {season.is_current && (
                              <Check className="h-4 w-4 text-[#e50914] shrink-0" />
                            )}
                          </button>
                        ))
                      : episodeChunks?.map((chunk, idx) => (
                          <button
                            key={chunk.label}
                            type="button"
                            onClick={() => {
                              setActiveEpChunkIdx(idx);
                              setIsSeasonMenuOpen(false);
                            }}
                            className={`w-full flex items-center justify-between gap-2 px-4 py-2.5 text-left text-sm transition-colors cursor-pointer ${
                              idx === activeEpChunkIdx
                                ? "bg-white/10 text-white font-bold"
                                : "text-white/80 hover:bg-white/[0.07] hover:text-white"
                            }`}
                          >
                            <span className="truncate">{chunk.label}</span>
                            {idx === activeEpChunkIdx && (
                              <Check className="h-4 w-4 text-[#e50914] shrink-0" />
                            )}
                          </button>
                        ))}
                  </div>
                )}
              </div>
            </div>

            {/* Horizontal Scrollable Row of Episode Cards */}
            <div className="relative flex-1 min-h-0 flex items-center group/eprow">
              {/* Desktop Left Scroll Button */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  scrollEpisodesRow("left");
                }}
                aria-label="Scroll episodes left"
                className="hidden md:flex absolute left-2 z-20 h-11 w-11 items-center justify-center rounded-full bg-black/75 border border-white/15 text-white opacity-0 group-hover/eprow:opacity-100 hover:bg-black/95 transition-opacity cursor-pointer"
              >
                <ChevronLeft className="h-6 w-6" />
              </button>

              <div
                ref={episodesRowRef}
                className="av-nf-episodes-row"
                onWheel={(e) => {
                  const el = episodesRowRef.current;
                  if (!el) return;
                  if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                    el.scrollLeft += e.deltaY;
                  }
                }}
              >
                {visibleOverlayEpisodes.map((ep) => {
                  const isActive = ep.episode_number === episodeNumber;
                  const epLabel = ep.title?.trim() || `Episode ${ep.episode_number}`;
                  const barPct = ep.isWatched
                    ? 100
                    : Math.min(100, Math.max(0, ep.progressPercent || 0));
                  const thumbSrc = ep.thumbnail || poster;
                  const durLabel = ep.duration || formattedDurationLabel;
                  const airedText = formatAiredDate(ep.aired);
                  const epDesc =
                    ep.synopsis?.trim() ||
                    animeSynopsis?.trim() ||
                    ep.title_japanese?.trim() ||
                    (airedText
                      ? `Episode ${ep.episode_number} of ${displaySeriesTitle}. Originally aired ${airedText}.`
                      : `Watch Episode ${ep.episode_number} of ${displaySeriesTitle}.`);

                  return (
                    <button
                      key={ep.episode_number}
                      ref={(el) => {
                        if (isActive) activeDrawerEpRef.current = el;
                      }}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectEpisode(ep.episode_number);
                        setIsEpisodesOpen(false);
                      }}
                      className="av-nf-episode-card group/card text-left cursor-pointer"
                    >
                      {/* 16:9 Rounded Thumbnail with Centered Play Icon */}
                      <div
                        className={`relative w-full aspect-video rounded-md overflow-hidden bg-[#18181d] border transition-transform duration-150 group-hover/card:scale-[1.02] ${
                          isActive ? "border-white/80" : "border-white/10"
                        }`}
                      >
                        {thumbSrc && (
                          <img
                            src={thumbSrc}
                            alt={epLabel}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                        )}
                        <div className="absolute inset-0 bg-black/25 group-hover/card:bg-black/15 transition-colors flex items-center justify-center">
                          <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-black/55 border-2 border-white/95 text-white shadow-lg group-hover/card:scale-110 transition-transform">
                            <Play className="h-5 w-5 fill-white ml-0.5" />
                          </span>
                        </div>

                        {isActive && (
                          <span className="absolute top-2 left-2 rounded bg-[#e50914] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white shadow">
                            Now Playing
                          </span>
                        )}

                        {barPct > 0 && (
                          <div className="absolute inset-x-0 bottom-0 h-1 bg-white/25">
                            <div
                              className="h-full bg-[#e50914]"
                              style={{ width: `${barPct}%` }}
                            />
                          </div>
                        )}
                      </div>

                      {/* Episode Number & Bold Title */}
                      <div className="mt-2.5 flex items-start justify-between gap-2">
                        <h4 className="text-[14px] sm:text-[15px] font-bold text-white leading-snug line-clamp-2">
                          {epLabel.toLowerCase() === `episode ${ep.episode_number}`
                            ? epLabel
                            : `${ep.episode_number}. ${epLabel}`}
                        </h4>
                        {ep.filler && (
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-300 shrink-0 mt-0.5">
                            Filler
                          </span>
                        )}
                      </div>

                      {/* Muted Duration */}
                      <p className="mt-1 text-[12px] font-medium text-white/50 tabular-nums">
                        {durLabel}
                      </p>

                      {/* 3–4 Line Description */}
                      <p className="mt-1.5 text-[12.5px] sm:text-[13px] leading-snug text-white/75 line-clamp-4">
                        {epDesc}
                      </p>
                    </button>
                  );
                })}
              </div>

              {/* Desktop Right Scroll Button */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  scrollEpisodesRow("right");
                }}
                aria-label="Scroll episodes right"
                className="hidden md:flex absolute right-2 z-20 h-11 w-11 items-center justify-center rounded-full bg-black/75 border border-white/15 text-white opacity-0 group-hover/eprow:opacity-100 hover:bg-black/95 transition-opacity cursor-pointer"
              >
                <ChevronRight className="h-6 w-6" />
              </button>
            </div>
          </div>
          )
        )}

        {/* Netflix-Style Full-Screen Audio & Subtitles / Subtitle Style Overlay */}
        {audioSubView && (() => {
          const playerTracks = getPlayerSubtitleTracks();
          const displayedSubTracks =
            playerTracks.length > 0
              ? playerTracks.map((t, idx) => ({ idx, label: t.label }))
              : subtitles.map((s, idx) => ({
                  idx,
                  label: (s.label || s.lang || `Subtitle ${idx + 1}`).trim(),
                }));

          return (
            <div
              ref={audioSubDrawerRef}
              className={
                isDesktopEpisodesMode
                  ? "av-nf-audiosub-desktop-drawer"
                  : "av-nf-audiosub-overlay"
              }
              onPointerDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              onTouchMove={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onWheel={(e) => e.stopPropagation()}
            >
              {/* Top Header */}
              <div className="av-nf-audiosub-header">
                <button
                  type="button"
                  onClick={() => {
                    if (audioSubView === "style") {
                      setAudioSubView("tracks");
                    } else {
                      setAudioSubView(null);
                    }
                  }}
                  aria-label={audioSubView === "style" ? "Back to Audio and Subtitles" : "Close Audio and Subtitles"}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-full text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                >
                  {audioSubView === "style" ? (
                    <ArrowLeft className="h-6 w-6" />
                  ) : (
                    <X className="h-6 w-6" />
                  )}
                </button>

                <div className="flex items-center gap-2.5">
                  {audioSubView === "tracks" ? (
                    <button
                      type="button"
                      onClick={() => setAudioSubView("style")}
                      className="inline-flex items-center gap-2 rounded-md border border-white/20 bg-white/[0.08] hover:bg-white/[0.15] px-4 py-2 text-sm font-semibold text-white transition-colors cursor-pointer"
                    >
                      <SlidersHorizontal className="h-4 w-4" />
                      <span>Subtitle Style</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={isDefaultSubtitleStyle}
                        onClick={resetSubtitleStyle}
                        className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-white/[0.06] hover:bg-white/[0.14] disabled:opacity-35 disabled:cursor-not-allowed px-3.5 py-2 text-xs sm:text-sm font-semibold text-white transition-colors cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Reset</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setAudioSubView(null)}
                        aria-label="Close Subtitle Style"
                        className="inline-flex h-10 w-10 items-center justify-center rounded-full text-white hover:bg-white/10 transition-colors cursor-pointer"
                      >
                        <X className="h-6 w-6" />
                      </button>
                    </>
                  )}
                </div>
              </div>

              {audioSubView === "tracks" ? (
                /* Two-Column Audio & Subtitles Layout */
                <div className="flex-1 min-h-0 max-w-3xl w-full mx-auto grid grid-cols-2 gap-6 sm:gap-14 px-2 sm:px-6 pt-2 pb-4 overflow-hidden">
                  {/* Left Column: Audio */}
                  <div className="flex flex-col min-h-0">
                    <h3 className="text-base sm:text-xl font-bold text-white mb-3 sm:mb-4 px-2 shrink-0">
                      Audio
                    </h3>
                    <div className="flex-1 overflow-y-auto overscroll-contain pr-2 space-y-1">
                      {audioOptions.map((opt) => (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => {
                            opt.onSelect();
                            setAudioSubView(null);
                          }}
                          className={`w-full flex items-center gap-3 px-2.5 py-2.5 sm:py-3 rounded-lg text-left transition-colors cursor-pointer ${
                            opt.active
                              ? "text-white font-bold bg-white/[0.08]"
                              : "text-white/65 hover:text-white hover:bg-white/[0.05] font-medium"
                          }`}
                        >
                          <span className="w-5 h-5 flex items-center justify-center shrink-0">
                            {opt.active && <Check className="h-5 w-5 text-white" />}
                          </span>
                          <span className="text-sm sm:text-base truncate">{opt.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Right Column: Subtitles */}
                  <div className="flex flex-col min-h-0">
                    <h3 className="text-base sm:text-xl font-bold text-white mb-3 sm:mb-4 px-2 shrink-0">
                      Subtitles
                    </h3>
                    <div className="flex-1 overflow-y-auto overscroll-contain pr-2 space-y-1">
                      <button
                        type="button"
                        onClick={() => handleSelectSubtitleTrack(-1)}
                        className={`w-full flex items-center gap-3 px-2.5 py-2.5 sm:py-3 rounded-lg text-left transition-colors cursor-pointer ${
                          activeSubTrackIdx === -1
                            ? "text-white font-bold bg-white/[0.08]"
                            : "text-white/65 hover:text-white hover:bg-white/[0.05] font-medium"
                        }`}
                      >
                        <span className="w-5 h-5 flex items-center justify-center shrink-0">
                          {activeSubTrackIdx === -1 && <Check className="h-5 w-5 text-white" />}
                        </span>
                        <span className="text-sm sm:text-base">Off</span>
                      </button>

                      {displayedSubTracks.map((sub) => {
                        const isActive = activeSubTrackIdx === sub.idx;
                        return (
                          <button
                            key={`${sub.idx}-${sub.label}`}
                            type="button"
                            onClick={() => handleSelectSubtitleTrack(sub.idx)}
                            className={`w-full flex items-center gap-3 px-2.5 py-2.5 sm:py-3 rounded-lg text-left transition-colors cursor-pointer ${
                              isActive
                                ? "text-white font-bold bg-white/[0.08]"
                                : "text-white/65 hover:text-white hover:bg-white/[0.05] font-medium"
                            }`}
                          >
                            <span className="w-5 h-5 flex items-center justify-center shrink-0">
                              {isActive && <Check className="h-5 w-5 text-white" />}
                            </span>
                            <span className="text-sm sm:text-base truncate">{sub.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : (
                /* Clean Full-Screen Subtitle Style View */
                <div className="flex-1 min-h-0 max-w-3xl w-full mx-auto px-3 sm:px-6 pb-4 overflow-y-auto overscroll-contain flex flex-col justify-center gap-5 sm:gap-7">
                  {/* Live Preview */}
                  <div className="w-full rounded-xl bg-white/[0.05] py-4 sm:py-6 px-4 flex items-center justify-center text-center min-h-[68px] sm:min-h-[84px]">
                    <span
                      style={{
                        color: subtitleStyle.color,
                        backgroundColor: activeSubBg.bg,
                        backdropFilter: activeSubBg.backdrop,
                        WebkitBackdropFilter: activeSubBg.backdrop,
                        textShadow: activeSubEdge.shadow,
                        padding: `${activeSubBg.padY} ${activeSubBg.padX}`,
                        fontSize: `${previewFontSize}px`,
                        borderRadius: "6px",
                        fontWeight: 600,
                        lineHeight: 1.3,
                      }}
                    >
                      Sample subtitle text
                    </span>
                  </div>

                  {/* Clean 2x2 Controls Grid (visible at a glance without cramped scrolling) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-10 gap-y-5">
                    {/* Text Size (single clean segmented row, no duplicate % readouts) */}
                    <div className="space-y-2.5">
                      <p className="text-xs font-bold uppercase tracking-wider text-white/60">
                        Text Size
                      </p>
                      <div className="grid grid-cols-4 gap-2">
                        {SUBTITLE_SIZE_PRESETS.map((preset) => {
                          const active = subtitleStyle.size === preset;
                          return (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => updateSubtitleStyle((s) => ({ ...s, size: preset }))}
                              className={`h-10 rounded-lg border text-sm transition-colors cursor-pointer ${
                                active
                                  ? "border-white bg-white/15 text-white font-bold"
                                  : "border-white/15 bg-transparent text-white/70 hover:text-white hover:border-white/35 font-medium"
                              }`}
                            >
                              {preset}%
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Background */}
                    <div className="space-y-2.5">
                      <p className="text-xs font-bold uppercase tracking-wider text-white/60">
                        Background
                      </p>
                      <div className="grid grid-cols-4 gap-2">
                        {SUBTITLE_BG_OPTIONS.map((opt) => {
                          const active = subtitleStyle.background === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() =>
                                updateSubtitleStyle((s) => ({ ...s, background: opt.value }))
                              }
                              className={`h-10 rounded-lg border text-sm transition-colors cursor-pointer ${
                                active
                                  ? "border-white bg-white/15 text-white font-bold"
                                  : "border-white/15 bg-transparent text-white/70 hover:text-white hover:border-white/35 font-medium"
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Text Edge */}
                    <div className="space-y-2.5">
                      <p className="text-xs font-bold uppercase tracking-wider text-white/60">
                        Text Edge
                      </p>
                      <div className="grid grid-cols-3 gap-2">
                        {SUBTITLE_EDGE_OPTIONS.map((opt) => {
                          const active = subtitleStyle.edge === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() =>
                                updateSubtitleStyle((s) => ({ ...s, edge: opt.value }))
                              }
                              className={`h-10 rounded-lg border text-sm transition-colors cursor-pointer ${
                                active
                                  ? "border-white bg-white/15 text-white font-bold"
                                  : "border-white/15 bg-transparent text-white/70 hover:text-white hover:border-white/35 font-medium"
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Text Color */}
                    <div className="space-y-2.5">
                      <p className="text-xs font-bold uppercase tracking-wider text-white/60">
                        Text Color
                      </p>
                      <div className="flex items-center gap-3">
                        {SUBTITLE_COLOR_OPTIONS.map((opt) => {
                          const active = subtitleStyle.color === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              title={opt.label}
                              aria-label={`${opt.label} subtitle color`}
                              aria-pressed={active}
                              onClick={() =>
                                updateSubtitleStyle((s) => ({ ...s, color: opt.value }))
                              }
                              className={`inline-flex items-center gap-2 h-10 px-3 rounded-lg border text-xs sm:text-sm transition-colors cursor-pointer ${
                                active
                                  ? "border-white bg-white/15 text-white font-bold"
                                  : "border-white/15 bg-transparent text-white/70 hover:text-white hover:border-white/35 font-medium"
                              }`}
                            >
                              <span
                                className="w-3.5 h-3.5 rounded-full border border-black/40 shrink-0"
                                style={{ backgroundColor: opt.value }}
                              />
                              <span className="hidden sm:inline">{opt.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* In-Player Episode Loading Overlay (renders inside <MediaPlayer> so Fullscreen stays active) */}
        {isLoadingStream && (
          <div className="absolute inset-0 z-50 bg-black flex items-center justify-center select-none overflow-hidden">
            {poster && (
              <div
                className="absolute inset-0 bg-cover bg-center opacity-15 blur-xl scale-105"
                style={{ backgroundImage: `url(${poster})` }}
              />
            )}
            <div className="absolute inset-0 bg-black/70" />
            <div
              className="av-nf-spinner relative z-10"
              role="status"
              aria-label="Loading stream"
            />
          </div>
        )}

        {/* Friendly Non-Error Notice for Theatrical Movies Awaiting Official Digital Release */}
        {!isLoadingStream && !activeSrc && theatricalNotice && (
          <div className="absolute inset-0 z-50 bg-[#09090b]/90 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center space-y-4 animate-fade-in select-none overflow-hidden">
            {poster && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-15 blur-xl scale-110"
                style={{ backgroundImage: `url(${poster})` }}
              />
            )}
            <div className="relative z-10 flex flex-col items-center space-y-3.5 max-w-md">
              <div className="w-12 h-12 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
                <Film className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-widest text-amber-400">
                  Theatrical Release · Awaiting Digital
                </p>
                <h3 className="text-base sm:text-lg font-bold text-white">
                  No Official Digital Stream Yet
                </h3>
                <p className="text-xs sm:text-sm text-neutral-300 leading-relaxed">
                  &ldquo;{theatricalNotice.title}&rdquo;
                  {theatricalNotice.releaseDate
                    ? ` premiered in theaters (${theatricalNotice.releaseDate}). `
                    : " is a theatrical movie release. "}
                  There is no official Blu-ray or digital streaming release yet — nothing is broken, and it will appear here automatically once released.
                </p>
              </div>

              <div className="flex items-center justify-center gap-2.5 flex-wrap pt-1">
                {theatricalNotice.trailerUrl && (
                  <a
                    href={theatricalNotice.trailerUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 h-9 px-4 rounded-lg text-xs font-semibold bg-white text-black hover:bg-neutral-200 transition-colors cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-black" />
                    Watch Official Trailer
                  </a>
                )}
                <Link
                  to="/"
                  className="inline-flex items-center gap-2 h-9 px-4 rounded-lg text-xs font-semibold bg-white/[0.08] hover:bg-white/[0.15] text-white border border-white/15 transition-colors"
                >
                  <Home className="w-3.5 h-3.5" />
                  Back to Home
                </Link>
              </div>
            </div>
          </div>
        )}

        {/* In-Player Stream Error & Quick Server Switch Overlay (also visible inside Fullscreen) */}
        {!theatricalNotice && activeErrorMessage && (
          <div className="absolute inset-0 z-50 bg-black/85 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center space-y-4 animate-fade-in select-none">
            <div className="w-14 h-14 rounded-full bg-destructive/20 border border-destructive/40 flex items-center justify-center text-destructive">
              <AlertCircle className="w-7 h-7" />
            </div>
            <div className="space-y-1.5 max-w-md">
              <h3 className="text-base sm:text-lg font-bold text-white">
                {streamError ? "No Streaming Sources Available" : "Stream Temporarily Unavailable"}
              </h3>
              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                {streamError
                  ? streamError
                  : `${
                      serverName
                        ? `"${getCleanServerName(serverName)}" encountered an error loading this episode.`
                        : "This server encountered an error loading this episode."
                    }${
                      availableServers && availableServers.length > 1
                        ? " Please switch to another available server below or retry."
                        : " The upstream link may have expired. Please click Retry below."
                    }`}
              </p>
            </div>

            {!streamError && availableServers && availableServers.length > 1 && onSelectServer && (
              <div className="space-y-2 pt-1 w-full max-w-md">
                <p className="text-[11px] font-bold uppercase tracking-wider text-primary">Switch Server:</p>
                <div className="flex flex-wrap gap-2 justify-center">
                  {availableServers.map((srv, idx) => (
                    <button
                      key={srv.id || idx}
                      type="button"
                      onClick={() => {
                        setPlaybackError(null);
                        onSelectServer(idx);
                      }}
                      className="px-3.5 py-1.5 rounded-full text-xs font-semibold bg-secondary/80 hover:bg-primary hover:text-white text-foreground border border-border/50 hover:border-primary transition-all cursor-pointer"
                    >
                      {getCleanServerName(srv.name, idx)}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center gap-3 justify-center flex-wrap pt-1">
              {lastPlaybackTimeRef.current > 3 && (
                <button
                  type="button"
                  onClick={attemptRecovery}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-xs font-bold bg-primary text-white hover:bg-primary/90 shadow-lg cursor-pointer transition-all"
                >
                  <Play className="w-3.5 h-3.5 fill-white" />
                  Resume from {formatTime(lastPlaybackTimeRef.current)}
                </button>
              )}

              {onRetry && (
                <button
                  type="button"
                  onClick={() => {
                    setPlaybackError(null);
                    onRetry();
                  }}
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold shadow-lg cursor-pointer transition-all ${
                    lastPlaybackTimeRef.current > 3
                      ? "bg-secondary text-foreground hover:bg-secondary/80 border border-border/50"
                      : "bg-white text-black hover:bg-white/90"
                  }`}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {lastPlaybackTimeRef.current > 3 ? "Reload Video" : "Retry Stream"}
                </button>
              )}

              {onReport && (
                <button
                  type="button"
                  onClick={onReport}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 shadow-lg cursor-pointer transition-all"
                >
                  <Flag className="w-3.5 h-3.5 text-amber-400" />
                  Report Broken Video
                </button>
              )}
            </div>
          </div>
        )}
      </MediaPlayer>
    </div>
  );
}

export default VideoPlayer;

import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useLocation, useNavigate, Link } from "react-router-dom";
import {
  ArrowLeft,
  Star,
  Calendar,
  Play,
  AlertCircle,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useAnimeDetail, useAnimeEpisodes } from "@/hooks/useAnime";
import { useWatchHistory, useWatchlist } from "@/hooks/useWatchHistory";
import { getRecentLocalHistory, isEpisodeFinished } from "@/lib/watchProgress";
import { EpisodeList } from "@/components/anime/EpisodeList";
import { AnimeSeasons } from "@/components/anime/AnimeSeasons";
import { GenreBadge } from "@/components/anime/GenreBadge";
import { WatchlistButton } from "@/components/anime/WatchlistButton";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { formatScore } from "@/lib/utils";
import { useTitleLanguage } from "@/contexts/TitleLanguageContext";
import { animeDetailPath, animeWatchPath, parseAnimeIdParam } from "@/lib/animeRoutes";
import { useToast } from "@/contexts/ToastContext";
import type { Anime } from "@/types";

function extractYoutubeId(trailer: Anime["trailer"] | null | undefined): string | null {
  if (!trailer) return null;
  if (trailer.youtube_id && /^[a-zA-Z0-9_-]{11}$/.test(trailer.youtube_id)) {
    return trailer.youtube_id;
  }
  const raw = (trailer as { embed_url?: string | null }).embed_url || trailer.url || "";
  const match = raw.match(
    /(?:youtube(?:-nocookie)?\.com\/(?:embed\/|watch\?v=)|youtu\.be\/)([a-zA-Z0-9_-]{11})/
  );
  return match ? match[1] : null;
}

const TRAILER_MUTED_STORAGE_KEY = "aniverse:trailer-muted";

function getStoredTrailerMuted(): boolean {
  try {
    return window.localStorage?.getItem(TRAILER_MUTED_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function setStoredTrailerMuted(muted: boolean): void {
  try {
    window.localStorage?.setItem(TRAILER_MUTED_STORAGE_KEY, muted ? "true" : "false");
  } catch {
    // Ignore storage errors
  }
}

export function AnimePage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const animeId = parseAnimeIdParam(id);
  const initialAnime = (location.state as { anime?: Anime } | null)?.anime ?? null;

  const handleBack = () => {
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate("/");
    }
  };

  const [synopsisExpanded, setSynopsisExpanded] = useState(false);
  const [trailerReady, setTrailerReady] = useState(false);
  const [trailerMuted, setTrailerMuted] = useState(true);
  const userWantsMutedRef = useRef<boolean>(getStoredTrailerMuted());
  const trailerIframeRef = useRef<HTMLIFrameElement | null>(null);
  const trailerPlayingRef = useRef(false);
  const trailerTriedUnmuteRef = useRef(false);
  const trailerRevealTimerRef = useRef<number | undefined>(undefined);
  const trailerFallbackTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    setSynopsisExpanded(false);
    setTrailerReady(false);
    userWantsMutedRef.current = getStoredTrailerMuted();
    setTrailerMuted(true);
    trailerPlayingRef.current = false;
    trailerTriedUnmuteRef.current = false;
  }, [animeId]);

  const { anime, loading: detailLoading, error: detailError, retry } = useAnimeDetail(
    animeId,
    initialAnime
  );
  const youtubeId = extractYoutubeId(anime?.trailer);

  useEffect(() => {
    if (!youtubeId) return;

    const sendCommand = (func: string) => {
      try {
        trailerIframeRef.current?.contentWindow?.postMessage(
          JSON.stringify({ event: "command", func, args: [] }),
          "*"
        );
      } catch {
        // Ignore postMessage error
      }
    };

    const handleMessage = (event: MessageEvent) => {
      if (
        typeof event.origin !== "string" ||
        (!event.origin.includes("youtube.com") && !event.origin.includes("youtube-nocookie.com"))
      ) {
        return;
      }
      let payload: any;
      try {
        payload = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
      } catch {
        return;
      }
      if (!payload || typeof payload !== "object") return;

      let state: number | undefined;
      if (payload.event === "onStateChange" && typeof payload.info === "number") {
        state = payload.info;
      } else if (payload.event === "infoDelivery" && typeof payload.info?.playerState === "number") {
        state = payload.info.playerState;
      }

      if (state === 1) {
        // Playing — wait until YouTube's initial play/pause & title overlay has completely faded out
        trailerPlayingRef.current = true;
        if (trailerFallbackTimerRef.current) {
          window.clearTimeout(trailerFallbackTimerRef.current);
          trailerFallbackTimerRef.current = undefined;
        }
        // Try unmuting once while still hidden behind the poster; if browser policy blocks it,
        // the state === 2 branch below silently re-mutes and resumes playback before reveal.
        if (!trailerTriedUnmuteRef.current) {
          trailerTriedUnmuteRef.current = true;
          if (userWantsMutedRef.current) {
            sendCommand("mute");
            setTrailerMuted(true);
          } else {
            sendCommand("unMute");
            setTrailerMuted(false);
          }
        }
        if (!trailerRevealTimerRef.current) {
          trailerRevealTimerRef.current = window.setTimeout(() => {
            setTrailerReady(true);
            trailerRevealTimerRef.current = undefined;
          }, 2300);
        }
      } else if (state === 0 || state === 2) {
        // Ended or paused — hide iframe behind poster so YT controls/endscreen never show
        trailerPlayingRef.current = false;
        if (trailerRevealTimerRef.current) {
          window.clearTimeout(trailerRevealTimerRef.current);
          trailerRevealTimerRef.current = undefined;
        }
        setTrailerReady(false);
        if (state === 0) {
          sendCommand("playVideo");
        } else if (state === 2 && !userWantsMutedRef.current && trailerTriedUnmuteRef.current) {
          // Browser blocked unmuted playback — fall back to instant muted playback
          setTrailerMuted(true);
          sendCommand("mute");
          sendCommand("playVideo");
        }
      }
    };

    window.addEventListener("message", handleMessage);
    return () => {
      window.removeEventListener("message", handleMessage);
      if (trailerRevealTimerRef.current) {
        window.clearTimeout(trailerRevealTimerRef.current);
        trailerRevealTimerRef.current = undefined;
      }
      if (trailerFallbackTimerRef.current) {
        window.clearTimeout(trailerFallbackTimerRef.current);
        trailerFallbackTimerRef.current = undefined;
      }
    };
  }, [youtubeId]);
  const { episodes, loading: episodesLoading } = useAnimeEpisodes(animeId);
  const { history } = useWatchHistory();
  const { addToWatchlist, removeFromWatchlist, isInWatchlist } = useWatchlist();
  const { formatTitle, language } = useTitleLanguage();
  const toast = useToast();

  // Compute resume episode from local + cloud history for this anime
  const resumeEpisode = useMemo(() => {
    let bestEp: number | null = null;
    let bestFinished = false;
    let bestTime = -1;

    for (const item of getRecentLocalHistory()) {
      if (item.animeId === animeId && item.durationSeconds > 0 && item.updatedAt > bestTime) {
        bestTime = item.updatedAt;
        bestEp = item.episodeNumber;
        bestFinished = isEpisodeFinished(item.progressSeconds, item.durationSeconds);
      }
    }

    for (const h of history) {
      if (h.anime_id === animeId && h.duration_seconds > 0) {
        const hTime = h.watched_at ? new Date(h.watched_at).getTime() : 0;
        if (hTime > bestTime || (bestEp !== null && h.episode_number > bestEp)) {
          bestTime = hTime;
          bestEp = h.episode_number;
          bestFinished = isEpisodeFinished(h.progress_seconds, h.duration_seconds);
        }
      }
    }

    if (bestEp === null) return null;
    const targetEp = bestFinished ? bestEp + 1 : bestEp;
    const totalCount = anime?.episodes || episodes.length || null;
    if (totalCount && targetEp > totalCount) return bestEp;
    return targetEp;
  }, [animeId, history, anime?.episodes, episodes.length]);

  useEffect(() => {
    if (anime) {
      document.title = `${formatTitle(anime)} • AniVerse`;
      const slugTitle = anime.title_english || anime.title;
      const canonical = animeDetailPath(anime.mal_id, slugTitle);
      if (window.location.pathname !== canonical) {
        window.history.replaceState(
          window.history.state,
          "",
          `${canonical}${window.location.search}${window.location.hash}`
        );
      }
    }
  }, [anime, formatTitle]);

  const isUpcoming =
    anime?.status === "Not yet aired" ||
    anime?.status === "Upcoming" ||
    anime?.status === "NOT_YET_RELEASED";

  const isRecentTheatricalMovie = useMemo(() => {
    if (!anime || isUpcoming) return false;
    if ((anime.type || "").toUpperCase() !== "MOVIE") return false;
    const rawDate = anime.aired?.from || (anime.year ? `${anime.year}-06-01` : null);
    if (!rawDate) return false;
    const parsed = Date.parse(rawDate);
    if (!Number.isFinite(parsed)) {
      return Boolean(anime.year && anime.year >= new Date().getUTCFullYear());
    }
    const ageDays = (Date.now() - parsed) / (1000 * 60 * 60 * 24);
    return ageDays < 210;
  }, [anime, isUpcoming]);

  if (detailLoading) {
    return (
      <div className="w-full pb-24 lg:pb-16 animate-pulse">
        {/* Compact Atmospheric Backdrop Skeleton */}
        <div className="relative w-full h-[200px] sm:h-[250px] lg:h-[330px] bg-card/30" />

        <div className="max-w-[1640px] mx-auto px-4 sm:px-6 lg:px-8 -mt-24 sm:-mt-28 lg:-mt-36 relative z-10">
          {/* Mobile Hero Skeleton */}
          <div className="lg:hidden space-y-5">
            <div className="flex items-end gap-4">
              <Skeleton className="w-28 sm:w-36 aspect-[2/3] shrink-0 rounded-lg bg-card border border-white/[0.06]" />
              <div className="flex-1 min-w-0 space-y-2.5 pb-1">
                <Skeleton className="h-3 w-24 bg-card" />
                <Skeleton className="h-7 w-full bg-card" />
                <Skeleton className="h-7 w-2/3 bg-card" />
                <Skeleton className="h-4 w-40 bg-card" />
              </div>
            </div>
            <div className="flex gap-2.5">
              <Skeleton className="h-11 flex-1 rounded-lg bg-card" />
              <Skeleton className="h-11 w-32 rounded-lg bg-card" />
            </div>
            <div className="space-y-2 pt-2">
              <Skeleton className="h-4 w-full bg-card" />
              <Skeleton className="h-4 w-full bg-card" />
              <Skeleton className="h-4 w-3/4 bg-card" />
            </div>
          </div>

          {/* Desktop Editorial Skeleton */}
          <div className="hidden lg:grid lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-3 space-y-5">
              <Skeleton className="w-full aspect-[2/3] rounded-xl bg-card border border-white/[0.06]" />
              <div className="bg-card/50 border border-white/[0.06] rounded-xl p-4 space-y-3">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="flex justify-between items-center py-1">
                    <Skeleton className="h-3.5 w-14 bg-muted/40" />
                    <Skeleton className="h-3.5 w-24 bg-muted/40" />
                  </div>
                ))}
              </div>
            </div>
            <div className="lg:col-span-9 space-y-6 pt-12">
              <div className="space-y-3">
                <Skeleton className="h-4 w-32 bg-card" />
                <Skeleton className="h-12 w-3/4 bg-card" />
                <Skeleton className="h-4 w-64 bg-card" />
                <div className="flex gap-3 pt-2">
                  <Skeleton className="h-11 w-44 rounded-lg bg-card" />
                  <Skeleton className="h-11 w-40 rounded-lg bg-card" />
                </div>
              </div>
              <div className="space-y-2 pt-4">
                <Skeleton className="h-4 w-full bg-card" />
                <Skeleton className="h-4 w-full bg-card" />
                <Skeleton className="h-4 w-2/3 bg-card" />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (detailError || !anime) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-16 text-center space-y-4">
        <AlertCircle className="w-12 h-12 text-destructive mx-auto" />
        <h2 className="text-xl font-bold text-foreground">Failed to load anime details</h2>
        <p className="text-sm text-muted-foreground">{detailError || "Anime not found."}</p>
        <div className="flex justify-center gap-3">
          <Button
            onClick={retry}
            className="bg-primary hover:bg-primary/90 text-white rounded-lg cursor-pointer"
          >
            <RefreshCw className="w-4 h-4 mr-2" />
            Try Again
          </Button>
          <Button asChild variant="outline" className="rounded-lg border-border/60">
            <Link to="/">Back to Home</Link>
          </Button>
        </div>
      </div>
    );
  }

  const title = formatTitle(anime);
  const image = anime.images?.webp?.large_image_url || anime.images?.jpg?.large_image_url;
  const bannerImage = anime.images?.webp?.large_image_url || anime.images?.jpg?.large_image_url;
  const synopsis = anime.synopsis || "No synopsis available.";
  const studioName = anime.studios?.[0]?.name || "Unknown Studio";
  const episodeCountLabel = anime.episodes
    ? `${anime.episodes}${anime.status === "Currently Airing" ? " (Airing)" : ""}`
    : episodes.length > 0
      ? `${episodes.length}${anime.status === "Currently Airing" ? " (Airing)" : ""}`
      : "Unknown";
  const shortRating = anime.rating ? anime.rating.split(" - ")[0] : null;
  const altTitle =
    language === "en"
      ? anime.title_japanese || anime.title
      : anime.title_japanese || anime.title_english;
  const showAltTitle = Boolean(altTitle && altTitle !== title);

  const isSaved = isInWatchlist(anime.mal_id);
  const trailerOrigin = typeof window !== "undefined" ? encodeURIComponent(window.location.origin) : "";
  // Start muted (mute=1) so browsers & mobile WebViews begin playback immediately with zero autoplay stall,
  // and omit `playlist=` so YouTube never renders Previous/Next (`|<` `>|`) center overlay icons.
  const trailerEmbedUrl = youtubeId
    ? `https://www.youtube-nocookie.com/embed/${youtubeId}?autoplay=1&mute=1&playsinline=1&controls=0&modestbranding=1&rel=0&iv_load_policy=3&disablekb=1&fs=0&enablejsapi=1${trailerOrigin ? `&origin=${trailerOrigin}` : ""}`
    : null;

  const handleTrailerLoad = () => {
    try {
      trailerIframeRef.current?.contentWindow?.postMessage(
        JSON.stringify({ event: "listening", id: 1, channel: "widget" }),
        "*"
      );
      trailerIframeRef.current?.contentWindow?.postMessage(
        JSON.stringify({ event: "command", func: "addEventListener", args: ["onStateChange"] }),
        "*"
      );
      trailerIframeRef.current?.contentWindow?.postMessage(
        JSON.stringify({ event: "command", func: "playVideo", args: [] }),
        "*"
      );
    } catch {
      // Ignore postMessage restriction
    }

    // Safety nudge in case the iframe finished loading before the listener attached
    if (trailerFallbackTimerRef.current) {
      window.clearTimeout(trailerFallbackTimerRef.current);
    }
    trailerFallbackTimerRef.current = window.setTimeout(() => {
      if (!trailerPlayingRef.current) {
        setTrailerMuted(true);
        try {
          trailerIframeRef.current?.contentWindow?.postMessage(
            JSON.stringify({ event: "command", func: "mute", args: [] }),
            "*"
          );
          trailerIframeRef.current?.contentWindow?.postMessage(
            JSON.stringify({ event: "command", func: "playVideo", args: [] }),
            "*"
          );
        } catch {
          // Ignore
        }
      }
    }, 900);
  };

  const toggleTrailerMute = () => {
    const nextMuted = !trailerMuted;
    userWantsMutedRef.current = nextMuted;
    setStoredTrailerMuted(nextMuted);
    setTrailerMuted(nextMuted);
    try {
      trailerIframeRef.current?.contentWindow?.postMessage(
        JSON.stringify({
          event: "command",
          func: nextMuted ? "mute" : "unMute",
          args: [],
        }),
        "*"
      );
      if (!nextMuted) {
        trailerIframeRef.current?.contentWindow?.postMessage(
          JSON.stringify({ event: "command", func: "playVideo", args: [] }),
          "*"
        );
      }
    } catch {
      // Ignore postMessage restriction
    }
  };

  const handleWatchlistToggle = async () => {
    try {
      if (isSaved) {
        await removeFromWatchlist(anime.mal_id);
      } else {
        await addToWatchlist({
          anime_id: anime.mal_id,
          anime_title: anime.title_english || anime.title,
          anime_image:
            anime.images?.webp?.large_image_url ||
            anime.images?.jpg?.large_image_url ||
            anime.images?.webp?.image_url ||
            anime.images?.jpg?.image_url ||
            null,
          anime_type: anime.type,
        });
      }
    } catch {
      toast.error("Couldn't update your watchlist. Please try again.");
    }
  };

  const metadataRows = [
    { label: "Type", value: anime.type ? anime.type.replace(/_/g, " ") : "N/A" },
    { label: "Episodes", value: episodeCountLabel },
    { label: "Studio", value: studioName },
    { label: "Rating", value: shortRating || "N/A" },
    { label: "Status", value: anime.status || "N/A" },
    { label: "Aired", value: anime.aired?.string || (anime.year ? String(anime.year) : "N/A") },
  ];

  const renderPrimaryAction = (fullWidth = false) => {
    if (!isUpcoming) {
      return (
        <Button
          asChild
          className={`bg-primary hover:bg-primary/90 text-white rounded-lg h-11 px-6 font-bold shadow-md shadow-primary/15 transition-colors cursor-pointer ${
            fullWidth ? "flex-1" : ""
          }`}
        >
          <Link to={animeWatchPath(anime.mal_id, resumeEpisode ?? 1, anime.title_english || anime.title)}>
            <Play className="w-4 h-4 mr-2 fill-white" />
            {resumeEpisode ? `Continue Ep ${resumeEpisode}` : "Watch Episode 1"}
          </Link>
        </Button>
      );
    }
    if (anime.trailer?.url) {
      return (
        <Button
          asChild
          className={`bg-primary hover:bg-primary/90 text-white rounded-lg h-11 px-6 font-bold shadow-md shadow-primary/15 transition-colors cursor-pointer ${
            fullWidth ? "flex-1" : ""
          }`}
        >
          <a href={anime.trailer.url} target="_blank" rel="noopener noreferrer">
            <Play className="w-4 h-4 mr-2 fill-white" />
            Watch Trailer
          </a>
        </Button>
      );
    }
    return null;
  };

  const renderWatchlistButton = (compact = false) => (
    <WatchlistButton
      isSaved={isSaved}
      onClick={handleWatchlistToggle}
      savedLabel={compact ? "Saved" : "In Watchlist"}
      unsavedLabel={compact ? "My List" : "Add to List"}
      emphasizeUnsaved={Boolean(isUpcoming && !anime.trailer?.url)}
      className={`${compact ? "px-4" : "px-5"} ${
        isUpcoming && !anime.trailer?.url ? "flex-1" : ""
      }`}
    />
  );

  const inlineMeta = (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:text-sm font-medium text-neutral-300 tabular-nums">
      {anime.score && (
        <span className="inline-flex items-center gap-1 font-bold text-amber-400">
          <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
          {formatScore(anime.score)}
        </span>
      )}
      {anime.type && (
        <>
          {anime.score && <span className="text-white/25">·</span>}
          <span className="uppercase tracking-wider text-white/90 font-semibold text-xs">
            {anime.type.replace(/_/g, " ")}
          </span>
        </>
      )}
      {anime.year && (
        <>
          <span className="text-white/25">·</span>
          <span>
            {anime.year}
            {anime.season ? ` ${anime.season.charAt(0).toUpperCase() + anime.season.slice(1)}` : ""}
          </span>
        </>
      )}
      {(anime.episodes || episodes.length > 0) && (
        <>
          <span className="text-white/25">·</span>
          <span>
            {anime.episodes || episodes.length}{" "}
            {(anime.episodes || episodes.length) === 1 ? "Ep" : "Eps"}
          </span>
        </>
      )}
      {anime.duration && (
        <>
          <span className="text-white/25 hidden sm:inline">·</span>
          <span className="hidden sm:inline text-neutral-400">{anime.duration}</span>
        </>
      )}
      {shortRating && (
        <>
          <span className="text-white/25">·</span>
          <span className="px-1.5 py-0.5 rounded bg-white/[0.08] border border-white/10 text-[10px] font-semibold text-neutral-200 tracking-wide">
            {shortRating}
          </span>
        </>
      )}
    </div>
  );

  return (
    <div className="w-full pb-24 lg:pb-16 page-enter">
      {/* Atmospheric Backdrop + Auto-Playing Muted Trailer Preview */}
      <div
        className={`relative w-full bg-[#09090b] overflow-hidden ${
          trailerEmbedUrl
            ? "h-[235px] sm:h-[295px] lg:h-[400px]"
            : "h-[200px] sm:h-[260px] lg:h-[340px]"
        }`}
      >
        <img
          src={bannerImage}
          alt=""
          aria-hidden="true"
          className={`w-full h-full object-cover object-center scale-105 transition-opacity duration-500 ${
            trailerReady ? "opacity-0" : "opacity-35 blur-sm"
          }`}
        />

        {trailerEmbedUrl && (
          <div className="pointer-events-none absolute inset-0 overflow-hidden flex items-center justify-center">
            <iframe
              ref={trailerIframeRef}
              key={youtubeId}
              src={trailerEmbedUrl}
              title={`${title} trailer preview`}
              allow="autoplay; encrypted-media; picture-in-picture"
              referrerPolicy="strict-origin-when-cross-origin"
              onLoad={handleTrailerLoad}
              className={`min-w-full min-h-full aspect-video border-0 scale-[1.42] sm:scale-[1.3] transition-opacity duration-700 ${
                trailerReady ? "opacity-80" : "opacity-0"
              }`}
            />
          </div>
        )}

        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-background via-background/60 to-black/30" />
        <div className="pointer-events-none hidden lg:block absolute inset-0 bg-gradient-to-r from-background/85 via-transparent to-transparent" />

        <button
          type="button"
          onClick={handleBack}
          aria-label="Go back"
          className="absolute top-3 left-3 sm:top-4 sm:left-6 z-20 inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-black/55 hover:bg-black/75 border border-white/15 text-white/90 text-xs font-medium backdrop-blur-sm transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back</span>
        </button>

        {trailerEmbedUrl && (
          <button
            type="button"
            onClick={toggleTrailerMute}
            aria-label={trailerMuted ? "Unmute trailer preview" : "Mute trailer preview"}
            title={trailerMuted ? "Unmute trailer" : "Mute trailer"}
            className="absolute top-3 right-3 sm:top-4 sm:right-6 z-20 inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full bg-black/55 hover:bg-black/75 border border-white/15 text-white/90 text-xs font-medium backdrop-blur-sm transition-colors cursor-pointer"
          >
            {trailerMuted ? (
              <VolumeX className="w-3.5 h-3.5" />
            ) : (
              <Volume2 className="w-3.5 h-3.5 text-primary" />
            )}
            <span className="hidden sm:inline">{trailerMuted ? "Muted" : "Sound On"}</span>
          </button>
        )}
      </div>

      {/* Main Content Container */}
      <div className="max-w-[1640px] mx-auto px-4 sm:px-6 lg:px-8 -mt-24 sm:-mt-28 lg:-mt-40 relative z-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
          {/* Desktop Left Column — Poster & Clean Hairline Metadata */}
          <aside className="hidden lg:block lg:col-span-3 space-y-5">
            <div className="aspect-[2/3] w-full rounded-xl overflow-hidden shadow-2xl border border-white/10 bg-card">
              <img src={image} alt={title} className="w-full h-full object-cover" />
            </div>

            <dl className="bg-card/60 border border-white/[0.08] rounded-xl px-4 py-3 divide-y divide-white/[0.06] text-xs">
              {metadataRows.map((row) => (
                <div key={row.label} className="flex items-center justify-between gap-3 py-2.5">
                  <dt className="text-neutral-400 shrink-0">{row.label}</dt>
                  <dd className="font-semibold text-neutral-100 text-right truncate">
                    {row.value}
                  </dd>
                </div>
              ))}
            </dl>
          </aside>

          {/* Primary Content Column (Full width on Mobile, 9 cols on Desktop) */}
          <div className="lg:col-span-9 space-y-6 lg:space-y-8">
            {/* Mobile Compact Hero Row (Poster + Title + Inline Meta Above the Fold) */}
            <div className="lg:hidden space-y-4">
              <div className="flex items-end gap-4">
                <div className="w-28 sm:w-36 aspect-[2/3] shrink-0 rounded-lg overflow-hidden shadow-2xl border border-white/12 bg-card">
                  <img src={image} alt={title} className="w-full h-full object-cover" />
                </div>
                <div className="flex-1 min-w-0 space-y-1.5 pb-0.5">
                  {showAltTitle && (
                    <p className="text-[11px] font-medium text-neutral-400 truncate">
                      {altTitle}
                    </p>
                  )}
                  <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white leading-snug line-clamp-3">
                    {title}
                  </h1>
                  {isUpcoming && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-400">
                      <Calendar className="w-3 h-3" />
                      Upcoming Release
                    </span>
                  )}
                  <div className="pt-0.5">{inlineMeta}</div>
                </div>
              </div>

              {/* Mobile Thumb-Friendly Action Row */}
              <div className="flex items-center gap-2.5">
                {renderPrimaryAction(true)}
                {renderWatchlistButton(true)}
              </div>
            </div>

            {/* Desktop Editorial Header */}
            <div className="hidden lg:block space-y-4 pt-6">
              {showAltTitle && (
                <p className="text-xs font-semibold tracking-wider text-neutral-400 uppercase truncate">
                  {altTitle}
                </p>
              )}
              <h1 className="text-4xl xl:text-5xl font-extrabold tracking-tight text-white leading-[1.08]">
                {title}
              </h1>
              <div className="flex flex-wrap items-center gap-3">
                {inlineMeta}
                {isUpcoming && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-xs font-semibold">
                    <Calendar className="w-3.5 h-3.5 text-amber-400" />
                    Upcoming Release
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                {renderPrimaryAction(false)}
                {renderWatchlistButton(false)}
              </div>
            </div>

            {/* Upcoming Notice */}
            {isUpcoming && (
              <div className="bg-amber-500/10 border border-amber-500/25 rounded-xl p-3.5 flex items-start gap-3 text-amber-200">
                <Calendar className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="text-xs sm:text-sm font-bold text-amber-300">
                    Scheduled Upcoming Release
                  </p>
                  <p className="text-xs text-amber-200/80 leading-relaxed">
                    Not yet released ({anime.aired?.string || anime.season || "Release Date TBA"}).
                    Add it to your Watchlist so you won&apos;t miss the premiere.
                  </p>
                </div>
              </div>
            )}

            {/* Recent Theatrical Movie Notice */}
            {isRecentTheatricalMovie && (
              <div className="bg-white/[0.04] border border-white/10 rounded-xl p-3.5 flex items-start gap-3 text-neutral-200">
                <Calendar className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="text-xs sm:text-sm font-bold text-white">
                    Recent Theatrical Release
                  </p>
                  <p className="text-xs text-neutral-400 leading-relaxed">
                    This film recently premiered in theaters ({anime.aired?.string || anime.year}). If digital or Blu-ray streaming isn&apos;t available yet, save it to your Watchlist and check back after its home release.
                  </p>
                </div>
              </div>
            )}

            {/* Synopsis + Genres */}
            <section className="space-y-3">
              <div className="space-y-2">
                <h2 className="text-sm font-bold uppercase tracking-wider text-neutral-400">
                  Synopsis
                </h2>
                <p
                  className={`text-neutral-300 text-sm leading-relaxed whitespace-pre-line text-left ${
                    synopsisExpanded ? "" : "line-clamp-3 lg:line-clamp-none"
                  }`}
                >
                  {synopsis}
                </p>
                {synopsis.length > 180 && (
                  <button
                    type="button"
                    onClick={() => setSynopsisExpanded((v) => !v)}
                    className="lg:hidden inline-flex items-center gap-1 text-xs font-semibold text-primary hover:text-primary/80 transition-colors cursor-pointer"
                  >
                    {synopsisExpanded ? (
                      <>
                        Show less <ChevronUp className="w-3.5 h-3.5" />
                      </>
                    ) : (
                      <>
                        Read more <ChevronDown className="w-3.5 h-3.5" />
                      </>
                    )}
                  </button>
                )}
              </div>

              {anime.genres && anime.genres.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {anime.genres.map((genre) => (
                    <GenreBadge key={genre.mal_id} name={genre.name} />
                  ))}
                </div>
              )}
            </section>

            {/* Episodes Section */}
            <section className="space-y-4 pt-4 border-t border-white/[0.08]">
              <div className="flex justify-between items-center">
                <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight">
                  Episodes
                </h2>
                {!isUpcoming && episodesLoading && episodes.length > 0 && (
                  <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span className="w-3 h-3 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                    Loading episodes...
                  </span>
                )}
              </div>

              {isUpcoming ? (
                <div className="text-center py-10 px-4 rounded-xl bg-card/40 border border-white/[0.06] space-y-2">
                  <Calendar className="w-7 h-7 text-amber-400 mx-auto" />
                  <p className="text-sm font-bold text-white">Broadcast Has Not Started</p>
                  <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                    Episodes will appear here once the series officially begins broadcasting (
                    {anime.aired?.string || anime.season || "Release Date TBA"}).
                  </p>
                </div>
              ) : (
                <EpisodeList
                  animeId={anime.mal_id}
                  animeTitle={anime.title_english || anime.title}
                  episodes={episodes}
                  loading={episodesLoading}
                  animeImage={image}
                  animeDuration={anime.duration}
                />
              )}
            </section>

            {/* Seasons & Franchise */}
            <AnimeSeasons currentAnimeId={anime.mal_id} mode="detail" />

            {/* Mobile Compact Details Grid (Clean 2-Column Below Episodes, Never Blocking Hero) */}
            <section className="lg:hidden space-y-3 pt-4 border-t border-white/[0.08]">
              <h2 className="text-sm font-bold uppercase tracking-wider text-neutral-400">
                Details
              </h2>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 bg-card/50 border border-white/[0.08] rounded-xl p-4 text-xs">
                {metadataRows.map((row) => (
                  <div key={row.label} className="space-y-0.5 min-w-0">
                    <dt className="text-neutral-500 font-medium">{row.label}</dt>
                    <dd className="text-neutral-100 font-semibold truncate">{row.value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}

export default AnimePage;

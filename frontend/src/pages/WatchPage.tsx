import { useEffect, useState, useRef, useMemo, useCallback } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { ChevronLeft, ChevronRight, AlertCircle, ArrowLeft, Play, List, Compass, Check, X, Search, LayoutGrid, Flag, Heart, Coffee, Tv, MessageSquare, Lightbulb } from "lucide-react";
import { useAnimeDetail, useAnimeEpisodes, useAnimeRecommendations, useAnimeSeasons } from "@/hooks/useAnime";
import { useEpisodeMetadata, formatAnimeDuration } from "@/hooks/useEpisodeMetadata";
import { getAnimeArcs } from "@/lib/animeArcs";
import { useSaveProgress, useWatchHistory } from "@/hooks/useWatchHistory";
import { streamApi, type SkipInterval } from "@/lib/api";
import { getLocalEpisodeProgress, saveLocalEpisodeProgress, isEpisodeFinished, getEpisodeWatchStatus } from "@/lib/watchProgress";
import { VideoPlayer } from "@/components/player/VideoPlayer";
import { ServerSelector } from "@/components/player/ServerSelector";
import { ReportModal } from "@/components/player/ReportModal";
import { DonationModal } from "@/components/shared/DonationModal";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { AnimeSeasons } from "@/components/anime/AnimeSeasons";
import { EpisodeComments } from "@/components/anime/EpisodeComments";
import type { MultiStreamResult } from "@/types";
import { useTitleLanguage } from "@/contexts/TitleLanguageContext";
import { useLayout } from "@/contexts/LayoutContext";
import { getCleanServerName } from "@/lib/serverNames";
import {
  animeDetailPath,
  animeWatchPath,
  parseAnimeIdParam,
  titleFromAnimeSlugParam,
} from "@/lib/animeRoutes";

export function WatchPage() {
  const { id, episode } = useParams<{ id: string; episode: string }>();
  const animeId = parseAnimeIdParam(id);
  const episodeNum = parseInt(episode || "", 10);
  const slugFallbackTitle = titleFromAnimeSlugParam(id);

  const navigate = useNavigate();
  const { tvMode } = useLayout();
  const tvCarouselRef = useRef<HTMLDivElement | null>(null);
  const { anime, loading: animeLoading } = useAnimeDetail(animeId);
  const { episodes, loading: episodesLoading } = useAnimeEpisodes(animeId);
  const { data: seasonsData } = useAnimeSeasons(animeId);
  const { metadata: episodeMetadata } = useEpisodeMetadata(animeId, true);
  const defaultEpisodeDuration = useMemo(() => formatAnimeDuration(anime?.duration), [anime?.duration]);
  const { saveProgress, isAuthenticated } = useSaveProgress();
  const { history } = useWatchHistory();
  const { formatTitle, language } = useTitleLanguage();
  const [cinemaMode, setCinemaMode] = useState(false);
  const { recommendations, loading: recommendationsLoading, error: recommendationsError, refetch: refetchRecommendations } = useAnimeRecommendations(animeId);

  const [multiStream, setMultiStream] = useState<MultiStreamResult | null>(null);
  const [selectedServer, setSelectedServer] = useState(0);
  const [detectedQuality, setDetectedQuality] = useState<number | null>(null);
  const [streamLoading, setStreamLoading] = useState(true);
  const [streamError, setStreamError] = useState<string | null>(null);
  const multiStreamRef = useRef<MultiStreamResult | null>(null);
  multiStreamRef.current = multiStream;
  const selectedServerRef = useRef(0);
  selectedServerRef.current = selectedServer;
  const streamErrorRef = useRef<string | null>(null);
  streamErrorRef.current = streamError;
  const [, setFailedServerIndices] = useState<Set<number>>(new Set());
  const [serverToast, setServerToast] = useState<string | null>(null);
  const [isReportOpen, setIsReportOpen] = useState(false);
  const [isDonationOpen, setIsDonationOpen] = useState(false);
  const [initialTime, setInitialTime] = useState<number>(() => {
    if (!animeId || !episodeNum) return 0;
    const local = getLocalEpisodeProgress(animeId, episodeNum);
    return local ? local.progressSeconds : 0;
  });
  const currentPlaybackTimeRef = useRef<number>(initialTime);
  const currentDurationRef = useRef<number>(0);
  const initializedEpisodeKeyRef = useRef<string>("");
  const preferredCategoryRef = useRef<string | null>(null);
  const lastAnimeIdRef = useRef<number>(animeId);
  const failedServerIndicesRef = useRef<Set<number>>(new Set());
  const hasFetchedBackendFallbackRef = useRef<boolean>(false);
  const lastLocalSaveRef = useRef<number>(0);
  const lastRemoteSaveRef = useRef<number>(0);
  const [activeRangeIndex, setActiveRangeIndex] = useState(0);
  const recommendationsScrollRef = useRef<HTMLDivElement>(null);
  const [showRecommendationsLeft, setShowRecommendationsLeft] = useState(false);
  const [showRecommendationsRight, setShowRecommendationsRight] = useState(true);
  const [skips, setSkips] = useState<SkipInterval[]>([]);
  const [autoSkip, setAutoSkip] = useState<boolean>(() => {
    try {
      return localStorage.getItem("aniverse:autoSkip") === "true";
    } catch {
      return false;
    }
  });

  const toggleAutoSkip = () => {
    setAutoSkip((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("aniverse:autoSkip", String(next));
      } catch {
        // Ignore storage errors (private mode)
      }
      return next;
    });
  };

  const [autoNext, setAutoNext] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem("aniverse:autoNext");
      return stored === null ? true : stored === "true";
    } catch {
      return true;
    }
  });

  const toggleAutoNext = () => {
    setAutoNext((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("aniverse:autoNext", String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  // Scroll window to top when watching a new anime or episode (skip if staying in fullscreen)
  useEffect(() => {
    if (!document.fullscreenElement) {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }
  }, [animeId, episodeNum]);

  // Fetch intro/outro timestamps (AniSkip) once per episode after actual duration is known
  // (or after a brief fallback delay if duration metadata is unavailable)
  const [videoDurationForSkips, setVideoDurationForSkips] = useState(0);
  const [synopsisExpanded, setSynopsisExpanded] = useState(false);
  const [tvCommentsOpen, setTvCommentsOpen] = useState(false);

  useEffect(() => {
    setSkips([]);
    setVideoDurationForSkips(0);
    setSynopsisExpanded(false);
    setTvCommentsOpen(false);
  }, [animeId, episodeNum]);

  useEffect(() => {
    setDetectedQuality(null);
  }, [animeId, episodeNum, selectedServer]);

  useEffect(() => {
    const docTitle = anime ? formatTitle(anime) : slugFallbackTitle || `Episode ${episodeNum}`;
    document.title = `${docTitle} • Ep ${episodeNum} • AniVerse`;
    if (anime && animeId && episodeNum) {
      const canonical = animeWatchPath(animeId, episodeNum, anime.title_english || anime.title);
      if (window.location.pathname !== canonical) {
        window.history.replaceState(
          window.history.state,
          "",
          `${canonical}${window.location.search}${window.location.hash}`
        );
      }
    }
  }, [anime, animeId, episodeNum, formatTitle, slugFallbackTitle]);

  useEffect(() => {
    let cancelled = false;
    if (!animeId || !episodeNum) return;

    const runLookup = (dur: number) => {
      streamApi.getSkipTimes(animeId, episodeNum, dur).then((res) => {
        if (!cancelled && res.skips?.length) {
          setSkips(res.skips);
        }
      });
    };

    if (videoDurationForSkips > 0) {
      runLookup(videoDurationForSkips);
      return () => {
        cancelled = true;
      };
    }

    const fallbackTimer = window.setTimeout(() => runLookup(0), 3000);
    return () => {
      cancelled = true;
      window.clearTimeout(fallbackTimer);
    };
  }, [animeId, episodeNum, videoDurationForSkips]);

  const updateRecommendationsScrollState = useCallback(() => {
    const el = recommendationsScrollRef.current;
    if (!el) return;

    setShowRecommendationsLeft(el.scrollLeft > 15);
    setShowRecommendationsRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 15);
  }, []);

  const scrollRecommendations = (direction: "left" | "right") => {
    const el = recommendationsScrollRef.current;
    if (!el) return;

    const scrollAmount = Math.max(300, el.clientWidth * 0.75);
    el.scrollBy({
      left: direction === "left" ? -scrollAmount : scrollAmount,
      behavior: "smooth",
    });
    setTimeout(updateRecommendationsScrollState, 350);
  };

  const handleWheelRecommendations = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = recommendationsScrollRef.current;
    if (!el) return;
    if (Math.abs(e.deltaX) < Math.abs(e.deltaY) && Math.abs(e.deltaY) > 5) {
      el.scrollLeft += e.deltaY;
    }
  };

  const [episodeSearch, setEpisodeSearch] = useState("");
  const [highlightedEp, setHighlightedEp] = useState<number | null>(null);
  const [viewMode, setViewMode] = useState<"list" | "grid">("list");
  const activeEpisodeRef = useRef<HTMLButtonElement | null>(null);
  const episodeItemRefs = useRef<Map<number, HTMLButtonElement>>(new Map());

  // Reset jump highlight when switching anime
  useEffect(() => {
    setEpisodeSearch("");
    setHighlightedEp(null);
  }, [animeId]);

  const customArcs = useMemo(() => {
    const maxEp = episodes.reduce((m, ep) => Math.max(m, ep.episode_number), 0);
    return getAnimeArcs(animeId, maxEp);
  }, [animeId, episodes]);

  // Compute episode ranges (named Arcs when available e.g. One Piece; else 25 per batch in List View or 100/50 in Grid View)
  const ranges = useMemo<Array<{ label: string; start: number; end: number }>>(() => {
    if (customArcs && customArcs.length > 0) {
      return customArcs;
    }
    const CHUNK_SIZE =
      viewMode === "list"
        ? 25
        : episodes.length > 200
          ? 100
          : 50;
    const list: Array<{ label: string; start: number; end: number }> = [];
    const sorted = [...episodes].sort((a, b) => a.episode_number - b.episode_number);
    for (let i = 0; i < sorted.length; i += CHUNK_SIZE) {
      const start = sorted[i].episode_number;
      const end = sorted[Math.min(i + CHUNK_SIZE - 1, sorted.length - 1)].episode_number;
      list.push({ label: `Ep ${start}–${end}`, start, end });
    }
    return list;
  }, [customArcs, episodes, viewMode]);

  // Auto-select range index containing the current episode
  useEffect(() => {
    if (ranges.length > 0) {
      const idx = ranges.findIndex((r) => episodeNum >= r.start && episodeNum <= r.end);
      if (idx !== -1) {
        setActiveRangeIndex(idx);
      }
    }
  }, [episodeNum, ranges]);

  const trimmedEpSearch = episodeSearch.trim();
  const numericEpSearch = /^\d+$/.test(trimmedEpSearch) ? parseInt(trimmedEpSearch, 10) : null;

  // Jump to Episode: auto-switch range and scroll/highlight the matching episode
  useEffect(() => {
    if (numericEpSearch === null) {
      setHighlightedEp(null);
      return;
    }
    const exists = episodes.some((ep) => ep.episode_number === numericEpSearch);
    if (!exists) {
      setHighlightedEp(null);
      return;
    }
    const idx = ranges.findIndex((r) => numericEpSearch >= r.start && numericEpSearch <= r.end);
    if (idx !== -1 && idx !== activeRangeIndex) {
      setActiveRangeIndex(idx);
    }
    setHighlightedEp(numericEpSearch);
    const t = window.setTimeout(() => {
      episodeItemRefs.current.get(numericEpSearch)?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }, 60);
    return () => window.clearTimeout(t);
  }, [numericEpSearch, episodes, ranges, activeRangeIndex]);

  // Filter episodes based on text search or active range
  const displayedEpisodes = useMemo(() => {
    const sorted = [...episodes].sort((a, b) => a.episode_number - b.episode_number);

    // Non-numeric text search filters across all episodes by title/synopsis
    if (trimmedEpSearch && numericEpSearch === null) {
      const q = trimmedEpSearch.toLowerCase();
      return sorted.filter((ep) => {
        const meta = episodeMetadata[ep.episode_number];
        return (
          String(ep.episode_number).includes(q) ||
          (ep.title && ep.title.toLowerCase().includes(q)) ||
          (meta?.title && meta.title.toLowerCase().includes(q)) ||
          (meta?.synopsis && meta.synopsis.toLowerCase().includes(q))
        );
      });
    }

    const activeRange = ranges[activeRangeIndex];
    const filtered = activeRange
      ? sorted.filter((ep) => ep.episode_number >= activeRange.start && ep.episode_number <= activeRange.end)
      : sorted;
    return filtered;
  }, [episodes, ranges, activeRangeIndex, trimmedEpSearch, numericEpSearch, episodeMetadata]);

  const scrollTvCarousel = useCallback((direction: "left" | "right") => {
    if (tvCarouselRef.current) {
      tvCarouselRef.current.scrollBy({
        left: direction === "left" ? -420 : 420,
        behavior: "smooth",
      });
    }
  }, []);

  const handleTvCarouselKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    const container = tvCarouselRef.current;
    if (!container) return;

    const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>("button"));
    if (buttons.length === 0) return;

    const activeEl = document.activeElement as HTMLElement | null;
    const currentIndex = activeEl instanceof HTMLButtonElement ? buttons.indexOf(activeEl) : -1;

    let nextIndex = 0;
    if (e.key === "Home") {
      nextIndex = 0;
    } else if (e.key === "End") {
      nextIndex = buttons.length - 1;
    } else if (e.key === "ArrowRight") {
      nextIndex = currentIndex === -1 ? 0 : Math.min(buttons.length - 1, currentIndex + 1);
    } else if (e.key === "ArrowLeft") {
      nextIndex = currentIndex === -1 ? buttons.length - 1 : Math.max(0, currentIndex - 1);
    }

    e.preventDefault();
    const target = buttons[nextIndex];
    target.focus();
    target.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
  }, []);

  // Auto-scroll to center the currently active episode in view (defer while in fullscreen)
  useEffect(() => {
    const scrollActiveEpisode = () => {
      if (activeEpisodeRef.current && !document.fullscreenElement) {
        activeEpisodeRef.current.scrollIntoView({
          behavior: "smooth",
          block: "nearest",
          inline: "center",
        });
      }
    };
    const timer = setTimeout(scrollActiveEpisode, 200);
    document.addEventListener("fullscreenchange", scrollActiveEpisode);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("fullscreenchange", scrollActiveEpisode);
    };
  }, [episodeNum, activeRangeIndex, displayedEpisodes, viewMode, tvMode]);

  useEffect(() => {
    const el = recommendationsScrollRef.current;
    if (!el) return;

    const handleScroll = () => updateRecommendationsScrollState();

    el.addEventListener("scroll", handleScroll);
    window.addEventListener("resize", handleScroll);
    updateRecommendationsScrollState();
    const t1 = setTimeout(updateRecommendationsScrollState, 150);
    const t2 = setTimeout(updateRecommendationsScrollState, 500);

    return () => {
      el.removeEventListener("scroll", handleScroll);
      window.removeEventListener("resize", handleScroll);
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [recommendations, recommendationsLoading, updateRecommendationsScrollState]);

  // 1. Fetch all available streaming servers
  useEffect(() => {
    let cancelled = false;
    if (lastAnimeIdRef.current !== animeId) {
      lastAnimeIdRef.current = animeId;
      preferredCategoryRef.current = null;
    }
    setStreamLoading(true);
    setStreamError(null);
    setMultiStream(null);
    setSelectedServer(0);
    failedServerIndicesRef.current = new Set();
    hasFetchedBackendFallbackRef.current = false;
    setFailedServerIndices(new Set());
    setServerToast(null);

    streamApi
      .getStreamUrl(animeId, episodeNum, false, (lateServers) => {
        if (cancelled || lateServers.length === 0) return;
        const current = multiStreamRef.current;
        if (!current) return;

        const existingKeys = new Set(
          current.servers.map(
            (s) => `${s.name.replace(/\s*\(.*?\)/g, "").trim().toLowerCase()}-${s.category}`
          )
        );
        const freshAdditions = lateServers.filter((s) => {
          if (s.id.startsWith("zoko-")) return false;
          const k = `${s.name.replace(/\s*\(.*?\)/g, "").trim().toLowerCase()}-${s.category}`;
          if (existingKeys.has(k)) return false;
          existingKeys.add(k);
          return true;
        });
        if (freshAdditions.length === 0) return;

        const combined = [...current.servers, ...freshAdditions];
        const nextMulti: MultiStreamResult = { ...current, servers: combined };
        multiStreamRef.current = nextMulti;
        setMultiStream(nextMulti);

        const activeIdx = selectedServerRef.current;
        const activeServerObj = current.servers[activeIdx];
        const stuckOnZoko =
          Boolean(activeServerObj?.id.startsWith("zoko-")) &&
          currentPlaybackTimeRef.current <= 1;
        const shouldRecover =
          Boolean(streamErrorRef.current) ||
          failedServerIndicesRef.current.has(activeIdx) ||
          stuckOnZoko;
        if (shouldRecover) {
          const targetCat = preferredCategoryRef.current || "SUB";
          const zenithIdx = freshAdditions.findIndex(
            (s) => (s.category || "SUB") === targetCat && s.id.startsWith("megaplay-")
          );
          const novaIdx = freshAdditions.findIndex(
            (s) => (s.category || "SUB") === targetCat && s.id.startsWith("animegg-")
          );
          const relIdx = freshAdditions.findIndex(
            (s) =>
              (s.category || "SUB") === targetCat &&
              !s.id.startsWith("zoko-") &&
              !s.id.startsWith("animeunity-") &&
              !s.id.startsWith("stellar-")
          );
          const anyZenithIdx = freshAdditions.findIndex((s) => s.id.startsWith("megaplay-"));
          const anyNovaIdx = freshAdditions.findIndex((s) => s.id.startsWith("animegg-"));
          const fallbackRelIdx =
            zenithIdx !== -1
              ? zenithIdx
              : novaIdx !== -1
                ? novaIdx
                : relIdx !== -1
                  ? relIdx
                  : anyZenithIdx !== -1
                    ? anyZenithIdx
                    : anyNovaIdx !== -1
                      ? anyNovaIdx
                      : freshAdditions.findIndex(
                          (s) =>
                            !s.id.startsWith("zoko-") &&
                            !s.id.startsWith("animeunity-") &&
                            !s.id.startsWith("stellar-")
                        );
          if (fallbackRelIdx !== -1) {
            const picked = freshAdditions[fallbackRelIdx];
            setStreamError(null);
            setSelectedServer(current.servers.length + fallbackRelIdx);
            setServerToast(
              stuckOnZoko
                ? `Switched to ${picked.id.startsWith("megaplay-") ? "Zenith HD" : "Nova HD"}.`
                : "Switched to a working backup server."
            );
          }
        }
      })
      .then((res) => {
        if (!cancelled) {
          const cleanServers = (res.servers || []).filter((s) => !s.id.startsWith("zoko-"));
          if (cleanServers.length > 0) {
            const cleanRes: MultiStreamResult = {
              ...res,
              servers: cleanServers,
              default:
                res.default >= 0 && res.default < cleanServers.length ? res.default : 0,
            };
            let targetIdx = cleanRes.default >= 0 ? cleanRes.default : 0;
            const targetCat =
              preferredCategoryRef.current || (cleanRes.servers[targetIdx]?.category || "SUB");

            // Prefer the best remembered working server for this specific anime (if available)
            let savedServerName: string | null = null;
            try {
              savedServerName = localStorage.getItem(`aniverse:best-server:${animeId}`);
            } catch {
              savedServerName = null;
            }
            if (savedServerName && savedServerName.trim().toLowerCase() === "mirage hd") {
              savedServerName = null;
            }
            if (savedServerName) {
              const hasReliableAlternative = cleanRes.servers.some(
                (s) =>
                  (s.category || "SUB") === targetCat &&
                  !s.id.startsWith("zoko-") &&
                  !s.id.startsWith("animeunity-") &&
                  !s.id.startsWith("stellar-")
              );
              const savedIdx = cleanRes.servers.findIndex(
                (s, idx) =>
                  (s.category || "SUB") === targetCat &&
                  getCleanServerName(s.name, idx).toLowerCase() === savedServerName!.toLowerCase()
              );
              const savedServer = savedIdx !== -1 ? cleanRes.servers[savedIdx] : null;
              const allowSaved =
                savedIdx !== -1 &&
                (!savedServer?.id.startsWith("zoko-") || !hasReliableAlternative);
              if (allowSaved) {
                targetIdx = savedIdx;
              } else if (preferredCategoryRef.current && !savedServer?.id.startsWith("zoko-")) {
                const catIdx = cleanRes.servers.findIndex(
                  (s) => (s.category || "SUB") === preferredCategoryRef.current
                );
                if (catIdx !== -1) targetIdx = catIdx;
              }
            } else if (preferredCategoryRef.current) {
              const catIdx = cleanRes.servers.findIndex(
                (s) => (s.category || "SUB") === preferredCategoryRef.current
              );
              if (catIdx !== -1) targetIdx = catIdx;
            }
            multiStreamRef.current = cleanRes;
            setMultiStream(cleanRes);
            setSelectedServer(targetIdx);
          } else {
            setStreamError(
              res.message || "No streaming servers found for this episode."
            );
          }
          setStreamLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setStreamError(err.message || "Failed to resolve stream sources.");
          setStreamLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [animeId, episodeNum]);

  // Auto-dismiss server switch toast after 7 seconds
  useEffect(() => {
    if (!serverToast) return;
    const timer = setTimeout(() => {
      setServerToast(null);
    }, 7000);
    return () => clearTimeout(timer);
  }, [serverToast]);

  // 2. Resolve initial start time from localStorage first, then fallback to database history
  useEffect(() => {
    if (!animeId || !episodeNum) return;
    const epKey = `${animeId}:${episodeNum}`;
    const isNewEpisode = initializedEpisodeKeyRef.current !== epKey;
    if (isNewEpisode) {
      initializedEpisodeKeyRef.current = epKey;
      currentPlaybackTimeRef.current = 0;
      currentDurationRef.current = 0;
    } else if (currentPlaybackTimeRef.current > 5) {
      // Never overwrite initialTime while the viewer is actively watching this episode
      return;
    }
    const local = getLocalEpisodeProgress(animeId, episodeNum);
    if (local && local.progressSeconds > 3) {
      setInitialTime(local.progressSeconds);
      currentPlaybackTimeRef.current = local.progressSeconds;
      return;
    }
    if (history.length > 0) {
      const record = history.find(
        (h) => h.anime_id === animeId && h.episode_number === episodeNum
      );
      if (
        record &&
        record.progress_seconds > 5 &&
        !isEpisodeFinished(record.progress_seconds, record.duration_seconds)
      ) {
        setInitialTime(record.progress_seconds);
        currentPlaybackTimeRef.current = record.progress_seconds;
        return;
      }
    }
    setInitialTime(0);
    currentPlaybackTimeRef.current = 0;
  }, [history, animeId, episodeNum]);

  // 3. Flush progress on page unload / refresh
  useEffect(() => {
    const flushProgress = () => {
      const curTime = Math.floor(currentPlaybackTimeRef.current);
      const curDur = Math.floor(currentDurationRef.current);
      if (curTime > 3 && curDur > 0 && animeId && episodeNum) {
        saveLocalEpisodeProgress({
          animeId,
          episodeNumber: episodeNum,
          progressSeconds: curTime,
          durationSeconds: curDur,
          animeTitle: anime ? formatTitle(anime) : undefined,
          animeImage: anime?.images?.webp?.image_url || anime?.images?.jpg?.image_url,
        });
      }
    };

    window.addEventListener("beforeunload", flushProgress);
    return () => {
      window.removeEventListener("beforeunload", flushProgress);
      flushProgress();
    };
  }, [animeId, episodeNum, anime, formatTitle]);

  const handleProgress = (currentTime: number, duration: number) => {
    const numId = Number(animeId);
    const numEp = Number(episodeNum);
    if (!numId || isNaN(numId) || numId <= 0 || !numEp || isNaN(numEp) || numEp <= 0) return;

    currentPlaybackTimeRef.current = currentTime;
    currentDurationRef.current = duration;

    const currentRounded = Math.floor(currentTime);
    const durationRounded = Math.floor(duration);
    if (currentRounded <= 0 || durationRounded <= 0) return;

    // Update duration for AniSkip if duration became available
    if (durationRounded > 60 && Math.abs(durationRounded - videoDurationForSkips) > 5) {
      setVideoDurationForSkips(durationRounded);
    }

    const now = Date.now();

    // 1. Instant save to localStorage (throttled to at most once per 2 seconds)
    // Guarantees 0-latency resume on refresh even for guest sessions
    if (now - lastLocalSaveRef.current >= 2000) {
      lastLocalSaveRef.current = now;
      saveLocalEpisodeProgress({
        animeId: numId,
        episodeNumber: numEp,
        progressSeconds: currentRounded,
        durationSeconds: durationRounded,
        animeTitle: anime ? formatTitle(anime) : undefined,
        animeImage: anime?.images?.webp?.image_url || anime?.images?.jpg?.image_url,
      });
    }

    // 2. Debounced save to Supabase backend database (every 12 seconds) for logged-in accounts
    if (isAuthenticated) {
      if (now - lastRemoteSaveRef.current >= 12000) {
        lastRemoteSaveRef.current = now;
        const safeTitle =
          (anime ? formatTitle(anime) : null) ||
          anime?.title_english ||
          anime?.title ||
          `Episode ${numEp}`;
        saveProgress({
          anime_id: numId,
          anime_title: safeTitle,
          anime_image: anime?.images?.webp?.image_url || anime?.images?.jpg?.image_url || null,
          episode_number: numEp,
          episode_title: `Episode ${numEp}`,
          progress_seconds: currentRounded,
          duration_seconds: durationRounded,
        });
      }
    }
  };

  const handleServerChange = (index: number) => {
    // Retain playback timestamp, SUB/DUB preference, and best server for this anime
    const cur = Math.floor(currentPlaybackTimeRef.current);
    if (cur > 0) setInitialTime(cur);
    const chosen = multiStream?.servers?.[index];
    if (chosen) {
      preferredCategoryRef.current = chosen.category || "SUB";
      try {
        localStorage.setItem(
          `aniverse:best-server:${animeId}`,
          getCleanServerName(chosen.name, index)
        );
      } catch {
        // Ignore storage errors
      }
    }
    setSelectedServer(index);
  };

  const handleStreamError = useCallback(() => {
    // If the viewer was already actively watching this episode for >5s,
    // this is a mid-stream network/buffer stall, NOT a dead server.
    // Do NOT discard this server or force-switch servers!
    if (currentPlaybackTimeRef.current > 5) return;

    if (!multiStream || multiStream.servers.length === 0) return;

    const nextFailed = new Set(failedServerIndicesRef.current);
    nextFailed.add(selectedServer);
    failedServerIndicesRef.current = nextFailed;
    setFailedServerIndices(nextFailed);

    const currentServer = multiStream.servers[selectedServer];
    const currentCategory = currentServer?.category || "SUB";

    // 1. First look for another working server of the SAME category (SUB or DUB)
    let nextIndex = multiStream.servers.findIndex(
      (s, idx) => idx !== selectedServer && !nextFailed.has(idx) && (s.category || "SUB") === currentCategory
    );

    // 2. If none left in this category, look for ANY other working server
    if (nextIndex === -1) {
      nextIndex = multiStream.servers.findIndex(
        (_s, idx) => idx !== selectedServer && !nextFailed.has(idx)
      );
    }

    if (nextIndex !== -1) {
      const nextServer = multiStream.servers[nextIndex];
      const curTime = Math.floor(currentPlaybackTimeRef.current);
      if (curTime > 0) setInitialTime(curTime);

      const nextCleanName = getCleanServerName(nextServer.name, nextIndex);
      try {
        localStorage.setItem(`aniverse:best-server:${animeId}`, nextCleanName);
      } catch {
        // Ignore storage errors
      }
      setServerToast(
        `Server "${getCleanServerName(currentServer?.name, selectedServer)}" was slow or unavailable. Switched to "${nextCleanName}".`
      );
      setSelectedServer(nextIndex);
      return;
    }

    // 3. All client-resolved servers failed: automatically pull Render backup providers (e.g. AnimeHeaven MP4) once
    if (!hasFetchedBackendFallbackRef.current) {
      hasFetchedBackendFallbackRef.current = true;
      const failedUrls = new Set(multiStream.servers.map((s) => s.url));
      const requestedEpKey = `${animeId}:${episodeNum}`;
      setStreamLoading(true);
      setServerToast("Primary streaming servers failed. Trying backup servers...");

      streamApi
        .getStreamUrl(animeId, episodeNum, true)
        .then((res) => {
          if (initializedEpisodeKeyRef.current !== requestedEpKey) return;
          setStreamLoading(false);

          const servers = res.servers || [];
          const freshIdx = servers.findIndex((s) => !failedUrls.has(s.url));
          if (freshIdx !== -1) {
            const nextMap = new Set<number>();
            servers.forEach((s, idx) => {
              if (failedUrls.has(s.url)) nextMap.add(idx);
            });
            failedServerIndicesRef.current = nextMap;
            setFailedServerIndices(nextMap);
            setMultiStream(res);
            setSelectedServer(freshIdx);
            setServerToast(
              `Switched to backup server "${getCleanServerName(servers[freshIdx].name, freshIdx)}".`
            );
            return;
          }

          setServerToast(
            "All servers for this episode are currently unavailable. Click Retry or try another episode."
          );
        })
        .catch(() => {
          if (initializedEpisodeKeyRef.current !== requestedEpKey) return;
          setStreamLoading(false);
          setServerToast(
            "All servers for this episode are currently unavailable. Click Retry or try another episode."
          );
        });
      return;
    }

    setServerToast("All servers for this episode are currently unavailable. Click Retry or try another episode.");
  }, [multiStream, selectedServer, animeId, episodeNum]);

  const handleRetry = () => {
    // Preserve exact playback timestamp on retry so viewer never loses their place
    const cur = Math.floor(currentPlaybackTimeRef.current);
    if (cur > 0) setInitialTime(cur);

    // Re-trigger the stream fetch with forceFresh = true
    setStreamLoading(true);
    setStreamError(null);
    failedServerIndicesRef.current = new Set();
    hasFetchedBackendFallbackRef.current = false;
    setFailedServerIndices(new Set());
    setServerToast(null);

    streamApi
      .getStreamUrl(animeId, episodeNum, true)
      .then((res) => {
        if (res.servers && res.servers.length > 0) {
          let targetIdx = res.default >= 0 ? res.default : 0;
          if (preferredCategoryRef.current) {
            const catIdx = res.servers.findIndex(
              (s) => (s.category || "SUB") === preferredCategoryRef.current
            );
            if (catIdx !== -1) targetIdx = catIdx;
          }
          setMultiStream(res);
          setSelectedServer(targetIdx);
        } else {
          setStreamError(
            res.message || "No streaming servers found for this episode."
          );
        }
        setStreamLoading(false);
      })
      .catch((err) => {
        setStreamError(err.message || "Failed to resolve stream sources.");
        setStreamLoading(false);
      });
  };

  const canonicalSlugTitle = anime?.title_english || anime?.title || slugFallbackTitle;

  const handlePrevEpisode = () => {
    if (episodeNum > 1) {
      navigate(animeWatchPath(animeId, episodeNum - 1, canonicalSlugTitle));
    }
  };

  const handleNextEpisode = () => {
    navigate(animeWatchPath(animeId, episodeNum + 1, canonicalSlugTitle));
  };

  // Compute active server & merged skip timestamps unconditionally (before any early return)
  const activeServer = multiStream?.servers?.[selectedServer] ?? null;
  const mergedSkips = useMemo(() => {
    const serverSkips = (activeServer?.skips || []).map((s) => ({
      ...s,
      source: s.source || ("stream" as const),
    }));
    const aniskipItems = skips.map((s) => ({
      ...s,
      source: s.source || ("aniskip" as const),
    }));
    if (serverSkips.length === 0) return aniskipItems;
    // Stream-native skip timestamps are timed to this exact video file; prefer them over AniSkip
    const coveredTypes = new Set(serverSkips.map((s) => s.type));
    return [...serverSkips, ...aniskipItems.filter((s) => !coveredTypes.has(s.type))];
  }, [skips, activeServer?.skips]);

  // Only show full-page "Anime not found" when BOTH metadata AND stream sources failed to load (and not in fullscreen)
  if (
    !animeLoading &&
    !anime &&
    !streamLoading &&
    (!multiStream?.servers || multiStream.servers.length === 0) &&
    typeof document !== "undefined" &&
    !document.fullscreenElement
  ) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-16 text-center space-y-4">
        <AlertCircle className="w-12 h-12 text-destructive mx-auto" />
        <h2 className="text-xl font-bold">Anime not found</h2>
        <Button asChild className="rounded-full bg-primary">
          <Link to="/">Back to Home</Link>
        </Button>
      </div>
    );
  }

  const title = anime ? formatTitle(anime) : slugFallbackTitle || `Loading...`;
  const secondaryTitle =
    language === "en"
      ? anime?.title_japanese && anime.title_japanese !== title
        ? anime.title_japanese
        : null
      : anime?.title_english && anime.title_english !== title
        ? anime.title_english
        : null;
  const coverImage =
    anime?.images?.webp?.large_image_url || anime?.images?.jpg?.large_image_url || undefined;
  const hasNext =
    episodes.some((ep) => ep.episode_number === episodeNum + 1) ||
    (anime?.episodes ? episodeNum < anime.episodes : true);

  const handleVideoEnded = () => {
    if (autoNext && hasNext) {
      navigate(animeWatchPath(animeId, episodeNum + 1, canonicalSlugTitle));
    }
  };

  const cleanActiveServerName = activeServer ? getCleanServerName(activeServer.name, selectedServer) : "";
  const currentEpisode = episodes.find((ep) => ep.episode_number === episodeNum);
  const currentEpisodeTitle =
    currentEpisode?.title &&
    currentEpisode.title.trim().toLowerCase() !== `episode ${episodeNum}`
      ? currentEpisode.title.trim()
      : null;
  const playerEpisodes = useMemo(() => {
    const sorted = [...episodes].sort((a, b) => a.episode_number - b.episode_number);
    return sorted.map((ep) => {
      const { isWatched, progressPercent } = getEpisodeWatchStatus(
        animeId,
        ep.episode_number,
        history
      );
      const meta = episodeMetadata[ep.episode_number];
      return {
        episode_number: ep.episode_number,
        title: meta?.title || ep.title,
        title_japanese: ep.title_japanese,
        aired: meta?.aired || ep.aired,
        filler: ep.filler,
        recap: ep.recap,
        isWatched,
        progressPercent,
        thumbnail: meta?.thumbnail || null,
        synopsis: meta?.synopsis || null,
        duration: meta?.duration || defaultEpisodeDuration || null,
      };
    });
  }, [episodes, animeId, history, episodeMetadata, defaultEpisodeDuration]);
  const isMovieRelease = (anime?.type || "").toUpperCase() === "MOVIE";

  const firstSubIndex = multiStream?.servers.findIndex((s) => (s.category || "SUB") === "SUB") ?? -1;
  const firstDubIndex = multiStream?.servers.findIndex((s) => s.category === "DUB") ?? -1;

  return (
    <div className="relative min-h-screen bg-background w-full max-w-full page-enter overflow-x-hidden pb-12">
      {/* Subtle static screening-room stage tint (zero blur/animation cost) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-12 h-[420px] -z-10"
        style={{
          background:
            "radial-gradient(ellipse 70% 55% at 50% 25%, hsl(355 75% 32% / 0.14), transparent 72%)",
        }}
      />

      {/* Lights-Off Cinema Dim Scrim */}
      {cinemaMode && (
        <div
          onClick={() => setCinemaMode(false)}
          aria-label="Exit lights off mode"
          className="fixed inset-0 bg-black/85 z-30 transition-opacity duration-200 cursor-pointer"
        />
      )}

      <div className="w-full max-w-[1800px] mx-auto px-3 sm:px-6 lg:px-8 space-y-6">
        {/* Back Link */}
        <Link
          to={animeDetailPath(animeId, canonicalSlugTitle)}
          className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-white transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to {title}
        </Link>

        {/* Server Failover Toast Notification */}
        {serverToast && (
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-200 text-xs sm:text-sm animate-fade-in shadow-md">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="truncate">{serverToast}</span>
            </div>
            <button
              type="button"
              onClick={() => setServerToast(null)}
              className="p-1 hover:bg-amber-500/20 rounded text-amber-300 hover:text-white transition-colors cursor-pointer shrink-0"
              title="Dismiss"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Top Section: Player & Server (wider cinema framing in TV mode, 8 cols in standard mode) */}
        <div
          className={`grid grid-cols-1 ${
            tvMode ? "lg:grid-cols-1 max-w-[1440px] mx-auto" : "lg:grid-cols-12"
          } gap-5 lg:gap-6 items-start`}
        >
          {/* Main Player Column */}
          <div
            className={`${
              tvMode ? "w-full" : "lg:col-span-8 xl:col-span-8 2xl:col-span-9"
            } space-y-4 min-w-0 ${cinemaMode ? "relative z-40" : ""}`}
          >
            {/* Video Player Interface — kept persistently mounted so Fullscreen never exits across episodes */}
            <VideoPlayer
              src={activeServer?.url || ""}
              type={activeServer?.type || "hls"}
              category={activeServer?.category || "SUB"}
              title={`${title} — Episode ${episodeNum}`}
              animeTitle={title}
              episodeTitle={currentEpisodeTitle || undefined}
              poster={coverImage}
              isLoadingStream={streamLoading}
              theatricalNotice={
                !streamLoading && !activeServer && isMovieRelease
                  ? {
                      title,
                      releaseDate:
                        anime?.aired?.string && anime.aired.string !== "N/A"
                          ? anime.aired.string
                          : anime?.year
                            ? String(anime.year)
                            : null,
                      trailerUrl: anime?.trailer?.url || null,
                    }
                  : null
              }
              streamError={
                !streamLoading && (streamError || !activeServer) && !isMovieRelease
                  ? streamError ||
                    "Unable to retrieve stream sources for this episode. The providers may be temporarily down."
                  : null
              }
              onProgress={handleProgress}
              initialTime={initialTime}
              subtitles={activeServer?.subtitles}
              qualities={activeServer?.qualities}
              thumbnails={activeServer?.thumbnails}
              skips={mergedSkips}
              autoSkip={autoSkip}
              autoNext={autoNext}
              episodeNumber={episodeNum}
              onQualitiesDetected={(heights) => {
                const max = Math.max(...heights);
                if (Number.isFinite(max) && max > 0) setDetectedQuality(max);
              }}
              onError={handleStreamError}
              onRetry={handleRetry}
              onEnded={handleVideoEnded}
              onPrevEpisode={episodeNum > 1 ? handlePrevEpisode : undefined}
              onNextEpisode={hasNext ? handleNextEpisode : undefined}
              episodes={playerEpisodes}
              onSelectEpisode={(num) => navigate(animeWatchPath(animeId, num, canonicalSlugTitle))}
              seasons={
                seasonsData && seasonsData.length > 0
                  ? seasonsData
                      .filter(
                        (s) =>
                          s.is_current ||
                          s.mal_id === animeId ||
                          (s.season_label || "").toLowerCase() !== "movie"
                      )
                      .map((s) => ({
                        mal_id: s.mal_id,
                        label:
                          s.season_label && s.season_label.toLowerCase() !== "movie"
                            ? s.season_label
                            : s.title_english || s.title,
                        is_current: s.is_current || s.mal_id === animeId,
                      }))
                  : undefined
              }
              onSelectSeason={(seasonId) => {
                const targetSeason = seasonsData?.find((s) => s.mal_id === seasonId);
                navigate(
                  animeWatchPath(
                    seasonId,
                    1,
                    targetSeason?.title_english || targetSeason?.title || null
                  )
                );
              }}
              episodeArcs={customArcs || undefined}
              episodeDuration={anime?.duration || null}
              animeSynopsis={anime?.synopsis || null}
              serverName={cleanActiveServerName}
              availableServers={multiStream?.servers || []}
              onSelectServer={handleServerChange}
              onReport={() => setIsReportOpen(true)}
            />

        {/* Episode & Anime Title Bar + Playback Controls */}
        <div className="space-y-3">
          <div className="rounded-lg border border-white/[0.08] bg-card p-3.5 sm:p-4 space-y-3">
            {/* Title Row */}
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-baseline gap-2 min-w-0">
                <Link
                  to={animeDetailPath(animeId, canonicalSlugTitle)}
                  className="text-xs font-semibold text-primary hover:underline truncate"
                >
                  {title}
                </Link>
                {secondaryTitle && (
                  <span className="hidden sm:inline text-[11px] text-muted-foreground/75 truncate">
                    {secondaryTitle}
                  </span>
                )}
              </div>
              <h1 className="text-base sm:text-lg font-bold text-white tracking-tight truncate tabular-nums">
                Episode {episodeNum}
                {currentEpisodeTitle ? ` — ${currentEpisodeTitle}` : ""}
              </h1>
            </div>

            {/* Clean Unified Control Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/[0.07]">
              {/* Left: Episode Navigation & Audio Language */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center rounded-md border border-white/10 bg-white/[0.04] divide-x divide-white/10 overflow-hidden">
                  <button
                    type="button"
                    onClick={handlePrevEpisode}
                    disabled={episodeNum <= 1}
                    className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-white/90 hover:bg-white/[0.08] disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
                    title="Previous episode"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>Prev</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleNextEpisode}
                    disabled={!hasNext}
                    className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-white/90 hover:bg-white/[0.08] disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
                    title="Next episode"
                  >
                    <span>Next</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                {(firstSubIndex !== -1 || firstDubIndex !== -1) && (
                  <div className="inline-flex items-center rounded-md bg-white/[0.04] border border-white/10 p-0.5">
                    {firstSubIndex !== -1 && (
                      <button
                        type="button"
                        onClick={() => handleServerChange(firstSubIndex)}
                        className={`h-7 px-2.5 rounded text-xs font-semibold transition-colors cursor-pointer ${
                          (activeServer?.category || "SUB") === "SUB"
                            ? "bg-white text-black"
                            : "text-muted-foreground hover:text-white"
                        }`}
                      >
                        SUB
                      </button>
                    )}
                    {firstDubIndex !== -1 && (
                      <button
                        type="button"
                        onClick={() => handleServerChange(firstDubIndex)}
                        className={`h-7 px-2.5 rounded text-xs font-semibold transition-colors cursor-pointer ${
                          activeServer?.category === "DUB"
                            ? "bg-white text-black"
                            : "text-muted-foreground hover:text-white"
                        }`}
                      >
                        DUB
                      </button>
                    )}
                  </div>
                )}

                {detectedQuality && (
                  <span
                    title={
                      activeServer?.type === "mp4"
                        ? "Playing native direct MP4 stream at full resolution"
                        : "Adaptive HLS stream (change quality in player settings)"
                    }
                    className="inline-flex items-center h-8 px-2.5 rounded-md border border-white/12 bg-white/[0.05] text-[11px] font-bold tracking-wide text-white/90 tabular-nums select-none"
                  >
                    {detectedQuality >= 2160
                      ? "4K"
                      : detectedQuality >= 1080
                        ? "1080p HD"
                        : detectedQuality >= 720
                          ? "720p HD"
                          : `${detectedQuality}p`}
                  </span>
                )}
              </div>

              {/* Right: Playback Toggles & Utilities */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={toggleAutoSkip}
                  aria-pressed={autoSkip}
                  title="Automatically skip intros and outros"
                  className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border text-xs font-medium transition-colors cursor-pointer select-none ${
                    autoSkip
                      ? "bg-white/[0.1] border-white/25 text-white"
                      : "bg-transparent border-white/10 text-muted-foreground hover:text-white hover:bg-white/[0.05]"
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      autoSkip ? "bg-primary" : "bg-white/25"
                    }`}
                  />
                  <span>Auto Skip</span>
                </button>

                <button
                  type="button"
                  onClick={toggleAutoNext}
                  aria-pressed={autoNext}
                  title="Automatically play the next episode when current episode ends"
                  className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border text-xs font-medium transition-colors cursor-pointer select-none ${
                    autoNext
                      ? "bg-white/[0.1] border-white/25 text-white"
                      : "bg-transparent border-white/10 text-muted-foreground hover:text-white hover:bg-white/[0.05]"
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      autoNext ? "bg-primary" : "bg-white/25"
                    }`}
                  />
                  <span>Auto Next</span>
                </button>

                <button
                  type="button"
                  onClick={() => setCinemaMode((prev) => !prev)}
                  aria-pressed={cinemaMode}
                  title={cinemaMode ? "Turn lights back on" : "Dim the page around the player"}
                  className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border text-xs font-medium transition-colors cursor-pointer select-none ${
                    cinemaMode
                      ? "bg-amber-400/15 border-amber-400/40 text-amber-200"
                      : "bg-transparent border-white/10 text-muted-foreground hover:text-white hover:bg-white/[0.05]"
                  }`}
                >
                  <Lightbulb className={`w-3.5 h-3.5 ${cinemaMode ? "text-amber-300" : ""}`} />
                  <span>{cinemaMode ? "Lights On" : "Lights Off"}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsReportOpen(true)}
                  title="Report a problem with this video stream or server"
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-white/10 bg-transparent text-xs font-medium text-muted-foreground hover:text-white hover:bg-white/[0.05] transition-colors cursor-pointer select-none"
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span>Report</span>
                </button>
              </div>
            </div>
          </div>

          {multiStream && multiStream.servers.length > 1 && (
            <ServerSelector
              servers={multiStream.servers}
              activeIndex={selectedServer}
              onSelect={handleServerChange}
            />
          )}

          {/* TV Mode Episode Shelf (Cinema Carousel) */}
          {tvMode && (
            <div className="rounded-xl border border-primary/30 bg-[#111116] shadow-xl p-4 sm:p-5 space-y-3.5 animate-in fade-in duration-200">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-2.5 border-b border-border/30">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-primary/15 border border-primary/35 flex items-center justify-center text-primary">
                    <Tv className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-extrabold text-white text-sm sm:text-base flex items-center gap-2">
                      Episode Shelf
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-primary/15 border border-primary/35 text-primary uppercase tracking-wider tabular-nums">
                        TV Mode ({episodes.length})
                      </span>
                    </h3>
                    <p className="text-[11px] text-muted-foreground">
                      Couch-friendly carousel • Select with remote / arrow keys or scroll
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  {/* Range Selector Pills for long series */}
                  {ranges.length > 1 && !episodeSearch && (
                    <div className="flex items-center gap-1.5 overflow-x-auto hide-scrollbar max-w-xs sm:max-w-md py-0.5">
                      {ranges.map((r, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setActiveRangeIndex(idx)}
                          className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-colors cursor-pointer shrink-0 border tabular-nums ${
                            idx === activeRangeIndex
                              ? "bg-primary text-white border-primary"
                              : "bg-secondary/60 text-muted-foreground border-border/40 hover:text-white hover:bg-secondary"
                          }`}
                        >
                          {customArcs ? r.label : `${r.start}-${r.end}`}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Left / Right Carousel scroll buttons */}
                  <div className="flex items-center gap-1 shrink-0 ml-auto">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => scrollTvCarousel("left")}
                      className="h-8 w-8 p-0 rounded-lg border border-border/50 text-white hover:bg-primary/20 cursor-pointer"
                      title="Scroll previous episodes"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => scrollTvCarousel("right")}
                      className="h-8 w-8 p-0 rounded-lg border border-border/50 text-white hover:bg-primary/20 cursor-pointer"
                      title="Scroll next episodes"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              </div>

              {/* Horizontal Episode Carousel */}
              <div
                ref={tvCarouselRef}
                onKeyDown={handleTvCarouselKeyDown}
                className="flex items-stretch gap-3.5 overflow-x-auto hide-scrollbar py-2 px-1 scroll-smooth select-none focus:outline-none"
                tabIndex={0}
                role="region"
                aria-label="Episodes carousel"
              >
                {displayedEpisodes.map((ep) => {
                  const isActive = ep.episode_number === episodeNum;
                  const { isWatched, progressPercent } = getEpisodeWatchStatus(
                    animeId,
                    ep.episode_number,
                    history
                  );

                  return (
                    <button
                      key={ep.episode_number}
                      ref={isActive ? activeEpisodeRef : null}
                      type="button"
                      onClick={() => navigate(animeWatchPath(animeId, ep.episode_number, canonicalSlugTitle))}
                      className={`group relative flex flex-col justify-between shrink-0 w-48 sm:w-56 p-3.5 sm:p-4 rounded-xl border text-left transition-colors duration-150 cursor-pointer ${
                        isActive
                          ? "bg-primary/20 border-primary shadow-md"
                          : "bg-secondary/40 border-border/50 hover:bg-secondary/70 hover:border-primary/50"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-1.5">
                        <span
                          className={`text-xs sm:text-sm font-black px-2 py-0.5 rounded tabular-nums ${
                            isActive
                              ? "bg-primary text-white"
                              : "bg-secondary/80 text-white/90 group-hover:bg-primary/20 group-hover:text-white"
                          }`}
                        >
                          EP {ep.episode_number}
                        </span>
                        {isWatched && (
                          <span className="flex items-center gap-0.5 text-[10px] font-bold text-emerald-400 bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.5 rounded-md">
                            <Check className="w-3 h-3" />
                            Watched
                          </span>
                        )}
                      </div>

                      <p className="text-xs sm:text-sm font-semibold text-gray-200 line-clamp-2 mt-2.5 leading-snug group-hover:text-white">
                        {ep.title || `Episode ${ep.episode_number}`}
                      </p>

                      {/* Progress Bar for partially watched */}
                      {progressPercent > 0 && !isWatched && (
                        <div className="w-full bg-secondary rounded-full h-1.5 mt-2.5 overflow-hidden">
                          <div
                            className="bg-primary h-full rounded-full transition-all"
                            style={{ width: `${progressPercent * 100}%` }}
                          />
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Under-Player Ad-Free Support Banner (kept hidden in TV Mode for distraction-free cinema view) */}
        {!tvMode && (
          <div className="relative overflow-hidden rounded-xl border border-white/10 bg-[#121217] p-3.5 sm:p-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-primary/15 border border-primary/30 flex items-center justify-center shrink-0">
                  <Heart className="w-4 h-4 text-primary fill-primary/30" />
                </div>
                <div className="space-y-0.5 min-w-0">
                  <p className="text-xs sm:text-sm font-bold text-white leading-tight">
                    Enjoying AniVerse ad-free and without pop-ups?
                  </p>
                  <p className="text-[11px] sm:text-xs text-muted-foreground leading-snug">
                    Help keep our servers fast and free by buying us a coffee.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsDonationOpen(true)}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-bold text-black bg-white hover:bg-neutral-200 transition-colors duration-150 cursor-pointer shrink-0"
              >
                <Coffee className="w-3.5 h-3.5" />
                <span>Support Now</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Right Column: Self-contained Episode List Card (Standard layout only) */}
      {!tvMode && (
        <div className="lg:col-span-4 xl:col-span-4 2xl:col-span-3 min-w-0">
        <div className="rounded-xl border border-white/10 bg-[#111116] shadow-lg flex flex-col overflow-hidden h-[280px] sm:h-[340px] lg:h-[620px] 2xl:h-[680px]">
          {/* Card Header */}
          <div className="p-3 sm:p-3.5 flex items-center justify-between border-b border-white/[0.08] bg-card/80 select-none shrink-0 gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-1 h-4 rounded-full bg-primary shrink-0" aria-hidden="true" />
              <h2 className="font-bold text-white text-xs uppercase tracking-wider truncate tabular-nums">
                Episodes ({episodes.length})
              </h2>
            </div>

            {/* Right Header: Search & View Toggle */}
            <div className="flex items-center gap-2 shrink-0">
              {/* Quick Ep jump search input */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (numericEpSearch !== null && episodes.some((ep) => ep.episode_number === numericEpSearch)) {
                    navigate(animeWatchPath(animeId, numericEpSearch, canonicalSlugTitle));
                  }
                }}
                className="relative"
              >
                <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={episodeSearch}
                  onChange={(e) => setEpisodeSearch(e.target.value)}
                  placeholder="Jump to ep..."
                  className="w-28 sm:w-32 pl-6 pr-5 py-1 text-xs rounded-md bg-white/[0.05] border border-white/10 focus:outline-none focus:border-primary text-white placeholder:text-muted-foreground/60 transition-colors tabular-nums"
                />
                {episodeSearch && (
                  <button
                    type="button"
                    onClick={() => {
                      setEpisodeSearch("");
                      setHighlightedEp(null);
                    }}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-white cursor-pointer"
                    title="Clear search"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </form>

              {/* View Toggle (Detailed List vs Compact Grid) */}
              <div className="flex items-center rounded-md bg-white/[0.04] p-0.5 border border-white/10">
                <button
                  type="button"
                  onClick={() => setViewMode("list")}
                  className={`p-1 rounded transition-colors cursor-pointer ${
                    viewMode === "list"
                      ? "bg-white text-black"
                      : "text-muted-foreground hover:text-white"
                  }`}
                  title="Detailed List View"
                >
                  <List className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("grid")}
                  className={`p-1 rounded transition-colors cursor-pointer ${
                    viewMode === "grid"
                      ? "bg-white text-black"
                      : "text-muted-foreground hover:text-white"
                  }`}
                  title="Compact Grid View"
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Range / Arc selector */}
          {ranges.length > 1 && !episodeSearch && (
            !customArcs && ranges.length <= 10 ? (
              <div className="flex flex-wrap items-center gap-1 p-2 border-b border-white/[0.08] bg-white/[0.02] shrink-0">
                {ranges.map((r, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setActiveRangeIndex(idx)}
                    className={`px-2 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer tabular-nums ${
                      idx === activeRangeIndex
                        ? "bg-white text-black font-bold"
                        : "text-muted-foreground hover:text-white hover:bg-white/[0.06]"
                    }`}
                  >
                    {r.start}-{r.end}
                  </button>
                ))}
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 p-2 border-b border-white/[0.08] bg-white/[0.02] shrink-0">
                <span className="text-[11px] font-medium text-muted-foreground pl-1 shrink-0">
                  {customArcs ? "Arc" : "Range"}
                </span>
                <div className="flex items-center gap-1 min-w-0">
                  <button
                    type="button"
                    onClick={() => setActiveRangeIndex((prev) => Math.max(0, prev - 1))}
                    disabled={activeRangeIndex <= 0}
                    aria-label="Previous episode range"
                    className="h-7 w-7 rounded-md border border-white/10 bg-white/[0.04] hover:bg-white/[0.1] disabled:opacity-35 disabled:pointer-events-none flex items-center justify-center text-white cursor-pointer shrink-0"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <select
                    value={activeRangeIndex}
                    onChange={(e) => setActiveRangeIndex(Number(e.target.value))}
                    aria-label={customArcs ? "Select arc" : "Episode range"}
                    className="h-7 px-2 rounded-md border border-white/10 bg-[#16161d] text-xs font-semibold text-white tabular-nums focus:outline-none focus:border-primary cursor-pointer max-w-[200px] truncate"
                  >
                    {ranges.map((r, idx) => (
                      <option key={idx} value={idx}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      setActiveRangeIndex((prev) => Math.min(ranges.length - 1, prev + 1))
                    }
                    disabled={activeRangeIndex >= ranges.length - 1}
                    aria-label="Next episode range"
                    className="h-7 w-7 rounded-md border border-white/10 bg-white/[0.04] hover:bg-white/[0.1] disabled:opacity-35 disabled:pointer-events-none flex items-center justify-center text-white cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )
          )}

          {/* Episode ScrollArea */}
          <ScrollArea className="flex-1 min-h-0 p-3">
            {episodesLoading && episodes.length === 0 ? (
              <div className="space-y-2">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="h-11 rounded-lg bg-card/40 skeleton-shimmer border border-border/20" />
                ))}
              </div>
            ) : displayedEpisodes.length === 0 ? (
              <div className="text-center py-12 text-xs text-muted-foreground">
                {episodeSearch ? `No episode matching "${episodeSearch}"` : "No episodes found."}
              </div>
            ) : viewMode === "grid" ? (
              /* GRID VIEW (Compact number badges on mobile, square tiles on desktop) */
              <div className="grid grid-cols-6 sm:grid-cols-8 lg:grid-cols-5 gap-1.5 lg:gap-2 pb-2 lg:pb-4">
                {displayedEpisodes.map((ep) => {
                  const isActive = ep.episode_number === episodeNum;
                  const isHighlighted = highlightedEp === ep.episode_number;
                  const { isWatched } = getEpisodeWatchStatus(animeId, ep.episode_number, history);
                  const meta = episodeMetadata[ep.episode_number];
                  const epTitle = meta?.title || ep.title;
                  return (
                    <button
                      key={ep.episode_number}
                      ref={(el) => {
                        if (el) episodeItemRefs.current.set(ep.episode_number, el);
                        else episodeItemRefs.current.delete(ep.episode_number);
                        if (isActive) activeEpisodeRef.current = el;
                      }}
                      onClick={() => navigate(animeWatchPath(animeId, ep.episode_number, canonicalSlugTitle))}
                      className={`relative h-9 lg:h-auto lg:aspect-square rounded-md border flex items-center justify-center font-bold text-xs tabular-nums transition-all cursor-pointer ${
                        isActive
                          ? "bg-white text-black border-white"
                          : isHighlighted
                          ? "bg-primary text-white border-primary ring-2 ring-primary/60 scale-105"
                          : isWatched
                          ? "bg-white/[0.02] border-white/[0.06] text-muted-foreground/45 hover:bg-white/[0.07] hover:text-white"
                          : "bg-white/[0.05] border-white/10 text-foreground hover:bg-white/[0.1] hover:text-white"
                      }`}
                      title={`Episode ${ep.episode_number}${epTitle ? `: ${epTitle}` : ""}`}
                    >
                      <span>{ep.episode_number}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              /* DETAILED LIST VIEW (Netflix-style vertical borderless layout, no download button) */
              <div className="divide-y divide-white/[0.07] pb-4">
                {displayedEpisodes.map((ep) => {
                  const isActive = ep.episode_number === episodeNum;
                  const isHighlighted = highlightedEp === ep.episode_number;
                  const { isWatched, progressPercent } = getEpisodeWatchStatus(
                    animeId,
                    ep.episode_number,
                    history
                  );
                  const meta = episodeMetadata[ep.episode_number];
                  const customTitle =
                    meta?.title ||
                    (ep.title && ep.title.trim().toLowerCase() !== `episode ${ep.episode_number}`
                      ? ep.title.trim()
                      : null);
                  const resolvedTitle = customTitle
                    ? `${ep.episode_number}. ${customTitle}`
                    : `Episode ${ep.episode_number}`;
                  const resolvedDuration = meta?.duration || defaultEpisodeDuration;
                  const resolvedSynopsis = meta?.synopsis;
                  const thumbSrc = meta?.thumbnail || coverImage;
                  const barPct = isWatched
                    ? 100
                    : Math.min(100, Math.max(0, Math.round(progressPercent * 100)));

                  return (
                    <button
                      key={ep.episode_number}
                      ref={(el) => {
                        if (el) episodeItemRefs.current.set(ep.episode_number, el);
                        else episodeItemRefs.current.delete(ep.episode_number);
                        if (isActive) activeEpisodeRef.current = el;
                      }}
                      onClick={() => navigate(animeWatchPath(animeId, ep.episode_number, canonicalSlugTitle))}
                      className={`group w-full text-left py-3 px-2 -mx-2 rounded-xl transition-colors cursor-pointer ${
                        isHighlighted
                          ? "bg-primary/15 ring-1 ring-primary/60"
                          : isActive
                          ? "bg-white/[0.08]"
                          : "hover:bg-white/[0.04]"
                      }`}
                    >
                      {/* Top Row: 16:9 Thumbnail + Bold Number/Title & Muted Duration */}
                      <div className="flex items-center gap-3">
                        <div className="relative w-28 sm:w-32 aspect-video rounded-md overflow-hidden bg-white/[0.06] shrink-0">
                          {thumbSrc && (
                            <img
                              src={thumbSrc}
                              alt={resolvedTitle}
                              loading="lazy"
                              onError={(e) => {
                                const img = e.currentTarget;
                                if (coverImage && img.src !== coverImage) {
                                  img.src = coverImage;
                                }
                              }}
                              className={`w-full h-full object-cover group-hover:scale-105 transition-transform duration-300 ${
                                isWatched && !isActive ? "opacity-75" : ""
                              }`}
                            />
                          )}
                          <div className="absolute inset-0 bg-black/25 group-hover:bg-black/15 transition-colors flex items-center justify-center">
                            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-black/55 border border-white/85 text-white shadow">
                              <Play className="w-3.5 h-3.5 fill-white ml-0.5" />
                            </span>
                          </div>
                          {barPct > 0 && (
                            <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/25">
                              <div
                                className="h-full bg-[#e50914]"
                                style={{ width: `${barPct}%` }}
                              />
                            </div>
                          )}
                        </div>

                        <div className="flex-1 min-w-0 space-y-1">
                          <p className="text-[13px] font-bold text-white leading-snug line-clamp-2">
                            {resolvedTitle}
                          </p>
                          <div className="flex items-center gap-2 text-[11px] text-neutral-400">
                            {resolvedDuration && (
                              <span className="tabular-nums font-medium">{resolvedDuration}</span>
                            )}
                            {isActive && (
                              <span className="text-[10px] font-bold uppercase tracking-wider text-primary">
                                Playing
                              </span>
                            )}
                            {isWatched && !isActive && (
                              <span className="inline-flex items-center gap-0.5 text-emerald-400/90 font-medium">
                                <Check className="w-3 h-3" />
                                Watched
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Bottom Row: Full-width 2–3 line synopsis */}
                      {resolvedSynopsis && (
                        <p className="mt-2 text-xs text-neutral-400 leading-relaxed line-clamp-3">
                          {resolvedSynopsis}
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </ScrollArea>
        </div>
      </div>
      )}
    </div>

    {/* Bottom Section: Synopsis, Comments, Related, More Like This */}
    <div className={`space-y-8 pt-2 ${tvMode ? "max-w-[1440px] mx-auto w-full" : ""}`}>
        {/* Synopsis Accordion description */}
        <div className="space-y-2 pb-6">
          <h2 className="text-base font-bold text-foreground">Synopsis</h2>
          <p
            className={`text-sm text-muted-foreground leading-relaxed whitespace-pre-line ${
              synopsisExpanded ? "" : "line-clamp-3"
            }`}
          >
            {anime?.synopsis || (animeLoading ? "Loading synopsis..." : "No synopsis available.")}
          </p>
          {(anime?.synopsis?.length || 0) > 180 && (
            <button
              type="button"
              onClick={() => setSynopsisExpanded((prev) => !prev)}
              className="text-xs font-semibold text-primary hover:text-primary/80 transition-colors cursor-pointer"
            >
              {synopsisExpanded ? "Show less" : "Read more"}
            </button>
          )}
        </div>

        {/* Episode Reactions & Comments (collapsed behind toggle in TV Mode) */}
        {tvMode ? (
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => setTvCommentsOpen((prev) => !prev)}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 px-5 py-3 rounded-2xl border border-border/50 bg-card/50 hover:bg-card/80 text-sm font-bold text-foreground transition-all cursor-pointer shadow-md"
            >
              <MessageSquare className="w-4 h-4 text-primary" />
              <span>{tvCommentsOpen ? "Hide Comments & Reactions" : "Show Comments & Reactions"}</span>
            </button>
            {tvCommentsOpen && (
              <EpisodeComments
                animeId={animeId}
                episodeNumber={episodeNum}
                animeTitle={anime ? formatTitle(anime) : undefined}
                animeImage={anime?.images?.jpg?.large_image_url || anime?.images?.jpg?.image_url || null}
              />
            )}
          </div>
        ) : (
          <EpisodeComments
            animeId={animeId}
            episodeNumber={episodeNum}
            animeTitle={anime ? formatTitle(anime) : undefined}
            animeImage={anime?.images?.jpg?.large_image_url || anime?.images?.jpg?.image_url || null}
          />
        )}

        {/* Seasons & Franchise Section (Season 1, Season 2, Sequels & Movies) */}
        <AnimeSeasons currentAnimeId={animeId} mode="watch" />

        {/* Recommended / Similar Section */}
        <div className="space-y-4 pt-6 border-t border-border/20 min-w-0">
          <div className="flex items-center justify-between">
            <h3 className="text-base sm:text-lg font-bold text-white tracking-tight flex items-center gap-2">
              <Compass className="w-5 h-5 text-primary" />
              More Like This
            </h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => scrollRecommendations("left")}
                aria-label="Previous recommendations"
                className="w-8 h-8 rounded-full border border-border/60 bg-card/70 hover:bg-primary hover:text-white hover:border-primary text-muted-foreground flex items-center justify-center transition-all cursor-pointer shadow-sm"
                title="Scroll left"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => scrollRecommendations("right")}
                aria-label="Next recommendations"
                className="w-8 h-8 rounded-full border border-border/60 bg-card/70 hover:bg-primary hover:text-white hover:border-primary text-muted-foreground flex items-center justify-center transition-all cursor-pointer shadow-sm"
                title="Scroll right"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {recommendationsLoading ? (
            <div className="relative min-w-0 max-w-full overflow-hidden">
              <div className="flex gap-4 overflow-x-auto pb-4 hide-scrollbar carousel-scroll snap-x snap-mandatory">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="w-32.5 sm:w-37.5 shrink-0 space-y-2 animate-pulse snap-start">
                    <div className="w-full aspect-2/3 bg-card rounded-xl border border-border/10" />
                    <div className="h-3 w-5/6 bg-card rounded" />
                    <div className="h-2.5 w-1/2 bg-card rounded" />
                  </div>
                ))}
              </div>
            </div>
          ) : recommendations.length === 0 ? (
            <div className="space-y-3 text-center py-8 text-sm text-muted-foreground bg-card/10 rounded-xl border border-border/20">
              <p>{recommendationsError || "No recommendations available for this anime."}</p>
              {recommendationsError && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={refetchRecommendations}
                  className="rounded-full mx-auto border border-border/40"
                >
                  Retry
                </Button>
              )}
            </div>
          ) : (
            <div className="relative min-w-0 w-full group/rec">
              {showRecommendationsLeft && (
                <button
                  type="button"
                  onClick={() => scrollRecommendations("left")}
                  aria-label="Scroll recommendations left"
                  className="absolute left-2 top-1/2 z-20 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full glass border border-border/80 text-foreground shadow-xl transition hover:bg-primary hover:text-white hover:border-primary cursor-pointer"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
              )}

              {showRecommendationsRight && (
                <button
                  type="button"
                  onClick={() => scrollRecommendations("right")}
                  aria-label="Scroll recommendations right"
                  className="absolute right-2 top-1/2 z-20 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full glass border border-border/80 text-foreground shadow-xl transition hover:bg-primary hover:text-white hover:border-primary cursor-pointer"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              )}

              <div
                ref={recommendationsScrollRef}
                onWheel={handleWheelRecommendations}
                className="flex gap-4 overflow-x-auto pb-4 carousel-scroll scrollbar-none hide-scrollbar snap-x snap-mandatory w-full touch-pan-x"
              >
                {recommendations.slice(0, 15).map((rec: any) => {
                  const recAnime = rec.entry;
                  const recTitle = formatTitle(recAnime);
                  const recImage = recAnime.images?.webp?.large_image_url || recAnime.images?.jpg?.large_image_url || "/placeholder-anime.jpg";
                  return (
                    <Link
                      key={recAnime.mal_id}
                      to={animeDetailPath(recAnime.mal_id, recAnime.title_english || recAnime.title)}
                      className="group flex flex-col w-32.5 sm:w-37.5 shrink-0 snap-start bg-card rounded-xl overflow-hidden border border-border/40 hover:border-border/80 shadow-md card-hover"
                    >
                      <div className="aspect-2/3 w-full relative overflow-hidden bg-muted">
                        <img
                          src={recImage}
                          alt={recTitle}
                          loading="lazy"
                          className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                        />
                        <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex items-center justify-center">
                          <div className="w-10 h-10 rounded-full bg-primary flex items-center justify-center shadow-lg transform scale-75 group-hover:scale-100 transition-transform duration-300">
                            <Play className="w-4 h-4 text-white fill-white ml-0.5" />
                          </div>
                        </div>
                      </div>
                      <div className="p-2.5 flex-1 flex flex-col justify-between">
                        <h4 className="text-xs font-bold leading-tight line-clamp-2 text-foreground group-hover:text-primary transition-colors duration-200">
                          {recTitle}
                        </h4>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Video Report Dialog */}
      <ReportModal
        isOpen={isReportOpen}
        onClose={() => setIsReportOpen(false)}
        animeId={animeId}
        animeTitle={title}
        animeImage={coverImage}
        episodeNumber={episodeNum}
        serverName={cleanActiveServerName}
        category={activeServer?.category || "SUB"}
      />

      {/* Support / Donation Dialog */}
      <DonationModal
        isOpen={isDonationOpen}
        onClose={() => setIsDonationOpen(false)}
      />
    </div>
  </div>
);
}

export default WatchPage;

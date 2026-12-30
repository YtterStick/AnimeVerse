import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  FastForward,
  List,
  Server,
  SkipForward,
  X,
} from "lucide-react";
import { useAnimeDetail, useAnimeEpisodes } from "@/hooks/useAnime";
import { useSaveProgress } from "@/hooks/useWatchHistory";
import { streamApi, type SkipInterval } from "@/lib/api";
import {
  getLocalEpisodeProgress,
  saveLocalEpisodeProgress,
} from "@/lib/watchProgress";
import { VideoPlayer } from "@/components/player/VideoPlayer";
import { getCleanServerName } from "@/lib/serverNames";
import { useTitleLanguage } from "@/contexts/TitleLanguageContext";
import { useTvNavigation } from "@/components/tv/useTvNavigation";
import { parseAnimeIdParam } from "@/lib/animeRoutes";
import type { MultiStreamResult } from "@/types";

export function TvWatchPage() {
  const { id, episode } = useParams<{ id: string; episode: string }>();
  const animeId = parseAnimeIdParam(id);
  const episodeNum = parseInt(episode || "", 10);
  const navigate = useNavigate();
  const { formatTitle } = useTitleLanguage();
  const { anime } = useAnimeDetail(animeId);
  const { episodes } = useAnimeEpisodes(animeId);
  const { saveProgress } = useSaveProgress();

  const [multiStream, setMultiStream] = useState<MultiStreamResult | null>(null);
  const [selectedServer, setSelectedServer] = useState(0);
  const [streamLoading, setStreamLoading] = useState(true);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [skips, setSkips] = useState<SkipInterval[]>([]);
  const [quickBarOpen, setQuickBarOpen] = useState(false);
  const [episodesOpen, setEpisodesOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [autoNext, setAutoNext] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem("aniverse:autoNext");
      return stored === null ? true : stored === "true";
    } catch {
      return true;
    }
  });

  useTvNavigation({
    enabled: quickBarOpen || episodesOpen,
    onBack: () => {
      if (episodesOpen) {
        setEpisodesOpen(false);
        return true;
      }
      if (quickBarOpen) {
        setQuickBarOpen(false);
        return true;
      }
      return false;
    },
  });

  const failedIndicesRef = useRef<Set<number>>(new Set());
  const multiStreamRef = useRef<MultiStreamResult | null>(null);
  multiStreamRef.current = multiStream;
  const selectedServerRef = useRef(0);
  selectedServerRef.current = selectedServer;
  const lastLocalSaveRef = useRef(0);
  const lastRemoteSaveRef = useRef(0);
  const currentTimeRef = useRef(0);

  const initialTime = useMemo(() => {
    if (!animeId || !episodeNum) return 0;
    return getLocalEpisodeProgress(animeId, episodeNum)?.progressSeconds || 0;
  }, [animeId, episodeNum]);

  const title = anime ? formatTitle(anime) : `Anime #${animeId}`;
  const poster =
    anime?.images?.webp?.large_image_url ||
    anime?.images?.jpg?.large_image_url ||
    anime?.images?.jpg?.image_url ||
    "";

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Fetch stream servers
  useEffect(() => {
    let cancelled = false;
    setStreamLoading(true);
    setStreamError(null);
    setMultiStream(null);
    setSelectedServer(0);
    failedIndicesRef.current = new Set();

    streamApi
      .getStreamUrl(animeId, episodeNum, false, (lateServers) => {
        if (cancelled || lateServers.length === 0) return;
        const current = multiStreamRef.current;
        if (!current) return;
        const fresh = lateServers.filter((s) => !s.id.startsWith("zoko-"));
        if (fresh.length === 0) return;
        const nextMulti: MultiStreamResult = {
          ...current,
          servers: [...current.servers, ...fresh],
        };
        multiStreamRef.current = nextMulti;
        setMultiStream(nextMulti);
      })
      .then((res) => {
        if (cancelled) return;
        const cleanServers = (res.servers || []).filter((s) => !s.id.startsWith("zoko-"));
        if (cleanServers.length === 0) {
          setStreamError("No playable servers found for this episode.");
          setStreamLoading(false);
          return;
        }
        const nextRes: MultiStreamResult = {
          ...res,
          servers: cleanServers,
          default: res.default >= 0 && res.default < cleanServers.length ? res.default : 0,
        };
        setMultiStream(nextRes);
        setSelectedServer(nextRes.default);
        setStreamLoading(false);
      })
      .catch(() => {
        if (!cancelled) {
          setStreamError("Unable to load streams right now. Please try again.");
          setStreamLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [animeId, episodeNum]);

  // Fetch skip intro/outro intervals
  useEffect(() => {
    let cancelled = false;
    streamApi
      .getSkipTimes(animeId, episodeNum, 0)
      .then((res) => {
        if (!cancelled && res.skips?.length) setSkips(res.skips);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [animeId, episodeNum]);

  const activeServer = multiStream?.servers[selectedServer] || null;

  const sortedEpisodes = useMemo(
    () => [...episodes].sort((a, b) => a.episode_number - b.episode_number),
    [episodes]
  );

  const playerEpisodes = useMemo(
    () =>
      sortedEpisodes.map((ep) => ({
        episode_number: ep.episode_number,
        title: ep.title || null,
        title_japanese: ep.title_japanese || null,
        aired: ep.aired || null,
        filler: ep.filler,
        recap: ep.recap,
      })),
    [sortedEpisodes]
  );

  const currentEpTitle = useMemo(() => {
    return sortedEpisodes.find((ep) => ep.episode_number === episodeNum)?.title || undefined;
  }, [sortedEpisodes, episodeNum]);

  const hasPrev = episodeNum > 1;
  const hasNext =
    sortedEpisodes.length === 0 ||
    sortedEpisodes.some((ep) => ep.episode_number === episodeNum + 1);

  const goToEpisode = useCallback(
    (ep: number) => {
      setEpisodesOpen(false);
      setQuickBarOpen(false);
      navigate(`/tv/watch/${animeId}/${ep}`, { replace: true });
    },
    [animeId, navigate]
  );

  const handleServerError = useCallback(() => {
    const current = multiStreamRef.current;
    if (!current) return;
    failedIndicesRef.current.add(selectedServerRef.current);
    const nextIdx = current.servers.findIndex((_, idx) => !failedIndicesRef.current.has(idx));
    if (nextIdx !== -1) {
      setSelectedServer(nextIdx);
      showToast(
        `Switched to ${getCleanServerName(current.servers[nextIdx].name, nextIdx)}`
      );
    } else {
      setStreamError("All servers failed for this episode.");
    }
  }, [showToast]);

  const handleProgress = useCallback(
    (time: number, duration: number) => {
      currentTimeRef.current = time;
      if (!duration || duration <= 0) return;
      const now = Date.now();
      if (now - lastLocalSaveRef.current >= 2500) {
        lastLocalSaveRef.current = now;
        saveLocalEpisodeProgress({
          animeId,
          episodeNumber: episodeNum,
          progressSeconds: time,
          durationSeconds: duration,
          animeTitle: title,
          animeImage: poster || null,
        });
      }
      if (now - lastRemoteSaveRef.current >= 15000) {
        lastRemoteSaveRef.current = now;
        saveProgress({
          anime_id: animeId,
          anime_title: title,
          anime_image: poster || null,
          episode_number: episodeNum,
          episode_title: currentEpTitle || null,
          progress_seconds: Math.floor(time),
          duration_seconds: Math.floor(duration),
        });
      }
    },
    [animeId, episodeNum, title, poster, currentEpTitle, saveProgress]
  );

  const toggleAutoNext = () => {
    setAutoNext((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("aniverse:autoNext", String(next));
      } catch {
        // ignore
      }
      showToast(`Auto-Next ${next ? "ON" : "OFF"}`);
      return next;
    });
  };

  const toggleCategory = () => {
    const servers = multiStream?.servers || [];
    const curCat = (activeServer?.category || "SUB").toUpperCase();
    const targetCat = curCat === "DUB" ? "SUB" : "DUB";
    const idx = servers.findIndex((s) => (s.category || "SUB").toUpperCase() === targetCat);
    if (idx !== -1) {
      setSelectedServer(idx);
      showToast(`Switched to ${targetCat} • ${getCleanServerName(servers[idx].name, idx)}`);
    } else {
      showToast(`No ${targetCat} server available`);
    }
  };

  // TV remote key bindings + native Android TV media key events
  useEffect(() => {
    const getVideo = () => document.querySelector<HTMLVideoElement>("video");

    const handleMediaAction = (action: string) => {
      const video = getVideo();
      if (!video) return;
      switch (action) {
        case "play_pause":
          if (video.paused) video.play().catch(() => {});
          else video.pause();
          break;
        case "play":
          video.play().catch(() => {});
          break;
        case "pause":
          video.pause();
          break;
        case "rewind":
          video.currentTime = Math.max(0, video.currentTime - 10);
          showToast("⏪ -10s");
          break;
        case "fast_forward":
          video.currentTime = Math.min(video.duration || video.currentTime + 10, video.currentTime + 10);
          showToast("⏩ +10s");
          break;
        case "next":
          if (hasNext) goToEpisode(episodeNum + 1);
          break;
        case "previous":
          if (hasPrev) goToEpisode(episodeNum - 1);
          break;
      }
    };

    const onMediaKey = (e: Event) => {
      const detail = (e as CustomEvent<{ key?: string }>).detail;
      if (detail?.key) handleMediaAction(detail.key);
    };

    const onBack = (e: Event) => {
      const custom = e as CustomEvent<{ handled?: boolean }>;
      if (episodesOpen) {
        setEpisodesOpen(false);
        if (custom.detail) custom.detail.handled = true;
        return;
      }
      if (quickBarOpen) {
        setQuickBarOpen(false);
        if (custom.detail) custom.detail.handled = true;
        return;
      }
      navigate(`/tv/anime/${animeId}`);
      if (custom.detail) custom.detail.handled = true;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowUp" && !episodesOpen) {
        e.preventDefault();
        setQuickBarOpen((prev) => {
          const next = !prev;
          if (next) {
            window.setTimeout(() => {
              document
                .querySelector<HTMLElement>('[data-tv-quick="true"]')
                ?.focus({ preventScroll: true });
            }, 60);
          }
          return next;
        });
        return;
      }
      if (e.key === "Escape" || e.key === "Backspace") {
        e.preventDefault();
        if (episodesOpen) setEpisodesOpen(false);
        else if (quickBarOpen) setQuickBarOpen(false);
        else navigate(`/tv/anime/${animeId}`);
        return;
      }
      if (!quickBarOpen && !episodesOpen) {
        if (e.key === "ArrowLeft") {
          handleMediaAction("rewind");
        } else if (e.key === "ArrowRight") {
          handleMediaAction("fast_forward");
        } else if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handleMediaAction("play_pause");
        }
      }
    };

    window.addEventListener("aniverse:tv-media-key", onMediaKey);
    window.addEventListener("aniverse:tv-back", onBack);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("aniverse:tv-media-key", onMediaKey);
      window.removeEventListener("aniverse:tv-back", onBack);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [animeId, episodeNum, episodesOpen, quickBarOpen, hasNext, hasPrev, goToEpisode, navigate, showToast]);

  const servers = multiStream?.servers || [];
  const availableServers = useMemo(
    () =>
      servers.map((s, idx) => ({
        id: s.id,
        name: getCleanServerName(s.name, idx),
        category: s.category || "SUB",
      })),
    [servers]
  );

  return (
    <div className="fixed inset-0 bg-black overflow-hidden">
      <div className="w-full h-full">
        <VideoPlayer
          src={activeServer?.url || ""}
          type={activeServer?.type || "hls"}
          category={activeServer?.category || "SUB"}
          title={`${title} — Episode ${episodeNum}`}
          animeTitle={title}
          episodeTitle={currentEpTitle}
          poster={poster}
          isLoadingStream={streamLoading}
          streamError={streamError}
          onProgress={handleProgress}
          initialTime={initialTime}
          subtitles={activeServer?.subtitles}
          qualities={activeServer?.qualities}
          thumbnails={activeServer?.thumbnails}
          skips={skips}
          autoSkip={false}
          autoNext={autoNext}
          episodeNumber={episodeNum}
          onError={handleServerError}
          onEnded={() => {
            if (autoNext && hasNext) goToEpisode(episodeNum + 1);
          }}
          onPrevEpisode={hasPrev ? () => goToEpisode(episodeNum - 1) : undefined}
          onNextEpisode={hasNext ? () => goToEpisode(episodeNum + 1) : undefined}
          episodes={playerEpisodes}
          onSelectEpisode={goToEpisode}
          animeSynopsis={anime?.synopsis}
          serverName={activeServer ? getCleanServerName(activeServer.name, selectedServer) : undefined}
          availableServers={availableServers}
          onSelectServer={(idx) => {
            setSelectedServer(idx);
            const picked = servers[idx];
            if (picked) showToast(`Server: ${getCleanServerName(picked.name, idx)}`);
          }}
        />
      </div>

      {/* Transient TV Toast */}
      {toast && (
        <div className="fixed top-8 right-10 z-[70] px-6 py-3 rounded-2xl bg-black/85 border border-white/15 text-white text-xl font-bold shadow-2xl pointer-events-none">
          {toast}
        </div>
      )}

      {/* Subtle Remote Hint */}
      {!quickBarOpen && !episodesOpen && (
        <div className="fixed top-6 left-8 z-30 px-4 py-2 rounded-full bg-black/45 text-white/60 text-xs font-semibold pointer-events-none">
          Press ▲ for Servers &amp; Episodes • ◀/▶ Seek 10s • Back for Details
        </div>
      )}

      {/* TV Quick Bar (toggled with ArrowUp) */}
      {quickBarOpen && (
        <div className="fixed inset-x-0 bottom-0 z-[60] bg-gradient-to-t from-black via-black/95 to-transparent pt-16 pb-8 px-10 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-sm font-bold uppercase tracking-wider text-primary">
                Now Playing
              </p>
              <h2 className="text-2xl font-black text-white">
                {title} • Episode {episodeNum}
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                data-tv-focusable="true"
                data-tv-quick="true"
                onClick={() => navigate(`/tv/anime/${animeId}`)}
                className="tv-focusable-btn inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white/15 hover:bg-white/25 text-white text-lg font-bold cursor-pointer outline-none"
              >
                <ArrowLeft className="w-5 h-5" />
                <span>Details</span>
              </button>
              {hasPrev && (
                <button
                  type="button"
                  data-tv-focusable="true"
                  onClick={() => goToEpisode(episodeNum - 1)}
                  className="tv-focusable-btn inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white/15 hover:bg-white/25 text-white text-lg font-bold cursor-pointer outline-none"
                >
                  <ChevronLeft className="w-5 h-5" />
                  <span>Prev</span>
                </button>
              )}
              {hasNext && (
                <button
                  type="button"
                  data-tv-focusable="true"
                  onClick={() => goToEpisode(episodeNum + 1)}
                  className="tv-focusable-btn inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-primary text-white text-lg font-bold cursor-pointer outline-none"
                >
                  <SkipForward className="w-5 h-5" />
                  <span>Next EP</span>
                </button>
              )}
              <button
                type="button"
                data-tv-focusable="true"
                onClick={() => {
                  setQuickBarOpen(false);
                  setEpisodesOpen(true);
                }}
                className="tv-focusable-btn inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white/15 hover:bg-white/25 text-white text-lg font-bold cursor-pointer outline-none"
              >
                <List className="w-5 h-5" />
                <span>Episodes</span>
              </button>
              <button
                type="button"
                data-tv-focusable="true"
                onClick={toggleCategory}
                className="tv-focusable-btn inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white/15 hover:bg-white/25 text-white text-lg font-bold cursor-pointer outline-none"
              >
                <span>{(activeServer?.category || "SUB").toUpperCase()}</span>
              </button>
              <button
                type="button"
                data-tv-focusable="true"
                onClick={toggleAutoNext}
                className={`tv-focusable-btn inline-flex items-center gap-2 px-5 py-3 rounded-xl text-lg font-bold cursor-pointer outline-none ${
                  autoNext ? "bg-emerald-600/35 border border-emerald-400/60 text-emerald-100" : "bg-white/10 text-white/80"
                }`}
              >
                <FastForward className="w-5 h-5" />
                <span>Auto-Next: {autoNext ? "ON" : "OFF"}</span>
              </button>
              <button
                type="button"
                data-tv-focusable="true"
                onClick={() => setQuickBarOpen(false)}
                className="tv-focusable-btn p-3 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer outline-none"
                aria-label="Close quick bar"
              >
                <X className="w-6 h-6" />
              </button>
            </div>
          </div>

          {/* Server Switcher Pills */}
          {servers.length > 0 && (
            <div className="flex items-center gap-3 flex-wrap">
              <span className="inline-flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-white/60 mr-2">
                <Server className="w-4 h-4 text-primary" />
                Servers
              </span>
              {servers.map((s, idx) => {
                const active = idx === selectedServer;
                return (
                  <button
                    key={s.id}
                    type="button"
                    data-tv-focusable="true"
                    onClick={() => {
                      setSelectedServer(idx);
                      showToast(`Server: ${getCleanServerName(s.name, idx)}`);
                    }}
                    className={`tv-focusable-btn px-4 py-2 rounded-xl text-base font-bold cursor-pointer outline-none ${
                      active
                        ? "bg-primary text-white"
                        : "bg-white/10 text-white/80 hover:bg-white/20"
                    }`}
                  >
                    {getCleanServerName(s.name, idx)} ({s.category || "SUB"})
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Episodes Drawer */}
      {episodesOpen && (
        <div className="fixed inset-y-0 right-0 z-[65] w-[min(460px,90vw)] bg-[#0e0e14]/98 border-l border-white/10 p-6 flex flex-col gap-4 shadow-2xl">
          <div className="flex items-center justify-between">
            <h3 className="text-2xl font-black text-white">Episodes</h3>
            <button
              type="button"
              data-tv-focusable="true"
              onClick={() => setEpisodesOpen(false)}
              className="tv-focusable-btn p-2.5 rounded-xl bg-white/10 text-white cursor-pointer outline-none"
              aria-label="Close episodes"
            >
              <X className="w-6 h-6" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
            {sortedEpisodes.map((ep) => {
              const current = ep.episode_number === episodeNum;
              return (
                <button
                  key={ep.episode_number}
                  type="button"
                  data-tv-focusable="true"
                  onClick={() => goToEpisode(ep.episode_number)}
                  className={`tv-focusable-btn w-full text-left px-4 py-3.5 rounded-xl flex items-center justify-between gap-3 cursor-pointer outline-none ${
                    current
                      ? "bg-primary text-white"
                      : "bg-white/[0.06] text-white/90 hover:bg-white/[0.12]"
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-lg font-extrabold">EP {ep.episode_number}</p>
                    <p className="text-sm opacity-80 truncate">
                      {ep.title || `Episode ${ep.episode_number}`}
                    </p>
                  </div>
                  {current ? (
                    <span className="text-xs font-black uppercase px-2.5 py-1 rounded bg-white/25 shrink-0">
                      Playing
                    </span>
                  ) : (
                    <ChevronRight className="w-5 h-5 shrink-0 opacity-60" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export default TvWatchPage;

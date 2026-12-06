import { useState, useMemo, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Play, Check, AlertCircle, Search, ChevronDown } from "lucide-react";
import type { Episode } from "@/types";
import { useWatchHistory } from "@/hooks/useWatchHistory";
import { getEpisodeWatchStatus } from "@/lib/watchProgress";

interface EpisodeListProps {
  animeId: number;
  episodes: Episode[];
  loading: boolean;
  currentEpisodeNumber?: number;
  animeImage?: string;
}

function isGenericEpisodeTitle(title: string | null | undefined, epNum: number): boolean {
  if (!title) return true;
  const trimmed = title.trim().toLowerCase();
  return trimmed === "" || trimmed === `episode ${epNum}` || trimmed === `ep ${epNum}` || trimmed === `${epNum}`;
}

export function EpisodeList({
  animeId,
  episodes,
  loading,
  currentEpisodeNumber,
  animeImage,
}: EpisodeListProps) {
  const navigate = useNavigate();
  const { history } = useWatchHistory();
  const [activeRangeIndex, setActiveRangeIndex] = useState(0);
  const [epSearch, setEpSearch] = useState("");

  const getStatus = (epNum: number) => getEpisodeWatchStatus(animeId, epNum, history);

  const sortedEpisodes = useMemo(
    () => [...episodes].sort((a, b) => a.episode_number - b.episode_number),
    [episodes]
  );

  // Use 100-episode chunks for long-running shows (>200 eps), 50 otherwise
  const chunkSize = sortedEpisodes.length > 200 ? 100 : 50;

  const ranges = useMemo(() => {
    const list: [number, number][] = [];
    for (let i = 0; i < sortedEpisodes.length; i += chunkSize) {
      const start = sortedEpisodes[i].episode_number;
      const end = sortedEpisodes[Math.min(i + chunkSize - 1, sortedEpisodes.length - 1)].episode_number;
      list.push([start, end]);
    }
    return list;
  }, [sortedEpisodes, chunkSize]);

  // Detect whether episodes have real custom titles or just "Episode 1", "Episode 2"...
  const hasRealTitles = useMemo(() => {
    const sample = sortedEpisodes.slice(0, 20);
    return sample.some((ep) => !isGenericEpisodeTitle(ep.title, ep.episode_number));
  }, [sortedEpisodes]);

  // Reset range when anime changes
  useEffect(() => {
    setActiveRangeIndex(0);
    setEpSearch("");
  }, [animeId]);

  // Auto-select range containing current episode
  useEffect(() => {
    if (ranges.length > 0 && currentEpisodeNumber) {
      const idx = ranges.findIndex(
        ([s, e]) => currentEpisodeNumber >= s && currentEpisodeNumber <= e
      );
      if (idx !== -1) setActiveRangeIndex(idx);
    }
  }, [currentEpisodeNumber, ranges]);

  const query = epSearch.trim().toLowerCase();

  const displayedEpisodes = useMemo(() => {
    if (query) {
      return sortedEpisodes.filter(
        (ep) =>
          String(ep.episode_number).includes(query) ||
          (ep.title && ep.title.toLowerCase().includes(query))
      );
    }
    const range = ranges[activeRangeIndex];
    if (!range) return sortedEpisodes;
    return sortedEpisodes.filter(
      (ep) => ep.episode_number >= range[0] && ep.episode_number <= range[1]
    );
  }, [sortedEpisodes, ranges, activeRangeIndex, query]);

  const handleJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const num = parseInt(epSearch.trim(), 10);
    if (!isNaN(num) && sortedEpisodes.some((ep) => ep.episode_number === num)) {
      navigate(`/watch/${animeId}/${num}`);
    }
  };

  if (loading && episodes.length === 0) {
    return (
      <div className="grid grid-cols-5 sm:grid-cols-8 md:grid-cols-10 gap-2">
        {Array.from({ length: 20 }).map((_, i) => (
          <div
            key={i}
            className="h-10 rounded-lg bg-card/50 skeleton-shimmer border border-white/[0.06]"
          />
        ))}
      </div>
    );
  }

  if (episodes.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center p-8 bg-card/20 rounded-xl border border-white/[0.06] text-center">
        <AlertCircle className="w-7 h-7 text-muted-foreground/60 mb-2" />
        <p className="text-sm font-medium text-muted-foreground">No episodes listed yet.</p>
        <p className="text-xs text-muted-foreground/60 mt-1">
          Episodes might not be populated on the external index.
        </p>
      </div>
    );
  }

  const showToolbar = ranges.length > 1 || sortedEpisodes.length > 24;
  const useCompactTileGrid = sortedEpisodes.length > 12 && !hasRealTitles;

  return (
    <div className="space-y-3">
      {/* Compact Single-Row Range Dropdown & Episode Jump */}
      {showToolbar && (
        <div className="flex items-center justify-between gap-2.5 flex-wrap">
          {ranges.length > 1 ? (
            <div className="relative">
              <select
                value={activeRangeIndex}
                onChange={(e) => {
                  setActiveRangeIndex(Number(e.target.value));
                  setEpSearch("");
                }}
                aria-label="Episode range"
                className="appearance-none h-9 pl-3 pr-8 rounded-lg bg-card border border-white/12 text-xs sm:text-sm font-semibold text-white hover:border-white/25 focus:outline-none focus:border-primary transition-colors cursor-pointer tabular-nums"
              >
                {ranges.map(([start, end], idx) => (
                  <option key={idx} value={idx} className="bg-[#111114] text-white">
                    Episodes {start} – {end}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-400" />
            </div>
          ) : (
            <span className="text-xs font-medium text-neutral-400 tabular-nums">
              {sortedEpisodes.length} Episodes
            </span>
          )}

          <form onSubmit={handleJumpSubmit} className="relative flex-1 sm:flex-none sm:w-44 min-w-[130px]">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-500" />
            <input
              type="text"
              inputMode="numeric"
              value={epSearch}
              onChange={(e) => setEpSearch(e.target.value)}
              placeholder="Jump to ep..."
              aria-label="Search or jump to episode number"
              className="w-full h-9 pl-8 pr-3 rounded-lg bg-card/80 border border-white/10 text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-primary/70 transition-colors tabular-nums"
            />
          </form>
        </div>
      )}

      {/* No filter match */}
      {displayedEpisodes.length === 0 ? (
        <div className="py-8 text-center text-xs text-neutral-400 rounded-xl bg-card/30 border border-white/[0.06]">
          No episode matching &ldquo;{epSearch}&rdquo;.
        </div>
      ) : sortedEpisodes.length <= 12 ? (
        /* Detailed Thumbnail List (Short seasons <= 12 eps) */
        <div className="flex flex-col gap-2.5 max-w-4xl animate-fade-in">
          {displayedEpisodes.map((ep) => {
            const isCurrent = currentEpisodeNumber === ep.episode_number;
            const { isWatched, progressPercent } = getStatus(ep.episode_number);
            const hasCustomTitle = !isGenericEpisodeTitle(ep.title, ep.episode_number);

            return (
              <Link
                key={ep.episode_number}
                to={`/watch/${animeId}/${ep.episode_number}`}
                className={`group flex items-center gap-3.5 p-2.5 sm:p-3 rounded-xl border transition-colors duration-150 select-none ${
                  isCurrent
                    ? "bg-primary/10 border-primary/60"
                    : isWatched
                      ? "bg-card/30 hover:bg-card/70 border-white/[0.05] opacity-65 hover:opacity-100"
                      : "bg-card/70 hover:bg-card border-white/[0.08] hover:border-white/20"
                }`}
              >
                {/* Thumbnail */}
                <div className="w-24 sm:w-32 aspect-video rounded-lg overflow-hidden bg-muted/20 relative shrink-0 border border-white/[0.06]">
                  <img
                    src={animeImage || "/placeholder-anime.jpg"}
                    alt={`Episode ${ep.episode_number}`}
                    loading="lazy"
                    className={`w-full h-full object-cover group-hover:scale-105 transition-transform duration-300 ${
                      isWatched && !isCurrent ? "grayscale-[35%] opacity-75" : ""
                    }`}
                  />
                  <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                    <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center shadow-md">
                      <Play className="w-3.5 h-3.5 text-white fill-white ml-0.5" />
                    </div>
                  </div>
                  <span className="absolute bottom-1 right-1 bg-black/80 text-[10px] font-bold px-1.5 py-0.5 rounded text-white tabular-nums">
                    EP {ep.episode_number}
                  </span>
                  {!isWatched && progressPercent > 0 && (
                    <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/15">
                      <div
                        className="h-full bg-primary"
                        style={{ width: `${progressPercent * 100}%` }}
                      />
                    </div>
                  )}
                </div>

                {/* Info */}
                <div className="flex-1 min-w-0 space-y-1">
                  {(hasCustomTitle || ep.filler || ep.recap || isWatched) && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {hasCustomTitle && (
                        <span
                          className={`text-[10px] font-bold uppercase tracking-wider tabular-nums ${
                            isCurrent ? "text-primary" : "text-neutral-400"
                          }`}
                        >
                          Episode {ep.episode_number}
                        </span>
                      )}
                      {ep.filler && (
                        <span className="text-[9px] font-bold px-1.5 py-0.5 bg-amber-500/15 text-amber-400 rounded uppercase tracking-wider">
                          Filler
                        </span>
                      )}
                      {ep.recap && (
                        <span className="text-[9px] font-bold px-1.5 py-0.5 bg-blue-500/15 text-blue-400 rounded uppercase tracking-wider">
                          Recap
                        </span>
                      )}
                      {isWatched && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-400/90">
                          <Check className="w-3 h-3" />
                          Watched
                        </span>
                      )}
                    </div>
                  )}

                  <h3
                    className={`text-sm sm:text-base font-semibold leading-snug truncate group-hover:text-primary transition-colors ${
                      isCurrent
                        ? "text-primary"
                        : isWatched
                          ? "text-neutral-400"
                          : "text-white"
                    }`}
                  >
                    {hasCustomTitle ? ep.title : `Episode ${ep.episode_number}`}
                  </h3>

                  {ep.aired && (
                    <p className="text-[11px] text-neutral-500 font-medium">
                      {new Date(ep.aired).toLocaleDateString(undefined, {
                        year: "numeric",
                        month: "short",
                        day: "numeric",
                      })}
                    </p>
                  )}
                </div>

                <Play className="w-4 h-4 text-neutral-500 group-hover:text-primary shrink-0 mr-1 transition-colors" />
              </Link>
            );
          })}
        </div>
      ) : useCompactTileGrid ? (
        /* Compact Number-Tile Grid (Long-running / generic titles — Bilibili / HiAnime style) */
        <div className="grid grid-cols-5 sm:grid-cols-8 md:grid-cols-10 lg:grid-cols-12 gap-1.5 sm:gap-2 animate-fade-in">
          {displayedEpisodes.map((ep) => {
            const isCurrent = currentEpisodeNumber === ep.episode_number;
            const { isWatched, progressPercent } = getStatus(ep.episode_number);

            return (
              <Link
                key={ep.episode_number}
                to={`/watch/${animeId}/${ep.episode_number}`}
                title={`Episode ${ep.episode_number}${ep.filler ? " (Filler)" : ""}`}
                className={`relative h-10 rounded-lg border flex items-center justify-center text-xs sm:text-sm font-semibold tabular-nums transition-colors duration-150 select-none overflow-hidden ${
                  isCurrent
                    ? "bg-primary text-white border-primary shadow-sm"
                    : isWatched
                      ? "bg-card/30 text-neutral-500 border-white/[0.05] hover:bg-card/80 hover:text-neutral-200"
                      : ep.filler
                        ? "bg-amber-500/10 text-amber-200 border-amber-500/25 hover:bg-amber-500/20"
                        : "bg-card/80 text-neutral-100 border-white/[0.08] hover:bg-white/[0.1] hover:border-white/20"
                }`}
              >
                <span>{ep.episode_number}</span>
                {!isWatched && progressPercent > 0 && (
                  <span className="absolute bottom-0 left-0 right-0 h-[2.5px] bg-white/10">
                    <span
                      className="block h-full bg-primary"
                      style={{ width: `${progressPercent * 100}%` }}
                    />
                  </span>
                )}
              </Link>
            );
          })}
        </div>
      ) : (
        /* Named Episode Cards (Medium/Long seasons WITH real episode titles) */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 animate-fade-in">
          {displayedEpisodes.map((ep) => {
            const isCurrent = currentEpisodeNumber === ep.episode_number;
            const { isWatched, progressPercent } = getStatus(ep.episode_number);
            const hasCustomTitle = !isGenericEpisodeTitle(ep.title, ep.episode_number);

            return (
              <Link
                key={ep.episode_number}
                to={`/watch/${animeId}/${ep.episode_number}`}
                className={`group relative flex items-center gap-3 px-3 py-2.5 rounded-lg border transition-colors duration-150 select-none overflow-hidden ${
                  isCurrent
                    ? "bg-primary/12 border-primary/60"
                    : isWatched
                      ? "bg-card/30 hover:bg-card/70 border-white/[0.05] opacity-65 hover:opacity-100"
                      : "bg-card/75 hover:bg-card border-white/[0.08] hover:border-white/20"
                }`}
              >
                <span
                  className={`w-8 h-8 rounded-md flex items-center justify-center text-xs font-bold tabular-nums shrink-0 ${
                    isCurrent
                      ? "bg-primary text-white"
                      : isWatched
                        ? "bg-white/[0.05] text-neutral-500"
                        : "bg-white/[0.07] text-neutral-200 group-hover:bg-primary/20 group-hover:text-primary"
                  }`}
                >
                  {ep.episode_number}
                </span>

                <div className="flex-1 min-w-0">
                  <p
                    className={`text-xs sm:text-sm font-medium truncate group-hover:text-primary transition-colors ${
                      isCurrent
                        ? "text-primary font-semibold"
                        : isWatched
                          ? "text-neutral-400"
                          : "text-neutral-100"
                    }`}
                  >
                    {hasCustomTitle ? ep.title : `Episode ${ep.episode_number}`}
                  </p>
                </div>

                {isWatched && <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                {ep.filler && !isWatched && (
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 uppercase shrink-0">
                    Filler
                  </span>
                )}

                {!isWatched && progressPercent > 0 && (
                  <div className="absolute bottom-0 left-0 right-0 h-[2.5px] bg-white/10">
                    <div
                      className="h-full bg-primary"
                      style={{ width: `${progressPercent * 100}%` }}
                    />
                  </div>
                )}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default EpisodeList;

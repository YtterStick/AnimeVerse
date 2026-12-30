import { useState, useMemo, useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Play,
  Check,
  AlertCircle,
  Search,
  ChevronDown,
  List,
  LayoutGrid,
} from "lucide-react";
import type { Episode } from "@/types";
import { useWatchHistory } from "@/hooks/useWatchHistory";
import { getEpisodeWatchStatus } from "@/lib/watchProgress";
import {
  useEpisodeMetadata,
  formatAnimeDuration,
} from "@/hooks/useEpisodeMetadata";
import { getAnimeArcs } from "@/lib/animeArcs";
import { animeWatchPath } from "@/lib/animeRoutes";

interface EpisodeListProps {
  animeId: number;
  animeTitle?: string | null;
  episodes: Episode[];
  loading: boolean;
  currentEpisodeNumber?: number;
  animeImage?: string;
  animeDuration?: string | null;
}

function isGenericEpisodeTitle(
  title: string | null | undefined,
  epNum: number
): boolean {
  if (!title) return true;
  const trimmed = title.trim().toLowerCase();
  return (
    trimmed === "" ||
    trimmed === `episode ${epNum}` ||
    trimmed === `ep ${epNum}` ||
    trimmed === `${epNum}`
  );
}

function EpisodeThumbnail({
  src,
  fallbackSrc,
  alt,
  isWatched,
  isCurrent,
  progressPercent,
}: {
  src?: string;
  fallbackSrc?: string;
  alt: string;
  isWatched: boolean;
  isCurrent: boolean;
  progressPercent: number;
}) {
  const nextSrc = src || fallbackSrc || "";
  const [imgSrc, setImgSrc] = useState(nextSrc);
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setImgSrc((prev) => {
      if (prev !== nextSrc) {
        setLoaded(false);
        return nextSrc;
      }
      return prev;
    });
  }, [nextSrc]);

  useEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setLoaded(true);
    }
  }, [imgSrc]);

  const barPct = isWatched
    ? 100
    : Math.min(100, Math.max(0, Math.round(progressPercent * 100)));

  return (
    <div className="relative w-[132px] sm:w-[168px] aspect-video rounded-md overflow-hidden bg-white/[0.06] shrink-0">
      {!loaded && (
        <div className="absolute inset-0 skeleton-shimmer bg-white/[0.06]" />
      )}
      {imgSrc && (
        <img
          ref={imgRef}
          src={imgSrc}
          alt={alt}
          loading="lazy"
          onLoad={() => setLoaded(true)}
          onError={() => {
            if (fallbackSrc && imgSrc !== fallbackSrc) {
              setImgSrc(fallbackSrc);
            } else {
              setLoaded(true);
            }
          }}
          className={`w-full h-full object-cover transition-all duration-300 group-hover:scale-105 ${
            loaded ? "opacity-100" : "opacity-0"
          } ${isWatched && !isCurrent ? "opacity-75" : ""}`}
        />
      )}

      {/* Subtle Centered Circular Play Icon */}
      <div className="absolute inset-0 bg-black/25 group-hover:bg-black/15 transition-colors flex items-center justify-center">
        <span className="inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full bg-black/55 border border-white/85 text-white shadow-md group-hover:scale-110 transition-transform">
          <Play className="w-4 h-4 fill-white ml-0.5" />
        </span>
      </div>

      {/* Thin Red Watch Progress Bar */}
      {barPct > 0 && (
        <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/25">
          <div
            className="h-full bg-[#e50914]"
            style={{ width: `${barPct}%` }}
          />
        </div>
      )}
    </div>
  );
}

export function EpisodeList({
  animeId,
  animeTitle,
  episodes,
  loading,
  currentEpisodeNumber,
  animeImage,
  animeDuration,
}: EpisodeListProps) {
  const navigate = useNavigate();
  const { history } = useWatchHistory();
  const [activeRangeIndex, setActiveRangeIndex] = useState(0);
  const [epSearch, setEpSearch] = useState("");
  const [highlightedEp, setHighlightedEp] = useState<number | null>(null);
  const [viewMode, setViewMode] = useState<"list" | "grid">("list");

  const itemRefs = useRef<Map<number, HTMLElement>>(new Map());

  const sortedEpisodes = useMemo(
    () => [...episodes].sort((a, b) => a.episode_number - b.episode_number),
    [episodes]
  );

  // Reset range & search when switching anime (always keep Detailed List View by default)
  useEffect(() => {
    setActiveRangeIndex(0);
    setEpSearch("");
    setHighlightedEp(null);
  }, [animeId]);

  // Lazy-fetch rich episode metadata only when Detailed List View is active
  const { metadata } = useEpisodeMetadata(animeId, viewMode === "list");

  const defaultDurationLabel = useMemo(
    () => formatAnimeDuration(animeDuration),
    [animeDuration]
  );

  const customArcs = useMemo(() => {
    const maxEp = sortedEpisodes.length > 0 ? sortedEpisodes[sortedEpisodes.length - 1].episode_number : 0;
    return getAnimeArcs(animeId, maxEp);
  }, [animeId, sortedEpisodes]);

  // Chunking: use named Arcs when available (e.g. One Piece), else 25 per batch in Detailed List View or 50/100 in Grid View
  const chunkSize =
    viewMode === "list"
      ? 25
      : sortedEpisodes.length > 200
        ? 100
        : 50;

  const ranges = useMemo<Array<{ label: string; start: number; end: number }>>(() => {
    if (customArcs && customArcs.length > 0) {
      return customArcs;
    }
    const list: Array<{ label: string; start: number; end: number }> = [];
    for (let i = 0; i < sortedEpisodes.length; i += chunkSize) {
      const start = sortedEpisodes[i].episode_number;
      const end =
        sortedEpisodes[Math.min(i + chunkSize - 1, sortedEpisodes.length - 1)]
          .episode_number;
      list.push({ label: `Episodes ${start} – ${end}`, start, end });
    }
    return list;
  }, [customArcs, sortedEpisodes, chunkSize]);

  // Keep activeRangeIndex within bounds when switching between 25-ep and 100-ep chunks
  useEffect(() => {
    if (activeRangeIndex >= ranges.length && ranges.length > 0) {
      setActiveRangeIndex(0);
    }
  }, [ranges.length, activeRangeIndex]);

  // Auto-select range containing current episode
  useEffect(() => {
    if (ranges.length > 0 && currentEpisodeNumber) {
      const idx = ranges.findIndex(
        (r) => currentEpisodeNumber >= r.start && currentEpisodeNumber <= r.end
      );
      if (idx !== -1) setActiveRangeIndex(idx);
    }
  }, [currentEpisodeNumber, ranges]);

  const trimmedQuery = epSearch.trim();
  const numericQuery = /^\d+$/.test(trimmedQuery)
    ? parseInt(trimmedQuery, 10)
    : null;

  // Jump to Episode: typing an episode number auto-switches to the right batch & scrolls/highlights it
  useEffect(() => {
    if (numericQuery === null) {
      setHighlightedEp(null);
      return;
    }
    const exists = sortedEpisodes.some((ep) => ep.episode_number === numericQuery);
    if (!exists) {
      setHighlightedEp(null);
      return;
    }
    const targetRangeIdx = ranges.findIndex(
      (r) => numericQuery >= r.start && numericQuery <= r.end
    );
    if (targetRangeIdx !== -1 && targetRangeIdx !== activeRangeIndex) {
      setActiveRangeIndex(targetRangeIdx);
    }
    setHighlightedEp(numericQuery);

    const timer = window.setTimeout(() => {
      const el = itemRefs.current.get(numericQuery);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [numericQuery, sortedEpisodes, ranges, activeRangeIndex]);

  const displayedEpisodes = useMemo(() => {
    // Non-numeric text search filters by title/synopsis across all episodes
    if (trimmedQuery && numericQuery === null) {
      const q = trimmedQuery.toLowerCase();
      return sortedEpisodes.filter((ep) => {
        const meta = metadata[ep.episode_number];
        return (
          String(ep.episode_number).includes(q) ||
          (ep.title && ep.title.toLowerCase().includes(q)) ||
          (meta?.title && meta.title.toLowerCase().includes(q)) ||
          (meta?.synopsis && meta.synopsis.toLowerCase().includes(q))
        );
      });
    }

    const range = ranges[activeRangeIndex];
    if (!range) return sortedEpisodes;
    return sortedEpisodes.filter(
      (ep) => ep.episode_number >= range.start && ep.episode_number <= range.end
    );
  }, [sortedEpisodes, ranges, activeRangeIndex, trimmedQuery, numericQuery, metadata]);

  const handleJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (
      numericQuery !== null &&
      sortedEpisodes.some((ep) => ep.episode_number === numericQuery)
    ) {
      navigate(animeWatchPath(animeId, numericQuery, animeTitle));
    }
  };

  const getStatus = (epNum: number) =>
    getEpisodeWatchStatus(animeId, epNum, history);

  if (loading && episodes.length === 0) {
    return (
      <div className="space-y-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="space-y-2.5 py-2">
            <div className="flex items-center gap-3.5">
              <div className="w-[132px] sm:w-[168px] aspect-video rounded-md bg-white/[0.06] skeleton-shimmer shrink-0" />
              <div className="flex-1 space-y-2">
                <div className="h-4 w-3/4 rounded bg-white/[0.06] skeleton-shimmer" />
                <div className="h-3 w-14 rounded bg-white/[0.05] skeleton-shimmer" />
              </div>
            </div>
            <div className="h-3 w-full rounded bg-white/[0.04] skeleton-shimmer" />
          </div>
        ))}
      </div>
    );
  }

  if (episodes.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center p-8 bg-card/20 rounded-xl border border-white/[0.06] text-center">
        <AlertCircle className="w-7 h-7 text-muted-foreground/60 mb-2" />
        <p className="text-sm font-medium text-muted-foreground">
          No episodes listed yet.
        </p>
        <p className="text-xs text-muted-foreground/60 mt-1">
          Episodes might not be populated on the external index.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Controls Bar: Episode Range Dropdown, Jump to ep..., & Detailed List / Compact Grid Toggle */}
      <div className="flex items-center justify-between gap-2.5 flex-wrap">
        <div className="flex items-center gap-2.5">
          {ranges.length > 1 ? (
            <div className="relative">
              <select
                value={activeRangeIndex}
                onChange={(e) => {
                  setActiveRangeIndex(Number(e.target.value));
                  setEpSearch("");
                  setHighlightedEp(null);
                }}
                aria-label="Episode range"
                className="appearance-none h-9 pl-3 pr-8 rounded-lg bg-[#16161d] border border-white/12 text-xs sm:text-sm font-semibold text-white hover:border-white/25 focus:outline-none focus:border-primary transition-colors cursor-pointer tabular-nums"
              >
                {ranges.map((r, idx) => (
                  <option
                    key={idx}
                    value={idx}
                    className="bg-[#111114] text-white"
                  >
                    {r.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-400" />
            </div>
          ) : (
            <span className="text-xs sm:text-sm font-semibold text-neutral-400 tabular-nums">
              {sortedEpisodes.length}{" "}
              {sortedEpisodes.length === 1 ? "Episode" : "Episodes"}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 flex-1 sm:flex-none justify-end">
          <form
            onSubmit={handleJumpSubmit}
            className="relative flex-1 sm:flex-none sm:w-44 min-w-[128px]"
          >
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-500" />
            <input
              type="text"
              value={epSearch}
              onChange={(e) => setEpSearch(e.target.value)}
              placeholder="Jump to ep..."
              aria-label="Jump to episode number or search title"
              className="w-full h-9 pl-8 pr-3 rounded-lg bg-[#16161d] border border-white/10 text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-primary/70 transition-colors tabular-nums"
            />
          </form>

          {/* Detailed List / Compact Grid View Toggle */}
          <div
            className="inline-flex items-center rounded-lg border border-white/10 bg-[#16161d] p-0.5 shrink-0"
            role="group"
            aria-label="Episode view mode"
          >
            <button
              type="button"
              onClick={() => setViewMode("list")}
              aria-pressed={viewMode === "list"}
              title="Detailed List View"
              className={`inline-flex items-center justify-center h-8 w-8 rounded-md transition-colors cursor-pointer ${
                viewMode === "list"
                  ? "bg-white text-black"
                  : "text-neutral-400 hover:text-white"
              }`}
            >
              <List className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              aria-pressed={viewMode === "grid"}
              title="Compact Grid View"
              className={`inline-flex items-center justify-center h-8 w-8 rounded-md transition-colors cursor-pointer ${
                viewMode === "grid"
                  ? "bg-white text-black"
                  : "text-neutral-400 hover:text-white"
              }`}
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Empty Search Match */}
      {displayedEpisodes.length === 0 ? (
        <div className="py-10 text-center text-xs text-neutral-400">
          No episode matching &ldquo;{epSearch}&rdquo;.
        </div>
      ) : viewMode === "grid" ? (
        /* COMPACT GRID VIEW (Numbered Tiles for 50+ / 1,000+ Episode Shows) */
        <div className="grid grid-cols-5 sm:grid-cols-8 md:grid-cols-10 gap-2 animate-fade-in">
          {displayedEpisodes.map((ep) => {
            const isCurrent = currentEpisodeNumber === ep.episode_number;
            const isHighlighted = highlightedEp === ep.episode_number;
            const { isWatched, progressPercent } = getStatus(ep.episode_number);
            const meta = metadata[ep.episode_number];
            const titleLabel =
              meta?.title ||
              (!isGenericEpisodeTitle(ep.title, ep.episode_number)
                ? ep.title
                : `Episode ${ep.episode_number}`);

            return (
              <Link
                key={ep.episode_number}
                ref={(el) => {
                  if (el) itemRefs.current.set(ep.episode_number, el);
                  else itemRefs.current.delete(ep.episode_number);
                }}
                to={animeWatchPath(animeId, ep.episode_number, animeTitle)}
                title={`${ep.episode_number}. ${titleLabel}`}
                className={`relative h-10 rounded-lg border flex items-center justify-center text-xs font-bold tabular-nums transition-all overflow-hidden ${
                  isCurrent
                    ? "bg-white text-black border-white"
                    : isHighlighted
                      ? "bg-primary text-white border-primary ring-2 ring-primary/60 scale-105"
                      : isWatched
                        ? "bg-white/[0.02] border-white/[0.06] text-neutral-500 hover:bg-white/[0.08] hover:text-white"
                        : "bg-white/[0.05] border-white/10 text-white hover:bg-white/[0.12]"
                }`}
              >
                <span>{ep.episode_number}</span>
                {!isCurrent && !isWatched && progressPercent > 0 && (
                  <span
                    className="absolute bottom-0 left-0 h-[2.5px] bg-[#e50914]"
                    style={{ width: `${Math.min(100, progressPercent * 100)}%` }}
                  />
                )}
              </Link>
            );
          })}
        </div>
      ) : (
        /* DETAILED LIST VIEW (Netflix-Style Borderless Vertical Layout — No Download Button) */
        <div className="flex flex-col divide-y divide-white/[0.07] max-w-4xl animate-fade-in">
          {displayedEpisodes.map((ep) => {
            const isCurrent = currentEpisodeNumber === ep.episode_number;
            const isHighlighted = highlightedEp === ep.episode_number;
            const { isWatched, progressPercent } = getStatus(ep.episode_number);
            const meta = metadata[ep.episode_number];

            const customTitle =
              meta?.title ||
              (!isGenericEpisodeTitle(ep.title, ep.episode_number)
                ? ep.title!.trim()
                : null);
            const resolvedTitle = customTitle
              ? `${ep.episode_number}. ${customTitle}`
              : `Episode ${ep.episode_number}`;
            const resolvedDuration = meta?.duration || defaultDurationLabel;
            const resolvedSynopsis = meta?.synopsis;

            return (
              <Link
                key={ep.episode_number}
                ref={(el) => {
                  if (el) itemRefs.current.set(ep.episode_number, el);
                  else itemRefs.current.delete(ep.episode_number);
                }}
                to={animeWatchPath(animeId, ep.episode_number, animeTitle)}
                className={`group block py-4 first:pt-1 px-2 -mx-2 rounded-xl transition-colors select-none ${
                  isHighlighted
                    ? "bg-primary/15 ring-1 ring-primary/60"
                    : isCurrent
                      ? "bg-white/[0.07]"
                      : "hover:bg-white/[0.04]"
                }`}
              >
                {/* Top Row: Thumbnail (Left) + Bold Title & Muted Duration (Right, full width) */}
                <div className="flex items-center gap-3.5 sm:gap-4">
                  <EpisodeThumbnail
                    src={meta?.thumbnail}
                    fallbackSrc={animeImage}
                    alt={resolvedTitle}
                    isWatched={isWatched}
                    isCurrent={isCurrent}
                    progressPercent={progressPercent}
                  />

                  <div className="flex-1 min-w-0 space-y-1">
                    <h3 className="text-[14px] sm:text-[15px] font-bold text-white leading-snug line-clamp-2 group-hover:text-white/95">
                      {resolvedTitle}
                    </h3>

                    <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-400">
                      {resolvedDuration && (
                        <span className="tabular-nums font-medium">
                          {resolvedDuration}
                        </span>
                      )}
                      {isCurrent && (
                        <span className="text-[10px] font-bold uppercase tracking-wider text-primary">
                          Now Playing
                        </span>
                      )}
                      {ep.filler && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 uppercase tracking-wider">
                          Filler
                        </span>
                      )}
                      {ep.recap && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-300 uppercase tracking-wider">
                          Recap
                        </span>
                      )}
                      {isWatched && !isCurrent && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400/90 font-medium">
                          <Check className="w-3 h-3" />
                          Watched
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Bottom Row: Full-Width 2–3 Line Synopsis (omitted cleanly when unavailable) */}
                {resolvedSynopsis && (
                  <p className="mt-2.5 text-xs sm:text-[13px] text-neutral-400 leading-relaxed line-clamp-3">
                    {resolvedSynopsis}
                  </p>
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

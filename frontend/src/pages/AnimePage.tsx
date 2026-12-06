import { useEffect, useMemo, useState } from "react";
import { useParams, useLocation, Link } from "react-router-dom";
import {
  Star,
  Calendar,
  Play,
  Plus,
  Check,
  AlertCircle,
  RefreshCw,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { useAnimeDetail, useAnimeEpisodes } from "@/hooks/useAnime";
import { useWatchHistory, useWatchlist } from "@/hooks/useWatchHistory";
import { getRecentLocalHistory, isEpisodeFinished } from "@/lib/watchProgress";
import { EpisodeList } from "@/components/anime/EpisodeList";
import { AnimeSeasons } from "@/components/anime/AnimeSeasons";
import { GenreBadge } from "@/components/anime/GenreBadge";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { formatScore } from "@/lib/utils";
import { useTitleLanguage } from "@/contexts/TitleLanguageContext";
import { useToast } from "@/contexts/ToastContext";
import type { Anime } from "@/types";

export function AnimePage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const animeId = parseInt(id || "", 10);
  const initialAnime = (location.state as { anime?: Anime } | null)?.anime ?? null;

  const [synopsisExpanded, setSynopsisExpanded] = useState(false);
  const [watchlistAnimKey, setWatchlistAnimKey] = useState(0);
  const [justAddedBurst, setJustAddedBurst] = useState(false);

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    setSynopsisExpanded(false);
  }, [animeId]);

  const { anime, loading: detailLoading, error: detailError, retry } = useAnimeDetail(
    animeId,
    initialAnime
  );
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
    }
  }, [anime, formatTitle]);

  const isUpcoming =
    anime?.status === "Not yet aired" ||
    anime?.status === "Upcoming" ||
    anime?.status === "NOT_YET_RELEASED";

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

  const handleWatchlistToggle = async () => {
    setWatchlistAnimKey((k) => k + 1);
    try {
      if (isSaved) {
        setJustAddedBurst(false);
        await removeFromWatchlist(anime.mal_id);
        toast.info(`Removed "${title}" from Watchlist`);
      } else {
        setJustAddedBurst(true);
        window.setTimeout(() => setJustAddedBurst(false), 520);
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
        toast.success(`Added "${title}" to Watchlist`);
      }
    } catch {
      setJustAddedBurst(false);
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
          <Link to={`/watch/${anime.mal_id}/${resumeEpisode ?? 1}`}>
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
    <Button
      key={`anime-wl-${watchlistAnimKey}`}
      variant={isUpcoming && !anime.trailer?.url ? "default" : "outline"}
      onClick={handleWatchlistToggle}
      className={`relative rounded-lg h-11 ${
        compact ? "px-4" : "px-5"
      } border flex items-center justify-center gap-2 font-semibold transition-colors cursor-pointer active:scale-[0.97] ${
        watchlistAnimKey > 0 ? "watchlist-btn-pop" : ""
      } ${
        isSaved
          ? "bg-primary/15 border-primary/45 text-white hover:bg-primary/25"
          : isUpcoming && !anime.trailer?.url
            ? "bg-primary hover:bg-primary/90 text-white border-transparent flex-1"
            : "border-white/15 bg-white/[0.06] hover:bg-white/[0.12] text-white"
      }`}
    >
      {justAddedBurst && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-lg border border-primary/80 watchlist-ring-burst"
        />
      )}
      {isSaved ? (
        <>
          <Check
            key={`anime-wl-saved-${watchlistAnimKey}`}
            className={`w-4 h-4 text-primary shrink-0 ${
              watchlistAnimKey > 0 ? "watchlist-icon-pop" : ""
            }`}
          />
          <span>{compact ? "Saved" : "In Watchlist"}</span>
        </>
      ) : (
        <>
          <Plus
            key={`anime-wl-add-${watchlistAnimKey}`}
            className={`w-4 h-4 shrink-0 ${watchlistAnimKey > 0 ? "watchlist-icon-pop" : ""}`}
          />
          <span>{compact ? "My List" : "Add to List"}</span>
        </>
      )}
    </Button>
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
      {/* Compact Atmospheric Backdrop */}
      <div className="relative w-full h-[200px] sm:h-[260px] lg:h-[340px] bg-[#09090b] overflow-hidden">
        <img
          src={bannerImage}
          alt=""
          aria-hidden="true"
          className="w-full h-full object-cover object-center opacity-35 blur-sm scale-105"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-background via-background/75 to-black/30" />
        <div className="hidden lg:block absolute inset-0 bg-gradient-to-r from-background/80 via-transparent to-transparent" />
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
                  episodes={episodes}
                  loading={episodesLoading}
                  animeImage={image}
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

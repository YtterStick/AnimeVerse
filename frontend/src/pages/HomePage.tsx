import { useState, useEffect, useMemo, useRef } from "react";
import { Link } from "react-router-dom";
import { Play, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useTrending, useTopAiring, useNetflixSeries, usePopular } from "@/hooks/useAnime";
import { useWatchHistory, useWatchlist } from "@/hooks/useWatchHistory";
import { usePersonalizedRecommendations } from "@/hooks/usePersonalizedRecommendations";
import { useCuratedPicks } from "@/lib/curatedPicks";
import {
  getRecentLocalHistory,
  isEpisodeFinished,
  removeLocalAnimeHistory,
} from "@/lib/watchProgress";
import { useToast } from "@/contexts/ToastContext";
import { HeroBanner } from "@/components/anime/HeroBanner";
import { AnimeCarousel } from "@/components/anime/AnimeCarousel";
import { FeaturedCollectionBand } from "@/components/anime/FeaturedCollectionBand";
import { EstimatedSchedule } from "@/components/anime/EstimatedSchedule";
import { formatEpisodeNumber } from "@/lib/utils";
import { useLayout } from "@/contexts/LayoutContext";
import { useTitleLanguage } from "@/contexts/TitleLanguageContext";
import { useEpisodeMetadata } from "@/hooks/useEpisodeMetadata";
import { animeDetailPath, animeWatchPath } from "@/lib/animeRoutes";

function formatResumeTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

interface ContinueWatchingCardProps {
  item: ContinueItem;
  displayTitle: string;
  tvMode: boolean;
  onDismiss: (e: React.MouseEvent, item: ContinueItem) => void;
}

function ContinueWatchingCard({
  item,
  displayTitle,
  tvMode,
  onDismiss,
}: ContinueWatchingCardProps) {
  const cardRef = useRef<HTMLAnchorElement>(null);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const el = cardRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          obs.disconnect();
        }
      },
      { rootMargin: "200px" }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const { metadata } = useEpisodeMetadata(item.anime_id, inView);
  const epMeta = metadata[item.episode_number];
  const [epImgFailed, setEpImgFailed] = useState(false);

  const hasEpisodeThumb = Boolean(epMeta?.thumbnail && !epImgFailed);
  const fallbackImg = item.anime_image || "/placeholder-anime.jpg";
  const imgSrc = hasEpisodeThumb ? epMeta!.thumbnail! : fallbackImg;

  const progress = item.duration_seconds > 0 ? item.progress_seconds / item.duration_seconds : 0;
  const progressPct = Math.min(100, Math.max(0, progress * 100));

  const candidateTitle = (epMeta?.title || item.episode_title || "").trim();
  const isGenericEpTitle =
    !candidateTitle ||
    new RegExp(`^(episode|ep\\.?)\\s*0*${item.episode_number}$`, "i").test(candidateTitle) ||
    candidateTitle === String(item.episode_number);
  const episodeLabel = isGenericEpTitle
    ? formatEpisodeNumber(item.episode_number)
    : `${formatEpisodeNumber(item.episode_number)} — ${candidateTitle}`;

  const remainingSeconds = Math.max(0, item.duration_seconds - item.progress_seconds);
  const remainingMins = Math.ceil(remainingSeconds / 60);
  const resumeBadge =
    item.progress_seconds <= 0
      ? "Up Next"
      : `${formatResumeTime(item.progress_seconds)} • ${remainingMins}m left`;

  return (
    <Link
      ref={cardRef}
      to={animeWatchPath(item.anime_id, item.episode_number, displayTitle)}
      className={`group relative flex flex-col shrink-0 snap-start bg-card rounded-lg overflow-hidden border border-border/40 shadow-sm card-hover ${
        tvMode
          ? "w-[220px] sm:w-[250px] md:w-[270px]"
          : "w-[172px] sm:w-[215px] md:w-[235px]"
      }`}
    >
      <div className="aspect-[16/9] w-full relative overflow-hidden bg-muted">
        <img
          src={imgSrc}
          alt={`${displayTitle} ${formatEpisodeNumber(item.episode_number)}`}
          width={235}
          height={132}
          loading="lazy"
          decoding="async"
          fetchPriority="low"
          style={{ imageOrientation: "from-image" }}
          onError={() => {
            if (hasEpisodeThumb) setEpImgFailed(true);
          }}
          className={`w-full h-full object-cover transition-transform duration-300 group-hover:scale-105 ${
            hasEpisodeThumb ? "object-center" : "object-[center_20%]"
          }`}
        />
        {/* Subtle bottom gradient for badge legibility */}
        <div className="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/80 via-black/35 to-transparent pointer-events-none" />

        {/* Resume timestamp / Up Next badge */}
        <span className="absolute bottom-1.5 left-1.5 z-10 px-1.5 py-0.5 rounded bg-black/80 text-[10px] font-medium tabular-nums text-white/95 pointer-events-none">
          {resumeBadge}
        </span>

        {/* Play overlay on hover */}
        <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
          <Play className="w-8 h-8 text-white fill-white" />
        </div>

        {/* Subtle dismiss button tucked in the corner */}
        <button
          type="button"
          onClick={(e) => onDismiss(e, item)}
          aria-label={`Remove ${displayTitle} from Continue Watching`}
          title="Remove from Continue Watching"
          className={`absolute top-1.5 right-1.5 z-10 w-5 h-5 rounded-full bg-black/55 hover:bg-red-500/90 text-white/75 hover:text-white border border-white/10 flex items-center justify-center transition-all cursor-pointer ${
            tvMode
              ? "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"
              : "opacity-60 sm:opacity-0 sm:group-hover:opacity-100"
          }`}
        >
          <X className="w-3 h-3" />
        </button>
      </div>

      <div className={tvMode ? "p-3.5" : "p-2.5 sm:p-3"}>
        <h3
          className={`${
            tvMode ? "text-sm" : "text-xs"
          } font-semibold leading-tight line-clamp-1 text-foreground group-hover:text-primary transition-colors`}
        >
          {displayTitle}
        </h3>
        <p
          className={`${
            tvMode ? "text-xs" : "text-[10px]"
          } font-medium tabular-nums text-muted-foreground mt-1 truncate`}
        >
          {episodeLabel}
        </p>
      </div>

      {/* Progress Bar */}
      <div className="h-1 bg-secondary w-full">
        <div
          className="h-full bg-primary"
          style={{ width: `${progressPct}%` }}
        />
      </div>
    </Link>
  );
}

interface ContinueItem {
  id: string | number;
  anime_id: number;
  anime_title: string;
  anime_image: string | null;
  episode_number: number;
  episode_title?: string;
  progress_seconds: number;
  duration_seconds: number;
  cloudIds: string[];
}

export function HomePage() {
  const { tvMode } = useLayout();
  const { formatTitle } = useTitleLanguage();
  const belowFoldSentinelRef = useRef<HTMLDivElement>(null);
  const [loadBelowFold, setLoadBelowFold] = useState(false);
  const [recsReady, setRecsReady] = useState(false);

  // Above-the-fold priority fetches
  const { data: trending, loading: trendingLoading } = useTrending();
  const { data: curatedPicks, loading: curatedPicksLoading } = useCuratedPicks();

  // Below-the-fold carousels — pre-fetched smoothly as the user approaches them
  const { data: netflixSeries, loading: netflixLoading } = useNetflixSeries(loadBelowFold);
  const { data: topAiring, loading: topAiringLoading } = useTopAiring(loadBelowFold);
  const { data: popular, loading: popularLoading } = usePopular(loadBelowFold);
  const { history, deleteEntry } = useWatchHistory();
  const { watchlist } = useWatchlist();
  const toast = useToast();
  const [localHistory, setLocalHistory] = useState(() => getRecentLocalHistory());
  const [dismissedAnimeIds, setDismissedAnimeIds] = useState<Set<number>>(() => new Set());
  const continueScrollRef = useRef<HTMLDivElement>(null);
  const continueRafRef = useRef<number>(0);
  const [showContinueLeft, setShowContinueLeft] = useState(false);
  const [showContinueRight, setShowContinueRight] = useState(false);

  // Slightly defer personalized recommendations so first paint stays buttery at 60fps
  useEffect(() => {
    const timer = window.setTimeout(() => setRecsReady(true), 250);
    return () => window.clearTimeout(timer);
  }, []);

  // Pre-load lower carousels right before they enter the viewport
  useEffect(() => {
    const el = belowFoldSentinelRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setLoadBelowFold(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setLoadBelowFold(true);
          obs.disconnect();
        }
      },
      { rootMargin: "550px" }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const {
    personalizedPicks,
    becauseYouWatched,
  } = usePersonalizedRecommendations(history, localHistory, watchlist, recsReady);

  useEffect(() => {
    document.title = "AniVerse";
    setLocalHistory(getRecentLocalHistory());
  }, []);

  // Merge local instant progress and cloud history into an accurate continue-watching list
  const continueWatchingItems = useMemo<ContinueItem[]>(() => {
    interface MergedEntry {
      id: string | number;
      anime_id: number;
      anime_title: string;
      anime_image: string | null;
      episode_number: number;
      episode_title?: string;
      progress_seconds: number;
      duration_seconds: number;
      updated_at: number;
      cloudIds: string[];
    }

    const map = new Map<number, MergedEntry>();

    // 1. Process local progress entries
    for (const item of localHistory) {
      if (!item || !item.animeId || !item.durationSeconds) continue;
      const existing = map.get(item.animeId);
      if (!existing || item.updatedAt > existing.updated_at || item.episodeNumber > existing.episode_number) {
        map.set(item.animeId, {
          id: `local-${item.animeId}-${item.episodeNumber}`,
          anime_id: item.animeId,
          anime_title: item.animeTitle || `Anime #${item.animeId}`,
          anime_image: item.animeImage || null,
          episode_number: item.episodeNumber,
          episode_title: `Episode ${item.episodeNumber}`,
          progress_seconds: item.progressSeconds,
          duration_seconds: item.durationSeconds,
          updated_at: item.updatedAt || 0,
          cloudIds: existing?.cloudIds || [],
        });
      }
    }

    // 2. Process cloud database history entries (for authenticated users)
    for (const h of history) {
      if (!h || !h.anime_id || !h.duration_seconds) continue;
      const hTime = h.watched_at ? new Date(h.watched_at).getTime() : 0;
      const existing = map.get(h.anime_id);
      const nextCloudIds = existing ? [...existing.cloudIds, String(h.id)] : [String(h.id)];

      // Cloud entry wins if there's no existing local entry, or cloud has newer timestamp, or cloud is further in episodes
      if (!existing || hTime > existing.updated_at || h.episode_number > existing.episode_number) {
        map.set(h.anime_id, {
          id: h.id,
          anime_id: h.anime_id,
          anime_title: h.anime_title,
          anime_image: h.anime_image || existing?.anime_image || null,
          episode_number: h.episode_number,
          episode_title: h.episode_title || `Episode ${h.episode_number}`,
          progress_seconds: h.progress_seconds,
          duration_seconds: h.duration_seconds,
          updated_at: hTime,
          cloudIds: nextCloudIds,
        });
      } else {
        existing.cloudIds = nextCloudIds;
      }
    }

    // Sort by latest watched timestamp (most recently watched first) and exclude dismissed cards
    const sorted = Array.from(map.values())
      .filter((item) => !dismissedAnimeIds.has(item.anime_id))
      .sort((a, b) => b.updated_at - a.updated_at);

    return sorted.slice(0, 12).map((item) => {
      // If the latest episode was finished (>95% or within 30s of end), prompt to continue with next episode
      const finished = isEpisodeFinished(item.progress_seconds, item.duration_seconds);
      if (finished) {
        return {
          id: `${item.id}-next`,
          anime_id: item.anime_id,
          anime_title: item.anime_title,
          anime_image: item.anime_image,
          episode_number: item.episode_number + 1,
          episode_title: `Episode ${item.episode_number + 1}`,
          progress_seconds: 0,
          duration_seconds: item.duration_seconds,
          cloudIds: item.cloudIds,
        };
      }
      return {
        id: item.id,
        anime_id: item.anime_id,
        anime_title: item.anime_title,
        anime_image: item.anime_image,
        episode_number: item.episode_number,
        episode_title: item.episode_title,
        progress_seconds: item.progress_seconds,
        duration_seconds: item.duration_seconds,
        cloudIds: item.cloudIds,
      };
    });
  }, [history, localHistory, dismissedAnimeIds]);

  const scheduleContinueScrollCheck = () => {
    if (continueRafRef.current) return;
    continueRafRef.current = window.requestAnimationFrame(() => {
      continueRafRef.current = 0;
      const el = continueScrollRef.current;
      if (!el) return;
      const sl = el.scrollLeft;
      const maxScroll = el.scrollWidth - el.clientWidth;
      setShowContinueLeft(sl > 10);
      setShowContinueRight(sl < maxScroll - 5);
    });
  };

  useEffect(() => {
    const el = continueScrollRef.current;
    if (!el) return;
    scheduleContinueScrollCheck();
    el.addEventListener("scroll", scheduleContinueScrollCheck, { passive: true });
    window.addEventListener("resize", scheduleContinueScrollCheck, { passive: true });
    return () => {
      el.removeEventListener("scroll", scheduleContinueScrollCheck);
      window.removeEventListener("resize", scheduleContinueScrollCheck);
      if (continueRafRef.current) {
        window.cancelAnimationFrame(continueRafRef.current);
        continueRafRef.current = 0;
      }
    };
  }, [continueWatchingItems.length]);

  const scrollContinue = (direction: "left" | "right") => {
    const el = continueScrollRef.current;
    if (!el) return;
    const amount = el.clientWidth * 0.75;
    el.scrollBy({
      left: direction === "left" ? -amount : amount,
      behavior: "smooth",
    });
  };

  const handleDismissContinueItem = async (
    e: React.MouseEvent,
    item: ContinueItem
  ) => {
    e.preventDefault();
    e.stopPropagation();

    setDismissedAnimeIds((prev) => new Set(prev).add(item.anime_id));
    removeLocalAnimeHistory(item.anime_id);
    setLocalHistory(getRecentLocalHistory());

    if (item.cloudIds.length > 0) {
      await Promise.allSettled(item.cloudIds.map((cid) => deleteEntry(cid)));
    }
    toast.info(`Removed "${item.anime_title}" from Continue Watching`);
  };

  return (
    <div className="flex flex-col w-full pb-16 page-enter">
      {/* Featured Anime Slideshow */}
      <HeroBanner trendingList={trending} loading={trendingLoading} />

      {/* Continue Watching Section (Horizontal Swipeable Carousel) */}
      {continueWatchingItems.length > 0 && (
        <div
          className={`mx-auto w-full mt-6 ${
            tvMode
              ? "max-w-[1640px] px-5 sm:px-8 lg:px-10"
              : "max-w-[1640px] px-4 sm:px-6 lg:px-8"
          }`}
        >
          <div className="relative group/cw mt-4 mb-2 animate-fade-in">
            <div className="flex items-end justify-between gap-3 mb-4">
              <div className="min-w-0 space-y-0.5">
                <h2 className="text-lg sm:text-2xl font-bold tracking-tight text-foreground flex items-center gap-2.5 min-w-0">
                  <span className="w-1 h-5 rounded-full bg-primary shrink-0" aria-hidden="true" />
                  <span className="truncate">Continue Watching</span>
                </h2>
                <p className="text-[11px] sm:text-xs font-medium text-neutral-400 tracking-wider pl-3.5 truncate">
                  視聴を続ける
                </p>
              </div>
              <Link
                to="/history"
                className="text-xs sm:text-sm text-primary hover:text-primary/80 flex items-center gap-1 font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <span className="sm:hidden">History</span>
                <span className="hidden sm:inline">View All History</span>
                <ChevronRight className="w-4 h-4" />
              </Link>
            </div>

            <div className="relative">
              {showContinueLeft && (
                <button
                  type="button"
                  onClick={() => scrollContinue("left")}
                  aria-label="Scroll Continue Watching left"
                  className="hidden md:flex absolute left-0 top-1/2 -translate-y-1/2 -translate-x-3 z-20 w-10 h-10 rounded-full bg-black/80 hover:bg-primary border border-white/15 text-white items-center justify-center shadow-lg opacity-0 group-hover/cw:opacity-100 transition-all cursor-pointer"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              )}

              {showContinueRight && (
                <button
                  type="button"
                  onClick={() => scrollContinue("right")}
                  aria-label="Scroll Continue Watching right"
                  className="hidden md:flex absolute right-0 top-1/2 -translate-y-1/2 translate-x-3 z-20 w-10 h-10 rounded-full bg-black/80 hover:bg-primary border border-white/15 text-white items-center justify-center shadow-lg opacity-0 group-hover/cw:opacity-100 transition-all cursor-pointer"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              )}

              <div
                ref={continueScrollRef}
                className="flex gap-3 sm:gap-4 overflow-x-auto hide-scrollbar snap-x snap-mandatory pb-1 -mx-4 px-4 sm:mx-0 sm:px-0"
              >
                {continueWatchingItems.map((item) => {
                  const displayTitle = formatTitle({
                    mal_id: item.anime_id,
                    title: item.anime_title,
                  });

                  return (
                    <ContinueWatchingCard
                      key={item.id}
                      item={item}
                      displayTitle={displayTitle}
                      tvMode={tvMode}
                      onDismiss={handleDismissContinueItem}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Full-Bleed ANIVERSE PICKS Scenic Showcase Band extending smoothly behind Top Picks for You */}
      <FeaturedCollectionBand
        kicker="FEATURED COLLECTION"
        title="ANIVERSE PICKS"
        description="Handpicked favorites, standout sleepers, and fan classics — all in one place."
        ctaLabel="Explore all"
        ctaHref="/search?category=top-rated"
        items={curatedPicks}
        loading={curatedPicksLoading}
        scenicBackdropUrl="/images/aniverse-picks-bg.webp"
      >
        {personalizedPicks.length >= 3 && (
          <div
            className={`mx-auto w-full ${
              tvMode
                ? "max-w-[1640px] px-5 sm:px-8 lg:px-10"
                : "max-w-[1640px] px-4 sm:px-6 lg:px-8"
            }`}
          >
            <AnimeCarousel
              title="Top Picks for You"
              subtitle="あなたへのおすすめ"
              animeList={personalizedPicks}
              loading={false}
              viewMoreLink="/search?category=top-rated"
            />
          </div>
        )}
      </FeaturedCollectionBand>

      <div
        className={`mx-auto w-full space-y-4 ${
          tvMode
            ? "max-w-[1640px] px-5 sm:px-8 lg:px-10"
            : "max-w-[1640px] px-4 sm:px-6 lg:px-8"
        }`}
      >
        {/* Personalized "Because you watched ..." Row */}
        {becauseYouWatched && becauseYouWatched.items.length > 0 && (
          <AnimeCarousel
            title={
              becauseYouWatched.seed.source === "history"
                ? `Because you watched ${formatTitle({
                    mal_id: becauseYouWatched.seed.mal_id,
                    title: becauseYouWatched.seed.title,
                  })}`
                : `More like ${formatTitle({
                    mal_id: becauseYouWatched.seed.mal_id,
                    title: becauseYouWatched.seed.title,
                  })}`
            }
            subtitle="視聴履歴からのおすすめ"
            animeList={becauseYouWatched.items}
            loading={false}
            viewMoreLink={animeDetailPath(becauseYouWatched.seed.mal_id, becauseYouWatched.seed.title)}
          />
        )}

        {/* Anime Rows */}
        <AnimeCarousel
          title="Trending Now"
          subtitle="今人気のアニメ"
          animeList={trending}
          loading={trendingLoading}
          viewMoreLink="/search?category=trending"
        />
        <div ref={belowFoldSentinelRef} aria-hidden="true" />
        <AnimeCarousel
          title="Netflix Anime Series"
          subtitle="Netflix アニメシリーズ"
          animeList={netflixSeries}
          loading={netflixLoading}
          viewMoreLink="/search?category=netflix"
        />
        <AnimeCarousel
          title="Top Airing"
          subtitle="放送中の人気作品"
          animeList={topAiring}
          loading={topAiringLoading}
          viewMoreLink="/search?category=top-airing"
        />
        <AnimeCarousel
          title="Most Popular"
          subtitle="歴代人気ランキング"
          animeList={popular}
          loading={popularLoading}
          viewMoreLink="/search?category=popular"
        />

        {/* Estimated Broadcast Schedule */}
        <EstimatedSchedule />
      </div>
    </div>
  );
}

export default HomePage;

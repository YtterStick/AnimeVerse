import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Play, Star, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { WatchlistButton } from "@/components/anime/WatchlistButton";
import type { Anime } from "@/types";
import { useWatchlist } from "@/hooks/useWatchHistory";
import { truncateText, formatScore } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { useTitleLanguage } from "@/contexts/TitleLanguageContext";
import { useToast } from "@/contexts/ToastContext";
import { animeWatchPath } from "@/lib/animeRoutes";

interface HeroBannerProps {
  trendingList: Anime[] | null;
  loading: boolean;
}

export function HeroBanner({ trendingList, loading }: HeroBannerProps) {
  const navigate = useNavigate();
  const { addToWatchlist, removeFromWatchlist, isInWatchlist } = useWatchlist();
  const { formatTitle, language } = useTitleLanguage();
  const toast = useToast();
  const [activeIndex, setActiveIndex] = useState(0);

  const bannerList = trendingList?.slice(0, 5) || [];
  const firstHeroImage =
    bannerList[0]?.images?.webp?.large_image_url ||
    bannerList[0]?.images?.jpg?.large_image_url ||
    null;

  // Inject high-priority image preload link as soon as the first hero image URL is known
  useEffect(() => {
    if (!firstHeroImage || typeof document === "undefined") return;
    const existing = document.querySelector<HTMLLinkElement>(
      `link[rel="preload"][as="image"][href="${firstHeroImage}"]`
    );
    if (existing) return;
    const link = document.createElement("link");
    link.rel = "preload";
    link.as = "image";
    link.href = firstHeroImage;
    link.setAttribute("fetchpriority", "high");
    document.head.appendChild(link);
    return () => {
      link.remove();
    };
  }, [firstHeroImage]);

  useEffect(() => {
    if (bannerList.length <= 1) return;

    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      setActiveIndex((prev) => (prev + 1) % bannerList.length);
    }, 8000); // Rotate every 8 seconds (paused in background tabs)

    return () => clearInterval(interval);
  }, [bannerList.length]);

  if (loading || bannerList.length === 0) {
    return (
      <div className="relative w-full aspect-[16/9] md:aspect-[21/9] max-h-[75vh] min-h-[480px] bg-black overflow-hidden border-b border-border/20 flex items-end">
        {/* Shimmer overlay */}
        <div className="absolute inset-0 bg-card/10 skeleton-shimmer" />

        {/* Content Container Skeleton */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full pb-10 md:pb-16 z-20 space-y-4 animate-pulse">
          {/* Badge Rows */}
          <div className="flex gap-2">
            <Skeleton className="h-6 w-16 bg-muted/40 rounded-full" />
            <Skeleton className="h-6 w-20 bg-muted/40 rounded-full" />
          </div>

          {/* Anime Title */}
          <Skeleton className="h-10 sm:h-14 w-3/4 md:w-1/2 bg-muted/50 rounded-lg" />

          {/* Synopsis Excerpt */}
          <div className="space-y-2 max-w-xl">
            <Skeleton className="h-4 w-full bg-muted/30" />
            <Skeleton className="h-4 w-5/6 bg-muted/30" />
            <Skeleton className="h-4 w-2/3 bg-muted/30" />
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-3 pt-2">
            <Skeleton className="h-11 w-32 bg-muted/40 rounded-full" />
            <Skeleton className="h-11 w-32 bg-muted/40 rounded-full" />
          </div>
        </div>
      </div>
    );
  }

  const currentAnime = bannerList[activeIndex];
  const title = formatTitle(currentAnime);
  const secondaryTitle =
    language === "en"
      ? currentAnime.title_japanese && currentAnime.title_japanese !== title
        ? currentAnime.title_japanese
        : null
      : currentAnime.title_english && currentAnime.title_english !== title
        ? currentAnime.title_english
        : null;
  const bannerImage = currentAnime.images?.webp?.large_image_url || currentAnime.images?.jpg?.large_image_url;
  const posterImage =
    currentAnime.images?.webp?.image_url ||
    currentAnime.images?.jpg?.image_url ||
    bannerImage;
  const synopsis = currentAnime.synopsis || "No synopsis available.";
  const rating = currentAnime.rating;
  const score = currentAnime.score;

  const isSaved = isInWatchlist(currentAnime.mal_id);

  const handlePlayClick = () => {
    navigate(animeWatchPath(currentAnime.mal_id, 1, currentAnime.title_english || currentAnime.title));
  };

  const handleWatchlistClick = async () => {
    try {
      if (isSaved) {
        await removeFromWatchlist(currentAnime.mal_id);
      } else {
        await addToWatchlist({
          anime_id: currentAnime.mal_id,
          anime_title: formatTitle(currentAnime),
          anime_image: currentAnime.images?.webp?.image_url || currentAnime.images?.jpg?.image_url,
          anime_type: currentAnime.type,
        });
      }
    } catch {
      toast.error("Couldn't update your watchlist. Please try again.");
    }
  };

  const handlePrev = () => {
    setActiveIndex((prev) => (prev - 1 + bannerList.length) % bannerList.length);
  };

  const handleNext = () => {
    setActiveIndex((prev) => (prev + 1) % bannerList.length);
  };

  return (
    <div className="relative w-full min-h-[390px] sm:min-h-[450px] md:min-h-[540px] lg:min-h-[580px] bg-[#0a0a0d] overflow-hidden border-b border-white/[0.06] group">
      {/* Atmospheric darkened key visual backdrop (LCP image — eager high-priority, zero initial opacity delay) */}
      <div className="absolute inset-0">
        <img
          src={bannerImage}
          alt={title}
          width={1280}
          height={600}
          loading="eager"
          fetchPriority="high"
          decoding="sync"
          className={`w-full h-full object-cover object-top md:object-center opacity-45 md:opacity-35 scale-105 ${
            activeIndex > 0 ? "animate-fade-in" : ""
          }`}
          key={activeIndex}
        />
        {/* Crisp directional ink vignettes */}
        <div className="absolute inset-0 bg-gradient-to-t from-background via-background/70 to-black/45" />
        <div className="hidden md:block absolute inset-0 bg-gradient-to-r from-background via-background/75 to-transparent" />
      </div>

      {/* Slide Navigation Controls (hidden on mobile so they never overlap text) */}
      <button
        onClick={handlePrev}
        aria-label="Previous featured anime"
        className="hidden md:flex absolute left-4 top-1/2 -translate-y-1/2 z-25 p-2 rounded-lg bg-black/65 border border-white/15 text-foreground hover:bg-primary hover:text-white cursor-pointer hover:border-primary opacity-0 group-hover:opacity-100 transition-opacity duration-200"
      >
        <ChevronLeft className="w-5 h-5" />
      </button>
      <button
        onClick={handleNext}
        aria-label="Next featured anime"
        className="hidden md:flex absolute right-4 top-1/2 -translate-y-1/2 z-25 p-2 rounded-lg bg-black/65 border border-white/15 text-foreground hover:bg-primary hover:text-white cursor-pointer hover:border-primary opacity-0 group-hover:opacity-100 transition-opacity duration-200"
      >
        <ChevronRight className="w-5 h-5" />
      </button>

      {/* Split Editorial Content Container */}
      <div className="relative z-20 max-w-[1640px] mx-auto px-4 sm:px-6 lg:px-8 w-full pt-20 pb-12 sm:pt-24 sm:pb-14 md:pt-28 md:pb-16 flex items-end md:items-center justify-between gap-8 lg:gap-12 min-h-[390px] sm:min-h-[450px] md:min-h-[540px] lg:min-h-[580px]">
        <div className="flex-1 min-w-0 space-y-4">
          {/* Clean Inline Metadata Line */}
          <div
            className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm font-medium text-white/75 tabular-nums"
            key={`meta-${activeIndex}`}
          >
            {score && (
              <span className="inline-flex items-center gap-1 font-semibold text-amber-400">
                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                {formatScore(score)}
              </span>
            )}
            {currentAnime.type && (
              <>
                {score && <span className="text-white/30">•</span>}
                <span className="uppercase tracking-wider text-white/90 font-semibold text-xs">
                  {currentAnime.type.replace(/_/g, " ")}
                </span>
              </>
            )}
            {currentAnime.episodes && currentAnime.episodes > 0 && (
              <>
                <span className="text-white/30">•</span>
                <span>{currentAnime.episodes} Episodes</span>
              </>
            )}
            {rating && (
              <>
                <span className="text-white/30">•</span>
                <span className="text-white/60">{rating.split(" - ")[0]}</span>
              </>
            )}
          </div>

          {/* Anime Title */}
          <div className="space-y-1.5" key={`title-${activeIndex}`}>
            <h1 className="text-3xl sm:text-4xl md:text-5xl lg:text-6xl font-extrabold tracking-tight text-white max-w-2xl line-clamp-2 leading-[1.08]">
              {title}
            </h1>
            {secondaryTitle && (
              <p className="text-xs sm:text-sm font-medium text-white/60 truncate max-w-xl">
                {secondaryTitle}
              </p>
            )}
          </div>

          {/* Synopsis Excerpt */}
          <p
            className="text-neutral-300/90 text-sm sm:text-base max-w-2xl leading-relaxed line-clamp-3 text-balance"
            key={`synopsis-${activeIndex}`}
          >
            {truncateText(synopsis, 240)}
          </p>

          {/* Action Buttons */}
          <div className="flex items-center gap-3 pt-1.5">
            <Button
              onClick={handlePlayClick}
              className="bg-white hover:bg-neutral-200 text-black rounded-lg h-11 px-6 font-bold flex items-center gap-2 shadow-lg transition-colors duration-150 cursor-pointer"
            >
              <Play className="w-4 h-4 fill-black text-black" />
              Watch Now
            </Button>
            <WatchlistButton
              isSaved={isSaved}
              onClick={handleWatchlistClick}
              className="px-5"
            />
          </div>
        </div>

        {/* Crisp Framed Key Visual Poster (sized to ~224px display width for fast delivery) */}
        <div
          key={`poster-${activeIndex}`}
          onClick={handlePlayClick}
          className={`hidden md:block shrink-0 w-44 lg:w-52 xl:w-56 aspect-[2/3] rounded-lg overflow-hidden border border-white/15 shadow-2xl bg-card cursor-pointer group/poster transition-transform duration-200 hover:scale-[1.02] ${
            activeIndex > 0 ? "animate-fade-in" : ""
          }`}
        >
          <img
            src={posterImage}
            alt={title}
            width={224}
            height={336}
            fetchPriority="high"
            className="w-full h-full object-cover"
          />
        </div>
      </div>

      {/* Carousel dot indicators (accessible 24x24+ touch target wrapper around sleek visual pill) */}
      <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 flex items-center gap-0.5 z-20">
        {bannerList.map((_, i) => (
          <button
            key={i}
            type="button"
            onClick={() => setActiveIndex(i)}
            aria-label={`Go to featured slide ${i + 1}`}
            className="min-w-[24px] min-h-[24px] flex items-center justify-center cursor-pointer group/dot"
          >
            <span
              className={`block h-1.5 rounded-full transition-all ${
                i === activeIndex ? "bg-primary w-6" : "w-2 bg-white/35 group-hover/dot:bg-white/60"
              }`}
            />
          </button>
        ))}
      </div>
    </div>
  );
}

export default HeroBanner;

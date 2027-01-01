import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Anime } from "@/types";
import { useTitleLanguage } from "@/contexts/TitleLanguageContext";
import { animeDetailPath } from "@/lib/animeRoutes";

export interface FeaturedCollectionBandProps {
  kicker: string;
  title: string;
  description?: string;
  ctaLabel: string;
  ctaHref: string;
  items: Anime[] | null;
  loading?: boolean;
  watermarkText?: string;
  scenicBackdropUrl?: string;
  /** Optional follow-up row (e.g. "Top Picks for You") rendered inside the same seamless scenic vignette */
  children?: React.ReactNode;
}

function getWideArtwork(anime: Anime): { url: string | null; isWide: boolean } {
  if (anime.banner_image) {
    return { url: anime.banner_image, isWide: true };
  }
  const fallback =
    anime.images?.webp?.large_image_url ||
    anime.images?.jpg?.large_image_url ||
    anime.images?.webp?.image_url ||
    anime.images?.jpg?.image_url ||
    null;
  return { url: fallback, isWide: false };
}

interface FeaturedBandCardProps {
  anime: Anime;
  title: string;
}

function FeaturedBandCard({ anime, title }: FeaturedBandCardProps) {
  const { url, isWide } = getWideArtwork(anime);
  const [loaded, setLoaded] = useState(false);
  const [errored, setErrored] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    setErrored(false);
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setLoaded(true);
    } else {
      setLoaded(false);
    }
  }, [url]);

  const fallbackPoster =
    anime.images?.webp?.large_image_url ||
    anime.images?.jpg?.large_image_url ||
    anime.images?.webp?.image_url ||
    null;
  const activeSrc = !errored && url ? url : fallbackPoster;
  const useWideCrop = !errored && isWide;

  return (
    <Link
      to={animeDetailPath(anime.mal_id, anime.title_english || anime.title)}
      state={{ anime }}
      className="group/card relative flex flex-col shrink-0 snap-start w-[66vw] max-w-[268px] sm:w-[276px] lg:w-[296px] xl:w-[318px] focus:outline-none"
    >
      {/* Clean 16:9 rounded artwork with subtle elevation over scenic backdrop */}
      <div className="relative aspect-video w-full rounded-xl overflow-hidden bg-black/50 ring-1 ring-white/15 group-hover/card:ring-white/35 shadow-lg shadow-black/50 transition-all duration-300">
        {!loaded && (
          <div className="absolute inset-0 bg-white/[0.06] skeleton-shimmer" aria-hidden="true" />
        )}
        {activeSrc && (
          <img
            ref={imgRef}
            src={activeSrc}
            alt={title}
            loading="lazy"
            decoding="async"
            onLoad={() => setLoaded(true)}
            onError={() => {
              if (!errored && fallbackPoster && fallbackPoster !== url) {
                setErrored(true);
              } else {
                setLoaded(true);
              }
            }}
            className={`w-full h-full object-cover transition-all duration-300 group-hover/card:scale-[1.04] ${
              useWideCrop ? "object-center" : "object-[center_22%]"
            } ${loaded ? "opacity-100" : "opacity-0"}`}
          />
        )}
        {/* Minimal bottom vignette so artwork edge sits cleanly */}
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/55 to-transparent"
          aria-hidden="true"
        />
      </div>

      {/* Crisp anime title beneath thumbnail */}
      <h3 className="mt-2 text-[13px] sm:text-sm font-semibold leading-snug text-white/95 line-clamp-2 drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)] group-hover/card:text-white transition-colors duration-200">
        {title}
      </h3>
    </Link>
  );
}

export function FeaturedCollectionBand({
  kicker,
  title,
  description,
  ctaLabel,
  ctaHref,
  items,
  loading = false,
  scenicBackdropUrl = "/images/aniverse-picks-bg.jpg",
  children,
}: FeaturedCollectionBandProps) {
  const { formatTitle } = useTitleLanguage();
  const scrollRef = useRef<HTMLDivElement>(null);

  const [showLeftArrow, setShowLeftArrow] = useState(false);
  const [showRightArrow, setShowRightArrow] = useState(false);

  const displayItems = useMemo(() => {
    if (!items || items.length === 0) return [];
    const seen = new Set<number>();
    const unique: Anime[] = [];
    for (const item of items) {
      if (!item?.mal_id || seen.has(item.mal_id)) continue;
      seen.add(item.mal_id);
      unique.push(item);
      if (unique.length >= 12) break;
    }
    return unique;
  }, [items]);

  const updateScrollArrows = () => {
    const el = scrollRef.current;
    if (!el) return;
    setShowLeftArrow(el.scrollLeft > 12);
    setShowRightArrow(el.scrollLeft < el.scrollWidth - el.clientWidth - 8);
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    updateScrollArrows();
    el.addEventListener("scroll", updateScrollArrows, { passive: true });
    window.addEventListener("resize", updateScrollArrows);
    return () => {
      el.removeEventListener("scroll", updateScrollArrows);
      window.removeEventListener("resize", updateScrollArrows);
    };
  }, [displayItems.length, loading]);

  const handleScroll = (direction: "left" | "right") => {
    const el = scrollRef.current;
    if (!el) return;
    const amount = Math.max(280, el.clientWidth * 0.72);
    el.scrollBy({
      left: direction === "left" ? -amount : amount,
      behavior: "smooth",
    });
  };

  if (!loading && displayItems.length === 0 && !children) {
    return null;
  }

  return (
    <section
      aria-label={title}
      className="group/band relative w-full overflow-x-clip bg-background mt-4 sm:mt-6"
    >
      {/* Unified Scenic Anime Background stretching across ANIVERSE PICKS + Top Picks for You */}
      <div
        className="pointer-events-none absolute inset-0 overflow-hidden"
        style={{ contain: "strict" }}
        aria-hidden="true"
      >
        {/* Colorful Anime Twilight Scenery */}
        <img
          src={scenicBackdropUrl}
          alt=""
          loading="lazy"
          decoding="async"
          className="absolute inset-0 w-full h-full object-cover object-[62%_32%] sm:object-[center_36%] opacity-75 sm:opacity-70 saturate-[1.15]"
        />

        {/* Balanced atmospheric tint so text & cards pop while keeping vibrant anime colors */}
        <div
          className="absolute inset-0"
          style={{
            background:
              "linear-gradient(180deg, rgba(10,10,14,0.48) 0%, rgba(10,10,14,0.34) 32%, rgba(10,10,14,0.62) 62%, rgba(10,10,14,0.92) 84%, hsl(240 12% 4.2%) 100%)",
          }}
        />

        {/* Desktop Left-Side Editorial Readability Scrim */}
        <div
          className="hidden lg:block absolute inset-0"
          style={{
            background:
              "linear-gradient(90deg, rgba(10,10,14,0.82) 0%, rgba(10,10,14,0.52) 28%, rgba(10,10,14,0.12) 56%, transparent 100%)",
          }}
        />

        {/* Top Seamless Vignette into Background (no hard top seam) */}
        <div
          className="absolute inset-x-0 top-0 h-24 sm:h-32"
          style={{
            background:
              "linear-gradient(to bottom, hsl(240 12% 4.2%) 0%, hsl(240 12% 4.2% / 0.78) 34%, hsl(240 12% 4.2% / 0.28) 70%, transparent 100%)",
          }}
        />

        {/* Deep Bottom Seamless Vignette so the end of the image is completely invisible */}
        <div
          className="absolute inset-x-0 bottom-0 h-44 sm:h-56"
          style={{
            background:
              "linear-gradient(to top, hsl(240 12% 4.2%) 0%, hsl(240 12% 4.2% / 0.96) 24%, hsl(240 12% 4.2% / 0.72) 54%, hsl(240 12% 4.2% / 0.25) 80%, transparent 100%)",
          }}
        />
      </div>

      {/* Foreground Content */}
      <div className="relative z-10 w-full pt-8 sm:pt-12 lg:pt-16 pb-4 sm:pb-8">
        <div className="flex flex-col lg:flex-row lg:items-center">
          {/* Editorial Header: Compact Header Row on Mobile (< lg), 28% Left Column on Desktop (lg+) */}
          <div className="w-full lg:w-[28%] lg:min-w-[300px] lg:max-w-[460px] shrink-0 px-4 sm:px-6 lg:pl-[max(2rem,calc((100vw-1640px)/2+2rem))] lg:pr-8">
            <div className="flex items-end justify-between gap-3 lg:block">
              <div className="min-w-0">
                <p className="text-[10px] sm:text-xs font-semibold uppercase tracking-[0.2em] text-rose-300/95 drop-shadow-[0_1px_6px_rgba(0,0,0,0.85)] truncate">
                  {kicker}
                </p>
                <h2 className="mt-1 sm:mt-1.5 text-xl sm:text-3xl lg:text-[2.15rem] xl:text-4xl font-black tracking-tight text-white leading-[1.05] drop-shadow-[0_2px_10px_rgba(0,0,0,0.8)]">
                  {title}
                </h2>
              </div>

              {/* Compact Mobile CTA Pill aligned cleanly on the header row */}
              <Link
                to={ctaHref}
                className="lg:hidden inline-flex items-center justify-center rounded-full bg-white/95 px-4 py-1.5 text-xs font-semibold text-[#0a0a0d] hover:bg-white active:scale-[0.97] transition-all shrink-0 shadow-md shadow-black/40"
              >
                {ctaLabel}
              </Link>
            </div>

            {description && (
              <p className="hidden lg:block mt-3.5 text-sm leading-relaxed text-white/80 max-w-[30ch] drop-shadow-[0_1px_6px_rgba(0,0,0,0.85)]">
                {description}
              </p>
            )}

            {/* Desktop CTA Pill */}
            <div className="hidden lg:block mt-6">
              <Link
                to={ctaHref}
                className="inline-flex items-center justify-center rounded-full bg-white px-6 py-2.5 text-sm font-semibold text-[#0a0a0a] hover:bg-neutral-200 active:scale-[0.98] transition-all duration-200 shadow-md shadow-black/40"
              >
                {ctaLabel}
              </Link>
            </div>
          </div>

          {/* Right Horizontal Scroll Strip (~72% on lg+, bleeding cleanly to right edge) */}
          <div className="relative w-full lg:flex-1 lg:min-w-0 mt-4 lg:mt-0">
            {/* Minimal Desktop Prev / Next Arrow Controls (fade in on hover) */}
            {!loading && showLeftArrow && (
              <button
                type="button"
                onClick={() => handleScroll("left")}
                aria-label={`Scroll ${title} left`}
                className="hidden lg:flex absolute left-2 top-[42%] -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/75 hover:bg-black/95 border border-white/20 text-white items-center justify-center opacity-0 group-hover/band:opacity-100 focus:opacity-100 transition-opacity duration-200 cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}

            {!loading && showRightArrow && (
              <button
                type="button"
                onClick={() => handleScroll("right")}
                aria-label={`Scroll ${title} right`}
                className="hidden lg:flex absolute right-4 top-[42%] -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/75 hover:bg-black/95 border border-white/20 text-white items-center justify-center opacity-0 group-hover/band:opacity-100 focus:opacity-100 transition-opacity duration-200 cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}

            {/* Scrollable Card Strip — uses hide-scrollbar so no ugly mobile scrollbar thumb shows */}
            <div
              ref={scrollRef}
              className="flex gap-3 sm:gap-4 lg:gap-5 overflow-x-auto hide-scrollbar snap-x snap-mandatory px-4 sm:px-6 lg:pl-2 lg:pr-10 pb-1"
            >
              {loading
                ? Array.from({ length: 6 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="flex flex-col shrink-0 snap-start w-[66vw] max-w-[268px] sm:w-[276px] lg:w-[296px] xl:w-[318px]"
                    >
                      <div className="aspect-video w-full rounded-xl bg-white/[0.08] skeleton-shimmer" />
                      <div className="mt-2 h-4 w-4/5 rounded bg-white/[0.08] skeleton-shimmer" />
                    </div>
                  ))
                : displayItems.map((anime) => (
                    <FeaturedBandCard
                      key={anime.mal_id}
                      anime={anime}
                      title={formatTitle(anime)}
                    />
                  ))}
            </div>
          </div>
        </div>

        {/* Seamless Extended Area (e.g. Top Picks for You fading smoothly into dark background) */}
        {children && <div className="mt-2 sm:mt-4">{children}</div>}
      </div>
    </section>
  );
}

export default FeaturedCollectionBand;

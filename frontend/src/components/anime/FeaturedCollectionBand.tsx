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
  onHoverActivate: () => void;
}

function FeaturedBandCard({ anime, title, onHoverActivate }: FeaturedBandCardProps) {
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
      onMouseEnter={onHoverActivate}
      onFocus={onHoverActivate}
      className="group/card relative flex flex-col shrink-0 snap-start w-[62vw] max-w-[260px] sm:w-[272px] lg:w-[296px] xl:w-[318px] focus:outline-none"
    >
      {/* Clean 16:9 rounded artwork — zero stacked badges or heavy borders */}
      <div className="relative aspect-video w-full rounded-lg overflow-hidden bg-white/[0.04]">
        {!loaded && (
          <div className="absolute inset-0 bg-white/[0.05] skeleton-shimmer" aria-hidden="true" />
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
            className={`w-full h-full object-cover transition-all duration-300 group-hover/card:scale-[1.03] ${
              useWideCrop ? "object-center" : "object-[center_22%]"
            } ${loaded ? "opacity-100" : "opacity-0"}`}
          />
        )}
        {/* Minimal bottom vignette so artwork edge sits cleanly on obsidian */}
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/45 to-transparent"
          aria-hidden="true"
        />
      </div>

      {/* Clean borderless anime title beneath thumbnail */}
      <h3 className="mt-2.5 text-[13px] sm:text-sm font-medium leading-snug text-white/90 line-clamp-2 group-hover/card:text-white transition-colors duration-200">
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
  watermarkText = "厳選",
}: FeaturedCollectionBandProps) {
  const { formatTitle } = useTitleLanguage();
  const sectionRef = useRef<HTMLElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const watermarkRef = useRef<HTMLDivElement>(null);
  const keyArtLayerRef = useRef<HTMLDivElement>(null);

  const [activeIndex, setActiveIndex] = useState(0);
  const [prevBackdropUrl, setPrevBackdropUrl] = useState<string | null>(null);
  const [showLeftArrow, setShowLeftArrow] = useState(false);
  const [showRightArrow, setShowRightArrow] = useState(false);
  const activeBackdropRef = useRef<string | null>(null);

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

  // Reset active backdrop index if the item list changes length
  useEffect(() => {
    if (activeIndex >= displayItems.length) {
      setActiveIndex(0);
    }
  }, [displayItems.length, activeIndex]);

  // Track horizontal scroll bounds for minimal desktop prev/next arrows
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

  const activeBackdropUrl = useMemo(() => {
    const item = displayItems[activeIndex];
    return item ? getWideArtwork(item).url : null;
  }, [displayItems, activeIndex]);

  // Keep at most 2 backdrop layers (previous fading out + current active) instead of stacking 9-12 blurred images in VRAM
  useEffect(() => {
    if (activeBackdropRef.current && activeBackdropRef.current !== activeBackdropUrl) {
      setPrevBackdropUrl(activeBackdropRef.current);
      const timer = window.setTimeout(() => setPrevBackdropUrl(null), 550);
      activeBackdropRef.current = activeBackdropUrl;
      return () => window.clearTimeout(timer);
    }
    activeBackdropRef.current = activeBackdropUrl;
  }, [activeBackdropUrl]);

  // Lightweight CSS transform-only scroll parallax on desktop pointers (disabled on mobile/touch & reduced-motion)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    const isCoarsePointer = window.matchMedia?.("(pointer: coarse)")?.matches;
    if (reducedMotion || isCoarsePointer || window.innerWidth < 1024) return;

    let rafId = 0;
    const updateParallax = () => {
      rafId = 0;
      const section = sectionRef.current;
      if (!section) return;
      const rect = section.getBoundingClientRect();
      const vh = window.innerHeight || 800;
      if (rect.bottom < -120 || rect.top > vh + 120) return;

      // Normalized progress [-1, 1] around viewport center
      const centerOffset = (rect.top + rect.height * 0.5 - vh * 0.5) / vh;
      const wmY = Math.max(-22, Math.min(22, centerOffset * 26));
      const bgY = Math.max(-14, Math.min(14, centerOffset * 16));

      if (watermarkRef.current) {
        watermarkRef.current.style.transform = `translate3d(0, ${wmY.toFixed(1)}px, 0)`;
      }
      if (keyArtLayerRef.current) {
        keyArtLayerRef.current.style.transform = `translate3d(0, ${bgY.toFixed(1)}px, 0)`;
      }
    };

    const onScroll = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(updateParallax);
      }
    };

    updateParallax();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  const handleScroll = (direction: "left" | "right") => {
    const el = scrollRef.current;
    if (!el) return;
    const amount = Math.max(280, el.clientWidth * 0.72);
    el.scrollBy({
      left: direction === "left" ? -amount : amount,
      behavior: "smooth",
    });
  };

  if (!loading && displayItems.length === 0) {
    return null;
  }

  return (
    <section
      ref={sectionRef}
      aria-label={title}
      className="group/band relative w-full overflow-x-clip bg-[#0a0a0a] my-6 sm:my-8 lg:my-10 py-10 sm:py-12 lg:py-16"
    >
      {/* Background Layers (strictly pointer-events-none behind content, paint-contained) */}
      <div
        className="pointer-events-none absolute inset-0 overflow-hidden"
        style={{ contain: "strict" }}
        aria-hidden="true"
      >
        {/* 1. Dynamic Key Art Backdrop — renders at most 2 layers (prev + active) for smooth crossfade with low GPU cost */}
        <div
          ref={keyArtLayerRef}
          className="absolute inset-0 motion-reduce:transform-none"
        >
          {prevBackdropUrl && (
            <img
              key={`prev-${prevBackdropUrl}`}
              src={prevBackdropUrl}
              alt=""
              decoding="async"
              className="absolute inset-0 w-full h-full object-cover object-center grayscale contrast-125 blur-sm scale-105 opacity-0 transition-opacity duration-500"
            />
          )}
          {activeBackdropUrl && (
            <img
              key={`active-${activeBackdropUrl}`}
              src={activeBackdropUrl}
              alt=""
              decoding="async"
              className="absolute inset-0 w-full h-full object-cover object-center grayscale contrast-125 blur-sm scale-105 opacity-25 transition-opacity duration-500"
            />
          )}
        </div>

        {/* 2. Subtle Matte Dark-Crimson Radial Wash behind Left Editorial Column */}
        <div
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(ellipse 52% 72% at 14% 50%, rgba(153, 27, 27, 0.22) 0%, rgba(127, 29, 29, 0.08) 44%, transparent 74%)",
          }}
        />

        {/* 3. Pure CSS Swiss Hairline Grid (56px spacing, ~3% white opacity) */}
        <div
          className="absolute inset-0"
          style={{
            backgroundImage:
              "linear-gradient(to right, rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.03) 1px, transparent 1px)",
            backgroundSize: "56px 56px",
          }}
        />

        {/* 4. Strong Left-to-Right Directional Dark Scrim for Sharp Typography */}
        <div
          className="absolute inset-0"
          style={{
            background:
              "linear-gradient(90deg, #0a0a0a 0%, rgba(10,10,10,0.92) 26%, rgba(10,10,10,0.58) 54%, rgba(10,10,10,0.28) 100%)",
          }}
        />

        {/* 5. Oversized Low-Opacity Kanji Watermark clipped behind Left Editorial Column */}
        {watermarkText && (
          <div
            ref={watermarkRef}
            className="absolute -left-2 sm:left-2 lg:left-6 top-1/2 -mt-20 sm:-mt-24 lg:-mt-28 font-black leading-none tracking-tighter text-[128px] sm:text-[168px] lg:text-[210px] text-white/[0.04] select-none will-change-transform motion-reduce:transform-none whitespace-nowrap"
          >
            {watermarkText}
          </div>
        )}

        {/* 6. Top & Bottom #0a0a0a Fade Masks for Seamless Blending into Surrounding Rows */}
        <div className="absolute inset-x-0 top-0 h-16 sm:h-20 bg-gradient-to-b from-[#0a0a0a] via-[#0a0a0a]/65 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 h-16 sm:h-20 bg-gradient-to-t from-[#0a0a0a] via-[#0a0a0a]/65 to-transparent" />
      </div>

      {/* Foreground Content */}
      <div className="relative z-10 w-full">
        <div className="flex flex-col lg:flex-row lg:items-center">
          {/* Left Editorial Column (~28% on lg+, aligned to page container left margin) */}
          <div className="w-full lg:w-[28%] lg:min-w-[300px] lg:max-w-[460px] shrink-0 px-4 sm:px-6 lg:pl-[max(2rem,calc((100vw-1640px)/2+2rem))] lg:pr-8">
            <p className="text-[11px] sm:text-xs font-semibold uppercase tracking-[0.22em] text-red-400/90">
              {kicker}
            </p>
            <h2 className="mt-2 text-2xl sm:text-3xl lg:text-[2.15rem] xl:text-4xl font-black tracking-tight text-white leading-[1.05]">
              {title}
            </h2>
            {description && (
              <p className="hidden lg:block mt-3.5 text-sm leading-relaxed text-neutral-400 max-w-[30ch]">
                {description}
              </p>
            )}

            {/* Desktop CTA Pill */}
            <div className="hidden lg:block mt-6">
              <Link
                to={ctaHref}
                className="inline-flex items-center justify-center rounded-full bg-white px-6 py-2.5 text-sm font-semibold text-[#0a0a0a] hover:bg-neutral-200 active:scale-[0.98] transition-all duration-200"
              >
                {ctaLabel}
              </Link>
            </div>
          </div>

          {/* Right Horizontal Scroll Strip (~72% on lg+, bleeding cleanly to right viewport edge) */}
          <div className="relative w-full lg:flex-1 lg:min-w-0 mt-5 lg:mt-0">
            {/* Minimal Desktop Prev / Next Arrow Controls (fade in on hover) */}
            {!loading && showLeftArrow && (
              <button
                type="button"
                onClick={() => handleScroll("left")}
                aria-label={`Scroll ${title} left`}
                className="hidden lg:flex absolute left-2 top-[42%] -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-[#0a0a0a]/85 hover:bg-[#1a1a1f] border border-white/15 text-white items-center justify-center opacity-0 group-hover/band:opacity-100 focus:opacity-100 transition-opacity duration-200 cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}

            {!loading && showRightArrow && (
              <button
                type="button"
                onClick={() => handleScroll("right")}
                aria-label={`Scroll ${title} right`}
                className="hidden lg:flex absolute right-4 top-[42%] -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-[#0a0a0a]/85 hover:bg-[#1a1a1f] border border-white/15 text-white items-center justify-center opacity-0 group-hover/band:opacity-100 focus:opacity-100 transition-opacity duration-200 cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}

            {/* Scrollable Card Strip */}
            <div
              ref={scrollRef}
              className="flex gap-3.5 sm:gap-4 lg:gap-5 overflow-x-auto scrollbar-hide snap-x snap-mandatory px-4 sm:px-6 lg:pl-2 lg:pr-10 pb-1"
            >
              {loading
                ? Array.from({ length: 6 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="flex flex-col shrink-0 snap-start w-[62vw] max-w-[260px] sm:w-[272px] lg:w-[296px] xl:w-[318px]"
                    >
                      <div className="aspect-video w-full rounded-lg bg-white/[0.06] skeleton-shimmer" />
                      <div className="mt-2.5 h-4 w-4/5 rounded bg-white/[0.06] skeleton-shimmer" />
                    </div>
                  ))
                : displayItems.map((anime, idx) => (
                    <FeaturedBandCard
                      key={anime.mal_id}
                      anime={anime}
                      title={formatTitle(anime)}
                      onHoverActivate={() => setActiveIndex(idx)}
                    />
                  ))}
            </div>
          </div>

          {/* Mobile Centered CTA Pill (< lg) */}
          <div className="flex justify-center mt-6 px-4 lg:hidden">
            <Link
              to={ctaHref}
              className="inline-flex items-center justify-center rounded-full bg-white px-7 py-2.5 text-sm font-semibold text-[#0a0a0a] hover:bg-neutral-200 active:scale-[0.98] transition-all duration-200"
            >
              {ctaLabel}
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

export default FeaturedCollectionBand;

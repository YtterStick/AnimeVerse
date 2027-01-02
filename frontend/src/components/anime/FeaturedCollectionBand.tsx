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
  shouldLoadImage: boolean;
}

function FeaturedBandCard({ anime, title, shouldLoadImage }: FeaturedBandCardProps) {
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
      className="group/card relative block shrink-0 snap-start w-[62vw] max-w-[248px] sm:w-[240px] lg:w-[252px] xl:w-[272px] focus:outline-none"
    >
      {/* Netflix-style 16:9 rounded title card */}
      <div className="relative aspect-video w-full rounded-md overflow-hidden bg-black/60 shadow-lg shadow-black/50 ring-1 ring-white/10 group-hover/card:ring-white/35 transition-all duration-200">
        {!loaded && (
          <div className="absolute inset-0 bg-white/[0.08] skeleton-shimmer" aria-hidden="true" />
        )}
        {shouldLoadImage && activeSrc && (
          <img
            ref={imgRef}
            src={activeSrc}
            alt={title}
            width={272}
            height={153}
            loading="lazy"
            decoding="async"
            fetchPriority="low"
            onLoad={() => setLoaded(true)}
            onError={() => {
              if (!errored && fallbackPoster && fallbackPoster !== url) {
                setErrored(true);
              } else {
                setLoaded(true);
              }
            }}
            className={`w-full h-full object-cover transition-transform duration-300 group-hover/card:scale-[1.05] ${
              useWideCrop ? "object-center" : "object-[center_22%]"
            } ${loaded ? "opacity-100" : "opacity-0"}`}
          />
        )}

        {/* Crisp bottom scrim + overlaid title matching Netflix's clean 16:9 tile silhouette */}
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/90 via-black/45 to-transparent"
          aria-hidden="true"
        />
        <div className="absolute inset-x-0 bottom-0 px-2.5 pb-2 pt-4">
          <h3
            style={{ textShadow: "0 1px 4px rgba(0,0,0,0.95)" }}
            className="text-[12px] sm:text-[13px] font-bold leading-tight text-white line-clamp-2 tracking-tight"
          >
            {title}
          </h3>
        </div>
      </div>
    </Link>
  );
}

/**
 * Stylized 2-line geometric anime collection emblem modeled after Netflix's
 * centered "HOME OF ANIME / FEATURED COLLECTION" lockup.
 */
function CollectionEmblem({ title, kicker }: { title: string; kicker: string }) {
  const words = title.trim().split(/\s+/);
  const topLine = words.length > 1 ? words.slice(0, -1).join(" ") : title;
  const bottomLine = words.length > 1 ? words[words.length - 1] : null;
  const cleanKicker = kicker.split("·")[0].trim() || "FEATURED COLLECTION";

  return (
    <div className="flex flex-col items-center text-center select-none">
      <h2
        style={{ textShadow: "0 3px 14px rgba(0,0,0,0.75)" }}
        className="flex flex-col items-center uppercase font-black text-white leading-[0.94]"
      >
        <span className="text-[1.75rem] sm:text-[2.1rem] lg:text-[2.25rem] xl:text-[2.5rem] tracking-[0.14em] italic">
          {topLine}
        </span>
        {bottomLine && (
          <span className="text-[2.15rem] sm:text-[2.55rem] lg:text-[2.7rem] xl:text-[3rem] tracking-[0.22em] -mt-0.5">
            {bottomLine}
          </span>
        )}
      </h2>

      {/* Centered FEATURED COLLECTION badge framed by crisp thin hairlines */}
      <div className="mt-3 flex flex-col items-center gap-1.5">
        <span className="block w-32 sm:w-36 h-px bg-white/45" aria-hidden="true" />
        <span
          style={{ textShadow: "0 1px 6px rgba(0,0,0,0.9)" }}
          className="text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.24em] text-white/95"
        >
          {cleanKicker}
        </span>
        <span className="block w-32 sm:w-36 h-px bg-white/45" aria-hidden="true" />
      </div>
    </div>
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
  scenicBackdropUrl = "/images/aniverse-picks-bg.webp",
  children,
}: FeaturedCollectionBandProps) {
  const { formatTitle } = useTitleLanguage();
  const scrollRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number>(0);

  const [showLeftArrow, setShowLeftArrow] = useState(false);
  const [showRightArrow, setShowRightArrow] = useState(false);
  const [revealAllCards, setRevealAllCards] = useState(false);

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

  const scheduleScrollCheck = () => {
    if (rafRef.current) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = 0;
      const el = scrollRef.current;
      if (!el) return;
      const sl = el.scrollLeft;
      const maxScroll = el.scrollWidth - el.clientWidth;
      if (sl > 20) setRevealAllCards(true);
      setShowLeftArrow(sl > 12);
      setShowRightArrow(sl < maxScroll - 8);
    });
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    scheduleScrollCheck();
    el.addEventListener("scroll", scheduleScrollCheck, { passive: true });
    window.addEventListener("resize", scheduleScrollCheck, { passive: true });
    return () => {
      el.removeEventListener("scroll", scheduleScrollCheck);
      window.removeEventListener("resize", scheduleScrollCheck);
      if (rafRef.current) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
    };
  }, [displayItems.length, loading]);

  const handleScroll = (direction: "left" | "right") => {
    setRevealAllCards(true);
    const el = scrollRef.current;
    if (!el) return;
    const amount = Math.max(260, el.clientWidth * 0.72);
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
      {/* Unified Colorful Scenic Anime Backdrop spanning ANIVERSE PICKS + bleeding seamlessly into Top Picks for You */}
      <div
        className="pointer-events-none absolute inset-0 overflow-hidden"
        style={{ contain: "strict" }}
        aria-hidden="true"
      >
        {/* Vivid Colorful Anime Twilight Scenery (low fetch priority so Hero LCP finishes first) */}
        <img
          src={scenicBackdropUrl}
          alt=""
          width={1280}
          height={720}
          loading="lazy"
          decoding="async"
          fetchPriority="low"
          className="absolute inset-0 w-full h-full object-cover object-[65%_32%] sm:object-[center_35%] opacity-85"
        />

        {/* Deep Left-to-Right Editorial Tint (rich midnight-indigo left for white emblem contrast, vibrant colorful scenery across cards) */}
        <div
          className="absolute inset-0"
          style={{
            background:
              "linear-gradient(90deg, rgba(16,14,34,0.88) 0%, rgba(16,14,34,0.72) 24%, rgba(14,13,26,0.34) 52%, rgba(12,11,20,0.22) 100%)",
          }}
        />

        {/* Top Seamless Vignette melting smoothly out of Continue Watching */}
        <div
          className="absolute inset-x-0 top-0 h-20 sm:h-28"
          style={{
            background:
              "linear-gradient(to bottom, hsl(240 12% 4.2%) 0%, hsl(240 12% 4.2% / 0.65) 42%, transparent 100%)",
          }}
        />

        {/* Deep Bottom Seamless Vignette — image dissolves smoothly into dark background halfway behind Top Picks for You */}
        <div
          className="absolute inset-x-0 bottom-0 h-[52%] min-h-[220px]"
          style={{
            background:
              "linear-gradient(to top, hsl(240 12% 4.2%) 0%, hsl(240 12% 4.2%) 18%, hsl(240 12% 4.2% / 0.88) 42%, hsl(240 12% 4.2% / 0.45) 72%, transparent 100%)",
          }}
        />
      </div>

      {/* Foreground Content */}
      <div className="relative z-10 w-full pt-10 sm:pt-12 lg:pt-14 pb-2 sm:pb-4">
        <div className="flex flex-col lg:flex-row lg:items-center">
          {/* Left Centered Editorial Column (~27% on lg+, centered cleanly on mobile too) */}
          <div className="w-full lg:w-[28%] lg:min-w-[300px] lg:max-w-[440px] shrink-0 px-6 lg:pl-[max(2rem,calc((100vw-1640px)/2+2rem))] lg:pr-6 flex flex-col items-center text-center">
            <CollectionEmblem title={title} kicker={kicker} />

            {description && (
              <p
                style={{ textShadow: "0 1px 6px rgba(0,0,0,0.85)" }}
                className="mt-3.5 text-xs sm:text-[13px] lg:text-sm leading-relaxed text-white/90 max-w-[30ch]"
              >
                {description}
              </p>
            )}

            {/* Centered Crisp White Pill CTA (Desktop & Mobile — exact Netflix style) */}
            <div className="mt-4 sm:mt-5">
              <Link
                to={ctaHref}
                className="inline-flex items-center justify-center rounded-full bg-white px-6 py-2 sm:py-2.5 text-xs sm:text-sm font-bold text-[#0a0a0d] hover:bg-neutral-200 active:scale-[0.98] transition-all duration-200 shadow-lg shadow-black/40"
              >
                {ctaLabel}
              </Link>
            </div>
          </div>

          {/* Right Horizontal 16:9 Strip (~72% on lg+, bleeding right to the edge) */}
          <div className="relative w-full lg:flex-1 lg:min-w-0 mt-7 lg:mt-0">
            {/* Minimal Desktop Prev / Next Arrow Controls (fade in on hover) */}
            {!loading && showLeftArrow && (
              <button
                type="button"
                onClick={() => handleScroll("left")}
                aria-label={`Scroll ${title} left`}
                className="hidden lg:flex absolute left-2 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/75 hover:bg-black/95 border border-white/20 text-white items-center justify-center opacity-0 group-hover/band:opacity-100 focus:opacity-100 transition-opacity duration-200 cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}

            {!loading && showRightArrow && (
              <button
                type="button"
                onClick={() => handleScroll("right")}
                aria-label={`Scroll ${title} right`}
                className="hidden lg:flex absolute right-4 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/75 hover:bg-black/95 border border-white/20 text-white items-center justify-center opacity-0 group-hover/band:opacity-100 focus:opacity-100 transition-opacity duration-200 cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}

            {/* Tight Netflix-style horizontal 16:9 card strip */}
            <div
              ref={scrollRef}
              onMouseEnter={() => setRevealAllCards(true)}
              onTouchStart={() => setRevealAllCards(true)}
              className="flex gap-2.5 sm:gap-3 overflow-x-auto hide-scrollbar snap-x snap-mandatory px-4 sm:px-6 lg:pl-2 lg:pr-10 pb-1"
            >
              {loading
                ? Array.from({ length: 6 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="shrink-0 snap-start w-[62vw] max-w-[248px] sm:w-[240px] lg:w-[252px] xl:w-[272px]"
                    >
                      <div className="aspect-video w-full rounded-md bg-white/[0.1] skeleton-shimmer" />
                    </div>
                  ))
                : displayItems.map((anime, idx) => (
                    <FeaturedBandCard
                      key={anime.mal_id}
                      anime={anime}
                      title={formatTitle(anime)}
                      shouldLoadImage={revealAllCards || idx < 4}
                    />
                  ))}
            </div>
          </div>
        </div>

        {/* Seamless Follow-Up Row (e.g. Top Picks for You) sitting over the fading lower half of the scenic artwork */}
        {children && <div className="mt-4 sm:mt-6 lg:mt-8">{children}</div>}
      </div>
    </section>
  );
}

export default FeaturedCollectionBand;

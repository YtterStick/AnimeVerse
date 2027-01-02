import { useRef, useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Anime } from "@/types";
import { AnimeCard } from "./AnimeCard";
import { SkeletonCard } from "../shared/SkeletonCard";
import { useLayout } from "@/contexts/LayoutContext";

interface AnimeCarouselProps {
  title: string;
  subtitle?: string;
  animeList: Anime[] | null;
  loading: boolean;
  viewMoreLink?: string;
}

export function AnimeCarousel({ title, subtitle, animeList, loading, viewMoreLink }: AnimeCarouselProps) {
  const { tvMode } = useLayout();
  const scrollRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number>(0);
  const [showLeftArrow, setShowLeftArrow] = useState(false);
  const [showRightArrow, setShowRightArrow] = useState(true);
  const [revealAllCards, setRevealAllCards] = useState(false);

  const scheduleScrollCheck = () => {
    if (rafRef.current) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = 0;
      const el = scrollRef.current;
      if (!el) return;
      const sl = el.scrollLeft;
      const maxScroll = el.scrollWidth - el.clientWidth;
      if (sl > 20) setRevealAllCards(true);
      setShowLeftArrow(sl > 10);
      setShowRightArrow(sl < maxScroll - 5);
    });
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    el.addEventListener("scroll", scheduleScrollCheck, { passive: true });
    scheduleScrollCheck();

    window.addEventListener("resize", scheduleScrollCheck, { passive: true });

    return () => {
      el.removeEventListener("scroll", scheduleScrollCheck);
      window.removeEventListener("resize", scheduleScrollCheck);
      if (rafRef.current) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
    };
  }, [animeList, loading]);

  const handleScroll = (direction: "left" | "right") => {
    setRevealAllCards(true);
    const el = scrollRef.current;
    if (!el) return;

    const scrollAmount = el.clientWidth * 0.75;
    el.scrollBy({
      left: direction === "left" ? -scrollAmount : scrollAmount,
      behavior: "smooth",
    });
  };

  const handleCarouselKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!tvMode) return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const container = scrollRef.current;
    if (!container) return;

    const focusables = Array.from(
      container.querySelectorAll<HTMLElement>("a[href], button")
    );
    if (focusables.length === 0) return;

    const active = document.activeElement as HTMLElement | null;
    const currentIndex = active ? focusables.indexOf(active) : -1;
    let nextIndex = 0;

    if (currentIndex === -1) {
      nextIndex = e.key === "ArrowRight" ? 0 : focusables.length - 1;
    } else if (e.key === "ArrowRight") {
      nextIndex = Math.min(focusables.length - 1, currentIndex + 1);
    } else {
      nextIndex = Math.max(0, currentIndex - 1);
    }

    if (nextIndex !== currentIndex) {
      e.preventDefault();
      const target = focusables[nextIndex];
      target.focus();
      target.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
    }
  };

  if (!loading && (!animeList || animeList.length === 0)) {
    return null; // Don't render empty rows
  }

  const cardSizeClasses = tvMode
    ? "min-w-44 sm:min-w-52 md:min-w-56 w-44 sm:w-52 md:w-56"
    : "min-w-35 sm:min-w-45 md:min-w-50 w-35 sm:w-45 md:w-50";

  return (
    <div className="relative group/carousel my-8 cv-auto">
      {/* Title & View More */}
      <div className="flex items-end justify-between gap-3 mb-4">
        <div className="min-w-0 space-y-0.5">
          <h2 className="text-lg sm:text-2xl font-bold tracking-tight text-foreground flex items-center gap-2.5 min-w-0">
            <span className="w-1 h-5 rounded-full bg-primary shrink-0" aria-hidden="true" />
            <span className="truncate">{title}</span>
          </h2>
          {subtitle && (
            <p className="text-[11px] sm:text-xs font-medium text-neutral-400 tracking-wider pl-3.5 truncate">
              {subtitle}
            </p>
          )}
        </div>
        {viewMoreLink && (
          <Link
            to={viewMoreLink}
            className="text-xs sm:text-sm text-primary hover:text-primary/80 flex items-center gap-1 font-semibold transition-colors group cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>View More</span>
            <ChevronRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
          </Link>
        )}
      </div>

      {/* Outer wrapper */}
      <div className="relative">
        {/* Left Arrow Button */}
        {showLeftArrow && (
          <button
            type="button"
            onClick={() => handleScroll("left")}
            aria-label={`Scroll ${title} left`}
            className={`absolute left-6 top-1/2 -translate-y-1/2 z-10 rounded-full bg-black/75 border border-white/15 text-foreground flex items-center justify-center cursor-pointer hover:bg-primary hover:text-white hover:border-primary transition-opacity duration-200 shadow-lg ${
              tvMode
                ? "w-12 h-12 opacity-85 hover:opacity-100"
                : "w-10 h-10 opacity-0 group-hover/carousel:opacity-100"
            }`}
          >
            <ChevronLeft className={tvMode ? "w-6 h-6" : "w-5 h-5"} />
          </button>
        )}

        {/* Scroll Container */}
        <div
          ref={scrollRef}
          onKeyDown={handleCarouselKeyDown}
          onMouseEnter={() => setRevealAllCards(true)}
          onTouchStart={() => setRevealAllCards(true)}
          className="flex gap-4 sm:gap-5 overflow-x-auto carousel-scroll py-2 scrollbar-none hide-scrollbar snap-x snap-mandatory"
        >
          {loading
            ? Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className={`${cardSizeClasses} snap-start flex`}>
                  <SkeletonCard />
                </div>
              ))
            : animeList?.map((anime, index) => (
                <div
                  key={`${anime.mal_id}-${index}`}
                  className={`${cardSizeClasses} snap-start flex`}
                >
                  <AnimeCard anime={anime} deferImage={!revealAllCards && index >= 7} />
                </div>
              ))}
        </div>

        {/* Right Arrow Button */}
        {showRightArrow && (
          <button
            type="button"
            onClick={() => handleScroll("right")}
            aria-label={`Scroll ${title} right`}
            className={`absolute right-6 top-1/2 -translate-y-1/2 z-10 rounded-full bg-black/75 border border-white/15 text-foreground flex items-center justify-center cursor-pointer hover:bg-primary hover:text-white hover:border-primary transition-opacity duration-200 shadow-lg ${
              tvMode
                ? "w-12 h-12 opacity-85 hover:opacity-100"
                : "w-10 h-10 opacity-0 group-hover/carousel:opacity-100"
            }`}
          >
            <ChevronRight className={tvMode ? "w-6 h-6" : "w-5 h-5"} />
          </button>
        )}
      </div>
    </div>
  );
}

export default AnimeCarousel;

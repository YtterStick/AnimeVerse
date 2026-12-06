import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Star,
  X,
} from "lucide-react";
import {
  getMangaDisplayLabel,
  mangaApi,
  type MangaItem,
} from "@/lib/mangaApi";
import {
  getMangaHistory,
  isMangaInLibrary,
  removeMangaHistoryEntry,
  subscribeMangaStorage,
  toggleMangaInLibrary,
  type MangaReadHistoryEntry,
} from "@/lib/mangaStorage";
import { MangaCard } from "@/components/manga/MangaCard";
import { WatchlistButton } from "@/components/anime/WatchlistButton";
import { SkeletonCard } from "@/components/shared/SkeletonCard";
import { truncateText } from "@/lib/utils";

function MangaRow({
  title,
  subtitle,
  items,
  loading,
  viewMoreLink,
}: {
  title: string;
  subtitle: string;
  items: MangaItem[] | null;
  loading: boolean;
  viewMoreLink: string;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);

  if (!loading && (!items || items.length === 0)) return null;

  const scrollByDir = (dir: "left" | "right") => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollBy({
      left: dir === "left" ? -el.clientWidth * 0.75 : el.clientWidth * 0.75,
      behavior: "smooth",
    });
  };

  return (
    <section className="relative group/row my-8">
      <div className="flex items-end justify-between gap-3 mb-4">
        <div className="min-w-0 space-y-0.5">
          <h2 className="text-lg sm:text-2xl font-bold tracking-tight text-foreground flex items-center gap-2.5 min-w-0">
            <span className="w-1 h-5 rounded-full bg-primary shrink-0" aria-hidden="true" />
            <span className="truncate">{title}</span>
          </h2>
          <p className="text-[11px] sm:text-xs font-medium text-neutral-500 tracking-wider pl-3.5 truncate">
            {subtitle}
          </p>
        </div>

        <Link
          to={viewMoreLink}
          className="text-xs sm:text-sm text-primary hover:text-primary/80 flex items-center gap-1 font-semibold transition-colors whitespace-nowrap shrink-0"
        >
          <span>View More</span>
          <ChevronRight className="w-4 h-4" />
        </Link>
      </div>

      <div className="relative">
        <button
          type="button"
          onClick={() => scrollByDir("left")}
          aria-label={`Scroll ${title} left`}
          className="hidden md:flex absolute left-2 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-black/75 border border-white/15 text-white items-center justify-center opacity-0 group-hover/row:opacity-100 hover:bg-primary hover:border-primary transition-opacity cursor-pointer"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>

        <div
          ref={scrollRef}
          className="flex gap-3 sm:gap-4 overflow-x-auto pb-2 no-scrollbar carousel-scroll"
        >
          {loading
            ? Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="min-w-35 sm:min-w-45 md:min-w-50 w-35 sm:w-45 md:w-50 shrink-0">
                  <SkeletonCard />
                </div>
              ))
            : items?.map((item) => (
                <div
                  key={item.id}
                  className="min-w-35 sm:min-w-45 md:min-w-50 w-35 sm:w-45 md:w-50 shrink-0"
                >
                  <MangaCard manga={item} />
                </div>
              ))}
        </div>

        <button
          type="button"
          onClick={() => scrollByDir("right")}
          aria-label={`Scroll ${title} right`}
          className="hidden md:flex absolute right-2 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-black/75 border border-white/15 text-white items-center justify-center opacity-0 group-hover/row:opacity-100 hover:bg-primary hover:border-primary transition-opacity cursor-pointer"
        >
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>
    </section>
  );
}

export function MangaHomePage() {
  const navigate = useNavigate();
  const [trendingManhwa, setTrendingManhwa] = useState<MangaItem[] | null>(null);
  const [trendingManga, setTrendingManga] = useState<MangaItem[] | null>(null);
  const [topRated, setTopRated] = useState<MangaItem[] | null>(null);
  const [novels, setNovels] = useState<MangaItem[] | null>(null);
  const [loading, setLoading] = useState(true);

  const [activeSlide, setActiveSlide] = useState(0);
  const [history, setHistory] = useState<MangaReadHistoryEntry[]>(() => getMangaHistory());
  const [, setLibTick] = useState(0);

  useEffect(() => {
    document.title = "AniVerse Manga • Read Manga & Manhwa";
  }, []);

  useEffect(() => {
    return subscribeMangaStorage(() => {
      setHistory(getMangaHistory());
      setLibTick((t) => t + 1);
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([
      mangaApi.browse({ category: "manhwa", sort: "trending", perPage: 16 }).catch(() => null),
      mangaApi.browse({ category: "manga", sort: "trending", perPage: 16 }).catch(() => null),
      mangaApi.browse({ category: "all", sort: "score", perPage: 16 }).catch(() => null),
      mangaApi.browse({ category: "novel", sort: "popular", perPage: 14 }).catch(() => null),
    ]).then(([manhwaRes, mangaRes, topRes, novelRes]) => {
      if (cancelled) return;
      setTrendingManhwa(manhwaRes?.data || []);
      setTrendingManga(mangaRes?.data || []);
      setTopRated(topRes?.data || []);
      setNovels(novelRes?.data || []);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const heroList = (trendingManhwa || []).slice(0, 3).concat((trendingManga || []).slice(0, 2));
  const currentHero = heroList[activeSlide] || heroList[0] || null;

  useEffect(() => {
    if (heroList.length <= 1) return;
    const id = window.setInterval(() => {
      setActiveSlide((prev) => (prev + 1) % heroList.length);
    }, 8000);
    return () => window.clearInterval(id);
  }, [heroList.length]);

  return (
    <div className="flex flex-col w-full pb-14 -mt-[68px] sm:-mt-[72px] page-enter">
      {/* Featured Manga / Manhwa Hero */}
      {currentHero ? (
        <div className="relative w-full min-h-[380px] sm:min-h-[440px] md:min-h-[520px] bg-[#0a0a0d] overflow-hidden border-b border-white/[0.06] group">
          <div className="absolute inset-0">
            <img
              src={currentHero.bannerImage || currentHero.coverLarge}
              alt={currentHero.title}
              key={currentHero.id}
              className="w-full h-full object-cover object-center opacity-40 scale-105 animate-fade-in"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-background via-background/75 to-black/45" />
            <div className="hidden md:block absolute inset-0 bg-gradient-to-r from-background via-background/75 to-transparent" />
          </div>

          <div className="relative z-20 max-w-[1640px] mx-auto px-4 sm:px-6 lg:px-8 w-full pt-24 pb-12 sm:pt-28 md:pt-32 flex items-end md:items-center justify-between gap-8 lg:gap-12 min-h-[380px] sm:min-h-[440px] md:min-h-[520px]">
            <div className="flex-1 min-w-0 space-y-4">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm font-medium text-white/75 tabular-nums">
                {currentHero.score && (
                  <span className="inline-flex items-center gap-1 font-semibold text-amber-400">
                    <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                    {currentHero.score.toFixed(1)}
                  </span>
                )}
                <span className="text-white/30">·</span>
                <span className="uppercase tracking-wider text-white/90 font-semibold text-xs">
                  {getMangaDisplayLabel(currentHero)}
                </span>
                <span className="text-white/30">·</span>
                <span>{currentHero.status}</span>
                {currentHero.year && (
                  <>
                    <span className="text-white/30">·</span>
                    <span>{currentHero.year}</span>
                  </>
                )}
              </div>

              <div className="space-y-1">
                <h1 className="text-3xl sm:text-4xl md:text-5xl font-extrabold tracking-tight text-white max-w-2xl line-clamp-2 leading-[1.08]">
                  {currentHero.title}
                </h1>
                {currentHero.titleNative && (
                  <p className="text-xs sm:text-sm font-medium text-white/55 truncate max-w-xl">
                    {currentHero.titleNative}
                  </p>
                )}
              </div>

              {currentHero.synopsis && (
                <p className="text-neutral-300/90 text-sm sm:text-base max-w-2xl leading-relaxed line-clamp-3">
                  {truncateText(currentHero.synopsis, 220)}
                </p>
              )}

              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    navigate(`/manga/${currentHero.id}`, { state: { manga: currentHero } })
                  }
                  className="bg-white hover:bg-neutral-200 text-black rounded-lg h-11 px-6 text-sm font-bold inline-flex items-center gap-2 shadow-lg transition-colors cursor-pointer"
                >
                  <BookOpen className="w-4 h-4" />
                  Read Now
                </button>
                <WatchlistButton
                  isSaved={isMangaInLibrary(currentHero.id)}
                  onClick={() => toggleMangaInLibrary(currentHero)}
                  savedLabel="In Library"
                  unsavedLabel="Add to Library"
                  className="px-5"
                />
              </div>
            </div>

            <div
              onClick={() =>
                navigate(`/manga/${currentHero.id}`, { state: { manga: currentHero } })
              }
              className="hidden md:block shrink-0 w-44 lg:w-52 aspect-[2/3] rounded-lg overflow-hidden border border-white/15 shadow-2xl bg-card cursor-pointer transition-transform duration-200 hover:scale-[1.02]"
            >
              <img
                src={currentHero.coverLarge}
                alt={currentHero.title}
                className="w-full h-full object-cover"
              />
            </div>
          </div>

          {/* Slide Dots */}
          {heroList.length > 1 && (
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex gap-2 z-20">
              {heroList.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveSlide(idx)}
                  aria-label={`Featured slide ${idx + 1}`}
                  className={`h-1.5 rounded-full transition-all cursor-pointer ${
                    idx === activeSlide ? "bg-primary w-6" : "w-2 bg-white/30 hover:bg-white/55"
                  }`}
                />
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="w-full min-h-[380px] sm:min-h-[440px] bg-card/30 animate-pulse" />
      )}

      {/* Main Manga Rows */}
      <div className="max-w-[1640px] mx-auto px-4 sm:px-6 lg:px-8 w-full space-y-2 mt-4">
        {/* Continue Reading */}
        {history.length > 0 && (
          <section className="my-8">
            <div className="flex items-end justify-between gap-3 mb-4">
              <div className="min-w-0 space-y-0.5">
                <h2 className="text-lg sm:text-2xl font-bold tracking-tight text-foreground flex items-center gap-2.5">
                  <span className="w-1 h-5 rounded-full bg-primary shrink-0" aria-hidden="true" />
                  <span>Continue Reading</span>
                </h2>
                <p className="text-[11px] sm:text-xs font-medium text-neutral-500 tracking-wider pl-3.5">
                  続きを読む
                </p>
              </div>
              <Link
                to="/manga/library"
                className="text-xs sm:text-sm text-primary hover:text-primary/80 flex items-center gap-1 font-semibold whitespace-nowrap"
              >
                <span>Library</span>
                <ChevronRight className="w-4 h-4" />
              </Link>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3 sm:gap-4">
              {history.slice(0, 6).map((h) => (
                <div
                  key={h.mangaId}
                  className="group relative flex flex-col bg-card rounded-lg overflow-hidden border border-white/[0.08] hover:border-white/20 transition-colors"
                >
                  <Link
                    to={`/manga/${h.mangaId}/read/${h.chapterId}`}
                    className="flex flex-col flex-1"
                  >
                    <div className="aspect-[2/3] w-full relative overflow-hidden bg-muted">
                      <img
                        src={h.cover}
                        alt={h.title}
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                      <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-black/80 text-[10px] font-bold text-white border border-white/10">
                        {h.chapterLabel}
                      </span>
                    </div>
                    <div className="p-2.5">
                      <p className="text-xs font-semibold text-white truncate group-hover:text-primary">
                        {h.title}
                      </p>
                    </div>
                  </Link>
                  <button
                    type="button"
                    onClick={() => removeMangaHistoryEntry(h.mangaId)}
                    aria-label={`Remove ${h.title}`}
                    className="absolute top-2 right-2 w-6 h-6 rounded-full bg-black/75 hover:bg-red-500/90 text-white/90 border border-white/15 flex items-center justify-center opacity-85 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        <MangaRow
          title="Trending Manhwa"
          subtitle="人気マンファ · Korean Webtoons"
          items={trendingManhwa}
          loading={loading}
          viewMoreLink="/manga/browse?category=manhwa"
        />
        <MangaRow
          title="Trending Manga"
          subtitle="人気漫画 · Japanese Manga"
          items={trendingManga}
          loading={loading}
          viewMoreLink="/manga/browse?category=manga"
        />
        <MangaRow
          title="Top Rated"
          subtitle="歴代高評価"
          items={topRated}
          loading={loading}
          viewMoreLink="/manga/browse?sort=score"
        />
        <MangaRow
          title="Light Novels"
          subtitle="ライトノベル"
          items={novels}
          loading={loading}
          viewMoreLink="/manga/browse?category=novel"
        />
      </div>
    </div>
  );
}

export default MangaHomePage;

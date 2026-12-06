import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Search, X, BookOpen, AlertCircle, RefreshCw } from "lucide-react";
import {
  mangaApi,
  type MangaCategory,
  type MangaItem,
  type MangaSort,
} from "@/lib/mangaApi";
import { MangaCard } from "@/components/manga/MangaCard";
import { Pagination } from "@/components/shared/Pagination";
import { SkeletonCard } from "@/components/shared/SkeletonCard";

const FORMAT_TABS: Array<{ value: MangaCategory; label: string }> = [
  { value: "all", label: "All" },
  { value: "manga", label: "Manga (JP)" },
  { value: "manhwa", label: "Manhwa (KR)" },
  { value: "manhua", label: "Manhua (CN)" },
  { value: "novel", label: "Light Novels" },
  { value: "one-shot", label: "One-Shots" },
  { value: "adult", label: "18+ / Mature" },
];

const SORT_TABS: Array<{ value: MangaSort; label: string }> = [
  { value: "trending", label: "Trending" },
  { value: "popular", label: "Most Popular" },
  { value: "score", label: "Top Rated" },
  { value: "updated", label: "Recently Updated" },
];

const MANGA_GENRES = [
  "Action",
  "Adventure",
  "Comedy",
  "Drama",
  "Fantasy",
  "Horror",
  "Mystery",
  "Psychological",
  "Romance",
  "Sci-Fi",
  "Slice of Life",
  "Sports",
  "Supernatural",
  "Thriller",
];

export function MangaPage() {
  const location = useLocation();
  const navigate = useNavigate();

  const params = new URLSearchParams(location.search);
  const urlQuery = params.get("q") || "";
  const urlCategory = (params.get("category") || "all") as MangaCategory;
  const urlSort = (params.get("sort") || "trending") as MangaSort;
  const urlGenre = params.get("genre") || "";
  const urlPage = Math.max(1, parseInt(params.get("page") || "1", 10));

  const [searchInput, setSearchInput] = useState(urlQuery);
  const [items, setItems] = useState<MangaItem[] | null>(null);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [lastPage, setLastPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    document.title = "Manga & Manhwa • AniVerse";
  }, []);

  useEffect(() => {
    setSearchInput(urlQuery);
  }, [urlQuery]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    mangaApi
      .browse({
        query: urlQuery,
        category: urlCategory,
        sort: urlSort,
        genre: urlGenre,
        page: urlPage,
        perPage: 24,
      })
      .then((res) => {
        if (cancelled) return;
        setItems(res.data);
        setHasNextPage(res.hasNextPage);
        setLastPage(res.lastPage);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err?.message || "Failed to load manga catalog.");
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [urlQuery, urlCategory, urlSort, urlGenre, urlPage, reloadTick]);

  const updateParams = (updates: {
    q?: string;
    category?: MangaCategory;
    sort?: MangaSort;
    genre?: string;
    page?: number;
  }) => {
    const next = new URLSearchParams();
    const q = updates.q !== undefined ? updates.q : urlQuery;
    const category = updates.category !== undefined ? updates.category : urlCategory;
    const sort = updates.sort !== undefined ? updates.sort : urlSort;
    const genre = updates.genre !== undefined ? updates.genre : urlGenre;
    const page = updates.page !== undefined ? updates.page : 1;

    if (q.trim()) next.set("q", q.trim());
    if (category && category !== "all") next.set("category", category);
    if (sort && sort !== "trending") next.set("sort", sort);
    if (genre) next.set("genre", genre);
    if (page > 1) next.set("page", String(page));

    const qs = next.toString();
    navigate(qs ? `/manga?${qs}` : "/manga");
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    updateParams({ q: searchInput, page: 1 });
  };

  return (
    <div className="max-w-[1640px] mx-auto px-4 py-6 sm:py-8 sm:px-6 lg:px-8 w-full space-y-6 flex-1 flex flex-col page-enter">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-white/[0.08] pb-5">
        <div className="space-y-0.5">
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white flex items-center gap-2.5">
            <span className="w-1 h-6 rounded-full bg-primary shrink-0" aria-hidden="true" />
            <span>Manga &amp; Manhwa</span>
          </h1>
          <p className="text-[11px] sm:text-xs font-medium text-neutral-500 tracking-wider pl-3.5">
            漫画・マンファ・ライトノベル · Read manga, manhwa, manhua, and light novels
          </p>
        </div>

        {/* Search Input */}
        <form onSubmit={handleSearchSubmit} className="relative w-full md:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-500" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search manga, manhwa, novels..."
            className="w-full h-10 pl-9 pr-9 rounded-lg bg-card border border-white/12 text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:border-primary/70 transition-colors"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => {
                setSearchInput("");
                updateParams({ q: "", page: 1 });
              }}
              aria-label="Clear manga search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </form>
      </div>

      {/* Format & Sort Controls */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {FORMAT_TABS.map((tab) => {
            const active = urlCategory === tab.value;
            return (
              <button
                key={tab.value}
                type="button"
                onClick={() => updateParams({ category: tab.value, page: 1 })}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer select-none ${
                  active
                    ? tab.value === "adult"
                      ? "bg-rose-600 text-white border-rose-500"
                      : "bg-white text-black border-white"
                    : "bg-card/80 text-neutral-300 border-white/10 hover:bg-white/[0.08] hover:text-white"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 mr-1">
              Sort
            </span>
            {SORT_TABS.map((s) => {
              const active = urlSort === s.value;
              return (
                <button
                  key={s.value}
                  type="button"
                  onClick={() => updateParams({ sort: s.value, page: 1 })}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer select-none ${
                    active
                      ? "bg-primary text-white font-semibold"
                      : "bg-white/[0.04] text-neutral-400 hover:text-white hover:bg-white/[0.08]"
                  }`}
                >
                  {s.label}
                </button>
              );
            })}
          </div>

          {/* Genre Select */}
          <select
            value={urlGenre}
            onChange={(e) => updateParams({ genre: e.target.value, page: 1 })}
            aria-label="Filter by genre"
            className="h-8 px-2.5 rounded-md bg-card border border-white/10 text-xs font-medium text-neutral-200 focus:outline-none focus:border-primary/70 cursor-pointer"
          >
            <option value="" className="bg-[#111114]">
              All Genres
            </option>
            {MANGA_GENRES.map((g) => (
              <option key={g} value={g} className="bg-[#111114]">
                {g}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Results Grid */}
      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
          {Array.from({ length: 18 }).map((_, i) => (
            <SkeletonCard key={i} />
          ))}
        </div>
      ) : error ? (
        <div className="flex flex-col items-center justify-center py-16 text-center space-y-3 rounded-xl bg-card/40 border border-white/[0.06]">
          <AlertCircle className="w-9 h-9 text-destructive" />
          <p className="text-sm font-semibold text-white">{error}</p>
          <button
            type="button"
            onClick={() => setReloadTick((t) => t + 1)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-white text-xs font-semibold hover:bg-primary/90 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retry
          </button>
        </div>
      ) : !items || items.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center space-y-2 rounded-xl bg-card/30 border border-white/[0.06]">
          <BookOpen className="w-9 h-9 text-neutral-500" />
          <p className="text-sm font-semibold text-white">No titles found</p>
          <p className="text-xs text-neutral-400">
            Try a different search term, format, or genre.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
            {items.map((item) => (
              <MangaCard key={item.id} manga={item} />
            ))}
          </div>

          <Pagination
            currentPage={urlPage}
            totalPages={Math.max(urlPage + (hasNextPage ? 1 : 0), lastPage)}
            hasNextPage={hasNextPage}
            onPageChange={(p) => {
              updateParams({ page: p });
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          />
        </>
      )}
    </div>
  );
}

export default MangaPage;

import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Search,
  X,
  BookOpen,
  AlertCircle,
  RefreshCw,
  SlidersHorizontal,
  Check,
  RotateCcw,
  ShieldAlert,
} from "lucide-react";
import {
  mangaApi,
  type MangaCategory,
  type MangaItem,
  type MangaSort,
  type MangaStatusFilter,
} from "@/lib/mangaApi";
import { MangaCard } from "@/components/manga/MangaCard";
import { Pagination } from "@/components/shared/Pagination";
import { SkeletonCard } from "@/components/shared/SkeletonCard";

const FORMAT_TABS: Array<{ value: MangaCategory; label: string }> = [
  { value: "all", label: "All Formats" },
  { value: "manhwa", label: "Manhwa (KR)" },
  { value: "manga", label: "Manga (JP)" },
  { value: "manhua", label: "Manhua (CN)" },
  { value: "novel", label: "Light Novels" },
  { value: "one-shot", label: "One-Shots" },
  { value: "adult", label: "18+ / Mature" },
];

const STATUS_TABS: Array<{ value: MangaStatusFilter; label: string }> = [
  { value: "", label: "Any Status" },
  { value: "releasing", label: "Releasing" },
  { value: "finished", label: "Completed" },
  { value: "hiatus", label: "On Hiatus" },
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
  "Ecchi",
  "Fantasy",
  "Horror",
  "Mahou Shoujo",
  "Mecha",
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
  const urlStatus = (params.get("status") || "") as MangaStatusFilter;
  const urlGenresRaw = params.get("genres") || params.get("genre") || "";
  const urlAdult = params.get("adult") === "include";
  const urlPage = Math.max(1, parseInt(params.get("page") || "1", 10));

  const selectedGenres = useMemo(
    () =>
      urlGenresRaw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    [urlGenresRaw]
  );

  const [searchInput, setSearchInput] = useState(urlQuery);
  const [showGenres, setShowGenres] = useState(selectedGenres.length > 0);
  const [items, setItems] = useState<MangaItem[] | null>(null);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [lastPage, setLastPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    document.title = "Browse Manga & Manhwa • AniVerse";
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
        status: urlStatus,
        genres: selectedGenres,
        adult: urlAdult,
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
  }, [urlQuery, urlCategory, urlSort, urlStatus, urlGenresRaw, urlAdult, urlPage, reloadTick]);

  const updateParams = (updates: {
    q?: string;
    category?: MangaCategory;
    sort?: MangaSort;
    status?: MangaStatusFilter;
    genres?: string[];
    adult?: boolean;
    page?: number;
  }) => {
    const next = new URLSearchParams();
    const q = updates.q !== undefined ? updates.q : urlQuery;
    const category = updates.category !== undefined ? updates.category : urlCategory;
    const sort = updates.sort !== undefined ? updates.sort : urlSort;
    const status = updates.status !== undefined ? updates.status : urlStatus;
    const genres = updates.genres !== undefined ? updates.genres : selectedGenres;
    const adult = updates.adult !== undefined ? updates.adult : urlAdult;
    const page = updates.page !== undefined ? updates.page : 1;

    if (q.trim()) next.set("q", q.trim());
    if (category && category !== "all") next.set("category", category);
    if (sort && sort !== "trending") next.set("sort", sort);
    if (status) next.set("status", status);
    if (genres.length > 0) next.set("genres", genres.join(","));
    if (adult && category !== "adult") next.set("adult", "include");
    if (page > 1) next.set("page", String(page));

    const qs = next.toString();
    navigate(qs ? `/manga/browse?${qs}` : "/manga/browse");
  };

  const toggleGenre = (genre: string) => {
    const exists = selectedGenres.includes(genre);
    const next = exists
      ? selectedGenres.filter((g) => g !== genre)
      : [...selectedGenres, genre];
    updateParams({ genres: next, page: 1 });
  };

  const hasActiveFilters =
    Boolean(urlQuery.trim()) ||
    urlCategory !== "all" ||
    urlSort !== "trending" ||
    Boolean(urlStatus) ||
    selectedGenres.length > 0 ||
    urlAdult;

  return (
    <div className="max-w-[1640px] mx-auto px-4 py-6 sm:py-8 sm:px-6 lg:px-8 w-full space-y-6 flex-1 flex flex-col page-enter">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-white/[0.08] pb-5">
        <div className="space-y-0.5">
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white flex items-center gap-2.5">
            <span className="w-1 h-6 rounded-full bg-primary shrink-0" aria-hidden="true" />
            <span>Browse Manga &amp; Manhwa</span>
          </h1>
          <p className="text-[11px] sm:text-xs font-medium text-neutral-500 tracking-wider pl-3.5">
            漫画・マンファ検索 · Filter by origin, format, status, genres, and ranking
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            updateParams({ q: searchInput, page: 1 });
          }}
          className="relative w-full md:w-80"
        >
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
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </form>
      </div>

      {/* Dedicated Filter Panel */}
      <div className="rounded-xl bg-card/50 border border-white/[0.08] p-4 space-y-4">
        {/* Format Row */}
        <div className="flex flex-wrap items-center gap-1.5">
          {FORMAT_TABS.map((tab) => {
            const active = urlCategory === tab.value;
            return (
              <button
                key={tab.value}
                type="button"
                onClick={() =>
                  updateParams({
                    category: tab.value,
                    adult: tab.value === "adult" ? false : urlAdult,
                    page: 1,
                  })
                }
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer select-none ${
                  active
                    ? tab.value === "adult"
                      ? "bg-rose-600 text-white border-rose-500"
                      : "bg-white text-black border-white"
                    : "bg-white/[0.04] text-neutral-300 border-white/10 hover:bg-white/[0.09] hover:text-white"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Status + Sort + Include 18+ + Genres Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/[0.06]">
          <div className="flex flex-wrap items-center gap-2">
            {/* Status */}
            <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-white/[0.03] border border-white/[0.07]">
              {STATUS_TABS.map((st) => {
                const active = urlStatus === st.value;
                return (
                  <button
                    key={st.label}
                    type="button"
                    onClick={() => updateParams({ status: st.value, page: 1 })}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? "bg-primary text-white font-semibold"
                        : "text-neutral-400 hover:text-white"
                    }`}
                  >
                    {st.label}
                  </button>
                );
              })}
            </div>

            {/* Sort */}
            <select
              value={urlSort}
              onChange={(e) => updateParams({ sort: e.target.value as MangaSort, page: 1 })}
              aria-label="Sort manga"
              className="h-8 px-2.5 rounded-lg bg-card border border-white/10 text-xs font-semibold text-neutral-200 focus:outline-none focus:border-primary/70 cursor-pointer"
            >
              {SORT_TABS.map((s) => (
                <option key={s.value} value={s.value} className="bg-[#111114]">
                  Sort: {s.label}
                </option>
              ))}
            </select>

            {/* Include 18+ toggle */}
            <button
              type="button"
              onClick={() => {
                if (urlCategory === "adult") {
                  updateParams({ category: "all", adult: false, page: 1 });
                } else {
                  updateParams({ adult: !urlAdult, page: 1 });
                }
              }}
              className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                urlAdult || urlCategory === "adult"
                  ? "bg-rose-600/20 border-rose-500/50 text-rose-300"
                  : "bg-white/[0.04] border-white/10 text-neutral-400 hover:text-white"
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>Include 18+</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowGenres((v) => !v)}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-semibold text-white cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-primary" />
              <span>
                Genres{selectedGenres.length > 0 ? ` (${selectedGenres.length})` : ""}
              </span>
            </button>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput("");
                  navigate("/manga/browse");
                }}
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-medium text-neutral-400 hover:text-red-400 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        {/* Multi-Select Genres Drawer */}
        {showGenres && (
          <div className="flex flex-wrap gap-1.5 pt-2 border-t border-white/[0.06]">
            {MANGA_GENRES.map((genre) => {
              const active = selectedGenres.includes(genre);
              return (
                <button
                  key={genre}
                  type="button"
                  onClick={() => toggleGenre(genre)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer select-none ${
                    active
                      ? "bg-primary text-white border-primary font-semibold"
                      : "bg-white/[0.04] text-neutral-300 border-white/10 hover:bg-white/[0.09] hover:text-white"
                  }`}
                >
                  <span>{genre}</span>
                  {active && <Check className="w-3 h-3" />}
                </button>
              );
            })}
          </div>
        )}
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
            Try adjusting your filters or search query.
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

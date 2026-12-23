import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Delete, Search, Star, X } from "lucide-react";
import { useAnimeSearch } from "@/hooks/useAnime";
import { useTitleLanguage } from "@/contexts/TitleLanguageContext";

const KEY_ROWS = [
  ["A", "B", "C", "D", "E", "F"],
  ["G", "H", "I", "J", "K", "L"],
  ["M", "N", "O", "P", "Q", "R"],
  ["S", "T", "U", "V", "W", "X"],
  ["Y", "Z", "0", "1", "2", "3"],
  ["4", "5", "6", "7", "8", "9"],
];

const QUICK_FILTERS = [
  { id: "all", label: "All", genre: "", category: "" },
  { id: "action", label: "Action", genre: "Action", category: "" },
  { id: "isekai", label: "Isekai", genre: "Isekai", category: "" },
  { id: "romance", label: "Romance", genre: "Romance", category: "" },
  { id: "fantasy", label: "Fantasy", genre: "Fantasy", category: "" },
  { id: "movies", label: "Movies", genre: "", category: "movies" },
  { id: "adult", label: "18+", genre: "", category: "adult" },
];

export function TvSearchPage() {
  const { formatTitle } = useTitleLanguage();
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [activeFilter, setActiveFilter] = useState(QUICK_FILTERS[0]);

  useEffect(() => {
    document.title = "Search • AniVerse TV";
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(query.trim()), 280);
    return () => window.clearTimeout(t);
  }, [query]);

  const { data: results, loading } = useAnimeSearch(
    debouncedQuery,
    activeFilter.genre,
    1,
    activeFilter.category || (debouncedQuery ? "" : "trending")
  );

  const appendChar = (ch: string) => setQuery((prev) => `${prev}${ch}`);
  const backspace = () => setQuery((prev) => prev.slice(0, -1));
  const clearAll = () => setQuery("");

  return (
    <div className="space-y-8 pb-16">
      {/* Header & Search Box */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <h1 className="text-[clamp(1.75rem,2.6vw,2.75rem)] font-black text-white">
          Search Anime
        </h1>

        <div className="flex items-center gap-3 flex-1 max-w-2xl bg-[#14141d] border border-white/15 rounded-2xl px-5 h-16">
          <Search className="w-6 h-6 text-primary shrink-0" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type using the keyboard or remote..."
            data-tv-focusable="true"
            data-tv-row="search-input"
            className="w-full bg-transparent text-white text-xl placeholder:text-white/40 outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={clearAll}
              data-tv-focusable="true"
              data-tv-row="search-input"
              aria-label="Clear search"
              className="tv-focusable-btn p-2 rounded-xl text-white/70 hover:text-white cursor-pointer outline-none"
            >
              <X className="w-6 h-6" />
            </button>
          )}
        </div>
      </div>

      {/* Main Split Layout: On-Screen Keyboard + Results Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-[360px_1fr] gap-8 items-start">
        {/* Left: On-Screen TV Keyboard & Filters */}
        <div className="space-y-6 bg-[#111118] border border-white/[0.08] rounded-3xl p-5">
          <div className="space-y-2.5">
            {KEY_ROWS.map((row, rIdx) => (
              <div key={rIdx} className="grid grid-cols-6 gap-2">
                {row.map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => appendChar(key)}
                    data-tv-focusable="true"
                    data-tv-autofocus={key === "A" ? "true" : undefined}
                    data-tv-row={`kb-${rIdx}`}
                    className="tv-focusable-btn h-12 rounded-xl bg-white/[0.07] hover:bg-white/[0.15] text-white text-lg font-bold flex items-center justify-center cursor-pointer outline-none"
                  >
                    {key}
                  </button>
                ))}
              </div>
            ))}

            <div className="grid grid-cols-3 gap-2 pt-1">
              <button
                type="button"
                onClick={() => appendChar(" ")}
                data-tv-focusable="true"
                data-tv-row="kb-actions"
                className="tv-focusable-btn h-12 rounded-xl bg-white/[0.1] hover:bg-white/[0.2] text-white text-base font-bold cursor-pointer outline-none"
              >
                Space
              </button>
              <button
                type="button"
                onClick={backspace}
                data-tv-focusable="true"
                data-tv-row="kb-actions"
                className="tv-focusable-btn h-12 rounded-xl bg-white/[0.1] hover:bg-white/[0.2] text-white text-base font-bold flex items-center justify-center gap-1.5 cursor-pointer outline-none"
              >
                <Delete className="w-5 h-5" />
                <span>Del</span>
              </button>
              <button
                type="button"
                onClick={clearAll}
                data-tv-focusable="true"
                data-tv-row="kb-actions"
                className="tv-focusable-btn h-12 rounded-xl bg-primary/20 hover:bg-primary/35 text-primary text-base font-bold cursor-pointer outline-none"
              >
                Clear
              </button>
            </div>
          </div>

          {/* Quick Genre / Category Filters */}
          <div className="space-y-3 pt-2 border-t border-white/[0.08]">
            <p className="text-sm font-bold text-white/60 uppercase tracking-wider">
              Quick Filters
            </p>
            <div className="flex flex-wrap gap-2">
              {QUICK_FILTERS.map((f) => {
                const active = activeFilter.id === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setActiveFilter(f)}
                    data-tv-focusable="true"
                    data-tv-row="filters"
                    className={`tv-focusable-btn px-4 py-2 rounded-xl text-base font-bold cursor-pointer outline-none ${
                      active
                        ? "bg-primary text-white"
                        : "bg-white/[0.08] text-white/80 hover:bg-white/[0.15]"
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Results Grid */}
        <div className="space-y-4 min-w-0">
          <p className="text-lg font-semibold text-white/70">
            {debouncedQuery
              ? `Results for "${debouncedQuery}"`
              : `${activeFilter.label} Picks`}
          </p>

          {loading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-5">
              {Array.from({ length: 8 }).map((_, i) => (
                <div
                  key={i}
                  className="aspect-[2/3] rounded-2xl bg-white/[0.06] animate-pulse"
                />
              ))}
            </div>
          ) : results && results.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-5">
              {results.slice(0, 20).map((anime, idx) => {
                const poster =
                  anime.images?.webp?.large_image_url ||
                  anime.images?.jpg?.large_image_url ||
                  anime.images?.jpg?.image_url ||
                  "";
                const title = formatTitle(anime);
                return (
                  <Link
                    key={anime.mal_id}
                    to={`/tv/anime/${anime.mal_id}`}
                    data-tv-focusable="true"
                    data-tv-row={`res-${Math.floor(idx / 4)}`}
                    className="tv-focusable relative rounded-2xl overflow-hidden bg-[#14141c] outline-none"
                  >
                    <div className="aspect-[2/3] relative overflow-hidden">
                      {poster && (
                        <img
                          src={poster}
                          alt={title}
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                      )}
                      <div className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/95 via-black/45 to-transparent" />
                      {anime.score && (
                        <span className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-lg bg-black/75 text-amber-300 text-xs font-bold flex items-center gap-1">
                          <Star className="w-3.5 h-3.5 fill-amber-300" />
                          {anime.score.toFixed(1)}
                        </span>
                      )}
                      <div className="absolute inset-x-0 bottom-0 p-3">
                        <p className="text-base font-bold text-white line-clamp-2 leading-snug">
                          {title}
                        </p>
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className="p-12 rounded-3xl bg-[#12121a] border border-white/[0.06] text-center">
              <p className="text-2xl font-bold text-white">No anime found</p>
              <p className="text-lg text-white/60 mt-2">
                Try another title or switch quick filters.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default TvSearchPage;

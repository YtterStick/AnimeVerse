import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  Search,
  Home,
  Compass,
  BookOpen,
  Bookmark,
  Tv,
  X,
  Star,
  Loader2,
  ArrowRight,
  Menu,
} from "lucide-react";
import { Logo } from "@/components/shared/Logo";
import { getMangaDisplayLabel, mangaApi, type MangaItem } from "@/lib/mangaApi";
import { getMangaLibrary, subscribeMangaStorage } from "@/lib/mangaStorage";

export function MangaNavbar() {
  const location = useLocation();
  const navigate = useNavigate();
  const [isScrolled, setIsScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [libraryCount, setLibraryCount] = useState(() => getMangaLibrary().length);

  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<MangaItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onScroll = () => setIsScrolled(window.scrollY > 10);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    return subscribeMangaStorage(() => {
      setLibraryCount(getMangaLibrary().length);
    });
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const q = params.get("q");
    if (q && location.pathname === "/manga/browse") {
      setQuery(q);
    } else if (location.pathname !== "/manga/browse") {
      setQuery("");
    }
  }, [location.pathname, location.search]);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    let cancelled = false;
    const timer = window.setTimeout(() => {
      mangaApi
        .browse({ query: trimmed, page: 1, perPage: 6 })
        .then((res) => {
          if (!cancelled) {
            setSuggestions(res.data || []);
            setSearching(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setSuggestions([]);
            setSearching(false);
          }
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (!searchBoxRef.current?.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    setShowDropdown(false);
    setMobileMenuOpen(false);
    navigate(trimmed ? `/manga/browse?q=${encodeURIComponent(trimmed)}` : "/manga/browse");
  };

  const isMangaHome = location.pathname === "/manga";
  const isManhwa =
    location.pathname === "/manga/browse" && location.search.includes("category=manhwa");
  const isBrowse = location.pathname === "/manga/browse" && !isManhwa;
  const isLibrary = location.pathname === "/manga/library";

  return (
    <header
      className={`fixed top-0 left-0 right-0 z-50 pt-[env(safe-area-inset-top)] transition-colors duration-200 ${
        isScrolled || mobileMenuOpen
          ? "bg-[#0a0a0d]/95 backdrop-blur-md border-b border-white/[0.08] shadow-lg"
          : "bg-gradient-to-b from-black/85 to-transparent"
      }`}
    >
      <div className="mx-auto max-w-[1640px] px-3 sm:px-6 lg:px-8 py-3.5">
        <div className="flex items-center justify-between gap-3">
          {/* Brand: AniVerse Manga */}
          <Link to="/manga" className="flex items-center gap-2 shrink-0" aria-label="AniVerse Manga home">
            <Logo size={34} hideWordmarkOnXs />
            <span className="px-1.5 py-0.5 rounded bg-white/[0.08] border border-white/12 text-[10px] font-bold uppercase tracking-widest text-neutral-200">
              Manga
            </span>
          </Link>

          {/* Desktop Navigation */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            <Link
              to="/manga"
              className={`flex items-center gap-1.5 transition-colors ${
                isMangaHome ? "text-primary font-semibold" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Home className="w-4 h-4" />
              <span>Home</span>
            </Link>
            <Link
              to="/manga/browse"
              className={`flex items-center gap-1.5 transition-colors ${
                isBrowse ? "text-primary font-semibold" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Compass className="w-4 h-4" />
              <span>Browse</span>
            </Link>
            <Link
              to="/manga/browse?category=manhwa"
              className={`flex items-center gap-1.5 transition-colors ${
                isManhwa ? "text-primary font-semibold" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <BookOpen className="w-4 h-4" />
              <span>Manhwa</span>
            </Link>
            <Link
              to="/manga/library"
              className={`flex items-center gap-1.5 transition-colors ${
                isLibrary ? "text-primary font-semibold" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Bookmark className="w-4 h-4" />
              <span>Library</span>
              {libraryCount > 0 && (
                <span className="text-xs text-neutral-500 tabular-nums">({libraryCount})</span>
              )}
            </Link>
          </nav>

          {/* Desktop Manga Search */}
          <div ref={searchBoxRef} className="hidden md:block relative flex-1 max-w-sm">
            <form onSubmit={handleSubmit} className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-500" />
              <input
                type="text"
                value={query}
                onFocus={() => setShowDropdown(true)}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setShowDropdown(true);
                }}
                placeholder="Search manga, manhwa, novels..."
                className="w-full h-9 pl-9 pr-8 rounded-lg bg-white/[0.06] border border-white/10 text-xs sm:text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:border-primary/70 transition-colors"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setSuggestions([]);
                  }}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </form>

            {showDropdown && query.trim().length >= 2 && (
              <div className="absolute top-full left-0 right-0 mt-2 bg-card/95 backdrop-blur-xl border border-white/12 rounded-xl shadow-2xl overflow-hidden z-50">
                {searching && suggestions.length === 0 ? (
                  <div className="p-4 flex items-center justify-center gap-2 text-xs text-neutral-400">
                    <Loader2 className="w-4 h-4 animate-spin text-primary" />
                    <span>Searching manga...</span>
                  </div>
                ) : suggestions.length === 0 ? (
                  <div className="p-4 text-center text-xs text-neutral-400">
                    No manga found for &ldquo;{query}&rdquo;
                  </div>
                ) : (
                  <div className="divide-y divide-white/[0.06]">
                    {suggestions.slice(0, 5).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          navigate(`/manga/${item.id}`, { state: { manga: item } });
                          setShowDropdown(false);
                        }}
                        className="w-full flex items-center gap-3 p-2.5 hover:bg-white/[0.06] text-left transition-colors cursor-pointer group"
                      >
                        <img
                          src={item.coverMedium || item.coverLarge}
                          alt={item.title}
                          className="w-8 h-11 object-cover rounded shrink-0 bg-muted/40"
                        />
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-semibold text-white truncate group-hover:text-primary">
                            {item.title}
                          </p>
                          <div className="flex items-center gap-2 mt-0.5 text-[10px] text-neutral-400">
                            <span>{getMangaDisplayLabel(item)}</span>
                            {item.year && <span>· {item.year}</span>}
                            {item.score && (
                              <span className="inline-flex items-center gap-0.5 text-amber-400 font-medium">
                                <Star className="w-2.5 h-2.5 fill-amber-400" />
                                {item.score.toFixed(1)}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={handleSubmit}
                      className="w-full py-2.5 px-3 bg-white/[0.03] hover:bg-primary/10 text-primary text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <span>View all results for &ldquo;{query}&rdquo;</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Controls: Switch back to Anime + Mobile Menu */}
          <div className="flex items-center gap-2 shrink-0">
            <Link
              to="/"
              title="Switch back to AniVerse Anime"
              className="inline-flex items-center gap-1.5 h-8 sm:h-9 px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 hover:border-white/25 text-xs font-semibold text-white transition-colors"
            >
              <Tv className="w-3.5 h-3.5 text-primary" />
              <span className="hidden sm:inline">Watch Anime</span>
              <span className="sm:hidden">Anime</span>
            </Link>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle manga menu"
              className="md:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg bg-white/[0.06] border border-white/10 text-white cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden pt-3 pb-1 space-y-3 border-t border-white/[0.08] mt-3">
            <form onSubmit={handleSubmit} className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-500" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search manga, manhwa, novels..."
                className="w-full h-10 pl-9 pr-3 rounded-lg bg-card border border-white/12 text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:border-primary/70"
              />
            </form>
            <div className="grid grid-cols-2 gap-1.5 text-xs font-semibold">
              <Link
                to="/manga/browse?category=manga"
                onClick={() => setMobileMenuOpen(false)}
                className="px-3 py-2 rounded-lg bg-white/[0.05] text-neutral-200 hover:bg-white/[0.1]"
              >
                Manga (JP)
              </Link>
              <Link
                to="/manga/browse?category=manhwa"
                onClick={() => setMobileMenuOpen(false)}
                className="px-3 py-2 rounded-lg bg-white/[0.05] text-neutral-200 hover:bg-white/[0.1]"
              >
                Manhwa (KR)
              </Link>
              <Link
                to="/manga/browse?category=manhua"
                onClick={() => setMobileMenuOpen(false)}
                className="px-3 py-2 rounded-lg bg-white/[0.05] text-neutral-200 hover:bg-white/[0.1]"
              >
                Manhua (CN)
              </Link>
              <Link
                to="/manga/browse?category=novel"
                onClick={() => setMobileMenuOpen(false)}
                className="px-3 py-2 rounded-lg bg-white/[0.05] text-neutral-200 hover:bg-white/[0.1]"
              >
                Light Novels
              </Link>
            </div>
          </div>
        )}
      </div>
    </header>
  );
}

export default MangaNavbar;

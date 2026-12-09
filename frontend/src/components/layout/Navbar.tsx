import { useState, useEffect, useRef } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useWatchlist } from "@/hooks/useWatchHistory";
import { Button } from "@/components/ui/button";
import { Search, Heart, LogIn, Menu, X, History, Star, ArrowRight, Loader2, Film, Home, Compass, User, Download, BookOpen, Smartphone } from "lucide-react";
import { Logo } from "@/components/shared/Logo";
import { TitleLanguageToggle } from "@/components/shared/TitleLanguageToggle";
import { useTitleLanguage } from "@/contexts/TitleLanguageContext";
import { useLayout } from "@/contexts/LayoutContext";
import { UserMenu } from "../auth/UserMenu";
import { AuthModal } from "../auth/AuthModal";
import { DonationModal } from "@/components/shared/DonationModal";
import { ApkDownloadModal } from "@/components/shared/ApkDownloadModal";
import { IpaDownloadModal } from "@/components/shared/IpaDownloadModal";
import { animeApi } from "@/lib/api";
import type { Anime } from "@/types";

export function Navbar() {
  const { user } = useAuth();
  const { watchlist } = useWatchlist();
  const { formatTitle } = useTitleLanguage();
  const { tvMode } = useLayout();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchQuery, setSearchQuery] = useState("");
  const [isScrolled, setIsScrolled] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isDonationModalOpen, setIsDonationModalOpen] = useState(false);
  const [isApkModalOpen, setIsApkModalOpen] = useState(false);
  const [isIpaModalOpen, setIsIpaModalOpen] = useState(false);
  const [authDefaultTab, setAuthDefaultTab] = useState<"signin" | "signup">("signin");

  // Search autocomplete / suggestions state
  const [suggestions, setSuggestions] = useState<Anime[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const desktopSearchRef = useRef<HTMLDivElement>(null);
  const desktopSearchInputRef = useRef<HTMLInputElement>(null);
  const mobileSearchRef = useRef<HTMLDivElement>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 10);
    };
    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  // Sync search input with URL search param if on SearchPage
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const q = params.get("q");
    if (q && location.pathname === "/search") {
      setSearchQuery(q);
    } else if (location.pathname !== "/search") {
      setSearchQuery("");
    }
  }, [location]);

  // Debounced search query suggestions fetcher
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    let cancelled = false;

    const timer = setTimeout(() => {
      animeApi
        .search(trimmed, 1)
        .then((res) => {
          if (!cancelled) {
            setSuggestions(res.data || []);
            setIsSearching(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setSuggestions([]);
            setIsSearching(false);
          }
        });
    }, 280);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery]);

  // Dismiss suggestions dropdown when clicking outside or pressing Escape
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      const insideDesktop = desktopSearchRef.current?.contains(target);
      const insideMobile = mobileSearchRef.current?.contains(target);
      if (!insideDesktop && !insideMobile) {
        setShowDropdown(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowDropdown(false);
        return;
      }

      // Focus search bar on "/" or Ctrl/Cmd+K when not already typing inside an input/textarea
      const activeTag = (document.activeElement?.tagName || "").toLowerCase();
      const isTyping =
        activeTag === "input" ||
        activeTag === "textarea" ||
        (document.activeElement as HTMLElement | null)?.isContentEditable;

      if ((e.key === "k" || e.key === "K") && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        desktopSearchInputRef.current?.focus();
      } else if (e.key === "/" && !isTyping) {
        e.preventDefault();
        desktopSearchInputRef.current?.focus();
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      setShowDropdown(false);
      navigate(`/search?q=${encodeURIComponent(searchQuery.trim())}`);
      setIsMobileMenuOpen(false);
    }
  };

  const openAuthModal = (tab: "signin" | "signup") => {
    setAuthDefaultTab(tab);
    setIsAuthModalOpen(true);
  };

  const isActive = (path: string) => location.pathname === path;

  // Render suggestion popup overlay
  const renderSuggestionsDropdown = () => {
    if (!showDropdown || searchQuery.trim().length < 2) return null;

    return (
      <div className="absolute top-full left-0 right-0 mt-2 bg-card/95 backdrop-blur-xl border border-border/80 rounded-xl shadow-2xl overflow-hidden z-50 animate-in fade-in zoom-in-95 duration-150">
        {isSearching && suggestions.length === 0 ? (
          <div className="p-4 flex items-center justify-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="w-4 h-4 animate-spin text-primary" />
            <span>Searching anime...</span>
          </div>
        ) : suggestions.length === 0 ? (
          <div className="p-4 text-center text-xs text-muted-foreground">
            No anime found for &quot;{searchQuery}&quot;
          </div>
        ) : (
          <div className="divide-y divide-border/20">
            <div className="max-h-72 overflow-y-auto custom-scrollbar">
              {suggestions.slice(0, 5).map((anime) => {
                const image =
                  anime.images?.webp?.small_image_url ||
                  anime.images?.jpg?.small_image_url ||
                  anime.images?.webp?.image_url ||
                  "/placeholder-anime.jpg";

                return (
                  <button
                    key={anime.mal_id}
                    type="button"
                    onClick={() => {
                      navigate(`/anime/${anime.mal_id}`);
                      setShowDropdown(false);
                      setIsMobileMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-3 p-2.5 hover:bg-secondary/60 text-left transition-colors cursor-pointer group"
                  >
                    <img
                      src={image}
                      alt={anime.title}
                      className="w-8 h-11 object-cover rounded shadow-sm shrink-0 bg-muted/40"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold text-white truncate group-hover:text-primary transition-colors">
                        {formatTitle(anime)}
                      </p>
                      <div className="flex items-center gap-2 mt-0.5 text-[10px] text-muted-foreground">
                        {anime.type && <span>{anime.type}</span>}
                        {anime.year && <span>• {anime.year}</span>}
                        {anime.score && (
                          <span className="flex items-center gap-0.5 text-amber-400 font-medium">
                            <Star className="w-2.5 h-2.5 fill-amber-400" />
                            {anime.score.toFixed(1)}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={handleSearchSubmit}
              className="w-full py-2.5 px-3 bg-secondary/30 hover:bg-primary/10 text-primary text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <span>View all results for &quot;{searchQuery}&quot;</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <header
        className={`fixed top-0 left-0 right-0 z-50 pt-[env(safe-area-inset-top)] transition-colors duration-200 ${
          isScrolled || isMobileMenuOpen
            ? "bg-[#0a0a0d]/95 backdrop-blur-md border-b border-white/[0.08] shadow-lg"
            : "bg-gradient-to-b from-black/85 to-transparent"
        }`}
      >
        <div className="mx-auto max-w-[1640px] px-3 sm:px-6 lg:px-8 py-3.5">
          <div className="flex items-center justify-between gap-2 sm:gap-4">
            {/* Logo */}
            <Link to="/" className="flex items-center gap-2 group shrink-0" aria-label="AniVerse home">
              <Logo size={34} hideWordmarkOnXs />
              {tvMode && (
                <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-primary/15 text-primary border border-primary/35">
                  TV
                </span>
              )}
            </Link>

            {/* Desktop Navigation */}
            <nav
              className={`hidden md:flex items-center font-medium ${
                tvMode ? "gap-2 text-[15px]" : "gap-6 text-sm"
              }`}
            >
              <Link
                to="/"
                className={`transition-all duration-200 flex items-center gap-1.5 ${
                  tvMode ? "px-3 py-1.5 rounded-xl" : ""
                } ${
                  isActive("/")
                    ? tvMode
                      ? "bg-primary/20 text-primary font-semibold border border-primary/30"
                      : "text-primary"
                    : "text-muted-foreground hover:text-foreground hover:bg-secondary/40"
                }`}
              >
                <Home className="w-4 h-4" />
                <span>Home</span>
              </Link>
              <Link
                to="/search"
                className={`transition-all duration-200 flex items-center gap-1.5 ${
                  tvMode ? "px-3 py-1.5 rounded-xl" : ""
                } ${
                  isActive("/search") &&
                  !location.search.includes("category=movies") &&
                  !location.search.includes("type=movie")
                    ? tvMode
                      ? "bg-primary/20 text-primary font-semibold border border-primary/30"
                      : "text-primary"
                    : "text-muted-foreground hover:text-foreground hover:bg-secondary/40"
                }`}
              >
                <Compass className="w-4 h-4" />
                <span>Discover</span>
              </Link>
              <Link
                to="/search?category=movies"
                className={`transition-all duration-200 flex items-center gap-1.5 ${
                  tvMode ? "px-3 py-1.5 rounded-xl" : ""
                } ${
                  location.search.includes("category=movies") || location.search.includes("type=movie")
                    ? tvMode
                      ? "bg-primary/20 text-primary font-semibold border border-primary/30"
                      : "text-primary font-semibold"
                    : "text-muted-foreground hover:text-foreground hover:bg-secondary/40"
                }`}
              >
                <Film className="w-4 h-4" />
                <span>Movies</span>
              </Link>
              <Link
                to="/history"
                className={`transition-all duration-200 flex items-center gap-1.5 ${
                  tvMode ? "px-3 py-1.5 rounded-xl" : ""
                } ${
                  isActive("/history")
                    ? tvMode
                      ? "bg-primary/20 text-primary font-semibold border border-primary/30"
                      : "text-primary"
                    : "text-muted-foreground hover:text-foreground hover:bg-secondary/40"
                }`}
              >
                <History className="w-4 h-4" />
                <span>History</span>
              </Link>
              <Link
                to="/watchlist"
                className={`transition-all duration-200 flex items-center gap-1.5 ${
                  tvMode ? "px-3 py-1.5 rounded-xl" : ""
                } ${
                  isActive("/watchlist")
                    ? tvMode
                      ? "bg-primary/20 text-primary font-semibold border border-primary/30"
                      : "text-primary"
                    : "text-muted-foreground hover:text-foreground hover:bg-secondary/40"
                }`}
              >
                <Heart className="w-4 h-4" />
                <span>Watchlist</span>
                {watchlist.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none bg-primary/20 text-primary border border-primary/30">
                    {watchlist.length}
                  </span>
                )}
              </Link>
            </nav>

            {/* Search Input Box (Desktop) */}
            <div ref={desktopSearchRef} className="hidden sm:block flex-1 max-w-sm relative">
              <form onSubmit={handleSearchSubmit} className="relative w-full">
                <input
                  ref={desktopSearchInputRef}
                  type="text"
                  placeholder="Search anime..."
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setShowDropdown(true);
                  }}
                  onFocus={() => {
                    if (searchQuery.trim().length >= 2) setShowDropdown(true);
                  }}
                  className={`w-full bg-white/[0.06] border border-white/10 rounded-lg px-4 pl-10 text-sm focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary transition-colors text-foreground placeholder:text-muted-foreground/75 ${
                    tvMode ? "h-10 pr-10" : "h-9 pr-16"
                  }`}
                />
                <Search className={`absolute left-3.5 w-4 h-4 text-muted-foreground pointer-events-none ${tvMode ? "top-3" : "top-2.5"}`} />
                {isSearching ? (
                  <Loader2 className={`absolute right-3 w-4 h-4 text-primary animate-spin pointer-events-none ${tvMode ? "top-3" : "top-2.5"}`} />
                ) : !searchQuery && !tvMode && (
                  <kbd className="hidden lg:inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground/75 bg-black/30 border border-border/50 rounded absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                    /
                  </kbd>
                )}
              </form>

              {renderSuggestionsDropdown()}
            </div>

            {/* Action Buttons */}
            <div className="flex items-center gap-1.5 sm:gap-3">
              {/* Quick Mobile Search Toggle */}
              <button
                type="button"
                aria-label="Search anime"
                onClick={() => {
                  setIsMobileMenuOpen(true);
                  window.setTimeout(() => mobileSearchInputRef.current?.focus(), 60);
                }}
                className="sm:hidden p-2 rounded-lg text-muted-foreground hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
              >
                <Search className="w-5 h-5" />
              </button>

              {/* Switch to AniVerse Manga & Manhwa */}
              <Link
                to="/manga"
                title="Go to AniVerse Manga & Manhwa"
                className="inline-flex items-center gap-1.5 h-8 sm:h-9 px-2.5 sm:px-3 rounded-lg text-xs font-semibold text-white bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 hover:border-white/25 transition-colors select-none shrink-0"
              >
                <BookOpen className="w-3.5 h-3.5 text-primary shrink-0" />
                <span className="hidden lg:inline">Read Manga / Manhwa</span>
                <span className="lg:hidden">Manga</span>
              </Link>

              <TitleLanguageToggle />

              {/* Support Button (hidden on mobile top bar — available inside mobile drawer) */}
              {!tvMode && (
                <button
                  type="button"
                  onClick={() => setIsDonationModalOpen(true)}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white/85 bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 transition-colors cursor-pointer select-none shrink-0"
                  title="Support AniVerse — Keep it fast & ad-free!"
                >
                  <Heart className="w-3.5 h-3.5 text-primary" />
                  <span>Support</span>
                </button>
              )}

              {user ? (
                <UserMenu />
              ) : (
                <div className="hidden sm:flex items-center gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="hover:text-foreground"
                    onClick={() => openAuthModal("signin")}
                  >
                    Sign In
                  </Button>
                  <Button
                    size="sm"
                    className="bg-primary hover:bg-primary/90 text-white rounded-full px-4 shadow-md hover:shadow-primary/20 transition-all"
                    onClick={() => openAuthModal("signup")}
                  >
                    Get Started
                  </Button>
                </div>
              )}

              {/* Mobile menu toggle */}
              <button
                onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
                className="md:hidden p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary/50 focus:outline-none"
              >
                {isMobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
              </button>
            </div>
          </div>
        </div>

        {/* Mobile Navigation Drawer */}
        {isMobileMenuOpen && (
          <div className="md:hidden bg-[#0a0a0d] border-b border-white/[0.08] py-4 px-4 space-y-4 max-h-[calc(100dvh-4rem)] overflow-y-auto">
            <div ref={mobileSearchRef} className="relative w-full">
              <form onSubmit={handleSearchSubmit} className="relative w-full">
                <input
                  ref={mobileSearchInputRef}
                  type="text"
                  placeholder="Search anime..."
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setShowDropdown(true);
                  }}
                  onFocus={() => {
                    if (searchQuery.trim().length >= 2) setShowDropdown(true);
                  }}
                  className="w-full h-10 bg-white/[0.06] border border-white/10 rounded-lg px-4 pl-10 pr-8 text-base sm:text-sm focus:outline-none focus:border-primary text-foreground"
                />
                <Search className="absolute left-3.5 top-3 w-4 h-4 text-muted-foreground pointer-events-none" />
                {isSearching && (
                  <Loader2 className="absolute right-3.5 top-3 w-4 h-4 text-primary animate-spin pointer-events-none" />
                )}
              </form>

              {renderSuggestionsDropdown()}
            </div>

            <nav className="flex flex-col gap-3 font-medium">
              <Link
                to="/"
                onClick={() => setIsMobileMenuOpen(false)}
                className={`px-3 py-2 rounded-lg text-sm transition-all flex items-center gap-2.5 ${
                  isActive("/") ? "bg-primary/10 text-primary font-semibold" : "text-muted-foreground hover:bg-secondary/40 hover:text-foreground"
                }`}
              >
                <Home className="w-4 h-4" />
                <span>Home</span>
              </Link>
              <Link
                to="/search"
                onClick={() => setIsMobileMenuOpen(false)}
                className={`px-3 py-2 rounded-lg text-sm transition-all flex items-center gap-2.5 ${
                  isActive("/search") &&
                  !location.search.includes("category=movies") &&
                  !location.search.includes("type=movie")
                    ? "bg-primary/10 text-primary font-semibold"
                    : "text-muted-foreground hover:bg-secondary/40 hover:text-foreground"
                }`}
              >
                <Compass className="w-4 h-4" />
                <span>Discover</span>
              </Link>
              <Link
                to="/search?category=movies"
                onClick={() => setIsMobileMenuOpen(false)}
                className={`px-3 py-2 rounded-lg text-sm transition-all flex items-center gap-2.5 ${
                  location.search.includes("category=movies") || location.search.includes("type=movie")
                    ? "bg-primary/10 text-primary font-semibold"
                    : "text-muted-foreground hover:bg-secondary/40 hover:text-foreground"
                }`}
              >
                <Film className="w-4 h-4" />
                <span>Anime Movies</span>
              </Link>
              <Link
                to="/manga"
                onClick={() => setIsMobileMenuOpen(false)}
                className={`px-3 py-2 rounded-lg text-sm transition-all flex items-center gap-2.5 ${
                  location.pathname.startsWith("/manga")
                    ? "bg-primary/10 text-primary font-semibold"
                    : "text-muted-foreground hover:bg-secondary/40 hover:text-foreground"
                }`}
              >
                <BookOpen className="w-4 h-4" />
                <span>Manga &amp; Manhwa</span>
              </Link>
              <Link
                to="/history"
                onClick={() => setIsMobileMenuOpen(false)}
                className={`px-3 py-2 rounded-lg text-sm transition-all flex items-center gap-2.5 ${
                  isActive("/history") ? "bg-primary/10 text-primary font-semibold" : "text-muted-foreground hover:bg-secondary/40 hover:text-foreground"
                }`}
              >
                <History className="w-4 h-4" />
                <span>History</span>
              </Link>
              <Link
                to="/profile"
                onClick={() => setIsMobileMenuOpen(false)}
                className={`px-3 py-2 rounded-lg text-sm transition-all flex items-center gap-2.5 ${
                  isActive("/profile") ? "bg-primary/10 text-primary font-semibold" : "text-muted-foreground hover:bg-secondary/40 hover:text-foreground"
                }`}
              >
                <User className="w-4 h-4" />
                <span>Profile &amp; Avatar</span>
              </Link>
              {/* Title Language Selector (Mobile) */}
              <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-card/60 border border-border/40">
                <span className="text-xs font-semibold text-muted-foreground">Title Language</span>
                <TitleLanguageToggle size="sm" />
              </div>

              {/* Support AniVerse (Mobile) */}
              <button
                type="button"
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  setIsDonationModalOpen(true);
                }}
                className="w-full px-3 py-2.5 rounded-lg text-xs font-semibold text-white/90 bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <Heart className="w-4 h-4 text-primary" />
                <span>Support AniVerse</span>
              </button>

              {!((window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()) && (
                <div className="sm:hidden grid grid-cols-2 gap-2">
                  <a
                    href="/downloads/AniVerse.apk"
                    download="AniVerse.apk"
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      setIsApkModalOpen(true);
                    }}
                    className="px-3 py-2.5 rounded-lg text-xs font-semibold text-white bg-primary hover:bg-primary/90 flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Download className="w-3.5 h-3.5 shrink-0" />
                    <span>Android (APK)</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      setIsIpaModalOpen(true);
                    }}
                    className="px-3 py-2.5 rounded-lg text-xs font-semibold text-white bg-white/[0.08] hover:bg-white/[0.14] border border-white/10 flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Smartphone className="w-3.5 h-3.5 text-primary shrink-0" />
                    <span>iOS (IPA)</span>
                  </button>
                </div>
              )}

              <Link
                to="/watchlist"
                onClick={() => setIsMobileMenuOpen(false)}
                className={`px-3 py-2 rounded-lg text-sm transition-all flex items-center justify-between gap-2.5 ${
                  isActive("/watchlist") ? "bg-primary/10 text-primary font-semibold" : "text-muted-foreground hover:bg-secondary/40 hover:text-foreground"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Heart className="w-4 h-4" />
                  <span>Watchlist</span>
                </span>
                {watchlist.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none bg-primary/20 text-primary border border-primary/30">
                    {watchlist.length}
                  </span>
                )}
              </Link>

              {!user && (
                <div className="pt-2 flex flex-col gap-2">
                  <Button
                    variant="outline"
                    className="w-full border-border/60 hover:bg-secondary text-foreground"
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      openAuthModal("signin");
                    }}
                  >
                    <LogIn className="w-4 h-4 mr-2" /> Sign In
                  </Button>
                  <Button
                    className="w-full bg-primary hover:bg-primary/95 text-white"
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      openAuthModal("signup");
                    }}
                  >
                    Get Started
                  </Button>
                </div>
              )}
            </nav>
          </div>
        )}
      </header>

      {/* Auth Modal overlay */}
      <AuthModal isOpen={isAuthModalOpen} onClose={() => setIsAuthModalOpen(false)} defaultTab={authDefaultTab} />

      {/* Support / Donation Modal overlay */}
      <DonationModal isOpen={isDonationModalOpen} onClose={() => setIsDonationModalOpen(false)} />

      {/* Android APK Install Guide Modal */}
      <ApkDownloadModal isOpen={isApkModalOpen} onClose={() => setIsApkModalOpen(false)} />

      {/* iOS IPA / PWA Install Guide Modal */}
      <IpaDownloadModal isOpen={isIpaModalOpen} onClose={() => setIsIpaModalOpen(false)} />
    </>
  );
}

export default Navbar;

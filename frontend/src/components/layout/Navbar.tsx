import { useState, useEffect, useRef } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useWatchlist } from "@/hooks/useWatchHistory";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Search,
  Heart,
  LogIn,
  LogOut,
  X,
  History,
  Star,
  ArrowRight,
  ArrowLeft,
  Loader2,
  Film,
  Home,
  Compass,
  User,
  Download,
  BookOpen,
  Smartphone,
  Clock,
  ShieldAlert,
  MoreHorizontal,
  Monitor,
  Tv,
} from "lucide-react";
import { Logo } from "@/components/shared/Logo";
import { TitleLanguageToggle } from "@/components/shared/TitleLanguageToggle";
import { useTitleLanguage } from "@/contexts/TitleLanguageContext";
import { useLayout } from "@/contexts/LayoutContext";
import { UserMenu } from "../auth/UserMenu";
import { AuthModal } from "../auth/AuthModal";
import { DonationModal } from "@/components/shared/DonationModal";
import { ApkDownloadModal } from "@/components/shared/ApkDownloadModal";
import { IpaDownloadModal } from "@/components/shared/IpaDownloadModal";
import { InstallAppModal, usePwaInstall } from "@/components/shared/InstallAppModal";
import { animeApi } from "@/lib/api";
import { animeDetailPath } from "@/lib/animeRoutes";
import type { Anime } from "@/types";

const RECENT_SEARCHES_KEY = "aniverse:recent-searches";
const MAX_RECENT_SEARCHES = 8;

function loadRecentSearches(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((s): s is string => typeof s === "string" && s.trim().length > 0).slice(0, MAX_RECENT_SEARCHES) : [];
  } catch {
    return [];
  }
}

function saveRecentSearches(items: string[]) {
  try {
    localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(items.slice(0, MAX_RECENT_SEARCHES)));
  } catch {
    // ignore storage errors
  }
}

export function Navbar() {
  const { user, signOut, displayName, avatarUrl, isAdmin } = useAuth();
  const { watchlist } = useWatchlist();
  const { formatTitle } = useTitleLanguage();
  const { tvMode, toggleTvMode } = useLayout();
  const { canPromptNative, isInstalled, triggerNativeInstall } = usePwaInstall();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchQuery, setSearchQuery] = useState("");
  const [isScrolled, setIsScrolled] = useState(false);
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);
  const [isMobileProfileOpen, setIsMobileProfileOpen] = useState(false);
  const [isDesktopToolsOpen, setIsDesktopToolsOpen] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>(() => loadRecentSearches());
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isDonationModalOpen, setIsDonationModalOpen] = useState(false);
  const [isApkModalOpen, setIsApkModalOpen] = useState(false);
  const [isIpaModalOpen, setIsIpaModalOpen] = useState(false);
  const [isPcPwaModalOpen, setIsPcPwaModalOpen] = useState(false);
  const [authDefaultTab, setAuthDefaultTab] = useState<"signin" | "signup">("signin");

  // Search autocomplete / suggestions state
  const [suggestions, setSuggestions] = useState<Anime[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const desktopSearchRef = useRef<HTMLDivElement>(null);
  const desktopSearchInputRef = useRef<HTMLInputElement>(null);
  const desktopToolsRef = useRef<HTMLDivElement>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);

  const isNativeApp = Boolean(
    (window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()
  );

  const userName = displayName || user?.email || "Account";
  const userInitials =
    userName
      .split(" ")
      .map((n: string) => n[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "U";

  const addRecentSearch = (term: string) => {
    const clean = term.trim();
    if (!clean) return;
    setRecentSearches((prev) => {
      const next = [clean, ...prev.filter((q) => q.toLowerCase() !== clean.toLowerCase())].slice(0, MAX_RECENT_SEARCHES);
      saveRecentSearches(next);
      return next;
    });
  };

  const removeRecentSearch = (term: string) => {
    setRecentSearches((prev) => {
      const next = prev.filter((q) => q !== term);
      saveRecentSearches(next);
      return next;
    });
  };

  const clearRecentSearches = () => {
    setRecentSearches([]);
    saveRecentSearches([]);
  };

  useEffect(() => {
    let lastScrolled = window.scrollY > 10;
    setIsScrolled(lastScrolled);
    const handleScroll = () => {
      const next = window.scrollY > 10;
      if (next !== lastScrolled) {
        lastScrolled = next;
        setIsScrolled(next);
      }
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  // Lock body scroll when mobile search overlay or profile drawer is open
  useEffect(() => {
    if (isMobileSearchOpen || isMobileProfileOpen) {
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = prevOverflow;
      };
    }
  }, [isMobileSearchOpen, isMobileProfileOpen]);

  // Auto-focus mobile search input when overlay opens
  useEffect(() => {
    if (isMobileSearchOpen) {
      const timer = window.setTimeout(() => {
        mobileSearchInputRef.current?.focus();
      }, 40);
      return () => window.clearTimeout(timer);
    }
  }, [isMobileSearchOpen]);

  // Close overlays on route change
  useEffect(() => {
    setIsMobileSearchOpen(false);
    setIsMobileProfileOpen(false);
    setIsDesktopToolsOpen(false);
  }, [location.pathname, location.search]);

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

  // Debounced live search suggestions fetcher (triggers from the very first letter)
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 1) {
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
            const list = res.data || [];
            const qLower = trimmed.toLowerCase();
            // Boost titles that start with the typed prefix so typing "a" shows "Attack on Titan", etc. first
            const ranked = [...list].sort((a, b) => {
              const aPrimary = formatTitle(a).toLowerCase();
              const bPrimary = formatTitle(b).toLowerCase();
              const aRaw = (a.title || "").toLowerCase();
              const bRaw = (b.title || "").toLowerCase();
              const aStarts = aPrimary.startsWith(qLower) || aRaw.startsWith(qLower) ? 1 : 0;
              const bStarts = bPrimary.startsWith(qLower) || bRaw.startsWith(qLower) ? 1 : 0;
              if (aStarts !== bStarts) return bStarts - aStarts;
              return 0;
            });
            setSuggestions(ranked);
            setIsSearching(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setSuggestions([]);
            setIsSearching(false);
          }
        });
    }, 200);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery, formatTitle]);

  // Dismiss suggestions dropdown / overlays when clicking outside or pressing Escape
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      const insideDesktop = desktopSearchRef.current?.contains(target);
      if (!insideDesktop) {
        setShowDropdown(false);
      }
      if (!desktopToolsRef.current?.contains(target)) {
        setIsDesktopToolsOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowDropdown(false);
        setIsMobileSearchOpen(false);
        setIsMobileProfileOpen(false);
        setIsDesktopToolsOpen(false);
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
    const trimmed = searchQuery.trim();
    if (trimmed) {
      addRecentSearch(trimmed);
      setShowDropdown(false);
      setIsMobileSearchOpen(false);
      navigate(`/search?q=${encodeURIComponent(trimmed)}`);
    }
  };

  const handleMobileSignOut = async () => {
    try {
      setIsMobileProfileOpen(false);
      await signOut();
      navigate("/");
    } catch (err) {
      console.error("Failed to sign out:", err);
    }
  };

  const openAuthModal = (tab: "signin" | "signup") => {
    setAuthDefaultTab(tab);
    setIsAuthModalOpen(true);
  };

  const handleInstallPcApp = async () => {
    setIsDesktopToolsOpen(false);
    if (canPromptNative) {
      const outcome = await triggerNativeInstall();
      if (outcome === "accepted") return;
    }
    setIsPcPwaModalOpen(true);
  };

  const isActive = (path: string) => location.pathname === path;

  // Render desktop suggestion popup overlay
  const renderSuggestionsDropdown = () => {
    if (!showDropdown || searchQuery.trim().length < 1) return null;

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
            <div className="max-h-80 overflow-y-auto custom-scrollbar">
              {suggestions.slice(0, 8).map((anime) => {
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
                      addRecentSearch(formatTitle(anime));
                      navigate(animeDetailPath(anime.mal_id, anime.title_english || anime.title));
                      setShowDropdown(false);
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
          isScrolled
            ? "bg-[#0a0a0d]/[0.97] border-b border-white/[0.08] shadow-lg"
            : "bg-gradient-to-b from-black/85 to-transparent"
        }`}
      >
        <div className="mx-auto max-w-[1640px] px-4 sm:px-6 lg:px-8 py-3.5">
          <div className="flex items-center justify-between gap-3 sm:gap-4">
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
            <div ref={desktopSearchRef} className="hidden md:block flex-1 max-w-sm relative">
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
                    if (searchQuery.trim().length >= 1) setShowDropdown(true);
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
            <div className="flex items-center gap-2 sm:gap-3">
              {/* Mobile Top Header Actions: ONLY Search icon + Profile Avatar */}
              <button
                type="button"
                aria-label="Search anime"
                onClick={() => {
                  setIsMobileProfileOpen(false);
                  setIsMobileSearchOpen(true);
                }}
                className="md:hidden w-9 h-9 rounded-full flex items-center justify-center text-white/85 hover:text-white hover:bg-white/[0.08] active:scale-95 transition-all cursor-pointer"
              >
                <Search className="w-5 h-5" />
              </button>

              <button
                type="button"
                aria-label="Open profile menu"
                onClick={() => {
                  setIsMobileSearchOpen(false);
                  setIsMobileProfileOpen(true);
                }}
                className="md:hidden rounded-full p-0.5 border border-white/15 hover:border-primary active:scale-95 transition-all cursor-pointer focus:outline-none"
              >
                {user ? (
                  <Avatar className="w-8 h-8">
                    <AvatarImage src={avatarUrl} alt={userName} className="object-cover" />
                    <AvatarFallback className="bg-primary/20 text-primary font-bold text-xs">
                      {userInitials}
                    </AvatarFallback>
                  </Avatar>
                ) : (
                  <span className="w-8 h-8 rounded-full bg-white/[0.08] flex items-center justify-center text-white/85">
                    <User className="w-4 h-4" />
                  </span>
                )}
              </button>

              {/* Desktop-only Actions — clean Netflix-style header with tools tucked inside '...' menu */}
              <div ref={desktopToolsRef} className="hidden md:block relative">
                <button
                  type="button"
                  aria-label="More tools and settings"
                  aria-expanded={isDesktopToolsOpen}
                  onClick={() => setIsDesktopToolsOpen((v) => !v)}
                  title="Tools & Settings"
                  className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                    isDesktopToolsOpen
                      ? "bg-white/15 text-white"
                      : "text-white/80 hover:text-white hover:bg-white/[0.08]"
                  }`}
                >
                  <MoreHorizontal className="w-5 h-5" />
                </button>

                {isDesktopToolsOpen && (
                  <div className="absolute right-0 top-full mt-2 w-64 rounded-2xl bg-[#16171d] border border-white/10 shadow-2xl p-2 z-50 animate-in fade-in zoom-in-95 duration-150">
                    <div className="px-2.5 pt-1.5 pb-2 border-b border-white/[0.08] mb-1.5">
                      <p className="text-[11px] font-semibold text-white/45 uppercase tracking-wider">
                        AniVerse Tools
                      </p>
                    </div>

                    {/* Title Language EN / JP */}
                    <div className="flex items-center justify-between px-2.5 py-2 rounded-xl hover:bg-white/[0.05] transition-colors">
                      <span className="text-xs font-medium text-white/90">Title Language</span>
                      <TitleLanguageToggle size="sm" />
                    </div>

                    {/* Manga & Manhwa */}
                    <Link
                      to="/manga"
                      onClick={() => setIsDesktopToolsOpen(false)}
                      className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium text-white/90 hover:text-white hover:bg-white/[0.07] transition-colors"
                    >
                      <BookOpen className="w-4 h-4 text-primary shrink-0" />
                      <span>Read Manga &amp; Manhwa</span>
                    </Link>

                    {/* TV Mode Layout */}
                    <button
                      type="button"
                      onClick={() => {
                        toggleTvMode();
                        setIsDesktopToolsOpen(false);
                      }}
                      className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-medium text-white/90 hover:text-white hover:bg-white/[0.07] transition-colors cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5">
                        <Tv className="w-4 h-4 text-white/65 shrink-0" />
                        <span>TV Mode Layout</span>
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          tvMode
                            ? "bg-primary/25 text-primary border border-primary/40"
                            : "bg-white/[0.07] text-white/55"
                        }`}
                      >
                        {tvMode ? "ON" : "OFF"}
                      </span>
                    </button>

                    <div className="my-1.5 border-t border-white/[0.08]" />

                    {/* Install PC / Mac Desktop App (PWA) */}
                    {!isNativeApp && !isInstalled && (
                      <button
                        type="button"
                        onClick={handleInstallPcApp}
                        className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium text-white/90 hover:text-white hover:bg-white/[0.07] transition-colors cursor-pointer"
                      >
                        <Monitor className="w-4 h-4 text-white/70 shrink-0" />
                        <span>Install PC / Mac App</span>
                      </button>
                    )}

                    {/* All Downloads (PC / Android / TV / iOS) */}
                    {!isNativeApp && (
                      <Link
                        to="/downloads"
                        onClick={() => setIsDesktopToolsOpen(false)}
                        className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium text-white/90 hover:text-white hover:bg-white/[0.07] transition-colors"
                      >
                        <Download className="w-4 h-4 text-white/70 shrink-0" />
                        <span>Download Apps (APK / TV / iOS)</span>
                      </Link>
                    )}

                    {/* Support AniVerse */}
                    {!tvMode && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsDesktopToolsOpen(false);
                          setIsDonationModalOpen(true);
                        }}
                        className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium text-white/90 hover:text-white hover:bg-white/[0.07] transition-colors cursor-pointer"
                      >
                        <Heart className="w-4 h-4 text-primary shrink-0" />
                        <span>Support AniVerse</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="hidden md:block">
                {user ? (
                  <UserMenu />
                ) : (
                  <div className="flex items-center gap-2">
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
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Dedicated Full-Screen Mobile Search Overlay */}
      {isMobileSearchOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Search anime"
          className="md:hidden fixed inset-0 z-[70] bg-black/95 backdrop-blur-md flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] animate-in fade-in duration-150"
        >
          {/* Top Search Bar Row */}
          <div className="flex items-center gap-2 px-3 py-3 border-b border-white/10 shrink-0">
            <button
              type="button"
              aria-label="Close search"
              onClick={() => setIsMobileSearchOpen(false)}
              className="w-10 h-10 rounded-full flex items-center justify-center text-white/85 hover:text-white hover:bg-white/10 active:scale-95 transition-all shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>

            <form onSubmit={handleSearchSubmit} className="relative flex-1">
              <input
                ref={mobileSearchInputRef}
                type="text"
                inputMode="search"
                enterKeyHint="search"
                placeholder="Search anime..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full h-11 bg-white/[0.08] border border-white/15 rounded-xl pl-10 pr-10 text-base text-white placeholder:text-white/45 focus:outline-none focus:border-primary/80 transition-colors"
              />
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-white/50 pointer-events-none" />
              {searchQuery ? (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    setSearchQuery("");
                    mobileSearchInputRef.current?.focus();
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full flex items-center justify-center text-white/60 hover:text-white hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              ) : isSearching ? (
                <Loader2 className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-primary animate-spin pointer-events-none" />
              ) : null}
            </form>
          </div>

          {/* Scrollable Search Results / Recent Searches Body */}
          <div className="flex-1 overflow-y-auto px-4 py-3">
            {searchQuery.trim().length >= 1 ? (
              isSearching && suggestions.length === 0 ? (
                <div className="py-16 flex flex-col items-center justify-center gap-3 text-sm text-white/60">
                  <Loader2 className="w-6 h-6 animate-spin text-primary" />
                  <span>Searching anime...</span>
                </div>
              ) : suggestions.length === 0 ? (
                <div className="py-16 text-center space-y-2">
                  <p className="text-sm font-medium text-white/80">
                    No results for &quot;{searchQuery}&quot;
                  </p>
                  <p className="text-xs text-white/45">
                    Try a different title, English name, or romaji spelling.
                  </p>
                </div>
              ) : (
                <div className="space-y-1">
                  {suggestions.slice(0, 12).map((anime) => {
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
                          addRecentSearch(formatTitle(anime));
                          setIsMobileSearchOpen(false);
                          navigate(animeDetailPath(anime.mal_id, anime.title_english || anime.title));
                        }}
                        className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-white/[0.07] active:bg-white/[0.1] text-left transition-colors cursor-pointer"
                      >
                        <img
                          src={image}
                          alt={anime.title}
                          className="w-11 h-16 object-cover rounded-lg shrink-0 bg-white/5"
                        />
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-white line-clamp-2 leading-snug">
                            {formatTitle(anime)}
                          </p>
                          <div className="flex items-center gap-2 mt-1 text-xs text-white/55">
                            {anime.type && <span>{anime.type}</span>}
                            {anime.year && <span>• {anime.year}</span>}
                            {anime.score && (
                              <span className="flex items-center gap-0.5 text-amber-400 font-medium">
                                <Star className="w-3 h-3 fill-amber-400" />
                                {anime.score.toFixed(1)}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={handleSearchSubmit}
                    className="w-full mt-2 py-3 px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-primary text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <span>See all results for &quot;{searchQuery.trim()}&quot;</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              )
            ) : recentSearches.length > 0 ? (
              <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-white/45">
                    Recent Searches
                  </span>
                  <button
                    type="button"
                    onClick={clearRecentSearches}
                    className="text-xs font-medium text-white/50 hover:text-white transition-colors cursor-pointer"
                  >
                    Clear all
                  </button>
                </div>
                <div className="divide-y divide-white/[0.06]">
                  {recentSearches.map((term) => (
                    <div key={term} className="flex items-center justify-between gap-2 py-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery(term);
                          mobileSearchInputRef.current?.focus();
                        }}
                        className="flex-1 flex items-center gap-3 text-left text-sm text-white/85 hover:text-white min-w-0 cursor-pointer"
                      >
                        <Clock className="w-4 h-4 text-white/40 shrink-0" />
                        <span className="truncate">{term}</span>
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove ${term} from recent searches`}
                        onClick={() => removeRecentSearch(term)}
                        className="p-1.5 rounded-full text-white/40 hover:text-white hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="py-16 text-center space-y-2">
                <Search className="w-8 h-8 text-white/25 mx-auto" />
                <p className="text-sm text-white/65">Search for any anime title</p>
                <p className="text-xs text-white/40">Results update live as you type</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Dedicated Mobile Profile / Menu Slide-Over Drawer (secondary/utility items only) */}
      {isMobileProfileOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Profile and settings menu"
          className="md:hidden fixed inset-0 z-[70] flex justify-end bg-black/70 backdrop-blur-sm animate-in fade-in duration-150"
          onClick={() => setIsMobileProfileOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-[min(320px,86vw)] h-full bg-[#0e0e13] border-l border-white/10 flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] shadow-2xl animate-in slide-in-from-right duration-200"
          >
            {/* Drawer Header */}
            <div className="flex items-center justify-between gap-3 px-4 py-4 border-b border-white/10">
              <div className="flex items-center gap-3 min-w-0">
                {user ? (
                  <Avatar className="w-10 h-10 shrink-0 ring-1 ring-white/15">
                    <AvatarImage src={avatarUrl} alt={userName} className="object-cover" />
                    <AvatarFallback className="bg-primary/20 text-primary font-bold text-sm">
                      {userInitials}
                    </AvatarFallback>
                  </Avatar>
                ) : (
                  <div className="w-10 h-10 rounded-full bg-white/[0.08] border border-white/10 flex items-center justify-center text-white/75 shrink-0">
                    <User className="w-5 h-5" />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white truncate">
                    {user ? userName : "Guest"}
                  </p>
                  <p className="text-[11px] text-white/50 truncate">
                    {user ? user.email : "Sign in to sync progress"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close menu"
                onClick={() => setIsMobileProfileOpen(false)}
                className="w-9 h-9 rounded-full flex items-center justify-center text-white/65 hover:text-white hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Drawer Body — Secondary & Utility Items Only */}
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
              {!user && (
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full border-white/15 bg-white/[0.04] hover:bg-white/[0.1] text-white"
                    onClick={() => {
                      setIsMobileProfileOpen(false);
                      openAuthModal("signin");
                    }}
                  >
                    <LogIn className="w-3.5 h-3.5 mr-1.5" />
                    Sign In
                  </Button>
                  <Button
                    size="sm"
                    className="w-full bg-primary hover:bg-primary/90 text-white"
                    onClick={() => {
                      setIsMobileProfileOpen(false);
                      openAuthModal("signup");
                    }}
                  >
                    Get Started
                  </Button>
                </div>
              )}

              <div className="space-y-1">
                {user && (
                  <Link
                    to="/profile"
                    onClick={() => setIsMobileProfileOpen(false)}
                    className={`px-3 py-2.5 rounded-xl text-sm font-medium transition-colors flex items-center gap-3 ${
                      isActive("/profile")
                        ? "bg-primary/15 text-primary"
                        : "text-white/85 hover:bg-white/[0.06] hover:text-white"
                    }`}
                  >
                    <User className="w-4 h-4 text-primary shrink-0" />
                    <span>Profile &amp; Avatar</span>
                  </Link>
                )}

                {isAdmin && (
                  <Link
                    to="/admin"
                    onClick={() => setIsMobileProfileOpen(false)}
                    className={`px-3 py-2.5 rounded-xl text-sm font-medium transition-colors flex items-center gap-3 ${
                      isActive("/admin")
                        ? "bg-amber-500/20 text-amber-300"
                        : "text-amber-400 hover:bg-amber-500/10"
                    }`}
                  >
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>Admin Dashboard</span>
                  </Link>
                )}

                <Link
                  to="/history"
                  onClick={() => setIsMobileProfileOpen(false)}
                  className={`px-3 py-2.5 rounded-xl text-sm font-medium transition-colors flex items-center gap-3 ${
                    isActive("/history")
                      ? "bg-primary/15 text-primary"
                      : "text-white/85 hover:bg-white/[0.06] hover:text-white"
                  }`}
                >
                  <History className="w-4 h-4 text-white/60 shrink-0" />
                  <span>History</span>
                </Link>
              </div>

              {/* Title Language Toggle */}
              <div className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-white/[0.04] border border-white/[0.08]">
                <span className="text-xs font-medium text-white/75">Title Language</span>
                <TitleLanguageToggle size="sm" />
              </div>

              {/* Support AniVerse */}
              <button
                type="button"
                onClick={() => {
                  setIsMobileProfileOpen(false);
                  setIsDonationModalOpen(true);
                }}
                className="w-full px-3 py-2.5 rounded-xl text-sm font-medium text-white/85 bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] flex items-center gap-3 cursor-pointer transition-colors"
              >
                <Heart className="w-4 h-4 text-primary shrink-0" />
                <span>Support AniVerse</span>
              </button>

              {/* App Downloads (Subtle secondary styling) */}
              {!isNativeApp && (
                <div className="pt-2 border-t border-white/[0.08] space-y-2.5">
                  <span className="block px-1 text-[11px] font-semibold uppercase tracking-wider text-white/40">
                    Get the App
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <a
                      href="/downloads/AniVerse.apk"
                      download="AniVerse.apk"
                      onClick={() => {
                        setIsMobileProfileOpen(false);
                        setIsApkModalOpen(true);
                      }}
                      className="px-3 py-2.5 rounded-xl text-xs font-medium text-white/85 bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Download className="w-3.5 h-3.5 text-white/70 shrink-0" />
                      <span>Android (APK)</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileProfileOpen(false);
                        setIsIpaModalOpen(true);
                      }}
                      className="px-3 py-2.5 rounded-xl text-xs font-medium text-white/85 bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Smartphone className="w-3.5 h-3.5 text-white/70 shrink-0" />
                      <span>iOS (IPA)</span>
                    </button>
                  </div>
                  <Link
                    to="/downloads"
                    onClick={() => setIsMobileProfileOpen(false)}
                    className="flex items-center justify-between px-3 py-2 rounded-lg text-xs text-white/55 hover:text-white/90 hover:bg-white/[0.04] transition-colors"
                  >
                    <span>All Downloads &amp; TV App</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              )}
            </div>

            {/* Footer Sign Out */}
            {user && (
              <div className="px-4 py-3 border-t border-white/10">
                <button
                  type="button"
                  onClick={handleMobileSignOut}
                  className="w-full px-3 py-2.5 rounded-xl text-sm font-medium text-red-400 hover:bg-red-500/10 flex items-center gap-3 transition-colors cursor-pointer"
                >
                  <LogOut className="w-4 h-4 shrink-0" />
                  <span>Sign Out</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Auth Modal overlay */}
      <AuthModal isOpen={isAuthModalOpen} onClose={() => setIsAuthModalOpen(false)} defaultTab={authDefaultTab} />

      {/* Support / Donation Modal overlay */}
      <DonationModal isOpen={isDonationModalOpen} onClose={() => setIsDonationModalOpen(false)} />

      {/* Android APK Install Guide Modal */}
      <ApkDownloadModal isOpen={isApkModalOpen} onClose={() => setIsApkModalOpen(false)} />

      {/* iOS IPA / PWA Install Guide Modal */}
      <IpaDownloadModal isOpen={isIpaModalOpen} onClose={() => setIsIpaModalOpen(false)} />

      {/* PC / Mac Desktop PWA Install Modal */}
      <InstallAppModal
        isOpen={isPcPwaModalOpen}
        onClose={() => setIsPcPwaModalOpen(false)}
        defaultPlatform="desktop"
      />
    </>
  );
}

export default Navbar;

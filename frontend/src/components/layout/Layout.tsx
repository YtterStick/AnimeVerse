import { useState, useEffect } from "react";
import { Outlet, Link, useLocation } from "react-router-dom";
import { ArrowUp, Home, Compass, Film, Heart, BookOpen } from "lucide-react";
import { Navbar } from "./Navbar";
import { Footer } from "./Footer";
import { useWatchlist } from "@/hooks/useWatchHistory";

export function Layout() {
  const location = useLocation();
  const { watchlist } = useWatchlist();
  const [showBackToTop, setShowBackToTop] = useState(false);

  useEffect(() => {
    let lastShow = window.scrollY > 520;
    setShowBackToTop(lastShow);
    const onScroll = () => {
      const next = window.scrollY > 520;
      if (next !== lastShow) {
        lastShow = next;
        setShowBackToTop(next);
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const isMovies =
    location.search.includes("category=movies") || location.search.includes("type=movie");
  const isHome = location.pathname === "/";
  const isDiscover = location.pathname === "/search" && !isMovies;
  const isManga = location.pathname.startsWith("/manga");
  const isWatchlist = location.pathname === "/watchlist";

  return (
    <div className="min-h-dvh flex flex-col bg-background text-foreground">
      {/* Navigation Header */}
      <Navbar />

      {/* Main Page Content (with iPhone safe-area + bottom tab clearance on mobile) */}
      <main className="flex-1 flex flex-col pt-[calc(68px+env(safe-area-inset-top))] sm:pt-[calc(72px+env(safe-area-inset-top))] pb-16 md:pb-0">
        <Outlet />
      </main>

      {/* Footer Section */}
      <div className="pb-16 md:pb-0">
        <Footer />
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[#0a0a0d]/95 border-t border-white/[0.08] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5 h-14">
          <Link
            to="/"
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
              isHome ? "text-white font-semibold" : "text-muted-foreground"
            }`}
          >
            <Home className={`w-4 h-4 ${isHome ? "text-primary" : ""}`} />
            <span>Home</span>
          </Link>
          <Link
            to="/search"
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
              isDiscover ? "text-white font-semibold" : "text-muted-foreground"
            }`}
          >
            <Compass className={`w-4 h-4 ${isDiscover ? "text-primary" : ""}`} />
            <span>Discover</span>
          </Link>
          <Link
            to="/search?category=movies"
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
              isMovies ? "text-white font-semibold" : "text-muted-foreground"
            }`}
          >
            <Film className={`w-4 h-4 ${isMovies ? "text-primary" : ""}`} />
            <span>Movies</span>
          </Link>
          <Link
            to="/manga"
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
              isManga ? "text-white font-semibold" : "text-muted-foreground"
            }`}
          >
            <BookOpen className={`w-4 h-4 ${isManga ? "text-primary" : ""}`} />
            <span>Manga</span>
          </Link>
          <Link
            to="/watchlist"
            className={`relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
              isWatchlist ? "text-white font-semibold" : "text-muted-foreground"
            }`}
          >
            <span className="relative">
              <Heart className={`w-4 h-4 ${isWatchlist ? "text-primary" : ""}`} />
              {watchlist.length > 0 && (
                <span className="absolute -top-1 -right-2 min-w-[14px] h-[14px] px-1 rounded-full bg-primary text-[9px] font-bold text-white flex items-center justify-center tabular-nums">
                  {watchlist.length > 99 ? "99+" : watchlist.length}
                </span>
              )}
            </span>
            <span>Watchlist</span>
          </Link>
        </div>
      </nav>

      {/* Floating Back-to-Top Button */}
      {showBackToTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          aria-label="Back to top"
          title="Back to top"
          className="fixed bottom-20 right-4 md:bottom-6 md:right-6 z-40 w-10 h-10 rounded-full bg-[#16161d] hover:bg-primary border border-white/15 hover:border-primary text-foreground hover:text-white shadow-lg flex items-center justify-center transition-colors cursor-pointer"
        >
          <ArrowUp className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}

export default Layout;

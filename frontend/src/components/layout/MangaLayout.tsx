import { useEffect, useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { ArrowUp, Home, Compass, BookOpen, Bookmark, Tv } from "lucide-react";
import { MangaNavbar } from "./MangaNavbar";
import { Footer } from "./Footer";
import { getMangaLibrary, subscribeMangaStorage } from "@/lib/mangaStorage";

export function MangaLayout() {
  const location = useLocation();
  const [libraryCount, setLibraryCount] = useState(() => getMangaLibrary().length);
  const [showBackToTop, setShowBackToTop] = useState(false);

  useEffect(() => {
    return subscribeMangaStorage(() => {
      setLibraryCount(getMangaLibrary().length);
    });
  }, []);

  useEffect(() => {
    const onScroll = () => setShowBackToTop(window.scrollY > 520);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const isReaderRoute = /^\/manga\/\d+\/read\//.test(location.pathname);

  if (isReaderRoute) {
    return <Outlet />;
  }

  const isMangaHome = location.pathname === "/manga";
  const isManhwa =
    location.pathname === "/manga/browse" && location.search.includes("category=manhwa");
  const isBrowse = location.pathname === "/manga/browse" && !isManhwa;
  const isLibrary = location.pathname === "/manga/library";

  return (
    <div className="min-h-dvh flex flex-col bg-background text-foreground">
      <MangaNavbar />

      <main className="flex-1 flex flex-col pt-[68px] sm:pt-[72px] pb-16 md:pb-0">
        <Outlet />
      </main>

      <div className="pb-16 md:pb-0">
        <Footer />
      </div>

      {/* Dedicated Manga Mobile Bottom Navigation */}
      <nav
        aria-label="Manga mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[#0a0a0d]/95 border-t border-white/[0.08] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5 h-14">
          <Link
            to="/manga"
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
              isMangaHome ? "text-white font-semibold" : "text-muted-foreground"
            }`}
          >
            <Home className={`w-4 h-4 ${isMangaHome ? "text-primary" : ""}`} />
            <span>Home</span>
          </Link>
          <Link
            to="/manga/browse"
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
              isBrowse ? "text-white font-semibold" : "text-muted-foreground"
            }`}
          >
            <Compass className={`w-4 h-4 ${isBrowse ? "text-primary" : ""}`} />
            <span>Browse</span>
          </Link>
          <Link
            to="/manga/browse?category=manhwa"
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
              isManhwa ? "text-white font-semibold" : "text-muted-foreground"
            }`}
          >
            <BookOpen className={`w-4 h-4 ${isManhwa ? "text-primary" : ""}`} />
            <span>Manhwa</span>
          </Link>
          <Link
            to="/manga/library"
            className={`relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
              isLibrary ? "text-white font-semibold" : "text-muted-foreground"
            }`}
          >
            <span className="relative">
              <Bookmark className={`w-4 h-4 ${isLibrary ? "text-primary" : ""}`} />
              {libraryCount > 0 && (
                <span className="absolute -top-1 -right-2 min-w-[14px] h-[14px] px-1 rounded-full bg-primary text-[9px] font-bold text-white flex items-center justify-center tabular-nums">
                  {libraryCount > 99 ? "99+" : libraryCount}
                </span>
              )}
            </span>
            <span>Library</span>
          </Link>
          <Link
            to="/"
            className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-muted-foreground hover:text-white transition-colors"
          >
            <Tv className="w-4 h-4" />
            <span>Anime</span>
          </Link>
        </div>
      </nav>

      {showBackToTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          aria-label="Back to top"
          title="Back to top"
          className="fixed bottom-20 md:bottom-6 right-4 z-40 w-10 h-10 rounded-full bg-card/90 border border-white/15 text-foreground hover:bg-primary hover:text-white hover:border-primary shadow-lg flex items-center justify-center transition-colors cursor-pointer"
        >
          <ArrowUp className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}

export default MangaLayout;

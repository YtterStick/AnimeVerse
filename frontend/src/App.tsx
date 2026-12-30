import { lazy, Suspense, useEffect } from "react";
import { BrowserRouter, Routes, Route, useLocation, useNavigate } from "react-router-dom";
import { Capacitor } from "@capacitor/core";
import { ScrollToTop } from "@/components/shared/ScrollToTop";
import { AppUpdatePrompt } from "@/components/shared/AppUpdatePrompt";
import { Layout } from "@/components/layout/Layout";
import { MangaLayout } from "@/components/layout/MangaLayout";
import { HomePage } from "@/pages/HomePage";

// ─── Lazy-loaded routes ──────────────────────────────────────────────────────
// These pages (especially WatchPage with the heavy Vidstack player) are only
// loaded when the user navigates to them, cutting the initial homepage bundle
// from ~1,055 kB down to ~250 kB.
const AnimePage = lazy(() => import("@/pages/AnimePage"));
const SearchPage = lazy(() => import("@/pages/SearchPage"));
const MangaHomePage = lazy(() => import("@/pages/MangaHomePage"));
const MangaPage = lazy(() => import("@/pages/MangaPage"));
const MangaLibraryPage = lazy(() => import("@/pages/MangaLibraryPage"));
const MangaDetailPage = lazy(() => import("@/pages/MangaDetailPage"));
const MangaReaderPage = lazy(() => import("@/pages/MangaReaderPage"));
const WatchPage = lazy(() => import("@/pages/WatchPage"));
const WatchlistPage = lazy(() => import("@/pages/WatchlistPage"));
const HistoryPage = lazy(() => import("@/pages/HistoryPage"));
const TermsPage = lazy(() => import("@/pages/TermsPage"));
const PrivacyPage = lazy(() => import("@/pages/PrivacyPage"));
const ProfilePage = lazy(() => import("@/pages/ProfilePage"));
const AdminPage = lazy(() => import("@/pages/AdminPage"));
const AuthCallbackPage = lazy(() => import("@/pages/AuthCallbackPage"));
const DownloadsPage = lazy(() => import("@/pages/DownloadsPage"));
const NotFoundPage = lazy(() => import("@/pages/NotFoundPage"));

// Dedicated 10-foot AniVerse TV Shell (Google TV / Android TV / Fire TV)
const TvLayout = lazy(() => import("@/components/tv/TvLayout"));
const TvHomePage = lazy(() => import("@/pages/tv/TvHomePage"));
const TvAnimePage = lazy(() => import("@/pages/tv/TvAnimePage"));
const TvSearchPage = lazy(() => import("@/pages/tv/TvSearchPage"));
const TvCollectionPage = lazy(() => import("@/pages/tv/TvCollectionPage"));
const TvWatchPage = lazy(() => import("@/pages/tv/TvWatchPage"));

// Minimal loading fallback – matches the dark theme
function PageLoader() {
  return (
    <div className="flex items-center justify-center min-h-[60vh]">
      <div className="w-8 h-8 border-3 border-primary border-t-transparent rounded-full animate-spin" />
    </div>
  );
}

// Guarantees native Android always returns to normal portrait mode on any page outside /watch
// (skipped on Android TV / Google TV and inside /tv routes).
function NativeOrientationGuard() {
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    const bridge = (
      window as Window & {
        AniVerseNative?: { exitFullscreenPortrait?: () => void; isAndroidTv?: () => boolean };
      }
    ).AniVerseNative;
    const isTv = Boolean(bridge?.isAndroidTv?.());

    if (isTv && location.pathname === "/") {
      navigate("/tv", { replace: true });
      return;
    }

    if (!Capacitor.isNativePlatform() || isTv || location.pathname.startsWith("/tv")) return;
    if (!location.pathname.startsWith("/watch")) {
      bridge?.exitFullscreenPortrait?.();
    }
  }, [location.pathname, navigate]);
  return null;
}

export function App() {
  return (
    <BrowserRouter useTransitions={false}>
      <ScrollToTop />
      <NativeOrientationGuard />
      <AppUpdatePrompt />
      <Routes>
        {/* Dedicated AniVerse 10-Foot TV Shell */}
        <Route
          path="/tv"
          element={
            <Suspense fallback={<PageLoader />}>
              <TvLayout />
            </Suspense>
          }
        >
          <Route index element={<Suspense fallback={<PageLoader />}><TvHomePage /></Suspense>} />
          <Route path="anime/:id" element={<Suspense fallback={<PageLoader />}><TvAnimePage /></Suspense>} />
          <Route path="search" element={<Suspense fallback={<PageLoader />}><TvSearchPage /></Suspense>} />
          <Route path="movies" element={<Suspense fallback={<PageLoader />}><TvCollectionPage mode="movies" /></Suspense>} />
          <Route path="watchlist" element={<Suspense fallback={<PageLoader />}><TvCollectionPage mode="watchlist" /></Suspense>} />
          <Route path="history" element={<Suspense fallback={<PageLoader />}><TvCollectionPage mode="history" /></Suspense>} />
          <Route path="watch/:id/:episode" element={<Suspense fallback={<PageLoader />}><TvWatchPage /></Suspense>} />
        </Route>

        {/* Dedicated AniVerse Manga / Manhwa Shell */}
        <Route path="/manga" element={<MangaLayout />}>
          <Route index element={<Suspense fallback={<PageLoader />}><MangaHomePage /></Suspense>} />
          <Route path="browse" element={<Suspense fallback={<PageLoader />}><MangaPage /></Suspense>} />
          <Route path="library" element={<Suspense fallback={<PageLoader />}><MangaLibraryPage /></Suspense>} />
          <Route path=":id" element={<Suspense fallback={<PageLoader />}><MangaDetailPage /></Suspense>} />
          <Route path=":id/read/:chapterId" element={<Suspense fallback={<PageLoader />}><MangaReaderPage /></Suspense>} />
        </Route>

        {/* AniVerse Anime Shell */}
        <Route path="/" element={<Layout />}>
          <Route index element={<HomePage />} />
          <Route path="anime/:id" element={<Suspense fallback={<PageLoader />}><AnimePage /></Suspense>} />
          <Route path="search" element={<Suspense fallback={<PageLoader />}><SearchPage /></Suspense>} />
          <Route path="watch/:id/:episode" element={<Suspense fallback={<PageLoader />}><WatchPage /></Suspense>} />
          <Route path="watchlist" element={<Suspense fallback={<PageLoader />}><WatchlistPage /></Suspense>} />
          <Route path="history" element={<Suspense fallback={<PageLoader />}><HistoryPage /></Suspense>} />
          <Route path="terms" element={<Suspense fallback={<PageLoader />}><TermsPage /></Suspense>} />
          <Route path="privacy" element={<Suspense fallback={<PageLoader />}><PrivacyPage /></Suspense>} />
          <Route path="profile" element={<Suspense fallback={<PageLoader />}><ProfilePage /></Suspense>} />
          <Route path="admin" element={<Suspense fallback={<PageLoader />}><AdminPage /></Suspense>} />
          <Route path="auth/callback" element={<Suspense fallback={<PageLoader />}><AuthCallbackPage /></Suspense>} />
          <Route path="downloads" element={<Suspense fallback={<PageLoader />}><DownloadsPage /></Suspense>} />
          <Route path="*" element={<Suspense fallback={<PageLoader />}><NotFoundPage /></Suspense>} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

export default App;

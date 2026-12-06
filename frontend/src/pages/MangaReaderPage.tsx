import { useEffect, useMemo, useState } from "react";
import { useParams, useLocation, useNavigate, Link } from "react-router-dom";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Columns2,
  AlignJustify,
  AlertCircle,
  RefreshCw,
} from "lucide-react";
import { mangaApi, type MangaChapter, type MangaItem } from "@/lib/mangaApi";

export function MangaReaderPage() {
  const { id, chapterId } = useParams<{ id: string; chapterId: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const mangaId = parseInt(id || "", 10);

  const navState = location.state as { manga?: MangaItem; chapters?: MangaChapter[] } | null;
  const [manga, setManga] = useState<MangaItem | null>(navState?.manga ?? null);
  const [chapters, setChapters] = useState<MangaChapter[]>(navState?.chapters ?? []);

  const [pages, setPages] = useState<string[]>([]);
  const [dataSaverPages, setDataSaverPages] = useState<string[]>([]);
  const [useDataSaver, setUseDataSaver] = useState(false);
  const [readingMode, setReadingMode] = useState<"vertical" | "page">(() => {
    try {
      return localStorage.getItem("aniverse:mangaMode") === "page" ? "page" : "vertical";
    } catch {
      return "vertical";
    }
  });
  const [pageIndex, setPageIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  // Ensure manga metadata and chapter list exist on direct URL visits
  useEffect(() => {
    if (!mangaId || manga) return;
    mangaApi
      .getById(mangaId)
      .then((item) => setManga(item))
      .catch(() => {});
  }, [mangaId, manga]);

  useEffect(() => {
    if (!manga || chapters.length > 0) return;
    mangaApi
      .getChapters(manga)
      .then((res) => setChapters(res.chapters || []))
      .catch(() => {});
  }, [manga, chapters.length]);

  useEffect(() => {
    if (!chapterId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setPageIndex(0);
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });

    mangaApi
      .getChapterPages(chapterId)
      .then((res) => {
        if (cancelled) return;
        setPages(res.pages || []);
        setDataSaverPages(res.dataSaverPages || []);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err?.message || "Failed to load chapter pages.");
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [chapterId, reloadTick]);

  const currentIdx = useMemo(
    () => chapters.findIndex((c) => c.id === chapterId),
    [chapters, chapterId]
  );
  const currentChapter = currentIdx >= 0 ? chapters[currentIdx] : null;
  const prevChapter = currentIdx > 0 ? chapters[currentIdx - 1] : null;
  const nextChapter =
    currentIdx >= 0 && currentIdx < chapters.length - 1 ? chapters[currentIdx + 1] : null;

  useEffect(() => {
    if (manga) {
      document.title = `${manga.title}${currentChapter?.chapter ? ` Ch. ${currentChapter.chapter}` : ""} • AniVerse`;
    }
  }, [manga, currentChapter]);

  const activePages =
    useDataSaver && dataSaverPages.length > 0 ? dataSaverPages : pages;

  // Keyboard navigation in Single Page mode
  useEffect(() => {
    if (readingMode !== "page") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight" || e.key === " ") {
        e.preventDefault();
        if (pageIndex < activePages.length - 1) {
          setPageIndex((i) => i + 1);
          window.scrollTo({ top: 0, behavior: "instant" });
        } else if (nextChapter) {
          navigate(`/manga/${mangaId}/read/${nextChapter.id}`, { state: { manga, chapters } });
        }
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (pageIndex > 0) {
          setPageIndex((i) => i - 1);
          window.scrollTo({ top: 0, behavior: "instant" });
        } else if (prevChapter) {
          navigate(`/manga/${mangaId}/read/${prevChapter.id}`, { state: { manga, chapters } });
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [readingMode, pageIndex, activePages.length, nextChapter, prevChapter, mangaId, manga, chapters, navigate]);

  const toggleMode = () => {
    const next = readingMode === "vertical" ? "page" : "vertical";
    setReadingMode(next);
    setPageIndex(0);
    try {
      localStorage.setItem("aniverse:mangaMode", next);
    } catch {
      // Ignore storage errors
    }
  };

  return (
    <div className="min-h-screen bg-[#070709] text-white flex flex-col">
      {/* Reader Control Bar */}
      <div className="sticky top-[62px] sm:top-[66px] z-30 bg-[#0a0a0d]/95 backdrop-blur-md border-b border-white/[0.08] px-3 sm:px-6 py-2.5">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link
              to={`/manga/${mangaId}`}
              state={{ manga }}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-white shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Details</span>
            </Link>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold truncate">
                {manga?.title || "Manga Reader"}
              </p>
              {currentChapter && (
                <p className="text-[11px] text-neutral-400 truncate tabular-nums">
                  Chapter {currentChapter.chapter || "?"}
                  {currentChapter.title ? ` — ${currentChapter.title}` : ""}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {chapters.length > 0 && (
              <select
                value={chapterId || ""}
                onChange={(e) =>
                  navigate(`/manga/${mangaId}/read/${e.target.value}`, {
                    state: { manga, chapters },
                  })
                }
                aria-label="Select chapter"
                className="h-8 max-w-[130px] sm:max-w-[180px] px-2 rounded-lg bg-card border border-white/12 text-xs font-semibold text-white focus:outline-none focus:border-primary cursor-pointer"
              >
                {chapters.map((ch) => (
                  <option key={ch.id} value={ch.id} className="bg-[#111114]">
                    Ch. {ch.chapter || "?"}
                    {ch.title ? ` - ${ch.title}` : ""}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={toggleMode}
              title={readingMode === "vertical" ? "Switch to Single Page" : "Switch to Vertical Scroll"}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-semibold cursor-pointer"
            >
              {readingMode === "vertical" ? (
                <>
                  <AlignJustify className="w-3.5 h-3.5 text-primary" />
                  <span className="hidden sm:inline">Scroll</span>
                </>
              ) : (
                <>
                  <Columns2 className="w-3.5 h-3.5 text-primary" />
                  <span className="hidden sm:inline">Page</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setUseDataSaver((v) => !v)}
              className={`h-8 px-2.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                useDataSaver
                  ? "bg-primary/20 border-primary/50 text-primary"
                  : "bg-white/[0.06] border-white/10 text-neutral-300 hover:text-white"
              }`}
            >
              {useDataSaver ? "Saver" : "HD"}
            </button>

            <div className="inline-flex items-center rounded-lg border border-white/10 bg-white/[0.04] divide-x divide-white/10 overflow-hidden">
              <button
                type="button"
                disabled={!prevChapter}
                onClick={() =>
                  prevChapter &&
                  navigate(`/manga/${mangaId}/read/${prevChapter.id}`, {
                    state: { manga, chapters },
                  })
                }
                aria-label="Previous chapter"
                className="h-8 px-2 hover:bg-white/[0.1] disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={!nextChapter}
                onClick={() =>
                  nextChapter &&
                  navigate(`/manga/${mangaId}/read/${nextChapter.id}`, {
                    state: { manga, chapters },
                  })
                }
                aria-label="Next chapter"
                className="h-8 px-2 hover:bg-white/[0.1] disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Pages Canvas */}
      <div className="flex-1 w-full max-w-4xl mx-auto px-0 sm:px-4 py-4">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-28 gap-3">
            <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
            <p className="text-xs text-neutral-400">Loading chapter pages...</p>
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center py-24 px-4 text-center space-y-3">
            <AlertCircle className="w-10 h-10 text-destructive" />
            <p className="text-sm font-semibold text-white">{error}</p>
            <button
              type="button"
              onClick={() => setReloadTick((t) => t + 1)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-white text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </button>
          </div>
        ) : readingMode === "vertical" ? (
          <div className="flex flex-col items-center gap-1">
            {activePages.map((src, idx) => (
              <img
                key={src}
                src={src}
                alt={`Page ${idx + 1}`}
                loading={idx < 3 ? "eager" : "lazy"}
                referrerPolicy="no-referrer"
                className="w-full max-w-[860px] h-auto select-none bg-[#111]"
              />
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center space-y-3">
            <div className="relative w-full flex justify-center">
              <img
                src={activePages[pageIndex]}
                alt={`Page ${pageIndex + 1} of ${activePages.length}`}
                referrerPolicy="no-referrer"
                onClick={() => {
                  if (pageIndex < activePages.length - 1) {
                    setPageIndex((i) => i + 1);
                    window.scrollTo({ top: 0, behavior: "instant" });
                  } else if (nextChapter) {
                    navigate(`/manga/${mangaId}/read/${nextChapter.id}`, {
                      state: { manga, chapters },
                    });
                  }
                }}
                className="max-h-[85vh] w-auto max-w-full object-contain cursor-pointer select-none"
              />
            </div>

            <div className="flex items-center gap-4 text-xs text-neutral-300 tabular-nums">
              <button
                type="button"
                disabled={pageIndex <= 0}
                onClick={() => setPageIndex((i) => Math.max(0, i - 1))}
                className="px-3 py-1.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] disabled:opacity-35 cursor-pointer"
              >
                Prev Page
              </button>
              <span>
                {pageIndex + 1} / {activePages.length}
              </span>
              <button
                type="button"
                disabled={pageIndex >= activePages.length - 1}
                onClick={() => setPageIndex((i) => Math.min(activePages.length - 1, i + 1))}
                className="px-3 py-1.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] disabled:opacity-35 cursor-pointer"
              >
                Next Page
              </button>
            </div>
          </div>
        )}

        {/* Bottom Chapter Navigation */}
        {!loading && !error && (
          <div className="flex items-center justify-between gap-3 py-8 px-4">
            {prevChapter ? (
              <Link
                to={`/manga/${mangaId}/read/${prevChapter.id}`}
                state={{ manga, chapters }}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-card border border-white/10 hover:border-white/25 text-xs sm:text-sm font-semibold text-white"
              >
                <ChevronLeft className="w-4 h-4" />
                Ch. {prevChapter.chapter || "Prev"}
              </Link>
            ) : (
              <span />
            )}

            {nextChapter ? (
              <Link
                to={`/manga/${mangaId}/read/${nextChapter.id}`}
                state={{ manga, chapters }}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-primary hover:bg-primary/90 text-xs sm:text-sm font-bold text-white"
              >
                Next: Ch. {nextChapter.chapter || "Next"}
                <ChevronRight className="w-4 h-4" />
              </Link>
            ) : (
              <Link
                to={`/manga/${mangaId}`}
                state={{ manga }}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-xs sm:text-sm font-semibold text-white"
              >
                Back to Chapters
              </Link>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default MangaReaderPage;

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useLocation, useNavigate, Link } from "react-router-dom";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
  RefreshCw,
  SlidersHorizontal,
  List,
  X,
  Server,
  Sun,
  Check,
  Search,
  Pin,
  PinOff,
  ArrowUp,
  BookOpen,
} from "lucide-react";
import {
  inferMangaSourceFromChapterId,
  mangaApi,
  type MangaChapter,
  type MangaItem,
  type MangaSourceBundle,
  type MangaSourceId,
} from "@/lib/mangaApi";
import {
  getMangaReadProgress,
  getReadChapters,
  getReaderPrefs,
  saveMangaReadProgress,
  saveReaderPrefs,
  type MangaImageFit,
  type MangaReaderPrefs,
  type MangaReaderTheme,
  type MangaReadingMode,
} from "@/lib/mangaStorage";
import { buildStreamProxyUrl } from "@/lib/api";

function buildPageCandidates(
  primaryUrl: string,
  altUrl?: string,
  referer = "https://mangadex.org/"
): string[] {
  const candidates: string[] = [];
  const pushUnique = (u: string) => {
    if (u && !candidates.includes(u)) candidates.push(u);
  };

  // Sources that enforce strict Referer headers (MangaKatana, MangaPill) load most reliably via Worker proxy first
  const needsProxyFirst = /mangakatana\.com|readdetectiveconan\.com/i.test(primaryUrl);
  if (needsProxyFirst) {
    pushUnique(buildStreamProxyUrl(primaryUrl, { referer }));
    pushUnique(primaryUrl);
  } else {
    pushUnique(primaryUrl);
    pushUnique(buildStreamProxyUrl(primaryUrl, { referer }));
  }

  const pathMatch = primaryUrl.match(/(\/(?:data|data-saver)\/[a-f0-9]+\/[^?#]+)$/i);
  if (pathMatch) {
    const originUrl = `https://uploads.mangadex.org${pathMatch[1]}`;
    pushUnique(buildStreamProxyUrl(originUrl, { referer: "https://mangadex.org/" }));
  }

  if (altUrl && altUrl !== primaryUrl) {
    pushUnique(buildStreamProxyUrl(altUrl, { referer }));
  }

  return candidates;
}

interface MangaPageImageProps {
  pageNumber: number;
  primaryUrl: string;
  altUrl?: string;
  referer?: string;
  canLoad: boolean;
  onSettled?: () => void;
  className?: string;
  widthClass?: string;
}

function MangaPageImage({
  pageNumber,
  primaryUrl,
  altUrl,
  referer,
  canLoad,
  onSettled,
  className = "",
  widthClass = "max-w-[860px]",
}: MangaPageImageProps) {
  const candidates = useMemo(
    () => buildPageCandidates(primaryUrl, altUrl, referer),
    [primaryUrl, altUrl, referer]
  );

  const [attemptIdx, setAttemptIdx] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const settledRef = useRef(false);
  const retryTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    setAttemptIdx(0);
    setLoaded(false);
    setFailed(false);
    settledRef.current = false;
    return () => {
      if (retryTimerRef.current) window.clearTimeout(retryTimerRef.current);
    };
  }, [primaryUrl, altUrl]);

  const markSettled = () => {
    if (!settledRef.current) {
      settledRef.current = true;
      onSettled?.();
    }
  };

  const handleLoad = () => {
    setLoaded(true);
    setFailed(false);
    markSettled();
  };

  const handleError = () => {
    if (attemptIdx + 1 < candidates.length) {
      const nextIdx = attemptIdx + 1;
      retryTimerRef.current = window.setTimeout(() => {
        setAttemptIdx(nextIdx);
      }, 260 * nextIdx);
    } else {
      setFailed(true);
      markSettled();
    }
  };

  const handleManualRetry = (e: React.MouseEvent) => {
    e.stopPropagation();
    setFailed(false);
    setLoaded(false);
    setAttemptIdx(0);
  };

  if (failed) {
    return (
      <div
        className={`w-full ${widthClass} mx-auto py-12 px-4 bg-white/[0.03] border border-white/[0.08] flex flex-col items-center justify-center gap-2.5 text-center my-1`}
      >
        <p className="text-xs font-medium text-neutral-400">Page {pageNumber} failed to load</p>
        <button
          type="button"
          onClick={handleManualRetry}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 text-xs font-semibold text-white cursor-pointer transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Retry Page {pageNumber}
        </button>
      </div>
    );
  }

  return (
    <div className="relative w-full flex justify-center">
      {!loaded && (
        <div
          className={`w-full ${widthClass} aspect-[2/3] bg-white/[0.02] border-y border-white/[0.03] flex items-center justify-center`}
        >
          <div className="flex flex-col items-center gap-2 text-neutral-500">
            <div className="w-5 h-5 border-2 border-primary/70 border-t-transparent rounded-full animate-spin" />
            <span className="text-[11px] font-medium tabular-nums">Page {pageNumber}</span>
          </div>
        </div>
      )}
      {canLoad && (
        <img
          src={candidates[attemptIdx]}
          alt={`Page ${pageNumber}`}
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={handleLoad}
          onError={handleError}
          className={`${className} ${loaded ? "block" : "sr-only"}`}
        />
      )}
    </div>
  );
}

const THEME_BG: Record<MangaReaderTheme, string> = {
  amoled: "bg-black",
  dark: "bg-[#0d0d11]",
  warm: "bg-[#1a1612]",
};

const FIT_WIDTH_CLASS: Record<MangaImageFit, string> = {
  width: "max-w-full sm:max-w-[1040px]",
  balanced: "max-w-full sm:max-w-[820px]",
  compact: "max-w-[680px]",
};

export function MangaReaderPage() {
  const { id, chapterId } = useParams<{ id: string; chapterId: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const mangaId = parseInt(id || "", 10);

  const navState = location.state as {
    manga?: MangaItem;
    chapters?: MangaChapter[];
    sources?: MangaSourceBundle[];
    activeSourceId?: MangaSourceId | "auto";
  } | null;

  const [manga, setManga] = useState<MangaItem | null>(navState?.manga ?? null);
  const [chapters, setChapters] = useState<MangaChapter[]>(navState?.chapters ?? []);
  const [sources, setSources] = useState<MangaSourceBundle[]>(navState?.sources ?? []);
  const [selectedSourceId, setSelectedSourceId] = useState<MangaSourceId | "auto">(
    navState?.activeSourceId ?? "auto"
  );

  const [prefs, setPrefs] = useState<MangaReaderPrefs>(() => getReaderPrefs());
  const [pages, setPages] = useState<string[]>([]);
  const [dataSaverPages, setDataSaverPages] = useState<string[]>([]);
  const [pageReferer, setPageReferer] = useState<string>("https://mangadex.org/");

  const [currentPage, setCurrentPage] = useState(0);
  const [unlockedCount, setUnlockedCount] = useState(5);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  // Immersive HUD & Drawers
  const [hudVisible, setHudVisible] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const [chapterSearch, setChapterSearch] = useState("");
  const [drawerPage, setDrawerPage] = useState(0);
  const [showScrollTop, setShowScrollTop] = useState(false);

  const pageRefs = useRef<(HTMLDivElement | null)[]>([]);
  const lastScrollYRef = useRef(0);
  const touchStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const restoredPageForChapterRef = useRef<string | null>(null);

  const updatePrefs = useCallback((patch: Partial<MangaReaderPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveReaderPrefs(next);
      return next;
    });
  }, []);

  // Fetch manga details if opened directly by URL
  useEffect(() => {
    if (!mangaId || manga) return;
    mangaApi
      .getById(mangaId)
      .then((item) => setManga(item))
      .catch(() => {});
  }, [mangaId, manga]);

  // Fetch chapters + all available server channels if not passed in navigation state
  useEffect(() => {
    if (!manga || (chapters.length > 0 && sources.length > 0)) return;
    mangaApi
      .getChapters(manga)
      .then((res) => {
        if (chapters.length === 0) setChapters(res.chapters || []);
        if (res.sources && res.sources.length > 0) setSources(res.sources);
      })
      .catch(() => {});
  }, [manga, chapters.length, sources.length]);

  // Determine active chapter list (for the selected server or merged Auto list)
  const activeChapterList = useMemo(() => {
    if (selectedSourceId !== "auto" && sources.length > 0) {
      const found = sources.find((s) => s.id === selectedSourceId);
      if (found && found.chapters.length > 0) return found.chapters;
    }
    return chapters;
  }, [selectedSourceId, sources, chapters]);

  const currentIdx = useMemo(
    () => activeChapterList.findIndex((c) => c.id === chapterId),
    [activeChapterList, chapterId]
  );
  const currentChapter = currentIdx >= 0 ? activeChapterList[currentIdx] : null;
  const prevChapter = currentIdx > 0 ? activeChapterList[currentIdx - 1] : null;
  const nextChapter =
    currentIdx >= 0 && currentIdx < activeChapterList.length - 1
      ? activeChapterList[currentIdx + 1]
      : null;

  const activeServerInfo = useMemo(
    () => inferMangaSourceFromChapterId(chapterId || ""),
    [chapterId]
  );

  // Fetch pages for current chapter
  useEffect(() => {
    if (!chapterId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setCurrentPage(0);
    setUnlockedCount(5);
    pageRefs.current = [];
    restoredPageForChapterRef.current = null;
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });

    mangaApi
      .getChapterPages(chapterId)
      .then((res) => {
        if (cancelled) return;
        const loadedPages = res.pages || [];
        setPages(loadedPages);
        setDataSaverPages(res.dataSaverPages || []);
        setPageReferer(res.referer || inferMangaSourceFromChapterId(chapterId).referer);
        setLoading(false);

        // Restore saved page index if returning to this exact chapter
        if (mangaId) {
          const saved = getMangaReadProgress(mangaId);
          if (
            saved &&
            saved.chapterId === chapterId &&
            typeof saved.pageIndex === "number" &&
            saved.pageIndex > 0 &&
            saved.pageIndex < loadedPages.length
          ) {
            setCurrentPage(saved.pageIndex);
            setUnlockedCount(Math.min(loadedPages.length, saved.pageIndex + 5));
            restoredPageForChapterRef.current = chapterId;
          }
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err?.message || "Failed to load chapter pages.");
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [chapterId, reloadTick, mangaId]);

  const activePages =
    prefs.useDataSaver && dataSaverPages.length > 0 ? dataSaverPages : pages;
  const alternatePages =
    prefs.useDataSaver && dataSaverPages.length > 0 ? pages : dataSaverPages;
  const isVerticalMode = prefs.mode === "webtoon" || prefs.mode === "vertical";

  // Scroll to restored page once in vertical mode
  useEffect(() => {
    if (
      !loading &&
      isVerticalMode &&
      restoredPageForChapterRef.current === chapterId &&
      currentPage > 0
    ) {
      restoredPageForChapterRef.current = null;
      const timer = window.setTimeout(() => {
        pageRefs.current[currentPage]?.scrollIntoView({ behavior: "instant", block: "start" });
      }, 180);
      return () => window.clearTimeout(timer);
    }
  }, [loading, isVerticalMode, chapterId, currentPage]);

  // Save reading progress whenever chapter or page changes
  useEffect(() => {
    if (!manga || !chapterId) return;
    document.title = `${manga.title}${
      currentChapter?.chapter ? ` Ch. ${currentChapter.chapter}` : ""
    } • AniVerse`;

    saveMangaReadProgress({
      mangaId: manga.id,
      title: manga.title,
      cover: manga.coverMedium || manga.coverLarge,
      format: manga.format,
      countryOfOrigin: manga.countryOfOrigin,
      chapterId,
      chapterNumber: currentChapter?.chapter || null,
      chapterLabel: currentChapter?.chapter ? `Chapter ${currentChapter.chapter}` : "Reading",
      pageIndex: currentPage,
      totalPages: activePages.length || undefined,
    });
  }, [manga, currentChapter, chapterId, currentPage, activePages.length]);

  // Auto-hide HUD on scroll down in vertical modes (unless user pinned bars)
  useEffect(() => {
    if (!isVerticalMode) return;
    const onScroll = () => {
      const y = window.scrollY;
      setShowScrollTop(y > 640);
      if (prefs.pinBars || settingsOpen || chaptersOpen) {
        lastScrollYRef.current = y;
        return;
      }
      const delta = y - lastScrollYRef.current;
      if (y < 60) {
        setHudVisible(true);
      } else if (delta > 28) {
        setHudVisible(false);
      } else if (delta < -65) {
        setHudVisible(true);
      }
      lastScrollYRef.current = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [isVerticalMode, prefs.pinBars, settingsOpen, chaptersOpen]);

  // Track currently visible page in vertical modes via IntersectionObserver
  useEffect(() => {
    if (!isVerticalMode || loading || activePages.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        let bestIdx = -1;
        let bestRatio = 0;
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= bestRatio) {
            const idxAttr = Number((entry.target as HTMLElement).dataset.pageIdx);
            if (Number.isFinite(idxAttr)) {
              bestRatio = entry.intersectionRatio;
              bestIdx = idxAttr;
            }
          }
        }
        if (bestIdx >= 0) {
          setCurrentPage(bestIdx);
          setUnlockedCount((prev) =>
            prev <= bestIdx + 3 ? Math.min(activePages.length, bestIdx + 5) : prev
          );
        }
      },
      { threshold: [0.15, 0.4, 0.7] }
    );

    pageRefs.current.forEach((el) => {
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, [isVerticalMode, loading, activePages.length]);

  // Preload next 2 images in Single Page mode for instant page turns
  useEffect(() => {
    if (isVerticalMode || activePages.length === 0) return;
    const toPreload = [activePages[currentPage + 1], activePages[currentPage + 2]].filter(Boolean);
    toPreload.forEach((url) => {
      const candidates = buildPageCandidates(url, undefined, pageReferer);
      if (candidates[0]) {
        const img = new Image();
        img.referrerPolicy = "no-referrer";
        img.src = candidates[0];
      }
    });
  }, [isVerticalMode, activePages, currentPage, pageReferer]);

  const goToChapter = useCallback(
    (target: MangaChapter, overrideSourceId?: MangaSourceId | "auto", overrideList?: MangaChapter[]) => {
      const nextSourceId = overrideSourceId ?? selectedSourceId;
      navigate(`/manga/${mangaId}/read/${target.id}`, {
        state: {
          manga,
          chapters: overrideList ?? chapters,
          sources,
          activeSourceId: nextSourceId,
        },
      });
    },
    [navigate, mangaId, manga, chapters, sources, selectedSourceId]
  );

  const handleSwitchServer = useCallback(
    (sourceId: MangaSourceId) => {
      const bundle = sources.find((s) => s.id === sourceId);
      if (!bundle || bundle.chapters.length === 0) return;
      setSelectedSourceId(sourceId);

      // Find the exact same chapter number on the new server (or closest match)
      const targetNum = currentChapter?.chapter;
      let match =
        (targetNum &&
          bundle.chapters.find(
            (c) => String(c.chapter || "").trim() === String(targetNum).trim()
          )) ||
        null;

      if (!match && targetNum) {
        const parsedTarget = parseFloat(targetNum);
        if (Number.isFinite(parsedTarget)) {
          match =
            bundle.chapters.find((c) => parseFloat(String(c.chapter || "")) === parsedTarget) ||
            null;
        }
      }

      const destination = match || bundle.chapters[Math.min(Math.max(0, currentIdx), bundle.chapters.length - 1)];
      if (destination) {
        setSettingsOpen(false);
        goToChapter(destination, sourceId, chapters);
      }
    },
    [sources, currentChapter, currentIdx, goToChapter, chapters]
  );

  const turnSinglePage = useCallback(
    (direction: "next" | "prev") => {
      if (direction === "next") {
        if (currentPage < activePages.length - 1) {
          setCurrentPage((p) => p + 1);
          window.scrollTo({ top: 0, behavior: "instant" });
        } else if (nextChapter) {
          goToChapter(nextChapter);
        }
      } else {
        if (currentPage > 0) {
          setCurrentPage((p) => p - 1);
          window.scrollTo({ top: 0, behavior: "instant" });
        } else if (prevChapter) {
          goToChapter(prevChapter);
        }
      }
    },
    [currentPage, activePages.length, nextChapter, prevChapter, goToChapter]
  );

  // Keyboard navigation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSettingsOpen(false);
        setChaptersOpen(false);
        return;
      }
      if (settingsOpen || chaptersOpen) return;
      if (isVerticalMode) return;

      const isRtl = prefs.mode === "rtl";
      if (e.key === "ArrowRight" || e.key === " ") {
        e.preventDefault();
        turnSinglePage(isRtl && e.key !== " " ? "prev" : "next");
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        turnSinglePage(isRtl ? "next" : "prev");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isVerticalMode, prefs.mode, settingsOpen, chaptersOpen, turnSinglePage]);

  // Canvas tap handler: 3-zone tap in Single Page mode, center tap toggles HUD in Vertical mode
  const handleCanvasClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, a, input, select")) return;

    if (isVerticalMode) {
      if (!prefs.pinBars) {
        setHudVisible((v) => !v);
      }
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    const isRtl = prefs.mode === "rtl";

    if (relX < 0.3) {
      turnSinglePage(isRtl ? "next" : "prev");
    } else if (relX > 0.7) {
      turnSinglePage(isRtl ? "prev" : "next");
    } else {
      if (!prefs.pinBars) setHudVisible((v) => !v);
    }
  };

  // Mobile swipe navigation in Single Page mode
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (isVerticalMode || e.touches.length !== 1) return;
    touchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      time: Date.now(),
    };
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (isVerticalMode || !touchStartRef.current || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
    const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
    const dt = Date.now() - touchStartRef.current.time;
    touchStartRef.current = null;

    if (dt < 450 && Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      const isRtl = prefs.mode === "rtl";
      if (dx < 0) {
        turnSinglePage(isRtl ? "prev" : "next");
      } else {
        turnSinglePage(isRtl ? "next" : "prev");
      }
    }
  };

  const jumpToPage = (idx: number) => {
    const clamped = Math.max(0, Math.min(activePages.length - 1, idx));
    setCurrentPage(clamped);
    if (isVerticalMode) {
      setUnlockedCount((prev) => Math.max(prev, Math.min(activePages.length, clamped + 4)));
      window.requestAnimationFrame(() => {
        pageRefs.current[clamped]?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    } else {
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  };

  const progressPercent =
    activePages.length > 0 ? Math.round(((currentPage + 1) / activePages.length) * 100) : 0;
  const barsShown = prefs.pinBars || hudVisible || settingsOpen || chaptersOpen || loading || Boolean(error);
  const widthClass = FIT_WIDTH_CLASS[prefs.fit];
  const readSet = useMemo(() => (mangaId ? getReadChapters(mangaId) : new Set<string>()), [mangaId, chapterId]);

  const DRAWER_PAGE_SIZE = 100;

  useEffect(() => {
    if (chaptersOpen) {
      setDrawerPage(Math.floor(Math.max(0, currentIdx) / DRAWER_PAGE_SIZE));
    }
  }, [chaptersOpen, currentIdx]);

  const drawerRanges = useMemo(() => {
    const total = activeChapterList.length;
    if (total <= DRAWER_PAGE_SIZE) return [];
    const ranges: { index: number; label: string }[] = [];
    for (let start = 0; start < total; start += DRAWER_PAGE_SIZE) {
      const end = Math.min(start + DRAWER_PAGE_SIZE, total);
      const firstCh = activeChapterList[start]?.chapter || String(start + 1);
      const lastCh = activeChapterList[end - 1]?.chapter || String(end);
      ranges.push({ index: ranges.length, label: `${firstCh}–${lastCh}` });
    }
    return ranges;
  }, [activeChapterList]);

  const filteredDrawerChapters = useMemo(() => {
    const q = chapterSearch.trim().toLowerCase();
    if (q) {
      return activeChapterList
        .filter(
          (c) =>
            String(c.chapter || "").toLowerCase().includes(q) ||
            String(c.title || "").toLowerCase().includes(q)
        )
        .slice(0, DRAWER_PAGE_SIZE);
    }
    if (activeChapterList.length <= DRAWER_PAGE_SIZE) return activeChapterList;
    const safePage = Math.min(drawerPage, Math.max(0, drawerRanges.length - 1));
    const start = safePage * DRAWER_PAGE_SIZE;
    return activeChapterList.slice(start, start + DRAWER_PAGE_SIZE);
  }, [activeChapterList, chapterSearch, drawerPage, drawerRanges.length]);

  return (
    <div className={`min-h-dvh ${THEME_BG[prefs.theme]} text-white flex flex-col relative select-none`}>
      {/* Night Dimmer Overlay */}
      {prefs.brightness < 100 && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-[45] bg-black pointer-events-none transition-opacity"
          style={{ opacity: (100 - prefs.brightness) / 100 }}
        />
      )}

      {/* Always-visible 2px Reading Progress Bar */}
      {!loading && !error && activePages.length > 0 && (
        <div className="fixed top-0 inset-x-0 z-50 h-[2px] bg-white/10 pointer-events-none">
          <div
            className="h-full bg-primary transition-[width] duration-150"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      )}

      {/* Floating Top HUD */}
      <header
        className={`fixed top-0 inset-x-0 z-40 bg-[#0a0a0d]/92 backdrop-blur-md border-b border-white/[0.08] pt-[env(safe-area-inset-top)] transition-transform duration-200 ${
          barsShown ? "translate-y-0" : "-translate-y-full"
        }`}
      >
        <div className="max-w-5xl mx-auto h-13 px-2.5 sm:px-5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Link
              to={`/manga/${mangaId}`}
              state={{ manga }}
              aria-label="Back to manga details"
              className="w-9 h-9 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-white shrink-0 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>

            <button
              type="button"
              onClick={() => setChaptersOpen(true)}
              className="min-w-0 text-left hover:opacity-85 transition-opacity cursor-pointer"
            >
              <p className="text-xs sm:text-sm font-bold text-white truncate leading-tight">
                {manga?.title || "Manga Reader"}
              </p>
              <p className="text-[11px] text-neutral-400 truncate tabular-nums leading-tight mt-0.5">
                {currentChapter ? `Chapter ${currentChapter.chapter || "?"}` : "Reading"}
                {currentChapter?.title ? ` — ${currentChapter.title}` : ""}
              </p>
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Active Server Channel Pill */}
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              title="Switch Server Channel"
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[11px] font-semibold text-neutral-200 cursor-pointer transition-colors"
            >
              <Server className="w-3.5 h-3.5 text-primary shrink-0" />
              <span className="max-w-[78px] sm:max-w-none truncate">{activeServerInfo.name}</span>
            </button>

            <button
              type="button"
              onClick={() => setChaptersOpen(true)}
              aria-label="Chapter list"
              title="Chapters"
              className="w-9 h-9 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 flex items-center justify-center text-neutral-200 cursor-pointer transition-colors"
            >
              <List className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Reader settings"
              title="Reader settings"
              className="w-9 h-9 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 flex items-center justify-center text-neutral-200 cursor-pointer transition-colors"
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Reading Canvas */}
      <main
        onClick={handleCanvasClick}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className={`flex-1 w-full mx-auto ${
          prefs.pinBars ? "pt-14 pb-24" : "pt-0 pb-16"
        } ${isVerticalMode ? "px-0 sm:px-3" : "px-0 sm:px-4 flex flex-col items-center justify-center min-h-dvh"}`}
      >
        {loading ? (
          <div className="flex flex-col items-center justify-center min-h-[70vh] gap-3">
            <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
            <p className="text-xs text-neutral-400">
              Loading pages from {activeServerInfo.name}...
            </p>
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center min-h-[70vh] px-5 text-center space-y-4">
            <AlertCircle className="w-10 h-10 text-destructive" />
            <div className="space-y-1">
              <p className="text-sm font-bold text-white">{error}</p>
              <p className="text-xs text-neutral-400 max-w-sm">
                {activeServerInfo.name} may be busy or missing this chapter. Try retrying or switching to another server channel.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setReloadTick((t) => t + 1)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-white text-xs font-semibold cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry
              </button>
              {sources.length > 1 && (
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 text-white text-xs font-semibold cursor-pointer"
                >
                  <Server className="w-3.5 h-3.5 text-primary" />
                  Switch Server
                </button>
              )}
            </div>
          </div>
        ) : isVerticalMode ? (
          <div
            className={`flex flex-col items-center ${
              prefs.mode === "webtoon" ? "gap-0" : "gap-2.5 sm:gap-3"
            }`}
          >
            {activePages.map((src, idx) => (
              <div
                key={`${chapterId}-${idx}-${prefs.useDataSaver ? "ds" : "hd"}`}
                ref={(el) => {
                  pageRefs.current[idx] = el;
                }}
                data-page-idx={idx}
                className="w-full flex justify-center [content-visibility:auto] [contain-intrinsic-size:auto_1100px]"
              >
                <MangaPageImage
                  pageNumber={idx + 1}
                  primaryUrl={src}
                  altUrl={alternatePages[idx]}
                  referer={pageReferer}
                  canLoad={idx < unlockedCount}
                  widthClass={widthClass}
                  onSettled={() => {
                    setUnlockedCount((prev) =>
                      prev <= idx + 3 ? Math.min(activePages.length, idx + 4) : prev
                    );
                  }}
                  className={`w-full ${widthClass} h-auto select-none bg-[#111]`}
                />
              </div>
            ))}
          </div>
        ) : (
          <div className="w-full flex flex-col items-center justify-center py-4">
            <MangaPageImage
              key={`${chapterId}-p-${currentPage}-${prefs.useDataSaver ? "ds" : "hd"}`}
              pageNumber={currentPage + 1}
              primaryUrl={activePages[currentPage]}
              altUrl={alternatePages[currentPage]}
              referer={pageReferer}
              canLoad={true}
              widthClass={widthClass}
              className="max-h-[92dvh] w-auto max-w-full object-contain select-none"
            />
          </div>
        )}

        {/* End-of-Chapter Card (Vertical & Webtoon modes) */}
        {!loading && !error && isVerticalMode && (
          <div className="max-w-lg mx-auto px-4 pt-10 pb-24 space-y-4 text-center">
            <p className="text-xs font-medium text-neutral-400">
              End of {currentChapter ? `Chapter ${currentChapter.chapter || "?"}` : "Chapter"}
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              {prevChapter ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    goToChapter(prevChapter);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 h-11 px-4 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] border border-white/10 text-xs sm:text-sm font-semibold text-white cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                  Ch. {prevChapter.chapter || "Prev"}
                </button>
              ) : (
                <Link
                  to={`/manga/${mangaId}`}
                  state={{ manga }}
                  onClick={(e) => e.stopPropagation()}
                  className="inline-flex items-center justify-center gap-1.5 h-11 px-4 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] border border-white/10 text-xs sm:text-sm font-semibold text-white"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Chapters
                </Link>
              )}

              {nextChapter ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    goToChapter(nextChapter);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 h-11 px-4 rounded-xl bg-primary hover:bg-primary/90 text-xs sm:text-sm font-bold text-white cursor-pointer"
                >
                  Next Ch. {nextChapter.chapter || ""}
                  <ChevronRight className="w-4 h-4" />
                </button>
              ) : (
                <Link
                  to={`/manga/${mangaId}`}
                  state={{ manga }}
                  onClick={(e) => e.stopPropagation()}
                  className="inline-flex items-center justify-center gap-1.5 h-11 px-4 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] text-xs sm:text-sm font-semibold text-white"
                >
                  Back to Details
                </Link>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Subtle Page Pill when HUD is hidden */}
      {!barsShown && !loading && !error && activePages.length > 0 && (
        <div className="fixed bottom-[calc(0.75rem+env(safe-area-inset-bottom))] right-3 z-30 px-2.5 py-1 rounded-full bg-black/70 border border-white/10 text-[11px] font-semibold text-neutral-300 tabular-nums pointer-events-none">
          {currentPage + 1} / {activePages.length}
        </div>
      )}

      {/* Quick Back-to-Top button when HUD is visible & scrolled down */}
      {barsShown && showScrollTop && isVerticalMode && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          aria-label="Scroll to top"
          className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] right-3.5 z-30 w-9 h-9 rounded-full bg-[#111116]/90 border border-white/15 text-white hover:bg-primary flex items-center justify-center shadow-lg cursor-pointer transition-colors"
        >
          <ArrowUp className="w-4 h-4" />
        </button>
      )}

      {/* Floating Bottom HUD (Prev Chapter + Page Scrubber + Next Chapter) */}
      <footer
        className={`fixed bottom-0 inset-x-0 z-40 bg-[#0a0a0d]/92 backdrop-blur-md border-t border-white/[0.08] pb-[env(safe-area-inset-bottom)] transition-transform duration-200 ${
          barsShown ? "translate-y-0" : "translate-y-full"
        }`}
      >
        <div className="max-w-5xl mx-auto px-3 sm:px-5 py-2.5 flex items-center gap-2.5 sm:gap-4">
          <button
            type="button"
            disabled={!prevChapter}
            onClick={() => prevChapter && goToChapter(prevChapter)}
            aria-label="Previous chapter"
            className="h-9 px-2.5 sm:px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 disabled:opacity-35 disabled:pointer-events-none inline-flex items-center gap-1 text-xs font-semibold text-white shrink-0 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Prev</span>
          </button>

          <div className="flex-1 flex items-center gap-2.5 min-w-0">
            <span className="text-[11px] font-bold text-neutral-300 tabular-nums shrink-0 w-9 text-right">
              {activePages.length > 0 ? currentPage + 1 : 0}
            </span>
            <input
              type="range"
              min={0}
              max={Math.max(0, activePages.length - 1)}
              value={currentPage}
              disabled={activePages.length <= 1}
              onChange={(e) => jumpToPage(Number(e.target.value))}
              aria-label="Jump to page"
              className="flex-1 h-1.5 accent-primary bg-white/15 rounded-lg cursor-pointer"
            />
            <span className="text-[11px] font-medium text-neutral-400 tabular-nums shrink-0 w-9">
              {activePages.length}
            </span>
          </div>

          <button
            type="button"
            disabled={!nextChapter}
            onClick={() => nextChapter && goToChapter(nextChapter)}
            aria-label="Next chapter"
            className="h-9 px-2.5 sm:px-3 rounded-lg bg-primary hover:bg-primary/90 disabled:opacity-35 disabled:pointer-events-none inline-flex items-center gap-1 text-xs font-bold text-white shrink-0 cursor-pointer"
          >
            <span className="hidden sm:inline">Next</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </footer>

      {/* Reader Settings & Server Channel Sheet */}
      {settingsOpen && (
        <div
          className="fixed inset-0 z-[70] bg-black/75 flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
          onClick={() => setSettingsOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Reader settings"
        >
          <div
            className="w-full sm:max-w-md max-h-[85dvh] overflow-y-auto rounded-t-2xl sm:rounded-xl border border-white/10 bg-[#111116] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white">Reader Settings</h2>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label="Close settings"
                className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-white/[0.08] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Server Channels */}
            {sources.length > 0 && (
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-400 flex items-center gap-1.5">
                  <Server className="w-3.5 h-3.5 text-primary" />
                  Server Channel
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {sources.map((src) => {
                    const isCurrent = activeServerInfo.id === src.id;
                    const isNovelSource = src.contentType === "novel";
                    const srcTag = isNovelSource
                      ? "Novel"
                      : manga?.countryOfOrigin === "KR"
                        ? "Manhwa"
                        : manga?.countryOfOrigin === "CN" || manga?.countryOfOrigin === "TW"
                          ? "Manhua"
                          : "Manga";
                    return (
                      <button
                        key={src.id}
                        type="button"
                        title={src.matchedTitle ? `${src.name} — ${src.matchedTitle}` : src.name}
                        onClick={() => handleSwitchServer(src.id)}
                        className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                          isCurrent
                            ? "bg-primary/15 border-primary/60 text-white"
                            : "bg-white/[0.04] border-white/10 text-neutral-300 hover:bg-white/[0.08] hover:text-white"
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="truncate">{src.name}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase tracking-wider leading-none shrink-0 ${
                              isNovelSource
                                ? "bg-amber-500/20 text-amber-300 border-amber-400/35"
                                : "bg-white/10 text-neutral-200 border-white/15"
                            }`}
                          >
                            {srcTag}
                          </span>
                        </div>
                        <span className="text-[10px] text-neutral-400 tabular-nums shrink-0">
                          {src.chapters.length} ch
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Reading Mode */}
            <div className="space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">
                Reading Mode
              </p>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: "webtoon", label: "Webtoon (Long Strip)" },
                    { id: "vertical", label: "Vertical (Manga)" },
                    { id: "ltr", label: "Single Page (LTR)" },
                    { id: "rtl", label: "Single Page (RTL)" },
                  ] as { id: MangaReadingMode; label: string }[]
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => updatePrefs({ mode: item.id })}
                    className={`px-3 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                      prefs.mode === item.id
                        ? "bg-primary border-primary text-white"
                        : "bg-white/[0.04] border-white/10 text-neutral-300 hover:text-white"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Image Width */}
            {isVerticalMode && (
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">
                  Page Width
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: "width", label: "Full Width" },
                      { id: "balanced", label: "Balanced" },
                      { id: "compact", label: "Compact" },
                    ] as { id: MangaImageFit; label: string }[]
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => updatePrefs({ fit: item.id })}
                      className={`px-2.5 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                        prefs.fit === item.id
                          ? "bg-primary border-primary text-white"
                          : "bg-white/[0.04] border-white/10 text-neutral-300 hover:text-white"
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Background Theme */}
            <div className="space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">
                Background
              </p>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: "amoled", label: "Pure Black" },
                    { id: "dark", label: "Dark Gray" },
                    { id: "warm", label: "Warm Dark" },
                  ] as { id: MangaReaderTheme; label: string }[]
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => updatePrefs({ theme: item.id })}
                    className={`px-2.5 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                      prefs.theme === item.id
                        ? "bg-primary border-primary text-white"
                        : "bg-white/[0.04] border-white/10 text-neutral-300 hover:text-white"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Brightness / Night Dimmer */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-neutral-400">
                <span className="inline-flex items-center gap-1.5">
                  <Sun className="w-3.5 h-3.5 text-primary" />
                  Night Dimmer
                </span>
                <span className="tabular-nums text-white">{prefs.brightness}%</span>
              </div>
              <input
                type="range"
                min={45}
                max={100}
                value={prefs.brightness}
                onChange={(e) => updatePrefs({ brightness: Number(e.target.value) })}
                className="w-full h-1.5 accent-primary bg-white/15 rounded-lg cursor-pointer"
              />
            </div>

            {/* Bar Stay / Auto-Hide + Image Quality */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => updatePrefs({ pinBars: !prefs.pinBars })}
                className={`flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                  prefs.pinBars
                    ? "bg-primary/15 border-primary/60 text-white"
                    : "bg-white/[0.04] border-white/10 text-neutral-300 hover:text-white"
                }`}
              >
                {prefs.pinBars ? <Pin className="w-3.5 h-3.5 text-primary" /> : <PinOff className="w-3.5 h-3.5" />}
                <span>{prefs.pinBars ? "Bars: Pinned" : "Bars: Auto-Hide"}</span>
              </button>

              <button
                type="button"
                onClick={() => updatePrefs({ useDataSaver: !prefs.useDataSaver })}
                className={`flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                  prefs.useDataSaver
                    ? "bg-primary/15 border-primary/60 text-white"
                    : "bg-white/[0.04] border-white/10 text-neutral-300 hover:text-white"
                }`}
              >
                <span>Quality: {prefs.useDataSaver ? "Data Saver" : "HD"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Chapter List Drawer (Mobile Bottom Sheet / Desktop Modal) */}
      {chaptersOpen && (
        <div
          className="fixed inset-0 z-[70] bg-black/75 flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
          onClick={() => setChaptersOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Chapter list"
        >
          <div
            className="w-full sm:max-w-md max-h-[82dvh] flex flex-col rounded-t-2xl sm:rounded-xl border border-white/10 bg-[#111116] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:pb-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
              <div>
                <h2 className="text-sm font-bold text-white">
                  Chapters ({activeChapterList.length})
                </h2>
                <p className="text-[11px] text-neutral-400">
                  Server: {activeServerInfo.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setChaptersOpen(false)}
                aria-label="Close chapters"
                className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-white/[0.08] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative my-3">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-500" />
              <input
                type="text"
                value={chapterSearch}
                onChange={(e) => setChapterSearch(e.target.value)}
                placeholder="Search chapter number or title..."
                className="w-full h-9 pl-8.5 pr-3 rounded-lg bg-white/[0.05] border border-white/10 text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-primary/70"
              />
            </div>

            {!chapterSearch.trim() && drawerRanges.length > 1 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-2.5 no-scrollbar shrink-0">
                {drawerRanges.map((r) => (
                  <button
                    key={r.index}
                    type="button"
                    onClick={() => setDrawerPage(r.index)}
                    className={`px-2 py-1 rounded-md border text-[11px] font-semibold tabular-nums shrink-0 transition-colors cursor-pointer ${
                      drawerPage === r.index
                        ? "bg-white text-black border-white"
                        : "bg-white/[0.04] border-white/10 text-neutral-300 hover:bg-white/[0.08] hover:text-white"
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            )}

            <div className="flex-1 overflow-y-auto space-y-1.5 pr-1 custom-scrollbar">
              {filteredDrawerChapters.map((ch) => {
                const isCurrent = ch.id === chapterId;
                const isRead = readSet.has(ch.chapter || ch.id);
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => {
                      setChaptersOpen(false);
                      goToChapter(ch);
                    }}
                    className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                      isCurrent
                        ? "bg-primary/15 border-primary/60 text-white"
                        : isRead
                          ? "bg-white/[0.02] border-white/[0.05] text-neutral-400 hover:bg-white/[0.06]"
                          : "bg-white/[0.04] border-white/[0.08] text-white hover:bg-white/[0.08]"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold truncate tabular-nums">
                        Chapter {ch.chapter || "?"}
                        {ch.title ? ` — ${ch.title}` : ""}
                      </p>
                      <p className="text-[10px] text-neutral-500 truncate">
                        {ch.scanlationGroup || activeServerInfo.name}
                      </p>
                    </div>
                    {isCurrent ? (
                      <BookOpen className="w-3.5 h-3.5 text-primary shrink-0" />
                    ) : isRead ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default MangaReaderPage;

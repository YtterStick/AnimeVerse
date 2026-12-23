import { useEffect, useMemo, useState } from "react";
import { useParams, useLocation, useNavigate, Link } from "react-router-dom";
import {
  ArrowLeft,
  Star,
  BookOpen,
  AlertCircle,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Search,
  Tv,
  ArrowUpDown,
  Server,
  Check,
} from "lucide-react";
import {
  getMangaDisplayLabel,
  mangaApi,
  type MangaChapter,
  type MangaItem,
  type MangaSourceBundle,
  type MangaSourceId,
} from "@/lib/mangaApi";
import {
  getMangaReadProgress,
  getReadChapters,
  isMangaInLibrary,
  subscribeMangaStorage,
  toggleMangaInLibrary,
} from "@/lib/mangaStorage";
import { WatchlistButton } from "@/components/anime/WatchlistButton";
import { MangaFormatBadge } from "@/components/manga/MangaFormatBadge";
import { Skeleton } from "@/components/ui/skeleton";

export function MangaDetailPage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const mangaId = parseInt(id || "", 10);
  const initialManga = (location.state as { manga?: MangaItem } | null)?.manga ?? null;

  const handleBack = () => {
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate("/manga");
    }
  };

  const [manga, setManga] = useState<MangaItem | null>(
    initialManga && initialManga.id === mangaId ? initialManga : null
  );
  const [loading, setLoading] = useState(!(initialManga && initialManga.id === mangaId));
  const [error, setError] = useState<string | null>(null);

  const [chapters, setChapters] = useState<MangaChapter[]>([]);
  const [sources, setSources] = useState<MangaSourceBundle[]>([]);
  const [activeSourceId, setActiveSourceId] = useState<MangaSourceId | "auto">("auto");
  const [chaptersLoading, setChaptersLoading] = useState(true);
  const [chapterQuery, setChapterQuery] = useState("");
  const [descending, setDescending] = useState(false);
  const [chapterPage, setChapterPage] = useState(0);
  const [synopsisExpanded, setSynopsisExpanded] = useState(false);
  const [inLibrary, setInLibrary] = useState(() => (mangaId ? isMangaInLibrary(mangaId) : false));
  const [readProgress, setReadProgress] = useState(() =>
    mangaId ? getMangaReadProgress(mangaId) : null
  );
  const [readChapters, setReadChapters] = useState<Set<string>>(() =>
    mangaId ? getReadChapters(mangaId) : new Set()
  );

  useEffect(() => {
    const syncStorage = () => {
      setInLibrary(mangaId ? isMangaInLibrary(mangaId) : false);
      setReadProgress(mangaId ? getMangaReadProgress(mangaId) : null);
      setReadChapters(mangaId ? getReadChapters(mangaId) : new Set());
    };
    syncStorage();
    return subscribeMangaStorage(syncStorage);
  }, [mangaId]);

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    setSynopsisExpanded(false);
    setChapterQuery("");
  }, [mangaId]);

  useEffect(() => {
    if (!mangaId) return;
    let cancelled = false;
    const hasInitial = initialManga && initialManga.id === mangaId;
    if (!hasInitial) setLoading(true);
    setError(null);

    mangaApi
      .getById(mangaId)
      .then((item) => {
        if (cancelled) return;
        setManga(item);
        setLoading(false);
        document.title = `${item.title} • Manga • AniVerse`;
      })
      .catch((err) => {
        if (cancelled) return;
        if (!hasInitial) setError(err?.message || "Failed to load manga.");
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [mangaId]);

  useEffect(() => {
    if (!manga) return;
    let cancelled = false;
    setChaptersLoading(true);
    setActiveSourceId("auto");

    mangaApi
      .getChapters(manga)
      .then((res) => {
        if (cancelled) return;
        setChapters(res.chapters || []);
        setSources(res.sources || []);
        setChaptersLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setChapters([]);
        setSources([]);
        setChaptersLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [manga?.id, manga?.title, manga?.titleEnglish]);

  const CHAPTERS_PER_RANGE = 100;

  const activeChapters = useMemo(() => {
    if (activeSourceId !== "auto") {
      const found = sources.find((s) => s.id === activeSourceId);
      if (found) return found.chapters;
    }
    return chapters;
  }, [activeSourceId, sources, chapters]);

  const orderedChapters = useMemo(
    () => (descending ? [...activeChapters].reverse() : activeChapters),
    [activeChapters, descending]
  );

  useEffect(() => {
    setChapterPage(0);
  }, [mangaId, activeSourceId, descending]);

  const chapterRanges = useMemo(() => {
    const total = orderedChapters.length;
    if (total <= CHAPTERS_PER_RANGE) return [];
    const ranges: { index: number; label: string; start: number; end: number }[] = [];
    for (let start = 0; start < total; start += CHAPTERS_PER_RANGE) {
      const end = Math.min(start + CHAPTERS_PER_RANGE, total);
      const firstCh = orderedChapters[start]?.chapter || String(start + 1);
      const lastCh = orderedChapters[end - 1]?.chapter || String(end);
      ranges.push({
        index: ranges.length,
        label: `${firstCh}–${lastCh}`,
        start,
        end,
      });
    }
    return ranges;
  }, [orderedChapters]);

  const filteredChapters = useMemo(() => {
    const q = chapterQuery.trim().toLowerCase();
    if (q) {
      return orderedChapters
        .filter(
          (c) =>
            String(c.chapter || "").toLowerCase().includes(q) ||
            String(c.title || "").toLowerCase().includes(q)
        )
        .slice(0, 100);
    }
    if (orderedChapters.length <= CHAPTERS_PER_RANGE) return orderedChapters;
    const safePage = Math.min(chapterPage, Math.max(0, chapterRanges.length - 1));
    const start = safePage * CHAPTERS_PER_RANGE;
    return orderedChapters.slice(start, start + CHAPTERS_PER_RANGE);
  }, [orderedChapters, chapterQuery, chapterPage, chapterRanges.length]);

  if (loading) {
    return (
      <div className="w-full pb-24 lg:pb-16 animate-pulse">
        <div className="w-full h-[200px] sm:h-[260px] bg-card/30" />
        <div className="max-w-[1640px] mx-auto px-4 sm:px-6 lg:px-8 -mt-24 relative z-10 space-y-6">
          <div className="flex items-end gap-4">
            <Skeleton className="w-28 sm:w-36 aspect-[2/3] rounded-lg bg-card" />
            <div className="flex-1 space-y-2.5">
              <Skeleton className="h-3 w-24 bg-card" />
              <Skeleton className="h-7 w-3/4 bg-card" />
              <Skeleton className="h-4 w-44 bg-card" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (error || !manga) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-16 text-center space-y-4">
        <AlertCircle className="w-12 h-12 text-destructive mx-auto" />
        <h2 className="text-xl font-bold text-white">Failed to load manga</h2>
        <p className="text-sm text-neutral-400">{error || "Title not found."}</p>
        <div className="flex justify-center gap-3">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-white text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retry
          </button>
          <Link
            to="/manga"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-white/15 text-xs font-semibold text-white hover:bg-white/[0.08]"
          >
            Back to Manga
          </Link>
        </div>
      </div>
    );
  }

  const formatLabel = getMangaDisplayLabel(manga);
  const comicTypeLabel =
    manga.countryOfOrigin === "KR"
      ? "Manhwa"
      : manga.countryOfOrigin === "CN" || manga.countryOfOrigin === "TW"
        ? "Manhua"
        : "Manga";
  const activeSrc =
    activeSourceId !== "auto"
      ? sources.find((s) => s.id === activeSourceId) ?? null
      : null;
  const firstChapter = activeChapters[0] ?? null;
  const resumeChapter =
    (readProgress &&
      (activeChapters.find((c) => c.id === readProgress.chapterId) ||
        (readProgress.chapterNumber &&
          activeChapters.find((c) => c.chapter === readProgress.chapterNumber)))) ||
    null;
  const primaryChapter = resumeChapter || firstChapter;
  const primaryLabel = resumeChapter
    ? `Continue Ch. ${resumeChapter.chapter || "?"}`
    : firstChapter
      ? `Read Ch. ${firstChapter.chapter || "1"}`
      : "";
  const readerNavState = { manga, chapters: activeChapters, sources, activeSourceId };
  const backdrop = manga.bannerImage || manga.coverLarge;
  const synopsis = manga.synopsis || "No synopsis available.";

  const metadataRows = [
    { label: "Format", value: formatLabel },
    { label: "Status", value: manga.status },
    { label: "Chapters", value: manga.chapters ? String(manga.chapters) : chapters.length ? `${chapters.length}+` : "Ongoing" },
    { label: "Volumes", value: manga.volumes ? String(manga.volumes) : "N/A" },
    { label: "Year", value: manga.year ? String(manga.year) : "N/A" },
    { label: "Creator", value: manga.authors?.join(", ") || "N/A" },
  ];

  return (
    <div className="w-full pb-24 lg:pb-16 page-enter">
      {/* Compact Atmospheric Backdrop */}
      <div className="relative w-full h-[200px] sm:h-[260px] lg:h-[320px] bg-[#09090b] overflow-hidden">
        {backdrop && (
          <img
            src={backdrop}
            alt=""
            aria-hidden="true"
            className="w-full h-full object-cover object-center opacity-35 blur-sm scale-105"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-background via-background/75 to-black/30" />

        <button
          type="button"
          onClick={handleBack}
          aria-label="Go back"
          className="absolute top-3 left-3 sm:top-4 sm:left-6 z-20 inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-black/55 hover:bg-black/75 border border-white/15 text-white/90 text-xs font-medium backdrop-blur-sm transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back</span>
        </button>
      </div>

      <div className="max-w-[1640px] mx-auto px-4 sm:px-6 lg:px-8 -mt-24 sm:-mt-28 lg:-mt-36 relative z-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
          {/* Desktop Sidebar */}
          <aside className="hidden lg:block lg:col-span-3 space-y-5">
            <div className="relative aspect-[2/3] w-full rounded-xl overflow-hidden shadow-2xl border border-white/10 bg-card">
              <img src={manga.coverLarge} alt={manga.title} className="w-full h-full object-cover" />
              <MangaFormatBadge item={manga} variant="overlay" size="sm" className="absolute top-2.5 left-2.5" />
            </div>

            <dl className="bg-card/60 border border-white/[0.08] rounded-xl px-4 py-3 divide-y divide-white/[0.06] text-xs">
              {metadataRows.map((row) => (
                <div key={row.label} className="flex items-center justify-between gap-3 py-2.5">
                  <dt className="text-neutral-400 shrink-0">{row.label}</dt>
                  <dd className="font-semibold text-neutral-100 text-right truncate">{row.value}</dd>
                </div>
              ))}
            </dl>
          </aside>

          {/* Main Column */}
          <div className="lg:col-span-9 space-y-6 lg:space-y-8">
            {/* Mobile Hero */}
            <div className="lg:hidden space-y-4">
              <div className="flex items-end gap-4">
                <div className="relative w-28 sm:w-36 aspect-[2/3] shrink-0 rounded-lg overflow-hidden shadow-2xl border border-white/12 bg-card">
                  <img src={manga.coverLarge} alt={manga.title} className="w-full h-full object-cover" />
                  <MangaFormatBadge item={manga} variant="overlay" size="xs" className="absolute top-1.5 left-1.5" />
                </div>
                <div className="flex-1 min-w-0 space-y-1.5 pb-0.5">
                  {manga.titleNative && (
                    <p className="text-[11px] font-medium text-neutral-400 truncate">
                      {manga.titleNative}
                    </p>
                  )}
                  <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white leading-snug line-clamp-3">
                    {manga.title}
                  </h1>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-neutral-300 tabular-nums">
                    {manga.score && (
                      <span className="inline-flex items-center gap-1 font-bold text-amber-400">
                        <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                        {manga.score.toFixed(1)}
                      </span>
                    )}
                    <MangaFormatBadge item={manga} variant="inline" size="xs" />
                    {manga.year && (
                      <>
                        <span className="text-white/25">·</span>
                        <span>{manga.year}</span>
                      </>
                    )}
                    <span className="text-white/25">·</span>
                    <span>{manga.status}</span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {primaryChapter && (
                  <Link
                    to={`/manga/${manga.id}/read/${primaryChapter.id}`}
                    state={readerNavState}
                    className="flex-1 inline-flex items-center justify-center gap-2 h-11 px-5 rounded-lg bg-primary hover:bg-primary/90 text-white text-sm font-bold transition-colors"
                  >
                    <BookOpen className="w-4 h-4" />
                    {primaryLabel}
                  </Link>
                )}
                <WatchlistButton
                  isSaved={inLibrary}
                  onClick={() => toggleMangaInLibrary(manga)}
                  savedLabel="Saved"
                  unsavedLabel="Library"
                  className="px-4"
                />
                {manga.animeAdaptationId && (
                  <Link
                    to={`/anime/${manga.animeAdaptationId}`}
                    className="inline-flex items-center justify-center gap-2 h-11 px-4 rounded-lg border border-white/15 bg-white/[0.06] hover:bg-white/[0.12] text-white text-sm font-semibold transition-colors"
                  >
                    <Tv className="w-4 h-4" />
                    Anime
                  </Link>
                )}
              </div>
            </div>

            {/* Desktop Header */}
            <div className="hidden lg:block space-y-4 pt-6">
              {manga.titleNative && (
                <p className="text-xs font-semibold tracking-wider text-neutral-400 uppercase truncate">
                  {manga.titleNative}
                </p>
              )}
              <h1 className="text-4xl xl:text-5xl font-extrabold tracking-tight text-white leading-[1.08]">
                {manga.title}
              </h1>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm font-medium text-neutral-300 tabular-nums">
                {manga.score && (
                  <span className="inline-flex items-center gap-1 font-bold text-amber-400">
                    <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                    {manga.score.toFixed(1)}
                  </span>
                )}
                <span className="text-white/25">·</span>
                <MangaFormatBadge item={manga} variant="inline" size="sm" />
                {manga.year && (
                  <>
                    <span className="text-white/25">·</span>
                    <span>{manga.year}</span>
                  </>
                )}
                <span className="text-white/25">·</span>
                <span>{manga.status}</span>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                {primaryChapter && (
                  <Link
                    to={`/manga/${manga.id}/read/${primaryChapter.id}`}
                    state={readerNavState}
                    className="inline-flex items-center justify-center gap-2 h-11 px-6 rounded-lg bg-primary hover:bg-primary/90 text-white text-sm font-bold shadow-md shadow-primary/15 transition-colors"
                  >
                    <BookOpen className="w-4 h-4" />
                    {primaryLabel}
                  </Link>
                )}
                <WatchlistButton
                  isSaved={inLibrary}
                  onClick={() => toggleMangaInLibrary(manga)}
                  savedLabel="In Library"
                  unsavedLabel="Add to Library"
                  className="px-5"
                />
                {manga.animeAdaptationId && (
                  <Link
                    to={`/anime/${manga.animeAdaptationId}`}
                    className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-lg border border-white/15 bg-white/[0.06] hover:bg-white/[0.12] text-white text-sm font-semibold transition-colors"
                  >
                    <Tv className="w-4 h-4" />
                    Watch Anime Adaptation
                  </Link>
                )}
              </div>
            </div>

            {/* Synopsis + Genres */}
            <section className="space-y-3">
              <div className="space-y-2">
                <h2 className="text-sm font-bold uppercase tracking-wider text-neutral-400">
                  Synopsis
                </h2>
                <p
                  className={`text-neutral-300 text-sm leading-relaxed whitespace-pre-line ${
                    synopsisExpanded ? "" : "line-clamp-3 lg:line-clamp-none"
                  }`}
                >
                  {synopsis}
                </p>
                {synopsis.length > 180 && (
                  <button
                    type="button"
                    onClick={() => setSynopsisExpanded((v) => !v)}
                    className="lg:hidden inline-flex items-center gap-1 text-xs font-semibold text-primary hover:text-primary/80 cursor-pointer"
                  >
                    {synopsisExpanded ? (
                      <>
                        Show less <ChevronUp className="w-3.5 h-3.5" />
                      </>
                    ) : (
                      <>
                        Read more <ChevronDown className="w-3.5 h-3.5" />
                      </>
                    )}
                  </button>
                )}
              </div>

              {manga.genres.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {manga.genres.map((g) => (
                    <Link
                      key={g}
                      to={`/manga/browse?genres=${encodeURIComponent(g)}`}
                      className="px-2.5 py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-medium text-neutral-200 transition-colors"
                    >
                      {g}
                    </Link>
                  ))}
                </div>
              )}
            </section>

            {/* Chapters Section */}
            <section className="space-y-4 pt-4 border-t border-white/[0.08]">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight">
                  Chapters {activeChapters.length > 0 ? `(${activeChapters.length})` : ""}
                </h2>

                {activeChapters.length > 0 && (
                  <div className="flex items-center gap-2">
                    <div className="relative w-36 sm:w-44">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-neutral-500" />
                      <input
                        type="text"
                        value={chapterQuery}
                        onChange={(e) => setChapterQuery(e.target.value)}
                        placeholder="Find chapter..."
                        className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-card border border-white/10 text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-primary/70"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setDescending((d) => !d)}
                      title="Toggle chapter order"
                      className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-card border border-white/10 text-xs font-semibold text-neutral-300 hover:text-white cursor-pointer"
                    >
                      <ArrowUpDown className="w-3.5 h-3.5" />
                      <span>{descending ? "Newest" : "Ch 1"}</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Server / Channel Selector Pills */}
              {!chaptersLoading && sources.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-neutral-400 mr-1 shrink-0">
                      <Server className="w-3.5 h-3.5 text-primary" />
                      Servers:
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveSourceId("auto")}
                      className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold shrink-0 transition-colors cursor-pointer ${
                        activeSourceId === "auto"
                          ? "bg-primary border-primary text-white"
                          : "bg-white/[0.04] border-white/10 text-neutral-300 hover:bg-white/[0.08] hover:text-white"
                      }`}
                    >
                      Auto ({chapters.length})
                    </button>
                    {sources.map((src) => {
                      const isActive = activeSourceId === src.id;
                      const isNovelSource = src.contentType === "novel";
                      const srcTag = isNovelSource ? "Novel" : comicTypeLabel;
                      return (
                        <button
                          key={src.id}
                          type="button"
                          title={src.matchedTitle ? `${src.name} — ${src.matchedTitle}` : src.name}
                          onClick={() => setActiveSourceId(src.id)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold shrink-0 transition-colors cursor-pointer ${
                            isActive
                              ? "bg-primary border-primary text-white"
                              : "bg-white/[0.04] border-white/10 text-neutral-300 hover:bg-white/[0.08] hover:text-white"
                          }`}
                        >
                          <span>
                            {src.name} ({src.chapters.length})
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase tracking-wider leading-none ${
                              isNovelSource
                                ? isActive
                                  ? "bg-black/30 text-amber-200 border-amber-300/40"
                                  : "bg-amber-500/25 text-amber-300 border-amber-400/40"
                                : isActive
                                  ? "bg-black/25 text-white border-white/20"
                                  : "bg-white/10 text-neutral-200 border-white/15"
                            }`}
                          >
                            {srcTag}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {activeSrc?.contentType === "novel" && manga.format !== "NOVEL" && (
                    <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-400/30 text-xs text-amber-200">
                      <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <span>
                        {activeSrc.name} matched the <strong>Novel</strong> version
                        {activeSrc.matchedTitle ? ` ("${activeSrc.matchedTitle}")` : ""}. Pick another
                        server above for the {comicTypeLabel} chapters.
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Chapter Range Tabs (100 per tab for lag-free rendering) */}
              {!chaptersLoading && !chapterQuery.trim() && chapterRanges.length > 1 && (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                  {chapterRanges.map((r) => (
                    <button
                      key={r.index}
                      type="button"
                      onClick={() => setChapterPage(r.index)}
                      className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold tabular-nums shrink-0 transition-colors cursor-pointer ${
                        chapterPage === r.index
                          ? "bg-white text-black border-white"
                          : "bg-white/[0.04] border-white/10 text-neutral-300 hover:bg-white/[0.08] hover:text-white"
                      }`}
                    >
                      Ch. {r.label}
                    </button>
                  ))}
                </div>
              )}

              {chaptersLoading ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {Array.from({ length: 9 }).map((_, i) => (
                    <Skeleton key={i} className="h-14 rounded-lg bg-card/60" />
                  ))}
                </div>
              ) : filteredChapters.length === 0 ? (
                <div className="py-10 px-4 text-center rounded-xl bg-card/40 border border-white/[0.06] space-y-1.5">
                  <BookOpen className="w-7 h-7 text-neutral-500 mx-auto" />
                  <p className="text-sm font-semibold text-white">
                    {activeChapters.length === 0
                      ? "No chapters hosted yet"
                      : `No chapter matching "${chapterQuery}"`}
                  </p>
                  {activeChapters.length === 0 && (
                    <p className="text-xs text-neutral-400 max-w-md mx-auto">
                      This title may be officially licensed-only or not yet uploaded on WeebCentral, MangaPill, MangaKatana, or MangaDex (all languages).
                    </p>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-[540px] overflow-y-auto pr-1 custom-scrollbar">
                  {filteredChapters.map((ch) => {
                    const isRead = readChapters.has(ch.chapter || ch.id);
                    return (
                      <Link
                        key={ch.id}
                        to={`/manga/${manga.id}/read/${ch.id}`}
                        state={readerNavState}
                        className={`group flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border transition-colors ${
                          isRead
                            ? "bg-card/40 border-white/[0.05] hover:border-primary/40"
                            : "bg-card/80 hover:bg-card border-white/[0.08] hover:border-primary/50"
                        }`}
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p
                            className={`text-xs sm:text-sm font-semibold group-hover:text-primary truncate tabular-nums ${
                              isRead ? "text-neutral-400" : "text-white"
                            }`}
                          >
                            Chapter {ch.chapter || "?"}
                            {ch.title ? ` — ${ch.title}` : ""}
                          </p>
                          <p className="text-[11px] text-neutral-500 truncate">
                            {ch.scanlationGroup || "English"}
                            {ch.pages > 0 ? ` · ${ch.pages} pages` : ""}
                          </p>
                        </div>
                        {isRead ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        ) : (
                          <BookOpen className="w-3.5 h-3.5 text-neutral-500 group-hover:text-primary shrink-0" />
                        )}
                      </Link>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Mobile Details Grid */}
            <section className="lg:hidden space-y-3 pt-4 border-t border-white/[0.08]">
              <h2 className="text-sm font-bold uppercase tracking-wider text-neutral-400">
                Details
              </h2>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 bg-card/50 border border-white/[0.08] rounded-xl p-4 text-xs">
                {metadataRows.map((row) => (
                  <div key={row.label} className="space-y-0.5 min-w-0">
                    <dt className="text-neutral-500 font-medium">{row.label}</dt>
                    <dd className="text-neutral-100 font-semibold truncate">{row.value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}

export default MangaDetailPage;

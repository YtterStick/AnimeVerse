import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Bookmark, Clock, BookOpen, Trash2, Star } from "lucide-react";
import {
  getMangaHistory,
  getMangaLibrary,
  removeMangaFromLibrary,
  removeMangaHistoryEntry,
  subscribeMangaStorage,
  type MangaReadHistoryEntry,
  type SavedMangaEntry,
} from "@/lib/mangaStorage";
import { MangaFormatBadge } from "@/components/manga/MangaFormatBadge";

export function MangaLibraryPage() {
  const [tab, setTab] = useState<"saved" | "history">("saved");
  const [library, setLibrary] = useState<SavedMangaEntry[]>(() => getMangaLibrary());
  const [history, setHistory] = useState<MangaReadHistoryEntry[]>(() => getMangaHistory());

  useEffect(() => {
    document.title = "Manga Library • AniVerse";
    return subscribeMangaStorage(() => {
      setLibrary(getMangaLibrary());
      setHistory(getMangaHistory());
    });
  }, []);

  return (
    <div className="max-w-[1640px] mx-auto px-4 py-8 sm:px-6 lg:px-8 w-full space-y-6 flex-1 flex flex-col page-enter">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/[0.08] pb-4">
        <div className="space-y-0.5">
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white flex items-center gap-2.5">
            <span className="w-1 h-6 rounded-full bg-primary shrink-0" aria-hidden="true" />
            <span>Manga Library</span>
            <span className="text-sm sm:text-base font-medium text-neutral-500 tabular-nums">
              ({library.length})
            </span>
          </h1>
          <p className="text-[11px] sm:text-xs font-medium text-neutral-500 tracking-wider pl-3.5">
            マイライブラリ · Saved manga, manhwa, and reading history
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-white/[0.04] border border-white/[0.08] self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setTab("saved")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
              tab === "saved" ? "bg-white text-black" : "text-neutral-400 hover:text-white"
            }`}
          >
            <Bookmark className="w-3.5 h-3.5" />
            <span>Saved ({library.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("history")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
              tab === "history" ? "bg-white text-black" : "text-neutral-400 hover:text-white"
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>History ({history.length})</span>
          </button>
        </div>
      </div>

      {tab === "saved" ? (
        library.length === 0 ? (
          <div className="py-20 text-center space-y-3 rounded-xl bg-card/30 border border-white/[0.06]">
            <BookOpen className="w-10 h-10 text-neutral-500 mx-auto" />
            <p className="text-sm font-semibold text-white">Your manga library is empty</p>
            <p className="text-xs text-neutral-400">
              Bookmark any manga or manhwa to keep track of it here.
            </p>
            <Link
              to="/manga/browse"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-white text-xs font-semibold hover:bg-primary/90"
            >
              Browse Manga &amp; Manhwa
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
            {library.map((item) => (
              <div
                key={item.id}
                className="group relative flex flex-col bg-card rounded-lg overflow-hidden border border-white/[0.08] hover:border-white/20 transition-colors"
              >
                <Link to={`/manga/${item.id}`} className="flex flex-col flex-1">
                  <div className="aspect-[2/3] w-full relative overflow-hidden bg-muted">
                    <img
                      src={item.cover}
                      alt={item.title}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <MangaFormatBadge item={item} variant="overlay" size="xs" className="absolute top-2 left-2" />
                  </div>
                  <div className="p-3 flex-1 flex flex-col justify-between gap-1.5">
                    <h3 className="text-sm font-semibold text-white line-clamp-2 group-hover:text-primary">
                      {item.title}
                    </h3>
                    {item.score && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-400 tabular-nums">
                        <Star className="w-3 h-3 fill-amber-400" />
                        {item.score.toFixed(1)}
                      </span>
                    )}
                  </div>
                </Link>
                <button
                  type="button"
                  onClick={() => removeMangaFromLibrary(item.id)}
                  aria-label={`Remove ${item.title}`}
                  className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/75 hover:bg-red-500/90 text-white/90 border border-white/15 flex items-center justify-center opacity-85 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )
      ) : history.length === 0 ? (
        <div className="py-20 text-center space-y-2 rounded-xl bg-card/30 border border-white/[0.06]">
          <Clock className="w-10 h-10 text-neutral-500 mx-auto" />
          <p className="text-sm font-semibold text-white">No reading history yet</p>
          <p className="text-xs text-neutral-400">
            Chapters you open will appear here so you can pick up right where you left off.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {history.map((h) => (
            <div
              key={h.mangaId}
              className="flex items-center gap-3.5 p-3 rounded-xl bg-card/70 border border-white/[0.08] hover:border-white/20 transition-colors"
            >
              <Link to={`/manga/${h.mangaId}/read/${h.chapterId}`} className="flex items-center gap-3.5 flex-1 min-w-0 group">
                <img
                  src={h.cover}
                  alt={h.title}
                  className="w-12 h-16 rounded object-cover shrink-0 bg-muted"
                />
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-semibold text-white truncate group-hover:text-primary">
                    {h.title}
                  </p>
                  <div className="flex items-center gap-2">
                    <p className="text-xs font-medium text-primary truncate">{h.chapterLabel}</p>
                    {h.format && (
                      <MangaFormatBadge
                        item={{ format: h.format, countryOfOrigin: h.countryOfOrigin ?? null }}
                        variant="inline"
                        size="xs"
                      />
                    )}
                  </div>
                </div>
              </Link>
              <button
                type="button"
                onClick={() => removeMangaHistoryEntry(h.mangaId)}
                aria-label={`Remove ${h.title} from history`}
                className="p-2 text-neutral-500 hover:text-red-400 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default MangaLibraryPage;

import type { MangaItem } from "./mangaApi";

export interface SavedMangaEntry {
  id: number;
  title: string;
  cover: string;
  format: string;
  countryOfOrigin: string | null;
  score: number | null;
  savedAt: number;
}

export interface MangaReadHistoryEntry {
  mangaId: number;
  title: string;
  cover: string;
  format?: string;
  countryOfOrigin?: string | null;
  chapterId: string;
  chapterLabel: string;
  chapterNumber?: string | null;
  pageIndex?: number;
  totalPages?: number;
  updatedAt: number;
}

export type MangaReadingMode = "webtoon" | "vertical" | "ltr" | "rtl";
export type MangaImageFit = "width" | "balanced" | "compact";
export type MangaReaderTheme = "amoled" | "dark" | "warm";

export interface MangaReaderPrefs {
  mode: MangaReadingMode;
  fit: MangaImageFit;
  theme: MangaReaderTheme;
  brightness: number; // 45 to 100
  pinBars: boolean; // false = auto-hide on scroll/tap (immersive), true = keep bars visible
  useDataSaver: boolean;
}

const LIBRARY_KEY = "aniverse:manga-library:v1";
const HISTORY_KEY = "aniverse:manga-history:v1";
const READ_CHAPTERS_KEY = "aniverse:manga-read-chapters:v1";
const READER_PREFS_KEY = "aniverse:manga-reader-prefs:v1";
const CHANGE_EVENT = "aniverse:manga-storage-change";

const DEFAULT_READER_PREFS: MangaReaderPrefs = {
  mode: "webtoon",
  fit: "width",
  theme: "amoled",
  brightness: 100,
  pinBars: false,
  useDataSaver: false,
};

function emitChange() {
  try {
    window.dispatchEvent(new Event(CHANGE_EVENT));
  } catch {
    // Ignore SSR
  }
}

export function getMangaLibrary(): SavedMangaEntry[] {
  try {
    const raw = localStorage.getItem(LIBRARY_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function isMangaInLibrary(id: number): boolean {
  return getMangaLibrary().some((m) => m.id === id);
}

export function toggleMangaInLibrary(manga: MangaItem): boolean {
  const list = getMangaLibrary();
  const exists = list.some((m) => m.id === manga.id);
  const next = exists
    ? list.filter((m) => m.id !== manga.id)
    : [
        {
          id: manga.id,
          title: manga.title,
          cover: manga.coverMedium || manga.coverLarge,
          format: manga.format,
          countryOfOrigin: manga.countryOfOrigin,
          score: manga.score,
          savedAt: Date.now(),
        },
        ...list,
      ].slice(0, 200);

  try {
    localStorage.setItem(LIBRARY_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota
  }
  emitChange();
  return !exists;
}

export function removeMangaFromLibrary(id: number): void {
  const next = getMangaLibrary().filter((m) => m.id !== id);
  try {
    localStorage.setItem(LIBRARY_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
  emitChange();
}

export function getMangaHistory(): MangaReadHistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function getMangaReadProgress(mangaId: number): MangaReadHistoryEntry | null {
  return getMangaHistory().find((h) => h.mangaId === mangaId) ?? null;
}

export function saveMangaReadProgress(entry: Omit<MangaReadHistoryEntry, "updatedAt">): void {
  const list = getMangaHistory().filter((h) => h.mangaId !== entry.mangaId);
  const next: MangaReadHistoryEntry[] = [
    { ...entry, updatedAt: Date.now() },
    ...list,
  ].slice(0, 40);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
  if (entry.chapterNumber || entry.chapterId) {
    markChapterRead(entry.mangaId, entry.chapterNumber || entry.chapterId);
  }
  emitChange();
}

export function removeMangaHistoryEntry(mangaId: number): void {
  const next = getMangaHistory().filter((h) => h.mangaId !== mangaId);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
  emitChange();
}

function getAllReadChaptersMap(): Record<string, string[]> {
  try {
    const raw = localStorage.getItem(READ_CHAPTERS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function getReadChapters(mangaId: number): Set<string> {
  const map = getAllReadChaptersMap();
  const arr = map[String(mangaId)];
  return new Set(Array.isArray(arr) ? arr : []);
}

export function markChapterRead(mangaId: number, chapterKey: string): void {
  if (!chapterKey) return;
  const map = getAllReadChaptersMap();
  const key = String(mangaId);
  const existing = new Set<string>(Array.isArray(map[key]) ? map[key] : []);
  if (existing.has(chapterKey)) return;
  existing.add(chapterKey);
  map[key] = Array.from(existing).slice(-500);
  try {
    localStorage.setItem(READ_CHAPTERS_KEY, JSON.stringify(map));
  } catch {
    // Ignore quota errors
  }
}

export function getReaderPrefs(): MangaReaderPrefs {
  try {
    const raw = localStorage.getItem(READER_PREFS_KEY);
    if (!raw) return { ...DEFAULT_READER_PREFS };
    const parsed = JSON.parse(raw);
    return {
      mode:
        parsed?.mode === "webtoon" ||
        parsed?.mode === "vertical" ||
        parsed?.mode === "ltr" ||
        parsed?.mode === "rtl"
          ? parsed.mode
          : DEFAULT_READER_PREFS.mode,
      fit:
        parsed?.fit === "width" || parsed?.fit === "balanced" || parsed?.fit === "compact"
          ? parsed.fit
          : DEFAULT_READER_PREFS.fit,
      theme:
        parsed?.theme === "amoled" || parsed?.theme === "dark" || parsed?.theme === "warm"
          ? parsed.theme
          : DEFAULT_READER_PREFS.theme,
      brightness:
        typeof parsed?.brightness === "number"
          ? Math.min(100, Math.max(45, parsed.brightness))
          : DEFAULT_READER_PREFS.brightness,
      pinBars: Boolean(parsed?.pinBars),
      useDataSaver: Boolean(parsed?.useDataSaver),
    };
  } catch {
    return { ...DEFAULT_READER_PREFS };
  }
}

export function saveReaderPrefs(prefs: MangaReaderPrefs): void {
  try {
    localStorage.setItem(READER_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore
  }
}

export function subscribeMangaStorage(cb: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(CHANGE_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

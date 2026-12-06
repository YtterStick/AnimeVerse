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
  chapterId: string;
  chapterLabel: string;
  updatedAt: number;
}

const LIBRARY_KEY = "aniverse:manga-library:v1";
const HISTORY_KEY = "aniverse:manga-history:v1";
const CHANGE_EVENT = "aniverse:manga-storage-change";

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

export function subscribeMangaStorage(cb: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(CHANGE_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

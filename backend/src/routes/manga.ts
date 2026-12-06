import { Router, Request, Response } from "express";

const router = Router();

const MANGADEX_API = "https://api.mangadex.org";
const MANGADEX_HEADERS = {
  "User-Agent": "AniVerse/1.0 (https://anime-verse-ytter.pages.dev)",
  Accept: "application/json",
};

interface CacheEntry<T> {
  expiresAt: number;
  data: T;
}

const chapterListCache = new Map<string, CacheEntry<any>>();
const chapterPagesCache = new Map<string, CacheEntry<any>>();
const CHAPTER_LIST_TTL_MS = 15 * 60 * 1000;
const CHAPTER_PAGES_TTL_MS = 10 * 60 * 1000;

function getCached<T>(map: Map<string, CacheEntry<T>>, key: string): T | null {
  const entry = map.get(key);
  if (!entry) return null;
  if (entry.expiresAt < Date.now()) {
    map.delete(key);
    return null;
  }
  return entry.data;
}

function setCached<T>(map: Map<string, CacheEntry<T>>, key: string, data: T, ttlMs: number): void {
  if (map.size > 200) {
    const oldest = map.keys().next().value;
    if (oldest) map.delete(oldest);
  }
  map.set(key, { expiresAt: Date.now() + ttlMs, data });
}

async function fetchMangaDexJson(path: string, timeoutMs = 8000): Promise<any> {
  const res = await fetch(`${MANGADEX_API}${path}`, {
    headers: MANGADEX_HEADERS,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`MangaDex HTTP ${res.status}`);
  }
  return res.json();
}

function normalizeTitle(str: string): string {
  return str
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function resolveMangaDexId(titles: string[], malId?: number, anilistId?: number): Promise<string | null> {
  const uniqueTitles = Array.from(new Set(titles.map((t) => t.trim()).filter(Boolean)));
  if (uniqueTitles.length === 0) return null;

  for (const title of uniqueTitles.slice(0, 3)) {
    try {
      const qs = new URLSearchParams({
        title,
        limit: "8",
        "order[followedCount]": "desc",
        "availableTranslatedLanguage[]": "en",
      });
      const json = await fetchMangaDexJson(`/manga?${qs.toString()}`);
      const items: any[] = json?.data || [];
      if (items.length === 0) continue;

      // 1. Exact AniList / MAL link match on MangaDex
      for (const item of items) {
        const links = item?.attributes?.links || {};
        if (anilistId && String(links.al) === String(anilistId)) return item.id;
        if (malId && String(links.mal) === String(malId)) return item.id;
      }

      // 2. Normalized title match
      const targetNorm = normalizeTitle(title);
      for (const item of items) {
        const attrTitles = Object.values(item?.attributes?.title || {}) as string[];
        const altTitles = (item?.attributes?.altTitles || []).flatMap((o: any) =>
          Object.values(o || {})
        ) as string[];
        const allItemTitles = [...attrTitles, ...altTitles].map((t) => normalizeTitle(String(t)));
        if (allItemTitles.includes(targetNorm)) return item.id;
      }

      // 3. Fallback to most-followed result if it starts similarly
      const firstTitle = normalizeTitle(
        String(Object.values(items[0]?.attributes?.title || {})[0] || "")
      );
      if (
        firstTitle &&
        (firstTitle.includes(targetNorm) || targetNorm.includes(firstTitle))
      ) {
        return items[0].id;
      }
    } catch {
      // Try next title variant
    }
  }
  return null;
}

// GET /api/manga/chapters?title=...&romaji=...&malId=...&anilistId=...
router.get("/chapters", async (req: Request, res: Response) => {
  try {
    const title = String(req.query.title || "").trim();
    const romaji = String(req.query.romaji || "").trim();
    const malId = req.query.malId ? parseInt(String(req.query.malId), 10) : undefined;
    const anilistId = req.query.anilistId ? parseInt(String(req.query.anilistId), 10) : undefined;

    const cacheKey = `${anilistId || ""}:${malId || ""}:${title}:${romaji}`;
    const cached = getCached(chapterListCache, cacheKey);
    if (cached) {
      return res.json(cached);
    }

    const mdId = await resolveMangaDexId([title, romaji], malId, anilistId);
    if (!mdId) {
      const empty = { mangadexId: null, chapters: [] };
      setCached(chapterListCache, cacheKey, empty, CHAPTER_LIST_TTL_MS);
      return res.json(empty);
    }

    // Fetch English chapters (up to 500 across 1-2 pages)
    const fetchFeed = async (offset: number) => {
      const params = new URLSearchParams({
        limit: "500",
        offset: String(offset),
        "order[chapter]": "asc",
      });
      params.append("translatedLanguage[]", "en");
      params.append("contentRating[]", "safe");
      params.append("contentRating[]", "suggestive");
      params.append("contentRating[]", "erotica");
      params.append("includes[]", "scanlation_group");
      return fetchMangaDexJson(`/manga/${mdId}/feed?${params.toString()}`, 9500);
    };

    const first = await fetchFeed(0);
    const rawItems: any[] = [...(first?.data || [])];
    const total = Number(first?.total || rawItems.length);
    if (total > 500 && rawItems.length === 500) {
      const second = await fetchFeed(500).catch(() => null);
      if (second?.data) rawItems.push(...second.data);
    }

    // Keep readable chapters (with hosted pages, not external paywall links) and deduplicate by chapter number
    const byChapter = new Map<string, any>();
    for (const item of rawItems) {
      const attr = item?.attributes;
      if (!attr || attr.externalUrl || !attr.pages || attr.pages <= 0) continue;
      const chapKey = String(attr.chapter ?? item.id);
      const existing = byChapter.get(chapKey);
      if (!existing || (attr.pages || 0) > (existing.pages || 0)) {
        const groupRel = (item.relationships || []).find((r: any) => r.type === "scanlation_group");
        byChapter.set(chapKey, {
          id: item.id,
          chapter: attr.chapter || null,
          volume: attr.volume || null,
          title: attr.title || null,
          pages: attr.pages,
          publishAt: attr.publishAt || null,
          scanlationGroup: groupRel?.attributes?.name || null,
        });
      }
    }

    const chapters = Array.from(byChapter.values()).sort((a, b) => {
      const na = parseFloat(a.chapter || "0");
      const nb = parseFloat(b.chapter || "0");
      if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
      return String(a.chapter || "").localeCompare(String(b.chapter || ""));
    });

    const result = { mangadexId: mdId, chapters };
    setCached(chapterListCache, cacheKey, result, CHAPTER_LIST_TTL_MS);
    return res.json(result);
  } catch (err: any) {
    console.warn("[MangaRoute] chapters error:", err.message);
    return res.json({ mangadexId: null, chapters: [] });
  }
});

// GET /api/manga/chapter/:chapterId/pages
router.get("/chapter/:chapterId/pages", async (req: Request, res: Response) => {
  try {
    const chapterId = String(req.params.chapterId || "").trim();
    if (!chapterId) {
      return res.status(400).json({ error: "Missing chapterId" });
    }

    const cached = getCached(chapterPagesCache, chapterId);
    if (cached) {
      return res.json(cached);
    }

    const json = await fetchMangaDexJson(`/at-home/server/${encodeURIComponent(chapterId)}`, 9000);
    const baseUrl = String(json?.baseUrl || "").replace(/\/+$/, "");
    const hash = json?.chapter?.hash;
    const files: string[] = json?.chapter?.data || [];
    const dataSaverFiles: string[] = json?.chapter?.dataSaver || [];

    if (!baseUrl || !hash || (files.length === 0 && dataSaverFiles.length === 0)) {
      return res.status(404).json({ error: "Chapter pages unavailable" });
    }

    const pages = files.map((file) => `${baseUrl}/data/${hash}/${file}`);
    const dataSaverPages = dataSaverFiles.map((file) => `${baseUrl}/data-saver/${hash}/${file}`);

    const payload = { pages, dataSaverPages };
    setCached(chapterPagesCache, chapterId, payload, CHAPTER_PAGES_TTL_MS);
    return res.json(payload);
  } catch (err: any) {
    console.warn("[MangaRoute] pages error:", err.message);
    return res.status(502).json({ error: "Failed to fetch chapter pages" });
  }
});

export default router;

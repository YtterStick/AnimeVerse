import { Router, Request, Response } from "express";

const router = Router();

const MANGADEX_API = "https://api.mangadex.org";
const MANGADEX_HEADERS = {
  "User-Agent": "AniVerse/1.0 (https://anime-verse-ytter.pages.dev)",
  Accept: "application/json",
};

const WEEBCENTRAL_BASE = "https://weebcentral.com";
const WEEBCENTRAL_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "HX-Request": "true",
};

interface CacheEntry<T> {
  expiresAt: number;
  data: T;
}

interface NormalizedChapter {
  id: string;
  chapter: string | null;
  volume: string | null;
  title: string | null;
  pages: number;
  publishAt: string | null;
  scanlationGroup: string | null;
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

function normalizeTitle(str: string): string {
  return str
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractChapterNum(raw: string | null | undefined): number {
  if (!raw) return Number.NaN;
  const match = String(raw).match(/(\d+(?:\.\d+)?)/);
  return match ? parseFloat(match[1]) : Number.NaN;
}

function sortChaptersAsc(chapters: NormalizedChapter[]): NormalizedChapter[] {
  return [...chapters].sort((a, b) => {
    const na = extractChapterNum(a.chapter);
    const nb = extractChapterNum(b.chapter);
    if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
    return String(a.chapter || "").localeCompare(String(b.chapter || ""));
  });
}

// ─── WeebCentral Provider (complete official & Manhwa/Manga chapters from Ch. 1) ──

async function fetchWeebCentralChapters(titles: string[]): Promise<NormalizedChapter[]> {
  const uniqueTitles = Array.from(new Set(titles.map((t) => t.trim()).filter(Boolean)));
  if (uniqueTitles.length === 0) return [];

  let matchedSeriesId: string | null = null;

  for (const title of uniqueTitles.slice(0, 2)) {
    try {
      const searchUrl = `${WEEBCENTRAL_BASE}/search/data?text=${encodeURIComponent(
        title
      )}&display_mode=Minimal+Display`;
      const res = await fetch(searchUrl, {
        headers: WEEBCENTRAL_HEADERS,
        signal: AbortSignal.timeout(7000),
      });
      if (!res.ok) continue;
      const html = await res.text();

      const matches = [
        ...html.matchAll(
          /href="(?:https:\/\/weebcentral\.com)?\/series\/([A-Z0-9]+)\/([^"?#]+)"/gi
        ),
      ];
      if (matches.length === 0) continue;

      const targetNorm = normalizeTitle(title);
      const targetWords = targetNorm.split(" ").filter((w) => w.length > 1);

      let bestId: string | null = null;
      let bestScore = 0;

      for (const m of matches) {
        const seriesId = m[1];
        const slugNorm = normalizeTitle(decodeURIComponent(m[2]).replace(/-/g, " "));
        if (slugNorm === targetNorm) {
          bestId = seriesId;
          bestScore = 100;
          break;
        }
        if (slugNorm.includes(targetNorm) || targetNorm.includes(slugNorm)) {
          if (80 > bestScore) {
            bestScore = 80;
            bestId = seriesId;
          }
          continue;
        }
        const slugWords = new Set(slugNorm.split(" "));
        const overlap = targetWords.filter((w) => slugWords.has(w)).length;
        const ratio = targetWords.length > 0 ? (overlap / targetWords.length) * 60 : 0;
        if (ratio >= 45 && ratio > bestScore) {
          bestScore = ratio;
          bestId = seriesId;
        }
      }

      if (bestId) {
        matchedSeriesId = bestId;
        break;
      }
    } catch {
      // Try next title variant
    }
  }

  if (!matchedSeriesId) return [];

  try {
    const listUrl = `${WEEBCENTRAL_BASE}/series/${matchedSeriesId}/full-chapter-list`;
    const listRes = await fetch(listUrl, {
      headers: {
        ...WEEBCENTRAL_HEADERS,
        Referer: `${WEEBCENTRAL_BASE}/series/${matchedSeriesId}`,
      },
      signal: AbortSignal.timeout(8500),
    });
    if (!listRes.ok) return [];
    const html = await listRes.text();

    const regex =
      /href="(?:https:\/\/weebcentral\.com)?\/chapters\/([A-Z0-9]+)"[\s\S]*?<span class="grow flex items-center gap-2">\s*<span[^>]*>([^<]+)<\/span>/gi;

    const seen = new Set<string>();
    const chapters: NormalizedChapter[] = [];

    for (const match of html.matchAll(regex)) {
      const chId = match[1];
      const rawLabel = match[2].replace(/\s+/g, " ").trim();
      if (!chId || seen.has(chId)) continue;
      seen.add(chId);

      const numMatch = rawLabel.match(/(?:chapter|episode|ch\.?|ep\.?)\s*(\d+(?:\.\d+)?)/i);
      const numStr = numMatch ? numMatch[1] : rawLabel.match(/(\d+(?:\.\d+)?)/)?.[1] || rawLabel;

      chapters.push({
        id: `wc:${chId}`,
        chapter: numStr,
        volume: null,
        title: null,
        pages: 0,
        publishAt: null,
        scanlationGroup: "WeebCentral",
      });
    }

    return sortChaptersAsc(chapters);
  } catch {
    return [];
  }
}

async function fetchWeebCentralPages(rawChapterId: string): Promise<string[]> {
  const url = `${WEEBCENTRAL_BASE}/chapters/${encodeURIComponent(
    rawChapterId
  )}/images?is_prev=False&current_page=1&reading_style=long_strip`;
  const res = await fetch(url, {
    headers: {
      ...WEEBCENTRAL_HEADERS,
      Referer: `${WEEBCENTRAL_BASE}/chapters/${encodeURIComponent(rawChapterId)}`,
    },
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) {
    throw new Error(`WeebCentral images HTTP ${res.status}`);
  }
  const html = await res.text();
  const imgs = [...html.matchAll(/src="(https?:\/\/[^"]+)"/g)]
    .map((m) => m[1])
    .filter(
      (u) =>
        !u.includes("/static/") &&
        !u.includes("brand") &&
        !u.includes("avatar") &&
        /\.(png|jpe?g|webp|avif)(?:[?#]|$)/i.test(u)
    );
  return imgs;
}

// ─── MangaDex Provider ───────────────────────────────────────────────────────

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

async function resolveMangaDexId(
  titles: string[],
  malId?: number,
  anilistId?: number
): Promise<string | null> {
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

      for (const item of items) {
        const links = item?.attributes?.links || {};
        if (anilistId && String(links.al) === String(anilistId)) return item.id;
        if (malId && String(links.mal) === String(malId)) return item.id;
      }

      const targetNorm = normalizeTitle(title);
      for (const item of items) {
        const attrTitles = Object.values(item?.attributes?.title || {}) as string[];
        const altTitles = (item?.attributes?.altTitles || []).flatMap((o: any) =>
          Object.values(o || {})
        ) as string[];
        const allItemTitles = [...attrTitles, ...altTitles].map((t) => normalizeTitle(String(t)));
        if (allItemTitles.includes(targetNorm)) return item.id;
      }

      const firstTitle = normalizeTitle(
        String(Object.values(items[0]?.attributes?.title || {})[0] || "")
      );
      if (firstTitle && (firstTitle.includes(targetNorm) || targetNorm.includes(firstTitle))) {
        return items[0].id;
      }
    } catch {
      // Try next title variant
    }
  }
  return null;
}

async function fetchMangaDexChapters(
  titles: string[],
  malId?: number,
  anilistId?: number
): Promise<{ mangadexId: string | null; chapters: NormalizedChapter[] }> {
  const mdId = await resolveMangaDexId(titles, malId, anilistId);
  if (!mdId) return { mangadexId: null, chapters: [] };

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
    return fetchMangaDexJson(`/manga/${mdId}/feed?${params.toString()}`, 9000);
  };

  const first = await fetchFeed(0);
  const rawItems: any[] = [...(first?.data || [])];
  const total = Number(first?.total || rawItems.length);
  if (total > 500 && rawItems.length === 500) {
    const second = await fetchFeed(500).catch(() => null);
    if (second?.data) rawItems.push(...second.data);
  }

  const byChapter = new Map<string, NormalizedChapter>();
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

  return { mangadexId: mdId, chapters: sortChaptersAsc(Array.from(byChapter.values())) };
}

function mergeChapters(
  wcChapters: NormalizedChapter[],
  mdChapters: NormalizedChapter[]
): NormalizedChapter[] {
  if (wcChapters.length === 0) return mdChapters;
  if (mdChapters.length === 0) return wcChapters;

  const wcHasCh1 = wcChapters.some((c) => extractChapterNum(c.chapter) <= 1);
  const mdHasCh1 = mdChapters.some((c) => extractChapterNum(c.chapter) <= 1);

  // Prefer WeebCentral when it has Ch. 1 and MangaDex doesn't, or when WeebCentral has more chapters
  const primary =
    (wcHasCh1 && !mdHasCh1) || wcChapters.length >= mdChapters.length
      ? wcChapters
      : mdChapters;
  const secondary = primary === wcChapters ? mdChapters : wcChapters;

  const byNum = new Map<string, NormalizedChapter>();
  for (const ch of primary) {
    const num = extractChapterNum(ch.chapter);
    const key = Number.isFinite(num) ? String(num) : ch.id;
    byNum.set(key, ch);
  }
  for (const ch of secondary) {
    const num = extractChapterNum(ch.chapter);
    const key = Number.isFinite(num) ? String(num) : ch.id;
    if (!byNum.has(key)) {
      byNum.set(key, ch);
    }
  }

  return sortChaptersAsc(Array.from(byNum.values()));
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

    const titles = [title, romaji];
    const [wcChapters, mdRes] = await Promise.all([
      fetchWeebCentralChapters(titles).catch(() => [] as NormalizedChapter[]),
      fetchMangaDexChapters(titles, malId, anilistId).catch(() => ({
        mangadexId: null,
        chapters: [] as NormalizedChapter[],
      })),
    ]);

    const chapters = mergeChapters(wcChapters, mdRes.chapters);
    const result = { mangadexId: mdRes.mangadexId, chapters };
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

    if (chapterId.startsWith("wc:")) {
      const rawId = chapterId.slice(3);
      const pages = await fetchWeebCentralPages(rawId);
      if (pages.length === 0) {
        return res.status(404).json({ error: "Chapter pages unavailable" });
      }
      const payload = { pages, dataSaverPages: [], referer: "https://weebcentral.com/" };
      setCached(chapterPagesCache, chapterId, payload, CHAPTER_PAGES_TTL_MS);
      return res.json(payload);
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

    const payload = { pages, dataSaverPages, referer: "https://mangadex.org/" };
    setCached(chapterPagesCache, chapterId, payload, CHAPTER_PAGES_TTL_MS);
    return res.json(payload);
  } catch (err: any) {
    console.warn("[MangaRoute] pages error:", err.message);
    return res.status(502).json({ error: "Failed to fetch chapter pages" });
  }
});

export default router;

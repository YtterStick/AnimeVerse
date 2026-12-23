import { Router, Request, Response } from "express";

const router = Router();

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const MANGADEX_API = "https://api.mangadex.org";
const MANGADEX_HEADERS = {
  "User-Agent": "AniVerse/1.0 (https://anime-verse-ytter.pages.dev)",
  Accept: "application/json",
};

const WEEBCENTRAL_BASE = "https://weebcentral.com";
const WEEBCENTRAL_HEADERS = {
  "User-Agent": BROWSER_UA,
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "HX-Request": "true",
};

const MANGAPILL_BASE = "https://mangapill.com";
const MANGAPILL_HEADERS = {
  "User-Agent": BROWSER_UA,
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  Referer: `${MANGAPILL_BASE}/`,
};

const MANGAKATANA_BASE = "https://mangakatana.com";
const MANGAKATANA_HEADERS = {
  "User-Agent": BROWSER_UA,
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  Referer: `${MANGAKATANA_BASE}/`,
};

export type MangaSourceId =
  | "weebcentral"
  | "mangapill"
  | "mangakatana"
  | "mangadex"
  | "mangadex-all";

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
  sourceId: MangaSourceId;
  language?: string | null;
}

interface MangaSourceBundle {
  id: MangaSourceId;
  name: string;
  chapters: NormalizedChapter[];
  contentType?: "novel" | "comic";
  matchedTitle?: string;
}

interface ProviderResult {
  chapters: NormalizedChapter[];
  matchedTitle?: string;
  contentType: "novel" | "comic";
}

function detectMatchedContentType(matchedSlugOrTitle: string, html?: string): "novel" | "comic" {
  if (/\b(light[\s-]?novel|web[\s-]?novel|novel)\b/i.test(matchedSlugOrTitle)) {
    return "novel";
  }
  if (html && /<div[^>]*>\s*Type\s*<\/div>\s*<div[^>]*>\s*novel\s*<\/div>/i.test(html)) {
    return "novel";
  }
  return "comic";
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

function buildSearchVariants(rawTitles: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];

  const push = (t: string) => {
    const trimmed = t.replace(/\s+/g, " ").trim();
    if (!trimmed || trimmed.length < 2) return;
    const norm = normalizeTitle(trimmed);
    if (!norm || seen.has(norm)) return;
    seen.add(norm);
    out.push(trimmed);
  };

  for (const t of rawTitles) {
    push(t);
    // Also strip parenthetical tags like "(Manhwa)" or "(Official)"
    const noParens = t.replace(/\s*\([^)]*\)\s*/g, " ").trim();
    if (noParens !== t) push(noParens);
    // Also try main title before ":" or " - " if the title is long
    const colonIdx = noParens.indexOf(":");
    if (colonIdx >= 4) {
      push(noParens.slice(0, colonIdx));
    }
  }

  return out.slice(0, 6);
}

function scoreTitleMatch(candidateRaw: string, targetRaw: string): number {
  const candidate = normalizeTitle(candidateRaw);
  const target = normalizeTitle(targetRaw);
  if (!candidate || !target) return 0;

  // Penalize novel / side-story mismatches when the target doesn't ask for them
  const novelPenalty =
    /\bnovel\b/.test(candidate) && !/\bnovel\b/.test(target) ? -35 : 0;

  if (candidate === target) return 100 + novelPenalty;
  if (candidate.includes(target) || target.includes(candidate)) {
    const lenRatio = Math.min(candidate.length, target.length) / Math.max(candidate.length, target.length);
    return Math.round(70 + lenRatio * 20) + novelPenalty;
  }

  const targetWords = target.split(" ").filter((w) => w.length > 1);
  if (targetWords.length === 0) return 0;
  const candidateWords = new Set(candidate.split(" "));
  const overlap = targetWords.filter((w) => candidateWords.has(w)).length;
  const ratio = (overlap / targetWords.length) * 65;
  return ratio >= 45 ? Math.round(ratio) + novelPenalty : 0;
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

function encodeProviderPath(prefix: "mp" | "mk", path: string): string {
  return `${prefix}:${Buffer.from(path, "utf8").toString("base64url")}`;
}

function decodeProviderPath(encoded: string): string {
  return Buffer.from(encoded, "base64url").toString("utf8");
}

// ─── 1. WeebCentral Provider (official & Manhwa/Manga chapters from Ch. 1) ───

async function fetchWeebCentralChapters(titles: string[]): Promise<ProviderResult> {
  const uniqueTitles = buildSearchVariants(titles);
  if (uniqueTitles.length === 0) return { chapters: [], contentType: "comic" };

  let matchedSeriesId: string | null = null;
  let matchedSlugTitle: string | null = null;

  for (const title of uniqueTitles.slice(0, 4)) {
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

      let bestId: string | null = null;
      let bestSlug: string | null = null;
      let bestScore = 0;

      for (const m of matches) {
        const seriesId = m[1];
        const slugTitle = decodeURIComponent(m[2]).replace(/-/g, " ");
        const score = scoreTitleMatch(slugTitle, title);
        if (score > bestScore) {
          bestScore = score;
          bestId = seriesId;
          bestSlug = slugTitle;
        }
      }

      if (bestId && bestScore >= 45) {
        matchedSeriesId = bestId;
        matchedSlugTitle = bestSlug;
        break;
      }
    } catch {
      // Try next title variant
    }
  }

  if (!matchedSeriesId) return { chapters: [], contentType: "comic" };

  try {
    const listUrl = `${WEEBCENTRAL_BASE}/series/${matchedSeriesId}/full-chapter-list`;
    const listRes = await fetch(listUrl, {
      headers: {
        ...WEEBCENTRAL_HEADERS,
        Referer: `${WEEBCENTRAL_BASE}/series/${matchedSeriesId}`,
      },
      signal: AbortSignal.timeout(8500),
    });
    if (!listRes.ok) return { chapters: [], contentType: "comic" };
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
        sourceId: "weebcentral",
      });
    }

    return {
      chapters: sortChaptersAsc(chapters),
      matchedTitle: matchedSlugTitle || undefined,
      contentType: detectMatchedContentType(matchedSlugTitle || ""),
    };
  } catch {
    return { chapters: [], contentType: "comic" };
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

// ─── 2. MangaPill Provider (Fast CDN, broad Manga & Manhwa library) ──────────

async function fetchMangaPillChapters(titles: string[]): Promise<ProviderResult> {
  const uniqueTitles = buildSearchVariants(titles);
  if (uniqueTitles.length === 0) return { chapters: [], contentType: "comic" };

  let matchedPath: string | null = null;
  let matchedSlugTitle: string | null = null;

  for (const title of uniqueTitles.slice(0, 4)) {
    try {
      const searchUrl = `${MANGAPILL_BASE}/search?q=${encodeURIComponent(title)}`;
      const res = await fetch(searchUrl, {
        headers: MANGAPILL_HEADERS,
        signal: AbortSignal.timeout(7000),
      });
      if (!res.ok) continue;
      const html = await res.text();

      const matches = [...html.matchAll(/href="(\/manga\/\d+\/([^"?#]+))"/gi)];
      if (matches.length === 0) continue;

      let bestPath: string | null = null;
      let bestSlug: string | null = null;
      let bestScore = 0;

      for (const m of matches) {
        const path = m[1];
        const slugTitle = decodeURIComponent(m[2]).replace(/-/g, " ");
        const score = scoreTitleMatch(slugTitle, title);
        if (score > bestScore) {
          bestScore = score;
          bestPath = path;
          bestSlug = slugTitle;
        }
      }

      if (bestPath && bestScore >= 45) {
        matchedPath = bestPath;
        matchedSlugTitle = bestSlug;
        break;
      }
    } catch {
      // Try next title variant
    }
  }

  if (!matchedPath) return { chapters: [], contentType: "comic" };

  try {
    const res = await fetch(`${MANGAPILL_BASE}${matchedPath}`, {
      headers: MANGAPILL_HEADERS,
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { chapters: [], contentType: "comic" };
    const html = await res.text();

    const regex = /href="(\/chapters\/[^"?#]+)"[^>]*>([^<]+)</gi;
    const seen = new Set<string>();
    const chapters: NormalizedChapter[] = [];

    for (const match of html.matchAll(regex)) {
      const chPath = match[1];
      const rawLabel = match[2].replace(/\s+/g, " ").trim();
      if (!chPath || seen.has(chPath)) continue;
      seen.add(chPath);

      const numMatch = rawLabel.match(/(?:chapter|ch\.?|ep\.?)\s*(\d+(?:\.\d+)?)/i);
      const numStr = numMatch ? numMatch[1] : rawLabel.match(/(\d+(?:\.\d+)?)/)?.[1] || rawLabel;

      chapters.push({
        id: encodeProviderPath("mp", chPath),
        chapter: numStr,
        volume: null,
        title: null,
        pages: 0,
        publishAt: null,
        scanlationGroup: "MangaPill",
        sourceId: "mangapill",
      });
    }

    return {
      chapters: sortChaptersAsc(chapters),
      matchedTitle: matchedSlugTitle || undefined,
      contentType: detectMatchedContentType(matchedSlugTitle || "", html),
    };
  } catch {
    return { chapters: [], contentType: "comic" };
  }
}

async function fetchMangaPillPages(encodedPath: string): Promise<string[]> {
  const chPath = decodeProviderPath(encodedPath);
  if (!chPath.startsWith("/chapters/")) {
    throw new Error("Invalid MangaPill chapter path");
  }
  const res = await fetch(`${MANGAPILL_BASE}${chPath}`, {
    headers: MANGAPILL_HEADERS,
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) {
    throw new Error(`MangaPill pages HTTP ${res.status}`);
  }
  const html = await res.text();
  const imgs = [...html.matchAll(/data-src="(https?:\/\/[^"]+)"/gi)]
    .map((m) => m[1])
    .filter((u) => /\.(png|jpe?g|webp|avif)(?:[?#]|$)/i.test(u));
  return Array.from(new Set(imgs));
}

// ─── 3. MangaKatana Provider (Huge Manhwa / Manhua / Manga catalog) ──────────

async function fetchMangaKatanaChapters(titles: string[]): Promise<ProviderResult> {
  const uniqueTitles = buildSearchVariants(titles);
  if (uniqueTitles.length === 0) return { chapters: [], contentType: "comic" };

  let matchedSeriesUrl: string | null = null;
  let matchedSlugTitle: string | null = null;

  for (const title of uniqueTitles.slice(0, 4)) {
    try {
      const searchUrl = `${MANGAKATANA_BASE}/?search=${encodeURIComponent(
        title
      )}&search_by=book_name`;
      const res = await fetch(searchUrl, {
        headers: MANGAKATANA_HEADERS,
        signal: AbortSignal.timeout(7500),
      });
      if (!res.ok) continue;

      // MangaKatana auto-redirects to the series page when there's a single exact hit
      if (/\/manga\/[^/]+$/i.test(res.url)) {
        matchedSeriesUrl = res.url.replace(/\/+$/, "");
        const slugPart = matchedSeriesUrl.split("/manga/")[1] || "";
        matchedSlugTitle = decodeURIComponent(slugPart).replace(/\.\d+$/, "").replace(/-/g, " ");
        break;
      }

      const html = await res.text();
      const matches = [
        ...html.matchAll(/href="(https:\/\/mangakatana\.com\/manga\/([^"/?#]+))"/gi),
      ];
      if (matches.length === 0) continue;

      let bestUrl: string | null = null;
      let bestSlug: string | null = null;
      let bestScore = 0;

      for (const m of matches) {
        const seriesUrl = m[1];
        const rawSlug = m[2].replace(/\.\d+$/, "").replace(/-/g, " ");
        const score = scoreTitleMatch(rawSlug, title);
        if (score > bestScore) {
          bestScore = score;
          bestUrl = seriesUrl;
          bestSlug = rawSlug;
        }
      }

      if (bestUrl && bestScore >= 45) {
        matchedSeriesUrl = bestUrl.replace(/\/+$/, "");
        matchedSlugTitle = bestSlug;
        break;
      }
    } catch {
      // Try next title variant
    }
  }

  if (!matchedSeriesUrl) return { chapters: [], contentType: "comic" };

  try {
    const res = await fetch(matchedSeriesUrl, {
      headers: MANGAKATANA_HEADERS,
      signal: AbortSignal.timeout(8500),
    });
    if (!res.ok) return { chapters: [], contentType: "comic" };
    const html = await res.text();

    const escapedPrefix = matchedSeriesUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(
      `href="(${escapedPrefix}/c[^"?#]+)"[^>]*>([^<]*)<`,
      "gi"
    );

    const seen = new Set<string>();
    const chapters: NormalizedChapter[] = [];

    for (const match of html.matchAll(regex)) {
      const fullUrl = match[1];
      const chPath = fullUrl.replace(MANGAKATANA_BASE, "");
      if (!chPath || seen.has(chPath)) continue;
      seen.add(chPath);

      const rawLabel = (match[2] || "").replace(/\s+/g, " ").trim();
      const pathNum = chPath.match(/\/c(\d+(?:\.\d+)?)/i)?.[1];
      const labelNum = rawLabel.match(/(?:chapter|ch\.?)\s*(\d+(?:\.\d+)?)/i)?.[1];
      const numStr = pathNum || labelNum || rawLabel;

      // Extract optional chapter title after ":" or "-"
      const titleMatch = rawLabel.match(/(?:chapter|ch\.?)\s*\d+(?:\.\d+)?\s*[:\-–]\s*(.+)$/i);

      chapters.push({
        id: encodeProviderPath("mk", chPath),
        chapter: numStr,
        volume: null,
        title: titleMatch ? titleMatch[1].trim() : null,
        pages: 0,
        publishAt: null,
        scanlationGroup: "MangaKatana",
        sourceId: "mangakatana",
      });
    }

    return {
      chapters: sortChaptersAsc(chapters),
      matchedTitle: matchedSlugTitle || undefined,
      contentType: detectMatchedContentType(matchedSlugTitle || ""),
    };
  } catch {
    return { chapters: [], contentType: "comic" };
  }
}

async function fetchMangaKatanaPages(encodedPath: string): Promise<string[]> {
  const chPath = decodeProviderPath(encodedPath);
  if (!chPath.startsWith("/manga/")) {
    throw new Error("Invalid MangaKatana chapter path");
  }
  const url = `${MANGAKATANA_BASE}${chPath}`;
  const res = await fetch(url, {
    headers: MANGAKATANA_HEADERS,
    signal: AbortSignal.timeout(9500),
  });
  if (!res.ok) {
    throw new Error(`MangaKatana pages HTTP ${res.status}`);
  }
  const html = await res.text();

  // MangaKatana embeds image URLs in JS array `var thzq = ['https://...','...'];` (or `ytaw`)
  const arrMatch =
    html.match(/var\s+thzq\s*=\s*\[([^\]]+)\]/i) ||
    html.match(/var\s+ytaw\s*=\s*\[([^\]]+)\]/i);
  if (!arrMatch) {
    return [];
  }

  const urls = [...arrMatch[1].matchAll(/['"](https?:\/\/[^'"]+)['"]/g)].map((m) => m[1]);
  return Array.from(new Set(urls));
}

// ─── 4. MangaDex Provider (Scanlations + HD / Data Saver) ────────────────────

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
  const uniqueTitles = buildSearchVariants(titles);
  if (uniqueTitles.length === 0) return null;

  for (const title of uniqueTitles.slice(0, 4)) {
    try {
      // Do NOT restrict to availableTranslatedLanguage[]=en so non-English / raw titles also resolve
      const qs = new URLSearchParams({
        title,
        limit: "10",
        "order[followedCount]": "desc",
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

const LANG_PRIORITY: Record<string, number> = {
  en: 100,
  "pt-br": 60,
  es: 58,
  "es-la": 56,
  id: 54,
  fr: 50,
  vi: 46,
  de: 44,
  it: 42,
  th: 40,
  ru: 38,
  ja: 35,
  ko: 34,
  zh: 32,
  "zh-hk": 31,
};

function getLangScore(lang: string | null | undefined): number {
  if (!lang) return 10;
  return LANG_PRIORITY[lang.toLowerCase()] ?? 20;
}

async function fetchMangaDexChapters(
  titles: string[],
  malId?: number,
  anilistId?: number
): Promise<{
  mangadexId: string | null;
  enChapters: NormalizedChapter[];
  allLangChapters: NormalizedChapter[];
}> {
  const mdId = await resolveMangaDexId(titles, malId, anilistId);
  if (!mdId) return { mangadexId: null, enChapters: [], allLangChapters: [] };

  const fetchFeed = async (offset: number, onlyEnglish: boolean) => {
    const params = new URLSearchParams({
      limit: "500",
      offset: String(offset),
      "order[chapter]": "asc",
    });
    if (onlyEnglish) {
      params.append("translatedLanguage[]", "en");
    }
    params.append("contentRating[]", "safe");
    params.append("contentRating[]", "suggestive");
    params.append("contentRating[]", "erotica");
    params.append("includes[]", "scanlation_group");
    return fetchMangaDexJson(`/manga/${mdId}/feed?${params.toString()}`, 9500);
  };

  // Fetch English feed + All-Languages feed in parallel
  const [enFirst, allFirst] = await Promise.all([
    fetchFeed(0, true).catch(() => null),
    fetchFeed(0, false).catch(() => null),
  ]);

  const enRaw: any[] = [...(enFirst?.data || [])];
  if (Number(enFirst?.total || 0) > 500 && enRaw.length === 500) {
    const enSecond = await fetchFeed(500, true).catch(() => null);
    if (enSecond?.data) enRaw.push(...enSecond.data);
  }

  const allRaw: any[] = [...(allFirst?.data || [])];
  if (Number(allFirst?.total || 0) > 500 && allRaw.length === 500 && enRaw.length === 0) {
    const allSecond = await fetchFeed(500, false).catch(() => null);
    if (allSecond?.data) allRaw.push(...allSecond.data);
  }

  const buildChapterMap = (items: any[], sourceId: MangaSourceId) => {
    const byChapter = new Map<string, NormalizedChapter & { _score: number }>();
    for (const item of items) {
      const attr = item?.attributes;
      if (!attr || attr.externalUrl || !attr.pages || attr.pages <= 0) continue;
      const lang = String(attr.translatedLanguage || "en").toLowerCase();
      const chapKey = String(attr.chapter ?? item.id);
      const score = getLangScore(lang) * 1000 + (attr.pages || 0);
      const existing = byChapter.get(chapKey);
      if (!existing || score > existing._score) {
        const groupRel = (item.relationships || []).find((r: any) => r.type === "scanlation_group");
        const baseGroup = groupRel?.attributes?.name || "MangaDex";
        const groupLabel =
          sourceId === "mangadex-all" && lang !== "en"
            ? `[${lang.toUpperCase()}] ${baseGroup}`
            : baseGroup;
        byChapter.set(chapKey, {
          id: item.id,
          chapter: attr.chapter || null,
          volume: attr.volume || null,
          title: attr.title || null,
          pages: attr.pages,
          publishAt: attr.publishAt || null,
          scanlationGroup: groupLabel,
          sourceId,
          language: lang,
          _score: score,
        });
      }
    }
    return sortChaptersAsc(
      Array.from(byChapter.values()).map(({ _score: _omit, ...ch }) => ch)
    );
  };

  const enChapters = buildChapterMap(enRaw, "mangadex");
  const allLangChapters = buildChapterMap(allRaw, "mangadex-all");

  return { mangadexId: mdId, enChapters, allLangChapters };
}

// ─── Multi-Server Merge (Auto / Best Channel) ────────────────────────────────

function mergeAllSources(sources: MangaSourceBundle[], preferNovel = false): NormalizedChapter[] {
  const nonEmpty = sources.filter((s) => s.chapters.length > 0);
  if (nonEmpty.length === 0) return [];

  const filtered = preferNovel
    ? nonEmpty.filter((s) => s.contentType === "novel")
    : nonEmpty.filter((s) => s.contentType !== "novel");
  const pool = filtered.length > 0 ? filtered : nonEmpty;

  if (pool.length === 1) return pool[0].chapters;

  // Prefer English sources first, then fall back to MangaDex (All Languages) for any missing chapters
  const priorityBonus: Record<MangaSourceId, number> = {
    weebcentral: 2500,
    mangapill: 2400,
    mangakatana: 2300,
    mangadex: 2200,
    "mangadex-all": 0,
  };

  const ranked = [...pool].sort((a, b) => {
    const aHasCh1 = a.chapters.some((c) => extractChapterNum(c.chapter) <= 1) ? 400 : 0;
    const bHasCh1 = b.chapters.some((c) => extractChapterNum(c.chapter) <= 1) ? 400 : 0;
    const scoreA = priorityBonus[a.id] + aHasCh1 + Math.min(a.chapters.length, 500);
    const scoreB = priorityBonus[b.id] + bHasCh1 + Math.min(b.chapters.length, 500);
    return scoreB - scoreA;
  });

  const byNum = new Map<string, NormalizedChapter>();
  for (const source of ranked) {
    for (const ch of source.chapters) {
      const num = extractChapterNum(ch.chapter);
      const key = Number.isFinite(num) ? String(num) : ch.id;
      if (!byNum.has(key)) {
        byNum.set(key, ch);
      }
    }
  }

  return sortChaptersAsc(Array.from(byNum.values()));
}

// GET /api/manga/chapters?title=...&romaji=...&alt=...&malId=...&anilistId=...&format=...
router.get("/chapters", async (req: Request, res: Response) => {
  try {
    const title = String(req.query.title || "").trim();
    const romaji = String(req.query.romaji || "").trim();
    const altRaw = String(req.query.alt || "").trim();
    const altTitles = altRaw
      ? altRaw
          .split("|")
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
    const malId = req.query.malId ? parseInt(String(req.query.malId), 10) : undefined;
    const anilistId = req.query.anilistId ? parseInt(String(req.query.anilistId), 10) : undefined;
    const requestedFormat = String(req.query.format || "").trim().toUpperCase();
    const preferNovel = requestedFormat === "NOVEL";

    const cacheKey = `v4:${requestedFormat}:${anilistId || ""}:${malId || ""}:${title}:${romaji}:${altTitles.slice(0, 2).join(",")}`;
    const cached = getCached(chapterListCache, cacheKey);
    if (cached) {
      return res.json(cached);
    }

    const titles = [title, romaji, ...altTitles];
    const emptyProvider: ProviderResult = { chapters: [], contentType: "comic" };
    const [wcRes, mpRes, mkRes, mdRes] = await Promise.all([
      fetchWeebCentralChapters(titles).catch(() => emptyProvider),
      fetchMangaPillChapters(titles).catch(() => emptyProvider),
      fetchMangaKatanaChapters(titles).catch(() => emptyProvider),
      fetchMangaDexChapters(titles, malId, anilistId).catch(() => ({
        mangadexId: null,
        enChapters: [] as NormalizedChapter[],
        allLangChapters: [] as NormalizedChapter[],
      })),
    ]);

    const allSources: MangaSourceBundle[] = [
      {
        id: "weebcentral",
        name: "WeebCentral",
        chapters: wcRes.chapters,
        contentType: wcRes.contentType,
        matchedTitle: wcRes.matchedTitle,
      },
      {
        id: "mangapill",
        name: "MangaPill",
        chapters: mpRes.chapters,
        contentType: mpRes.contentType,
        matchedTitle: mpRes.matchedTitle,
      },
      {
        id: "mangakatana",
        name: "MangaKatana",
        chapters: mkRes.chapters,
        contentType: mkRes.contentType,
        matchedTitle: mkRes.matchedTitle,
      },
      {
        id: "mangadex",
        name: "MangaDex (EN)",
        chapters: mdRes.enChapters,
        contentType: "comic",
      },
    ];

    // Include MangaDex (All Languages) whenever it adds extra chapters or when English is unavailable
    if (mdRes.allLangChapters.length > 0 && mdRes.allLangChapters.length >= mdRes.enChapters.length) {
      allSources.push({
        id: "mangadex-all",
        name: "MangaDex (All Langs)",
        chapters: mdRes.allLangChapters,
        contentType: "comic",
      });
    }

    const availableSources = allSources.filter((s) => s.chapters.length > 0);
    const chapters = mergeAllSources(availableSources, preferNovel);
    const result = {
      mangadexId: mdRes.mangadexId,
      chapters,
      sources: availableSources,
    };

    setCached(chapterListCache, cacheKey, result, CHAPTER_LIST_TTL_MS);
    return res.json(result);
  } catch (err: any) {
    console.warn("[MangaRoute] chapters error:", err.message);
    return res.json({ mangadexId: null, chapters: [], sources: [] });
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
      const payload = {
        pages,
        dataSaverPages: [],
        referer: `${WEEBCENTRAL_BASE}/`,
        sourceId: "weebcentral" as MangaSourceId,
      };
      setCached(chapterPagesCache, chapterId, payload, CHAPTER_PAGES_TTL_MS);
      return res.json(payload);
    }

    if (chapterId.startsWith("mp:")) {
      const encoded = chapterId.slice(3);
      const pages = await fetchMangaPillPages(encoded);
      if (pages.length === 0) {
        return res.status(404).json({ error: "Chapter pages unavailable" });
      }
      const payload = {
        pages,
        dataSaverPages: [],
        referer: `${MANGAPILL_BASE}/`,
        sourceId: "mangapill" as MangaSourceId,
      };
      setCached(chapterPagesCache, chapterId, payload, CHAPTER_PAGES_TTL_MS);
      return res.json(payload);
    }

    if (chapterId.startsWith("mk:")) {
      const encoded = chapterId.slice(3);
      const pages = await fetchMangaKatanaPages(encoded);
      if (pages.length === 0) {
        return res.status(404).json({ error: "Chapter pages unavailable" });
      }
      const payload = {
        pages,
        dataSaverPages: [],
        referer: `${MANGAKATANA_BASE}/`,
        sourceId: "mangakatana" as MangaSourceId,
      };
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

    const payload = {
      pages,
      dataSaverPages,
      referer: "https://mangadex.org/",
      sourceId: "mangadex" as MangaSourceId,
    };
    setCached(chapterPagesCache, chapterId, payload, CHAPTER_PAGES_TTL_MS);
    return res.json(payload);
  } catch (err: any) {
    console.warn("[MangaRoute] pages error:", err.message);
    return res.status(502).json({ error: "Failed to fetch chapter pages" });
  }
});

export default router;

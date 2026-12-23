import type { SkipInterval, StreamServer, SubtitleTrack } from "@/types";

export interface MegaPlayResolverOptions {
  buildProxyUrls: (targetUrl: string, referer?: string) => string[];
  buildStreamProxyUrl: (targetUrl: string, referer?: string) => string;
  fresh?: boolean;
}

interface MegaPlayRawTrack {
  file?: string;
  label?: string;
  kind?: string;
  default?: boolean;
}

interface MegaPlaySourcesResponse {
  sources?: { file?: string } | Array<{ file?: string }>;
  enc?: string;
  tracks?: MegaPlayRawTrack[];
  intro?: { start?: number; end?: number } | null;
  outro?: { start?: number; end?: number } | null;
}

const MEGAPLAY_PARENT_REFERER = "https://gogoanime.me.uk/";
const MEGAPLAY_MEDIA_REFERER = "https://megaplay.buzz/";
const REQUEST_TIMEOUT_MS = 8500;
const CACHE_TTL_MS = 3 * 60 * 1000;
const MAX_CACHE_ENTRIES = 30;

// Mutable cache so we can self-heal if MegaPlay rotates its client-side AES constants
let cachedEncKey = "i?LMTAx0Q6,:}50U";
let cachedEncIv = "W0;27ToaUpl_P%'c";

const serverCache = new Map<string, { expiresAt: number; servers: StreamServer[] }>();
const inFlightRequests = new Map<string, Promise<StreamServer[]>>();

function sanitizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("//")) {
    return `https:${trimmed.replace(/^\/+/, "//")}`;
  }
  return trimmed
    .replace(/^https?:\/{3,}/i, "https://")
    .replace(/^https:https:\/\//i, "https://")
    .replace(/^http:\/\//i, "https://");
}

function padKeyBytes(str: string, len: number): Uint8Array<ArrayBuffer> {
  const encoded = new TextEncoder().encode(str);
  const buf = new ArrayBuffer(len);
  const out = new Uint8Array(buf);
  out.set(encoded.subarray(0, Math.min(len, encoded.length)));
  return out;
}

function b64UrlToBytes(enc: string): Uint8Array<ArrayBuffer> {
  let b64 = enc.trim().replace(/-/g, "+").replace(/_/g, "/");
  const mod = b64.length % 4;
  if (mod) b64 += "====".slice(mod);
  const binary = atob(b64);
  const buf = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function decryptMegaPlayEnc(
  enc: string,
  keyStr: string,
  ivStr: string
): Promise<string | null> {
  if (typeof window === "undefined" || !window.crypto?.subtle) return null;
  try {
    const key = await window.crypto.subtle.importKey(
      "raw",
      padKeyBytes(keyStr, 32),
      { name: "AES-CBC" },
      false,
      ["decrypt"]
    );
    const decrypted = await window.crypto.subtle.decrypt(
      { name: "AES-CBC", iv: padKeyBytes(ivStr, 16) },
      key,
      b64UrlToBytes(enc)
    );
    const text = new TextDecoder().decode(decrypted);
    const parsed = JSON.parse(text) as { file?: unknown };
    return typeof parsed?.file === "string" && parsed.file.trim()
      ? sanitizeUrl(parsed.file)
      : null;
  } catch {
    return null;
  }
}

async function fetchTextThroughProxy(
  targetUrl: string,
  referer: string,
  options: MegaPlayResolverOptions
): Promise<string | null> {
  const candidates = options.buildProxyUrls(targetUrl, referer);
  for (const proxyUrl of candidates) {
    try {
      const res = await fetch(proxyUrl, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!res.ok) continue;
      const text = await res.text();
      if (text && text.trim()) return text;
    } catch {
      // Try next proxy candidate
    }
  }
  return null;
}

async function refreshKeysFromEmbedHtml(
  html: string,
  options: MegaPlayResolverOptions
): Promise<boolean> {
  const scriptMatch = html.match(/https?:\/\/megaplay\.buzz\/lib\/e1-player[^"'\s<>]*/i);
  if (!scriptMatch?.[0]) return false;

  const js = await fetchTextThroughProxy(scriptMatch[0], MEGAPLAY_MEDIA_REFERER, options);
  if (!js) return false;

  const keyMatch = js.match(/SOURCE_ENC_KEY\s*=\s*"([^"]+)"/);
  const ivMatch = js.match(/SOURCE_ENC_IV\s*=\s*"([^"]+)"/);
  if (!keyMatch?.[1] || !ivMatch?.[1]) return false;

  const changed = keyMatch[1] !== cachedEncKey || ivMatch[1] !== cachedEncIv;
  cachedEncKey = keyMatch[1];
  cachedEncIv = ivMatch[1];
  return changed;
}

function inferLangCodeFromLabel(label: string): string {
  const lower = label.toLowerCase();
  if (/\benglish\b/.test(lower)) return "en";
  if (/\barabic\b/.test(lower)) return "ar";
  if (/\bfrench\b|fran[cç]ais/.test(lower)) return "fr";
  if (/\bgerman\b|deutsch/.test(lower)) return "de";
  if (/\bitalian\b|italiano/.test(lower)) return "it";
  if (/\bportuguese\b|portugu[eê]s/.test(lower)) return "pt";
  if (/\brussian\b/.test(lower)) return "ru";
  if (/\bspanish\b|espa[nñ]ol/.test(lower)) return "es";
  if (/\bjapanese\b/.test(lower)) return "ja";
  if (/\bindonesian\b/.test(lower)) return "id";
  if (/\bthai\b/.test(lower)) return "th";
  if (/\bvietnamese\b/.test(lower)) return "vi";
  if (/\bkorean\b/.test(lower)) return "ko";
  if (/\bchinese\b/.test(lower)) return "zh";
  return "und";
}

function normalizeTracks(
  rawTracks: MegaPlayRawTrack[] | undefined,
  options: MegaPlayResolverOptions
): { subtitles: SubtitleTrack[]; thumbnails?: string } {
  if (!Array.isArray(rawTracks)) return { subtitles: [] };

  const scored: Array<{ track: SubtitleTrack; priority: number }> = [];
  let thumbnails: string | undefined;

  for (let i = 0; i < rawTracks.length; i++) {
    const raw = rawTracks[i];
    const url = sanitizeUrl(raw?.file || "");
    if (!url || !url.startsWith("http")) continue;

    const kind = (raw?.kind || "").toLowerCase();
    if (kind === "thumbnails") {
      if (!thumbnails) {
        thumbnails = options.buildStreamProxyUrl(url, MEGAPLAY_MEDIA_REFERER);
      }
      continue;
    }

    const isCaption =
      kind === "captions" ||
      kind === "subtitles" ||
      (/\.(?:vtt|srt)(?:$|\?)/i.test(url) && !/thumbnail/i.test(url));
    if (!isCaption) continue;

    const rawLabel = (raw?.label || "").trim();
    const isEnglish = /\benglish\b/i.test(rawLabel) || (!rawLabel && Boolean(raw?.default));
    const isSigns = /signs\s*&?\s*songs/i.test(rawLabel);
    const label = isEnglish
      ? isSigns
        ? "English (Signs & Songs)"
        : "English"
      : rawLabel.replace(/\s*\((?:SRT|ASS|VTT)\)\s*/gi, "").trim() || "Subtitles";
    const lang = inferLangCodeFromLabel(label);

    let priority = 0;
    if (isEnglish && !isSigns) priority += 100;
    else if (isEnglish) priority += 40;
    if (raw?.default && isEnglish && !isSigns) priority += 20;

    scored.push({
      priority,
      track: {
        id: `megaplay-sub-track-${i}`,
        url: options.buildStreamProxyUrl(url, MEGAPLAY_MEDIA_REFERER),
        label,
        lang: lang === "und" && isEnglish ? "en" : lang,
        type: "vtt",
      },
    });
  }

  scored.sort((a, b) => b.priority - a.priority);
  return {
    subtitles: scored.map((item) => item.track),
    ...(thumbnails ? { thumbnails } : {}),
  };
}

function normalizeSkips(data: MegaPlaySourcesResponse): SkipInterval[] {
  const entries: Array<[keyof Pick<MegaPlaySourcesResponse, "intro" | "outro">, "op" | "ed"]> = [
    ["intro", "op"],
    ["outro", "ed"],
  ];
  const skips: SkipInterval[] = [];
  for (const [key, type] of entries) {
    const seg = data[key];
    const start = Number(seg?.start);
    const end = Number(seg?.end);
    if (Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start + 15) {
      skips.push({ type, start, end, episodeLength: 0, source: "stream" });
    }
  }
  return skips;
}

async function fetchMegaPlayCategory(
  malId: number,
  episodeNum: number,
  category: "SUB" | "DUB",
  options: MegaPlayResolverOptions
): Promise<StreamServer | null> {
  const mode = category === "DUB" ? "dub" : "sub";
  const embedUrl = `https://megaplay.buzz/stream/mal/${malId}/${episodeNum}/${mode}`;

  const html = await fetchTextThroughProxy(embedUrl, MEGAPLAY_PARENT_REFERER, options);
  if (!html) return null;

  const dataId = html.match(/data-id="(\d+)"/)?.[1];
  if (!dataId) return null;

  const sourcesText = await fetchTextThroughProxy(
    `https://megaplay.buzz/stream/getSources?id=${dataId}`,
    embedUrl,
    options
  );
  if (!sourcesText) return null;

  let json: MegaPlaySourcesResponse | null = null;
  try {
    json = JSON.parse(sourcesText) as MegaPlaySourcesResponse;
  } catch {
    return null;
  }
  if (!json) return null;

  let streamUrl: string | null = null;
  if (json.sources && !Array.isArray(json.sources) && typeof json.sources.file === "string") {
    streamUrl = sanitizeUrl(json.sources.file);
  } else if (Array.isArray(json.sources) && typeof json.sources[0]?.file === "string") {
    streamUrl = sanitizeUrl(json.sources[0].file);
  } else if (typeof json.enc === "string" && json.enc.trim()) {
    streamUrl = await decryptMegaPlayEnc(json.enc, cachedEncKey, cachedEncIv);
    if (!streamUrl) {
      const updated = await refreshKeysFromEmbedHtml(html, options);
      if (updated) {
        streamUrl = await decryptMegaPlayEnc(json.enc, cachedEncKey, cachedEncIv);
      }
    }
  }

  if (!streamUrl || !streamUrl.startsWith("http")) return null;

  const { subtitles, thumbnails } = normalizeTracks(json.tracks, options);
  const skips = normalizeSkips(json);

  return {
    id: `megaplay-${mode}-0`,
    name: "Zenith HD",
    category,
    url: options.buildStreamProxyUrl(streamUrl, MEGAPLAY_MEDIA_REFERER),
    type: "hls",
    quality: "Auto",
    subtitles,
    ...(thumbnails ? { thumbnails } : {}),
    ...(skips.length > 0 ? { skips } : {}),
  };
}

function storeCachedServers(cacheKey: string, servers: StreamServer[]): void {
  if (servers.length === 0) return;

  if (serverCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = serverCache.keys().next().value;
    if (oldestKey) serverCache.delete(oldestKey);
  }

  serverCache.set(cacheKey, {
    expiresAt: Date.now() + CACHE_TTL_MS,
    servers,
  });
}

/**
 * Resolves full-catalog adaptive 1080p HLS streams (with soft English WebVTT subtitles,
 * storyboard hover thumbnails, intro/outro skip markers, and English DUB) directly from
 * MegaPlay by MyAnimeList ID via the Cloudflare Worker proxy.
 */
export async function resolveMegaPlayClient(
  malId: number,
  episodeNum: number,
  options: MegaPlayResolverOptions
): Promise<StreamServer[]> {
  if (!malId || malId <= 0 || !episodeNum || episodeNum <= 0) return [];

  const cacheKey = `${malId}:${episodeNum}`;
  if (!options.fresh) {
    const cached = serverCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.servers;
    }
    const existing = inFlightRequests.get(cacheKey);
    if (existing) return existing;
  }

  const task = Promise.all([
    fetchMegaPlayCategory(malId, episodeNum, "SUB", options),
    fetchMegaPlayCategory(malId, episodeNum, "DUB", options),
  ])
    .then(([subServer, dubServer]) => {
      const resolved = [subServer, dubServer].filter((s): s is StreamServer => Boolean(s));
      storeCachedServers(cacheKey, resolved);
      return resolved;
    })
    .catch(() => [] as StreamServer[])
    .finally(() => {
      inFlightRequests.delete(cacheKey);
    });

  if (!options.fresh) {
    inFlightRequests.set(cacheKey, task);
  }
  return task;
}

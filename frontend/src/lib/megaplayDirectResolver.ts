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

function fetchWithTimeout(url: string, timeoutMs: number): Promise<Response> {
  if (typeof AbortController === "undefined") {
    return fetch(url);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { signal: controller.signal }).finally(() => {
    clearTimeout(timer);
  });
}

// ── Pure-JS AES-256-CBC fallback (for mobile WebViews without crypto.subtle) ──
function gfMul(a: number, b: number): number {
  let p = 0;
  let x = a;
  let y = b;
  for (let i = 0; i < 8; i++) {
    if (y & 1) p ^= x;
    const hi = x & 0x80;
    x = (x << 1) & 0xff;
    if (hi) x ^= 0x1b;
    y >>= 1;
  }
  return p;
}

function rotl8(x: number, n: number): number {
  return ((x << n) | (x >>> (8 - n))) & 0xff;
}

const AES_SBOX = new Uint8Array(256);
const AES_INV_SBOX = new Uint8Array(256);
(() => {
  const gfInv = new Uint8Array(256);
  for (let a = 1; a < 256; a++) {
    for (let b = 1; b < 256; b++) {
      if (gfMul(a, b) === 1) {
        gfInv[a] = b;
        break;
      }
    }
  }
  for (let a = 0; a < 256; a++) {
    const inv = gfInv[a];
    const s = inv ^ rotl8(inv, 1) ^ rotl8(inv, 2) ^ rotl8(inv, 3) ^ rotl8(inv, 4) ^ 0x63;
    AES_SBOX[a] = s;
    AES_INV_SBOX[s] = a;
  }
})();

const AES_RCON = [0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40];

function aes256ExpandKey(key: Uint8Array): Uint8Array {
  // 15 round keys * 16 bytes = 240 bytes (Nk = 8, Nr = 14)
  const w = new Uint8Array(240);
  w.set(key.subarray(0, 32), 0);
  const tmp = new Uint8Array(4);
  for (let i = 8; i < 60; i++) {
    const off = (i - 1) * 4;
    tmp[0] = w[off];
    tmp[1] = w[off + 1];
    tmp[2] = w[off + 2];
    tmp[3] = w[off + 3];
    if (i % 8 === 0) {
      const t = tmp[0];
      tmp[0] = AES_SBOX[tmp[1]] ^ AES_RCON[i / 8 - 1];
      tmp[1] = AES_SBOX[tmp[2]];
      tmp[2] = AES_SBOX[tmp[3]];
      tmp[3] = AES_SBOX[t];
    } else if (i % 8 === 4) {
      tmp[0] = AES_SBOX[tmp[0]];
      tmp[1] = AES_SBOX[tmp[1]];
      tmp[2] = AES_SBOX[tmp[2]];
      tmp[3] = AES_SBOX[tmp[3]];
    }
    const dst = i * 4;
    const prev = (i - 8) * 4;
    w[dst] = w[prev] ^ tmp[0];
    w[dst + 1] = w[prev + 1] ^ tmp[1];
    w[dst + 2] = w[prev + 2] ^ tmp[2];
    w[dst + 3] = w[prev + 3] ^ tmp[3];
  }
  return w;
}

function aesAddRoundKey(s: Uint8Array, rk: Uint8Array, round: number): void {
  const off = round * 16;
  for (let i = 0; i < 16; i++) s[i] ^= rk[off + i];
}

function aesInvShiftRows(s: Uint8Array): void {
  // Column-major 4x4 state
  let t = s[13];
  s[13] = s[9];
  s[9] = s[5];
  s[5] = s[1];
  s[1] = t;

  t = s[2];
  s[2] = s[10];
  s[10] = t;
  t = s[6];
  s[6] = s[14];
  s[14] = t;

  t = s[3];
  s[3] = s[7];
  s[7] = s[11];
  s[11] = s[15];
  s[15] = t;
}

function aesInvSubBytes(s: Uint8Array): void {
  for (let i = 0; i < 16; i++) s[i] = AES_INV_SBOX[s[i]];
}

function aesInvMixColumns(s: Uint8Array): void {
  for (let c = 0; c < 4; c++) {
    const i = c * 4;
    const a0 = s[i];
    const a1 = s[i + 1];
    const a2 = s[i + 2];
    const a3 = s[i + 3];
    s[i] = gfMul(a0, 14) ^ gfMul(a1, 11) ^ gfMul(a2, 13) ^ gfMul(a3, 9);
    s[i + 1] = gfMul(a0, 9) ^ gfMul(a1, 14) ^ gfMul(a2, 11) ^ gfMul(a3, 13);
    s[i + 2] = gfMul(a0, 13) ^ gfMul(a1, 9) ^ gfMul(a2, 14) ^ gfMul(a3, 11);
    s[i + 3] = gfMul(a0, 11) ^ gfMul(a1, 13) ^ gfMul(a2, 9) ^ gfMul(a3, 14);
  }
}

export function decryptAes256CbcFallback(
  ciphertext: Uint8Array,
  keyBytes: Uint8Array,
  ivBytes: Uint8Array
): Uint8Array | null {
  if (
    ciphertext.length === 0 ||
    ciphertext.length % 16 !== 0 ||
    keyBytes.length !== 32 ||
    ivBytes.length !== 16
  ) {
    return null;
  }
  const rk = aes256ExpandKey(keyBytes);
  const out = new Uint8Array(ciphertext.length);
  const state = new Uint8Array(16);

  for (let off = 0; off < ciphertext.length; off += 16) {
    state.set(ciphertext.subarray(off, off + 16), 0);
    aesAddRoundKey(state, rk, 14);
    for (let round = 13; round >= 1; round--) {
      aesInvShiftRows(state);
      aesInvSubBytes(state);
      aesAddRoundKey(state, rk, round);
      aesInvMixColumns(state);
    }
    aesInvShiftRows(state);
    aesInvSubBytes(state);
    aesAddRoundKey(state, rk, 0);

    for (let j = 0; j < 16; j++) {
      out[off + j] = state[j] ^ (off === 0 ? ivBytes[j] : ciphertext[off - 16 + j]);
    }
  }

  const pad = out[out.length - 1];
  if (pad < 1 || pad > 16 || pad > out.length) return null;
  for (let i = out.length - pad; i < out.length; i++) {
    if (out[i] !== pad) return null;
  }
  return out.subarray(0, out.length - pad);
}

function parseDecryptedFileUrl(bytes: Uint8Array): string | null {
  const text = new TextDecoder().decode(bytes);
  const parsed = JSON.parse(text) as { file?: unknown };
  return typeof parsed?.file === "string" && parsed.file.trim()
    ? sanitizeUrl(parsed.file)
    : null;
}

async function decryptMegaPlayEnc(
  enc: string,
  keyStr: string,
  ivStr: string
): Promise<string | null> {
  const keyBytes = padKeyBytes(keyStr, 32);
  const ivBytes = padKeyBytes(ivStr, 16);
  let cipherBytes: Uint8Array<ArrayBuffer>;
  try {
    cipherBytes = b64UrlToBytes(enc);
  } catch {
    return null;
  }

  if (typeof window !== "undefined" && window.crypto?.subtle) {
    try {
      const key = await window.crypto.subtle.importKey(
        "raw",
        keyBytes,
        { name: "AES-CBC" },
        false,
        ["decrypt"]
      );
      const decrypted = await window.crypto.subtle.decrypt(
        { name: "AES-CBC", iv: ivBytes },
        key,
        cipherBytes
      );
      const url = parseDecryptedFileUrl(new Uint8Array(decrypted));
      if (url) return url;
    } catch {
      // Fall through to pure-JS AES-256-CBC fallback
    }
  }

  try {
    const plain = decryptAes256CbcFallback(cipherBytes, keyBytes, ivBytes);
    if (!plain) return null;
    return parseDecryptedFileUrl(plain);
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
      const res = await fetchWithTimeout(proxyUrl, REQUEST_TIMEOUT_MS);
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

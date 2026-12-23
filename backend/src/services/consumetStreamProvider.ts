import crypto from "crypto";
import https from "https";
import { ANIME } from "@consumet/extensions";
import axios from "axios";
import NodeCache from "node-cache";

// Dedicated IPv4 non-keepAlive agent avoids Apache keep-alive "socket hang up" errors on animeheaven.me
const animeHeavenHttpsAgent = new https.Agent({ keepAlive: false, family: 4 });
import {
  StreamProvider,
  StreamResult,
  StreamServer,
  MultiStreamResult,
  SubtitleTrack,
  SkipInterval,
} from "./streamProvider";
import { jikanService } from "./jikanService";
import { getKnownStreams } from "./knownStreamRegistry";

// Cache resolved slugs for 7 days (exact MAL mappings never change), 3 min for streams
const slugCache = new NodeCache({ stdTTL: 7 * 24 * 3600, checkperiod: 600 });
const streamCache = new NodeCache({ stdTTL: 180, checkperiod: 60 });

interface AnimeMetadata {
  malId: number;
  title: string;
  titleEnglish: string | null;
  titleJapanese: string | null;
  synonyms: string[];
  year: number | null;
  type: string;
  episodes: number | null;
  isAdult: boolean;
}

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const KAA_HEADERS: Record<string, string> = {
  "User-Agent": USER_AGENT,
  Accept: "application/json, text/plain, */*",
  "Accept-Language": "en-US,en;q=0.9",
  "sec-ch-ua": '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
  "sec-ch-ua-mobile": "?0",
  "sec-ch-ua-platform": '"Windows"',
  "sec-fetch-dest": "empty",
  "sec-fetch-mode": "cors",
  "sec-fetch-site": "same-origin",
  Referer: "https://kaa.lt/",
};

/**
 * Multi-provider English SUB + DUB stream aggregator.
 * Resolves accurate anime seasons/titles via MALSync + AniList/Jikan metadata
 * and extracts both SUB (Japanese Audio + English Subtitles) and DUB (English Audio)
 * streams from KickAssAnime (kaa.lt) and AnimeHeaven (animeheaven.me).
 */
export class ConsumetStreamProvider implements StreamProvider {
  private kaa: any;
  private animeUnity: any;
  private readonly providerTimeoutMs = 8500;
  private readonly animeggSlugCache = new Map<number, { slug: string; expiresAt: number }>();
  private megaplayEncKey = "i?LMTAx0Q6,:}50U";
  private megaplayEncIv = "W0;27ToaUpl_P%'c";

  constructor() {
    this.kaa = new ANIME.KickAssAnime();
    this.kaa.baseUrl = "https://kaa.lt";
    this.animeUnity = new ANIME.AnimeUnity();
    this.animeUnity.client.defaults.headers.common["User-Agent"] = USER_AGENT;
    this.animeUnity.client.defaults.headers.common["Accept"] =
      "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8";
    this.animeUnity.client.defaults.headers.common["Accept-Language"] = "en-US,en;q=0.9";
    this.animeUnity.client.defaults.headers.common["Referer"] = "https://www.animeunity.to/";
    this.animeUnity.client.defaults.timeout = 8000;
    console.log(
      `[StreamProvider] Initialized providers: KickAssAnime (SUB & DUB) + AnimeHeaven (Hard-Sub) + ZokoAnime (SUB & DUB) + AnimeUnity (SUB)`
    );
  }

  // ─── URL & Subtitle Helpers ───────────────────────────────

  private sanitizeUrl(rawUrl: string): string {
    const trimmed = rawUrl.trim();
    if (trimmed.startsWith("//")) {
      return `https:${trimmed.replace(/^\/+/, "//")}`;
    }
    return trimmed
      .replace(/^https?:\/{3,}/i, "https://")
      .replace(/^https:https:\/\//i, "https://")
      .replace(/^http:\/\//i, "https://");
  }

  private proxyUrl(
    url: string,
    audioPref?: "jpn" | "eng",
    customReferer?: string,
    quality?: string
  ): string {
    const clean = this.sanitizeUrl(url);
    let proxied = `/api/stream/proxy?url=${encodeURIComponent(clean)}`;
    if (audioPref) {
      proxied += `&audio=${audioPref}`;
    }
    if (customReferer) {
      proxied += `&referer=${encodeURIComponent(customReferer)}`;
    }
    if (quality) {
      proxied += `&quality=${encodeURIComponent(quality)}`;
    }
    return proxied;
  }

  private decodeHtmlEntities(text: string): string {
    const entities: Record<string, string> = {
      "&amp;": "&",
      "&lt;": "<",
      "&gt;": ">",
      "&quot;": '"',
      "&#39;": "'",
      "&#x27;": "'",
      "&#x2F;": "/",
      "&#x60;": "`",
      "&#x3D;": "=",
    };
    return text.replace(/&[#\w]+;/g, (entity) => entities[entity] || entity);
  }

  private normalizeSubtitles(
    subtitles: Array<{ url: string; lang: string; label?: string; id?: string }> | undefined
  ): SubtitleTrack[] {
    if (!subtitles?.length) return [];

    const seenUrls = new Set<string>();
    const rawItems: Array<SubtitleTrack & { isEnglish: boolean }> = [];

    for (const sub of subtitles) {
      if (!sub?.url) continue;
      const cleanUrl = this.sanitizeUrl(sub.url);
      if (seenUrls.has(cleanUrl)) continue;
      seenUrls.add(cleanUrl);

      const rawLang = typeof sub.lang === "string" ? sub.lang.trim() : "und";
      const rawLabel = typeof sub.label === "string" ? sub.label.trim() : "";

      const match = rawLang.match(/^(.*)\s\(([^()]+)\)$/);
      const baseLabel = (rawLabel || match?.[1] || rawLang || "Subtitle").trim();
      const baseLang = (match?.[2] || rawLang || "en").trim();

      const combined = `${baseLabel} ${baseLang}`.toLowerCase();
      const isEnglish =
        /(^|[-_\s])(en|eng|english|en-us|en-gb)($|[-_\s])/i.test(combined) ||
        /_en\.(vtt|srt)/i.test(cleanUrl);

      rawItems.push({
        id: sub.id,
        url: this.proxyUrl(cleanUrl),
        label: isEnglish ? "English" : baseLabel,
        lang: isEnglish ? "en" : baseLang.toLowerCase().slice(0, 5),
        // Our proxy converts all SRT/VTT files into valid WEBVTT
        type: "vtt",
        isEnglish,
      });
    }

    // Sort English tracks first
    rawItems.sort((a, b) => Number(b.isEnglish) - Number(a.isEnglish));

    // Disambiguate duplicate labels so Vidstack shows each track clearly
    const labelCounts = new Map<string, number>();
    return rawItems.map((item, idx) => {
      const count = (labelCounts.get(item.label) || 0) + 1;
      labelCounts.set(item.label, count);
      const finalLabel = count > 1 ? `${item.label} (${count})` : item.label;
      return {
        id: item.id || `sub-${item.lang}-${idx}`,
        url: item.url,
        label: finalLabel,
        lang: item.lang,
        type: "vtt",
      };
    });
  }

  // ─── Metadata & Title Matching ────────────────────────────

  private async getAnimeMetadata(malId: number): Promise<AnimeMetadata | null> {
    try {
      const res = await jikanService.getAnimeDetails(malId);
      const data = res?.data;
      if (!data) return null;

      const year =
        data.year ||
        (data.aired?.from ? new Date(data.aired.from).getFullYear() : null) ||
        null;

      const synonyms: string[] = [];
      if (Array.isArray(data.title_synonyms)) {
        synonyms.push(...data.title_synonyms);
      }
      if (Array.isArray(data.titles)) {
        for (const t of data.titles) {
          if (t?.title) synonyms.push(t.title);
        }
      }

      const ratingStr = String(data.rating || "");
      const genreNames = [
        ...(Array.isArray(data.genres) ? data.genres : []),
        ...(Array.isArray(data.explicit_genres) ? data.explicit_genres : []),
      ].map((g: any) => String(g?.name || "").toLowerCase());
      const isAdult =
        /\b(?:rx|r\+)\b|hentai/i.test(ratingStr) ||
        genreNames.some((g) => g === "hentai" || g === "erotica");

      return {
        malId,
        title: data.title,
        titleEnglish: data.title_english || null,
        titleJapanese: data.title_japanese || null,
        synonyms: [...new Set(synonyms.filter(Boolean))],
        year: year && !isNaN(year) ? year : null,
        type: (data.type || "TV").toUpperCase(),
        episodes: data.episodes || null,
        isAdult,
      };
    } catch (err) {
      console.warn(`[StreamProvider] Metadata lookup failed for MAL ${malId}:`, (err as Error).message);
      return null;
    }
  }

  private normalizeTitleForMatch(str: string): string {
    return str
      .toLowerCase()
      .replace(/[\u2018\u2019'`]/g, "")
      .replace(/\b2nd\s+season\b/g, "season 2")
      .replace(/\b3rd\s+season\b/g, "season 3")
      .replace(/\b4th\s+season\b/g, "season 4")
      .replace(/\b5th\s+season\b/g, "season 5")
      .replace(/\bseason\s+0*(\d+)\b/g, "season $1")
      .replace(/\bpart\s+0*(\d+)\b/g, "part $1")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  private extractSeasonNumber(normTitle: string): number {
    const m =
      normTitle.match(/\bseason\s+(\d+)\b/) ||
      normTitle.match(/\bs(\d+)\b/) ||
      normTitle.match(/\b(\d+)\s+season\b/);
    if (m) return parseInt(m[1], 10);
    if (/\b(?:ii|2)\b$/.test(normTitle)) return 2;
    if (/\b(?:iii|3)\b$/.test(normTitle)) return 3;
    if (/\b(?:iv|4)\b$/.test(normTitle)) return 4;
    return 1;
  }

  private scoreCandidate(
    meta: AnimeMetadata,
    candidateTitles: (string | null | undefined)[],
    candidateYear?: number | string | null,
    candidateType?: string | null
  ): number {
    const targetTitles = [meta.title, meta.titleEnglish, ...meta.synonyms]
      .filter((t): t is string => Boolean(t))
      .map((t) => this.normalizeTitleForMatch(t));

    const candNorms = candidateTitles
      .filter((t): t is string => Boolean(t && t !== "undefined"))
      .map((t) => this.normalizeTitleForMatch(t));

    if (candNorms.length === 0 || targetTitles.length === 0) return -999;

    const targetSeason = Math.max(...targetTitles.map((t) => this.extractSeasonNumber(t)));
    const candSeason = Math.max(...candNorms.map((t) => this.extractSeasonNumber(t)));

    let bestTitleScore = 0;
    for (const tNorm of targetTitles) {
      for (const cNorm of candNorms) {
        if (tNorm === cNorm) {
          bestTitleScore = Math.max(bestTitleScore, 100);
        } else if (tNorm.includes(cNorm) || cNorm.includes(tNorm)) {
          const ratio = Math.min(tNorm.length, cNorm.length) / Math.max(tNorm.length, cNorm.length);
          bestTitleScore = Math.max(bestTitleScore, Math.round(75 * ratio));
        } else {
          const tWords = new Set(tNorm.split(" ").filter((w) => w.length > 1));
          const cWords = cNorm.split(" ").filter((w) => w.length > 1);
          const overlap = cWords.filter((w) => tWords.has(w)).length;
          if (overlap > 0) {
            const ratio = overlap / Math.max(tWords.size, cWords.length);
            bestTitleScore = Math.max(bestTitleScore, Math.round(60 * ratio));
          }
        }
      }
    }

    let score = bestTitleScore;

    // Season number alignment is critical so Season 1 doesn't match Season 2/3/4
    if (targetSeason === candSeason) {
      score += 25;
    } else {
      score -= 60;
    }

    // Penalize movies/recaps/specials/pvs when looking for a TV series
    const candJoined = candNorms.join(" ");
    const targetJoined = targetTitles.join(" ");
    if (/\b(pv|preview|cm|recap|mini anime)\b/.test(candJoined) && !/\b(pv|recap|mini)\b/.test(targetJoined)) {
      score -= 80;
    }
    if (meta.type === "TV" && /\b(movie|ova|special)\b/.test(candJoined) && !/\b(movie|ova|special)\b/.test(targetJoined)) {
      score -= 50;
    }

    if (candidateType && meta.type) {
      if (candidateType.toUpperCase() === meta.type.toUpperCase()) {
        score += 15;
      } else if (meta.type === "TV" && candidateType.toUpperCase() === "MOVIE") {
        score -= 40;
      }
    }

    // Year check
    const cYear = candidateYear ? parseInt(String(candidateYear), 10) : null;
    if (meta.year && cYear && !isNaN(cYear)) {
      if (meta.year === cYear) {
        score += 35;
      } else if (Math.abs(meta.year - cYear) === 1) {
        score += 10;
      } else {
        score -= Math.min(50, Math.abs(meta.year - cYear) * 15);
      }
    }

    return score;
  }

  private getCandidateTitles(meta: AnimeMetadata): string[] {
    const list: string[] = [
      meta.title,
      meta.titleEnglish || "",
      ...meta.synonyms,
    ];

    const cleaned: string[] = [];
    for (const t of list) {
      if (!t) continue;
      cleaned.push(t);
      // Strip leading abbreviations, prefixes and colons (e.g. "S.A: Special A" -> "Special A")
      const afterColon = t.replace(/^[^:]+:\s*/, "").trim();
      if (afterColon && afterColon !== t) cleaned.push(afterColon);
      const beforeColon = t.split(":")[0]?.trim();
      if (beforeColon && beforeColon !== t && beforeColon.length > 2) cleaned.push(beforeColon);
      // Strip punctuation (e.g. "S.A." -> "SA", "Re:Zero" -> "Re Zero")
      const strippedPunct = t.replace(/[^\w\s]/g, " ").replace(/\s+/g, " ").trim();
      if (strippedPunct && strippedPunct !== t) cleaned.push(strippedPunct);
      // Strip parenthetical text (e.g. "(TV)", "(2008)")
      const noParen = t.replace(/\s*\([^)]*\)/g, "").trim();
      if (noParen && noParen !== t) cleaned.push(noParen);
    }

    return [...new Set(cleaned.filter((t): t is string => Boolean(t && t.length >= 2)))];
  }

  // ─── KickAssAnime (kaa.lt) SUB + DUB Resolver ─────────────

  private async resolveKAASlug(meta: AnimeMetadata): Promise<string | null> {
    const cacheKey = `kaa-slug:${meta.malId}`;
    const cached = slugCache.get<string>(cacheKey);
    if (cached) return cached;

    // 1. Try MALSync first (exact MAL ID mapping)
    try {
      const res = await axios.get(`https://api.malsync.moe/mal/anime/${meta.malId}`, {
        timeout: 7000,
      });
      const entries = Object.values(res.data?.Sites?.KickAssAnime || {}) as any[];
      if (entries.length > 0 && entries[0].identifier) {
        const slug = String(entries[0].identifier);
        slugCache.set(cacheKey, slug, 7 * 24 * 3600);
        return slug;
      }
    } catch {
      // Fall through to KAA fsearch
    }

    // 2. Search KAA /api/fsearch with candidate titles and score results
    const queries = this.getCandidateTitles(meta);

    const candidates = new Map<string, any>();

    for (const q of queries.slice(0, 3)) {
      try {
        const res = await axios.post(
          "https://kaa.lt/api/fsearch",
          { query: q, page: 1 },
          {
            headers: {
              "User-Agent": USER_AGENT,
              "Content-Type": "application/json",
              Accept: "application/json",
              Referer: "https://kaa.lt/anime",
            },
            timeout: 5000,
          }
        );

        for (const item of res.data?.result || []) {
          if (item?.slug && Array.isArray(item.locales) && item.locales.length > 0) {
            candidates.set(item.slug, item);
          }
        }

        if (candidates.size > 0) {
          // Check if we already have a near-perfect match
          const topNow = [...candidates.values()]
            .map((c) => ({
              slug: c.slug,
              score: this.scoreCandidate(meta, [c.title, c.title_en, c.title_original], c.year, c.type),
            }))
            .sort((a, b) => b.score - a.score)[0];
          if (topNow && topNow.score >= 135) {
            slugCache.set(cacheKey, topNow.slug);
            return topNow.slug;
          }
        }
      } catch {
        // Continue to next query
      }
    }

    if (candidates.size === 0) return null;

    const scored = [...candidates.values()]
      .map((c) => ({
        slug: c.slug,
        title: c.title,
        score: this.scoreCandidate(meta, [c.title, c.title_en, c.title_original], c.year, c.type),
      }))
      .sort((a, b) => b.score - a.score);

    console.log(
      `[KAA] Top search match for "${meta.title}" (${meta.year}): ${scored[0].slug} (score=${scored[0].score})`
    );

    if (scored[0].score < 40) return null;

    slugCache.set(cacheKey, scored[0].slug);
    return scored[0].slug;
  }

  /**
   * Extract manifest and subtitles from a KAA cat-player URL.
   */
  private async extractKAACatPlayer(
    serverUrl: string,
    serverName: string
  ): Promise<{
    manifestUrl: string | null;
    subtitles: Array<{ url: string; lang: string; label: string }>;
    thumbnails: string | null;
  }> {
    const cleanServerUrl = this.sanitizeUrl(serverUrl);

    if (cleanServerUrl.includes("/cat-player/")) {
      const response = await axios.get(cleanServerUrl, {
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          Referer: "https://kaa.lt/",
        },
        timeout: 8000,
      });

      const html = String(response.data || "");
      const propsMatch = html.match(/props="([^"]+)"/);
      if (!propsMatch) {
        throw new Error("Could not find props in cat-player HTML");
      }

      const jsonData = JSON.parse(this.decodeHtmlEntities(propsMatch[1]));
      const rawManifest = jsonData?.manifest?.[1] ? String(jsonData.manifest[1]) : null;
      const manifestUrl = rawManifest ? this.sanitizeUrl(rawManifest) : null;

      // Ignore DASH (.mpd) manifests since we want HLS (.m3u8) or MP4
      if (manifestUrl && /\.mpd(?:[?#]|$)/i.test(manifestUrl)) {
        return { manifestUrl: null, subtitles: [], thumbnails: null };
      }

      const subtitles: Array<{ url: string; lang: string; label: string }> = [];
      const subtitleArray = jsonData?.subtitles?.[1];
      if (Array.isArray(subtitleArray)) {
        for (const entry of subtitleArray) {
          const sub = entry?.[1];
          const src = sub?.src?.[1];
          const name = sub?.name?.[1] || "Subtitle";
          const lang = sub?.language?.[1] || name;
          if (src) {
            subtitles.push({
              url: this.sanitizeUrl(String(src)),
              lang: String(lang),
              label: String(name),
            });
          }
        }
      }

      const rawThumbnails = jsonData?.thumbnails?.[1] ? String(jsonData.thumbnails[1]) : null;
      const thumbnails = rawThumbnails ? this.sanitizeUrl(rawThumbnails) : null;

      return { manifestUrl, subtitles, thumbnails };
    }

    // Fallback for non-cat-player servers
    return { manifestUrl: cleanServerUrl, subtitles: [], thumbnails: null };
  }

  /**
   * Inspect a master.m3u8 playlist to see if it has embedded Japanese/English audio tracks
   * and what quality levels it provides.
   */
  private async inspectMasterM3U8(masterUrl: string): Promise<{
    hasEnglishAudio: boolean;
    hasJapaneseAudio: boolean;
    hasAudioGroups: boolean;
    qualities: Array<{ quality: string; url: string }>;
  }> {
    try {
      const res = await axios.get(masterUrl, {
        headers: {
          "User-Agent": USER_AGENT,
          Referer: "https://krussdomi.com/",
          Origin: "https://krussdomi.com",
        },
        responseType: "text",
        timeout: 6000,
      });

      const text = String(res.data || "");
      const lines = text.replace(/\r\n/g, "\n").split("\n");
      const parentBase = masterUrl.substring(0, masterUrl.lastIndexOf("/") + 1);

      const audioLines = lines.filter((l) => l.trim().startsWith("#EXT-X-MEDIA:TYPE=AUDIO"));
      const hasAudioGroups = audioLines.length > 0;
      const hasEnglishAudio = audioLines.some((l) =>
        /LANGUAGE="(?:en|eng|en-US|en-GB)"|NAME="[^"]*(?:English|Eng)[^"]*"/i.test(l)
      );
      const hasJapaneseAudio = audioLines.some((l) =>
        /LANGUAGE="(?:ja|jpn|ja-JP)"|NAME="[^"]*(?:Japanese|Jpn|Original)[^"]*"/i.test(l)
      );

      const qualities: Array<{ quality: string; url: string }> = [];
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (line.startsWith("#EXT-X-STREAM-INF:")) {
          const resMatch = line.match(/RESOLUTION=\d+x(\d+)/i);
          const height = resMatch ? `${resMatch[1]}p` : "Auto";
          const nextLine = lines[i + 1]?.trim();
          if (nextLine && !nextLine.startsWith("#")) {
            const fullUrl = nextLine.startsWith("http")
              ? this.sanitizeUrl(nextLine)
              : new URL(nextLine, parentBase).toString();
            qualities.push({ quality: height, url: fullUrl });
          }
        }
      }

      // Sort qualities highest to lowest (1080p -> 720p -> 480p -> 360p)
      qualities.sort((a, b) => parseInt(b.quality, 10) - parseInt(a.quality, 10));

      return { hasEnglishAudio, hasJapaneseAudio, hasAudioGroups, qualities };
    } catch {
      return {
        hasEnglishAudio: false,
        hasJapaneseAudio: false,
        hasAudioGroups: false,
        qualities: [],
      };
    }
  }

  /**
   * Transforms raw provider names (VidStreaming, BirdStream, DuckStream) into clean, premium anime streaming server names.
   */
  private formatServerName(rawName: string, index = 0): string {
    const lower = (rawName || "").toLowerCase();
    if (lower.includes("vidstreaming")) return "Nova HD";
    if (lower.includes("birdstream")) return "Zenith HD";
    if (lower.includes("duckstream")) return "Eclipse HD";
    if (lower.includes("animegg")) return "Nova HD";
    if (lower.includes("animeheaven")) return "Aether HD";
    if (lower.includes("gogoanime")) return "Orion HD";
    if (lower.includes("streamsb")) return "Vortex HD";
    if (lower.includes("streamtape")) return "Mirage HD";
    if (lower.includes("hentaimama") || lower.includes("crimson")) return "Crimson HD";
    if (lower.includes("velvet")) return "Velvet HD";
    if (lower.includes("scarlet")) return "Scarlet HD";
    if (lower.includes("watchhentai") || lower.includes("ember")) return "Ember HD";
    const defaults = ["Nova HD", "Zenith HD", "Eclipse HD", "Aether HD", "Orion HD"];
    return defaults[index % defaults.length] || `Server ${index + 1} (HD)`;
  }

  /**
   * Fetch both SUB (ja-JP) and DUB (en-US) servers from KickAssAnime.
   */
  private async fetchKAAServers(meta: AnimeMetadata, episode: number): Promise<StreamServer[]> {
    const servers: StreamServer[] = [];

    try {
      const kaaSlug = await this.resolveKAASlug(meta);
      if (!kaaSlug) return servers;

      const showHeaders = KAA_HEADERS;

      const showRes = await axios.get(`https://kaa.lt/api/show/${kaaSlug}`, {
        headers: showHeaders,
        timeout: 6000,
      });

      const locales: string[] = Array.isArray(showRes.data?.locales)
        ? showRes.data.locales
        : ["ja-JP", "en-US"];

      const targetLocales: Array<{ locale: string; category: "SUB" | "DUB" }> = [];
      if (locales.includes("ja-JP") || locales.length === 0) {
        targetLocales.push({ locale: "ja-JP", category: "SUB" });
      }
      if (locales.includes("en-US")) {
        targetLocales.push({ locale: "en-US", category: "DUB" });
      }

      let foundDubServer = false;
      let sharedEnglishAudioMaster: {
        url: string;
        serverName: string;
        subtitles: SubtitleTrack[];
        quality?: string;
        thumbnails?: string;
      } | null = null;

      await Promise.all(
        targetLocales.map(async ({ locale, category }) => {
          try {
            const epsRes = await axios.get(
              `https://kaa.lt/api/show/${kaaSlug}/episodes?ep=${episode}&lang=${locale}`,
              { headers: showHeaders, timeout: 6000 }
            );

            const epList: any[] = epsRes.data?.result || [];
            const targetEp = epList.find(
              (ep) =>
                Math.floor(Number(ep.episode_number)) === episode ||
                String(ep.episode_string) === String(episode)
            );
            if (!targetEp?.slug) return;

            const epNumStr = targetEp.episode_string || String(Math.floor(Number(targetEp.episode_number)));
            const epDetailRes = await axios.get(
              `https://kaa.lt/api/show/${kaaSlug}/episode/ep-${epNumStr}-${targetEp.slug}`,
              { headers: showHeaders, timeout: 6000 }
            );

            const epServers: Array<{ name: string; src: string }> = epDetailRes.data?.servers || [];
            if (epServers.length === 0) return;

            // Extract all servers for this locale in parallel
            const extractedList = await Promise.all(
              epServers.map(async (srv) => {
                try {
                  return {
                    srv,
                    extracted: await this.extractKAACatPlayer(srv.src, srv.name),
                  };
                } catch {
                  return null;
                }
              })
            );

            // Collect all subtitles and thumbnails across servers for this episode (so all servers share storyboards and subs!)
            const combinedRawSubs: Array<{ url: string; lang: string; label: string }> = [];
            let episodeThumbnails: string | null = null;
            for (const item of extractedList) {
              if (item?.extracted?.subtitles?.length) {
                combinedRawSubs.push(...item.extracted.subtitles);
              }
              if (!episodeThumbnails && item?.extracted?.thumbnails) {
                episodeThumbnails = item.extracted.thumbnails;
              }
            }
            const normalizedSubs = this.normalizeSubtitles(combinedRawSubs);

            for (let i = 0; i < extractedList.length; i++) {
              const item = extractedList[i];
              if (!item?.extracted?.manifestUrl) continue;

              const { srv, extracted } = item;
              const manifestUrl = extracted.manifestUrl!;
              const isHls = manifestUrl.includes(".m3u8");
              const serverSubs =
                extracted.subtitles.length > 0
                  ? this.normalizeSubtitles([...extracted.subtitles, ...combinedRawSubs])
                  : normalizedSubs;

              const rawThumb = extracted.thumbnails || episodeThumbnails;
              const serverThumbnails = rawThumb ? this.proxyUrl(rawThumb) : undefined;

              const m3u8Info = isHls
                ? await this.inspectMasterM3U8(manifestUrl)
                : { hasEnglishAudio: false, hasJapaneseAudio: false, hasAudioGroups: false, qualities: [] };

              const has2160 = m3u8Info.qualities.some((q) => parseInt(q.quality, 10) >= 2160);
              const has1440 = m3u8Info.qualities.some((q) => parseInt(q.quality, 10) >= 1440);
              const detectedQuality = has2160
                ? "2160p (4K)"
                : has1440
                ? "1440p (2K)"
                : m3u8Info.qualities[0]?.quality || "1080p";

              const serverDisplayName = this.formatServerName(srv.name, i);

              if (category === "SUB") {
                servers.push({
                  id: `kaa-sub-${srv.name.toLowerCase().replace(/\s+/g, "-")}-${i}`,
                  name: serverDisplayName,
                  category: "SUB",
                  url: isHls ? this.proxyUrl(manifestUrl, "jpn") : manifestUrl,
                  type: isHls ? "hls" : "mp4",
                  quality: detectedQuality,
                  subtitles: serverSubs,
                  thumbnails: serverThumbnails,
                });

                // Remember if the SUB master playlist also embeds an English Dub audio track
                if (m3u8Info.hasEnglishAudio && !sharedEnglishAudioMaster) {
                  sharedEnglishAudioMaster = {
                    url: manifestUrl,
                    serverName: srv.name,
                    subtitles: serverSubs,
                    quality: detectedQuality,
                    thumbnails: serverThumbnails,
                  };
                }
              } else {
                // DUB category
                foundDubServer = true;
                servers.push({
                  id: `kaa-dub-${srv.name.toLowerCase().replace(/\s+/g, "-")}-${i}`,
                  name: serverDisplayName,
                  category: "DUB",
                  url: isHls ? this.proxyUrl(manifestUrl, "eng") : manifestUrl,
                  type: isHls ? "hls" : "mp4",
                  quality: detectedQuality,
                  subtitles: serverSubs,
                  thumbnails: serverThumbnails,
                });
              }
            }
          } catch (err) {
            console.warn(`[KAA] Locale ${locale} failed:`, (err as Error).message);
          }
        })
      );

      // If no dedicated en-US episode server was found, but the master.m3u8 contains an English audio track, add it as DUB!
      if (!foundDubServer && sharedEnglishAudioMaster) {
        const master = sharedEnglishAudioMaster as {
          url: string;
          serverName: string;
          subtitles: SubtitleTrack[];
          quality?: string;
          thumbnails?: string;
        };
        servers.push({
          id: `kaa-dub-multiaudio-0`,
          name: this.formatServerName(master.serverName, 0),
          category: "DUB",
          url: this.proxyUrl(master.url, "eng"),
          type: "hls",
          quality: master.quality || "1080p",
          subtitles: master.subtitles,
          thumbnails: master.thumbnails,
        });
      }
    } catch (err) {
      console.warn(`[KAA] Failed:`, (err as Error).message);
    }

    return servers;
  }

  // ─── AnimeUnity (animeunity.to) SUB Resolver ─────────────────

  private async fetchAnimeUnityServers(meta: AnimeMetadata, episode: number): Promise<StreamServer[]> {
    const servers: StreamServer[] = [];

    try {
      // Search AnimeUnity using normalized candidate title queries
      const queries = this.getCandidateTitles(meta);

      let bestResult: any = null;
      let bestScore = -Infinity;

      for (const q of queries.slice(0, 4)) {
        try {
          const results = await this.animeUnity.search(q);
          for (const r of results?.results || []) {
            // Skip ITA (Italian dub) entries — we want Japanese audio
            if (/\(ITA\)/i.test(r.title || "")) continue;

            const score = this.scoreCandidate(
              meta,
              [r.title, r.id?.replace(/^\d+-/, "").replace(/-/g, " ")],
              null,
              null
            );
            if (score > bestScore) {
              bestScore = score;
              bestResult = r;
            }
          }
          if (bestScore >= 120) break; // High-confidence match, stop searching
        } catch {
          continue;
        }
      }

      if (!bestResult || bestScore < 40) return servers;

      console.log(
        `[AnimeUnity] Matched "${meta.title}" → "${bestResult.title}" (id=${bestResult.id}, score=${bestScore})`
      );

      // Fetch anime info to get episode list
      const info = await this.animeUnity.fetchAnimeInfo(bestResult.id);
      const episodes = info?.episodes || [];

      // Find the target episode by number
      const targetEp = episodes.find((ep: any) => ep.number === episode);
      if (!targetEp?.id) return servers;

      // Extract streaming sources
      const sources = await this.animeUnity.fetchEpisodeSources(targetEp.id);
      const validSources = (sources?.sources || []).filter(
        (s: any) => s?.url && s.isM3U8 !== false
      );

      if (validSources.length === 0) return servers;

      // Pick the best quality source (prefer 1080p, then default/highest)
      const sorted = [...validSources].sort((a: any, b: any) => {
        const aq = parseInt(a.quality, 10) || 0;
        const bq = parseInt(b.quality, 10) || 0;
        return bq - aq;
      });

      // Vixcloud has open CORS (Access-Control-Allow-Origin: *), so browsers can play directly
      // without proxy latency or datacenter IP blocks!
      const best = sorted[0];
      const isHls = best.url?.includes(".m3u8") || best.isM3U8;
      const detectedQuality = best.quality && best.quality !== "default"
        ? best.quality
        : "1080p";

      servers.push({
        id: `animeunity-sub-0`,
        name: "Stellar HD",
        category: "SUB",
        url: best.url,
        type: isHls ? "hls" : "mp4",
        quality: detectedQuality,
        subtitles: [],
      });

      // Also add proxied version as a backup server
      servers.push({
        id: `animeunity-sub-proxied`,
        name: "Stellar HD (Proxy)",
        category: "SUB",
        url: isHls
          ? this.proxyUrl(best.url, undefined, "https://www.animeunity.to/")
          : best.url,
        type: isHls ? "hls" : "mp4",
        quality: detectedQuality,
        subtitles: [],
      });

      // If there are multiple different quality sources, add a backup
      if (sorted.length > 1 && sorted[1].url !== sorted[0].url) {
        const backup = sorted[1];
        const backupIsHls = backup.url?.includes(".m3u8") || backup.isM3U8;
        servers.push({
          id: `animeunity-sub-backup`,
          name: "Stellar HD (Backup)",
          category: "SUB",
          url: backup.url,
          type: backupIsHls ? "hls" : "mp4",
          quality: backup.quality && backup.quality !== "default"
            ? backup.quality
            : "720p",
          subtitles: [],
        });
      }
    } catch (err) {
      console.warn(`[AnimeUnity] Failed:`, (err as Error).message);
    }

    return servers;
  }

  // ─── MegaPlay (megaplay.buzz) Full-Catalog 1080p HLS (SUB + DUB) ─

  private decryptMegaPlayEnc(enc: string, keyStr: string, ivStr: string): string | null {
    try {
      const pad = (str: string, len: number) => {
        const buf = Buffer.alloc(len);
        Buffer.from(str, "utf8").copy(buf, 0, 0, Math.min(len, Buffer.byteLength(str)));
        return buf;
      };
      let b64 = enc.trim().replace(/-/g, "+").replace(/_/g, "/");
      const mod = b64.length % 4;
      if (mod) b64 += "====".slice(mod);
      const decipher = crypto.createDecipheriv("aes-256-cbc", pad(keyStr, 32), pad(ivStr, 16));
      const decrypted = Buffer.concat([
        decipher.update(Buffer.from(b64, "base64")),
        decipher.final(),
      ]).toString("utf8");
      const parsed = JSON.parse(decrypted);
      return typeof parsed?.file === "string" && parsed.file.trim()
        ? this.sanitizeUrl(parsed.file)
        : null;
    } catch {
      return null;
    }
  }

  private async refreshMegaPlayKeys(embedHtml: string): Promise<boolean> {
    try {
      const scriptUrl = embedHtml.match(/https?:\/\/megaplay\.buzz\/lib\/e1-player[^"'\s<>]*/i)?.[0];
      if (!scriptUrl) return false;
      const res = await axios.get(scriptUrl, {
        headers: {
          "User-Agent": USER_AGENT,
          Referer: "https://megaplay.buzz/",
        },
        timeout: 6000,
      });
      const js = String(res.data || "");
      const keyMatch = js.match(/SOURCE_ENC_KEY\s*=\s*"([^"]+)"/);
      const ivMatch = js.match(/SOURCE_ENC_IV\s*=\s*"([^"]+)"/);
      if (!keyMatch?.[1] || !ivMatch?.[1]) return false;
      const changed = keyMatch[1] !== this.megaplayEncKey || ivMatch[1] !== this.megaplayEncIv;
      this.megaplayEncKey = keyMatch[1];
      this.megaplayEncIv = ivMatch[1];
      return changed;
    } catch {
      return false;
    }
  }

  private normalizeMegaPlayTracks(rawTracks: any): {
    subtitles: SubtitleTrack[];
    thumbnails?: string;
  } {
    if (!Array.isArray(rawTracks)) return { subtitles: [] };

    const scored: Array<{ track: SubtitleTrack; priority: number }> = [];
    let thumbnails: string | undefined;

    for (let i = 0; i < rawTracks.length; i++) {
      const raw = rawTracks[i];
      const url = this.sanitizeUrl(String(raw?.file || ""));
      if (!url || !url.startsWith("http")) continue;

      const kind = String(raw?.kind || "").toLowerCase();
      if (kind === "thumbnails") {
        if (!thumbnails) {
          thumbnails = this.proxyUrl(url, undefined, "https://megaplay.buzz/");
        }
        continue;
      }

      const isCaption =
        kind === "captions" ||
        kind === "subtitles" ||
        (/\.(?:vtt|srt)(?:$|\?)/i.test(url) && !/thumbnail/i.test(url));
      if (!isCaption) continue;

      const rawLabel = String(raw?.label || "").trim();
      const isEnglish = /\benglish\b/i.test(rawLabel) || (!rawLabel && Boolean(raw?.default));
      const isSigns = /signs\s*&?\s*songs/i.test(rawLabel);
      const label = isEnglish
        ? isSigns
          ? "English (Signs & Songs)"
          : "English"
        : rawLabel.replace(/\s*\((?:SRT|ASS|VTT)\)\s*/gi, "").trim() || "Subtitles";

      let lang = "und";
      const lower = label.toLowerCase();
      if (/\benglish\b/.test(lower)) lang = "en";
      else if (/\barabic\b/.test(lower)) lang = "ar";
      else if (/\bfrench\b|fran[cç]ais/.test(lower)) lang = "fr";
      else if (/\bgerman\b|deutsch/.test(lower)) lang = "de";
      else if (/\bitalian\b|italiano/.test(lower)) lang = "it";
      else if (/\bportuguese\b|portugu[eê]s/.test(lower)) lang = "pt";
      else if (/\brussian\b/.test(lower)) lang = "ru";
      else if (/\bspanish\b|espa[nñ]ol/.test(lower)) lang = "es";
      else if (/\bjapanese\b/.test(lower)) lang = "ja";
      else if (/\bindonesian\b/.test(lower)) lang = "id";
      else if (/\bthai\b/.test(lower)) lang = "th";
      else if (/\bvietnamese\b/.test(lower)) lang = "vi";
      else if (/\bkorean\b/.test(lower)) lang = "ko";
      else if (/\bchinese\b/.test(lower)) lang = "zh";

      let priority = 0;
      if (isEnglish && !isSigns) priority += 100;
      else if (isEnglish) priority += 40;
      if (raw?.default && isEnglish && !isSigns) priority += 20;

      scored.push({
        priority,
        track: {
          id: `megaplay-sub-track-${i}`,
          url: this.proxyUrl(url, undefined, "https://megaplay.buzz/"),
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

  private async fetchMegaPlayServers(animeId: number, episode: number): Promise<StreamServer[]> {
    const categories: Array<"SUB" | "DUB"> = ["SUB", "DUB"];
    const resolved = await Promise.all(
      categories.map(async (category): Promise<StreamServer | null> => {
        const mode = category === "DUB" ? "dub" : "sub";
        const embedUrl = `https://megaplay.buzz/stream/mal/${animeId}/${episode}/${mode}`;
        try {
          const embedRes = await axios.get(embedUrl, {
            headers: {
              "User-Agent": USER_AGENT,
              Referer: "https://gogoanime.me.uk/",
            },
            timeout: 7000,
          });
          const html = String(embedRes.data || "");
          const dataId = html.match(/data-id="(\d+)"/)?.[1];
          if (!dataId) return null;

          const srcRes = await axios.get(`https://megaplay.buzz/stream/getSources?id=${dataId}`, {
            headers: {
              "User-Agent": USER_AGENT,
              Referer: embedUrl,
              "X-Requested-With": "XMLHttpRequest",
            },
            timeout: 7000,
          });
          const json = srcRes.data;
          if (!json || typeof json !== "object") return null;

          let streamUrl: string | null = null;
          if (json.sources && !Array.isArray(json.sources) && typeof json.sources.file === "string") {
            streamUrl = this.sanitizeUrl(json.sources.file);
          } else if (Array.isArray(json.sources) && typeof json.sources[0]?.file === "string") {
            streamUrl = this.sanitizeUrl(json.sources[0].file);
          } else if (typeof json.enc === "string" && json.enc.trim()) {
            streamUrl = this.decryptMegaPlayEnc(json.enc, this.megaplayEncKey, this.megaplayEncIv);
            if (!streamUrl) {
              const updated = await this.refreshMegaPlayKeys(html);
              if (updated) {
                streamUrl = this.decryptMegaPlayEnc(json.enc, this.megaplayEncKey, this.megaplayEncIv);
              }
            }
          }

          if (!streamUrl || !streamUrl.startsWith("http")) return null;

          const { subtitles, thumbnails } = this.normalizeMegaPlayTracks(json.tracks);
          const skips = this.normalizeZokoSkips(json);

          return {
            id: `megaplay-${mode}-0`,
            name: "Zenith HD",
            category,
            url: this.proxyUrl(streamUrl, undefined, "https://megaplay.buzz/"),
            type: "hls",
            quality: "Auto",
            subtitles,
            ...(thumbnails ? { thumbnails } : {}),
            ...(skips.length > 0 ? { skips } : {}),
          };
        } catch {
          return null;
        }
      })
    );

    return resolved.filter((s): s is StreamServer => Boolean(s));
  }

  // ─── HentaiMama (hentaimama.io) 18+ 1080p HLS & MP4 Resolver ─

  private slugToTitleWords(urlOrSlug: string): string {
    return urlOrSlug
      .replace(/^https?:\/\/[^/]+\/(?:tvshows|series|videos|episodes)\//i, "")
      .replace(/\/+$/, "")
      .replace(/-id-\d+$/i, "")
      .replace(/-episode-\d+$/i, "")
      .replace(/-ep-\d+$/i, "")
      .replace(/[-_]+/g, " ")
      .trim();
  }

  private unescapeHtmlEntities(raw: string): string {
    return raw.replace(/&#038;|&amp;/g, "&").trim();
  }

  private async fetchHentaiMamaServers(
    meta: AnimeMetadata,
    episode: number
  ): Promise<StreamServer[]> {
    const cacheKey = `hentaimama-slug:${meta.malId}`;
    let showUrl = slugCache.get<string>(cacheKey) || null;

    if (!showUrl) {
      const queries = this.getCandidateTitles(meta).slice(0, 3);
      const candidates = new Map<string, { url: string; titles: string[] }>();

      for (const q of queries) {
        try {
          const searchRes = await axios.get(
            `https://hentaimama.io/?s=${encodeURIComponent(q)}`,
            {
              headers: { "User-Agent": USER_AGENT },
              timeout: 6500,
            }
          );
          const html = String(searchRes.data || "");
          const anchorRegex =
            /<a[^>]+href="(https:\/\/hentaimama\.io\/tvshows\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
          let m: RegExpExecArray | null;
          while ((m = anchorRegex.exec(html)) !== null) {
            const url = m[1];
            const innerText = m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
            const slugTitle = this.slugToTitleWords(url);
            const existing = candidates.get(url);
            const titles = existing
              ? [...new Set([...existing.titles, slugTitle, innerText].filter(Boolean))]
              : [...new Set([slugTitle, innerText].filter(Boolean))];
            candidates.set(url, { url, titles });
          }
        } catch {
          // Try next query
        }
        if (candidates.size > 0) {
          const bestNow = [...candidates.values()]
            .map((c) => ({ ...c, score: this.scoreCandidate(meta, c.titles, null, null) }))
            .sort((a, b) => b.score - a.score)[0];
          if (bestNow && bestNow.score >= 120) {
            showUrl = bestNow.url;
            break;
          }
        }
      }

      if (!showUrl && candidates.size > 0) {
        const scored = [...candidates.values()]
          .map((c) => ({ ...c, score: this.scoreCandidate(meta, c.titles, null, null) }))
          .sort((a, b) => b.score - a.score);
        if (scored[0] && scored[0].score >= 65) {
          showUrl = scored[0].url;
        }
      }

      if (showUrl) {
        slugCache.set(cacheKey, showUrl, 7 * 24 * 3600);
      }
    }

    if (!showUrl) return [];

    try {
      const showRes = await axios.get(showUrl, {
        headers: { "User-Agent": USER_AGENT },
        timeout: 6500,
      });
      const showHtml = String(showRes.data || "");
      const epUrls = [
        ...new Set(
          [...showHtml.matchAll(/href="(https:\/\/hentaimama\.io\/episodes\/[^"]+)"/gi)].map(
            (m) => m[1]
          )
        ),
      ];
      if (epUrls.length === 0) return [];

      const epMatchRegex = new RegExp(`(?:episode|ep)-0*${episode}(?:\\/|-|$)`, "i");
      const trailingNumRegex = new RegExp(`-0*${episode}\\/?$`, "i");
      const epUrl =
        epUrls.find((u) => epMatchRegex.test(u)) ||
        epUrls.find((u) => trailingNumRegex.test(u)) ||
        (episode === 1 && epUrls.length === 1 ? epUrls[0] : null);
      if (!epUrl) return [];

      const epRes = await axios.get(epUrl, {
        headers: { "User-Agent": USER_AGENT, Referer: showUrl },
        timeout: 6500,
      });
      const epHtml = String(epRes.data || "");
      const postId =
        epHtml.match(
          /action\s*:\s*['"]get_player_contents['"][\s\S]{0,80}?a\s*:\s*['"](\d+)['"]/i
        )?.[1] ||
        epHtml.match(/postid-(\d+)/i)?.[1] ||
        epHtml.match(/data-post=["'](\d+)["']/i)?.[1];
      if (!postId) return [];

      const fetchMirrorSlot = async (slot: number): Promise<string | null> => {
        try {
          const form = new URLSearchParams({
            action: "get_player_contents",
            a: postId,
            i: String(slot),
          });
          const ajaxRes = await axios.post(
            "https://hentaimama.io/wp-admin/admin-ajax.php",
            form.toString(),
            {
              headers: {
                "User-Agent": USER_AGENT,
                "Content-Type": "application/x-www-form-urlencoded",
                Referer: epUrl,
              },
              timeout: 7000,
            }
          );
          const list: unknown[] = Array.isArray(ajaxRes.data)
            ? ajaxRes.data
            : JSON.parse(String(ajaxRes.data || "[]"));
          const snippet = String(list[slot - 1] || list.find((item) => Boolean(item)) || "");
          const rawSrc = snippet.match(/src=["']([^"']+)["']/i)?.[1];
          return rawSrc ? this.unescapeHtmlEntities(rawSrc) : null;
        } catch {
          return null;
        }
      };

      const mirrorSrcs = (
        await Promise.all([1, 2, 3, 4, 5].map((slot) => fetchMirrorSlot(slot)))
      ).filter((s): s is string => Boolean(s));
      if (mirrorSrcs.length === 0) return [];

      type MirrorDef = {
        order: number;
        id: string;
        name: string;
        type: "hls" | "mp4";
        quality: string;
        src: string;
      };

      const mirrors: MirrorDef[] = [];
      const seenMirrorIds = new Set<string>();
      for (const src of mirrorSrcs) {
        if (/dt_embed=hls(?:&|$)/i.test(src) && !seenMirrorIds.has("hentaimama-hls-0")) {
          seenMirrorIds.add("hentaimama-hls-0");
          mirrors.push({
            order: 0,
            id: "hentaimama-hls-0",
            name: "Crimson HD",
            type: "hls",
            quality: "Auto",
            src,
          });
        } else if (/dt_embed=r2-mp4(?:&|$)/i.test(src) && !seenMirrorIds.has("hentaimama-r2-0")) {
          seenMirrorIds.add("hentaimama-r2-0");
          mirrors.push({
            order: 1,
            id: "hentaimama-r2-0",
            name: "Velvet HD",
            type: "mp4",
            quality: "1080p",
            src,
          });
        } else if (/dt_embed=hls-mp4(?:&|$)/i.test(src) && !seenMirrorIds.has("hentaimama-mp4-0")) {
          seenMirrorIds.add("hentaimama-mp4-0");
          mirrors.push({
            order: 2,
            id: "hentaimama-mp4-0",
            name: "Scarlet HD",
            type: "mp4",
            quality: "1080p",
            src,
          });
        }
      }

      if (mirrors.length === 0) return [];
      mirrors.sort((a, b) => a.order - b.order);

      const resolved = await Promise.all(
        mirrors.slice(0, 3).map(async (mirror): Promise<StreamServer | null> => {
          try {
            const embedRes = await axios.get(mirror.src, {
              headers: { "User-Agent": USER_AGENT, Referer: epUrl },
              timeout: 7000,
              maxContentLength: 2 * 1024 * 1024,
            });
            const unesc = String(embedRes.data || "").replace(/\\\//g, "/");
            const urlPattern =
              mirror.type === "hls"
                ? /https?:\/\/[^"'\s<>]+\.m3u8[^"'\s<>]*/i
                : /https?:\/\/[^"'\s<>]+\.mp4[^"'\s<>]*/i;
            const mediaUrl = unesc.match(urlPattern)?.[0];
            if (!mediaUrl) return null;

            const vttUrl = unesc.match(/vttUrl\s*=\s*"([^"]+\.vtt[^"]*)"/i)?.[1];
            return {
              id: mirror.id,
              name: mirror.name,
              category: "SUB",
              url: this.proxyUrl(mediaUrl, undefined, "https://hentaimama.io/"),
              type: mirror.type,
              quality: mirror.quality,
              subtitles: [],
              ...(vttUrl
                ? { thumbnails: this.proxyUrl(vttUrl, undefined, "https://hentaimama.io/") }
                : {}),
            };
          } catch {
            return null;
          }
        })
      );

      return resolved.filter((s): s is StreamServer => Boolean(s));
    } catch {
      return [];
    }
  }

  // ─── WatchHentai (watchhentai.net) 18+ Direct MP4/HLS Resolver ─

  private async fetchWatchHentaiServers(
    meta: AnimeMetadata,
    episode: number
  ): Promise<StreamServer[]> {
    const cacheKey = `watchhentai-slug:${meta.malId}`;
    let matchedUrl = slugCache.get<string>(cacheKey) || null;

    if (!matchedUrl) {
      const queries = this.getCandidateTitles(meta).slice(0, 2);
      const candidates = new Map<string, { url: string; score: number }>();

      for (const q of queries) {
        try {
          const searchRes = await axios.get(
            `https://watchhentai.net/?s=${encodeURIComponent(q)}`,
            {
              headers: { "User-Agent": USER_AGENT },
              timeout: 6500,
            }
          );
          const html = String(searchRes.data || "");
          const links = [
            ...new Set(
              [
                ...html.matchAll(
                  /href="(https:\/\/watchhentai\.net\/(?:series|videos)\/[^"]+)"/gi
                ),
              ].map((m) => m[1])
            ),
          ];

          for (const url of links) {
            if (candidates.has(url)) continue;
            const slugWords = this.slugToTitleWords(url);
            if (!slugWords) continue;
            const score = this.scoreCandidate(meta, [slugWords], null, null);
            candidates.set(url, { url, score });
          }
        } catch {
          // Try next query
        }
        if (candidates.size > 0) {
          const bestNow = [...candidates.values()].sort((a, b) => b.score - a.score)[0];
          if (bestNow && bestNow.score >= 120) {
            matchedUrl = bestNow.url;
            break;
          }
        }
      }

      if (!matchedUrl && candidates.size > 0) {
        const sorted = [...candidates.values()].sort((a, b) => {
          if (b.score !== a.score) return b.score - a.score;
          // Prefer /series/ over single /videos/ link when tied
          return Number(b.url.includes("/series/")) - Number(a.url.includes("/series/"));
        });
        if (sorted[0] && sorted[0].score >= 75) {
          matchedUrl = sorted[0].url;
        }
      }

      if (matchedUrl) {
        slugCache.set(cacheKey, matchedUrl, 7 * 24 * 3600);
      }
    }

    if (!matchedUrl) return [];

    try {
      let epUrl = matchedUrl;
      if (matchedUrl.includes("/series/")) {
        const seriesRes = await axios.get(matchedUrl, {
          headers: { "User-Agent": USER_AGENT },
          timeout: 6500,
        });
        const seriesHtml = String(seriesRes.data || "");
        const epLinks = [
          ...new Set(
            [...seriesHtml.matchAll(/href="(https:\/\/watchhentai\.net\/videos\/[^"]+)"/gi)].map(
              (m) => m[1]
            )
          ),
        ];
        if (epLinks.length === 0) return [];
        const epRegex = new RegExp(`-episode-0*${episode}(?:-id-\\d+)?\\/?$`, "i");
        const foundEp =
          epLinks.find((u) => epRegex.test(u)) ||
          (episode === 1 && epLinks.length === 1 ? epLinks[0] : null);
        if (!foundEp) return [];
        epUrl = foundEp;
      }

      const epRes = await axios.get(epUrl, {
        headers: { "User-Agent": USER_AGENT, Referer: matchedUrl },
        timeout: 6500,
      });
      const epHtml = String(epRes.data || "");
      const opts = [
        ...epHtml.matchAll(
          /data-type=['"]([^'"]+)['"][^>]*data-post=['"](\d+)['"][^>]*data-nume=['"]([^'"]+)['"]/gi
        ),
      ];
      if (opts.length === 0) return [];

      const [, type, post, nume] = opts[0];
      const form = new URLSearchParams({
        action: "doo_player_ajax",
        post,
        nume,
        type,
      });
      const ajaxRes = await axios.post(
        "https://watchhentai.net/wp-admin/admin-ajax.php",
        form.toString(),
        {
          headers: {
            "User-Agent": USER_AGENT,
            "Content-Type": "application/x-www-form-urlencoded",
            Referer: epUrl,
          },
          timeout: 7000,
        }
      );

      const rawEmbed =
        (ajaxRes.data && typeof ajaxRes.data === "object" && (ajaxRes.data as any).embed_url) ||
        String(ajaxRes.data || "").match(/src=["']([^"']+)["']/i)?.[1] ||
        "";
      const embedUrl = this.unescapeHtmlEntities(String(rawEmbed));
      if (!embedUrl || !embedUrl.startsWith("http")) return [];

      let mediaUrl: string | null = null;
      if (/\.(?:mp4|m3u8)(?:$|\?)/i.test(embedUrl)) {
        mediaUrl = embedUrl;
      } else {
        const embedRes = await axios.get(embedUrl, {
          headers: { "User-Agent": USER_AGENT, Referer: epUrl },
          timeout: 7000,
          maxContentLength: 2 * 1024 * 1024,
        });
        const unesc = String(embedRes.data || "").replace(/\\\//g, "/");
        mediaUrl =
          unesc.match(/https?:\/\/[^"'\s<>]+\.m3u8[^"'\s<>]*/i)?.[0] ||
          unesc.match(/https?:\/\/[^"'\s<>]+\.mp4[^"'\s<>]*/i)?.[0] ||
          null;
      }

      if (!mediaUrl) return [];
      const isHls = /\.m3u8(?:$|\?)/i.test(mediaUrl);

      return [
        {
          id: "watchhentai-sub-0",
          name: "Ember HD",
          category: "SUB",
          url: this.proxyUrl(mediaUrl, undefined, "https://watchhentai.net/"),
          type: isHls ? "hls" : "mp4",
          quality: isHls ? "Auto" : "HD",
          subtitles: [],
        },
      ];
    } catch {
      return [];
    }
  }

  // ─── ZokoAnime (zokoanime.video) Clean English SUB & DUB Resolver ─

  private decodeZokoPayload(b64: string): any | null {
    try {
      const key = "otaku-embed-v1";
      const bytes = Buffer.from(b64.trim(), "base64");
      const out = Buffer.alloc(bytes.length);
      for (let i = 0; i < bytes.length; i++) {
        out[i] = bytes[i] ^ key.charCodeAt(i % key.length);
      }
      return JSON.parse(out.toString("utf8"));
    } catch {
      return null;
    }
  }

  private async fetchZokoServers(animeId: number, episode: number): Promise<StreamServer[]> {
    const categories: Array<"SUB" | "DUB"> = ["SUB", "DUB"];
    const resolved = await Promise.all(
      categories.map(async (category): Promise<StreamServer | null> => {
        const mode = category === "DUB" ? "dub" : "sub";
        try {
          const res = await axios.get(
            `https://zokoanime.video/stream/mal/${animeId}/${episode}/${mode}`,
            {
              headers: {
                "User-Agent": USER_AGENT,
                Referer: "https://hianime.at/",
              },
              timeout: 7000,
            }
          );
          const html = String(res.data || "");
          const blob = html.match(/window\.__P\s*=\s*"([^"]+)"/)?.[1];
          if (!blob) return null;

          const payload = this.decodeZokoPayload(blob);
          const streamUrl = typeof payload?.src === "string" ? this.sanitizeUrl(payload.src) : "";
          if (!streamUrl || !streamUrl.startsWith("http")) return null;

          const subtitles = this.normalizeZokoSubtitles(payload?.subtitles);
          const skips = this.normalizeZokoSkips(payload?.skip);

          return {
            id: `zoko-${mode}-0`,
            name: "Mirage HD",
            category,
            url: this.proxyUrl(streamUrl, undefined, "https://zokoanime.video/"),
            type: "hls",
            quality: "Auto",
            subtitles,
            ...(skips.length > 0 ? { skips } : {}),
          };
        } catch {
          return null;
        }
      })
    );

    return resolved.filter((s): s is StreamServer => Boolean(s));
  }

  private normalizeZokoSkips(rawSkip: any): SkipInterval[] {
    if (!rawSkip || typeof rawSkip !== "object") return [];
    const pairs: Array<["intro" | "outro", "op" | "ed"]> = [
      ["intro", "op"],
      ["outro", "ed"],
    ];
    const skips: SkipInterval[] = [];
    for (const [key, type] of pairs) {
      const seg = rawSkip[key];
      const start = Number(seg?.start);
      const end = Number(seg?.end);
      if (Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start + 15) {
        skips.push({ type, start, end, episodeLength: 0, source: "stream" });
      }
    }
    return skips;
  }

  private normalizeZokoSubtitles(rawSubs: any): SubtitleTrack[] {
    if (!Array.isArray(rawSubs)) return [];

    const scored: Array<{ track: SubtitleTrack; priority: number }> = [];
    for (let i = 0; i < rawSubs.length; i++) {
      const sub = rawSubs[i];
      const subUrl = this.sanitizeUrl(sub?.src || sub?.url || "");
      if (!subUrl || !subUrl.startsWith("http")) continue;

      const lang = String(sub.lang || "en").trim().toLowerCase();
      const rawLabel = String(sub.label || "").trim();
      const isEnglish = lang.startsWith("en") || /\benglish\b/i.test(rawLabel);
      const isSigns = /signs\s*&?\s*songs/i.test(rawLabel);

      const label = isEnglish
        ? isSigns
          ? "English (Signs & Songs)"
          : "English"
        : rawLabel.replace(/\s*\((?:SRT|ASS|VTT)\)\s*/gi, "").trim() || lang.toUpperCase();

      let priority = 0;
      if (isEnglish && !isSigns) priority += 100;
      else if (isEnglish) priority += 40;
      if (sub.default && !isSigns) priority += 20;

      scored.push({
        priority,
        track: {
          id: `zoko-sub-track-${i}`,
          url: this.proxyUrl(subUrl, undefined, "https://zokoanime.video/"),
          label,
          lang: isEnglish ? "en" : lang || "en",
          type: "vtt",
        },
      });
    }

    scored.sort((a, b) => b.priority - a.priority);
    return scored.map((item) => item.track);
  }

  // ─── AnimeGG (www.animegg.org) Multi-Quality MP4 (SUB + DUB) ─

  private async fetchAnimeGGServers(meta: AnimeMetadata, episode: number): Promise<StreamServer[]> {
    const servers: StreamServer[] = [];

    try {
      const cachedSlug = this.animeggSlugCache.get(meta.malId);
      let bestSlug =
        cachedSlug && cachedSlug.expiresAt > Date.now() ? cachedSlug.slug : "";

      if (!bestSlug) {
        const queries = this.buildAnimeHeavenQueries(meta);
        const candidates = new Map<
          string,
          { slug: string; title: string; altTitles: string[]; epCount: number; score: number }
        >();

        for (const q of queries) {
          try {
            const searchRes = await this.fetchAnimeHeavenGet(
              `https://www.animegg.org/search/?q=${encodeURIComponent(q)}`,
              { "User-Agent": USER_AGENT, Referer: "https://www.animegg.org/" },
              5500
            );
            const html = String(searchRes.data || "");
            const cardRegex = /<a\s+href="\/series\/([^"]+)"\s+class="mse">([\s\S]*?)<\/a>/gi;
            let foundStrong = false;
            for (const m of html.matchAll(cardRegex)) {
              const slug = m[1].trim();
              if (!slug || candidates.has(slug)) continue;
              const body = m[2];
              const title = body.match(/<h2>([^<]+)<\/h2>/i)?.[1]?.trim() || "";
              const altRaw = body.match(/Alt Titles\s*:\s*([^<]+)/i)?.[1]?.trim() || "";
              const altTitles = altRaw
                ? altRaw
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean)
                : [];
              const epMatch = body.match(/Episodes:\s*(\d+)/i)?.[1];
              const epCount = epMatch ? parseInt(epMatch, 10) : 0;

              let score = this.scoreCandidate(meta, [title, ...altTitles], null, "TV");
              if (epCount === 0) score -= 60;
              else if (epCount >= episode) score += 10;

              candidates.set(slug, { slug, title, altTitles, epCount, score });
              if (score >= 70) foundStrong = true;
            }
            if (foundStrong) break;
          } catch {
            // Try next query variant
          }
        }

        const best = [...candidates.values()].sort((a, b) => b.score - a.score)[0];
        if (!best || best.score < 50) return servers;
        bestSlug = best.slug;
        this.animeggSlugCache.set(meta.malId, {
          slug: bestSlug,
          expiresAt: Date.now() + 12 * 60 * 60 * 1000,
        });
      }

      // Try direct episode URL first; fallback to series page lookup if slug format differs
      let epHtml = "";
      try {
        const directRes = await this.fetchAnimeHeavenGet(
          `https://www.animegg.org/${bestSlug}-episode-${episode}`,
          { "User-Agent": USER_AGENT, Referer: `https://www.animegg.org/series/${bestSlug}` },
          5500
        );
        const body = String(directRes.data || "");
        if (/\/embed\/\d+/i.test(body)) {
          epHtml = body;
        }
      } catch {
        // Fallback to series page below
      }

      if (!epHtml) {
        try {
          const seriesRes = await this.fetchAnimeHeavenGet(
            `https://www.animegg.org/series/${bestSlug}`,
            { "User-Agent": USER_AGENT, Referer: "https://www.animegg.org/" },
            6000
          );
          const seriesHtml = String(seriesRes.data || "");
          const epLinkRegex = new RegExp(
            `href="(/[^"]*-episode-${episode}(?:[^0-9"][^"]*)?)"`,
            "i"
          );
          const matchedHref = seriesHtml.match(epLinkRegex)?.[1]?.split("#")[0];
          if (matchedHref) {
            const epRes = await this.fetchAnimeHeavenGet(
              `https://www.animegg.org${matchedHref}`,
              { "User-Agent": USER_AGENT, Referer: `https://www.animegg.org/series/${bestSlug}` },
              6000
            );
            epHtml = String(epRes.data || "");
          }
        } catch {
          return servers;
        }
      }

      if (!epHtml) return servers;

      const embedRegex =
        /id="(subbed|dubbed)-[^"]*"[\s\S]{0,300}?<iframe[^>]+src="(\/embed\/\d+)"/gi;
      const embeds: Array<{ category: "SUB" | "DUB"; path: string }> = [];
      const seenPaths = new Set<string>();
      for (const m of epHtml.matchAll(embedRegex)) {
        const category = m[1].toLowerCase() === "dubbed" ? "DUB" : "SUB";
        const path = m[2];
        if (!path || seenPaths.has(path)) continue;
        seenPaths.add(path);
        embeds.push({ category, path });
      }

      const resolved = await Promise.all(
        embeds.map(async ({ category, path }): Promise<StreamServer | null> => {
          try {
            const embedRes = await this.fetchAnimeHeavenGet(
              `https://www.animegg.org${path}`,
              { "User-Agent": USER_AGENT, Referer: "https://www.animegg.org/" },
              6000
            );
            const embedHtml = String(embedRes.data || "");
            const vsMatch = embedHtml.match(/videoSources\s*=\s*\[([^\]]+)\]/i);
            if (!vsMatch) return null;

            const byLabel = new Map<string, { label: string; url: string; num: number }>();
            const srcRegex = /file:\s*["']([^"']+)["'][\s\S]{0,120}?label:\s*["']([^"']+)["']/gi;
            for (const s of vsMatch[1].matchAll(srcRegex)) {
              const file = s[1].trim();
              const label = s[2].trim();
              if (!file || !label || byLabel.has(label)) continue;
              const absUrl = file.startsWith("http") ? file : `https://www.animegg.org${file}`;
              const num = parseInt(label.replace(/[^0-9]/g, ""), 10) || 0;
              byLabel.set(label, {
                label,
                url: this.proxyUrl(absUrl, undefined, `https://www.animegg.org${path}`),
                num,
              });
            }

            const sorted = [...byLabel.values()]
              .sort((a, b) => b.num - a.num)
              .map(({ label, url }) => ({ label, url }));

            if (sorted.length === 0) return null;

            return {
              id: `animegg-${category.toLowerCase()}-0`,
              name: "Nova HD",
              category,
              url: sorted[0].url,
              type: "mp4",
              quality: sorted[0].label,
              qualities: sorted,
              subtitles: [],
            };
          } catch {
            return null;
          }
        })
      );

      for (const s of resolved) {
        if (s) servers.push(s);
      }
    } catch (err) {
      console.warn(`[AnimeGG] Failed:`, (err as Error).message);
    }

    return servers;
  }

  // ─── AnimeHeaven (animeheaven.me) English Hard-Sub Resolver ─

  private async fetchAnimeHeavenGet(
    url: string,
    headers: Record<string, string>,
    timeout = 5500
  ) {
    try {
      return await axios.get(url, { headers, httpsAgent: animeHeavenHttpsAgent, timeout });
    } catch (err: any) {
      if (!err?.response) {
        return await axios.get(url, { headers, httpsAgent: animeHeavenHttpsAgent, timeout });
      }
      throw err;
    }
  }

  private buildAnimeHeavenQueries(meta: AnimeMetadata): string[] {
    const raw = [meta.titleEnglish, meta.title, ...meta.synonyms].filter(
      (t): t is string => Boolean(t && t.trim().length >= 2)
    );
    const seen = new Set<string>();
    const out: string[] = [];

    const push = (val: string) => {
      const cleaned = val.replace(/\s+/g, " ").trim();
      if (cleaned.length < 2) return;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      out.push(cleaned);
    };

    for (const title of raw) {
      // AnimeHeaven search is a strict substring match, so strip "Season 2" / "2nd Season"
      // suffixes first to find entries titled "... 2" or "... II".
      const stripped = title
        .replace(
          /\s*(?:[:\-–]\s*)?(?:season\s*\d+|\d+(?:st|nd|rd|th)\s+season|part\s*\d+|cour\s*\d+|s\d+|\b(?:ii|iii|iv)\b|\b\d+\b)\s*$/i,
          ""
        )
        .replace(/[!?:,\-]+$/, "")
        .trim();
      if (stripped && stripped !== title) {
        push(stripped);
      }
      push(title);

      const beforeColon = (stripped || title).split(":")[0]?.trim();
      if (beforeColon && beforeColon.length >= 4) {
        push(beforeColon);
      }

      const words = (stripped || title).split(/\s+/).filter(Boolean);
      if (words.length >= 5) {
        push(words.slice(0, 4).join(" "));
      }
    }

    return out.slice(0, 6);
  }

  private async fetchAnimeHeavenServers(meta: AnimeMetadata, episode: number): Promise<StreamServer[]> {
    const servers: StreamServer[] = [];

    try {
      const queries = this.buildAnimeHeavenQueries(meta);

      const candidateHrefs = new Set<string>();

      for (const q of queries) {
        try {
          const searchRes = await this.fetchAnimeHeavenGet(
            `https://animeheaven.me/search.php?s=${encodeURIComponent(q)}`,
            { "User-Agent": USER_AGENT, Referer: "https://animeheaven.me/" },
            5500
          );
          const html = String(searchRes.data || "");
          const matches = [...html.matchAll(/href=['"](anime\.php\?[a-z0-9]+)['"]/gi)];
          for (const m of matches.slice(0, 8)) {
            candidateHrefs.add(m[1]);
          }
          if (candidateHrefs.size > 0) break;
        } catch {
          // Try next query
        }
      }

      if (candidateHrefs.size === 0) return servers;

      // Fetch candidate pages in parallel and score them accurately
      const pages = await Promise.all(
        [...candidateHrefs].slice(0, 6).map(async (href) => {
          try {
            const pageRes = await this.fetchAnimeHeavenGet(
              `https://animeheaven.me/${href}`,
              { "User-Agent": USER_AGENT, Referer: "https://animeheaven.me/" },
              6000
            );
            const pageHtml = String(pageRes.data || "");
            const enTitle = pageHtml.match(/<div class=['"]infotitle c['"]>([^<]+)<\/div>/i)?.[1]?.trim();
            const jpTitleRaw = pageHtml.match(/<div class=['"]infotitlejp c['"]>([^<]+)<\/div>/i)?.[1]?.trim();
            const jpTitles = jpTitleRaw ? jpTitleRaw.split(",").map((s) => s.trim()) : [];
            const yearMatch = pageHtml.match(/Year:\s*<div class=['"]inline c2['"]>(\d{4})<\/div>/i)?.[1];

            const score = this.scoreCandidate(
              meta,
              [enTitle, ...jpTitles],
              yearMatch ? parseInt(yearMatch, 10) : null,
              "TV"
            );

            return { href, pageHtml, enTitle, score };
          } catch {
            return null;
          }
        })
      );

      const bestPage = pages
        .filter((p): p is NonNullable<typeof p> => Boolean(p))
        .sort((a, b) => b.score - a.score)[0];

      if (!bestPage || bestPage.score < 50) return servers;

      // Find the episode hash for the target episode number
      const epRegex = /<a[^>]+id\s*=\s*['"]([a-f0-9]+)['"][^>]*>[\s\S]*?<div\s+class=\s*['"]\s*watch2\s+bc\s*['"]\s*>(\d+)<\/div>/gi;
      let epHash: string | null = null;
      for (const match of bestPage.pageHtml.matchAll(epRegex)) {
        const epNum = parseInt(match[2], 10);
        if (epNum === episode) {
          epHash = match[1];
          break;
        }
      }

      if (!epHash) return servers;

      const gateRes = await this.fetchAnimeHeavenGet(
        "https://animeheaven.me/gate.php",
        {
          "User-Agent": USER_AGENT,
          Referer: `https://animeheaven.me/${bestPage.href}`,
          Cookie: `key=${epHash}`,
        },
        6500
      );

      const gateHtml = String(gateRes.data || "");
      const rawSources = [...gateHtml.matchAll(/<source[^>]+src=['"]([^'"]+)['"]/gi)]
        .map((m) => m[1])
        .filter((u) => u && !u.includes("&error"));

      const uniqueSources = [...new Set(rawSources)];

      // AnimeHeaven sometimes serves a tiny ~3s "Watch on AnimeHeaven.Me" placeholder clip
      // instead of the real episode. Only drop sources that are CONFIRMED to be small placeholders (< 5MB).
      // If a probe times out (size === null), DO NOT discard the source!
      const probed = await Promise.all(
        uniqueSources.slice(0, 4).map(async (src) => ({ src, size: await this.probeVideoSize(src, epHash) }))
      );

      // Prioritize confirmed real sources (>= 5MB) over unprobed/unknown sources
      const realSources = probed.filter((p) => p.size !== null && p.size >= this.minRealEpisodeBytes).map((p) => p.src);
      const unknownSources = probed.filter((p) => p.size === null).map((p) => p.src);
      const candidateList = [...realSources, ...unknownSources];
      const sourcesToUse = candidateList.length > 0 ? candidateList : uniqueSources;

      if (sourcesToUse.length > 0) {
        // AnimeHeaven actively blocks cross-site browser requests (via Sec-Fetch-Site: cross-site)
        // with HTTP 400 Bad Request, so both primary and backup must be proxied through backend.
        servers.push({
          id: "animeheaven-sub-0",
          name: "Aether HD",
          category: "SUB",
          url: this.proxyUrl(sourcesToUse[0], undefined, "https://animeheaven.me/"),
          type: "mp4",
          quality: "1080p",
          subtitles: [],
        });

        // Backup proxied stream
        const backupSource = sourcesToUse[1] || sourcesToUse[0];
        servers.push({
          id: "animeheaven-sub-backup",
          name: "Orion HD",
          category: "SUB",
          url: this.proxyUrl(backupSource, undefined, "https://animeheaven.me/"),
          type: "mp4",
          quality: "1080p",
          subtitles: [],
        });
      }
    } catch (err) {
      console.warn(`[AnimeHeaven] Failed:`, (err as Error).message);
    }

    return servers;
  }

  /** Real episodes are tens/hundreds of MB; placeholder clips are ~100 KB. */
  private readonly minRealEpisodeBytes = 5 * 1024 * 1024;

  /**
   * Returns the total byte size of a remote MP4 using a 2-byte Range request,
   * or null if the source probe timed out / failed.
   */
  private async probeVideoSize(url: string, epHash?: string | null): Promise<number | null> {
    try {
      const headers: Record<string, string> = {
        "User-Agent": USER_AGENT,
        Referer: "https://animeheaven.me/",
        Range: "bytes=0-1",
      };
      if (epHash) {
        headers["Cookie"] = `key=${epHash}`;
      }
      const res = await axios.get(this.sanitizeUrl(url), {
        headers,
        responseType: "arraybuffer",
        timeout: 4000,
        validateStatus: (s) => s >= 200 && s < 300,
      });
      const range = String(res.headers["content-range"] || "");
      const total = range.match(/\/(\d+)\s*$/)?.[1];
      if (total) return parseInt(total, 10);
      const len = res.headers["content-length"];
      return len ? parseInt(String(len), 10) : null;
    } catch {
      return null;
    }
  }

  /**
   * Step-by-step diagnostics for KickAssAnime resolution (used by /api/stream/debug).
   * Reports HTTP status + a short body preview for each upstream call so we can see
   * whether a host is blocking the server's IP.
   */
  async diagnoseKAA(animeId: number, episode: number): Promise<any[]> {
    const steps: any[] = [];
    const record = async (name: string, fn: () => Promise<any>) => {
      const started = Date.now();
      try {
        const res = await fn();
        const body = typeof res.data === "string" ? res.data : JSON.stringify(res.data);
        steps.push({ name, ok: true, status: res.status, ms: Date.now() - started, preview: String(body).slice(0, 200) });
        return res;
      } catch (err: any) {
        const body = err?.response?.data;
        steps.push({
          name,
          ok: false,
          status: err?.response?.status ?? null,
          ms: Date.now() - started,
          error: err?.message,
          server: err?.response?.headers?.server,
          preview: body ? String(typeof body === "string" ? body : JSON.stringify(body)).slice(0, 200) : undefined,
        });
        return null;
      }
    };
    const headers = { "User-Agent": USER_AGENT, Accept: "application/json", Referer: "https://kaa.lt/" };

    const ms = await record("malsync", () => axios.get(`https://api.malsync.moe/mal/anime/${animeId}`, { timeout: 5000 }));
    let slug = (Object.values(ms?.data?.Sites?.KickAssAnime || {}) as any[])[0]?.identifier;
    if (!slug) {
      const meta = await this.getAnimeMetadata(animeId);
      const search = await record("kaa-fsearch", () =>
        axios.post(
          "https://kaa.lt/api/fsearch",
          { query: meta?.title || "", page: 1 },
          { headers: { ...headers, "Content-Type": "application/json", Referer: "https://kaa.lt/anime" }, timeout: 6000 }
        )
      );
      slug = search?.data?.result?.[0]?.slug;
    }
    steps.push({ name: "slug", value: slug ?? null });
    if (!slug) return steps;

    await record("kaa-show", () => axios.get(`https://kaa.lt/api/show/${slug}`, { headers, timeout: 6000 }));
    const eps = await record("kaa-episodes", () =>
      axios.get(`https://kaa.lt/api/show/${slug}/episodes?ep=${episode}&lang=ja-JP`, { headers, timeout: 6000 })
    );
    const target = (eps?.data?.result || []).find((e: any) => Math.floor(Number(e.episode_number)) === episode);
    if (!target) return steps;

    const detail = await record("kaa-episode-detail", () =>
      axios.get(`https://kaa.lt/api/show/${slug}/episode/ep-${target.episode_string || episode}-${target.slug}`, {
        headers,
        timeout: 6000,
      })
    );
    const src = detail?.data?.servers?.[0]?.src;
    if (src) {
      await record("krussdomi-player", () =>
        axios.get(this.sanitizeUrl(src), { headers: { "User-Agent": USER_AGENT, Referer: "https://kaa.lt/" }, timeout: 8000 })
      );
    }
    return steps;
  }

  async diagnoseAU(query: string): Promise<any> {
    const started = Date.now();
    try {
      const results = await this.animeUnity.search(query);
      return {
        ok: true,
        ms: Date.now() - started,
        count: results?.results?.length || 0,
        results: (results?.results || []).slice(0, 5),
      };
    } catch (err: any) {
      return {
        ok: false,
        ms: Date.now() - started,
        error: err.message,
        status: err.response?.status,
        data: String(err.response?.data || "").slice(0, 300),
      };
    }
  }

  // ─── Timeout & Ordering Helpers ───────────────────────────

  private async withProviderTimeout<T>(
    label: string,
    promise: Promise<T>,
    timeoutMs = this.providerTimeoutMs
  ): Promise<T | null> {
    let timeoutId: ReturnType<typeof setTimeout> | undefined;

    const timeoutPromise = new Promise<null>((resolve) => {
      timeoutId = setTimeout(() => {
        console.warn(`[StreamProvider] ${label} timed out after ${timeoutMs}ms`);
        resolve(null);
      }, timeoutMs);
    });

    try {
      return await Promise.race([promise, timeoutPromise]);
    } finally {
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
    }
  }

  private isItalianHardsubServer(serverId: string): boolean {
    return serverId.startsWith("animeunity-") || serverId.startsWith("stellar-");
  }

  private isZokoServer(serverId: string): boolean {
    return serverId.startsWith("zoko-");
  }

  private pickDefaultServerIndex(servers: StreamServer[]): number {
    // 0. Always prefer Zenith HD (MegaPlay full-catalog 1080p HLS + soft subs + thumbnails + skips)
    const zenithSub = servers.findIndex(
      (s) => s.category === "SUB" && s.id.startsWith("megaplay-")
    );
    if (zenithSub !== -1) return zenithSub;

    // 1. Prefer Nova HD (AnimeGG multi-quality 1080p)
    const novaSub = servers.findIndex(
      (s) => s.category === "SUB" && s.id.startsWith("animegg-")
    );
    if (novaSub !== -1) return novaSub;

    // 1. Prefer a reliable non-Italian, non-Zoko SUB server with soft English subtitles (e.g. KAA)
    const reliableEngSub = servers.findIndex(
      (s) =>
        s.category === "SUB" &&
        !this.isItalianHardsubServer(s.id) &&
        !this.isZokoServer(s.id) &&
        s.subtitles &&
        s.subtitles.some((sub) => sub.lang === "en")
    );
    if (reliableEngSub !== -1) return reliableEngSub;

    // 2. Otherwise prefer non-Italian, non-Zoko SUB (e.g. AnimeHeaven 1080p via Cloudflare Worker)
    const reliableSub = servers.findIndex(
      (s) =>
        s.category === "SUB" &&
        !this.isItalianHardsubServer(s.id) &&
        !this.isZokoServer(s.id)
    );
    if (reliableSub !== -1) return reliableSub;

    // 3. Fallback to non-Italian SUB with soft English subtitles (e.g. Zoko)
    const cleanEngSub = servers.findIndex(
      (s) =>
        s.category === "SUB" &&
        !this.isItalianHardsubServer(s.id) &&
        s.subtitles &&
        s.subtitles.some((sub) => sub.lang === "en")
    );
    if (cleanEngSub !== -1) return cleanEngSub;

    // 4. Otherwise any non-Italian SUB server
    const cleanSub = servers.findIndex(
      (s) => s.category === "SUB" && !this.isItalianHardsubServer(s.id)
    );
    if (cleanSub !== -1) return cleanSub;

    // 5. Fallback to any SUB server
    const anySub = servers.findIndex((s) => s.category === "SUB");
    if (anySub !== -1) return anySub;

    return 0;
  }

  // ─── Main API ─────────────────────────────────────────────

  async getMultiStream(animeId: number, episode: number, forceFresh = false): Promise<MultiStreamResult> {
    const cacheKey = `multistream:${animeId}:${episode}`;
    if (!forceFresh) {
      const cached = streamCache.get<MultiStreamResult>(cacheKey);
      if (cached) {
        return cached;
      }
    } else {
      streamCache.del(cacheKey);
    }

    console.log(`[StreamProvider] Requesting streams for MAL ${animeId} ep ${episode}`);

    const meta = await this.getAnimeMetadata(animeId);
    if (!meta) {
      throw new Error(`Could not resolve anime metadata for ID ${animeId}.`);
    }

    console.log(
      `[StreamProvider] Resolved Metadata: "${meta.title}" | EN: "${meta.titleEnglish}" (${meta.year}) | adult=${meta.isAdult}`
    );

    const [mpServers, kaaServers, aggServers, ahServers, auServers, adultHm, adultWh] =
      await Promise.all([
        this.withProviderTimeout("MegaPlay", this.fetchMegaPlayServers(animeId, episode), 10000),
        this.withProviderTimeout("KAA", this.fetchKAAServers(meta, episode)),
        this.withProviderTimeout("AnimeGG", this.fetchAnimeGGServers(meta, episode), 14000),
        this.withProviderTimeout("AnimeHeaven", this.fetchAnimeHeavenServers(meta, episode)),
        this.withProviderTimeout("AnimeUnity", this.fetchAnimeUnityServers(meta, episode)),
        meta.isAdult
          ? this.withProviderTimeout("HentaiMama", this.fetchHentaiMamaServers(meta, episode), 11000)
          : Promise.resolve([] as StreamServer[]),
        meta.isAdult
          ? this.withProviderTimeout("WatchHentai", this.fetchWatchHentaiServers(meta, episode), 10000)
          : Promise.resolve([] as StreamServer[]),
      ]);

    let hmServers = adultHm || [];
    let whServers = adultWh || [];

    const mpSub = (mpServers || []).filter((s) => s.category === "SUB");
    const mpDub = (mpServers || []).filter((s) => s.category === "DUB");
    const kaaSub = (kaaServers || []).filter((s) => s.category === "SUB");
    const aggSub = (aggServers || []).filter((s) => s.category === "SUB");
    const ahSub = (ahServers || []).filter((s) => s.category === "SUB");

    // Fallback for misclassified non-adult IDs where all mainstream providers returned 0 SUB servers
    if (
      !meta.isAdult &&
      mpSub.length === 0 &&
      kaaSub.length === 0 &&
      aggSub.length === 0 &&
      ahSub.length === 0
    ) {
      const [fbHm, fbWh] = await Promise.all([
        this.withProviderTimeout("HentaiMama", this.fetchHentaiMamaServers(meta, episode), 11000),
        this.withProviderTimeout("WatchHentai", this.fetchWatchHentaiServers(meta, episode), 10000),
      ]);
      hmServers = fbHm || [];
      whServers = fbWh || [];
    }

    const sharedSkips = (mpServers || []).find((s) => s.skips && s.skips.length > 0)?.skips;
    const sharedThumbs =
      (mpServers || []).find((s) => Boolean(s.thumbnails))?.thumbnails ||
      hmServers.find((s) => Boolean(s.thumbnails))?.thumbnails;
    const rawSubServers = [
      ...mpSub,
      ...kaaSub,
      ...aggSub,
      ...ahSub,
      ...hmServers,
      ...whServers,
      ...(auServers || []).filter((s) => s.category === "SUB"),
    ];
    const subServers =
      sharedSkips || sharedThumbs
        ? rawSubServers.map((s) => ({
            ...s,
            ...(sharedSkips && (!s.skips || s.skips.length === 0) ? { skips: sharedSkips } : {}),
            ...(sharedThumbs && !s.thumbnails ? { thumbnails: sharedThumbs } : {}),
          }))
        : rawSubServers;
    const dubServers = [
      ...mpDub,
      ...(kaaServers || []).filter((s) => s.category === "DUB"),
      ...(aggServers || []).filter((s) => s.category === "DUB"),
    ];

    const allServers = [...subServers, ...dubServers];

    // If live scrapers yielded 0 servers, check verified known stream fallbacks
    if (allServers.length === 0) {
      const knownFallbacks = getKnownStreams(animeId, episode);
      if (knownFallbacks && knownFallbacks.length > 0) {
        console.log(
          `[StreamProvider] 🌟 Applied ${knownFallbacks.length} known fallback stream(s) for MAL ${animeId} ep ${episode}`
        );
        allServers.push(...knownFallbacks);
      }
    }

    console.log(
      `[StreamProvider] ✅ Resolved ${allServers.length} server(s): SUB=${subServers.length}, DUB=${dubServers.length}`
    );

    if (allServers.length === 0) {
      throw new Error(`No working streams found for "${meta.titleEnglish || meta.title}" episode ${episode}.`);
    }

    const result: MultiStreamResult = {
      servers: allServers,
      default: this.pickDefaultServerIndex(allServers),
    };

    // Only cache reliable non-Zoko / non-Italian results
    if (
      allServers.length >= 1 &&
      allServers.some((s) => !this.isZokoServer(s.id) && !this.isItalianHardsubServer(s.id))
    ) {
      streamCache.set(cacheKey, result);
    }
    return result;
  }

  async getStreamUrl(animeId: number, episode: number): Promise<StreamResult> {
    const multi = await this.getMultiStream(animeId, episode);
    const server = multi.servers[multi.default];
    return {
      url: server.url,
      type: server.type,
      quality: server.quality,
      headers: server.headers,
      subtitles: server.subtitles,
    };
  }
}

export default ConsumetStreamProvider;

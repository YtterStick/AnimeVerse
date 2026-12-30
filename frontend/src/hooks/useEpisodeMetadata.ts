import { useEffect, useState } from "react";

export interface EpisodeMeta {
  title?: string;
  thumbnail?: string;
  synopsis?: string;
  duration?: string;
  aired?: string;
}

const metaCache = new Map<number, { data: Record<number, EpisodeMeta>; ts: number }>();
const inflight = new Map<number, Promise<Record<number, EpisodeMeta>>>();
const CACHE_TTL_MS = 20 * 60 * 1000;

function cleanSynopsis(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== "string") return undefined;
  const cleaned = raw
    .replace(/\n?\s*Source:\s*[^\n]+$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > 0 ? cleaned : undefined;
}

export function formatAnimeDuration(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const minMatch = raw.match(/(\d+)\s*(?:min|m\b)/i);
  if (minMatch) return `${minMatch[1]}m`;
  const hrMatch = raw.match(/(\d+)\s*hr/i);
  if (hrMatch) return `${hrMatch[1]}h`;
  return undefined;
}

async function fetchAniZipMetadata(animeId: number): Promise<Record<number, EpisodeMeta>> {
  const cached = metaCache.get(animeId);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.data;
  }

  const existing = inflight.get(animeId);
  if (existing) return existing;

  const promise = (async () => {
    try {
      const controller = typeof AbortController !== "undefined" ? new AbortController() : undefined;
      const timer = controller ? window.setTimeout(() => controller.abort(), 5000) : undefined;
      const res = await fetch(`https://api.ani.zip/mappings?mal_id=${animeId}`, {
        signal: controller?.signal,
      });
      if (timer !== undefined) clearTimeout(timer);
      if (!res.ok) return {};

      const json = (await res.json()) as {
        episodes?: Record<
          string,
          {
            episodeNumber?: number;
            absoluteEpisodeNumber?: number;
            episode?: string;
            title?: Record<string, string>;
            image?: string;
            overview?: string;
            summary?: string;
            length?: number;
            runtime?: number;
            airDate?: string;
            airdate?: string;
          }
        >;
      };

      const out: Record<number, EpisodeMeta> = {};
      if (json.episodes && typeof json.episodes === "object") {
        for (const [key, ep] of Object.entries(json.episodes)) {
          if (!ep || typeof ep !== "object") continue;
          // Always prefer the AniZip/MAL episode key (`ep.episode` or object key) first,
          // because multi-season TVDB shows (e.g. One Piece Elbaph = Season 22 Ep 1..5)
          // reuse small `episodeNumber` values that would otherwise overwrite Ep 1..5!
          const keyStr = typeof ep.episode === "string" && ep.episode.trim() ? ep.episode.trim() : key;
          const epNum = /^\d+$/.test(keyStr)
            ? parseInt(keyStr, 10)
            : typeof ep.absoluteEpisodeNumber === "number" && ep.absoluteEpisodeNumber > 0
              ? ep.absoluteEpisodeNumber
              : typeof ep.episodeNumber === "number" && ep.episodeNumber > 0
                ? ep.episodeNumber
                : 0;
          if (!epNum || epNum <= 0) continue;

          const titleObj = ep.title || {};
          const rawTitle = (titleObj.en || titleObj["x-jat"] || titleObj.ja || "").trim();
          const minutes =
            typeof ep.length === "number" && ep.length > 0
              ? ep.length
              : typeof ep.runtime === "number" && ep.runtime > 0
                ? ep.runtime
                : 0;

          out[epNum] = {
            title: rawTitle || undefined,
            thumbnail:
              typeof ep.image === "string" && ep.image.startsWith("http")
                ? ep.image
                : undefined,
            synopsis: cleanSynopsis(ep.overview || ep.summary),
            duration: minutes > 0 ? `${minutes}m` : undefined,
            aired: ep.airDate || ep.airdate || undefined,
          };
        }
      }

      metaCache.set(animeId, { data: out, ts: Date.now() });
      return out;
    } catch {
      return {};
    } finally {
      inflight.delete(animeId);
    }
  })();

  inflight.set(animeId, promise);
  return promise;
}

/**
 * Fetches rich per-episode metadata (thumbnails, titles, durations, synopses)
 * from AniZip (TVDB/TMDB/AniDB mappings). Cached per animeId and lazy-gated by `enabled`.
 */
export function useEpisodeMetadata(animeId: number, enabled = true) {
  const cached = animeId ? metaCache.get(animeId)?.data : undefined;
  const [metadata, setMetadata] = useState<Record<number, EpisodeMeta>>(cached || {});
  const [loading, setLoading] = useState(Boolean(enabled && animeId && !cached));

  useEffect(() => {
    if (!animeId || !enabled) return;
    const hit = metaCache.get(animeId);
    if (hit && Date.now() - hit.ts < CACHE_TTL_MS) {
      setMetadata(hit.data);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setMetadata({});
    setLoading(true);
    fetchAniZipMetadata(animeId).then((data) => {
      if (!cancelled) {
        setMetadata(data);
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [animeId, enabled]);

  return { metadata, loading };
}

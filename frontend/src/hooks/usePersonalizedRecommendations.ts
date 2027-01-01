import { useEffect, useMemo, useState } from "react";
import { animeApi } from "@/lib/api";
import type { LocalWatchProgress } from "@/lib/watchProgress";
import type { Anime, WatchHistoryEntry, WatchlistEntry } from "@/types";

export interface SeedAnime {
  mal_id: number;
  title: string;
  updatedAt: number;
  source: "history" | "watchlist";
}

export interface BecauseYouWatchedData {
  seed: SeedAnime;
  items: Anime[];
}

export interface PersonalizedRecommendationsResult {
  personalizedPicks: Anime[];
  becauseYouWatched: BecauseYouWatchedData | null;
  hasPersonalization: boolean;
  loading: boolean;
}

const REC_CACHE_TTL_MS = 20 * 60 * 1000;
const seedRecCache = new Map<number, { ts: number; items: { anime: Anime; votes: number }[] }>();

function mapRecommendationEntryToAnime(raw: any): { anime: Anime; votes: number } | null {
  const entry = raw?.entry || raw;
  const malId = Number(entry?.mal_id);
  if (!malId || isNaN(malId)) return null;

  const largeImg =
    entry?.images?.webp?.large_image_url ||
    entry?.images?.jpg?.large_image_url ||
    entry?.images?.webp?.image_url ||
    entry?.images?.jpg?.image_url ||
    "";
  const medImg =
    entry?.images?.webp?.image_url ||
    entry?.images?.jpg?.image_url ||
    largeImg;
  const smallImg =
    entry?.images?.webp?.small_image_url ||
    entry?.images?.jpg?.small_image_url ||
    medImg;

  const anime: Anime = {
    mal_id: malId,
    title: entry?.title || "Anime",
    title_english: entry?.title_english || null,
    title_japanese: entry?.title_japanese || null,
    title_synonyms: Array.isArray(entry?.title_synonyms) ? entry.title_synonyms : [],
    synopsis: entry?.synopsis || null,
    type: entry?.type || "TV",
    episodes: entry?.episodes ?? null,
    status: entry?.status || null,
    score: typeof entry?.score === "number" ? entry.score : null,
    scored_by: entry?.scored_by ?? null,
    rank: entry?.rank ?? null,
    popularity: entry?.popularity ?? null,
    members: entry?.members ?? null,
    rating: entry?.rating || null,
    season: entry?.season || null,
    year: entry?.year ?? null,
    studios: Array.isArray(entry?.studios) ? entry.studios : [],
    genres: Array.isArray(entry?.genres) ? entry.genres : [],
    images: {
      jpg: {
        image_url: medImg,
        small_image_url: smallImg,
        large_image_url: largeImg,
      },
      webp: {
        image_url: medImg,
        small_image_url: smallImg,
        large_image_url: largeImg,
      },
    },
    banner_image: entry?.banner_image || null,
    trailer: null,
    duration: entry?.duration || null,
    source: entry?.source || null,
    aired: entry?.aired || null,
  };

  const votes = typeof raw?.votes === "number" && raw.votes > 0 ? raw.votes : 1;
  return { anime, votes };
}

async function fetchSeedRecommendations(
  animeId: number
): Promise<{ anime: Anime; votes: number }[]> {
  const cached = seedRecCache.get(animeId);
  if (cached && Date.now() - cached.ts < REC_CACHE_TTL_MS) {
    return cached.items;
  }

  try {
    const res = await animeApi.getRecommendations(animeId);
    const rawList = Array.isArray(res?.data) ? res.data : [];
    const mapped = rawList
      .map(mapRecommendationEntryToAnime)
      .filter((x): x is { anime: Anime; votes: number } => Boolean(x));
    seedRecCache.set(animeId, { ts: Date.now(), items: mapped });
    return mapped;
  } catch {
    return [];
  }
}

/**
 * Builds privacy-friendly personalized recommendations directly from the user's
 * existing watch history (cloud + local) and watchlist, with zero extra tracking.
 */
export function usePersonalizedRecommendations(
  cloudHistory: WatchHistoryEntry[],
  localHistory: LocalWatchProgress[],
  watchlist: WatchlistEntry[],
  enabled = true
): PersonalizedRecommendationsResult {
  // 1. Derive unique watched/watchlisted IDs and top 4 taste seeds
  const { seeds, seenIdsKey, seedsKey, seenIds } = useMemo(() => {
    const historyMap = new Map<number, SeedAnime>();

    for (const item of localHistory || []) {
      if (!item?.animeId) continue;
      const ts = item.updatedAt || 0;
      const prev = historyMap.get(item.animeId);
      if (!prev || ts > prev.updatedAt) {
        historyMap.set(item.animeId, {
          mal_id: item.animeId,
          title: item.animeTitle || `Anime #${item.animeId}`,
          updatedAt: ts,
          source: "history",
        });
      }
    }

    for (const h of cloudHistory || []) {
      if (!h?.anime_id) continue;
      const ts = h.watched_at ? new Date(h.watched_at).getTime() : 0;
      const prev = historyMap.get(h.anime_id);
      if (!prev || ts > prev.updatedAt) {
        historyMap.set(h.anime_id, {
          mal_id: h.anime_id,
          title: h.anime_title || prev?.title || `Anime #${h.anime_id}`,
          updatedAt: ts,
          source: "history",
        });
      }
    }

    const sortedHistory = Array.from(historyMap.values()).sort(
      (a, b) => b.updatedAt - a.updatedAt
    );

    const watchlistSeeds: SeedAnime[] = [];
    const seenSet = new Set<number>(sortedHistory.map((s) => s.mal_id));

    for (const w of watchlist || []) {
      if (!w?.anime_id) continue;
      seenSet.add(w.anime_id);
      if (!historyMap.has(w.anime_id)) {
        const ts = w.added_at ? new Date(w.added_at).getTime() : 0;
        watchlistSeeds.push({
          mal_id: w.anime_id,
          title: w.anime_title || `Anime #${w.anime_id}`,
          updatedAt: ts,
          source: "watchlist",
        });
      }
    }

    watchlistSeeds.sort((a, b) => b.updatedAt - a.updatedAt);

    // Pick up to 3 most recently watched + 1 watchlist title (or up to 4 watched)
    const chosen: SeedAnime[] = [];
    for (const h of sortedHistory.slice(0, 3)) {
      chosen.push(h);
    }
    if (watchlistSeeds.length > 0 && chosen.length < 4) {
      chosen.push(watchlistSeeds[0]);
    }
    for (const h of sortedHistory.slice(3)) {
      if (chosen.length >= 4) break;
      chosen.push(h);
    }
    for (const w of watchlistSeeds.slice(1)) {
      if (chosen.length >= 4) break;
      chosen.push(w);
    }

    return {
      seeds: chosen,
      seenIds: seenSet,
      seedsKey: chosen.map((s) => s.mal_id).join(","),
      seenIdsKey: Array.from(seenSet).sort((a, b) => a - b).join(","),
    };
  }, [cloudHistory, localHistory, watchlist]);

  const [personalizedPicks, setPersonalizedPicks] = useState<Anime[]>([]);
  const [becauseYouWatched, setBecauseYouWatched] = useState<BecauseYouWatchedData | null>(null);
  const [loading, setLoading] = useState<boolean>(seeds.length > 0);

  useEffect(() => {
    if (!enabled) return;
    if (seeds.length === 0) {
      setPersonalizedPicks([]);
      setBecauseYouWatched(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);

    Promise.all(
      seeds.map(async (seed) => ({
        seed,
        recs: await fetchSeedRecommendations(seed.mal_id),
      }))
    )
      .then((results) => {
        if (cancelled) return;

        // Pick the most recent watched show (preferring history over watchlist) that has unseen recommendations
        let anchor: BecauseYouWatchedData | null = null;
        const historyResults = results.filter((r) => r.seed.source === "history");
        const orderedForAnchor = [
          ...historyResults,
          ...results.filter((r) => r.seed.source !== "history"),
        ];

        for (const r of orderedForAnchor) {
          const filtered = r.recs
            .map((item) => item.anime)
            .filter((a) => !seenIds.has(a.mal_id));
          if (filtered.length >= 3) {
            anchor = {
              seed: r.seed,
              items: filtered.slice(0, 15),
            };
            break;
          }
        }

        // Merge & collaboratively score recommendations across all seeds for ANIVERSE PICKS
        const scoreMap = new Map<
          number,
          { anime: Anime; score: number; seedHits: number }
        >();

        results.forEach((r, seedIdx) => {
          const recencyWeight = Math.max(0.65, 1 - seedIdx * 0.12);
          const sourceMultiplier = r.seed.source === "history" ? 1.15 : 0.9;

          r.recs.forEach((item, rankIdx) => {
            const id = item.anime.mal_id;
            if (seenIds.has(id)) return;

            const rankScore = Math.max(10, 100 - rankIdx * 5);
            const voteScore = Math.min(180, item.votes * 2);
            const qualityBonus = (item.anime.score || 7.2) * 12;
            const contribution = (rankScore + voteScore + qualityBonus) * recencyWeight * sourceMultiplier;

            const existing = scoreMap.get(id);
            if (existing) {
              // Strong overlap boost when multiple watched shows recommend the same anime
              existing.seedHits += 1;
              existing.score += contribution + 420;
              // Prefer entry with banner_image / richer metadata if available
              if (!existing.anime.banner_image && item.anime.banner_image) {
                existing.anime = item.anime;
              }
            } else {
              scoreMap.set(id, {
                anime: item.anime,
                score: contribution,
                seedHits: 1,
              });
            }
          });
        });

        const rankedPicks = Array.from(scoreMap.values())
          .sort((a, b) => b.score - a.score)
          .map((entry) => entry.anime)
          .slice(0, 12);

        setPersonalizedPicks(rankedPicks);
        setBecauseYouWatched(anchor);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedsKey, seenIdsKey, enabled]);

  return {
    personalizedPicks,
    becauseYouWatched,
    hasPersonalization: personalizedPicks.length > 0,
    loading,
  };
}

import { useEffect, useState } from "react";
import { anilistBrowserFallback } from "@/lib/anilistBrowserFallback";
import { animeApi } from "@/lib/api";
import type { Anime } from "@/types";

/**
 * Handpicked creator lineup for the Home page "ANIVERSE PICKS" showcase band.
 * Edit, reorder, or add MyAnimeList IDs here anytime to update the showcase.
 */
export const ANIVERSE_PICK_IDS: number[] = [
  11757, // Sword Art Online
  37430, // That Time I Got Reincarnated as a Slime
  48316, // The Eminence in Shadow
  52299, // Solo Leveling
  63382, // Nia Liston: The Merciless Maiden
  52347, // Shangri-La Frontier
  54492, // The Apothecary Diaries
  64459, // Fool Night
  52991, // Frieren: Beyond Journey's End
];

const CURATED_CACHE_TTL_MS = 30 * 60 * 1000;
const curatedCache = new Map<string, { ts: number; data: Anime[] }>();

export function useCuratedPicks(ids: number[] = ANIVERSE_PICK_IDS) {
  const key = ids.join(",");
  const cached = curatedCache.get(key);
  const hasFreshCache = Boolean(cached && Date.now() - cached.ts < CURATED_CACHE_TTL_MS);

  const [data, setData] = useState<Anime[] | null>(hasFreshCache ? cached!.data : null);
  const [loading, setLoading] = useState<boolean>(!hasFreshCache);

  useEffect(() => {
    const hit = curatedCache.get(key);
    if (hit && Date.now() - hit.ts < CURATED_CACHE_TTL_MS) {
      setData(hit.data);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);

    (async () => {
      try {
        const res = await anilistBrowserFallback.byIds(ids);
        if (!cancelled && res.data.length > 0) {
          curatedCache.set(key, { ts: Date.now(), data: res.data });
          setData(res.data);
          setLoading(false);
          return;
        }
      } catch {
        // Fall back to individual backend/API lookups if AniList batch query fails
      }

      try {
        const results = await Promise.allSettled(ids.map((id) => animeApi.getById(id)));
        const list = results
          .filter(
            (r): r is PromiseFulfilledResult<{ data: Anime }> =>
              r.status === "fulfilled" && Boolean(r.value?.data)
          )
          .map((r) => r.value.data);
        if (!cancelled) {
          if (list.length > 0) {
            curatedCache.set(key, { ts: Date.now(), data: list });
          }
          setData(list);
          setLoading(false);
        }
      } catch {
        if (!cancelled) {
          setData([]);
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return { data, loading };
}

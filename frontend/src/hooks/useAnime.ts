import { useState, useEffect, useCallback, useRef } from "react";
import { animeApi } from "@/lib/api";
import type { Anime, Episode, ApiResponse, AnimeSeason } from "@/types";

// ─── Client-Side SWR Cache ───────────────────────────────────────────────────
// In-memory cache with 10-minute TTL. Provides instant page loads when
// revisiting anime that were already fetched, without hitting the backend.
const swrCache = new Map<string, { data: unknown; ts: number }>();
const SWR_TTL = 10 * 60 * 1000; // 10 minutes
const PERSIST_TTL = 30 * 60 * 1000; // 30 minutes for instant frame-0 Hero hydration on repeat visits
const PERSISTED_KEYS = new Set(["trending"]);

function getCached<T>(key: string): T | undefined {
  const entry = swrCache.get(key);
  if (entry) {
    if (Date.now() - entry.ts <= SWR_TTL) {
      return entry.data as T;
    }
    swrCache.delete(key);
  }
  if (PERSISTED_KEYS.has(key)) {
    try {
      const raw = localStorage.getItem(`aniverse:swr:${key}`);
      if (raw) {
        const parsed = JSON.parse(raw) as { data: T; ts: number };
        if (parsed?.data && Date.now() - parsed.ts <= PERSIST_TTL) {
          swrCache.set(key, { data: parsed.data, ts: parsed.ts });
          return parsed.data;
        }
      }
    } catch {
      // Ignore storage errors
    }
  }
  return undefined;
}

function setCache(key: string, data: unknown) {
  const now = Date.now();
  swrCache.set(key, { data, ts: now });
  if (PERSISTED_KEYS.has(key) && Array.isArray(data)) {
    try {
      localStorage.setItem(
        `aniverse:swr:${key}`,
        JSON.stringify({ data: data.slice(0, 12), ts: now })
      );
    } catch {
      // Ignore quota errors
    }
  }
}

function useAnimeQuery<T>(
  fetcher: () => Promise<ApiResponse<T>>,
  deps: unknown[] = [],
  cacheKey?: string,
  enabled = true
) {
  const cached = cacheKey ? getCached<T>(cacheKey) : undefined;
  const [data, setData] = useState<T | null>(cached ?? null);
  const [loading, setLoading] = useState(enabled ? !cached : false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;

    // Serve fresh cache hits immediately without triggering redundant network/render churn
    if (cacheKey) {
      const hit = getCached<T>(cacheKey);
      if (hit) {
        setData(hit);
        setLoading(false);
        return;
      }
    }

    setLoading(true);
    setError(null);

    fetcher()
      .then((res) => {
        if (!cancelled) {
          setData(res.data);
          if (cacheKey) setCache(cacheKey, res.data);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          if (!getCached<T>(cacheKey || "")) {
            setError(err.message);
          }
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, enabled]);

  return { data, loading, error };
}

function usePaginatedAnimeQuery<T>(
  fetcher: () => Promise<ApiResponse<T>>,
  deps: unknown[] = []
) {
  const [data, setData] = useState<T | null>(null);
  const [pagination, setPagination] = useState<ApiResponse<T>["pagination"] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    fetcher()
      .then((res) => {
        if (!cancelled) {
          setData(res.data);
          setPagination(res.pagination || null);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err.message);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { data, pagination, loading, error };
}

export function useTrending() {
  return useAnimeQuery<Anime[]>(() => animeApi.trending(), [], "trending");
}

export function useTopAiring(enabled = true) {
  return useAnimeQuery<Anime[]>(() => animeApi.topAiring(), [], "top-airing", enabled);
}

export function useUpcoming(enabled = true) {
  return useAnimeQuery<Anime[]>(() => animeApi.upcoming(), [], "upcoming", enabled);
}

export function useNetflixSeries(enabled = true) {
  return useAnimeQuery<Anime[]>(() => animeApi.netflix(), [], "netflix-series", enabled);
}

export function useNewlyReleased(enabled = true) {
  return useAnimeQuery<Anime[]>(() => animeApi.newlyReleased(), [], "newly-released", enabled);
}

export function useMovies(enabled = true) {
  return useAnimeQuery<Anime[]>(() => animeApi.movies(), [], "movies", enabled);
}

export function usePopular(enabled = true) {
  return useAnimeQuery<Anime[]>(() => animeApi.popular(), [], "popular", enabled);
}

export function useTopRated(enabled = true) {
  return useAnimeQuery<Anime[]>(() => animeApi.topRated(), [], "top-rated", enabled);
}

export function useAnimeSchedule(day: string, enabled = true) {
  return useAnimeQuery<Anime[]>(() => animeApi.getSchedule(day), [day], `schedule:${day}`, enabled);
}

export function useAnimeSearch(
  query: string,
  genres = "",
  page = 1,
  category = "",
  statusFilter = "",
  typeFilter = "",
  adult = ""
) {
  return usePaginatedAnimeQuery<Anime[]>(
    () => {
      const resolvedAdult = adult || (category === "adult" ? "only" : "");

      // If user selected a direct category without extra query, genres, status, format, or adult override
      if (category === "trending" && !query && !genres && !statusFilter && !typeFilter && !resolvedAdult) {
        return animeApi.trending(page);
      }
      if (category === "top-airing" && !query && !genres && !statusFilter && !typeFilter && !resolvedAdult) {
        return animeApi.topAiring(page);
      }
      if (category === "upcoming" && !query && !genres && !statusFilter && !typeFilter && !resolvedAdult) {
        return animeApi.upcoming(page);
      }
      if (category === "netflix" && !query && !genres && !statusFilter && !typeFilter && !resolvedAdult) {
        return animeApi.netflix(page);
      }
      if (category === "newly-released" && !query && !genres && !statusFilter && !typeFilter && !resolvedAdult) {
        return animeApi.newlyReleased(page);
      }
      if (category === "movies" && !query && !genres && !statusFilter && (!typeFilter || typeFilter === "movie") && !resolvedAdult) {
        return animeApi.movies(page);
      }
      if (category === "popular" && !query && !genres && !statusFilter && !typeFilter && !resolvedAdult) {
        return animeApi.popular(page);
      }
      if (category === "top-rated" && !query && !genres && !statusFilter && !typeFilter && !resolvedAdult) {
        return animeApi.topRated(page);
      }

      // If category has genres or custom filters
      let orderBy = "";
      let status = statusFilter;
      let resolvedType = typeFilter;
      if (category === "top-rated") orderBy = "score";
      if (category === "trending") orderBy = "trending";
      if (category === "netflix") orderBy = "netflix";
      if (category === "newly-released") orderBy = "newly-released";
      if (category === "popular" || category === "adult") orderBy = "popularity";
      if (!status && category === "top-airing") status = "airing";
      if (!status && category === "upcoming") status = "upcoming";
      if (!resolvedType && category === "movies") resolvedType = "movie";

      return animeApi.search(query, page, genres, orderBy, status, resolvedType, resolvedAdult);
    },
    [query, genres, page, category, statusFilter, typeFilter, adult]
  );
}

export function useAnimeDetail(id: number, initialAnime?: Anime | null) {
  const cacheKey = `anime-detail:${id}`;
  const validInitial = initialAnime && initialAnime.mal_id === id ? initialAnime : null;
  const cached = getCached<Anime>(cacheKey) ?? validInitial;
  const [anime, setAnime] = useState<Anime | null>(cached ?? null);
  const [loading, setLoading] = useState(!cached);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const retryTimerRef = useRef<number | undefined>(undefined);

  const retry = useCallback(() => {
    setRetryCount((c) => c + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;

    // Show cached or router-state data instantly if available
    const hit = getCached<Anime>(cacheKey) ?? (initialAnime && initialAnime.mal_id === id ? initialAnime : null);
    if (hit) {
      setAnime(hit);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);

    animeApi
      .getById(id)
      .then((res) => {
        if (!cancelled) {
          setAnime(res.data);
          setCache(cacheKey, res.data);
          setLoading(false);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          // Auto-retry up to 2 times with exponential backoff before showing error
          if (retryCount < 2) {
            const delay = 1500 * (retryCount + 1);
            retryTimerRef.current = window.setTimeout(() => {
              if (!cancelled) setRetryCount((c) => c + 1);
            }, delay);
            return;
          }
          // Only show error if we don't have cached data to fall back on
          if (!getCached<Anime>(cacheKey)) {
            setError(err.message);
          }
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
      if (retryTimerRef.current) window.clearTimeout(retryTimerRef.current);
    };
  }, [id, retryCount]);

  // Reset retry count when anime id changes
  useEffect(() => {
    setRetryCount(0);
  }, [id]);

  return { anime, loading, error, retry };
}

const episodesCache = new Map<number, Episode[]>();

export function useAnimeEpisodes(id: number) {
  const [episodes, setEpisodes] = useState<Episode[]>(() => episodesCache.get(id) || []);
  const [loading, setLoading] = useState(() => !episodesCache.has(id));
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);

  useEffect(() => {
    let active = true;

    // SWR / Instant Cache: If already cached in memory, use it immediately
    if (episodesCache.has(id)) {
      setEpisodes(episodesCache.get(id)!);
      setLoading(false);
      return;
    }

    setEpisodes([]);
    setLoading(true);
    setError(null);
    setHasMore(false);

    async function loadAll() {
      // Step 1: Fast single-request fetch for all episodes (0ms sequential delay)
      try {
        const res = await animeApi.getEpisodes(id, "all");
        if (!active) return;
        if (Array.isArray(res?.data) && res.data.length > 0) {
          const sorted = res.data.map((ep, idx) => ({
            ...ep,
            episode_number: ep.mal_id || idx + 1,
          }));
          episodesCache.set(id, sorted);
          setEpisodes(sorted);
          setLoading(false);
          return;
        }
      } catch {
        // Fallback to paginated loop below if page=all fails
      }

      // Step 2: Fallback paginated loop with retry so transient drops don't truncate episodes
      let pageNum = 1;
      let hasNext = true;
      const all: Episode[] = [];
      const seenKeys = new Set<string>();

      const addUniqueEpisodes = (items: Episode[]) => {
        for (const item of items) {
          const key = `${item.mal_id ?? "no-id"}-${item.episode_number}`;
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          all.push(item);
        }
      };

      while (hasNext && active) {
        let success = false;
        let retries = 0;
        let res: any = null;

        while (!success && retries < 2 && active) {
          try {
            res = await animeApi.getEpisodes(id, pageNum);
            success = true;
          } catch {
            retries++;
            if (retries < 2) {
              await new Promise((resolve) => setTimeout(resolve, 800));
            }
          }
        }

        if (!active) break;
        if (!success || !res?.data) {
          hasNext = false;
          break;
        }

        const eps = res.data.map((ep: any, idx: number) => ({
          ...ep,
          episode_number: ep.mal_id || (pageNum - 1) * 100 + idx + 1,
        }));

        if (eps.length === 0) {
          hasNext = false;
          break;
        }

        addUniqueEpisodes(eps);
        setEpisodes([...all]);

        hasNext = (res.pagination?.has_next_page ?? false) && eps.length > 0;
        setHasMore(hasNext);

        if (hasNext) {
          pageNum++;
          await new Promise((resolve) => setTimeout(resolve, 350));
        }
      }

      if (active) {
        if (all.length > 0) {
          episodesCache.set(id, all);
        }
        setLoading(false);
      }
    }

    loadAll();

    return () => {
      active = false;
    };
  }, [id]);

  const loadMore = useCallback(() => {
    // Handled automatically
  }, []);

  return { episodes, loading, error, hasMore, loadMore };
}

export function useAnimeRecommendations(id: number) {
  const [recommendations, setRecommendations] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const refetch = useCallback(() => {
    setRetryCount(0);
    setRefreshNonce((value) => value + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let retryTimer: number | undefined;
    setLoading(true);
    setError(null);

    animeApi
      .getRecommendations(id)
      .then((res) => {
        if (!cancelled) {
          setRecommendations(res.data || []);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          if (retryCount === 0) {
            retryTimer = window.setTimeout(() => {
              if (!cancelled) {
                setRetryCount(1);
              }
            }, 1200) as unknown as number;
            return;
          }

          setRecommendations([]);
          setError(null);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
      if (retryTimer) {
        window.clearTimeout(retryTimer);
      }
    };
  }, [id, retryCount, refreshNonce]);

  useEffect(() => {
    setRetryCount(0);
  }, [id]);

  return { recommendations, loading, error, refetch };
}

export function useAnimeSeasons(id: number) {
  return useAnimeQuery<AnimeSeason[]>(() => animeApi.getSeasons(id), [id], `seasons:${id}`);
}

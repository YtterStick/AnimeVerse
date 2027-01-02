import { useState, useEffect, useCallback } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { historyApi, watchlistApi } from "@/lib/api";
import type { WatchHistoryEntry, WatchlistEntry } from "@/types";

const HISTORY_CACHE_TTL_MS = 60_000;
let historyCache: { token: string; ts: number; data: WatchHistoryEntry[] } | null = null;
let historyInflight: { token: string; promise: Promise<WatchHistoryEntry[]> } | null = null;
const HISTORY_EVENT = "aniverse:history-changed";

function broadcastHistory(items: WatchHistoryEntry[]) {
  try {
    window.dispatchEvent(new CustomEvent<WatchHistoryEntry[]>(HISTORY_EVENT, { detail: items }));
  } catch {
    // Ignore
  }
}

export function useWatchHistory() {
  const { session } = useAuth();
  const token = session?.access_token || "";
  const [history, setHistory] = useState<WatchHistoryEntry[]>(() =>
    token && historyCache?.token === token ? historyCache.data : []
  );
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const onHistoryChanged = (e: Event) => {
      const custom = e as CustomEvent<WatchHistoryEntry[]>;
      if (Array.isArray(custom.detail)) {
        setHistory(custom.detail);
      }
    };
    window.addEventListener(HISTORY_EVENT, onHistoryChanged);
    return () => window.removeEventListener(HISTORY_EVENT, onHistoryChanged);
  }, []);

  const fetchHistory = useCallback(
    async (force = false) => {
      if (!token) {
        setHistory([]);
        return;
      }
      if (
        !force &&
        historyCache &&
        historyCache.token === token &&
        Date.now() - historyCache.ts < HISTORY_CACHE_TTL_MS
      ) {
        setHistory(historyCache.data);
        return;
      }
      setLoading(true);
      try {
        let promise: Promise<WatchHistoryEntry[]>;
        if (!force && historyInflight && historyInflight.token === token) {
          promise = historyInflight.promise;
        } else {
          promise = historyApi.getHistory(token).finally(() => {
            if (historyInflight?.token === token) historyInflight = null;
          });
          historyInflight = { token, promise };
        }
        const data = await promise;
        historyCache = { token, ts: Date.now(), data };
        setHistory(data);
        broadcastHistory(data);
      } catch (err) {
        console.error("Failed to fetch watch history:", err);
      } finally {
        setLoading(false);
      }
    },
    [token]
  );

  useEffect(() => {
    fetchHistory(false);
  }, [fetchHistory]);

  const deleteEntry = useCallback(
    async (id: string) => {
      if (!token) return;
      try {
        await historyApi.deleteEntry(token, id);
        setHistory((prev) => {
          const next = prev.filter((h) => h.id !== id);
          historyCache = { token, ts: Date.now(), data: next };
          queueMicrotask(() => broadcastHistory(next));
          return next;
        });
      } catch (err) {
        console.error("Failed to delete history item:", err);
      }
    },
    [token]
  );

  const clearHistory = useCallback(async () => {
    if (!token) return;
    try {
      await historyApi.clearAll(token);
      historyCache = { token, ts: Date.now(), data: [] };
      setHistory([]);
      broadcastHistory([]);
    } catch (err) {
      console.error("Failed to clear watch history:", err);
    }
  }, [token]);

  return { history, loading, refetch: () => fetchHistory(true), deleteEntry, clearHistory };
}

export function useSaveProgress() {
  const { session } = useAuth();

  const saveProgress = useCallback(
    async (data: {
      anime_id: number;
      anime_title: string;
      anime_image: string | null;
      episode_number: number;
      episode_title?: string | null;
      progress_seconds: number;
      duration_seconds: number;
    }) => {
      const numId = Number(data.anime_id);
      const numEp = Number(data.episode_number);
      if (!numId || isNaN(numId) || numId <= 0 || !numEp || isNaN(numEp) || numEp <= 0) {
        return;
      }
      if (!session?.access_token) return;
      try {
        await historyApi.saveProgress(session.access_token, {
          ...data,
          anime_id: numId,
          episode_number: numEp,
        });
      } catch (err) {
        // Local progress is already persisted every 2s; avoid noisy console errors on transient drops
        const msg = err instanceof Error ? err.message : String(err || "");
        if (!/failed to fetch|network|abort|timeout|connection/i.test(msg)) {
          console.warn("Progress sync skipped:", msg);
        }
      }
    },
    [session?.access_token]
  );

  return { saveProgress, isAuthenticated: !!session };
}

const LOCAL_WATCHLIST_KEY = "aniverse:watchlist";
const WATCHLIST_EVENT = "aniverse:watchlist-changed";

function broadcastWatchlist(items: WatchlistEntry[]) {
  try {
    window.dispatchEvent(new CustomEvent<WatchlistEntry[]>(WATCHLIST_EVENT, { detail: items }));
  } catch {
    // Ignore event errors in non-DOM contexts
  }
}

function getLocalWatchlist(): WatchlistEntry[] {
  try {
    const raw = localStorage.getItem(LOCAL_WATCHLIST_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveLocalWatchlist(items: WatchlistEntry[]) {
  try {
    localStorage.setItem(LOCAL_WATCHLIST_KEY, JSON.stringify(items));
  } catch {
    // quota exceeded or private mode
  }
}

const WATCHLIST_CACHE_TTL_MS = 60_000;
let watchlistCache: { token: string; ts: number; data: WatchlistEntry[] } | null = null;
let watchlistInflight: { token: string; promise: Promise<WatchlistEntry[]> } | null = null;

export function useWatchlist() {
  const { session } = useAuth();
  const token = session?.access_token || "";
  const [watchlist, setWatchlist] = useState<WatchlistEntry[]>(() => {
    if (token && watchlistCache?.token === token) return watchlistCache.data;
    return getLocalWatchlist();
  });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const onWatchlistChanged = (e: Event) => {
      const custom = e as CustomEvent<WatchlistEntry[]>;
      if (Array.isArray(custom.detail)) {
        setWatchlist(custom.detail);
      }
    };
    window.addEventListener(WATCHLIST_EVENT, onWatchlistChanged);
    return () => window.removeEventListener(WATCHLIST_EVENT, onWatchlistChanged);
  }, []);

  const fetchWatchlist = useCallback(
    async (force = false) => {
      if (!token) {
        setWatchlist(getLocalWatchlist());
        return;
      }
      if (
        !force &&
        watchlistCache &&
        watchlistCache.token === token &&
        Date.now() - watchlistCache.ts < WATCHLIST_CACHE_TTL_MS
      ) {
        setWatchlist(watchlistCache.data);
        return;
      }

      setLoading(true);
      try {
        let promise: Promise<WatchlistEntry[]>;
        if (!force && watchlistInflight && watchlistInflight.token === token) {
          promise = watchlistInflight.promise;
        } else {
          promise = (async () => {
            let data = await watchlistApi.getWatchlist(token);

            // Auto-sync guest items from localStorage if user recently logged in
            const local = getLocalWatchlist();
            if (local.length > 0) {
              for (const localItem of local) {
                if (!data.some((r) => r.anime_id === localItem.anime_id)) {
                  try {
                    const synced = await watchlistApi.addToWatchlist(token, {
                      anime_id: localItem.anime_id,
                      anime_title: localItem.anime_title,
                      anime_image: localItem.anime_image,
                      anime_type: localItem.anime_type,
                    });
                    data = [synced, ...data];
                  } catch (syncErr) {
                    console.warn("Failed to sync guest watchlist item:", syncErr);
                  }
                }
              }
              localStorage.removeItem(LOCAL_WATCHLIST_KEY);
            }
            return data;
          })().finally(() => {
            if (watchlistInflight?.token === token) watchlistInflight = null;
          });
          watchlistInflight = { token, promise };
        }

        const data = await promise;
        watchlistCache = { token, ts: Date.now(), data };
        setWatchlist(data);
        broadcastWatchlist(data);
      } catch (err) {
        console.error("Failed to fetch watchlist:", err);
      } finally {
        setLoading(false);
      }
    },
    [token]
  );

  useEffect(() => {
    fetchWatchlist(false);
  }, [fetchWatchlist]);

  const addToWatchlist = useCallback(
    async (data: {
      anime_id: number;
      anime_title: string;
      anime_image: string | null;
      anime_type: string | null;
    }) => {
      const newEntry: WatchlistEntry = {
        id: `local_${data.anime_id}`,
        user_id: session?.user?.id || "guest",
        anime_id: data.anime_id,
        anime_title: data.anime_title,
        anime_image: data.anime_image,
        anime_type: data.anime_type,
        added_at: new Date().toISOString(),
      };

      // Optimistic update
      setWatchlist((prev) => {
        if (prev.some((item) => item.anime_id === data.anime_id)) return prev;
        const next = [newEntry, ...prev];
        if (!session?.access_token) {
          saveLocalWatchlist(next);
        }
        queueMicrotask(() => broadcastWatchlist(next));
        return next;
      });

      if (session?.access_token) {
        try {
          const saved = await watchlistApi.addToWatchlist(session.access_token, data);
          // Replace optimistic entry with the persisted row
          setWatchlist((prev) => {
            const next = prev.map((item) => (item.anime_id === data.anime_id ? saved : item));
            watchlistCache = { token: session.access_token, ts: Date.now(), data: next };
            queueMicrotask(() => broadcastWatchlist(next));
            return next;
          });
        } catch (err) {
          console.error("Failed to add to watchlist:", err);
          // Roll back so the UI never shows an item that wasn't saved
          setWatchlist((prev) => {
            const next = prev.filter((item) => item.id !== newEntry.id);
            queueMicrotask(() => broadcastWatchlist(next));
            return next;
          });
          throw err;
        }
      }
    },
    [session?.access_token, session?.user?.id]
  );

  const removeFromWatchlist = useCallback(
    async (animeId: number) => {
      let removed: WatchlistEntry | undefined;
      // Optimistic update
      setWatchlist((prev) => {
        removed = prev.find((item) => item.anime_id === animeId);
        const next = prev.filter((item) => item.anime_id !== animeId);
        if (!session?.access_token) {
          saveLocalWatchlist(next);
        } else {
          watchlistCache = { token: session.access_token, ts: Date.now(), data: next };
        }
        queueMicrotask(() => broadcastWatchlist(next));
        return next;
      });

      if (session?.access_token) {
        try {
          await watchlistApi.removeFromWatchlist(session.access_token, animeId);
        } catch (err) {
          console.error("Failed to remove from watchlist:", err);
          if (removed) {
            const restore = removed;
            setWatchlist((prev) => {
              const next = [restore, ...prev];
              queueMicrotask(() => broadcastWatchlist(next));
              return next;
            });
          }
          throw err;
        }
      }
    },
    [session?.access_token]
  );

  const isInWatchlist = useCallback(
    (animeId: number) => watchlist.some((item) => item.anime_id === animeId),
    [watchlist]
  );

  return {
    watchlist,
    loading,
    addToWatchlist,
    removeFromWatchlist,
    isInWatchlist,
    refetch: () => fetchWatchlist(true),
  };
}

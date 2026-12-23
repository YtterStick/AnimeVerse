import { useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import { Star } from "lucide-react";
import { useMovies } from "@/hooks/useAnime";
import { useWatchHistory, useWatchlist } from "@/hooks/useWatchHistory";
import { getRecentLocalHistory, isEpisodeFinished } from "@/lib/watchProgress";
import { useTitleLanguage } from "@/contexts/TitleLanguageContext";

interface TvCollectionPageProps {
  mode: "movies" | "watchlist" | "history";
}

interface CollectionCard {
  key: string;
  to: string;
  title: string;
  image: string | null;
  badge?: string;
  score?: number | null;
  progressPct?: number;
}

export function TvCollectionPage({ mode }: TvCollectionPageProps) {
  const { formatTitle } = useTitleLanguage();
  const { data: movies, loading: moviesLoading } = useMovies();
  const { watchlist, loading: watchlistLoading } = useWatchlist();
  const { history, loading: historyLoading } = useWatchHistory();

  const heading =
    mode === "movies"
      ? "Anime Movies"
      : mode === "watchlist"
        ? "My Watchlist"
        : "Watch History";

  useEffect(() => {
    document.title = `${heading} • AniVerse TV`;
  }, [heading]);

  const cards = useMemo<CollectionCard[]>(() => {
    if (mode === "movies") {
      return (movies || []).map((a) => ({
        key: `movie-${a.mal_id}`,
        to: `/tv/anime/${a.mal_id}`,
        title: formatTitle(a),
        image:
          a.images?.webp?.large_image_url ||
          a.images?.jpg?.large_image_url ||
          a.images?.jpg?.image_url ||
          null,
        score: a.score,
        badge: a.year ? String(a.year) : undefined,
      }));
    }

    if (mode === "watchlist") {
      return watchlist.map((w) => ({
        key: `wl-${w.anime_id}`,
        to: `/tv/anime/${w.anime_id}`,
        title: w.anime_title,
        image: w.anime_image,
        badge: w.anime_type || undefined,
      }));
    }

    const local = getRecentLocalHistory();
    const map = new Map<number, { updatedAt: number; card: CollectionCard }>();

    for (const item of local) {
      if (!item?.animeId || !item.durationSeconds) continue;
      const finished = isEpisodeFinished(item.progressSeconds, item.durationSeconds);
      const pct = finished
        ? 100
        : Math.min(100, Math.round((item.progressSeconds / item.durationSeconds) * 100));
      map.set(item.animeId, {
        updatedAt: item.updatedAt || 0,
        card: {
          key: `hist-${item.animeId}`,
          to: `/tv/watch/${item.animeId}/${finished ? item.episodeNumber + 1 : item.episodeNumber}`,
          title: item.animeTitle || `Anime #${item.animeId}`,
          image: item.animeImage || null,
          badge: `EP ${item.episodeNumber}`,
          progressPct: pct,
        },
      });
    }

    for (const h of history) {
      if (!h?.anime_id || !h.duration_seconds) continue;
      const t = h.watched_at ? new Date(h.watched_at).getTime() : 0;
      const existing = map.get(h.anime_id);
      if (!existing || t > existing.updatedAt) {
        const finished = isEpisodeFinished(h.progress_seconds, h.duration_seconds);
        const pct = finished
          ? 100
          : Math.min(100, Math.round((h.progress_seconds / h.duration_seconds) * 100));
        map.set(h.anime_id, {
          updatedAt: t,
          card: {
            key: `hist-${h.anime_id}`,
            to: `/tv/watch/${h.anime_id}/${finished ? h.episode_number + 1 : h.episode_number}`,
            title: h.anime_title,
            image: h.anime_image || existing?.card.image || null,
            badge: `EP ${h.episode_number}`,
            progressPct: pct,
          },
        });
      }
    }

    return Array.from(map.values())
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((e) => e.card);
  }, [mode, movies, watchlist, history, formatTitle]);

  const loading =
    mode === "movies"
      ? moviesLoading && cards.length === 0
      : mode === "watchlist"
        ? watchlistLoading && cards.length === 0
        : historyLoading && cards.length === 0;

  return (
    <div className="space-y-8 pb-16">
      <h1 className="text-[clamp(1.75rem,2.6vw,2.75rem)] font-black text-white">
        {heading}
      </h1>

      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-6">
          {Array.from({ length: 10 }).map((_, i) => (
            <div
              key={i}
              className="aspect-[2/3] rounded-2xl bg-white/[0.06] animate-pulse"
            />
          ))}
        </div>
      ) : cards.length === 0 ? (
        <div className="p-14 rounded-3xl bg-[#12121a] border border-white/[0.06] text-center space-y-4">
          <p className="text-2xl font-bold text-white">
            {mode === "watchlist"
              ? "Your watchlist is empty"
              : mode === "history"
                ? "No watch history yet"
                : "No movies found"}
          </p>
          <Link
            to="/tv"
            data-tv-focusable="true"
            data-tv-autofocus="true"
            className="tv-focusable-btn inline-flex items-center px-8 py-4 rounded-xl bg-primary text-white text-xl font-bold outline-none"
          >
            Browse Home
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-6">
          {cards.map((card, idx) => (
            <Link
              key={card.key}
              to={card.to}
              data-tv-focusable="true"
              data-tv-autofocus={idx === 0 ? "true" : undefined}
              data-tv-row={`col-${Math.floor(idx / 5)}`}
              className="tv-focusable relative rounded-2xl overflow-hidden bg-[#14141c] outline-none"
            >
              <div className="aspect-[2/3] relative overflow-hidden bg-[#181822]">
                {card.image && (
                  <img
                    src={card.image}
                    alt={card.title}
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />
                )}
                <div className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/95 via-black/45 to-transparent" />
                {card.badge && (
                  <span className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-lg bg-primary/90 text-white text-xs font-extrabold">
                    {card.badge}
                  </span>
                )}
                {card.score && (
                  <span className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-lg bg-black/75 text-amber-300 text-xs font-bold flex items-center gap-1">
                    <Star className="w-3.5 h-3.5 fill-amber-300" />
                    {card.score.toFixed(1)}
                  </span>
                )}
                <div className="absolute inset-x-0 bottom-0 p-3 space-y-2">
                  <p className="text-base font-bold text-white line-clamp-2 leading-snug">
                    {card.title}
                  </p>
                  {typeof card.progressPct === "number" && (
                    <div className="h-1.5 w-full rounded-full bg-white/25 overflow-hidden">
                      <div
                        className="h-full bg-primary rounded-full"
                        style={{ width: `${Math.max(card.progressPct, 6)}%` }}
                      />
                    </div>
                  )}
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export default TvCollectionPage;

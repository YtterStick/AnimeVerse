import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Info, Play, Star } from "lucide-react";
import {
  useMovies,
  usePopular,
  useTopAiring,
  useTopRated,
  useTrending,
} from "@/hooks/useAnime";
import { useWatchHistory } from "@/hooks/useWatchHistory";
import { getRecentLocalHistory, isEpisodeFinished } from "@/lib/watchProgress";
import { useTitleLanguage } from "@/contexts/TitleLanguageContext";
import type { Anime } from "@/types";

interface TvContinueItem {
  animeId: number;
  title: string;
  image: string | null;
  episode: number;
  progressPct: number;
  updatedAt: number;
}

function getPoster(anime: Anime): string {
  return (
    anime.images?.webp?.large_image_url ||
    anime.images?.jpg?.large_image_url ||
    anime.images?.jpg?.image_url ||
    ""
  );
}

function TvPosterCard({
  anime,
  rowId,
  autoFocus,
  onFocusAnime,
}: {
  anime: Anime;
  rowId: string;
  autoFocus?: boolean;
  onFocusAnime: (a: Anime) => void;
}) {
  const { formatTitle } = useTitleLanguage();
  const title = formatTitle(anime);
  const poster = getPoster(anime);

  return (
    <Link
      to={`/tv/anime/${anime.mal_id}`}
      data-tv-focusable="true"
      data-tv-row={rowId}
      data-tv-autofocus={autoFocus ? "true" : undefined}
      onFocus={() => onFocusAnime(anime)}
      onMouseEnter={() => onFocusAnime(anime)}
      className="tv-focusable group relative w-[clamp(165px,13vw,230px)] shrink-0 rounded-2xl overflow-hidden bg-[#14141c] outline-none"
    >
      <div className="aspect-[2/3] w-full relative overflow-hidden bg-[#16161f]">
        {poster && (
          <img
            src={poster}
            alt={title}
            loading="lazy"
            className="w-full h-full object-cover"
          />
        )}
        <div className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/95 via-black/45 to-transparent" />
        {anime.score && (
          <span className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-lg bg-black/75 text-amber-300 text-xs font-bold flex items-center gap-1">
            <Star className="w-3.5 h-3.5 fill-amber-300" />
            {anime.score.toFixed(1)}
          </span>
        )}
        <div className="absolute inset-x-0 bottom-0 p-3">
          <p className="text-[clamp(0.95rem,1.05vw,1.15rem)] font-bold text-white line-clamp-2 leading-snug">
            {title}
          </p>
        </div>
      </div>
    </Link>
  );
}

function TvAnimeRow({
  id,
  title,
  items,
  autoFocusFirst,
  onFocusAnime,
}: {
  id: string;
  title: string;
  items: Anime[] | null;
  autoFocusFirst?: boolean;
  onFocusAnime: (a: Anime) => void;
}) {
  if (!items || items.length === 0) return null;

  return (
    <section className="space-y-4">
      <h2 className="text-[clamp(1.35rem,1.8vw,2rem)] font-bold text-white tracking-tight px-1">
        {title}
      </h2>
      <div className="tv-row-scroll flex gap-5 overflow-x-auto px-2 py-3 -mx-2">
        {items.slice(0, 18).map((anime, idx) => (
          <TvPosterCard
            key={`${id}-${anime.mal_id}`}
            anime={anime}
            rowId={id}
            autoFocus={Boolean(autoFocusFirst && idx === 0)}
            onFocusAnime={onFocusAnime}
          />
        ))}
      </div>
    </section>
  );
}

export function TvHomePage() {
  const { formatTitle } = useTitleLanguage();
  const { data: trending, loading: trendingLoading } = useTrending();
  const { data: topAiring } = useTopAiring();
  const { data: popular } = usePopular();
  const { data: movies } = useMovies();
  const { data: topRated } = useTopRated();
  const { history } = useWatchHistory();
  const [localHistory] = useState(() => getRecentLocalHistory());
  const [focusedAnime, setFocusedAnime] = useState<Anime | null>(null);

  useEffect(() => {
    document.title = "AniVerse TV";
  }, []);

  const heroAnime = focusedAnime || trending?.[0] || topAiring?.[0] || null;

  // Auto-focus first hero button or card when data lands
  useEffect(() => {
    if (!trending || trending.length === 0) return;
    if (document.activeElement && document.activeElement !== document.body) return;
    const timer = window.setTimeout(() => {
      const target =
        document.querySelector<HTMLElement>('[data-tv-autofocus="true"]') ||
        document.querySelector<HTMLElement>('[data-tv-focusable="true"]');
      target?.focus({ preventScroll: true });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [trending]);

  const continueItems = useMemo<TvContinueItem[]>(() => {
    const map = new Map<number, TvContinueItem>();

    for (const item of localHistory) {
      if (!item?.animeId || !item.durationSeconds) continue;
      const finished = isEpisodeFinished(item.progressSeconds, item.durationSeconds);
      const nextEp = finished ? item.episodeNumber + 1 : item.episodeNumber;
      const pct = finished
        ? 0
        : Math.min(100, Math.round((item.progressSeconds / item.durationSeconds) * 100));
      map.set(item.animeId, {
        animeId: item.animeId,
        title: item.animeTitle || `Anime #${item.animeId}`,
        image: item.animeImage || null,
        episode: nextEp,
        progressPct: pct,
        updatedAt: item.updatedAt || 0,
      });
    }

    for (const h of history) {
      if (!h?.anime_id || !h.duration_seconds) continue;
      const t = h.watched_at ? new Date(h.watched_at).getTime() : 0;
      const existing = map.get(h.anime_id);
      if (!existing || t > existing.updatedAt) {
        const finished = isEpisodeFinished(h.progress_seconds, h.duration_seconds);
        map.set(h.anime_id, {
          animeId: h.anime_id,
          title: h.anime_title,
          image: h.anime_image || existing?.image || null,
          episode: finished ? h.episode_number + 1 : h.episode_number,
          progressPct: finished
            ? 0
            : Math.min(100, Math.round((h.progress_seconds / h.duration_seconds) * 100)),
          updatedAt: t,
        });
      }
    }

    return Array.from(map.values())
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 12);
  }, [localHistory, history]);

  const heroTitle = heroAnime ? formatTitle(heroAnime) : "AniVerse TV";
  const heroPoster = heroAnime ? getPoster(heroAnime) : "";

  return (
    <div className="space-y-10 pb-16">
      {/* Dynamic Hero Spotlight */}
      <section className="relative min-h-[46vh] rounded-3xl overflow-hidden bg-[#12121a] border border-white/[0.06] flex items-end">
        {heroPoster && (
          <>
            <img
              key={heroAnime?.mal_id}
              src={heroPoster}
              alt=""
              aria-hidden="true"
              className="absolute inset-0 w-full h-full object-cover object-center scale-105 opacity-45 blur-md transition-all duration-500"
            />
            <img
              key={`fg-${heroAnime?.mal_id}`}
              src={heroPoster}
              alt={heroTitle}
              className="hidden lg:block absolute right-0 top-0 bottom-0 h-full w-[38%] object-cover object-top [mask-image:linear-gradient(to_left,black_55%,transparent_100%)]"
            />
          </>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#09090d] via-[#09090d]/70 to-transparent" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#09090d] via-[#09090d]/85 to-transparent" />

        <div className="relative z-10 p-[clamp(1.75rem,3.2vw,3.5rem)] max-w-[68%] space-y-5">
          {heroAnime ? (
            <>
              <div className="flex flex-wrap items-center gap-3 text-sm font-bold">
                {heroAnime.score && (
                  <span className="px-3 py-1 rounded-full bg-amber-400/20 text-amber-300 flex items-center gap-1.5">
                    <Star className="w-4 h-4 fill-amber-300" />
                    {heroAnime.score.toFixed(1)}
                  </span>
                )}
                {heroAnime.year && (
                  <span className="px-3 py-1 rounded-full bg-white/10 text-white/90">
                    {heroAnime.year}
                  </span>
                )}
                {heroAnime.type && (
                  <span className="px-3 py-1 rounded-full bg-white/10 text-white/90">
                    {heroAnime.type}
                  </span>
                )}
                {heroAnime.episodes && (
                  <span className="px-3 py-1 rounded-full bg-white/10 text-white/90">
                    {heroAnime.episodes} Episodes
                  </span>
                )}
              </div>

              <h1 className="text-[clamp(2rem,3.4vw,3.75rem)] font-black text-white leading-tight tracking-tight line-clamp-2">
                {heroTitle}
              </h1>

              {heroAnime.synopsis && (
                <p className="text-[clamp(1rem,1.25vw,1.35rem)] text-white/80 leading-relaxed line-clamp-3 max-w-3xl">
                  {heroAnime.synopsis}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-4 pt-2">
                <Link
                  to={`/tv/watch/${heroAnime.mal_id}/1`}
                  data-tv-focusable="true"
                  data-tv-row="hero"
                  data-tv-autofocus="true"
                  className="tv-focusable-btn inline-flex items-center gap-3 px-8 py-4 rounded-xl bg-primary hover:bg-primary/90 text-white text-xl font-bold outline-none"
                >
                  <Play className="w-6 h-6 fill-white" />
                  <span>Watch Now</span>
                </Link>
                <Link
                  to={`/tv/anime/${heroAnime.mal_id}`}
                  data-tv-focusable="true"
                  data-tv-row="hero"
                  className="tv-focusable-btn inline-flex items-center gap-3 px-8 py-4 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xl font-bold outline-none"
                >
                  <Info className="w-6 h-6" />
                  <span>More Info</span>
                </Link>
              </div>
            </>
          ) : (
            <div className="space-y-4">
              <div className="h-12 w-96 rounded-xl bg-white/10 animate-pulse" />
              <div className="h-6 w-[32rem] rounded-lg bg-white/10 animate-pulse" />
            </div>
          )}
        </div>
      </section>

      {/* Continue Watching */}
      {continueItems.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-[clamp(1.35rem,1.8vw,2rem)] font-bold text-white tracking-tight px-1">
            Continue Watching
          </h2>
          <div className="tv-row-scroll flex gap-5 overflow-x-auto px-2 py-3 -mx-2">
            {continueItems.map((item) => (
              <Link
                key={`cw-${item.animeId}`}
                to={`/tv/watch/${item.animeId}/${item.episode}`}
                data-tv-focusable="true"
                data-tv-row="continue"
                className="tv-focusable relative w-[clamp(165px,13vw,230px)] shrink-0 rounded-2xl overflow-hidden bg-[#14141c] outline-none"
              >
                <div className="aspect-[2/3] w-full relative overflow-hidden">
                  {item.image && (
                    <img
                      src={item.image}
                      alt={item.title}
                      loading="lazy"
                      className="w-full h-full object-cover"
                    />
                  )}
                  <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black via-black/60 to-transparent" />
                  <span className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-lg bg-primary text-white text-xs font-extrabold">
                    EP {item.episode}
                  </span>
                  <div className="absolute inset-x-0 bottom-0 p-3 space-y-2">
                    <p className="text-[clamp(0.95rem,1.05vw,1.15rem)] font-bold text-white line-clamp-2 leading-snug">
                      {item.title}
                    </p>
                    <div className="h-1.5 w-full rounded-full bg-white/25 overflow-hidden">
                      <div
                        className="h-full bg-primary rounded-full"
                        style={{ width: `${Math.max(item.progressPct, 6)}%` }}
                      />
                    </div>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Content Rows */}
      {trendingLoading && !trending ? (
        <div className="flex gap-5 overflow-hidden">
          {Array.from({ length: 7 }).map((_, i) => (
            <div
              key={i}
              className="w-[clamp(165px,13vw,230px)] aspect-[2/3] shrink-0 rounded-2xl bg-white/[0.06] animate-pulse"
            />
          ))}
        </div>
      ) : (
        <>
          <TvAnimeRow
            id="trending"
            title="Trending Now"
            items={trending}
            autoFocusFirst={!heroAnime}
            onFocusAnime={setFocusedAnime}
          />
          <TvAnimeRow
            id="top-airing"
            title="Top Airing"
            items={topAiring}
            onFocusAnime={setFocusedAnime}
          />
          <TvAnimeRow
            id="popular"
            title="Popular Series"
            items={popular}
            onFocusAnime={setFocusedAnime}
          />
          <TvAnimeRow
            id="movies"
            title="Anime Movies"
            items={movies}
            onFocusAnime={setFocusedAnime}
          />
          <TvAnimeRow
            id="top-rated"
            title="Top Rated"
            items={topRated}
            onFocusAnime={setFocusedAnime}
          />
        </>
      )}
    </div>
  );
}

export default TvHomePage;

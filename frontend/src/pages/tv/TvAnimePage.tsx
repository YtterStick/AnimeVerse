import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Bookmark, Check, Play, Star } from "lucide-react";
import { useAnimeDetail, useAnimeEpisodes, useAnimeSeasons } from "@/hooks/useAnime";
import { useWatchlist } from "@/hooks/useWatchHistory";
import { getLocalEpisodeProgress, getLocalLastWatched } from "@/lib/watchProgress";
import { useTitleLanguage } from "@/contexts/TitleLanguageContext";
import { parseAnimeIdParam, titleFromAnimeSlugParam } from "@/lib/animeRoutes";

const CHUNK_SIZE = 50;

export function TvAnimePage() {
  const { id } = useParams<{ id: string }>();
  const animeId = parseAnimeIdParam(id);
  const slugFallbackTitle = titleFromAnimeSlugParam(id);
  const navigate = useNavigate();
  const { formatTitle } = useTitleLanguage();

  const { anime, loading: animeLoading } = useAnimeDetail(animeId);
  const { episodes, loading: episodesLoading } = useAnimeEpisodes(animeId);
  const { data: seasons } = useAnimeSeasons(animeId);
  const { isInWatchlist, addToWatchlist, removeFromWatchlist } = useWatchlist();
  const [activeRangeIdx, setActiveRangeIdx] = useState(0);

  const lastWatched = useMemo(() => getLocalLastWatched(animeId), [animeId]);
  const resumeEpisode = lastWatched?.episodeNumber || 1;
  const saved = isInWatchlist(animeId);

  const title = anime ? formatTitle(anime) : slugFallbackTitle || `Loading...`;
  const poster =
    anime?.images?.webp?.large_image_url ||
    anime?.images?.jpg?.large_image_url ||
    anime?.images?.jpg?.image_url ||
    "";

  useEffect(() => {
    document.title = `${title} • AniVerse TV`;
  }, [title]);

  useEffect(() => {
    if (!animeLoading && anime) {
      const timer = window.setTimeout(() => {
        document.querySelector<HTMLElement>('[data-tv-autofocus="true"]')?.focus({
          preventScroll: true,
        });
      }, 80);
      return () => window.clearTimeout(timer);
    }
  }, [animeLoading, anime]);

  const sortedEpisodes = useMemo(() => {
    return [...episodes].sort((a, b) => a.episode_number - b.episode_number);
  }, [episodes]);

  const ranges = useMemo<[number, number][]>(() => {
    const out: [number, number][] = [];
    for (let i = 0; i < sortedEpisodes.length; i += CHUNK_SIZE) {
      const start = sortedEpisodes[i].episode_number;
      const end = sortedEpisodes[Math.min(i + CHUNK_SIZE - 1, sortedEpisodes.length - 1)].episode_number;
      out.push([start, end]);
    }
    return out;
  }, [sortedEpisodes]);

  const visibleEpisodes = useMemo(() => {
    const active = ranges[activeRangeIdx];
    if (!active) return sortedEpisodes;
    return sortedEpisodes.filter(
      (ep) => ep.episode_number >= active[0] && ep.episode_number <= active[1]
    );
  }, [sortedEpisodes, ranges, activeRangeIdx]);

  const handleToggleWatchlist = async () => {
    if (!anime) return;
    if (saved) {
      await removeFromWatchlist(anime.mal_id).catch(() => {});
    } else {
      await addToWatchlist({
        anime_id: anime.mal_id,
        anime_title: title,
        anime_image: poster || null,
        anime_type: anime.type || null,
      }).catch(() => {});
    }
  };

  if (animeLoading && !anime) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center">
        <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-10 pb-16">
      {/* Detail Hero */}
      <section className="relative rounded-3xl overflow-hidden bg-[#12121a] border border-white/[0.06] p-[clamp(1.75rem,3vw,3rem)]">
        {poster && (
          <img
            src={poster}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 w-full h-full object-cover opacity-30 blur-xl scale-110"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-r from-[#09090d] via-[#09090d]/85 to-[#09090d]/50" />

        <div className="relative z-10 flex flex-col lg:flex-row gap-8 lg:gap-12 items-start">
          {poster && (
            <img
              src={poster}
              alt={title}
              className="w-[clamp(200px,16vw,290px)] aspect-[2/3] object-cover rounded-2xl shadow-2xl border border-white/10 shrink-0"
            />
          )}

          <div className="flex-1 space-y-5 min-w-0">
            <div className="flex flex-wrap items-center gap-3 text-sm font-bold">
              {anime?.score && (
                <span className="px-3.5 py-1.5 rounded-full bg-amber-400/20 text-amber-300 flex items-center gap-1.5">
                  <Star className="w-4 h-4 fill-amber-300" />
                  {anime.score.toFixed(1)}
                </span>
              )}
              {anime?.year && (
                <span className="px-3.5 py-1.5 rounded-full bg-white/10 text-white/90">
                  {anime.year}
                </span>
              )}
              {anime?.type && (
                <span className="px-3.5 py-1.5 rounded-full bg-white/10 text-white/90">
                  {anime.type}
                </span>
              )}
              {anime?.status && (
                <span className="px-3.5 py-1.5 rounded-full bg-white/10 text-white/90">
                  {anime.status}
                </span>
              )}
              {anime?.episodes && (
                <span className="px-3.5 py-1.5 rounded-full bg-white/10 text-white/90">
                  {anime.episodes} Episodes
                </span>
              )}
            </div>

            <h1 className="text-[clamp(2rem,3.4vw,3.5rem)] font-black text-white leading-tight tracking-tight">
              {title}
            </h1>

            {anime?.genres && anime.genres.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {anime.genres.map((g) => (
                  <span
                    key={g.mal_id}
                    className="px-3 py-1 rounded-lg bg-white/[0.08] text-white/80 text-sm font-semibold"
                  >
                    {g.name}
                  </span>
                ))}
              </div>
            )}

            {anime?.synopsis && (
              <p className="text-[clamp(1rem,1.2vw,1.25rem)] text-white/80 leading-relaxed line-clamp-5 max-w-4xl">
                {anime.synopsis}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-4 pt-3">
              <Link
                to={`/tv/watch/${animeId}/${resumeEpisode}`}
                data-tv-focusable="true"
                data-tv-row="detail-actions"
                data-tv-autofocus="true"
                className="tv-focusable-btn inline-flex items-center gap-3 px-8 py-4 rounded-xl bg-primary hover:bg-primary/90 text-white text-xl font-bold outline-none"
              >
                <Play className="w-6 h-6 fill-white" />
                <span>
                  {lastWatched ? `Resume EP ${resumeEpisode}` : "Play EP 1"}
                </span>
              </Link>

              <button
                type="button"
                onClick={handleToggleWatchlist}
                data-tv-focusable="true"
                data-tv-row="detail-actions"
                className={`tv-focusable-btn inline-flex items-center gap-3 px-7 py-4 rounded-xl text-xl font-bold outline-none cursor-pointer ${
                  saved
                    ? "bg-emerald-600/25 border border-emerald-500/60 text-emerald-200"
                    : "bg-white/15 hover:bg-white/25 text-white"
                }`}
              >
                {saved ? <Check className="w-6 h-6" /> : <Bookmark className="w-6 h-6" />}
                <span>{saved ? "In Watchlist" : "Add to Watchlist"}</span>
              </button>

              <button
                type="button"
                onClick={() => navigate(-1)}
                data-tv-focusable="true"
                data-tv-row="detail-actions"
                className="tv-focusable-btn inline-flex items-center gap-2.5 px-6 py-4 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xl font-semibold outline-none cursor-pointer"
              >
                <ArrowLeft className="w-6 h-6" />
                <span>Back</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Seasons */}
      {seasons && seasons.length > 1 && (
        <section className="space-y-4">
          <h2 className="text-[clamp(1.35rem,1.8vw,2rem)] font-bold text-white">
            Seasons &amp; Related
          </h2>
          <div className="tv-row-scroll flex gap-4 overflow-x-auto px-2 py-2 -mx-2">
            {seasons.map((s) => (
              <Link
                key={s.mal_id}
                to={`/tv/anime/${s.mal_id}`}
                data-tv-focusable="true"
                data-tv-row="seasons"
                className={`tv-focusable-btn px-5 py-3 rounded-xl border text-base font-bold whitespace-nowrap shrink-0 outline-none ${
                  s.is_current || s.mal_id === animeId
                    ? "bg-primary/25 border-primary text-white"
                    : "bg-[#15151e] border-white/10 text-white/80"
                }`}
              >
                {s.season_label || s.title_english || s.title}
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Episodes Grid */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="text-[clamp(1.35rem,1.8vw,2rem)] font-bold text-white">
            Episodes {sortedEpisodes.length > 0 ? `(${sortedEpisodes.length})` : ""}
          </h2>

          {ranges.length > 1 && (
            <div className="flex flex-wrap gap-2.5">
              {ranges.map(([start, end], idx) => (
                <button
                  key={`${start}-${end}`}
                  type="button"
                  onClick={() => setActiveRangeIdx(idx)}
                  data-tv-focusable="true"
                  data-tv-row="ep-ranges"
                  className={`tv-focusable-btn px-4 py-2 rounded-xl text-base font-bold cursor-pointer outline-none ${
                    idx === activeRangeIdx
                      ? "bg-primary text-white"
                      : "bg-white/10 text-white/80 hover:bg-white/20"
                  }`}
                >
                  {start}–{end}
                </button>
              ))}
            </div>
          )}
        </div>

        {episodesLoading && sortedEpisodes.length === 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
            {Array.from({ length: 10 }).map((_, i) => (
              <div
                key={i}
                className="h-24 rounded-2xl bg-white/[0.06] animate-pulse"
              />
            ))}
          </div>
        ) : visibleEpisodes.length > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
            {visibleEpisodes.map((ep) => {
              const prog = getLocalEpisodeProgress(animeId, ep.episode_number);
              const pct =
                prog && prog.durationSeconds > 0
                  ? Math.min(
                      100,
                      Math.round((prog.progressSeconds / prog.durationSeconds) * 100)
                    )
                  : 0;
              return (
                <Link
                  key={ep.episode_number}
                  to={`/tv/watch/${animeId}/${ep.episode_number}`}
                  data-tv-focusable="true"
                  data-tv-row={`ep-row-${Math.floor((ep.episode_number - 1) / 5)}`}
                  className="tv-focusable-btn relative flex flex-col justify-between min-h-[104px] p-4 rounded-2xl bg-[#15151e] hover:bg-[#1e1e2b] border border-white/[0.08] overflow-hidden outline-none"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xl font-black text-white">
                      EP {ep.episode_number}
                    </span>
                    {ep.filler && (
                      <span className="text-[11px] font-bold uppercase px-2 py-0.5 rounded bg-amber-500/20 text-amber-300">
                        Filler
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-white/70 line-clamp-2 mt-1">
                    {ep.title || `Episode ${ep.episode_number}`}
                  </p>
                  {pct > 0 && (
                    <div className="absolute inset-x-0 bottom-0 h-1.5 bg-white/15">
                      <div
                        className="h-full bg-primary"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  )}
                </Link>
              );
            })}
          </div>
        ) : (
          <div className="p-8 rounded-2xl bg-[#14141c] border border-white/[0.06] flex items-center justify-between gap-6">
            <p className="text-lg text-white/75">
              Episode list is unavailable right now — you can still start watching Episode 1.
            </p>
            <Link
              to={`/tv/watch/${animeId}/1`}
              data-tv-focusable="true"
              className="tv-focusable-btn px-7 py-3.5 rounded-xl bg-primary text-white text-lg font-bold shrink-0 outline-none"
            >
              Play EP 1
            </Link>
          </div>
        )}
      </section>
    </div>
  );
}

export default TvAnimePage;

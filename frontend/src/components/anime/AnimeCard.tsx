import { memo } from "react";
import { Link } from "react-router-dom";
import { Star, Play } from "lucide-react";
import type { Anime } from "@/types";
import { formatScore } from "@/lib/utils";
import { useTitleLanguage } from "@/contexts/TitleLanguageContext";
import { animeDetailPath } from "@/lib/animeRoutes";

interface AnimeCardProps {
  anime: Anime;
  deferImage?: boolean;
}

export const AnimeCard = memo(function AnimeCard({ anime, deferImage = false }: AnimeCardProps) {
  const { formatTitle } = useTitleLanguage();
  const title = formatTitle(anime);
  // Use the smaller image_url (~30KB WebP) for carousel cards instead of
  // large_image_url (~300KB). Cards are only 180–220px wide, so 225×350px is plenty.
  const image =
    anime.images?.webp?.image_url ||
    anime.images?.jpg?.image_url ||
    anime.images?.webp?.large_image_url ||
    anime.images?.jpg?.large_image_url;
  const score = anime.score;
  const type = anime.type ? anime.type.replace(/_/g, " ") : null;
  const isUpcoming =
    anime.status === "Not yet aired" ||
    anime.status === "Upcoming" ||
    anime.status === "NOT_YET_RELEASED";

  const genreText =
    anime.genres && anime.genres.length > 0
      ? anime.genres
          .slice(0, 2)
          .map((g) => g.name)
          .join(" • ")
      : type || "Anime";

  return (
    <Link
      to={animeDetailPath(anime.mal_id, anime.title_english || anime.title)}
      state={{ anime }}
      className="group relative flex flex-col w-full h-full bg-card rounded-lg overflow-hidden shadow-sm card-hover border border-white/[0.07] hover:border-white/20"
    >
      {/* Clean Unobstructed Poster Image */}
      <div className="aspect-[2/3] w-full relative overflow-hidden bg-muted shrink-0">
        {!deferImage && image && (
          <img
            src={image}
            alt={title}
            width={200}
            height={300}
            loading="lazy"
            decoding="async"
            fetchPriority="low"
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        )}

        {/* Subtle bottom scrim so poster edge blends cleanly */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/50 to-transparent" />

        {/* Play overlay on hover */}
        <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex items-center justify-center">
          <div className="w-11 h-11 rounded-full bg-primary flex items-center justify-center shadow-lg transform scale-90 group-hover:scale-100 transition-transform duration-200">
            <Play className="w-5 h-5 text-white fill-white ml-0.5" />
          </div>
        </div>
      </div>

      {/* Uniform-height Info Footer */}
      <div className="p-3 flex-1 flex flex-col justify-between gap-2">
        <h3 className="text-sm font-semibold leading-snug line-clamp-2 min-h-[2.45rem] text-foreground group-hover:text-primary transition-colors duration-200">
          {title}
        </h3>

        <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span className="truncate">{genreText}</span>

          {score !== null && score > 0 ? (
            <span className="inline-flex items-center gap-1 font-semibold text-amber-400 tabular-nums shrink-0">
              <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
              {formatScore(score)}
            </span>
          ) : isUpcoming ? (
            <span className="font-semibold text-amber-400/90 tabular-nums shrink-0">
              {anime.year ? anime.year : "Soon"}
            </span>
          ) : null}
        </div>
      </div>
    </Link>
  );
});

export default AnimeCard;

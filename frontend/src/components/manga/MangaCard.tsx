import { Link } from "react-router-dom";
import { Star, BookOpen } from "lucide-react";
import { getMangaDisplayLabel, type MangaItem } from "@/lib/mangaApi";

interface MangaCardProps {
  manga: MangaItem;
}

export function MangaCard({ manga }: MangaCardProps) {
  const image = manga.coverMedium || manga.coverLarge;
  const formatLabel = getMangaDisplayLabel(manga);
  const subLabel =
    manga.genres && manga.genres.length > 0
      ? `${formatLabel} · ${manga.genres[0]}`
      : formatLabel;

  return (
    <Link
      to={`/manga/${manga.id}`}
      state={{ manga }}
      className="group relative flex flex-col w-full h-full bg-card rounded-lg overflow-hidden shadow-sm card-hover border border-white/[0.07] hover:border-white/20"
    >
      <div className="aspect-[2/3] w-full relative overflow-hidden bg-muted shrink-0">
        {image ? (
          <img
            src={image}
            alt={manga.title}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-muted-foreground">
            <BookOpen className="w-8 h-8" />
          </div>
        )}

        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/55 to-transparent" />

        <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-black/75 border border-white/10 text-[10px] font-semibold tracking-wide text-white/90 uppercase">
          {formatLabel}
        </span>

        <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex items-center justify-center">
          <div className="w-11 h-11 rounded-full bg-primary flex items-center justify-center shadow-lg transform scale-90 group-hover:scale-100 transition-transform duration-200">
            <BookOpen className="w-5 h-5 text-white" />
          </div>
        </div>
      </div>

      <div className="p-3 flex-1 flex flex-col justify-between gap-2">
        <h3 className="text-sm font-semibold leading-snug line-clamp-2 min-h-[2.45rem] text-foreground group-hover:text-primary transition-colors duration-200">
          {manga.title}
        </h3>

        <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span className="truncate">{subLabel}</span>

          {manga.score !== null && manga.score > 0 && (
            <span className="inline-flex items-center gap-1 font-semibold text-amber-400 tabular-nums shrink-0">
              <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
              {manga.score.toFixed(1)}
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}

export default MangaCard;

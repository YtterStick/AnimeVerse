import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Clock, Play, Star } from "lucide-react";
import { useAnimeSchedule } from "@/hooks/useAnime";
import { formatScore } from "@/lib/utils";
import { useTitleLanguage } from "@/contexts/TitleLanguageContext";
import { animeDetailPath } from "@/lib/animeRoutes";
import type { Anime } from "@/types";

const DAYS = [
  { id: "monday", label: "MON", full: "Monday", dayIndex: 1 },
  { id: "tuesday", label: "TUE", full: "Tuesday", dayIndex: 2 },
  { id: "wednesday", label: "WED", full: "Wednesday", dayIndex: 3 },
  { id: "thursday", label: "THU", full: "Thursday", dayIndex: 4 },
  { id: "friday", label: "FRI", full: "Friday", dayIndex: 5 },
  { id: "saturday", label: "SAT", full: "Saturday", dayIndex: 6 },
  { id: "sunday", label: "SUN", full: "Sunday", dayIndex: 0 },
];

const DAY_NAMES = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

function getTodayGmtDayId(): string {
  const dayIdx = new Date().getUTCDay();
  return DAY_NAMES[dayIdx] || "monday";
}

function formatGmtBroadcastTime(
  anime: Anime,
  selectedDayIndex: number
): string {
  let gmtDate: Date | null = null;

  if (anime.airing_at && anime.airing_at > 0) {
    gmtDate = new Date(anime.airing_at * 1000);
  } else if (anime.broadcast?.time) {
    const match = anime.broadcast.time.match(/(\d{1,2}):(\d{2})/);
    if (match) {
      const hours = parseInt(match[1], 10);
      const minutes = parseInt(match[2], 10);
      if (!isNaN(hours) && !isNaN(minutes) && hours <= 23 && minutes <= 59) {
        const nowUtc = new Date();
        const jstNow = new Date(nowUtc.getTime() + 9 * 60 * 60 * 1000);
        const deltaDays = (selectedDayIndex - jstNow.getUTCDay() + 7) % 7;
        const targetUtcMs = Date.UTC(
          jstNow.getUTCFullYear(),
          jstNow.getUTCMonth(),
          jstNow.getUTCDate() + deltaDays,
          hours - 9,
          minutes
        );
        gmtDate = new Date(targetUtcMs);
      }
    }
  }

  if (!gmtDate) return "TBA";

  const timeStr = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "GMT",
  }).format(gmtDate);

  const gmtDayIndex = gmtDate.getUTCDay();
  if (gmtDayIndex !== selectedDayIndex) {
    const weekday = new Intl.DateTimeFormat("en-GB", {
      weekday: "short",
      timeZone: "GMT",
    }).format(gmtDate);
    return `${weekday} ${timeStr} GMT`;
  }

  return `${timeStr} GMT`;
}

export function EstimatedSchedule() {
  const { formatTitle } = useTitleLanguage();
  const todayId = getTodayGmtDayId();
  const [selectedDay, setSelectedDay] = useState<string>(todayId);
  const sectionRef = useRef<HTMLElement>(null);
  const [nearViewport, setNearViewport] = useState(false);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setNearViewport(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNearViewport(true);
          obs.disconnect();
        }
      },
      { rootMargin: "500px" }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const { data: animeList, loading } = useAnimeSchedule(selectedDay, nearViewport);

  const activeDayObj = DAYS.find((d) => d.id === selectedDay) || DAYS[0];

  return (
    <section ref={sectionRef} className="w-full space-y-5 my-10 cv-auto">
      {/* Header with Title and Day Navigation */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-white/[0.08] pb-4">
        <div className="space-y-0.5">
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
            <span className="w-1 h-5 rounded-full bg-primary shrink-0" aria-hidden="true" />
            <span>Airing Schedule</span>
          </h2>
          <p className="text-[11px] sm:text-xs font-medium text-neutral-500 tracking-wider pl-3.5">
            放送スケジュール · Broadcast times in GMT
          </p>
        </div>

        {/* Segmented Weekday Tabs */}
        <div className="grid grid-cols-7 w-full md:w-auto md:inline-flex items-center gap-1 p-1 rounded-lg bg-white/[0.04] border border-white/[0.08]">
          {DAYS.map((day) => {
            const isSelected = day.id === selectedDay;
            const isToday = day.id === todayId;

            return (
              <button
                key={day.id}
                type="button"
                onClick={() => setSelectedDay(day.id)}
                className={`relative px-1.5 sm:px-3.5 py-1.5 rounded-md text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer select-none flex items-center justify-center gap-1 ${
                  isSelected
                    ? "bg-white text-black font-bold"
                    : "text-muted-foreground hover:text-white hover:bg-white/[0.06]"
                }`}
              >
                <span>{day.label}</span>
                {isToday && (
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isSelected ? "bg-primary" : "bg-primary/80"
                    }`}
                    title="Today (GMT)"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Schedule Content */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              className="flex items-center gap-3.5 p-3 rounded-lg border border-white/[0.06] bg-card animate-pulse"
            >
              <div className="w-14 h-20 rounded-md bg-muted/60 shrink-0" />
              <div className="flex-1 space-y-2 min-w-0">
                <div className="h-3.5 w-20 bg-muted/60 rounded" />
                <div className="h-4 w-5/6 bg-muted/60 rounded" />
                <div className="h-3 w-1/2 bg-muted/60 rounded" />
              </div>
            </div>
          ))}
        </div>
      ) : !animeList || animeList.length === 0 ? (
        <div className="text-center py-14 px-4 rounded-lg border border-white/[0.07] bg-card/50 space-y-2.5">
          <Clock className="w-8 h-8 text-muted-foreground/60 mx-auto" />
          <h3 className="text-sm sm:text-base font-semibold text-white">
            No scheduled broadcasts found for {activeDayObj.full}
          </h3>
          <p className="text-xs text-muted-foreground max-w-sm mx-auto">
            Check another day of the week above to view upcoming release times.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {animeList.map((anime: Anime, idx: number) => {
            const title = formatTitle(anime);
            const image =
              anime.images?.webp?.image_url ||
              anime.images?.jpg?.image_url ||
              anime.images?.webp?.large_image_url ||
              anime.images?.jpg?.large_image_url ||
              "/placeholder-anime.jpg";

            const gmtTimeLabel = formatGmtBroadcastTime(anime, activeDayObj.dayIndex);
            const episodeNum = anime.episode;

            return (
              <Link
                key={`${anime.mal_id}-${idx}`}
                to={animeDetailPath(anime.mal_id, anime.title_english || anime.title)}
                className="group flex items-center gap-3.5 p-3 rounded-lg border border-white/[0.07] bg-card hover:bg-white/[0.04] hover:border-white/20 transition-colors overflow-hidden"
              >
                {/* Poster Thumbnail */}
                <div className="w-14 h-20 rounded-md overflow-hidden bg-muted shrink-0 relative border border-white/10">
                  <img
                    src={image}
                    alt={title}
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <Play className="w-4 h-4 text-white fill-white" />
                  </div>
                </div>

                {/* Broadcast Time & Anime Info */}
                <div className="flex-1 min-w-0 flex flex-col justify-between self-stretch py-0.5">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                      <span className="font-semibold text-white/90 truncate">
                        {gmtTimeLabel}
                      </span>
                      {episodeNum && (
                        <span className="text-muted-foreground font-medium shrink-0">
                          Ep {episodeNum}
                        </span>
                      )}
                    </div>

                    <h3 className="text-sm font-semibold text-white group-hover:text-primary transition-colors line-clamp-2 leading-snug">
                      {title}
                    </h3>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground pt-1.5">
                    <span className="truncate">
                      {anime.genres && anime.genres.length > 0
                        ? anime.genres.slice(0, 2).map((g) => g.name).join(" • ")
                        : "Anime"}
                    </span>

                    {anime.score && anime.score > 0 ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-amber-400 tabular-nums shrink-0">
                        <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                        {formatScore(anime.score)}
                      </span>
                    ) : null}
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}

export default EstimatedSchedule;

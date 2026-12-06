import type { Anime, AnimeSeason, ApiResponse, Episode } from "@/types";
import {
  deriveEnglishFromRelations,
  extractEnglishTitleFromSynonyms,
  resolveDirectEnglishTitle,
} from "@/contexts/TitleLanguageContext";

const ANILIST_URL = "https://graphql.anilist.co";

const MEDIA_FIELDS = `
  id
  idMal
  title { romaji english native }
  synonyms
  description(asHtml: false)
  format
  episodes
  nextAiringEpisode { episode airingAt }
  status
  averageScore
  popularity
  favourites
  season
  seasonYear
  duration
  source
  genres
  isAdult
  startDate { year month day }
  endDate { year month day }
  coverImage { extraLarge large medium }
  bannerImage
  trailer { id site }
  studios(isMain: true) { nodes { id name } }
`;

const STATIC_GENRES: { id: number; name: string }[] = [
  { id: 1, name: "Action" },
  { id: 2, name: "Adventure" },
  { id: 4, name: "Comedy" },
  { id: 8, name: "Drama" },
  { id: 10, name: "Fantasy" },
  { id: 14, name: "Horror" },
  { id: 7, name: "Mystery" },
  { id: 22, name: "Romance" },
  { id: 24, name: "Sci-Fi" },
  { id: 36, name: "Slice of Life" },
  { id: 30, name: "Sports" },
  { id: 37, name: "Supernatural" },
  { id: 41, name: "Suspense" },
  { id: 40, name: "Psychological" },
  { id: 18, name: "Mecha" },
  { id: 19, name: "Music" },
  { id: 62, name: "Isekai" },
];

const ID_TO_GENRE: Record<number, string> = Object.fromEntries(
  STATIC_GENRES.map((g) => [g.id, g.name])
);

const BASE_ANILIST_GENRES = new Set([
  "Action",
  "Adventure",
  "Comedy",
  "Drama",
  "Ecchi",
  "Fantasy",
  "Horror",
  "Mahou Shoujo",
  "Mecha",
  "Music",
  "Mystery",
  "Psychological",
  "Romance",
  "Sci-Fi",
  "Slice of Life",
  "Sports",
  "Supernatural",
  "Thriller",
]);

function stripHtml(text: string | null | undefined): string | null {
  if (!text) return null;
  return text
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/?[^>]+(>|$)/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();
}

function mapStatus(status: string | null | undefined): string {
  switch (status) {
    case "RELEASING":
      return "Currently Airing";
    case "FINISHED":
      return "Finished Airing";
    case "NOT_YET_RELEASED":
      return "Not yet aired";
    default:
      return status || "Unknown";
  }
}

export function mapAniListToAnime(m: any): Anime {
  const large = m.coverImage?.extraLarge || m.coverImage?.large || "";
  const med = m.coverImage?.large || m.coverImage?.medium || large;
  const small = m.coverImage?.medium || med;
  const eps =
    m.episodes ||
    (m.nextAiringEpisode?.episode && m.nextAiringEpisode.episode > 1
      ? m.nextAiringEpisode.episode - 1
      : null);

  const romajiTitle = m.title?.romaji || m.title?.english || "Unknown Title";
  const englishTitle =
    (m.title?.english || "").trim() ||
    extractEnglishTitleFromSynonyms(m.synonyms, romajiTitle) ||
    deriveEnglishFromRelations(romajiTitle, m.relations?.edges) ||
    null;

  return {
    mal_id: m.idMal || m.id,
    images: {
      jpg: { image_url: med, small_image_url: small, large_image_url: large },
      webp: { image_url: med, small_image_url: small, large_image_url: large },
    },
    trailer:
      m.trailer?.site === "youtube" && m.trailer?.id
        ? {
            youtube_id: m.trailer.id,
            url: `https://www.youtube.com/watch?v=${m.trailer.id}`,
          }
        : { youtube_id: null, url: null },
    title: romajiTitle,
    title_english: englishTitle,
    title_japanese: m.title?.native || null,
    title_synonyms: Array.isArray(m.synonyms) ? m.synonyms : [],
    type: m.format || "TV",
    source: m.source ? String(m.source).replace(/_/g, " ") : null,
    episodes: eps,
    status: mapStatus(m.status),
    aired: {
      from: m.startDate?.year ? String(m.startDate.year) : null,
      to: m.endDate?.year ? String(m.endDate.year) : null,
      string: m.startDate?.year ? String(m.startDate.year) : "N/A",
    },
    duration: m.duration ? `${m.duration} min per ep` : null,
    rating: m.isAdult ? "R+" : "PG-13",
    score: m.averageScore ? Number((m.averageScore / 10).toFixed(2)) : null,
    scored_by: m.popularity || null,
    rank: null,
    popularity: m.popularity || null,
    members: m.popularity || null,
    synopsis: stripHtml(m.description),
    season: m.season ? String(m.season).toLowerCase() : null,
    year: m.seasonYear || m.startDate?.year || null,
    studios: (m.studios?.nodes || []).map((s: any) => ({
      mal_id: s.id,
      type: "anime",
      name: s.name,
    })),
    genres: (m.genres || []).map((g: string, idx: number) => ({
      mal_id: idx + 1,
      type: "anime",
      name: g,
    })),
  };
}

const ANILIST_CACHE_TTL_MS = 15 * 60 * 1000;
const ANILIST_MAX_CACHE = 80;
const anilistMemoryCache = new Map<string, { expiresAt: number; data: any }>();
const anilistInFlight = new Map<string, Promise<any>>();
let anilistRateLimitedUntil = 0;

export function isAniListRateLimited(): boolean {
  return Date.now() < anilistRateLimitedUntil;
}

function getAniListCacheKey(query: string, variables: Record<string, unknown>): string {
  return `${query.replace(/\s+/g, " ").trim()}::${JSON.stringify(variables)}`;
}

function readAniListCache(key: string): any | null {
  const now = Date.now();
  const mem = anilistMemoryCache.get(key);
  if (mem && mem.expiresAt > now) return mem.data;
  try {
    const raw = window.sessionStorage?.getItem(`aniverse:al:${key.slice(0, 120)}:${key.length}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { k: string; expiresAt: number; data: any };
    if (parsed?.k === key && parsed.expiresAt > now) {
      anilistMemoryCache.set(key, { expiresAt: parsed.expiresAt, data: parsed.data });
      return parsed.data;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function writeAniListCache(key: string, data: any): void {
  const expiresAt = Date.now() + ANILIST_CACHE_TTL_MS;
  if (anilistMemoryCache.size >= ANILIST_MAX_CACHE) {
    const oldest = anilistMemoryCache.keys().next().value;
    if (oldest) anilistMemoryCache.delete(oldest);
  }
  anilistMemoryCache.set(key, { expiresAt, data });
  try {
    window.sessionStorage?.setItem(
      `aniverse:al:${key.slice(0, 120)}:${key.length}`,
      JSON.stringify({ k: key, expiresAt, data })
    );
  } catch {
    // Ignore storage quota errors
  }
}

async function queryAniListBrowser(query: string, variables: Record<string, unknown> = {}) {
  const cacheKey = getAniListCacheKey(query, variables);
  const cached = readAniListCache(cacheKey);
  if (cached !== null) return cached;

  if (isAniListRateLimited()) {
    throw new Error("AniList rate-limited (cooldown active)");
  }

  const existing = anilistInFlight.get(cacheKey);
  if (existing) return existing;

  const task = (async () => {
    try {
      const res = await fetch(ANILIST_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(7000),
      });
      if (res.status === 429) {
        const retryAfter = parseInt(res.headers.get("Retry-After") || "", 10);
        const cooldownMs = Number.isFinite(retryAfter)
          ? Math.max(30_000, Math.min(retryAfter * 1000, 90_000))
          : 60_000;
        anilistRateLimitedUntil = Date.now() + cooldownMs;
        throw new Error("AniList browser fallback HTTP 429");
      }
      if (!res.ok) {
        throw new Error(`AniList browser fallback HTTP ${res.status}`);
      }
      const json = await res.json();
      if (json?.data) {
        writeAniListCache(cacheKey, json.data);
      }
      return json?.data;
    } catch (err) {
      // AniList omits Access-Control-Allow-Origin on 429 responses, so Chrome surfaces
      // them as TypeError ("Failed to fetch"). Trip a 45s cooldown so we don't spam 429s.
      if (err instanceof TypeError) {
        anilistRateLimitedUntil = Math.max(anilistRateLimitedUntil, Date.now() + 45_000);
      }
      throw err;
    } finally {
      anilistInFlight.delete(cacheKey);
    }
  })();

  anilistInFlight.set(cacheKey, task);
  return task;
}

function getNewlyReleasedDateBounds(): {
  startDate_greater: number;
  startDate_lesser: number;
} {
  const now = new Date();
  const minYear = now.getUTCFullYear() - 1;
  const maxDate =
    now.getUTCFullYear() * 10000 +
    (now.getUTCMonth() + 1) * 100 +
    Math.min(31, now.getUTCDate() + 1);
  return {
    startDate_greater: minYear * 10000,
    startDate_lesser: maxDate,
  };
}

function getStreamableMovieMaxDate(): number {
  const cutoff = new Date(Date.now() - 180 * 24 * 60 * 60 * 1000);
  return (
    cutoff.getUTCFullYear() * 10000 +
    (cutoff.getUTCMonth() + 1) * 100 +
    cutoff.getUTCDate()
  );
}

export async function fetchMediaListFallback(
  sort: string[],
  page = 1,
  perPage = 25,
  extraVars: Record<string, unknown> = {}
): Promise<ApiResponse<Anime[]>> {
  const query = `
    query ($page: Int, $perPage: Int, $sort: [MediaSort], $isAdult: Boolean, $status: MediaStatus, $status_in: [MediaStatus], $format: MediaFormat, $format_in: [MediaFormat], $search: String, $genre_in: [String], $tag_in: [String], $licensedBy_in: [String], $startDate_greater: FuzzyDateInt, $startDate_lesser: FuzzyDateInt, $popularity_greater: Int) {
      Page(page: $page, perPage: $perPage) {
        pageInfo { total perPage currentPage lastPage hasNextPage }
        media(type: ANIME, isAdult: $isAdult, sort: $sort, status: $status, status_in: $status_in, format: $format, format_in: $format_in, search: $search, genre_in: $genre_in, tag_in: $tag_in, licensedBy_in: $licensedBy_in, startDate_greater: $startDate_greater, startDate_lesser: $startDate_lesser, popularity_greater: $popularity_greater) {
          ${MEDIA_FIELDS}
        }
      }
    }
  `;
  const data = await queryAniListBrowser(query, {
    page,
    perPage,
    sort,
    ...extraVars,
    isAdult: "isAdult" in extraVars ? extraVars.isAdult : false,
  });
  const pageInfo = data?.Page?.pageInfo || {};
  const list = (data?.Page?.media || [])
    .filter((m: any) => m && (m.idMal || m.id))
    .map(mapAniListToAnime);

  const hasNext = list.length === perPage && Boolean(pageInfo.hasNextPage);
  const lastPage = !hasNext
    ? Math.max(1, page)
    : pageInfo.total && pageInfo.total < 5000
    ? Math.max(page, Math.ceil(pageInfo.total / perPage))
    : page + 1;

  return {
    data: list,
    pagination: {
      last_visible_page: lastPage,
      has_next_page: hasNext,
      current_page: pageInfo.currentPage || page,
      items: {
        count: list.length,
        total: pageInfo.total || list.length,
        per_page: perPage,
      },
    },
  };
}

export const anilistBrowserFallback = {
  trending: (page = 1) =>
    fetchMediaListFallback(["TRENDING_DESC", "POPULARITY_DESC"], page, 25, {
      status: "RELEASING",
    }),

  topAiring: (page = 1) =>
    fetchMediaListFallback(["SCORE_DESC", "POPULARITY_DESC"], page, 25, {
      status: "RELEASING",
    }),

  upcoming: (page = 1) =>
    fetchMediaListFallback(["POPULARITY_DESC", "TRENDING_DESC"], page, 25, {
      status: "NOT_YET_RELEASED",
    }),

  netflix: (page = 1) =>
    fetchMediaListFallback(["TRENDING_DESC", "POPULARITY_DESC"], page, 25, {
      licensedBy_in: ["Netflix"],
      format_in: ["TV", "ONA"],
      status_in: ["RELEASING", "FINISHED"],
    }),

  newlyReleased: (page = 1) =>
    fetchMediaListFallback(["START_DATE_DESC", "POPULARITY_DESC"], page, 25, {
      status_in: ["RELEASING", "FINISHED"],
      format_in: ["TV", "ONA"],
      ...getNewlyReleasedDateBounds(),
      popularity_greater: 2000,
    }),

  movies: (page = 1) =>
    fetchMediaListFallback(["POPULARITY_DESC", "SCORE_DESC"], page, 25, {
      format: "MOVIE",
      status_in: ["RELEASING", "FINISHED"],
      startDate_lesser: getStreamableMovieMaxDate(),
    }),

  popular: (page = 1) => fetchMediaListFallback(["POPULARITY_DESC"], page, 25),

  topRated: (page = 1) =>
    fetchMediaListFallback(["SCORE_DESC", "POPULARITY_DESC"], page, 25),

  search: (
    query: string,
    page = 1,
    genres = "",
    orderBy = "",
    status = "",
    type = "",
    adult = ""
  ) => {
    const extraVars: Record<string, unknown> = {};
    if (adult === "only") extraVars.isAdult = true;
    else if (adult === "include" || adult === "true") extraVars.isAdult = undefined;
    else extraVars.isAdult = false;
    if (query.trim()) extraVars.search = query.trim();
    const normStatus = status.toLowerCase();
    if (normStatus === "airing") extraVars.status = "RELEASING";
    else if (normStatus === "upcoming") extraVars.status = "NOT_YET_RELEASED";
    else if (normStatus === "complete" || normStatus === "completed") extraVars.status = "FINISHED";

    const normType = type.toLowerCase();
    if (normType === "tv") extraVars.format = "TV";
    else if (normType === "movie") extraVars.format = "MOVIE";
    else if (normType === "ova") extraVars.format = "OVA";
    else if (normType === "special") extraVars.format = "SPECIAL";

    if (normType === "movie" && !extraVars.status && !query.trim()) {
      extraVars.status_in = ["RELEASING", "FINISHED"];
      extraVars.startDate_lesser = getStreamableMovieMaxDate();
    }

    if (orderBy === "netflix") {
      extraVars.licensedBy_in = ["Netflix"];
      if (!extraVars.status) extraVars.status_in = ["RELEASING", "FINISHED"];
      if (!extraVars.format) extraVars.format_in = ["TV", "ONA"];
    }

    const isNewlyReleased = orderBy === "newly-released" || orderBy === "start_date";
    if (isNewlyReleased) {
      if (!extraVars.status) extraVars.status_in = ["RELEASING", "FINISHED"];
      if (!extraVars.format) extraVars.format_in = ["TV", "ONA"];
      Object.assign(extraVars, getNewlyReleasedDateBounds());
      if (!query.trim() && !genres) extraVars.popularity_greater = 2000;
    }

    if (genres) {
      const genreIn: string[] = [];
      const tagIn: string[] = [];
      for (const token of genres.split(",").map((s) => s.trim()).filter(Boolean)) {
        const num = parseInt(token, 10);
        const name = !isNaN(num) && ID_TO_GENRE[num] ? ID_TO_GENRE[num] : token;
        if (BASE_ANILIST_GENRES.has(name)) genreIn.push(name);
        else if (name.toLowerCase() === "suspense") genreIn.push("Thriller");
        else tagIn.push(name);
      }
      if (genreIn.length) extraVars.genre_in = genreIn;
      if (tagIn.length) extraVars.tag_in = tagIn;
    }

    const sort =
      orderBy === "score"
        ? ["SCORE_DESC", "POPULARITY_DESC"]
        : orderBy === "trending" || orderBy === "netflix"
        ? ["TRENDING_DESC", "POPULARITY_DESC"]
        : isNewlyReleased
        ? ["START_DATE_DESC", "POPULARITY_DESC"]
        : ["POPULARITY_DESC", "SCORE_DESC"];

    return fetchMediaListFallback(sort, page, 25, extraVars);
  },

  schedule: async (day = "monday"): Promise<ApiResponse<Anime[]>> => {
    const dayMap: Record<string, number> = {
      sunday: 0,
      monday: 1,
      tuesday: 2,
      wednesday: 3,
      thursday: 4,
      friday: 5,
      saturday: 6,
    };
    const targetIdx = dayMap[day.toLowerCase()] ?? 1;
    const now = new Date();
    const diff = targetIdx - now.getUTCDay();
    const targetDate = new Date(now);
    targetDate.setUTCDate(now.getUTCDate() + diff);
    targetDate.setUTCHours(0, 0, 0, 0);
    const start = Math.floor(targetDate.getTime() / 1000) - 86400;
    const end = start + 2 * 86400;

    const query = `
      query ($start: Int, $end: Int) {
        Page(page: 1, perPage: 50) {
          airingSchedules(airingAt_greater: $start, airingAt_lesser: $end, sort: TIME) {
            airingAt
            episode
            media { ${MEDIA_FIELDS} countryOfOrigin }
          }
        }
      }
    `;
    const data = await queryAniListBrowser(query, { start, end });
    const prefix = day.slice(0, 3).toLowerCase();
    const list = (data?.Page?.airingSchedules || [])
      .filter((item: any) => {
        if (!item?.media?.idMal || item?.media?.isAdult) return false;
        if (item?.media?.countryOfOrigin && item.media.countryOfOrigin !== "JP") return false;
        const d = new Date(item.airingAt * 1000);
        const jst = d
          .toLocaleDateString("en-US", { weekday: "short", timeZone: "Asia/Tokyo" })
          .toLowerCase();
        return jst === prefix;
      })
      .map((item: any) => ({
        ...mapAniListToAnime(item.media),
        airing_at: item.airingAt ?? null,
        episode: item.episode ?? null,
      }));

    return {
      data: list,
      pagination: {
        last_visible_page: 1,
        has_next_page: false,
        current_page: 1,
        items: { count: list.length, total: list.length, per_page: 50 },
      },
    };
  },

  genres: async (): Promise<{ data: { id: number; name: string }[] }> => ({
    data: STATIC_GENRES,
  }),

  byId: async (id: number): Promise<{ data: Anime }> => {
    try {
      const jikanRes = await fetch(`https://api.jikan.moe/v4/anime/${id}`, {
        signal: AbortSignal.timeout(3200),
      });
      if (jikanRes.ok) {
        const json = await jikanRes.json();
        if (json?.data) {
          const animeData = json.data as Anime;
          if (!animeData.title_english) {
            animeData.title_english = resolveDirectEnglishTitle(animeData);
          }
          return { data: animeData };
        }
      }
    } catch {
      // Fall through to AniList
    }
    const data = await queryAniListBrowser(
      `query ($idMal: Int) {
        Media(idMal: $idMal, type: ANIME) {
          ${MEDIA_FIELDS}
          relations {
            edges {
              relationType(version: 2)
              node {
                idMal
                title { romaji english }
                synonyms
              }
            }
          }
        }
      }`,
      { idMal: id }
    );
    if (!data?.Media) throw new Error("Anime not found");
    return { data: mapAniListToAnime(data.Media) };
  },

  episodes: async (id: number): Promise<ApiResponse<Episode[]>> => {
    try {
      const data = await queryAniListBrowser(
        `query ($idMal: Int) {
          Media(idMal: $idMal, type: ANIME) {
            episodes
            nextAiringEpisode { episode }
            streamingEpisodes { title }
          }
        }`,
        { idMal: id }
      );
      const m = data?.Media;
      const titleMap = new Map<number, string>();
      for (const se of m?.streamingEpisodes || []) {
        const match = String(se.title || "").match(/Episode\s+(\d+)\s*[-–:]?\s*(.*)/i);
        if (match) {
          const epNum = parseInt(match[1], 10);
          if (!isNaN(epNum)) titleMap.set(epNum, match[2]?.trim() || `Episode ${epNum}`);
        }
      }
      const airedCount = m?.nextAiringEpisode?.episode
        ? Math.max(1, m.nextAiringEpisode.episode - 1)
        : m?.episodes || titleMap.size || 12;
      const total = Math.max(airedCount, titleMap.size, 1);
      const eps: Episode[] = [];
      for (let i = 1; i <= total; i++) {
        eps.push({
          mal_id: i,
          title: titleMap.get(i) || `Episode ${i}`,
          title_japanese: null,
          title_romanji: null,
          aired: null,
          filler: false,
          recap: false,
          episode_number: i,
        });
      }
      return {
        data: eps,
        pagination: {
          last_visible_page: 1,
          has_next_page: false,
          current_page: 1,
          items: { count: eps.length, total: eps.length, per_page: eps.length },
        },
      };
    } catch {
      // Fallback to Jikan episodes API if AniList is rate-limited
      const jikanRes = await fetch(`https://api.jikan.moe/v4/anime/${id}/episodes`, {
        signal: AbortSignal.timeout(4500),
      });
      if (!jikanRes.ok) throw new Error(`Episodes fallback HTTP ${jikanRes.status}`);
      const json = await jikanRes.json();
      const raw = Array.isArray(json?.data) ? json.data : [];
      const eps: Episode[] = raw.map((ep: any, idx: number) => ({
        mal_id: ep.mal_id || idx + 1,
        title: ep.title || `Episode ${ep.mal_id || idx + 1}`,
        title_japanese: ep.title_japanese || null,
        title_romanji: ep.title_romanji || null,
        aired: ep.aired || null,
        filler: Boolean(ep.filler),
        recap: Boolean(ep.recap),
        episode_number: ep.mal_id || idx + 1,
      }));
      return {
        data: eps,
        pagination: {
          last_visible_page: 1,
          has_next_page: false,
          current_page: 1,
          items: { count: eps.length, total: eps.length, per_page: eps.length },
        },
      };
    }
  },

  recommendations: async (id: number): Promise<ApiResponse<any[]>> => {
    const data = await queryAniListBrowser(
      `query ($idMal: Int) {
        Media(idMal: $idMal, type: ANIME) {
          recommendations(perPage: 15, sort: [RATING_DESC]) {
            nodes {
              rating
              mediaRecommendation {
                idMal
                title { romaji english native }
                synonyms
                coverImage { extraLarge large medium }
              }
            }
          }
        }
      }`,
      { idMal: id }
    );
    const nodes = data?.Media?.recommendations?.nodes || [];
    const mapped = nodes
      .filter((n: any) => n?.mediaRecommendation?.idMal)
      .map((n: any) => {
        const rec = n.mediaRecommendation;
        const recRomaji = rec.title?.romaji || rec.title?.english || "Anime";
        const recEnglish =
          (rec.title?.english || "").trim() ||
          extractEnglishTitleFromSynonyms(rec.synonyms, recRomaji) ||
          null;
        const img =
          rec.coverImage?.extraLarge || rec.coverImage?.large || rec.coverImage?.medium || "";
        return {
          entry: {
            mal_id: rec.idMal,
            title: recRomaji,
            title_english: recEnglish,
            title_japanese: rec.title?.native || null,
            title_synonyms: Array.isArray(rec.synonyms) ? rec.synonyms : [],
            images: {
              jpg: { image_url: img, small_image_url: img, large_image_url: img },
              webp: { image_url: img, small_image_url: img, large_image_url: img },
            },
          },
          votes: n.rating || 1,
        };
      });
    return { data: mapped };
  },

  seasons: async (id: number): Promise<ApiResponse<AnimeSeason[]>> => {
    const data = await queryAniListBrowser(
      `query ($idMal: Int) {
        Media(idMal: $idMal, type: ANIME) {
          idMal format status episodes seasonYear
          startDate { year }
          coverImage { large medium }
          title { english romaji native }
          synonyms
          relations {
            edges {
              relationType(version: 2)
              node {
                idMal type format status episodes seasonYear
                startDate { year }
                coverImage { large medium }
                title { english romaji native }
                synonyms
              }
            }
          }
        }
      }`,
      { idMal: id }
    );
    const root = data?.Media;
    if (!root) return { data: [] };

    const edges = root.relations?.edges || [];
    const rootRomaji = root.title?.romaji || root.title?.english || "Main Series";
    const rootEnglish =
      (root.title?.english || "").trim() ||
      extractEnglishTitleFromSynonyms(root.synonyms, rootRomaji) ||
      deriveEnglishFromRelations(rootRomaji, edges) ||
      null;

    const syntheticEdges = [
      { relationType: "PARENT", node: { title: root.title, synonyms: root.synonyms } },
      ...edges,
    ];

    const items: AnimeSeason[] = [
      {
        mal_id: root.idMal || id,
        title: rootRomaji,
        title_english: rootEnglish,
        title_japanese: root.title?.native || null,
        image: root.coverImage?.large || root.coverImage?.medium || null,
        year: root.seasonYear || root.startDate?.year || null,
        format: root.format || "TV",
        episodes: root.episodes || null,
        status: mapStatus(root.status),
        season_label: "Current",
        season_number: 1,
        is_current: true,
      },
    ];

    for (const edge of edges) {
      const n = edge?.node;
      if (!n?.idMal || n.type !== "ANIME" || edge.relationType === "CHARACTER") continue;
      if (!items.some((x) => x.mal_id === n.idMal)) {
        const nodeRomaji = n.title?.romaji || n.title?.english || "Related";
        const nodeEnglish =
          (n.title?.english || "").trim() ||
          extractEnglishTitleFromSynonyms(n.synonyms, nodeRomaji) ||
          deriveEnglishFromRelations(nodeRomaji, syntheticEdges) ||
          null;
        items.push({
          mal_id: n.idMal,
          title: nodeRomaji,
          title_english: nodeEnglish,
          title_japanese: n.title?.native || null,
          image: n.coverImage?.large || n.coverImage?.medium || null,
          year: n.seasonYear || n.startDate?.year || null,
          format: n.format || "TV",
          episodes: n.episodes || null,
          status: mapStatus(n.status),
          season_label: String(edge.relationType || "RELATED").replace(/_/g, " "),
          season_number: null,
          is_current: false,
        });
      }
    }
    return { data: items };
  },
};

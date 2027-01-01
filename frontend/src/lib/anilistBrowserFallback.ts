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
    banner_image: m.bannerImage || null,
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

const ANIME_SEARCH_ALIASES: Record<string, string> = {
  aot: "Attack on Titan",
  snk: "Shingeki no Kyojin",
  jjk: "Jujutsu Kaisen",
  mha: "My Hero Academia",
  bnha: "My Hero Academia",
  kny: "Demon Slayer",
  ds: "Demon Slayer",
  csm: "Chainsaw Man",
  fmab: "Fullmetal Alchemist: Brotherhood",
  fma: "Fullmetal Alchemist",
  hxh: "Hunter x Hunter",
  opm: "One Punch Man",
  sao: "Sword Art Online",
  rezero: "Re:Zero",
  "re zero": "Re:Zero",
  tbate: "The Beginning After the End",
  danmachi: "Dungeon ni Deai",
  konosuba: "KonoSuba",
  oregairu: "Yahari Ore no Seishun",
  tensura: "Tensei shitara Slime Datta Ken",
  slime: "Tensei shitara Slime Datta Ken",
  mushoku: "Mushoku Tensei",
  onepiece: "One Piece",
  sololeveling: "Solo Leveling",
  demonslayer: "Demon Slayer",
  dragonball: "Dragon Ball",
  dbz: "Dragon Ball Z",
  dbs: "Dragon Ball Super",
  deathnote: "Death Note",
  blackclover: "Black Clover",
  tokyoghoul: "Tokyo Ghoul",
  tokyorevengers: "Tokyo Revengers",
  bluelock: "Blue Lock",
  oshinoko: "Oshi no Ko",
  dandadan: "Dandadan",
  spyxfamily: "Spy x Family",
  spyfamily: "Spy x Family",
  kaiju8: "Kaiju No. 8",
  kaijuno8: "Kaiju No. 8",
  shangrila: "Shangri-La Frontier",
  slf: "Shangri-La Frontier",
  apothecary: "The Apothecary Diaries",
  vinland: "Vinland Saga",
  steinsgate: "Steins;Gate",
  codegeass: "Code Geass",
  mobpsycho: "Mob Psycho 100",
  jojo: "JoJo no Kimyou na Bouken",
  jjba: "JoJo no Kimyou na Bouken",
  ngnl: "No Game No Life",
  highschooldxd: "High School DxD",
  dxd: "High School DxD",
  lotm: "Lord of Mysteries",
  "solo leveling": "Solo Leveling",
};

const SEARCH_STOP_WORDS = new Set([
  "the",
  "a",
  "an",
  "of",
  "in",
  "on",
  "to",
  "no",
  "and",
  "with",
  "for",
  "at",
  "by",
  "is",
  "it",
  "anime",
  "season",
  "part",
  "ep",
  "episode",
  "movie",
  "series",
]);

function normalizeSearchQuery(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, " ");
  if (!cleaned) return "";
  const compact = cleaned.toLowerCase().replace(/[^a-z0-9\s]/g, "").trim();
  if (ANIME_SEARCH_ALIASES[compact]) return ANIME_SEARCH_ALIASES[compact];
  const spaceless = compact.replace(/\s+/g, "");
  if (ANIME_SEARCH_ALIASES[spaceless]) return ANIME_SEARCH_ALIASES[spaceless];
  return cleaned;
}

function buildRelaxedSearchQueries(normalized: string): string[] {
  const candidates: string[] = [];
  const seen = new Set<string>([normalized.toLowerCase()]);
  const add = (q: string) => {
    const t = q.trim();
    if (t.length >= 3 && !seen.has(t.toLowerCase())) {
      seen.add(t.toLowerCase());
      candidates.push(t);
    }
  };

  // 1. Strip punctuation & stop words
  const words = normalized
    .replace(/[:\-_/.!?'"()]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const meaningful = words.filter((w) => !SEARCH_STOP_WORDS.has(w.toLowerCase()));
  if (meaningful.length > 0 && meaningful.length < words.length) {
    add(meaningful.join(" "));
  }

  // 2. If multi-word, try the longest 2 words or first 2 meaningful words (helps when user adds extra words or a typo at the end)
  if (meaningful.length >= 2) {
    add(meaningful.slice(0, 2).join(" "));
    const longest = [...meaningful].sort((a, b) => b.length - a.length)[0];
    if (longest && longest.length >= 4) add(longest);
  } else if (words.length === 1 && words[0].length >= 5) {
    // 3. Single-word typo fallback: trim last 2 chars (e.g., "frieran" -> "frier", "naroto" -> "naro")
    add(words[0].slice(0, Math.max(4, words[0].length - 2)));
  }

  return candidates;
}

async function searchKitsuPrefixFallback(
  q: string,
  adult = ""
): Promise<ApiResponse<Anime[]> | null> {
  try {
    const url = `https://kitsu.io/api/edge/anime?filter%5Btext%5D=${encodeURIComponent(q)}&page%5Blimit%5D=10&include=mappings`;
    const res = await fetch(url, {
      headers: { Accept: "application/vnd.api+json" },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const dataItems = Array.isArray(json?.data) ? json.data : [];
    if (dataItems.length === 0) return null;

    // 1. Extract MAL IDs from Kitsu mappings (preserve Kitsu relevance order)
    const mappingToMalId = new Map<string, number>();
    if (Array.isArray(json?.included)) {
      for (const inc of json.included) {
        if (
          inc?.type === "mappings" &&
          inc?.attributes?.externalSite === "myanimelist/anime" &&
          inc?.attributes?.externalId
        ) {
          const parsed = parseInt(String(inc.attributes.externalId), 10);
          if (Number.isFinite(parsed) && parsed > 0) {
            mappingToMalId.set(String(inc.id), parsed);
          }
        }
      }
    }

    const malIds: number[] = [];
    const seenIds = new Set<number>();
    const canonicalTitles: string[] = [];

    for (const item of dataItems) {
      const canonical =
        item?.attributes?.canonicalTitle ||
        item?.attributes?.titles?.en ||
        item?.attributes?.titles?.en_jp ||
        "";
      if (canonical && canonicalTitles.length < 3) {
        canonicalTitles.push(String(canonical).trim());
      }
      const relMappings = item?.relationships?.mappings?.data;
      if (Array.isArray(relMappings)) {
        for (const rel of relMappings) {
          const malId = mappingToMalId.get(String(rel?.id));
          if (malId && !seenIds.has(malId)) {
            seenIds.add(malId);
            malIds.push(malId);
          }
        }
      }
    }

    const allowAdult = adult === "only" || adult === "include" || adult === "true";

    // 2. Batch-hydrate exact MAL IDs via AniList so every card has full metadata + EN/JP titles
    if (malIds.length > 0) {
      try {
        const hydrated = await anilistBrowserFallback.byIds(malIds);
        const filtered = hydrated.data.filter((a) => {
          const isR18 = (a.rating || "").startsWith("R+") || (a.rating || "").startsWith("Rx");
          if (adult === "only") return isR18;
          if (!allowAdult && isR18) return false;
          return true;
        });
        if (filtered.length > 0) {
          return {
            data: filtered,
            pagination: {
              last_visible_page: 1,
              has_next_page: false,
              current_page: 1,
              items: { count: filtered.length, total: filtered.length, per_page: 25 },
            },
          };
        }
      } catch {
        // Fall through to canonical title search on AniList
      }
    }

    // 3. Fallback: search AniList using Kitsu's completed canonical title (e.g. "attac" -> "Attack on Titan")
    if (canonicalTitles.length > 0 && canonicalTitles[0].toLowerCase() !== q.toLowerCase()) {
      try {
        const resolved = await fetchMediaListFallback(
          ["SEARCH_MATCH", "POPULARITY_DESC"],
          1,
          25,
          {
            search: canonicalTitles[0],
            isAdult: adult === "only" ? true : allowAdult ? undefined : false,
          }
        );
        if (resolved.data.length > 0) return resolved;
      } catch {
        // Ignore
      }
    }

    return null;
  } catch {
    return null;
  }
}

async function searchJikanFallback(
  q: string,
  page = 1,
  adult = ""
): Promise<ApiResponse<Anime[]> | null> {
  try {
    const params = new URLSearchParams({ q, page: String(page), limit: "15" });
    if (adult !== "only" && adult !== "include" && adult !== "true") {
      params.set("sfw", "true");
    }
    const res = await fetch(`https://api.jikan.moe/v4/anime?${params.toString()}`, {
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const list = Array.isArray(json?.data) ? (json.data as Anime[]) : [];
    if (list.length === 0) return null;
    return {
      data: list,
      pagination: json.pagination || {
        last_visible_page: page,
        has_next_page: false,
        current_page: page,
        items: { count: list.length, total: list.length, per_page: 15 },
      },
    };
  } catch {
    return null;
  }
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

  search: async (
    query: string,
    page = 1,
    genres = "",
    orderBy = "",
    status = "",
    type = "",
    adult = ""
  ) => {
    const normalizedQuery = normalizeSearchQuery(query);
    const extraVars: Record<string, unknown> = {};
    if (adult === "only") extraVars.isAdult = true;
    else if (adult === "include" || adult === "true") extraVars.isAdult = undefined;
    else extraVars.isAdult = false;
    if (normalizedQuery) extraVars.search = normalizedQuery;
    const normStatus = status.toLowerCase();
    if (normStatus === "airing") extraVars.status = "RELEASING";
    else if (normStatus === "upcoming") extraVars.status = "NOT_YET_RELEASED";
    else if (normStatus === "complete" || normStatus === "completed") extraVars.status = "FINISHED";

    const normType = type.toLowerCase();
    if (normType === "tv") extraVars.format = "TV";
    else if (normType === "movie") extraVars.format = "MOVIE";
    else if (normType === "ova") extraVars.format = "OVA";
    else if (normType === "special") extraVars.format = "SPECIAL";

    if (normType === "movie" && !extraVars.status && !normalizedQuery) {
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
      if (!normalizedQuery && !genres) extraVars.popularity_greater = 2000;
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
        : normalizedQuery.length === 1
        ? ["POPULARITY_DESC", "SEARCH_MATCH"]
        : normalizedQuery
        ? ["SEARCH_MATCH", "POPULARITY_DESC"]
        : ["POPULARITY_DESC", "SCORE_DESC"];

    const primary = await fetchMediaListFallback(sort, page, 25, extraVars);
    if (primary.data.length >= 3 || !normalizedQuery || page > 1) {
      return primary;
    }

    // Prefix / Fuzzy fallback 1: Kitsu Algolia prefix search (handles "a", "at", "attac", "solo l", "frier", typos)
    if (!genres && !status && !type) {
      const kitsuPrefix = await searchKitsuPrefixFallback(normalizedQuery, adult);
      if (kitsuPrefix && kitsuPrefix.data.length > 0) {
        if (primary.data.length === 0) return kitsuPrefix;
        const seen = new Set(primary.data.map((a) => a.mal_id));
        const merged = [
          ...primary.data,
          ...kitsuPrefix.data.filter((a) => !seen.has(a.mal_id)),
        ];
        return {
          ...primary,
          data: merged,
          pagination: {
            ...primary.pagination,
            last_visible_page: 1,
            has_next_page: false,
            current_page: 1,
            items: { count: merged.length, total: merged.length, per_page: 25 },
          },
        };
      }
    }

    if (primary.data.length > 0) {
      return primary;
    }

    // Fuzzy fallback 2: Jikan MAL partial-substring search (only when no AniList-only filters block it)
    const relaxedQueries = buildRelaxedSearchQueries(normalizedQuery);
    if (!genres && !status && !type) {
      const jikanPrimary = await searchJikanFallback(normalizedQuery, 1, adult);
      if (jikanPrimary && jikanPrimary.data.length > 0) return jikanPrimary;
    }

    // Fuzzy fallback 3: relaxed keywords / typo prefix on AniList
    for (const candidate of relaxedQueries) {
      try {
        const res = await fetchMediaListFallback(
          ["SEARCH_MATCH", "POPULARITY_DESC"],
          1,
          25,
          { ...extraVars, search: candidate }
        );
        if (res.data.length > 0) return res;
      } catch {
        // continue to next fallback
      }
    }

    return primary;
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

  byIds: async (ids: number[]): Promise<ApiResponse<Anime[]>> => {
    const cleanIds = ids.filter((id) => Number.isFinite(id) && id > 0);
    if (cleanIds.length === 0) return { data: [] };
    const data = await queryAniListBrowser(
      `query ($ids: [Int], $perPage: Int) {
        Page(page: 1, perPage: $perPage) {
          media(idMal_in: $ids, type: ANIME) {
            ${MEDIA_FIELDS}
          }
        }
      }`,
      { ids: cleanIds, perPage: Math.min(50, cleanIds.length) }
    );
    const rawList: Anime[] = (data?.Page?.media || [])
      .filter((m: any) => m && (m.idMal || m.id))
      .map(mapAniListToAnime);
    const byIdMap = new Map<number, Anime>(rawList.map((a) => [a.mal_id, a]));
    const ordered = cleanIds
      .map((id) => byIdMap.get(id))
      .filter((a): a is Anime => Boolean(a));
    return { data: ordered };
  },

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
                format
                status
                episodes
                averageScore
                seasonYear
                genres
                isAdult
                title { romaji english native }
                synonyms
                bannerImage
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
      .filter((n: any) => n?.mediaRecommendation?.idMal && !n?.mediaRecommendation?.isAdult)
      .map((n: any) => {
        const rec = n.mediaRecommendation;
        const recRomaji = rec.title?.romaji || rec.title?.english || "Anime";
        const recEnglish =
          (rec.title?.english || "").trim() ||
          extractEnglishTitleFromSynonyms(rec.synonyms, recRomaji) ||
          null;
        const largeImg =
          rec.coverImage?.extraLarge || rec.coverImage?.large || rec.coverImage?.medium || "";
        const medImg = rec.coverImage?.large || rec.coverImage?.medium || largeImg;
        const smallImg = rec.coverImage?.medium || medImg;
        return {
          entry: {
            mal_id: rec.idMal,
            title: recRomaji,
            title_english: recEnglish,
            title_japanese: rec.title?.native || null,
            title_synonyms: Array.isArray(rec.synonyms) ? rec.synonyms : [],
            type: rec.format || "TV",
            status: mapStatus(rec.status),
            episodes: rec.episodes || null,
            score: rec.averageScore ? Number((rec.averageScore / 10).toFixed(2)) : null,
            year: rec.seasonYear || null,
            genres: (rec.genres || []).map((g: string, idx: number) => ({
              mal_id: idx + 1,
              type: "anime",
              name: g,
            })),
            banner_image: rec.bannerImage || null,
            images: {
              jpg: { image_url: medImg, small_image_url: smallImg, large_image_url: largeImg },
              webp: { image_url: medImg, small_image_url: smallImg, large_image_url: largeImg },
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

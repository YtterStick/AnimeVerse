import { BACKEND_URL } from "./api";
import { isAniListRateLimited } from "./anilistBrowserFallback";

export type MangaCategory = "all" | "manga" | "manhwa" | "manhua" | "novel" | "one-shot" | "adult";
export type MangaSort = "trending" | "popular" | "score" | "updated";
export type MangaStatusFilter = "" | "releasing" | "finished" | "hiatus";

export interface MangaItem {
  id: number;
  idMal: number | null;
  title: string;
  titleEnglish: string | null;
  titleNative: string | null;
  synonyms?: string[];
  format: string;
  countryOfOrigin: string | null;
  status: string;
  chapters: number | null;
  volumes: number | null;
  score: number | null;
  popularity: number | null;
  coverLarge: string;
  coverMedium: string;
  bannerImage: string | null;
  synopsis: string | null;
  genres: string[];
  year: number | null;
  isAdult: boolean;
  authors?: string[];
  animeAdaptationId?: number | null;
}

export type MangaSourceId =
  | "weebcentral"
  | "mangapill"
  | "mangakatana"
  | "mangadex"
  | "mangadex-all";

export interface MangaChapter {
  id: string;
  chapter: string | null;
  volume: string | null;
  title: string | null;
  pages: number;
  publishAt: string | null;
  scanlationGroup: string | null;
  sourceId?: MangaSourceId;
  language?: string | null;
}

export interface MangaSourceBundle {
  id: MangaSourceId;
  name: string;
  chapters: MangaChapter[];
  contentType?: "novel" | "comic";
  matchedTitle?: string;
}

export function inferMangaSourceFromChapterId(chapterId: string): {
  id: MangaSourceId;
  name: string;
  referer: string;
} {
  if (chapterId.startsWith("wc:")) {
    return { id: "weebcentral", name: "WeebCentral", referer: "https://weebcentral.com/" };
  }
  if (chapterId.startsWith("mp:")) {
    return { id: "mangapill", name: "MangaPill", referer: "https://mangapill.com/" };
  }
  if (chapterId.startsWith("mk:")) {
    return { id: "mangakatana", name: "MangaKatana", referer: "https://mangakatana.com/" };
  }
  return { id: "mangadex", name: "MangaDex", referer: "https://mangadex.org/" };
}

export interface MangaPaginatedResult {
  data: MangaItem[];
  hasNextPage: boolean;
  currentPage: number;
  lastPage: number;
}

const ANILIST_URL = "https://graphql.anilist.co";
const API_BASE = BACKEND_URL ? `${BACKEND_URL}/api` : "/api";

const MANGA_FIELDS = `
  id
  idMal
  format
  countryOfOrigin
  status
  chapters
  volumes
  averageScore
  popularity
  isAdult
  startDate { year }
  title { romaji english native }
  synonyms
  coverImage { extraLarge large medium }
  bannerImage
  description(asHtml: false)
  genres
`;

const mangaCache = new Map<string, { expiresAt: number; data: any }>();
const mangaInFlight = new Map<string, Promise<any>>();
const MANGA_CACHE_TTL_MS = 15 * 60 * 1000;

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
      return "Releasing";
    case "FINISHED":
      return "Completed";
    case "NOT_YET_RELEASED":
      return "Upcoming";
    case "HIATUS":
      return "On Hiatus";
    case "CANCELLED":
      return "Cancelled";
    default:
      return status || "Unknown";
  }
}

export function getMangaDisplayLabel(item: Pick<MangaItem, "format" | "countryOfOrigin">): string {
  if (item.format === "NOVEL") return "Light Novel";
  if (item.format === "ONE_SHOT") return "One-Shot";
  if (item.countryOfOrigin === "KR") return "Manhwa";
  if (item.countryOfOrigin === "CN" || item.countryOfOrigin === "TW") return "Manhua";
  return "Manga";
}

function mapAniListManga(m: any): MangaItem {
  const staffNodes: any[] = m.staff?.edges || [];
  const authors = staffNodes
    .filter((e) => /story|art|original creator/i.test(String(e?.role || "")))
    .map((e) => e?.node?.name?.full)
    .filter(Boolean);

  const adaptationEdge = (m.relations?.edges || []).find(
    (e: any) =>
      e?.relationType === "ADAPTATION" &&
      e?.node?.type === "ANIME" &&
      e?.node?.idMal
  );

  const latinSynonyms: string[] = Array.isArray(m.synonyms)
    ? m.synonyms
        .map((s: unknown) => String(s || "").trim())
        .filter((s: string) => s.length >= 2 && s.length <= 80 && /[a-zA-Z]{2,}/.test(s))
        .slice(0, 6)
    : [];

  return {
    id: m.id,
    idMal: m.idMal || null,
    title: m.title?.english || m.title?.romaji || "Unknown Title",
    titleEnglish: m.title?.english || null,
    titleNative: m.title?.native || null,
    synonyms: latinSynonyms.length > 0 ? latinSynonyms : undefined,
    format: m.format || "MANGA",
    countryOfOrigin: m.countryOfOrigin || null,
    status: mapStatus(m.status),
    chapters: m.chapters || null,
    volumes: m.volumes || null,
    score: m.averageScore ? Number((m.averageScore / 10).toFixed(1)) : null,
    popularity: m.popularity || null,
    coverLarge: m.coverImage?.extraLarge || m.coverImage?.large || "",
    coverMedium: m.coverImage?.large || m.coverImage?.medium || "",
    bannerImage: m.bannerImage || null,
    synopsis: stripHtml(m.description),
    genres: Array.isArray(m.genres) ? m.genres : [],
    year: m.startDate?.year || null,
    isAdult: Boolean(m.isAdult),
    authors: authors.length > 0 ? Array.from(new Set(authors)).slice(0, 3) : undefined,
    animeAdaptationId: adaptationEdge?.node?.idMal || null,
  };
}

async function queryAniListManga(query: string, variables: Record<string, unknown>): Promise<any> {
  const key = `${query.replace(/\s+/g, " ").trim()}::${JSON.stringify(variables)}`;
  const now = Date.now();
  const mem = mangaCache.get(key);
  if (mem && mem.expiresAt > now) return mem.data;

  try {
    const raw = sessionStorage.getItem(`aniverse:mg:${key.slice(0, 100)}:${key.length}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.k === key && parsed.expiresAt > now) {
        mangaCache.set(key, { expiresAt: parsed.expiresAt, data: parsed.data });
        return parsed.data;
      }
    }
  } catch {
    // Ignore storage errors
  }

  if (isAniListRateLimited()) {
    throw new Error("Catalog is temporarily busy. Please try again in a moment.");
  }

  const existing = mangaInFlight.get(key);
  if (existing) return existing;

  const task = (async () => {
    try {
      const res = await fetch(ANILIST_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(7500),
      });
      if (!res.ok) {
        throw new Error(`AniList HTTP ${res.status}`);
      }
      const json = await res.json();
      if (json?.data) {
        const expiresAt = Date.now() + MANGA_CACHE_TTL_MS;
        mangaCache.set(key, { expiresAt, data: json.data });
        try {
          sessionStorage.setItem(
            `aniverse:mg:${key.slice(0, 100)}:${key.length}`,
            JSON.stringify({ k: key, expiresAt, data: json.data })
          );
        } catch {
          // Ignore quota errors
        }
      }
      return json?.data;
    } finally {
      mangaInFlight.delete(key);
    }
  })();

  mangaInFlight.set(key, task);
  return task;
}

export const mangaApi = {
  browse: async ({
    query = "",
    category = "all",
    sort = "trending",
    genres = [],
    status = "",
    adult = false,
    page = 1,
    perPage = 24,
  }: {
    query?: string;
    category?: MangaCategory;
    sort?: MangaSort;
    genres?: string[];
    status?: MangaStatusFilter;
    adult?: boolean;
    page?: number;
    perPage?: number;
  }): Promise<MangaPaginatedResult> => {
    const variables: Record<string, unknown> = {
      page,
      perPage,
      isAdult: category === "adult" ? true : adult ? undefined : false,
    };

    if (query.trim()) variables.search = query.trim();
    if (genres.length > 0) variables.genre_in = genres;

    if (status === "releasing") variables.status = "RELEASING";
    else if (status === "finished") variables.status = "FINISHED";
    else if (status === "hiatus") variables.status = "HIATUS";

    if (category === "manga") {
      variables.format = "MANGA";
      variables.countryOfOrigin = "JP";
    } else if (category === "manhwa") {
      variables.format = "MANGA";
      variables.countryOfOrigin = "KR";
    } else if (category === "manhua") {
      variables.format = "MANGA";
      variables.countryOfOrigin = "CN";
    } else if (category === "novel") {
      variables.format = "NOVEL";
    } else if (category === "one-shot") {
      variables.format = "ONE_SHOT";
    }

    variables.sort =
      sort === "score"
        ? ["SCORE_DESC", "POPULARITY_DESC"]
        : sort === "popular"
          ? ["POPULARITY_DESC"]
          : sort === "updated"
            ? ["UPDATED_AT_DESC", "POPULARITY_DESC"]
            : ["TRENDING_DESC", "POPULARITY_DESC"];

    const gql = `
      query (
        $page: Int,
        $perPage: Int,
        $sort: [MediaSort],
        $isAdult: Boolean,
        $status: MediaStatus,
        $format: MediaFormat,
        $countryOfOrigin: CountryCode,
        $search: String,
        $genre_in: [String]
      ) {
        Page(page: $page, perPage: $perPage) {
          pageInfo { currentPage lastPage hasNextPage }
          media(
            type: MANGA,
            isAdult: $isAdult,
            status: $status,
            sort: $sort,
            format: $format,
            countryOfOrigin: $countryOfOrigin,
            search: $search,
            genre_in: $genre_in
          ) {
            ${MANGA_FIELDS}
          }
        }
      }
    `;

    const data = await queryAniListManga(gql, variables);
    const pageInfo = data?.Page?.pageInfo || {};
    const list: MangaItem[] = (data?.Page?.media || []).map(mapAniListManga);

    return {
      data: list,
      hasNextPage: Boolean(pageInfo.hasNextPage) && list.length > 0,
      currentPage: pageInfo.currentPage || page,
      lastPage: pageInfo.lastPage || page,
    };
  },

  getById: async (id: number): Promise<MangaItem> => {
    const gql = `
      query ($id: Int) {
        Media(id: $id, type: MANGA) {
          ${MANGA_FIELDS}
          staff(perPage: 6) {
            edges {
              role
              node { name { full } }
            }
          }
          relations {
            edges {
              relationType(version: 2)
              node {
                idMal
                type
              }
            }
          }
        }
      }
    `;
    const data = await queryAniListManga(gql, { id });
    if (!data?.Media) throw new Error("Manga not found");
    return mapAniListManga(data.Media);
  },

  getChapters: async (manga: {
    id: number;
    idMal?: number | null;
    title: string;
    titleEnglish?: string | null;
    synonyms?: string[];
    format?: string;
  }): Promise<{
    mangadexId: string | null;
    chapters: MangaChapter[];
    sources?: MangaSourceBundle[];
  }> => {
    const params = new URLSearchParams({
      title: manga.titleEnglish || manga.title,
      romaji: manga.title,
      anilistId: String(manga.id),
    });
    if (manga.idMal) params.set("malId", String(manga.idMal));
    if (manga.format) params.set("format", manga.format);
    if (manga.synonyms && manga.synonyms.length > 0) {
      params.set("alt", manga.synonyms.slice(0, 4).join("|"));
    }

    const res = await fetch(`${API_BASE}/manga/chapters?${params.toString()}`, {
      signal: AbortSignal.timeout(18_000),
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch chapters (${res.status})`);
    }
    return res.json();
  },

  getChapterPages: async (
    chapterId: string
  ): Promise<{
    pages: string[];
    dataSaverPages: string[];
    referer?: string;
    sourceId?: MangaSourceId;
  }> => {
    const res = await fetch(`${API_BASE}/manga/chapter/${encodeURIComponent(chapterId)}/pages`, {
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      throw new Error(`Failed to load chapter pages (${res.status})`);
    }
    return res.json();
  },
};

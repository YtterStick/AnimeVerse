import axios from "axios";
import NodeCache from "node-cache";

// Cache for API responses (60 minutes TTL, check period every 2 minutes)
const cache = new NodeCache({ stdTTL: 3600, checkperiod: 120 });

const JIKAN_BASE_URL = "https://api.jikan.moe/v4";
const ANILIST_GRAPHQL_URL = "https://graphql.anilist.co";

// Track if Jikan is currently unreachable so we don't wait 4s on every request during an outage
let jikanDownUntil = 0;

// Jikan rate limiting queue (Jikan rate limits to 3 requests per second)
class RequestQueue {
  private queue: (() => Promise<void>)[] = [];
  private processing = false;
  private lastRequestTime = 0;
  private minInterval: number;

  constructor(minInterval = 350) {
    this.minInterval = minInterval;
  }

  enqueue<T>(requestFn: () => Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      this.queue.push(async () => {
        try {
          const result = await requestFn();
          resolve(result);
        } catch (error) {
          reject(error);
        }
      });
      this.processQueue();
    });
  }

  private async processQueue() {
    if (this.processing || this.queue.length === 0) return;
    this.processing = true;

    while (this.queue.length > 0) {
      const now = Date.now();
      const timeSinceLast = now - this.lastRequestTime;
      const delay = Math.max(0, this.minInterval - timeSinceLast);

      if (delay > 0) {
        await new Promise((r) => setTimeout(r, delay));
      }

      const task = this.queue.shift();
      if (task) {
        this.lastRequestTime = Date.now();
        await task();
      }
    }

    this.processing = false;
  }
}

const jikanQueue = new RequestQueue(350);
// Pace outbound AniList GraphQL bursts so concurrent page requests never trigger 429 -> 503
const aniListQueue = new RequestQueue(120);

const ANILIST_MEDIA_FIELDS = `
  id
  idMal
  title {
    romaji
    english
    native
  }
  synonyms
  description(asHtml: false)
  format
  episodes
  nextAiringEpisode {
    episode
    airingAt
  }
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
  tags {
    name
    rank
    isMediaSpoiler
  }
  startDate {
    year
    month
    day
  }
  endDate {
    year
    month
    day
  }
  coverImage {
    extraLarge
    large
    medium
  }
  bannerImage
  trailer {
    id
    site
  }
  studios(isMain: true) {
    nodes {
      id
      name
    }
  }
`;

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

function mapAniListStatus(status: string | null | undefined): string {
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

function formatAniListDate(dateObj: { year?: number; month?: number; day?: number } | null | undefined): string | null {
  if (!dateObj?.year) return null;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const m = dateObj.month ? months[dateObj.month - 1] : "";
  const d = dateObj.day ? ` ${dateObj.day},` : "";
  return `${m}${d} ${dateObj.year}`.trim();
}

const ENGLISH_INDICATOR_WORDS = new Set([
  "the", "of", "in", "to", "and", "for", "with", "on", "at", "from", "by", "as",
  "my", "your", "our", "their", "her", "his", "you", "we", "they", "is", "are",
  "was", "be", "not", "this", "that", "who", "what", "how", "why", "when", "where",
  "all", "only", "just", "even", "into", "out", "up", "down", "over", "under",
  "after", "before", "about", "world", "life", "love", "girl", "boy", "high",
  "school", "story", "chronicles", "legend", "reincarnated", "another", "level",
  "leveling", "solo", "skill", "magic", "demon", "king", "hero", "princess",
  "prince", "villainess", "dragon", "sword", "adventure", "season", "part",
  "movie", "new", "dark", "light", "black", "white", "red", "blue", "gold",
  "silver", "star", "sky", "time", "day", "night", "war", "battle", "god",
  "angel", "devil", "witch", "knight", "guild", "dungeon", "monster", "slime",
  "strongest", "secret", "class", "academy", "detective", "ghost", "spirit",
  "vampire", "hunter", "slayer", "alchemist", "bride", "sister", "brother",
  "family", "friend", "friends", "club", "way", "saga", "tale", "diary",
  "diaries", "flower", "fragrant", "blooms", "dignity", "box", "wind", "breaker",
  "apothecary", "beyond", "journey", "end", "delicious", "shield", "rising",
  "eminence", "shadow", "jobless", "reincarnation", "rascal", "dream", "bunny",
  "quintessential", "rent", "girlfriend", "boyfriend", "spy", "chainsaw", "man",
  "paradise", "heavenly", "delusion", "undead", "unluck", "muscles", "lock",
  "voice", "name", "weathering", "castle", "totoro", "fire", "force", "soul",
  "eater", "clover", "fairy", "tail", "seven", "deadly", "sins", "online",
  "starting", "wrong", "pick", "rock", "recoil", "ranking", "kings", "eternity",
  "promised", "neverland", "made", "abyss", "land", "golden", "grand", "prison",
  "food", "ordinary", "daily", "lives", "plastic", "memories", "beats", "summer",
  "rendering", "garden", "sinners", "house", "maid", "butler", "mage", "saint",
  "duke", "empire", "kingdom", "heaven", "hell", "death", "kill", "blood",
  "curse", "blade", "heart", "hope", "future", "past", "memory", "shadows",
  "nightmare", "wolf", "cat", "dog", "fox", "bear", "tiger", "crown", "throne",
  "ring", "gate", "tower", "island", "city", "town", "village", "room", "cafe",
  "shop", "game", "games", "player", "quest", "revenge", "awakening", "return",
  "rebirth", "origin", "final", "first", "last", "true", "false", "great",
  "little", "small", "big", "young", "old", "sweet", "bitter", "cold", "hot",
  "rain", "snow", "moon", "sun", "sea", "ocean", "forest", "winter", "spring",
  "autumn", "fall", "book", "song", "music", "dance", "doctor", "teacher",
  "student", "students", "master", "servant", "daughter", "son", "mother",
  "father", "wife", "husband", "lover", "lovers", "wants", "need", "needs",
  "can", "cannot", "cant", "will", "would", "should", "could", "must", "never",
  "always", "sometimes", "hides",
]);

const NON_ENGLISH_WORDS_RE =
  /\b(der|das|und|ein|eine|mein|dein|mit|von|les|des|une|est|pour|dans|sur|avec|los|las|del|con|por|para|una|uno|sobre|entre)\b/i;

const ROMAJI_PARTICLE_CHAIN_RE = /(?:^|\s)[A-Za-z][a-z']*\s+(?:no|wa|ga|wo|ni|kara|made)\s+[A-Z]/;

const ROMAJI_LOWERCASE_MARKER_RE =
  /\b(wa|ga|wo|kara|made|tachi|monogatari|densetsu|bouken|mahou|maou|yuusha|tensei|zoku|gekijouban|shoujo|shounen|boku|watashi|ore|kimi|kanojo|sekai|jinsei|gakuen|koukou|saikyou|saijaku|meikyuu|akuyaku|reijou|shinigami|shokugeki|kimetsu|shingeki)\b|\b[a-z]+-(?:hen|ki|shou)\b/;

function looksLikeJapaneseRomaji(title?: string | null): boolean {
  if (!title) return false;
  return ROMAJI_PARTICLE_CHAIN_RE.test(title) || ROMAJI_LOWERCASE_MARKER_RE.test(title);
}

function extractEnglishTitleFromSynonyms(
  synonyms?: (string | null | undefined)[] | null,
  romajiTitle?: string | null
): string | null {
  if (!Array.isArray(synonyms) || synonyms.length === 0) return null;
  const romajiLower = (romajiTitle || "").trim().toLowerCase();

  for (const raw of synonyms) {
    const candidate = (raw || "").trim();
    if (candidate.length < 4) continue;
    if (romajiLower && candidate.toLowerCase() === romajiLower) continue;
    if (/^[A-Z0-9!?.:\-\s]{1,6}$/.test(candidate)) continue;
    if (/[^\u0020-\u024F\u2010-\u2027]/.test(candidate)) continue;
    if (/[àâäçêëîïôöùûüÿñáíóú¿¡ãõäöüß]/i.test(candidate)) continue;
    if (NON_ENGLISH_WORDS_RE.test(candidate)) continue;
    if (looksLikeJapaneseRomaji(candidate)) continue;

    const words = candidate.toLowerCase().match(/[a-z']+/g) || [];
    if (words.some((w) => ENGLISH_INDICATOR_WORDS.has(w))) {
      return candidate;
    }
  }
  return null;
}

function stripSeasonSuffix(title: string): string {
  return title
    .replace(/\s*(?::|-|—)?\s*(?:Season|Dai)\s*\d+.*$/i, "")
    .replace(/\s+\d+(?:st|nd|rd|th)\s*Season.*$/i, "")
    .replace(/\s*(?::|-|—)?\s*(?:Part|Cour)\s*\d+.*$/i, "")
    .replace(/\s*(?::|-|—)?\s*(?:The\s+)?Final\s*Season.*$/i, "")
    .replace(/\s*(?::|-|—)?\s*(?:Ichi|Ni|San|Yon|Go)\s+no\s+Shou.*$/i, "")
    .replace(/\s+(?:II|III|IV|V|VI)\b.*$/, "")
    .trim();
}

function translateJapaneseSeasonSuffix(suffix: string): string {
  return suffix
    .replace(/\bIchi\s+no\s+Shou\b/gi, "Season 1")
    .replace(/\bNi\s+no\s+Shou\b/gi, "Season 2")
    .replace(/\bSan\s+no\s+Shou\b/gi, "Season 3")
    .replace(/\bYon\s+no\s+Shou\b/gi, "Season 4")
    .replace(/\bGo\s+no\s+Shou\b/gi, "Season 5")
    .replace(/\bDai\s*(\d+)-?ki\b/gi, "Season $1")
    .replace(/\bKanketsu-?hen\b/gi, "Final Chapter")
    .replace(/\bGekijouban\b/gi, "The Movie")
    .replace(/\bZoku-?hen\b/gi, "Sequel")
    .replace(/\s+/g, " ")
    .trim();
}

function deriveEnglishFromRelations(
  romajiTitle: string | null | undefined,
  edges?: any[] | null
): string | null {
  if (!romajiTitle || !Array.isArray(edges) || edges.length === 0) return null;
  const trimmedRomaji = romajiTitle.trim();
  const romajiLower = trimmedRomaji.toLowerCase();

  const priorityOrder: Record<string, number> = {
    PARENT: 0,
    MAIN_STORY: 1,
    PREQUEL: 2,
    ALTERNATIVE: 3,
    SEQUEL: 4,
    SIDE_STORY: 5,
  };
  const sortedEdges = [...edges].sort(
    (a, b) =>
      (priorityOrder[String(a?.relationType || "").toUpperCase()] ?? 9) -
      (priorityOrder[String(b?.relationType || "").toUpperCase()] ?? 9)
  );

  for (const edge of sortedEdges) {
    const node = edge?.node;
    if (!node) continue;
    const nodeRomaji = (node.title?.romaji || "").trim();
    const nodeEnglish =
      (node.title?.english || "").trim() ||
      extractEnglishTitleFromSynonyms(node.synonyms, nodeRomaji) ||
      "";
    if (!nodeRomaji || !nodeEnglish) continue;

    const baseRomaji = stripSeasonSuffix(nodeRomaji);
    const baseEnglish = stripSeasonSuffix(nodeEnglish) || nodeEnglish;
    if (baseRomaji.length < 4) continue;

    const baseRomajiLower = baseRomaji.toLowerCase();
    if (romajiLower.startsWith(baseRomajiLower)) {
      const nextChar = trimmedRomaji.charAt(baseRomaji.length);
      if (!nextChar || /[\s:\-/!]/.test(nextChar)) {
        const rawRemainder = trimmedRomaji.slice(baseRomaji.length).trim();
        const cleanedRemainder = rawRemainder.replace(/^[:\-/]+\s*/, "").trim();
        if (!cleanedRemainder) return baseEnglish;
        return `${baseEnglish}: ${translateJapaneseSeasonSuffix(cleanedRemainder)}`;
      }
    }
  }

  return null;
}

function mapAniListMediaToJikan(media: any): any {
  const largeImg = media.coverImage?.extraLarge || media.coverImage?.large || "";
  const medImg = media.coverImage?.large || media.coverImage?.medium || largeImg;
  const smallImg = media.coverImage?.medium || medImg;

  const fromStr = formatAniListDate(media.startDate);
  const toStr = formatAniListDate(media.endDate);
  const airedString = fromStr ? (toStr ? `${fromStr} to ${toStr}` : `${fromStr} to ?`) : "N/A";

  const relations: any[] = [];
  if (media.relations?.edges?.length) {
    const grouped: Record<string, any[]> = {};
    for (const edge of media.relations.edges) {
      if (!edge?.node?.idMal) continue;
      const relType = (edge.relationType || "RELATED").replace(/_/g, " ");
      if (!grouped[relType]) grouped[relType] = [];
      const relEnglish =
        (edge.node.title?.english || "").trim() ||
        extractEnglishTitleFromSynonyms(edge.node.synonyms, edge.node.title?.romaji) ||
        null;
      grouped[relType].push({
        mal_id: edge.node.idMal,
        type: (edge.node.type || "anime").toLowerCase(),
        name: relEnglish || edge.node.title?.romaji || "Related Anime",
        title_english: relEnglish,
        title_japanese: edge.node.title?.native || null,
        url: "",
        image: edge.node.coverImage?.large || edge.node.coverImage?.medium || null,
        format: edge.node.format || null,
        episodes: edge.node.episodes || null,
        year: edge.node.seasonYear || edge.node.startDate?.year || null,
        status: mapAniListStatus(edge.node.status),
      });
    }
    for (const [relation, entry] of Object.entries(grouped)) {
      relations.push({ relation, entry });
    }
  }

  const romajiTitle = media.title?.romaji || media.title?.english || "Unknown Title";
  const resolvedEnglish =
    (media.title?.english || "").trim() ||
    extractEnglishTitleFromSynonyms(media.synonyms, romajiTitle) ||
    deriveEnglishFromRelations(romajiTitle, media.relations?.edges) ||
    null;

  return {
    mal_id: media.idMal || media.id,
    anilist_id: media.id,
    title: romajiTitle,
    title_english: resolvedEnglish,
    title_japanese: media.title?.native || null,
    title_synonyms: Array.isArray(media.synonyms) ? media.synonyms : [],
    synopsis: stripHtml(media.description),
    type: media.format || "TV",
    episodes: media.episodes || (media.nextAiringEpisode?.episode && media.nextAiringEpisode.episode > 1 ? media.nextAiringEpisode.episode - 1 : null),
    status: mapAniListStatus(media.status),
    score: media.averageScore ? Number((media.averageScore / 10).toFixed(2)) : null,
    scored_by: media.popularity || null,
    rank: null,
    popularity: media.popularity || null,
    members: media.popularity || null,
    rating: media.isAdult ? "R+ - Mild Nudity" : "PG-13 - Teens 13 or older",
    season: media.season ? media.season.toLowerCase() : null,
    year: media.seasonYear || media.startDate?.year || null,
    studios: (media.studios?.nodes || []).map((s: any) => ({
      mal_id: s.id,
      name: s.name,
      type: "anime",
    })),
    genres: (() => {
      const rawGenres = (media.genres || []).map((g: string, idx: number) => ({
        mal_id: idx + 1,
        name: g,
        type: "anime",
      }));
      const notableThemes = new Set([
        "isekai",
        "reincarnation",
        "time travel",
        "cyberpunk",
        "post-apocalyptic",
        "supernatural",
        "military",
        "magic",
        "school",
        "martial arts",
        "survival",
      ]);
      const tagGenres = (media.tags || [])
        .filter(
          (t: any) =>
            !t.isMediaSpoiler &&
            (t.rank >= 60 || notableThemes.has((t.name || "").toLowerCase()))
        )
        .map((t: any, idx: number) => ({
          mal_id: 1000 + idx,
          name: t.name,
          type: "anime",
        }));
      const merged: any[] = [];
      const seen = new Set<string>();
      for (const g of [...rawGenres, ...tagGenres]) {
        const key = (g.name || "").toLowerCase();
        if (key && !seen.has(key)) {
          seen.add(key);
          merged.push(g);
        }
      }
      return merged;
    })(),
    images: {
      jpg: {
        image_url: medImg,
        small_image_url: smallImg,
        large_image_url: largeImg,
      },
      webp: {
        image_url: medImg,
        small_image_url: smallImg,
        large_image_url: largeImg,
      },
    },
    banner_image: media.bannerImage || null,
    trailer:
      media.trailer?.site === "youtube" && media.trailer?.id
        ? {
            youtube_id: media.trailer.id,
            url: `https://www.youtube.com/watch?v=${media.trailer.id}`,
          }
        : null,
    duration: media.duration ? `${media.duration} min per ep` : null,
    source: media.source ? media.source.replace(/_/g, " ") : null,
    aired: {
      from: fromStr,
      to: toStr,
      string: airedString,
    },
    relations,
  };
}

function normalizeJikanAnime(item: any): any {
  if (!item || typeof item !== "object") return item;
  if (!item.title_english) {
    const englishFromTitles = Array.isArray(item.titles)
      ? item.titles.find(
          (t: any) => String(t?.type || "").toLowerCase() === "english" && t?.title?.trim()
        )?.title?.trim()
      : null;
    item.title_english =
      englishFromTitles ||
      extractEnglishTitleFromSynonyms(item.title_synonyms, item.title) ||
      null;
  }
  if (Array.isArray(item.themes) || Array.isArray(item.demographics)) {
    const existing = new Set((item.genres || []).map((g: any) => (g.name || "").toLowerCase()));
    const extras = [...(item.themes || []), ...(item.demographics || [])];
    const combined = [...(item.genres || [])];
    for (const extra of extras) {
      const nameKey = (extra.name || "").toLowerCase();
      if (nameKey && !existing.has(nameKey)) {
        existing.add(nameKey);
        combined.push(extra);
      }
    }
    item.genres = combined;
  }
  return item;
}

function normalizeJikanPayload<T>(raw: T): T {
  if (!raw || typeof raw !== "object") return raw;
  const anyRaw = raw as any;
  if (Array.isArray(anyRaw.data)) {
    anyRaw.data = anyRaw.data.map(normalizeJikanAnime);
  } else if (anyRaw.data && typeof anyRaw.data === "object") {
    anyRaw.data = normalizeJikanAnime(anyRaw.data);
  }
  return anyRaw as T;
}

// Long-lived "last known good" cache (24h). Served when every upstream fails so users
// never see raw network errors during short AniList/Jikan hiccups.
const staleCache = new NodeCache({ stdTTL: 86_400, checkperiod: 600, maxKeys: 5000 });

// De-duplicate identical concurrent requests (rapid clicks / reloads hit upstream only once)
const inFlight = new Map<string, Promise<any>>();

// When AniList returns 429, pause all AniList calls until this timestamp
let aniListCooldownUntil = 0;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class UpstreamUnavailableError extends Error {
  status = 503;
  constructor() {
    super("Anime data source is temporarily busy. Please try again in a few seconds.");
  }
}

async function queryAniList(query: string, variables: Record<string, any>): Promise<any> {
  const MAX_ATTEMPTS = 3;
  let lastErr: any;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const wait = aniListCooldownUntil - Date.now();
    if (wait > 0) await sleep(Math.min(wait, 4000));

    try {
      const response = await aniListQueue.enqueue(() =>
        axios.post(
          ANILIST_GRAPHQL_URL,
          { query, variables },
          {
            headers: {
              "Content-Type": "application/json",
              Accept: "application/json",
            },
            timeout: 8000,
          }
        )
      );
      return response.data?.data;
    } catch (err: any) {
      lastErr = err;
      const status = err.response?.status;
      if (status === 429) {
        const retryAfter = parseInt(err.response?.headers?.["retry-after"] || "2", 10);
        const backoffMs = Math.min(Math.max(retryAfter, 1) * 1000, 4000);
        aniListCooldownUntil = Date.now() + backoffMs;
        console.warn(`[AniList] 429 rate limited, retry ${attempt}/${MAX_ATTEMPTS} in ${backoffMs}ms`);
        continue;
      }
      const transient =
        !err.response || status >= 500 || err.code === "ECONNABORTED" || err.code === "ETIMEDOUT";
      if (transient && attempt < MAX_ATTEMPTS) {
        await sleep(400 * attempt);
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

async function executeJikanRequest<T>(
  endpoint: string,
  params: Record<string, any> = {},
  fallbackFn?: () => Promise<T>
): Promise<T> {
  const cacheKey = `jikan:${endpoint}?${JSON.stringify(params)}`;
  const cachedData = cache.get<T>(cacheKey);
  if (cachedData) {
    return cachedData;
  }

  const pending = inFlight.get(cacheKey);
  if (pending) return pending as Promise<T>;

  const task = (async (): Promise<T> => {
    const store = (data: T) => {
      cache.set(cacheKey, data);
      staleCache.set(cacheKey, data);
      return data;
    };

    // 1) AniList primary (fast, reachable from Render)
    if (fallbackFn) {
      try {
        return store(await fallbackFn());
      } catch (fbErr: any) {
        console.warn(`[MetadataService] AniList failed for ${endpoint}:`, fbErr.message);
      }
    }

    // 2) Jikan secondary — skipped briefly while unreachable from this host
    if (Date.now() >= jikanDownUntil) {
      try {
        const data = await jikanQueue.enqueue(async () => {
          const response = await axios.get(`${JIKAN_BASE_URL}${endpoint}`, {
            params,
            timeout: 8500,
          });
          return normalizeJikanPayload(response.data as T);
        });
        return store(data);
      } catch (error: any) {
        const status = error.response?.status;
        if (!error.response || status >= 500) {
          // Brief 15s cooldown on hard network/5xx failure (do not lock out for 5 minutes)
          jikanDownUntil = Date.now() + 15_000;
        }
        console.warn(`[MetadataService] Jikan failed for ${endpoint}:`, error.code || status);
      }
    }

    // 3) Last known good data
    const stale = staleCache.get<T>(cacheKey);
    if (stale) {
      console.warn(`[MetadataService] Serving stale cache for ${endpoint}`);
      return stale;
    }

    throw new UpstreamUnavailableError();
  })();

  inFlight.set(cacheKey, task);
  try {
    return await task;
  } finally {
    inFlight.delete(cacheKey);
  }
}

export const GENRE_MAP: Record<string, number> = {
  Action: 1,
  Adventure: 2,
  Comedy: 4,
  Drama: 8,
  Fantasy: 10,
  Horror: 14,
  Mystery: 7,
  Romance: 22,
  "Sci-Fi": 24,
  "Slice of Life": 36,
  Sports: 30,
  Supernatural: 37,
  Suspense: 41,
  Psychological: 40,
  Mecha: 18,
  Music: 19,
  Isekai: 62,
};

export const ID_TO_GENRE: Record<number, string> = {
  1: "Action",
  2: "Adventure",
  4: "Comedy",
  8: "Drama",
  10: "Fantasy",
  14: "Horror",
  7: "Mystery",
  22: "Romance",
  24: "Sci-Fi",
  36: "Slice of Life",
  30: "Sports",
  37: "Supernatural",
  41: "Suspense",
  40: "Psychological",
  18: "Mecha",
  19: "Music",
  62: "Isekai",
};

export const ANILIST_BASE_GENRES = new Set([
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

/**
 * Japanese theatrical anime movies typically take ~6 months after cinema premiere
 * before digital/Blu-ray streaming releases exist. Cap general movie browse feeds
 * to titles released at least 180 days ago so browse rows stay 100% playable.
 */
function getStreamableMovieMaxDate(): number {
  const cutoff = new Date(Date.now() - 180 * 24 * 60 * 60 * 1000);
  return (
    cutoff.getUTCFullYear() * 10000 +
    (cutoff.getUTCMonth() + 1) * 100 +
    cutoff.getUTCDate()
  );
}

async function fetchAniListMediaList(
  sort: string[],
  page: number,
  perPage = 25,
  extraVars: Record<string, any> = {}
) {
  const query = `
    query ($page: Int, $perPage: Int, $sort: [MediaSort], $isAdult: Boolean, $status: MediaStatus, $status_in: [MediaStatus], $format: MediaFormat, $format_in: [MediaFormat], $search: String, $genre_in: [String], $tag_in: [String], $licensedBy_in: [String], $startDate_greater: FuzzyDateInt, $startDate_lesser: FuzzyDateInt, $popularity_greater: Int) {
      Page(page: $page, perPage: $perPage) {
        pageInfo {
          total
          perPage
          currentPage
          lastPage
          hasNextPage
        }
        media(type: ANIME, isAdult: $isAdult, sort: $sort, status: $status, status_in: $status_in, format: $format, format_in: $format_in, search: $search, genre_in: $genre_in, tag_in: $tag_in, licensedBy_in: $licensedBy_in, startDate_greater: $startDate_greater, startDate_lesser: $startDate_lesser, popularity_greater: $popularity_greater) {
          ${ANILIST_MEDIA_FIELDS}
        }
      }
    }
  `;

  const resolvedVars = {
    page,
    perPage,
    sort,
    ...extraVars,
    isAdult: "isAdult" in extraVars ? extraVars.isAdult : false,
  };

  const data = await queryAniList(query, resolvedVars);

  const pageInfo = data?.Page?.pageInfo || {};
  const rawMedia = data?.Page?.media || [];
  const mediaList = rawMedia.filter((m: any) => m && (m.idMal || m.id));

  const itemsCount = mediaList.length;
  // Next page is definitively present only when a full page of items was returned and AniList confirms hasNextPage
  const hasNextPage = itemsCount === perPage && Boolean(pageInfo.hasNextPage);

  let lastVisiblePage = page;
  if (!hasNextPage) {
    lastVisiblePage = Math.max(1, page);
  } else if (pageInfo.total && pageInfo.total > 0 && pageInfo.total < 5000) {
    // If exact total is known and under AniList's 5000 estimation ceiling
    lastVisiblePage = Math.max(page, Math.ceil(pageInfo.total / perPage));
  } else {
    // For large collections or uncapped queries, expose page + 1 dynamically
    lastVisiblePage = page + 1;
  }

  return {
    data: mediaList.map(mapAniListMediaToJikan),
    pagination: {
      last_visible_page: lastVisiblePage,
      has_next_page: hasNextPage,
      current_page: pageInfo.currentPage || page,
      items: {
        count: itemsCount,
        total: pageInfo.total && pageInfo.total < 5000 ? pageInfo.total : undefined,
        per_page: pageInfo.perPage || perPage,
      },
    },
  };
}

async function fetchAniListSchedule(day: string) {
  const DAY_INDEX: Record<string, number> = {
    sunday: 0,
    monday: 1,
    tuesday: 2,
    wednesday: 3,
    thursday: 4,
    friday: 5,
    saturday: 6,
  };

  const targetDayIdx = DAY_INDEX[day.toLowerCase()] ?? 1;
  const now = new Date();
  const currentDayIdx = now.getUTCDay();

  let diff = targetDayIdx - currentDayIdx;
  const targetDate = new Date(now);
  targetDate.setUTCDate(now.getUTCDate() + diff);
  targetDate.setUTCHours(0, 0, 0, 0);

  const startTimestamp = Math.floor(targetDate.getTime() / 1000) - 86400;
  const endTimestamp = startTimestamp + 2 * 86400;

  const query = `
    query ($start: Int, $end: Int) {
      Page(page: 1, perPage: 50) {
        airingSchedules(airingAt_greater: $start, airingAt_lesser: $end, sort: TIME) {
          id
          airingAt
          timeUntilAiring
          episode
          media {
            ${ANILIST_MEDIA_FIELDS}
            countryOfOrigin
          }
        }
      }
    }
  `;

  const data = await queryAniList(query, { start: startTimestamp, end: endTimestamp });
  const rawSchedules = data?.Page?.airingSchedules || [];
  const dayNamePrefix = day.slice(0, 3).toLowerCase();

  const filtered = rawSchedules
    .filter((item: any) => {
      if (!item?.media?.idMal && !item?.media?.id) return false;
      if (item?.media?.isAdult) return false;
      if (item?.media?.countryOfOrigin && item?.media?.countryOfOrigin !== "JP") return false;
      const d = new Date(item.airingAt * 1000);
      const jstDay = d.toLocaleDateString("en-US", { weekday: "short", timeZone: "Asia/Tokyo" }).toLowerCase();
      return jstDay === dayNamePrefix;
    })
    .map((item: any) => {
      const d = new Date(item.airingAt * 1000);
      const timeJST = d.toLocaleTimeString("en-US", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
        timeZone: "Asia/Tokyo",
      });
      const dayJST = d.toLocaleDateString("en-US", { weekday: "long", timeZone: "Asia/Tokyo" });
      const base = mapAniListMediaToJikan(item.media);

      return {
        ...base,
        broadcast: {
          day: dayJST,
          time: timeJST,
          timezone: "Asia/Tokyo",
          string: `${dayJST} at ${timeJST} (JST)`,
        },
        airing_at: item.airingAt,
        episode: item.episode,
      };
    });

  return {
    data: filtered,
    pagination: {
      last_visible_page: 1,
      has_next_page: false,
      current_page: 1,
      items: {
        count: filtered.length,
        total: filtered.length,
        per_page: 50,
      },
    },
  };
}

function formatAndSortSeasons(rawItems: any[], currentId: number): any[] {
  const filtered = (rawItems || []).filter((m) => m && (m.format || "").toUpperCase() !== "MUSIC");

  // Initial chronological sort by release year and mal_id
  filtered.sort((a, b) => {
    const yA = a.year || 0;
    const yB = b.year || 0;
    if (yA !== yB) return yA - yB;
    return (a.mal_id || 0) - (b.mal_id || 0);
  });

  // Identify mainline TV timeline entries: ROOT, direct PREQUEL, or direct SEQUEL, or explicit "Season X" in title
  const isMainlineTV = (item: any) => {
    const fmt = (item.format || "TV").toUpperCase();
    if (fmt !== "TV" && fmt !== "ONA" && fmt !== "OVA") return false;
    const title = (item.title_english || item.title || "").trim();
    if (/Season\s*\d+|Part\s*\d+|Final\s*Season/i.test(title)) return true;
    const rel = (item.relationType || "").toUpperCase();
    if (["ROOT", "PREQUEL", "SEQUEL"].includes(rel)) {
      if ((fmt === "ONA" || fmt === "OVA") && item.episodes && item.episodes <= 2) {
        return false;
      }
      return true;
    }
    return false;
  };

  const mainlineItems = filtered.filter(isMainlineTV);
  const hasMultipleSeasons = mainlineItems.length > 1;

  // Build synthetic relation edges across all franchise items so sequels lacking
  // `title_english` can inherit the English title prefix from sibling/root entries.
  const franchiseEdges = filtered
    .filter((m) => m.title_english)
    .map((m) => ({
      relationType: Number(m.mal_id) === Number(currentId) ? "PARENT" : m.relationType || "PREQUEL",
      node: {
        title: { romaji: m.title, english: m.title_english },
        synonyms: m.synonyms,
      },
    }));
  const rootItem = filtered.find((m) => Number(m.mal_id) === Number(currentId)) || filtered[0];
  const rootEnglish = rootItem?.title_english
    ? stripSeasonSuffix(rootItem.title_english) || rootItem.title_english
    : franchiseEdges[0]?.node?.title?.english
      ? stripSeasonSuffix(franchiseEdges[0].node.title.english) ||
        franchiseEdges[0].node.title.english
      : null;

  let tvCount = 0;
  const formatted = filtered.map((item) => {
    const isCurrent = Number(item.mal_id) === Number(currentId);
    const checkTitle = (item.title_english || item.title || "").trim();
    const fmt = (item.format || "TV").toUpperCase();
    const rel = (item.relationType || "").toUpperCase();

    const isSpinOff = rel === "SPIN_OFF" || /squishy|petit|chibi|gekiju/i.test(checkTitle);
    const sMatch = checkTitle.match(/Season\s*(\d+)/i) || checkTitle.match(/(\d+)(?:nd|rd|th|st)\s*Season/i);
    const pMatch = checkTitle.match(/Part\s*(\d+)/i);
    const finalMatch = /Final\s*Season/i.test(checkTitle);

    let label = "";
    let priority = 1; // 1: Main Season, 2: Movie, 3: Special/OVA, 4: Spin-off
    let seasonNum: number | null = null;

    if (isSpinOff) {
      label = "Spin-Off";
      priority = 4;
    } else if (fmt === "MOVIE") {
      label = "Movie";
      priority = 2;
    } else if (rel === "SUMMARY" || /recap|summary|remaster|loguetown/i.test(checkTitle)) {
      label = "Recap";
      priority = 3;
    } else if (fmt === "OVA") {
      label = "OVA";
      priority = 3;
    } else if (fmt === "SPECIAL" || ((fmt === "ONA" || fmt === "TV_SHORT") && item.episodes && item.episodes <= 2)) {
      label = "Special";
      priority = 3;
    } else if (finalMatch) {
      label = pMatch ? `Final Season Part ${pMatch[1]}` : "Final Season";
      priority = 1;
      seasonNum = 99;
    } else if (sMatch) {
      const parsedNum = parseInt(sMatch[1], 10);
      label = pMatch ? `Season ${parsedNum} Part ${pMatch[1]}` : `Season ${parsedNum}`;
      priority = 1;
      seasonNum = parsedNum;
      tvCount = Math.max(tvCount, parsedNum);
    } else if (isMainlineTV(item)) {
      tvCount++;
      label = hasMultipleSeasons ? `Season ${tvCount}` : "Main Series";
      priority = 1;
      seasonNum = tvCount;
    } else {
      label = fmt === "ONA" ? "ONA" : "Side Story";
      priority = 3;
    }

    const derivedEnglish =
      item.title_english ||
      extractEnglishTitleFromSynonyms(item.synonyms, item.title) ||
      deriveEnglishFromRelations(item.title, franchiseEdges) ||
      (rootEnglish && priority === 1 && looksLikeJapaneseRomaji(item.title) && label !== "Main Series"
        ? `${rootEnglish} (${label})`
        : null);

    return {
      mal_id: item.mal_id,
      title: item.title,
      title_english: derivedEnglish || null,
      title_japanese: item.title_japanese || null,
      image: item.image,
      year: item.year || null,
      format: item.format || "TV",
      episodes: item.episodes || null,
      status: item.status || null,
      season_label: label,
      season_number: seasonNum,
      priority,
      is_current: isCurrent,
    };
  });

  // Priority sort: Main Seasons (Season 1, Season 2...) first in chronological/season order, then Movies, then Specials/Spin-offs
  formatted.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    if (a.priority === 1) {
      const sA = a.season_number || 0;
      const sB = b.season_number || 0;
      if (sA !== sB && sA > 0 && sB > 0) return sA - sB;
    }
    const yA = a.year || 0;
    const yB = b.year || 0;
    if (yA !== yB) return yA - yB;
    return (a.mal_id || 0) - (b.mal_id || 0);
  });

  return formatted;
}

export const jikanService = {
  // Search for anime (supports text query, shorthand aliases, fuzzy fallback, and multi-genre filtering)
  searchAnime: async (
    query: string,
    page = 1,
    genres = "",
    orderBy = "",
    status = "",
    type = "",
    adult = ""
  ) => {
    const SEARCH_ALIASES: Record<string, string> = {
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
    };

    const rawTrimmed = query.trim().replace(/\s+/g, " ");
    const compactKey = rawTrimmed.toLowerCase().replace(/[^a-z0-9\s]/g, "").trim();
    const spacelessKey = compactKey.replace(/\s+/g, "");
    const trimmed =
      SEARCH_ALIASES[compactKey] ||
      SEARCH_ALIASES[spacelessKey] ||
      rawTrimmed;
    const tokens = genres
      ? genres
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

    const genreIds: number[] = [];
    const genreNames: string[] = [];

    for (const t of tokens) {
      const num = parseInt(t, 10);
      if (!isNaN(num) && ID_TO_GENRE[num]) {
        genreIds.push(num);
        genreNames.push(ID_TO_GENRE[num]);
      } else if (GENRE_MAP[t]) {
        genreIds.push(GENRE_MAP[t]);
        genreNames.push(t);
      } else if (t) {
        genreNames.push(t);
      }
    }

    const jikanParams: Record<string, any> = { page, limit: 25 };
    const isNewlyReleased = orderBy === "newly-released" || orderBy === "start_date";
    if (trimmed) {
      jikanParams.q = trimmed;
    } else if (orderBy === "score") {
      jikanParams.order_by = "score";
      jikanParams.sort = "desc";
    } else if (isNewlyReleased) {
      jikanParams.order_by = "start_date";
      jikanParams.sort = "desc";
    } else {
      jikanParams.order_by = "popularity";
      jikanParams.sort = "desc";
    }

    const normStatus = status.toLowerCase();
    if (normStatus === "airing") {
      jikanParams.status = "airing";
    } else if (normStatus === "upcoming") {
      jikanParams.status = "upcoming";
    } else if (normStatus === "complete" || normStatus === "completed") {
      jikanParams.status = "complete";
    }

    const normType = type.toLowerCase();
    if (normType === "tv" || normType === "movie" || normType === "ova" || normType === "special") {
      jikanParams.type = normType;
    }

    if (genreIds.length > 0) {
      jikanParams.genres = genreIds.join(",");
    }

    const extraVars: Record<string, any> = {};
    if (trimmed) extraVars.search = trimmed;
    if (normStatus === "airing") {
      extraVars.status = "RELEASING";
    } else if (normStatus === "upcoming") {
      extraVars.status = "NOT_YET_RELEASED";
    } else if (normStatus === "complete" || normStatus === "completed") {
      extraVars.status = "FINISHED";
    }

    if (normType === "tv") extraVars.format = "TV";
    else if (normType === "movie") extraVars.format = "MOVIE";
    else if (normType === "ova") extraVars.format = "OVA";
    else if (normType === "special") extraVars.format = "SPECIAL";

    if (normType === "movie" && !extraVars.status && !trimmed) {
      extraVars.status_in = ["RELEASING", "FINISHED"];
      extraVars.startDate_lesser = getStreamableMovieMaxDate();
    }

    if (orderBy === "netflix") {
      extraVars.licensedBy_in = ["Netflix"];
      if (!extraVars.status) {
        extraVars.status_in = ["RELEASING", "FINISHED"];
      }
      if (!extraVars.format) {
        extraVars.format_in = ["TV", "ONA"];
      }
    }

    if (isNewlyReleased) {
      if (!extraVars.status) {
        extraVars.status_in = ["RELEASING", "FINISHED"];
      }
      if (!extraVars.format) {
        // Exclude cinema-only theatrical movies & OVAs that have no digital release yet
        extraVars.format_in = ["TV", "ONA"];
      }
      Object.assign(extraVars, getNewlyReleasedDateBounds());
      if (!trimmed && genreNames.length === 0) {
        extraVars.popularity_greater = 2000;
      }
    }

    const anilistGenreIn: string[] = [];
    const anilistTagIn: string[] = [];

    for (const name of genreNames) {
      if (ANILIST_BASE_GENRES.has(name)) {
        anilistGenreIn.push(name);
      } else if (name.toLowerCase() === "suspense") {
        anilistGenreIn.push("Thriller");
      } else {
        // Tag/theme on AniList (e.g. "Isekai")
        anilistTagIn.push(name);
      }
    }

    if (anilistGenreIn.length > 0) extraVars.genre_in = anilistGenreIn;
    if (anilistTagIn.length > 0) extraVars.tag_in = anilistTagIn;

    if (adult === "only") {
      extraVars.isAdult = true;
      jikanParams.sfw = false;
    } else if (adult === "include" || adult === "true") {
      extraVars.isAdult = undefined;
      jikanParams.sfw = false;
    } else {
      extraVars.isAdult = false;
      jikanParams.sfw = true;
    }

    const aniListSort =
      orderBy === "score"
        ? ["SCORE_DESC", "POPULARITY_DESC"]
        : orderBy === "trending"
        ? ["TRENDING_DESC", "POPULARITY_DESC"]
        : isNewlyReleased
        ? ["START_DATE_DESC", "POPULARITY_DESC"]
        : trimmed.length === 1
        ? ["POPULARITY_DESC", "SEARCH_MATCH"]
        : trimmed
        ? ["SEARCH_MATCH", "POPULARITY_DESC"]
        : ["POPULARITY_DESC", "SCORE_DESC"];

    const primary = await executeJikanRequest<any>(
      "/anime",
      jikanParams,
      () =>
        fetchAniListMediaList(
          aniListSort,
          page,
          25,
          extraVars
        )
    );

    // Prefix & Fuzzy fallback when a text search returns few/0 results on page 1
    // (AniList uses whole-word fulltext matching, so partial prefixes like "a", "at", "attac", "solo l" return 0)
    if (trimmed && page === 1 && (!primary?.data || primary.data.length < 3)) {
      const hasStrictFilters = Boolean(genres || status || type);

      // Fallback 1: MyAnimeList official prefix autocomplete -> batch hydrate exact MAL IDs via AniList
      if (!hasStrictFilters) {
        try {
          const malRes = await axios.get("https://myanimelist.net/search/prefix.json", {
            params: { type: "anime", keyword: trimmed },
            timeout: 3500,
            headers: {
              "User-Agent": "Mozilla/5.0 (compatible; AniVerse/1.0)",
              Accept: "application/json",
            },
          });
          const rawItems = malRes.data?.categories?.[0]?.items;
          const malIds: number[] = Array.isArray(rawItems)
            ? rawItems
                .map((item: any) => Number(item?.id))
                .filter((id: number) => Number.isFinite(id) && id > 0)
                .slice(0, 15)
            : [];

          if (malIds.length > 0) {
            const batchQuery = `
              query ($ids: [Int], $isAdult: Boolean) {
                Page(page: 1, perPage: 20) {
                  media(idMal_in: $ids, type: ANIME, isAdult: $isAdult) {
                    ${ANILIST_MEDIA_FIELDS}
                  }
                }
              }
            `;
            const alBatch = await queryAniList(batchQuery, {
              ids: malIds,
              isAdult: extraVars.isAdult,
            });
            const hydrated = (alBatch?.Page?.media || [])
              .filter((m: any) => m && (m.idMal || m.id))
              .map(mapAniListMediaToJikan);

            if (hydrated.length > 0) {
              const byId = new Map<number, any>(hydrated.map((a: any) => [a.mal_id, a]));
              const ordered = malIds.map((id) => byId.get(id)).filter(Boolean);
              const existingList = Array.isArray(primary?.data) ? primary.data : [];
              const seen = new Set<number>(existingList.map((a: any) => a.mal_id));
              const merged = [...existingList, ...ordered.filter((a: any) => !seen.has(a.mal_id))];
              if (merged.length > 0) {
                return {
                  data: merged,
                  pagination: {
                    last_visible_page: 1,
                    has_next_page: false,
                    current_page: 1,
                    items: { count: merged.length, total: merged.length, per_page: 25 },
                  },
                };
              }
            }
          }
        } catch {
          // Fall through to Kitsu prefix fallback
        }

        // Fallback 2: Kitsu Algolia prefix search -> extract MAL IDs or canonical title
        try {
          const kitsuRes = await axios.get("https://kitsu.io/api/edge/anime", {
            params: { "filter[text]": trimmed, "page[limit]": 10, include: "mappings" },
            timeout: 4000,
            headers: { Accept: "application/vnd.api+json" },
          });
          const dataItems = Array.isArray(kitsuRes.data?.data) ? kitsuRes.data.data : [];
          const mappingToMal = new Map<string, number>();
          if (Array.isArray(kitsuRes.data?.included)) {
            for (const inc of kitsuRes.data.included) {
              if (
                inc?.type === "mappings" &&
                inc?.attributes?.externalSite === "myanimelist/anime" &&
                inc?.attributes?.externalId
              ) {
                const parsed = parseInt(String(inc.attributes.externalId), 10);
                if (Number.isFinite(parsed) && parsed > 0) {
                  mappingToMal.set(String(inc.id), parsed);
                }
              }
            }
          }
          const malIds: number[] = [];
          const seenMal = new Set<number>();
          for (const item of dataItems) {
            for (const rel of item?.relationships?.mappings?.data || []) {
              const mid = mappingToMal.get(String(rel?.id));
              if (mid && !seenMal.has(mid)) {
                seenMal.add(mid);
                malIds.push(mid);
              }
            }
          }
          if (malIds.length > 0) {
            const batchQuery = `
              query ($ids: [Int], $isAdult: Boolean) {
                Page(page: 1, perPage: 20) {
                  media(idMal_in: $ids, type: ANIME, isAdult: $isAdult) {
                    ${ANILIST_MEDIA_FIELDS}
                  }
                }
              }
            `;
            const alBatch = await queryAniList(batchQuery, {
              ids: malIds,
              isAdult: extraVars.isAdult,
            });
            const hydrated = (alBatch?.Page?.media || [])
              .filter((m: any) => m && (m.idMal || m.id))
              .map(mapAniListMediaToJikan);
            if (hydrated.length > 0) {
              const byId = new Map<number, any>(hydrated.map((a: any) => [a.mal_id, a]));
              const ordered = malIds.map((id) => byId.get(id)).filter(Boolean);
              const existingList = Array.isArray(primary?.data) ? primary.data : [];
              const seen = new Set<number>(existingList.map((a: any) => a.mal_id));
              const merged = [...existingList, ...ordered.filter((a: any) => !seen.has(a.mal_id))];
              if (merged.length > 0) {
                return {
                  data: merged,
                  pagination: {
                    last_visible_page: 1,
                    has_next_page: false,
                    current_page: 1,
                    items: { count: merged.length, total: merged.length, per_page: 25 },
                  },
                };
              }
            }
          }
        } catch {
          // Fall through to relaxed keyword fallback
        }
      }

      // Fallback 3: Relaxed keywords only if still 0 results
      if (!primary?.data || primary.data.length === 0) {
        const stopWords = new Set([
          "the", "a", "an", "of", "in", "on", "to", "no", "and", "with", "for",
          "at", "by", "is", "it", "anime", "season", "part", "ep", "episode", "movie", "series",
        ]);
        const words = trimmed
          .replace(/[:\-_/.!?'"()]+/g, " ")
          .split(/\s+/)
          .filter(Boolean);
        const meaningful = words.filter((w) => !stopWords.has(w.toLowerCase()));
        const candidates: string[] = [];
        const seen = new Set<string>([trimmed.toLowerCase()]);
        const addCandidate = (c: string) => {
          const t = c.trim();
          if (t.length >= 3 && !seen.has(t.toLowerCase())) {
            seen.add(t.toLowerCase());
            candidates.push(t);
          }
        };

        if (meaningful.length > 0 && meaningful.length < words.length) {
          addCandidate(meaningful.join(" "));
        }
        if (meaningful.length >= 2) {
          addCandidate(meaningful.slice(0, 2).join(" "));
          const longest = [...meaningful].sort((a, b) => b.length - a.length)[0];
          if (longest && longest.length >= 4) addCandidate(longest);
        }

        for (const candidate of candidates) {
          try {
            const fallbackRes = await fetchAniListMediaList(
              ["SEARCH_MATCH", "POPULARITY_DESC"],
              1,
              25,
              { ...extraVars, search: candidate }
            );
            if (fallbackRes?.data?.length > 0) {
              return fallbackRes;
            }
          } catch {
            // continue trying next candidate
          }
        }
      }
    }

    return primary;
  },

  // Get top rated anime
  getTopRated: async (page = 1) => {
    return executeJikanRequest<any>(
      "/top/anime",
      { page, limit: 25 },
      () => fetchAniListMediaList(["SCORE_DESC", "POPULARITY_DESC"], page, 25)
    );
  },

  // Get currently airing (Trending / Season Now)
  getTrending: async (page = 1) => {
    return executeJikanRequest<any>(
      "/seasons/now",
      { page, limit: 25 },
      () => fetchAniListMediaList(["TRENDING_DESC", "POPULARITY_DESC"], page, 25, { status: "RELEASING" })
    );
  },

  // Get top airing
  getTopAiring: async (page = 1) => {
    return executeJikanRequest<any>(
      "/top/anime",
      { filter: "airing", page, limit: 25 },
      () => fetchAniListMediaList(["SCORE_DESC", "POPULARITY_DESC"], page, 25, { status: "RELEASING" })
    );
  },

  // Get upcoming anime releases
  getUpcoming: async (page = 1) => {
    return executeJikanRequest<any>(
      "/seasons/upcoming",
      { page, limit: 25 },
      () =>
        fetchAniListMediaList(
          ["POPULARITY_DESC", "TRENDING_DESC"],
          page,
          25,
          { status: "NOT_YET_RELEASED" }
        )
    );
  },

  // Get Netflix-licensed anime series (TV & ONA) sorted by trending & popularity
  getNetflixSeries: async (page = 1) => {
    return fetchAniListMediaList(
      ["TRENDING_DESC", "POPULARITY_DESC"],
      page,
      25,
      {
        licensedBy_in: ["Netflix"],
        format_in: ["TV", "ONA"],
        status_in: ["RELEASING", "FINISHED"],
      }
    );
  },

  // Get newly released anime (recently premiered streamable TV & ONA series)
  getNewlyReleased: async (page = 1) => {
    return executeJikanRequest<any>(
      "/anime",
      { status: "airing", type: "tv", order_by: "start_date", sort: "desc", page, limit: 25 },
      () =>
        fetchAniListMediaList(
          ["START_DATE_DESC", "POPULARITY_DESC"],
          page,
          25,
          {
            status_in: ["RELEASING", "FINISHED"],
            format_in: ["TV", "ONA"],
            ...getNewlyReleasedDateBounds(),
            popularity_greater: 2000,
          }
        )
    );
  },

  // Get streamable released anime movies sorted by popularity & score
  getMovies: async (page = 1) => {
    return executeJikanRequest<any>(
      "/anime",
      { type: "movie", order_by: "popularity", sort: "desc", page, limit: 25 },
      () =>
        fetchAniListMediaList(
          ["POPULARITY_DESC", "SCORE_DESC"],
          page,
          25,
          {
            format: "MOVIE",
            status_in: ["RELEASING", "FINISHED"],
            startDate_lesser: getStreamableMovieMaxDate(),
          }
        )
    );
  },

  // Get popular anime
  getPopular: async (page = 1) => {
    return executeJikanRequest<any>(
      "/top/anime",
      { filter: "bypopularity", page, limit: 25 },
      () => fetchAniListMediaList(["POPULARITY_DESC"], page, 25)
    );
  },

  // Get airing schedule for a given day (e.g. monday, tuesday, etc.)
  getSchedule: async (day = "monday") => {
    const normalizedDay = day.toLowerCase();
    return executeJikanRequest<any>(
      "/schedules",
      { filter: normalizedDay, sfw: true },
      () => fetchAniListSchedule(normalizedDay)
    );
  },

  // Get single anime details by MAL ID
  getAnimeDetails: async (id: number) => {
    return executeJikanRequest<any>(
      `/anime/${id}/full`,
      {},
      async () => {
        const query = `
          query ($idMal: Int) {
            Media(idMal: $idMal, type: ANIME) {
              ${ANILIST_MEDIA_FIELDS}
              relations {
                edges {
                  relationType(version: 2)
                  node {
                    id
                    idMal
                    type
                    format
                    status
                    episodes
                    seasonYear
                    startDate { year }
                    coverImage {
                      large
                      medium
                    }
                    title {
                      romaji
                      english
                      native
                    }
                    synonyms
                  }
                }
              }
            }
          }
        `;
        const data = await queryAniList(query, { idMal: id });
        if (!data?.Media) {
          throw new Error(`Anime ${id} not found`);
        }
        return { data: mapAniListMediaToJikan(data.Media) };
      }
    );
  },

  
  // Get all seasons and franchise entries for an anime, ordered chronologically
  getAnimeSeasons: async (id: number) => {
    const cacheKey = `seasons:v7:${id}`;
    const cached = cache.get(cacheKey);
    if (cached) return cached;

    try {
      const mediaMap = new Map<number, any>();
      const visited = new Set<number>();
      const queue: number[] = [id];
      const maxHops = 10;
      let rootWords: string[] = [];

      while (queue.length > 0 && mediaMap.size < maxHops) {
        const currentId = queue.shift()!;
        if (visited.has(currentId)) continue;
        visited.add(currentId);

        const query = `
          query ($malId: Int) {
            Media(idMal: $malId, type: ANIME) {
              id
              idMal
              format
              status
              episodes
              seasonYear
              startDate { year }
              coverImage { large medium }
              title { english romaji native }
              synonyms
              relations {
                edges {
                  relationType(version: 2)
                  node {
                    id
                    idMal
                    type
                    format
                    status
                    episodes
                    seasonYear
                    startDate { year }
                    coverImage { large medium }
                    title { english romaji native }
                    synonyms
                  }
                }
              }
            }
          }
        `;

        try {
          const res = await queryAniList(query, { malId: currentId });
          const media = res?.Media;
          if (!media || !media.idMal) continue;

          if (currentId === id) {
            const rootTitle = (media.title?.english || media.title?.romaji || "").toLowerCase();
            rootWords = rootTitle
              .replace(/[^a-z0-9\s]/g, " ")
              .split(/\s+/)
              .filter((w: string) => w.length >= 3 && !["season", "part", "the", "final", "act"].includes(w));
            mediaMap.set(media.idMal, { ...media, relationType: "ROOT" });
          } else if (!mediaMap.has(media.idMal)) {
            mediaMap.set(media.idMal, { ...media, relationType: "SEQUEL" });
          }

          const edges = media.relations?.edges || [];
          for (const edge of edges) {
            const relNode = edge.node;
            if (!relNode || relNode.type !== "ANIME" || !relNode.idMal) continue;

            // Never include character cameos / external IP crossovers (e.g. Dragon Ball Z or Toriko in One Piece)
            if (edge.relationType === "CHARACTER") continue;

            // For non-prequel/sequel links, ensure the title belongs to the same franchise
            if (!["PREQUEL", "SEQUEL"].includes(edge.relationType) && rootWords.length > 0) {
              const relTitle = (relNode.title?.english || relNode.title?.romaji || "").toLowerCase();
              const relWords = relTitle.replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w: string) => w.length >= 3);
              const hasWordOverlap = rootWords.some((w: string) => relWords.includes(w));
              if (!hasWordOverlap) continue;
            }

            // Immediately register related node so prequels, sequels, movies & spin-offs are present
            if (!mediaMap.has(relNode.idMal)) {
              mediaMap.set(relNode.idMal, { ...relNode, relationType: edge.relationType });
            }

            // Follow PREQUEL and SEQUEL links to discover any further timeline chain
            if (["PREQUEL", "SEQUEL"].includes(edge.relationType)) {
              if (!visited.has(relNode.idMal) && !queue.includes(relNode.idMal)) {
                queue.push(relNode.idMal);
              }
            }
          }
        } catch {
          // Continue with gathered entries if a node fails
        }
      }

      // If AniList had no records (e.g. timeout), fallback to Jikan details
      if (mediaMap.size === 0) {
        const details = await jikanService.getAnimeDetails(id);
        const cur = details?.data;
        if (cur) {
          const rawFallbackItems: any[] = [
            {
              mal_id: cur.mal_id,
              title: cur.title,
              title_english: cur.title_english,
              title_japanese: cur.title_japanese,
              image: cur.images?.webp?.large_image_url || cur.images?.jpg?.large_image_url,
              year: cur.year,
              format: cur.type || "TV",
              episodes: cur.episodes,
              status: cur.status,
              relationType: "ROOT",
            },
          ];
          if (cur.relations && Array.isArray(cur.relations)) {
            for (const r of cur.relations) {
              const relType = String(r.relation || "").toUpperCase();
              if (relType === "CHARACTER") continue;
              if (r.entry && Array.isArray(r.entry)) {
                for (const e of r.entry) {
                  if (e.type === "anime" && e.mal_id) {
                    rawFallbackItems.push({
                      mal_id: e.mal_id,
                      title: e.name || "Related Anime",
                      title_english: e.title_english || null,
                      title_japanese: e.title_japanese || null,
                      image: e.image || cur.images?.webp?.large_image_url || cur.images?.jpg?.large_image_url,
                      year: e.year || null,
                      format: e.format || "TV",
                      episodes: e.episodes || null,
                      status: e.status || null,
                      relationType: relType,
                    });
                  }
                }
              }
            }
          }
          const formatted = formatAndSortSeasons(rawFallbackItems, id);
          const result = { data: formatted };
          cache.set(cacheKey, result, 3600);
          return result;
        }
      }

      const rawList = Array.from(mediaMap.values())
        .filter((m) => m && m.format !== "MUSIC")
        .map((m) => {
          const romaji = m.title?.romaji || m.title?.english || "Unknown Title";
          return {
            mal_id: m.idMal,
            title: romaji,
            title_english:
              (m.title?.english || "").trim() ||
              extractEnglishTitleFromSynonyms(m.synonyms, romaji) ||
              null,
            title_japanese: m.title?.native || null,
            synonyms: Array.isArray(m.synonyms) ? m.synonyms : [],
            image: m.coverImage?.large || m.coverImage?.medium || null,
            year: m.seasonYear || m.startDate?.year || null,
            format: m.format || "TV",
            episodes: m.episodes || null,
            status: m.status || null,
            relationType: m.relationType || (Number(m.idMal) === Number(id) ? "ROOT" : "RELATED"),
          };
        });

      const formatted = formatAndSortSeasons(rawList, id);
      const result = { data: formatted };
      cache.set(cacheKey, result, 3600); // Cache 1 hour
      return result;
    } catch (err: any) {
      console.warn(`[jikanService] getAnimeSeasons for ${id} failed:`, err.message);
      return { data: [] };
    }
  },

  // Get episode list for an anime (supports page number or page="all")
  getAnimeEpisodes: async (id: number, page: number | string = 1) => {
    return executeJikanRequest<any>(
      `/anime/${id}/episodes`,
      { page },
      async () => {
        const query = `
          query ($idMal: Int) {
            Media(idMal: $idMal, type: ANIME) {
              id
              idMal
              episodes
              nextAiringEpisode {
                episode
              }
              streamingEpisodes {
                title
                thumbnail
              }
            }
          }
        `;
        const data = await queryAniList(query, { idMal: id });
        const media = data?.Media;
        const isAll = page === "all";
        const pageNum = isAll ? 1 : Math.max(1, Number(page) || 1);

        if (!media) {
          return {
            data: [],
            pagination: { last_visible_page: 1, has_next_page: false, current_page: pageNum },
          };
        }

        // Parse titles from streamingEpisodes if available
        const titleMap = new Map<number, string>();
        for (const se of media.streamingEpisodes || []) {
          const m = String(se.title || "").match(/Episode\s+(\d+)\s*[-–:]?\s*(.*)/i);
          if (m) {
            const epNum = parseInt(m[1], 10);
            const epTitle = m[2]?.trim() || `Episode ${epNum}`;
            if (!isNaN(epNum)) {
              titleMap.set(epNum, epTitle);
            }
          }
        }

        const airedCount = media.nextAiringEpisode?.episode
          ? Math.max(1, media.nextAiringEpisode.episode - 1)
          : media.episodes || titleMap.size || 12;

        const totalEpisodes = Math.max(airedCount, titleMap.size, 1);
        const perPage = isAll ? totalEpisodes : 100;
        const startEp = isAll ? 1 : (pageNum - 1) * perPage + 1;
        const endEp = isAll ? totalEpisodes : Math.min(pageNum * perPage, totalEpisodes);
        const lastPage = isAll ? 1 : Math.max(1, Math.ceil(totalEpisodes / perPage));

        const episodes: any[] = [];
        for (let epNum = startEp; epNum <= endEp; epNum++) {
          episodes.push({
            mal_id: epNum,
            episode_number: epNum,
            title: titleMap.get(epNum) || `Episode ${epNum}`,
            title_japanese: null,
            title_romanji: null,
            aired: null,
            filler: false,
            recap: false,
          });
        }

        return {
          data: episodes,
          pagination: {
            last_visible_page: lastPage,
            has_next_page: isAll ? false : pageNum < lastPage,
            current_page: pageNum,
          },
        };
      }
    );
  },

  // Get recommendations for an anime
  getAnimeRecommendations: async (id: number) => {
    return executeJikanRequest<any>(
      `/anime/${id}/recommendations`,
      {},
      async () => {
        const query = `
          query ($idMal: Int) {
            Media(idMal: $idMal, type: ANIME) {
              recommendations(perPage: 15, sort: [RATING_DESC]) {
                nodes {
                  rating
                  mediaRecommendation {
                    id
                    idMal
                    format
                    status
                    episodes
                    averageScore
                    seasonYear
                    genres
                    isAdult
                    title {
                      romaji
                      english
                      native
                    }
                    synonyms
                    bannerImage
                    coverImage {
                      extraLarge
                      large
                      medium
                    }
                  }
                }
              }
            }
          }
        `;
        const data = await queryAniList(query, { idMal: id });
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
            const largeImg = rec.coverImage?.extraLarge || rec.coverImage?.large || rec.coverImage?.medium || "";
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
                status: mapAniListStatus(rec.status),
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
      }
    );
  },
};

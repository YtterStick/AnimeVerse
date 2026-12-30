/**
 * Helpers for human-readable, backwards-compatible anime URLs:
 *   /anime/hunter-x-hunter-11061
 *   /watch/hunter-x-hunter-11061/1
 *
 * Legacy numeric URLs (/anime/11061, /watch/11061/1) continue to parse cleanly
 * and auto-upgrade in-place to the canonical slugged path once metadata loads.
 */

export function slugifyAnimeTitle(title?: string | null): string {
  if (!title) return "";
  return title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
    .replace(/-+$/g, "");
}

export function buildAnimeSlugParam(id: number, title?: string | null): string {
  const slug = slugifyAnimeTitle(title);
  return slug ? `${slug}-${id}` : String(id);
}

export function parseAnimeIdParam(param?: string | null): number {
  if (!param) return NaN;
  const trimmed = param.trim();
  if (/^\d+$/.test(trimmed)) {
    return parseInt(trimmed, 10);
  }
  const match = trimmed.match(/-(\d+)$/);
  return match ? parseInt(match[1], 10) : NaN;
}

/**
 * Extracts a clean display title from a slugged URL param while anime metadata loads,
 * e.g. "hunter-x-hunter-11061" -> "Hunter x Hunter", preventing "Anime #11061" flashes.
 */
export function titleFromAnimeSlugParam(param?: string | null): string | null {
  if (!param) return null;
  const trimmed = param.trim();
  if (/^\d+$/.test(trimmed)) return null;
  const withoutId = trimmed.replace(/-\d+$/, "");
  if (!withoutId) return null;
  const smallWords = new Set(["a", "an", "and", "as", "at", "by", "for", "in", "no", "of", "on", "or", "the", "to", "x"]);
  return withoutId
    .split("-")
    .filter(Boolean)
    .map((word, idx) => {
      if (idx > 0 && smallWords.has(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(" ");
}

export function animeDetailPath(id: number, title?: string | null): string {
  return `/anime/${buildAnimeSlugParam(id, title)}`;
}

export function animeWatchPath(
  id: number,
  episode: number | string = 1,
  title?: string | null
): string {
  return `/watch/${buildAnimeSlugParam(id, title)}/${episode}`;
}

export function tvAnimeDetailPath(id: number, title?: string | null): string {
  return `/tv/anime/${buildAnimeSlugParam(id, title)}`;
}

export function tvAnimeWatchPath(
  id: number,
  episode: number | string = 1,
  title?: string | null
): string {
  return `/tv/watch/${buildAnimeSlugParam(id, title)}/${episode}`;
}

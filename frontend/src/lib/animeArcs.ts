export interface AnimeArc {
  label: string;
  start: number;
  end: number;
}

const ANIME_ARCS_BY_MAL_ID: Record<number, AnimeArc[]> = {
  // One Piece (MAL ID 21) — grouped cleanly by Saga / Major Arc
  21: [
    { label: "East Blue", start: 1, end: 61 },
    { label: "Alabasta", start: 62, end: 135 },
    { label: "Sky Island (Skypiea)", start: 136, end: 206 },
    { label: "Water 7 & Enies Lobby", start: 207, end: 325 },
    { label: "Thriller Bark", start: 326, end: 384 },
    { label: "Summit War", start: 385, end: 516 },
    { label: "Fish-Man Island", start: 517, end: 574 },
    { label: "Punk Hazard", start: 575, end: 628 },
    { label: "Dressrosa", start: 629, end: 746 },
    { label: "Zou", start: 747, end: 782 },
    { label: "Whole Cake Island", start: 783, end: 891 },
    { label: "Wano Country", start: 892, end: 1085 },
    { label: "Egghead", start: 1086, end: 1155 },
    { label: "Elbaph", start: 1156, end: 9999 },
  ],
};

/**
 * Returns arc ranges trimmed to the anime's actual available episodes,
 * or null if this anime does not have a custom arc breakdown.
 */
export function getAnimeArcs(
  malId: number,
  maxEpisodeNumber: number
): Array<{ label: string; start: number; end: number }> | null {
  const defs = ANIME_ARCS_BY_MAL_ID[malId];
  if (!defs || defs.length === 0) return null;

  const effectiveMax = maxEpisodeNumber > 0 ? maxEpisodeNumber : 9999;
  const active: Array<{ label: string; start: number; end: number }> = [];

  for (const arc of defs) {
    if (arc.start > effectiveMax) break;
    const clampedEnd = Math.min(arc.end, effectiveMax);
    active.push({
      label: `${arc.label} (${arc.start}–${clampedEnd})`,
      start: arc.start,
      end: clampedEnd,
    });
  }

  return active.length > 0 ? active : null;
}

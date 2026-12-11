import { getItemMediaType, type GameItem } from './games-logic.ts';

export interface GenreHoursDatum {
  genreKey: string;
  label: string;
  hours: number;
  gameCount: number;
  sharePercent: number;
  isOther?: boolean;
}

export interface GameGenreHoursSummary {
  items: GenreHoursDatum[];
  totalHours: number;
  totalGamesWithHours: number;
  topGenre: GenreHoursDatum | null;
}

export interface ComputeGameHoursByGenreOptions {
  maxCategories?: number;
  translateGenre?: (genre: string) => string;
  otherLabel?: string;
  unknownLabel?: string;
}

function roundHours(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Computes a clean, human-friendly upper axis bound (multiples of 5, 10, 20, 25, 50, 100...)
 * with gentle headroom for right-aligned bar value labels, matching Apple HIG chart guidelines.
 */
export function computeNiceAxisMax(peak: number): number {
  if (!Number.isFinite(peak) || peak <= 0) return 10;
  const target = peak * 1.15;
  const step =
    target <= 20
      ? 5
      : target <= 60
        ? 10
        : target <= 120
          ? 20
          : target <= 260
            ? 50
            : target <= 600
              ? 100
              : 250;
  return Math.ceil(target / step) * step;
}

/**
 * Pure aggregator that computes total hours played grouped by game genre.
 * Strictly filters to games (never anime), ignores zero/invalid hours,
 * sorts descending by total hours (alphabetical tie-break), and folds any
 * overflow beyond `maxCategories` into a single "Other" bucket.
 */
export function computeGameHoursByGenre(
  allItems: GameItem[],
  options: ComputeGameHoursByGenreOptions = {}
): GameGenreHoursSummary {
  const {
    maxCategories = 7,
    translateGenre,
    otherLabel = 'Other',
    unknownLabel = 'Uncategorized',
  } = options;

  const buckets = new Map<
    string,
    { genreKey: string; label: string; hours: number; gameCount: number }
  >();

  let rawTotalHours = 0;
  let totalGamesWithHours = 0;

  for (const item of allItems) {
    if (getItemMediaType(item) !== 'game') continue;
    const hours =
      typeof item.hoursPlayed === 'number' && Number.isFinite(item.hoursPlayed)
        ? item.hoursPlayed
        : 0;
    if (hours <= 0) continue;

    const rawGenre = item.genre?.trim() || '';
    const label = rawGenre
      ? (translateGenre ? translateGenre(rawGenre) : rawGenre).trim() || unknownLabel
      : unknownLabel;
    const bucketKey = label.toLocaleLowerCase();

    const existing = buckets.get(bucketKey);
    if (existing) {
      existing.hours += hours;
      existing.gameCount += 1;
    } else {
      buckets.set(bucketKey, {
        genreKey: rawGenre || '__unknown__',
        label,
        hours,
        gameCount: 1,
      });
    }

    rawTotalHours += hours;
    totalGamesWithHours += 1;
  }

  const totalHours = roundHours(rawTotalHours);
  if (buckets.size === 0 || totalHours <= 0) {
    return {
      items: [],
      totalHours: 0,
      totalGamesWithHours: 0,
      topGenre: null,
    };
  }

  const sorted = Array.from(buckets.values()).sort(
    (a, b) => b.hours - a.hours || a.label.localeCompare(b.label)
  );

  const safeMax = Math.max(2, Math.floor(maxCategories));
  let finalRaw = sorted;

  if (sorted.length > safeMax) {
    const visible = sorted.slice(0, safeMax - 1);
    const overflow = sorted.slice(safeMax - 1);
    const otherHours = overflow.reduce((sum, entry) => sum + entry.hours, 0);
    const otherGames = overflow.reduce((sum, entry) => sum + entry.gameCount, 0);
    if (otherHours > 0) {
      finalRaw = [
        ...visible,
        {
          genreKey: '__other__',
          label: otherLabel,
          hours: otherHours,
          gameCount: otherGames,
        },
      ];
    }
  }

  const items: GenreHoursDatum[] = finalRaw.map((entry) => {
    const rounded = roundHours(entry.hours);
    return {
      genreKey: entry.genreKey,
      label: entry.label,
      hours: rounded,
      gameCount: entry.gameCount,
      sharePercent: Math.round((entry.hours / rawTotalHours) * 100),
      isOther: entry.genreKey === '__other__',
    };
  });

  return {
    items,
    totalHours,
    totalGamesWithHours,
    topGenre: items[0] ?? null,
  };
}

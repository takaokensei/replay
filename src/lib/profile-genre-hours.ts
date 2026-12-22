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

export interface GenreGameBreakdownItem {
  id: number;
  title: string;
  hours: number;
  platform: string;
  status: GameItem['status'];
}

export interface DetailedGenreHoursDatum extends GenreHoursDatum {
  completedCount: number;
  averageHoursPerGame: number;
  topGame: GenreGameBreakdownItem | null;
  games: GenreGameBreakdownItem[];
}

export interface DetailedGameGenreHoursSummary {
  items: DetailedGenreHoursDatum[];
  totalHours: number;
  totalGamesWithHours: number;
  genreCount: number;
  averageHoursPerGame: number;
  topGenre: DetailedGenreHoursDatum | null;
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
 * Rich aggregator powering the detailed Profile Playtime-by-Genre Recharts
 * analytics view. Strictly filters to games (never anime), ignores zero/invalid
 * hours, computes completed counts, per-genre averages, and top played titles.
 */
export function computeDetailedGenreHours(
  allItems: GameItem[],
  options: ComputeGameHoursByGenreOptions = {}
): DetailedGameGenreHoursSummary {
  const {
    maxCategories = 7,
    translateGenre,
    otherLabel = 'Other',
    unknownLabel = 'Uncategorized',
  } = options;

  const buckets = new Map<
    string,
    {
      genreKey: string;
      label: string;
      hours: number;
      gameCount: number;
      completedCount: number;
      games: GenreGameBreakdownItem[];
    }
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

    const gameEntry: GenreGameBreakdownItem = {
      id: item.id,
      title: item.title,
      hours: roundHours(hours),
      platform: item.platform,
      status: item.status,
    };

    const existing = buckets.get(bucketKey);
    if (existing) {
      existing.hours += hours;
      existing.gameCount += 1;
      if (item.status === 'completed') existing.completedCount += 1;
      existing.games.push(gameEntry);
    } else {
      buckets.set(bucketKey, {
        genreKey: rawGenre || '__unknown__',
        label,
        hours,
        gameCount: 1,
        completedCount: item.status === 'completed' ? 1 : 0,
        games: [gameEntry],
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
      genreCount: 0,
      averageHoursPerGame: 0,
      topGenre: null,
    };
  }

  const genreCount = buckets.size;
  const sorted = Array.from(buckets.values()).sort(
    (a, b) => b.hours - a.hours || a.label.localeCompare(b.label)
  );

  const safeMax = Math.max(2, Math.floor(maxCategories));
  let finalRaw = sorted;

  if (sorted.length > safeMax) {
    const visible = sorted.slice(0, safeMax - 1);
    const overflow = sorted.slice(safeMax - 1);
    const otherHours = overflow.reduce((sum, entry) => sum + entry.hours, 0);
    const otherGamesCount = overflow.reduce(
      (sum, entry) => sum + entry.gameCount,
      0
    );
    const otherCompleted = overflow.reduce(
      (sum, entry) => sum + entry.completedCount,
      0
    );
    const otherGames = overflow.flatMap((entry) => entry.games);
    if (otherHours > 0) {
      finalRaw = [
        ...visible,
        {
          genreKey: '__other__',
          label: otherLabel,
          hours: otherHours,
          gameCount: otherGamesCount,
          completedCount: otherCompleted,
          games: otherGames,
        },
      ];
    }
  }

  const items: DetailedGenreHoursDatum[] = finalRaw.map((entry) => {
    const rounded = roundHours(entry.hours);
    const sortedGames = [...entry.games].sort(
      (a, b) => b.hours - a.hours || a.title.localeCompare(b.title)
    );
    return {
      genreKey: entry.genreKey,
      label: entry.label,
      hours: rounded,
      gameCount: entry.gameCount,
      completedCount: entry.completedCount,
      averageHoursPerGame: roundHours(entry.hours / Math.max(1, entry.gameCount)),
      sharePercent: Math.round((entry.hours / rawTotalHours) * 100),
      isOther: entry.genreKey === '__other__',
      topGame: sortedGames[0] ?? null,
      games: sortedGames,
    };
  });

  return {
    items,
    totalHours,
    totalGamesWithHours,
    genreCount,
    averageHoursPerGame: roundHours(rawTotalHours / Math.max(1, totalGamesWithHours)),
    topGenre: items[0] ?? null,
  };
}

/**
 * Pure aggregator that computes total hours played grouped by game genre.
 * Preserves the exact lightweight contract for summary consumers and tests.
 */
export function computeGameHoursByGenre(
  allItems: GameItem[],
  options: ComputeGameHoursByGenreOptions = {}
): GameGenreHoursSummary {
  const detailed = computeDetailedGenreHours(allItems, options);
  if (detailed.items.length === 0) {
    return {
      items: [],
      totalHours: 0,
      totalGamesWithHours: 0,
      topGenre: null,
    };
  }

  const items: GenreHoursDatum[] = detailed.items.map((item) => ({
    genreKey: item.genreKey,
    label: item.label,
    hours: item.hours,
    gameCount: item.gameCount,
    sharePercent: item.sharePercent,
    isOther: item.isOther,
  }));

  return {
    items,
    totalHours: detailed.totalHours,
    totalGamesWithHours: detailed.totalGamesWithHours,
    topGenre: items[0] ?? null,
  };
}

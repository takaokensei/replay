import {
  getItemMediaType,
  type GameFormInput,
  type GameItem,
  type GameStatus,
} from '@/src/lib/games-logic';

export const MAX_EPISODE_COUNT = 99999;
export const DEFAULT_ANIME_EPISODE_MINUTES = 24;

export interface EpisodeProgressUpdateResult {
  changed: boolean;
  previousValue: number;
  nextValue: number;
  delta: number;
  totalEpisodes: number | null;
  previousStatus: GameStatus;
  nextStatus: GameStatus;
  completedNow: boolean;
  reopenedNow: boolean;
  patch: Partial<GameFormInput>;
  undoPatch: Partial<GameFormInput>;
}

export interface EpisodeProgressMeta {
  watched: number;
  total: number | null;
  nextEpisode: number;
  remaining: number | null;
  ratio: number;
  percent: number;
  canIncrement: boolean;
  canDecrement: boolean;
  isCompleted: boolean;
  shiftStep: number;
  quickDeltas: number[];
  remainingMinutes: number | null;
}

/**
 * Computes a safe, clamped episode count update with automatic status
 * transitions and an exact reversible undoPatch.
 */
export function computeEpisodeTargetUpdate(
  item: GameItem,
  rawTargetEpisodes: number
): EpisodeProgressUpdateResult {
  const mediaType = getItemMediaType(item);
  const previousStatus = item.status;
  const previousValue = Math.max(0, Math.round(item.episodesWatched ?? 0));
  const totalEpisodes =
    typeof item.totalEpisodes === 'number' &&
    Number.isFinite(item.totalEpisodes) &&
    item.totalEpisodes > 0
      ? Math.round(item.totalEpisodes)
      : null;

  if (mediaType !== 'anime' || !Number.isFinite(rawTargetEpisodes)) {
    return {
      changed: false,
      previousValue,
      nextValue: previousValue,
      delta: 0,
      totalEpisodes,
      previousStatus,
      nextStatus: previousStatus,
      completedNow: false,
      reopenedNow: false,
      patch: {},
      undoPatch: {},
    };
  }

  const upperBound = totalEpisodes ?? MAX_EPISODE_COUNT;
  const nextValue = Math.max(0, Math.min(upperBound, Math.round(rawTargetEpisodes)));
  const delta = nextValue - previousValue;

  let nextStatus: GameStatus = previousStatus;
  if (totalEpisodes !== null && nextValue >= totalEpisodes) {
    nextStatus = 'completed';
  } else if (previousStatus === 'completed' && nextValue < upperBound) {
    nextStatus = 'playing';
  } else if (
    nextValue > previousValue &&
    (previousStatus === 'wishlist' || previousStatus === 'paused')
  ) {
    nextStatus = 'playing';
  }

  const changed = nextValue !== previousValue || nextStatus !== previousStatus;
  if (!changed) {
    return {
      changed: false,
      previousValue,
      nextValue: previousValue,
      delta: 0,
      totalEpisodes,
      previousStatus,
      nextStatus: previousStatus,
      completedNow: false,
      reopenedNow: false,
      patch: {},
      undoPatch: {},
    };
  }

  const completedNow =
    nextStatus === 'completed' && previousStatus !== 'completed';
  const reopenedNow =
    previousStatus === 'completed' && nextStatus === 'playing';

  const patch: Partial<GameFormInput> = { episodesWatched: nextValue };
  const undoPatch: Partial<GameFormInput> = { episodesWatched: previousValue };

  if (nextStatus !== previousStatus) {
    patch.status = nextStatus;
    undoPatch.status = previousStatus;
  }

  return {
    changed: true,
    previousValue,
    nextValue,
    delta,
    totalEpisodes,
    previousStatus,
    nextStatus,
    completedNow,
    reopenedNow,
    patch,
    undoPatch,
  };
}

/**
 * Computes a relative delta step (+1, -1, +5, etc.) using computeEpisodeTargetUpdate.
 */
export function computeEpisodeDeltaUpdate(
  item: GameItem,
  delta: number
): EpisodeProgressUpdateResult {
  const current = Math.max(0, Math.round(item.episodesWatched ?? 0));
  return computeEpisodeTargetUpdate(item, current + delta);
}

/**
 * Derives Apple HIG determinate progress metrics, smart batch jumps,
 * Shift-click step sizing (macOS stepper convention), and estimated time remaining.
 */
export function getEpisodeProgressMeta(item: GameItem): EpisodeProgressMeta {
  const watched = Math.max(0, Math.round(item.episodesWatched ?? 0));
  const total =
    typeof item.totalEpisodes === 'number' &&
    Number.isFinite(item.totalEpisodes) &&
    item.totalEpisodes > 0
      ? Math.round(item.totalEpisodes)
      : null;

  const remaining = total !== null ? Math.max(0, total - watched) : null;
  const ratio = total !== null ? Math.max(0, Math.min(1, watched / total)) : 0;
  const percent = total !== null ? Math.round(ratio * 100) : 0;
  const isCompleted =
    (total !== null && watched >= total) || item.status === 'completed';
  const canIncrement = total === null ? watched < MAX_EPISODE_COUNT : watched < total;
  const canDecrement = watched > 0;
  const nextEpisode = total !== null ? Math.min(total, watched + 1) : watched + 1;

  // Apple HIG steppers.md: Shift-click jumps faster for wide ranges
  const shiftStep =
    total !== null && total >= 100
      ? 10
      : total === null && watched >= 100
        ? 10
        : 5;

  const candidateDeltas =
    total !== null && total >= 100
      ? [3, 5, 10]
      : [2, 3, 5];

  const quickDeltas = candidateDeltas.filter((d) => {
    if (remaining === null) return true;
    // Don't offer a delta chip that equals or exceeds completing the series,
    // since the dedicated "Complete" action covers the finale cleanly.
    return d < remaining;
  });

  const remainingMinutes =
    remaining !== null && remaining > 0
      ? remaining * DEFAULT_ANIME_EPISODE_MINUTES
      : null;

  return {
    watched,
    total,
    nextEpisode,
    remaining,
    ratio,
    percent,
    canIncrement,
    canDecrement,
    isCompleted,
    shiftStep,
    quickDeltas,
    remainingMinutes,
  };
}

/**
 * Formats estimated remaining anime watch time cleanly with tabular-friendly units.
 */
export function formatRemainingDuration(
  minutes: number | null,
  locale: string
): string | null {
  if (minutes === null || !Number.isFinite(minutes) || minutes <= 0) {
    return null;
  }
  const totalMins = Math.round(minutes);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;

  if (locale === 'ja') {
    if (hours <= 0) return `約${mins}分`;
    if (mins === 0) return `約${hours}時間`;
    return `約${hours}時間${mins}分`;
  }
  if (hours <= 0) return `~${mins} min`;
  if (mins === 0) return `~${hours}h`;
  return `~${hours}h ${mins}m`;
}

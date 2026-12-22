import {
  getItemMediaType,
  type GameFormInput,
  type GameItem,
} from '@/src/lib/games-logic';
import {
  resolveVerifiedCompletionDate,
  type CompletionDateMap,
} from '@/src/lib/completion-dates';
import type { AppLocale } from '@/src/lib/i18n';
import type { StorageLike } from '@/src/lib/player-prefs';

export interface AnnualGoals {
  year: number;
  animeTarget: number;
  gamesTarget: number;
}

export interface MonthlyCompletionPoint {
  monthIndex: number; // 0..11
  anime: number;
  games: number;
  total: number;
}

export interface AnnualGoalStats {
  year: number;
  animeCompleted: number;
  gamesCompleted: number;
  animeTarget: number;
  gamesTarget: number;
  animePct: number;
  gamesPct: number;
  months: MonthlyCompletionPoint[];
  maxMonthTotal: number;
  undatedCompletedAnimeCount: number;
  availableYears: number[];
}

const GOALS_STORAGE_PREFIX = 'replay:annual-goals:v1:';

function getStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function getDefaultAnnualGoals(year: number = new Date().getFullYear()): AnnualGoals {
  return {
    year,
    animeTarget: 24,
    gamesTarget: 12,
  };
}

export function loadAnnualGoals(
  profileId: string,
  year: number = new Date().getFullYear(),
  storage?: StorageLike | null
): AnnualGoals {
  const defaults = getDefaultAnnualGoals(year);
  const store = getStorage(storage);
  if (!store || !profileId) return defaults;
  try {
    const raw = store.getItem(`${GOALS_STORAGE_PREFIX}${profileId}:${year}`);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<AnnualGoals>;
    const animeTarget =
      typeof parsed.animeTarget === 'number' &&
      Number.isFinite(parsed.animeTarget) &&
      parsed.animeTarget >= 1 &&
      parsed.animeTarget <= 500
        ? Math.round(parsed.animeTarget)
        : defaults.animeTarget;
    const gamesTarget =
      typeof parsed.gamesTarget === 'number' &&
      Number.isFinite(parsed.gamesTarget) &&
      parsed.gamesTarget >= 1 &&
      parsed.gamesTarget <= 500
        ? Math.round(parsed.gamesTarget)
        : defaults.gamesTarget;
    return { year, animeTarget, gamesTarget };
  } catch {
    return defaults;
  }
}

export function saveAnnualGoals(
  profileId: string,
  goals: AnnualGoals,
  storage?: StorageLike | null
): void {
  const store = getStorage(storage);
  if (!store || !profileId) return;
  try {
    store.setItem(
      `${GOALS_STORAGE_PREFIX}${profileId}:${goals.year}`,
      JSON.stringify({
        year: goals.year,
        animeTarget: Math.max(1, Math.min(500, Math.round(goals.animeTarget))),
        gamesTarget: Math.max(1, Math.min(500, Math.round(goals.gamesTarget))),
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Computes yearly completed anime & games + 12-month completion timeline
 * based on each completed item's `updatedAt` (falling back to `createdAt`).
 */
export function computeAnnualGoalStats(
  items: GameItem[],
  goals: AnnualGoals,
  completionDates: Readonly<CompletionDateMap> = {}
): AnnualGoalStats {
  const months: MonthlyCompletionPoint[] = Array.from({ length: 12 }, (_, idx) => ({
    monthIndex: idx,
    anime: 0,
    games: 0,
    total: 0,
  }));

  let animeCompleted = 0;
  let gamesCompleted = 0;
  let undatedCompletedAnimeCount = 0;
  const yearsSet = new Set<number>([new Date().getFullYear(), goals.year]);

  for (const item of items) {
    if (item.status !== 'completed') continue;
    const mediaType = getItemMediaType(item);
    const verifiedDate = resolveVerifiedCompletionDate(item, completionDates);
    if (!verifiedDate) {
      if (mediaType === 'anime') {
        undatedCompletedAnimeCount += 1;
      }
      continue;
    }

    const year = Number(verifiedDate.slice(0, 4));
    const monthIdx = Number(verifiedDate.slice(5, 7)) - 1;
    if (!Number.isInteger(year) || monthIdx < 0 || monthIdx > 11) continue;

    yearsSet.add(year);
    if (year !== goals.year) continue;

    if (mediaType === 'anime') {
      animeCompleted += 1;
      months[monthIdx].anime += 1;
    } else {
      gamesCompleted += 1;
      months[monthIdx].games += 1;
    }
    months[monthIdx].total += 1;
  }

  const maxMonthTotal = months.reduce((max, m) => Math.max(max, m.total), 0);
  const availableYears = Array.from(yearsSet).sort((a, b) => b - a);

  return {
    year: goals.year,
    animeCompleted,
    gamesCompleted,
    animeTarget: goals.animeTarget,
    gamesTarget: goals.gamesTarget,
    animePct: Math.min(
      100,
      Math.round((animeCompleted / Math.max(1, goals.animeTarget)) * 100)
    ),
    gamesPct: Math.min(
      100,
      Math.round((gamesCompleted / Math.max(1, goals.gamesTarget)) * 100)
    ),
    months,
    maxMonthTotal,
    undatedCompletedAnimeCount,
    availableYears,
  };
}

/**
 * Finder / Apple Photos Shift+Click range selection helper.
 */
export function computeShiftSelectRange(
  orderedIds: number[],
  anchorId: number | null,
  targetId: number,
  currentSelected: ReadonlySet<number>
): Set<number> {
  const next = new Set(currentSelected);
  if (anchorId === null) {
    next.add(targetId);
    return next;
  }
  const startIdx = orderedIds.indexOf(anchorId);
  const endIdx = orderedIds.indexOf(targetId);
  if (startIdx === -1 || endIdx === -1) {
    next.add(targetId);
    return next;
  }
  const [from, to] = startIdx <= endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
  for (let i = from; i <= to; i += 1) {
    next.add(orderedIds[i]);
  }
  return next;
}

/**
 * Formats an AniList `nextAiringEpisode` timestamp into a calm Apple-native
 * countdown string (returns null if already aired or invalid).
 */
export function formatNextAiringCountdown(
  airingAtSeconds: number | null | undefined,
  episode: number | null | undefined,
  locale: AppLocale,
  nowMs: number = Date.now()
): string | null {
  if (
    typeof airingAtSeconds !== 'number' ||
    !Number.isFinite(airingAtSeconds) ||
    typeof episode !== 'number' ||
    !Number.isFinite(episode) ||
    episode <= 0
  ) {
    return null;
  }

  const diffSeconds = Math.floor(airingAtSeconds - nowMs / 1000);
  if (diffSeconds <= 0) return null;

  const days = Math.floor(diffSeconds / 86400);
  const hours = Math.floor((diffSeconds % 86400) / 3600);
  const minutes = Math.max(1, Math.floor((diffSeconds % 3600) / 60));

  let durationStr: string;
  if (locale === 'ja') {
    durationStr =
      days > 0
        ? hours > 0
          ? `${days}日 ${hours}時間`
          : `${days}日`
        : hours > 0
          ? `${hours}時間 ${minutes}分`
          : `${minutes}分`;
    return `次話 Ep.${episode} まで ${durationStr}`;
  }

  durationStr =
    days > 0
      ? hours > 0
        ? `${days}d ${hours}h`
        : `${days}d`
      : hours > 0
        ? `${hours}h ${minutes}m`
        : `${minutes}m`;

  if (locale === 'pt-BR') {
    return `Próx. ep ${episode} em ${durationStr}`;
  }
  return `Next ep ${episode} in ${durationStr}`;
}

export interface QuickSyncUpdate {
  id: number;
  patch: Partial<GameFormInput>;
}

export interface QuickSyncPlan {
  updates: QuickSyncUpdate[];
  newItems: GameFormInput[];
  unchangedCount: number;
}

function normalizeSyncTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Computes a non-destructive AniList / MyAnimeList quick-sync plan:
 * - Matches existing items by `externalId` first, then normalized title
 * - Updates ONLY progress (`episodesWatched`, `totalEpisodes`), `status`, and `rating`
 * - NEVER overwrites user-customized `coverUrl`, `notes`, `summary`, `isFavorite`, or `sessions`
 * - Collects genuinely new titles in `newItems`
 */
export function buildNonDestructiveQuickSyncPlan(
  existingItems: GameItem[],
  importedItems: GameFormInput[]
): QuickSyncPlan {
  const byExternalId = new Map<string, GameItem>();
  const byTitle = new Map<string, GameItem>();

  for (const item of existingItems) {
    if (getItemMediaType(item) !== 'anime') continue;
    if (item.externalId?.trim()) {
      byExternalId.set(item.externalId.trim().toLowerCase(), item);
    }
    const norm = normalizeSyncTitle(item.title);
    if (norm) byTitle.set(norm, item);
  }

  const updates: QuickSyncUpdate[] = [];
  const newItems: GameFormInput[] = [];
  let unchangedCount = 0;

  for (const incoming of importedItems) {
    const extKey = incoming.externalId?.trim().toLowerCase();
    const titleKey = normalizeSyncTitle(incoming.title);
    const match =
      (extKey ? byExternalId.get(extKey) : undefined) ??
      (titleKey ? byTitle.get(titleKey) : undefined);

    if (!match) {
      newItems.push(incoming);
      continue;
    }

    const patch: Partial<GameFormInput> = {};
    if (
      typeof incoming.episodesWatched === 'number' &&
      incoming.episodesWatched !== (match.episodesWatched ?? 0)
    ) {
      patch.episodesWatched = incoming.episodesWatched;
    }
    if (
      typeof incoming.totalEpisodes === 'number' &&
      incoming.totalEpisodes > 0 &&
      incoming.totalEpisodes !== (match.totalEpisodes ?? null)
    ) {
      patch.totalEpisodes = incoming.totalEpisodes;
    }
    if (incoming.status && incoming.status !== match.status) {
      patch.status = incoming.status;
    }
    if (
      typeof incoming.rating === 'number' &&
      incoming.rating > 0 &&
      incoming.rating !== match.rating
    ) {
      patch.rating = incoming.rating;
    }

    if (Object.keys(patch).length > 0) {
      updates.push({ id: match.id, patch });
    } else {
      unchangedCount += 1;
    }
  }

  return { updates, newItems, unchangedCount };
}

/**
 * Resolves the Quick Sync username for the active profile so switching from a
 * profile with a linked MAL username to one without a username never bleeds
 * the previous profile's username into the new profile.
 */
export function resolveQuickSyncUsernameForProfile(
  malUsername: string | null | undefined
): string {
  return typeof malUsername === 'string' ? malUsername.trim() : '';
}

/**
 * Guards async Quick Sync writes so a slow fetch started on Profile A can
 * never mutate Profile B's library or completion dates after a profile switch.
 */
export function shouldCommitQuickSyncResult(
  requestProfileId: string,
  activeProfileId: string
): boolean {
  return Boolean(requestProfileId && requestProfileId === activeProfileId);
}

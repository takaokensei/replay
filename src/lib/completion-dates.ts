import type { GameItem } from '@/src/lib/games-logic';
import type { StorageLike } from '@/src/lib/player-prefs';

export type CompletionDateMap = Record<string, string>; // key -> YYYY-MM-DD

const STORAGE_PREFIX = 'replay:completion-dates:v1:';
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function getStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function normalizeIsoDate(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1970 || year > 2035 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  return `${match[1]}-${match[2]}-${match[3]}`;
}

export function getCompletionDateKey(
  item: Pick<GameItem, 'id' | 'externalId'>
): string {
  const ext = item.externalId?.trim().toLowerCase();
  if (ext) return ext;
  return `id:${item.id}`;
}

export function loadCompletionDates(
  profileId: string,
  storage?: StorageLike | null
): CompletionDateMap {
  const store = getStorage(storage);
  if (!store || !profileId) return {};
  try {
    const raw = store.getItem(`${STORAGE_PREFIX}${profileId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const clean: CompletionDateMap = {};
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof val === 'string' && ISO_DATE_RE.test(val)) {
        clean[key.toLowerCase()] = val;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function saveCompletionDates(
  profileId: string,
  map: CompletionDateMap,
  storage?: StorageLike | null
): void {
  const store = getStorage(storage);
  if (!store || !profileId) return;
  try {
    store.setItem(`${STORAGE_PREFIX}${profileId}`, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function mergeCompletionDates(
  existing: CompletionDateMap,
  incoming: Record<string, string>
): CompletionDateMap {
  const next: CompletionDateMap = { ...existing };
  for (const [key, value] of Object.entries(incoming)) {
    const normKey = key.trim().toLowerCase();
    const normDate = normalizeIsoDate(value);
    if (normKey && normDate) {
      next[normKey] = normDate;
    }
  }
  return next;
}

export function resolveVerifiedCompletionDate(
  item: GameItem,
  completionDates: Readonly<CompletionDateMap> = {}
): string | null {
  if (item.status !== 'completed') return null;

  const extKey = item.externalId?.trim().toLowerCase();
  if (extKey && completionDates[extKey]) {
    return completionDates[extKey];
  }
  const idKey = `id:${item.id}`;
  if (completionDates[idKey]) {
    return completionDates[idKey];
  }
  if (item.completedAt) {
    const norm = normalizeIsoDate(item.completedAt);
    if (norm) return norm;
  }

  // External bulk-imported anime without verified MAL/AniList finish_date must NOT
  // fabricate a completion date from the local import timestamp.
  const isExternalAnime =
    item.mediaType === 'anime' &&
    Boolean(
      extKey?.startsWith('mal:') ||
        extKey?.startsWith('anilist:') ||
        item.platform.trim().toLowerCase() === 'myanimelist'
    );
  if (isExternalAnime) {
    return null;
  }

  return normalizeIsoDate(item.updatedAt || item.createdAt);
}

const ACTIVITY_STORAGE_PREFIX = 'replay:activity-dates:v1:';

export function loadActivityDates(
  profileId: string,
  storage?: StorageLike | null
): CompletionDateMap {
  const store = getStorage(storage);
  if (!store || !profileId) return {};
  try {
    const raw = store.getItem(`${ACTIVITY_STORAGE_PREFIX}${profileId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const clean: CompletionDateMap = {};
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof val === 'string' && ISO_DATE_RE.test(val)) {
        clean[key.toLowerCase()] = val;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function saveActivityDates(
  profileId: string,
  map: CompletionDateMap,
  storage?: StorageLike | null
): void {
  const store = getStorage(storage);
  if (!store || !profileId) return;
  try {
    store.setItem(`${ACTIVITY_STORAGE_PREFIX}${profileId}`, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function resolveAnimeCardWatchDate(
  item: GameItem,
  completionDates: Readonly<CompletionDateMap> = {},
  activityDates: Readonly<CompletionDateMap> = {}
): { isoDate: string; kind: 'completed' | 'watched' } | null {
  if (item.mediaType !== 'anime') return null;

  const verifiedCompleted = resolveVerifiedCompletionDate(item, completionDates);
  if (verifiedCompleted) {
    return { isoDate: verifiedCompleted, kind: 'completed' };
  }

  const extKey = item.externalId?.trim().toLowerCase();
  const idKey = `id:${item.id}`;
  const activity =
    (extKey ? activityDates[extKey] : undefined) ?? activityDates[idKey];
  if (activity && ((item.episodesWatched ?? 0) > 0 || item.status !== 'wishlist')) {
    return { isoDate: activity, kind: 'watched' };
  }

  // Fallback for locally tracked (non-bulk-imported) anime with watched episodes
  const isExternalAnime = Boolean(
    extKey?.startsWith('mal:') ||
      extKey?.startsWith('anilist:') ||
      item.platform.trim().toLowerCase() === 'myanimelist'
  );
  if (!isExternalAnime && (item.episodesWatched ?? 0) > 0) {
    const localDate = normalizeIsoDate(item.updatedAt || item.createdAt);
    if (localDate) {
      return { isoDate: localDate, kind: 'watched' };
    }
  }

  return null;
}

export type ResolvedAnimeWatchDate = {
  isoDate: string;
  kind: 'completed' | 'watched';
};

/**
 * Precomputes card watch dates for a library slice into a stable Map keyed by item ID
 * so memoized card rows do not allocate fresh objects on unrelated parent re-renders.
 */
export function buildAnimeWatchDatesMap(
  items: readonly GameItem[],
  completionDates: Readonly<CompletionDateMap> = {},
  activityDates: Readonly<CompletionDateMap> = {}
): Map<number, ResolvedAnimeWatchDate> {
  const map = new Map<number, ResolvedAnimeWatchDate>();
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (item.mediaType !== 'anime') continue;
    const resolved = resolveAnimeCardWatchDate(item, completionDates, activityDates);
    if (resolved) {
      map.set(item.id, resolved);
    }
  }
  return map;
}



import {
  GAME_STATUS_LIST,
  getItemMediaType,
  type GameItem,
  type GameStatus,
  type MediaType,
  type SidebarCollection,
} from '@/src/lib/games-logic';
import type { AppLocale } from '@/src/lib/i18n';
import type { StorageLike } from '@/src/lib/player-prefs';

export type SmartListIconId =
  | 'sparkles'
  | 'star'
  | 'clock'
  | 'flame'
  | 'heart'
  | 'filter'
  | 'bookmark'
  | 'trophy';

export const SMART_LIST_ICON_OPTIONS: readonly SmartListIconId[] = [
  'sparkles',
  'star',
  'clock',
  'flame',
  'heart',
  'filter',
  'bookmark',
  'trophy',
] as const;

export interface SmartListRules {
  statuses?: GameStatus[];
  minRating?: number | null;
  favoritesOnly?: boolean;
  unratedOnly?: boolean;
  minHours?: number | null;
  maxHours?: number | null;
  maxEpisodes?: number | null;
  updatedWithinDays?: number | null;
  genre?: string | null;
  platform?: string | null;
  hasNotes?: boolean;
}

export interface SmartList {
  id: string;
  name: string;
  mediaType: MediaType;
  icon: SmartListIconId;
  rules: SmartListRules;
  isBuiltIn?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LibraryDragPayload {
  itemIds: number[];
  mediaType: MediaType;
  primaryTitle: string;
}

export const REPLAY_DRAG_MIME = 'application/x-replay-library-items';

const STORAGE_PREFIX = 'replay:smart-lists:v1:';
const MAX_SMART_LISTS_PER_PROFILE = 24;
const MS_PER_DAY = 86_400_000;

function getStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function normalizeSmartListName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').slice(0, 48);
}

function sanitizePositiveNumber(value: unknown, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value <= 0) return null;
  return Math.min(max, Math.round(value * 10) / 10);
}

export function sanitizeSmartListRules(raw: unknown): SmartListRules {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const rules: SmartListRules = {};

  if (Array.isArray(obj.statuses)) {
    const validStatuses = Array.from(
      new Set(
        obj.statuses.filter((status): status is GameStatus =>
          typeof status === 'string' &&
          (GAME_STATUS_LIST as readonly string[]).includes(status)
        )
      )
    );
    if (validStatuses.length > 0) {
      rules.statuses = validStatuses;
    }
  }

  if (
    typeof obj.minRating === 'number' &&
    Number.isInteger(obj.minRating) &&
    obj.minRating >= 1 &&
    obj.minRating <= 5
  ) {
    rules.minRating = obj.minRating;
  }

  if (obj.favoritesOnly === true) {
    rules.favoritesOnly = true;
  }

  if (obj.unratedOnly === true) {
    rules.unratedOnly = true;
  }

  const minHours = sanitizePositiveNumber(obj.minHours, 5000);
  if (minHours !== null) rules.minHours = minHours;

  const maxHours = sanitizePositiveNumber(obj.maxHours, 5000);
  if (maxHours !== null) rules.maxHours = maxHours;

  const maxEpisodes = sanitizePositiveNumber(obj.maxEpisodes, 2000);
  if (maxEpisodes !== null) rules.maxEpisodes = Math.round(maxEpisodes);

  const updatedWithinDays = sanitizePositiveNumber(obj.updatedWithinDays, 3650);
  if (updatedWithinDays !== null) {
    rules.updatedWithinDays = Math.round(updatedWithinDays);
  }

  if (typeof obj.genre === 'string' && obj.genre.trim().length > 0) {
    rules.genre = obj.genre.trim().slice(0, 48);
  }

  if (typeof obj.platform === 'string' && obj.platform.trim().length > 0) {
    rules.platform = obj.platform.trim().slice(0, 48);
  }

  if (obj.hasNotes === true) {
    rules.hasNotes = true;
  }

  return rules;
}

export function hasAnySmartRule(rules: SmartListRules): boolean {
  return Boolean(
    (rules.statuses && rules.statuses.length > 0) ||
      (rules.minRating && rules.minRating > 0) ||
      rules.favoritesOnly ||
      rules.unratedOnly ||
      (rules.minHours && rules.minHours > 0) ||
      (rules.maxHours && rules.maxHours > 0) ||
      (rules.maxEpisodes && rules.maxEpisodes > 0) ||
      (rules.updatedWithinDays && rules.updatedWithinDays > 0) ||
      rules.genre ||
      rules.platform ||
      rules.hasNotes
  );
}

/**
 * Curated macOS-style built-in Smart Lists for each media library.
 * Evaluated dynamically against live items in memory without polluting user data.
 */
export function getBuiltInSmartLists(
  mediaType: MediaType,
  locale: AppLocale = 'pt-BR'
): SmartList[] {
  const isPt = locale === 'pt-BR';
  const isJa = locale === 'ja';
  const epoch = '2026-01-01T00:00:00.000Z';

  if (mediaType === 'anime') {
    return [
      {
        id: 'smart:anime-top-rated',
        name: isPt ? 'Notas 5★' : isJa ? '★5 評価' : 'Top Rated 5★',
        mediaType: 'anime',
        icon: 'star',
        isBuiltIn: true,
        rules: { minRating: 5 },
        createdAt: epoch,
        updatedAt: epoch,
      },
      {
        id: 'smart:anime-short',
        name: isPt
          ? 'Séries curtas (≤13 ep)'
          : isJa
            ? 'ショート (13話以下)'
            : 'Short Series (≤13 ep)',
        mediaType: 'anime',
        icon: 'clock',
        isBuiltIn: true,
        rules: { maxEpisodes: 13 },
        createdAt: epoch,
        updatedAt: epoch,
      },
      {
        id: 'smart:anime-unrated',
        name: isPt ? 'Sem avaliação' : isJa ? '未評価' : 'Unrated',
        mediaType: 'anime',
        icon: 'bookmark',
        isBuiltIn: true,
        rules: { unratedOnly: true },
        createdAt: epoch,
        updatedAt: epoch,
      },
    ];
  }

  return [
    {
      id: 'smart:top-rated',
      name: isPt ? 'Notas 5★' : isJa ? '★5 評価' : 'Top Rated 5★',
      mediaType: 'game',
      icon: 'star',
      isBuiltIn: true,
      rules: { minRating: 5 },
      createdAt: epoch,
      updatedAt: epoch,
    },
    {
      id: 'smart:quick-backlog',
      name: isPt ? 'Para avançar' : isJa ? '進行・積みの短期' : 'Quick Plays',
      mediaType: 'game',
      icon: 'clock',
      isBuiltIn: true,
      rules: {
        statuses: ['playing', 'wishlist', 'paused'],
        maxHours: 25,
      },
      createdAt: epoch,
      updatedAt: epoch,
    },
    {
      id: 'smart:epic-runs',
      name: isPt
        ? 'Jornadas longas (40h+)'
        : isJa
          ? 'やり込み (40h+)'
          : 'Epic Runs (40h+)',
      mediaType: 'game',
      icon: 'trophy',
      isBuiltIn: true,
      rules: { minHours: 40 },
      createdAt: epoch,
      updatedAt: epoch,
    },
  ];
}

/**
 * Pure deterministic matcher for Smart Lists.
 */
export function matchesSmartList(
  item: GameItem,
  smartList: Pick<SmartList, 'mediaType' | 'rules'>,
  nowMs: number = Date.now()
): boolean {
  if (getItemMediaType(item) !== smartList.mediaType) return false;

  const { rules } = smartList;

  if (rules.statuses && rules.statuses.length > 0) {
    if (!rules.statuses.includes(item.status)) return false;
  }

  if (rules.favoritesOnly && !item.isFavorite) {
    return false;
  }

  if (rules.unratedOnly && item.rating !== null && item.rating > 0) {
    return false;
  }

  if (rules.minRating && rules.minRating > 0) {
    if (item.rating === null || item.rating < rules.minRating) return false;
  }

  if (rules.minHours && rules.minHours > 0) {
    if ((item.hoursPlayed ?? 0) < rules.minHours) return false;
  }

  if (rules.maxHours && rules.maxHours > 0) {
    if ((item.hoursPlayed ?? 0) > rules.maxHours) return false;
  }

  if (rules.maxEpisodes && rules.maxEpisodes > 0) {
    const total = item.totalEpisodes;
    if (!total || total <= 0 || total > rules.maxEpisodes) return false;
  }

  if (rules.updatedWithinDays && rules.updatedWithinDays > 0) {
    const updatedMs = new Date(item.updatedAt).getTime();
    if (!Number.isFinite(updatedMs)) return false;
    const cutoffMs = nowMs - rules.updatedWithinDays * MS_PER_DAY;
    if (updatedMs < cutoffMs) return false;
  }

  if (rules.genre) {
    if (item.genre.trim().toLowerCase() !== rules.genre.trim().toLowerCase()) {
      return false;
    }
  }

  if (rules.platform) {
    if (
      item.platform.trim().toLowerCase() !== rules.platform.trim().toLowerCase()
    ) {
      return false;
    }
  }

  if (rules.hasNotes) {
    if (!item.notes || item.notes.trim().length === 0) return false;
  }

  return true;
}

export function evaluateSmartList(
  items: readonly GameItem[],
  smartList: Pick<SmartList, 'mediaType' | 'rules'>,
  nowMs: number = Date.now()
): GameItem[] {
  return items.filter((item) => matchesSmartList(item, smartList, nowMs));
}

/**
 * Generates a calm editorial rule summary string (separated by middots `·`, zero pills).
 */
export function describeSmartListRules(
  rules: SmartListRules,
  locale: AppLocale = 'pt-BR',
  statusLabelMap?: Partial<Record<GameStatus, string>>
): string {
  const isPt = locale === 'pt-BR';
  const isJa = locale === 'ja';
  const parts: string[] = [];

  if (rules.favoritesOnly) {
    parts.push(isPt ? 'Favoritos' : isJa ? 'お気に入り' : 'Favorites');
  }

  if (rules.statuses && rules.statuses.length > 0) {
    const names = rules.statuses.map((st) => statusLabelMap?.[st] ?? st);
    parts.push(names.join(', '));
  }

  if (rules.minRating && rules.minRating > 0) {
    parts.push(
      rules.minRating === 5 ? '5★' : `${rules.minRating}★+`
    );
  }

  if (rules.unratedOnly) {
    parts.push(isPt ? 'Sem nota' : isJa ? '未評価' : 'Unrated');
  }

  if (rules.minHours && rules.minHours > 0) {
    parts.push(`≥ ${rules.minHours} h`);
  }

  if (rules.maxHours && rules.maxHours > 0) {
    parts.push(`≤ ${rules.maxHours} h`);
  }

  if (rules.maxEpisodes && rules.maxEpisodes > 0) {
    parts.push(
      isJa ? `≤ ${rules.maxEpisodes}話` : `≤ ${rules.maxEpisodes} ep`
    );
  }

  if (rules.updatedWithinDays && rules.updatedWithinDays > 0) {
    parts.push(
      isPt
        ? `Últimos ${rules.updatedWithinDays}d`
        : isJa
          ? `直近${rules.updatedWithinDays}日`
          : `Last ${rules.updatedWithinDays}d`
    );
  }

  if (rules.platform) {
    parts.push(rules.platform);
  }

  if (rules.genre) {
    parts.push(rules.genre);
  }

  if (rules.hasNotes) {
    parts.push(isPt ? 'Com notas' : isJa ? 'メモあり' : 'With notes');
  }

  if (parts.length === 0) {
    return isPt
      ? 'Todos os títulos'
      : isJa
        ? 'すべてのタイトル'
        : 'All titles';
  }

  return parts.join(' · ');
}

export function loadSmartLists(
  profileId: string,
  storage?: StorageLike | null
): SmartList[] {
  const store = getStorage(storage);
  if (!store || !profileId) return [];
  try {
    const raw = store.getItem(`${STORAGE_PREFIX}${profileId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is Record<string, unknown> =>
          Boolean(entry) &&
          typeof entry === 'object' &&
          typeof (entry as Record<string, unknown>).id === 'string' &&
          typeof (entry as Record<string, unknown>).name === 'string' &&
          ((entry as Record<string, unknown>).mediaType === 'game' ||
            (entry as Record<string, unknown>).mediaType === 'anime')
      )
      .map((entry) => {
        const icon: SmartListIconId = SMART_LIST_ICON_OPTIONS.includes(
          entry.icon as SmartListIconId
        )
          ? (entry.icon as SmartListIconId)
          : 'sparkles';
        return {
          id: String(entry.id),
          name: normalizeSmartListName(String(entry.name)) || 'Smart List',
          mediaType: entry.mediaType as MediaType,
          icon,
          rules: sanitizeSmartListRules(entry.rules),
          isBuiltIn: false,
          createdAt:
            typeof entry.createdAt === 'string'
              ? entry.createdAt
              : new Date().toISOString(),
          updatedAt:
            typeof entry.updatedAt === 'string'
              ? entry.updatedAt
              : new Date().toISOString(),
        };
      })
      .slice(0, MAX_SMART_LISTS_PER_PROFILE);
  } catch {
    return [];
  }
}

export function saveSmartLists(
  profileId: string,
  lists: SmartList[],
  storage?: StorageLike | null
): void {
  const store = getStorage(storage);
  if (!store || !profileId) return;
  try {
    const customOnly = lists
      .filter((item) => !item.isBuiltIn)
      .slice(0, MAX_SMART_LISTS_PER_PROFILE);
    store.setItem(`${STORAGE_PREFIX}${profileId}`, JSON.stringify(customOnly));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function createSmartList(
  lists: SmartList[],
  params: {
    name: string;
    mediaType: MediaType;
    icon?: SmartListIconId;
    rules: SmartListRules;
  },
  nowIso: string = new Date().toISOString()
): { lists: SmartList[]; created: SmartList | null } {
  const cleanName = normalizeSmartListName(params.name);
  if (!cleanName || lists.length >= MAX_SMART_LISTS_PER_PROFILE) {
    return { lists, created: null };
  }

  const created: SmartList = {
    id: `smart_custom_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    name: cleanName,
    mediaType: params.mediaType,
    icon: params.icon ?? 'sparkles',
    rules: sanitizeSmartListRules(params.rules),
    isBuiltIn: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  return {
    lists: [...lists, created],
    created,
  };
}

export function updateSmartList(
  lists: SmartList[],
  smartListId: string,
  patch: {
    name?: string;
    icon?: SmartListIconId;
    rules?: SmartListRules;
  },
  nowIso: string = new Date().toISOString()
): SmartList[] {
  return lists.map((list) => {
    if (list.id !== smartListId || list.isBuiltIn) return list;
    const nextName =
      patch.name !== undefined
        ? normalizeSmartListName(patch.name) || list.name
        : list.name;
    return {
      ...list,
      name: nextName,
      icon: patch.icon ?? list.icon,
      rules:
        patch.rules !== undefined
          ? sanitizeSmartListRules(patch.rules)
          : list.rules,
      updatedAt: nowIso,
    };
  });
}

export function deleteSmartList(
  lists: SmartList[],
  smartListId: string
): SmartList[] {
  return lists.filter((list) => list.id !== smartListId);
}

/**
 * Pure Drag & Drop payload serialization / parsing for Finder-style drops onto Sidebar items.
 */
export function serializeLibraryDragPayload(
  payload: LibraryDragPayload
): string {
  const cleanIds = Array.from(
    new Set(
      payload.itemIds.filter((id) => Number.isInteger(id) && id > 0)
    )
  );
  return JSON.stringify({
    itemIds: cleanIds,
    mediaType: payload.mediaType,
    primaryTitle: payload.primaryTitle.slice(0, 80),
  });
}

export function parseLibraryDragPayload(
  raw: string | null | undefined
): LibraryDragPayload | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const mediaType = (parsed as Record<string, unknown>).mediaType;
    if (mediaType !== 'game' && mediaType !== 'anime') return null;
    const rawIds = (parsed as Record<string, unknown>).itemIds;
    if (!Array.isArray(rawIds)) return null;
    const itemIds = Array.from(
      new Set(
        rawIds.filter(
          (id): id is number =>
            typeof id === 'number' && Number.isInteger(id) && id > 0
        )
      )
    );
    if (itemIds.length === 0) return null;
    const primaryTitle =
      typeof (parsed as Record<string, unknown>).primaryTitle === 'string'
        ? String((parsed as Record<string, unknown>).primaryTitle).slice(0, 80)
        : '';
    return { itemIds, mediaType, primaryTitle };
  } catch {
    return null;
  }
}

export function isSidebarCollectionDroppable(
  collection: SidebarCollection
): boolean {
  return (
    collection === 'favorites' ||
    collection === 'playing' ||
    collection === 'completed' ||
    collection === 'wishlist' ||
    collection === 'paused' ||
    collection === 'dropped'
  );
}

import {
  getItemMediaType,
  type GameItem,
  type MediaType,
} from './games-logic.ts';
import type { StorageLike } from './player-prefs.ts';
import { shouldDefaultUiSoundsEnabled } from './api.ts';

export const GRID_DENSITY_OPTIONS = [
  'compact',
  'comfortable',
  'spacious',
] as const;
export type GridDensity = (typeof GRID_DENSITY_OPTIONS)[number];

export interface UiPreferences {
  gridDensity: GridDensity;
  showContinueShelf: boolean;
  enableQuickLook: boolean;
  soundEffectsEnabled: boolean;
}

export const DEFAULT_UI_PREFERENCES: UiPreferences = {
  gridDensity: 'comfortable',
  showContinueShelf: true,
  enableQuickLook: true,
  soundEffectsEnabled: false,
};

export function getDefaultUiPreferences(
  platformOpts?: Parameters<typeof shouldDefaultUiSoundsEnabled>[0]
): UiPreferences {
  return {
    ...DEFAULT_UI_PREFERENCES,
    soundEffectsEnabled: shouldDefaultUiSoundsEnabled(platformOpts),
  };
}

const UI_PREFS_STORAGE_KEY = 'replay:ui-prefs:v1';

function getBrowserStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function getUiPrefsKey(profileId?: string): string {
  const clean = profileId?.trim();
  if (!clean || clean === 'profile-default') return UI_PREFS_STORAGE_KEY;
  return `${UI_PREFS_STORAGE_KEY}:${clean}`;
}

export function sanitizeUiPreferences(
  raw: unknown,
  fallbackDefaults: UiPreferences = getDefaultUiPreferences()
): UiPreferences {
  if (!raw || typeof raw !== 'object') {
    return { ...fallbackDefaults };
  }
  const obj = raw as Record<string, unknown>;
  const rawDensity =
    typeof obj.gridDensity === 'string' ? obj.gridDensity : '';
  const gridDensity = (GRID_DENSITY_OPTIONS as readonly string[]).includes(
    rawDensity
  )
    ? (rawDensity as GridDensity)
    : fallbackDefaults.gridDensity;

  return {
    gridDensity,
    showContinueShelf:
      typeof obj.showContinueShelf === 'boolean'
        ? obj.showContinueShelf
        : fallbackDefaults.showContinueShelf,
    enableQuickLook:
      typeof obj.enableQuickLook === 'boolean'
        ? obj.enableQuickLook
        : fallbackDefaults.enableQuickLook,
    soundEffectsEnabled:
      typeof obj.soundEffectsEnabled === 'boolean'
        ? obj.soundEffectsEnabled
        : fallbackDefaults.soundEffectsEnabled,
  };
}

export function loadUiPreferences(
  storage?: StorageLike | null,
  profileId?: string
): UiPreferences {
  const defaults = getDefaultUiPreferences();
  const store = getBrowserStorage(storage);
  if (!store) return { ...defaults };
  try {
    const key = getUiPrefsKey(profileId);
    const raw =
      store.getItem(key) ??
      (key !== UI_PREFS_STORAGE_KEY
        ? store.getItem(UI_PREFS_STORAGE_KEY)
        : null);
    if (!raw) return { ...defaults };
    return sanitizeUiPreferences(JSON.parse(raw), defaults);
  } catch {
    return { ...defaults };
  }
}

export function saveUiPreferences(
  patch: Partial<UiPreferences>,
  storage?: StorageLike | null,
  profileId?: string
): UiPreferences {
  const current = loadUiPreferences(storage, profileId);
  const next = sanitizeUiPreferences({ ...current, ...patch });
  const store = getBrowserStorage(storage);
  if (store) {
    try {
      store.setItem(getUiPrefsKey(profileId), JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}

/**
 * Returns calibrated responsive grid column and gap classes for the main
 * poster grid according to the chosen density and sidebar state.
 */
export function getLibraryGridClass(
  density: GridDensity,
  sidebarCollapsed: boolean
): string {
  if (density === 'compact') {
    return sidebarCollapsed
      ? 'grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 gap-x-3.5 gap-y-5 sm:gap-x-4 sm:gap-y-7'
      : 'grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-5 xl:grid-cols-6 gap-x-3.5 gap-y-5 sm:gap-x-4 sm:gap-y-7';
  }
  if (density === 'spacious') {
    return sidebarCollapsed
      ? 'grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-x-5 gap-y-8 sm:gap-x-7 sm:gap-y-10'
      : 'grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4 gap-x-5 gap-y-8 sm:gap-x-7 sm:gap-y-10';
  }
  return sidebarCollapsed
    ? 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-x-4 gap-y-7 sm:gap-x-6 sm:gap-y-9'
    : 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-x-4 gap-y-7 sm:gap-x-6 sm:gap-y-9';
}

export interface SelectContinueOptions {
  activeSessionGameId?: number | null;
  limit?: number;
}

function toTimestampMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Pure selector for the editorial "Continue" (Up Next) shelf.
 * Includes currently active titles (`status === 'playing'`) for the active media type,
 * hoisting any live play session title to the front and sorting the rest by recent activity.
 */
export function selectContinueItems(
  items: readonly GameItem[],
  mediaType: MediaType,
  options: SelectContinueOptions = {}
): GameItem[] {
  const { activeSessionGameId = null, limit = 6 } = options;
  const safeLimit = Math.max(0, Math.floor(limit));
  if (safeLimit === 0) return [];

  const sameMedia = items.filter((item) => getItemMediaType(item) === mediaType);
  const playing = sameMedia.filter((item) => item.status === 'playing');

  let activeSessionItem: GameItem | null = null;
  if (mediaType === 'game' && activeSessionGameId !== null) {
    activeSessionItem =
      sameMedia.find((item) => item.id === activeSessionGameId) ?? null;
  }

  const ordered = playing
    .filter((item) => !activeSessionItem || item.id !== activeSessionItem.id)
    .sort((a, b) => {
      const timeDiff = toTimestampMs(b.updatedAt) - toTimestampMs(a.updatedAt);
      if (timeDiff !== 0) return timeDiff;
      return b.id - a.id;
    });

  const combined = activeSessionItem ? [activeSessionItem, ...ordered] : ordered;
  return combined.slice(0, safeLimit);
}

/**
 * Resolves the next or previous item inside Finder-style Quick Look.
 */
export function resolveQuickLookNeighbor(
  items: readonly GameItem[],
  currentId: number,
  direction: -1 | 1,
  wrap = false
): GameItem | null {
  if (items.length <= 1) return null;
  const idx = items.findIndex((item) => item.id === currentId);
  if (idx === -1) return null;

  const targetIdx = idx + direction;
  if (targetIdx >= 0 && targetIdx < items.length) {
    return items[targetIdx];
  }
  if (!wrap) return null;
  return items[(targetIdx + items.length) % items.length];
}

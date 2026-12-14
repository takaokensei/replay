import {
  createInitialSeedGames,
  migrateLegacyGameCovers,
  type GameItem,
} from './games-logic.ts';
import type { StorageLike } from './player-prefs.ts';

export const DEFAULT_LIBRARY_PROFILE_ID = 'profile-default';
export const LOCAL_LIBRARY_BASE_KEY = 'replay_personal_library_v1';

const PROFILE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

/**
 * Normalizes a profile identifier to a safe, bounded token suitable for
 * localStorage keys, HTTP headers, and PostgreSQL column values.
 */
export function sanitizeProfileId(profileId?: string | null): string {
  const trimmed = (profileId ?? '').trim();
  if (!trimmed || !PROFILE_ID_PATTERN.test(trimmed)) {
    return DEFAULT_LIBRARY_PROFILE_ID;
  }
  return trimmed;
}

export function isDefaultLibraryProfile(profileId?: string | null): boolean {
  return sanitizeProfileId(profileId) === DEFAULT_LIBRARY_PROFILE_ID;
}

/**
 * Keeps the legacy storage key untouched for `profile-default` so existing
 * libraries load seamlessly, while isolating every additional profile under
 * its own dedicated key.
 */
export function buildLocalLibraryStorageKey(profileId?: string | null): string {
  const safeId = sanitizeProfileId(profileId);
  if (safeId === DEFAULT_LIBRARY_PROFILE_ID) {
    return LOCAL_LIBRARY_BASE_KEY;
  }
  return `${LOCAL_LIBRARY_BASE_KEY}:${safeId}`;
}

/**
 * Builds an isolated scope key for per-account cloud cache and offline
 * mutation queues. Preserves the legacy `uid`-only key for `profile-default`.
 */
export function buildCloudLibraryScopeKey(
  uid: string | null | undefined,
  profileId?: string | null
): string | null {
  const cleanUid = (uid ?? '').trim();
  if (!cleanUid) return null;
  const safeId = sanitizeProfileId(profileId);
  if (safeId === DEFAULT_LIBRARY_PROFILE_ID) {
    return cleanUid;
  }
  return `${cleanUid}:${safeId}`;
}

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Loads the local library for a specific user profile.
 * - `profile-default`: seeds starter items only when no persisted record exists.
 * - Any secondary profile: starts completely empty (`[]`) so new users never
 *   inherit or share another profile's collection.
 */
export function loadLocalLibraryForProfile(
  profileId?: string | null,
  storage?: StorageLike | null
): GameItem[] {
  const safeId = sanitizeProfileId(profileId);
  const store = resolveStorage(storage);
  if (!store) {
    return safeId === DEFAULT_LIBRARY_PROFILE_ID ? createInitialSeedGames() : [];
  }

  try {
    const raw = store.getItem(buildLocalLibraryStorageKey(safeId));
    if (raw === null) {
      return safeId === DEFAULT_LIBRARY_PROFILE_ID
        ? createInitialSeedGames()
        : [];
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      if (parsed.length === 0) return [];
      return migrateLegacyGameCovers(parsed as GameItem[]);
    }
    return safeId === DEFAULT_LIBRARY_PROFILE_ID ? createInitialSeedGames() : [];
  } catch {
    return safeId === DEFAULT_LIBRARY_PROFILE_ID ? createInitialSeedGames() : [];
  }
}

export function saveLocalLibraryForProfile(
  items: GameItem[],
  profileId?: string | null,
  storage?: StorageLike | null
): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    store.setItem(
      buildLocalLibraryStorageKey(profileId),
      JSON.stringify(items)
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function deleteLocalLibraryForProfile(
  profileId: string,
  storage?: StorageLike | null
): void {
  const safeId = sanitizeProfileId(profileId);
  if (safeId === DEFAULT_LIBRARY_PROFILE_ID) return;
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    store.removeItem?.(buildLocalLibraryStorageKey(safeId));
  } catch {
    // Ignore storage errors
  }
}

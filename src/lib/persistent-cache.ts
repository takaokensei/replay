import type { CatalogGameDetails, GameItem } from './games-logic.ts';
import type { StorageLike } from './player-prefs.ts';

const CLOUD_LIBRARY_PREFIX = 'replay:cloud-library-cache:v1:';
const LAST_AUTH_UID_KEY = 'replay:last-auth-uid:v1';
const GAME_DETAILS_STORAGE_KEY = 'replay:game-details-cache:v1';

export const CLOUD_LIBRARY_FRESH_TTL_MS = 10 * 60_000; // 10 minutes without redundant refetch on reload
export const GAME_DETAILS_CACHE_TTL_MS = 24 * 60 * 60_000; // 24 hours across reloads
const MAX_GAME_DETAILS_ENTRIES = 60;

export interface CachedCloudLibrary {
  uid: string;
  games: GameItem[];
  syncedAt: number;
}

interface StoredGameDetailsEntry {
  details: CatalogGameDetails;
  expiresAt: number;
}

const gameDetailsMemory = new Map<string, StoredGameDetailsEntry>();
let gameDetailsHydrated = false;

function getStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function getLastAuthenticatedUid(
  storage?: StorageLike | null
): string | null {
  const store = getStorage(storage);
  if (!store) return null;
  try {
    const uid = store.getItem(LAST_AUTH_UID_KEY)?.trim() ?? '';
    return uid.length > 0 ? uid : null;
  } catch {
    return null;
  }
}

export function setLastAuthenticatedUid(
  uid: string | null,
  storage?: StorageLike | null
): void {
  const store = getStorage(storage);
  if (!store) return;
  try {
    if (uid && uid.trim()) {
      store.setItem(LAST_AUTH_UID_KEY, uid.trim());
    } else {
      store.removeItem?.(LAST_AUTH_UID_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function loadCachedCloudLibrary(
  uid: string | null | undefined,
  storage?: StorageLike | null
): CachedCloudLibrary | null {
  if (!uid || !uid.trim()) return null;
  const store = getStorage(storage);
  if (!store) return null;
  try {
    const raw = store.getItem(`${CLOUD_LIBRARY_PREFIX}${uid.trim()}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedCloudLibrary>;
    if (!Array.isArray(parsed.games) || typeof parsed.syncedAt !== 'number') {
      return null;
    }
    const cleanGames = parsed.games.filter(
      (entry): entry is GameItem =>
        Boolean(
          entry &&
            typeof entry === 'object' &&
            typeof (entry as Partial<GameItem>).title === 'string' &&
            (entry as Partial<GameItem>).title!.trim().length > 0
        )
    );
    return {
      uid: uid.trim(),
      games: cleanGames,
      syncedAt: parsed.syncedAt,
    };
  } catch {
    return null;
  }
}

export function saveCachedCloudLibrary(
  scopeKey: string,
  games: GameItem[],
  storage?: StorageLike | null,
  now = Date.now(),
  authUid?: string | null
): CachedCloudLibrary {
  const cleanGames = Array.isArray(games)
    ? games.filter(
        (entry): entry is GameItem =>
          Boolean(
            entry &&
              typeof entry === 'object' &&
              typeof (entry as Partial<GameItem>).title === 'string' &&
              (entry as Partial<GameItem>).title!.trim().length > 0
          )
      )
    : [];
  const entry: CachedCloudLibrary = {
    uid: scopeKey.trim(),
    games: cleanGames,
    syncedAt: now,
  };
  const store = getStorage(storage);
  if (store && entry.uid) {
    try {
      store.setItem(
        `${CLOUD_LIBRARY_PREFIX}${entry.uid}`,
        JSON.stringify(entry)
      );
      const rootUid = (authUid ?? entry.uid.split(':')[0] ?? '').trim();
      if (rootUid) {
        store.setItem(LAST_AUTH_UID_KEY, rootUid);
      }
    } catch {
      // Ignore quota errors
    }
  }
  return entry;
}

export function deleteCachedCloudLibrary(
  scopeKey: string | null | undefined,
  storage?: StorageLike | null
): void {
  if (!scopeKey || !scopeKey.trim()) return;
  const store = getStorage(storage);
  if (!store) return;
  try {
    store.removeItem?.(`${CLOUD_LIBRARY_PREFIX}${scopeKey.trim()}`);
  } catch {
    // Ignore storage errors
  }
}

export function isCloudLibraryCacheFresh(
  cached: CachedCloudLibrary | null | undefined,
  now = Date.now(),
  ttlMs = CLOUD_LIBRARY_FRESH_TTL_MS
): boolean {
  if (!cached) return false;
  return now - cached.syncedAt < ttlMs;
}

export function normalizeGameDetailsCacheKey(
  appId: number | null | undefined,
  title?: string | null
): string | null {
  if (typeof appId === 'number' && Number.isInteger(appId) && appId > 0) {
    return `steam:${appId}`;
  }
  const cleanTitle = (title ?? '').trim().toLowerCase();
  return cleanTitle.length >= 2 ? `title:${cleanTitle}` : null;
}

function hydrateGameDetailsFromStorage(storage?: StorageLike | null): void {
  if (storage === undefined && gameDetailsHydrated) return;
  const store = getStorage(storage);
  if (storage === undefined) gameDetailsHydrated = true;
  if (!store) return;

  try {
    const raw = store.getItem(GAME_DETAILS_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, StoredGameDetailsEntry>;
    if (!parsed || typeof parsed !== 'object') return;
    const now = Date.now();
    for (const [key, entry] of Object.entries(parsed)) {
      if (
        entry &&
        typeof entry === 'object' &&
        entry.details &&
        typeof entry.expiresAt === 'number' &&
        entry.expiresAt > now
      ) {
        gameDetailsMemory.set(key, entry);
      }
    }
  } catch {
    // Ignore malformed cache
  }
}

function persistGameDetailsToStorage(storage?: StorageLike | null): void {
  const store = getStorage(storage);
  if (!store) return;
  const now = Date.now();
  const payload: Record<string, StoredGameDetailsEntry> = {};
  for (const [key, entry] of gameDetailsMemory.entries()) {
    if (entry.expiresAt > now) {
      payload[key] = entry;
    }
  }
  try {
    store.setItem(GAME_DETAILS_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Trim half on quota pressure
    const entries = Object.entries(payload).slice(-Math.floor(MAX_GAME_DETAILS_ENTRIES / 2));
    try {
      store.setItem(
        GAME_DETAILS_STORAGE_KEY,
        JSON.stringify(Object.fromEntries(entries))
      );
    } catch {
      // Ignore persistent storage errors
    }
  }
}

export function getCachedGameDetails(
  key: string | null | undefined,
  storage?: StorageLike | null
): CatalogGameDetails | null {
  if (!key) return null;
  hydrateGameDetailsFromStorage(storage);
  const entry = gameDetailsMemory.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    gameDetailsMemory.delete(key);
    return null;
  }
  return entry.details;
}

export function setCachedGameDetails(
  key: string,
  details: CatalogGameDetails,
  storage?: StorageLike | null
): void {
  if (!key) return;
  hydrateGameDetailsFromStorage(storage);
  if (
    gameDetailsMemory.size >= MAX_GAME_DETAILS_ENTRIES &&
    !gameDetailsMemory.has(key)
  ) {
    const oldest = gameDetailsMemory.keys().next().value;
    if (oldest) gameDetailsMemory.delete(oldest);
  }
  gameDetailsMemory.set(key, {
    details,
    expiresAt: Date.now() + GAME_DETAILS_CACHE_TTL_MS,
  });
  persistGameDetailsToStorage(storage);
}

export function clearPersistentGameDetailsCache(
  storage?: StorageLike | null
): void {
  gameDetailsMemory.clear();
  gameDetailsHydrated = false;
  const store = getStorage(storage);
  if (store) {
    try {
      store.removeItem?.(GAME_DETAILS_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
}

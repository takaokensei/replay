import { buildApiUrl } from '@/src/lib/api';
import type { AnimeCharacterItem, AnimeDetailsPayload } from '@/src/lib/games-logic';
import type { StorageLike } from '@/src/lib/player-prefs';

const STORAGE_KEY = 'replay:anime-details-cache:v2';
const BANNERS_STORAGE_KEY = 'replay:anime-banners-cache:v1';
const SCORES_STORAGE_KEY = 'replay:anime-mal-scores-cache:v1';
const CHARACTERS_STORAGE_KEY = 'replay:anime-character-details-cache:v1';
const CACHE_TTL_MS = 24 * 60 * 60_000; // 24 hours across page reloads
const BANNERS_TTL_MS = 7 * 24 * 60 * 60_000; // 7 days
const MAX_CACHE_ENTRIES = 80;

interface CacheEntry {
  details: AnimeDetailsPayload;
  expiresAt: number;
}

const detailsCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<string, Promise<AnimeDetailsPayload | null>>();
let storageHydrated = false;

function getStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function hydrateFromStorage(storage?: StorageLike | null): void {
  if (storage === undefined && storageHydrated) return;
  const store = getStorage(storage);
  if (storage === undefined) storageHydrated = true;
  if (!store) return;

  try {
    const raw = store.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, CacheEntry>;
    if (!parsed || typeof parsed !== 'object') return;
    const now = Date.now();
    for (const [malId, entry] of Object.entries(parsed)) {
      if (
        entry &&
        typeof entry === 'object' &&
        entry.details &&
        typeof entry.expiresAt === 'number' &&
        entry.expiresAt > now
      ) {
        detailsCache.set(malId, entry);
      }
    }
  } catch {
    // Ignore malformed cache
  }
}

function persistToStorage(storage?: StorageLike | null): void {
  const store = getStorage(storage);
  if (!store) return;

  const now = Date.now();
  const payload: Record<string, CacheEntry> = {};
  for (const [malId, entry] of detailsCache.entries()) {
    if (entry.expiresAt > now) {
      payload[malId] = entry;
    }
  }

  try {
    store.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Evict oldest half if localStorage quota is tight
    const trimmed = Object.entries(payload).slice(
      -Math.max(12, Math.floor(MAX_CACHE_ENTRIES / 2))
    );
    try {
      store.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(trimmed)));
    } catch {
      // Ignore quota errors
    }
  }
}

export function extractMalIdFromExternalId(
  externalId?: string | null
): string | null {
  if (!externalId) return null;
  const match = externalId.trim().match(/^mal:(\d+)$/);
  return match ? match[1] : null;
}

export function getCachedAnimeDetails(
  malId: string | null | undefined,
  storage?: StorageLike | null
): AnimeDetailsPayload | null {
  if (!malId) return null;
  hydrateFromStorage(storage);
  const entry = detailsCache.get(malId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    detailsCache.delete(malId);
    return null;
  }
  return entry.details;
}

function setCachedAnimeDetails(
  malId: string,
  details: AnimeDetailsPayload,
  storage?: StorageLike | null
): void {
  hydrateFromStorage(storage);
  if (detailsCache.size >= MAX_CACHE_ENTRIES && !detailsCache.has(malId)) {
    const oldestKey = detailsCache.keys().next().value;
    if (oldestKey) detailsCache.delete(oldestKey);
  }
  detailsCache.set(malId, {
    details,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
  persistToStorage(storage);
}

/**
 * Fetches `/api/anime/details/:malId` with persistent client caching and
 * in-flight promise deduplication (so hover-prefetch + click share one request
 * and page reloads render immediately with zero redundant fetches).
 */
export async function fetchAnimeDetailsCached(
  malId: string,
  fetcher: typeof fetch = fetch,
  storage?: StorageLike | null
): Promise<AnimeDetailsPayload | null> {
  const cached = getCachedAnimeDetails(malId, storage);
  if (cached) return cached;

  const existing = inFlightRequests.get(malId);
  if (existing) return existing;

  const request = (async (): Promise<AnimeDetailsPayload | null> => {
    try {
      const res = await fetcher(buildApiUrl(`/api/anime/details/${malId}`));
      if (!res.ok) return null;
      const data = (await res.json()) as { details?: AnimeDetailsPayload };
      if (data.details) {
        setCachedAnimeDetails(malId, data.details, storage);
        return data.details;
      }
      return null;
    } catch {
      return null;
    } finally {
      inFlightRequests.delete(malId);
    }
  })();

  inFlightRequests.set(malId, request);
  return request;
}

/**
 * Warms the client cache silently on hover/focus without blocking UI.
 */
export function prefetchAnimeDetails(malId: string | null | undefined): void {
  if (!malId) return;
  if (getCachedAnimeDetails(malId) || inFlightRequests.has(malId)) return;
  void fetchAnimeDetailsCached(malId);
}

/**
 * Returns wide anime banners already cached locally so they can be reused
 * inside the Profile Wallpaper picker without extra network calls.
 */
export function getAllCachedAnimeBanners(
  storage?: StorageLike | null
): Array<{ malId: string; url: string; label: string }> {
  hydrateFromStorage(storage);
  const now = Date.now();
  const seen = new Set<string>();
  const banners: Array<{ malId: string; url: string; label: string }> = [];

  for (const [malId, entry] of detailsCache.entries()) {
    if (entry.expiresAt <= now) continue;
    const url = entry.details.bannerUrl?.trim();
    if (url && url.startsWith('https://') && !seen.has(url)) {
      seen.add(url);
      banners.push({
        malId,
        url,
        label: entry.details.nativeTitle || `Anime #${malId}`,
      });
    }
  }
  return banners;
}

/**
 * Returns cached alternative/native titles per MAL ID so the Drive folder matcher
 * can link English, Romaji, or Japanese folder names without extra network requests.
 */
export function getCachedAnimeAlternateTitlesMap(
  storage?: StorageLike | null
): Record<string, string[]> {
  hydrateFromStorage(storage);
  const now = Date.now();
  const map: Record<string, string[]> = {};
  for (const [malId, entry] of detailsCache.entries()) {
    if (entry.expiresAt <= now) continue;
    const alts: string[] = [];
    if (entry.details.nativeTitle?.trim()) {
      alts.push(entry.details.nativeTitle.trim());
    }
    if (alts.length > 0) {
      map[malId] = alts;
    }
  }
  return map;
}

export interface CachedAnimeCharacterAvatar {
  id: string;
  name: string;
  imageUrl: string;
  animeTitle: string;
}

/**
 * Returns character portraits already cached locally from opened anime pages
 * so users can pick their favorite anime characters as profile avatars instantly.
 */
export function getAllCachedAnimeCharacters(
  titleByMalId?: ReadonlyMap<string, string>,
  storage?: StorageLike | null
): CachedAnimeCharacterAvatar[] {
  hydrateFromStorage(storage);
  const now = Date.now();
  const seen = new Set<string>();
  const characters: CachedAnimeCharacterAvatar[] = [];

  for (const [malId, entry] of detailsCache.entries()) {
    if (entry.expiresAt <= now) continue;
    const animeTitle =
      titleByMalId?.get(malId) || entry.details.nativeTitle || `Anime #${malId}`;
    for (const char of entry.details.characters ?? []) {
      const url = char.imageUrl?.trim();
      const name = char.name?.trim();
      if (!url || !url.startsWith('https://') || !name) continue;
      const key = `${name.toLowerCase()}::${url}`;
      if (seen.has(key)) continue;
      seen.add(key);
      characters.push({
        id: `cached-char-${malId}-${char.id}`,
        name,
        imageUrl: url,
        animeTitle,
      });
    }
  }
  return characters;
}

export function clearAnimeDetailsCache(storage?: StorageLike | null): void {
  detailsCache.clear();
  inFlightRequests.clear();
  storageHydrated = false;
  bannersHydrated = false;
  bannersCache.clear();
  scoresHydrated = false;
  scoresCache.clear();
  characterDetailsCache.clear();
  const store = getStorage(storage);
  if (store) {
    try {
      store.removeItem?.(STORAGE_KEY);
      store.removeItem?.(BANNERS_STORAGE_KEY);
      store.removeItem?.(SCORES_STORAGE_KEY);
      store.removeItem?.(CHARACTERS_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
}

// --- Batch horizontal 16:9 banners cache (used by Continue Watching shelf) ---
const bannersCache = new Map<string, { url: string | null; expiresAt: number }>();
let bannersHydrated = false;

function hydrateBannersCache(storage?: StorageLike | null): void {
  if (storage === undefined && bannersHydrated) return;
  const store = getStorage(storage);
  if (storage === undefined) bannersHydrated = true;
  if (!store) return;
  try {
    const raw = store.getItem(BANNERS_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, { url: string | null; expiresAt: number }>;
    const now = Date.now();
    for (const [k, v] of Object.entries(parsed ?? {})) {
      if (v && typeof v.expiresAt === 'number' && v.expiresAt > now) {
        bannersCache.set(k, v);
      }
    }
  } catch {
    // Ignore malformed cache
  }
}

function persistBannersCache(storage?: StorageLike | null): void {
  const store = getStorage(storage);
  if (!store) return;
  const now = Date.now();
  const out: Record<string, { url: string | null; expiresAt: number }> = {};
  for (const [k, v] of bannersCache.entries()) {
    if (v.expiresAt > now) out[k] = v;
  }
  try {
    store.setItem(BANNERS_STORAGE_KEY, JSON.stringify(out));
  } catch {
    // Ignore quota errors
  }
}

export function getCachedAnimeBannerMap(storage?: StorageLike | null): Record<string, string> {
  hydrateFromStorage(storage);
  hydrateBannersCache(storage);
  const now = Date.now();
  const result: Record<string, string> = {};
  for (const [malId, entry] of detailsCache.entries()) {
    if (entry.expiresAt > now && entry.details.bannerUrl) {
      result[malId] = entry.details.bannerUrl;
    }
  }
  for (const [malId, entry] of bannersCache.entries()) {
    if (entry.expiresAt > now && entry.url) {
      result[malId] = entry.url;
    }
  }
  return result;
}

export async function fetchAnimeBannersBatch(
  malIds: string[],
  fetcher: typeof fetch = fetch,
  storage?: StorageLike | null
): Promise<Record<string, string>> {
  hydrateFromStorage(storage);
  hydrateBannersCache(storage);
  const now = Date.now();
  const missing: number[] = [];

  for (const rawId of malIds) {
    const num = Number(rawId);
    if (!Number.isInteger(num) || num <= 0) continue;
    const key = String(num);
    const detailHit = detailsCache.get(key);
    if (detailHit && detailHit.expiresAt > now && detailHit.details.bannerUrl) continue;
    const bannerHit = bannersCache.get(key);
    if (bannerHit && bannerHit.expiresAt > now) continue;
    if (!missing.includes(num)) missing.push(num);
  }

  if (missing.length > 0) {
    try {
      const res = await fetcher(buildApiUrl('/api/anime/banners'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ malIds: missing.slice(0, 24) }),
      });
      if (res.ok) {
        const data = (await res.json()) as { banners?: Record<string, string> };
        const returned = data.banners ?? {};
        for (const id of missing.slice(0, 24)) {
          const key = String(id);
          const url = typeof returned[key] === 'string' && returned[key].startsWith('https://')
            ? returned[key]
            : null;
          bannersCache.set(key, {
            url,
            expiresAt: now + (url ? BANNERS_TTL_MS : 30 * 60_000),
          });
        }
        persistBannersCache(storage);
      }
    } catch {
      // Graceful offline fallback
    }
  }

  return getCachedAnimeBannerMap(storage);
}

// --- Exact 2-decimal official MAL scores cache (used by MAL Score & Rating sort) ---
const scoresCache = new Map<string, { score: number; expiresAt: number }>();
let scoresHydrated = false;

function hydrateScoresCache(storage?: StorageLike | null): void {
  if (storage === undefined && scoresHydrated) return;
  const store = getStorage(storage);
  if (storage === undefined) scoresHydrated = true;
  if (!store) return;
  try {
    const raw = store.getItem(SCORES_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, { score: number; expiresAt: number }>;
    const now = Date.now();
    for (const [k, v] of Object.entries(parsed ?? {})) {
      if (v && typeof v.score === 'number' && v.score > 0 && typeof v.expiresAt === 'number' && v.expiresAt > now) {
        scoresCache.set(k, v);
      }
    }
  } catch {
    // Ignore malformed cache
  }
}

function persistScoresCache(storage?: StorageLike | null): void {
  const store = getStorage(storage);
  if (!store) return;
  const now = Date.now();
  const out: Record<string, { score: number; expiresAt: number }> = {};
  for (const [k, v] of scoresCache.entries()) {
    if (v.expiresAt > now) out[k] = v;
  }
  try {
    store.setItem(SCORES_STORAGE_KEY, JSON.stringify(out));
  } catch {
    // Ignore quota errors
  }
}

export function getCachedMalScoresMap(storage?: StorageLike | null): Record<string, number> {
  hydrateFromStorage(storage);
  hydrateScoresCache(storage);
  const now = Date.now();
  const result: Record<string, number> = {};
  for (const [malId, entry] of scoresCache.entries()) {
    if (entry.expiresAt > now) {
      result[malId] = entry.score;
    }
  }
  for (const [malId, entry] of detailsCache.entries()) {
    if (entry.expiresAt > now && typeof entry.details.malScore === 'number' && entry.details.malScore > 0) {
      result[malId] = entry.details.malScore;
    }
  }
  return result;
}

export async function fetchMalScoresBatch(
  params: { username?: string | null; malIds?: string[] },
  fetcher: typeof fetch = fetch,
  storage?: StorageLike | null
): Promise<Record<string, number>> {
  hydrateFromStorage(storage);
  hydrateScoresCache(storage);
  const now = Date.now();
  const existing = getCachedMalScoresMap(storage);
  const requestedIds = (params.malIds ?? [])
    .map((id) => Number(id))
    .filter((n) => Number.isInteger(n) && n > 0 && existing[String(n)] === undefined);
  const cleanUser = params.username?.trim() || '';

  if (requestedIds.length === 0 && !cleanUser) {
    return existing;
  }

  try {
    const res = await fetcher(buildApiUrl('/api/mal/scores'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: cleanUser || undefined,
        malIds: requestedIds.slice(0, 200),
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { scores?: Record<string, number> };
      for (const [malId, val] of Object.entries(data.scores ?? {})) {
        if (typeof val === 'number' && Number.isFinite(val) && val > 0 && val <= 10) {
          scoresCache.set(malId, {
            score: Math.round(val * 100) / 100,
            expiresAt: now + CACHE_TTL_MS,
          });
        }
      }
      persistScoresCache(storage);
    }
  } catch {
    // Graceful offline fallback
  }

  return getCachedMalScoresMap(storage);
}

// --- Full character details cache (used when clicking Favorite Characters in Profile Drawer) ---
export interface ResolvedCharacterPayload {
  character: AnimeCharacterItem;
  animeTitle: string | null;
}

const characterDetailsCache = new Map<string, ResolvedCharacterPayload>();

export async function fetchAnimeCharacterDetailsCached(
  params: { malId?: string | null; name: string },
  fetcher: typeof fetch = fetch
): Promise<ResolvedCharacterPayload | null> {
  const key = `${params.malId || 'name'}:${params.name.trim().toLowerCase()}`;
  const hit = characterDetailsCache.get(key);
  if (hit) return hit;

  try {
    const qs = new URLSearchParams();
    if (params.name.trim()) qs.set('name', params.name.trim());
    if (params.malId?.trim()) qs.set('malId', params.malId.trim());
    const res = await fetcher(buildApiUrl(`/api/anime/character?${qs.toString()}`));
    if (!res.ok) return null;
    const data = (await res.json()) as {
      character?: AnimeCharacterItem;
      animeTitle?: string | null;
    };
    if (!data.character) return null;
    const payload: ResolvedCharacterPayload = {
      character: data.character,
      animeTitle: data.animeTitle ?? null,
    };
    characterDetailsCache.set(key, payload);
    return payload;
  } catch {
    return null;
  }
}

export interface NextAiringInfo {
  airingAt: number;
  episode: number;
}

const airingBatchCache = new Map<string, { info: NextAiringInfo | null; expiresAt: number }>();

export async function fetchAnimeAiringBatch(
  malIds: string[],
  fetcher: typeof fetch = fetch
): Promise<Record<string, NextAiringInfo>> {
  const now = Date.now();
  const result: Record<string, NextAiringInfo> = {};
  const missing: number[] = [];

  for (const rawId of malIds) {
    const num = Number(rawId);
    if (!Number.isInteger(num) || num <= 0) continue;
    const key = String(num);
    const hit = airingBatchCache.get(key);
    if (hit && hit.expiresAt > now) {
      if (hit.info && hit.info.airingAt * 1000 > now) {
        result[key] = hit.info;
      }
    } else if (!missing.includes(num)) {
      missing.push(num);
    }
  }

  if (missing.length > 0) {
    try {
      const res = await fetcher(buildApiUrl('/api/anime/airing'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ malIds: missing.slice(0, 30) }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          airing?: Record<string, NextAiringInfo>;
        };
        const returned = data.airing ?? {};
        for (const id of missing.slice(0, 30)) {
          const key = String(id);
          const info = returned[key] ?? null;
          airingBatchCache.set(key, {
            info,
            expiresAt: now + (info ? 15 * 60_000 : 30 * 60_000),
          });
          if (info && info.airingAt * 1000 > now) {
            result[key] = info;
          }
        }
      }
    } catch {
      // Graceful offline fallback
    }
  }

  return result;
}


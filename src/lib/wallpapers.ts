import type { StorageLike } from './player-prefs.ts';
import { isSafeMediaDataOrHttpUrl } from './profiles.ts';

export type MediaWallpaperSource =
  | 'anilist'
  | 'kitsu'
  | 'wallhaven'
  | 'mal'
  | 'steam'
  | 'microsoft'
  | 'gog'
  | 'custom'
  | 'upload';

export interface MediaWallpaperItem {
  id: string;
  url: string;
  label: string;
  source: MediaWallpaperSource;
  mediaTitle?: string;
  aspect?: 'wide' | 'portrait';
  width?: number | null;
  height?: number | null;
  qualityScore?: number;
  addedAt?: string;
}

export interface WallpaperQualityAssessment {
  score: number;
  tier: 'ultra' | 'hd' | 'standard' | 'low';
  isDesktopSafe: boolean;
  reason?: string;
}

const LOW_RES_URL_PATTERNS = [
  /\/(?:hq|mq|sd)?default\.jpg(?:$|\?)/i,
  /\/r\/\d+x\d+\//i,
  /cdn\.myanimelist\.net\/images\/anime\//i,
  /cdn\.myanimelist\.net\/images\/characters\//i,
  /\/header\.jpg(?:$|\?)/i,
  /\/capsule_/i,
  /[_-]thumb(?:nail)?\./i,
  /\/medium\//i,
  /\/small\//i,
];

const HIGH_RES_URL_PATTERNS = [
  /w\.wallhaven\.cc\/full\//i,
  /media\.kitsu\.(?:app|io)\/anime\/cover_images\/.+\/original/i,
  /s4\.anilist\.co\/file\/anilistcdn\/media\/anime\/banner\//i,
  /\/library_hero\.jpg/i,
  /\/page_bg_generated_v6b\.jpg/i,
  /\/maxresdefault\.jpg(?:$|\?)/i,
  /store-images\.s-microsoft\.com\/image\//i,
  /images\.gog-statics\.com\//i,
];

/**
 * Evaluates a candidate wallpaper URL + optional natural dimensions for crisp
 * full-screen widescreen desktop quality. Rejects portrait posters, YouTube
 * 480x360 letterboxed thumbnails, and tiny MAL/Steam thumbnails.
 */
export function assessWallpaperQuality(
  item: Pick<MediaWallpaperItem, 'url' | 'source' | 'aspect' | 'width' | 'height'>
): WallpaperQualityAssessment {
  const url = (item.url ?? '').trim();
  if (!url) {
    return { score: 0, tier: 'low', isDesktopSafe: false, reason: 'empty' };
  }

  // User uploads & custom wallpapers start trusted unless measured too small
  const isUserOwned = item.source === 'upload' || item.source === 'custom';

  // Hard rejection of known low-res thumbnail URLs
  if (!isUserOwned && LOW_RES_URL_PATTERNS.some((re) => re.test(url))) {
    return {
      score: 10,
      tier: 'low',
      isDesktopSafe: false,
      reason: 'low_res_source',
    };
  }

  // Portrait artwork should never be stretched onto a widescreen desktop background
  if (item.aspect === 'portrait') {
    return {
      score: 18,
      tier: 'low',
      isDesktopSafe: false,
      reason: 'portrait_aspect',
    };
  }

  let score = 58;

  // Measured natural dimensions take highest authority
  const width =
    typeof item.width === 'number' && Number.isFinite(item.width) && item.width > 0
      ? item.width
      : null;
  const height =
    typeof item.height === 'number' && Number.isFinite(item.height) && item.height > 0
      ? item.height
      : null;

  if (width && height) {
    const ratio = width / height;
    if (ratio < 1.32) {
      return {
        score: 15,
        tier: 'low',
        isDesktopSafe: false,
        reason: 'non_widescreen',
      };
    }
    if (width < 880) {
      return {
        score: 20,
        tier: 'low',
        isDesktopSafe: false,
        reason: 'below_hd_width',
      };
    }
    if (width >= 1920 && height >= 1000) {
      score += 36;
    } else if (width >= 1600 && height >= 700) {
      score += 28;
    } else if (width >= 1280 && height >= 680) {
      score += 22;
    } else if (width >= 1200) {
      // Ultra-wide thin banner (e.g. 1900x400) is usable for detail hero,
      // slightly lower than native 16:9 for full-screen desktop wallpaper
      score += ratio > 3.6 ? 8 : 16;
    } else {
      score += 4;
    }

    // Ideal 16:9 / 16:10 / 21:9 desktop framing bonus
    if (ratio >= 1.55 && ratio <= 2.45) {
      score += 10;
    } else if (ratio > 3.8) {
      score -= 10;
    }
  } else {
    // URL & source heuristics when dimensions aren't probed yet
    if (item.source === 'wallhaven') {
      score += 34;
    } else if (item.source === 'kitsu') {
      score += 24;
    } else if (item.source === 'steam') {
      score += /library_hero/i.test(url) ? 28 : 18;
    } else if (item.source === 'microsoft') {
      score += 28;
    } else if (item.source === 'gog') {
      score += 24;
    } else if (item.source === 'anilist') {
      score += /\/banner\//i.test(url) ? 20 : 12;
    } else if (isUserOwned) {
      score += 26;
    }

    if (HIGH_RES_URL_PATTERNS.some((re) => re.test(url))) {
      score += 8;
    }
  }

  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const tier: WallpaperQualityAssessment['tier'] =
    clamped >= 88
      ? 'ultra'
      : clamped >= 72
        ? 'hd'
        : clamped >= 50
          ? 'standard'
          : 'low';

  return {
    score: clamped,
    tier,
    isDesktopSafe: clamped >= 50,
  };
}

export function rankAndFilterWallpapers(
  items: readonly MediaWallpaperItem[],
  options: { desktopOnly?: boolean; minScore?: number } = {}
): MediaWallpaperItem[] {
  const { desktopOnly = true, minScore = 50 } = options;
  const scored = items
    .map((item, idx) => {
      const assessment = assessWallpaperQuality(item);
      return {
        item: {
          ...item,
          qualityScore: item.qualityScore ?? assessment.score,
        },
        assessment,
        idx,
      };
    })
    .filter(({ assessment }) =>
      desktopOnly ? assessment.isDesktopSafe && assessment.score >= minScore : true
    );

  scored.sort((a, b) => {
    const scoreDiff = (b.item.qualityScore ?? b.assessment.score) - (a.item.qualityScore ?? a.assessment.score);
    if (scoreDiff !== 0) return scoreDiff;
    return a.idx - b.idx;
  });

  return scored.map((entry) => entry.item);
}

export interface MediaWallpaperRecord {
  mediaKey: string;
  mediaTitle: string;
  selectedUrl: string | null;
  customItems: MediaWallpaperItem[];
  updatedAt: string;
}

const WALLPAPER_STORE_KEY = 'replay:media-wallpapers:v1';
const WALLPAPER_API_CACHE_KEY = 'replay:anime-wallpapers-api-cache:v3';
const GAME_WALLPAPER_API_CACHE_KEY = 'replay:game-wallpapers-api-cache:v1';
const WALLPAPER_API_TTL_MS = 24 * 60 * 60_000; // 24 hours
const MAX_CUSTOM_PER_ITEM = 16;
const MAX_API_CACHE_ENTRIES = 60;

interface ApiWallpaperCacheEntry {
  items: MediaWallpaperItem[];
  expiresAt: number;
}

function getStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function buildMediaWallpaperKey(params: {
  id: number;
  externalId?: string | null;
}): string {
  const ext = params.externalId?.trim();
  if (ext && /^mal:\d+$/.test(ext)) {
    return ext;
  }
  return `item:${params.id}`;
}

function loadWallpaperStoreMap(
  storage?: StorageLike | null
): Record<string, MediaWallpaperRecord> {
  const store = getStorage(storage);
  if (!store) return {};
  try {
    const raw = store.getItem(WALLPAPER_STORE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, MediaWallpaperRecord>;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed;
  } catch {
    return {};
  }
}

function saveWallpaperStoreMap(
  map: Record<string, MediaWallpaperRecord>,
  storage?: StorageLike | null
): void {
  const store = getStorage(storage);
  if (!store) return;
  try {
    store.setItem(WALLPAPER_STORE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function getMediaWallpaperRecord(
  mediaKey: string,
  storage?: StorageLike | null
): MediaWallpaperRecord | null {
  if (!mediaKey) return null;
  const map = loadWallpaperStoreMap(storage);
  return map[mediaKey] ?? null;
}

export function getSelectedMediaWallpaperUrl(
  mediaKey: string,
  storage?: StorageLike | null
): string | null {
  const record = getMediaWallpaperRecord(mediaKey, storage);
  if (!record?.selectedUrl) return null;
  return isSafeMediaDataOrHttpUrl(record.selectedUrl)
    ? record.selectedUrl
    : null;
}

export function setSelectedMediaWallpaper(
  params: {
    mediaKey: string;
    mediaTitle: string;
    url: string | null;
    label?: string;
    source?: MediaWallpaperSource;
  },
  storage?: StorageLike | null
): MediaWallpaperRecord {
  const map = loadWallpaperStoreMap(storage);
  const existing = map[params.mediaKey];
  const safeUrl =
    params.url && isSafeMediaDataOrHttpUrl(params.url)
      ? params.url.trim()
      : null;

  const customItems = existing?.customItems ? [...existing.customItems] : [];
  if (
    safeUrl &&
    (params.source === 'custom' || params.source === 'upload') &&
    !customItems.some((item) => item.url === safeUrl)
  ) {
    customItems.unshift({
      id: `wp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      url: safeUrl,
      label: params.label?.trim() || params.mediaTitle,
      source: params.source,
      mediaTitle: params.mediaTitle,
      aspect: 'wide',
      addedAt: new Date().toISOString(),
    });
  }

  const nextRecord: MediaWallpaperRecord = {
    mediaKey: params.mediaKey,
    mediaTitle: params.mediaTitle,
    selectedUrl: safeUrl,
    customItems: customItems.slice(0, MAX_CUSTOM_PER_ITEM),
    updatedAt: new Date().toISOString(),
  };

  map[params.mediaKey] = nextRecord;
  saveWallpaperStoreMap(map, storage);
  return nextRecord;
}

export function addCustomMediaWallpaper(
  params: {
    mediaKey: string;
    mediaTitle: string;
    url: string;
    label?: string;
    source?: 'custom' | 'upload';
    selectImmediately?: boolean;
  },
  storage?: StorageLike | null
): MediaWallpaperRecord | null {
  const trimmed = params.url.trim();
  if (!isSafeMediaDataOrHttpUrl(trimmed)) return null;

  const map = loadWallpaperStoreMap(storage);
  const existing = map[params.mediaKey];
  const currentItems = existing?.customItems ? [...existing.customItems] : [];

  if (!currentItems.some((item) => item.url === trimmed)) {
    currentItems.unshift({
      id: `wp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      url: trimmed,
      label: params.label?.trim() || params.mediaTitle,
      source: params.source ?? 'custom',
      mediaTitle: params.mediaTitle,
      aspect: 'wide',
      addedAt: new Date().toISOString(),
    });
  }

  const nextRecord: MediaWallpaperRecord = {
    mediaKey: params.mediaKey,
    mediaTitle: params.mediaTitle,
    selectedUrl:
      params.selectImmediately !== false
        ? trimmed
        : existing?.selectedUrl ?? null,
    customItems: currentItems.slice(0, MAX_CUSTOM_PER_ITEM),
    updatedAt: new Date().toISOString(),
  };

  map[params.mediaKey] = nextRecord;
  saveWallpaperStoreMap(map, storage);
  return nextRecord;
}

export function removeCustomMediaWallpaper(
  mediaKey: string,
  url: string,
  storage?: StorageLike | null
): MediaWallpaperRecord | null {
  const map = loadWallpaperStoreMap(storage);
  const existing = map[mediaKey];
  if (!existing) return null;

  const nextCustom = existing.customItems.filter((item) => item.url !== url);
  const nextRecord: MediaWallpaperRecord = {
    ...existing,
    selectedUrl: existing.selectedUrl === url ? null : existing.selectedUrl,
    customItems: nextCustom,
    updatedAt: new Date().toISOString(),
  };

  map[mediaKey] = nextRecord;
  saveWallpaperStoreMap(map, storage);
  return nextRecord;
}

export function mergeMediaWallpapers(
  lists: Array<readonly MediaWallpaperItem[] | null | undefined>
): MediaWallpaperItem[] {
  const seen = new Set<string>();
  const merged: MediaWallpaperItem[] = [];
  for (const list of lists) {
    if (!list) continue;
    for (const item of list) {
      const cleanUrl = item?.url?.trim();
      if (!cleanUrl || !isSafeMediaDataOrHttpUrl(cleanUrl)) continue;
      if (seen.has(cleanUrl)) continue;
      seen.add(cleanUrl);
      merged.push({
        ...item,
        url: cleanUrl,
      });
    }
  }
  return merged;
}

/**
 * Aggregates high-quality widescreen wallpapers saved across the user's anime/game
 * galleries so they can be cleanly reused inside the Profile Wallpaper picker
 * without blurry thumbnails or stretched portrait covers.
 */
export function collectReusableLibraryWallpapers(
  extraBanners: MediaWallpaperItem[] = [],
  storage?: StorageLike | null
): MediaWallpaperItem[] {
  const map = loadWallpaperStoreMap(storage);
  const fromRecords: MediaWallpaperItem[] = [];

  const sortedRecords = Object.values(map).sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );

  for (const record of sortedRecords) {
    if (record.selectedUrl && isSafeMediaDataOrHttpUrl(record.selectedUrl)) {
      fromRecords.push({
        id: `selected-${record.mediaKey}`,
        url: record.selectedUrl,
        label: record.mediaTitle,
        source: 'custom',
        mediaTitle: record.mediaTitle,
        aspect: 'wide',
      });
    }
    for (const item of record.customItems) {
      fromRecords.push({
        ...item,
        mediaTitle: item.mediaTitle || record.mediaTitle,
      });
    }
  }

  const merged = mergeMediaWallpapers([fromRecords, extraBanners]);
  return rankAndFilterWallpapers(merged, { desktopOnly: true, minScore: 50 }).slice(
    0,
    24
  );
}

export function getCachedAnimeWallpapers(
  malId: string | null | undefined,
  storage?: StorageLike | null
): MediaWallpaperItem[] | null {
  if (!malId) return null;
  const store = getStorage(storage);
  if (!store) return null;
  try {
    const raw = store.getItem(WALLPAPER_API_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, ApiWallpaperCacheEntry>;
    const entry = parsed?.[malId];
    if (!entry || !Array.isArray(entry.items) || entry.expiresAt <= Date.now()) {
      return null;
    }
    return entry.items;
  } catch {
    return null;
  }
}

export function saveCachedAnimeWallpapers(
  malId: string,
  items: MediaWallpaperItem[],
  storage?: StorageLike | null
): void {
  if (!malId) return;
  const store = getStorage(storage);
  if (!store) return;
  try {
    const raw = store.getItem(WALLPAPER_API_CACHE_KEY);
    const parsed = raw
      ? (JSON.parse(raw) as Record<string, ApiWallpaperCacheEntry>)
      : {};
    const now = Date.now();
    const cleaned: Record<string, ApiWallpaperCacheEntry> = {};
    for (const [key, entry] of Object.entries(parsed)) {
      if (entry && entry.expiresAt > now) {
        cleaned[key] = entry;
      }
    }
    cleaned[malId] = {
      items,
      expiresAt: now + WALLPAPER_API_TTL_MS,
    };
    const keys = Object.keys(cleaned);
    if (keys.length > MAX_API_CACHE_ENTRIES) {
      for (const oldKey of keys.slice(0, keys.length - MAX_API_CACHE_ENTRIES)) {
        delete cleaned[oldKey];
      }
    }
    store.setItem(WALLPAPER_API_CACHE_KEY, JSON.stringify(cleaned));
  } catch {
    // Ignore quota errors
  }
}

export function normalizeGameWallpaperCacheKey(
  title: string,
  appId?: number | null
): string {
  const clean = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return `${appId && appId > 0 ? appId : 0}:${clean}`;
}

export function getCachedGameWallpapers(
  cacheKey: string | null | undefined,
  storage?: StorageLike | null
): MediaWallpaperItem[] | null {
  if (!cacheKey) return null;
  const store = getStorage(storage);
  if (!store) return null;
  try {
    const raw = store.getItem(GAME_WALLPAPER_API_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, ApiWallpaperCacheEntry>;
    const entry = parsed?.[cacheKey];
    if (!entry || !Array.isArray(entry.items) || entry.expiresAt <= Date.now()) {
      return null;
    }
    return entry.items;
  } catch {
    return null;
  }
}

export function saveCachedGameWallpapers(
  cacheKey: string,
  items: MediaWallpaperItem[],
  storage?: StorageLike | null
): void {
  if (!cacheKey) return;
  const store = getStorage(storage);
  if (!store) return;
  try {
    const raw = store.getItem(GAME_WALLPAPER_API_CACHE_KEY);
    const parsed = raw
      ? (JSON.parse(raw) as Record<string, ApiWallpaperCacheEntry>)
      : {};
    const now = Date.now();
    const cleaned: Record<string, ApiWallpaperCacheEntry> = {};
    for (const [key, entry] of Object.entries(parsed)) {
      if (entry && entry.expiresAt > now) {
        cleaned[key] = entry;
      }
    }
    cleaned[cacheKey] = {
      items,
      expiresAt: now + WALLPAPER_API_TTL_MS,
    };
    const keys = Object.keys(cleaned);
    if (keys.length > MAX_API_CACHE_ENTRIES) {
      for (const oldKey of keys.slice(0, keys.length - MAX_API_CACHE_ENTRIES)) {
        delete cleaned[oldKey];
      }
    }
    store.setItem(GAME_WALLPAPER_API_CACHE_KEY, JSON.stringify(cleaned));
  } catch {
    // Ignore quota errors
  }
}

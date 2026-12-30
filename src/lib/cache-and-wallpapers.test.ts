import test from 'node:test';
import assert from 'node:assert/strict';
import type { StorageLike } from './player-prefs.ts';
import {
  clearPersistentGameDetailsCache,
  CLOUD_LIBRARY_FRESH_TTL_MS,
  getCachedGameDetails,
  getLastAuthenticatedUid,
  isCloudLibraryCacheFresh,
  loadCachedCloudLibrary,
  normalizeGameDetailsCacheKey,
  saveCachedCloudLibrary,
  setCachedGameDetails,
  setLastAuthenticatedUid,
} from './persistent-cache.ts';
import {
  clearAnimeDetailsCache,
  fetchAnimeDetailsCached,
  getAllCachedAnimeBanners,
  getCachedAnimeDetails,
} from './anime-details-cache.ts';
import {
  addCustomMediaWallpaper,
  assessWallpaperQuality,
  buildMediaWallpaperKey,
  collectReusableLibraryWallpapers,
  getCachedAnimeWallpapers,
  getSelectedMediaWallpaperUrl,
  mergeMediaWallpapers,
  rankAndFilterWallpapers,
  removeCustomMediaWallpaper,
  saveCachedAnimeWallpapers,
  setSelectedMediaWallpaper,
} from './wallpapers.ts';
import {
  buildSampleImportTemplate,
  parseRawImportText,
} from './import-export.ts';
import {
  createInitialSeedGames,
  type AnimeDetailsPayload,
  type CatalogGameDetails,
} from './games-logic.ts';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

test('cloud library persistent cache hydrates across reloads and checks TTL freshness', () => {
  const storage = createMemoryStorage();
  const seed = createInitialSeedGames();
  const t0 = 1_700_000_000_000;

  saveCachedCloudLibrary('user-123', seed, storage, t0);
  assert.equal(getLastAuthenticatedUid(storage), 'user-123');

  const loaded = loadCachedCloudLibrary('user-123', storage);
  assert.ok(loaded);
  assert.equal(loaded.games.length, seed.length);
  assert.equal(isCloudLibraryCacheFresh(loaded, t0 + 60_000), true);
  assert.equal(
    isCloudLibraryCacheFresh(loaded, t0 + CLOUD_LIBRARY_FRESH_TTL_MS + 1),
    false
  );

  setLastAuthenticatedUid(null, storage);
  assert.equal(getLastAuthenticatedUid(storage), null);
});

test('game catalog details cache persists in storage across simulated reloads', () => {
  const storage = createMemoryStorage();
  clearPersistentGameDetailsCache(storage);

  const key = normalizeGameDetailsCacheKey(1245620, 'Elden Ring');
  assert.equal(key, 'steam:1245620');

  const sample: CatalogGameDetails = {
    appId: 1245620,
    title: 'Elden Ring',
    developer: 'FromSoftware',
    publishers: ['Bandai Namco'],
    releaseYear: 2022,
    releaseDate: '2022-02-25',
    genre: 'RPG',
    summary: 'Action RPG.',
    coverUrl: 'https://cdn.example.com/cover.jpg',
    heroUrl: 'https://cdn.example.com/hero.jpg',
    backgroundUrl: 'https://cdn.example.com/bg.jpg',
    metacriticScore: 96,
    achievementsTotal: 42,
    categories: ['Single-player'],
    screenshots: [],
    storeUrl: 'https://store.steampowered.com/app/1245620/',
  };

  setCachedGameDetails(key!, sample, storage);
  // Clear memory map only (pass null storage) to simulate page reload
  clearPersistentGameDetailsCache(null);

  const rehydrated = getCachedGameDetails(key!, storage);
  assert.ok(rehydrated);
  assert.equal(rehydrated.title, 'Elden Ring');
  assert.equal(rehydrated.metacriticScore, 96);
});

test('anime details cache hydrates from persistent storage with zero fetches on reload', async () => {
  const storage = createMemoryStorage();
  clearAnimeDetailsCache(storage);

  const sample: AnimeDetailsPayload = {
    malId: 9253,
    bannerUrl: 'https://s4.anilist.co/steins-gate-banner.jpg',
    nativeTitle: 'シュタインズ・ゲート',
    studio: 'White Fox',
    releaseYear: 2011,
    summary: 'Time travel thriller.',
    averageScore: 89,
    malScore: 9.07,
    totalEpisodes: 24,
    genres: ['Sci-Fi'],
    characters: [],
    malUrl: 'https://myanimelist.net/anime/9253',
  };

  let fetchCalls = 0;
  const mockFetch = (async () => {
    fetchCalls += 1;
    return {
      ok: true,
      json: async () => ({ details: sample }),
    } as Response;
  }) as unknown as typeof fetch;

  const fetched = await fetchAnimeDetailsCached('9253', mockFetch, storage);
  assert.equal(fetchCalls, 1);
  assert.equal(fetched?.studio, 'White Fox');

  // Simulate page reload: wipe in-memory map without clearing storage
  clearAnimeDetailsCache(null);

  const afterReload = await fetchAnimeDetailsCached('9253', mockFetch, storage);
  assert.equal(fetchCalls, 1);
  assert.equal(afterReload?.bannerUrl, sample.bannerUrl);
  assert.equal(getCachedAnimeDetails('9253', storage)?.malScore, 9.07);

  const banners = getAllCachedAnimeBanners(storage);
  assert.equal(banners.length, 1);
  assert.equal(banners[0].url, sample.bannerUrl);
});

test('media wallpaper gallery manages custom artwork, blocks unsafe URLs, and exposes reusable profile wallpapers', () => {
  const storage = createMemoryStorage();
  const key = buildMediaWallpaperKey({ id: 101, externalId: 'mal:52991' });
  assert.equal(key, 'mal:52991');

  // Unsafe URL rejected
  const rejected = addCustomMediaWallpaper(
    {
      mediaKey: key,
      mediaTitle: 'Sousou no Frieren',
      url: 'javascript:alert(1)',
    },
    storage
  );
  assert.equal(rejected, null);

  // Valid custom wallpaper added & selected
  const added = addCustomMediaWallpaper(
    {
      mediaKey: key,
      mediaTitle: 'Sousou no Frieren',
      url: 'https://images.example.com/frieren-wide.jpg',
      label: 'Frieren Field',
      source: 'custom',
    },
    storage
  );
  assert.ok(added);
  assert.equal(
    getSelectedMediaWallpaperUrl(key, storage),
    'https://images.example.com/frieren-wide.jpg'
  );

  // Reusable collector surfaces it for profile wallpaper picker with deduplication
  const reusable = collectReusableLibraryWallpapers(
    [
      {
        id: 'extra-1',
        url: 'https://images.example.com/frieren-wide.jpg',
        label: 'Duplicate',
        source: 'anilist',
      },
      {
        id: 'extra-2',
        url: 'https://images.example.com/steins-banner.jpg',
        label: 'Steins;Gate',
        source: 'anilist',
      },
    ],
    storage
  );
  assert.equal(reusable.length, 2);
  assert.equal(reusable[0].url, 'https://images.example.com/frieren-wide.jpg');

  // Removing custom clears selection
  removeCustomMediaWallpaper(
    key,
    'https://images.example.com/frieren-wide.jpg',
    storage
  );
  assert.equal(getSelectedMediaWallpaperUrl(key, storage), null);

  // Selection override & API cache roundtrip
  setSelectedMediaWallpaper(
    {
      mediaKey: key,
      mediaTitle: 'Sousou no Frieren',
      url: 'https://images.example.com/frieren-alt.jpg',
      source: 'anilist',
    },
    storage
  );
  assert.equal(
    getSelectedMediaWallpaperUrl(key, storage),
    'https://images.example.com/frieren-alt.jpg'
  );

  saveCachedAnimeWallpapers(
    '52991',
    mergeMediaWallpapers([
      [
        {
          id: 'a',
          url: 'https://images.example.com/1.jpg',
          label: 'One',
          source: 'mal',
        },
        {
          id: 'b',
          url: 'https://images.example.com/1.jpg',
          label: 'Dup',
          source: 'anilist',
        },
      ],
    ]),
    storage
  );
  assert.equal(getCachedAnimeWallpapers('52991', storage)?.length, 1);
});

test('inline JSON/CSV text editor parser auto-detects formats and roundtrips sample templates', () => {
  const jsonTemplate = buildSampleImportTemplate('json');
  const parsedJson = parseRawImportText(jsonTemplate, 'auto');
  assert.equal(parsedJson.format, 'replay-json');
  assert.equal(parsedJson.games.length, 2);
  assert.equal(parsedJson.games[0].title, 'Chrono Trigger');
  assert.equal(parsedJson.games[1].mediaType, 'anime');

  const csvTemplate = buildSampleImportTemplate('csv');
  const parsedCsv = parseRawImportText(csvTemplate, 'auto');
  assert.equal(parsedCsv.format, 'csv');
  assert.equal(parsedCsv.games.length, 2);
  assert.equal(parsedCsv.games[0].title, 'Chrono Trigger');
  assert.equal(parsedCsv.games[1].episodesWatched, 28);

  assert.throws(() => parseRawImportText('   ', 'auto'));
  assert.throws(() => parseRawImportText('{invalid json', 'json'));
});

test('wallpaper quality engine rejects low-res thumbnails and portrait posters while ranking HD widescreen top', () => {
  const ytLowRes = assessWallpaperQuality({
    url: 'https://i.ytimg.com/vi/abc12345/hqdefault.jpg',
    source: 'mal',
    aspect: 'wide',
  });
  assert.equal(ytLowRes.isDesktopSafe, false);

  const malPortrait = assessWallpaperQuality({
    url: 'https://cdn.myanimelist.net/images/anime/1015/138006l.jpg',
    source: 'mal',
    aspect: 'wide',
  });
  assert.equal(malPortrait.isDesktopSafe, false);

  const subHdMeasured = assessWallpaperQuality({
    url: 'https://images.example.com/small-still.jpg',
    source: 'anilist',
    aspect: 'wide',
    width: 640,
    height: 360,
  });
  assert.equal(subHdMeasured.isDesktopSafe, false);

  const portraitMeasured = assessWallpaperQuality({
    url: 'https://images.example.com/tall-poster.jpg',
    source: 'anilist',
    aspect: 'wide',
    width: 900,
    height: 1350,
  });
  assert.equal(portraitMeasured.isDesktopSafe, false);

  const wallhaven4k = assessWallpaperQuality({
    url: 'https://w.wallhaven.cc/full/ab/wallhaven-ab1234.png',
    source: 'wallhaven',
    aspect: 'wide',
    width: 3840,
    height: 2160,
  });
  assert.equal(wallhaven4k.isDesktopSafe, true);
  assert.equal(wallhaven4k.tier, 'ultra');

  const ranked = rankAndFilterWallpapers(
    [
      {
        id: 'bad-yt',
        url: 'https://i.ytimg.com/vi/abc12345/hqdefault.jpg',
        label: 'Low Res',
        source: 'mal',
        aspect: 'wide',
      },
      {
        id: 'anilist-banner',
        url: 'https://s4.anilist.co/file/anilistcdn/media/anime/banner/21-wf37VakJmZqs.jpg',
        label: 'AniList Banner',
        source: 'anilist',
        aspect: 'wide',
      },
      {
        id: 'wh-1080',
        url: 'https://w.wallhaven.cc/full/zz/wallhaven-zz9999.jpg',
        label: 'Wallhaven 1080p',
        source: 'wallhaven',
        aspect: 'wide',
        width: 1920,
        height: 1080,
      },
    ],
    { desktopOnly: true, minScore: 50 }
  );

  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].id, 'wh-1080');
  assert.equal(ranked[1].id, 'anilist-banner');
});

test('saveCachedAnimeWallpapers self-heals from corrupt JSON and evicts oldest entries under storage quota pressure', () => {
  const corruptStorage = createMemoryStorage();
  corruptStorage.setItem('replay:anime-wallpapers-api-cache:v3', 'null');
  saveCachedAnimeWallpapers(
    '52991',
    [{ id: 'w1', url: 'https://images.example.com/frieren.jpg', label: 'Frieren', source: 'anilist' }],
    corruptStorage
  );
  assert.equal(getCachedAnimeWallpapers('52991', corruptStorage)?.length, 1);

  // Simulate tight quota that fits 1 cached anime entry (~180 chars) but rejects 2+ entries
  const map = new Map<string, string>();
  const quotaStorage: StorageLike = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (v.length > 260) {
        const err = new Error('QuotaExceededError');
        err.name = 'QuotaExceededError';
        throw err;
      }
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };

  saveCachedAnimeWallpapers(
    '1001',
    [{ id: 'a1', url: 'https://images.example.com/old-anime.jpg', label: 'Old', source: 'anilist' }],
    quotaStorage
  );
  assert.equal(getCachedAnimeWallpapers('1001', quotaStorage)?.length, 1);

  // Writing a second anime exceeds quota -> oldest entry ('1001') is trimmed so '2002' succeeds!
  saveCachedAnimeWallpapers(
    '2002',
    [{ id: 'a2', url: 'https://images.example.com/new-anime.jpg', label: 'New', source: 'anilist' }],
    quotaStorage
  );
  assert.equal(getCachedAnimeWallpapers('2002', quotaStorage)?.length, 1);
  assert.equal(getCachedAnimeWallpapers('1001', quotaStorage), null);
});

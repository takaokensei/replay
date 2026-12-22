import test from 'node:test';
import assert from 'node:assert/strict';
import type express from 'express';
import { registerCatalogRoutes } from './catalogRoutes.ts';
import { registerImportRoutes } from './importRoutes.ts';
import { registerLibraryRoutes } from './libraryRoutes.ts';
import { registerDriveStreamRoutes } from './driveStreamRoutes.ts';
import { registerMalAuthRoutes } from './malAuthRoutes.ts';
import { registerGeminiAiRoutes } from './geminiAi.ts';
import { registerRecapMediaRoutes } from './recapMedia.ts';
import { registerImdbImportRoutes } from './imdbImport.ts';
import {
  mapAniListStatusToLibrary,
  mapAnimeGenreToLibrary,
  mapMalStatusToLibrary,
  normalizeTenraiAnime,
  parseSteamProfileIdentifier,
  setBoundedCache,
} from './serverUtils.ts';

function createRouteRecorder() {
  const registered: string[] = [];
  const record = (method: string) => (pathOrPaths: string | string[]) => {
    const list = Array.isArray(pathOrPaths) ? pathOrPaths : [pathOrPaths];
    for (const p of list) {
      registered.push(`${method} ${p}`);
    }
  };
  const mockApp = {
    get: record('GET'),
    post: record('POST'),
    put: record('PUT'),
    patch: record('PATCH'),
    delete: record('DELETE'),
    head: record('HEAD'),
  } as unknown as express.Express;

  return { mockApp, registered };
}

test('all modular server routers register expected endpoints without duplicates', () => {
  const { mockApp, registered } = createRouteRecorder();

  registerCatalogRoutes(mockApp);
  registerImportRoutes(mockApp);
  registerLibraryRoutes(mockApp);
  registerDriveStreamRoutes(mockApp);
  registerMalAuthRoutes(mockApp, {
    allowedCorsOrigins: new Set(['http://localhost:3000']),
    mapAnimeGenreToLibrary,
  });
  registerGeminiAiRoutes(mockApp);
  registerRecapMediaRoutes(mockApp);
  registerImdbImportRoutes(mockApp);

  const unique = new Set(registered);
  assert.equal(
    unique.size,
    registered.length,
    `Duplicate route registration detected: ${registered.filter(
      (r, idx) => registered.indexOf(r) !== idx
    )}`
  );

  const expectedCoreRoutes = [
    'GET /api/catalog/search',
    'POST /api/catalog/resolve-covers',
    'GET /api/catalog/details/:appId',
    'GET /api/catalog/wallpapers',
    'GET /api/anime/search',
    'GET /api/anime/details/:malId',
    'GET /api/anime/wallpapers/:malId',
    'POST /api/anime/banners',
    'POST /api/mal/scores',
    'GET /api/anime/character',
    'POST /api/anime/airing',
    'POST /api/import/anilist',
    'POST /api/mal/favorites',
    'POST /api/import/mal',
    'POST /api/import/steam',
    'POST /api/import/imdb',
    'GET /api/games',
    'GET /api/games/export',
    'POST /api/games/import',
    'POST /api/games/favorites-sync',
    'POST /api/games',
    'PATCH /api/games/:id',
    'DELETE /api/games/profile/:profileId',
    'DELETE /api/games/:id',
    'POST /api/drive/stream-ticket',
    'HEAD /api/drive/stream/:ticket',
    'GET /api/drive/stream/:ticket',
    'GET /api/drive/probe/:ticket',
    'GET /api/drive/subtitle/:ticket/:streamIndex',
    'GET /api/drive/thumb/:ticket',
    'GET /api/drive/transcode/:ticket',
    'GET /api/auth/mal/status',
    'GET /api/auth/mal/url',
    'GET /auth/mal/callback',
    'POST /api/auth/mal/logout',
    'POST /api/auth/mal/sync',
    'PUT /api/auth/mal/list/:malId',
    'DELETE /api/auth/mal/list/:malId',
  ];

  for (const route of expectedCoreRoutes) {
    assert.ok(unique.has(route), `Missing expected route: ${route}`);
  }
});

test('serverUtils cache eviction and platform mappers work reliably', () => {
  const cache = new Map<string, { expiresAt: number; value: number }>();
  setBoundedCache(cache, 'a', { expiresAt: Date.now() + 60_000, value: 1 }, 2);
  setBoundedCache(cache, 'b', { expiresAt: Date.now() + 60_000, value: 2 }, 2);
  setBoundedCache(cache, 'c', { expiresAt: Date.now() + 60_000, value: 3 }, 2);
  assert.equal(cache.size, 2);
  assert.equal(cache.has('a'), false);
  assert.equal(cache.has('c'), true);

  assert.equal(mapAnimeGenreToLibrary(['Sci-Fi', 'Action']), 'Ficção Científica');
  assert.equal(mapAnimeGenreToLibrary(['Fantasy']), 'Fantasia');
  assert.equal(mapMalStatusToLibrary(2), 'completed');
  assert.equal(mapAniListStatusToLibrary('CURRENT'), 'playing');

  assert.deepEqual(
    parseSteamProfileIdentifier('https://steamcommunity.com/profiles/76561198012345678/'),
    { kind: 'steamid64', value: '76561198012345678' }
  );
  assert.deepEqual(
    parseSteamProfileIdentifier('https://steamcommunity.com/id/my_gamer_tag'),
    { kind: 'vanity', value: 'my_gamer_tag' }
  );
  assert.equal(parseSteamProfileIdentifier('javascript:alert(1)'), null);

  const normalized = normalizeTenraiAnime({
    mal_id: 5114,
    title: 'Fullmetal Alchemist: Brotherhood',
    images: { jpg: { large_image_url: 'https://cdn.myanimelist.net/images/anime/1208/94745l.jpg' } },
    studios: [{ name: 'Bones' }],
    genres: [{ name: 'Adventure' }],
    year: 2009,
    episodes: 64,
    score: 9.09,
    synopsis: 'Two brothers &amp; alchemy.',
  });
  assert.ok(normalized);
  assert.equal(normalized.studio, 'Bones');
  assert.equal(normalized.summary, 'Two brothers & alchemy.');
});

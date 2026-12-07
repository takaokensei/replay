import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearAnimeDetailsCache,
  extractMalIdFromExternalId,
  fetchAnimeDetailsCached,
  getCachedAnimeDetails,
} from './anime-details-cache';
import type { AnimeDetailsPayload } from './games-logic';

const SAMPLE_DETAILS: AnimeDetailsPayload = {
  malId: 52991,
  bannerUrl: 'https://s4.anilist.co/banner.jpg',
  studio: 'MADHOUSE',
  releaseYear: 2023,
  summary: 'Sample summary',
  averageScore: 90,
  malScore: 9.2,
  totalEpisodes: 28,
  genres: ['Fantasy'],
  characters: [],
  malUrl: 'https://myanimelist.net/anime/52991',
};

test('extractMalIdFromExternalId parses valid mal:<id> identifiers safely', () => {
  assert.equal(extractMalIdFromExternalId('mal:52991'), '52991');
  assert.equal(extractMalIdFromExternalId(' mal:1 '), '1');
  assert.equal(extractMalIdFromExternalId('steam:1245620'), null);
  assert.equal(extractMalIdFromExternalId('mal:abc'), null);
  assert.equal(extractMalIdFromExternalId(null), null);
});

test('fetchAnimeDetailsCached deduplicates in-flight requests and caches results', async () => {
  clearAnimeDetailsCache();
  let calls = 0;

  const mockFetch = (async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 15));
    return {
      ok: true,
      json: async () => ({ details: SAMPLE_DETAILS }),
    } as Response;
  }) as unknown as typeof fetch;

  const [a, b] = await Promise.all([
    fetchAnimeDetailsCached('52991', mockFetch),
    fetchAnimeDetailsCached('52991', mockFetch),
  ]);

  assert.equal(calls, 1);
  assert.equal(a?.malScore, 9.2);
  assert.equal(b?.malId, 52991);

  // Subsequent lookup hits synchronous cache with 0 additional fetches
  assert.equal(getCachedAnimeDetails('52991')?.studio, 'MADHOUSE');
  const c = await fetchAnimeDetailsCached('52991', mockFetch);
  assert.equal(calls, 1);
  assert.equal(c?.malId, 52991);
});

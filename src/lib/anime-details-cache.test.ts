import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStableSortedMalIdsKey,
  clearAnimeDetailsCache,
  extractMalIdFromExternalId,
  fetchAnimeAiringBatch,
  fetchAnimeBannersBatch,
  fetchAnimeDetailsCached,
  fetchMalScoresBatch,
  getCachedAnimeDetails,
  mergeRecordIfChanged,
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

test('buildStableSortedMalIdsKey produces order-independent deduplicated numeric keys', () => {
  const keyA = buildStableSortedMalIdsKey(['52991', '21', '52991', null, 'bad', '0', '-5', '5114']);
  const keyB = buildStableSortedMalIdsKey(['5114', '52991', '21']);
  assert.equal(keyA, '21,5114,52991');
  assert.equal(keyB, keyA);
  assert.equal(buildStableSortedMalIdsKey(['100', '20', '3'], 2), '3,20');
  assert.equal(buildStableSortedMalIdsKey([]), '');
});

test('mergeRecordIfChanged preserves object identity on no-op merges', () => {
  const prev = { '21': 8.72, '52991': 9.29 };
  const same = mergeRecordIfChanged(prev, { '21': 8.72 });
  assert.equal(same, prev);

  const updated = mergeRecordIfChanged(prev, { '21': 8.75 });
  assert.notEqual(updated, prev);
  assert.equal(updated['21'], 8.75);
  assert.equal(updated['52991'], 9.29);

  const added = mergeRecordIfChanged(prev, { '5114': 9.1 });
  assert.notEqual(added, prev);
  assert.equal(added['5114'], 9.1);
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

test('fetchMalScoresBatch respects username refresh TTL, deduplicates in-flight calls, and honors AbortSignal', async () => {
  clearAnimeDetailsCache();
  let calls = 0;
  let capturedSignal: AbortSignal | undefined;

  const mockFetch = (async (_url: string, init?: RequestInit) => {
    calls += 1;
    capturedSignal = init?.signal ?? undefined;
    await new Promise((r) => setTimeout(r, 10));
    return {
      ok: true,
      json: async () => ({ scores: { '52991': 9.29, '21': 8.72 } }),
    } as Response;
  }) as unknown as typeof fetch;

  // Concurrent identical batches deduplicate to a single network POST
  const [r1, r2] = await Promise.all([
    fetchMalScoresBatch({ username: 'Tester', malIds: ['52991', '21'] }, mockFetch),
    fetchMalScoresBatch({ username: 'tester', malIds: ['21', '52991'] }, mockFetch),
  ]);
  assert.equal(calls, 1);
  assert.equal(r1['52991'], 9.29);
  assert.equal(r2['21'], 8.72);

  // Subsequent call with same username & already-cached IDs must short-circuit with 0 network calls
  const r3 = await fetchMalScoresBatch(
    { username: 'Tester', malIds: ['52991', '21'] },
    mockFetch
  );
  assert.equal(calls, 1);
  assert.equal(r3['52991'], 9.29);

  // Pre-aborted signal must skip network entirely even for uncached IDs
  const aborted = new AbortController();
  aborted.abort();
  await fetchMalScoresBatch(
    { username: 'OtherUser', malIds: ['99999'] },
    mockFetch,
    undefined,
    aborted.signal
  );
  assert.equal(calls, 1);

  // Non-aborted signal is forwarded to fetch
  const liveController = new AbortController();
  await fetchMalScoresBatch(
    { username: null, malIds: ['5114'] },
    mockFetch,
    undefined,
    liveController.signal
  );
  assert.equal(calls, 2);
  assert.equal(capturedSignal, liveController.signal);
});

test('fetchAnimeBannersBatch and fetchAnimeAiringBatch deduplicate in-flight requests and respect AbortSignal', async () => {
  clearAnimeDetailsCache();
  let bannerCalls = 0;
  let airingCalls = 0;
  const futureAiring = Math.floor(Date.now() / 1000) + 7200;

  const mockBannerFetch = (async () => {
    bannerCalls += 1;
    await new Promise((r) => setTimeout(r, 10));
    return {
      ok: true,
      json: async () => ({
        banners: { '52991': 'https://s4.anilist.co/frieren-banner.jpg' },
      }),
    } as Response;
  }) as unknown as typeof fetch;

  const mockAiringFetch = (async () => {
    airingCalls += 1;
    await new Promise((r) => setTimeout(r, 10));
    return {
      ok: true,
      json: async () => ({
        airing: { '52991': { airingAt: futureAiring, episode: 12 } },
      }),
    } as Response;
  }) as unknown as typeof fetch;

  const [b1, b2] = await Promise.all([
    fetchAnimeBannersBatch(['52991'], mockBannerFetch),
    fetchAnimeBannersBatch(['52991'], mockBannerFetch),
  ]);
  assert.equal(bannerCalls, 1);
  assert.equal(b1['52991'], 'https://s4.anilist.co/frieren-banner.jpg');
  assert.equal(b2['52991'], b1['52991']);

  const [a1, a2] = await Promise.all([
    fetchAnimeAiringBatch(['52991'], mockAiringFetch),
    fetchAnimeAiringBatch(['52991'], mockAiringFetch),
  ]);
  assert.equal(airingCalls, 1);
  assert.equal(a1['52991']?.episode, 12);
  assert.equal(a2['52991']?.airingAt, futureAiring);

  // Pre-aborted signal skips network for uncached IDs
  const aborted = new AbortController();
  aborted.abort();
  await fetchAnimeBannersBatch(['99998'], mockBannerFetch, undefined, aborted.signal);
  await fetchAnimeAiringBatch(['99998'], mockAiringFetch, aborted.signal);
  assert.equal(bannerCalls, 1);
  assert.equal(airingCalls, 1);
});


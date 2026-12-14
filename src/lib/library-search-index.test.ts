import test from 'node:test';
import assert from 'node:assert/strict';
import type { GameFilterState, GameItem } from './games-logic.ts';
import {
  buildLibrarySearchIndex,
  queryLibraryIndex,
} from './library-search-index.ts';

function makeAnime(id: number, overrides: Partial<GameItem> = {}): GameItem {
  return {
    id,
    mediaType: 'anime',
    title: `Anime Title ${id}`,
    developer: id % 2 === 0 ? 'Madhouse' : 'MAPPA',
    platform: 'MyAnimeList',
    genre: id % 3 === 0 ? 'Fantasia' : 'Ação',
    releaseYear: 2010 + (id % 16),
    status: id % 4 === 0 ? 'playing' : 'completed',
    rating: (id % 5) + 1,
    hoursPlayed: 0,
    episodesWatched: (id % 24) + 1,
    totalEpisodes: 24,
    isFavorite: id % 10 === 0,
    coverUrl: null,
    accentTone: 'blue',
    summary: `Summary for title ${id}`,
    notes: id === 42 ? 'Obra-prima absoluta de fantasia' : '',
    externalId: `mal:${1000 + id}`,
    sessions: [],
    goals: [],
    achievements: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: new Date(Date.UTC(2026, 0, 1) + id * 60_000).toISOString(),
    ...overrides,
  };
}

const baseFilter: GameFilterState = {
  collection: 'all',
  query: '',
  platform: 'all',
  genre: 'all',
  sortBy: 'updated',
  mediaType: 'anime',
};

test('buildLibrarySearchIndex creates O(1) lookup maps and handles diacritics', () => {
  const items = [
    makeAnime(1, { title: 'Frieren: Além da Jornada', developer: 'Madhouse' }),
    makeAnime(2, { title: 'Steins;Gate', developer: 'White Fox' }),
    makeAnime(42, { title: 'Fullmetal Alchemist: Brotherhood', developer: 'Bones' }),
  ];

  const index = buildLibrarySearchIndex(items);
  assert.equal(index.byId.get(42)?.title, 'Fullmetal Alchemist: Brotherhood');
  assert.equal(index.malIdById.get(1), '1001');

  const accentMatch = queryLibraryIndex(index, {
    ...baseFilter,
    query: 'alem madhouse',
  });
  assert.deepEqual(
    accentMatch.map((x) => x.id),
    [1]
  );

  const notesMatch = queryLibraryIndex(index, {
    ...baseFilter,
    query: 'obra-prima fantasia',
  });
  assert.deepEqual(
    notesMatch.map((x) => x.id),
    [42]
  );
});

test('queryLibraryIndex handles 800+ anime collections quickly and sorts accurately', () => {
  const largeLibrary = Array.from({ length: 850 }, (_, i) => makeAnime(i + 1));
  const index = buildLibrarySearchIndex(largeLibrary);

  const start = performance.now();
  const res = queryLibraryIndex(index, {
    ...baseFilter,
    collection: 'favorites',
    genre: 'Fantasia',
    query: 'madhouse',
    sortBy: 'mal_score',
    malScores: {
      '1060': 9.4,
      '1120': 9.8,
    },
  });
  const elapsedMs = performance.now() - start;

  assert.ok(res.length > 0);
  assert.equal(res[0].id, 120);
  assert.equal(res[1].id, 60);
  assert.ok(elapsedMs < 80, `Expected < 80ms for 850 items, got ${elapsedMs.toFixed(2)}ms`);
});

test('queryLibraryIndex filters drive collection and sorts by episodes for anime', () => {
  const items = [
    makeAnime(10, { episodesWatched: 12 }),
    makeAnime(20, { episodesWatched: 64 }),
    makeAnime(30, { episodesWatched: 24 }),
  ];
  const index = buildLibrarySearchIndex(items);

  const driveOnly = queryLibraryIndex(index, {
    ...baseFilter,
    collection: 'drive',
    driveAvailableIds: new Set([10, 20]),
    sortBy: 'hours',
  });

  assert.deepEqual(
    driveOnly.map((x) => x.id),
    [20, 10]
  );
});

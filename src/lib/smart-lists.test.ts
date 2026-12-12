import test from 'node:test';
import assert from 'node:assert/strict';
import type { GameItem } from './games-logic.ts';
import type { StorageLike } from './player-prefs.ts';
import {
  createSmartList,
  deleteSmartList,
  describeSmartListRules,
  evaluateSmartList,
  getBuiltInSmartLists,
  isSidebarCollectionDroppable,
  loadSmartLists,
  parseLibraryDragPayload,
  sanitizeSmartListRules,
  saveSmartLists,
  serializeLibraryDragPayload,
  updateSmartList,
} from './smart-lists.ts';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

function makeItem(overrides: Partial<GameItem> & { id: number }): GameItem {
  return {
    id: overrides.id,
    mediaType: overrides.mediaType ?? 'game',
    title: overrides.title ?? `Title ${overrides.id}`,
    developer: overrides.developer ?? 'Studio',
    platform: overrides.platform ?? 'PC',
    genre: overrides.genre ?? 'RPG',
    releaseYear: overrides.releaseYear ?? 2025,
    status: overrides.status ?? 'playing',
    rating: overrides.rating !== undefined ? overrides.rating : 4,
    hoursPlayed: overrides.hoursPlayed ?? 12,
    episodesWatched: overrides.episodesWatched ?? 0,
    totalEpisodes: overrides.totalEpisodes ?? null,
    isFavorite: overrides.isFavorite ?? false,
    coverUrl: overrides.coverUrl ?? null,
    accentTone: overrides.accentTone ?? 'slate',
    summary: overrides.summary ?? '',
    notes: overrides.notes ?? '',
    sessions: overrides.sessions ?? [],
    goals: overrides.goals ?? [],
    achievements: overrides.achievements ?? [],
    createdAt: overrides.createdAt ?? '2026-01-01T00:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-02-15T00:00:00.000Z',
  };
}

test('sanitizeSmartListRules strips invalid fields and clamps valid rules', () => {
  const clean = sanitizeSmartListRules({
    statuses: ['playing', 'invalid', 'completed', 'playing'],
    minRating: 5,
    favoritesOnly: true,
    minHours: -10,
    maxHours: 24.44,
    maxEpisodes: 12.6,
    updatedWithinDays: 30,
    genre: '  RPG  ',
    platform: 'PC',
    hasNotes: true,
  });

  assert.deepEqual(clean, {
    statuses: ['playing', 'completed'],
    minRating: 5,
    favoritesOnly: true,
    maxHours: 24.4,
    maxEpisodes: 13,
    updatedWithinDays: 30,
    genre: 'RPG',
    platform: 'PC',
    hasNotes: true,
  });
});

test('evaluateSmartList filters games and anime deterministically across combined rules', () => {
  const nowMs = new Date('2026-02-20T00:00:00.000Z').getTime();
  const items: GameItem[] = [
    makeItem({
      id: 1,
      title: 'Elden Ring',
      status: 'completed',
      rating: 5,
      hoursPlayed: 118,
      isFavorite: true,
      notes: 'Masterpiece',
      updatedAt: '2026-02-19T00:00:00.000Z',
    }),
    makeItem({
      id: 2,
      title: 'Hades II',
      status: 'playing',
      rating: 5,
      hoursPlayed: 18,
      isFavorite: true,
      updatedAt: '2026-02-10T00:00:00.000Z',
    }),
    makeItem({
      id: 3,
      title: 'Short Backlog',
      status: 'wishlist',
      rating: null,
      hoursPlayed: 0,
      updatedAt: '2025-11-01T00:00:00.000Z',
    }),
    makeItem({
      id: 4,
      mediaType: 'anime',
      title: 'Cyberpunk Edgerunners',
      status: 'completed',
      rating: 5,
      totalEpisodes: 10,
      episodesWatched: 10,
    }),
    makeItem({
      id: 5,
      mediaType: 'anime',
      title: 'Frieren',
      status: 'playing',
      rating: null,
      totalEpisodes: 28,
      episodesWatched: 14,
    }),
  ];

  const [topGames, quickBacklog, epicRuns] = getBuiltInSmartLists('game', 'en');
  assert.deepEqual(
    evaluateSmartList(items, topGames, nowMs).map((i) => i.id),
    [1, 2]
  );
  assert.deepEqual(
    evaluateSmartList(items, quickBacklog, nowMs).map((i) => i.id),
    [2, 3]
  );
  assert.deepEqual(
    evaluateSmartList(items, epicRuns, nowMs).map((i) => i.id),
    [1]
  );

  const [topAnime, shortAnime, unratedAnime] = getBuiltInSmartLists('anime', 'en');
  assert.deepEqual(
    evaluateSmartList(items, topAnime, nowMs).map((i) => i.id),
    [4]
  );
  assert.deepEqual(
    evaluateSmartList(items, shortAnime, nowMs).map((i) => i.id),
    [4]
  );
  assert.deepEqual(
    evaluateSmartList(items, unratedAnime, nowMs).map((i) => i.id),
    [5]
  );

  // Combined custom rule: recently updated (within 14d) + hasNotes
  const customMatched = evaluateSmartList(
    items,
    {
      mediaType: 'game',
      rules: { updatedWithinDays: 14, hasNotes: true },
    },
    nowMs
  );
  assert.deepEqual(
    customMatched.map((i) => i.id),
    [1]
  );
});

test('create, update, delete, and persist custom Smart Lists per profile', () => {
  const storage = createMemoryStorage();
  const { lists: afterCreate, created } = createSmartList(
    [],
    {
      name: '  Weekend RPGs  ',
      mediaType: 'game',
      icon: 'flame',
      rules: { genre: 'RPG', minRating: 4 },
    },
    '2026-02-20T10:00:00.000Z'
  );
  assert.ok(created);
  assert.equal(created.name, 'Weekend RPGs');
  assert.equal(created.icon, 'flame');

  const afterUpdate = updateSmartList(afterCreate, created.id, {
    name: 'Top RPGs',
    rules: { genre: 'RPG', minRating: 5, favoritesOnly: true },
  });
  saveSmartLists('profile-a', afterUpdate, storage);

  const reloaded = loadSmartLists('profile-a', storage);
  assert.equal(reloaded.length, 1);
  assert.equal(reloaded[0].name, 'Top RPGs');
  assert.equal(reloaded[0].rules.minRating, 5);
  assert.equal(reloaded[0].rules.favoritesOnly, true);

  assert.equal(loadSmartLists('profile-b', storage).length, 0);

  const afterDelete = deleteSmartList(reloaded, created.id);
  assert.equal(afterDelete.length, 0);
});

test('describeSmartListRules renders readable middot summaries', () => {
  const summary = describeSmartListRules(
    {
      favoritesOnly: true,
      minRating: 4,
      maxHours: 20,
      genre: 'RPG',
    },
    'pt-BR'
  );
  assert.equal(summary, 'Favoritos · 4★+ · ≤ 20 h · RPG');
});

test('drag-and-drop payload serialization and sidebar drop eligibility work cleanly', () => {
  const raw = serializeLibraryDragPayload({
    itemIds: [3, 3, -1, 7],
    mediaType: 'game',
    primaryTitle: 'Hades II',
  });
  const parsed = parseLibraryDragPayload(raw);
  assert.deepEqual(parsed, {
    itemIds: [3, 7],
    mediaType: 'game',
    primaryTitle: 'Hades II',
  });
  assert.equal(parseLibraryDragPayload('not-json'), null);
  assert.equal(isSidebarCollectionDroppable('favorites'), true);
  assert.equal(isSidebarCollectionDroppable('playing'), true);
  assert.equal(isSidebarCollectionDroppable('all'), false);
  assert.equal(isSidebarCollectionDroppable('drive'), false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import type { GameItem } from './games-logic.ts';
import {
  computeDetailedGenreHours,
  computeGameHoursByGenre,
  computeNiceAxisMax,
} from './profile-genre-hours.ts';

function makeItem(overrides: Partial<GameItem>): GameItem {
  return {
    id: overrides.id ?? 1,
    title: overrides.title ?? 'Sample Title',
    developer: 'Studio',
    platform: 'PC',
    genre: overrides.genre ?? 'RPG',
    releaseYear: 2024,
    status: 'playing',
    rating: 5,
    hoursPlayed: overrides.hoursPlayed ?? 0,
    isFavorite: false,
    coverUrl: null,
    accentTone: 'indigo',
    summary: '',
    notes: '',
    sessions: [],
    goals: [],
    achievements: [],
    mediaType: overrides.mediaType ?? 'game',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

test('computeGameHoursByGenre groups games, excludes anime and zero-hour titles, and sorts descending', () => {
  const items: GameItem[] = [
    makeItem({ id: 1, genre: 'RPG', hoursPlayed: 112, mediaType: 'game' }),
    makeItem({ id: 2, genre: 'RPG', hoursPlayed: 52.5, mediaType: 'game' }),
    makeItem({ id: 3, genre: 'Action', hoursPlayed: 45, mediaType: 'game' }),
    makeItem({ id: 4, genre: 'Platformer', hoursPlayed: 45, mediaType: 'game' }),
    makeItem({ id: 5, genre: 'Mystery', hoursPlayed: 0, mediaType: 'game' }),
    makeItem({ id: 6, genre: 'RPG', hoursPlayed: 99, mediaType: 'anime' }),
  ];

  const summary = computeGameHoursByGenre(items);

  assert.equal(summary.totalHours, 254.5);
  assert.equal(summary.totalGamesWithHours, 4);
  assert.equal(summary.items.length, 3);
  assert.equal(summary.items[0].label, 'RPG');
  assert.equal(summary.items[0].hours, 164.5);
  assert.equal(summary.items[0].gameCount, 2);
  assert.equal(summary.items[0].sharePercent, 65);
  // Tie-break alphabetically: Action before Platformer
  assert.equal(summary.items[1].label, 'Action');
  assert.equal(summary.items[2].label, 'Platformer');
  assert.equal(summary.topGenre?.label, 'RPG');
});

test('computeGameHoursByGenre folds overflow categories into Other bucket and translates labels', () => {
  const items: GameItem[] = [
    makeItem({ id: 1, genre: 'RPG', hoursPlayed: 100 }),
    makeItem({ id: 2, genre: 'Action', hoursPlayed: 80 }),
    makeItem({ id: 3, genre: 'Strategy', hoursPlayed: 40 }),
    makeItem({ id: 4, genre: 'Puzzle', hoursPlayed: 20 }),
    makeItem({ id: 5, genre: 'Racing', hoursPlayed: 10 }),
  ];

  const summary = computeGameHoursByGenre(items, {
    maxCategories: 4,
    otherLabel: 'Outros',
    translateGenre: (g) => (g === 'Action' ? 'Ação' : g),
  });

  assert.equal(summary.items.length, 4);
  assert.equal(summary.items[1].label, 'Ação');
  assert.equal(summary.items[3].label, 'Outros');
  assert.equal(summary.items[3].isOther, true);
  assert.equal(summary.items[3].hours, 30);
  assert.equal(summary.items[3].gameCount, 2);
  assert.equal(summary.totalHours, 250);
});

test('computeGameHoursByGenre returns clean empty summary when no games have logged hours', () => {
  const items: GameItem[] = [
    makeItem({ id: 1, genre: 'RPG', hoursPlayed: 0, mediaType: 'game' }),
    makeItem({ id: 2, genre: 'Fantasia', hoursPlayed: 30, mediaType: 'anime' }),
  ];

  const summary = computeGameHoursByGenre(items);
  assert.deepEqual(summary, {
    items: [],
    totalHours: 0,
    totalGamesWithHours: 0,
    topGenre: null,
  });
});

test('computeNiceAxisMax rounds axis ceilings to clean human-friendly intervals', () => {
  assert.equal(computeNiceAxisMax(0), 10);
  assert.equal(computeNiceAxisMax(12), 15);
  assert.equal(computeNiceAxisMax(42), 50);
  assert.equal(computeNiceAxisMax(154), 200);
  assert.equal(computeNiceAxisMax(310), 400);
});

test('computeDetailedGenreHours computes per-genre averages, completion counts, and sorted game breakdowns', () => {
  const items: GameItem[] = [
    makeItem({
      id: 1,
      title: 'Elden Ring',
      genre: 'RPG',
      hoursPlayed: 110,
      status: 'completed',
      platform: 'PC',
    }),
    makeItem({
      id: 2,
      title: 'Genshin Impact',
      genre: 'RPG',
      hoursPlayed: 50,
      status: 'playing',
      platform: 'PC',
    }),
    makeItem({
      id: 3,
      title: 'Hades II',
      genre: 'Action',
      hoursPlayed: 40,
      status: 'completed',
      platform: 'Steam Deck',
    }),
  ];

  const detailed = computeDetailedGenreHours(items);

  assert.equal(detailed.totalHours, 200);
  assert.equal(detailed.genreCount, 2);
  assert.equal(detailed.averageHoursPerGame, 66.7);
  assert.equal(detailed.items[0].label, 'RPG');
  assert.equal(detailed.items[0].completedCount, 1);
  assert.equal(detailed.items[0].averageHoursPerGame, 80);
  assert.equal(detailed.items[0].topGame?.title, 'Elden Ring');
  assert.deepEqual(
    detailed.items[0].games.map((g) => g.title),
    ['Elden Ring', 'Genshin Impact']
  );
});

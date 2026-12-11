import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeProfileStats,
  filterAndSortGames,
  formatMalScore,
  type GameItem,
} from './games-logic.ts';
import { computeLibraryMilestones } from './milestones.ts';

function makeAnime(overrides: Partial<GameItem>): GameItem {
  return {
    id: 1,
    title: 'Sample Anime',
    developer: 'Studio',
    platform: 'MyAnimeList',
    genre: 'Fantasia',
    releaseYear: 2024,
    status: 'completed',
    rating: 5,
    hoursPlayed: 5,
    isFavorite: false,
    coverUrl: null,
    accentTone: 'blue',
    summary: '',
    notes: '',
    sessions: [],
    goals: [],
    achievements: [],
    mediaType: 'anime',
    episodesWatched: 12,
    totalEpisodes: 12,
    externalId: 'mal:1',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

test('formatMalScore preserves exact 2-decimal scores without 1-decimal rounding', () => {
  assert.equal(formatMalScore(8.69), '8,69');
  assert.equal(formatMalScore(8.11), '8,11');
  assert.equal(formatMalScore(9.28), '9,28');
  assert.equal(formatMalScore(null), null);
});

test('filterAndSortGames sorts by mal_score descending using exact unrounded MAL scores', () => {
  const items: GameItem[] = [
    makeAnime({ id: 1, title: 'Alpha Show', externalId: 'mal:100', rating: 5 }),
    makeAnime({ id: 2, title: 'Zeta Masterpiece', externalId: 'mal:200', rating: 4 }),
    makeAnime({ id: 3, title: 'Mid Show', externalId: 'mal:300', rating: 5 }),
  ];

  const sorted = filterAndSortGames(items, {
    collection: 'all',
    query: '',
    platform: 'all',
    genre: 'all',
    sortBy: 'mal_score',
    mediaType: 'anime',
    malScores: {
      '100': 8.11,
      '200': 9.28,
      '300': 8.69,
    },
  });

  assert.deepEqual(
    sorted.map((item) => item.title),
    ['Zeta Masterpiece', 'Mid Show', 'Alpha Show']
  );
});

test('filterAndSortGames uses official MAL score as tie-breaker when user rates many anime 5/5', () => {
  const items: GameItem[] = [
    makeAnime({ id: 1, title: 'A First Alphabetically', externalId: 'mal:101', rating: 5 }),
    makeAnime({ id: 2, title: 'Z Last Alphabetically', externalId: 'mal:202', rating: 5 }),
    makeAnime({ id: 3, title: 'M Middle Alphabetically', externalId: 'mal:303', rating: 5 }),
  ];

  const sorted = filterAndSortGames(items, {
    collection: 'all',
    query: '',
    platform: 'all',
    genre: 'all',
    sortBy: 'rating',
    mediaType: 'anime',
    malScores: {
      '101': 7.42,
      '202': 9.07,
      '303': 8.69,
    },
  });

  assert.deepEqual(
    sorted.map((item) => item.title),
    ['Z Last Alphabetically', 'M Middle Alphabetically', 'A First Alphabetically']
  );
});

test('computeLibraryMilestones computes tiered current and previous milestones with progression metadata', () => {
  const library: GameItem[] = Array.from({ length: 120 }, (_, i) =>
    makeAnime({
      id: i + 1,
      title: `Anime ${i + 1}`,
      genre: i % 2 === 0 ? 'Mistério' : 'Romance',
      rating: 5,
      hoursPlayed: 6,
      episodesWatched: 12,
      status: 'completed',
    })
  );

  const result = computeLibraryMilestones(library, 'pt-BR');
  const vol = result.current.find((m) => m.id === 'volume-t2');
  assert.ok(vol, 'unlocks 100+ title tier');
  assert.equal(vol.nextThreshold, 250);
  assert.equal(vol.isMax, false);
  assert.ok(vol.progressPercent > 0 && vol.progressPercent < 100);
  assert.equal(vol.shape, 'hexagon');

  const enthusiast = result.current.find((m) => m.id === 'enthusiast-mean');
  assert.ok(enthusiast, 'unlocks high mean rating milestone');
  assert.equal(enthusiast.isMax, true);
  assert.equal(enthusiast.progressPercent, 100);

  assert.ok(result.previous.some((m) => m.id === 'volume-t1'), 'keeps 25+ tier in previous levels');
  assert.ok(result.current.some((m) => m.category === 'Mistério'), 'unlocks Mystery genre tier');
  assert.ok(result.totalUnlocked === result.current.length + result.previous.length);

  // Every unlocked current milestone must have a distinct bespoke icon key (zero duplicate medals)
  const iconKeys = result.current.map((m) => m.icon);
  assert.equal(
    new Set(iconKeys).size,
    iconKeys.length,
    `Expected every current milestone to have a distinct icon key, got: ${iconKeys.join(', ')}`
  );
});

test('computeProfileStats scopes topPlatform strictly to games (never MyAnimeList) and derives topStudio for anime', () => {
  const animeOnly: GameItem[] = [
    makeAnime({ id: 1, developer: 'Shaft', platform: 'MyAnimeList' }),
    makeAnime({ id: 2, developer: 'Shaft', platform: 'MyAnimeList' }),
    makeAnime({ id: 3, developer: 'Madhouse', platform: 'MyAnimeList' }),
  ];

  const animeStats = computeProfileStats(animeOnly);
  assert.equal(animeStats.topPlatform, null);
  assert.equal(animeStats.topStudio, 'Shaft');

  const mixed: GameItem[] = [
    ...animeOnly,
    {
      ...makeAnime({ id: 10 }),
      mediaType: 'game',
      title: 'Hollow Knight',
      developer: 'Team Cherry',
      platform: 'PC (Steam)',
    },
  ];
  const mixedStats = computeProfileStats(mixed);
  assert.equal(mixedStats.topPlatform, 'PC (Steam)');
  assert.equal(mixedStats.topStudio, 'Shaft');
});

import assert from 'node:assert/strict';
import test from 'node:test';
import type { GameItem } from './games-logic.ts';
import {
  buildAnimeWatchDatesMap,
  resolveAnimeCardWatchDate,
} from './completion-dates.ts';

function makeItem(overrides: Partial<GameItem>): GameItem {
  return {
    id: 1,
    mediaType: 'anime',
    title: 'Sample Anime',
    developer: 'Studio',
    platform: 'MyAnimeList',
    genre: 'Drama',
    releaseYear: 2024,
    status: 'playing',
    rating: null,
    hoursPlayed: 0,
    isFavorite: false,
    coverUrl: null,
    accentTone: 'slate',
    summary: '',
    notes: '',
    createdAt: '2025-01-10T00:00:00.000Z',
    updatedAt: '2025-02-15T00:00:00.000Z',
    episodesWatched: 4,
    totalEpisodes: 12,
    externalId: 'mal:1001',
    sessions: [],
    goals: [],
    achievements: [],
    ...overrides,
  };
}

test('buildAnimeWatchDatesMap precomputes stable watch dates for anime only', () => {
  const completedAnime = makeItem({
    id: 10,
    status: 'completed',
    externalId: 'mal:500',
  });
  const watchingAnime = makeItem({
    id: 11,
    status: 'playing',
    externalId: 'mal:501',
    episodesWatched: 3,
  });
  const gameItem = makeItem({
    id: 12,
    mediaType: 'game',
    status: 'completed',
    externalId: null,
  });
  const externalWithoutDates = makeItem({
    id: 13,
    status: 'completed',
    externalId: 'mal:502',
  });

  const completionDates = { 'mal:500': '2026-03-20' };
  const activityDates = { 'mal:501': '2026-04-02' };

  const map = buildAnimeWatchDatesMap(
    [completedAnime, watchingAnime, gameItem, externalWithoutDates],
    completionDates,
    activityDates
  );

  assert.equal(map.size, 2);
  assert.deepEqual(map.get(10), { isoDate: '2026-03-20', kind: 'completed' });
  assert.deepEqual(map.get(11), { isoDate: '2026-04-02', kind: 'watched' });
  assert.equal(map.get(12), undefined);
  assert.equal(map.get(13), undefined);

  // Repeated lookups return the exact same object reference (preserving React.memo)
  assert.strictEqual(map.get(10), map.get(10));
  assert.deepEqual(
    map.get(10),
    resolveAnimeCardWatchDate(completedAnime, completionDates, activityDates)
  );
});

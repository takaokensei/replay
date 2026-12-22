import test from 'node:test';
import assert from 'node:assert/strict';
import type { GameFormInput, GameItem } from './games-logic.ts';
import {
  buildNonDestructiveQuickSyncPlan,
  computeAnnualGoalStats,
  computeShiftSelectRange,
  formatNextAiringCountdown,
  resolveQuickSyncUsernameForProfile,
  shouldCommitQuickSyncResult,
} from './library-features.ts';

function makeItem(overrides: Partial<GameItem>): GameItem {
  return {
    id: 1,
    mediaType: 'anime',
    title: 'Frieren',
    platform: 'MyAnimeList',
    genre: 'Fantasy',
    status: 'completed',
    rating: 5,
    hoursPlayed: 0,
    episodesWatched: 28,
    totalEpisodes: 28,
    releaseYear: 2023,
    developer: 'Madhouse',
    coverUrl: 'https://custom.example/frieren.jpg',
    summary: 'Custom user summary',
    notes: 'My personal notes',
    isFavorite: true,
    accentTone: 'blue',
    externalId: 'mal:52991',
    sessions: [],
    goals: [],
    achievements: [],
    createdAt: '2026-01-10T12:00:00.000Z',
    updatedAt: '2026-03-14T12:00:00.000Z',
    ...overrides,
  };
}

test('computeShiftSelectRange selects inclusive range in both directions', () => {
  const ids = [10, 20, 30, 40, 50];
  const forward = computeShiftSelectRange(ids, 20, 40, new Set([20]));
  assert.deepEqual([...forward], [20, 30, 40]);

  const backward = computeShiftSelectRange(ids, 40, 20, new Set([10]));
  assert.deepEqual([...backward].sort((a, b) => a - b), [10, 20, 30, 40]);
});

test('formatNextAiringCountdown formats localized countdowns and returns null for past timestamps', () => {
  const nowMs = Date.UTC(2026, 5, 1, 12, 0, 0);
  const in2d5h = Math.floor(nowMs / 1000) + 2 * 86400 + 5 * 3600 + 120;

  assert.equal(
    formatNextAiringCountdown(in2d5h, 10, 'pt-BR', nowMs),
    'Próx. ep 10 em 2d 5h'
  );
  assert.equal(
    formatNextAiringCountdown(in2d5h, 10, 'en', nowMs),
    'Next ep 10 in 2d 5h'
  );
  assert.equal(
    formatNextAiringCountdown(in2d5h, 10, 'ja', nowMs),
    '次話 Ep.10 まで 2日 5時間'
  );
  assert.equal(
    formatNextAiringCountdown(Math.floor(nowMs / 1000) - 60, 10, 'en', nowMs),
    null
  );
});

test('buildNonDestructiveQuickSyncPlan updates progress without overwriting cover, notes, or summary', () => {
  const existing = [
    makeItem({
      id: 7,
      title: 'Black Clover',
      externalId: 'mal:34572',
      status: 'playing',
      episodesWatched: 8,
      totalEpisodes: 12,
      rating: 4,
      coverUrl: 'https://my-custom-cover.jpg',
      notes: 'Keep these personal notes!',
      summary: 'Keep my custom summary',
    }),
  ];

  const imported: GameFormInput[] = [
    {
      mediaType: 'anime',
      title: 'Black Clover',
      platform: 'MyAnimeList',
      genre: 'Fantasy',
      status: 'playing',
      rating: 5,
      hoursPlayed: 0,
      episodesWatched: 10,
      totalEpisodes: 12,
      releaseYear: 2026,
      developer: 'Pierrot',
      coverUrl: 'https://mal-default.jpg',
      summary: 'MAL overwritten summary',
      notes: '',
      isFavorite: false,
      accentTone: 'blue',
      externalId: 'mal:34572',
    },
    {
      mediaType: 'anime',
      title: 'Brand New Show',
      platform: 'MyAnimeList',
      genre: 'Action',
      status: 'wishlist',
      rating: null,
      hoursPlayed: 0,
      episodesWatched: 0,
      totalEpisodes: 12,
      releaseYear: 2026,
      developer: 'MAPPA',
      coverUrl: '',
      summary: '',
      notes: '',
      isFavorite: false,
      accentTone: 'slate',
      externalId: 'mal:999999',
    },
  ];

  const plan = buildNonDestructiveQuickSyncPlan(existing, imported);
  assert.equal(plan.updates.length, 1);
  assert.equal(plan.updates[0].id, 7);
  assert.deepEqual(plan.updates[0].patch, {
    episodesWatched: 10,
    rating: 5,
  });
  assert.equal('coverUrl' in plan.updates[0].patch, false);
  assert.equal('notes' in plan.updates[0].patch, false);
  assert.equal('summary' in plan.updates[0].patch, false);
  assert.equal(plan.newItems.length, 1);
  assert.equal(plan.newItems[0].title, 'Brand New Show');
});

test('computeAnnualGoalStats counts verified yearly completions and excludes undated bulk-imported MAL anime', () => {
  const items = [
    makeItem({
      id: 1,
      mediaType: 'anime',
      externalId: 'mal:52991',
      status: 'completed',
      updatedAt: '2026-12-10T10:00:00.000Z',
    }),
    makeItem({
      id: 2,
      mediaType: 'anime',
      externalId: 'mal:1535',
      status: 'completed',
      updatedAt: '2026-12-10T10:00:00.000Z',
    }),
    makeItem({
      id: 6,
      mediaType: 'anime',
      externalId: 'mal:99901',
      status: 'completed',
      updatedAt: '2026-12-10T10:00:00.000Z',
    }),
    makeItem({
      id: 3,
      mediaType: 'game',
      platform: 'PlayStation 5',
      externalId: null,
      status: 'completed',
      updatedAt: '2026-05-05T10:00:00.000Z',
    }),
    makeItem({
      id: 4,
      mediaType: 'anime',
      externalId: 'mal:21',
      status: 'playing',
      updatedAt: '2026-05-06T10:00:00.000Z',
    }),
    makeItem({
      id: 5,
      mediaType: 'anime',
      externalId: 'mal:11061',
      status: 'completed',
      updatedAt: '2026-12-10T10:00:00.000Z',
    }),
  ];

  const completionDates = {
    'mal:52991': '2026-02-12',
    'mal:1535': '2026-02-20',
    'mal:11061': '2025-11-01',
  };

  const stats = computeAnnualGoalStats(
    items,
    {
      year: 2026,
      animeTarget: 10,
      gamesTarget: 4,
    },
    completionDates
  );

  assert.equal(stats.animeCompleted, 2);
  assert.equal(stats.gamesCompleted, 1);
  assert.equal(stats.animePct, 20);
  assert.equal(stats.gamesPct, 25);
  assert.equal(stats.months[1].anime, 2);
  assert.equal(stats.months[4].games, 1);
  assert.equal(stats.months[11].total, 0);
  assert.equal(stats.undatedCompletedAnimeCount, 1);
  assert.equal(stats.availableYears.includes(2025), true);
  assert.equal(stats.availableYears.includes(2026), true);
  assert.equal(stats.maxMonthTotal, 2);
});

test('resolveQuickSyncUsernameForProfile clears stale username on profiles without MAL handle', () => {
  assert.equal(resolveQuickSyncUsernameForProfile('  cauavitor  '), 'cauavitor');
  assert.equal(resolveQuickSyncUsernameForProfile(null), '');
  assert.equal(resolveQuickSyncUsernameForProfile(undefined), '');
  assert.equal(resolveQuickSyncUsernameForProfile('   '), '');
});

test('shouldCommitQuickSyncResult rejects stale writes after a profile switch', () => {
  assert.equal(shouldCommitQuickSyncResult('profile-a', 'profile-a'), true);
  assert.equal(shouldCommitQuickSyncResult('profile-a', 'profile-b'), false);
  assert.equal(shouldCommitQuickSyncResult('', 'profile-a'), false);
});

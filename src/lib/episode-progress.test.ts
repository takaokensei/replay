import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeEpisodeDeltaUpdate,
  computeEpisodeTargetUpdate,
  formatRemainingDuration,
  getEpisodeProgressMeta,
} from './episode-progress';
import type { GameItem } from './games-logic';

function makeAnime(overrides: Partial<GameItem> = {}): GameItem {
  return {
    id: 42,
    title: 'Sousou no Frieren',
    mediaType: 'anime',
    platform: 'MyAnimeList',
    genre: 'Fantasia',
    status: 'playing',
    rating: 5,
    hoursPlayed: 0,
    episodesWatched: 12,
    totalEpisodes: 28,
    releaseYear: 2023,
    developer: 'Madhouse',
    coverUrl: '',
    summary: '',
    notes: '',
    sessions: [],
    goals: [],
    achievements: [],
    isFavorite: false,
    accentTone: 'slate',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

test('computeEpisodeTargetUpdate advances episodes, auto-completes at total, and creates exact undoPatch', () => {
  const anime = makeAnime({ episodesWatched: 27, totalEpisodes: 28 });
  const finish = computeEpisodeTargetUpdate(anime, 28);

  assert.equal(finish.changed, true);
  assert.equal(finish.nextValue, 28);
  assert.equal(finish.delta, 1);
  assert.equal(finish.nextStatus, 'completed');
  assert.equal(finish.completedNow, true);
  assert.equal(finish.reopenedNow, false);
  assert.deepEqual(finish.patch, { episodesWatched: 28, status: 'completed' });
  assert.deepEqual(finish.undoPatch, { episodesWatched: 27, status: 'playing' });
});

test('computeEpisodeTargetUpdate reopens completed anime when stepping back below total', () => {
  const completed = makeAnime({
    episodesWatched: 28,
    totalEpisodes: 28,
    status: 'completed',
  });
  const steppedBack = computeEpisodeDeltaUpdate(completed, -1);

  assert.equal(steppedBack.changed, true);
  assert.equal(steppedBack.nextValue, 27);
  assert.equal(steppedBack.delta, -1);
  assert.equal(steppedBack.nextStatus, 'playing');
  assert.equal(steppedBack.reopenedNow, true);
  assert.deepEqual(steppedBack.patch, { episodesWatched: 27, status: 'playing' });
  assert.deepEqual(steppedBack.undoPatch, {
    episodesWatched: 28,
    status: 'completed',
  });
});

test('computeEpisodeTargetUpdate clamps bounds, promotes wishlist/paused, and handles ongoing series', () => {
  const wishlist = makeAnime({
    status: 'wishlist',
    episodesWatched: 0,
    totalEpisodes: 12,
  });
  const started = computeEpisodeTargetUpdate(wishlist, 3);
  assert.equal(started.changed, true);
  assert.equal(started.nextStatus, 'playing');
  assert.deepEqual(started.patch, { episodesWatched: 3, status: 'playing' });
  assert.deepEqual(started.undoPatch, { episodesWatched: 0, status: 'wishlist' });

  const clampedHigh = computeEpisodeTargetUpdate(wishlist, 999);
  assert.equal(clampedHigh.nextValue, 12);
  assert.equal(clampedHigh.nextStatus, 'completed');

  const clampedLow = computeEpisodeTargetUpdate(makeAnime({ episodesWatched: 2 }), -10);
  assert.equal(clampedLow.nextValue, 0);

  const ongoing = makeAnime({
    title: 'One Piece',
    episodesWatched: 1167,
    totalEpisodes: null,
  });
  const nextOngoing = computeEpisodeDeltaUpdate(ongoing, 1);
  assert.equal(nextOngoing.nextValue, 1168);
  assert.equal(nextOngoing.nextStatus, 'playing');
  assert.equal(nextOngoing.completedNow, false);
});

test('computeEpisodeTargetUpdate is a no-op when target equals current value or item is a game', () => {
  const anime = makeAnime({ episodesWatched: 12, totalEpisodes: 28 });
  assert.equal(computeEpisodeTargetUpdate(anime, 12).changed, false);

  const game = makeAnime({ mediaType: 'game' });
  assert.equal(computeEpisodeTargetUpdate(game, 13).changed, false);
});

test('getEpisodeProgressMeta calculates determinate ratio, shiftStep, smart quickDeltas, and remaining time', () => {
  const midSeason = getEpisodeProgressMeta(
    makeAnime({ episodesWatched: 18, totalEpisodes: 24 })
  );
  assert.equal(midSeason.watched, 18);
  assert.equal(midSeason.total, 24);
  assert.equal(midSeason.nextEpisode, 19);
  assert.equal(midSeason.remaining, 6);
  assert.equal(midSeason.percent, 75);
  assert.equal(midSeason.shiftStep, 5);
  assert.deepEqual(midSeason.quickDeltas, [2, 3, 5]);
  assert.equal(midSeason.remainingMinutes, 144);

  const nearEnd = getEpisodeProgressMeta(
    makeAnime({ episodesWatched: 22, totalEpisodes: 24 })
  );
  assert.deepEqual(nearEnd.quickDeltas, []);

  const longRunning = getEpisodeProgressMeta(
    makeAnime({ episodesWatched: 1167, totalEpisodes: null })
  );
  assert.equal(longRunning.shiftStep, 10);
  assert.equal(longRunning.remaining, null);
  assert.equal(longRunning.remainingMinutes, null);
});

test('formatRemainingDuration formats hours and minutes across locales', () => {
  assert.equal(formatRemainingDuration(144, 'pt-BR'), '~2h 24m');
  assert.equal(formatRemainingDuration(48, 'en'), '~48 min');
  assert.equal(formatRemainingDuration(120, 'pt-BR'), '~2h');
  assert.equal(formatRemainingDuration(144, 'ja'), '約2時間24分');
  assert.equal(formatRemainingDuration(0, 'pt-BR'), null);
  assert.equal(formatRemainingDuration(null, 'en'), null);
});

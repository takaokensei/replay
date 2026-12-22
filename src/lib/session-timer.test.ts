import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLoggedGameSession,
  computeSessionLogHours,
  formatSessionClock,
  getElapsedSessionMs,
  isLiveSessionForProfile,
  isSessionRunning,
  loadLivePlaySession,
  pausePlaySession,
  resolveLiveSessionTarget,
  resumePlaySession,
  saveLivePlaySession,
  startPlaySession,
  type StorageLike,
} from './session-timer.ts';
import type { GameItem } from './games-logic.ts';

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

test('play session lifecycle tracks elapsed time accurately across pause and resume', () => {
  const t0 = 1_700_000_000_000;
  const started = startPlaySession(
    { id: 1, title: 'Elden Ring', coverUrl: 'https://example.com/er.jpg' },
    'profile-default',
    t0
  );
  assert.equal(isSessionRunning(started), true);
  assert.equal(getElapsedSessionMs(started, t0 + 90_000), 90_000);

  const paused = pausePlaySession(started, t0 + 90_000);
  assert.equal(isSessionRunning(paused), false);
  // Time does not advance while paused
  assert.equal(getElapsedSessionMs(paused, t0 + 600_000), 90_000);

  const resumed = resumePlaySession(paused, t0 + 600_000);
  assert.equal(isSessionRunning(resumed), true);
  assert.equal(getElapsedSessionMs(resumed, t0 + 660_000), 150_000);
});

test('formatSessionClock formats sub-hour and multi-hour durations cleanly', () => {
  assert.equal(formatSessionClock(0), '00:00');
  assert.equal(formatSessionClock(65_000), '01:05');
  assert.equal(formatSessionClock(3_661_000), '1:01:01');
  assert.equal(formatSessionClock(-500), '00:00');
});

test('computeSessionLogHours and buildLoggedGameSession compute clean diary records', () => {
  assert.equal(computeSessionLogHours(0), 0);
  assert.equal(computeSessionLogHours(30_000), 0.1);
  assert.equal(computeSessionLogHours(90 * 60 * 1000), 1.5);

  const logged = buildLoggedGameSession({
    elapsedMs: 90 * 60 * 1000,
    note: '  Defeated Malenia  ',
    defaultNote: 'Play session',
    nowMs: 1_700_000_123_000,
  });
  assert.equal(logged.session.hours, 1.5);
  assert.equal(logged.session.note, 'Defeated Malenia');
  assert.equal(logged.addedWholeHours, 2);

  const shortLogged = buildLoggedGameSession({
    elapsedMs: 25_000,
    note: '',
    defaultNote: 'Play session',
    nowMs: 1_700_000_123_000,
  });
  assert.equal(shortLogged.session.hours, 0.1);
  assert.equal(shortLogged.session.note, 'Play session');
  assert.equal(shortLogged.addedWholeHours, 0);
});

test('saveLivePlaySession and loadLivePlaySession round-trip cleanly and handle clear', () => {
  const storage = createMemoryStorage();
  const s = startPlaySession(
    { id: 42, title: 'Hades II', coverUrl: null },
    'profile-main',
    10_000
  );
  saveLivePlaySession(s, storage);

  const loaded = loadLivePlaySession(storage);
  assert.ok(loaded);
  assert.equal(loaded.gameId, 42);
  assert.equal(loaded.gameTitle, 'Hades II');
  assert.equal(loaded.profileId, 'profile-main');

  saveLivePlaySession(null, storage);
  assert.equal(loadLivePlaySession(storage), null);
});

test('isLiveSessionForProfile and resolveLiveSessionTarget prevent cross-profile corruption and missing-game silent loss', () => {
  const session = startPlaySession(
    { id: 1, title: 'Elden Ring', coverUrl: null },
    'profile-a',
    10_000
  );

  const profileBGame: GameItem = {
    id: 1,
    mediaType: 'game',
    title: 'Hollow Knight',
    platform: 'PC',
    genre: 'Metroidvania',
    status: 'playing',
    rating: 5,
    hoursPlayed: 12,
    releaseYear: 2017,
    developer: 'Team Cherry',
    coverUrl: null,
    summary: '',
    notes: '',
    isFavorite: false,
    accentTone: 'slate',
    sessions: [],
    goals: [],
    achievements: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  assert.equal(isLiveSessionForProfile(session, 'profile-a'), true);
  assert.equal(isLiveSessionForProfile(session, 'profile-b'), false);
  assert.equal(isLiveSessionForProfile(null, 'profile-a'), false);

  // Even when Profile B has a game with the exact same local numeric ID (id: 1),
  // resolveLiveSessionTarget rejects with profile-mismatch.
  const mismatch = resolveLiveSessionTarget(
    session,
    'profile-b',
    new Map([[1, profileBGame]])
  );
  assert.deepEqual(mismatch, { ok: false, reason: 'profile-mismatch' });

  // When on the owning profile but the game was deleted, report game-not-found
  // instead of silently discarding the session.
  const missing = resolveLiveSessionTarget(session, 'profile-a', new Map());
  assert.deepEqual(missing, { ok: false, reason: 'game-not-found' });

  // When on the owning profile and the game exists, resolve cleanly.
  const matched = resolveLiveSessionTarget(
    session,
    'profile-a',
    new Map([[1, { ...profileBGame, title: 'Elden Ring' }]])
  );
  assert.equal(matched.ok, true);
  if (matched.ok) {
    assert.equal(matched.game.title, 'Elden Ring');
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLoggedGameSession,
  computeSessionLogHours,
  formatSessionClock,
  getElapsedSessionMs,
  isSessionRunning,
  loadLivePlaySession,
  pausePlaySession,
  resumePlaySession,
  saveLivePlaySession,
  startPlaySession,
  type StorageLike,
} from './session-timer.ts';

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

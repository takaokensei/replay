import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PLAYER_PREFERENCES,
  clearEpisodeResume,
  computeResumablePosition,
  convertSrtToWebVtt,
  formatMediaTrackLabel,
  loadEpisodeResume,
  loadEpisodeSubtitleOffset,
  loadPlayerPreferences,
  saveEpisodeResume,
  saveEpisodeSubtitleOffset,
  savePlayerPreferences,
  type StorageLike,
} from './player-prefs.ts';

function createMemoryStorage(): StorageLike {
  const data = new Map<string, string>();
  return {
    getItem(key) {
      return data.has(key) ? data.get(key)! : null;
    },
    setItem(key, value) {
      data.set(key, value);
    },
  };
}

test('player preferences persist and sanitize invalid fields cleanly', () => {
  const store = createMemoryStorage();
  assert.deepEqual(loadPlayerPreferences(store), DEFAULT_PLAYER_PREFERENCES);

  const saved = savePlayerPreferences(
    {
      volume: 0.72,
      muted: true,
      playbackRate: 1.25,
      autoplayNext: false,
      seekIntervalSeconds: 15,
      subtitleSize: 'xlarge',
      subtitleStyle: 'outline',
      subtitleFontFamily: 'rounded',
      subtitleColor: 'yellow',
      subtitleBottomPosition: 'high',
    },
    store
  );
  assert.equal(saved.volume, 0.72);
  assert.equal(saved.muted, true);
  assert.equal(saved.playbackRate, 1.25);
  assert.equal(saved.autoplayNext, false);
  assert.equal(saved.seekIntervalSeconds, 15);
  assert.equal(saved.subtitleSize, 'xlarge');
  assert.equal(saved.subtitleStyle, 'outline');
  assert.equal(saved.subtitleFontFamily, 'rounded');
  assert.equal(saved.subtitleColor, 'yellow');
  assert.equal(saved.subtitleBottomPosition, 'high');

  const reloaded = loadPlayerPreferences(store);
  assert.deepEqual(reloaded, saved);

  // Per-profile preferences stay isolated from default profile
  const profileSaved = savePlayerPreferences(
    { subtitleColor: 'ice', subtitleFontFamily: 'serif' },
    store,
    'profile-tv'
  );
  assert.equal(profileSaved.subtitleColor, 'ice');
  assert.equal(loadPlayerPreferences(store).subtitleColor, 'yellow');
  assert.equal(loadPlayerPreferences(store, 'profile-tv').subtitleColor, 'ice');

  // Corrupted JSON falls back cleanly
  store.setItem('replay:player-prefs:v1', '{broken');
  assert.deepEqual(loadPlayerPreferences(store), DEFAULT_PLAYER_PREFERENCES);
});

test('episode resume saves mid-episode timestamps and clears on completion', () => {
  const store = createMemoryStorage();
  saveEpisodeResume('drive:ep19', 425, 1440, store, 1000);
  assert.equal(loadEpisodeResume('drive:ep19', store), 425);

  // Near-start timestamps (< 8s) are ignored
  saveEpisodeResume('drive:ep20', 4, 1440, store, 2000);
  assert.equal(loadEpisodeResume('drive:ep20', store), 0);

  // Near-end (>= 92% completion) clears existing resume point
  saveEpisodeResume('drive:ep19', 1360, 1440, store, 3000);
  assert.equal(loadEpisodeResume('drive:ep19', store), 0);

  // Manual clear removes entry
  saveEpisodeResume('drive:ep21', 600, 1440, store, 4000);
  assert.equal(loadEpisodeResume('drive:ep21', store), 600);
  clearEpisodeResume('drive:ep21', store);
  assert.equal(loadEpisodeResume('drive:ep21', store), 0);

  assert.equal(
    computeResumablePosition({ positionSeconds: 120, durationSeconds: 1440, updatedAt: 1 }),
    120
  );
});

test('convertSrtToWebVtt converts SubRip timestamps and preserves existing WebVTT', () => {
  const srt = `\uFEFF1\r\n00:00:01,250 --> 00:00:04,500\r\nI have no enemies.\r\n\r\n2\r\n00:00:05,000 --> 00:00:07,200\r\nNot a single one.`;
  const vtt = convertSrtToWebVtt(srt);
  assert.equal(vtt.startsWith('WEBVTT\n\n'), true);
  assert.equal(vtt.includes('00:00:01.250 --> 00:00:04.500'), true);
  assert.equal(vtt.includes('I have no enemies.'), true);

  const existingVtt = 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHello';
  assert.equal(convertSrtToWebVtt(existingVtt), `${existingVtt}\n`);
});

test('formatMediaTrackLabel formats language, title, channels, and codec cleanly', () => {
  assert.equal(
    formatMediaTrackLabel(
      { streamIndex: 1, language: 'jpn', title: 'Original', codec: 'aac', channels: 2 },
      0
    ),
    'Japanese · Original (2.0 · AAC)'
  );
  assert.equal(
    formatMediaTrackLabel(
      { streamIndex: 2, language: 'por', title: 'Português (BR)', codec: 'ass' },
      1
    ),
    'Português (BR) (ASS)'
  );
  assert.equal(
    formatMediaTrackLabel(
      { streamIndex: 3, language: null, title: null, codec: null },
      2
    ),
    'Track 3'
  );
});

test('per-episode subtitle sync offsets persist, round cleanly, and clear at zero', () => {
  const store = createMemoryStorage();
  assert.equal(loadEpisodeSubtitleOffset('drive:ep02', store), 0);

  saveEpisodeSubtitleOffset('drive:ep02', 1.37, store, 1000);
  assert.equal(loadEpisodeSubtitleOffset('drive:ep02', store), 1.35);

  saveEpisodeSubtitleOffset('drive:ep02', -22, store, 2000);
  assert.equal(loadEpisodeSubtitleOffset('drive:ep02', store), -15);

  saveEpisodeSubtitleOffset('drive:ep02', 0, store, 3000);
  assert.equal(loadEpisodeSubtitleOffset('drive:ep02', store), 0);
});

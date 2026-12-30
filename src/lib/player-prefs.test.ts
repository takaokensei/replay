import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PLAYER_PREFERENCES,
  SUBTITLE_COLOR_HEX_MAP,
  SUBTITLE_FONT_CSS_MAP,
  clearEpisodeResume,
  computeResumablePosition,
  convertSrtToWebVtt,
  formatMediaTrackLabel,
  loadEpisodeResume,
  loadEpisodeSubtitleOffset,
  loadPlayerPreferences,
  resolveSubtitlePreviewStyle,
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
  assert.equal(DEFAULT_PLAYER_PREFERENCES.audioAssistedSubtitleTranslation, false);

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
      audioAssistedSubtitleTranslation: true,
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
  assert.equal(saved.audioAssistedSubtitleTranslation, true);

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

test('resolveSubtitlePreviewStyle maps all subtitle sizes, positions, visual styles, fonts, and colors', () => {
  const defaults = resolveSubtitlePreviewStyle(DEFAULT_PLAYER_PREFERENCES);
  assert.deepEqual(defaults, {
    fontSizeClass: 'text-[17px]',
    positionClass: 'bottom-7',
    boxClass: 'px-2 py-0.5',
    textShadow: '0 2px 6px rgba(0,0,0,0.95), 0 0 2px rgba(0,0,0,0.9)',
    fontFamily: SUBTITLE_FONT_CSS_MAP.system,
    color: SUBTITLE_COLOR_HEX_MAP.white,
  });

  const highContrastLarge = resolveSubtitlePreviewStyle({
    subtitleSize: 'large',
    subtitleBottomPosition: 'high',
    subtitleStyle: 'high-contrast',
    subtitleFontFamily: 'cinema',
    subtitleColor: 'yellow',
  });
  assert.equal(highContrastLarge.fontSizeClass, 'text-[21px]');
  assert.equal(highContrastLarge.positionClass, 'bottom-12');
  assert.equal(highContrastLarge.boxClass, 'bg-black/90 px-3.5 py-1 rounded-[8px]');
  assert.equal(highContrastLarge.textShadow, '0 1px 2px rgba(0,0,0,0.7)');
  assert.equal(highContrastLarge.fontFamily, SUBTITLE_FONT_CSS_MAP.cinema);
  assert.equal(highContrastLarge.color, SUBTITLE_COLOR_HEX_MAP.yellow);

  const glassSmall = resolveSubtitlePreviewStyle({
    subtitleSize: 'small',
    subtitleBottomPosition: 'low',
    subtitleStyle: 'glass',
    subtitleFontFamily: 'mono',
    subtitleColor: 'ice',
  });
  assert.equal(glassSmall.fontSizeClass, 'text-[14px]');
  assert.equal(glassSmall.positionClass, 'bottom-3');
  assert.equal(
    glassSmall.boxClass,
    'bg-black/55 backdrop-blur-md px-3.5 py-1 rounded-[10px] border border-white/15'
  );
  assert.equal(glassSmall.fontFamily, SUBTITLE_FONT_CSS_MAP.mono);
  assert.equal(glassSmall.color, SUBTITLE_COLOR_HEX_MAP.ice);

  const outlineXLarge = resolveSubtitlePreviewStyle({
    subtitleSize: 'xlarge',
    subtitleBottomPosition: 'normal',
    subtitleStyle: 'outline',
    subtitleFontFamily: 'serif',
    subtitleColor: 'white',
  });
  assert.equal(outlineXLarge.fontSizeClass, 'text-[25px]');
  assert.equal(outlineXLarge.positionClass, 'bottom-7');
  assert.equal(outlineXLarge.boxClass, 'px-2 py-0.5');
  assert.equal(
    outlineXLarge.textShadow,
    '-1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000, 0 2px 8px rgba(0,0,0,0.95)'
  );
  assert.equal(outlineXLarge.fontFamily, SUBTITLE_FONT_CSS_MAP.serif);
});

test('episode resume and subtitle offset storage recover from QuotaExceededError by evicting oldest entries', () => {
  const data = new Map<string, string>();
  const tightStore: StorageLike = {
    getItem(key) {
      return data.has(key) ? data.get(key)! : null;
    },
    setItem(key, value) {
      // Allow up to ~480 bytes per key so 12 entries overflow while trimmed halves succeed
      if (value.length > 480) {
        throw new Error('QuotaExceededError');
      }
      data.set(key, value);
    },
  };

  for (let i = 1; i <= 12; i += 1) {
    saveEpisodeResume(`drive:ep${i}`, 120 + i, 1440, tightStore, i * 1000);
    saveEpisodeSubtitleOffset(`drive:ep${i}`, 0.5, tightStore, i * 1000);
  }

  // Newest episode progress & subtitle offset must survive quota eviction
  assert.equal(loadEpisodeResume('drive:ep12', tightStore), 132);
  assert.equal(loadEpisodeSubtitleOffset('drive:ep12', tightStore), 0.5);
  // Oldest entries were evicted to make room
  assert.equal(loadEpisodeResume('drive:ep1', tightStore), 0);
});



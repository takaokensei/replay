import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPlayerPrefsPatchFromOnboarding,
  loadOnboardingState,
  mapLocaleToDefaultSubtitleLang,
  markOnboardingCompleted,
  resolvePreferredMediaType,
  resolveSubtitleMatchTokens,
  sanitizeOnboardingState,
  shouldShowFirstRunOnboarding,
  type OnboardingDraft,
} from './onboarding.ts';
import type { StorageLike } from './player-prefs.ts';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

test('shouldShowFirstRunOnboarding shows once for new users and respects query overrides', () => {
  const storage = createMemoryStorage();
  assert.equal(shouldShowFirstRunOnboarding(storage, ''), true);
  assert.equal(shouldShowFirstRunOnboarding(storage, '?autostart=1'), false);

  markOnboardingCompleted(
    {
      preferredMediaHome: 'anime',
      tasteProfile: {
        favoriteVibes: ['psychological', 'scifi'],
        pacingPreference: 'short',
        avoidSpoilers: true,
      },
    },
    storage
  );

  assert.equal(shouldShowFirstRunOnboarding(storage, ''), false);
  assert.equal(shouldShowFirstRunOnboarding(storage, '?onboarding=1'), true);
});

test('markOnboardingCompleted persists sanitized state per profile', () => {
  const storage = createMemoryStorage();
  const saved = markOnboardingCompleted(
    {
      preferredMediaHome: 'game',
      tasteProfile: {
        favoriteVibes: ['narrativeRpg', 'indie', 'narrativeRpg'],
        pacingPreference: 'long',
        avoidSpoilers: false,
      },
    },
    storage,
    'profile-custom',
    '2026-12-10T12:00:00.000Z'
  );

  assert.equal(saved.completed, true);
  assert.equal(saved.preferredMediaHome, 'game');
  assert.deepEqual(saved.tasteProfile.favoriteVibes, ['narrativeRpg', 'indie']);
  assert.equal(saved.tasteProfile.avoidSpoilers, false);

  const loaded = loadOnboardingState(storage, 'profile-custom');
  assert.deepEqual(loaded, saved);
});

test('sanitizeOnboardingState handles malformed input safely', () => {
  const sanitized = sanitizeOnboardingState({
    completed: true,
    preferredMediaHome: 'invalid-home',
    tasteProfile: {
      favoriteVibes: ['fantasy', 'unknown-tag', 42, 'thriller'],
      pacingPreference: 'ultra',
      avoidSpoilers: 'yes',
    },
  });

  assert.equal(sanitized.completed, true);
  assert.equal(sanitized.preferredMediaHome, 'anime');
  assert.deepEqual(sanitized.tasteProfile.favoriteVibes, ['fantasy', 'thriller']);
  assert.equal(sanitized.tasteProfile.pacingPreference, 'any');
  assert.equal(sanitized.tasteProfile.avoidSpoilers, true);
});

test('resolveSubtitleMatchTokens expands language aliases for Cinema Player matching', () => {
  assert.ok(resolveSubtitleMatchTokens('por', 'en').includes('pob'));
  assert.ok(resolveSubtitleMatchTokens('por', 'en').includes('pt-br'));
  assert.ok(resolveSubtitleMatchTokens('eng', 'pt-BR').includes('english'));
  assert.ok(resolveSubtitleMatchTokens('jpn', 'pt-BR').includes('japanese'));
  assert.deepEqual(resolveSubtitleMatchTokens('off', 'pt-BR'), []);
  assert.equal(resolveSubtitleMatchTokens('auto', 'pt-BR')[0], 'pob');
  assert.equal(resolveSubtitleMatchTokens('auto', 'ja')[0], 'jpn');
});

test('buildPlayerPrefsPatchFromOnboarding disables auto-translate when subtitles are off', () => {
  const baseDraft: OnboardingDraft = {
    locale: 'pt-BR',
    preferredMediaHome: 'anime',
    preferredAudioLang: 'jpn',
    preferredSubtitleLang: 'por',
    autoTranslateSubtitles: true,
    subtitleTranslationMode: 'smart',
    subtitleStyle: 'glass',
    subtitleSize: 'large',
    subtitleFontFamily: 'rounded',
    subtitleColor: 'yellow',
    subtitleBottomPosition: 'normal',
    tasteProfile: {
      favoriteVibes: ['fantasy'],
      pacingPreference: 'any',
      avoidSpoilers: true,
    },
  };

  const enabledPatch = buildPlayerPrefsPatchFromOnboarding(baseDraft);
  assert.equal(enabledPatch.autoTranslateSubtitles, true);
  assert.equal(enabledPatch.subtitleTranslationMode, 'smart');
  assert.equal(enabledPatch.subtitleStyle, 'glass');

  const offPatch = buildPlayerPrefsPatchFromOnboarding({
    ...baseDraft,
    preferredSubtitleLang: 'off',
  });
  assert.equal(offPatch.autoTranslateSubtitles, false);
  assert.equal(offPatch.subtitleTranslationMode, 'off');
});

test('mapLocaleToDefaultSubtitleLang and resolvePreferredMediaType work deterministically', () => {
  assert.equal(mapLocaleToDefaultSubtitleLang('pt-BR'), 'por');
  assert.equal(mapLocaleToDefaultSubtitleLang('en'), 'eng');
  assert.equal(mapLocaleToDefaultSubtitleLang('ja'), 'jpn');

  assert.equal(resolvePreferredMediaType('anime', 'game'), 'anime');
  assert.equal(resolvePreferredMediaType('game', 'anime'), 'game');
  assert.equal(resolvePreferredMediaType('both', 'anime'), 'anime');
});

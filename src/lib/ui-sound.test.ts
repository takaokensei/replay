import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyInteractiveAudioTarget,
  computeRapidNavigationGainScale,
  playAppleUiSound,
  shouldPlayUiSound,
  type AudioContextLike,
  type AudioTargetLike,
} from './ui-sound.ts';
import { shouldDefaultUiSoundsEnabled } from './api.ts';

function makeTarget(opts: {
  tagName?: string;
  role?: string;
  type?: string;
  ariaChecked?: string;
  disabled?: boolean;
  dataUiSound?: string;
  insideCard?: boolean;
  insideOptOut?: boolean;
}): AudioTargetLike {
  const attrs: Record<string, string | null> = {
    role: opts.role ?? null,
    type: opts.type ?? null,
    'aria-checked': opts.ariaChecked ?? null,
    'data-ui-sound': opts.dataUiSound ?? null,
  };
  const el: AudioTargetLike = {
    tagName: opts.tagName ?? 'BUTTON',
    disabled: opts.disabled ?? false,
    getAttribute: (name) => attrs[name] ?? null,
    closest: (selector) => {
      if (selector.includes('data-no-ui-sound')) {
        return opts.insideOptOut ? el : null;
      }
      if (selector.includes('article') || selector.includes('game-card')) {
        return opts.insideCard ? el : null;
      }
      if (selector.includes('button') && (opts.tagName === 'BUTTON' || opts.role || opts.dataUiSound)) {
        return el;
      }
      return null;
    },
  };
  return el;
}

function createFakeAudioContext() {
  let oscillatorStarts = 0;
  let filterCount = 0;
  let resumed = false;

  const ctx: AudioContextLike = {
    currentTime: 2.0,
    state: 'suspended',
    destination: { kind: 'destination' },
    resume: () => {
      resumed = true;
      ctx.state = 'running';
      return Promise.resolve();
    },
    createOscillator: () => ({
      type: 'sine',
      frequency: {
        setValueAtTime: () => {},
        exponentialRampToValueAtTime: () => {},
      },
      connect: () => ({}),
      start: () => {
        oscillatorStarts += 1;
      },
      stop: () => {},
    }),
    createGain: () => ({
      gain: {
        setValueAtTime: () => {},
        exponentialRampToValueAtTime: () => {},
      },
      connect: () => ({}),
    }),
    createBiquadFilter: () => {
      filterCount += 1;
      return {
        type: 'lowpass',
        frequency: {
          setValueAtTime: () => {},
          exponentialRampToValueAtTime: () => {},
        },
        Q: {
          setValueAtTime: () => {},
          exponentialRampToValueAtTime: () => {},
        },
        connect: () => ({}),
      };
    },
  };

  return {
    ctx,
    stats: () => ({
      oscillatorStarts,
      filterCount,
      resumed,
    }),
  };
}

test('shouldDefaultUiSoundsEnabled defaults OFF on desktop OSes and ON for iOS, Android, and TV', () => {
  // Desktop OSes: silent by default
  assert.equal(
    shouldDefaultUiSoundsEnabled({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      platform: 'Win32',
      search: '',
    }),
    false
  );
  assert.equal(
    shouldDefaultUiSoundsEnabled({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0) AppleWebKit/605.1.15',
      platform: 'MacIntel',
      search: '',
    }),
    false
  );
  assert.equal(
    shouldDefaultUiSoundsEnabled({
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36',
      platform: 'Linux x86_64',
      search: '',
    }),
    false
  );

  // Mobile OSes (iPhone, iPad, Android): ON by default
  assert.equal(
    shouldDefaultUiSoundsEnabled({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15',
      platform: 'iPhone',
      search: '',
    }),
    true
  );
  assert.equal(
    shouldDefaultUiSoundsEnabled({
      userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Mobile',
      platform: 'Linux armv8l',
      search: '',
    }),
    true
  );

  // TVs (Android TV, Apple TV / tvOS, ?tv=1 override): ON by default
  assert.equal(
    shouldDefaultUiSoundsEnabled({
      userAgent: 'Mozilla/5.0 (Linux; Android 12; SHIELD Android TV) AppleWebKit/537.36',
      platform: 'Linux aarch64',
      search: '',
    }),
    true
  );
  assert.equal(
    shouldDefaultUiSoundsEnabled({
      userAgent: 'AppleTV14,1 tvOS/18.0',
      platform: 'AppleTV',
      search: '',
    }),
    true
  );
  assert.equal(
    shouldDefaultUiSoundsEnabled({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      platform: 'Win32',
      search: '?tv=1',
    }),
    true
  );
});

test('shouldPlayUiSound enforces cooldown and computeRapidNavigationGainScale ducks rapid taps', () => {
  assert.equal(shouldPlayUiSound(false, 1000, 0), false);
  assert.equal(shouldPlayUiSound(true, 1000, 0), true);
  assert.equal(shouldPlayUiSound(true, 1020, 1000), false);
  assert.equal(shouldPlayUiSound(true, 1050, 1000), true);

  assert.equal(computeRapidNavigationGainScale(1000, 0), 1);
  assert.equal(computeRapidNavigationGainScale(1070, 1000), 0.72);
  assert.equal(computeRapidNavigationGainScale(1300, 1000), 1);
});

test('classifyInteractiveAudioTarget maps buttons, cards, submits, switches, disabled & opt-outs', () => {
  assert.equal(classifyInteractiveAudioTarget(makeTarget({ tagName: 'BUTTON' })), 'click');
  assert.equal(
    classifyInteractiveAudioTarget(makeTarget({ tagName: 'BUTTON', type: 'submit' })),
    'confirm'
  );
  assert.equal(
    classifyInteractiveAudioTarget(makeTarget({ tagName: 'BUTTON', insideCard: true })),
    'select'
  );
  assert.equal(
    classifyInteractiveAudioTarget(makeTarget({ tagName: 'BUTTON', role: 'tab' })),
    'select'
  );
  assert.equal(
    classifyInteractiveAudioTarget(
      makeTarget({ tagName: 'BUTTON', role: 'switch', ariaChecked: 'false' })
    ),
    'toggleOn'
  );
  assert.equal(
    classifyInteractiveAudioTarget(
      makeTarget({ tagName: 'BUTTON', role: 'switch', ariaChecked: 'true' })
    ),
    'toggleOff'
  );
  assert.equal(
    classifyInteractiveAudioTarget(makeTarget({ tagName: 'BUTTON', disabled: true })),
    null
  );
  assert.equal(
    classifyInteractiveAudioTarget(makeTarget({ tagName: 'BUTTON', insideOptOut: true })),
    null
  );
  assert.equal(classifyInteractiveAudioTarget(makeTarget({ tagName: 'INPUT' })), null);
});

test('playAppleUiSound plays clean low-passed oscillator tones and handles null context', () => {
  assert.equal(playAppleUiSound(null, 'click'), false);

  const fake = createFakeAudioContext();
  assert.equal(playAppleUiSound(fake.ctx, 'click'), true);
  assert.equal(fake.stats().resumed, true);
  assert.equal(fake.stats().oscillatorStarts, 1);
  assert.equal(fake.stats().filterCount, 1);

  assert.equal(playAppleUiSound(fake.ctx, 'toggleOn'), true);
  assert.equal(fake.stats().oscillatorStarts, 2);

  // Confirm schedules a subtle 2-note harmonic pair
  assert.equal(playAppleUiSound(fake.ctx, 'confirm'), true);
  assert.equal(fake.stats().oscillatorStarts, 4);
});

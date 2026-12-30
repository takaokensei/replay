import test from 'node:test';
import assert from 'node:assert/strict';
import {
  UI_SOUND_GAIN_FLOOR,
  UI_SOUND_STOP_PADDING_SEC,
  classifyInteractiveAudioTarget,
  classifyKeyboardAudioEvent,
  computeRapidNavigationGainScale,
  isTouchTapWithinSlop,
  playAppleUiSound,
  shouldPlayUiSound,
  suspendSharedUiAudioContext,
  type AudioContextLike,
  type AudioTargetLike,
} from './ui-sound.ts';
import { shouldDefaultUiSoundsEnabled } from './api.ts';

function makeTarget(opts: {
  tagName?: string;
  role?: string;
  type?: string;
  ariaChecked?: string;
  ariaPressed?: string;
  ariaExpanded?: string;
  ariaActiveDescendant?: string;
  disabled?: boolean;
  dataUiSound?: string;
  insideCard?: boolean;
  insideTvFocusable?: boolean;
  insideOptOut?: boolean;
}): AudioTargetLike {
  const attrs: Record<string, string | null> = {
    role: opts.role ?? null,
    type: opts.type ?? null,
    'aria-checked': opts.ariaChecked ?? null,
    'aria-pressed': opts.ariaPressed ?? null,
    'aria-expanded': opts.ariaExpanded ?? null,
    'aria-activedescendant': opts.ariaActiveDescendant ?? null,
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
      if (selector.includes('data-tv-focusable')) {
        return opts.insideTvFocusable ? el : null;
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
  let oscDisconnects = 0;
  let filterDisconnects = 0;
  let gainDisconnects = 0;
  const endedCallbacks: Array<() => void> = [];

  const ctx: AudioContextLike = {
    currentTime: 2.0,
    state: 'suspended',
    destination: { kind: 'destination' },
    resume: () => {
      resumed = true;
      ctx.state = 'running';
      return Promise.resolve();
    },
    createOscillator: () => {
      const osc: ReturnType<AudioContextLike['createOscillator']> = {
        type: 'sine',
        frequency: {
          setValueAtTime: () => {},
          exponentialRampToValueAtTime: () => {},
        },
        connect: () => ({}),
        disconnect: () => {
          oscDisconnects += 1;
        },
        start: () => {
          oscillatorStarts += 1;
        },
        stop: () => {
          if (typeof osc.onended === 'function') {
            endedCallbacks.push(osc.onended);
          }
        },
        onended: null,
      };
      return osc;
    },
    createGain: () => ({
      gain: {
        setValueAtTime: () => {},
        exponentialRampToValueAtTime: () => {},
      },
      connect: () => ({}),
      disconnect: () => {
        gainDisconnects += 1;
      },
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
        disconnect: () => {
          filterDisconnects += 1;
        },
      };
    },
  };

  return {
    ctx,
    flushEnded: () => {
      while (endedCallbacks.length > 0) {
        endedCallbacks.shift()?.();
      }
    },
    stats: () => ({
      oscillatorStarts,
      filterCount,
      resumed,
      oscDisconnects,
      filterDisconnects,
      gainDisconnects,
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

  // Verify Web Audio nodes disconnect cleanly once playback finishes (prevents audio graph leaks)
  fake.flushEnded();
  assert.equal(fake.stats().oscDisconnects, 4);
  assert.equal(fake.stats().filterDisconnects, 4);
  assert.equal(fake.stats().gainDisconnects, 4);
});

test('classifyInteractiveAudioTarget gives directional toggle feedback for aria-pressed and checkbox controls', () => {
  assert.equal(
    classifyInteractiveAudioTarget(
      makeTarget({ tagName: 'BUTTON', ariaPressed: 'false' })
    ),
    'toggleOn'
  );
  assert.equal(
    classifyInteractiveAudioTarget(
      makeTarget({ tagName: 'BUTTON', ariaPressed: 'true' })
    ),
    'toggleOff'
  );
  assert.equal(
    classifyInteractiveAudioTarget(
      makeTarget({ tagName: 'BUTTON', role: 'checkbox', ariaChecked: 'false' })
    ),
    'toggleOn'
  );
  assert.equal(
    classifyInteractiveAudioTarget(
      makeTarget({ tagName: 'BUTTON', role: 'checkbox', ariaChecked: 'true' })
    ),
    'toggleOff'
  );
  assert.equal(
    classifyInteractiveAudioTarget(
      makeTarget({ tagName: 'BUTTON', role: 'switch', ariaChecked: 'false', dataUiSound: 'none' })
    ),
    null
  );
});

test('playAppleUiSound obeys audio-rules.md gain floor, max volume, stop padding, and closed-context guard', () => {
  const gainTargets: number[] = [];
  const gainRampEnds: number[] = [];
  const stopTimes: number[] = [];

  const ctx: AudioContextLike = {
    currentTime: 5.0,
    state: 'running',
    destination: {},
    resume: () => Promise.resolve(),
    createOscillator: () => ({
      type: 'sine',
      frequency: {
        setValueAtTime: () => {},
        exponentialRampToValueAtTime: () => {},
      },
      connect: () => ({}),
      disconnect: () => {},
      start: () => {},
      stop: (when?: number) => {
        if (typeof when === 'number') stopTimes.push(when);
      },
      onended: null,
    }),
    createGain: () => ({
      gain: {
        setValueAtTime: (v) => gainTargets.push(v),
        exponentialRampToValueAtTime: (v, endTime) => {
          gainTargets.push(v);
          gainRampEnds.push(endTime);
        },
      },
      connect: () => ({}),
      disconnect: () => {},
    }),
    createBiquadFilter: () => ({
      type: 'lowpass',
      frequency: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
      Q: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
      connect: () => ({}),
      disconnect: () => {},
    }),
  };

  assert.equal(playAppleUiSound(ctx, 'confirm'), true);
  assert.ok(gainTargets.length > 0);
  for (const g of gainTargets) {
    assert.ok(g >= UI_SOUND_GAIN_FLOOR, `gain target ${g} fell below floor ${UI_SOUND_GAIN_FLOOR}`);
    assert.ok(g <= 0.8, `gain target ${g} exceeded 0.8 safety cap`);
  }
  assert.equal(stopTimes.length, 2);
  // Each oscillator must stop at least 10ms after its envelope end time
  const lastEnvelopeEnds = [gainRampEnds[1], gainRampEnds[3]];
  stopTimes.forEach((stopAt, idx) => {
    const padding = stopAt - lastEnvelopeEnds[idx];
    assert.ok(
      padding >= 0.01 - 1e-9,
      `oscillator stop padding ${padding}s is below 0.01s minimum`
    );
    assert.ok(Math.abs(padding - UI_SOUND_STOP_PADDING_SEC) < 1e-6);
  });

  // Closed AudioContext must fail safely without scheduling nodes
  const closedCtx: AudioContextLike = { ...ctx, state: 'closed' };
  const stopsBefore = stopTimes.length;
  assert.equal(playAppleUiSound(closedCtx, 'click'), false);
  assert.equal(stopTimes.length, stopsBefore);
});

test('playAppleUiSound defers scheduling until async AudioContext.resume() resolves', async () => {
  const pendingResumes: Array<() => void> = [];
  let startedCount = 0;

  const ctx: AudioContextLike = {
    currentTime: 0,
    state: 'suspended',
    destination: {},
    resume: () =>
      new Promise<void>((resolve) => {
        pendingResumes.push(() => {
          ctx.state = 'running';
          ctx.currentTime = 0.04;
          resolve();
        });
      }),
    createOscillator: () => ({
      type: 'sine',
      frequency: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
      connect: () => ({}),
      disconnect: () => {},
      start: () => {
        startedCount += 1;
      },
      stop: () => {},
      onended: null,
    }),
    createGain: () => ({
      gain: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
      connect: () => ({}),
      disconnect: () => {},
    }),
    createBiquadFilter: () => ({
      type: 'lowpass',
      frequency: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
      Q: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
      connect: () => ({}),
      disconnect: () => {},
    }),
  };

  assert.equal(playAppleUiSound(ctx, 'toggleOn'), true);
  // While suspended, oscillators must NOT start prematurely at t=0
  assert.equal(startedCount, 0);
  assert.equal(pendingResumes.length, 1);

  pendingResumes[0]();
  await Promise.resolve();
  assert.equal(startedCount, 1);
});

test('classifyInteractiveAudioTarget handles role="radio" without re-firing on already selected options', () => {
  assert.equal(
    classifyInteractiveAudioTarget(
      makeTarget({ tagName: 'BUTTON', role: 'radio', ariaChecked: 'false' })
    ),
    'select'
  );
  assert.equal(
    classifyInteractiveAudioTarget(
      makeTarget({ tagName: 'BUTTON', role: 'radio', ariaChecked: 'true' })
    ),
    null
  );
});

test('classifyKeyboardAudioEvent supports expanded combobox navigation while keeping typing silent', () => {
  const openCombobox = makeTarget({
    tagName: 'INPUT',
    role: 'combobox',
    ariaExpanded: 'true',
    ariaActiveDescendant: 'replay-unified-search-opt-title-1',
  });
  assert.equal(
    classifyKeyboardAudioEvent({ key: 'ArrowDown', target: openCombobox }),
    'select'
  );
  assert.equal(
    classifyKeyboardAudioEvent({ key: 'ArrowUp', target: openCombobox }),
    'select'
  );
  assert.equal(
    classifyKeyboardAudioEvent({ key: 'Home', target: openCombobox }),
    'select'
  );
  assert.equal(
    classifyKeyboardAudioEvent({ key: 'End', target: openCombobox }),
    'select'
  );
  assert.equal(
    classifyKeyboardAudioEvent({ key: 'Enter', target: openCombobox }),
    'confirm'
  );
  // Typing letters or Space in a combobox input must stay strictly silent
  assert.equal(
    classifyKeyboardAudioEvent({ key: ' ', target: openCombobox }),
    null
  );
  assert.equal(
    classifyKeyboardAudioEvent({ key: 'a', target: openCombobox }),
    null
  );
  assert.equal(
    classifyKeyboardAudioEvent({ key: 'ArrowDown', repeat: true, target: openCombobox }),
    null
  );
  assert.equal(
    classifyKeyboardAudioEvent({ key: 'Enter', metaKey: true, target: openCombobox }),
    null
  );

  // Closed combobox stays silent
  const closedCombobox = makeTarget({
    tagName: 'INPUT',
    role: 'combobox',
    ariaExpanded: 'false',
  });
  assert.equal(
    classifyKeyboardAudioEvent({ key: 'ArrowDown', target: closedCombobox }),
    null
  );
  assert.equal(
    classifyKeyboardAudioEvent({ key: 'Enter', target: closedCombobox }),
    null
  );

  // TV D-pad focusable cards still trigger select on Arrow keys
  const tvCard = makeTarget({ tagName: 'BUTTON', insideTvFocusable: true });
  assert.equal(
    classifyKeyboardAudioEvent({ key: 'ArrowRight', target: tvCard }),
    'select'
  );
});

test('isTouchTapWithinSlop distinguishes genuine taps from touch scroll gestures', () => {
  assert.equal(isTouchTapWithinSlop(100, 200, 104, 203), true);
  assert.equal(isTouchTapWithinSlop(100, 200, 100, 212), false);
  assert.equal(isTouchTapWithinSlop(100, 200, 118, 200), false);
});

test('suspendSharedUiAudioContext suspends only running contexts and ignores suspended/closed ones', () => {
  let suspendCalls = 0;
  const fake = createFakeAudioContext();
  fake.ctx.suspend = () => {
    suspendCalls += 1;
    fake.ctx.state = 'suspended';
    return Promise.resolve();
  };

  // Already suspended -> no-op
  assert.equal(suspendSharedUiAudioContext(fake.ctx), false);
  assert.equal(suspendCalls, 0);

  // Running -> suspends cleanly
  fake.ctx.state = 'running';
  assert.equal(suspendSharedUiAudioContext(fake.ctx), true);
  assert.equal(suspendCalls, 1);
  assert.equal(fake.ctx.state, 'suspended');

  // Closed -> no-op
  fake.ctx.state = 'closed';
  assert.equal(suspendSharedUiAudioContext(fake.ctx), false);
  assert.equal(suspendCalls, 1);
});

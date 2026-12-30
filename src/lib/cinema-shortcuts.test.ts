import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isCinemaShortcutEditableTarget,
  resolveCinemaShortcutAction,
  type CinemaShortcutKeyInput,
  type CinemaShortcutState,
} from './cinema-shortcuts';

function makeKey(
  key: string,
  overrides: Partial<CinemaShortcutKeyInput> = {}
): CinemaShortcutKeyInput {
  return {
    key,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    ...overrides,
  };
}

function makeState(
  overrides: Partial<CinemaShortcutState> = {}
): CinemaShortcutState {
  return {
    isEditableTarget: false,
    isSliderTarget: false,
    isButtonTarget: false,
    shortcutsOpen: false,
    settingsOpen: false,
    settingsView: 'root',
    chaptersOpen: false,
    episodesOpen: false,
    hasActiveSubtitle: true,
    hasEpisodes: true,
    hasNextEpisode: true,
    hasPreviousEpisode: true,
    canUsePiP: true,
    isPlaying: true,
    isNativeOsdMode: true,
    duration: 1440,
    ...overrides,
  };
}

test('ignores OS/browser modifier combos so Cinema Player never hijacks Cmd/Ctrl/Alt shortcuts', () => {
  const state = makeState();
  for (const combo of [
    makeKey('c', { ctrlKey: true }),
    makeKey('c', { metaKey: true }),
    makeKey('f', { metaKey: true }),
    makeKey('f', { ctrlKey: true }),
    makeKey('p', { ctrlKey: true }),
    makeKey('m', { metaKey: true }),
    makeKey('h', { metaKey: true }),
    makeKey('t', { metaKey: true }),
    makeKey('n', { metaKey: true }),
    makeKey('k', { ctrlKey: true }),
    makeKey('ArrowLeft', { altKey: true }),
    makeKey('5', { ctrlKey: true }),
  ]) {
    assert.equal(resolveCinemaShortcutAction(combo, state), null);
  }
});

test('ignores editable targets (text input, textarea, select, contentEditable) while allowing range sliders', () => {
  assert.equal(
    isCinemaShortcutEditableTarget({ tagName: 'INPUT', type: 'text' }),
    true
  );
  assert.equal(
    isCinemaShortcutEditableTarget({ tagName: 'TEXTAREA' }),
    true
  );
  assert.equal(
    isCinemaShortcutEditableTarget({ tagName: 'SELECT' }),
    true
  );
  assert.equal(
    isCinemaShortcutEditableTarget({ tagName: 'DIV', isContentEditable: true }),
    true
  );
  assert.equal(
    isCinemaShortcutEditableTarget({ tagName: 'INPUT', type: 'range' }),
    false
  );
  assert.equal(
    isCinemaShortcutEditableTarget({ tagName: 'BUTTON' }),
    false
  );
  assert.equal(
    resolveCinemaShortcutAction(makeKey('Escape'), makeState({ isEditableTarget: true })),
    null
  );
});

test('passes navigation keys through to focused WAI-ARIA sliders without double-firing', () => {
  const sliderState = makeState({ isSliderTarget: true });
  assert.equal(resolveCinemaShortcutAction(makeKey('ArrowLeft'), sliderState), null);
  assert.equal(resolveCinemaShortcutAction(makeKey('ArrowRight'), sliderState), null);
  assert.equal(resolveCinemaShortcutAction(makeKey('ArrowUp'), sliderState), null);
  assert.equal(resolveCinemaShortcutAction(makeKey('Home'), sliderState), null);
  // Non-slider shortcuts like mute still work while a slider has focus.
  assert.deepEqual(resolveCinemaShortcutAction(makeKey('m'), sliderState), {
    type: 'toggleMute',
  });
});

test('Escape and TV back keys follow deterministic overlay close precedence before exiting player', () => {
  assert.deepEqual(
    resolveCinemaShortcutAction(
      makeKey('Escape'),
      makeState({
        shortcutsOpen: true,
        settingsOpen: true,
        chaptersOpen: true,
        episodesOpen: true,
      })
    ),
    { type: 'closeShortcuts', stopImmediatePropagation: true }
  );

  assert.deepEqual(
    resolveCinemaShortcutAction(
      makeKey('Escape'),
      makeState({ settingsOpen: true, settingsView: 'subtitles' })
    ),
    { type: 'settingsBackToRoot', stopImmediatePropagation: true }
  );

  assert.deepEqual(
    resolveCinemaShortcutAction(
      makeKey('Escape'),
      makeState({ settingsOpen: true, settingsView: 'root' })
    ),
    { type: 'closeSettings', stopImmediatePropagation: true }
  );

  assert.deepEqual(
    resolveCinemaShortcutAction(
      makeKey('GoBack'),
      makeState({ chaptersOpen: true })
    ),
    { type: 'closeChapters', stopImmediatePropagation: true }
  );

  assert.deepEqual(
    resolveCinemaShortcutAction(
      makeKey('XF86Back'),
      makeState({ episodesOpen: true })
    ),
    { type: 'closeEpisodes', stopImmediatePropagation: true }
  );

  assert.deepEqual(
    resolveCinemaShortcutAction(makeKey('Escape'), makeState()),
    { type: 'exitPlayer', stopImmediatePropagation: true }
  );
});

test('maps playback, chapter, bookmark, frame-step, speed, and percentage seek shortcuts accurately', () => {
  const playing = makeState({ isPlaying: true });
  const paused = makeState({ isPlaying: false });

  assert.deepEqual(resolveCinemaShortcutAction(makeKey(' '), playing), {
    type: 'togglePlay',
  });
  assert.equal(
    resolveCinemaShortcutAction(
      makeKey('DPAD_CENTER'),
      makeState({ isButtonTarget: true })
    ),
    null
  );
  assert.deepEqual(
    resolveCinemaShortcutAction(makeKey('ArrowLeft', { shiftKey: true }), playing),
    { type: 'jumpChapter', direction: -1 }
  );
  assert.deepEqual(
    resolveCinemaShortcutAction(makeKey('ArrowRight', { shiftKey: true }), playing),
    { type: 'jumpChapter', direction: 1 }
  );
  assert.deepEqual(
    resolveCinemaShortcutAction(makeKey('b', { shiftKey: true }), playing),
    { type: 'bookmarkMoment' }
  );
  assert.deepEqual(
    resolveCinemaShortcutAction(makeKey('b'), playing),
    { type: 'playPreviousEpisode' }
  );
  assert.deepEqual(
    resolveCinemaShortcutAction(makeKey('P', { shiftKey: true }), playing),
    { type: 'playPreviousEpisode' }
  );
  assert.deepEqual(
    resolveCinemaShortcutAction(makeKey('p'), playing),
    { type: 'togglePictureInPicture' }
  );
  assert.deepEqual(
    resolveCinemaShortcutAction(makeKey('['), playing),
    { type: 'stepSpeed', direction: -1 }
  );
  assert.deepEqual(
    resolveCinemaShortcutAction(makeKey(']'), playing),
    { type: 'stepSpeed', direction: 1 }
  );
  assert.equal(resolveCinemaShortcutAction(makeKey('.'), playing), null);
  assert.deepEqual(resolveCinemaShortcutAction(makeKey('.'), paused), {
    type: 'stepFrame',
    direction: 1,
  });
  assert.deepEqual(resolveCinemaShortcutAction(makeKey(','), paused), {
    type: 'stepFrame',
    direction: -1,
  });
  assert.deepEqual(resolveCinemaShortcutAction(makeKey('3'), playing), {
    type: 'seekPercentDigit',
    digit: 3,
  });
  assert.equal(
    resolveCinemaShortcutAction(makeKey('3'), makeState({ duration: 0 })),
    null
  );
  assert.deepEqual(
    resolveCinemaShortcutAction(makeKey('?', { shiftKey: true }), playing),
    { type: 'toggleShortcuts' }
  );
});

test('Space activates a focused Cinema button without toggling playback', () => {
  const button = makeState({ isButtonTarget: true });
  assert.equal(resolveCinemaShortcutAction(makeKey(' '), button), null);
  for (const key of ['k', 'MediaPlayPause']) {
    assert.deepEqual(resolveCinemaShortcutAction(makeKey(key), button), { type: 'togglePlay' });
  }
});

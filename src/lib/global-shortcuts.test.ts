import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveGlobalShortcutAction,
  type GlobalShortcutKeyInput,
  type GlobalShortcutState,
} from './global-shortcuts.ts';

function key(
  k: string,
  mods: Partial<Omit<GlobalShortcutKeyInput, 'key'>> = {}
): GlobalShortcutKeyInput {
  return {
    key: k,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    ...mods,
  };
}

function baseState(overrides: Partial<GlobalShortcutState> = {}): GlobalShortcutState {
  return {
    isEditable: false,
    hasBlockingOverlay: false,
    shortcutsOpen: false,
    profileHubOpen: false,
    cinemaOpen: false,
    hasSelectedGame: false,
    profileOpen: false,
    ...overrides,
  };
}

test('resolves primary-modifier desktop shortcuts across platforms', () => {
  assert.equal(
    resolveGlobalShortcutAction(key('\\', { ctrlKey: true }), baseState()),
    'toggleSidebar'
  );
  assert.equal(
    resolveGlobalShortcutAction(key('P', { metaKey: true, shiftKey: true }), baseState()),
    'openProfileSwitcher'
  );
  assert.equal(
    resolveGlobalShortcutAction(key(',', { ctrlKey: true }), baseState()),
    'toggleSettings'
  );
  assert.equal(
    resolveGlobalShortcutAction(key('k', { ctrlKey: true }), baseState()),
    'toggleSpotlight'
  );
  assert.equal(
    resolveGlobalShortcutAction(key('k', { ctrlKey: true }), baseState({ profileHubOpen: true })),
    null
  );
  assert.equal(
    resolveGlobalShortcutAction(key('k', { ctrlKey: true }), baseState({ cinemaOpen: true })),
    null
  );
});

test('blocks single-key shortcuts while typing or while any modal/overlay is open', () => {
  const typing = baseState({ isEditable: true });
  for (const k of ['/', '1', '2', 'n', '?', 'Escape']) {
    assert.equal(resolveGlobalShortcutAction(key(k), typing), null);
  }

  const blockingModal = baseState({ hasBlockingOverlay: true });
  for (const k of ['/', '1', '2', 'n', '?', 'Escape']) {
    assert.equal(resolveGlobalShortcutAction(key(k), blockingModal), null);
  }

  // '?' still toggles the shortcuts sheet closed when only shortcutsOpen is true
  assert.equal(
    resolveGlobalShortcutAction(key('?'), baseState({ shortcutsOpen: true })),
    'toggleShortcuts'
  );
  assert.equal(
    resolveGlobalShortcutAction(key('n'), baseState({ shortcutsOpen: true })),
    null
  );
});

test('routes slash, escape, media switch, and new-item shortcuts by active view', () => {
  assert.equal(resolveGlobalShortcutAction(key('/'), baseState()), 'focusSearch');
  assert.equal(
    resolveGlobalShortcutAction(key('/'), baseState({ hasSelectedGame: true })),
    'openSpotlightSearch'
  );
  assert.equal(
    resolveGlobalShortcutAction(key('Escape'), baseState({ hasSelectedGame: true })),
    'closeDetail'
  );
  assert.equal(
    resolveGlobalShortcutAction(key('Escape'), baseState({ profileOpen: true })),
    'closeProfile'
  );
  assert.equal(resolveGlobalShortcutAction(key('1'), baseState()), 'switchMediaGames');
  assert.equal(resolveGlobalShortcutAction(key('2'), baseState()), 'switchMediaAnime');
  assert.equal(resolveGlobalShortcutAction(key('n'), baseState()), 'newItem');
});

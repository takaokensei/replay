import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeNextTrapFocusIndex,
  resolveRestoreFocusTarget,
  type FocusableTargetLike,
} from './focus-trap';

test('computeNextTrapFocusIndex wraps cleanly on first/last elements and pulls stray focus in', () => {
  // Empty container -> no-op
  assert.equal(computeNextTrapFocusIndex(0, -1, false), null);
  assert.equal(computeNextTrapFocusIndex(-2, 0, true), null);

  // Single focusable control -> always keeps focus on index 0
  assert.equal(computeNextTrapFocusIndex(1, 0, false), 0);
  assert.equal(computeNextTrapFocusIndex(1, 0, true), 0);

  // Focus outside dialog (currentIndex === -1) -> pulls to first (Tab) or last (Shift+Tab)
  assert.equal(computeNextTrapFocusIndex(5, -1, false), 0);
  assert.equal(computeNextTrapFocusIndex(5, -1, true), 4);

  // At boundary -> wraps around
  assert.equal(computeNextTrapFocusIndex(5, 4, false), 0);
  assert.equal(computeNextTrapFocusIndex(5, 0, true), 4);

  // Mid-list -> returns null so native sequential Tab order proceeds undisturbed
  assert.equal(computeNextTrapFocusIndex(5, 0, false), null);
  assert.equal(computeNextTrapFocusIndex(5, 2, false), null);
  assert.equal(computeNextTrapFocusIndex(5, 2, true), null);
  assert.equal(computeNextTrapFocusIndex(5, 4, true), null);
});

test('resolveRestoreFocusTarget restores connected opener and falls back when transient menuitem unmounts', () => {
  const makeEl = (tagName: string, isConnected = true): FocusableTargetLike => ({
    tagName,
    isConnected,
    focus: () => {},
  });

  const trigger = makeEl('BUTTON', true);
  const detachedMenuItem = makeEl('DIV', false);
  const bodyEl = makeEl('BODY', true);
  const fallbackTrigger = makeEl('BUTTON', true);

  assert.equal(resolveRestoreFocusTarget(trigger, fallbackTrigger), trigger);
  assert.equal(
    resolveRestoreFocusTarget(detachedMenuItem, fallbackTrigger),
    fallbackTrigger
  );
  assert.equal(resolveRestoreFocusTarget(bodyEl, fallbackTrigger), fallbackTrigger);
  assert.equal(resolveRestoreFocusTarget(detachedMenuItem, makeEl('BUTTON', false)), null);
  assert.equal(resolveRestoreFocusTarget(null, null), null);

  // Hidden (0x0 responsive duplicate), disabled, or inert targets must skip to fallback
  const hiddenResponsiveBtn: FocusableTargetLike = {
    tagName: 'BUTTON',
    isConnected: true,
    getBoundingClientRect: () => ({ width: 0, height: 0 }),
    focus: () => {},
  };
  const disabledBtn: FocusableTargetLike = {
    tagName: 'BUTTON',
    isConnected: true,
    hasAttribute: (name) => name === 'disabled',
    focus: () => {},
  };
  const inertBtn: FocusableTargetLike = {
    tagName: 'BUTTON',
    isConnected: true,
    closest: (selector) => (selector.includes('[inert]') ? {} : null),
    focus: () => {},
  };
  const radixMenuItem: FocusableTargetLike = {
    tagName: 'DIV',
    isConnected: true,
    getAttribute: (name) => (name === 'role' ? 'menuitem' : null),
    focus: () => {},
  };
  assert.equal(resolveRestoreFocusTarget(hiddenResponsiveBtn, fallbackTrigger), fallbackTrigger);
  assert.equal(resolveRestoreFocusTarget(disabledBtn, fallbackTrigger), fallbackTrigger);
  assert.equal(resolveRestoreFocusTarget(inertBtn, fallbackTrigger), fallbackTrigger);
  assert.equal(resolveRestoreFocusTarget(radixMenuItem, fallbackTrigger), fallbackTrigger);
});


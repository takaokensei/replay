import test from 'node:test';
import assert from 'node:assert/strict';
import { computeNextTrapFocusIndex } from './focus-trap';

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

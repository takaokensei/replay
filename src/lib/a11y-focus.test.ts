import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getLocalizedDialogCloseLabel,
  isRestorableFocusTarget,
  resolveFocusTrapNavigation,
  resolveRovingTabIndex,
  restoreFocusTargetSafely,
  shouldRestoreFocusOnDialogUnmount,
  type FocusTargetLike,
} from './a11y-focus.ts';

test('isRestorableFocusTarget accepts connected enabled controls and rejects body, disabled, disconnected, or inert nodes', () => {
  const goodBtn: FocusTargetLike = {
    isConnected: true,
    tagName: 'BUTTON',
    hasAttribute: () => false,
    closest: () => null,
    focus: () => {},
  };
  assert.equal(isRestorableFocusTarget(goodBtn), true);

  assert.equal(isRestorableFocusTarget(null), false);
  assert.equal(
    isRestorableFocusTarget({ ...goodBtn, isConnected: false }),
    false
  );
  assert.equal(
    isRestorableFocusTarget({ ...goodBtn, tagName: 'BODY' }),
    false
  );
  assert.equal(
    isRestorableFocusTarget({ ...goodBtn, tagName: 'HTML' }),
    false
  );
  assert.equal(
    isRestorableFocusTarget({
      ...goodBtn,
      hasAttribute: (name) => name === 'disabled',
    }),
    false
  );
  assert.equal(
    isRestorableFocusTarget({
      ...goodBtn,
      closest: () => ({}),
    }),
    false
  );
});

test('shouldRestoreFocusOnDialogUnmount restores when focus fell to body or stayed inside the closing dialog, without stealing focus moved elsewhere', () => {
  const body = { tagName: 'BODY' };
  const insideControl = { tagName: 'BUTTON' };
  const outsideControl = { tagName: 'INPUT' };
  const dialogContainer = {
    contains: (node: unknown) => node === insideControl,
  };

  assert.equal(shouldRestoreFocusOnDialogUnmount(null, dialogContainer, body), true);
  assert.equal(shouldRestoreFocusOnDialogUnmount(body, dialogContainer, body), true);
  assert.equal(
    shouldRestoreFocusOnDialogUnmount(insideControl, dialogContainer, body),
    true
  );
  assert.equal(
    shouldRestoreFocusOnDialogUnmount(outsideControl, dialogContainer, body),
    false
  );
});

test('restoreFocusTargetSafely calls focus with preventScroll and handles focus exceptions cleanly', () => {
  let receivedOptions: FocusOptions | undefined;
  const target: FocusTargetLike = {
    isConnected: true,
    tagName: 'BUTTON',
    hasAttribute: () => false,
    closest: () => null,
    focus: (opts) => {
      receivedOptions = opts;
    },
  };
  assert.equal(restoreFocusTargetSafely(target), true);
  assert.deepEqual(receivedOptions, { preventScroll: true });

  const throwingTarget: FocusTargetLike = {
    ...target,
    focus: () => {
      throw new Error('focus blocked');
    },
  };
  assert.equal(restoreFocusTargetSafely(throwingTarget), false);
});

test('getLocalizedDialogCloseLabel resolves Portuguese, Japanese, and English fallback labels', () => {
  assert.equal(getLocalizedDialogCloseLabel('pt-BR'), 'Fechar janela');
  assert.equal(getLocalizedDialogCloseLabel('pt'), 'Fechar janela');
  assert.equal(getLocalizedDialogCloseLabel('ja-JP'), '閉じる');
  assert.equal(getLocalizedDialogCloseLabel('en-US'), 'Close dialog');
  assert.equal(getLocalizedDialogCloseLabel(undefined), 'Close dialog');
});

test('resolveFocusTrapNavigation wraps Tab at ends, recovers outside focus, and allows normal middle stepping', () => {
  const items = ['close', 'box', 'cta'] as const;
  assert.equal(resolveFocusTrapNavigation(items, 'cta', false), 'close');
  assert.equal(resolveFocusTrapNavigation(items, 'close', true), 'cta');
  assert.equal(resolveFocusTrapNavigation(items, 'box', false), null);
  assert.equal(resolveFocusTrapNavigation(items, 'box', true), null);
  assert.equal(resolveFocusTrapNavigation(items, null, false), 'close');
  assert.equal(resolveFocusTrapNavigation(items, null, true), 'cta');
  assert.equal(resolveFocusTrapNavigation([], null, false), null);
});

test('resolveRovingTabIndex handles ArrowRight, ArrowLeft, Home, End, and ignores unrelated keys', () => {
  assert.equal(resolveRovingTabIndex(0, 3, 'ArrowRight'), 1);
  assert.equal(resolveRovingTabIndex(2, 3, 'ArrowRight'), 0);
  assert.equal(resolveRovingTabIndex(0, 3, 'ArrowLeft'), 2);
  assert.equal(resolveRovingTabIndex(1, 3, 'Home'), 0);
  assert.equal(resolveRovingTabIndex(0, 3, 'End'), 2);
  assert.equal(resolveRovingTabIndex(1, 3, 'Enter'), null);
  assert.equal(resolveRovingTabIndex(0, 0, 'ArrowRight'), null);
});


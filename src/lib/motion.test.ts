import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCollapsedTitleProgress,
  computeScrollEdgeProgress,
  getCollapsedTitleRange,
  getScrollEdgeRange,
  shouldShowSyncBadgeInToolbar,
} from './motion';

test('computeScrollEdgeProgress maps scroll offsets with zero-derivative smoothstep', () => {
  assert.equal(computeScrollEdgeProgress(0, 8, 72), 0);
  assert.equal(computeScrollEdgeProgress(8, 8, 72), 0);
  assert.equal(computeScrollEdgeProgress(40, 8, 72), 0.5);
  assert.equal(computeScrollEdgeProgress(72, 8, 72), 1);
  assert.equal(computeScrollEdgeProgress(240, 8, 72), 1);
  assert.equal(computeScrollEdgeProgress(Number.NaN, 8, 72), 0);
});

test('getScrollEdgeRange differentiates library vs hero-backed views', () => {
  const lib = getScrollEdgeRange('library');
  const detail = getScrollEdgeRange('detail');
  const profile = getScrollEdgeRange('profile');
  assert.ok(lib.startPx < detail.startPx);
  assert.deepEqual(detail, profile);
});

test('computeCollapsedTitleProgress stays hidden near top and reveals smoothly after large heading scrolls out', () => {
  const libRange = getCollapsedTitleRange('library');
  assert.equal(computeCollapsedTitleProgress(0, 'library'), 0);
  assert.equal(computeCollapsedTitleProgress(libRange.startPx, 'library'), 0);
  const mid = (libRange.startPx + libRange.endPx) / 2;
  assert.equal(computeCollapsedTitleProgress(mid, 'library'), 0.5);
  assert.equal(computeCollapsedTitleProgress(libRange.endPx + 20, 'library'), 1);

  assert.equal(computeCollapsedTitleProgress(100, 'detail'), 0);
  assert.equal(computeCollapsedTitleProgress(320, 'detail'), 1);
  assert.equal(computeCollapsedTitleProgress(120, 'profile'), 0);
  assert.equal(computeCollapsedTitleProgress(280, 'profile'), 1);
});

test('shouldShowSyncBadgeInToolbar stays quiet when idle/local and surfaces actionable states', () => {
  assert.equal(shouldShowSyncBadgeInToolbar(null), false);
  assert.equal(shouldShowSyncBadgeInToolbar(undefined), false);
  assert.equal(
    shouldShowSyncBadgeInToolbar({ phase: 'local', pendingCount: 0 }),
    false
  );
  assert.equal(
    shouldShowSyncBadgeInToolbar({ phase: 'synced', pendingCount: 0 }),
    false
  );
  assert.equal(
    shouldShowSyncBadgeInToolbar({ phase: 'syncing', pendingCount: 0 }),
    true
  );
  assert.equal(
    shouldShowSyncBadgeInToolbar({ phase: 'queued', pendingCount: 2 }),
    true
  );
  assert.equal(
    shouldShowSyncBadgeInToolbar({ phase: 'offline', pendingCount: 0 }),
    true
  );
  assert.equal(
    shouldShowSyncBadgeInToolbar({ phase: 'error', pendingCount: 1 }),
    true
  );
  assert.equal(
    shouldShowSyncBadgeInToolbar({ phase: 'synced', pendingCount: 1 }),
    true
  );
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { computeScrollEdgeProgress, getScrollEdgeRange } from './motion';

test('computeScrollEdgeProgress stays 0 at and below startPx or invalid inputs', () => {
  assert.equal(computeScrollEdgeProgress(0, 96, 260), 0);
  assert.equal(computeScrollEdgeProgress(40, 96, 260), 0);
  assert.equal(computeScrollEdgeProgress(96, 96, 260), 0);
  assert.equal(computeScrollEdgeProgress(-12, 8, 72), 0);
  assert.equal(computeScrollEdgeProgress(Number.NaN, 8, 72), 0);
});

test('computeScrollEdgeProgress produces monotonic smoothstep values between startPx and endPx', () => {
  const q1 = computeScrollEdgeProgress(137, 96, 260); // 25% linear -> smoothstep 0.15625
  const mid = computeScrollEdgeProgress(178, 96, 260); // 50% linear -> smoothstep 0.5
  const q3 = computeScrollEdgeProgress(219, 96, 260); // 75% linear -> smoothstep 0.84375

  assert.equal(mid, 0.5);
  assert.ok(q1 > 0 && q1 < 0.25, `expected gentle smoothstep start, got ${q1}`);
  assert.ok(q3 > 0.75 && q3 < 1, `expected gentle smoothstep finish, got ${q3}`);
  assert.ok(q1 < mid && mid < q3);
});

test('computeScrollEdgeProgress clamps cleanly at 1 at and past endPx', () => {
  assert.equal(computeScrollEdgeProgress(260, 96, 260), 1);
  assert.equal(computeScrollEdgeProgress(900, 96, 260), 1);
  assert.equal(computeScrollEdgeProgress(50, 20, 20), 1);
});

test('getScrollEdgeRange keeps hero views crystal clear through top hero band and fades library gently', () => {
  const detailRange = getScrollEdgeRange('detail');
  const profileRange = getScrollEdgeRange('profile');
  const libraryRange = getScrollEdgeRange('library');

  assert.ok(detailRange.startPx >= 80 && detailRange.endPx > detailRange.startPx + 100);
  assert.deepEqual(profileRange, detailRange);
  assert.ok(libraryRange.startPx >= 4 && libraryRange.endPx > libraryRange.startPx + 40);
});

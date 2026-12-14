import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProfileIdentitySegments,
  computeMetricSharePercent,
  computeScrollEdgeState,
} from './sheet-chrome';

test('computeScrollEdgeState detects top, middle, bottom, and non-overflowing sheets', () => {
  assert.deepEqual(computeScrollEdgeState(0, 600, 600), {
    scrolledFromTop: false,
    hasMoreBelow: false,
  });

  assert.deepEqual(computeScrollEdgeState(0, 1000, 500), {
    scrolledFromTop: false,
    hasMoreBelow: true,
  });

  assert.deepEqual(computeScrollEdgeState(120, 1000, 500), {
    scrolledFromTop: true,
    hasMoreBelow: true,
  });

  assert.deepEqual(computeScrollEdgeState(498, 1000, 500), {
    scrolledFromTop: true,
    hasMoreBelow: false,
  });

  assert.deepEqual(computeScrollEdgeState(-10, Number.NaN, 400), {
    scrolledFromTop: false,
    hasMoreBelow: false,
  });
});

test('buildProfileIdentitySegments emits clean deduplicated segments without pills', () => {
  assert.deepEqual(
    buildProfileIdentitySegments({
      subtitle: 'collector@example.com',
      malUsername: '@frieren_fan',
      syncLabel: 'Synced account',
    }),
    [
      { id: 'subtitle', text: 'collector@example.com', tone: 'secondary' },
      { id: 'mal', text: 'MAL @frieren_fan', tone: 'primary' },
      { id: 'sync', text: 'Synced account', tone: 'accent' },
    ]
  );

  // Deduplicates when syncLabel repeats local mode subtitle
  assert.deepEqual(
    buildProfileIdentitySegments({
      subtitle: 'Local Demo Mode',
      malUsername: '',
      syncLabel: 'local demo mode',
    }),
    [{ id: 'subtitle', text: 'Local Demo Mode', tone: 'secondary' }]
  );
});

test('computeMetricSharePercent safely clamps percentages and handles zero totals', () => {
  assert.equal(computeMetricSharePercent(3, 8), 38);
  assert.equal(computeMetricSharePercent(0, 8), 0);
  assert.equal(computeMetricSharePercent(5, 0), 0);
  assert.equal(computeMetricSharePercent(120, 100), 100);
  assert.equal(computeMetricSharePercent(-4, 10), 0);
});

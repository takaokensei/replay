import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyApiRateLimitTier,
  createRateLimiterStore,
} from './rateLimiter.ts';
import {
  parsePositiveIntId,
  sanitizeNumericIdBatch,
} from './apiSecurity.ts';

test('classifyApiRateLimitTier routes endpoints into expected protection tiers', () => {
  assert.equal(classifyApiRateLimitTier('/health', 'GET'), 'health');
  assert.equal(classifyApiRateLimitTier('/api/health', 'GET'), 'health');
  assert.equal(classifyApiRateLimitTier('/games', 'OPTIONS'), 'health');
  assert.equal(classifyApiRateLimitTier('/games', 'GET'), 'library');
  assert.equal(classifyApiRateLimitTier('/api/games/123', 'PATCH'), 'library');
  assert.equal(classifyApiRateLimitTier('/anime/search', 'GET'), 'metadata');
  assert.equal(classifyApiRateLimitTier('/mal/scores', 'POST'), 'metadata');
  assert.equal(classifyApiRateLimitTier('/import/mal', 'POST'), 'import_ai');
  assert.equal(classifyApiRateLimitTier('/ai/recommendations', 'POST'), 'import_ai');
  assert.equal(classifyApiRateLimitTier('/auth/mal/sync', 'POST'), 'import_ai');
  assert.equal(classifyApiRateLimitTier('/drive/transcode/abc', 'GET'), 'media_strict');
  assert.equal(classifyApiRateLimitTier('/drive/stream-ticket', 'POST'), 'media_strict');
  assert.equal(classifyApiRateLimitTier('/drive/stream/abc', 'GET'), 'media_burst');
  assert.equal(classifyApiRateLimitTier('/recap/media-proxy', 'GET'), 'media_burst');
});

test('createRateLimiterStore enforces limits per tier and resets cleanly after window', () => {
  let clock = 10_000;
  const store = createRateLimiterStore({
    now: () => clock,
    policies: {
      import_ai: { tier: 'import_ai', windowMs: 10_000, maxRequests: 2 },
    },
  });

  const first = store.evaluate('198.51.100.1', '/import/mal', 'POST');
  assert.equal(first.allowed, true);
  assert.equal(first.remaining, 1);

  const second = store.evaluate('198.51.100.1', '/import/mal', 'POST');
  assert.equal(second.allowed, true);
  assert.equal(second.remaining, 0);

  const third = store.evaluate('198.51.100.1', '/import/mal', 'POST');
  assert.equal(third.allowed, false);
  assert.equal(third.remaining, 0);
  assert.ok(third.resetAfterSeconds >= 1);

  // Separate tier for same client stays unaffected
  const libraryReq = store.evaluate('198.51.100.1', '/games', 'GET');
  assert.equal(libraryReq.allowed, true);

  // Advance past window -> bucket resets
  clock += 10_001;
  const afterWindow = store.evaluate('198.51.100.1', '/import/mal', 'POST');
  assert.equal(afterWindow.allowed, true);
  assert.equal(afterWindow.remaining, 1);
});

test('createRateLimiterStore evicts expired entries when maxBuckets cap is reached', () => {
  let clock = 1_000;
  const store = createRateLimiterStore({
    maxBuckets: 64,
    now: () => clock,
  });

  for (let i = 0; i < 80; i += 1) {
    store.evaluate(`203.0.113.${i}`, '/anime/search', 'GET');
  }
  assert.ok(store.size() <= 64);

  clock += 120_000;
  store.evaluate('198.51.100.99', '/anime/search', 'GET');
  assert.ok(store.size() <= 64);
});

test('apiSecurity sanitizes numeric ID batches and positive integer params', () => {
  const ids = sanitizeNumericIdBatch(
    ['100', 200, '100', 'bad', '-5', '999999999999', '300'],
    3
  );
  assert.deepEqual(ids, ['100', '200', '300']);

  assert.equal(parsePositiveIntId('42'), 42);
  assert.equal(parsePositiveIntId('0'), null);
  assert.equal(parsePositiveIntId('-1'), null);
  assert.equal(parsePositiveIntId('42abc'), null);
});

test('createRateLimiterStore rejects zero/negative maxRequests and normalizes invalid windowMs safely', () => {
  let clock = 50_000;
  const zeroQuotaStore = createRateLimiterStore({
    now: () => clock,
    policies: {
      import_ai: { tier: 'import_ai', windowMs: 10_000, maxRequests: 0 },
    },
  });
  const deniedFirst = zeroQuotaStore.evaluate('198.51.100.7', '/import/mal', 'POST');
  assert.equal(deniedFirst.allowed, false);
  assert.equal(deniedFirst.remaining, 0);

  // Invalid windowMs <= 0 must fall back to default 60s window rather than disabling limits
  const badWindowStore = createRateLimiterStore({
    now: () => clock,
    policies: {
      import_ai: { tier: 'import_ai', windowMs: 0, maxRequests: 1 },
    },
  });
  assert.equal(badWindowStore.evaluate('198.51.100.8', '/import/mal', 'POST').allowed, true);
  assert.equal(badWindowStore.evaluate('198.51.100.8', '/import/mal', 'POST').allowed, false);
  clock += 60_001;
  assert.equal(badWindowStore.evaluate('198.51.100.8', '/import/mal', 'POST').allowed, true);
});


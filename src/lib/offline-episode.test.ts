import test from 'node:test';
import assert from 'node:assert/strict';
import { slotKey, verifyRange } from './offline-episode';

test('offline files are isolated by account, profile and series', async () => {
  const keys = await Promise.all([['a', 'b', 'c'], ['b', 'b', 'c'], ['a', 'c', 'c'], ['a', 'b', 'd']].map(slotKey));
  assert.equal(new Set(keys).size, 4);
  await assert.rejects(slotKey(['', 'b', 'c']));
});

test('offline bytes require exact partial responses', () => {
  const part = (status: number, value: string) => new Response(null, {status, headers: {'Content-Range': value}});
  verifyRange(part(206, 'bytes 4-7/10'), 4, 7, 10);
  for (const status of [200, 401, 403, 416, 429, 503]) {
    assert.throws(() => verifyRange(part(status, 'bytes 4-7/10'), 4, 7, 10));
  }
  assert.throws(() => verifyRange(part(206, 'bytes 0-3/10'), 4, 7, 10));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createLatestRequestGuard,
  isAbortLikeError,
} from './async-guard.ts';

test('createLatestRequestGuard aborts superseded requests and tracks only the newest active token', () => {
  const guard = createLatestRequestGuard();

  const first = guard.begin();
  assert.equal(first.isCurrent(), true);
  assert.equal(guard.isCurrent(first), true);
  assert.equal(first.signal.aborted, false);

  // Starting a newer request immediately aborts and invalidates the first
  const second = guard.begin();
  assert.equal(first.signal.aborted, true);
  assert.equal(first.isCurrent(), false);
  assert.equal(guard.isCurrent(first), false);
  assert.equal(second.signal.aborted, false);
  assert.equal(second.isCurrent(), true);

  // Finishing an old token does not disturb the active second request
  guard.finish(first);
  assert.equal(second.isCurrent(), true);

  // Explicit abort invalidates active request (e.g. profile switch or unmount)
  guard.abort();
  assert.equal(second.signal.aborted, true);
  assert.equal(second.isCurrent(), false);
});

test('isAbortLikeError recognizes AbortError names and aborted signals cleanly', () => {
  const controller = new AbortController();
  assert.equal(isAbortLikeError(new Error('network down'), controller.signal), false);

  const abortErr = Object.assign(new Error('aborted'), { name: 'AbortError' });
  assert.equal(isAbortLikeError(abortErr), true);

  controller.abort();
  assert.equal(isAbortLikeError(new TypeError('Failed to fetch'), controller.signal), true);
  assert.equal(isAbortLikeError(null, controller.signal), true);
  assert.equal(isAbortLikeError('plain error'), false);
});

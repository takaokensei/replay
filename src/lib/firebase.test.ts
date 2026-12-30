import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createRetryableLazyLoader,
  getLoadedFirebaseAuth,
} from './firebase.ts';
import {
  handleFirestoreError,
  OperationType,
} from './workspace-cloud-sync.ts';

test('createRetryableLazyLoader returns null before load and deduplicates concurrent calls', async () => {
  let calls = 0;
  let resolveLoader!: (value: { id: string }) => void;

  const loader = createRetryableLazyLoader<{ id: string }>(() => {
    calls += 1;
    return new Promise((resolve) => {
      resolveLoader = resolve;
    });
  });

  assert.equal(loader.getLoaded(), null);

  const p1 = loader.load();
  const p2 = loader.load();
  assert.equal(calls, 1, 'concurrent callers must share a single import promise');

  resolveLoader({ id: 'firebase-ready' });
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.deepEqual(r1, { id: 'firebase-ready' });
  assert.strictEqual(r1, r2);
  assert.strictEqual(loader.getLoaded(), r1);

  const r3 = await loader.load();
  assert.strictEqual(r3, r1);
  assert.equal(calls, 1, 'subsequent loads must reuse cached value');
});

test('createRetryableLazyLoader clears pending promise on rejection so retries succeed', async () => {
  let attempt = 0;
  const loader = createRetryableLazyLoader<string>(async () => {
    attempt += 1;
    if (attempt === 1) {
      throw new Error('transient network error');
    }
    return 'recovered';
  });

  await assert.rejects(() => loader.load(), /transient network error/);
  assert.equal(loader.getLoaded(), null);

  const value = await loader.load();
  assert.equal(value, 'recovered');
  assert.equal(loader.getLoaded(), 'recovered');
  assert.equal(attempt, 2);
});

test('getLoadedFirebaseAuth is null before lazy load and handleFirestoreError handles unloaded auth safely', () => {
  assert.equal(getLoadedFirebaseAuth(), null);

  const originalConsoleError = console.error;
  console.error = () => {};
  try {
    assert.throws(
      () =>
        handleFirestoreError(
          new Error('permission-denied'),
          OperationType.GET,
          'users/test'
        ),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        const parsed = JSON.parse(err.message);
        assert.equal(parsed.error, 'permission-denied');
        assert.equal(parsed.operationType, 'get');
        assert.equal(parsed.path, 'users/test');
        assert.equal(parsed.authInfo.userId, undefined);
        assert.deepEqual(parsed.authInfo.providerInfo, []);
        return true;
      }
    );
  } finally {
    console.error = originalConsoleError;
  }
});

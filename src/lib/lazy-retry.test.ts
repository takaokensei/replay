import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getSafeSessionStorage,
  importWithRetry,
  isDynamicImportError,
  shouldAttemptChunkReload,
  type MinimalStorage,
} from './lazy-retry.ts';

function createMemoryStorage(): MinimalStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

describe('lazy-retry dynamic import resilience', () => {
  it('identifies Vite, Safari, Firefox, and Webpack dynamic import failures', () => {
    assert.equal(
      isDynamicImportError(
        new TypeError(
          'Failed to fetch dynamically imported module: https://example.com/src/components/GameDetailView.tsx'
        )
      ),
      true
    );
    assert.equal(
      isDynamicImportError(new TypeError('Importing a module script failed.')),
      true
    );
    assert.equal(
      isDynamicImportError(new Error('ChunkLoadError: Loading chunk 12 failed')),
      true
    );
    assert.equal(
      isDynamicImportError(new Error('504 (Outdated Optimize Dep)')),
      true
    );
    assert.equal(isDynamicImportError(new Error('Cannot read properties of undefined')), false);
    assert.equal(isDynamicImportError(null), false);
    assert.equal(getSafeSessionStorage(), null);
  });

  it('retries transient dynamic import errors and succeeds without reloading', async () => {
    let attempts = 0;
    let reloaded = false;
    const result = await importWithRetry(
      async () => {
        attempts += 1;
        if (attempts < 3) {
          throw new TypeError('Failed to fetch dynamically imported module: /GameDetailView.tsx');
        }
        return { ok: true };
      },
      {
        retryDelaysMs: [1, 1],
        sleep: async () => {},
        storage: createMemoryStorage(),
        onReload: () => {
          reloaded = true;
        },
      }
    );

    assert.deepEqual(result, { ok: true });
    assert.equal(attempts, 3);
    assert.equal(reloaded, false);
  });

  it('does not retry non-chunk runtime errors', async () => {
    let attempts = 0;
    await assert.rejects(
      () =>
        importWithRetry(
          async () => {
            attempts += 1;
            throw new ReferenceError('Some unrelated error');
          },
          {
            retryDelaysMs: [1, 1],
            sleep: async () => {},
            storage: createMemoryStorage(),
          }
        ),
      /Some unrelated error/
    );
    assert.equal(attempts, 1);
  });

  it('guards automatic reload with a cooldown to prevent reload loops', () => {
    const storage = createMemoryStorage();
    assert.equal(shouldAttemptChunkReload(storage, 10_000, 15_000), true);
    assert.equal(shouldAttemptChunkReload(storage, 15_000, 15_000), false);
    assert.equal(shouldAttemptChunkReload(storage, 26_000, 15_000), true);
  });

  it('triggers a single reload when retries exhaust, falls back cleanly if reload does not navigate, and never loops within cooldown', async () => {
    const storage = createMemoryStorage();
    let reloadCount = 0;

    await assert.rejects(
      () =>
        importWithRetry(
          async () => {
            throw new TypeError('Failed to fetch dynamically imported module: /GameDetailView.tsx');
          },
          {
            retryDelaysMs: [1],
            reloadGraceMs: 1,
            sleep: async () => {},
            storage,
            now: () => 50_000,
            onReload: () => {
              reloadCount += 1;
            },
          }
        ),
      /Failed to fetch dynamically imported module/
    );
    assert.equal(reloadCount, 1);

    // Second failure within cooldown does NOT reload again
    await assert.rejects(
      () =>
        importWithRetry(
          async () => {
            throw new TypeError('Failed to fetch dynamically imported module: /GameDetailView.tsx');
          },
          {
            retryDelaysMs: [1],
            reloadGraceMs: 1,
            sleep: async () => {},
            storage,
            now: () => 55_000,
            onReload: () => {
              reloadCount += 1;
            },
          }
        ),
      /Failed to fetch dynamically imported module/
    );
    assert.equal(reloadCount, 1);
  });
});

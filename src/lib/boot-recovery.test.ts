import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOOT_RELOAD_STORAGE_KEY,
  DEV_SW_CLEANUP_SCRIPT,
  evaluateBootAutoReload,
  isFatalBootScriptFailure,
  type BootReloadStorage,
} from './boot-recovery';

function createMemoryStorage(): BootReloadStorage & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

test('evaluateBootAutoReload allows up to maxAttempts within cooldown then stops', () => {
  const storage = createMemoryStorage();
  const t0 = 1_700_000_000_000;

  assert.deepEqual(evaluateBootAutoReload(storage, t0, 20_000, 2), {
    shouldReload: true,
    attempt: 1,
  });
  assert.deepEqual(evaluateBootAutoReload(storage, t0 + 3_000, 20_000, 2), {
    shouldReload: true,
    attempt: 2,
  });
  assert.deepEqual(evaluateBootAutoReload(storage, t0 + 6_000, 20_000, 2), {
    shouldReload: false,
    attempt: 2,
  });
  // After cooldown window expires, resets cleanly
  assert.deepEqual(evaluateBootAutoReload(storage, t0 + 25_000, 20_000, 2), {
    shouldReload: true,
    attempt: 1,
  });
});

test('evaluateBootAutoReload handles null or throwing storage safely', () => {
  assert.deepEqual(evaluateBootAutoReload(null), {
    shouldReload: false,
    attempt: 0,
  });
  const throwingStorage: BootReloadStorage = {
    getItem: () => {
      throw new Error('SecurityError');
    },
    setItem: () => {
      throw new Error('SecurityError');
    },
  };
  assert.deepEqual(evaluateBootAutoReload(throwingStorage), {
    shouldReload: false,
    attempt: 0,
  });
  assert.equal(BOOT_RELOAD_STORAGE_KEY.length > 0, true);
});

test('isFatalBootScriptFailure detects entry script failures and Vite 504 errors', () => {
  assert.equal(
    isFatalBootScriptFailure({
      targetTagName: 'SCRIPT',
      targetSrc: 'https://example.com/src/main.tsx',
    }),
    true
  );
  assert.equal(
    isFatalBootScriptFailure({
      targetTagName: 'SCRIPT',
      targetSrc: 'https://example.com/assets/index-D4pTmv8v.js',
    }),
    true
  );
  assert.equal(
    isFatalBootScriptFailure({
      message: '504 (Outdated Optimize Dep)',
    }),
    true
  );
  assert.equal(
    isFatalBootScriptFailure({
      targetTagName: 'IMG',
      targetSrc: 'https://cdn.myanimelist.net/images/anime/1.jpg',
    }),
    false
  );
});

test('DEV_SW_CLEANUP_SCRIPT unregisters stale service workers and purges replay-shell caches', () => {
  assert.match(DEV_SW_CLEANUP_SCRIPT, /self\.skipWaiting\(\)/);
  assert.match(DEV_SW_CLEANUP_SCRIPT, /self\.registration\.unregister\(\)/);
  assert.match(DEV_SW_CLEANUP_SCRIPT, /replay-shell/);
});

/**
 * Pure helpers for REPLAY's pre-React boot recovery and dev-mode service worker
 * eviction. Kept dependency-free so both server.ts and client unit tests can
 * import and verify them directly.
 */

export const DEV_SW_CLEANUP_SCRIPT = `/* REPLAY dev-mode service worker cleanup */
self.addEventListener('install', () => {
  self.skipWaiting();
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('replay-shell'))
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.registration.unregister())
      .then(() => self.clients.matchAll({ type: 'window' }))
      .then((clients) => {
        clients.forEach((client) => {
          if ('navigate' in client && typeof client.navigate === 'function') {
            client.navigate(client.url).catch(() => undefined);
          }
        });
      })
      .catch(() => undefined)
  );
});
`;

export const BOOT_RELOAD_STORAGE_KEY = 'replay:boot-reload-state';
export const DEFAULT_BOOT_RELOAD_COOLDOWN_MS = 20_000;
export const DEFAULT_BOOT_MAX_AUTO_RELOADS = 2;

export interface BootReloadStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem?: (key: string) => void;
}

export interface BootReloadDecision {
  shouldReload: boolean;
  attempt: number;
}

/**
 * Decides whether the pre-React boot watchdog should automatically reload
 * the page (to recover from transient 502/503 dev-server restarts or Vite
 * 504 Outdated Optimize Dep responses) without entering an infinite loop.
 */
export function evaluateBootAutoReload(
  storage: BootReloadStorage | null | undefined,
  nowMs: number = Date.now(),
  cooldownMs: number = DEFAULT_BOOT_RELOAD_COOLDOWN_MS,
  maxAttempts: number = DEFAULT_BOOT_MAX_AUTO_RELOADS
): BootReloadDecision {
  if (!storage) {
    return { shouldReload: false, attempt: 0 };
  }
  try {
    const raw = storage.getItem(BOOT_RELOAD_STORAGE_KEY);
    let count = 0;
    let firstAt = nowMs;
    if (raw) {
      const parts = raw.split(':');
      const parsedCount = Number(parts[0]);
      const parsedTs = Number(parts[1]);
      if (
        Number.isFinite(parsedCount) &&
        Number.isFinite(parsedTs) &&
        parsedTs > 0 &&
        nowMs - parsedTs < cooldownMs
      ) {
        count = parsedCount;
        firstAt = parsedTs;
      }
    }
    if (count >= maxAttempts) {
      return { shouldReload: false, attempt: count };
    }
    const nextAttempt = count + 1;
    storage.setItem(BOOT_RELOAD_STORAGE_KEY, `${nextAttempt}:${firstAt}`);
    return { shouldReload: true, attempt: nextAttempt };
  } catch {
    return { shouldReload: false, attempt: 0 };
  }
}

/**
 * Returns true if an error message or script URL indicates a fatal module/asset
 * boot error before React mounts.
 */
export function isFatalBootScriptFailure(input: {
  targetTagName?: string | null;
  targetSrc?: string | null;
  message?: string | null;
}): boolean {
  const tag = (input.targetTagName || '').toUpperCase();
  const src = input.targetSrc || '';
  if (tag === 'SCRIPT' && (/\/src\/main\.tsx/i.test(src) || /\/assets\/index-[^/]+\.js/i.test(src))) {
    return true;
  }
  const msg = input.message || '';
  return /failed to fetch dynamically imported module|importing a module script failed|outdated optimize dep|loading chunk \d+ failed|chunkloaderror|syntaxerror|unexpected token/i.test(
    msg
  );
}

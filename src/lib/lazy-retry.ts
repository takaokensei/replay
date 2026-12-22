import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

const CHUNK_RELOAD_STORAGE_KEY = 'replay:chunk-reload-at';
const DEFAULT_RELOAD_COOLDOWN_MS = 15_000;
const DEFAULT_RELOAD_GRACE_MS = 2_500;

export interface MinimalStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

/**
 * Safely reads `window.sessionStorage` without throwing `SecurityError`
 * inside cross-origin or sandboxed preview iframes.
 */
export function getSafeSessionStorage(): MinimalStorage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * Returns true when an error originated from a failed ES dynamic import / stale JS chunk
 * (e.g. after a dev-server restart, Vite optimizeDeps refresh, or a fresh production deploy).
 */
export function isDynamicImportError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : typeof error === 'string'
        ? error
        : '';
  if (!message) return false;
  return /failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module|loading chunk \d+ failed|chunkloaderror|unable to preload css|outdated optimize dep/i.test(
    message
  );
}

/**
 * Prevents infinite reload loops by allowing at most one automatic page reload
 * within `cooldownMs` (default 15s).
 */
export function shouldAttemptChunkReload(
  storage: MinimalStorage | null | undefined,
  nowMs: number = Date.now(),
  cooldownMs: number = DEFAULT_RELOAD_COOLDOWN_MS
): boolean {
  if (!storage) return false;
  try {
    const raw = storage.getItem(CHUNK_RELOAD_STORAGE_KEY);
    const lastAttempt = raw ? Number(raw) : 0;
    if (Number.isFinite(lastAttempt) && lastAttempt > 0 && nowMs - lastAttempt < cooldownMs) {
      return false;
    }
    storage.setItem(CHUNK_RELOAD_STORAGE_KEY, String(nowMs));
    return true;
  } catch {
    return false;
  }
}

export interface ImportWithRetryOptions {
  retryDelaysMs?: number[];
  reloadGraceMs?: number;
  sleep?: (ms: number) => Promise<void>;
  storage?: MinimalStorage | null;
  onReload?: () => void;
  now?: () => number;
}

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => {
    globalThis.setTimeout(resolve, ms);
  });

/**
 * Executes a dynamic `import()` factory with short backoff retries for transient
 * network/dev-server hiccups, falling back to a single guarded reload if the
 * deployed chunk manifest changed. Never hangs Suspense indefinitely if reload
 * is suppressed by the host environment.
 */
export async function importWithRetry<T>(
  importer: () => Promise<T>,
  options: ImportWithRetryOptions = {}
): Promise<T> {
  const retryDelaysMs = options.retryDelaysMs ?? [250, 700];
  const reloadGraceMs = options.reloadGraceMs ?? DEFAULT_RELOAD_GRACE_MS;
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? Date.now;

  let lastError: unknown;
  for (let attempt = 0; attempt <= retryDelaysMs.length; attempt += 1) {
    try {
      return await importer();
    } catch (error) {
      lastError = error;
      if (!isDynamicImportError(error)) {
        throw error;
      }
      if (attempt < retryDelaysMs.length) {
        await sleep(retryDelaysMs[attempt]);
      }
    }
  }

  const storage =
    options.storage !== undefined ? options.storage : getSafeSessionStorage();
  const onReload =
    options.onReload ??
    (typeof window !== 'undefined'
      ? () => {
          try {
            window.location.reload();
          } catch {
            // Ignore navigation errors in restricted iframes
          }
        }
      : undefined);

  if (onReload && shouldAttemptChunkReload(storage, now())) {
    onReload();
    // Give the browser a brief grace window to navigate; if reload is blocked,
    // reject cleanly so AppErrorBoundary renders a visible recovery button instead of a blank screen.
    await sleep(reloadGraceMs);
  }

  throw lastError;
}

/**
 * Drop-in replacement for React.lazy that automatically recovers from transient
 * dynamic module fetch errors and stale chunks after deploys or server restarts.
 */
export function lazyWithRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>
): LazyExoticComponent<T> {
  return lazy(() => importWithRetry(importer));
}

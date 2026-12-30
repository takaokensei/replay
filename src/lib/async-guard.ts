/**
 * Small, deterministic cancellation & staleness guard for async UI requests
 * (folder browsers, profile-scoped syncs, media analysis) so superseded or
 * unmounted operations never overwrite newer state.
 */
export interface ActiveRequestToken {
  readonly id: number;
  readonly signal: AbortSignal;
  isCurrent: () => boolean;
}

export interface LatestRequestGuard {
  /** Aborts any prior in-flight request and mints a fresh request token. */
  begin: () => ActiveRequestToken;
  /** Aborts the active request (if any) and invalidates its token. */
  abort: () => void;
  /** Returns true only if `token` is still the latest active non-aborted request. */
  isCurrent: (token: ActiveRequestToken) => boolean;
  /** Clears the stored controller reference when `token` finishes cleanly. */
  finish: (token: ActiveRequestToken) => void;
}

export function createLatestRequestGuard(): LatestRequestGuard {
  let seq = 0;
  let activeId = 0;
  let activeController: AbortController | null = null;

  const isCurrent = (token: ActiveRequestToken): boolean =>
    token.id === activeId && !token.signal.aborted;

  return {
    begin() {
      activeController?.abort();
      seq += 1;
      const id = seq;
      const controller = new AbortController();
      activeId = id;
      activeController = controller;
      const token: ActiveRequestToken = {
        id,
        signal: controller.signal,
        isCurrent: () => id === activeId && !controller.signal.aborted,
      };
      return token;
    },
    abort() {
      seq += 1;
      activeId = seq;
      activeController?.abort();
      activeController = null;
    },
    isCurrent,
    finish(token) {
      if (token.id === activeId) {
        activeController = null;
      }
    },
  };
}

export function isAbortLikeError(
  err: unknown,
  signal?: AbortSignal | null
): boolean {
  if (signal?.aborted) return true;
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: unknown }).name;
  return name === 'AbortError';
}

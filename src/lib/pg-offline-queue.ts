import type { GameFormInput } from '@/src/lib/games-logic';

export type PgMutationKind = 'create' | 'update' | 'delete' | 'favorites-sync';

export interface PgFavoritePatch {
  id: number;
  isFavorite: boolean;
}

export interface PgQueuedMutation {
  id: string;
  kind: PgMutationKind;
  gameId?: number;
  tempId?: number;
  createInput?: GameFormInput;
  updatePatch?: Partial<GameFormInput>;
  favoritePatches?: PgFavoritePatch[];
  queuedAt: string;
  retries: number;
  lastError?: string;
}

export type PgSyncPhase =
  | 'synced'
  | 'queued'
  | 'syncing'
  | 'offline'
  | 'error'
  | 'local';

export interface PgSyncSnapshot {
  phase: PgSyncPhase;
  pendingCount: number;
  isOnline: boolean;
  isAuthenticated: boolean;
  lastSyncedAt: string | null;
  lastError: string | null;
}

export const PG_OFFLINE_QUEUE_STORAGE_KEY = 'replay:pg-offline-queue:v1';
export const PG_LAST_SYNCED_STORAGE_KEY = 'replay:pg-last-synced:v1';

export function buildPgQueueStorageKey(userId?: string | null): string {
  const safeUid = (userId ?? '').trim();
  return safeUid
    ? `${PG_OFFLINE_QUEUE_STORAGE_KEY}:${safeUid}`
    : PG_OFFLINE_QUEUE_STORAGE_KEY;
}

export function createMutationId(now = Date.now()): string {
  return `pgq_${now}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Allocates a unique negative integer temporary ID for an offline-created item.
 * Prevents same-millisecond collisions (e.g., rapid batch creates) that would
 * otherwise corrupt queue coalescing and server-ID replacement during flush.
 */
export function allocateOfflineTempId(
  existingIds: Iterable<number>,
  nowMs: number = Date.now()
): number {
  const taken = new Set<number>();
  for (const id of existingIds) {
    if (typeof id === 'number' && Number.isFinite(id) && id < 0) {
      taken.add(Math.trunc(id));
    }
  }
  const base =
    typeof nowMs === 'number' && Number.isFinite(nowMs)
      ? Math.max(1, Math.floor(nowMs))
      : Math.max(1, Math.floor(Date.now()));
  let candidate = -base;
  while (taken.has(candidate)) {
    candidate -= 1;
  }
  return candidate;
}

export interface LibraryScopeIdentity {
  userId: string | null;
  profileId: string;
}

/**
 * Verifies that an async cloud mutation still belongs to the currently active
 * user and profile before committing to in-memory React state.
 */
export function isLibraryScopeCurrent(
  request: LibraryScopeIdentity,
  current: LibraryScopeIdentity
): boolean {
  return (
    request.userId === current.userId &&
    request.profileId === current.profileId
  );
}

/**
 * Pure coalescing enqueue for PostgreSQL offline mutations:
 * - Consecutive PATCH updates for the same `gameId` merge into a single mutation.
 * - Updates to an unsynced offline-created item (`tempId`) fold directly into the pending `create`.
 * - Deleting an unsynced offline-created item cancels both operations cleanly.
 * - Deleting an existing item drops obsolete pending updates for that item first.
 * - Consecutive `favorites-sync` batches merge by item ID (last write wins).
 */
export function enqueuePgMutation(
  queue: readonly PgQueuedMutation[],
  incoming: PgQueuedMutation
): PgQueuedMutation[] {
  const next = [...queue];

  if (incoming.kind === 'update' && typeof incoming.gameId === 'number') {
    // Fold update into a pending offline create if it targets the same tempId
    const createIdx = next.findIndex(
      (item) => item.kind === 'create' && item.tempId === incoming.gameId
    );
    if (createIdx !== -1 && incoming.updatePatch) {
      const existing = next[createIdx];
      next[createIdx] = {
        ...existing,
        createInput: existing.createInput
          ? { ...existing.createInput, ...incoming.updatePatch }
          : existing.createInput,
        queuedAt: incoming.queuedAt,
      };
      return next;
    }

    // Merge into an existing pending update for the same gameId
    const updateIdx = next.findIndex(
      (item) => item.kind === 'update' && item.gameId === incoming.gameId
    );
    if (updateIdx !== -1) {
      const existing = next[updateIdx];
      next[updateIdx] = {
        ...existing,
        updatePatch: {
          ...(existing.updatePatch ?? {}),
          ...(incoming.updatePatch ?? {}),
        },
        queuedAt: incoming.queuedAt,
        lastError: undefined,
      };
      return next;
    }

    next.push(incoming);
    return next;
  }

  if (incoming.kind === 'delete' && typeof incoming.gameId === 'number') {
    const createIdx = next.findIndex(
      (item) => item.kind === 'create' && item.tempId === incoming.gameId
    );
    if (createIdx !== -1) {
      // Never existed in PostgreSQL yet — cancel out completely
      return next.filter(
        (item) =>
          item.tempId !== incoming.gameId && item.gameId !== incoming.gameId
      );
    }

    const withoutObsolete = next.filter(
      (item) =>
        !(
          (item.kind === 'update' || item.kind === 'delete') &&
          item.gameId === incoming.gameId
        )
    );
    withoutObsolete.push(incoming);
    return withoutObsolete;
  }

  if (incoming.kind === 'favorites-sync' && incoming.favoritePatches?.length) {
    const remainingPatches: PgFavoritePatch[] = [];
    for (const patch of incoming.favoritePatches) {
      const createIdx = next.findIndex(
        (item) => item.kind === 'create' && item.tempId === patch.id
      );
      if (createIdx !== -1 && next[createIdx].createInput) {
        const existingCreate = next[createIdx];
        next[createIdx] = {
          ...existingCreate,
          createInput: {
            ...existingCreate.createInput!,
            isFavorite: patch.isFavorite,
          },
          queuedAt: incoming.queuedAt,
        };
      } else {
        remainingPatches.push(patch);
      }
    }
    if (remainingPatches.length === 0) {
      return next;
    }

    const existingIdx = next.findIndex((item) => item.kind === 'favorites-sync');
    if (existingIdx !== -1) {
      const merged = new Map<number, boolean>();
      for (const patch of next[existingIdx].favoritePatches ?? []) {
        merged.set(patch.id, patch.isFavorite);
      }
      for (const patch of remainingPatches) {
        merged.set(patch.id, patch.isFavorite);
      }
      next[existingIdx] = {
        ...next[existingIdx],
        favoritePatches: Array.from(merged.entries()).map(([id, isFavorite]) => ({
          id,
          isFavorite,
        })),
        queuedAt: incoming.queuedAt,
        lastError: undefined,
      };
      return next;
    }

    next.push({
      ...incoming,
      favoritePatches: remainingPatches,
    });
    return next;
  }

  next.push(incoming);
  return next;
}

/**
 * Rewrites any queued mutations referencing an offline temporary ID (`tempId`)
 * to use the canonical PostgreSQL `serverId` returned when the `create` flushes.
 */
export function remapPgTempIdInQueue(
  queue: readonly PgQueuedMutation[],
  tempId: number,
  serverId: number
): PgQueuedMutation[] {
  if (tempId === serverId) return [...queue];
  return queue.map((item) => {
    if (
      (item.kind === 'update' || item.kind === 'delete') &&
      item.gameId === tempId
    ) {
      return {
        ...item,
        gameId: serverId,
      };
    }
    if (item.kind === 'favorites-sync' && item.favoritePatches?.length) {
      let changed = false;
      const nextPatches = item.favoritePatches.map((patch) => {
        if (patch.id !== tempId) return patch;
        changed = true;
        return { ...patch, id: serverId };
      });
      if (changed) {
        return {
          ...item,
          favoritePatches: nextPatches,
        };
      }
    }
    return item;
  });
}

export function removePgMutation(
  queue: readonly PgQueuedMutation[],
  mutationId: string
): PgQueuedMutation[] {
  return queue.filter((item) => item.id !== mutationId);
}

export function markPgMutationRetry(
  queue: readonly PgQueuedMutation[],
  mutationId: string,
  errorMessage: string
): PgQueuedMutation[] {
  return queue.map((item) =>
    item.id === mutationId
      ? {
          ...item,
          retries: item.retries + 1,
          lastError: errorMessage,
        }
      : item
  );
}

/**
 * Determines whether a failed PostgreSQL API call should be queued for offline replay
 * rather than surfaced as a permanent validation/auth error.
 */
export function isNetworkOrOfflineError(
  error: unknown,
  httpStatus?: number,
  isOnline = true
): boolean {
  if (!isOnline) return true;
  if (typeof httpStatus === 'number') {
    return httpStatus === 0 || httpStatus === 408 || httpStatus === 429 || httpStatus >= 502;
  }
  if (error instanceof TypeError) {
    return true;
  }
  if (error && typeof error === 'object') {
    const name = String((error as { name?: unknown }).name ?? '').toLowerCase();
    const msg = String((error as { message?: unknown }).message ?? '').toLowerCase();
    if (
      name === 'aborterror' ||
      msg.includes('failed to fetch') ||
      msg.includes('networkerror') ||
      msg.includes('network request failed') ||
      msg.includes('load failed') ||
      msg.includes('offline') ||
      msg.includes('econnrefused') ||
      msg.includes('timeout')
    ) {
      return true;
    }
  }
  return false;
}

export function derivePgSyncSnapshot(input: {
  isOnline: boolean;
  isAuthenticated: boolean;
  pendingCount: number;
  isSyncing: boolean;
  lastSyncedAt: string | null;
  lastError: string | null;
}): PgSyncSnapshot {
  const pendingCount = Math.max(0, Math.floor(input.pendingCount));
  let phase: PgSyncPhase;

  if (input.isSyncing) {
    phase = 'syncing';
  } else if (!input.isOnline) {
    phase = 'offline';
  } else if (input.lastError && pendingCount > 0) {
    phase = 'error';
  } else if (pendingCount > 0) {
    phase = 'queued';
  } else if (!input.isAuthenticated) {
    phase = 'local';
  } else {
    phase = 'synced';
  }

  return {
    phase,
    pendingCount,
    isOnline: input.isOnline,
    isAuthenticated: input.isAuthenticated,
    lastSyncedAt: input.lastSyncedAt,
    lastError: input.lastError,
  };
}

export function sanitizePgQueuePayload(raw: unknown): PgQueuedMutation[] {
  if (!Array.isArray(raw)) return [];
  const validKinds = new Set<PgMutationKind>([
    'create',
    'update',
    'delete',
    'favorites-sync',
  ]);
  const out: PgQueuedMutation[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<PgQueuedMutation>;
    if (
      typeof rec.id !== 'string' ||
      !rec.id.trim() ||
      typeof rec.kind !== 'string' ||
      !validKinds.has(rec.kind as PgMutationKind)
    ) {
      continue;
    }
    out.push({
      id: rec.id,
      kind: rec.kind as PgMutationKind,
      gameId: typeof rec.gameId === 'number' ? rec.gameId : undefined,
      tempId: typeof rec.tempId === 'number' ? rec.tempId : undefined,
      createInput: rec.createInput,
      updatePatch: rec.updatePatch,
      favoritePatches: Array.isArray(rec.favoritePatches)
        ? rec.favoritePatches.filter(
            (p): p is PgFavoritePatch =>
              Boolean(p) &&
              typeof p.id === 'number' &&
              typeof p.isFavorite === 'boolean'
          )
        : undefined,
      queuedAt:
        typeof rec.queuedAt === 'string' && rec.queuedAt
          ? rec.queuedAt
          : new Date().toISOString(),
      retries:
        typeof rec.retries === 'number' && Number.isFinite(rec.retries)
          ? Math.max(0, Math.floor(rec.retries))
          : 0,
      lastError: typeof rec.lastError === 'string' ? rec.lastError : undefined,
    });
  }
  return out;
}

export function loadPgOfflineQueue(userId?: string | null): PgQueuedMutation[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(buildPgQueueStorageKey(userId));
    if (!raw) return [];
    return sanitizePgQueuePayload(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function savePgOfflineQueue(
  queue: readonly PgQueuedMutation[],
  userId?: string | null
): void {
  if (typeof window === 'undefined') return;
  try {
    const key = buildPgQueueStorageKey(userId);
    if (queue.length === 0) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify(queue));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function loadPgLastSyncedAt(userId?: string | null): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const safeUid = (userId ?? '').trim();
    const key = safeUid
      ? `${PG_LAST_SYNCED_STORAGE_KEY}:${safeUid}`
      : PG_LAST_SYNCED_STORAGE_KEY;
    return window.localStorage.getItem(key) || null;
  } catch {
    return null;
  }
}

export function savePgLastSyncedAt(
  isoTimestamp: string,
  userId?: string | null
): void {
  if (typeof window === 'undefined') return;
  try {
    const safeUid = (userId ?? '').trim();
    const key = safeUid
      ? `${PG_LAST_SYNCED_STORAGE_KEY}:${safeUid}`
      : PG_LAST_SYNCED_STORAGE_KEY;
    window.localStorage.setItem(key, isoTimestamp);
  } catch {
    // Ignore storage quota errors
  }
}

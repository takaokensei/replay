import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateOfflineTempId,
  buildPgQueueStorageKey,
  derivePgSyncSnapshot,
  enqueuePgMutation,
  isLibraryScopeCurrent,
  isNetworkOrOfflineError,
  markPgMutationRetry,
  remapPgTempIdInQueue,
  removePgMutation,
  sanitizePgQueuePayload,
  type PgQueuedMutation,
} from './pg-offline-queue';
import type { GameFormInput } from './games-logic';

const SAMPLE_INPUT: GameFormInput = {
  title: 'Hollow Knight',
  developer: 'Team Cherry',
  platform: 'PC',
  genre: 'Metroidvania',
  releaseYear: 2017,
  status: 'playing',
  rating: 5,
  hoursPlayed: 24,
  isFavorite: false,
  coverUrl: null,
  accentTone: 'slate',
  summary: 'Explore Hallownest.',
  notes: '',
  mediaType: 'game',
};

test('enqueuePgMutation coalesces consecutive PATCH updates for the same gameId', () => {
  const q1 = enqueuePgMutation([], {
    id: 'm1',
    kind: 'update',
    gameId: 42,
    updatePatch: { isFavorite: true },
    queuedAt: '2026-12-11T10:00:00.000Z',
    retries: 0,
  });

  const q2 = enqueuePgMutation(q1, {
    id: 'm2',
    kind: 'update',
    gameId: 42,
    updatePatch: { hoursPlayed: 30 },
    queuedAt: '2026-12-11T10:01:00.000Z',
    retries: 0,
  });

  assert.equal(q2.length, 1);
  assert.equal(q2[0].id, 'm1');
  assert.deepEqual(q2[0].updatePatch, { isFavorite: true, hoursPlayed: 30 });
  assert.equal(q2[0].queuedAt, '2026-12-11T10:01:00.000Z');
});

test('enqueuePgMutation folds updates into a pending offline create and cancels on delete', () => {
  const q1 = enqueuePgMutation([], {
    id: 'c1',
    kind: 'create',
    tempId: -101,
    createInput: SAMPLE_INPUT,
    queuedAt: '2026-12-11T10:00:00.000Z',
    retries: 0,
  });

  const q2 = enqueuePgMutation(q1, {
    id: 'u1',
    kind: 'update',
    gameId: -101,
    updatePatch: { isFavorite: true, hoursPlayed: 40 },
    queuedAt: '2026-12-11T10:02:00.000Z',
    retries: 0,
  });

  assert.equal(q2.length, 1);
  assert.equal(q2[0].kind, 'create');
  assert.equal(q2[0].createInput?.isFavorite, true);
  assert.equal(q2[0].createInput?.hoursPlayed, 40);

  const q3 = enqueuePgMutation(q2, {
    id: 'd1',
    kind: 'delete',
    gameId: -101,
    queuedAt: '2026-12-11T10:03:00.000Z',
    retries: 0,
  });

  assert.equal(q3.length, 0);
});

test('enqueuePgMutation drops obsolete updates when deleting an existing PostgreSQL item', () => {
  const q1: PgQueuedMutation[] = [
    {
      id: 'u1',
      kind: 'update',
      gameId: 77,
      updatePatch: { isFavorite: true },
      queuedAt: '2026-12-11T10:00:00.000Z',
      retries: 0,
    },
    {
      id: 'u2',
      kind: 'update',
      gameId: 88,
      updatePatch: { hoursPlayed: 12 },
      queuedAt: '2026-12-11T10:00:30.000Z',
      retries: 0,
    },
  ];

  const q2 = enqueuePgMutation(q1, {
    id: 'd1',
    kind: 'delete',
    gameId: 77,
    queuedAt: '2026-12-11T10:01:00.000Z',
    retries: 0,
  });

  assert.equal(q2.length, 2);
  assert.equal(q2[0].gameId, 88);
  assert.equal(q2[1].kind, 'delete');
  assert.equal(q2[1].gameId, 77);
});

test('enqueuePgMutation merges consecutive favorites-sync batches with last-write-wins', () => {
  const q1 = enqueuePgMutation([], {
    id: 'f1',
    kind: 'favorites-sync',
    favoritePatches: [
      { id: 1, isFavorite: true },
      { id: 2, isFavorite: false },
    ],
    queuedAt: '2026-12-11T10:00:00.000Z',
    retries: 0,
  });

  const q2 = enqueuePgMutation(q1, {
    id: 'f2',
    kind: 'favorites-sync',
    favoritePatches: [
      { id: 1, isFavorite: false },
      { id: 3, isFavorite: true },
    ],
    queuedAt: '2026-12-11T10:01:00.000Z',
    retries: 0,
  });

  assert.equal(q2.length, 1);
  assert.deepEqual(q2[0].favoritePatches, [
    { id: 1, isFavorite: false },
    { id: 2, isFavorite: false },
    { id: 3, isFavorite: true },
  ]);
});

test('isNetworkOrOfflineError distinguishes network/503 failures from 4xx client errors', () => {
  assert.equal(isNetworkOrOfflineError(new TypeError('Failed to fetch')), true);
  assert.equal(isNetworkOrOfflineError(new Error('anything'), undefined, false), true);
  assert.equal(isNetworkOrOfflineError(null, 503, true), true);
  assert.equal(isNetworkOrOfflineError(null, 502, true), true);
  assert.equal(isNetworkOrOfflineError(null, 400, true), false);
  assert.equal(isNetworkOrOfflineError(null, 401, true), false);
  assert.equal(isNetworkOrOfflineError(null, 404, true), false);
});

test('derivePgSyncSnapshot resolves priority across syncing, offline, error, queued, local, and synced', () => {
  assert.equal(
    derivePgSyncSnapshot({
      isOnline: true,
      isAuthenticated: true,
      pendingCount: 2,
      isSyncing: true,
      lastSyncedAt: null,
      lastError: null,
    }).phase,
    'syncing'
  );

  assert.equal(
    derivePgSyncSnapshot({
      isOnline: false,
      isAuthenticated: true,
      pendingCount: 3,
      isSyncing: false,
      lastSyncedAt: null,
      lastError: null,
    }).phase,
    'offline'
  );

  assert.equal(
    derivePgSyncSnapshot({
      isOnline: true,
      isAuthenticated: true,
      pendingCount: 1,
      isSyncing: false,
      lastSyncedAt: null,
      lastError: 'PostgreSQL temporarily unavailable',
    }).phase,
    'error'
  );

  assert.equal(
    derivePgSyncSnapshot({
      isOnline: true,
      isAuthenticated: true,
      pendingCount: 2,
      isSyncing: false,
      lastSyncedAt: null,
      lastError: null,
    }).phase,
    'queued'
  );

  assert.equal(
    derivePgSyncSnapshot({
      isOnline: true,
      isAuthenticated: false,
      pendingCount: 0,
      isSyncing: false,
      lastSyncedAt: null,
      lastError: null,
    }).phase,
    'local'
  );

  assert.equal(
    derivePgSyncSnapshot({
      isOnline: true,
      isAuthenticated: true,
      pendingCount: 0,
      isSyncing: false,
      lastSyncedAt: '2026-12-11T10:00:00.000Z',
      lastError: null,
    }).phase,
    'synced'
  );
});

test('removePgMutation, markPgMutationRetry, sanitizePgQueuePayload, and storage key helpers work cleanly', () => {
  const sanitized = sanitizePgQueuePayload([
    { id: 'ok', kind: 'delete', gameId: 9, queuedAt: '2026-12-11T00:00:00.000Z', retries: 0 },
    { id: '', kind: 'delete' },
    { id: 'bad-kind', kind: 'unknown' },
  ]);
  assert.equal(sanitized.length, 1);

  const retried = markPgMutationRetry(sanitized, 'ok', 'timeout');
  assert.equal(retried[0].retries, 1);
  assert.equal(retried[0].lastError, 'timeout');

  const emptied = removePgMutation(retried, 'ok');
  assert.equal(emptied.length, 0);

  assert.equal(
    buildPgQueueStorageKey('uid-123'),
    'replay:pg-offline-queue:v1:uid-123'
  );
  assert.equal(buildPgQueueStorageKey(null), 'replay:pg-offline-queue:v1');
});

test('allocateOfflineTempId avoids same-millisecond collisions across rapid offline creates', () => {
  const fixedNow = 1_750_000_000_000;
  const first = allocateOfflineTempId([], fixedNow);
  const second = allocateOfflineTempId([first], fixedNow);
  const third = allocateOfflineTempId([first, second, 12, 42], fixedNow);

  assert.equal(first, -fixedNow);
  assert.equal(second, -fixedNow - 1);
  assert.equal(third, -fixedNow - 2);
  assert.equal(new Set([first, second, third]).size, 3);
});

test('isLibraryScopeCurrent rejects stale async commits after profile or user switch', () => {
  assert.equal(
    isLibraryScopeCurrent(
      { userId: 'u1', profileId: 'default' },
      { userId: 'u1', profileId: 'default' }
    ),
    true
  );
  assert.equal(
    isLibraryScopeCurrent(
      { userId: 'u1', profileId: 'default' },
      { userId: 'u1', profileId: 'alt-profile' }
    ),
    false
  );
  assert.equal(
    isLibraryScopeCurrent(
      { userId: 'u1', profileId: 'default' },
      { userId: null, profileId: 'default' }
    ),
    false
  );
});

test('enqueuePgMutation folds favorites-sync patches targeting unsynced tempIds into pending creates', () => {
  const q1 = enqueuePgMutation([], {
    id: 'c1',
    kind: 'create',
    tempId: -500,
    createInput: { ...SAMPLE_INPUT, isFavorite: false },
    queuedAt: '2026-12-22T10:00:00.000Z',
    retries: 0,
  });

  const q2 = enqueuePgMutation(q1, {
    id: 'f1',
    kind: 'favorites-sync',
    favoritePatches: [
      { id: -500, isFavorite: true },
      { id: 42, isFavorite: true },
    ],
    queuedAt: '2026-12-22T10:01:00.000Z',
    retries: 0,
  });

  assert.equal(q2.length, 2);
  assert.equal(q2[0].createInput?.isFavorite, true);
  assert.deepEqual(q2[1].favoritePatches, [{ id: 42, isFavorite: true }]);

  // When every patch targets an unsynced create, no orphan favorites-sync entry is queued
  const q3 = enqueuePgMutation(q1, {
    id: 'f2',
    kind: 'favorites-sync',
    favoritePatches: [{ id: -500, isFavorite: true }],
    queuedAt: '2026-12-22T10:02:00.000Z',
    retries: 0,
  });
  assert.equal(q3.length, 1);
  assert.equal(q3[0].kind, 'create');
  assert.equal(q3[0].createInput?.isFavorite, true);
});

test('remapPgTempIdInQueue rewrites queued update, delete, and favorites-sync entries to server ID', () => {
  const queue: PgQueuedMutation[] = [
    {
      id: 'u1',
      kind: 'update',
      gameId: -700,
      updatePatch: { hoursPlayed: 15 },
      queuedAt: '2026-12-22T10:00:00.000Z',
      retries: 0,
    },
    {
      id: 'f1',
      kind: 'favorites-sync',
      favoritePatches: [
        { id: -700, isFavorite: true },
        { id: 9, isFavorite: false },
      ],
      queuedAt: '2026-12-22T10:01:00.000Z',
      retries: 0,
    },
    {
      id: 'd1',
      kind: 'delete',
      gameId: -700,
      queuedAt: '2026-12-22T10:02:00.000Z',
      retries: 0,
    },
  ];

  const remapped = remapPgTempIdInQueue(queue, -700, 901);
  assert.equal(remapped[0].gameId, 901);
  assert.deepEqual(remapped[1].favoritePatches, [
    { id: 901, isFavorite: true },
    { id: 9, isFavorite: false },
  ]);
  assert.equal(remapped[2].gameId, 901);
});

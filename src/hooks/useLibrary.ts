import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  isSafeCoverUrl,
  migrateLegacyGameCovers,
  normalizeText,
  type GameFormInput,
  type GameItem,
} from '@/src/lib/games-logic';
import { useI18n } from '@/src/hooks/useI18n';
import { libraryServiceError, readLibraryResponse } from '@/src/lib/library-response';
import { useAuth } from '@/src/hooks/useAuth';
import { useOnlineStatus } from '@/src/hooks/useOnlineStatus';
import { buildApiUrl } from '@/src/lib/api';
import {
  deleteCachedCloudLibrary,
  getLastAuthenticatedUid,
  isCloudLibraryCacheFresh,
  loadCachedCloudLibrary,
  saveCachedCloudLibrary,
  setLastAuthenticatedUid,
} from '@/src/lib/persistent-cache';
import {
  allocateOfflineTempId,
  createMutationId,
  derivePgSyncSnapshot,
  enqueuePgMutation,
  isLibraryScopeCurrent,
  isNetworkOrOfflineError,
  loadPgLastSyncedAt,
  loadPgOfflineQueue,
  markPgMutationRetry,
  remapPgTempIdInQueue,
  removePgMutation,
  savePgLastSyncedAt,
  savePgOfflineQueue,
  type PgQueuedMutation,
  type PgSyncSnapshot,
} from '@/src/lib/pg-offline-queue';
import {
  DEFAULT_LIBRARY_PROFILE_ID,
  buildCloudLibraryScopeKey,
  deleteLocalLibraryForProfile,
  loadLocalLibraryForProfile,
  sanitizeProfileId,
  saveLocalLibraryForProfile,
} from '@/src/lib/profile-library';

function loadInitialLibrary(profileId: string): GameItem[] {
  const safeProfileId = sanitizeProfileId(profileId);
  try {
    const lastUid = getLastAuthenticatedUid();
    const scopeKey = buildCloudLibraryScopeKey(lastUid, safeProfileId);
    if (scopeKey) {
      const cachedCloud = loadCachedCloudLibrary(scopeKey);
      if (cachedCloud) {
        return migrateLegacyGameCovers(cachedCloud.games);
      }
    }
  } catch {
    // Fall back to local library if cached cloud data is corrupted
  }
  return loadLocalLibraryForProfile(safeProfileId);
}

function triggerFileDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Match partitionImportCandidates by media and title. Keep the first row's
// metadata, but don't let its older progress hide later rows in the same batch.
function collectImportProgress(candidates: GameFormInput[]): GameFormInput[] {
  const byTitle = new Map<string, GameFormInput>();
  for (const candidate of candidates) {
    const key = `${candidate.mediaType ?? 'game'}:${normalizeText(candidate.title)}`;
    const first = byTitle.get(key);
    if (!first) {
      byTitle.set(key, { ...candidate });
      continue;
    }
    first.hoursPlayed = Math.max(first.hoursPlayed, candidate.hoursPlayed);
    if (first.mediaType === 'anime') {
      first.episodesWatched = Math.max(first.episodesWatched ?? 0, candidate.episodesWatched ?? 0);
      first.totalEpisodes ??= candidate.totalEpisodes;
    }
  }
  return Array.from(byTitle.values());
}

function buildOptimisticGameItem(
  id: number,
  input: GameFormInput,
  now: string
): GameItem {
  return {
    id,
    title: input.title.trim(),
    developer: input.developer.trim(),
    platform: input.platform.trim(),
    genre: input.genre.trim(),
    releaseYear: input.releaseYear,
    status: input.status,
    rating: input.rating,
    hoursPlayed: Math.max(0, Math.round(input.hoursPlayed)),
    isFavorite: Boolean(input.isFavorite),
    coverUrl: input.coverUrl ? input.coverUrl.trim() : null,
    accentTone: input.accentTone ?? 'slate',
    summary: input.summary.trim(),
    notes: input.notes.trim(),
    sessions: input.sessions ?? [],
    goals: input.goals ?? [],
    achievements: input.achievements ?? [],
    mediaType: input.mediaType === 'anime' ? 'anime' : 'game',
    episodesWatched: Math.max(0, Math.round(input.episodesWatched ?? 0)),
    totalEpisodes:
      typeof input.totalEpisodes === 'number' && input.totalEpisodes > 0
        ? Math.round(input.totalEpisodes)
        : null,
    externalId: input.externalId ?? null,
    createdAt: now,
    updatedAt: now,
  };
}

export function useLibrary(profileId: string = DEFAULT_LIBRARY_PROFILE_ID) {
  const safeProfileId = sanitizeProfileId(profileId);
  const { user, authLoading, getIdToken } = useAuth();
  const { locale } = useI18n();
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const isOnline = useOnlineStatus();
  const [games, setGames] = useState<GameItem[]>(() =>
    loadInitialLibrary(safeProfileId)
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cloudScopeKey = useMemo(
    () => buildCloudLibraryScopeKey(user?.uid ?? null, safeProfileId),
    [user?.uid, safeProfileId]
  );

  const initialScopeKey = useMemo(
    () =>
      buildCloudLibraryScopeKey(
        user?.uid ?? getLastAuthenticatedUid(),
        safeProfileId
      ),
    // Only used for initial state hydration
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const [offlineQueue, setOfflineQueue] = useState<PgQueuedMutation[]>(() =>
    loadPgOfflineQueue(initialScopeKey)
  );
  const [isSyncingQueue, setIsSyncingQueue] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(() =>
    loadPgLastSyncedAt(initialScopeKey)
  );
  const [queueError, setQueueError] = useState<string | null>(null);
  const [queueFlushTick, setQueueFlushTick] = useState(0);
  const queueRef = useRef<PgQueuedMutation[]>(offlineQueue);
  const flushingRef = useRef(false);
  const activeProfileRef = useRef<string>(safeProfileId);
  const activeUserUidRef = useRef<string | null>(user?.uid ?? null);
  const gamesRef = useRef<GameItem[]>(games);

  activeProfileRef.current = safeProfileId;
  activeUserUidRef.current = user?.uid ?? null;
  gamesRef.current = games;

  useEffect(() => {
    queueRef.current = offlineQueue;
  }, [offlineQueue]);

  // Reload per-user / per-profile offline queue when auth identity or profile changes
  useEffect(() => {
    const loaded = loadPgOfflineQueue(cloudScopeKey);
    queueRef.current = loaded;
    setOfflineQueue(loaded);
    setLastSyncedAt(loadPgLastSyncedAt(cloudScopeKey));
    setQueueError(null);
  }, [cloudScopeKey]);

  const isScopeCurrent = useCallback(
    (requestUid: string | null, requestProfileId: string): boolean =>
      isLibraryScopeCurrent(
        { userId: requestUid, profileId: requestProfileId },
        {
          userId: activeUserUidRef.current,
          profileId: activeProfileRef.current,
        }
      ),
    []
  );

  const commitQueue = useCallback(
    (updater: (prev: PgQueuedMutation[]) => PgQueuedMutation[]) => {
      const next = updater(queueRef.current);
      queueRef.current = next;
      setOfflineQueue(next);
      savePgOfflineQueue(next, cloudScopeKey);
      return next;
    },
    [cloudScopeKey]
  );

  const commitCloudLibraryMutation = useCallback(
    (
      requestUid: string,
      requestProfileId: string,
      requestScopeKey: string,
      updater: (prev: GameItem[]) => GameItem[]
    ) => {
      if (isScopeCurrent(requestUid, requestProfileId)) {
        setGames((prev) => {
          const next = updater(prev);
          saveCachedCloudLibrary(
            requestScopeKey,
            next,
            undefined,
            Date.now(),
            requestUid
          );
          return next;
        });
        return;
      }
      // Profile or user changed while the request was in flight: update ONLY
      // the originating scope's cache and never contaminate the active state.
      const cached = loadCachedCloudLibrary(requestScopeKey);
      if (cached) {
        const next = updater(migrateLegacyGameCovers(cached.games));
        saveCachedCloudLibrary(
          requestScopeKey,
          next,
          undefined,
          Date.now(),
          requestUid
        );
      }
    },
    [isScopeCurrent]
  );

  const mutateScopedQueue = useCallback(
    (
      requestUid: string,
      requestProfileId: string,
      requestScopeKey: string,
      updater: (prev: PgQueuedMutation[]) => PgQueuedMutation[]
    ): PgQueuedMutation[] => {
      if (isScopeCurrent(requestUid, requestProfileId)) {
        return commitQueue(updater);
      }
      const existing = loadPgOfflineQueue(requestScopeKey);
      const next = updater(existing);
      savePgOfflineQueue(next, requestScopeKey);
      return next;
    },
    [commitQueue, isScopeCurrent]
  );

  const enqueueScopedMutation = useCallback(
    (
      requestUid: string,
      requestProfileId: string,
      requestScopeKey: string,
      mutation: PgQueuedMutation
    ) => {
      mutateScopedQueue(requestUid, requestProfileId, requestScopeKey, (prev) =>
        enqueuePgMutation(prev, mutation)
      );
    },
    [mutateScopedQueue]
  );

  const recordSyncedNow = useCallback(() => {
    const iso = new Date().toISOString();
    setLastSyncedAt(iso);
    setQueueError(null);
    savePgLastSyncedAt(iso, cloudScopeKey);
  }, [cloudScopeKey]);

  const buildProfileHeaders = useCallback(
    (token: string, includeJson = false): Record<string, string> => ({
      ...(includeJson ? { 'Content-Type': 'application/json' } : {}),
      Authorization: `Bearer ${token}`,
      'X-Replay-Profile-Id': safeProfileId,
    }),
    [safeProfileId]
  );

  const fetchAuthenticatedGames = useCallback(
    async (options?: { silent?: boolean }) => {
      const requestProfileId = safeProfileId;
      const requestUid = user?.uid ?? null;
      const requestScopeKey = buildCloudLibraryScopeKey(
        requestUid,
        requestProfileId
      );
      const token = await getIdToken();
      if (!token) return;
      const silent = Boolean(options?.silent);
      if (!silent) {
        setLoading(true);
      }
      setError(null);
      try {
        const response = await fetch(buildApiUrl('/api/games'), {
          headers: buildProfileHeaders(token),
        });
        const data = await readLibraryResponse(response, 'games', localeRef.current);
        if (!response.ok) throw new Error(libraryServiceError(localeRef.current));
        const loaded = migrateLegacyGameCovers(data.games as GameItem[]);
        // Guard against stale async completion after switching profile or user
        if (
          activeProfileRef.current !== requestProfileId ||
          activeUserUidRef.current !== requestUid
        ) {
          if (requestScopeKey && requestUid) {
            saveCachedCloudLibrary(
              requestScopeKey,
              loaded,
              undefined,
              Date.now(),
              requestUid
            );
          }
          return;
        }
        setGames(loaded);
        if (requestScopeKey && requestUid) {
          saveCachedCloudLibrary(
            requestScopeKey,
            loaded,
            undefined,
            Date.now(),
            requestUid
          );
        }
        recordSyncedNow();
      } catch (err: unknown) {
        if (
          !silent &&
          activeProfileRef.current === requestProfileId &&
          activeUserUidRef.current === requestUid
        ) {
          setError(libraryServiceError(localeRef.current));
        }
      } finally {
        if (
          !silent &&
          activeProfileRef.current === requestProfileId &&
          activeUserUidRef.current === requestUid
        ) {
          setLoading(false);
        }
      }
    },
    [getIdToken, user?.uid, safeProfileId, buildProfileHeaders, recordSyncedNow]
  );

  const flushPgQueue = useCallback(async () => {
    if (flushingRef.current) return;
    if (!user || !isOnline || !cloudScopeKey) return;
    const requestUid = user.uid;
    const requestProfileId = safeProfileId;
    const requestScopeKey = cloudScopeKey;
    const snapshot = [...queueRef.current];
    if (snapshot.length === 0) {
      await fetchAuthenticatedGames({ silent: true });
      return;
    }

    const token = await getIdToken();
    if (!token) return;
    if (!isScopeCurrent(requestUid, requestProfileId)) return;

    const jsonHeaders = buildProfileHeaders(token, true);
    const authHeaders = buildProfileHeaders(token);

    flushingRef.current = true;
    setIsSyncingQueue(true);
    setQueueError(null);

    try {
      let hadError = false;
      let pendingSnapshot: PgQueuedMutation[] = [...snapshot];
      let remainingScopedQueue: PgQueuedMutation[] = [...snapshot];

      for (let idx = 0; idx < pendingSnapshot.length; idx += 1) {
        if (!isScopeCurrent(requestUid, requestProfileId)) break;
        const item = pendingSnapshot[idx];
        try {
          if (item.kind === 'create' && item.createInput) {
            const response = await fetch(buildApiUrl('/api/games'), {
              method: 'POST',
              headers: jsonHeaders,
              body: JSON.stringify(item.createInput),
            });
            const data = await readLibraryResponse(response, 'game', localeRef.current);
            if (!response.ok) {
              const msg = data.error || `HTTP ${response.status}`;
              if (isNetworkOrOfflineError(null, response.status, true)) {
                remainingScopedQueue = mutateScopedQueue(
                  requestUid,
                  requestProfileId,
                  requestScopeKey,
                  (prev) => markPgMutationRetry(prev, item.id, msg)
                );
                if (isScopeCurrent(requestUid, requestProfileId)) {
                  setQueueError(msg);
                }
                hadError = true;
                break;
              }
              remainingScopedQueue = mutateScopedQueue(
                requestUid,
                requestProfileId,
                requestScopeKey,
                (prev) => removePgMutation(prev, item.id)
              );
              continue;
            }
            const created = data.game as GameItem | undefined;
            if (created && typeof item.tempId === 'number') {
              commitCloudLibraryMutation(
                requestUid,
                requestProfileId,
                requestScopeKey,
                (prev) => prev.map((g) => (g.id === item.tempId ? created : g))
              );
              pendingSnapshot = remapPgTempIdInQueue(
                pendingSnapshot,
                item.tempId,
                created.id
              );
              remainingScopedQueue = mutateScopedQueue(
                requestUid,
                requestProfileId,
                requestScopeKey,
                (prev) =>
                  remapPgTempIdInQueue(
                    removePgMutation(prev, item.id),
                    item.tempId!,
                    created.id
                  )
              );
            } else {
              remainingScopedQueue = mutateScopedQueue(
                requestUid,
                requestProfileId,
                requestScopeKey,
                (prev) => removePgMutation(prev, item.id)
              );
            }
          } else if (
            item.kind === 'update' &&
            typeof item.gameId === 'number' &&
            item.updatePatch
          ) {
            const response = await fetch(
              buildApiUrl(`/api/games/${item.gameId}`),
              {
                method: 'PATCH',
                headers: jsonHeaders,
                body: JSON.stringify(item.updatePatch),
              }
            );
            const data = await readLibraryResponse(response, 'game', localeRef.current);
            if (!response.ok) {
              const msg = data.error || `HTTP ${response.status}`;
              if (isNetworkOrOfflineError(null, response.status, true)) {
                remainingScopedQueue = mutateScopedQueue(
                  requestUid,
                  requestProfileId,
                  requestScopeKey,
                  (prev) => markPgMutationRetry(prev, item.id, msg)
                );
                if (isScopeCurrent(requestUid, requestProfileId)) {
                  setQueueError(msg);
                }
                hadError = true;
                break;
              }
              remainingScopedQueue = mutateScopedQueue(
                requestUid,
                requestProfileId,
                requestScopeKey,
                (prev) => removePgMutation(prev, item.id)
              );
              continue;
            }
            const updated = data.game as GameItem | undefined;
            if (updated) {
              commitCloudLibraryMutation(
                requestUid,
                requestProfileId,
                requestScopeKey,
                (prev) => prev.map((g) => (g.id === item.gameId ? updated : g))
              );
            }
            remainingScopedQueue = mutateScopedQueue(
              requestUid,
              requestProfileId,
              requestScopeKey,
              (prev) => removePgMutation(prev, item.id)
            );
          } else if (item.kind === 'delete' && typeof item.gameId === 'number') {
            const response = await fetch(
              buildApiUrl(`/api/games/${item.gameId}`),
              {
                method: 'DELETE',
                headers: authHeaders,
              }
            );
            const data = await readLibraryResponse(response, 'deleted', localeRef.current);
            if (!response.ok && response.status !== 404) {
              const msg = data.error || `HTTP ${response.status}`;
              if (isNetworkOrOfflineError(null, response.status, true)) {
                remainingScopedQueue = mutateScopedQueue(
                  requestUid,
                  requestProfileId,
                  requestScopeKey,
                  (prev) => markPgMutationRetry(prev, item.id, msg)
                );
                if (isScopeCurrent(requestUid, requestProfileId)) {
                  setQueueError(msg);
                }
                hadError = true;
                break;
              }
            }
            remainingScopedQueue = mutateScopedQueue(
              requestUid,
              requestProfileId,
              requestScopeKey,
              (prev) => removePgMutation(prev, item.id)
            );
          } else if (
            item.kind === 'favorites-sync' &&
            item.favoritePatches &&
            item.favoritePatches.length > 0
          ) {
            const response = await fetch(
              buildApiUrl('/api/games/favorites-sync'),
              {
                method: 'POST',
                headers: jsonHeaders,
                body: JSON.stringify({ patches: item.favoritePatches }),
              }
            );
            const data = await readLibraryResponse(response, 'updatedCount', localeRef.current);
            if (!response.ok) {
              const msg = data.error || `HTTP ${response.status}`;
              if (isNetworkOrOfflineError(null, response.status, true)) {
                remainingScopedQueue = mutateScopedQueue(
                  requestUid,
                  requestProfileId,
                  requestScopeKey,
                  (prev) => markPgMutationRetry(prev, item.id, msg)
                );
                if (isScopeCurrent(requestUid, requestProfileId)) {
                  setQueueError(msg);
                }
                hadError = true;
                break;
              }
            }
            remainingScopedQueue = mutateScopedQueue(
              requestUid,
              requestProfileId,
              requestScopeKey,
              (prev) => removePgMutation(prev, item.id)
            );
          } else {
            remainingScopedQueue = mutateScopedQueue(
              requestUid,
              requestProfileId,
              requestScopeKey,
              (prev) => removePgMutation(prev, item.id)
            );
          }
        } catch (err: unknown) {
          const msg =
            err instanceof Error ? err.message : 'PostgreSQL connection error';
          remainingScopedQueue = mutateScopedQueue(
            requestUid,
            requestProfileId,
            requestScopeKey,
            (prev) => markPgMutationRetry(prev, item.id, msg)
          );
          if (isScopeCurrent(requestUid, requestProfileId)) {
            setQueueError(msg);
          }
          hadError = true;
          break;
        }
      }

      if (!hadError && remainingScopedQueue.length === 0) {
        if (isScopeCurrent(requestUid, requestProfileId)) {
          recordSyncedNow();
        } else {
          savePgLastSyncedAt(new Date().toISOString(), requestScopeKey);
        }
      }
    } finally {
      flushingRef.current = false;
      setIsSyncingQueue(false);
      // If the user switched to another profile that also has pending mutations
      // while this flush was finishing, trigger an immediate flush for the active scope.
      if (
        !isScopeCurrent(requestUid, requestProfileId) &&
        queueRef.current.length > 0
      ) {
        setQueueFlushTick((tick) => tick + 1);
      }
    }
  }, [
    user,
    isOnline,
    cloudScopeKey,
    safeProfileId,
    getIdToken,
    buildProfileHeaders,
    isScopeCurrent,
    commitCloudLibraryMutation,
    mutateScopedQueue,
    fetchAuthenticatedGames,
    recordSyncedNow,
  ]);

  const clearPgQueue = useCallback(() => {
    commitQueue(() => []);
    setQueueError(null);
  }, [commitQueue]);

  // Automatically flush queued PostgreSQL mutations when coming back online
  useEffect(() => {
    if (!authLoading && user && isOnline && offlineQueue.length > 0) {
      void flushPgQueue();
    }
  }, [authLoading, user, isOnline, offlineQueue.length, queueFlushTick, flushPgQueue]);

  // Sync queue changes from other tabs or storage edits
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleStorage = () => {
      const latest = loadPgOfflineQueue(cloudScopeKey);
      queueRef.current = latest;
      setOfflineQueue(latest);
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [cloudScopeKey]);

  // Reload library whenever auth state OR active profile changes
  useEffect(() => {
    if (authLoading) return;
    if (user && cloudScopeKey) {
      setLastAuthenticatedUid(user.uid);
      const cached = loadCachedCloudLibrary(cloudScopeKey);
      if (cached) {
        const migrated = migrateLegacyGameCovers(cached.games);
        setGames(migrated);
        setError(null);
        if (!isCloudLibraryCacheFresh(cached) && isOnline) {
          void fetchAuthenticatedGames({ silent: true });
        }
      } else {
        // Clear previous profile's items immediately so they never flash while loading
        setGames([]);
        setError(null);
        if (isOnline) {
          void fetchAuthenticatedGames({ silent: false });
        }
      }
    } else {
      setLastAuthenticatedUid(null);
      setGames(loadLocalLibraryForProfile(safeProfileId));
      setError(null);
    }
  }, [user, cloudScopeKey, safeProfileId, authLoading, isOnline, fetchAuthenticatedGames]);

  const addGame = useCallback(
    async (input: GameFormInput): Promise<GameItem> => {
      setError(null);
      const now = new Date().toISOString();

      if (user && cloudScopeKey) {
        const requestUid = user.uid;
        const requestProfileId = safeProfileId;
        const requestScopeKey = cloudScopeKey;

        const enqueueOfflineCreate = (): GameItem => {
          const sameScope = isScopeCurrent(requestUid, requestProfileId);
          const sourceGames = sameScope
            ? gamesRef.current
            : (loadCachedCloudLibrary(requestScopeKey)?.games ?? []);
          const sourceQueue = sameScope
            ? queueRef.current
            : loadPgOfflineQueue(requestScopeKey);
          const tempId = allocateOfflineTempId([
            ...sourceGames.map((item) => item.id),
            ...sourceQueue
              .map((item) => item.tempId)
              .filter((id): id is number => typeof id === 'number'),
          ]);
          const optimistic = buildOptimisticGameItem(tempId, input, now);
          commitCloudLibraryMutation(
            requestUid,
            requestProfileId,
            requestScopeKey,
            (prev) => [optimistic, ...prev]
          );
          enqueueScopedMutation(requestUid, requestProfileId, requestScopeKey, {
            id: createMutationId(),
            kind: 'create',
            tempId,
            createInput: input,
            queuedAt: now,
            retries: 0,
          });
          return optimistic;
        };

        if (!isOnline) {
          return enqueueOfflineCreate();
        }

        const token = await getIdToken();
        if (!token) throw new Error('Sessão expirada.');

        try {
          const response = await fetch(buildApiUrl('/api/games'), {
            method: 'POST',
            headers: buildProfileHeaders(token, true),
            body: JSON.stringify(input),
          });
          const data = await readLibraryResponse(response, 'game', localeRef.current);
          if (!response.ok) {
            if (isNetworkOrOfflineError(null, response.status, isOnline)) {
              if (isScopeCurrent(requestUid, requestProfileId)) {
                setQueueError(data.error || `HTTP ${response.status}`);
              }
              return enqueueOfflineCreate();
            }
            throw new Error(data.error || 'Não foi possível adicionar o jogo.');
          }
          const created = data.game as GameItem;
          commitCloudLibraryMutation(
            requestUid,
            requestProfileId,
            requestScopeKey,
            (prev) => [created, ...prev]
          );
          if (isScopeCurrent(requestUid, requestProfileId)) {
            recordSyncedNow();
          }
          return created;
        } catch (err: unknown) {
          if (isNetworkOrOfflineError(err, undefined, isOnline)) {
            if (isScopeCurrent(requestUid, requestProfileId)) {
              setQueueError(err instanceof Error ? err.message : null);
            }
            return enqueueOfflineCreate();
          }
          throw err;
        }
      }

      let createdItem!: GameItem;
      setGames((prev) => {
        const nextId =
          prev.reduce((max, item) => Math.max(max, item.id), 0) + 1;
        createdItem = buildOptimisticGameItem(nextId, input, now);
        const next = [createdItem, ...prev];
        saveLocalLibraryForProfile(next, safeProfileId);
        return next;
      });
      return createdItem;
    },
    [
      user,
      cloudScopeKey,
      safeProfileId,
      isOnline,
      getIdToken,
      buildProfileHeaders,
      isScopeCurrent,
      commitCloudLibraryMutation,
      enqueueScopedMutation,
      recordSyncedNow,
    ]
  );

  const updateGame = useCallback(
    async (
      gameId: number,
      patch: Partial<GameFormInput>
    ): Promise<GameItem | null> => {
      setError(null);
      const now = new Date().toISOString();

      if (user && cloudScopeKey) {
        const requestUid = user.uid;
        const requestProfileId = safeProfileId;
        const requestScopeKey = cloudScopeKey;

        const enqueueOfflineUpdate = (): GameItem | null => {
          let optimistic: GameItem | null = null;
          commitCloudLibraryMutation(
            requestUid,
            requestProfileId,
            requestScopeKey,
            (prev) =>
              prev.map((item) => {
                if (item.id !== gameId) return item;
                optimistic = { ...item, ...patch, updatedAt: now };
                return optimistic;
              })
          );
          enqueueScopedMutation(requestUid, requestProfileId, requestScopeKey, {
            id: createMutationId(),
            kind: 'update',
            gameId,
            updatePatch: patch,
            queuedAt: now,
            retries: 0,
          });
          return optimistic;
        };

        if (!isOnline || gameId < 0) {
          return enqueueOfflineUpdate();
        }

        const token = await getIdToken();
        if (!token) throw new Error('Sessão expirada.');

        try {
          const response = await fetch(buildApiUrl(`/api/games/${gameId}`), {
            method: 'PATCH',
            headers: buildProfileHeaders(token, true),
            body: JSON.stringify(patch),
          });
          const data = await readLibraryResponse(response, 'game', localeRef.current);
          if (!response.ok) {
            if (isNetworkOrOfflineError(null, response.status, isOnline)) {
              if (isScopeCurrent(requestUid, requestProfileId)) {
                setQueueError(data.error || `HTTP ${response.status}`);
              }
              return enqueueOfflineUpdate();
            }
            throw new Error(data.error || 'Não foi possível atualizar o jogo.');
          }
          const updated = data.game as GameItem;
          commitCloudLibraryMutation(
            requestUid,
            requestProfileId,
            requestScopeKey,
            (prev) => prev.map((item) => (item.id === gameId ? updated : item))
          );
          if (isScopeCurrent(requestUid, requestProfileId)) {
            recordSyncedNow();
          }
          return updated;
        } catch (err: unknown) {
          if (isNetworkOrOfflineError(err, undefined, isOnline)) {
            if (isScopeCurrent(requestUid, requestProfileId)) {
              setQueueError(err instanceof Error ? err.message : null);
            }
            return enqueueOfflineUpdate();
          }
          throw err;
        }
      }

      let updatedItem: GameItem | null = null;
      setGames((prev) => {
        const next = prev.map((item) => {
          if (item.id !== gameId) return item;
          updatedItem = {
            ...item,
            ...patch,
            updatedAt: now,
          };
          return updatedItem;
        });
        saveLocalLibraryForProfile(next, safeProfileId);
        return next;
      });
      return updatedItem;
    },
    [
      user,
      cloudScopeKey,
      safeProfileId,
      isOnline,
      getIdToken,
      buildProfileHeaders,
      isScopeCurrent,
      commitCloudLibraryMutation,
      enqueueScopedMutation,
      recordSyncedNow,
    ]
  );

  const syncFavoriteStates = useCallback(
    async (patches: Array<{ id: number; isFavorite: boolean }>): Promise<void> => {
      if (patches.length === 0) return;
      setError(null);
      const patchMap = new Map(patches.map((p) => [p.id, p.isFavorite]));
      const now = new Date().toISOString();

      if (user && cloudScopeKey) {
        const requestUid = user.uid;
        const requestProfileId = safeProfileId;
        const requestScopeKey = cloudScopeKey;

        const applyFavoritePatches = (prev: GameItem[]) =>
          prev.map((item) => {
            const nextFav = patchMap.get(item.id);
            if (nextFav === undefined) return item;
            return { ...item, isFavorite: nextFav, updatedAt: now };
          });

        const enqueueOfflineFavorites = () => {
          commitCloudLibraryMutation(
            requestUid,
            requestProfileId,
            requestScopeKey,
            applyFavoritePatches
          );
          enqueueScopedMutation(requestUid, requestProfileId, requestScopeKey, {
            id: createMutationId(),
            kind: 'favorites-sync',
            favoritePatches: patches,
            queuedAt: now,
            retries: 0,
          });
        };

        if (!isOnline) {
          enqueueOfflineFavorites();
          return;
        }

        const token = await getIdToken();
        if (!token) throw new Error('Sessão expirada.');

        try {
          const response = await fetch(
            buildApiUrl('/api/games/favorites-sync'),
            {
              method: 'POST',
              headers: buildProfileHeaders(token, true),
              body: JSON.stringify({ patches }),
            }
          );
          const data = await readLibraryResponse(response, 'updatedCount', localeRef.current);
          if (!response.ok) {
            if (isNetworkOrOfflineError(null, response.status, isOnline)) {
              if (isScopeCurrent(requestUid, requestProfileId)) {
                setQueueError(data.error || `HTTP ${response.status}`);
              }
              enqueueOfflineFavorites();
              return;
            }
            throw new Error(
              data.error || 'Não foi possível sincronizar os favoritos.'
            );
          }
          commitCloudLibraryMutation(
            requestUid,
            requestProfileId,
            requestScopeKey,
            applyFavoritePatches
          );
          if (isScopeCurrent(requestUid, requestProfileId)) {
            recordSyncedNow();
          }
          return;
        } catch (err: unknown) {
          if (isNetworkOrOfflineError(err, undefined, isOnline)) {
            if (isScopeCurrent(requestUid, requestProfileId)) {
              setQueueError(err instanceof Error ? err.message : null);
            }
            enqueueOfflineFavorites();
            return;
          }
          throw err;
        }
      }

      setGames((prev) => {
        const next = prev.map((item) => {
          const nextFav = patchMap.get(item.id);
          if (nextFav === undefined) return item;
          return { ...item, isFavorite: nextFav, updatedAt: now };
        });
        saveLocalLibraryForProfile(next, safeProfileId);
        return next;
      });
    },
    [
      user,
      cloudScopeKey,
      safeProfileId,
      isOnline,
      getIdToken,
      buildProfileHeaders,
      isScopeCurrent,
      commitCloudLibraryMutation,
      enqueueScopedMutation,
      recordSyncedNow,
    ]
  );

  const deleteGame = useCallback(
    async (gameId: number): Promise<void> => {
      setError(null);
      const now = new Date().toISOString();

      if (user && cloudScopeKey) {
        const requestUid = user.uid;
        const requestProfileId = safeProfileId;
        const requestScopeKey = cloudScopeKey;

        const enqueueOfflineDelete = () => {
          commitCloudLibraryMutation(
            requestUid,
            requestProfileId,
            requestScopeKey,
            (prev) => prev.filter((item) => item.id !== gameId)
          );
          enqueueScopedMutation(requestUid, requestProfileId, requestScopeKey, {
            id: createMutationId(),
            kind: 'delete',
            gameId,
            queuedAt: now,
            retries: 0,
          });
        };

        if (!isOnline || gameId < 0) {
          enqueueOfflineDelete();
          return;
        }

        const token = await getIdToken();
        if (!token) throw new Error('Sessão expirada.');

        try {
          const response = await fetch(buildApiUrl(`/api/games/${gameId}`), {
            method: 'DELETE',
            headers: buildProfileHeaders(token),
          });
          const data = await readLibraryResponse(response, 'deleted', localeRef.current);
          if (!response.ok) {
            if (isNetworkOrOfflineError(null, response.status, isOnline)) {
              if (isScopeCurrent(requestUid, requestProfileId)) {
                setQueueError(data.error || `HTTP ${response.status}`);
              }
              enqueueOfflineDelete();
              return;
            }
            throw new Error(data.error || 'Não foi possível remover o jogo.');
          }
          commitCloudLibraryMutation(
            requestUid,
            requestProfileId,
            requestScopeKey,
            (prev) => prev.filter((item) => item.id !== gameId)
          );
          if (isScopeCurrent(requestUid, requestProfileId)) {
            recordSyncedNow();
          }
          return;
        } catch (err: unknown) {
          if (isNetworkOrOfflineError(err, undefined, isOnline)) {
            if (isScopeCurrent(requestUid, requestProfileId)) {
              setQueueError(err instanceof Error ? err.message : null);
            }
            enqueueOfflineDelete();
            return;
          }
          throw err;
        }
      }

      setGames((prev) => {
        const next = prev.filter((item) => item.id !== gameId);
        saveLocalLibraryForProfile(next, safeProfileId);
        return next;
      });
    },
    [
      user,
      cloudScopeKey,
      safeProfileId,
      isOnline,
      getIdToken,
      buildProfileHeaders,
      isScopeCurrent,
      commitCloudLibraryMutation,
      enqueueScopedMutation,
      recordSyncedNow,
    ]
  );

  const deleteProfileLibrary = useCallback(
    async (targetProfileId: string): Promise<void> => {
      const safeTarget = sanitizeProfileId(targetProfileId);
      if (safeTarget === DEFAULT_LIBRARY_PROFILE_ID) return;
      deleteLocalLibraryForProfile(safeTarget);
      if (user) {
        const targetScope = buildCloudLibraryScopeKey(user.uid, safeTarget);
        deleteCachedCloudLibrary(targetScope);
        savePgOfflineQueue([], targetScope);
        try {
          const token = await getIdToken();
          if (token) {
            const response = await fetch(
              buildApiUrl(`/api/games/profile/${encodeURIComponent(safeTarget)}`),
              {
                method: 'DELETE',
                headers: {
                  Authorization: `Bearer ${token}`,
                },
              }
            );
            await readLibraryResponse(response, 'deletedCount', localeRef.current);
            if (!response.ok) setError(libraryServiceError(localeRef.current));
          }
        } catch {
          setError(libraryServiceError(localeRef.current));
        }
      }
    },
    [user, getIdToken]
  );

  const importGames = useCallback(
    async (
      candidates: GameFormInput[],
      duplicateStrategy: 'skip' | 'update-hours'
    ): Promise<{ added: number; updated: number }> => {
      setError(null);
      const { partitionImportCandidates } = await import('@/src/lib/import-export');
      const { fresh, duplicates } = partitionImportCandidates(
        duplicateStrategy === 'update-hours' ? collectImportProgress(candidates) : candidates,
        gamesRef.current
      );

      let addedCount = 0;
      let updatedCount = 0;

      if (user && cloudScopeKey) {
        const requestUid = user.uid;
        const requestProfileId = safeProfileId;
        const requestScopeKey = cloudScopeKey;
        const token = await getIdToken();
        if (!token) throw new Error('Sessão expirada.');

        if (fresh.length > 0) {
          const CHUNK_SIZE = 150;
          const allCreated: GameItem[] = [];
          const requestHeaders = buildProfileHeaders(token, true);
          for (let i = 0; i < fresh.length; i += CHUNK_SIZE) {
            const chunk = fresh.slice(i, i + CHUNK_SIZE);
            const res = await fetch(buildApiUrl('/api/games/import'), {
              method: 'POST',
              headers: requestHeaders,
              body: JSON.stringify({ games: chunk }),
            });
            const data = await readLibraryResponse(res, 'games', localeRef.current);
            if (!res.ok) {
              throw new Error(data.error || 'Falha ao importar títulos.');
            }
            if (Array.isArray(data.games)) {
              allCreated.push(...(data.games as GameItem[]));
            }
          }
          addedCount = allCreated.length;
          if (allCreated.length > 0) {
            commitCloudLibraryMutation(
              requestUid,
              requestProfileId,
              requestScopeKey,
              (prev) => [...allCreated, ...prev]
            );
          }
        }

        if (duplicateStrategy === 'update-hours') {
          for (const pair of duplicates) {
            if (!isScopeCurrent(requestUid, requestProfileId)) {
              break;
            }
            const hasMoreHours =
              pair.incoming.hoursPlayed > pair.existing.hoursPlayed;
            const hasMoreEpisodes =
              pair.incoming.mediaType === 'anime' &&
              (pair.incoming.episodesWatched ?? 0) >
                (pair.existing.episodesWatched ?? 0);
            const hasMissingCover =
              !pair.existing.coverUrl && Boolean(pair.incoming.coverUrl);
            const hasImportedAchievements =
              (pair.incoming.achievements?.length ?? 0) > 0 &&
              pair.existing.achievements.length === 0;
            if (
              hasMoreHours ||
              hasMoreEpisodes ||
              hasMissingCover ||
              hasImportedAchievements
            ) {
              await updateGame(pair.existing.id, {
                ...(hasMoreHours
                  ? { hoursPlayed: pair.incoming.hoursPlayed }
                  : {}),
                ...(hasMoreEpisodes
                  ? { episodesWatched: pair.incoming.episodesWatched }
                  : {}),
                ...(hasMissingCover
                  ? { coverUrl: pair.incoming.coverUrl }
                  : {}),
                ...(hasImportedAchievements
                  ? { achievements: pair.incoming.achievements }
                  : {}),
              });
              updatedCount += 1;
            }
          }
        }

        if (isScopeCurrent(requestUid, requestProfileId)) {
          recordSyncedNow();
        }
        return { added: addedCount, updated: updatedCount };
      }

      // Local mode (scoped per active profile)
      const now = new Date().toISOString();
      const updatedPatches = new Map<
        number,
        {
          hoursPlayed?: number;
          episodesWatched?: number;
          totalEpisodes?: number | null;
          coverUrl?: string | null;
          achievements?: GameItem['achievements'];
        }
      >();
      if (duplicateStrategy === 'update-hours') {
        for (const pair of duplicates) {
          const hasMoreHours =
            pair.incoming.hoursPlayed > pair.existing.hoursPlayed;
          const hasMoreEpisodes =
            pair.incoming.mediaType === 'anime' &&
            (pair.incoming.episodesWatched ?? 0) >
              (pair.existing.episodesWatched ?? 0);
          const hasMissingTotalEp =
            pair.incoming.mediaType === 'anime' &&
            !pair.existing.totalEpisodes &&
            typeof pair.incoming.totalEpisodes === 'number' &&
            pair.incoming.totalEpisodes > 0;
          const hasMissingCover =
            !pair.existing.coverUrl && Boolean(pair.incoming.coverUrl);
          const hasImportedAchievements =
            (pair.incoming.achievements?.length ?? 0) > 0 &&
            pair.existing.achievements.length === 0;
          if (
            hasMoreHours ||
            hasMoreEpisodes ||
            hasMissingTotalEp ||
            hasMissingCover ||
            hasImportedAchievements
          ) {
            updatedPatches.set(pair.existing.id, {
              ...(hasMoreHours
                ? { hoursPlayed: pair.incoming.hoursPlayed }
                : {}),
              ...(hasMoreEpisodes
                ? { episodesWatched: pair.incoming.episodesWatched }
                : {}),
              ...(hasMissingTotalEp
                ? { totalEpisodes: pair.incoming.totalEpisodes }
                : {}),
              ...(hasMissingCover
                ? { coverUrl: pair.incoming.coverUrl }
                : {}),
              ...(hasImportedAchievements
                ? { achievements: pair.incoming.achievements }
                : {}),
            });
          }
        }
      }

      setGames((prev) => {
        let maxId = prev.reduce((m, item) => Math.max(m, item.id), 0);
        const created: GameItem[] = fresh.map((input) => {
          maxId += 1;
          return buildOptimisticGameItem(maxId, input, now);
        });

        const mergedExisting = prev.map((item) => {
          const patch = updatedPatches.get(item.id);
          if (patch) {
            return { ...item, ...patch, updatedAt: now };
          }
          return item;
        });

        const next = [...created, ...mergedExisting];
        saveLocalLibraryForProfile(next, safeProfileId);
        return next;
      });

      return { added: fresh.length, updated: updatedPatches.size };
    },
    [
      user,
      cloudScopeKey,
      safeProfileId,
      getIdToken,
      buildProfileHeaders,
      isScopeCurrent,
      commitCloudLibraryMutation,
      updateGame,
      recordSyncedNow,
    ]
  );

  // Silent background cover resolution for coverless PC/console games (e.g. Playnite/CSV imports)
  const attemptedCoverKeysRef = useRef<Set<string>>(new Set());
  const coverBackfillRunningRef = useRef(false);
  const isMountedRef = useRef(true);
  const [coverBackfillTick, setCoverBackfillTick] = useState(0);
  const updateGameRef = useRef(updateGame);
  updateGameRef.current = updateGame;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (loading || !isOnline || coverBackfillRunningRef.current) return;

    const scopeOwner = user?.uid ?? 'local';
    const requestProfileId = safeProfileId;
    const requestUid = user?.uid ?? null;

    const missing = gamesRef.current
      .filter((item) => {
        if ((item.mediaType ?? 'game') !== 'game') return false;
        if (item.id <= 0) return false;
        if (item.coverUrl && item.coverUrl.trim().length > 0) return false;
        if (!item.title || item.title.trim().length < 2) return false;
        const attemptKey = `${scopeOwner}:${requestProfileId}:${item.id}`;
        return !attemptedCoverKeysRef.current.has(attemptKey);
      })
      .slice(0, 12);

    if (missing.length === 0) return;

    for (const item of missing) {
      attemptedCoverKeysRef.current.add(
        `${scopeOwner}:${requestProfileId}:${item.id}`
      );
    }

    coverBackfillRunningRef.current = true;

    void (async () => {
      try {
        const response = await fetch(buildApiUrl('/api/catalog/resolve-covers'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            items: missing.map((item) => ({ id: item.id, title: item.title })),
          }),
        });
        if (!response.ok) return;
        const data = (await response.json()) as {
          resolved?: Array<{ id?: number; coverUrl?: string }>;
        };
        const resolvedList = Array.isArray(data.resolved) ? data.resolved : [];
        for (const entry of resolvedList) {
          if (
            !isMountedRef.current ||
            activeProfileRef.current !== requestProfileId ||
            activeUserUidRef.current !== requestUid
          ) {
            break;
          }
          if (
            typeof entry.id !== 'number' ||
            typeof entry.coverUrl !== 'string' ||
            !entry.coverUrl.trim() ||
            !isSafeCoverUrl(entry.coverUrl)
          ) {
            continue;
          }
          const latest = gamesRef.current.find((g) => g.id === entry.id);
          if (!latest || (latest.coverUrl && latest.coverUrl.trim().length > 0)) {
            continue;
          }
          try {
            await updateGameRef.current(entry.id, { coverUrl: entry.coverUrl });
          } catch {
            // Keep processing remaining resolved covers silently
          }
        }
      } catch {
        // Silent background backfill: never interrupt the user on transient errors
      } finally {
        coverBackfillRunningRef.current = false;
        if (
          isMountedRef.current &&
          activeProfileRef.current === requestProfileId &&
          activeUserUidRef.current === requestUid
        ) {
          const hasMore = gamesRef.current.some((item) => {
            if ((item.mediaType ?? 'game') !== 'game') return false;
            if (item.id <= 0) return false;
            if (item.coverUrl && item.coverUrl.trim().length > 0) return false;
            if (!item.title || item.title.trim().length < 2) return false;
            const attemptKey = `${scopeOwner}:${requestProfileId}:${item.id}`;
            return !attemptedCoverKeysRef.current.has(attemptKey);
          });
          if (hasMore) {
            setCoverBackfillTick((tick) => tick + 1);
          }
        }
      }
    })();
  }, [games, isOnline, loading, safeProfileId, user?.uid, coverBackfillTick]);

  const exportLibraryJson = useCallback(async () => {
    if (user) {
      const token = await getIdToken();
      if (token) {
        const res = await fetch(buildApiUrl('/api/games/export'), {
          headers: buildProfileHeaders(token),
        });
        if (res.ok) {
          const payload = await readLibraryResponse(res, 'export', localeRef.current);
          const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
          triggerFileDownload(blob, 'replay-biblioteca.json');
          return;
        }
      }
    }
    const { buildReplayExportPayload } = await import('@/src/lib/import-export');
    const payload = buildReplayExportPayload(games);
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    triggerFileDownload(blob, 'replay-biblioteca.json');
  }, [games, user, getIdToken, buildProfileHeaders]);

  const exportLibraryCsv = useCallback(async () => {
    const { serializeGamesToCsv } = await import('@/src/lib/import-export');
    const csv = serializeGamesToCsv(games);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    triggerFileDownload(blob, 'replay-biblioteca.csv');
  }, [games]);

  const pgSync: PgSyncSnapshot = useMemo(
    () =>
      derivePgSyncSnapshot({
        isOnline,
        isAuthenticated: Boolean(user),
        pendingCount: offlineQueue.length,
        isSyncing: isSyncingQueue,
        lastSyncedAt,
        lastError: queueError,
      }),
    [isOnline, user, offlineQueue.length, isSyncingQueue, lastSyncedAt, queueError]
  );

  return {
    games,
    loading,
    error,
    pgSync,
    flushPgQueue,
    clearPgQueue,
    addGame,
    updateGame,
    syncFavoriteStates,
    deleteGame,
    deleteProfileLibrary,
    importGames,
    exportLibraryJson,
    exportLibraryCsv,
    refresh: fetchAuthenticatedGames,
  };
}

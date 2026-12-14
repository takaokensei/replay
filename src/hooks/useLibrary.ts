import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  migrateLegacyGameCovers,
  type GameFormInput,
  type GameItem,
} from '@/src/lib/games-logic';
import {
  buildReplayExportPayload,
  partitionImportCandidates,
  serializeGamesToCsv,
} from '@/src/lib/import-export';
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
  createMutationId,
  derivePgSyncSnapshot,
  enqueuePgMutation,
  isNetworkOrOfflineError,
  loadPgLastSyncedAt,
  loadPgOfflineQueue,
  markPgMutationRetry,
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
  const queueRef = useRef<PgQueuedMutation[]>(offlineQueue);
  const flushingRef = useRef(false);
  const activeProfileRef = useRef<string>(safeProfileId);
  const activeUserUidRef = useRef<string | null>(user?.uid ?? null);

  activeProfileRef.current = safeProfileId;
  activeUserUidRef.current = user?.uid ?? null;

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
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw new Error(body.error || 'Erro ao carregar sua biblioteca.');
        }
        const data = await response.json();
        const loaded = Array.isArray(data.games)
          ? migrateLegacyGameCovers(data.games as GameItem[])
          : [];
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
          setError(
            err instanceof Error
              ? err.message
              : 'Não foi possível carregar sua biblioteca.'
          );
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
    const requestProfileId = safeProfileId;
    const snapshot = [...queueRef.current];
    if (snapshot.length === 0) {
      await fetchAuthenticatedGames({ silent: true });
      return;
    }

    const token = await getIdToken();
    if (!token) return;

    flushingRef.current = true;
    setIsSyncingQueue(true);
    setQueueError(null);

    try {
      let hadError = false;
      for (const item of snapshot) {
        if (activeProfileRef.current !== requestProfileId) break;
        try {
          if (item.kind === 'create' && item.createInput) {
            const response = await fetch(buildApiUrl('/api/games'), {
              method: 'POST',
              headers: buildProfileHeaders(token, true),
              body: JSON.stringify(item.createInput),
            });
            if (!response.ok) {
              const body = await response.json().catch(() => ({}));
              const msg = body.error || `HTTP ${response.status}`;
              if (isNetworkOrOfflineError(null, response.status, true)) {
                commitQueue((prev) => markPgMutationRetry(prev, item.id, msg));
                setQueueError(msg);
                hadError = true;
                break;
              }
              commitQueue((prev) => removePgMutation(prev, item.id));
              continue;
            }
            const data = await response.json().catch(() => ({}));
            const created = data.game as GameItem | undefined;
            if (
              created &&
              typeof item.tempId === 'number' &&
              activeProfileRef.current === requestProfileId
            ) {
              setGames((prev) => {
                const next = prev.map((g) => (g.id === item.tempId ? created : g));
                saveCachedCloudLibrary(
                  cloudScopeKey,
                  next,
                  undefined,
                  Date.now(),
                  user.uid
                );
                return next;
              });
            }
            commitQueue((prev) => removePgMutation(prev, item.id));
          } else if (
            item.kind === 'update' &&
            typeof item.gameId === 'number' &&
            item.updatePatch
          ) {
            const response = await fetch(
              buildApiUrl(`/api/games/${item.gameId}`),
              {
                method: 'PATCH',
                headers: buildProfileHeaders(token, true),
                body: JSON.stringify(item.updatePatch),
              }
            );
            if (!response.ok) {
              const body = await response.json().catch(() => ({}));
              const msg = body.error || `HTTP ${response.status}`;
              if (isNetworkOrOfflineError(null, response.status, true)) {
                commitQueue((prev) => markPgMutationRetry(prev, item.id, msg));
                setQueueError(msg);
                hadError = true;
                break;
              }
              commitQueue((prev) => removePgMutation(prev, item.id));
              continue;
            }
            const data = await response.json().catch(() => ({}));
            const updated = data.game as GameItem | undefined;
            if (updated && activeProfileRef.current === requestProfileId) {
              setGames((prev) => {
                const next = prev.map((g) =>
                  g.id === item.gameId ? updated : g
                );
                saveCachedCloudLibrary(
                  cloudScopeKey,
                  next,
                  undefined,
                  Date.now(),
                  user.uid
                );
                return next;
              });
            }
            commitQueue((prev) => removePgMutation(prev, item.id));
          } else if (item.kind === 'delete' && typeof item.gameId === 'number') {
            const response = await fetch(
              buildApiUrl(`/api/games/${item.gameId}`),
              {
                method: 'DELETE',
                headers: buildProfileHeaders(token),
              }
            );
            if (!response.ok && response.status !== 404) {
              const body = await response.json().catch(() => ({}));
              const msg = body.error || `HTTP ${response.status}`;
              if (isNetworkOrOfflineError(null, response.status, true)) {
                commitQueue((prev) => markPgMutationRetry(prev, item.id, msg));
                setQueueError(msg);
                hadError = true;
                break;
              }
            }
            commitQueue((prev) => removePgMutation(prev, item.id));
          } else if (
            item.kind === 'favorites-sync' &&
            item.favoritePatches &&
            item.favoritePatches.length > 0
          ) {
            const response = await fetch(
              buildApiUrl('/api/games/favorites-sync'),
              {
                method: 'POST',
                headers: buildProfileHeaders(token, true),
                body: JSON.stringify({ patches: item.favoritePatches }),
              }
            );
            if (!response.ok) {
              const body = await response.json().catch(() => ({}));
              const msg = body.error || `HTTP ${response.status}`;
              if (isNetworkOrOfflineError(null, response.status, true)) {
                commitQueue((prev) => markPgMutationRetry(prev, item.id, msg));
                setQueueError(msg);
                hadError = true;
                break;
              }
            }
            commitQueue((prev) => removePgMutation(prev, item.id));
          } else {
            commitQueue((prev) => removePgMutation(prev, item.id));
          }
        } catch (err: unknown) {
          const msg =
            err instanceof Error ? err.message : 'PostgreSQL connection error';
          commitQueue((prev) => markPgMutationRetry(prev, item.id, msg));
          setQueueError(msg);
          hadError = true;
          break;
        }
      }

      if (!hadError && queueRef.current.length === 0) {
        recordSyncedNow();
      }
    } finally {
      flushingRef.current = false;
      setIsSyncingQueue(false);
    }
  }, [
    user,
    isOnline,
    cloudScopeKey,
    safeProfileId,
    getIdToken,
    buildProfileHeaders,
    commitQueue,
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
  }, [authLoading, user, isOnline, offlineQueue.length, flushPgQueue]);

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
        const enqueueOfflineCreate = (): GameItem => {
          const tempId = -Date.now();
          const optimistic = buildOptimisticGameItem(tempId, input, now);
          setGames((prev) => {
            const next = [optimistic, ...prev];
            saveCachedCloudLibrary(
              cloudScopeKey,
              next,
              undefined,
              Date.now(),
              user.uid
            );
            return next;
          });
          commitQueue((prev) =>
            enqueuePgMutation(prev, {
              id: createMutationId(),
              kind: 'create',
              tempId,
              createInput: input,
              queuedAt: now,
              retries: 0,
            })
          );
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
          const data = await response.json().catch(() => ({}));
          if (!response.ok) {
            if (isNetworkOrOfflineError(null, response.status, isOnline)) {
              setQueueError(data.error || `HTTP ${response.status}`);
              return enqueueOfflineCreate();
            }
            throw new Error(data.error || 'Não foi possível adicionar o jogo.');
          }
          const created = data.game as GameItem;
          setGames((prev) => {
            const next = [created, ...prev];
            saveCachedCloudLibrary(
              cloudScopeKey,
              next,
              undefined,
              Date.now(),
              user.uid
            );
            return next;
          });
          recordSyncedNow();
          return created;
        } catch (err: unknown) {
          if (isNetworkOrOfflineError(err, undefined, isOnline)) {
            setQueueError(err instanceof Error ? err.message : null);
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
      commitQueue,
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
        const enqueueOfflineUpdate = (): GameItem | null => {
          let optimistic: GameItem | null = null;
          setGames((prev) => {
            const next = prev.map((item) => {
              if (item.id !== gameId) return item;
              optimistic = { ...item, ...patch, updatedAt: now };
              return optimistic;
            });
            saveCachedCloudLibrary(
              cloudScopeKey,
              next,
              undefined,
              Date.now(),
              user.uid
            );
            return next;
          });
          commitQueue((prev) =>
            enqueuePgMutation(prev, {
              id: createMutationId(),
              kind: 'update',
              gameId,
              updatePatch: patch,
              queuedAt: now,
              retries: 0,
            })
          );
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
          const data = await response.json().catch(() => ({}));
          if (!response.ok) {
            if (isNetworkOrOfflineError(null, response.status, isOnline)) {
              setQueueError(data.error || `HTTP ${response.status}`);
              return enqueueOfflineUpdate();
            }
            throw new Error(data.error || 'Não foi possível atualizar o jogo.');
          }
          const updated = data.game as GameItem;
          setGames((prev) => {
            const next = prev.map((item) =>
              item.id === gameId ? updated : item
            );
            saveCachedCloudLibrary(
              cloudScopeKey,
              next,
              undefined,
              Date.now(),
              user.uid
            );
            return next;
          });
          recordSyncedNow();
          return updated;
        } catch (err: unknown) {
          if (isNetworkOrOfflineError(err, undefined, isOnline)) {
            setQueueError(err instanceof Error ? err.message : null);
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
      commitQueue,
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
        const enqueueOfflineFavorites = () => {
          setGames((prev) => {
            const next = prev.map((item) => {
              const nextFav = patchMap.get(item.id);
              if (nextFav === undefined) return item;
              return { ...item, isFavorite: nextFav, updatedAt: now };
            });
            saveCachedCloudLibrary(
              cloudScopeKey,
              next,
              undefined,
              Date.now(),
              user.uid
            );
            return next;
          });
          commitQueue((prev) =>
            enqueuePgMutation(prev, {
              id: createMutationId(),
              kind: 'favorites-sync',
              favoritePatches: patches,
              queuedAt: now,
              retries: 0,
            })
          );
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
          const data = await response.json().catch(() => ({}));
          if (!response.ok) {
            if (isNetworkOrOfflineError(null, response.status, isOnline)) {
              setQueueError(data.error || `HTTP ${response.status}`);
              enqueueOfflineFavorites();
              return;
            }
            throw new Error(
              data.error || 'Não foi possível sincronizar os favoritos.'
            );
          }
          setGames((prev) => {
            const next = prev.map((item) => {
              const nextFav = patchMap.get(item.id);
              if (nextFav === undefined) return item;
              return { ...item, isFavorite: nextFav, updatedAt: now };
            });
            saveCachedCloudLibrary(
              cloudScopeKey,
              next,
              undefined,
              Date.now(),
              user.uid
            );
            return next;
          });
          recordSyncedNow();
          return;
        } catch (err: unknown) {
          if (isNetworkOrOfflineError(err, undefined, isOnline)) {
            setQueueError(err instanceof Error ? err.message : null);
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
      commitQueue,
      recordSyncedNow,
    ]
  );

  const deleteGame = useCallback(
    async (gameId: number): Promise<void> => {
      setError(null);
      const now = new Date().toISOString();

      if (user && cloudScopeKey) {
        const enqueueOfflineDelete = () => {
          setGames((prev) => {
            const next = prev.filter((item) => item.id !== gameId);
            saveCachedCloudLibrary(
              cloudScopeKey,
              next,
              undefined,
              Date.now(),
              user.uid
            );
            return next;
          });
          commitQueue((prev) =>
            enqueuePgMutation(prev, {
              id: createMutationId(),
              kind: 'delete',
              gameId,
              queuedAt: now,
              retries: 0,
            })
          );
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
          if (!response.ok) {
            const data = await response.json().catch(() => ({}));
            if (isNetworkOrOfflineError(null, response.status, isOnline)) {
              setQueueError(data.error || `HTTP ${response.status}`);
              enqueueOfflineDelete();
              return;
            }
            throw new Error(data.error || 'Não foi possível remover o jogo.');
          }
          setGames((prev) => {
            const next = prev.filter((item) => item.id !== gameId);
            saveCachedCloudLibrary(
              cloudScopeKey,
              next,
              undefined,
              Date.now(),
              user.uid
            );
            return next;
          });
          recordSyncedNow();
          return;
        } catch (err: unknown) {
          if (isNetworkOrOfflineError(err, undefined, isOnline)) {
            setQueueError(err instanceof Error ? err.message : null);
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
      commitQueue,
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
            await fetch(
              buildApiUrl(`/api/games/profile/${encodeURIComponent(safeTarget)}`),
              {
                method: 'DELETE',
                headers: {
                  Authorization: `Bearer ${token}`,
                },
              }
            );
          }
        } catch {
          // Non-fatal cleanup error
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
      const { fresh, duplicates } = partitionImportCandidates(candidates, games);

      let addedCount = 0;
      let updatedCount = 0;

      if (user && cloudScopeKey) {
        const token = await getIdToken();
        if (!token) throw new Error('Sessão expirada.');

        if (fresh.length > 0) {
          const CHUNK_SIZE = 150;
          const allCreated: GameItem[] = [];
          for (let i = 0; i < fresh.length; i += CHUNK_SIZE) {
            const chunk = fresh.slice(i, i + CHUNK_SIZE);
            const res = await fetch(buildApiUrl('/api/games/import'), {
              method: 'POST',
              headers: buildProfileHeaders(token, true),
              body: JSON.stringify({ games: chunk }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
              throw new Error(data.error || 'Falha ao importar títulos.');
            }
            if (Array.isArray(data.games)) {
              allCreated.push(...(data.games as GameItem[]));
            }
          }
          addedCount = allCreated.length;
          if (allCreated.length > 0) {
            setGames((prev) => {
              const next = [...allCreated, ...prev];
              saveCachedCloudLibrary(
                cloudScopeKey,
                next,
                undefined,
                Date.now(),
                user.uid
              );
              return next;
            });
          }
        }

        if (duplicateStrategy === 'update-hours') {
          for (const pair of duplicates) {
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

        recordSyncedNow();
        return { added: addedCount, updated: updatedCount };
      }

      // Local mode (scoped per active profile)
      const now = new Date().toISOString();
      setGames((prev) => {
        let maxId = prev.reduce((m, item) => Math.max(m, item.id), 0);
        const created: GameItem[] = fresh.map((input) => {
          maxId += 1;
          return buildOptimisticGameItem(maxId, input, now);
        });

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

        const mergedExisting = prev.map((item) => {
          const patch = updatedPatches.get(item.id);
          if (patch) {
            return { ...item, ...patch, updatedAt: now };
          }
          return item;
        });

        addedCount = created.length;
        updatedCount = updatedPatches.size;

        const next = [...created, ...mergedExisting];
        saveLocalLibraryForProfile(next, safeProfileId);
        return next;
      });

      return { added: fresh.length, updated: updatedCount };
    },
    [
      games,
      user,
      cloudScopeKey,
      safeProfileId,
      getIdToken,
      buildProfileHeaders,
      updateGame,
      recordSyncedNow,
    ]
  );

  const exportLibraryJson = useCallback(async () => {
    if (user) {
      const token = await getIdToken();
      if (token) {
        const res = await fetch(buildApiUrl('/api/games/export'), {
          headers: buildProfileHeaders(token),
        });
        if (res.ok) {
          const blob = await res.blob();
          triggerFileDownload(blob, 'replay-biblioteca.json');
          return;
        }
      }
    }
    const payload = buildReplayExportPayload(games);
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    triggerFileDownload(blob, 'replay-biblioteca.json');
  }, [games, user, getIdToken, buildProfileHeaders]);

  const exportLibraryCsv = useCallback(() => {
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

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createInitialSeedGames,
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

const LOCAL_STORAGE_KEY = 'replay_personal_library_v1';

function loadInitialLibrary(): GameItem[] {
  try {
    const lastUid = getLastAuthenticatedUid();
    if (lastUid) {
      const cachedCloud = loadCachedCloudLibrary(lastUid);
      if (cachedCloud && cachedCloud.games.length > 0) {
        const migrated = migrateLegacyGameCovers(cachedCloud.games);
        if (migrated.length > 0) return migrated;
      }
    }
  } catch {
    // Fall back to local library if cached cloud data is corrupted
  }
  return loadLocalLibrary();
}

function loadLocalLibrary(): GameItem[] {
  if (typeof window === 'undefined') return createInitialSeedGames();
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return createInitialSeedGames();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      const migrated = migrateLegacyGameCovers(parsed as GameItem[]);
      if (migrated.length > 0) return migrated;
    }
    return createInitialSeedGames();
  } catch {
    return createInitialSeedGames();
  }
}

function saveLocalLibrary(items: GameItem[]) {
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore quota errors
  }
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

export function useLibrary() {
  const { user, authLoading, getIdToken } = useAuth();
  const isOnline = useOnlineStatus();
  const [games, setGames] = useState<GameItem[]>(loadInitialLibrary);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [offlineQueue, setOfflineQueue] = useState<PgQueuedMutation[]>(() =>
    loadPgOfflineQueue(user?.uid ?? getLastAuthenticatedUid())
  );
  const [isSyncingQueue, setIsSyncingQueue] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(() =>
    loadPgLastSyncedAt(user?.uid ?? getLastAuthenticatedUid())
  );
  const [queueError, setQueueError] = useState<string | null>(null);
  const queueRef = useRef<PgQueuedMutation[]>(offlineQueue);
  const flushingRef = useRef(false);

  useEffect(() => {
    queueRef.current = offlineQueue;
  }, [offlineQueue]);

  // Reload per-user offline queue when auth identity changes
  useEffect(() => {
    const uid = user?.uid ?? null;
    const loaded = loadPgOfflineQueue(uid);
    queueRef.current = loaded;
    setOfflineQueue(loaded);
    setLastSyncedAt(loadPgLastSyncedAt(uid));
    setQueueError(null);
  }, [user?.uid]);

  const commitQueue = useCallback(
    (updater: (prev: PgQueuedMutation[]) => PgQueuedMutation[]) => {
      const next = updater(queueRef.current);
      queueRef.current = next;
      setOfflineQueue(next);
      savePgOfflineQueue(next, user?.uid ?? null);
      return next;
    },
    [user?.uid]
  );

  const recordSyncedNow = useCallback(() => {
    const iso = new Date().toISOString();
    setLastSyncedAt(iso);
    setQueueError(null);
    savePgLastSyncedAt(iso, user?.uid ?? null);
  }, [user?.uid]);

  const fetchAuthenticatedGames = useCallback(
    async (options?: { silent?: boolean }) => {
      const token = await getIdToken();
      if (!token) return;
      const silent = Boolean(options?.silent);
      if (!silent) {
        setLoading(true);
      }
      setError(null);
      try {
        const response = await fetch(buildApiUrl('/api/games'), {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw new Error(body.error || 'Erro ao carregar sua biblioteca.');
        }
        const data = await response.json();
        const loaded = Array.isArray(data.games)
          ? migrateLegacyGameCovers(data.games as GameItem[])
          : [];
        setGames(loaded);
        if (user?.uid) {
          saveCachedCloudLibrary(user.uid, loaded);
        }
        recordSyncedNow();
      } catch (err: unknown) {
        if (!silent) {
          setError(
            err instanceof Error
              ? err.message
              : 'Não foi possível carregar sua biblioteca.'
          );
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [getIdToken, user?.uid, recordSyncedNow]
  );

  const flushPgQueue = useCallback(async () => {
    if (flushingRef.current) return;
    if (!user || !isOnline) return;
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
        try {
          if (item.kind === 'create' && item.createInput) {
            const response = await fetch(buildApiUrl('/api/games'), {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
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
              // Non-retryable 4xx error — drop corrupt item to unblock queue
              commitQueue((prev) => removePgMutation(prev, item.id));
              continue;
            }
            const data = await response.json().catch(() => ({}));
            const created = data.game as GameItem | undefined;
            if (created && typeof item.tempId === 'number') {
              setGames((prev) => {
                const next = prev.map((g) => (g.id === item.tempId ? created : g));
                saveCachedCloudLibrary(user.uid, next);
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
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${token}`,
                },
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
            if (updated) {
              setGames((prev) => {
                const next = prev.map((g) =>
                  g.id === item.gameId ? updated : g
                );
                saveCachedCloudLibrary(user.uid, next);
                return next;
              });
            }
            commitQueue((prev) => removePgMutation(prev, item.id));
          } else if (item.kind === 'delete' && typeof item.gameId === 'number') {
            const response = await fetch(
              buildApiUrl(`/api/games/${item.gameId}`),
              {
                method: 'DELETE',
                headers: {
                  Authorization: `Bearer ${token}`,
                },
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
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${token}`,
                },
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
  }, [user, isOnline, getIdToken, commitQueue, fetchAuthenticatedGames, recordSyncedNow]);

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
      const latest = loadPgOfflineQueue(user?.uid ?? null);
      queueRef.current = latest;
      setOfflineQueue(latest);
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [user?.uid]);

  useEffect(() => {
    if (authLoading) return;
    if (user) {
      setLastAuthenticatedUid(user.uid);
      const cached = loadCachedCloudLibrary(user.uid);
      if (cached) {
        const migrated = migrateLegacyGameCovers(cached.games);
        setGames(migrated);
        setError(null);
        // Fresh cache avoids re-fetching all library records on every page reload
        if (!isCloudLibraryCacheFresh(cached) && isOnline) {
          void fetchAuthenticatedGames({ silent: true });
        }
      } else if (isOnline) {
        void fetchAuthenticatedGames({ silent: false });
      }
    } else {
      setLastAuthenticatedUid(null);
      setGames(loadLocalLibrary());
      setError(null);
    }
  }, [user, authLoading, isOnline, fetchAuthenticatedGames]);

  const addGame = useCallback(
    async (input: GameFormInput): Promise<GameItem> => {
      setError(null);
      const now = new Date().toISOString();

      if (user) {
        const enqueueOfflineCreate = (): GameItem => {
          const tempId = -Date.now();
          const optimistic = buildOptimisticGameItem(tempId, input, now);
          setGames((prev) => {
            const next = [optimistic, ...prev];
            saveCachedCloudLibrary(user.uid, next);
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
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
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
            saveCachedCloudLibrary(user.uid, next);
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
        saveLocalLibrary(next);
        return next;
      });
      return createdItem;
    },
    [user, isOnline, getIdToken, commitQueue, recordSyncedNow]
  );

  const updateGame = useCallback(
    async (
      gameId: number,
      patch: Partial<GameFormInput>
    ): Promise<GameItem | null> => {
      setError(null);
      const now = new Date().toISOString();

      if (user) {
        const enqueueOfflineUpdate = (): GameItem | null => {
          let optimistic: GameItem | null = null;
          setGames((prev) => {
            const next = prev.map((item) => {
              if (item.id !== gameId) return item;
              optimistic = { ...item, ...patch, updatedAt: now };
              return optimistic;
            });
            saveCachedCloudLibrary(user.uid, next);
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
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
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
            saveCachedCloudLibrary(user.uid, next);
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
        saveLocalLibrary(next);
        return next;
      });
      return updatedItem;
    },
    [user, isOnline, getIdToken, commitQueue, recordSyncedNow]
  );

  const syncFavoriteStates = useCallback(
    async (patches: Array<{ id: number; isFavorite: boolean }>): Promise<void> => {
      if (patches.length === 0) return;
      setError(null);
      const patchMap = new Map(patches.map((p) => [p.id, p.isFavorite]));
      const now = new Date().toISOString();

      if (user) {
        const enqueueOfflineFavorites = () => {
          setGames((prev) => {
            const next = prev.map((item) => {
              const nextFav = patchMap.get(item.id);
              if (nextFav === undefined) return item;
              return { ...item, isFavorite: nextFav, updatedAt: now };
            });
            saveCachedCloudLibrary(user.uid, next);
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
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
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
            saveCachedCloudLibrary(user.uid, next);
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
        saveLocalLibrary(next);
        return next;
      });
    },
    [user, isOnline, getIdToken, commitQueue, recordSyncedNow]
  );

  const deleteGame = useCallback(
    async (gameId: number): Promise<void> => {
      setError(null);
      const now = new Date().toISOString();

      if (user) {
        const enqueueOfflineDelete = () => {
          setGames((prev) => {
            const next = prev.filter((item) => item.id !== gameId);
            saveCachedCloudLibrary(user.uid, next);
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
            headers: {
              Authorization: `Bearer ${token}`,
            },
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
            saveCachedCloudLibrary(user.uid, next);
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
        saveLocalLibrary(next);
        return next;
      });
    },
    [user, isOnline, getIdToken, commitQueue, recordSyncedNow]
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

      if (user) {
        const token = await getIdToken();
        if (!token) throw new Error('Sessão expirada.');

        if (fresh.length > 0) {
          const CHUNK_SIZE = 150;
          const allCreated: GameItem[] = [];
          for (let i = 0; i < fresh.length; i += CHUNK_SIZE) {
            const chunk = fresh.slice(i, i + CHUNK_SIZE);
            const res = await fetch(buildApiUrl('/api/games/import'), {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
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
              saveCachedCloudLibrary(user.uid, next);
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
            const hasImportedAchievements =
              (pair.incoming.achievements?.length ?? 0) > 0 &&
              pair.existing.achievements.length === 0;
            if (hasMoreHours || hasMoreEpisodes || hasImportedAchievements) {
              await updateGame(pair.existing.id, {
                ...(hasMoreHours
                  ? { hoursPlayed: pair.incoming.hoursPlayed }
                  : {}),
                ...(hasMoreEpisodes
                  ? { episodesWatched: pair.incoming.episodesWatched }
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

      // Local mode
      const now = new Date().toISOString();
      setGames((prev) => {
        let maxId = prev.reduce((m, item) => Math.max(m, item.id), 0);
        const created: GameItem[] = fresh.map((input) => {
          maxId += 1;
          return buildOptimisticGameItem(maxId, input, now);
        });

        const updatedPatches = new Map<
          number,
          { hoursPlayed?: number; achievements?: GameItem['achievements'] }
        >();
        if (duplicateStrategy === 'update-hours') {
          for (const pair of duplicates) {
            const hasMoreHours =
              pair.incoming.hoursPlayed > pair.existing.hoursPlayed;
            const hasImportedAchievements =
              (pair.incoming.achievements?.length ?? 0) > 0 &&
              pair.existing.achievements.length === 0;
            if (hasMoreHours || hasImportedAchievements) {
              updatedPatches.set(pair.existing.id, {
                ...(hasMoreHours
                  ? { hoursPlayed: pair.incoming.hoursPlayed }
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
        saveLocalLibrary(next);
        return next;
      });

      return { added: fresh.length, updated: updatedCount };
    },
    [games, user, getIdToken, updateGame, recordSyncedNow]
  );

  const exportLibraryJson = useCallback(async () => {
    if (user) {
      const token = await getIdToken();
      if (token) {
        const res = await fetch(buildApiUrl('/api/games/export'), {
          headers: { Authorization: `Bearer ${token}` },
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
  }, [games, user, getIdToken]);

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
    importGames,
    exportLibraryJson,
    exportLibraryCsv,
    refresh: fetchAuthenticatedGames,
  };
}

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { useMalOAuth } from '@/src/hooks/useMalOAuth';
import { buildApiUrl } from '@/src/lib/api';
import {
  mergeCompletionDates,
  saveActivityDates,
  saveCompletionDates,
  type CompletionDateMap,
} from '@/src/lib/completion-dates';
import type { GameFormInput, GameItem } from '@/src/lib/games-logic';
import {
  buildNonDestructiveQuickSyncPlan,
  resolveQuickSyncUsernameForProfile,
  shouldCommitQuickSyncResult,
} from '@/src/lib/library-features';

export type QuickSyncProvider = 'mal' | 'anilist';

interface QuickSyncMessages {
  malDatesSyncedToast: string;
  summaryToast: string;
  upToDate: string;
  errorToast: string;
  malPopupBlocked: string;
}

interface UseQuickSyncOptions {
  activeProfileId: string;
  activeProfileMalUsername?: string | null;
  games: GameItem[];
  rawUpdateGame: (id: number, patch: Partial<GameFormInput>) => Promise<unknown>;
  importGames: (
    items: GameFormInput[],
    mode: 'skip' | 'update-hours'
  ) => Promise<unknown>;
  setCompletionDates: Dispatch<SetStateAction<CompletionDateMap>>;
  setActivityDates: Dispatch<SetStateAction<CompletionDateMap>>;
  showToast: (message: string) => void;
  format: (template: string, values: Record<string, string | number>) => string;
  messages: QuickSyncMessages;
}

const AUTO_PULL_THROTTLE_MS = 3 * 60_000; // 3 minutes between silent MAL -> App pulls

export function useQuickSync({
  activeProfileId,
  activeProfileMalUsername,
  games,
  rawUpdateGame,
  importGames,
  setCompletionDates,
  setActivityDates,
  showToast,
  format,
  messages,
}: UseQuickSyncOptions) {
  const malOAuth = useMalOAuth();
  const [quickSyncOpen, setQuickSyncOpen] = useState(false);
  const [quickSyncProvider, setQuickSyncProvider] =
    useState<QuickSyncProvider>('mal');
  const [quickSyncUsername, setQuickSyncUsername] = useState(() =>
    resolveQuickSyncUsernameForProfile(activeProfileMalUsername)
  );
  const [quickSyncBusy, setQuickSyncBusy] = useState(false);
  const [quickSyncError, setQuickSyncError] = useState<string | null>(null);
  const lastAutoPullAtRef = useRef<number>(0);
  const syncInFlightRef = useRef(false);
  const activeProfileIdRef = useRef(activeProfileId);
  activeProfileIdRef.current = activeProfileId;
  const gamesRef = useRef(games);
  gamesRef.current = games;

  useEffect(() => {
    setQuickSyncUsername(
      resolveQuickSyncUsernameForProfile(activeProfileMalUsername)
    );
    setQuickSyncError(null);
  }, [activeProfileId, activeProfileMalUsername]);

  const applyMalOAuthSyncResult = useCallback(
    async (
      result: Awaited<ReturnType<typeof malOAuth.syncAuthenticatedList>>,
      requestProfileId: string,
      options?: { silent?: boolean }
    ): Promise<boolean> => {
      if (
        !shouldCommitQuickSyncResult(
          requestProfileId,
          activeProfileIdRef.current
        )
      ) {
        return false;
      }

      if (Object.keys(result.completionDates).length > 0) {
        setCompletionDates((prev) => {
          const next = mergeCompletionDates(prev, result.completionDates);
          saveCompletionDates(requestProfileId, next);
          return next;
        });
      }
      if (Object.keys(result.activityDates).length > 0) {
        setActivityDates((prev) => {
          const next = mergeCompletionDates(prev, result.activityDates);
          saveActivityDates(requestProfileId, next);
          return next;
        });
      }
      const plan = buildNonDestructiveQuickSyncPlan(gamesRef.current, result.games);
      for (const u of plan.updates) {
        if (
          !shouldCommitQuickSyncResult(
            requestProfileId,
            activeProfileIdRef.current
          )
        ) {
          return false;
        }
        await rawUpdateGame(u.id, u.patch);
      }
      if (plan.newItems.length > 0) {
        if (
          !shouldCommitQuickSyncResult(
            requestProfileId,
            activeProfileIdRef.current
          )
        ) {
          return false;
        }
        await importGames(plan.newItems, 'skip');
      }
      if (
        !shouldCommitQuickSyncResult(
          requestProfileId,
          activeProfileIdRef.current
        )
      ) {
        return false;
      }
      if (!options?.silent) {
        showToast(
          format(messages.malDatesSyncedToast, {
            dated: result.datedCount,
            updated: plan.updates.length,
            added: plan.newItems.length,
          })
        );
      } else if (plan.updates.length > 0 || plan.newItems.length > 0) {
        showToast(
          format(messages.summaryToast, {
            updated: plan.updates.length,
            added: plan.newItems.length,
          })
        );
      }
      return true;
    },
    [
      format,
      importGames,
      messages.malDatesSyncedToast,
      messages.summaryToast,
      rawUpdateGame,
      setActivityDates,
      setCompletionDates,
      showToast,
    ]
  );

  const handleRunMalOAuthSync = useCallback(
    async (options?: { silent?: boolean }) => {
      if (syncInFlightRef.current || quickSyncBusy) return;
      syncInFlightRef.current = true;
      const requestProfileId = activeProfileIdRef.current;
      if (!options?.silent) {
        setQuickSyncBusy(true);
        setQuickSyncError(null);
      }
      try {
        lastAutoPullAtRef.current = Date.now();
        const result = await malOAuth.syncAuthenticatedList();
        const committed = await applyMalOAuthSyncResult(
          result,
          requestProfileId,
          options
        );
        if (committed && !options?.silent) {
          setQuickSyncOpen(false);
        }
      } catch (err) {
        if (
          !options?.silent &&
          shouldCommitQuickSyncResult(
            requestProfileId,
            activeProfileIdRef.current
          )
        ) {
          const msg =
            err instanceof Error && err.message ? err.message : messages.errorToast;
          setQuickSyncError(msg);
          showToast(msg);
        }
      } finally {
        syncInFlightRef.current = false;
        if (!options?.silent) {
          setQuickSyncBusy(false);
        }
      }
    },
    [
      quickSyncBusy,
      malOAuth,
      applyMalOAuthSyncResult,
      messages.errorToast,
      showToast,
    ]
  );

  // Bidirectional MAL -> App auto-pull when connected via OAuth (throttled on startup & focus)
  useEffect(() => {
    if (!malOAuth.status.connected) return;
    const maybePull = () => {
      if (Date.now() - lastAutoPullAtRef.current < AUTO_PULL_THROTTLE_MS) return;
      void handleRunMalOAuthSync({ silent: true });
    };
    const timer = window.setTimeout(maybePull, 2500);
    const onFocus = () => {
      if (document.visibilityState === 'visible') {
        maybePull();
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [malOAuth.status.connected, handleRunMalOAuthSync]);

  const handleConnectMalOAuth = useCallback(async () => {
    if (!malOAuth.status.configured) {
      setQuickSyncProvider('mal');
      setQuickSyncError(null);
      setQuickSyncOpen(true);
      return;
    }
    setQuickSyncError(null);
    await malOAuth.connect({
      popupBlockedMessage: messages.malPopupBlocked,
      onConnected: () => {
        void handleRunMalOAuthSync();
      },
      onError: (msg) => {
        setQuickSyncProvider('mal');
        setQuickSyncError(msg);
        setQuickSyncOpen(true);
      },
    });
  }, [malOAuth, messages.malPopupBlocked, handleRunMalOAuthSync]);

  const handleRunQuickSync = useCallback(async () => {
    const cleanUser = quickSyncUsername.trim();
    if (!cleanUser || syncInFlightRef.current || quickSyncBusy) return;
    syncInFlightRef.current = true;
    const requestProfileId = activeProfileIdRef.current;
    setQuickSyncBusy(true);
    setQuickSyncError(null);
    try {
      const endpoint =
        quickSyncProvider === 'anilist'
          ? '/api/import/anilist'
          : '/api/import/mal';
      const res = await fetch(buildApiUrl(endpoint), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: cleanUser }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        games?: GameFormInput[];
        items?: GameFormInput[];
        completionDates?: Record<string, string>;
        activityDates?: Record<string, string>;
        error?: string;
      };
      if (
        !shouldCommitQuickSyncResult(
          requestProfileId,
          activeProfileIdRef.current
        )
      ) {
        return;
      }
      if (!res.ok) {
        throw new Error(data.error || messages.errorToast);
      }
      const importedItems = Array.isArray(data.games)
        ? data.games
        : Array.isArray(data.items)
          ? data.items
          : [];
      const incomingDates =
        data.completionDates && typeof data.completionDates === 'object'
          ? data.completionDates
          : {};
      const incomingActivity =
        data.activityDates && typeof data.activityDates === 'object'
          ? data.activityDates
          : {};
      const datedCount = Object.keys(incomingDates).length;
      if (datedCount > 0) {
        setCompletionDates((prev) => {
          const next = mergeCompletionDates(prev, incomingDates);
          saveCompletionDates(requestProfileId, next);
          return next;
        });
      }
      if (Object.keys(incomingActivity).length > 0) {
        setActivityDates((prev) => {
          const next = mergeCompletionDates(prev, incomingActivity);
          saveActivityDates(requestProfileId, next);
          return next;
        });
      }

      const plan = buildNonDestructiveQuickSyncPlan(
        gamesRef.current,
        importedItems
      );

      if (
        plan.updates.length === 0 &&
        plan.newItems.length === 0 &&
        datedCount === 0 &&
        Object.keys(incomingActivity).length === 0
      ) {
        showToast(messages.upToDate);
      } else {
        for (const u of plan.updates) {
          if (
            !shouldCommitQuickSyncResult(
              requestProfileId,
              activeProfileIdRef.current
            )
          ) {
            return;
          }
          await rawUpdateGame(u.id, u.patch);
        }
        if (plan.newItems.length > 0) {
          if (
            !shouldCommitQuickSyncResult(
              requestProfileId,
              activeProfileIdRef.current
            )
          ) {
            return;
          }
          await importGames(plan.newItems, 'skip');
        }
        if (
          !shouldCommitQuickSyncResult(
            requestProfileId,
            activeProfileIdRef.current
          )
        ) {
          return;
        }
        showToast(
          datedCount > 0
            ? format(messages.malDatesSyncedToast, {
                dated: datedCount,
                updated: plan.updates.length,
                added: plan.newItems.length,
              })
            : format(messages.summaryToast, {
                updated: plan.updates.length,
                added: plan.newItems.length,
              })
        );
      }
      setQuickSyncOpen(false);
    } catch (err) {
      if (
        shouldCommitQuickSyncResult(
          requestProfileId,
          activeProfileIdRef.current
        )
      ) {
        setQuickSyncError(
          err instanceof Error && err.message ? err.message : messages.errorToast
        );
      }
    } finally {
      syncInFlightRef.current = false;
      setQuickSyncBusy(false);
    }
  }, [
    quickSyncUsername,
    quickSyncBusy,
    quickSyncProvider,
    messages.errorToast,
    messages.upToDate,
    messages.malDatesSyncedToast,
    messages.summaryToast,
    setCompletionDates,
    setActivityDates,
    showToast,
    rawUpdateGame,
    importGames,
    format,
  ]);

  return {
    malOAuth,
    quickSyncOpen,
    setQuickSyncOpen,
    quickSyncProvider,
    setQuickSyncProvider,
    quickSyncUsername,
    setQuickSyncUsername,
    quickSyncBusy,
    quickSyncError,
    setQuickSyncError,
    handleRunMalOAuthSync,
    handleConnectMalOAuth,
    handleRunQuickSync,
  };
}


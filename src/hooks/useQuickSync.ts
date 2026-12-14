import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { useMalOAuth } from '@/src/hooks/useMalOAuth';
import { buildApiUrl } from '@/src/lib/api';
import {
  mergeCompletionDates,
  saveCompletionDates,
  type CompletionDateMap,
} from '@/src/lib/completion-dates';
import type { GameFormInput, GameItem } from '@/src/lib/games-logic';
import { buildNonDestructiveQuickSyncPlan } from '@/src/lib/library-features';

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
  showToast: (message: string) => void;
  format: (template: string, values: Record<string, string | number>) => string;
  messages: QuickSyncMessages;
}

export function useQuickSync({
  activeProfileId,
  activeProfileMalUsername,
  games,
  rawUpdateGame,
  importGames,
  setCompletionDates,
  showToast,
  format,
  messages,
}: UseQuickSyncOptions) {
  const malOAuth = useMalOAuth();
  const [quickSyncOpen, setQuickSyncOpen] = useState(false);
  const [quickSyncProvider, setQuickSyncProvider] =
    useState<QuickSyncProvider>('mal');
  const [quickSyncUsername, setQuickSyncUsername] = useState(
    () => activeProfileMalUsername || ''
  );
  const [quickSyncBusy, setQuickSyncBusy] = useState(false);
  const [quickSyncError, setQuickSyncError] = useState<string | null>(null);

  useEffect(() => {
    if (activeProfileMalUsername) {
      setQuickSyncUsername(activeProfileMalUsername);
    }
  }, [activeProfileMalUsername]);

  const handleRunMalOAuthSync = useCallback(async () => {
    if (quickSyncBusy) return;
    setQuickSyncBusy(true);
    setQuickSyncError(null);
    try {
      const result = await malOAuth.syncAuthenticatedList();
      if (Object.keys(result.completionDates).length > 0) {
        setCompletionDates((prev) => {
          const next = mergeCompletionDates(prev, result.completionDates);
          saveCompletionDates(activeProfileId, next);
          return next;
        });
      }
      const plan = buildNonDestructiveQuickSyncPlan(games, result.games);
      for (const u of plan.updates) {
        await rawUpdateGame(u.id, u.patch);
      }
      if (plan.newItems.length > 0) {
        await importGames(plan.newItems, 'skip');
      }
      showToast(
        format(messages.malDatesSyncedToast, {
          dated: result.datedCount,
          updated: plan.updates.length,
          added: plan.newItems.length,
        })
      );
      setQuickSyncOpen(false);
    } catch (err) {
      const msg =
        err instanceof Error && err.message ? err.message : messages.errorToast;
      setQuickSyncError(msg);
      showToast(msg);
    } finally {
      setQuickSyncBusy(false);
    }
  }, [
    quickSyncBusy,
    malOAuth,
    activeProfileId,
    games,
    rawUpdateGame,
    importGames,
    setCompletionDates,
    showToast,
    format,
    messages.malDatesSyncedToast,
    messages.errorToast,
  ]);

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
    if (!cleanUser || quickSyncBusy) return;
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
        error?: string;
      };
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
      const datedCount = Object.keys(incomingDates).length;
      if (datedCount > 0) {
        setCompletionDates((prev) => {
          const next = mergeCompletionDates(prev, incomingDates);
          saveCompletionDates(activeProfileId, next);
          return next;
        });
      }

      const plan = buildNonDestructiveQuickSyncPlan(games, importedItems);

      if (
        plan.updates.length === 0 &&
        plan.newItems.length === 0 &&
        datedCount === 0
      ) {
        showToast(messages.upToDate);
      } else {
        for (const u of plan.updates) {
          await rawUpdateGame(u.id, u.patch);
        }
        if (plan.newItems.length > 0) {
          await importGames(plan.newItems, 'skip');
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
      setQuickSyncError(
        err instanceof Error && err.message ? err.message : messages.errorToast
      );
    } finally {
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
    activeProfileId,
    games,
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

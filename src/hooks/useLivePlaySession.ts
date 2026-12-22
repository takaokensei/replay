import { useCallback, useRef, useState } from 'react';
import {
  getItemMediaType,
  type GameFormInput,
  type GameItem,
} from '@/src/lib/games-logic';
import {
  buildLoggedGameSession,
  getElapsedSessionMs,
  isLiveSessionForProfile,
  isSessionRunning,
  loadLivePlaySession,
  pausePlaySession,
  resolveLiveSessionTarget,
  resumePlaySession,
  saveLivePlaySession,
  startPlaySession,
  type LivePlaySession,
} from '@/src/lib/session-timer';

interface UseLivePlaySessionOptions {
  activeProfileId: string;
  allGamesById: Map<number, GameItem>;
  isPt: boolean;
  defaultSessionNote: string;
  updateGame: (id: number, patch: Partial<GameFormInput>) => Promise<GameItem | null | void>;
  showToast: (message: string) => void;
  dismissToast: () => void;
}

/**
 * Isolated controller hook for the floating Live Play Session timer.
 * Uses O(1) lookup by game ID, scopes visibility/mutations to the active profile,
 * and guards session completion against double-submits and persistence failures.
 */
export function useLivePlaySession({
  activeProfileId,
  allGamesById,
  isPt,
  defaultSessionNote,
  updateGame,
  showToast,
  dismissToast,
}: UseLivePlaySessionOptions) {
  const [storedSession, setStoredSession] = useState<LivePlaySession | null>(() =>
    loadLivePlaySession()
  );
  const finishingRef = useRef(false);

  const liveSession = isLiveSessionForProfile(storedSession, activeProfileId)
    ? storedSession
    : null;

  const handleStartPlaySession = useCallback(
    (game: GameItem) => {
      if (getItemMediaType(game) !== 'game') return;
      if (liveSession && liveSession.gameId === game.id) {
        if (!isSessionRunning(liveSession)) {
          const resumed = resumePlaySession(liveSession);
          setStoredSession(resumed);
          saveLivePlaySession(resumed);
        }
        return;
      }
      const started = startPlaySession(game, activeProfileId);
      setStoredSession(started);
      saveLivePlaySession(started);
      dismissToast();
    },
    [activeProfileId, dismissToast, liveSession]
  );

  const handleToggleLiveSessionPause = useCallback(() => {
    setStoredSession((prev) => {
      if (!isLiveSessionForProfile(prev, activeProfileId)) return prev;
      const next = isSessionRunning(prev)
        ? pausePlaySession(prev)
        : resumePlaySession(prev);
      saveLivePlaySession(next);
      return next;
    });
  }, [activeProfileId]);

  const handleDiscardLiveSession = useCallback(() => {
    if (!isLiveSessionForProfile(storedSession, activeProfileId)) return;
    setStoredSession(null);
    saveLivePlaySession(null);
    showToast(isPt ? 'Sessão descartada.' : 'Play session discarded.');
  }, [activeProfileId, isPt, showToast, storedSession]);

  const handleFinishLiveSession = useCallback(
    async (options: { hours: number; note: string }) => {
      if (finishingRef.current) return;
      const target = resolveLiveSessionTarget(
        storedSession,
        activeProfileId,
        allGamesById
      );
      if (!target.ok) {
        if (target.reason === 'game-not-found') {
          showToast(
            isPt
              ? 'Não foi possível salvar: este jogo não está mais na biblioteca.'
              : 'Could not log session: this game is no longer in your library.'
          );
        }
        return;
      }

      const activeSession = storedSession!;
      const elapsedMs = getElapsedSessionMs(activeSession);
      const { session: loggedSession, addedWholeHours } = buildLoggedGameSession({
        elapsedMs,
        overrideHours: options.hours,
        note: options.note,
        defaultNote: defaultSessionNote,
      });

      const existingSessions = Array.isArray(target.game.sessions)
        ? target.game.sessions
        : [];
      const nextTotalHours =
        addedWholeHours > 0
          ? Math.min(99999, Math.round(target.game.hoursPlayed + addedWholeHours))
          : target.game.hoursPlayed;

      finishingRef.current = true;
      try {
        await updateGame(target.game.id, {
          sessions: [loggedSession, ...existingSessions],
          hoursPlayed: nextTotalHours,
        });
      } catch {
        showToast(
          isPt
            ? 'Não foi possível salvar a sessão. Tente novamente.'
            : 'Failed to save play session. Please try again.'
        );
        return;
      } finally {
        finishingRef.current = false;
      }

      const loggedTitle = activeSession.gameTitle;
      setStoredSession(null);
      saveLivePlaySession(null);
      showToast(
        isPt
          ? `Sessão registrada no Diário de ${loggedTitle} (${loggedSession.hours} h).`
          : `Logged ${loggedSession.hours} h session for ${loggedTitle}.`
      );
    },
    [
      activeProfileId,
      allGamesById,
      defaultSessionNote,
      isPt,
      showToast,
      storedSession,
      updateGame,
    ]
  );

  return {
    liveSession,
    handleStartPlaySession,
    handleToggleLiveSessionPause,
    handleDiscardLiveSession,
    handleFinishLiveSession,
  };
}

import { useCallback, useState } from 'react';
import {
  getItemMediaType,
  type GameFormInput,
  type GameItem,
} from '@/src/lib/games-logic';
import {
  buildLoggedGameSession,
  getElapsedSessionMs,
  isSessionRunning,
  loadLivePlaySession,
  pausePlaySession,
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
 * Uses O(1) lookup by game ID and keeps session lifecycle state decoupled from the main shell.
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
  const [liveSession, setLiveSession] = useState<LivePlaySession | null>(() =>
    loadLivePlaySession()
  );

  const handleStartPlaySession = useCallback(
    (game: GameItem) => {
      if (getItemMediaType(game) !== 'game') return;
      if (liveSession && liveSession.gameId === game.id) {
        if (!isSessionRunning(liveSession)) {
          const resumed = resumePlaySession(liveSession);
          setLiveSession(resumed);
          saveLivePlaySession(resumed);
        }
        return;
      }
      const started = startPlaySession(game, activeProfileId);
      setLiveSession(started);
      saveLivePlaySession(started);
      dismissToast();
    },
    [activeProfileId, dismissToast, liveSession]
  );

  const handleToggleLiveSessionPause = useCallback(() => {
    setLiveSession((prev) => {
      if (!prev) return null;
      const next = isSessionRunning(prev)
        ? pausePlaySession(prev)
        : resumePlaySession(prev);
      saveLivePlaySession(next);
      return next;
    });
  }, []);

  const handleDiscardLiveSession = useCallback(() => {
    setLiveSession(null);
    saveLivePlaySession(null);
    showToast(isPt ? 'Sessão descartada.' : 'Play session discarded.');
  }, [isPt, showToast]);

  const handleFinishLiveSession = useCallback(
    async (options: { hours: number; note: string }) => {
      if (!liveSession) return;
      const targetGame = allGamesById.get(liveSession.gameId) ?? null;
      const elapsedMs = getElapsedSessionMs(liveSession);
      const { session: loggedSession, addedWholeHours } = buildLoggedGameSession({
        elapsedMs,
        overrideHours: options.hours,
        note: options.note,
        defaultNote: defaultSessionNote,
      });

      if (targetGame) {
        const existingSessions = Array.isArray(targetGame.sessions)
          ? targetGame.sessions
          : [];
        const nextTotalHours =
          addedWholeHours > 0
            ? Math.min(99999, Math.round(targetGame.hoursPlayed + addedWholeHours))
            : targetGame.hoursPlayed;
        await updateGame(targetGame.id, {
          sessions: [loggedSession, ...existingSessions],
          hoursPlayed: nextTotalHours,
        });
      }

      const loggedTitle = liveSession.gameTitle;
      setLiveSession(null);
      saveLivePlaySession(null);
      showToast(
        isPt
          ? `Sessão registrada no Diário de ${loggedTitle} (${loggedSession.hours} h).`
          : `Logged ${loggedSession.hours} h session for ${loggedTitle}.`
      );
    },
    [
      allGamesById,
      defaultSessionNote,
      isPt,
      liveSession,
      showToast,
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

import type { GameItem, GameSession } from './games-logic.ts';

export interface LivePlaySession {
  gameId: number;
  gameTitle: string;
  coverUrl: string | null;
  accentTone?: string;
  profileId: string;
  /** Epoch ms when the session originally started */
  startedAtMs: number;
  /** Accumulated active milliseconds prior to the current running span */
  accumulatedMs: number;
  /** Epoch ms when the current running span began, or null if paused */
  resumedAtMs: number | null;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const LIVE_SESSION_STORAGE_KEY = 'replay.live-session.v1';

const MAX_SESSION_MS = 24 * 60 * 60 * 1000; // Cap runaway forgotten sessions at 24h

export function startPlaySession(
  game: Pick<GameItem, 'id' | 'title' | 'coverUrl'> & { accentTone?: string },
  profileId: string,
  nowMs: number = Date.now()
): LivePlaySession {
  return {
    gameId: game.id,
    gameTitle: game.title.trim() || 'Untitled',
    coverUrl: game.coverUrl ?? null,
    accentTone: game.accentTone,
    profileId,
    startedAtMs: nowMs,
    accumulatedMs: 0,
    resumedAtMs: nowMs,
  };
}

export function isSessionRunning(session: LivePlaySession | null): boolean {
  return Boolean(session && session.resumedAtMs !== null);
}

export function isLiveSessionForProfile(
  session: LivePlaySession | null,
  activeProfileId: string
): session is LivePlaySession {
  return Boolean(
    session &&
      activeProfileId &&
      session.profileId === activeProfileId
  );
}

export type LiveSessionTargetResolution =
  | { ok: true; game: GameItem }
  | { ok: false; reason: 'no-session' | 'profile-mismatch' | 'game-not-found' };

/**
 * Resolves the target game for finishing a live play session while enforcing
 * strict profile ownership so switching profiles can never overwrite another
 * profile's game or silently discard a session for a missing game.
 */
export function resolveLiveSessionTarget(
  session: LivePlaySession | null,
  activeProfileId: string,
  gamesById: ReadonlyMap<number, GameItem>
): LiveSessionTargetResolution {
  if (!session) {
    return { ok: false, reason: 'no-session' };
  }
  if (!isLiveSessionForProfile(session, activeProfileId)) {
    return { ok: false, reason: 'profile-mismatch' };
  }
  const game = gamesById.get(session.gameId);
  if (!game) {
    return { ok: false, reason: 'game-not-found' };
  }
  return { ok: true, game };
}

export function getElapsedSessionMs(
  session: LivePlaySession | null,
  nowMs: number = Date.now()
): number {
  if (!session) return 0;
  const activeSpan =
    session.resumedAtMs !== null ? Math.max(0, nowMs - session.resumedAtMs) : 0;
  const total = Math.max(0, session.accumulatedMs) + activeSpan;
  return Math.min(MAX_SESSION_MS, total);
}

export function pausePlaySession(
  session: LivePlaySession,
  nowMs: number = Date.now()
): LivePlaySession {
  if (session.resumedAtMs === null) return session;
  return {
    ...session,
    accumulatedMs: getElapsedSessionMs(session, nowMs),
    resumedAtMs: null,
  };
}

export function resumePlaySession(
  session: LivePlaySession,
  nowMs: number = Date.now()
): LivePlaySession {
  if (session.resumedAtMs !== null) return session;
  return {
    ...session,
    resumedAtMs: nowMs,
  };
}

/**
 * Formats elapsed milliseconds as crisp tabular clock text:
 * - Under 1 hour: "MM:SS" (e.g. "04:18")
 * - 1 hour or more: "H:MM:SS" (e.g. "1:24:09")
 */
export function formatSessionClock(elapsedMs: number): string {
  const safeSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

/**
 * Converts elapsed milliseconds into clean 0.1-hour increments for the Play Diary.
 * Returns at least 0.1h once at least 1 second has elapsed (so short test/quick
 * sessions still log cleanly), capped at 24.0h.
 */
export function computeSessionLogHours(elapsedMs: number): number {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return 0;
  const rawHours = Math.min(24, elapsedMs / 3_600_000);
  const rounded = Math.round(rawHours * 10) / 10;
  return Math.max(0.1, rounded);
}

export function buildLoggedGameSession(params: {
  elapsedMs: number;
  overrideHours?: number | null;
  note?: string;
  defaultNote: string;
  nowMs?: number;
}): { session: GameSession; addedWholeHours: number } {
  const nowMs = params.nowMs ?? Date.now();
  const hours =
    typeof params.overrideHours === 'number' &&
    Number.isFinite(params.overrideHours) &&
    params.overrideHours >= 0
      ? Math.min(200, Math.round(params.overrideHours * 10) / 10)
      : computeSessionLogHours(params.elapsedMs);

  const cleanedNote = (params.note ?? '').trim();
  const session: GameSession = {
    id: `s-${nowMs}`,
    date: new Date(nowMs).toISOString(),
    hours,
    note: cleanedNote || params.defaultNote,
  };

  return {
    session,
    addedWholeHours: hours >= 0.5 ? Math.round(hours) : 0,
  };
}

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadLivePlaySession(
  storage?: StorageLike | null
): LivePlaySession | null {
  const store = resolveStorage(storage);
  if (!store) return null;
  try {
    const raw = store.getItem(LIVE_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LivePlaySession>;
    if (
      typeof parsed?.gameId !== 'number' ||
      !Number.isFinite(parsed.gameId) ||
      typeof parsed.gameTitle !== 'string' ||
      typeof parsed.profileId !== 'string' ||
      typeof parsed.startedAtMs !== 'number' ||
      typeof parsed.accumulatedMs !== 'number'
    ) {
      return null;
    }
    return {
      gameId: parsed.gameId,
      gameTitle: parsed.gameTitle,
      coverUrl: typeof parsed.coverUrl === 'string' ? parsed.coverUrl : null,
      accentTone:
        typeof parsed.accentTone === 'string' ? parsed.accentTone : undefined,
      profileId: parsed.profileId,
      startedAtMs: parsed.startedAtMs,
      accumulatedMs: Math.max(0, parsed.accumulatedMs),
      resumedAtMs:
        typeof parsed.resumedAtMs === 'number' &&
        Number.isFinite(parsed.resumedAtMs)
          ? parsed.resumedAtMs
          : null,
    };
  } catch {
    return null;
  }
}

export function saveLivePlaySession(
  session: LivePlaySession | null,
  storage?: StorageLike | null
): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    if (!session) {
      store.removeItem(LIVE_SESSION_STORAGE_KEY);
    } else {
      store.setItem(LIVE_SESSION_STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

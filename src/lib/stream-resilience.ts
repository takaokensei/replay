/**
 * Streaming playback resilience utilities:
 * 1. Screen Wake Lock controller (keeps display awake while watching episodes,
 *    automatically re-acquiring on tab visibility return and guarding against async races).
 * 2. Pure online/offline mid-stream recovery decision engine.
 */

export interface WakeLockSentinelLike {
  released?: boolean;
  release: () => Promise<void> | void;
  addEventListener?: (type: 'release', listener: () => void) => void;
  removeEventListener?: (type: 'release', listener: () => void) => void;
}

export interface WakeLockNavigatorLike {
  wakeLock?: {
    request: (type: 'screen') => Promise<WakeLockSentinelLike>;
  };
}

export interface WakeLockController {
  acquire: () => Promise<boolean>;
  release: () => Promise<void>;
  handleVisibilityChange: (visibilityState: string) => Promise<boolean>;
  isActive: () => boolean;
}

/**
 * Race-safe Screen Wake Lock manager for video playback.
 * Handles unsupported browsers, battery-saver rejections, visibility transitions,
 * and release-before-resolve races cleanly without leaking sentinels.
 */
export function createWakeLockController(
  nav: WakeLockNavigatorLike | null | undefined
): WakeLockController {
  let sentinel: WakeLockSentinelLike | null = null;
  let desiredActive = false;
  let requestGeneration = 0;

  let onRelease: (() => void) | null = null;

  const acquire = async (): Promise<boolean> => {
    desiredActive = true;
    if (!nav?.wakeLock || typeof nav.wakeLock.request !== 'function') {
      return false;
    }
    if (sentinel && !sentinel.released) {
      return true;
    }

    const gen = ++requestGeneration;
    try {
      const acquired = await nav.wakeLock.request('screen');
      // If release() was called while request() was in flight, release immediately!
      if (!desiredActive || gen !== requestGeneration) {
        try {
          await acquired.release();
        } catch {
          // Ignore release failures on already-released sentinel
        }
        return false;
      }
      if (sentinel && onRelease) sentinel.removeEventListener?.('release', onRelease);
      sentinel = acquired;
      onRelease = () => {
        // A previous lock can dispatch release after the tab becomes visible again.
        if (sentinel !== acquired) return;
        sentinel = null;
        onRelease = null;
      };
      acquired.addEventListener?.('release', onRelease);
      return true;
    } catch {
      // Battery saver / hidden tab / unsupported policy: degrade silently
      return false;
    }
  };

  const release = async (): Promise<void> => {
    desiredActive = false;
    requestGeneration += 1;
    const current = sentinel;
    sentinel = null;
    if (!current) return;
    if (onRelease) current.removeEventListener?.('release', onRelease);
    onRelease = null;
    try {
      if (!current.released) {
        await current.release();
      }
    } catch {
      // Ignore release errors
    }
  };

  const handleVisibilityChange = async (visibilityState: string): Promise<boolean> => {
    if (visibilityState === 'visible' && desiredActive && (!sentinel || sentinel.released)) {
      return acquire();
    }
    return false;
  };

  return {
    acquire,
    release,
    handleVisibilityChange,
    isActive: () => Boolean(sentinel && !sentinel.released),
  };
}

export interface OnlineRecoveryInput {
  isOpen: boolean;
  episodeSource: 'drive' | 'local';
  playbackMode: 'direct' | 'transcode' | 'cloud';
  useHlsTranscode: boolean;
  hasHlsInstance: boolean;
  hasStreamError: boolean;
  isBuffering: boolean;
  wasOfflineDuringPlayback: boolean;
}

export type OnlineRecoveryAction = 'hls-reload' | 'stream-reload' | 'noop';

/**
 * Decides the safest non-disruptive recovery action when network connectivity
 * returns mid-episode.
 */
export function decideOnlineRecoveryAction(
  input: OnlineRecoveryInput
): OnlineRecoveryAction {
  if (!input.isOpen || input.episodeSource !== 'drive' || input.playbackMode === 'cloud') {
    return 'noop';
  }
  const needsRecovery =
    input.hasStreamError || input.isBuffering || input.wasOfflineDuringPlayback;
  if (!needsRecovery) {
    return 'noop';
  }
  if (input.useHlsTranscode && input.hasHlsInstance && !input.hasStreamError) {
    return 'hls-reload';
  }
  return 'stream-reload';
}

export interface NextEpisodePrefetchInput {
  open: boolean;
  hasAccessToken: boolean;
  nextEpisodeSource?: 'drive' | 'local' | null;
  nextEpisodeDriveFileId?: string | null;
  currentTime: number;
  duration: number;
  thresholdRatio?: number;
}

/**
 * Pure boolean gate for predictive next-episode prefetching.
 * Keeping this as a derived boolean prevents React effects from re-running and
 * aborting in-flight prefetches on every `timeupdate` tick once past 80%.
 */
export function shouldTriggerNextEpisodePrefetch(
  input: NextEpisodePrefetchInput
): boolean {
  if (
    !input.open ||
    !input.hasAccessToken ||
    input.nextEpisodeSource !== 'drive' ||
    !input.nextEpisodeDriveFileId?.trim()
  ) {
    return false;
  }
  if (
    !Number.isFinite(input.duration) ||
    !Number.isFinite(input.currentTime) ||
    input.duration <= 60 ||
    input.currentTime <= 0
  ) {
    return false;
  }
  const threshold =
    typeof input.thresholdRatio === 'number' &&
    Number.isFinite(input.thresholdRatio) &&
    input.thresholdRatio > 0 &&
    input.thresholdRatio <= 1
      ? input.thresholdRatio
      : 0.8;
  return input.currentTime / input.duration >= threshold;
}

export interface MediaSessionPositionSnapshot {
  isPlaying: boolean;
  duration: number;
  playbackRate: number;
  position: number;
  syncedAtMs: number;
}

/**
 * Clamps a playback timestamp safely into [0, duration] for Media Session APIs.
 */
export function clampMediaSessionPosition(
  position: number,
  duration: number
): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  if (!Number.isFinite(position) || position <= 0) return 0;
  return Math.min(duration, position);
}

/**
 * Avoids calling navigator.mediaSession.setPositionState() on every `timeupdate`
 * tick during steady playback (browsers interpolate position from playbackRate),
 * while immediately syncing on state/rate/duration changes, seeks, or drift.
 */
export function shouldSyncMediaSessionPosition(
  prev: MediaSessionPositionSnapshot | null,
  next: MediaSessionPositionSnapshot,
  maxDriftSeconds = 5
): boolean {
  if (
    !Number.isFinite(next.duration) ||
    next.duration <= 0 ||
    !Number.isFinite(next.position) ||
    !Number.isFinite(next.playbackRate) ||
    next.playbackRate <= 0
  ) {
    return false;
  }
  if (!prev) return true;
  if (prev.isPlaying !== next.isPlaying) return true;
  if (Math.abs(prev.duration - next.duration) > 0.5) return true;
  if (Math.abs(prev.playbackRate - next.playbackRate) > 0.01) return true;

  const clampedNext = clampMediaSessionPosition(next.position, next.duration);
  const clampedPrev = clampMediaSessionPosition(prev.position, prev.duration);
  const elapsedSec = Math.max(0, (next.syncedAtMs - prev.syncedAtMs) / 1000);
  const expectedPos = prev.isPlaying
    ? clampMediaSessionPosition(
        clampedPrev + elapsedSec * prev.playbackRate,
        next.duration
      )
    : clampedPrev;

  return Math.abs(clampedNext - expectedPos) >= maxDriftSeconds;
}

export interface PlaybackTimeCommitInput {
  osdVisible: boolean;
  isScrubbing: boolean;
  prevCommittedSeconds: number;
  nextSeconds: number;
}

/**
 * Throttles full-player React state commits driven by HTML5 `<video onTimeUpdate>` (~4Hz):
 * - When the OSD is visible or user is scrubbing, commits at smooth ~4-5Hz granularity
 *   (>= 0.2s or integer-second change) so the scrubber bar and clock stay crisp.
 * - When the OSD is hidden (98% of watching time), commits only on integer-second changes
 *   or jumps (>= 1s), cutting hidden-OSD full-player React re-renders by ~75% while keeping
 *   Skip Intro/Outro, Up Next, 80% next-episode prefetch, and subtitle translation triggers exact.
 */
export function shouldCommitPlaybackTimeUpdate(
  input: PlaybackTimeCommitInput
): boolean {
  if (!Number.isFinite(input.nextSeconds)) return false;
  if (!Number.isFinite(input.prevCommittedSeconds)) return true;
  const delta = Math.abs(input.nextSeconds - input.prevCommittedSeconds);
  const secondChanged =
    Math.floor(input.nextSeconds) !== Math.floor(input.prevCommittedSeconds);
  if (input.osdVisible || input.isScrubbing) {
    return delta >= 0.2 || secondChanged;
  }
  return delta >= 1 || secondChanged;
}

/**
 * Suppresses redundant sub-pixel scrubber hover state commits during high-frequency
 * pointermove events while preserving instant response on scrubbing or track endpoints.
 */
export function shouldCommitScrubHoverUpdate(
  prevPercent: number | null,
  nextPercent: number,
  isScrubbing: boolean,
  minStepPercent = 0.08
): boolean {
  if (!Number.isFinite(nextPercent)) return false;
  if (isScrubbing || prevPercent === null || !Number.isFinite(prevPercent)) {
    return true;
  }
  if (nextPercent <= 0 || nextPercent >= 100) {
    return prevPercent !== nextPercent;
  }
  return Math.abs(nextPercent - prevPercent) >= minStepPercent;
}

export interface PlaybackResumeSnapshot {
  episodeKey: string;
  currentTime: number;
  duration: number;
  ended: boolean;
}

/**
 * Produces a normalized playback snapshot after seeks, restarts, or timeupdate ticks
 * so closing the player or switching episodes immediately after a seek/restart never
 * overwrites saved progress with a stale pre-seek timestamp.
 */
export function createPlaybackSnapshot(
  prev: PlaybackResumeSnapshot,
  patch: {
    episodeKey?: string;
    currentTime: number;
    duration?: number;
    ended?: boolean;
  }
): PlaybackResumeSnapshot {
  const nextEpisodeKey = patch.episodeKey ?? prev.episodeKey;
  const candidateDuration =
    typeof patch.duration === 'number' &&
    Number.isFinite(patch.duration) &&
    patch.duration > 0
      ? patch.duration
      : prev.duration;
  const safeDuration =
    Number.isFinite(candidateDuration) && candidateDuration > 0
      ? candidateDuration
      : 0;
  const rawTime =
    Number.isFinite(patch.currentTime) && patch.currentTime > 0
      ? patch.currentTime
      : 0;
  const clampedTime =
    safeDuration > 0 ? Math.min(safeDuration, rawTime) : rawTime;

  return {
    episodeKey: nextEpisodeKey,
    currentTime: clampedTime,
    duration: safeDuration,
    ended: patch.ended ?? false,
  };
}

/**
 * Returns true only when a snapshot holds a valid non-ended playback timestamp
 * worth persisting to resume storage.
 */
export function shouldFlushEpisodeResume(
  snapshot: PlaybackResumeSnapshot | null | undefined
): boolean {
  if (!snapshot) return false;
  if (!snapshot.episodeKey || snapshot.ended) return false;
  return Number.isFinite(snapshot.currentTime) && snapshot.currentTime > 0;
}





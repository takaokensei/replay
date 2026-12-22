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

  const clearSentinel = () => {
    sentinel = null;
  };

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
      sentinel = acquired;
      acquired.addEventListener?.('release', clearSentinel);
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
    current.removeEventListener?.('release', clearSentinel);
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

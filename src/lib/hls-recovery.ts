/**
 * Pure QoE-driven HLS playback configuration, zero-reset resume position resolver,
 * and non-destructive fatal error / stall recovery state machine.
 */

export const INTENTIONAL_SEEK_GRACE_MS = 35_000;
export const HLS_STALL_NUDGE_MS = 8_500;
export const HLS_STALL_COMPAT_MS = 16_500;
export const HLS_STALL_PILL_MS = 20_000;

export interface IntentionalSeekRecord {
  targetSeconds: number;
  atMs: number;
}

export interface SafeResumePositionInput {
  lastIntentionalSeek: IntentionalSeekRecord | null;
  latestCurrentTime: number;
  videoCurrentTime?: number | null;
  fallbackStart?: number | null;
  duration?: number | null;
  nowMs?: number;
}

/**
 * Guarantees recovery, audio switches, stall escalation, and fallback transitions
 * NEVER snap an episode back to 0:00 when the user has an active playback cursor
 * or a recent in-flight timeline seek.
 */
export function resolveSafeResumePosition({
  lastIntentionalSeek,
  latestCurrentTime,
  videoCurrentTime = null,
  fallbackStart = null,
  duration = null,
  nowMs = Date.now(),
}: SafeResumePositionInput): number {
  const clamp = (value: number): number => {
    const safe = Number.isFinite(value) && value > 0 ? value : 0;
    if (typeof duration === 'number' && Number.isFinite(duration) && duration > 0) {
      return Math.min(Math.max(0, duration - 0.5), safe);
    }
    return safe;
  };

  const validVideoTime =
    typeof videoCurrentTime === 'number' &&
    Number.isFinite(videoCurrentTime) &&
    videoCurrentTime > 0
      ? videoCurrentTime
      : 0;
  const validLatestTime =
    Number.isFinite(latestCurrentTime) && latestCurrentTime > 0
      ? latestCurrentTime
      : 0;
  const validFallback =
    typeof fallbackStart === 'number' &&
    Number.isFinite(fallbackStart) &&
    fallbackStart > 0
      ? fallbackStart
      : 0;

  if (
    lastIntentionalSeek &&
    Number.isFinite(lastIntentionalSeek.targetSeconds) &&
    lastIntentionalSeek.targetSeconds >= 0 &&
    nowMs - lastIntentionalSeek.atMs <= INTENTIONAL_SEEK_GRACE_MS
  ) {
    const target = lastIntentionalSeek.targetSeconds;
    // Respect explicit seek to start (0:00 / Home / Restart)
    if (target < 0.5) {
      return 0;
    }
    // If playback already landed near/past the requested seek target, preserve live progression
    const liveTime = Math.max(validVideoTime, validLatestTime);
    if (liveTime >= Math.max(0, target - 4) && liveTime <= target + 90) {
      return clamp(liveTime);
    }
    // Otherwise the player stalled/unmounted before the seek landed -> pin exact seek target
    return clamp(target);
  }

  if (validVideoTime > 0.5) {
    return clamp(validVideoTime);
  }
  if (validLatestTime > 0.5) {
    return clamp(validLatestTime);
  }
  if (validFallback > 0.5) {
    return clamp(validFallback);
  }
  return 0;
}

export const RAPID_SEEK_CHAIN_WINDOW_MS = 1_200;

export interface SeekByBaseTimeInput {
  videoCurrentTime: number | null;
  isVideoSeeking?: boolean;
  latestCurrentTime: number;
  lastIntentionalSeek: IntentionalSeekRecord | null;
  nowMs?: number;
}

/**
 * Resolves the starting timestamp for relative `seekBy` (+/-10s) taps so rapid
 * multi-taps while `<video>` is still fetching a cold HLS segment (`video.seeking`
 * or before `video.currentTime` reflects the pending target) accumulate cleanly
 * (+10s -> +20s -> +30s) instead of collapsing back onto the pre-seek cursor.
 */
export function resolveSeekByBaseTime({
  videoCurrentTime,
  isVideoSeeking = false,
  latestCurrentTime,
  lastIntentionalSeek,
  nowMs = Date.now(),
}: SeekByBaseTimeInput): number {
  const validVideoTime =
    typeof videoCurrentTime === 'number' &&
    Number.isFinite(videoCurrentTime) &&
    videoCurrentTime >= 0
      ? videoCurrentTime
      : null;
  const fallbackBase =
    validVideoTime !== null
      ? validVideoTime
      : Number.isFinite(latestCurrentTime) && latestCurrentTime >= 0
        ? latestCurrentTime
        : 0;

  if (
    lastIntentionalSeek &&
    Number.isFinite(lastIntentionalSeek.targetSeconds) &&
    lastIntentionalSeek.targetSeconds >= 0 &&
    nowMs - lastIntentionalSeek.atMs >= 0 &&
    nowMs - lastIntentionalSeek.atMs <= RAPID_SEEK_CHAIN_WINDOW_MS
  ) {
    const target = lastIntentionalSeek.targetSeconds;
    const videoHasNotLanded =
      isVideoSeeking ||
      validVideoTime === null ||
      Math.abs(validVideoTime - target) > 1.5;
    if (videoHasNotLanded) {
      return target;
    }
  }

  return fallbackBase;
}

export type HlsFatalRecoveryDecision =
  | { action: 'recover-media'; swapAudioCodec: boolean }
  | { action: 'restart-load'; delayMs: number }
  | { action: 'escalate-compat' }
  | { action: 'fallback-fmp4' }
  | { action: 'fallback-cloud' };

export interface HlsFatalErrorInput {
  errorType: 'networkError' | 'mediaError' | 'other';
  details?: string;
  responseCode?: number;
  mediaRecoveryCount: number;
  networkRetryCount: number;
  compatMode: boolean;
}

const TRANSIENT_SEEK_BACKOFF_MS = [350, 750, 1400, 2200] as const;
const GENERIC_NETWORK_BACKOFF_MS = [500, 1200] as const;
const MANIFEST_RETRY_BACKOFF_MS = 800;

/**
 * Classifies fatal `hls.js` errors into graduated, non-destructive recovery steps
 * (retry superseded 503/502 segment loads at the exact cursor -> media recovery ->
 * 720p compat HLS -> legacy fMP4 -> cloud fallback).
 *
 * Non-retryable capability/auth errors (`501`, `401`, `403`, `404`) and manifest probe
 * failures fail fast without escalating to `?compat=1` or spawning retry storms.
 */
export function decideHlsFatalErrorRecovery({
  errorType,
  details = '',
  responseCode,
  mediaRecoveryCount,
  networkRetryCount,
  compatMode,
}: HlsFatalErrorInput): HlsFatalRecoveryDecision {
  if (errorType === 'mediaError') {
    if (mediaRecoveryCount === 0) {
      return { action: 'recover-media', swapAudioCodec: false };
    }
    if (mediaRecoveryCount === 1) {
      return { action: 'recover-media', swapAudioCodec: true };
    }
    return compatMode ? { action: 'fallback-fmp4' } : { action: 'escalate-compat' };
  }

  if (errorType === 'networkError') {
    // 501 (transcoding unavailable on server) or 401/403/404 must never retry or loop
    if (
      responseCode === 501 ||
      responseCode === 401 ||
      responseCode === 403 ||
      responseCode === 404
    ) {
      return { action: 'fallback-cloud' };
    }

    const isManifestFailure =
      details === 'manifestLoadError' ||
      details === 'manifestLoadTimeOut' ||
      details === 'manifestParsingError' ||
      details === 'levelLoadError' ||
      details === 'levelLoadTimeOut';

    if (isManifestFailure) {
      // Manifest failures are caused by duration probing, not x264 encoding profile:
      // never escalate to ?compat=1 and retry at most once on transient 503/504/timeout.
      const isRetryableManifestTransient =
        responseCode === 503 ||
        responseCode === 504 ||
        details === 'manifestLoadTimeOut' ||
        details === 'levelLoadTimeOut';
      if (isRetryableManifestTransient && networkRetryCount < 1) {
        return {
          action: 'restart-load',
          delayMs: MANIFEST_RETRY_BACKOFF_MS,
        };
      }
      return { action: 'fallback-fmp4' };
    }

    const isTransientSeekOrSegmentError =
      responseCode === 503 ||
      responseCode === 502 ||
      responseCode === 504 ||
      details === 'fragLoadError' ||
      details === 'fragLoadTimeOut';

    if (isTransientSeekOrSegmentError) {
      if (networkRetryCount < TRANSIENT_SEEK_BACKOFF_MS.length) {
        return {
          action: 'restart-load',
          delayMs: TRANSIENT_SEEK_BACKOFF_MS[networkRetryCount],
        };
      }
    } else if (networkRetryCount < GENERIC_NETWORK_BACKOFF_MS.length) {
      return {
        action: 'restart-load',
        delayMs: GENERIC_NETWORK_BACKOFF_MS[networkRetryCount],
      };
    }

    return compatMode ? { action: 'fallback-fmp4' } : { action: 'escalate-compat' };
  }

  return compatMode ? { action: 'fallback-fmp4' } : { action: 'escalate-compat' };
}

/**
 * Builds QoE-tuned `hls.js` configuration following streaming research best practices:
 * - Tolerates minor PTS discontinuities (`maxBufferHole: 0.65`, `nudgeOffset: 0.15`)
 * - Enables `highBufferWatchdogPeriod` to recover frozen MSE playheads automatically
 * - Retries transient on-demand FFmpeg segment waits (`503`/`502`) cleanly before escalating
 */
export function buildHlsPlayerConfig(startPosition: number) {
  const safeStart =
    Number.isFinite(startPosition) && startPosition > 0.5 ? startPosition : -1;
  return {
    enableWorker: true,
    lowLatencyMode: false,
    backBufferLength: 150,
    maxBufferLength: 36,
    maxMaxBufferLength: 90,
    maxBufferSize: 120 * 1000 * 1000,
    maxBufferHole: 0.65,
    highBufferWatchdogPeriod: 2,
    nudgeOffset: 0.15,
    nudgeMaxRetry: 8,
    startPosition: safeStart,
    fragLoadingTimeOut: 28_000,
    fragLoadingMaxRetry: 5,
    fragLoadingRetryDelay: 600,
    fragLoadingMaxRetryTimeout: 5000,
    manifestLoadingTimeOut: 16_000,
    manifestLoadingMaxRetry: 1,
    levelLoadingTimeOut: 16_000,
    startFragPrefetch: true,
  };
}

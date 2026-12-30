import { useEffect, useRef, type Dispatch, type RefObject, type SetStateAction } from 'react';
import type { HlsInstanceLike } from '@/src/lib/hls-loader';
import {
  clampMediaSessionPosition,
  createWakeLockController,
  decideOnlineRecoveryAction,
  shouldSyncMediaSessionPosition,
  type MediaSessionPositionSnapshot,
  type WakeLockNavigatorLike,
} from '@/src/lib/stream-resilience';

export interface UseCinemaPlatformIntegrationOptions {
  open: boolean;
  locale: string;
  activeEpisodeId: string | null;
  activeEpisodeName: string | null;
  episodeSource: 'drive' | 'local';
  animeTitle: string;
  coverUrl?: string | null;
  episodeHeadline: string;
  isPlaying: boolean;
  duration: number;
  currentTime: number;
  effectivePlaybackRate: number;
  seekIntervalSeconds: number;
  hasNextEpisode: boolean;
  hasPreviousEpisode: boolean;
  playbackMode: 'direct' | 'transcode' | 'cloud';
  useHlsTranscode: boolean;
  hasStreamError: boolean;
  isBuffering: boolean;
  videoRef: RefObject<HTMLVideoElement | null>;
  hlsInstanceRef: RefObject<HlsInstanceLike | null>;
  onSeekBy: (deltaSeconds: number) => void;
  onSeekToTime: (seconds: number) => void;
  onPlayNext: () => void;
  onPlayPrevious: () => void;
  onSetFallbackNotice: Dispatch<SetStateAction<string | null>>;
  onRecoverStreamReload: (resumeAt: number) => void;
}

/**
 * Integrates Cinema Player with browser/OS playback platform services:
 * 1. Media Session API metadata, hardware media keys, and drift-aware position sync
 * 2. Screen Wake Lock API (keeps displays awake while watching)
 * 3. Mid-stream offline/online network resilience with leak-safe notice cleanup
 */
export function useCinemaPlatformIntegration(
  options: UseCinemaPlatformIntegrationOptions
): void {
  const {
    open,
    locale,
    activeEpisodeId,
    activeEpisodeName,
    episodeSource,
    animeTitle,
    coverUrl,
    episodeHeadline,
    isPlaying,
    duration,
    currentTime,
    effectivePlaybackRate,
    seekIntervalSeconds,
    hasNextEpisode,
    hasPreviousEpisode,
    playbackMode,
    useHlsTranscode,
    hasStreamError,
    isBuffering,
    videoRef,
    hlsInstanceRef,
    onSeekBy,
    onSeekToTime,
    onPlayNext,
    onPlayPrevious,
    onSetFallbackNotice,
    onRecoverStreamReload,
  } = options;

  // Ref-backed action handlers so Media Session metadata is never torn down on callback identity changes
  const handlersRef = useRef({
    seekIntervalSeconds,
    onSeekBy,
    onSeekToTime,
    onPlayNext,
    onPlayPrevious,
    onSetFallbackNotice,
    onRecoverStreamReload,
  });
  handlersRef.current = {
    seekIntervalSeconds,
    onSeekBy,
    onSeekToTime,
    onPlayNext,
    onPlayPrevious,
    onSetFallbackNotice,
    onRecoverStreamReload,
  };

  const lastPositionSyncRef = useRef<MediaSessionPositionSnapshot | null>(null);
  const lastPlaybackStateRef = useRef<'playing' | 'paused' | null>(null);

  // 1. System Now Playing / Media Session API metadata & hardware media keys
  useEffect(() => {
    lastPositionSyncRef.current = null;
    lastPlaybackStateRef.current = null;

    if (
      !open ||
      !activeEpisodeName ||
      typeof navigator === 'undefined' ||
      !('mediaSession' in navigator)
    ) {
      return;
    }

    const ms = navigator.mediaSession;
    try {
      if (typeof MediaMetadata !== 'undefined') {
        ms.metadata = new MediaMetadata({
          title: episodeHeadline || activeEpisodeName,
          artist: animeTitle,
          album: 'REPLAY',
          artwork: coverUrl ? [{ src: coverUrl }] : [],
        });
      }
      ms.setActionHandler('play', () => {
        void videoRef.current?.play().catch(() => {});
      });
      ms.setActionHandler('pause', () => {
        videoRef.current?.pause();
      });
      ms.setActionHandler('seekbackward', () => {
        handlersRef.current.onSeekBy(-handlersRef.current.seekIntervalSeconds);
      });
      ms.setActionHandler('seekforward', () => {
        handlersRef.current.onSeekBy(handlersRef.current.seekIntervalSeconds);
      });
      ms.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') {
          handlersRef.current.onSeekToTime(details.seekTime);
        }
      });
      ms.setActionHandler(
        'nexttrack',
        hasNextEpisode ? () => handlersRef.current.onPlayNext() : null
      );
      ms.setActionHandler(
        'previoustrack',
        hasPreviousEpisode ? () => handlersRef.current.onPlayPrevious() : null
      );
    } catch {
      // Ignore browsers with partial MediaSession support
    }

    return () => {
      lastPositionSyncRef.current = null;
      lastPlaybackStateRef.current = null;
      try {
        ms.metadata = null;
        ms.setActionHandler('play', null);
        ms.setActionHandler('pause', null);
        ms.setActionHandler('seekbackward', null);
        ms.setActionHandler('seekforward', null);
        ms.setActionHandler('seekto', null);
        ms.setActionHandler('nexttrack', null);
        ms.setActionHandler('previoustrack', null);
      } catch {
        // Ignore cleanup failures
      }
    };
  }, [
    open,
    activeEpisodeId,
    activeEpisodeName,
    animeTitle,
    coverUrl,
    episodeHeadline,
    hasNextEpisode,
    hasPreviousEpisode,
    videoRef,
  ]);

  // 2. Drift-aware Media Session playbackState & position sync (avoids per-frame setPositionState churn)
  useEffect(() => {
    if (!open || typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }
    const ms = navigator.mediaSession;
    const nextPlaybackState = isPlaying ? 'playing' : 'paused';
    try {
      if (lastPlaybackStateRef.current !== nextPlaybackState) {
        ms.playbackState = nextPlaybackState;
        lastPlaybackStateRef.current = nextPlaybackState;
      }
      if (typeof ms.setPositionState === 'function') {
        const snapshot: MediaSessionPositionSnapshot = {
          isPlaying,
          duration,
          playbackRate: effectivePlaybackRate,
          position: clampMediaSessionPosition(currentTime, duration),
          syncedAtMs: Date.now(),
        };
        if (shouldSyncMediaSessionPosition(lastPositionSyncRef.current, snapshot)) {
          ms.setPositionState({
            duration: snapshot.duration,
            playbackRate: snapshot.playbackRate,
            position: snapshot.position,
          });
          lastPositionSyncRef.current = snapshot;
        }
      }
    } catch {
      // Ignore invalid position state errors
    }
  }, [open, isPlaying, duration, currentTime, effectivePlaybackRate]);

  // 3. Screen Wake Lock API: keep display awake while actively watching
  useEffect(() => {
    if (!open || !isPlaying || typeof navigator === 'undefined') return;
    const ctrl = createWakeLockController(
      navigator as unknown as WakeLockNavigatorLike
    );
    void ctrl.acquire();

    const onVisibilityChange = () => {
      if (typeof document !== 'undefined') {
        void ctrl.handleVisibilityChange(document.visibilityState);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      void ctrl.release();
    };
  }, [open, isPlaying]);

  // 4. Mid-stream network resilience: calm notice on offline drop + automatic recovery on online return
  const wasOfflineDuringStreamRef = useRef(false);
  const onlineNoticeTimerRef = useRef<number | null>(null);
  const streamRecoverySnapshotRef = useRef({
    episodeSource,
    playbackMode,
    useHlsTranscode,
    hasStreamError,
    isBuffering,
    currentTime,
  });
  streamRecoverySnapshotRef.current = {
    episodeSource,
    playbackMode,
    useHlsTranscode,
    hasStreamError,
    isBuffering,
    currentTime,
  };

  useEffect(() => {
    if (!open) {
      wasOfflineDuringStreamRef.current = false;
      if (onlineNoticeTimerRef.current !== null) {
        window.clearTimeout(onlineNoticeTimerRef.current);
        onlineNoticeTimerRef.current = null;
      }
      return;
    }

    const onOffline = () => {
      const snap = streamRecoverySnapshotRef.current;
      if (snap.episodeSource !== 'drive' || snap.playbackMode === 'cloud') return;
      wasOfflineDuringStreamRef.current = true;
      handlersRef.current.onSetFallbackNotice(
        locale === 'en'
          ? 'Connection lost — waiting to reconnect…'
          : locale === 'ja'
            ? '接続が切れました — 再接続を待機中…'
            : 'Conexão perdida — aguardando reconectar…'
      );
    };

    const onOnline = () => {
      const snap = streamRecoverySnapshotRef.current;
      const action = decideOnlineRecoveryAction({
        isOpen: true,
        episodeSource: snap.episodeSource,
        playbackMode: snap.playbackMode,
        useHlsTranscode: snap.useHlsTranscode,
        hasHlsInstance: Boolean(hlsInstanceRef.current),
        hasStreamError: snap.hasStreamError,
        isBuffering: snap.isBuffering,
        wasOfflineDuringPlayback: wasOfflineDuringStreamRef.current,
      });
      wasOfflineDuringStreamRef.current = false;
      if (action === 'noop') return;

      handlersRef.current.onSetFallbackNotice(
        locale === 'en'
          ? 'Connection restored — resuming playback…'
          : locale === 'ja'
            ? '再接続しました — 再生を再開します…'
            : 'Conexão restaurada — retomando reprodução…'
      );
      if (onlineNoticeTimerRef.current !== null) {
        window.clearTimeout(onlineNoticeTimerRef.current);
      }
      onlineNoticeTimerRef.current = window.setTimeout(() => {
        onlineNoticeTimerRef.current = null;
        handlersRef.current.onSetFallbackNotice((prev) =>
          prev &&
          (prev.includes('Conexão') ||
            prev.includes('Connection') ||
            prev.includes('再接続'))
            ? null
            : prev
        );
      }, 3200);

      if (action === 'hls-reload' && hlsInstanceRef.current) {
        hlsInstanceRef.current.startLoad();
        void videoRef.current?.play().catch(() => {});
        return;
      }

      if (action === 'stream-reload') {
        handlersRef.current.onRecoverStreamReload(Math.max(0, snap.currentTime));
      }
    };

    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      if (onlineNoticeTimerRef.current !== null) {
        window.clearTimeout(onlineNoticeTimerRef.current);
        onlineNoticeTimerRef.current = null;
      }
    };
  }, [open, locale, hlsInstanceRef, videoRef]);
}

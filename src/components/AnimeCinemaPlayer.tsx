import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  Cloud,
  X,
  Bookmark,
  EyeOff,
  FastForward,
  Gauge,
  Keyboard,
  Languages,
  ListVideo,
  Loader2,
  RefreshCw,
  Settings,
  SkipBack,
  SkipForward,
  Subtitles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useI18n } from '@/src/hooks/useI18n';
import { interpolate } from '@/src/lib/i18n';
import {
  GoogleDriveAuthExpiredError,
  MediaCapacityError,
  buildDrivePreviewUrl,
  fetchDriveSubtitleText,
  probeDriveMediaInfo,
  requestDriveStreamSession,
  type DriveAudioTrack,
  type DriveStreamSession,
  type DriveSubtitleTrack,
  type GoogleDriveItem,
} from '@/src/lib/google-drive';
import {
  clearEpisodeResume,
  formatMediaTrackLabel,
  loadAllEpisodeResumes,
  loadEpisodeResume,
  loadEpisodeSubtitleOffset,
  loadPlayerPreferences,
  saveEpisodeResume,
  saveEpisodeSubtitleOffset,
  savePlayerPreferences,
  type EpisodeResumeEntry,
  type SeekIntervalSeconds,
  type SubtitleBottomPosition,
  type SubtitleFontFamily,
  type SubtitleFontSize,
  type SubtitleTextColor,
  type SubtitleVisualStyle,
  type VideoFitMode,
} from '@/src/lib/player-prefs';
import { matchSidecarSubtitlesForEpisode } from '@/src/lib/drive-indexer';
import { buildApiUrl } from '@/src/lib/api';
import { resolveSubtitleMatchTokens } from '@/src/lib/onboarding';
import { useCinemaChapters } from '@/src/hooks/useCinemaChapters';
import { useCinemaKeyboardShortcuts } from '@/src/hooks/useCinemaKeyboardShortcuts';
import { useCinemaPlatformIntegration } from '@/src/hooks/useCinemaPlatformIntegration';
import { useCinemaSubtitleTranslation } from '@/src/hooks/useCinemaSubtitleTranslation';
import {
  buildHlsPlaylistUrl,
  buildTranscodeStreamUrl,
  clampVolume,
  computeBufferedTimelineRange,
  computeNumberKeySeekTarget,
  computeSeekTarget,
  computeTimelinePercent,
  computeTimelineSliderKeyAction,
  computeVideoStageBounds,
  extractBufferedRanges,
  planPlayback,
  findBufferedLocalSeekTarget,
  formatCleanEpisodeTitle,
  formatEndsAtClock,
  formatRemainingTime,
  formatVideoTime,

  shouldShowSkipIntro,
  shouldShowUpNext,
  stepPlaybackSpeed,
  type PlaybackSpeed,
} from '@/src/lib/player-utils';
import {
  getVisibleFocusableElements,
  resolveRestoreFocusTarget,
} from '@/src/lib/focus-trap';
import { formatCinemaLiveAnnouncement } from '@/src/lib/cinema-a11y';
import {
  createPlaybackSnapshot,
  shouldCommitPlaybackTimeUpdate,
  shouldCommitScrubHoverUpdate,
  shouldFlushEpisodeResume,
  shouldTriggerNextEpisodePrefetch,
} from '@/src/lib/stream-resilience';
import {
  buildHlsPlayerConfig,
  decideHlsFatalErrorRecovery,
  HLS_STALL_COMPAT_MS,
  HLS_STALL_NUDGE_MS,
  HLS_STALL_PILL_MS,
  resolveSafeResumePosition,
  resolveSeekByBaseTime,
  type IntentionalSeekRecord,
} from '@/src/lib/hls-recovery';
import {
  canPlayNativeHls,
  isMseHlsCapable,
  loadHlsConstructor,
  type HlsInstanceLike,
} from '@/src/lib/hls-loader';
import {
  findActiveSubtitleCues,
  getSubtitleCueListSignature,
  mergeSubtitleCueLists,
  decodeSubtitleBytes,
  parseSubtitlesToCues,
  partitionActiveSubtitleCues,
  pickSubtitleOption,
  sliceCompleteSubtitleChunk,
  validateExternalSubtitleFile,
  type SubtitleCue,
} from '@/src/lib/subtitles';
import {
  computeSnapToDialogueOffset,
  computeSubtitleAutoSyncOffset,
  extractAudioVoiceActivityFromFloat32,
  selectAutoSyncAnalysisWindow,
  type SubtitleAutoSyncResult,
} from '@/src/lib/subtitle-autosync';
import { APPLE_EASE, APPLE_SPRING_SNAPPY } from '@/src/lib/motion';
import { cn } from '@/src/lib/utils';
import {
  ApplePauseGlyph,
  ApplePlayGlyph,
  SeekBackwardIcon,
  SeekForwardIcon,
} from '@/src/components/CinemaIcons';
import {
  isVerifiedChapter,
  type AppleCaptionPreset,
  type CinemaChapter,
  type RawContainerChapter,
} from '@/src/lib/cinema-pro';
import { CinemaChaptersMenu } from '@/src/components/CinemaChaptersMenu';
import { CinemaEpisodesDrawer } from '@/src/components/CinemaEpisodesDrawer';
import { CinemaScrubberPreview } from '@/src/components/CinemaScrubberPreview';
import {
  CinemaSettingsMenu,
  type CinemaSubtitleOption,
  type SettingsMenuView,
} from '@/src/components/CinemaSettingsMenu';
import { CinemaShortcutsSheet } from '@/src/components/CinemaShortcutsSheet';
import {
  CinemaUpNextCard,
} from '@/src/components/CinemaStageOverlays';
import { CinemaSubtitleStage } from '@/src/components/CinemaSubtitleStage';
import { CinemaTopBar } from '@/src/components/CinemaTopBar';

export interface CinemaEpisodeItem {
  id: string;
  name: string;
  source: 'drive' | 'local';
  driveFileId?: string;
  localUrl?: string;
  mimeType?: string;
  sizeBytes: number | null;
  episodeNumber: number | null;
  thumbnailUrl?: string | null;
  /** Official episode title fetched from MyAnimeList/Jikan when available */
  officialTitle?: string | null;
  /** Optional synthetic preview metadata used for deterministic stage verification */
  previewDurationSeconds?: number;
  previewInitialSeconds?: number;
  previewSubtitleLine?: string;
}

interface AnimeCinemaPlayerProps {
  open: boolean;
  onClose: () => void;
  onChooseLocal?: () => void;
  animeTitle: string;
  malId?: number | null;
  coverUrl?: string | null;
  episodes: CinemaEpisodeItem[];
  activeEpisode: CinemaEpisodeItem | null;
  onSelectEpisode: (episode: CinemaEpisodeItem) => void;
  driveAccessToken: string | null;
  sidecarSubtitles?: GoogleDriveItem[];
  profileId?: string;
  episodesWatched: number;
  totalEpisodes: number | null;
  onMarkEpisodeWatched: (episodeNumber: number) => Promise<void> | void;
  onDriveAuthExpired?: () => void;
  /** Allows launching directly into OSD Cinema mode or Google Drive integrated player */
  initialPlaybackMode?: 'auto' | 'osd' | 'cloud';
}

const OSD_HIDE_DELAY_MS = 2800;
// A resting pointer or keyboard focus delays hiding, but never blocks it.
const OSD_HIDE_POINTER_OVER_MS = 5000;
const OSD_HIDE_KEYBOARD_FOCUS_MS = 8000;
const DOUBLE_CLICK_GRACE_MS = 220;
const PROBE_RETRY_DELAYS_MS = [2500, 16_000];
const BUFFERING_GRACE_MS = 350;
const TRANSCODE_SEEK_DEBOUNCE_MS = 150;
const FREEZE_FRAME_MAX_MS = 4500;
const STALL_WATCHDOG_AUTO_MS = HLS_STALL_COMPAT_MS;
const STALL_RECOVERY_PILL_MS = HLS_STALL_PILL_MS;
const EMPTY_SUBTITLE_CUES: SubtitleCue[] = [];

function getEpisodeResumeKey(
  episode: CinemaEpisodeItem | null,
  animeTitle: string
): string {
  if (!episode) return '';
  if (episode.source === 'drive' && episode.driveFileId) {
    return `drive:${episode.driveFileId}`;
  }
  return `local:${animeTitle}:${episode.name}`;
}

export function AnimeCinemaPlayer({
  open,
  onClose,
  onChooseLocal,
  animeTitle,
  malId = null,
  coverUrl,
  episodes,
  activeEpisode,
  onSelectEpisode,
  driveAccessToken,
  sidecarSubtitles = [],
  profileId,
  episodesWatched,
  totalEpisodes,
  onMarkEpisodeWatched,
  onDriveAuthExpired,
  initialPlaybackMode = 'auto',
}: AnimeCinemaPlayerProps) {
  const { t, locale } = useI18n();
  const prefersReducedMotion = Boolean(useReducedMotion());

  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const timelineRef = useRef<HTMLDivElement | null>(null);
  const subtitleInputRef = useRef<HTMLInputElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const resumeBannerTimerRef = useRef<number | null>(null);
  const seekBurstTimerRef = useRef<number | null>(null);
  const holdSpeedTimerRef = useRef<number | null>(null);
  const bufferingGraceTimerRef = useRef<number | null>(null);
  const freezeFrameTimerRef = useRef<number | null>(null);
  const stallNudgeTimerRef = useRef<number | null>(null);
  const stallWatchdogTimerRef = useRef<number | null>(null);
  const stallPillTimerRef = useRef<number | null>(null);
  const stallAutoRecoverAttemptedRef = useRef(false);
  const lastIntentionalSeekRef = useRef<IntentionalSeekRecord | null>(null);
  const transcodeSeekDebounceRef = useRef<number | null>(null);
  const pendingTranscodeSeekRef = useRef<number | null>(null);
  const resumeAfterColdSeekRef = useRef<boolean | null>(null);
  const autoRetryTimerRef = useRef<number | null>(null);
  const autoRetryCountRef = useRef<number>(0);
  const lastInitEpisodeKeyRef = useRef<string | null>(null);
  const prefetchedNextRef = useRef<{
    fileId: string;
    session: DriveStreamSession;
    createdAt: number;
  } | null>(null);
  const prefetchedNextEpisodeIdRef = useRef<string | null>(null);
  const suppressNextClickRef = useRef(false);
  const lastPointerTypeRef = useRef<string>('mouse');
  const lastMousePosRef = useRef<{ x: number; y: number } | null>(null);
  const pointerOverControlsRef = useRef(false);
  // True only when focus reached a control through the keyboard or a TV remote.
  const focusInsideControlsRef = useRef(false);
  const lastInputRef = useRef<'pointer' | 'keyboard'>('pointer');
  const clickTimerRef = useRef<number | null>(null);

  // Resume & subtitle tracking refs
  // A seek intent is not evidence that a replacement file can be decoded.
  const localFrameReadyRef = useRef(false);
  const pendingResumeRef = useRef<number | null>(null);
  const lastSavedResumePosRef = useRef<number>(0);
  const lastSavedResumeAtRef = useRef<number>(0);
  const latestPlaybackRef = useRef({
    episodeKey: '',
    currentTime: 0,
    duration: 0,
    ended: false,
  });
  const lastActiveSubtitleIdRef = useRef<string | null>(null);

  // Persisted initial preferences (profile-aware)
  const initialPrefs = useMemo(
    () => loadPlayerPreferences(undefined, profileId),
    [profileId]
  );

  // Source & fallback mode
  const [driveSession, setDriveSession] = useState<DriveStreamSession | null>(null);
  const hlsInstanceRef = useRef<HlsInstanceLike | null>(null);
  const hlsStartPositionRef = useRef<number>(0);
  const [remux, setRemux] = useState(false);
  const copyEligible = useRef<boolean | null>(null);
  const [hlsFallbackToFmp4, setHlsFallbackToFmp4] = useState(false);
  const [transcodeOffset, setTranscodeOffset] = useState(0);
  const [transcodeSeekNonce, setTranscodeSeekNonce] = useState(0);
  const [transcodeCompatMode, setTranscodeCompatMode] = useState(false);
  const [transcodeTimingState, setTranscodeTimingState] = useState<{
    src: string;
    actualStartSeconds: number;
  } | null>(null);
  const [loadingStream, setLoadingStream] = useState(false);
  const [playbackMode, setPlaybackMode] = useState<'direct' | 'transcode' | 'cloud'>('direct');
  const playbackModeRef = useRef<'direct' | 'transcode' | 'cloud'>('direct');
  playbackModeRef.current = playbackMode;
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [failure, setFailure] = useState<'local' | 'capacity' | 'network' | 'media'>('media');
  const [streamError, setStreamError] = useState(false);
  const [stallRecoveryVisible, setStallRecoveryVisible] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [skipIntroDismissed, setSkipIntroDismissed] = useState(false);

  // Discovered media tracks & custom Apple Cinema subtitles
  const [audioTracks, setAudioTracks] = useState<DriveAudioTrack[]>([]);
  const [subtitleTracks, setSubtitleTracks] = useState<DriveSubtitleTrack[]>([]);
  const [selectedAudioStream, setSelectedAudioStream] = useState<number | null>(null);
  const [externalSubtitles, setExternalSubtitles] = useState<CinemaSubtitleOption[]>([]);
  const [activeSubtitleId, setActiveSubtitleId] = useState<string | null>(null);
  const [activeSubtitleCues, setActiveSubtitleCues] = useState<SubtitleCue[]>([]);
  const [loadingSubtitles, setLoadingSubtitles] = useState(false);
  const [subtitleLoadError, setSubtitleLoadError] = useState<string | null>(null);
  const [subtitleReloadNonce, setSubtitleReloadNonce] = useState(0);
  const [probeStatus, setProbeStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [probeNonce, setProbeNonce] = useState(0);
  const [subtitleNoticeDismissed, setSubtitleNoticeDismissed] = useState(false);
  const [subtitleOffsetSeconds, setSubtitleOffsetSeconds] = useState(0);
  const [autoSyncBusy, setAutoSyncBusy] = useState(false);
  const [autoSyncStatus, setAutoSyncStatus] = useState<{
    tone: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const autoSyncAbortRef = useRef<AbortController | null>(null);
  const userChoseSubtitleRef = useRef(false);
  const subtitleHasFullOriginRef = useRef(true);
  const subtitleFullCompleteRef = useRef(false);
  const seekCatchupControllerRef = useRef<AbortController | null>(null);
  const lastSeekCatchupBucketRef = useRef(-1);
  const seekCatchupPrevTimeRef = useRef(0);
  const activeSubtitleCuesRef = useRef<SubtitleCue[]>([]);

  // Playback state + persisted preferences
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedRange, setBufferedRange] = useState<{
    startPercent: number;
    endPercent: number;
  }>({ startPercent: 0, endPercent: 0 });
  const [seekFreezeFrame, setSeekFreezeFrame] = useState<string | null>(null);
  const [volume, setVolume] = useState(initialPrefs.volume);
  const [isMuted, setIsMuted] = useState(initialPrefs.muted);
  const [playbackRate, setPlaybackRate] = useState<PlaybackSpeed>(initialPrefs.playbackRate);
  const [holdSpeedActive, setHoldSpeedActive] = useState(false);
  const [autoplayNext, setAutoplayNext] = useState(initialPrefs.autoplayNext);
  const [seekIntervalSeconds, setSeekIntervalSeconds] = useState<SeekIntervalSeconds>(
    initialPrefs.seekIntervalSeconds
  );
  const [subtitleSize, setSubtitleSize] = useState<SubtitleFontSize>(
    initialPrefs.subtitleSize
  );
  const [subtitleStyle, setSubtitleStyle] = useState<SubtitleVisualStyle>(
    initialPrefs.subtitleStyle
  );
  const [subtitleFontFamily, setSubtitleFontFamily] = useState<SubtitleFontFamily>(
    initialPrefs.subtitleFontFamily
  );
  const [subtitleColor, setSubtitleColor] = useState<SubtitleTextColor>(
    initialPrefs.subtitleColor
  );
  const [subtitleBottomPosition, setSubtitleBottomPosition] =
    useState<SubtitleBottomPosition>(initialPrefs.subtitleBottomPosition);
  const [videoFitMode, setVideoFitMode] = useState<VideoFitMode>(
    initialPrefs.videoFitMode
  );
  const [audioAssistedTranslation, setAudioAssistedTranslation] = useState<boolean>(
    initialPrefs.audioAssistedSubtitleTranslation
  );
  const [showRemaining, setShowRemaining] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const latestPrefs = loadPlayerPreferences(undefined, profileId);
    setAudioAssistedTranslation(latestPrefs.audioAssistedSubtitleTranslation);
  }, [open, profileId]);

  // Track viewport & intrinsic video aspect ratio so OSD hugs the actual rendered picture on 21:9/32:9 ultrawide displays
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>(() =>
    typeof window !== 'undefined'
      ? { width: window.innerWidth, height: window.innerHeight }
      : { width: 1280, height: 720 }
  );
  const [videoIntrinsicSize, setVideoIntrinsicSize] = useState<{
    width: number;
    height: number;
  }>({ width: 0, height: 0 });

  useEffect(() => {
    if (!open) return;
    const node = stageRef.current;
    if (!node) return;
    const syncSize = () => {
      const rect = node.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize((prev) =>
          Math.abs(prev.width - rect.width) < 1 && Math.abs(prev.height - rect.height) < 1
            ? prev
            : { width: rect.width, height: rect.height }
        );
      }
    };
    syncSize();
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncSize) : null;
    observer?.observe(node);
    window.addEventListener('resize', syncSize);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', syncSize);
    };
  }, [open]);

  const videoStageBounds = useMemo(
    () =>
      computeVideoStageBounds(
        stageSize.width,
        stageSize.height,
        videoIntrinsicSize.width,
        videoIntrinsicSize.height,
        videoFitMode
      ),
    [stageSize.width, stageSize.height, videoIntrinsicSize.width, videoIntrinsicSize.height, videoFitMode]
  );

  // Sync preferences when profile switches or preferences dialog updated them before player opened
  useEffect(() => {
    if (!open) return;
    const fresh = loadPlayerPreferences(undefined, profileId);
    setVolume(fresh.volume);
    setIsMuted(fresh.muted);
    setPlaybackRate(fresh.playbackRate);
    setAutoplayNext(fresh.autoplayNext);
    setSeekIntervalSeconds(fresh.seekIntervalSeconds);
    setSubtitleSize(fresh.subtitleSize);
    setSubtitleStyle(fresh.subtitleStyle);
    setSubtitleFontFamily(fresh.subtitleFontFamily);
    setSubtitleColor(fresh.subtitleColor);
    setSubtitleBottomPosition(fresh.subtitleBottomPosition);
    setVideoFitMode(fresh.videoFitMode);
  }, [open, profileId]);

  // OSD interaction state
  const [osdVisible, setOsdVisible] = useState(true);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [hoverPercent, setHoverPercent] = useState(0);
  const [episodesOpen, setEpisodesOpen] = useState(false);
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const [probedChapters, setProbedChapters] = useState<RawContainerChapter[]>([]);
  const [resumeSnapshot, setResumeSnapshot] = useState<Record<string, EpisodeResumeEntry>>({});
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsView, setSettingsView] = useState<SettingsMenuView>('root');
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const lastOverlayTriggerRef = useRef<HTMLElement | null>(null);
  const prevOverlayRef = useRef<'settings' | 'chapters' | 'episodes' | 'shortcuts' | null>(null);

  const activeCinemaOverlay: 'settings' | 'chapters' | 'episodes' | 'shortcuts' | null =
    shortcutsOpen
      ? 'shortcuts'
      : episodesOpen
        ? 'episodes'
        : chaptersOpen
          ? 'chapters'
          : settingsOpen
            ? 'settings'
            : null;

  // Capture trigger focus when any Cinema popover/drawer opens or switches and restore focus cleanly on close
  useEffect(() => {
    if (!open) {
      prevOverlayRef.current = null;
      lastOverlayTriggerRef.current = null;
      return;
    }
    const prev = prevOverlayRef.current;
    if (activeCinemaOverlay === prev) return;
    prevOverlayRef.current = activeCinemaOverlay;

    if (activeCinemaOverlay !== null) {
      const triggerTestIdMap = {
        settings: 'cinema-settings-button',
        chapters: 'cinema-chapters-button',
        episodes: 'cinema-episodes-button',
        shortcuts: 'cinema-shortcuts-button',
      } as const;
      const activeEl =
        typeof document !== 'undefined'
          ? (document.activeElement as HTMLElement | null)
          : null;
      const ownTrigger = containerRef.current?.querySelector<HTMLElement>(
        `[data-testid="${triggerTestIdMap[activeCinemaOverlay]}"]`,
      ) ?? null;
      const activeTestId = activeEl?.getAttribute?.('data-testid') ?? null;
      const isOtherOverlayTrigger =
        activeTestId !== null &&
        Object.values(triggerTestIdMap).includes(activeTestId as (typeof triggerTestIdMap)[keyof typeof triggerTestIdMap]) &&
        activeTestId !== triggerTestIdMap[activeCinemaOverlay];

      if (isOtherOverlayTrigger && ownTrigger) {
        lastOverlayTriggerRef.current = ownTrigger;
      } else if (prev === null || (activeEl && !activeEl.closest('[role="dialog"]'))) {
        lastOverlayTriggerRef.current = activeEl;
      } else if (ownTrigger) {
        lastOverlayTriggerRef.current = ownTrigger;
      }
      return;
    }

    const trigger = lastOverlayTriggerRef.current;
    lastOverlayTriggerRef.current = null;
    const raf = window.requestAnimationFrame(() => {
      const target = resolveRestoreFocusTarget(trigger, containerRef.current);
      target?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [activeCinemaOverlay, open]);

  const [hudFeedback, setHudFeedback] = useState<{
    label: string;
    kind?: 'volume' | 'muted' | 'speed' | 'subtitles' | 'hide' | 'info';
    meterPercent?: number;
  } | null>(null);
  const [seekBurst, setSeekBurst] = useState<{ side: 'left' | 'right'; totalDelta: number } | null>(
    null
  );
  const [resumedBannerSeconds, setResumedBannerSeconds] = useState<number | null>(null);
  const [upNextDismissed, setUpNextDismissed] = useState(false);
  const [autoPlayCountdown, setAutoPlayCountdown] = useState<number | null>(null);

  const scheduleBufferingIndicator = useCallback((immediate = false) => {
    if (bufferingGraceTimerRef.current !== null) {
      window.clearTimeout(bufferingGraceTimerRef.current);
      bufferingGraceTimerRef.current = null;
    }
    if (immediate) {
      setIsBuffering(true);
      return;
    }
    bufferingGraceTimerRef.current = window.setTimeout(() => {
      bufferingGraceTimerRef.current = null;
      setIsBuffering(true);
    }, BUFFERING_GRACE_MS);
  }, []);

  const clearBufferingIndicator = useCallback(() => {
    if (bufferingGraceTimerRef.current !== null) {
      window.clearTimeout(bufferingGraceTimerRef.current);
      bufferingGraceTimerRef.current = null;
    }
    setIsBuffering(false);
  }, []);

  const episodeResumeKey = useMemo(
    () => getEpisodeResumeKey(activeEpisode, animeTitle),
    [activeEpisode, animeTitle]
  );

  const activeIndex = useMemo(() => {
    if (!activeEpisode) return -1;
    return episodes.findIndex((item) => item.id === activeEpisode.id);
  }, [episodes, activeEpisode]);

  const previousEpisode = useMemo(() => {
    if (activeIndex <= 0) return null;
    return episodes[activeIndex - 1];
  }, [episodes, activeIndex]);

  const nextEpisode = useMemo(() => {
    if (activeIndex < 0 || activeIndex + 1 >= episodes.length) return null;
    return episodes[activeIndex + 1];
  }, [episodes, activeIndex]);

  const markableEpisodeNumber = useMemo(() => {
    if (activeEpisode?.episodeNumber && activeEpisode.episodeNumber > 0) {
      return activeEpisode.episodeNumber;
    }
    const candidate = episodesWatched + 1;
    if (totalEpisodes && candidate > totalEpisodes) return totalEpisodes;
    return candidate;
  }, [activeEpisode?.episodeNumber, episodesWatched, totalEpisodes]);

  const isCurrentEpisodeWatched =
    activeEpisode?.episodeNumber !== null &&
    activeEpisode?.episodeNumber !== undefined &&
    activeEpisode.episodeNumber <= episodesWatched;

  const canUsePiP =
    typeof document !== 'undefined' &&
    'pictureInPictureEnabled' in document &&
    Boolean(document.pictureInPictureEnabled);

  const matchedDriveSidecars = useMemo<CinemaSubtitleOption[]>(() => {
    if (!activeEpisode || sidecarSubtitles.length === 0) return [];
    const matched = matchSidecarSubtitlesForEpisode(
      { name: activeEpisode.name, episodeNumber: activeEpisode.episodeNumber },
      sidecarSubtitles
    );
    return matched.map((file) => {
      const clean = file.name.replace(/\.(vtt|srt|ass|ssa)$/i, '');
      return {
        id: `sidecar-${file.id}`,
        label: `${clean} (Drive)`,
        url: '',
        source: 'sidecar',
        driveFileId: file.id,
        language: /\b(pt-?br|por|pt)\b/i.test(file.name)
          ? 'por'
          : /\b(en|eng)\b/i.test(file.name)
            ? 'eng'
            : null,
      };
    });
  }, [activeEpisode, sidecarSubtitles]);

  const subtitleOptions = useMemo<CinemaSubtitleOption[]>(() => {
    const embedded: CinemaSubtitleOption[] = [];
    if (driveSession?.subtitleBaseUrl) {
      subtitleTracks
        .filter((track) => track.isTextBased)
        .forEach((track, idx) => {
          const codec = (track.codec ?? '').toLowerCase();
          const formatParam = codec === 'ass' || codec === 'ssa' ? '?format=ass' : '';
          embedded.push({
            id: `embedded-${track.streamIndex}`,
            label:
              track.isForced && !/forced|for[cç]ad/i.test(track.title ?? '')
                ? `${formatMediaTrackLabel(track, idx)} · ${t.cinemaPlayer.subtitleForced}`
                : formatMediaTrackLabel(track, idx),
            isForced: track.isForced,
            isDefault: track.isDefault,
            url: `${driveSession.subtitleBaseUrl}/${track.streamIndex}${formatParam}`,
            source: 'embedded',
            language: track.language,
          });
        });
    }
    return [...matchedDriveSidecars, ...embedded, ...externalSubtitles];
  }, [
    driveSession?.subtitleBaseUrl,
    externalSubtitles,
    matchedDriveSidecars,
    subtitleTracks,
    t.cinemaPlayer.subtitleForced,
  ]);

  const hasBitmapOnlySubtitles = useMemo(
    () =>
      subtitleTracks.length > 0 &&
      subtitleTracks.every((track) => !track.isTextBased),
    [subtitleTracks]
  );

  const activeSubtitleOption = useMemo(
    () => subtitleOptions.find((opt) => opt.id === activeSubtitleId) ?? null,
    [activeSubtitleId, subtitleOptions]
  );

  activeSubtitleCuesRef.current = activeSubtitleCues;

  const {
    liveTranslateEnabled,
    liveTranslateBusy,
    liveTranslateError,
    liveTranslatePairLabel,
    liveTranslateStatusText,
    displaySubtitleCues,
    liveTranslateCurrentTimeRef,
    toggleLiveTranslate,
    handleRetryLiveTranslate,
    resetTranslatedCues,
    syncTranslatedCuesForMergedList,
  } = useCinemaSubtitleTranslation({
    open,
    animeTitle,
    malId,
    episodeResumeKey,
    activeSubtitleId,
    activeSubtitleOption,
    activeSubtitleCues,
    activeSubtitleCuesRef,
    currentTime,
    loadingSubtitles,
    locale,
    profileId,
    driveStreamTicket: driveSession?.ticket ?? null,
    activeAudioStreamIndex: selectedAudioStream,
    audioAssistedTranslation,
  });

  // Frame-accurate subtitle clock (requestVideoFrameCallback -> rAF fallback) eliminates
  // the ~250ms lag of HTML5 `<video onTimeUpdate>` so rapid dialogue enters and exits on
  // the exact painted video frame, committing React state ONLY when visible cues change.
  const subtitleTranscodeBaseRef = useRef(0);
  const lastSubtitleSigRef = useRef('');
  const [frameSyncedCues, setFrameSyncedCues] = useState<SubtitleCue[] | null>(null);

  // Skip fallback scan completely while rVFC owns frame-accurate active cues
  const fallbackActiveCues = useMemo(
    () =>
      frameSyncedCues !== null || !activeSubtitleOption
        ? EMPTY_SUBTITLE_CUES
        : findActiveSubtitleCues(displaySubtitleCues, currentTime, subtitleOffsetSeconds),
    [
      frameSyncedCues,
      displaySubtitleCues,
      activeSubtitleOption,
      currentTime,
      subtitleOffsetSeconds,
    ]
  );

  useEffect(() => {
    if (
      !open ||
      !isPlaying ||
      isScrubbing ||
      !activeSubtitleOption ||
      displaySubtitleCues.length === 0
    ) {
      lastSubtitleSigRef.current = '';
      setFrameSyncedCues(null);
      return;
    }

    const video = videoRef.current;
    if (!video) {
      lastSubtitleSigRef.current = '';
      setFrameSyncedCues(null);
      return;
    }

    type VideoFrameCallbackMetadata = { mediaTime?: number };
    type VideoWithRvfc = HTMLVideoElement & {
      requestVideoFrameCallback?: (
        cb: (now: number, metadata: VideoFrameCallbackMetadata) => void
      ) => number;
      cancelVideoFrameCallback?: (handle: number) => void;
    };

    const vWithRvfc = video as VideoWithRvfc;
    let cancelled = false;
    let rvfcHandle: number | null = null;
    let rafHandle: number | null = null;

    const commitForVideoTime = (rawMediaTime?: number) => {
      const elTime = video.currentTime;
      const frameTime =
        typeof rawMediaTime === 'number' &&
        Number.isFinite(rawMediaTime) &&
        Math.abs(rawMediaTime - elTime) <= 0.35
          ? rawMediaTime
          : elTime;
      const effectiveTime = subtitleTranscodeBaseRef.current + frameTime;
      const next = findActiveSubtitleCues(
        displaySubtitleCues,
        effectiveTime,
        subtitleOffsetSeconds
      );
      const sig = getSubtitleCueListSignature(next);
      if (sig !== lastSubtitleSigRef.current) {
        lastSubtitleSigRef.current = sig;
        setFrameSyncedCues(next);
      }
    };

    // Sync immediately on mount/cue-list update so live translations appear with zero delay
    commitForVideoTime();

    if (typeof vWithRvfc.requestVideoFrameCallback === 'function') {
      const onVideoFrame = (_now: number, metadata: VideoFrameCallbackMetadata) => {
        if (cancelled) return;
        commitForVideoTime(metadata?.mediaTime);
        rvfcHandle = vWithRvfc.requestVideoFrameCallback!(onVideoFrame);
      };
      rvfcHandle = vWithRvfc.requestVideoFrameCallback(onVideoFrame);
    } else {
      const onAnimationFrame = () => {
        if (cancelled) return;
        commitForVideoTime();
        rafHandle = window.requestAnimationFrame(onAnimationFrame);
      };
      rafHandle = window.requestAnimationFrame(onAnimationFrame);
    }

    return () => {
      cancelled = true;
      if (rvfcHandle !== null && typeof vWithRvfc.cancelVideoFrameCallback === 'function') {
        vWithRvfc.cancelVideoFrameCallback(rvfcHandle);
      }
      if (rafHandle !== null) {
        window.cancelAnimationFrame(rafHandle);
      }
    };
  }, [
    open,
    isPlaying,
    isScrubbing,
    activeSubtitleOption,
    displaySubtitleCues,
    subtitleOffsetSeconds,
  ]);

  const activeCues = frameSyncedCues ?? fallbackActiveCues;
  const partitionedActiveCues = useMemo(
    () => partitionActiveSubtitleCues(activeCues),
    [activeCues]
  );

  const mergeLoadedSubtitleCues = useCallback(
    (incomingCues: SubtitleCue[], options?: { fromZero?: boolean }) => {
      if (incomingCues.length === 0) return;
      const prevCues = activeSubtitleCuesRef.current;
      const mergedCues = mergeSubtitleCueLists(prevCues, incomingCues);

      if (options?.fromZero) {
        subtitleHasFullOriginRef.current = true;
      }

      activeSubtitleCuesRef.current = mergedCues;
      setActiveSubtitleCues(mergedCues);
      setSubtitleLoadError(null);
      setLoadingSubtitles(false);
      syncTranslatedCuesForMergedList(prevCues, mergedCues);
    },
    [syncTranslatedCuesForMergedList]
  );

  const mergeLoadedSubtitleCuesRef = useRef(mergeLoadedSubtitleCues);
  mergeLoadedSubtitleCuesRef.current = mergeLoadedSubtitleCues;

  // Seek-ahead subtitle catch-up: if the user seeks past the latest extracted cue on an
  // embedded MKV before full extraction finishes, immediately pull a playhead window.
  useEffect(() => {
    const prevTime = seekCatchupPrevTimeRef.current;
    seekCatchupPrevTimeRef.current = currentTime;
    const jumpDelta = Math.abs(currentTime - prevTime);

    if (
      open &&
      jumpDelta >= 8 &&
      currentTime >= 25 &&
      activeSubtitleOption?.source === 'embedded' &&
      activeSubtitleOption.url &&
      !subtitleFullCompleteRef.current
    ) {
      const cuesNow = activeSubtitleCuesRef.current;
      const latestEnd = cuesNow.length > 0 ? cuesNow[cuesNow.length - 1].endSeconds : -1;
      const seekBucket = Math.floor(currentTime / 20);
      if (latestEnd < currentTime - 5 && seekBucket !== lastSeekCatchupBucketRef.current) {
        lastSeekCatchupBucketRef.current = seekBucket;
        seekCatchupControllerRef.current?.abort();
        const catchupController = new AbortController();
        seekCatchupControllerRef.current = catchupController;
        const startParam = Math.max(0, Math.floor(currentTime - 15));
        const sep = activeSubtitleOption.url.includes('?') ? '&' : '?';
        const windowUrl = `${activeSubtitleOption.url}${sep}start=${startParam}`;

        void (async () => {
          try {
            const res = await fetch(windowUrl, { signal: catchupController.signal });
            if (!res.ok || catchupController.signal.aborted) return;
            const isFullScope =
              (res.headers.get('X-Subtitle-Scope') ?? '').toLowerCase() === 'full';
            if (!res.body) {
              const text = await res.text();
              if (!catchupController.signal.aborted && text) {
                const parsed = parseSubtitlesToCues(text);
                if (parsed.length > 0) {
                  mergeLoadedSubtitleCuesRef.current(parsed, { fromZero: isFullScope });
                  if (isFullScope) subtitleFullCompleteRef.current = true;
                }
              }
              return;
            }
            const reader = res.body.getReader();
            const decoder = new TextDecoder('utf-8');
            let buf = '';
            let lastParsedAt = 0;
            while (true) {
              const { value, done } = await reader.read();
              if (catchupController.signal.aborted) break;
              if (value) {
                buf += decoder.decode(value, { stream: !done });
                const now = Date.now();
                const throttleMs = activeSubtitleCuesRef.current.length < 25 ? 180 : 450;
                if (done || lastParsedAt === 0 || now - lastParsedAt >= throttleMs) {
                  lastParsedAt = now;
                  const parseable = done ? buf : sliceCompleteSubtitleChunk(buf);
                  const parsed = parseable ? parseSubtitlesToCues(parseable) : [];
                  if (parsed.length > 0) {
                    mergeLoadedSubtitleCuesRef.current(parsed, { fromZero: isFullScope });
                  }
                }
              }
              if (done) {
                buf += decoder.decode();
                const parsed = parseSubtitlesToCues(buf);
                if (parsed.length > 0) {
                  mergeLoadedSubtitleCuesRef.current(parsed, { fromZero: isFullScope });
                  if (isFullScope) subtitleFullCompleteRef.current = true;
                }
                break;
              }
            }
          } catch {
            // Non-fatal background catch-up; full backfill continues uninterrupted
          }
        })();
      }
    }
  }, [activeSubtitleOption, currentTime, open]);

  const episodeHeadline = useMemo(() => {
    if (!activeEpisode) return '';
    const official = activeEpisode.officialTitle?.trim() || '';
    const cleaned =
      official ||
      formatCleanEpisodeTitle(
        activeEpisode.name,
        animeTitle,
        activeEpisode.episodeNumber
      );
    if (activeEpisode.episodeNumber) {
      const epLabel = interpolate(t.animeInsights.episodeTileAria, {
        episode: activeEpisode.episodeNumber,
      });
      return cleaned ? `${epLabel} · ${cleaned}` : epLabel;
    }
    return cleaned || activeEpisode.name;
  }, [activeEpisode, animeTitle, t.animeInsights.episodeTileAria]);

  const persistPrefs = useCallback(
    (patch: Parameters<typeof savePlayerPreferences>[0]) => {
      savePlayerPreferences(patch, undefined, profileId);
    },
    [profileId]
  );

  const showTransientFeedback = useCallback(
    (
      label: string,
      options?: {
        kind?: 'volume' | 'muted' | 'speed' | 'subtitles' | 'hide' | 'info';
        meterPercent?: number;
      }
    ) => {
      setHudFeedback({
        label,
        kind: options?.kind ?? 'info',
        meterPercent: options?.meterPercent,
      });
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
      feedbackTimerRef.current = window.setTimeout(() => {
        setHudFeedback(null);
      }, 950);
    },
    []
  );

  const triggerSeekBurst = useCallback((side: 'left' | 'right', delta: number) => {
    setSeekBurst((prev) =>
      prev && prev.side === side
        ? { side, totalDelta: prev.totalDelta + delta }
        : { side, totalDelta: delta }
    );
    if (seekBurstTimerRef.current !== null) {
      window.clearTimeout(seekBurstTimerRef.current);
    }
    seekBurstTimerRef.current = window.setTimeout(() => {
      setSeekBurst(null);
    }, 750);
  }, []);

  const showResumeBanner = useCallback((seconds: number) => {
    setResumedBannerSeconds(Math.floor(seconds));
    if (resumeBannerTimerRef.current !== null) {
      window.clearTimeout(resumeBannerTimerRef.current);
    }
    resumeBannerTimerRef.current = window.setTimeout(() => {
      setResumedBannerSeconds(null);
    }, 6000);
  }, []);

  const scheduleOsdHide = useCallback(
    (playingNow: boolean) => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      if (
        !playingNow ||
        isScrubbing ||
        episodesOpen ||
        chaptersOpen ||
        settingsOpen ||
        shortcutsOpen ||
        streamError ||
        playbackMode === 'cloud'
      ) {
        return;
      }
      const delay = focusInsideControlsRef.current
        ? OSD_HIDE_KEYBOARD_FOCUS_MS
        : pointerOverControlsRef.current
          ? OSD_HIDE_POINTER_OVER_MS
          : OSD_HIDE_DELAY_MS;
      hideTimerRef.current = window.setTimeout(() => {
        // Never leave focus on an invisible button: Space would trigger it.
        if (document.activeElement?.closest('[data-cinema-control="true"]')) {
          containerRef.current?.focus({ preventScroll: true });
        }
        setOsdVisible(false);
      }, delay);
    },
    [
      chaptersOpen,
      episodesOpen,
      isScrubbing,
      playbackMode,
      settingsOpen,
      shortcutsOpen,
      streamError,
    ]
  );

  const revealOsd = useCallback(() => {
    setOsdVisible(true);
    scheduleOsdHide(isPlaying);
  }, [isPlaying, scheduleOsdHide]);

  const syncLatestPlaybackSnapshot = useCallback(
    (nextTime: number, options?: { duration?: number; ended?: boolean }) => {
      latestPlaybackRef.current = createPlaybackSnapshot(latestPlaybackRef.current, {
        episodeKey: episodeResumeKey,
        currentTime: nextTime,
        duration: options?.duration ?? duration,
        ended: options?.ended ?? false,
      });
    },
    [duration, episodeResumeKey]
  );

  const flushCurrentResume = useCallback(() => {
    const snap = latestPlaybackRef.current;
    if (!shouldFlushEpisodeResume(snap)) return;
    if (snap.episodeKey.startsWith('local:') && !localFrameReadyRef.current) return;
    saveEpisodeResume(snap.episodeKey, snap.currentTime, snap.duration);
  }, []);

  // Flush the latest playback timestamp if the user reloads or closes the browser tab while watching
  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const onPageHide = () => {
      flushCurrentResume();
    };
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [flushCurrentResume, open]);

  // Auto-select best matching subtitle track (sidecar or embedded) when discovered
  useEffect(() => {
    if (!open || userChoseSubtitleRef.current || activeSubtitleId !== null) return;
    if (subtitleOptions.length === 0) return;
    const prefs = loadPlayerPreferences(undefined, profileId);
    if (prefs.preferredSubtitleLang === 'off') return;

    const preferredTokens = resolveSubtitleMatchTokens(
      prefs.preferredSubtitleLang,
      locale
    );
    if (preferredTokens.length === 0) return;

    const chosen = pickSubtitleOption(subtitleOptions, preferredTokens);
    if (chosen) {
      setActiveSubtitleId(chosen.id);
      lastActiveSubtitleIdRef.current = chosen.id;
    }
  }, [activeSubtitleId, locale, open, profileId, subtitleOptions]);

  const handleRetrySubtitles = useCallback(() => {
    setSubtitleNoticeDismissed(false);
    if (probeStatus === 'failed') {
      setProbeNonce((prev) => prev + 1);
      return;
    }
    setSubtitleLoadError(null);
    setSubtitleReloadNonce((prev) => prev + 1);
  }, [probeStatus]);

  // Subtitles the person expects but cannot see. Null when they turned them off.
  const subtitleProblem =
    activeSubtitleId !== null
      ? loadingSubtitles ? null : subtitleLoadError
      : probeStatus === 'failed' &&
          activeEpisode?.source === 'drive' &&
          playbackMode !== 'cloud' &&
          subtitleOptions.length === 0
        ? t.cinemaPlayer.subtitlesUnreadable
        : null;

  useEffect(() => {
    if (!subtitleProblem || subtitleNoticeDismissed) return;
    const timer = window.setTimeout(() => setSubtitleNoticeDismissed(true), 10_000);
    return () => window.clearTimeout(timer);
  }, [subtitleNoticeDismissed, subtitleProblem]);

  // Resilient two-phase subtitle loader (external text, Drive sidecar, or embedded MKV WebVTT):
  // - Never wipes already-loaded cues on transient stream disconnects
  // - Retries transient HTTP 422/429/502/503/504 errors with exponential backoff
  // - When resuming mid-episode (>= 25s) on an embedded MKV, pulls an instant playhead window
  //   (`?start=`) first so captions + live translation start within ~1-2s, then backfills the
  //   full episode from 00:00 and remaps translated cues cleanly without index shift.
  useEffect(() => {
    seekCatchupControllerRef.current?.abort();
    seekCatchupControllerRef.current = null;
    lastSeekCatchupBucketRef.current = -1;

    if (!activeSubtitleOption) {
      subtitleHasFullOriginRef.current = true;
      subtitleFullCompleteRef.current = false;
      activeSubtitleCuesRef.current = [];
      setActiveSubtitleCues([]);
      setSubtitleLoadError(null);
      setLoadingSubtitles(false);
      return;
    }
    if (activeSubtitleOption.rawText !== undefined) {
      const parsed = parseSubtitlesToCues(activeSubtitleOption.rawText);
      subtitleHasFullOriginRef.current = true;
      subtitleFullCompleteRef.current = true;
      activeSubtitleCuesRef.current = parsed;
      setActiveSubtitleCues(parsed);
      setSubtitleLoadError(null);
      setLoadingSubtitles(false);
      return;
    }

    const controller = new AbortController();
    setLoadingSubtitles(true);
    setSubtitleLoadError(null);
    activeSubtitleCuesRef.current = [];
    setActiveSubtitleCues([]);
    subtitleFullCompleteRef.current = false;

    if (
      activeSubtitleOption.source === 'sidecar' &&
      activeSubtitleOption.driveFileId &&
      driveAccessToken
    ) {
      subtitleHasFullOriginRef.current = true;
      void fetchDriveSubtitleText(
        driveAccessToken,
        activeSubtitleOption.driveFileId,
        controller.signal
      )
        .then((raw) => {
          if (controller.signal.aborted) return;
          const parsed = raw ? parseSubtitlesToCues(raw) : [];
          if (parsed.length > 0) {
            subtitleFullCompleteRef.current = true;
            mergeLoadedSubtitleCuesRef.current(parsed, { fromZero: true });
          } else {
            setSubtitleLoadError(
              locale === 'en'
                ? 'Subtitle file appears empty.'
                : locale === 'ja'
                  ? '字幕ファイルが空です。'
                  : 'Arquivo de legenda vazio.'
            );
          }
        })
        .catch(() => {
          if (!controller.signal.aborted && activeSubtitleCuesRef.current.length === 0) {
            setSubtitleLoadError(
              locale === 'en'
                ? 'Could not load subtitle file. Tap Retry.'
                : locale === 'ja'
                  ? '字幕を読み込めませんでした。'
                  : 'Não foi possível carregar a legenda.'
            );
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoadingSubtitles(false);
        });
      return () => controller.abort();
    }

    const sleepWithSignal = (ms: number) =>
      new Promise<void>((resolve) => {
        if (controller.signal.aborted) {
          resolve();
          return;
        }
        const timer = window.setTimeout(() => {
          controller.signal.removeEventListener('abort', onAbort);
          resolve();
        }, ms);
        const onAbort = () => {
          window.clearTimeout(timer);
          resolve();
        };
        controller.signal.addEventListener('abort', onAbort, { once: true });
      });

    const streamEmbeddedSubtitleWithRetry = async (
      targetUrl: string,
      options: {
        fromZero: boolean;
        maxAttempts: number;
      }
    ): Promise<{ loadedCount: number; isFullScope: boolean; lastStatus: number }> => {
      const retryDelaysMs = [1200, 2600, 4800];
      let lastStatus = 0;

      for (let attempt = 0; attempt < options.maxAttempts; attempt += 1) {
        if (controller.signal.aborted) {
          return { loadedCount: 0, isFullScope: options.fromZero, lastStatus };
        }
        let attemptCount = 0;
        let resolvedFullScope = options.fromZero;
        let retryAfterMs: number | null = null;

        try {
          const res = await fetch(targetUrl, { signal: controller.signal });
          lastStatus = res.status;
          if (!res.ok) {
            const retryable =
              res.status === 422 ||
              res.status === 429 ||
              res.status === 502 ||
              res.status === 503 ||
              res.status === 504;
            if (!retryable || attempt + 1 >= options.maxAttempts) {
              return { loadedCount: 0, isFullScope: resolvedFullScope, lastStatus };
            }
            const headerRetry = Number.parseInt(res.headers.get('Retry-After') ?? '', 10);
            if (Number.isFinite(headerRetry) && headerRetry > 0) {
              retryAfterMs = Math.min(10_000, headerRetry * 1000);
            }
          } else {
            const scopeHeader = (res.headers.get('X-Subtitle-Scope') ?? '').toLowerCase();
            if (scopeHeader === 'full') resolvedFullScope = true;

            if (!res.body) {
              const fullText = await res.text();
              if (!controller.signal.aborted && fullText) {
                const parsed = parseSubtitlesToCues(fullText);
                if (parsed.length > 0) {
                  attemptCount = parsed.length;
                  mergeLoadedSubtitleCuesRef.current(parsed, { fromZero: resolvedFullScope });
                }
              }
            } else {
              const reader = res.body.getReader();
              const decoder = new TextDecoder('utf-8');
              let buffer = '';
              let lastParsedAt = 0;

              while (true) {
                const { value, done } = await reader.read();
                if (controller.signal.aborted) break;
                if (value) {
                  buffer += decoder.decode(value, { stream: !done });
                  const now = Date.now();
                  const throttleMs = attemptCount < 25 ? 180 : 450;
                  if (done || lastParsedAt === 0 || now - lastParsedAt >= throttleMs) {
                    lastParsedAt = now;
                    const parseable = done ? buffer : sliceCompleteSubtitleChunk(buffer);
                    const parsed = parseable ? parseSubtitlesToCues(parseable) : [];
                    if (parsed.length > 0) {
                      attemptCount = parsed.length;
                      mergeLoadedSubtitleCuesRef.current(parsed, {
                        fromZero: resolvedFullScope,
                      });
                    }
                  }
                }
                if (done) {
                  buffer += decoder.decode();
                  if (buffer) {
                    const parsed = parseSubtitlesToCues(buffer);
                    if (parsed.length > 0) {
                      attemptCount = parsed.length;
                      mergeLoadedSubtitleCuesRef.current(parsed, {
                        fromZero: resolvedFullScope,
                      });
                    }
                  }
                  break;
                }
              }
            }

            if (attemptCount > 0 || controller.signal.aborted) {
              return { loadedCount: attemptCount, isFullScope: resolvedFullScope, lastStatus };
            }
          }
        } catch {
          if (controller.signal.aborted) {
            return { loadedCount: attemptCount, isFullScope: resolvedFullScope, lastStatus };
          }
          // Preserve any cues already streamed before a mid-stream TCP reset
          if (attemptCount > 0) {
            return { loadedCount: attemptCount, isFullScope: resolvedFullScope, lastStatus };
          }
        }

        if (attempt + 1 < options.maxAttempts && !controller.signal.aborted) {
          const waitMs = retryAfterMs ?? retryDelaysMs[attempt] ?? 3000;
          await sleepWithSignal(waitMs);
        }
      }

      return { loadedCount: 0, isFullScope: options.fromZero, lastStatus };
    };

    const initialPlayhead = Math.max(
      liveTranslateCurrentTimeRef.current,
      pendingResumeRef.current ?? 0
    );
    const shouldUsePlayheadWindowFirst =
      activeSubtitleOption.source === 'embedded' &&
      Boolean(activeSubtitleOption.url) &&
      initialPlayhead >= 25;

    if (shouldUsePlayheadWindowFirst) {
      subtitleHasFullOriginRef.current = false;
      resetTranslatedCues();
    } else {
      subtitleHasFullOriginRef.current = true;
    }

    void (async () => {
      let lastStatus = 0;
      let alreadyCompleteFull = false;

      if (shouldUsePlayheadWindowFirst) {
        const startWindow = Math.max(0, Math.floor(initialPlayhead - 15));
        const sep = activeSubtitleOption.url.includes('?') ? '&' : '?';
        const phase1Url = `${activeSubtitleOption.url}${sep}start=${startWindow}`;
        const phase1 = await streamEmbeddedSubtitleWithRetry(phase1Url, {
          fromZero: false,
          maxAttempts: 2,
        });
        lastStatus = phase1.lastStatus || lastStatus;
        if (phase1.isFullScope && phase1.loadedCount > 0) {
          alreadyCompleteFull = true;
          subtitleFullCompleteRef.current = true;
        }
      }

      if (!controller.signal.aborted && !alreadyCompleteFull && activeSubtitleOption.url) {
        const phase2 = await streamEmbeddedSubtitleWithRetry(activeSubtitleOption.url, {
          fromZero: true,
          maxAttempts: 3,
        });
        lastStatus = phase2.lastStatus || lastStatus;
        if (phase2.loadedCount > 0) {
          subtitleFullCompleteRef.current = true;
        }
      }

      if (!controller.signal.aborted) {
        setLoadingSubtitles(false);
        if (activeSubtitleCuesRef.current.length === 0) {
          const rateLimited = lastStatus === 429;
          setSubtitleLoadError(
            rateLimited
              ? locale === 'en'
                ? 'Too many requests in a row. Tap Retry in a moment.'
                : locale === 'ja'
                  ? 'リクエストが集中しています。少し待って再読込してください。'
                  : 'Muitas requisições seguidas. Tente recarregar em instantes.'
              : locale === 'en'
                ? 'Could not extract this subtitle track right now.'
                : locale === 'ja'
                  ? 'この字幕トラックを抽出できませんでした。'
                  : 'Não foi possível extrair esta legenda do vídeo agora.'
          );
        }
      }
    })();

    return () => {
      controller.abort();
      seekCatchupControllerRef.current?.abort();
      seekCatchupControllerRef.current = null;
      autoSyncAbortRef.current?.abort();
      autoSyncAbortRef.current = null;
      setAutoSyncBusy(false);
      setAutoSyncStatus(null);
    };
  }, [activeSubtitleOption, driveAccessToken, locale, subtitleReloadNonce]);

  // Refresh saved episode progress bars whenever Episodes drawer opens
  useEffect(() => {
    if (episodesOpen) {
      flushCurrentResume();
      setResumeSnapshot(loadAllEpisodeResumes());
    }
  }, [episodesOpen, flushCurrentResume]);

  // Keep the last playback timeline in DevTools without titles, file IDs or URLs.
  const trace = useRef({ id: '', started: 0 });
  const markPlayback = useCallback((event: string) => {
    const { id, started } = trace.current;
    if (id) performance.mark('replay:' + event, {
      detail: { id, elapsedMs: Math.round(performance.now() - started), mode: playbackModeRef.current },
    });
  }, []);

  // Resolve active media URL (local ObjectURL directly, or Google Drive Range-stream ticket)
  useEffect(() => {
    if (!open || !activeEpisode) return;

    if (lastInitEpisodeKeyRef.current !== episodeResumeKey || !trace.current.id) {
      lastInitEpisodeKeyRef.current = episodeResumeKey;
      autoRetryCountRef.current = 0;
      trace.current = { id: crypto.randomUUID?.() ?? String(performance.now()), started: performance.now() };
    }
    localFrameReadyRef.current = false;
    markPlayback('request');
    const resumePosition = loadEpisodeResume(episodeResumeKey);
    pendingResumeRef.current = resumePosition > 0 ? resumePosition : null;
    lastSavedResumePosRef.current = resumePosition;
    lastSavedResumeAtRef.current = Date.now();
    latestPlaybackRef.current = {
      episodeKey: episodeResumeKey,
      currentTime: 0,
      duration: 0,
      ended: false,
    };

    // Attach the original Range URL immediately. The background probe must not
    // block native startup or trigger an encode based on a filename alone.
    setRemux(false);
    copyEligible.current = null;
    setCurrentTime(0);
    setDuration(0);
    setBufferedRange({ startPercent: 0, endPercent: 0 });
    setSeekFreezeFrame(null);
    if (freezeFrameTimerRef.current !== null) {
      window.clearTimeout(freezeFrameTimerRef.current);
      freezeFrameTimerRef.current = null;
    }
    resumeAfterColdSeekRef.current = null;
    lastIntentionalSeekRef.current = null;
    hlsStartPositionRef.current = resumePosition > 0 ? resumePosition : 0;
    setHlsFallbackToFmp4(false);
    setTranscodeOffset(0);
    setTranscodeSeekNonce(0);
    setTranscodeCompatMode(false);
    setStallRecoveryVisible(false);
    stallAutoRecoverAttemptedRef.current = false;
    setSkipIntroDismissed(false);
    setProbedChapters([]);
    setFailure('media');
    pendingTranscodeSeekRef.current = null;
    if (autoRetryTimerRef.current !== null) {
      window.clearTimeout(autoRetryTimerRef.current);
      autoRetryTimerRef.current = null;
    }
    if (transcodeSeekDebounceRef.current !== null) {
      window.clearTimeout(transcodeSeekDebounceRef.current);
      transcodeSeekDebounceRef.current = null;
    }
    setIsPlaying(false);
    clearBufferingIndicator();
    setStreamError(false);
    setFallbackNotice(null);
    setResumedBannerSeconds(null);
    setUpNextDismissed(false);
    setAutoPlayCountdown(null);
    setPlaybackMode('direct');
    setDriveSession(null);
    setAudioTracks([]);
    setSubtitleTracks([]);
    setProbeStatus('loading');
    setSubtitleNoticeDismissed(false);
    setSelectedAudioStream(null);
    setExternalSubtitles([]);
    setActiveSubtitleId(null);
    activeSubtitleCuesRef.current = [];
    setActiveSubtitleCues([]);
    setLoadingSubtitles(false);
    setSubtitleLoadError(null);
    subtitleHasFullOriginRef.current = true;
    subtitleFullCompleteRef.current = false;
    seekCatchupControllerRef.current?.abort();
    seekCatchupControllerRef.current = null;
    lastSeekCatchupBucketRef.current = -1;
    setSubtitleOffsetSeconds(loadEpisodeSubtitleOffset(episodeResumeKey));
    autoSyncAbortRef.current?.abort();
    autoSyncAbortRef.current = null;
    setAutoSyncBusy(false);
    setAutoSyncStatus(null);
    userChoseSubtitleRef.current = false;
    lastActiveSubtitleIdRef.current = null;
    setSettingsOpen(false);
    setSettingsView('root');
    setChaptersOpen(false);
    setShortcutsOpen(false);
    setOsdVisible(true);

    if (
      activeEpisode.previewDurationSeconds &&
      activeEpisode.previewDurationSeconds > 0
    ) {
      const initDur = activeEpisode.previewDurationSeconds;
      const initPos = Math.max(
        0,
        Math.min(initDur - 5, activeEpisode.previewInitialSeconds ?? 95)
      );
      setDuration(initDur);
      setCurrentTime(initPos);
      setBufferedRange({ startPercent: 0, endPercent: 64 });
      if (activeEpisode.previewSubtitleLine) {
        const previewTrackId = 'preview-sub-pt';
        const sampleVtt = `WEBVTT\n\n00:00:00.000 --> 00:59:59.000\n${activeEpisode.previewSubtitleLine}\n`;
        setExternalSubtitles([
          {
            id: previewTrackId,
            label:
              locale === 'pt-BR'
                ? 'Português (BR) · Exemplo'
                : locale === 'ja'
                  ? '日本語 · サンプル'
                  : 'English · Sample',
            url: '',
            source: 'external',
            language: locale === 'pt-BR' ? 'pt' : locale === 'ja' ? 'ja' : 'en',
            rawText: sampleVtt,
          },
        ]);
        setActiveSubtitleId(previewTrackId);
        lastActiveSubtitleIdRef.current = previewTrackId;
      }
      setLoadingStream(false);
      return;
    }

    if (activeEpisode.source === 'local') {
      setLoadingStream(false);
      return () => {
        autoSyncAbortRef.current?.abort();
        autoSyncAbortRef.current = null;
        flushCurrentResume();
      };
    }

    if (
      !driveAccessToken ||
      !activeEpisode.driveFileId ||
      (initialPlaybackMode === 'cloud' && retryNonce === 0)
    ) {
      setPlaybackMode('cloud');
      setLoadingStream(false);
      return;
    }

    // Reuse predictive prefetched session if already warmed for this exact file
    const prefetched = prefetchedNextRef.current;
    if (
      prefetched &&
      prefetched.fileId === activeEpisode.driveFileId &&
      Date.now() - prefetched.createdAt < 10 * 60_000
    ) {
      prefetchedNextRef.current = null;
      setDriveSession(prefetched.session);
      setLoadingStream(false);
      return () => {
        autoSyncAbortRef.current?.abort();
        autoSyncAbortRef.current = null;
        flushCurrentResume();
      };
    }

    const controller = new AbortController();
    setLoadingStream(true);

    void requestDriveStreamSession(driveAccessToken, {
      fileId: activeEpisode.driveFileId,
      fileName: activeEpisode.name,
      mimeType: activeEpisode.mimeType,
      signal: controller.signal,
    })
      .then((session) => {
        if (!controller.signal.aborted) {
          markPlayback('ticket');
          setDriveSession(session);
          if (
            playbackModeRef.current === 'transcode' &&
            !session.hlsPlaylistUrl &&
            !session.transcodeUrl
          ) {
            setPlaybackMode('direct');
          }
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        if (err instanceof GoogleDriveAuthExpiredError) {
          onDriveAuthExpired?.();
          onClose();
          return;
        }
        setFailure(err instanceof MediaCapacityError ? 'capacity' : 'network');
        setStreamError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingStream(false);
        }
      });

    return () => {
      controller.abort();
      autoSyncAbortRef.current?.abort();
      autoSyncAbortRef.current = null;
      flushCurrentResume();
    };
  }, [
    open,
    activeEpisode,
    episodeResumeKey,
    driveAccessToken,
    onDriveAuthExpired,
    flushCurrentResume,
    clearBufferingIndicator,
    retryNonce,
    initialPlaybackMode,
  ]);

  // Predictive next-episode prefetching once playback passes 80% so advancing is near-instant.
  // Gated on a stable boolean (not raw currentTime) so 250ms timeupdate ticks never abort the in-flight prefetch.
  const shouldPrefetchNextEpisode = shouldTriggerNextEpisodePrefetch({
    open,
    hasAccessToken: Boolean(driveAccessToken),
    nextEpisodeSource: nextEpisode?.source ?? null,
    nextEpisodeDriveFileId: nextEpisode?.driveFileId ?? null,
    currentTime,
    duration,
  });

  useEffect(() => {
    if (
      !shouldPrefetchNextEpisode ||
      !driveAccessToken ||
      !nextEpisode?.driveFileId
    ) {
      return;
    }
    if (prefetchedNextEpisodeIdRef.current === nextEpisode.id) return;
    prefetchedNextEpisodeIdRef.current = nextEpisode.id;

    const controller = new AbortController();
    const nextEpId = nextEpisode.id;
    const nextFileId = nextEpisode.driveFileId;

    void requestDriveStreamSession(driveAccessToken, {
      fileId: nextFileId,
      fileName: nextEpisode.name,
      mimeType: nextEpisode.mimeType,
      priority: 'prefetch',
      signal: controller.signal,
    })
      .then((session) => {
        if (controller.signal.aborted) return;
        prefetchedNextRef.current = {
          fileId: nextFileId,
          session,
          createdAt: Date.now(),
        };
        if (session.probeUrl) {
          // Warm metadata only. Never consume an encoding slot speculatively.
          void probeDriveMediaInfo(session.probeUrl, controller.signal);
        }
        if (nextEpisode.episodeNumber && nextEpisode.episodeNumber > 0) {
          const params = new URLSearchParams({
            episode: String(nextEpisode.episodeNumber),
          });
          if (malId && malId > 0) params.set('malId', String(malId));
          if (animeTitle.trim()) params.set('title', animeTitle.trim());
          void fetch(buildApiUrl(`/api/anime/skip-times?${params.toString()}`), {
            headers: { Accept: 'application/json' },
            signal: controller.signal,
          }).catch(() => {});
        }
      })
      .catch(() => {
        // Reset dedupe marker on non-abort failure so a later retry can succeed
        if (!controller.signal.aborted && prefetchedNextEpisodeIdRef.current === nextEpId) {
          prefetchedNextEpisodeIdRef.current = null;
        }
      });

    return () => controller.abort();
  }, [
    shouldPrefetchNextEpisode,
    driveAccessToken,
    nextEpisode,
    malId,
    animeTitle,
  ]);

  // Background probe of duration, codec compatibility, embedded chapters, audio tracks, and embedded subtitle tracks
  useEffect(() => {
    if (!open || !driveSession) return;
    if (!driveSession.probeUrl) {
      setProbeStatus('failed');
      return;
    }
    const controller = new AbortController();
    const url = driveSession.probeUrl;
    let attempt = 0;
    let timer = 0;
    setProbeStatus('loading');
    const loadMetadata = () => void probeDriveMediaInfo(url, controller.signal).then(
      (info) => {
        if (controller.signal.aborted || !info) return;
        // An unreadable file is not a file without subtitles: try again before saying so.
        if (info.failed) {
          const delay = PROBE_RETRY_DELAYS_MS[attempt];
          attempt += 1;
          if (delay === undefined) setProbeStatus('failed');
          else timer = window.setTimeout(loadMetadata, delay);
          if (attempt > 1) return;
        } else {
          setProbeStatus('ready');
        }
        markPlayback(info.videoCodec ? 'probe' : 'probe-unavailable');
        const currentMode = playbackModeRef.current;
        if (info.duration && info.duration > 0) {
          setDuration((prev) =>
            currentMode === 'transcode' || prev <= 0 ? info.duration! : prev
          );
        }
        setAudioTracks(info.audioTracks);
        setSubtitleTracks(info.subtitleTracks);
        if (Array.isArray(info.chapters) && info.chapters.length > 0) {
          setProbedChapters(info.chapters);
        }

        const codecs = { videoCodec: info.videoCodec, videoPixFmt: info.videoPixFmt,
          audioCodecs: info.audioTracks.map(track => track.codec) };
        copyEligible.current = planPlayback(codecs, '', '', true) === 'remux';
        const video = videoRef.current;
        const nativeHevc = info.videoCodec === 'hevc' && video?.videoWidth &&
          video.canPlayType('video/mp4; codecs="hvc1"') &&
          planPlayback({ audioCodecs: codecs.audioCodecs }) === 'direct';

        if (
          info.needsTranscode && !nativeHevc &&
          currentMode === 'direct' &&
          (driveSession.hlsPlaylistUrl || driveSession.transcodeUrl)
        ) {
          const resumeTarget =
            pendingResumeRef.current ??
            (latestPlaybackRef.current.currentTime > 1
              ? latestPlaybackRef.current.currentTime
              : 0);
          pendingResumeRef.current = null;
          hlsStartPositionRef.current = resumeTarget;
          setRemux(copyEligible.current === true);
          setPlaybackMode('transcode');
          setTranscodeOffset(Math.floor(resumeTarget));
          if (resumeTarget > 0) {
            setCurrentTime(resumeTarget);
          }
          scheduleBufferingIndicator(true);
          setFallbackNotice(t.cinemaPlayer.transcodingHint);
        }
      }
    );
    // Give native MP4/WebM requests the first access to Drive bandwidth.
    timer = window.setTimeout(loadMetadata,
      /\.(mp4|m4v|webm)$/i.test(activeEpisode?.name ?? '') ? 750 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [
    open,
    activeEpisode?.name,
    driveSession?.probeUrl,
    driveSession?.hlsPlaylistUrl,
    driveSession?.transcodeUrl,
    probeNonce,
    scheduleBufferingIndicator,
    t.cinemaPlayer.transcodingHint,
  ]);

  const useHlsTranscode = Boolean(
    playbackMode === 'transcode' &&
      !remux && !hlsFallbackToFmp4 &&
      activeEpisode?.source === 'drive' &&
      driveSession?.hlsPlaylistUrl &&
      typeof window !== 'undefined' &&
      (isMseHlsCapable() || canPlayNativeHls())
  );

  const isLegacyFmp4Transcode = playbackMode === 'transcode' && !useHlsTranscode;

  const resolvedHlsPlaylistUrl = useMemo(() => {
    if (!useHlsTranscode || !driveSession?.hlsPlaylistUrl) return null;
    return buildHlsPlaylistUrl(
      driveSession.hlsPlaylistUrl,
      selectedAudioStream,
      transcodeCompatMode
    );
  }, [
    driveSession?.hlsPlaylistUrl,
    selectedAudioStream,
    transcodeCompatMode,
    useHlsTranscode,
  ]);

  const resolvedVideoSrc = useMemo(() => {
    if (!activeEpisode) return null;
    if (activeEpisode.source === 'local') return activeEpisode.localUrl ?? null;
    if (!driveSession) return null;
    if (playbackMode === 'transcode') {
      if (useHlsTranscode && resolvedHlsPlaylistUrl) {
        return resolvedHlsPlaylistUrl;
      }
      if (!driveSession.transcodeUrl) {
        return driveSession.streamUrl;
      }
      return buildTranscodeStreamUrl(
        driveSession.transcodeUrl,
        transcodeOffset,
        selectedAudioStream,
        transcodeCompatMode,
        transcodeSeekNonce
      );
    }
    return driveSession.streamUrl;
  }, [
    activeEpisode,
    driveSession,
    playbackMode,
    useHlsTranscode,
    resolvedHlsPlaylistUrl,
    transcodeOffset,
    selectedAudioStream,
    transcodeCompatMode,
    transcodeSeekNonce,
  ]);

  // Attach hls.js (loaded on demand at runtime) to <video> for segmented VOD live transcoding
  // (instant ±10s in 120s MSE RAM back-buffer, zero <video> DOM teardown on seeks, auto-recovery).
  useEffect(() => {
    if (hlsInstanceRef.current) {
      hlsInstanceRef.current.destroy();
      hlsInstanceRef.current = null;
    }

    if (
      !open ||
      loadingStream ||
      !useHlsTranscode ||
      !resolvedHlsPlaylistUrl
    ) {
      return;
    }

    const video = videoRef.current;
    if (!video) return;

    const resolvedStart = resolveSafeResumePosition({
      lastIntentionalSeek: lastIntentionalSeekRef.current,
      latestCurrentTime: latestPlaybackRef.current.currentTime,
      videoCurrentTime: Number.isFinite(video.currentTime) ? video.currentTime : null,
      fallbackStart: hlsStartPositionRef.current,
      duration: latestPlaybackRef.current.duration || duration,
    });
    hlsStartPositionRef.current = resolvedStart;
    const initialStart = resolvedStart > 0.5 ? resolvedStart : -1;
    let mediaRecoveryCount = 0;
    let networkRetryCount = 0;
    let retryTimer: number | null = null;
    let cancelled = false;

    const getPinnedPosition = () =>
      resolveSafeResumePosition({
        lastIntentionalSeek: lastIntentionalSeekRef.current,
        latestCurrentTime: latestPlaybackRef.current.currentTime,
        videoCurrentTime: Number.isFinite(video.currentTime) ? video.currentTime : null,
        fallbackStart: hlsStartPositionRef.current > 0 ? hlsStartPositionRef.current : resolvedStart,
        duration: latestPlaybackRef.current.duration || duration,
      });

    const fallbackToFmp4 = () => {
      if (cancelled) return;
      const fallbackPos = Math.max(0, Math.floor(getPinnedPosition()));
      hlsStartPositionRef.current = fallbackPos;
      setTranscodeOffset(fallbackPos);
      setHlsFallbackToFmp4(true);
    };

    const escalateToCompatHls = () => {
      if (cancelled) return;
      const resumePos = getPinnedPosition();
      hlsStartPositionRef.current = resumePos;
      setTranscodeOffset(Math.floor(resumePos));
      setTranscodeCompatMode(true);
    };

    if (isMseHlsCapable()) {
      void loadHlsConstructor().then((HlsCtor) => {
        if (cancelled) return;
        if (!HlsCtor || !HlsCtor.isSupported()) {
          if (canPlayNativeHls()) {
            video.src = resolvedHlsPlaylistUrl;
          } else {
            fallbackToFmp4();
          }
          return;
        }

        const hls = new HlsCtor(buildHlsPlayerConfig(initialStart));
        hlsInstanceRef.current = hls;

        hls.attachMedia(video);
        hls.on(HlsCtor.Events.MEDIA_ATTACHED, () => {
          hls.loadSource(resolvedHlsPlaylistUrl);
        });
        hls.on(HlsCtor.Events.MANIFEST_PARSED, () => {
          if (initialStart > 0.5 && pendingResumeRef.current !== null) {
            pendingResumeRef.current = null;
            showResumeBanner(initialStart);
          }
          if (resumeAfterColdSeekRef.current !== false) {
            void video.play().catch(() => {});
          }
        });
        hls.on(HlsCtor.Events.ERROR, (_event, data) => {
          if (!data.fatal || cancelled) return;

          const normalizedType =
            data.type === HlsCtor.ErrorTypes.MEDIA_ERROR
              ? 'mediaError'
              : data.type === HlsCtor.ErrorTypes.NETWORK_ERROR
                ? 'networkError'
                : 'other';

          const decision = decideHlsFatalErrorRecovery({
            errorType: normalizedType,
            details: data.details,
            responseCode: data.response?.code,
            mediaRecoveryCount,
            networkRetryCount,
            compatMode: transcodeCompatMode,
          });

          if (decision.action === 'recover-media') {
            mediaRecoveryCount += 1;
            if (decision.swapAudioCodec && typeof hls.swapAudioCodec === 'function') {
              hls.swapAudioCodec();
            }
            hls.recoverMediaError();
            return;
          }

          if (decision.action === 'restart-load') {
            networkRetryCount += 1;
            if (retryTimer !== null) {
              window.clearTimeout(retryTimer);
            }
            retryTimer = window.setTimeout(() => {
              retryTimer = null;
              if (cancelled || hlsInstanceRef.current !== hls) return;
              const resumePos = getPinnedPosition();
              hlsStartPositionRef.current = resumePos;
              hls.startLoad(resumePos > 0.5 ? resumePos : -1);
            }, decision.delayMs);
            return;
          }

          hls.destroy();
          if (hlsInstanceRef.current === hls) {
            hlsInstanceRef.current = null;
          }
          if (decision.action === 'fallback-cloud') {
            clearBufferingIndicator();
            setSeekFreezeFrame(null);
            setPlaybackMode('cloud');
            return;
          }
          if (decision.action === 'escalate-compat') {
            escalateToCompatHls();
            return;
          }
          if (!driveSession?.transcodeUrl) {
            clearBufferingIndicator();
            setSeekFreezeFrame(null);
            setPlaybackMode('cloud');
            return;
          }
          fallbackToFmp4();
        });
      });

      return () => {
        cancelled = true;
        if (retryTimer !== null) {
          window.clearTimeout(retryTimer);
          retryTimer = null;
        }
        if (hlsInstanceRef.current) {
          hlsInstanceRef.current.destroy();
          hlsInstanceRef.current = null;
        }
      };
    }

    // Native Safari HLS path
    video.src = resolvedHlsPlaylistUrl;
    const onNativeMeta = () => {
      if (initialStart > 0.5) {
        video.currentTime = initialStart;
      }
      if (resumeAfterColdSeekRef.current !== false) {
        void video.play().catch(() => {});
      }
    };
    video.addEventListener('loadedmetadata', onNativeMeta, { once: true });
    return () => {
      video.removeEventListener('loadedmetadata', onNativeMeta);
      video.removeAttribute('src');
      video.load();
    };
  }, [
    open,
    loadingStream,
    useHlsTranscode,
    resolvedHlsPlaylistUrl,
    transcodeCompatMode,
    retryNonce,
    activeEpisode?.id,
    showResumeBanner,
    clearBufferingIndicator,
    driveSession?.transcodeUrl,
  ]);

  const effectiveTranscodeBase =
    isLegacyFmp4Transcode &&
    resolvedVideoSrc &&
    transcodeTimingState?.src === resolvedVideoSrc
      ? transcodeTimingState.actualStartSeconds
      : isLegacyFmp4Transcode
        ? transcodeOffset
        : 0;
  subtitleTranscodeBaseRef.current = effectiveTranscodeBase;

  // Query exact keyframe PTS only for legacy fMP4 non-zero seeks (HLS carries exact timestamps natively)
  useEffect(() => {
    if (
      !open ||
      !isLegacyFmp4Transcode ||
      !resolvedVideoSrc ||
      transcodeOffset <= 0 ||
      !driveSession?.ticket
    ) {
      return;
    }

    const controller = new AbortController();
    const timingBase =
      driveSession.transcodeTimingUrl ||
      buildApiUrl(`/api/drive/transcode-timing/${driveSession.ticket}`);
    const timingUrl = `${timingBase}?start=${encodeURIComponent(String(transcodeOffset))}&r=${encodeURIComponent(String(transcodeSeekNonce))}`;

    void fetch(timingUrl, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            actualStartSeconds?: number;
            driftSeconds?: number;
            exact?: boolean;
          } | null
        ) => {
          if (controller.signal.aborted || !data) return;
          if (
            typeof data.actualStartSeconds === 'number' &&
            Number.isFinite(data.actualStartSeconds) &&
            data.actualStartSeconds >= 0
          ) {
            setTranscodeTimingState({
              src: resolvedVideoSrc,
              actualStartSeconds: data.actualStartSeconds,
            });
            const video = videoRef.current;
            if (video && Number.isFinite(video.currentTime)) {
              setCurrentTime(data.actualStartSeconds + video.currentTime);
            }
          }
        }
      )
      .catch(() => {
        // Non-fatal fallback: keep requested transcodeOffset
      });

    return () => controller.abort();
  }, [
    open,
    isLegacyFmp4Transcode,
    resolvedVideoSrc,
    transcodeOffset,
    transcodeSeekNonce,
    driveSession?.ticket,
    driveSession?.transcodeTimingUrl,
  ]);

  const isNativeOsdMode = playbackMode === 'direct' || playbackMode === 'transcode';
  const effectivePlaybackRate = holdSpeedActive ? 2 : playbackRate;

  // Sync playback rate & volume to <video>
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.playbackRate = effectivePlaybackRate;
  }, [effectivePlaybackRate, resolvedVideoSrc]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = volume;
    video.muted = isMuted;
  }, [volume, isMuted, resolvedVideoSrc]);

  // Track fullscreen changes
  useEffect(() => {
    if (!open) return;
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
    };
  }, [open]);

  // Keep OSD auto-hide schedule in sync
  useEffect(() => {
    if (!open) return;
    if (
      !isPlaying ||
      episodesOpen ||
      chaptersOpen ||
      settingsOpen ||
      shortcutsOpen ||
      streamError ||
      isScrubbing ||
      playbackMode === 'cloud'
    ) {
      setOsdVisible(true);
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      return;
    }
    scheduleOsdHide(true);
    return () => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
      }
    };
  }, [
    open,
    isPlaying,
    episodesOpen,
    chaptersOpen,
    settingsOpen,
    shortcutsOpen,
    streamError,
    isScrubbing,
    playbackMode,
    scheduleOsdHide,
  ]);

  // Graduated Playback Stall Watchdog:
  // 1) At 8.5s in HLS: gentle non-destructive `hls.startLoad(target)` nudge (zero DOM teardown).
  // 2) At 16.5s: escalate once to clean 720p compat mode preserving exact seek/playback cursor.
  // 3) At 20s: surface the 1-click Reload pill.
  useEffect(() => {
    if (stallNudgeTimerRef.current !== null) {
      window.clearTimeout(stallNudgeTimerRef.current);
      stallNudgeTimerRef.current = null;
    }
    if (stallWatchdogTimerRef.current !== null) {
      window.clearTimeout(stallWatchdogTimerRef.current);
      stallWatchdogTimerRef.current = null;
    }
    if (stallPillTimerRef.current !== null) {
      window.clearTimeout(stallPillTimerRef.current);
      stallPillTimerRef.current = null;
    }

    if (
      !open ||
      !isBuffering ||
      loadingStream ||
      streamError ||
      playbackMode !== 'transcode'
    ) {
      setStallRecoveryVisible(false);
      return;
    }

    if (useHlsTranscode) {
      stallNudgeTimerRef.current = window.setTimeout(() => {
        stallNudgeTimerRef.current = null;
        const hls = hlsInstanceRef.current;
        if (!hls) return;
        const video = videoRef.current;
        const safePos = resolveSafeResumePosition({
          lastIntentionalSeek: lastIntentionalSeekRef.current,
          latestCurrentTime: latestPlaybackRef.current.currentTime,
          videoCurrentTime: video && Number.isFinite(video.currentTime) ? video.currentTime : null,
          fallbackStart: hlsStartPositionRef.current,
          duration: latestPlaybackRef.current.duration || duration,
        });
        hlsStartPositionRef.current = safePos;
        hls.startLoad(safePos > 0.5 ? safePos : -1);
      }, HLS_STALL_NUDGE_MS);
    }

    stallWatchdogTimerRef.current = window.setTimeout(() => {
      stallWatchdogTimerRef.current = null;
      if (stallAutoRecoverAttemptedRef.current) return;
      stallAutoRecoverAttemptedRef.current = true;
      if (resumeAfterColdSeekRef.current === null) {
        resumeAfterColdSeekRef.current = true;
      }
      const video = videoRef.current;
      const safePos = resolveSafeResumePosition({
        lastIntentionalSeek: lastIntentionalSeekRef.current,
        latestCurrentTime: latestPlaybackRef.current.currentTime,
        videoCurrentTime: video && Number.isFinite(video.currentTime) ? video.currentTime : null,
        fallbackStart: hlsStartPositionRef.current,
        duration: latestPlaybackRef.current.duration || duration,
      });
      hlsStartPositionRef.current = safePos;
      setTranscodeOffset(Math.floor(safePos));
      setTranscodeCompatMode(true);
      setTranscodeSeekNonce((n) => n + 1);
    }, STALL_WATCHDOG_AUTO_MS);

    stallPillTimerRef.current = window.setTimeout(() => {
      stallPillTimerRef.current = null;
      setStallRecoveryVisible(true);
    }, STALL_RECOVERY_PILL_MS);

    return () => {
      if (stallNudgeTimerRef.current !== null) {
        window.clearTimeout(stallNudgeTimerRef.current);
        stallNudgeTimerRef.current = null;
      }
      if (stallWatchdogTimerRef.current !== null) {
        window.clearTimeout(stallWatchdogTimerRef.current);
        stallWatchdogTimerRef.current = null;
      }
      if (stallPillTimerRef.current !== null) {
        window.clearTimeout(stallPillTimerRef.current);
        stallPillTimerRef.current = null;
      }
    };
  }, [duration, isBuffering, loadingStream, open, playbackMode, streamError, useHlsTranscode]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
      if (feedbackTimerRef.current !== null) window.clearTimeout(feedbackTimerRef.current);
      if (resumeBannerTimerRef.current !== null) window.clearTimeout(resumeBannerTimerRef.current);
      if (seekBurstTimerRef.current !== null) window.clearTimeout(seekBurstTimerRef.current);
      if (holdSpeedTimerRef.current !== null) window.clearTimeout(holdSpeedTimerRef.current);
      if (bufferingGraceTimerRef.current !== null) window.clearTimeout(bufferingGraceTimerRef.current);
      if (freezeFrameTimerRef.current !== null) window.clearTimeout(freezeFrameTimerRef.current);
      if (stallWatchdogTimerRef.current !== null) window.clearTimeout(stallWatchdogTimerRef.current);
      if (stallPillTimerRef.current !== null) window.clearTimeout(stallPillTimerRef.current);
      if (transcodeSeekDebounceRef.current !== null) window.clearTimeout(transcodeSeekDebounceRef.current);
      if (autoRetryTimerRef.current !== null) window.clearTimeout(autoRetryTimerRef.current);
      if (clickTimerRef.current !== null) window.clearTimeout(clickTimerRef.current);
    };
  }, []);

  // Auto-advance countdown when video finishes and next episode exists
  useEffect(() => {
    if (autoPlayCountdown === null || !nextEpisode) return;
    if (autoPlayCountdown <= 0) {
      if (activeEpisode?.episodeNumber && activeEpisode.episodeNumber > episodesWatched) {
        void onMarkEpisodeWatched(activeEpisode.episodeNumber);
      }
      onSelectEpisode(nextEpisode);
      setAutoPlayCountdown(null);
      return;
    }
    const timer = window.setTimeout(() => {
      setAutoPlayCountdown((prev) => (prev === null ? null : prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [
    autoPlayCountdown,
    nextEpisode,
    activeEpisode?.episodeNumber,
    episodesWatched,
    onMarkEpisodeWatched,
    onSelectEpisode,
  ]);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video || !isNativeOsdMode) return;
    if (video.paused || video.ended) {
      void video.play().catch(() => {
        // Ignore autoplay rejection
      });
    } else {
      video.pause();
    }
    revealOsd();
  }, [isNativeOsdMode, revealOsd]);

  const clearSeekFreezeFrame = useCallback(() => {
    if (freezeFrameTimerRef.current !== null) {
      window.clearTimeout(freezeFrameTimerRef.current);
      freezeFrameTimerRef.current = null;
    }
    setSeekFreezeFrame(null);
  }, []);

  const captureSeekFreezeFrame = useCallback(() => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
      return;
    }
    try {
      const maxWidth = 960;
      const scale = Math.min(1, maxWidth / video.videoWidth);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
      if (dataUrl && dataUrl.startsWith('data:image/')) {
        setSeekFreezeFrame(dataUrl);
        if (freezeFrameTimerRef.current !== null) {
          window.clearTimeout(freezeFrameTimerRef.current);
        }
        // Hard safety TTL: a freeze-frame snapshot can never stay stuck over live video
        freezeFrameTimerRef.current = window.setTimeout(() => {
          freezeFrameTimerRef.current = null;
          setSeekFreezeFrame(null);
        }, FREEZE_FRAME_MAX_MS);
      }
    } catch {
      // Ignore cross-origin or canvas snapshot failures
    }
  }, []);

  const commitColdTranscodeSeek = useCallback(
    (targetSeconds: number, options?: { forcePlay?: boolean; compat?: boolean }) => {
      const nextOffset = Math.max(0, Math.floor(targetSeconds));
      const video = videoRef.current;
      if (options?.forcePlay) {
        resumeAfterColdSeekRef.current = true;
      } else if (resumeAfterColdSeekRef.current === null && video) {
        resumeAfterColdSeekRef.current = !video.paused;
      }
      stallAutoRecoverAttemptedRef.current = false;
      setStallRecoveryVisible(false);
      captureSeekFreezeFrame();
      if (options?.compat) {
        setTranscodeCompatMode(true);
      }
      if (nextOffset === transcodeOffset) {
        // Force a fresh stream reload when seeking to the exact same integer offset
        setTranscodeSeekNonce((n) => n + 1);
      } else {
        setTranscodeOffset(nextOffset);
      }
      setCurrentTime(targetSeconds);
      syncLatestPlaybackSnapshot(targetSeconds);
      scheduleBufferingIndicator();
    },
    [
      captureSeekFreezeFrame,
      scheduleBufferingIndicator,
      syncLatestPlaybackSnapshot,
      transcodeOffset,
    ]
  );

  const handleManualStallRecovery = useCallback(() => {
    const video = videoRef.current;
    const resumeTarget = resolveSafeResumePosition({
      lastIntentionalSeek: lastIntentionalSeekRef.current,
      latestCurrentTime: latestPlaybackRef.current.currentTime || currentTime,
      videoCurrentTime: video && Number.isFinite(video.currentTime) ? video.currentTime : null,
      fallbackStart: hlsStartPositionRef.current,
      duration: latestPlaybackRef.current.duration || duration,
    });
    setStallRecoveryVisible(false);
    stallAutoRecoverAttemptedRef.current = true;
    resumeAfterColdSeekRef.current = true;
    hlsStartPositionRef.current = resumeTarget;
    setTranscodeCompatMode(true);
    setTranscodeOffset(Math.floor(resumeTarget));
    setTranscodeSeekNonce((n) => n + 1);
    setRetryNonce((n) => n + 1);
    scheduleBufferingIndicator(true);
  }, [currentTime, duration, scheduleBufferingIndicator]);

  const syncBufferedRange = useCallback(
    (video: HTMLVideoElement) => {
      const offset = isLegacyFmp4Transcode ? effectiveTranscodeBase : 0;
      const totalDur = isLegacyFmp4Transcode ? duration : video.duration || duration;
      const effectiveNow =
        offset + (Number.isFinite(video.currentTime) ? video.currentTime : 0);
      const next = computeBufferedTimelineRange(
        extractBufferedRanges(video.buffered),
        offset,
        effectiveNow,
        totalDur
      );
      setBufferedRange((prev) =>
        Math.abs(prev.startPercent - next.startPercent) < 0.15 &&
        Math.abs(prev.endPercent - next.endPercent) < 0.15
          ? prev
          : next
      );
    },
    [duration, effectiveTranscodeBase, isLegacyFmp4Transcode]
  );

  // When OSD transitions hidden -> visible, immediately sync exact playhead & buffer bar
  // so 1Hz hidden-OSD throttling never causes stale timecode or buffer display on reveal.
  useEffect(() => {
    if (!open || !osdVisible) return;
    if (pendingTranscodeSeekRef.current === null && !isScrubbingRef.current) {
      const latest = latestPlaybackRef.current.currentTime;
      if (Number.isFinite(latest) && latest > 0) {
        setCurrentTime((prev) => (Math.abs(latest - prev) >= 0.15 ? latest : prev));
      }
    }
    const video = videoRef.current;
    if (video) {
      syncBufferedRange(video);
    }
  }, [open, osdVisible, syncBufferedRange]);

  const handleToggleLiveTranslate = useCallback(() => {
    const next = toggleLiveTranslate();
    if (next === null) return;
    showTransientFeedback(
      next
        ? `${liveTranslatePairLabel}`
        : locale === 'en'
          ? 'Original subtitles'
          : 'Legenda original',
      { kind: 'subtitles' }
    );
  }, [liveTranslatePairLabel, locale, showTransientFeedback, toggleLiveTranslate]);

  const handleToggleAudioAssistedTranslation = useCallback(() => {
    setAudioAssistedTranslation((prev) => {
      const next = !prev;
      persistPrefs(
        next
          ? { audioAssistedSubtitleTranslation: true, subtitleTranslationMode: 'smart' }
          : { audioAssistedSubtitleTranslation: false }
      );
      showTransientFeedback(
        next
          ? locale === 'en'
            ? 'AI + Audio enabled'
            : locale === 'ja'
              ? 'AI音声翻訳オン'
              : 'IA + Áudio ativado'
          : locale === 'en'
            ? 'AI + Audio disabled'
            : locale === 'ja'
              ? 'AI音声翻訳オフ'
              : 'IA + Áudio desativado',
        { kind: 'subtitles' }
      );
      return next;
    });
  }, [locale, persistPrefs, showTransientFeedback]);

  const seekBy = useCallback(
    (deltaSeconds: number, label?: string, burstSide?: 'left' | 'right') => {
      const video = videoRef.current;
      if (!isNativeOsdMode) return;
      if (video && activeEpisode?.source === 'local' && !localFrameReadyRef.current) return;
      if (!video) {
        if (!activeEpisode?.previewDurationSeconds || duration <= 0) return;
        setCurrentTime((prev) => {
          const next = computeSeekTarget(prev, deltaSeconds, duration);
          syncLatestPlaybackSnapshot(next, { duration });
          return next;
        });
        if (burstSide) {
          triggerSeekBurst(burstSide, deltaSeconds);
        } else {
          showTransientFeedback(
            label ?? (deltaSeconds > 0 ? `+${deltaSeconds}s` : `${deltaSeconds}s`)
          );
        }
        revealOsd();
        return;
      }
      if (isLegacyFmp4Transcode) {
        const baseNow =
          pendingTranscodeSeekRef.current ??
          effectiveTranscodeBase +
            (Number.isFinite(video.currentTime) ? video.currentTime : 0);
        const target = computeSeekTarget(baseNow, deltaSeconds, duration);
        const localBufferedTarget = findBufferedLocalSeekTarget(
          extractBufferedRanges(video.buffered),
          effectiveTranscodeBase,
          target
        );

        if (localBufferedTarget !== null) {
          // Instant <15ms in-RAM seek — zero FFmpeg restart, zero network round-trip
          if (transcodeSeekDebounceRef.current !== null) {
            window.clearTimeout(transcodeSeekDebounceRef.current);
            transcodeSeekDebounceRef.current = null;
          }
          pendingTranscodeSeekRef.current = null;
          resumeAfterColdSeekRef.current = null;
          clearSeekFreezeFrame();
          video.currentTime = localBufferedTarget;
          setCurrentTime(target);
          syncLatestPlaybackSnapshot(target, { duration });
          clearBufferingIndicator();
        } else {
          // Cold transcode seek outside RAM buffer: coalesce rapid taps, preserve play/pause & freeze last frame
          if (resumeAfterColdSeekRef.current === null) {
            resumeAfterColdSeekRef.current = !video.paused;
          }
          pendingTranscodeSeekRef.current = target;
          setCurrentTime(target);
          syncLatestPlaybackSnapshot(target, { duration });
          if (transcodeSeekDebounceRef.current !== null) {
            window.clearTimeout(transcodeSeekDebounceRef.current);
          }
          transcodeSeekDebounceRef.current = window.setTimeout(() => {
            transcodeSeekDebounceRef.current = null;
            const commitTarget = pendingTranscodeSeekRef.current;
            pendingTranscodeSeekRef.current = null;
            if (commitTarget !== null) {
              commitColdTranscodeSeek(commitTarget);
            }
          }, TRANSCODE_SEEK_DEBOUNCE_MS);
        }
      } else {
        // Native direct playback AND segmented HLS (hls.js) both support exact
        // native `video.currentTime = target` without destroying <video>!
        const baseNow = resolveSeekByBaseTime({
          videoCurrentTime: Number.isFinite(video.currentTime) ? video.currentTime : null,
          isVideoSeeking: video.seeking,
          latestCurrentTime: latestPlaybackRef.current.currentTime,
          lastIntentionalSeek: lastIntentionalSeekRef.current,
        });
        const totalDur =
          Number.isFinite(video.duration) && video.duration > 0
            ? video.duration
            : duration;
        const target = computeSeekTarget(baseNow, deltaSeconds, totalDur);
        lastIntentionalSeekRef.current = { targetSeconds: target, atMs: Date.now() };
        hlsStartPositionRef.current = target;
        video.currentTime = target;
        setCurrentTime(target);
        syncLatestPlaybackSnapshot(target, { duration: totalDur });
        if (useHlsTranscode) {
          const isInRam =
            findBufferedLocalSeekTarget(
              extractBufferedRanges(video.buffered),
              0,
              target
            ) !== null;
          if (isInRam) {
            clearBufferingIndicator();
          }
        }
      }
      if (burstSide) {
        triggerSeekBurst(burstSide, deltaSeconds);
      } else {
        showTransientFeedback(
          label ?? (deltaSeconds > 0 ? `+${deltaSeconds}s` : `${deltaSeconds}s`)
        );
      }
      revealOsd();
    },
    [
      activeEpisode?.previewDurationSeconds,
      activeEpisode?.source,
      clearBufferingIndicator,
      clearSeekFreezeFrame,
      commitColdTranscodeSeek,
      duration,
      effectiveTranscodeBase,
      isLegacyFmp4Transcode,
      isNativeOsdMode,
      revealOsd,
      showTransientFeedback,
      syncLatestPlaybackSnapshot,
      triggerSeekBurst,
      useHlsTranscode,
    ]
  );

  const seekToTime = useCallback(
    (seconds: number) => {
      const video = videoRef.current;
      const total = isLegacyFmp4Transcode
        ? duration
        : (video && Number.isFinite(video.duration) && video.duration > 0
            ? video.duration
            : duration);
      if (!Number.isFinite(total) || total <= 0) return;
      const target = Math.max(0, Math.min(total, seconds));
      lastIntentionalSeekRef.current = { targetSeconds: target, atMs: Date.now() };
      hlsStartPositionRef.current = target;
      syncLatestPlaybackSnapshot(target, { duration: total });
      if (!video) {
        setCurrentTime(target);
        return;
      }
      if (isLegacyFmp4Transcode) {
        if (transcodeSeekDebounceRef.current !== null) {
          window.clearTimeout(transcodeSeekDebounceRef.current);
          transcodeSeekDebounceRef.current = null;
        }
        pendingTranscodeSeekRef.current = null;
        const localBufferedTarget = findBufferedLocalSeekTarget(
          extractBufferedRanges(video.buffered),
          effectiveTranscodeBase,
          target
        );
        if (localBufferedTarget !== null) {
          resumeAfterColdSeekRef.current = null;
          clearSeekFreezeFrame();
          video.currentTime = localBufferedTarget;
          setCurrentTime(target);
          clearBufferingIndicator();
          return;
        }
        commitColdTranscodeSeek(target);
      } else {
        video.currentTime = target;
        setCurrentTime(target);
      }
    },
    [
      clearBufferingIndicator,
      clearSeekFreezeFrame,
      commitColdTranscodeSeek,
      duration,
      effectiveTranscodeBase,
      isLegacyFmp4Transcode,
      syncLatestPlaybackSnapshot,
    ]
  );

  const seekToPercent = useCallback(
    (percent: number) => {
      const video = videoRef.current;
      const total = isLegacyFmp4Transcode
        ? duration
        : (video && Number.isFinite(video.duration) && video.duration > 0
            ? video.duration
            : duration);
      if (!Number.isFinite(total) || total <= 0) return;
      seekToTime((percent / 100) * total);
    },
    [duration, isLegacyFmp4Transcode, seekToTime]
  );

  const restartEpisode = useCallback(() => {
    clearEpisodeResume(episodeResumeKey);
    pendingResumeRef.current = null;
    lastIntentionalSeekRef.current = { targetSeconds: 0, atMs: Date.now() };
    hlsStartPositionRef.current = 0;
    syncLatestPlaybackSnapshot(0, { ended: false });
    setResumedBannerSeconds(null);
    const video = videoRef.current;
    if (isLegacyFmp4Transcode) {
      const localStart = video
        ? findBufferedLocalSeekTarget(
            extractBufferedRanges(video.buffered),
            effectiveTranscodeBase,
            0
          )
        : null;
      if (video && localStart !== null) {
        clearSeekFreezeFrame();
        video.currentTime = localStart;
        setCurrentTime(0);
        clearBufferingIndicator();
      } else {
        commitColdTranscodeSeek(0, { forcePlay: true });
      }
    } else if (video) {
      video.currentTime = 0;
      setCurrentTime(0);
    }
    showTransientFeedback('0:00');
    revealOsd();
  }, [
    clearBufferingIndicator,
    clearSeekFreezeFrame,
    commitColdTranscodeSeek,
    effectiveTranscodeBase,
    episodeResumeKey,
    isLegacyFmp4Transcode,
    revealOsd,
    showTransientFeedback,
    syncLatestPlaybackSnapshot,
  ]);

  const handleSetVolume = useCallback(
    (nextVol: number) => {
      const clamped = clampVolume(nextVol);
      const muted = clamped === 0;
      setVolume(clamped);
      setIsMuted(muted);
      persistPrefs({ volume: clamped, muted });
    },
    [persistPrefs]
  );

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      persistPrefs({ muted: next });
      const pct = next ? 0 : Math.round(volume * 100);
      showTransientFeedback(
        next ? t.cinemaPlayer.mute : `${pct}%`,
        { kind: next ? 'muted' : 'volume', meterPercent: pct }
      );
      return next;
    });
    revealOsd();
  }, [persistPrefs, revealOsd, showTransientFeedback, t.cinemaPlayer.mute, volume]);

  const adjustVolume = useCallback(
    (delta: number) => {
      setVolume((prev) => {
        const next = clampVolume(prev + delta);
        const muted = next === 0;
        const pct = Math.round(next * 100);
        setIsMuted(muted);
        persistPrefs({ volume: next, muted });
        showTransientFeedback(`${pct}%`, {
          kind: muted ? 'muted' : 'volume',
          meterPercent: pct,
        });
        return next;
      });
      revealOsd();
    },
    [persistPrefs, revealOsd, showTransientFeedback]
  );

  const handleSelectPlaybackRate = useCallback(
    (speed: PlaybackSpeed) => {
      setPlaybackRate(speed);
      persistPrefs({ playbackRate: speed });
      showTransientFeedback(`${speed}×`, { kind: 'speed' });
    },
    [persistPrefs, showTransientFeedback]
  );

  const handleToggleAutoplay = useCallback(() => {
    setAutoplayNext((prev) => {
      const next = !prev;
      persistPrefs({ autoplayNext: next });
      showTransientFeedback(
        `${t.cinemaPlayer.autoplayNext}: ${next ? t.cinemaPlayer.on : t.cinemaPlayer.off}`
      );
      return next;
    });
  }, [persistPrefs, showTransientFeedback, t.cinemaPlayer]);

  const handleSelectSeekInterval = useCallback(
    (seconds: SeekIntervalSeconds) => {
      setSeekIntervalSeconds(seconds);
      persistPrefs({ seekIntervalSeconds: seconds });
      showTransientFeedback(`±${seconds}s`);
    },
    [persistPrefs, showTransientFeedback]
  );

  const handleSelectSubtitleSize = useCallback(
    (size: SubtitleFontSize) => {
      setSubtitleSize(size);
      persistPrefs({ subtitleSize: size });
    },
    [persistPrefs]
  );

  const handleSelectSubtitleStyle = useCallback(
    (style: SubtitleVisualStyle) => {
      setSubtitleStyle(style);
      persistPrefs({ subtitleStyle: style });
    },
    [persistPrefs]
  );

  const handleSelectSubtitleFontFamily = useCallback(
    (font: SubtitleFontFamily) => {
      setSubtitleFontFamily(font);
      persistPrefs({ subtitleFontFamily: font });
    },
    [persistPrefs]
  );

  const handleSelectSubtitleColor = useCallback(
    (color: SubtitleTextColor) => {
      setSubtitleColor(color);
      persistPrefs({ subtitleColor: color });
    },
    [persistPrefs]
  );

  const handleSelectSubtitleBottomPosition = useCallback(
    (position: SubtitleBottomPosition) => {
      setSubtitleBottomPosition(position);
      persistPrefs({ subtitleBottomPosition: position });
    },
    [persistPrefs]
  );

  const handleApplyCaptionPreset = useCallback(
    (preset: AppleCaptionPreset) => {
      const p = preset.patch;
      setSubtitleSize(p.subtitleSize);
      setSubtitleStyle(p.subtitleStyle);
      setSubtitleFontFamily(p.subtitleFontFamily);
      setSubtitleColor(p.subtitleColor);
      setSubtitleBottomPosition(p.subtitleBottomPosition);
      persistPrefs(p);
      showTransientFeedback(preset.labels[locale], { kind: 'subtitles' });
    },
    [locale, persistPrefs, showTransientFeedback]
  );

  const handleSelectChapter = useCallback(
    (chapter: CinemaChapter) => {
      seekToTime(chapter.startSeconds);
      showTransientFeedback(`${chapter.title} · ${formatVideoTime(chapter.startSeconds)}`);
      revealOsd();
    },
    [revealOsd, seekToTime, showTransientFeedback]
  );

  const applySubtitleOffset = useCallback(
    (nextOffset: number) => {
      const clamped = Math.max(
        -15,
        Math.min(15, Math.round(nextOffset * 20) / 20)
      );
      const clean = Object.is(clamped, -0) ? 0 : clamped;
      setSubtitleOffsetSeconds(clean);
      if (episodeResumeKey) {
        saveEpisodeSubtitleOffset(episodeResumeKey, clean);
      }
      return clean;
    },
    [episodeResumeKey]
  );

  const handleAdjustSubtitleOffset = useCallback(
    (deltaSeconds: number) => {
      setSubtitleOffsetSeconds((prev) => {
        const next = Math.max(
          -15,
          Math.min(15, Math.round((prev + deltaSeconds) * 100) / 100)
        );
        const clean = Object.is(next, -0) ? 0 : next;
        if (episodeResumeKey) {
          saveEpisodeSubtitleOffset(episodeResumeKey, clean);
        }
        return clean;
      });
    },
    [episodeResumeKey]
  );

  const handleSnapSyncNow = useCallback(() => {
    const snapped = computeSnapToDialogueOffset(
      activeSubtitleCues,
      currentTime,
      subtitleOffsetSeconds,
      12
    );
    if (snapped === null) {
      setAutoSyncStatus({
        tone: 'warning',
        text:
          locale === 'pt-BR'
            ? 'Nenhuma fala próxima ao segundo atual para alinhar.'
            : 'No nearby dialogue cue found to snap.',
      });
      return;
    }
    const clean = applySubtitleOffset(snapped);
    const sign = clean > 0 ? '+' : '';
    const msg =
      locale === 'pt-BR'
        ? `Alinhado agora (${sign}${clean.toFixed(2)}s)`
        : `Snapped now (${sign}${clean.toFixed(2)}s)`;
    setAutoSyncStatus({ tone: 'success', text: msg });
    showTransientFeedback(msg, { kind: 'subtitles' });
  }, [
    activeSubtitleCues,
    applySubtitleOffset,
    currentTime,
    locale,
    showTransientFeedback,
    subtitleOffsetSeconds,
  ]);

  const handleRunAutoSync = useCallback(async () => {
    if (autoSyncBusy || activeSubtitleCues.length < 2 || !activeEpisode) return;

    autoSyncAbortRef.current?.abort();
    const controller = new AbortController();
    autoSyncAbortRef.current = controller;

    setAutoSyncBusy(true);
    setAutoSyncStatus(null);

    try {
      const dialogueCues = activeSubtitleCues.filter((c) => !c.isSign);
      const syncPool = dialogueCues.length >= 2 ? dialogueCues : activeSubtitleCues;
      const win = selectAutoSyncAnalysisWindow(
        syncPool,
        currentTime,
        duration,
        90
      );
      let result: SubtitleAutoSyncResult | null = null;

      if (activeEpisode.source === 'drive' && driveSession?.ticket) {
        const endpoint =
          driveSession.subtitleAutoSyncUrl ||
          buildApiUrl('/api/drive/subtitle-autosync');
        // Prioritize dialogue cues inside & near the analysis window so dense ASS episodes never truncate them
        const windowMin = Math.max(0, win.startSeconds - 30);
        const windowMax = win.startSeconds + win.durationSeconds + 30;
        const prioritizedCues = [
          ...syncPool.filter(
            (c) => c.endSeconds >= windowMin && c.startSeconds <= windowMax
          ),
          ...syncPool.filter(
            (c) => c.endSeconds < windowMin || c.startSeconds > windowMax
          ),
        ].slice(0, 1400);

        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            ticket: driveSession.ticket,
            windowStartSeconds: win.startSeconds,
            windowDurationSeconds: win.durationSeconds,
            audioStreamIndex: selectedAudioStream,
            cues: prioritizedCues.map((c) => ({
              startSeconds: c.startSeconds,
              endSeconds: c.endSeconds,
              text: c.lines.join(' '),
              isSign: Boolean(c.isSign),
            })),
          }),
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error(`Auto-sync failed (${response.status})`);
        }
        result = (await response.json()) as SubtitleAutoSyncResult;
      } else if (activeEpisode.source === 'local' && activeEpisode.localUrl) {
        if (
          activeEpisode.sizeBytes !== null &&
          activeEpisode.sizeBytes > 180 * 1024 * 1024
        ) {
          setAutoSyncStatus({
            tone: 'warning',
            text:
              locale === 'pt-BR'
                ? 'Arquivo local muito grande para análise no navegador. Use "Alinhar agora".'
                : 'Local file too large for in-browser audio decode. Use "Snap now".',
          });
          return;
        }
        const res = await fetch(activeEpisode.localUrl, {
          signal: controller.signal,
        });
        const arrayBuf = await res.arrayBuffer();
        if (controller.signal.aborted) return;
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext;
        const audioCtx = new AudioCtx();
        try {
          const decoded = await audioCtx.decodeAudioData(arrayBuf.slice(0));
          const ch0 = decoded.getChannelData(0);
          const startSample = Math.min(
            ch0.length,
            Math.max(0, Math.floor(win.startSeconds * decoded.sampleRate))
          );
          const endSample = Math.min(
            ch0.length,
            startSample + Math.floor(win.durationSeconds * decoded.sampleRate)
          );
          const slice = ch0.subarray(startSample, endSample);
          const vad = extractAudioVoiceActivityFromFloat32(
            slice,
            decoded.sampleRate
          );
          result = computeSubtitleAutoSyncOffset({
            audioVad: vad,
            cues: activeSubtitleCues,
            windowStartSeconds: win.startSeconds,
          });
        } finally {
          void audioCtx.close().catch(() => {});
        }
      } else {
        setAutoSyncStatus({
          tone: 'warning',
          text:
            locale === 'pt-BR'
              ? 'Reproduza o episódio no Player OSD para usar o Auto Sync de áudio.'
              : 'Play the episode in OSD Player to run audio Auto Sync.',
        });
        return;
      }

      if (controller.signal.aborted || !result) return;

      if (!result.reliable) {
        setAutoSyncStatus({
          tone: 'warning',
          text:
            locale === 'pt-BR'
              ? 'Pouca fala detectada neste trecho. Avance para um diálogo ou use "Alinhar agora".'
              : 'Low speech confidence in this section. Seek to dialogue or use "Snap now".',
        });
        return;
      }

      // Zero out tiny sub-100ms jitter so synced embedded tracks read cleanly as 0.00s
      const snappedResultOffset =
        Math.abs(result.offsetSeconds) <= 0.1 ? 0 : result.offsetSeconds;
      const clean = applySubtitleOffset(snappedResultOffset);
      const sign = clean > 0 ? '+' : '';
      const pct = Math.round(result.confidence * 100);
      const msg =
        clean === 0
          ? locale === 'pt-BR'
            ? `Sincronizada (0.00s · ${pct}%)`
            : `In sync (0.00s · ${pct}%)`
          : locale === 'pt-BR'
            ? `Sincronizado (${sign}${clean.toFixed(2)}s · ${pct}%)`
            : `Synced (${sign}${clean.toFixed(2)}s · ${pct}%)`;
      setAutoSyncStatus({ tone: 'success', text: msg });
      showTransientFeedback(msg, { kind: 'subtitles' });
    } catch (err) {
      if (controller.signal.aborted || (err as Error)?.name === 'AbortError') {
        return;
      }
      setAutoSyncStatus({
        tone: 'error',
        text:
          locale === 'pt-BR'
            ? 'Não foi possível analisar o áudio agora. Tente novamente ou use "Alinhar agora".'
            : 'Unable to analyze audio right now. Retry or use "Snap now".',
      });
    } finally {
      if (autoSyncAbortRef.current === controller) {
        autoSyncAbortRef.current = null;
        setAutoSyncBusy(false);
      }
    }
  }, [
    activeEpisode,
    activeSubtitleCues,
    applySubtitleOffset,
    autoSyncBusy,
    currentTime,
    driveSession?.subtitleAutoSyncUrl,
    driveSession?.ticket,
    duration,
    locale,
    selectedAudioStream,
    showTransientFeedback,
  ]);

  const handleToggleVideoFit = useCallback(() => {
    setVideoFitMode((prev) => {
      const next: VideoFitMode = prev === 'contain' ? 'cover' : 'contain';
      persistPrefs({ videoFitMode: next });
      showTransientFeedback(
        next === 'cover' ? t.cinemaPlayer.fitFill : t.cinemaPlayer.fitOriginal
      );
      return next;
    });
    revealOsd();
  }, [persistPrefs, revealOsd, showTransientFeedback, t.cinemaPlayer]);

  const handleSelectAudioStream = useCallback(
    (streamIndex: number | null, label: string) => {
      hlsStartPositionRef.current = Math.max(
        0,
        latestPlaybackRef.current.currentTime || currentTime
      );
      setSelectedAudioStream(streamIndex);
      if (
        activeEpisode?.source === 'drive' &&
        (driveSession?.hlsPlaylistUrl || driveSession?.transcodeUrl) &&
        streamIndex !== null
      ) {
        if (copyEligible.current && playbackModeRef.current === 'direct') {
          setRemux(true);
          setTranscodeOffset(Math.floor(hlsStartPositionRef.current));
        }
        setPlaybackMode('transcode');
        if (isLegacyFmp4Transcode) {
          commitColdTranscodeSeek(Math.max(0, currentTime));
        } else {
          scheduleBufferingIndicator();
        }
      }
      showTransientFeedback(label);
    },
    [
      activeEpisode?.source,
      commitColdTranscodeSeek,
      currentTime,
      driveSession?.hlsPlaylistUrl,
      driveSession?.transcodeUrl,
      isLegacyFmp4Transcode,
      scheduleBufferingIndicator,
      showTransientFeedback,
    ]
  );

  const handleSelectSubtitle = useCallback(
    (id: string | null, label: string) => {
      userChoseSubtitleRef.current = true;
      if (id) {
        lastActiveSubtitleIdRef.current = id;
      }
      setActiveSubtitleId(id);
      showTransientFeedback(
        id
          ? interpolate(t.cinemaPlayer.subtitleLoaded, { label })
          : `${t.cinemaPlayer.subtitles}: ${t.cinemaPlayer.subtitlesOff}`
      );
    },
    [showTransientFeedback, t.cinemaPlayer]
  );

  const toggleSubtitlesShortcut = useCallback(() => {
    userChoseSubtitleRef.current = true;
    if (activeSubtitleId) {
      lastActiveSubtitleIdRef.current = activeSubtitleId;
      setActiveSubtitleId(null);
      showTransientFeedback(
        `${t.cinemaPlayer.subtitles}: ${t.cinemaPlayer.subtitlesOff}`
      );
      revealOsd();
      return;
    }

    const candidate =
      (lastActiveSubtitleIdRef.current &&
        subtitleOptions.find((opt) => opt.id === lastActiveSubtitleIdRef.current)) ||
      pickSubtitleOption(
        subtitleOptions,
        resolveSubtitleMatchTokens(
          loadPlayerPreferences(undefined, profileId).preferredSubtitleLang,
          locale
        )
      );

    if (candidate) {
      setActiveSubtitleId(candidate.id);
      lastActiveSubtitleIdRef.current = candidate.id;
      showTransientFeedback(
        interpolate(t.cinemaPlayer.subtitleLoaded, { label: candidate.label })
      );
      revealOsd();
    } else {
      setSettingsView('subtitles');
      setSettingsOpen(true);
      setEpisodesOpen(false);
      revealOsd();
    }
  }, [
    activeSubtitleId,
    locale,
    profileId,
    revealOsd,
    showTransientFeedback,
    subtitleOptions,
    t.cinemaPlayer,
  ]);

  const handleSubtitleFileSelected = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file) return;
      const validation = validateExternalSubtitleFile(file);
      if (!validation.ok) {
        const message =
          validation.reason === 'too_large'
            ? locale === 'pt-BR'
              ? 'Legenda excede o limite de 4 MB'
              : locale === 'ja'
                ? '字幕ファイルが4MBの上限を超えています'
                : 'Subtitle file exceeds the 4 MB limit'
            : validation.reason === 'invalid_extension'
              ? locale === 'pt-BR'
                ? 'Formato não suportado (use .srt, .vtt, .ass ou .ssa)'
                : locale === 'ja'
                  ? '未対応の形式です（.srt / .vtt / .ass / .ssa）'
                  : 'Unsupported subtitle format (use .srt, .vtt, .ass, or .ssa)'
              : locale === 'pt-BR'
                ? 'Arquivo de legenda vazio'
                : locale === 'ja'
                  ? '字幕ファイルが空です'
                  : 'Subtitle file is empty';
        showTransientFeedback(message);
        return;
      }
      try {
        const rawText = decodeSubtitleBytes(await file.arrayBuffer());
        if (parseSubtitlesToCues(rawText).length === 0) {
          showTransientFeedback(
            locale === 'pt-BR'
              ? 'Nenhuma legenda válida encontrada no arquivo'
              : locale === 'ja'
                ? '有効な字幕データが見つかりませんでした'
                : 'No valid subtitle cues found in file'
          );
          return;
        }
        const rawBase = file.name.replace(/\.(srt|vtt|ass|ssa)$/i, '') || file.name;
        const langMatch = rawBase.match(/(?:[._\-\s\[(])(pt-br|pt_br|pt|en-us|en|ja|jp|es|fr|de)(?:[\])\s]*)$/i);
        const langMap: Record<string, string> = {
          'pt-br': 'Português (BR)',
          pt_br: 'Português (BR)',
          pt: 'Português',
          'en-us': 'English',
          en: 'English',
          ja: '日本語',
          jp: '日本語',
          es: 'Español',
          fr: 'Français',
          de: 'Deutsch',
        };
        const cleanLabel =
          (langMatch && langMap[langMatch[1].toLowerCase()]) ||
          formatCleanEpisodeTitle(rawBase, animeTitle) ||
          rawBase;
        const nextOption: CinemaSubtitleOption = {
          id: `external-${Date.now()}`,
          label: cleanLabel,
          url: '',
          source: 'external',
          rawText,
        };
        userChoseSubtitleRef.current = true;
        setExternalSubtitles((prev) => [...prev, nextOption]);
        setActiveSubtitleId(nextOption.id);
        lastActiveSubtitleIdRef.current = nextOption.id;
        showTransientFeedback(
          interpolate(t.cinemaPlayer.subtitleLoaded, { label: cleanLabel })
        );
      } catch {
        showTransientFeedback(
          locale === 'pt-BR'
            ? 'Não foi possível ler o arquivo de legenda'
            : locale === 'ja'
              ? '字幕ファイルを読み込めませんでした'
              : 'Could not read subtitle file'
        );
      }
    },
    [animeTitle, locale, showTransientFeedback, t.cinemaPlayer]
  );

  const toggleFullscreen = useCallback(async () => {
    const node = containerRef.current;
    if (!node) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (node.requestFullscreen) {
        await node.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen permission rejections
    }
    revealOsd();
  }, [revealOsd]);

  const togglePictureInPicture = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !canUsePiP) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (video.requestPictureInPicture) {
        await video.requestPictureInPicture();
      }
    } catch {
      // Ignore PiP rejections
    }
  }, [canUsePiP]);

  const handlePlayNext = useCallback(() => {
    if (!nextEpisode) return;
    flushCurrentResume();
    if (activeEpisode?.episodeNumber && activeEpisode.episodeNumber > episodesWatched) {
      void onMarkEpisodeWatched(activeEpisode.episodeNumber);
    }
    setAutoPlayCountdown(null);
    onSelectEpisode(nextEpisode);
  }, [
    activeEpisode?.episodeNumber,
    episodesWatched,
    flushCurrentResume,
    nextEpisode,
    onMarkEpisodeWatched,
    onSelectEpisode,
  ]);

  const handleDismissFallbackIntro = useCallback(() => {
    setSkipIntroDismissed(true);
  }, []);

  const {
    chapters,
    activeChapter,
    verifiedActiveChapter,
    verifiedHoverChapter,
    skippableChapter,
    customChapterMarks,
    dismissSkippableChapter,
    handleJumpRelativeChapter,
    handleBookmarkCurrentMoment,
    handleDeleteCustomChapter,
    handleSkipActiveChapter,
  } = useCinemaChapters({
    open,
    episodeId: activeEpisode?.id ?? null,
    episodeNumber: activeEpisode?.episodeNumber ?? null,
    episodeResumeKey,
    animeTitle,
    malId,
    probedChapters,
    duration,
    currentTime,
    hoverTime,
    locale,
    hasNextEpisode: Boolean(nextEpisode),
    seekToTime,
    seekBy,
    playNextEpisode: handlePlayNext,
    showTransientFeedback,
    revealOsd,
    onDismissFallbackIntro: handleDismissFallbackIntro,
  });

  const handlePlayPrevious = useCallback(() => {
    if (!previousEpisode) return;
    flushCurrentResume();
    setAutoPlayCountdown(null);
    onSelectEpisode(previousEpisode);
  }, [flushCurrentResume, onSelectEpisode, previousEpisode]);

  const handleExitPlayer = useCallback(() => {
    flushCurrentResume();
    if (document.pictureInPictureElement && typeof document.exitPictureInPicture === 'function') {
      void document.exitPictureInPicture().catch(() => {});
    }
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
    onClose();
  }, [flushCurrentResume, onClose]);

  const handleToggleStreamMode = useCallback(() => {
    setFallbackNotice(null);
    setStreamError(false);
    setHlsFallbackToFmp4(false);
    hlsStartPositionRef.current = 0;
    setTranscodeOffset(0);
    setSelectedAudioStream(null);
    setPlaybackMode((prev) => {
      if (prev === 'cloud') {
        if (!driveSession && activeEpisode?.source === 'drive') {
          setRetryNonce((n) => n + 1);
        }
        return 'direct';
      }
      return 'cloud';
    });
  }, [activeEpisode?.source, driveSession]);

  // Browser & OS platform integration (Media Session, Screen Wake Lock, mid-stream offline recovery)
  const handleRecoverStreamReload = useCallback((resumeAt: number) => {
    hlsStartPositionRef.current = resumeAt;
    pendingResumeRef.current = resumeAt > 2 ? resumeAt : null;
    setStreamError(false);
    setIsBuffering(true);
    setRetryNonce((prev) => prev + 1);
  }, []);

  useCinemaPlatformIntegration({
    open,
    locale,
    activeEpisodeId: activeEpisode?.id ?? null,
    activeEpisodeName: activeEpisode?.name ?? null,
    episodeSource: activeEpisode?.source ?? 'local',
    animeTitle,
    coverUrl,
    episodeHeadline,
    isPlaying,
    duration,
    currentTime,
    effectivePlaybackRate,
    seekIntervalSeconds,
    hasNextEpisode: Boolean(nextEpisode),
    hasPreviousEpisode: Boolean(previousEpisode),
    playbackMode,
    useHlsTranscode,
    hasStreamError: Boolean(streamError),
    isBuffering,
    videoRef,
    hlsInstanceRef,
    onSeekBy: seekBy,
    onSeekToTime: seekToTime,
    onPlayNext: handlePlayNext,
    onPlayPrevious: handlePlayPrevious,
    onSetFallbackNotice: setFallbackNotice,
    onRecoverStreamReload: handleRecoverStreamReload,
  });

  // WCAG 2.1 modal focus containment & restoration on close
  useEffect(() => {
    if (!open) return;
    const previouslyFocused =
      typeof document !== 'undefined'
        ? (document.activeElement as HTMLElement | null)
        : null;

    const rafId = window.requestAnimationFrame(() => {
      const root = containerRef.current;
      if (!root) return;
      if (!root.contains(document.activeElement)) {
        // Not the first button: that is Close, and Space would exit instead of pausing.
        root.focus({ preventScroll: true });
      }
    });

    return () => {
      window.cancelAnimationFrame(rafId);
      if (previouslyFocused && previouslyFocused.isConnected) {
        try {
          previouslyFocused.focus({ preventScroll: true });
        } catch {
          // Ignore unfocusable elements
        }
      }
    };
  }, [open]);

  // Keyboard shortcuts (Apple TV+ / Netflix / Crunchyroll ergonomics)
  useCinemaKeyboardShortcuts({
    open,
    containerRef,
    state: {
      shortcutsOpen,
      settingsOpen,
      settingsView,
      chaptersOpen,
      episodesOpen,
      hasActiveSubtitle: Boolean(activeSubtitleOption),
      hasEpisodes: episodes.length > 0,
      hasNextEpisode: Boolean(nextEpisode),
      hasPreviousEpisode: Boolean(previousEpisode),
      canUsePiP,
      isPlaying,
      isNativeOsdMode,
      duration,
    },
    onAction: (action) => {
      switch (action.type) {
        case 'closeShortcuts':
          setShortcutsOpen(false);
          return;
        case 'settingsBackToRoot':
          setSettingsView('root');
          return;
        case 'closeSettings':
          setSettingsOpen(false);
          return;
        case 'closeChapters':
          setChaptersOpen(false);
          return;
        case 'closeEpisodes':
          setEpisodesOpen(false);
          return;
        case 'exitPlayer':
          handleExitPlayer();
          return;
        case 'toggleShortcuts':
          setShortcutsOpen((prev) => !prev);
          setSettingsOpen(false);
          setChaptersOpen(false);
          setEpisodesOpen(false);
          return;
        case 'togglePlay':
          togglePlay();
          return;
        case 'jumpChapter':
          handleJumpRelativeChapter(action.direction);
          return;
        case 'seekRelative':
          seekBy(
            action.direction * seekIntervalSeconds,
            undefined,
            action.direction < 0 ? 'left' : 'right'
          );
          return;
        case 'adjustVolume':
          adjustVolume(action.delta);
          return;
        case 'toggleMute':
          toggleMute();
          return;
        case 'toggleSubtitles':
          toggleSubtitlesShortcut();
          return;
        case 'toggleLiveTranslate':
          handleToggleLiveTranslate();
          return;
        case 'toggleChapters':
          setChaptersOpen((prev) => !prev);
          setSettingsOpen(false);
          setEpisodesOpen(false);
          setShortcutsOpen(false);
          return;
        case 'bookmarkMoment':
          handleBookmarkCurrentMoment();
          return;
        case 'toggleVideoFit':
          handleToggleVideoFit();
          return;
        case 'toggleFullscreen':
          void toggleFullscreen();
          return;
        case 'skipActiveChapter':
          handleSkipActiveChapter();
          return;
        case 'toggleEpisodes':
          setEpisodesOpen((prev) => !prev);
          setSettingsOpen(false);
          setChaptersOpen(false);
          setShortcutsOpen(false);
          return;
        case 'playNextEpisode':
          handlePlayNext();
          return;
        case 'playPreviousEpisode':
          handlePlayPrevious();
          return;
        case 'togglePictureInPicture':
          void togglePictureInPicture();
          return;
        case 'toggleOsd':
          setOsdVisible((prev) => {
            const next = !prev;
            if (next) {
              scheduleOsdHide(isPlaying);
            } else {
              if (hideTimerRef.current !== null) {
                window.clearTimeout(hideTimerRef.current);
                hideTimerRef.current = null;
              }
              setSettingsOpen(false);
              setEpisodesOpen(false);
              showTransientFeedback(
                locale === 'pt-BR'
                  ? 'Controles ocultos (H)'
                  : locale === 'ja'
                    ? 'OSD を非表示 (H)'
                    : 'Controls hidden (H)',
                { kind: 'hide' }
              );
            }
            return next;
          });
          return;
        case 'stepSpeed':
          handleSelectPlaybackRate(stepPlaybackSpeed(playbackRate, action.direction));
          return;
        case 'stepFrame': {
          const frameDelta = action.direction > 0 ? 1 / 24 : -1 / 24;
          const label = action.direction > 0 ? '+1f' : '-1f';
          const video = videoRef.current;
          if (video && playbackMode === 'direct') {
            const target = Math.max(
              0,
              Math.min(duration || Infinity, video.currentTime + frameDelta)
            );
            video.currentTime = target;
            setCurrentTime(target);
            showTransientFeedback(label);
          } else if (video && playbackMode === 'transcode') {
            const absTarget = Math.max(
              0,
              Math.min(
                duration || Infinity,
                effectiveTranscodeBase + video.currentTime + frameDelta
              )
            );
            const localHit = findBufferedLocalSeekTarget(
              extractBufferedRanges(video.buffered),
              effectiveTranscodeBase,
              absTarget,
              0.05
            );
            if (localHit !== null) {
              video.currentTime = localHit;
              setCurrentTime(absTarget);
              showTransientFeedback(label);
            }
          }
          return;
        }
        case 'seekPercentDigit': {
          const target = computeNumberKeySeekTarget(action.digit, duration);
          if (target !== null) {
            seekToTime(target);
            showTransientFeedback(`${action.digit * 10}% · ${formatVideoTime(target)}`);
          }
          return;
        }
      }
    },
  });

  // Scrubber pointer math (cached bounding rect + rAF-coalesced hover updates)
  const isScrubbingRef = useRef(false);
  const timelineRectRef = useRef<{ left: number; width: number } | null>(null);
  const scrubHoverRafRef = useRef<number | null>(null);
  const pendingScrubClientXRef = useRef<number | null>(null);
  const lastHoverPercentRef = useRef<number | null>(null);

  useEffect(() => {
    timelineRectRef.current = null;
    if (!open) {
      isScrubbingRef.current = false;
    }
  }, [videoStageBounds.width, open]);

  useEffect(() => {
    return () => {
      if (scrubHoverRafRef.current !== null) {
        window.cancelAnimationFrame(scrubHoverRafRef.current);
        scrubHoverRafRef.current = null;
      }
    };
  }, []);

  const cancelPendingScrubHover = () => {
    pendingScrubClientXRef.current = null;
    if (scrubHoverRafRef.current !== null) {
      window.cancelAnimationFrame(scrubHoverRafRef.current);
      scrubHoverRafRef.current = null;
    }
  };

  const refreshTimelineRect = () => {
    const bar = timelineRef.current;
    if (!bar) {
      timelineRectRef.current = null;
      return null;
    }
    const rect = bar.getBoundingClientRect();
    if (rect.width <= 0) {
      timelineRectRef.current = null;
      return null;
    }
    const cached = { left: rect.left, width: rect.width };
    timelineRectRef.current = cached;
    return cached;
  };

  const computePointerPercent = (clientX: number, forceRefresh = false) => {
    const rect =
      (!forceRefresh && timelineRectRef.current) || refreshTimelineRect();
    if (!rect || rect.width <= 0) return 0;
    return Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
  };

  const handleTimelinePointerEnter = () => {
    refreshTimelineRect();
  };

  const handleTimelinePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    cancelPendingScrubHover();
    e.currentTarget.setPointerCapture(e.pointerId);
    isScrubbingRef.current = true;
    setIsScrubbing(true);
    const pct = computePointerPercent(e.clientX, true);
    lastHoverPercentRef.current = pct;
    setHoverPercent(pct);
    if (duration > 0) {
      const target = (pct / 100) * duration;
      setHoverTime(target);
      if (playbackMode === 'transcode') {
        setCurrentTime(target);
      } else {
        seekToPercent(pct);
      }
    }
  };

  const handleTimelinePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    pendingScrubClientXRef.current = e.clientX;
    if (scrubHoverRafRef.current !== null) return;
    scrubHoverRafRef.current = window.requestAnimationFrame(() => {
      scrubHoverRafRef.current = null;
      const clientX = pendingScrubClientXRef.current;
      if (clientX === null) return;
      const scrubbingNow = isScrubbingRef.current;
      const pct = computePointerPercent(clientX);
      if (
        !shouldCommitScrubHoverUpdate(lastHoverPercentRef.current, pct, scrubbingNow)
      ) {
        return;
      }
      lastHoverPercentRef.current = pct;
      setHoverPercent(pct);
      if (duration > 0) {
        const target = (pct / 100) * duration;
        setHoverTime(target);
        if (scrubbingNow) {
          if (playbackMode === 'transcode') {
            setCurrentTime(target);
          } else {
            seekToPercent(pct);
          }
        }
      }
    });
  };

  const handleTimelinePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    cancelPendingScrubHover();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const wasScrubbing = isScrubbingRef.current;
    isScrubbingRef.current = false;
    if (wasScrubbing && playbackMode === 'transcode' && duration > 0) {
      const pct = computePointerPercent(e.clientX, true);
      seekToPercent(pct);
    }
    timelineRectRef.current = null;
    setIsScrubbing(false);
  };

  const handleTimelinePointerCancel = (e: ReactPointerEvent<HTMLDivElement>) => {
    cancelPendingScrubHover();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    isScrubbingRef.current = false;
    timelineRectRef.current = null;
    lastHoverPercentRef.current = null;
    setHoverTime(null);
    setIsScrubbing(false);
  };

  const handleTimelinePointerLeave = () => {
    cancelPendingScrubHover();
    timelineRectRef.current = null;
    if (!isScrubbingRef.current) {
      lastHoverPercentRef.current = null;
      setHoverTime(null);
    }
  };

  // Hold-to-2x speed on video stage + remember pointer modality (touch vs mouse)
  const handleStagePointerDown = (e: ReactPointerEvent<HTMLVideoElement>) => {
    lastPointerTypeRef.current = e.pointerType || 'mouse';
    if (!isNativeOsdMode || !isPlaying || settingsOpen || episodesOpen || shortcutsOpen) {
      return;
    }
    if (holdSpeedTimerRef.current !== null) {
      window.clearTimeout(holdSpeedTimerRef.current);
    }
    holdSpeedTimerRef.current = window.setTimeout(() => {
      suppressNextClickRef.current = true;
      setHoldSpeedActive(true);
    }, 380);
  };

  const cancelHoldSpeed = () => {
    if (holdSpeedTimerRef.current !== null) {
      window.clearTimeout(holdSpeedTimerRef.current);
      holdSpeedTimerRef.current = null;
    }
    if (holdSpeedActive) {
      setHoldSpeedActive(false);
    }
  };

  const handleStageDoubleClick = (e: React.MouseEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientX - rect.left) / Math.max(1, rect.width);
    if (ratio < 0.32) {
      seekBy(-seekIntervalSeconds, undefined, 'left');
    } else if (ratio > 0.68) {
      seekBy(seekIntervalSeconds, undefined, 'right');
    } else {
      void toggleFullscreen();
    }
  };

  const handleCloseChaptersMenu = useCallback(() => {
    setChaptersOpen(false);
  }, []);

  const handleCloseSettingsMenu = useCallback(() => {
    setSettingsOpen(false);
    setSettingsView('root');
  }, []);

  const handleResetSubtitleOffsetAndStatus = useCallback(() => {
    applySubtitleOffset(0);
    setAutoSyncStatus(null);
  }, [applySubtitleOffset]);

  const handleTriggerRunAutoSync = useCallback(() => {
    void handleRunAutoSync();
  }, [handleRunAutoSync]);

  const handleRequestLoadSubtitleFile = useCallback(() => {
    subtitleInputRef.current?.click();
  }, []);

  const handleOpenShortcutsFromMenu = useCallback(() => {
    setShortcutsOpen(true);
  }, []);

  const handlePointerEnterTopBar = useCallback(() => {
    pointerOverControlsRef.current = true;
  }, []);

  const handlePointerLeaveTopBar = useCallback(() => {
    pointerOverControlsRef.current = false;
    scheduleOsdHide(isPlaying);
  }, [scheduleOsdHide, isPlaying]);

  const handleToggleFullscreenClick = useCallback(() => {
    void toggleFullscreen();
  }, [toggleFullscreen]);

  const handleTogglePiPClick = useCallback(() => {
    void togglePictureInPicture();
  }, [togglePictureInPicture]);

  const handleMarkCurrentEpisodeWatched = useCallback(() => {
    if (markableEpisodeNumber === null) return;
    void onMarkEpisodeWatched(markableEpisodeNumber);
  }, [markableEpisodeNumber, onMarkEpisodeWatched]);

  const topBarLabels = useMemo(
    () => ({
      closePlayer: t.cinemaPlayer.closePlayer,
      enterFullscreen: t.cinemaPlayer.enterFullscreen,
      exitFullscreen: t.cinemaPlayer.exitFullscreen,
      pictureInPicture: t.cinemaPlayer.pictureInPicture,
      fitOriginal: t.cinemaPlayer.fitOriginal,
      fitFill: t.cinemaPlayer.fitFill,
      switchToDirectPlayer: t.cinemaPlayer.switchToDirectPlayer,
      mute: t.cinemaPlayer.mute,
      unmute: t.cinemaPlayer.unmute,
      volumeAria: t.cinemaPlayer.volumeAria,
      markWatchedLabel:
        markableEpisodeNumber === null
          ? ''
          : isCurrentEpisodeWatched
            ? interpolate(t.cinemaPlayer.markedWatched, {
                episode: markableEpisodeNumber,
              })
            : interpolate(t.driveWatch.markEpisodeWatched, {
                episode: markableEpisodeNumber,
              }),
    }),
    [t, markableEpisodeNumber, isCurrentEpisodeWatched]
  );

  if (!open || !activeEpisode || typeof document === 'undefined') return null;

  const recoveryCopy = {
    local: ['This file could not be decoded. Choose another MP4 or WebM file.', 'このファイルを再生できません。別の MP4 または WebM を選択してください。', 'Não foi possível ler este arquivo. Escolha outro MP4 ou WebM.'],
    network: ['Connection lost. Check your network and try again.', '接続が切れました。ネットワークを確認して再試行してください。', 'Conexão perdida. Verifique a rede e tente novamente.'],
    capacity: ['The media service is busy or unavailable. Try again shortly.', '再生サービスを利用できません。しばらくしてから再試行してください。', 'Serviço de mídia indisponível. Tente novamente em instantes.'],
  };
  const progressPercent = computeTimelinePercent(currentTime, duration);
  const inChapterSkipEntrance = skippableChapter
    ? currentTime - skippableChapter.startSeconds <= 14
    : currentTime >= 3 && currentTime <= 15;
  const showSkipIntroPill =
    isNativeOsdMode &&
    !streamError &&
    !episodesOpen &&
    !chaptersOpen &&
    !settingsOpen &&
    !shortcutsOpen &&
    (skippableChapter !== null ||
      (chapters.length === 0 &&
        shouldShowSkipIntro(currentTime, duration, {
          dismissed: skipIntroDismissed,
        }))) &&
    (osdVisible || inChapterSkipEntrance);
  const showUpNextCard =
    isNativeOsdMode &&
    !streamError &&
    !episodesOpen &&
    !chaptersOpen &&
    !settingsOpen &&
    !shortcutsOpen &&
    !upNextDismissed &&
    nextEpisode !== null &&
    (autoPlayCountdown !== null || shouldShowUpNext(currentTime, duration, true));

  const rewindAriaLabel = interpolate(t.cinemaPlayer.rewindSeconds, {
    seconds: seekIntervalSeconds,
  });
  const forwardAriaLabel = interpolate(t.cinemaPlayer.forwardSeconds, {
    seconds: seekIntervalSeconds,
  });

  const streamModeBadgeLabel =
    activeEpisode.source === 'local'
      ? t.cinemaPlayer.localModeBadge
      : playbackMode === 'direct'
        ? t.cinemaPlayer.directStreamBadge
        : playbackMode === 'transcode'
          ? t.cinemaPlayer.transcodeBadge
          : t.cinemaPlayer.cloudPlayerBadge;

  const playerNode = (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label={`${animeTitle} — ${episodeHeadline}`}
      tabIndex={-1}
      data-testid="anime-cinema-player"
      data-cinema-player="true"
      data-no-ui-sound="true"
      data-playback-mode={playbackMode}
      data-osd-visible={osdVisible ? 'true' : 'false'}
      data-subtitle-active={activeSubtitleOption ? 'true' : 'false'}
      data-video-fit={videoFitMode}
      onMouseMove={(e) => {
        const prev = lastMousePosRef.current;
        if (prev && !osdVisible) {
          const dist = Math.hypot(e.clientX - prev.x, e.clientY - prev.y);
          if (dist < 4) return;
        }
        lastMousePosRef.current = { x: e.clientX, y: e.clientY };
        lastInputRef.current = 'pointer';
        focusInsideControlsRef.current = false;
        revealOsd();
      }}
      onPointerDownCapture={() => {
        lastInputRef.current = 'pointer';
        focusInsideControlsRef.current = false;
      }}
      onKeyDownCapture={(e) => {
        lastInputRef.current = 'keyboard';
        if (focusInsideControlsRef.current && (e.key === 'Enter' || e.key === ' ')) {
          revealOsd();
        }
      }}
      onClick={(e) => {
        e.stopPropagation();
        // After a mouse click, hand focus back to the player so Space keeps meaning
        // play/pause. Buttons that open a menu keep it to restore focus on close.
        const button = (e.target as HTMLElement).closest?.('[data-cinema-control="true"] button');
        if (e.detail > 0 && button && !button.hasAttribute('aria-expanded')) {
          containerRef.current?.focus({ preventScroll: true });
        }
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onFocusCapture={(e) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest('[data-cinema-control="true"]')) {
          focusInsideControlsRef.current = lastInputRef.current === 'keyboard';
          revealOsd();
        }
      }}
      onBlurCapture={(e) => {
        const next = e.relatedTarget as HTMLElement | null;
        if (!next?.closest('[data-cinema-control="true"]')) {
          focusInsideControlsRef.current = false;
          scheduleOsdHide(isPlaying);
        }
      }}
      className={cn(
        'fixed inset-0 z-[140] outline-none pointer-events-auto flex flex-col overflow-hidden bg-black text-white select-none',
        !osdVisible && isPlaying && isNativeOsdMode && 'cursor-none'
      )}
    >
      {/* Persistent screen-reader live region for volume, speed, seek, subtitle & fallback announcements */}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid="cinema-live-region"
        className="sr-only"
      >
        {formatCinemaLiveAnnouncement({
          hudLabel: hudFeedback?.label ?? null,
          seekBurstDelta: seekBurst?.totalDelta ?? null,
          holdSpeedActive,
          holdSpeedLabel: t.cinemaPlayer.holdSpeedActive,
          fallbackNotice,
        })}
      </div>

      {/* Hidden local subtitle (.srt / .vtt / .ass / .ssa) file picker */}
      <input
        ref={subtitleInputRef}
        type="file"
        accept=".vtt,.srt,.ass,.ssa,text/vtt"
        onChange={(e) => void handleSubtitleFileSelected(e)}
        data-testid="cinema-subtitle-file-input"
        hidden
      />

      {/* Main Video / Cloud Embed Viewport */}
      <div
        ref={stageRef}
        className="relative flex-1 w-full h-full overflow-hidden bg-black"
      >
        {loadingStream ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-3 text-white/75">
            <Loader2 className="h-8 w-8 animate-spin text-white/90" />
            <p className="text-[13.5px] font-medium">{t.cinemaPlayer.buffering}</p>
          </div>
        ) : isNativeOsdMode && resolvedVideoSrc ? (
          <>
          <video
            ref={videoRef}
            key={
              useHlsTranscode
                ? `hls-${activeEpisode.id}`
                : `${resolvedVideoSrc}-${retryNonce}`
            }
            src={useHlsTranscode ? undefined : resolvedVideoSrc}
            autoPlay={resumeAfterColdSeekRef.current !== false}
            playsInline
            onPointerDown={handleStagePointerDown}
            onPointerUp={cancelHoldSpeed}
            onPointerCancel={cancelHoldSpeed}
            onPointerLeave={cancelHoldSpeed}
            onClick={(e) => {
              if (suppressNextClickRef.current) {
                suppressNextClickRef.current = false;
                return;
              }
              if (settingsOpen) {
                setSettingsOpen(false);
                setSettingsView('root');
                return;
              }
              if (chaptersOpen) {
                setChaptersOpen(false);
                return;
              }
              if (episodesOpen) {
                setEpisodesOpen(false);
                return;
              }
              // iOS / Apple TV ergonomics: touch tap toggles OSD cleanly without interrupting playback
              if (lastPointerTypeRef.current === 'touch') {
                setOsdVisible((prev) => {
                  const next = !prev;
                  if (next) scheduleOsdHide(isPlaying);
                  return next;
                });
                return;
              }
              // A double click seeks or goes fullscreen, so it must not also pause.
              if (e.detail > 1) {
                if (e.detail === 2) {
                  if (clickTimerRef.current !== null) {
                    window.clearTimeout(clickTimerRef.current);
                    clickTimerRef.current = null;
                  } else {
                    togglePlay();
                  }
                }
                return;
              }
              clickTimerRef.current = window.setTimeout(() => {
                clickTimerRef.current = null;
                togglePlay();
              }, DOUBLE_CLICK_GRACE_MS);
            }}
            onDoubleClick={handleStageDoubleClick}
            onPlay={() => {
              setIsPlaying(true);
              setStreamError(false);
              setAutoPlayCountdown(null);
            }}
            onPause={() => {
              setIsPlaying(false);
              cancelHoldSpeed();
              flushCurrentResume();
            }}
            onWaiting={() => { markPlayback('waiting'); scheduleBufferingIndicator(); }}
            onSeeking={() => markPlayback('seeking')}
            onSeeked={() => markPlayback('seeked')}
            onProgress={(e) => syncBufferedRange(e.currentTarget)}
            onCanPlay={(e) => {
              const v = e.currentTarget;
              clearBufferingIndicator();
              clearSeekFreezeFrame();
              setStallRecoveryVisible(false);
              stallAutoRecoverAttemptedRef.current = false;
              setStreamError(false);
              if (playbackMode === 'transcode') {
                setFallbackNotice(null);
              }
              if (resumeAfterColdSeekRef.current === true && v.paused) {
                resumeAfterColdSeekRef.current = null;
                void v.play().catch(() => {});
              } else if (resumeAfterColdSeekRef.current === false) {
                resumeAfterColdSeekRef.current = null;
                if (!v.paused) {
                  v.pause();
                }
                setIsPlaying(false);
              }
            }}
            onPlaying={() => {
              markPlayback('playing');
              clearBufferingIndicator();
              clearSeekFreezeFrame();
              setStallRecoveryVisible(false);
              stallAutoRecoverAttemptedRef.current = false;
              setStreamError(false);
              if (playbackMode === 'transcode') {
                setFallbackNotice(null);
              }
            }}
            onLoadedData={(e) => {
              localFrameReadyRef.current = activeEpisode.source === 'local';
              markPlayback('first-frame');
              const v = e.currentTarget;
              clearSeekFreezeFrame();
              if (resumeAfterColdSeekRef.current === false) {
                resumeAfterColdSeekRef.current = null;
                if (!v.paused) {
                  v.pause();
                }
                setIsPlaying(false);
              }
              // Detect audio-only black screen (e.g. HEVC / Hi10P MKV decoded without video track)
              if (
                playbackMode === 'direct' &&
                activeEpisode.source === 'drive' &&
                v.readyState >= 2 &&
                v.videoWidth === 0
              ) {
                const resumeTarget =
                  pendingResumeRef.current ??
                  (Number.isFinite(v.currentTime) ? v.currentTime : 0);
                pendingResumeRef.current = null;
                hlsStartPositionRef.current = resumeTarget;
                setRemux(copyEligible.current !== false);
                setPlaybackMode('transcode');
                setTranscodeOffset(Math.floor(resumeTarget));
                setIsBuffering(true);
                setFallbackNotice(t.cinemaPlayer.transcodingHint);
              }
            }}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              if (v.videoWidth > 0 && v.videoHeight > 0) {
                setVideoIntrinsicSize({ width: v.videoWidth, height: v.videoHeight });
              }
              const nativeDur =
                Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
              if (!isLegacyFmp4Transcode && nativeDur > 0) {
                setDuration(nativeDur);
              }
              v.playbackRate = effectivePlaybackRate;
              v.volume = volume;
              v.muted = isMuted;

              // Apple HIG playing-video.md automatic resume without blocking prompt
              if (
                playbackMode !== 'transcode' &&
                pendingResumeRef.current !== null
              ) {
                const resumeTarget = pendingResumeRef.current;
                pendingResumeRef.current = null;
                if (nativeDur <= 0 || resumeTarget < nativeDur - 5) {
                  v.currentTime = resumeTarget;
                  setCurrentTime(resumeTarget);
                  showResumeBanner(resumeTarget);
                }
              }
            }}
            onDurationChange={(e) => {
              const v = e.currentTarget;
              if (
                !isLegacyFmp4Transcode &&
                Number.isFinite(v.duration) &&
                v.duration > 0
              ) {
                setDuration(v.duration);
              }
            }}
            onTimeUpdate={(e) => {
              if (activeEpisode.source === 'local' && !localFrameReadyRef.current) return;
              const v = e.currentTarget;
              if (v.currentTime > 0.05 && seekFreezeFrame) {
                clearSeekFreezeFrame();
              }
              if (v.currentTime > 0.1 && stallRecoveryVisible) {
                setStallRecoveryVisible(false);
                stallAutoRecoverAttemptedRef.current = false;
              }
              const effectiveTime = isLegacyFmp4Transcode
                ? effectiveTranscodeBase + v.currentTime
                : v.currentTime;
              const totalDur = isLegacyFmp4Transcode
                ? duration
                : Number.isFinite(v.duration) && v.duration > 0
                  ? v.duration
                  : duration;

              latestPlaybackRef.current = {
                episodeKey: episodeResumeKey,
                currentTime: effectiveTime,
                duration: Number.isFinite(totalDur) && totalDur > 0 ? totalDur : duration,
                ended: false,
              };
              if (effectiveTime > 0.5) {
                hlsStartPositionRef.current = effectiveTime;
              }

              if (
                !isScrubbing &&
                pendingTranscodeSeekRef.current === null &&
                shouldCommitPlaybackTimeUpdate({
                  osdVisible,
                  isScrubbing,
                  prevCommittedSeconds: currentTime,
                  nextSeconds: effectiveTime,
                })
              ) {
                setCurrentTime(effectiveTime);
              }

              const now = Date.now();
              if (
                episodeResumeKey &&
                (Math.abs(effectiveTime - lastSavedResumePosRef.current) >= 3 ||
                  now - lastSavedResumeAtRef.current >= 4000)
              ) {
                lastSavedResumePosRef.current = effectiveTime;
                lastSavedResumeAtRef.current = now;
                saveEpisodeResume(
                  episodeResumeKey,
                  effectiveTime,
                  Number.isFinite(totalDur) && totalDur > 0 ? totalDur : duration
                );
              }

              if (osdVisible) {
                syncBufferedRange(v);
              }
            }}
            onEnded={() => {
              if (activeEpisode.source === 'local' && !localFrameReadyRef.current) return;
              setIsPlaying(false);
              cancelHoldSpeed();
              setOsdVisible(true);
              latestPlaybackRef.current.ended = true;
              clearEpisodeResume(episodeResumeKey);
              if (
                activeEpisode.episodeNumber &&
                activeEpisode.episodeNumber > episodesWatched
              ) {
                void onMarkEpisodeWatched(activeEpisode.episodeNumber);
              }
              if (autoplayNext && nextEpisode && !upNextDismissed) {
                setAutoPlayCountdown(8);
              }
            }}
            onError={(event) => {
              localFrameReadyRef.current = false;
              const network = event.currentTarget.error?.code === 2;
              setFailure(activeEpisode.source === 'local' ? 'local' : network ? 'network' : 'media');
              markPlayback('media-error');
              // When hls.js manages MediaSource, it owns recovery and fMP4 fallback directly
              if (useHlsTranscode && hlsInstanceRef.current) {
                return;
              }
              if (
                !network && playbackMode === 'direct' &&
                activeEpisode.source === 'drive' &&
                (driveSession?.hlsPlaylistUrl || driveSession?.transcodeUrl)
              ) {
                const resumeTarget =
                  pendingResumeRef.current ??
                  (latestPlaybackRef.current.currentTime > 1
                    ? latestPlaybackRef.current.currentTime
                    : 0);
                pendingResumeRef.current = null;
                hlsStartPositionRef.current = resumeTarget;
                setRemux(copyEligible.current !== false);
                setPlaybackMode('transcode');
                setTranscodeCompatMode(false);
                setTranscodeOffset(Math.floor(resumeTarget));
                if (resumeTarget > 0) {
                  setCurrentTime(resumeTarget);
                  showResumeBanner(resumeTarget);
                }
                // No server transcoder available -> degrade cleanly to Google Drive Cloud Player
                clearBufferingIndicator();
                clearSeekFreezeFrame();
                setPlaybackMode('cloud');
                return;
              }
              if (!network && remux && playbackMode === 'transcode' && driveSession?.hlsPlaylistUrl) {
                hlsStartPositionRef.current = latestPlaybackRef.current.currentTime;
                setRemux(false);
                setTranscodeCompatMode(true);
                return;
              }
              if (
                !network && playbackMode === 'transcode' &&
                !transcodeCompatMode &&
                activeEpisode.source === 'drive' &&
                driveSession?.transcodeUrl
              ) {
                // Retry once with safe 720p Main-profile compatibility transcoding at exact pinned cursor
                const resumeTarget = resolveSafeResumePosition({
                  lastIntentionalSeek: lastIntentionalSeekRef.current,
                  latestCurrentTime: latestPlaybackRef.current.currentTime,
                  fallbackStart: hlsStartPositionRef.current,
                  duration: latestPlaybackRef.current.duration || duration,
                });
                hlsStartPositionRef.current = resumeTarget;
                setTranscodeOffset(Math.floor(resumeTarget));
                setTranscodeCompatMode(true);
                scheduleBufferingIndicator(true);
                setFallbackNotice(t.cinemaPlayer.transcodingHint);
                return;
              }
              // Single bounded automatic backoff retry for transient network/Range drops
              if (
                activeEpisode.source === 'drive' &&
                autoRetryCountRef.current < 1
              ) {
                const attempt = autoRetryCountRef.current + 1;
                autoRetryCountRef.current = attempt;
                const resumePos = latestPlaybackRef.current.currentTime;
                if (resumePos > 1) {
                  pendingResumeRef.current = resumePos;
                  hlsStartPositionRef.current = resumePos;
                  if (playbackMode === 'transcode') {
                    setTranscodeOffset(Math.floor(resumePos));
                  }
                }
                scheduleBufferingIndicator(true);
                const delayMs = 900;
                if (autoRetryTimerRef.current !== null) {
                  window.clearTimeout(autoRetryTimerRef.current);
                }
                autoRetryTimerRef.current = window.setTimeout(() => {
                  autoRetryTimerRef.current = null;
                  markPlayback('retry');
                  setRetryNonce((n) => n + 1);
                }, delayMs);
                return;
              }
              clearBufferingIndicator();
              clearSeekFreezeFrame();
              setStallRecoveryVisible(false);
              setStreamError(true);
              setOsdVisible(true);
            }}
            className={cn(
              'h-full w-full bg-black',
              videoFitMode === 'cover' ? 'object-cover' : 'object-contain'
            )}
          />
          {seekFreezeFrame && (
            <img
              src={seekFreezeFrame}
              alt=""
              aria-hidden="true"
              className={cn(
                'pointer-events-none absolute inset-0 z-[5] h-full w-full bg-black',
                videoFitMode === 'cover' ? 'object-cover' : 'object-contain'
              )}
            />
          )}
          </>
        ) : activeEpisode.previewDurationSeconds ? (
          <div
            data-testid="cinema-preview-backdrop"
            onClick={() => {
              if (settingsOpen) {
                setSettingsOpen(false);
                setSettingsView('root');
                return;
              }
              if (chaptersOpen) {
                setChaptersOpen(false);
                return;
              }
              if (episodesOpen) {
                setEpisodesOpen(false);
                return;
              }
            }}
            className="relative h-full w-full overflow-hidden bg-[#0c0d11]"
          >
            {coverUrl && (
              <img
                src={coverUrl}
                alt=""
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover opacity-38 scale-105 blur-[18px]"
              />
            )}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_38%,rgba(255,255,255,0.08),rgba(0,0,0,0.72)_72%)]"
            />
          </div>
        ) : activeEpisode.driveFileId ? (
          <iframe
            key={`cloud-${activeEpisode.driveFileId}`}
            src={buildDrivePreviewUrl(activeEpisode.driveFileId)}
            title={episodeHeadline}
            allow="autoplay; fullscreen"
            allowFullScreen
            className="h-full w-full border-0 bg-black pt-16"
          />
        ) : null}

        {/* Stage-Locked OSD Layer: aligns all HUD controls & subtitles inside the actual rendered video picture on ultrawide displays */}
        <div
          data-testid="cinema-osd-stage"
          data-pillarboxed={videoStageBounds.hasPillarbox ? 'true' : 'false'}
          style={{
            left: `${videoStageBounds.left}px`,
            top: `${videoStageBounds.top}px`,
            width: `${videoStageBounds.width}px`,
            height: `${videoStageBounds.height}px`,
          }}
          className="pointer-events-none absolute z-10 overflow-visible"
        >
        {/* Measured Cinema Contrast Scrims (Soft & Non-muddy) */}
        <div
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute inset-x-0 top-0 z-10 h-28 bg-gradient-to-b from-black/68 via-black/24 to-transparent transition-opacity duration-200 ease-out',
            osdVisible ? 'opacity-100' : 'opacity-0'
          )}
        />
        {isNativeOsdMode && (
          <div
            aria-hidden="true"
            className={cn(
              'pointer-events-none absolute inset-x-0 bottom-0 z-10 h-44 bg-gradient-to-t from-black/82 via-black/36 to-transparent transition-opacity duration-200 ease-out',
              osdVisible ? 'opacity-100' : 'opacity-0'
            )}
          />
        )}

        {/* Custom Cross-Browser Apple Cinema Subtitle Overlay — 3-Layer Spatial ASS Renderer */}
        {isNativeOsdMode && activeCues.length > 0 && (
          <CinemaSubtitleStage
            partitionedCues={partitionedActiveCues}
            osdVisible={osdVisible}
            isScrubPreviewActive={hoverTime !== null || isScrubbing}
            hoverPercent={hoverPercent}
            stageWidth={videoStageBounds.width}
            subtitleSize={subtitleSize}
            subtitleFontFamily={subtitleFontFamily}
            subtitleColor={subtitleColor}
            subtitleStyle={subtitleStyle}
            subtitleBottomPosition={subtitleBottomPosition}
          />
        )}

        {/* Top Floating Apple TV macOS Tahoe Capsule Bar */}
        <CinemaTopBar
          osdVisible={osdVisible}
          isNativeOsdMode={isNativeOsdMode}
          isFullscreen={isFullscreen}
          canUsePiP={canUsePiP}
          videoFitMode={videoFitMode}
          showSwitchToDirect={
            activeEpisode.source === 'drive' &&
            Boolean(activeEpisode.driveFileId) &&
            playbackMode === 'cloud'
          }
          volume={volume}
          isMuted={isMuted}
          markableEpisodeNumber={markableEpisodeNumber}
          isCurrentEpisodeWatched={isCurrentEpisodeWatched}
          prefersReducedMotion={prefersReducedMotion}
          labels={topBarLabels}
          onPointerEnterControls={handlePointerEnterTopBar}
          onPointerLeaveControls={handlePointerLeaveTopBar}
          onExitPlayer={handleExitPlayer}
          onToggleFullscreen={handleToggleFullscreenClick}
          onTogglePictureInPicture={handleTogglePiPClick}
          onToggleVideoFit={handleToggleVideoFit}
          onToggleStreamMode={handleToggleStreamMode}
          onChangeVolume={handleSetVolume}
          onToggleMute={toggleMute}
          onMarkEpisodeWatched={handleMarkCurrentEpisodeWatched}
        />

        {/* Hold-to-2× Speed Pill */}
        <AnimatePresence>
          {holdSpeedActive && (
            <motion.div
              initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.95 }}
              animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.95 }}
              className="replay-cinema-glass pointer-events-none absolute left-1/2 top-20 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold text-white tabular-nums"
            >
              <FastForward className="h-3.5 w-3.5 fill-current" />
              <span>{t.cinemaPlayer.holdSpeedActive}</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Automatic Resume Pill (Apple HIG playing-video.md — non-blocking, discreet Restart) */}
        <AnimatePresence>
          {resumedBannerSeconds !== null && !hudFeedback && !holdSpeedActive && (
            <motion.div
              data-cinema-control="true"
              data-testid="cinema-resume-banner"
              initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
              animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
              className="replay-cinema-glass pointer-events-auto absolute left-1/2 top-20 z-20 flex -translate-x-1/2 items-center gap-2.5 rounded-full py-1.5 pl-4 pr-2 text-[12.5px] text-white"
            >
              <span className="tabular-nums text-white/90">
                {interpolate(t.cinemaPlayer.resumedFrom, {
                  time: formatVideoTime(resumedBannerSeconds),
                })}
              </span>
              <button
                type="button"
                onClick={restartEpisode}
                data-testid="cinema-restart-button"
                className="rounded-full bg-white/16 px-2.5 py-0.5 text-[12px] font-semibold text-white transition-colors hover:bg-white/26 cursor-pointer"
              >
                {t.cinemaPlayer.restartEpisode}
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Subtle Fallback Notice Banner */}
        <AnimatePresence>
          {fallbackNotice && !(subtitleProblem && !subtitleNoticeDismissed) && !hudFeedback && resumedBannerSeconds === null && !holdSpeedActive && (
            <motion.div
              initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
              animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
              className="replay-cinema-glass absolute left-1/2 top-20 z-20 -translate-x-1/2 rounded-full px-4 py-1.5 text-[12px] text-white/92"
            >
              {fallbackNotice}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Subtitles failed: say so on the picture, not only inside the menu */}
        {isNativeOsdMode &&
          subtitleProblem &&
          !subtitleNoticeDismissed &&
          !streamError &&
          activeCinemaOverlay === null && (
            <div
              role="status"
              data-testid="cinema-subtitle-notice"
              className="replay-cinema-glass pointer-events-auto absolute left-1/2 top-20 z-30 flex max-w-[min(92%,520px)] -translate-x-1/2 items-center gap-3 rounded-full py-1.5 pl-4 pr-1.5 text-[13px] text-white"
            >
              <span>{subtitleProblem}</span>
              {(activeSubtitleId !== null || driveSession?.probeUrl) && (
                <button
                  type="button"
                  onClick={handleRetrySubtitles}
                  className="min-h-7 shrink-0 cursor-pointer rounded-full bg-white/18 px-3 font-semibold hover:bg-white/28"
                >
                  {t.cinemaPlayer.retrySubtitles}
                </button>
              )}
            </div>
          )}

        {/* Directional Double-Tap / Keyboard Seek Burst Overlay */}
        <AnimatePresence>
          {seekBurst && (
            <motion.div
              key={`${seekBurst.side}-${seekBurst.totalDelta}`}
              initial={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, scale: 0.88 }
              }
              animate={
                prefersReducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1 }
              }
              exit={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, scale: 1.06 }
              }
              transition={
                prefersReducedMotion
                  ? { duration: 0.01 }
                  : { duration: 0.18, ease: APPLE_EASE }
              }
              className={cn(
                'replay-cinema-glass pointer-events-none absolute top-1/2 z-20 flex h-20 w-20 -translate-y-1/2 flex-col items-center justify-center rounded-full text-white',
                seekBurst.side === 'left'
                  ? 'left-[14%] sm:left-[22%]'
                  : 'right-[14%] sm:right-[22%]'
              )}
            >
              <span className="text-[15px] font-bold tracking-[-0.02em] tabular-nums">
                {seekBurst.totalDelta > 0
                  ? `+${seekBurst.totalDelta}s`
                  : `${seekBurst.totalDelta}s`}
              </span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Center Apple TV+ Optical Transport Stage */}
        {isNativeOsdMode && !loadingStream && !streamError && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
            <div
              data-cinema-control="true"
              onMouseEnter={() => {
                pointerOverControlsRef.current = true;
              }}
              onMouseLeave={() => {
                pointerOverControlsRef.current = false;
                scheduleOsdHide(isPlaying);
              }}
              className={cn(
                'flex items-center gap-8 sm:gap-12 transition-[opacity,transform] duration-200 ease-out',
                osdVisible || isBuffering
                  ? 'pointer-events-auto opacity-100 scale-100'
                  : 'pointer-events-none opacity-0 scale-95'
              )}
            >
              {/* Optical SF-Symbol Rewind — remains clickable even while cold-seek buffers */}
              <motion.button
                type="button"
                whileHover={prefersReducedMotion ? undefined : { scale: 1.06 }}
                whileTap={prefersReducedMotion ? undefined : { scale: 0.9 }}
                transition={APPLE_SPRING_SNAPPY}
                onClick={() => seekBy(-seekIntervalSeconds, undefined, 'left')}
                aria-label={rewindAriaLabel}
                data-testid="cinema-center-rewind"
                className={cn(
                  'replay-cinema-glass inline-flex h-[54px] w-[54px] items-center justify-center rounded-full text-white transition-[opacity,background-color] duration-150 hover:bg-white/18 cursor-pointer',
                  !osdVisible && isBuffering && 'opacity-0 pointer-events-none'
                )}
              >
                <SeekBackwardIcon
                  seconds={seekIntervalSeconds}
                  className="h-8 w-8"
                />
              </motion.button>

              {/* Hero Play / Pause / Buffering Liquid Glass Disc */}
              <motion.button
                type="button"
                whileHover={prefersReducedMotion ? undefined : { scale: 1.06 }}
                whileTap={prefersReducedMotion ? undefined : { scale: 0.92 }}
                transition={APPLE_SPRING_SNAPPY}
                onClick={togglePlay}
                aria-label={
                  isBuffering
                    ? t.cinemaPlayer.buffering
                    : isPlaying
                      ? t.cinemaPlayer.pause
                      : t.cinemaPlayer.play
                }
                data-testid="cinema-center-play-toggle"
                className="replay-cinema-glass inline-flex h-[74px] w-[74px] items-center justify-center rounded-full text-white transition-colors hover:bg-white/20 cursor-pointer"
              >
                {isBuffering ? (
                  <Loader2 className="h-7 w-7 animate-spin text-white" />
                ) : isPlaying ? (
                  <ApplePauseGlyph className="h-8 w-8" />
                ) : (
                  <ApplePlayGlyph className="h-8 w-8 translate-x-[1.5px]" />
                )}
              </motion.button>

              {/* Optical SF-Symbol Forward — remains clickable even while cold-seek buffers */}
              <motion.button
                type="button"
                whileHover={prefersReducedMotion ? undefined : { scale: 1.06 }}
                whileTap={prefersReducedMotion ? undefined : { scale: 0.9 }}
                transition={APPLE_SPRING_SNAPPY}
                onClick={() => seekBy(seekIntervalSeconds, undefined, 'right')}
                aria-label={forwardAriaLabel}
                data-testid="cinema-center-forward"
                className={cn(
                  'replay-cinema-glass inline-flex h-[54px] w-[54px] items-center justify-center rounded-full text-white transition-[opacity,background-color] duration-150 hover:bg-white/18 cursor-pointer',
                  !osdVisible && isBuffering && 'opacity-0 pointer-events-none'
                )}
              >
                <SeekForwardIcon
                  seconds={seekIntervalSeconds}
                  className="h-8 w-8"
                />
              </motion.button>
            </div>
            {isBuffering && stallRecoveryVisible && playbackMode === 'transcode' && (
              <div
                data-cinema-control="true"
                className="pointer-events-auto absolute top-[calc(50%+62px)] flex items-center justify-center"
              >
                <button
                  type="button"
                  onClick={handleManualStallRecovery}
                  data-testid="cinema-stall-recovery-button"
                  className="replay-cinema-glass inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-medium text-white transition-colors hover:bg-white/20 cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>
                    {locale === 'en'
                      ? 'Reload segment'
                      : locale === 'ja'
                        ? 'この区間を再読み込み'
                        : 'Recarregar trecho'}
                  </span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Calm Apple-Style Stream Error Recovery Overlay */}
        <AnimatePresence>
          {streamError && isNativeOsdMode && (
            <motion.div
              data-cinema-control="true"
              role="alert" data-testid="cinema-error-overlay"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="pointer-events-auto absolute inset-0 z-25 flex items-center justify-center bg-black/70 p-6"
            >
              <div className="replay-cinema-popover w-full max-w-[380px] rounded-2xl p-6 text-center space-y-4">
                <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full bg-white/10 text-white/90">
                  <AlertTriangle className="h-6 w-6" strokeWidth={1.8} />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-[16px] font-semibold text-white">
                    {t.cinemaPlayer.playbackErrorTitle}
                  </h3>
                  <p className="text-[13px] leading-relaxed text-white/65">
                    {failure === 'media' ? t.cinemaPlayer.playbackErrorSubtitle
                      : recoveryCopy[failure][locale === 'en' ? 0 : locale === 'ja' ? 1 : 2]}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    autoFocus={failure === 'local'}
                    onClick={() => {
                      if (failure === 'local') {
                        if (onChooseLocal) onChooseLocal();
                        else handleExitPlayer();
                        return;
                      }
                      autoRetryCountRef.current = 0;
                      setStreamError(false);
                      setRetryNonce((n) => n + 1);
                    }}
                    className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#0070E0] px-4 text-[13px] font-semibold text-white hover:bg-[#0070E0]/90 cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>{failure === 'local'
                      ? locale === 'en' ? 'Choose another file' : locale === 'ja' ? '別のファイルを選択' : 'Escolher outro arquivo'
                      : t.cinemaPlayer.retryPlayback}</span>
                  </button>
                  {activeEpisode.source === 'drive' && driveSession?.transcodeUrl && playbackMode !== 'transcode' && (
                    <button
                      type="button"
                      onClick={() => {
                        setStreamError(false);
                        setPlaybackMode('transcode');
                        setIsBuffering(true);
                      }}
                      className="replay-cinema-glass inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-[13px] font-medium text-white hover:bg-white/16 cursor-pointer"
                    >
                      <span>{t.cinemaPlayer.tryLiveTranscode}</span>
                    </button>
                  )}
                  {activeEpisode.source === 'drive' && activeEpisode.driveFileId && (
                    <button
                      type="button"
                      onClick={() => {
                        setStreamError(false);
                        setPlaybackMode('cloud');
                      }}
                      className="replay-cinema-glass inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-[13px] font-medium text-white hover:bg-white/16 cursor-pointer"
                    >
                      <Cloud className="h-3.5 w-3.5" />
                      <span>{t.cinemaPlayer.switchToCloudPlayer}</span>
                    </button>
                  )}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* macOS Tahoe Liquid Glass Action HUD (Volume Meter, Speed, Subtitles, Seek) */}
        <AnimatePresence>
          {hudFeedback && !holdSpeedActive && (
            <motion.div
              key={`${hudFeedback.kind}-${hudFeedback.label}`}
              aria-hidden="true"
              data-testid="cinema-hud-feedback"
              initial={
                prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 4 }
              }
              animate={
                prefersReducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }
              }
              exit={
                prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -4 }
              }
              transition={
                prefersReducedMotion
                  ? { duration: 0.01 }
                  : { duration: 0.16, ease: APPLE_EASE }
              }
              className="replay-cinema-glass pointer-events-none absolute left-1/2 top-[20%] z-25 -translate-x-1/2 flex items-center gap-2.5 rounded-full px-4 py-2 text-[13px] font-semibold tracking-[-0.01em] text-white tabular-nums"
            >
              {hudFeedback.kind === 'muted' ? (
                <VolumeX className="h-4 w-4 text-white/90 shrink-0" strokeWidth={2} />
              ) : hudFeedback.kind === 'volume' ? (
                <Volume2 className="h-4 w-4 text-white/90 shrink-0" strokeWidth={2} />
              ) : hudFeedback.kind === 'speed' ? (
                <Gauge className="h-4 w-4 text-white/90 shrink-0" strokeWidth={2} />
              ) : hudFeedback.kind === 'subtitles' ? (
                <Subtitles className="h-4 w-4 text-white/90 shrink-0" strokeWidth={2} />
              ) : hudFeedback.kind === 'hide' ? (
                <EyeOff className="h-4 w-4 text-white/85 shrink-0" strokeWidth={2} />
              ) : null}

              {typeof hudFeedback.meterPercent === 'number' && (
                <span
                  aria-hidden="true"
                  className="relative h-[5px] w-20 overflow-hidden rounded-full bg-white/22"
                >
                  <span
                    style={{ width: `${Math.max(0, Math.min(100, hudFeedback.meterPercent))}%` }}
                    className="absolute inset-y-0 left-0 rounded-full bg-white transition-[width] duration-75"
                  />
                </span>
              )}

              <span>{hudFeedback.label}</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Contextual Skip Opening (OP) / Skip Ending (ED) Floating Liquid Glass Pill */}
        <AnimatePresence>
          {showSkipIntroPill && (
            <motion.div
              data-cinema-control="true"
              initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
              animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
              transition={
                prefersReducedMotion
                  ? { duration: 0.01 }
                  : { duration: 0.2, ease: APPLE_EASE }
              }
              className="replay-cinema-glass pointer-events-auto absolute right-4 bottom-[148px] sm:right-7 sm:bottom-[156px] z-20 inline-flex items-center rounded-full p-1 text-white"
            >
              <button
                type="button"
                onClick={handleSkipActiveChapter}
                data-testid="cinema-skip-intro-button"
                className="inline-flex min-h-[34px] items-center gap-2 rounded-full px-3.5 py-1.5 text-[13px] font-semibold text-white transition-colors hover:bg-white hover:text-black cursor-pointer"
              >
                <span>
                  {skippableChapter?.kind === 'outro'
                    ? locale === 'pt-BR'
                      ? 'Pular encerramento (ED)'
                      : locale === 'ja'
                        ? 'エンディングをスキップ'
                        : 'Skip Ending (ED)'
                    : skippableChapter?.kind === 'recap'
                      ? locale === 'pt-BR'
                        ? 'Pular resumo'
                        : locale === 'ja'
                          ? 'あらすじをスキップ'
                          : 'Skip Recap'
                      : skippableChapter?.kind === 'intro'
                        ? locale === 'pt-BR'
                          ? 'Pular abertura (OP)'
                          : locale === 'ja'
                            ? 'オープニングをスキップ'
                            : 'Skip Opening (OP)'
                        : locale === 'ja' ? '推定 1:25 までスキップ'
                          : locale === 'pt-BR' ? 'Pular até 1:25 (estimativa)'
                          : 'Skip to 1:25 (estimated)'}
                </span>
                <FastForward className="h-3.5 w-3.5" strokeWidth={2.1} />
              </button>
              <button
                type="button"
                onClick={dismissSkippableChapter}
                aria-label={t.updater.close}
                data-testid="cinema-skip-intro-dismiss"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-white/65 hover:bg-white/14 hover:text-white transition-colors cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Up Next Overlay Card (Apple TV+ Style with Artwork) */}
        <CinemaUpNextCard
          open={Boolean(showUpNextCard && nextEpisode)}
          animeTitle={animeTitle}
          coverUrl={coverUrl}
          nextEpisodeName={nextEpisode?.name ?? ''}
          nextEpisodeNumber={nextEpisode?.episodeNumber ?? null}
          autoPlayCountdown={autoPlayCountdown}
          prefersReducedMotion={prefersReducedMotion}
          onPlayNext={handlePlayNext}
          onCancel={() => {
            setAutoPlayCountdown(null);
            setUpNextDismissed(true);
          }}
        />

        {/* Bottom Apple TV+ Editorial Cinema HUD */}
        {isNativeOsdMode && (
          <div
            data-cinema-control="true"
            onMouseEnter={() => {
              pointerOverControlsRef.current = true;
            }}
            onMouseLeave={() => {
              pointerOverControlsRef.current = false;
              scheduleOsdHide(isPlaying);
            }}
            className={cn(
              'absolute inset-x-0 bottom-0 z-30 px-4 pb-5 pt-3 sm:px-7 sm:pb-7 transition-[opacity,transform] duration-200 ease-out space-y-3',
              osdVisible
                ? 'pointer-events-auto opacity-100 translate-y-0'
                : 'pointer-events-none opacity-0 translate-y-2'
            )}
          >
            {/* Row 1: Editorial Title Lockup (Bottom-Left) + Floating Glass Action Island (Bottom-Right) */}
            <div className="flex items-end justify-between gap-4">
              <div
                className={cn(
                  'min-w-0 space-y-0.5 transition-opacity duration-150',
                  hoverTime !== null && hoverPercent < 48 && 'opacity-15'
                )}
              >
                <p className="truncate text-[12.5px] sm:text-[13px] font-medium text-white/68 tabular-nums">
                  <span>{animeTitle}</span>
                  {verifiedActiveChapter && (
                    <>
                      <span aria-hidden="true" className="mx-1.5 text-white/35">
                        ·
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setChaptersOpen((prev) => !prev);
                          setSettingsOpen(false);
                          setEpisodesOpen(false);
                          setShortcutsOpen(false);
                        }}
                        data-testid="cinema-active-chapter-label"
                        className="inline-flex min-h-[24px] -my-0.5 items-center rounded-md px-1 -mx-1 text-white/90 hover:text-white underline-offset-2 hover:underline transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A84FF]"
                      >
                        {verifiedActiveChapter.title}
                      </button>
                    </>
                  )}
                  {playbackMode === 'transcode' && (
                    <>
                      <span aria-hidden="true" className="mx-1.5 text-white/35">
                        ·
                      </span>
                      <span>{t.cinemaPlayer.transcodeBadge}</span>
                    </>
                  )}
                  {effectivePlaybackRate !== 1 && (
                    <>
                      <span aria-hidden="true" className="mx-1.5 text-white/35">
                        ·
                      </span>
                      <span className="text-white/90">{effectivePlaybackRate}×</span>
                    </>
                  )}
                  {subtitleOffsetSeconds !== 0 && (
                    <>
                      <span aria-hidden="true" className="mx-1.5 text-white/35">
                        ·
                      </span>
                      <span className="text-white/85">
                        CC {subtitleOffsetSeconds > 0 ? '+' : ''}
                        {subtitleOffsetSeconds.toFixed(2)}s
                      </span>
                    </>
                  )}
                </p>
                <h2 className="apple-display truncate text-[19px] sm:text-[23px] font-semibold leading-tight text-white">
                  {episodeHeadline}
                </h2>
              </div>

              {/* Right Floating Liquid Glass Controls Island */}
              <div className="replay-cinema-glass relative inline-flex h-11 sm:h-10 shrink-0 items-center gap-0.5 rounded-full p-1 text-white">
                {previousEpisode && (
                  <button
                    type="button"
                    onClick={handlePlayPrevious}
                    aria-label={
                      locale === 'pt-BR'
                        ? 'Episódio anterior'
                        : locale === 'ja'
                          ? '前のエピソード'
                          : 'Previous episode'
                    }
                    title={
                      locale === 'pt-BR'
                        ? 'Episódio anterior (B)'
                        : locale === 'ja'
                          ? '前のエピソード (B)'
                          : 'Previous episode (B)'
                    }
                    data-testid="cinema-prev-episode-button"
                    className="replay-cinema-press inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-full text-white/90 hover:bg-white/15 hover:text-white cursor-pointer"
                  >
                    <SkipBack className="h-[16.5px] w-[16.5px]" strokeWidth={2} />
                  </button>
                )}

                {nextEpisode && (
                  <button
                    type="button"
                    onClick={handlePlayNext}
                    aria-label={t.cinemaPlayer.nextEpisode}
                    title={`${t.cinemaPlayer.nextEpisode} (N)`}
                    data-testid="cinema-next-episode-button"
                    className="replay-cinema-press inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-full text-white/90 hover:bg-white/15 hover:text-white cursor-pointer"
                  >
                    <SkipForward className="h-[16.5px] w-[16.5px]" strokeWidth={2} />
                  </button>
                )}

                {episodes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setEpisodesOpen((prev) => !prev);
                      setChaptersOpen(false);
                      setSettingsOpen(false);
                      setShortcutsOpen(false);
                    }}
                    aria-expanded={episodesOpen}
                    aria-haspopup="dialog"
                    aria-label={t.cinemaPlayer.episodesButton}
                    title={t.cinemaPlayer.episodesButton}
                    data-testid="cinema-episodes-button"
                    className={cn(
                      'replay-cinema-press inline-flex h-9 sm:h-8 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-medium whitespace-nowrap cursor-pointer',
                      episodesOpen
                        ? 'bg-white/22 text-white ring-1 ring-inset ring-white/25'
                        : 'text-white/90 hover:bg-white/15 hover:text-white'
                    )}
                  >
                    <ListVideo className="h-[16.5px] w-[16.5px]" strokeWidth={2} />
                    <span className="hidden sm:inline">{t.cinemaPlayer.episodesButton}</span>
                    <span className="text-[11px] opacity-70 tabular-nums">
                      {episodes.length}
                    </span>
                  </button>
                )}

                {/* Interactive Chapters & Scene Bookmarks Popover */}
                {duration > 0 && (
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setChaptersOpen((prev) => !prev);
                        setSettingsOpen(false);
                        setEpisodesOpen(false);
                        setShortcutsOpen(false);
                      }}
                      aria-expanded={chaptersOpen}
                      aria-haspopup="dialog"
                      aria-label={
                        locale === 'pt-BR'
                          ? 'Capítulos'
                          : locale === 'ja'
                            ? 'チャプター'
                            : 'Chapters'
                      }
                      title={
                        locale === 'pt-BR'
                          ? 'Capítulos (G)'
                          : locale === 'ja'
                            ? 'チャプター (G)'
                            : 'Chapters (G)'
                      }
                      data-testid="cinema-chapters-button"
                      className={cn(
                        'replay-cinema-press relative inline-flex h-9 sm:h-8 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-medium whitespace-nowrap cursor-pointer',
                        chaptersOpen
                          ? 'bg-white/22 text-white ring-1 ring-inset ring-white/25'
                          : 'text-white/90 hover:bg-white/15 hover:text-white'
                      )}
                    >
                      <Bookmark className="h-[15.5px] w-[15.5px]" strokeWidth={2} />
                      <span className="hidden md:inline">
                        {locale === 'pt-BR'
                          ? 'Capítulos'
                          : locale === 'ja'
                            ? 'チャプター'
                            : 'Chapters'}
                      </span>
                      {customChapterMarks.length > 0 && (
                        <span
                          aria-hidden="true"
                          className="h-[5px] w-[5px] rounded-full bg-[#0A84FF]"
                        />
                      )}
                    </button>

                    <CinemaChaptersMenu
                      open={chaptersOpen}
                      onClose={handleCloseChaptersMenu}
                      chapters={chapters}
                      activeChapterId={activeChapter?.id ?? null}
                      currentTime={chaptersOpen ? Math.floor(currentTime) : 0}
                      duration={duration}
                      onSelectChapter={handleSelectChapter}
                      onBookmarkCurrentMoment={handleBookmarkCurrentMoment}
                      onDeleteCustomChapter={handleDeleteCustomChapter}
                      prefersReducedMotion={prefersReducedMotion}
                    />
                  </div>
                )}

                <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-white/14" />

                {/* Quick CC / Subtitles Toggle */}
                <button
                  type="button"
                  onClick={toggleSubtitlesShortcut}
                  aria-label={t.cinemaPlayer.subtitles}
                  aria-pressed={Boolean(activeSubtitleOption)}
                  title={subtitleProblem ?? `${t.cinemaPlayer.subtitles} (C)`}
                  data-testid="cinema-cc-button"
                  className={cn(
                    'replay-cinema-press relative inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-full cursor-pointer',
                    activeSubtitleOption
                      ? 'bg-white/22 text-white ring-1 ring-inset ring-white/25'
                      : 'text-white/88 hover:bg-white/15 hover:text-white'
                  )}
                >
                  <Subtitles className="h-[16.5px] w-[16.5px]" strokeWidth={2} />
                  {(activeSubtitleOption || subtitleProblem) && (
                    <span
                      aria-hidden="true"
                      data-testid={subtitleProblem ? 'cinema-cc-problem' : undefined}
                      className={cn(
                        'absolute left-1/2 -translate-x-1/2 rounded-full',
                        subtitleProblem
                          ? 'bottom-0.5 h-[5px] w-[5px] bg-[#FF9F0A]'
                          : 'bottom-[3px] h-[3px] w-[3px] bg-[#0A84FF]'
                      )}
                    />
                  )}
                </button>

                {/* Quick 1-Click Live Translation Toggle (Shortcut: T) */}
                {activeSubtitleOption && (
                  <button
                    type="button"
                    onClick={handleToggleLiveTranslate}
                    aria-label={
                      locale === 'en'
                        ? `Live translation (T) · ${liveTranslatePairLabel}`
                        : locale === 'ja'
                          ? `同時字幕翻訳 (T) · ${liveTranslatePairLabel}`
                          : `Tradução simultânea (T) · ${liveTranslatePairLabel}`
                    }
                    aria-pressed={liveTranslateEnabled}
                    title={
                      locale === 'en'
                        ? `Live translation (T) · ${liveTranslatePairLabel}`
                        : locale === 'ja'
                          ? `同時字幕翻訳 (T) · ${liveTranslatePairLabel}`
                          : `Tradução simultânea (T) · ${liveTranslatePairLabel}`
                    }
                    data-testid="cinema-translate-button"
                    className={cn(
                      'replay-cinema-press relative inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-full cursor-pointer',
                      liveTranslateEnabled
                        ? 'bg-[#0A84FF]/24 text-white ring-1 ring-inset ring-[#0A84FF]/55 hover:bg-[#0A84FF]/32'
                        : 'text-white/85 hover:bg-white/15 hover:text-white'
                    )}
                  >
                    <Languages className="h-[15.5px] w-[15.5px]" strokeWidth={2} />
                    {liveTranslateEnabled && (
                      <span
                        aria-hidden="true"
                        className={cn(
                          'absolute bottom-[3px] left-1/2 h-[3px] w-[3px] -translate-x-1/2 rounded-full bg-[#0A84FF]',
                          liveTranslateBusy && 'animate-pulse'
                        )}
                      />
                    )}
                  </button>
                )}

                {/* Unified Playback Settings Popover */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsOpen((prev) => {
                        const next = !prev;
                        if (next) setSettingsView('root');
                        return next;
                      });
                      setChaptersOpen(false);
                      setEpisodesOpen(false);
                      setShortcutsOpen(false);
                    }}
                    aria-expanded={settingsOpen}
                    aria-haspopup="dialog"
                    aria-label={t.cinemaPlayer.settingsButton}
                    title={t.cinemaPlayer.settingsButton}
                    data-testid="cinema-settings-button"
                    className={cn(
                      'replay-cinema-press inline-flex h-9 sm:h-8 items-center justify-center gap-1 rounded-full px-2 text-[12px] font-semibold tabular-nums cursor-pointer',
                      settingsOpen
                        ? 'bg-white/22 text-white ring-1 ring-inset ring-white/25'
                        : 'text-white/90 hover:bg-white/15 hover:text-white'
                    )}
                  >
                    <Settings className="h-[16.5px] w-[16.5px]" strokeWidth={2} />
                    {playbackRate !== 1 && <span>{playbackRate}×</span>}
                  </button>

                  <CinemaSettingsMenu
                    open={settingsOpen}
                    view={settingsView}
                    onViewChange={setSettingsView}
                    onClose={handleCloseSettingsMenu}
                    autoplayNext={autoplayNext}
                    onToggleAutoplay={handleToggleAutoplay}
                    playbackRate={playbackRate}
                    onSelectPlaybackRate={handleSelectPlaybackRate}
                    seekIntervalSeconds={seekIntervalSeconds}
                    onSelectSeekInterval={handleSelectSeekInterval}
                    audioTracks={audioTracks}
                    selectedAudioStream={selectedAudioStream}
                    onSelectAudioStream={handleSelectAudioStream}
                    subtitleOptions={subtitleOptions}
                    activeSubtitleId={activeSubtitleId}
                    loadingSubtitles={loadingSubtitles}
                    subtitleLoadError={subtitleLoadError}
                    onRetrySubtitles={handleRetrySubtitles}
                    hasBitmapOnlySubtitles={hasBitmapOnlySubtitles}
                    embeddedSubtitleStatus={activeEpisode.source === 'drive' ? probeStatus : 'ready'}
                    onSelectSubtitle={handleSelectSubtitle}
                    subtitleSize={subtitleSize}
                    onSelectSubtitleSize={handleSelectSubtitleSize}
                    subtitleStyle={subtitleStyle}
                    onSelectSubtitleStyle={handleSelectSubtitleStyle}
                    subtitleFontFamily={subtitleFontFamily}
                    onSelectSubtitleFontFamily={handleSelectSubtitleFontFamily}
                    subtitleColor={subtitleColor}
                    onSelectSubtitleColor={handleSelectSubtitleColor}
                    subtitleBottomPosition={subtitleBottomPosition}
                    onSelectSubtitleBottomPosition={handleSelectSubtitleBottomPosition}
                    subtitleOffsetSeconds={subtitleOffsetSeconds}
                    onAdjustSubtitleOffset={handleAdjustSubtitleOffset}
                    onResetSubtitleOffset={handleResetSubtitleOffsetAndStatus}
                    autoSyncBusy={autoSyncBusy}
                    autoSyncStatus={autoSyncStatus}
                    canRunAutoSync={
                      activeSubtitleCues.length >= 2 &&
                      ((activeEpisode.source === 'drive' && Boolean(driveSession?.ticket)) ||
                        (activeEpisode.source === 'local' && Boolean(activeEpisode.localUrl)))
                    }
                    onRunAutoSync={handleTriggerRunAutoSync}
                    onSnapSyncNow={handleSnapSyncNow}
                    onRequestLoadSubtitleFile={handleRequestLoadSubtitleFile}
                    canSwitchStreamMode={
                      activeEpisode.source === 'drive' && Boolean(activeEpisode.driveFileId)
                    }
                    streamModeLabel={streamModeBadgeLabel}
                    onToggleStreamMode={handleToggleStreamMode}
                    onOpenShortcuts={handleOpenShortcutsFromMenu}
                    prefersReducedMotion={prefersReducedMotion}
                    liveTranslateActive={liveTranslateEnabled}
                    liveTranslatePairLabel={liveTranslatePairLabel}
                    liveTranslateStatusText={liveTranslateStatusText}
                    liveTranslateError={liveTranslateError}
                    onToggleLiveTranslate={handleToggleLiveTranslate}
                    onRetryLiveTranslate={handleRetryLiveTranslate}
                    audioAssistedTranslation={audioAssistedTranslation}
                    canUseAudioAssistedTranslation={
                      activeEpisode.source === 'drive' && Boolean(driveSession?.ticket)
                    }
                    onToggleAudioAssistedTranslation={handleToggleAudioAssistedTranslation}
                    onApplyCaptionPreset={handleApplyCaptionPreset}
                  />
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setShortcutsOpen((prev) => !prev);
                    setSettingsOpen(false);
                    setChaptersOpen(false);
                    setEpisodesOpen(false);
                  }}
                  aria-expanded={shortcutsOpen}
                  aria-haspopup="dialog"
                  aria-label={t.cinemaPlayer.shortcutsTitle}
                  title={t.cinemaPlayer.shortcutsTitle}
                  data-testid="cinema-shortcuts-button"
                  className="replay-cinema-press hidden md:inline-flex h-8 w-8 items-center justify-center rounded-full text-white/82 hover:bg-white/15 hover:text-white cursor-pointer"
                >
                  <Keyboard className="h-[16px] w-[16px]" strokeWidth={1.9} />
                </button>
              </div>
            </div>

            {/* Row 2: Precision Apple TV+ Pill Scrubber + Live 16:9 Thumbnail Preview */}
            <div className="relative space-y-1.5">
              <CinemaScrubberPreview
                hoverTime={hoverTime}
                hoverPercent={hoverPercent}
                duration={duration}
                directVideoSrc={playbackMode === 'direct' ? resolvedVideoSrc : null}
                driveThumbBaseUrl={driveSession?.thumbBaseUrl ?? null}
                playbackMode={playbackMode}
                hoverChapterTitle={verifiedHoverChapter?.title ?? null}
              />

              <div
                ref={timelineRef}
                role="slider"
                tabIndex={0}
                aria-label={t.cinemaPlayer.timelineAria}
                aria-valuemin={0}
                aria-valuemax={Math.round(duration)}
                aria-valuenow={Math.round(currentTime)}
                aria-valuetext={`${formatVideoTime(currentTime)} / ${formatVideoTime(duration)}`}
                onPointerEnter={handleTimelinePointerEnter}
                onPointerDown={handleTimelinePointerDown}
                onPointerMove={handleTimelinePointerMove}
                onPointerUp={handleTimelinePointerUp}
                onPointerCancel={handleTimelinePointerCancel}
                onPointerLeave={handleTimelinePointerLeave}
                onKeyDown={(e) => {
                  const action = computeTimelineSliderKeyAction(
                    e.key,
                    duration,
                    seekIntervalSeconds
                  );
                  if (!action) return;
                  e.preventDefault();
                  e.stopPropagation();
                  if (action.type === 'delta') {
                    seekBy(action.seconds, undefined, action.side);
                  } else {
                    seekToTime(action.seconds);
                  }
                }}
                data-testid="cinema-timeline-scrubber"
                className="group/scrub relative flex h-6 w-full items-center cursor-pointer focus-visible:outline-2 focus-visible:outline-[#0A84FF] focus-visible:outline-offset-2 rounded-full"
              >
                <div
                  className={cn(
                    'relative w-full overflow-hidden rounded-full bg-white/24 transition-[height] duration-150 shadow-[inset_0_1px_2px_rgba(0,0,0,0.35)]',
                    isScrubbing ? 'h-[10px]' : 'h-[6px] group-hover/scrub:h-[10px]'
                  )}
                >
                  {/* Accurate Buffered RAM Window Bar */}
                  <div
                    style={{
                      left: `${bufferedRange.startPercent}%`,
                      width: `${Math.max(0, bufferedRange.endPercent - bufferedRange.startPercent)}%`,
                    }}
                    className="absolute inset-y-0 bg-white/30 transition-[left,width] duration-150"
                  />
                  {/* Verified OP / ED / Recap Chapter Range Highlights */}
                  {duration > 0 &&
                    chapters.map((chapter) => {
                      if (
                        !isVerifiedChapter(chapter) ||
                        (chapter.kind !== 'intro' &&
                          chapter.kind !== 'outro' &&
                          chapter.kind !== 'recap')
                      ) {
                        return null;
                      }
                      const leftPct = computeTimelinePercent(
                        chapter.startSeconds,
                        duration
                      );
                      const rightPct = computeTimelinePercent(
                        chapter.endSeconds,
                        duration
                      );
                      const widthPct = Math.max(0.5, rightPct - leftPct);
                      return (
                        <span
                          key={`band-${chapter.id}`}
                          aria-hidden="true"
                          data-testid={`cinema-chapter-band-${chapter.kind}`}
                          style={{
                            left: `${leftPct}%`,
                            width: `${widthPct}%`,
                          }}
                          className="pointer-events-none absolute inset-y-0 bg-[#0A84FF]/55"
                        />
                      );
                    })}
                  {/* Subtle Hover Target Ghost Track */}
                  {hoverTime !== null && !isScrubbing && (
                    <div
                      style={{ width: `${hoverPercent}%` }}
                      className="absolute inset-y-0 left-0 rounded-full bg-white/24 transition-[width] duration-75"
                    />
                  )}
                  {/* Apple TV+ Crisp White Played Fill */}
                  <div
                    style={{ width: `${progressPercent}%` }}
                    className="absolute inset-y-0 left-0 rounded-full bg-white shadow-[0_0_10px_rgba(255,255,255,0.45)]"
                  />
                  {/* Interactive Chapter Boundary Dividers & Custom Scene Bookmark Ticks */}
                  {duration > 0 &&
                    chapters.map((chapter) => {
                      if (chapter.startSeconds <= 0) return null;
                      if (!isVerifiedChapter(chapter)) return null;
                      const pct = computeTimelinePercent(
                        chapter.startSeconds,
                        duration
                      );
                      return (
                        <span
                          key={chapter.id}
                          aria-hidden="true"
                          data-testid={`cinema-chapter-tick-${chapter.id}`}
                          style={{ left: `${pct}%` }}
                          className={cn(
                            'pointer-events-none absolute inset-y-0 -translate-x-1/2',
                            chapter.isCustom
                              ? 'w-[3px] bg-[#0A84FF] shadow-[0_0_6px_rgba(10,132,255,0.85)]'
                              : 'w-[2.5px] bg-black/65'
                          )}
                        />
                      );
                    })}
                </div>
                {/* Precision Scrubbing Knob */}
                <span
                  style={{ left: `${progressPercent}%` }}
                  className={cn(
                    'pointer-events-none absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_2px_10px_rgba(0,0,0,0.65)] transition-[transform,opacity] duration-150 ease-out',
                    isScrubbing
                      ? 'scale-110 opacity-100'
                      : 'scale-75 opacity-0 group-hover/scrub:scale-100 group-hover/scrub:opacity-100'
                  )}
                />
              </div>

              {/* Row 3: Flanking Apple TV+ Tabular Timecodes + Estimated Finish Clock */}
              <div className="flex items-center justify-between text-[12px] font-medium text-white/75 tabular-nums">
                <span>{formatVideoTime(currentTime)}</span>
                <div className="flex items-center gap-2">
                  {(() => {
                    const endsAt = formatEndsAtClock(
                      currentTime,
                      duration,
                      effectivePlaybackRate,
                      Date.now(),
                      locale
                    );
                    if (!endsAt) return null;
                    return (
                      <span
                        data-testid="cinema-ends-at-clock"
                        className="hidden sm:inline text-[11.5px] font-normal text-white/68 tabular-nums"
                      >
                        {locale === 'pt-BR'
                          ? `Termina às ${endsAt}`
                          : locale === 'ja'
                            ? `${endsAt} 終了予定`
                            : `Ends at ${endsAt}`}
                      </span>
                    );
                  })()}
                  <button
                    type="button"
                    onClick={() => setShowRemaining((prev) => !prev)}
                    aria-label={
                      showRemaining
                        ? locale === 'pt-BR'
                          ? 'Mostrar duração total'
                          : locale === 'ja'
                            ? '合計時間を表示'
                            : 'Show total duration'
                        : locale === 'pt-BR'
                          ? 'Mostrar tempo restante'
                          : locale === 'ja'
                            ? '残り時間を表示'
                            : 'Show remaining time'
                    }
                    className="inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded-md px-1.5 text-white/75 hover:bg-white/10 hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A84FF]"
                  >
                    {showRemaining
                      ? formatRemainingTime(currentTime, duration)
                      : formatVideoTime(duration)}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
        </div>

        {/* Slide-Over Liquid Glass Episodes Shelf (Apple TV+ Style with Artwork & Per-Episode Progress) */}
        <CinemaEpisodesDrawer
          open={episodesOpen}
          animeTitle={animeTitle}
          coverUrl={coverUrl}
          episodes={episodes}
          activeEpisodeId={activeEpisode.id}
          episodesWatched={episodesWatched}
          resumeSnapshot={resumeSnapshot}
          getEpisodeResumeKey={getEpisodeResumeKey}
          prefersReducedMotion={prefersReducedMotion}
          onClose={() => setEpisodesOpen(false)}
          onSelectEpisode={(ep) => {
            flushCurrentResume();
            onSelectEpisode(ep);
            setEpisodesOpen(false);
          }}
          onPointerOverChange={(over) => {
            pointerOverControlsRef.current = over;
          }}
        />

        {/* Keyboard Shortcuts Overlay Sheet (`?`) */}
        <CinemaShortcutsSheet
          open={shortcutsOpen}
          onClose={() => setShortcutsOpen(false)}
          seekIntervalSeconds={seekIntervalSeconds}
          prefersReducedMotion={prefersReducedMotion}
        />
      </div>
    </div>
  );

  return createPortal(playerNode, document.body);
}

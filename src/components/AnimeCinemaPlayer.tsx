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
  Bookmark,
  Check,
  Cloud,
  EyeOff,
  FastForward,
  Film,
  Gauge,
  Keyboard,
  ListVideo,
  Loader2,
  Maximize2,
  Minimize2,
  PictureInPicture2,
  Play,
  RefreshCw,
  Settings,
  SkipBack,
  SkipForward,
  Subtitles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useI18n } from '@/src/hooks/useI18n';
import { interpolate } from '@/src/lib/i18n';
import {
  GoogleDriveAuthExpiredError,
  buildDrivePreviewUrl,
  fetchDriveSubtitleText,
  formatDriveFileSize,
  probeDriveMediaInfo,
  requestDriveStreamSession,
  type DriveAudioTrack,
  type DriveStreamSession,
  type DriveSubtitleTrack,
  type GoogleDriveItem,
} from '@/src/lib/google-drive';
import {
  SUBTITLE_COLOR_HEX_MAP,
  SUBTITLE_FONT_CSS_MAP,
  clearEpisodeResume,
  formatMediaTrackLabel,
  loadAllEpisodeResumes,
  loadEpisodeResume,
  loadPlayerPreferences,
  saveEpisodeResume,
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
import {
  buildSubtitleTranslationCacheKey,
  formatSubtitleTargetLabel,
  inferSourceTrackCode,
  loadCachedTranslatedCues,
  mergeTranslatedCues,
  resolveTranslationTargetLang,
  saveCachedTranslatedCues,
  selectNextTranslationBatch,
  shouldAutoTranslateSubtitleTrack,
} from '@/src/lib/subtitle-translator';
import {
  SKIP_INTRO_SECONDS,
  buildTranscodeStreamUrl,
  clampVolume,
  computeNumberKeySeekTarget,
  computeSeekTarget,
  computeTimelinePercent,
  computeVideoStageBounds,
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
  findActiveSubtitleCues,
  parseSubtitlesToCues,
  type SubtitleCue,
} from '@/src/lib/subtitles';
import { APPLE_EASE, APPLE_SPRING_SNAPPY } from '@/src/lib/motion';
import { cn } from '@/src/lib/utils';
import {
  ApplePauseGlyph,
  ApplePlayGlyph,
  AspectFillIcon,
  AspectFitIcon,
  SeekBackwardIcon,
  SeekForwardIcon,
} from '@/src/components/CinemaIcons';
import {
  addCustomChapterMark,
  buildEpisodeChapters,
  findNextChapter,
  findPreviousChapter,
  getActiveChapter,
  getSkippableChapter,
  loadCustomChapterMarks,
  removeCustomChapterMark,
  type AppleCaptionPreset,
  type CinemaChapter,
  type CustomChapterMark,
} from '@/src/lib/cinema-pro';
import { CinemaChaptersMenu } from '@/src/components/CinemaChaptersMenu';
import { CinemaScrubberPreview } from '@/src/components/CinemaScrubberPreview';
import {
  CinemaSettingsMenu,
  type CinemaSubtitleOption,
  type SettingsMenuView,
} from '@/src/components/CinemaSettingsMenu';
import { CinemaShortcutsSheet } from '@/src/components/CinemaShortcutsSheet';
import { CinemaVolumeCapsule } from '@/src/components/CinemaVolumeCapsule';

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
  /** Optional synthetic preview metadata used for deterministic stage verification */
  previewDurationSeconds?: number;
  previewInitialSeconds?: number;
  previewSubtitleLine?: string;
}

interface AnimeCinemaPlayerProps {
  open: boolean;
  onClose: () => void;
  animeTitle: string;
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
}

const OSD_HIDE_DELAY_MS = 2800;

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
  animeTitle,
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
  const suppressNextClickRef = useRef(false);
  const lastPointerTypeRef = useRef<string>('mouse');
  const lastMousePosRef = useRef<{ x: number; y: number } | null>(null);
  const pointerOverControlsRef = useRef(false);
  const focusInsideControlsRef = useRef(false);

  // Resume & subtitle tracking refs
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
  const [transcodeOffset, setTranscodeOffset] = useState(0);
  const [transcodeCompatMode, setTranscodeCompatMode] = useState(false);
  const [loadingStream, setLoadingStream] = useState(false);
  const [playbackMode, setPlaybackMode] = useState<'direct' | 'transcode' | 'cloud'>('direct');
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [streamError, setStreamError] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [skipIntroDismissed, setSkipIntroDismissed] = useState(false);
  const [failedThumbIds, setFailedThumbIds] = useState<Record<string, boolean>>({});

  // Discovered media tracks & custom Apple Cinema subtitles
  const [audioTracks, setAudioTracks] = useState<DriveAudioTrack[]>([]);
  const [subtitleTracks, setSubtitleTracks] = useState<DriveSubtitleTrack[]>([]);
  const [selectedAudioStream, setSelectedAudioStream] = useState<number | null>(null);
  const [externalSubtitles, setExternalSubtitles] = useState<CinemaSubtitleOption[]>([]);
  const [activeSubtitleId, setActiveSubtitleId] = useState<string | null>(null);
  const [activeSubtitleCues, setActiveSubtitleCues] = useState<SubtitleCue[]>([]);
  const [loadingSubtitles, setLoadingSubtitles] = useState(false);
  const [subtitleOffsetSeconds, setSubtitleOffsetSeconds] = useState(0);
  const userChoseSubtitleRef = useRef(false);

  // Real-time simultaneous subtitle translation (sliding-window context + local cache)
  const [liveTranslateEnabled, setLiveTranslateEnabled] = useState(false);
  const [liveTranslateManualOverride, setLiveTranslateManualOverride] = useState<boolean | null>(
    null
  );
  const [translatedCuesMap, setTranslatedCuesMap] = useState<Record<number, string>>({});
  const [liveTranslateBusy, setLiveTranslateBusy] = useState(false);
  const [liveTranslateError, setLiveTranslateError] = useState<string | null>(null);
  const liveTranslateInFlightRef = useRef(false);
  const liveTranslateCurrentTimeRef = useRef(0);

  // Playback state + persisted preferences
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedPercent, setBufferedPercent] = useState(0);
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
  const [showRemaining, setShowRemaining] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);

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
  const [customChapterMarks, setCustomChapterMarks] = useState<CustomChapterMark[]>([]);
  const [dismissedSkipChapterIds, setDismissedSkipChapterIds] = useState<string[]>([]);
  const [resumeSnapshot, setResumeSnapshot] = useState<Record<string, EpisodeResumeEntry>>({});
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsView, setSettingsView] = useState<SettingsMenuView>('root');
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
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

  const episodeResumeKey = useMemo(
    () => getEpisodeResumeKey(activeEpisode, animeTitle),
    [activeEpisode, animeTitle]
  );

  const chapters = useMemo(
    () =>
      buildEpisodeChapters(duration, locale, {
        customMarks: customChapterMarks,
      }),
    [duration, locale, customChapterMarks]
  );

  const activeChapter = useMemo(
    () => getActiveChapter(chapters, currentTime),
    [chapters, currentTime]
  );

  const hoverChapter = useMemo(
    () => (hoverTime !== null ? getActiveChapter(chapters, hoverTime) : null),
    [chapters, hoverTime]
  );

  const skippableChapter = useMemo(
    () => getSkippableChapter(chapters, currentTime, dismissedSkipChapterIds),
    [chapters, currentTime, dismissedSkipChapterIds]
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
          embedded.push({
            id: `embedded-${track.streamIndex}`,
            label: formatMediaTrackLabel(track, idx),
            url: `${driveSession.subtitleBaseUrl}/${track.streamIndex}`,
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

  const liveTranslateTargetLang = useMemo(() => {
    const prefs = loadPlayerPreferences(undefined, profileId);
    return resolveTranslationTargetLang(prefs.preferredSubtitleLang, locale);
  }, [locale, profileId, open]);

  const liveTranslatePairLabel = useMemo(() => {
    const src = inferSourceTrackCode(activeSubtitleOption);
    const dst = formatSubtitleTargetLabel(liveTranslateTargetLang);
    return `${src} → ${dst}`;
  }, [activeSubtitleOption, liveTranslateTargetLang]);

  const displaySubtitleCues = useMemo(
    () =>
      liveTranslateEnabled
        ? mergeTranslatedCues(activeSubtitleCues, translatedCuesMap)
        : activeSubtitleCues,
    [activeSubtitleCues, liveTranslateEnabled, translatedCuesMap]
  );

  const activeCues = useMemo(
    () =>
      activeSubtitleOption
        ? findActiveSubtitleCues(displaySubtitleCues, currentTime, subtitleOffsetSeconds)
        : [],
    [displaySubtitleCues, activeSubtitleOption, currentTime, subtitleOffsetSeconds]
  );

  useEffect(() => {
    liveTranslateCurrentTimeRef.current = currentTime;
  }, [currentTime]);

  // Auto-enable simultaneous translation when the chosen track lacks the user's preferred language
  useEffect(() => {
    if (!open || !activeSubtitleOption) {
      setLiveTranslateEnabled(false);
      setTranslatedCuesMap({});
      setLiveTranslateError(null);
      return;
    }
    const prefs = loadPlayerPreferences(undefined, profileId);
    const autoShouldRun = shouldAutoTranslateSubtitleTrack(
      activeSubtitleOption,
      prefs.preferredSubtitleLang,
      locale,
      prefs.autoTranslateSubtitles
    );
    const nextEnabled =
      liveTranslateManualOverride !== null ? liveTranslateManualOverride : autoShouldRun;
    setLiveTranslateEnabled(nextEnabled);
    setLiveTranslateError(null);

    if (episodeResumeKey) {
      const cacheKey = buildSubtitleTranslationCacheKey(
        episodeResumeKey,
        activeSubtitleOption.id,
        liveTranslateTargetLang
      );
      setTranslatedCuesMap(loadCachedTranslatedCues(cacheKey));
    } else {
      setTranslatedCuesMap({});
    }
  }, [
    episodeResumeKey,
    activeSubtitleOption,
    liveTranslateManualOverride,
    liveTranslateTargetLang,
    locale,
    open,
    profileId,
  ]);

  // Reset manual override when switching episodes or subtitle tracks
  useEffect(() => {
    setLiveTranslateManualOverride(null);
  }, [episodeResumeKey, activeSubtitleId]);

  // Rolling-window real-time subtitle batch translator prioritized around playhead
  useEffect(() => {
    if (
      !open ||
      !liveTranslateEnabled ||
      !activeSubtitleOption ||
      activeSubtitleCues.length === 0 ||
      liveTranslateError
    ) {
      return;
    }
    if (liveTranslateInFlightRef.current) return;

    const plan = selectNextTranslationBatch(
      activeSubtitleCues,
      translatedCuesMap,
      liveTranslateCurrentTimeRef.current,
      20,
      4
    );
    if (!plan) return;

    const controller = new AbortController();
    liveTranslateInFlightRef.current = true;
    setLiveTranslateBusy(true);

    void (async () => {
      try {
        const res = await fetch(buildApiUrl('/api/subtitles/translate'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            targetLang: liveTranslateTargetLang,
            sourceLang: inferSourceTrackCode(activeSubtitleOption),
            animeTitle,
            previousContext: plan.previousContext,
            cues: plan.items,
          }),
          signal: controller.signal,
        });

        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          translations?: Array<{ index: number; text: string }>;
        };

        if (!res.ok) {
          if (!controller.signal.aborted) {
            setLiveTranslateError(
              data.error ||
                (locale === 'en'
                  ? 'Live translation unavailable right now.'
                  : 'Tradução simultânea indisponível no momento.')
            );
          }
          return;
        }

        if (controller.signal.aborted) return;
        const incoming = data.translations ?? [];
        if (incoming.length === 0) return;

        setTranslatedCuesMap((prev) => {
          const next = { ...prev };
          for (const item of incoming) {
            next[item.index] = item.text;
          }
          if (episodeResumeKey) {
            const cacheKey = buildSubtitleTranslationCacheKey(
              episodeResumeKey,
              activeSubtitleOption.id,
              liveTranslateTargetLang
            );
            saveCachedTranslatedCues(cacheKey, liveTranslateTargetLang, next);
          }
          return next;
        });
      } catch {
        if (!controller.signal.aborted) {
          setLiveTranslateError(
            locale === 'en'
              ? 'Connection error during subtitle translation.'
              : 'Erro de conexão durante a tradução simultânea.'
          );
        }
      } finally {
        liveTranslateInFlightRef.current = false;
        if (!controller.signal.aborted) {
          setLiveTranslateBusy(false);
        }
      }
    })();

    return () => {
      controller.abort();
      liveTranslateInFlightRef.current = false;
    };
  }, [
    episodeResumeKey,
    activeSubtitleCues,
    activeSubtitleOption,
    animeTitle,
    liveTranslateEnabled,
    liveTranslateError,
    liveTranslateTargetLang,
    locale,
    open,
    translatedCuesMap,
  ]);

  const episodeHeadline = useMemo(() => {
    if (!activeEpisode) return '';
    const cleaned = formatCleanEpisodeTitle(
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
        settingsOpen ||
        shortcutsOpen ||
        streamError ||
        pointerOverControlsRef.current ||
        focusInsideControlsRef.current ||
        playbackMode === 'cloud'
      ) {
        return;
      }
      hideTimerRef.current = window.setTimeout(() => {
        setOsdVisible(false);
      }, OSD_HIDE_DELAY_MS);
    },
    [episodesOpen, isScrubbing, playbackMode, settingsOpen, shortcutsOpen, streamError]
  );

  const revealOsd = useCallback(() => {
    setOsdVisible(true);
    scheduleOsdHide(isPlaying);
  }, [isPlaying, scheduleOsdHide]);

  const flushCurrentResume = useCallback(() => {
    const snap = latestPlaybackRef.current;
    if (!snap.episodeKey || snap.ended) return;
    if (snap.currentTime > 0) {
      saveEpisodeResume(snap.episodeKey, snap.currentTime, snap.duration);
    }
  }, []);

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

    let picked: CinemaSubtitleOption | null = null;
    for (const token of preferredTokens) {
      picked =
        subtitleOptions.find(
          (opt) =>
            (opt.language && opt.language.toLowerCase().includes(token)) ||
            opt.label.toLowerCase().includes(token)
        ) ?? null;
      if (picked) break;
    }
    const chosen = picked ?? subtitleOptions[0];
    if (chosen) {
      setActiveSubtitleId(chosen.id);
      lastActiveSubtitleIdRef.current = chosen.id;
    }
  }, [activeSubtitleId, locale, open, profileId, subtitleOptions]);

  // Load cues whenever active subtitle changes (external raw text, Drive sidecar, or streamed Drive WebVTT)
  useEffect(() => {
    if (!activeSubtitleOption) {
      setActiveSubtitleCues([]);
      setLoadingSubtitles(false);
      return;
    }
    if (activeSubtitleOption.rawText !== undefined) {
      setActiveSubtitleCues(parseSubtitlesToCues(activeSubtitleOption.rawText));
      setLoadingSubtitles(false);
      return;
    }

    const controller = new AbortController();
    setLoadingSubtitles(true);
    setActiveSubtitleCues([]);

    if (activeSubtitleOption.source === 'sidecar' && activeSubtitleOption.driveFileId && driveAccessToken) {
      void fetchDriveSubtitleText(
        driveAccessToken,
        activeSubtitleOption.driveFileId,
        controller.signal
      )
        .then((raw) => {
          if (!controller.signal.aborted && raw) {
            setActiveSubtitleCues(parseSubtitlesToCues(raw));
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) setActiveSubtitleCues([]);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoadingSubtitles(false);
        });
      return () => controller.abort();
    }

    // Stream-read embedded MKV WebVTT so cues render incrementally within 1–2s instead of waiting for full file EOF
    void (async () => {
      try {
        const res = await fetch(activeSubtitleOption.url, {
          signal: controller.signal,
        });
        if (!res.ok) {
          if (!controller.signal.aborted) setActiveSubtitleCues([]);
          return;
        }
        if (!res.body) {
          const fullText = await res.text();
          if (!controller.signal.aborted && fullText) {
            setActiveSubtitleCues(parseSubtitlesToCues(fullText));
          }
          return;
        }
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
            if (done || now - lastParsedAt >= 450) {
              lastParsedAt = now;
              const cues = parseSubtitlesToCues(buffer);
              if (cues.length > 0) {
                setActiveSubtitleCues(cues);
                setLoadingSubtitles(false);
              }
            }
          }
          if (done) {
            buffer += decoder.decode();
            if (buffer) {
              setActiveSubtitleCues(parseSubtitlesToCues(buffer));
            }
            break;
          }
        }
      } catch {
        if (!controller.signal.aborted) {
          setActiveSubtitleCues([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoadingSubtitles(false);
        }
      }
    })();

    return () => controller.abort();
  }, [activeSubtitleOption, driveAccessToken]);

  // Refresh saved episode progress bars whenever Episodes drawer opens
  useEffect(() => {
    if (episodesOpen) {
      flushCurrentResume();
      setResumeSnapshot(loadAllEpisodeResumes());
    }
  }, [episodesOpen, flushCurrentResume]);

  // Resolve active media URL (local ObjectURL directly, or Google Drive Range-stream ticket)
  useEffect(() => {
    if (!open || !activeEpisode) return;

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

    setCurrentTime(0);
    setDuration(0);
    setBufferedPercent(0);
    setTranscodeOffset(0);
    setTranscodeCompatMode(false);
    setSkipIntroDismissed(false);
    setDismissedSkipChapterIds([]);
    setCustomChapterMarks(loadCustomChapterMarks(episodeResumeKey));
    setIsPlaying(false);
    setIsBuffering(false);
    setStreamError(false);
    setFallbackNotice(null);
    setResumedBannerSeconds(null);
    setUpNextDismissed(false);
    setAutoPlayCountdown(null);
    setPlaybackMode('direct');
    setDriveSession(null);
    setAudioTracks([]);
    setSubtitleTracks([]);
    setSelectedAudioStream(null);
    setExternalSubtitles([]);
    setActiveSubtitleId(null);
    setActiveSubtitleCues([]);
    setLoadingSubtitles(false);
    setSubtitleOffsetSeconds(0);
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
      setBufferedPercent(64);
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
      return;
    }

    if (!driveAccessToken || !activeEpisode.driveFileId) {
      setPlaybackMode('cloud');
      setLoadingStream(false);
      return;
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
          setDriveSession(session);
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        if (err instanceof GoogleDriveAuthExpiredError) {
          onDriveAuthExpired?.();
        }
        setPlaybackMode('cloud');
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingStream(false);
        }
      });

    return () => {
      controller.abort();
      flushCurrentResume();
    };
  }, [
    open,
    activeEpisode,
    episodeResumeKey,
    driveAccessToken,
    onDriveAuthExpired,
    flushCurrentResume,
    retryNonce,
  ]);

  // Background probe of duration, codec compatibility, audio tracks, and embedded subtitle tracks
  useEffect(() => {
    if (!open || !driveSession?.probeUrl) return;
    const controller = new AbortController();
    void probeDriveMediaInfo(driveSession.probeUrl, controller.signal).then(
      (info) => {
        if (controller.signal.aborted || !info) return;
        if (info.duration && info.duration > 0) {
          setDuration((prev) =>
            playbackMode === 'transcode' || prev <= 0 ? info.duration! : prev
          );
        }
        setAudioTracks(info.audioTracks);
        setSubtitleTracks(info.subtitleTracks);

        // Proactively switch to live H.264/AAC transcode when file uses HEVC, Hi10P, DTS, AC3/EAC3, or FLAC
        if (
          info.needsTranscode &&
          playbackMode === 'direct' &&
          driveSession.transcodeUrl
        ) {
          const resumeTarget =
            pendingResumeRef.current ??
            (latestPlaybackRef.current.currentTime > 1
              ? latestPlaybackRef.current.currentTime
              : 0);
          pendingResumeRef.current = null;
          setPlaybackMode('transcode');
          setTranscodeOffset(Math.floor(resumeTarget));
          if (resumeTarget > 0) {
            setCurrentTime(resumeTarget);
          }
          setIsBuffering(true);
          setFallbackNotice(t.cinemaPlayer.transcodingHint);
        }
      }
    );
    return () => controller.abort();
  }, [
    open,
    driveSession?.probeUrl,
    driveSession?.transcodeUrl,
    playbackMode,
    t.cinemaPlayer.transcodingHint,
  ]);

  const resolvedVideoSrc = useMemo(() => {
    if (!activeEpisode) return null;
    if (activeEpisode.source === 'local') return activeEpisode.localUrl ?? null;
    if (!driveSession) return null;
    if (playbackMode === 'transcode') {
      return buildTranscodeStreamUrl(
        driveSession.transcodeUrl,
        transcodeOffset,
        selectedAudioStream,
        transcodeCompatMode
      );
    }
    return driveSession.streamUrl;
  }, [
    activeEpisode,
    driveSession,
    playbackMode,
    transcodeOffset,
    selectedAudioStream,
    transcodeCompatMode,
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
      settingsOpen ||
      shortcutsOpen ||
      streamError ||
      isScrubbing ||
      focusInsideControlsRef.current ||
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
    settingsOpen,
    shortcutsOpen,
    streamError,
    isScrubbing,
    playbackMode,
    scheduleOsdHide,
  ]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
      if (feedbackTimerRef.current !== null) window.clearTimeout(feedbackTimerRef.current);
      if (resumeBannerTimerRef.current !== null) window.clearTimeout(resumeBannerTimerRef.current);
      if (seekBurstTimerRef.current !== null) window.clearTimeout(seekBurstTimerRef.current);
      if (holdSpeedTimerRef.current !== null) window.clearTimeout(holdSpeedTimerRef.current);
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

  const seekBy = useCallback(
    (deltaSeconds: number, label?: string, burstSide?: 'left' | 'right') => {
      const video = videoRef.current;
      if (!video || !isNativeOsdMode) return;
      if (playbackMode === 'transcode') {
        const effectiveNow =
          transcodeOffset + (Number.isFinite(video.currentTime) ? video.currentTime : 0);
        const target = computeSeekTarget(effectiveNow, deltaSeconds, duration);
        setTranscodeOffset(Math.floor(target));
        setCurrentTime(target);
        setIsBuffering(true);
      } else {
        const target = computeSeekTarget(
          video.currentTime,
          deltaSeconds,
          video.duration || duration
        );
        video.currentTime = target;
        setCurrentTime(target);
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
      duration,
      isNativeOsdMode,
      playbackMode,
      revealOsd,
      showTransientFeedback,
      transcodeOffset,
      triggerSeekBurst,
    ]
  );

  const seekToTime = useCallback(
    (seconds: number) => {
      const video = videoRef.current;
      const total =
        playbackMode === 'transcode' ? duration : video?.duration || duration;
      if (!Number.isFinite(total) || total <= 0) return;
      const target = Math.max(0, Math.min(total, seconds));
      if (!video) {
        setCurrentTime(target);
        return;
      }
      if (playbackMode === 'transcode') {
        setTranscodeOffset(Math.floor(target));
        setCurrentTime(target);
        setIsBuffering(true);
      } else {
        video.currentTime = target;
        setCurrentTime(target);
      }
    },
    [duration, playbackMode]
  );

  const seekToPercent = useCallback(
    (percent: number) => {
      const video = videoRef.current;
      const total =
        playbackMode === 'transcode' ? duration : video?.duration || duration;
      if (!Number.isFinite(total) || total <= 0) return;
      seekToTime((percent / 100) * total);
    },
    [duration, playbackMode, seekToTime]
  );

  const restartEpisode = useCallback(() => {
    clearEpisodeResume(episodeResumeKey);
    pendingResumeRef.current = null;
    setResumedBannerSeconds(null);
    const video = videoRef.current;
    if (playbackMode === 'transcode') {
      setTranscodeOffset(0);
      setCurrentTime(0);
      setIsBuffering(true);
    } else if (video) {
      video.currentTime = 0;
      setCurrentTime(0);
    }
    showTransientFeedback('0:00');
    revealOsd();
  }, [episodeResumeKey, playbackMode, revealOsd, showTransientFeedback]);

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

  const handleJumpRelativeChapter = useCallback(
    (direction: -1 | 1) => {
      if (chapters.length === 0) return;
      const target =
        direction === 1
          ? findNextChapter(chapters, currentTime)
          : findPreviousChapter(chapters, currentTime);
      if (!target) return;
      seekToTime(target.startSeconds);
      showTransientFeedback(`${target.title} · ${formatVideoTime(target.startSeconds)}`);
      revealOsd();
    },
    [chapters, currentTime, revealOsd, seekToTime, showTransientFeedback]
  );

  const handleBookmarkCurrentMoment = useCallback(
    (customTitle?: string) => {
      if (!episodeResumeKey || duration <= 0) return;
      const defaultTitle =
        locale === 'pt-BR'
          ? `Cena ${formatVideoTime(currentTime)}`
          : locale === 'ja'
            ? `シーン ${formatVideoTime(currentTime)}`
            : `Scene ${formatVideoTime(currentTime)}`;
      const finalTitle = customTitle?.trim() || defaultTitle;
      const updated = addCustomChapterMark(
        episodeResumeKey,
        currentTime,
        finalTitle
      );
      setCustomChapterMarks(updated);
      showTransientFeedback(
        locale === 'pt-BR'
          ? `Marcado · ${finalTitle}`
          : locale === 'ja'
            ? `保存 · ${finalTitle}`
            : `Bookmarked · ${finalTitle}`
      );
      revealOsd();
    },
    [currentTime, duration, episodeResumeKey, locale, revealOsd, showTransientFeedback]
  );

  const handleDeleteCustomChapter = useCallback(
    (chapterId: string) => {
      if (!episodeResumeKey) return;
      const updated = removeCustomChapterMark(episodeResumeKey, chapterId);
      setCustomChapterMarks(updated);
    },
    [episodeResumeKey]
  );

  const handleAdjustSubtitleOffset = useCallback((deltaSeconds: number) => {
    setSubtitleOffsetSeconds((prev) => {
      const next = Math.max(-5, Math.min(5, Math.round((prev + deltaSeconds) * 100) / 100));
      return next;
    });
  }, []);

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
      setSelectedAudioStream(streamIndex);
      if (
        activeEpisode?.source === 'drive' &&
        driveSession?.transcodeUrl &&
        streamIndex !== null
      ) {
        setTranscodeOffset(Math.max(0, Math.floor(currentTime)));
        setPlaybackMode('transcode');
        setIsBuffering(true);
      }
      showTransientFeedback(label);
    },
    [activeEpisode?.source, currentTime, driveSession?.transcodeUrl, showTransientFeedback]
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
      subtitleOptions[0] ||
      null;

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
      try {
        const rawText = await file.text();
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
        // Ignore unreadable local subtitle file
      }
    },
    [showTransientFeedback, t.cinemaPlayer]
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

  const handleSkipActiveChapter = useCallback(() => {
    if (skippableChapter) {
      setDismissedSkipChapterIds((prev) =>
        prev.includes(skippableChapter.id)
          ? prev
          : [...prev, skippableChapter.id]
      );
      if (
        skippableChapter.kind === 'outro' &&
        duration > 0 &&
        skippableChapter.endSeconds >= duration - 5 &&
        nextEpisode
      ) {
        handlePlayNext();
        return;
      }
      seekToTime(skippableChapter.endSeconds);
      showTransientFeedback(
        skippableChapter.kind === 'outro'
          ? locale === 'pt-BR'
            ? 'Encerramento pulado'
            : locale === 'ja'
              ? 'エンディングをスキップ'
              : 'Skipped Ending'
          : locale === 'pt-BR'
            ? 'Abertura pulada'
            : locale === 'ja'
              ? 'オープニングをスキップ'
              : 'Skipped Opening'
      );
      revealOsd();
      return;
    }
    setSkipIntroDismissed(true);
    seekBy(SKIP_INTRO_SECONDS, `+${SKIP_INTRO_SECONDS}s`);
  }, [
    duration,
    handlePlayNext,
    locale,
    nextEpisode,
    revealOsd,
    seekBy,
    seekToTime,
    showTransientFeedback,
    skippableChapter,
  ]);

  const handlePlayPrevious = useCallback(() => {
    if (!previousEpisode) return;
    flushCurrentResume();
    setAutoPlayCountdown(null);
    onSelectEpisode(previousEpisode);
  }, [flushCurrentResume, onSelectEpisode, previousEpisode]);

  const handleExitPlayer = useCallback(() => {
    flushCurrentResume();
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
    onClose();
  }, [flushCurrentResume, onClose]);

  const handleToggleStreamMode = useCallback(() => {
    setFallbackNotice(null);
    setStreamError(false);
    setTranscodeOffset(0);
    setSelectedAudioStream(null);
    setPlaybackMode((prev) => (prev === 'cloud' ? 'direct' : 'cloud'));
  }, []);

  // Apple HIG playing-video.md — System Now Playing / Media Session API integration
  useEffect(() => {
    if (!open || !activeEpisode || typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }
    const ms = navigator.mediaSession;
    try {
      if (typeof MediaMetadata !== 'undefined') {
        ms.metadata = new MediaMetadata({
          title: episodeHeadline || activeEpisode.name,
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
      ms.setActionHandler('seekbackward', () => seekBy(-seekIntervalSeconds));
      ms.setActionHandler('seekforward', () => seekBy(seekIntervalSeconds));
      ms.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') {
          seekToTime(details.seekTime);
        }
      });
      ms.setActionHandler('nexttrack', nextEpisode ? handlePlayNext : null);
      ms.setActionHandler('previoustrack', previousEpisode ? handlePlayPrevious : null);
    } catch {
      // Ignore browsers with partial MediaSession support
    }

    return () => {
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
    activeEpisode,
    animeTitle,
    coverUrl,
    episodeHeadline,
    seekBy,
    seekIntervalSeconds,
    seekToTime,
    nextEpisode,
    previousEpisode,
    handlePlayNext,
    handlePlayPrevious,
  ]);

  useEffect(() => {
    if (!open || typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
      if (
        typeof navigator.mediaSession.setPositionState === 'function' &&
        Number.isFinite(duration) &&
        duration > 0
      ) {
        navigator.mediaSession.setPositionState({
          duration,
          playbackRate: effectivePlaybackRate,
          position: Math.max(0, Math.min(duration, currentTime)),
        });
      }
    } catch {
      // Ignore invalid position state errors
    }
  }, [open, isPlaying, duration, currentTime, effectivePlaybackRate]);

  // Keyboard shortcuts (Apple TV+ / Netflix / Crunchyroll ergonomics)
  useEffect(() => {
    if (!open) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target instanceof HTMLInputElement && target.type !== 'range') {
        return;
      }

      const isTvBackKey =
        e.key === 'Escape' ||
        e.key === 'GoBack' ||
        e.key === 'BrowserBack' ||
        e.key === 'XF86Back' ||
        e.keyCode === 4 ||
        e.keyCode === 461 ||
        e.keyCode === 10009;

      if (isTvBackKey) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (shortcutsOpen) {
          setShortcutsOpen(false);
          return;
        }
        if (settingsOpen && settingsView !== 'root') {
          setSettingsView('root');
          return;
        }
        if (settingsOpen) {
          setSettingsOpen(false);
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
        handleExitPlayer();
        return;
      }

      if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
        setSettingsOpen(false);
        setChaptersOpen(false);
        setEpisodesOpen(false);
        return;
      }

      const lower = e.key.toLowerCase();
      const isTvPlayPause =
        e.key === ' ' ||
        lower === 'k' ||
        e.key === 'MediaPlayPause' ||
        e.key === 'DPAD_CENTER' ||
        e.key === 'Select' ||
        e.keyCode === 23 ||
        e.keyCode === 85 ||
        e.keyCode === 179;

      if (isTvPlayPause) {
        // If user focused an explicit OSD button via Tab/D-pad, let Enter/Select click it
        if (
          (e.key === 'DPAD_CENTER' || e.key === 'Select' || e.keyCode === 23) &&
          target instanceof HTMLButtonElement
        ) {
          return;
        }
        e.preventDefault();
        togglePlay();
      } else if (e.shiftKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        handleJumpRelativeChapter(-1);
      } else if (e.shiftKey && e.key === 'ArrowRight') {
        e.preventDefault();
        handleJumpRelativeChapter(1);
      } else if (
        e.key === 'ArrowLeft' ||
        e.key === 'DPAD_LEFT' ||
        e.key === 'MediaRewind' ||
        e.keyCode === 21 ||
        lower === 'j'
      ) {
        e.preventDefault();
        seekBy(-seekIntervalSeconds, undefined, 'left');
      } else if (
        e.key === 'ArrowRight' ||
        e.key === 'DPAD_RIGHT' ||
        e.key === 'MediaFastForward' ||
        e.keyCode === 22 ||
        lower === 'l'
      ) {
        e.preventDefault();
        seekBy(seekIntervalSeconds, undefined, 'right');
      } else if (e.key === 'ArrowUp' || e.key === 'DPAD_UP' || e.keyCode === 19) {
        e.preventDefault();
        adjustVolume(0.1);
      } else if (e.key === 'ArrowDown' || e.key === 'DPAD_DOWN' || e.keyCode === 20) {
        e.preventDefault();
        adjustVolume(-0.1);
      } else if (lower === 'm') {
        e.preventDefault();
        toggleMute();
      } else if (lower === 'c') {
        e.preventDefault();
        toggleSubtitlesShortcut();
      } else if (lower === 'g') {
        e.preventDefault();
        setChaptersOpen((prev) => !prev);
        setSettingsOpen(false);
        setEpisodesOpen(false);
        setShortcutsOpen(false);
      } else if (e.shiftKey && lower === 'b') {
        e.preventDefault();
        handleBookmarkCurrentMoment();
      } else if (lower === 'z') {
        e.preventDefault();
        handleToggleVideoFit();
      } else if (lower === 'f') {
        e.preventDefault();
        void toggleFullscreen();
      } else if (lower === 's') {
        e.preventDefault();
        handleSkipActiveChapter();
      } else if (lower === 'e' && episodes.length > 0) {
        e.preventDefault();
        setEpisodesOpen((prev) => !prev);
        setSettingsOpen(false);
        setChaptersOpen(false);
        setShortcutsOpen(false);
      } else if (lower === 'n' && nextEpisode) {
        e.preventDefault();
        handlePlayNext();
      } else if ((!e.shiftKey && lower === 'b' || (e.shiftKey && lower === 'p')) && previousEpisode) {
        e.preventDefault();
        handlePlayPrevious();
      } else if (lower === 'p' && !e.shiftKey && canUsePiP) {
        e.preventDefault();
        void togglePictureInPicture();
      } else if (lower === 'h') {
        e.preventDefault();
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
      } else if (e.key === '[') {
        e.preventDefault();
        const nextSpeed = stepPlaybackSpeed(playbackRate, -1);
        handleSelectPlaybackRate(nextSpeed);
      } else if (e.key === ']') {
        e.preventDefault();
        const nextSpeed = stepPlaybackSpeed(playbackRate, 1);
        handleSelectPlaybackRate(nextSpeed);
      } else if ((e.key === ',' || e.key === '.') && !isPlaying && isNativeOsdMode) {
        e.preventDefault();
        const frameDelta = e.key === '.' ? 1 / 24 : -1 / 24;
        const video = videoRef.current;
        if (video && playbackMode === 'direct') {
          const target = Math.max(0, Math.min(duration || Infinity, video.currentTime + frameDelta));
          video.currentTime = target;
          setCurrentTime(target);
          showTransientFeedback(e.key === '.' ? '+1f' : '-1f');
        }
      } else if (
        /^[0-9]$/.test(e.key) &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        isNativeOsdMode &&
        duration > 0
      ) {
        const target = computeNumberKeySeekTarget(Number(e.key), duration);
        if (target !== null) {
          e.preventDefault();
          seekToTime(target);
          showTransientFeedback(`${Number(e.key) * 10}% · ${formatVideoTime(target)}`);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    open,
    shortcutsOpen,
    settingsOpen,
    settingsView,
    chaptersOpen,
    episodesOpen,
    handleExitPlayer,
    togglePlay,
    seekBy,
    seekToTime,
    seekIntervalSeconds,
    adjustVolume,
    toggleMute,
    toggleSubtitlesShortcut,
    handleJumpRelativeChapter,
    handleBookmarkCurrentMoment,
    handleSkipActiveChapter,
    handleToggleVideoFit,
    toggleFullscreen,
    togglePictureInPicture,
    canUsePiP,
    episodes.length,
    nextEpisode,
    previousEpisode,
    handlePlayNext,
    handlePlayPrevious,
    scheduleOsdHide,
    isPlaying,
    isNativeOsdMode,
    playbackMode,
    playbackRate,
    duration,
    handleSelectPlaybackRate,
    showTransientFeedback,
    locale,
  ]);

  // Scrubber pointer math
  const computePointerPercent = (clientX: number) => {
    const bar = timelineRef.current;
    if (!bar) return 0;
    const rect = bar.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
  };

  const handleTimelinePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsScrubbing(true);
    const pct = computePointerPercent(e.clientX);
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
    const pct = computePointerPercent(e.clientX);
    setHoverPercent(pct);
    if (duration > 0) {
      const target = (pct / 100) * duration;
      setHoverTime(target);
      if (isScrubbing) {
        if (playbackMode === 'transcode') {
          setCurrentTime(target);
        } else {
          seekToPercent(pct);
        }
      }
    }
  };

  const handleTimelinePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (isScrubbing && playbackMode === 'transcode' && duration > 0) {
      const pct = computePointerPercent(e.clientX);
      seekToPercent(pct);
    }
    setIsScrubbing(false);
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

  if (!open || !activeEpisode || typeof document === 'undefined') return null;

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
    (skippableChapter !== null ||
      (chapters.length === 0 &&
        shouldShowSkipIntro(currentTime, duration, {
          dismissed: skipIntroDismissed,
        }))) &&
    (osdVisible || inChapterSkipEntrance);
  const showUpNextCard =
    isNativeOsdMode &&
    !streamError &&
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

  const subtitleFontClass =
    subtitleSize === 'small'
      ? 'text-[15.5px] sm:text-[18px]'
      : subtitleSize === 'large'
        ? 'text-[23px] sm:text-[29px]'
        : subtitleSize === 'xlarge'
          ? 'text-[27px] sm:text-[35px]'
          : 'text-[19px] sm:text-[23px]';

  const subtitleBoxClass =
    subtitleStyle === 'glass'
      ? 'replay-cinema-glass rounded-2xl px-4 py-1.5'
      : subtitleStyle === 'high-contrast'
        ? 'rounded-lg bg-black/92 px-3.5 py-1'
        : subtitleStyle === 'outline'
          ? '[text-shadow:-1.5px_-1.5px_0_#000,1.5px_-1.5px_0_#000,-1.5px_1.5px_0_#000,1.5px_1.5px_0_#000,0_3px_10px_rgba(0,0,0,0.92)]'
          : '[text-shadow:0_2px_6px_rgba(0,0,0,0.95),0_0_16px_rgba(0,0,0,0.85)]';

  const subtitleRestingBottomPx =
    subtitleBottomPosition === 'low'
      ? 24
      : subtitleBottomPosition === 'high'
        ? 84
        : 44;

  const playerNode = (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label={`${animeTitle} — ${episodeHeadline}`}
      data-testid="anime-cinema-player"
      data-cinema-player="true"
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
        revealOsd();
      }}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onFocusCapture={(e) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest('[data-cinema-control="true"]')) {
          focusInsideControlsRef.current = true;
          setOsdVisible(true);
          if (hideTimerRef.current !== null) {
            window.clearTimeout(hideTimerRef.current);
            hideTimerRef.current = null;
          }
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
        'fixed inset-0 z-[140] pointer-events-auto flex flex-col overflow-hidden bg-black text-white select-none',
        !osdVisible && isPlaying && isNativeOsdMode && 'cursor-none'
      )}
    >
      {/* Hidden local subtitle (.srt / .vtt / .ass / .ssa) file picker */}
      <input
        ref={subtitleInputRef}
        type="file"
        accept=".vtt,.srt,.ass,.ssa,text/vtt"
        onChange={(e) => void handleSubtitleFileSelected(e)}
        data-testid="cinema-subtitle-file-input"
        className="sr-only"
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
          <video
            ref={videoRef}
            key={`${resolvedVideoSrc}-${retryNonce}`}
            src={resolvedVideoSrc}
            autoPlay
            playsInline
            onPointerDown={handleStagePointerDown}
            onPointerUp={cancelHoldSpeed}
            onPointerCancel={cancelHoldSpeed}
            onPointerLeave={cancelHoldSpeed}
            onClick={() => {
              if (suppressNextClickRef.current) {
                suppressNextClickRef.current = false;
                return;
              }
              if (settingsOpen) {
                setSettingsOpen(false);
                setSettingsView('root');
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
              togglePlay();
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
            onWaiting={() => setIsBuffering(true)}
            onCanPlay={() => {
              setIsBuffering(false);
              setStreamError(false);
              if (playbackMode === 'transcode') {
                setFallbackNotice(null);
              }
            }}
            onPlaying={() => {
              setIsBuffering(false);
              setStreamError(false);
              if (playbackMode === 'transcode') {
                setFallbackNotice(null);
              }
            }}
            onLoadedData={(e) => {
              const v = e.currentTarget;
              // Detect audio-only black screen (e.g. HEVC / Hi10P MKV decoded without video track)
              if (
                playbackMode === 'direct' &&
                activeEpisode.source === 'drive' &&
                driveSession?.transcodeUrl &&
                v.readyState >= 2 &&
                v.videoWidth === 0
              ) {
                const resumeTarget =
                  pendingResumeRef.current ??
                  (Number.isFinite(v.currentTime) ? v.currentTime : 0);
                pendingResumeRef.current = null;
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
              if (playbackMode !== 'transcode' && nativeDur > 0) {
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
                playbackMode !== 'transcode' &&
                Number.isFinite(v.duration) &&
                v.duration > 0
              ) {
                setDuration(v.duration);
              }
            }}
            onTimeUpdate={(e) => {
              const v = e.currentTarget;
              const effectiveTime =
                playbackMode === 'transcode'
                  ? transcodeOffset + v.currentTime
                  : v.currentTime;
              const totalDur =
                playbackMode === 'transcode' ? duration : v.duration;

              latestPlaybackRef.current = {
                episodeKey: episodeResumeKey,
                currentTime: effectiveTime,
                duration: Number.isFinite(totalDur) && totalDur > 0 ? totalDur : duration,
                ended: false,
              };

              if (!isScrubbing) {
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

              if (v.buffered.length > 0 && Number.isFinite(totalDur) && totalDur > 0) {
                const end =
                  (playbackMode === 'transcode' ? transcodeOffset : 0) +
                  v.buffered.end(v.buffered.length - 1);
                setBufferedPercent(Math.min(100, (end / totalDur) * 100));
              }
            }}
            onEnded={() => {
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
            onError={() => {
              if (
                playbackMode === 'direct' &&
                activeEpisode.source === 'drive' &&
                driveSession?.transcodeUrl
              ) {
                const resumeTarget =
                  pendingResumeRef.current ??
                  (latestPlaybackRef.current.currentTime > 1
                    ? latestPlaybackRef.current.currentTime
                    : 0);
                pendingResumeRef.current = null;
                setPlaybackMode('transcode');
                setTranscodeCompatMode(false);
                setTranscodeOffset(Math.floor(resumeTarget));
                if (resumeTarget > 0) {
                  setCurrentTime(resumeTarget);
                  showResumeBanner(resumeTarget);
                }
                setIsBuffering(true);
                setFallbackNotice(t.cinemaPlayer.transcodingHint);
                return;
              }
              if (
                playbackMode === 'transcode' &&
                !transcodeCompatMode &&
                activeEpisode.source === 'drive' &&
                driveSession?.transcodeUrl
              ) {
                // Retry once with safe 720p Main-profile compatibility transcoding
                setTranscodeCompatMode(true);
                setIsBuffering(true);
                setFallbackNotice(t.cinemaPlayer.transcodingHint);
                return;
              }
              setIsBuffering(false);
              setStreamError(true);
              setOsdVisible(true);
            }}
            className={cn(
              'h-full w-full bg-black',
              videoFitMode === 'cover' ? 'object-cover' : 'object-contain'
            )}
          />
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

        {/* Custom Cross-Browser Apple Cinema Subtitle Overlay (Above Scrims, Below Popovers/Scrubber Preview, Lifts cleanly on HUD or Scrub) */}
        {isNativeOsdMode && activeCues.length > 0 && (
          <div
            aria-live="off"
            data-testid="cinema-subtitle-overlay"
            data-subtitle-font={subtitleFontFamily}
            data-subtitle-color={subtitleColor}
            data-subtitle-style={subtitleStyle}
            style={{
              bottom:
                hoverTime !== null || isScrubbing
                  ? '236px'
                  : osdVisible
                    ? `${Math.max(176, subtitleRestingBottomPx + 132)}px`
                    : `${subtitleRestingBottomPx}px`,
            }}
            className="pointer-events-none absolute inset-x-6 sm:inset-x-16 z-[15] flex flex-col items-center gap-1.5 text-center transition-[bottom] duration-200 ease-out"
          >
            {activeCues.map((cue) => (
              <div
                key={cue.id}
                style={{
                  fontFamily: SUBTITLE_FONT_CSS_MAP[subtitleFontFamily],
                  color: SUBTITLE_COLOR_HEX_MAP[subtitleColor],
                }}
                className={cn(
                  'max-w-[78ch] font-medium leading-[1.38] tracking-[-0.005em]',
                  subtitleFontClass,
                  subtitleBoxClass
                )}
              >
                {cue.lines.map((line, i) => (
                  <p key={`${cue.id}-${i}`} className="m-0">
                    {line}
                  </p>
                ))}
              </div>
            ))}
          </div>
        )}

        {/* Top Floating Apple TV macOS Tahoe Capsule Bar */}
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
            'absolute inset-x-0 top-0 z-30 flex items-center justify-between gap-3 px-4 pt-4 sm:px-7 sm:pt-6 transition-[opacity,transform] duration-200 ease-out',
            osdVisible
              ? 'pointer-events-auto opacity-100 translate-y-0'
              : 'pointer-events-none opacity-0 -translate-y-2'
          )}
        >
          {/* Top-Left Floating Liquid Glass Window/Stage Control Pill */}
          <div className="replay-cinema-glass inline-flex h-11 sm:h-10 items-center gap-0.5 rounded-full p-1 text-white">
            <motion.button
              type="button"
              whileTap={prefersReducedMotion ? undefined : { scale: 0.9 }}
              onClick={handleExitPlayer}
              aria-label={t.cinemaPlayer.closePlayer}
              title={t.cinemaPlayer.closePlayer}
              data-testid="cinema-close-button"
              className="inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-full text-white/92 transition-colors hover:bg-white/15 cursor-pointer"
            >
              <X className="h-[17px] w-[17px]" strokeWidth={2.2} />
            </motion.button>

            {isNativeOsdMode && (
              <>
                <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-white/16" />

                <button
                  type="button"
                  onClick={() => void toggleFullscreen()}
                  aria-label={
                    isFullscreen
                      ? t.cinemaPlayer.exitFullscreen
                      : t.cinemaPlayer.enterFullscreen
                  }
                  title={
                    isFullscreen
                      ? t.cinemaPlayer.exitFullscreen
                      : t.cinemaPlayer.enterFullscreen
                  }
                  data-testid="cinema-fullscreen-button"
                  className="inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-full text-white/90 transition-colors hover:bg-white/15 hover:text-white cursor-pointer"
                >
                  {isFullscreen ? (
                    <Minimize2 className="h-[15.5px] w-[15.5px]" strokeWidth={2.1} />
                  ) : (
                    <Maximize2 className="h-[15.5px] w-[15.5px]" strokeWidth={2.1} />
                  )}
                </button>

                {canUsePiP && (
                  <button
                    type="button"
                    onClick={() => void togglePictureInPicture()}
                    aria-label={t.cinemaPlayer.pictureInPicture}
                    title={t.cinemaPlayer.pictureInPicture}
                    className="hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-full text-white/85 transition-colors hover:bg-white/15 hover:text-white cursor-pointer"
                  >
                    <PictureInPicture2 className="h-[16px] w-[16px]" strokeWidth={1.95} />
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleToggleVideoFit}
                  aria-label={
                    videoFitMode === 'cover'
                      ? t.cinemaPlayer.fitOriginal
                      : t.cinemaPlayer.fitFill
                  }
                  title={
                    videoFitMode === 'cover'
                      ? t.cinemaPlayer.fitOriginal
                      : t.cinemaPlayer.fitFill
                  }
                  data-testid="cinema-fit-toggle"
                  className={cn(
                    'hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors cursor-pointer',
                    videoFitMode === 'cover'
                      ? 'bg-white/22 text-white'
                      : 'text-white/85 hover:bg-white/15 hover:text-white'
                  )}
                >
                  {videoFitMode === 'cover' ? (
                    <AspectFitIcon className="h-[17px] w-[17px]" />
                  ) : (
                    <AspectFillIcon className="h-[17px] w-[17px]" />
                  )}
                </button>
              </>
            )}
          </div>

          {/* Top-Right Floating Liquid Glass Volume Capsule + Watched CTA */}
          <div className="flex shrink-0 items-center gap-2">
            {activeEpisode.source === 'drive' && activeEpisode.driveFileId && playbackMode === 'cloud' && (
              <button
                type="button"
                onClick={handleToggleStreamMode}
                className="replay-cinema-glass inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-medium text-white/92 transition-colors hover:bg-white/16 whitespace-nowrap cursor-pointer"
              >
                <Cloud className="h-3.5 w-3.5 text-white/75" />
                <span>{t.cinemaPlayer.switchToDirectPlayer}</span>
              </button>
            )}

            {isNativeOsdMode && (
              <CinemaVolumeCapsule
                volume={volume}
                isMuted={isMuted}
                onChangeVolume={handleSetVolume}
                onToggleMute={toggleMute}
                muteLabel={t.cinemaPlayer.mute}
                unmuteLabel={t.cinemaPlayer.unmute}
                sliderAriaLabel={t.cinemaPlayer.volumeAria}
              />
            )}

            {markableEpisodeNumber !== null && (
              <button
                type="button"
                onClick={() => void onMarkEpisodeWatched(markableEpisodeNumber)}
                data-testid="cinema-mark-watched-button"
                className={cn(
                  'inline-flex h-11 sm:h-10 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-medium transition-colors whitespace-nowrap cursor-pointer',
                  isCurrentEpisodeWatched
                    ? 'replay-cinema-glass text-white/75 hover:bg-white/16 hover:text-white'
                    : 'bg-[#0A84FF] text-white shadow-[0_8px_24px_rgba(10,132,255,0.42),inset_0_1px_0_rgba(255,255,255,0.28)] hover:bg-[#0A84FF]/90'
                )}
              >
                <Check
                  className={cn(
                    'h-3.5 w-3.5',
                    isCurrentEpisodeWatched && 'text-white/85'
                  )}
                  strokeWidth={2.5}
                />
                <span className="hidden sm:inline">
                  {isCurrentEpisodeWatched
                    ? interpolate(t.cinemaPlayer.markedWatched, {
                        episode: markableEpisodeNumber,
                      })
                    : interpolate(t.driveWatch.markEpisodeWatched, {
                        episode: markableEpisodeNumber,
                      })}
                </span>
                <span className="sm:hidden">Ep {markableEpisodeNumber}</span>
              </button>
            )}
          </div>
        </div>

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
          {resumedBannerSeconds !== null && !holdSpeedActive && (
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
          {fallbackNotice && resumedBannerSeconds === null && !holdSpeedActive && (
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
            {isBuffering ? (
              <div className="replay-cinema-glass flex h-[68px] w-[68px] items-center justify-center rounded-full">
                <Loader2 className="h-7 w-7 animate-spin text-white" />
              </div>
            ) : (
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
                  osdVisible
                    ? 'pointer-events-auto opacity-100 scale-100'
                    : 'pointer-events-none opacity-0 scale-95'
                )}
              >
                {/* Optical SF-Symbol Rewind */}
                <motion.button
                  type="button"
                  whileHover={prefersReducedMotion ? undefined : { scale: 1.06 }}
                  whileTap={prefersReducedMotion ? undefined : { scale: 0.9 }}
                  transition={APPLE_SPRING_SNAPPY}
                  onClick={() => seekBy(-seekIntervalSeconds)}
                  aria-label={rewindAriaLabel}
                  data-testid="cinema-center-rewind"
                  className="replay-cinema-glass inline-flex h-[54px] w-[54px] items-center justify-center rounded-full text-white transition-colors hover:bg-white/18 cursor-pointer"
                >
                  <SeekBackwardIcon
                    seconds={seekIntervalSeconds}
                    className="h-8 w-8"
                  />
                </motion.button>

                {/* Hero Play / Pause Liquid Glass Disc */}
                <motion.button
                  type="button"
                  whileHover={prefersReducedMotion ? undefined : { scale: 1.06 }}
                  whileTap={prefersReducedMotion ? undefined : { scale: 0.92 }}
                  transition={APPLE_SPRING_SNAPPY}
                  onClick={togglePlay}
                  aria-label={
                    isPlaying ? t.cinemaPlayer.pause : t.cinemaPlayer.play
                  }
                  data-testid="cinema-center-play-toggle"
                  className="replay-cinema-glass inline-flex h-[74px] w-[74px] items-center justify-center rounded-full text-white transition-colors hover:bg-white/20 cursor-pointer"
                >
                  {isPlaying ? (
                    <ApplePauseGlyph className="h-8 w-8" />
                  ) : (
                    <ApplePlayGlyph className="h-8 w-8 translate-x-[1.5px]" />
                  )}
                </motion.button>

                {/* Optical SF-Symbol Forward */}
                <motion.button
                  type="button"
                  whileHover={prefersReducedMotion ? undefined : { scale: 1.06 }}
                  whileTap={prefersReducedMotion ? undefined : { scale: 0.9 }}
                  transition={APPLE_SPRING_SNAPPY}
                  onClick={() => seekBy(seekIntervalSeconds)}
                  aria-label={forwardAriaLabel}
                  data-testid="cinema-center-forward"
                  className="replay-cinema-glass inline-flex h-[54px] w-[54px] items-center justify-center rounded-full text-white transition-colors hover:bg-white/18 cursor-pointer"
                >
                  <SeekForwardIcon
                    seconds={seekIntervalSeconds}
                    className="h-8 w-8"
                  />
                </motion.button>
              </div>
            )}
          </div>
        )}

        {/* Calm Apple-Style Stream Error Recovery Overlay */}
        <AnimatePresence>
          {streamError && isNativeOsdMode && (
            <motion.div
              data-cinema-control="true"
              data-testid="cinema-error-overlay"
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
                    {t.cinemaPlayer.playbackErrorSubtitle}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setStreamError(false);
                      setRetryNonce((n) => n + 1);
                    }}
                    className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#0A84FF] px-4 text-[13px] font-semibold text-white hover:bg-[#0A84FF]/90 cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>{t.cinemaPlayer.retryPlayback}</span>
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
              role="status"
              aria-live="polite"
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
                    : skippableChapter?.kind === 'intro'
                      ? locale === 'pt-BR'
                        ? 'Pular abertura (OP)'
                        : locale === 'ja'
                          ? 'オープニングをスキップ'
                          : 'Skip Opening (OP)'
                      : t.cinemaPlayer.skipIntro}
                </span>
                <FastForward className="h-3.5 w-3.5" strokeWidth={2.1} />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (skippableChapter) {
                    setDismissedSkipChapterIds((prev) =>
                      prev.includes(skippableChapter.id)
                        ? prev
                        : [...prev, skippableChapter.id]
                    );
                  } else {
                    setSkipIntroDismissed(true);
                  }
                }}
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
        <AnimatePresence>
          {showUpNextCard && nextEpisode && (
            <motion.div
              data-cinema-control="true"
              initial={
                prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.97 }
              }
              animate={
                prefersReducedMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }
              }
              exit={
                prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.97 }
              }
              transition={
                prefersReducedMotion
                  ? { duration: 0.01 }
                  : { duration: 0.22, ease: APPLE_EASE }
              }
              data-testid="cinema-up-next-card"
              className="replay-cinema-popover pointer-events-auto absolute right-4 bottom-[148px] sm:right-7 sm:bottom-[156px] z-20 w-[332px] max-w-[88vw] rounded-2xl p-4 text-left space-y-3.5"
            >
              <div className="flex items-start gap-3">
                {coverUrl && (
                  <img
                    src={coverUrl}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="h-14 w-10 shrink-0 rounded-lg object-cover ring-1 ring-white/14"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-[11.5px] font-semibold text-white/60 tabular-nums">
                    {autoPlayCountdown !== null
                      ? interpolate(t.cinemaPlayer.upNextCountdown, {
                          seconds: autoPlayCountdown,
                        })
                      : t.cinemaPlayer.upNextLabel}
                  </p>
                  <p className="mt-0.5 truncate text-[14.5px] font-semibold text-white">
                    {nextEpisode.episodeNumber
                      ? interpolate(t.animeInsights.episodeTileAria, {
                          episode: nextEpisode.episodeNumber,
                        })
                      : formatCleanEpisodeTitle(nextEpisode.name, animeTitle) || nextEpisode.name}
                  </p>
                  <p className="truncate text-[12px] text-white/60">
                    {animeTitle}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAutoPlayCountdown(null);
                    setUpNextDismissed(true);
                  }}
                  aria-label={t.cinemaPlayer.cancelAutoPlay}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/60 hover:bg-white/14 hover:text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePlayNext}
                  className="inline-flex flex-1 h-10 sm:h-9 items-center justify-center gap-1.5 rounded-full bg-white px-4 text-[13px] font-semibold text-black hover:bg-white/90 transition-colors cursor-pointer"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  <span>{t.cinemaPlayer.playNextNow}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAutoPlayCountdown(null);
                    setUpNextDismissed(true);
                  }}
                  className="inline-flex h-10 sm:h-9 items-center justify-center rounded-full border border-white/16 bg-white/8 px-3.5 text-[12.5px] font-medium text-white/85 hover:bg-white/16 transition-colors cursor-pointer"
                >
                  {t.cinemaPlayer.cancelAutoPlay}
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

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
                  {activeChapter && (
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
                        className="text-white/90 hover:text-white underline-offset-2 hover:underline transition-colors cursor-pointer"
                      >
                        {activeChapter.title}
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
                    className="inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-full text-white/90 hover:bg-white/15 hover:text-white transition-colors cursor-pointer"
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
                    className="inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-full text-white/90 hover:bg-white/15 hover:text-white transition-colors cursor-pointer"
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
                    aria-label={t.cinemaPlayer.episodesButton}
                    title={t.cinemaPlayer.episodesButton}
                    data-testid="cinema-episodes-button"
                    className={cn(
                      'inline-flex h-9 sm:h-8 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-medium transition-colors whitespace-nowrap cursor-pointer',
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
                        'relative inline-flex h-9 sm:h-8 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-medium transition-colors whitespace-nowrap cursor-pointer',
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
                      onClose={() => setChaptersOpen(false)}
                      chapters={chapters}
                      activeChapterId={activeChapter?.id ?? null}
                      currentTime={currentTime}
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
                  title={t.cinemaPlayer.subtitles}
                  data-testid="cinema-cc-button"
                  className={cn(
                    'relative inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-full transition-colors cursor-pointer',
                    activeSubtitleOption
                      ? 'bg-white/22 text-white ring-1 ring-inset ring-white/25'
                      : 'text-white/88 hover:bg-white/15 hover:text-white'
                  )}
                >
                  <Subtitles className="h-[16.5px] w-[16.5px]" strokeWidth={2} />
                  {activeSubtitleOption && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-[3px] left-1/2 h-[3px] w-[3px] -translate-x-1/2 rounded-full bg-[#0A84FF]"
                    />
                  )}
                </button>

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
                    aria-label={t.cinemaPlayer.settingsButton}
                    title={t.cinemaPlayer.settingsButton}
                    data-testid="cinema-settings-button"
                    className={cn(
                      'inline-flex h-9 sm:h-8 items-center justify-center gap-1 rounded-full px-2 text-[12px] font-semibold tabular-nums transition-colors cursor-pointer',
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
                    onClose={() => {
                      setSettingsOpen(false);
                      setSettingsView('root');
                    }}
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
                    hasBitmapOnlySubtitles={hasBitmapOnlySubtitles}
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
                    onResetSubtitleOffset={() => setSubtitleOffsetSeconds(0)}
                    onRequestLoadSubtitleFile={() => {
                      subtitleInputRef.current?.click();
                    }}
                    canSwitchStreamMode={
                      activeEpisode.source === 'drive' && Boolean(activeEpisode.driveFileId)
                    }
                    streamModeLabel={streamModeBadgeLabel}
                    onToggleStreamMode={handleToggleStreamMode}
                    onOpenShortcuts={() => setShortcutsOpen(true)}
                    prefersReducedMotion={prefersReducedMotion}
                    liveTranslateActive={liveTranslateEnabled}
                    liveTranslatePairLabel={liveTranslatePairLabel}
                    liveTranslateStatusText={
                      liveTranslateEnabled && activeSubtitleCues.length > 0
                        ? `${liveTranslatePairLabel} · ${Object.keys(translatedCuesMap).length}/${activeSubtitleCues.length}${liveTranslateBusy ? '…' : ''}`
                        : null
                    }
                    liveTranslateError={liveTranslateError}
                    onToggleLiveTranslate={() => {
                      setLiveTranslateError(null);
                      const next = !liveTranslateEnabled;
                      setLiveTranslateManualOverride(next);
                      setLiveTranslateEnabled(next);
                      showTransientFeedback(
                        next
                          ? `${liveTranslatePairLabel}`
                          : locale === 'en'
                            ? 'Original subtitles'
                            : 'Legenda original'
                      );
                    }}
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
                  aria-label={t.cinemaPlayer.shortcutsTitle}
                  title={t.cinemaPlayer.shortcutsTitle}
                  data-testid="cinema-shortcuts-button"
                  className="hidden md:inline-flex h-8 w-8 items-center justify-center rounded-full text-white/82 hover:bg-white/15 hover:text-white transition-colors cursor-pointer"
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
                hoverChapterTitle={hoverChapter?.title ?? null}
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
                onPointerDown={handleTimelinePointerDown}
                onPointerMove={handleTimelinePointerMove}
                onPointerUp={handleTimelinePointerUp}
                onPointerLeave={() => {
                  if (!isScrubbing) setHoverTime(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    seekBy(seekIntervalSeconds);
                  } else if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    seekBy(-seekIntervalSeconds);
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
                  {/* Buffered Bar */}
                  <div
                    style={{ width: `${bufferedPercent}%` }}
                    className="absolute inset-y-0 left-0 bg-white/25"
                  />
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
                        className="hidden sm:inline text-[11.5px] font-normal text-white/50 tabular-nums"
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
                    className="rounded-md px-1 py-0.5 text-white/75 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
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
        <AnimatePresence>
          {episodesOpen && (
            <motion.aside
              data-cinema-control="true"
              initial={prefersReducedMotion ? { opacity: 0 } : { x: '100%', opacity: 0.6 }}
              animate={prefersReducedMotion ? { opacity: 1 } : { x: 0, opacity: 1 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { x: '100%', opacity: 0.6 }}
              transition={
                prefersReducedMotion
                  ? { duration: 0.01 }
                  : { duration: 0.24, ease: APPLE_EASE }
              }
              data-testid="cinema-episodes-drawer"
              onMouseEnter={() => {
                pointerOverControlsRef.current = true;
              }}
              onMouseLeave={() => {
                pointerOverControlsRef.current = false;
              }}
              className="replay-cinema-popover absolute inset-y-0 right-0 z-40 flex w-[392px] max-w-[92vw] flex-col border-y-0 border-r-0"
            >
              <div className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
                <div className="flex min-w-0 items-center gap-3">
                  {coverUrl && (
                    <img
                      src={coverUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="h-11 w-8 shrink-0 rounded-md object-cover ring-1 ring-white/15"
                    />
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-[11.5px] font-medium text-white/55">
                      {animeTitle}
                    </p>
                    <h3 className="flex items-baseline gap-2 text-[16px] font-semibold text-white">
                      <span>{t.cinemaPlayer.episodesDrawerTitle}</span>
                      <span className="text-[12.5px] font-medium text-white/50 tabular-nums">
                        {episodes.length}
                      </span>
                    </h3>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEpisodesOpen(false)}
                  aria-label={t.updater.close}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/70 hover:bg-white/12 hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <ul className="flex-1 overflow-y-auto space-y-1.5 p-3">
                {episodes.map((ep, idx) => {
                  const isCurrent = ep.id === activeEpisode.id;
                  const epWatched =
                    ep.episodeNumber !== null && ep.episodeNumber <= episodesWatched;
                  const sizeLabel = formatDriveFileSize(ep.sizeBytes);
                  const epKey = getEpisodeResumeKey(ep, animeTitle);
                  const savedEntry = resumeSnapshot[epKey];
                  const resumePct =
                    savedEntry && savedEntry.durationSeconds > 0
                      ? Math.min(
                          100,
                          Math.round(
                            (savedEntry.positionSeconds / savedEntry.durationSeconds) * 100
                          )
                        )
                      : 0;
                  const remainingSec =
                    savedEntry && savedEntry.durationSeconds > savedEntry.positionSeconds
                      ? savedEntry.durationSeconds - savedEntry.positionSeconds
                      : 0;
                  const cleanSubTitle = formatCleanEpisodeTitle(
                    ep.name,
                    animeTitle,
                    ep.episodeNumber
                  );
                  const resolvedThumb =
                    ep.thumbnailUrl && !failedThumbIds[ep.id]
                      ? ep.thumbnailUrl
                      : null;

                  return (
                    <li key={ep.id}>
                      <button
                        type="button"
                        data-testid={`cinema-episode-row-${ep.id}`}
                        onClick={() => {
                          flushCurrentResume();
                          onSelectEpisode(ep);
                          setEpisodesOpen(false);
                        }}
                        className={cn(
                          'group/ep flex w-full items-center gap-3 rounded-xl p-2 text-left transition-colors cursor-pointer',
                          isCurrent
                            ? 'bg-white/14 text-white ring-1 ring-white/18'
                            : 'text-white/88 hover:bg-white/8'
                        )}
                      >
                        {/* 16:9 Episode Thumbnail */}
                        <div className="relative aspect-video w-[112px] shrink-0 overflow-hidden rounded-lg bg-white/8 ring-1 ring-white/12">
                          {resolvedThumb ? (
                            <img
                              src={resolvedThumb}
                              alt=""
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              onError={() =>
                                setFailedThumbIds((prev) => ({
                                  ...prev,
                                  [ep.id]: true,
                                }))
                              }
                              className="h-full w-full object-cover transition-transform duration-200 group-hover/ep:scale-[1.04]"
                            />
                          ) : coverUrl ? (
                            <img
                              src={coverUrl}
                              alt=""
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover opacity-55 blur-[1px] scale-105"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center bg-white/6 text-white/35">
                              <Film className="h-5 w-5" />
                            </div>
                          )}

                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent"
                          />

                          {/* Play / Playing center indicator */}
                          <span
                            className={cn(
                              'absolute inset-0 flex items-center justify-center transition-opacity duration-150',
                              isCurrent
                                ? 'opacity-100'
                                : 'opacity-0 group-hover/ep:opacity-100'
                            )}
                          >
                            <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white backdrop-blur-md ring-1 ring-white/25">
                              <Play className="h-3 w-3 fill-current translate-x-[0.5px]" />
                            </span>
                          </span>

                          {/* Episode number micro-label */}
                          {ep.episodeNumber !== null && (
                            <span className="absolute left-1.5 bottom-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-white/92 backdrop-blur-xs tabular-nums">
                              E{ep.episodeNumber}
                            </span>
                          )}

                          {epWatched && !isCurrent && (
                            <span
                              aria-hidden="true"
                              className="absolute right-1.5 top-1.5 inline-flex h-4.5 w-4.5 items-center justify-center rounded-full bg-[#0A84FF]/92 text-white shadow-xs"
                            >
                              <Check className="h-2.5 w-2.5" strokeWidth={3} />
                            </span>
                          )}

                          {resumePct > 0 && (
                            <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/20">
                              <div
                                style={{ width: `${resumePct}%` }}
                                className="h-full bg-[#0A84FF]"
                              />
                            </div>
                          )}
                        </div>

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-1.5">
                            <p className="truncate text-[13.5px] font-semibold">
                              {ep.episodeNumber
                                ? interpolate(t.animeInsights.episodeTileAria, {
                                    episode: ep.episodeNumber,
                                  })
                                : `${t.driveWatch.videoLabel} ${idx + 1}`}
                            </p>
                          </div>
                          {cleanSubTitle && (
                            <p className="line-clamp-1 text-[12px] text-white/70">
                              {cleanSubTitle}
                            </p>
                          )}
                          <p className="truncate text-[11px] text-white/50 tabular-nums">
                            {isCurrent
                              ? locale === 'pt-BR'
                                ? 'Reproduzindo agora'
                                : 'Playing now'
                              : remainingSec > 0
                                ? interpolate(t.cinemaPlayer.remainingTimeLeft, {
                                    time: formatVideoTime(remainingSec),
                                  })
                                : sizeLabel ?? ''}
                          </p>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </motion.aside>
          )}
        </AnimatePresence>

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

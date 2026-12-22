import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  ListOrdered,
  Loader2,
  Maximize2,
  Minimize2,
  Moon,
  Music,
  Pause,
  Play,
  RotateCcw,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { RecapCardTheme } from '@/src/lib/activity-recap';
import type { AppLocale } from '@/src/lib/i18n';
import { APPLE_EASE } from '@/src/lib/motion';
import { triggerBlobDownload } from '@/src/lib/recap-canvas-export';
import {
  computeRecapExportProfile,
  findSceneAtTime,
  getRecapVideoDimensions,
  type RecapStoryMediaAsset,
  type RecapStorySceneKind,
  type RecapStoryTimeline,
  type RecapVideoFormat,
} from '@/src/lib/recap-story';
import {
  buildRecapMediaProxyUrl,
  renderRecapFilmFrame,
  renderRecapSceneSnapshotPngBlob,
  resolveSceneThemeTrack,
  type RecapFilmLoadedMedia,
  type RecapSoundtrackMode,
} from '@/src/lib/recap-video-renderer';
import { cn } from '@/src/lib/utils';

interface RecapFilmStageProps {
  timeline: RecapStoryTimeline;
  assetsByItemId: Readonly<Record<number, RecapStoryMediaAsset>>;
  loadedMedia: RecapFilmLoadedMedia;
  mediaLoading: boolean;
  videoFormat: RecapVideoFormat;
  cardTheme: RecapCardTheme;
  soundtrackMode: RecapSoundtrackMode;
  onSoundtrackModeChange: (mode: RecapSoundtrackMode) => void;
  locale: AppLocale;
  reducedMotion: boolean;
  isExportingVideo: boolean;
  exportProgress: number;
  onSwitchToStaticCard: () => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  onToggleCardTheme?: () => void;
}

function formatClock(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function getSceneKindLabel(kind: RecapStorySceneKind, locale: AppLocale): string {
  if (locale === 'en') {
    switch (kind) {
      case 'intro':
        return 'Opening';
      case 'milestone':
        return 'Highlight';
      case 'eras':
        return 'Seasonal Eras';
      case 'top_list':
        return 'Top 5 Ranked';
      case 'persona':
        return 'Your Persona';
      case 'rhythm':
        return 'Monthly Rhythm';
      case 'finale':
        return 'Finale';
    }
  }
  if (locale === 'ja') {
    switch (kind) {
      case 'intro':
        return 'オープニング';
      case 'milestone':
        return 'ハイライト';
      case 'eras':
        return '季節の歩み';
      case 'top_list':
        return 'トップ5';
      case 'persona':
        return 'ペルソナ';
      case 'rhythm':
        return '月間リズム';
      case 'finale':
        return 'フィナーレ';
    }
  }
  switch (kind) {
    case 'intro':
      return 'Abertura';
    case 'milestone':
      return 'Destaque';
    case 'eras':
      return 'Eras do ano';
    case 'top_list':
      return 'Top 5';
    case 'persona':
      return 'Sua persona';
    case 'rhythm':
      return 'Ritmo mensal';
    case 'finale':
      return 'Resumo final';
  }
}

/**
 * Interactive Apple-HIG chronological film player for REPLAY Recap.
 * Renders directly to an HD `<canvas>` via `requestAnimationFrame` with synced
 * Web Audio OP/ED crossfades, Stories tap/swipe/hold-to-pause gestures,
 * chapter map popover, single-slide PNG keepsakes, and seamless closing handoff.
 */
export function RecapFilmStage({
  timeline,
  assetsByItemId,
  loadedMedia,
  mediaLoading,
  videoFormat,
  cardTheme,
  soundtrackMode,
  onSoundtrackModeChange,
  locale,
  reducedMotion,
  isExportingVideo,
  exportProgress,
  onSwitchToStaticCard,
  isFullscreen = false,
  onToggleFullscreen,
  onToggleCardTheme,
}: RecapFilmStageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const progressBarRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const continuousProgressRef = useRef<HTMLSpanElement | null>(null);
  const chapterPopoverRef = useRef<HTMLDivElement>(null);
  const timeMsRef = useRef(0);
  const lastPerfRef = useRef<number | null>(null);
  const isPlayingRef = useRef(true);
  const audioMutedRef = useRef(true);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const activeAudioSourceRef = useRef<{
    url: string;
    source: AudioBufferSourceNode;
    gain: GainNode;
  } | null>(null);
  const streamingAudioRef = useRef<{
    url: string;
    el: HTMLAudioElement;
  } | null>(null);
  const pointerGestureRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    didHoldPause: boolean;
    wasPlayingBeforeHold: boolean;
    holdTimer: number | null;
  }>({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    didHoldPause: false,
    wasPlayingBeforeHold: false,
    holdTimer: null,
  });

  const [isPlaying, setIsPlaying] = useState(true);
  const [hasEnded, setHasEnded] = useState(false);
  const [audioMuted, setAudioMuted] = useState(true);
  const [activeSceneIndex, setActiveSceneIndex] = useState(0);
  const [displayTimeMs, setDisplayTimeMs] = useState(0);
  const [holdPaused, setHoldPaused] = useState(false);
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const [savingSlide, setSavingSlide] = useState(false);
  const [savedSlideFeedback, setSavedSlideFeedback] = useState(false);
  const [navPulse, setNavPulse] = useState<'prev' | 'next' | null>(null);
  const navPulseTimerRef = useRef<number | null>(null);

  const dims = useMemo(() => getRecapVideoDimensions(videoFormat), [videoFormat]);
  const exportProfile = useMemo(
    () => computeRecapExportProfile(timeline.totalDurationMs, videoFormat),
    [timeline.totalDurationMs, videoFormat]
  );
  const totalDecodedTracks = loadedMedia.audioBuffersByUrl.size;

  const availablePreviewUrls = useMemo(() => {
    const urls = new Set<string>();
    for (const s of timeline.scenes) {
      const t = resolveSceneThemeTrack(s, assetsByItemId, soundtrackMode);
      if (t?.previewUrl) urls.add(t.previewUrl);
    }
    return urls;
  }, [timeline.scenes, assetsByItemId, soundtrackMode]);

  const totalAudioTracks = Math.max(totalDecodedTracks, availablePreviewUrls.size);

  const activeScene = timeline.scenes[activeSceneIndex] ?? timeline.scenes[0];
  const activeTrack = useMemo(
    () =>
      activeScene
        ? resolveSceneThemeTrack(activeScene, assetsByItemId, soundtrackMode)
        : null,
    [activeScene, assetsByItemId, soundtrackMode]
  );

  const copy = useMemo(() => {
    if (locale === 'en') {
      return {
        play: 'Play film',
        pause: 'Pause film',
        replay: 'Replay film',
        prevChapter: 'Previous chapter',
        nextChapter: 'Next chapter',
        unmute: 'Enable OP/ED audio',
        mute: 'Mute audio',
        enableAudioCue: 'Enable audio',
        pausedHold: 'Paused',
        chapters: 'Chapters',
        chaptersAria: 'Jump to Recap chapter',
        saveSlide: 'Save slide',
        saveSlideAria: 'Save current chapter as HD PNG (S)',
        slideSaved: 'Saved',
        soundtrackAuto: 'OP + ED',
        soundtrackOp: 'OP',
        soundtrackEd: 'ED',
        loadingThemes: 'Finding official OP/ED soundtracks…',
        noAudioFallback: 'Visual montage ready',
        filmEndedHint: 'Film finished',
        openStaticCard: 'View static card',
        renderingVideo: 'Rendering HD video…',
        fallbackNotice: 'No dated sessions for this year yet — showcasing top favorites from your library.',
        enterFullscreen: 'Fullscreen (F)',
        exitFullscreen: 'Exit fullscreen (Esc)',
        fullscreenShort: 'Fullscreen',
        exitShort: 'Exit',
        switchTheme: 'Switch light or dark theme',
      };
    }
    if (locale === 'ja') {
      return {
        play: '再生',
        pause: '一時停止',
        replay: 'もう一度再生',
        prevChapter: '前のチャプター',
        nextChapter: '次のチャプター',
        unmute: 'OP/ED音声をオン',
        mute: 'ミュート',
        enableAudioCue: '音声をオン',
        pausedHold: '一時停止中',
        chapters: 'チャプター',
        chaptersAria: 'チャプターへ移動',
        saveSlide: 'カードを保存',
        saveSlideAria: '現在のチャプターを高画質PNGで保存 (S)',
        slideSaved: '保存済み',
        soundtrackAuto: 'OP + ED',
        soundtrackOp: 'OP',
        soundtrackEd: 'ED',
        loadingThemes: '公式OP/ED主題歌を取得中…',
        noAudioFallback: 'ビジュアルモンタージュ準備完了',
        filmEndedHint: 'ムービー終了',
        openStaticCard: '静止カードを見る',
        renderingVideo: 'HD動画を書き出し中…',
        fallbackNotice: 'この年の記録日がまだないため、ライブラリのベスト作品で構成しています。',
        enterFullscreen: 'フルスクリーン (F)',
        exitFullscreen: 'フルスクリーン終了 (Esc)',
        fullscreenShort: '全画面',
        exitShort: '終了',
        switchTheme: 'ライト／ダーク切替',
      };
    }
    return {
      play: 'Reproduzir filme',
      pause: 'Pausar filme',
      replay: 'Assistir novamente',
      prevChapter: 'Capítulo anterior',
      nextChapter: 'Próximo capítulo',
      unmute: 'Ativar trilha OP/ED',
      mute: 'Silenciar trilha',
      enableAudioCue: 'Ativar som',
      pausedHold: 'Pausado',
      chapters: 'Capítulos',
      chaptersAria: 'Escolher capítulo do Recap',
      saveSlide: 'Salvar card',
      saveSlideAria: 'Salvar capítulo atual em PNG HD (S)',
      slideSaved: 'Salvo',
      soundtrackAuto: 'OP + ED',
      soundtrackOp: 'OP',
      soundtrackEd: 'ED',
      loadingThemes: 'Buscando aberturas e encerramentos oficiais…',
      noAudioFallback: 'Montagem visual pronta',
      filmEndedHint: 'Fim do recap',
      openStaticCard: 'Ver cartão estático',
      renderingVideo: 'Renderizando vídeo HD…',
      fallbackNotice: 'Ainda sem datas neste ano — destacando suas obras mais bem avaliadas do acervo.',
      enterFullscreen: 'Tela cheia (F)',
      exitFullscreen: 'Sair da tela cheia (Esc)',
      fullscreenShort: 'Tela cheia',
      exitShort: 'Sair',
      switchTheme: 'Alternar tema claro ou escuro',
    };
  }, [locale]);

  const stopStreamingAudio = useCallback(() => {
    const stream = streamingAudioRef.current;
    streamingAudioRef.current = null;
    if (!stream) return;
    try {
      stream.el.pause();
      stream.el.removeAttribute('src');
      stream.el.load();
    } catch {
      // Ignore cleanup errors
    }
  }, []);

  const stopActiveAudio = useCallback(
    (fadeSec = 0.25) => {
      stopStreamingAudio();
      const current = activeAudioSourceRef.current;
      const ctx = audioCtxRef.current;
      activeAudioSourceRef.current = null;
      if (!current) return;
      try {
        if (ctx && ctx.state === 'running') {
          const now = ctx.currentTime;
          current.gain.gain.cancelScheduledValues(now);
          current.gain.gain.setValueAtTime(Math.max(0.001, current.gain.gain.value), now);
          current.gain.gain.exponentialRampToValueAtTime(0.001, now + fadeSec);
          current.source.stop(now + fadeSec + 0.04);
        } else {
          current.source.stop();
          current.source.disconnect();
          current.gain.disconnect();
        }
      } catch {
        try {
          current.source.disconnect();
          current.gain.disconnect();
        } catch {
          // Source already stopped/disconnected
        }
      }
    },
    [stopStreamingAudio]
  );

  const findNearestPlayableUrl = useCallback(
    (sceneIdx: number): string | null => {
      const total = timeline.scenes.length;
      for (let delta = 1; delta < total; delta++) {
        for (const candidateIdx of [sceneIdx - delta, sceneIdx + delta]) {
          if (candidateIdx < 0 || candidateIdx >= total) continue;
          const s = timeline.scenes[candidateIdx];
          if (!s) continue;
          const t = resolveSceneThemeTrack(s, assetsByItemId, soundtrackMode);
          if (t?.previewUrl) return t.previewUrl;
        }
      }
      return null;
    },
    [assetsByItemId, soundtrackMode, timeline.scenes]
  );

  const syncLiveAudioForScene = useCallback(
    (sceneIdx: number) => {
      if (audioMutedRef.current || !isPlayingRef.current || isExportingVideo) {
        stopActiveAudio(0.2);
        return;
      }

      const scene = timeline.scenes[sceneIdx];
      if (!scene) {
        stopActiveAudio(0.2);
        return;
      }

      const track = resolveSceneThemeTrack(scene, assetsByItemId, soundtrackMode);
      let previewUrl = track?.previewUrl ?? null;

      // Never drop into dead silence if a single chapter lacks its own OP/ED preview:
      // keep the currently playing soundtrack going, or borrow the nearest playable preview.
      if (!previewUrl) {
        if (activeAudioSourceRef.current || streamingAudioRef.current) {
          return;
        }
        previewUrl = findNearestPlayableUrl(sceneIdx);
        if (!previewUrl) return;
      }

      const currentPlayingUrl =
        activeAudioSourceRef.current?.url ?? streamingAudioRef.current?.url ?? null;

      // Keep playing seamlessly if same track continues across consecutive scenes
      if (currentPlayingUrl === previewUrl) {
        return;
      }

      const buffer = loadedMedia.audioBuffersByUrl.get(previewUrl);

      if (buffer) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (AudioCtx) {
          if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
            audioCtxRef.current = new AudioCtx();
          }
          const ctx = audioCtxRef.current;
          if (ctx.state === 'suspended') {
            void ctx.resume().catch(() => {});
          }

          stopActiveAudio(0.32);

          try {
            const source = ctx.createBufferSource();
            source.buffer = buffer;
            source.loop = true;

            const gain = ctx.createGain();
            const now = ctx.currentTime;
            gain.gain.setValueAtTime(0.001, now);
            gain.gain.exponentialRampToValueAtTime(0.75, now + 0.42);

            source.connect(gain);
            gain.connect(ctx.destination);
            source.onended = () => {
              try {
                source.disconnect();
                gain.disconnect();
              } catch {
                // Ignore already-disconnected nodes
              }
            };

            // Start 4s in on 30s previews so the chorus/hook hits cleanly
            const offsetSec = buffer.duration > 18 ? 4.0 : 0;
            source.start(now, offsetSec);
            activeAudioSourceRef.current = { url: previewUrl, source, gain };
            return;
          } catch {
            // Fall through to streaming HTMLAudioElement fallback
          }
        }
      }

      // Instant streaming fallback while Web Audio decoding finishes in background
      stopActiveAudio(0.2);
      try {
        const el = new Audio();
        el.crossOrigin = 'anonymous';
        el.loop = true;
        el.volume = 0.72;
        el.preload = 'auto';
        el.src = buildRecapMediaProxyUrl(previewUrl);
        el.addEventListener(
          'loadedmetadata',
          () => {
            if (Number.isFinite(el.duration) && el.duration > 18 && el.currentTime < 0.5) {
              try {
                el.currentTime = 4.0;
              } catch {
                // Ignore seek before buffer ready
              }
            }
          },
          { once: true }
        );
        streamingAudioRef.current = { url: previewUrl, el };
        void el.play().catch(() => {
          // Browser autoplay gate or proxy error — stays cleanly silent until user interacts
        });
      } catch {
        // Ignore fallback init error
      }
    },
    [
      assetsByItemId,
      findNearestPlayableUrl,
      isExportingVideo,
      loadedMedia.audioBuffersByUrl,
      soundtrackMode,
      stopActiveAudio,
      timeline.scenes,
    ]
  );

  // Reset timeline smoothly when period / mediaScope changes
  useEffect(() => {
    timeMsRef.current = 0;
    lastPerfRef.current = null;
    isPlayingRef.current = true;
    setIsPlaying(true);
    setHasEnded(false);
    setActiveSceneIndex(0);
    setDisplayTimeMs(0);
  }, [timeline]);

  // Pause live audio whenever exporting video starts
  useEffect(() => {
    if (isExportingVideo) {
      stopActiveAudio(0.15);
    } else {
      syncLiveAudioForScene(activeSceneIndex);
    }
  }, [isExportingVideo, activeSceneIndex, stopActiveAudio, syncLiveAudioForScene]);

  // Sync audio when scene, mute, playing, soundtrackMode, or loaded buffers change
  useEffect(() => {
    syncLiveAudioForScene(activeSceneIndex);
  }, [activeSceneIndex, audioMuted, isPlaying, soundtrackMode, totalAudioTracks, syncLiveAudioForScene]);

  // Cleanup audio on unmount
  useEffect(() => {
    return () => {
      stopActiveAudio(0.08);
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        void audioCtxRef.current.close().catch(() => {});
      }
    };
  }, [stopActiveAudio]);

  // Responsive 30fps Canvas Render Loop:
  // Uses 1280×720 in windowed preview for smooth headroom and upgrades to full native 1920×1080 in Fullscreen.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const previewScale = isFullscreen ? 1 : 2 / 3;
    const backingW = Math.round(dims.width * previewScale);
    const backingH = Math.round(dims.height * previewScale);
    canvas.width = backingW;
    canvas.height = backingH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastClockUiSync = 0;
    let lastDrawPerf = 0;
    let lastDrawnTimeMs = -1;
    let lastSceneIdx = -1;

    const paintFrame = (currentMs: number) => {
      ctx.save();
      ctx.setTransform(previewScale, 0, 0, previewScale, 0, 0);
      renderRecapFilmFrame(
        ctx,
        {
          timeline,
          assetsByItemId,
          loadedMedia,
          format: videoFormat,
          cardTheme,
          soundtrackMode,
          locale,
          reducedMotion,
          audioActive:
            !audioMutedRef.current && isPlayingRef.current && totalAudioTracks > 0,
        },
        currentMs
      );
      ctx.restore();
      lastDrawnTimeMs = currentMs;

      // Update chapter progress bar widths directly on DOM
      const { scene, localProgress } = findSceneAtTime(timeline, currentMs);
      if (continuousProgressRef.current) {
        const globalPct =
          timeline.totalDurationMs > 0
            ? Math.min(100, Math.max(0, (currentMs / timeline.totalDurationMs) * 100))
            : 0;
        continuousProgressRef.current.style.width = `${Math.round(globalPct * 10) / 10}%`;
      }
      for (let i = 0; i < timeline.scenes.length; i++) {
        const bar = progressBarRefs.current[i];
        if (!bar) continue;
        const pct =
          i < scene.index
            ? 100
            : i === scene.index
              ? Math.round(localProgress * 1000) / 10
              : 0;
        bar.style.width = `${pct}%`;
      }

      if (scene.index !== lastSceneIdx) {
        lastSceneIdx = scene.index;
        setActiveSceneIndex(scene.index);
      }
    };

    // Draw initial frame immediately when effect mounts or deps change
    paintFrame(timeMsRef.current);

    const drawCurrent = (now: number) => {
      const playing = isPlayingRef.current && !isExportingVideo;
      if (playing) {
        if (lastPerfRef.current !== null) {
          const delta = Math.min(80, now - lastPerfRef.current);
          timeMsRef.current += delta;
        }
        lastPerfRef.current = now;

        if (timeMsRef.current >= timeline.totalDurationMs) {
          timeMsRef.current = timeline.totalDurationMs;
          isPlayingRef.current = false;
          setIsPlaying(false);
          setHasEnded(true);
          stopActiveAudio(0.4);
          paintFrame(timeMsRef.current);
          setDisplayTimeMs(timeMsRef.current);
          rafId = window.requestAnimationFrame(drawCurrent);
          return;
        }

        // Silky 60fps live playback cadence (calm 30fps when reducedMotion is active)
        const minFrameIntervalMs = reducedMotion ? 32 : 15;
        if (now - lastDrawPerf >= minFrameIntervalMs) {
          lastDrawPerf = now;
          paintFrame(timeMsRef.current);
        }

        if (now - lastClockUiSync >= 250) {
          lastClockUiSync = now;
          setDisplayTimeMs(timeMsRef.current);
        }
      } else {
        lastPerfRef.current = now;
        // When paused, only repaint if the user scrubbed/jumped to a new timestamp
        if (Math.abs(timeMsRef.current - lastDrawnTimeMs) > 1) {
          paintFrame(timeMsRef.current);
        }
      }

      rafId = window.requestAnimationFrame(drawCurrent);
    };

    rafId = window.requestAnimationFrame(drawCurrent);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    assetsByItemId,
    cardTheme,
    dims.height,
    dims.width,
    isExportingVideo,
    isFullscreen,
    loadedMedia,
    locale,
    reducedMotion,
    soundtrackMode,
    stopActiveAudio,
    timeline,
    totalAudioTracks,
    videoFormat,
  ]);

  const triggerNavPulse = useCallback(
    (dir: 'prev' | 'next') => {
      if (reducedMotion) return;
      if (navPulseTimerRef.current !== null) {
        window.clearTimeout(navPulseTimerRef.current);
      }
      setNavPulse(dir);
      navPulseTimerRef.current = window.setTimeout(() => {
        setNavPulse(null);
        navPulseTimerRef.current = null;
      }, 260);
    },
    [reducedMotion]
  );

  const jumpToScene = useCallback(
    (targetIdx: number, pulseDir?: 'prev' | 'next') => {
      const clampedIdx = Math.max(0, Math.min(timeline.scenes.length - 1, targetIdx));
      const targetScene = timeline.scenes[clampedIdx];
      if (!targetScene) return;
      if (pulseDir && clampedIdx !== activeSceneIndex) {
        triggerNavPulse(pulseDir);
      }
      timeMsRef.current = targetScene.startMs;
      lastPerfRef.current = performance.now();
      setActiveSceneIndex(clampedIdx);
      setDisplayTimeMs(targetScene.startMs);
      setHasEnded(false);
      if (!isPlayingRef.current) {
        isPlayingRef.current = true;
        setIsPlaying(true);
      }
    },
    [activeSceneIndex, timeline.scenes, triggerNavPulse]
  );

  const togglePlayPause = useCallback(() => {
    if (hasEnded || timeMsRef.current >= timeline.totalDurationMs - 40) {
      timeMsRef.current = 0;
      lastPerfRef.current = performance.now();
      isPlayingRef.current = true;
      setHasEnded(false);
      setActiveSceneIndex(0);
      setDisplayTimeMs(0);
      setIsPlaying(true);
      return;
    }
    const next = !isPlayingRef.current;
    isPlayingRef.current = next;
    lastPerfRef.current = performance.now();
    setIsPlaying(next);
  }, [hasEnded, timeline.totalDurationMs]);

  const toggleMute = useCallback(() => {
    const nextMuted = !audioMutedRef.current;
    audioMutedRef.current = nextMuted;
    setAudioMuted(nextMuted);
    if (!nextMuted && !isPlayingRef.current) {
      isPlayingRef.current = true;
      lastPerfRef.current = performance.now();
      setIsPlaying(true);
      setHasEnded(false);
    }
  }, []);

  const handleSaveCurrentSlide = useCallback(async () => {
    if (savingSlide || isExportingVideo || !activeScene) return;
    setSavingSlide(true);
    try {
      const blob = await renderRecapSceneSnapshotPngBlob(
        {
          timeline,
          assetsByItemId,
          loadedMedia,
          format: videoFormat,
          cardTheme,
          soundtrackMode,
          locale,
          reducedMotion: true,
          audioActive: false,
        },
        timeMsRef.current
      );
      const slugPeriod = timeline.period === 'all' ? 'all-time' : String(timeline.period);
      triggerBlobDownload(blob, `replay-recap-${slugPeriod}-${activeScene.id}.png`);
      setSavedSlideFeedback(true);
      window.setTimeout(() => setSavedSlideFeedback(false), 2400);
    } catch {
      // Ignore snapshot failures gracefully
    } finally {
      setSavingSlide(false);
    }
  }, [
    activeScene,
    assetsByItemId,
    cardTheme,
    isExportingVideo,
    loadedMedia,
    locale,
    savingSlide,
    soundtrackMode,
    timeline,
    videoFormat,
  ]);

  // Close chapter map popover when clicking outside and auto-scroll active chapter into view
  useEffect(() => {
    if (!chaptersOpen) return;
    const activeOption = chapterPopoverRef.current?.querySelector<HTMLElement>(
      '[aria-selected="true"]'
    );
    activeOption?.scrollIntoView({ block: 'nearest' });

    const onPointerDown = (e: PointerEvent) => {
      if (
        chapterPopoverRef.current &&
        !chapterPopoverRef.current.contains(e.target as Node)
      ) {
        setChaptersOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [chaptersOpen]);

  // Clear pending hold & pulse timers on unmount
  useEffect(() => {
    return () => {
      if (pointerGestureRef.current.holdTimer !== null) {
        window.clearTimeout(pointerGestureRef.current.holdTimer);
      }
      if (navPulseTimerRef.current !== null) {
        window.clearTimeout(navPulseTimerRef.current);
      }
    };
  }, []);

  const releaseHoldIfActive = useCallback(() => {
    const g = pointerGestureRef.current;
    if (g.holdTimer !== null) {
      window.clearTimeout(g.holdTimer);
      g.holdTimer = null;
    }
    if (g.didHoldPause) {
      g.didHoldPause = false;
      setHoldPaused(false);
      if (g.wasPlayingBeforeHold && !hasEnded) {
        isPlayingRef.current = true;
        lastPerfRef.current = performance.now();
        setIsPlaying(true);
      }
    }
    g.active = false;
  }, [hasEnded]);

  const handleCanvasPointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (isExportingVideo) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      const g = pointerGestureRef.current;
      if (g.holdTimer !== null) {
        window.clearTimeout(g.holdTimer);
      }
      g.active = true;
      g.pointerId = e.pointerId;
      g.startX = e.clientX;
      g.startY = e.clientY;
      g.didHoldPause = false;
      g.wasPlayingBeforeHold = isPlayingRef.current;

      // YouTube Recap / Stories hold-to-pause after 190ms press
      g.holdTimer = window.setTimeout(() => {
        if (!pointerGestureRef.current.active) return;
        pointerGestureRef.current.didHoldPause = true;
        if (isPlayingRef.current) {
          isPlayingRef.current = false;
          setIsPlaying(false);
        }
        setHoldPaused(true);
      }, 190);
    },
    [isExportingVideo]
  );

  const handleCanvasPointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const g = pointerGestureRef.current;
      if (!g.active || g.pointerId !== e.pointerId) return;
      if (g.holdTimer !== null && !g.didHoldPause) {
        const dist = Math.hypot(e.clientX - g.startX, e.clientY - g.startY);
        if (dist > 14) {
          window.clearTimeout(g.holdTimer);
          g.holdTimer = null;
        }
      }
    },
    []
  );

  const handleCanvasPointerUp = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const g = pointerGestureRef.current;
      if (!g.active || g.pointerId !== e.pointerId) return;

      if (g.holdTimer !== null) {
        window.clearTimeout(g.holdTimer);
        g.holdTimer = null;
      }

      if (g.didHoldPause) {
        releaseHoldIfActive();
        return;
      }

      g.active = false;
      const dx = e.clientX - g.startX;
      const dy = e.clientY - g.startY;

      // Horizontal swipe navigates between story chapters
      if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        if (dx < 0) {
          jumpToScene(activeSceneIndex + 1, 'next');
        } else {
          jumpToScene(activeSceneIndex - 1, 'prev');
        }
        return;
      }

      // Quick tap zones: left 25% previous, right 25% next, center 50% play/pause
      if (Math.hypot(dx, dy) < 16) {
        const rect = e.currentTarget.getBoundingClientRect();
        const ratio = rect.width > 0 ? (e.clientX - rect.left) / rect.width : 0.5;
        if (ratio < 0.25) {
          jumpToScene(activeSceneIndex - 1, 'prev');
        } else if (ratio > 0.75) {
          jumpToScene(activeSceneIndex + 1, 'next');
        } else {
          togglePlayPause();
        }
      }
    },
    [activeSceneIndex, jumpToScene, releaseHoldIfActive, togglePlayPause]
  );

  const handleCanvasDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (!onToggleFullscreen) return;
      // Only toggle fullscreen when double-clicking the center zone so rapid edge taps never trigger fullscreen
      const rect = e.currentTarget.getBoundingClientRect();
      const ratio = rect.width > 0 ? (e.clientX - rect.left) / rect.width : 0.5;
      if (ratio >= 0.22 && ratio <= 0.78) {
        onToggleFullscreen();
      }
    },
    [onToggleFullscreen]
  );

  // Keyboard shortcuts while Film mode is active
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Escape' && chaptersOpen) {
        e.preventDefault();
        e.stopPropagation();
        setChaptersOpen(false);
        return;
      }
      if (e.key === ' ') {
        e.preventDefault();
        togglePlayPause();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        jumpToScene(activeSceneIndex + 1, 'next');
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        jumpToScene(activeSceneIndex - 1, 'prev');
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        toggleMute();
      } else if (e.key.toLowerCase() === 's' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        void handleSaveCurrentSlide();
      } else if (e.key.toLowerCase() === 'f' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (onToggleFullscreen) {
          e.preventDefault();
          onToggleFullscreen();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    activeSceneIndex,
    chaptersOpen,
    handleSaveCurrentSlide,
    jumpToScene,
    onToggleFullscreen,
    toggleMute,
    togglePlayPause,
  ]);

  const isTheaterDark = cardTheme === 'dark';

  return (
    <div
      data-testid="recap-film-stage"
      data-no-ui-sound="true"
      data-fullscreen={isFullscreen ? 'true' : 'false'}
      data-scene-kind={activeScene?.kind ?? 'intro'}
      data-scene-index={activeSceneIndex}
      data-scene-count={timeline.scenes.length}
      data-highlight-count={timeline.highlights.length}
      data-playing={isPlaying ? 'true' : 'false'}
      data-audio-muted={audioMuted ? 'true' : 'false'}
      data-audio-tracks={totalAudioTracks}
      data-video-format={videoFormat}
      className={cn(
        'flex w-full flex-col items-center',
        isFullscreen ? 'h-full justify-center gap-3' : 'gap-3.5'
      )}
    >
      {/* Film Viewport Frame */}
      <div
        className={cn(
          'group/viewport relative overflow-hidden border transition-[max-width,height,border-radius] duration-200',
          isFullscreen
            ? isTheaterDark
              ? 'rounded-[18px] border-white/[0.12] bg-[#0E0E10] shadow-[0_30px_90px_rgba(0,0,0,0.68)]'
              : 'rounded-[18px] border-black/[0.1] bg-[#F5F5F7] shadow-[0_24px_72px_rgba(0,0,0,0.16)]'
            : cn(
                'rounded-[20px] border-[var(--border-hairline)] shadow-[0_22px_56px_rgba(0,0,0,0.22)] dark:shadow-[0_26px_64px_rgba(0,0,0,0.52)]',
                cardTheme === 'dark' ? 'bg-[#0E0E10]' : 'bg-[#F5F5F7]'
              ),
          isFullscreen
            ? videoFormat === 'vertical'
              ? 'h-[calc(100dvh-108px)] w-auto max-w-[94vw] aspect-[9/16]'
              : 'w-full max-w-[min(96vw,calc((100dvh-104px)*16/9))] aspect-[16/9]'
            : videoFormat === 'vertical'
              ? 'h-[min(60dvh,560px)] w-auto max-w-full aspect-[9/16]'
              : 'w-full max-w-[min(1080px,calc(60dvh*16/9))] aspect-[16/9]'
        )}
      >
        {/* Top Chapter Progress: Individual Segments (<=22 scenes) or Continuous Scrubber (>22 scenes) */}
        {timeline.scenes.length <= 22 ? (
          <div
            role="tablist"
            aria-label="Film chapters"
            className={cn(
              'absolute inset-x-3.5 top-3 z-20 flex items-center',
              timeline.scenes.length > 12 ? 'gap-1' : 'gap-1.5'
            )}
          >
            {timeline.scenes.map((scene, idx) => (
              <button
                key={scene.id}
                type="button"
                role="tab"
                aria-selected={idx === activeSceneIndex}
                aria-label={`${idx + 1}. ${scene.headline}`}
                data-testid={`recap-chapter-segment-${idx}`}
                onClick={() => jumpToScene(idx)}
                className="group relative h-2.5 flex-1 cursor-pointer py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded-full"
              >
                <span
                  className={cn(
                    'block h-[3px] w-full overflow-hidden rounded-full transition-colors',
                    cardTheme === 'dark'
                      ? 'bg-white/24 group-hover:bg-white/38'
                      : 'bg-black/20 group-hover:bg-black/34'
                  )}
                >
                  <span
                    ref={(el) => {
                      progressBarRefs.current[idx] = el;
                    }}
                    className={cn(
                      'block h-full rounded-full',
                      cardTheme === 'dark' ? 'bg-white' : 'bg-[#007AFF]'
                    )}
                    style={{ width: idx < activeSceneIndex ? '100%' : '0%' }}
                  />
                </span>
              </button>
            ))}
          </div>
        ) : (
          <div
            data-testid="recap-chapter-scrubber"
            className="absolute inset-x-3.5 top-2.5 z-20 flex items-center gap-2.5"
          >
            <button
              type="button"
              aria-label="Seek film chapters"
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                const targetIdx = Math.min(
                  timeline.scenes.length - 1,
                  Math.floor(ratio * timeline.scenes.length)
                );
                jumpToScene(targetIdx);
              }}
              className="group relative h-3 flex-1 cursor-pointer py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded-full"
            >
              <span
                className={cn(
                  'block h-[3.5px] w-full overflow-hidden rounded-full transition-colors',
                  cardTheme === 'dark'
                    ? 'bg-white/24 group-hover:bg-white/36'
                    : 'bg-black/22 group-hover:bg-black/34'
                )}
              >
                <span
                  ref={continuousProgressRef}
                  className={cn(
                    'block h-full rounded-full',
                    cardTheme === 'dark' ? 'bg-white' : 'bg-[#007AFF]'
                  )}
                  style={{
                    width: `${
                      timeline.totalDurationMs > 0
                        ? Math.round((displayTimeMs / timeline.totalDurationMs) * 1000) / 10
                        : 0
                    }%`,
                  }}
                />
              </span>
            </button>
            <span
              className={cn(
                'rounded-full px-2 py-0.5 text-[10.5px] font-semibold tabular-nums backdrop-blur-md',
                cardTheme === 'dark'
                  ? 'bg-black/48 text-white/88 ring-1 ring-white/15'
                  : 'bg-white/76 text-[#1D1D1F] ring-1 ring-black/10'
              )}
            >
              {activeSceneIndex + 1} / {timeline.scenes.length}
            </span>
          </div>
        )}

        {/* Quiet Hold-to-Pause Indicator (YouTube Recap / Stories ergonomics) */}
        <AnimatePresence>
          {holdPaused && !isExportingVideo && (
            <motion.div
              key="hold-paused"
              initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.94 }}
              transition={{ duration: reducedMotion ? 0.08 : 0.16, ease: APPLE_EASE }}
              data-testid="recap-hold-paused-pill"
              className={cn(
                'pointer-events-none absolute left-1/2 top-9 z-20 -translate-x-1/2 rounded-full px-3 py-1 text-[11.5px] font-semibold tracking-[-0.01em] backdrop-blur-md',
                cardTheme === 'dark'
                  ? 'bg-black/56 text-white ring-1 ring-white/18'
                  : 'bg-white/82 text-[#1D1D1F] ring-1 ring-black/10'
              )}
            >
              {copy.pausedHold}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Floating Liquid Glass Audio Discovery Cue (zero-overlap placement per aspect ratio) */}
        <AnimatePresence>
          {audioMuted &&
            totalAudioTracks > 0 &&
            !isExportingVideo &&
            !hasEnded &&
            !holdPaused &&
            !(videoFormat === 'vertical' && Boolean(activeTrack)) && (
              <motion.button
                key="floating-unmute"
                type="button"
                initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.95 }}
                transition={{ duration: reducedMotion ? 0.08 : 0.2, ease: APPLE_EASE }}
                data-testid="recap-floating-unmute"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleMute();
                }}
                className={cn(
                  'absolute bottom-3 left-1/2 z-20 -translate-x-1/2 inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[11.5px] font-medium backdrop-blur-md transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                  cardTheme === 'dark'
                    ? 'bg-black/56 text-white/92 ring-1 ring-white/18 hover:bg-black/74'
                    : 'bg-white/82 text-[#1D1D1F] ring-1 ring-black/10 hover:bg-white/94'
                )}
              >
                <Volume2 className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" strokeWidth={2.2} />
                <span>{copy.enableAudioCue}</span>
              </motion.button>
            )}
        </AnimatePresence>

        {/* Quiet Stories Tap-Zone Edge Hover Chevrons + Directional Feedback Pulse */}
        {!isExportingVideo && !holdPaused && (
          <>
            {activeSceneIndex > 0 && (
              <span
                aria-hidden="true"
                className={cn(
                  'pointer-events-none absolute left-2.5 top-1/2 z-10 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-full transition-[opacity,transform,background-color] duration-200 backdrop-blur-md',
                  navPulse === 'prev'
                    ? 'opacity-100 scale-110'
                    : 'opacity-0 group-hover/viewport:opacity-80 scale-100',
                  cardTheme === 'dark'
                    ? 'bg-black/44 text-white/90 ring-1 ring-white/16'
                    : 'bg-white/74 text-[#1D1D1F]/85 ring-1 ring-black/10'
                )}
              >
                <ChevronLeft className="h-4 w-4" strokeWidth={2.2} />
              </span>
            )}
            {activeSceneIndex < timeline.scenes.length - 1 && (
              <span
                aria-hidden="true"
                className={cn(
                  'pointer-events-none absolute right-2.5 top-1/2 z-10 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-full transition-[opacity,transform,background-color] duration-200 backdrop-blur-md',
                  navPulse === 'next'
                    ? 'opacity-100 scale-110'
                    : 'opacity-0 group-hover/viewport:opacity-80 scale-100',
                  cardTheme === 'dark'
                    ? 'bg-black/44 text-white/90 ring-1 ring-white/16'
                    : 'bg-white/74 text-[#1D1D1F]/85 ring-1 ring-black/10'
                )}
              >
                <ChevronRight className="h-4 w-4" strokeWidth={2.2} />
              </span>
            )}
          </>
        )}

        {/* Live HD Canvas with Stories Tap / Swipe / Hold-to-Pause Gestures */}
        <canvas
          ref={canvasRef}
          data-testid="recap-film-canvas"
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerUp}
          onPointerCancel={releaseHoldIfActive}
          onPointerLeave={releaseHoldIfActive}
          onDoubleClick={handleCanvasDoubleClick}
          className="block h-full w-full cursor-pointer select-none touch-pan-y"
        />

        {/* Video Export Progress Overlay */}
        {isExportingVideo && (
          <div
            data-testid="recap-video-export-overlay"
            className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-black/68 backdrop-blur-md px-6 text-center text-white"
          >
            <Loader2 className="h-7 w-7 animate-spin text-[#0A84FF]" />
            <div className="space-y-1">
              <p className="text-[14.5px] font-semibold tracking-[-0.01em]">
                {copy.renderingVideo}
              </p>
              <p className="text-[12.5px] text-white/75 tabular-nums">
                {Math.round(exportProgress * 100)}% · {exportProfile.width}×{exportProfile.height} MP4
              </p>
            </div>
            <div className="h-1.5 w-52 overflow-hidden rounded-full bg-white/20">
              <div
                className="h-full rounded-full bg-[#0A84FF] transition-[width] duration-150"
                style={{ width: `${Math.max(4, Math.round(exportProgress * 100))}%` }}
              />
            </div>
          </div>
        )}

        {/* Calm End-of-Film Handoff to Static Card */}
        <AnimatePresence>
          {hasEnded && !isExportingVideo && (
            <motion.div
              key="film-ended-bar"
              initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
              transition={{ duration: reducedMotion ? 0.08 : 0.22, ease: APPLE_EASE }}
              data-testid="recap-film-ended-bar"
              className="absolute inset-x-4 bottom-4 z-20 flex flex-wrap items-center justify-between gap-2.5 rounded-[14px] border border-white/15 bg-black/72 px-4 py-2.5 text-white backdrop-blur-md"
            >
              <span className="text-[12.5px] font-medium text-white/85">
                {copy.filmEndedHint}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="recap-film-replay-button"
                  onClick={togglePlayPause}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white/14 px-3 text-[12px] font-medium text-white hover:bg-white/22 transition-colors cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" strokeWidth={2} />
                  <span>{copy.replay}</span>
                </button>
                <button
                  type="button"
                  data-testid="recap-film-to-static-button"
                  onClick={onSwitchToStaticCard}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#0A84FF] px-3.5 text-[12px] font-semibold text-white hover:bg-[#1E8FFF] transition-colors cursor-pointer"
                >
                  <ImageIcon className="h-3.5 w-3.5" strokeWidth={2} />
                  <span>{copy.openStaticCard}</span>
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Compact Apple-Style Transport & Soundtrack Bar (Liquid Glass in Theater Fullscreen) */}
      <div
        className={cn(
          'relative flex w-full flex-wrap items-center justify-between gap-2 rounded-[14px] border px-3.5 py-2 transition-colors',
          isFullscreen
            ? isTheaterDark
              ? 'max-w-[min(1040px,96vw)] border-white/[0.14] bg-[#1C1C1F]/82 text-[#F5F5F7] backdrop-blur-xl shadow-[0_14px_36px_rgba(0,0,0,0.45)]'
              : 'max-w-[min(1040px,96vw)] border-black/[0.1] bg-white/84 text-[#1D1D1F] backdrop-blur-xl shadow-[0_12px_32px_rgba(0,0,0,0.12)]'
            : 'max-w-[1080px] border-[var(--border-hairline)] bg-[var(--bg-surface)]'
        )}
      >
        {/* Left: Playback Transport */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            data-testid="recap-film-play-toggle"
            onClick={togglePlayPause}
            aria-label={hasEnded ? copy.replay : isPlaying ? copy.pause : copy.play}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--accent)] text-white hover:opacity-92 active:scale-[0.96] transition-[opacity,transform] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            {hasEnded ? (
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={2.2} />
            ) : isPlaying ? (
              <Pause className="h-3.5 w-3.5 fill-current" />
            ) : (
              <Play className="h-3.5 w-3.5 fill-current translate-x-[0.5px]" />
            )}
          </button>

          <button
            type="button"
            data-testid="recap-film-prev"
            onClick={() => jumpToScene(activeSceneIndex - 1)}
            disabled={activeSceneIndex <= 0}
            aria-label={copy.prevChapter}
            className={cn(
              'inline-flex h-7 w-7 items-center justify-center rounded-full disabled:opacity-35 transition-colors cursor-pointer disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
              isFullscreen
                ? isTheaterDark
                  ? 'text-white/75 hover:bg-white/12 hover:text-white'
                  : 'text-black/65 hover:bg-black/8 hover:text-black'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
            )}
          >
            <ChevronLeft className="h-4 w-4" strokeWidth={2} />
          </button>

          <button
            type="button"
            data-testid="recap-film-next"
            onClick={() => jumpToScene(activeSceneIndex + 1)}
            disabled={activeSceneIndex >= timeline.scenes.length - 1}
            aria-label={copy.nextChapter}
            className={cn(
              'inline-flex h-7 w-7 items-center justify-center rounded-full disabled:opacity-35 transition-colors cursor-pointer disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
              isFullscreen
                ? isTheaterDark
                  ? 'text-white/75 hover:bg-white/12 hover:text-white'
                  : 'text-black/65 hover:bg-black/8 hover:text-black'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
            )}
          >
            <ChevronRight className="h-4 w-4" strokeWidth={2} />
          </button>

          <span
            className={cn(
              'ml-1 text-[12px] font-medium tabular-nums whitespace-nowrap',
              isFullscreen
                ? isTheaterDark
                  ? 'text-white/72'
                  : 'text-black/62'
                : 'text-[var(--text-secondary)]'
            )}
          >
            {formatClock(displayTimeMs)} / {formatClock(timeline.totalDurationMs)}
          </span>
        </div>

        {/* Center: Live OP/ED Soundtrack Status + Mute Button */}
        <div className="flex min-w-0 flex-1 items-center justify-center gap-2 px-1">
          <button
            type="button"
            data-testid="recap-film-audio-toggle"
            onClick={toggleMute}
            disabled={totalAudioTracks === 0 && !mediaLoading}
            aria-label={audioMuted ? copy.unmute : copy.mute}
            aria-pressed={!audioMuted}
            className={cn(
              'inline-flex h-7 max-w-full items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
              !audioMuted && totalAudioTracks > 0
                ? 'bg-[var(--accent)]/16 text-[var(--accent)]'
                : isFullscreen
                  ? isTheaterDark
                    ? 'bg-white/[0.08] text-white/80 hover:bg-white/[0.14] hover:text-white'
                    : 'bg-black/[0.06] text-black/72 hover:bg-black/[0.1] hover:text-black'
                  : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            )}
          >
            {audioMuted || totalAudioTracks === 0 ? (
              <VolumeX className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
            ) : (
              <Volume2 className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
            )}
            <span className="max-w-[220px] truncate">
              {mediaLoading
                ? copy.loadingThemes
                : activeTrack
                  ? `${activeTrack.type} · ${activeTrack.title}${activeTrack.artist ? ` — ${activeTrack.artist}` : ''}`
                  : totalAudioTracks > 0
                    ? audioMuted
                      ? `${copy.unmute} (${totalAudioTracks})`
                      : `${copy.soundtrackAuto} · ${totalAudioTracks}`
                    : copy.noAudioFallback}
            </span>
          </button>
        </div>

        {/* Right: Chapter Map + Save Slide + Soundtrack Filter + Quick Theme + Fullscreen */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Interactive Chapter Map Popover */}
          <div ref={chapterPopoverRef} className="relative">
            <button
              type="button"
              data-testid="recap-chapters-toggle"
              aria-label={copy.chaptersAria}
              aria-expanded={chaptersOpen}
              aria-haspopup="listbox"
              title={copy.chapters}
              onClick={() => setChaptersOpen((prev) => !prev)}
              className={cn(
                'inline-flex h-7 items-center gap-1.5 rounded-[8px] px-2 text-[11.5px] font-medium ring-1 ring-inset tabular-nums whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                chaptersOpen
                  ? 'bg-[var(--accent)]/16 ring-[var(--accent)]/35 text-[var(--accent)]'
                  : isFullscreen
                    ? isTheaterDark
                      ? 'bg-white/[0.08] ring-white/[0.12] text-white/84 hover:bg-white/[0.14] hover:text-white'
                      : 'bg-black/[0.05] ring-black/[0.09] text-black/72 hover:bg-black/[0.1] hover:text-black'
                    : 'bg-[var(--bg-subtle)] ring-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              )}
            >
              <ListOrdered className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
              <span>
                {activeSceneIndex + 1}/{timeline.scenes.length}
              </span>
            </button>

            <AnimatePresence>
              {chaptersOpen && (
                <motion.div
                  key="chapters-popover"
                  initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.97 }}
                  transition={{ duration: reducedMotion ? 0.08 : 0.16, ease: APPLE_EASE }}
                  role="listbox"
                  aria-label={copy.chapters}
                  data-testid="recap-chapters-popover"
                  className={cn(
                    'absolute bottom-full right-0 mb-2 z-40 w-[300px] max-w-[calc(100vw-32px)] max-h-[320px] overflow-y-auto rounded-[14px] border p-1.5 backdrop-blur-xl shadow-[0_18px_48px_rgba(0,0,0,0.34)]',
                    isFullscreen
                      ? isTheaterDark
                        ? 'border-white/[0.15] bg-[#1C1C1F]/92 text-[#F5F5F7]'
                        : 'border-black/[0.1] bg-white/94 text-[#1D1D1F]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 text-[var(--text-primary)]'
                  )}
                >
                  <div className="flex items-center justify-between px-2.5 py-1.5 text-[11px] font-semibold text-[var(--text-tertiary)]">
                    <span>{copy.chapters}</span>
                    <span className="tabular-nums">
                      {activeSceneIndex + 1} / {timeline.scenes.length}
                    </span>
                  </div>
                  <div className="space-y-0.5">
                    {timeline.scenes.map((scene, idx) => {
                      const isCurrent = idx === activeSceneIndex;
                      const kindMeta =
                        scene.kind === 'milestone' && scene.monthLabel
                          ? scene.monthLabel
                          : getSceneKindLabel(scene.kind, locale);
                      return (
                        <button
                          key={scene.id}
                          type="button"
                          role="option"
                          aria-selected={isCurrent}
                          data-testid={`recap-chapter-option-${idx}`}
                          onClick={() => {
                            jumpToScene(idx);
                            setChaptersOpen(false);
                          }}
                          className={cn(
                            'flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-1.5 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                            isCurrent
                              ? 'bg-[var(--accent)]/14 text-[var(--accent)]'
                              : isFullscreen
                                ? isTheaterDark
                                  ? 'text-white/82 hover:bg-white/[0.08]'
                                  : 'text-[#1D1D1F]/84 hover:bg-black/[0.05]'
                                : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                          )}
                        >
                          <span
                            className={cn(
                              'w-5 shrink-0 text-[11px] font-semibold tabular-nums',
                              isCurrent ? 'text-[var(--accent)]' : 'text-[var(--text-tertiary)]'
                            )}
                          >
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[12.5px] font-medium leading-tight">
                              {scene.headline}
                            </span>
                            <span
                              className={cn(
                                'block truncate text-[10.5px] leading-tight mt-0.5',
                                isCurrent
                                  ? 'text-[var(--accent)]/80'
                                  : 'text-[var(--text-tertiary)]'
                              )}
                            >
                              {kindMeta}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* One-Click Single-Slide HD PNG Keepsake */}
          <button
            type="button"
            data-testid="recap-save-slide-button"
            disabled={savingSlide || isExportingVideo}
            onClick={() => void handleSaveCurrentSlide()}
            aria-label={copy.saveSlideAria}
            title={copy.saveSlideAria}
            className={cn(
              'inline-flex h-7 items-center gap-1.5 rounded-[8px] px-2 text-[11.5px] font-medium ring-1 ring-inset whitespace-nowrap transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
              savedSlideFeedback
                ? 'bg-[var(--accent)]/16 ring-[var(--accent)]/35 text-[var(--accent)]'
                : isFullscreen
                  ? isTheaterDark
                    ? 'bg-white/[0.08] ring-white/[0.12] text-white/84 hover:bg-white/[0.14] hover:text-white'
                    : 'bg-black/[0.05] ring-black/[0.09] text-black/72 hover:bg-black/[0.1] hover:text-black'
                  : 'bg-[var(--bg-subtle)] ring-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
            )}
          >
            {savingSlide ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
            ) : savedSlideFeedback ? (
              <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
            ) : (
              <Camera className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
            )}
            <span className="hidden md:inline">
              {savedSlideFeedback ? copy.slideSaved : copy.saveSlide}
            </span>
          </button>

          {/* Soundtrack Selector */}
          <div
            role="group"
            aria-label="Soundtrack selection"
            className={cn(
              'inline-flex items-center rounded-[9px] ring-1 ring-inset p-0.5',
              isFullscreen
                ? isTheaterDark
                  ? 'bg-white/[0.07] ring-white/[0.12]'
                  : 'bg-black/[0.05] ring-black/[0.09]'
                : 'bg-[var(--bg-subtle)] ring-[var(--border-hairline)]'
            )}
          >
            <Music
              className={cn(
                'mx-1.5 h-3.5 w-3.5 shrink-0',
                isFullscreen
                  ? isTheaterDark
                    ? 'text-white/50'
                    : 'text-black/45'
                  : 'text-[var(--text-tertiary)]'
              )}
            />
            {(
              [
                { id: 'auto', label: copy.soundtrackAuto },
                { id: 'op', label: copy.soundtrackOp },
                { id: 'ed', label: copy.soundtrackEd },
              ] as const
            ).map((opt) => {
              const active = soundtrackMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`recap-soundtrack-${opt.id}`}
                  aria-pressed={active}
                  onClick={() => onSoundtrackModeChange(opt.id)}
                  className={cn(
                    'h-6 rounded-[7px] px-2 text-[11.5px] font-medium whitespace-nowrap transition-[background-color,color] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                    active
                      ? isFullscreen
                        ? isTheaterDark
                          ? 'bg-white/18 text-white shadow-[0_1px_2px_rgba(0,0,0,0.28)]'
                          : 'bg-white text-[#1D1D1F] shadow-[0_1px_2px_rgba(0,0,0,0.12)]'
                        : 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.12)]'
                      : isFullscreen
                        ? isTheaterDark
                          ? 'text-white/68 hover:text-white'
                          : 'text-black/60 hover:text-black'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {isFullscreen && onToggleCardTheme && (
            <button
              type="button"
              data-testid="recap-fullscreen-theme-toggle"
              onClick={onToggleCardTheme}
              aria-label={copy.switchTheme}
              title={copy.switchTheme}
              className={cn(
                'inline-flex h-7 w-7 items-center justify-center rounded-[8px] ring-1 ring-inset transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                isTheaterDark
                  ? 'bg-white/[0.08] ring-white/[0.12] text-white/82 hover:bg-white/[0.15] hover:text-white'
                  : 'bg-black/[0.05] ring-black/[0.09] text-black/72 hover:bg-black/[0.1] hover:text-black'
              )}
            >
              {isTheaterDark ? (
                <Sun className="h-3.5 w-3.5" strokeWidth={2} />
              ) : (
                <Moon className="h-3.5 w-3.5" strokeWidth={2} />
              )}
            </button>
          )}

          {onToggleFullscreen && (
            <button
              type="button"
              data-testid="recap-film-fullscreen-toggle"
              onClick={onToggleFullscreen}
              aria-label={isFullscreen ? copy.exitFullscreen : copy.enterFullscreen}
              title={isFullscreen ? copy.exitFullscreen : copy.enterFullscreen}
              aria-pressed={isFullscreen}
              className={cn(
                'inline-flex h-7 items-center gap-1.5 rounded-[8px] px-2.5 text-[11.5px] font-medium ring-1 ring-inset whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                isFullscreen
                  ? isTheaterDark
                    ? 'bg-white/[0.12] ring-white/[0.18] text-white hover:bg-white/[0.2]'
                    : 'bg-black/[0.08] ring-black/[0.12] text-[#1D1D1F] hover:bg-black/[0.14]'
                  : 'bg-[var(--bg-subtle)] ring-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              )}
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                  <span className="hidden sm:inline">{copy.exitShort}</span>
                </>
              ) : (
                <>
                  <Maximize2 className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                  <span className="hidden sm:inline">{copy.fullscreenShort}</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Quiet contextual note when showing library fallback for an undated year */}
      {!isFullscreen && timeline.sourceMode === 'library_fallback' && (
        <p className="max-w-[1080px] text-center text-[12px] text-[var(--text-tertiary)]">
          {copy.fallbackNotice}
        </p>
      )}
    </div>
  );
}

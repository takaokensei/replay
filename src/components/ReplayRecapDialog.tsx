import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Check,
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Minimize2,
  Monitor,
  Moon,
  Smartphone,
  Sun,
  Video,
  X,
} from 'lucide-react';
import { GameCover } from '@/src/components/GameCover';
import { RecapFilmStage } from '@/src/components/RecapFilmStage';
import { ReplayLogo } from '@/src/components/ReplayLogo';
import { buildApiUrl } from '@/src/lib/api';
import type { GameItem } from '@/src/lib/games-logic';
import type { CompletionDateMap } from '@/src/lib/completion-dates';
import {
  formatRecapPlainText,
  getRecapExportDimensions,
  type RecapCardFormat,
  type RecapCardTheme,
  type RecapMediaScope,
  type RecapPeriod,
} from '@/src/lib/activity-recap';
import {
  renderReplayRecapPngBlob,
  triggerBlobDownload,
} from '@/src/lib/recap-canvas-export';
import {
  buildRecapStoryTimeline,
  computeRecapExportProfile,
  countRecapCandidateHighlights,
  getRecapLengthOptions,
  type RecapLengthLimit,
  type RecapStoryMediaAsset,
  type RecapVideoFormat,
} from '@/src/lib/recap-story';
import {
  createEmptyLoadedMedia,
  exportRecapVideoBlob,
  preloadRecapFilmMedia,
  type RecapFilmLoadedMedia,
  type RecapSoundtrackMode,
} from '@/src/lib/recap-video-renderer';
import { useI18n } from '@/src/hooks/useI18n';
import type { ThemeMode } from '@/src/hooks/useTheme';
import { APPLE_EASE } from '@/src/lib/motion';
import { computeScrollEdgeState } from '@/src/lib/sheet-chrome';
import { cn } from '@/src/lib/utils';

interface ReplayRecapDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  allItems: GameItem[];
  completionDates?: CompletionDateMap;
  profileName: string;
  appTheme: ThemeMode;
  initialPeriod?: RecapPeriod;
}

/**
 * Editorial Apple Music Replay–inspired Recap Studio modal.
 * Live WYSIWYG preview of the annual or all-time Recap card with instant
 * Poster (4:5) / Widescreen (16:9) layout switching, Dark/Light finish,
 * clipboard plain-text copy, and razor-sharp HD PNG export (2160×2700 / 2560×1440).
 */
export function ReplayRecapDialog({
  open,
  onOpenChange,
  allItems,
  completionDates = {},
  profileName,
  appTheme,
  initialPeriod,
}: ReplayRecapDialogProps) {
  const { locale, t, translateGenre } = useI18n();
  const prefersReducedMotion = useReducedMotion();
  const currentYear = useMemo(() => new Date().getFullYear(), []);

  const [studioMode, setStudioMode] = useState<'film' | 'static'>('film');
  const [period, setPeriod] = useState<RecapPeriod>(initialPeriod ?? currentYear);
  const [mediaScope, setMediaScope] = useState<RecapMediaScope>('all');
  const [cardFormat, setCardFormat] = useState<RecapCardFormat>('landscape');
  const [cardTheme, setCardTheme] = useState<RecapCardTheme>(
    appTheme === 'light' ? 'light' : 'dark'
  );
  const [soundtrackMode, setSoundtrackMode] = useState<RecapSoundtrackMode>('auto');
  const [highlightLimit, setHighlightLimit] = useState<RecapLengthLimit>(10);
  const [exporting, setExporting] = useState(false);
  const [exportSuccess, setExportSuccess] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportingVideo, setExportingVideo] = useState(false);
  const [videoExportProgress, setVideoExportProgress] = useState(0);
  const [videoExportSuccess, setVideoExportSuccess] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const [assetsByItemId, setAssetsByItemId] = useState<
    Record<number, RecapStoryMediaAsset>
  >({});
  const [loadedMedia, setLoadedMedia] = useState<RecapFilmLoadedMedia>(() =>
    createEmptyLoadedMedia()
  );
  const [mediaLoading, setMediaLoading] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const dialogHostRef = useRef<HTMLDivElement>(null);
  const nativeFullscreenActiveRef = useRef(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const videoExportAbortRef = useRef<AbortController | null>(null);
  const loadedMediaRef = useRef<RecapFilmLoadedMedia>(loadedMedia);
  loadedMediaRef.current = loadedMedia;

  const [scrollEdge, setScrollEdge] = useState({
    scrolledFromTop: false,
    hasMoreBelow: false,
  });

  const syncStageScrollEdge = useCallback(() => {
    const el = stageRef.current;
    if (!el) return;
    setScrollEdge(
      computeScrollEdgeState(el.scrollTop, el.scrollHeight, el.clientHeight)
    );
  }, []);

  const exitFullscreen = useCallback(() => {
    setIsFullscreen(false);
    if (document.fullscreenElement) {
      nativeFullscreenActiveRef.current = false;
      void document.exitFullscreen().catch(() => {});
    }
  }, []);

  const toggleFullscreen = useCallback(() => {
    setIsFullscreen((prev) => {
      const next = !prev;
      if (next) {
        const host = dialogHostRef.current;
        if (host && typeof host.requestFullscreen === 'function') {
          void host.requestFullscreen().catch(() => {
            // Sandboxed iframes may block native Fullscreen API; full-viewport theater fallback stays active.
          });
        }
      } else if (document.fullscreenElement) {
        nativeFullscreenActiveRef.current = false;
        void document.exitFullscreen().catch(() => {});
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const onFullscreenChange = () => {
      const host = dialogHostRef.current;
      if (host && document.fullscreenElement === host) {
        nativeFullscreenActiveRef.current = true;
      } else if (nativeFullscreenActiveRef.current) {
        nativeFullscreenActiveRef.current = false;
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  useEffect(() => {
    if (!open) {
      videoExportAbortRef.current?.abort();
      videoExportAbortRef.current = null;
      exitFullscreen();
      return;
    }
    if (initialPeriod !== undefined) {
      setPeriod(initialPeriod);
    }
    setCardTheme(appTheme === 'light' ? 'light' : 'dark');
    setExportSuccess(false);
    setVideoExportSuccess(false);
    setExportError(null);
    setCopiedSummary(false);
  }, [open, initialPeriod, appTheme, exitFullscreen]);

  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(() => syncStageScrollEdge());
    return () => window.cancelAnimationFrame(raf);
  }, [open, studioMode, cardFormat, period, mediaScope, isFullscreen, syncStageScrollEdge]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (isFullscreen) {
          exitFullscreen();
          return;
        }
        onOpenChange(false);
        return;
      }
      if (
        studioMode === 'static' &&
        tag !== 'INPUT' &&
        tag !== 'TEXTAREA' &&
        tag !== 'SELECT' &&
        e.key.toLowerCase() === 'f' &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey
      ) {
        e.preventDefault();
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, isFullscreen, studioMode, exitFullscreen, toggleFullscreen, onOpenChange]);

  const totalCandidateCount = useMemo(
    () =>
      countRecapCandidateHighlights(allItems, {
        period,
        mediaScope,
        completionDates,
      }).totalAvailable,
    [allItems, period, mediaScope, completionDates]
  );

  const lengthOptions = useMemo(
    () => getRecapLengthOptions(totalCandidateCount),
    [totalCandidateCount]
  );

  // If the current numeric preset exceeds available titles in this period/scope, snap to 'all'
  const effectiveHighlightLimit: RecapLengthLimit = useMemo(() => {
    if (highlightLimit === 'all') return 'all';
    if (lengthOptions.includes(highlightLimit)) return highlightLimit;
    return 'all';
  }, [highlightLimit, lengthOptions]);

  const timeline = useMemo(
    () =>
      buildRecapStoryTimeline(allItems, {
        period,
        mediaScope,
        completionDates,
        profileName,
        locale,
        translateGenre,
        maxHighlights: effectiveHighlightLimit,
      }),
    [
      allItems,
      period,
      mediaScope,
      completionDates,
      profileName,
      locale,
      translateGenre,
      effectiveHighlightLimit,
    ]
  );

  const recap = timeline.recap;
  const videoFormat: RecapVideoFormat =
    cardFormat === 'poster' ? 'vertical' : 'landscape';

  const exportDims = useMemo(() => {
    if (studioMode === 'film') {
      const profile = computeRecapExportProfile(timeline.totalDurationMs, videoFormat);
      return { width: profile.width, height: profile.height, fps: profile.fps };
    }
    const pngDims = getRecapExportDimensions(cardFormat);
    return { ...pngDims, fps: 24 };
  }, [studioMode, timeline.totalDurationMs, videoFormat, cardFormat]);

  // Progressively enrich highlights with MAL OP/ED themes, multi-source 30s audio previews, and AniList banners
  useEffect(() => {
    if (!open || timeline.highlights.length === 0) return;

    const controller = new AbortController();
    let active = true;

    const runEnrichment = async () => {
      // Immediately preload local/existing covers so frame 0 is crisp with zero blank wait
      const quickCovers = await preloadRecapFilmMedia(timeline, assetsByItemId, {
        existing: loadedMediaRef.current,
        decodeAudio: false,
        signal: controller.signal,
      });
      if (active && !controller.signal.aborted) {
        setLoadedMedia(quickCovers);
      }

      const missingHighlights = timeline.highlights.filter(
        (h) => !assetsByItemId[h.itemId]
      );
      if (missingHighlights.length === 0) {
        const hydrated = await preloadRecapFilmMedia(timeline, assetsByItemId, {
          existing: quickCovers,
          decodeAudio: true,
          signal: controller.signal,
        });
        if (active && !controller.signal.aborted) {
          setLoadedMedia(hydrated);
        }
        return;
      }

      // Split into fast priority batch (first 8 items) + background batches of 20
      const batches: typeof missingHighlights[] = [];
      batches.push(missingHighlights.slice(0, 8));
      for (let i = 8; i < missingHighlights.length; i += 20) {
        batches.push(missingHighlights.slice(i, i + 20));
      }

      setMediaLoading(true);
      let mergedAssets: Record<number, RecapStoryMediaAsset> = { ...assetsByItemId };
      let currentLoaded = quickCovers;

      try {
        for (let bIdx = 0; bIdx < batches.length; bIdx++) {
          const batch = batches[bIdx];
          if (!active || controller.signal.aborted || batch.length === 0) break;

          const res = await fetch(buildApiUrl('/api/recap/story-media'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              items: batch.map((h) => ({
                itemId: h.itemId,
                malId: h.malId,
                title: h.title,
                mediaType: h.mediaType,
                coverUrl: h.coverUrl,
              })),
            }),
            signal: controller.signal,
          });

          if (res.ok) {
            const data = (await res.json()) as {
              assets?: Record<number, RecapStoryMediaAsset>;
            };
            if (data.assets && typeof data.assets === 'object') {
              mergedAssets = { ...mergedAssets, ...data.assets };
              if (active) setAssetsByItemId(mergedAssets);
            }
          }

          // Hydrate images & decode audio for everything fetched so far
          currentLoaded = await preloadRecapFilmMedia(timeline, mergedAssets, {
            existing: currentLoaded,
            decodeAudio: true,
            signal: controller.signal,
          });
          if (active && !controller.signal.aborted) {
            setLoadedMedia(currentLoaded);
          }

          // Clear primary loading indicator right after first batch so user sees audio ready immediately
          if (bIdx === 0 && active) {
            setMediaLoading(false);
          }
        }
      } catch {
        // Offline or cancelled — film continues smoothly with already-hydrated media
      } finally {
        if (active) setMediaLoading(false);
      }
    };

    void runEnrichment();
    return () => {
      active = false;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, timeline]);

  const monthInitials = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(locale, {
      month: 'narrow',
      timeZone: 'UTC',
    });
    return Array.from({ length: 12 }, (_, idx) =>
      fmt.format(new Date(Date.UTC(2026, idx, 15)))
    );
  }, [locale]);

  const copy = useMemo(() => {
    if (locale === 'en') {
      return {
        dialogTitle: 'REPLAY Recap',
        close: 'Close REPLAY Recap',
        filmMode: 'Film',
        staticMode: 'Static card',
        allTime: 'All-Time',
        allMedia: 'All',
        games: 'Games',
        anime: 'Anime',
        titlesShort: 'titles',
        posterLabel: 'Poster 4:5',
        verticalVideoLabel: 'Stories 9:16',
        landscapeLabel: 'Wide 16:9',
        darkFinish: 'Dark',
        lightFinish: 'Light',
        completed: 'Completed',
        episodes: 'Episodes',
        activeDays: 'Active days',
        avgRating: 'Avg. rating',
        sessionHours: 'Logged hours',
        topTitles: 'Standout titles',
        monthlyRhythm: 'Monthly rhythm',
        topGenre: 'Top genre',
        topStudio: 'Top studio',
        topPlatform: 'Top platform',
        personaLabel: 'Your persona',
        genreDnaLabel: 'Genre balance',
        exportPng: 'Export HD PNG',
        exporting: 'Rendering HD PNG…',
        exported: 'HD PNG saved',
        exportVideo: 'Download HD Video',
        exportingVideo: 'Rendering Video…',
        exportedVideo: 'HD video saved',
        cancelExport: 'Cancel',
        viewStaticCard: 'Static card',
        copySummary: 'Copy summary',
        copied: 'Summary copied',
        exportFailed: 'Could not generate PNG image in this browser.',
        videoExportFailed: 'Could not record HD video in this browser.',
        noTitlesYet: 'Log sessions or complete titles to showcase your top highlights here.',
        enterFullscreen: 'Expand fullscreen (F)',
        exitFullscreen: 'Exit fullscreen (Esc)',
      };
    }
    if (locale === 'ja') {
      return {
        dialogTitle: 'REPLAY Recap',
        close: 'REPLAY Recapを閉じる',
        filmMode: 'ムービー',
        staticMode: '静止カード',
        allTime: '全期間',
        allMedia: 'すべて',
        games: 'ゲーム',
        anime: 'アニメ',
        titlesShort: '作品',
        posterLabel: 'ポスター 4:5',
        verticalVideoLabel: '縦型 9:16',
        landscapeLabel: 'ワイド 16:9',
        darkFinish: 'ダーク',
        lightFinish: 'ライト',
        completed: '完了作品',
        episodes: '視聴話数',
        activeDays: 'アクティブ日数',
        avgRating: '平均評価',
        sessionHours: '記録時間',
        topTitles: 'ベスト作品',
        monthlyRhythm: '月間リズム',
        topGenre: '最多ジャンル',
        topStudio: '最多スタジオ',
        topPlatform: '主要プラットフォーム',
        personaLabel: 'あなたのペルソナ',
        genreDnaLabel: 'ジャンル構成',
        exportPng: '高画質PNGを保存',
        exporting: 'PNGを生成中…',
        exported: '高画質PNGを保存しました',
        exportVideo: 'HD動画をダウンロード',
        exportingVideo: '動画を書き出し中…',
        exportedVideo: 'HD動画を保存しました',
        cancelExport: 'キャンセル',
        viewStaticCard: '静止カード',
        copySummary: '要約をコピー',
        copied: 'コピーしました',
        exportFailed: 'PNG画像の生成に失敗しました。',
        videoExportFailed: 'このブラウザではHD動画の書き出しに対応していません。',
        noTitlesYet: 'セッションや完了作品を記録すると、ここにベスト作品が表示されます。',
        enterFullscreen: 'フルスクリーン表示 (F)',
        exitFullscreen: 'フルスクリーン終了 (Esc)',
      };
    }
    return {
      dialogTitle: 'REPLAY Recap',
      close: 'Fechar REPLAY Recap',
      filmMode: 'Filme',
      staticMode: 'Cartão estático',
      allTime: 'Geral',
      allMedia: 'Todos',
      games: 'Jogos',
      anime: 'Animes',
      titlesShort: 'títulos',
      posterLabel: 'Poster 4:5',
      verticalVideoLabel: 'Stories 9:16',
      landscapeLabel: 'Widescreen 16:9',
      darkFinish: 'Escuro',
      lightFinish: 'Claro',
      completed: 'Concluídos',
      episodes: 'Episódios',
      activeDays: 'Dias ativos',
      avgRating: 'Nota média',
      sessionHours: 'Horas em sessões',
      topTitles: 'Títulos em destaque',
      monthlyRhythm: 'Ritmo mensal',
      topGenre: 'Gênero principal',
      topStudio: 'Estúdio destaque',
      topPlatform: 'Plataforma principal',
      personaLabel: 'Sua persona',
      genreDnaLabel: 'DNA de gêneros',
      exportPng: 'Exportar PNG HD',
      exporting: 'Renderizando PNG HD…',
      exported: 'Imagem HD salva',
      exportVideo: 'Baixar Vídeo HD',
      exportingVideo: 'Renderizando Vídeo…',
      exportedVideo: 'Vídeo HD salvo',
      cancelExport: 'Cancelar',
      viewStaticCard: 'Cartão estático',
      copySummary: 'Copiar resumo',
      copied: 'Resumo copiado',
      exportFailed: 'Não foi possível gerar a imagem PNG neste navegador.',
      videoExportFailed: 'Não foi possível gravar o vídeo HD neste navegador.',
      noTitlesYet: 'Registre sessões ou conclua títulos para destacar suas obras favoritas aqui.',
      enterFullscreen: 'Expandir tela cheia (F)',
      exitFullscreen: 'Sair da tela cheia (Esc)',
    };
  }, [locale]);

  const handleExportPng = async () => {
    if (exporting) return;
    setExporting(true);
    setExportError(null);
    setExportSuccess(false);
    try {
      const blob = await renderReplayRecapPngBlob({
        recap,
        profileName,
        format: cardFormat,
        cardTheme,
        locale,
        personaTitle: timeline.persona.title,
        genreShares: timeline.genreShares,
      });
      const slugPeriod = period === 'all' ? 'all-time' : String(period);
      const slugFormat = cardFormat === 'poster' ? '4x5' : '16x9';
      triggerBlobDownload(blob, `replay-recap-${slugPeriod}-${slugFormat}.png`);
      setExportSuccess(true);
      window.setTimeout(() => setExportSuccess(false), 3200);
    } catch {
      setExportError(copy.exportFailed);
    } finally {
      setExporting(false);
    }
  };

  const handleExportVideo = async () => {
    if (exportingVideo) return;
    const controller = new AbortController();
    videoExportAbortRef.current = controller;
    setExportingVideo(true);
    setVideoExportProgress(0);
    setExportError(null);
    setVideoExportSuccess(false);

    try {
      // Ensure latest images & decoded OP/ED buffers are ready before recording
      const readyMedia = await preloadRecapFilmMedia(timeline, assetsByItemId, {
        existing: loadedMediaRef.current,
        decodeAudio: true,
        signal: controller.signal,
      });
      setLoadedMedia(readyMedia);

      const { blob, extension } = await exportRecapVideoBlob({
        timeline,
        assetsByItemId,
        loadedMedia: readyMedia,
        format: videoFormat,
        cardTheme,
        soundtrackMode,
        locale,
        reducedMotion: Boolean(prefersReducedMotion),
        includeAudio: true,
        signal: controller.signal,
        onProgress: (p) => setVideoExportProgress(p),
      });

      const slugPeriod = period === 'all' ? 'all-time' : String(period);
      const slugFormat = videoFormat === 'vertical' ? '9x16' : '16x9';
      triggerBlobDownload(
        blob,
        `replay-recap-${slugPeriod}-${slugFormat}.${extension}`
      );
      setVideoExportSuccess(true);
      window.setTimeout(() => setVideoExportSuccess(false), 3600);
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setExportError(copy.videoExportFailed);
      }
    } finally {
      videoExportAbortRef.current = null;
      setExportingVideo(false);
      setVideoExportProgress(0);
    }
  };

  const handleCancelVideoExport = () => {
    videoExportAbortRef.current?.abort();
  };

  const handleCopySummary = async () => {
    const text = formatRecapPlainText(recap, profileName, locale);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      }
      setCopiedSummary(true);
      window.setTimeout(() => setCopiedSummary(false), 2400);
    } catch {
      // Ignore clipboard permission errors cleanly
    }
  };

  const isCardDark = cardTheme === 'dark';

  const preferAnimeEpisodes =
    mediaScope === 'anime' && recap.episodesWatched > 0 && recap.totalHours < 10;
  const primaryMetricValue = preferAnimeEpisodes
    ? `${recap.episodesWatched.toLocaleString(locale)} ep`
    : recap.totalHours > 0
      ? `${recap.totalHours.toLocaleString(locale)} ${t.sidebar.hoursShort}`
      : recap.episodesWatched > 0
        ? `${recap.episodesWatched.toLocaleString(locale)} ep`
        : recap.totalTitles.toLocaleString(locale);

  const kpiCells = useMemo(() => {
    const second =
      recap.episodesWatched > 0
        ? {
            label: copy.episodes,
            value: recap.episodesWatched.toLocaleString(locale),
          }
        : {
            label: copy.sessionHours,
            value: `${recap.sessionHours.toLocaleString(locale)} ${t.sidebar.hoursShort}`,
          };

    return [
      {
        label: copy.completed,
        value: recap.completedCount.toLocaleString(locale),
      },
      second,
      {
        label: copy.activeDays,
        value: recap.activeDaysCount.toLocaleString(locale),
      },
      {
        label: copy.avgRating,
        value: recap.averageRating ? `${recap.averageRating} / 5` : '—',
      },
    ];
  }, [recap, copy, locale, t.sidebar.hoursShort]);

  const footerMeta = useMemo(() => {
    const parts: string[] = [];
    if (recap.topGenre) parts.push(`${copy.topGenre}: ${recap.topGenre.name}`);
    if (recap.topStudio) parts.push(`${copy.topStudio}: ${recap.topStudio.name}`);
    if (recap.topPlatform) {
      parts.push(`${copy.topPlatform}: ${recap.topPlatform.name}`);
    }
    return parts;
  }, [recap, copy]);

  const visibleTitles =
    cardFormat === 'poster'
      ? recap.topTitles.slice(0, 4)
      : recap.topTitles.slice(0, 3);

  const isFilmFullscreen = isFullscreen && studioMode === 'film';

  return (
    <AnimatePresence>
      {open && (
        <div
          ref={dialogHostRef}
          role="dialog"
          aria-modal="true"
          aria-label={copy.dialogTitle}
          data-testid="replay-recap-dialog"
          data-fullscreen={isFullscreen ? 'true' : 'false'}
          className={cn(
            'fixed inset-0 z-[92] flex justify-center',
            isFullscreen ? 'items-stretch p-0' : 'items-end sm:items-center sm:p-4'
          )}
        >
          {/* Dimmed backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0.08 : 0.16 }}
            onClick={() => (isFullscreen ? exitFullscreen() : onOpenChange(false))}
            className="fixed inset-0 bg-black/42 dark:bg-black/66 backdrop-blur-[6px]"
          />

          {/* macOS Sheet Surface (expands cleanly into edge-to-edge Fullscreen/Theater view) */}
          <motion.div
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 18, scale: 0.985 }
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 12, scale: 0.99 }
            }
            transition={{ duration: prefersReducedMotion ? 0.1 : 0.2, ease: APPLE_EASE }}
            className={cn(
              'relative z-10 flex w-full flex-col overflow-hidden',
              isFilmFullscreen
                ? cn(
                    'h-full max-h-none max-w-none rounded-none border-0 shadow-none',
                    isCardDark ? 'bg-[#0B0B0D]' : 'bg-[#ECECF0]'
                  )
                : isFullscreen
                  ? 'replay-tahoe-sheet h-full max-h-none max-w-none rounded-none'
                  : 'replay-tahoe-sheet max-h-[94dvh] sm:max-w-[min(1200px,95vw)] rounded-t-[26px] sm:rounded-[22px]'
            )}
          >
            {/* Top Sheet Header (hidden in Theater Film Fullscreen for pure cinema focus) */}
            {!isFilmFullscreen && (
            <div
              data-scrolled={scrollEdge.scrolledFromTop ? 'true' : 'false'}
              className="replay-sheet-chrome-top flex items-center justify-between gap-3 px-4 sm:px-6 py-3 shrink-0"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <ReplayLogo className="h-5 w-5 shrink-0 text-[var(--accent)]" />
                <h2 className="apple-display truncate text-[16px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                  {copy.dialogTitle}
                </h2>
                <span className="hidden md:inline text-[12.5px] text-[var(--text-tertiary)] tabular-nums">
                  {exportDims.width} × {exportDims.height}{' '}
                  {studioMode === 'film' ? 'HD' : 'PNG'}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {/* Primary Studio Mode Switcher: Film vs Static Card */}
                <div
                  role="tablist"
                  aria-label="Recap studio mode"
                  className="inline-flex items-center rounded-[10px] bg-[var(--bg-subtle)] ring-1 ring-inset ring-[var(--border-hairline)] p-0.5"
                >
                  <button
                    type="button"
                    role="tab"
                    data-testid="recap-mode-film"
                    aria-selected={studioMode === 'film'}
                    onClick={() => setStudioMode('film')}
                    className={cn(
                      'inline-flex h-7 items-center gap-1.5 rounded-[8px] px-2.5 text-[12px] font-medium whitespace-nowrap transition-[background-color,color,box-shadow] duration-150 cursor-pointer',
                      studioMode === 'film'
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.14)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    )}
                  >
                    <Film className="h-3.5 w-3.5" strokeWidth={2} />
                    <span>{copy.filmMode}</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    data-testid="recap-mode-static"
                    aria-selected={studioMode === 'static'}
                    onClick={() => setStudioMode('static')}
                    className={cn(
                      'inline-flex h-7 items-center gap-1.5 rounded-[8px] px-2.5 text-[12px] font-medium whitespace-nowrap transition-[background-color,color,box-shadow] duration-150 cursor-pointer',
                      studioMode === 'static'
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.14)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    )}
                  >
                    <ImageIcon className="h-3.5 w-3.5" strokeWidth={2} />
                    <span>{copy.staticMode}</span>
                  </button>
                </div>

                <button
                  type="button"
                  data-testid="recap-fullscreen-button"
                  onClick={toggleFullscreen}
                  aria-label={isFullscreen ? copy.exitFullscreen : copy.enterFullscreen}
                  title={isFullscreen ? copy.exitFullscreen : copy.enterFullscreen}
                  aria-pressed={isFullscreen}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer"
                >
                  {isFullscreen ? (
                    <Minimize2 className="h-4 w-4" strokeWidth={2} />
                  ) : (
                    <Maximize2 className="h-4 w-4" strokeWidth={2} />
                  )}
                </button>

                <button
                  type="button"
                  data-testid="recap-close-button"
                  onClick={() => onOpenChange(false)}
                  aria-label={copy.close}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer"
                >
                  <X className="h-4 w-4" strokeWidth={2} />
                </button>
              </div>
            </div>
            )}

            {/* Studio Control Bar (Period + Media + Format + Finish) */}
            {!isFilmFullscreen && (
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 px-4 sm:px-6 py-2.5 shrink-0">
              <div className="flex flex-wrap items-center gap-2">
                {/* Period Switcher */}
                <div
                  role="group"
                  aria-label="Recap period"
                  className="inline-flex items-center rounded-[10px] bg-[var(--bg-subtle)]/90 ring-1 ring-inset ring-[var(--border-hairline)] p-0.5"
                >
                  {recap.availableYears.slice(0, 4).map((yr) => {
                    const active = period === yr;
                    return (
                      <button
                        key={yr}
                        type="button"
                        data-testid={`recap-period-${yr}`}
                        aria-pressed={active}
                        onClick={() => setPeriod(yr)}
                        className={cn(
                          'h-7 rounded-[8px] px-2.5 text-[12px] font-medium tabular-nums whitespace-nowrap transition-[background-color,color,box-shadow] duration-150 cursor-pointer',
                          active
                            ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.14)]'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        )}
                      >
                        {yr}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    data-testid="recap-period-all"
                    aria-pressed={period === 'all'}
                    onClick={() => setPeriod('all')}
                    className={cn(
                      'h-7 rounded-[8px] px-2.5 text-[12px] font-medium whitespace-nowrap transition-[background-color,color,box-shadow] duration-150 cursor-pointer',
                      period === 'all'
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.14)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    )}
                  >
                    {copy.allTime}
                  </button>
                </div>

                {/* Media Scope */}
                <div
                  role="group"
                  aria-label="Media scope"
                  className="inline-flex items-center rounded-[10px] bg-[var(--bg-subtle)]/90 ring-1 ring-inset ring-[var(--border-hairline)] p-0.5"
                >
                  {(
                    [
                      { id: 'all', label: copy.allMedia },
                      { id: 'game', label: copy.games },
                      { id: 'anime', label: copy.anime },
                    ] as const
                  ).map((item) => {
                    const active = mediaScope === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-testid={`recap-media-${item.id}`}
                        aria-pressed={active}
                        onClick={() => setMediaScope(item.id)}
                        className={cn(
                          'h-7 rounded-[8px] px-2.5 text-[12px] font-medium whitespace-nowrap transition-[background-color,color,box-shadow] duration-150 cursor-pointer',
                          active
                            ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.14)]'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        )}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>

                {/* Variable Recap Length (adaptive presets + full period count) */}
                {studioMode === 'film' && totalCandidateCount > 0 && (
                  <div
                    role="group"
                    aria-label="Recap highlight count"
                    className="inline-flex items-center rounded-[10px] bg-[var(--bg-subtle)]/90 ring-1 ring-inset ring-[var(--border-hairline)] p-0.5"
                  >
                    {lengthOptions.map((opt) => {
                      const active = effectiveHighlightLimit === opt;
                      const isAll = opt === 'all';
                      const label = isAll
                        ? locale === 'en'
                          ? `All (${totalCandidateCount})`
                          : locale === 'ja'
                            ? `全${totalCandidateCount}作`
                            : `Todos (${totalCandidateCount})`
                        : String(opt);
                      return (
                        <button
                          key={String(opt)}
                          type="button"
                          data-testid={`recap-length-${opt}`}
                          aria-pressed={active}
                          onClick={() => setHighlightLimit(opt)}
                          className={cn(
                            'h-7 rounded-[8px] px-2.5 text-[12px] font-medium tabular-nums whitespace-nowrap transition-[background-color,color,box-shadow] duration-150 cursor-pointer',
                            active
                              ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.14)]'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          )}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Format & Surface Theme Toggles */}
              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="group"
                  aria-label="Export aspect ratio"
                  className="inline-flex items-center rounded-[10px] bg-[var(--bg-subtle)]/90 ring-1 ring-inset ring-[var(--border-hairline)] p-0.5"
                >
                  <button
                    type="button"
                    data-testid="recap-format-landscape"
                    aria-pressed={cardFormat === 'landscape'}
                    onClick={() => setCardFormat('landscape')}
                    className={cn(
                      'inline-flex h-7 items-center gap-1.5 rounded-[8px] px-2.5 text-[12px] font-medium whitespace-nowrap transition-[background-color,color,box-shadow] duration-150 cursor-pointer',
                      cardFormat === 'landscape'
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.14)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    )}
                  >
                    <Monitor className="h-3.5 w-3.5" strokeWidth={2} />
                    <span>{copy.landscapeLabel}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="recap-format-poster"
                    aria-pressed={cardFormat === 'poster'}
                    onClick={() => setCardFormat('poster')}
                    className={cn(
                      'inline-flex h-7 items-center gap-1.5 rounded-[8px] px-2.5 text-[12px] font-medium whitespace-nowrap transition-[background-color,color,box-shadow] duration-150 cursor-pointer',
                      cardFormat === 'poster'
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.14)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    )}
                  >
                    <Smartphone className="h-3.5 w-3.5" strokeWidth={2} />
                    <span>
                      {studioMode === 'film'
                        ? copy.verticalVideoLabel
                        : copy.posterLabel}
                    </span>
                  </button>
                </div>

                <div
                  role="group"
                  aria-label="Card surface finish"
                  className="inline-flex items-center rounded-[10px] bg-[var(--bg-subtle)]/90 ring-1 ring-inset ring-[var(--border-hairline)] p-0.5"
                >
                  <button
                    type="button"
                    data-testid="recap-theme-dark"
                    aria-pressed={cardTheme === 'dark'}
                    onClick={() => setCardTheme('dark')}
                    className={cn(
                      'inline-flex h-7 items-center gap-1 rounded-[8px] px-2.5 text-[12px] font-medium whitespace-nowrap transition-[background-color,color,box-shadow] duration-150 cursor-pointer',
                      cardTheme === 'dark'
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.14)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    )}
                  >
                    <Moon className="h-3.5 w-3.5" strokeWidth={2} />
                    <span>{copy.darkFinish}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="recap-theme-light"
                    aria-pressed={cardTheme === 'light'}
                    onClick={() => setCardTheme('light')}
                    className={cn(
                      'inline-flex h-7 items-center gap-1 rounded-[8px] px-2.5 text-[12px] font-medium whitespace-nowrap transition-[background-color,color,box-shadow] duration-150 cursor-pointer',
                      cardTheme === 'light'
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.14)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    )}
                  >
                    <Sun className="h-3.5 w-3.5" strokeWidth={2} />
                    <span>{copy.lightFinish}</span>
                  </button>
                </div>
              </div>
            </div>
            )}

            {/* Live Editorial Preview Stage (Film Player OR Static Card) */}
            <div
              ref={stageRef}
              onScroll={syncStageScrollEdge}
              className={cn(
                'flex-1 flex justify-center',
                isFilmFullscreen
                  ? 'overflow-hidden items-center p-3 sm:p-5 bg-transparent'
                  : 'overflow-y-auto px-4 sm:px-6 py-4 sm:py-5 items-start bg-[var(--bg-inset)]'
              )}
            >
              {studioMode === 'film' ? (
                <RecapFilmStage
                  timeline={timeline}
                  assetsByItemId={assetsByItemId}
                  loadedMedia={loadedMedia}
                  mediaLoading={mediaLoading}
                  videoFormat={videoFormat}
                  cardTheme={cardTheme}
                  soundtrackMode={soundtrackMode}
                  onSoundtrackModeChange={setSoundtrackMode}
                  locale={locale}
                  reducedMotion={Boolean(prefersReducedMotion)}
                  isExportingVideo={exportingVideo}
                  exportProgress={videoExportProgress}
                  isFullscreen={isFullscreen}
                  onToggleFullscreen={toggleFullscreen}
                  onToggleCardTheme={() =>
                    setCardTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
                  }
                  onSwitchToStaticCard={() => {
                    exitFullscreen();
                    setStudioMode('static');
                  }}
                />
              ) : (
              <motion.div
                key={`static-${String(period)}-${mediaScope}-${cardFormat}`}
                initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 12, scale: 0.99 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: prefersReducedMotion ? 0.01 : 0.28, ease: APPLE_EASE }}
                data-testid="recap-preview-card"
                data-format={cardFormat}
                data-card-theme={cardTheme}
                className={cn(
                  'w-full rounded-[22px] border transition-[background-color,border-color,color,max-width] duration-200 shadow-[0_20px_54px_rgba(0,0,0,0.18)] dark:shadow-[0_24px_60px_rgba(0,0,0,0.48)]',
                  cardFormat === 'poster'
                    ? isFullscreen
                      ? 'max-w-[580px] p-5 sm:p-6 my-auto'
                      : 'max-w-[520px] p-4 sm:p-5'
                    : isFullscreen
                      ? 'max-w-[1120px] p-6 sm:p-8 my-auto'
                      : 'max-w-[1000px] p-5 sm:p-7',
                  isCardDark
                    ? 'border-white/[0.11] bg-[#1C1C1F] text-[#F5F5F7]'
                    : 'border-black/[0.09] bg-white text-[#1D1D1F]'
                )}
              >
                {/* Card Header */}
                <div
                  className={cn(
                    'flex items-center justify-between gap-3 pb-4 border-b',
                    isCardDark ? 'border-white/[0.1]' : 'border-black/[0.08]'
                  )}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        'inline-flex h-6 w-6 items-center justify-center rounded-[7px]',
                        isCardDark ? 'bg-[#0A84FF]' : 'bg-[#007AFF]'
                      )}
                    >
                      <svg
                        viewBox="0 0 12 12"
                        className="h-3 w-3 fill-white"
                        aria-hidden="true"
                      >
                        <path d="M3 2.2L9.8 6L3 9.8V2.2Z" />
                      </svg>
                    </span>
                    <span className="text-[13px] font-bold tracking-[0.02em]">
                      REPLAY
                    </span>
                  </div>
                  <span
                    className={cn(
                      'truncate text-[12.5px] font-medium tabular-nums',
                      isCardDark ? 'text-[#A1A1A6]' : 'text-[#6E6E73]'
                    )}
                  >
                    {profileName} · {recap.periodLabel}
                  </span>
                </div>

                {/* Card Body: Responsive Widescreen vs Poster composition */}
                <div
                  className={cn(
                    cardFormat === 'landscape'
                      ? 'pt-5 gap-6 grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] items-start'
                      : 'pt-4 space-y-4'
                  )}
                >
                  {/* Primary Hero Metric + KPI Grid */}
                  <div className={cn('min-w-0', cardFormat === 'poster' ? 'space-y-3.5' : 'space-y-5')}>
                    <div className="space-y-1">
                      <p
                        className={cn(
                          'text-[12px] font-semibold',
                          isCardDark ? 'text-[#0A84FF]' : 'text-[#007AFF]'
                        )}
                      >
                        {recap.periodLabel}
                      </p>
                      <p
                        data-testid="recap-hero-metric"
                        className={cn(
                          'apple-display font-bold leading-[1.02] tracking-[-0.035em] tabular-nums',
                          cardFormat === 'poster'
                            ? 'text-[38px] sm:text-[44px]'
                            : 'text-[44px] sm:text-[54px]'
                        )}
                      >
                        {primaryMetricValue}
                      </p>
                      <p
                        className={cn(
                          'text-[13.5px] leading-relaxed text-balance',
                          isCardDark ? 'text-[#A1A1A6]' : 'text-[#6E6E73]'
                        )}
                      >
                        {recap.signatureLine}
                      </p>
                    </div>

                    {/* KPI Grid */}
                    <div
                      className={cn(
                        'grid gap-2.5',
                        cardFormat === 'poster' ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2'
                      )}
                    >
                      {kpiCells.map((kpi, idx) => (
                        <motion.div
                          key={kpi.label}
                          initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{
                            duration: prefersReducedMotion ? 0.01 : 0.24,
                            delay: prefersReducedMotion ? 0 : 0.04 + idx * 0.04,
                            ease: APPLE_EASE,
                          }}
                          className={cn(
                            'rounded-[14px] px-3.5 py-3',
                            isCardDark ? 'bg-[#242428]' : 'bg-[#F5F5F7]'
                          )}
                        >
                          <p
                            className={cn(
                              'text-[11px] font-medium truncate',
                              isCardDark ? 'text-[#A1A1A6]' : 'text-[#6E6E73]'
                            )}
                          >
                            {kpi.label}
                          </p>
                          <p className="mt-1 apple-display text-[20px] font-bold leading-none tabular-nums">
                            {kpi.value}
                          </p>
                        </motion.div>
                      ))}
                    </div>

                    {/* Unboxed Persona & Genre DNA Strip */}
                    {(timeline.persona.title || timeline.genreShares.length > 0) && (
                      <div
                        data-testid="recap-static-persona"
                        className={cn(
                          'pt-3.5 border-t space-y-2',
                          isCardDark ? 'border-white/[0.1]' : 'border-black/[0.08]'
                        )}
                      >
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <span
                            className={cn(
                              'text-[11px] font-semibold',
                              isCardDark ? 'text-[#A1A1A6]' : 'text-[#6E6E73]'
                            )}
                          >
                            {copy.personaLabel}
                          </span>
                          <span
                            className={cn(
                              'text-[13.5px] font-bold tracking-[-0.01em]',
                              isCardDark ? 'text-[#0A84FF]' : 'text-[#007AFF]'
                            )}
                          >
                            {timeline.persona.title}
                          </span>
                        </div>
                        {timeline.genreShares.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="flex h-1.5 w-full items-center gap-1 overflow-hidden">
                              {timeline.genreShares.slice(0, 4).map((g, idx) => {
                                const segBg = isCardDark
                                  ? [
                                      'bg-[#0A84FF]',
                                      'bg-[#0A84FF]/55',
                                      'bg-white/35',
                                      'bg-white/18',
                                    ][idx] ?? 'bg-white/18'
                                  : [
                                      'bg-[#007AFF]',
                                      'bg-[#007AFF]/52',
                                      'bg-black/32',
                                      'bg-black/15',
                                    ][idx] ?? 'bg-black/15';
                                return (
                                  <motion.span
                                    key={g.name}
                                    initial={prefersReducedMotion ? false : { scaleX: 0 }}
                                    animate={{ scaleX: 1 }}
                                    transition={{
                                      duration: prefersReducedMotion ? 0.01 : 0.42,
                                      delay: prefersReducedMotion ? 0 : 0.12 + idx * 0.05,
                                      ease: APPLE_EASE,
                                    }}
                                    style={{ width: `${g.percent}%` }}
                                    className={cn('h-full origin-left rounded-full', segBg)}
                                  />
                                );
                              })}
                            </div>
                            <p
                              className={cn(
                                'truncate text-[11px] font-medium tabular-nums',
                                isCardDark ? 'text-[#A1A1A6]' : 'text-[#6E6E73]'
                              )}
                            >
                              {timeline.genreShares
                                .slice(0, 4)
                                .map((g) => `${g.name} ${g.percent}%`)
                                .join(' · ')}
                            </p>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Standout Titles + 12-Month Rhythm */}
                  <div className="space-y-5 min-w-0">
                    <div className="space-y-2.5">
                      <p
                        className={cn(
                          'text-[12px] font-semibold',
                          isCardDark ? 'text-[#A1A1A6]' : 'text-[#6E6E73]'
                        )}
                      >
                        {copy.topTitles}
                      </p>

                      {visibleTitles.length === 0 ? (
                        <div
                          className={cn(
                            'rounded-[14px] px-4 py-5 text-[12.5px]',
                            isCardDark
                              ? 'bg-[#242428] text-[#A1A1A6]'
                              : 'bg-[#F5F5F7] text-[#6E6E73]'
                          )}
                        >
                          {copy.noTitlesYet}
                        </div>
                      ) : (
                        <div
                          className={cn(
                            'grid gap-3',
                            cardFormat === 'poster'
                              ? 'grid-cols-4'
                              : 'grid-cols-3'
                          )}
                        >
                          {visibleTitles.map((item, idx) => (
                            <motion.div
                              key={item.id}
                              initial={prefersReducedMotion ? false : { opacity: 0, y: 12, scale: 0.97 }}
                              animate={{ opacity: 1, y: 0, scale: 1 }}
                              transition={{
                                duration: prefersReducedMotion ? 0.01 : 0.3,
                                delay: prefersReducedMotion ? 0 : 0.08 + idx * 0.055,
                                ease: APPLE_EASE,
                              }}
                              className="group min-w-0 space-y-1.5"
                            >
                              <div
                                className={cn(
                                  'aspect-[2/3] w-full overflow-hidden rounded-[10px] ring-1 ring-inset transition-transform duration-200 group-hover:-translate-y-0.5',
                                  isCardDark
                                    ? 'bg-[#242428] ring-white/[0.12]'
                                    : 'bg-[#EFEFF4] ring-black/[0.08]'
                                )}
                              >
                                <GameCover
                                  coverUrl={item.coverUrl}
                                  title={item.title}
                                  developer={item.developer}
                                  releaseYear={item.releaseYear}
                                  accentTone={item.accentTone}
                                  compact
                                  className="h-full w-full rounded-[10px]"
                                />
                              </div>
                              <p className="truncate text-[11.5px] font-semibold leading-tight">
                                {item.title}
                              </p>
                              <p
                                className={cn(
                                  'truncate text-[10.5px] tabular-nums',
                                  isCardDark ? 'text-[#A1A1A6]' : 'text-[#6E6E73]'
                                )}
                              >
                                {item.metricLabel}
                              </p>
                            </motion.div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* 12-Month Rhythm Mini-Bars */}
                    <div className="space-y-1.5">
                      <p
                        className={cn(
                          'text-[12px] font-semibold',
                          isCardDark ? 'text-[#A1A1A6]' : 'text-[#6E6E73]'
                        )}
                      >
                        {copy.monthlyRhythm}
                      </p>
                      <div
                        className={cn(
                          'grid grid-cols-12 gap-1.5 items-end pt-1',
                          cardFormat === 'poster' ? 'h-[48px]' : 'h-[64px]'
                        )}
                      >
                        {recap.monthlyActivity.map((bucket, idx) => {
                          const pct =
                            recap.maxMonthlyScore > 0 && bucket.score > 0
                              ? Math.max(
                                  16,
                                  Math.round(
                                    (bucket.score / recap.maxMonthlyScore) * 100
                                  )
                                )
                              : 9;
                          return (
                            <div
                              key={bucket.monthIndex}
                              className="flex h-full flex-col items-center justify-end gap-1"
                            >
                              <div className="flex w-full flex-1 items-end justify-center">
                                <motion.span
                                  initial={prefersReducedMotion ? false : { scaleY: 0 }}
                                  animate={{ scaleY: 1 }}
                                  transition={{
                                    duration: prefersReducedMotion ? 0.01 : 0.42,
                                    delay: prefersReducedMotion ? 0 : 0.1 + idx * 0.025,
                                    ease: APPLE_EASE,
                                  }}
                                  style={{ height: `${pct}%` }}
                                  className={cn(
                                    'w-full max-w-[14px] origin-bottom rounded-full',
                                    bucket.score > 0
                                      ? isCardDark
                                        ? 'bg-[#0A84FF]'
                                        : 'bg-[#007AFF]'
                                      : isCardDark
                                        ? 'bg-white/[0.12]'
                                        : 'bg-black/[0.09]'
                                  )}
                                />
                              </div>
                              <span
                                className={cn(
                                  'text-[9.5px] font-medium tabular-nums',
                                  isCardDark ? 'text-[#6E6E73]' : 'text-[#86868B]'
                                )}
                              >
                                {monthInitials[idx]}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Card Identity Footer (clean unboxed metadata separated by ·) */}
                <div
                  className={cn(
                    'mt-5 pt-3.5 border-t flex flex-wrap items-center justify-between gap-2 text-[11.5px]',
                    isCardDark
                      ? 'border-white/[0.1] text-[#A1A1A6]'
                      : 'border-black/[0.08] text-[#6E6E73]'
                  )}
                >
                  <p className="truncate">
                    {footerMeta.length > 0 ? footerMeta.join(' · ') : 'REPLAY'}
                  </p>
                  <span
                    className={cn(
                      'font-semibold tracking-[0.02em] shrink-0',
                      isCardDark ? 'text-[#6E6E73]' : 'text-[#86868B]'
                    )}
                  >
                    REPLAY
                  </span>
                </div>
              </motion.div>
              )}
            </div>

            {/* Bottom Action Footer */}
            {!isFilmFullscreen && (
            <div
              data-scrolled={scrollEdge.hasMoreBelow ? 'true' : 'false'}
              className="replay-sheet-chrome-bottom flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3.5 shrink-0"
            >
              <div className="min-h-[20px] text-[12.5px]">
                {exportError ? (
                  <span className="text-red-500 font-medium">{exportError}</span>
                ) : videoExportSuccess ? (
                  <span
                    data-testid="recap-video-export-success"
                    className="inline-flex items-center gap-1.5 font-medium text-[var(--accent)]"
                  >
                    <Check className="h-3.5 w-3.5" strokeWidth={2.2} />
                    <span>{copy.exportedVideo}</span>
                  </span>
                ) : exportSuccess ? (
                  <span
                    data-testid="recap-export-success"
                    className="inline-flex items-center gap-1.5 font-medium text-[var(--accent)]"
                  >
                    <Check className="h-3.5 w-3.5" strokeWidth={2.2} />
                    <span>{copy.exported}</span>
                  </span>
                ) : copiedSummary ? (
                  <span
                    data-testid="recap-copy-success"
                    className="inline-flex items-center gap-1.5 font-medium text-[var(--accent)]"
                  >
                    <Check className="h-3.5 w-3.5" strokeWidth={2.2} />
                    <span>{copy.copied}</span>
                  </span>
                ) : studioMode === 'film' ? (
                  <span className="text-[var(--text-tertiary)] tabular-nums">
                    {exportDims.width} × {exportDims.height} · {exportDims.fps} fps
                    {loadedMedia.audioBuffersByUrl.size > 0
                      ? ` · ${loadedMedia.audioBuffersByUrl.size} OP/ED`
                      : ''}
                  </span>
                ) : (
                  <span className="text-[var(--text-tertiary)] tabular-nums">
                    {exportDims.width} × {exportDims.height} px · PNG
                  </span>
                )}
              </div>

              {studioMode === 'film' ? (
                <div className="flex items-center gap-2.5">
                  {exportingVideo ? (
                    <button
                      type="button"
                      data-testid="recap-cancel-video-button"
                      onClick={handleCancelVideoExport}
                      className="inline-flex h-9.5 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-4 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <span>{copy.cancelExport}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      data-testid="recap-footer-static-button"
                      onClick={() => setStudioMode('static')}
                      className="inline-flex h-9.5 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-4 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] active:scale-[0.98] transition-[background-color,transform] duration-150 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    >
                      <ImageIcon className="h-3.5 w-3.5 text-[var(--text-secondary)]" strokeWidth={2} />
                      <span>{copy.viewStaticCard}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid="recap-export-video-button"
                    disabled={exportingVideo}
                    onClick={() => void handleExportVideo()}
                    className="replay-primary-pill inline-flex h-9.5 items-center gap-2 rounded-full px-5 text-[13px] font-semibold active:scale-[0.98] disabled:opacity-60 transition-[background-color,transform] duration-150 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)]"
                  >
                    {exportingVideo ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Video className="h-4 w-4" strokeWidth={2} />
                    )}
                    <span>
                      {exportingVideo
                        ? `${copy.exportingVideo} ${Math.round(videoExportProgress * 100)}%`
                        : copy.exportVideo}
                    </span>
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    data-testid="recap-copy-summary-button"
                    onClick={() => void handleCopySummary()}
                    className="inline-flex h-9.5 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-4 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] active:scale-[0.98] transition-[background-color,transform] duration-150 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    {copiedSummary ? (
                      <Check className="h-3.5 w-3.5 text-[var(--accent)]" strokeWidth={2.2} />
                    ) : (
                      <Copy className="h-3.5 w-3.5 text-[var(--text-secondary)]" strokeWidth={2} />
                    )}
                    <span>{copiedSummary ? copy.copied : copy.copySummary}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="recap-export-png-button"
                    disabled={exporting}
                    onClick={() => void handleExportPng()}
                    className="replay-primary-pill inline-flex h-9.5 items-center gap-2 rounded-full px-5 text-[13px] font-semibold active:scale-[0.98] disabled:opacity-60 transition-[background-color,transform] duration-150 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)]"
                  >
                    {exporting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Download className="h-4 w-4" strokeWidth={2} />
                    )}
                    <span>{exporting ? copy.exporting : copy.exportPng}</span>
                  </button>
                </div>
              )}
            </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

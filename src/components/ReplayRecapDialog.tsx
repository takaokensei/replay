import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Check,
  Copy,
  Download,
  Loader2,
  Monitor,
  Moon,
  Smartphone,
  Sun,
  X,
} from 'lucide-react';
import { GameCover } from '@/src/components/GameCover';
import { ReplayLogo } from '@/src/components/ReplayLogo';
import type { GameItem } from '@/src/lib/games-logic';
import type { CompletionDateMap } from '@/src/lib/completion-dates';
import {
  buildReplayRecap,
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
import { useI18n } from '@/src/hooks/useI18n';
import type { ThemeMode } from '@/src/hooks/useTheme';
import { APPLE_EASE } from '@/src/lib/motion';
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

  const [period, setPeriod] = useState<RecapPeriod>(initialPeriod ?? currentYear);
  const [mediaScope, setMediaScope] = useState<RecapMediaScope>('all');
  const [cardFormat, setCardFormat] = useState<RecapCardFormat>('landscape');
  const [cardTheme, setCardTheme] = useState<RecapCardTheme>(
    appTheme === 'light' ? 'light' : 'dark'
  );
  const [exporting, setExporting] = useState(false);
  const [exportSuccess, setExportSuccess] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (initialPeriod !== undefined) {
      setPeriod(initialPeriod);
    }
    setCardTheme(appTheme === 'light' ? 'light' : 'dark');
    setExportSuccess(false);
    setExportError(null);
    setCopiedSummary(false);
  }, [open, initialPeriod, appTheme]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onOpenChange(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onOpenChange]);

  const recap = useMemo(
    () =>
      buildReplayRecap(allItems, {
        period,
        mediaScope,
        completionDates,
        locale,
        translateGenre,
      }),
    [allItems, period, mediaScope, completionDates, locale, translateGenre]
  );

  const exportDims = useMemo(
    () => getRecapExportDimensions(cardFormat),
    [cardFormat]
  );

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
        allTime: 'All-Time',
        allMedia: 'All',
        games: 'Games',
        anime: 'Anime',
        posterLabel: 'Poster 4:5',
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
        exportPng: 'Export HD PNG',
        exporting: 'Rendering HD PNG…',
        exported: 'HD PNG saved',
        copySummary: 'Copy summary',
        copied: 'Summary copied',
        exportFailed: 'Could not generate PNG image in this browser.',
        noTitlesYet: 'Log sessions or complete titles to showcase your top highlights here.',
      };
    }
    if (locale === 'ja') {
      return {
        dialogTitle: 'REPLAY Recap',
        close: 'REPLAY Recapを閉じる',
        allTime: '全期間',
        allMedia: 'すべて',
        games: 'ゲーム',
        anime: 'アニメ',
        posterLabel: 'ポスター 4:5',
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
        exportPng: '高画質PNGを保存',
        exporting: 'PNGを生成中…',
        exported: '高画質PNGを保存しました',
        copySummary: '要約をコピー',
        copied: 'コピーしました',
        exportFailed: 'PNG画像の生成に失敗しました。',
        noTitlesYet: 'セッションや完了作品を記録すると、ここにベスト作品が表示されます。',
      };
    }
    return {
      dialogTitle: 'REPLAY Recap',
      close: 'Fechar REPLAY Recap',
      allTime: 'Geral',
      allMedia: 'Todos',
      games: 'Jogos',
      anime: 'Animes',
      posterLabel: 'Poster 4:5',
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
      exportPng: 'Exportar PNG HD',
      exporting: 'Renderizando PNG HD…',
      exported: 'Imagem HD salva',
      copySummary: 'Copiar resumo',
      copied: 'Resumo copiado',
      exportFailed: 'Não foi possível gerar a imagem PNG neste navegador.',
      noTitlesYet: 'Registre sessões ou conclua títulos para destacar suas obras favoritas aqui.',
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

  const primaryMetricValue =
    recap.totalHours > 0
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

  return (
    <AnimatePresence>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={copy.dialogTitle}
          data-testid="replay-recap-dialog"
          className="fixed inset-0 z-[92] flex items-end sm:items-center justify-center sm:p-5"
        >
          {/* Dimmed backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0.08 : 0.16 }}
            onClick={() => onOpenChange(false)}
            className="fixed inset-0 bg-black/55 backdrop-blur-sm"
          />

          {/* macOS Sheet Surface */}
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
            className="relative z-10 flex max-h-[92dvh] w-full sm:max-w-[980px] flex-col overflow-hidden rounded-t-[26px] sm:rounded-[24px] border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-[0_32px_90px_rgba(0,0,0,0.42)]"
          >
            {/* Top Sheet Header */}
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 sm:px-6 py-3.5 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <ReplayLogo className="h-5 w-5 shrink-0 text-[var(--accent)]" />
                <h2 className="apple-display truncate text-[16px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                  {copy.dialogTitle}
                </h2>
                <span className="hidden sm:inline text-[12.5px] text-[var(--text-tertiary)] tabular-nums">
                  {exportDims.width} × {exportDims.height} PNG
                </span>
              </div>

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

            {/* Studio Control Bar (Period + Media + Format + Finish) */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-4 sm:px-6 py-2.5 shrink-0">
              <div className="flex flex-wrap items-center gap-2">
                {/* Period Switcher */}
                <div
                  role="group"
                  aria-label="Recap period"
                  className="inline-flex items-center rounded-[10px] bg-black/[0.06] dark:bg-white/[0.08] p-0.5"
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
                  className="inline-flex items-center rounded-[10px] bg-black/[0.06] dark:bg-white/[0.08] p-0.5"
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
              </div>

              {/* Format & Surface Theme Toggles */}
              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="group"
                  aria-label="Export aspect ratio"
                  className="inline-flex items-center rounded-[10px] bg-black/[0.06] dark:bg-white/[0.08] p-0.5"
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
                    <span>{copy.posterLabel}</span>
                  </button>
                </div>

                <div
                  role="group"
                  aria-label="Card surface finish"
                  className="inline-flex items-center rounded-[10px] bg-black/[0.06] dark:bg-white/[0.08] p-0.5"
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

            {/* Live Editorial Preview Stage */}
            <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 sm:py-5 flex items-start justify-center bg-[#EFEFF4] dark:bg-[#141416]">
              <div
                data-testid="recap-preview-card"
                data-format={cardFormat}
                data-card-theme={cardTheme}
                className={cn(
                  'w-full rounded-[22px] border transition-[background-color,border-color,color,max-width] duration-200 shadow-[0_20px_54px_rgba(0,0,0,0.18)] dark:shadow-[0_24px_60px_rgba(0,0,0,0.48)]',
                  cardFormat === 'poster'
                    ? 'max-w-[490px] p-4 sm:p-5'
                    : 'max-w-[880px] p-5 sm:p-7',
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
                      {kpiCells.map((kpi) => (
                        <div
                          key={kpi.label}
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
                        </div>
                      ))}
                    </div>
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
                          {visibleTitles.map((item) => (
                            <div key={item.id} className="min-w-0 space-y-1.5">
                              <div
                                className={cn(
                                  'aspect-[2/3] w-full overflow-hidden rounded-[10px] ring-1 ring-inset',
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
                            </div>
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
                                <span
                                  style={{ height: `${pct}%` }}
                                  className={cn(
                                    'w-full max-w-[14px] rounded-full',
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
              </div>
            </div>

            {/* Bottom Action Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 sm:px-6 py-3.5 shrink-0">
              <div className="min-h-[20px] text-[12.5px]">
                {exportError ? (
                  <span className="text-red-500 font-medium">{exportError}</span>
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
                ) : (
                  <span className="text-[var(--text-tertiary)] tabular-nums">
                    {exportDims.width} × {exportDims.height} px · PNG
                  </span>
                )}
              </div>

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
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

import { memo, useCallback, useMemo, useState } from 'react';
import { BarChart3, ChevronDown, PieChart as PieChartIcon } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useI18n } from '@/src/hooks/useI18n';
import type { GameItem } from '@/src/lib/games-logic';
import { APPLE_EASE } from '@/src/lib/motion';
import {
  computeDetailedGenreHours,
  computeNiceAxisMax,
  type DetailedGenreHoursDatum,
} from '@/src/lib/profile-genre-hours';
import { cn } from '@/src/lib/utils';

type ChartViewMode = 'bars' | 'donut';
type MetricMode = 'total' | 'average';

interface GenreHoursChartProps {
  allItems: GameItem[];
  onSelectGame?: (item: GameItem) => void;
}

interface CustomTooltipProps {
  datum: DetailedGenreHoursDatum | null;
  locale: string;
  hoursShort: string;
  gameSingular: string;
  gamePlural: string;
  completedWord: string;
  shareLabel: string;
  avgPerGameShort: string;
  topGamePrefix: string;
}

const NEUTRAL_SLICE_OPACITIES = [0.92, 0.56, 0.42, 0.32, 0.24, 0.18, 0.14];

function describeDonutArcPath(
  cx: number,
  cy: number,
  innerRadius: number,
  outerRadius: number,
  startAngleDeg: number,
  endAngleDeg: number
): string {
  const clampedEnd = Math.min(endAngleDeg, startAngleDeg + 359.6);
  const toRad = (deg: number) => ((deg - 90) * Math.PI) / 180;
  const startRad = toRad(startAngleDeg);
  const endRad = toRad(clampedEnd);
  const largeArc = clampedEnd - startAngleDeg > 180 ? 1 : 0;

  const x1 = cx + outerRadius * Math.cos(startRad);
  const y1 = cy + outerRadius * Math.sin(startRad);
  const x2 = cx + outerRadius * Math.cos(endRad);
  const y2 = cy + outerRadius * Math.sin(endRad);

  const x3 = cx + innerRadius * Math.cos(endRad);
  const y3 = cy + innerRadius * Math.sin(endRad);
  const x4 = cx + innerRadius * Math.cos(startRad);
  const y4 = cy + innerRadius * Math.sin(startRad);

  return [
    `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
    `A ${outerRadius} ${outerRadius} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
    `L ${x3.toFixed(2)} ${y3.toFixed(2)}`,
    `A ${innerRadius} ${innerRadius} 0 ${largeArc} 0 ${x4.toFixed(2)} ${y4.toFixed(2)}`,
    'Z',
  ].join(' ');
}

function GenreHoursTooltip({
  datum,
  locale,
  hoursShort,
  gameSingular,
  gamePlural,
  completedWord,
  shareLabel,
  avgPerGameShort,
  topGamePrefix,
}: CustomTooltipProps) {
  if (!datum) return null;

  const gamesText =
    datum.gameCount === 1
      ? `1 ${gameSingular}`
      : `${datum.gameCount} ${gamePlural}`;

  return (
    <div
      data-testid="genre-hours-tooltip"
      className="replay-glass-popover min-w-[206px] max-w-[260px] rounded-[14px] px-3.5 py-2.5 text-[12px] shadow-[0_14px_34px_rgba(0,0,0,0.22)]"
    >
      <p className="font-semibold text-[var(--text-primary)]">{datum.label}</p>
      <div className="mt-1.5 flex items-baseline justify-between gap-4 tabular-nums">
        <span className="text-[16px] font-bold tracking-[-0.02em] text-[var(--accent)]">
          {datum.hours.toLocaleString(locale)} {hoursShort}
        </span>
        <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
          {datum.sharePercent}% {shareLabel}
        </span>
      </div>
      <div className="mt-1.5 space-y-0.5 text-[11.5px] text-[var(--text-secondary)] tabular-nums">
        <p>
          {gamesText}
          {datum.completedCount > 0
            ? ` · ${datum.completedCount} ${completedWord}`
            : ''}
        </p>
        <p className="text-[var(--text-tertiary)]">
          {datum.averageHoursPerGame.toLocaleString(locale)} {hoursShort}{' '}
          {avgPerGameShort}
        </p>
        {datum.topGame && (
          <p className="truncate pt-0.5 text-[var(--text-secondary)]">
            {topGamePrefix}:{' '}
            <span className="font-medium text-[var(--text-primary)]">
              {datum.topGame.title}
            </span>
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * Apple Health / Screen Time–inspired native SVG playtime-by-genre analytics view.
 * Supports switching between Horizontal Bars and Donut Proportion views, total
 * vs average hours/game metrics, cross-highlighted tooltips, and an interactive
 * hairline-divided breakdown that expands into individual games.
 *
 * Strict palette discipline (AGENTS.md): Apple Blue (--accent) reserved for
 * leading/active selection, calibrated neutral slate/gray steps for all others.
 */
export const GenreHoursChart = memo(function GenreHoursChart({
  allItems,
  onSelectGame,
}: GenreHoursChartProps) {
  const { locale, t, translateGenre } = useI18n();
  const prefersReducedMotion = useReducedMotion() ?? false;
  const [viewMode, setViewMode] = useState<ChartViewMode>('bars');
  const [metricMode, setMetricMode] = useState<MetricMode>('total');
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const copy = useMemo(() => {
    if (locale === 'en') {
      return {
        title: 'Playtime by genre',
        otherLabel: 'Other',
        unknownLabel: 'Other',
        totalSuffix: 'total',
        genresUnit: 'genres',
        genreUnit: 'genre',
        avgPrefix: 'avg',
        avgPerGameShort: '/ game',
        barsTab: 'Bars',
        donutTab: 'Share',
        metricTotal: 'Total hours',
        metricAverage: 'Avg / game',
        gameSingular: 'game',
        gamePlural: 'games',
        completedWord: 'completed',
        shareLabel: 'of total',
        topGamePrefix: 'Most played',
        centerTotalLabel: 'Total logged',
        breakdownHeading: 'Detailed breakdown',
        emptyHint:
          'Log hours played on your games to see how your playtime distributes across genres.',
        chartAria: (total: string, top: string) =>
          `Playtime by game genre chart. ${total} total hours. Leading genre: ${top}.`,
      };
    }
    if (locale === 'ja') {
      return {
        title: 'ジャンル別プレイ時間',
        otherLabel: 'その他',
        unknownLabel: 'その他',
        totalSuffix: '合計',
        genresUnit: 'ジャンル',
        genreUnit: 'ジャンル',
        avgPrefix: '平均',
        avgPerGameShort: '/ 本',
        barsTab: '棒グラフ',
        donutTab: '割合',
        metricTotal: '合計時間',
        metricAverage: '平均 / 本',
        gameSingular: '本',
        gamePlural: '本',
        completedWord: 'クリア',
        shareLabel: '全体比',
        topGamePrefix: '最多プレイ',
        centerTotalLabel: '総プレイ時間',
        breakdownHeading: 'ジャンル詳細',
        emptyHint:
          'ゲームのプレイ時間を記録すると、ジャンルごとの内訳がここに表示されます。',
        chartAria: (total: string, top: string) =>
          `ジャンル別プレイ時間のグラフ。合計 ${total} 時間、最多ジャンルは ${top}。`,
      };
    }
    return {
      title: 'Tempo de jogo por gênero',
      otherLabel: 'Outros',
      unknownLabel: 'Outros',
      totalSuffix: 'no total',
      genresUnit: 'gêneros',
      genreUnit: 'gênero',
      avgPrefix: 'média',
      avgPerGameShort: '/ jogo',
      barsTab: 'Barras',
      donutTab: 'Proporção',
      metricTotal: 'Horas totais',
      metricAverage: 'Média / jogo',
      gameSingular: 'jogo',
      gamePlural: 'jogos',
      completedWord: 'concluídos',
      shareLabel: 'do total',
      topGamePrefix: 'Mais jogado',
      centerTotalLabel: 'Total jogado',
      breakdownHeading: 'Detalhamento por gênero',
      emptyHint:
        'Registre horas jogadas nos seus jogos para visualizar a distribuição detalhada do seu tempo por gênero.',
      chartAria: (total: string, top: string) =>
        `Gráfico de tempo de jogo por gênero. Total de ${total} horas. Gênero líder: ${top}.`,
    };
  }, [locale]);

  const summary = useMemo(
    () =>
      computeDetailedGenreHours(allItems, {
        maxCategories: 7,
        translateGenre,
        otherLabel: copy.otherLabel,
        unknownLabel: copy.unknownLabel,
      }),
    [allItems, translateGenre, copy.otherLabel, copy.unknownLabel]
  );

  const itemsById = useMemo(() => {
    const map = new Map<number, GameItem>();
    for (const item of allItems) {
      map.set(item.id, item);
    }
    return map;
  }, [allItems]);

  const chartData = useMemo(() => {
    if (metricMode === 'average' && viewMode === 'bars') {
      return [...summary.items].sort(
        (a, b) =>
          b.averageHoursPerGame - a.averageHoursPerGame ||
          b.hours - a.hours ||
          a.label.localeCompare(b.label)
      );
    }
    return summary.items;
  }, [summary.items, metricMode, viewMode]);

  const activeDataKey =
    metricMode === 'average' && viewMode === 'bars'
      ? 'averageHoursPerGame'
      : 'hours';

  const peakMetricValue = useMemo(() => {
    if (chartData.length === 0) return 0;
    return chartData.reduce((max, item) => {
      const val =
        activeDataKey === 'averageHoursPerGame'
          ? item.averageHoursPerGame
          : item.hours;
      return Math.max(max, val);
    }, 0);
  }, [chartData, activeDataKey]);

  const maxBarValue = useMemo(
    () => Math.max(1, computeNiceAxisMax(peakMetricValue)),
    [peakMetricValue]
  );

  const xAxisTicks = useMemo(
    () => [0, 0.25, 0.5, 0.75, 1].map((r) => Math.round(maxBarValue * r)),
    [maxBarValue]
  );

  const donutSegments = useMemo(() => {
    const total = summary.items.reduce((sum, item) => sum + item.hours, 0);
    if (total <= 0) return [];
    const padDeg = summary.items.length > 1 ? 2.4 : 0;
    let cursor = 0;
    return summary.items.map((entry, idx) => {
      const sweep = (entry.hours / total) * 360;
      const startDeg = cursor + padDeg / 2;
      const endDeg = Math.max(startDeg + 0.8, cursor + sweep - padDeg / 2);
      cursor += sweep;
      return {
        entry,
        idx,
        path: describeDonutArcPath(124, 124, 74, 106, startDeg, endDeg),
      };
    });
  }, [summary.items]);

  const itemsByGenreKey = useMemo(() => {
    const map = new Map<string, DetailedGenreHoursDatum>();
    for (const item of summary.items) {
      map.set(item.genreKey, item);
    }
    return map;
  }, [summary.items]);

  const focusedKey = hoveredKey ?? selectedKey;
  const focusedDatum =
    focusedKey !== null ? itemsByGenreKey.get(focusedKey) ?? null : null;
  const hoveredDatum =
    hoveredKey !== null ? itemsByGenreKey.get(hoveredKey) ?? null : null;

  const toggleGenreSelection = useCallback((genreKey: string) => {
    setSelectedKey((prev) => (prev === genreKey ? null : genreKey));
  }, []);

  return (
    <section
      aria-label={copy.title}
      data-testid="profile-genre-hours-section"
      className="scroll-mt-20 border-t border-[var(--border-hairline)] pt-10 space-y-6"
    >
      {/* Header + Compact Tahoe Controls */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h2 className="apple-display text-[20px] font-bold tracking-[-0.022em] text-[var(--text-primary)]">
              {copy.title}
            </h2>
            {summary.totalHours > 0 && (
              <span
                data-testid="genre-hours-total-summary"
                className="text-[13px] font-medium text-[var(--text-tertiary)] tabular-nums"
              >
                {summary.totalHours.toLocaleString(locale)}{' '}
                {t.sidebar.hoursShort} {copy.totalSuffix}
              </span>
            )}
          </div>

          {summary.totalHours > 0 && (
            <p className="text-[12.5px] text-[var(--text-secondary)] tabular-nums">
              <span>
                {summary.genreCount}{' '}
                {summary.genreCount === 1 ? copy.genreUnit : copy.genresUnit}
              </span>
              <span aria-hidden="true" className="mx-1.5 text-[var(--text-tertiary)]">
                ·
              </span>
              <span>
                {summary.totalGamesWithHours}{' '}
                {summary.totalGamesWithHours === 1
                  ? copy.gameSingular
                  : copy.gamePlural}
              </span>
              <span aria-hidden="true" className="mx-1.5 text-[var(--text-tertiary)]">
                ·
              </span>
              <span>
                {copy.avgPrefix}{' '}
                <strong className="font-semibold text-[var(--text-primary)]">
                  {summary.averageHoursPerGame.toLocaleString(locale)}{' '}
                  {t.sidebar.hoursShort}
                </strong>{' '}
                {copy.avgPerGameShort}
              </span>
            </p>
          )}
        </div>

        {summary.items.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {viewMode === 'bars' && (
              <div
                role="group"
                aria-label={copy.metricTotal}
                className="inline-flex items-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 p-0.5"
              >
                <button
                  type="button"
                  data-testid="genre-metric-total"
                  aria-pressed={metricMode === 'total'}
                  onClick={() => setMetricMode('total')}
                  className={cn(
                    'h-7 rounded-full px-2.5 text-[12px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                    metricMode === 'total'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  )}
                >
                  {copy.metricTotal}
                </button>
                <button
                  type="button"
                  data-testid="genre-metric-average"
                  aria-pressed={metricMode === 'average'}
                  onClick={() => setMetricMode('average')}
                  className={cn(
                    'h-7 rounded-full px-2.5 text-[12px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                    metricMode === 'average'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  )}
                >
                  {copy.metricAverage}
                </button>
              </div>
            )}

            <div
              role="group"
              aria-label={copy.title}
              className="inline-flex items-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 p-0.5"
            >
              <button
                type="button"
                data-testid="genre-view-bars"
                aria-pressed={viewMode === 'bars'}
                onClick={() => setViewMode('bars')}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                  viewMode === 'bars'
                    ? 'bg-[var(--accent)] text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                )}
              >
                <BarChart3 className="h-3.5 w-3.5" strokeWidth={2} />
                <span>{copy.barsTab}</span>
              </button>
              <button
                type="button"
                data-testid="genre-view-donut"
                aria-pressed={viewMode === 'donut'}
                onClick={() => setViewMode('donut')}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                  viewMode === 'donut'
                    ? 'bg-[var(--accent)] text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                )}
              >
                <PieChartIcon className="h-3.5 w-3.5" strokeWidth={2} />
                <span>{copy.donutTab}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {summary.items.length === 0 ? (
        <p
          data-testid="genre-hours-empty"
          className="py-2 text-[13.5px] leading-relaxed text-[var(--text-secondary)]"
        >
          {copy.emptyHint}
        </p>
      ) : (
        <div
          className={cn(
            viewMode === 'donut'
              ? 'grid grid-cols-1 md:grid-cols-[260px_minmax(0,1fr)] gap-8 items-start'
              : 'space-y-6'
          )}
        >
          {/* Native SVG Visualization Surface */}
          {viewMode === 'bars' ? (
            <div
              role="group"
              aria-label={copy.chartAria(
                summary.totalHours.toLocaleString(locale),
                summary.topGenre?.label ?? ''
              )}
              data-testid="genre-hours-chart"
              className="relative w-full select-none"
              onMouseLeave={() => setHoveredKey(null)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && hoveredKey !== null) {
                  e.stopPropagation();
                  setHoveredKey(null);
                }
              }}
            >
              <div className="relative space-y-2">
                {/* Vertical Dashed Gridlines */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-[128px] right-[68px] flex justify-between"
                >
                  {xAxisTicks.map((tick, idx) => (
                    <div
                      key={`vgrid-${tick}-${idx}`}
                      className="h-full border-l border-dashed border-[var(--border-hairline)]"
                    />
                  ))}
                </div>

                {chartData.map((entry, idx) => {
                  const metricValue =
                    activeDataKey === 'averageHoursPerGame'
                      ? entry.averageHoursPerGame
                      : entry.hours;
                  const widthPct = Math.max(
                    metricValue > 0 ? 2 : 0,
                    Math.min(100, (metricValue / maxBarValue) * 100)
                  );
                  const isHighlighted =
                    focusedKey !== null
                      ? focusedKey === entry.genreKey
                      : idx === 0;
                  const isDimmed =
                    focusedKey !== null && focusedKey !== entry.genreKey;

                  return (
                    <button
                      key={entry.genreKey}
                      type="button"
                      aria-pressed={selectedKey === entry.genreKey}
                      onMouseEnter={() => setHoveredKey(entry.genreKey)}
                      onFocus={() => setHoveredKey(entry.genreKey)}
                      onBlur={() =>
                        setHoveredKey((prev) =>
                          prev === entry.genreKey ? null : prev
                        )
                      }
                      onClick={() => toggleGenreSelection(entry.genreKey)}
                      className="group relative z-10 flex h-9 w-full items-center rounded-lg px-1 text-left transition-colors hover:bg-[var(--bg-subtle)]/65 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    >
                      <span className="w-[122px] shrink-0 truncate pr-3 text-right text-[13px] font-medium text-[var(--text-primary)]">
                        {entry.label}
                      </span>
                      <div className="relative flex min-w-0 flex-1 items-center">
                        <div
                          className={cn(
                            'h-6 rounded-r-[7px]',
                            prefersReducedMotion
                              ? 'transition-none'
                              : 'transition-[width,background-color,opacity] duration-200'
                          )}
                          style={{
                            width: `${widthPct}%`,
                            backgroundColor: isHighlighted
                              ? 'var(--accent)'
                              : 'var(--text-secondary)',
                            opacity: isHighlighted
                              ? 0.94
                              : isDimmed
                                ? 0.2
                                : 0.38,
                          }}
                        />
                      </div>
                      <span className="w-[64px] shrink-0 pl-2.5 text-right text-[12px] font-medium text-[var(--text-secondary)] tabular-nums">
                        {metricValue.toLocaleString(locale)}{' '}
                        {t.sidebar.hoursShort}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* X-Axis Ticks */}
              <div
                aria-hidden="true"
                className="mt-2 ml-[128px] mr-[68px] flex justify-between text-[11.5px] text-[var(--text-tertiary)] tabular-nums"
              >
                {xAxisTicks.map((tick, idx) => (
                  <span key={`xtick-${tick}-${idx}`}>
                    {tick === 0 ? '0' : `${tick}${t.sidebar.hoursShort}`}
                  </span>
                ))}
              </div>

              {hoveredDatum && (
                <div className="pointer-events-none absolute right-2 top-1 z-20">
                  <GenreHoursTooltip
                    datum={hoveredDatum}
                    locale={locale}
                    hoursShort={t.sidebar.hoursShort}
                    gameSingular={copy.gameSingular}
                    gamePlural={copy.gamePlural}
                    completedWord={copy.completedWord}
                    shareLabel={copy.shareLabel}
                    avgPerGameShort={copy.avgPerGameShort}
                    topGamePrefix={copy.topGamePrefix}
                  />
                </div>
              )}
            </div>
          ) : (
            <div
              role="group"
              aria-label={copy.chartAria(
                summary.totalHours.toLocaleString(locale),
                summary.topGenre?.label ?? ''
              )}
              data-testid="genre-hours-donut-chart"
              className="relative mx-auto h-[248px] w-full max-w-[260px] select-none"
              onMouseLeave={() => setHoveredKey(null)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && hoveredKey !== null) {
                  e.stopPropagation();
                  setHoveredKey(null);
                }
              }}
            >
              <svg
                viewBox="0 0 248 248"
                className="h-full w-full overflow-visible"
              >
                {donutSegments.map(({ entry, idx, path }) => {
                  const isHighlighted =
                    focusedKey !== null
                      ? focusedKey === entry.genreKey
                      : idx === 0;
                  const isDimmed =
                    focusedKey !== null && focusedKey !== entry.genreKey;
                  const baseOpacity =
                    NEUTRAL_SLICE_OPACITIES[
                      Math.min(idx, NEUTRAL_SLICE_OPACITIES.length - 1)
                    ];
                  return (
                    <path
                      key={entry.genreKey}
                      d={path}
                      fill={
                        isHighlighted
                          ? 'var(--accent)'
                          : 'var(--text-secondary)'
                      }
                      fillOpacity={
                        isHighlighted
                          ? 0.96
                          : isDimmed
                            ? 0.16
                            : baseOpacity
                      }
                      className="cursor-pointer transition-[fill,fill-opacity] duration-150 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                      tabIndex={0}
                      role="button"
                      aria-pressed={selectedKey === entry.genreKey}
                      aria-label={`${entry.label}: ${entry.hours} ${t.sidebar.hoursShort} (${entry.sharePercent}%)`}
                      onMouseEnter={() => setHoveredKey(entry.genreKey)}
                      onFocus={() => setHoveredKey(entry.genreKey)}
                      onBlur={() =>
                        setHoveredKey((prev) =>
                          prev === entry.genreKey ? null : prev
                        )
                      }
                      onClick={() => toggleGenreSelection(entry.genreKey)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          toggleGenreSelection(entry.genreKey);
                        }
                      }}
                    />
                  );
                })}
              </svg>

              {/* Center Apple Health KPI Readout */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center"
              >
                <span className="apple-display text-[26px] font-bold leading-none tracking-[-0.03em] text-[var(--text-primary)] tabular-nums">
                  {focusedDatum
                    ? `${focusedDatum.sharePercent}%`
                    : `${summary.totalHours.toLocaleString(locale)}${t.sidebar.hoursShort}`}
                </span>
                <span className="mt-1.5 max-w-[120px] truncate text-[11.5px] font-medium text-[var(--text-secondary)]">
                  {focusedDatum ? focusedDatum.label : copy.centerTotalLabel}
                </span>
                {focusedDatum && (
                  <span className="mt-0.5 text-[11px] text-[var(--accent)] font-medium tabular-nums">
                    {focusedDatum.hours.toLocaleString(locale)}{' '}
                    {t.sidebar.hoursShort}
                  </span>
                )}
              </div>

              {hoveredDatum && (
                <div className="pointer-events-none absolute left-1/2 top-full z-20 mt-2 -translate-x-1/2">
                  <GenreHoursTooltip
                    datum={hoveredDatum}
                    locale={locale}
                    hoursShort={t.sidebar.hoursShort}
                    gameSingular={copy.gameSingular}
                    gamePlural={copy.gamePlural}
                    completedWord={copy.completedWord}
                    shareLabel={copy.shareLabel}
                    avgPerGameShort={copy.avgPerGameShort}
                    topGamePrefix={copy.topGamePrefix}
                  />
                </div>
              )}
            </div>
          )}

          {/* Hairline-Divided Detailed Genre Breakdown (Interactive Cross-Highlight & Expandable Game List) */}
          <div
            data-testid="genre-hours-breakdown-list"
            className="min-w-0 border-t border-b border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)]"
          >
            {chartData.map((item, idx) => {
              const isSelected = selectedKey === item.genreKey;
              const isHighlighted =
                focusedKey !== null ? focusedKey === item.genreKey : idx === 0;
              const isDimmed =
                focusedKey !== null && focusedKey !== item.genreKey;

              return (
                <div
                  key={item.genreKey}
                  className={cn(
                    'transition-opacity duration-150',
                    isDimmed && 'opacity-55'
                  )}
                >
                  <button
                    type="button"
                    data-testid={`genre-breakdown-row-${item.genreKey}`}
                    aria-expanded={isSelected}
                    onMouseEnter={() => setHoveredKey(item.genreKey)}
                    onMouseLeave={() => setHoveredKey(null)}
                    onClick={() => toggleGenreSelection(item.genreKey)}
                    className={cn(
                      'group flex w-full items-center justify-between gap-3 px-2.5 py-3 text-left rounded-xl transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                      isSelected
                        ? 'bg-[var(--bg-subtle)]/70'
                        : 'hover:bg-[var(--bg-hover)]/55'
                    )}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span
                        aria-hidden="true"
                        className={cn(
                          'mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full transition-colors',
                          isHighlighted
                            ? 'bg-[var(--accent)]'
                            : 'bg-[var(--text-secondary)]/45'
                        )}
                      />
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <span
                            className={cn(
                              'text-[13.5px] font-semibold transition-colors',
                              isHighlighted
                                ? 'text-[var(--text-primary)]'
                                : 'text-[var(--text-primary)]/90'
                            )}
                          >
                            {item.label}
                          </span>
                          <span className="text-[11.5px] text-[var(--text-tertiary)] tabular-nums">
                            {item.gameCount}{' '}
                            {item.gameCount === 1
                              ? copy.gameSingular
                              : copy.gamePlural}
                            {item.completedCount > 0
                              ? ` · ${item.completedCount} ${copy.completedWord}`
                              : ''}
                          </span>
                        </div>
                        {item.topGame && (
                          <p className="truncate text-[12px] text-[var(--text-secondary)]">
                            {copy.topGamePrefix}:{' '}
                            <span className="text-[var(--text-primary)]/85">
                              {item.topGame.title}
                            </span>{' '}
                            <span className="text-[var(--text-tertiary)] tabular-nums">
                              ({item.topGame.hours.toLocaleString(locale)}{' '}
                              {t.sidebar.hoursShort})
                            </span>
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-3.5 shrink-0 tabular-nums">
                      <div className="hidden sm:block text-right">
                        <p className="text-[12px] font-medium text-[var(--text-secondary)]">
                          {item.averageHoursPerGame.toLocaleString(locale)}{' '}
                          {t.sidebar.hoursShort}
                        </p>
                        <p className="text-[10.5px] text-[var(--text-tertiary)]">
                          {copy.avgPerGameShort}
                        </p>
                      </div>

                      <div className="text-right min-w-[64px]">
                        <p
                          className={cn(
                            'text-[13.5px] font-semibold',
                            isHighlighted
                              ? 'text-[var(--accent)]'
                              : 'text-[var(--text-primary)]'
                          )}
                        >
                          {item.hours.toLocaleString(locale)}{' '}
                          {t.sidebar.hoursShort}
                        </p>
                        <p className="text-[11px] text-[var(--text-tertiary)]">
                          {item.sharePercent}%
                        </p>
                      </div>

                      <ChevronDown
                        className={cn(
                          'h-3.5 w-3.5 text-[var(--text-tertiary)] transition-transform duration-200',
                          isSelected && 'rotate-180 text-[var(--accent)]'
                        )}
                      />
                    </div>
                  </button>

                  {/* Expandable Game List inside Genre */}
                  <AnimatePresence initial={false}>
                    {isSelected && item.games.length > 0 && (
                      <motion.div
                        key={`games-${item.genreKey}`}
                        initial={
                          prefersReducedMotion
                            ? { opacity: 0 }
                            : { opacity: 0, height: 0 }
                        }
                        animate={
                          prefersReducedMotion
                            ? { opacity: 1 }
                            : { opacity: 1, height: 'auto' }
                        }
                        exit={
                          prefersReducedMotion
                            ? { opacity: 0 }
                            : { opacity: 0, height: 0 }
                        }
                        transition={{ duration: 0.2, ease: APPLE_EASE }}
                        className="overflow-hidden"
                      >
                        <ul className="pb-3 pl-7 pr-3 space-y-1">
                          {item.games.map((g) => {
                            const fullItem = itemsById.get(g.id);
                            return (
                              <li
                                key={g.id}
                                className="flex items-center justify-between gap-3 rounded-lg py-1 text-[12.5px]"
                              >
                                {fullItem && onSelectGame ? (
                                  <button
                                    type="button"
                                    onClick={() => onSelectGame(fullItem)}
                                    className="min-w-0 truncate text-left font-medium text-[var(--text-primary)] hover:text-[var(--accent)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:underline"
                                  >
                                    {g.title}
                                  </button>
                                ) : (
                                  <span className="min-w-0 truncate font-medium text-[var(--text-primary)]">
                                    {g.title}
                                  </span>
                                )}
                                <span className="shrink-0 text-[12px] text-[var(--text-secondary)] tabular-nums">
                                  {g.platform} ·{' '}
                                  <strong className="font-semibold text-[var(--text-primary)]">
                                    {g.hours.toLocaleString(locale)}{' '}
                                    {t.sidebar.hoursShort}
                                  </strong>
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
});

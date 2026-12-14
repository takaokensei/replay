import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Award,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  X,
} from 'lucide-react';
import type { GameItem, MediaType } from '@/src/lib/games-logic';
import type { CompletionDateMap } from '@/src/lib/completion-dates';
import {
  buildActivityCalendar,
  type ActivityDayCell,
  type RecapMediaScope,
} from '@/src/lib/activity-recap';
import { useI18n } from '@/src/hooks/useI18n';
import { APPLE_EASE } from '@/src/lib/motion';
import { cn } from '@/src/lib/utils';

interface ActivityHeatmapSectionProps {
  allItems: GameItem[];
  completionDates?: CompletionDateMap;
  onSelectItem: (item: GameItem) => void;
  onSelectMediaType: (mediaType: MediaType) => void;
  onBackToLibrary: () => void;
  onOpenRecap?: (year: number) => void;
}

const HEATMAP_LEVEL_CLASSES: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: 'bg-black/[0.048] dark:bg-white/[0.065]',
  1: 'bg-[#007AFF]/22 dark:bg-[#0A84FF]/26',
  2: 'bg-[#007AFF]/46 dark:bg-[#0A84FF]/50',
  3: 'bg-[#007AFF]/74 dark:bg-[#0A84FF]/76',
  4: 'bg-[#007AFF] dark:bg-[#0A84FF]',
};

function formatDisplayDate(dateKey: string, locale: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const date = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

/**
 * Apple Health / Fitness–inspired 52-week Activity Heatmap Calendar.
 * Strictly monochromatic Apple Blue intensity ramp over calm neutral surfaces,
 * keyboard arrow navigation across days, and an inline Day Inspector panel
 * listing every logged session, completion, and unlocked achievement.
 */
export function ActivityHeatmapSection({
  allItems,
  completionDates = {},
  onSelectItem,
  onSelectMediaType,
  onBackToLibrary,
  onOpenRecap,
}: ActivityHeatmapSectionProps) {
  const { locale, t } = useI18n();
  const prefersReducedMotion = useReducedMotion();
  const currentYear = useMemo(() => new Date().getFullYear(), []);
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [mediaScope, setMediaScope] = useState<RecapMediaScope>('all');
  const [hoveredDate, setHoveredDate] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const cellRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const copy = useMemo(() => {
    if (locale === 'en') {
      return {
        title: 'Activity Calendar',
        subtitle: 'Sessions, completions, and trophies logged day by day',
        allLabel: 'All',
        gamesLabel: 'Games',
        animeLabel: 'Anime',
        yearAria: 'Select activity year',
        activeDays: 'Active days',
        sessionHours: 'Session hours',
        longestStreak: 'Longest streak',
        completions: 'Completions',
        daysUnit: (n: number) => (n === 1 ? 'day' : 'days'),
        less: 'Less',
        more: 'More',
        openRecap: 'Open Recap',
        noActivityInYear: (yr: number) =>
          `No sessions, completions, or achievements recorded in ${yr} yet. Log a play session from any title to light up your calendar.`,
        clickDayHint: 'Select any active day to inspect sessions and notes.',
        daySummary: (c: ActivityDayCell) => {
          const parts: string[] = [];
          if (c.hours > 0) parts.push(`${c.hours} h`);
          if (c.sessionCount > 0) {
            parts.push(
              c.sessionCount === 1 ? '1 session' : `${c.sessionCount} sessions`
            );
          }
          if (c.completionCount > 0) {
            parts.push(
              c.completionCount === 1
                ? '1 completed'
                : `${c.completionCount} completed`
            );
          }
          if (c.achievementCount > 0) {
            parts.push(
              c.achievementCount === 1
                ? '1 trophy'
                : `${c.achievementCount} trophies`
            );
          }
          return parts.length > 0 ? parts.join(' · ') : 'No recorded activity';
        },
        kindCompletion: 'Completed',
        kindSession: 'Session',
        kindAchievement: 'Achievement',
        closeInspector: 'Close day details',
        openTitle: 'Open title',
        noDayEvents: 'No events logged on this date.',
      };
    }
    if (locale === 'ja') {
      return {
        title: 'アクティビティカレンダー',
        subtitle: '日々のセッション、完了作品、実績の記録',
        allLabel: 'すべて',
        gamesLabel: 'ゲーム',
        animeLabel: 'アニメ',
        yearAria: '年を選択',
        activeDays: 'アクティブ日数',
        sessionHours: 'セッション時間',
        longestStreak: '最長連続日数',
        completions: '完了作品',
        daysUnit: () => '日',
        less: '少',
        more: '多',
        openRecap: 'Recapを開く',
        noActivityInYear: (yr: number) =>
          `${yr}年のセッションや完了記録はまだありません。作品詳細からセッションを記録するとカレンダーに反映されます。`,
        clickDayHint: 'アクティブな日付をクリックして記録を確認できます。',
        daySummary: (c: ActivityDayCell) => {
          const parts: string[] = [];
          if (c.hours > 0) parts.push(`${c.hours} 時間`);
          if (c.sessionCount > 0) parts.push(`${c.sessionCount} セッション`);
          if (c.completionCount > 0) parts.push(`${c.completionCount} 完了`);
          if (c.achievementCount > 0) parts.push(`${c.achievementCount} 実績`);
          return parts.length > 0 ? parts.join(' · ') : '記録なし';
        },
        kindCompletion: '完了',
        kindSession: 'セッション',
        kindAchievement: '実績',
        closeInspector: '日別詳細を閉じる',
        openTitle: '作品を開く',
        noDayEvents: 'この日の記録はありません。',
      };
    }
    return {
      title: 'Calendário de atividade',
      subtitle: 'Sessões, conclusões e conquistas registradas dia a dia',
      allLabel: 'Todos',
      gamesLabel: 'Jogos',
      animeLabel: 'Animes',
      yearAria: 'Selecionar ano de atividade',
      activeDays: 'Dias ativos',
      sessionHours: 'Horas em sessões',
      longestStreak: 'Maior sequência',
      completions: 'Conclusões',
      daysUnit: (n: number) => (n === 1 ? 'dia' : 'dias'),
      less: 'Menos',
      more: 'Mais',
      openRecap: 'Ver Recap',
      noActivityInYear: (yr: number) =>
        `Nenhuma sessão, conclusão ou conquista registrada em ${yr} ainda. Registre uma sessão em qualquer título para iluminar seu calendário.`,
      clickDayHint: 'Clique em qualquer dia ativo para inspecionar sessões e notas.',
      daySummary: (c: ActivityDayCell) => {
        const parts: string[] = [];
        if (c.hours > 0) parts.push(`${c.hours} h`);
        if (c.sessionCount > 0) {
          parts.push(
            c.sessionCount === 1 ? '1 sessão' : `${c.sessionCount} sessões`
          );
        }
        if (c.completionCount > 0) {
          parts.push(
            c.completionCount === 1
              ? '1 conclusão'
              : `${c.completionCount} conclusões`
          );
        }
        if (c.achievementCount > 0) {
          parts.push(
            c.achievementCount === 1
              ? '1 conquista'
              : `${c.achievementCount} conquistas`
          );
        }
        return parts.length > 0 ? parts.join(' · ') : 'Sem atividade registrada';
      },
      kindCompletion: 'Concluído',
      kindSession: 'Sessão',
      kindAchievement: 'Conquista',
      closeInspector: 'Fechar detalhes do dia',
      openTitle: 'Abrir título',
      noDayEvents: 'Nenhum evento registrado nesta data.',
    };
  }, [locale]);

  const calendar = useMemo(
    () =>
      buildActivityCalendar(allItems, {
        year: selectedYear,
        mediaScope,
        completionDates,
      }),
    [allItems, selectedYear, mediaScope, completionDates]
  );

  // Clear stale day selection when switching year or media filter
  useEffect(() => {
    setSelectedDate((prev) => (prev && calendar.dayMap[prev] ? prev : null));
    setHoveredDate(null);
  }, [calendar]);

  // On narrow viewports, smoothly position the scrollable heatmap at the latest active month
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container || !calendar.latestActiveDate) return;
    const latestMonth = Number(calendar.latestActiveDate.slice(5, 7));
    if (container.scrollWidth > container.clientWidth + 8 && latestMonth >= 6) {
      const ratio = Math.min(1, Math.max(0, (latestMonth - 2) / 10));
      container.scrollLeft = Math.round(
        (container.scrollWidth - container.clientWidth) * ratio
      );
    }
  }, [calendar.latestActiveDate, calendar.year, calendar.mediaScope]);

  const itemsById = useMemo(() => {
    const map = new Map<number, GameItem>();
    for (const item of allItems) {
      map.set(item.id, item);
    }
    return map;
  }, [allItems]);

  const monthLabels = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(locale, {
      month: 'short',
      timeZone: 'UTC',
    });
    return Array.from({ length: 12 }, (_, idx) =>
      fmt.format(new Date(Date.UTC(selectedYear, idx, 15))).replace(/\.$/, '')
    );
  }, [locale, selectedYear]);

  const weekdayLabels = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(locale, {
      weekday: 'short',
      timeZone: 'UTC',
    });
    // 2026-01-04 is a Sunday
    return Array.from({ length: 7 }, (_, dow) =>
      fmt.format(new Date(Date.UTC(2026, 0, 4 + dow))).replace(/\.$/, '')
    );
  }, [locale]);

  const activePreviewCell = useMemo(() => {
    const key = hoveredDate ?? selectedDate;
    return key ? calendar.dayMap[key] ?? null : null;
  }, [hoveredDate, selectedDate, calendar.dayMap]);

  const inspectedCell = selectedDate ? calendar.dayMap[selectedDate] ?? null : null;

  const handleCellKeyDown = (
    e: KeyboardEvent<HTMLButtonElement>,
    weekIdx: number,
    dow: number
  ) => {
    let targetWeek = weekIdx;
    let targetDow = dow;

    if (e.key === 'ArrowRight') targetWeek += 1;
    else if (e.key === 'ArrowLeft') targetWeek -= 1;
    else if (e.key === 'ArrowDown') targetDow += 1;
    else if (e.key === 'ArrowUp') targetDow -= 1;
    else return;

    e.preventDefault();
    if (targetDow < 0) {
      targetDow = 6;
      targetWeek -= 1;
    } else if (targetDow > 6) {
      targetDow = 0;
      targetWeek += 1;
    }

    const candidate = calendar.weeks[targetWeek]?.[targetDow];
    if (candidate && candidate.inYear) {
      cellRefs.current[candidate.date]?.focus();
      setHoveredDate(candidate.date);
    }
  };

  const monthLabelByWeek = useMemo(() => {
    const map = new Map<number, string>();
    for (const marker of calendar.monthMarkers) {
      map.set(marker.weekIndex, monthLabels[marker.monthIndex] ?? '');
    }
    return map;
  }, [calendar.monthMarkers, monthLabels]);

  return (
    <section
      aria-label={copy.title}
      data-testid="profile-activity-heatmap-section"
      className="border-t border-[var(--border-hairline)] pt-10 space-y-6"
    >
      {/* Header Row: Title + Year Selector + Media Segmented Control */}
      <div className="flex flex-col gap-3.5 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="apple-display text-[20px] font-bold tracking-[-0.022em] text-[var(--text-primary)]">
              {copy.title}
            </h2>
            <label className="relative inline-flex items-center">
              <span className="sr-only">{copy.yearAria}</span>
              <select
                aria-label={copy.yearAria}
                data-testid="activity-heatmap-year-select"
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                className="h-7.5 appearance-none rounded-[8px] border border-[var(--border-hairline)] bg-black/[0.04] dark:bg-white/[0.06] pl-2.5 pr-7 text-[12.5px] font-medium text-[var(--text-primary)] tabular-nums transition-[border-color,background-color] duration-150 hover:border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/45 cursor-pointer"
              >
                {calendar.availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
              <ChevronDown
                aria-hidden="true"
                className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-[var(--text-tertiary)]"
                strokeWidth={2.2}
              />
            </label>
          </div>
          <p className="text-[13px] text-[var(--text-secondary)]">
            {copy.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Interactive macOS Tahoe Segmented Control */}
          <div
            role="group"
            aria-label={copy.title}
            className="inline-flex items-center rounded-[10px] bg-[var(--bg-subtle)]/90 ring-1 ring-inset ring-[var(--border-hairline)] p-0.5"
          >
            {(
              [
                { id: 'all', label: copy.allLabel },
                { id: 'game', label: copy.gamesLabel },
                { id: 'anime', label: copy.animeLabel },
              ] as const
            ).map((opt) => {
              const active = mediaScope === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`activity-scope-${opt.id}`}
                  aria-pressed={active}
                  onClick={() => setMediaScope(opt.id)}
                  className={cn(
                    'h-7 rounded-[8px] px-3 text-[12px] font-medium whitespace-nowrap transition-[background-color,color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer',
                    active
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_1px_2.5px_rgba(0,0,0,0.12)] ring-1 ring-inset ring-[var(--border-hairline)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {onOpenRecap && (
            <button
              type="button"
              data-testid="activity-open-recap-button"
              onClick={() => onOpenRecap(selectedYear)}
              className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium text-[var(--accent)] hover:bg-[var(--bg-active)]/65 active:scale-[0.97] transition-[background-color,transform] duration-150 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              <BarChart3 className="h-3.5 w-3.5" strokeWidth={2} />
              <span>{copy.openRecap}</span>
            </button>
          )}
        </div>
      </div>

      {/* 4-Metric Apple Health Editorial Summary Strip */}
      <div
        data-testid="activity-heatmap-metrics"
        className="replay-editorial-inspector grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-hairline)] rounded-[18px] overflow-hidden"
      >
        <div className="px-4.5 py-4">
          <p className="text-[12px] font-medium text-[var(--text-secondary)]">
            {copy.activeDays}
          </p>
          <p
            data-testid="activity-metric-active-days"
            className="mt-1.5 apple-display text-[26px] font-bold leading-none tracking-[-0.025em] text-[var(--text-primary)] tabular-nums"
          >
            {calendar.totalActiveDays.toLocaleString(locale)}
          </p>
        </div>

        <div className="px-4.5 py-4">
          <p className="text-[12px] font-medium text-[var(--text-secondary)]">
            {copy.sessionHours}
          </p>
          <p
            data-testid="activity-metric-hours"
            className="mt-1.5 apple-display text-[26px] font-bold leading-none tracking-[-0.025em] text-[var(--text-primary)] tabular-nums"
          >
            {calendar.totalHoursLogged.toLocaleString(locale)}
            <span className="ml-1 text-[13px] font-medium text-[var(--text-tertiary)]">
              {t.sidebar.hoursShort}
            </span>
          </p>
        </div>

        <div className="px-4.5 py-4">
          <p className="text-[12px] font-medium text-[var(--text-secondary)]">
            {copy.longestStreak}
          </p>
          <p
            data-testid="activity-metric-streak"
            className="mt-1.5 apple-display text-[26px] font-bold leading-none tracking-[-0.025em] text-[var(--text-primary)] tabular-nums"
          >
            {calendar.longestStreakDays.toLocaleString(locale)}
            <span className="ml-1 text-[13px] font-medium text-[var(--text-tertiary)]">
              {copy.daysUnit(calendar.longestStreakDays)}
            </span>
          </p>
        </div>

        <div className="px-4.5 py-4">
          <p className="text-[12px] font-medium text-[var(--text-secondary)]">
            {copy.completions}
          </p>
          <p
            data-testid="activity-metric-completions"
            className="mt-1.5 apple-display text-[26px] font-bold leading-none tracking-[-0.025em] text-[var(--text-primary)] tabular-nums"
          >
            {calendar.totalCompletions.toLocaleString(locale)}
          </p>
        </div>
      </div>

      {/* Live Hover / Focus Readout + 52-Week Calendar Grid */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 min-h-[20px] text-[12.5px]">
          {activePreviewCell ? (
            <p
              data-testid="activity-heatmap-readout"
              className="font-medium text-[var(--text-primary)] tabular-nums"
            >
              <span>{formatDisplayDate(activePreviewCell.date, locale)}</span>
              <span aria-hidden="true" className="mx-1.5 text-[var(--text-tertiary)]">
                ·
              </span>
              <span
                className={cn(
                  activePreviewCell.events.length > 0
                    ? 'text-[var(--accent)]'
                    : 'text-[var(--text-tertiary)]'
                )}
              >
                {copy.daySummary(activePreviewCell)}
              </span>
            </p>
          ) : (
            <p className="text-[var(--text-tertiary)]">
              {calendar.totalActiveDays > 0
                ? copy.clickDayHint
                : copy.noActivityInYear(selectedYear)}
            </p>
          )}

          {/* Intensity Scale Legend */}
          <div
            aria-hidden="true"
            className="flex items-center gap-1.5 text-[11px] text-[var(--text-tertiary)]"
          >
            <span>{copy.less}</span>
            {([0, 1, 2, 3, 4] as const).map((lvl) => (
              <span
                key={lvl}
                className={cn(
                  'h-[11px] w-[11px] rounded-[3px]',
                  HEATMAP_LEVEL_CLASSES[lvl]
                )}
              />
            ))}
            <span>{copy.more}</span>
          </div>
        </div>

        {/* Scrollable 52-Week Grid (never causes page horizontal overflow on narrow screens) */}
        <div
          ref={scrollContainerRef}
          data-testid="activity-heatmap-scroll"
          className="w-full overflow-x-auto pb-1.5"
        >
          <div className="inline-flex flex-col gap-1.5 min-w-[740px] w-full">
            {/* Month Labels Row */}
            <div className="flex items-center pl-8">
              <div
                className="grid flex-1 gap-[3.5px]"
                style={{
                  gridTemplateColumns: `repeat(${calendar.weeks.length}, minmax(11px, 1fr))`,
                }}
              >
                {calendar.weeks.map((_, weekIdx) => {
                  const label = monthLabelByWeek.get(weekIdx);
                  return (
                    <span
                      key={weekIdx}
                      className="text-[10.5px] font-medium text-[var(--text-tertiary)] whitespace-nowrap overflow-visible select-none"
                    >
                      {label ?? ''}
                    </span>
                  );
                })}
              </div>
            </div>

            {/* Weekday Axis + Matrix */}
            <div className="flex items-start gap-2">
              <div className="grid grid-rows-7 gap-[3.5px] w-6 shrink-0 pt-[1px]">
                {weekdayLabels.map((label, dow) => (
                  <span
                    key={dow}
                    className="h-[13px] text-[10px] leading-[13px] font-medium text-[var(--text-tertiary)] text-right pr-0.5 select-none"
                  >
                    {dow === 1 || dow === 3 || dow === 5 ? label : ''}
                  </span>
                ))}
              </div>

              <div
                role="grid"
                aria-label={`${copy.title} ${selectedYear}`}
                data-testid="activity-heatmap-grid"
                className="grid flex-1 gap-[3.5px]"
                style={{
                  gridTemplateColumns: `repeat(${calendar.weeks.length}, minmax(11px, 1fr))`,
                }}
              >
                {calendar.weeks.map((week, weekIdx) => (
                  <div
                    key={weekIdx}
                    role="row"
                    className="grid grid-rows-7 gap-[3.5px]"
                  >
                    {week.map((cell, dow) => {
                      if (!cell.inYear) {
                        return (
                          <span
                            key={cell.date}
                            aria-hidden="true"
                            className="aspect-square w-full min-h-[11px] max-h-[14px] rounded-[3px] opacity-0"
                          />
                        );
                      }

                      const isSelected = selectedDate === cell.date;
                      const isActive = cell.events.length > 0;
                      const ariaText = `${formatDisplayDate(cell.date, locale)}: ${copy.daySummary(cell)}`;

                      return (
                        <button
                          key={cell.date}
                          ref={(el) => {
                            cellRefs.current[cell.date] = el;
                          }}
                          type="button"
                          role="gridcell"
                          data-testid={`heatmap-cell-${cell.date}`}
                          data-level={cell.level}
                          data-active={isActive ? 'true' : 'false'}
                          aria-label={ariaText}
                          aria-pressed={isSelected}
                          onMouseEnter={() => setHoveredDate(cell.date)}
                          onMouseLeave={() =>
                            setHoveredDate((prev) =>
                              prev === cell.date ? null : prev
                            )
                          }
                          onFocus={() => setHoveredDate(cell.date)}
                          onBlur={() =>
                            setHoveredDate((prev) =>
                              prev === cell.date ? null : prev
                            )
                          }
                          onClick={() =>
                            setSelectedDate((prev) =>
                              prev === cell.date ? null : cell.date
                            )
                          }
                          onKeyDown={(e) => handleCellKeyDown(e, weekIdx, dow)}
                          className={cn(
                            'aspect-square w-full min-h-[11px] max-h-[14px] rounded-[3px] transition-[transform,box-shadow,background-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--bg-canvas)] cursor-pointer',
                            HEATMAP_LEVEL_CLASSES[cell.level],
                            isActive && 'hover:scale-115',
                            isSelected &&
                              'ring-2 ring-[var(--text-primary)] ring-offset-1 ring-offset-[var(--bg-canvas)] scale-110'
                          )}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Click-to-Pin Day Inspector Drawer */}
        <AnimatePresence initial={false}>
          {inspectedCell && (
            <motion.div
              key={inspectedCell.date}
              data-testid="activity-day-inspector"
              initial={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, y: -6 }
              }
              animate={{ opacity: 1, y: 0 }}
              exit={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, y: -4 }
              }
              transition={{ duration: 0.18, ease: APPLE_EASE }}
              className="replay-editorial-inspector rounded-[18px] px-4 sm:px-5 py-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-[14.5px] font-semibold text-[var(--text-primary)]">
                    {formatDisplayDate(inspectedCell.date, locale)}
                  </h3>
                  <p className="mt-0.5 text-[12.5px] text-[var(--text-secondary)] tabular-nums">
                    {copy.daySummary(inspectedCell)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedDate(null)}
                  aria-label={copy.closeInspector}
                  className="inline-flex h-7.5 w-7.5 shrink-0 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  <X className="h-4 w-4" strokeWidth={2} />
                </button>
              </div>

              {inspectedCell.events.length === 0 ? (
                <p className="text-[13px] text-[var(--text-tertiary)]">
                  {copy.noDayEvents}
                </p>
              ) : (
                <ul className="divide-y divide-[var(--border-hairline)]">
                  {inspectedCell.events.map((ev) => {
                    const matchedItem = itemsById.get(ev.itemId) ?? null;
                    return (
                      <li
                        key={ev.id}
                        className="flex items-start justify-between gap-3 py-2.5 first:pt-1 last:pb-0"
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span className="mt-0.5 shrink-0 text-[var(--accent)]">
                            {ev.kind === 'completion' ? (
                              <CheckCircle2 className="h-4 w-4" strokeWidth={2} />
                            ) : ev.kind === 'achievement' ? (
                              <Award className="h-4 w-4" strokeWidth={2} />
                            ) : (
                              <Clock className="h-4 w-4" strokeWidth={2} />
                            )}
                          </span>
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-baseline gap-x-2 text-[13.5px]">
                              <span className="font-semibold text-[var(--text-primary)]">
                                {ev.itemTitle}
                              </span>
                              <span className="text-[12px] text-[var(--text-tertiary)] tabular-nums">
                                {ev.kind === 'completion'
                                  ? copy.kindCompletion
                                  : ev.kind === 'achievement'
                                    ? `${copy.kindAchievement} · ${ev.achievementTitle ?? ''}`
                                    : ev.hours && ev.hours > 0
                                      ? `${copy.kindSession} · ${ev.hours} ${t.sidebar.hoursShort}`
                                      : copy.kindSession}
                              </span>
                            </div>
                            {ev.note && (
                              <p className="text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                                {ev.note}
                              </p>
                            )}
                          </div>
                        </div>

                        {matchedItem && (
                          <button
                            type="button"
                            onClick={() => {
                              onSelectMediaType(ev.mediaType);
                              onSelectItem(matchedItem);
                              onBackToLibrary();
                            }}
                            aria-label={`${copy.openTitle}: ${ev.itemTitle}`}
                            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium text-[var(--accent)] hover:bg-[var(--bg-active)]/70 transition-colors cursor-pointer"
                          >
                            <span className="hidden sm:inline">{copy.openTitle}</span>
                            <ChevronRight className="h-3.5 w-3.5" strokeWidth={2} />
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </section>
  );
}

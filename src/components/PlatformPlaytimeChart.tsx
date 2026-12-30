import { memo, useMemo, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import {
  computeHoursByPlatform,
  type GameItem,
  type MediaType,
  type PlatformHoursDatum,
} from '@/src/lib/games-logic';
import { computeNiceAxisMax } from '@/src/lib/profile-genre-hours';
import { interpolate } from '@/src/lib/i18n';
import { useI18n } from '@/src/hooks/useI18n';

interface PlatformPlaytimeChartProps {
  games: GameItem[];
  currentPlatform: string;
  mediaType?: MediaType;
}

function formatAxisHours(value: number): string {
  return value >= 10000 ? `${Math.round(value / 1000)}kh` : `${value}h`;
}

function PlaytimeTooltip({
  item,
  isAnime,
}: {
  item: PlatformHoursDatum;
  isAnime?: boolean;
}) {
  const { t } = useI18n();
  const unit = isAnime
    ? item.gameCount === 1
      ? t.media.animeUnitSingular
      : t.media.animeUnitPlural
    : item.gameCount === 1
      ? t.sidebar.gamesUnitSingular
      : t.sidebar.gamesUnitPlural;

  return (
    <div className="replay-glass-popover rounded-xl px-3 py-2 text-[12.5px] shadow-lg">
      <p className="font-semibold text-[var(--text-primary)]">{item.platform}</p>
      <p className="mt-0.5 font-medium text-[var(--accent)] tabular-nums">
        {item.hours}{' '}
        {isAnime
          ? t.platformChart.animeHoursLabel
          : t.platformChart.hoursLabel}
      </p>
      <p className="text-[11.5px] text-[var(--text-tertiary)] tabular-nums">
        {interpolate(t.platformChart.gamesInPlatform, {
          count: item.gameCount,
          unit,
        })}
        {item.isCurrentPlatform
          ? ` · ${
              isAnime
                ? t.platformChart.animeCurrentBadge
                : t.platformChart.currentPlatformBadge
            }`
          : ''}
      </p>
    </div>
  );
}

export const PlatformPlaytimeChart = memo(function PlatformPlaytimeChart({
  games,
  currentPlatform,
  mediaType = 'game',
}: PlatformPlaytimeChartProps) {
  const { t } = useI18n();
  const isAnime = mediaType === 'anime';
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [pinnedIdx, setPinnedIdx] = useState<number | null>(null);

  const data = useMemo(
    () => computeHoursByPlatform(games, currentPlatform),
    [games, currentPlatform]
  );

  const totalHours = useMemo(
    () => data.reduce((sum, entry) => sum + entry.hours, 0),
    [data]
  );

  const axisMax = useMemo(() => {
    const peak = data.reduce((max, entry) => Math.max(max, entry.hours), 0);
    return Math.max(1, computeNiceAxisMax(peak));
  }, [data]);

  const ticks = useMemo(() => {
    return [0, 0.25, 0.5, 0.75, 1].map((ratio) => Math.round(axisMax * ratio));
  }, [axisMax]);

  const reversedTicks = useMemo(() => [...ticks].reverse(), [ticks]);

  const activeIdx = hoveredIdx ?? pinnedIdx;
  const activeItem = activeIdx !== null ? data[activeIdx] ?? null : null;

  return (
    <section
      aria-labelledby="platform-playtime-heading"
      data-testid="platform-playtime-chart"
      className="space-y-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <BarChart3
            className="h-4 w-4 text-[var(--text-tertiary)] shrink-0"
            strokeWidth={1.85}
          />
          <h2
            id="platform-playtime-heading"
            className="apple-display text-[19px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]"
          >
            {isAnime
              ? t.platformChart.animeSectionTitle
              : t.platformChart.sectionTitle}
          </h2>
        </div>

        {totalHours > 0 && (
          <span className="text-[12.5px] font-medium text-[var(--text-tertiary)] tabular-nums">
            {interpolate(t.platformChart.totalAcrossLibrary, {
              hours: totalHours,
            })}
          </span>
        )}
      </div>

      <div className="space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-[var(--text-secondary)]">
          <span>
            {isAnime
              ? t.platformChart.animeSubtitle
              : t.platformChart.subtitle}
          </span>
          <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-secondary)]">
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 rounded-[3px] bg-[var(--accent)]"
            />
            <span>{currentPlatform}</span>
          </span>
        </div>

        {data.length === 0 ? (
          <p className="py-6 text-[13.5px] text-[var(--text-tertiary)]">
            {isAnime
              ? t.platformChart.animeEmptyState
              : t.platformChart.emptyState}
          </p>
        ) : (
          <div
            className="relative h-[224px] w-full pt-1 select-none"
            onMouseLeave={() => setHoveredIdx(null)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && (hoveredIdx !== null || pinnedIdx !== null)) {
                e.stopPropagation();
                setHoveredIdx(null);
                setPinnedIdx(null);
              }
            }}
          >
            <div className="flex h-full w-full items-stretch">
              {/* Y-Axis Labels */}
              <div
                aria-hidden="true"
                className="flex w-[48px] shrink-0 flex-col justify-between pb-7 pr-2 text-right text-[11.5px] text-[var(--text-tertiary)] tabular-nums"
              >
                {reversedTicks.map((tick, idx) => (
                  <span key={`${tick}-${idx}`} className="leading-none">
                    {formatAxisHours(tick)}
                  </span>
                ))}
              </div>

              {/* Plot Area */}
              <div className="relative flex min-w-0 flex-1 flex-col">
                <div className="relative flex-1">
                  {/* Horizontal Dashed Gridlines */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 flex flex-col justify-between"
                  >
                    {ticks.map((tick, idx) => (
                      <div
                        key={`grid-${tick}-${idx}`}
                        className="w-full border-t border-dashed border-[var(--border-hairline)]"
                      />
                    ))}
                  </div>

                  {/* Vertical Bars */}
                  <div
                    role="group"
                    aria-label={
                      isAnime
                        ? t.platformChart.animeSectionTitle
                        : t.platformChart.sectionTitle
                    }
                    className="relative z-10 flex h-full w-full items-end justify-around gap-2 px-2"
                  >
                    {data.map((entry, idx) => {
                      const heightPct = Math.max(
                        entry.hours > 0 ? 3 : 0,
                        Math.min(100, (entry.hours / axisMax) * 100)
                      );
                      const isActive = activeIdx === idx;
                      const isPinned = pinnedIdx === idx;
                      return (
                        <button
                          key={entry.platform}
                          type="button"
                          aria-pressed={isPinned}
                          aria-label={`${entry.platform}: ${entry.hours}h`}
                          onMouseEnter={() => setHoveredIdx(idx)}
                          onFocus={() => setHoveredIdx(idx)}
                          onBlur={() =>
                            setHoveredIdx((prev) => (prev === idx ? null : prev))
                          }
                          onClick={() =>
                            setPinnedIdx((prev) => (prev === idx ? null : idx))
                          }
                          className="group relative flex h-full min-w-[24px] flex-1 max-w-[64px] items-end justify-center rounded-lg border-0 bg-transparent p-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--bg-canvas)]"
                        >
                          {isActive && (
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-x-0 inset-y-0 rounded-lg bg-[var(--bg-hover)]/80"
                            />
                          )}
                          <span
                            aria-hidden="true"
                            className="relative z-10 block w-[min(48px,76%)] rounded-t-[7px] transition-[opacity,transform] duration-150"
                            style={{
                              height: `${heightPct}%`,
                              backgroundColor: entry.isCurrentPlatform
                                ? 'var(--accent)'
                                : 'color-mix(in srgb, var(--text-tertiary) 38%, transparent)',
                              opacity:
                                activeIdx !== null && !isActive ? 0.55 : 1,
                            }}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* X-Axis Labels */}
                <div className="flex h-7 shrink-0 items-center justify-around gap-2 px-2 pt-1.5">
                  {data.map((entry) => (
                    <span
                      key={`x-${entry.platform}`}
                      className="min-w-0 flex-1 max-w-[64px] truncate text-center text-[12px] text-[var(--text-secondary)]"
                      title={entry.platform}
                    >
                      {entry.shortLabel}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {activeItem && activeIdx !== null && (
              <div
                className="pointer-events-none absolute top-1 z-20 transition-[left] duration-100"
                style={{
                  left: `clamp(52px, calc(48px + ((100% - 48px) * ${(activeIdx + 0.5) / Math.max(1, data.length)}) - 80px), calc(100% - 190px))`,
                }}
              >
                <PlaytimeTooltip item={activeItem} isAnime={isAnime} />
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
});

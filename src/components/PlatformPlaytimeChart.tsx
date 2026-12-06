import { useMemo } from 'react';
import { BarChart3 } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  computeHoursByPlatform,
  type GameItem,
  type MediaType,
  type PlatformHoursDatum,
} from '@/src/lib/games-logic';
import { interpolate } from '@/src/lib/i18n';
import { useI18n } from '@/src/hooks/useI18n';

interface PlatformPlaytimeChartProps {
  games: GameItem[];
  currentPlatform: string;
  mediaType?: MediaType;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: PlatformHoursDatum }>;
  isAnime?: boolean;
}

function PlaytimeTooltip({ active, payload, isAnime }: CustomTooltipProps) {
  const { t } = useI18n();
  if (!active || !payload?.length) return null;
  const item = payload[0].payload;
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

export function PlatformPlaytimeChart({
  games,
  currentPlatform,
  mediaType = 'game',
}: PlatformPlaytimeChartProps) {
  const { t } = useI18n();
  const isAnime = mediaType === 'anime';

  const data = useMemo(
    () => computeHoursByPlatform(games, currentPlatform),
    [games, currentPlatform]
  );

  const totalHours = useMemo(
    () => data.reduce((sum, entry) => sum + entry.hours, 0),
    [data]
  );

  return (
    <section
      aria-labelledby="platform-playtime-heading"
      data-testid="platform-playtime-chart"
      className="space-y-3.5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <BarChart3
            className="h-4 w-4 text-[var(--text-secondary)] shrink-0"
            strokeWidth={1.85}
          />
          <h2
            id="platform-playtime-heading"
            className="apple-display text-[18px] font-semibold text-[var(--text-primary)]"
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

      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--text-secondary)]">
          <span>
            {isAnime
              ? t.platformChart.animeSubtitle
              : t.platformChart.subtitle}
          </span>
          <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--text-secondary)]">
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 rounded-[3px] bg-[var(--accent)]"
            />
            <span>{currentPlatform}</span>
          </span>
        </div>

        {data.length === 0 ? (
          <p className="py-8 text-center text-[13px] text-[var(--text-tertiary)]">
            {isAnime
              ? t.platformChart.animeEmptyState
              : t.platformChart.emptyState}
          </p>
        ) : (
          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={data}
                margin={{ top: 10, right: 12, left: 4, bottom: 4 }}
                barCategoryGap="24%"
              >
                <CartesianGrid
                  vertical={false}
                  stroke="var(--border-hairline)"
                  strokeDasharray="3 3"
                />
                <XAxis
                  dataKey="shortLabel"
                  axisLine={false}
                  tickLine={false}
                  tick={{
                    fill: 'var(--text-secondary)',
                    fontSize: 12,
                  }}
                  dy={6}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{
                    fill: 'var(--text-tertiary)',
                    fontSize: 11.5,
                  }}
                  tickFormatter={(value: number) =>
                    value >= 10000
                      ? `${Math.round(value / 1000)}kh`
                      : `${value}h`
                  }
                  width={58}
                />
                <Tooltip
                  cursor={{ fill: 'var(--bg-hover)', radius: 8 }}
                  content={<PlaytimeTooltip isAnime={isAnime} />}
                />
                <Bar
                  dataKey="hours"
                  radius={[7, 7, 0, 0]}
                  maxBarSize={48}
                  isAnimationActive={false}
                >
                  {data.map((entry) => (
                    <Cell
                      key={entry.platform}
                      fill={
                        entry.isCurrentPlatform
                          ? 'var(--accent)'
                          : 'color-mix(in srgb, var(--text-tertiary) 42%, transparent)'
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </section>
  );
}

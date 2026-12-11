import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useI18n } from '@/src/hooks/useI18n';
import type { GameItem } from '@/src/lib/games-logic';
import {
  computeGameHoursByGenre,
  computeNiceAxisMax,
  type GenreHoursDatum,
} from '@/src/lib/profile-genre-hours';

interface GenreHoursChartProps {
  allItems: GameItem[];
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: GenreHoursDatum }>;
  locale: string;
  hoursShort: string;
  gameSingular: string;
  gamePlural: string;
  shareLabel: string;
}

function GenreHoursTooltip({
  active,
  payload,
  locale,
  hoursShort,
  gameSingular,
  gamePlural,
  shareLabel,
}: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const datum = payload[0]?.payload;
  if (!datum) return null;

  const gamesText =
    datum.gameCount === 1
      ? `1 ${gameSingular}`
      : `${datum.gameCount} ${gamePlural}`;

  return (
    <div
      data-testid="genre-hours-tooltip"
      className="replay-glass-popover min-w-[172px] rounded-[14px] px-3.5 py-2.5 text-[12px] shadow-[0_14px_34px_rgba(0,0,0,0.22)]"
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
      <p className="mt-1 text-[11.5px] text-[var(--text-tertiary)] tabular-nums">
        {gamesText}
      </p>
    </div>
  );
}

/**
 * Apple Health / Screen Time–inspired Recharts horizontal bar chart showing
 * total hours played grouped by game genres.
 * Strict color discipline: Apple Blue (--accent) on the leading or active genre,
 * restrained neutral grays on secondary genres, zero neon or decorative gradients.
 */
export function GenreHoursChart({ allItems }: GenreHoursChartProps) {
  const { locale, t, translateGenre } = useI18n();
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const copy = useMemo(() => {
    if (locale === 'en') {
      return {
        title: 'Hours played by genre',
        otherLabel: 'Other',
        unknownLabel: 'Other',
        totalSuffix: 'total',
        topPrefix: 'Top',
        gameSingular: 'game',
        gamePlural: 'games',
        shareLabel: 'of total',
        emptyHint:
          'Log hours played on your games to see how your playtime distributes across genres.',
        chartAria: (total: string, top: string) =>
          `Bar chart of hours played by game genre. ${total} total hours. Leading genre: ${top}.`,
      };
    }
    if (locale === 'ja') {
      return {
        title: 'ジャンル別プレイ時間',
        otherLabel: 'その他',
        unknownLabel: 'その他',
        totalSuffix: '合計',
        topPrefix: '最多',
        gameSingular: '本',
        gamePlural: '本',
        shareLabel: '全体比',
        emptyHint:
          'ゲームのプレイ時間を記録すると、ジャンルごとの内訳がここに表示されます。',
        chartAria: (total: string, top: string) =>
          `ジャンル別プレイ時間の棒グラフ。合計 ${total} 時間、最多ジャンルは ${top}。`,
      };
    }
    return {
      title: 'Horas jogadas por gênero',
      otherLabel: 'Outros',
      unknownLabel: 'Outros',
      totalSuffix: 'no total',
      topPrefix: 'Destaque',
      gameSingular: 'jogo',
      gamePlural: 'jogos',
      shareLabel: 'do total',
      emptyHint:
        'Registre horas jogadas nos seus jogos para visualizar a distribuição do seu tempo por gênero.',
      chartAria: (total: string, top: string) =>
        `Gráfico de barras de horas jogadas por gênero de jogo. Total de ${total} horas. Gênero líder: ${top}.`,
    };
  }, [locale]);

  const summary = useMemo(
    () =>
      computeGameHoursByGenre(allItems, {
        maxCategories: 7,
        translateGenre,
        otherLabel: copy.otherLabel,
        unknownLabel: copy.unknownLabel,
      }),
    [allItems, translateGenre, copy.otherLabel, copy.unknownLabel]
  );

  const chartHeight = Math.max(196, summary.items.length * 42 + 28);
  const maxBarValue = useMemo(
    () => computeNiceAxisMax(summary.items[0]?.hours ?? 0),
    [summary.items]
  );

  const activeDatum =
    activeIndex !== null && summary.items[activeIndex]
      ? summary.items[activeIndex]
      : null;

  return (
    <section
      aria-label={copy.title}
      data-testid="profile-genre-hours-section"
      className="border-t border-[var(--border-hairline)] pt-10 space-y-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h2 className="apple-display text-[20px] font-bold tracking-[-0.022em] text-[var(--text-primary)]">
            {copy.title}
          </h2>
          {summary.totalHours > 0 && (
            <span
              data-testid="genre-hours-total-summary"
              className="text-[13px] font-medium text-[var(--text-tertiary)] tabular-nums"
            >
              {summary.totalHours.toLocaleString(locale)} {t.sidebar.hoursShort}{' '}
              {copy.totalSuffix}
            </span>
          )}
        </div>

        {summary.topGenre && (
          <p className="text-[12.5px] font-medium text-[var(--text-secondary)] tabular-nums">
            {activeDatum ? (
              <span className="text-[var(--accent)]">
                {activeDatum.label} · {activeDatum.hours.toLocaleString(locale)}{' '}
                {t.sidebar.hoursShort} ({activeDatum.sharePercent}%)
              </span>
            ) : (
              <>
                {copy.topPrefix}:{' '}
                <span className="text-[var(--text-primary)]">
                  {summary.topGenre.label}
                </span>{' '}
                <span className="text-[var(--text-tertiary)]">
                  ({summary.topGenre.hours.toLocaleString(locale)}{' '}
                  {t.sidebar.hoursShort} · {summary.topGenre.sharePercent}%)
                </span>
              </>
            )}
          </p>
        )}
      </div>

      {summary.items.length === 0 ? (
        <div
          data-testid="genre-hours-empty"
          className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 px-5 py-6 text-[13.5px] text-[var(--text-secondary)]"
        >
          {copy.emptyHint}
        </div>
      ) : (
        <div
          role="img"
          aria-label={copy.chartAria(
            summary.totalHours.toLocaleString(locale),
            summary.topGenre?.label ?? ''
          )}
          data-testid="genre-hours-chart"
          className="w-full"
          style={{ height: chartHeight }}
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={summary.items}
              layout="vertical"
              margin={{ top: 4, right: 56, left: 4, bottom: 4 }}
              barCategoryGap="26%"
              onMouseLeave={() => setActiveIndex(null)}
            >
              <CartesianGrid
                horizontal={false}
                stroke="var(--border-hairline)"
                strokeDasharray="3 3"
              />
              <XAxis
                type="number"
                domain={[0, maxBarValue]}
                axisLine={false}
                tickLine={false}
                tick={{
                  fill: 'var(--text-tertiary)',
                  fontSize: 11.5,
                }}
                tickFormatter={(value: number) =>
                  value === 0 ? '0' : `${value}${t.sidebar.hoursShort}`
                }
              />
              <YAxis
                type="category"
                dataKey="label"
                width={118}
                axisLine={false}
                tickLine={false}
                tick={{
                  fill: 'var(--text-primary)',
                  fontSize: 13,
                  fontWeight: 500,
                }}
              />
              <Tooltip
                cursor={{
                  fill: 'var(--bg-subtle)',
                  fillOpacity: 0.65,
                  radius: 8,
                }}
                content={
                  <GenreHoursTooltip
                    locale={locale}
                    hoursShort={t.sidebar.hoursShort}
                    gameSingular={copy.gameSingular}
                    gamePlural={copy.gamePlural}
                    shareLabel={copy.shareLabel}
                  />
                }
              />
              <Bar
                dataKey="hours"
                radius={[0, 7, 7, 0]}
                maxBarSize={24}
                isAnimationActive={false}
                onMouseEnter={(_data, index) => setActiveIndex(index)}
                onMouseLeave={() => setActiveIndex(null)}
              >
                {summary.items.map((entry, idx) => {
                  const isHighlighted =
                    activeIndex !== null ? activeIndex === idx : idx === 0;
                  const isDimmed = activeIndex !== null && activeIndex !== idx;
                  return (
                    <Cell
                      key={entry.genreKey}
                      fill={
                        isHighlighted
                          ? 'var(--accent)'
                          : 'var(--text-secondary)'
                      }
                      fillOpacity={
                        isHighlighted ? 0.94 : isDimmed ? 0.2 : 0.36
                      }
                    />
                  );
                })}
                <LabelList
                  dataKey="hours"
                  position="right"
                  offset={10}
                  formatter={(value: unknown) => {
                    const num = typeof value === 'number' ? value : Number(value);
                    if (!Number.isFinite(num)) return '';
                    return `${num.toLocaleString(locale)} ${t.sidebar.hoursShort}`;
                  }}
                  style={{
                    fill: 'var(--text-secondary)',
                    fontSize: 12,
                    fontWeight: 500,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>

          {/* Accessible tabular breakdown for screen readers */}
          <ul className="sr-only">
            {summary.items.map((item) => (
              <li key={item.genreKey}>
                {item.label}: {item.hours} {t.sidebar.hoursShort} (
                {item.sharePercent}%, {item.gameCount}{' '}
                {item.gameCount === 1 ? copy.gameSingular : copy.gamePlural})
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

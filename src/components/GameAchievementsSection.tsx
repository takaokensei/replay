import { useState } from 'react';
import { ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import { motion } from 'motion/react';
import {
  type AchievementSource,
  type AchievementTier,
  type GameAchievement,
} from '@/src/lib/games-logic';
import { formatLocalizedDate, interpolate } from '@/src/lib/i18n';
import { useI18n } from '@/src/hooks/useI18n';
import { APPLE_EASE } from '@/src/lib/motion';
import { cn } from '@/src/lib/utils';

interface GameAchievementsSectionProps {
  achievements: GameAchievement[];
}

function CustomTrophyEmblem({
  source,
  tier = 'standard',
  iconUrl,
  title,
}: {
  source: AchievementSource;
  tier?: AchievementTier;
  iconUrl?: string | null;
  title: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  if (iconUrl && !imgFailed) {
    return (
      <img
        src={iconUrl}
        alt=""
        aria-hidden="true"
        onError={() => setImgFailed(true)}
        className="h-9 w-9 shrink-0 rounded-[10px] object-cover ring-1 ring-inset ring-[var(--border-hairline)]"
      />
    );
  }

  // Sculpted PlayStation Network Trophy Cups (Platinum / Gold / Silver / Bronze)
  if (source === 'psn') {
    const palette: Record<
      AchievementTier,
      { bg: string; stroke: string; fill: string; shine: string }
    > = {
      platinum: {
        bg: 'bg-[#5E5CE6]/14 dark:bg-[#7D7AFF]/18 ring-[#5E5CE6]/25',
        stroke: '#5E5CE6',
        fill: '#A5B4FC',
        shine: '#EEF2FF',
      },
      gold: {
        bg: 'bg-[#D97706]/14 dark:bg-[#F59E0B]/18 ring-[#D97706]/25',
        stroke: '#D97706',
        fill: '#FBBF24',
        shine: '#FEF3C7',
      },
      silver: {
        bg: 'bg-[#64748B]/14 dark:bg-[#94A3B8]/18 ring-[#64748B]/25',
        stroke: '#64748B',
        fill: '#CBD5E1',
        shine: '#F8FAFC',
      },
      bronze: {
        bg: 'bg-[#B45309]/14 dark:bg-[#D97706]/16 ring-[#B45309]/25',
        stroke: '#9A3412',
        fill: '#D97706',
        shine: '#FDE68A',
      },
      standard: {
        bg: 'bg-[var(--accent)]/12 ring-[var(--accent)]/20',
        stroke: 'var(--accent)',
        fill: 'var(--accent)',
        shine: '#FFFFFF',
      },
    };
    const style = palette[tier] ?? palette.bronze;
    return (
      <span
        aria-hidden="true"
        title={title}
        className={cn(
          'flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] ring-1 ring-inset',
          style.bg
        )}
      >
        <svg viewBox="0 0 24 24" className="h-[19px] w-[19px]" fill="none">
          <path
            d="M7 4.5h10v4.2a5 5 0 0 1-10 0V4.5Z"
            fill={style.fill}
            stroke={style.stroke}
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <path
            d="M7 6H4.75a1.25 1.25 0 0 0-1.25 1.25v.6A3.4 3.4 0 0 0 6.9 11.25H7M17 6h2.25A1.25 1.25 0 0 1 20.5 7.25v.6a3.4 3.4 0 0 1-3.4 3.4H17"
            stroke={style.stroke}
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <path
            d="M12 13.8v3.7M8.5 19.5h7M9.7 17.5h4.6"
            stroke={style.stroke}
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <circle cx="10.2" cy="7.5" r="1.1" fill={style.shine} opacity="0.85" />
        </svg>
      </span>
    );
  }

  // Xbox Live Gamerscore Emblem
  if (source === 'xbox') {
    return (
      <span
        aria-hidden="true"
        title={title}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[#107C10]/14 dark:bg-[#30D158]/16 ring-1 ring-inset ring-[#107C10]/25"
      >
        <svg viewBox="0 0 24 24" className="h-[19px] w-[19px]" fill="none">
          <circle
            cx="12"
            cy="12"
            r="8.2"
            stroke="#16A34A"
            strokeWidth="1.6"
            fill="#22C55E"
            fillOpacity="0.18"
          />
          <path
            d="M12 6.8 15.6 12 12 17.2 8.4 12 12 6.8Z"
            fill="#16A34A"
            stroke="#15803D"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    );
  }

  // Steam / GOG / Playnite / RetroAchievements Ribboned Medal Emblem
  const isRareTier = tier === 'gold' || tier === 'platinum';
  return (
    <span
      aria-hidden="true"
      title={title}
      className={cn(
        'flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] ring-1 ring-inset',
        isRareTier
          ? 'bg-[#D97706]/14 dark:bg-[#F5A623]/18 ring-[#D97706]/25'
          : 'bg-[var(--accent)]/12 ring-[var(--accent)]/22'
      )}
    >
      <svg viewBox="0 0 24 24" className="h-[19px] w-[19px]" fill="none">
        <path
          d="M8.5 14.3 7.2 20l4.8-2.2L16.8 20l-1.3-5.7"
          stroke={isRareTier ? '#D97706' : 'var(--accent)'}
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle
          cx="12"
          cy="9.5"
          r="5.5"
          fill={isRareTier ? '#FBBF24' : 'var(--accent)'}
          fillOpacity={isRareTier ? '0.28' : '0.2'}
          stroke={isRareTier ? '#D97706' : 'var(--accent)'}
          strokeWidth="1.5"
        />
        <path
          d="m12 6.8.9 1.85 2.05.3-1.48 1.44.35 2.03L12 11.46l-1.82.96.35-2.03L9.05 8.95l2.05-.3L12 6.8Z"
          fill={isRareTier ? '#D97706' : 'var(--accent)'}
        />
      </svg>
    </span>
  );
}

function SourceBadgeIcon({ source }: { source: AchievementSource }) {
  if (source === 'psn') {
    return (
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" aria-hidden="true" fill="none">
        <path
          d="M4.5 3h7v2.8a3.5 3.5 0 0 1-7 0V3Zm3.5 6.3v3M5.5 13h5"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (source === 'xbox') {
    return (
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" aria-hidden="true" fill="none">
        <circle cx="8" cy="8" r="5.8" stroke="currentColor" strokeWidth="1.4" />
        <path d="m5.3 5.5 5.4 5M10.7 5.5l-5.4 5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0" aria-hidden="true" fill="none">
      <circle cx="9.8" cy="6.2" r="2.6" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="4.8" cy="10.8" r="1.8" stroke="currentColor" strokeWidth="1.4" />
      <path d="M6.3 9.7 8 8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

const INITIAL_VISIBLE = 6;

export function GameAchievementsSection({
  achievements,
}: GameAchievementsSectionProps) {
  const { locale, t } = useI18n();
  const [expanded, setExpanded] = useState(false);

  // Strictly show Achievements ONLY when imported from external platforms (Steam, PSN, Xbox, etc.)
  if (!Array.isArray(achievements) || achievements.length === 0) {
    return null;
  }

  const primarySource = achievements[0].source;
  const sourceLabel = t.achievements.sources[primarySource] ?? primarySource;
  const visibleItems = expanded
    ? achievements
    : achievements.slice(0, INITIAL_VISIBLE);
  const hasMore = achievements.length > INITIAL_VISIBLE;

  return (
    <section
      aria-labelledby="achievements-heading"
      data-testid="game-achievements-section"
      className="space-y-3.5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center text-[var(--text-secondary)]">
            <SourceBadgeIcon source={primarySource} />
          </span>
          <h2
            id="achievements-heading"
            className="apple-display text-[18px] font-semibold text-[var(--text-primary)]"
          >
            {t.achievements.sectionTitle}
          </h2>
          <span className="text-[12px] font-medium text-[var(--text-tertiary)]">
            · {interpolate(t.achievements.importedFrom, { source: sourceLabel })}
          </span>
        </div>

        <span className="text-[12.5px] font-medium text-[var(--text-secondary)] tabular-nums">
          {interpolate(t.achievements.unlockedCount, {
            count: achievements.length,
          })}
        </span>
      </div>

      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 overflow-hidden">
        <ul className="divide-y divide-[var(--border-hairline)]">
          {visibleItems.map((item, idx) => {
            const tier = item.tier ?? 'standard';
            const isUltraRare =
              typeof item.rarityPercent === 'number' && item.rarityPercent <= 10;
            return (
              <motion.li
                key={item.id}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.18,
                  delay: Math.min(idx * 0.025, 0.15),
                  ease: APPLE_EASE,
                }}
                className="flex items-start gap-3.5 px-4 py-3.5 transition-colors hover:bg-[var(--bg-hover)]/60"
              >
                <CustomTrophyEmblem
                  source={item.source}
                  tier={tier}
                  iconUrl={item.iconUrl}
                  title={item.title}
                />

                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[14px] font-semibold text-[var(--text-primary)] leading-snug">
                      {item.title}
                    </p>

                    <div className="flex items-center gap-2 text-[11.5px] text-[var(--text-tertiary)] tabular-nums shrink-0">
                      {item.source === 'psn' && (
                        <span className="font-medium text-[var(--text-secondary)]">
                          {t.achievements.tiers[tier]}
                        </span>
                      )}
                      {typeof item.rarityPercent === 'number' && (
                        <span
                          className={cn(
                            'inline-flex items-center gap-1',
                            isUltraRare
                              ? 'font-medium text-[#D97706] dark:text-[#F5A623]'
                              : 'text-[var(--text-tertiary)]'
                          )}
                        >
                          {isUltraRare && (
                            <Sparkles className="h-3 w-3" strokeWidth={2} />
                          )}
                          {interpolate(t.achievements.rareLabel, {
                            percent: item.rarityPercent.toFixed(1),
                          })}
                        </span>
                      )}
                    </div>
                  </div>

                  {item.description && (
                    <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">
                      {item.description}
                    </p>
                  )}

                  {item.unlockedAt && (
                    <p className="pt-0.5 text-[11.5px] text-[var(--text-tertiary)] tabular-nums">
                      {formatLocalizedDate(item.unlockedAt, locale, 'short')}
                    </p>
                  )}
                </div>
              </motion.li>
            );
          })}
        </ul>

        {hasMore && (
          <div className="border-t border-[var(--border-hairline)] px-4 py-2.5">
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
            >
              {expanded ? (
                <>
                  <ChevronUp className="h-3.5 w-3.5" />
                  <span>{t.achievements.showLess}</span>
                </>
              ) : (
                <>
                  <ChevronDown className="h-3.5 w-3.5" />
                  <span>
                    {interpolate(t.achievements.showAll, {
                      count: achievements.length,
                    })}
                  </span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

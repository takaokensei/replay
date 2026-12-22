import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Plus, Sparkles, Trophy } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ACHIEVEMENT_SOURCES,
  ACHIEVEMENT_TIERS,
  type AchievementSource,
  type AchievementTier,
  type GameAchievement,
} from '@/src/lib/games-logic';
import { formatLocalizedDate, interpolate } from '@/src/lib/i18n';
import { useI18n } from '@/src/hooks/useI18n';
import {
  APPLE_EASE,
  APPLE_SPRING,
  APPLE_SPRING_SNAPPY,
} from '@/src/lib/motion';
import {
  createManualGameAchievement,
  inferDefaultAchievementSource,
} from '@/src/lib/trophy-unlock';
import { cn } from '@/src/lib/utils';

interface GameAchievementsSectionProps {
  achievements: GameAchievement[];
  gameTitle?: string;
  gamePlatform?: string;
  onUnlockAchievement?: (achievement: GameAchievement) => Promise<void> | void;
  onCelebrateAchievement?: (achievement: GameAchievement) => void;
}

const ROW_SPARKS: ReadonlyArray<{ x: number; y: number; accent: boolean }> = [
  { x: -18, y: -14, accent: true },
  { x: 0, y: -22, accent: false },
  { x: 18, y: -14, accent: true },
  { x: 20, y: 8, accent: false },
  { x: -20, y: 8, accent: false },
];

function CustomTrophyEmblem({
  source,
  tier = 'standard',
  iconUrl,
  title,
  isUltraRare = false,
  celebrating = false,
  reducedMotion = false,
}: {
  source: AchievementSource;
  tier?: AchievementTier;
  iconUrl?: string | null;
  title: string;
  isUltraRare?: boolean;
  celebrating?: boolean;
  reducedMotion?: boolean;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  const isHighlighted = tier === 'platinum' || isUltraRare;
  const isElevatedTier = tier === 'gold';

  const badgeTone = isHighlighted
    ? 'bg-[var(--accent)]/12 text-[var(--accent)] ring-[var(--accent)]/28'
    : isElevatedTier
      ? 'bg-[var(--text-primary)]/[0.075] text-[var(--text-primary)] ring-[var(--text-primary)]/[0.15]'
      : 'bg-[var(--text-primary)]/[0.045] text-[var(--text-secondary)] ring-[var(--border-hairline)]';

  const emblemBody =
    iconUrl && !imgFailed ? (
      <img
        src={iconUrl}
        alt=""
        aria-hidden="true"
        onError={() => setImgFailed(true)}
        className="h-9 w-9 shrink-0 rounded-[10px] object-cover ring-1 ring-inset ring-[var(--border-hairline)]"
      />
    ) : source === 'psn' ? (
      <span
        aria-hidden="true"
        title={title}
        className={cn(
          'relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-[10px] ring-1 ring-inset',
          badgeTone
        )}
      >
        <svg viewBox="0 0 24 24" className="h-[19px] w-[19px]" fill="none">
          <path
            d="M7 4.5h10v4.2a5 5 0 0 1-10 0V4.5Z"
            fill="currentColor"
            fillOpacity={isHighlighted ? '0.24' : isElevatedTier ? '0.16' : '0.1'}
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <path
            d="M7 6H4.75a1.25 1.25 0 0 0-1.25 1.25v.6A3.4 3.4 0 0 0 6.9 11.25H7M17 6h2.25A1.25 1.25 0 0 1 20.5 7.25v.6a3.4 3.4 0 0 1-3.4 3.4H17"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <path
            d="M12 13.8v3.7M8.5 19.5h7M9.7 17.5h4.6"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          {isHighlighted && (
            <circle cx="10.2" cy="7.5" r="1.05" fill="currentColor" opacity="0.9" />
          )}
        </svg>
      </span>
    ) : source === 'xbox' ? (
      <span
        aria-hidden="true"
        title={title}
        className={cn(
          'relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-[10px] ring-1 ring-inset',
          badgeTone
        )}
      >
        <svg viewBox="0 0 24 24" className="h-[19px] w-[19px]" fill="none">
          <circle
            cx="12"
            cy="12"
            r="8.2"
            stroke="currentColor"
            strokeWidth="1.55"
            fill="currentColor"
            fillOpacity="0.14"
          />
          <path
            d="M12 6.8 15.6 12 12 17.2 8.4 12 12 6.8Z"
            fill="currentColor"
            fillOpacity="0.82"
          />
        </svg>
      </span>
    ) : (
      <span
        aria-hidden="true"
        title={title}
        className={cn(
          'relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-[10px] ring-1 ring-inset',
          badgeTone
        )}
      >
        <svg viewBox="0 0 24 24" className="h-[19px] w-[19px]" fill="none">
          <path
            d="M8.5 14.3 7.2 20l4.8-2.2L16.8 20l-1.3-5.7"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle
            cx="12"
            cy="9.5"
            r="5.5"
            fill="currentColor"
            fillOpacity={isHighlighted ? '0.24' : '0.14'}
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <path
            d="m12 6.8.9 1.85 2.05.3-1.48 1.44.35 2.03L12 11.46l-1.82.96.35-2.03L9.05 8.95l2.05-.3L12 6.8Z"
            fill="currentColor"
          />
        </svg>
      </span>
    );

  return (
    <div className="relative flex h-9 w-9 shrink-0 items-center justify-center">
      {celebrating && !reducedMotion && (
        <>
          <motion.span
            aria-hidden="true"
            initial={{ scale: 0.72, opacity: 0.8 }}
            animate={{ scale: 1.95, opacity: 0 }}
            transition={{ duration: 0.65, ease: APPLE_EASE }}
            className="pointer-events-none absolute inset-0 rounded-[12px] border border-[var(--accent)]"
          />
          {ROW_SPARKS.map((spark, idx) => (
            <motion.span
              key={idx}
              aria-hidden="true"
              initial={{ x: 0, y: 0, scale: 0, opacity: 0.95 }}
              animate={{
                x: spark.x,
                y: spark.y,
                scale: [0, 1, 0],
                opacity: [0, 0.95, 0],
              }}
              transition={{
                duration: 0.56,
                delay: idx * 0.025,
                ease: APPLE_EASE,
              }}
              className={cn(
                'pointer-events-none absolute h-1.5 w-1.5 rounded-full',
                spark.accent
                  ? 'bg-[var(--accent)]'
                  : 'bg-[var(--text-primary)]/60'
              )}
            />
          ))}
        </>
      )}

      <motion.div
        animate={
          celebrating && !reducedMotion
            ? { scale: [1, 1.2, 0.95, 1], rotate: [0, -9, 5, 0] }
            : { scale: 1, rotate: 0 }
        }
        transition={{ duration: 0.5, ease: APPLE_EASE }}
        className="relative overflow-hidden rounded-[10px]"
      >
        {emblemBody}
        {celebrating && !reducedMotion && (
          <motion.span
            aria-hidden="true"
            initial={{ x: '-140%' }}
            animate={{ x: '220%' }}
            transition={{ duration: 0.6, delay: 0.05, ease: APPLE_EASE }}
            className="pointer-events-none absolute inset-y-0 left-0 w-4 -skew-x-18 bg-gradient-to-r from-transparent via-white/55 to-transparent"
          />
        )}
      </motion.div>
    </div>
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
  gamePlatform,
  onUnlockAchievement,
  onCelebrateAchievement,
}: GameAchievementsSectionProps) {
  const { locale, t } = useI18n();
  const prefersReducedMotion = useReducedMotion() ?? false;
  const isPt = locale === 'pt-BR';
  const isJa = locale === 'ja';

  const [expanded, setExpanded] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftDescription, setDraftDescription] = useState('');
  const [draftSource, setDraftSource] = useState<AchievementSource>(() =>
    inferDefaultAchievementSource(gamePlatform)
  );
  const [draftTier, setDraftTier] = useState<AchievementTier>('standard');
  const [submitting, setSubmitting] = useState(false);
  const [celebratingId, setCelebratingId] = useState<string | null>(null);
  const celebrateTimerRef = useRef<number | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDraftSource(inferDefaultAchievementSource(gamePlatform));
  }, [gamePlatform]);

  useEffect(() => {
    if (composerOpen) {
      titleInputRef.current?.focus();
    }
  }, [composerOpen]);

  useEffect(() => {
    return () => {
      if (celebrateTimerRef.current !== null) {
        window.clearTimeout(celebrateTimerRef.current);
      }
    };
  }, []);

  const triggerRowCelebration = (item: GameAchievement, notifyGlobal: boolean) => {
    if (celebrateTimerRef.current !== null) {
      window.clearTimeout(celebrateTimerRef.current);
    }
    setCelebratingId(null);
    window.requestAnimationFrame(() => {
      setCelebratingId(item.id);
    });
    celebrateTimerRef.current = window.setTimeout(() => {
      setCelebratingId((prev) => (prev === item.id ? null : prev));
    }, 1450);

    if (notifyGlobal) {
      onCelebrateAchievement?.(item);
    }
  };

  const canUnlock = Boolean(onUnlockAchievement);
  const list = Array.isArray(achievements) ? achievements : [];

  if (list.length === 0 && !canUnlock) {
    return null;
  }

  const primarySource =
    list[0]?.source ?? inferDefaultAchievementSource(gamePlatform);
  const sourceLabel = t.achievements.sources[primarySource] ?? primarySource;
  const visibleItems = expanded ? list : list.slice(0, INITIAL_VISIBLE);
  const hasMore = list.length > INITIAL_VISIBLE;

  const copy = isJa
    ? {
        addButton: 'トロフィーを解除',
        cancel: 'キャンセル',
        submit: '解除する',
        titlePlaceholder: '実績・トロフィー名',
        descPlaceholder: '説明（任意）',
        emptyHint: '獲得した実績やトロフィーを記録してコレクションに残せます。',
        celebrateAria: (name: string) => `${name} の解除アニメーションを再生`,
        tierLabel: 'ランク',
        sourceLabel: 'プラットフォーム',
      }
    : isPt
      ? {
          addButton: 'Desbloquear conquista',
          cancel: 'Cancelar',
          submit: 'Desbloquear',
          titlePlaceholder: 'Nome do troféu ou conquista',
          descPlaceholder: 'Descrição curta (opcional)',
          emptyHint:
            'Registre troféus e conquistas desbloqueadas neste jogo para acompanhar seu progresso.',
          celebrateAria: (name: string) =>
            `Celebrar conquista ${name}`,
          tierLabel: 'Categoria',
          sourceLabel: 'Plataforma',
        }
      : {
          addButton: 'Unlock trophy',
          cancel: 'Cancel',
          submit: 'Unlock',
          titlePlaceholder: 'Trophy or achievement name',
          descPlaceholder: 'Short description (optional)',
          emptyHint:
            'Record unlocked trophies and achievements for this title to track your progress.',
          celebrateAria: (name: string) => `Celebrate achievement ${name}`,
          tierLabel: 'Tier',
          sourceLabel: 'Platform',
        };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!onUnlockAchievement || submitting) return;

    const created = createManualGameAchievement({
      title: draftTitle,
      description: draftDescription,
      source: draftSource,
      tier: draftTier,
    });
    if (!created) return;

    setSubmitting(true);
    try {
      await onUnlockAchievement(created);
      setDraftTitle('');
      setDraftDescription('');
      setDraftTier('standard');
      setComposerOpen(false);
      triggerRowCelebration(created, true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-labelledby="achievements-heading"
      data-testid="game-achievements-section"
      className="space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 min-w-0">
          <span className="inline-flex items-center gap-2 shrink-0">
            <span className="inline-flex items-center text-[var(--text-tertiary)]">
              {list.length > 0 ? (
                <SourceBadgeIcon source={primarySource} />
              ) : (
                <Trophy className="h-3.5 w-3.5" strokeWidth={1.85} />
              )}
            </span>
            <h2
              id="achievements-heading"
              className="apple-display text-[19px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]"
            >
              {t.achievements.sectionTitle}
            </h2>
          </span>
          {list.length > 0 && (
            <span className="text-[12.5px] text-[var(--text-tertiary)]">
              · {interpolate(t.achievements.importedFrom, { source: sourceLabel })}
            </span>
          )}
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {list.length > 0 && (
            <span
              data-testid="achievements-unlocked-count"
              className="text-[12.5px] font-medium text-[var(--text-tertiary)] tabular-nums"
            >
              {interpolate(t.achievements.unlockedCount, {
                count: list.length,
              })}
            </span>
          )}

          {canUnlock && (
            <motion.button
              type="button"
              whileHover={prefersReducedMotion ? undefined : { scale: 1.02 }}
              whileTap={prefersReducedMotion ? undefined : { scale: 0.96 }}
              transition={APPLE_SPRING_SNAPPY}
              data-testid="unlock-achievement-toggle"
              aria-expanded={composerOpen}
              onClick={() => setComposerOpen((prev) => !prev)}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/75 px-3 text-[12.5px] font-medium text-[var(--accent)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2.2} />
              <span>{copy.addButton}</span>
            </motion.button>
          )}
        </div>
      </div>

      {/* Animated Inline Unlock Composer */}
      <AnimatePresence initial={false}>
        {composerOpen && canUnlock && (
          <motion.form
            key="achievement-composer"
            data-testid="unlock-achievement-form"
            onSubmit={handleSubmit}
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, height: 0, y: -6 }
            }
            animate={
              prefersReducedMotion
                ? { opacity: 1 }
                : { opacity: 1, height: 'auto', y: 0 }
            }
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, height: 0, y: -4 }
            }
            transition={{ duration: 0.22, ease: APPLE_EASE }}
            className="overflow-hidden"
          >
            <div className="space-y-3 rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-inset)]/65 dark:bg-[var(--bg-subtle)]/35 p-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_auto] gap-2.5">
                <input
                  ref={titleInputRef}
                  type="text"
                  required
                  maxLength={120}
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  placeholder={copy.titlePlaceholder}
                  aria-label={copy.titlePlaceholder}
                  data-testid="unlock-achievement-title-input"
                  className="h-9 min-w-0 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[13.5px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/35"
                />
                <select
                  aria-label={copy.tierLabel}
                  data-testid="unlock-achievement-tier-select"
                  value={draftTier}
                  onChange={(e) =>
                    setDraftTier(e.target.value as AchievementTier)
                  }
                  className="h-9 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[12.5px] font-medium text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/35 cursor-pointer"
                >
                  {ACHIEVEMENT_TIERS.map((tier) => (
                    <option key={tier} value={tier}>
                      {t.achievements.tiers[tier]}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={copy.sourceLabel}
                  data-testid="unlock-achievement-source-select"
                  value={draftSource}
                  onChange={(e) =>
                    setDraftSource(e.target.value as AchievementSource)
                  }
                  className="h-9 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[12.5px] font-medium text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/35 cursor-pointer"
                >
                  {ACHIEVEMENT_SOURCES.map((src) => (
                    <option key={src} value={src}>
                      {t.achievements.sources[src]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <input
                  type="text"
                  maxLength={240}
                  value={draftDescription}
                  onChange={(e) => setDraftDescription(e.target.value)}
                  placeholder={copy.descPlaceholder}
                  aria-label={copy.descPlaceholder}
                  data-testid="unlock-achievement-desc-input"
                  className="h-9 min-w-0 flex-1 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/35"
                />

                <div className="flex items-center justify-end gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setComposerOpen(false)}
                    className="h-9 rounded-full px-3 text-[12.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    {copy.cancel}
                  </button>
                  <motion.button
                    type="submit"
                    disabled={submitting || !draftTitle.trim()}
                    whileTap={prefersReducedMotion ? undefined : { scale: 0.96 }}
                    transition={APPLE_SPRING_SNAPPY}
                    data-testid="unlock-achievement-submit"
                    className="replay-primary-pill inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-[12.5px] font-semibold disabled:opacity-45 cursor-pointer"
                  >
                    <Trophy className="h-3.5 w-3.5" strokeWidth={2} />
                    <span>{copy.submit}</span>
                  </motion.button>
                </div>
              </div>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      {list.length === 0 ? (
        <p className="py-1 text-[13.5px] leading-relaxed text-[var(--text-secondary)]">
          {copy.emptyHint}
        </p>
      ) : (
        <div className="border-t border-b border-[var(--border-hairline)]">
          <ul className="divide-y divide-[var(--border-hairline)]">
            <AnimatePresence initial={false}>
              {visibleItems.map((item, idx) => {
                const tier = item.tier ?? 'standard';
                const isUltraRare =
                  typeof item.rarityPercent === 'number' &&
                  item.rarityPercent <= 10;
                const isCelebrating = celebratingId === item.id;

                return (
                  <motion.li
                    key={item.id}
                    layout={!prefersReducedMotion}
                    initial={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, y: -8, scale: 0.985 }
                    }
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, y: -4, scale: 0.98 }
                    }
                    transition={
                      isCelebrating && !prefersReducedMotion
                        ? APPLE_SPRING
                        : {
                            duration: 0.2,
                            delay: Math.min(idx * 0.02, 0.12),
                            ease: APPLE_EASE,
                          }
                    }
                    className={cn(
                      'group/ach relative flex items-start gap-3.5 rounded-xl px-2.5 -mx-2.5 py-3.5 transition-colors hover:bg-[var(--bg-hover)]/55',
                      isCelebrating && 'bg-[var(--accent)]/[0.07]'
                    )}
                  >
                    <motion.button
                      type="button"
                      whileHover={prefersReducedMotion ? undefined : { scale: 1.08 }}
                      whileTap={prefersReducedMotion ? undefined : { scale: 0.92 }}
                      transition={APPLE_SPRING_SNAPPY}
                      onClick={() => triggerRowCelebration(item, true)}
                      aria-label={copy.celebrateAria(item.title)}
                      data-testid={`achievement-celebrate-${item.id}`}
                      className="rounded-[10px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)]"
                    >
                      <CustomTrophyEmblem
                        source={item.source}
                        tier={tier}
                        iconUrl={item.iconUrl}
                        title={item.title}
                        isUltraRare={isUltraRare}
                        celebrating={isCelebrating}
                        reducedMotion={prefersReducedMotion}
                      />
                    </motion.button>

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[14px] font-semibold text-[var(--text-primary)] leading-snug">
                          {item.title}
                        </p>

                        <div className="flex items-center gap-2 text-[11.5px] text-[var(--text-tertiary)] tabular-nums shrink-0">
                          {tier !== 'standard' && (
                            <span
                              className={cn(
                                'font-medium',
                                tier === 'platinum'
                                  ? 'text-[var(--accent)]'
                                  : 'text-[var(--text-secondary)]'
                              )}
                            >
                              {t.achievements.tiers[tier]}
                            </span>
                          )}
                          {typeof item.rarityPercent === 'number' && (
                            <span
                              className={cn(
                                isUltraRare
                                  ? 'font-medium text-[var(--accent)]'
                                  : 'text-[var(--text-tertiary)]'
                              )}
                            >
                              {interpolate(t.achievements.rareLabel, {
                                percent: item.rarityPercent.toFixed(1),
                              })}
                            </span>
                          )}
                          {isCelebrating && (
                            <motion.span
                              initial={
                                prefersReducedMotion
                                  ? { opacity: 0 }
                                  : { opacity: 0, scale: 0.7 }
                              }
                              animate={{ opacity: 1, scale: 1 }}
                              exit={{ opacity: 0 }}
                              transition={APPLE_SPRING_SNAPPY}
                              className="inline-flex items-center text-[var(--accent)]"
                              aria-hidden="true"
                            >
                              <Sparkles className="h-3.5 w-3.5" />
                            </motion.span>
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
            </AnimatePresence>
          </ul>
        </div>
      )}

      {hasMore && (
        <div className="pt-0.5">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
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
                    count: list.length,
                  })}
                </span>
              </>
            )}
          </button>
        </div>
      )}
    </section>
  );
}

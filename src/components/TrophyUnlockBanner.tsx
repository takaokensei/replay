import { useEffect, useState } from 'react';
import { Award, Trophy, X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useI18n } from '@/src/hooks/useI18n';
import { APPLE_EASE, APPLE_SPRING_SNAPPY } from '@/src/lib/motion';
import type { TrophyUnlockEvent } from '@/src/lib/trophy-unlock';
import { cn } from '@/src/lib/utils';

interface TrophyUnlockBannerProps {
  event: TrophyUnlockEvent | null;
  onDismiss: () => void;
  durationMs?: number;
}

const SPARK_VECTORS: ReadonlyArray<{ x: number; y: number; scale: number; accent: boolean }> = [
  { x: -24, y: -18, scale: 1, accent: true },
  { x: 0, y: -27, scale: 0.9, accent: false },
  { x: 24, y: -18, scale: 1, accent: true },
  { x: 27, y: 8, scale: 0.85, accent: false },
  { x: -27, y: 8, scale: 0.85, accent: false },
  { x: 0, y: 26, scale: 0.9, accent: true },
];

/**
 * Apple Game Center / macOS Tahoe floating Liquid Glass celebration banner
 * shown whenever a user unlocks a game trophy/achievement or reaches a new
 * library milestone tier. Strictly adheres to REPLAY neutral + Apple Blue tokens.
 */
export function TrophyUnlockBanner({
  event,
  onDismiss,
  durationMs = 4600,
}: TrophyUnlockBannerProps) {
  const { locale, t } = useI18n();
  const prefersReducedMotion = useReducedMotion();
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (!event || paused) return;
    const timer = window.setTimeout(onDismiss, durationMs);
    return () => window.clearTimeout(timer);
  }, [event, paused, durationMs, onDismiss]);

  const isPt = locale === 'pt-BR';
  const isJa = locale === 'ja';

  const kickerLabel = (() => {
    if (!event) return '';
    if (event.kind === 'milestone') {
      if (isJa) return 'マイルストーン達成';
      return isPt ? 'Marco desbloqueado' : 'Milestone unlocked';
    }
    if (event.source === 'psn') {
      if (isJa) return 'トロフィー獲得';
      return isPt ? 'Troféu desbloqueado' : 'Trophy unlocked';
    }
    if (isJa) return '実績を解除';
    return isPt ? 'Conquista desbloqueada' : 'Achievement unlocked';
  })();

  const tierText =
    event?.kind === 'achievement' && event.tier && event.tier !== 'standard'
      ? t.achievements.tiers[event.tier]
      : event?.kind === 'milestone'
        ? event.tierLabel
        : null;

  const isHighTier =
    event?.kind === 'milestone' ||
    event?.tier === 'platinum' ||
    (typeof event?.rarityPercent === 'number' && event.rarityPercent <= 10);

  return (
    <div
      aria-live="polite"
      aria-atomic="true"
      className="pointer-events-none fixed inset-x-0 top-4 sm:top-5 z-50 flex justify-center px-4"
    >
      <AnimatePresence mode="wait">
        {event && (
          <motion.div
            key={event.id}
            role="status"
            data-testid="trophy-unlock-banner"
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
            onFocus={() => setPaused(true)}
            onBlur={() => setPaused(false)}
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: -26, scale: 0.92 }
            }
            animate={
              prefersReducedMotion
                ? { opacity: 1 }
                : { opacity: 1, y: 0, scale: 1 }
            }
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: -18, scale: 0.95 }
            }
            transition={
              prefersReducedMotion
                ? { duration: 0.14 }
                : {
                    type: 'spring',
                    stiffness: 420,
                    damping: 29,
                    mass: 0.85,
                  }
            }
            className="replay-glass-popover pointer-events-auto relative flex w-full max-w-[400px] items-center gap-3.5 overflow-hidden rounded-[22px] px-4 py-3.5 shadow-[0_20px_50px_rgba(0,0,0,0.28)]"
          >
            {/* Subtle diagonal metallic light-sweep across the Liquid Glass surface */}
            {!prefersReducedMotion && (
              <motion.span
                aria-hidden="true"
                initial={{ x: '-140%' }}
                animate={{ x: '260%' }}
                transition={{ duration: 0.95, delay: 0.14, ease: APPLE_EASE }}
                className="pointer-events-none absolute inset-y-0 left-0 w-24 -skew-x-18 bg-gradient-to-r from-transparent via-white/22 to-transparent dark:via-white/12"
              />
            )}

            {/* Sculpted Animated Emblem with Concentric Pulse Ring & Micro-Sparks */}
            <div className="relative flex h-11 w-11 shrink-0 items-center justify-center">
              {!prefersReducedMotion && (
                <>
                  <motion.span
                    aria-hidden="true"
                    initial={{ scale: 0.65, opacity: 0.72 }}
                    animate={{ scale: 1.85, opacity: 0 }}
                    transition={{ duration: 0.75, delay: 0.08, ease: APPLE_EASE }}
                    className="pointer-events-none absolute inset-0 rounded-full border border-[var(--accent)]"
                  />
                  <motion.span
                    aria-hidden="true"
                    initial={{ scale: 0.75, opacity: 0.45 }}
                    animate={{ scale: 1.5, opacity: 0 }}
                    transition={{ duration: 0.62, delay: 0.18, ease: APPLE_EASE }}
                    className="pointer-events-none absolute inset-0 rounded-full border border-[var(--text-primary)]/45"
                  />
                  {SPARK_VECTORS.map((spark, idx) => (
                    <motion.span
                      key={idx}
                      aria-hidden="true"
                      initial={{ x: 0, y: 0, scale: 0, opacity: 0.95 }}
                      animate={{
                        x: spark.x,
                        y: spark.y,
                        scale: [0, spark.scale, 0],
                        opacity: [0, 0.95, 0],
                      }}
                      transition={{
                        duration: 0.68,
                        delay: 0.08 + idx * 0.02,
                        ease: APPLE_EASE,
                      }}
                      className={cn(
                        'pointer-events-none absolute h-1.5 w-1.5 rounded-full',
                        spark.accent
                          ? 'bg-[var(--accent)]'
                          : 'bg-[var(--text-primary)]/65'
                      )}
                    />
                  ))}
                </>
              )}

              <motion.div
                initial={
                  prefersReducedMotion
                    ? { scale: 1 }
                    : { scale: 0.45, rotate: -14 }
                }
                animate={
                  prefersReducedMotion
                    ? { scale: 1 }
                    : { scale: [0.45, 1.14, 1], rotate: [-14, 6, 0] }
                }
                transition={{
                  duration: 0.52,
                  delay: 0.05,
                  ease: APPLE_EASE,
                }}
                className={cn(
                  'relative flex h-11 w-11 items-center justify-center rounded-[14px] ring-1 ring-inset',
                  isHighTier
                    ? 'bg-[var(--accent)] text-white ring-white/25 shadow-[0_6px_18px_rgba(10,132,255,0.34)]'
                    : 'bg-[var(--accent)]/14 text-[var(--accent)] ring-[var(--accent)]/30'
                )}
              >
                {event.kind === 'milestone' ? (
                  <Award className="h-5 w-5" strokeWidth={2} />
                ) : (
                  <Trophy className="h-5 w-5" strokeWidth={2} />
                )}
              </motion.div>
            </div>

            {/* Text Lockup */}
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.01em] text-[var(--accent)]">
                <span>{kickerLabel}</span>
                {tierText && (
                  <>
                    <span aria-hidden="true" className="text-[var(--text-tertiary)]">
                      ·
                    </span>
                    <span className="text-[var(--text-secondary)]">{tierText}</span>
                  </>
                )}
              </div>
              <p className="truncate text-[14px] font-semibold leading-snug text-[var(--text-primary)]">
                {event.title}
              </p>
              {event.subtitle && (
                <p className="truncate text-[12px] text-[var(--text-secondary)]">
                  {event.subtitle}
                </p>
              )}
            </div>

            {/* Dismiss Button */}
            <motion.button
              type="button"
              whileTap={prefersReducedMotion ? undefined : { scale: 0.9 }}
              transition={APPLE_SPRING_SNAPPY}
              onClick={onDismiss}
              aria-label={t.library.closeNotice}
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              <X className="h-3.5 w-3.5" strokeWidth={2} />
            </motion.button>

            {/* Quiet Countdown Hairline */}
            {!prefersReducedMotion && !paused && (
              <motion.span
                aria-hidden="true"
                initial={{ scaleX: 1 }}
                animate={{ scaleX: 0 }}
                transition={{ duration: durationMs / 1000, ease: 'linear' }}
                className="pointer-events-none absolute inset-x-4 bottom-0 h-[2px] origin-left rounded-full bg-[var(--accent)]/55"
              />
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

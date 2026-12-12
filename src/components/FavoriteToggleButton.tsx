import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Heart } from 'lucide-react';
import { APPLE_EASE } from '@/src/lib/motion';
import { cn } from '@/src/lib/utils';

export type FavoriteToggleVariant = 'overlay' | 'row' | 'toolbar';

interface FavoriteToggleButtonProps {
  isFavorite: boolean;
  onToggle: () => void;
  ariaLabel: string;
  variant?: FavoriteToggleVariant;
  testId?: string;
  className?: string;
}

const FAVORITE_SPRING_ON = {
  type: 'spring' as const,
  stiffness: 520,
  damping: 16,
  mass: 0.62,
};

const FAVORITE_SPRING_OFF = {
  type: 'spring' as const,
  stiffness: 560,
  damping: 32,
  mass: 0.7,
};

const FAVORITE_TAP_SPRING = {
  type: 'spring' as const,
  stiffness: 640,
  damping: 26,
  mass: 0.55,
};

/**
 * Apple HIG Favorite Toggle Button powered by motion/react spring physics.
 * - Compositor-only transform & opacity animations
 * - Interruptible underdamped spring bounce + subtle radial halo ONLY on false -> true transition
 * - Strictly honors prefers-reduced-motion via useReducedMotion()
 */
export function FavoriteToggleButton({
  isFavorite,
  onToggle,
  ariaLabel,
  variant = 'overlay',
  testId,
  className,
}: FavoriteToggleButtonProps) {
  const prefersReducedMotion = useReducedMotion();
  const prevFavoriteRef = useRef(isFavorite);
  const [burstKey, setBurstKey] = useState(0);
  const [pulsePhase, setPulsePhase] = useState<'idle' | 'activated' | 'deactivated'>(
    'idle'
  );

  useEffect(() => {
    const wasFavorite = prevFavoriteRef.current;
    prevFavoriteRef.current = isFavorite;
    if (wasFavorite === isFavorite) return;

    if (isFavorite) {
      setPulsePhase('activated');
      setBurstKey((prev) => prev + 1);
    } else {
      setPulsePhase('deactivated');
    }
  }, [isFavorite]);

  const iconSizeClass =
    variant === 'toolbar'
      ? 'h-[16px] w-[16px]'
      : variant === 'row'
        ? 'h-4 w-4'
        : 'h-[15px] w-[15px]';

  const heartElement = (
    <span className="relative inline-flex items-center justify-center">
      {/* Subtle Apple Blue radial halo burst strictly on false -> true */}
      {!prefersReducedMotion && (
        <AnimatePresence>
          {burstKey > 0 && isFavorite && (
            <motion.span
              key={`fav-burst-${burstKey}`}
              aria-hidden="true"
              initial={{ scale: 0.72, opacity: 0.55 }}
              animate={{ scale: 1.65, opacity: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.34, ease: APPLE_EASE }}
              className="pointer-events-none absolute inset-[-4px] rounded-full border-[1.5px] border-[var(--favorite)]"
            />
          )}
        </AnimatePresence>
      )}

      <motion.span
        key={
          prefersReducedMotion
            ? 'fav-static'
            : `fav-${isFavorite ? 'on' : 'off'}-${burstKey}`
        }
        initial={
          prefersReducedMotion || pulsePhase === 'idle'
            ? false
            : pulsePhase === 'activated'
              ? { scale: 0.62 }
              : { scale: 0.9 }
        }
        animate={{ scale: 1 }}
        transition={
          prefersReducedMotion
            ? { duration: 0.01 }
            : isFavorite
              ? FAVORITE_SPRING_ON
              : FAVORITE_SPRING_OFF
        }
        className="relative z-10 inline-flex items-center justify-center"
      >
        <Heart
          className={cn(
            iconSizeClass,
            'transition-colors duration-150',
            isFavorite
              ? variant === 'overlay'
                ? 'fill-white text-white'
                : 'fill-[var(--favorite)] text-[var(--favorite)]'
              : variant === 'overlay'
                ? 'text-white/95'
                : variant === 'toolbar'
                  ? 'text-[var(--text-primary)]/80'
                  : 'text-[var(--text-secondary)]'
          )}
          strokeWidth={isFavorite ? 2 : 1.9}
        />
      </motion.span>
    </span>
  );

  if (variant === 'overlay') {
    return (
      <motion.button
        type="button"
        data-testid={testId}
        onClick={onToggle}
        aria-label={ariaLabel}
        aria-pressed={isFavorite}
        whileTap={prefersReducedMotion ? undefined : { scale: 0.84 }}
        transition={FAVORITE_TAP_SPRING}
        className={cn(
          'replay-tv-secondary-action absolute right-0.5 top-0.5 sm:right-2 sm:top-2 inline-flex h-11 w-11 sm:h-8 sm:w-8 items-center justify-center rounded-full transition-opacity duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
          isFavorite
            ? 'opacity-95 hover:opacity-100'
            : 'opacity-80 lg:opacity-0 lg:group-hover:opacity-100 focus-visible:opacity-100',
          className
        )}
      >
        <span
          className={cn(
            'inline-flex h-7 w-7 items-center justify-center rounded-full backdrop-blur-md transition-[background-color,box-shadow] duration-150',
            isFavorite
              ? 'bg-black/46 ring-1 ring-inset ring-white/24 shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_3px_10px_rgba(0,0,0,0.34)] hover:bg-black/62'
              : 'bg-black/42 ring-1 ring-inset ring-white/20 shadow-[0_3px_10px_rgba(0,0,0,0.28)] hover:bg-black/62'
          )}
        >
          {heartElement}
        </span>
      </motion.button>
    );
  }

  if (variant === 'toolbar') {
    return (
      <motion.button
        type="button"
        data-testid={testId}
        onClick={onToggle}
        aria-label={ariaLabel}
        aria-pressed={isFavorite}
        whileTap={prefersReducedMotion ? undefined : { scale: 0.86 }}
        transition={FAVORITE_TAP_SPRING}
        className={cn(
          'inline-flex h-[30px] w-[32px] items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
          className
        )}
      >
        {heartElement}
      </motion.button>
    );
  }

  return (
    <motion.button
      type="button"
      data-testid={testId}
      onClick={onToggle}
      aria-label={ariaLabel}
      aria-pressed={isFavorite}
      whileTap={prefersReducedMotion ? undefined : { scale: 0.84 }}
      transition={FAVORITE_TAP_SPRING}
      className={cn(
        'inline-flex h-8 w-8 items-center justify-center rounded-full transition-[opacity,background-color] duration-150 cursor-pointer hover:bg-[var(--bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
        isFavorite
          ? 'opacity-100'
          : 'opacity-45 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100',
        className
      )}
    >
      {heartElement}
    </motion.button>
  );
}

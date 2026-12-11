// Motion primitives inspired by Apple WWDC Fluid Interfaces & emilkowalski/skills (animate / apple-design).
// Principles: compositor-only properties (transform, opacity), swift-out easing, interruptible springs, < 300ms feel.

export const APPLE_EASE = [0.23, 1, 0.32, 1] as const;

export const APPLE_SPRING = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 36,
  mass: 0.9,
};

export const APPLE_SPRING_GENTLE = {
  type: 'spring' as const,
  stiffness: 340,
  damping: 32,
  mass: 0.95,
};

export const APPLE_SPRING_SNAPPY = {
  type: 'spring' as const,
  stiffness: 560,
  damping: 38,
  mass: 0.75,
};

export const APPLE_TRANSITION_FAST = {
  duration: 0.18,
  ease: APPLE_EASE,
} as const;

export const APPLE_TRANSITION_VIEW = {
  duration: 0.24,
  ease: APPLE_EASE,
} as const;

export type ScrollEdgeMode = 'detail' | 'profile' | 'library';

export function getScrollEdgeRange(mode: ScrollEdgeMode): {
  startPx: number;
  endPx: number;
} {
  if (mode === 'library') {
    return { startPx: 8, endPx: 72 };
  }
  // On hero-backed Detail and Profile views, keep the top edge crystal clear while
  // viewing the hero artwork, then feather in softly as content scrolls past the hero.
  return { startPx: 96, endPx: 260 };
}

/**
 * Computes a continuous cubic-smoothstep opacity [0..1] for the macOS Tahoe soft scroll-edge effect.
 * Zero-derivative start and end prevents any perceptible pop or hard band over artwork.
 */
export function computeScrollEdgeProgress(
  scrollTop: number,
  startPx: number,
  endPx: number
): number {
  if (!Number.isFinite(scrollTop) || scrollTop <= startPx) {
    return 0;
  }
  if (!Number.isFinite(endPx) || endPx <= startPx) {
    return 1;
  }
  const linear = Math.min(1, Math.max(0, (scrollTop - startPx) / (endPx - startPx)));
  const smooth = linear * linear * (3 - 2 * linear);
  return Math.round(smooth * 1000) / 1000;
}


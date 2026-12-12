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

export function getCollapsedTitleRange(mode: ScrollEdgeMode): {
  startPx: number;
  endPx: number;
} {
  if (mode === 'library') {
    return { startPx: 48, endPx: 108 };
  }
  if (mode === 'profile') {
    return { startPx: 150, endPx: 230 };
  }
  return { startPx: 180, endPx: 270 };
}

/**
 * Computes continuous [0..1] reveal progress for the scrolled inline title in the
 * floating macOS Tahoe toolbar (appears smoothly once the large page title scrolls away).
 */
export function computeCollapsedTitleProgress(
  scrollTop: number,
  mode: ScrollEdgeMode
): number {
  const { startPx, endPx } = getCollapsedTitleRange(mode);
  return computeScrollEdgeProgress(scrollTop, startPx, endPx);
}

export interface ToolbarSyncStateLike {
  phase: 'local' | 'synced' | 'syncing' | 'queued' | 'offline' | 'error';
  pendingCount: number;
}

/**
 * Apple HIG calm-chrome rule: keep the top toolbar free of idle status telemetry.
 * Surface the standalone sync capsule only when syncing, queued, offline, or in error.
 */
export function shouldShowSyncBadgeInToolbar(
  sync?: ToolbarSyncStateLike | null
): boolean {
  if (!sync) return false;
  if (sync.pendingCount > 0) return true;
  return (
    sync.phase === 'syncing' ||
    sync.phase === 'queued' ||
    sync.phase === 'offline' ||
    sync.phase === 'error'
  );
}



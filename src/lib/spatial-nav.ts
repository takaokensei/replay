/**
 * Pure 2D spatial navigation & Android TV / Gamepad input resolution engine.
 *
 * Designed for 10-foot living-room navigation (Android TV Leanback, Google TV,
 * Fire TV, Shield TV, Apple TV style) as well as keyboard/gamepad users on
 * Linux, macOS, Windows, and Android.
 */

export type SpatialDirection = 'up' | 'down' | 'left' | 'right';

export type TvInputAction =
  | SpatialDirection
  | 'confirm'
  | 'back'
  | 'playPause'
  | 'menu'
  | 'prevTab'
  | 'nextTab';

export interface SpatialRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface SpatialCandidate<T = unknown> {
  id: T;
  rect: SpatialRect;
}

function centerX(rect: SpatialRect): number {
  return rect.left + rect.width / 2;
}

function centerY(rect: SpatialRect): number {
  return rect.top + rect.height / 2;
}

function spanOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

/**
 * Finds the best geometric neighbor for D-pad navigation in a 2D layout.
 *
 * Scoring prioritizes:
 * 1. Elements strictly ahead in the chosen direction.
 * 2. Elements whose perpendicular span overlaps the origin (staying in the same
 *    row/column in a grid or list).
 * 3. Shortest primary-axis edge gap + weighted perpendicular alignment distance.
 */
export function findNextSpatialCandidate<T>(
  origin: SpatialRect,
  candidates: SpatialCandidate<T>[],
  direction: SpatialDirection
): SpatialCandidate<T> | null {
  if (!candidates.length || origin.width <= 0 || origin.height <= 0) {
    return null;
  }

  const originCx = centerX(origin);
  const originCy = centerY(origin);
  const isHorizontal = direction === 'left' || direction === 'right';

  let bestInBand: { candidate: SpatialCandidate<T>; score: number } | null = null;
  let bestFallback: { candidate: SpatialCandidate<T>; score: number } | null = null;

  for (const candidate of candidates) {
    const rect = candidate.rect;
    if (rect.width <= 0 || rect.height <= 0) continue;

    // Skip candidates with identical bounds (same element)
    if (
      Math.abs(rect.left - origin.left) < 1 &&
      Math.abs(rect.top - origin.top) < 1 &&
      Math.abs(rect.width - origin.width) < 1 &&
      Math.abs(rect.height - origin.height) < 1
    ) {
      continue;
    }

    const candCx = centerX(rect);
    const candCy = centerY(rect);

    const dx = candCx - originCx;
    const dy = candCy - originCy;

    let primaryCenterDelta = 0;
    let primaryEdgeGap = 0;
    let perpCenterDelta = 0;
    let perpOverlap = 0;

    if (direction === 'right') {
      if (dx <= 2) continue;
      if (rect.right <= origin.right + 1 && rect.left <= origin.left + 1) continue;
      primaryCenterDelta = dx;
      primaryEdgeGap = Math.max(0, rect.left - origin.right);
      perpCenterDelta = Math.abs(dy);
      perpOverlap = spanOverlap(origin.top, origin.bottom, rect.top, rect.bottom);
    } else if (direction === 'left') {
      if (dx >= -2) continue;
      if (rect.left >= origin.left - 1 && rect.right >= origin.right - 1) continue;
      primaryCenterDelta = -dx;
      primaryEdgeGap = Math.max(0, origin.left - rect.right);
      perpCenterDelta = Math.abs(dy);
      perpOverlap = spanOverlap(origin.top, origin.bottom, rect.top, rect.bottom);
    } else if (direction === 'down') {
      if (dy <= 2) continue;
      if (rect.bottom <= origin.bottom + 1 && rect.top <= origin.top + 1) continue;
      primaryCenterDelta = dy;
      primaryEdgeGap = Math.max(0, rect.top - origin.bottom);
      perpCenterDelta = Math.abs(dx);
      perpOverlap = spanOverlap(origin.left, origin.right, rect.left, rect.right);
    } else {
      // up
      if (dy >= -2) continue;
      if (rect.top >= origin.top - 1 && rect.bottom >= origin.bottom - 1) continue;
      primaryCenterDelta = -dy;
      primaryEdgeGap = Math.max(0, origin.top - rect.bottom);
      perpCenterDelta = Math.abs(dx);
      perpOverlap = spanOverlap(origin.left, origin.right, rect.left, rect.right);
    }

    // Prefer candidates in the direct visual corridor (perpendicular overlap)
    const originPerpSpan = isHorizontal ? origin.height : origin.width;
    const inCorridor = perpOverlap > Math.min(8, originPerpSpan * 0.15);

    // Weighted distance: edge gap matters most, perpendicular drift penalized strongly
    const score =
      primaryEdgeGap * 1.15 +
      primaryCenterDelta * 0.25 +
      perpCenterDelta * (inCorridor ? 1.8 : 2.9);

    if (inCorridor) {
      if (!bestInBand || score < bestInBand.score) {
        bestInBand = { candidate, score };
      }
    } else {
      // Constrain off-axis search to a generous 72-degree cone so extreme side elements
      // do not hijack vertical navigation unless nothing closer exists
      if (perpCenterDelta <= primaryCenterDelta * 3.1) {
        if (!bestFallback || score < bestFallback.score) {
          bestFallback = { candidate, score };
        }
      }
    }
  }

  if (bestInBand) {
    // Only override an in-corridor match with an off-axis candidate if the off-axis
    // element is drastically closer (e.g., jumping from a narrow button to an adjacent row)
    if (bestFallback && bestFallback.score * 1.85 < bestInBand.score) {
      return bestFallback.candidate;
    }
    return bestInBand.candidate;
  }

  return bestFallback?.candidate ?? null;
}

/**
 * Maps standard keyboard keys and Android TV / Smart TV remote keyCodes to semantic TV actions.
 */
export function resolveTvKeyAction(event: {
  key: string;
  keyCode?: number;
  code?: string;
}): TvInputAction | null {
  const { key, keyCode, code } = event;

  if (key === 'ArrowUp' || key === 'Up' || key === 'DPAD_UP' || keyCode === 19) {
    return 'up';
  }
  if (key === 'ArrowDown' || key === 'Down' || key === 'DPAD_DOWN' || keyCode === 20) {
    return 'down';
  }
  if (key === 'ArrowLeft' || key === 'Left' || key === 'DPAD_LEFT' || keyCode === 21) {
    return 'left';
  }
  if (key === 'ArrowRight' || key === 'Right' || key === 'DPAD_RIGHT' || keyCode === 22) {
    return 'right';
  }
  if (
    key === 'Select' ||
    key === 'DPAD_CENTER' ||
    code === 'NumpadEnter' ||
    keyCode === 23
  ) {
    return 'confirm';
  }
  if (
    key === 'GoBack' ||
    key === 'BrowserBack' ||
    key === 'XF86Back' ||
    key === 'Back' ||
    key === 'Escape' ||
    keyCode === 4 ||
    keyCode === 461 ||
    keyCode === 10009
  ) {
    return 'back';
  }
  if (key === 'MediaPlayPause' || keyCode === 85 || keyCode === 179) {
    return 'playPause';
  }
  if (key === 'ContextMenu' || key === 'Menu' || keyCode === 82) {
    return 'menu';
  }

  return null;
}

/**
 * Resolves W3C Standard Gamepad API button/axis state into a single TV navigation action.
 * Compatible with Xbox, DualSense, Nvidia Shield, Switch Pro, and Android TV Bluetooth pads.
 */
export function resolveGamepadAction(
  buttons: ReadonlyArray<{ pressed: boolean }>,
  axes: ReadonlyArray<number>,
  deadzone = 0.55
): TvInputAction | null {
  const pressed = (idx: number) => Boolean(buttons[idx]?.pressed);

  // D-pad buttons (Standard Gamepad indices 12..15)
  if (pressed(12)) return 'up';
  if (pressed(13)) return 'down';
  if (pressed(14)) return 'left';
  if (pressed(15)) return 'right';

  // Left analog stick
  const axisX = axes[0] ?? 0;
  const axisY = axes[1] ?? 0;
  if (Math.abs(axisX) >= deadzone || Math.abs(axisY) >= deadzone) {
    if (Math.abs(axisX) >= Math.abs(axisY)) {
      return axisX > 0 ? 'right' : 'left';
    }
    return axisY > 0 ? 'down' : 'up';
  }

  // Action buttons: A/Cross = confirm, B/Circle = back, LB/RB = switch media tab
  if (pressed(0)) return 'confirm';
  if (pressed(1)) return 'back';
  if (pressed(4)) return 'prevTab';
  if (pressed(5)) return 'nextTab';
  if (pressed(9)) return 'menu';

  return null;
}

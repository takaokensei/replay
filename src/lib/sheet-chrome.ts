/**
 * Pure UI helpers for macOS Tahoe sheet scroll-reactive chrome,
 * editorial profile identity formatting, and clamped metric shares.
 */

export interface ScrollEdgeState {
  scrolledFromTop: boolean;
  hasMoreBelow: boolean;
}

/**
 * Computes whether a scrollable sheet viewport is offset from the top
 * or still has scrollable content below, driving translucent header/footer hairlines.
 */
export function computeScrollEdgeState(
  scrollTop: number,
  scrollHeight: number,
  clientHeight: number,
  thresholdPx = 4
): ScrollEdgeState {
  const safeTop = Number.isFinite(scrollTop) ? Math.max(0, scrollTop) : 0;
  const safeHeight = Number.isFinite(scrollHeight)
    ? Math.max(0, scrollHeight)
    : 0;
  const safeClient = Number.isFinite(clientHeight)
    ? Math.max(0, clientHeight)
    : 0;
  const maxScroll = Math.max(0, safeHeight - safeClient);
  const threshold = Math.max(0, thresholdPx);

  return {
    scrolledFromTop: safeTop > threshold,
    hasMoreBelow: maxScroll - safeTop > threshold,
  };
}

export interface ProfileIdentitySegment {
  id: 'subtitle' | 'mal' | 'sync';
  text: string;
  tone: 'secondary' | 'primary' | 'accent';
}

/**
 * Builds clean, deduplicated, zero-pill identity segments for the editorial Profile hero.
 */
export function buildProfileIdentitySegments(input: {
  subtitle?: string | null;
  malUsername?: string | null;
  syncLabel?: string | null;
}): ProfileIdentitySegment[] {
  const segments: ProfileIdentitySegment[] = [];
  const subtitle = input.subtitle?.trim() || '';
  const malUsername = input.malUsername?.trim().replace(/^@+/, '') || '';
  const syncLabel = input.syncLabel?.trim() || '';

  if (subtitle) {
    segments.push({ id: 'subtitle', text: subtitle, tone: 'secondary' });
  }
  if (malUsername) {
    segments.push({
      id: 'mal',
      text: `MAL @${malUsername}`,
      tone: 'primary',
    });
  }
  if (syncLabel && syncLabel.toLowerCase() !== subtitle.toLowerCase()) {
    segments.push({ id: 'sync', text: syncLabel, tone: 'accent' });
  }

  return segments;
}

/**
 * Computes a safe integer percentage in [0, 100] without NaN or Infinity.
 */
export function computeMetricSharePercent(part: number, total: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0 || part <= 0) {
    return 0;
  }
  return Math.min(100, Math.max(0, Math.round((part / total) * 100)));
}

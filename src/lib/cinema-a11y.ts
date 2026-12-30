import { clampVolume } from './player-utils';

export interface CinemaLiveAnnouncementInput {
  hudLabel?: string | null;
  seekBurstDelta?: number | null;
  holdSpeedActive?: boolean;
  holdSpeedLabel?: string | null;
  fallbackNotice?: string | null;
}

/**
 * Formats a concise, deterministic status string for a persistent `sr-only`
 * `aria-live="polite"` region inside the Cinema Player so screen readers
 * reliably announce volume, speed, subtitle, seek, and fallback changes
 * even when visual pills mount/unmount via AnimatePresence.
 */
export function formatCinemaLiveAnnouncement(
  input: CinemaLiveAnnouncementInput
): string {
  if (input.holdSpeedActive) {
    const label = input.holdSpeedLabel?.trim();
    return label || '2×';
  }
  const hud = input.hudLabel?.trim();
  if (hud) {
    return hud;
  }
  if (
    typeof input.seekBurstDelta === 'number' &&
    Number.isFinite(input.seekBurstDelta) &&
    input.seekBurstDelta !== 0
  ) {
    const rounded = Math.round(input.seekBurstDelta);
    return rounded > 0 ? `+${rounded}s` : `${rounded}s`;
  }
  const notice = input.fallbackNotice?.trim();
  if (notice) {
    return notice;
  }
  return '';
}

/**
 * Standard WAI-ARIA slider keyboard mapping for the Cinema volume control:
 * ArrowRight/ArrowUp (+step), ArrowLeft/ArrowDown (-step),
 * PageUp (+2*step), PageDown (-2*step), Home (0), End (1).
 * Returns `null` when the key is not a volume slider navigation key.
 */
export function computeVolumeSliderKeyTarget(
  key: string,
  currentVolume: number,
  step = 0.05
): number | null {
  const safeCurrent = clampVolume(currentVolume);
  const safeStep = Number.isFinite(step) && step > 0 ? step : 0.05;

  switch (key) {
    case 'ArrowRight':
    case 'ArrowUp':
      return clampVolume(safeCurrent + safeStep);
    case 'ArrowLeft':
    case 'ArrowDown':
      return clampVolume(safeCurrent - safeStep);
    case 'PageUp':
      return clampVolume(safeCurrent + safeStep * 2);
    case 'PageDown':
      return clampVolume(safeCurrent - safeStep * 2);
    case 'Home':
      return 0;
    case 'End':
      return 1;
    default:
      return null;
  }
}

export function formatSkipChapterLabel(
  kind: 'intro' | 'outro' | 'recap' | string | null | undefined,
  locale: string,
  fallbackLabel: string
): string {
  switch (kind) {
    case 'outro':
      if (locale === 'pt-BR') return 'Pular encerramento (ED)';
      if (locale === 'ja') return 'エンディングをスキップ';
      return 'Skip Ending (ED)';
    case 'recap':
      if (locale === 'pt-BR') return 'Pular resumo';
      if (locale === 'ja') return 'あらすじをスキップ';
      return 'Skip Recap';
    case 'intro':
      if (locale === 'pt-BR') return 'Pular abertura (OP)';
      if (locale === 'ja') return 'オープニングをスキップ';
      return 'Skip Opening (OP)';
    default:
      return fallbackLabel;
  }
}

export function formatEpisodePlayingNowLabel(locale: string): string {
  if (locale === 'pt-BR') return 'Reproduzindo agora';
  if (locale === 'ja') return '再生中';
  return 'Playing now';
}

export function computeEpisodeResumeMetrics(
  entry: { positionSeconds: number; durationSeconds: number } | null | undefined
): { resumePercent: number; remainingSeconds: number } {
  if (
    !entry ||
    !Number.isFinite(entry.positionSeconds) ||
    !Number.isFinite(entry.durationSeconds) ||
    entry.durationSeconds <= 0
  ) {
    return { resumePercent: 0, remainingSeconds: 0 };
  }
  const safePos = Math.max(0, entry.positionSeconds);
  const resumePercent = Math.min(
    100,
    Math.round((safePos / entry.durationSeconds) * 100)
  );
  const remainingSeconds =
    entry.durationSeconds > safePos ? entry.durationSeconds - safePos : 0;
  return { resumePercent, remainingSeconds };
}


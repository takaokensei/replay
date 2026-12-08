export const PLAYBACK_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number];

/** Standard Japanese TV anime opening sequence duration (~85 seconds). */
export const SKIP_INTRO_SECONDS = 85;

/** Window (in seconds) from start of episode where Skip Intro stays relevant. */
export const SKIP_INTRO_WINDOW_END = 360;

/** Remaining seconds threshold to present the Up Next episode overlay. */
export const UP_NEXT_REMAINING_SECONDS = 90;

export function formatVideoTime(rawSeconds: number): string {
  if (!Number.isFinite(rawSeconds) || rawSeconds < 0) {
    return '0:00';
  }
  const total = Math.floor(rawSeconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const paddedSeconds = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${paddedSeconds}`;
  }
  return `${minutes}:${paddedSeconds}`;
}

export function formatRemainingTime(
  currentTime: number,
  duration: number
): string {
  if (!Number.isFinite(duration) || duration <= 0) {
    return '-0:00';
  }
  const safeCurrent = Number.isFinite(currentTime) ? Math.max(0, currentTime) : 0;
  const remaining = Math.max(0, duration - safeCurrent);
  return `-${formatVideoTime(remaining)}`;
}

export function computeSeekTarget(
  currentTime: number,
  deltaSeconds: number,
  duration: number
): number {
  const safeCurrent = Number.isFinite(currentTime) ? currentTime : 0;
  const raw = safeCurrent + deltaSeconds;
  if (!Number.isFinite(duration) || duration <= 0) {
    return Math.max(0, raw);
  }
  return Math.max(0, Math.min(duration, raw));
}

export function clampVolume(volume: number): number {
  if (!Number.isFinite(volume)) return 1;
  return Math.max(0, Math.min(1, Math.round(volume * 100) / 100));
}

export function computeTimelinePercent(
  currentTime: number,
  duration: number
): number {
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(currentTime)) {
    return 0;
  }
  return Math.max(0, Math.min(100, (currentTime / duration) * 100));
}

export function shouldShowSkipIntro(
  currentTime: number,
  duration: number
): boolean {
  if (!Number.isFinite(duration) || duration < SKIP_INTRO_SECONDS + 30) {
    return false;
  }
  if (!Number.isFinite(currentTime) || currentTime < 0) {
    return false;
  }
  return currentTime <= SKIP_INTRO_WINDOW_END;
}

export function shouldShowUpNext(
  currentTime: number,
  duration: number,
  hasNextEpisode: boolean
): boolean {
  if (!hasNextEpisode) return false;
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(currentTime)) {
    return false;
  }
  if (duration <= UP_NEXT_REMAINING_SECONDS) {
    return currentTime >= duration * 0.8;
  }
  return duration - currentTime <= UP_NEXT_REMAINING_SECONDS;
}

/**
 * Normalizes upstream video Content-Type headers so Chromium/Safari/Firefox
 * accept natively playable containers (notably `.mkv` / `video/x-matroska`
 * mapped to `video/webm`, which shares the EBML Matroska container).
 */
export function resolvePlayableVideoMimeType(
  upstreamContentType?: string | null,
  fileName?: string | null,
  hintedMimeType?: string | null
): string {
  const cleanUpstream = (upstreamContentType ?? '').split(';')[0].trim().toLowerCase();
  const cleanHint = (hintedMimeType ?? '').split(';')[0].trim().toLowerCase();
  const extMatch = (fileName ?? '').trim().toLowerCase().match(/\.([a-z0-9]{2,5})$/);
  const ext = extMatch ? extMatch[1] : '';

  if (ext === 'mkv' || cleanUpstream === 'video/x-matroska' || cleanHint === 'video/x-matroska') {
    return 'video/webm';
  }
  if (ext === 'webm' || cleanUpstream === 'video/webm' || cleanHint === 'video/webm') {
    return 'video/webm';
  }
  if (
    ext === 'mp4' ||
    ext === 'm4v' ||
    ext === 'mov' ||
    cleanUpstream === 'video/mp4' ||
    cleanUpstream === 'video/quicktime' ||
    cleanHint === 'video/mp4' ||
    cleanHint === 'video/quicktime'
  ) {
    return 'video/mp4';
  }
  if (ext === 'ogv' || ext === 'ogg' || cleanUpstream === 'video/ogg' || cleanHint === 'video/ogg') {
    return 'video/ogg';
  }
  if (cleanUpstream.startsWith('video/')) {
    return cleanUpstream;
  }
  if (cleanHint.startsWith('video/')) {
    return cleanHint;
  }
  return 'video/mp4';
}

export function sanitizeSeekStartSeconds(raw: unknown): number {
  const parsed = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  return Math.min(43200, Math.floor(parsed));
}

export function buildTranscodeStreamUrl(
  baseUrl: string,
  startSeconds: number,
  audioStreamIndex?: number | null
): string {
  const safeStart = sanitizeSeekStartSeconds(startSeconds);
  const sep = baseUrl.includes('?') ? '&' : '?';
  const audioParam =
    typeof audioStreamIndex === 'number' &&
    Number.isInteger(audioStreamIndex) &&
    audioStreamIndex >= 0 &&
    audioStreamIndex <= 64
      ? `&audio=${audioStreamIndex}`
      : '';
  return `${baseUrl}${sep}start=${safeStart}${audioParam}`;
}

export function buildDriveThumbUrl(
  thumbBaseUrl: string,
  seconds: number
): string {
  const safeSec = sanitizeSeekStartSeconds(seconds);
  const bucket = Math.floor(safeSec / 4) * 4;
  const sep = thumbBaseUrl.includes('?') ? '&' : '?';
  return `${thumbBaseUrl}${sep}t=${bucket}`;
}

/**
 * Strips release-group brackets, resolution/codec tags, and file extensions so
 * the Apple TV+ editorial title lockup never displays ugly `.1080p.x264.mkv` text.
 */
export function formatCleanEpisodeTitle(
  rawFilename: string,
  animeTitle?: string | null,
  episodeNumber?: number | null
): string {
  let cleaned = rawFilename
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\((?:1080p|720p|480p|2160p|4k|x264|x265|hevc|av1|10bit|aac|flac|dual[- ]?audio|web[- ]?dl|bluray|bdrip|remux)[^)]*\)/gi, ' ')
    .replace(/[._]+/g, ' ')
    .replace(/\b(?:2160p|1080p|720p|480p|4k|uhd|hdr10?|x264|x265|h\.?264|h\.?265|hevc|av1|10bit|8bit|aac|ac3|dts|flac|opus|web[- ]?dl|webrip|bluray|bdrip|remux|dual[- ]?audio|multi[- ]?subs?|dublado|legendado)\b/gi, ' ')
    .replace(/\bS\d{1,2}\s*E\d{1,3}\b/gi, ' ')
    .replace(/\s*[-–—]\s*\d{1,3}\s*$/i, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (animeTitle && cleaned) {
    const normalizedAnime = animeTitle.trim().toLowerCase();
    if (cleaned.toLowerCase().startsWith(normalizedAnime)) {
      cleaned = cleaned
        .slice(animeTitle.trim().length)
        .replace(/^[\s\-–—:|]+/, '')
        .trim();
    }
  }

  if (cleaned && episodeNumber && new RegExp(`^(?:ep(?:isode)?\\s*)?0*${episodeNumber}$`, 'i').test(cleaned)) {
    return '';
  }

  return cleaned;
}

export interface VideoStageBounds {
  left: number;
  top: number;
  width: number;
  height: number;
  hasPillarbox: boolean;
  hasLetterbox: boolean;
}

/**
 * Computes the exact rendered picture rectangle inside the player container
 * so OSD controls, Skip Intro, and subtitles frame the actual anime picture
 * instead of floating inside black pillarboxes on ultrawide (21:9 / 32:9) monitors.
 */
export function computeVideoStageBounds(
  containerWidth: number,
  containerHeight: number,
  videoWidth: number,
  videoHeight: number,
  fitMode: 'contain' | 'cover' = 'contain'
): VideoStageBounds {
  const safeW = Number.isFinite(containerWidth) && containerWidth > 0 ? containerWidth : 1280;
  const safeH = Number.isFinite(containerHeight) && containerHeight > 0 ? containerHeight : 720;

  if (fitMode === 'cover') {
    return {
      left: 0,
      top: 0,
      width: safeW,
      height: safeH,
      hasPillarbox: false,
      hasLetterbox: false,
    };
  }

  // Default to standard 16:9 anime frame before metadata arrives so ultrawide never jumps
  const aspect =
    Number.isFinite(videoWidth) &&
    Number.isFinite(videoHeight) &&
    videoWidth > 0 &&
    videoHeight > 0
      ? videoWidth / videoHeight
      : 16 / 9;

  const containerAspect = safeW / safeH;

  // Within 1.5% tolerance, treat as exact fill
  if (Math.abs(containerAspect - aspect) <= 0.015) {
    return {
      left: 0,
      top: 0,
      width: safeW,
      height: safeH,
      hasPillarbox: false,
      hasLetterbox: false,
    };
  }

  if (containerAspect > aspect) {
    // Ultrawide display playing 16:9 / 4:3 -> pillarboxed left & right
    const renderedWidth = Math.min(safeW, Math.round(safeH * aspect));
    const left = Math.max(0, Math.round((safeW - renderedWidth) / 2));
    return {
      left,
      top: 0,
      width: renderedWidth,
      height: safeH,
      hasPillarbox: left >= 16,
      hasLetterbox: false,
    };
  }

  // Tall / portrait viewport playing widescreen -> letterboxed top & bottom
  const renderedHeight = Math.min(safeH, Math.round(safeW / aspect));
  // Keep vertical HUD comfortable on narrow/portrait screens by ensuring at least 320px height
  const effectiveHeight = Math.min(safeH, Math.max(renderedHeight, Math.min(safeH, 320)));
  const top = Math.max(0, Math.round((safeH - effectiveHeight) / 2));
  return {
    left: 0,
    top,
    width: safeW,
    height: effectiveHeight,
    hasPillarbox: false,
    hasLetterbox: top >= 16,
  };
}

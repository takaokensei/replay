export const PLAYBACK_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number];

/** Standard Japanese TV anime opening sequence duration (~85 seconds). */
export const SKIP_INTRO_SECONDS = 85;

/** Window (in seconds) from start of episode where Skip Intro stays relevant (first 45 seconds). */
export const SKIP_INTRO_WINDOW_END = 45;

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

/**
 * Steps playback speed smoothly through PLAYBACK_SPEEDS for `[` and `]` shortcuts.
 */
export function stepPlaybackSpeed(
  current: PlaybackSpeed,
  direction: -1 | 1
): PlaybackSpeed {
  const idx = PLAYBACK_SPEEDS.indexOf(current);
  const safeIdx = idx >= 0 ? idx : PLAYBACK_SPEEDS.indexOf(1);
  const nextIdx = Math.max(0, Math.min(PLAYBACK_SPEEDS.length - 1, safeIdx + direction));
  return PLAYBACK_SPEEDS[nextIdx];
}

/**
 * Maps numeric keys 0–9 to percentage seek positions (0%–90%) inside the video.
 */
export function computeNumberKeySeekTarget(
  digit: number,
  duration: number
): number | null {
  if (!Number.isInteger(digit) || digit < 0 || digit > 9) return null;
  if (!Number.isFinite(duration) || duration <= 0) return null;
  return (digit / 10) * duration;
}

/**
 * Computes the local wall-clock time at which the current episode will finish,
 * adjusted for active playback speed (Apple TV+ / IINA / Infuse OSD signature).
 */
export function formatEndsAtClock(
  currentTime: number,
  duration: number,
  playbackRate: number = 1,
  nowMs: number = Date.now(),
  locale: string = 'en'
): string | null {
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(currentTime)) {
    return null;
  }
  const remainingSec = Math.max(0, duration - Math.max(0, currentTime));
  if (remainingSec < 5) return null;
  const safeRate = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
  const endDate = new Date(nowMs + (remainingSec / safeRate) * 1000);
  try {
    const formatted = new Intl.DateTimeFormat(locale, {
      hour: '2-digit',
      minute: '2-digit',
    }).format(endDate);
    return formatted;
  } catch {
    const hh = String(endDate.getHours()).padStart(2, '0');
    const mm = String(endDate.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }
}

export interface SkipIntroVisibilityOptions {
  dismissed?: boolean;
}

export function shouldShowSkipIntro(
  currentTime: number,
  duration: number,
  options?: SkipIntroVisibilityOptions
): boolean {
  if (options?.dismissed) return false;
  if (!Number.isFinite(duration) || duration < 300) {
    return false;
  }
  if (!Number.isFinite(currentTime) || currentTime < 0) {
    return false;
  }
  return currentTime <= SKIP_INTRO_WINDOW_END;
}

export interface DriveCodecProbeInput {
  videoCodec?: string | null;
  videoPixFmt?: string | null;
  audioCodecs?: Array<string | null | undefined>;
}

const UNSUPPORTED_BROWSER_VIDEO_CODECS = new Set([
  'hevc',
  'h265',
  'mpeg2video',
  'mpeg4',
  'msmpeg4v3',
  'vc1',
  'wmv3',
  'wmv2',
  'rv40',
  'flv1',
  'vp6',
  'vp6f',
  'theora',
]);

const UNSUPPORTED_BROWSER_AUDIO_CODECS = new Set([
  'ac3',
  'eac3',
  'dts',
  'dca',
  'truehd',
  'mlp',
  'flac',
  'alac',
  'wmav2',
  'wmapro',
]);

const UNSUPPORTED_DIRECT_CONTAINERS = /\.(avi|flv|ts|m2ts|mts|wmv|rmvb|divx|vob|ogm)$/i;

/**
 * Determines whether a Google Drive video stream should proactively use live
 * H.264/AAC transcoding instead of direct browser playback to prevent black
 * screens (HEVC / Hi10P 10-bit H.264), silent audio (DTS / EAC3 / AC3 / FLAC),
 * or container demux failures.
 */
export function shouldPreferLiveTranscode(
  probe: DriveCodecProbeInput | null | undefined,
  fileName?: string | null,
  mimeType?: string | null
): boolean {
  const name = (fileName || '').trim();
  const mime = (mimeType || '').toLowerCase();

  if (UNSUPPORTED_DIRECT_CONTAINERS.test(name)) {
    return true;
  }
  if (
    mime.includes('x-msvideo') ||
    mime.includes('mp2t') ||
    mime.includes('x-flv') ||
    mime.includes('x-ms-wmv')
  ) {
    return true;
  }

  if (!probe) return false;

  const vCodec = (probe.videoCodec || '').trim().toLowerCase();
  if (vCodec && UNSUPPORTED_BROWSER_VIDEO_CODECS.has(vCodec)) {
    return true;
  }

  // Hi10P (10-bit H.264) and 10/12-bit 4:2:2 / 4:4:4 anime fansubs fail in standard HTML5 decoders
  const pixFmt = (probe.videoPixFmt || '').trim().toLowerCase();
  if (
    pixFmt &&
    /(10le|10be|12le|12be|p010|yuv422|yuv444|gbrp)/i.test(pixFmt)
  ) {
    return true;
  }

  const audioList = (probe.audioCodecs ?? [])
    .map((c) => (c || '').trim().toLowerCase())
    .filter(Boolean);
  if (audioList.length > 0) {
    const primaryAudio = audioList[0];
    if (
      UNSUPPORTED_BROWSER_AUDIO_CODECS.has(primaryAudio) ||
      primaryAudio.startsWith('pcm_')
    ) {
      return true;
    }
  }

  return false;
}

// Native decoding gets the first attempt. A demuxer failure alone does not
// justify a video encode if the original H.264 bitstream is browser-safe.
export function planPlayback(
  probe: DriveCodecProbeInput | null, fileName = '', mimeType = '', directFailed = false
): 'direct' | 'remux' | 'encode' {
  if (!directFailed && !shouldPreferLiveTranscode(probe, fileName, mimeType)) return 'direct';
  return probe?.videoCodec === 'h264' &&
    (probe.videoPixFmt === 'yuv420p' || probe.videoPixFmt === 'yuvj420p')
    ? 'remux' : 'encode';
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
  audioStreamIndex?: number | null,
  compatMode?: boolean,
  seekNonce?: number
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
  const compatParam = compatMode ? '&compat=1' : '';
  const nonceParam =
    typeof seekNonce === 'number' && Number.isInteger(seekNonce) && seekNonce > 0
      ? `&r=${seekNonce}`
      : '';
  return `${baseUrl}${sep}start=${safeStart}${audioParam}${compatParam}${nonceParam}`;
}

export function buildHlsPlaylistUrl(
  hlsPlaylistBaseUrl: string,
  audioStreamIndex?: number | null,
  compatMode?: boolean
): string {
  const params = new URLSearchParams();
  if (
    typeof audioStreamIndex === 'number' &&
    Number.isInteger(audioStreamIndex) &&
    audioStreamIndex >= 0 &&
    audioStreamIndex <= 64
  ) {
    params.set('audio', String(audioStreamIndex));
  }
  if (compatMode) {
    params.set('compat', '1');
  }
  const qs = params.toString();
  if (!qs) return hlsPlaylistBaseUrl;
  const sep = hlsPlaylistBaseUrl.includes('?') ? '&' : '?';
  return `${hlsPlaylistBaseUrl}${sep}${qs}`;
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
 * Resolves whether a cached or currently displayed scrub preview frame is fresh
 * enough for `targetBucket` (strictly within `maxStaleDeltaSeconds`) so hovering
 * a new scene NEVER stays frozen on a stale frame from minutes away.
 */
export function resolveFreshScrubberFrame(
  targetBucket: number,
  cache: ReadonlyMap<number, string>,
  displayed: { bucket: number; src: string } | null,
  maxStaleDeltaSeconds = 4
): { bucket: number; src: string } | null {
  const exact = cache.get(targetBucket);
  if (exact) {
    return { bucket: targetBucket, src: exact };
  }
  if (displayed && Math.abs(displayed.bucket - targetBucket) <= maxStaleDeltaSeconds) {
    return displayed;
  }
  // Check immediate adjacent cached buckets within tolerance
  let nearest: { bucket: number; src: string } | null = null;
  let bestDist = maxStaleDeltaSeconds + 1;
  for (const [b, src] of cache.entries()) {
    const dist = Math.abs(b - targetBucket);
    if (dist <= maxStaleDeltaSeconds && dist < bestDist) {
      bestDist = dist;
      nearest = { bucket: b, src };
    }
  }
  return nearest;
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

export interface ScrubPreviewSubtitleOverlapInput {
  /** Available horizontal width of the video stage / timeline in CSS px */
  stageWidth: number;
  /** Rendered width of the centered subtitle text block in CSS px */
  subtitleWidth: number;
  /** Scrubber hover position percentage (0..100) */
  hoverPercent: number;
  /** Preview card width in CSS px (160px image + 8px glass frame + small breathing room) */
  previewWidth?: number;
  /** Extra horizontal safety margin in CSS px */
  safetyMarginPx?: number;
}

/**
 * Exact 1D horizontal interval intersection test between the centered subtitle block
 * and the floating scrubber preview thumbnail (clamped to 8%..92% of stage width).
 * Prevents subtitles from jumping upward unnecessarily when hovering far left/right.
 */
export function doesScrubPreviewOverlapSubtitle({
  stageWidth,
  subtitleWidth,
  hoverPercent,
  previewWidth = 176,
  safetyMarginPx = 14,
}: ScrubPreviewSubtitleOverlapInput): boolean {
  if (
    !Number.isFinite(stageWidth) ||
    stageWidth <= 0 ||
    !Number.isFinite(subtitleWidth) ||
    subtitleWidth <= 0 ||
    !Number.isFinite(hoverPercent)
  ) {
    return false;
  }

  const clampedPercent = Math.max(8, Math.min(92, hoverPercent));
  const previewCenterX = (clampedPercent / 100) * stageWidth;
  const previewLeft = previewCenterX - previewWidth / 2;
  const previewRight = previewCenterX + previewWidth / 2;

  const clampedSubWidth = Math.min(stageWidth, subtitleWidth);
  const subLeft = (stageWidth - clampedSubWidth) / 2;
  const subRight = (stageWidth + clampedSubWidth) / 2;

  return (
    previewRight + safetyMarginPx > subLeft &&
    previewLeft - safetyMarginPx < subRight
  );
}

export interface TimeRangeLike {
  start: number;
  end: number;
}

/**
 * Extracts normalized `[start, end]` pairs from an HTMLMediaElement `TimeRanges` object.
 */
export function extractBufferedRanges(
  buffered: { length: number; start(index: number): number; end(index: number): number } | null | undefined
): TimeRangeLike[] {
  if (!buffered || buffered.length <= 0) return [];
  const out: TimeRangeLike[] = [];
  for (let i = 0; i < buffered.length; i += 1) {
    try {
      const start = buffered.start(i);
      const end = buffered.end(i);
      if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
        out.push({ start, end });
      }
    } catch {
      // Ignore stale TimeRanges index access
    }
  }
  return out;
}

/**
 * Instant In-RAM Seek Resolver (Netflix / YouTube / Plex pattern):
 * Given a target episode timestamp in `transcode` mode (where `<video>` local time 0
 * corresponds to `transcodeOffset`), checks if `localTarget = targetSeconds - transcodeOffset`
 * already lives inside any buffered browser RAM range.
 *
 * Returns the exact local `<video>.currentTime` when an instant (<15ms) in-RAM seek
 * is possible without killing/restarting FFmpeg, or `null` when a cold server seek is needed.
 */
export function findBufferedLocalSeekTarget(
  bufferedRanges: readonly TimeRangeLike[],
  transcodeOffset: number,
  targetSeconds: number,
  trailingSafetyMarginSeconds = 0.25
): number | null {
  if (
    !Number.isFinite(transcodeOffset) ||
    !Number.isFinite(targetSeconds) ||
    bufferedRanges.length === 0
  ) {
    return null;
  }

  const localTarget = targetSeconds - transcodeOffset;
  if (localTarget < 0) return null;

  for (const range of bufferedRanges) {
    const safeEnd = Math.max(range.start, range.end - trailingSafetyMarginSeconds);
    if (localTarget >= range.start && localTarget <= safeEnd) {
      return localTarget;
    }
  }
  return null;
}

/**
 * Computes the accurate `[startPercent, endPercent]` of the active buffered interval
 * on the full episode timeline (so `transcodeOffset > 0` never falsely paints 0%..offset as buffered).
 */
export function computeBufferedTimelineRange(
  bufferedRanges: readonly TimeRangeLike[],
  transcodeOffset: number,
  currentTimeSeconds: number,
  durationSeconds: number
): { startPercent: number; endPercent: number } {
  if (
    !Number.isFinite(durationSeconds) ||
    durationSeconds <= 0 ||
    bufferedRanges.length === 0
  ) {
    return { startPercent: 0, endPercent: 0 };
  }

  const offset = Number.isFinite(transcodeOffset) && transcodeOffset > 0 ? transcodeOffset : 0;
  const localNow = Math.max(0, currentTimeSeconds - offset);

  // Prefer the buffered range containing the playhead; otherwise pick the nearest/last range
  let active = bufferedRanges.find((r) => localNow >= r.start - 0.5 && localNow <= r.end + 0.5);
  if (!active) {
    active = bufferedRanges[bufferedRanges.length - 1];
  }

  const startPercent = Math.max(0, Math.min(100, ((offset + active.start) / durationSeconds) * 100));
  const endPercent = Math.max(
    startPercent,
    Math.min(100, ((offset + active.end) / durationSeconds) * 100)
  );
  return { startPercent, endPercent };
}

/**
 * Extracts the resolved URL of the first media segment (e.g. `seg_0.ts?audio=1`)
 * from an HLS `.m3u8` VOD playlist so predictive next-episode prefetching can
 * pre-warm the server's FFmpeg HLS disk cache before the user advances.
 */
export function extractFirstHlsSegmentUrl(
  playlistText: string,
  playlistUrl: string
): string | null {
  if (!playlistText || !playlistUrl) return null;
  const lines = playlistText.split(/\r?\n/);
  let firstEntry: string | null = null;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    firstEntry = line;
    break;
  }
  if (!firstEntry) return null;

  if (/^https?:\/\//i.test(firstEntry) || firstEntry.startsWith('/')) {
    return firstEntry;
  }

  try {
    const isAbsoluteBase = /^https?:\/\//i.test(playlistUrl);
    const resolved = new URL(
      firstEntry,
      isAbsoluteBase ? playlistUrl : `https://replay.local${playlistUrl.startsWith('/') ? '' : '/'}${playlistUrl}`
    );
    return isAbsoluteBase ? resolved.toString() : `${resolved.pathname}${resolved.search}`;
  } catch {
    const baseWithoutQuery = playlistUrl.split('?')[0];
    const lastSlash = baseWithoutQuery.lastIndexOf('/');
    const dir = lastSlash >= 0 ? baseWithoutQuery.slice(0, lastSlash + 1) : '/';
    return `${dir}${firstEntry}`;
  }
}

export type TimelineSliderKeyAction =
  | { type: 'delta'; seconds: number; side: 'left' | 'right' }
  | { type: 'absolute'; seconds: number };

/**
 * WAI-ARIA Slider keyboard specification for the cinema timeline scrubber:
 * ArrowLeft/ArrowRight (±seekInterval), PageUp/PageDown (±30s), Home (0:00), End (near end).
 */
export function computeTimelineSliderKeyAction(
  key: string,
  duration: number,
  seekIntervalSeconds: number,
  pageStepSeconds = 30
): TimelineSliderKeyAction | null {
  switch (key) {
    case 'ArrowRight':
    case 'ArrowUp':
      return { type: 'delta', seconds: seekIntervalSeconds, side: 'right' };
    case 'ArrowLeft':
    case 'ArrowDown':
      return { type: 'delta', seconds: -seekIntervalSeconds, side: 'left' };
    case 'PageUp':
      return { type: 'delta', seconds: pageStepSeconds, side: 'right' };
    case 'PageDown':
      return { type: 'delta', seconds: -pageStepSeconds, side: 'left' };
    case 'Home':
      return { type: 'absolute', seconds: 0 };
    case 'End':
      if (!Number.isFinite(duration) || duration <= 0) return null;
      return { type: 'absolute', seconds: Math.max(0, duration - 1) };
    default:
      return null;
  }
}

import { convertSrtToWebVtt } from './player-prefs.ts';

export interface SubtitleCue {
  id: string;
  startSeconds: number;
  endSeconds: number;
  lines: string[];
}

export function parseVttTimestamp(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  const parts = cleaned.split(':');
  if (parts.length !== 2 && parts.length !== 3) return null;

  let hours = 0;
  let minutes = 0;
  let seconds = 0;

  if (parts.length === 3) {
    hours = Number(parts[0]);
    minutes = Number(parts[1]);
    seconds = Number(parts[2]);
  } else {
    minutes = Number(parts[0]);
    seconds = Number(parts[1]);
  }

  if (
    !Number.isFinite(hours) ||
    !Number.isFinite(minutes) ||
    !Number.isFinite(seconds) ||
    hours < 0 ||
    minutes < 0 ||
    seconds < 0
  ) {
    return null;
  }

  return hours * 3600 + minutes * 60 + seconds;
}

/**
 * Strips ASS/SSA override blocks ({\an8}) and unsafe HTML tags from subtitle lines,
 * decoding standard HTML entities into clean plain display text.
 */
export function sanitizeSubtitleLine(rawLine: string): string {
  return rawLine
    .replace(/\{\\[^}]*\}/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .trim();
}

/**
 * Parses either SubRip (.srt) or WebVTT (.vtt) text into sorted SubtitleCue objects
 * suitable for deterministic cross-browser Apple Cinema subtitle rendering with
 * real-time sync offset support.
 */
export function parseSubtitlesToCues(rawContent: string): SubtitleCue[] {
  const vtt = convertSrtToWebVtt(rawContent);
  const blocks = vtt.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];

  for (let i = 0; i < blocks.length; i += 1) {
    const rawLines = blocks[i]
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    if (rawLines.length === 0) continue;
    if (/^(WEBVTT|NOTE|STYLE|REGION)\b/i.test(rawLines[0])) continue;

    let timeLineIdx = rawLines.findIndex((line) => line.includes('-->'));
    if (timeLineIdx < 0) continue;

    const timeLine = rawLines[timeLineIdx];
    const [rawStart, rawEndWithSettings] = timeLine.split('-->');
    if (!rawStart || !rawEndWithSettings) continue;

    const rawEnd = rawEndWithSettings.trim().split(/\s+/)[0] ?? '';
    const startSeconds = parseVttTimestamp(rawStart);
    const endSeconds = parseVttTimestamp(rawEnd);

    if (
      startSeconds === null ||
      endSeconds === null ||
      endSeconds <= startSeconds
    ) {
      continue;
    }

    const textLines = rawLines
      .slice(timeLineIdx + 1)
      .map(sanitizeSubtitleLine)
      .filter((line) => line.length > 0);

    if (textLines.length === 0) continue;

    cues.push({
      id: `cue-${i}-${Math.round(startSeconds * 1000)}`,
      startSeconds,
      endSeconds,
      lines: textLines,
    });
  }

  return cues.sort((a, b) => a.startSeconds - b.startSeconds);
}

/**
 * Finds cues active at `currentTimeSeconds`, applying user sync `offsetSeconds`.
 * Positive offset delays subtitles; negative offset advances them earlier.
 */
export function findActiveSubtitleCues(
  cues: readonly SubtitleCue[],
  currentTimeSeconds: number,
  offsetSeconds = 0
): SubtitleCue[] {
  if (!Number.isFinite(currentTimeSeconds) || cues.length === 0) {
    return [];
  }
  const safeOffset = Number.isFinite(offsetSeconds) ? offsetSeconds : 0;
  const adjustedTime = currentTimeSeconds - safeOffset;
  if (adjustedTime < 0) return [];

  const active: SubtitleCue[] = [];
  for (let i = 0; i < cues.length; i += 1) {
    const cue = cues[i];
    if (cue.startSeconds > adjustedTime) break;
    if (adjustedTime >= cue.startSeconds && adjustedTime <= cue.endSeconds) {
      active.push(cue);
    }
  }
  return active;
}

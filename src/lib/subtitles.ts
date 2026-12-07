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
 * Parses an ASS/SSA timestamp (`H:MM:SS.cc` where `cc` is centiseconds).
 */
export function parseAssTimestamp(raw: string): number | null {
  const cleaned = raw.trim();
  const match = cleaned.match(/^(\d{1,2}):(\d{2}):(\d{2})[.,](\d{1,3})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const fracStr = match[4];
  const fraction =
    fracStr.length === 2
      ? Number(fracStr) / 100
      : fracStr.length === 1
        ? Number(fracStr) / 10
        : Number(fracStr) / 1000;
  if (
    !Number.isFinite(hours) ||
    !Number.isFinite(minutes) ||
    !Number.isFinite(seconds) ||
    !Number.isFinite(fraction)
  ) {
    return null;
  }
  return hours * 3600 + minutes * 60 + seconds + fraction;
}

/**
 * Strips ASS/SSA override blocks ({\an8}, {\pos(...)}) and unsafe HTML tags from subtitle lines,
 * decoding standard HTML entities into clean plain display text.
 */
export function sanitizeSubtitleLine(rawLine: string): string {
  return rawLine
    .replace(/\{[^}]*\}/g, '')
    .replace(/\\h/g, ' ')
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
 * Parses SubStation Alpha (.ass / .ssa) subtitle files by extracting `Dialogue:` events,
 * preserving multi-line `\N` / `\n` breaks and stripping ASS styling overrides.
 */
export function parseAssToCues(rawContent: string): SubtitleCue[] {
  const normalized = rawContent
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  const lines = normalized.split('\n');
  let startIdx = 1;
  let endIdx = 2;
  let textIdx = 9;
  let inEvents = false;
  const cues: SubtitleCue[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;
    if (/^\[Events\]/i.test(line)) {
      inEvents = true;
      continue;
    }
    if (/^\[.+\]$/.test(line)) {
      inEvents = false;
      continue;
    }
    if (inEvents && /^Format:/i.test(line)) {
      const fields = line
        .slice(7)
        .split(',')
        .map((f) => f.trim().toLowerCase());
      const s = fields.indexOf('start');
      const e = fields.indexOf('end');
      const t = fields.indexOf('text');
      if (s >= 0) startIdx = s;
      if (e >= 0) endIdx = e;
      if (t >= 0) textIdx = t;
      continue;
    }
    if (!/^Dialogue:/i.test(line)) continue;

    const payload = line.slice(9).trim();
    const parts: string[] = [];
    let cursor = 0;
    for (let col = 0; col < textIdx; col += 1) {
      const comma = payload.indexOf(',', cursor);
      if (comma < 0) break;
      parts.push(payload.slice(cursor, comma).trim());
      cursor = comma + 1;
    }
    if (parts.length < textIdx) continue;
    const rawText = payload.slice(cursor);

    const startSeconds = parseAssTimestamp(parts[startIdx] ?? '');
    const endSeconds = parseAssTimestamp(parts[endIdx] ?? '');
    if (
      startSeconds === null ||
      endSeconds === null ||
      endSeconds <= startSeconds
    ) {
      continue;
    }

    // Skip vector drawings ({\p1}...{\p0})
    if (/\{\\[^}]*\\?p[1-9]/i.test(rawText)) continue;

    const textLines = rawText
      .split(/\\N|\\n/g)
      .map(sanitizeSubtitleLine)
      .filter((l) => l.length > 0);

    if (textLines.length === 0) continue;

    cues.push({
      id: `ass-${i}-${Math.round(startSeconds * 1000)}`,
      startSeconds,
      endSeconds,
      lines: textLines,
    });
  }

  return cues.sort((a, b) => a.startSeconds - b.startSeconds);
}

/**
 * Parses SubRip (.srt), WebVTT (.vtt), or SubStation Alpha (.ass / .ssa) text into
 * sorted SubtitleCue objects suitable for deterministic cross-browser Apple Cinema
 * subtitle rendering with real-time sync offset support.
 */
export function parseSubtitlesToCues(rawContent: string): SubtitleCue[] {
  const trimmed = rawContent.replace(/^\uFEFF/, '').trim();
  if (!trimmed) return [];

  if (
    /^\[Script Info\]/im.test(trimmed) ||
    /^Dialogue:\s*\d+,/im.test(trimmed)
  ) {
    return parseAssToCues(trimmed);
  }

  const vtt = convertSrtToWebVtt(trimmed);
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

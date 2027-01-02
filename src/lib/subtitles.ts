import { convertSrtToWebVtt } from './player-prefs.ts';

export type SubtitleAlignment = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export interface SubtitleCue {
  id: string;
  startSeconds: number;
  endSeconds: number;
  lines: string[];
  /** ASS/SSA numpad alignment (1-9, default 2 = bottom-center) */
  alignment?: SubtitleAlignment;
  /** Explicit horizontal screen anchor in percent (0..100) from ASS \pos or \move */
  posXPercent?: number;
  /** Explicit vertical screen anchor in percent (0..100) from ASS \pos or \move */
  posYPercent?: number;
  /** True when cue is an on-screen sign, title card, poster, note, or OP/ED typeset */
  isSign?: boolean;
  /** Source ASS style name if present */
  styleName?: string;
  /** Source ASS Name/Actor speaker identifier when explicitly tagged by the subtitle track */
  speaker?: string;
}

export const MAX_SUBTITLE_FILE_BYTES = 4 * 1024 * 1024;
export const MAX_SUBTITLE_TEXT_CHARS = 4_000_000;
export const MAX_SUBTITLE_CUES = 12_000;
export const SUPPORTED_SUBTITLE_EXTENSIONS = ['.srt', '.vtt', '.ass', '.ssa'] as const;

export type SubtitleFileValidationError = 'invalid_extension' | 'empty' | 'too_large';

export function validateExternalSubtitleFile(file: {
  name: string;
  size: number;
}): { ok: true } | { ok: false; reason: SubtitleFileValidationError } {
  const normalizedName = file.name.trim().toLowerCase();
  const hasSupportedExt = SUPPORTED_SUBTITLE_EXTENSIONS.some((ext) =>
    normalizedName.endsWith(ext)
  );
  if (!hasSupportedExt) {
    return { ok: false, reason: 'invalid_extension' };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, reason: 'empty' };
  }
  if (file.size > MAX_SUBTITLE_FILE_BYTES) {
    return { ok: false, reason: 'too_large' };
  }
  return { ok: true };
}

function clampSubtitleText(raw: string): string {
  if (raw.length <= MAX_SUBTITLE_TEXT_CHARS) return raw;
  const sliced = raw.slice(0, MAX_SUBTITLE_TEXT_CHARS);
  const lastNewline = sliced.lastIndexOf('\n');
  return lastNewline > 0 ? sliced.slice(0, lastNewline) : sliced;
}

const SYMBOL_FONT_PATTERN =
  /(?:wingdings|webdings|^symbol$|marlett|zapf\s*dingbats|dingbats|mt\s*extra|bookshelf\s*symbol|ms\s*reference\s*specialty|segoe\s*(?:mdl2|fluent)\s*icons|shape|ornament|bullet|glyph|arrow|boxfont|box\s*font)/i;

const SIGN_STYLE_NAME_PATTERN =
  /(?:^|[\s_\-/])(sign|signs|title|ep[\s_-]?title|note|notes|tl[\s_-]?note|t\/n|op|ed|opening|ending|lyric|lyrics|karaoke|romaji|kanji|credit|credits|staff|eyecatch|preview|card|caption|label|poster|banner|board|screen|typeset|ts|top[\s_-]?sign)(?:$|[\s_\-/0-9])/i;

const DIALOGUE_STYLE_NAME_PATTERN =
  /(?:^|[\s_\-/])(default|main|dialogue|dialog|italic|italics|overlap|flashback|thought|thoughts|narration|narrator|voice|whisper|internal|phone|speech|subs?)(?:$|[\s_\-/0-9])/i;

const ASS_DRAWING_NUMBER_TOKEN = /^-?\d+(?:\.\d+)?$/;
const ASS_DRAWING_COMMAND_TOKEN = /^[lbspcm]$/i;

/**
 * Linear-time O(n) detector for raw ASS/SSA vector drawing commands
 * (e.g. `m 0 0 l 100 0 100 100`). Avoids nested-quantifier regex backtracking
 * on untrusted external subtitle files.
 */
export function isRawAssDrawingPath(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed.length < 9) return false;
  const firstChar = trimmed.charCodeAt(0);
  if (firstChar !== 109 && firstChar !== 77) return false; // 'm' or 'M'
  const secondChar = trimmed.charCodeAt(1);
  if (secondChar !== 32 && secondChar !== 9) return false; // space or tab

  const tokens = trimmed.split(/\s+/);
  if (tokens.length < 5) return false;
  if (tokens[0].toLowerCase() !== 'm') return false;
  if (
    !ASS_DRAWING_NUMBER_TOKEN.test(tokens[1]) ||
    !ASS_DRAWING_NUMBER_TOKEN.test(tokens[2])
  ) {
    return false;
  }

  let sawDrawCommand = false;
  let expectingCoordinate = false;

  for (let i = 3; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (ASS_DRAWING_NUMBER_TOKEN.test(token)) {
      expectingCoordinate = false;
      continue;
    }
    if (ASS_DRAWING_COMMAND_TOKEN.test(token)) {
      if (expectingCoordinate) return false;
      const lower = token.toLowerCase();
      if (lower !== 'm') sawDrawCommand = true;
      expectingCoordinate = lower !== 'c';
      continue;
    }
    return false;
  }

  return sawDrawCommand && !expectingCoordinate;
}

interface ParsedAssStyle {
  fontName: string;
  alignment: SubtitleAlignment;
  marginV: number;
}

function normalizeAssAlignment(raw: number): SubtitleAlignment {
  if (raw >= 1 && raw <= 9 && Number.isInteger(raw)) {
    return raw as SubtitleAlignment;
  }
  return 2;
}

function mapLegacySsaAlignment(raw: number): SubtitleAlignment {
  switch (raw) {
    case 1:
      return 1;
    case 2:
      return 2;
    case 3:
      return 3;
    case 5:
      return 7;
    case 6:
      return 8;
    case 7:
      return 9;
    case 9:
      return 4;
    case 10:
      return 5;
    case 11:
      return 6;
    default:
      return 2;
  }
}

function isSymbolOrIconFont(fontName: string | undefined): boolean {
  if (!fontName) return false;
  const cleaned = fontName.replace(/^@/, '').trim();
  if (!cleaned) return false;
  return SYMBOL_FONT_PATTERN.test(cleaned);
}

const NON_SPEAKER_ASS_NAMES = new Set([
  'default',
  'main',
  'dialogue',
  'dialog',
  'sign',
  'signs',
  'top',
  'bottom',
  'op',
  'ed',
  'opening',
  'ending',
  'lyric',
  'lyrics',
  'karaoke',
  'romaji',
  'kanji',
  'note',
  'notes',
  'tl',
  't/n',
  'staff',
  'credit',
  'credits',
  'title',
  'typeset',
  'ts',
  'sfx',
  'bgm',
  'unknown',
  'none',
  'n/a',
  'ntp',
  'italics',
  'italic',
  'overlap',
  'flashback',
]);

/**
 * Extracts a clean character/speaker name from an ASS `Name` / `Actor` column,
 * discarding empty placeholders, pure numbers, and generic typesetting tags.
 */
export function sanitizeAssSpeakerName(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw
    .replace(/\{[^}]*\}/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned.length < 2 || cleaned.length > 48) return undefined;
  if (/^[\d\W_]+$/.test(cleaned)) return undefined;
  const lower = cleaned.toLowerCase();
  if (NON_SPEAKER_ASS_NAMES.has(lower)) return undefined;
  if (SIGN_STYLE_NAME_PATTERN.test(cleaned)) return undefined;
  return cleaned;
}

function isSignStyleName(styleName: string | undefined): boolean {
  if (!styleName) return false;
  const cleaned = styleName.replace(/^\*/, '').trim();
  if (!cleaned) return false;
  if (DIALOGUE_STYLE_NAME_PATTERN.test(cleaned)) return false;
  return SIGN_STYLE_NAME_PATTERN.test(cleaned);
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

interface RawParsedAssEvent {
  id: string;
  startSeconds: number;
  endSeconds: number;
  lines: string[];
  alignment: SubtitleAlignment;
  rawPosX: number | null;
  rawPosY: number | null;
  isSign: boolean;
  styleName?: string;
  speaker?: string;
}

/**
 * Parses SubStation Alpha (.ass / .ssa) subtitle files by extracting `Dialogue:` events,
 * preserving `[Script Info]` `PlayResX`/`PlayResY`, `[V4+ Styles]` alignment/fonts,
 * `[Events]` `Name`/`Actor` speaker tags, inline `\pos(x,y)` / `\move(...)` / `\an1..9`
 * coordinates, and filtering out vector drawings (`\p1`), invisible mask layers,
 * symbol fonts, and stray single-glyph sign boxes.
 */
export function parseAssToCues(rawContent: string): SubtitleCue[] {
  const normalized = clampSubtitleText(rawContent)
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  const lines = normalized.split('\n');
  let section: 'info' | 'styles' | 'events' | 'other' = 'other';
  let playResX: number | null = null;
  let playResY: number | null = null;

  // [V4+ Styles] Format column indices
  let styleNameIdx = 0;
  let styleFontIdx = 1;
  let styleAlignIdx = 18;
  let styleMarginVIdx = 21;
  let isLegacyV4Styles = false;
  const stylesByName = new Map<string, ParsedAssStyle>();

  // [Events] Format column indices
  let startIdx = 1;
  let endIdx = 2;
  let eventStyleIdx = 3;
  let eventNameIdx = 4;
  let textIdx = 9;

  const rawEvents: RawParsedAssEvent[] = [];
  let maxObservedX = 0;
  let maxObservedY = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line || line.startsWith(';')) continue;

    if (/^\[Script Info\]/i.test(line)) {
      section = 'info';
      continue;
    }
    if (/^\[V4\+?\s*Styles\]/i.test(line)) {
      section = 'styles';
      isLegacyV4Styles = !/V4\+/i.test(line);
      continue;
    }
    if (/^\[Events\]/i.test(line)) {
      section = 'events';
      continue;
    }
    if (/^\[.+\]$/.test(line)) {
      section = 'other';
      continue;
    }

    if (section === 'info') {
      const resXMatch = line.match(/^PlayResX\s*:\s*(\d+)/i);
      if (resXMatch) {
        const parsed = Number.parseInt(resXMatch[1], 10);
        if (parsed > 0) playResX = parsed;
        continue;
      }
      const resYMatch = line.match(/^PlayResY\s*:\s*(\d+)/i);
      if (resYMatch) {
        const parsed = Number.parseInt(resYMatch[1], 10);
        if (parsed > 0) playResY = parsed;
        continue;
      }
      continue;
    }

    if (section === 'styles') {
      if (/^Format:/i.test(line)) {
        const fields = line
          .slice(7)
          .split(',')
          .map((f) => f.trim().toLowerCase());
        const nIdx = fields.indexOf('name');
        const fIdx = fields.indexOf('fontname');
        const aIdx = fields.indexOf('alignment');
        const mvIdx = fields.indexOf('marginv');
        if (nIdx >= 0) styleNameIdx = nIdx;
        if (fIdx >= 0) styleFontIdx = fIdx;
        if (aIdx >= 0) styleAlignIdx = aIdx;
        if (mvIdx >= 0) styleMarginVIdx = mvIdx;
        continue;
      }
      if (/^Style:/i.test(line)) {
        const cols = line
          .slice(6)
          .split(',')
          .map((c) => c.trim());
        const rawName = (cols[styleNameIdx] ?? '').replace(/^\*/, '').trim();
        if (!rawName) continue;
        const fontName = cols[styleFontIdx] ?? '';
        const rawAlign = Number.parseInt(cols[styleAlignIdx] ?? '2', 10);
        const alignment = isLegacyV4Styles
          ? mapLegacySsaAlignment(rawAlign)
          : normalizeAssAlignment(rawAlign);
        const marginV = Number.parseInt(cols[styleMarginVIdx] ?? '0', 10) || 0;
        stylesByName.set(rawName.toLowerCase(), {
          fontName,
          alignment,
          marginV,
        });
      }
      continue;
    }

    if (section === 'events' && /^Format:/i.test(line)) {
      const fields = line
        .slice(7)
        .split(',')
        .map((f) => f.trim().toLowerCase());
      const s = fields.indexOf('start');
      const e = fields.indexOf('end');
      const st = fields.indexOf('style');
      const nm = fields.indexOf('name') >= 0 ? fields.indexOf('name') : fields.indexOf('actor');
      const t = fields.indexOf('text');
      if (s >= 0) startIdx = s;
      if (e >= 0) endIdx = e;
      if (st >= 0) eventStyleIdx = st;
      if (nm >= 0) eventNameIdx = nm;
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

    const rawStyleName = (parts[eventStyleIdx] ?? '').replace(/^\*/, '').trim();
    const speaker = sanitizeAssSpeakerName(parts[eventNameIdx]);
    const styleDef = rawStyleName
      ? stylesByName.get(rawStyleName.toLowerCase())
      : undefined;

    // Inspect all ASS override blocks for drawings, invisible masks, fonts, alignment, and position
    const overrideBlocks = rawText.match(/\{[^}]*\}/g) ?? [];
    let isVectorDrawing = false;
    let isInvisibleMask = false;
    let inlineSymbolFont = false;
    let inlineAlignment: SubtitleAlignment | null = null;
    let rawPosX: number | null = null;
    let rawPosY: number | null = null;

    for (const block of overrideBlocks) {
      // Vector drawing mode (\p1 .. \p9)
      if (/\\p[1-9](?!\d)/i.test(block)) {
        isVectorDrawing = true;
        break;
      }
      // Fully transparent text (\alpha&HFF& or zero scale \fscx0 / \fscy0)
      if (
        /\\alpha&HFF&/i.test(block) ||
        /\\fsc[xy]0(?:\.0+)?(?=\\|\})/i.test(block)
      ) {
        isInvisibleMask = true;
      }
      // Inline font override (\fnFontName)
      const fnMatch = block.match(/\\fn([^\\}]+)/i);
      if (fnMatch && isSymbolOrIconFont(fnMatch[1])) {
        inlineSymbolFont = true;
      }
      // Explicit numpad alignment (\an1..9)
      if (inlineAlignment === null) {
        const anMatch = block.match(/\\an([1-9])(?!\d)/i);
        if (anMatch) {
          inlineAlignment = normalizeAssAlignment(Number.parseInt(anMatch[1], 10));
        } else {
          const legacyAMatch = block.match(/\\a(1[01]|[1-35-79])(?!\d)/i);
          if (legacyAMatch) {
            inlineAlignment = mapLegacySsaAlignment(
              Number.parseInt(legacyAMatch[1], 10)
            );
          }
        }
      }
      // Explicit \pos(x,y)
      if (rawPosX === null || rawPosY === null) {
        const posMatch = block.match(
          /\\pos\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)/i
        );
        if (posMatch) {
          const x = Number.parseFloat(posMatch[1]);
          const y = Number.parseFloat(posMatch[2]);
          if (Number.isFinite(x) && Number.isFinite(y)) {
            rawPosX = x;
            rawPosY = y;
          }
        } else {
          // Moving sign \move(x1,y1,x2,y2[,t1,t2]) -> anchor at midpoint
          const moveMatch = block.match(
            /\\move\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/i
          );
          if (moveMatch) {
            const x1 = Number.parseFloat(moveMatch[1]);
            const y1 = Number.parseFloat(moveMatch[2]);
            const x2 = Number.parseFloat(moveMatch[3]);
            const y2 = Number.parseFloat(moveMatch[4]);
            if (
              Number.isFinite(x1) &&
              Number.isFinite(y1) &&
              Number.isFinite(x2) &&
              Number.isFinite(y2)
            ) {
              rawPosX = (x1 + x2) / 2;
              rawPosY = (y1 + y2) / 2;
            }
          }
        }
      }
    }

    if (isVectorDrawing || isInvisibleMask) continue;
    if (inlineSymbolFont || isSymbolOrIconFont(styleDef?.fontName)) continue;

    const textLines = rawText
      .split(/\\N|\\n/g)
      .map(sanitizeSubtitleLine)
      .filter((l) => l.length > 0 && !isRawAssDrawingPath(l));

    if (textLines.length === 0) continue;

    const alignment = inlineAlignment ?? styleDef?.alignment ?? 2;
    const hasExplicitPos = rawPosX !== null && rawPosY !== null;
    const isSign = hasExplicitPos || isSignStyleName(rawStyleName);

    // Filter custom symbol/box font single-letter sign artifacts (e.g. lone "A" shape boxes in fansubs)
    if (isSign && textLines.length === 1 && /^[A-Za-z]$/.test(textLines[0])) {
      continue;
    }

    if (rawPosX !== null && rawPosX > maxObservedX) maxObservedX = rawPosX;
    if (rawPosY !== null && rawPosY > maxObservedY) maxObservedY = rawPosY;

    rawEvents.push({
      id: `ass-${i}-${Math.round(startSeconds * 1000)}`,
      startSeconds,
      endSeconds,
      lines: textLines,
      alignment,
      rawPosX,
      rawPosY,
      isSign,
      styleName: rawStyleName || undefined,
      speaker: !isSign ? speaker : undefined,
    });
    if (rawEvents.length >= MAX_SUBTITLE_CUES) {
      break;
    }
  }

  // Resolve PlayResX / PlayResY cleanly (falling back to 1280x720 / 1920x1080 when script omits headers)
  let resolvedResX = playResX ?? 384;
  let resolvedResY = playResY ?? 288;
  if (playResX === null && maxObservedX > 384) {
    resolvedResX = maxObservedX > 1280 ? 1920 : maxObservedX > 720 ? 1280 : 640;
  }
  if (playResY === null && maxObservedY > 288) {
    resolvedResY = maxObservedY > 720 ? 1080 : maxObservedY > 480 ? 720 : 480;
  }

  const cues: SubtitleCue[] = rawEvents.map((ev) => {
    const cue: SubtitleCue = {
      id: ev.id,
      startSeconds: ev.startSeconds,
      endSeconds: ev.endSeconds,
      lines: ev.lines,
    };
    if (ev.alignment !== 2) {
      cue.alignment = ev.alignment;
    }
    if (ev.rawPosX !== null && ev.rawPosY !== null) {
      const pctX = Math.max(
        2,
        Math.min(98, Math.round((ev.rawPosX / resolvedResX) * 1000) / 10)
      );
      const pctY = Math.max(
        2,
        Math.min(98, Math.round((ev.rawPosY / resolvedResY) * 1000) / 10)
      );
      cue.posXPercent = pctX;
      cue.posYPercent = pctY;
    }
    if (ev.isSign) {
      cue.isSign = true;
    }
    if (ev.styleName) {
      cue.styleName = ev.styleName;
    }
    if (ev.speaker) {
      cue.speaker = ev.speaker;
    }
    return cue;
  });

  return cues.sort((a, b) => a.startSeconds - b.startSeconds);
}

/**
 * Parses SubRip (.srt), WebVTT (.vtt), or SubStation Alpha (.ass / .ssa) text into
 * sorted SubtitleCue objects suitable for deterministic cross-browser Apple Cinema
 * subtitle rendering with real-time sync offset support.
 */
export function parseSubtitlesToCues(rawContent: string): SubtitleCue[] {
  const trimmed = clampSubtitleText(rawContent).replace(/^\uFEFF/, '').trim();
  if (!trimmed) return [];

  if (
    /^\[Script Info\]/im.test(trimmed) ||
    /^Dialogue:\s*\d+,/im.test(trimmed)
  ) {
    return parseAssToCues(trimmed);
  }

  const vtt = convertSrtToWebVtt(trimmed);
  const blocks = vtt.replace(/\n[ \t]+(?=\n)/g, '\n').split(/\n{2,}/);
  const cues: SubtitleCue[] = [];

  for (let i = 0; i < blocks.length; i += 1) {
    if (cues.length >= MAX_SUBTITLE_CUES) break;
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

interface SubtitleCueLookupIndex {
  length: number;
  sorted: boolean;
  maxEndPrefix: Float64Array;
}

const subtitleCueLookupCache = new WeakMap<
  readonly SubtitleCue[],
  SubtitleCueLookupIndex
>();

function getSubtitleCueLookupIndex(
  cues: readonly SubtitleCue[]
): SubtitleCueLookupIndex | null {
  const cached = subtitleCueLookupCache.get(cues);
  if (cached && cached.length === cues.length) {
    return cached.sorted ? cached : null;
  }

  const len = cues.length;
  const maxEndPrefix = new Float64Array(len);
  let sorted = true;
  let prevStart = -Infinity;
  let runningMaxEnd = -Infinity;

  for (let i = 0; i < len; i += 1) {
    const cue = cues[i];
    if (cue.startSeconds < prevStart) {
      sorted = false;
      break;
    }
    prevStart = cue.startSeconds;
    if (cue.endSeconds > runningMaxEnd) {
      runningMaxEnd = cue.endSeconds;
    }
    maxEndPrefix[i] = runningMaxEnd;
  }

  const entry: SubtitleCueLookupIndex = {
    length: len,
    sorted,
    maxEndPrefix: sorted ? maxEndPrefix : new Float64Array(0),
  };
  subtitleCueLookupCache.set(cues, entry);
  return sorted ? entry : null;
}

/**
 * Finds cues active at `currentTimeSeconds`, applying user sync `offsetSeconds`.
 * Positive offset delays subtitles; negative offset advances them earlier.
 * Uses the standard ASS/WebVTT half-open interval `[startSeconds, endSeconds)` so
 * back-to-back dialogue lines never linger or overlap on their exact boundary timestamp.
 *
 * Uses a WeakMap-cached prefix-max `endSeconds` index + O(log N) binary search for
 * sorted cue lists (>16 cues) so 24–60Hz `requestVideoFrameCallback` loops remain O(log N + k)
 * even deep into dense multi-thousand-cue ASS anime tracks.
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

  if (cues.length > 16) {
    const index = getSubtitleCueLookupIndex(cues);
    if (index) {
      let lo = 0;
      let hi = cues.length - 1;
      let rightmost = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >>> 1;
        if (cues[mid].startSeconds <= adjustedTime) {
          rightmost = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      if (rightmost < 0 || index.maxEndPrefix[rightmost] <= adjustedTime) {
        return [];
      }

      const active: SubtitleCue[] = [];
      const { maxEndPrefix } = index;
      for (let i = rightmost; i >= 0; i -= 1) {
        if (maxEndPrefix[i] <= adjustedTime) break;
        const cue = cues[i];
        if (adjustedTime < cue.endSeconds) {
          active.push(cue);
        }
      }
      if (active.length > 1) {
        active.reverse();
      }
      return active;
    }
  }

  const active: SubtitleCue[] = [];
  for (let i = 0; i < cues.length; i += 1) {
    const cue = cues[i];
    if (cue.startSeconds > adjustedTime) {
      // Only break early when sorted; unsorted callers still match every active cue
      if (i === 0 || cue.startSeconds >= cues[i - 1].startSeconds) {
        // Keep scanning only if an unsorted tail could exist; for small sorted arrays this breaks cleanly
        let hasUnsortedLater = false;
        for (let j = i + 1; j < cues.length; j += 1) {
          if (cues[j].startSeconds < cues[j - 1].startSeconds) {
            hasUnsortedLater = true;
            break;
          }
        }
        if (!hasUnsortedLater) break;
      }
      continue;
    }
    if (adjustedTime >= cue.startSeconds && adjustedTime < cue.endSeconds) {
      active.push(cue);
    }
  }
  return active;
}

/**
 * Computes a compact deterministic signature for an active cue list (IDs + displayed lines)
 * so frame-accurate subtitle loops only commit React state updates when visible text
 * actually enters, exits, or changes translation.
 */
export function getSubtitleCueListSignature(cues: readonly SubtitleCue[]): string {
  if (cues.length === 0) return '';
  let sig = '';
  for (let i = 0; i < cues.length; i += 1) {
    const cue = cues[i];
    if (i > 0) sig += '\u001e';
    sig += `${cue.id}\u001f${cue.lines.join('\n')}`;
  }
  return sig;
}

export function normalizeSubtitleCueText(lines: readonly string[]): string {
  return lines
    .join('\n')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function getSubtitleCueKey(cue: SubtitleCue): string {
  const bucket50ms = Math.round(cue.startSeconds * 20);
  return `${bucket50ms}|${normalizeSubtitleCueText(cue.lines)}`;
}

function hasSameSpatialBucket(a: SubtitleCue, b: SubtitleCue): boolean {
  const aHasPos = a.posXPercent !== undefined && a.posYPercent !== undefined;
  const bHasPos = b.posXPercent !== undefined && b.posYPercent !== undefined;
  if (aHasPos !== bHasPos) return false;
  if (aHasPos && bHasPos) {
    return (
      Math.abs((a.posXPercent ?? 0) - (b.posXPercent ?? 0)) <= 5 &&
      Math.abs((a.posYPercent ?? 0) - (b.posYPercent ?? 0)) <= 5
    );
  }
  return (a.alignment ?? 2) === (b.alignment ?? 2);
}

/**
 * Slices a progressively streamed subtitle buffer to the last complete line (for ASS/SSA)
 * or complete cue block boundary (for WebVTT/SRT), preventing partial trailing lines split
 * across TCP chunks from generating truncated ghost cues with colliding IDs.
 */
export function sliceCompleteSubtitleChunk(buffer: string): string {
  if (!buffer) return '';
  if (/^\[Script Info\]/im.test(buffer) || /^Dialogue:\s*\d+,/im.test(buffer)) {
    const lastNewline = buffer.lastIndexOf('\n');
    return lastNewline >= 0 ? buffer.slice(0, lastNewline + 1) : '';
  }
  const normalized = buffer.replace(/\r\n/g, '\n').replace(/\n[ \t]+(?=\n)/g, '\n');
  const lastBlockBreak = normalized.lastIndexOf('\n\n');
  return lastBlockBreak >= 0 ? normalized.slice(0, lastBlockBreak + 2) : '';
}

function ensureUniqueCueIds(cues: SubtitleCue[]): SubtitleCue[] {
  const usedIds = new Set<string>();
  let mutated = false;
  const result = cues.map((cue) => {
    if (!usedIds.has(cue.id)) {
      usedIds.add(cue.id);
      return cue;
    }
    mutated = true;
    let suffix = 2;
    let candidate = `${cue.id}#${suffix}`;
    while (usedIds.has(candidate)) {
      suffix += 1;
      candidate = `${cue.id}#${suffix}`;
    }
    usedIds.add(candidate);
    return { ...cue, id: candidate };
  });
  return mutated ? result : cues;
}

/**
 * Merges two SubtitleCue lists (e.g. an instant playhead-window extraction and a
 * full-episode backfill) into a single chronologically sorted list, deduplicating
 * cues that have identical normalized text, timing (<=80ms), and spatial bucket,
 * while guaranteeing strictly unique `cue.id` values across the returned list.
 */
export function mergeSubtitleCueLists(
  existing: readonly SubtitleCue[],
  incoming: readonly SubtitleCue[]
): SubtitleCue[] {
  if (existing.length === 0) {
    return ensureUniqueCueIds(
      [...incoming].sort(
        (a, b) => a.startSeconds - b.startSeconds || a.endSeconds - b.endSeconds
      )
    );
  }
  if (incoming.length === 0) {
    return ensureUniqueCueIds(
      [...existing].sort(
        (a, b) => a.startSeconds - b.startSeconds || a.endSeconds - b.endSeconds
      )
    );
  }

  const byText = new Map<string, SubtitleCue[]>();
  const merged: SubtitleCue[] = [];

  const insertCue = (cue: SubtitleCue, preferReplace: boolean) => {
    const normText = normalizeSubtitleCueText(cue.lines);
    if (!normText) return;
    let bucket = byText.get(normText);
    if (!bucket) {
      bucket = [];
      byText.set(normText, bucket);
    }
    const matchIdx = bucket.findIndex(
      (other) =>
        Math.abs(other.startSeconds - cue.startSeconds) <= 0.08 &&
        hasSameSpatialBucket(other, cue)
    );
    if (matchIdx >= 0) {
      if (preferReplace) {
        const previous = bucket[matchIdx];
        const mergedCue =
          !cue.speaker && previous.speaker ? { ...cue, speaker: previous.speaker } : cue;
        const mergedIdx = merged.indexOf(previous);
        bucket[matchIdx] = mergedCue;
        if (mergedIdx >= 0) {
          merged[mergedIdx] = mergedCue;
        }
      }
      return;
    }
    bucket.push(cue);
    merged.push(cue);
  };

  for (const cue of existing) {
    insertCue(cue, false);
  }
  for (const cue of incoming) {
    insertCue(cue, true);
  }

  merged.sort(
    (a, b) => a.startSeconds - b.startSeconds || a.endSeconds - b.endSeconds
  );
  return ensureUniqueCueIds(merged);
}

export interface PositionedSubtitleRenderItem {
  cue: SubtitleCue;
  leftPercent: number;
  topPercent: number;
  transform: string;
  textAlign: 'left' | 'center' | 'right';
}

export interface PartitionedActiveSubtitleCues {
  positioned: PositionedSubtitleRenderItem[];
  top: SubtitleCue[];
  bottom: SubtitleCue[];
}

/**
 * Converts an ASS numpad alignment (1-9) into CSS anchor translation & text alignment
 * around the exact `(posXPercent, posYPercent)` coordinate.
 */
export function getAssAlignmentLayout(alignment: SubtitleAlignment = 2): {
  transform: string;
  textAlign: 'left' | 'center' | 'right';
} {
  const col = (alignment - 1) % 3; // 0 = left, 1 = center, 2 = right
  const row = Math.floor((alignment - 1) / 3); // 0 = bottom (1..3), 1 = middle (4..6), 2 = top (7..9)

  const tx = col === 0 ? '0%' : col === 1 ? '-50%' : '-100%';
  const ty = row === 2 ? '0%' : row === 1 ? '-50%' : '-100%';
  const textAlign = col === 0 ? 'left' : col === 1 ? 'center' : 'right';

  return {
    transform: `translate(${tx}, ${ty})`,
    textAlign,
  };
}

/**
 * Partitions currently active cues into three crisp stage layers:
 * 1. `positioned`: ASS cues with explicit `\pos` / `\move` anchors (deduplicated across
 *    multi-layer shadow/border duplicates and lightly nudged to prevent text collision)
 * 2. `top`: Top-aligned cues (`\an7`, `\an8`, `\an9`) without explicit `\pos`
 * 3. `bottom`: Standard bottom/middle dialogue cues
 */
export function partitionActiveSubtitleCues(
  activeCues: readonly SubtitleCue[]
): PartitionedActiveSubtitleCues {
  const positioned: PositionedSubtitleRenderItem[] = [];
  const top: SubtitleCue[] = [];
  const bottom: SubtitleCue[] = [];

  const seenTopText = new Set<string>();
  const seenBottomText = new Set<string>();

  for (const cue of activeCues) {
    const normText = normalizeSubtitleCueText(cue.lines);
    if (!normText) continue;

    if (cue.posXPercent !== undefined && cue.posYPercent !== undefined) {
      // Collapse multi-layer ASS shadow/border duplicates of the exact same sign
      const duplicate = positioned.some(
        (existing) =>
          normalizeSubtitleCueText(existing.cue.lines) === normText &&
          Math.abs(existing.leftPercent - cue.posXPercent!) <= 6 &&
          Math.abs(existing.topPercent - cue.posYPercent!) <= 6
      );
      if (duplicate) continue;

      let leftPercent = Math.max(4, Math.min(96, cue.posXPercent));
      let topPercent = Math.max(4, Math.min(92, cue.posYPercent));

      // Gently nudge colliding distinct signs vertically so neither obscures the other
      for (let tries = 0; tries < 4; tries += 1) {
        const collides = positioned.some(
          (other) =>
            Math.abs(other.leftPercent - leftPercent) <= 14 &&
            Math.abs(other.topPercent - topPercent) <= 4.5
        );
        if (!collides) break;
        topPercent = topPercent < 50 ? Math.min(90, topPercent + 5.5) : Math.max(6, topPercent - 5.5);
      }

      const layout = getAssAlignmentLayout(cue.alignment ?? 5);
      positioned.push({
        cue,
        leftPercent,
        topPercent,
        transform: layout.transform,
        textAlign: layout.textAlign,
      });
      continue;
    }

    const align = cue.alignment ?? 2;
    if (align === 7 || align === 8 || align === 9) {
      if (seenTopText.has(normText)) continue;
      seenTopText.add(normText);
      top.push(cue);
      continue;
    }

    if (seenBottomText.has(normText)) continue;
    seenBottomText.add(normText);
    bottom.push(cue);
  }

  return {
    positioned: positioned.slice(0, 10),
    top,
    bottom,
  };
}


/**
 * Decodes an external subtitle file. Many `.srt` files are not UTF-8: Brazilian releases
 * are often Windows-1252, Japanese ones Shift_JIS, and some editors save UTF-16.
 */
export function decodeSubtitleBytes(input: ArrayBuffer | Uint8Array): string {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const decode = (encoding: string) => new TextDecoder(encoding).decode(bytes);

  if (bytes[0] === 0xff && bytes[1] === 0xfe) return decode('utf-16le');
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return decode('utf-16be');

  // UTF-16 without a byte order mark: ASCII digits and timestamps leave every other byte zero.
  const sample = Math.min(bytes.length, 400);
  let evenZeros = 0;
  let oddZeros = 0;
  for (let i = 0; i < sample; i += 1) {
    if (bytes[i] !== 0) continue;
    if (i % 2 === 0) evenZeros += 1;
    else oddZeros += 1;
  }
  if (oddZeros > sample * 0.2) return decode('utf-16le');
  if (evenZeros > sample * 0.2) return decode('utf-16be');

  const utf8 = decode('utf-8');
  const invalid = utf8.split('\uFFFD').length - 1;
  // Tolerate a few damaged bytes in a file that is otherwise valid UTF-8.
  if (invalid === 0 || (utf8.match(/[\u0080-\uFFFC]/g)?.length ?? 0) > invalid * 4) return utf8;

  const japanese = decode('shift_jis');
  const kana = japanese.match(/[\u3040-\u30FF]/g)?.length ?? 0;
  return kana > japanese.length * 0.05 ? japanese : decode('windows-1252');
}

interface SelectableSubtitle {
  label: string;
  language?: string | null;
  isForced?: boolean;
  isDefault?: boolean;
}

const PARTIAL_TRACK = /(^|[^\p{L}])(signs?|songs?|s&s|forced|for[cç]ad[ao]s?|placas?|karaoke)(?![\p{L}])/iu;
const FULL_TRACK = /(^|[^\p{L}])(full|complet[ao]|dialog(ue|s)?|di[aá]logos?)(?![\p{L}])/iu;

/** Signs, songs and forced tracks leave most of the dialogue without subtitles. */
export function isPartialSubtitle(option: SelectableSubtitle): boolean {
  if (FULL_TRACK.test(option.label)) return false;
  return Boolean(option.isForced) || PARTIAL_TRACK.test(option.label);
}

function matchesLanguage(option: SelectableSubtitle, token: string): boolean {
  if (option.language?.toLowerCase().startsWith(token)) return true;
  // Whole words only: "en" must not match "Legendas", nor "pt" match "Captions".
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\p{L}])${escaped}(?![\\p{L}])`, 'iu').test(option.label);
}

/**
 * Picks the track to show without asking. A partial track is used only when the file has
 * nothing else, then language order decides, then the track the file marks as default.
 */
export function pickSubtitleOption<T extends SelectableSubtitle>(
  options: readonly T[],
  languageTokens: readonly string[]
): T | null {
  const complete = options.filter((option) => !isPartialSubtitle(option));
  const pool = complete.length > 0 ? complete : options;
  for (const token of languageTokens) {
    const matches = pool.filter((option) => matchesLanguage(option, token));
    if (matches.length > 0) return matches.find((option) => option.isDefault) ?? matches[0];
  }
  return pool.find((option) => option.isDefault) ?? pool[0] ?? null;
}

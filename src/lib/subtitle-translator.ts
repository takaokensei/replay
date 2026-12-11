import type { AppLocale } from './i18n.ts';
import { resolveSubtitleMatchTokens } from './onboarding.ts';
import type { SubtitleCue } from './subtitles.ts';

export type SubtitleTargetLanguage = 'pt-BR' | 'en' | 'ja';

export interface SubtitleTrackLike {
  id: string;
  label: string;
  language?: string | null;
}

export interface SubtitleTranslationBatchItem {
  index: number;
  text: string;
}

export interface SubtitleTranslationBatchPlan {
  indices: number[];
  items: SubtitleTranslationBatchItem[];
  previousContext: string[];
}

export interface SubtitleTranslationCacheEntry {
  version: number;
  updatedAt: number;
  targetLang: SubtitleTargetLanguage;
  translations: Record<number, string>;
}

const CACHE_PREFIX = 'replay:sub-translate:v1:';
const CACHE_INDEX_KEY = 'replay:sub-translate:v1:index';
const MAX_CACHED_TRACKS = 18;

export function resolveTranslationTargetLang(
  preferredSubtitleLang: string | undefined,
  locale: AppLocale
): SubtitleTargetLanguage {
  const normalized = (preferredSubtitleLang || 'auto').trim().toLowerCase();
  if (normalized === 'por' || normalized === 'pt' || normalized === 'pt-br') {
    return 'pt-BR';
  }
  if (normalized === 'eng' || normalized === 'en') {
    return 'en';
  }
  if (normalized === 'jpn' || normalized === 'ja') {
    return 'ja';
  }
  if (locale === 'pt-BR') return 'pt-BR';
  if (locale === 'ja') return 'ja';
  return 'en';
}

export function formatSubtitleTargetLabel(targetLang: SubtitleTargetLanguage): string {
  if (targetLang === 'pt-BR') return 'PT-BR';
  if (targetLang === 'ja') return 'JA';
  return 'EN';
}

export function inferSourceTrackCode(track: SubtitleTrackLike | null): string {
  if (!track) return 'AUTO';
  const haystack = `${track.language || ''} ${track.label || ''}`.toLowerCase();
  if (/\b(pt|por|pob|pt-br|portugu[eê]s|portuguese|brazil)\b/.test(haystack)) {
    return 'PT-BR';
  }
  if (/\b(en|eng|english|ingl[eê]s)\b/.test(haystack)) {
    return 'EN';
  }
  if (/\b(ja|jpn|japanese|japon[eê]s|日本語)\b/.test(haystack)) {
    return 'JA';
  }
  if (/\b(es|spa|spanish|espanhol|español)\b/.test(haystack)) {
    return 'ES';
  }
  if (/\b(fr|fre|fra|french|fran[cç]ais)\b/.test(haystack)) {
    return 'FR';
  }
  return 'ORIG';
}

export function trackMatchesPreferredLanguage(
  track: SubtitleTrackLike | null,
  preferredSubtitleLang: string | undefined,
  locale: AppLocale
): boolean {
  if (!track) return false;
  if ((preferredSubtitleLang || '').toLowerCase() === 'off') return true;
  const tokens = resolveSubtitleMatchTokens(preferredSubtitleLang || 'auto', locale);
  if (tokens.length === 0) return false;
  const lang = (track.language || '').toLowerCase();
  const label = (track.label || '').toLowerCase();
  return tokens.some((token) => lang.includes(token) || label.includes(token));
}

export function shouldAutoTranslateSubtitleTrack(
  track: SubtitleTrackLike | null,
  preferredSubtitleLang: string | undefined,
  locale: AppLocale,
  autoTranslateEnabled: boolean
): boolean {
  if (!autoTranslateEnabled || !track) return false;
  if ((preferredSubtitleLang || '').toLowerCase() === 'off') return false;
  return !trackMatchesPreferredLanguage(track, preferredSubtitleLang, locale);
}

/**
 * Selects the next window of untranslated cues prioritized around the active
 * playhead (so seeking anywhere in an episode immediately translates nearby dialogue)
 * while attaching previous cues for pronoun/gender/tone continuity.
 */
function getCuePlainText(cue: SubtitleCue): string {
  return cue.lines.join('\n').trim();
}

export function selectNextTranslationBatch(
  cues: readonly SubtitleCue[],
  translatedMap: Readonly<Record<number, string>>,
  currentTimeSeconds: number,
  batchSize = 20,
  contextWindow = 4
): SubtitleTranslationBatchPlan | null {
  if (cues.length === 0) return null;
  const safeBatchSize = Math.max(1, Math.min(30, Math.floor(batchSize)));
  const safeContextWindow = Math.max(0, Math.min(8, Math.floor(contextWindow)));
  const playheadThreshold = Math.max(0, currentTimeSeconds);

  // Locate the first cue still visible at or starting after the current playhead
  let startIndex = cues.findIndex((cue) => cue.endSeconds >= playheadThreshold);
  if (startIndex < 0) startIndex = 0;

  // Find first untranslated cue from startIndex forward; if all ahead are done, wrap from 0
  let anchor = -1;
  for (let i = startIndex; i < cues.length; i += 1) {
    if (translatedMap[i] === undefined && getCuePlainText(cues[i]).length > 0) {
      anchor = i;
      break;
    }
  }
  if (anchor < 0) {
    for (let i = 0; i < startIndex; i += 1) {
      if (translatedMap[i] === undefined && getCuePlainText(cues[i]).length > 0) {
        anchor = i;
        break;
      }
    }
  }
  if (anchor < 0) return null;

  const indices: number[] = [];
  const items: SubtitleTranslationBatchItem[] = [];
  for (let i = anchor; i < cues.length && items.length < safeBatchSize; i += 1) {
    if (translatedMap[i] !== undefined) continue;
    const text = getCuePlainText(cues[i]);
    if (!text) continue;
    indices.push(i);
    items.push({ index: i, text: text.slice(0, 500) });
  }

  if (items.length === 0) return null;

  const previousContext: string[] = [];
  const ctxStart = Math.max(0, anchor - safeContextWindow);
  for (let i = ctxStart; i < anchor; i += 1) {
    const line = (translatedMap[i] ?? getCuePlainText(cues[i])).trim();
    if (line) {
      previousContext.push(line.slice(0, 260));
    }
  }

  return { indices, items, previousContext };
}

/**
 * Merges translated subtitle lines back onto the exact original cue timing grid
 * without ever mutating startSeconds/endSeconds timestamps.
 */
export function mergeTranslatedCues(
  cues: readonly SubtitleCue[],
  translatedMap: Readonly<Record<number, string>>
): SubtitleCue[] {
  return cues.map((cue, index) => {
    const translated = translatedMap[index];
    if (typeof translated === 'string' && translated.trim().length > 0) {
      const nextLines = translated
        .trim()
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      if (nextLines.length > 0) {
        return {
          ...cue,
          lines: nextLines,
        };
      }
    }
    return cue;
  });
}

export function buildSubtitleTranslationCacheKey(
  episodeKey: string,
  trackId: string,
  targetLang: SubtitleTargetLanguage
): string {
  const safeEp = episodeKey.replace(/[^a-zA-Z0-9:_-]/g, '_').slice(0, 96);
  const safeTrack = trackId.replace(/[^a-zA-Z0-9:_-]/g, '_').slice(0, 64);
  return `${CACHE_PREFIX}${safeEp}::${safeTrack}::${targetLang}`;
}

export function loadCachedTranslatedCues(
  cacheKey: string,
  storage?: Pick<Storage, 'getItem'>
): Record<number, string> {
  const target =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) return {};
  try {
    const raw = target.getItem(cacheKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<SubtitleTranslationCacheEntry>;
    if (!parsed || typeof parsed !== 'object' || !parsed.translations) return {};
    const out: Record<number, string> = {};
    for (const [k, v] of Object.entries(parsed.translations)) {
      const idx = Number(k);
      if (Number.isInteger(idx) && idx >= 0 && typeof v === 'string' && v.trim()) {
        out[idx] = v.trim();
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveCachedTranslatedCues(
  cacheKey: string,
  targetLang: SubtitleTargetLanguage,
  translations: Record<number, string>,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
): void {
  const target =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) return;
  try {
    const payload: SubtitleTranslationCacheEntry = {
      version: 1,
      updatedAt: Date.now(),
      targetLang,
      translations,
    };
    target.setItem(cacheKey, JSON.stringify(payload));

    // Maintain bounded LRU index so localStorage stays lean across episodes
    const rawIndex = target.getItem(CACHE_INDEX_KEY);
    const prevKeys = rawIndex ? (JSON.parse(rawIndex) as string[]) : [];
    const nextKeys = [cacheKey, ...prevKeys.filter((k) => k !== cacheKey)];
    while (nextKeys.length > MAX_CACHED_TRACKS) {
      const evicted = nextKeys.pop();
      if (evicted) target.removeItem(evicted);
    }
    target.setItem(CACHE_INDEX_KEY, JSON.stringify(nextKeys));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

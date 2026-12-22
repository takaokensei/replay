import type { AppLocale } from './i18n.ts';
import { resolveSubtitleMatchTokens } from './onboarding.ts';
import type { SubtitleCue } from './subtitles.ts';

export type SubtitleTargetLanguage = 'pt-BR' | 'en' | 'ja';

export type SubtitleTranslationEngine =
  | 'browser-local'
  | 'neural-free'
  | 'mymemory-free'
  | 'gemini-ai'
  | 'cache';

export interface SubtitleTrackLike {
  id: string;
  label: string;
  language?: string | null;
}

export interface SubtitleTranslationBatchItem {
  index: number;
  text: string;
  startSeconds?: number;
  endSeconds?: number;
}

export interface SubtitleTranslationBatchPlan {
  indices: number[];
  items: SubtitleTranslationBatchItem[];
  /** Previous lines (translated when available, else source) for LLM style continuity */
  previousContext: string[];
  /** Previous lines strictly in source language for Neural MT & LLM echo-phrase matching */
  previousContextSource: string[];
  /** Immediate following lines in source language for look-ahead disambiguation */
  nextContext: string[];
  inPlayheadHorizon: boolean;
  /** Maps each representative cue index to all identical-text cue indices in the episode */
  duplicateFanOut: Record<number, number[]>;
}

export interface SubtitleTranslationCacheEntry {
  version: number;
  updatedAt: number;
  targetLang: SubtitleTargetLanguage;
  translations?: Record<number, string>;
  /** Content-addressed cache keyed by contextual source key */
  translationsBySource?: Record<string, string>;
}

export interface CueEquivalencePartition {
  /** Cue indices that need no translation (symbols, music notes, numbers, punctuation) */
  nonTranslatable: Record<number, string>;
  /** Canonical dedup key per translatable cue index */
  keyByIndex: Map<number, string>;
  /** All cue indices sharing the same canonical text */
  indicesByKey: Map<string, number[]>;
  /** Total unique translatable cue texts in the episode */
  uniqueTranslatableCount: number;
}

export interface MaskedGlossaryResult {
  masked: string;
  tokens: Array<{ token: string; original: string }>;
}

export interface DiscourseCueCluster {
  /** Representative items merged into one coherent clause for context-aware NMT */
  items: SubtitleTranslationBatchItem[];
  /** Combined clause text sent as a single unit to NMT */
  mergedText: string;
  /** Source character weights used for proportional boundary-aware re-splitting */
  weights: number[];
}

const CACHE_PREFIX = 'replay:sub-translate:v4:';
const CACHE_INDEX_KEY = 'replay:sub-translate:v4:index';
const MAX_CACHED_TRACKS = 24;
const CONTEXT_KEY_SEPARATOR = ' ⟪ctx⟫ ';

// Common capitalized English words / discourse starters / titles that should NEVER be
// locked as anime character proper nouns during statistical mid-sentence entity extraction.
const GLOSSARY_STOPWORDS = new Set([
  'the', 'and', 'but', 'for', 'nor', 'yet', 'with', 'from', 'that', 'this', 'these', 'those',
  'what', 'when', 'where', 'which', 'while', 'who', 'whom', 'whose', 'why', 'how',
  'yes', 'yeah', 'yep', 'nah', 'nope', 'okay', 'well', 'wait', 'stop', 'hold', 'hey', 'hello',
  'sorry', 'please', 'thanks', 'thank', 'excuse', 'pardon', 'really', 'actually', 'maybe',
  'never', 'always', 'every', 'everyone', 'everything', 'someone', 'something', 'nothing',
  'nobody', 'anyone', 'anything', 'here', 'there', 'then', 'now', 'just', 'only', 'still',
  'even', 'also', 'too', 'very', 'much', 'more', 'most', 'some', 'many', 'all', 'both',
  'you', 'your', 'yours', 'she', 'her', 'hers', 'him', 'his', 'they', 'them', 'their',
  'our', 'ours', 'its', 'are', 'was', 'were', 'been', 'being', 'have', 'has', 'had',
  'will', 'would', 'shall', 'should', 'can', 'could', 'may', 'might', 'must', 'did', 'does',
  'don', 'doesn', 'didn', 'won', 'wouldn', 'can', 'couldn', 'shouldn', 'isn', 'aren', 'wasn',
  'god', 'lord', 'king', 'queen', 'prince', 'princess', 'sir', 'madam', 'miss', 'mister',
  'master', 'captain', 'commander', 'general', 'chief', 'boss', 'doctor', 'professor',
  'teacher', 'sensei', 'senpai', 'brother', 'sister', 'mother', 'father', 'mom', 'dad',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
  'january', 'february', 'march', 'april', 'june', 'july', 'august', 'september',
  'october', 'november', 'december',
  'english', 'japanese', 'portuguese', 'spanish', 'french', 'german', 'chinese', 'korean',
  'earth', 'world', 'heaven', 'hell', 'magic', 'guild', 'empire', 'kingdom', 'village',
  'academy', 'school', 'class', 'episode', 'chapter', 'part', 'season', 'movie', 'special',
  'opening', 'ending', 'preview', 'next', 'time', 'watch', 'right', 'left', 'back', 'come',
  'look', 'listen', 'tell', 'know', 'think', 'want', 'need', 'let', 'make', 'take', 'give',
  'good', 'bad', 'great', 'fine', 'true', 'false', 'sure', 'huh', 'hmm', 'whoa', 'wow',
  'aah', 'ahh', 'ugh', 'oof', 'tsk', 'heh', 'hah', 'haha', 'hehe',
]);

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

function getCuePlainText(cue: SubtitleCue): string {
  return cue.lines.join('\n').trim();
}

/**
 * Identifies non-translatable cues (pure symbols, punctuation, numbers, musical notes,
 * or raw ASS vector drawing paths) so they resolve instantly at zero translation cost.
 */
export function isNonTranslatableCueText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  // Raw ASS vector drawing commands like "m 0 0 l 120 0 120 40 0 40"
  if (/^m\s+-?\d+(?:\.\d+)?\s+-?\d+(?:\.\d+)?(?:\s+[lbspc]\s+[-\d.\s]+)+$/i.test(trimmed)) {
    return true;
  }
  // Strip punctuation, digits, musical notes, arrows, brackets, whitespace
  const lexical = trimmed.replace(
    /[\s\d.,!?;:'"`~@#$%^&*()\-_=+[\]{}<>/\\|—–…♪♫♬★☆♡♥•·«»「」『』【】（）！？。、]+/g,
    ''
  );
  return lexical.length === 0;
}

/**
 * Canonical key for set-theoretic equivalence-class deduplication of subtitle cues.
 * Heavy ASS tracks with karaoke/signs/repeated exclamations collapse by 40-70%.
 */
export function normalizeCueTextForDedup(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

/**
 * Identifies short, elliptical, or discourse-dependent lines (e.g. "Get along?",
 * "Really?", "Wait...", "Him?", "Right?", "Normal?") whose natural translation
 * depends strongly on the preceding/following dialogue lines.
 * Such cues should NOT be collapsed across distant scenes or served from a
 * context-free global translation memory.
 */
export function isContextSensitiveSubtitleCue(text: string): boolean {
  const norm = normalizeCueTextForDedup(text);
  if (!norm || isNonTranslatableCueText(norm)) return false;
  // Multi-speaker lines or longer self-contained sentences carry their own context
  if (norm.includes('\n')) return false;
  const words = norm
    .replace(/[.,!?;:'"`~()[\]{}<>/\\|—–…«»「」『』]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return false;
  // Elliptical / echo questions or exclamations of <= 5 words (e.g. "Get along?", "Care about me?")
  if (/[?？!！…]$/.test(norm) && words.length <= 5 && norm.length <= 36) {
    return true;
  }
  // Very short fragments / reactions / pronoun replies of <= 3 words and <= 24 chars
  if (words.length <= 3 && norm.length <= 24) {
    return true;
  }
  return false;
}

/**
 * Finds the nearest preceding translatable source cue text before `index`
 * (within a short dialogue window) to scope context-sensitive short lines.
 */
export function getImmediatePreviousSourceText(
  cues: readonly SubtitleCue[],
  index: number
): string {
  const minIdx = Math.max(0, index - 3);
  for (let i = index - 1; i >= minIdx; i -= 1) {
    const prev = normalizeCueTextForDedup(getCuePlainText(cues[i]));
    if (prev && !isNonTranslatableCueText(prev)) {
      return prev.slice(0, 180);
    }
  }
  return '';
}

/**
 * Builds a cache key for a cue inside an episode:
 * - Self-contained sentences use their normalized source text (maximum reuse).
 * - Context-sensitive short/elliptical lines include their immediate preceding
 *   source line so Scene A's "Get along?" never collides with Scene B's.
 */
export function buildContextualSourceCacheKey(
  cues: readonly SubtitleCue[],
  index: number
): string {
  const cue = cues[index];
  if (!cue) return '';
  const norm = normalizeCueTextForDedup(getCuePlainText(cue));
  if (!norm) return '';
  if (!isContextSensitiveSubtitleCue(norm)) return norm;
  const prev = getImmediatePreviousSourceText(cues, index);
  return prev ? `${prev}${CONTEXT_KEY_SEPARATOR}${norm}` : norm;
}

export function buildCueEquivalenceClasses(
  cues: readonly SubtitleCue[]
): CueEquivalencePartition {
  const nonTranslatable: Record<number, string> = {};
  const keyByIndex = new Map<number, string>();
  const indicesByKey = new Map<string, number[]>();

  for (let i = 0; i < cues.length; i += 1) {
    const text = getCuePlainText(cues[i]);
    if (isNonTranslatableCueText(text)) {
      if (text) {
        nonTranslatable[i] = text;
      }
      continue;
    }
    const key = normalizeCueTextForDedup(text);
    keyByIndex.set(i, key);
    const bucket = indicesByKey.get(key);
    if (bucket) {
      bucket.push(i);
    } else {
      indicesByKey.set(key, [i]);
    }
  }

  return {
    nonTranslatable,
    keyByIndex,
    indicesByKey,
    uniqueTranslatableCount: indicesByKey.size,
  };
}

/**
 * Statistical Named-Entity & Japanese Honorific Extractor (Zero-LLM, O(N) over episode).
 * Computes mid-sentence capitalization probability P(cap | mid-sentence) and honorific
 * co-occurrence to lock character names/places/honorifics so free NMT never translates
 * names like "Fern" -> "Samambaia" or "Stark" -> "Rígido".
 */
export function extractStatisticalAnimeGlossary(
  cues: readonly SubtitleCue[],
  animeTitle?: string
): string[] {
  const honorificCompounds = new Map<string, number>();
  const midCapCounts = new Map<string, number>();
  const lowerCounts = new Map<string, number>();

  const honorificRe =
    /\b([A-Z][a-zA-Z']{1,22})-(san|kun|chan|sama|sensei|senpai|dono|nii|nee|niisan|neesan|oniichan|oneechan|tan)\b/g;

  for (const cue of cues) {
    const text = getCuePlainText(cue);
    if (!text || isNonTranslatableCueText(text)) continue;

    // 1. Honorific-bound names (highest precision signal in anime subtitles)
    let hm: RegExpExecArray | null;
    honorificRe.lastIndex = 0;
    while ((hm = honorificRe.exec(text)) !== null) {
      const full = hm[0];
      const stem = hm[1];
      honorificCompounds.set(full, (honorificCompounds.get(full) ?? 0) + 1);
      if (stem.length >= 3 && !GLOSSARY_STOPWORDS.has(stem.toLowerCase())) {
        midCapCounts.set(stem, (midCapCounts.get(stem) ?? 0) + 2);
      }
    }

    // 2. Token-level mid-sentence capitalization statistics
    const lines = text.split('\n');
    for (const line of lines) {
      // Split into sentence-like clauses so the first word of a sentence is excluded from mid-cap
      const clauses = line.split(/(?:[.!?…—–:]+\s+|\s*-\s+)/);
      for (const clause of clauses) {
        const tokens = clause.match(/[A-Za-z][A-Za-z']{1,22}/g);
        if (!tokens) continue;
        for (let tIdx = 0; tIdx < tokens.length; tIdx += 1) {
          const tok = tokens[tIdx];
          const lower = tok.toLowerCase();
          if (tok === lower) {
            lowerCounts.set(lower, (lowerCounts.get(lower) ?? 0) + 1);
            continue;
          }
          // Skip ALL-CAPS shouting words ("STOP", "WHAT") and single-letter "I"
          const isTitleCase = /^[A-Z][a-z]{2,20}$/.test(tok);
          if (!isTitleCase) continue;
          if (tIdx === 0) continue; // sentence/clause initial
          if (GLOSSARY_STOPWORDS.has(lower)) continue;
          midCapCounts.set(tok, (midCapCounts.get(tok) ?? 0) + 1);
        }
      }
    }
  }

  const locked = new Set<string>();

  for (const [compound] of honorificCompounds.entries()) {
    locked.add(compound);
  }

  // Keep tokens with P(cap | mid-sentence) >= 0.72 and frequency >= 2
  for (const [term, capCount] of midCapCounts.entries()) {
    if (capCount < 2) continue;
    const lowCount = lowerCounts.get(term.toLowerCase()) ?? 0;
    const prob = capCount / (capCount + lowCount);
    if (prob >= 0.72) {
      locked.add(term);
    }
  }

  // Also inspect animeTitle for rare proper nouns that appear in the episode
  if (animeTitle) {
    const titleTokens = animeTitle.match(/\b[A-Z][a-z]{3,20}\b/g) ?? [];
    for (const tok of titleTokens) {
      if (GLOSSARY_STOPWORDS.has(tok.toLowerCase())) continue;
      if ((midCapCounts.get(tok) ?? 0) >= 1) {
        locked.add(tok);
      }
    }
  }

  // Sort longest-first so "Fern-san" is masked before "Fern"
  return Array.from(locked)
    .sort((a, b) => b.length - a.length)
    .slice(0, 40);
}

function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Masks locked proper nouns / honorifics with NMT-invariant alphanumeric sentinels
 * (QZ0ZQ, QZ1ZQ, ...) so free neural translators preserve character names verbatim.
 */
export function maskGlossaryTerms(
  text: string,
  glossary: readonly string[]
): MaskedGlossaryResult {
  if (!text || glossary.length === 0) {
    return { masked: text, tokens: [] };
  }
  const tokens: Array<{ token: string; original: string }> = [];
  let masked = text;

  for (const term of glossary) {
    if (!term || !masked.includes(term)) continue;
    const pattern = new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(term)}(?![A-Za-z0-9])`, 'g');
    if (!pattern.test(masked)) continue;
    const token = `QZ${tokens.length}ZQ`;
    pattern.lastIndex = 0;
    masked = masked.replace(pattern, token);
    tokens.push({ token, original: term });
  }

  return { masked, tokens };
}

export function unmaskGlossaryTerms(
  text: string,
  tokens: ReadonlyArray<{ token: string; original: string }>
): string {
  if (!text || tokens.length === 0) return text;
  let out = text;
  // Unmask in reverse order and tolerate spaces that free NMT occasionally inserts
  // inside alphanumeric sentinels (e.g. "QZ 0 ZQ", "QZ0 ZQ", "qz 0zq").
  for (let i = tokens.length - 1; i >= 0; i -= 1) {
    const { token, original } = tokens[i];
    const indexMatch = /^QZ(\d+)ZQ$/i.exec(token);
    const re = indexMatch
      ? new RegExp(`Q\\s*Z\\s*${indexMatch[1]}\\s*Z\\s*Q`, 'gi')
      : new RegExp(escapeRegExp(token), 'gi');
    out = out.replace(re, original);
  }
  return out;
}

/**
 * Detects leaked internal translation sentinels (QZ0ZQ, QZBRZQ, QZID12ZQ, etc.)
 * including whitespace-mutated variants so corrupted MT output is never cached
 * or rendered verbatim on screen.
 */
export function hasLeakedTranslationSentinel(text: string): boolean {
  if (!text) return false;
  return /\bQ\s*Z\s*(?:ID\s*\d+|BR|\d+)\s*Z\s*Q\b/i.test(text);
}

/**
 * Strips any residual internal translation markers from a translated string as a
 * last-line safety net when a single cue is rendered.
 */
export function stripLeakedTranslationSentinels(text: string): string {
  if (!text) return '';
  return text
    .replace(/\s*\bQ\s*Z\s*BR\s*Z\s*Q\b\s*/gi, '\n')
    .replace(/\bQ\s*Z\s*ID\s*\d+\s*Z\s*Q\b\s*/gi, '')
    .trim();
}

function normalizeForEchoComparison(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9faf]+/g, ' ')
    .trim();
}

/**
 * Detects when an upstream translator silently echoed back a multi-word source
 * sentence unchanged for a cross-language pair (e.g. EN -> PT-BR returning the
 * exact English sentence), while still allowing single proper nouns, names,
 * interjections, or short cognates ("Ok", "Senpai", "Araragi", "Bakemonogatari").
 */
export function isUntranslatedSourceEcho(
  sourceText: string,
  translatedText: string,
  sourceCode: string | undefined,
  targetLang: SubtitleTargetLanguage
): boolean {
  const srcNorm = normalizeForEchoComparison(sourceText);
  const dstNorm = normalizeForEchoComparison(translatedText);
  if (!srcNorm || !dstNorm || srcNorm !== dstNorm) return false;

  const normalizedSource = (sourceCode ?? '').trim().toLowerCase();
  const targetPrefix = targetLang === 'pt-BR' ? 'pt' : targetLang;
  if (
    normalizedSource === targetPrefix ||
    normalizedSource === targetLang.toLowerCase() ||
    (targetPrefix === 'pt' && (normalizedSource === 'por' || normalizedSource === 'pob')) ||
    (targetPrefix === 'en' && normalizedSource === 'eng') ||
    (targetPrefix === 'ja' && normalizedSource === 'jpn')
  ) {
    return false;
  }

  // Short single-word / 2-word proper nouns or interjections can legitimately stay identical
  const words = srcNorm.split(' ').filter(Boolean);
  if (words.length < 3 && srcNorm.length < 18) return false;

  // Multi-word sentence (3+ words or >=18 chars) echoed verbatim across distinct languages
  return true;
}

/**
 * Discourse Temporal Clustering: merges adjacent continuation cues (no terminal
 * punctuation, inter-cue gap <= 1.25s, single speaker) into one coherent clause
 * so NMT preserves grammatical gender, verb tense, and pronoun cohesion.
 */
export function clusterContinuationCues(
  items: readonly SubtitleTranslationBatchItem[]
): DiscourseCueCluster[] {
  const clusters: DiscourseCueCluster[] = [];
  let i = 0;

  while (i < items.length) {
    const group: SubtitleTranslationBatchItem[] = [items[i]];
    let merged = items[i].text.trim();

    while (group.length < 3 && i + group.length < items.length) {
      const prev = group[group.length - 1];
      const next = items[i + group.length];

      // Must be immediately sequential indices
      if (next.index !== prev.index + 1) break;

      // Temporal gap check when timestamps are available
      if (
        typeof prev.endSeconds === 'number' &&
        typeof next.startSeconds === 'number'
      ) {
        const gap = next.startSeconds - prev.endSeconds;
        if (gap > 1.25 || gap < -0.5) break;
      }

      const prevText = prev.text.trim();
      const nextText = next.text.trim();

      // Do not merge multi-speaker cues or lines with explicit internal breaks
      if (
        prevText.includes('\n') ||
        nextText.includes('\n') ||
        /^[-–—]\s/.test(prevText) ||
        /^[-–—]\s/.test(nextText)
      ) {
        break;
      }

      // Stop merging if previous cue already completed a sentence
      if (/[.!?…"”」』:]$/.test(prevText)) break;

      // Keep merged clauses compact so NMT stays crisp
      if (merged.length + 1 + nextText.length > 230) break;

      group.push(next);
      merged = `${merged} ${nextText}`;
    }

    clusters.push({
      items: group,
      mergedText: merged,
      weights: group.map((it) => Math.max(1, it.text.trim().length)),
    });
    i += group.length;
  }

  return clusters;
}

/**
 * Boundary-Aware Proportional Word Alignment: splits a translated multi-cue clause
 * back onto the exact original cue grid proportional to source character weights,
 * preferring natural clause punctuation (comma, semicolon, dash) near target ratios.
 */
export function splitTranslatedClusterProportionally(
  translatedText: string,
  weights: readonly number[]
): string[] {
  const clean = translatedText.trim().replace(/\s+/g, ' ');
  if (weights.length <= 1) return [clean];
  const words = clean.split(' ').filter(Boolean);
  if (words.length <= 1) {
    return weights.map((_, idx) => (idx === 0 ? clean : ''));
  }

  const totalWeight = weights.reduce((acc, w) => acc + Math.max(1, w), 0);
  const cumulativeWordChars: number[] = [0];
  for (const w of words) {
    cumulativeWordChars.push(cumulativeWordChars[cumulativeWordChars.length - 1] + w.length + 1);
  }
  const totalChars = Math.max(1, cumulativeWordChars[words.length] - 1);

  const segments: string[] = [];
  let startWord = 0;
  let runningWeight = 0;

  for (let segIdx = 0; segIdx < weights.length - 1; segIdx += 1) {
    runningWeight += Math.max(1, weights[segIdx]);
    const targetRatio = runningWeight / totalWeight;
    const remainingSegs = weights.length - 1 - segIdx;
    const minSplit = startWord + 1;
    const maxSplit = Math.max(minSplit, words.length - remainingSegs);

    if (minSplit >= words.length) {
      segments.push('');
      continue;
    }

    let bestSplit = minSplit;
    let bestCost = Number.POSITIVE_INFINITY;

    for (let split = minSplit; split <= maxSplit; split += 1) {
      const actualRatio = cumulativeWordChars[split] / totalChars;
      let cost = Math.abs(actualRatio - targetRatio);
      const prevWord = words[split - 1] ?? '';
      // Prefer splitting right after natural clause punctuation
      if (/[,;:—–]$/.test(prevWord)) {
        cost -= 0.08;
      }
      if (cost < bestCost) {
        bestCost = cost;
        bestSplit = split;
      }
    }

    segments.push(words.slice(startWord, bestSplit).join(' ').trim());
    startWord = bestSplit;
  }

  segments.push(words.slice(startWord).join(' ').trim());
  return segments;
}

/**
 * Lightweight linguistic post-processor for natural subtitle typography & PT-BR anime phrasing.
 */
export function polishAnimeSubtitleTranslation(
  text: string,
  targetLang: SubtitleTargetLanguage
): string {
  if (!text) return '';
  let out = text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) =>
      line
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/\s+([,.;!?…])/g, '$1')
        .replace(/([(\[«"“])\s+/g, '$1')
        .replace(/\s+([)\]»"”])/g, '$1')
        .replace(/\.{4,}/g, '...')
        .replace(/\s*…\s*/g, '... ')
        .replace(/\.\.\.\s+([!?])/g, '...$1')
        .trim()
    )
    .filter(Boolean)
    .join('\n');

  if (targetLang === 'pt-BR') {
    out = out
      .replace(/\bO que\?/g, 'O quê?')
      .replace(/\bO que!/g, 'O quê!')
      .replace(/\bPor que\?/g, 'Por quê?')
      .replace(/\bpor que\?/g, 'por quê?')
      .replace(/\bNão se preocupe com isso\b/gi, (m) =>
        m[0] === 'N' ? 'Não se preocupe' : 'não se preocupe'
      );
  }

  return out.trim();
}

/**
 * Preserves terminal question mark when the source cue is clearly a single-line
 * question (e.g. "Get along?") and MT accidentally dropped the trailing "?".
 */
export function preserveQuestionPunctuation(
  sourceText: string,
  translatedText: string,
  targetLang: SubtitleTargetLanguage
): string {
  const src = sourceText.trim();
  const dst = translatedText.trim();
  if (!src || !dst) return dst;
  if (/[?？]$/.test(src) && !/[?？!！…]$/.test(dst)) {
    const cleanEnd = dst.replace(/\.$/, '');
    const qMark = targetLang === 'ja' ? '？' : '?';
    return `${cleanEnd}${qMark}`;
  }
  return dst;
}

/**
 * Selects the next window of untranslated cues prioritized around the active
 * playhead (so seeking anywhere in an episode immediately translates nearby dialogue)
 * with set-theoretic deduplication and sliding-window context.
 */
export function selectNextTranslationBatch(
  cues: readonly SubtitleCue[],
  translatedMap: Readonly<Record<number, string>>,
  currentTimeSeconds: number,
  batchSize = 20,
  contextWindow = 4,
  options?: {
    deduplicate?: boolean;
    horizonSeconds?: number;
  }
): SubtitleTranslationBatchPlan | null {
  if (cues.length === 0) return null;
  const safeBatchSize = Math.max(1, Math.min(60, Math.floor(batchSize)));
  const safeContextWindow = Math.max(0, Math.min(8, Math.floor(contextWindow)));
  const playheadThreshold = Math.max(0, currentTimeSeconds);
  const horizonSeconds = Math.max(30, options?.horizonSeconds ?? 210);
  const deduplicate = options?.deduplicate ?? true;

  const partition = deduplicate ? buildCueEquivalenceClasses(cues) : null;

  // Locate the first cue still visible at or starting after the current playhead
  let startIndex = cues.findIndex((cue) => cue.endSeconds >= playheadThreshold);
  if (startIndex < 0) startIndex = 0;

  const isEligible = (idx: number): boolean => {
    if (translatedMap[idx] !== undefined) return false;
    const text = getCuePlainText(cues[idx]);
    if (!text) return false;
    if (deduplicate && isNonTranslatableCueText(text)) return false;
    return true;
  };

  // Find first untranslated cue from startIndex forward; if all ahead are done, wrap from 0
  let anchor = -1;
  for (let i = startIndex; i < cues.length; i += 1) {
    if (isEligible(i)) {
      anchor = i;
      break;
    }
  }
  if (anchor < 0) {
    for (let i = 0; i < startIndex; i += 1) {
      if (isEligible(i)) {
        anchor = i;
        break;
      }
    }
  }
  if (anchor < 0) return null;

  const inPlayheadHorizon =
    cues[anchor].startSeconds <= playheadThreshold + horizonSeconds &&
    cues[anchor].endSeconds >= Math.max(0, playheadThreshold - 10);

  const indices: number[] = [];
  const items: SubtitleTranslationBatchItem[] = [];
  const duplicateFanOut: Record<number, number[]> = {};
  const seenCanonicalKeys = new Set<string>();

  for (let i = anchor; i < cues.length && items.length < safeBatchSize; i += 1) {
    if (!isEligible(i)) continue;
    const text = getCuePlainText(cues[i]);
    if (!text) continue;

    if (partition) {
      const key = partition.keyByIndex.get(i);
      if (key) {
        if (isContextSensitiveSubtitleCue(key)) {
          // Keep context-sensitive short lines in-place so each scene translates with its own context
          duplicateFanOut[i] = [i];
        } else {
          if (seenCanonicalKeys.has(key)) continue;
          seenCanonicalKeys.add(key);
          const dupIndices = (partition.indicesByKey.get(key) ?? [i]).filter(
            (dupIdx) => translatedMap[dupIdx] === undefined
          );
          duplicateFanOut[i] = dupIndices.length > 0 ? dupIndices : [i];
        }
      }
    }

    indices.push(i);
    items.push({
      index: i,
      text: text.slice(0, 500),
      startSeconds: cues[i].startSeconds,
      endSeconds: cues[i].endSeconds,
    });
  }

  if (items.length === 0) return null;

  const previousContext: string[] = [];
  const previousContextSource: string[] = [];
  const ctxStart = Math.max(0, anchor - safeContextWindow);
  for (let i = ctxStart; i < anchor; i += 1) {
    const srcLine = getCuePlainText(cues[i]).trim();
    if (!srcLine || isNonTranslatableCueText(srcLine)) continue;
    previousContextSource.push(srcLine.slice(0, 240));
    const displayLine = (translatedMap[i] ?? srcLine).trim();
    if (displayLine && !isNonTranslatableCueText(displayLine)) {
      previousContext.push(displayLine.slice(0, 260));
    }
  }

  // Look-ahead context: up to 2 immediate following source cues right after the batch
  const nextContext: string[] = [];
  const lastIdx = indices[indices.length - 1];
  for (let i = lastIdx + 1; i < cues.length && nextContext.length < 2; i += 1) {
    const srcLine = getCuePlainText(cues[i]).trim();
    if (srcLine && !isNonTranslatableCueText(srcLine)) {
      nextContext.push(srcLine.slice(0, 240));
    }
  }

  return {
    indices,
    items,
    previousContext,
    previousContextSource,
    nextContext,
    inPlayheadHorizon,
    duplicateFanOut,
  };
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

function normalizeCueMatchKey(cue: SubtitleCue): string {
  return cue.lines
    .join('\n')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Remaps an index-keyed translation map from `prevCues` onto `nextCues` after a
 * playhead-first partial cue list is merged with a full-episode backfill.
 * Matches by (normalized source text + timestamp within 150ms), falls back to
 * `cachedFullMap` when available, and reuses identical canonical source text.
 */
export function remapTranslatedCuesAfterMerge(
  prevCues: readonly SubtitleCue[],
  nextCues: readonly SubtitleCue[],
  prevMap: Readonly<Record<number, string>>,
  cachedFullMap?: Readonly<Record<number, string>>
): Record<number, string> {
  if (nextCues.length === 0) return {};

  const timedByText = new Map<
    string,
    Array<{ startSeconds: number; translated: string }>
  >();
  const canonicalByText = new Map<string, string>();

  for (const [rawIdx, translated] of Object.entries(prevMap)) {
    const idx = Number(rawIdx);
    if (
      !Number.isInteger(idx) ||
      idx < 0 ||
      idx >= prevCues.length ||
      typeof translated !== 'string' ||
      !translated.trim()
    ) {
      continue;
    }
    const cue = prevCues[idx];
    const key = normalizeCueMatchKey(cue);
    if (!key) continue;
    let list = timedByText.get(key);
    if (!list) {
      list = [];
      timedByText.set(key, list);
    }
    list.push({ startSeconds: cue.startSeconds, translated });
    if (!canonicalByText.has(key)) {
      canonicalByText.set(key, translated);
    }
  }

  const nextMap: Record<number, string> = {};
  for (let i = 0; i < nextCues.length; i += 1) {
    const cue = nextCues[i];
    const key = normalizeCueMatchKey(cue);
    if (key) {
      const candidates = timedByText.get(key);
      if (candidates) {
        let best: { startSeconds: number; translated: string } | null = null;
        let bestDiff = 0.151;
        for (const cand of candidates) {
          const diff = Math.abs(cand.startSeconds - cue.startSeconds);
          if (diff < bestDiff) {
            bestDiff = diff;
            best = cand;
          }
        }
        if (best) {
          nextMap[i] = best.translated;
          continue;
        }
      }
    }

    if (key) {
      const canonical = canonicalByText.get(key);
      if (canonical) {
        nextMap[i] = canonical;
        continue;
      }
    }

    const cachedVal = cachedFullMap?.[i];
    if (typeof cachedVal === 'string' && cachedVal.trim()) {
      nextMap[i] = cachedVal.trim();
    }
  }

  return nextMap;
}

/**
 * Sanity check that catches severe LLM/MT cue-index shifts (e.g. an 8-char
 * credit like "Animação" accidentally assigned to an 80-char sentence, or a
 * 3-word line receiving a full paragraph from a shifted neighbor).
 */
export function isPlausibleSubtitleTranslation(
  sourceText: string,
  translatedText: string,
  targetLang: SubtitleTargetLanguage = 'pt-BR'
): boolean {
  const src = normalizeCueTextForDedup(sourceText);
  const dst = normalizeCueTextForDedup(translatedText);
  if (!src || !dst) return false;
  if (hasLeakedTranslationSentinel(dst)) return false;

  // Japanese target scripts are naturally much more compact in characters than Latin
  if (targetLang === 'ja') {
    if (src.length >= 45 && dst.length < 4) return false;
    if (src.length <= 16 && dst.length > src.length * 4 + 28) return false;
    return true;
  }

  // Latin -> Latin (e.g. EN -> PT-BR or ES -> EN)
  const srcIsCjk = /[\u3040-\u30ff\u4e00-\u9faf]/.test(src);
  if (!srcIsCjk) {
    // Reject severe truncation (e.g. 79-char sentence -> 8-char "Animação")
    if (src.length >= 30 && dst.length < Math.max(10, Math.floor(src.length * 0.28))) {
      return false;
    }
    // Reject severe inflation (e.g. 16-char line -> 110-char merged/shifted cue)
    if (src.length >= 8 && dst.length > Math.max(48, Math.ceil(src.length * 3.4) + 18)) {
      return false;
    }
  }
  return true;
}

/**
 * Race-safe writeback of an async translation batch onto the CURRENT cue array.
 * Matches every returned translation to the canonical source text that was
 * actually sent (never blindly trusting stale array indices that may have
 * shifted while progressive MKV WebVTT chunks merged in flight).
 */
export function applyTranslatedBatchToCurrentCues(
  currentCues: readonly SubtitleCue[],
  prevMap: Readonly<Record<number, string>>,
  sentItems: readonly SubtitleTranslationBatchItem[],
  incoming: ReadonlyArray<{ index: number; text: string }>,
  options?: {
    targetLang?: SubtitleTargetLanguage;
  }
): Record<number, string> {
  if (incoming.length === 0 || currentCues.length === 0) {
    return { ...prevMap };
  }

  const targetLang = options?.targetLang ?? 'pt-BR';
  const sentByIndex = new Map<
    number,
    { canonical: string; startSeconds?: number; contextSensitive: boolean }
  >();
  for (const sent of sentItems) {
    const canonical = normalizeCueTextForDedup(sent.text);
    if (canonical) {
      sentByIndex.set(sent.index, {
        canonical,
        startSeconds: sent.startSeconds,
        contextSensitive: isContextSensitiveSubtitleCue(canonical),
      });
    }
  }

  // Separate self-contained canonical fan-out from scene-scoped context-sensitive entries
  const translatedByCanonical = new Map<string, string>();
  const timedContextEntries: Array<{
    sentIndex: number;
    canonical: string;
    startSeconds?: number;
    translated: string;
  }> = [];

  for (const item of incoming) {
    const cleanText =
      typeof item.text === 'string' ? stripLeakedTranslationSentinels(item.text) : '';
    if (!cleanText) continue;
    const sentMeta = sentByIndex.get(item.index);
    if (!sentMeta) continue;
    const normalizedTranslated = preserveQuestionPunctuation(
      sentMeta.canonical,
      cleanText,
      targetLang
    );
    if (!isPlausibleSubtitleTranslation(sentMeta.canonical, normalizedTranslated, targetLang)) {
      continue;
    }
    if (sentMeta.contextSensitive) {
      timedContextEntries.push({
        sentIndex: item.index,
        canonical: sentMeta.canonical,
        startSeconds: sentMeta.startSeconds,
        translated: normalizedTranslated,
      });
    } else {
      translatedByCanonical.set(sentMeta.canonical, normalizedTranslated);
    }
  }

  if (translatedByCanonical.size === 0 && timedContextEntries.length === 0) {
    return { ...prevMap };
  }

  const next: Record<number, string> = { ...prevMap };

  // 1. Apply self-contained canonical translations (including identical duplicates)
  if (translatedByCanonical.size > 0) {
    for (let i = 0; i < currentCues.length; i += 1) {
      const cueCanonical = normalizeCueTextForDedup(getCuePlainText(currentCues[i]));
      if (!cueCanonical) continue;
      const translated = translatedByCanonical.get(cueCanonical);
      if (translated) {
        next[i] = translated;
      }
    }
  }

  // 2. Apply context-sensitive short lines strictly to their matching scene cue
  //    (matching by exact timestamp within 0.25s first, then exact index+text)
  for (const entry of timedContextEntries) {
    let matchedIdx = -1;
    if (typeof entry.startSeconds === 'number') {
      let bestDiff = 0.251;
      for (let i = 0; i < currentCues.length; i += 1) {
        const cueCanonical = normalizeCueTextForDedup(getCuePlainText(currentCues[i]));
        if (cueCanonical !== entry.canonical) continue;
        const diff = Math.abs(currentCues[i].startSeconds - entry.startSeconds);
        if (diff < bestDiff) {
          bestDiff = diff;
          matchedIdx = i;
        }
      }
    }
    if (
      matchedIdx < 0 &&
      entry.sentIndex >= 0 &&
      entry.sentIndex < currentCues.length &&
      normalizeCueTextForDedup(getCuePlainText(currentCues[entry.sentIndex])) === entry.canonical
    ) {
      matchedIdx = entry.sentIndex;
    }
    if (matchedIdx >= 0) {
      next[matchedIdx] = entry.translated;
    }
  }

  return next;
}

function extractRawSourceFromCacheKey(cacheKey: string): string {
  const sepIdx = cacheKey.lastIndexOf(CONTEXT_KEY_SEPARATOR);
  return sepIdx >= 0 ? cacheKey.slice(sepIdx + CONTEXT_KEY_SEPARATOR.length) : cacheKey;
}

/**
 * Builds a content-addressed source-text -> translated-text dictionary for
 * immune-to-index-shift persistence in localStorage. Short context-sensitive cues
 * are scoped by their immediate preceding line so different scenes never collide.
 */
export function buildSourceKeyedTranslationCache(
  cues: readonly SubtitleCue[],
  translatedMap: Readonly<Record<number, string>>,
  existingBySource?: Readonly<Record<string, string>>,
  options?: {
    sourceCode?: string;
    targetLang?: SubtitleTargetLanguage;
  }
): Record<string, string> {
  const targetLang = options?.targetLang ?? 'pt-BR';
  const sourceCode = options?.sourceCode;
  const out: Record<string, string> = {};

  if (existingBySource) {
    for (const [cacheKey, cachedVal] of Object.entries(existingBySource)) {
      const trimmed = typeof cachedVal === 'string' ? cachedVal.trim() : '';
      const rawSource = extractRawSourceFromCacheKey(cacheKey);
      if (
        cacheKey &&
        rawSource &&
        trimmed &&
        !isNonTranslatableCueText(rawSource) &&
        isPlausibleSubtitleTranslation(rawSource, trimmed, targetLang) &&
        !isUntranslatedSourceEcho(rawSource, trimmed, sourceCode, targetLang)
      ) {
        out[cacheKey] = trimmed;
      }
    }
  }

  for (const [rawIdx, translated] of Object.entries(translatedMap)) {
    const idx = Number(rawIdx);
    if (
      !Number.isInteger(idx) ||
      idx < 0 ||
      idx >= cues.length ||
      typeof translated !== 'string' ||
      !translated.trim()
    ) {
      continue;
    }
    const rawSource = normalizeCueTextForDedup(getCuePlainText(cues[idx]));
    if (!rawSource || isNonTranslatableCueText(rawSource)) continue;
    const cacheKey = buildContextualSourceCacheKey(cues, idx);
    if (!cacheKey) continue;
    const clean = translated.trim();
    if (!isPlausibleSubtitleTranslation(rawSource, clean, targetLang)) continue;
    if (isUntranslatedSourceEcho(rawSource, clean, sourceCode, targetLang)) continue;
    out[cacheKey] = clean;
  }
  return out;
}

/**
 * Hydrates a content-addressed translation cache onto any cue array (partial,
 * seek-window, or full episode) strictly by matching contextual source keys,
 * automatically ignoring any poisoned/untranslated/corrupted cached entries.
 */
export function hydrateCachedTranslationsForCues(
  cues: readonly SubtitleCue[],
  cachedBySource: Readonly<Record<string, string>>,
  existingMap?: Readonly<Record<number, string>>,
  options?: {
    sourceCode?: string;
    targetLang?: SubtitleTargetLanguage;
  }
): Record<number, string> {
  const targetLang = options?.targetLang ?? 'pt-BR';
  const sourceCode = options?.sourceCode;
  const out: Record<number, string> = existingMap ? { ...existingMap } : {};
  for (let i = 0; i < cues.length; i += 1) {
    if (out[i] !== undefined) continue;
    const rawSource = normalizeCueTextForDedup(getCuePlainText(cues[i]));
    if (!rawSource) continue;
    const contextualKey = buildContextualSourceCacheKey(cues, i);
    const hit =
      cachedBySource[contextualKey] ??
      (!isContextSensitiveSubtitleCue(rawSource) ? cachedBySource[rawSource] : undefined);
    if (typeof hit !== 'string' || !hit.trim()) continue;
    const clean = hit.trim();
    if (!isPlausibleSubtitleTranslation(rawSource, clean, targetLang)) continue;
    if (isUntranslatedSourceEcho(rawSource, clean, sourceCode, targetLang)) continue;
    out[i] = clean;
  }
  return out;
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

export function loadCachedTranslatedCuesBySource(
  cacheKey: string,
  storage?: Pick<Storage, 'getItem'>
): Record<string, string> {
  const target =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) return {};
  try {
    const raw = target.getItem(cacheKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<SubtitleTranslationCacheEntry>;
    if (!parsed || typeof parsed !== 'object' || parsed.version !== 4 || !parsed.translationsBySource) {
      return {};
    }
    const out: Record<string, string> = {};
    for (const [sourceKey, v] of Object.entries(parsed.translationsBySource)) {
      if (sourceKey && typeof v === 'string' && v.trim()) {
        out[sourceKey] = v.trim();
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveCachedTranslatedCuesBySource(
  cacheKey: string,
  targetLang: SubtitleTargetLanguage,
  translationsBySource: Record<string, string>,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
): void {
  const target =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) return;
  try {
    const payload: SubtitleTranslationCacheEntry = {
      version: 4,
      updatedAt: Date.now(),
      targetLang,
      translationsBySource,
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
      version: 2,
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

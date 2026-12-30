import type { AnimeDetailsPayload } from './games-logic.ts';
import type { AppLocale } from './i18n.ts';
import { resolveSubtitleMatchTokens } from './onboarding.ts';
import type { SubtitleCue } from './subtitles.ts';

export type SubtitleTargetLanguage = 'pt-BR' | 'en' | 'ja';

export type SubtitleTranslationEngine =
  | 'browser-local'
  | 'neural-free'
  | 'mymemory-free'
  | 'gemini-ai'
  | 'gemini-audio'
  | 'cache';

export type SubtitleSpeakerGender = 'female' | 'male' | 'unknown';

export interface SubtitleCastMember {
  name: string;
  gender?: SubtitleSpeakerGender;
  role?: 'main' | 'supporting';
  aliases?: string[];
}

export interface SubtitleStoryContext {
  synopsis?: string;
  cast?: SubtitleCastMember[];
}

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
  /** Optional explicit speaker name from ASS Name/Actor column */
  speaker?: string;
  /** Optional speaker gender resolved from anime cast roster */
  speakerGender?: SubtitleSpeakerGender;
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

const CACHE_PREFIX = 'replay:sub-translate:v7:';
const CACHE_INDEX_KEY = 'replay:sub-translate:v7:index';
const MAX_CACHED_TRACKS = 24;
const CONTEXT_KEY_SEPARATOR = ' ⟪ctx⟫ ';
const SPEAKER_KEY_SEPARATOR = ' ⟪spk⟫ ';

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

const GENDER_SENSITIVE_FIRST_PERSON_RE =
  /\b(?:thank\s+you(?:\s+(?:so|very)\s+much)?|thanks(?:\s+a\s+lot)?|much\s+obliged|(?:i['’]?m|i\s+am|i\s+was|i\s+feel|i\s+felt|i\s+got|i['’]?ve\s+been)\s+(?:so\s+|really\s+|very\s+|too\s+|pretty\s+|quite\s+|a\s+bit\s+|a\s+little\s+|just\s+|finally\s+)?(?:sorry|tired|exhausted|sleepy|ready|prepared|sure|certain|glad|happy|excited|relieved|worried|scared|afraid|nervous|embarrassed|ashamed|confused|lost|alone|lonely|bored|angry|mad|upset|hurt|fine|okay|ok|alright|good|grateful|thankful|honored|proud|satisfied|convinced|disappointed|surprised|shocked|amazed|impressed|curious|interested|busy|free|done|finished|hungry|full|drunk|sick|dizzy|alive|dead|awake|asleep|late|early|back|home|safe|stuck|trapped|caught|used\s+to|obsessed|addicted|pregnant|single|married|engaged|serious|honest|wrong|right|crazy|stupid|dumb|foolish|weak|strong|lucky|unlucky|shy|jealous|envious|welcome|obliged)|nice\s+to\s+meet\s+you|glad\s+to\s+meet\s+you|welcome\s+back)\b/i;

const GENDER_SENSITIVE_SECOND_PERSON_RE =
  /\b(?:(?:you['’]?re|you\s+are|you\s+were|are\s+you|were\s+you|you\s+look|you\s+seem|you\s+sound|you\s+got|you\s+became|you\s+stayed)\s+(?:so\s+|really\s+|very\s+|too\s+|pretty\s+|quite\s+|a\s+bit\s+|a\s+little\s+|just\s+|still\s+|always\s+|never\s+|not\s+)?(?:sorry|tired|exhausted|sleepy|ready|prepared|sure|certain|glad|happy|excited|relieved|worried|scared|afraid|nervous|embarrassed|ashamed|confused|lost|alone|lonely|bored|angry|mad|upset|hurt|injured|wounded|fine|okay|ok|alright|good|grateful|thankful|honored|proud|satisfied|convinced|disappointed|surprised|shocked|amazed|impressed|curious|interested|busy|free|done|finished|hungry|full|drunk|sick|dizzy|alive|dead|awake|asleep|late|early|safe|stuck|trapped|caught|used\s+to|obsessed|addicted|single|married|engaged|serious|honest|wrong|right|crazy|stupid|dumb|foolish|weak|strong|lucky|unlucky|shy|jealous|envious|quiet|cute|pretty|annoying|weird|strange|welcome|deceived|fooled|tricked))\b/i;

/**
 * Returns true when a cue contains 1st-person or 2nd-person expressions whose translation
 * into grammatically gendered languages (like PT-BR: "Obrigado/a", "cansado/a", "você está perdido/a")
 * depends on who is speaking or who is being addressed.
 */
export function isGenderSensitiveSubtitleCue(text: string): boolean {
  const norm = normalizeCueTextForDedup(text);
  if (!norm || isNonTranslatableCueText(norm)) return false;
  return (
    GENDER_SENSITIVE_FIRST_PERSON_RE.test(norm) ||
    GENDER_SENSITIVE_SECOND_PERSON_RE.test(norm)
  );
}

/**
 * Identifies short, elliptical, discourse-dependent, or speaker-gender-sensitive lines
 * (e.g. "Get along?", "Thank you.", "I'm so tired.") whose natural translation depends
 * strongly on the active speaker and surrounding dialogue turns.
 * Such cues should NOT be collapsed across distant scenes or served from a
 * context-free global translation memory.
 */
export function isContextSensitiveSubtitleCue(text: string): boolean {
  const norm = normalizeCueTextForDedup(text);
  if (!norm || isNonTranslatableCueText(norm)) return false;
  if (isGenderSensitiveSubtitleCue(norm)) {
    return true;
  }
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
 * Normalizes AniList/MAL character gender strings into canonical speaker gender.
 */
export function normalizeCastGender(raw: string | null | undefined): SubtitleSpeakerGender {
  if (!raw) return 'unknown';
  const lower = raw.trim().toLowerCase();
  if (lower === 'female' || lower === 'f' || lower === 'woman' || lower === 'girl') {
    return 'female';
  }
  if (lower === 'male' || lower === 'm' || lower === 'man' || lower === 'boy') {
    return 'male';
  }
  return 'unknown';
}

function normalizeCharacterLookupToken(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Builds a compact story & cast dossier (synopsis + top characters with normalized
 * gender and name aliases) from cached MAL/AniList anime details so Gemini can
 * disambiguate polysemous idioms ("taken in", "master") and preserve speaker gender.
 */
export function buildSubtitleStoryContextFromDetails(
  details: Pick<AnimeDetailsPayload, 'summary' | 'characters'> | null | undefined
): SubtitleStoryContext | null {
  if (!details) return null;

  const rawSummary = typeof details.summary === 'string' ? details.summary : '';
  const cleanSynopsis = rawSummary
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[Written by MAL Rewrite\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 560);

  const rawChars = Array.isArray(details.characters) ? details.characters : [];
  const sortedChars = [...rawChars].sort((a, b) => {
    const roleDiff = (a.role === 'MAIN' ? 0 : 1) - (b.role === 'MAIN' ? 0 : 1);
    if (roleDiff !== 0) return roleDiff;
    return (b.favourites ?? 0) - (a.favourites ?? 0);
  });

  const cast: SubtitleCastMember[] = [];
  const seenNames = new Set<string>();
  for (const ch of sortedChars) {
    if (cast.length >= 14) break;
    const name = typeof ch.name === 'string' ? ch.name.trim().slice(0, 64) : '';
    if (!name) continue;
    const key = normalizeCharacterLookupToken(name);
    if (!key || seenNames.has(key)) continue;
    seenNames.add(key);

    const aliasSet = new Set<string>();
    for (const alt of ch.alternativeNames ?? []) {
      const cleanAlt = typeof alt === 'string' ? alt.trim().slice(0, 40) : '';
      if (cleanAlt && cleanAlt.length >= 2 && cleanAlt !== name) {
        aliasSet.add(cleanAlt);
      }
    }
    const nameParts = name.split(/\s+/).filter((p) => p.length >= 3);
    if (nameParts.length >= 2) {
      for (const part of nameParts) {
        if (!GLOSSARY_STOPWORDS.has(part.toLowerCase())) {
          aliasSet.add(part);
        }
      }
    }

    const gender = normalizeCastGender(ch.gender);
    cast.push({
      name,
      ...(gender !== 'unknown' ? { gender } : {}),
      role: ch.role === 'MAIN' ? 'main' : 'supporting',
      ...(aliasSet.size > 0 ? { aliases: Array.from(aliasSet).slice(0, 4) } : {}),
    });
  }

  if (!cleanSynopsis && cast.length === 0) return null;
  return {
    ...(cleanSynopsis ? { synopsis: cleanSynopsis } : {}),
    ...(cast.length > 0 ? { cast } : {}),
  };
}

/**
 * Matches an ASS speaker tag (e.g. "Hitagi", "Senjougahara", "Michiru") against
 * the anime cast roster to resolve known character gender cleanly.
 */
export function resolveSpeakerGenderFromCast(
  speaker: string | undefined,
  cast?: readonly SubtitleCastMember[]
): SubtitleSpeakerGender {
  if (!speaker || !cast || cast.length === 0) return 'unknown';
  const needle = normalizeCharacterLookupToken(speaker);
  if (!needle) return 'unknown';

  // Exact full-name or alias match first
  for (const member of cast) {
    if (!member.gender || member.gender === 'unknown') continue;
    if (normalizeCharacterLookupToken(member.name) === needle) {
      return member.gender;
    }
    if (member.aliases?.some((a) => normalizeCharacterLookupToken(a) === needle)) {
      return member.gender;
    }
  }

  // Unique token match (e.g. ASS Name="Senjougahara" -> "Hitagi Senjougahara")
  if (needle.length >= 3) {
    const matchedGenders = new Set<SubtitleSpeakerGender>();
    for (const member of cast) {
      if (!member.gender || member.gender === 'unknown') continue;
      const tokens = normalizeCharacterLookupToken(member.name).split(' ');
      if (tokens.includes(needle)) {
        matchedGenders.add(member.gender);
      }
    }
    if (matchedGenders.size === 1) {
      return Array.from(matchedGenders)[0];
    }
  }

  return 'unknown';
}

/**
 * Extracts canonical character names and surnames from the cast roster so the
 * translation glossary locks them consistently across both Free NMT and Gemini.
 */
export function extractCastGlossaryNames(cast?: readonly SubtitleCastMember[]): string[] {
  if (!cast || cast.length === 0) return [];
  const names = new Set<string>();
  for (const member of cast.slice(0, 14)) {
    const clean = member.name.trim();
    if (clean.length >= 3) names.add(clean);
    for (const part of clean.split(/\s+/)) {
      if (
        part.length >= 4 &&
        /^[A-Z][a-zA-Z']+$/.test(part) &&
        !GLOSSARY_STOPWORDS.has(part.toLowerCase())
      ) {
        names.add(part);
      }
    }
  }
  return Array.from(names).sort((a, b) => b.length - a.length);
}

/**
 * Computes a tight bounded audio clip window `[startSeconds, durationSeconds]`
 * covering a batch of timed subtitle cues for Stage 3 multimodal Japanese audio
 * translation. Returns `null` when timestamps are absent or overly fragmented.
 */
export function computeBatchAudioWindow(
  items: readonly SubtitleTranslationBatchItem[],
  options?: {
    maxSpanSeconds?: number;
    minDurationSeconds?: number;
    padBeforeSeconds?: number;
    padAfterSeconds?: number;
  }
): { startSeconds: number; durationSeconds: number } | null {
  const maxSpan = Math.max(6, Math.min(34, options?.maxSpanSeconds ?? 30));
  const minDur = Math.max(3, Math.min(maxSpan, options?.minDurationSeconds ?? 4));
  const padBefore = Math.max(0, Math.min(2, options?.padBeforeSeconds ?? 0.6));
  const padAfter = Math.max(0, Math.min(2, options?.padAfterSeconds ?? 0.6));

  const timed = items.filter(
    (it): it is SubtitleTranslationBatchItem & { startSeconds: number; endSeconds: number } =>
      typeof it.startSeconds === 'number' &&
      Number.isFinite(it.startSeconds) &&
      it.startSeconds >= 0 &&
      typeof it.endSeconds === 'number' &&
      Number.isFinite(it.endSeconds) &&
      it.endSeconds > it.startSeconds
  );
  if (timed.length === 0) return null;

  const minStart = timed.reduce((acc, it) => Math.min(acc, it.startSeconds), Infinity);
  const maxEnd = timed.reduce((acc, it) => Math.max(acc, it.endSeconds), 0);
  if (!Number.isFinite(minStart) || maxEnd <= minStart) return null;

  // If cues span too widely (e.g. scattered backfill across minutes), cap around the
  // leading anchor window rather than pulling an oversized clip.
  const paddedStart = Math.max(0, minStart - padBefore);
  const rawSpan = maxEnd + padAfter - paddedStart;
  if (rawSpan > maxSpan * 2.5) {
    // Only use cues clustered near the batch anchor
    const anchorEnd = timed
      .filter((it) => it.startSeconds <= minStart + maxSpan - padAfter)
      .reduce((acc, it) => Math.max(acc, it.endSeconds), minStart + minDur);
    const boundedDur = Math.max(minDur, Math.min(maxSpan, anchorEnd + padAfter - paddedStart));
    return {
      startSeconds: Math.round(paddedStart * 10) / 10,
      durationSeconds: Math.round(boundedDur * 10) / 10,
    };
  }

  const durationSeconds = Math.max(minDur, Math.min(maxSpan, rawSpan));
  return {
    startSeconds: Math.round(paddedStart * 10) / 10,
    durationSeconds: Math.round(durationSeconds * 10) / 10,
  };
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
 * - Self-contained sentences without speaker tags use their normalized source text.
 * - Context-sensitive short/elliptical/gendered lines include their speaker tag (if any)
 *   and immediate preceding source line so Scene A's "Thank you." / "Get along?" never
 *   collides with Scene B's or another character's line.
 */
export function buildContextualSourceCacheKey(
  cues: readonly SubtitleCue[],
  index: number
): string {
  const cue = cues[index];
  if (!cue) return '';
  const norm = normalizeCueTextForDedup(getCuePlainText(cue));
  if (!norm) return '';
  const speakerPrefix = cue.speaker
    ? `${cue.speaker.trim().toLowerCase()}${SPEAKER_KEY_SEPARATOR}`
    : '';
  if (!isContextSensitiveSubtitleCue(norm)) {
    return speakerPrefix ? `${speakerPrefix}${norm}` : norm;
  }
  const prev = getImmediatePreviousSourceText(cues, index);
  const body = prev ? `${prev}${CONTEXT_KEY_SEPARATOR}${norm}` : norm;
  return speakerPrefix ? `${speakerPrefix}${body}` : body;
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

      // Never merge across two distinct explicitly tagged speakers
      if (
        prev.speaker &&
        next.speaker &&
        prev.speaker.trim().toLowerCase() !== next.speaker.trim().toLowerCase()
      ) {
        break;
      }

      // Do not merge multi-speaker cues or lines with explicit internal breaks
      if (
        prevText.includes('\n') ||
        nextText.includes('\n') ||
        /^[-–—]\s/.test(prevText) ||
        /^[-–—]\s/.test(nextText)
      ) {
        break;
      }

      // Stop merging only when previous cue actually ended a sentence (allow mid-sentence
      // continuations ending in comma or comma-inside-quotes like `this "master,"`).
      if (/[.!?…:]["”’'」』)\]]*$/.test(prevText)) break;

      // Keep merged clauses compact so NMT stays crisp
      if (merged.length + 1 + nextText.length > 260) break;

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

export interface LeadingStutterMatch {
  /** Leading punctuation / dialogue marker before the stutter (e.g. `"`, `...`, `— `) */
  leadingPunct: string;
  /** Raw stutter onset prefix (e.g. `B`, `Th`, `W`) */
  stutterOnset: string;
  /** The remainder starting at the clean full word (e.g. `But then it says...`) */
  cleanRemainder: string;
  /** Whether the original stutter onset was capitalized */
  isCapitalized: boolean;
  /** Whether the original stutter onset + following word were ALL-CAPS */
  isAllCaps: boolean;
}

const LEADING_STUTTER_RE =
  /^((?:[-–—]\s+|["“«(\[]|\.{3}\s*|…\s*)*)([A-Za-zÀ-ÖØ-öø-ÿ]{1,2})-([A-Za-zÀ-ÖØ-öø-ÿ]{1,28}(?:['’][A-Za-zÀ-ÖØ-öø-ÿ]+)?)(.*)$/s;

/**
 * Detects genuine leading dialogue stutters such as "B-But", "W-What?!", "Th-That's",
 * "I-I didn't", or `— S-Sorry...` while ignoring unrelated hyphenated compounds
 * ("X-ray", "T-shirt", "co-op") by verifying the stutter onset matches the start of
 * the immediately following word.
 */
export function extractLeadingStutter(text: string): LeadingStutterMatch | null {
  if (!text) return null;
  const trimmed = text.trim();
  const m = trimmed.match(LEADING_STUTTER_RE);
  if (!m) return null;

  const leadingPunct = m[1] ?? '';
  const onset = m[2] ?? '';
  const word = m[3] ?? '';
  const tail = m[4] ?? '';
  if (!onset || !word) return null;

  const onsetNorm = onset
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const wordNorm = word
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  // Require the stutter prefix to match the word's actual onset (e.g. "B" in "But", "Th" in "That", "I" in "I")
  if (!wordNorm.startsWith(onsetNorm)) {
    return null;
  }
  // Avoid false positives on two-letter words that look like abbreviations unless single-letter repeat ("I-I")
  if (onset.length === 2 && word.length < 3) {
    return null;
  }

  const isCapitalized = onset[0] === onset[0].toUpperCase() && onset[0] !== onset[0].toLowerCase();
  const isAllCaps =
    onset === onset.toUpperCase() &&
    word.length >= 2 &&
    word === word.toUpperCase() &&
    word !== word.toLowerCase();

  return {
    leadingPunct,
    stutterOnset: onset,
    cleanRemainder: `${word}${tail}`,
    isCapitalized,
    isAllCaps,
  };
}

/**
 * Strips a leading English/Latin stutter before sending text to Neural MT so
 * tokenizers translate the full word cleanly instead of leaking "B-Mas" or "W-O quê".
 */
export function stripLeadingStutterForMt(text: string): {
  stripped: string;
  stutter: LeadingStutterMatch | null;
} {
  const match = extractLeadingStutter(text);
  if (!match) {
    return { stripped: text, stutter: null };
  }
  return {
    stripped: `${match.leadingPunct}${match.cleanRemainder}`,
    stutter: match,
  };
}

function extractLocalizedStutterPrefix(
  word: string,
  targetLang: SubtitleTargetLanguage
): string | null {
  if (!word) return null;
  if (targetLang === 'ja') return null;

  const letters = word.match(/^[A-Za-zÀ-ÖØ-öø-ÿ]+/);
  if (!letters) return null;
  const alpha = letters[0];
  if (alpha.length === 0) return null;

  // Preserve natural Portuguese / English onset digraphs ("Ch-Chega", "Nh-", "Lh-", "Qu-Quem", "Sh-She", "Th-That")
  if (alpha.length >= 3) {
    const two = alpha.slice(0, 2).toLowerCase();
    const digraphs =
      targetLang === 'pt-BR'
        ? ['ch', 'nh', 'lh', 'qu', 'gu']
        : ['ch', 'sh', 'th', 'wh', 'ph'];
    if (digraphs.includes(two)) {
      return alpha.slice(0, 2);
    }
  }
  return alpha.slice(0, 1);
}

/**
 * Reapplies a natural target-language phonetic stutter onto a translated line
 * (e.g. `"Mas aí diz..."` -> `"M-Mas aí diz..."`, `"O quê?!"` -> `"O-O quê?!"`).
 */
export function reapplyLocalizedStutter(
  translatedText: string,
  stutter: LeadingStutterMatch | null,
  targetLang: SubtitleTargetLanguage
): string {
  if (!stutter || !translatedText || targetLang === 'ja') return translatedText;
  const trimmed = translatedText.trim();
  if (!trimmed) return translatedText;

  // If the translator already produced a valid matching stutter in target language, keep it
  if (extractLeadingStutter(trimmed)) {
    return trimmed;
  }

  const m = trimmed.match(/^((?:[-–—]\s+|["“«(\[]|\.{3}\s*|…\s*)*)([A-Za-zÀ-ÖØ-öø-ÿ][^\s]*)(.*)$/s);
  if (!m) return trimmed;
  const leadPunct = m[1] ?? '';
  const firstWord = m[2] ?? '';
  const rest = m[3] ?? '';

  const onset = extractLocalizedStutterPrefix(firstWord, targetLang);
  if (!onset) return trimmed;

  const formattedOnset = stutter.isAllCaps
    ? onset.toUpperCase()
    : stutter.isCapitalized
      ? onset[0].toUpperCase() + onset.slice(1).toLowerCase()
      : onset.toLowerCase();

  return `${leadPunct}${formattedOnset}-${firstWord}${rest}`;
}

/**
 * Repairs leaked foreign stutter prefixes on translated lines when the source had
 * a real stutter (e.g. EN `"B-But..."` -> PT `"B-Mas..."` is repaired to `"M-Mas..."`,
 * EN `"W-What?!"` -> PT `"W-O quê?!"` is repaired to `"O-O quê?!"`).
 */
export function repairMismatchedStutterInTranslation(
  sourceText: string,
  translatedText: string,
  targetLang: SubtitleTargetLanguage
): string {
  if (!sourceText || !translatedText || targetLang === 'ja') return translatedText;
  const srcStutter = extractLeadingStutter(sourceText);
  if (!srcStutter) return translatedText;

  const trimmedDst = translatedText.trim();
  // Already has a valid matching target-language stutter (e.g. "M-Mas")
  if (extractLeadingStutter(trimmedDst)) {
    return trimmedDst;
  }

  // Detect leaked foreign stutter prefix like "B-Mas" or "Th-Isso" where prefix matches source stutter
  const dstForeign = trimmedDst.match(
    /^((?:[-–—]\s+|["“«(\[]|\.{3}\s*|…\s*)*)([A-Za-zÀ-ÖØ-öø-ÿ]{1,2})-\s*([A-Za-zÀ-ÖØ-öø-ÿ][^\s]*)(.*)$/s
  );
  if (dstForeign) {
    const leadPunct = dstForeign[1] ?? '';
    const leakedOnset = (dstForeign[2] ?? '').toLowerCase();
    const firstWord = dstForeign[3] ?? '';
    const rest = dstForeign[4] ?? '';
    const srcOnsetLower = srcStutter.stutterOnset.toLowerCase();
    if (leakedOnset === srcOnsetLower || leakedOnset === srcOnsetLower[0]) {
      return reapplyLocalizedStutter(`${leadPunct}${firstWord}${rest}`, srcStutter, targetLang);
    }
  }

  return trimmedDst;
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
        .replace(/([(\[«“])\s+/g, '$1')
        .replace(/\s+([)\]»”])/g, '$1')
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

const PT_BR_PERSON_ADJ_MASC_TO_FEM = new Map<string, string>([
  ['cansado', 'cansada'],
  ['pronto', 'pronta'],
  ['surpreso', 'surpresa'],
  ['ocupado', 'ocupada'],
  ['preocupado', 'preocupada'],
  ['aliviado', 'aliviada'],
  ['atrasado', 'atrasada'],
  ['perdido', 'perdida'],
  ['confuso', 'confusa'],
  ['assustado', 'assustada'],
  ['exausto', 'exausta'],
  ['satisfeito', 'satisfeita'],
  ['convencido', 'convencida'],
  ['desapontado', 'desapontada'],
  ['envergonhado', 'envergonhada'],
  ['salvo', 'salva'],
  ['grato', 'grata'],
  ['apaixonado', 'apaixonada'],
  ['animado', 'animada'],
  ['empolgado', 'empolgada'],
  ['chateado', 'chateada'],
  ['irritado', 'irritada'],
  ['nervoso', 'nervosa'],
  ['sozinho', 'sozinha'],
  ['acordado', 'acordada'],
  ['acostumado', 'acostumada'],
  ['arrependido', 'arrependida'],
  ['orgulhoso', 'orgulhosa'],
  ['curioso', 'curiosa'],
  ['ansioso', 'ansiosa'],
  ['calmo', 'calma'],
  ['seguro', 'segura'],
  ['certo', 'certa'],
  ['errado', 'errada'],
  ['quieto', 'quieta'],
  ['calado', 'calada'],
  ['chato', 'chata'],
  ['lindo', 'linda'],
  ['bonito', 'bonita'],
  ['fofo', 'fofa'],
  ['bobo', 'boba'],
  ['tolo', 'tola'],
  ['louco', 'louca'],
  ['maluco', 'maluca'],
  ['estranho', 'estranha'],
  ['esquisito', 'esquisita'],
  ['enganado', 'enganada'],
  ['acolhido', 'acolhida'],
  ['machucado', 'machucada'],
  ['ferido', 'ferida'],
  ['disposto', 'disposta'],
  ['interessado', 'interessada'],
  ['entediado', 'entediada'],
  ['comovido', 'comovida'],
  ['tocado', 'tocada'],
  ['preso', 'presa'],
  ['solto', 'solta'],
  ['vivo', 'viva'],
  ['morto', 'morta'],
  ['bêbado', 'bêbada'],
  ['tímido', 'tímida'],
  ['ciumento', 'ciumenta'],
  ['teimoso', 'teimosa'],
  ['corajoso', 'corajosa'],
  ['medroso', 'medrosa'],
  ['mentiroso', 'mentirosa'],
  ['honesto', 'honesta'],
  ['sincero', 'sincera'],
  ['sério', 'séria'],
  ['obcecado', 'obcecada'],
  ['viciado', 'viciada'],
  ['casado', 'casada'],
  ['solteiro', 'solteira'],
  ['noivo', 'noiva'],
  ['bem-vindo', 'bem-vinda'],
]);

const PT_BR_PERSON_ADJ_FEM_TO_MASC = new Map<string, string>(
  Array.from(PT_BR_PERSON_ADJ_MASC_TO_FEM.entries()).map(([m, f]) => [f, m])
);

const PT_BR_FIRST_PERSON_PREDICATE_RE = new RegExp(
  `\\b(estou|tô|estava|tava|fiquei|sou|fui|fico|andei|me\\s+sinto)(\\s+(?:ainda|já|não|muito|tão|bem|meio|realmente|completamente|totalmente|super|um\\s+pouco))?\\s+([A-Za-zÀ-ÖØ-öø-ÿ-]+)\\b`,
  'gi'
);

const PT_BR_SECOND_PERSON_PREDICATE_RE = new RegExp(
  `\\b((?:você|cê)(?:\\s+(?:ainda|já|não|realmente|mesmo|também|sempre|nunca))?\\s+(?:está|tá|estava|tava|parece|parecia|ficou|fica|é|era|foi|anda|andava|continua|continuava|esteve|seja|fique))(\\s+(?:ainda|muito|tão|bem|meio|realmente|completamente|totalmente|super|um\\s+pouco))?\\s+([A-Za-zÀ-ÖØ-öø-ÿ-]+)\\b`,
  'gi'
);

function matchWordCasing(sourceWord: string, replacementLower: string): string {
  if (sourceWord === sourceWord.toUpperCase() && sourceWord !== sourceWord.toLowerCase()) {
    return replacementLower.toUpperCase();
  }
  if (sourceWord[0] === sourceWord[0].toUpperCase()) {
    return `${replacementLower[0].toUpperCase()}${replacementLower.slice(1)}`;
  }
  return replacementLower;
}

/**
 * Deterministic PT-BR 1st-person grammatical gender inflection guard when the speaker's
 * gender is explicitly known (from ASS Name/Actor + AniList/MAL cast roster or audio-assisted LLM).
 * Ensures unambiguous 1st-person phrases inflect accurately
 * (e.g. Senjougahara saying "Obrigado." -> "Obrigada.", "Estou cansado." -> "Estou cansada.").
 */
export function applyKnownSpeakerGenderInflection(
  translatedText: string,
  speakerGender: SubtitleSpeakerGender | undefined,
  targetLang: SubtitleTargetLanguage
): string {
  if (
    !translatedText ||
    targetLang !== 'pt-BR' ||
    (speakerGender !== 'female' && speakerGender !== 'male')
  ) {
    return translatedText;
  }

  let out = translatedText;

  if (speakerGender === 'female') {
    out = out.replace(/\bobrigado\b/gi, (match, offset: number, full: string) => {
      const before = full.slice(Math.max(0, offset - 20), offset);
      if (/(?:\b(?:ele|disse|falou|dizer|falar|um|o|seu|meu|foi|é|está|estava|ficou)\s+)$/i.test(before)) {
        return match;
      }
      return matchWordCasing(match, 'obrigada');
    });

    out = out.replace(
      PT_BR_FIRST_PERSON_PREDICATE_RE,
      (fullMatch, verb: string, adverb: string | undefined, adj: string) => {
        // Guard "eu estava" vs "ele/ela estava" so 3rd-person "ele estava perdido" isn't touched
        if (/^(?:estava|tava)$/i.test(verb)) {
          return fullMatch;
        }
        const mapped = PT_BR_PERSON_ADJ_MASC_TO_FEM.get(adj.toLowerCase());
        if (!mapped) return fullMatch;
        return `${verb}${adverb ?? ''} ${matchWordCasing(adj, mapped)}`;
      }
    );
  } else {
    out = out.replace(/\bobrigada\b/gi, (match, offset: number, full: string) => {
      const before = full.slice(Math.max(0, offset - 20), offset);
      if (/(?:\b(?:ela|disse|falou|dizer|falar|uma|a|sua|minha|foi|é|está|estava|ficou)\s+)$/i.test(before)) {
        return match;
      }
      return matchWordCasing(match, 'obrigado');
    });

    out = out.replace(
      PT_BR_FIRST_PERSON_PREDICATE_RE,
      (fullMatch, verb: string, adverb: string | undefined, adj: string) => {
        if (/^(?:estava|tava)$/i.test(verb)) {
          return fullMatch;
        }
        const mapped = PT_BR_PERSON_ADJ_FEM_TO_MASC.get(adj.toLowerCase());
        if (!mapped) return fullMatch;
        return `${verb}${adverb ?? ''} ${matchWordCasing(adj, mapped)}`;
      }
    );
  }

  return out;
}

const PT_BR_SECOND_PERSON_COORDINATED_TAIL_RE = new RegExp(
  `^(\\s*(?:,|\\b(?:e|ou|mas|nem)\\b)\\s*(?:(?:ainda|já|não|também)\\s+)?(?:(?:está|tá|estava|tava|parece|parecia|ficou|fica|é|era|foi|anda|continua|seja|fique)\\s+)?(?:(?:ainda|muito|tão|bem|meio|realmente|completamente|totalmente|super|um\\s+pouco)\\s+)?)([A-Za-zÀ-ÖØ-öø-ÿ-]+)\\b`,
  'i'
);

/**
 * Deterministic PT-BR 2nd-person ("você") grammatical gender inflection guard when the
 * addressee/listener gender is known (e.g. Araragi speaking to Mayoi:
 * "você está perdido, não está?" -> "você está perdida, não está?").
 */
export function applyKnownAddresseeGenderInflection(
  translatedText: string,
  addresseeGender: SubtitleSpeakerGender | undefined,
  targetLang: SubtitleTargetLanguage
): string {
  if (
    !translatedText ||
    targetLang !== 'pt-BR' ||
    (addresseeGender !== 'female' && addresseeGender !== 'male')
  ) {
    return translatedText;
  }

  const dict =
    addresseeGender === 'female'
      ? PT_BR_PERSON_ADJ_MASC_TO_FEM
      : PT_BR_PERSON_ADJ_FEM_TO_MASC;

  const outParts: string[] = [];
  let cursor = 0;
  PT_BR_SECOND_PERSON_PREDICATE_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = PT_BR_SECOND_PERSON_PREDICATE_RE.exec(translatedText)) !== null) {
    const [fullMatch, prefix, adverb, adj] = match;
    const mapped = dict.get(adj.toLowerCase());
    outParts.push(translatedText.slice(cursor, match.index));
    outParts.push(
      mapped ? `${prefix}${adverb ?? ''} ${matchWordCasing(adj, mapped)}` : fullMatch
    );
    cursor = match.index + fullMatch.length;

    // Also inflect immediately coordinated predicates sharing the same "você" subject
    // (e.g. "Você ainda está perdida ou já ficou pronta?", "Você está cansado e nervoso.")
    if (mapped) {
      let guard = 0;
      while (guard < 3) {
        guard += 1;
        const tailMatch = PT_BR_SECOND_PERSON_COORDINATED_TAIL_RE.exec(
          translatedText.slice(cursor)
        );
        if (!tailMatch) break;
        const [tailFull, connector, tailAdj] = tailMatch;
        const tailMapped = dict.get(tailAdj.toLowerCase());
        if (!tailMapped) break;
        outParts.push(`${connector}${matchWordCasing(tailAdj, tailMapped)}`);
        cursor += tailFull.length;
        PT_BR_SECOND_PERSON_PREDICATE_RE.lastIndex = cursor;
      }
    }
  }

  outParts.push(translatedText.slice(cursor));
  return outParts.join('');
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
  contextWindow = 6,
  options?: {
    deduplicate?: boolean;
    horizonSeconds?: number;
    cast?: readonly SubtitleCastMember[];
  }
): SubtitleTranslationBatchPlan | null {
  if (cues.length === 0) return null;
  const safeBatchSize = Math.max(1, Math.min(60, Math.floor(batchSize)));
  const safeContextWindow = Math.max(0, Math.min(10, Math.floor(contextWindow)));
  const playheadThreshold = Math.max(0, currentTimeSeconds);
  const horizonSeconds = Math.max(30, options?.horizonSeconds ?? 210);
  const deduplicate = options?.deduplicate ?? true;
  const cast = options?.cast;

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
    const cueSpeaker = cues[i].speaker;

    if (partition) {
      const key = partition.keyByIndex.get(i);
      if (key) {
        // Keep context-sensitive, gender-sensitive, or speaker-tagged cues scene-scoped
        if (isContextSensitiveSubtitleCue(key) || Boolean(cueSpeaker)) {
          duplicateFanOut[i] = [i];
        } else {
          if (seenCanonicalKeys.has(key)) continue;
          seenCanonicalKeys.add(key);
          const dupIndices = (partition.indicesByKey.get(key) ?? [i]).filter(
            (dupIdx) => translatedMap[dupIdx] === undefined && !cues[dupIdx]?.speaker
          );
          duplicateFanOut[i] = dupIndices.length > 0 ? dupIndices : [i];
        }
      }
    }

    const speakerGender = cueSpeaker
      ? resolveSpeakerGenderFromCast(cueSpeaker, cast)
      : 'unknown';

    indices.push(i);
    items.push({
      index: i,
      text: text.slice(0, 500),
      startSeconds: cues[i].startSeconds,
      endSeconds: cues[i].endSeconds,
      ...(cueSpeaker ? { speaker: cueSpeaker } : {}),
      ...(speakerGender !== 'unknown' ? { speakerGender } : {}),
    });
  }

  if (items.length === 0) return null;

  const formatContextLine = (cue: SubtitleCue, lineText: string): string => {
    if (!cue.speaker) return lineText;
    const gender = resolveSpeakerGenderFromCast(cue.speaker, cast);
    const genderBadge = gender === 'female' ? ' (F)' : gender === 'male' ? ' (M)' : '';
    return `[${cue.speaker}${genderBadge}]: ${lineText}`;
  };

  const previousContext: string[] = [];
  const previousContextSource: string[] = [];
  const ctxStart = Math.max(0, anchor - safeContextWindow);
  for (let i = ctxStart; i < anchor; i += 1) {
    const srcLine = getCuePlainText(cues[i]).trim();
    if (!srcLine || isNonTranslatableCueText(srcLine)) continue;
    previousContextSource.push(srcLine.slice(0, 240));
    const displayLine = (translatedMap[i] ?? srcLine).trim();
    if (displayLine && !isNonTranslatableCueText(displayLine)) {
      previousContext.push(formatContextLine(cues[i], displayLine).slice(0, 260));
    }
  }

  // Look-ahead context: up to 3 immediate following source cues right after the batch
  const nextContext: string[] = [];
  const lastIdx = indices[indices.length - 1];
  for (let i = lastIdx + 1; i < cues.length && nextContext.length < 3; i += 1) {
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
    const normalizedTranslated = repairMismatchedStutterInTranslation(
      sentMeta.canonical,
      preserveQuestionPunctuation(sentMeta.canonical, cleanText, targetLang),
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
  const ctxIdx = cacheKey.lastIndexOf(CONTEXT_KEY_SEPARATOR);
  if (ctxIdx >= 0) {
    return cacheKey.slice(ctxIdx + CONTEXT_KEY_SEPARATOR.length);
  }
  const spkIdx = cacheKey.lastIndexOf(SPEAKER_KEY_SEPARATOR);
  if (spkIdx >= 0) {
    return cacheKey.slice(spkIdx + SPEAKER_KEY_SEPARATOR.length);
  }
  return cacheKey;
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
      (!cues[i].speaker && !isContextSensitiveSubtitleCue(rawSource)
        ? cachedBySource[rawSource]
        : undefined);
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
  targetLang: SubtitleTargetLanguage,
  options?: { audioAssisted?: boolean }
): string {
  const safeEp = episodeKey.replace(/[^a-zA-Z0-9:_-]/g, '_').slice(0, 96);
  const safeTrack = trackId.replace(/[^a-zA-Z0-9:_-]/g, '_').slice(0, 64);
  const modeSuffix = options?.audioAssisted ? '::audio' : '';
  return `${CACHE_PREFIX}${safeEp}::${safeTrack}::${targetLang}${modeSuffix}`;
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
    if (!parsed || typeof parsed !== 'object' || parsed.version !== 5 || !parsed.translationsBySource) {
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

function readSubtitleCacheIndex(
  target: Pick<Storage, 'getItem'>
): string[] {
  try {
    const rawIndex = target.getItem(CACHE_INDEX_KEY);
    if (!rawIndex) return [];
    const parsed = JSON.parse(rawIndex);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is string => typeof entry === 'string' && entry.trim().length > 0
    );
  } catch {
    return [];
  }
}

function writeSubtitleCacheWithQuotaRecovery(
  target: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
  cacheKey: string,
  serialized: string
): void {
  const trackedKeys = readSubtitleCacheIndex(target).filter((k) => k !== cacheKey);

  // Evict oldest tracked entries proactively if the index already exceeds MAX_CACHED_TRACKS - 1
  while (trackedKeys.length >= MAX_CACHED_TRACKS) {
    const evicted = trackedKeys.pop();
    if (evicted) {
      try {
        target.removeItem(evicted);
      } catch {
        // Ignore removal errors
      }
    }
  }

  let saved = false;
  for (;;) {
    try {
      target.setItem(cacheKey, serialized);
      saved = true;
      break;
    } catch {
      const evicted = trackedKeys.pop();
      if (!evicted) break;
      try {
        target.removeItem(evicted);
      } catch {
        // Keep trying remaining older entries
      }
    }
  }

  const nextKeys = saved ? [cacheKey, ...trackedKeys] : trackedKeys;
  try {
    target.setItem(CACHE_INDEX_KEY, JSON.stringify(nextKeys));
  } catch {
    // Ignore index write failure if storage is completely unavailable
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
      version: 5,
      updatedAt: Date.now(),
      targetLang,
      translationsBySource,
    };
    writeSubtitleCacheWithQuotaRecovery(target, cacheKey, JSON.stringify(payload));
  } catch {
    // Ignore storage errors cleanly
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
    writeSubtitleCacheWithQuotaRecovery(target, cacheKey, JSON.stringify(payload));
  } catch {
    // Ignore storage errors cleanly
  }
}

export interface TranslationBatchCommitContext {
  requestEpisodeKey: string;
  currentEpisodeKey: string;
  requestTrackId: string | null;
  currentTrackId: string | null;
  requestAudioAssisted: boolean;
  currentAudioAssisted: boolean;
}

/**
 * Ensures an in-flight subtitle translation response only commits to state and
 * localStorage when the episode, subtitle track, and audio-assisted mode still
 * match the session that initiated the request—preventing text-only batches from
 * poisoning audio-assisted caches (or vice versa) across mid-flight toggles.
 */
export function shouldCommitTranslationBatchResult(
  ctx: TranslationBatchCommitContext
): boolean {
  if (!ctx.requestEpisodeKey || ctx.requestEpisodeKey !== ctx.currentEpisodeKey) {
    return false;
  }
  if (ctx.requestTrackId !== ctx.currentTrackId) {
    return false;
  }
  if (ctx.requestAudioAssisted !== ctx.currentAudioAssisted) {
    return false;
  }
  return true;
}

/**
 * Computes remaining HTTP 429 Retry-After cooldown milliseconds so progressive
 * subtitle chunk wakes or playhead seeks never bypass an active server backoff.
 */
export function computeRemainingRateLimitCooldownMs(
  rateLimitUntilMs: number,
  nowMs = Date.now(),
  maxCapMs = 30_000
): number {
  if (!Number.isFinite(rateLimitUntilMs) || !Number.isFinite(nowMs)) {
    return 0;
  }
  const remaining = rateLimitUntilMs - nowMs;
  if (remaining <= 0) return 0;
  return Math.min(maxCapMs, Math.ceil(remaining));
}


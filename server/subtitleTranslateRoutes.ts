import type { Express, Request, Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import {
  applyKnownAddresseeGenderInflection,
  applyKnownSpeakerGenderInflection,
  clusterContinuationCues,
  computeBatchAudioWindow,
  hasLeakedTranslationSentinel,
  isContextSensitiveSubtitleCue,
  isPlausibleSubtitleTranslation,
  maskGlossaryTerms,
  normalizeCueTextForDedup,
  polishAnimeSubtitleTranslation,
  preserveQuestionPunctuation,
  reapplyLocalizedStutter,
  repairMismatchedStutterInTranslation,
  resolveSpeakerGenderFromCast,
  splitTranslatedClusterProportionally,
  stripLeadingStutterForMt,
  unmaskGlossaryTerms,
  type DiscourseCueCluster,
  type LeadingStutterMatch,
  type SubtitleCastMember,
  type SubtitleSpeakerGender,
  type SubtitleStoryContext,
  type SubtitleTargetLanguage,
  type SubtitleTranslationBatchItem,
  type SubtitleTranslationEngine,
} from '../src/lib/subtitle-translator.ts';
import {
  extractDriveAudioClipForTranslation,
  type ExtractedDriveAudioClip,
} from './driveStreamRoutes.ts';
import { asPlainObject } from './apiSecurity.ts';

const VALID_TARGET_LANGS = new Set<SubtitleTargetLanguage>(['pt-BR', 'en', 'ja']);
const VALID_SPEAKER_GENDERS = new Set<SubtitleSpeakerGender>(['female', 'male', 'unknown']);
const MAX_BATCH_SIZE = 60;
const MAX_TM_ENTRIES = 8000;
const GTX_MAX_CHUNK_CHARS = 1550;
const GEMINI_SUBTITLE_MODEL = 'gemini-3.5-flash-lite';
const GEMINI_COOLDOWN_MS = 5 * 60 * 1000;
const GEMINI_TRANSLATE_TIMEOUT_MS = 15_000;
const GEMINI_AUDIO_TRANSLATE_TIMEOUT_MS = 20_000;
const TRANSLATE_REQUEST_BUDGET_MS = 9500;
const MAX_MISSING_FALLBACK_ITEMS = 8;
const FALLBACK_CONCURRENCY = 3;

/**
 * Bounds an external async call with a clean timeout that always clears its timer
 * so stalled upstream calls fall back deterministically without leaking timers.
 */
export async function resolveWithTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number
): Promise<T | null> {
  const safeTimeout = Math.max(50, Math.floor(timeoutMs));
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), safeTimeout);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

let cachedAiClient: GoogleGenAI | null = null;
let geminiCooldownUntil = 0;

function getOptionalGeminiClient(): GoogleGenAI | null {
  if (Date.now() < geminiCooldownUntil) return null;
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!cachedAiClient) {
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAiClient;
}

function mapSourceLangToGtx(raw: string): string {
  const lower = raw.trim().toLowerCase();
  if (lower === 'en' || lower === 'eng' || lower === 'english') return 'en';
  if (lower === 'ja' || lower === 'jpn' || lower === 'japanese') return 'ja';
  if (lower === 'es' || lower === 'spa' || lower === 'spanish') return 'es';
  if (lower === 'fr' || lower === 'fre' || lower === 'fra' || lower === 'french') return 'fr';
  if (lower === 'pt' || lower === 'pt-br' || lower === 'por') return 'pt';
  return 'auto';
}

function mapTargetLangToGtx(targetLang: SubtitleTargetLanguage): string {
  if (targetLang === 'pt-BR') return 'pt';
  if (targetLang === 'ja') return 'ja';
  return 'en';
}

function mapLangToMyMemory(code: string): string {
  if (code === 'pt-BR' || code === 'pt') return 'pt-BR';
  if (code === 'ja') return 'ja';
  if (code === 'es') return 'es';
  if (code === 'fr') return 'fr';
  return 'en';
}

export function packClustersForDelimiterBatch(
  clusters: ReadonlyArray<{ id: number; text: string }>
): Array<Array<{ id: number; text: string }>> {
  const chunks: Array<Array<{ id: number; text: string }>> = [];
  let current: Array<{ id: number; text: string }> = [];
  let currentChars = 0;

  for (const item of clusters) {
    // Encode internal newlines with an invariant marker so two-speaker lines survive intact
    const encoded = item.text.replace(/\r?\n/g, ' QZBRZQ ');
    const lineCost = encoded.length + 14;
    if (current.length > 0 && currentChars + lineCost > GTX_MAX_CHUNK_CHARS) {
      chunks.push(current);
      current = [];
      currentChars = 0;
    }
    current.push({ id: item.id, text: encoded });
    currentChars += lineCost;
  }
  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
}

export interface ContextualLineBatchPayload {
  payloadText: string;
  prefixCount: number;
  suffixCount: number;
  expectedLineCount: number;
}

/**
 * Packs a chunk of subtitle clusters as clean single-newline dialogue lines
 * framed by read-only preceding/following source context lines (NO QZID prefix).
 * Keeping natural sentence flow lets Google Neural MT attend across adjacent
 * turns (e.g. "I hope we can get along.\nGet along?" -> "Se dar bem?" instead
 * of isolated "Vocês se dão bem?").
 */
export function packClustersForContextualLineBatch(
  chunk: ReadonlyArray<{ id: number; text: string }>,
  previousSourceLines: readonly string[] = [],
  nextSourceLines: readonly string[] = []
): ContextualLineBatchPayload {
  const sanitizeLine = (raw: string) =>
    raw
      .replace(/\r?\n/g, ' QZBRZQ ')
      .replace(/\s+/g, ' ')
      .trim();

  const prefix = previousSourceLines
    .map(sanitizeLine)
    .filter(Boolean)
    .slice(-2);
  const body = chunk.map((c) => sanitizeLine(c.text));
  const suffix = nextSourceLines
    .map(sanitizeLine)
    .filter(Boolean)
    .slice(0, 1);

  const allLines = [...prefix, ...body, ...suffix];
  return {
    payloadText: allLines.join('\n'),
    prefixCount: prefix.length,
    suffixCount: suffix.length,
    expectedLineCount: allLines.length,
  };
}

/**
 * Parses a clean newline-delimited Neural MT response strictly when the output
 * preserves exact 1-to-1 line alignment with the framed input. Returns null on
 * any line-count drift so the caller deterministically falls back to QZID
 * delimiter-packed mode without ever shifting captions.
 */
export function parseContextualLineBatchTranslation(
  rawTranslated: string,
  chunk: ReadonlyArray<{ id: number; text: string }>,
  prefixCount: number,
  suffixCount: number
): Map<number, string> | null {
  if (!rawTranslated) return null;
  const lines = rawTranslated.replace(/\r\n?/g, '\n').split('\n');
  // Trim trailing blank line sometimes emitted by MT without masking internal splits
  while (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  const expected = prefixCount + chunk.length + suffixCount;
  if (lines.length !== expected) {
    return null;
  }

  const result = new Map<number, string>();
  for (let i = 0; i < chunk.length; i += 1) {
    const rawLine = (lines[prefixCount + i] ?? '').trim();
    if (!rawLine) return null;
    const restored = rawLine.replace(/\s*Q\s*Z\s*B\s*R\s*Z\s*Q\s*/gi, '\n').trim();
    if (!restored || hasLeakedTranslationSentinel(restored)) {
      return null;
    }
    result.set(chunk[i].id, restored);
  }
  return result;
}

/**
 * Builds a server-side Translation Memory key scoped by translation tier
 * ('smart' vs 'fast' vs 'audio-smart'), speaker identity/gender when known,
 * and — for short or gender-sensitive lines like "Get along?" or "Thank you." —
 * by the immediate preceding source line so context-free or opposite-gender
 * entries never poison contextual dialogue translations.
 */
export function buildSubtitleTmKey(params: {
  normSourceLang: string;
  targetLang: SubtitleTargetLanguage;
  mode: 'smart' | 'fast';
  cueText: string;
  previousSourceText?: string;
  speaker?: string;
  speakerGender?: SubtitleSpeakerGender;
  audioAssisted?: boolean;
}): string | null {
  const normText = normalizeCueTextForDedup(params.cueText);
  if (!normText) return null;
  const tier = params.audioAssisted ? `audio-${params.mode}` : params.mode;
  const speakerNorm = params.speaker
    ? params.speaker.trim().toLowerCase().slice(0, 32)
    : '';
  const speakerScope = speakerNorm
    ? `spk=${speakerNorm}(${params.speakerGender ?? 'unknown'}):`
    : params.speakerGender && params.speakerGender !== 'unknown'
      ? `gen=${params.speakerGender}:`
      : '';

  if (isContextSensitiveSubtitleCue(normText)) {
    const prevNorm = normalizeCueTextForDedup(params.previousSourceText ?? '').slice(0, 160);
    // Without preceding dialogue context, never serve or write global TM for ambiguous short/gendered lines
    if (!prevNorm) return null;
    return `${tier}:${params.normSourceLang}:${params.targetLang}:${speakerScope}${prevNorm}::${normText}`;
  }
  return `${tier}:${params.normSourceLang}:${params.targetLang}:${speakerScope}${normText}`;
}

export function parseDelimiterPackedTranslation(
  rawTranslated: string
): Map<number, string> {
  const result = new Map<number, string>();
  if (!rawTranslated) return result;

  // Match invariant alphanumeric sentinel QZID12ZQ (preferred), legacy <<<12>>>, or localized «12»
  const markerRe = /(?:QZID\s*(\d+)\s*ZQ|<{2,3}\s*(\d+)\s*>{2,3}|«{1,3}\s*(\d+)\s*»{1,3})/gi;
  const matches: Array<{ id: number; start: number; end: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = markerRe.exec(rawTranslated)) !== null) {
    const rawId = m[1] ?? m[2] ?? m[3];
    if (!rawId) continue;
    matches.push({
      id: Number.parseInt(rawId, 10),
      start: m.index,
      end: m.index + m[0].length,
    });
  }

  for (let i = 0; i < matches.length; i += 1) {
    const curr = matches[i];
    const nextStart = i + 1 < matches.length ? matches[i + 1].start : rawTranslated.length;
    const body = rawTranslated
      .slice(curr.end, nextStart)
      .replace(/\s*QZBRZQ\s*/gi, '\n')
      .replace(/^[\s:.,\-–—>»]+/, (lead) => (lead.includes('-') && /^\s*-\s/.test(lead) ? lead.trimStart() : ''))
      .trim();
    if (body) {
      result.set(curr.id, body);
    }
  }
  return result;
}

function stripLeakedDelimiterPrefix(
  translatedText: string,
  clusterId: number,
  originalSourceText: string
): string {
  let cleaned = translatedText
    .replace(/\bQZID\s*\d+\s*ZQ\b\s*/gi, '')
    .replace(/<{2,3}\s*\d+\s*>{2,3}\s*/g, '')
    .replace(/«{1,3}\s*\d+\s*»{1,3}\s*/g, '')
    .trim();

  // If MT dropped the brackets around a cluster ID (e.g. "103 Espere aí...") and the source cue
  // did NOT begin with that number, strip the leaked numeric prefix safely.
  const idStr = String(clusterId);
  const leakedPrefixRe = new RegExp(`^${idStr}(?:\\s*[:.)\\-–—>]?\\s+)(?=[A-Za-zÀ-ÖØ-öø-ÿ¡¿"'(\\-])`);
  if (
    leakedPrefixRe.test(cleaned) &&
    !new RegExp(`^\\s*${idStr}\\b`).test(originalSourceText)
  ) {
    cleaned = cleaned.replace(leakedPrefixRe, '').trim();
  }
  return cleaned;
}

async function fetchGoogleGtxTranslation(
  payloadText: string,
  sourceCode: string,
  targetLang: SubtitleTargetLanguage,
  timeoutMs = 7000
): Promise<string | null> {
  const sl = mapSourceLangToGtx(sourceCode);
  const tl = mapTargetLangToGtx(targetLang);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const params = new URLSearchParams({
      client: 'gtx',
      sl,
      tl,
      dt: 't',
      q: payloadText,
    });
    const url = `https://translate.googleapis.com/translate_a/single?${params.toString()}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as unknown;
    if (!Array.isArray(data) || !Array.isArray(data[0])) return null;
    const pieces: string[] = [];
    for (const seg of data[0]) {
      if (Array.isArray(seg) && typeof seg[0] === 'string') {
        pieces.push(seg[0]);
      }
    }
    const joined = pieces.join('').trim();
    return joined || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchMyMemoryTranslation(
  text: string,
  sourceCode: string,
  targetLang: SubtitleTargetLanguage,
  timeoutMs = 5500
): Promise<string | null> {
  const sl = mapSourceLangToGtx(sourceCode);
  const src = mapLangToMyMemory(sl === 'auto' ? 'en' : sl);
  const dst = mapLangToMyMemory(targetLang);
  if (src === dst) return text;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const params = new URLSearchParams({
      q: text.slice(0, 480),
      langpair: `${src}|${dst}`,
    });
    const res = await fetch(
      `https://api.mymemory.translated.net/get?${params.toString()}`,
      {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      responseStatus?: number;
      responseData?: { translatedText?: string };
    };
    if (data?.responseStatus === 200 && typeof data?.responseData?.translatedText === 'string') {
      const translated = data.responseData.translatedText.trim();
      if (translated && !translated.toUpperCase().includes('MYMEMORY WARNING')) {
        return translated;
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Maps translated cluster text back to every original cue index without ever
 * dropping a member cue (preventing infinite client retry loops on short tail cues).
 */
export function assignClusterTranslationsToCues(
  maskedClusters: ReadonlyArray<{
    id: number;
    cluster: DiscourseCueCluster;
    tokens: ReadonlyArray<{ token: string; original: string }>;
    leadingStutter?: LeadingStutterMatch | null;
  }>,
  clusterTranslatedMap: ReadonlyMap<number, string>,
  targetLang: SubtitleTargetLanguage
): Map<number, string> {
  const cueTranslations = new Map<number, string>();
  for (const entry of maskedClusters) {
    const rawTranslated = clusterTranslatedMap.get(entry.id);
    if (!rawTranslated) continue;

    const sanitizedRaw = stripLeakedDelimiterPrefix(
      rawTranslated,
      entry.id,
      entry.cluster.mergedText
    );
    let restored = polishAnimeSubtitleTranslation(
      unmaskGlossaryTerms(sanitizedRaw, entry.tokens),
      targetLang
    );
    if (entry.leadingStutter) {
      restored = reapplyLocalizedStutter(restored, entry.leadingStutter, targetLang);
    }

    if (entry.cluster.items.length === 1) {
      const singleItem = entry.cluster.items[0];
      const finalSingle = applyKnownSpeakerGenderInflection(
        repairMismatchedStutterInTranslation(
          singleItem.text,
          preserveQuestionPunctuation(singleItem.text, restored, targetLang),
          targetLang
        ),
        singleItem.speakerGender,
        targetLang
      );
      if (finalSingle && isPlausibleSubtitleTranslation(singleItem.text, finalSingle, targetLang)) {
        cueTranslations.set(singleItem.index, finalSingle);
      } else {
        cueTranslations.set(singleItem.index, singleItem.text);
      }
    } else {
      const splitPieces = splitTranslatedClusterProportionally(
        restored,
        entry.cluster.weights
      );
      for (let k = 0; k < entry.cluster.items.length; k += 1) {
        const item = entry.cluster.items[k];
        const piece = applyKnownSpeakerGenderInflection(
          repairMismatchedStutterInTranslation(
            item.text,
            preserveQuestionPunctuation(
              item.text,
              polishAnimeSubtitleTranslation(splitPieces[k] || '', targetLang),
              targetLang
            ),
            targetLang
          ),
          item.speakerGender,
          targetLang
        );
        // Never omit a cue index from a translated cluster — fallback keeps the worker moving
        cueTranslations.set(item.index, piece || item.text);
      }
    }
  }
  return cueTranslations;
}

async function runWithConcurrency<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  let cursor = 0;
  const runners = Array.from(
    { length: Math.min(concurrency, items.length) },
    async () => {
      while (cursor < items.length) {
        const idx = cursor;
        cursor += 1;
        await worker(items[idx]);
      }
    }
  );
  await Promise.all(runners);
}

async function translateClustersWithFreeNeuralMt(params: {
  clusters: readonly DiscourseCueCluster[];
  sourceLang: string;
  targetLang: SubtitleTargetLanguage;
  glossary: readonly string[];
  previousContextSource?: readonly string[];
  nextContext?: readonly string[];
}): Promise<{
  engine: 'neural-free' | 'mymemory-free';
  translations: Map<number, string>;
} | null> {
  const deadline = Date.now() + TRANSLATE_REQUEST_BUDGET_MS;
  const remainingMs = () => Math.max(0, deadline - Date.now());

  const maskedClusters = params.clusters.map((cluster, id) => {
    const strippedResult = stripLeadingStutterForMt(cluster.mergedText);
    const { masked, tokens } = maskGlossaryTerms(strippedResult.stripped, params.glossary);
    return { id, cluster, masked, tokens, leadingStutter: strippedResult.stutter };
  });

  const chunks = packClustersForDelimiterBatch(
    maskedClusters.map((c) => ({ id: c.id, text: c.masked }))
  );

  const maskedPrevContext = (params.previousContextSource ?? [])
    .slice(-2)
    .map((line) => maskGlossaryTerms(line, params.glossary).masked);
  const maskedNextContext = (params.nextContext ?? [])
    .slice(0, 1)
    .map((line) => maskGlossaryTerms(line, params.glossary).masked);

  const clusterTranslatedMap = new Map<number, string>();
  let usedMyMemory = false;
  let gtxConsecutiveFailures = 0;

  for (let chunkIdx = 0; chunkIdx < chunks.length; chunkIdx += 1) {
    const chunk = chunks[chunkIdx];
    const budget = remainingMs();
    if (budget < 700) break;

    let raw: string | null = null;
    if (gtxConsecutiveFailures < 2) {
      // Frame each chunk with up to 2 preceding source lines (from previousContextSource for chunk 0,
      // or the tail of the prior chunk for subsequent chunks) and 1 look-ahead source line so GTX
      // maintains continuous cross-line discourse attention ("Get along?" -> "Se dar bem?").
      const chunkPrevLines =
        chunkIdx === 0
          ? maskedPrevContext
          : chunks[chunkIdx - 1].slice(-2).map((item) => item.text);
      const chunkNextLines =
        chunkIdx + 1 < chunks.length
          ? [chunks[chunkIdx + 1][0].text]
          : maskedNextContext;

      const contextualPack = packClustersForContextualLineBatch(
        chunk,
        chunkPrevLines,
        chunkNextLines
      );

      // Stage 1: Clean discourse-preserving newline batch (no QZID prefixes breaking MT attention)
      if (contextualPack.payloadText.length <= GTX_MAX_CHUNK_CHARS + 360) {
        raw = await fetchGoogleGtxTranslation(
          contextualPack.payloadText,
          params.sourceLang,
          params.targetLang,
          Math.min(5500, budget)
        );
        if (raw) {
          gtxConsecutiveFailures = 0;
          const aligned = parseContextualLineBatchTranslation(
            raw,
            chunk,
            contextualPack.prefixCount,
            contextualPack.suffixCount
          );
          if (aligned) {
            for (const item of chunk) {
              const hit = aligned.get(item.id);
              if (hit) {
                clusterTranslatedMap.set(item.id, hit);
              }
            }
          }
        } else {
          gtxConsecutiveFailures += 1;
        }
      }

      // Stage 2: Deterministic QZID delimiter-packed fallback if GTX merged/split any line
      const stillMissingAfterContextual = chunk.some((c) => !clusterTranslatedMap.has(c.id));
      if (stillMissingAfterContextual && gtxConsecutiveFailures < 2 && remainingMs() >= 900) {
        const packedText = chunk.map((c) => `QZID${c.id}ZQ ${c.text}`).join('\n\n');
        raw = await fetchGoogleGtxTranslation(
          packedText,
          params.sourceLang,
          params.targetLang,
          Math.min(5500, remainingMs())
        );
        if (raw) {
          gtxConsecutiveFailures = 0;
          const parsed = parseDelimiterPackedTranslation(raw);
          for (const item of chunk) {
            if (clusterTranslatedMap.has(item.id)) continue;
            const hit = parsed.get(item.id);
            if (hit) {
              clusterTranslatedMap.set(item.id, hit);
            }
          }
        } else {
          gtxConsecutiveFailures += 1;
        }
      }
    }

    // Fill missing entries with a strict time budget & bounded concurrency so a
    // single HTTP request can NEVER hang for minutes.
    const missing = chunk
      .filter((c) => !clusterTranslatedMap.has(c.id))
      .slice(0, MAX_MISSING_FALLBACK_ITEMS);

    if (missing.length > 0 && remainingMs() >= 800) {
      const gtxBulkSucceeded = raw !== null;
      await runWithConcurrency(missing, FALLBACK_CONCURRENCY, async (item) => {
        const itemBudget = remainingMs();
        if (itemBudget < 700) return;

        const plainInput = item.text.replace(/\s*QZBRZQ\s*/gi, '\n');
        let single: string | null = null;

        // Only retry single GTX when GTX bulk itself responded (just dropped a delimiter)
        if (gtxBulkSucceeded) {
          single = await fetchGoogleGtxTranslation(
            plainInput,
            params.sourceLang,
            params.targetLang,
            Math.min(3000, itemBudget)
          );
        }

        if (!single && remainingMs() >= 700) {
          single = await fetchMyMemoryTranslation(
            plainInput,
            params.sourceLang,
            params.targetLang,
            Math.min(3200, remainingMs())
          );
          if (single) usedMyMemory = true;
        }

        if (single) {
          clusterTranslatedMap.set(item.id, single);
        }
      });
    }
  }

  if (clusterTranslatedMap.size === 0) return null;

  const cueTranslations = assignClusterTranslationsToCues(
    maskedClusters,
    clusterTranslatedMap,
    params.targetLang
  );

  return {
    engine: usedMyMemory ? 'mymemory-free' : 'neural-free',
    translations: cueTranslations,
  };
}

export function buildGeminiSubtitleTranslationPrompt(params: {
  items: readonly SubtitleTranslationBatchItem[];
  sourceLang: string;
  targetLang: SubtitleTargetLanguage;
  animeTitle: string;
  previousContext: readonly string[];
  previousContextSource?: readonly string[];
  nextContext?: readonly string[];
  glossary: readonly string[];
  storyContext?: SubtitleStoryContext;
  audioClip?: { startSeconds: number; durationSeconds: number } | null;
}): { systemInstruction: string; input: string } {
  const targetLangName =
    params.targetLang === 'pt-BR'
      ? 'natural Brazilian Portuguese (pt-BR)'
      : params.targetLang === 'ja'
        ? 'natural Japanese'
        : 'natural English';

  const hasAudio = Boolean(params.audioClip);
  const ptBrGuidance =
    params.targetLang === 'pt-BR'
      ? [
          '- Professional Brazilian Portuguese localization (CRITICAL): Write crisp, natural, idiomatic spoken PT-BR at Crunchyroll/Netflix BR subtitle quality. Translate MEANING, TONE, and RHYTHM — NEVER word-for-word English syntax, stiff passives ("pode também ser dito ser..."), or literal dictionary calques for idioms, expressions, and everyday professions/cultural terms. Always pick the word a native Brazilian would actually say.',
          '- Spotless PT-BR grammar & abstract nouns (CRITICAL): NEVER use a bare adjective as a noun (never broken phrasing like "o tipo de patética" or "o tipo de tosco"). Convert English abstract "-ness" nouns into real Portuguese nouns (e.g. "cafonice", "tosqueira", "estranheza", "constrangimento") or natural rephrasing ("aquele tipo de coisa brega/ridícula").',
          '- Abstract/neuter English "it": When English "it" refers to an idea, situation, or action (not a specific feminine noun named right before), use masculine/neuter PT-BR agreement ("é meio tosco", "é ridículo", "isso é patético") rather than randomly choosing feminine.',
          '- Character voice & wit: Preserve sarcasm, dry humor, deadpan comebacks, wordplay, and character register (sharp/eloquent for witty characters, casual for teens, playful/polite for kids).',
          '- Speaker AND Addressee grammatical gender agreement (CRITICAL): For EVERY cue, resolve BOTH the speaker gender (`spk`: "f" female, "m" male, "u" unknown) AND the addressee/listener gender (`to`: "f" female, "m" male, "u" unknown) using (1) attached Japanese voice audio timbre & spoken Japanese pronouns/particles (atashi/watashi/wa/kashira/no yo = female; ore/boku/ze/zo/da na = male) across the ENTIRE turn-taking exchange (listen to who speaks BEFORE and AFTER each line to know who is being addressed!), (2) cue speaker/speakerGender metadata, and (3) storyContext.cast, episode title, and dialogue vocatives.',
          '- 1st-person agreement (controlled by `spk`): Inflect self-referential expressions accurately ("Obrigada" / "cansada" / "pronta" / "perdida" / "mestra" when `spk` is "f"; "Obrigado" / "cansado" / "pronto" / "perdido" / "mestre" when `spk` is "m").',
          '- 2nd-person agreement (controlled by `to` — CRITICAL): Whenever a line addresses "you" ("você") with an adjective or participle, inflect it to match the LISTENER (`to`), NOT the speaker! Example: when a male speaker (`spk:"m"`, e.g. Araragi) talks to a female listener (`to:"f"`, e.g. Mayoi), "No. Like I was saying, you\'re lost, aren\'t you?" MUST be translated as "Não. Como eu estava dizendo, você está perdida, não está?" (NEVER "perdido"!). Likewise, when a female speaker talks to a male listener (`to:"m"`), use masculine ("você está cansado", "você está perdido").',
          '- If gender is genuinely unknowable from audio, cast, and context, set `spk`/`to` to "u" and prefer natural neutral PT-BR ("Agradeço", "Que alívio", "Não aguento mais") rather than defaulting blindly to masculine.',
          '- Phonetic stutter localization (CRITICAL): Adapt stuttering to the initial letter or syllable of the translated PT-BR word (e.g. "B-But" -> "M-Mas", "W-What?!" -> "O-O quê?!", "S-Sorry" -> "D-Desculpa"). NEVER leave an English stutter letter on a Portuguese word (never "B-Mas" or "W-O quê").',
          '- Context-faithful phrasal verbs & idioms: Disambiguate idioms using neighboring cues and storyContext (e.g. "taken in by this master" = "acolhido por esse/essa mestre/mestra" when referring to rescue/mentorship, NOT "enganado" unless the scene is about deception).',
          '- For elliptical echo questions that repeat a phrase from the previous line, keep the clipped/infinitive echo form instead of inventing a subject or conjugating into plural: e.g. after "I hope we can get along.", translate "Get along?" as "Se dar bem?" (NEVER "Vocês se dão bem?").',
        ]
      : [
          '- Translate meaning, tone, wit, and character voice naturally — never stiff word-for-word calques or ungrammatical constructions.',
          '- For every cue, resolve both speaker gender (`spk`: "f"/"m"/"u") and addressee gender (`to`: "f"/"m"/"u") from attached Japanese audio (when provided), cue speaker/speakerGender metadata, and storyContext.cast.',
          '- Localize stuttering naturally into the target language rather than carrying over source-language stutter initials.',
          '- For elliptical echo questions repeating a word/phrase from the preceding line, preserve the elliptical echoing form instead of inventing an unstated subject.',
        ];

  const audioGuidance = hasAudio
    ? [
        '- An original Japanese dialogue audio clip is attached for this batch; each cue includes clipStart/clipEnd offsets (in seconds relative to clip start) when available. Listen carefully to every voice across the dialogue to identify BOTH who is speaking (`spk`) AND who they are talking to (`to`), plus Japanese pronouns, sentence-final particles, and emotional tone.',
      ]
    : [];

  const systemInstruction = [
    `You are a veteran anime subtitle translator (streaming/professional localization standard) adapting dialogue into ${targetLangName}.`,
    'Rules:',
    '- Read storyContext (synopsis and cast with genders), previousContextSource, previousContext, nextContext, and neighboring cues BEFORE translating so pronouns, gender, formality, phrasal verbs, wordplay, and clipped replies stay faithful to the scene.',
    '- Translate each cue strictly 1-to-1 by its sequential integer id (1..N).',
    '- NEVER merge, skip, reorder, or shift ids between adjacent lines.',
    ...audioGuidance,
    ...ptBrGuidance,
    '- Preserve terminal punctuation (?, !, ..., —) faithfully when the original cue asks a question or trails off.',
    '- Keep lines concise and natural for on-screen subtitle reading speed.',
    '- Keep character names and Japanese honorifics consistent with lockedGlossary, storyContext.cast, and context.',
    '- Preserve line breaks (\\n) when two speakers appear in one cue.',
    '- Return strictly valid JSON matching the schema.',
  ].join('\n');

  const clipStartBase = params.audioClip?.startSeconds;
  const clipDuration = params.audioClip?.durationSeconds;
  const denseCues = params.items.map((it, pos) => {
    const cueObj: Record<string, unknown> = {
      id: pos + 1,
      text: it.text,
    };
    if (it.speaker) cueObj.speaker = it.speaker;
    if (it.speakerGender && it.speakerGender !== 'unknown') {
      cueObj.speakerGender = it.speakerGender;
    }
    if (
      typeof clipStartBase === 'number' &&
      typeof clipDuration === 'number' &&
      typeof it.startSeconds === 'number' &&
      Number.isFinite(it.startSeconds)
    ) {
      const relStart = Math.round((it.startSeconds - clipStartBase) * 10) / 10;
      const relEnd =
        typeof it.endSeconds === 'number' && Number.isFinite(it.endSeconds)
          ? Math.round((it.endSeconds - clipStartBase) * 10) / 10
          : relStart + 2;
      if (relEnd >= -0.5 && relStart <= clipDuration + 0.5) {
        cueObj.clipStart = Math.max(0, relStart);
        cueObj.clipEnd = Math.min(clipDuration, Math.max(0, relEnd));
      }
    }
    return cueObj;
  });

  const compactStoryContext =
    params.storyContext &&
    (params.storyContext.synopsis ||
      (params.storyContext.cast && params.storyContext.cast.length > 0))
      ? {
          synopsis: params.storyContext.synopsis || undefined,
          cast:
            params.storyContext.cast && params.storyContext.cast.length > 0
              ? params.storyContext.cast.slice(0, 14).map((member) => ({
                  name: member.name,
                  gender: member.gender,
                  role: member.role || undefined,
                  aliases:
                    member.aliases && member.aliases.length > 0
                      ? member.aliases.slice(0, 3)
                      : undefined,
                }))
              : undefined,
        }
      : undefined;

  const userPayload = JSON.stringify({
    animeTitle: params.animeTitle || undefined,
    sourceLang: params.sourceLang,
    targetLang: params.targetLang,
    storyContext: compactStoryContext,
    audioClipWindow: params.audioClip
      ? {
          startSeconds: params.audioClip.startSeconds,
          durationSeconds: params.audioClip.durationSeconds,
        }
      : undefined,
    lockedGlossary: params.glossary.slice(0, 28),
    previousContextSource:
      params.previousContextSource && params.previousContextSource.length > 0
        ? params.previousContextSource
        : undefined,
    previousContext: params.previousContext.length > 0 ? params.previousContext : undefined,
    nextContext:
      params.nextContext && params.nextContext.length > 0 ? params.nextContext : undefined,
    cues: denseCues,
  });

  return {
    systemInstruction,
    input: `Translate these ${denseCues.length} anime subtitle cues 1-to-1 preserving each id:\n${userPayload}`,
  };
}

function extractGeminiErrorText(err: unknown): string {
  const parts: string[] = [];
  if (err instanceof Error && err.message) {
    parts.push(err.message);
  }
  if (err && typeof err === 'object') {
    const obj = err as { body?: unknown; status?: unknown; statusCode?: unknown };
    if (typeof obj.status === 'number') parts.push(String(obj.status));
    if (typeof obj.statusCode === 'number') parts.push(String(obj.statusCode));
    if (typeof obj.body === 'string') {
      parts.push(obj.body);
    } else if (obj.body && typeof obj.body === 'object') {
      try {
        parts.push(JSON.stringify(obj.body));
      } catch {
        // ignore serialization issues
      }
    }
  }
  return parts.join(' ').toLowerCase();
}

async function tryTranslateWithGeminiInteractions(params: {
  items: readonly SubtitleTranslationBatchItem[];
  sourceLang: string;
  targetLang: SubtitleTargetLanguage;
  animeTitle: string;
  previousContext: readonly string[];
  previousContextSource?: readonly string[];
  nextContext?: readonly string[];
  glossary: readonly string[];
  storyContext?: SubtitleStoryContext;
  audioClip?: ExtractedDriveAudioClip | null;
}): Promise<Map<number, string> | null> {
  const ai = getOptionalGeminiClient();
  if (!ai) return null;

  const { systemInstruction, input } = buildGeminiSubtitleTranslationPrompt({
    ...params,
    audioClip: params.audioClip
      ? {
          startSeconds: params.audioClip.startSeconds,
          durationSeconds: params.audioClip.durationSeconds,
        }
      : null,
  });

  const multimodalInput = params.audioClip
    ? [
        {
          type: 'audio' as const,
          mime_type: params.audioClip.mimeType,
          data: params.audioClip.base64,
        },
        {
          type: 'text' as const,
          text: input,
        },
      ]
    : input;

  const mapCompactGenderCode = (code: unknown): SubtitleSpeakerGender | undefined => {
    if (code === 'f') return 'female';
    if (code === 'm') return 'male';
    return undefined;
  };

  try {
    const interaction = await resolveWithTimeout(
      ai.interactions.create({
        model: GEMINI_SUBTITLE_MODEL,
        input: multimodalInput,
        system_instruction: systemInstruction,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              translations: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'integer' },
                    spk: { type: 'string', enum: ['f', 'm', 'u'] },
                    to: { type: 'string', enum: ['f', 'm', 'u'] },
                    text: { type: 'string' },
                  },
                  required: ['id', 'spk', 'to', 'text'],
                },
              },
            },
            required: ['translations'],
          },
        },
      }),
      params.audioClip ? GEMINI_AUDIO_TRANSLATE_TIMEOUT_MS : GEMINI_TRANSLATE_TIMEOUT_MS
    );

    const rawText = interaction?.output_text?.trim();
    if (!rawText) return null;
    const parsed = JSON.parse(rawText) as {
      translations?: Array<{ id?: number; spk?: string; to?: string; text?: string }>;
    };
    const rows = Array.isArray(parsed.translations) ? parsed.translations : [];
    if (rows.length === 0) return null;

    const seenIds = new Set<number>();
    const map = new Map<number, string>();
    let rejectedCount = 0;

    for (const row of rows) {
      const localId = row?.id;
      if (
        typeof localId !== 'number' ||
        !Number.isInteger(localId) ||
        localId < 1 ||
        localId > params.items.length ||
        seenIds.has(localId) ||
        typeof row?.text !== 'string' ||
        !row.text.trim()
      ) {
        rejectedCount += 1;
        continue;
      }
      seenIds.add(localId);
      const sourceItem = params.items[localId - 1];
      const effectiveSpeakerGender =
        sourceItem.speakerGender && sourceItem.speakerGender !== 'unknown'
          ? sourceItem.speakerGender
          : mapCompactGenderCode(row.spk);
      const effectiveAddresseeGender = mapCompactGenderCode(row.to);

      const speakerGuarded = applyKnownSpeakerGenderInflection(
        repairMismatchedStutterInTranslation(
          sourceItem.text,
          preserveQuestionPunctuation(
            sourceItem.text,
            polishAnimeSubtitleTranslation(row.text.trim().slice(0, 600), params.targetLang),
            params.targetLang
          ),
          params.targetLang
        ),
        effectiveSpeakerGender,
        params.targetLang
      );
      const cleaned = applyKnownAddresseeGenderInflection(
        speakerGuarded,
        effectiveAddresseeGender,
        params.targetLang
      );
      if (!isPlausibleSubtitleTranslation(sourceItem.text, cleaned, params.targetLang)) {
        rejectedCount += 1;
        continue;
      }
      map.set(sourceItem.index, cleaned);
    }

    // If >25% of the batch looks misaligned/shifted, discard the whole LLM batch
    // so deterministic Neural MT translates it accurately.
    if (rejectedCount > Math.max(1, Math.floor(params.items.length * 0.25))) {
      return null;
    }

    return map.size > 0 ? map : null;
  } catch (err) {
    const msg = extractGeminiErrorText(err);
    // On quota exhaustion / 429 / invalid key / auth error, cool down Gemini for 5 min so free NMT handles everything smoothly
    if (
      msg.includes('429') ||
      msg.includes('resource_exhausted') ||
      msg.includes('quota') ||
      msg.includes('api_key') ||
      msg.includes('api key not valid') ||
      msg.includes('403')
    ) {
      geminiCooldownUntil = Date.now() + GEMINI_COOLDOWN_MS;
    }
    return null;
  }
}

/**
 * Registers zero-cost cascading simultaneous subtitle translation route:
 *  Tier 0: Server-side LRU Translation Memory (0ms instant reuse)
 *  Tier 2A: Context-Packed Free Neural MT (Google GTX) with Statistical Glossary Masking
 *           + Discourse Continuation-Line Clustering + Proportional Re-Splitting
 *  Tier 2B: MyMemory Free NMT fallback
 *  Optional Tier 3: Gemini Helium (only when mode === 'smart' & key/quota available,
 *                   automatically falling back to Tier 2A on 429/missing key)
 */
export function registerSubtitleTranslateRoutes(app: Express): void {
  const translationMemory = new Map<string, string>();

  const getTm = (key: string): string | undefined => {
    const hit = translationMemory.get(key);
    if (hit !== undefined) {
      // LRU touch
      translationMemory.delete(key);
      translationMemory.set(key, hit);
    }
    return hit;
  };

  const setTm = (key: string, value: string): void => {
    if (translationMemory.size >= MAX_TM_ENTRIES) {
      const oldest = translationMemory.keys().next().value;
      if (oldest !== undefined) translationMemory.delete(oldest);
    }
    translationMemory.set(key, value);
  };

  app.post('/api/subtitles/translate', async (req: Request, res: Response) => {
    const rawBody =
      req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? req.body
        : {};
    const body = rawBody as {
      targetLang?: unknown;
      sourceLang?: unknown;
      animeTitle?: unknown;
      mode?: unknown;
      glossary?: unknown;
      previousContext?: unknown;
      previousContextSource?: unknown;
      nextContext?: unknown;
      storyContext?: unknown;
      audioAssist?: unknown;
      cues?: unknown;
    };

    if (body.audioAssist !== undefined) {
      res.setHeader('Cache-Control', 'private, no-store');
    }

    const targetLang =
      typeof body.targetLang === 'string' &&
      VALID_TARGET_LANGS.has(body.targetLang as SubtitleTargetLanguage)
        ? (body.targetLang as SubtitleTargetLanguage)
        : null;
    if (!targetLang) {
      res.status(400).json({ error: 'Idioma de destino inválido para tradução de legendas.' });
      return;
    }

    if (!Array.isArray(body.cues) || body.cues.length === 0 || body.cues.length > MAX_BATCH_SIZE) {
      res.status(400).json({
        error: `Lote de legendas deve conter entre 1 e ${MAX_BATCH_SIZE} linhas.`,
      });
      return;
    }

    // Sanitize optional Stage 2 storyContext (synopsis + cast gender roster)
    let storyContext: SubtitleStoryContext | undefined;
    const rawStory = asPlainObject(body.storyContext);
    if (rawStory) {
      const synopsis =
        typeof rawStory.synopsis === 'string'
          ? rawStory.synopsis.replace(/\s+/g, ' ').trim().slice(0, 600)
          : undefined;
      const cast: SubtitleCastMember[] = [];
      if (Array.isArray(rawStory.cast)) {
        for (const rawMember of rawStory.cast.slice(0, 16)) {
          const memberObj = asPlainObject(rawMember);
          if (!memberObj || typeof memberObj.name !== 'string') continue;
          const name = memberObj.name.replace(/\s+/g, ' ').trim().slice(0, 64);
          if (name.length < 2) continue;
          const rawGender =
            typeof memberObj.gender === 'string' ? memberObj.gender.trim().toLowerCase() : 'unknown';
          const gender: SubtitleSpeakerGender = VALID_SPEAKER_GENDERS.has(
            rawGender as SubtitleSpeakerGender
          )
            ? (rawGender as SubtitleSpeakerGender)
            : 'unknown';
          const rawRole =
            typeof memberObj.role === 'string' ? memberObj.role.trim().toLowerCase() : '';
          const role: SubtitleCastMember['role'] =
            rawRole === 'main' ? 'main' : rawRole === 'supporting' ? 'supporting' : undefined;
          const aliases = Array.isArray(memberObj.aliases)
            ? memberObj.aliases
                .filter((a): a is string => typeof a === 'string' && a.trim().length >= 2)
                .slice(0, 4)
                .map((a) => a.trim().slice(0, 48))
            : undefined;
          cast.push({
            name,
            gender,
            ...(role ? { role } : {}),
            ...(aliases && aliases.length > 0 ? { aliases } : {}),
          });
        }
      }
      if (synopsis || cast.length > 0) {
        storyContext = {
          ...(synopsis ? { synopsis } : {}),
          ...(cast.length > 0 ? { cast } : {}),
        };
      }
    }

    const sanitizedCues: SubtitleTranslationBatchItem[] = [];
    for (const raw of body.cues) {
      if (
        !raw ||
        typeof raw !== 'object' ||
        typeof (raw as { index?: unknown }).index !== 'number' ||
        !Number.isInteger((raw as { index: number }).index) ||
        (raw as { index: number }).index < 0 ||
        typeof (raw as { text?: unknown }).text !== 'string'
      ) {
        continue;
      }
      const rawObj = raw as Record<string, unknown>;
      const text = String(rawObj.text).trim().slice(0, 500);
      if (!text) continue;
      const startSeconds = Number(rawObj.startSeconds);
      const endSeconds = Number(rawObj.endSeconds);
      const speaker =
        typeof rawObj.speaker === 'string' && rawObj.speaker.trim()
          ? rawObj.speaker.replace(/\s+/g, ' ').trim().slice(0, 48)
          : undefined;
      const rawSpeakerGender =
        typeof rawObj.speakerGender === 'string'
          ? rawObj.speakerGender.trim().toLowerCase()
          : '';
      let speakerGender: SubtitleSpeakerGender | undefined = VALID_SPEAKER_GENDERS.has(
        rawSpeakerGender as SubtitleSpeakerGender
      )
        ? (rawSpeakerGender as SubtitleSpeakerGender)
        : undefined;
      if (
        speaker &&
        (!speakerGender || speakerGender === 'unknown') &&
        storyContext?.cast &&
        storyContext.cast.length > 0
      ) {
        const resolvedGender = resolveSpeakerGenderFromCast(speaker, storyContext.cast);
        if (resolvedGender !== 'unknown') {
          speakerGender = resolvedGender;
        }
      }

      sanitizedCues.push({
        index: rawObj.index as number,
        text,
        startSeconds: Number.isFinite(startSeconds) ? startSeconds : undefined,
        endSeconds: Number.isFinite(endSeconds) ? endSeconds : undefined,
        ...(speaker ? { speaker } : {}),
        ...(speakerGender && speakerGender !== 'unknown' ? { speakerGender } : {}),
      });
    }

    if (sanitizedCues.length === 0) {
      res.status(400).json({ error: 'Nenhuma linha válida de legenda enviada.' });
      return;
    }

    const animeTitle =
      typeof body.animeTitle === 'string' ? body.animeTitle.trim().slice(0, 140) : '';
    const sourceLang =
      typeof body.sourceLang === 'string' ? body.sourceLang.trim().slice(0, 32) : 'auto';
    const mode = body.mode === 'smart' ? 'smart' : 'fast';
    const glossary = Array.isArray(body.glossary)
      ? body.glossary
          .filter((x): x is string => typeof x === 'string' && x.trim().length >= 2)
          .slice(0, 48)
          .map((x) => x.trim().slice(0, 48))
      : [];
    const previousContext = Array.isArray(body.previousContext)
      ? body.previousContext
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          .slice(0, 8)
          .map((x) => x.trim().slice(0, 240))
      : [];
    const previousContextSource = Array.isArray(body.previousContextSource)
      ? body.previousContextSource
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          .slice(0, 8)
          .map((x) => x.trim().slice(0, 240))
      : previousContext;
    const nextContext = Array.isArray(body.nextContext)
      ? body.nextContext
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          .slice(0, 3)
          .map((x) => x.trim().slice(0, 240))
      : [];

    // Sanitize optional Stage 3 audioAssist (strictly validated against server-side Drive tickets)
    const rawAudioAssist = asPlainObject(body.audioAssist);
    const audioAssistTicket =
      rawAudioAssist && typeof rawAudioAssist.driveTicket === 'string'
        ? rawAudioAssist.driveTicket.trim()
        : '';
    const rawAudioStreamIdx =
      rawAudioAssist &&
      rawAudioAssist.audioStreamIndex !== undefined &&
      rawAudioAssist.audioStreamIndex !== null
        ? Number.parseInt(String(rawAudioAssist.audioStreamIndex), 10)
        : NaN;
    const audioAssistStreamIndex =
      Number.isInteger(rawAudioStreamIdx) && rawAudioStreamIdx >= 0 && rawAudioStreamIdx <= 64
        ? rawAudioStreamIdx
        : null;
    const wantsAudioAssist = Boolean(mode === 'smart' && audioAssistTicket);

    // Tier 0: Server-side LRU Translation Memory lookup (mode + speaker + context scoped)
    const finalMap = new Map<number, string>();
    const uncached: SubtitleTranslationBatchItem[] = [];
    const tmKeyByIndex = new Map<number, string>();
    const normSrc = mapSourceLangToGtx(sourceLang);
    const prevAnchorForBatchStart =
      previousContextSource.length > 0
        ? previousContextSource[previousContextSource.length - 1]
        : '';

    for (let pos = 0; pos < sanitizedCues.length; pos += 1) {
      const cue = sanitizedCues[pos];
      const prevCueSource = pos > 0 ? sanitizedCues[pos - 1].text : prevAnchorForBatchStart;
      const tmKey = buildSubtitleTmKey({
        normSourceLang: normSrc,
        targetLang,
        mode,
        cueText: cue.text,
        previousSourceText: prevCueSource,
        speaker: cue.speaker,
        speakerGender: cue.speakerGender,
        audioAssisted: wantsAudioAssist,
      });
      if (tmKey) {
        tmKeyByIndex.set(cue.index, tmKey);
        const cached = getTm(tmKey);
        if (cached) {
          finalMap.set(cue.index, cached);
          continue;
        }
      }
      uncached.push(cue);
    }

    let engine: SubtitleTranslationEngine = 'cache';

    if (uncached.length > 0) {
      let resolved: Map<number, string> | null = null;

      // Optional Tier 3: Gemini Helium (with optional Stage 3 multimodal Japanese audio clip)
      if (mode === 'smart') {
        let audioClip: ExtractedDriveAudioClip | null = null;
        if (wantsAudioAssist && getOptionalGeminiClient()) {
          const audioWindow = computeBatchAudioWindow(uncached);
          if (audioWindow) {
            audioClip = await extractDriveAudioClipForTranslation({
              ticket: audioAssistTicket,
              startSeconds: audioWindow.startSeconds,
              durationSeconds: audioWindow.durationSeconds,
              audioStreamIndex: audioAssistStreamIndex,
            });
          }
        }

        if (audioClip) {
          const audioGeminiResult = await tryTranslateWithGeminiInteractions({
            items: uncached,
            sourceLang,
            targetLang,
            animeTitle,
            previousContext,
            previousContextSource,
            nextContext,
            glossary,
            storyContext,
            audioClip,
          });
          if (audioGeminiResult && audioGeminiResult.size > 0) {
            resolved = audioGeminiResult;
            engine = 'gemini-audio';
          }
        }

        // Seamless text-only Gemini fallback if audio clip unavailable or multimodal attempt returned null
        if (!resolved && getOptionalGeminiClient()) {
          const geminiResult = await tryTranslateWithGeminiInteractions({
            items: uncached,
            sourceLang,
            targetLang,
            animeTitle,
            previousContext,
            previousContextSource,
            nextContext,
            glossary,
            storyContext,
          });
          if (geminiResult && geminiResult.size > 0) {
            resolved = geminiResult;
            engine = 'gemini-ai';
          }
        }
      }

      // Tier 2A / 2B: Zero-Cost Context-Packed Free Neural MT (default & seamless fallback)
      if (!resolved || resolved.size < uncached.length) {
        const remaining = resolved
          ? uncached.filter((c) => !resolved!.has(c.index))
          : uncached;
        // Preserve immediate preceding source line if earlier cues in this batch were TM hits
        const firstRemainingPos = sanitizedCues.findIndex((c) => c.index === remaining[0].index);
        const effectivePrevSource =
          firstRemainingPos > 0
            ? sanitizedCues
                .slice(Math.max(0, firstRemainingPos - 2), firstRemainingPos)
                .map((c) => c.text)
            : previousContextSource;
        const clusters = clusterContinuationCues(remaining);
        const freeResult = await translateClustersWithFreeNeuralMt({
          clusters,
          sourceLang,
          targetLang,
          glossary,
          previousContextSource: effectivePrevSource,
          nextContext,
        });

        if (freeResult) {
          if (!resolved) {
            resolved = freeResult.translations;
            engine = freeResult.engine;
          } else {
            for (const [k, v] of freeResult.translations.entries()) {
              resolved.set(k, v);
            }
          }
        }
      }

      if (resolved) {
        const sourceByIndex = new Map(uncached.map((c) => [c.index, c.text]));
        for (const [idx, translatedText] of resolved.entries()) {
          finalMap.set(idx, translatedText);
          const tmKey = tmKeyByIndex.get(idx);
          const sourceText = sourceByIndex.get(idx);
          if (
            tmKey &&
            sourceText &&
            translatedText.length <= 400 &&
            isPlausibleSubtitleTranslation(sourceText, translatedText, targetLang)
          ) {
            // Only cache audio-scoped TM keys if audio-assisted Gemini actually produced them
            if (!wantsAudioAssist || engine === 'gemini-audio') {
              setTm(tmKey, translatedText);
            }
          }
        }
      }
    }

    if (finalMap.size === 0) {
      res.status(503).json({
        error:
          'Serviço gratuito de tradução temporariamente indisponível. Tentando novamente em instantes.',
      });
      return;
    }

    const translations = sanitizedCues
      .filter((c) => finalMap.has(c.index))
      .map((c) => ({ index: c.index, text: finalMap.get(c.index)! }));

    res.json({
      targetLang,
      engine,
      translations,
    });
  });
}

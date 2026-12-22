import { randomBytes } from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  extractFranchiseRootKey,
  normalizeAnimeTitleForExclusion,
  parseNegativeConstraintsFromPrompt,
  scoreAndFilterCandidates,
  selectDiverseTopCandidates,
  verifyZeroRepeatRecommendations,
  type AiRecommendationPick,
  type AnimeCandidate,
  type CuratorQuickFilterId,
  type HardExclusionIndex,
  type HierarchicalTasteProfile,
  type RecommendationMoodId,
} from '../src/lib/recommender-engine.ts';
import { TASTE_VIBE_IDS, type TasteVibeId } from '../src/lib/onboarding.ts';

const ANILIST_GRAPHQL_URL = 'https://graphql.anilist.co';
const BLOCKING_RELATION_TYPES = new Set([
  'SEQUEL',
  'PREQUEL',
  'SIDE_STORY',
  'SPIN_OFF',
  'ALTERNATIVE',
  'SUMMARY',
  'PARENT',
  'COMPILATION',
]);

let cachedAiClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI | null {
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

function stripHtmlTags(raw?: string | null): string {
  if (!raw) return '';
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#039;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function parseGeminiJsonPayload<T extends Record<string, unknown>>(
  rawText: string | null | undefined,
  fallback: T
): T {
  const trimmed = (rawText ?? '').trim();
  if (!trimmed) return fallback;

  const withoutFence = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const tryParse = (candidate: string): T | null => {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as T;
      }
      return null;
    } catch {
      return null;
    }
  };

  const direct = tryParse(withoutFence);
  if (direct) return direct;

  const firstBrace = withoutFence.indexOf('{');
  const lastBrace = withoutFence.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const sliced = tryParse(withoutFence.slice(firstBrace, lastBrace + 1));
    if (sliced) return sliced;
  }

  return fallback;
}

function isTransientOverloadError(error: unknown): boolean {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  const lower = raw.toLowerCase();
  return (
    lower.includes('503') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('deadline_exceeded')
  );
}

async function sleepMs(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function generateWithTransientFallback(
  ai: GoogleGenAI,
  contents: string,
  config: Record<string, unknown>
) {
  try {
    return await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents,
      config: {
        ...config,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });
  } catch (err) {
    if (!isTransientOverloadError(err)) {
      throw err;
    }
    await sleepMs(350 + Math.floor(Math.random() * 250));
    return await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents,
      config,
    });
  }
}

export interface CuratorSessionRecord {
  sessionId: string;
  interactionId: string;
  clientKey: string;
  createdAt: number;
  updatedAt: number;
  turnCount: number;
  lastPrompt: string;
  lastSummary: string;
  lastPickedTitles: string[];
}

export class CuratorSessionStore {
  private readonly sessions = new Map<string, CuratorSessionRecord>();
  private readonly ttlMs: number;
  private readonly maxEntries: number;

  constructor(options?: { ttlMs?: number; maxEntries?: number }) {
    this.ttlMs = options?.ttlMs ?? 30 * 60 * 1000;
    this.maxEntries = options?.maxEntries ?? 500;
  }

  pruneExpired(now = Date.now()): void {
    for (const [key, entry] of this.sessions.entries()) {
      if (now - entry.updatedAt > this.ttlMs) {
        this.sessions.delete(key);
      }
    }
  }

  get(
    sessionId: string | null | undefined,
    clientKey: string,
    now = Date.now()
  ): CuratorSessionRecord | null {
    if (!sessionId || typeof sessionId !== 'string') return null;
    const trimmed = sessionId.trim();
    if (!trimmed || trimmed.length > 80) return null;
    this.pruneExpired(now);
    const record = this.sessions.get(trimmed);
    if (!record) return null;
    if (record.clientKey !== clientKey) return null;
    return record;
  }

  save(
    params: {
      sessionId?: string | null;
      interactionId: string;
      clientKey: string;
      lastPrompt: string;
      lastSummary: string;
      lastPickedTitles: string[];
    },
    now = Date.now()
  ): CuratorSessionRecord {
    this.pruneExpired(now);
    const existing =
      params.sessionId && this.sessions.get(params.sessionId)?.clientKey === params.clientKey
        ? this.sessions.get(params.sessionId)
        : undefined;

    const sessionId =
      existing?.sessionId ?? `cur_${randomBytes(12).toString('hex')}`;

    const record: CuratorSessionRecord = {
      sessionId,
      interactionId: params.interactionId,
      clientKey: params.clientKey,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      turnCount: (existing?.turnCount ?? 0) + 1,
      lastPrompt: params.lastPrompt.slice(0, 300),
      lastSummary: params.lastSummary.slice(0, 360),
      lastPickedTitles: params.lastPickedTitles.slice(0, 8),
    };

    if (!existing && this.sessions.size >= this.maxEntries) {
      let oldestKey: string | null = null;
      let oldestTs = Infinity;
      for (const [k, v] of this.sessions.entries()) {
        if (v.updatedAt < oldestTs) {
          oldestTs = v.updatedAt;
          oldestKey = k;
        }
      }
      if (oldestKey) this.sessions.delete(oldestKey);
    }

    this.sessions.set(sessionId, record);
    return record;
  }

  size(): number {
    return this.sessions.size;
  }
}

const globalCuratorSessions = new CuratorSessionStore();

export function extractCuratorClientKey(
  req: Pick<Request, 'ip' | 'headers'>
): string {
  // Always rely on Express's trust-proxy-validated req.ip rather than raw
  // client-controlled x-forwarded-for headers so session isolation cannot be spoofed.
  const ip =
    typeof req.ip === 'string' && req.ip.trim().length > 0
      ? req.ip.trim().slice(0, 64)
      : 'local';
  const ua =
    typeof req.headers?.['user-agent'] === 'string'
      ? req.headers['user-agent'].slice(0, 80)
      : '';
  return `${ip}|${ua}`;
}

function sanitizeStringArray(
  raw: unknown,
  maxItems: number,
  maxChars: number
): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (out.length >= maxItems) break;
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, maxChars);
    if (trimmed) out.push(trimmed);
  }
  return out;
}

export function sanitizeIncomingTasteProfile(
  raw: unknown,
  fallbackCount: number
): HierarchicalTasteProfile {
  const safeFallbackCount = Number.isFinite(fallbackCount) && fallbackCount >= 0
    ? Math.min(10_000, Math.floor(fallbackCount))
    : 0;
  const obj =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const rawDna =
    obj.enduringDna && typeof obj.enduringDna === 'object' && !Array.isArray(obj.enduringDna)
      ? (obj.enduringDna as Record<string, unknown>)
      : {};
  const rawNeg =
    obj.negativePreferences &&
    typeof obj.negativePreferences === 'object' &&
    !Array.isArray(obj.negativePreferences)
      ? (obj.negativePreferences as Record<string, unknown>)
      : {};

  const topFavorites = Array.isArray(rawDna.topFavorites)
    ? rawDna.topFavorites
        .slice(0, 15)
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item) => ({
          title: typeof item.title === 'string' ? item.title.trim().slice(0, 120) : '',
          malId:
            typeof item.malId === 'number' && Number.isInteger(item.malId) && item.malId > 0
              ? item.malId
              : undefined,
          rating:
            typeof item.rating === 'number' && Number.isFinite(item.rating)
              ? Math.max(0, Math.min(10, item.rating))
              : undefined,
          genre: typeof item.genre === 'string' ? item.genre.trim().slice(0, 60) : '',
          studio: typeof item.studio === 'string' ? item.studio.trim().slice(0, 80) : undefined,
        }))
        .filter((item) => item.title.length > 0)
    : [];

  const weightedGenres = Array.isArray(rawDna.weightedGenres)
    ? rawDna.weightedGenres
        .slice(0, 12)
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item) => ({
          genre: typeof item.genre === 'string' ? item.genre.trim().slice(0, 40) : '',
          weight:
            typeof item.weight === 'number' && Number.isFinite(item.weight)
              ? Math.max(0, Math.min(100, item.weight))
              : 0,
        }))
        .filter((item) => item.genre.length > 0)
    : [];

  const currentMomentum = Array.isArray(obj.currentMomentum)
    ? obj.currentMomentum
        .slice(0, 10)
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item) => ({
          title: typeof item.title === 'string' ? item.title.trim().slice(0, 120) : '',
          malId:
            typeof item.malId === 'number' && Number.isInteger(item.malId) && item.malId > 0
              ? item.malId
              : undefined,
          genre: typeof item.genre === 'string' ? item.genre.trim().slice(0, 60) : '',
          episodesWatched:
            typeof item.episodesWatched === 'number' && Number.isFinite(item.episodesWatched)
              ? Math.max(0, Math.min(5000, Math.floor(item.episodesWatched)))
              : undefined,
        }))
        .filter((item) => item.title.length > 0)
    : [];

  const allowedVibeSet = new Set<string>(TASTE_VIBE_IDS);
  const onboardingVibes = Array.isArray(rawDna.onboardingVibes)
    ? rawDna.onboardingVibes
        .filter((v): v is TasteVibeId => typeof v === 'string' && allowedVibeSet.has(v))
        .slice(0, 8)
    : [];

  const pacingPreference =
    rawDna.pacingPreference === 'short' || rawDna.pacingPreference === 'long'
      ? rawDna.pacingPreference
      : 'any';

  return {
    totalAnimeInLibrary:
      typeof obj.totalAnimeInLibrary === 'number' && Number.isFinite(obj.totalAnimeInLibrary)
        ? Math.max(0, Math.min(20_000, Math.floor(obj.totalAnimeInLibrary)))
        : safeFallbackCount,
    watchedCount:
      typeof obj.watchedCount === 'number' && Number.isFinite(obj.watchedCount)
        ? Math.max(0, Math.min(20_000, Math.floor(obj.watchedCount)))
        : safeFallbackCount,
    enduringDna: {
      topFavorites,
      weightedGenres,
      recurringStudios: sanitizeStringArray(rawDna.recurringStudios, 8, 80),
      onboardingVibes,
      pacingPreference,
      avoidSpoilers: rawDna.avoidSpoilers !== false,
    },
    currentMomentum,
    negativePreferences: {
      droppedTitles: sanitizeStringArray(rawNeg.droppedTitles, 20, 120),
      dislikedGenres: sanitizeStringArray(rawNeg.dislikedGenres, 12, 40),
      blockedTagsFromFeedback: sanitizeStringArray(rawNeg.blockedTagsFromFeedback, 20, 48),
    },
  };
}

export function extractInteractionOutputText(interaction: unknown): string {
  if (!interaction || typeof interaction !== 'object') return '';
  const obj = interaction as {
    output_text?: unknown;
    outputs?: Array<{ type?: unknown; text?: unknown }>;
    steps?: Array<{ type?: unknown; content?: Array<{ type?: unknown; text?: unknown }> }>;
  };

  if (typeof obj.output_text === 'string' && obj.output_text.trim()) {
    return obj.output_text.trim();
  }

  if (Array.isArray(obj.outputs)) {
    const joined = obj.outputs
      .filter((part) => part?.type === 'text' && typeof part.text === 'string')
      .map((part) => String(part.text))
      .join('\n')
      .trim();
    if (joined) return joined;
  }

  if (Array.isArray(obj.steps)) {
    const modelTexts: string[] = [];
    for (const step of obj.steps) {
      if (step?.type === 'model_output' && Array.isArray(step.content)) {
        for (const block of step.content) {
          if (block?.type === 'text' && typeof block.text === 'string') {
            modelTexts.push(block.text);
          }
        }
      }
    }
    const joined = modelTexts.join('\n').trim();
    if (joined) return joined;
  }

  return '';
}

export const CURATOR_INTERACTION_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    picks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          anilistId: { type: 'integer' },
          matchScore: { type: 'integer' },
          headline: { type: 'string' },
          whyItFits: { type: 'string' },
          connectedTo: {
            type: 'array',
            items: { type: 'string' },
          },
          vibeTags: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        required: [
          'anilistId',
          'matchScore',
          'headline',
          'whyItFits',
          'connectedTo',
          'vibeTags',
        ],
      },
    },
  },
  required: ['summary', 'picks'],
} as const;

function isExpiredOrInvalidPreviousInteractionError(error: unknown): boolean {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  const lower = raw.toLowerCase();
  return (
    lower.includes('previous_interaction_id') ||
    lower.includes('interaction not found') ||
    (lower.includes('404') && lower.includes('interaction')) ||
    (lower.includes('400') && lower.includes('interaction'))
  );
}

async function runCuratorInteraction(
  ai: GoogleGenAI,
  params: {
    input: string;
    systemInstruction: string;
    previousInteractionId?: string;
    statelessFallbackInput?: string;
  }
): Promise<{
  text: string;
  interactionId: string | null;
  statefulMemoryUsed: boolean;
}> {
  const invoke = async (
    model: 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite',
    input: string,
    previousInteractionId?: string
  ) => {
    const interaction = await ai.interactions.create({
      model,
      input,
      system_instruction: params.systemInstruction,
      ...(previousInteractionId
        ? { previous_interaction_id: previousInteractionId }
        : {}),
      generation_config: {
        thinking_level: 'low',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: CURATOR_INTERACTION_RESPONSE_SCHEMA,
      },
      store: true,
    });
    return {
      text: extractInteractionOutputText(interaction),
      interactionId:
        typeof interaction.id === 'string' && interaction.id.trim()
          ? interaction.id
          : null,
      statefulMemoryUsed: Boolean(previousInteractionId),
    };
  };

  try {
    return await invoke('gemini-4-hydrogen', params.input, params.previousInteractionId);
  } catch (err) {
    // If a stored previous_interaction_id expired (>1 day TTL), retry seamlessly without it
    if (params.previousInteractionId && isExpiredOrInvalidPreviousInteractionError(err)) {
      const fallbackInput = params.statelessFallbackInput ?? params.input;
      try {
        return await invoke('gemini-4-hydrogen', fallbackInput, undefined);
      } catch (retryErr) {
        if (!isTransientOverloadError(retryErr)) throw retryErr;
        await sleepMs(350 + Math.floor(Math.random() * 250));
        return await invoke('gemini-3.5-flash-lite', fallbackInput, undefined);
      }
    }

    if (!isTransientOverloadError(err)) {
      throw err;
    }

    await sleepMs(350 + Math.floor(Math.random() * 250));
    try {
      return await invoke(
        'gemini-3.5-flash-lite',
        params.input,
        params.previousInteractionId
      );
    } catch (fallbackErr) {
      if (
        params.previousInteractionId &&
        isExpiredOrInvalidPreviousInteractionError(fallbackErr)
      ) {
        return await invoke(
          'gemini-3.5-flash-lite',
          params.statelessFallbackInput ?? params.input,
          undefined
        );
      }
      throw fallbackErr;
    }
  }
}

export function classifyGeminiError(
  error: unknown,
  locale: 'pt-BR' | 'en' | 'ja' = 'pt-BR'
): { status: number; message: string } {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  const lower = raw.toLowerCase();
  if (lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return {
      status: 429,
      message:
        locale === 'en'
          ? 'AI request quota temporarily reached. Wait a moment or check your key in Settings > Secrets.'
          : locale === 'ja'
            ? 'AIリクエストの上限に達しました。少し待つか、Settings > Secrets を確認してください。'
            : 'Limite de requisições da IA atingido no momento. Aguarde alguns instantes ou verifique a chave em Settings > Secrets.',
    };
  }
  if (
    lower.includes('403') ||
    lower.includes('permission_denied') ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid')
  ) {
    return {
      status: 403,
      message:
        locale === 'en'
          ? 'Invalid or unauthorized Gemini API key. Check Settings > Secrets.'
          : locale === 'ja'
            ? 'Gemini APIキーが無効または権限がありません。Settings > Secrets を確認してください。'
            : 'Chave da API Gemini inválida ou sem permissão. Verifique em Settings > Secrets.',
    };
  }
  if (lower.includes('404') || lower.includes('not_found')) {
    return {
      status: 503,
      message:
        locale === 'en'
          ? 'The configured AI model is temporarily unavailable. Please retry shortly.'
          : locale === 'ja'
            ? '設定されたAIモデルが一時的に利用できません。しばらくしてから再試行してください。'
            : 'O modelo de IA configurado está temporariamente indisponível. Tente novamente em instantes.',
    };
  }
  if (isTransientOverloadError(error)) {
    return {
      status: 503,
      message:
        locale === 'en'
          ? 'AI service is experiencing temporary high demand. Please retry in a few seconds.'
          : locale === 'ja'
            ? 'AIサービスが一時的に混雑しています。数秒後に再試行してください。'
            : 'O serviço de IA está com alta demanda temporária. Tente novamente em alguns segundos.',
    };
  }
  return {
    status: 502,
    message:
      locale === 'en'
        ? 'Could not complete the AI request right now. Please try again shortly.'
        : locale === 'ja'
          ? '現在AIリクエストを完了できませんでした。しばらくしてからもう一度お試しください。'
          : 'Não foi possível completar a solicitação de IA agora. Tente novamente em instantes.',
  };
}

async function fetchAniListGraphQL<T>(
  query: string,
  variables: Record<string, unknown>,
  timeoutMs = 9000
): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(ANILIST_GRAPHQL_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ query, variables }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: T };
    return json.data ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

interface AniListRawMedia {
  id?: number;
  idMal?: number | null;
  title?: { romaji?: string | null; english?: string | null; native?: string | null };
  coverImage?: { extraLarge?: string | null; large?: string | null };
  bannerImage?: string | null;
  format?: string | null;
  episodes?: number | null;
  seasonYear?: number | null;
  averageScore?: number | null;
  popularity?: number | null;
  genres?: string[];
  tags?: Array<{ name?: string; rank?: number; isAdult?: boolean }>;
  studios?: { nodes?: Array<{ name?: string }> };
  description?: string | null;
  siteUrl?: string | null;
  isAdult?: boolean;
}

function mapAniListMediaToCandidate(
  media: AniListRawMedia | null | undefined,
  source: 'reference' | 'graph' | 'discovery' | 'web',
  graphVoteWeight = 0,
  seedTitle?: string
): AnimeCandidate | null {
  if (!media || !media.id || media.isAdult) return null;
  const title =
    media.title?.romaji?.trim() ||
    media.title?.english?.trim() ||
    media.title?.native?.trim() ||
    '';
  const coverUrl = media.coverImage?.extraLarge || media.coverImage?.large || '';
  if (!title || !coverUrl) return null;

  return {
    anilistId: media.id,
    malId: typeof media.idMal === 'number' && media.idMal > 0 ? media.idMal : null,
    title,
    englishTitle: media.title?.english ?? null,
    nativeTitle: media.title?.native ?? null,
    coverUrl,
    bannerUrl: media.bannerImage ?? null,
    format: media.format ?? null,
    episodes: typeof media.episodes === 'number' ? media.episodes : null,
    seasonYear: typeof media.seasonYear === 'number' ? media.seasonYear : null,
    averageScore: typeof media.averageScore === 'number' ? media.averageScore : null,
    popularity: typeof media.popularity === 'number' ? media.popularity : null,
    genres: (media.genres ?? []).filter((g): g is string => typeof g === 'string'),
    tags: (media.tags ?? [])
      .filter((t) => t && typeof t.name === 'string' && !t.isAdult)
      .slice(0, 14)
      .map((t) => ({ name: t.name!, rank: Number(t.rank) || 50 })),
    studios: (media.studios?.nodes ?? [])
      .map((s) => s?.name?.trim())
      .filter((s): s is string => Boolean(s))
      .slice(0, 3),
    synopsis: stripHtmlTags(media.description).slice(0, 420),
    siteUrl: media.siteUrl ?? null,
    graphVoteWeight,
    recommendedBySeeds: seedTitle ? [seedTitle] : [],
    source,
  };
}

const FRANCHISE_AND_GRAPH_QUERY = `
query FranchiseAndGraph($malIds: [Int], $page: Int) {
  Page(page: $page, perPage: 35) {
    media(idMal_in: $malIds, type: ANIME) {
      id
      idMal
      title { romaji english }
      relations {
        edges {
          relationType
          node {
            id
            idMal
            type
          }
        }
      }
      recommendations(sort: RATING_DESC, perPage: 8) {
        nodes {
          rating
          mediaRecommendation {
            id
            idMal
            isAdult
            title { romaji english native }
            coverImage { extraLarge large }
            bannerImage
            format
            episodes
            seasonYear
            averageScore
            popularity
            genres
            tags { name rank isAdult }
            studios(isMain: true) { nodes { name } }
            description(asHtml: false)
            siteUrl
          }
        }
      }
    }
  }
}
`;

const DISCOVERY_QUERY = `
query DiscoverCandidates(
  $page: Int,
  $excludeMalIds: [Int],
  $genresIn: [String],
  $genresNotIn: [String],
  $formats: [MediaFormat],
  $minYearInt: FuzzyDateInt,
  $maxYearInt: FuzzyDateInt,
  $maxEpisodes: Int,
  $minScore: Int,
  $sort: [MediaSort]
) {
  Page(page: $page, perPage: 40) {
    media(
      type: ANIME
      isAdult: false
      idMal_not_in: $excludeMalIds
      genre_in: $genresIn
      genre_not_in: $genresNotIn
      format_in: $formats
      startDate_greater: $minYearInt
      startDate_lesser: $maxYearInt
      episodes_lesser: $maxEpisodes
      averageScore_greater: $minScore
      sort: $sort
    ) {
      id
      idMal
      isAdult
      title { romaji english native }
      coverImage { extraLarge large }
      bannerImage
      format
      episodes
      seasonYear
      averageScore
      popularity
      genres
      tags { name rank isAdult }
      studios(isMain: true) { nodes { name } }
      description(asHtml: false)
      siteUrl
    }
  }
}
`;

const REFERENCE_TITLE_GRAPH_QUERY = `
query ReferenceTitleGraph($search: String) {
  Page(page: 1, perPage: 1) {
    media(type: ANIME, isAdult: false, search: $search, sort: [SEARCH_MATCH, POPULARITY_DESC]) {
      id
      idMal
      title { romaji english }
      recommendations(sort: RATING_DESC, perPage: 14) {
        nodes {
          rating
          mediaRecommendation {
            id
            idMal
            isAdult
            title { romaji english native }
            coverImage { extraLarge large }
            bannerImage
            format
            episodes
            seasonYear
            averageScore
            popularity
            genres
            tags { name rank isAdult }
            studios(isMain: true) { nodes { name } }
            description(asHtml: false)
            siteUrl
          }
        }
      }
    }
  }
}
`;

const SEARCH_BY_TITLE_QUERY = `
query SearchAnimeByTitle($search: String) {
  Page(page: 1, perPage: 2) {
    media(type: ANIME, isAdult: false, search: $search, sort: [SEARCH_MATCH, POPULARITY_DESC]) {
      id
      idMal
      isAdult
      title { romaji english native }
      coverImage { extraLarge large }
      bannerImage
      format
      episodes
      seasonYear
      averageScore
      popularity
      genres
      tags { name rank isAdult }
      studios(isMain: true) { nodes { name } }
      description(asHtml: false)
      siteUrl
    }
  }
}
`;

const PT_TO_ANILIST_GENRE: Record<string, string> = {
  'Ficção Científica': 'Sci-Fi',
  Fantasia: 'Fantasy',
  Drama: 'Drama',
  'Slice of Life': 'Slice of Life',
  Mistério: 'Mystery',
  Comédia: 'Comedy',
  Aventura: 'Adventure',
  Ação: 'Action',
};

const VIBE_TO_ANILIST_GENRE: Record<string, string[]> = {
  psychological: ['Psychological', 'Thriller'],
  fantasy: ['Fantasy', 'Adventure'],
  scifi: ['Sci-Fi'],
  sliceOfLife: ['Slice of Life'],
  thriller: ['Mystery', 'Thriller'],
  action: ['Action'],
  romance: ['Romance', 'Drama'],
};

export function registerGeminiAiRoutes(app: Express): void {
  // Note: /api/subtitles/translate is now served by server/subtitleTranslateRoutes.ts
  // (Zero-cost Context-Packed Neural MT + LRU TM + optional Gemini Helium smart mode).

  // =========================================================================
  // 2. FRONTIER ZERO-REPEAT ANIME RECOMMENDATION CONCIERGE
  //    (Hard Exclusion + Franchise Graph + Graph RAG + Negative Prefs + Gemini)
  // =========================================================================
  app.post('/api/recommendations/query', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'Curadoria IA indisponível no servidor (configure GEMINI_API_KEY em Settings > Secrets).',
      });
      return;
    }

    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      res.status(400).json({
        error: 'Corpo da requisição inválido.',
      });
      return;
    }

    const body = req.body as {
      prompt?: unknown;
      mood?: unknown;
      quickFilters?: unknown;
      locale?: unknown;
      includeWebSearch?: unknown;
      excludedMalIds?: unknown;
      excludedAnilistIds?: unknown;
      sessionExcludedAnilistIds?: unknown;
      historyExcludedAnilistIds?: unknown;
      explorationOffset?: unknown;
      curatorIdentityName?: unknown;
      curatorSessionId?: unknown;
      refinementInstruction?: unknown;
      previousCardTitles?: unknown;
      excludedTitles?: unknown;
      seedMalIds?: unknown;
      tasteProfile?: unknown;
    };

    const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 500) : '';
    const refinementInstruction =
      typeof body.refinementInstruction === 'string'
        ? body.refinementInstruction.trim().slice(0, 300)
        : '';
    const requestedSessionId =
      typeof body.curatorSessionId === 'string'
        ? body.curatorSessionId.trim().slice(0, 80)
        : '';
    const previousCardTitles = Array.isArray(body.previousCardTitles)
      ? body.previousCardTitles
          .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          .slice(0, 8)
          .map((t) => t.trim().slice(0, 120))
      : [];

    const clientKey = extractCuratorClientKey(req);
    const activeSession = refinementInstruction
      ? globalCuratorSessions.get(requestedSessionId, clientKey)
      : requestedSessionId
        ? globalCuratorSessions.get(requestedSessionId, clientKey)
        : null;
    const effectivePromptForConstraints = [prompt, refinementInstruction]
      .filter(Boolean)
      .join(' ')
      .trim();
    const mood: RecommendationMoodId =
      body.mood === 'dna_hidden_gems' ||
      body.mood === 'free_search' ||
      body.mood === 'fresh_contrast' ||
      body.mood === 'short_complete' ||
      body.mood === 'recent_seasonal' ||
      body.mood === 'movies'
        ? body.mood
        : 'custom';
    const validQuickFilterSet = new Set<CuratorQuickFilterId>([
      'no_isekai',
      'under_13',
      'high_rated',
      'classic_era',
      'movies_only',
    ]);
    const quickFilters: CuratorQuickFilterId[] = Array.isArray(body.quickFilters)
      ? body.quickFilters.filter(
          (f): f is CuratorQuickFilterId =>
            typeof f === 'string' && validQuickFilterSet.has(f as CuratorQuickFilterId)
        )
      : [];

    const locale =
      body.locale === 'en' || body.locale === 'ja' ? body.locale : 'pt-BR';
    const includeWebSearch = Boolean(body.includeWebSearch);

    const excludedMalIdsArr = Array.isArray(body.excludedMalIds)
      ? body.excludedMalIds
          .filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0)
          .slice(0, 2500)
      : [];
    const excludedAnilistIdsArr = Array.isArray(body.excludedAnilistIds)
      ? body.excludedAnilistIds
          .filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0)
          .slice(0, 2500)
      : [];
    const sessionExcludedIds = new Set<number>([
      ...(Array.isArray(body.sessionExcludedAnilistIds)
        ? body.sessionExcludedAnilistIds
            .filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0)
            .slice(0, 200)
        : []),
      ...(Array.isArray(body.historyExcludedAnilistIds)
        ? body.historyExcludedAnilistIds
            .filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0)
            .slice(0, 320)
        : []),
    ]);
    const explorationOffset =
      typeof body.explorationOffset === 'number' && Number.isInteger(body.explorationOffset)
        ? Math.max(0, Math.min(12, body.explorationOffset))
        : 0;
    const curatorIdentityName =
      typeof body.curatorIdentityName === 'string' && body.curatorIdentityName.trim()
        ? body.curatorIdentityName.trim().slice(0, 60)
        : '';
    const excludedTitlesArr = Array.isArray(body.excludedTitles)
      ? body.excludedTitles
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          .slice(0, 2500)
      : [];
    const rawSeedMalIds = Array.isArray(body.seedMalIds)
      ? body.seedMalIds
          .filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0)
          .slice(0, 24)
      : [];
    // Rotate favorite seeds cleanly across fresh batches so graph neighbors stay varied
    const seedShift = rawSeedMalIds.length > 4 ? (explorationOffset * 3) % rawSeedMalIds.length : 0;
    const seedMalIdsArr = [
      ...rawSeedMalIds.slice(seedShift),
      ...rawSeedMalIds.slice(0, seedShift),
    ].slice(0, 20);

    const tasteProfile = sanitizeIncomingTasteProfile(
      body.tasteProfile,
      excludedTitlesArr.length
    );

    const exclusionIndex: HardExclusionIndex = {
      malIds: new Set(excludedMalIdsArr),
      anilistIds: new Set(excludedAnilistIdsArr),
      normalizedTitles: new Set(
        excludedTitlesArr.map((t) => normalizeAnimeTitleForExclusion(t)).filter(Boolean)
      ),
      franchiseRoots: new Set(
        excludedTitlesArr.map((t) => extractFranchiseRootKey(t)).filter(Boolean)
      ),
    };

    const constraints = parseNegativeConstraintsFromPrompt(
      effectivePromptForConstraints,
      mood,
      quickFilters
    );

    // Stage 1 + 2: Franchise Relation Blocking (up to 105 MAL IDs) + Graph RAG
    // from top favorites + current watching momentum + explicit reference title
    const franchiseBlockedIds = new Set<number>();
    const rawCandidateMap = new Map<number, AnimeCandidate>();

    const momentumMalIds = (tasteProfile.currentMomentum ?? [])
      .map((item) => item.malId)
      .filter((id): id is number => typeof id === 'number' && id > 0)
      .slice(0, 6);

    // Scale franchise blocking up to 175 MAL IDs (5 batches of 35) for large libraries (500-700+ anime)
    const combinedForGraph = [
      ...new Set([...seedMalIdsArr, ...momentumMalIds, ...excludedMalIdsArr.slice(0, 175)]),
    ].slice(0, 175);

    const graphBatches: number[][] = [];
    for (let i = 0; i < combinedForGraph.length; i += 35) {
      graphBatches.push(combinedForGraph.slice(i, i + 35));
    }

    const seedSet = new Set([...seedMalIdsArr.slice(0, 14), ...momentumMalIds]);

    const isFreeSearch = mood === 'free_search';
    const hasExplicitPrompt = effectivePromptForConstraints.length > 0;
    const isQueryDriven = isFreeSearch || hasExplicitPrompt;
    const shouldSuppressUnrelatedDnaSeeds =
      isFreeSearch ||
      (hasExplicitPrompt &&
        (constraints.includeGenres.length > 0 || Boolean(constraints.referenceTitle)));

    // Build discovery genres prioritizing explicit prompt intent first; leave open in Free Search
    const discoveryGenres = new Set<string>();
    if (constraints.includeGenres.length > 0) {
      constraints.includeGenres.forEach((g) => discoveryGenres.add(g));
    } else if (isFreeSearch) {
      // Intentionally leave discoveryGenres empty so Free Search explores broadly without DNA lock-in
    } else if (mood === 'fresh_contrast') {
      const top2Lower = new Set(
        (tasteProfile.enduringDna?.weightedGenres ?? [])
          .slice(0, 2)
          .map((g) => (PT_TO_ANILIST_GENRE[g.genre] ?? g.genre).toLowerCase())
      );
      ['Mystery', 'Psychological', 'Sci-Fi', 'Drama', 'Thriller', 'Slice of Life'].forEach(
        (g) => {
          if (!constraints.excludeGenres.includes(g) && !top2Lower.has(g.toLowerCase())) {
            discoveryGenres.add(g);
          }
        }
      );
    } else {
      for (const g of tasteProfile.enduringDna?.weightedGenres?.slice(0, 3) ?? []) {
        const mapped = PT_TO_ANILIST_GENRE[g.genre] ?? g.genre;
        if (mapped && !constraints.excludeGenres.includes(mapped)) {
          discoveryGenres.add(mapped);
        }
      }
      for (const vibe of tasteProfile.enduringDna?.onboardingVibes?.slice(0, 3) ?? []) {
        for (const mapped of VIBE_TO_ANILIST_GENRE[vibe] ?? []) {
          if (!constraints.excludeGenres.includes(mapped)) {
            discoveryGenres.add(mapped);
          }
        }
      }
    }

    const discoveryGenresNotIn = [
      ...new Set([
        ...constraints.excludeGenres,
        ...(!isFreeSearch
          ? (tasteProfile.negativePreferences?.dislikedGenres ?? [])
              .map((g) => PT_TO_ANILIST_GENRE[g] ?? g)
              .filter((g) => Boolean(g) && !discoveryGenres.has(g))
          : []),
      ]),
    ].slice(0, 8);

    const discoveryFormats =
      constraints.preferredFormat === 'MOVIE'
        ? ['MOVIE']
        : ['TV', 'MOVIE', 'ONA', 'OVA'];

    const discoverySort = constraints.wantRecentSeasonal
      ? ['START_DATE_DESC', 'SCORE_DESC']
      : constraints.preferHiddenGems
        ? ['SCORE_DESC', 'FAVOURITES_DESC']
        : ['SCORE_DESC', 'POPULARITY_DESC'];

    const discoveryPage =
      1 + ((Math.floor(sessionExcludedIds.size / 7) + explorationOffset) % 7);

    const graphPromises = graphBatches.map((batch) =>
      fetchAniListGraphQL<{
        Page?: {
          media?: Array<{
            id?: number;
            idMal?: number | null;
            title?: { romaji?: string | null; english?: string | null };
            relations?: {
              edges?: Array<{
                relationType?: string;
                node?: { id?: number; idMal?: number | null; type?: string };
              }>;
            };
            recommendations?: {
              nodes?: Array<{
                rating?: number;
                mediaRecommendation?: AniListRawMedia | null;
              }>;
            };
          }>;
        };
      }>(FRANCHISE_AND_GRAPH_QUERY, { malIds: batch, page: 1 })
    );

    const referenceGraphPromise = constraints.referenceTitle
      ? fetchAniListGraphQL<{
          Page?: {
            media?: Array<{
              id?: number;
              idMal?: number | null;
              title?: { romaji?: string | null; english?: string | null };
              recommendations?: {
                nodes?: Array<{
                  rating?: number;
                  mediaRecommendation?: AniListRawMedia | null;
                }>;
              };
            }>;
          };
        }>(REFERENCE_TITLE_GRAPH_QUERY, { search: constraints.referenceTitle }, 6500)
      : Promise.resolve(null);

    const discoveryPromise = fetchAniListGraphQL<{
      Page?: { media?: AniListRawMedia[] };
    }>(DISCOVERY_QUERY, {
      page: discoveryPage,
      excludeMalIds: excludedMalIdsArr.slice(0, 800),
      genresIn: discoveryGenres.size > 0 ? [...discoveryGenres].slice(0, 4) : undefined,
      genresNotIn: discoveryGenresNotIn.length > 0 ? discoveryGenresNotIn : undefined,
      formats: discoveryFormats,
      minYearInt: constraints.minYear ? constraints.minYear * 10000 : undefined,
      maxYearInt: constraints.maxYear ? constraints.maxYear * 10000 + 1231 : undefined,
      maxEpisodes: constraints.maxEpisodes ? constraints.maxEpisodes + 1 : undefined,
      minScore: constraints.minScore ?? 70,
      sort: discoverySort,
    });

    // Stage 3: Live Google Search Grounding for nuanced/recent/niche web discovery
    let groundingSources: Array<{ title: string; uri: string }> = [];
    const webDiscoveryPromise =
      includeWebSearch || constraints.wantRecentSeasonal
        ? (async (): Promise<string[]> => {
            try {
              const webPrompt = [
                'Search the web (MyAnimeList, AniList, Reddit r/Animesuggest, anime recommendations) and list 10 acclaimed anime titles (official romaji or English titles) that accurately match this exact request:',
                effectivePromptForConstraints
                  ? `User request: "${effectivePromptForConstraints}"`
                  : `Mood: ${mood}`,
                constraints.referenceTitle
                  ? `Reference anime anchor: "${constraints.referenceTitle}" (find distinct series with similar tone/themes, NOT sequels or seasons of "${constraints.referenceTitle}").`
                  : '',
                constraints.includeGenres.length > 0
                  ? `Required genres/themes: ${constraints.includeGenres.join(', ')}`
                  : '',
                constraints.excludeTags.length > 0
                  ? `Avoid: ${constraints.excludeTags.join(', ')}`
                  : '',
                constraints.preferredFormat === 'MOVIE'
                  ? 'ONLY anime feature films (movies).'
                  : '',
                constraints.wantRecentSeasonal
                  ? 'Prioritize standout anime released in 2024, 2025, or 2026.'
                  : hasExplicitPrompt
                    ? 'Prioritize the strongest, most accurate matches to the user request above all else.'
                    : 'Prioritize critically acclaimed hidden gems or cult favorites.',
                'Return ONLY the anime titles separated by newlines, nothing else.',
              ]
                .filter(Boolean)
                .join('\n');

              const webRes = await generateWithTransientFallback(ai, webPrompt, {
                tools: [{ googleSearch: {} }],
              });

              const chunks =
                webRes.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
              groundingSources = chunks
                .map((c) => {
                  const uri = c?.web?.uri;
                  const title = c?.web?.title;
                  if (typeof uri === 'string' && /^https?:\/\//i.test(uri)) {
                    return { title: (title || uri).slice(0, 120), uri };
                  }
                  return null;
                })
                .filter((x): x is { title: string; uri: string } => Boolean(x))
                .slice(0, 5);

              return (webRes.text ?? '')
                .split('\n')
                .map((line) => line.replace(/^[\d.\-*•\s]+/, '').trim())
                .filter((line) => line.length >= 2 && line.length <= 90)
                .slice(0, 10);
            } catch {
              return [];
            }
          })()
        : Promise.resolve<string[]>([]);

    const [graphResults, referenceGraphResult, discoveryResult, webTitles] =
      await Promise.all([
        Promise.all(graphPromises),
        referenceGraphPromise,
        discoveryPromise,
        webDiscoveryPromise,
      ]);

    // Expand explicit "parecido com X" reference title neighbors with highest anchor weight
    let referenceMatchedTitle: string | undefined;
    const refMedia = referenceGraphResult?.Page?.media?.[0];
    if (refMedia) {
      referenceMatchedTitle =
        refMedia.title?.romaji?.trim() || refMedia.title?.english?.trim() || undefined;
      // Don't recommend the exact reference anime they asked for something *like*
      if (refMedia.id) franchiseBlockedIds.add(refMedia.id);
      if (refMedia.idMal) franchiseBlockedIds.add(refMedia.idMal);

      for (const rec of refMedia.recommendations?.nodes ?? []) {
        const vote = Number(rec?.rating) || 1;
        if (vote <= 0) continue;
        const mapped = mapAniListMediaToCandidate(
          rec?.mediaRecommendation,
          'reference',
          Math.min(14, Math.log2(vote + 1) + 5),
          referenceMatchedTitle
        );
        if (!mapped) continue;
        rawCandidateMap.set(mapped.anilistId, mapped);
      }
    }

    const promptGenreSetLower = new Set(
      constraints.includeGenres.map((g) => g.toLowerCase())
    );

    // Populate franchiseBlockedIds (ALWAYS) and Graph RAG candidates (suppressed when prompt/free_search dominates)
    for (const page of graphResults) {
      for (const media of page?.Page?.media ?? []) {
        if (media.id) franchiseBlockedIds.add(media.id);
        if (media.idMal) franchiseBlockedIds.add(media.idMal);

        for (const edge of media.relations?.edges ?? []) {
          if (
            edge?.node?.type === 'ANIME' &&
            edge.relationType &&
            BLOCKING_RELATION_TYPES.has(edge.relationType)
          ) {
            if (edge.node.id) franchiseBlockedIds.add(edge.node.id);
            if (edge.node.idMal) franchiseBlockedIds.add(edge.node.idMal);
          }
        }

        if (isFreeSearch) continue;

        const isSeed =
          (typeof media.idMal === 'number' && seedSet.has(media.idMal)) ||
          seedSet.size === 0;
        if (!isSeed) continue;

        const seedTitle =
          media.title?.romaji?.trim() || media.title?.english?.trim() || '';

        for (const rec of media.recommendations?.nodes ?? []) {
          const vote = Number(rec?.rating) || 1;
          if (vote <= 0) continue;
          const mapped = mapAniListMediaToCandidate(
            rec?.mediaRecommendation,
            'graph',
            Math.min(10, Math.log2(vote + 1) + 1),
            seedTitle
          );
          if (!mapped) continue;

          // If the user gave a specific prompt (e.g. "romance parecido com Hyouka"),
          // never let unrelated library DNA neighbors flood the candidate pool.
          if (shouldSuppressUnrelatedDnaSeeds) {
            const matchesExplicitGenre =
              promptGenreSetLower.size > 0 &&
              mapped.genres.some((g) => promptGenreSetLower.has(g.toLowerCase()));
            if (!matchesExplicitGenre) continue;
          }

          const existing = rawCandidateMap.get(mapped.anilistId);
          if (existing) {
            if (existing.source !== 'reference') {
              existing.graphVoteWeight += mapped.graphVoteWeight;
            }
            if (seedTitle && !existing.recommendedBySeeds.includes(seedTitle)) {
              existing.recommendedBySeeds.push(seedTitle);
            }
          } else {
            rawCandidateMap.set(mapped.anilistId, mapped);
          }
        }
      }
    }

    // Add Discovery candidates
    for (const media of discoveryResult?.Page?.media ?? []) {
      const mapped = mapAniListMediaToCandidate(media, 'discovery', 0);
      if (mapped && !rawCandidateMap.has(mapped.anilistId)) {
        rawCandidateMap.set(mapped.anilistId, mapped);
      }
    }

    // Resolve Web Grounding titles against AniList so they get real covers, IDs, and hard-exclusion checks
    if (webTitles.length > 0) {
      const resolvedWeb = await Promise.all(
        webTitles.slice(0, 8).map((title) =>
          fetchAniListGraphQL<{ Page?: { media?: AniListRawMedia[] } }>(
            SEARCH_BY_TITLE_QUERY,
            { search: title },
            5000
          )
        )
      );
      const webWeight = isQueryDriven ? 6 : 2.5;
      for (const result of resolvedWeb) {
        const first = result?.Page?.media?.[0];
        const mapped = mapAniListMediaToCandidate(first, 'web', webWeight);
        if (!mapped) continue;
        const existing = rawCandidateMap.get(mapped.anilistId);
        if (!existing) {
          rawCandidateMap.set(mapped.anilistId, mapped);
        } else if (existing.source !== 'reference') {
          existing.source = 'web';
          existing.graphVoteWeight = Math.max(existing.graphVoteWeight, webWeight);
        }
      }
    }

    // Stage 4: Deterministic Hard Exclusion + Negative Constraints + Hybrid Scoring
    let scoredPool = scoreAndFilterCandidates(
      [...rawCandidateMap.values()],
      exclusionIndex,
      franchiseBlockedIds,
      tasteProfile,
      constraints,
      sessionExcludedIds
    );

    // Wave-2 Automatic Resilience Fallback for large libraries or strict cooldown memory
    if (scoredPool.length < 14) {
      const wave2Pages = [discoveryPage + 1, discoveryPage + 2];
      const fallbackWaves = await Promise.all(
        wave2Pages.map((pg) =>
          fetchAniListGraphQL<{
            Page?: { media?: AniListRawMedia[] };
          }>(DISCOVERY_QUERY, {
            page: pg,
            excludeMalIds: excludedMalIdsArr.slice(0, 800),
            genresIn:
              constraints.includeGenres.length > 0
                ? constraints.includeGenres.slice(0, 2)
                : undefined,
            genresNotIn:
              discoveryGenresNotIn.length > 0 ? discoveryGenresNotIn : undefined,
            formats: discoveryFormats,
            minYearInt: constraints.minYear ? constraints.minYear * 10000 : undefined,
            maxYearInt: constraints.maxYear
              ? constraints.maxYear * 10000 + 1231
              : undefined,
            maxEpisodes: constraints.maxEpisodes
              ? constraints.maxEpisodes + 1
              : undefined,
            minScore: 65,
            sort: ['SCORE_DESC', 'FAVOURITES_DESC'],
          })
        )
      );
      for (const fallbackDiscovery of fallbackWaves) {
        for (const media of fallbackDiscovery?.Page?.media ?? []) {
          const mapped = mapAniListMediaToCandidate(media, 'discovery', 0);
          if (mapped && !rawCandidateMap.has(mapped.anilistId)) {
            rawCandidateMap.set(mapped.anilistId, mapped);
          }
        }
      }
      scoredPool = scoreAndFilterCandidates(
        [...rawCandidateMap.values()],
        exclusionIndex,
        franchiseBlockedIds,
        tasteProfile,
        constraints,
        sessionExcludedIds
      );
    }

    const allRawCount = rawCandidateMap.size;
    const topPool = selectDiverseTopCandidates(scoredPool, 34, 2);

    if (topPool.length === 0) {
      res.json({
        summary:
          locale === 'en'
            ? 'Every candidate matched your watched library or active filters. Try relaxing one quick filter or starting a fresh batch.'
            : locale === 'ja'
              ? '候補がすべて視聴済みまたは現在のフィルターに一致しました。条件を少し緩めてお試しください。'
              : 'Todos os candidatos encontrados já estavam na sua biblioteca ou bloqueados pelos filtros ativos. Tente flexibilizar um filtro rápido.',
        recommendations: [],
        diagnostics: {
          excludedLibraryCount: excludedTitlesArr.length,
          blockedFranchiseCount: franchiseBlockedIds.size,
          graphCandidatesScanned: allRawCount,
          unseenPoolSize: 0,
          referenceMatchedTitle,
        },
        groundingSources,
      });
      return;
    }

    const allowedMap = new Map(topPool.map((c) => [c.anilistId, c]));

    // Stage 5: Constrained Gemini Reranking & Spoiler-Free Personalized Explanation
    const responseLanguage =
      locale === 'en'
        ? 'English'
        : locale === 'ja'
          ? 'Japanese'
          : 'Brazilian Portuguese (pt-BR)';

    const compactCandidates = topPool.map((c) => ({
      anilistId: c.anilistId,
      title: c.title,
      year: c.seasonYear,
      format: c.format,
      episodes: c.episodes,
      score: c.averageScore,
      genres: c.genres,
      topTags: c.tags.slice(0, 6).map((t) => t.name),
      studios: c.studios,
      connectedSeeds: c.recommendedBySeeds.slice(0, 3),
      hybridScore: c.hybridScore,
      source: c.source,
      synopsis: c.synopsis.slice(0, 220),
    }));

    const systemInstruction = [
      curatorIdentityName
        ? `You are "${curatorIdentityName}", REPLAY's personalized anime curator speaking in ${responseLanguage}.`
        : `You are REPLAY's elite anime curator speaking in ${responseLanguage}.`,
      'CRITICAL RULES:',
      '1. You MUST ONLY select `anilistId` values that exist verbatim in the provided `candidates` JSON list for THIS turn. Every candidate in that list is already verified unseen and franchise-free.',
      '2. PROMPT & REFINEMENT PRIORITY: Whenever `refinementInstruction` is present, obey that follow-up refinement strictly (e.g. shorter episodes, darker tone, films only, closer to pick #1) while keeping continuity with the prior turn. Whenever `userRequest` contains a specific prompt or `mood === "free_search"`, faithfully matching that explicit request and `referenceMatchedTitle` takes STRICT PRIORITY over the user\'s general library DNA.',
      '3. Pick between 6 and 7 diverse, high-conviction recommendations ordered from strongest #1 spotlight match downward. Avoid picking multiple titles with the exact same plot formula.',
      '4. NEVER spoil plot twists or late-episode reveals if avoidSpoilers is true.',
      '5. For each pick, write a sharp editorial `headline` (3-7 words) and concrete `whyItFits` explaining WHY it matches their exact request, refinement, reference anchor, DNA, studios, or pacing — zero generic hype.',
      '6. Write a concise 1-2 sentence curator summary acknowledging their request (or follow-up refinement), active filters, and taste nuances.',
    ].join('\n');

    const priorTurnContext = activeSession
      ? {
          turnNumber: activeSession.turnCount + 1,
          priorPrompt: activeSession.lastPrompt,
          priorSummary: activeSession.lastSummary,
          priorPickedTitles:
            previousCardTitles.length > 0
              ? previousCardTitles
              : activeSession.lastPickedTitles,
        }
      : previousCardTitles.length > 0 && refinementInstruction
        ? {
            turnNumber: 2,
            priorPrompt: prompt,
            priorPickedTitles: previousCardTitles,
          }
        : undefined;

    const promptPayload = JSON.stringify({
      userRequest: prompt || `Curated mood: ${mood}`,
      ...(refinementInstruction ? { refinementInstruction } : {}),
      ...(priorTurnContext ? { conversationContext: priorTurnContext } : {}),
      mood,
      quickFilters,
      referenceMatchedTitle,
      constraints,
      tasteProfile: {
        topFavorites: tasteProfile.enduringDna?.topFavorites?.slice(0, 12),
        weightedGenres: tasteProfile.enduringDna?.weightedGenres?.slice(0, 6),
        recurringStudios: tasteProfile.enduringDna?.recurringStudios?.slice(0, 6),
        onboardingVibes: tasteProfile.enduringDna?.onboardingVibes,
        pacingPreference: tasteProfile.enduringDna?.pacingPreference,
        avoidSpoilers: tasteProfile.enduringDna?.avoidSpoilers ?? true,
        currentMomentum: tasteProfile.currentMomentum?.slice(0, 6),
        negativePreferences: tasteProfile.negativePreferences,
      },
      candidates: compactCandidates,
    });

    const interactionInput = refinementInstruction
      ? `Follow-up refinement from user: "${refinementInstruction}"\nSelect and rank the best unseen anime recommendations strictly from this verified candidate pool:\n${promptPayload}`
      : `Select and rank the best unseen anime recommendations from the verified candidate pool:\n${promptPayload}`;

    const statelessFallbackInput = activeSession
      ? `Continuation of prior curation (previous picks: ${activeSession.lastPickedTitles.join(', ')}; previous summary: ${activeSession.lastSummary}).\n${interactionInput}`
      : interactionInput;

    try {
      const aiInteraction = await runCuratorInteraction(ai, {
        input: interactionInput,
        systemInstruction,
        previousInteractionId: activeSession?.interactionId,
        statelessFallbackInput,
      });

      const parsed = parseGeminiJsonPayload<{
        summary?: string;
        picks?: AiRecommendationPick[];
      }>(aiInteraction.text, { summary: '', picks: [] });

      // Stage 6: Final Deterministic Zero-Repeat Verification Pass
      const verified = verifyZeroRepeatRecommendations(
        parsed.picks ?? [],
        allowedMap,
        exclusionIndex,
        franchiseBlockedIds,
        sessionExcludedIds
      );

      const cleanSummary = (parsed.summary ?? '').trim().slice(0, 360);
      let nextSessionRecord: CuratorSessionRecord | null = null;
      if (aiInteraction.interactionId) {
        nextSessionRecord = globalCuratorSessions.save({
          sessionId: activeSession?.sessionId,
          interactionId: aiInteraction.interactionId,
          clientKey,
          lastPrompt: effectivePromptForConstraints || mood,
          lastSummary: cleanSummary,
          lastPickedTitles: verified.map((c) => c.title),
        });
      }

      res.json({
        summary: cleanSummary,
        recommendations: verified,
        curatorSessionId: nextSessionRecord?.sessionId ?? null,
        conversationTurn: nextSessionRecord?.turnCount ?? 1,
        statefulMemoryUsed: aiInteraction.statefulMemoryUsed,
        diagnostics: {
          excludedLibraryCount: excludedTitlesArr.length,
          blockedFranchiseCount: franchiseBlockedIds.size,
          graphCandidatesScanned: allRawCount,
          unseenPoolSize: topPool.length,
          referenceMatchedTitle,
        },
        groundingSources,
      });
    } catch (error) {
      const mapped = classifyGeminiError(error, locale);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });
}

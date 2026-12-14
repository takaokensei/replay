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

const ANILIST_GRAPHQL_URL = 'https://graphql.anilist.co';
const SUBTITLE_TARGET_LANGS = new Set(['pt-BR', 'en', 'ja']);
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
    return await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents,
      config,
    });
  }
}

function classifyGeminiError(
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
  source: 'graph' | 'discovery' | 'web',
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
  // =========================================================================
  // 1. REAL-TIME SIMULTANEOUS SUBTITLE TRANSLATION (Sliding-Window Context)
  // =========================================================================
  app.post('/api/subtitles/translate', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'Serviço de tradução simultânea indisponível no servidor (configure GEMINI_API_KEY em Settings > Secrets).',
      });
      return;
    }

    const body = req.body as {
      targetLang?: unknown;
      sourceLang?: unknown;
      animeTitle?: unknown;
      previousContext?: unknown;
      cues?: unknown;
    };

    const targetLang =
      typeof body.targetLang === 'string' && SUBTITLE_TARGET_LANGS.has(body.targetLang)
        ? body.targetLang
        : null;
    if (!targetLang) {
      res.status(400).json({ error: 'Idioma de destino inválido para tradução de legendas.' });
      return;
    }

    if (!Array.isArray(body.cues) || body.cues.length === 0 || body.cues.length > 30) {
      res.status(400).json({ error: 'Lote de legendas deve conter entre 1 e 30 linhas.' });
      return;
    }

    const sanitizedCues: Array<{ index: number; text: string }> = [];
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
      const text = (raw as { text: string }).text.trim().slice(0, 500);
      if (text) {
        sanitizedCues.push({ index: (raw as { index: number }).index, text });
      }
    }

    if (sanitizedCues.length === 0) {
      res.status(400).json({ error: 'Nenhuma linha válida de legenda enviada.' });
      return;
    }

    const animeTitle =
      typeof body.animeTitle === 'string' ? body.animeTitle.trim().slice(0, 140) : '';
    const sourceLang =
      typeof body.sourceLang === 'string' ? body.sourceLang.trim().slice(0, 32) : 'auto';
    const previousContext = Array.isArray(body.previousContext)
      ? body.previousContext
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          .slice(0, 6)
          .map((x) => x.trim().slice(0, 240))
      : [];

    const targetLangName =
      targetLang === 'pt-BR'
        ? 'natural Brazilian Portuguese (pt-BR)'
        : targetLang === 'ja'
          ? 'natural Japanese'
          : 'natural English';

    const systemInstruction = [
      `You are an elite anime subtitle translator translating captions into ${targetLangName}.`,
      'Rules:',
      '- Preserve the exact cue index for every line.',
      '- Keep lines concise and natural for on-screen subtitle reading speed.',
      '- Use the preceding dialogue context to keep character pronouns, grammatical gender, tone, and honorifics consistent.',
      '- Preserve line breaks (\\n) when two speakers appear in one cue.',
      '- Never add translator notes, commentary, or extra explanations.',
    ].join('\n');

    const userPayload = JSON.stringify({
      animeTitle: animeTitle || undefined,
      sourceLang,
      targetLang,
      previousContext,
      cues: sanitizedCues,
    });

    try {
      const response = await generateWithTransientFallback(
        ai,
        `Translate the following anime subtitle cues:\n${userPayload}`,
        {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              translations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    index: { type: Type.INTEGER },
                    text: { type: Type.STRING },
                  },
                  required: ['index', 'text'],
                },
              },
            },
            required: ['translations'],
          },
        }
      );

      const rawJson = (response.text ?? '').trim();
      const parsed = JSON.parse(rawJson) as {
        translations?: Array<{ index?: number; text?: string }>;
      };

      const allowedIndices = new Set(sanitizedCues.map((c) => c.index));
      const translations: Array<{ index: number; text: string }> = [];
      for (const item of parsed.translations ?? []) {
        if (
          typeof item?.index === 'number' &&
          allowedIndices.has(item.index) &&
          typeof item?.text === 'string' &&
          item.text.trim()
        ) {
          translations.push({
            index: item.index,
            text: item.text.trim().slice(0, 600),
          });
        }
      }

      res.json({ targetLang, translations });
    } catch (error) {
      const mapped = classifyGeminiError(error, targetLang as 'pt-BR' | 'en' | 'ja');
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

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

    const body = req.body as {
      prompt?: unknown;
      mood?: unknown;
      quickFilters?: unknown;
      locale?: unknown;
      includeWebSearch?: unknown;
      excludedMalIds?: unknown;
      excludedAnilistIds?: unknown;
      sessionExcludedAnilistIds?: unknown;
      excludedTitles?: unknown;
      seedMalIds?: unknown;
      tasteProfile?: unknown;
    };

    const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 500) : '';
    const mood: RecommendationMoodId =
      body.mood === 'dna_hidden_gems' ||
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
    const sessionExcludedIds = new Set<number>(
      Array.isArray(body.sessionExcludedAnilistIds)
        ? body.sessionExcludedAnilistIds
            .filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0)
            .slice(0, 200)
        : []
    );
    const excludedTitlesArr = Array.isArray(body.excludedTitles)
      ? body.excludedTitles
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          .slice(0, 2500)
      : [];
    const seedMalIdsArr = Array.isArray(body.seedMalIds)
      ? body.seedMalIds
          .filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0)
          .slice(0, 20)
      : [];

    const tasteProfile = (body.tasteProfile && typeof body.tasteProfile === 'object'
      ? body.tasteProfile
      : {
          totalAnimeInLibrary: excludedTitlesArr.length,
          watchedCount: excludedTitlesArr.length,
          enduringDna: {
            topFavorites: [],
            weightedGenres: [],
            recurringStudios: [],
            onboardingVibes: [],
            pacingPreference: 'any',
            avoidSpoilers: true,
          },
          currentMomentum: [],
          negativePreferences: {
            droppedTitles: [],
            dislikedGenres: [],
            blockedTagsFromFeedback: [],
          },
        }) as HierarchicalTasteProfile;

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

    const constraints = parseNegativeConstraintsFromPrompt(prompt, mood, quickFilters);

    // Stage 1 + 2: Franchise Relation Blocking (up to 105 MAL IDs) + Graph RAG
    // from top favorites + current watching momentum + explicit reference title
    const franchiseBlockedIds = new Set<number>();
    const rawCandidateMap = new Map<number, AnimeCandidate>();

    const momentumMalIds = (tasteProfile.currentMomentum ?? [])
      .map((item) => item.malId)
      .filter((id): id is number => typeof id === 'number' && id > 0)
      .slice(0, 6);

    const combinedForGraph = [
      ...new Set([...seedMalIdsArr, ...momentumMalIds, ...excludedMalIdsArr.slice(0, 105)]),
    ].slice(0, 105);

    const graphBatches: number[][] = [];
    for (let i = 0; i < combinedForGraph.length; i += 35) {
      graphBatches.push(combinedForGraph.slice(i, i + 35));
    }

    const seedSet = new Set([...seedMalIdsArr.slice(0, 14), ...momentumMalIds]);

    // Build discovery genres prioritizing explicit prompt intent first, then DNA
    const discoveryGenres = new Set<string>();
    if (constraints.includeGenres.length > 0) {
      constraints.includeGenres.forEach((g) => discoveryGenres.add(g));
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
        ...(tasteProfile.negativePreferences?.dislikedGenres ?? [])
          .map((g) => PT_TO_ANILIST_GENRE[g] ?? g)
          .filter((g) => Boolean(g) && !discoveryGenres.has(g)),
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

    const discoveryPage = sessionExcludedIds.size > 0 ? Math.min(4, 1 + Math.floor(sessionExcludedIds.size / 6)) : 1;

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

    // Optional Stage 3: Live Google Search Grounding for recent/niche web discovery
    let groundingSources: Array<{ title: string; uri: string }> = [];
    const webDiscoveryPromise =
      includeWebSearch || constraints.wantRecentSeasonal
        ? (async (): Promise<string[]> => {
            try {
              const webPrompt = [
                'Find 8 acclaimed anime titles (official romaji or English titles) matching this request:',
                prompt || `Mood: ${mood}`,
                constraints.includeGenres.length > 0
                  ? `Genres: ${constraints.includeGenres.join(', ')}`
                  : '',
                constraints.excludeTags.length > 0
                  ? `Avoid: ${constraints.excludeTags.join(', ')}`
                  : '',
                constraints.preferredFormat === 'MOVIE'
                  ? 'ONLY anime feature films (movies).'
                  : '',
                constraints.wantRecentSeasonal
                  ? 'Prioritize standout anime released in 2024, 2025, or 2026.'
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
                .slice(0, 8);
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

    // Expand explicit "parecido com X" reference title neighbors with strong relevance weight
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
          'graph',
          Math.min(14, Math.log2(vote + 1) + 4.5),
          referenceMatchedTitle
        );
        if (!mapped) continue;
        rawCandidateMap.set(mapped.anilistId, mapped);
      }
    }

    // Populate franchiseBlockedIds and Graph RAG candidates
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
          const existing = rawCandidateMap.get(mapped.anilistId);
          if (existing) {
            existing.graphVoteWeight += mapped.graphVoteWeight;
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
        webTitles.slice(0, 6).map((title) =>
          fetchAniListGraphQL<{ Page?: { media?: AniListRawMedia[] } }>(
            SEARCH_BY_TITLE_QUERY,
            { search: title },
            5000
          )
        )
      );
      for (const result of resolvedWeb) {
        const first = result?.Page?.media?.[0];
        const mapped = mapAniListMediaToCandidate(first, 'web', 2.5);
        if (mapped && !rawCandidateMap.has(mapped.anilistId)) {
          rawCandidateMap.set(mapped.anilistId, mapped);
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

    // Wave-2 Automatic Resilience Fallback for large libraries or strict filter combos
    if (scoredPool.length < 14) {
      const fallbackDiscovery = await fetchAniListGraphQL<{
        Page?: { media?: AniListRawMedia[] };
      }>(DISCOVERY_QUERY, {
        page: discoveryPage + 1,
        excludeMalIds: excludedMalIdsArr.slice(0, 800),
        genresIn: constraints.includeGenres.length > 0 ? constraints.includeGenres.slice(0, 2) : undefined,
        genresNotIn: discoveryGenresNotIn.length > 0 ? discoveryGenresNotIn : undefined,
        formats: discoveryFormats,
        minYearInt: constraints.minYear ? constraints.minYear * 10000 : undefined,
        maxYearInt: constraints.maxYear ? constraints.maxYear * 10000 + 1231 : undefined,
        maxEpisodes: constraints.maxEpisodes ? constraints.maxEpisodes + 1 : undefined,
        minScore: 66,
        sort: ['SCORE_DESC', 'FAVOURITES_DESC'],
      });
      for (const media of fallbackDiscovery?.Page?.media ?? []) {
        const mapped = mapAniListMediaToCandidate(media, 'discovery', 0);
        if (mapped && !rawCandidateMap.has(mapped.anilistId)) {
          rawCandidateMap.set(mapped.anilistId, mapped);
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
      `You are REPLAY's elite anime curator speaking in ${responseLanguage}.`,
      'CRITICAL RULES:',
      '1. You MUST ONLY select `anilistId` values that exist verbatim in the provided `candidates` JSON list. Every candidate in that list is already verified unseen and franchise-free.',
      '2. Pick between 6 and 7 diverse, high-conviction recommendations ordered from strongest #1 spotlight match downward. Avoid picking multiple titles with the exact same plot formula.',
      '3. NEVER spoil plot twists or late-episode reveals if avoidSpoilers is true.',
      '4. For each pick, write a sharp editorial `headline` (3-7 words) and concrete `whyItFits` explaining WHY it matches their exact DNA, studios, pacing, or request — zero generic hype.',
      '5. Write a concise 1-2 sentence curator summary acknowledging their request, active filters, and taste nuances.',
    ].join('\n');

    const promptPayload = JSON.stringify({
      userRequest: prompt || `Curated mood: ${mood}`,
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

    try {
      const aiResponse = await generateWithTransientFallback(
        ai,
        `Select and rank the best unseen anime recommendations from the verified candidate pool:\n${promptPayload}`,
        {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              picks: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    anilistId: { type: Type.INTEGER },
                    matchScore: { type: Type.INTEGER },
                    headline: { type: Type.STRING },
                    whyItFits: { type: Type.STRING },
                    connectedTo: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                    vibeTags: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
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
          },
        }
      );

      const parsed = JSON.parse((aiResponse.text ?? '{}').trim()) as {
        summary?: string;
        picks?: AiRecommendationPick[];
      };

      // Stage 6: Final Deterministic Zero-Repeat Verification Pass
      const verified = verifyZeroRepeatRecommendations(
        parsed.picks ?? [],
        allowedMap,
        exclusionIndex,
        franchiseBlockedIds,
        sessionExcludedIds
      );

      res.json({
        summary: (parsed.summary ?? '').trim().slice(0, 360),
        recommendations: verified,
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

import 'dotenv/config';
import { spawn, type ChildProcess } from 'child_process';
import { randomBytes } from 'crypto';
import { Readable } from 'stream';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import { getOrCreateUser } from './src/db/users.ts';
import {
  createGameForUser,
  createGamesBulkForUser,
  deleteGameForUser,
  listGamesForUser,
  updateGameForUser,
} from './src/db/games.ts';
import {
  ANIME_GENRES,
  buildSteamHeroUrl,
  buildSteamLibraryCoverUrl,
  GAME_STATUS_LIST,
  GENRES,
  isSafeCoverUrl,
  normalizeCharacterNameKey,
  parseMalDateYear,
  sanitizeAchievements,
  sanitizeGoals,
  sanitizeSessions,
  sortAnimeCharactersByMalFavorites,
  validateGameInput,
  type AnimeCatalogSearchResult,
  type AnimeDetailsPayload,
  type CatalogGameDetails,
  type CatalogSearchResult,
  type GameAchievement,
  type GameFormInput,
  type GameStatus,
} from './src/lib/games-logic.ts';
import { buildReplayExportPayload } from './src/lib/import-export.ts';
import { parseAllowedCorsOrigins } from './src/lib/api.ts';
import {
  resolvePlayableVideoMimeType,
  sanitizeSeekStartSeconds,
} from './src/lib/player-utils.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

const ALLOWED_CORS_ORIGINS = parseAllowedCorsOrigins(
  process.env.ALLOWED_CORS_ORIGINS,
  process.env.APP_URL
);

app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && ALLOWED_CORS_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader(
      'Access-Control-Allow-Methods',
      'GET, POST, PATCH, DELETE, OPTIONS'
    );
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization'
    );
    res.setHeader('Access-Control-Max-Age', '86400');
  }

  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }

  next();
});

app.use(express.json({ limit: '4mb' }));

const catalogSearchCache = new Map<
  string,
  { expiresAt: number; results: CatalogSearchResult[] }
>();

const catalogDetailsCache = new Map<
  number,
  { expiresAt: number; details: CatalogGameDetails }
>();

const animeSearchCache = new Map<
  string,
  { expiresAt: number; results: AnimeCatalogSearchResult[] }
>();

const animeDetailsCache = new Map<
  number,
  { expiresAt: number; details: AnimeDetailsPayload }
>();

const USERNAME_PATTERN = /^[a-zA-Z0-9_-]{1,50}$/;

function mapAnimeGenreToLibrary(rawGenres: string[]): string {
  const joined = rawGenres.join(' ').toLowerCase();
  if (joined.includes('sci-fi') || joined.includes('science fiction'))
    return 'Ficção Científica';
  if (joined.includes('fantasy')) return 'Fantasia';
  if (joined.includes('drama')) return 'Drama';
  if (joined.includes('slice of life')) return 'Slice of Life';
  if (joined.includes('mystery') || joined.includes('suspense') || joined.includes('thriller'))
    return 'Mistério';
  if (joined.includes('comedy')) return 'Comédia';
  if (joined.includes('adventure')) return 'Aventura';
  if (joined.includes('action')) return 'Ação';
  return ANIME_GENRES[0];
}

function mapMalStatusToLibrary(code: number): GameStatus {
  switch (code) {
    case 1:
      return 'playing';
    case 2:
      return 'completed';
    case 3:
      return 'paused';
    case 4:
      return 'dropped';
    case 6:
    default:
      return 'wishlist';
  }
}

function mapAniListStatusToLibrary(status?: string): GameStatus {
  switch ((status || '').toUpperCase()) {
    case 'CURRENT':
    case 'REPEATING':
      return 'playing';
    case 'COMPLETED':
      return 'completed';
    case 'PAUSED':
      return 'paused';
    case 'DROPPED':
      return 'dropped';
    case 'PLANNING':
    default:
      return 'wishlist';
  }
}

function normalizeTenraiAnime(raw: Record<string, unknown>): AnimeCatalogSearchResult | null {
  const malId = Number(raw.mal_id);
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  if (!Number.isInteger(malId) || malId <= 0 || !title) return null;

  const images = raw.images as
    | { jpg?: { large_image_url?: string; image_url?: string } }
    | undefined;
  const rawCover =
    images?.jpg?.large_image_url || images?.jpg?.image_url || '';
  const coverUrl =
    typeof rawCover === 'string' && rawCover.startsWith('https://')
      ? rawCover
      : '';
  if (!coverUrl) return null;

  const studios = Array.isArray(raw.studios)
    ? (raw.studios as Array<{ name?: string }>)
        .map((s) => (typeof s?.name === 'string' ? s.name.trim() : ''))
        .filter(Boolean)
    : [];
  const genres = Array.isArray(raw.genres)
    ? (raw.genres as Array<{ name?: string }>)
        .map((g) => (typeof g?.name === 'string' ? g.name.trim() : ''))
        .filter(Boolean)
    : [];

  const airedProp = raw.aired as
    | { prop?: { from?: { year?: number } }; from?: string }
    | undefined;
  const yearCandidate =
    typeof raw.year === 'number' && raw.year >= 1970 && raw.year <= 2032
      ? raw.year
      : typeof airedProp?.prop?.from?.year === 'number' &&
          airedProp.prop.from.year >= 1970 &&
          airedProp.prop.from.year <= 2032
        ? airedProp.prop.from.year
        : new Date().getFullYear();

  const episodes =
    typeof raw.episodes === 'number' && Number.isInteger(raw.episodes) && raw.episodes > 0
      ? raw.episodes
      : null;

  const score =
    typeof raw.score === 'number' && Number.isFinite(raw.score)
      ? Math.round(raw.score * 10) / 10
      : null;

  return {
    malId,
    title: title.slice(0, 120),
    titleJapanese:
      typeof raw.title_japanese === 'string' ? raw.title_japanese.trim() : null,
    coverUrl,
    thumbnailUrl:
      typeof images?.jpg?.image_url === 'string' &&
      images.jpg.image_url.startsWith('https://')
        ? images.jpg.image_url
        : coverUrl,
    studio: studios[0] || 'Anime Studio',
    genre: mapAnimeGenreToLibrary(genres),
    releaseYear: yearCandidate,
    totalEpisodes: episodes,
    score,
    summary: cleanHtmlEntities(
      typeof raw.synopsis === 'string' ? raw.synopsis : ''
    ).slice(0, 260),
    malUrl: `https://myanimelist.net/anime/${malId}`,
  };
}

function mapSteamGenreToPt(rawGenres: Array<{ description?: string }>): string {
  const joined = rawGenres
    .map((g) => (g.description || '').toLowerCase())
    .join(' ');
  if (joined.includes('rpg')) return 'RPG';
  if (joined.includes('estratégia') || joined.includes('strategy'))
    return 'Estratégia';
  if (joined.includes('aventura') || joined.includes('adventure'))
    return 'Aventura';
  if (joined.includes('ação') || joined.includes('action')) return 'Ação';
  if (joined.includes('indie')) return 'Indie';
  return GENRES[0];
}

function parseSteamReleaseYear(dateStr?: string): number {
  if (!dateStr) return new Date().getFullYear();
  const match = dateStr.match(/\b(19[7-9]\d|20[0-3]\d)\b/);
  return match ? Number(match[1]) : new Date().getFullYear();
}

function cleanHtmlEntities(raw: string): string {
  return raw
    .replace(/<[^>]*>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .trim();
}

function parseSteamProfileIdentifier(
  rawInput: string
): { kind: 'steamid64' | 'vanity'; value: string } | null {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > 160) return null;

  const profileUrlMatch = trimmed.match(
    /^https?:\/\/(?:www\.)?steamcommunity\.com\/profiles\/(\d{17})\/?/i
  );
  if (profileUrlMatch) {
    return { kind: 'steamid64', value: profileUrlMatch[1] };
  }

  const vanityUrlMatch = trimmed.match(
    /^https?:\/\/(?:www\.)?steamcommunity\.com\/id\/([a-zA-Z0-9_-]{2,40})\/?/i
  );
  if (vanityUrlMatch) {
    return { kind: 'vanity', value: vanityUrlMatch[1] };
  }

  if (/^\d{17}$/.test(trimmed)) {
    return { kind: 'steamid64', value: trimmed };
  }

  if (/^[a-zA-Z0-9_-]{2,40}$/.test(trimmed)) {
    return { kind: 'vanity', value: trimmed };
  }

  return null;
}

function sanitizeIncomingGameBody(
  body: Record<string, unknown>
): { input?: GameFormInput; error?: string; fieldErrors?: Record<string, string> } {
  const statusCandidate = String(body.status ?? 'wishlist') as GameStatus;
  if (!GAME_STATUS_LIST.includes(statusCandidate)) {
    return { error: 'Status de jogo inválido.' };
  }

  const mediaType =
    body.mediaType === 'anime' ? ('anime' as const) : ('game' as const);
  const episodesWatched =
    body.episodesWatched !== undefined && Number.isFinite(Number(body.episodesWatched))
      ? Math.max(0, Math.min(99999, Math.round(Number(body.episodesWatched))))
      : 0;
  const totalEpisodesNum = Number(body.totalEpisodes);
  const totalEpisodes =
    body.totalEpisodes !== null &&
    body.totalEpisodes !== undefined &&
    body.totalEpisodes !== '' &&
    Number.isFinite(totalEpisodesNum) &&
    totalEpisodesNum > 0
      ? Math.min(99999, Math.round(totalEpisodesNum))
      : null;
  const externalId =
    typeof body.externalId === 'string' && body.externalId.trim()
      ? body.externalId.trim().slice(0, 80)
      : null;

  const input: GameFormInput = {
    title: String(body.title ?? ''),
    developer: String(body.developer ?? ''),
    platform: String(body.platform ?? ''),
    genre: String(body.genre ?? ''),
    releaseYear: Number(body.releaseYear),
    status: statusCandidate,
    rating:
      body.rating === null || body.rating === undefined || body.rating === ''
        ? null
        : Number(body.rating),
    hoursPlayed: Number(body.hoursPlayed ?? 0),
    isFavorite: Boolean(body.isFavorite),
    coverUrl:
      body.coverUrl === null || body.coverUrl === undefined || body.coverUrl === ''
        ? null
        : String(body.coverUrl),
    accentTone: body.accentTone ? String(body.accentTone) : 'slate',
    summary: String(body.summary ?? ''),
    notes: String(body.notes ?? ''),
    sessions: sanitizeSessions(body.sessions ?? []),
    goals: sanitizeGoals(body.goals ?? []),
    achievements: sanitizeAchievements(body.achievements ?? []),
    mediaType,
    episodesWatched,
    totalEpisodes,
    externalId,
  };

  const errors = validateGameInput(input);
  if (Object.keys(errors).length > 0) {
    return { error: 'Dados inválidos.', fieldErrors: errors as Record<string, string> };
  }
  return { input };
}

async function resolveDbUser(req: AuthRequest) {
  if (!req.user?.uid) {
    throw new Error('Usuário não autenticado.');
  }
  const email = req.user.email || `${req.user.uid}@replay.local`;
  return getOrCreateUser(req.user.uid, email, req.user.name ?? null);
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/catalog/search', async (req, res) => {
  try {
    const rawQuery = String(req.query.q ?? '').trim();
    if (rawQuery.length < 2 || rawQuery.length > 80) {
      res.json({ results: [] });
      return;
    }

    const cacheKey = rawQuery.toLowerCase();
    const cached = catalogSearchCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json({ results: cached.results });
      return;
    }

    const url = new URL('https://store.steampowered.com/api/storesearch/');
    url.searchParams.set('term', rawQuery);
    url.searchParams.set('l', 'brazilian');
    url.searchParams.set('cc', 'BR');

    const response = await fetch(url.toString(), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(6000),
    });

    if (!response.ok) {
      res.status(502).json({ error: 'Catálogo indisponível no momento.' });
      return;
    }

    const data = (await response.json()) as {
      items?: Array<{ id?: number; name?: string; tiny_image?: string }>;
    };

    const results: CatalogSearchResult[] = (data.items ?? [])
      .filter(
        (item): item is { id: number; name: string; tiny_image?: string } =>
          typeof item.id === 'number' &&
          Number.isInteger(item.id) &&
          item.id > 0 &&
          typeof item.name === 'string' &&
          item.name.trim().length > 0
      )
      .slice(0, 8)
      .map((item) => ({
        appId: item.id,
        title: item.name.trim(),
        coverUrl: buildSteamLibraryCoverUrl(item.id),
        fallbackCoverUrl: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${item.id}/header.jpg`,
        thumbnailUrl:
          typeof item.tiny_image === 'string' &&
          item.tiny_image.startsWith('https://')
            ? item.tiny_image
            : `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${item.id}/header.jpg`,
      }));

    catalogSearchCache.set(cacheKey, {
      expiresAt: Date.now() + 5 * 60_000,
      results,
    });

    res.json({ results });
  } catch (error) {
    console.error('GET /api/catalog/search error:', error);
    res.status(500).json({ error: 'Não foi possível buscar no catálogo.' });
  }
});

app.get('/api/catalog/details/:appId', async (req, res) => {
  try {
    const appId = Number(req.params.appId);
    if (!Number.isInteger(appId) || appId <= 0) {
      res.status(400).json({ error: 'Identificador do jogo inválido.' });
      return;
    }

    const cached = catalogDetailsCache.get(appId);
    if (cached && cached.expiresAt > Date.now()) {
      res.json({ details: cached.details });
      return;
    }

    const url = new URL('https://store.steampowered.com/api/appdetails');
    url.searchParams.set('appids', String(appId));
    url.searchParams.set('l', 'brazilian');

    const response = await fetch(url.toString(), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(7000),
    });

    if (!response.ok) {
      res.status(502).json({ error: 'Detalhes indisponíveis no momento.' });
      return;
    }

    const json = (await response.json()) as Record<
      string,
      {
        success?: boolean;
        data?: {
          name?: string;
          developers?: string[];
          publishers?: string[];
          genres?: Array<{ description?: string }>;
          categories?: Array<{ description?: string }>;
          release_date?: { date?: string };
          short_description?: string;
          background_raw?: string;
          background?: string;
          metacritic?: { score?: number };
          achievements?: { total?: number };
          screenshots?: Array<{
            id?: number;
            path_thumbnail?: string;
            path_full?: string;
          }>;
        };
      }
    >;

    const entry = json[String(appId)];
    if (!entry?.success || !entry.data) {
      res.status(404).json({ error: 'Jogo não encontrado no catálogo.' });
      return;
    }

    const d = entry.data;
    const screenshots = (d.screenshots ?? [])
      .filter(
        (s): s is { id: number; path_thumbnail: string; path_full: string } =>
          typeof s.path_thumbnail === 'string' &&
          s.path_thumbnail.startsWith('https://') &&
          typeof s.path_full === 'string' &&
          s.path_full.startsWith('https://')
      )
      .slice(0, 6)
      .map((s, idx) => ({
        id: typeof s.id === 'number' ? s.id : idx,
        thumbnail: s.path_thumbnail,
        full: s.path_full,
      }));

    const rawBg = d.background_raw || d.background || null;
    const backgroundUrl =
      typeof rawBg === 'string' && rawBg.startsWith('https://') ? rawBg : null;

    const details: CatalogGameDetails = {
      appId,
      title: d.name?.trim() || '',
      developer: d.developers?.[0]?.trim() || 'Desenvolvedora desconhecida',
      publishers: (d.publishers ?? [])
        .map((p) => p.trim())
        .filter(Boolean)
        .slice(0, 2),
      genre: mapSteamGenreToPt(d.genres ?? []),
      releaseYear: parseSteamReleaseYear(d.release_date?.date),
      releaseDate: d.release_date?.date?.trim() || '',
      summary: cleanHtmlEntities(d.short_description || '').slice(0, 240),
      coverUrl: buildSteamLibraryCoverUrl(appId),
      heroUrl: buildSteamHeroUrl(appId),
      backgroundUrl,
      screenshots,
      categories: (d.categories ?? [])
        .map((c) => c.description?.trim() || '')
        .filter(Boolean)
        .slice(0, 4),
      metacriticScore:
        typeof d.metacritic?.score === 'number' ? d.metacritic.score : null,
      achievementsTotal:
        typeof d.achievements?.total === 'number' ? d.achievements.total : null,
      storeUrl: `https://store.steampowered.com/app/${appId}`,
    };

    catalogDetailsCache.set(appId, {
      expiresAt: Date.now() + 15 * 60_000,
      details,
    });

    res.json({ details });
  } catch (error) {
    console.error('GET /api/catalog/details error:', error);
    res.status(500).json({ error: 'Não foi possível carregar os detalhes.' });
  }
});

// ============================================================================
// Anime Catalog & Account Imports (Tenrai API -> MyAnimeList + AniList GraphQL)
// ============================================================================

app.get('/api/anime/search', async (req, res) => {
  try {
    const rawQuery = String(req.query.q ?? '').trim();
    if (rawQuery.length < 2 || rawQuery.length > 100) {
      res.json({ results: [] });
      return;
    }

    const cacheKey = rawQuery.toLowerCase();
    const cached = animeSearchCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json({ results: cached.results });
      return;
    }

    const tenraiKey = process.env.TENRAI_SERVER_KEY?.trim();
    const tenraiHeaders: Record<string, string> = { Accept: 'application/json' };
    if (tenraiKey) {
      tenraiHeaders['X-Server-Key'] = tenraiKey;
    }

    const tenraiUrl = new URL('https://api.tenrai.org/v1/anime');
    tenraiUrl.searchParams.set('q', rawQuery);
    tenraiUrl.searchParams.set('limit', '8');
    tenraiUrl.searchParams.set('sfw', 'true');

    let payload: { data?: Array<Record<string, unknown>> } | null = null;
    try {
      const response = await fetch(tenraiUrl.toString(), {
        headers: tenraiHeaders,
        signal: AbortSignal.timeout(6500),
      });
      if (response.ok) {
        payload = (await response.json()) as {
          data?: Array<Record<string, unknown>>;
        };
      }
    } catch {
      // Fallback to Jikan v4 below
    }

    if (!payload) {
      const jikanUrl = new URL('https://api.jikan.moe/v4/anime');
      jikanUrl.searchParams.set('q', rawQuery);
      jikanUrl.searchParams.set('limit', '8');
      jikanUrl.searchParams.set('sfw', 'true');
      const jikanRes = await fetch(jikanUrl.toString(), {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(6500),
      });
      if (!jikanRes.ok) {
        res.status(502).json({ error: 'Catálogo de animes indisponível no momento.' });
        return;
      }
      payload = (await jikanRes.json()) as {
        data?: Array<Record<string, unknown>>;
      };
    }

    const results = (payload.data ?? [])
      .map(normalizeTenraiAnime)
      .filter((item): item is AnimeCatalogSearchResult => item !== null)
      .slice(0, 8);

    animeSearchCache.set(cacheKey, {
      expiresAt: Date.now() + 5 * 60_000,
      results,
    });

    res.json({ results });
  } catch (error) {
    console.error('GET /api/anime/search error:', error);
    res.status(500).json({ error: 'Não foi possível buscar animes no momento.' });
  }
});

app.get('/api/anime/details/:malId', async (req, res) => {
  try {
    const malId = Number(req.params.malId);
    if (!Number.isInteger(malId) || malId <= 0 || malId > 10_000_000) {
      res.status(400).json({ error: 'ID de anime inválido.' });
      return;
    }

    const cached = animeDetailsCache.get(malId);
    if (cached && cached.expiresAt > Date.now()) {
      res.json({ details: cached.details });
      return;
    }

    let details: AnimeDetailsPayload | null = null;

    // 1. Query AniList GraphQL + MAL score (Tenrai & Jikan raced in parallel) + Jikan MAL character favorites
    const fetchMalScore = async (): Promise<number | null> => {
      const fromTenrai = (async (): Promise<number> => {
        const tenraiKey = process.env.TENRAI_SERVER_KEY?.trim();
        const headers: Record<string, string> = { Accept: 'application/json' };
        if (tenraiKey) headers['X-Server-Key'] = tenraiKey;
        const tenraiRes = await fetch(`https://api.tenrai.org/v1/anime/${malId}`, {
          headers,
          signal: AbortSignal.timeout(3000),
        });
        if (!tenraiRes.ok) throw new Error('tenrai_not_ok');
        const json = (await tenraiRes.json().catch(() => ({}))) as {
          data?: Record<string, unknown>;
        };
        const normalized = json.data ? normalizeTenraiAnime(json.data) : null;
        if (
          normalized?.score &&
          Number.isFinite(normalized.score) &&
          normalized.score > 0 &&
          normalized.score <= 10
        ) {
          return Math.round(normalized.score * 100) / 100;
        }
        throw new Error('tenrai_no_score');
      })();

      const fromJikan = (async (): Promise<number> => {
        const jikanRes = await fetch(`https://api.jikan.moe/v4/anime/${malId}`, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(3000),
        });
        if (!jikanRes.ok) throw new Error('jikan_not_ok');
        const jikanJson = (await jikanRes.json().catch(() => ({}))) as {
          data?: { score?: number | null };
        };
        const rawScore = Number(jikanJson.data?.score);
        if (Number.isFinite(rawScore) && rawScore > 0 && rawScore <= 10) {
          return Math.round(rawScore * 100) / 100;
        }
        throw new Error('jikan_no_score');
      })();

      try {
        return await Promise.any([fromTenrai, fromJikan]);
      } catch {
        return null;
      }
    };

    try {
      const [alRes, malFavMap, malScore] = await Promise.all([
        fetch('https://graphql.anilist.co', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            query: `
              query ($idMal: Int) {
                Media(idMal: $idMal, type: ANIME) {
                  title { native }
                  bannerImage
                  format
                  season
                  seasonYear
                  startDate { year }
                  duration
                  status
                  source
                  averageScore
                  episodes
                  genres
                  description(asHtml: false)
                  studios(isMain: true) { nodes { name } }
                  characters(sort: [FAVOURITES_DESC, ROLE], perPage: 12) {
                    edges {
                      role
                      voiceActors(language: JAPANESE, sort: [RELEVANCE, FAVOURITES_DESC]) {
                        id
                        name { full native }
                        image { medium }
                        languageV2
                      }
                      node {
                        id
                        name { full native alternative }
                        image { large medium }
                        description(asHtml: false)
                        age
                        gender
                        bloodType
                        dateOfBirth { month day }
                        favourites
                        siteUrl
                      }
                    }
                  }
                }
              }
            `,
            variables: { idMal: malId },
          }),
          signal: AbortSignal.timeout(5500),
        }),
        (async (): Promise<Map<string, number>> => {
          const map = new Map<string, number>();
          try {
            const jikanCharsRes = await fetch(
              `https://api.jikan.moe/v4/anime/${malId}/characters`,
              {
                headers: { Accept: 'application/json' },
                signal: AbortSignal.timeout(3500),
              }
            );
            if (!jikanCharsRes.ok) return map;
            const jikanJson = (await jikanCharsRes.json().catch(() => ({}))) as {
              data?: Array<{
                character?: { name?: string };
                favorites?: number;
              }>;
            };
            for (const entry of jikanJson.data ?? []) {
              const name = entry?.character?.name?.trim() || '';
              const favs = Number(entry?.favorites);
              if (!name || !Number.isFinite(favs) || favs < 0) continue;
              const key = normalizeCharacterNameKey(name);
              if (key && (!map.has(key) || (map.get(key) ?? -1) < favs)) {
                map.set(key, favs);
              }
            }
          } catch {
            // Silent graceful fallback to AniList favorites ordering
          }
          return map;
        })(),
        fetchMalScore(),
      ]);

      if (alRes.ok) {
        const alJson = (await alRes.json().catch(() => ({}))) as {
          data?: {
            Media?: {
              title?: { native?: string | null };
              bannerImage?: string | null;
              format?: string | null;
              season?: string | null;
              seasonYear?: number | null;
              startDate?: { year?: number | null };
              duration?: number | null;
              status?: string | null;
              source?: string | null;
              averageScore?: number | null;
              episodes?: number | null;
              genres?: string[];
              description?: string | null;
              studios?: { nodes?: Array<{ name?: string }> };
              characters?: {
                edges?: Array<{
                  role?: string | null;
                  voiceActors?: Array<{
                    id?: number;
                    name?: { full?: string | null; native?: string | null };
                    image?: { medium?: string | null };
                    languageV2?: string | null;
                  }>;
                  node?: {
                    id?: number;
                    name?: {
                      full?: string | null;
                      native?: string | null;
                      alternative?: Array<string | null> | null;
                    };
                    image?: {
                      large?: string | null;
                      medium?: string | null;
                    };
                    description?: string | null;
                    age?: string | null;
                    gender?: string | null;
                    bloodType?: string | null;
                    dateOfBirth?: {
                      month?: number | null;
                      day?: number | null;
                    } | null;
                    favourites?: number | null;
                    siteUrl?: string | null;
                  };
                }>;
              };
            };
          };
        };
        const m = alJson.data?.Media;
        if (m) {
          const rawBanner =
            typeof m.bannerImage === 'string' &&
            m.bannerImage.startsWith('https://') &&
            isSafeCoverUrl(m.bannerImage)
              ? m.bannerImage
              : null;
          const yearCandidate = m.seasonYear ?? m.startDate?.year ?? null;
          const releaseYear =
            typeof yearCandidate === 'number' &&
            yearCandidate >= 1970 &&
            yearCandidate <= 2032
              ? yearCandidate
              : null;

          const sanitizeHttpsImage = (url: string | null | undefined) =>
            typeof url === 'string' &&
            url.startsWith('https://') &&
            isSafeCoverUrl(url)
              ? url
              : null;

          const characters = Array.isArray(m.characters?.edges)
            ? m.characters.edges
                .map((edge) => {
                  const node = edge?.node;
                  const id = Number(node?.id);
                  const name = node?.name?.full?.trim() || '';
                  if (!Number.isInteger(id) || id <= 0 || !name) return null;

                  const imageUrl = sanitizeHttpsImage(node?.image?.medium);
                  const largeImageUrl =
                    sanitizeHttpsImage(node?.image?.large) ?? imageUrl;

                  const alternativeNames = Array.isArray(node?.name?.alternative)
                    ? node.name.alternative
                        .map((item) => (typeof item === 'string' ? item.trim() : ''))
                        .filter((item) => item.length > 0 && item !== name)
                        .slice(0, 3)
                    : [];

                  const rawVa = Array.isArray(edge?.voiceActors)
                    ? edge.voiceActors[0]
                    : null;
                  const vaId = Number(rawVa?.id);
                  const vaName = rawVa?.name?.full?.trim() || '';
                  const voiceActor =
                    Number.isInteger(vaId) && vaId > 0 && vaName
                      ? {
                          id: vaId,
                          name: vaName,
                          nativeName: rawVa?.name?.native?.trim() || null,
                          imageUrl: sanitizeHttpsImage(rawVa?.image?.medium),
                          language: rawVa?.languageV2?.trim() || 'Japanese',
                        }
                      : null;

                  const rawSiteUrl = node?.siteUrl;
                  const siteUrl =
                    typeof rawSiteUrl === 'string' &&
                    rawSiteUrl.startsWith('https://anilist.co/')
                      ? rawSiteUrl
                      : `https://anilist.co/character/${id}`;

                  const birthMonth =
                    typeof node?.dateOfBirth?.month === 'number' &&
                    node.dateOfBirth.month >= 1 &&
                    node.dateOfBirth.month <= 12
                      ? node.dateOfBirth.month
                      : null;
                  const birthDay =
                    typeof node?.dateOfBirth?.day === 'number' &&
                    node.dateOfBirth.day >= 1 &&
                    node.dateOfBirth.day <= 31
                      ? node.dateOfBirth.day
                      : null;

                  return {
                    id,
                    name,
                    nativeName: node?.name?.native?.trim() || null,
                    alternativeNames,
                    role:
                      edge?.role === 'MAIN'
                        ? ('MAIN' as const)
                        : ('SUPPORTING' as const),
                    imageUrl,
                    largeImageUrl,
                    description:
                      typeof node?.description === 'string'
                        ? node.description.slice(0, 3000)
                        : null,
                    age:
                      typeof node?.age === 'string' && node.age.trim()
                        ? node.age.trim().slice(0, 40)
                        : null,
                    gender:
                      typeof node?.gender === 'string' && node.gender.trim()
                        ? node.gender.trim().slice(0, 40)
                        : null,
                    bloodType:
                      typeof node?.bloodType === 'string' && node.bloodType.trim()
                        ? node.bloodType.trim().slice(0, 12)
                        : null,
                    birthMonth,
                    birthDay,
                    favourites:
                      typeof node?.favourites === 'number' &&
                      node.favourites >= 0
                        ? node.favourites
                        : null,
                    siteUrl,
                    voiceActor,
                  };
                })
                .filter((item): item is NonNullable<typeof item> => item !== null)
            : [];

          const sortedCharacters = sortAnimeCharactersByMalFavorites(
            characters,
            malFavMap,
            6
          );

          details = {
            malId,
            bannerUrl: rawBanner,
            nativeTitle: m.title?.native?.trim() || null,
            studio: m.studios?.nodes?.[0]?.name?.trim() || null,
            releaseYear,
            season: typeof m.season === 'string' ? m.season : null,
            format: typeof m.format === 'string' ? m.format : null,
            durationMinutes:
              typeof m.duration === 'number' && m.duration > 0 && m.duration <= 600
                ? Math.round(m.duration)
                : null,
            airingStatus: typeof m.status === 'string' ? m.status : null,
            sourceMaterial: typeof m.source === 'string' ? m.source : null,
            summary: cleanHtmlEntities(m.description || '').slice(0, 320),
            averageScore:
              typeof m.averageScore === 'number' ? m.averageScore : null,
            malScore,
            totalEpisodes:
              typeof m.episodes === 'number' && m.episodes > 0
                ? m.episodes
                : null,
            genres: Array.isArray(m.genres) ? m.genres.slice(0, 4) : [],
            characters: sortedCharacters,
            malUrl: `https://myanimelist.net/anime/${malId}`,
          };
        }
      }
    } catch {
      // Fall through to Tenrai lookup below
    }

    // 2. Fallback to Tenrai API by MAL ID if AniList didn't return details
    if (!details) {
      try {
        const tenraiKey = process.env.TENRAI_SERVER_KEY?.trim();
        const headers: Record<string, string> = { Accept: 'application/json' };
        if (tenraiKey) headers['X-Server-Key'] = tenraiKey;

        const tenraiRes = await fetch(
          `https://api.tenrai.org/v1/anime/${malId}`,
          {
            headers,
            signal: AbortSignal.timeout(5500),
          }
        );
        if (tenraiRes.ok) {
          const json = (await tenraiRes.json().catch(() => ({}))) as {
            data?: Record<string, unknown>;
          };
          const normalized = json.data ? normalizeTenraiAnime(json.data) : null;
          if (normalized) {
            details = {
              malId,
              bannerUrl: null,
              studio: normalized.studio || null,
              releaseYear: normalized.releaseYear || null,
              summary: normalized.summary,
              averageScore: normalized.score
                ? Math.round(normalized.score * 10)
                : null,
              malScore: normalized.score ?? null,
              totalEpisodes: normalized.totalEpisodes,
              genres: normalized.genre ? [normalized.genre] : [],
              malUrl: normalized.malUrl,
            };
          }
        }
      } catch {
        // Silent fallback
      }
    }

    if (!details) {
      res.status(404).json({ error: 'Detalhes do anime não encontrados.' });
      return;
    }

    animeDetailsCache.set(malId, {
      expiresAt: Date.now() + 15 * 60_000,
      details,
    });

    res.json({ details });
  } catch (error) {
    console.error('GET /api/anime/details error:', error);
    res.status(500).json({ error: 'Não foi possível carregar os detalhes.' });
  }
});

app.post('/api/import/anilist', async (req, res) => {
  try {
    const username = String(req.body?.username ?? '').trim();
    if (!USERNAME_PATTERN.test(username)) {
      res.status(400).json({
        error: 'Informe um nome de usuário válido do AniList (letras, números, _ ou -).',
      });
      return;
    }

    const query = `
      query ($userName: String) {
        MediaListCollection(userName: $userName, type: ANIME) {
          lists {
            entries {
              status
              score(format: POINT_10)
              progress
              notes
              media {
                id
                idMal
                title { romaji english }
                episodes
                seasonYear
                startDate { year }
                genres
                description(asHtml: false)
                coverImage { extraLarge large }
                studios(isMain: true) { nodes { name } }
              }
            }
          }
        }
      }
    `;

    const response = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ query, variables: { userName: username } }),
      signal: AbortSignal.timeout(9000),
    });

    const json = (await response.json().catch(() => ({}))) as {
      data?: {
        MediaListCollection?: {
          lists?: Array<{
            entries?: Array<{
              status?: string;
              score?: number;
              progress?: number;
              notes?: string | null;
              media?: {
                id?: number;
                idMal?: number | null;
                title?: { romaji?: string; english?: string };
                episodes?: number | null;
                seasonYear?: number | null;
                startDate?: { year?: number | null };
                genres?: string[];
                description?: string | null;
                coverImage?: { extraLarge?: string; large?: string };
                studios?: { nodes?: Array<{ name?: string }> };
              };
            }>;
          }>;
        };
      };
      errors?: Array<{ message?: string }>;
    };

    if (!response.ok || !json.data?.MediaListCollection) {
      res.status(404).json({
        error:
          'Perfil AniList não encontrado ou privado. Verifique o nome de usuário e tente novamente.',
      });
      return;
    }

    const currentYear = new Date().getFullYear();
    const mapped: GameFormInput[] = [];
    const seen = new Set<string>();

    for (const list of json.data.MediaListCollection.lists ?? []) {
      for (const entry of list.entries ?? []) {
        const m = entry.media;
        if (!m) continue;
        const title = (m.title?.english || m.title?.romaji || '').trim();
        if (!title) continue;
        const dedupeKey = title.toLowerCase();
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);

        const rawCover = m.coverImage?.extraLarge || m.coverImage?.large || null;
        const coverUrl =
          rawCover && isSafeCoverUrl(rawCover) ? rawCover : null;
        const episodesWatched = Math.max(0, Math.round(entry.progress ?? 0));
        const totalEpisodes =
          typeof m.episodes === 'number' && m.episodes > 0 ? m.episodes : null;
        const yearCandidate = m.seasonYear ?? m.startDate?.year ?? currentYear;
        const releaseYear =
          Number.isInteger(yearCandidate) &&
          yearCandidate >= 1970 &&
          yearCandidate <= 2032
            ? yearCandidate
            : currentYear;
        const rawScore = Number(entry.score ?? 0);
        const rating =
          Number.isFinite(rawScore) && rawScore > 0
            ? Math.max(1, Math.min(5, Math.round(rawScore / 2)))
            : null;
        const estimatedHours = Math.round((episodesWatched * 24) / 60);

        mapped.push({
          title: title.slice(0, 120),
          developer: m.studios?.nodes?.[0]?.name?.trim() || 'AniList',
          platform: 'Crunchyroll',
          genre: mapAnimeGenreToLibrary(m.genres ?? []),
          releaseYear,
          status: mapAniListStatusToLibrary(entry.status),
          rating,
          hoursPlayed: estimatedHours,
          isFavorite: rawScore >= 10,
          coverUrl,
          accentTone: 'indigo',
          summary: cleanHtmlEntities(m.description || '').slice(0, 260),
          notes: (entry.notes || '').trim().slice(0, 1500),
          sessions: [],
          goals: [],
          achievements: [],
          mediaType: 'anime',
          episodesWatched,
          totalEpisodes,
          externalId: m.idMal ? `mal:${m.idMal}` : `anilist:${m.id ?? ''}`,
        });

        if (mapped.length >= 2000) break;
      }
      if (mapped.length >= 2000) break;
    }

    if (mapped.length === 0) {
      res.status(404).json({
        error: 'Nenhum anime público encontrado nesta conta AniList.',
      });
      return;
    }

    res.json({ games: mapped, totalFound: mapped.length });
  } catch (error) {
    console.error('POST /api/import/anilist error:', error);
    res.status(500).json({
      error: 'Não foi possível consultar o AniList neste momento.',
    });
  }
});

app.post('/api/import/mal', async (req, res) => {
  try {
    const username = String(req.body?.username ?? '').trim();
    if (!USERNAME_PATTERN.test(username)) {
      res.status(400).json({
        error:
          'Informe um nome de usuário válido do MyAnimeList (letras, números, _ ou -).',
      });
      return;
    }

    type MalRow = {
      status?: number;
      score?: number;
      num_watched_episodes?: number;
      anime_id?: number;
      anime_title?: string;
      anime_num_episodes?: number;
      anime_image_path?: string;
      anime_start_date_string?: string;
      genres?: Array<{ name?: string }>;
      studios?: Array<{ name?: string }>;
    };

    const PAGE_SIZE = 300;
    const MAX_PAGES = 8; // Up to 2,400 anime entries cleanly paginated
    const allRows: MalRow[] = [];

    for (let page = 0; page < MAX_PAGES; page += 1) {
      const offset = page * PAGE_SIZE;
      const malUrl = `https://myanimelist.net/animelist/${encodeURIComponent(username)}/load.json?offset=${offset}&status=7`;
      const response = await fetch(malUrl, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Mozilla/5.0 (compatible; REPLAYLibrary/1.0)',
        },
        signal: AbortSignal.timeout(9000),
      });

      if (!response.ok) {
        if (page === 0) {
          res.status(404).json({
            error:
              'Lista pública do MyAnimeList não encontrada ou privada. Verifique o nome de usuário ou tente importar pelo AniList.',
          });
          return;
        }
        break;
      }

      const pageRows = (await response.json().catch(() => null)) as MalRow[] | null;
      if (!Array.isArray(pageRows) || pageRows.length === 0) {
        break;
      }

      allRows.push(...pageRows);
      if (pageRows.length < PAGE_SIZE) {
        break;
      }
    }

    if (allRows.length === 0) {
      res.status(404).json({
        error: 'Nenhum anime público encontrado nesta conta MyAnimeList.',
      });
      return;
    }

    const currentYear = new Date().getFullYear();
    const seen = new Set<string>();
    const mapped: GameFormInput[] = [];

    for (const r of allRows) {
      if (typeof r.anime_title !== 'string' || !r.anime_title.trim()) continue;
      const title = r.anime_title.trim();
      const dedupeKey =
        typeof r.anime_id === 'number' && r.anime_id > 0
          ? `mal:${r.anime_id}`
          : title.toLowerCase();
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const watched = Math.max(0, Math.round(r.num_watched_episodes ?? 0));
      const total =
        typeof r.anime_num_episodes === 'number' && r.anime_num_episodes > 0
          ? r.anime_num_episodes
          : null;
      const score = Number(r.score ?? 0);
      const rating =
        Number.isFinite(score) && score > 0
          ? Math.max(1, Math.min(5, Math.round(score / 2)))
          : null;

      let coverUrl: string | null = null;
      if (
        typeof r.anime_image_path === 'string' &&
        r.anime_image_path.startsWith('https://')
      ) {
        const upgraded = r.anime_image_path.replace(/\/r\/\d+x\d+\//, '/');
        coverUrl = isSafeCoverUrl(upgraded) ? upgraded : null;
      }

      const releaseYear = parseMalDateYear(
        r.anime_start_date_string,
        currentYear
      );
      const genreNames = (r.genres ?? [])
        .map((g) => g?.name || '')
        .filter(Boolean);

      mapped.push({
        title: title.slice(0, 120),
        developer: r.studios?.[0]?.name?.trim() || 'MyAnimeList',
        platform: 'MyAnimeList',
        genre: mapAnimeGenreToLibrary(genreNames),
        releaseYear,
        status: mapMalStatusToLibrary(Number(r.status ?? 6)),
        rating,
        hoursPlayed: Math.round((watched * 24) / 60),
        isFavorite: score >= 10,
        coverUrl,
        accentTone: 'indigo',
        summary: '',
        notes: '',
        sessions: [],
        goals: [],
        achievements: [],
        mediaType: 'anime' as const,
        episodesWatched: watched,
        totalEpisodes: total,
        externalId:
          typeof r.anime_id === 'number' && r.anime_id > 0
            ? `mal:${r.anime_id}`
            : null,
      });

      if (mapped.length >= 2000) break;
    }

    res.json({ games: mapped, totalFound: mapped.length });
  } catch (error) {
    console.error('POST /api/import/mal error:', error);
    res.status(500).json({
      error: 'Não foi possível consultar o MyAnimeList neste momento.',
    });
  }
});

app.post('/api/import/steam', async (req, res) => {
  try {
    const identifier = parseSteamProfileIdentifier(
      String(req.body?.profile ?? '')
    );
    if (!identifier) {
      res.status(400).json({
        error:
          'Informe um SteamID64 (17 dígitos), nome personalizado ou URL pública da Steam.',
      });
      return;
    }

    const steamApiKey = process.env.STEAM_API_KEY?.trim();
    let parsedGames: Array<{ appid: number; name: string; hours: number }> = [];

    // 1. Optional official Steam Web API path when STEAM_API_KEY is configured
    if (steamApiKey) {
      let steamId64 = identifier.kind === 'steamid64' ? identifier.value : null;
      if (!steamId64) {
        const resolveUrl = new URL(
          'https://api.steampowered.com/ISteamUser/ResolveVanityURL/v0001/'
        );
        resolveUrl.searchParams.set('key', steamApiKey);
        resolveUrl.searchParams.set('vanityurl', identifier.value);
        const resolveRes = await fetch(resolveUrl.toString(), {
          signal: AbortSignal.timeout(6000),
        });
        if (resolveRes.ok) {
          const resolveJson = (await resolveRes.json()) as {
            response?: { success?: number; steamid?: string };
          };
          if (resolveJson.response?.success === 1 && resolveJson.response.steamid) {
            steamId64 = resolveJson.response.steamid;
          }
        }
      }

      if (steamId64) {
        const ownedUrl = new URL(
          'https://api.steampowered.com/IPlayerService/GetOwnedGames/v0001/'
        );
        ownedUrl.searchParams.set('key', steamApiKey);
        ownedUrl.searchParams.set('steamid', steamId64);
        ownedUrl.searchParams.set('include_appinfo', 'true');
        ownedUrl.searchParams.set('include_played_free_games', 'true');
        ownedUrl.searchParams.set('format', 'json');
        const ownedRes = await fetch(ownedUrl.toString(), {
          signal: AbortSignal.timeout(8000),
        });
        if (ownedRes.ok) {
          const ownedJson = (await ownedRes.json()) as {
            response?: {
              games?: Array<{
                appid?: number;
                name?: string;
                playtime_forever?: number;
              }>;
            };
          };
          parsedGames = (ownedJson.response?.games ?? [])
            .filter(
              (g): g is { appid: number; name: string; playtime_forever?: number } =>
                typeof g.appid === 'number' &&
                g.appid > 0 &&
                typeof g.name === 'string' &&
                g.name.trim().length > 0
            )
            .map((g) => ({
              appid: g.appid,
              name: g.name.trim(),
              hours: Math.round((g.playtime_forever ?? 0) / 60),
            }));
        }
      }
    }

    // 2. Keyless public Steam Community fallback (requires public "Game details")
    if (parsedGames.length === 0) {
      const basePath =
        identifier.kind === 'steamid64'
          ? `https://steamcommunity.com/profiles/${identifier.value}/games/?tab=all`
          : `https://steamcommunity.com/id/${identifier.value}/games/?tab=all`;

      const pageRes = await fetch(basePath, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; REPLAYLibrary/1.0)',
          Accept: 'text/html,application/xhtml+xml',
        },
        signal: AbortSignal.timeout(8000),
      });

      if (pageRes.ok) {
        const html = await pageRes.text();
        const configMatch = html.match(/data-profile-gameslist="([^"]+)"/);
        if (configMatch) {
          const decoded = configMatch[1]
            .replace(/&quot;/g, '"')
            .replace(/&amp;/g, '&');
          try {
            const parsed = JSON.parse(decoded) as {
              rgGames?: Array<{
                appid?: number;
                name?: string;
                playtime_forever?: number;
              }>;
            };
            parsedGames = (parsed.rgGames ?? [])
              .filter(
                (g): g is { appid: number; name: string; playtime_forever?: number } =>
                  typeof g.appid === 'number' &&
                  g.appid > 0 &&
                  typeof g.name === 'string' &&
                  g.name.trim().length > 0
              )
              .map((g) => ({
                appid: g.appid,
                name: g.name.trim(),
                hours: Math.round((g.playtime_forever ?? 0) / 60),
              }));
          } catch {
            // Fall through to helpful privacy notice
          }
        }
      }
    }

    if (parsedGames.length === 0) {
      res.status(404).json({
        error:
          'Nenhum jogo público encontrado neste perfil Steam. Verifique se "Detalhes dos jogos" está definido como Público nas configurações de privacidade da Steam, ou importe via arquivo JSON/CSV (Playnite/REPLAY).',
      });
      return;
    }

    const currentYear = new Date().getFullYear();
    const topGames = parsedGames.sort((a, b) => b.hours - a.hours).slice(0, 120);

    // Best-effort Steam unlocked achievements fetch when STEAM_API_KEY + steamid64 are available
    const achievementsByAppId = new Map<number, GameAchievement[]>();
    if (steamApiKey && identifier.kind === 'steamid64') {
      const topPlayedForAchievements = topGames.filter((g) => g.hours > 0).slice(0, 8);
      await Promise.allSettled(
        topPlayedForAchievements.map(async (g) => {
          try {
            const achUrl = new URL(
              'https://api.steampowered.com/ISteamUserStats/GetPlayerAchievements/v0001/'
            );
            achUrl.searchParams.set('appid', String(g.appid));
            achUrl.searchParams.set('key', steamApiKey);
            achUrl.searchParams.set('steamid', identifier.value);
            achUrl.searchParams.set('l', 'english');
            const achRes = await fetch(achUrl.toString(), {
              signal: AbortSignal.timeout(4000),
            });
            if (!achRes.ok) return;
            const achJson = (await achRes.json()) as {
              playerstats?: {
                success?: boolean;
                achievements?: Array<{
                  apiname?: string;
                  achieved?: number;
                  unlocktime?: number;
                  name?: string;
                  description?: string;
                }>;
              };
            };
            const unlocked = (achJson.playerstats?.achievements ?? [])
              .filter((a) => a.achieved === 1)
              .slice(0, 60)
              .map((a) => ({
                id: a.apiname || '',
                title: a.name || a.apiname || '',
                description: a.description || '',
                source: 'steam' as const,
                tier: 'standard' as const,
                unlockedAt: a.unlocktime,
              }));
            const sanitized = sanitizeAchievements(unlocked, 'steam');
            if (sanitized.length > 0) {
              achievementsByAppId.set(g.appid, sanitized);
            }
          } catch {
            // Gracefully ignore games without public achievements
          }
        })
      );
    }

    const sorted = topGames.map(
      (g): GameFormInput => ({
        title: g.name.slice(0, 120),
        developer: 'Steam Library',
        platform: 'PC',
        genre: 'Ação',
        releaseYear: currentYear,
        status: g.hours >= 2 ? 'playing' : 'wishlist',
        rating: null,
        hoursPlayed: Math.max(0, Math.min(99999, g.hours)),
        isFavorite: false,
        coverUrl: buildSteamLibraryCoverUrl(g.appid),
        accentTone: 'slate',
        summary: '',
        notes: '',
        sessions: [],
        goals: [],
        achievements: achievementsByAppId.get(g.appid) ?? [],
      })
    );

    res.json({ games: sorted, totalFound: parsedGames.length });
  } catch (error) {
    console.error('POST /api/import/steam error:', error);
    res.status(500).json({
      error: 'Não foi possível consultar o perfil Steam neste momento.',
    });
  }
});

app.get('/api/games', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = await resolveDbUser(req);
    const items = await listGamesForUser(dbUser.id);
    res.json({ games: items });
  } catch (error) {
    console.error('GET /api/games error:', error);
    res.status(500).json({ error: 'Não foi possível carregar sua biblioteca.' });
  }
});

app.get('/api/games/export', requireAuth, async (req: AuthRequest, res) => {
  try {
    const dbUser = await resolveDbUser(req);
    const items = await listGamesForUser(dbUser.id);
    const payload = buildReplayExportPayload(items);
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="replay-biblioteca.json"'
    );
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.send(JSON.stringify(payload, null, 2));
  } catch (error) {
    console.error('GET /api/games/export error:', error);
    res.status(500).json({ error: 'Não foi possível exportar sua biblioteca.' });
  }
});

app.post('/api/games/import', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rawGames = Array.isArray(req.body?.games) ? req.body.games : null;
    if (!rawGames || rawGames.length === 0) {
      res.status(400).json({ error: 'Nenhum jogo enviado para importação.' });
      return;
    }

    const validInputs: GameFormInput[] = [];
    for (const item of rawGames.slice(0, 500)) {
      if (!item || typeof item !== 'object') continue;
      const sanitized = sanitizeIncomingGameBody(item as Record<string, unknown>);
      if (sanitized.input) {
        validInputs.push(sanitized.input);
      }
    }

    if (validInputs.length === 0) {
      res.status(400).json({ error: 'Nenhum jogo válido para importar.' });
      return;
    }

    const dbUser = await resolveDbUser(req);
    const created = await createGamesBulkForUser(dbUser.id, validInputs);
    res.status(201).json({ games: created, importedCount: created.length });
  } catch (error) {
    console.error('POST /api/games/import error:', error);
    res.status(500).json({ error: 'Não foi possível concluir a importação.' });
  }
});

app.post('/api/games', requireAuth, async (req: AuthRequest, res) => {
  try {
    const sanitized = sanitizeIncomingGameBody((req.body ?? {}) as Record<string, unknown>);
    if (!sanitized.input) {
      res.status(400).json({
        error: sanitized.error || 'Dados inválidos.',
        fieldErrors: sanitized.fieldErrors,
      });
      return;
    }

    const dbUser = await resolveDbUser(req);
    const created = await createGameForUser(dbUser.id, sanitized.input);
    res.status(201).json({ game: created });
  } catch (error) {
    console.error('POST /api/games error:', error);
    res.status(500).json({ error: 'Não foi possível adicionar o jogo.' });
  }
});

app.patch('/api/games/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const gameId = Number(req.params.id);
    if (!Number.isInteger(gameId) || gameId <= 0) {
      res.status(400).json({ error: 'ID do jogo inválido.' });
      return;
    }

    const body = req.body ?? {};
    const patch: Partial<GameFormInput> = {};

    if (body.title !== undefined) {
      const title = String(body.title).trim();
      if (!title || title.length > 120) {
        res.status(400).json({ error: 'Título inválido.' });
        return;
      }
      patch.title = title;
    }

    if (body.developer !== undefined) {
      const dev = String(body.developer).trim();
      if (!dev) {
        res.status(400).json({ error: 'Desenvolvedora inválida.' });
        return;
      }
      patch.developer = dev;
    }

    if (body.platform !== undefined) patch.platform = String(body.platform);
    if (body.genre !== undefined) patch.genre = String(body.genre);

    if (body.releaseYear !== undefined) {
      const year = Number(body.releaseYear);
      if (!Number.isInteger(year) || year < 1970 || year > 2032) {
        res.status(400).json({ error: 'Ano de lançamento inválido.' });
        return;
      }
      patch.releaseYear = year;
    }

    if (body.status !== undefined) {
      const status = String(body.status) as GameStatus;
      if (!GAME_STATUS_LIST.includes(status)) {
        res.status(400).json({ error: 'Status inválido.' });
        return;
      }
      patch.status = status;
    }

    if (body.rating !== undefined) {
      if (body.rating === null || body.rating === '') {
        patch.rating = null;
      } else {
        const rating = Number(body.rating);
        if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
          res.status(400).json({ error: 'Avaliação deve ser entre 1 e 5.' });
          return;
        }
        patch.rating = rating;
      }
    }

    if (body.hoursPlayed !== undefined) {
      const hours = Number(body.hoursPlayed);
      if (!Number.isFinite(hours) || hours < 0 || hours > 99999) {
        res.status(400).json({ error: 'Horas jogadas inválidas.' });
        return;
      }
      patch.hoursPlayed = Math.round(hours);
    }

    if (body.isFavorite !== undefined) {
      patch.isFavorite = Boolean(body.isFavorite);
    }

    if (body.coverUrl !== undefined) {
      const coverUrl =
        body.coverUrl === null || body.coverUrl === ''
          ? null
          : String(body.coverUrl);
      if (!isSafeCoverUrl(coverUrl)) {
        res.status(400).json({ error: 'URL de capa inválida.' });
        return;
      }
      patch.coverUrl = coverUrl;
    }

    if (body.accentTone !== undefined) {
      patch.accentTone = String(body.accentTone);
    }
    if (body.summary !== undefined) {
      patch.summary = String(body.summary);
    }
    if (body.notes !== undefined) {
      patch.notes = String(body.notes);
    }
    if (body.sessions !== undefined) {
      patch.sessions = sanitizeSessions(body.sessions);
    }
    if (body.goals !== undefined) {
      patch.goals = sanitizeGoals(body.goals);
    }
    if (body.achievements !== undefined) {
      patch.achievements = sanitizeAchievements(body.achievements);
    }
    if (body.mediaType !== undefined) {
      patch.mediaType = body.mediaType === 'anime' ? 'anime' : 'game';
    }
    if (body.episodesWatched !== undefined) {
      const ep = Number(body.episodesWatched);
      if (!Number.isFinite(ep) || ep < 0 || ep > 99999) {
        res.status(400).json({ error: 'Número de episódios inválido.' });
        return;
      }
      patch.episodesWatched = Math.round(ep);
    }
    if (body.totalEpisodes !== undefined) {
      if (body.totalEpisodes === null || body.totalEpisodes === '') {
        patch.totalEpisodes = null;
      } else {
        const totalEp = Number(body.totalEpisodes);
        if (!Number.isFinite(totalEp) || totalEp < 1 || totalEp > 99999) {
          res.status(400).json({ error: 'Total de episódios inválido.' });
          return;
        }
        patch.totalEpisodes = Math.round(totalEp);
      }
    }
    if (body.externalId !== undefined) {
      patch.externalId =
        body.externalId === null || body.externalId === ''
          ? null
          : String(body.externalId).trim().slice(0, 80);
    }

    const dbUser = await resolveDbUser(req);
    const updated = await updateGameForUser(dbUser.id, gameId, patch);
    if (!updated) {
      res.status(404).json({ error: 'Jogo não encontrado.' });
      return;
    }

    res.json({ game: updated });
  } catch (error) {
    console.error('PATCH /api/games/:id error:', error);
    res.status(500).json({ error: 'Não foi possível atualizar o jogo.' });
  }
});

app.delete('/api/games/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const gameId = Number(req.params.id);
    if (!Number.isInteger(gameId) || gameId <= 0) {
      res.status(400).json({ error: 'ID do jogo inválido.' });
      return;
    }

    const dbUser = await resolveDbUser(req);
    const deleted = await deleteGameForUser(dbUser.id, gameId);
    if (!deleted) {
      res.status(404).json({ error: 'Jogo não encontrado.' });
      return;
    }

    res.json({ deleted: true });
  } catch (error) {
    console.error('DELETE /api/games/:id error:', error);
    res.status(500).json({ error: 'Não foi possível remover o jogo.' });
  }
});

// ---------------------------------------------------------------------------
// Authenticated Google Drive Video Streaming Proxy (HTTP Byte-Range support)
// Short-lived opaque tickets keep OAuth tokens strictly out of URLs.
// ---------------------------------------------------------------------------
interface DriveStreamTicket {
  fileId: string;
  accessToken: string;
  fileName: string;
  mimeType: string;
  expiresAt: number;
}

const DRIVE_STREAM_TICKET_TTL_MS = 20 * 60 * 1000;
const DRIVE_FILE_ID_PATTERN = /^[a-zA-Z0-9_-]{8,128}$/;
const HEADER_INJECTION_PATTERN = /[\r\n]/;
const driveStreamTickets = new Map<string, DriveStreamTicket>();
const activeTranscodeProcs = new Map<string, ChildProcess>();

function pruneExpiredDriveTickets() {
  const now = Date.now();
  for (const [key, entry] of driveStreamTickets.entries()) {
    if (entry.expiresAt <= now) {
      driveStreamTickets.delete(key);
      const proc = activeTranscodeProcs.get(key);
      if (proc) {
        proc.kill('SIGKILL');
        activeTranscodeProcs.delete(key);
      }
    }
  }
  while (driveStreamTickets.size > 200) {
    const oldest = driveStreamTickets.keys().next().value;
    if (!oldest) break;
    driveStreamTickets.delete(oldest);
    const proc = activeTranscodeProcs.get(oldest);
    if (proc) {
      proc.kill('SIGKILL');
      activeTranscodeProcs.delete(oldest);
    }
  }
}

function getValidDriveTicket(ticket: string): DriveStreamTicket | null {
  const entry = driveStreamTickets.get(ticket);
  if (!entry || entry.expiresAt <= Date.now()) {
    driveStreamTickets.delete(ticket);
    return null;
  }
  // Sliding expiration while watching
  entry.expiresAt = Date.now() + DRIVE_STREAM_TICKET_TTL_MS;
  return entry;
}

function buildDriveMediaDownloadUrl(fileId: string): string {
  return `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
    fileId
  )}?alt=media&supportsAllDrives=true`;
}

app.post('/api/drive/stream-ticket', (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing Google Drive authorization token.' });
    return;
  }
  const accessToken = authHeader.slice('Bearer '.length).trim();
  const fileId =
    typeof req.body?.fileId === 'string' ? req.body.fileId.trim() : '';
  const fileName =
    typeof req.body?.fileName === 'string'
      ? req.body.fileName.trim().slice(0, 255)
      : '';
  const mimeType =
    typeof req.body?.mimeType === 'string'
      ? req.body.mimeType.trim().slice(0, 120)
      : '';

  if (
    !accessToken ||
    HEADER_INJECTION_PATTERN.test(accessToken) ||
    !DRIVE_FILE_ID_PATTERN.test(fileId)
  ) {
    res.status(400).json({ error: 'Invalid Google Drive file identifier.' });
    return;
  }

  pruneExpiredDriveTickets();
  const ticket = randomBytes(24).toString('hex');
  driveStreamTickets.set(ticket, {
    fileId,
    accessToken,
    fileName,
    mimeType,
    expiresAt: Date.now() + DRIVE_STREAM_TICKET_TTL_MS,
  });

  res.json({
    ticket,
    streamUrl: `/api/drive/stream/${ticket}`,
    transcodeUrl: `/api/drive/transcode/${ticket}`,
    probeUrl: `/api/drive/probe/${ticket}`,
    subtitleBaseUrl: `/api/drive/subtitle/${ticket}`,
    thumbBaseUrl: `/api/drive/thumb/${ticket}`,
  });
});

async function handleDriveDirectStream(
  req: express.Request,
  res: express.Response
) {
  const ticket = String(req.params.ticket ?? '').trim();
  const entry = getValidDriveTicket(ticket);

  if (!entry) {
    res.status(401).json({ error: 'Stream session expired.' });
    return;
  }

  const controller = new AbortController();
  let nodeStream: Readable | null = null;

  // IMPORTANT: On Node 18+/22+, req.on('close') fires immediately on GET
  // requests with no body. Always watch res.on('close') + !res.writableEnded
  // to detect genuine client disconnect or media seek aborts.
  res.on('close', () => {
    if (!res.writableEnded) {
      controller.abort();
      if (nodeStream && !nodeStream.destroyed) {
        nodeStream.destroy();
      }
    }
  });

  try {
    const upstreamHeaders: Record<string, string> = {
      Authorization: `Bearer ${entry.accessToken}`,
    };
    if (typeof req.headers.range === 'string' && req.headers.range.trim()) {
      upstreamHeaders.Range = req.headers.range;
    }

    const upstream = await fetch(buildDriveMediaDownloadUrl(entry.fileId), {
      headers: upstreamHeaders,
      signal: controller.signal,
    });

    if (!upstream.ok && upstream.status !== 206) {
      if (upstream.status === 401 || upstream.status === 403) {
        driveStreamTickets.delete(ticket);
      }
      res.status(upstream.status).end();
      return;
    }

    const playableContentType = resolvePlayableVideoMimeType(
      upstream.headers.get('content-type'),
      entry.fileName,
      entry.mimeType
    );

    res.status(upstream.status);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader(
      'Accept-Ranges',
      upstream.headers.get('accept-ranges') || 'bytes'
    );
    res.setHeader('Content-Type', playableContentType);

    const contentLength = upstream.headers.get('content-length');
    if (contentLength) res.setHeader('Content-Length', contentLength);
    const contentRange = upstream.headers.get('content-range');
    if (contentRange) res.setHeader('Content-Range', contentRange);

    if (req.method === 'HEAD' || !upstream.body) {
      controller.abort();
      res.end();
      return;
    }

    nodeStream = Readable.fromWeb(
      upstream.body as unknown as Parameters<typeof Readable.fromWeb>[0]
    );
    nodeStream.on('error', () => {
      if (!res.headersSent) {
        res.status(502).end();
      } else if (!res.writableEnded) {
        res.end();
      }
    });
    nodeStream.pipe(res);
  } catch (err) {
    if ((err as Error).name !== 'AbortError') {
      console.error('GET /api/drive/stream/:ticket error:', err);
      if (!res.headersSent) {
        res.status(502).json({ error: 'Unable to stream Google Drive media.' });
      }
    }
  }
}

app.head('/api/drive/stream/:ticket', (req, res) => {
  void handleDriveDirectStream(req, res);
});

app.get('/api/drive/stream/:ticket', (req, res) => {
  void handleDriveDirectStream(req, res);
});

const TEXT_SUBTITLE_CODECS = new Set([
  'subrip',
  'srt',
  'ass',
  'ssa',
  'webvtt',
  'mov_text',
  'text',
]);

app.get('/api/drive/probe/:ticket', (req, res) => {
  const ticket = String(req.params.ticket ?? '').trim();
  const entry = getValidDriveTicket(ticket);

  if (!entry) {
    res.status(401).json({ error: 'Stream session expired.' });
    return;
  }

  const driveUrl = buildDriveMediaDownloadUrl(entry.fileId);
  const probe = spawn(
    'ffprobe',
    [
      '-v',
      'error',
      '-headers',
      `Authorization: Bearer ${entry.accessToken}\r\n`,
      '-show_entries',
      'format=duration:stream=index,codec_type,codec_name,channels:stream_tags=language,title',
      '-of',
      'json',
      driveUrl,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );

  let stdout = '';
  let settled = false;
  const timeout = setTimeout(() => {
    if (!settled) {
      settled = true;
      probe.kill('SIGKILL');
      res.json({ duration: null, audioTracks: [], subtitleTracks: [] });
    }
  }, 9000);

  probe.stdout.on('data', (chunk: Buffer) => {
    if (stdout.length < 65_536) {
      stdout += chunk.toString('utf8');
    }
  });

  probe.on('error', () => {
    clearTimeout(timeout);
    if (!settled) {
      settled = true;
      res.json({ duration: null, audioTracks: [], subtitleTracks: [] });
    }
  });

  probe.on('close', () => {
    clearTimeout(timeout);
    if (settled) return;
    settled = true;
    try {
      const parsed = JSON.parse(stdout) as {
        format?: { duration?: string };
        streams?: Array<{
          index?: number;
          codec_type?: string;
          codec_name?: string;
          channels?: number;
          tags?: { language?: string; title?: string };
        }>;
      };
      const sec = Number(parsed?.format?.duration);
      const streams = Array.isArray(parsed?.streams) ? parsed.streams : [];
      const audioTracks = streams
        .filter((s) => s.codec_type === 'audio' && typeof s.index === 'number')
        .slice(0, 12)
        .map((s) => ({
          streamIndex: s.index!,
          language: typeof s.tags?.language === 'string' ? s.tags.language : null,
          title: typeof s.tags?.title === 'string' ? s.tags.title : null,
          codec: typeof s.codec_name === 'string' ? s.codec_name : null,
          channels: typeof s.channels === 'number' ? s.channels : null,
        }));
      const subtitleTracks = streams
        .filter((s) => s.codec_type === 'subtitle' && typeof s.index === 'number')
        .slice(0, 20)
        .map((s) => {
          const codec = typeof s.codec_name === 'string' ? s.codec_name.toLowerCase() : null;
          return {
            streamIndex: s.index!,
            language: typeof s.tags?.language === 'string' ? s.tags.language : null,
            title: typeof s.tags?.title === 'string' ? s.tags.title : null,
            codec,
            isTextBased: codec ? TEXT_SUBTITLE_CODECS.has(codec) : false,
          };
        });
      res.json({
        duration: Number.isFinite(sec) && sec > 0 ? sec : null,
        audioTracks,
        subtitleTracks,
      });
    } catch {
      res.json({ duration: null, audioTracks: [], subtitleTracks: [] });
    }
  });

  res.on('close', () => {
    if (!res.writableEnded && !settled) {
      settled = true;
      clearTimeout(timeout);
      probe.kill('SIGKILL');
    }
  });
});

app.get('/api/drive/subtitle/:ticket/:streamIndex', (req, res) => {
  const ticket = String(req.params.ticket ?? '').trim();
  const entry = getValidDriveTicket(ticket);

  if (!entry) {
    res.status(401).json({ error: 'Stream session expired.' });
    return;
  }

  const streamIndex = Number.parseInt(String(req.params.streamIndex ?? ''), 10);
  if (!Number.isInteger(streamIndex) || streamIndex < 0 || streamIndex > 64) {
    res.status(400).json({ error: 'Invalid subtitle stream index.' });
    return;
  }

  const driveUrl = buildDriveMediaDownloadUrl(entry.fileId);
  const ff = spawn(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-headers',
      `Authorization: Bearer ${entry.accessToken}\r\n`,
      '-i',
      driveUrl,
      '-map',
      `0:${streamIndex}`,
      '-f',
      'webvtt',
      'pipe:1',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );

  let sentFirstByte = false;
  const timeout = setTimeout(() => {
    if (!ff.killed) ff.kill('SIGKILL');
    if (!res.headersSent) {
      res.status(504).end();
    } else if (!res.writableEnded) {
      res.end();
    }
  }, 25_000);

  ff.stdout.on('data', (chunk: Buffer) => {
    if (!sentFirstByte) {
      sentFirstByte = true;
      res.status(200);
      res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
      res.setHeader('Cache-Control', 'private, max-age=600');
    }
    if (!res.writableEnded) {
      res.write(chunk);
    }
  });

  ff.on('error', () => {
    clearTimeout(timeout);
    if (!res.headersSent) {
      res.status(502).end();
    } else if (!res.writableEnded) {
      res.end();
    }
  });

  ff.on('close', () => {
    clearTimeout(timeout);
    if (!sentFirstByte && !res.headersSent) {
      res.status(422).end();
      return;
    }
    if (!res.writableEnded) {
      res.end();
    }
  });

  res.on('close', () => {
    clearTimeout(timeout);
    if (!res.writableEnded && !ff.killed) {
      ff.kill('SIGKILL');
    }
  });
});

const driveThumbCache = new Map<string, { buf: Buffer; expiresAt: number }>();

app.get('/api/drive/thumb/:ticket', (req, res) => {
  const ticket = String(req.params.ticket ?? '').trim();
  const entry = getValidDriveTicket(ticket);

  if (!entry) {
    res.status(401).end();
    return;
  }

  const seekSeconds = Math.floor(sanitizeSeekStartSeconds(req.query.t) / 4) * 4;
  const cacheKey = `${entry.fileId}:${seekSeconds}`;
  const cached = driveThumbCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=600');
    res.send(cached.buf);
    return;
  }

  const driveUrl = buildDriveMediaDownloadUrl(entry.fileId);
  const ff = spawn(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-headers',
      `Authorization: Bearer ${entry.accessToken}\r\n`,
      '-ss',
      String(seekSeconds),
      '-i',
      driveUrl,
      '-frames:v',
      '1',
      '-vf',
      'scale=240:-1',
      '-q:v',
      '5',
      '-f',
      'image2',
      '-vcodec',
      'mjpeg',
      'pipe:1',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );

  const chunks: Buffer[] = [];
  let totalBytes = 0;

  const timeout = setTimeout(() => {
    if (!ff.killed) ff.kill('SIGKILL');
    if (!res.headersSent) res.status(504).end();
  }, 12_000);

  ff.stdout.on('data', (chunk: Buffer) => {
    totalBytes += chunk.length;
    if (totalBytes <= 250_000) {
      chunks.push(chunk);
    }
  });

  ff.on('error', () => {
    clearTimeout(timeout);
    if (!res.headersSent) res.status(502).end();
  });

  ff.on('close', () => {
    clearTimeout(timeout);
    if (res.headersSent) return;
    if (chunks.length === 0) {
      res.status(404).end();
      return;
    }
    const buf = Buffer.concat(chunks);
    if (driveThumbCache.size >= 160) {
      const oldestKey = driveThumbCache.keys().next().value;
      if (oldestKey) driveThumbCache.delete(oldestKey);
    }
    driveThumbCache.set(cacheKey, {
      buf,
      expiresAt: Date.now() + 10 * 60_000,
    });
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=600');
    res.send(buf);
  });

  res.on('close', () => {
    clearTimeout(timeout);
    if (!res.writableEnded && !ff.killed) {
      ff.kill('SIGKILL');
    }
  });
});

app.get('/api/drive/transcode/:ticket', (req, res) => {
  const ticket = String(req.params.ticket ?? '').trim();
  const entry = getValidDriveTicket(ticket);

  if (!entry) {
    res.status(401).json({ error: 'Stream session expired.' });
    return;
  }

  const startSeconds = sanitizeSeekStartSeconds(req.query.start);
  const rawAudio = req.query.audio !== undefined ? Number.parseInt(String(req.query.audio), 10) : NaN;
  const audioStreamIndex =
    Number.isInteger(rawAudio) && rawAudio >= 0 && rawAudio <= 64
      ? rawAudio
      : null;

  // Stop any previous active transcode for this ticket (e.g. rapid scrubbing)
  const existing = activeTranscodeProcs.get(ticket);
  if (existing && !existing.killed) {
    existing.kill('SIGKILL');
    activeTranscodeProcs.delete(ticket);
  }

  const driveUrl = buildDriveMediaDownloadUrl(entry.fileId);
  const args: string[] = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-reconnect',
    '1',
    '-reconnect_streamed',
    '1',
    '-reconnect_delay_max',
    '4',
    '-headers',
    `Authorization: Bearer ${entry.accessToken}\r\n`,
  ];

  if (startSeconds > 0) {
    args.push('-ss', String(startSeconds));
  }

  args.push(
    '-i',
    driveUrl,
    '-map',
    '0:v:0?',
    '-map',
    audioStreamIndex !== null ? `0:${audioStreamIndex}` : '0:a:0?',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-tune',
    'zerolatency',
    '-crf',
    '23',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-ac',
    '2',
    '-b:a',
    '160k',
    '-movflags',
    'frag_keyframe+empty_moov+default_base_moof',
    '-f',
    'mp4',
    'pipe:1'
  );

  const ff = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  activeTranscodeProcs.set(ticket, ff);

  let sentFirstByte = false;
  let stderrTail = '';

  ff.stderr.on('data', (chunk: Buffer) => {
    if (stderrTail.length < 2048) {
      stderrTail += chunk.toString('utf8');
    }
  });

  ff.stdout.on('data', (chunk: Buffer) => {
    if (!sentFirstByte) {
      sentFirstByte = true;
      res.status(200);
      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Content-Disposition', 'inline');
    }
    if (!res.writableEnded) {
      const ok = res.write(chunk);
      if (!ok) {
        ff.stdout.pause();
        res.once('drain', () => {
          if (!ff.killed) ff.stdout.resume();
        });
      }
    }
  });

  ff.on('error', (err) => {
    if (activeTranscodeProcs.get(ticket) === ff) {
      activeTranscodeProcs.delete(ticket);
    }
    console.error('GET /api/drive/transcode/:ticket spawn error:', err);
    if (!res.headersSent) {
      res.status(502).json({ error: 'Live transcoding is unavailable.' });
    } else if (!res.writableEnded) {
      res.end();
    }
  });

  ff.on('close', (code) => {
    if (activeTranscodeProcs.get(ticket) === ff) {
      activeTranscodeProcs.delete(ticket);
    }
    if (!sentFirstByte && !res.headersSent) {
      if (stderrTail.trim()) {
        console.error('FFmpeg transcode exited before output:', code, stderrTail.trim());
      }
      res.status(502).json({ error: 'Unable to transcode video stream.' });
      return;
    }
    if (!res.writableEnded) {
      res.end();
    }
  });

  res.on('close', () => {
    if (!res.writableEnded) {
      if (activeTranscodeProcs.get(ticket) === ff) {
        activeTranscodeProcs.delete(ticket);
      }
      if (!ff.killed) {
        ff.kill('SIGKILL');
      }
    }
  });
});

async function startServer() {
  // Serve GitHub Pages landing & interactive demo site locally at /docs
  const docsPath = path.resolve(__dirname, 'docs');
  app.use('/docs', express.static(docsPath));

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`REPLAY server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();

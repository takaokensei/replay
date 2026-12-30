import type { Express, Request, Response } from 'express';
import {
  ANIME_GENRES,
  GENRES,
  isSafeCoverUrl,
  type GameFormInput,
  type GameStatus,
  type MediaType,
} from '../src/lib/games-logic.ts';
import { asPlainObject, readResponseTextWithLimit } from './apiSecurity.ts';

const IMDB_GRAPHQL_ENDPOINT = 'https://caching.graphql.imdb.com/';
const IMDB_ALLOWED_HOSTS = new Set(['www.imdb.com', 'imdb.com', 'm.imdb.com']);
const IMDB_REQUEST_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const MAX_IMDB_IMPORT_ITEMS = 1000;
const IMDB_PAGE_SIZE = 250;

export type ImdbTargetMedia = 'auto' | 'anime' | 'game';

export interface ParsedImdbTarget {
  kind: 'list' | 'user-watchlist';
  id: string;
}

export interface ImdbGraphQlTitleNode {
  id?: string;
  titleText?: { text?: string | null } | null;
  originalTitleText?: { text?: string | null } | null;
  releaseYear?: { year?: number | null } | null;
  titleType?: { id?: string | null; text?: string | null } | null;
  ratingsSummary?: { aggregateRating?: number | null } | null;
  primaryImage?: { url?: string | null } | null;
  titleGenres?: {
    genres?: Array<{ genre?: { text?: string | null } | null }> | null;
  } | null;
  episodes?: {
    episodes?: { total?: number | null } | null;
  } | null;
}

/**
 * Strictly parses an IMDb list URL/ID (`ls...`) or user/watchlist URL/ID (`ur...`).
 * Never passes user-supplied URLs to `fetch`; extracts only validated IMDb IDs.
 */
export function parseImdbTarget(rawInput: string): ParsedImdbTarget | null {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > 400) return null;

  // Bare list ID: ls599752691
  const bareList = trimmed.match(/^(ls\d{5,15})$/i);
  if (bareList) {
    return { kind: 'list', id: bareList[1].toLowerCase() };
  }

  // Bare user ID: ur203927702
  const bareUser = trimmed.match(/^(ur\d{4,15})$/i);
  if (bareUser) {
    return { kind: 'user-watchlist', id: bareUser[1].toLowerCase() };
  }

  let parsedUrl: URL;
  try {
    const withProtocol = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    parsedUrl = new URL(withProtocol);
  } catch {
    return null;
  }

  if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
    return null;
  }

  const host = parsedUrl.hostname.toLowerCase();
  if (!IMDB_ALLOWED_HOSTS.has(host)) {
    return null;
  }

  const pathname = parsedUrl.pathname;
  // Supports localized URLs such as /pt/list/ls599752691/ and /list/ls599752691/
  const listMatch = pathname.match(/\/list\/(ls\d{5,15})(?:\/|$)/i);
  if (listMatch) {
    return { kind: 'list', id: listMatch[1].toLowerCase() };
  }

  // Supports /user/ur203927702/, /pt/user/ur203927702/watchlist/
  const userMatch = pathname.match(/\/user\/(ur\d{4,15})(?:\/|$)/i);
  if (userMatch) {
    return { kind: 'user-watchlist', id: userMatch[1].toLowerCase() };
  }

  return null;
}

/**
 * Downscales huge raw Amazon CDN IMDb poster URLs (`._V1_.jpg`) to crisp
 * 480px wide posters (`._V1_QL75_UX480_.jpg`) so large lists load rapidly.
 */
export function optimizeImdbPosterUrl(rawUrl?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith('https://') || !isSafeCoverUrl(trimmed)) return null;
  const optimized = trimmed.includes('._V1_.jpg')
    ? trimmed.replace('._V1_.jpg', '._V1_QL75_UX480_.jpg')
    : trimmed;
  return isSafeCoverUrl(optimized) ? optimized : null;
}

export function mapImdbGenresToReplayGenre(
  rawGenres: string[],
  mediaType: MediaType
): string {
  const cleaned = rawGenres
    .map((g) => g.trim().toLowerCase())
    .filter(Boolean);

  if (mediaType === 'anime') {
    // Prefer specific genre over generic "Animation" when available
    const specific = cleaned.filter((g) => g !== 'animation');
    const candidates = specific.length > 0 ? specific : cleaned;

    for (const g of candidates) {
      if (g.includes('sci-fi') || g.includes('science fiction'))
        return 'Ficção Científica';
      if (g.includes('fantasy')) return 'Fantasia';
      if (g.includes('action')) return 'Ação';
      if (g.includes('adventure')) return 'Aventura';
      if (g.includes('comedy')) return 'Comédia';
      if (g.includes('romance')) return 'Romance';
      if (g.includes('mystery')) return 'Mistério';
      if (g.includes('thriller')) return 'Suspense';
      if (g.includes('horror')) return 'Terror';
      if (g.includes('drama')) return 'Drama';
      if (g.includes('sport')) return 'Esportes';
      if (g.includes('slice of life')) return 'Slice of Life';
      if (g.includes('mecha')) return 'Mecha';
    }
    return ANIME_GENRES[0]; // 'Ação'
  }

  for (const g of cleaned) {
    if (g.includes('rpg') || g.includes('fantasy')) return 'RPG';
    if (g.includes('action')) return 'Ação';
    if (g.includes('adventure')) return 'Aventura';
    if (g.includes('strategy')) return 'Estratégia';
    if (g.includes('horror') || g.includes('thriller')) return 'Terror';
    if (g.includes('sport')) return 'Esporte';
    if (g.includes('puzzle') || g.includes('mystery')) return 'Puzzle';
  }
  return GENRES[0];
}

export function inferImdbNodeMediaType(
  node: ImdbGraphQlTitleNode,
  targetMedia: ImdbTargetMedia,
  listName?: string | null
): MediaType {
  if (targetMedia === 'anime') return 'anime';
  if (targetMedia === 'game') return 'game';

  const typeId = (node.titleType?.id ?? '').toLowerCase();
  if (typeId === 'videogame') return 'game';

  const listLabel = (listName ?? '').toLowerCase();
  if (/\banime|\bova|\bmanga|\bshonen|\bseinen/.test(listLabel)) {
    return 'anime';
  }

  const genres = (node.titleGenres?.genres ?? [])
    .map((g) => g?.genre?.text?.toLowerCase() ?? '')
    .filter(Boolean);
  if (genres.includes('animation')) {
    return 'anime';
  }

  // IMDb titles are overwhelmingly TV series / movies; default non-games to anime
  // when imported into REPLAY's IMDb anime/media pipeline.
  return 'anime';
}

export function mapImdbTitleNodeToLibraryInput(
  node: ImdbGraphQlTitleNode,
  options: {
    targetMedia: ImdbTargetMedia;
    defaultStatus: GameStatus;
    listName?: string | null;
  }
): GameFormInput | null {
  const title = (
    node.titleText?.text ||
    node.originalTitleText?.text ||
    ''
  ).trim();
  if (!title) return null;

  const mediaType = inferImdbNodeMediaType(
    node,
    options.targetMedia,
    options.listName
  );
  const currentYear = new Date().getFullYear();
  const rawYear = node.releaseYear?.year;
  const releaseYear =
    typeof rawYear === 'number' && rawYear >= 1970 && rawYear <= 2032
      ? Math.round(rawYear)
      : currentYear;

  const rawGenres = (node.titleGenres?.genres ?? [])
    .map((g) => g?.genre?.text ?? '')
    .filter((t): t is string => Boolean(t && t.trim()));

  const totalEpisodesRaw = node.episodes?.episodes?.total;
  const totalEpisodes =
    mediaType === 'anime' &&
    typeof totalEpisodesRaw === 'number' &&
    totalEpisodesRaw > 0 &&
    totalEpisodesRaw < 50000
      ? Math.round(totalEpisodesRaw)
      : null;

  const imdbScore = node.ratingsSummary?.aggregateRating;
  const typeLabel = node.titleType?.text?.trim() || '';
  const origTitle = node.originalTitleText?.text?.trim() || '';
  const summaryParts: string[] = [];
  if (origTitle && origTitle.toLowerCase() !== title.toLowerCase()) {
    summaryParts.push(origTitle);
  }
  if (typeLabel) summaryParts.push(typeLabel);
  if (typeof imdbScore === 'number' && Number.isFinite(imdbScore)) {
    summaryParts.push(`IMDb ${imdbScore.toFixed(1)}/10`);
  }

  const status = options.defaultStatus;
  const episodesWatched =
    mediaType === 'anime' && status === 'completed' && totalEpisodes
      ? totalEpisodes
      : 0;

  return {
    title: title.slice(0, 120),
    developer: 'IMDb',
    platform: mediaType === 'anime' ? 'IMDb' : 'PC',
    genre: mapImdbGenresToReplayGenre(rawGenres, mediaType),
    releaseYear,
    status,
    rating: null,
    hoursPlayed:
      mediaType === 'anime' && episodesWatched > 0
        ? Math.max(1, Math.round((episodesWatched * 24) / 60))
        : 0,
    isFavorite: false,
    coverUrl: optimizeImdbPosterUrl(node.primaryImage?.url),
    accentTone: 'slate',
    summary: summaryParts.join(' · ').slice(0, 300),
    notes: '',
    sessions: [],
    goals: [],
    achievements: [],
    mediaType,
    episodesWatched,
    totalEpisodes,
    externalId: node.id ? `imdb:${node.id.slice(0, 24)}` : null,
  };
}

const IMDB_LIST_PAGE_QUERY = `query ReplayImdbList($id: ID!, $first: Int!, $after: ID) {
  list(id: $id) {
    id
    name { originalText }
    author { userId username { text } }
    items(first: $first, after: $after) {
      total
      pageInfo { hasNextPage endCursor }
      edges {
        node {
          listItem {
            __typename
            ... on Title {
              id
              titleText { text }
              originalTitleText { text }
              releaseYear { year }
              titleType { id text }
              ratingsSummary { aggregateRating }
              primaryImage { url }
              titleGenres { genres { genre { text } } }
              episodes { episodes(first: 1) { total } }
            }
          }
        }
      }
    }
  }
}`;

const IMDB_WATCHLIST_RESOLVE_QUERY = `query ReplayImdbWatchlist($userId: ID!) {
  predefinedList(classType: WATCH_LIST, userId: $userId) {
    id
    name { originalText }
    items(first: 1) { total }
  }
}`;

interface ImdbListGraphResponse {
  data?: {
    list?: {
      id?: string;
      name?: { originalText?: string | null } | null;
      author?: {
        userId?: string | null;
        username?: { text?: string | null } | null;
      } | null;
      items?: {
        total?: number;
        pageInfo?: { hasNextPage?: boolean; endCursor?: string | null } | null;
        edges?: Array<{
          node?: {
            listItem?: ({ __typename?: string } & ImdbGraphQlTitleNode) | null;
          } | null;
        }> | null;
      } | null;
    } | null;
    predefinedList?: {
      id?: string;
      name?: { originalText?: string | null } | null;
      items?: { total?: number } | null;
    } | null;
  };
  errors?: Array<{
    message?: string;
    extensions?: { code?: string };
  }>;
}

async function queryImdbGraphQl(
  query: string,
  variables: Record<string, unknown>
): Promise<ImdbListGraphResponse> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 14000);
  try {
    const response = await fetch(IMDB_GRAPHQL_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': IMDB_REQUEST_UA,
        'x-imdb-client-name': 'imdb-web-next',
      },
      body: JSON.stringify({ query, variables }),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`IMDb retornou HTTP ${response.status}.`);
    }
    const rawJson = await readResponseTextWithLimit(response, 5 * 1024 * 1024);
    if (!rawJson) {
      throw new Error('Resposta do IMDb excedeu o limite permitido.');
    }
    return JSON.parse(rawJson) as ImdbListGraphResponse;
  } finally {
    clearTimeout(timeout);
  }
}

export function registerImdbImportRoutes(app: Express): void {
  app.post('/api/import/imdb', async (req: Request, res: Response) => {
    try {
      const body = asPlainObject(req.body);
      if (!body) {
        res.status(400).json({ error: 'Corpo JSON inválido.' });
        return;
      }
      const rawSourceCandidate = body.url ?? body.input ?? body.source;
      const rawSource =
        typeof rawSourceCandidate === 'string'
          ? rawSourceCandidate.trim().slice(0, 512)
          : '';
      const target = parseImdbTarget(rawSource);

      if (!target) {
        res.status(400).json({
          error:
            'Informe uma URL pública de lista do IMDb (ex: imdb.com/pt/list/ls599752691/), um ID de lista (ls...) ou um ID de usuário (ur...).',
        });
        return;
      }

      const rawMedia =
        typeof body.mediaType === 'string'
          ? body.mediaType.trim().toLowerCase()
          : 'auto';
      const targetMedia: ImdbTargetMedia =
        rawMedia === 'anime' || rawMedia === 'game' ? rawMedia : 'auto';

      const rawStatus =
        typeof body.defaultStatus === 'string'
          ? body.defaultStatus.trim()
          : 'wishlist';
      const allowedStatuses: GameStatus[] = [
        'playing',
        'completed',
        'wishlist',
        'paused',
        'dropped',
      ];
      const defaultStatus: GameStatus = allowedStatuses.includes(
        rawStatus as GameStatus
      )
        ? (rawStatus as GameStatus)
        : 'wishlist';

      let listId = target.id;
      let resolvedListName: string | null = null;

      if (target.kind === 'user-watchlist') {
        const wlPayload = await queryImdbGraphQl(IMDB_WATCHLIST_RESOLVE_QUERY, {
          userId: target.id,
        });
        const forbidden = wlPayload.errors?.some(
          (e) => e.extensions?.code === 'FORBIDDEN'
        );
        if (forbidden || !wlPayload.data?.predefinedList?.id) {
          res.status(403).json({
            error:
              'A Watchlist deste usuário do IMDb é privada ou não foi encontrada. Torne a lista pública no IMDb, cole o link de uma lista específica (ls...) ou importe o CSV exportado do IMDb.',
          });
          return;
        }
        listId = wlPayload.data.predefinedList.id;
        resolvedListName =
          wlPayload.data.predefinedList.name?.originalText ?? 'IMDb Watchlist';
      }

      const nodes: ImdbGraphQlTitleNode[] = [];
      let cursor: string | null = null;
      let totalFound = 0;
      let authorUsername: string | null = null;
      const maxPages = Math.ceil(MAX_IMDB_IMPORT_ITEMS / IMDB_PAGE_SIZE);

      for (let page = 0; page < maxPages; page += 1) {
        const payload = await queryImdbGraphQl(IMDB_LIST_PAGE_QUERY, {
          id: listId,
          first: IMDB_PAGE_SIZE,
          after: cursor,
        });

        const list = payload.data?.list;
        if (!list) {
          const forbidden = payload.errors?.some(
            (e) => e.extensions?.code === 'FORBIDDEN'
          );
          if (page === 0) {
            res.status(forbidden ? 403 : 404).json({
              error: forbidden
                ? 'Esta lista do IMDb está privada. Torne-a pública ou exporte o arquivo CSV pelo IMDb e importe na aba Arquivo.'
                : 'Lista do IMDb não encontrada. Verifique o link ou o código ls...',
            });
            return;
          }
          break;
        }

        if (page === 0) {
          resolvedListName =
            list.name?.originalText?.trim() || resolvedListName || listId;
          authorUsername = list.author?.username?.text?.trim() || null;
          totalFound = list.items?.total ?? 0;
        }

        const edges = list.items?.edges ?? [];
        for (const edge of edges) {
          const item = edge?.node?.listItem;
          if (!item || item.__typename !== 'Title') continue;
          nodes.push(item);
          if (nodes.length >= MAX_IMDB_IMPORT_ITEMS) break;
        }

        const hasNext = Boolean(list.items?.pageInfo?.hasNextPage);
        const endCursor = list.items?.pageInfo?.endCursor ?? null;
        if (!hasNext || !endCursor || nodes.length >= MAX_IMDB_IMPORT_ITEMS) {
          break;
        }
        cursor = endCursor;
      }

      const mapped: GameFormInput[] = [];
      for (const node of nodes) {
        const entry = mapImdbTitleNodeToLibraryInput(node, {
          targetMedia,
          defaultStatus,
          listName: resolvedListName,
        });
        if (entry) mapped.push(entry);
      }

      if (mapped.length === 0) {
        res.status(404).json({
          error:
            'Nenhum título encontrado nesta lista do IMDb. Verifique se a lista contém filmes, séries ou animes públicos.',
        });
        return;
      }

      res.json({
        listId,
        listName: resolvedListName || listId,
        authorUsername,
        totalFound: totalFound || mapped.length,
        games: mapped,
      });
    } catch (error) {
      console.error('POST /api/import/imdb error:', error);
      res.status(502).json({
        error:
          'Não foi possível consultar o IMDb agora. Você também pode exportar o CSV da lista no IMDb e importar direto na aba Arquivo.',
      });
    }
  });
}

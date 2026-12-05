import 'dotenv/config';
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
  buildSteamHeroUrl,
  buildSteamLibraryCoverUrl,
  GAME_STATUS_LIST,
  GENRES,
  isSafeCoverUrl,
  sanitizeAchievements,
  sanitizeGoals,
  sanitizeSessions,
  validateGameInput,
  type CatalogGameDetails,
  type CatalogSearchResult,
  type GameAchievement,
  type GameFormInput,
  type GameStatus,
} from './src/lib/games-logic.ts';
import { buildReplayExportPayload } from './src/lib/import-export.ts';
import { parseAllowedCorsOrigins } from './src/lib/api.ts';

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

app.use(express.json({ limit: '2mb' }));

const catalogSearchCache = new Map<
  string,
  { expiresAt: number; results: CatalogSearchResult[] }
>();

const catalogDetailsCache = new Map<
  number,
  { expiresAt: number; details: CatalogGameDetails }
>();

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
    for (const item of rawGames.slice(0, 250)) {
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

async function startServer() {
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

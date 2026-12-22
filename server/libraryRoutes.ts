import type { Express } from 'express';
import { requireAuth, type AuthRequest } from '../src/middleware/auth.ts';
import { getOrCreateUser } from '../src/db/users.ts';
import {
  bulkUpdateFavoritesForUser,
  createGameForUser,
  createGamesBulkForUser,
  deleteGameForUser,
  deleteProfileGamesForUser,
  listGamesForUser,
  updateGameForUser,
} from '../src/db/games.ts';
import { sanitizeProfileId } from '../src/lib/profile-library.ts';
import {
  GAME_STATUS_LIST,
  isSafeCoverUrl,
  sanitizeAchievements,
  sanitizeGoals,
  sanitizeSessions,
  validateGameInput,
  type GameFormInput,
  type GameStatus,
} from '../src/lib/games-logic.ts';
import { buildReplayExportPayload } from '../src/lib/import-export.ts';
import { parsePositiveIntId } from './apiSecurity.ts';

export function sanitizeIncomingGameBody(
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

export const MAX_PATCH_FIELD_LENGTHS = {
  title: 120,
  developer: 120,
  platform: 80,
  genre: 80,
  accentTone: 32,
  summary: 2000,
  notes: 8000,
  externalId: 80,
} as const;

export function sanitizeIncomingGamePatch(
  body: Record<string, unknown>
): { patch?: Partial<GameFormInput>; error?: string } {
  const patch: Partial<GameFormInput> = {};

  if (body.title !== undefined) {
    const title = String(body.title).trim();
    if (!title || title.length > MAX_PATCH_FIELD_LENGTHS.title) {
      return { error: 'Título inválido.' };
    }
    patch.title = title;
  }

  if (body.developer !== undefined) {
    const dev = String(body.developer).trim();
    if (!dev || dev.length > MAX_PATCH_FIELD_LENGTHS.developer) {
      return { error: 'Desenvolvedora inválida.' };
    }
    patch.developer = dev;
  }

  if (body.platform !== undefined) {
    const platform = String(body.platform).trim();
    if (platform.length > MAX_PATCH_FIELD_LENGTHS.platform) {
      return { error: 'Plataforma inválida.' };
    }
    patch.platform = platform;
  }

  if (body.genre !== undefined) {
    const genre = String(body.genre).trim();
    if (genre.length > MAX_PATCH_FIELD_LENGTHS.genre) {
      return { error: 'Gênero inválido.' };
    }
    patch.genre = genre;
  }

  if (body.releaseYear !== undefined) {
    const year = Number(body.releaseYear);
    if (!Number.isInteger(year) || year < 1970 || year > 2035) {
      return { error: 'Ano de lançamento inválido.' };
    }
    patch.releaseYear = year;
  }

  if (body.status !== undefined) {
    const status = String(body.status) as GameStatus;
    if (!GAME_STATUS_LIST.includes(status)) {
      return { error: 'Status inválido.' };
    }
    patch.status = status;
  }

  if (body.rating !== undefined) {
    if (body.rating === null || body.rating === '') {
      patch.rating = null;
    } else {
      const rating = Number(body.rating);
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        return { error: 'Avaliação deve ser entre 1 e 5.' };
      }
      patch.rating = rating;
    }
  }

  if (body.hoursPlayed !== undefined) {
    const hours = Number(body.hoursPlayed);
    if (!Number.isFinite(hours) || hours < 0 || hours > 99999) {
      return { error: 'Horas jogadas inválidas.' };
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
        : String(body.coverUrl).trim();
    if (!isSafeCoverUrl(coverUrl)) {
      return { error: 'URL de capa inválida.' };
    }
    patch.coverUrl = coverUrl;
  }

  if (body.accentTone !== undefined) {
    const tone = String(body.accentTone).trim();
    if (tone.length > MAX_PATCH_FIELD_LENGTHS.accentTone) {
      return { error: 'Tom de destaque inválido.' };
    }
    patch.accentTone = tone || 'slate';
  }

  if (body.summary !== undefined) {
    const summary = String(body.summary);
    if (summary.length > MAX_PATCH_FIELD_LENGTHS.summary) {
      return { error: 'Sinopse excede o limite permitido.' };
    }
    patch.summary = summary;
  }

  if (body.notes !== undefined) {
    const notes = String(body.notes);
    if (notes.length > MAX_PATCH_FIELD_LENGTHS.notes) {
      return { error: 'Notas excedem o limite permitido.' };
    }
    patch.notes = notes;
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
      return { error: 'Número de episódios inválido.' };
    }
    patch.episodesWatched = Math.round(ep);
  }

  if (body.totalEpisodes !== undefined) {
    if (body.totalEpisodes === null || body.totalEpisodes === '') {
      patch.totalEpisodes = null;
    } else {
      const totalEp = Number(body.totalEpisodes);
      if (!Number.isFinite(totalEp) || totalEp < 1 || totalEp > 99999) {
        return { error: 'Total de episódios inválido.' };
      }
      patch.totalEpisodes = Math.round(totalEp);
    }
  }

  if (body.externalId !== undefined) {
    patch.externalId =
      body.externalId === null || body.externalId === ''
        ? null
        : String(body.externalId).trim().slice(0, MAX_PATCH_FIELD_LENGTHS.externalId);
  }

  return { patch };
}

async function resolveDbUser(req: AuthRequest) {
  if (!req.user?.uid) {
    throw new Error('Usuário não autenticado.');
  }
  const email = req.user.email || `${req.user.uid}@replay.local`;
  return getOrCreateUser(req.user.uid, email, req.user.name ?? null);
}

function resolveRequestProfileId(req: AuthRequest): string {
  const headerVal = req.header('x-replay-profile-id');
  return sanitizeProfileId(headerVal);
}

/**
 * Registers all authenticated library CRUD, bulk import/export, and profile isolation routes.
 */
export function registerLibraryRoutes(app: Express): void {
  app.get('/api/games', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await resolveDbUser(req);
      const profileId = resolveRequestProfileId(req);
      const items = await listGamesForUser(dbUser.id, profileId);
      res.json({ games: items });
    } catch (error) {
      console.error('GET /api/games error:', error);
      res.status(500).json({ error: 'Não foi possível carregar sua biblioteca.' });
    }
  });

  app.get('/api/games/export', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await resolveDbUser(req);
      const profileId = resolveRequestProfileId(req);
      const items = await listGamesForUser(dbUser.id, profileId);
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
        res.status(400).json({ error: 'Nenhum título enviado para importação.' });
        return;
      }

      const validInputs: GameFormInput[] = [];
      for (const item of rawGames.slice(0, 1000)) {
        if (!item || typeof item !== 'object') continue;
        const sanitized = sanitizeIncomingGameBody(item as Record<string, unknown>);
        if (sanitized.input) {
          validInputs.push(sanitized.input);
        }
      }

      if (validInputs.length === 0) {
        res.status(400).json({ error: 'Nenhum título válido para importar.' });
        return;
      }

      const dbUser = await resolveDbUser(req);
      const profileId = resolveRequestProfileId(req);
      const created = await createGamesBulkForUser(dbUser.id, validInputs, profileId);
      res.status(201).json({ games: created, importedCount: created.length });
    } catch (error) {
      console.error('POST /api/games/import error:', error);
      res.status(500).json({ error: 'Não foi possível concluir a importação.' });
    }
  });

  app.post('/api/games/favorites-sync', requireAuth, async (req: AuthRequest, res) => {
    try {
      const rawPatches = Array.isArray(req.body?.patches) ? req.body.patches : null;
      if (!rawPatches) {
        res.status(400).json({ error: 'Lista de favoritos inválida.' });
        return;
      }
      const validPatches = rawPatches
        .slice(0, 1000)
        .filter(
          (p: unknown): p is { id: number; isFavorite: boolean } =>
            Boolean(p) &&
            typeof p === 'object' &&
            Number.isInteger((p as { id?: unknown }).id) &&
            Number((p as { id: number }).id) > 0 &&
            typeof (p as { isFavorite?: unknown }).isFavorite === 'boolean'
        )
        .map((p: { id: number; isFavorite: boolean }) => ({
          id: p.id,
          isFavorite: p.isFavorite,
        }));

      const dbUser = await resolveDbUser(req);
      const profileId = resolveRequestProfileId(req);
      const updatedCount = await bulkUpdateFavoritesForUser(
        dbUser.id,
        validPatches,
        profileId
      );
      res.json({ updatedCount });
    } catch (error) {
      console.error('POST /api/games/favorites-sync error:', error);
      res.status(500).json({ error: 'Não foi possível sincronizar os favoritos.' });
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
      const profileId = resolveRequestProfileId(req);
      const created = await createGameForUser(dbUser.id, sanitized.input, profileId);
      res.status(201).json({ game: created });
    } catch (error) {
      console.error('POST /api/games error:', error);
      res.status(500).json({ error: 'Não foi possível adicionar o título.' });
    }
  });

  app.patch('/api/games/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const gameId = parsePositiveIntId(req.params.id);
      if (gameId === null) {
        res.status(400).json({ error: 'ID do jogo inválido.' });
        return;
      }

      const rawBody =
        req.body && typeof req.body === 'object' && !Array.isArray(req.body)
          ? (req.body as Record<string, unknown>)
          : {};
      const sanitized = sanitizeIncomingGamePatch(rawBody);
      if (!sanitized.patch) {
        res.status(400).json({ error: sanitized.error || 'Dados inválidos.' });
        return;
      }

      const dbUser = await resolveDbUser(req);
      const profileId = resolveRequestProfileId(req);
      const updated = await updateGameForUser(
        dbUser.id,
        gameId,
        sanitized.patch,
        profileId
      );
      if (!updated) {
        res.status(404).json({ error: 'Título não encontrado.' });
        return;
      }

      res.json({ game: updated });
    } catch (error) {
      console.error('PATCH /api/games/:id error:', error);
      res.status(500).json({ error: 'Não foi possível atualizar o título.' });
    }
  });

  app.delete('/api/games/profile/:profileId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const targetProfileId = sanitizeProfileId(String(req.params.profileId ?? ''));
      const dbUser = await resolveDbUser(req);
      const deletedCount = await deleteProfileGamesForUser(dbUser.id, targetProfileId);
      res.json({ deletedCount });
    } catch (error) {
      console.error('DELETE /api/games/profile/:profileId error:', error);
      res.status(500).json({ error: 'Não foi possível limpar a biblioteca do perfil.' });
    }
  });

  app.delete('/api/games/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const gameId = parsePositiveIntId(req.params.id);
      if (gameId === null) {
        res.status(400).json({ error: 'ID do título inválido.' });
        return;
      }

      const dbUser = await resolveDbUser(req);
      const profileId = resolveRequestProfileId(req);
      const deleted = await deleteGameForUser(dbUser.id, gameId, profileId);
      if (!deleted) {
        res.status(404).json({ error: 'Título não encontrado.' });
        return;
      }

      res.json({ deleted: true });
    } catch (error) {
      console.error('DELETE /api/games/:id error:', error);
      res.status(500).json({ error: 'Não foi possível remover o título.' });
    }
  });
}

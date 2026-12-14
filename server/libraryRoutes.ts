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
      const profileId = resolveRequestProfileId(req);
      const updated = await updateGameForUser(dbUser.id, gameId, patch, profileId);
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

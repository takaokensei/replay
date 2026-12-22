import { pool } from './index.ts';
import {
  ALL_INITIAL_SEEDS,
  parseJsonArraySafe,
  sanitizeAchievements,
  sanitizeGoals,
  sanitizeSessions,
  type GameFormInput,
  type GameItem,
  type GameStatus,
  type MediaType,
} from '../lib/games-logic.ts';
import {
  DEFAULT_LIBRARY_PROFILE_ID,
  sanitizeProfileId,
} from '../lib/profile-library.ts';

interface GameRow {
  id: number;
  user_id: number;
  profile_id: string;
  title: string;
  developer: string;
  platform: string;
  genre: string;
  release_year: number;
  status: string;
  rating: number | null;
  hours_played: number;
  is_favorite: boolean;
  cover_url: string | null;
  accent_tone: string;
  summary: string;
  notes: string;
  sessions_json: string;
  goals_json: string;
  achievements_json: string;
  media_type: string;
  episodes_watched: number;
  total_episodes: number | null;
  external_id: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

const GAME_SELECT_COLUMNS = `
  id, user_id, profile_id, title, developer, platform, genre, release_year,
  status, rating, hours_played, is_favorite, cover_url, accent_tone, summary,
  notes, sessions_json, goals_json, achievements_json, media_type,
  episodes_watched, total_episodes, external_id, created_at, updated_at
`;

const GAME_INSERT_COLUMNS = `
  user_id, profile_id, title, developer, platform, genre, release_year,
  status, rating, hours_played, is_favorite, cover_url, accent_tone, summary,
  notes, sessions_json, goals_json, achievements_json, media_type,
  episodes_watched, total_episodes, external_id, created_at, updated_at
`;

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapGameRowToItem(row: GameRow): GameItem {
  return {
    id: row.id,
    title: row.title,
    developer: row.developer,
    platform: row.platform,
    genre: row.genre,
    releaseYear: row.release_year,
    status: row.status as GameStatus,
    rating: row.rating,
    hoursPlayed: row.hours_played,
    isFavorite: row.is_favorite,
    coverUrl: row.cover_url,
    accentTone: row.accent_tone,
    summary: row.summary,
    notes: row.notes,
    sessions: parseJsonArraySafe(row.sessions_json, sanitizeSessions),
    goals: parseJsonArraySafe(row.goals_json, sanitizeGoals),
    achievements: parseJsonArraySafe(row.achievements_json, sanitizeAchievements),
    mediaType: (row.media_type === 'anime' ? 'anime' : 'game') as MediaType,
    episodesWatched: row.episodes_watched ?? 0,
    totalEpisodes: row.total_episodes ?? null,
    externalId: row.external_id ?? null,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function buildInsertTuple(
  userId: number,
  safeProfileId: string,
  input: GameFormInput,
  now: Date
): unknown[] {
  return [
    userId,
    safeProfileId,
    input.title.trim(),
    input.developer.trim(),
    input.platform.trim(),
    input.genre.trim(),
    input.releaseYear,
    input.status,
    input.rating,
    Math.max(0, Math.round(input.hoursPlayed)),
    Boolean(input.isFavorite),
    input.coverUrl ? input.coverUrl.trim() : null,
    input.accentTone ?? 'slate',
    input.summary.trim(),
    input.notes.trim(),
    JSON.stringify(sanitizeSessions(input.sessions ?? [])),
    JSON.stringify(sanitizeGoals(input.goals ?? [])),
    JSON.stringify(sanitizeAchievements(input.achievements ?? [])),
    input.mediaType === 'anime' ? 'anime' : 'game',
    Math.max(0, Math.round(input.episodesWatched ?? 0)),
    typeof input.totalEpisodes === 'number' && input.totalEpisodes > 0
      ? Math.round(input.totalEpisodes)
      : null,
    input.externalId ? input.externalId.trim().slice(0, 80) : null,
    now,
    now,
  ];
}

async function insertManyGames(rows: unknown[][]): Promise<GameItem[]> {
  if (rows.length === 0) return [];
  const colsPerRow = rows[0].length;
  const params: unknown[] = [];
  const valuePlaceholders: string[] = [];

  for (const row of rows) {
    const start = params.length + 1;
    const placeholders: string[] = [];
    for (let i = 0; i < colsPerRow; i++) {
      placeholders.push(`$${start + i}`);
    }
    valuePlaceholders.push(`(${placeholders.join(', ')})`);
    params.push(...row);
  }

  const result = await pool.query<GameRow>(
    `INSERT INTO games (${GAME_INSERT_COLUMNS})
     VALUES ${valuePlaceholders.join(', ')}
     RETURNING ${GAME_SELECT_COLUMNS}`,
    params
  );

  return result.rows.map(mapGameRowToItem);
}

export async function listGamesForUser(
  userId: number,
  profileId: string = DEFAULT_LIBRARY_PROFILE_ID
): Promise<GameItem[]> {
  const safeProfileId = sanitizeProfileId(profileId);
  try {
    const existing = await pool.query<GameRow>(
      `SELECT ${GAME_SELECT_COLUMNS}
       FROM games
       WHERE user_id = $1 AND profile_id = $2
       ORDER BY updated_at DESC, id DESC`,
      [userId, safeProfileId]
    );

    if (
      existing.rows.length === 0 &&
      safeProfileId === DEFAULT_LIBRARY_PROFILE_ID
    ) {
      const now = new Date();
      const seedRows = ALL_INITIAL_SEEDS.map((seed) =>
        buildInsertTuple(userId, safeProfileId, seed, now)
      );
      return await insertManyGames(seedRows);
    }

    return existing.rows.map(mapGameRowToItem);
  } catch (error) {
    console.error('Database query failed in listGamesForUser:', error);
    throw new Error('Não foi possível carregar sua biblioteca.', {
      cause: error,
    });
  }
}

export async function createGameForUser(
  userId: number,
  input: GameFormInput,
  profileId: string = DEFAULT_LIBRARY_PROFILE_ID
): Promise<GameItem> {
  const safeProfileId = sanitizeProfileId(profileId);
  try {
    const now = new Date();
    const [created] = await insertManyGames([
      buildInsertTuple(userId, safeProfileId, input, now),
    ]);
    return created;
  } catch (error) {
    console.error('Database query failed in createGameForUser:', error);
    throw new Error('Não foi possível salvar o jogo.', { cause: error });
  }
}

export async function createGamesBulkForUser(
  userId: number,
  inputs: GameFormInput[],
  profileId: string = DEFAULT_LIBRARY_PROFILE_ID
): Promise<GameItem[]> {
  if (inputs.length === 0) return [];
  const safeProfileId = sanitizeProfileId(profileId);
  try {
    const now = new Date();
    const rows = inputs.map((input) =>
      buildInsertTuple(userId, safeProfileId, input, now)
    );
    return await insertManyGames(rows);
  } catch (error) {
    console.error('Database query failed in createGamesBulkForUser:', error);
    throw new Error('Não foi possível importar os jogos.', { cause: error });
  }
}

export async function updateGameForUser(
  userId: number,
  gameId: number,
  patch: Partial<GameFormInput>,
  profileId: string = DEFAULT_LIBRARY_PROFILE_ID
): Promise<GameItem | null> {
  const safeProfileId = sanitizeProfileId(profileId);
  try {
    const setClauses: string[] = [];
    const params: unknown[] = [];

    const addField = (column: string, value: unknown) => {
      params.push(value);
      setClauses.push(`${column} = $${params.length}`);
    };

    addField('updated_at', new Date());
    if (patch.title !== undefined) addField('title', patch.title.trim());
    if (patch.developer !== undefined)
      addField('developer', patch.developer.trim());
    if (patch.platform !== undefined)
      addField('platform', patch.platform.trim());
    if (patch.genre !== undefined) addField('genre', patch.genre.trim());
    if (patch.releaseYear !== undefined)
      addField('release_year', patch.releaseYear);
    if (patch.status !== undefined) addField('status', patch.status);
    if (patch.rating !== undefined) addField('rating', patch.rating);
    if (patch.hoursPlayed !== undefined)
      addField('hours_played', Math.max(0, Math.round(patch.hoursPlayed)));
    if (patch.isFavorite !== undefined)
      addField('is_favorite', Boolean(patch.isFavorite));
    if (patch.coverUrl !== undefined)
      addField('cover_url', patch.coverUrl ? patch.coverUrl.trim() : null);
    if (patch.accentTone !== undefined)
      addField('accent_tone', patch.accentTone);
    if (patch.summary !== undefined) addField('summary', patch.summary.trim());
    if (patch.notes !== undefined) addField('notes', patch.notes.trim());
    if (patch.sessions !== undefined)
      addField('sessions_json', JSON.stringify(sanitizeSessions(patch.sessions)));
    if (patch.goals !== undefined)
      addField('goals_json', JSON.stringify(sanitizeGoals(patch.goals)));
    if (patch.achievements !== undefined)
      addField(
        'achievements_json',
        JSON.stringify(sanitizeAchievements(patch.achievements))
      );
    if (patch.mediaType !== undefined)
      addField('media_type', patch.mediaType === 'anime' ? 'anime' : 'game');
    if (patch.episodesWatched !== undefined)
      addField(
        'episodes_watched',
        Math.max(0, Math.round(patch.episodesWatched))
      );
    if (patch.totalEpisodes !== undefined)
      addField(
        'total_episodes',
        patch.totalEpisodes === null
          ? null
          : Math.max(1, Math.round(patch.totalEpisodes))
      );
    if (patch.externalId !== undefined)
      addField(
        'external_id',
        patch.externalId ? patch.externalId.trim().slice(0, 80) : null
      );

    params.push(gameId, userId, safeProfileId);
    const idParam = params.length - 2;
    const userParam = params.length - 1;
    const profileParam = params.length;

    const result = await pool.query<GameRow>(
      `UPDATE games
       SET ${setClauses.join(', ')}
       WHERE id = $${idParam} AND user_id = $${userParam} AND profile_id = $${profileParam}
       RETURNING ${GAME_SELECT_COLUMNS}`,
      params
    );

    return result.rows[0] ? mapGameRowToItem(result.rows[0]) : null;
  } catch (error) {
    console.error('Database query failed in updateGameForUser:', error);
    throw new Error('Não foi possível atualizar o jogo.', { cause: error });
  }
}

export async function bulkUpdateFavoritesForUser(
  userId: number,
  patches: Array<{ id: number; isFavorite: boolean }>,
  profileId: string = DEFAULT_LIBRARY_PROFILE_ID
): Promise<number> {
  if (patches.length === 0) return 0;
  const safeProfileId = sanitizeProfileId(profileId);
  try {
    const now = new Date();
    const toFav = patches
      .filter((p) => p.isFavorite && Number.isInteger(p.id) && p.id > 0)
      .map((p) => p.id);
    const toUnfav = patches
      .filter((p) => !p.isFavorite && Number.isInteger(p.id) && p.id > 0)
      .map((p) => p.id);

    let updatedCount = 0;
    if (toFav.length > 0) {
      const result = await pool.query<{ id: number }>(
        `UPDATE games
         SET is_favorite = TRUE, updated_at = $1
         WHERE user_id = $2 AND profile_id = $3 AND id = ANY($4::int[])
         RETURNING id`,
        [now, userId, safeProfileId, toFav]
      );
      updatedCount += result.rows.length;
    }
    if (toUnfav.length > 0) {
      const result = await pool.query<{ id: number }>(
        `UPDATE games
         SET is_favorite = FALSE, updated_at = $1
         WHERE user_id = $2 AND profile_id = $3 AND id = ANY($4::int[])
         RETURNING id`,
        [now, userId, safeProfileId, toUnfav]
      );
      updatedCount += result.rows.length;
    }
    return updatedCount;
  } catch (error) {
    console.error('Database query failed in bulkUpdateFavoritesForUser:', error);
    throw new Error('Não foi possível atualizar os favoritos.', { cause: error });
  }
}

export async function deleteGameForUser(
  userId: number,
  gameId: number,
  profileId: string = DEFAULT_LIBRARY_PROFILE_ID
): Promise<boolean> {
  const safeProfileId = sanitizeProfileId(profileId);
  try {
    const result = await pool.query<{ id: number }>(
      `DELETE FROM games
       WHERE id = $1 AND user_id = $2 AND profile_id = $3
       RETURNING id`,
      [gameId, userId, safeProfileId]
    );

    return result.rows.length > 0;
  } catch (error) {
    console.error('Database query failed in deleteGameForUser:', error);
    throw new Error('Não foi possível remover o jogo.', { cause: error });
  }
}

export async function deleteProfileGamesForUser(
  userId: number,
  profileId: string
): Promise<number> {
  const safeProfileId = sanitizeProfileId(profileId);
  if (safeProfileId === DEFAULT_LIBRARY_PROFILE_ID) return 0;
  try {
    const result = await pool.query<{ id: number }>(
      `DELETE FROM games
       WHERE user_id = $1 AND profile_id = $2
       RETURNING id`,
      [userId, safeProfileId]
    );
    return result.rows.length;
  } catch (error) {
    console.error('Database query failed in deleteProfileGamesForUser:', error);
    throw new Error('Não foi possível limpar a biblioteca do perfil.', {
      cause: error,
    });
  }
}

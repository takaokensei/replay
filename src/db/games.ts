import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from './index.ts';
import { games, type DbGame } from './schema.ts';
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

function mapDbGameToItem(row: DbGame): GameItem {
  return {
    id: row.id,
    title: row.title,
    developer: row.developer,
    platform: row.platform,
    genre: row.genre,
    releaseYear: row.releaseYear,
    status: row.status as GameStatus,
    rating: row.rating,
    hoursPlayed: row.hoursPlayed,
    isFavorite: row.isFavorite,
    coverUrl: row.coverUrl,
    accentTone: row.accentTone,
    summary: row.summary,
    notes: row.notes,
    sessions: parseJsonArraySafe(row.sessionsJson, sanitizeSessions),
    goals: parseJsonArraySafe(row.goalsJson, sanitizeGoals),
    achievements: parseJsonArraySafe(row.achievementsJson, sanitizeAchievements),
    mediaType: (row.mediaType === 'anime' ? 'anime' : 'game') as MediaType,
    episodesWatched: row.episodesWatched ?? 0,
    totalEpisodes: row.totalEpisodes ?? null,
    externalId: row.externalId ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listGamesForUser(
  userId: number,
  profileId: string = DEFAULT_LIBRARY_PROFILE_ID
): Promise<GameItem[]> {
  const safeProfileId = sanitizeProfileId(profileId);
  try {
    const existing = await db
      .select()
      .from(games)
      .where(and(eq(games.userId, userId), eq(games.profileId, safeProfileId)))
      .orderBy(desc(games.updatedAt), desc(games.id));

    if (existing.length === 0 && safeProfileId === DEFAULT_LIBRARY_PROFILE_ID) {
      const inserted = await db
        .insert(games)
        .values(
          ALL_INITIAL_SEEDS.map((seed) => ({
            userId,
            profileId: safeProfileId,
            title: seed.title,
            developer: seed.developer,
            platform: seed.platform,
            genre: seed.genre,
            releaseYear: seed.releaseYear,
            status: seed.status,
            rating: seed.rating,
            hoursPlayed: seed.hoursPlayed,
            isFavorite: seed.isFavorite,
            coverUrl: seed.coverUrl,
            accentTone: seed.accentTone,
            summary: seed.summary,
            notes: seed.notes,
            sessionsJson: JSON.stringify(seed.sessions ?? []),
            goalsJson: JSON.stringify(seed.goals ?? []),
            achievementsJson: JSON.stringify(seed.achievements ?? []),
            mediaType: seed.mediaType ?? 'game',
            episodesWatched: seed.episodesWatched ?? 0,
            totalEpisodes: seed.totalEpisodes ?? null,
            externalId: seed.externalId ?? null,
          }))
        )
        .returning();
      return inserted.map(mapDbGameToItem);
    }

    return existing.map(mapDbGameToItem);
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
    const [created] = await db
      .insert(games)
      .values({
        userId,
        profileId: safeProfileId,
        title: input.title.trim(),
        developer: input.developer.trim(),
        platform: input.platform.trim(),
        genre: input.genre.trim(),
        releaseYear: input.releaseYear,
        status: input.status,
        rating: input.rating,
        hoursPlayed: Math.max(0, Math.round(input.hoursPlayed)),
        isFavorite: Boolean(input.isFavorite),
        coverUrl: input.coverUrl ? input.coverUrl.trim() : null,
        accentTone: input.accentTone ?? 'slate',
        summary: input.summary.trim(),
        notes: input.notes.trim(),
        sessionsJson: JSON.stringify(sanitizeSessions(input.sessions ?? [])),
        goalsJson: JSON.stringify(sanitizeGoals(input.goals ?? [])),
        achievementsJson: JSON.stringify(
          sanitizeAchievements(input.achievements ?? [])
        ),
        mediaType: input.mediaType === 'anime' ? 'anime' : 'game',
        episodesWatched: Math.max(0, Math.round(input.episodesWatched ?? 0)),
        totalEpisodes:
          typeof input.totalEpisodes === 'number' && input.totalEpisodes > 0
            ? Math.round(input.totalEpisodes)
            : null,
        externalId: input.externalId ? input.externalId.trim().slice(0, 80) : null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    return mapDbGameToItem(created);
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
    const rows = inputs.map((input) => ({
      userId,
      profileId: safeProfileId,
      title: input.title.trim(),
      developer: input.developer.trim(),
      platform: input.platform.trim(),
      genre: input.genre.trim(),
      releaseYear: input.releaseYear,
      status: input.status,
      rating: input.rating,
      hoursPlayed: Math.max(0, Math.round(input.hoursPlayed)),
      isFavorite: Boolean(input.isFavorite),
      coverUrl: input.coverUrl ? input.coverUrl.trim() : null,
      accentTone: input.accentTone ?? 'slate',
      summary: input.summary.trim(),
      notes: input.notes.trim(),
      sessionsJson: JSON.stringify(sanitizeSessions(input.sessions ?? [])),
      goalsJson: JSON.stringify(sanitizeGoals(input.goals ?? [])),
      achievementsJson: JSON.stringify(
        sanitizeAchievements(input.achievements ?? [])
      ),
      mediaType: input.mediaType === 'anime' ? 'anime' : 'game',
      episodesWatched: Math.max(0, Math.round(input.episodesWatched ?? 0)),
      totalEpisodes:
        typeof input.totalEpisodes === 'number' && input.totalEpisodes > 0
          ? Math.round(input.totalEpisodes)
          : null,
      externalId: input.externalId ? input.externalId.trim().slice(0, 80) : null,
      createdAt: now,
      updatedAt: now,
    }));

    const inserted = await db.insert(games).values(rows).returning();
    return inserted.map(mapDbGameToItem);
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
    const updatePayload: Record<string, unknown> = {
      updatedAt: new Date(),
    };

    if (patch.title !== undefined) updatePayload.title = patch.title.trim();
    if (patch.developer !== undefined)
      updatePayload.developer = patch.developer.trim();
    if (patch.platform !== undefined)
      updatePayload.platform = patch.platform.trim();
    if (patch.genre !== undefined) updatePayload.genre = patch.genre.trim();
    if (patch.releaseYear !== undefined)
      updatePayload.releaseYear = patch.releaseYear;
    if (patch.status !== undefined) updatePayload.status = patch.status;
    if (patch.rating !== undefined) updatePayload.rating = patch.rating;
    if (patch.hoursPlayed !== undefined)
      updatePayload.hoursPlayed = Math.max(0, Math.round(patch.hoursPlayed));
    if (patch.isFavorite !== undefined)
      updatePayload.isFavorite = Boolean(patch.isFavorite);
    if (patch.coverUrl !== undefined)
      updatePayload.coverUrl = patch.coverUrl ? patch.coverUrl.trim() : null;
    if (patch.accentTone !== undefined)
      updatePayload.accentTone = patch.accentTone;
    if (patch.summary !== undefined)
      updatePayload.summary = patch.summary.trim();
    if (patch.notes !== undefined) updatePayload.notes = patch.notes.trim();
    if (patch.sessions !== undefined)
      updatePayload.sessionsJson = JSON.stringify(
        sanitizeSessions(patch.sessions)
      );
    if (patch.goals !== undefined)
      updatePayload.goalsJson = JSON.stringify(sanitizeGoals(patch.goals));
    if (patch.achievements !== undefined)
      updatePayload.achievementsJson = JSON.stringify(
        sanitizeAchievements(patch.achievements)
      );
    if (patch.mediaType !== undefined)
      updatePayload.mediaType = patch.mediaType === 'anime' ? 'anime' : 'game';
    if (patch.episodesWatched !== undefined)
      updatePayload.episodesWatched = Math.max(
        0,
        Math.round(patch.episodesWatched)
      );
    if (patch.totalEpisodes !== undefined)
      updatePayload.totalEpisodes =
        patch.totalEpisodes === null
          ? null
          : Math.max(1, Math.round(patch.totalEpisodes));
    if (patch.externalId !== undefined)
      updatePayload.externalId = patch.externalId
        ? patch.externalId.trim().slice(0, 80)
        : null;

    const [updated] = await db
      .update(games)
      .set(updatePayload)
      .where(
        and(
          eq(games.id, gameId),
          eq(games.userId, userId),
          eq(games.profileId, safeProfileId)
        )
      )
      .returning();

    return updated ? mapDbGameToItem(updated) : null;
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
      const rows = await db
        .update(games)
        .set({ isFavorite: true, updatedAt: now })
        .where(
          and(
            eq(games.userId, userId),
            eq(games.profileId, safeProfileId),
            inArray(games.id, toFav)
          )
        )
        .returning({ id: games.id });
      updatedCount += rows.length;
    }
    if (toUnfav.length > 0) {
      const rows = await db
        .update(games)
        .set({ isFavorite: false, updatedAt: now })
        .where(
          and(
            eq(games.userId, userId),
            eq(games.profileId, safeProfileId),
            inArray(games.id, toUnfav)
          )
        )
        .returning({ id: games.id });
      updatedCount += rows.length;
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
    const deleted = await db
      .delete(games)
      .where(
        and(
          eq(games.id, gameId),
          eq(games.userId, userId),
          eq(games.profileId, safeProfileId)
        )
      )
      .returning({ id: games.id });

    return deleted.length > 0;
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
    const deleted = await db
      .delete(games)
      .where(and(eq(games.userId, userId), eq(games.profileId, safeProfileId)))
      .returning({ id: games.id });
    return deleted.length;
  } catch (error) {
    console.error('Database query failed in deleteProfileGamesForUser:', error);
    throw new Error('Não foi possível limpar a biblioteca do perfil.', {
      cause: error,
    });
  }
}

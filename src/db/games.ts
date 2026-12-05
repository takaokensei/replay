import { and, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { games, type DbGame } from './schema.ts';
import {
  parseJsonArraySafe,
  sanitizeAchievements,
  sanitizeGoals,
  sanitizeSessions,
  SEED_GAMES,
  type GameFormInput,
  type GameItem,
  type GameStatus,
} from '../lib/games-logic.ts';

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
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listGamesForUser(userId: number): Promise<GameItem[]> {
  try {
    const existing = await db
      .select()
      .from(games)
      .where(eq(games.userId, userId))
      .orderBy(desc(games.updatedAt), desc(games.id));

    if (existing.length === 0) {
      const inserted = await db
        .insert(games)
        .values(
          SEED_GAMES.map((seed) => ({
            userId,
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
  input: GameFormInput
): Promise<GameItem> {
  try {
    const now = new Date();
    const [created] = await db
      .insert(games)
      .values({
        userId,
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
  inputs: GameFormInput[]
): Promise<GameItem[]> {
  if (inputs.length === 0) return [];
  try {
    const now = new Date();
    const rows = inputs.map((input) => ({
      userId,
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
  patch: Partial<GameFormInput>
): Promise<GameItem | null> {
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

    const [updated] = await db
      .update(games)
      .set(updatePayload)
      .where(and(eq(games.id, gameId), eq(games.userId, userId)))
      .returning();

    return updated ? mapDbGameToItem(updated) : null;
  } catch (error) {
    console.error('Database query failed in updateGameForUser:', error);
    throw new Error('Não foi possível atualizar o jogo.', { cause: error });
  }
}

export async function deleteGameForUser(
  userId: number,
  gameId: number
): Promise<boolean> {
  try {
    const deleted = await db
      .delete(games)
      .where(and(eq(games.id, gameId), eq(games.userId, userId)))
      .returning({ id: games.id });

    return deleted.length > 0;
  } catch (error) {
    console.error('Database query failed in deleteGameForUser:', error);
    throw new Error('Não foi possível remover o jogo.', { cause: error });
  }
}

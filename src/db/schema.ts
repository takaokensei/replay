import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const games = pgTable('games', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  profileId: text('profile_id').notNull().default('profile-default'),
  title: text('title').notNull(),
  developer: text('developer').notNull(),
  platform: text('platform').notNull(),
  genre: text('genre').notNull(),
  releaseYear: integer('release_year').notNull(),
  status: text('status').notNull().default('wishlist'),
  rating: integer('rating'),
  hoursPlayed: integer('hours_played').notNull().default(0),
  isFavorite: boolean('is_favorite').notNull().default(false),
  coverUrl: text('cover_url'),
  accentTone: text('accent_tone').notNull().default('slate'),
  summary: text('summary').notNull().default(''),
  notes: text('notes').notNull().default(''),
  sessionsJson: text('sessions_json').notNull().default('[]'),
  goalsJson: text('goals_json').notNull().default('[]'),
  achievementsJson: text('achievements_json').notNull().default('[]'),
  mediaType: text('media_type').notNull().default('game'),
  episodesWatched: integer('episodes_watched').notNull().default(0),
  totalEpisodes: integer('total_episodes'),
  externalId: text('external_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  games: many(games),
}));

export const gamesRelations = relations(games, ({ one }) => ({
  owner: one(users, {
    fields: [games.userId],
    references: [users.id],
  }),
}));

export type DbUser = typeof users.$inferSelect;
export type DbGame = typeof games.$inferSelect;
export type NewDbGame = typeof games.$inferInsert;

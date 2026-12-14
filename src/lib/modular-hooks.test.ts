import test from 'node:test';
import assert from 'node:assert/strict';
import { selectContinueWatchingAnime } from '../hooks/useAnimeMetadataEnrichment';
import type { GameItem } from './games-logic';

function makeAnime(overrides: Partial<GameItem> & { id: number; title: string }): GameItem {
  return {
    developer: 'Studio',
    platform: 'MyAnimeList',
    genre: 'Ação',
    releaseYear: 2024,
    status: 'playing',
    rating: 5,
    hoursPlayed: 0,
    isFavorite: false,
    coverUrl: null,
    accentTone: 'blue',
    summary: '',
    notes: '',
    sessions: [],
    goals: [],
    achievements: [],
    mediaType: 'anime',
    episodesWatched: 3,
    totalEpisodes: 12,
    externalId: `mal:${overrides.id}`,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-02-01T00:00:00.000Z',
    ...overrides,
  };
}

test('selectContinueWatchingAnime prioritizes playing items over Drive-only backlog and excludes finished series', () => {
  const items: GameItem[] = [
    makeAnime({
      id: 1,
      title: 'Completed Series',
      status: 'completed',
      episodesWatched: 12,
      totalEpisodes: 12,
      updatedAt: '2026-05-01T00:00:00.000Z',
    }),
    makeAnime({
      id: 2,
      title: 'Watched All Episodes Still Playing',
      status: 'playing',
      episodesWatched: 24,
      totalEpisodes: 24,
      updatedAt: '2026-05-02T00:00:00.000Z',
    }),
    makeAnime({
      id: 3,
      title: 'Drive Available Backlog',
      status: 'wishlist',
      episodesWatched: 0,
      totalEpisodes: 12,
      updatedAt: '2026-05-10T00:00:00.000Z',
    }),
    makeAnime({
      id: 4,
      title: 'Older Watching',
      status: 'playing',
      episodesWatched: 5,
      totalEpisodes: 12,
      updatedAt: '2026-04-01T00:00:00.000Z',
    }),
    makeAnime({
      id: 5,
      title: 'Newest Watching',
      status: 'playing',
      episodesWatched: 8,
      totalEpisodes: 24,
      updatedAt: '2026-04-20T00:00:00.000Z',
    }),
    makeAnime({
      id: 6,
      title: 'Unlinked Backlog',
      status: 'wishlist',
      episodesWatched: 0,
      totalEpisodes: 12,
      updatedAt: '2026-05-11T00:00:00.000Z',
    }),
  ];

  const selected = selectContinueWatchingAnime(items, new Set([3]), 8);
  assert.deepEqual(
    selected.map((a) => a.id),
    [5, 4, 3]
  );
});

test('selectContinueWatchingAnime respects custom limit cap', () => {
  const items = Array.from({ length: 12 }, (_, idx) =>
    makeAnime({
      id: idx + 1,
      title: `Anime ${idx + 1}`,
      status: 'playing',
      updatedAt: `2026-03-${String(idx + 1).padStart(2, '0')}T00:00:00.000Z`,
    })
  );
  const selected = selectContinueWatchingAnime(items, new Set(), 5);
  assert.equal(selected.length, 5);
  assert.equal(selected[0].id, 12);
});

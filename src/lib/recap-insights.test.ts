import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRecapGenreShare,
  computeRecapPersona,
  computeRecapSeasonalEras,
  computeRecapTopRanked,
} from './recap-insights';
import { buildRecapStoryTimeline, type StoryHighlightMetrics } from './recap-story';
import type { GameItem } from './games-logic';

function makeHighlight(
  overrides: Partial<StoryHighlightMetrics> & { itemId: number; title: string }
): StoryHighlightMetrics {
  return {
    itemId: overrides.itemId,
    malId: overrides.malId ?? null,
    title: overrides.title,
    mediaType: overrides.mediaType ?? 'anime',
    coverUrl: overrides.coverUrl ?? null,
    accentTone: overrides.accentTone ?? 'slate',
    developer: overrides.developer ?? 'Madhouse',
    genre: overrides.genre ?? 'Fantasia',
    releaseYear: overrides.releaseYear ?? 2024,
    rating: overrides.rating ?? 5,
    isFavorite: overrides.isFavorite ?? false,
    episodesWatched: overrides.episodesWatched ?? 12,
    totalEpisodes: overrides.totalEpisodes ?? 12,
    hoursInPeriod: overrides.hoursInPeriod ?? 0,
    sessionsCount: overrides.sessionsCount ?? 1,
    completedInPeriod: overrides.completedInPeriod ?? true,
    anchorDate: overrides.anchorDate !== undefined ? overrides.anchorDate : '2026-01-15',
    monthIndex: overrides.monthIndex !== undefined ? overrides.monthIndex : 0,
    bingeSpanDays: overrides.bingeSpanDays ?? null,
    episodesPerDay: overrides.episodesPerDay ?? null,
    isFastBinge: overrides.isFastBinge ?? false,
    passionScore: overrides.passionScore ?? 80,
  };
}

function makeItem(overrides: Partial<GameItem> & { id: number; title: string }): GameItem {
  return {
    id: overrides.id,
    title: overrides.title,
    developer: overrides.developer ?? 'Madhouse',
    platform: overrides.platform ?? 'MyAnimeList',
    genre: overrides.genre ?? 'Fantasia',
    releaseYear: overrides.releaseYear ?? 2024,
    status: overrides.status ?? 'completed',
    rating: overrides.rating ?? 5,
    hoursPlayed: overrides.hoursPlayed ?? 0,
    isFavorite: overrides.isFavorite ?? false,
    coverUrl: overrides.coverUrl ?? null,
    accentTone: 'slate',
    summary: '',
    notes: '',
    sessions: overrides.sessions ?? [],
    goals: [],
    achievements: [],
    mediaType: overrides.mediaType ?? 'anime',
    episodesWatched: overrides.episodesWatched ?? 12,
    totalEpisodes: overrides.totalEpisodes ?? 12,
    externalId: overrides.externalId ?? null,
    completedAt: overrides.completedAt ?? '2026-02-10',
    createdAt: overrides.createdAt ?? '2026-01-01T10:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-12-01T10:00:00.000Z',
  };
}

test('computeRecapGenreShare aggregates real genre percentages up to top 4', () => {
  const highlights = [
    makeHighlight({ itemId: 1, title: 'A', genre: 'Action' }),
    makeHighlight({ itemId: 2, title: 'B', genre: 'Action' }),
    makeHighlight({ itemId: 3, title: 'C', genre: 'Fantasy' }),
    makeHighlight({ itemId: 4, title: 'D', genre: 'Drama' }),
  ];

  const shares = computeRecapGenreShare(highlights, (g) => (g === 'Action' ? 'Ação' : g));
  assert.equal(shares.length, 3);
  assert.deepEqual(shares[0], { name: 'Ação', count: 2, percent: 50 });
  assert.equal(shares[1].percent, 25);
  assert.equal(shares[2].percent, 25);
  assert.deepEqual(computeRecapGenreShare([]), []);
});

test('computeRecapSeasonalEras groups highlights into Q1..Q4 and picks top passionScore per era', () => {
  const highlights = [
    makeHighlight({ itemId: 1, title: 'Early Low', monthIndex: 0, genre: 'Drama', passionScore: 60 }),
    makeHighlight({ itemId: 2, title: 'Early Peak', monthIndex: 2, genre: 'Fantasia', passionScore: 140 }),
    makeHighlight({ itemId: 3, title: 'Summer Hit', monthIndex: 7, genre: 'Sci-Fi', passionScore: 110 }),
    makeHighlight({ itemId: 4, title: 'Year End', monthIndex: 11, genre: 'Ação', passionScore: 120 }),
  ];

  const eras = computeRecapSeasonalEras(highlights, 'pt-BR');
  assert.equal(eras.length, 4);
  assert.equal(eras[0].quarter, 1);
  assert.equal(eras[0].itemCount, 2);
  assert.equal(eras[0].featured?.title, 'Early Peak');
  assert.equal(eras[1].itemCount, 0);
  assert.equal(eras[1].featured, null);
  assert.equal(eras[2].featured?.title, 'Summer Hit');
  assert.equal(eras[3].featured?.title, 'Year End');

  const enEras = computeRecapSeasonalEras(highlights, 'en');
  assert.equal(enEras[0].label, 'Early Year');
  const jaEras = computeRecapSeasonalEras(highlights, 'ja');
  assert.equal(jaEras[3].monthRange, '10月 – 12月');
});

test('computeRecapTopRanked sorts by passionScore and formats concise anime/game labels', () => {
  const highlights = [
    makeHighlight({ itemId: 1, title: 'Mid Show', passionScore: 70, rating: 4, episodesWatched: 12, developer: 'MAPPA' }),
    makeHighlight({ itemId: 2, title: 'Top Show', passionScore: 160, rating: 5, episodesWatched: 28, developer: 'Madhouse' }),
    makeHighlight({ itemId: 3, title: 'RPG Game', mediaType: 'game', passionScore: 120, rating: 5, hoursInPeriod: 65, developer: 'FromSoftware' }),
  ];

  const ranked = computeRecapTopRanked(highlights, 'pt-BR', 5);
  assert.equal(ranked.length, 3);
  assert.equal(ranked[0].rank, 1);
  assert.equal(ranked[0].highlight.title, 'Top Show');
  assert.ok(ranked[0].metricLabel.includes('5.0★'));
  assert.ok(ranked[0].metricLabel.includes('28 eps'));
  assert.equal(ranked[1].highlight.title, 'RPG Game');
  assert.ok(ranked[1].metricLabel.includes('65 h'));
});

test('computeRecapPersona derives grounded personas across binge, curator, explorer, and saga profiles', () => {
  // 1. Binge sprinter
  const bingeItems = [
    makeItem({
      id: 1,
      title: 'Binge 1',
      episodesWatched: 12,
      completedAt: '2026-01-12',
      sessions: [
        { id: 'b1', date: '2026-01-11T20:00:00.000Z', hours: 3, note: '' },
        { id: 'b2', date: '2026-01-12T20:00:00.000Z', hours: 3, note: '' },
      ],
    }),
    makeItem({
      id: 2,
      title: 'Binge 2',
      episodesWatched: 12,
      completedAt: '2026-03-14',
      sessions: [
        { id: 'b3', date: '2026-03-13T20:00:00.000Z', hours: 3, note: '' },
        { id: 'b4', date: '2026-03-14T20:00:00.000Z', hours: 3, note: '' },
      ],
    }),
  ];
  const bingeTl = buildRecapStoryTimeline(bingeItems, { period: 2026, locale: 'pt-BR' });
  assert.equal(bingeTl.persona.id, 'binge_sprinter');
  assert.ok(bingeTl.persona.traits.length > 0 && bingeTl.persona.traits.length <= 3);

  // 2. Genre explorer (5 distinct genres, moderate ratings, no fast binges)
  const explorerItems = ['Action', 'Drama', 'Sci-Fi', 'Comedy', 'Mystery'].map((genre, i) =>
    makeItem({
      id: 20 + i,
      title: `Title ${i}`,
      genre,
      rating: 4,
      episodesWatched: 12,
      completedAt: `2026-0${i + 1}-15`,
    })
  );
  const explorerTl = buildRecapStoryTimeline(explorerItems, { period: 2026, locale: 'en' });
  assert.equal(explorerTl.persona.id, 'genre_explorer');
  assert.equal(explorerTl.persona.title, 'Genre Explorer');

  // 3. Long-form saga devotee (high episode count, low genre diversity)
  const sagaItems = [1, 2].map((i) =>
    makeItem({
      id: 40 + i,
      title: `Long Saga ${i}`,
      genre: 'Adventure',
      rating: 4,
      episodesWatched: 64,
      completedAt: `2026-0${i * 3}-15`,
    })
  );
  const sagaTl = buildRecapStoryTimeline(sagaItems, { period: 2026, locale: 'ja' });
  assert.equal(sagaTl.persona.id, 'saga_devotee');
  assert.ok(sagaTl.persona.title.length > 0);

  // 4. Direct helper check for discerning curator
  const curatorPersona = computeRecapPersona(
    { ...explorerTl.recap, fiveStarCount: 4, averageRating: 4.8 },
    [makeHighlight({ itemId: 1, title: 'Masterpiece', isFastBinge: false })],
    'en'
  );
  assert.equal(curatorPersona.id, 'discerning_curator');
});

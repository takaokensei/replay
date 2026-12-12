import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildActivityCalendar,
  buildReplayRecap,
  formatRecapPlainText,
  getRecapExportDimensions,
} from './activity-recap';
import type { GameItem } from './games-logic';

function makeItem(overrides: Partial<GameItem> & { id: number; title: string }): GameItem {
  return {
    id: overrides.id,
    title: overrides.title,
    developer: overrides.developer ?? 'Studio Test',
    platform: overrides.platform ?? 'PC',
    genre: overrides.genre ?? 'RPG',
    releaseYear: overrides.releaseYear ?? 2025,
    status: overrides.status ?? 'playing',
    rating: overrides.rating ?? 5,
    hoursPlayed: overrides.hoursPlayed ?? 20,
    isFavorite: overrides.isFavorite ?? false,
    coverUrl: overrides.coverUrl ?? null,
    accentTone: overrides.accentTone ?? 'slate',
    summary: '',
    notes: '',
    sessions: overrides.sessions ?? [],
    goals: [],
    achievements: overrides.achievements ?? [],
    mediaType: overrides.mediaType ?? 'game',
    episodesWatched: overrides.episodesWatched ?? 0,
    totalEpisodes: overrides.totalEpisodes ?? null,
    externalId: overrides.externalId ?? null,
    completedAt: overrides.completedAt ?? null,
    createdAt: overrides.createdAt ?? '2026-01-10T10:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-11-20T10:00:00.000Z',
  };
}

test('buildActivityCalendar buckets sessions, verified completions, and achievements accurately and computes streaks', () => {
  const items: GameItem[] = [
    makeItem({
      id: 1,
      title: 'Elden Ring',
      status: 'completed',
      completedAt: '2026-11-22',
      sessions: [
        { id: 's1', date: '2026-11-20T20:00:00.000Z', hours: 2.5, note: 'Explored Leyndell' },
        { id: 's2', date: '2026-11-21T21:00:00.000Z', hours: 3, note: 'Beat Mohg' },
        { id: 's3', date: '2026-11-22T22:00:00.000Z', hours: 4, note: 'Defeated Malenia' },
      ],
      achievements: [
        {
          id: 'a1',
          title: 'Shardbearer Malenia',
          source: 'psn',
          tier: 'gold',
          unlockedAt: '2026-11-22T22:10:00.000Z',
        },
      ],
    }),
    makeItem({
      id: 2,
      title: 'Sousou no Frieren',
      mediaType: 'anime',
      developer: 'Madhouse',
      platform: 'Crunchyroll',
      genre: 'Fantasia',
      status: 'completed',
      externalId: 'mal:52991',
      episodesWatched: 28,
      totalEpisodes: 28,
      sessions: [
        { id: 'f1', date: '2026-11-23T19:00:00.000Z', hours: 1.5, note: 'Final arc' },
      ],
    }),
    // Bulk-imported undated MAL anime should NOT fabricate a 2026 completion date
    makeItem({
      id: 3,
      title: 'Steins;Gate',
      mediaType: 'anime',
      developer: 'White Fox',
      platform: 'MyAnimeList',
      genre: 'Sci-Fi',
      status: 'completed',
      externalId: 'mal:9253',
      episodesWatched: 24,
      updatedAt: '2026-08-01T10:00:00.000Z',
    }),
  ];

  const cal = buildActivityCalendar(items, {
    year: 2026,
    mediaScope: 'all',
    referenceDateKey: '2026-11-23',
  });

  assert.equal(cal.year, 2026);
  assert.equal(cal.totalActiveDays, 4); // Nov 20, 21, 22, 23
  assert.equal(cal.totalSessions, 4);
  assert.equal(cal.totalCompletions, 1); // Only Elden Ring has verified completion date
  assert.equal(cal.totalAchievements, 1);
  assert.equal(cal.totalHoursLogged, 11);
  assert.equal(cal.longestStreakDays, 4);
  assert.equal(cal.currentStreakDays, 4);
  assert.equal(cal.peakDay?.date, '2026-11-22');
  assert.equal(cal.dayMap['2026-11-22'].level, 4);
  assert.equal(cal.dayMap['2026-11-22'].events.length, 3); // completion + session + achievement
  assert.equal(cal.dayMap['2026-08-01'].events.length, 0); // undated MAL anime not fabricated

  // Filtering strictly to anime should isolate Nov 23 only
  const animeCal = buildActivityCalendar(items, {
    year: 2026,
    mediaScope: 'anime',
    referenceDateKey: '2026-11-23',
  });
  assert.equal(animeCal.totalActiveDays, 1);
  assert.equal(animeCal.totalHoursLogged, 1.5);
  assert.equal(animeCal.totalCompletions, 0);
});

test('buildActivityCalendar produces valid 52-53 week grid and handles empty libraries calmly', () => {
  const emptyCal = buildActivityCalendar([], {
    year: 2026,
    referenceDateKey: '2026-06-15',
  });
  assert.ok(emptyCal.weeks.length >= 52 && emptyCal.weeks.length <= 54);
  assert.equal(emptyCal.weeks[0].length, 7);
  assert.equal(emptyCal.monthMarkers.length, 12);
  assert.equal(emptyCal.totalActiveDays, 0);
  assert.equal(emptyCal.longestStreakDays, 0);
  assert.equal(emptyCal.peakDay, null);
  assert.equal(emptyCal.latestActiveDate, null);
});

test('buildReplayRecap aggregates year-scoped and all-time summaries with domain-accurate metadata', () => {
  const items: GameItem[] = [
    makeItem({
      id: 10,
      title: 'Hades II',
      developer: 'Supergiant Games',
      platform: 'PC',
      genre: 'Roguelike',
      status: 'playing',
      rating: 5,
      hoursPlayed: 42,
      isFavorite: true,
      sessions: [
        { id: 'h1', date: '2026-03-10T21:00:00.000Z', hours: 3, note: 'Surface run' },
        { id: 'h2', date: '2025-12-02T21:00:00.000Z', hours: 2, note: 'Early access' },
      ],
    }),
    makeItem({
      id: 11,
      title: 'Celeste',
      developer: 'Maddy Makes Games',
      platform: 'Steam Deck',
      genre: 'Plataforma',
      status: 'completed',
      rating: 5,
      hoursPlayed: 28,
      completedAt: '2025-09-14',
      sessions: [
        { id: 'c1', date: '2025-09-14T18:00:00.000Z', hours: 2.5, note: 'Summit!' },
      ],
    }),
    makeItem({
      id: 12,
      title: 'Vinland Saga',
      mediaType: 'anime',
      developer: 'Wit Studio',
      platform: 'Netflix',
      genre: 'Drama',
      status: 'completed',
      rating: 5,
      hoursPlayed: 10,
      episodesWatched: 24,
      totalEpisodes: 24,
      completedAt: '2026-04-05',
      sessions: [
        { id: 'v1', date: '2026-04-05T22:00:00.000Z', hours: 2, note: 'Season 1 finale' },
      ],
    }),
  ];

  const recap2026 = buildReplayRecap(items, {
    period: 2026,
    mediaScope: 'all',
    locale: 'pt-BR',
  });
  assert.equal(recap2026.period, 2026);
  assert.equal(recap2026.completedCount, 1);
  assert.equal(recap2026.animeCompleted, 1);
  assert.equal(recap2026.gamesCompleted, 0);
  assert.equal(recap2026.sessionHours, 5);
  assert.equal(recap2026.episodesWatched, 24);
  assert.equal(recap2026.topStudio?.name, 'Wit Studio');
  assert.equal(recap2026.topPlatform?.name, 'PC');
  assert.ok(recap2026.availableYears.includes(2025));
  assert.ok(recap2026.availableYears.includes(2026));
  assert.equal(recap2026.topTitles.length, 2);

  const recapAll = buildReplayRecap(items, {
    period: 'all',
    mediaScope: 'all',
    locale: 'en',
  });
  assert.equal(recapAll.period, 'all');
  assert.equal(recapAll.periodLabel, 'All-Time');
  assert.equal(recapAll.totalTitles, 3);
  assert.equal(recapAll.completedCount, 2);
  assert.equal(recapAll.totalHours, 80); // 42 + 28 + 10
  assert.equal(recapAll.fiveStarCount, 3);
  assert.equal(recapAll.averageRating, 5);
  assert.equal(recapAll.topTitles[0].title, 'Hades II');
});

test('getRecapExportDimensions and formatRecapPlainText produce exact HD dimensions and clean text', () => {
  assert.deepEqual(getRecapExportDimensions('poster'), { width: 2160, height: 2700 });
  assert.deepEqual(getRecapExportDimensions('landscape'), { width: 2560, height: 1440 });

  const recap = buildReplayRecap(
    [
      makeItem({
        id: 1,
        title: 'Disco Elysium',
        status: 'completed',
        completedAt: '2026-07-01',
        hoursPlayed: 36,
        sessions: [{ id: 'd1', date: '2026-07-01T20:00:00.000Z', hours: 3, note: 'Finale' }],
      }),
    ],
    { period: 2026, locale: 'pt-BR' }
  );
  const text = formatRecapPlainText(recap, 'Cauã', 'pt-BR');
  assert.ok(text.includes('REPLAY · 2026 — Cauã'));
  assert.ok(text.includes('1. Disco Elysium'));
});

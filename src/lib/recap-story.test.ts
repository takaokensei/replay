import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRecapStoryTimeline,
  evaluateStoryHighlight,
  extractMalIdFromExternalId,
  findSceneAtTime,
} from './recap-story';
import type { GameItem } from './games-logic';

function makeAnime(overrides: Partial<GameItem> & { id: number; title: string }): GameItem {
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
    mediaType: 'anime',
    episodesWatched: overrides.episodesWatched ?? 12,
    totalEpisodes: overrides.totalEpisodes ?? 12,
    externalId: overrides.externalId ?? null,
    completedAt: overrides.completedAt ?? null,
    createdAt: overrides.createdAt ?? '2026-01-01T10:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-12-01T10:00:00.000Z',
  };
}

test('extractMalIdFromExternalId parses valid mal:ID prefixes safely', () => {
  assert.equal(extractMalIdFromExternalId('mal:52991'), 52991);
  assert.equal(extractMalIdFromExternalId('MAL:9253'), 9253);
  assert.equal(extractMalIdFromExternalId('anilist:154587'), null);
  assert.equal(extractMalIdFromExternalId(null), null);
});

test('evaluateStoryHighlight rewards 5-star favorites and fast binges over raw high episode counts', () => {
  const shortBingeFavorite = makeAnime({
    id: 1,
    title: 'Odd Taxi',
    rating: 5,
    isFavorite: true,
    episodesWatched: 13,
    totalEpisodes: 13,
    completedAt: '2026-02-12',
    sessions: [
      { id: 's1', date: '2026-02-11T20:00:00.000Z', hours: 2.5, note: 'eps 1-6' },
      { id: 's2', date: '2026-02-12T20:00:00.000Z', hours: 2.8, note: 'eps 7-13' },
    ],
  });

  const longCasualShow = makeAnime({
    id: 2,
    title: 'Long Filler Show',
    rating: 3,
    isFavorite: false,
    episodesWatched: 320,
    totalEpisodes: 320,
    completedAt: '2026-09-10',
    sessions: [
      { id: 'l1', date: '2026-01-05T18:00:00.000Z', hours: 1, note: '' },
      { id: 'l2', date: '2026-09-10T18:00:00.000Z', hours: 1, note: '' },
    ],
  });

  const bingeEval = evaluateStoryHighlight(shortBingeFavorite, {
    period: 2026,
    completionDates: {},
  });
  const casualEval = evaluateStoryHighlight(longCasualShow, {
    period: 2026,
    completionDates: {},
  });

  assert.equal(bingeEval.isFastBinge, true);
  assert.equal(bingeEval.bingeSpanDays, 2);
  assert.equal(casualEval.isFastBinge, false);
  assert.ok(
    bingeEval.passionScore > casualEval.passionScore + 40,
    `Expected short 5★ fast-binge (${bingeEval.passionScore}) to clearly outrank casual 320-ep show (${casualEval.passionScore})`
  );
});

test('buildRecapStoryTimeline orders chosen highlights chronologically Jan -> Dec and maps playback clock cleanly', () => {
  const items: GameItem[] = [
    makeAnime({
      id: 10,
      title: 'Sousou no Frieren',
      externalId: 'mal:52991',
      rating: 5,
      isFavorite: true,
      episodesWatched: 28,
      completedAt: '2026-11-18',
      sessions: [{ id: 'f1', date: '2026-11-18T21:00:00.000Z', hours: 2, note: '' }],
    }),
    makeAnime({
      id: 11,
      title: 'Cyberpunk: Edgerunners',
      externalId: 'mal:42310',
      rating: 5,
      episodesWatched: 10,
      completedAt: '2026-01-20',
      sessions: [
        { id: 'e1', date: '2026-01-19T22:00:00.000Z', hours: 2, note: '' },
        { id: 'e2', date: '2026-01-20T22:00:00.000Z', hours: 2, note: '' },
      ],
    }),
    makeAnime({
      id: 12,
      title: 'Steins;Gate',
      externalId: 'mal:9253',
      rating: 5,
      episodesWatched: 24,
      completedAt: '2026-06-14',
      sessions: [{ id: 'st1', date: '2026-06-14T22:00:00.000Z', hours: 2, note: '' }],
    }),
  ];

  const timeline = buildRecapStoryTimeline(items, {
    period: 2026,
    mediaScope: 'anime',
    profileName: 'Cauã',
    locale: 'pt-BR',
  });

  assert.equal(timeline.sourceMode, 'dated_period');
  assert.deepEqual(
    timeline.highlights.map((h) => h.title),
    ['Cyberpunk: Edgerunners', 'Steins;Gate', 'Sousou no Frieren']
  );

  // Intro + 3 chronological milestones + Seasonal Eras + Top 5 + Persona + Rhythm + Finale = 9 scenes
  assert.equal(timeline.scenes.length, 9);
  assert.deepEqual(
    timeline.scenes.map((s) => s.kind),
    ['intro', 'milestone', 'milestone', 'milestone', 'eras', 'top_list', 'persona', 'rhythm', 'finale']
  );
  assert.equal(timeline.scenes[1].reason, 'fastest_binge');
  assert.equal(timeline.scenes[3].reason, 'top_favorite');
  assert.equal(timeline.topRanked.length, 3);
  assert.equal(timeline.seasonalEras.filter((e) => e.featured !== null).length, 3);
  assert.ok(timeline.persona.title.length > 0);
  assert.ok(timeline.genreShares.length > 0);

  // Verify seek / timeline cursor math (each milestone lasts > 10s so songs play generously)
  assert.ok(timeline.scenes[1].durationMs >= 10_000, 'Each anime chapter should play for at least 10 seconds');
  const midFirstMilestone = findSceneAtTime(
    timeline,
    timeline.scenes[1].startMs + Math.round(timeline.scenes[1].durationMs * 0.25)
  );
  assert.equal(midFirstMilestone.scene.id, 'milestone-11');
  assert.ok(midFirstMilestone.localProgress > 0.2 && midFirstMilestone.localProgress < 0.35);
});

test('buildRecapStoryTimeline supports variable full-year counts beyond 15 titles with longer chapters', async () => {
  const {
    computeMilestoneDurationMs,
    computeRecapExportProfile,
    countRecapCandidateHighlights,
    getRecapLengthOptions,
  } = await import('./recap-story');

  const manyItems: GameItem[] = Array.from({ length: 26 }, (_, idx) => {
    const month = String((idx % 12) + 1).padStart(2, '0');
    return makeAnime({
      id: 100 + idx,
      title: `Standout Anime ${idx + 1}`,
      rating: 5,
      isFavorite: idx < 6,
      episodesWatched: 12 + (idx % 12),
      completedAt: `2026-${month}-15`,
    });
  });

  const available = countRecapCandidateHighlights(manyItems, {
    period: 2026,
    mediaScope: 'anime',
  });
  assert.equal(available.totalAvailable, 26);
  assert.equal(available.isFallback, false);
  assert.deepEqual(getRecapLengthOptions(available.totalAvailable), [5, 10, 20, 'all']);
  assert.deepEqual(getRecapLengthOptions(8), [5, 'all']);
  assert.deepEqual(getRecapLengthOptions(4), ['all']);

  const shortTl = buildRecapStoryTimeline(manyItems, {
    period: 2026,
    mediaScope: 'anime',
    maxHighlights: 5,
  });
  const twentyTl = buildRecapStoryTimeline(manyItems, {
    period: 2026,
    mediaScope: 'anime',
    maxHighlights: 20,
  });
  const allTl = buildRecapStoryTimeline(manyItems, {
    period: 2026,
    mediaScope: 'anime',
    maxHighlights: 'all',
  });

  assert.equal(shortTl.highlights.length, 5);
  assert.equal(twentyTl.highlights.length, 20);
  assert.equal(allTl.highlights.length, 26);
  assert.ok(computeMilestoneDurationMs(5) >= 12_000);
  assert.ok(computeMilestoneDurationMs(26) >= 11_000);
  assert.ok(
    allTl.totalDurationMs >= 290_000,
    'Full-year 26-anime recap should be ~5 minutes so each song plays generously'
  );

  const exportProfile = computeRecapExportProfile(allTl.totalDurationMs, 'landscape');
  assert.equal(exportProfile.width, 1280);
  assert.equal(exportProfile.height, 720);
  assert.ok(
    exportProfile.videoBitsPerSecond >= 1_250_000,
    'Long full-year exports should keep crisp 720p video quality floor'
  );
});


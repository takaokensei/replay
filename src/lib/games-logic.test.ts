import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SEED_ANIME,
  SEED_GAMES,
  buildSteamHeaderFallbackUrl,
  buildSteamLibraryCoverUrl,
  computeAnimeProgressMetrics,
  computeCollectionCounts,
  computeHoursByPlatform,
  computeProfileStats,
  computeQuickProgressStep,
  createInitialSeedGames,
  filterAndSortGames,
  formatDurationCompact,
  formatMalScore,
  getItemMediaType,
  isSafeAchievementIconUrl,
  isSafeCoverUrl,
  migrateLegacyGameCovers,
  normalizeCharacterNameKey,
  parseAniListDescription,
  parseMalDateYear,
  pickSmartWatchRecommendation,
  sanitizeAchievements,
  sortAnimeCharactersByMalFavorites,
  validateGameInput,
  type GameFormInput,
} from './games-logic';

test('seed library contains 8 curated games (Steam CDN) and 4 curated anime (MAL CDN)', () => {
  const all = createInitialSeedGames();
  const games = all.filter((item) => getItemMediaType(item) === 'game');
  const anime = all.filter((item) => getItemMediaType(item) === 'anime');

  assert.equal(games.length, 8);
  assert.equal(anime.length, 4);
  assert.equal(all.length, SEED_GAMES.length + SEED_ANIME.length);

  const titles = new Set(all.map((g) => g.title));
  assert.equal(titles.size, 12);

  for (const game of games) {
    assert.ok(
      game.coverUrl?.startsWith('https://shared.fastly.steamstatic.com/'),
      `Expected official Steam cover URL for ${game.title}`
    );
  }

  for (const entry of anime) {
    assert.ok(
      entry.coverUrl?.startsWith('https://cdn.myanimelist.net/images/anime/'),
      `Expected official MAL cover URL for ${entry.title}`
    );
    assert.ok(entry.externalId?.startsWith('mal:'));
    assert.ok((entry.totalEpisodes ?? 0) > 0);
  }
});

test('Steam cover helpers, legacy cover migration, and starter anime backfill work deterministically', () => {
  const url = buildSteamLibraryCoverUrl(1091500);
  assert.equal(
    url,
    'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1091500/library_600x900_2x.jpg'
  );
  assert.equal(
    buildSteamHeaderFallbackUrl(url),
    'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1091500/header.jpg'
  );

  // Games-only legacy list should migrate covers AND backfill starter anime samples once
  const legacyGamesOnly = createInitialSeedGames()
    .filter((g) => getItemMediaType(g) === 'game')
    .map((g) =>
      g.title === 'Elden Ring'
        ? { ...g, coverUrl: '/src/assets/images/cover_elden_horizon_123.jpg' }
        : g
    );
  const migrated = migrateLegacyGameCovers(legacyGamesOnly);
  const elden = migrated.find((g) => g.title === 'Elden Ring');
  assert.equal(elden?.coverUrl, buildSteamLibraryCoverUrl(1245620));
  assert.equal(
    migrated.filter((g) => getItemMediaType(g) === 'anime').length,
    SEED_ANIME.length
  );
});

test('filterAndSortGames filters by mediaType, status, favorites, platform, genre, and accent-insensitive search', () => {
  const all = createInitialSeedGames();

  const playingGames = filterAndSortGames(all, {
    collection: 'playing',
    query: '',
    platform: 'all',
    genre: 'all',
    sortBy: 'title',
    mediaType: 'game',
  });
  assert.equal(playingGames.length, 3);
  assert.deepEqual(
    playingGames.map((g) => g.title),
    ['Balatro', 'Hades II', 'Hollow Knight: Silksong']
  );

  const watchingAnime = filterAndSortGames(all, {
    collection: 'playing',
    query: '',
    platform: 'all',
    genre: 'all',
    sortBy: 'title',
    mediaType: 'anime',
  });
  assert.equal(watchingAnime.length, 1);
  assert.equal(watchingAnime[0].title, 'Vinland Saga');

  const favoritesGames = filterAndSortGames(all, {
    collection: 'favorites',
    query: '',
    platform: 'all',
    genre: 'all',
    sortBy: 'hours',
    mediaType: 'game',
  });
  assert.equal(favoritesGames.length, 5);
  assert.equal(favoritesGames[0].title, 'Elden Ring');

  // Accent-insensitive query matching notes ("bênçãos" -> "bencaos")
  const byNote = filterAndSortGames(all, {
    collection: 'all',
    query: 'bencaos',
    platform: 'all',
    genre: 'all',
    sortBy: 'updated',
    mediaType: 'game',
  });
  assert.equal(byNote.length, 1);
  assert.equal(byNote[0].title, 'Hades II');

  // Combined platform + genre filter
  const macRpg = filterAndSortGames(all, {
    collection: 'all',
    query: '',
    platform: 'macOS',
    genre: 'RPG',
    sortBy: 'year',
    mediaType: 'game',
  });
  assert.equal(macRpg.length, 1);
  assert.equal(macRpg[0].title, 'Disco Elysium');
});

test('computeCollectionCounts accurately totals statuses, favorites, hours, and episodes', () => {
  const all = createInitialSeedGames();
  const games = all.filter((i) => getItemMediaType(i) === 'game');
  const anime = all.filter((i) => getItemMediaType(i) === 'anime');

  const gameCounts = computeCollectionCounts(games);
  assert.equal(gameCounts.all, 8);
  assert.equal(gameCounts.favorites, 5);
  assert.equal(gameCounts.playing, 3);
  assert.equal(gameCounts.completed, 3);
  assert.equal(gameCounts.paused, 1);
  assert.equal(gameCounts.wishlist, 1);
  assert.equal(gameCounts.dropped, 0);
  assert.equal(gameCounts.totalHours, 118 + 42 + 19 + 28 + 36 + 14 + 51 + 0);

  const animeCounts = computeCollectionCounts(anime);
  assert.equal(animeCounts.all, 4);
  assert.equal(animeCounts.completed, 2);
  assert.equal(animeCounts.playing, 1);
  assert.equal(animeCounts.wishlist, 1);
  assert.equal(animeCounts.totalEpisodes, 28 + 24 + 18 + 0);
});

test('computeProfileStats aggregates games, anime, hours, episodes, trophies, and pinned favorites', () => {
  const all = createInitialSeedGames();
  const stats = computeProfileStats(all);

  assert.equal(stats.totalItems, 12);
  assert.equal(stats.gamesCount, 8);
  assert.equal(stats.animeCount, 4);
  assert.equal(stats.gamesCompleted, 3);
  assert.equal(stats.animeCompleted, 2);
  assert.equal(stats.totalHours, 308);
  assert.equal(stats.totalEpisodesWatched, 70);
  assert.equal(stats.totalAchievements, 10);
  assert.ok(stats.averageRating !== null && stats.averageRating >= 4.5);
  assert.ok(stats.topPlatform !== null);
  assert.ok(stats.topGenre !== null);
  assert.equal(stats.recentFavorites.length, 4);
});

test('validateGameInput catches invalid fields and blocks unsafe URL schemes', () => {
  const invalid: GameFormInput = {
    title: '   ',
    developer: '',
    platform: '',
    genre: '',
    releaseYear: 1950,
    status: 'playing',
    rating: 7,
    hoursPlayed: -5,
    isFavorite: false,
    coverUrl: 'javascript:alert(1)',
    summary: '',
    notes: '',
  };

  const errors = validateGameInput(invalid);
  assert.ok(errors.title);
  assert.ok(errors.developer);
  assert.ok(errors.platform);
  assert.ok(errors.genre);
  assert.ok(errors.releaseYear);
  assert.ok(errors.rating);
  assert.ok(errors.hoursPlayed);
  assert.ok(errors.coverUrl);
  assert.equal(isSafeCoverUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeCoverUrl('https://example.com/cover.jpg'), true);
  assert.equal(isSafeCoverUrl('sleeve:emerald'), true);

  const valid: GameFormInput = {
    title: 'Chrono Trigger',
    developer: 'Square',
    platform: 'PC',
    genre: 'RPG',
    releaseYear: 1995,
    status: 'completed',
    rating: 5,
    hoursPlayed: 32,
    isFavorite: true,
    coverUrl: 'sleeve:sepia',
    summary: 'Clássico atemporal de viagem no tempo.',
    notes: 'Final verdadeiro desbloqueado.',
  };

  assert.deepEqual(validateGameInput(valid), {});
});

test('sanitizeAchievements strictly requires allowlisted external platform sources and HTTPS icon URLs', () => {
  const result = sanitizeAchievements([
    {
      id: 'psn-plat',
      title: 'Elden Ring',
      description: 'Obtained all trophies.',
      source: 'psn',
      tier: 'platinum',
      rarityPercent: 10.4,
      iconUrl: 'https://cdn.example.com/trophy.png',
    },
    {
      id: 'manual-attempt',
      title: 'Manual Trophy',
      source: 'manual',
    },
    {
      id: 'missing-source',
      title: 'No Source',
    },
    {
      id: 'xss-icon',
      title: 'Steam Master',
      source: 'steam',
      iconUrl: 'javascript:alert(1)',
    },
    {
      id: 'http-icon',
      title: 'Xbox Hero',
      source: 'xbox',
      iconUrl: 'http://insecure.example.com/icon.png',
    },
  ]);

  assert.equal(result.length, 3);
  assert.equal(result[0].source, 'psn');
  assert.equal(result[0].tier, 'platinum');
  assert.equal(result[0].iconUrl, 'https://cdn.example.com/trophy.png');
  assert.equal(result[1].source, 'steam');
  assert.equal(result[1].iconUrl, null);
  assert.equal(result[2].source, 'xbox');
  assert.equal(result[2].iconUrl, null);

  assert.equal(isSafeAchievementIconUrl('https://steamcdn-a.akamaihd.net/x.jpg'), true);
  assert.equal(isSafeAchievementIconUrl('http://example.com/x.jpg'), false);
  assert.equal(isSafeAchievementIconUrl('javascript:alert(1)'), false);

  // Seed data only populates achievements on imported showcase games, not all games
  const seed = createInitialSeedGames();
  const elden = seed.find((g) => g.title === 'Elden Ring');
  const outerWilds = seed.find((g) => g.title === 'Outer Wilds');
  assert.ok((elden?.achievements.length ?? 0) > 0);
  assert.equal(outerWilds?.achievements.length, 0);
});

test('computeHoursByPlatform aggregates library hours descending and highlights current platform', () => {
  const games = createInitialSeedGames().filter((i) => getItemMediaType(i) === 'game');
  const chartData = computeHoursByPlatform(games, 'PlayStation 5');

  assert.ok(chartData.length >= 4);
  assert.equal(chartData[0].platform, 'PlayStation 5');
  assert.equal(chartData[0].hours, 118);
  assert.equal(chartData[0].isCurrentPlatform, true);

  // Steam Deck has Celeste (28h) + Balatro (51h) = 79h
  const steamDeck = chartData.find((d) => d.platform === 'Steam Deck');
  assert.ok(steamDeck);
  assert.equal(steamDeck.hours, 79);
  assert.equal(steamDeck.gameCount, 2);
  assert.equal(steamDeck.isCurrentPlatform, false);

  // Descending order check
  for (let i = 1; i < chartData.length; i += 1) {
    assert.ok(chartData[i - 1].hours >= chartData[i].hours);
  }
});

test('parseMalDateYear parses 4-digit ISO/text years and 2-digit MAL MM-DD-YY strings accurately', () => {
  assert.equal(parseMalDateYear('01-09-24', 2026), 2024);
  assert.equal(parseMalDateYear('10-07-11', 2026), 2011);
  assert.equal(parseMalDateYear('04-03-98', 2026), 1998);
  assert.equal(parseMalDateYear('07-16-88', 2026), 1988);
  assert.equal(parseMalDateYear('2023-09-29', 2026), 2023);
  assert.equal(parseMalDateYear('Oct 7, 2011', 2026), 2011);
  assert.equal(parseMalDateYear('', 2026), 2026);
  assert.equal(parseMalDateYear(null, 2025), 2025);
});

test('computeAnimeProgressMetrics and formatDurationCompact compute per-anime runtime and completion accurately', () => {
  const inProgress = computeAnimeProgressMetrics({
    episodesWatched: 3,
    totalEpisodes: 12,
    durationMinutes: 24,
  });
  assert.equal(inProgress.watchedEpisodes, 3);
  assert.equal(inProgress.remainingEpisodes, 9);
  assert.equal(inProgress.percent, 25);
  assert.equal(inProgress.watchedMinutes, 72);
  assert.equal(inProgress.remainingMinutes, 216);
  assert.equal(inProgress.totalMinutes, 288);
  assert.equal(inProgress.isComplete, false);
  assert.equal(formatDurationCompact(inProgress.watchedMinutes), '1h 12min');
  assert.equal(formatDurationCompact(inProgress.remainingMinutes ?? 0), '3h 36min');
  assert.equal(formatDurationCompact(inProgress.totalMinutes ?? 0), '4h 48min');

  const movie = computeAnimeProgressMetrics({
    episodesWatched: 1,
    totalEpisodes: 1,
    durationMinutes: 120,
  });
  assert.equal(movie.isComplete, true);
  assert.equal(movie.percent, 100);
  assert.equal(formatDurationCompact(movie.totalMinutes ?? 0), '2h');
  assert.equal(formatDurationCompact(45), '45 min');
  assert.equal(formatDurationCompact(0), '0 min');

  const ongoing = computeAnimeProgressMetrics({
    episodesWatched: 5,
    totalEpisodes: null,
    durationMinutes: null,
  });
  assert.equal(ongoing.minutesPerEpisode, 24);
  assert.equal(ongoing.totalEpisodes, null);
  assert.equal(ongoing.percent, null);
  assert.equal(ongoing.watchedMinutes, 120);
  assert.equal(ongoing.isComplete, false);
});

test('parseAniListDescription cleans markdown/HTML and isolates spoiler blocks safely', () => {
  const parsed = parseAniListDescription(
    '__Thorfinn__ is the son of [Thors](https://anilist.co/character/1).\n\nHe travels with *Askeladd*.<br>~!Later in the story, he vows never to kill again.!~'
  );
  assert.deepEqual(parsed.paragraphs, [
    'Thorfinn is the son of Thors.',
    'He travels with Askeladd.',
  ]);
  assert.deepEqual(parsed.spoilers, [
    'Later in the story, he vows never to kill again.',
  ]);

  const empty = parseAniListDescription(null);
  assert.deepEqual(empty, { paragraphs: [], spoilers: [] });
});

test('normalizeCharacterNameKey and sortAnimeCharactersByMalFavorites rank cast by MAL favorites with AniList fallback', () => {
  assert.equal(
    normalizeCharacterNameKey('Karlsefni, Thorfinn'),
    normalizeCharacterNameKey('Thorfinn Karlsefni')
  );
  assert.equal(normalizeCharacterNameKey('Askeladd'), 'askeladd');

  const malFavs = new Map<string, number>([
    [normalizeCharacterNameKey('Askeladd'), 18500],
    [normalizeCharacterNameKey('Karlsefni, Thorfinn'), 24200],
    [normalizeCharacterNameKey('Canute'), 4100],
  ]);

  const sorted = sortAnimeCharactersByMalFavorites(
    [
      { id: 1, name: 'Canute', role: 'MAIN', imageUrl: null, favourites: 5000 },
      { id: 2, name: 'Thorkell', role: 'SUPPORTING', imageUrl: null, favourites: 3200 },
      { id: 3, name: 'Askeladd', role: 'MAIN', imageUrl: null, favourites: 9000 },
      { id: 4, name: 'Thorfinn Karlsefni', role: 'MAIN', imageUrl: null, favourites: 8000 },
    ],
    malFavs,
    6
  );

  assert.deepEqual(
    sorted.map((c) => c.name),
    ['Thorfinn Karlsefni', 'Askeladd', 'Canute', 'Thorkell']
  );
});

test('filterAndSortGames sorts anime by episodesWatched descending when sortBy is hours', () => {
  const anime = createInitialSeedGames().filter(
    (item) => getItemMediaType(item) === 'anime'
  );
  const sorted = filterAndSortGames(anime, {
    collection: 'all',
    query: '',
    platform: 'all',
    genre: 'all',
    sortBy: 'hours',
    mediaType: 'anime',
  });
  assert.deepEqual(
    sorted.map((item) => item.episodesWatched),
    [28, 24, 18, 0]
  );
});

test('formatMalScore formats valid 0-10 MAL scores with two decimals and comma separator', () => {
  assert.equal(formatMalScore(9.2), '9,20');
  assert.equal(formatMalScore(9.29), '9,29');
  assert.equal(formatMalScore(6.94), '6,94');
  assert.equal(formatMalScore(10), '10,00');
  assert.equal(formatMalScore(0), null);
  assert.equal(formatMalScore(-1), null);
  assert.equal(formatMalScore(11), null);
  assert.equal(formatMalScore(null), null);
  assert.equal(formatMalScore(undefined), null);
});

test('computeQuickProgressStep increments anime episodes, auto-completes final ep, and builds exact undoPatch', () => {
  const animeSeed = createInitialSeedGames().find(
    (g) => getItemMediaType(g) === 'anime'
  )!;

  // Normal step in-progress
  const mid = computeQuickProgressStep({
    ...animeSeed,
    status: 'playing',
    episodesWatched: 14,
    totalEpisodes: 28,
  });
  assert.equal(mid.changed, true);
  assert.equal(mid.nextValue, 15);
  assert.equal(mid.completedNow, false);
  assert.deepEqual(mid.patch, { episodesWatched: 15 });
  assert.deepEqual(mid.undoPatch, { episodesWatched: 14 });

  // Final episode auto-promotes to completed and undo restores previous status
  const fin = computeQuickProgressStep({
    ...animeSeed,
    status: 'playing',
    episodesWatched: 27,
    totalEpisodes: 28,
  });
  assert.equal(fin.changed, true);
  assert.equal(fin.nextValue, 28);
  assert.equal(fin.completedNow, true);
  assert.deepEqual(fin.patch, { episodesWatched: 28, status: 'completed' });
  assert.deepEqual(fin.undoPatch, { episodesWatched: 27, status: 'playing' });

  // Already at max episodes is a safe no-op
  const capped = computeQuickProgressStep({
    ...animeSeed,
    status: 'completed',
    episodesWatched: 28,
    totalEpisodes: 28,
  });
  assert.equal(capped.changed, false);

  // Wishlist anime promotes to playing on first episode
  const promoted = computeQuickProgressStep({
    ...animeSeed,
    status: 'wishlist',
    episodesWatched: 0,
    totalEpisodes: 12,
  });
  assert.equal(promoted.changed, true);
  assert.deepEqual(promoted.patch, { episodesWatched: 1, status: 'playing' });
  assert.deepEqual(promoted.undoPatch, { episodesWatched: 0, status: 'wishlist' });
});

test('pickSmartWatchRecommendation prioritizes in-progress favorites and rotates cleanly across seeds', () => {
  const items = createInitialSeedGames();
  const baseAnime = items.find((g) => getItemMediaType(g) === 'anime')!;
  const pool = [
    {
      ...baseAnime,
      id: 101,
      title: 'Finished Anime',
      status: 'completed' as const,
      episodesWatched: 12,
      totalEpisodes: 12,
    },
    {
      ...baseAnime,
      id: 102,
      title: 'Active Fav Anime',
      status: 'playing' as const,
      isFavorite: true,
      episodesWatched: 5,
      totalEpisodes: 24,
      updatedAt: '2026-12-08T00:00:00.000Z',
    },
    {
      ...baseAnime,
      id: 103,
      title: 'Active Regular Anime',
      status: 'playing' as const,
      isFavorite: false,
      episodesWatched: 2,
      totalEpisodes: 12,
      updatedAt: '2026-12-09T00:00:00.000Z',
    },
  ];

  assert.equal(pickSmartWatchRecommendation(pool, 'anime', 0)?.id, 102);
  assert.equal(pickSmartWatchRecommendation(pool, 'anime', 1)?.id, 103);
  assert.equal(pickSmartWatchRecommendation([], 'anime', 0), null);
});

test('migrateLegacyGameCovers gracefully skips null, undefined, and malformed items without throwing', () => {
  const validItem = createInitialSeedGames()[0];
  const corrupted = [
    null,
    undefined,
    'broken-string',
    42,
    {},
    { id: 99, title: '   ' },
    { id: 100, title: 'Minimal Title Only' },
    validItem,
  ] as unknown as Parameters<typeof migrateLegacyGameCovers>[0];

  const result = migrateLegacyGameCovers(corrupted);
  assert.ok(result.some((g) => g.title === 'Minimal Title Only'));
  assert.ok(result.some((g) => g.title === validItem.title));
  const minimal = result.find((g) => g.title === 'Minimal Title Only')!;
  assert.equal(minimal.mediaType, 'game');
  assert.equal(minimal.hoursPlayed, 0);
  assert.deepEqual(minimal.sessions, []);
  assert.deepEqual(minimal.goals, []);
  assert.deepEqual(minimal.achievements, []);

  assert.deepEqual(
    migrateLegacyGameCovers(null as unknown as Parameters<typeof migrateLegacyGameCovers>[0]),
    []
  );
});





import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSteamHeaderFallbackUrl,
  buildSteamLibraryCoverUrl,
  computeCollectionCounts,
  createInitialSeedGames,
  filterAndSortGames,
  isSafeCoverUrl,
  migrateLegacyGameCovers,
  validateGameInput,
  type GameFormInput,
} from './games-logic';

test('seed library contains 8 distinct curated games with real Steam CDN cover URLs', () => {
  const games = createInitialSeedGames();
  assert.equal(games.length, 8);
  const titles = new Set(games.map((g) => g.title));
  assert.equal(titles.size, 8);
  for (const game of games) {
    assert.ok(
      game.coverUrl?.startsWith('https://shared.fastly.steamstatic.com/'),
      `Expected official Steam cover URL for ${game.title}`
    );
  }
});

test('Steam cover helpers and legacy cover migration work deterministically', () => {
  const url = buildSteamLibraryCoverUrl(1091500);
  assert.equal(
    url,
    'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1091500/library_600x900_2x.jpg'
  );
  assert.equal(
    buildSteamHeaderFallbackUrl(url),
    'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1091500/header.jpg'
  );

  const legacy = createInitialSeedGames().map((g) =>
    g.title === 'Elden Ring'
      ? { ...g, coverUrl: '/src/assets/images/cover_elden_horizon_123.jpg' }
      : g
  );
  const migrated = migrateLegacyGameCovers(legacy);
  const elden = migrated.find((g) => g.title === 'Elden Ring');
  assert.equal(elden?.coverUrl, buildSteamLibraryCoverUrl(1245620));
});

test('filterAndSortGames filters by status, favorites, platform, genre, and accent-insensitive search', () => {
  const games = createInitialSeedGames();

  const playing = filterAndSortGames(games, {
    collection: 'playing',
    query: '',
    platform: 'all',
    genre: 'all',
    sortBy: 'title',
  });
  assert.equal(playing.length, 3);
  assert.deepEqual(
    playing.map((g) => g.title),
    ['Balatro', 'Hades II', 'Hollow Knight: Silksong']
  );

  const favorites = filterAndSortGames(games, {
    collection: 'favorites',
    query: '',
    platform: 'all',
    genre: 'all',
    sortBy: 'hours',
  });
  assert.equal(favorites.length, 5);
  assert.equal(favorites[0].title, 'Elden Ring');

  // Accent-insensitive query matching notes ("bênçãos" -> "bencaos")
  const byNote = filterAndSortGames(games, {
    collection: 'all',
    query: 'bencaos',
    platform: 'all',
    genre: 'all',
    sortBy: 'updated',
  });
  assert.equal(byNote.length, 1);
  assert.equal(byNote[0].title, 'Hades II');

  // Combined platform + genre filter
  const macRpg = filterAndSortGames(games, {
    collection: 'all',
    query: '',
    platform: 'macOS',
    genre: 'RPG',
    sortBy: 'year',
  });
  assert.equal(macRpg.length, 1);
  assert.equal(macRpg[0].title, 'Disco Elysium');
});

test('computeCollectionCounts accurately totals statuses, favorites, and hours', () => {
  const games = createInitialSeedGames();
  const counts = computeCollectionCounts(games);

  assert.equal(counts.all, 8);
  assert.equal(counts.favorites, 5);
  assert.equal(counts.playing, 3);
  assert.equal(counts.completed, 3);
  assert.equal(counts.paused, 1);
  assert.equal(counts.wishlist, 1);
  assert.equal(counts.dropped, 0);
  assert.equal(counts.totalHours, 118 + 42 + 19 + 28 + 36 + 14 + 51 + 0);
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

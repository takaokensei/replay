import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeContinueProgress,
  resolveContinueWidescreenArt,
} from './continue-art';

test('resolveContinueWidescreenArt derives Steam library_hero and header fallback for Steam games', () => {
  const cover =
    'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1145350/library_600x900_2x.jpg';
  const art = resolveContinueWidescreenArt({
    mediaType: 'game',
    coverUrl: cover,
  });

  assert.equal(
    art.primaryWidescreenUrl,
    'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1145350/library_hero.jpg'
  );
  assert.equal(
    art.secondaryWidescreenUrl,
    'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1145350/header.jpg'
  );
  assert.equal(art.fallbackCoverUrl, cover);
});

test('resolveContinueWidescreenArt prioritizes user wallpaper and handles anime banners & sleeve covers', () => {
  const customWallpaper = 'https://cdn.example.com/custom-16x9.jpg';
  const animeBanner = 'https://s4.anilist.co/file/anilistcdn/media/anime/banner/154587.jpg';

  const withWallpaper = resolveContinueWidescreenArt(
    { mediaType: 'anime', coverUrl: 'https://cdn.example.com/poster.jpg' },
    { selectedWallpaperUrl: customWallpaper, animeBannerUrl: animeBanner }
  );
  assert.equal(withWallpaper.primaryWidescreenUrl, customWallpaper);
  assert.equal(withWallpaper.secondaryWidescreenUrl, animeBanner);

  const sleeveOnly = resolveContinueWidescreenArt({
    mediaType: 'game',
    coverUrl: 'sleeve:emerald',
  });
  assert.equal(sleeveOnly.primaryWidescreenUrl, null);
  assert.equal(sleeveOnly.secondaryWidescreenUrl, null);
  assert.equal(sleeveOnly.fallbackCoverUrl, null);
});

test('computeContinueProgress calculates honest anime ratios and game goal ratios without fabricating progress', () => {
  const animeHalf = computeContinueProgress({
    mediaType: 'anime',
    status: 'playing',
    episodesWatched: 12,
    totalEpisodes: 24,
    goals: [],
  });
  assert.equal(animeHalf.percent, 50);

  const animeStarted = computeContinueProgress({
    mediaType: 'anime',
    status: 'playing',
    episodesWatched: 1,
    totalEpisodes: 100,
    goals: [],
  });
  assert.equal(animeStarted.percent, 4);

  const gameWithGoals = computeContinueProgress({
    mediaType: 'game',
    status: 'playing',
    goals: [
      { id: '1', text: 'Beat Chronos', completed: true },
      { id: '2', text: 'Unlock all aspects', completed: false },
      { id: '3', text: 'Surface route', completed: true },
      { id: '4', text: '32 Fear run', completed: false },
    ],
  });
  assert.equal(gameWithGoals.percent, 50);
  assert.equal(gameWithGoals.completedGoals, 2);
  assert.equal(gameWithGoals.totalGoals, 4);

  const gameUnbounded = computeContinueProgress({
    mediaType: 'game',
    status: 'playing',
    goals: [],
  });
  assert.equal(gameUnbounded.percent, null);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDetailKickerSegments,
  isWideHeroBackdrop,
  resolveHeroBackdropCandidates,
  stepGalleryIndex,
} from './detail-stage';

test('resolveHeroBackdropCandidates prioritizes selected wallpaper then Steam hero/screenshot/bg without duplicates', () => {
  const list = resolveHeroBackdropCandidates({
    selectedWallpaperUrl: 'https://cdn.example.com/custom-hd.jpg',
    isAnime: false,
    directSteamAppId: 1145350,
    steamHeroUrl: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1145350/library_hero.jpg',
    steamFirstScreenshotUrl: 'https://cdn.example.com/shot-1.jpg',
    steamBackgroundUrl: 'https://cdn.example.com/bg.jpg',
  });

  assert.equal(list[0], 'https://cdn.example.com/custom-hd.jpg');
  assert.equal(list.length, 4);
  assert.equal(list[1], 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1145350/library_hero.jpg');
  assert.equal(list[2], 'https://cdn.example.com/shot-1.jpg');
  assert.equal(list[3], 'https://cdn.example.com/bg.jpg');
});

test('resolveHeroBackdropCandidates for anime prefers wide banners and falls back to HTTP cover URL', () => {
  const list = resolveHeroBackdropCandidates({
    isAnime: true,
    animeBannerUrl: 'https://s4.anilist.co/banner.jpg',
    animeWallpapers: [
      { url: 'https://cdn.example.com/portrait.jpg', aspect: 'portrait' },
      { url: 'https://cdn.example.com/wide-2.jpg', aspect: 'wide' },
    ],
    coverUrl: 'https://cdn.myanimelist.net/cover.jpg',
  });

  assert.deepEqual(list, [
    'https://s4.anilist.co/banner.jpg',
    'https://cdn.example.com/wide-2.jpg',
    'https://cdn.myanimelist.net/cover.jpg',
  ]);
  assert.equal(
    isWideHeroBackdrop({
      isAnime: true,
      activeHeroUrl: 'https://s4.anilist.co/banner.jpg',
      coverUrl: 'https://cdn.myanimelist.net/cover.jpg',
    }),
    true
  );
  assert.equal(
    isWideHeroBackdrop({
      isAnime: true,
      activeHeroUrl: 'https://cdn.myanimelist.net/cover.jpg',
      coverUrl: 'https://cdn.myanimelist.net/cover.jpg',
    }),
    false
  );
});

test('buildDetailKickerSegments returns clean unboxed metadata segments without empty entries', () => {
  const gameSegments = buildDetailKickerSegments({
    developer: 'Supergiant Games',
    releaseYear: 2024,
    isAnime: false,
    metacriticScore: 93,
  });
  assert.deepEqual(
    gameSegments.map((s) => s.text),
    ['Supergiant Games', '2024', 'Metacritic 93']
  );

  const animeSegments = buildDetailKickerSegments({
    developer: 'Madhouse',
    releaseYear: 2023,
    isAnime: true,
    malScore: 9.31,
  });
  assert.deepEqual(
    animeSegments.map((s) => s.text),
    ['Madhouse', '2023', 'MAL 9,31']
  );
  assert.equal(animeSegments[2]?.testId, 'anime-mal-score');
});

test('stepGalleryIndex wraps cleanly in both directions and handles empty galleries', () => {
  assert.equal(stepGalleryIndex(0, -1, 4), 3);
  assert.equal(stepGalleryIndex(3, 1, 4), 0);
  assert.equal(stepGalleryIndex(1, 1, 4), 2);
  assert.equal(stepGalleryIndex(null, 1, 4), null);
  assert.equal(stepGalleryIndex(0, 1, 0), null);
});

test('resolveHeroBackdropCandidates uses resolved gameWallpapers for non-Steam games and softens cover fallback', () => {
  const withWallpapers = resolveHeroBackdropCandidates({
    isAnime: false,
    gameWallpapers: [
      { url: 'https://store-images.s-microsoft.com/image/genshin-hero?w=1920&q=85', aspect: 'wide' },
      { url: 'https://store-images.s-microsoft.com/image/genshin-shot?w=1920&q=85', aspect: 'wide' },
    ],
    coverUrl: 'https://store-images.s-microsoft.com/image/genshin-poster',
  });

  assert.deepEqual(withWallpapers, [
    'https://store-images.s-microsoft.com/image/genshin-hero?w=1920&q=85',
    'https://store-images.s-microsoft.com/image/genshin-shot?w=1920&q=85',
  ]);
  assert.equal(
    isWideHeroBackdrop({
      isAnime: false,
      activeHeroUrl: withWallpapers[0],
      coverUrl: 'https://store-images.s-microsoft.com/image/genshin-poster',
    }),
    true
  );

  const fallbackOnly = resolveHeroBackdropCandidates({
    isAnime: false,
    coverUrl: 'https://store-images.s-microsoft.com/image/genshin-poster',
  });
  assert.deepEqual(fallbackOnly, [
    'https://store-images.s-microsoft.com/image/genshin-poster',
  ]);
  assert.equal(
    isWideHeroBackdrop({
      isAnime: false,
      activeHeroUrl: fallbackOnly[0],
      coverUrl: 'https://store-images.s-microsoft.com/image/genshin-poster',
    }),
    false
  );
});

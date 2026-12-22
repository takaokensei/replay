import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractGogGameWallpapers,
  extractMicrosoftGameWallpapers,
  isAllowedGameWallpaperUrl,
} from './gameWallpaperResolver.ts';

test('isAllowedGameWallpaperUrl accepts trusted official game CDNs and rejects untrusted or non-HTTPS URLs', () => {
  assert.equal(
    isAllowedGameWallpaperUrl('https://store-images.s-microsoft.com/image/apps.1234.hero'),
    true
  );
  assert.equal(
    isAllowedGameWallpaperUrl('https://images.gog-statics.com/abc_1600.jpg'),
    true
  );
  assert.equal(
    isAllowedGameWallpaperUrl('https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1245620/library_hero.jpg'),
    true
  );
  assert.equal(
    isAllowedGameWallpaperUrl('https://w.wallhaven.cc/full/ab/wallhaven-ab1234.jpg'),
    true
  );
  assert.equal(
    isAllowedGameWallpaperUrl('http://store-images.s-microsoft.com/image/apps.1234.hero'),
    false
  );
  assert.equal(
    isAllowedGameWallpaperUrl('https://evil.example.com/wallpaper.jpg'),
    false
  );
  assert.equal(
    isAllowedGameWallpaperUrl('javascript:alert(1)'),
    false
  );
});

test('extractMicrosoftGameWallpapers prioritizes SuperHeroArt over TitledHeroArt and filters out portrait/low-res images', () => {
  const wallpapers = extractMicrosoftGameWallpapers(
    [
      {
        ImagePurpose: 'Poster',
        Uri: '//store-images.s-microsoft.com/image/poster',
        Width: 720,
        Height: 1080,
      },
      {
        ImagePurpose: 'Screenshot',
        Uri: '//store-images.s-microsoft.com/image/shot-1',
        Width: 1920,
        Height: 1080,
      },
      {
        ImagePurpose: 'Screenshot',
        Uri: '//store-images.s-microsoft.com/image/shot-lowres',
        Width: 640,
        Height: 360,
      },
      {
        ImagePurpose: 'TitledHeroArt',
        Uri: '//store-images.s-microsoft.com/image/titled-hero',
        Width: 1920,
        Height: 1080,
      },
      {
        ImagePurpose: 'SuperHeroArt',
        Uri: '//store-images.s-microsoft.com/image/super-hero',
        Width: 1920,
        Height: 1080,
      },
    ],
    'Genshin Impact'
  );

  assert.equal(wallpapers.length, 3);
  assert.equal(wallpapers[0].source, 'microsoft');
  assert.ok(wallpapers[0].url.includes('/image/super-hero'));
  assert.ok(wallpapers[0].url.includes('w=1920'));
  assert.ok(wallpapers[1].url.includes('/image/titled-hero'));
  assert.ok(wallpapers[2].url.includes('/image/shot-1'));
  assert.equal(wallpapers[2].label, 'Genshin Impact · Cena 1');
});

test('extractGogGameWallpapers formats template URLs and rejects untrusted hosts', () => {
  const wallpapers = extractGogGameWallpapers(
    {
      title: 'The Witcher 3',
      coverHorizontal: 'https://images.gog-statics.com/witcher_cover_{formatter}.jpg',
      screenshots: [
        'https://images.gog-statics.com/witcher_shot1_{formatter}.jpg',
        'https://untrusted.example.org/bad.jpg',
      ],
    },
    'The Witcher 3'
  );

  assert.equal(wallpapers.length, 2);
  assert.equal(
    wallpapers[0].url,
    'https://images.gog-statics.com/witcher_cover_1600.jpg'
  );
  assert.equal(
    wallpapers[1].url,
    'https://images.gog-statics.com/witcher_shot1_1600.jpg'
  );
  assert.equal(wallpapers[0].source, 'gog');
});

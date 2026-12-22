import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildAnimeTitleAliases,
  buildPrecisionWallhavenQuery,
  evaluateWallhavenCandidate,
  isHighResLandscapeDimensions,
} from './wallpaperCurator.ts';

describe('server/wallpaperCurator', () => {
  it('builds quoted Wallhaven queries with crossover/waifu/collage exclusions', () => {
    const query = buildPrecisionWallhavenQuery('Sword Art Online: Season 2');
    assert.ok(query.startsWith('"Sword Art Online"'));
    assert.ok(query.includes('-crossover'));
    assert.ok(query.includes('-collage'));
    assert.ok(query.includes('-waifu'));
    assert.ok(query.includes('-logo'));
  });

  it('extracts normalized title aliases including franchise root and synonyms', () => {
    const aliases = buildAnimeTitleAliases({
      english: 'Sword Art Online: Alicization',
      romaji: 'Sword Art Online',
      synonyms: ['SAO'],
    });
    assert.ok(aliases.includes('sword art online'));
    assert.ok(aliases.includes('sword art online alicization'));
    assert.ok(aliases.includes('sao'));
  });

  it('enforces HD+ widescreen dimensions and rejects portrait or sub-HD art', () => {
    assert.equal(isHighResLandscapeDimensions(1920, 1080), true);
    assert.equal(isHighResLandscapeDimensions(2560, 1440), true);
    assert.equal(isHighResLandscapeDimensions(1280, 720), true);
    assert.equal(isHighResLandscapeDimensions(800, 600), false);
    assert.equal(isHighResLandscapeDimensions(1080, 1920), false);
    assert.equal(isHighResLandscapeDimensions(1200, 1200), false);
  });

  it('hard-rejects "Waifu" and multi-anime collage wallpapers even when tagged with Sword Art Online', () => {
    const aliases = buildAnimeTitleAliases({
      english: 'Sword Art Online',
      romaji: 'Sword Art Online',
    });

    const waifuCollage = evaluateWallhavenCandidate(
      {
        id: 'wh-waifu',
        path: 'https://w.wallhaven.cc/full/waifu.jpg',
        width: 2560,
        height: 1440,
        tags: [
          { name: 'Sword Art Online', category: 'Anime & Manga' },
          { name: 'Waifu', category: 'Anime & Manga' },
          { name: 'collage', category: 'General' },
        ],
      },
      aliases,
      ['Kirito', 'Asuna']
    );
    assert.equal(waifuCollage.accepted, false);
    assert.ok(waifuCollage.reason?.startsWith('blocked_tag:'));
  });

  it('hard-rejects multi-anime crossover lineups (e.g. Asuna + Saber + Reimu + Kurumi)', () => {
    const aliases = buildAnimeTitleAliases({
      english: 'Sword Art Online',
      romaji: 'Sword Art Online',
    });

    const multiCrossover = evaluateWallhavenCandidate(
      {
        id: 'wh-lineup',
        path: 'https://w.wallhaven.cc/full/lineup.jpg',
        width: 1920,
        height: 1080,
        tags: [
          { name: 'Sword Art Online', category: 'Anime & Manga' },
          { name: 'Fate/stay night', category: 'Anime & Manga' },
          { name: 'Touhou', category: 'Anime & Manga' },
          { name: 'Date A Live', category: 'Anime & Manga' },
          { name: 'Asuna Yuuki', category: 'Characters' },
        ],
      },
      aliases,
      ['Kirito', 'Asuna Yuuki']
    );
    assert.equal(multiCrossover.accepted, false);
    assert.equal(multiCrossover.reason, 'multi_series_crossover');
  });

  it('rejects unrelated anime fanart that has no matching title or character tag', () => {
    const aliases = buildAnimeTitleAliases({
      english: 'Sword Art Online',
      romaji: 'Sword Art Online',
    });

    const unrelated = evaluateWallhavenCandidate(
      {
        id: 'wh-unrelated',
        path: 'https://w.wallhaven.cc/full/unrelated.jpg',
        width: 1920,
        height: 1080,
        tags: [
          { name: 'Genshin Impact', category: 'Games' },
          { name: 'landscape', category: 'General' },
        ],
      },
      aliases,
      ['Kirito', 'Asuna']
    );
    assert.equal(unrelated.accepted, false);
    assert.equal(unrelated.reason, 'no_title_or_character_match');
  });

  it('accepts high-res single-anime wallpapers matching the title or lead character', () => {
    const aliases = buildAnimeTitleAliases({
      english: 'Sword Art Online',
      romaji: 'Sword Art Online',
    });

    const genuineSao = evaluateWallhavenCandidate(
      {
        id: 'wh-sao-aincrad',
        path: 'https://w.wallhaven.cc/full/sao.jpg',
        width: 3840,
        height: 2160,
        tags: [
          { name: 'Sword Art Online', category: 'Anime & Manga' },
          { name: 'Kirito', category: 'Characters' },
          { name: 'Aincrad', category: 'General' },
          { name: 'sky', category: 'General' },
        ],
      },
      aliases,
      ['Kirito', 'Asuna']
    );

    assert.equal(genuineSao.accepted, true);
    assert.equal(genuineSao.matchedTag, 'Sword Art Online');
    assert.ok(genuineSao.relevanceScore >= 90);
  });
});

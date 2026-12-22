import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGameCoverSearchQueries,
  extractMicrosoftBigId,
  isAllowedResolvedCoverUrl,
  normalizeMicrosoftPosterUrl,
  scoreGameCoverMatch,
  selectBestMicrosoftCandidate,
  selectBestSteamCandidate,
  stripEditionSuffixes,
} from './gameCoverResolver.ts';

test('stripEditionSuffixes and buildGameCoverSearchQueries clean Playnite titles accurately', () => {
  assert.equal(
    stripEditionSuffixes('Dragon Quest XI: Echoes of an Elusive Age - Edition of Light'),
    'Dragon Quest XI: Echoes of an Elusive Age'
  );
  assert.equal(stripEditionSuffixes('Grid 2: Reloaded Edition'), 'Grid 2');
  assert.equal(
    stripEditionSuffixes('Final Fantasy XV: Windows Edition'),
    'Final Fantasy XV'
  );

  const dqQueries = buildGameCoverSearchQueries(
    'Dragon Quest XI: Echoes of an Elusive Age - Edition of Light'
  );
  assert.ok(dqQueries.includes('Dragon Quest XI: Echoes of an Elusive Age'));
  assert.ok(dqQueries.includes('Dragon Quest XI'));

  const gridQueries = buildGameCoverSearchQueries('Grid 2: Reloaded Edition');
  assert.equal(gridQueries[0], 'Grid 2');
});

test('scoreGameCoverMatch accepts valid official editions for all user screenshot titles', () => {
  assert.ok(
    scoreGameCoverMatch(
      'Dragon Quest XI: Echoes of an Elusive Age - Edition of Light',
      'DRAGON QUEST® XI S: Echoes of an Elusive Age - Definitive Edition'
    ) >= 75
  );
  assert.ok(
    scoreGameCoverMatch(
      'Final Fantasy VII Rebirth',
      'FINAL FANTASY VII REBIRTH'
    ) === 100
  );
  assert.ok(
    scoreGameCoverMatch('Genshin Impact', 'Genshin Impact') === 100
  );
  assert.ok(
    scoreGameCoverMatch('Ghost of Tsushima', "Ghost of Tsushima DIRECTOR'S CUT") >= 90
  );
  assert.ok(
    scoreGameCoverMatch('Grand Theft Auto V', 'Grand Theft Auto V Enhanced') >= 90
  );
  assert.ok(
    scoreGameCoverMatch('Grid 2: Reloaded Edition', 'Grid 2') === 100
  );
  assert.ok(
    scoreGameCoverMatch('Marvel Cosmic Invasion', 'MARVEL Cosmic Invasion') === 100
  );
});

test('scoreGameCoverMatch rejects DLC, currency packs, soundtracks, and false-positive sequels', () => {
  assert.equal(
    scoreGameCoverMatch('Grid 2: Reloaded Edition', 'DG2: Defense Grid 2'),
    0
  );
  assert.equal(
    scoreGameCoverMatch('Genshin Impact', 'Genshin Impact - 6480 Genesis Crystals'),
    0
  );
  assert.equal(
    scoreGameCoverMatch('Genshin Impact', 'Genshin Impact - Chronal Nexus Pack'),
    0
  );
  assert.equal(
    scoreGameCoverMatch('Final Fantasy VII Rebirth', 'Final Fantasy VII Remake Intergrade'),
    0
  );
  assert.equal(
    scoreGameCoverMatch('Ghost of Tsushima', 'Ghost of Tsushima: Original Soundtrack'),
    0
  );
  assert.equal(
    scoreGameCoverMatch('Grand Theft Auto V', 'Grand Theft Auto IV'),
    0
  );
  assert.equal(
    scoreGameCoverMatch('Marvel Cosmic Invasion', 'Marvel Cosmic Invasion Demo'),
    0
  );
});

test('selectBestSteamCandidate and selectBestMicrosoftCandidate pick main game over add-ons', () => {
  const steamPick = selectBestSteamCandidate('Ghost of Tsushima', [
    { id: 999, name: 'Ghost of Tsushima: Legends (Unlock)' },
    { id: 2215430, name: "Ghost of Tsushima DIRECTOR'S CUT" },
  ]);
  assert.equal(steamPick?.candidate.id, 2215430);

  const msPick = selectBestMicrosoftCandidate('Genshin Impact', [
    {
      Title: 'Genshin Impact: Chronal Nexus',
      Url: 'https://www.xbox.com/en-us/games/store/p/genshin-impact-chronal/9p1234567890',
      Source: 'Game',
    },
    {
      Title: 'Genshin Impact',
      Url: 'https://www.microsoft.com/en-us/p/genshin-impact/9n7tffrrzcc9',
      Source: 'Game',
    },
  ]);
  assert.equal(msPick?.bigId, '9n7tffrrzcc9');
  assert.equal(
    extractMicrosoftBigId('https://www.microsoft.com/en-us/p/genshin-impact/9n7tffrrzcc9'),
    '9n7tffrrzcc9'
  );
});

test('normalizeMicrosoftPosterUrl and isAllowedResolvedCoverUrl enforce vertical poster and host allowlist', () => {
  const poster = normalizeMicrosoftPosterUrl([
    {
      ImagePurpose: 'SuperHeroArt',
      Uri: '//store-images.s-microsoft.com/image/hero.jpg',
    },
    {
      ImagePurpose: 'Poster',
      Uri: '//store-images.s-microsoft.com/image/apps.58853.poster.jpg',
    },
  ]);
  assert.ok(poster?.startsWith('https://store-images.s-microsoft.com/image/apps.58853.poster.jpg'));
  assert.ok(poster?.includes('w=600'));
  assert.ok(poster?.includes('h=900'));

  assert.equal(
    isAllowedResolvedCoverUrl('https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/44350/library_600x900_2x.jpg'),
    true
  );
  assert.equal(
    isAllowedResolvedCoverUrl('https://images.gog-statics.com/cover.jpg'),
    true
  );
  assert.equal(isAllowedResolvedCoverUrl('http://127.0.0.1/evil.jpg'), false);
  assert.equal(isAllowedResolvedCoverUrl('https://evil.example.com/cover.jpg'), false);
  assert.equal(isAllowedResolvedCoverUrl('javascript:alert(1)'), false);
});

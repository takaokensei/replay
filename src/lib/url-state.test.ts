import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAppUrlSearch, parseAppUrlState } from './url-state';
import { shouldShowStartupProfileGate } from './profiles';

test('parseAppUrlState parses media, collection, item, and profile safely', () => {
  assert.deepEqual(parseAppUrlState('?media=anime&collection=watching'), {
    media: 'anime',
  });
  assert.deepEqual(parseAppUrlState('?media=anime&collection=playing'), {
    media: 'anime',
    collection: 'playing',
  });
  assert.deepEqual(parseAppUrlState('?media=anime&item=42'), {
    media: 'anime',
    itemId: 42,
    profileOpen: false,
  });
  assert.deepEqual(parseAppUrlState('?view=profile&item=99'), {
    profileOpen: true,
    itemId: null,
  });
  assert.deepEqual(parseAppUrlState('?item=invalid&collection=nope'), {});
});

test('buildAppUrlSearch emits minimal clean query strings and preserves unrelated params', () => {
  assert.equal(
    buildAppUrlSearch({
      media: 'game',
      collection: 'all',
      itemId: null,
      profileOpen: false,
    }),
    ''
  );
  assert.equal(
    buildAppUrlSearch(
      {
        media: 'anime',
        collection: 'favorites',
        itemId: null,
        profileOpen: false,
      },
      '?autostart=1'
    ),
    '?autostart=1&media=anime&collection=favorites'
  );
  assert.equal(
    buildAppUrlSearch({
      media: 'anime',
      collection: 'all',
      itemId: 7,
      profileOpen: false,
    }),
    '?media=anime&item=7'
  );
  assert.equal(
    buildAppUrlSearch({
      media: 'game',
      collection: 'favorites',
      itemId: 7,
      profileOpen: true,
    }),
    '?view=profile'
  );
});

test('shouldShowStartupProfileGate opens directly for 1 profile and prompts for 2+ profiles', () => {
  assert.equal(shouldShowStartupProfileGate(1, ''), false);
  assert.equal(shouldShowStartupProfileGate(2, ''), true);
  assert.equal(shouldShowStartupProfileGate(2, '?autostart=1'), false);
  assert.equal(shouldShowStartupProfileGate(1, '?profiles=1'), true);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAppUrlSearch,
  decideHistoryWriteMode,
  getPrimaryViewSignature,
  parseAppUrlState,
} from './url-state';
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

test('getPrimaryViewSignature and decideHistoryWriteMode distinguish primary view transitions from in-view filter updates', () => {

  assert.equal(getPrimaryViewSignature({ profileOpen: false, itemId: null }), 'library');
  assert.equal(getPrimaryViewSignature({ profileOpen: false, itemId: 12 }), 'item:12');
  assert.equal(getPrimaryViewSignature({ profileOpen: true, itemId: 12 }), 'profile');

  // Identical URL produces no history write
  assert.equal(
    decideHistoryWriteMode({
      nextUrl: '/?media=anime',
      currentUrl: '/?media=anime',
      hasMounted: true,
      prevViewSig: 'library',
      nextViewSig: 'library',
    }),
    'none'
  );

  // Initial mount always replaces rather than polluting Back stack
  assert.equal(
    decideHistoryWriteMode({
      nextUrl: '/?item=12',
      currentUrl: '/',
      hasMounted: false,
      prevViewSig: 'library',
      nextViewSig: 'item:12',
    }),
    'replace'
  );

  // Opening item detail or profile after mount pushes a Back-navigable entry
  assert.equal(
    decideHistoryWriteMode({
      nextUrl: '/?item=12',
      currentUrl: '/',
      hasMounted: true,
      prevViewSig: 'library',
      nextViewSig: 'item:12',
    }),
    'push'
  );

  // Switching sidebar collection inside library replaces in place
  assert.equal(
    decideHistoryWriteMode({
      nextUrl: '/?collection=favorites',
      currentUrl: '/',
      hasMounted: true,
      prevViewSig: 'library',
      nextViewSig: 'library',
    }),
    'replace'
  );
});


import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAnimeCommunityKey,
  buildDriveShareUrl,
  buildLinkedDriveSourceFromGift,
  buildPreviewReceivedGift,
  canTransitionGiftStatus,
  DEFAULT_COMMUNITY_PREFERENCE,
  loadCommunityPreference,
  sanitizeCommunityHandle,
  saveCommunityPreference,
  validateAnimeGiftDraft,
  validateAnimeReviewDraft,
} from './community.ts';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

test('community mode defaults strictly to OFF (local-first private)', () => {
  const storage = createMemoryStorage();
  const pref = loadCommunityPreference(storage);
  assert.equal(DEFAULT_COMMUNITY_PREFERENCE.enabled, false);
  assert.equal(pref.enabled, false);
  assert.equal(pref.handle, '');
  assert.equal(pref.bio, '');
});

test('saveCommunityPreference persists opt-in choice and sanitizes handle', () => {
  const storage = createMemoryStorage();
  const saved = saveCommunityPreference(
    {
      enabled: true,
      handle: '@João Silva!!',
      bio: '  Acompanhando animes da temporada.  ',
    },
    storage,
    'profile-main'
  );
  assert.equal(saved.enabled, true);
  assert.equal(saved.handle, 'joao_silva');
  assert.equal(saved.bio, 'Acompanhando animes da temporada.');

  const reloaded = loadCommunityPreference(storage, 'profile-main');
  assert.deepEqual(reloaded, saved);
});

test('sanitizeCommunityHandle enforces ^[a-z0-9_]{3,32}$ and recovers from short inputs', () => {
  assert.equal(sanitizeCommunityHandle('@Hana.Cinema'), 'hana_cinema');
  assert.equal(sanitizeCommunityHandle('  Café_99 '), 'cafe_99');
  assert.match(sanitizeCommunityHandle('a'), /^[a-z0-9_]{3,32}$/);
  assert.ok(sanitizeCommunityHandle('x'.repeat(80)).length <= 32);
});

test('buildAnimeCommunityKey prioritizes MAL externalId and falls back to normalized slug', () => {
  assert.equal(
    buildAnimeCommunityKey({
      id: 7,
      externalId: 'mal-52991',
      title: 'Sousou no Frieren',
    }),
    'mal-52991'
  );
  assert.equal(
    buildAnimeCommunityKey({
      id: 9,
      externalId: null,
      title: 'Steins;Gate 0',
    }),
    'anime-steins-gate-0'
  );
});

test('validateAnimeReviewDraft enforces body, length, and 0..10 rating bounds', () => {
  assert.deepEqual(
    validateAnimeReviewDraft({
      animeKey: 'mal-52991',
      animeTitle: 'Frieren',
      body: 'Excelente direção.',
      rating: 10,
    }),
    { ok: true }
  );
  assert.deepEqual(
    validateAnimeReviewDraft({
      animeKey: 'mal-52991',
      animeTitle: 'Frieren',
      body: '   ',
      rating: 8,
    }),
    { ok: false, reason: 'empty_body' }
  );
  assert.deepEqual(
    validateAnimeReviewDraft({
      animeKey: 'mal-52991',
      animeTitle: 'Frieren',
      body: 'a'.repeat(1501),
      rating: 8,
    }),
    { ok: false, reason: 'too_long' }
  );
  assert.deepEqual(
    validateAnimeReviewDraft({
      animeKey: 'mal-52991',
      animeTitle: 'Frieren',
      body: 'Nota inválida',
      rating: 11,
    }),
    { ok: false, reason: 'invalid_rating' }
  );
});

test('validateAnimeGiftDraft blocks self-gifting and missing Drive folder', () => {
  assert.deepEqual(
    validateAnimeGiftDraft({
      senderUid: 'u1',
      recipientUid: 'u1',
      recipientHandle: 'alice',
      animeKey: 'mal-52991',
      animeTitle: 'Frieren',
      driveFolderId: 'folder-1',
      driveFolderName: 'Frieren BD',
      personalNote: 'Aproveite!',
    }),
    { ok: false, reason: 'self_gift' }
  );
  assert.deepEqual(
    validateAnimeGiftDraft({
      senderUid: 'u1',
      recipientUid: 'u2',
      recipientHandle: 'hana_cinema',
      animeKey: 'mal-52991',
      animeTitle: 'Frieren',
      driveFolderId: '',
      driveFolderName: '',
      personalNote: '',
    }),
    { ok: false, reason: 'missing_drive_source' }
  );
  assert.deepEqual(
    validateAnimeGiftDraft({
      senderUid: 'u1',
      recipientUid: 'u2',
      recipientHandle: 'hana_cinema',
      animeKey: 'mal-52991',
      animeTitle: 'Frieren',
      driveFolderId: 'folder-123',
      driveFolderName: 'Frieren BD',
      personalNote: 'Minha coleção favorita!',
    }),
    { ok: true }
  );
});

test('canTransitionGiftStatus locks terminal states (accepted / declined)', () => {
  assert.equal(canTransitionGiftStatus('pending', 'opened'), true);
  assert.equal(canTransitionGiftStatus('pending', 'accepted'), true);
  assert.equal(canTransitionGiftStatus('opened', 'accepted'), true);
  assert.equal(canTransitionGiftStatus('opened', 'declined'), true);
  assert.equal(canTransitionGiftStatus('accepted', 'declined'), false);
  assert.equal(canTransitionGiftStatus('accepted', 'pending'), false);
  assert.equal(canTransitionGiftStatus('declined', 'accepted'), false);
});

test('buildLinkedDriveSourceFromGift scopes access exclusively to the gifted Drive folder', () => {
  const gift = buildPreviewReceivedGift('u_me', 'meu_perfil');
  const linked = buildLinkedDriveSourceFromGift(gift, '2026-12-26T12:00:00.000Z');
  assert.equal(linked.id, gift.driveFolderId);
  assert.equal(linked.name, gift.driveFolderName);
  assert.equal(linked.kind, 'folder');
  assert.equal(linked.linkedAt, '2026-12-26T12:00:00.000Z');
  assert.equal(
    buildDriveShareUrl('abc123', 'folder'),
    'https://drive.google.com/drive/folders/abc123?usp=sharing'
  );
});

test('parseCommunityDeepLink parses @handle, tabs, and ignores empty or unrelated queries', async () => {
  const { parseCommunityDeepLink, buildCommunityProfileShareUrl } = await import('./community.ts');

  assert.equal(parseCommunityDeepLink(''), null);
  assert.equal(parseCommunityDeepLink('?media=anime'), null);
  assert.deepEqual(parseCommunityDeepLink('?community=1'), {
    open: true,
    tab: 'profiles',
    memberHandle: null,
  });
  assert.deepEqual(parseCommunityDeepLink('?community=reviews'), {
    open: true,
    tab: 'reviews',
    memberHandle: null,
  });
  assert.deepEqual(parseCommunityDeepLink('?community=gifts'), {
    open: true,
    tab: 'gifts',
    memberHandle: null,
  });
  assert.deepEqual(parseCommunityDeepLink('?autostart=1&community=@Hana_Cinema'), {
    open: true,
    tab: 'profiles',
    memberHandle: 'hana_cinema',
  });
  assert.equal(
    buildCommunityProfileShareUrl('https://replay.app/', 'Hana_Cinema'),
    'https://replay.app/?community=@hana_cinema'
  );
});

test('buildOwnCommunityProfileSnapshot aggregates anime, games, episodes, and caps favorites at 6', async () => {
  const { buildOwnCommunityProfileSnapshot } = await import('./community.ts');
  const snapshot = buildOwnCommunityProfileSnapshot({
    uid: 'u_self',
    handle: 'self_user',
    displayName: 'Self User',
    bio: 'Anime & RPGs',
    avatarUrl: '',
    accentPreset: 'graphite',
    isPublic: true,
    items: [
      { mediaType: 'game', title: 'Elden Ring', episodesWatched: undefined, isFavorite: true },
      ...Array.from({ length: 8 }, (_, idx) => ({
        mediaType: 'anime' as const,
        title: `Anime ${idx + 1}`,
        episodesWatched: idx === 0 ? -5 : 12,
        isFavorite: true,
      })),
    ],
  });

  assert.equal(snapshot.animeCount, 8);
  assert.equal(snapshot.gamesCount, 1);
  assert.equal(snapshot.episodesWatched, 7 * 12);
  assert.equal(snapshot.favoriteAnimeTitles.length, 6);
  assert.equal(snapshot.favoriteAnimeTitles[0], 'Anime 1');
  assert.equal(snapshot.favoriteAnimeTitles[5], 'Anime 6');
});

test('mergeCommunityProfiles appends demo profiles only when fewer than 2 live profiles exist', async () => {
  const { mergeCommunityProfiles, buildPreviewCommunityProfiles } = await import('./community.ts');
  const own = {
    uid: 'u_self',
    handle: 'me',
    displayName: 'Me',
    bio: '',
    avatarUrl: '',
    accentPreset: 'graphite',
    favoriteAnimeTitles: [],
    animeCount: 2,
    gamesCount: 1,
    episodesWatched: 24,
    isPublic: true,
  };
  const demos = buildPreviewCommunityProfiles();

  const withFallback = mergeCommunityProfiles(own, [], demos, '2026-12-26T12:00:00.000Z');
  assert.equal(withFallback.length, 1 + demos.length);
  assert.equal(withFallback[0].uid, 'u_self');

  const otherLive = { ...own, uid: 'u_peer', handle: 'peer', displayName: 'Peer' };
  const withoutFallback = mergeCommunityProfiles(
    own,
    [otherLive],
    demos,
    '2026-12-26T12:00:00.000Z'
  );
  assert.equal(withoutFallback.length, 2);
  assert.equal(withoutFallback.some((p) => p.isDemo), false);
});

test('findMatchingAnimeForGift matches by canonical animeKey or normalized title and ignores games', async () => {
  const { findMatchingAnimeForGift } = await import('./community.ts');
  const library = [
    { id: 1, mediaType: 'game' as const, externalId: null, title: 'Sousou no Frieren' },
    { id: 2, mediaType: 'anime' as const, externalId: 'mal-52991', title: 'Frieren' },
    { id: 3, mediaType: 'anime' as const, externalId: null, title: '  Cowboy Bebop  ' },
  ];

  const byKey = findMatchingAnimeForGift(library, {
    animeKey: 'mal-52991',
    animeTitle: 'Sousou no Frieren',
  });
  assert.equal(byKey?.id, 2);

  const byTitle = findMatchingAnimeForGift(library, {
    animeKey: 'mal-1',
    animeTitle: 'cowboy bebop',
  });
  assert.equal(byTitle?.id, 3);

  const notFound = findMatchingAnimeForGift(library, {
    animeKey: 'mal-999999',
    animeTitle: 'Unknown Anime',
  });
  assert.equal(notFound, undefined);
});

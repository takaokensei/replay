import test from 'node:test';
import assert from 'node:assert/strict';
import {
  consumeMalOAuthState,
  createMalOAuthState,
  formatMalTokenErrorMessage,
  generateMalCodeVerifier,
  isAllowedRequestOrigin,
  mapMalV2RowToLibrary,
  normalizeMalDateString,
  parseMalPublicFinishDate,
  renderMalOAuthCallbackHtml,
} from './malOAuth.ts';

test('generateMalCodeVerifier produces RFC 7636 plain PKCE verifier (43..128 chars)', () => {
  const v1 = generateMalCodeVerifier();
  const v2 = generateMalCodeVerifier();
  assert.ok(v1.length >= 43 && v1.length <= 128);
  assert.match(v1, /^[A-Za-z0-9._~-]+$/);
  assert.notEqual(v1, v2);
});

test('createMalOAuthState / consumeMalOAuthState enforces browser nonce and single-use', () => {
  const { state, nonce, codeVerifier } = createMalOAuthState();

  const wrong = consumeMalOAuthState(state, 'wrong-nonce');
  assert.equal(wrong.valid, false);
  const replayAfterFail = consumeMalOAuthState(state, nonce);
  assert.equal(replayAfterFail.valid, false);

  const fresh = createMalOAuthState();
  const ok = consumeMalOAuthState(fresh.state, fresh.nonce);
  assert.equal(ok.valid, true);
  if (ok.valid) {
    assert.equal(ok.codeVerifier, fresh.codeVerifier);
  }
  const replay = consumeMalOAuthState(fresh.state, fresh.nonce);
  assert.equal(replay.valid, false);
  assert.ok(codeVerifier.length >= 43);
});

test('normalizeMalDateString parses YYYY-MM-DD, ISO timestamps, YYYY-MM and rejects placeholders', () => {
  assert.equal(normalizeMalDateString('2025-07-14'), '2025-07-14');
  assert.equal(normalizeMalDateString('2024-11-03T18:22:00+00:00'), '2024-11-03');
  assert.equal(normalizeMalDateString('2023-08'), '2023-08-15');
  assert.equal(normalizeMalDateString('0000-00-00'), null);
  assert.equal(normalizeMalDateString('invalid'), null);
  assert.equal(normalizeMalDateString(null), null);
});

test('mapMalV2RowToLibrary extracts real finish_date and rejects unsafe cover URLs', () => {
  const safeUrl = (u: string) => u.startsWith('https://cdn.myanimelist.net/');
  const mapped = mapMalV2RowToLibrary(
    {
      node: {
        id: 52991,
        title: 'Sousou no Frieren',
        main_picture: { large: 'https://cdn.myanimelist.net/images/anime/frieren.jpg' },
        num_episodes: 28,
        start_season: { year: 2023 },
        genres: [{ name: 'Fantasy' }],
        studios: [{ name: 'Madhouse' }],
      },
      list_status: {
        status: 'completed',
        score: 10,
        num_episodes_watched: 28,
        start_date: '2024-01-05',
        finish_date: '2024-03-22',
        updated_at: '2026-12-10T10:00:00+00:00',
      },
    },
    (g) => g[0] || 'Action',
    safeUrl
  );

  assert.ok(mapped);
  assert.equal(mapped.externalId, 'mal:52991');
  assert.equal(mapped.completedAt, '2024-03-22');
  assert.equal(mapped.startedAt, '2024-01-05');
  assert.equal(mapped.item.status, 'completed');
  assert.equal(mapped.item.rating, 5);
  assert.equal(mapped.item.episodesWatched, 28);
  assert.equal(
    mapped.item.coverUrl,
    'https://cdn.myanimelist.net/images/anime/frieren.jpg'
  );

  const watching = mapMalV2RowToLibrary(
    {
      node: {
        id: 21,
        title: 'One Piece',
        main_picture: { large: 'http://insecure.example/cover.jpg' },
      },
      list_status: {
        status: 'watching',
        num_episodes_watched: 1120,
        updated_at: '2026-12-10T10:00:00+00:00',
      },
    },
    () => 'Adventure',
    safeUrl
  );

  assert.ok(watching);
  assert.equal(watching.completedAt, null);
  assert.equal(watching.item.coverUrl, null);
});

test('renderMalOAuthCallbackHtml escapes script breakouts and targets window.location.origin', () => {
  const html = renderMalOAuthCallbackHtml(false, '</script><script>alert(1)</script>');
  assert.equal(html.includes('</script><script>alert(1)'), false);
  assert.equal(html.includes('window.location.origin'), true);
  assert.equal(html.includes("postMessage(msg, '*')"), false);
});

test('isAllowedRequestOrigin rejects missing or foreign origins', () => {
  assert.equal(isAllowedRequestOrigin(undefined), false);
  assert.equal(isAllowedRequestOrigin('https://evil.example'), false);
});

test('parseMalPublicFinishDate parses YYYY-MM-DD, MM-DD-YY, MM-DD-YYYY and Unix updated_at fallback', () => {
  assert.equal(parseMalPublicFinishDate('2025-07-14', null), '2025-07-14');
  assert.equal(parseMalPublicFinishDate('03-22-24', null), '2024-03-22');
  assert.equal(parseMalPublicFinishDate('11-05-1998', null), '1998-11-05');
  assert.equal(parseMalPublicFinishDate('08-19-96', null), '1996-08-19');
  // Placeholder dates fall back to updated_at Unix seconds
  assert.equal(parseMalPublicFinishDate('00-00-00', 1735689600), '2025-01-01');
  assert.equal(parseMalPublicFinishDate(null, 1735689600), '2025-01-01');
  // Rejects invalid dates and out-of-range timestamps
  assert.equal(parseMalPublicFinishDate('13-40-25', null), null);
  assert.equal(parseMalPublicFinishDate('', 0), null);
  assert.equal(parseMalPublicFinishDate(null, null), null);
});

test('formatMalTokenErrorMessage maps invalid_client, invalid_grant and redirect mismatches clearly', () => {
  const clientErr = formatMalTokenErrorMessage(
    'invalid_client',
    'Client authentication failed',
    'https://app.example/auth/mal/callback'
  );
  assert.match(clientErr, /MAL_CLIENT_ID/);
  assert.match(clientErr, /MAL_CLIENT_SECRET/);

  const redirectErr = formatMalTokenErrorMessage(
    'invalid_grant',
    'redirect_uri mismatch',
    'https://app.example/auth/mal/callback'
  );
  assert.match(redirectErr, /https:\/\/app\.example\/auth\/mal\/callback/);

  const genericErr = formatMalTokenErrorMessage('server_error', 'temporary outage', '');
  assert.match(genericErr, /MyAnimeList/);
  assert.equal(genericErr.includes('temporary outage'), false);
});

test('formatMalRedirectMismatchMessage instructs user to register the exact callback URL in MAL apiconfig', async () => {
  const { formatMalRedirectMismatchMessage } = await import('./malOAuth.ts');
  const msg = formatMalRedirectMismatchMessage(
    'https://replay-it-1054476492339.us-west1.run.app/auth/mal/callback'
  );
  assert.match(msg, /https:\/\/replay-it-1054476492339\.us-west1\.run\.app\/auth\/mal\/callback/);
  assert.match(msg, /myanimelist\.net\/apiconfig/i);
});

test('buildMalListUpdateParams maps status, episodes, rating and validates date strings', async () => {
  const { buildMalListUpdateParams, mapLibraryStatusToMalV2 } = await import('./malOAuth.ts');
  assert.equal(mapLibraryStatusToMalV2('playing'), 'watching');
  assert.equal(mapLibraryStatusToMalV2('paused'), 'on_hold');
  assert.equal(mapLibraryStatusToMalV2('wishlist'), 'plan_to_watch');

  const params = buildMalListUpdateParams({
    status: 'completed',
    episodesWatched: 24,
    rating: 5,
    finishDate: '2026-12-14',
  });
  assert.equal(params.get('status'), 'completed');
  assert.equal(params.get('num_watched_episodes'), '24');
  assert.equal(params.get('score'), '10');
  assert.equal(params.get('finish_date'), '2026-12-14');

  const cleared = buildMalListUpdateParams({ rating: null, startDate: 'invalid' });
  assert.equal(cleared.get('score'), '0');
  assert.equal(cleared.get('start_date'), null);
});


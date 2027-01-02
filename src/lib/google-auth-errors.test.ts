import assert from 'node:assert/strict';
import test from 'node:test';
import { describeGoogleError, verifyDriveAccess } from './google-auth-errors';

test('Google errors have distinct localized and sanitized recovery messages', () => {
  const codes = ['auth/unauthorized-domain', 'auth/operation-not-allowed',
    'auth/popup-blocked', 'auth/network-request-failed', 'auth/popup-closed-by-user',
    'auth/timeout', 'auth/invalid-credential', 'auth/user-cancelled', 'other'];
  const translations = ['en', 'pt-BR', 'ja'].map(locale => codes.map(code =>
    describeGoogleError(locale, { code, message: 'sensitive' }, true, true)));
  for (const messages of translations) {
    assert.equal(new Set(messages).size, codes.length);
    assert.match(messages[0], /localhost/);
    assert.match(messages[7], /Drive|ドライブ/);
    assert.doesNotMatch(messages.join(' '), /sensitive/);
  }
  for (const i of codes.keys()) assert.equal(new Set(translations.map(row => row[i])).size, 3);
  assert.doesNotMatch(describeGoogleError('en', { code: codes[0] }, false, false), /localhost/);
  assert.match(describeGoogleError('en', 'timeout', false, true), /timed out/);
  assert.match(describeGoogleError('en', { code: 'auth/user-cancelled' }, false, true), /cancel/);
});

test('Drive permission probe distinguishes granular refusal, expiry and service errors', async () => {
  for (const [status, reason, code] of [
    [401, '', 'auth/user-token-expired'],
    [403, 'insufficientPermissions', 'auth/drive-denied'],
    [403, 'rateLimitExceeded', 'auth/drive-unavailable'],
    [503, '', 'auth/drive-unavailable'],
  ] as const) {
    await assert.rejects(verifyDriveAccess('synthetic', async () =>
      Response.json({ error: { errors: [{ reason }] } }, { status })), { code });
  }
  await assert.rejects(verifyDriveAccess(null), { code: 'auth/drive-denied' });
  await assert.rejects(verifyDriveAccess('synthetic', async () => { throw new TypeError(); }),
    { code: 'auth/network-request-failed' });
  await verifyDriveAccess('synthetic', async (url, options) => {
    assert.equal(url, 'https://www.googleapis.com/drive/v3/about?fields=kind');
    assert.equal(new Headers(options?.headers).get('Authorization'), 'Bearer synthetic');
    assert.equal(options?.redirect, 'error');
    return Response.json({ kind: 'drive#about' });
  });
});

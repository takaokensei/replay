import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { verifyFirebaseIdToken } from './firebase-admin.ts';

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

const TEST_PROJECT = 'replay-test-project';
const TEST_KID = 'test-key-1';

function signJwt(
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
  key: string = privateKey
): string {
  const h = Buffer.from(JSON.stringify(header)).toString('base64url');
  const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const input = `${h}.${p}`;
  const sig = crypto.createSign('RSA-SHA256').update(input).sign(key).toString('base64url');
  return `${input}.${sig}`;
}

test('verifyFirebaseIdToken accepts a valid RS256 Firebase ID token', async () => {
  const now = 1_750_000_000;
  const token = signJwt(
    { alg: 'RS256', typ: 'JWT', kid: TEST_KID },
    {
      aud: TEST_PROJECT,
      iss: `https://securetoken.google.com/${TEST_PROJECT}`,
      sub: 'user-abc-123',
      email: 'player@example.com',
      name: 'Player One',
      iat: now - 30,
      auth_time: now - 60,
      exp: now + 3600,
      firebase: { identities: {}, sign_in_provider: 'google.com' },
    }
  );

  const decoded = await verifyFirebaseIdToken(token, {
    projectId: TEST_PROJECT,
    nowSeconds: now,
    getPublicKeys: async () => ({ [TEST_KID]: publicKey }),
  });

  assert.equal(decoded.uid, 'user-abc-123');
  assert.equal(decoded.sub, 'user-abc-123');
  assert.equal(decoded.email, 'player@example.com');
});

test('verifyFirebaseIdToken rejects expired, wrong-aud, alg:none, and tampered tokens', async () => {
  const now = 1_750_000_000;
  const basePayload = {
    aud: TEST_PROJECT,
    iss: `https://securetoken.google.com/${TEST_PROJECT}`,
    sub: 'user-abc-123',
    iat: now - 30,
    auth_time: now - 60,
    exp: now + 3600,
  };

  const expired = signJwt(
    { alg: 'RS256', kid: TEST_KID },
    { ...basePayload, exp: now - 1 }
  );
  await assert.rejects(
    verifyFirebaseIdToken(expired, {
      projectId: TEST_PROJECT,
      nowSeconds: now,
      getPublicKeys: async () => ({ [TEST_KID]: publicKey }),
    }),
    /expired/i
  );

  const wrongAud = signJwt(
    { alg: 'RS256', kid: TEST_KID },
    { ...basePayload, aud: 'other-project' }
  );
  await assert.rejects(
    verifyFirebaseIdToken(wrongAud, {
      projectId: TEST_PROJECT,
      nowSeconds: now,
      getPublicKeys: async () => ({ [TEST_KID]: publicKey }),
    }),
    /audience/i
  );

  const algNone = `${Buffer.from(JSON.stringify({ alg: 'none', kid: TEST_KID })).toString('base64url')}.${Buffer.from(JSON.stringify(basePayload)).toString('base64url')}.sig`;
  await assert.rejects(
    verifyFirebaseIdToken(algNone, {
      projectId: TEST_PROJECT,
      nowSeconds: now,
      getPublicKeys: async () => ({ [TEST_KID]: publicKey }),
    }),
    /algorithm/i
  );

  const valid = signJwt({ alg: 'RS256', kid: TEST_KID }, basePayload);
  const parts = valid.split('.');
  const tamperedPayload = Buffer.from(
    JSON.stringify({ ...basePayload, sub: 'attacker-uid' })
  ).toString('base64url');
  const tampered = `${parts[0]}.${tamperedPayload}.${parts[2]}`;
  await assert.rejects(
    verifyFirebaseIdToken(tampered, {
      projectId: TEST_PROJECT,
      nowSeconds: now,
      getPublicKeys: async () => ({ [TEST_KID]: publicKey }),
    }),
    /signature/i
  );
});

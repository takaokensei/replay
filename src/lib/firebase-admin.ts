import crypto from 'node:crypto';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };

export interface DecodedIdToken {
  aud: string;
  auth_time: number;
  email?: string;
  email_verified?: boolean;
  exp: number;
  firebase: {
    identities: Record<string, unknown>;
    sign_in_provider: string;
    [key: string]: unknown;
  };
  iat: number;
  iss: string;
  name?: string;
  picture?: string;
  sub: string;
  uid: string;
  [key: string]: unknown;
}

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const CLOCK_SKEW_TOLERANCE_SECONDS = 300;

interface CertCache {
  certs: Record<string, string>;
  expiresAtMs: number;
}

let certCache: CertCache | null = null;

function parseMaxAgeSeconds(cacheControl: string | null): number {
  if (!cacheControl) return 3600;
  const match = cacheControl.match(/max-age=(\d+)/i);
  if (!match) return 3600;
  const seconds = Number(match[1]);
  return Number.isFinite(seconds) && seconds > 60 ? seconds : 3600;
}

async function fetchGooglePublicCerts(
  forceRefresh = false
): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && certCache && certCache.expiresAtMs > now) {
    return certCache.certs;
  }

  const response = await fetch(GOOGLE_CERTS_URL, {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(
      `Failed to fetch Firebase public certificates (HTTP ${response.status}).`
    );
  }

  const certs = (await response.json()) as Record<string, string>;
  if (!certs || typeof certs !== 'object') {
    throw new Error('Invalid Firebase public certificate payload.');
  }

  const maxAgeSeconds = parseMaxAgeSeconds(response.headers.get('cache-control'));
  certCache = {
    certs,
    expiresAtMs: now + maxAgeSeconds * 1000,
  };
  return certs;
}

function decodeBase64UrlJson<T>(segment: string, label: string): T {
  try {
    const json = Buffer.from(segment, 'base64url').toString('utf8');
    const parsed = JSON.parse(json) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`Invalid JWT ${label}.`);
    }
    return parsed as T;
  } catch {
    throw new Error(`Malformed JWT ${label}.`);
  }
}

export interface VerifyFirebaseIdTokenOptions {
  projectId?: string;
  nowSeconds?: number;
  getPublicKeys?: (forceRefresh?: boolean) => Promise<Record<string, string>>;
}

/**
 * Verifies a Firebase Auth ID token (RS256) strictly following the Firebase ID Token
 * Verification specification using Node's native crypto module and Google's public x509 certs.
 */
export async function verifyFirebaseIdToken(
  token: string,
  options: VerifyFirebaseIdTokenOptions = {}
): Promise<DecodedIdToken> {
  if (typeof token !== 'string' || !token.trim()) {
    throw new Error('Missing Firebase ID token.');
  }

  const parts = token.trim().split('.');
  if (parts.length !== 3 || parts.some((p) => !p)) {
    throw new Error('Invalid JWT structure.');
  }

  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  const header = decodeBase64UrlJson<{ alg?: unknown; kid?: unknown }>(
    encodedHeader,
    'header'
  );
  if (header.alg !== 'RS256') {
    throw new Error('Unsupported JWT signing algorithm.');
  }
  if (typeof header.kid !== 'string' || !header.kid.trim()) {
    throw new Error('Missing JWT key ID (kid).');
  }

  const payload = decodeBase64UrlJson<Record<string, unknown>>(
    encodedPayload,
    'payload'
  );

  const projectId = options.projectId || firebaseConfig.projectId;
  const expectedIssuer = `https://securetoken.google.com/${projectId}`;
  const nowSec =
    typeof options.nowSeconds === 'number'
      ? options.nowSeconds
      : Math.floor(Date.now() / 1000);

  if (payload.aud !== projectId) {
    throw new Error('Firebase ID token audience mismatch.');
  }
  if (payload.iss !== expectedIssuer) {
    throw new Error('Firebase ID token issuer mismatch.');
  }
  if (
    typeof payload.sub !== 'string' ||
    payload.sub.length === 0 ||
    payload.sub.length > 128
  ) {
    throw new Error('Firebase ID token subject (sub) is invalid.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Firebase ID token has expired.');
  }
  if (
    typeof payload.iat !== 'number' ||
    payload.iat > nowSec + CLOCK_SKEW_TOLERANCE_SECONDS
  ) {
    throw new Error('Firebase ID token issued-at (iat) claim is in the future.');
  }
  if (
    typeof payload.auth_time !== 'number' ||
    payload.auth_time > nowSec + CLOCK_SKEW_TOLERANCE_SECONDS
  ) {
    throw new Error('Firebase ID token auth_time claim is invalid.');
  }

  const loadKeys = options.getPublicKeys ?? fetchGooglePublicCerts;
  let certs = await loadKeys(false);
  let publicKey = certs[header.kid];
  if (!publicKey) {
    certs = await loadKeys(true);
    publicKey = certs[header.kid];
  }
  if (!publicKey) {
    throw new Error('Unknown Firebase signing key ID (kid).');
  }

  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signatureBytes = Buffer.from(encodedSignature, 'base64url');
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(signingInput);
  verifier.end();

  const isValid = verifier.verify(publicKey, signatureBytes);
  if (!isValid) {
    throw new Error('Invalid Firebase ID token signature.');
  }

  const firebaseClaim =
    payload.firebase && typeof payload.firebase === 'object'
      ? (payload.firebase as DecodedIdToken['firebase'])
      : { identities: {}, sign_in_provider: 'unknown' };

  return {
    ...(payload as DecodedIdToken),
    firebase: firebaseClaim,
    uid: payload.sub,
  };
}

export const adminAuth = {
  verifyIdToken: (token: string): Promise<DecodedIdToken> =>
    verifyFirebaseIdToken(token),
};

import crypto from 'node:crypto';
import type { GameFormInput, GameStatus } from '../src/lib/games-logic.ts';

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_SESSIONS = 5000;

export const MAL_STATE_COOKIE_NAME = 'mal_oauth_state_nonce';
export const MAL_SESSION_COOKIE_NAME = 'mal_oauth_session';
export const MAL_CALLBACK_PATH = '/auth/mal/callback';
export const MAL_AUTHORIZE_URL = 'https://myanimelist.net/v1/oauth2/authorize';
export const MAL_TOKEN_URL = 'https://myanimelist.net/v1/oauth2/token';
export const MAL_API_BASE = 'https://api.myanimelist.net/v2';

export interface MalPendingStateEntry {
  nonceHash: string;
  codeVerifier: string;
  expiresAt: number;
}

export interface MalSessionEntry {
  accessToken: string;
  refreshToken: string | null;
  tokenExpiresAt: number;
  username: string;
  picture: string | null;
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __replayMalPendingStates?: Map<string, MalPendingStateEntry>;
  __replayMalSessions?: Map<string, MalSessionEntry>;
};

const pendingStates = (globalStore.__replayMalPendingStates ??= new Map());
const sessions = (globalStore.__replayMalSessions ??= new Map());

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

export function isAllowedRequestOrigin(
  originHeader: string | undefined,
  extraAllowed?: ReadonlySet<string>
): boolean {
  if (!originHeader) return false;
  if (originHeader === getExpectedOrigin()) return true;
  if (extraAllowed?.has(originHeader)) return true;
  return false;
}

export function getMalRedirectUri(): string {
  return `${getAppUrl()}${MAL_CALLBACK_PATH}`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

/**
 * Generates a MAL-compliant PKCE verifier (64 chars, RFC 7636 unreserved set).
 * MyAnimeList OAuth 2.0 supports ONLY `code_challenge_method=plain`, so
 * `code_challenge === code_verifier`.
 */
export function generateMalCodeVerifier(): string {
  return crypto.randomBytes(48).toString('base64url');
}

export function createMalOAuthState(): {
  state: string;
  nonce: string;
  codeVerifier: string;
} {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }

  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  const codeVerifier = generateMalCodeVerifier();

  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    codeVerifier,
    expiresAt: now + STATE_TTL_MS,
  });

  return { state, nonce, codeVerifier };
}

export function consumeMalOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined
): { valid: true; codeVerifier: string } | { valid: false } {
  if (!incomingState || !cookieNonce) return { valid: false };
  const entry = pendingStates.get(incomingState);
  if (!entry) return { valid: false };
  pendingStates.delete(incomingState); // Strictly single-use
  if (entry.expiresAt <= Date.now()) return { valid: false };

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  if (
    expectedBuf.length !== actualBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, actualBuf)
  ) {
    return { valid: false };
  }

  return { valid: true, codeVerifier: entry.codeVerifier };
}

export function saveMalSession(
  sessionId: string,
  session: Omit<MalSessionEntry, 'expiresAt'>
): void {
  const now = Date.now();
  for (const [key, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
  sessions.set(sessionId, {
    ...session,
    expiresAt: now + SESSION_TTL_MS,
  });
}

export function getMalSession(sessionId: string | undefined): MalSessionEntry | null {
  if (!sessionId) return null;
  const entry = sessions.get(sessionId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return entry;
}

export function deleteMalSession(sessionId: string | undefined): void {
  if (sessionId) sessions.delete(sessionId);
}

export function renderMalOAuthCallbackHtml(
  success: boolean,
  errorMessage?: string
): string {
  const payload = success
    ? { type: 'MAL_OAUTH_SUCCESS' }
    : {
        type: 'MAL_OAUTH_ERROR',
        error: errorMessage || 'MyAnimeList authentication failed',
      };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'MyAnimeList connected. This window will close automatically.'
    : 'MyAnimeList authentication failed. You can close this window and try again.';

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>REPLAY · MyAnimeList</title>
    <style>
      body { font-family: -apple-system, BlinkMacSystemFont, sans-serif; background: #1c1c1e; color: #f5f5f7; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; text-align: center; }
      p { font-size: 14px; color: rgba(245,245,247,0.82); max-width: 360px; line-height: 1.5; }
    </style>
  </head>
  <body>
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}

/**
 * Normalizes MAL date strings (`YYYY-MM-DD`, `YYYY-MM`, or ISO timestamps)
 * into canonical `YYYY-MM-DD` dates. Rejects invalid/zero placeholders like `0000-00-00`.
 */
export function normalizeMalDateString(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (year >= 1970 && year <= 2035 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    return null;
  }

  const ymMatch = /^(\d{4})-(\d{2})$/.exec(trimmed);
  if (ymMatch) {
    const year = Number(ymMatch[1]);
    const month = Number(ymMatch[2]);
    if (year >= 1970 && year <= 2035 && month >= 1 && month <= 12) {
      return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-15`;
    }
    return null;
  }

  return null;
}

/**
 * Parses MyAnimeList public `load.json` finish date strings (`MM-DD-YY`, `MM-DD-YYYY`,
 * or `YYYY-MM-DD`) and falls back to Unix `updated_at` timestamp (seconds) for
 * completed entries when the explicit finish date is empty.
 */
export function parseMalPublicFinishDate(
  finishDateString: string | null | undefined,
  updatedAtUnix?: number | null
): string | null {
  if (typeof finishDateString === 'string') {
    const trimmed = finishDateString.trim();
    if (trimmed) {
      const iso = normalizeMalDateString(trimmed);
      if (iso) return iso;

      const mdyMatch = /^(\d{1,2})-(\d{1,2})-(\d{2,4})$/.exec(trimmed);
      if (mdyMatch) {
        const month = Number(mdyMatch[1]);
        const day = Number(mdyMatch[2]);
        let year = Number(mdyMatch[3]);
        if (mdyMatch[3].length === 2) {
          year = year >= 70 ? 1900 + year : 2000 + year;
        }
        if (
          year >= 1970 &&
          year <= 2035 &&
          month >= 1 &&
          month <= 12 &&
          day >= 1 &&
          day <= 31
        ) {
          return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        }
      }
    }
  }

  if (
    typeof updatedAtUnix === 'number' &&
    Number.isFinite(updatedAtUnix) &&
    updatedAtUnix > 946684800 // >= 2000-01-01
  ) {
    const d = new Date(updatedAtUnix * 1000);
    if (!Number.isNaN(d.getTime())) {
      const y = d.getUTCFullYear();
      const m = d.getUTCMonth() + 1;
      const day = d.getUTCDate();
      if (y >= 2000 && y <= 2035) {
        return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      }
    }
  }

  return null;
}

/**
 * Maps MyAnimeList OAuth token exchange errors into clear, safe user-facing
 * instructions without leaking credentials.
 */
export function formatMalTokenErrorMessage(
  errorCode: string | undefined,
  description: string | undefined,
  redirectUri: string
): string {
  const code = (errorCode || '').trim().toLowerCase();
  const desc = (description || '').trim().toLowerCase();
  if (code === 'invalid_client' || desc.includes('client')) {
    return 'MyAnimeList rejeitou as credenciais do app (invalid_client). Verifique MAL_CLIENT_ID em Settings > Secrets — para apps do tipo "other", deixe MAL_CLIENT_SECRET vazio; para apps do tipo "web", informe o Client Secret correspondente.';
  }
  if (
    code === 'invalid_grant' ||
    code === 'invalid_request' ||
    desc.includes('redirect')
  ) {
    return `MyAnimeList rejeitou a troca de código (${code || 'redirect_uri'}). Confirme se a URL de callback ${redirectUri} está cadastrada exatamente no seu app da API do MAL.`;
  }
  return 'Não foi possível concluir a autenticação com o MyAnimeList. Verifique as credenciais e tente novamente.';
}

/**
 * Formats a clear user-facing explanation when MAL's /v1/oauth2/authorize
 * returns HTTP 401 + WWW-Authenticate: Basic (which happens when the active
 * APP_URL callback is not listed in the MAL API app's App Redirect URL field).
 */
export function formatMalRedirectMismatchMessage(redirectUri: string): string {
  return `O MyAnimeList recusou a abertura do login porque esta URL de callback ainda não está cadastrada no seu app da API: ${redirectUri} — Abra myanimelist.net/apiconfig, adicione exatamente essa URL em "App Redirect URL", salve e tente novamente.`;
}

export function mapMalV2StatusToLibrary(status: string | undefined): GameStatus {
  switch (status) {
    case 'watching':
      return 'playing';
    case 'completed':
      return 'completed';
    case 'on_hold':
      return 'paused';
    case 'dropped':
      return 'dropped';
    case 'plan_to_watch':
    default:
      return 'wishlist';
  }
}

export interface MalV2AnimeListRow {
  node?: {
    id?: number;
    title?: string;
    main_picture?: { large?: string; medium?: string };
    num_episodes?: number;
    start_season?: { year?: number; season?: string };
    start_date?: string;
    genres?: Array<{ name?: string }>;
    studios?: Array<{ name?: string }>;
    synopsis?: string;
  };
  list_status?: {
    status?: string;
    score?: number;
    num_episodes_watched?: number;
    start_date?: string;
    finish_date?: string;
    updated_at?: string;
  };
}

export function mapMalV2RowToLibrary(
  row: MalV2AnimeListRow,
  mapGenre: (genres: string[]) => string,
  isSafeUrl: (url: string) => boolean
): {
  item: GameFormInput;
  externalId: string;
  completedAt: string | null;
  startedAt: string | null;
  updatedAt: string | null;
} | null {
  const node = row.node;
  const ls = row.list_status;
  if (!node || typeof node.id !== 'number' || node.id <= 0 || !node.title?.trim()) {
    return null;
  }

  const currentYear = new Date().getFullYear();
  const status = mapMalV2StatusToLibrary(ls?.status);
  const watched = Math.max(0, Math.round(ls?.num_episodes_watched ?? 0));
  const total =
    typeof node.num_episodes === 'number' && node.num_episodes > 0
      ? node.num_episodes
      : null;
  const rawScore = Number(ls?.score ?? 0);
  const rating =
    Number.isFinite(rawScore) && rawScore > 0
      ? Math.max(1, Math.min(5, Math.round(rawScore / 2)))
      : null;

  const rawCover = node.main_picture?.large || node.main_picture?.medium || null;
  const coverUrl =
    rawCover && rawCover.startsWith('https://') && isSafeUrl(rawCover)
      ? rawCover
      : null;

  const startDateYear = node.start_date ? Number(node.start_date.slice(0, 4)) : NaN;
  const yearCandidate =
    node.start_season?.year ??
    (Number.isInteger(startDateYear) ? startDateYear : currentYear);
  const releaseYear =
    Number.isInteger(yearCandidate) && yearCandidate >= 1970 && yearCandidate <= 2035
      ? yearCandidate
      : currentYear;

  const genreNames = (node.genres ?? []).map((g) => g?.name || '').filter(Boolean);
  const externalId = `mal:${node.id}`;

  const startedAt = normalizeMalDateString(ls?.start_date);
  const updatedAt = normalizeMalDateString(ls?.updated_at);
  const completedAt =
    status === 'completed'
      ? normalizeMalDateString(ls?.finish_date) ?? updatedAt
      : null;

  return {
    externalId,
    completedAt,
    startedAt,
    updatedAt,
    item: {
      title: node.title.trim().slice(0, 120),
      developer: node.studios?.[0]?.name?.trim() || 'MyAnimeList',
      platform: 'MyAnimeList',
      genre: mapGenre(genreNames),
      releaseYear,
      status,
      rating,
      hoursPlayed: Math.round((watched * 24) / 60),
      isFavorite: false,
      coverUrl,
      accentTone: 'indigo',
      summary: (node.synopsis || '').trim().slice(0, 260),
      notes: '',
      sessions: [],
      goals: [],
      achievements: [],
      mediaType: 'anime',
      episodesWatched: watched,
      totalEpisodes: total,
      externalId,
    },
  };
}

export type MalV2ListStatus =
  | 'watching'
  | 'completed'
  | 'on_hold'
  | 'dropped'
  | 'plan_to_watch';

export function mapLibraryStatusToMalV2(status: GameStatus): MalV2ListStatus {
  switch (status) {
    case 'playing':
      return 'watching';
    case 'completed':
      return 'completed';
    case 'paused':
      return 'on_hold';
    case 'dropped':
      return 'dropped';
    case 'wishlist':
    default:
      return 'plan_to_watch';
  }
}

/**
 * Converts REPLAY's 1..5 star rating to MyAnimeList's 0..10 integer score.
 * Returns undefined when omitted, or 0 when explicitly cleared (`null`).
 */
export function mapLibraryRatingToMalScore(
  rating: number | null | undefined
): number | undefined {
  if (rating === undefined) return undefined;
  if (rating === null || rating <= 0) return 0;
  if (!Number.isFinite(rating)) return undefined;
  const clamped = Math.max(1, Math.min(5, Math.round(rating)));
  return clamped * 2;
}

export interface MalListUpdatePayload {
  status?: GameStatus;
  episodesWatched?: number;
  rating?: number | null;
  score?: number;
  startDate?: string | null;
  finishDate?: string | null;
  comments?: string;
}

const VALID_GAME_STATUSES = new Set<GameStatus>([
  'playing',
  'completed',
  'paused',
  'dropped',
  'wishlist',
]);

/**
 * Validates and builds URL-encoded form parameters for
 * `PUT https://api.myanimelist.net/v2/anime/{malId}/my_list_status`.
 */
export function buildMalListUpdateParams(
  payload: MalListUpdatePayload | null | undefined
): URLSearchParams {
  const params = new URLSearchParams();
  if (!payload || typeof payload !== 'object') return params;

  if (payload.status && VALID_GAME_STATUSES.has(payload.status)) {
    params.set('status', mapLibraryStatusToMalV2(payload.status));
  }

  if (
    typeof payload.episodesWatched === 'number' &&
    Number.isFinite(payload.episodesWatched)
  ) {
    const eps = Math.max(0, Math.min(5000, Math.round(payload.episodesWatched)));
    params.set('num_watched_episodes', String(eps));
  }

  if (typeof payload.score === 'number' && Number.isFinite(payload.score)) {
    const score = Math.max(0, Math.min(10, Math.round(payload.score)));
    params.set('score', String(score));
  } else if (payload.rating !== undefined) {
    const mappedScore = mapLibraryRatingToMalScore(payload.rating);
    if (mappedScore !== undefined) {
      params.set('score', String(mappedScore));
    }
  }

  const start = normalizeMalDateString(payload.startDate);
  if (start) {
    params.set('start_date', start);
  }

  const finish = normalizeMalDateString(payload.finishDate);
  if (finish) {
    params.set('finish_date', finish);
  }

  if (typeof payload.comments === 'string') {
    const trimmed = payload.comments.trim().slice(0, 2000);
    if (trimmed) {
      params.set('comments', trimmed);
    }
  }

  return params;
}


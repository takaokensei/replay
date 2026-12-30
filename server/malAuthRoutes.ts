import { randomBytes } from 'crypto';
import type { CookieOptions, Express } from 'express';
import {
  buildMalListUpdateParams,
  consumeMalOAuthState,
  createMalOAuthState,
  deleteMalSession,
  formatMalRedirectMismatchMessage,
  formatMalTokenErrorMessage,
  getMalRedirectUri,
  getMalSession,
  isAllowedRequestOrigin,
  MAL_API_BASE,
  MAL_AUTHORIZE_URL,
  MAL_CALLBACK_PATH,
  MAL_SESSION_COOKIE_NAME,
  MAL_STATE_COOKIE_NAME,
  MAL_TOKEN_URL,
  mapMalV2RowToLibrary,
  renderMalOAuthCallbackHtml,
  saveMalSession,
  type MalSessionEntry,
  type MalV2AnimeListRow,
} from './malOAuth.ts';
import { isSafeCoverUrl, type GameFormInput } from '../src/lib/games-logic.ts';

export function buildMalCookieOptions(
  isHttps: boolean,
  cookiePath: string
): CookieOptions {
  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    ...(isHttps ? { partitioned: true } : {}),
    path: cookiePath,
  };
}

function getMalSessionCookieBase(): CookieOptions {
  return buildMalCookieOptions(getMalRedirectUri().startsWith('https://'), '/');
}

function getMalStateCookieBase(): CookieOptions {
  return buildMalCookieOptions(
    getMalRedirectUri().startsWith('https://'),
    MAL_CALLBACK_PATH
  );
}

export interface MalAuthRoutesDeps {
  allowedCorsOrigins: Set<string>;
  mapAnimeGenreToLibrary: (rawGenres: string[]) => string;
}

/**
 * Registers MyAnimeList Official OAuth 2.0 (PKCE) & authenticated list sync routes.
 */
export function registerMalAuthRoutes(
  app: Express,
  { allowedCorsOrigins, mapAnimeGenreToLibrary }: MalAuthRoutesDeps
): void {
  app.get('/api/auth/mal/status', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const clientId = (process.env['MAL_CLIENT_ID'] || '').trim();
    const sessionId =
      typeof req.cookies?.[MAL_SESSION_COOKIE_NAME] === 'string'
        ? req.cookies[MAL_SESSION_COOKIE_NAME]
        : undefined;
    const session = getMalSession(sessionId);

    res.json({
      configured: Boolean(clientId),
      connected: Boolean(session),
      username: session?.username ?? null,
      picture: session?.picture ?? null,
      redirectUri: getMalRedirectUri(),
    });
  });

  app.get('/api/auth/mal/url', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const clientId = (process.env['MAL_CLIENT_ID'] || '').trim();
    if (!clientId) {
      res.status(503).json({
        error:
          'MAL_CLIENT_ID is not configured on the server yet. Add it in AI Studio Settings > Secrets.',
      });
      return;
    }

    const redirectUri = getMalRedirectUri();
    const { state, nonce, codeVerifier } = createMalOAuthState();

    const params = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      state,
      code_challenge: codeVerifier,
      code_challenge_method: 'plain',
    });

    const authUrl = `${MAL_AUTHORIZE_URL}?${params.toString()}`;

    try {
      const preflight = await fetch(authUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(3500),
      });
      if (preflight.status === 401) {
        res.status(400).json({
          error: formatMalRedirectMismatchMessage(redirectUri),
          redirectUri,
        });
        return;
      }
    } catch {
      // Non-fatal network/timeout error during preflight: let the popup proceed
    }

    res.cookie(MAL_STATE_COOKIE_NAME, nonce, {
      ...getMalStateCookieBase(),
      maxAge: 10 * 60 * 1000,
    });

    res.json({ url: authUrl, redirectUri });
  });

  app.get(['/auth/mal/callback', '/auth/mal/callback/'], async (req, res) => {
    const sendHtml = (status: number, ok: boolean, errMsg?: string) => {
      res
        .status(status)
        .setHeader('Cache-Control', 'no-store')
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .send(renderMalOAuthCallbackHtml(ok, errMsg));
    };

    try {
      const oauthError =
        typeof req.query.error === 'string' ? req.query.error.trim() : '';
      if (oauthError) {
        sendHtml(400, false, `MyAnimeList negou o acesso (${oauthError}).`);
        return;
      }

      const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
      const state = typeof req.query.state === 'string' ? req.query.state.trim() : '';
      const cookieNonce =
        typeof req.cookies?.[MAL_STATE_COOKIE_NAME] === 'string'
          ? req.cookies[MAL_STATE_COOKIE_NAME]
          : undefined;

      res.clearCookie(MAL_STATE_COOKIE_NAME, getMalStateCookieBase());

      if (!code) {
        sendHtml(400, false, 'Código de autorização ausente no retorno do MyAnimeList.');
        return;
      }

      if (!cookieNonce) {
        sendHtml(
          400,
          false,
          'O navegador bloqueou o cookie de verificação na visualização incorporada. Permita cookies de terceiros, abra o REPLAY em uma aba própria ou use a sincronização por nome de usuário público.'
        );
        return;
      }

      const verified = consumeMalOAuthState(state, cookieNonce);
      if (!verified.valid) {
        sendHtml(
          400,
          false,
          'Estado de login do MyAnimeList inválido ou expirado. Tente conectar novamente.'
        );
        return;
      }

      const clientId = (process.env['MAL_CLIENT_ID'] || '').trim();
      const clientSecret = (process.env['MAL_CLIENT_SECRET'] || '').trim();
      if (!clientId) {
        sendHtml(500, false, 'MAL_CLIENT_ID não está configurado no servidor.');
        return;
      }

      const redirectUri = getMalRedirectUri();
      const bodyParams = new URLSearchParams({
        client_id: clientId,
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
        code_verifier: verified.codeVerifier,
      });
      if (clientSecret) {
        bodyParams.set('client_secret', clientSecret);
      }

      const tokenRes = await fetch(MAL_TOKEN_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: bodyParams.toString(),
        signal: AbortSignal.timeout(12000),
      });

      const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        error?: string;
        message?: string;
      };

      if (!tokenRes.ok || !tokenJson.access_token) {
        console.error(
          'MAL OAuth token exchange failed:',
          tokenRes.status,
          tokenJson.error || tokenJson.message || 'unknown'
        );
        sendHtml(
          400,
          false,
          formatMalTokenErrorMessage(
            tokenJson.error,
            tokenJson.message,
            redirectUri
          )
        );
        return;
      }

      const meRes = await fetch(`${MAL_API_BASE}/users/@me?fields=id,name,picture`, {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
        signal: AbortSignal.timeout(10000),
      });
      const meJson = (await meRes.json().catch(() => ({}))) as {
        name?: string;
        picture?: string;
      };
      const username = meJson.name?.trim() || 'MyAnimeList';
      const picture =
        meJson.picture && isSafeCoverUrl(meJson.picture) ? meJson.picture : null;

      const sessionId = randomBytes(32).toString('hex');
      const expiresInSec =
        typeof tokenJson.expires_in === 'number' && tokenJson.expires_in > 60
          ? tokenJson.expires_in
          : 3600;
      saveMalSession(sessionId, {
        accessToken: tokenJson.access_token,
        refreshToken: tokenJson.refresh_token ?? null,
        tokenExpiresAt: Date.now() + expiresInSec * 1000,
        username,
        picture,
      });

      res.cookie(MAL_SESSION_COOKIE_NAME, sessionId, {
        ...getMalSessionCookieBase(),
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });
      sendHtml(200, true);
    } catch (err) {
      console.error('GET /auth/mal/callback error:', err);
      sendHtml(500, false, 'Erro inesperado ao concluir o login no MyAnimeList.');
    }
  });

  app.post('/api/auth/mal/logout', (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    if (!isAllowedRequestOrigin(req.headers.origin, allowedCorsOrigins)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const sessionId =
      typeof req.cookies?.[MAL_SESSION_COOKIE_NAME] === 'string'
        ? req.cookies[MAL_SESSION_COOKIE_NAME]
        : undefined;
    deleteMalSession(sessionId);
    res.clearCookie(MAL_SESSION_COOKIE_NAME, getMalSessionCookieBase());
    res.json({ ok: true });
  });

  async function resolveValidMalAccessToken(
    sessionId: string,
    session: MalSessionEntry
  ): Promise<string> {
    let accessToken = session.accessToken;
    const clientId = (process.env['MAL_CLIENT_ID'] || '').trim();
    const clientSecret = (process.env['MAL_CLIENT_SECRET'] || '').trim();

    if (
      session.tokenExpiresAt - Date.now() < 60_000 &&
      session.refreshToken &&
      clientId
    ) {
      const refreshParams = new URLSearchParams({
        client_id: clientId,
        grant_type: 'refresh_token',
        refresh_token: session.refreshToken,
      });
      if (clientSecret) refreshParams.set('client_secret', clientSecret);

      const refreshRes = await fetch(MAL_TOKEN_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: refreshParams.toString(),
        signal: AbortSignal.timeout(10000),
      });
      if (refreshRes.ok) {
        const refreshed = (await refreshRes.json().catch(() => ({}))) as {
          access_token?: string;
          refresh_token?: string;
          expires_in?: number;
        };
        if (refreshed.access_token) {
          accessToken = refreshed.access_token;
          saveMalSession(sessionId, {
            ...session,
            accessToken: refreshed.access_token,
            refreshToken: refreshed.refresh_token ?? session.refreshToken,
            tokenExpiresAt:
              Date.now() +
              (typeof refreshed.expires_in === 'number'
                ? refreshed.expires_in
                : 3600) *
                1000,
          });
        }
      }
    }
    return accessToken;
  }

  app.post('/api/auth/mal/sync', async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    if (!isAllowedRequestOrigin(req.headers.origin, allowedCorsOrigins)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }

    const sessionId =
      typeof req.cookies?.[MAL_SESSION_COOKIE_NAME] === 'string'
        ? req.cookies[MAL_SESSION_COOKIE_NAME]
        : undefined;
    const session = getMalSession(sessionId);
    if (!session || !sessionId) {
      res.status(401).json({ error: 'Not connected to MyAnimeList.' });
      return;
    }

    try {
      const accessToken = await resolveValidMalAccessToken(sessionId, session);

      const fields =
        'list_status,num_episodes,start_season,start_date,genres,studios,synopsis';
      let nextUrl: string | null = `${MAL_API_BASE}/users/@me/animelist?fields=${encodeURIComponent(fields)}&limit=1000&nsfw=true`;

      const games: GameFormInput[] = [];
      const completionDates: Record<string, string> = {};
      const activityDates: Record<string, string> = {};
      let pages = 0;

      while (nextUrl && pages < 5) {
        pages += 1;
        const parsed = new URL(nextUrl);
        if (parsed.origin !== 'https://api.myanimelist.net') break;

        const listRes = await fetch(parsed.toString(), {
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(12000),
        });

        if (listRes.status === 401) {
          deleteMalSession(sessionId);
          res.clearCookie(MAL_SESSION_COOKIE_NAME, getMalSessionCookieBase());
          res.status(401).json({ error: 'MyAnimeList session expired. Please reconnect.' });
          return;
        }

        if (!listRes.ok) {
          res.status(502).json({ error: 'MyAnimeList API returned an error.' });
          return;
        }

        const pageJson = (await listRes.json().catch(() => ({}))) as {
          data?: MalV2AnimeListRow[];
          paging?: { next?: string };
        };

        for (const row of pageJson.data ?? []) {
          const mapped = mapMalV2RowToLibrary(row, mapAnimeGenreToLibrary, isSafeCoverUrl);
          if (!mapped) continue;
          games.push(mapped.item);
          const normKey = mapped.externalId.toLowerCase();
          if (mapped.completedAt) {
            completionDates[normKey] = mapped.completedAt;
            activityDates[normKey] = mapped.completedAt;
          } else if (mapped.updatedAt || mapped.startedAt) {
            activityDates[normKey] = (mapped.updatedAt ?? mapped.startedAt)!;
          }
          if (games.length >= 2500) break;
        }

        if (games.length >= 2500) break;
        nextUrl = typeof pageJson.paging?.next === 'string' ? pageJson.paging.next : null;
      }

      res.json({
        games,
        completionDates,
        activityDates,
        totalFound: games.length,
        datedCount: Object.keys(completionDates).length,
        username: session.username,
      });
    } catch (err) {
      console.error('POST /api/auth/mal/sync error:', err);
      res.status(500).json({ error: 'Unable to sync your MyAnimeList right now.' });
    }
  });

  // Bidirectional write-back: App -> MyAnimeList (episodes, status, rating, dates)
  app.put('/api/auth/mal/list/:malId', async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    if (!isAllowedRequestOrigin(req.headers.origin, allowedCorsOrigins)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }

    const malId = Number(req.params.malId);
    if (!Number.isInteger(malId) || malId <= 0 || malId > 10_000_000) {
      res.status(400).json({ error: 'Invalid MyAnimeList anime ID.' });
      return;
    }

    const sessionId =
      typeof req.cookies?.[MAL_SESSION_COOKIE_NAME] === 'string'
        ? req.cookies[MAL_SESSION_COOKIE_NAME]
        : undefined;
    const session = getMalSession(sessionId);
    if (!session || !sessionId) {
      res.status(401).json({ error: 'Not connected to MyAnimeList.' });
      return;
    }

    const bodyParams = buildMalListUpdateParams(req.body);
    if (Array.from(bodyParams.keys()).length === 0) {
      res.status(400).json({ error: 'No valid MyAnimeList fields to update.' });
      return;
    }

    try {
      const accessToken = await resolveValidMalAccessToken(sessionId, session);
      const malRes = await fetch(
        `${MAL_API_BASE}/anime/${malId}/my_list_status`,
        {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/x-www-form-urlencoded',
            Accept: 'application/json',
          },
          body: bodyParams.toString(),
          signal: AbortSignal.timeout(10000),
        }
      );

      if (malRes.status === 401) {
        deleteMalSession(sessionId);
        res.clearCookie(MAL_SESSION_COOKIE_NAME, getMalSessionCookieBase());
        res
          .status(401)
          .json({ error: 'MyAnimeList session expired. Please reconnect.' });
        return;
      }

      if (!malRes.ok) {
        res
          .status(502)
          .json({ error: 'MyAnimeList rejected the list update.' });
        return;
      }

      const listStatus = await malRes.json().catch(() => ({}));
      res.json({ ok: true, malId, listStatus });
    } catch (err) {
      console.error('PUT /api/auth/mal/list error:', err);
      res
        .status(500)
        .json({ error: 'Unable to update MyAnimeList right now.' });
    }
  });

  app.delete('/api/auth/mal/list/:malId', async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    if (!isAllowedRequestOrigin(req.headers.origin, allowedCorsOrigins)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }

    const malId = Number(req.params.malId);
    if (!Number.isInteger(malId) || malId <= 0 || malId > 10_000_000) {
      res.status(400).json({ error: 'Invalid MyAnimeList anime ID.' });
      return;
    }

    const sessionId =
      typeof req.cookies?.[MAL_SESSION_COOKIE_NAME] === 'string'
        ? req.cookies[MAL_SESSION_COOKIE_NAME]
        : undefined;
    const session = getMalSession(sessionId);
    if (!session || !sessionId) {
      res.status(401).json({ error: 'Not connected to MyAnimeList.' });
      return;
    }

    try {
      const accessToken = await resolveValidMalAccessToken(sessionId, session);
      const malRes = await fetch(
        `${MAL_API_BASE}/anime/${malId}/my_list_status`,
        {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
          signal: AbortSignal.timeout(10000),
        }
      );

      if (malRes.status === 401) {
        deleteMalSession(sessionId);
        res.clearCookie(MAL_SESSION_COOKIE_NAME, getMalSessionCookieBase());
        res
          .status(401)
          .json({ error: 'MyAnimeList session expired. Please reconnect.' });
        return;
      }

      if (!malRes.ok && malRes.status !== 404) {
        res
          .status(502)
          .json({ error: 'MyAnimeList rejected the delete request.' });
        return;
      }

      res.json({ ok: true, malId });
    } catch (err) {
      console.error('DELETE /api/auth/mal/list error:', err);
      res
        .status(500)
        .json({ error: 'Unable to remove entry from MyAnimeList right now.' });
    }
  });
}

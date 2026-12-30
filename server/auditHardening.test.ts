import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { classifyApiRateLimitTier } from './rateLimiter.ts';
import {
  asPlainObject,
  apiErrorHandler,
  readResponseTextWithLimit,
  redactSensitiveLogText,
} from './apiSecurity.ts';
import {
  MAX_PATCH_FIELD_LENGTHS,
  sanitizeIncomingGamePatch,
} from './libraryRoutes.ts';
import {
  MAX_CONCURRENT_PROBES,
  buildDriveSubtitleFfmpegArgs,
  canAdmitDriveProbe,
  isValidDriveAccessToken,
  isValidDriveTicketFormat,
} from './driveStreamRoutes.ts';
import {
  CuratorSessionStore,
  classifyGeminiError,
  extractCuratorClientKey,
  extractInteractionOutputText,
  parseGeminiJsonPayload,
  sanitizeIncomingTasteProfile,
} from './geminiAi.ts';
import {
  isAniSkipConfirmedStatus,
  shouldCacheAniSkipResult,
} from './animeSkipRoutes.ts';
import { buildMalCookieOptions } from './malAuthRoutes.ts';

describe('Audit hardening — API rate-limit tier classification', () => {
  it('routes expensive Gemini AI and fan-out routes into import_ai tier', () => {
    assert.equal(
      classifyApiRateLimitTier('/api/recommendations/query', 'POST'),
      'import_ai'
    );
    assert.equal(
      classifyApiRateLimitTier('/recommendations/query', 'POST'),
      'import_ai'
    );
    assert.equal(
      classifyApiRateLimitTier('/api/subtitles/translate', 'POST'),
      'subtitle_translate'
    );
    assert.equal(
      classifyApiRateLimitTier('/api/catalog/resolve-covers', 'POST'),
      'import_ai'
    );
    assert.equal(
      classifyApiRateLimitTier('/api/mal/favorites', 'POST'),
      'import_ai'
    );
  });

  it('routes Drive subtitle extraction into media_strict tier', () => {
    assert.equal(
      classifyApiRateLimitTier('/api/drive/subtitle/abc123/2', 'GET'),
      'media_strict'
    );
    assert.equal(
      classifyApiRateLimitTier('/drive/subtitle/abc123/0', 'GET'),
      'media_strict'
    );
  });
});

describe('Audit hardening — PATCH /api/games/:id validation', () => {
  it('accepts valid partial patches including release years up to 2035', () => {
    const res = sanitizeIncomingGamePatch({
      title: 'Frieren',
      developer: 'Madhouse',
      platform: 'MyAnimeList',
      genre: 'Fantasia',
      releaseYear: 2035,
      rating: 5,
      summary: 'A calm fantasy journey.',
      notes: 'Masterpiece.',
    });
    assert.equal(res.error, undefined);
    assert.equal(res.patch?.title, 'Frieren');
    assert.equal(res.patch?.releaseYear, 2035);
  });

  it('rejects oversized string fields beyond defined bounds', () => {
    const oversizedNotes = sanitizeIncomingGamePatch({
      notes: 'x'.repeat(MAX_PATCH_FIELD_LENGTHS.notes + 1),
    });
    assert.ok(oversizedNotes.error);
    assert.equal(oversizedNotes.patch, undefined);

    const oversizedSummary = sanitizeIncomingGamePatch({
      summary: 'y'.repeat(MAX_PATCH_FIELD_LENGTHS.summary + 1),
    });
    assert.ok(oversizedSummary.error);

    const oversizedPlatform = sanitizeIncomingGamePatch({
      platform: 'p'.repeat(MAX_PATCH_FIELD_LENGTHS.platform + 1),
    });
    assert.ok(oversizedPlatform.error);

    const oversizedDev = sanitizeIncomingGamePatch({
      developer: 'd'.repeat(MAX_PATCH_FIELD_LENGTHS.developer + 1),
    });
    assert.ok(oversizedDev.error);
  });

  it('rejects unsafe cover URLs and out-of-range years', () => {
    const badCover = sanitizeIncomingGamePatch({
      coverUrl: 'javascript:alert(1)',
    });
    assert.ok(badCover.error);

    const badYear = sanitizeIncomingGamePatch({
      releaseYear: 2099,
    });
    assert.ok(badYear.error);
  });

  it('rejects non-string operator objects, invalid types, and empty/unknown-only patches', () => {
    const objTitle = sanitizeIncomingGamePatch({
      title: { $gt: '' },
    });
    assert.ok(objTitle.error);
    assert.equal(objTitle.patch, undefined);

    const arrNotes = sanitizeIncomingGamePatch({
      notes: ['a', 'b'],
    });
    assert.ok(arrNotes.error);

    const strBoolFav = sanitizeIncomingGamePatch({
      isFavorite: 'true',
    });
    assert.ok(strBoolFav.error);

    const badMedia = sanitizeIncomingGamePatch({
      mediaType: 'movie',
    });
    assert.ok(badMedia.error);

    const emptyPatch = sanitizeIncomingGamePatch({});
    assert.ok(emptyPatch.error);
    assert.equal(emptyPatch.patch, undefined);

    const unknownOnly = sanitizeIncomingGamePatch({
      unexpectedField: 'ignored',
    });
    assert.ok(unknownOnly.error);
    assert.equal(unknownOnly.patch, undefined);

    const validToggle = sanitizeIncomingGamePatch({
      isFavorite: true,
      mediaType: 'anime',
    });
    assert.equal(validToggle.error, undefined);
    assert.equal(validToggle.patch?.isFavorite, true);
    assert.equal(validToggle.patch?.mediaType, 'anime');
  });
});

describe('Audit hardening — Drive stream token & ticket validation', () => {
  it('rejects tokens containing control characters, whitespace, or excessive length', () => {
    assert.equal(isValidDriveAccessToken('ya29.valid_Token-123.abc'), true);
    assert.equal(isValidDriveAccessToken(''), false);
    assert.equal(isValidDriveAccessToken('ya29.abc\r\nX-Injected: 1'), false);
    assert.equal(isValidDriveAccessToken('ya29.abc\u0000def'), false);
    assert.equal(isValidDriveAccessToken('ya29.abc def'), false);
    assert.equal(isValidDriveAccessToken('a'.repeat(5000)), false);
  });

  it('accepts only 48-character lowercase hex stream tickets', () => {
    assert.equal(isValidDriveTicketFormat('a'.repeat(48)), true);
    assert.equal(isValidDriveTicketFormat('0123456789abcdef'.repeat(3)), true);
    assert.equal(isValidDriveTicketFormat('short'), false);
    assert.equal(isValidDriveTicketFormat('../etc/passwd'), false);
    assert.equal(isValidDriveTicketFormat('G'.repeat(48)), false);
  });

  it('builds Blu-Ray-safe subtitle FFmpeg args with reconnects and playhead -copyts -ss seeking', () => {
    const fullArgs = buildDriveSubtitleFfmpegArgs({
      driveUrl: 'https://www.googleapis.com/drive/v3/files/abc12345?alt=media',
      accessToken: 'ya29.test-token',
      streamIndex: 2,
      startSeconds: 0,
    });
    assert.equal(fullArgs[fullArgs.indexOf('-probesize') + 1], '16M');
    assert.equal(fullArgs[fullArgs.indexOf('-analyzeduration') + 1], '10000000');
    assert.ok(fullArgs.includes('-reconnect'));
    assert.ok(fullArgs.includes('-reconnect_streamed'));
    assert.equal(fullArgs.includes('-copyts'), false);
    assert.equal(fullArgs.includes('-ss'), false);
    assert.equal(fullArgs[fullArgs.indexOf('-map') + 1], '0:2');

    const seekArgs = buildDriveSubtitleFfmpegArgs({
      driveUrl: 'https://www.googleapis.com/drive/v3/files/abc12345?alt=media',
      accessToken: 'ya29.test-token',
      streamIndex: 2,
      startSeconds: 933,
    });
    const copytsIdx = seekArgs.indexOf('-copyts');
    const ssIdx = seekArgs.indexOf('-ss');
    const inputIdx = seekArgs.indexOf('-i');
    assert.ok(copytsIdx >= 0 && ssIdx > copytsIdx && inputIdx > ssIdx);
    assert.equal(seekArgs[ssIdx + 1], '933');
  });
});

describe('Audit hardening — Gemini JSON resilience & error classification', () => {
  it('parses raw JSON, fenced JSON blocks, and prose-wrapped objects safely', () => {
    const raw = parseGeminiJsonPayload<{ summary: string }>('{"summary":"ok"}', {
      summary: 'fallback',
    });
    assert.equal(raw.summary, 'ok');

    const fenced = parseGeminiJsonPayload<{ summary: string }>(
      '```json\n{"summary":"fenced"}\n```',
      { summary: 'fallback' }
    );
    assert.equal(fenced.summary, 'fenced');

    const wrapped = parseGeminiJsonPayload<{ summary: string }>(
      'Here is the result:\n{"summary":"extracted"}\nThanks!',
      { summary: 'fallback' }
    );
    assert.equal(wrapped.summary, 'extracted');

    const broken = parseGeminiJsonPayload<{ summary: string }>('not json at all', {
      summary: 'fallback',
    });
    assert.equal(broken.summary, 'fallback');
  });

  it('maps NOT_FOUND and 429 errors to clean localized HTTP statuses', () => {
    const notFound = classifyGeminiError(new Error('404 NOT_FOUND model'), 'pt-BR');
    assert.equal(notFound.status, 503);

    const quota = classifyGeminiError(new Error('429 RESOURCE_EXHAUSTED'), 'en');
    assert.equal(quota.status, 429);
  });
});

describe('Gemini Interactions API — CuratorSessionStore & output extraction', () => {
  it('enforces client ownership isolation, turn increments, TTL expiry, and bounded capacity', () => {
    const store = new CuratorSessionStore({ ttlMs: 1000, maxEntries: 2 });
    const t0 = 10_000;

    const first = store.save(
      {
        interactionId: 'int_1',
        clientKey: '1.2.3.4|Chrome',
        lastPrompt: 'Suspense curto',
        lastSummary: 'Resumo 1',
        lastPickedTitles: ['Odd Taxi'],
      },
      t0
    );
    assert.equal(first.turnCount, 1);
    assert.ok(first.sessionId.startsWith('cur_'));

    // Same client can retrieve
    assert.equal(store.get(first.sessionId, '1.2.3.4|Chrome', t0 + 200)?.interactionId, 'int_1');
    // Different client is blocked from reusing another user's session
    assert.equal(store.get(first.sessionId, '9.9.9.9|Safari', t0 + 200), null);

    // Follow-up turn increments turnCount on same sessionId
    const second = store.save(
      {
        sessionId: first.sessionId,
        interactionId: 'int_2',
        clientKey: '1.2.3.4|Chrome',
        lastPrompt: 'Mais sombrio',
        lastSummary: 'Resumo 2',
        lastPickedTitles: ['Monster'],
      },
      t0 + 400
    );
    assert.equal(second.sessionId, first.sessionId);
    assert.equal(second.turnCount, 2);
    assert.equal(second.interactionId, 'int_2');

    // Capacity cap evicts oldest entry
    const s2 = store.save(
      {
        interactionId: 'int_b',
        clientKey: '2.2.2.2|Firefox',
        lastPrompt: 'Fantasia',
        lastSummary: 'B',
        lastPickedTitles: ['Frieren'],
      },
      t0 + 500
    );
    const s3 = store.save(
      {
        interactionId: 'int_c',
        clientKey: '3.3.3.3|Edge',
        lastPrompt: 'Filmes',
        lastSummary: 'C',
        lastPickedTitles: ['Perfect Blue'],
      },
      t0 + 600
    );
    assert.equal(store.size(), 2);
    assert.equal(store.get(first.sessionId, '1.2.3.4|Chrome', t0 + 650), null);
    assert.ok(store.get(s2.sessionId, '2.2.2.2|Firefox', t0 + 650));
    assert.ok(store.get(s3.sessionId, '3.3.3.3|Edge', t0 + 650));

    // TTL expiration clears stale entries
    assert.equal(store.get(s3.sessionId, '3.3.3.3|Edge', t0 + 2500), null);
  });

  it('extracts text cleanly from output_text, outputs[], and steps[] shapes', () => {
    assert.equal(
      extractInteractionOutputText({ output_text: ' {"summary":"direct"} ' }),
      '{"summary":"direct"}'
    );
    assert.equal(
      extractInteractionOutputText({
        outputs: [{ type: 'thought', text: 'skip' }, { type: 'text', text: '{"summary":"outputs"}' }],
      }),
      '{"summary":"outputs"}'
    );
    assert.equal(
      extractInteractionOutputText({
        steps: [
          {
            type: 'model_output',
            content: [{ type: 'text', text: '{"summary":"steps"}' }],
          },
        ],
      }),
      '{"summary":"steps"}'
    );
    assert.equal(extractInteractionOutputText(null), '');
  });
});

describe('Audit hardening — AniSkip cache resilience & MAL OAuth cookie policy', () => {
  it('only caches confirmed AniSkip responses (2xx/404) and never locks in transient outages', () => {
    assert.equal(isAniSkipConfirmedStatus(200), true);
    assert.equal(isAniSkipConfirmedStatus(404), true);
    assert.equal(isAniSkipConfirmedStatus(0), false);
    assert.equal(isAniSkipConfirmedStatus(429), false);
    assert.equal(isAniSkipConfirmedStatus(502), false);
    assert.equal(isAniSkipConfirmedStatus(503), false);

    assert.equal(shouldCacheAniSkipResult(2, false), true);
    assert.equal(shouldCacheAniSkipResult(0, true), true);
    assert.equal(shouldCacheAniSkipResult(0, false), false);
  });

  it('sets Partitioned + Secure + SameSite=None cookies for HTTPS embedded previews and Lax for HTTP dev', () => {
    const httpsCookie = buildMalCookieOptions(true, '/');
    assert.equal(httpsCookie.httpOnly, true);
    assert.equal(httpsCookie.secure, true);
    assert.equal(httpsCookie.sameSite, 'none');
    assert.equal(httpsCookie.partitioned, true);

    const httpCookie = buildMalCookieOptions(false, '/auth/mal/callback');
    assert.equal(httpCookie.httpOnly, true);
    assert.equal(httpCookie.secure, false);
    assert.equal(httpCookie.sameSite, 'lax');
    assert.equal(httpCookie.partitioned, undefined);
    assert.equal(httpCookie.path, '/auth/mal/callback');
  });
});

describe('Audit hardening — Curator client key isolation & tasteProfile input bounds', () => {
  it('derives Curator client key from Express trusted req.ip and ignores spoofed X-Forwarded-For', () => {
    const keyWithSpoof = extractCuratorClientKey({
      ip: '203.0.113.10',
      headers: {
        'x-forwarded-for': '198.51.100.99, 10.0.0.1',
        'user-agent': 'REPLAY-Browser/1.0',
      },
    });
    const keyWithoutSpoof = extractCuratorClientKey({
      ip: '203.0.113.10',
      headers: {
        'user-agent': 'REPLAY-Browser/1.0',
      },
    });
    assert.equal(keyWithSpoof, '203.0.113.10|REPLAY-Browser/1.0');
    assert.equal(keyWithSpoof, keyWithoutSpoof);
  });

  it('bounds arrays, string lengths, enum allowlists, and numeric ranges inside incoming tasteProfile payloads', () => {
    const sanitized = sanitizeIncomingTasteProfile(
      {
        totalAnimeInLibrary: 999_999,
        watchedCount: -5,
        enduringDna: {
          topFavorites: Array.from({ length: 40 }, (_, i) => ({
            title: `Anime ${i} ${'X'.repeat(300)}`,
            rating: 99,
            genre: `Genre-${i}-${'G'.repeat(100)}`,
            studio: 'S'.repeat(200),
            malId: i + 1,
          })),
          recurringStudios: Array.from({ length: 30 }, (_, i) => `Studio-${i}-${'A'.repeat(200)}`),
          onboardingVibes: ['psychological', 'fantasy', 'INJECTED_PROMPT_TEXT', 'action'],
          pacingPreference: 'invalid_mode',
          avoidSpoilers: false,
        },
        currentMomentum: Array.from({ length: 20 }, (_, i) => ({
          title: `Watching ${i}`,
          genre: `Genre ${i}`,
          episodesWatched: 99_999,
          malId: i + 100,
        })),
        negativePreferences: {
          droppedTitles: Array.from({ length: 50 }, (_, i) => `Dropped-${i}`),
          dislikedGenres: Array.from({ length: 50 }, (_, i) => `BadGenre-${i}`),
          blockedTagsFromFeedback: Array.from({ length: 50 }, (_, i) => `Tag-${i}-${'T'.repeat(100)}`),
        },
      },
      12
    );

    assert.equal(sanitized.totalAnimeInLibrary, 20_000);
    assert.equal(sanitized.watchedCount, 0);
    assert.equal(sanitized.enduringDna.topFavorites.length, 15);
    assert.equal(sanitized.enduringDna.topFavorites[0].title.length, 120);
    assert.equal(sanitized.enduringDna.topFavorites[0].rating, 10);
    assert.equal(sanitized.enduringDna.topFavorites[0].genre.length, 60);
    assert.equal(sanitized.enduringDna.topFavorites[0].studio?.length, 80);
    assert.equal(sanitized.enduringDna.recurringStudios.length, 8);
    assert.deepEqual(sanitized.enduringDna.onboardingVibes, ['psychological', 'fantasy', 'action']);
    assert.equal(sanitized.enduringDna.pacingPreference, 'any');
    assert.equal(sanitized.enduringDna.avoidSpoilers, false);
    assert.equal(sanitized.currentMomentum.length, 10);
    assert.equal(sanitized.currentMomentum[0].episodesWatched, 5000);
    assert.equal(sanitized.negativePreferences.droppedTitles.length, 20);
    assert.equal(sanitized.negativePreferences.dislikedGenres.length, 12);
    assert.equal(sanitized.negativePreferences.blockedTagsFromFeedback.length, 20);
    assert.equal(sanitized.negativePreferences.blockedTagsFromFeedback[0].length, 48);

    const fallback = sanitizeIncomingTasteProfile('not-an-object', 7);
    assert.equal(fallback.totalAnimeInLibrary, 7);
    assert.equal(fallback.enduringDna.topFavorites.length, 0);
  });
});

describe('Audit hardening — Plain-object body guard & bounded upstream HTML reader', () => {
  it('accepts only non-null plain JSON objects and rejects arrays/primitives', () => {
    assert.deepEqual(asPlainObject({ fileId: 'abc' }), { fileId: 'abc' });
    assert.equal(asPlainObject(null), null);
    assert.equal(asPlainObject(undefined), null);
    assert.equal(asPlainObject(['a', 'b']), null);
    assert.equal(asPlainObject('text'), null);
    assert.equal(asPlainObject(42), null);
  });

  it('reads UTF-8 responses within the byte ceiling and aborts oversized streams', async () => {
    const okRes = new Response('<html>Olá REPLAY</html>', {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
    assert.equal(await readResponseTextWithLimit(okRes, 4096), '<html>Olá REPLAY</html>');

    const headerOversized = new Response('short', {
      status: 200,
      headers: { 'content-length': '99999999' },
    });
    assert.equal(await readResponseTextWithLimit(headerOversized, 2048), null);

    let chunksEmitted = 0;
    const oversizedStream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksEmitted += 1;
        controller.enqueue(new Uint8Array(1024).fill(65));
        if (chunksEmitted >= 20) controller.close();
      },
    });
    const streamRes = new Response(oversizedStream, { status: 200 });
    assert.equal(await readResponseTextWithLimit(streamRes, 2048), null);
    assert.ok(chunksEmitted <= 4, `expected early stream abort, got ${chunksEmitted} chunks`);
  });
});

describe('Audit hardening — Streaming log redaction & shared probe admission control', () => {
  it('redacts OAuth Bearer tokens and signed query parameters from FFmpeg/fetch diagnostic logs', () => {
    const raw =
      'HTTP error 403 for https://drive.usercontent.google.com/download?id=abc&access_token=ya29.SECRET_123&signature=sig_999 (Authorization: Bearer ya29.SUPER_SECRET_TOKEN_XYZ) codec=h264';
    const scrubbed = redactSensitiveLogText(raw);
    assert.equal(scrubbed.includes('ya29.SECRET_123'), false);
    assert.equal(scrubbed.includes('sig_999'), false);
    assert.equal(scrubbed.includes('ya29.SUPER_SECRET_TOKEN_XYZ'), false);
    assert.ok(scrubbed.includes('Authorization: Bearer [REDACTED]'));
    assert.ok(scrubbed.includes('access_token=[REDACTED]'));
    assert.ok(scrubbed.includes('signature=[REDACTED]'));
    assert.ok(scrubbed.includes('codec=h264'));
  });

  it('enforces MAX_CONCURRENT_PROBES for uncached files while still permitting cached/in-flight reuse', () => {
    assert.equal(canAdmitDriveProbe(false, 0), true);
    assert.equal(canAdmitDriveProbe(false, MAX_CONCURRENT_PROBES - 1), true);
    assert.equal(canAdmitDriveProbe(false, MAX_CONCURRENT_PROBES), false);
    assert.equal(canAdmitDriveProbe(false, MAX_CONCURRENT_PROBES + 3), false);
    // Cached or coalesced in-flight probes never spawn a new ffprobe worker
    assert.equal(canAdmitDriveProbe(true, MAX_CONCURRENT_PROBES), true);
    assert.equal(canAdmitDriveProbe(true, MAX_CONCURRENT_PROBES + 5), true);
  });
});




it('keeps Drive paths, signed parameters and spawn arguments out of diagnostics', t => {
  const ticket = 'a'.repeat(48);
  const path = `/api/drive/hls/${ticket}/seg_3.ts`;
  const source = 'https://www.googleapis.com/drive/v3/files/PRIVATE_ID?alt=media&X-Goog-Signature=PRIVATE_SIG';
  const text = redactSensitiveLogText(`HTTP 403 ${source} ${path} codec=h264`);
  assert.doesNotMatch(text, /PRIVATE_|a{48}/);
  assert.match(text, /HTTP 403/);
  assert.match(text, /codec=h264/);

  const log = t.mock.method(console, 'error', () => {});
  const err = Object.assign(new Error(source), { spawnargs: ['Bearer PRIVATE_TOKEN'] });
  const response = { status: (status: number) => {
    assert.equal(status, 500);
    return { json: () => {} };
  } };
  apiErrorHandler(err, { method: 'GET', path } as Parameters<typeof apiErrorHandler>[1],
    response as unknown as Parameters<typeof apiErrorHandler>[2], () => assert.fail());
  assert.equal(log.mock.callCount(), 1);
  assert.doesNotMatch(JSON.stringify(log.mock.calls[0].arguments), /PRIVATE_|a{48}/);
});

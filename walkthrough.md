# Security Summary

This review audited REPLAY's backend API routes, authentication and OAuth flows, cloud data persistence (Firestore + PostgreSQL), Google Drive media streaming proxy, AI endpoints, PWA caching configuration, and frontend rendering paths.

## Reviewed Files

- `server.ts` — Express server bootstrap, CORS allowlist, security headers, rate-limiter mount, JSON error fallback
- `server/apiSecurity.ts` — HTTP security headers, numeric ID batch caps, positive integer parameter parsing, centralized error handling
- `server/rateLimiter.ts` — Tiered request rate limiting and client IP key resolution
- `server/libraryRoutes.ts` — Authenticated library CRUD, bulk import/export, and profile isolation routes
- `server/driveStreamRoutes.ts` — Opaque ticket proxy, HTTP byte-range streaming, FFprobe inspection, subtitle extraction, scrubbing thumbnails, and live transcoding
- `server/geminiAi.ts` — Server-side Gemini AI subtitle translation and anime curation pipeline
- `server/malAuthRoutes.ts` & `server/malOAuth.ts` — MyAnimeList OAuth 2.0 PKCE flow, session cookies, and bidirectional list sync
- `server/catalogRoutes.ts`, `server/importRoutes.ts`, `server/recapMedia.ts`, `server/imdbImport.ts` — External catalog metadata lookup, artwork proxying, and media imports
- `src/middleware/auth.ts` — Server-side Firebase ID token verification
- `firestore.rules` & `firebase-blueprint.json` — Firestore document ownership, field whitelisting, and map size constraints
- `src/lib/firebase.ts`, `src/lib/workspace-cloud-sync.ts`, `src/hooks/useAuth.tsx`, `src/lib/google-drive.ts` — Client-side authentication, Firestore sync bounds, and read-only Google Drive integration
- `src/components/RecommendationConciergeDialog.tsx`, `index.html`, `vite.config.ts` — Frontend state handling, SEO metadata, and PWA runtime caching

## Issues Resolved

| Area | Issue | Fix Applied |
| --- | --- | --- |
| API Rate Limiting (`server/rateLimiter.ts`) | High-cost Gemini AI endpoints (`/api/recommendations/query`, `/api/subtitles/translate`), batch cover resolution (`/api/catalog/resolve-covers`), and MAL favorites (`/api/mal/favorites`) fell into the generous 90 req/min metadata tier instead of the strict 24 req/min tier; Drive subtitle extraction lacked strict tiering. | Routed all four AI/fan-out endpoints to the `import_ai` tier (24 req/min) and routed `/api/drive/subtitle/` to the `media_strict` tier (36 req/min). |
| Media Proxy Process Isolation (`server/driveStreamRoutes.ts`) | Only live transcoding enforced a concurrent process cap; rapid bursts on `/api/drive/probe/`, `/api/drive/subtitle/`, and `/api/drive/thumb/` could spawn unbounded `ffprobe`/`ffmpeg` child processes. OAuth bearer tokens were only checked for CR/LF characters without rejecting other control characters or excessive lengths. | Added bounded concurrency pools for probes (max 8), subtitle extractors (max 4), and scrubbing thumbnails (max 6 with oldest-job eviction), strict token validation rejecting all ASCII control characters/whitespace and tokens over 4096 chars, and strict 48-char hex validation on stream tickets. |
| Library Update Input Validation (`server/libraryRoutes.ts`) | `PATCH /api/games/:id` accepted unbounded string lengths for `developer`, `platform`, `genre`, `accentTone`, `summary`, and `notes`, and had an inconsistent upper release-year cap compared to `POST /api/games`. | Extracted `sanitizeIncomingGamePatch()` with explicit max-length caps across every mutable text field, unified release-year bounds (`1970–2035`), and preserved safe cover URL checks. |
| Cross-Origin Compatibility (`server.ts`) | Allowlisted cross-origin clients (such as desktop/mobile wrappers) could not preflight `PUT /api/auth/mal/list/:malId` or send the `X-Replay-Profile-Id` isolation header. | Added `PUT` to `Access-Control-Allow-Methods` and `X-Replay-Profile-Id` to `Access-Control-Allow-Headers` exclusively for allowlisted origins. |
| AI Output & Failure Resilience (`server/geminiAi.ts`, `src/components/RecommendationConciergeDialog.tsx`) | Unwrapped `JSON.parse` on model responses could fail if output contained markdown code fences or surrounding text; optimistic "In Library" card state stayed stuck if adding failed. | Added `parseGeminiJsonPayload()` with fence stripping and safe fallback, jittered backoff before fallback on transient overload, clean `NOT_FOUND` classification, and rollback of optimistic card state on write failure. |

## Safeguards Verified

| Safeguard | Verification |
| --- | --- |
| Secret & API Key Isolation | `GEMINI_API_KEY`, `MAL_CLIENT_SECRET`, and PostgreSQL credentials are read exclusively from server environment variables; grep confirmed zero embedded secrets or client-exposed API keys. |
| Authentication & Access Control | All `/api/games*` routes enforce `requireAuth` (Firebase Admin ID token verification) and scope every PostgreSQL query by `userId` and sanitized `profileId`. Firestore rules enforce default-deny, verified-email ownership, immutable `ownerId`/`createdAt`, strict field allowlists, and bounded maps. |
| Parameterized Database Queries | All PostgreSQL queries in `src/db/games.ts` and `src/db/users.ts` use Drizzle ORM parameterized builders (`eq`, `and`, `inArray`) with zero raw SQL concatenation. |
| Browser Rendering Safety | Static scan across `src/` and `server/` confirmed zero raw HTML injection sinks (`dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `document.write`, `eval`, `new Function`). |
| OAuth & Token Handling | Google Drive access tokens stay strictly in React memory (never written to `localStorage`/`sessionStorage`) and are exchanged via opaque short-lived server tickets rather than query strings. MyAnimeList OAuth uses PKCE (`S256`), `HttpOnly`/`SameSite=None`/`Secure` cookies, browser-bound state cookies, and strict `postMessage` origin + window-source verification. |
| Transport & Response Headers | Express disables `x-powered-by`, enforces `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `X-Permitted-Cross-Domain-Policies: none`, a 4 MB JSON body cap, and centralized error handling that never leaks stack traces. |

## PoC Verification

Each resolved issue was verified with deterministic unit tests in `server/auditHardening.test.ts` and live HTTP checks against the running Express server:

1. **AI & Fan-Out Rate-Limit Enforcement**:
   - Calling `classifyApiRateLimitTier('/api/recommendations/query', 'POST')`, `classifyApiRateLimitTier('/api/subtitles/translate', 'POST')`, `classifyApiRateLimitTier('/api/catalog/resolve-covers', 'POST')`, and `classifyApiRateLimitTier('/api/mal/favorites', 'POST')` all return `'import_ai'` (24 req/min limit).
   - Calling `classifyApiRateLimitTier('/api/drive/subtitle/abc123/2', 'GET')` returns `'media_strict'` (36 req/min limit).
   - Live HTTP probe confirms `RateLimit-Limit: 24` on `/api/recommendations/query` and `/api/subtitles/translate`.
2. **Drive Token & Ticket Guardrails**:
   - `isValidDriveAccessToken()` rejects CR/LF header injection (`ya29.abc\r\nX-Injected: 1`), null bytes (`ya29.abc\u0000def`), embedded whitespace, empty strings, and tokens exceeding 4096 characters, while accepting standard bearer tokens.
   - `isValidDriveTicketFormat()` rejects path traversal (`../etc/passwd`), short strings, and non-hex characters before any ticket lookup occurs.
   - Live `POST /api/drive/stream-ticket` with an invalid token or malformed file ID returns `400`; `GET /api/drive/probe/invalid-ticket` returns `401`.
3. **Library PATCH Input Bounds**:
   - `sanitizeIncomingGamePatch()` rejects payloads with `notes > 8000`, `summary > 2000`, `platform > 80`, `developer > 120`, `releaseYear: 2099`, or `coverUrl: 'javascript:alert(1)'`, while accepting valid updates including release years up to `2035`.
4. **CORS Preflight for Cross-Origin Clients**:
   - Live `OPTIONS /api/auth/mal/list/1` with an allowlisted `Origin` header returns `204` with `Access-Control-Allow-Methods` containing `PUT` and `Access-Control-Allow-Headers` containing `X-Replay-Profile-Id`.
5. **Gemini JSON Resilience**:
   - `parseGeminiJsonPayload()` extracts valid objects from raw JSON, markdown-fenced ````json ... ```` responses, and prose-wrapped responses, and returns the provided safe fallback on malformed input without throwing.

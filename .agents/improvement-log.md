# REPLAY — Incremental Improvement Log

## 2026-12-21 — Track A: Reliability & Edge Cases (`find-bugs`, `sharp-edges`, `systematic-debugging`)

### Why this track was chosen
Recent passes already covered Core Web Vitals LCP cover priority, Spotlight WCAG 2.1 keyboard accessibility, and Cinema Player Wake Lock / offline reconnect. Track A had not been run yet and targets silent data-loss races, resource leaks, and timeout/config footguns on high-traffic sync and streaming paths.

### Changes made
1. **Cloud workspace sync baseline & cross-account race guard** (`find-bugs` + `systematic-debugging`)
   - Added `src/lib/workspace-sync-state.ts` + `src/lib/workspace-sync-state.test.ts` and updated `src/hooks/useCloudWorkspaceSync.ts`.
   - Fixed baseline fingerprint after Firestore hydration to track the raw cloud document (not the merged snapshot) and added `readySyncUid` state so first-time accounts and offline/pre-login local changes (Drive links, episode resumes, favorites) actually flush to Firestore.
   - Added monotonic `syncGenerationRef` + `shouldCommitCloudWriteResult` guard so in-flight writes resolving after sign-out or account switch cannot poison `cloudWorkspaceDocExistsRef` or `lastCloudFingerprintRef`, and used `buildSnapshotRef` to prevent stale closures during hydration.
2. **HLS backward-seek throttling/pruning & expired Drive ticket cleanup** (`find-bugs` + `systematic-debugging`)
   - Updated `server/hlsSessionManager.ts`, `server/driveStreamRoutes.ts`, and `server/hlsSessionManager.test.ts`.
   - Replaced monotonic `highestRequestedSegment` with `activeRequestedSegment` + pure helpers `shouldThrottleHlsWorkerLead` and `selectHlsSegmentsToPrune` so seeking backward still throttles paused workers and never evicts segments around the user's active playback cursor.
   - Added `stat.size > 0` guard on the HLS fast cache-hit path.
   - Extracted `cleanupDriveTicket(ticket)` in `server/driveStreamRoutes.ts` and wired it into `getValidDriveTicket()` (on expiry), `pruneExpiredDriveTickets()`, and `401`/`403` upstream invalidation so expired sessions no longer leak `replay-hls-*` temp directories or FFmpeg transcode processes.
3. **Subtitle translation Gemini timeout + null-body guard & rate-limiter config hardening** (`sharp-edges` + `find-bugs`)
   - Added `resolveWithTimeout` (`8000ms`) around `ai.interactions.create(...)` in `server/subtitleTranslateRoutes.ts` so stalled Gemini requests fall back cleanly to free Neural MT instead of hanging indefinitely, and guarded non-object `req.body` payloads (returning clean HTTP `400`).
   - Hardened `createRateLimiterStore` in `server/rateLimiter.ts` so `maxRequests <= 0` denies immediately (instead of leaking the 1st request) and invalid `windowMs <= 0` safely falls back to the tier's default window instead of silently disabling rate limits.
   - Added regression tests in `server/subtitleTranslateRoutes.test.ts` and `server/rateLimiter.test.ts`.

### Verification
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **371/371 passed, 0 failed**.
- Typecheck (`npm run lint` / `tsc --noEmit`): **0 errors**.
- Production build (`compile_applet` / `npm run build`): **succeeded**.
- Live API checks: empty `POST /api/subtitles/translate` -> `HTTP 400`; unknown/expired `GET /api/drive/stream/:ticket` -> `HTTP 401`.
- Headless Chromium QA (`1440x900` & `1024x768`): Library, Spotlight (ArrowDown + Escape + focus restore), and Cinema Player (`/?cinemaPreview=1`, seeking/subtitle controls, zero horizontal overflow) verified with **0 console errors / 0 warnings**.

### Intentionally skipped
- `server/animeSkipRoutes.ts` 45-minute negative cache on upstream `status === 0` / `5xx` network outages (lower impact than the 3 fixes above; queued for future reliability/resilience pass).
- Out-of-domain heavy ceremony skills (`entry-point-analyzer`, `seo`, `supply-chain-risk-auditor`, `audit-context-building`, multi-stage `security-audit`).

### Next recommended track
- **Track B — Performance & Web Vitals** (`performance`, `fix-layout-shift`, `react-best-practices`, `core-web-vitals`):
  1. Measure and eliminate any CLS (`fix-layout-shift`) across library filter/collection switches, Continue Playing rail mount, and detail hero transitions.
  2. Audit `src/App.tsx` (4,200+ lines) for unnecessary full-tree re-renders during playback progress ticks, search input typing, or batch selection (`react-best-practices`).
  3. Audit Drive episode list / thumbnail / subtitle fetch waterfalls and cache deduplication (`performance`).

## 2026-12-21 — Track B: Performance & Web Vitals (`performance`, `react-best-practices`, `core-web-vitals`)

### Why this track was chosen
Queued directly after Track A. Production bundle inspection and lab profiling uncovered a severe Vite 8/Rolldown chunk-graph leak (`vendor-charts` 1.12 MB preloaded on cold boot), completely uncompressed Express static/JSON delivery, and synchronous search/card prop allocations in `src/App.tsx`.

### Changes made
1. **Eliminated lazy `vendor-charts` (1.12 MB raw / 255.6 KB gz) chunk leak on initial boot** (`performance` + `react-best-practices`)
   - Migrated `vite.config.ts` from legacy `rollupOptions.output.manualChunks` to Vite 8's native `rolldownOptions.output.codeSplitting` with `includeDependenciesRecursively: false` and explicit group priorities (`vendor-react` priority 40).
   - Previously, Rolldown recursively pulled `react` and `react-dom` into `vendor-charts` (`recharts`/`d3`), forcing `dist/index.html` to `<link rel="modulepreload">` 1.12 MB of chart code on first load.
   - Result: `vendor-charts` is now 100% lazy (`hasVendorCharts: false` in `dist/index.html`), cutting initial eager JS from ~3,950 KB raw / ~870 KB gz to **2,893.5 KB raw / 626.9 KB gz / 486.9 KB br**.
2. **Zero-dependency Brotli / Gzip HTTP compression middleware** (`performance`)
   - Added `server/httpCompression.ts` + `server/httpCompression.test.ts` (native `node:zlib`, Brotli quality 4 / Gzip level 6, q-value negotiation, backpressure `drain` forwarding for piped `express.static` streams, explicit bypass for video/HLS/thumb/media-proxy, `Range`, SSE, and payloads `< 1 KB`).
   - Wired into `server.ts` for `/api`, `/docs`, and production `dist` static assets.
   - Live measurement on `/docs/index.html`: `140,604 B` raw → `31,016 B` Brotli (**78% wire reduction**); production eager JS + CSS wire payload drops from ~4.25 MB uncompressed to ~511 KB Brotli (**~88% reduction**).
3. **Deferred unified search & stabilized `GameCard` memoization + cover dimensions** (`react-best-practices` + `core-web-vitals`)
   - Moved `deferredSearchQuery` above `unifiedSearchResults` in `src/App.tsx` so keystrokes never synchronously scan all games, anime, characters, and Drive folders before painting.
   - Added `buildAnimeWatchDatesMap` in `src/lib/completion-dates.ts` (+ `src/lib/completion-dates.test.ts`) and memoized `animeWatchDatesByItemId` in `src/App.tsx` so `<GameCard watchDate>` stays referentially stable instead of allocating fresh objects on every render.
   - Added explicit `width={400} height={600}` (`2:3` aspect ratio) on `GameCover`'s `<img>` (`imgsWithoutDims`: `11 → 3`).

### Verification
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **378/378 passed, 0 failed**.
- Typecheck (`npm run lint` / `tsc --noEmit`): **0 errors**.
- Production build (`compile_applet` / `npm run build`): **succeeded**.
- Live HTTP compression check: `GET /docs/index.html` returned `Content-Encoding: br`, `Vary: Accept-Encoding` (`140,604 B → 31,016 B`).
- Headless Chromium QA (`1440x900` light & dark + `1024x768`): `CLS: 0`, `switchMs: 855ms → 571ms (-33%)`, zero horizontal overflow, Spotlight (`Ctrl+K` / `ArrowDown` / `Escape`), lazy `GameDetailView`, and Cinema Player (`/?cinemaPreview=1`) verified with **0 console errors / 0 page errors**.

### Intentionally skipped
- Further splitting the 920 KB `index-*.js` entry bundle (largely `src/lib/i18n.ts` tri-lingual dictionary + `App.tsx` shell) — deferred to Track E (Architecture & Simplification) to avoid large structural churn in a focused pass.
- `LibraryContinueShelves` 3 remaining 16:9 thumbnail `<img>` width/height attributes — already wrapped in fixed `aspect-video` containers (`CLS: 0`).

### Next recommended track
- **Track C — UX, Craft & Accessibility** (`accessibility`, `apple-design`, `impeccable`, `web-design-guidelines`):
  1. Audit keyboard focus trapping, `aria-live` announcements, and contrast tokens across modals/drawers (`QuickLookDialog`, `AnimeWatchDriveModal`, `BatchSelectionBar`) in both light and dark themes.
  2. Audit reduced-transparency & reduced-motion fallbacks on Liquid Glass surfaces (Toolbar, Sidebar, Cinema Player overlays) per `AGENTS.md`.
  3. Polish empty/loading/error micro-states and spacing consistency at narrower desktop breakpoints (`1024x768`).

## 2026-12-21 — Track C: UX, Craft & Accessibility (`accessibility`, `apple-design`, `web-design-guidelines`)

### Why this track was chosen
Queued directly after Track B (Performance & Web Vitals). A live Chromium computed-style and accessibility audit in both Light and Dark themes revealed concrete WCAG 2.2 AA contrast failures on Apple Blue primary actions/avatars, WCAG 2.5.8 target-size violations (`< 24×24px`) on sidebar/toolbar controls, and missing screen-reader semantics / reduced-motion handling in Quick Look, Batch Selection, and Action Toast.

### Changes made
1. **WCAG 2.2 AA contrast for Apple Blue accents & profile avatars (Light + Dark)** (`accessibility` 1.4.3 + `apple-design` / `AGENTS.md`)
   - Updated Light `:root` `--accent` / `--accent-solid` / `--favorite` in `src/index.css` from `#007aff` (`4.02:1`) to `#006adc` (`5.16:1` on `#ffffff`, `4.72:1` on `#f5f5f7` sidebar; hover `#0057b8`).
   - Added Dark `--accent-solid: #0070e0` / `--accent-solid-hover: #005ec4` (`4.92:1` with `#ffffff`) for `.replay-primary-pill` and solid badges while preserving luminous `--accent: #0a84ff` (`4.72:1` on `#1c1c1e`) for dark-mode text, icons, and focus rings.
   - Updated `PROFILE_AVATAR_PRESETS` `'blue'` in `src/lib/profiles.ts` from `#0A84FF` (`3.65:1`) to `#0070E0` (`4.92:1` with `#FFFFFF`).
   - Added pure contrast helpers and automated CSS/preset regression tests in `src/lib/a11y-contrast.ts` and `src/lib/a11y-contrast.test.ts`.
2. **WCAG 2.5.8 minimum target sizes (`>= 24×24px`) on Sidebar & Toolbar controls** (`accessibility` 2.5.8 + `web-design-guidelines`)
   - Upgraded `sidebar-new-smart-list-button` and `sidebar-new-list-button` (`20×20 → 24×24`) and collapsible Sidebar section headers (`Status` `23px`, `Smart Lists` `17px`, `Lists` `17px` → `min-h-[24px]`) in `src/components/Sidebar.tsx`.
   - Upgraded Toolbar `clearSearch` (`20×20 → 24×24`) and `toolbar-spotlight-trigger` (`44×21 → 43×24`) in `src/components/Toolbar.tsx`.
3. **Live-region announcements, rating semantics, and `prefers-reduced-motion` fidelity** (`accessibility` 4.1.2 / 4.1.3 + `web-design-guidelines` + `AGENTS.md`)
   - Updated `src/components/QuickLookDialog.tsx`: wrapped star rating buttons in `role="group" aria-labelledby="quick-look-rating-label"` with `aria-pressed` and `aria-hidden="true"` icons; added `aria-live="polite" aria-atomic="true"` with screen-reader title context on the item counter (`"2 / 8 — Hades II"`).
   - Updated `src/components/BatchSelectionBar.tsx`: added `aria-live="polite" aria-atomic="true"` to `batch-selected-count`.
   - Updated `src/components/ActionToast.tsx`: respected `useReducedMotion()` (opacity cross-fade instead of vertical slide/scale), added `aria-atomic="true"`, and aligned the confirmation badge to `var(--accent-solid)`.

### Verification
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **380/380 passed, 0 failed**.
- Typecheck (`npm run lint` / `tsc --noEmit`): **0 errors**.
- Production build (`compile_applet` / `npm run build`): **succeeded**.
- Headless Chromium QA (`1440×900` Light & Dark + `1024×768` Narrow + `/?cinemaPreview=1`):
  - Light `1440×900`: `.replay-primary-pill` `5.13:1`, `PR` avatar `4.78:1`, all Sidebar/Toolbar targets `>= 24×24px`, zero horizontal overflow.
  - Dark `1440×900`: `.replay-primary-pill` `4.78:1`, `PR` avatar `4.78:1`, `lowContrastCount: 0`.
  - Quick Look (`Space` → `ArrowRight` → `Escape`), Batch Selection Bar (`1 selected`), Spotlight (`Ctrl+K` → `ArrowDown` → `Escape`), Narrow Desktop (`1024×768`, zero overflow), and Cinema Player (`/?cinemaPreview=1`) all passed with **0 console errors / 0 warnings**.

### Intentionally skipped
- Dual responsive `<h1>` markup (`lg:hidden` mobile header vs `hidden lg:flex` desktop header): only one `<h1>` is visible/exposed in the accessibility tree at any breakpoint; left untouched to avoid churn.
- `src/index.css` reduced-transparency, high-contrast, and `:focus` `scroll-margin` rules were already implemented and verified intact.

### Next recommended track
- **Track D — Sound & Tactile Feedback** (`ui-sound-design`, `create-sound`):
  1. Audit existing audio/feedback touchpoints (e.g., Session Timer completion, milestone/goal toggle, Undo toast, Cinema Player skip-intro/OSD feedback) to verify whether subtle, opt-in Web Audio tactile cues (`prefers-reduced-motion` / user mute-respecting) add genuine desktop craft without clutter.
  2. Ensure zero unwanted autoplay or AudioContext console errors on browsers before user gesture, with a clean preference toggle in Settings.
  3. Alternatively, if audio cues should stay minimal/opt-in, rotate directly to **Track E — Architecture & Simplification** (`composition-patterns`, `code-simplifier`, `code-review`) to split oversized `src/App.tsx` (~4,200 lines) and `src/lib/i18n.ts` cleanly.

## 2026-12-21 — Track D: Sound & Tactile Feedback (`ui-sound-design`, `create-sound`)

### Why this track was chosen
Queued directly after Track C. Auditing REPLAY's existing Web Audio engine (`src/lib/ui-sound.ts`, `src/hooks/useAppleUiSound.ts`, `src/components/RecapFilmStage.tsx`, `src/components/SystemSettingsDialog.tsx`) against `ui-sound-design/references/audio-rules.md` revealed real audio-graph leaks, clipped first-gesture playback on suspended `AudioContext`, missing media-player opt-outs (`data-no-ui-sound="true"`), and missing directional audio cues on `aria-pressed` toggle buttons.

### Changes made
1. **Web Audio lifecycle hardening & `audio-rules.md` compliance in `src/lib/ui-sound.ts`** (`ui-sound-design` `[context-resume-suspended]`, `[gain-no-zero-target]`, `[stop-after-envelope]`)
   - Recreates `sharedAudioContext` if it enters `state === 'closed'` (e.g., after OS sleep or audio-device switch) instead of failing silently until reload.
   - Defers oscillator scheduling until `ctx.resume()` resolves whenever a real browser context stays `'suspended'`, preventing the very first tap or Settings switch flip from dropping or clipping while preserving zero-latency synchronous scheduling when already `'running'`.
   - Raised the exponential gain ramp floor to `0.001` (`UI_SOUND_GAIN_FLOOR`, `-60 dB`) and oscillator stop padding to `0.012s` (`UI_SOUND_STOP_PADDING_SEC`, `>= 10ms` post-envelope) to eliminate stop-transient clicks.
   - Extended `classifyInteractiveAudioTarget()` to map `aria-pressed="false"|"true"` toggle buttons (Favorite heart, Quick Look rating stars, Grid/List toggles) and `role="checkbox"` controls to directional `toggleOn` (ascending) / `toggleOff` (descending) tones.
2. **Fixed Web Audio node leaks & natural exponential fades in `src/components/RecapFilmStage.tsx`** (`ui-sound-design` `[node-cleanup]`, `[exponential-over-linear]`)
   - Wired `source.onended` (plus non-running/catch fallback) to disconnect `AudioBufferSourceNode` and `GainNode` after scene crossfades so chapter playback never leaks audio graph nodes.
   - Upgraded `0.42s` fade-in and `0.25–0.32s` fade-out ramps from linear to natural `exponentialRampToValueAtTime` targeting `0.001`.
3. **Silenced UI clicks over active media playback & eliminated Settings switch double-fire** (`ui-sound-design` + `apple-design`)
   - Added `data-no-ui-sound="true"` to the root containers of `src/components/AnimeCinemaPlayer.tsx` and `src/components/RecapFilmStage.tsx` so play/pause, seek, chapter, and subtitle controls never emit UI beeps over anime or film soundtracks.
   - Added optional `uiSound` prop to `MacSwitch` in `src/components/SystemSettingsDialog.tsx` (`uiSound="none"` on `settings-sound-effects-switch`) and explicitly played `toggleOn` / `toggleOff` in `onChange` for clean directional confirmation without capture-phase double-firing.
   - Added regression tests in `src/lib/ui-sound.test.ts` covering `aria-pressed`/`checkbox`/`data-ui-sound="none"`, `audio-rules.md` gain floor & `>= 10ms` stop padding, closed-context guard, and async `resume()` deferral.

### Verification
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **383/383 passed, 0 failed**.
- Typecheck (`npm run lint` / `tsc --noEmit`): **0 errors**.
- Production build (`compile_applet` / `npm run build`): **succeeded**.
- Headless Chromium QA (`1440×900`):
  - Settings → Appearance (`settings-sound-effects-switch`): verified `data-ui-sound="none"`, toggled ON (`aria-checked="true"`), exercised favorite `aria-pressed` toggle ON/OFF, toggled back OFF (`aria-checked="false"`).
  - Cinema Player (`/?cinemaPreview=1`): verified `[data-testid="anime-cinema-player"]` exposes `data-no-ui-sound="true"` and zero horizontal overflow.
  - Console across all checks: **0 errors, 0 warnings**.

### Intentionally skipped
- Re-introducing white-noise percussive clicks: `src/lib/ui-sound.ts` intentionally uses clean, rounded low-passed sine/triangle micro-tones (zero static); respected prior product direction without churn.
- Adding always-on desktop sound effects: kept OFF by default on desktop and ON by default on mobile/TV per existing `AGENTS.md` calm-desktop design intent.

### Next recommended track
- **Track E — Architecture & Simplification** (`composition-patterns`, `code-simplifier`, `code-review`):
  1. Decompose oversized monoliths — especially `src/App.tsx` (~4,200 lines) and `src/components/AnimeCinemaPlayer.tsx` (~6,300 lines) — by extracting cohesive, well-typed feature hooks/subcomponents without changing behavior.
  2. Audit `src/lib/i18n.ts` (~920 KB entry contribution) for lazy locale loading or clean dictionary splitting so non-active locales don't bloat cold boot.
  3. Review duplicated helper logic or prop-drilling chains across library filters/modals (`composition-patterns`) for high-leverage simplification.

## 2026-12-21 — Track E: Architecture & Simplification (`composition-patterns`, `code-simplifier`, `code-review`)

### Why this track was chosen
Queued directly after Track D (and flagged in Track B). `src/lib/i18n.ts` was a 3,367-line monolithic file bundling all 3 locales eagerly into the initial entry chunk, while `src/App.tsx` (4,209 lines) mixed a 130-line monolithic keyboard-shortcut `useEffect` (with an incomplete modal-blocking guard that allowed single-key shortcuts to leak behind 9 overlays) with repeated inline JSX IIFEs for Cinema Preview and Quick Drive context.

### Changes made
1. **Lazy locale splitting for `i18n` (`src/lib/i18n.ts`, `src/lib/locales/{en,ja,pt-BR}.ts`, `src/hooks/useI18n.tsx`)** (`code-simplifier` + `performance`)
   - Split monolithic `src/lib/i18n.ts` (`3,367 → 972` lines) into `src/lib/locales/en.ts` (eager default, 831 lines), `src/lib/locales/ja.ts` (lazy, 831 lines), and `src/lib/locales/pt-BR.ts` (lazy, 831 lines).
   - Added `loadLocaleDictionary`, `getLoadedLocaleDictionary`, and `isLocaleDictionaryLoaded` with in-flight promise deduplication and cache, plus lightweight synchronous `LOCALE_GENRES` lookup so `translateGenre(genre, locale)` stays synchronous without pulling inactive locales into the initial bundle.
   - Updated `I18nProvider` in `src/hooks/useI18n.tsx` to load non-English dictionaries asynchronously with stale-request cancellation on rapid locale switching.
   - Verified production build output: Vite emits separate lazy chunks `ja-*.js` (`37 KB`) and `pt-BR-*.js` (`33 KB`) with **neither preloaded in `dist/index.html`**.
   - Updated `src/lib/i18n.test.ts` to cover lazy loading, caching, and recursive key parity across all 3 locales.
2. **Extracted global keyboard shortcut dispatcher & fixed modal leakage (`src/lib/global-shortcuts.ts`, `src/hooks/useGlobalShortcuts.ts`, `src/App.tsx`)** (`composition-patterns` + `code-review`)
   - Extracted pure `resolveGlobalShortcutAction` (`src/lib/global-shortcuts.ts`) + unit tests (`src/lib/global-shortcuts.test.ts`) + ref-backed `useGlobalShortcuts` hook (`src/hooks/useGlobalShortcuts.ts`), replacing the 130-line `useEffect` in `src/App.tsx`.
   - Centralized `hasBlockingOverlay` across all 17 modals/overlays, fixing a real bug where `/`, `1`, `2`, `n`, and `?` leaked behind `onboardingOpen`, `visualStudioOpen`, `quickSyncOpen`, `aiCuratorOpen`, `cinemaPreviewOpen`, `quickDriveTarget`, `pickerCollectionId`, `deleteTarget`, and `updater.dialogOpen`, and preventing `Ctrl+K` from opening Spotlight behind Cinema Player.
3. **Extracted `CinemaPreviewOverlay` & memoized `quickDriveContext` (`src/components/CinemaPreviewOverlay.tsx`, `src/App.tsx`)** (`composition-patterns` + `code-simplifier`)
   - Extracted `CinemaPreviewOverlay` from a 55-line inline IIFE in `src/App.tsx` (removing unused `CinemaEpisodeItem` import).
   - Replaced 3 repeated inline IIFEs calling `extractMalIdFromExternalId` on every render with a single memoized `quickDriveContext`, reducing `src/App.tsx` from `4,209 → 4,104` lines.

### Verification
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **386/386 passed, 0 failed**.
- Typecheck (`npm run lint` / `tsc --noEmit`): **0 errors**.
- Production build (`compile_applet` / `npm run build`): **succeeded** (`ja-*.js` 37 KB & `pt-BR-*.js` 33 KB lazy-split, not preloaded in `dist/index.html`).
- Headless Chromium QA (`1440×900`):
  - Live lazy locale switching: `en-US` (`"All Games"`) → `pt-BR` (`"Todos os jogos"`, `overflowX: false`) → `ja-JP` (`"すべてのゲーム"`) → `en-US` (`"All Games"`).
  - Global shortcuts on library: `2` (`"All Anime"`), `1` (`"All Games"`), `Ctrl+K` (Spotlight opens & `Escape` closes).
  - Cinema Preview (`/?autostart=1&cinemaPreview=1`): `[data-testid="anime-cinema-player"]` renders cleanly (`overflowX: false`), `n` and `Ctrl+K` are blocked from opening library modals behind the player while `?` routes cleanly to the player's own Keyboard Shortcuts overlay.
  - Console across all checks: **0 errors, 0 warnings**.

### Intentionally skipped
- Splitting `src/components/AnimeCinemaPlayer.tsx` (~6,300 lines) in the same pass — deferred to keep the diff focused, reviewable, and low-risk without destabilizing playback/subtitle/seek pipelines.
- Rewriting `App.tsx` state into a global context/store — unnecessary abstraction churn while current hook extraction keeps behavior clean and predictable.

### Next recommended track
- **Track F — Practical Security & Resilience** (`security-review`, `best-practices`, plus `CLIENT-SIDE.md` / `RESOURCE-EXHAUSTION-AND-AVAILABILITY.md` where relevant):
  1. Audit server proxy routes (`server/driveStreamRoutes.ts`, `server/mediaProxyRoutes.ts`, `server/subtitleTranslateRoutes.ts`, `server/animeSkipRoutes.ts`) for SSRF/allowlist gaps, unbounded response/body sizes, and upstream failure caching (including the Track A note on 45-minute negative caching of transient `status === 0` / `5xx` AnimeSkip outages).
  2. Audit client-side URL/file/import sanitization (`ImportExportDialog`, custom cover/backdrop URLs, ASS/SRT subtitle rendering, `localStorage` quota/corrupt-JSON recovery) against `CLIENT-SIDE.md`.
  3. Audit Express security headers, CORS/origin checks, and rate-limiter coverage across all `/api/*` endpoints.

## 2026-12-21 — Track F: Practical Security & Resilience (`security-review`, `best-practices`, `RESOURCE-EXHAUSTION-AND-AVAILABILITY`)

### Why this track was chosen
Queued directly after Track E to complete a full 6-track rotation (A → F). Auditing server proxy/OAuth routes and client import/export pipelines surfaced four concrete availability and data-safety gaps: 45-minute cache poisoning on transient AniSkip outages, unbounded in-memory buffering for chunked media-proxy responses, missing CHIPS `Partitioned` / `Cache-Control: no-store` policies on MAL OAuth endpoints, unneutralized spreadsheet formula prefixes on CSV export, and embedded-credential acceptance in `isSafeCoverUrl`.

### Changes made
1. **AniSkip transient outage cache resilience (`server/animeSkipRoutes.ts`, `server/auditHardening.test.ts`)** (`best-practices` + `RESOURCE-EXHAUSTION-AND-AVAILABILITY`)
   - Exported `isAniSkipConfirmedStatus` (`2xx` or `404`) and `shouldCacheAniSkipResult` and updated `queryAniSkip` to preserve upstream confirmation state.
   - `GET /api/anime/skip-times` now caches misses only when AniSkip confirms `2xx`/`404`, and emits `Cache-Control: no-store` on transient timeouts (`0`), `429`, or `5xx` responses so Skip Intro/Outro recovers immediately on retry instead of staying poisoned for 45 minutes.
2. **Streaming byte cap on Recap media proxy & CHIPS OAuth cookie hardening (`server/recapMedia.ts`, `server/malAuthRoutes.ts`, `server/recapMedia.test.ts`, `server/auditHardening.test.ts`)** (`security-review` + `RESOURCE-EXHAUSTION-AND-AVAILABILITY`)
   - Added `readResponseBufferWithLimit(response, MAX_RECAP_MEDIA_BYTES)` to stream upstream responses chunk-by-chunk via `ReadableStream` and cancel immediately if accumulated bytes exceed `12 MB`, preventing memory exhaustion from chunked or misdeclared payloads.
   - Added `buildMalCookieOptions(isHttps, cookiePath)` enabling `partitioned: true` (CHIPS) alongside `httpOnly`, `secure`, and `sameSite: 'none'` on HTTPS deployments so MAL OAuth cookies work inside embedded preview iframes, and added `Cache-Control: no-store` to `/api/auth/mal/status`, `/api/auth/mal/url`, and `/auth/mal/callback`.
3. **CSV export formula neutralization, import size bound & strict cover URL validation (`src/lib/import-export.ts`, `src/lib/games-logic.ts`, `server/imdbImport.ts`, `src/lib/import-export.test.ts`, `server/imdbImport.test.ts`)** (`security-review` + `best-practices`)
   - Added `sanitizeCsvFormulaCell()` inside `escapeCsvCell()` so exported cells starting with `=`, `+`, `-`, `@`, `\t`, or `\r` are safely neutralized as plain text in Excel/Sheets, and capped `parseImportFileContent` input size at `10 MB` (`MAX_IMPORT_TEXT_CHARS`).
   - Hardened `isSafeCoverUrl()` (and wired it into `optimizeImdbPosterUrl`) to reject embedded URL credentials (`user:pass@`), control characters, path traversal (`..` / `\`), and oversized strings (`> 2048` chars).

### Verification
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **390/390 passed, 0 failed**.
- Typecheck (`npm run lint` / `tsc --noEmit`): **0 errors**.
- Production build (`compile_applet` / `npm run build`): **succeeded**.
- Live HTTP probes on restarted server:
  - `GET /api/auth/mal/status` → `200 OK` with `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy`.
  - `GET /api/recap/media-proxy?url=http://169.254.169.254/latest/meta-data/` → `HTTP 400`.
  - `GET /api/anime/skip-times?episode=0` → `HTTP 400`.
- Headless Chromium QA (`1440×900`): Library (`All Games`, `overflowX: false`), Spotlight (`Ctrl+K` / `Escape`), Settings modal, and Cinema Player (`/?autostart=1&cinemaPreview=1`, `overflowX: false`) all verified with **0 console errors, 0 warnings**.

### Intentionally skipped
- Adding a strict enforcement CSP with `frame-ancestors 'none'` on HTML responses: intentionally omitted so REPLAY remains embeddable inside preview iframes and compatible with Google Drive/Firebase dynamic origins (while `/api/recap/media-proxy` keeps `Content-Security-Policy: default-src 'none'; sandbox`).
- Full multi-stage supply-chain / entry-point-analyzer ceremony (explicitly excluded for focused incremental passes).

### Next recommended track
- Full 6-track rotation (A → F) completed. For the next cycle, rotate back to **Track A — Reliability & Edge Cases** (or **Track E** focused on `AnimeCinemaPlayer.tsx`):
  1. Decompose `src/components/AnimeCinemaPlayer.tsx` (~6,300 lines) by extracting cohesive playback/seek/subtitle hooks so future player changes are isolated and unit-testable.
  2. Audit `useAnimeMetadataEnrichment` & Drive thumbnail/subtitle request cancellation during rapid episode switching (`Track A` / `Track B`).
  3. Add end-to-end keyboard navigation regression coverage for mobile/narrow desktop breakpoints (`1024×768`) and TV 10-foot mode (`Track C`).

## 2026-12-22 — Subtitle Translation Context & Cinema Player Extraction (`systematic-debugging`, `composition-patterns`, `code-simplifier`)

### Why this pass was executed
User reported a real subtitle localization bug in *Bakemonogatari Ep. 3* (`4:56`): elliptical echo question `"Get along?"` was mistranslated as `"Vocês se dão bem"` instead of `"Se dar bem?"`. Root-cause analysis revealed four compounding issues: (1) Free Neural MT (`translateClustersWithFreeNeuralMt`) ignored `previousContext` and prefixed every cue with `QZIDnZQ` + `\n\n`, severing cross-sentence transformer attention; (2) Tier 0 server TM and client v3 localStorage cache keyed short ambiguous cues without preceding dialogue context or translation mode (`smart` vs `fast`); (3) the Gemini prompt lacked explicit anime echo-question rules and look-ahead `nextContext` / source-language `previousContextSource`; and (4) SDK v3 `API_KEY_INVALID` errors lived in `err.body`, bypassing the Gemini cooldown check.

### Changes made
1. **Discourse-preserving contextual Neural MT & mode/context-scoped TM (`server/subtitleTranslateRoutes.ts`)**
   - Added `packClustersForContextualLineBatch` & `parseContextualLineBatchTranslation`: frames chunks with up to 2 preceding source lines (`previousContextSource`) and 1 look-ahead line (`nextContext`) cleanly separated by `\n` (no `QZID` prefixes blocking cross-line attention), strictly requiring 1-to-1 line alignment and falling back deterministically to `QZIDnZQ` delimiter packing on any drift.
   - Added `buildSubtitleTmKey` scoping Tier 0 TM by `mode` (`smart` vs `fast`) and by immediate preceding source line for short context-sensitive cues (`isContextSensitiveSubtitleCue`), eliminating cross-mode and cross-scene cache poisoning.
   - Upgraded `buildGeminiSubtitleTranslationPrompt` (`gemini-helium`, `store: false`) with `previousContextSource`, `nextContext`, and explicit PT-BR anime echo-question localization rules (`"Get along?"` → `"Se dar bem?"`), plus `extractGeminiErrorText` inspecting `err.body` for clean cooldown on invalid key / 429.
2. **Scene-scoped batching, look-ahead context & v4 contextual cache (`src/lib/subtitle-translator.ts`)**
   - Added `isContextSensitiveSubtitleCue`, `getImmediatePreviousSourceText`, `buildContextualSourceCacheKey`, and `preserveQuestionPunctuation`.
   - Upgraded `selectNextTranslationBatch` to emit `previousContextSource` and `nextContext` while keeping short context-sensitive cues scene-scoped (no cross-scene deduplication collapse).
   - Bumped localStorage cache to `v4` (`replay:sub-translate:v4:`) keyed by contextual source keys so stale context-free translations refresh cleanly and identical short lines in different scenes never overwrite each other.
3. **Extracted `useCinemaSubtitleTranslation` hook (`src/hooks/useCinemaSubtitleTranslation.ts`, `src/components/AnimeCinemaPlayer.tsx`)**
   - Extracted ~460 lines of subtitle translation state, glossary/equivalence memos, v4 cache hydration/persistence, and resilient background worker loop out of `AnimeCinemaPlayer.tsx` (`6,299 → ~5,840` lines), forwarding `previousContextSource`, `nextContext`, and `{ sourceCode, targetLang }` options.
   - Added 7 targeted regression tests in `src/lib/subtitle-translator.test.ts` and `server/subtitleTranslateRoutes.test.ts`.

### Verification
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **397/397 passed, 0 failed**.
- Typecheck (`npm run lint` / `tsc --noEmit`): **0 errors**.
- Production build (`compile_applet` / `npm run build`): **succeeded**.
- Live API verification (`POST /api/subtitles/translate` with *Bakemonogatari* dialogue `previousContextSource: ["I hope we can get along."]` + cue `"Get along?"`):
  - Before: `"Vocês se dão bem?"`
  - After: **`"Se dar bem?"`** (both `'smart'` fallback and `'fast'` contextual Neural MT!).
- Headless Chromium QA (`1440×900`): Library (`All Games`, `overflowX: false`) and Cinema Player (`/?autostart=1&cinemaPreview=1`, subtitle overlay + translation toggle, `overflowX: false`) passed with **0 console errors, 0 warnings**.

## 2026-12-22 — Track A: Reliability & Edge Cases (`find-bugs`, `sharp-edges`, `systematic-debugging`)

### Why this track was chosen
All 6 tracks (A–F) had completed a full rotation, making Track A the oldest unvisited track (`2026-12-21`). Auditing stateful multi-profile hooks (`useLivePlaySession`, `useQuickSync`, `useLibrary`) revealed 3 concrete silent data-loss, cross-profile contamination, and concurrency bugs.

### Changes made
1. **Profile-scoped Live Play Session & double-finish / failure protection (`src/lib/session-timer.ts`, `src/hooks/useLivePlaySession.ts`, `src/lib/session-timer.test.ts`)** (`find-bugs` + `sharp-edges`)
   - Added `isLiveSessionForProfile` and `resolveLiveSessionTarget` pure helpers.
   - Scoped `useLivePlaySession`'s exposed `liveSession`, pause/resume, and discard actions to `activeProfileId` so switching to Profile B hides Profile A's active session without discarding it (and prevents overwriting an unrelated game with a colliding numeric `id` on Profile B).
   - Added an in-flight `finishingRef` guard preventing duplicate diary logs / doubled `hoursPlayed` on rapid double-clicks, plus explicit missing-game and `try/catch` error handling so failed `updateGame` calls never silently discard the tracked session or show a false success toast.
2. **Quick Sync cross-profile isolation, silent+manual concurrency mutex & fresh snapshot (`src/lib/library-features.ts`, `src/hooks/useQuickSync.ts`, `src/lib/library-features.test.ts`)** (`find-bugs` + `systematic-debugging` + `sharp-edges`)
   - Added `resolveQuickSyncUsernameForProfile` and `shouldCommitQuickSyncResult` pure helpers.
   - Reset `quickSyncUsername` and `quickSyncError` whenever `activeProfileId` or `activeProfileMalUsername` changes, stopping Profile A's MAL handle from bleeding into Profile B when Profile B has no MAL username.
   - Added a shared `syncInFlightRef` mutex across both silent OAuth auto-pull and manual syncs, captured `requestProfileId` before every `await` to abort stale post-switch writes, and switched `handleRunQuickSync` from stale closure `games` to `gamesRef.current`.
3. **Cross-profile async cloud commit guard & collision-free offline `tempId`s (`src/lib/pg-offline-queue.ts`, `src/hooks/useLibrary.ts`, `src/lib/pg-offline-queue.test.ts`)** (`find-bugs` + `sharp-edges`)
   - Added `allocateOfflineTempId` (guarantees strictly unique negative IDs even for rapid same-millisecond offline creates) and `isLibraryScopeCurrent`.
   - Guarded `addGame`, `updateGame`, `syncFavoriteStates`, `deleteGame`, and `importGames` via `commitCloudLibraryMutation` and `enqueueScopedMutation`: if the user switches profiles or signs out while a cloud request is in flight, the result updates only the originating scope's cache/queue instead of contaminating the newly active profile's in-memory state. Also switched `importGames` from stale closure `games` to `gamesRef.current`.

### Verification
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **402/402 passed, 0 failed** (+5 new regression tests).
- Typecheck (`npm run lint` / `tsc --noEmit`): **0 errors**.
- Production build (`compile_applet` / `npm run build`): **succeeded**.
- Headless Chromium QA (`1440×900`):
  - Library (`All Games`, `overflow: 0`), Spotlight (`Ctrl+K` / `Escape`), and Cinema Player (`/?autostart=1&cinemaPreview=1`, seek slider & subtitle cue visible, `overflow: 0`) all verified cleanly.
  - End-to-end profile isolation verified in browser: active Live Play Session on `Principal` (`barVisibleOnDefault: true`) cleanly hid on `Alt QA` (`barVisibleOnAlt: false`, `stillSaved: true`) and restored intact upon returning to `Principal`.
  - Console across all checks: **0 errors, 0 warnings**.

### Intentionally skipped
- `pg-offline-queue.ts` create/update coalescing: verified during audit that lines 68–83 already fold `update` patches into pending `create` entries cleanly — no churn needed.
- Refactoring `useLibrary.ts` into multiple files: kept changes strictly surgical to the async commit and `tempId` reliability bugs.

### Next recommended track
- **Track B — Performance & Web Vitals** (`core-web-vitals`, `performance`, `fix-layout-shift`, `react-best-practices`):
  1. Audit `useAnimeMetadataEnrichment` & Drive episode/thumbnail request batching and cancellation during rapid anime/episode switching.
  2. Measure live CLS and main-thread long tasks on dense libraries (`100+` titles) during filter/sort/sidebar collapse transitions (`fix-layout-shift`, `react-best-practices`).
  3. Inspect `App.tsx` hot-path memoization and cover image decoding/priority hints on above-the-fold cards (`core-web-vitals`).

## 2026-12-22 — Track B: Performance & Web Vitals (`core-web-vitals`, `performance`, `react-best-practices`)

### Why this track was chosen
Queued directly after Track A (`2026-12-22`). Live headless Chromium profiling at `1440×900` (including a dense 150-item library) plus source inspection uncovered three concrete bottlenecks: (1) LCP image priority inversion (Continue Shelf heroes had no `fetchPriority` or `width`/`height` while 6 grid covers—including below-the-fold row 2—competed with `fetchPriority="high"`), (2) unstable unsorted MAL ID keys, uncancelled fetches, missing in-flight dedup, and unthrottled `/api/mal/scores` POSTs in `useAnimeMetadataEnrichment`, and (3) unmemoized inline `buildHierarchicalTasteProfile` in `App.tsx` JSX combined with 16px-granular scroll state commits in `useVirtualLibraryWindow` and synchronous collection/filter switches (`455–939ms` click latency, `1097ms` scroll pass).

### Changes made
1. **Coordinated LCP image priority & explicit dimensions across Continue Shelves and Library Grid (`src/lib/image-cache.ts`, `src/components/ContinueShelf.tsx`, `src/components/ContinueWatchingCard.tsx`, `src/components/LibraryContinueShelves.tsx`, `src/components/GameCover.tsx`, `src/components/GameCard.tsx`, `src/App.tsx`, `src/lib/image-cache.test.ts`)** (`core-web-vitals` + `performance`)
   - Added pure `resolveLibraryImageHints({ surface, index, hasContinueShelf })` and three-tier `loadingMode?: 'priority' | 'eager' | 'lazy'` on `GameCover`.
   - Continue Shelf heroes `0–1` now receive exclusive `fetchPriority="high"` + explicit `width={640} height={360}`, cards `2–3` load eagerly, and offscreen cards `>= 4` load lazily.
   - Library Grid row 1 (`0–4`) loads eagerly without stealing `fetchPriority="high"` when a Continue Shelf is visible (promoting cards `0–1` to `fetchPriority="high"` automatically when the shelf is hidden/absent), and row 2+ (`>= 5`) defers lazily.
2. **Order-independent MAL keys, `AbortSignal`, in-flight batch dedup & username score TTL (`src/lib/anime-details-cache.ts`, `src/hooks/useAnimeMetadataEnrichment.ts`, `src/lib/anime-details-cache.test.ts`)** (`react-best-practices` `async-cheap-condition-before-await` / `client-swr-dedup` / `rerender-dependencies`)
   - Added pure `buildStableSortedMalIdsKey` (deduplicated, numerically sorted) and `mergeRecordIfChanged` (preserves previous object reference on no-op merges to avoid wasted React re-renders).
   - Added 30-minute per-username refresh TTL (`usernameScoresFetchedAt`) to `fetchMalScoresBatch` so cached libraries with a linked MAL handle short-circuit with zero redundant `/api/mal/scores` POSTs.
   - Added `AbortSignal` support and in-flight batch promise deduplication across `fetchAnimeBannersBatch`, `fetchMalScoresBatch`, and `fetchAnimeAiringBatch`, wired to real `AbortController` cleanups in `useAnimeMetadataEnrichment`.
3. **Scroll-window slice diffing, `curatorLabel` memoization & non-blocking collection/filter transitions (`src/lib/library-virtualizer.ts`, `src/hooks/useVirtualLibraryWindow.ts`, `src/App.tsx`, `src/lib/library-virtualizer.test.ts`)** (`core-web-vitals` INP + `react-best-practices` `rerender-transitions`)
   - Added `isSameVirtualWindowSlice` and updated `useVirtualLibraryWindow` to skip scroll/resize/ResizeObserver subscriptions below `VIRTUALIZATION_THRESHOLD` (28 items) and only commit React state when the mounted `[startIndex, endIndex]` or spacer geometry actually changes (~20x fewer scroll-triggered `App` re-renders).
   - Memoized `curatorLabel` (`buildHierarchicalTasteProfile` + `deriveCuratorIdentity`) via `useMemo` instead of recomputing across the entire library inline in `App.tsx` JSX on every render.
   - Wrapped `handleSelectCollection`, `handleSelectCustomCollection`, `handleSelectSmartList`, `handlePlatformFilterChange`, `handleGenreFilterChange`, and `handleSortByChange` in `useCallback` + `startTransition`.

### Verification
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **411/411 passed, 0 failed** (+9 new regression tests).
- Typecheck (`npm run lint` / `tsc --noEmit`): **0 errors**.
- Production build (`compile_applet` / `npm run build`): **succeeded**.
- Headless Chromium QA (`1440×900`):
  - **LCP image hints**: With Continue Shelf visible, shelf cards `0–1` carry `width="640" height="360" loading="eager" fetchPriority="high"`, grid row 1 (`0–4`) `loading="eager"` with `fetchPriority=null`, grid row 2 (`5+`) `loading="lazy"`; switching to `Favorites` (no shelf) automatically promotes top 2 grid cards to `fetchPriority="high"`.
  - **Dense 150-item library (`data-virtualized="true"`, `initialCls: 0`)**:
    - 30-step scroll (`0 → 1200px`): **`1097ms → 558ms`** (**-49.1%**).
    - Sidebar collection clicks: `Favorites` **`939ms → 195ms`** (**-79.2%**), `All Games` **`455ms → 186ms`** (**-59.1%**), `Completed` **`570ms → 196ms`** (**-65.6%**).
  - **Critical flows**: Library (`All Games`, Anime switch), Spotlight (`Ctrl+K` → search `"Elden"` → match `"Elden Ring"` → `Escape`), and Cinema Player (`/?autostart=1&cinemaPreview=1`, subtitle cue + seek slider + chapter controls) verified with **0 console errors, 0 warnings**.

### Intentionally skipped
- Wrapping `Sidebar.tsx` in `React.memo` (its inline callbacks in `App.tsx` would first need a broader callback extraction pass — better handled cleanly in Track E without unnecessary churn here).
- Splitting `AnimeCinemaPlayer.tsx` further (deferred to Track E — Architecture & Simplification).

### Next recommended track
- **Track C — UX, Craft & Accessibility** (`accessibility`, `impeccable`, `apple-design`, `web-design-guidelines`, `react-view-transitions`):
  1. Audit keyboard navigation, focus restoration, and narrow-desktop (`1024×768`) / mobile layout ergonomics across Library, Quick Look, System Settings, and TV 10-foot mode.
  2. Audit Anime Detail, Profile Hub, and Cinema Player popovers/drawers for WCAG 2.2 AA contrast, reduced-transparency fallbacks, and accessible names/roles on icon-only controls.
  3. Inspect `startTransition` pending/busy visual feedback or View Transitions polish when switching tabs/views on large collections (`react-view-transitions`, `impeccable`).

## 2026-12-22 — Track C: UX, Craft & Accessibility (`accessibility`, `apple-design`, `web-design-guidelines`)

### Why this track was chosen
Queued directly after Track B (`2026-12-22`). A live headless Chromium accessibility & craft audit across `1440×900` (Light & Dark), `1024×768`, `390×844`, Detail View, System Settings, Quick Look, and Cinema Player uncovered three real keyboard/AT barriers: (1) closing conditionally-mounted/lazy Radix dialogs (`SystemSettingsDialog`, `QuickLookDialog`) dropped keyboard focus to `<body>`, (2) fullscreen `CinemaPreviewOverlay` left the background Sidebar/Toolbar/Library DOM and skip-link exposed to screen readers (`aria-hidden`/`inert` only covered `profileHubOpen`), and (3) WCAG 2.5.8 target-size violations (`< 24px` height) on all `GameCard` title buttons (`174×18px`) plus Cinema Player's chapter (`82×20px`) and remaining-time (`43×22px`) controls, alongside a hardcoded Portuguese close label on `DialogContent`.

### Changes made
1. **Reliable modal focus restoration & localized dialog close label (`src/lib/a11y-focus.ts`, `src/lib/a11y-focus.test.ts`, `src/components/ui/dialog.tsx`)** (`accessibility` WCAG 2.4.3 / 2.1.1 + `apple-design` §16 Wayfinding)
   - Added pure helpers `isRestorableFocusTarget`, `shouldRestoreFocusOnDialogUnmount`, `restoreFocusTargetSafely`, and `getLocalizedDialogCloseLabel`.
   - Updated `DialogContent` to capture `document.activeElement` before mount and safely restore focus (with `preventScroll: true`) on unmount whenever focus fell to `document.body` or remained inside the closing dialog, fixing focus loss on all conditionally-rendered and `React.lazy` dialogs without ever stealing deliberate focus transitions.
   - Replaced hardcoded `aria-label="Fechar janela"` on `DialogContent`'s default close button with locale-aware `getLocalizedDialogCloseLabel(document.documentElement.lang)`.
2. **Fullscreen Cinema Player background isolation (`src/App.tsx`)** (`accessibility` WCAG 4.1.2 / 1.3.1 / 2.4.3)
   - Extended `aria-hidden` and `inert` on the main app shell `<motion.div>` (plus `aria-hidden` and `tabIndex={-1}` on the skip-to-content link) to cover `cinemaPreviewOpen` alongside `profileHubOpen`, preventing screen-reader virtual cursors and assistive tools from reaching background controls underneath the fullscreen player.
3. **WCAG 2.5.8 AA target sizes (`>= 24×24px`) & keyboard focus rings (`src/components/GameCard.tsx`, `src/components/AnimeCinemaPlayer.tsx`)** (`accessibility` WCAG 2.5.8 / 2.4.7 / 4.1.2 + `apple-design` §10)
   - Upgraded `GameCard` title buttons from `18px` to `min-h-[24px] -my-[3px]` (preserving pixel-identical editorial card rhythm while passing WCAG 2.5.8 AA).
   - Upgraded Cinema Player's `cinema-active-chapter-label` (`20px → 24px`) and remaining-time toggle button (`22px → 24px`) with crisp `:focus-visible` Apple Blue rings and a localized descriptive `aria-label` on the timecode toggle (`"Show total duration"` / `"Show remaining time"`).

### Verification
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **415/415 passed, 0 failed** (+4 new regression tests in `src/lib/a11y-focus.test.ts`).
- Typecheck (`npm run lint` / `tsc --noEmit`): **0 errors**.
- Production build (`compile_applet` / `npm run build`): **succeeded**.
- Headless Chromium QA (`1440×900` Light & Dark, `1024×768` Narrow, and `/?autostart=1&cinemaPreview=1`):
  - **Focus restoration:** closing System Settings (`Escape`) restores focus from `BODY` → `button[data-testid="sidebar-settings-button"]`; closing Quick Look (`Space` → `Escape`) restores focus from `BODY` → exact card button (`"Open details for Elden Ring"`).
  - **WCAG 2.5.8 & Accessible Names:** `lib-1440-light`, `lib-1024-light`, `quick-look`, and `cinema-1440` all report **`overflowX: false`, `unnamedCount: 0`, `tinyCount: 0`** (`chapterH: 24`, `timecodeInfo: { h: 24, aria: "Show total duration" }`).
  - **Background isolation:** Cinema Player reports `shellInertAndHidden: true`, `skipLinkHidden: true`.
  - **Critical flows:** Library, Spotlight (`Ctrl+K` → `"Elden"` → `"Elden Ring"` → `Escape`), Quick Look, Settings, and Cinema Player verified with **0 console errors, 0 warnings**.

### Intentionally skipped
- Adding synthetic `isPending` dim/spinner states on instant `< 200ms` collection switches: Track B already brought dense 150-item collection switches under 200ms, so adding transition spinners would create visual flicker rather than value (`apple-design` §16 Simplicity).
- Refactoring `GameDetailView` heading hierarchy or dual responsive `<h1>`: verified single visible `<h1>` at every breakpoint (`1440×900`, `1024×768`, `390×844`) — no churn needed.

### Next recommended track
- **Track D — Sound & Tactile Feedback** (`ui-sound-design`, `create-sound`) — or, if `ui-sound-design` has converged, **Track E — Architecture & Simplification** (`composition-patterns`, `code-simplifier`, `code-review`):
  1. Audit remaining Web Audio touchpoints (Trophy/Milestone unlock banner, Session Timer completion, Undo toast) against `ui-sound-design/tools/analyze-sound.mjs` and `audio-rules.md` to verify convergence or fix any audible clipping/click artifacts.
  2. Extract the remaining large cohesive modules from `src/components/AnimeCinemaPlayer.tsx` (~5,800 lines) — e.g. chapter/skip-intro state or keyboard shortcut handler — into focused, unit-testable hooks (`Track E`).
  3. Stabilize `Sidebar` callbacks in `src/App.tsx` and wrap `Sidebar` in `React.memo` to eliminate sidebar re-renders during scroll/search (`Track E`).

## 2026-12-22 — Track D Convergence Check → Track E: Architecture & Simplification (`composition-patterns`, `code-simplifier`, `code-review`)

### Why this track was chosen
Rotated to **Track D — Sound & Tactile Feedback** first and audited all remaining Web Audio call sites (`src/lib/ui-sound.ts`, `src/hooks/useAppleUiSound.ts`, `src/components/RecapFilmStage.tsx`, `src/components/AnimeCinemaPlayer.tsx:2698`, and `src/lib/recap-video-renderer.ts:643,4820`) against `ui-sound-design/references/audio-rules.md`. Every AudioContext is properly singleton-managed or closed in `finally`/`cleanup()`, ramps avoid zero targets, and media surfaces opt out via `data-no-ui-sound="true"`. With **Track D converged** (only a minor cosmetic linear fade in offline video export), pivoted once per the honest-stop rule to **Track E — Architecture & Simplification**.

### Changes made
1. **Extracted Cinema Player keyboard shortcuts & fixed OS-modifier hijacking (`src/lib/cinema-shortcuts.ts`, `src/lib/cinema-shortcuts.test.ts`, `src/hooks/useCinemaKeyboardShortcuts.ts`, `src/components/AnimeCinemaPlayer.tsx`)** (`composition-patterns` + `code-review` + `code-simplifier`)
   - Extracted the inline 286-line `keydown` `useEffect` (38 dependencies!) into pure `resolveCinemaShortcutAction` + `isCinemaShortcutEditableTarget` and ref-backed `useCinemaKeyboardShortcuts`, attaching a single stable capture-phase `window` listener while `open` (zero listener thrash during playback/OSD updates).
   - Fixed a real desktop bug where Cinema Player single-key shortcuts (`c`, `f`, `m`, `h`, `p`, `t`, `n`, `k`, etc.) did not check `metaKey || ctrlKey || altKey`—previously hijacking OS/browser combos like `Ctrl+C`, `Cmd+F`, `Cmd+T`, `Cmd+H`, `Cmd+M`, and `Ctrl+P`—and expanded editable-target detection beyond `HTMLInputElement` to cover `HTMLTextAreaElement`, `HTMLSelectElement`, and `contentEditable`.
   - Added 5 unit test suites in `src/lib/cinema-shortcuts.test.ts`.
2. **Extracted `useCinemaChapters` hook (`src/hooks/useCinemaChapters.ts`, `src/components/AnimeCinemaPlayer.tsx`)** (`composition-patterns` + `code-simplifier`)
   - Moved chapter state (`customChapterMarks`, `aniSkipSegments`, `dismissedSkipChapterIds`), all 6 derived chapter/skippable memos, AniSkip v2 `AbortController` fetch, per-episode reset, and chapter/bookmark/skip/dismiss handlers into a cohesive `useCinemaChapters` hook, trimming `AnimeCinemaPlayer.tsx` from `5,805 → 5,518` lines (`-287` lines).
3. **Eliminated dead `Sidebar` props, stabilized callbacks in `App.tsx`, and memoized `Sidebar` (`src/components/Sidebar.tsx`, `src/App.tsx`)** (`code-simplifier` + `code-review`)
   - Removed 3 unused dead props (`theme`, `onToggleTheme`, `onOpenImportExport`) from `SidebarProps`, replaced inline arrow closures and plain handlers in `App.tsx` with stable `useCallback` hooks, and wrapped the 1,046-line `Sidebar` in `React.memo` so search typing, virtualized scrolling, and modal/toast toggles skip redundant sidebar re-renders.

### Verification
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **420/420 passed, 0 failed** (+5 new regression tests in `src/lib/cinema-shortcuts.test.ts`).
- Typecheck (`npm run lint` / `tsc --noEmit`): **0 errors**.
- Production build (`compile_applet` / `npm run build`): **succeeded**.
- Headless Chromium QA (`1440×900` Light & Dark, `1024×768` Narrow, and `/?autostart=1&cinemaPreview=1`):
  - **Library & memoized Sidebar:** `All Games` → `Favorites` → `All Games`, `Anime` ↔ `Games`, live search (`"Elden"`), Spotlight (`Ctrl+K` → `"Elden"` → `Escape`), Light & Dark `1440×900`, and Narrow `1024×768` all rendered cleanly (`overflowX: false`).
  - **Cinema Player shortcuts & chapters:** `?` → `Escape` dismissed only the shortcuts sheet (`playerOpenAfterEsc: true`), `g` opened the live AniSkip v2 Chapters popover (`chaptersExpanded: "true"`, 4 chapters) → `Escape` closed only Chapters (`chaptersAfterEsc: "false"`), and `Ctrl+C` preserved active subtitles (`ctrlCPreservedSubtitles: true`) without hijacking copy.
  - **Console across all runs:** **0 errors, 0 warnings**.

### Intentionally skipped
- Switching `recap-video-renderer.ts` offline video-export scene crossfade (`0.6s`) from linear to exponential ramp: low-impact cosmetic nitpick in Track D; left untouched to avoid churn.
- Splitting `AnimeCinemaPlayer.tsx` video/HLS streaming state machine in the same pass: deferred to keep this diff tightly scoped and regression-safe.

### Next recommended track
- **Track F — Practical Security & Resilience** (`security-review`, `best-practices`, `CLIENT-SIDE.md`, `RESOURCE-EXHAUSTION-AND-AVAILABILITY.md`):
  1. Audit `/api/*` endpoints (`driveStreamRoutes`, `subtitleTranslateRoutes`, `malAuthRoutes`, `aiCuratorRoutes`) for consistent rate-limiting, payload size caps, and error-message redaction.
  2. Audit client-side `localStorage` persistence & custom image/backdrop URL/file import boundaries (`CLIENT-SIDE.md`) for quota exhaustion and malformed payload recovery.
  3. Audit `AnimeCinemaPlayer` subtitle parsing/rendering (ASS/SRT/VTT) and external `.srt`/`.ass` file upload size limits against resource exhaustion.

## 2026-12-22 — Track F: Practical Security & Resilience (`security-review`, `best-practices`, `CLIENT-SIDE`, `RESOURCE-EXHAUSTION-AND-AVAILABILITY`)

### Why this track was chosen
Queued directly after Track E to complete the second full A → F rotation. Auditing client file/URL boundaries and backend AI/streaming routes surfaced three concrete security & availability gaps: (1) external subtitle uploads in `AnimeCinemaPlayer` called `file.text()` with no size/extension bounds and `parseSubtitlesToCues` had no input/cue cap; (2) `isSafeMediaDataOrHttpUrl` and all 3 duplicated image upload helpers accepted active `image/svg+xml` files/data URLs plus credentialed or CSS-quote-breaking URLs interpolated into `backgroundImage: url("...")`; and (3) `extractCuratorClientKey` in `server/geminiAi.ts` trusted raw client-controlled `X-Forwarded-For` over Express's `req.ip`, while `POST /api/recommendations/query` forwarded unsanitized `tasteProfile` fields straight into the prompt payload.

### Changes made
1. **External subtitle upload validation & parser resource caps (`src/lib/subtitles.ts`, `src/components/AnimeCinemaPlayer.tsx`, `src/lib/subtitles.test.ts`)** (`security-review` + `RESOURCE-EXHAUSTION-AND-AVAILABILITY`)
   - Exported `MAX_SUBTITLE_FILE_BYTES` (`4 MB`), `MAX_SUBTITLE_TEXT_CHARS` (`4M`), `MAX_SUBTITLE_CUES` (`12,000`), `SUPPORTED_SUBTITLE_EXTENSIONS`, and pure `validateExternalSubtitleFile`.
   - Enforced text-length clamping and cue-count caps inside both `parseAssToCues` and `parseSubtitlesToCues` so oversized/corrupted subtitle payloads cannot freeze or exhaust browser memory.
   - Wired `validateExternalSubtitleFile` + parsed-cue verification into `handleSubtitleFileSelected` before `file.text()`, replacing silent failures with clean localized transient feedback (`pt-BR`, `en`, `ja`).
2. **Raster-only image uploads, strict media URL validation & safe CSS background URLs (`src/lib/profiles.ts`, `src/components/ProfileEditorSheet.tsx`, `src/components/ProfileVisualStudioDialog.tsx`, `src/components/MediaWallpaperGalleryDialog.tsx`, `src/components/ProfileView.tsx`, `src/lib/platform-features.test.ts`)** (`security-review` + `CLIENT-SIDE` + `code-simplifier`)
   - Hardened `isSafeMediaDataOrHttpUrl` to allow only base64 raster `data:image/{png,jpeg,jpg,webp,gif,avif}` payloads (blocking `data:image/svg+xml` active content) and clean `http/https` URLs (`<= 2048` chars, rejecting embedded credentials, control chars, and CSS `url("...")` quote/backslash breakouts).
   - Centralized `ALLOWED_RASTER_IMAGE_MIME_TYPES`, `RASTER_IMAGE_FILE_ACCEPT`, `isAllowedRasterImageMimeType`, `readRasterImageFileAsDataUrl`, and `toSafeCssBackgroundImageUrl` in `src/lib/profiles.ts`, eliminating 3 duplicated `readImage*AsDataUrl` functions and all raw `` `url("${wallpaperUrl}")` `` interpolations across Profile and Wallpaper views.
3. **Non-spoofable Curator session key & bounded `tasteProfile` input sanitization (`server/geminiAi.ts`, `server/auditHardening.test.ts`)** (`security-review` + `best-practices` + `RESOURCE-EXHAUSTION-AND-AVAILABILITY`)
   - Updated `extractCuratorClientKey` to rely on Express's `trust proxy`-validated `req.ip` instead of raw client-spoofable `x-forwarded-for` headers.
   - Added `sanitizeIncomingTasteProfile` (enforcing array caps, string length bounds, numeric clamping, and the `TASTE_VIBE_IDS` allowlist) and a clean HTTP `400` non-object `req.body` guard on `POST /api/recommendations/query`.

### Verification
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **424/424 passed, 0 failed** (+4 new test blocks covering subtitle validation/caps, raster-only/SVG/URL hardening, non-spoofable Curator key, and `tasteProfile` bounds).
- Typecheck (`npm run lint` / `tsc --noEmit`): **0 errors**.
- Production build (`compile_applet` / `npm run build`): **succeeded**.
- Live HTTP probe: `POST /api/recommendations/query` with non-object array body `[]` → `HTTP 400` `{"error":"Corpo da requisição inválido."}`.
- Headless Chromium QA (`1440×900` Light & Dark, `1024×768` Narrow, Profile Visual Studio, and Cinema Player `/?autostart=1&cinemaPreview=1`):
  - **Library & Spotlight:** Light/Dark `1440×900` & Narrow `1024×768` rendered cleanly (`overflowX: false`), `Ctrl+K` / `Escape` verified.
  - **Profile Visual Studio:** confirmed raster-only `accept="image/png,image/jpeg,image/webp,image/gif,image/avif"`, live rejection of `.svg` (`image/svg+xml`) upload with visible guidance, and live rejection of credentialed custom URL `https://user:secret@example.com/bg.jpg`.
  - **Cinema Player:** live rejection of unsupported `.mkv` subtitle upload (`invalidSubFeedback: true`) followed by successful `.srt` upload (`validSubLoaded: true`, rendering `"Se dar bem?"` cleanly).
  - **Console across all runs:** **0 errors, 0 warnings**.

### Intentionally skipped
- Adding `try/catch` around every `localStorage.getItem` in `useTheme.ts` / `google-drive.ts`: lower severity since `useTheme.ts` already guards `window` availability and `google-drive.ts` parses JSON safely inside `try/catch`; queued for a future reliability pass only if quota telemetry warrants it.
- Full multi-stage security/supply-chain audit ceremony (`entry-point-analyzer`, `supply-chain-risk-auditor`, `audit-context-building`) — explicitly out of scope for incremental passes.

### Next recommended track
- Second full 6-track cycle (A → F) completed. Rotate back to **Track A — Reliability & Edge Cases** (`find-bugs`, `sharp-edges`, `systematic-debugging`):
  1. Audit `localStorage` quota recovery (`QuotaExceededError`) and corrupt-JSON resilience across Drive folder links, subtitle translation v4 cache, and custom media wallpapers.
  2. Audit `AnimeCinemaPlayer` rapid episode switching & Drive subtitle/probe cancellation races (`AbortController` / stale-request guards when jumping episodes mid-probe).
  3. Audit Firestore offline/reconnect write queue edge cases when switching profiles rapidly while offline mutations are pending.

## 2026-12-22 — Track A (Cycle 3): Reliability & Edge Cases (`find-bugs`, `sharp-edges`, `systematic-debugging`)

### Why this track was chosen
Second full A → F cycle had just completed, making Track A the highest-leverage next rotation. Auditing the PostgreSQL offline flush loop (`useLibrary.ts`), Cinema Player predictive prefetching (`AnimeCinemaPlayer.tsx`), and `localStorage` cache layers (`subtitle-translator.ts`, `wallpapers.ts`) uncovered three real silent bugs: cross-profile queue wiping and un-remapped `tempId`s during `flushPgQueue`, predictive next-episode prefetch self-aborting 250ms after launching on every `timeupdate` tick, and permanent `QuotaExceededError` lockout in subtitle/wallpaper caches.

### Changes made
1. **Scope-isolated offline queue flush, `tempId → serverId` remapping & post-switch retry (`src/lib/pg-offline-queue.ts`, `src/hooks/useLibrary.ts`, `src/lib/pg-offline-queue.test.ts`)** (`find-bugs` + `systematic-debugging`)
   - Updated `enqueuePgMutation` so `favorites-sync` patches targeting an unsynced negative `tempId` fold directly into the pending `create` mutation, and exported pure `remapPgTempIdInQueue(queue, tempId, serverId)` to rewrite queued `update`, `delete`, and `favorites-sync` references whenever an offline `create` receives its server ID.
   - Added `mutateScopedQueue` and `queueFlushTick` in `src/hooks/useLibrary.ts` and hardened `flushPgQueue` to capture `requestUid` / `requestProfileId` / `requestScopeKey`, isolate every `removePgMutation`, `markPgMutationRetry`, and `commitCloudLibraryMutation` strictly to the originating scope (fixing a bug where switching profiles mid-flush overwrote Profile B's queue and wiped Profile A's remaining offline mutations), remap `tempId → created.id` across both the active snapshot and stored queue, and trigger an immediate flush for the newly active profile if it has pending items.
2. **Fixed Cinema Player predictive next-episode prefetch 250ms self-abort (`src/lib/stream-resilience.ts`, `src/components/AnimeCinemaPlayer.tsx`, `src/lib/stream-resilience.test.ts`)** (`find-bugs` + `systematic-debugging`)
   - Exported pure `shouldTriggerNextEpisodePrefetch(...)` so the 80% next-episode prefetch `useEffect` in `AnimeCinemaPlayer.tsx` depends on a stable boolean gate (`shouldPrefetchNextEpisode`) instead of continuous `currentTime`—stopping `timeupdate` ticks from firing `controller.abort()` 250ms after launch and permanently locking out the prefetch via `prefetchedNextEpisodeIdRef`.
   - Reset `prefetchedNextEpisodeIdRef` on non-abort network errors so transient failures can retry cleanly.
3. **Self-healing `localStorage` `QuotaExceededError` eviction & corrupt-JSON tolerance (`src/lib/subtitle-translator.ts`, `src/lib/wallpapers.ts`, `src/lib/subtitle-translator.test.ts`, `src/lib/cache-and-wallpapers.test.ts`)** (`sharp-edges` + `find-bugs` + `code-simplifier`)
   - Added `readSubtitleCacheIndex` and `writeSubtitleCacheWithQuotaRecovery` in `src/lib/subtitle-translator.ts` so `saveCachedTranslatedCuesBySource` / `saveCachedTranslatedCues` safely heal corrupt non-array indexes and progressively evict oldest cached episodes on `QuotaExceededError` before retrying `setItem`.
   - Consolidated `saveCachedAnimeWallpapers` and `saveCachedGameWallpapers` in `src/lib/wallpapers.ts` into shared `saveApiWallpaperCache`, tolerating corrupt JSON and halving older entries on `QuotaExceededError` until the newest write succeeds.

### Verification
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **432/432 passed, 0 failed** (+5 new regression tests across `pg-offline-queue.test.ts`, `stream-resilience.test.ts`, `subtitle-translator.test.ts`, and `cache-and-wallpapers.test.ts`).
- Typecheck (`npm run lint` / `tsc --noEmit`): **0 errors**.
- Production build (`compile_applet` / `npm run build`): **succeeded**.
- Headless Chromium QA (`1440×900` Light & Dark, `1024×768` Narrow, and `/?autostart=1&cinemaPreview=1`):
  - **Corrupt `localStorage` resilience:** injected malformed `replay:sub-translate:index:v1` (`{"broken":true}`) and `replay:anime-wallpapers-api-cache:v3` (`null`), reloaded cleanly with zero runtime errors and zero overflow (`1440×900` Light/Dark and `1024×768`).
  - **Critical flows:** Library (`All Games`), Spotlight (`Ctrl+K` → `"Elden"` → `"Elden Ring"` → `Escape`), and Cinema Player (`/?autostart=1&cinemaPreview=1`, subtitle cue visible, Chapters popover `g` / `Escape`) verified with **0 console errors, 0 warnings**.

### Intentionally skipped
- Adding quota-eviction to tiny scalar preferences (`replay_theme_mode`, `replay_view_mode`, `replay_media_type`): already guarded in `try/catch` and negligible in byte size (`< 20 B`).
- Extracting the full Drive stream/HLS effect from `AnimeCinemaPlayer.tsx`: deferred to Track E (Architecture & Simplification) to keep this Track A diff strictly surgical.

### Next recommended track
- **Track B — Performance & Web Vitals** (`core-web-vitals`, `performance`, `fix-layout-shift`, `react-best-practices`):
  1. Audit the newly written native SVG/HTML `GenreHoursChart` and `PlatformPlaytimeChart` + `ProfileView` for re-render efficiency and CLS on tab/metric switches.
  2. Audit `index-*.js` (`616 KB` raw / `146 KB` gz) and `[INEFFECTIVE_DYNAMIC_IMPORT]` on `ProfileSwitcherModal.tsx` (reported during Vite build) to trim eager boot JS further.
  3. Profile Drive episode list / thumbnail / subtitle request waterfalls and `hls-loader` CDN warm-up timing (`performance`).

## 2026-12-22 — Track B (Cycle 3): Performance & Web Vitals (`performance`, `core-web-vitals`, `react-best-practices`)

### Why this track was chosen
Track A (Cycle 3) just completed, rotating next to **Track B — Performance & Web Vitals**. Production bundle analysis (`npm run build` + `dist/index.html` preload inspection) confirmed concrete, measurable boot-time and runtime bottlenecks: `ProfileAvatarBadge` living inside `ProfileSwitcherModal.tsx` (`117 KB` + `44 KB` `ProfileEditorSheet.tsx`) defeated `App.tsx`'s `lazyWithRetry`, triggering `[INEFFECTIVE_DYNAMIC_IMPORT]` and pulling `ProfileSwitcherModal`, `google-drive`, `wallpapers`, and `anime-details-cache` into the eager entry chunk (`1,820.39 KB` raw / `478.13 KB` gzip preloaded); `recommender-engine.ts` (`54 KB`) was eagerly bundled and recomputed on every Games library update only for an Anime-only sidebar label; HLS CDN loading in `AnimeCinemaPlayer.tsx` ran sequentially *after* `requestDriveStreamSession` / `probeDriveMediaInfo`; and the new native charts (`GenreHoursChart`, `PlatformPlaytimeChart`) lacked `React.memo`, O(1) hover lookup maps, and reduced-motion bar guards.

### Changes made
1. **Eliminated eager bundle leaks & fixed `[INEFFECTIVE_DYNAMIC_IMPORT]` (`src/components/ProfileAvatarBadge.tsx`, `src/components/ProfileSwitcherModal.tsx`, `src/components/Toolbar.tsx`, `src/components/ProfileView.tsx`, `src/components/ProfileVisualStudioDialog.tsx`, `src/components/SystemSettingsDialog.tsx`, `src/lib/curator-storage.ts`, `src/lib/recommender-engine.ts`, `src/hooks/useCloudWorkspaceSync.ts`, `src/lib/workspace-cloud-sync.ts`, `src/App.tsx`)** (`bundle-dynamic-imports` + `bundle-barrel-imports` + `performance`)
   - Extracted memoized `ProfileAvatarBadge` into its own standalone module so `ProfileSwitcherModal` (`95.90 KB` raw / `19.03 KB` gzip) plus `google-drive`, `wallpapers`, and `anime-details-cache` split cleanly out of initial boot.
   - Extracted lightweight curator persistence/sync primitives into `src/lib/curator-storage.ts` (re-exported by `recommender-engine.ts` for full backwards compatibility), switched `App.tsx` `curatorLabel` to lazy `import('@/src/lib/recommender-engine')` gated exclusively on `activeMediaType === 'anime'`, and lazy-loaded `CinemaPreviewOverlay` behind `cinemaPreviewOpen`.
   - **Measured before → after (`npm run build` / `dist/index.html` eager preloads):**
     - `index-*.js`: **`602.54 KB → 546.87 KB` raw (`-55.67 KB`)** / **`143.29 KB → 137.08 KB` gzip (`-6.21 KB`)**
     - Total eager preloaded payload: **`1,820.39 KB → 1,717.04 KB` raw (`-103.35 KB`)** / **`478.13 KB → 454.38 KB` gzip (`-23.75 KB`)**; eager preloaded chunks **`20 → 17`**; **0 `[INEFFECTIVE_DYNAMIC_IMPORT]` warnings**.
2. **Eliminated sequential HLS CDN + Drive stream session waterfall (`src/lib/hls-loader.ts`, `src/components/AnimeCinemaPlayer.tsx`, `src/lib/hls-loader.test.ts`)** (`async-parallel` + `performance`)
   - Exported pure `shouldPreloadHlsRuntime(...)` predicate and idempotent `preloadHlsConstructor()` sharing the singleton CDN load promise with `loadHlsConstructor()`.
   - Triggered `preloadHlsConstructor()` in parallel with `requestDriveStreamSession(...)` at episode open and during 80% predictive next-episode transcode prefetch, overlapping the jsDelivr/unpkg script download with Drive session creation & `ffprobe`.
3. **Hardened native SVG/HTML charts against unnecessary re-renders & O(n) hover scans (`src/components/GenreHoursChart.tsx`, `src/components/PlatformPlaytimeChart.tsx`)** (`rerender-memo` + `core-web-vitals`)
   - Wrapped `GenreHoursChart` and `PlatformPlaytimeChart` in `React.memo`, replaced linear `summary.items.find(...)` hover/focus scans with an O(1) `itemsByGenreKey` `Map`, memoized `toggleGenreSelection` and `reversedTicks`, and gated bar width CSS transitions on `!prefersReducedMotion`.

### Verification
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **433/433 passed, 0 failed** (+1 test suite covering all 6 branches of `shouldPreloadHlsRuntime` in `src/lib/hls-loader.test.ts`).
- Typecheck (`npm run lint` / `tsc --noEmit`): **0 errors**.
- Production build (`npm run build` + `compile_applet`): **succeeded**, **0 `[INEFFECTIVE_DYNAMIC_IMPORT]` warnings**, workspace size **`193 MB`** (`dist/` `5.3 MB`, `public/` `293 KB`).
- Headless Chromium QA (`1440×900` Light & Dark, `1024×768` Narrow, and `/?autostart=1&cinemaPreview=1`):
  - Library Light (`1440×900`): `CLS: 0`, `overflowX: false`, `domNodes: 756`.
  - Spotlight (`Ctrl+K` / `Escape`): opens and dismisses cleanly.
  - Anime tab lazy curator identity: resolves `"Oracle of Fantasy"` lazily via dynamic `recommender-engine` chunk with `0` errors.
  - Lazy `ProfileSwitcherModal`: opens via `account-menu-trigger` → `menu-switch-profile` and dismisses cleanly with `Escape`.
  - Profile View (`GenreHoursChart`): `Avg / game`, `Share` (Donut), and expandable breakdown row (`Elden Ring`, `Disco Elysium`) verified (`overflowProfile: false`).
  - Game Detail Dark (`1440×900` & `1024×768`): `PlatformPlaytimeChart` renders cleanly (`overflow1024: false`).
  - Cinema Player (`/?autostart=1&cinemaPreview=1`): lazy `CinemaPreviewOverlay` + `AnimeCinemaPlayer` verified.
  - Console: **0 errors, 0 warnings**.

### Intentionally skipped
- Splitting `App.tsx` (`4,200` lines) further into feature hooks/shells to bring `index-*.js` under `500 KB`: architectural decomposition belongs cleanly in Track E (`code-simplifier` / `composition-patterns`) rather than rushing invasive edits during a focused Track B pass.
- Replacing `transition-[width]` with `transform: scaleX()` on `GenreHoursChart` bars: scaling `scaleX` distorts the crisp `rounded-r-[7px]` bar caps on narrow bars; keeping `width` gated on `!prefersReducedMotion` preserves macOS Tahoe visual craft with `CLS: 0`.

### Next recommended track
- **Track C — UX, Craft & Accessibility** (`accessibility`, `impeccable`, `apple-design`, `web-design-guidelines`, `web-quality-audit`):
  1. Audit keyboard navigation, focus-visible rings, and ARIA semantics (`role="img"` containing interactive `<button>`/`role="button"` children!) inside the newly rewritten native `GenreHoursChart.tsx` and `PlatformPlaytimeChart.tsx` (note: ARIA `role="img"` can hide nested interactive buttons/bars from screen readers!).
  2. Audit contrast, hover/focus parity, and narrow-desktop (`1024×768`) polish across `ProfileView` (`GenreHoursChart` donut tooltip clipping near bottom edge / narrow widths) and `ProfileSwitcherModal`.
  3. Audit interactive `PlatformPlaytimeChart` bars (currently `tabIndex={0}` `<div>`s rather than semantic buttons or keyboard-focusable accessible summaries) and tooltips in both Light & Dark appearances.

## 2026-12-22 — Track C (Cycle 3): UX, Craft & Accessibility (`accessibility`, `apple-design`, `web-design-guidelines`)

### Why this track was chosen
Track B (Cycle 3) just completed, rotating next to **Track C — UX, Craft & Accessibility**. A live headless Chromium accessibility audit confirmed 3 high-impact WCAG defects affecting keyboard and screen-reader users:
1. `ProfileSwitcherModal` (`role="dialog"`, `aria-modal="true"`) lacked initial focus placement, had no `Tab`/`Shift+Tab` focus trap (`escapedModalOnTab: true`), lost focus during `AnimatePresence mode="wait"` transitions (`switcher ↔ preferences`), and dropped focus to `BODY` (or transient Radix `menu-switch-profile` items) on close while Radix `DropdownMenuContent`'s `onCloseAutoFocus` stole focus on open.
2. `GenreHoursChart` wrapped interactive `<button>` bars and `<path role="button">` donut slices inside `role="img"` (which hides all interactive descendants from assistive technology), used `focus:outline-none` on donut slices without a `:focus-visible` ring, lacked `aria-pressed` state, and had no `Escape` tooltip dismissal (`WCAG 1.4.13`).
3. `PlatformPlaytimeChart` wrapped 5 non-semantic `<div tabIndex={0}>` bars inside `role="img"` (`nonButtonFocusable: 5`, `buttonBars: 0`) with no toggleable keyboard inspection or `Escape` dismissal.

### Changes made
1. **WCAG Dialog Focus Management & Radix Handoff (`src/lib/focus-trap.ts`, `src/lib/focus-trap.test.ts`, `src/components/ProfileSwitcherModal.tsx`, `src/components/Toolbar.tsx`)** (`accessibility` + `web-design-guidelines`)
   - Added pure `resolveRestoreFocusTarget(previous, fallback)` (rejecting `BODY`, detached, hidden `0×0`, disabled, `inert`/`aria-hidden`, and transient Radix `menuitem`/`menu` elements) and `findVisibleElementBySelector(selector)` with full unit-test coverage in `src/lib/focus-trap.test.ts`.
   - Wired `modalContainerRef`, `trapFocusKeydown` on `Tab`, cancellable macrotask focus entry (immune to headless/reduced-motion `rAF` stalls), `AnimatePresence mode="wait" onExitComplete` focus transfer (`switcher ↔ preferences`), and deterministic close restoration back to the visible `account-menu-trigger`.
   - Added `onCloseAutoFocus` guard on `Toolbar.tsx`'s account `DropdownMenuContent` for modal-opening items so Radix no longer yanks focus away from newly opened modals.
2. **Accessible Native Genre Chart (`src/components/GenreHoursChart.tsx`)** (`accessibility` + `apple-design`)
   - Replaced `role="img"` with `role="group"` on interactive Bars and Donut containers so screen readers can reach every interactive bar and slice.
   - Added `aria-pressed={selectedKey === entry.genreKey}` on bars and donut slices, replaced `focus:outline-none` on SVG donut `<path>` slices with crisp `outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]`, and added `Escape` tooltip dismissal (`WCAG 1.4.13`).
3. **Semantic Keyboard-Accessible Platform Chart (`src/components/PlatformPlaytimeChart.tsx`)** (`accessibility` + `apple-design`)
   - Replaced `role="img"` with `role="group"` and converted all 5 `<div tabIndex={0}>` bars into native semantic `<button type="button">` controls (`min-w-[24px]`, `aria-pressed={isPinned}`, Apple Blue `focus-visible:ring-2`) with click/Enter/Space toggle inspection and `Escape` tooltip dismissal (`WCAG 1.4.13`).

### Verification
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **434/434 passed, 0 failed** (including expanded `resolveRestoreFocusTarget` guards in `src/lib/focus-trap.test.ts`).
- Typecheck (`npm run lint` / `tsc --noEmit`): **0 errors**.
- Production build (`compile_applet`): **succeeded**, workspace size **`193 MB`** (`.playwright-cli/` cleaned up).
- Headless Chromium QA (`1440×900` Light & Dark, `1024×768` Narrow, Spotlight, Profile Charts, Cinema Preview):
  - `ProfileSwitcherModal` (`1440×900`): `initialActive: switcher-profile-profile-default`, `escapedOnTab: false` (15× Tab), `prefsIn: true`, `backIn: true`, `afterEsc: account-menu-trigger`.
  - `ProfileSwitcherModal` (`1024×768`): `initialInside: true`, `afterEsc: account-menu-trigger`, `overflow1024: false`.
  - `ProfileSwitcherModal` (`Ctrl+Shift+P` ×2): both opens land on `switcher-profile-profile-default`, both `Escape` closes restore `account-menu-trigger`.
  - `GenreHoursChart`: Bars `role="group"`, `6` buttons with `aria-pressed`, Escape tooltip dismissal verified; Donut `role="group"`, `6` interactive slices with `aria-pressed` & `focus-visible:` outline verified; `imgsWithInteractive: 0`.
  - `PlatformPlaytimeChart`: `role="group"`, `0` `role="img"`, `0` non-button `div[tabindex="0"]`, `5` semantic `<button aria-pressed>` bars, Escape dismissal verified.
  - Spotlight (`Ctrl+K` / `Escape`): opens and dismisses cleanly.
  - Console: **0 errors, 0 warnings**.

### Intentionally skipped
- Refactoring `ProfileSwitcherModal.tsx` (`2,470` lines) into sub-view files: architectural splitting belongs in Track E (`code-simplifier` / `composition-patterns`), keeping this Track C diff surgical and focused on user-facing accessibility defects.
- Adding custom arrow-key roving `tabindex` inside `GenreHoursChart` / `PlatformPlaytimeChart`: native sequential `Tab` across 5–6 compact bars/slices is predictable, avoids hijacking page scroll keys, and already supports `Enter`/`Space` pinning + `Escape` dismissal.

### Next recommended track
- **Track D — Sound & Tactile Feedback** (`ui-sound-design`, `create-sound`):
  1. Run `.agents/skills/ui-sound-design/tools/analyze-sound.mjs` (or audit `src/lib/ui-sounds.ts` + `src/hooks/useUiSoundFeedback.ts`) to measure click/toggle/modal/trophy synthesis envelopes, frequency balance, and rapid-navigation ducking against `audio-rules.md`.
  2. Audit tactile feedback coverage & restraint on recently added/updated interactive controls (`GenreHoursChart` bar/donut selection, `PlatformPlaytimeChart` bar pinning, `ProfileSwitcherModal` mode transitions, and Cinema Player subtitle/playback controls) ensuring no double-firing or fatigue on desktop defaults.
  3. Verify `prefers-reduced-motion` / user mute / closed `AudioContext` / rapid keyboard-repeat behavior with deterministic unit tests and browser checks.

## 2026-12-23 — Track D Convergence Check → Track E (Cycle 3): Architecture & Simplification (`composition-patterns`, `code-simplifier`, `code-review`)

### Why this track was chosen
- **Track D — Sound & Tactile Feedback (`ui-sound-design`, `create-sound`)** was audited first against `.agents/skills/ui-sound-design/references/audio-rules.md` across `src/lib/ui-sound.ts`, `src/hooks/useAppleUiSound.ts`, `src/components/SystemSettingsDialog.tsx`, `src/components/RecapFilmStage.tsx`, and `src/components/AnimeCinemaPlayer.tsx`: **0 Critical/High/Medium violations** found (desktop defaults OFF, directional `toggleOn`/`toggleOff` already covers Track C's `aria-pressed` chart controls, `data-ui-sound="none"` on sound switch, `data-no-ui-sound="true"` on media stages, closed-context & async `resume()` guards already covered by unit tests). Marked **Track D as CONVERGED**.
- Per the honest-stop rotation rule, switched once to **Track E — Architecture & Simplification** (`composition-patterns`, `code-simplifier`, `code-review`), targeting 3 concrete, high-impact maintainability and render-efficiency gaps:
  1. `ProfileSwitcherModal.tsx` (`2,481` lines) kept the entire 1,400-line Preferences Hub + Drive root browser + MAL sync + per-profile player preferences state inline even when only opening the quick Profile Switcher, and contained the last raw ``url("${previewProfile.wallpaperUrl}")`` interpolation in `src/`.
  2. Four chained nested ternaries in `ProfileSwitcherModal.tsx` (`subtitlePreviewFontSize`, `subtitlePreviewPosition`, `subtitlePreviewBoxClass`, `subtitlePreviewShadow`) duplicated style mapping inline with zero unit tests.
  3. `Toolbar.tsx` (`1,300` lines) was unmemoized while `App.tsx` passed 10+ fresh inline arrow closures on every render (even duplicating existing `handleOpenSettings` and `handleOpenDrivePreferences`).

### Changes made
1. **Extract `ProfilePreferencesHub` & Sanitize Switcher Backdrop (`src/components/ProfilePreferencesHub.tsx`, `src/components/ProfileSwitcherModal.tsx`)** (`composition-patterns` + `code-review`)
   - Extracted MODE 3 (`preferences-hub-view`) and its scoped MAL favorites sync, Google Drive root folder browser/auto-indexer, and per-profile player preferences state into dedicated `src/components/ProfilePreferencesHub.tsx`, matching `ProfileEditorSheet.tsx` cleanly and reducing `ProfileSwitcherModal.tsx` from **`2,481` → `800` lines** (`-67.8%`).
   - Replaced the last raw CSS ``url("${previewProfile.wallpaperUrl}")`` interpolation in `ProfileSwitcherModal.tsx` with `toSafeCssBackgroundImageUrl(previewProfile.wallpaperUrl) ?? getWallpaperPresetCss(previewProfile.wallpaperPreset)`.
   - Replaced nested ternary label maps in both `ProfileSwitcherModal.tsx` (`DIALOG_ARIA_LABELS`) and `ProfilePreferencesHub.tsx` (`SUBTITLE_*_LABELS`, `tabItems`) with typed lookup tables.
2. **Pure `resolveSubtitlePreviewStyle` Helper + Unit Tests (`src/lib/player-prefs.ts`, `src/lib/player-prefs.test.ts`)** (`code-simplifier` + `test-driven-development`)
   - Added strongly typed `SubtitlePreviewStyle` and pure `resolveSubtitlePreviewStyle(prefs)` backed by `Record` lookup tables (`SUBTITLE_PREVIEW_FONT_SIZE_CLASS`, `SUBTITLE_PREVIEW_POSITION_CLASS`, `SUBTITLE_PREVIEW_BOX_CLASS`, `SUBTITLE_PREVIEW_TEXT_SHADOW`), eliminating 4 nested ternary chains.
   - Added deterministic unit tests covering all subtitle sizes, vertical positions, visual styles (`shadow`, `outline`, `glass`, `high-contrast`), font families, and text colors.
3. **Memoize `Toolbar` & Stabilize `App.tsx` Callbacks (`src/components/Toolbar.tsx`, `src/App.tsx`)** (`code-simplifier` + `composition-patterns`)
   - Wrapped `Toolbar` in `React.memo`.
   - Memoized `handleOpenNewGame` and all remaining `<Toolbar />` handlers in `src/App.tsx` with `useCallback` (`handleOpenImportExport`, `handleOpenProfileSwitcher`, `handleOpenOnboarding`, `handleOpenSpotlight`, `handleSyncPgNow`, `handleToggleFavoriteSelected`, `handleEditSelected`, `handleRequestDeleteSelected`, `handleCheckForUpdates`), reusing existing `handleOpenSettings` and `handleOpenDrivePreferences`.

### Verification
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **435/435 passed, 0 failed** (`18` suites, including new `resolveSubtitlePreviewStyle` coverage).
- Typecheck (`npm run lint` / `tsc --noEmit`): **0 errors**.
- Production build (`compile_applet`): **succeeded**; workspace size **`193 MB`** (well under `250 MB` limit; `.playwright-cli/` & temp captures removed).
- Headless Chromium visual & interactive QA (`1440×900` Light & Dark, `1024×768` Narrow, Spotlight, Cinema Preview):
  - Library + memoized `Toolbar` search (`"Elden"` filter & reset): passed, `overflowLight: false`, `overflow1024: false`.
  - Spotlight (`Ctrl+K` → `Escape`): opens and detaches cleanly.
  - `ProfileSwitcherModal` → `ProfilePreferencesHub`: switcher initial focus intact, all 4 tabs (`Profile & Library`, `Appearance`, `Playback & Subtitles`, `Platforms & Launcher`) render cleanly in Light & Dark, live subtitle preview (`resolveSubtitlePreviewStyle`) updates immediately (`text-[21px]`, `bg-black/90`, `data-style="high-contrast"`, `data-color="yellow"`), double `Escape` returns to switcher then restores `account-menu-trigger`.
  - Cinema Player (`?cinemaPreview=1`): mounts cleanly (`hasCinema: true`).
  - Console: **0 errors, 0 warnings**.

### Intentionally skipped
- Splitting `App.tsx` (`4,220` lines) into feature hooks/providers in a single pass: high blast radius across 20+ modals and sync effects; better tackled incrementally in a future Track E pass once Track F security hardening completes.
- Rewriting `ProfilePreferencesHub.tsx` into 4 micro-tab files right now: keeping all 4 settings panes cohesive in one dedicated hub component avoids prop-drilling boilerplate while already isolating all Preferences state from the Switcher.

### Next recommended track
- **Track F — Practical Security & Resilience** (`security-review`, `best-practices`, plus `CLIENT-SIDE.md`, `DESKTOP-MOBILE-AND-LOCAL-IPC.md`, and `RESOURCE-EXHAUSTION-AND-AVAILABILITY.md` as relevant):
  1. Audit server-side proxy routes (`server/*.ts`, `/api/mal/favorites`, `/api/igdb/*`, `/api/anime/*`, `/api/drive/*`) for SSRF/host allowlisting, request timeouts, payload size caps, and rate-limit / upstream error resilience.
  2. Audit client-side URL/image/export/import sanitization (`JSON` backup import, external cover/wallpaper URLs, Tauri launcher command/protocol allowlists in `src-tauri/` & `src/lib/`).
  3. Audit localStorage/IndexedDB quota exhaustion handling and oversized file upload guards (custom avatars, wallpapers, external `.srt`/`.ass` subtitle uploads).

## 2026-12-23 — Track F (Cycle 3): Practical Security & Resilience (`security-review`, `best-practices`, `CLIENT-SIDE.md`, `DESKTOP-MOBILE-AND-LOCAL-IPC.md`, `RESOURCE-EXHAUSTION-AND-AVAILABILITY.md`)

### Why this track was chosen
- Directly follows **Track D Convergence Check → Track E (Cycle 3)** in the 6-track rotation, targeting 3 concrete, previously uncovered security and resilience gaps verified directly from source:
  1. `src/lib/game-launcher.ts`: `isSafeLaunchTarget` accepted URIs with control chars, whitespace, embedded credentials, or missing `//` authority on `http:`/`https:`, and allowed UNC network shares (`//server/share`, `\\server\share`), path traversal (`..`), and shell metacharacters on local paths — while also misclassifying valid Windows drive paths (`C:\Games\Hades\Hades.exe`) as 1-letter URI schemes (`c:`). `buildProviderLaunchUri` echoed arbitrary URI schemes (`javascript:`, `file:`) without allowlist verification, and `saveGameLaunchConfig` persisted unvalidated entries.
  2. `server/driveStreamRoutes.ts`, `server/libraryRoutes.ts`, and `server/malAuthRoutes.ts`: authenticated private responses and bearer stream tickets (`POST /api/drive/stream-ticket`, `GET /api/games`, `GET /api/games/export`, `POST /api/auth/mal/sync`, `PUT/DELETE /api/auth/mal/list/:malId`, `POST /api/auth/mal/logout`) omitted `Cache-Control: private, no-store`, and `POST /api/drive/stream-ticket` / `POST /api/games` lacked plain-object JSON body guards.
  3. `server/importRoutes.ts`: public MAL profile/favorites and Steam Community HTML importers read upstream responses with unbounded `.text()` calls instead of streaming byte limits, and coerced non-string JSON body fields (`username`/`profile`) via `String(...)`.

### Changes made
1. **Strict Game Launcher Validation & Safe-by-Construction Builders (`src/lib/game-launcher.ts`, `src/lib/platform-features.test.ts`)** (`security-review` + `CLIENT-SIDE.md` + `DESKTOP-MOBILE-AND-LOCAL-IPC.md`)
   - Hardened `isSafeLaunchTarget`: evaluates Windows drive paths (`C:\...`) and POSIX paths before URI schemes (fixing Windows executable support), blocks UNC/network shares (`//`, `\\`), traversal segments (`..`), quotes, and shell metacharacters, and requires allowlisted URI schemes without control characters, whitespace, embedded credentials, or malformed `http:`/`https:` authority.
   - Made `buildProviderLaunchUri` safe-by-construction (never echoes disallowed schemes or unsafe custom targets) and enforced provider + target validation in `saveGameLaunchConfig` (returns `boolean`, persists trimmed target) and `loadGameLaunchConfig`.
2. **Private No-Store Cache Policy & Plain-Object Body Guards (`server/apiSecurity.ts`, `server/driveStreamRoutes.ts`, `server/libraryRoutes.ts`, `server/malAuthRoutes.ts`)** (`security-review` + `best-practices`)
   - Added reusable `asPlainObject` guard in `server/apiSecurity.ts`.
   - Enforced `Cache-Control: private, no-store` on `POST /api/drive/stream-ticket`, `GET /api/games`, `GET /api/games/export`, `POST /api/auth/mal/logout`, `POST /api/auth/mal/sync`, `PUT /api/auth/mal/list/:malId`, and `DELETE /api/auth/mal/list/:malId`.
   - Rejected array/primitive JSON payloads cleanly with `400` on `POST /api/drive/stream-ticket` and `POST /api/games`.
3. **Bounded Upstream HTML Reads & Strict Import Identifiers (`server/apiSecurity.ts`, `server/importRoutes.ts`, `server/auditHardening.test.ts`)** (`RESOURCE-EXHAUSTION-AND-AVAILABILITY.md` + `best-practices`)
   - Added streaming UTF-8 `readResponseTextWithLimit(response, maxBytes)` helper in `server/apiSecurity.ts` (checks `Content-Length` and aborts/cancels streams immediately on overflow).
   - Applied `3 MB` cap on MAL profile/favorites HTML and `5 MB` cap on Steam public games HTML in `server/importRoutes.ts`, and required strict string types for `username`/`profile` inputs across all 4 public import routes.

### Verification
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **437/437 passed, 0 failed** (`19` suites, including expanded launcher URI/path/persistence tests and `asPlainObject` + `readResponseTextWithLimit` streaming abort tests).
- Typecheck (`npm run lint` / `tsc --noEmit`): **0 errors**.
- Production build (`compile_applet`): **succeeded** (`dist/` `5.3 MB`, project excluding `.aistudio` `~192 MB`, well under `250 MB` limit; `.playwright-cli/` & `.qa_tmp/` removed).
- Live HTTP security probes (`http://localhost:3000`):
  - `POST /api/drive/stream-ticket` with array body → `400` + `Cache-Control: private, no-store`.
  - `POST /api/auth/mal/sync` without `Origin` & `POST /api/auth/mal/logout` with foreign `Origin` → `403` + `Cache-Control: private, no-store`.
  - `POST /api/import/anilist` (`{ username: {} }`) & `POST /api/import/steam` (`{ profile: [] }`) → `400`.
  - `GET /api/health` → `200` + `X-Content-Type-Options: nosniff`.
- Headless Chromium visual & interactive QA (`1440×900` Light & Dark, `1024×768` Narrow, Game Detail, Spotlight, Cinema Player `?cinemaPreview=1`):
  - Visually inspected all screenshots (Library Light/Dark, Narrow `1024×768`, Hades II Detail, Cinema Player with subtitles & scrubber).
  - Verified live Launcher popover rejects `javascript:alert(1)` and `//evil.example/share/game.exe` with inline validation feedback and persists `steam://rungameid/1145350`.
  - Spotlight (`Ctrl+K` / `Escape`) opens and closes cleanly; Cinema Player mounts cleanly.
  - Console: **0 errors, 0 warnings**.

### Intentionally skipped
- Modifying `src-tauri/src/lib.rs` loopback OAuth `Host`/`Origin` validation in this pass: Rust `cargo` toolchain is not installed in the web container, so edits to `.rs` cannot be compile-checked here; queued for desktop-toolchain verification.
- Reworking already-hardened Track F Cycle 1 & Cycle 2 paths (AniSkip transient outage cache, Recap media `readResponseBufferWithLimit`, CHIPS cookies, CSV formula neutralization, SVG upload blocking, Curator `req.ip` isolation).

### Next recommended track
- **Track A (Cycle 4) — Reliability & Edge Cases** (`find-bugs`, `sharp-edges`, `systematic-debugging`):
  1. Audit `GameDetailView.tsx` launcher execution on Tauri desktop (`openExternalUrl` currently restricts to `http:`/`https:`, so custom `steam://` / `heroic://` / desktop executable paths in Tauri should route cleanly to a dedicated safe launcher opener or clear fallback feedback).
  2. Audit async request cancellation / race-condition handling across `ProfilePreferencesHub.tsx` (Drive folder navigation + MAL favorites sync when switching profiles or closing the modal mid-flight) and `AnimeCinemaPlayer.tsx` (rapid episode switching & subtitle track/autosync staleness).
  3. Audit `src-tauri/src/lib.rs` loopback OAuth server (`Host`/`Origin` validation and response hardening) when building in a desktop Rust environment.

## 2026-12-24 — Track A (Cycle 4): Reliability & Edge Cases (`find-bugs`, `sharp-edges`, `systematic-debugging`)

### Why this track was chosen
- Next track in the 6-track rotation following **Track F (Cycle 3)**, resolving 3 concrete, reproducible silent bugs & async race conditions verified from source and browser testing:
  1. **Silent broken game launch on Tauri Desktop + Windows path misclassification on Web (`src/components/GameDetailView.tsx`, `src/lib/api.ts`, `src-tauri/capabilities/default.json`):** `handleLaunchGame` routed Tauri launches through `openExternalUrl` (which silently drops all non-`http:`/`https:` schemes like `steam://` or `heroic://` and local executable paths), `default.json` lacked least-privilege launcher scheme allowlists, Web matched `C:\Games\...` against `/^[a-z][a-z0-9+.-]*:/i` as a bogus `c:` URI instead of copying the executable path, and `copyToClipboard` left async `navigator.clipboard.writeText` rejections unhandled in restricted iframes.
  2. **Stale async races & cross-profile corruption (`src/components/ProfilePreferencesHub.tsx`):** `handleSyncMalFavorites`, `loadDriveFolders`, `handleOpenDriveRootBrowser`, and `handleSelectAndIndexDriveRoot` ran without `AbortController` or staleness tokens, allowing slower older Drive directory listings to overwrite newer ones or in-flight MAL/Drive updates to land on a newly selected profile (or unmounted modal).
  3. **Subtitle auto-sync abort & busy-state races (`src/components/AnimeCinemaPlayer.tsx`):** switching subtitle tracks or closing the player mid-auto-sync (especially on local or Drive episodes) did not abort `autoSyncAbortRef`, `handleRunAutoSync` could start a heavy `AudioContext.decodeAudioData` after abort, and `finally` unconditionally cleared `autoSyncBusy` even when superseded by a newer run.

### Changes made
1. **Cross-Platform Game Launch Routing & Clipboard Rejection Guard (`src/lib/game-launcher.ts`, `src/lib/api.ts`, `src/components/GameDetailView.tsx`, `src-tauri/capabilities/default.json`, `src/lib/platform-features.test.ts`)** (`find-bugs` + `sharp-edges`)
   - Added pure `classifyLaunchTarget(raw)` in `src/lib/game-launcher.ts` so Windows drive paths (`C:\...`) and POSIX paths are never misclassified as URI schemes.
   - Added dedicated `openGameLaunchTarget(rawTarget)` in `src/lib/api.ts` (keeping `openExternalUrl` strictly `http:`/`https:`): routes allowlisted URIs via Tauri `openUrl`, local executables via Tauri `openPath` (falling back to clipboard copy on rejection), and Web local paths cleanly to `'copy-local-path'`.
   - Added explicit least-privilege launcher protocol schemes (`steam://**`, `com.epicgames.launcher://**`, `heroic://**`, `lutris:**`, `goggalaxy://**`, `xbox://**`, `ms-xbl-multiplayer://**`, `playnite://**`) to `src-tauri/capabilities/default.json`.
   - Wired `GameDetailView.tsx:handleLaunchGame` to `openGameLaunchTarget` with accurate localized feedback and caught async `navigator.clipboard.writeText` rejections in `copyToClipboard`.
2. **Deterministic Latest-Wins Async Guard in `ProfilePreferencesHub` (`src/lib/async-guard.ts`, `src/lib/async-guard.test.ts`, `src/components/ProfilePreferencesHub.tsx`)** (`find-bugs` + `systematic-debugging`)
   - Added pure `createLatestRequestGuard()` and `isAbortLikeError()` utilities with unit tests.
   - Guarded MAL favorites sync, Drive folder browsing, and Drive root indexing with `AbortSignal` + staleness checks, aborting in-flight work and clearing transient banners strictly when `editingProfile.id` changes or on unmount (while keeping `malUsernameDraft` synced on the same profile without wiping the sync success summary).
3. **Clean Subtitle Auto-Sync Abort & Lifecycle Guards (`src/components/AnimeCinemaPlayer.tsx`)** (`find-bugs` + `systematic-debugging`)
   - Aborted `autoSyncAbortRef` on subtitle track switches and on local/prefetched/Drive player unmount cleanups.
   - Added post-`arrayBuffer()` abort check before `AudioContext.decodeAudioData`, handled aborted-signal rejections silently, and gated `setAutoSyncBusy(false)` strictly on `autoSyncAbortRef.current === controller`.

### Verification
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **440/440 passed, 0 failed** (`19` suites, including new `async-guard.test.ts` and `classifyLaunchTarget` / `openGameLaunchTarget` cross-platform tests).
- Typecheck (`npm run lint` / `tsc --noEmit`): **0 errors**.
- Production build (`compile_applet`): **succeeded**.
- Headless Chromium visual & interactive QA (`1440×900` Light & Dark, `1024×768` Narrow, Hades II Detail, Spotlight, Cinema Player `?cinemaPreview=1`):
  - Visually inspected all screenshots (Library Light/Dark, Narrow `1024×768`, Hades II Detail, Cinema Player with subtitles & scrubber).
  - Verified live Windows local executable path (`C:\Games\Hades II\Hades2.exe`) via Custom provider saves cleanly and triggers `"Executable path copied (direct binary launch is available in the Tauri Desktop app)."` with **0 console errors and 0 warnings** (after catching the iframe clipboard rejection).
  - Verified Spotlight (`Ctrl+K` / `Escape`) and Cinema Player (`?cinemaPreview=1`) operate cleanly with **0 console errors and 0 warnings**; `.playwright-cli/` & `.qa_tmp/` removed.

### Intentionally skipped
- Editing `src-tauri/src/lib.rs` loopback OAuth `Host`/`Origin` validation: Rust `cargo` is unavailable in this web container; remains queued for a desktop Rust build environment.
- Refactoring `AnimeCinemaPlayer.tsx` (`5,600` lines) into sub-hooks: deferred to a future Track E pass to keep this Track A bugfix diff surgical and low-risk.

### Next recommended track
- **Track B (Cycle 4) — Performance & Web Vitals** (`core-web-vitals`, `performance`, `fix-layout-shift`, `react-best-practices`):
  1. Run real bundle/chunk size analysis (`dist/assets/` breakdown) and Lighthouse/Playwright layout-shift & LCP measurements on Library + Detail views (`fix-layout-shift/scripts/shifts.cjs` / `web-quality-audit/scripts/analyze.sh`).
  2. Audit large lazy-loaded chunks and re-render hotspots in `GameDetailView.tsx` and `App.tsx` (e.g., expensive derived lists or unmemoized modal props during search/filter typing).
  3. Audit image preloading / `fetchPriority` / intrinsic aspect-ratio stability on hero banners and Continue Playing shelves to keep CLS `0.000` and LCP snappy on cold loads.

## 2026-12-24 — Track B (Cycle 4): Performance & Web Vitals (`performance`, `core-web-vitals`, `react-best-practices`)

### Why this track was chosen
Track A (Cycle 4) just completed, rotating next to **Track B — Performance & Web Vitals**. Evidence-first production bundle inspection (`dist/index.html` eager modulepreloads + module-level byte attribution inside `index-*.js`) and live headless Chromium `PerformanceObserver` measurements (`LCP`, `CLS`, `INP`, image attributes) identified 3 concrete, high-impact bottlenecks:
1. **Eager boot waterfall bloat (`3,025.24 KB` raw / `621.81 KB` gzip preloaded across `17` files):** `src/lib/firebase.ts` and `src/hooks/useAuth.tsx` statically imported and synchronously initialized `@firebase/app` + `@firebase/auth` at boot (`vendor-firebase`: **`334.29 KB` raw / `63.33 KB` gz** in `dist/index.html` `<link rel="modulepreload">`), `useCloudWorkspaceSync.ts` eagerly pulled `workspace-cloud-sync.ts` (`10.14 KB`) + `cinema-pro.ts` (`18.86 KB`) even for unauthenticated local sessions, and `useLibrary.ts` statically imported `import-export.ts` (`24.74 KB`) for user-triggered export/import actions.
2. **Oversized `ProfileSwitcherModal` chunk (`132 KB`):** statically imported the entire 1,800-line `ProfilePreferencesHub` (`69 KB`) plus its `SURFACE_THEME_META` constant, forcing every quick `Ctrl+Shift+P` profile switch to download and parse Preferences/Drive/MAL UI.
3. **Unprioritized `GameDetailView` hero LCP image & synchronous keyboard tab swaps:** the `1200×420` hero backdrop `<img>` (`504,000 px²`) lacked `width`/`height`, `loading="eager"`, `fetchPriority="high"`, and `decoding="async"`; gallery thumbnails lacked `decoding="async"`; and `switchMediaGames`/`switchMediaAnime` keyboard shortcuts in `App.tsx` bypassed `startTransition`.

### Changes made
1. **Deferred Firebase Auth SDK, Cloud Workspace Sync, and Import/Export out of initial boot (`src/lib/firebase.ts`, `src/hooks/useAuth.tsx`, `src/lib/workspace-cloud-sync.ts`, `src/hooks/useCloudWorkspaceSync.ts`, `src/hooks/useLibrary.ts`, `src/components/ImportExportDialog.tsx`, `src/lib/firebase.test.ts`)** (`performance` + `react-best-practices`: `bundle-dynamic-imports`)
   - Added retry-safe `createRetryableLazyLoader`, `loadFirebaseAuth()`, and non-allocating `getLoadedFirebaseAuth()` in `src/lib/firebase.ts`; switched `useAuth.tsx` to type-only `@firebase/auth` imports and post-mount lazy auth hydration with unmount cancellation and offline-safe fallback.
   - Updated `workspace-cloud-sync.ts` to read Firebase auth lazily and dynamically imported `workspace-cloud-sync.ts` in `useCloudWorkspaceSync.ts` strictly for verified signed-in sessions.
   - Dynamically imported `src/lib/import-export.ts` inside `importGames`, `exportLibraryJson`, and `exportLibraryCsv` in `useLibrary.ts`.
   - **Measured before → after (`dist/index.html` eager boot assets):**
     - Total eager boot payload: **`3,025.24 KB → 2,666.79 KB` raw (`-358.45 KB` / `-11.8%`)** | **`621.81 KB → 552.84 KB` gzip (`-68.97 KB` / `-11.1%`)**.
     - `index-*.js` entry chunk: **`895.52 KB → 850.37 KB` raw (`-45.15 KB`)** | **`191.93 KB → 179.81 KB` gzip (`-12.12 KB`)**.
     - `vendor-firebase` (`437.66 KB` raw / `83.93 KB` gz lazy chunk) and `import-export` (`25.25 KB` raw / `7.31 KB` gz) **completely removed** from `dist/index.html` eager `<link rel="modulepreload">` hints.
2. **Code-split `ProfilePreferencesHub` out of `ProfileSwitcherModal` (`src/lib/profiles.ts`, `src/components/ProfilePreferencesHub.tsx`, `src/components/ProfileSwitcherModal.tsx`)** (`performance` + `react-best-practices`: `bundle-dynamic-imports`)
   - Moved `SURFACE_THEME_META` to `src/lib/profiles.ts` (re-exported from `ProfilePreferencesHub.tsx`) and lazy-loaded `ProfilePreferencesHub` via `lazyWithRetry` with pointer/focus prefetching on the Preferences button.
   - Wrapped `<Suspense>` inside a direct `<motion.div key="preferences-view">` child of `<AnimatePresence mode="wait">` (fixing a Framer Motion presence-lifecycle trap caught during browser QA) and preserved WCAG focus transfer via `onReady={focusDialogContent}`.
   - **Measured chunk split:** `ProfileSwitcherModal` shrunk from **`132 KB → 64.72 KB` raw (`-51%`, `12.25 KB` gz)** with `ProfilePreferencesHub` isolated into its own **`69.03 KB` raw (`12.72 KB` gz)** on-demand chunk.
3. **Prioritized `GameDetailView` LCP Hero Image & Non-Blocking Shortcut Media Switches (`src/components/GameDetailView.tsx`, `src/App.tsx`)** (`core-web-vitals`: `LCP` + `INP` + `react-best-practices`: `rerender-transitions`)
   - Added `width={1200} height={420} loading="eager" fetchPriority="high" decoding="async"` on the Detail hero backdrop `<img>` and `decoding="async"` on lazy screenshot thumbnails.
   - Wrapped `switchMediaGames` / `switchMediaAnime` keyboard shortcuts in `startTransition`.

### Verification
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **443/443 passed, 0 failed** (`19` suites, including new `src/lib/firebase.test.ts` covering concurrent deduplication, error recovery, unloaded auth accessor, and `handleFirestoreError` safety).
- Typecheck (`npm run lint` / `tsc --noEmit`): **0 errors**.
- Production build (`compile_applet`): **succeeded**; workspace size **`193 MB`** (`dist/` `5.4 MB`, `public/` `293 KB`, well under `250 MB`).
- Headless Chromium visual & interactive QA (`1440×900` Light & Dark, `1024×768` Narrow, Spotlight, Profile Switcher → Lazy Preferences Hub, Elden Ring Detail, Cinema Player `?cinemaPreview=1`):
  - Library Light (`1440×900`): `CLS: 0`, `LCP: 776ms` (dev, down from `1,172ms` baseline), `domNodes: 756`, `brokenImgs: 0`, `overflowX: false`.
  - Spotlight (`Ctrl+K` / `Escape`): opens (`spotlight-palette`) and closes cleanly (`0` dialogs remaining).
  - Profile Switcher → Lazy `ProfilePreferencesHub` (`Ctrl+Shift+P` → Preferences → `Escape` ×2): `switcherActive: switcher-profile-profile-default`, lazy `preferences-hub-view` mounts with `4` tabs and `focusInsideHub: true`, `Escape` returns to switcher (`backToSwitcher: true`), second `Escape` restores `account-menu-trigger`.
  - Game Detail Dark (`1440×900`): hero backdrop `width="1200" height="420" loading="eager" fetchpriority="high" decoding="async"`, all screenshots `decoding="async"`, `overflowX: false`.
  - Narrow Desktop Dark (`1024×768`): `CLS: 0`, `overflowX: false`.
  - Cinema Player (`/?autostart=1&cinemaPreview=1`): renders `Sousou no Frieren — Episode 1` cleanly.
  - Console: **0 errors, 0 warnings, 0 page errors**; `.playwright-cli/` cleaned up.

### Intentionally skipped
- Migrating all eager `motion.*` components to `LazyMotion` (`domAnimation`) to split `is-prop-valid_framer-motion` (`252 KB` raw / `66.76 KB` gz): touches ~25 components across the app and risks layout-animation regressions (`layoutId` springs); better evaluated cleanly in a dedicated architecture pass.
- Rewriting `App.tsx` (`4,250` lines) into smaller route shells: architectural refactoring belongs in Track E (`composition-patterns` / `code-simplifier`), keeping this Track B pass focused and zero-churn.

### Next recommended track
- **Track C (Cycle 4) — UX, Craft & Accessibility** (`accessibility`, `impeccable`, `apple-design`, `web-design-guidelines`, `web-quality-audit`):
  1. Audit keyboard focus, ARIA combobox/listbox semantics, and screen-reader announcements in the unified Toolbar search dropdown (`replay-unified-search-listbox`) and Spotlight palette (`ArrowUp`/`ArrowDown`/`Escape` + active-descendant parity).
  2. Audit narrow desktop (`1024×768`) and mobile (`390×844`) responsive craft, contrast, and touch targets inside `ProfilePreferencesHub` (4 tabs) and `GameDetailView` floating glass controls over bright vs. dark hero banners.
  3. Audit empty/loading/error states and `prefers-reduced-transparency` / `prefers-reduced-motion` fallbacks across modals and Cinema Player overlays.

## 2026-12-24 — Track C (Cycle 4): UX, Craft & Accessibility (`accessibility`, `apple-design`, `web-design-guidelines`, `web-quality-audit`)

### Why this track was chosen
Track B (Cycle 4) just completed, rotating next to **Track C — UX, Craft & Accessibility**. Live headless Chromium accessibility & target-size audits across the Library, Toolbar Unified Search, Spotlight, Onboarding Wizard, `ProfilePreferencesHub` (all 4 tabs), `GameDetailView`, and Cinema Player (`?cinemaPreview=1`) surfaced 3 concrete, high-impact WCAG 2.2 / WAI-ARIA defects:
1. **Incomplete WAI-ARIA 1.2 Combobox on Toolbar Unified Search (`src/components/Toolbar.tsx`):** `input[role="combobox"]` exposed a dangling `aria-controls="replay-unified-search-listbox"` while closed, lacked `aria-activedescendant`, rendered `[role="option"]` items without `id` attributes, had an unlabeled `role="listbox"`, lacked `Home`/`End` keyboard support and `scrollIntoView({ block: 'nearest' })`, and gave no polite screen-reader result count announcement.
2. **Unnamed Switches & Missing Active-State Semantics in `ProfilePreferencesHub` (`src/components/ProfilePreferencesHub.tsx`):** all 4 `role="switch"` controls (Reduce transparency, Autoplay next, Auto-translate subtitles, 10-Foot TV Mode) lacked accessible names (`aria-labelledby`), 3 of the 4 switches lacked explicit `focus-visible:ring-2` styling, sidebar navigation tabs lacked `aria-current="page"`, and 36 selection buttons across Appearance & Playback lacked `aria-pressed`.
3. **Sub-24px Interactive Hit Targets (WCAG 2.2 SC 2.5.8) in `OnboardingWizard` & `GameDetailView`:** onboarding step indicator dots measured `8×8px` (`20×8px` active) without `aria-current="step"`, and detail-view goal completion buttons measured `20×20px`.

### Changes made
1. **Full WAI-ARIA 1.2 Combobox & Keyboard Navigation on Unified Search (`src/lib/unified-search.ts`, `src/components/Toolbar.tsx`, `src/lib/unified-search-and-cloud-sync.test.ts`)** (`accessibility`: WCAG 4.1.2 / WAI-ARIA 1.2 Combobox + `web-design-guidelines`)
   - Extracted pure, unit-tested combobox helpers (`UNIFIED_SEARCH_LISTBOX_ID`, `getUnifiedSearchOptionId`, `resolveUnifiedSearchActiveDescendant`, `stepUnifiedSearchIndex`, `formatUnifiedSearchLiveStatus`).
   - Wired conditional `aria-controls`, live `aria-activedescendant`, deterministic unique `id`s on all 3 result groups (Titles, Favorite Characters, Drive Folders) with O(1) index lookup, `aria-label` on `role="listbox"`, `Home`/`End` navigation, `scrollIntoView({ block: 'nearest' })`, and a polite `sr-only` `role="status" aria-live="polite"` summary.
2. **Accessible Switch Names, Active-Tab Semantics & Selection States in `ProfilePreferencesHub` (`src/components/ProfilePreferencesHub.tsx`)** (`accessibility`: WCAG 4.1.2 / 2.4.7 / 1.3.1 + `apple-design`)
   - Linked all 4 `role="switch"` controls to their setting headings via `aria-labelledby` and standardized `focus-visible:ring-2` offset rings across all switches.
   - Added `aria-current="page"` on active category `<nav>` items (`aria-current="true"` on active multi-profile items) and `aria-pressed` across all Appearance & Playback option selectors.
3. **WCAG 2.2 SC 2.5.8 Hit-Target Expansion (`>= 24×24px`) Preserving Tahoe Visual Delicacy (`src/components/OnboardingWizard.tsx`, `src/components/GameDetailView.tsx`)** (`accessibility`: WCAG 2.5.8 + `apple-design`)
   - Wrapped Onboarding step dots inside `24×24px` (`28×24px` active) hit-target buttons with `aria-current="step"` and `focus-visible:ring-2` while preserving the delicate `8px` dot visual geometry.
   - Expanded `GameDetailView` goal toggle buttons to `28×28px` hit targets wrapping the crisp `20×20px` check circle.

### Verification
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **446/446 passed, 0 failed** (`19` suites, `+3` new combobox accessibility tests in `src/lib/unified-search-and-cloud-sync.test.ts`).
- Typecheck (`npm run lint` / `tsc --noEmit`): **0 errors**.
- Production build (`compile_applet`): **succeeded**.
- Headless Chromium visual & accessibility QA (`1440×900` Light & Dark, `1024×768` Narrow, `390×844` Mobile):
  - Onboarding Wizard: `unnamed: 0`, `tiny: 0`, `overflowPx: 0`; step dots measured `28×24` (`aria-current="step"`) and `24×24`.
  - Toolbar Unified Search Combobox: closed `["false", null, null]` (no dangling IDREFs); open (`"el"`) `aria-expanded="true"`, `aria-controls="replay-unified-search-listbox"`, `aria-activedescendant="replay-unified-search-opt-title-1"` matching live `[role="option"][aria-selected="true"]`, `4` options with unique IDs, polite status `"4 quick results available for \"el\"."`, `ArrowDown`/`End`/`Home` navigation verified, `Escape` clears `aria-controls` & `aria-activedescendant`.
  - Spotlight (`Ctrl+K` / `Escape`): opens and closes cleanly.
  - `ProfilePreferencesHub` (all 4 tabs): `unnamed: 0`, `tiny: 0`, `overflowPx: 0`, `aria-current="page"` matches active tab on all 4 tabs, every `role="switch"` exposes its linked accessible name, `aria-pressed` exposed on `6` Appearance + `30` Playback selectors.
  - `GameDetailView` (`1440×900` Dark, `1024×768`, `390×844`): `unnamed: 0`, `overflowPx: 0`, goal completion buttons measured `28×28` (and remove buttons `24×24`).
  - Console: **0 errors, 0 warnings, 0 page errors**; `.playwright-cli/` cleaned up.

### Intentionally skipped
- `src/index.css` reduced-transparency rules for `.replay-cinema-glass` / `.replay-media-glass`: inspection confirmed `html[data-reduce-transparency='true']` already implements matching opaque `#18181b` fallbacks at lines 1286–1294 (zero churn).
- Broad refactoring of `ProfilePreferencesHub.tsx` (`1,800` lines) into sub-tab files: structural decomposition belongs in Track E (`composition-patterns`).

### Next recommended track
- **Track D (Cycle 4) — Sound & Tactile Feedback** (`ui-sound-design`, `create-sound`):
  1. Audit `src/lib/ui-sound.ts` and `ui-sound-design/tools/analyze-sound.mjs` (if present) on synthesized audio envelopes, harmonic balance, and perceptual volume parity across tap/toggle/confirm/unlock cues.
  2. Audit tactile/audio feedback coverage on newly interactive surfaces (Spotlight command execution, `ProfilePreferencesHub` switches/tabs, `GameDetailView` goal completion & milestone unlock) respecting desktop default-OFF and reduced-motion/mute guards.
  3. Verify zero unwanted double-triggers or click-to-sound latency across rapid keyboard & pointer interactions.

## 2026-12-24 — Track D (Cycle 4): Sound & Tactile Feedback (`ui-sound-design`, `create-sound`)

### Why this track was chosen
Track C (Cycle 4) just completed, rotating next to **Track D — Sound & Tactile Feedback**. Direct runtime auditing of `src/lib/ui-sound.ts`, `src/hooks/useAppleUiSound.ts`, `src/components/SystemSettingsDialog.tsx`, and the newly `aria-pressed`-annotated choice controls in `src/components/ProfilePreferencesHub.tsx` surfaced 3 concrete, real user-facing runtime audio bugs (beyond the static `audio-rules.md` rules verified in earlier cycles):
1. **Phantom touch-scroll sounds on iOS/Android (where UI sounds default ON):** `useAppleUiSound` fired on `pointerdown` for all pointer types, so every scroll gesture starting on a game card or sidebar row played a false `'select'`/`'click'` sound.
2. **Wrong sound direction on `aria-pressed` choice buttons, missing `role="radio"` handling & silent combobox keyboard navigation:** clicking an already-selected choice button in `ProfilePreferencesHub` (`aria-pressed="true"`) played `'toggleOff'` instead of staying silent; `role="radio"` density selectors in `SystemSettingsDialog` fell through to `'click'` even when already checked; and navigating Spotlight / Unified Search (`<input role="combobox" aria-expanded="true">`) with `ArrowDown`/`ArrowUp`/`Home`/`End`/`Enter` was completely silent.
3. **Un-suspended `AudioContext` hardware stream on disable / hidden tab:** once created, the singleton `AudioContext` stayed `'running'` indefinitely even after turning Sound Effects OFF or switching to another browser tab.

### Changes made
1. **Touch-scroll slop filtering (`src/lib/ui-sound.ts`, `src/hooks/useAppleUiSound.ts`, `src/lib/ui-sound.test.ts`)** (`ui-sound-design`)
   - Added pure `UI_SOUND_TOUCH_TAP_SLOP_PX = 10` and `isTouchTapWithinSlop(startX, startY, endX, endY)`.
   - Kept instant `0ms` `pointerdown` response for mouse/pen, while deferring `pointerType === 'touch'` until `pointerup` within `< 10px` movement (and clearing on `pointercancel`), eliminating phantom scroll sounds on mobile/tablet.
2. **Semantic `role="radio"`, Mutually-Exclusive Choice Silence & Keyboard Combobox Audio (`src/lib/ui-sound.ts`, `src/hooks/useAppleUiSound.ts`, `src/components/ProfilePreferencesHub.tsx`, `src/lib/ui-sound.test.ts`)** (`ui-sound-design`, `create-sound`)
   - Updated `classifyInteractiveAudioTarget` to map `role="radio"` to `'select'` when unchecked and `null` when already checked.
   - Extracted pure `classifyKeyboardAudioEvent` supporting expanded comboboxes (`ArrowDown`/`ArrowUp`/`Home`/`End` -> `'select'`, `Enter` -> `'confirm'`, while keeping regular typing and `Space` strictly silent), focused controls (`Enter`/`Space`), and TV D-pad cards (`Arrow*`).
   - Added `data-ui-sound={active ? 'none' : 'select'}` on the 10 mutually-exclusive choice groups in `ProfilePreferencesHub.tsx` so already-active options remain calmly silent instead of playing `'toggleOff'`.
3. **Clean `AudioContext` Suspension on Disable & Background Tab (`src/lib/ui-sound.ts`, `src/hooks/useAppleUiSound.ts`, `src/lib/ui-sound.test.ts`)** (`ui-sound-design`: `context-singleton` lifecycle)
   - Added `suspendSharedUiAudioContext()` and hooked it to `visibilitychange` (`hidden`) and to `enabled: true → false` transitions in `useAppleUiSound` (with a `160ms` grace timer so the Settings switch `toggleOff` cue completes cleanly before suspending).

### Verification
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **450/450 passed, 0 failed** (`19` suites, `+4` new regression tests in `src/lib/ui-sound.test.ts`).
- Typecheck (`npm run lint` / `tsc --noEmit`): **0 errors**.
- Production build (`compile_applet`): **succeeded**.
- Headless Chromium instrumented Web Audio & visual QA (`1440×900` Light + `1024×768` Narrow + Spotlight):
  - `desktopDefaultSilent: true` (`0` `AudioContext` created while desktop default OFF).
  - `enabledCreatedOnce: true` (`1` singleton `AudioContext` created on toggle ON).
  - `role="radio"` density buttons: already-checked -> `0` oscillators; unchecked -> `1` oscillator.
  - Unified Search combobox: typing `"el"` -> `0` oscillators; `ArrowDown` -> `1` oscillator.
  - Touch gesture on game card: `45px` vertical scroll -> `0` oscillators; `2px` tap -> `1` oscillator.
  - Disable Sound Effects -> `suspendedOnDisable: true` (`state === "suspended"` after `160ms` grace window).
  - Console: **0 errors, 0 warnings, 0 page errors**; `.playwright-cli/` cleaned up.

### Intentionally skipped
- Adding new synthetic celebration/error chimes to `TrophyUnlockBanner`: existing 5-cue Apple micro-tone vocabulary (`click`, `select`, `toggleOn`, `toggleOff`, `confirm`) already covers all interactive surfaces calmly without adding noisy ceremony.

### Next recommended track
- **Track E (Cycle 4) — Architecture & Simplification** (`composition-patterns`, `code-simplifier`, `code-review`):
  1. Decompose the largest remaining monolithic UI sections or duplicated prop/state wiring in `src/App.tsx` (e.g., Settings/Profile/Spotlight/Cinema modal orchestration or keyboard-shortcut handler bags) without changing behavior.
  2. Audit `ProfilePreferencesHub.tsx` (`1,830` lines) or `GameDetailView.tsx` for repeated inline helpers/sections that can be cleanly split into focused subcomponents or pure helper modules.
  3. Check for any dead exports, unused state hooks, or redundant localStorage/memo plumbing left over from earlier cycles.

## 2026-12-24 — Track E (Cycle 4): Architecture & Simplification (`composition-patterns`, `code-simplifier`, `code-review`)

### Why this track was chosen
- Directly follows completed **Track D (Cycle 4)** in the 6-track rotation, targeting 3 concrete architectural, efficiency, and maintainability gaps verified from source without touching already-refactored modules:
  1. `AnimeCinemaPlayer.tsx` (`5,619` lines) still inlined 4 platform-integration `useEffect` blocks (Media Session metadata/handlers, Media Session position sync, Screen Wake Lock, and Mid-Stream Offline/Online recovery), calling `navigator.mediaSession.setPositionState()` on every `timeupdate` frame (4–60×/sec), tearing down Media Session metadata whenever callback identities changed, and leaking an uncleaned `window.setTimeout` on `online` recovery notices.
  2. `ProfilePreferencesHub.tsx` (`1,885` lines, unmemoized) hand-repeated 4 accessible `role="switch"` rows and 7 playback/subtitle choice button grids (duplicating `aria-labelledby`, `aria-pressed`, `data-ui-sound={active ? 'none' : 'select'}`, and active/inactive border tokens), plus allocated fresh inline language arrays on every render.
  3. `src/App.tsx` (`4,255` lines) still kept URL query/history `pushState`/`replaceState`/`popstate` refs + effects and the profile-scoped milestone hydration/diffing `useEffect` inline inside the root component.

### Changes made
1. **Extract `useCinemaPlatformIntegration` & Drift-Aware Media Session Guard (`src/lib/stream-resilience.ts`, `src/lib/stream-resilience.test.ts`, `src/hooks/useCinemaPlatformIntegration.ts`, `src/components/AnimeCinemaPlayer.tsx`)** (`composition-patterns` + `code-review` + `test-driven-development`)
   - Added pure `clampMediaSessionPosition` and `shouldSyncMediaSessionPosition` in `src/lib/stream-resilience.ts` + deterministic unit tests in `src/lib/stream-resilience.test.ts`, eliminating continuous-playback `setPositionState` IPC churn while syncing immediately on play/pause, rate/duration changes, seeks, or `>= 5s` drift.
   - Extracted cohesive `useCinemaPlatformIntegration` (`341` lines) with ref-backed Media Session action handlers, Screen Wake Lock lifecycle, and cleanup-safe `onlineNoticeTimerRef` clearance on unmount/close, trimming `AnimeCinemaPlayer.tsx` from **`5,619` → `5,455` lines** (`-164` lines).
2. **Composable Accessible Preferences Primitives & Memoization (`src/components/PreferencesControls.tsx`, `src/components/ProfilePreferencesHub.tsx`)** (`composition-patterns` + `code-simplifier`)
   - Created `PreferencesSwitchRow` (`compact` and `macos-spring` variants enforcing `id` ↔ `aria-labelledby`, `role="switch"`, `aria-checked`, and focus-visible rings) and generic `PreferencesOptionGroup<T>` (enforcing `aria-pressed` and `data-ui-sound={active ? 'none' : 'select'}` by construction, with strict option-driven type inference).
   - Replaced all 4 switch rows and 7 playback/subtitle choice groups in `ProfilePreferencesHub.tsx`, hoisted static audio/subtitle language option tables to module scope, and wrapped `ProfilePreferencesHub` in `React.memo`, reducing it from **`1,885` → `1,665` lines** (`-220` lines, `-11.7%`).
3. **Extract `useAppUrlHistorySync` & `useAppMilestoneWatcher` (`src/lib/url-state.ts`, `src/lib/url-state.test.ts`, `src/hooks/useAppUrlHistorySync.ts`, `src/hooks/useAppMilestoneWatcher.ts`, `src/App.tsx`)** (`composition-patterns` + `code-simplifier`)
   - Added pure `getPrimaryViewSignature` and `decideHistoryWriteMode` (`'none' | 'push' | 'replace'`) in `src/lib/url-state.ts` + unit tests in `src/lib/url-state.test.ts`.
   - Extracted `useAppUrlHistorySync` (`105` lines) and `useAppMilestoneWatcher` (`76` lines) from `src/App.tsx`, trimming `src/App.tsx` from **`4,255` → `4,169` lines** (`-86` lines) and pruning superseded milestone/URL-state imports and refs.

### Verification
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **453/453 passed, 0 failed** (`19` suites, `+3` new regression tests across `stream-resilience.test.ts` and `url-state.test.ts`).
- Typecheck (`npm run lint` / `tsc --noEmit`): **0 errors**.
- Production build (`compile_applet`): **succeeded** (`dist/` `5.4 MB`; `.playwright-cli/` & `.qa_tmp/` cleaned up).
- Headless Chromium visual & interactive QA (`1440×900` Light & Dark, `1024×768` Narrow, Detail + `history.back()`, Spotlight, `ProfilePreferencesHub`, Cinema Preview `?autostart=1&cinemaPreview=1`):
  - Library Light `1440×900` & Narrow `1024×768`: `lightOverflow: false`, `narrowOverflow: false`.
  - `useAppUrlHistorySync`: opening game detail pushed `?item=...` (`hasItemParam: true`) and `window.history.back()` restored Library (`backRestoredLibrary: true`).
  - Spotlight (`Ctrl+K` → `Escape`): `spotlightOpened: true`, `spotlightClosed: true`.
  - `ProfilePreferencesHub` Dark `1440×900`: `PreferencesSwitchRow` (`prefs-reduce-transparency-label`, `prefs-autotranslate-label`, `prefs-tv-dpad-label`) and `PreferencesOptionGroup` (`activePressed: "true"`, `activeSound: "none"`, `inactiveSound: "select"`, live subtitle preview updated to `high-contrast` + `yellow`) rendered pixel-cleanly.
  - Cinema Preview (`?autostart=1&cinemaPreview=1`): `cinemaMounted: true`, persisted subtitle style applied cleanly.
  - Console: **0 errors, 0 warnings, 0 page errors**.

### Intentionally skipped
- Splitting `AnimeCinemaPlayer.tsx`'s HLS/transcode playback state machine or `GameDetailView.tsx` (`2,602` lines) in the same pass: kept Track E Cycle 4 tightly scoped to zero-churn, regression-safe extractions.

### Next recommended track
- **Track F (Cycle 4) — Practical Security & Resilience** (`security-review`, `best-practices`, `CLIENT-SIDE.md`, `DESKTOP-MOBILE-AND-LOCAL-IPC.md`, `RESOURCE-EXHAUSTION-AND-AVAILABILITY.md`):
  1. Audit remaining `/api/*` proxy, Drive, IGDB, and AI Curator server routes for consistent timeout/body-size caps, SSRF host checks, and redacted error responses.
  2. Audit client-side JSON/CSV import, Drive URL/stream-ticket handling, and `localStorage` quota/corrupt-payload recovery paths for resilience gaps.
  3. Audit Tauri desktop IPC/command boundaries (`src-tauri/`) and external-link/launcher invocation paths for strict allowlist enforcement.

## 2026-12-24 — Track F (Cycle 4): Practical Security & Resilience (`security-review`, `best-practices`, `securecoder-persona`)

### Why this track was chosen
- Directly follows completed **Track E (Cycle 4)** in the 6-track rotation, hardening 3 concrete, zero-overlap resilience and input-boundary gaps verified across server routes and client import parsing:
  1. Upstream fetch responses in `server/catalogRoutes.ts` (`GET /api/anime/details/:malId`, `POST /api/mal/scores`) and `server/imdbImport.ts` (`queryImdbGraphQl`) used unbounded `res.text()`/`res.json()` calls, and several `POST` routes accepted non-object JSON bodies (e.g., `[]` or nested operator objects) without plain-object body validation.
  2. `server/libraryRoutes.ts` (`sanitizeIncomingGamePatch`) coerced non-string values on `PATCH /api/games/:id` via `String(...)` and permitted empty patches, while authenticated library mutation routes and `POST /api/drive/subtitle-autosync` lacked explicit `Cache-Control: private, no-store` headers and plain-object body guards.
  3. Client-side CSV/JSON import parsing in `src/lib/import-export.ts` built plain `{}` records from untrusted CSV headers (without blocking `__proto__`, `constructor`, `prototype`), parsed unbounded CSV row arrays before slicing to `MAX_IMPORT_ROWS`, and crashed with an uncaught `TypeError` when checking `'CompletionStatus' in sample` on primitive JSON arrays (`[1, 2, 3]`).

### Changes made
1. **Bounded Upstream Responses & Strict Request Body Guards (`server/catalogRoutes.ts`, `server/imdbImport.ts`)**
   - Replaced unbounded `malRes.text()` and `htmlRes.text()` calls in `server/catalogRoutes.ts` with `readResponseTextWithLimit(res, 2 * 1024 * 1024)` and bounded `queryImdbGraphQl` in `server/imdbImport.ts` via `readResponseTextWithLimit(response, 5 * 1024 * 1024)`.
   - Added `asPlainObject(req.body)` `400` validation across `POST /api/catalog/resolve-covers`, `POST /api/anime/banners`, `POST /api/mal/scores`, `POST /api/anime/airing`, and `POST /api/import/imdb`, plus strict `typeof === 'string'` guards on `POST /api/import/imdb` parameters.
2. **Strict PATCH Type Validation & No-Store Mutation Caching (`server/libraryRoutes.ts`, `server/driveStreamRoutes.ts`)**
   - Hardened `sanitizeIncomingGamePatch` to enforce strict `typeof === 'string'` on string fields, strict `typeof === 'boolean'` on `isFavorite`, strict `'anime' | 'game'` on `mediaType`, and reject empty/unknown-only patches.
   - Enforced `asPlainObject(req.body)` and `Cache-Control: private, no-store` across authenticated library mutation routes (`POST /api/games/import`, `POST /api/games/favorites-sync`, `POST /api/games`, `PATCH /api/games/:id`, `DELETE /api/games/profile/:profileId`, `DELETE /api/games/:id`) and Drive stream routes (`POST /api/drive/stream-ticket`, `POST /api/drive/subtitle-autosync`).
3. **Hardened CSV/JSON Import Parser (`src/lib/import-export.ts`, `src/lib/import-export.test.ts`, `server/auditHardening.test.ts`)**
   - Switched `parseCsvText` to null-prototype records (`Object.create(null)`), skipped reserved prototype headers (`__proto__`, `constructor`, `prototype`), and bounded CSV row scanning (`MAX_CSV_PARSED_ROWS = 1050`, `MAX_CSV_SCANNED_ROWS = 4000`) to prevent excessive CPU/memory use on crafted files.
   - Guarded `parseImportFileContent` array-sample inspection against primitive/non-object entries so inputs like `[1, 2, 3]` return a clean user-facing validation error instead of throwing `TypeError`.
   - Added deterministic regression tests in `server/auditHardening.test.ts` and `src/lib/import-export.test.ts`.

### Verification
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **456/456 passed, 0 failed** (`19` suites, `+3` new regression tests).
- Typecheck (`npm run lint` / `tsc --noEmit`): **0 errors**.
- Production build (`compile_applet`): **succeeded** (`dist/` `5.4M`).
- Live HTTP probes against `http://localhost:3000`:
  - `GET /api/health` → `200` + `X-Content-Type-Options: nosniff`.
  - `POST /api/import/imdb` (`[]` and `{"url":{"$ne":""}}`), `POST /api/catalog/resolve-covers` (`[]`), `POST /api/anime/banners` (`[]`), `POST /api/mal/scores` (`[]`), `POST /api/anime/airing` (`[]`) → `400`.
  - `POST /api/drive/subtitle-autosync` (`[]`) → `400` + `Cache-Control: private, no-store`; `POST /api/drive/stream-ticket` (`[]`) → `401` + `Cache-Control: private, no-store`.
  - Unauthenticated `POST /api/games/import`, `PATCH /api/games/1`, `POST /api/games/favorites-sync` → `401`.
- Headless Chromium visual & interactive QA (`1440×900` Light & Dark, `1024×768` Narrow, Spotlight `Ctrl+K`, Import/Export JSON/CSV Editor live validation for `[1, 2, 3]` and CSV with `__proto__` header, Cinema Preview `?autostart=1&cinemaPreview=1`):
  - Light & Dark `1440×900` and Narrow `1024×768` rendered cleanly (`narrowOverflow: false`).
  - Import/Export inline editor rejected `[1, 2, 3]` cleanly with `Preview` disabled (`badJsonPreviewDisabled: true`, `cleanJsonValidation: true`, zero `TypeError`) and parsed crafted CSV with `__proto__` header safely (`csvPreviewOk: true`, `protoClean: true`).
  - Console: **0 errors, 0 warnings, 0 page errors**; `.playwright-cli/` & `.qa_tmp/` cleaned up.

### Intentionally skipped
- `server/malAuthRoutes.ts`, `server/animeSkipRoutes.ts`, `firestore.rules`, and Drive in-memory cache caps: already audited and hardened in earlier cycles; untouched to avoid churn.

### Next recommended track
- **Track A (Cycle 5) — Reliability & Edge Cases**:
  1. Audit client-side `localStorage` quota/corrupt-payload recovery and multi-tab sync edge cases across workspace preferences and playback progress.
  2. Audit Anime Cinema Player HLS/transcode reconnect, seek-during-load, and subtitle fallback transitions under unstable or slow network conditions.
  3. Audit desktop Tauri IPC / external launcher error boundaries and empty/offline library recovery flows.

## 2026-12-24 — Track A (Cycle 5): Reliability & Edge Cases (`find-bugs`, `sharp-edges`, `systematic-debugging`)

### Why this track was chosen
- Begins **Cycle 5** of the 6-track rotation directly after **Track F (Cycle 4)**, resolving 3 concrete, reproducible silent reliability and edge-case bugs verified from source inspection:
  1. **Permanent offline cloud-sync lockout (`src/hooks/useCloudWorkspaceSync.ts`, `src/lib/workspace-sync-state.ts`):** when a signed-in user opened REPLAY while temporarily offline (or hit a transient network error during initial cloud hydration), `loadUserWorkspaceFromCloud` returned early without marking `readySyncUid`, and the effect never retried on browser `online` events—silently disabling cloud workspace sync for the rest of the session. Likewise, failed offline debounced writes did not flush automatically upon reconnect.
  2. **Single corrupt `localStorage` entry silently wiping all Drive links + unrecovered quota failures on playback progress (`src/lib/drive-indexer.ts`, `src/lib/player-prefs.ts`):** `loadAllLinkedDriveSourcesMap` parsed every `replay:anime-drive:*` record inside one unguarded loop (`JSON.parse`), so a single corrupted entry aborted the loop and dropped all remaining valid linked Drive folders from both the "In Drive" filter and cloud sync; `saveDriveIndexSnapshot(null)` wrote empty strings instead of calling `removeItem`; and `writeResumeMap` / `saveEpisodeSubtitleOffset` silently dropped newly saved playback timestamps/subtitle offsets under `QuotaExceededError` instead of evicting older LRU entries.
  3. **Tauri Desktop startup auto-update check silently cancelled on boot (`src/hooks/useAppUpdater.ts`, `src/lib/updater.ts`):** `checkForUpdates` depended on `currentVersion` while the startup effect flipped `initialCheckTriggeredRef.current = true` *before* its 2.5s timer fired. When `getVersion()` resolved ~50ms after boot on any non-`1.0.0` desktop build, `checkForUpdates` changed identity, clearing the timer and permanently skipping the startup check; `checkForUpdates` and `installUpdate` also lacked concurrency and unmount guards.

### Changes made
1. **Self-Healing Offline-to-Online Cloud Workspace Sync (`src/lib/workspace-sync-state.ts`, `src/lib/workspace-sync-state.test.ts`, `src/hooks/useCloudWorkspaceSync.ts`)**
   - Added pure `decideOnlineWorkspaceSyncAction` (`'hydrate' | 'flush' | 'noop'`) with unit tests covering unauthenticated/unverified sessions, unhydrated offline boots, dirty offline local edits, and already-synced no-ops (preserving Firestore quota efficiency).
   - Wired a `window` `'online'` listener in `useCloudWorkspaceSync` to trigger `hydrationRetryTick` (retrying initial hydration when offline at boot) or `onlineFlushTick` (flushing pending local edits on reconnect).
2. **Corrupt-Entry Isolation for Drive Links & Quota-Safe LRU Eviction for Playback Progress (`src/lib/drive-indexer.ts`, `src/lib/player-prefs.ts`, `src/lib/drive-and-osd.test.ts`, `src/lib/player-prefs.test.ts`)**
   - Wrapped per-key `JSON.parse` in `loadAllLinkedDriveSourcesMap` in an isolated `try/catch`, added generic iterable `StorageLike` (`length` / `key`) support, and updated `saveDriveIndexSnapshot(null)` to call `store.removeItem?.(key)` cleanly.
   - Added `writeLruMapWithQuotaFallback` in `src/lib/player-prefs.ts` so `writeResumeMap` and `saveEpisodeSubtitleOffset` progressively trim oldest LRU entries on `QuotaExceededError` and preserve the user's latest episode resume and subtitle offset.
3. **Stable Tauri Desktop Updater Startup Timer & Lifecycle Guards (`src/lib/updater.ts`, `src/lib/updater.test.ts`, `src/hooks/useAppUpdater.ts`)**
   - Exported `UpdaterStatus`, `UpdaterAction`, and pure `canStartUpdaterAction` in `src/lib/updater.ts` with deterministic unit tests.
   - Stabilized `checkForUpdates` via `currentVersionRef`, moved `initialCheckTriggeredRef.current = true` inside the 2.5s timer callback so `getVersion()` resolution or React StrictMode double-mount never cancels startup update checks, and added in-flight concurrency + unmount guards across `checkForUpdates` and `installUpdate`.

### Verification
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **460/460 passed, 0 failed** (`19` suites, `+4` new regression tests across `workspace-sync-state.test.ts`, `drive-and-osd.test.ts`, `player-prefs.test.ts`, and `updater.test.ts`).
- Typecheck (`npm run lint` / `tsc --noEmit`): **0 errors**.
- Production build (`compile_applet`): **succeeded** (`dist/` `5.4M`).
- Headless Chromium visual & interactive QA (`1440×900` Light & Dark, `1024×768` Narrow, Spotlight `Ctrl+K`, Cinema Preview `?autostart=1&cinemaPreview=1`):
  - Pre-seeded a corrupted `replay:anime-drive:mal-999999` entry alongside a valid `replay:anime-drive:mal-52991` (Sousou no Frieren) entry in `localStorage` and reloaded: Anime tab cleanly displayed **`In Drive 1`** without losing the valid linked folder.
  - Verified Light `1440×900` (`lightOverflow: false`), Dark Anime `1440×900` (`animeTabLoaded: true`), Narrow `1024×768` (`narrowOverflow: false`), Spotlight (`spotlightVisible: true`), `offline` → `online` reconnect events, and Cinema Preview (`cinemaLoaded: true`).
  - Console: **0 errors, 0 warnings, 0 page errors**; `.playwright-cli/` & `.qa_tmp/` cleaned up.

### Intentionally skipped
- Refactoring `AnimeCinemaPlayer.tsx`'s large HLS/fMP4 effect: kept Track A Cycle 5 surgical and zero-churn; structural splits remain in Track E.

### Next recommended track
- **Track B (Cycle 5) — Performance & Web Vitals** (`core-web-vitals`, `performance`, `react-best-practices`):
  1. Inspect production bundle chunk sizes (`dist/assets/`) and cold-boot eager modulepreloads for any newly grown chunks or unnecessary eager imports.
  2. Profile Library scroll/filter/search responsiveness and Detail view transitions in headless Chromium (`LCP`, `CLS`, `INP`, DOM node count) to spot remaining re-render or image-loading bottlenecks.
  3. Optimize any high-frequency hooks or large list/grid prop allocations without altering visible UI behavior.

## 2026-12-26 — Track B (Cycle 5): Performance & Web Vitals — Streaming & Cinema OSD (`performance`, `react-best-practices`, `core-web-vitals`, `video-streaming-ux`)

### Why this track was chosen
- Directly queued after **Track A (Cycle 5)** and aligned with the user's focus on **streaming & Cinema OSD runtime smoothness**.
- Hot-path code inspection and microbenchmarking of `AnimeCinemaPlayer.tsx` and `src/lib/subtitles.ts` revealed 3 concrete runtime bottlenecks during active episode playback and timeline scrubbing:
  1. **O(N) subtitle scan on every painted video frame (24–60Hz) + duplicate fallback scan:** `findActiveSubtitleCues` linearly scanned from cue `0` up to `adjustedTime` on every `requestVideoFrameCallback` tick (`31.18 ms` / `8.66 µs/frame` across 3,600 frames on a 2,000-cue ASS track at minute 20), while `fallbackActiveCues` re-ran `findActiveSubtitleCues` on every `currentTime` update even when `frameSyncedCues !== null`.
  2. **Forced synchronous layout thrashing inside JSX render + unthrottled 60–120Hz scrubber hover:** during timeline hover/scrubbing, the subtitle overlay JSX called `partitionActiveSubtitleCues(activeCues)` unmemoized plus `timelineRef.current?.clientWidth` and `child.getBoundingClientRect().width` *directly inside React render*, while `handleTimelinePointerMove` called `bar.getBoundingClientRect()` and updated full-player hover state synchronously on every raw `pointermove`.
  3. **Unnecessary 4Hz full-player re-renders while the OSD is hidden (98% of watching time):** `onTimeUpdate` unconditionally called `setCurrentTime(effectiveTime)` and `syncBufferedRange(v)` ~4×/sec even when `osdVisible === false`, re-rendering the entire 5,715-line `AnimeCinemaPlayer` tree despite `requestVideoFrameCallback` already driving frame-accurate subtitles.

### Changes made
1. **O(log N) WeakMap prefix-max binary search for `findActiveSubtitleCues` + gated `fallbackActiveCues` (`src/lib/subtitles.ts`, `src/lib/subtitles.test.ts`, `src/components/AnimeCinemaPlayer.tsx`)** (`performance` + `react-best-practices` `js-index-maps`)
   - Added WeakMap-cached `Float64Array` prefix-max `endSeconds` index (`subtitleCueLookupCache`) + rightmost binary search with safe fallback for small (`<= 16`) or unsorted arrays.
   - Real microbenchmark (2,000-cue overlapping ASS track, 3,600 frames at 60Hz around minute 20, identical `13,596` active hits): **`31.18 ms` (`8.66 µs/frame`) → `9.68 ms` (`2.69 µs/frame`) — 3.22× faster**.
   - Gated `fallbackActiveCues` in `AnimeCinemaPlayer.tsx` on `frameSyncedCues !== null` to skip redundant subtitle scans during active playback.
2. **Eliminated synchronous layout reads during render + rAF-coalesced cached-rect timeline scrubber + `React.memo(CinemaScrubberPreview)` (`src/components/AnimeCinemaPlayer.tsx`, `src/components/CinemaScrubberPreview.tsx`, `src/lib/stream-resilience.ts`, `src/lib/stream-resilience.test.ts`)** (`performance` + `react-best-practices` `js-batch-dom-css`, `rerender-memo`)
   - Memoized `partitionedActiveCues = useMemo(() => partitionActiveSubtitleCues(activeCues), [activeCues])`.
   - Replaced in-render `clientWidth` and `getBoundingClientRect()` subtitle measurements with reactive `videoStageBounds.width` and a post-paint `useEffect` updating `measuredSubtitleWidthRef` only when visible bottom cues, typography, or stage width change.
   - Cached timeline bounding rect (`timelineRectRef`, refreshed on `pointerenter`/`pointerdown`, invalidated on resize/leave/up), coalesced `pointermove` via `requestAnimationFrame` + pure `shouldCommitScrubHoverUpdate` sub-pixel jitter filter, and wrapped `CinemaScrubberPreview` in `React.memo`.
3. **Hidden-OSD `onTimeUpdate` throttling (4Hz → 1Hz) with instant reveal sync (`src/lib/stream-resilience.ts`, `src/lib/stream-resilience.test.ts`, `src/components/AnimeCinemaPlayer.tsx`)** (`react-best-practices` `rerender-derived-state` + `video-streaming-ux`)
   - Added pure `shouldCommitPlaybackTimeUpdate` (with unit tests): commits smoothly (~4–5Hz / `>= 0.2s`) when `osdVisible || isScrubbing`, and on integer-second boundaries or jumps (`>= 1s`) when the OSD is hidden—cutting hidden-OSD full-player re-renders by ~75% while preserving Skip Intro/Outro, Up Next, 80% prefetch, and resume accuracy.
   - Skipped `syncBufferedRange` during `onTimeUpdate` while `!osdVisible`, and added an `osdVisible` reveal `useEffect` that immediately syncs exact playhead and buffer bar when controls reappear.

### Verification
- Microbenchmark (`findActiveSubtitleCues`, 2,000 cues × 3,600 frames): **`31.18 ms → 9.68 ms` (3.22× faster)**, identical `13,596` cue hits.
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **489/489 passed, 0 failed** (`19` suites, `+3` new regression tests in `subtitles.test.ts` and `stream-resilience.test.ts`).
- Typecheck (`lint_applet` / `tsc --noEmit`): **0 errors**.
- Production build (`compile_applet` / `npm run build`): **succeeded**.
- Headless Chromium QA (`1440×900` + `1024×768`, Library + Spotlight + Cinema Preview `?autostart=1&cinemaPreview=1`):
  - Library `1440×900` (`CLS: 0`, `scrollWidth: 1440`) & Narrow `1024×768` (`scrollWidth: 1024`), Spotlight (`Ctrl+K` → `"Elden"` → 6 options → `Escape`) verified cleanly.
  - Cinema OSD (`/?autostart=1&cinemaPreview=1`): subtitle overlay rendered, 24-step scrubber `pointermove` sweep dispatched in **`1.90 ms`** total with `12:51 · Main Episode` preview and automatic subtitle lift (verified visually in screenshots), keyboard seek `ArrowRight` (`98 → 108`), OSD toggle `H → H` (`opacity 1 → 0 → 1`).
  - Console: **0 errors, 0 warnings**; `.playwright-cli/` cleaned up.

### Intentionally skipped
- Splitting `AnimeCinemaPlayer.tsx` (~5,800 lines) into separate subcomponents for top/bottom OSD bars: deferred to **Track E (Architecture & Simplification)** to keep Track B focused, surgical, and zero-churn.
- Out-of-domain ceremony skills (`entry-point-analyzer`, `seo`, `supply-chain-risk-auditor`, `audit-context-building`, multi-stage `security-audit`).

### Next recommended track
- **Track C (Cycle 5) — UX, Craft & Accessibility** (focused on Streaming OSD & Cinema Player ergonomics):
  1. Audit keyboard focus management, `aria-live` announcements, and contrast inside Cinema Player popovers (`CinemaSettingsMenu`, Episodes drawer, Chapters popover, Shortcuts overlay) at both `1440×900` and `1024×768`.
  2. Audit reduced-transparency (`prefers-reduced-transparency` / app toggle) and reduced-motion fallbacks on `.replay-cinema-glass` and `.replay-cinema-popover` controls over bright anime frames.
  3. Polish seek/buffering/translation HUD micro-states and touch/narrow-desktop OSD spacing (`< 1024px`) so controls never crowd or clip.

## 2026-12-26 — Track C (Cycle 5): UX, Craft & Accessibility — Streaming & Cinema OSD (`accessibility`, `apple-design`, `web-design-guidelines`)

### Why this track was chosen
- Directly queued after **Track B (Cycle 5)** and aligned with the user's focus on **streaming & Cinema OSD**.
- Evidence-first audit of the Cinema OSD (`AnimeCinemaPlayer.tsx`, `CinemaSettingsMenu.tsx`, `CinemaChaptersMenu.tsx`, `CinemaShortcutsSheet.tsx`, `CinemaVolumeCapsule.tsx`, `src/index.css`) uncovered 3 concrete, high-impact accessibility and craft defects:
  1. **Broken keyboard focus lifecycle & invalid ARIA semantics across all 4 OSD overlays:** opening Settings, Chapters, Episodes, or Shortcuts never moved focus inside the overlay; closing with `Escape` left focus stranded; `CinemaSettingsMenu` declared `role="menu"` around non-menuitem `role="switch"` children and dropped focus to `<body>` on subview navigation (`root ↔ speed/subtitles/audio/seek`); and direct overlay switches (`Settings → Chapters`) hit a `pointerdown`-vs-`click` focus-restore race.
  2. **Silent WAI-ARIA slider key leak & conditionally mounted `aria-live` HUD:** `CinemaVolumeCapsule` omitted `e.stopPropagation()` on `ArrowLeft`/`ArrowRight` and lacked `Home`/`End`/`PageUp`/`PageDown` keys, while `cinema-hud-feedback` mounted/unmounted its own `aria-live` node (frequently skipped by screen readers).
  3. **WCAG 2.2 AA contrast failures on Cinema OSD buttons & missing high-contrast glass fallbacks:** every solid blue white-text CTA/active row across Cinema OSD (`bg-[#0A84FF]` + `text-white`) measured **`3.65:1`** (failing `4.5:1`), `.replay-cinema-glass` tint (`0.36` alpha) washed out over stark white anime frames, secondary metadata (`text-white/45–50`) was dim, and `@media (prefers-contrast: more)` lacked opaque fallbacks for `.replay-cinema-glass` / `.replay-cinema-popover` / `.replay-media-glass`.

### Changes made
1. **Complete focus management & valid dialog semantics across all 4 Cinema OSD overlays (`src/components/AnimeCinemaPlayer.tsx`, `src/components/CinemaSettingsMenu.tsx`, `src/components/CinemaChaptersMenu.tsx`, `src/components/CinemaShortcutsSheet.tsx`)** (`accessibility` WCAG 2.1.1 / 2.4.3 / 4.1.2 + `apple-design`)
   - Switched `CinemaSettingsMenu` from invalid `role="menu"` to `role="dialog"` with `aria-pressed` on selectable options, and added focus-entry effects that focus the first visible control on open and on every `view` transition (`root ↔ subview`).
   - Added focus-entry to `[aria-current="true"]` (active chapter / active episode) in `CinemaChaptersMenu` and `AnimeCinemaPlayer`'s Episodes drawer (`role="dialog"`), plus `trapFocusKeydown` focus trapping in `CinemaShortcutsSheet` (`aria-modal="true"`).
   - Added `aria-haspopup="dialog"` on all 4 OSD overlay trigger buttons and tracked `activeCinemaOverlay` identity in `AnimeCinemaPlayer.tsx` so closing any overlay (including after switching directly between overlays) restores focus cleanly via `resolveRestoreFocusTarget`.
2. **Persistent `sr-only` Cinema live region & full WAI-ARIA Volume slider keyboard support (`src/lib/cinema-a11y.ts`, `src/lib/cinema-a11y.test.ts`, `src/components/CinemaVolumeCapsule.tsx`, `src/components/AnimeCinemaPlayer.tsx`)** (`accessibility` WCAG 4.1.3 / 2.1.1 + `web-design-guidelines`)
   - Added pure `formatCinemaLiveAnnouncement` and `computeVolumeSliderKeyTarget` with unit tests.
   - Mounted a persistent `sr-only` `role="status" aria-live="polite" aria-atomic="true"` node (`cinema-live-region`) while marking visual `cinema-hud-feedback` `aria-hidden="true"` to avoid dropped/duplicate announcements.
   - Wired `computeVolumeSliderKeyTarget` (`Arrow*`, `PageUp`/`PageDown`, `Home`/`End`) with `e.preventDefault()` + `e.stopPropagation()` in `CinemaVolumeCapsule` so volume adjustments never leak into timeline seek shortcuts.
3. **WCAG 2.2 AA `#0070E0` (`4.92:1`) contrast across Cinema OSD + high-contrast / bright-frame glass hardening (`src/index.css`, `src/lib/a11y-contrast.test.ts`, `src/components/AnimeCinemaPlayer.tsx`, `src/components/CinemaSettingsMenu.tsx`, `src/components/CinemaChaptersMenu.tsx`, `src/components/CinemaShortcutsSheet.tsx`)** (`accessibility` WCAG 1.4.3 / 1.4.11 + `apple-design` / `AGENTS.md`)
   - Upgraded all solid blue white-text controls/selected rows across Cinema OSD from `#0A84FF` (`3.65:1`) to `#0070E0` (`4.92:1`), lifted dim secondary OSD labels (`text-white/45–50` → `text-white/65–68`), and added an automated regression test in `src/lib/a11y-contrast.test.ts` forbidding `bg-[#0A84FF]` + `text-white` regressions.
   - Deepened `.replay-cinema-glass` base tint (`0.36 → 0.54` dark tint) for legibility over bright anime frames and added opaque `#121216` high-contrast fallbacks for `.replay-cinema-glass`, `.replay-cinema-popover`, and `.replay-media-glass` inside `@media (prefers-contrast: more)`.

### Verification
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **492/492 passed, 0 failed** (`19` suites, `+3` new tests in `cinema-a11y.test.ts` and `a11y-contrast.test.ts`).
- Typecheck (`lint_applet` / `tsc --noEmit`): **0 errors**.
- Production build (`compile_applet` / `npm run build`): **succeeded**.
- Headless Chromium visual & interactive QA (`1440×900` + `1024×768`):
  - Library (`1440×900` `overflowX: false`, Narrow `1024×768` `overflowX: false`) and Spotlight (`Ctrl+K` → `"Elden"` → `"Elden Ring"` → `Escape`) verified cleanly.
  - Cinema OSD (`/?autostart=1&cinemaPreview=1`):
    - Persistent `cinema-live-region` (`role="status"`, `aria-live="polite"`, `aria-atomic="true"`) announced `+10s` on `ArrowRight`.
    - Volume slider keys `Home` (`0`), `End` (`100`), `PageDown` (`90`), `ArrowLeft` (`85`) worked with `noLeak: true` on `cinema-timeline-scrubber`.
    - Settings (`role="dialog"`, focus entered popover → Speed subview kept focus inside with `rgb(0, 112, 224)` active row → 1st `Escape` returned to root → 2nd `Escape` restored focus to `cinema-settings-button`), direct `Settings → Chapters → Escape` switch restored focus cleanly to `cinema-chapters-button` (with active chapter row `rgb(0, 112, 224)`), Episodes drawer (`role="dialog"`, focused active `[aria-current="true"]` row → `Escape` restored to `cinema-episodes-button`), and Shortcuts sheet (`aria-modal="true"`, `Tab` trapped inside → `Escape` restored to `cinema-shortcuts-button`).
    - Reduced-transparency toggle resolved `.replay-cinema-glass` to solid `rgb(24, 24, 27)` with `backdropFilter: none`; Narrow `1024×768` Cinema OSD rendered with `overflowX: false` and crisp visual alignment across all 3 inspected screenshots.
  - Console: **0 errors, 0 warnings**; `.playwright-cli/` cleaned up.

### Intentionally skipped
- Decomposing `AnimeCinemaPlayer.tsx` (~5,850 lines) into separate OSD bar/overlay/playback hooks & subcomponents — deferred to **Track E (Cycle 5)** to keep Track C strictly scoped and zero-churn.
- Adding UI sound cues inside Cinema Player — intentionally kept silent (`data-no-ui-sound="true"`) so UI clicks never interrupt anime dialogue/soundtracks.

### Next recommended track
- **Track E (Cycle 5) — Architecture & Simplification** (`composition-patterns`, `code-simplifier`, `code-review`) — or **Track D (Cycle 5)** if auditing non-player tactile audio first:
  1. Decompose `AnimeCinemaPlayer.tsx` (~5,870 lines) by extracting cohesive, unit-testable playback/streaming/OSD hooks and top/bottom OSD bar subcomponents without changing behavior.
  2. Audit `CinemaSettingsMenu.tsx` (~1,200 lines) for duplicated button/row styling and subview composition patterns (`composition-patterns`).
  3. Review remaining large hooks/modules in the streaming pipeline (`useCinemaSubtitleTranslation`, `server/driveStreamRoutes.ts`) for high-leverage dead-code or complexity removal (`code-simplifier`).

## 2026-12-26 — Track E (Cycle 5): Architecture & Simplification — Streaming & Cinema OSD (`composition-patterns`, `code-simplifier`, `code-review`)

### Why this track was chosen
- Directly queued after **Track C (Cycle 5)** (Track D UI sound cues are intentionally muted inside Cinema Player via `data-no-ui-sound="true"` so clicks never interrupt anime audio).
- `src/components/AnimeCinemaPlayer.tsx` had reached **5,959 lines** mixing inline 3-layer spatial ASS subtitle rendering + post-paint measurement, the slide-over Episodes drawer + thumbnail fallback state, and 3 transient stage overlays (Error Recovery, Skip OP/ED/Recap, Up Next) inside one monolithic render tree, while `src/components/CinemaSettingsMenu.tsx` repeated identical row/option button markup and 4-level nested ternaries.

### Changes made
1. **Extracted memoized `CinemaSubtitleStage` (`src/components/CinemaSubtitleStage.tsx`, `src/components/AnimeCinemaPlayer.tsx`)** (`composition-patterns` + `code-simplifier`)
   - Encapsulated the 3-layer spatial ASS renderer (Positioned signs, Top cues, Bottom dialogue cues), its post-paint `getBoundingClientRect` width measurement effect (`subtitleOverlayRef`, `measuredSubtitleWidthRef`), scrubber collision-lift logic, and explicit `Record` style lookup tables (`SUBTITLE_FONT_CLASS_MAP`, `SUBTITLE_BOX_CLASS_MAP`, `SUBTITLE_RESTING_BOTTOM_PX_MAP`, replacing nested ternaries).
   - Wrapped in `React.memo` so unrelated OSD hover/state updates skip subtitle stage re-renders.
2. **Extracted memoized `CinemaEpisodesDrawer` & `CinemaStageOverlays` + pure OSD formatters (`src/components/CinemaEpisodesDrawer.tsx`, `src/components/CinemaStageOverlays.tsx`, `src/lib/cinema-a11y.ts`, `src/lib/cinema-a11y.test.ts`, `src/lib/a11y-contrast.test.ts`)** (`composition-patterns` + `code-simplifier` + `code-review`)
   - Moved the 217-line Apple TV+ slide-over Episodes drawer, its `drawerRef` focus-entry effect (`[aria-current="true"]`), and its `failedThumbIds` state out of `AnimeCinemaPlayer.tsx`.
   - Extracted explicit variant stage overlays (`CinemaErrorOverlay`, `CinemaSkipChapterPill`, `CinemaUpNextCard`) into `CinemaStageOverlays.tsx`, eliminating deep nested ternaries via pure unit-tested helpers `formatSkipChapterLabel`, `formatEpisodePlayingNowLabel` (also adding Japanese `'再生中'` parity), and `computeEpisodeResumeMetrics`.
   - Extended `a11y-contrast.test.ts` to guard `CinemaEpisodesDrawer.tsx` and `CinemaStageOverlays.tsx` against low-contrast solid `#0A84FF` white-text regressions.
   - Net reduction in `src/components/AnimeCinemaPlayer.tsx`: **`5,959 → 5,408` lines (-551 lines, removing 3 unused icon imports, 4 unused helper imports, 1 state hook, 3 refs, and 2 effects)**.
3. **Simplified `CinemaSettingsMenu.tsx` with composable `SettingsNavRow`, `SettingsSelectOption`, and `getSettingsSubviewTitle` (`src/components/CinemaSettingsMenu.tsx`)** (`composition-patterns` + `code-simplifier`)
   - Unified the 5 root navigation rows and 4 selectable option lists (Audio, Subtitles, Playback Speed, Seek Interval) into reusable typed primitives preserving every `data-testid`, `aria-pressed`, and `#0070E0` WCAG AA active state, and replaced the nested subview header ternary with an explicit `switch` helper.

### Verification
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **494/494 passed, 0 failed** (`19` suites, `+2` new tests in `cinema-a11y.test.ts` + extended contrast guard in `a11y-contrast.test.ts`).
- Typecheck (`lint_applet` / `tsc --noEmit`): **0 errors**.
- Production build (`compile_applet` / `npm run build`): **succeeded**.
- Headless Chromium visual & interactive QA (`1440×900` + `1024×768`):
  - Library (`1440×900` & `1024×768`, `overflowX: false`) and Spotlight (`Ctrl+K` → `"Elden"` → `"Elden Ring"` → `Escape`) verified cleanly.
  - Cinema Player (`/?autostart=1&cinemaPreview=1`):
    - `CinemaSubtitleStage` rendered cue at `bottom: 176px`, lifted smoothly to `bottom: 236px` with `cinema-scrubber-preview` on hover, and toggled off/on via `C`.
    - `CinemaEpisodesDrawer` opened with `role="dialog"`, focused active `[aria-current="true"]` row (`Playing now`, `rowCount: 2`), visually verified in screenshot, and restored focus to `cinema-episodes-button` on `Escape`.
    - `CinemaSettingsMenu` rendered all 5 nav rows cleanly, applied `1.25×` speed, closed & restored focus to `cinema-settings-button`, displayed `Playback speed 1.25×` on reopen (visually verified in screenshot), and `1024×768` rendered with `overflowX: false`.
  - Console: **0 errors, 0 warnings**; `.playwright-cli/` cleaned up.

### Intentionally skipped
- Splitting `AnimeCinemaPlayer.tsx`'s core HLS/fMP4 streaming `useEffect` in the same pass — deferred to keep the diff strictly modular and zero-risk for playback/seeking state machines.
- Track D (UI Sound Design) inside Cinema Player — intentionally muted (`data-no-ui-sound="true"`).

### Next recommended track
- **Track F (Cycle 5) — Practical Security & Resilience** (`security-review`, `best-practices`, `RESOURCE-EXHAUSTION-AND-AVAILABILITY.md`, `CLIENT-SIDE.md`) — focused on streaming & OSD endpoints:
  1. Audit `server/driveStreamRoutes.ts`, `server/hlsSessionManager.ts`, and `server/subtitleTranslateRoutes.ts` for concurrent FFmpeg session/process caps, subtitle upload/fetch byte limits, and ticket/session eviction under burst traffic.
  2. Audit external subtitle file import (`validateExternalSubtitleFile` / `parseSubtitlesToCues`) and Drive thumbnail/metadata URLs for malformed input / oversized payload / DoS resilience (`CLIENT-SIDE.md`).
  3. Verify `server.ts` streaming route rate limiting, timeout cleanup, and safe error responses (no internal path or token leaks).

## 2026-12-26 — Track F (Cycle 5): Practical Security & Resilience — Streaming & Cinema OSD (`security-review`, `best-practices`, `RESOURCE-EXHAUSTION-AND-AVAILABILITY`)

### Why this track was chosen
- Directly queued after **Track E (Cycle 5)** to complete Cycle 5 across streaming & Cinema OSD surfaces (`server/driveStreamRoutes.ts`, `server/driveMediaCache.ts`, `server/hlsSessionManager.ts`, `server/apiSecurity.ts`, `src/lib/subtitles.ts`).
- Evidence-first audit uncovered three confirmed high-impact resilience and safety gaps: (1) exponential regex backtracking in `RAW_ASS_DRAWING_PATH_PATTERN` (measured **10.9 seconds** on a 114-byte crafted ASS line `n=18`, freezing the browser tab on untrusted `.ass` files); (2) HLS routes bypassing `MAX_CONCURRENT_PROBES`, `ffprobe` stderr pipe deadlock risk, unbounded `transcodeTimingWaiters` / `crcBuffer`, and missing stall/total timeouts on background Drive disk cache downloads; and (3) unredacted FFmpeg stderr tails / upstream fetch errors logged to server console on routes passing Google Drive `Authorization: Bearer` headers.

### Changes made
1. **Linear-time ASS vector-drawing detector & direct-entry input clamping (`src/lib/subtitles.ts`, `src/lib/subtitles.test.ts`)** (`security-review` + `RESOURCE-EXHAUSTION-AND-AVAILABILITY`)
   - Replaced backtracking `RAW_ASS_DRAWING_PATH_PATTERN` with pure O(n) token parser `isRawAssDrawingPath()` (zero nested quantifiers; evaluates adversarial `n=2500` input in `< 5ms` instead of hanging indefinitely at `n=22`).
   - Wired `clampSubtitleText(rawContent)` directly into `parseAssToCues()` so direct callers also inherit the 4M-char ceiling.
2. **Streaming concurrency, pipe-deadlock, waiter-map, and download-stall bounds (`server/driveStreamRoutes.ts`, `server/driveMediaCache.ts`, `server/auditHardening.test.ts`, `server/driveMediaCache.test.ts`)** (`RESOURCE-EXHAUSTION-AND-AVAILABILITY` + `best-practices`)
   - Added shared `canAdmitDriveProbe()` guard and enforced `MAX_CONCURRENT_PROBES` consistently across `/api/drive/probe/:ticket`, `/api/drive/hls/:ticket/playlist.m3u8`, and `/api/drive/hls/:ticket/seg_:index.ts` (returning `503` + `Retry-After: 2` cleanly when saturated) with explicit async rejection guards.
   - Drained `probe.stderr.resume()` inside `probeDriveEntry()` so noisy MKVs cannot deadlock `ffprobe` on a full 64KB stderr pipe.
   - Bounded `crcBuffer` (`4096` chars) and `transcodeTimingWaiters` (`128` total / `8` per key) in `driveStreamRoutes.ts`; added a `20s` connect timeout and error-body cancellation on `GET /api/drive/stream/:ticket`.
   - Added configurable `stallTimeoutMs` (`45s` default) + `downloadTimeoutMs` (`10m` default) and FIFO-bounded `skippedFiles` (`200` max) in `DriveMediaCache` so stalled upstream transfers abort cleanly and remove orphan `.part` files.
3. **Credential & signed-URL redaction for streaming diagnostic logs (`server/apiSecurity.ts`, `server/driveStreamRoutes.ts`, `server/hlsSessionManager.ts`, `server/auditHardening.test.ts`)** (`security-review`)
   - Added pure `redactSensitiveLogText()` stripping `Authorization: Bearer ...`, standalone `Bearer ...`, and signed URL query params (`access_token`, `token`, `api_key`, `key`, `signature`, `sig`, `auth`), and applied it across all FFmpeg `stderrTail` and Drive stream error log call sites.

### Verification
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **498/498 passed, 0 failed** (`20` suites, `+4` new security/resilience tests across `subtitles.test.ts`, `auditHardening.test.ts`, and `driveMediaCache.test.ts`).
- Typecheck (`lint_applet` / `tsc --noEmit`): **0 errors**.
- Production build (`compile_applet` / `npm run build`): **succeeded**.
- Live API boundary probes (`11/11` endpoints on restarted `http://localhost:3000`):
  - Missing/malformed auth, traversal `fileId`, whitespace token, malformed JSON, invalid HLS/probe/timing/autosync tickets, and non-object translate body all returned clean `400`/`401` JSON with `X-Content-Type-Options: nosniff`, `RateLimit-Limit`, `Cache-Control: private, no-store` on auth routes, and **0 stack-trace/path/token leaks**.
- Headless Chromium QA (`1440×900` & `1024×768`):
  - Library (`All Games`), Spotlight (`Ctrl+K` / `Escape`), and Cinema Player (`/?autostart=1&cinemaPreview=1`, subtitle stage + CC toggle at `1440×900` and `1024×768`) all verified with **0 console errors, 0 warnings**; `.playwright-cli/` cleaned up.

### Intentionally skipped
- Restricting `GET /api/drive/hls/:ticket/seg_:index.ts` to the stricter `media_strict` (`72/min`) rate-limit bucket: intentionally kept in `media_burst` (`140/min`) because normal 3s-segment HLS playback + seeking legitimately bursts segment fetches, while `HLS_MAX_CONCURRENT_WORKERS = 3` and `canAdmitDriveProbe()` bound actual CPU/FFmpeg work.
- Full multi-stage `security-audit` / `supply-chain-risk-auditor` ceremony (explicitly excluded for focused incremental passes).

### Next recommended track
- Cycle 5 completed cleanly. Start **Cycle 6** with **Track A — Reliability & Edge Cases** (`find-bugs`, `sharp-edges`, `systematic-debugging`) focused on streaming & OSD state transitions:
  1. Audit rapid episode switching & seek-while-loading cancellation races in `AnimeCinemaPlayer.tsx` (`hls.js` detach/reattach, pending `transcode-timing` fetch, and subtitle backfill merge order when switching tracks mid-stream).
  2. Audit `CinemaSubtitleStage` + `useCinemaSubtitleTranslation` edge cases during track switches, sync-offset changes, and offline/rate-limited translation retries.
  3. Audit `AnimeCinemaPlayer.tsx` PiP / Fullscreen / Watch-Together / resume-position persistence edge cases when closing the player immediately after a seek.

## 2026-12-26 — Track A (Cycle 6): Reliability & Edge Cases — Streaming & Cinema OSD (`find-bugs`, `sharp-edges`, `systematic-debugging`)

### Why this track was chosen
- Directly queued as the start of **Cycle 6** after completing **Track F (Cycle 5)**, targeting high-impact silent state-machine bugs in Cinema Player streaming, seeking, resume persistence, and live subtitle translation.
- Evidence-first source audit of `AnimeCinemaPlayer.tsx` and `useCinemaSubtitleTranslation.ts` surfaced three reproducible edge-case defects (in addition to the earlier streaming ASS duplicate-key fix `ass-68-44410` in `subtitles.ts` / `CinemaSubtitleStage.tsx`):
  1. **Stale/lost resume timestamps on seek-then-close, restart-then-close, local episodes, PiP exit & tab close:** `latestPlaybackRef.current` was only written in `<video onTimeUpdate>` and episode reset—never in `seekToTime`, `seekBy`, `commitColdTranscodeSeek`, or `restartEpisode`—so closing immediately after seeking or restarting saved the stale pre-seek timestamp (or dropped it if `ended === true`); local episodes omitted `flushCurrentResume()` in cleanup; `handleExitPlayer` left Picture-in-Picture windows orphaned; and tab reloads/closes lacked a `pagehide` flush.
  2. **Rapid multi-tap relative seeks collapsing mid-HLS buffer & stuck scrubber on `pointercancel`:** `seekBy` read `video.currentTime` directly even while `video.seeking` was true or an HLS segment was still loading, collapsing rapid `+10s` taps; and `cinema-timeline-scrubber` had no `onPointerCancel` handler, leaving `isScrubbing` permanently `true` (freezing timeline updates and OSD auto-hide) if touch/trackpad gestures cancelled mid-drag.
  3. **Cross-mode subtitle translation cache poisoning, `429 Retry-After` bypass on chunk wakes & stalled offline recovery:** the translation worker effect omitted `audioAssistedTranslation` from its deps and read `audioAssistedTranslationRef.current` *after* `await fetch(...)`, allowing an in-flight text-only batch to poison the `{ audioAssisted: true }` cache when toggled mid-flight; `waitUntilWoken(retryBackoffMs)` let progressive subtitle chunks/seeks bypass server `Retry-After` cooldowns; and `pausedOnError` had no `window` `'online'` auto-recovery listener.

### Changes made
1. **Normalized playback resume snapshots, local-episode flush, `pagehide` flush & PiP cleanup (`src/lib/stream-resilience.ts`, `src/lib/stream-resilience.test.ts`, `src/components/AnimeCinemaPlayer.tsx`)** (`find-bugs` + `systematic-debugging`)
   - Added pure `createPlaybackSnapshot` and `shouldFlushEpisodeResume` with unit tests; wired `syncLatestPlaybackSnapshot` across `seekBy`, `seekToTime`, `commitColdTranscodeSeek`, and `restartEpisode` (clearing `ended` on seek and setting `0` on restart).
   - Added `flushCurrentResume()` to local-episode cleanup, registered a `pagehide` flush while the player is open, and exited active `document.pictureInPictureElement` in `handleExitPlayer`.
2. **Rapid multi-tap seek chaining & `pointercancel` scrubber recovery (`src/lib/hls-recovery.ts`, `src/lib/hls-recovery.test.ts`, `src/components/AnimeCinemaPlayer.tsx`)** (`find-bugs` + `sharp-edges`)
   - Added pure `resolveSeekByBaseTime` (`RAPID_SEEK_CHAIN_WINDOW_MS = 1200ms`) with unit tests so rapid relative seeks while `<video>` is seeking or buffering accumulate cleanly (`+10s → +20s → +30s`) while following live `video.currentTime` once settled.
   - Added `handleTimelinePointerCancel` (`onPointerCancel`) on `cinema-timeline-scrubber` to cleanly release pointer capture, cancel rAF hover work, and reset `isScrubbing`.
3. **Mode/track-scoped translation commit guard, uninterruptible `429` cooldown & `online` auto-resume (`src/lib/subtitle-translator.ts`, `src/lib/subtitle-translator.test.ts`, `src/hooks/useCinemaSubtitleTranslation.ts`)** (`find-bugs` + `systematic-debugging` + `sharp-edges`)
   - Added pure `shouldCommitTranslationBatchResult` and `computeRemainingRateLimitCooldownMs` with unit tests.
   - Added `audioAssistedTranslation` to the translation worker dependency array, snapshotted session episode/track/mode before `fetch`, enforced `liveTranslateRateLimitUntilRef` via `sleepUninterruptible` across chunk/seek wakes, and added a `window` `'online'` listener to clear transient errors and resume translation automatically on reconnect.

### Verification
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **503/503 passed, 0 failed** (`20` suites, `+3` new tests in `stream-resilience.test.ts`, `hls-recovery.test.ts`, and `subtitle-translator.test.ts`, plus `+2` from the preceding `ass-68-44410` duplicate-key fix in `subtitles.test.ts`).
- Typecheck (`lint_applet` / `tsc --noEmit`): **0 errors**.
- Production build (`compile_applet` / `npm run build`): **succeeded**.
- Headless Chromium QA (`1440×900` Light & Dark + `1024×768` Narrow):
  - Cinema Player (`/?autostart=1&cinemaPreview=1`): 3 rapid `ArrowRight` taps accumulated cleanly **`98 → 128`** (`+30s` burst visually confirmed), `pointerdown` → `pointercancel` on `cinema-timeline-scrubber` cleanly released scrubbing state, `C` toggled subtitles off/on cleanly, and pressing `Escape` immediately after seeking flushed `replay:player-resume:v1` (`positionSeconds: 128, durationSeconds: 1440`).
  - Library (`1440×900` Dark `overflow: false`, `1024×768` Light `overflow: false`) and Spotlight (`Ctrl+K` → `"Elden"` → 8 options → `Escape`) verified cleanly with **0 console errors, 0 warnings**; `.playwright-cli/` cleaned up.

### Intentionally skipped
- Refactoring `AnimeCinemaPlayer.tsx`'s large HLS/fMP4 attachment `useEffect` into a standalone hook (kept Track A strictly surgical; structural extractions belong in Track E).
- Out-of-domain ceremony skills (`entry-point-analyzer`, `seo`, `supply-chain-risk-auditor`, `audit-context-building`, multi-stage `security-audit`).

### Next recommended track
- **Track B (Cycle 6) — Performance & Web Vitals** (`performance`, `react-best-practices`, `core-web-vitals`, `fix-layout-shift`) focused on Streaming & Cinema OSD:
  1. Audit `AnimeCinemaPlayer.tsx` OSD render cost during playback (`CinemaVolumeCapsule`, `CinemaScrubberPreview`, `CinemaChaptersMenu`, and top/bottom control bars) for unmemoized callbacks/objects causing wasted subcomponent re-renders on `1Hz`/`4Hz` ticks.
  2. Audit HLS/subtitle startup waterfall (`requestDriveStreamSession` → `probeDriveMediaInfo` → subtitle stream → first translation batch) for avoidable sequential latency or duplicate network fetches.
  3. Profile production bundle chunks (`dist/assets/`) and Cinema Player mount INP / CLS in headless Chromium.

## 2026-12-26 — Track B (Cycle 6): Cinema OSD Memoization + Opt-in Multi-User Community & Scoped Google Drive Gifting (`react-best-practices`, `performance`, `firebase-integration-rpc`, `frontend-design`)

### Why this pass was executed
Executed Track B (Cycle 6) targeting Streaming OSD render cost during playback, alongside the user's request for an opt-in multi-user Community mode (strictly OFF by default to protect REPLAY's local-first private identity) featuring MAL-style public profiles, anime reviews/comments, and scoped single-anime Google Drive gifting with an Apple-style Gift Reveal Ceremony.

### Changes made
1. **Cinema OSD memoization & prop stabilization (`src/components/CinemaVolumeCapsule.tsx`, `src/components/CinemaChaptersMenu.tsx`, `src/components/CinemaSettingsMenu.tsx`, `src/components/AnimeCinemaPlayer.tsx`)** (`react-best-practices` + `performance`)
   - Wrapped `CinemaVolumeCapsule`, `CinemaChaptersMenu`, and `CinemaSettingsMenu` in `React.memo`.
   - Extracted 6 stable `useCallback` handlers in `AnimeCinemaPlayer.tsx` (`handleCloseChaptersMenu`, `handleCloseSettingsMenu`, `handleResetSubtitleOffsetAndStatus`, `handleTriggerRunAutoSync`, `handleRequestLoadSubtitleFile`, `handleOpenShortcutsFromMenu`) and passed `currentTime={chaptersOpen ? Math.floor(currentTime) : 0}` to `CinemaChaptersMenu` so `4Hz` playback ticks never reconcile closed OSD menus or the volume capsule.
2. **Hardened Firestore schema, rules & zero-bloat REST client (`firebase-blueprint.json`, `firestore.rules`, `src/lib/firestore-rest.ts`, `src/lib/community.ts`, `src/lib/community-firestore.ts`, `src/lib/community.test.ts`)** (`firebase-integration-rpc`)
   - Added `/communityProfiles/{userId}`, `/animeReviews/{reviewId}`, and `/animeGifts/{giftId}` to `firebase-blueprint.json` and hardened `firestore.rules` (deployed via `fax.DeployRules`) enforcing PII-free public profiles, explicit `isPublic == true` gating, strict `hasAll`/`hasOnly` blueprints, sender/recipient-only gift visibility, terminal-state locking on `accepted`/`declined` gifts, and `request.time` timestamp integrity.
   - Extended `src/lib/firestore-rest.ts` with `runFirestoreQuery` (`:runQuery`) and `deleteFirestoreDocument` — zero extra npm packages and zero `@firebase/firestore` bundle bloat.
   - Added pure domain logic and 8 unit tests in `src/lib/community.test.ts`.
3. **Strictly Opt-In Local-First Onboarding, Settings & Lazy-Loaded Community + Apple Gift Reveal UI (`OnboardingWizard.tsx`, `SystemSettingsDialog.tsx`, `Sidebar.tsx`, `GameDetailView.tsx`, `CommunityHubView.tsx`, `AnimeCommunityReviewsSection.tsx`, `SendAnimeGiftDialog.tsx`, `AppleGiftRevealModal.tsx`, `App.tsx`, `src/lib/icons.tsx`)** (`frontend-design` + `performance`)
   - Added Step 0 **"Privacidade e modo de uso"** choice in `OnboardingWizard.tsx` (**Local-First Privado · Padrão** selected by default vs **Comunidade REPLAY · Opcional**) and a dedicated **Community** tab in `SystemSettingsDialog.tsx` (`⌘,`).
   - Lazy-loaded all 4 Community UI components + `community-firestore.ts`; verified `dist/index.html` preloads ZERO Community chunks on cold boot and Local-First default renders zero social UI and zero Community Firestore reads.
   - Built `AppleGiftRevealModal` (monochrome Liquid Glass + satin cross-ribbon + Apple Blue seal → spring unwrap → anime cover & personal note → scoped single-anime Drive link with `prefers-reduced-motion` support) and `SendAnimeGiftDialog` for gifting strictly one anime's Drive folder.

### Verification
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **511/511 passed, 0 failed** (`+8` new tests in `src/lib/community.test.ts`).
- Typecheck (`lint_applet` / `tsc --noEmit`): **0 errors**.
- Production build (`compile_applet`): **succeeded**; `dist/index.html` confirmed zero eager Community chunks.
- Firestore security rules (`fax.DeployRules`): **deployed cleanly**.
- Headless Chromium QA (`1440×900` Light & Dark + `1024×768` Narrow):
  - Default boot (`/?autostart=1`): confirmed `hasCommunitySidebarDefault: false`, zero social UI clutter.
  - Onboarding (`/?onboarding=1`): confirmed Local-First Privado selected by default (`aria-pressed="true"`).
  - Gift Reveal Ceremony (`/?autostart=1&giftPreview=1`): verified sealed box → unwrap animation → crisp anime cover & scoped Drive guarantee → accepted into library.
  - Settings (`Comunidade` tab toggle ON) → Sidebar `Comunidade` with pending gift badge → Community Hub (`Members`, `Reviews`, `Drive Gifts`) at `1440×900` Dark and `1024×768` Light with **0 console errors, 0 warnings**.

### Intentionally skipped
- Automatic Drive ACL mutation via Google Drive `permissions.create` API (kept Drive OAuth scope strictly read-only `drive.readonly` so users retain full manual control over sharing a single anime folder via the 1-click Google Drive share shortcut).
- Refactoring HLS/subtitle startup waterfall inside `AnimeCinemaPlayer.tsx` (queued for next Track B / Track E pass).

### Next recommended track
- **Track C (Cycle 6) — UX, Craft & Accessibility** (`accessibility`, `apple-design`, `impeccable`) or **Track B follow-up**:
  1. Audit keyboard focus trapping and screen-reader announcements across `CommunityHubView`, `SendAnimeGiftDialog`, and `AppleGiftRevealModal`.
  2. Audit HLS/subtitle startup waterfall (`requestDriveStreamSession` → `probeDriveMediaInfo` → subtitle stream) for parallelization opportunities.
  3. Add member profile deep-linking (`?community=@handle`) and optional unread gift notification toast on sign-in when Community mode is enabled.

## 2026-12-26 — Track C (Cycle 6): UX, Craft & Accessibility — Community, Gifting & Modal Focus (`accessibility`, `apple-design`, `web-design-guidelines`)

### Why this track was chosen
- Directly queued after **Track B (Cycle 6)** to bring the newly shipped opt-in Community Hub, Drive Gifting dialog, Anime Reviews section, and Apple-style Gift Reveal Ceremony up to the exact same WCAG 2.2 AA & keyboard ergonomics bar as the core REPLAY library and Cinema Player.
- Evidence-first audit caught concrete accessibility and behavioral defects: `AppleGiftRevealModal` lacked a keyboard focus trap, background `inert` isolation, shortcut blocking, and screen-reader live announcements — and updating `gift.status` (`pending → opened`) during unwrap triggered its `[open, gift]` reset effect, cancelling the unwrap animation mid-flight; `CommunityHubView` lacked roving `ArrowLeft`/`ArrowRight`/`Home`/`End` tablist keyboard navigation, `tabpanel` semantics, search empty-state feedback, `Escape` member-panel dismiss, and had a `< 24px` Close target plus a Dark-mode `3.65:1` (`--accent`) white-text pill; and `SendAnimeGiftDialog` / `AnimeCommunityReviewsSection` missed form label associations and `>= 24px` spoiler targets.

### Changes made
1. **Modal Focus Trap, Unwrap Race Fix, Background `inert` & Live Announcements (`src/lib/a11y-focus.ts`, `src/lib/a11y-focus.test.ts`, `src/components/AppleGiftRevealModal.tsx`, `src/App.tsx`)** (`accessibility` WCAG 2.1.2 / 2.4.3 / 4.1.2 / 4.1.3 + `apple-design` §16)
   - Added pure, unit-tested `resolveFocusTrapNavigation` and `resolveRovingTabIndex` helpers in `src/lib/a11y-focus.ts`.
   - Wired full `Tab`/`Shift+Tab` modal focus trapping, initial focus on `Open Gift`, post-unwrap focus handoff onto `Add to My Library` (via `onAnimationStart` after `AnimatePresence mode="wait"` mounts the revealed stage), safe focus restoration on close, `aria-labelledby`, and `sr-only aria-live="polite"` announcements in `AppleGiftRevealModal.tsx`.
   - Scoped the modal's stage-reset effect to `[open, giftId]` (instead of the `gift` object identity) so `onMarkOpened` (`pending → opened`) never cancels the unwrap timer or snaps the modal back to `'sealed'`.
   - Added `giftDialogState.open` and `activeGiftReveal !== null` to `hasBlockingOverlay` and `activeGiftReveal !== null` to `isShellObscured` (`inert` + `aria-hidden="true"` on the background shell and skip link) in `src/App.tsx`.
2. **WAI-ARIA Roving Tabs, Member Panel `Escape` Wayfinding, Search Empty State & Opt-in `?community=@handle` Deep-Linking (`src/lib/community.ts`, `src/lib/community.test.ts`, `src/components/CommunityHubView.tsx`, `src/App.tsx`)** (`accessibility` WCAG 2.1.1 / 2.5.8 / 4.1.2 + `apple-design` §16)
   - Added pure `parseCommunityDeepLink` and `buildCommunityProfileShareUrl` supporting `?community=@handle`, `?community=reviews`, and `?community=gifts` while staying strictly inert whenever Community mode is OFF (preserving Local-First privacy).
   - Upgraded `CommunityHubView`'s `role="tablist"` with roving `tabIndex`, `ArrowLeft`/`ArrowRight`/`Home`/`End` keyboard switching, `aria-controls` / `role="tabpanel"` / `aria-labelledby` wiring, `aria-pressed` on member cards, `Escape` panel dismissal with focus return, a clear empty-search state with reset action, and `min-h-[28px]` Close & Reveal targets.
3. **WCAG 2.2 AA Contrast & Form Accessibility Across Community/Gifting (`src/components/CommunityHubView.tsx`, `src/components/Sidebar.tsx`, `src/components/SendAnimeGiftDialog.tsx`, `src/components/AnimeCommunityReviewsSection.tsx`, `src/lib/a11y-contrast.test.ts`)** (`accessibility` WCAG 1.4.3 / 2.4.7 / 2.5.8 / 3.3.2)
   - Upgraded `CommunityHubView`'s `Sign in with Google` pill and `Sidebar`'s pending-gift count badge from `bg-[var(--accent)]` (`3.65:1` in Dark mode) to `bg-[var(--accent-solid)]` (`4.92:1` WCAG 2.2 AA) and extended `a11y-contrast.test.ts` to guard all 4 Community/Gifting components against regressions.
   - Associated `SendAnimeGiftDialog`'s recipient search `<label htmlFor>` + `role="listbox"`/`role="option"` semantics, added explicit `aria-label` on `AnimeCommunityReviewsSection`'s review `<textarea>`, upgraded checkbox/spoiler `Reveal` targets to `min-h-[28px]`, and added consistent `focus-visible:ring-2` rings.

### Verification
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **515/515 passed, 0 failed** (`+4` new tests across `a11y-focus.test.ts`, `community.test.ts`, and `a11y-contrast.test.ts`).
- Typecheck (`lint_applet` / `tsc --noEmit`): **0 errors**.
- Production build (`compile_applet`): **succeeded**.
- Headless Chromium QA (`1440×900` Light & Dark + `1024×768` Narrow):
  - `AppleGiftRevealModal` (`/?autostart=1&giftPreview=1`): verified `shellInert: true`, `initialFocusTestId: "gift-reveal-open-button"`, `trappedAfter6Tabs: true`, keyboard `Enter` unwrap → `stage: "revealed"`, `liveText: "Gift revealed: Sousou no Frieren, from Hana Kobayashi."`, `focusAfterUnwrapTestId: "gift-reveal-accept-button"` (visible focus ring confirmed in screenshot), and `Escape` cleanly restored shell (`shellStillInert: false`).
  - Privacy gate: `/?autostart=1&community=@hana_cinema` stayed blocked (`communityBlockedWhenLocalFirst: true`) while Local-First default was active.
  - Opt-in Community Hub (`/?autostart=1&community=@hana_cinema`): opened directly to `Hana Kobayashi` (`closeBtnHeight: 28`, `badgeBg: rgb(0, 112, 224)`), `Escape` dismissed panel and restored focus to `community-member-card-hana_cinema`, `ArrowRight`/`Home` switched WAI-ARIA tabs cleanly, empty search state & reset worked, and both `1440×900` Dark and `1024×768` Light had `overflowX: false`.
  - Critical regressions (Library, Spotlight `Ctrl+K`, Cinema Player `/?autostart=1&cinemaPreview=1`): all passed with **0 console errors, 0 warnings**; `.playwright-cli/` cleaned up.

### Intentionally skipped
- Refactoring `SystemSettingsDialog.tsx` / `OnboardingWizard.tsx` decorative accent icons (`bg-[var(--accent)]` icon badges) outside the Community/Gifting scope — kept diff strictly focused on Track C high-impact gaps with zero churn.
- HLS/subtitle startup waterfall parallelization in `AnimeCinemaPlayer.tsx` — queued for Track E (Architecture & Simplification) / next Track B pass.

### Next recommended track
- **Track E (Cycle 6) — Architecture & Simplification** (`composition-patterns`, `code-simplifier`, `code-review`):
  1. Extract the Community + Drive Gifting state/actions (~220 lines) from `src/App.tsx` (~4,880 lines) into a dedicated `useCommunityState` hook so `App.tsx` stays lean and Community logic is cleanly isolated.
  2. Extract the HLS/fMP4 streaming startup waterfall in `src/components/AnimeCinemaPlayer.tsx` into a cohesive hook and evaluate parallelizing `probeDriveMediaInfo` with stream session setup where safe.
  3. Audit `src/components/CommunityHubView.tsx` (740+ lines) for lightweight subcomponent extraction (`CommunityMemberPanel` / `CommunityGiftsTab`) if it simplifies readability without over-fragmenting.

## 2026-12-26 — Track E (Cycle 6): Architecture & Simplification — Community Workspace Hook, Memoized CinemaTopBar & Shared Spoiler Gate (`composition-patterns`, `code-simplifier`, `code-review`)

### Why this track was chosen
- Directly queued after **Track C (Cycle 6)** to reduce structural bloat in the two largest files in the app (`src/App.tsx` at 4,889 lines and `src/components/AnimeCinemaPlayer.tsx` at 5,490 lines) and eliminate duplicated UI patterns across the new opt-in Community components without destabilizing playback timing or violating Local-First lazy-loading invariants.

### Changes made
1. **Extracted `useCommunityWorkspace` Hook & Unit-Tested Pure Community Helpers (`src/hooks/useCommunityWorkspace.ts`, `src/lib/community.ts`, `src/lib/community.test.ts`, `src/App.tsx`)** (`composition-patterns` + `code-simplifier` + `test-driven-development`)
   - Extracted pure, unit-tested `buildOwnCommunityProfileSnapshot`, `mergeCommunityProfiles`, and `findMatchingAnimeForGift` into `src/lib/community.ts` (eliminating duplicate gift-to-library anime matching logic and adding 3 targeted unit tests in `src/lib/community.test.ts`).
   - Moved ~530 lines of opt-in Community & Scoped Google Drive Gifting state, memos, effects (`?giftPreview=1`, `?community=@handle`, refresh), and Firestore/local action handlers out of `src/App.tsx` (`4,889 → 4,359` lines) into `src/hooks/useCommunityWorkspace.ts`, while keeping `community-firestore.ts` strictly dynamically imported (`dist/index.html` preloads ZERO Community/Firestore chunks).
   - Removed a duplicate `bumpDriveLinkVersion` helper by reusing the existing callback cleanly and ordering `driveMatchesByItemId` + `useCommunityWorkspace` cleanly ahead of `hasBlockingOverlay`.
2. **Extracted Memoized `CinemaTopBar` Subcomponent (`src/components/CinemaTopBar.tsx`, `src/components/AnimeCinemaPlayer.tsx`)** (`composition-patterns` + `code-simplifier`)
   - Extracted the top Apple TV / macOS Tahoe Liquid Glass capsule bar (`close`, `fullscreen`, `PiP`, `video fit`, `switch to direct`, `CinemaVolumeCapsule`, `mark watched`) out of `AnimeCinemaPlayer.tsx` (`5,490 → 5,399` lines) into a `React.memo`-wrapped `CinemaTopBar` component receiving zero high-frequency `currentTime`/`hoverTime` props, backed by memoized `topBarLabels` and stable callbacks.
   - Removed 9 top-bar-only icon/component imports from `AnimeCinemaPlayer.tsx`.
3. **Unified Shared Spoiler Notice & Flattened Nested Ternaries (`src/components/CommunitySpoilerNotice.tsx`, `src/components/CommunityHubView.tsx`, `src/components/AnimeCommunityReviewsSection.tsx`)** (`code-simplifier` + `code-review`)
   - Replaced duplicated spoiler-hidden gate markup across `CommunityHubView.tsx` and `AnimeCommunityReviewsSection.tsx` with a single `CommunitySpoilerNotice` component (`>= 28px` touch target, WCAG 2.2 AA focus rings, consistent `pt-BR`/`ja`/`en` labels).
   - Flattened deeply nested 3-level locale ternaries in `AnimeCommunityReviewsSection.tsx` into explicit helper expressions.

### Verification
- Unit tests (`npx --yes tsx --test src/lib/*.test.ts server/*.test.ts`): **518/518 passed, 0 failed** (`+3` new unit tests in `src/lib/community.test.ts`).
- Typecheck (`lint_applet` / `tsc --noEmit`): **0 errors**.
- Production build (`compile_applet`): **succeeded** (`dist/index.html` verified `CLEAN_ZERO_COMMUNITY_PRELOADS` — zero Community/Firestore chunks preloaded).
- Headless Chromium QA (`1440×900` & `1024×768`, screenshots visually inspected & `.playwright-cli/` cleaned):
  - Default Local-First Library (`/?autostart=1`): `hasCommunitySidebar: false`, `overflowX: false`, Spotlight `Ctrl+K` opens & `Escape` closes cleanly.
  - Opt-in Community Hub (`/?autostart=1&community=@hana_cinema`): `hubOpen: true`, `memberPanelOpen: true`, `overflowX: false`, roving `ArrowRight` switched to `Reviews` tab (`aria-selected="true"`).
  - Gift Reveal Ceremony (`/?autostart=1&giftPreview=1`): keyboard `Enter` unwrapped and focused `gift-reveal-accept-button`, `overflowX: false`.
  - Cinema Player (`/?autostart=1&cinemaPreview=1`): extracted `CinemaTopBar` rendered all controls cleanly (`hasClose`, `hasFullscreen`, `hasFitToggle`, `hasMarkWatched`), `?` opened shortcuts sheet (`true`), `overflowX: false` at `1440×900` and `1024×768`.
  - Browser console across all flows: **0 errors, 0 warnings**.

### Intentionally skipped
- Splitting the HLS/fMP4 streaming state machine inside `AnimeCinemaPlayer.tsx` in the same pass — deferred to keep Track E zero-risk and avoid touching delicate seek/audio-track timing without a dedicated reliability harness.
- Splitting `CommunityHubView.tsx` into multiple single-use tab files — kept tabs cohesive inside one clear 790-line view and only extracted genuinely shared `CommunitySpoilerNotice` to avoid speculative churn.

### Next recommended track
- **Track F (Cycle 6) — Practical Security & Resilience** (`security-review`, `best-practices`, `CLIENT-SIDE.md`):
  1. Audit client-side Community/Gifting inputs & Firestore adapter (`src/lib/community-firestore.ts`, `src/components/SendAnimeGiftDialog.tsx`, `src/components/CommunityHubView.tsx`) for URL/avatar sanitization, Drive ID validation (`driveFolderId` character/length constraints before `buildDriveShareUrl` / playback), and rate/duplicate-submission guards.
  2. Audit `firestore.rules` + client error handling when Community Firestore calls hit quota, offline, or permission-denied states (ensure graceful non-silent UX feedback without stale optimistic state).
  3. Audit Drive stream ticket & subtitle translation proxy routes (`server/driveStreamRoutes.ts`, `server/subtitleTranslateRoutes.ts`) for any new edge-case resource/timeout bounds after recent passes.

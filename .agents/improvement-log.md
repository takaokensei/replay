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


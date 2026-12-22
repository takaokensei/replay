---
name: video-streaming-ux
description: Best-practice architecture and UX patterns for desktop/web anime & media streaming players (Infuse, IINA, Apple TV+, MPV, Plex). Covers HTTP Range & FFmpeg remux/transcode resilience, embedded MKV chapter extraction, AniSkip v2 skip-time integration, debounced scrubbing, stall grace periods, next-episode prefetching, and Cinema OSD ergonomics.
---

# Video Streaming & Cinema OSD Engineering Guide

## 1. Stream Delivery & Transcoding Pipeline

### Tiered Playback Strategy (Fastest Start First)
1. **Direct HTTP Range Stream (`206 Partial Content`)**: Preferred whenever the container/codecs are natively supported by the browser (MP4/WebM with 8-bit H.264 + AAC/Opus). Forward `Range` headers directly to upstream storage (e.g. Google Drive) and stream bytes without buffering full files in memory.
2. **Fast Remux (`-c:v copy -c:a aac`)**: When an `.mkv` / `.ts` file already contains browser-compatible 8-bit H.264 (`h264`, `yuv420p`) and only the container or audio codec (FLAC, AC3, EAC3, DTS, Opus) needs conversion, copy the video stream (`-c:v copy`) instead of re-encoding. **Critical Skip/Seek Rule**: When seeking (`startSeconds > 0`) with `-c:v copy`, always place `-noaccurate_seek` before `-ss` and `-start_at_zero -avoid_negative_ts make_zero` on output so copied video and re-encoded AAC audio start together at the exact same IDR keyframe (eliminating 5–8s frozen-video desync on Skip Opening!).
3. **Full Live Transcode (`libx264` ultrafast/veryfast + AAC fragmented MP4)**: Only re-encode video when the codec or pixel format is unsupported by the browser (HEVC/H.265, 10-bit `yuv420p10le`, AV1 on older decoders, VP9 in MKV, etc.). Always emit low-latency fragmented MP4 (`-movflags frag_keyframe+empty_moov+default_base_moof -frag_duration 450000 -flush_packets 1`) with Blu-Ray-safe fast probing (`-probesize 2M -analyzeduration 1500000 -threads 0 -max_muxing_queue_size 1024`) and set `X-Accel-Buffering: no` on the HTTP response so reverse proxies flush the first fragment immediately. Cap background thumbnail (`MAX_CONCURRENT_THUMBS <= 2`, `-threads 1`) and subtitle (`-threads 1`) FFmpeg workers so they never starve live video transcoding CPU.

### Media Probing & Caching
- Run `ffprobe -v quiet -print_format json -show_format -show_streams -show_chapters` once per media file.
- **Cache probe results** by immutable file ID (e.g. 15–30 minutes TTL in memory) so seeking, switching audio tracks, or revisiting an episode never spawns redundant `ffprobe` processes. Never include `playbackMode` in the client probe `useEffect` dependency array.
- Always pass upstream reconnect flags (`-reconnect 1 -reconnect_streamed 1 -reconnect_delay_max 5`) to FFmpeg when reading remote HTTP streams.

## 2. Accurate Episode Chapters & Intro/Outro Skip Detection

Never present guessed timestamps as factual chapters on the OSD (e.g., labeling an episode whose Opening starts at `0:00` as "Prologue").

### 3-Tier Chapter Resolution Hierarchy
1. **Tier 1 — Embedded Container Chapters (`ffprobe -show_chapters`)**:
   - Highest timing accuracy because timestamps are authored directly against the exact MKV/MP4 encode.
   - Normalize `start_time` / `end_time` (seconds) and classify titles (`OP`, `Opening`, `Intro`, `Abertura`, `ED`, `Ending`, `Credits`, `Encerramento`, `Recap`, `Preview`, `Prologue`, `Part A/B`).
   - If container chapters have generic names (`Chapter 1`, `Chapter 2`) AND AniSkip segments exist, enrich their kind/labels using AniSkip overlap matching.
2. **Tier 2 — AniSkip v2 API (`https://api.aniskip.com/v2/skip-times/{malId}/{episode}`)**:
   - Industry-standard open crowdsourced database for anime timestamps (`op`, `ed`, `recap`, `mixed-op`, `mixed-ed`). No API key required.
   - Query with `types=op&types=ed&types=recap&types=mixed-op&types=mixed-ed&episodeLength={duration}`.
   - **Critical fallback**: If AniSkip returns `404` when `episodeLength` is provided (common when fansub/web encodes differ by a few seconds), immediately retry with `episodeLength=0`.
   - When only an anime title is known (no `malId`), resolve `malId` via Jikan v4 (`/v4/anime?q=...&limit=3`) and cache both the MAL ID lookup and AniSkip response server-side (6h TTL).
   - Build contiguous timeline segments from AniSkip intervals:
     - Only create a `cold-open` ("Prologue") chapter if the first `recap`/`op` starts **after 5 seconds** (`startTime > 5`). If `op` starts at `0–5s`, the episode starts directly with `Opening (OP)`!
     - Mark `op`, `ed`, and `recap` intervals as `skippable: true` so the OSD offers contextual one-click skip (`Skip Opening`, `Skip Recap`, `Skip Ending`).
3. **Tier 3 — Heuristic Fallback (`source: 'estimated'`)**:
   - Only used inside the Chapters menu as approximate jump marks when neither container chapters nor AniSkip data exist.
   - **OSD Rule**: Do NOT display `estimated` chapter titles in the primary OSD subtitle bar or claim an unverified interval is a "Prologue". Reserve OSD chapter badges and colored timeline segments for verified (`container`, `aniskip`, or `custom`) chapters.

## 3. Streaming UX & Playback Resilience

### Instant In-RAM Buffered Seeking (Zero Server Restart)
- **Never unconditionally restart FFmpeg on `-10s` / `+10s`, chapter jumps, or short timeline clicks** in transcode mode.
- Always inspect `video.buffered` first: if the target absolute timestamp falls inside `[transcodeOffset + range.start, transcodeOffset + range.end - 0.25s]`, set `video.currentTime = target - transcodeOffset` directly for **<15ms instant seeking** with zero network round-trip and zero server CPU cost.
- Only fall back to updating `transcodeOffset` (debounced by **150ms** on rapid taps) when the target lies strictly outside the browser's buffered RAM window. If the target integer offset equals the current `transcodeOffset`, bump a `seekNonce` query param (`&r=N`) so `<video>` reloads cleanly instead of no-oping behind a frozen snapshot.

### Zero-Black-Flash Cold-Seek Frame Freeze & Play/Pause Intent
- Before initiating a cold transcode seek (when `<video src>` reloads at a new offset), snapshot the current `<video>` frame onto an offscreen canvas (`<= 960px` wide) and hold it cleanly behind the OSD until `canplay`, `loadeddata`, `playing`, or `timeupdate` (`currentTime > 0.05`) fires—always guarded by a hard **4.5s max safety TTL** so a snapshot can mathematically never freeze over live video.
- Capture `!video.paused` prior to a cold seek and honor the viewer's exact play/pause intent once the new offset becomes ready (`canplay` / `loadeddata`).

### Buffering Grace Threshold (350ms) & Stall Watchdog (7.5s / 9.5s)
- Never flash a fullscreen loading spinner on transient 50–250ms `waiting` events; delay the spinner by **350ms**.
- If transcode buffering stalls beyond **7.5s** (e.g., open-GOP Blu-Ray H.264 remux hitch after Skip Opening), automatically escalate once to safe compatibility re-encoding (`compat=1`) at the current timestamp. At **9.5s**, surface a calm 1-click "Reload segment" pill under the spinner so the viewer is never trapped.

### Resilient Simultaneous Subtitle Translation Worker
- Never put progressive-streaming subtitle arrays (`activeSubtitleCues`, `translatedCuesMap`, `episodeSubtitleGlossary`) inside the translation `useEffect` dependency array—doing so aborts in-flight HTTP requests every 450ms as MKV WebVTT chunks stream in!
- Use a single ref-backed async worker loop woken by seeks or newly arrived cues, with a strict **14s client fetch timeout**, **9.5s server per-request time budget**, bounded parallel fallback (never sequential 48-item loops), guaranteed non-empty cue index assignment, and a 1-click **Retry** button on persistent error.

### Predictive Next-Episode Prefetching
- Once playback passes **80%** of the current episode (or enters the Ending / Up Next window), silently pre-warm:
  1. The next episode's stream ticket (`/api/drive/stream-ticket`),
  2. Media probe (`/api/drive/probe/:ticket`),
  3. AniSkip chapter timestamps (`/api/anime/skip-times`).
- Store the prefetched session in a short-lived ref/cache keyed by `episode.id` so advancing to the next episode begins playback near-instantly.

## 4. Cinema OSD & Scrubber Ergonomics

- **Non-Blocking Center Transport During Buffering**: Never unmount the `-10s` / `+10s` buttons when `isBuffering` is active. Render the loading spinner inside the central Play/Pause disc while keeping flanking seek buttons clickable with unified directional accumulating seek ripples (`-10s` / `+20s` / `+30s`).
- **Accurate Buffered Range Bar**: Compute `[bufferedStartPercent, bufferedEndPercent]` relative to `transcodeOffset` on both `progress` and `timeupdate` events so viewers see the exact RAM-buffered zone where jumps are instant.
- **Timeline Segment Clarity**: Highlight verified `intro` (OP), `outro` (ED), and `recap` spans subtly along the scrubber track (restrained neutral/blue accent, never garish neon), with crisp divider ticks at chapter boundaries.
- **Timecode Control**: Show elapsed time on the left and clickable total/remaining time (`-14:22`) + estimated finish clock (`Ends at 21:45`) on the right using `tabular-nums`.
- **Stage-Locked HUD**: Keep top/bottom controls, skip pills, and subtitles aligned inside the rendered video picture bounds (respecting ultrawide pillarbox margins).
- **Focus-Safe Auto-Hide**: Keep OSD visible while paused, scrubbing, hovering controls, or when ANY overlay (`episodesOpen`, `chaptersOpen`, `settingsOpen`, `shortcutsOpen`) is open; auto-hide cleanly after ~2.8s during active playback.
- **Liquid Glass Restraint**: Apply translucent glass strictly to floating control pills and popovers over dark cinema scrims — never over the video frame content itself.

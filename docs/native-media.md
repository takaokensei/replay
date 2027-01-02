# Desktop playback experiment

Use Python 3 on Linux with libmpv.so.2 installed separately. Run
`python3 scripts/probe-mpv.py synthetic.mp4 synthetic.mkv` with local synthetic clips longer than 110 seconds.
The probe disables configuration and hardware decoding, uses null audio/video outputs
and polls decoder state every 5 ms. It never accepts an OAuth token.

Linux x86-64, one run per 126 s H.264 fixture, three detected tracks each.
Milliseconds until video parameters and position were available and seeking ended:

| Format | Open | 108 s | 4 s | 108 s again |
|---|---:|---:|---:|---:|
| MP4 |159|57|62|58|
| MKV |108|56|65|49|

No server or conversion was involved. These are local decoder measurements only.
Keep WebView rendering in Cinema. Do not distribute libmpv until the exact binary,
FFmpeg configuration and codecs have passed license review (GPL vs LGPL builds,
patent obligations). Embedding requires render context ownership and teardown per
platform, hardware decoder testing and signed dependency updates. Compare displayed
frames, sync, stalls, CPU, RAM, GPU and traffic against web on identical network
traces before switching. Drive access, HDR, 10-bit, track selection and rendered
subtitles remain separate acceptance checks.

## Drive transport, cache and recovery

Keep `VITE_NATIVE_MEDIA=1` limited to opt-in test builds. The current desktop
path handles MP4 through a local HTTP listener. The remote ticket still supplies
track metadata, subtitles and a fallback. Removing that dependency safely would
require independent track discovery and an on-demand recovery ticket at the
current playback time.

The client checks Drive metadata and download capability before opening a file.
It requests at most 1 MiB per block, validates 206, Content-Range and body length,
and refuses a whole-file 200 response. A 429 or 503 gets one retry when the
requested delay is at most three seconds. Longer or nonnumeric delays are deferred.
Session cancellation is checked during backoff and between reads. A blocked
network operation still depends on the HTTP timeout. The local server fetches
the first requested block before reporting success. A later failure can truncate
an already-started response, so the player still needs its recovery source.

Set `REPLAY_CACHE_MIB` in the desktop process environment before launch. The
default is 512 MiB across profiles, capped at 8192 MiB. A full block costs
1 MiB plus 32 bytes for its digest. Zero disables disk reuse and requests
cleanup of the shared stream cache on the next successful native open.
This leaves explicit offline downloads alone. On open, the cache reconciles
the budget and removes abandoned temporary writes. Cleanup is best effort on
read-only storage. This setting has no preferences UI yet.

Concurrent requests for a block share a lock keyed by the exact file path.
A hit validates SHA-256 and refreshes recency. A 401 stops the session for
reauthorization. A media response of 403, 404 or 410 stops the session and
attempts to remove that account, profile, file and revision's blocks. A 403
may also indicate a quota error. This deliberately favors access safety over
reuse. Already-buffered bytes and warm reads cannot detect a change in Drive
access until the next online check. The cache is unencrypted local storage.
Logout cleanup, active revocation polling and adaptive read-ahead remain open.

### Reproduction

Run `cargo test --locked --release --manifest-path src-tauri/Cargo.toml --lib --features tauri/custom-protocol`
on a desktop build host. Local fixture tests need no account. The concurrency
test requests the same offset from three threads and reopens the cache.
It requires exactly one origin read across all four requests. The independent
seek test keeps the first read open while requesting a block 32 MiB away.
The previous modulo lock timed out after one second. The new lock permits the
second request to finish before releasing the first. This measures contention,
not displayed-frame latency. The loopback fixtures cover failed first reads,
HEAD, cross-block reads, cancellation during backoff, malformed ranges,
truncation, unexpected body length and bounded retries.

### Playback decision

- [Drive partial downloads](https://developers.google.com/workspace/drive/api/guides/manage-downloads)
  and [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html#section-14)
  support fetching specific ranges. Keep credentials in Authorization headers.
- [Jellyfin's playback modes](https://jellyfin.org/docs/general/post-install/transcoding/)
  support the existing escalation order of original bytes, remux, conversion
  of incompatible tracks, then full transcoding. Keep [HLS](https://developer.apple.com/documentation/http-live-streaming/hls-authoring-specification-for-apple-devices)
  and [fragmented MP4 for MSE](https://www.w3.org/TR/mse-byte-stream-format-isobmff/)
  as compatibility options. Neither requires preconverting the full episode.
- [libmpv's render API](https://github.com/mpv-player/mpv/blob/master/include/mpv/render.h)
  needs a render context before video initialization. A Tauri integration would
  need an embedded surface, synchronized rendering and teardown before the
  WebView closes. [libVLC's memory callbacks](https://github.com/videolan/vlc/blob/master/include/vlc/libvlc_media_player.h)
  can disable hardware acceleration or introduce frame copies. Benchmark a
  native surface with a React overlay before choosing either decoder.
- [YouTube quality selection](https://support.google.com/youtube/answer/91449?hl=en)
  and [Netflix connection guidance](https://help.netflix.com/en/node/306)
  illustrate the influence of throughput and resolution. A single original Drive
  file lacks a bitrate ladder. Measure stalls at fixed throughput before adding
  speculative reads. Published service recommendations do not establish desktop
  player internals or local performance.

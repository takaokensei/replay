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

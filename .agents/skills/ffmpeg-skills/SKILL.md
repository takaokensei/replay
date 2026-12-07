---
name: ffmpeg
description: Guides the agent in constructing and running ffmpeg/ffprobe/ffplay CLI commands for transcoding, trimming, concatenating, extracting audio/frames, subtitles, filtering, streaming, metadata, and inspecting media files. Use whenever the user asks to convert, compress, clip, mux, filter, stream, inspect, or otherwise process audio/video files with ffmpeg.
---

# FFmpeg CLI operations

This skill guides command construction for the `ffmpeg` / `ffprobe` / `ffplay` toolchain. It assumes the user wants the agent to actually run commands against real media files, not just explain FFmpeg source code.

## Environment check (do this first)

Never assume what's installed — capabilities vary a lot by OS, build, and distro packaging. Check every time you're on an unfamiliar machine:

```bash
ffmpeg -version   # confirm binary + build config
ffmpeg -hide_banner -encoders | grep -i <codec>   # confirm an encoder is compiled in
ffmpeg -hide_banner -decoders | grep -i <codec>   # confirm a decoder is compiled in
ffmpeg -hide_banner -hwaccels                      # list hw accel backends (videotoolbox, cuda, vaapi, qsv, d3d11va, ...)
```

Pick the encoder/decoder/hwaccel names based on what this check actually reports, not on what worked on a previous machine. Common hardware accel families: `*_videotoolbox` (macOS), `*_nvenc`/`*_cuvid` (NVIDIA), `*_qsv` (Intel Quick Sync), `*_vaapi` (Linux/Intel/AMD). If a hwaccel isn't listed, fall back to software (`libx264`, `libx265`, `libsvtav1`, `libvpx-vp9`).

## Always inspect before transcoding

Never guess a file's codec/container/streams. Run `ffprobe` first:

```bash
ffprobe -v error -hide_banner \
  -show_entries stream=index,codec_type,codec_name,width,height,r_frame_rate,bit_rate,sample_rate,channels \
  -show_entries format=duration,size,bit_rate \
  -of json input.mp4
```

Use this to decide: does the request need re-encoding at all (e.g. just remuxing/container change can use `-c copy`), what's the source resolution/fps/audio layout, are there multiple audio/subtitle tracks to map explicitly.

## Command structure

```
ffmpeg [global opts] -i input [input opts] ... -i input2 ... \
  [stream mapping: -map] \
  [video opts: -c:v -b:v -crf -preset -vf] \
  [audio opts: -c:a -b:a -ar -ac -af] \
  [output opts] output
```

Key rules to follow:
- Input options (e.g. `-ss` for seeking, `-t`/`-to` for duration) go **before** `-i` for fast keyframe-based seeking on the input; put `-ss` **after** `-i` only when you need frame-accurate seeking (slower, decodes from start).
- Always pass `-y` (overwrite) or `-n` explicitly rather than leaving it interactive — an agent running non-interactively will hang or fail without one of these.
- Use `-hide_banner -loglevel error` (or `-stats` if progress is useful) to keep output readable; escalate to `-loglevel warning`/`info` only when debugging.
- When a file has multiple streams (audio tracks, subtitles), use explicit `-map` rather than relying on default stream selection.
- Quote/escape file paths that contain spaces or special characters; when building filter graphs, escape `:`, `,`, `'` per ffmpeg's filter syntax rules.
- For hardware decode, add `-hwaccel <backend>` **before** `-i` (e.g. `-hwaccel videotoolbox -i input.mp4`); this speeds up the decode side of a transcode pipeline, independent of which encoder you use for output.

## Common recipes

**Transcode with quality control (software, best compression):**
```bash
ffmpeg -y -i input.mp4 -c:v libx264 -crf 20 -preset medium -c:a aac -b:a 128k output.mp4
```
CRF 18-23 is visually near-lossless to good for x264; lower = higher quality/bigger file. For HEVC/AV1 use `libx265`/`libsvtav1` with similarly scoped CRF ranges (they differ — check `-h encoder=libx265` if precision matters).

**Hardware-accelerated transcode (decode + encode, speed over ratio):**
```bash
# macOS
ffmpeg -y -hwaccel videotoolbox -i input.mp4 -c:v h264_videotoolbox -b:v 6M -c:a copy output.mp4
# NVIDIA
ffmpeg -y -hwaccel cuda -hwaccel_output_format cuda -i input.mp4 -c:v h264_nvenc -b:v 6M -c:a copy output.mp4
# Intel Quick Sync
ffmpeg -y -hwaccel qsv -i input.mp4 -c:v h264_qsv -b:v 6M -c:a copy output.mp4
```
Only use the backend the environment check actually confirmed. Hardware CRF-equivalent controls exist (e.g. `-q:v` for videotoolbox/nvenc) but behave differently per vendor — check `-h encoder=<name>`.

**Two-pass encoding (precise target file size / bitrate):**
```bash
ffmpeg -y -i input.mp4 -c:v libx264 -b:v 2M -pass 1 -an -f null /dev/null
ffmpeg -y -i input.mp4 -c:v libx264 -b:v 2M -pass 2 -c:a aac -b:a 128k output.mp4
```
Use this instead of CRF when the output needs to fit a specific size/bitrate budget (e.g. upload limits), not just "good enough quality."

**Remux only (no re-encode, fastest, lossless):**
```bash
ffmpeg -y -i input.mkv -c copy output.mp4
```
Note: not all codec/container combos are compatible (e.g. some subtitle formats don't fit in mp4) — if this fails, check the error for the offending stream and either drop it (`-map -0:s`) or fall back to re-encoding just that stream.

**Trim a clip (fast, keyframe-aligned):**
```bash
ffmpeg -y -ss 00:01:30 -to 00:02:00 -i input.mp4 -c copy output.mp4
```
Add `-c:v libx264 -c:a aac` instead of `-c copy` if frame-accurate cut points matter (copy snaps to nearest keyframe).

**Extract audio:**
```bash
ffmpeg -y -i input.mp4 -vn -c:a libmp3lame -q:a 2 output.mp3
```

**Extract frames / thumbnail:**
```bash
ffmpeg -y -i input.mp4 -ss 00:00:05 -vframes 1 thumb.jpg
ffmpeg -y -i input.mp4 -vf fps=1 frames_%04d.png   # 1 frame per second
```

**Scale/resize (keep aspect ratio):**
```bash
ffmpeg -y -i input.mp4 -vf "scale=1280:-2" -c:a copy output.mp4
```

**Crop, rotate, overlay/watermark (filter graphs):**
```bash
# crop: width:height:x:y
ffmpeg -y -i input.mp4 -vf "crop=1280:720:0:0" -c:a copy output.mp4

# rotate 90 degrees clockwise
ffmpeg -y -i input.mp4 -vf "transpose=1" -c:a copy output.mp4

# watermark image in bottom-right corner with 10px margin
ffmpeg -y -i input.mp4 -i logo.png -filter_complex "overlay=W-w-10:H-h-10" -c:a copy output.mp4

# side-by-side picture-in-picture
ffmpeg -y -i main.mp4 -i pip.mp4 -filter_complex \
  "[1:v]scale=320:-1[pip];[0:v][pip]overlay=W-w-20:H-h-20" output.mp4
```
Chain multiple filters with commas in `-vf`, or use `-filter_complex` when a filter needs multiple inputs/outputs (labeled with `[name]`).

**Concatenate multiple files (same codec/params):**
```bash
printf "file '%s'\n" a.mp4 b.mp4 c.mp4 > list.txt
ffmpeg -y -f concat -safe 0 -i list.txt -c copy output.mp4
```
If inputs differ in codec/resolution, use the `concat` filter (`-filter_complex "concat=n=N:v=1:a=1"`) instead, which re-encodes.

**Burn in / add subtitles:**
```bash
ffmpeg -y -i input.mp4 -vf "subtitles=subs.srt" -c:a copy output.mp4   # hardsub (burned in)
ffmpeg -y -i input.mp4 -i subs.srt -c copy -c:s mov_text output.mp4   # softsub (mp4 container)
```

**GIF from clip:**
```bash
ffmpeg -y -ss 3 -t 3 -i input.mp4 -vf "fps=15,scale=480:-1:flags=lanczos" -loop 0 output.gif
```

**Loudness-normalize audio:**
```bash
ffmpeg -y -i input.mp4 -af "loudnorm=I=-16:TP=-1.5:LRA=11" -c:v copy output.mp4
```

**Read/write metadata and cover art:**
```bash
# read metadata (tags)
ffprobe -v error -show_entries format_tags -of json input.mp3

# write/update tags without re-encoding
ffmpeg -y -i input.mp3 -c copy -metadata title="Track Title" -metadata artist="Artist" output.mp3

# embed cover art into an mp3
ffmpeg -y -i input.mp3 -i cover.jpg -map 0:a -map 1:0 -c copy -id3v2_version 3 \
  -metadata:s:v title="Album cover" -metadata:s:v comment="Cover (front)" output.mp3

# extract embedded cover art
ffmpeg -y -i input.mp3 -an -c:v copy cover.jpg
```

**HLS/DASH packaging (streaming, VOD):**
```bash
ffmpeg -y -i input.mp4 -c:v libx264 -c:a aac -f hls -hls_time 6 -hls_playlist_type vod \
  -hls_segment_filename "seg_%03d.ts" output.m3u8
```

**Push/pull live streams (RTMP/RTSP/SRT):**
```bash
# push a local file as a live RTMP stream
ffmpeg -re -i input.mp4 -c:v libx264 -preset veryfast -c:a aac -f flv rtmp://server/live/stream_key

# pull/record an RTSP camera feed to a file
ffmpeg -y -rtsp_transport tcp -i rtsp://camera_ip:554/stream -c copy output.mp4

# relay/restream an SRT source to RTMP
ffmpeg -i srt://source_ip:port -c copy -f flv rtmp://server/live/stream_key
```
`-re` reads the input at native frame rate — required when the source is a file but the destination expects real-time pacing (like pushing to a live server). Omit `-re` for pure file-to-file work.

## Verifying results

Don't declare success just because ffmpeg exited without printing "Error":
- Check the actual exit code of the command.
- Re-run `ffprobe` on the output file and compare duration, stream count, resolution, and codec against what was expected — a 0-byte or truncated file can still exit 0 in a pipeline.
- For long-running operations, add `-progress progress.log` (or `-stats`) so you can check progress/completion without guessing whether the process is hung or still working.

## Debugging failures

- Read the actual error line near the end of stderr — ffmpeg's real failure reason is usually the last few lines, not the banner/config dump.
- "Unknown encoder" → codec isn't compiled in; check `ffmpeg -encoders`.
- "Could not find tag for codec ... in stream ... trying to force" or muxer errors → container/codec incompatibility; either change container or transcode that stream.
- Garbled/greenish output or color issues → check pixel format (`-pix_fmt`) mismatches, common with `yuv444p`/`yuv420p10le` sources going into `yuv420p`-only encoders.
- If a command hangs, it's almost always waiting on a `y/N` overwrite prompt — make sure `-y` was passed.
- Live-stream commands (RTMP/RTSP push/pull) that hang or drop immediately are usually a connectivity/auth/timeout issue, not a codec issue — verify the URL/credentials and network reachability before changing encoding options.

## Before running on the user's real files

If a command is destructive (overwrites the source, or the user only gave one file with no backup implied), confirm the output path is different from the input, or ask before overwriting originals. Long batch operations over many files should be tested on one file first.

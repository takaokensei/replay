# ffmpeg-skills

A [Claude Code](https://claude.com/claude-code) Agent Skill that teaches an agent how to construct and run `ffmpeg` / `ffprobe` commands for real media-file tasks: transcoding, trimming, concatenation, extracting audio/frames, subtitles, streaming packaging, and inspection.

## What this is

`SKILL.md` is loaded automatically by Claude Code when the user asks to convert, compress, clip, mux, inspect, or otherwise process audio/video files. It covers:

- Checking what codecs/hwaccel are actually available before assuming
- Always probing a file with `ffprobe` before transcoding it
- Correct `ffmpeg` command structure (input vs output options, `-map`, seeking behavior)
- Ready-to-adapt recipes for common tasks (transcode, hardware transcode, remux, trim, extract audio/frames, scale, concat, subtitles, GIF, loudness normalize, HLS/DASH)
- How to read `ffmpeg` errors and debug common failures
- A safety reminder to avoid overwriting the user's original files without confirmation

## Install

Clone this repo into a `.claude/skills/ffmpeg` directory, either project-local or global.

**Project-local** (only active in this project):
```bash
git clone https://github.com/DabRlin/ffmpeg-skills.git /path/to/your-project/.claude/skills/ffmpeg
```

**Global** (active in every project):
```bash
git clone https://github.com/DabRlin/ffmpeg-skills.git ~/.claude/skills/ffmpeg
```

Claude Code picks up `SKILL.md` automatically — no restart or config needed.

## Requirements

`ffmpeg` and `ffprobe` must be installed and on `PATH`. On macOS:

```bash
brew install ffmpeg
```

## License

See [LICENSE](LICENSE).

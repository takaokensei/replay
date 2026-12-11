import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SKIP_INTRO_SECONDS,
  buildDriveThumbUrl,
  buildTranscodeStreamUrl,
  clampVolume,
  computeSeekTarget,
  computeTimelinePercent,
  formatCleanEpisodeTitle,
  formatRemainingTime,
  formatVideoTime,
  resolvePlayableVideoMimeType,
  sanitizeSeekStartSeconds,
  shouldPreferLiveTranscode,
  shouldShowSkipIntro,
  shouldShowUpNext,
} from './player-utils.ts';

test('formatVideoTime formats sub-hour and multi-hour durations cleanly', () => {
  assert.equal(formatVideoTime(0), '0:00');
  assert.equal(formatVideoTime(9), '0:09');
  assert.equal(formatVideoTime(252), '4:12');
  assert.equal(formatVideoTime(3661), '1:01:01');
  assert.equal(formatVideoTime(-5), '0:00');
  assert.equal(formatVideoTime(Number.NaN), '0:00');
});

test('formatRemainingTime returns negative tabular timecode', () => {
  assert.equal(formatRemainingTime(252, 1425), '-19:33');
  assert.equal(formatRemainingTime(1500, 1425), '-0:00');
  assert.equal(formatRemainingTime(10, 0), '-0:00');
});

test('computeSeekTarget clamps between 0 and duration', () => {
  assert.equal(computeSeekTarget(5, -10, 1400), 0);
  assert.equal(computeSeekTarget(1395, 10, 1400), 1400);
  assert.equal(computeSeekTarget(100, SKIP_INTRO_SECONDS, 1400), 185);
});

test('clampVolume and computeTimelinePercent stay bounded', () => {
  assert.equal(clampVolume(-0.3), 0);
  assert.equal(clampVolume(1.5), 1);
  assert.equal(clampVolume(0.65), 0.65);

  assert.equal(computeTimelinePercent(300, 1200), 25);
  assert.equal(computeTimelinePercent(1400, 1200), 100);
  assert.equal(computeTimelinePercent(10, 0), 0);
});

test('shouldShowSkipIntro and shouldShowUpNext match anime episode heuristics', () => {
  assert.equal(shouldShowSkipIntro(15, 1440), true);
  assert.equal(shouldShowSkipIntro(15, 1440, { dismissed: true }), false);
  assert.equal(shouldShowSkipIntro(210, 1440), false);
  assert.equal(shouldShowSkipIntro(500, 1440), false);
  assert.equal(shouldShowSkipIntro(5, 60), false);

  assert.equal(shouldShowUpNext(1360, 1440, true), true);
  assert.equal(shouldShowUpNext(1360, 1440, false), false);
  assert.equal(shouldShowUpNext(500, 1440, true), false);
  assert.equal(shouldShowUpNext(18, 20, true), true);
});

test('shouldPreferLiveTranscode catches HEVC, Hi10P 10-bit, DTS/EAC3/FLAC, and AVI/TS while allowing native H.264/AAC MP4', () => {
  assert.equal(
    shouldPreferLiveTranscode(
      { videoCodec: 'hevc', videoPixFmt: 'yuv420p', audioCodecs: ['aac'] },
      'Episode 01.mkv',
      'video/x-matroska'
    ),
    true
  );
  assert.equal(
    shouldPreferLiveTranscode(
      { videoCodec: 'h264', videoPixFmt: 'yuv420p10le', audioCodecs: ['aac'] },
      'Hi10P_Episode.mkv',
      'video/x-matroska'
    ),
    true
  );
  assert.equal(
    shouldPreferLiveTranscode(
      { videoCodec: 'h264', videoPixFmt: 'yuv420p', audioCodecs: ['eac3'] },
      'Episode.mkv',
      'video/x-matroska'
    ),
    true
  );
  assert.equal(
    shouldPreferLiveTranscode(
      { videoCodec: 'h264', videoPixFmt: 'yuv420p', audioCodecs: ['aac'] },
      'Legacy.avi',
      'video/x-msvideo'
    ),
    true
  );
  assert.equal(
    shouldPreferLiveTranscode(
      { videoCodec: 'h264', videoPixFmt: 'yuv420p', audioCodecs: ['aac'] },
      'Episode 01.mp4',
      'video/mp4'
    ),
    false
  );
});

test('resolvePlayableVideoMimeType normalizes MKV, QuickTime, and octet-stream cleanly', () => {
  assert.equal(
    resolvePlayableVideoMimeType('video/x-matroska', 'Vinland.Saga.E19.mkv', ''),
    'video/webm'
  );
  assert.equal(
    resolvePlayableVideoMimeType('application/octet-stream', 'Episode.01.mkv', ''),
    'video/webm'
  );
  assert.equal(
    resolvePlayableVideoMimeType('application/octet-stream', 'Episode.01.mp4', ''),
    'video/mp4'
  );
  assert.equal(
    resolvePlayableVideoMimeType('video/quicktime', 'Clip.mov', ''),
    'video/mp4'
  );
  assert.equal(
    resolvePlayableVideoMimeType('application/octet-stream', 'unknown', ''),
    'video/mp4'
  );
});

test('sanitizeSeekStartSeconds and buildTranscodeStreamUrl bound seek offsets safely', () => {
  assert.equal(sanitizeSeekStartSeconds(-10), 0);
  assert.equal(sanitizeSeekStartSeconds('abc'), 0);
  assert.equal(sanitizeSeekStartSeconds(125.9), 125);
  assert.equal(sanitizeSeekStartSeconds(99999), 43200);
  assert.equal(
    buildTranscodeStreamUrl('/api/drive/transcode/abc123', 85),
    '/api/drive/transcode/abc123?start=85'
  );
  assert.equal(
    buildTranscodeStreamUrl('/api/drive/transcode/abc123', 85, 2),
    '/api/drive/transcode/abc123?start=85&audio=2'
  );
  assert.equal(
    buildTranscodeStreamUrl('/api/drive/transcode/abc123', 0, -1),
    '/api/drive/transcode/abc123?start=0'
  );
  assert.equal(
    buildTranscodeStreamUrl('/api/drive/transcode/abc123', 42, 1, true),
    '/api/drive/transcode/abc123?start=42&audio=1&compat=1'
  );
});

test('formatCleanEpisodeTitle strips release tags, codecs, and extensions cleanly', () => {
  assert.equal(
    formatCleanEpisodeTitle('[SubsPlease] Vinland Saga - 19 (1080p) [A1B2C3D4].mkv', 'Vinland Saga', 19),
    ''
  );
  assert.equal(
    formatCleanEpisodeTitle('Vinland.Saga.S01E19.1080p.mp4', 'Vinland Saga', 19),
    ''
  );
  assert.equal(
    formatCleanEpisodeTitle('Frieren - 01 - The Journeys End (1080p x265).mkv', 'Frieren', 1),
    '01 - The Journeys End'
  );
  assert.equal(
    buildDriveThumbUrl('/api/drive/thumb/abc123', 19),
    '/api/drive/thumb/abc123?t=16'
  );
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SKIP_INTRO_SECONDS,
  buildDriveThumbUrl,
  buildHlsPlaylistUrl,
  buildTranscodeStreamUrl,
  clampVolume,
  computeBufferedTimelineRange,
  computeSeekTarget,
  computeTimelinePercent,
  computeTimelineSliderKeyAction,
  doesScrubPreviewOverlapSubtitle,
  extractFirstHlsSegmentUrl,
  findBufferedLocalSeekTarget,
  formatCleanEpisodeTitle,
  formatRemainingTime,
  formatVideoTime,
  resolveFreshScrubberFrame,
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

test('doesScrubPreviewOverlapSubtitle only lifts subtitles when scrub preview intersects horizontally', () => {
  // 1600px stage, 480px centered subtitle => subtitle occupies [560, 1040]
  assert.equal(
    doesScrubPreviewOverlapSubtitle({
      stageWidth: 1600,
      subtitleWidth: 480,
      hoverPercent: 18, // preview center 288px => [200, 376] -> far left, NO overlap
    }),
    false
  );
  assert.equal(
    doesScrubPreviewOverlapSubtitle({
      stageWidth: 1600,
      subtitleWidth: 480,
      hoverPercent: 82, // preview center 1312px => [1224, 1400] -> far right, NO overlap
    }),
    false
  );
  assert.equal(
    doesScrubPreviewOverlapSubtitle({
      stageWidth: 1600,
      subtitleWidth: 480,
      hoverPercent: 50, // preview center 800px => [712, 888] -> right under subtitle -> OVERLAP
    }),
    true
  );
  // Short subtitle ("O que tem ela?" ~180px => [710, 890]) does NOT overlap hover at 34% (544px => [456, 632])
  assert.equal(
    doesScrubPreviewOverlapSubtitle({
      stageWidth: 1600,
      subtitleWidth: 180,
      hoverPercent: 34,
    }),
    false
  );
});

test('findBufferedLocalSeekTarget resolves instant in-RAM seeks for +10s/-10s inside transcode buffer', () => {
  // Transcode started at 300s (5:00); browser currently buffers local [0..145s] => episode [300..445s]
  const ranges = [{ start: 0, end: 145 }];

  // Viewer at 6:54 (414s) presses -10s (404s) => local 104s -> INSTANT HIT!
  assert.equal(findBufferedLocalSeekTarget(ranges, 300, 404), 104);
  // Viewer at 6:54 (414s) presses +10s (424s) => local 124s -> INSTANT HIT!
  assert.equal(findBufferedLocalSeekTarget(ranges, 300, 424), 124);
  // Viewer seeks far ahead to 12:00 (720s) => local 420s -> outside buffer -> null (cold seek)
  assert.equal(findBufferedLocalSeekTarget(ranges, 300, 720), null);
  // Viewer seeks before transcodeOffset to 4:00 (240s) => local -60s -> null (cold seek)
  assert.equal(findBufferedLocalSeekTarget(ranges, 300, 240), null);
});

test('computeBufferedTimelineRange anchors buffered bar to actual transcodeOffset window', () => {
  const ranges = [{ start: 0, end: 120 }];
  // 1200s episode, transcodeOffset=300s => buffered is [300s..420s] => [25%..35%]
  const span = computeBufferedTimelineRange(ranges, 300, 360, 1200);
  assert.equal(span.startPercent, 25);
  assert.equal(span.endPercent, 35);
});

test('buildHlsPlaylistUrl encodes optional audio stream and compat mode cleanly', () => {
  assert.equal(
    buildHlsPlaylistUrl('/api/drive/hls/tk1/playlist.m3u8'),
    '/api/drive/hls/tk1/playlist.m3u8'
  );
  assert.equal(
    buildHlsPlaylistUrl('/api/drive/hls/tk1/playlist.m3u8', 2, false),
    '/api/drive/hls/tk1/playlist.m3u8?audio=2'
  );
  assert.equal(
    buildHlsPlaylistUrl('/api/drive/hls/tk1/playlist.m3u8', null, true),
    '/api/drive/hls/tk1/playlist.m3u8?compat=1'
  );
  assert.equal(
    buildHlsPlaylistUrl('/api/drive/hls/tk1/playlist.m3u8', 1, true),
    '/api/drive/hls/tk1/playlist.m3u8?audio=1&compat=1'
  );
});

test('resolveFreshScrubberFrame returns exact or adjacent frame and evicts stale frames >4s away', () => {
  const cache = new Map<number, string>([
    [552, 'blob:frame-9m12s'],
    [748, 'blob:frame-12m28s'],
  ]);

  assert.deepEqual(resolveFreshScrubberFrame(748, cache, null), {
    bucket: 748,
    src: 'blob:frame-12m28s',
  });

  assert.deepEqual(
    resolveFreshScrubberFrame(752, cache, { bucket: 748, src: 'blob:frame-12m28s' }),
    { bucket: 748, src: 'blob:frame-12m28s' }
  );

  assert.equal(
    resolveFreshScrubberFrame(956, cache, { bucket: 748, src: 'blob:frame-12m28s' }),
    null
  );

  assert.deepEqual(
    resolveFreshScrubberFrame(552, cache, { bucket: 748, src: 'blob:frame-12m28s' }),
    { bucket: 552, src: 'blob:frame-9m12s' }
  );
});



test('extractFirstHlsSegmentUrl resolves relative, query-bearing, and absolute HLS segment URIs', () => {
  const m3u8 = [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    '#EXT-X-TARGETDURATION:4',
    '#EXTINF:4.000,',
    'seg_0.ts?audio=1',
    '#EXTINF:4.000,',
    'seg_1.ts?audio=1',
  ].join('\n');

  assert.equal(
    extractFirstHlsSegmentUrl(m3u8, '/api/drive/hls/tk99/playlist.m3u8?audio=1'),
    '/api/drive/hls/tk99/seg_0.ts?audio=1'
  );
  assert.equal(
    extractFirstHlsSegmentUrl(m3u8, 'https://app.example.com/api/drive/hls/tk99/playlist.m3u8'),
    'https://app.example.com/api/drive/hls/tk99/seg_0.ts?audio=1'
  );
  assert.equal(
    extractFirstHlsSegmentUrl('#EXTM3U\n#EXT-X-ENDLIST\n', '/api/drive/hls/tk99/playlist.m3u8'),
    null
  );
});

test('computeTimelineSliderKeyAction maps full WAI-ARIA slider keys cleanly', () => {
  assert.deepEqual(computeTimelineSliderKeyAction('ArrowRight', 1400, 10), {
    type: 'delta',
    seconds: 10,
    side: 'right',
  });
  assert.deepEqual(computeTimelineSliderKeyAction('ArrowLeft', 1400, 10), {
    type: 'delta',
    seconds: -10,
    side: 'left',
  });
  assert.deepEqual(computeTimelineSliderKeyAction('PageUp', 1400, 10), {
    type: 'delta',
    seconds: 30,
    side: 'right',
  });
  assert.deepEqual(computeTimelineSliderKeyAction('PageDown', 1400, 10), {
    type: 'delta',
    seconds: -30,
    side: 'left',
  });
  assert.deepEqual(computeTimelineSliderKeyAction('Home', 1400, 10), {
    type: 'absolute',
    seconds: 0,
  });
  assert.deepEqual(computeTimelineSliderKeyAction('End', 1400, 10), {
    type: 'absolute',
    seconds: 1399,
  });
  assert.equal(computeTimelineSliderKeyAction('End', 0, 10), null);
  assert.equal(computeTimelineSliderKeyAction('a', 1400, 10), null);
});

test('direct play wins, compatible video is copied and Hi10P requires encoding', async () => {
  const { planPlayback } = await import('./player-utils');
  const avc = { videoCodec: 'h264', videoPixFmt: 'yuv420p', audioCodecs: ['aac'] };
  assert.equal(planPlayback(avc, 'episode.mp4'), 'direct');
  assert.equal(planPlayback(avc, 'episode.mkv', '', true), 'remux');
  assert.equal(planPlayback({ ...avc, audioCodecs: ['dts'] }, 'episode.mkv'), 'remux');
  assert.equal(planPlayback({ ...avc, videoPixFmt: 'yuv420p10le' }, 'episode.mkv'), 'encode');
  assert.equal(shouldShowSkipIntro(78, 126), false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDriveHlsFfmpegArgs,
  buildHlsVodPlaylist,
  computeHlsSegmentCount,
  HLS_SEGMENT_DURATION_SECONDS,
  selectHlsSegmentsToPrune,
  shouldRestartHlsWorker,
  shouldThrottleHlsWorkerLead,
} from './hlsSessionManager.ts';

test('computeHlsSegmentCount handles exact, remainder, and invalid durations', () => {
  assert.equal(computeHlsSegmentCount(0, 3), 0);
  assert.equal(computeHlsSegmentCount(-10, 3), 0);
  assert.equal(computeHlsSegmentCount(9, 3), 3);
  assert.equal(computeHlsSegmentCount(10.5, 3), 4);
  assert.equal(computeHlsSegmentCount(1440, 3), 480);
});

test('buildHlsVodPlaylist emits valid RFC 8216 VOD manifest with remainder segment and query params', () => {
  const m3u8 = buildHlsVodPlaylist({
    durationSeconds: 10.5,
    segmentDuration: 3,
    querySuffix: 'audio=1&compat=0',
  });

  assert.match(m3u8, /^#EXTM3U\n/);
  assert.match(m3u8, /#EXT-X-VERSION:3/);
  assert.match(m3u8, /#EXT-X-PLAYLIST-TYPE:VOD/);
  assert.match(m3u8, /#EXT-X-INDEPENDENT-SEGMENTS/);
  assert.match(m3u8, /#EXTINF:3\.000,\nseg_0\.ts\?audio=1&compat=0/);
  assert.match(m3u8, /#EXTINF:3\.000,\nseg_1\.ts\?audio=1&compat=0/);
  assert.match(m3u8, /#EXTINF:3\.000,\nseg_2\.ts\?audio=1&compat=0/);
  assert.match(m3u8, /#EXTINF:1\.500,\nseg_3\.ts\?audio=1&compat=0/);
  assert.match(m3u8, /#EXT-X-ENDLIST\n$/);
});

test('shouldRestartHlsWorker avoids restart within sequential lookahead and restarts on cold jumps', () => {
  assert.equal(shouldRestartHlsWorker(null, 0), true);
  assert.equal(
    shouldRestartHlsWorker(
      { startSegment: 10, highestProducedSegment: 15, alive: false },
      16
    ),
    true
  );
  // Sequential or short +9s jump ahead of frontier -> wait for running worker
  assert.equal(
    shouldRestartHlsWorker(
      { startSegment: 10, highestProducedSegment: 15, alive: true },
      16
    ),
    false
  );
  assert.equal(
    shouldRestartHlsWorker(
      { startSegment: 10, highestProducedSegment: 15, alive: true },
      18
    ),
    false
  );
  // Far forward jump (>3 segments ahead of frontier) -> restart immediately
  assert.equal(
    shouldRestartHlsWorker(
      { startSegment: 10, highestProducedSegment: 15, alive: true },
      19
    ),
    true
  );
  // Backward jump before worker startSegment -> restart immediately
  assert.equal(
    shouldRestartHlsWorker(
      { startSegment: 10, highestProducedSegment: 15, alive: true },
      4
    ),
    true
  );
});

test('buildDriveHlsFfmpegArgs aligns timestamps, forces exact IDR cadence, and applies audio/compat options', () => {
  const args = buildDriveHlsFfmpegArgs({
    driveUrl: 'https://www.googleapis.com/drive/v3/files/abc12345?alt=media',
    accessToken: 'tok_test',
    startSegment: 20,
    segmentDuration: HLS_SEGMENT_DURATION_SECONDS,
    audioStreamIndex: 2,
    compatMode: true,
    segmentFilePattern: '/tmp/test/seg_%d.ts',
    playlistFilePath: '/tmp/test/worker.m3u8',
  });

  const ssIdx = args.indexOf('-ss');
  const iIdx = args.indexOf('-i');
  assert.ok(ssIdx > 0 && ssIdx < iIdx, '-ss must precede -i for fast keyframe seek');
  assert.equal(args[ssIdx + 1], '60');

  const offsetIdx = args.indexOf('-output_ts_offset');
  assert.equal(args[offsetIdx + 1], '60');
  assert.equal(args[args.indexOf('-muxdelay') + 1], '0');
  assert.equal(args[args.indexOf('-start_number') + 1], '20');
  assert.equal(args[args.indexOf('-hls_flags') + 1], 'temp_file+independent_segments');
  assert.ok(args.includes('0:2'), 'must map explicit audio stream index');
  assert.ok(
    args.some((a) => a.includes("scale='min(1280")),
    'compat mode must downscale to 720p max width'
  );
});

test('buildDriveSubtitleFfmpegArgs supports fastProbe 4M/3s bootstrap with nobuffer while preserving 16M fallback', async () => {
  const { buildDriveSubtitleFfmpegArgs } = await import('./driveStreamRoutes.ts');
  const fastArgs = buildDriveSubtitleFfmpegArgs({
    driveUrl: 'https://www.googleapis.com/drive/v3/files/abc12345?alt=media',
    accessToken: 'tok_test',
    streamIndex: 2,
    format: 'ass',
    fastProbe: true,
  });
  assert.equal(fastArgs[fastArgs.indexOf('-probesize') + 1], '4M');
  assert.equal(fastArgs[fastArgs.indexOf('-analyzeduration') + 1], '3000000');
  assert.equal(fastArgs[fastArgs.indexOf('-fflags') + 1], '+nobuffer');

  const deepArgs = buildDriveSubtitleFfmpegArgs({
    driveUrl: 'https://www.googleapis.com/drive/v3/files/abc12345?alt=media',
    accessToken: 'tok_test',
    streamIndex: 2,
    format: 'ass',
  });
  assert.equal(deepArgs[deepArgs.indexOf('-probesize') + 1], '16M');
  assert.equal(deepArgs[deepArgs.indexOf('-analyzeduration') + 1], '10000000');
});

test('shouldThrottleHlsWorkerLead throttles runaway workers relative to active backward-seek cursor', () => {
  assert.equal(shouldThrottleHlsWorkerLead(33, 10, 24), false);
  assert.equal(shouldThrottleHlsWorkerLead(34, 10, 24), true);
  // Clamps invalid <=0 maxLead safely to 1 instead of throttling at 0
  assert.equal(shouldThrottleHlsWorkerLead(10, 10, 0), false);
  assert.equal(shouldThrottleHlsWorkerLead(11, 10, 0), true);
});

test('selectHlsSegmentsToPrune keeps segments around active backward-seek anchor and evicts distant ones', () => {
  const cached = [8, 9, 10, 11, 12, 98, 99, 100];
  // User sought backward to segment 10 with max 5 cached -> evict 100, 99, 98 (keep 8..12)
  const pruned = selectHlsSegmentsToPrune(cached, 10, 5);
  assert.deepEqual(pruned.sort((a, b) => a - b), [98, 99, 100]);
  assert.deepEqual(selectHlsSegmentsToPrune(cached, 10, 10), []);
});



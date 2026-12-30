import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getMediaBinaries,
  resetMediaBinariesCacheForTest,
  resolveMediaBinaries,
} from './mediaBinaries.ts';
import {
  buildCappedDriveRangeHeader,
  MAX_DIRECT_STREAM_RANGE_BYTES,
} from './driveStreamRoutes.ts';
import { computeAdaptiveMediaCacheBudget } from './driveMediaCache.ts';

test('resolveMediaBinaries prefers explicit env override, falls back to system PATH, and degrades cleanly when absent', () => {
  const withEnv = resolveMediaBinaries({
    env: { FFMPEG_PATH: '/custom/ffmpeg', FFPROBE_PATH: '/custom/ffprobe' },
    probeCandidate: (c) => c.startsWith('/custom/'),
  });
  assert.equal(withEnv.ffmpegPath, '/custom/ffmpeg');
  assert.equal(withEnv.ffprobePath, '/custom/ffprobe');
  assert.equal(withEnv.hlsAvailable, true);

  const systemPathOnly = resolveMediaBinaries({
    env: {},
    skipBundled: true,
    probeCandidate: (c) => c === 'ffmpeg' || c === 'ffprobe',
  });
  assert.equal(systemPathOnly.ffmpegPath, 'ffmpeg');
  assert.equal(systemPathOnly.ffprobePath, 'ffprobe');
  assert.equal(systemPathOnly.hlsAvailable, true);

  const totallyUnavailable = resolveMediaBinaries({
    env: {},
    skipBundled: true,
    probeCandidate: () => false,
  });
  assert.equal(totallyUnavailable.ffmpegPath, null);
  assert.equal(totallyUnavailable.ffprobePath, null);
  assert.equal(totallyUnavailable.ffmpegAvailable, false);
  assert.equal(totallyUnavailable.ffprobeAvailable, false);
  assert.equal(totallyUnavailable.hlsAvailable, false);
});

test('getMediaBinaries resolves executable system ffmpeg and ffprobe when installed on host', () => {
  resetMediaBinariesCacheForTest();
  const caps = getMediaBinaries();
  assert.equal(typeof caps.ffmpegAvailable, 'boolean');
  assert.equal(typeof caps.ffprobeAvailable, 'boolean');
  assert.equal(caps.hlsAvailable, caps.ffmpegAvailable && caps.ffprobeAvailable);
});

test('buildCappedDriveRangeHeader bounds open-ended and oversized Byte-Ranges below Cloud Run 32 MiB limit', () => {
  const eightMiB = MAX_DIRECT_STREAM_RANGE_BYTES;
  assert.equal(eightMiB, 8 * 1024 * 1024);

  // Open-ended initial video request `bytes=0-` -> capped to 8 MiB chunk
  assert.equal(
    buildCappedDriveRangeHeader('bytes=0-'),
    `bytes=0-${eightMiB - 1}`
  );
  // Open-ended mid-episode seek `bytes=250000000-` -> capped to 8 MiB window
  assert.equal(
    buildCappedDriveRangeHeader('bytes=250000000-'),
    `bytes=250000000-${250000000 + eightMiB - 1}`
  );
  // Small Safari 2-byte probe preserved verbatim
  assert.equal(buildCappedDriveRangeHeader('bytes=0-1'), 'bytes=0-1');
  // Oversized explicit range capped cleanly
  assert.equal(
    buildCappedDriveRangeHeader('bytes=1000-500000000'),
    `bytes=1000-${1000 + eightMiB - 1}`
  );
  // Suffix range for MP4 moov tail preserved when small, capped when huge
  assert.equal(buildCappedDriveRangeHeader('bytes=-65536'), 'bytes=-65536');
  assert.equal(
    buildCappedDriveRangeHeader('bytes=-99999999'),
    `bytes=-${eightMiB}`
  );
  // Invalid / multi-range headers rejected safely
  assert.equal(buildCappedDriveRangeHeader(null), null);
  assert.equal(buildCappedDriveRangeHeader('bytes=500-100'), null);
  assert.equal(buildCappedDriveRangeHeader('bytes=0-10, 20-30'), null);
  assert.equal(buildCappedDriveRangeHeader('items=0-10'), null);
});

test('computeAdaptiveMediaCacheBudget disables tmpfs warm caching on low-RAM Cloud Run containers and scales safely', () => {
  const gib = 1024 * 1024 * 1024;
  const lowRam = computeAdaptiveMediaCacheBudget(1 * gib);
  assert.equal(lowRam.enabled, false);
  assert.equal(lowRam.maxFileBytes, 0);
  assert.equal(lowRam.maxTotalBytes, 0);

  const midRam = computeAdaptiveMediaCacheBudget(4 * gib);
  assert.equal(midRam.enabled, true);
  assert.ok(midRam.maxTotalBytes <= 768 * 1024 * 1024);
  assert.equal(midRam.maxFiles, 2);

  const highRam = computeAdaptiveMediaCacheBudget(16 * gib);
  assert.equal(highRam.enabled, true);
  assert.equal(highRam.maxFiles, 6);
});

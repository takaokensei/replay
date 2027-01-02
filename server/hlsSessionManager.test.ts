import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  buildDriveHlsFfmpegArgs,
  DriveHlsSessionManager,
  HLS_MAX_SESSIONS,
  HLS_MAX_CONCURRENT_WORKERS,
  buildHlsVodPlaylist,
  canCopyHlsAudioTrack,
  canWaiterReattachToWorker,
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

test('canCopyHlsAudioTrack enables lossless stereo AAC copy only outside compatMode', () => {
  assert.equal(canCopyHlsAudioTrack('aac', 2, false), true);
  assert.equal(canCopyHlsAudioTrack('AAC', 1, false), true);
  assert.equal(canCopyHlsAudioTrack('aac', 6, false), false);
  assert.equal(canCopyHlsAudioTrack('flac', 2, false), false);
  assert.equal(canCopyHlsAudioTrack('ac3', 2, false), false);
  assert.equal(canCopyHlsAudioTrack('aac', 2, true), false);
});

test('shouldRestartHlsWorker preserves running worker across +10s skips (<=4 segments) and restarts on cold jumps', () => {
  assert.equal(shouldRestartHlsWorker(null, 0), true);
  assert.equal(
    shouldRestartHlsWorker(
      { startSegment: 10, highestProducedSegment: 15, alive: false },
      16
    ),
    true
  );
  // Sequential or +10s (+4 segments = 12s) skip ahead of frontier -> keep running worker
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
      19
    ),
    false
  );
  // Far forward jump (>4 segments ahead of frontier) -> restart immediately
  assert.equal(
    shouldRestartHlsWorker(
      { startSegment: 10, highestProducedSegment: 15, alive: true },
      20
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

test('canWaiterReattachToWorker attaches parallel prefetch waiters to covering worker and rejects distant seeks', () => {
  const worker = { startSegment: 20, highestProducedSegment: 19, alive: true };
  assert.equal(canWaiterReattachToWorker(worker, 20), true);
  assert.equal(canWaiterReattachToWorker(worker, 21), true);
  assert.equal(canWaiterReattachToWorker(worker, 24), true);
  assert.equal(canWaiterReattachToWorker(worker, 25), false);
  assert.equal(canWaiterReattachToWorker(worker, 19), false);
  assert.equal(canWaiterReattachToWorker({ ...worker, alive: false }, 21), false);
});

test('buildDriveHlsFfmpegArgs applies Jellyfin/QoE optimizations: fast probe, VBV cap, no zerolatency, and optional audio/video copy', () => {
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
  assert.equal(args[args.indexOf('-probesize') + 1], '1500k');
  assert.equal(args[args.indexOf('-analyzeduration') + 1], '1000000');
  assert.equal(args.includes('zerolatency'), false, 'must avoid -tune zerolatency so frame threading stays enabled');
  assert.equal(args[args.indexOf('-fflags') + 1], '+discardcorrupt');
  assert.equal(args[args.indexOf('-vsync') + 1], 'passthrough');
  assert.equal(args[args.indexOf('-af') + 1], 'aresample=async=1000');
  assert.equal(args[args.indexOf('-max_muxing_queue_size') + 1], '2048');
  assert.equal(args[args.indexOf('-maxrate') + 1], '1200k');
  assert.equal(args[args.indexOf('-output_ts_offset') + 1], '60');
  assert.equal(args[args.indexOf('-muxdelay') + 1], '0');
  assert.equal(args[args.indexOf('-start_number') + 1], '20');
  assert.equal(args[args.indexOf('-hls_flags') + 1], 'temp_file+independent_segments');
  assert.ok(args.includes('0:2'), 'must map explicit audio stream index');
  assert.ok(
    args.some((a) => a.includes("scale='min(854")),
    'compat mode must downscale to 854px max width'
  );

  // Stereo AAC stream-copy path
  const audioCopyArgs = buildDriveHlsFfmpegArgs({
    driveUrl: 'https://www.googleapis.com/drive/v3/files/abc12345?alt=media',
    accessToken: 'tok_test',
    startSegment: 0,
    audioStreamIndex: null,
    compatMode: false,
    canCopyAudio: true,
    segmentFilePattern: '/tmp/test/seg_%d.ts',
    playlistFilePath: '/tmp/test/worker.m3u8',
  });
  assert.equal(audioCopyArgs[audioCopyArgs.indexOf('-c:a') + 1], 'copy');
  assert.equal(audioCopyArgs.includes('-af'), false, 'stream-copied audio must not attach audio filter');
  assert.equal(audioCopyArgs[audioCopyArgs.indexOf('-maxrate') + 1], '5200k');

  // Verified video remux path at segment 0
  const videoCopyArgs = buildDriveHlsFfmpegArgs({
    driveUrl: 'https://www.googleapis.com/drive/v3/files/abc12345?alt=media',
    accessToken: 'tok_test',
    startSegment: 0,
    audioStreamIndex: null,
    compatMode: false,
    canCopyAudio: true,
    canCopyVideo: true,
    segmentFilePattern: '/tmp/test/seg_%d.ts',
    playlistFilePath: '/tmp/test/worker.m3u8',
  });
  assert.equal(videoCopyArgs[videoCopyArgs.indexOf('-c:v') + 1], 'copy');
  assert.equal(videoCopyArgs[videoCopyArgs.indexOf('-bsf:v') + 1], 'h264_mp4toannexb');
  assert.equal(videoCopyArgs.includes('-copyts'), true);
  assert.equal(videoCopyArgs.includes('-vsync'), false);
  assert.equal(videoCopyArgs.includes('-output_ts_offset'), false);

  // Mid-file seek must sample-trim audio via AAC + aresample + output_ts_offset even if source is AAC
  const midSeekArgs = buildDriveHlsFfmpegArgs({
    driveUrl: 'https://www.googleapis.com/drive/v3/files/abc12345?alt=media',
    accessToken: 'tok_test',
    startSegment: 4,
    audioStreamIndex: null,
    compatMode: false,
    canCopyAudio: true,
    segmentFilePattern: '/tmp/test/seg_%d.ts',
    playlistFilePath: '/tmp/test/worker.m3u8',
  });
  assert.equal(midSeekArgs[midSeekArgs.indexOf('-c:a') + 1], 'aac');
  assert.equal(midSeekArgs[midSeekArgs.indexOf('-af') + 1], 'aresample=async=1000');
  assert.equal(midSeekArgs[midSeekArgs.indexOf('-output_ts_offset') + 1], '12');
});

test('real FFmpeg VFR HLS transcode preserves tight A/V lip-sync across 23.976fps to 29.97fps transitions', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-hls-vfr-sync-'));
  try {
    const p1 = path.join(tmpDir, 'p1.mkv');
    const p2 = path.join(tmpDir, 'p2.mkv');
    const vfrMkv = path.join(tmpDir, 'vfr.mkv');
    const listFile = path.join(tmpDir, 'concat.txt');

    // Part 1 (0..6s at 23.976fps) + Part 2 (6..12s at 29.97fps) with synchronized flash+beep at t=10.5s (center of seg_3.ts)
    execFileSync('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'lavfi', '-i', 'color=c=black:s=160x90:r=24000/1001:d=6',
      '-f', 'lavfi', '-i', "aevalsrc='0':s=48000:d=6",
      '-c:v', 'libx264', '-preset', 'ultrafast', '-bf', '3', '-pix_fmt', 'yuv420p',
      '-c:a', 'flac', '-ar', '48000', '-ac', '2', p1,
    ]);
    execFileSync('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'lavfi', '-i', "color=c=black:s=160x90:r=30000/1001:d=6,geq=lum='if(gte(T,4.5)*lte(T,4.65),235,16)':cb=128:cr=128",
      '-f', 'lavfi', '-i', "aevalsrc='if(gte(t,4.5)*lte(t,4.65),0.6*sin(2*PI*1000*t),0)':s=48000:d=6",
      '-c:v', 'libx264', '-preset', 'ultrafast', '-bf', '3', '-pix_fmt', 'yuv420p',
      '-c:a', 'flac', '-ar', '48000', '-ac', '2', p2,
    ]);
    fs.writeFileSync(listFile, `file '${p1}'\nfile '${p2}'\n`, 'utf8');
    execFileSync('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', vfrMkv,
    ]);

    const hlsArgs = buildDriveHlsFfmpegArgs({
      driveUrl: 'https://www.googleapis.com/drive/v3/files/unused?alt=media',
      accessToken: 'unused',
      localInputPath: vfrMkv,
      startSegment: 0,
      segmentDuration: 3,
      audioStreamIndex: null,
      compatMode: false,
      canCopyAudio: false,
      segmentFilePattern: path.join(tmpDir, 'seg_%d.ts'),
      playlistFilePath: path.join(tmpDir, 'worker.m3u8'),
    });
    execFileSync('ffmpeg', hlsArgs);

    const seg3 = path.join(tmpDir, 'seg_3.ts');
    assert.ok(fs.existsSync(seg3), 'seg_3.ts covering t=10.5s must exist');

    const vOut = execFileSync('ffmpeg', [
      '-v', 'error', '-copyts', '-i', seg3, '-vsync', '0',
      '-vf', 'signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-',
      '-f', 'null', '-',
    ]).toString('utf8');
    let flashPts: number | null = null;
    let curPts: number | null = null;
    for (const line of vOut.split('\n')) {
      const m = line.match(/pts_time:([\d.]+)/);
      if (m) curPts = Number(m[1]);
      const y = line.match(/lavfi\.signalstats\.YAVG=([\d.]+)/);
      if (y && curPts !== null && Number(y[1]) > 180) {
        flashPts = curPts;
        break;
      }
    }

    const aOut = execFileSync('ffmpeg', [
      '-v', 'error', '-copyts', '-i', seg3,
      '-af', 'asetnsamples=n=480:p=0,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-',
      '-f', 'null', '-',
    ]).toString('utf8');
    let beepPts: number | null = null;
    let curAPts: number | null = null;
    for (const line of aOut.split('\n')) {
      const m = line.match(/pts_time:([\d.]+)/);
      if (m) curAPts = Number(m[1]);
      const r = line.match(/lavfi\.astats\.Overall\.RMS_level=(-?[\d.]+)/);
      if (r && curAPts !== null && Number(r[1]) > -25) {
        beepPts = curAPts;
        break;
      }
    }

    assert.ok(flashPts !== null && beepPts !== null, `Expected flash (${flashPts}) and beep (${beepPts}) in seg_3.ts`);
    const avDeltaMs = Math.abs((beepPts - flashPts) * 1000);
    assert.ok(
      avDeltaMs <= 35,
      `VFR HLS lip-sync drift (${avDeltaMs.toFixed(1)}ms) must stay within <=35ms (was ~100ms before -vsync passthrough)`
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('real FFmpeg execution produces exact mid-file seek HLS segments with aligned PTS timestamps', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-hls-unit-'));
  try {
    const sampleMkv = path.join(tmpDir, 'sample.mkv');
    execFileSync('ffmpeg', [
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=640x360:rate=24:duration=12',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=12',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-g',
      '144',
      '-c:a',
      'aac',
      '-ac',
      '2',
      '-y',
      sampleMkv,
    ]);

    const localArgs = buildDriveHlsFfmpegArgs({
      driveUrl: 'https://www.googleapis.com/drive/v3/files/unused?alt=media',
      accessToken: 'unused',
      localInputPath: sampleMkv,
      startSegment: 2,
      segmentDuration: 3,
      audioStreamIndex: null,
      compatMode: false,
      canCopyAudio: true,
      segmentFilePattern: path.join(tmpDir, 'seg_%d.ts'),
      playlistFilePath: path.join(tmpDir, 'worker.m3u8'),
    });
    assert.equal(localArgs[localArgs.indexOf('-probesize') + 1], '512k');
    assert.equal(localArgs[localArgs.indexOf('-analyzeduration') + 1], '500000');
    assert.equal(localArgs.includes('-headers'), false);
    assert.equal(localArgs.includes('-reconnect'), false);

    execFileSync('ffmpeg', localArgs);

    const seg2 = path.join(tmpDir, 'seg_2.ts');
    const seg3 = path.join(tmpDir, 'seg_3.ts');
    assert.ok(fs.existsSync(seg2) && fs.statSync(seg2).size > 1024, 'seg_2.ts must exist and be non-empty');
    assert.ok(fs.existsSync(seg3) && fs.statSync(seg3).size > 1024, 'seg_3.ts must exist and be non-empty');

    const probeSeg2 = execFileSync('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'format=start_time,duration',
      '-of',
      'json',
      seg2,
    ]).toString('utf8');
    const parsed2 = JSON.parse(probeSeg2) as {
      format?: { start_time?: string; duration?: string };
    };
    const start2 = Number(parsed2.format?.start_time);
    const dur2 = Number(parsed2.format?.duration);
    assert.ok(
      Math.abs(start2 - 6.0) <= 0.35,
      `seg_2.ts start_time (${start2}) must align tightly to 6.0s`
    );
    assert.ok(
      Math.abs(dur2 - 3.0) <= 0.35,
      `seg_2.ts duration (${dur2}) must match 3.0s segment grid`
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('buildDriveSubtitleFfmpegArgs supports fastProbe 4M/3s bootstrap without dropping the first cues while preserving 16M fallback', async () => {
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
  assert.equal(fastArgs.includes('+nobuffer'), false);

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

test('a cold burst larger than the session cache preserves queued episodes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-burst-'));
  const manager = new DriveHlsSessionManager();
  try {
    const localInputPath = path.join(dir, 'sample.mkv');
    execFileSync('ffmpeg', [
      '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=12:duration=4',
      '-f', 'lavfi', '-i', 'sine=duration=4', '-c:v', 'libx264', '-preset', 'ultrafast',
      '-c:a', 'aac', localInputPath,
    ]);
    const requests = Array.from({ length: HLS_MAX_SESSIONS + 2 }, (_, i) =>
      manager.ensureSegmentReadyDetailed({
        ticket: `episode-${i}`, driveUrl: '', accessToken: '', localInputPath,
        audioStreamIndex: null, compatMode: false, totalSegments: 2, segIndex: 0,
      })
    );
    const results = await Promise.all(requests);
    assert.deepEqual(results.map(result => result.status), requests.map(() => 'ready'));
  } finally {
    manager.destroyAll();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('overflow, disconnect and ticket teardown settle before any queued worker starts', async () => {
  const manager = new DriveHlsSessionManager();
  const client = new AbortController();
  const request = (ticket: string, signal?: AbortSignal) =>
    manager.ensureSegmentReadyDetailed({
      ticket, signal, driveUrl: '', accessToken: '',
      audioStreamIndex: null, compatMode: false, totalSegments: 2, segIndex: 0,
    });

  // Hold all slots without starting FFmpeg so cancellation is deterministic.
  const slots = await Promise.all(Array.from(
    { length: HLS_MAX_CONCURRENT_WORKERS }, () => manager['queue'].acquire()
  ));
  try {
    const disconnected = request('disconnect', client.signal);
    const revoked = request('revoked');
    const queued = Array.from({ length: 22 }, (_, i) => request(`queued-${i}`));
    assert.equal((await request('overflow')).status, 'timeout');
    client.abort();
    manager.destroyTicket('revoked');
    assert.equal((await disconnected).status, 'aborted');
    assert.equal((await revoked).status, 'superseded');
    queued.push(request('replacement'));
    manager.destroyAll();
    for (const result of await Promise.all(queued)) {
      assert.equal(result.status, 'superseded');
    }
  } finally {
    manager.destroyAll();
    for (const release of slots) release?.();
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHlsPlayerConfig,
  decideHlsFatalErrorRecovery,
  INTENTIONAL_SEEK_GRACE_MS,
  RAPID_SEEK_CHAIN_WINDOW_MS,
  resolveSafeResumePosition,
  resolveSeekByBaseTime,
} from './hls-recovery.ts';

test('resolveSafeResumePosition pins recent intentional seek even when video.currentTime resets to 0', () => {
  const now = 1_700_000_000_000;
  const pos = resolveSafeResumePosition({
    lastIntentionalSeek: { targetSeconds: 842, atMs: now - 4000 },
    latestCurrentTime: 61,
    videoCurrentTime: 0,
    fallbackStart: 0,
    duration: 1440,
    nowMs: now,
  });
  assert.equal(pos, 842);
});

test('resolveSafeResumePosition follows live progression once playback lands near/past intentional seek', () => {
  const now = 1_700_000_000_000;
  const pos = resolveSafeResumePosition({
    lastIntentionalSeek: { targetSeconds: 300, atMs: now - 12_000 },
    latestCurrentTime: 314.5,
    videoCurrentTime: 314.5,
    fallbackStart: 300,
    duration: 1440,
    nowMs: now,
  });
  assert.equal(pos, 314.5);
});

test('resolveSafeResumePosition respects explicit seek to 0:00 (restart / Home key)', () => {
  const now = 1_700_000_000_000;
  const pos = resolveSafeResumePosition({
    lastIntentionalSeek: { targetSeconds: 0, atMs: now - 1000 },
    latestCurrentTime: 500,
    videoCurrentTime: 500,
    fallbackStart: 500,
    duration: 1440,
    nowMs: now,
  });
  assert.equal(pos, 0);
});

test('resolveSafeResumePosition falls back safely to latest playback or fallbackStart after seek grace expires', () => {
  const now = 1_700_000_000_000;
  const pos = resolveSafeResumePosition({
    lastIntentionalSeek: {
      targetSeconds: 120,
      atMs: now - INTENTIONAL_SEEK_GRACE_MS - 5000,
    },
    latestCurrentTime: 625,
    videoCurrentTime: 0,
    fallbackStart: 300,
    duration: 1440,
    nowMs: now,
  });
  assert.equal(pos, 625);

  const fallbackOnly = resolveSafeResumePosition({
    lastIntentionalSeek: null,
    latestCurrentTime: 0,
    videoCurrentTime: 0,
    fallbackStart: 410,
    duration: 1440,
    nowMs: now,
  });
  assert.equal(fallbackOnly, 410);
});

test('decideHlsFatalErrorRecovery retries superseded 503/502 segment loads non-destructively before compat/fMP4', () => {
  const r0 = decideHlsFatalErrorRecovery({
    errorType: 'networkError',
    details: 'fragLoadError',
    responseCode: 503,
    mediaRecoveryCount: 0,
    networkRetryCount: 0,
    compatMode: false,
  });
  assert.equal(r0.action, 'restart-load');

  const r3 = decideHlsFatalErrorRecovery({
    errorType: 'networkError',
    details: 'fragLoadError',
    responseCode: 503,
    mediaRecoveryCount: 0,
    networkRetryCount: 3,
    compatMode: false,
  });
  assert.equal(r3.action, 'restart-load');

  // After 4 retries in normal HLS -> escalate to 720p compat HLS (NOT immediately legacy fMP4)
  const r4 = decideHlsFatalErrorRecovery({
    errorType: 'networkError',
    details: 'fragLoadError',
    responseCode: 503,
    mediaRecoveryCount: 0,
    networkRetryCount: 4,
    compatMode: false,
  });
  assert.equal(r4.action, 'escalate-compat');

  // Only after already in compatMode -> fallback to legacy fMP4
  const r4Compat = decideHlsFatalErrorRecovery({
    errorType: 'networkError',
    details: 'fragLoadError',
    responseCode: 502,
    mediaRecoveryCount: 0,
    networkRetryCount: 4,
    compatMode: true,
  });
  assert.equal(r4Compat.action, 'fallback-fmp4');
});

test('decideHlsFatalErrorRecovery performs graduated media recovery before escalating', () => {
  assert.deepEqual(
    decideHlsFatalErrorRecovery({
      errorType: 'mediaError',
      mediaRecoveryCount: 0,
      networkRetryCount: 0,
      compatMode: false,
    }),
    { action: 'recover-media', swapAudioCodec: false }
  );

  assert.deepEqual(
    decideHlsFatalErrorRecovery({
      errorType: 'mediaError',
      mediaRecoveryCount: 1,
      networkRetryCount: 0,
      compatMode: false,
    }),
    { action: 'recover-media', swapAudioCodec: true }
  );

  assert.deepEqual(
    decideHlsFatalErrorRecovery({
      errorType: 'mediaError',
      mediaRecoveryCount: 2,
      networkRetryCount: 0,
      compatMode: false,
    }),
    { action: 'escalate-compat' }
  );
});

test('buildHlsPlayerConfig sets QoE hole/nudge tolerances and safe startPosition', () => {
  const cfg = buildHlsPlayerConfig(312.5);
  assert.equal(cfg.startPosition, 312.5);
  assert.ok(cfg.maxBufferHole >= 0.5);
  assert.ok(cfg.nudgeMaxRetry >= 5);
  assert.ok(cfg.highBufferWatchdogPeriod >= 1);
  assert.equal(buildHlsPlayerConfig(0.2).startPosition, -1);
});

test('resolveSeekByBaseTime chains rapid relative seeks while video is still seeking or buffering HLS', () => {
  const now = 1_700_000_000_000;
  // User tapped +10s (100 -> 110) 250ms ago while video.currentTime is still at 100
  const base2 = resolveSeekByBaseTime({
    videoCurrentTime: 100,
    isVideoSeeking: true,
    latestCurrentTime: 100,
    lastIntentionalSeek: { targetSeconds: 110, atMs: now - 250 },
    nowMs: now,
  });
  assert.equal(base2, 110);

  // Third rapid tap +10s (110 -> 120) 200ms later while video still hasn't landed
  const base3 = resolveSeekByBaseTime({
    videoCurrentTime: 100,
    isVideoSeeking: false,
    latestCurrentTime: 110,
    lastIntentionalSeek: { targetSeconds: 120, atMs: now - 200 },
    nowMs: now,
  });
  assert.equal(base3, 120);

  // Once video lands near target and is not seeking, follow live video.currentTime
  const settled = resolveSeekByBaseTime({
    videoCurrentTime: 120.8,
    isVideoSeeking: false,
    latestCurrentTime: 120.8,
    lastIntentionalSeek: { targetSeconds: 120, atMs: now - 800 },
    nowMs: now,
  });
  assert.equal(settled, 120.8);

  // After rapid chain window expires, follow video.currentTime even if it drifted
  const expired = resolveSeekByBaseTime({
    videoCurrentTime: 100,
    isVideoSeeking: false,
    latestCurrentTime: 100,
    lastIntentionalSeek: {
      targetSeconds: 120,
      atMs: now - RAPID_SEEK_CHAIN_WINDOW_MS - 100,
    },
    nowMs: now,
  });
  assert.equal(expired, 100);
});

test('decideHlsFatalErrorRecovery fails fast to cloud on 501/401/403 and never loops compat on manifest errors', () => {
  // 501 TRANSCODE_UNAVAILABLE -> immediate cloud fallback without retries
  assert.deepEqual(
    decideHlsFatalErrorRecovery({
      errorType: 'networkError',
      details: 'manifestLoadError',
      responseCode: 501,
      mediaRecoveryCount: 0,
      networkRetryCount: 0,
      compatMode: false,
    }),
    { action: 'fallback-cloud' }
  );

  // 502 PROBE_UNAVAILABLE on manifest -> immediate fMP4 fallback (never ?compat=1 loop)
  assert.deepEqual(
    decideHlsFatalErrorRecovery({
      errorType: 'networkError',
      details: 'manifestLoadError',
      responseCode: 502,
      mediaRecoveryCount: 0,
      networkRetryCount: 0,
      compatMode: false,
    }),
    { action: 'fallback-fmp4' }
  );

  // 503 on manifest -> at most 1 retry, then fMP4 fallback (never 4x + ?compat=1 storm)
  const retryOnce = decideHlsFatalErrorRecovery({
    errorType: 'networkError',
    details: 'manifestLoadError',
    responseCode: 503,
    mediaRecoveryCount: 0,
    networkRetryCount: 0,
    compatMode: false,
  });
  assert.equal(retryOnce.action, 'restart-load');

  const stopAfterOne = decideHlsFatalErrorRecovery({
    errorType: 'networkError',
    details: 'manifestLoadError',
    responseCode: 503,
    mediaRecoveryCount: 0,
    networkRetryCount: 1,
    compatMode: false,
  });
  assert.equal(stopAfterOne.action, 'fallback-fmp4');
});



import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampMediaSessionPosition,
  createPlaybackSnapshot,
  createWakeLockController,
  decideOnlineRecoveryAction,
  shouldCommitPlaybackTimeUpdate,
  shouldCommitScrubHoverUpdate,
  shouldFlushEpisodeResume,
  shouldSyncMediaSessionPosition,
  shouldTriggerNextEpisodePrefetch,
  type WakeLockNavigatorLike,
  type WakeLockSentinelLike,
} from './stream-resilience';

function createFakeWakeLockNav() {
  let requests = 0;
  let releases = 0;
  const sentinels: Array<WakeLockSentinelLike & { triggerExternalRelease: () => void }> = [];

  const nav: WakeLockNavigatorLike = {
    wakeLock: {
      request: async () => {
        requests += 1;
        const listeners = new Set<() => void>();
        const sentinel: WakeLockSentinelLike & { triggerExternalRelease: () => void } = {
          released: false,
          release: async () => {
            if (!sentinel.released) {
              sentinel.released = true;
              releases += 1;
              listeners.forEach((fn) => fn());
            }
          },
          addEventListener: (_type, fn) => listeners.add(fn),
          removeEventListener: (_type, fn) => listeners.delete(fn),
          triggerExternalRelease: () => {
            sentinel.released = true;
            listeners.forEach((fn) => fn());
          },
        };
        sentinels.push(sentinel);
        return sentinel;
      },
    },
  };

  return { nav, stats: () => ({ requests, releases, sentinels }) };
}

test('createWakeLockController acquires, deduplicates, re-acquires on visibility return, and releases cleanly', async () => {
  const { nav, stats } = createFakeWakeLockNav();
  const ctrl = createWakeLockController(nav);

  assert.equal(await ctrl.acquire(), true);
  assert.equal(ctrl.isActive(), true);
  assert.equal(stats().requests, 1);

  // Idempotent duplicate acquire should not re-request
  assert.equal(await ctrl.acquire(), true);
  assert.equal(stats().requests, 1);

  // Browser releases lock on background tab -> visibilitychange visible re-acquires automatically
  stats().sentinels[0].triggerExternalRelease();
  assert.equal(ctrl.isActive(), false);
  assert.equal(await ctrl.handleVisibilityChange('visible'), true);
  assert.equal(ctrl.isActive(), true);
  assert.equal(stats().requests, 2);

  // Pause/unmount release drops lock and prevents visibility re-acquire
  await ctrl.release();
  assert.equal(ctrl.isActive(), false);
  assert.equal(stats().releases, 1);
  assert.equal(await ctrl.handleVisibilityChange('visible'), false);
  assert.equal(stats().requests, 2);
});

test('createWakeLockController immediately releases sentinel if release() races ahead of request()', async () => {
  let resolveReq!: (s: WakeLockSentinelLike) => void;
  let released = false;
  const nav: WakeLockNavigatorLike = {
    wakeLock: {
      request: () =>
        new Promise<WakeLockSentinelLike>((resolve) => {
          resolveReq = resolve;
        }),
    },
  };

  const ctrl = createWakeLockController(nav);
  const pending = ctrl.acquire();
  await ctrl.release();
  resolveReq({
    released: false,
    release: () => {
      released = true;
    },
  });

  assert.equal(await pending, false);
  assert.equal(released, true);
  assert.equal(ctrl.isActive(), false);
});

test('createWakeLockController degrades gracefully when unsupported or rejected', async () => {
  const noApi = createWakeLockController({});
  assert.equal(await noApi.acquire(), false);
  await noApi.release();

  const rejecting = createWakeLockController({
    wakeLock: {
      request: async () => {
        throw new Error('Battery saver active');
      },
    },
  });
  assert.equal(await rejecting.acquire(), false);
  assert.equal(rejecting.isActive(), false);
});

test('decideOnlineRecoveryAction picks hls-reload, stream-reload, or noop accurately', () => {
  // Local files and cloud iframes never trigger Drive reload
  assert.equal(
    decideOnlineRecoveryAction({
      isOpen: true,
      episodeSource: 'local',
      playbackMode: 'direct',
      useHlsTranscode: false,
      hasHlsInstance: false,
      hasStreamError: true,
      isBuffering: true,
      wasOfflineDuringPlayback: true,
    }),
    'noop'
  );
  assert.equal(
    decideOnlineRecoveryAction({
      isOpen: true,
      episodeSource: 'drive',
      playbackMode: 'cloud',
      useHlsTranscode: false,
      hasHlsInstance: false,
      hasStreamError: true,
      isBuffering: false,
      wasOfflineDuringPlayback: true,
    }),
    'noop'
  );

  // Active HLS stream with transient offline blip resumes cleanly via hls.startLoad()
  assert.equal(
    decideOnlineRecoveryAction({
      isOpen: true,
      episodeSource: 'drive',
      playbackMode: 'transcode',
      useHlsTranscode: true,
      hasHlsInstance: true,
      hasStreamError: false,
      isBuffering: true,
      wasOfflineDuringPlayback: true,
    }),
    'hls-reload'
  );

  // Fatal stream error escalates to full stream reload
  assert.equal(
    decideOnlineRecoveryAction({
      isOpen: true,
      episodeSource: 'drive',
      playbackMode: 'transcode',
      useHlsTranscode: true,
      hasHlsInstance: true,
      hasStreamError: true,
      isBuffering: false,
      wasOfflineDuringPlayback: true,
    }),
    'stream-reload'
  );

  // Direct Drive stream buffering after reconnect reloads cleanly
  assert.equal(
    decideOnlineRecoveryAction({
      isOpen: true,
      episodeSource: 'drive',
      playbackMode: 'direct',
      useHlsTranscode: false,
      hasHlsInstance: false,
      hasStreamError: false,
      isBuffering: true,
      wasOfflineDuringPlayback: false,
    }),
    'stream-reload'
  );

  // Healthy stream with no offline blip -> noop
  assert.equal(
    decideOnlineRecoveryAction({
      isOpen: true,
      episodeSource: 'drive',
      playbackMode: 'direct',
      useHlsTranscode: false,
      hasHlsInstance: false,
      hasStreamError: false,
      isBuffering: false,
      wasOfflineDuringPlayback: false,
    }),
    'noop'
  );
});

test('shouldTriggerNextEpisodePrefetch stays false below 80% or invalid durations and stays stably true across timeupdate ticks once reached', () => {
  const base = {
    open: true,
    hasAccessToken: true,
    nextEpisodeSource: 'drive' as const,
    nextEpisodeDriveFileId: 'drv-file-02',
    duration: 1440,
  };

  assert.equal(shouldTriggerNextEpisodePrefetch({ ...base, currentTime: 0 }), false);
  assert.equal(shouldTriggerNextEpisodePrefetch({ ...base, currentTime: 1151.9 }), false);
  assert.equal(shouldTriggerNextEpisodePrefetch({ ...base, currentTime: 1152 }), true);
  // Subsequent timeupdate ticks keep the exact same boolean value (true) without re-triggering cleanup
  assert.equal(shouldTriggerNextEpisodePrefetch({ ...base, currentTime: 1152.25 }), true);
  assert.equal(shouldTriggerNextEpisodePrefetch({ ...base, currentTime: 1400 }), true);

  // Rejects short clips, NaN, closed player, missing token, or local episodes
  assert.equal(shouldTriggerNextEpisodePrefetch({ ...base, duration: 60, currentTime: 55 }), false);
  assert.equal(shouldTriggerNextEpisodePrefetch({ ...base, duration: Number.NaN, currentTime: 1200 }), false);
  assert.equal(shouldTriggerNextEpisodePrefetch({ ...base, open: false, currentTime: 1200 }), false);
  assert.equal(shouldTriggerNextEpisodePrefetch({ ...base, hasAccessToken: false, currentTime: 1200 }), false);
  assert.equal(shouldTriggerNextEpisodePrefetch({ ...base, nextEpisodeSource: 'local', currentTime: 1200 }), false);
});

test('clampMediaSessionPosition bounds invalid, negative, and overflowing positions safely', () => {
  assert.equal(clampMediaSessionPosition(-5, 1440), 0);
  assert.equal(clampMediaSessionPosition(1500, 1440), 1440);
  assert.equal(clampMediaSessionPosition(120.5, 1440), 120.5);
  assert.equal(clampMediaSessionPosition(Number.NaN, 1440), 0);
  assert.equal(clampMediaSessionPosition(120, 0), 0);
});

test('shouldSyncMediaSessionPosition suppresses steady timeupdate churn and syncs on state/rate/seek changes', () => {
  const t0 = {
    isPlaying: true,
    duration: 1440,
    playbackRate: 1,
    position: 100,
    syncedAtMs: 10_000,
  };

  // First valid sync always fires
  assert.equal(shouldSyncMediaSessionPosition(null, t0), true);
  // Invalid duration/rate never syncs
  assert.equal(
    shouldSyncMediaSessionPosition(null, { ...t0, duration: 0 }),
    false
  );
  assert.equal(
    shouldSyncMediaSessionPosition(null, { ...t0, playbackRate: 0 }),
    false
  );

  // Smooth steady playback ticks (250ms and 3s later) do not churn setPositionState
  assert.equal(
    shouldSyncMediaSessionPosition(t0, {
      ...t0,
      position: 100.25,
      syncedAtMs: 10_250,
    }),
    false
  );
  assert.equal(
    shouldSyncMediaSessionPosition(t0, {
      ...t0,
      position: 103.1,
      syncedAtMs: 13_000,
    }),
    false
  );

  // Play/pause toggle, speed change, duration change, or seek jump sync immediately
  assert.equal(
    shouldSyncMediaSessionPosition(t0, {
      ...t0,
      isPlaying: false,
      position: 100.5,
      syncedAtMs: 10_500,
    }),
    true
  );
  assert.equal(
    shouldSyncMediaSessionPosition(t0, {
      ...t0,
      playbackRate: 1.5,
      position: 100.5,
      syncedAtMs: 10_500,
    }),
    true
  );
  assert.equal(
    shouldSyncMediaSessionPosition(t0, {
      ...t0,
      duration: 1460,
      position: 100.5,
      syncedAtMs: 10_500,
    }),
    true
  );
  assert.equal(
    shouldSyncMediaSessionPosition(t0, {
      ...t0,
      position: 190,
      syncedAtMs: 10_500,
    }),
    true
  );
});

test('shouldCommitPlaybackTimeUpdate throttles hidden-OSD timeupdate ticks to 1Hz while keeping visible OSD smooth', () => {
  // Hidden OSD: suppresses sub-second 4Hz chatter within the same integer second
  assert.equal(
    shouldCommitPlaybackTimeUpdate({
      osdVisible: false,
      isScrubbing: false,
      prevCommittedSeconds: 120.05,
      nextSeconds: 120.3,
    }),
    false
  );
  assert.equal(
    shouldCommitPlaybackTimeUpdate({
      osdVisible: false,
      isScrubbing: false,
      prevCommittedSeconds: 120.05,
      nextSeconds: 120.85,
    }),
    false
  );
  // Hidden OSD: commits cleanly on integer-second rollovers and seeks
  assert.equal(
    shouldCommitPlaybackTimeUpdate({
      osdVisible: false,
      isScrubbing: false,
      prevCommittedSeconds: 120.85,
      nextSeconds: 121.05,
    }),
    true
  );
  assert.equal(
    shouldCommitPlaybackTimeUpdate({
      osdVisible: false,
      isScrubbing: false,
      prevCommittedSeconds: 120.5,
      nextSeconds: 118.2,
    }),
    true
  );

  // Visible OSD: commits smooth ~4-5Hz updates (>= 0.2s)
  assert.equal(
    shouldCommitPlaybackTimeUpdate({
      osdVisible: true,
      isScrubbing: false,
      prevCommittedSeconds: 120.05,
      nextSeconds: 120.12,
    }),
    false
  );
  assert.equal(
    shouldCommitPlaybackTimeUpdate({
      osdVisible: true,
      isScrubbing: false,
      prevCommittedSeconds: 120.05,
      nextSeconds: 120.3,
    }),
    true
  );

  // Rejects NaN safely
  assert.equal(
    shouldCommitPlaybackTimeUpdate({
      osdVisible: true,
      isScrubbing: false,
      prevCommittedSeconds: 120,
      nextSeconds: Number.NaN,
    }),
    false
  );
});

test('shouldCommitScrubHoverUpdate skips sub-pixel hover jitter while staying instant when scrubbing or hitting track edges', () => {
  assert.equal(shouldCommitScrubHoverUpdate(null, 25.0, false), true);
  assert.equal(shouldCommitScrubHoverUpdate(25.0, 25.03, false), false);
  assert.equal(shouldCommitScrubHoverUpdate(25.0, 25.1, false), true);
  // Scrubbing always commits even for fine deltas
  assert.equal(shouldCommitScrubHoverUpdate(25.0, 25.01, true), true);
  // Track edges commit once when reached, then deduplicate
  assert.equal(shouldCommitScrubHoverUpdate(0.03, 0, false), true);
  assert.equal(shouldCommitScrubHoverUpdate(0, 0, false), false);
  assert.equal(shouldCommitScrubHoverUpdate(99.96, 100, false), true);
  assert.equal(shouldCommitScrubHoverUpdate(100, 100, false), false);
});

test('createPlaybackSnapshot and shouldFlushEpisodeResume keep seek/restart timestamps accurate on immediate close', () => {
  const initial = {
    episodeKey: 'drive:ep-03',
    currentTime: 840,
    duration: 1440,
    ended: true,
  };

  // Ended episodes should not overwrite cleared resume storage
  assert.equal(shouldFlushEpisodeResume(initial), false);

  // Seeking backward from an ended episode updates currentTime and clears ended
  const afterSeek = createPlaybackSnapshot(initial, { currentTime: 615.5 });
  assert.deepEqual(afterSeek, {
    episodeKey: 'drive:ep-03',
    currentTime: 615.5,
    duration: 1440,
    ended: false,
  });
  assert.equal(shouldFlushEpisodeResume(afterSeek), true);

  // Restarting an episode sets currentTime to 0 so closing immediately never resurrects 615.5s
  const afterRestart = createPlaybackSnapshot(afterSeek, { currentTime: 0, ended: false });
  assert.equal(afterRestart.currentTime, 0);
  assert.equal(shouldFlushEpisodeResume(afterRestart), false);

  // Overflowing or NaN timestamps clamp safely
  const clamped = createPlaybackSnapshot(afterSeek, { currentTime: 9999, duration: 1440 });
  assert.equal(clamped.currentTime, 1440);
  const invalid = createPlaybackSnapshot(afterSeek, { currentTime: Number.NaN });
  assert.equal(invalid.currentTime, 0);
});




test('a delayed release event from the previous tab lock cannot orphan its replacement', async () => {
  const { nav, stats } = createFakeWakeLockNav();
  const ctrl = createWakeLockController(nav);
  await ctrl.acquire();
  const previous = stats().sentinels[0];
  previous.released = true;
  assert.equal(await ctrl.handleVisibilityChange('visible'), true);
  previous.triggerExternalRelease();
  assert.equal(ctrl.isActive(), true);
  await ctrl.release();
  assert.equal(stats().sentinels[1].released, true);
  assert.equal(stats().releases, 1);
});

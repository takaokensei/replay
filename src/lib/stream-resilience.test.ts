import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createWakeLockController,
  decideOnlineRecoveryAction,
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

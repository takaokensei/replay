import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HLS_CDN_URLS,
  loadHlsFromMirrors,
  shouldPreloadHlsRuntime,
  type HlsConstructorLike,
} from './hls-loader.ts';

test('loadHlsFromMirrors returns immediately if global Hls constructor already exists', async () => {
  const fakeCtor = (() => {}) as unknown as HlsConstructorLike;
  fakeCtor.isSupported = () => true;
  const loadedUrls: string[] = [];

  const result = await loadHlsFromMirrors(
    HLS_CDN_URLS,
    async (url) => {
      loadedUrls.push(url);
    },
    () => fakeCtor
  );

  assert.equal(result, fakeCtor);
  assert.equal(loadedUrls.length, 0);
});

test('loadHlsFromMirrors falls back to secondary CDN mirror when primary fails', async () => {
  const fakeCtor = (() => {}) as unknown as HlsConstructorLike;
  fakeCtor.isSupported = () => true;
  let globalHls: HlsConstructorLike | null = null;
  const attempted: string[] = [];

  const result = await loadHlsFromMirrors(
    HLS_CDN_URLS,
    async (url) => {
      attempted.push(url);
      if (attempted.length === 1) {
        throw new Error('primary CDN offline');
      }
      globalHls = fakeCtor;
    },
    () => globalHls
  );

  assert.equal(result, fakeCtor);
  assert.deepEqual(attempted, [...HLS_CDN_URLS]);
});

test('loadHlsFromMirrors returns null cleanly when all mirrors fail', async () => {
  const result = await loadHlsFromMirrors(
    HLS_CDN_URLS,
    async () => {
      throw new Error('offline');
    },
    () => null
  );

  assert.equal(result, null);
});

test('shouldPreloadHlsRuntime returns true only for live MSE-capable Drive playback', () => {
  assert.equal(
    shouldPreloadHlsRuntime({
      open: true,
      source: 'drive',
      hasDriveFileId: true,
      hasAccessToken: true,
      isPreview: false,
      mseCapable: true,
    }),
    true
  );

  assert.equal(
    shouldPreloadHlsRuntime({
      open: false,
      source: 'drive',
      hasDriveFileId: true,
      hasAccessToken: true,
      mseCapable: true,
    }),
    false
  );

  assert.equal(
    shouldPreloadHlsRuntime({
      open: true,
      source: 'local',
      hasDriveFileId: false,
      hasAccessToken: true,
      mseCapable: true,
    }),
    false
  );

  assert.equal(
    shouldPreloadHlsRuntime({
      open: true,
      source: 'drive',
      hasDriveFileId: true,
      hasAccessToken: true,
      isPreview: true,
      mseCapable: true,
    }),
    false
  );

  assert.equal(
    shouldPreloadHlsRuntime({
      open: true,
      source: 'drive',
      hasDriveFileId: true,
      hasAccessToken: false,
      mseCapable: true,
    }),
    false
  );

  assert.equal(
    shouldPreloadHlsRuntime({
      open: true,
      source: 'drive',
      hasDriveFileId: true,
      hasAccessToken: true,
      mseCapable: false,
    }),
    false
  );
});


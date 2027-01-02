import test from 'node:test';
import assert from 'node:assert/strict';
import { GoogleDriveAuthExpiredError } from './google-drive';
import { startDirect, resumeAfterNativeError } from './native-media';

const remote = { streamUrl: 'remote', probeUrl: 'probe', subtitleBaseUrl: '', thumbBaseUrl: '' };
test('original MP4 opens while metadata is pending and retains the remote recovery source', async () => {
  let resolve!: (value: typeof remote) => void;
  const ticket = new Promise<typeof remote>(done => { resolve = done; });
  const started: string[] = [];
  const pending = startDirect(ticket, Promise.resolve('local'), new AbortController().signal, s => started.push(s.streamUrl));
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(started, ['local']);
  resolve(remote);
  assert.deepEqual(await pending, {...remote, streamUrl:'local', recoveryUrl:'remote'});
});
test('native failure recovers remotely and metadata downtime preserves a verified native source', async () => {
  const signal = new AbortController().signal;
  assert.equal(await startDirect(Promise.resolve(remote), Promise.resolve(undefined), signal, () => assert.fail()), remote);
  const session = await startDirect(Promise.reject(new TypeError('offline')), Promise.resolve('local'), signal, () => {});
  assert.equal(session.streamUrl, 'local');
});
test('revocation and cancellation never publish stale playback', async () => {
  const controller = new AbortController();
  await assert.rejects(startDirect(Promise.reject(new GoogleDriveAuthExpiredError()), Promise.resolve('local'), controller.signal, () => assert.fail()), GoogleDriveAuthExpiredError);
  controller.abort();
  await assert.rejects(startDirect(Promise.resolve(remote), Promise.resolve('local'), controller.signal, () => assert.fail()), {name:'AbortError'});
});
test('preserve pending seek and fall back to the last snapshot if the element reset', () => {
  assert.equal(resumeAfterNativeError(80, 0, 23), 80);
  assert.equal(resumeAfterNativeError(null, 0, 108.25), 108.25);
  assert.equal(resumeAfterNativeError(null, 15.125, 108), 15.125);
});

import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import { DriveMediaCache } from './driveMediaCache.ts';
import { registerDriveStreamRoutes } from './driveStreamRoutes.ts';

test('direct playback forwards Drive backoff without an early retry', async t => {
  t.mock.method(DriveMediaCache.prototype, 'ensureWarmDownload', () => {});
  const app = express();
  app.use(express.json());
  registerDriveStreamRoutes(app);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => { server.close(); });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}/api/drive`;
  const request = globalThis.fetch;
  const response = await request(base + '/stream-ticket', {
    method: 'POST',
    headers: { Authorization: 'Bearer synthetic', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileId: 'fixture01', fileName: 'fixture.mp4' }),
  });
  assert.equal(response.status, 200);
  const { ticket } = await response.json();
  const url = base + '/stream/' + ticket;
  const upstream = t.mock.method(globalThis, 'fetch');
  for (const [status, delay] of [[503, '12'], [429, 'Wed, 21 Oct 2037 07:28:00 GMT']] as const) {
    upstream.mock.mockImplementation(() => Promise.resolve(
      new Response('busy', { status, headers: { 'Retry-After': delay } })
    ));
    upstream.mock.resetCalls();
    const res = await request(url);
    assert.equal(upstream.mock.callCount(), 1);
    assert.equal(res.status, status);
    assert.equal(res.headers.get('retry-after'), delay);
    assert.match(res.headers.get('cache-control') ?? '', /no-store/);
    assert.equal(await res.text(), '');
  }
  upstream.mock.mockImplementationOnce(() => Promise.resolve(new Response(null, { status: 503 })));
  upstream.mock.mockImplementation(() => Promise.resolve(new Response('ok')));
  assert.equal(await (await request(url)).text(), 'ok');
});

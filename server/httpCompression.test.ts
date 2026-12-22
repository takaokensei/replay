import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import zlib from 'node:zlib';
import express from 'express';
import {
  appendVaryHeader,
  createHttpCompressionMiddleware,
  isCompressibleContentType,
  negotiateContentEncoding,
  shouldBypassCompressionPath,
} from './httpCompression.ts';

test('negotiateContentEncoding prefers br over gzip and respects q-values', () => {
  assert.equal(negotiateContentEncoding('gzip, deflate, br'), 'br');
  assert.equal(negotiateContentEncoding('gzip, deflate'), 'gzip');
  assert.equal(negotiateContentEncoding('br;q=0, gzip;q=1'), 'gzip');
  assert.equal(negotiateContentEncoding('br;q=0.5, gzip;q=0.9'), 'gzip');
  assert.equal(negotiateContentEncoding('br;q=0.8, gzip;q=0.8'), 'br');
  assert.equal(negotiateContentEncoding('identity'), null);
  assert.equal(negotiateContentEncoding('br;q=0, gzip;q=0'), null);
  assert.equal(negotiateContentEncoding(undefined), null);
});

test('isCompressibleContentType includes text/JS/JSON/SVG and excludes SSE/binary media', () => {
  assert.equal(isCompressibleContentType('application/javascript; charset=utf-8'), true);
  assert.equal(isCompressibleContentType('application/json; charset=utf-8'), true);
  assert.equal(isCompressibleContentType('text/css; charset=utf-8'), true);
  assert.equal(isCompressibleContentType('text/html'), true);
  assert.equal(isCompressibleContentType('image/svg+xml'), true);
  assert.equal(isCompressibleContentType('application/manifest+json'), true);

  assert.equal(isCompressibleContentType('text/event-stream'), false);
  assert.equal(isCompressibleContentType('video/mp4'), false);
  assert.equal(isCompressibleContentType('image/webp'), false);
  assert.equal(isCompressibleContentType('application/octet-stream'), false);
  assert.equal(isCompressibleContentType(undefined), false);
});

test('shouldBypassCompressionPath skips video/HLS/thumb/media-proxy routes', () => {
  assert.equal(shouldBypassCompressionPath('/api/drive/stream/abc'), true);
  assert.equal(shouldBypassCompressionPath('/api/drive/hls/session/master.m3u8'), true);
  assert.equal(shouldBypassCompressionPath('/api/drive/thumb/123'), true);
  assert.equal(shouldBypassCompressionPath('/api/recap/media-proxy'), true);

  assert.equal(shouldBypassCompressionPath('/api/games'), false);
  assert.equal(shouldBypassCompressionPath('/assets/index-abc.js'), false);
});

test('appendVaryHeader preserves existing Origin value without duplicating Accept-Encoding', () => {
  assert.equal(appendVaryHeader(undefined, 'Accept-Encoding'), 'Accept-Encoding');
  assert.equal(
    appendVaryHeader('Origin', 'Accept-Encoding'),
    'Origin, Accept-Encoding'
  );
  assert.equal(
    appendVaryHeader('Origin, Accept-Encoding', 'Accept-Encoding'),
    'Origin, Accept-Encoding'
  );
  assert.equal(appendVaryHeader('*', 'Accept-Encoding'), '*');
});

async function fetchRaw(
  port: number,
  path: string,
  headers: Record<string, string> = {}
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  return await new Promise((resolve, reject) => {
    const req = http.request(
      { hostname: '127.0.0.1', port, path, method: 'GET', headers },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
          })
        );
      }
    );
    req.on('error', reject);
    req.end();
  });
}

test('createHttpCompressionMiddleware compresses large JSON with br/gzip and leaves small/binary/range untouched', async () => {
  const app = express();
  app.use(createHttpCompressionMiddleware({ thresholdBytes: 512 }));

  const largePayload = {
    items: Array.from({ length: 40 }, (_, i) => ({
      id: i + 1,
      title: `Chronicle Entry #${i + 1} — Legend of the Distant Horizon`,
      genre: 'RPG',
      hoursPlayed: i * 3,
    })),
  };

  app.get('/api/large', (_req, res) => {
    res.setHeader('Vary', 'Origin');
    res.json(largePayload);
  });

  app.get('/api/small', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/drive/stream/video', (_req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.send('x'.repeat(2048));
  });

  app.get('/binary', (_req, res) => {
    res.setHeader('Content-Type', 'image/png');
    res.send(Buffer.alloc(2048, 0x41));
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const port = address.port;

  try {
    // 1. Brotli compression on large JSON
    const brRes = await fetchRaw(port, '/api/large', {
      'Accept-Encoding': 'gzip, deflate, br',
    });
    assert.equal(brRes.status, 200);
    assert.equal(brRes.headers['content-encoding'], 'br');
    assert.match(String(brRes.headers.vary), /Origin/);
    assert.match(String(brRes.headers.vary), /Accept-Encoding/);
    const expectedJson = JSON.stringify(largePayload);
    assert.ok(brRes.body.length < expectedJson.length / 2);
    assert.equal(zlib.brotliDecompressSync(brRes.body).toString('utf8'), expectedJson);

    // 2. Gzip fallback when client does not accept br
    const gzRes = await fetchRaw(port, '/api/large', {
      'Accept-Encoding': 'gzip',
    });
    assert.equal(gzRes.status, 200);
    assert.equal(gzRes.headers['content-encoding'], 'gzip');
    assert.equal(zlib.gunzipSync(gzRes.body).toString('utf8'), expectedJson);

    // 3. Small responses stay uncompressed
    const smallRes = await fetchRaw(port, '/api/small', {
      'Accept-Encoding': 'br, gzip',
    });
    assert.equal(smallRes.status, 200);
    assert.equal(smallRes.headers['content-encoding'], undefined);
    assert.equal(smallRes.body.toString('utf8'), JSON.stringify({ ok: true }));

    // 4. Bypassed streaming path stays uncompressed
    const streamRes = await fetchRaw(port, '/api/drive/stream/video', {
      'Accept-Encoding': 'br, gzip',
    });
    assert.equal(streamRes.headers['content-encoding'], undefined);
    assert.equal(streamRes.body.length, 2048);

    // 5. Binary image stays uncompressed
    const binRes = await fetchRaw(port, '/binary', {
      'Accept-Encoding': 'br, gzip',
    });
    assert.equal(binRes.headers['content-encoding'], undefined);
    assert.equal(binRes.body.length, 2048);

    // 6. Range requests stay uncompressed
    const rangeRes = await fetchRaw(port, '/api/large', {
      'Accept-Encoding': 'br, gzip',
      Range: 'bytes=0-100',
    });
    assert.equal(rangeRes.headers['content-encoding'], undefined);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('createHttpCompressionMiddleware streams large (>256KB) express.static files without backpressure deadlock', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-compress-test-'));
  const bigJsContent = Array.from(
    { length: 4000 },
    (_, i) => `export const entry_${i} = "REPLAY_STATIC_CHUNK_PAYLOAD_${i}";`
  ).join('\n');
  fs.writeFileSync(path.join(tmpDir, 'bundle.js'), bigJsContent, 'utf8');

  const app = express();
  app.use(createHttpCompressionMiddleware());
  app.use(express.static(tmpDir));

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const port = address.port;

  try {
    const brRes = await fetchRaw(port, '/bundle.js', {
      'Accept-Encoding': 'br, gzip',
    });
    assert.equal(brRes.status, 200);
    assert.equal(brRes.headers['content-encoding'], 'br');
    assert.ok(brRes.body.length < bigJsContent.length / 4);
    assert.equal(
      zlib.brotliDecompressSync(brRes.body).toString('utf8'),
      bigJsContent
    );

    const gzRes = await fetchRaw(port, '/bundle.js', {
      'Accept-Encoding': 'gzip',
    });
    assert.equal(gzRes.status, 200);
    assert.equal(gzRes.headers['content-encoding'], 'gzip');
    assert.equal(zlib.gunzipSync(gzRes.body).toString('utf8'), bigJsContent);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import express from 'express';
import {
  DriveMediaCache,
  parseSingleByteRange,
  selectMediaCacheEvictions,
} from './driveMediaCache.ts';

test('parseSingleByteRange handles open-ended, bounded, suffix, and invalid ranges accurately', () => {
  assert.equal(parseSingleByteRange(undefined, 1000), null);
  assert.deepEqual(parseSingleByteRange('bytes=0-99', 1000), { start: 0, end: 99 });
  assert.deepEqual(parseSingleByteRange('bytes=500-', 1000), { start: 500, end: 999 });
  assert.deepEqual(parseSingleByteRange('bytes=500-9999', 1000), { start: 500, end: 999 });
  assert.deepEqual(parseSingleByteRange('bytes=-200', 1000), { start: 800, end: 999 });
  assert.equal(parseSingleByteRange('bytes=1000-1100', 1000), 'invalid');
  assert.equal(parseSingleByteRange('bytes=500-400', 1000), 'invalid');
  assert.equal(parseSingleByteRange('bytes=-', 1000), 'invalid');
  assert.equal(parseSingleByteRange('items=0-10', 1000), 'invalid');
});

test('selectMediaCacheEvictions evicts oldest unprotected entries to satisfy file count and byte budgets', () => {
  const entries = [
    { fileId: 'a', sizeBytes: 400, lastAccessAt: 100 },
    { fileId: 'b', sizeBytes: 400, lastAccessAt: 200 },
    { fileId: 'c', sizeBytes: 400, lastAccessAt: 300, protected: true },
  ];

  // Budget 850 bytes -> evicts oldest 'a' (remaining: b + c = 800 <= 850)
  assert.deepEqual(selectMediaCacheEvictions(entries, 6, 850), ['a']);
  // Budget 500 bytes -> evicts 'a' and 'b', never evicts protected 'c'
  assert.deepEqual(selectMediaCacheEvictions(entries, 6, 500), ['a', 'b']);
  // File count limit 2 -> evicts 'a'
  assert.deepEqual(selectMediaCacheEvictions(entries, 2, 5000), ['a']);
  // Within all budgets -> no evictions
  assert.deepEqual(selectMediaCacheEvictions(entries, 6, 5000), []);
});

test('DriveMediaCache downloads atomically from HTTP upstream, serves 206 Byte-Ranges from local disk, and enforces LRU limits', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-cache-unit-'));
  const payload = Buffer.from('0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ');

  // Spin up a tiny ephemeral local HTTP server simulating Google Drive upstream
  const upstream = http.createServer((req, res) => {
    if (req.url === '/oversized') {
      res.writeHead(200, { 'Content-Length': String(999_999) });
      res.end('too big');
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'video/x-matroska',
      'Content-Length': String(payload.length),
    });
    res.end(payload);
  });
  await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const upstreamPort = (upstream.address() as { port: number }).port;

  const cache = new DriveMediaCache({
    baseDir: tmpDir,
    maxFileBytes: 1024,
    maxTotalBytes: 150,
    maxFiles: 2,
  });

  // Express app exposing serveLocalFileRange
  const rangeApp = express();
  rangeApp.get('/media/:id', (req, res) => {
    const filePath = cache.getReadyFilePath(req.params.id);
    if (!filePath) {
      res.status(404).end();
      return;
    }
    cache.serveLocalFileRange(req, res, filePath, 'video/webm');
  });
  const rangeServer = http.createServer(rangeApp);
  await new Promise<void>((resolve) => rangeServer.listen(0, '127.0.0.1', resolve));
  const rangePort = (rangeServer.address() as { port: number }).port;

  try {
    cache.ensureWarmDownload({
      fileId: 'ep_one_12345',
      driveUrl: `http://127.0.0.1:${upstreamPort}/ep1`,
      accessToken: 'tok_test',
    });

    // Wait up to 2s for background download to promote atomically
    const deadline = Date.now() + 2000;
    while (!cache.getReadyFilePath('ep_one_12345') && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 20));
    }
    const readyPath = cache.getReadyFilePath('ep_one_12345');
    assert.ok(readyPath && fs.existsSync(readyPath), 'cached episode file must exist on disk');
    assert.equal(cache.getStatus('ep_one_12345'), 'ready');

    // Verify 206 Partial Content Range response directly from local disk
    const partialRes = await fetch(
      `http://127.0.0.1:${rangePort}/media/ep_one_12345`,
      { headers: { Range: 'bytes=10-19' } }
    );
    assert.equal(partialRes.status, 206);
    assert.equal(partialRes.headers.get('x-media-source'), 'local-cache');
    assert.equal(
      partialRes.headers.get('content-range'),
      `bytes 10-19/${payload.length}`
    );
    assert.equal(await partialRes.text(), 'abcdefghij');

    // Verify invalid range returns 416
    const badRangeRes = await fetch(
      `http://127.0.0.1:${rangePort}/media/ep_one_12345`,
      { headers: { Range: 'bytes=5000-6000' } }
    );
    assert.equal(badRangeRes.status, 416);

    // Verify oversized file is skipped cleanly
    cache.ensureWarmDownload({
      fileId: 'ep_huge_99999',
      driveUrl: `http://127.0.0.1:${upstreamPort}/oversized`,
      accessToken: 'tok_test',
    });
    const skipDeadline = Date.now() + 1500;
    while (cache.getStatus('ep_huge_99999') !== 'skipped' && Date.now() < skipDeadline) {
      await new Promise((r) => setTimeout(r, 20));
    }
    assert.equal(cache.getStatus('ep_huge_99999'), 'skipped');
    assert.equal(cache.getReadyFilePath('ep_huge_99999'), null);
  } finally {
    cache.destroyAll();
    upstream.close();
    rangeServer.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('DriveMediaCache aborts stalled downloads cleanly, removes orphan .part files, and caps skippedFiles memory', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-cache-stall-'));
  const openRes = new Set<http.ServerResponse>();

  const upstream = http.createServer((req, res) => {
    if (req.url === '/stall') {
      res.writeHead(200, { 'Content-Type': 'video/x-matroska' });
      res.write('partial-chunk');
      openRes.add(res);
      res.on('close', () => openRes.delete(res));
      return;
    }
    res.writeHead(200, { 'Content-Length': String(999_999) });
    res.end();
  });
  await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const port = (upstream.address() as { port: number }).port;

  const cache = new DriveMediaCache({
    baseDir: tmpDir,
    maxFileBytes: 1024,
    maxSkippedEntries: 16,
    stallTimeoutMs: 80,
    downloadTimeoutMs: 400,
  });

  try {
    cache.ensureWarmDownload({
      fileId: 'stalled_ep_01',
      driveUrl: `http://127.0.0.1:${port}/stall`,
      accessToken: 'tok_test',
    });

    const deadline = Date.now() + 1500;
    while (cache.getStatus('stalled_ep_01') === 'downloading' && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 25));
    }

    assert.equal(cache.getStatus('stalled_ep_01'), 'idle');
    assert.equal(cache.getReadyFilePath('stalled_ep_01'), null);
    const remainingFiles = fs.readdirSync(tmpDir);
    assert.equal(
      remainingFiles.some((name) => name.endsWith('.part')),
      false,
      'stalled download must clean up orphan .part file'
    );

    // Verify skippedFiles Set evicts oldest entries past maxSkippedEntries (16)
    for (let i = 0; i < 20; i += 1) {
      const id = `oversized_ep_${i}`;
      cache.ensureWarmDownload({
        fileId: id,
        driveUrl: `http://127.0.0.1:${port}/oversized_${i}`,
        accessToken: 'tok_test',
      });
      const skipDeadline = Date.now() + 500;
      while (cache.getStatus(id) !== 'skipped' && Date.now() < skipDeadline) {
        await new Promise((r) => setTimeout(r, 10));
      }
    }
    assert.equal(cache.getStatus('oversized_ep_0'), 'idle');
    assert.equal(cache.getStatus('oversized_ep_19'), 'skipped');
  } finally {
    for (const r of openRes) r.destroy();
    cache.destroyAll();
    upstream.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});


test('a partial warm download never replaces the episode and a full retry succeeds', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-partial-'));
  const cache = new DriveMediaCache({ baseDir: dir, maxFileBytes: 1024 });
  const server = http.createServer((req, res) => {
    if (req.url === '/full') return res.end('abcdefgh');
    res.writeHead(206, { 'Content-Range': 'bytes 4-7/8' });
    res.end('efgh');
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  const fileId = 'episode01';
  const download = async (route: string) => {
    cache.ensureWarmDownload({
      fileId, driveUrl: `http://127.0.0.1:${port}/${route}`, accessToken: 'synthetic',
    });
    const deadline = Date.now() + 3000;
    while (cache.getStatus(fileId) === 'downloading' && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  };
  try {
    await download('partial');
    assert.equal(cache.getStatus(fileId), 'idle');
    assert.deepEqual(fs.readdirSync(dir), []);
    await download('full');
    assert.equal(fs.readFileSync(cache.getReadyFilePath(fileId)!, 'utf8'), 'abcdefgh');
  } finally {
    server.close();
    cache.destroyAll();
  }
});

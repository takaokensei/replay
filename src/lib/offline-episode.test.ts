import test from 'node:test';
import assert from 'node:assert/strict';
import { episodeKey, listDownloads, canPrepareNext, verifyDriveCopy, slotKey, verifyRange } from './offline-episode';

test('offline files are isolated by account, profile and series', async () => {
  const keys = await Promise.all([['a', 'b', 'c'], ['b', 'b', 'c'], ['a', 'c', 'c'], ['a', 'b', 'd']].map(slotKey));
  assert.equal(new Set(keys).size, 4);
  await assert.rejects(slotKey(['', 'b', 'c']));
  await assert.rejects(slotKey(['a', 'b']));
});

test('offline bytes require exact partial responses', () => {
  const part = (status: number, value: string) => new Response(null, {status, headers: {'Content-Range': value}});
  verifyRange(part(206, 'bytes 4-7/10'), 4, 7, 10);
  for (const status of [200, 401, 403, 416, 429, 503]) {
    assert.throws(() => verifyRange(part(status, 'bytes 4-7/10'), 4, 7, 10));
  }
  assert.throws(() => verifyRange(part(206, 'bytes 0-3/10'), 4, 7, 10));
});

test('legacy and new downloads coexist without mixing series or trusting stored paths', async () => {
  const scope = await slotKey(['a', 'b', 'c']);
  const saved = { name: 'test', version: '1', size: 10, bytes: 5 };
  const record = (id: string) => JSON.stringify({ ...saved, id });
  const entries = {
    [scope]: record('legacy'),
    [episodeKey(scope, 'second')]: record('second'),
    [episodeKey(scope, 'third')]: record('third'),
    [episodeKey(scope, 'fourth')]: record('wrong'),
    [episodeKey(scope, 'bad')]: '{',
    [scope + '.invalid']: JSON.stringify({ ...saved, id: 'invalid', bytes: 11 }),
    [await slotKey(['a','b','another'])]: record('other'),
  };
  assert.deepEqual(listDownloads(scope, entries).map(x => x.id), ['legacy','second','third']);
  assert.throws(() => episodeKey(scope, '../file'));
});

test('skip preparation with low buffer, data saver, slow links or no network', () => {
  assert.equal(canPrepareNext(25, true), true);
  assert.equal(canPrepareNext(10, true), false);
  assert.equal(canPrepareNext(25, false), false);
  assert.equal(canPrepareNext(25, true, {saveData:true}), false);
  assert.equal(canPrepareNext(25, true, {effectiveType:'3g'}), false);
  assert.equal(canPrepareNext(25, true, {downlink:1}), false);
});

test('online playback checks permission, trash, version and size', async (t) => {
  const saved = { id:'file', name:'episode', version:'1', size:10, bytes:10 };
  let meta = { ...saved, capabilities:{canDownload:true}, trashed:false, mimeType:'video/mp4' };
  t.mock.method(globalThis, 'fetch', async () => Response.json(meta));
  const check = () => verifyDriveCopy(saved, 'fixture', new AbortController().signal);
  await check();
  for (const change of [{version:'2'}, {size:11}, {trashed:true}, {capabilities:{canDownload:false}}]) {
    const before = meta;
    meta = { ...before, ...change };
    await assert.rejects(check());
    meta = before;
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readLibraryResponse } from './library-response';

test('library reads and writes reject fallback HTML, malformed JSON and unrelated objects', async () => {
  for (const key of ['games', 'game', 'updatedCount', 'deleted', 'deletedCount', 'export'] as const) {
    for (const response of [
      new Response('<!DOCTYPE html>private', { headers: { 'Content-Type': 'text/html' } }),
      new Response('<html>private', { headers: { 'Content-Type': 'application/json' } }),
      Response.json({}), Response.json(null), Response.json({ games: [null] }),
      Response.json({ game: {}, games: 'wrong', deleted: false, updatedCount: -1 }),
      new Response('wrong endpoint', { status: 404 }),
    ]) {
      await assert.rejects(readLibraryResponse(response, key, 'en'), /library service/);
    }
  }
  await assert.rejects(readLibraryResponse(Response.json({}), 'games', 'pt-BR'), /biblioteca/);
  await assert.rejects(readLibraryResponse(Response.json({}), 'games', 'ja'), /ライブラリ/);
});

test('valid library responses include an actual empty library and explicit acknowledgements', async () => {
  const game = { id: 42, title: 'A' };
  for (const [key, value] of [
    ['game', game], ['games', [game]], ['games', []], ['deleted', true],
    ['updatedCount', 0], ['deletedCount', 5],
  ] as const) {
    const data = { [key]: value };
    assert.deepEqual(await readLibraryResponse(Response.json(data), key, 'en'), data);
  }
  assert.deepEqual(await readLibraryResponse(Response.json({ error: 'missing' }, { status: 404 }),
    'deleted', 'en'), { error: 'missing' });
});

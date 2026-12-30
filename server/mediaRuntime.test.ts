import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectMediaRuntime } from './mediaRuntime.ts';

test('missing media binaries preserve the direct streaming capability', () => {
  const path = process.env.PATH;
  try {
    process.env.PATH = '/nonexistent';
    const media = inspectMediaRuntime();
    assert.equal(media.direct, true);
    assert.equal(media.ready, false);
    assert.equal(media.probe, false);
    assert.equal(media.encode, false);
  } finally {
    process.env.PATH = path;
  }
});

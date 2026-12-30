import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resetMediaBinariesCacheForTest, resolveMediaBinaries } from './mediaBinaries.ts';
import { inspectMediaRuntime } from './mediaRuntime.ts';

test('missing media binaries preserve the direct streaming capability', () => {
  const env = process.env;
  try {
    process.env = { ...env, PATH: '/nonexistent', FFMPEG_PATH: '', FFPROBE_PATH: '' };
    resetMediaBinariesCacheForTest();
    // Simulate a deployment with neither system nor bundled executables.
    const media = inspectMediaRuntime(resolveMediaBinaries({ skipBundled: true }));
    assert.equal(media.direct, true);
    assert.equal(media.ready, false);
    assert.equal(media.probe, false);
    assert.equal(media.encode, false);
  } finally {
    process.env = env;
    resetMediaBinariesCacheForTest();
  }
});

test('readiness checks the selected binaries and requires both encoder names', {
  skip: process.platform === 'win32',
}, () => {
  const env = process.env;
  const dir = mkdtempSync(join(tmpdir(), 'replay-binaries-'));
  const binary = join(dir, 'custom-media');
  try {
    process.env = { ...env, PATH: dir, FFMPEG_PATH: binary, FFPROBE_PATH: binary };
    resetMediaBinariesCacheForTest();
    const install = (encoders: string) => writeFileSync(binary,
      `#!/bin/sh
if [ "$1" = "-version" ]; then exit 0; fi
printf '%s\\n' '${encoders}'
`, { mode: 0o755 });
    install(' V....D libx264 H.264\n A..... aac AAC');
    assert.equal(inspectMediaRuntime().ready, true);
    install(' V....D libx264 H.264\n A..... libfdk_aac Alternate (codec aac)');
    assert.equal(inspectMediaRuntime().encode, false);
    install(' V....D libx264rgb Alternate (codec libx264)\n A..... aac AAC');
    assert.equal(inspectMediaRuntime().encode, false);
  } finally {
    process.env = env;
    resetMediaBinariesCacheForTest();
    rmSync(dir, { recursive: true, force: true });
  }
});

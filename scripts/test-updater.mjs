import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { manifest, validate } from './update-manifest.mjs';

const dir = mkdtempSync(join(tmpdir(), 'replay-sign-'));
const key = join(dir, 'test.key');
const signer = (...args) => execFileSync(process.env.TAURI_CLI || 'tauri', ['signer', ...args], {
  stdio:'ignore', env:{ ...process.env, TAURI_SIGNING_PRIVATE_KEY_PATH:key, TAURI_SIGNING_PRIVATE_KEY_PASSWORD:'' }
});
try {
  signer('generate', '--ci', '-w', key);
  const pub = readFileSync(key + '.pub', 'utf8');
  const version = '1.5.0-preview.1';
  const payload = Buffer.from('isolated test package');
  for (const name of ['test-setup.exe', 'test-installer.exe', 'test.app.tar.gz', 'test.AppImage']) {
    const file = join(dir, name);
    writeFileSync(file, payload);
    signer('sign', file, '--app-version', version);
  }
  const result = manifest(dir, version, pub, 'Test');
  assert.equal(result.channel, 'preview');
  assert.equal(Object.keys(result.platforms).length, 5);
  assert.throws(() => manifest(dir, '1.5.0', pub, '' ));
  const sig = result.platforms['windows-x86_64'].signature;
  for (const value of [Buffer.from('tampered'), payload.subarray(0, 5)]) {
    assert.throws(() => validate(value, 'test-setup.exe', version, sig, pub));
  }
  assert.throws(() => validate(payload, 'test-installer.exe', version, sig, pub));
  rmSync(join(dir, 'test.AppImage'));
  assert.throws(() => manifest(dir, version, pub, ''));
  console.log('Verified isolated CLI signatures, version/channel, filename, corruption, truncation and missing target.');
} finally {
  rmSync(dir, {recursive:true, force:true});
}

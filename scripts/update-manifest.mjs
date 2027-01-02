import assert from 'node:assert/strict';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const decode = text => Buffer.from(text.trim(), 'base64');
const lines = text => decode(text).toString('utf8').trim().split(/\r?\n/);

// Accept the prehashed Ed25519 format produced by Tauri CLI 2.13.
// Check both the package signature and the authenticated version/file comment.
export function validate(bytes, filename, version, signature, publicKey) {
  const key = decode(lines(publicKey)[1]);
  const [, encoded, comment, global] = lines(signature);
  const packet = decode(encoded);
  assert.equal(key.length, 42);
  assert.equal(packet.length, 74);
  assert.equal(packet.toString('ascii', 0, 2), 'ED');
  assert(key.subarray(2, 10).equals(packet.subarray(2, 10)), 'Wrong signing key');
  const signer = createPublicKey({
    format: 'der', type: 'spki',
    key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), key.subarray(10)]),
  });
  const sig = packet.subarray(10);
  assert(verify(null, createHash('blake2b512').update(bytes).digest(), signer, sig), 'Invalid package');
  assert(comment.startsWith('trusted comment: '));
  const trusted = comment.slice('trusted comment: '.length);
  assert(verify(null, Buffer.concat([sig, Buffer.from(trusted)]), signer, decode(global)), 'Invalid comment');
  const fields = trusted.split('\t');
  assert.deepEqual(fields.filter(x => x.startsWith('version:')), ['version:' + version]);
  assert.deepEqual(fields.filter(x => x.startsWith('file:')), ['file:' + filename]);
}

export function manifest(dir, version, publicKey, notes) {
  assert(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-preview\.[1-9]\d*)?$/.test(version));
  const platforms = {};
  const files = readdirSync(dir);
  for (const [suffix, targets] of [
    ['-installer.exe', ['windows-x86_64-custom']],
    ['-setup.exe', ['windows-x86_64']],
    ['.app.tar.gz', ['darwin-x86_64', 'darwin-aarch64']],
    ['.AppImage', ['linux-x86_64']],
  ]) {
    const matches = files.filter(name => name.endsWith(suffix));
    assert.equal(matches.length, 1, 'Missing or duplicate ' + suffix);
    const [name] = matches;
    assert(/^[a-zA-Z0-9_.-]+$/.test(name));
    const path = join(dir, name);
    const signature = readFileSync(path + '.sig', 'utf8').trim();
    validate(readFileSync(path), name, version, signature, publicKey);
    const url = 'https://github.com/takaokensei/replay/releases/download/v' + version + '/' + name;
    for (const target of targets) platforms[target] = { url, signature };
  }
  return { version, channel: version.includes('-') ? 'preview' : 'stable',
    notes, pub_date: new Date().toISOString(), platforms };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const version = JSON.parse(readFileSync('package.json')).version;
  const result = manifest('packages', version, process.env.UPDATER_PUBLIC_KEY, process.env.NOTES);
  const name = result.channel === 'preview' ? 'preview.json' : 'latest.json';
  writeFileSync(join('packages', name), JSON.stringify(result, null, 2), { flag: 'wx' });
}

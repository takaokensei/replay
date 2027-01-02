import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const read = path => readFileSync(path, 'utf8');
const version = JSON.parse(read('package.json')).version;
for (const [root, name] of [['src-tauri', 'replay'], ['src-installer', 'replay-installer']]) {
  const config = root + '/tauri.conf.json';
  assert.equal(JSON.parse(read(config)).version, version, config);
  for (const file of ['Cargo.toml', 'Cargo.lock']) {
    const path = root + '/' + file;
    const entry = read(path).split('name = "' + name + '"')[1];
    assert.equal(entry?.match(/^\s*version = "([^"]+)"/)?.[1], version, path);
  }
}
assert.equal(JSON.parse(read('src-installer/payload/manifest.json')).version, version);
if (process.argv[2]) assert.equal(process.argv[2], 'v' + version);
console.log(version);

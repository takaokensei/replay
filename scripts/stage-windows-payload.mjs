#!/usr/bin/env node
/**
 * Stages the compiled Windows REPLAY executable into `src-installer/payload/replay.exe.gz`
 * and writes `src-installer/payload/manifest.json` before compiling `src-installer`.
 *
 * Usage:
 *   node scripts/stage-windows-payload.mjs
 *   node scripts/stage-windows-payload.mjs --source src-tauri/target/release/replay.exe
 *   node scripts/stage-windows-payload.mjs --placeholder
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const rootDir = process.cwd();
const tauriConfPath = path.join(rootDir, 'src-tauri', 'tauri.conf.json');
const payloadDir = path.join(rootDir, 'src-installer', 'payload');
const outputGzPath = path.join(payloadDir, 'replay.exe.gz');
const outputManifestPath = path.join(payloadDir, 'manifest.json');

const args = process.argv.slice(2);
const isPlaceholder = args.includes('--placeholder');
const sourceFlagIdx = args.indexOf('--source');
const explicitSource = sourceFlagIdx !== -1 ? args[sourceFlagIdx + 1] : null;

const tauriConf = JSON.parse(fs.readFileSync(tauriConfPath, 'utf8'));
const version = String(tauriConf.version || '1.2.0');

fs.mkdirSync(payloadDir, { recursive: true });

if (isPlaceholder) {
  const placeholderBytes = Buffer.from(`REPLAY ${version} dev placeholder payload\n`, 'utf8');
  const gz = zlib.gzipSync(placeholderBytes, { level: 9 });
  fs.writeFileSync(outputGzPath, gz);
  fs.writeFileSync(
    outputManifestPath,
    JSON.stringify(
      {
        version,
        uncompressedBytes: placeholderBytes.length,
        compressedBytes: gz.length,
        sha256: crypto.createHash('sha256').update(placeholderBytes).digest('hex'),
      },
      null,
      2
    ) + '\n'
  );
  console.log(`Staged placeholder payload (${gz.length} bytes) for REPLAY v${version}`);
  process.exit(0);
}

const candidates = explicitSource
  ? [path.resolve(rootDir, explicitSource)]
  : [
      path.join(rootDir, 'src-tauri', 'target', 'release', 'replay.exe'),
      path.join(rootDir, 'src-tauri', 'target', 'release', 'REPLAY.exe'),
    ];

const sourcePath = candidates.find((candidate) => fs.existsSync(candidate));
if (!sourcePath) {
  console.error(
    `Could not locate compiled Windows executable. Checked:\n${candidates.map((c) => `  - ${c}`).join('\n')}`
  );
  process.exit(1);
}

const rawBytes = fs.readFileSync(sourcePath);
if (rawBytes.length < 1024 * 64) {
  console.error(`Refusing to package suspiciously small executable (${rawBytes.length} bytes): ${sourcePath}`);
  process.exit(1);
}

const compressedBytes = zlib.gzipSync(rawBytes, { level: 9 });
const sha256 = crypto.createHash('sha256').update(rawBytes).digest('hex');

fs.writeFileSync(outputGzPath, compressedBytes);
fs.writeFileSync(
  outputManifestPath,
  JSON.stringify(
    {
      version,
      uncompressedBytes: rawBytes.length,
      compressedBytes: compressedBytes.length,
      sha256,
    },
    null,
    2
  ) + '\n'
);

const ratio = ((compressedBytes.length / rawBytes.length) * 100).toFixed(1);
console.log(
  `Staged REPLAY v${version} Windows payload: ${sourcePath} -> ${outputGzPath} (${rawBytes.length} B -> ${compressedBytes.length} B, ${ratio}%)`
);

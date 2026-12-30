// Test-only Node preload. Substitute a local file origin for the synthetic Drive ID.
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import express from 'express';
import path from 'node:path';

const port = Number(process.env.PORT) + 100;
const file = path.join(process.env.FIXTURE_DIR, 'fixture.mp4');
const app = express();
app.get('/fixture', (_, res) => res.sendFile(file));
app.listen(port, '127.0.0.1');
const source = 'https://www.googleapis.com/drive/v3/files/fixture01?';
const local = value => typeof value === 'string' && value.startsWith(source)
  ? `http://127.0.0.1:${port}/fixture` : value;
const request = globalThis.fetch;
const spawn = cp.spawn;
globalThis.fetch = (url, options) => request(local(url), options);
cp.spawn = (command, args, options) => spawn(command, args.map(local), options);
syncBuiltinESMExports();

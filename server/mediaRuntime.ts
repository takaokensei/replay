import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getMediaBinaries } from './mediaBinaries.ts';
import type { RequestHandler } from 'express';

export function inspectMediaRuntime(binaries = getMediaBinaries()) {
  const { ffprobeAvailable: probe, ffmpegPath } = binaries;
  const encoders = ffmpegPath && spawnSync(ffmpegPath, ['-hide_banner', '-encoders'], {
    encoding: 'utf8', timeout: 4000,
  });
  // Match the encoder column only. Alternative implementations also mention
  // the codec in their descriptions but cannot be invoked by the same name.
  const encode = !!encoders && encoders.status === 0
    && /^\s*V\S+\s+libx264\s/m.test(encoders.stdout)
    && /^\s*A\S+\s+aac\s/m.test(encoders.stdout);
  let scratch = false;
  try {
    rmdirSync(mkdtempSync(join(tmpdir(), 'replay-check-')));
    scratch = true;
  } catch {
    // A read-only filesystem still permits direct play.
  }
  return { direct: true, probe, encode, scratch, ready: probe && encode && scratch };
}

// Never include request paths, OAuth tokens, FFmpeg arguments, or child stderr.
export const mediaMetrics: RequestHandler = (req, res, next) => {
  const route = req.path.split('/')[1];
  if (!['stream-ticket','stream','probe','hls','transcode','subtitle'].includes(route))
    return next();
  const start = performance.now();
  const requestId = crypto.randomUUID();
  res.setHeader('X-Request-Id', requestId);
  res.once('close', () => {
    if (process.env.REPLAY_MEDIA_METRICS === '1' || res.statusCode >= 400) {
      console.info(JSON.stringify({ requestId, route, status: res.statusCode,
        elapsedMs: Math.round(performance.now() - start), complete: res.writableFinished }));
    }
  });
  next();
};

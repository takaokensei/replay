import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RequestHandler } from 'express';

export function inspectMediaRuntime() {
  const options = { encoding: 'utf8', timeout: 4000 } as const;
  const probe = spawnSync('ffprobe', ['-version'], options).status === 0;
  const encoders = spawnSync('ffmpeg', ['-hide_banner', '-encoders'], options);
  const encode = encoders.status === 0 && /\blibx264\b/.test(encoders.stdout)
    && /\baac\b/.test(encoders.stdout);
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

import { spawnSync } from 'child_process';
import fs from 'fs';
import { createRequire } from 'module';

export interface MediaBinaryCapabilities {
  ffmpegPath: string | null;
  ffprobePath: string | null;
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
  hlsAvailable: boolean;
}

export interface ResolveMediaBinariesOptions {
  env?: NodeJS.ProcessEnv;
  skipBundled?: boolean;
  probeCandidate?: (candidate: string) => boolean;
}

const require = createRequire(import.meta.url);

function loadBundledFfmpegPath(): string | null {
  try {
    const resolved = require('ffmpeg-static') as unknown;
    return typeof resolved === 'string' && resolved.trim() ? resolved.trim() : null;
  } catch {
    return null;
  }
}

function loadBundledFfprobePath(): string | null {
  try {
    const mod = require('ffprobe-static') as unknown;
    if (typeof mod === 'string' && mod.trim()) return mod.trim();
    if (
      mod &&
      typeof mod === 'object' &&
      'path' in mod &&
      typeof (mod as { path?: unknown }).path === 'string'
    ) {
      const candidate = (mod as { path: string }).path.trim();
      return candidate || null;
    }
    return null;
  } catch {
    return null;
  }
}

function defaultProbeBinary(candidate: string): boolean {
  if (!candidate || !candidate.trim()) return false;
  const trimmed = candidate.trim();

  // If this looks like a filesystem path, verify it exists and ensure execute bit when possible.
  if (trimmed.includes('/') || trimmed.includes('\\')) {
    try {
      if (!fs.existsSync(trimmed)) return false;
      try {
        fs.accessSync(trimmed, fs.constants.X_OK);
      } catch {
        // Container build unpackers occasionally strip +x from node_modules static binaries
        try {
          fs.chmodSync(trimmed, 0o755);
        } catch {
          // Ignore permission errors on read-only mounts; spawnSync will confirm usability
        }
      }
    } catch {
      return false;
    }
  }

  try {
    const res = spawnSync(trimmed, ['-version'], {
      stdio: 'ignore',
      timeout: 3000,
    });
    return !res.error && res.status === 0;
  } catch {
    return false;
  }
}

function pickFirstWorkingCandidate(
  candidates: ReadonlyArray<string | null | undefined>,
  probe: (candidate: string) => boolean
): string | null {
  const seen = new Set<string>();
  for (const raw of candidates) {
    if (!raw || typeof raw !== 'string') continue;
    const candidate = raw.trim();
    if (!candidate || seen.has(candidate)) continue;
    seen.add(candidate);
    if (probe(candidate)) {
      return candidate;
    }
  }
  return null;
}

/**
 * Resolves executable `ffmpeg` and `ffprobe` binaries in deterministic priority order:
 * 1. Explicit environment override (`FFMPEG_PATH` / `FFPROBE_PATH`)
 * 2. System binary on `PATH` (`ffmpeg` / `ffprobe`)
 * 3. Bundled static npm binaries (`ffmpeg-static` / `ffprobe-static`) for slim Cloud Run containers
 */
export function resolveMediaBinaries(
  options: ResolveMediaBinariesOptions = {}
): MediaBinaryCapabilities {
  const env = options.env ?? process.env;
  const probe = options.probeCandidate ?? defaultProbeBinary;

  const ffmpegCandidates: Array<string | null | undefined> = [
    env.FFMPEG_PATH,
    'ffmpeg',
    options.skipBundled ? null : loadBundledFfmpegPath(),
  ];
  const ffprobeCandidates: Array<string | null | undefined> = [
    env.FFPROBE_PATH,
    'ffprobe',
    options.skipBundled ? null : loadBundledFfprobePath(),
  ];

  const ffmpegPath = pickFirstWorkingCandidate(ffmpegCandidates, probe);
  const ffprobePath = pickFirstWorkingCandidate(ffprobeCandidates, probe);
  const ffmpegAvailable = Boolean(ffmpegPath);
  const ffprobeAvailable = Boolean(ffprobePath);

  return {
    ffmpegPath,
    ffprobePath,
    ffmpegAvailable,
    ffprobeAvailable,
    hlsAvailable: ffmpegAvailable && ffprobeAvailable,
  };
}

let cachedCapabilities: MediaBinaryCapabilities | null = null;

export function getMediaBinaries(): MediaBinaryCapabilities {
  if (!cachedCapabilities) {
    cachedCapabilities = resolveMediaBinaries();
  }
  return cachedCapabilities;
}

export function resetMediaBinariesCacheForTest(): void {
  cachedCapabilities = null;
}

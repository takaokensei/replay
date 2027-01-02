import { spawn, type ChildProcess } from 'child_process';
import { randomBytes } from 'crypto';
import { Readable } from 'stream';
import type express from 'express';
import fs from 'fs';
import {
  planPlayback,
  resolvePlayableVideoMimeType,
  sanitizeSeekStartSeconds,
  shouldPreferLiveTranscode,
} from '../src/lib/player-utils.ts';
import {
  AUTO_SYNC_SAMPLE_RATE,
  computeSubtitleAutoSyncOffset,
  extractAudioVoiceActivityFromPcm16,
  type AutoSyncCueWindowItem,
} from '../src/lib/subtitle-autosync.ts';
import {
  buildHlsVodPlaylist,
  canCopyHlsAudioTrack,
  computeHlsSegmentCount,
  DriveHlsSessionManager,
  HLS_SEGMENT_DURATION_SECONDS,
} from './hlsSessionManager.ts';
import { DriveMediaCache } from './driveMediaCache.ts';
import { asPlainObject, redactSensitiveLogText } from './apiSecurity.ts';
import { getMediaBinaries } from './mediaBinaries.ts';

import { type DriveStreamTicket, saveTicket, revokeTicket, sharedTickets, readSharedTicket } from './mediaTickets.ts';
import { AdmissionQueue } from './admission.ts';

const DRIVE_STREAM_TICKET_TTL_MS = 20 * 60 * 1000;
const DRIVE_FILE_ID_PATTERN = /^[a-zA-Z0-9_-]{8,128}$/;
const DRIVE_TICKET_PATTERN = /^[a-f0-9]{48}$/;
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;
const MAX_DRIVE_ACCESS_TOKEN_LENGTH = 4096;
const SAFE_BYTE_RANGE_PATTERN = /^bytes=\d*-\d*(?:,\s*\d*-\d*)*$/i;
const MAX_CONCURRENT_TRANSCODES = 6;
export const MAX_CONCURRENT_PROBES = 8;
const MAX_CONCURRENT_SUBTITLES = 4;
const MAX_CONCURRENT_THUMBS = 2;
const MAX_CONCURRENT_AUTOSYNC = 2;
const MAX_CONCURRENT_AUDIO_CLIPS = 2;
const MAX_TRANSCODE_TIMING_WAITERS = 128;
const MAX_TRANSCODE_TIMING_WAITERS_PER_KEY = 8;
const MAX_FRAMECRC_BUFFER_CHARS = 4096;
const DRIVE_STREAM_CONNECT_TIMEOUT_MS = 20_000;
const AUDIO_CLIP_CACHE_TTL_MS = 5 * 60 * 1000;
const AUDIO_CLIP_CACHE_MAX_ENTRIES = 30;
const AUDIO_CLIP_MAX_BYTES = 1_200_000;
const AUDIO_CLIP_TIMEOUT_MS = 8_500;
const PROBE_FAILURE_CACHE_TTL_MS = 15_000;
/**
 * Maximum single-response Byte-Range chunk forwarded on `/api/drive/stream/:ticket` (8 MiB).
 * Cloud Run HTTP/1.1 rejects non-chunked responses over 32 MiB with HTTP 500; capping open-ended
 * `Range: bytes=0-` requests to 8 MiB keeps every 206 Partial Content response well under 32 MiB
 * while remaining 100% RFC 7233 compliant for HTML5 `<video>` streaming and seeking.
 */
export const MAX_DIRECT_STREAM_RANGE_BYTES = 8 * 1024 * 1024;
const MAX_NON_CHUNKED_DIRECT_RESPONSE_BYTES = 16 * 1024 * 1024;

/**
 * Normalizes and caps a client HTTP `Range` header to at most `maxChunkBytes` per response.
 * - `bytes=0-` -> `bytes=0-8388607`
 * - `bytes=0-1` -> `bytes=0-1` (preserved verbatim)
 * - `bytes=1000-999999999` -> `bytes=1000-8389607`
 * - `bytes=-65536` -> `bytes=-65536` (suffix capped to `maxChunkBytes`)
 * Returns `null` when absent, malformed, or multi-range.
 */
export function buildCappedDriveRangeHeader(
  rawRangeHeader: string | undefined | null,
  maxChunkBytes: number = MAX_DIRECT_STREAM_RANGE_BYTES
): string | null {
  if (typeof rawRangeHeader !== 'string') return null;
  const trimmed = rawRangeHeader.trim();
  if (!trimmed || trimmed.length > 128 || !SAFE_BYTE_RANGE_PATTERN.test(trimmed)) {
    return null;
  }
  const safeMax = Math.max(64 * 1024, Math.floor(maxChunkBytes));
  const match = /^bytes=(\d*)-(\d*)$/i.exec(trimmed);
  if (!match) return null;

  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return null;

  if (!rawStart && rawEnd) {
    const suffixLen = Number.parseInt(rawEnd, 10);
    if (!Number.isSafeInteger(suffixLen) || suffixLen <= 0) return null;
    return `bytes=-${Math.min(suffixLen, safeMax)}`;
  }

  const start = Number.parseInt(rawStart, 10);
  if (!Number.isSafeInteger(start) || start < 0) return null;

  if (!rawEnd) {
    return `bytes=${start}-${start + safeMax - 1}`;
  }

  const requestedEnd = Number.parseInt(rawEnd, 10);
  if (!Number.isSafeInteger(requestedEnd) || requestedEnd < start) return null;

  const cappedEnd = Math.min(requestedEnd, start + safeMax - 1);
  return `bytes=${start}-${cappedEnd}`;
}

/**
 * Shared admission check ensuring `/probe`, `/hls/.../playlist.m3u8`, and
 * `/hls/.../seg_*.ts` all honor `MAX_CONCURRENT_PROBES` when a probe is not
 * already cached or coalesced in-flight.
 */
export function canAdmitDriveProbe(
  hasCachedOrInFlight: boolean,
  activeProbeCount: number,
  maxConcurrent: number = MAX_CONCURRENT_PROBES
): boolean {
  if (hasCachedOrInFlight) return true;
  return activeProbeCount < Math.max(1, Math.floor(maxConcurrent));
}

export interface DriveAutoSyncArgsOptions {
  driveUrl: string;
  accessToken: string;
  localInputPath?: string | null;
  windowStartSeconds: number;
  windowDurationSeconds: number;
  audioStreamIndex: number | null;
}

/**
 * Builds FFmpeg arguments to extract a fast, voice-bandpass-filtered (300Hz–3400Hz)
 * mono 8kHz 16-bit PCM audio slice for FFT cross-correlation subtitle auto-sync.
 */
export function buildDriveAutoSyncFfmpegArgs({
  driveUrl,
  accessToken,
  localInputPath = null,
  windowStartSeconds,
  windowDurationSeconds,
  audioStreamIndex,
}: DriveAutoSyncArgsOptions): string[] {
  const safeStart = sanitizeSeekStartSeconds(windowStartSeconds);
  const safeDuration = Math.max(
    25,
    Math.min(120, Math.round(Number(windowDurationSeconds) || 90))
  );
  const useLocal = Boolean(localInputPath && localInputPath.trim());
  const args: string[] = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-threads',
    '1',
    '-probesize',
    useLocal ? '1M' : '4M',
    '-analyzeduration',
    useLocal ? '1000000' : '4000000',
  ];

  if (!useLocal) {
    args.push(
      '-reconnect',
      '1',
      '-reconnect_streamed',
      '1',
      '-reconnect_delay_max',
      '4',
      '-headers',
      `Authorization: Bearer ${accessToken}\r\n`
    );
  }

  if (safeStart > 0) {
    args.push('-ss', String(safeStart));
  }

  args.push(
    '-t',
    String(safeDuration),
    '-i',
    useLocal ? String(localInputPath).trim() : driveUrl,
    '-vn',
    '-sn',
    '-dn',
    '-map',
    audioStreamIndex !== null ? `0:${audioStreamIndex}` : '0:a:0?',
    '-af',
    'highpass=f=300,lowpass=f=3400',
    '-ac',
    '1',
    '-ar',
    String(AUTO_SYNC_SAMPLE_RATE),
    '-f',
    's16le',
    'pipe:1'
  );

  return args;
}

export interface DriveAudioClipArgsOptions {
  driveUrl: string;
  accessToken: string;
  localInputPath?: string | null;
  startSeconds: number;
  durationSeconds: number;
  audioStreamIndex: number | null;
}

export interface ExtractedDriveAudioClip {
  base64: string;
  mimeType: 'audio/mpeg';
  startSeconds: number;
  durationSeconds: number;
}

/**
 * Builds deterministic FFmpeg arguments to extract a compact 16 kHz mono 32 kbps MP3
 * dialogue clip from an authenticated Drive stream for multimodal subtitle translation.
 */
export function buildDriveAudioClipFfmpegArgs({
  driveUrl,
  accessToken,
  localInputPath = null,
  startSeconds,
  durationSeconds,
  audioStreamIndex,
}: DriveAudioClipArgsOptions): string[] {
  const rawStart = Number(startSeconds);
  const safeStart = Number.isFinite(rawStart)
    ? Math.max(0, Math.min(28_800, Math.round(rawStart * 10) / 10))
    : 0;
  const rawDuration = Number(durationSeconds);
  const safeDuration = Number.isFinite(rawDuration)
    ? Math.max(4, Math.min(34, Math.round(rawDuration * 10) / 10))
    : 18;
  const safeAudioIdx =
    typeof audioStreamIndex === 'number' &&
    Number.isInteger(audioStreamIndex) &&
    audioStreamIndex >= 0 &&
    audioStreamIndex <= 64
      ? audioStreamIndex
      : null;
  const useLocal = Boolean(localInputPath && localInputPath.trim());

  const args: string[] = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-threads',
    '1',
    '-probesize',
    useLocal ? '512k' : '2M',
    '-analyzeduration',
    useLocal ? '500000' : '2000000',
  ];

  if (!useLocal) {
    args.push(
      '-reconnect',
      '1',
      '-reconnect_streamed',
      '1',
      '-reconnect_delay_max',
      '4',
      '-headers',
      `Authorization: Bearer ${accessToken}\r\n`
    );
  }

  if (safeStart > 0) {
    args.push('-ss', String(safeStart));
  }

  args.push(
    '-i',
    useLocal ? String(localInputPath).trim() : driveUrl,
    '-t',
    String(safeDuration),
    '-vn',
    '-sn',
    '-dn',
    '-map',
    safeAudioIdx !== null ? `0:${safeAudioIdx}` : '0:a:0?',
    '-c:a',
    'libmp3lame',
    '-ac',
    '1',
    '-ar',
    '16000',
    '-b:a',
    '32k',
    '-f',
    'mp3',
    'pipe:1'
  );

  return args;
}

let activeDriveTicketResolver: ((ticket: string) => DriveStreamTicket | null) | null = null;
let activeMediaCacheResolver: ((fileId: string) => string | null) | null = null;
const activeAudioClipProcs = new Set<ChildProcess>();
const driveAudioClipCache = new Map<
  string,
  { clip: ExtractedDriveAudioClip; expiresAt: number }
>();

/**
 * Extracts a short, bounded MP3 clip from an already-authenticated Drive stream ticket.
 * Strictly validates the ticket through server-side ticket storage (no arbitrary URLs,
 * no OAuth tokens exposed to callers), with LRU caching, byte limits, and timeouts.
 */
export async function extractDriveAudioClipForTranslation(params: {
  ticket: string;
  startSeconds: number;
  durationSeconds: number;
  audioStreamIndex?: number | null;
}): Promise<ExtractedDriveAudioClip | null> {
  if (!activeDriveTicketResolver) return null;
  const ticket = typeof params.ticket === 'string' ? params.ticket.trim() : '';
  const entry = sharedTickets ? await readSharedTicket(ticket) : activeDriveTicketResolver(ticket);
  if (!entry) return null;

  const rawStart = Number(params.startSeconds);
  if (!Number.isFinite(rawStart) || rawStart < 0) return null;
  const safeStart = Math.max(0, Math.min(28_800, Math.round(rawStart * 10) / 10));
  const rawDuration = Number(params.durationSeconds);
  const safeDuration = Number.isFinite(rawDuration)
    ? Math.max(4, Math.min(34, Math.round(rawDuration * 10) / 10))
    : 18;
  const safeAudioIdx =
    typeof params.audioStreamIndex === 'number' &&
    Number.isInteger(params.audioStreamIndex) &&
    params.audioStreamIndex >= 0 &&
    params.audioStreamIndex <= 64
      ? params.audioStreamIndex
      : null;

  const cacheKey = `${entry.fileId}:${safeAudioIdx ?? 'def'}:${Math.floor(
    safeStart * 2
  )}:${Math.ceil(safeDuration)}`;
  const now = Date.now();
  const cached = driveAudioClipCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    // LRU touch
    driveAudioClipCache.delete(cacheKey);
    driveAudioClipCache.set(cacheKey, cached);
    return cached.clip;
  }
  if (cached) {
    driveAudioClipCache.delete(cacheKey);
  }

  if (activeAudioClipProcs.size >= MAX_CONCURRENT_AUDIO_CLIPS) {
    return null;
  }

  const driveUrl = buildDriveMediaDownloadUrl(entry.fileId);
  const localInputPath = activeMediaCacheResolver?.(entry.fileId) ?? null;
  const args = buildDriveAudioClipFfmpegArgs({
    driveUrl,
    accessToken: entry.accessToken,
    localInputPath,
    startSeconds: safeStart,
    durationSeconds: safeDuration,
    audioStreamIndex: safeAudioIdx,
  });

  const ffmpegBin = getMediaBinaries().ffmpegPath;
  if (!ffmpegBin) {
    return null;
  }

  return new Promise<ExtractedDriveAudioClip | null>((resolve) => {
    let settled = false;
    const finish = (result: ExtractedDriveAudioClip | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      activeAudioClipProcs.delete(ff);
      resolve(result);
    };

    const ff = spawn(ffmpegBin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    activeAudioClipProcs.add(ff);

    const chunks: Buffer[] = [];
    let totalBytes = 0;

    const timeout = setTimeout(() => {
      if (!ff.killed) ff.kill('SIGKILL');
      finish(null);
    }, AUDIO_CLIP_TIMEOUT_MS);

    ff.stdout.on('data', (chunk: Buffer) => {
      if (totalBytes >= AUDIO_CLIP_MAX_BYTES) return;
      const remaining = AUDIO_CLIP_MAX_BYTES - totalBytes;
      const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
      chunks.push(slice);
      totalBytes += slice.length;
    });

    ff.stderr.on('data', () => {
      // Drain stderr to prevent child pipe backpressure
    });

    ff.on('error', () => {
      finish(null);
    });

    ff.on('close', () => {
      if (totalBytes < 1024) {
        finish(null);
        return;
      }
      const clip: ExtractedDriveAudioClip = {
        base64: Buffer.concat(chunks).toString('base64'),
        mimeType: 'audio/mpeg',
        startSeconds: safeStart,
        durationSeconds: safeDuration,
      };
      if (driveAudioClipCache.size >= AUDIO_CLIP_CACHE_MAX_ENTRIES) {
        const oldestKey = driveAudioClipCache.keys().next().value;
        if (oldestKey) driveAudioClipCache.delete(oldestKey);
      }
      driveAudioClipCache.set(cacheKey, {
        clip,
        expiresAt: Date.now() + AUDIO_CLIP_CACHE_TTL_MS,
      });
      finish(clip);
    });
  });
}

export interface DriveSubtitleArgsOptions {
  driveUrl: string;
  accessToken: string;
  localInputPath?: string | null;
  streamIndex: number;
  startSeconds?: number;
  /** Native 'ass' preserves PlayRes, [V4+ Styles], \pos/\move/\an coordinates, and filters graphics cleanly */
  format?: 'ass' | 'webvtt';
  /** Fast initial probe (4M/3s) for sub-3s caption startup, with 16M escalation fallback */
  fastProbe?: boolean;
}

/**
 * Builds FFmpeg arguments for embedded Drive MKV/MP4 subtitle extraction.
 * - Uses native `-c:s copy -f ass` for ASS/SSA tracks to preserve exact spatial `\pos`/`\an` typesetting
 * - Falls back to `-f webvtt` for SRT/WebVTT/mov_text tracks
 * - Supports fast 4MB/3s startup probe (`fastProbe: true`) with 16MB/10s Blu-Ray fallback
 * - Enables HTTP reconnects so mid-file Google Drive resets do not silently truncate tracks
 * - Supports playhead-first `-copyts -ss <start>` seeking while preserving exact episode timestamps
 */
export function buildDriveSubtitleFfmpegArgs({
  driveUrl,
  accessToken,
  localInputPath = null,
  streamIndex,
  startSeconds = 0,
  format = 'webvtt',
  fastProbe = false,
}: DriveSubtitleArgsOptions): string[] {
  const safeStart = sanitizeSeekStartSeconds(startSeconds);
  const useLocal = Boolean(localInputPath && localInputPath.trim());
  const args: string[] = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-threads',
    '1',
    // No `-fflags nobuffer`: it discards packets read while probing, which are the first lines.
    '-probesize',
    useLocal ? '2M' : fastProbe ? '4M' : '16M',
    '-analyzeduration',
    useLocal ? '1500000' : fastProbe ? '3000000' : '10000000',
  ];

  if (!useLocal) {
    args.push(
      '-reconnect',
      '1',
      '-reconnect_streamed',
      '1',
      '-reconnect_delay_max',
      '4',
      '-headers',
      `Authorization: Bearer ${accessToken}\r\n`
    );
  }

  if (safeStart > 0) {
    args.push('-copyts', '-ss', String(safeStart));
  }

  args.push(
    '-i',
    useLocal ? String(localInputPath).trim() : driveUrl,
    '-vn',
    '-an',
    '-dn',
    '-map',
    `0:${streamIndex}`
  );

  if (format === 'ass') {
    args.push('-c:s', 'copy', '-f', 'ass', '-flush_packets', '1', 'pipe:1');
  } else {
    args.push('-f', 'webvtt', '-flush_packets', '1', 'pipe:1');
  }

  return args;
}

/**
 * Parses FFmpeg `framecrc` single-frame telemetry output (from pipe:3) to recover
 * the exact initial video keyframe PTS offset in seconds relative to requested `-ss`.
 * Example: `#tb 0: 1/1000` + `0, -3062, -2979, ...` -> `-2.979` seconds.
 */
export function parseFramecrcInitialOffsetSeconds(raw: string): number | null {
  if (!raw) return null;
  const tbMatch = raw.match(/^#tb\s+0:\s*(\d+)\/(\d+)/m);
  if (!tbMatch) return null;
  const num = Number.parseInt(tbMatch[1], 10);
  const den = Number.parseInt(tbMatch[2], 10);
  if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0) return null;

  const lines = raw.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const cols = trimmed.split(',').map((c) => c.trim());
    if (cols.length < 3 || cols[0] !== '0') continue;
    const pts = Number.parseInt(cols[2], 10);
    if (!Number.isFinite(pts)) continue;
    const sec = (pts * num) / den;
    if (!Number.isFinite(sec)) return null;
    return Math.round(sec * 1000) / 1000;
  }
  return null;
}

export interface DriveTranscodeArgsOptions {
  driveUrl: string;
  accessToken: string;
  localInputPath?: string | null;
  startSeconds: number;
  audioStreamIndex: number | null;
  compatMode: boolean;
  canCopyVideo: boolean;
  canCopyAudio?: boolean;
  /** Optional extra pipe FD (e.g. 3) to emit 1-frame `framecrc` keyframe PTS telemetry with zero extra seeks */
  reportInitialPtsFd?: number;
}

/**
 * Builds deterministic FFmpeg arguments for fragmented MP4 live streaming.
 * - Uses 2MB / 1.5s probe limits (or 512k / 0.5s when backed by local disk cache)
 * - Places `-noaccurate_seek` before `-ss` when stream-copying H.264 on seeks (`startSeconds > 0`)
 *   so copied video and re-encoded AAC audio start cleanly at the exact same IDR keyframe
 *   instead of freezing video for 5–8 seconds waiting for audio/GOP alignment.
 */
export function buildDriveTranscodeFfmpegArgs({
  driveUrl,
  accessToken,
  localInputPath = null,
  startSeconds,
  audioStreamIndex,
  compatMode,
  canCopyVideo,
  canCopyAudio = false,
  reportInitialPtsFd,
}: DriveTranscodeArgsOptions): string[] {
  const useLocal = Boolean(localInputPath && localInputPath.trim());
  const args: string[] = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-fflags',
    '+discardcorrupt',
    '-probesize',
    useLocal ? '512k' : '2M',
    '-analyzeduration',
    useLocal ? '500000' : '1500000',
    '-threads',
    '0',
  ];

  if (!useLocal) {
    args.push(
      '-reconnect',
      '1',
      '-reconnect_streamed',
      '1',
      '-reconnect_delay_max',
      '4',
      '-headers',
      `Authorization: Bearer ${accessToken}\r\n`
    );
  }

  if (startSeconds > 0) {
    if (canCopyVideo) {
      args.push('-noaccurate_seek');
    }
    args.push('-ss', String(startSeconds));
  }

  const videoFilter = compatMode
    ? "scale='min(1280,trunc(iw/2)*2)':-2:flags=fast_bilinear,format=yuv420p"
    : 'scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p';

  args.push(
    '-i',
    useLocal ? String(localInputPath).trim() : driveUrl,
    '-map',
    '0:v:0?',
    '-map',
    audioStreamIndex !== null ? `0:${audioStreamIndex}` : '0:a:0?',
    '-sn',
    '-dn'
  );

  if (canCopyVideo) {
    args.push('-c:v', 'copy');
  } else {
    args.push(
      '-vsync',
      'passthrough',
      '-vf',
      videoFilter,
      '-c:v',
      'libx264',
      '-profile:v',
      compatMode ? 'main' : 'high',
      '-level:v',
      compatMode ? '3.1' : '4.1',
      '-preset',
      'ultrafast',
      '-tune',
      'zerolatency',
      '-crf',
      compatMode ? '24' : '22',
      '-g',
      '48',
      '-keyint_min',
      '48',
      '-pix_fmt',
      'yuv420p'
    );
  }

  if (canCopyAudio) args.push('-c:a', 'copy');
  else args.push('-af', 'aresample=async=1000', '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', compatMode ? '128k' : '160k');
  args.push(
    '-max_muxing_queue_size',
    '2048',
    '-start_at_zero',
    '-avoid_negative_ts',
    'make_zero',
    '-flush_packets',
    '1',
    '-movflags',
    'frag_keyframe+empty_moov+default_base_moof',
    '-frag_duration',
    '450000',
    '-f',
    'mp4',
    'pipe:1'
  );

  if (
    canCopyVideo &&
    startSeconds > 0 &&
    typeof reportInitialPtsFd === 'number' &&
    Number.isInteger(reportInitialPtsFd) &&
    reportInitialPtsFd >= 3
  ) {
    args.push(
      '-map',
      '0:v:0?',
      '-frames:v',
      '1',
      '-c:v',
      'copy',
      '-f',
      'framecrc',
      `pipe:${reportInitialPtsFd}`
    );
  }

  return args;
}

export function isValidDriveAccessToken(token: string): boolean {
  if (!token || token.length > MAX_DRIVE_ACCESS_TOKEN_LENGTH) return false;
  if (CONTROL_CHAR_PATTERN.test(token)) return false;
  return !/\s/.test(token);
}

export function isValidDriveTicketFormat(ticket: string): boolean {
  return DRIVE_TICKET_PATTERN.test(ticket);
}

const TEXT_SUBTITLE_CODECS = new Set([
  'subrip',
  'srt',
  'ass',
  'ssa',
  'webvtt',
  'mov_text',
  'text',
  'utf8',
  'tx3g',
]);

function buildDriveMediaDownloadUrl(fileId: string): string {
  return `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
    fileId
  )}?alt=media&supportsAllDrives=true`;
}

function driveRetryAfter(response: Response): string | null {
  if (response.status !== 429 && response.status !== 503) return null;
  const value = response.headers.get('retry-after')?.trim();
  if (!value) return null;
  if (/^\d+$/.test(value)) return value;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toUTCString() === value
    ? value : null;
}

/**
 * Registers authenticated Google Drive Video Streaming Proxy routes:
 * - Short-lived opaque tickets keeping OAuth tokens out of URLs
 * - Direct HTTP Byte-Range streaming (HEAD/GET)
 * - FFprobe media track & codec inspection
 * - On-the-fly WebVTT subtitle extraction
 * - Scrubbing JPEG thumbnail generation
 * - Concurrency-capped FFmpeg live fMP4 transcoding
 */
export function registerDriveStreamRoutes(app: express.Express): void {
  const driveStreamTickets = new Map<string, DriveStreamTicket>();
  const hlsManager = new DriveHlsSessionManager();
  const transcodeQueue = new AdmissionQueue(MAX_CONCURRENT_TRANSCODES);
  const mediaCache = new DriveMediaCache();
  const activeTranscodeProcs = new Map<string, ChildProcess>();
  const activeProbeProcs = new Set<ChildProcess>();
  const inFlightProbes = new Map<
    string,
    Promise<{
      duration: number | null;
      videoCodec: string | null;
      videoPixFmt: string | null;
      needsTranscode: boolean;
      audioTracks: Array<{
        streamIndex: number;
        language: string | null;
        title: string | null;
        codec: string | null;
        channels: number | null;
      }>;
      subtitleTracks: Array<{
        streamIndex: number;
        language: string | null;
        title: string | null;
        codec: string | null;
        isTextBased: boolean;
        isDefault: boolean;
        isForced: boolean;
      }>;
      chapters: Array<{
        title: string;
        startSeconds: number;
        endSeconds?: number;
      }>;
    }>
  >();
  const activeSubtitleProcs = new Set<ChildProcess>();
  const activeThumbProcs = new Set<ChildProcess>();
  const activeAutoSyncProcs = new Set<ChildProcess>();
  process.once('exit', () => {
    for (const group of [activeTranscodeProcs, activeProbeProcs, activeSubtitleProcs,
      activeThumbProcs, activeAutoSyncProcs]) {
      for (const proc of group.values()) if (!proc.killed) proc.kill('SIGKILL');
    }
  });
  const driveSubtitleCache = new Map<
    string,
    { text: string; format: 'ass' | 'webvtt'; expiresAt: number }
  >();
  const driveThumbCache = new Map<string, { buf: Buffer; expiresAt: number }>();
  const transcodeTimingCache = new Map<
    string,
    {
      requestedStartSeconds: number;
      actualStartSeconds: number;
      driftSeconds: number;
      exact: boolean;
      expiresAt: number;
    }
  >();
  const transcodeTimingWaiters = new Map<
    string,
    Array<
      (timing: {
        requestedStartSeconds: number;
        actualStartSeconds: number;
        driftSeconds: number;
        exact: boolean;
      }) => void
    >
  >();
  function recordTranscodeTiming(
    timingKey: string,
    timing: {
      requestedStartSeconds: number;
      actualStartSeconds: number;
      driftSeconds: number;
      exact: boolean;
    }
  ) {
    if (transcodeTimingCache.size >= 240) {
      const oldestKey = transcodeTimingCache.keys().next().value;
      if (oldestKey) transcodeTimingCache.delete(oldestKey);
    }
    transcodeTimingCache.set(timingKey, {
      ...timing,
      expiresAt: Date.now() + 10 * 60_000,
    });
    const waiters = transcodeTimingWaiters.get(timingKey);
    if (waiters && waiters.length > 0) {
      transcodeTimingWaiters.delete(timingKey);
      for (const fn of waiters) {
        fn(timing);
      }
    }
  }
  const driveProbeCache = new Map<
    string,
    {
      payload: {
        duration: number | null;
        videoCodec: string | null;
        videoPixFmt: string | null;
        needsTranscode: boolean;
        audioTracks: Array<{
          streamIndex: number;
          language: string | null;
          title: string | null;
          codec: string | null;
          channels: number | null;
        }>;
        subtitleTracks: Array<{
          streamIndex: number;
          language: string | null;
          title: string | null;
          codec: string | null;
          isTextBased: boolean;
          isDefault: boolean;
          isForced: boolean;
        }>;
        chapters: Array<{
          title: string;
          startSeconds: number;
          endSeconds?: number;
        }>;
      };
      expiresAt: number;
    }
  >();
  const driveProbeFailureCache = new Map<string, number>();

  function cleanupDriveTicket(ticket: string) {
    driveStreamTickets.delete(ticket);
    hlsManager.destroyTicket(ticket);
    const proc = activeTranscodeProcs.get(ticket);
    if (proc) {
      if (!proc.killed) proc.kill('SIGKILL');
      activeTranscodeProcs.delete(ticket);
    }
  }

  function pruneExpiredDriveTickets() {
    const now = Date.now();
    for (const [key, entry] of Array.from(driveStreamTickets.entries())) {
      if (entry.expiresAt <= now) {
        cleanupDriveTicket(key);
      }
    }
    while (driveStreamTickets.size > 200) {
      const oldest = driveStreamTickets.keys().next().value;
      if (!oldest) break;
      cleanupDriveTicket(oldest);
    }
  }

  function getValidDriveTicket(ticket: string, res?: express.Response): DriveStreamTicket | null {
    if (!isValidDriveTicketFormat(ticket)) {
      return null;
    }
    if (sharedTickets) return res?.locals.mediaTicket ?? null;
    const entry = driveStreamTickets.get(ticket);
    if (!entry || entry.expiresAt <= Date.now()) {
      cleanupDriveTicket(ticket);
      return null;
    }
    // Sliding expiration while watching
    entry.expiresAt = Date.now() + DRIVE_STREAM_TICKET_TTL_MS;
    return entry;
  }

  activeDriveTicketResolver = getValidDriveTicket;
  activeMediaCacheResolver = (fileId: string) => mediaCache.getReadyFilePath(fileId);

  app.post('/api/drive/stream-ticket', async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Missing Google Drive authorization token.' });
      return;
    }
    const body = asPlainObject(req.body);
    if (!body) {
      res.status(400).json({ error: 'Invalid request payload.' });
      return;
    }
    const accessToken = authHeader.slice('Bearer '.length).trim();
    const fileId =
      typeof body.fileId === 'string' ? body.fileId.trim() : '';
    const fileName =
      typeof body.fileName === 'string'
        ? body.fileName.trim().slice(0, 255)
        : '';
    const mimeType =
      typeof body.mimeType === 'string'
        ? body.mimeType.trim().slice(0, 120)
        : '';

    if (
      !isValidDriveAccessToken(accessToken) ||
      !DRIVE_FILE_ID_PATTERN.test(fileId)
    ) {
      res.status(400).json({ error: 'Invalid Google Drive file identifier.' });
      return;
    }

    pruneExpiredDriveTickets();
    const ticket = randomBytes(24).toString('hex');
    const record = {
      fileId,
      accessToken,
      fileName,
      mimeType,
      expiresAt: Date.now() + DRIVE_STREAM_TICKET_TTL_MS,
    };
    try {
      await saveTicket(ticket, record);
    } catch {
      res.status(503).set('Retry-After', '2').json({ code: 'SESSION_STORE_UNAVAILABLE' });
      return;
    }
    if (!sharedTickets) driveStreamTickets.set(ticket, record);

    // Proactively warm local NVMe/tmpfs episode cache at datacenter speed so seeks,
    // HLS transcodes, thumbnails, and subtitles bypass Drive HTTPS round-trips (~2-5s).
    const cachePriority = body.priority === 'prefetch' ? 'prefetch' : 'active';
    mediaCache.ensureWarmDownload({
      fileId,
      driveUrl: buildDriveMediaDownloadUrl(fileId),
      accessToken,
      priority: cachePriority,
    });

    const binaries = getMediaBinaries();
    res.json({
      ticket,
      streamUrl: `/api/drive/stream/${ticket}`,
      ...(binaries.ffmpegAvailable
        ? {
            transcodeUrl: `/api/drive/transcode/${ticket}`,
            transcodeTimingUrl: `/api/drive/transcode-timing/${ticket}`,
            subtitleBaseUrl: `/api/drive/subtitle/${ticket}`,
            thumbBaseUrl: `/api/drive/thumb/${ticket}`,
            subtitleAutoSyncUrl: '/api/drive/subtitle-autosync',
          }
        : {}),
      ...(binaries.hlsAvailable
        ? { hlsPlaylistUrl: `/api/drive/hls/${ticket}/master.m3u8` }
        : {}),
      ...(binaries.ffprobeAvailable
        ? { probeUrl: `/api/drive/probe/${ticket}` }
        : {}),
      capabilities: {
        directStream: true,
        transcode: binaries.ffmpegAvailable,
        hls: binaries.hlsAvailable,
        probe: binaries.ffprobeAvailable,
      },
    });
  });

  async function handleDriveDirectStream(
    req: express.Request,
    res: express.Response
  ) {
    const ticket = String(req.params.ticket ?? '').trim();
    const entry = getValidDriveTicket(ticket, res);

    if (!entry) {
      res.status(401).json({ error: 'Stream session expired.' });
      return;
    }

    // Fast Path: serve Direct Play HTTP Byte-Ranges directly from local NVMe/tmpfs cache (<5ms)
    const localMediaPath = mediaCache.getReadyFilePath(entry.fileId);
    if (localMediaPath) {
      const contentType = resolvePlayableVideoMimeType(
        null,
        entry.fileName,
        entry.mimeType
      );
      if (req.method === 'HEAD') {
        try {
          const stat = fs.statSync(localMediaPath);
          res.status(200);
          res.setHeader('Content-Type', contentType);
          res.setHeader('Accept-Ranges', 'bytes');
          res.setHeader('Content-Length', String(stat.size));
          res.setHeader('Cache-Control', 'private, max-age=300');
          res.setHeader('X-Media-Source', 'local-cache');
          res.end();
          return;
        } catch {
          // Fall through to remote Drive stream if local file was evicted concurrently
        }
      } else if (
        mediaCache.serveLocalFileRange(req, res, localMediaPath, contentType)
      ) {
        return;
      }
    }

    const controller = new AbortController();
    let nodeStream: Readable | null = null;
    const connectTimeout = setTimeout(() => {
      controller.abort();
    }, DRIVE_STREAM_CONNECT_TIMEOUT_MS);

    res.on('close', () => {
      clearTimeout(connectTimeout);
      if (!res.writableEnded) {
        controller.abort();
        if (nodeStream && !nodeStream.destroyed) {
          nodeStream.destroy();
        }
      }
    });

    try {
      const upstreamHeaders: Record<string, string> = {
        Authorization: `Bearer ${entry.accessToken}`,
      };
      const cappedRange =
        req.method === 'HEAD'
          ? typeof req.headers.range === 'string' &&
            req.headers.range.length <= 128 &&
            SAFE_BYTE_RANGE_PATTERN.test(req.headers.range.trim())
            ? req.headers.range.trim()
            : null
          : buildCappedDriveRangeHeader(
              typeof req.headers.range === 'string' ? req.headers.range : null
            );
      if (cappedRange) {
        upstreamHeaders.Range = cappedRange;
      }

      const driveUrl = buildDriveMediaDownloadUrl(entry.fileId);
      let upstream = await fetch(driveUrl, {
        method: req.method,
        headers: upstreamHeaders,
        signal: controller.signal,
      });

      // Retry once after a brief backoff on transient Google Drive 5xx blips
      if (
        !upstream.ok &&
        upstream.status >= 500 &&
        upstream.status <= 503 &&
        !driveRetryAfter(upstream) &&
        !controller.signal.aborted
      ) {
        void upstream.body?.cancel().catch(() => {});
        await new Promise((resolve) => setTimeout(resolve, 250));
        if (!controller.signal.aborted) {
          upstream = await fetch(driveUrl, {
            method: req.method,
            headers: upstreamHeaders,
            signal: controller.signal,
          });
        }
      }
      clearTimeout(connectTimeout);

      if (!upstream.ok && upstream.status !== 206) {
        void upstream.body?.cancel().catch(() => {});
        if (upstream.status === 401 || upstream.status === 403) {
          cleanupDriveTicket(ticket);
          await revokeTicket(ticket);
        }
        // Return the retry window to the player instead of holding a stream open.
        const retryAfter = driveRetryAfter(upstream);
        if (retryAfter) {
          res.set('Retry-After', retryAfter).set('Cache-Control', 'private, no-store')
            .status(upstream.status).end();
          return;
        }
        const range = upstream.headers.get('content-range');
        if (upstream.status === 416 && range) res.set('Content-Range', range);
        res.set('Cache-Control', 'private, no-store').status(upstream.status >= 500 ? 502 : upstream.status).end();
        return;
      }

      const playableContentType = resolvePlayableVideoMimeType(
        upstream.headers.get('content-type'),
        entry.fileName,
        entry.mimeType
      );

      res.status(upstream.status);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Content-Disposition', 'inline');
      res.setHeader('X-Accel-Buffering', 'no');
      res.setHeader(
        'Accept-Ranges',
        upstream.headers.get('accept-ranges') || 'bytes'
      );
      res.setHeader('Content-Type', playableContentType);

      const contentLength = upstream.headers.get('content-length');
      const parsedContentLength = contentLength ? Number(contentLength) : NaN;
      // For GET responses exceeding 16 MiB (e.g. non-Range requests), omit Content-Length
      // so Node streams with Transfer-Encoding: chunked and bypasses Cloud Run's 32 MiB cap.
      if (
        contentLength &&
        (req.method === 'HEAD' ||
          !Number.isFinite(parsedContentLength) ||
          parsedContentLength <= MAX_NON_CHUNKED_DIRECT_RESPONSE_BYTES)
      ) {
        res.setHeader('Content-Length', contentLength);
      }
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);

      if (req.method === 'HEAD' || !upstream.body) {
        void upstream.body?.cancel().catch(() => {});
        controller.abort();
        res.end();
        return;
      }

      nodeStream = Readable.fromWeb(
        upstream.body as unknown as Parameters<typeof Readable.fromWeb>[0]
      );
      nodeStream.on('error', () => {
        if (!res.headersSent) {
          res.status(502).end();
        } else if (!res.writableEnded) {
          res.end();
        }
      });
      nodeStream.pipe(res);
    } catch (err) {
      clearTimeout(connectTimeout);
      if ((err as Error).name !== 'AbortError') {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(
          'GET /api/drive/stream/:ticket error:',
          redactSensitiveLogText(msg)
        );
        if (!res.headersSent) {
          res.status(502).json({ error: 'Unable to stream Google Drive media.' });
        }
      } else if (!res.headersSent && !res.writableEnded) {
        res.status(504).json({ error: 'Google Drive upstream timed out.' });
      }
    }
  }

  app.head('/api/drive/stream/:ticket', (req, res) => {
    void handleDriveDirectStream(req, res);
  });

  app.get('/api/drive/stream/:ticket', (req, res) => {
    void handleDriveDirectStream(req, res);
  });

  async function probeDriveEntry(entry: DriveStreamTicket) {
    const cachedProbe = driveProbeCache.get(entry.fileId);
    if (cachedProbe && cachedProbe.expiresAt > Date.now()) {
      return cachedProbe.payload;
    }

    const existingPromise = inFlightProbes.get(entry.fileId);
    if (existingPromise) {
      return existingPromise;
    }

    const binaries = getMediaBinaries();
    const fallbackPayload = () => ({
      duration: null as number | null,
      videoCodec: null as string | null,
      videoPixFmt: null as string | null,
      needsTranscode: binaries.ffmpegAvailable
        ? shouldPreferLiveTranscode(null, entry.fileName, entry.mimeType)
        : false,
      audioTracks: [] as Array<{
        streamIndex: number;
        language: string | null;
        title: string | null;
        codec: string | null;
        channels: number | null;
      }>,
      subtitleTracks: [] as Array<{
        streamIndex: number;
        language: string | null;
        title: string | null;
        codec: string | null;
        isTextBased: boolean;
        isDefault: boolean;
        isForced: boolean;
      }>,
      chapters: [] as Array<{
        title: string;
        startSeconds: number;
        endSeconds?: number;
      }>,
    });

    if (!binaries.ffprobePath) {
      return fallbackPayload();
    }

    const recentFailureUntil = driveProbeFailureCache.get(entry.fileId);
    if (recentFailureUntil && recentFailureUntil > Date.now()) {
      return fallbackPayload();
    }

    const markProbeFailure = () => {
      if (driveProbeFailureCache.size >= 160) {
        const oldest = driveProbeFailureCache.keys().next().value;
        if (oldest) driveProbeFailureCache.delete(oldest);
      }
      driveProbeFailureCache.set(
        entry.fileId,
        Date.now() + PROBE_FAILURE_CACHE_TTL_MS
      );
    };

    const ffprobeBin = binaries.ffprobePath;
    const promise = new Promise<ReturnType<typeof fallbackPayload>>((resolve) => {
      const driveUrl = buildDriveMediaDownloadUrl(entry.fileId);
      const localProbePath = mediaCache.getReadyFilePath(entry.fileId);
      const probeArgs = localProbePath
        ? [
            '-v',
            'error',
            '-probesize',
            '2M',
            '-analyzeduration',
            '1500000',
            '-show_chapters',
            '-show_entries',
            'format=duration:stream=index,codec_type,codec_name,pix_fmt,channels:stream_tags=language,title:stream_disposition=default,forced:chapter=start_time,end_time:chapter_tags=title',
            '-of',
            'json',
            localProbePath,
          ]
        : [
            '-v',
            'error',
            '-probesize',
            '4M',
            '-analyzeduration',
            '2500000',
            '-reconnect',
            '1',
            '-reconnect_streamed',
            '1',
            '-reconnect_delay_max',
            '3',
            '-headers',
            `Authorization: Bearer ${entry.accessToken}\r\n`,
            '-show_chapters',
            '-show_entries',
            'format=duration:stream=index,codec_type,codec_name,pix_fmt,channels:stream_tags=language,title:stream_disposition=default,forced:chapter=start_time,end_time:chapter_tags=title',
            '-of',
            'json',
            driveUrl,
          ];
      const probe = spawn(ffprobeBin, probeArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
      activeProbeProcs.add(probe);

      let stdout = '';
      let stderrTail = '';
      let settled = false;
      const releaseProbe = () => {
        activeProbeProcs.delete(probe);
      };
      const done = (payload: ReturnType<typeof fallbackPayload>) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        releaseProbe();
        resolve(payload);
      };

      const timeout = setTimeout(() => {
        if (!probe.killed) probe.kill('SIGKILL');
        markProbeFailure();
        done(fallbackPayload());
      }, 9500);

      probe.stdout.on('data', (chunk: Buffer) => {
        if (stdout.length < 131_072) {
          stdout += chunk.toString('utf8');
        }
      });
      // Drain stderr while keeping a small tail for diagnostics
      probe.stderr.on('data', (chunk: Buffer) => {
        stderrTail = (stderrTail + chunk.toString('utf8')).slice(-512);
      });

      probe.on('error', (err) => {
        console.warn('[Drive Probe] ffprobe spawn error:', redactSensitiveLogText(err.message));
        markProbeFailure();
        done(fallbackPayload());
      });

      probe.on('close', (code) => {
        if (code !== 0) return done(fallbackPayload());
        if (settled) return;
        try {
          const parsed = JSON.parse(stdout) as {
            format?: { duration?: string };
            streams?: Array<{
              index?: number;
              codec_type?: string;
              codec_name?: string;
              pix_fmt?: string;
              channels?: number;
              tags?: { language?: string; title?: string };
              disposition?: { default?: number; forced?: number };
            }>;
            chapters?: Array<{
              start_time?: string | number;
              end_time?: string | number;
              tags?: { title?: string };
            }>;
          };
          const sec = Number(parsed?.format?.duration);
          const streams = Array.isArray(parsed?.streams) ? parsed.streams : [];
          const primaryVideo = streams.find((s) => s.codec_type === 'video');
          if (!primaryVideo?.codec_name) return done(fallbackPayload());
          const videoCodec =
            typeof primaryVideo?.codec_name === 'string'
              ? primaryVideo.codec_name.toLowerCase()
              : null;
          const videoPixFmt =
            typeof primaryVideo?.pix_fmt === 'string'
              ? primaryVideo.pix_fmt.toLowerCase()
              : null;
          const audioTracks = streams
            .filter((s) => s.codec_type === 'audio' && typeof s.index === 'number')
            .slice(0, 12)
            .map((s) => ({
              streamIndex: s.index!,
              language:
                typeof s.tags?.language === 'string' ? s.tags.language : null,
              title: typeof s.tags?.title === 'string' ? s.tags.title : null,
              codec: typeof s.codec_name === 'string' ? s.codec_name : null,
              channels: typeof s.channels === 'number' ? s.channels : null,
            }));
          const subtitleTracks = streams
            .filter(
              (s) => s.codec_type === 'subtitle' && typeof s.index === 'number'
            )
            .slice(0, 20)
            .map((s) => {
              const codec =
                typeof s.codec_name === 'string'
                  ? s.codec_name.toLowerCase()
                  : null;
              return {
                streamIndex: s.index!,
                language:
                  typeof s.tags?.language === 'string' ? s.tags.language : null,
                title: typeof s.tags?.title === 'string' ? s.tags.title : null,
                codec,
                isTextBased: codec ? TEXT_SUBTITLE_CODECS.has(codec) : false,
                isDefault: s.disposition?.default === 1,
                isForced: s.disposition?.forced === 1,
              };
            });
          const chapters = (Array.isArray(parsed?.chapters) ? parsed.chapters : [])
            .slice(0, 64)
            .map((ch, idx) => {
              const startSeconds = Number(ch?.start_time);
              const endSeconds = Number(ch?.end_time);
              const title =
                typeof ch?.tags?.title === 'string' && ch.tags.title.trim()
                  ? ch.tags.title.trim().slice(0, 80)
                  : `Chapter ${idx + 1}`;
              if (!Number.isFinite(startSeconds) || startSeconds < 0) {
                return null;
              }
              return {
                title,
                startSeconds: Math.round(startSeconds * 10) / 10,
                ...(Number.isFinite(endSeconds) && endSeconds > startSeconds
                  ? { endSeconds: Math.round(endSeconds * 10) / 10 }
                  : {}),
              };
            })
            .filter(
              (
                ch
              ): ch is { title: string; startSeconds: number; endSeconds?: number } =>
                ch !== null
            );

          const needsTranscode = shouldPreferLiveTranscode(
            {
              videoCodec,
              videoPixFmt,
              audioCodecs: audioTracks.map((a) => a.codec),
            },
            entry.fileName,
            entry.mimeType
          );
          const payload = {
            duration: Number.isFinite(sec) && sec > 0 ? sec : null,
            videoCodec,
            videoPixFmt,
            needsTranscode,
            audioTracks,
            subtitleTracks,
            chapters,
          };
          if (driveProbeCache.size >= 160) {
            const oldest = driveProbeCache.keys().next().value;
            if (oldest) driveProbeCache.delete(oldest);
          }
          driveProbeFailureCache.delete(entry.fileId);
          driveProbeCache.set(entry.fileId, {
            payload,
            expiresAt: Date.now() + 15 * 60_000,
          });
          done(payload);
        } catch {
          if (stderrTail.trim()) {
            console.warn(
              '[Drive Probe] ffprobe returned unparseable output:',
              redactSensitiveLogText(stderrTail.trim())
            );
          }
          markProbeFailure();
          done(fallbackPayload());
        }
      });
    }).finally(() => {
      inFlightProbes.delete(entry.fileId);
    });

    inFlightProbes.set(entry.fileId, promise);
    return promise;
  }

  function hasReusableDriveProbe(fileId: string): boolean {
    const cached = driveProbeCache.get(fileId);
    return Boolean((cached && cached.expiresAt > Date.now()) || inFlightProbes.has(fileId));
  }

  app.get('/api/drive/probe/:ticket', (req, res) => {
    const ticket = String(req.params.ticket ?? '').trim();
    const entry = getValidDriveTicket(ticket, res);

    if (!entry) {
      res.status(401).json({ error: 'Stream session expired.' });
      return;
    }

    const cachedProbe = driveProbeCache.get(entry.fileId);
    if (cachedProbe && cachedProbe.expiresAt > Date.now()) {
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.json(cachedProbe.payload);
      return;
    }

    if (!canAdmitDriveProbe(hasReusableDriveProbe(entry.fileId), activeProbeProcs.size)) {
      res.setHeader('Retry-After', '2');
      res.status(503).json({ error: 'Media probe queue is temporarily busy.' });
      return;
    }

    void probeDriveEntry(entry).then((payload) => {
      if (res.writableEnded || res.headersSent) return;
      if (!payload.videoCodec) {
        res.set('Cache-Control', 'no-store').status(503).json({ code: 'PROBE_FAILED' });
        return;
      }
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.json(payload);
    });
  });

  app.get('/api/drive/hls/:ticket/master.m3u8', (req, res) => {
    if (!getValidDriveTicket(String(req.params.ticket), res)) {
      res.status(401).end();
      return;
    }
    const audio = typeof req.query.audio === 'string' && /^\d{1,2}$/.test(req.query.audio)
      ? '&audio=' + req.query.audio : '';
    const variants = ['#EXTM3U', '#EXT-X-INDEPENDENT-SEGMENTS',
      '#EXT-X-STREAM-INF:BANDWIDTH=1600000', 'playlist.m3u8?compat=1' + audio];
    if (req.query.compat !== '1') {
      variants.push('#EXT-X-STREAM-INF:BANDWIDTH=6200000', 'playlist.m3u8?compat=0' + audio);
    }
    res.set('Cache-Control', 'private, no-store').type('application/vnd.apple.mpegurl')
      .send(variants.join('\n') + '\n');
  });

  // On-demand VOD HLS Manifest (instant native MSE seeking, back-buffer, and random timeline jumps)
  app.get('/api/drive/hls/:ticket/playlist.m3u8', (req, res) => {
    if (!getMediaBinaries().hlsAvailable) {
      res.setHeader('Cache-Control', 'private, no-store');
      res.status(501).json({
        error: 'HLS transcoding is unavailable on this server.',
        code: 'TRANSCODE_UNAVAILABLE',
      });
      return;
    }

    const ticket = String(req.params.ticket ?? '').trim();
    const entry = getValidDriveTicket(ticket, res);
    if (!entry) {
      res.status(401).json({ error: 'Stream session expired.' });
      return;
    }

    if (!canAdmitDriveProbe(hasReusableDriveProbe(entry.fileId), activeProbeProcs.size)) {
      res.setHeader('Retry-After', '2');
      res.status(503).json({ error: 'Media probe queue is temporarily busy.' });
      return;
    }

    const compatMode = req.query.compat === '1' || req.query.compat === 'true';
    const rawAudio =
      req.query.audio !== undefined
        ? Number.parseInt(String(req.query.audio), 10)
        : NaN;
    const audioStreamIndex =
      Number.isInteger(rawAudio) && rawAudio >= 0 && rawAudio <= 64
        ? rawAudio
        : null;

    void probeDriveEntry(entry)
      .then((probe) => {
        if (res.writableEnded || res.headersSent) return;
        const duration = probe.duration;
        if (!duration || duration <= 0) {
          res.setHeader('Cache-Control', 'private, no-store');
          res.status(502).json({
            error: 'Media duration unavailable for HLS.',
            code: 'PROBE_UNAVAILABLE',
          });
          return;
        }

        const qp = new URLSearchParams();
        if (audioStreamIndex !== null) qp.set('audio', String(audioStreamIndex));
        if (compatMode) qp.set('compat', '1');
        const manifest = buildHlsVodPlaylist({
          durationSeconds: duration,
          segmentDuration: HLS_SEGMENT_DURATION_SECONDS,
          querySuffix: qp.toString(),
        });

        res.status(200);
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('X-Accel-Buffering', 'no');
        res.send(manifest);
      })
      .catch(() => {
        if (!res.headersSent && !res.writableEnded) {
          res.status(502).json({ error: 'Unable to prepare HLS playlist.' });
        }
      });
  });

  // On-demand HLS MPEG-TS Segment Server (cache hit <2ms, rolling worker wait, or fast cold seek)
  app.get('/api/drive/hls/:ticket/seg_:index.ts', (req, res) => {
    if (!getMediaBinaries().hlsAvailable) {
      res.status(501).end();
      return;
    }

    const ticket = String(req.params.ticket ?? '').trim();
    const entry = getValidDriveTicket(ticket, res);
    if (!entry) {
      res.status(401).end();
      return;
    }

    const segIndex = Number.parseInt(String(req.params.index ?? ''), 10);
    if (!Number.isInteger(segIndex) || segIndex < 0 || segIndex > 20000) {
      res.status(400).end();
      return;
    }

    if (!canAdmitDriveProbe(hasReusableDriveProbe(entry.fileId), activeProbeProcs.size)) {
      res.setHeader('Retry-After', '2');
      res.setHeader('Cache-Control', 'no-store');
      res.status(503).end();
      return;
    }

    const compatMode = req.query.compat === '1' || req.query.compat === 'true';
    const rawAudio =
      req.query.audio !== undefined
        ? Number.parseInt(String(req.query.audio), 10)
        : NaN;
    const audioStreamIndex =
      Number.isInteger(rawAudio) && rawAudio >= 0 && rawAudio <= 64
        ? rawAudio
        : null;

    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    void (async () => {
      try {
        const probe = await probeDriveEntry(entry);
        if (abortController.signal.aborted || res.headersSent) return;
        const duration = probe.duration;
        if (!duration || duration <= 0) {
          res.status(503).end();
          return;
        }
        const totalSegments = computeHlsSegmentCount(
          duration,
          HLS_SEGMENT_DURATION_SECONDS
        );
        if (segIndex >= totalSegments) {
          res.status(404).end();
          return;
        }

      const selectedAudioMeta =
        audioStreamIndex !== null
          ? probe.audioTracks.find((track) => track.streamIndex === audioStreamIndex)
          : probe.audioTracks[0];
      const canCopyAudio = canCopyHlsAudioTrack(
        selectedAudioMeta?.codec,
        selectedAudioMeta?.channels,
        compatMode
      );

      const driveUrl = buildDriveMediaDownloadUrl(entry.fileId);
      const localInputPath = mediaCache.getReadyFilePath(entry.fileId);
      const result = await hlsManager.ensureSegmentReadyDetailed({
        ticket,
        fileId: entry.fileId,
        driveUrl,
        accessToken: entry.accessToken,
        localInputPath,
        audioStreamIndex,
        compatMode,
        canCopyAudio,
        totalSegments,
        segIndex,
        signal: abortController.signal,
      }).catch(() => ({ status: 'failed' as const }));

      if (abortController.signal.aborted || res.headersSent) return;
      if (result.status !== 'ready') {
        if (result.status === 'aborted') {
          return;
        }
        if (result.status === 'superseded' || result.status === 'timeout') {
          res.setHeader('Retry-After', '1');
          res.setHeader('Cache-Control', 'no-store');
          res.setHeader('X-HLS-Status', result.status);
          res.status(503).end();
          return;
        }
        res.setHeader('X-HLS-Status', 'failed');
        res.status(502).end();
        return;
      }

      try {
        const stat = fs.statSync(result.filePath);
        res.status(200);
        res.setHeader('Content-Type', 'video/mp2t');
        res.setHeader('Content-Length', String(stat.size));
        res.setHeader('Cache-Control', 'private, max-age=300');
        res.setHeader('X-HLS-Cache', result.fromCache ? 'hit' : 'miss');
        const readStream = fs.createReadStream(result.filePath);
        readStream.on('error', () => {
          if (!res.writableEnded) res.end();
        });
        res.on('close', () => {
          if (!readStream.destroyed) readStream.destroy();
        });
        readStream.pipe(res);
      } catch {
        if (!res.headersSent) res.status(502).end();
      }
      } catch {
        if (!res.headersSent && !res.writableEnded) res.status(502).end();
      }
    })();
  });

  app.get('/api/drive/subtitle/:ticket/:streamIndex', (req, res) => {
    const ticket = String(req.params.ticket ?? '').trim();
    const entry = getValidDriveTicket(ticket, res);

    if (!entry) {
      res.status(401).json({ error: 'Stream session expired.' });
      return;
    }

    const streamIndex = Number.parseInt(String(req.params.streamIndex ?? ''), 10);
    if (!Number.isInteger(streamIndex) || streamIndex < 0 || streamIndex > 64) {
      res.status(400).json({ error: 'Invalid subtitle stream index.' });
      return;
    }

    const startSeconds = sanitizeSeekStartSeconds(req.query.start);
    const cachedProbeForSub = driveProbeCache.get(entry.fileId);
    const probedSubTrack =
      cachedProbeForSub && cachedProbeForSub.expiresAt > Date.now()
        ? cachedProbeForSub.payload.subtitleTracks.find(
            (t) => t.streamIndex === streamIndex
          )
        : undefined;
    const probedCodec = (probedSubTrack?.codec ?? '').toLowerCase();
    const requestedFormat = String(req.query.format ?? '').toLowerCase();
    const subtitleFormat: 'ass' | 'webvtt' =
      requestedFormat === 'webvtt'
        ? 'webvtt'
        : requestedFormat === 'ass' || probedCodec === 'ass' || probedCodec === 'ssa'
          ? 'ass'
          : 'webvtt';
    const contentType =
      subtitleFormat === 'ass'
        ? 'text/plain; charset=utf-8'
        : 'text/vtt; charset=utf-8';

    const cacheKey = `${entry.fileId}:${streamIndex}:${subtitleFormat}`;
    const cached = driveSubtitleCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.status(200);
      res.setHeader(
        'Content-Type',
        cached.format === 'ass'
          ? 'text/plain; charset=utf-8'
          : 'text/vtt; charset=utf-8'
      );
      res.setHeader('Cache-Control', 'private, max-age=600');
      res.setHeader('X-Subtitle-Scope', 'full');
      res.setHeader('X-Subtitle-Format', cached.format);
      res.send(cached.text);
      return;
    }

    // Evict the oldest in-flight subtitle worker when at capacity instead of failing with 503
    if (activeSubtitleProcs.size >= MAX_CONCURRENT_SUBTITLES) {
      res.status(503).set('Retry-After', '2').end();
      return;
    }

    const driveUrl = buildDriveMediaDownloadUrl(entry.fileId);
    let activeFf: ChildProcess | null = null;
    let clientClosed = false;
    let sentFirstByte = false;
    let collected = '';
    const timeoutMs = startSeconds > 0 ? 90_000 : 180_000;
    const timeout = setTimeout(() => {
      if (activeFf) {
        activeSubtitleProcs.delete(activeFf);
        if (!activeFf.killed) activeFf.kill('SIGKILL');
      }
      if (!res.headersSent) {
        res.status(504).end();
      } else if (!res.writableEnded) {
        res.end();
      }
    }, timeoutMs);

    const ffmpegBin = getMediaBinaries().ffmpegPath;
    if (!ffmpegBin) {
      clearTimeout(timeout);
      res.status(501).end();
      return;
    }

    const launchSubtitleExtraction = (useFastProbe: boolean) => {
      if (clientClosed) return;
      const localInputPath = mediaCache.getReadyFilePath(entry.fileId);
      const ffArgs = buildDriveSubtitleFfmpegArgs({
        driveUrl,
        accessToken: entry.accessToken,
        localInputPath,
        streamIndex,
        startSeconds,
        format: subtitleFormat,
        fastProbe: useFastProbe,
      });
      const ff = spawn(ffmpegBin, ffArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
      activeFf = ff;
      activeSubtitleProcs.add(ff);

      let stderrTail = '';
      const releaseSubtitle = () => {
        activeSubtitleProcs.delete(ff);
      };

      ff.stderr.on('data', (chunk: Buffer) => {
        stderrTail = (stderrTail + chunk.toString('utf8')).slice(-2048);
      });

      ff.stdout.on('data', (chunk: Buffer) => {
        if (clientClosed) return;
        if (startSeconds === 0 && collected.length < 3_000_000) {
          collected += chunk.toString('utf8');
        }
        if (!sentFirstByte) {
          sentFirstByte = true;
          res.status(200);
          res.setHeader('Content-Type', contentType);
          res.setHeader('Cache-Control', 'private, no-cache');
          res.setHeader('X-Accel-Buffering', 'no');
          res.setHeader('X-Subtitle-Scope', startSeconds === 0 ? 'full' : 'window');
          res.setHeader('X-Subtitle-Format', subtitleFormat);
        }
        if (!res.writableEnded) {
          res.write(chunk);
        }
      });

      ff.on('error', (err) => {
        clearTimeout(timeout);
        releaseSubtitle();
        console.warn('[Drive Subtitle] FFmpeg spawn error:');
        if (!res.headersSent) {
          res.status(502).end();
        } else if (!res.writableEnded) {
          res.end();
        }
      });

      ff.on('close', (code) => {
        releaseSubtitle();
        if (clientClosed) {
          clearTimeout(timeout);
          return;
        }
        // If fast 4M probe yielded 0 bytes (e.g. Blu-Ray MKV with massive embedded font attachments),
        // transparently escalate once to 16M probe before giving up.
        if (useFastProbe && !sentFirstByte && !res.headersSent) {
          launchSubtitleExtraction(false);
          return;
        }
        clearTimeout(timeout);
        if (startSeconds === 0 && code === 0 && collected.length > 12) {
          if (driveSubtitleCache.size >= 40) {
            const oldestKey = driveSubtitleCache.keys().next().value;
            if (oldestKey) driveSubtitleCache.delete(oldestKey);
          }
          driveSubtitleCache.set(cacheKey, {
            text: collected,
            format: subtitleFormat,
            expiresAt: Date.now() + 30 * 60_000,
          });
        }
        if (!sentFirstByte && !res.headersSent) {
          if (stderrTail.trim()) {
            console.warn(
              `[Drive Subtitle] FFmpeg exited ${code ?? 'null'} (stream=${streamIndex}, start=${startSeconds}s):`);
          }
          res.status(422).end();
          return;
        }
        if (!res.writableEnded) {
          res.end();
        }
      });
    };

    launchSubtitleExtraction(true);

    res.on('close', () => {
      clientClosed = true;
      clearTimeout(timeout);
      if (activeFf) {
        activeSubtitleProcs.delete(activeFf);
        if (!res.writableEnded && !activeFf.killed) {
          activeFf.kill('SIGKILL');
        }
      }
    });
  });

  app.get('/api/drive/thumb/:ticket', (req, res) => {
    const ticket = String(req.params.ticket ?? '').trim();
    const entry = getValidDriveTicket(ticket, res);

    if (!entry) {
      res.status(401).end();
      return;
    }

    const seekSeconds = Math.floor(sanitizeSeekStartSeconds(req.query.t) / 4) * 4;
    const cacheKey = `${entry.fileId}:${seekSeconds}`;
    const cached = driveThumbCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Cache-Control', 'private, max-age=600');
      res.send(cached.buf);
      return;
    }

    // Fast Path #2: If an HLS segment covering this timestamp is already on disk,
    // extract a crisp JPEG locally in ~15ms without touching Google Drive HTTP.
    const localSegment =
      hlsManager.getCachedSegmentForTime(entry.fileId, seekSeconds) ??
      hlsManager.getCachedSegmentForTime(ticket, seekSeconds);

    // Fast Path #3: If the full episode is already in local NVMe/tmpfs cache,
    // extract a crisp JPEG locally in ~25ms with zero Drive HTTP contention.
    const localCachedEpisode = !localSegment
      ? mediaCache.getReadyFilePath(entry.fileId)
      : null;

    // Video-priority admission control: never spawn a competing remote Google Drive
    // thumbnail FFmpeg while the user's video is in a cold-seek/startup window.
    if (
      !localSegment &&
      !localCachedEpisode &&
      hlsManager.isColdSeekInProgress(entry.fileId)
    ) {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Thumb-Source', 'deferred-video-priority');
      res.status(204).end();
      return;
    }

    // Bound scrubbing thumbnail workers by evicting the oldest in-flight capture
    if (activeThumbProcs.size >= MAX_CONCURRENT_THUMBS) {
      res.status(503).set('Retry-After', '2').end();
      return;
    }

    const driveUrl = buildDriveMediaDownloadUrl(entry.fileId);
    const thumbSourceLabel = localSegment
      ? 'hls-local'
      : localCachedEpisode
        ? 'media-cache'
        : 'drive-remote';
    const thumbArgs = localSegment
      ? [
          '-hide_banner',
          '-loglevel',
          'error',
          '-threads',
          '1',
          '-ss',
          localSegment.offsetSeconds.toFixed(2),
          '-i',
          localSegment.filePath,
          '-an',
          '-sn',
          '-dn',
          '-frames:v',
          '1',
          '-vf',
          'scale=320:-2',
          '-q:v',
          '4',
          '-f',
          'image2',
          '-vcodec',
          'mjpeg',
          'pipe:1',
        ]
      : localCachedEpisode
        ? [
            '-hide_banner',
            '-loglevel',
            'error',
            '-threads',
            '1',
            '-probesize',
            '512k',
            '-analyzeduration',
            '500000',
            '-ss',
            String(seekSeconds),
            '-i',
            localCachedEpisode,
            '-an',
            '-sn',
            '-dn',
            '-frames:v',
            '1',
            '-vf',
            'scale=320:-2',
            '-q:v',
            '4',
            '-f',
            'image2',
            '-vcodec',
            'mjpeg',
            'pipe:1',
          ]
        : [
            '-hide_banner',
            '-loglevel',
            'error',
            '-threads',
            '1',
            '-probesize',
            '2M',
            '-analyzeduration',
            '1500000',
            '-reconnect',
            '1',
            '-reconnect_streamed',
            '1',
            '-reconnect_delay_max',
            '3',
            '-headers',
            `Authorization: Bearer ${entry.accessToken}\r\n`,
            '-ss',
            String(seekSeconds),
            '-i',
            driveUrl,
            '-an',
            '-sn',
            '-dn',
            '-frames:v',
            '1',
            '-vf',
            'scale=320:-2',
            '-q:v',
            '4',
            '-f',
            'image2',
            '-vcodec',
            'mjpeg',
            'pipe:1',
          ];

    const ffmpegBin = getMediaBinaries().ffmpegPath;
    if (!ffmpegBin) {
      res.status(501).end();
      return;
    }

    const ff = spawn(ffmpegBin, thumbArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
    activeThumbProcs.add(ff);

    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let stderrTail = '';
    const releaseThumb = () => {
      activeThumbProcs.delete(ff);
    };

    const timeout = setTimeout(() => {
      releaseThumb();
      if (!ff.killed) ff.kill('SIGKILL');
      if (!res.headersSent) res.status(504).end();
    }, 14_000);

    ff.stderr.on('data', (chunk: Buffer) => {
      stderrTail = (stderrTail + chunk.toString('utf8')).slice(-512);
    });

    ff.stdout.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes <= 300_000) {
        chunks.push(chunk);
      }
    });

    ff.on('error', () => {
      clearTimeout(timeout);
      releaseThumb();
      if (!res.headersSent) res.status(502).end();
    });

    ff.on('close', () => {
      clearTimeout(timeout);
      releaseThumb();
      if (res.headersSent) return;
      if (chunks.length === 0) {
        if (stderrTail.trim()) {
          console.warn(
            `[Drive Thumb] Empty output for t=${seekSeconds}s:`);
        }
        res.status(404).end();
        return;
      }
      const buf = Buffer.concat(chunks);
      if (driveThumbCache.size >= 240) {
        const oldestKey = driveThumbCache.keys().next().value;
        if (oldestKey) driveThumbCache.delete(oldestKey);
      }
      driveThumbCache.set(cacheKey, {
        buf,
        expiresAt: Date.now() + 20 * 60_000,
      });
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Cache-Control', 'private, max-age=600');
      res.setHeader('X-Thumb-Source', thumbSourceLabel);
      res.send(buf);
    });

    res.on('close', () => {
      clearTimeout(timeout);
      releaseThumb();
      if (!res.writableEnded && !ff.killed) {
        ff.kill('SIGKILL');
      }
    });
  });

  app.get('/api/drive/transcode/:ticket', async (req, res) => {
    const ticket = String(req.params.ticket ?? '').trim();
    const entry = getValidDriveTicket(ticket, res);

    if (!entry) {
      res.status(401).json({ error: 'Stream session expired.' });
      return;
    }

    const startSeconds = sanitizeSeekStartSeconds(req.query.start);
    const seekNonce = Number.parseInt(String(req.query.r ?? '0'), 10) || 0;
    const compatMode = req.query.compat === '1' || req.query.compat === 'true';
    const rawAudio =
      req.query.audio !== undefined
        ? Number.parseInt(String(req.query.audio), 10)
        : NaN;
    const audioStreamIndex =
      Number.isInteger(rawAudio) && rawAudio >= 0 && rawAudio <= 64
        ? rawAudio
        : null;

    // Stop any previous active transcode for this ticket (e.g. rapid scrubbing)
    const existing = activeTranscodeProcs.get(ticket);
    if (existing && !existing.killed) {
      existing.kill('SIGKILL');
      activeTranscodeProcs.delete(ticket);
    }
    const controller = new AbortController();
    res.once('close', () => controller.abort());
    const release = await transcodeQueue.acquire(controller.signal);
    if (!release) {
      if (!res.destroyed) res.status(503).set('Retry-After', '2').end();
      return;
    }
    if (res.destroyed) { release(); return; }

    const driveUrl = buildDriveMediaDownloadUrl(entry.fileId);
    const probe = compatMode ? null : await probeDriveEntry(entry);
    if (res.destroyed) { release(); return; }
    const canCopyVideo = planPlayback(probe, entry.fileName, entry.mimeType, true) === 'remux';
    const audio = audioStreamIndex === null ? probe?.audioTracks[0]
      : probe?.audioTracks.find(track => track.streamIndex === audioStreamIndex);
    const canCopyAudio = canCopyVideo && audio?.codec === 'aac';
    res.set('X-Replay-Playback', canCopyVideo ? (canCopyAudio ? 'remux' : 'audio-encode') : 'encode');

    const timingKey = `${ticket}:${startSeconds}:${seekNonce}`;
    const shouldProbeInitialPts = canCopyVideo && startSeconds > 0;
    const localInputPath = mediaCache.getReadyFilePath(entry.fileId);
    const args = buildDriveTranscodeFfmpegArgs({
      driveUrl,
      accessToken: entry.accessToken,
      localInputPath,
      startSeconds,
      audioStreamIndex,
      compatMode,
      canCopyVideo,
      canCopyAudio,
      reportInitialPtsFd: shouldProbeInitialPts ? 3 : undefined,
    });

    const ffmpegBin = getMediaBinaries().ffmpegPath;
    if (!ffmpegBin) {
      release();
      res.setHeader('Cache-Control', 'private, no-store');
      res.status(501).json({
        error: 'Live transcoding is unavailable on this server.',
        code: 'TRANSCODE_UNAVAILABLE',
      });
      return;
    }

    const ff = spawn(ffmpegBin, args, {
      stdio: shouldProbeInitialPts
        ? ['ignore', 'pipe', 'pipe', 'pipe']
        : ['ignore', 'pipe', 'pipe'],
    });
    ff.once('close', release);
    activeTranscodeProcs.set(ticket, ff);

    let timingRecorded = false;
    if (!shouldProbeInitialPts) {
      timingRecorded = true;
      recordTranscodeTiming(timingKey, {
        requestedStartSeconds: startSeconds,
        actualStartSeconds: startSeconds,
        driftSeconds: 0,
        exact: true,
      });
    } else if (ff.stdio[3]) {
      let crcBuffer = '';
      ff.stdio[3].on('data', (chunk: Buffer) => {
        if (timingRecorded || crcBuffer.length >= MAX_FRAMECRC_BUFFER_CHARS) return;
        crcBuffer = (crcBuffer + chunk.toString('utf8')).slice(
          0,
          MAX_FRAMECRC_BUFFER_CHARS
        );
        const ptsDelta = parseFramecrcInitialOffsetSeconds(crcBuffer);
        if (ptsDelta !== null) {
          timingRecorded = true;
          // Sanity-bound keyframe snap within ±25s to guard against malformed container timestamps
          const safeDelta = Math.abs(ptsDelta) <= 25 ? ptsDelta : 0;
          const actualStartSeconds = Math.max(
            0,
            Math.round((startSeconds + safeDelta) * 1000) / 1000
          );
          recordTranscodeTiming(timingKey, {
            requestedStartSeconds: startSeconds,
            actualStartSeconds,
            driftSeconds: Math.round((actualStartSeconds - startSeconds) * 1000) / 1000,
            exact: true,
          });
        }
      });
    }

    let sentFirstByte = false;
    let stderrTail = '';

    ff.stderr?.on('data', (chunk: Buffer) => {
      if (stderrTail.length < 2048) {
        stderrTail += chunk.toString('utf8');
      }
    });

    ff.stdout?.on('data', (chunk: Buffer) => {
      if (!sentFirstByte) {
        sentFirstByte = true;
        res.status(200);
        res.setHeader('Content-Type', 'video/mp4');
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('Content-Disposition', 'inline');
        res.setHeader('X-Accel-Buffering', 'no');
      }
      if (!res.writableEnded) {
        const ok = res.write(chunk);
        if (!ok) {
          ff.stdout?.pause();
          res.once('drain', () => {
            if (!ff.killed) ff.stdout?.resume();
          });
        }
      }
    });

    ff.on('error', (err) => {
      if (activeTranscodeProcs.get(ticket) === ff) {
        activeTranscodeProcs.delete(ticket);
      }
      if (!timingRecorded) {
        timingRecorded = true;
        recordTranscodeTiming(timingKey, {
          requestedStartSeconds: startSeconds,
          actualStartSeconds: startSeconds,
          driftSeconds: 0,
          exact: false,
        });
      }
      console.error('GET /api/drive/transcode/:ticket spawn error:');
      if (!res.headersSent) {
        res.status(502).json({ error: 'Live transcoding is unavailable.' });
      } else if (!res.writableEnded) {
        res.end();
      }
    });

    ff.on('close', (code) => {
      if (activeTranscodeProcs.get(ticket) === ff) {
        activeTranscodeProcs.delete(ticket);
      }
      if (!timingRecorded) {
        timingRecorded = true;
        recordTranscodeTiming(timingKey, {
          requestedStartSeconds: startSeconds,
          actualStartSeconds: startSeconds,
          driftSeconds: 0,
          exact: false,
        });
      }
      if (!sentFirstByte && !res.headersSent) {
        if (stderrTail.trim()) {
          console.error(
            'FFmpeg transcode exited before output:',
            code);
        }
        res.status(502).json({ error: 'Unable to transcode video stream.' });
        return;
      }
      if (!res.writableEnded) {
        res.end();
      }
    });

    res.on('close', () => {
      if (!res.writableEnded) {
        if (activeTranscodeProcs.get(ticket) === ff) {
          activeTranscodeProcs.delete(ticket);
        }
        if (!ff.killed) {
          ff.kill('SIGKILL');
        }
      }
    });
  });

  app.get('/api/drive/transcode-timing/:ticket', (req, res) => {
    const ticket = String(req.params.ticket ?? '').trim();
    const entry = getValidDriveTicket(ticket, res);
    if (!entry) {
      res.status(401).json({ error: 'Stream session expired.' });
      return;
    }

    const startSeconds = sanitizeSeekStartSeconds(req.query.start);
    const seekNonce = Number.parseInt(String(req.query.r ?? '0'), 10) || 0;
    const timingKey = `${ticket}:${startSeconds}:${seekNonce}`;

    const cached = transcodeTimingCache.get(timingKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.setHeader('Cache-Control', 'private, no-store');
      res.json({
        requestedStartSeconds: cached.requestedStartSeconds,
        actualStartSeconds: cached.actualStartSeconds,
        driftSeconds: cached.driftSeconds,
        exact: cached.exact,
      });
      return;
    }

    let settled = false;
    const finish = (payload: {
      requestedStartSeconds: number;
      actualStartSeconds: number;
      driftSeconds: number;
      exact: boolean;
    }) => {
      if (settled || res.headersSent) return;
      settled = true;
      clearTimeout(timer);
      res.setHeader('Cache-Control', 'private, no-store');
      res.json(payload);
    };

    const existingWaiters = transcodeTimingWaiters.get(timingKey) ?? [];
    if (
      transcodeTimingWaiters.size >= MAX_TRANSCODE_TIMING_WAITERS ||
      existingWaiters.length >= MAX_TRANSCODE_TIMING_WAITERS_PER_KEY
    ) {
      res.setHeader('Cache-Control', 'private, no-store');
      res.json({
        requestedStartSeconds: startSeconds,
        actualStartSeconds: startSeconds,
        driftSeconds: 0,
        exact: false,
      });
      return;
    }

    const waiters = existingWaiters;
    waiters.push(finish);
    transcodeTimingWaiters.set(timingKey, waiters);

    const timer = setTimeout(() => {
      const list = transcodeTimingWaiters.get(timingKey);
      if (list) {
        const filtered = list.filter((fn) => fn !== finish);
        if (filtered.length > 0) {
          transcodeTimingWaiters.set(timingKey, filtered);
        } else {
          transcodeTimingWaiters.delete(timingKey);
        }
      }
      finish({
        requestedStartSeconds: startSeconds,
        actualStartSeconds: startSeconds,
        driftSeconds: 0,
        exact: false,
      });
    }, 3500);

    res.on('close', () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        const list = transcodeTimingWaiters.get(timingKey);
        if (list) {
          const filtered = list.filter((fn) => fn !== finish);
          if (filtered.length > 0) {
            transcodeTimingWaiters.set(timingKey, filtered);
          } else {
            transcodeTimingWaiters.delete(timingKey);
          }
        }
      }
    });
  });

  app.post('/api/drive/subtitle-autosync', (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const body = asPlainObject(req.body);
    if (!body) {
      res.status(400).json({ error: 'Invalid request payload.' });
      return;
    }
    const ticket =
      typeof body.ticket === 'string' ? body.ticket.trim() : '';
    const entry = getValidDriveTicket(ticket, res);
    if (!entry) {
      res.status(401).json({ error: 'Stream session expired.' });
      return;
    }

    const windowStartSeconds = sanitizeSeekStartSeconds(
      body.windowStartSeconds
    );
    const rawDuration = Number(body.windowDurationSeconds);
    const windowDurationSeconds = Math.max(
      25,
      Math.min(120, Number.isFinite(rawDuration) ? Math.round(rawDuration) : 90)
    );
    const rawAudio =
      body.audioStreamIndex !== undefined &&
      body.audioStreamIndex !== null
        ? Number.parseInt(String(body.audioStreamIndex), 10)
        : NaN;
    const audioStreamIndex =
      Number.isInteger(rawAudio) && rawAudio >= 0 && rawAudio <= 64
        ? rawAudio
        : null;

    const rawCues = Array.isArray(body.cues) ? body.cues : [];
    const cues: AutoSyncCueWindowItem[] = [];
    for (const item of rawCues.slice(0, 1500)) {
      if (!item || typeof item !== 'object') continue;
      const startSeconds = Number((item as Record<string, unknown>).startSeconds);
      const endSeconds = Number((item as Record<string, unknown>).endSeconds);
      const text =
        typeof (item as Record<string, unknown>).text === 'string'
          ? String((item as Record<string, unknown>).text).slice(0, 240)
          : undefined;
      const isSign = Boolean((item as Record<string, unknown>).isSign);
      if (
        Number.isFinite(startSeconds) &&
        Number.isFinite(endSeconds) &&
        endSeconds > startSeconds
      ) {
        cues.push({ startSeconds, endSeconds, text, isSign });
      }
    }

    if (cues.length < 2) {
      res
        .status(400)
        .json({ error: 'Not enough subtitle dialogue cues to analyze.' });
      return;
    }

    if (activeAutoSyncProcs.size >= MAX_CONCURRENT_AUTOSYNC) {
      res.status(503).set('Retry-After', '2').end();
      return;
    }

    const driveUrl = buildDriveMediaDownloadUrl(entry.fileId);
    const localInputPath = mediaCache.getReadyFilePath(entry.fileId);
    const ffArgs = buildDriveAutoSyncFfmpegArgs({
      driveUrl,
      accessToken: entry.accessToken,
      localInputPath,
      windowStartSeconds,
      windowDurationSeconds,
      audioStreamIndex,
    });

    const ffmpegBin = getMediaBinaries().ffmpegPath;
    if (!ffmpegBin) {
      res.status(501).json({
        error: 'Audio analysis engine unavailable on this server.',
        code: 'TRANSCODE_UNAVAILABLE',
      });
      return;
    }

    const ff = spawn(ffmpegBin, ffArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
    activeAutoSyncProcs.add(ff);

    const maxPcmBytes = (windowDurationSeconds + 4) * AUTO_SYNC_SAMPLE_RATE * 2;
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let stderrTail = '';
    const releaseProc = () => {
      activeAutoSyncProcs.delete(ff);
    };

    const timeout = setTimeout(() => {
      releaseProc();
      if (!ff.killed) ff.kill('SIGKILL');
      if (!res.headersSent) {
        res.status(504).json({ error: 'Audio analysis timed out.' });
      }
    }, 35_000);

    ff.stderr.on('data', (chunk: Buffer) => {
      stderrTail = (stderrTail + chunk.toString('utf8')).slice(-1024);
    });

    ff.stdout.on('data', (chunk: Buffer) => {
      if (totalBytes < maxPcmBytes) {
        const remaining = maxPcmBytes - totalBytes;
        chunks.push(chunk.length > remaining ? chunk.subarray(0, remaining) : chunk);
        totalBytes += Math.min(chunk.length, remaining);
      }
    });

    ff.on('error', (err) => {
      clearTimeout(timeout);
      releaseProc();
      console.warn('[Drive AutoSync] FFmpeg spawn error:');
      if (!res.headersSent) {
        res.status(502).json({ error: 'Audio analysis engine unavailable.' });
      }
    });

    ff.on('close', () => {
      clearTimeout(timeout);
      releaseProc();
      if (res.headersSent) return;

      if (totalBytes < AUTO_SYNC_SAMPLE_RATE * 2 * 5) {
        if (stderrTail.trim()) {
          console.warn('[Drive AutoSync] Short PCM output:');
        }
        res.status(422).json({
          error: 'Unable to extract sufficient audio for auto-sync.',
        });
        return;
      }

      const buf = Buffer.concat(chunks);
      const sampleCount = Math.floor(buf.byteLength / 2);
      const pcm16 = new Int16Array(sampleCount);
      for (let i = 0; i < sampleCount; i += 1) {
        pcm16[i] = buf.readInt16LE(i * 2);
      }

      const audioVad = extractAudioVoiceActivityFromPcm16(
        pcm16,
        AUTO_SYNC_SAMPLE_RATE
      );
      const result = computeSubtitleAutoSyncOffset({
        audioVad,
        cues,
        windowStartSeconds,
      });

      res.setHeader('Cache-Control', 'private, no-store');
      res.json(result);
    });

    res.on('close', () => {
      clearTimeout(timeout);
      releaseProc();
      if (!res.writableEnded && !ff.killed) {
        ff.kill('SIGKILL');
      }
    });
  });
}

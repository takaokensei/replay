import { AdmissionQueue } from './admission.ts';
import { spawn, type ChildProcess } from 'child_process';
import { randomBytes } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { sanitizeSeekStartSeconds } from '../src/lib/player-utils.ts';
import { redactSensitiveLogText } from './apiSecurity.ts';
import { getMediaBinaries } from './mediaBinaries.ts';

export const HLS_SEGMENT_DURATION_SECONDS = 3;
export const HLS_MAX_CONCURRENT_WORKERS = 3;
/**
 * 4 segments (= 12s) keeps a running FFmpeg worker alive during standard +10s
 * skips and hls.js parallel prefetch bursts instead of thrashing processes.
 */
export const HLS_WORKER_LOOKAHEAD_RESTART_SEGMENTS = 4;
export const HLS_WORKER_MAX_LEAD_SEGMENTS = 28;
/**
 * When reading from the local NVMe/tmpfs episode cache (zero Drive API bandwidth),
 * pre-transcode up to 6 minutes ahead (120 x 3s) and retain up to 30 minutes (600 x 3s)
 * on disk so timeline jumps across the episode resolve as <2ms cache hits.
 */
export const HLS_WORKER_LOCAL_MAX_LEAD_SEGMENTS = 120;
export const HLS_WORKER_IDLE_TTL_MS = 90_000;
export const HLS_SESSION_CACHE_TTL_MS = 12 * 60_000;
export const HLS_MAX_SESSIONS = 6;
export const HLS_MAX_CACHED_SEGMENTS_PER_SESSION = 600;
export const HLS_COLD_SEEK_PRIORITY_SEGMENTS = 2;

export interface HlsPlaylistOptions {
  durationSeconds: number;
  segmentDuration?: number;
  querySuffix?: string;
}

export interface HlsWorkerStateSnapshot {
  startSegment: number;
  highestProducedSegment: number;
  alive: boolean;
}

export interface DriveHlsFfmpegArgsOptions {
  driveUrl: string;
  accessToken: string;
  /** Optional local NVMe/tmpfs cached episode path bypassing Google Drive HTTPS completely */
  localInputPath?: string | null;
  startSegment: number;
  segmentDuration?: number;
  audioStreamIndex: number | null;
  compatMode: boolean;
  /**
   * When true (source audio is already browser-compatible stereo AAC and not in compatMode),
   * copies audio packets directly (`-c:a copy`) for faster seeks and zero generation loss.
   */
  canCopyAudio?: boolean;
  /**
   * When true (explicitly verified regular-GOP 8-bit H.264 stream), remuxes video via
   * `-c:v copy -bsf:v h264_mp4toannexb` instead of re-encoding on CPU.
   */
  canCopyVideo?: boolean;
  segmentFilePattern: string;
  playlistFilePath: string;
}

export type HlsSegmentEnsureResult =
  | { status: 'ready'; filePath: string; fromCache: boolean }
  | { status: 'superseded' }
  | { status: 'aborted' }
  | { status: 'timeout' }
  | { status: 'failed' };

/**
 * Determines whether a probed audio track can be safely stream-copied (`-c:a copy`)
 * into HLS MPEG-TS without re-encoding (stereo/mono AAC only; multi-channel or non-AAC
 * tracks are transcoded to stereo AAC for universal browser MSE compatibility).
 */
export function canCopyHlsAudioTrack(
  codec: string | null | undefined,
  channels: number | null | undefined,
  compatMode: boolean
): boolean {
  if (compatMode) return false;
  const cleanCodec = (codec ?? '').trim().toLowerCase();
  if (cleanCodec !== 'aac') return false;
  if (typeof channels === 'number' && Number.isFinite(channels) && channels > 2) {
    return false;
  }
  return true;
}

/**
 * Computes total VOD HLS segment count for an episode duration.
 */
export function computeHlsSegmentCount(
  durationSeconds: number,
  segmentDuration: number = HLS_SEGMENT_DURATION_SECONDS
): number {
  const safeDur = Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : 0;
  const safeSeg =
    Number.isFinite(segmentDuration) && segmentDuration >= 1 ? segmentDuration : HLS_SEGMENT_DURATION_SECONDS;
  if (safeDur <= 0) return 0;
  return Math.max(1, Math.ceil(safeDur / safeSeg));
}

/**
 * Generates an RFC 8216 HLS v3 VOD playlist covering the full episode duration
 * with independent keyframe-aligned fixed-duration MPEG-TS segments.
 */
export function buildHlsVodPlaylist({
  durationSeconds,
  segmentDuration = HLS_SEGMENT_DURATION_SECONDS,
  querySuffix = '',
}: HlsPlaylistOptions): string {
  const safeSeg =
    Number.isFinite(segmentDuration) && segmentDuration >= 1
      ? Math.round(segmentDuration)
      : HLS_SEGMENT_DURATION_SECONDS;
  const totalSegments = computeHlsSegmentCount(durationSeconds, safeSeg);
  if (totalSegments <= 0) {
    return '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:3\n#EXT-X-ENDLIST\n';
  }

  const targetDuration = Math.ceil(safeSeg) + 1;
  const cleanQuery = querySuffix
    ? querySuffix.startsWith('?')
      ? querySuffix
      : `?${querySuffix}`
    : '';

  const lines: string[] = [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    `#EXT-X-TARGETDURATION:${targetDuration}`,
    '#EXT-X-MEDIA-SEQUENCE:0',
    '#EXT-X-PLAYLIST-TYPE:VOD',
    '#EXT-X-INDEPENDENT-SEGMENTS',
  ];

  for (let i = 0; i < totalSegments; i += 1) {
    const remaining = durationSeconds - i * safeSeg;
    const segLen =
      i === totalSegments - 1
        ? Math.max(0.001, Math.min(safeSeg, remaining))
        : safeSeg;
    lines.push(`#EXTINF:${segLen.toFixed(3)},`);
    lines.push(`seg_${i}.ts${cleanQuery}`);
  }

  lines.push('#EXT-X-ENDLIST');
  return `${lines.join('\n')}\n`;
}

/**
 * Decides whether a rolling FFmpeg HLS worker must be restarted for `requestedSegment`.
 * - Keeps the active worker running if `requestedSegment` is within a lookahead
 *   window ahead of the current production frontier (avoids redundant restarts during
 *   sequential playback, parallel prefetching, or short +10s skips).
 * - Restarts immediately on cold backward or far-forward jumps when the segment is not cached.
 */
export function shouldRestartHlsWorker(
  worker: HlsWorkerStateSnapshot | null,
  requestedSegment: number,
  maxLookaheadSegments: number = HLS_WORKER_LOOKAHEAD_RESTART_SEGMENTS
): boolean {
  if (!worker || !worker.alive) return true;
  if (requestedSegment < worker.startSegment) return true;
  const frontier = Math.max(worker.startSegment, worker.highestProducedSegment);
  if (requestedSegment > frontier + maxLookaheadSegments) return true;
  return false;
}

/**
 * Decides whether an in-flight segment waiter should seamlessly re-attach to a newly
 * spawned worker instead of failing as superseded (fixes parallel prefetch races where
 * `seg_N+1` arrives right as `seg_N` spawns a worker at `N`).
 */
export function canWaiterReattachToWorker(
  worker: HlsWorkerStateSnapshot | null,
  requestedSegment: number,
  maxLookaheadSegments: number = HLS_WORKER_LOOKAHEAD_RESTART_SEGMENTS
): boolean {
  if (!worker || !worker.alive) return false;
  if (requestedSegment < worker.startSegment) return false;
  const frontier = Math.max(worker.startSegment, worker.highestProducedSegment);
  return requestedSegment <= frontier + maxLookaheadSegments;
}

/**
 * Decides whether a rolling FFmpeg HLS worker has produced enough segments ahead
 * of the user's current playback cursor (`activeRequestedSegment`) and should pause
 * to prevent runaway CPU/disk consumption.
 */
export function shouldThrottleHlsWorkerLead(
  highestProducedSegment: number,
  activeRequestedSegment: number,
  maxLeadSegments: number = HLS_WORKER_MAX_LEAD_SEGMENTS
): boolean {
  const safeMaxLead = Math.max(1, Math.floor(maxLeadSegments));
  return highestProducedSegment - activeRequestedSegment >= safeMaxLead;
}

/**
 * Selects cached segment indices to evict when disk cache exceeds `maxCachedSegments`,
 * keeping segments nearest the user's current playback cursor (`anchorSegment`).
 */
export function selectHlsSegmentsToPrune(
  segmentIndices: readonly number[],
  anchorSegment: number,
  maxCachedSegments: number = HLS_MAX_CACHED_SEGMENTS_PER_SESSION
): number[] {
  const safeMax = Math.max(1, Math.floor(maxCachedSegments));
  if (segmentIndices.length <= safeMax) return [];
  const sortedByDistance = [...segmentIndices].sort(
    (a, b) => Math.abs(b - anchorSegment) - Math.abs(a - anchorSegment)
  );
  return sortedByDistance.slice(0, segmentIndices.length - safeMax);
}

/**
 * Builds deterministic FFmpeg arguments for on-demand keyframe-aligned MPEG-TS HLS streaming
 * following Jellyfin DynamicHlsController + VOD QoE best practices:
 * - Compact probe budget (`1500k` / `1.0s`) since `ffprobe` already inspected the stream.
 * - Drops `-tune zerolatency` so x264 uses multi-core frame threading (~20% faster and smaller `.ts`).
 * - Applies VBV rate caps (`-maxrate` / `-bufsize`) to prevent bitrate spikes stalling MSE playback.
 * - Supports lossless `-c:a copy` when audio is already stereo AAC, and `-c:v copy` remux when verified.
 * - Uses `-muxdelay 0 -muxpreload 0 -output_ts_offset <startSec>` with exact IDR boundaries
 *   (`-force_key_frames` + `-sc_threshold 0`) and `temp_file+independent_segments` atomic writes.
 */
export function buildDriveHlsFfmpegArgs({
  driveUrl,
  accessToken,
  localInputPath = null,
  startSegment,
  segmentDuration = HLS_SEGMENT_DURATION_SECONDS,
  audioStreamIndex,
  compatMode,
  canCopyAudio = false,
  canCopyVideo = false,
  segmentFilePattern,
  playlistFilePath,
}: DriveHlsFfmpegArgsOptions): string[] {
  const safeSeg =
    Number.isFinite(segmentDuration) && segmentDuration >= 1
      ? Math.round(segmentDuration)
      : HLS_SEGMENT_DURATION_SECONDS;
  const safeStartSeg = Math.max(0, Math.floor(startSegment));
  const startSeconds = sanitizeSeekStartSeconds(safeStartSeg * safeSeg);
  const useLocalInput = Boolean(localInputPath && localInputPath.trim());
  const useVideoCopy = Boolean(canCopyVideo && !compatMode && startSeconds === 0);
  // Only stream-copy stereo AAC from segment 0: on mid-file `-ss` seeks, FFmpeg cannot
  // sample-trim copied AAC frames back to the preceding video keyframe, which leaks
  // earlier audio timestamps into the segment and breaks hls.js PTS alignment.
  const useAudioCopy = Boolean(canCopyAudio && !compatMode && startSeconds === 0);

  const args: string[] = [
    '-hide_banner',
    '-loglevel',
    'error',
    // Avoid `+genpts` on Matroska MKV inputs: MKV stores PTS without DTS, and synthesizing
    // PTS over B-frame pyramids shifts video by +1 frame (+42ms) relative to audio.
    '-fflags',
    '+discardcorrupt',
    '-probesize',
    useLocalInput ? '512k' : '1500k',
    '-analyzeduration',
    useLocalInput ? '500000' : '1000000',
    '-threads',
    '0',
  ];

  if (!useLocalInput) {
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
    args.push('-ss', String(startSeconds));
  }

  args.push(
    '-i',
    useLocalInput ? String(localInputPath).trim() : driveUrl,
    '-map',
    '0:v:0?',
    '-map',
    audioStreamIndex !== null ? `0:${audioStreamIndex}` : '0:a:0?',
    '-sn',
    '-dn'
  );

  if (useVideoCopy) {
    args.push(
      '-copyts',
      '-avoid_negative_ts',
      'disabled',
      '-c:v',
      'copy',
      '-bsf:v',
      'h264_mp4toannexb'
    );
  } else {
    const videoFilter = compatMode
      ? "scale='min(854,trunc(iw/2)*2)':-2:flags=fast_bilinear,format=yuv420p"
      : 'scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p';

    args.push(
      // Preserve exact source presentation timestamps across VFR anime cuts (23.976/29.97fps)
      // instead of FFmpeg's default CFR resampling, which causes ~100ms A/V lip-sync drift.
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
      '-crf',
      compatMode ? '25' : '23',
      '-maxrate',
      compatMode ? '1200k' : '5200k',
      '-bufsize',
      compatMode ? '2400k' : '10400k',
      '-threads', '2',
      '-flags',
      '+cgop',
      '-force_key_frames',
      `expr:gte(t,n_forced*${safeSeg})`,
      '-sc_threshold',
      '0',
      '-pix_fmt',
      'yuv420p'
    );
  }

  if (useAudioCopy) {
    args.push('-c:a', 'copy');
  } else {
    args.push(
      // Gently heal audio timestamp discontinuities without forcing `first_pts=0` drift
      '-af',
      'aresample=async=1000',
      '-c:a',
      'aac',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-b:a',
      compatMode ? '128k' : '160k'
    );
  }

  args.push(
    '-max_muxing_queue_size',
    '2048',
    '-muxdelay',
    '0',
    '-muxpreload',
    '0'
  );

  if (!useVideoCopy) {
    args.push('-output_ts_offset', String(startSeconds));
  }

  args.push(
    '-f',
    'hls',
    '-hls_time',
    String(safeSeg),
    '-hls_list_size',
    '0',
    '-start_number',
    String(safeStartSeg),
    '-hls_flags',
    'temp_file+independent_segments',
    '-hls_segment_type',
    'mpegts',
    '-hls_segment_filename',
    segmentFilePattern,
    playlistFilePath
  );

  return args;
}

interface HlsWorkerRuntime {
  proc: ChildProcess | null;
  startSegment: number;
  highestProducedSegment: number;
  spawnedAt: number;
  isLocalBacked: boolean;
  alive: boolean;
  exitedCode: number | null;
  stderrTail: string;
}

interface HlsSessionState {
  key: string;
  cacheScope: string;
  tickets: Set<string>;
  dir: string;
  totalSegments: number;
  audioStreamIndex: number | null;
  compatMode: boolean;
  canCopyAudio: boolean;
  worker: HlsWorkerRuntime | null;
  lastActivityAt: number;
  activeRequestedSegment: number;
  idleTimer: ReturnType<typeof setTimeout> | null;
  cacheExpireTimer: ReturnType<typeof setTimeout> | null;
  leadMonitorTimer: ReturnType<typeof setInterval> | null;
  waiterNotifiers: Set<() => void>;
  dirWatcher: fs.FSWatcher | null;
}

/**
 * Manages persistent fileId-scoped on-demand rolling FFmpeg HLS sessions with
 * atomic `.ts` segment caching, event-driven segment wakeups, waiter re-attachment
 * across parallel prefetches, cold-seek priority signaling, and deterministic cleanup.
 */
export class DriveHlsSessionManager {
  private readonly queue = new AdmissionQueue(HLS_MAX_CONCURRENT_WORKERS);
  private readonly pending = new Map<AbortController, string>();
  private readonly outstanding = new Map<HlsSessionState, number>();
  private readonly sessions = new Map<string, HlsSessionState>();
  private cleanupRegistered = false;

  constructor() {
    this.registerProcessCleanup();
  }

  private registerProcessCleanup(): void {
    if (this.cleanupRegistered) return;
    this.cleanupRegistered = true;
    const shutdown = () => {
      this.destroyAll();
    };
    process.once('exit', shutdown);
  }

  private buildSessionKey(
    cacheScope: string,
    audioStreamIndex: number | null,
    compatMode: boolean
  ): string {
    const audioTag = audioStreamIndex !== null ? String(audioStreamIndex) : 'def';
    return `${cacheScope}:a${audioTag}:c${compatMode ? 1 : 0}`;
  }

  private segmentPath(dir: string, segIndex: number): string {
    return path.join(dir, `seg_${segIndex}.ts`);
  }

  private notifyWaiters(session: HlsSessionState): void {
    for (const notify of Array.from(session.waiterNotifiers)) {
      try {
        notify();
      } catch {
        // Ignore individual waiter callback errors
      }
    }
  }

  private scanHighestProducedFrom(session: HlsSessionState, startSeg: number): number {
    let highest = startSeg - 1;
    for (let i = startSeg; i < session.totalSegments; i += 1) {
      if (fs.existsSync(this.segmentPath(session.dir, i))) {
        highest = i;
      } else {
        break;
      }
    }
    return highest;
  }

  private pruneDistantSegments(session: HlsSessionState, anchorSegment: number): void {
    try {
      const maxSegments =
        os.totalmem() < 2 * 1024 * 1024 * 1024
          ? 40
          : HLS_MAX_CACHED_SEGMENTS_PER_SESSION;
      const files = fs
        .readdirSync(session.dir)
        .filter((f) => /^seg_\d+\.ts$/.test(f));
      if (files.length <= maxSegments) return;

      const indices = files.map((name) => Number.parseInt(name.slice(4, -3), 10));
      const indicesToRemove = selectHlsSegmentsToPrune(
        indices,
        anchorSegment,
        maxSegments
      );
      for (const idx of indicesToRemove) {
        try {
          fs.unlinkSync(this.segmentPath(session.dir, idx));
        } catch {
          // Ignore already removed file
        }
      }
    } catch {
      // Ignore cleanup race
    }
  }

  private stopWorker(session: HlsSessionState): void {
    if (session.leadMonitorTimer) {
      clearInterval(session.leadMonitorTimer);
      session.leadMonitorTimer = null;
    }
    if (session.worker) {
      const w = session.worker;
      w.alive = false;
      if (w.proc && !w.proc.killed) {
        try {
          w.proc.kill('SIGKILL');
        } catch {
          // Ignore already exited proc
        }
      }
      session.worker = null;
      this.notifyWaiters(session);
    }
  }

  private enforceWorkerLimit(excludeSessionKey: string): void {
    const active = Array.from(this.sessions.values())
      .filter((s) => s.key !== excludeSessionKey && s.worker?.alive)
      .sort((a, b) => a.lastActivityAt - b.lastActivityAt);

    while (active.length >= HLS_MAX_CONCURRENT_WORKERS) {
      const oldest = active.find(s => !this.outstanding.has(s));
      if (!oldest) break;
      active.splice(active.indexOf(oldest), 1);
      this.stopWorker(oldest);
    }
  }

  private enforceSessionCap(excludeKey: string): void {
    if (this.sessions.size < HLS_MAX_SESSIONS) return;
    const candidates = Array.from(this.sessions.values())
      .filter((s) => s.key !== excludeKey && !s.worker?.alive && !this.outstanding.has(s))
      .sort((a, b) => a.lastActivityAt - b.lastActivityAt);

    while (this.sessions.size >= HLS_MAX_SESSIONS && candidates.length > 0) {
      const oldest = candidates.shift();
      if (!oldest) break;
      this.destroySession(oldest.key, oldest);
    }
  }

  private resetIdleTimers(session: HlsSessionState): void {
    session.lastActivityAt = Date.now();
    if (session.idleTimer) {
      clearTimeout(session.idleTimer);
    }
    session.idleTimer = setTimeout(() => {
      session.idleTimer = null;
      this.destroySession(session.key, session);
    }, HLS_WORKER_IDLE_TTL_MS);

    if (session.cacheExpireTimer) {
      clearTimeout(session.cacheExpireTimer);
    }
    session.cacheExpireTimer = setTimeout(() => {
      session.cacheExpireTimer = null;
      if (!session.worker?.alive && session.waiterNotifiers.size === 0) {
        this.destroySession(session.key, session);
      }
    }, HLS_SESSION_CACHE_TTL_MS);
  }

  private getOrCreateSession(options: {
    ticket: string;
    fileId?: string;
    audioStreamIndex: number | null;
    compatMode: boolean;
    canCopyAudio?: boolean;
    totalSegments: number;
  }): HlsSessionState {
    const cacheScope = (options.fileId && options.fileId.trim()) || options.ticket;
    const key = this.buildSessionKey(
      cacheScope,
      options.audioStreamIndex,
      options.compatMode
    );
    const existing = this.sessions.get(key);
    if (existing) {
      existing.tickets.add(options.ticket);
      existing.totalSegments = Math.max(existing.totalSegments, options.totalSegments);
      if (typeof options.canCopyAudio === 'boolean') {
        existing.canCopyAudio = options.canCopyAudio;
      }
      this.resetIdleTimers(existing);
      return existing;
    }

    // Stop any worker running for another variant of the same file/ticket (e.g. audio or compat switch)
    for (const s of this.sessions.values()) {
      if ((s.cacheScope === cacheScope || s.tickets.has(options.ticket)) && s.key !== key) {
        this.stopWorker(s);
      }
    }

    this.enforceSessionCap(key);

    const safeTag = cacheScope.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) || 'hls';
    const dir = path.join(
      os.tmpdir(),
      `replay-hls-${safeTag}-${randomBytes(4).toString('hex')}`
    );
    fs.mkdirSync(dir, { recursive: true });

    const created: HlsSessionState = {
      key,
      cacheScope,
      tickets: new Set([options.ticket]),
      dir,
      totalSegments: options.totalSegments,
      audioStreamIndex: options.audioStreamIndex,
      compatMode: options.compatMode,
      canCopyAudio: Boolean(options.canCopyAudio),
      worker: null,
      lastActivityAt: Date.now(),
      activeRequestedSegment: 0,
      idleTimer: null,
      cacheExpireTimer: null,
      leadMonitorTimer: null,
      waiterNotifiers: new Set(),
      dirWatcher: null,
    };

    try {
      created.dirWatcher = fs.watch(dir, (_eventType, filename) => {
        if (typeof filename === 'string' && /^seg_\d+\.ts$/.test(filename)) {
          this.notifyWaiters(created);
        }
      });
      created.dirWatcher.on('error', () => {
        // Fallback polling continues safely if fs.watch encounters OS limits
      });
    } catch {
      created.dirWatcher = null;
    }

    this.sessions.set(key, created);
    this.resetIdleTimers(created);
    return created;
  }

  private spawnWorkerAtSegment(options: {
    session: HlsSessionState;
    driveUrl: string;
    accessToken: string;
    localInputPath?: string | null;
    startSegment: number;
  }): HlsWorkerRuntime {
    const { session, driveUrl, accessToken, localInputPath = null, startSegment } = options;
    this.stopWorker(session);
    this.enforceWorkerLimit(session.key);

    const segmentFilePattern = path.join(session.dir, 'seg_%d.ts');
    const playlistFilePath = path.join(session.dir, 'worker.m3u8');
    const isLocalBacked = Boolean(localInputPath && localInputPath.trim());

    const args = buildDriveHlsFfmpegArgs({
      driveUrl,
      accessToken,
      localInputPath,
      startSegment,
      segmentDuration: HLS_SEGMENT_DURATION_SECONDS,
      audioStreamIndex: session.audioStreamIndex,
      compatMode: session.compatMode,
      canCopyAudio: session.canCopyAudio,
      segmentFilePattern,
      playlistFilePath,
    });

    const ffmpegBin = getMediaBinaries().ffmpegPath;
    if (!ffmpegBin) {
      const deadWorker: HlsWorkerRuntime = {
        proc: null,
        startSegment,
        highestProducedSegment: startSegment - 1,
        spawnedAt: Date.now(),
        isLocalBacked,
        alive: false,
        exitedCode: 127,
        stderrTail: 'FFmpeg binary unavailable on host',
      };
      session.worker = deadWorker;
      this.notifyWaiters(session);
      return deadWorker;
    }

    const proc = spawn(ffmpegBin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    const worker: HlsWorkerRuntime = {
      proc,
      startSegment,
      highestProducedSegment: startSegment - 1,
      spawnedAt: Date.now(),
      isLocalBacked,
      alive: true,
      exitedCode: null,
      stderrTail: '',
    };
    session.worker = worker;
    this.notifyWaiters(session);

    proc.stderr?.on('data', (chunk: Buffer) => {
      worker.stderrTail = (worker.stderrTail + chunk.toString('utf8')).slice(-1536);
    });

    proc.on('error', () => {
      worker.alive = false;
      if (session.worker === worker) {
        if (session.leadMonitorTimer) {
          clearInterval(session.leadMonitorTimer);
          session.leadMonitorTimer = null;
        }
      }
      this.notifyWaiters(session);
    });

    proc.on('close', (code) => {
      worker.alive = false;
      worker.exitedCode = code;
      worker.highestProducedSegment = Math.max(
        worker.highestProducedSegment,
        this.scanHighestProducedFrom(session, worker.startSegment)
      );
      if (session.worker === worker && session.leadMonitorTimer) {
        clearInterval(session.leadMonitorTimer);
        session.leadMonitorTimer = null;
      }
      this.notifyWaiters(session);
    });

    // Throttle runaway background transcoding relative to active playback cursor;
    // when backed by local disk cache, pre-transcode up to 6 minutes ahead for instant jumps.
    const maxLeadSegments = isLocalBacked
      ? HLS_WORKER_LOCAL_MAX_LEAD_SEGMENTS
      : HLS_WORKER_MAX_LEAD_SEGMENTS;
    session.leadMonitorTimer = setInterval(() => {
      if (!worker.alive || session.worker !== worker) return;
      const latest = this.scanHighestProducedFrom(session, worker.startSegment);
      worker.highestProducedSegment = Math.max(worker.highestProducedSegment, latest);
      this.pruneDistantSegments(session, session.activeRequestedSegment);
      if (
        shouldThrottleHlsWorkerLead(
          worker.highestProducedSegment,
          session.activeRequestedSegment,
          maxLeadSegments
        )
      ) {
        this.stopWorker(session);
      }
    }, 1500);

    return worker;
  }

  /**
   * Returns true while an active HLS worker for this file/ticket is in its critical
   * cold-seek/startup window (producing the first 2 segments) so background tasks like
   * remote Drive thumbnail extraction can yield CPU and bandwidth to video playback.
   */
  isColdSeekInProgress(ticketOrFileId: string): boolean {
    const now = Date.now();
    for (const session of this.sessions.values()) {
      if (
        session.cacheScope !== ticketOrFileId &&
        !session.tickets.has(ticketOrFileId)
      ) {
        continue;
      }
      const w = session.worker;
      if (!w || !w.alive) continue;
      const produced = Math.max(0, w.highestProducedSegment - w.startSegment + 1);
      if (produced < HLS_COLD_SEEK_PRIORITY_SEGMENTS && now - w.spawnedAt < 18_000) {
        return true;
      }
    }
    return false;
  }

  /**
   * Ensures `segIndex` is produced and returns a structured result distinguishing
   * cache/ready hits from superseded seeks, client aborts, timeouts, and FFmpeg failures.
   */
  async ensureSegmentReadyDetailed(options: {
    ticket: string;
    fileId?: string;
    driveUrl: string;
    accessToken: string;
    localInputPath?: string | null;
    audioStreamIndex: number | null;
    compatMode: boolean;
    canCopyAudio?: boolean;
    totalSegments: number;
    segIndex: number;
    signal?: AbortSignal;
    timeoutMs?: number;
  }): Promise<HlsSegmentEnsureResult> {
    const {
      ticket,
      fileId,
      driveUrl,
      accessToken,
      localInputPath = null,
      audioStreamIndex,
      compatMode,
      totalSegments,
      segIndex,
      signal,
      timeoutMs = 26_000,
    } = options;

    if (segIndex < 0 || segIndex >= totalSegments) {
      return { status: 'failed' };
    }

    if (signal?.aborted) return { status: 'aborted' };

    // Cache hits bypass admission. A miss must not allocate a directory, evict
    // another episode or switch variants until it actually has a worker slot.
    const key = this.buildSessionKey(fileId?.trim() || ticket, audioStreamIndex, compatMode);
    const existing = this.sessions.get(key);
    if (existing) {
      const filePath = this.segmentPath(existing.dir, segIndex);
      if (this.hasSegment(filePath)) {
        this.getOrCreateSession(options).activeRequestedSegment = segIndex;
        return { status: 'ready', filePath, fromCache: true };
      }
    }

    const deadline = Date.now() + timeoutMs;
    const pending = new AbortController();
    this.pending.set(pending, ticket);
    const admissionSignal = signal ? AbortSignal.any([signal, pending.signal]) : pending.signal;
    const release = await this.queue.acquire(admissionSignal, Math.min(18000, timeoutMs));
    this.pending.delete(pending);
    try {
      if (signal?.aborted) return { status: 'aborted' };
      if (pending.signal.aborted) return { status: 'superseded' };
      if (!release || Date.now() >= deadline) return { status: 'timeout' };

      const session = this.getOrCreateSession(options);
      session.activeRequestedSegment = segIndex;
      const targetPath = this.segmentPath(session.dir, segIndex);
      // A parallel request may have populated the cache while we waited.
      if (this.hasSegment(targetPath)) {
        return { status: 'ready', filePath: targetPath, fromCache: true };
      }

      this.outstanding.set(session, (this.outstanding.get(session) ?? 0) + 1);
      try {
        return await this.produce(session, driveUrl, accessToken, segIndex, targetPath, deadline, signal, localInputPath);
      } finally {
        const remaining = (this.outstanding.get(session) ?? 1) - 1;
        if (remaining) this.outstanding.set(session, remaining);
        else this.outstanding.delete(session);
      }
    } finally {
      release?.();
    }
  }

  private hasSegment(filePath: string): boolean {
    try {
      return (fs.statSync(filePath, { throwIfNoEntry: false })?.size ?? 0) > 0;
    } catch {
      return false;
    }
  }

  private produce(session: HlsSessionState, driveUrl: string, accessToken: string,
    segIndex: number, targetPath: string, deadline: number, signal?: AbortSignal, localInputPath?: string | null
  ): Promise<HlsSegmentEnsureResult> {
    if (session.worker) {
      session.worker.highestProducedSegment = Math.max(
        session.worker.highestProducedSegment,
        this.scanHighestProducedFrom(session, session.worker.startSegment)
      );
    }

    const needsRestart = shouldRestartHlsWorker(
      session.worker
        ? {
            startSegment: session.worker.startSegment,
            highestProducedSegment: session.worker.highestProducedSegment,
            alive: session.worker.alive,
          }
        : null,
      segIndex
    );

    if (needsRestart) {
      this.spawnWorkerAtSegment({
        session,
        driveUrl,
        accessToken,
        localInputPath,
        startSegment: segIndex,
      });
    }

    let watchedWorker = session.worker;

    return new Promise((resolve) => {
      let settled = false;
      const finish = (result: HlsSegmentEnsureResult) => {
        if (settled) return;
        settled = true;
        clearInterval(poll);
        session.waiterNotifiers.delete(checkReady);
        if (signal) {
          signal.removeEventListener('abort', onAbort);
        }
        resolve(result);
      };

      const onAbort = () => finish({ status: 'aborted' });
      if (signal) {
        if (signal.aborted) {
          finish({ status: 'aborted' });
          return;
        }
        signal.addEventListener('abort', onAbort, { once: true });
      }

      const checkReady = () => {
        if (settled) return;
        if (fs.existsSync(targetPath)) {
          try {
            const stat = fs.statSync(targetPath);
            if (stat.size > 0) {
              if (session.worker) {
                session.worker.highestProducedSegment = Math.max(
                  session.worker.highestProducedSegment,
                  segIndex
                );
              }
              finish({ status: 'ready', filePath: targetPath, fromCache: false });
              return;
            }
          } catch {
            // File may be mid-rename
          }
        }

        // If another request spawned a newer worker, seamlessly re-attach if the new worker
        // will still produce `segIndex` (fixes parallel prefetch races); otherwise report superseded.
        if (session.worker && session.worker !== watchedWorker) {
          const canReattach = canWaiterReattachToWorker(
            {
              startSegment: session.worker.startSegment,
              highestProducedSegment: session.worker.highestProducedSegment,
              alive: session.worker.alive,
            },
            segIndex
          );
          if (canReattach) {
            watchedWorker = session.worker;
          } else {
            finish({ status: 'superseded' });
            return;
          }
        }

        if (!watchedWorker || !watchedWorker.alive) {
          // One final check in case FFmpeg renamed the last segment right before exit
          try {
            if (fs.existsSync(targetPath) && fs.statSync(targetPath).size > 0) {
              finish({ status: 'ready', filePath: targetPath, fromCache: false });
              return;
            }
          } catch {
            // Ignore race
          }
          // If a new covering worker appeared between ticks, attach to it instead of failing
          if (
            session.worker &&
            session.worker.alive &&
            canWaiterReattachToWorker(
              {
                startSegment: session.worker.startSegment,
                highestProducedSegment: session.worker.highestProducedSegment,
                alive: session.worker.alive,
              },
              segIndex
            )
          ) {
            watchedWorker = session.worker;
            return;
          }
          if (watchedWorker?.stderrTail.trim()) {
            console.warn(
              `[Drive HLS] FFmpeg exited ${watchedWorker.exitedCode ?? 'null'} before seg_${segIndex}.ts:`,
              redactSensitiveLogText(watchedWorker.stderrTail.trim())
            );
          }
          finish({ status: 'failed' });
          return;
        }

        if (Date.now() >= deadline) {
          finish({ status: 'timeout' });
        }
      };

      session.waiterNotifiers.add(checkReady);
      const poll = setInterval(checkReady, 45);
      checkReady();
    });
  }

  /**
   * Backward-compatible wrapper around `ensureSegmentReadyDetailed`.
   */
  async ensureSegmentReady(options: {
    ticket: string;
    fileId?: string;
    driveUrl: string;
    accessToken: string;
    localInputPath?: string | null;
    audioStreamIndex: number | null;
    compatMode: boolean;
    canCopyAudio?: boolean;
    totalSegments: number;
    segIndex: number;
    signal?: AbortSignal;
    timeoutMs?: number;
  }): Promise<{ filePath: string; fromCache: boolean } | null> {
    const res = await this.ensureSegmentReadyDetailed(options);
    if (res.status === 'ready') {
      return { filePath: res.filePath, fromCache: res.fromCache };
    }
    return null;
  }

  /**
   * Returns a cached local `.ts` segment file path covering `seconds` for near-instant
   * (~15ms) local scrub thumbnail extraction without hitting Google Drive HTTP.
   */
  getCachedSegmentForTime(
    ticketOrFileId: string,
    seconds: number
  ): { filePath: string; offsetSeconds: number } | null {
    const safeSec = sanitizeSeekStartSeconds(seconds);
    const segIdx = Math.floor(safeSec / HLS_SEGMENT_DURATION_SECONDS);
    const offsetSeconds = Math.max(
      0,
      Math.min(
        HLS_SEGMENT_DURATION_SECONDS - 0.1,
        safeSec - segIdx * HLS_SEGMENT_DURATION_SECONDS
      )
    );

    for (const session of this.sessions.values()) {
      if (
        session.cacheScope !== ticketOrFileId &&
        !session.tickets.has(ticketOrFileId)
      ) {
        continue;
      }
      const candidate = this.segmentPath(session.dir, segIdx);
      if (fs.existsSync(candidate)) {
        return { filePath: candidate, offsetSeconds };
      }
    }
    return null;
  }

  destroyTicket(ticket: string): void {
    for (const [controller, owner] of this.pending) {
      if (owner === ticket) controller.abort();
    }
    for (const [key, session] of Array.from(this.sessions.entries())) {
      if (!session.tickets.has(ticket)) continue;
      session.tickets.delete(ticket);
      // Only stop the active worker when a ticket expires/closes; keep fileId-scoped disk
      // cache warm until HLS_SESSION_CACHE_TTL_MS so reopening/retrying hits cache in <2ms.
      if (session.tickets.size === 0) {
        this.stopWorker(session);
        if (session.cacheScope === ticket) {
          this.destroySession(key, session);
        }
      }
    }
  }

  private destroySession(key: string, session: HlsSessionState): void {
    this.stopWorker(session);
    if (session.idleTimer) {
      clearTimeout(session.idleTimer);
      session.idleTimer = null;
    }
    if (session.cacheExpireTimer) {
      clearTimeout(session.cacheExpireTimer);
      session.cacheExpireTimer = null;
    }
    if (session.dirWatcher) {
      try {
        session.dirWatcher.close();
      } catch {
        // Ignore close error
      }
      session.dirWatcher = null;
    }
    session.waiterNotifiers.clear();
    this.sessions.delete(key);
    try {
      fs.rmSync(session.dir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  }

  destroyAll(): void {
    for (const controller of this.pending.keys()) controller.abort();
    for (const [key, session] of Array.from(this.sessions.entries())) {
      this.destroySession(key, session);
    }
  }
}

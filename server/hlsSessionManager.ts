import { AdmissionQueue } from './admission.ts';
import { spawn, type ChildProcess } from 'child_process';
import { randomBytes } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { sanitizeSeekStartSeconds } from '../src/lib/player-utils.ts';

export const HLS_SEGMENT_DURATION_SECONDS = 3;
export const HLS_MAX_CONCURRENT_WORKERS = 3;
export const HLS_WORKER_LOOKAHEAD_RESTART_SEGMENTS = 3;
export const HLS_WORKER_MAX_LEAD_SEGMENTS = 24;
export const HLS_WORKER_IDLE_TTL_MS = 90_000;
export const HLS_MAX_CACHED_SEGMENTS_PER_SESSION = 140;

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
  startSegment: number;
  segmentDuration?: number;
  audioStreamIndex: number | null;
  compatMode: boolean;
  segmentFilePattern: string;
  playlistFilePath: string;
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
 * - Keeps the active worker running if `requestedSegment` is within a small lookahead
 *   window ahead of the current production frontier (avoids redundant restarts during
 *   sequential playback or short +10s skips).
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
 * Builds deterministic FFmpeg arguments for on-demand keyframe-aligned MPEG-TS HLS transcoding.
 * - Uses `-muxdelay 0 -muxpreload 0 -output_ts_offset <startSec>` so every segment carries
 *   sample-accurate episode timestamps regardless of random seek position.
 * - Forces IDR keyframes at exact `segmentDuration` boundaries (`-force_key_frames` + `-sc_threshold 0`)
 *   with `-hls_flags temp_file+independent_segments` for atomic writes and zero open-GOP stutter.
 */
export function buildDriveHlsFfmpegArgs({
  driveUrl,
  accessToken,
  startSegment,
  segmentDuration = HLS_SEGMENT_DURATION_SECONDS,
  audioStreamIndex,
  compatMode,
  segmentFilePattern,
  playlistFilePath,
}: DriveHlsFfmpegArgsOptions): string[] {
  const safeSeg =
    Number.isFinite(segmentDuration) && segmentDuration >= 1
      ? Math.round(segmentDuration)
      : HLS_SEGMENT_DURATION_SECONDS;
  const safeStartSeg = Math.max(0, Math.floor(startSegment));
  const startSeconds = sanitizeSeekStartSeconds(safeStartSeg * safeSeg);

  const args: string[] = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-fflags',
    '+genpts+discardcorrupt',
    '-probesize',
    '4M',
    '-analyzeduration',
    '2500000',
    '-threads',
    '2',
    '-reconnect',
    '1',
    '-reconnect_streamed',
    '1',
    '-reconnect_delay_max',
    '4',
    '-headers',
    `Authorization: Bearer ${accessToken}\r\n`,
  ];

  if (startSeconds > 0) {
    args.push('-ss', String(startSeconds));
  }

  const videoFilter = compatMode
    ? "scale='min(854,trunc(iw/2)*2)':-2:flags=fast_bilinear,format=yuv420p"
    : 'scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p';

  args.push(
    '-i',
    driveUrl,
    '-map',
    '0:v:0?',
    '-map',
    audioStreamIndex !== null ? `0:${audioStreamIndex}` : '0:a:0?',
    '-sn',
    '-dn',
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
    '-maxrate', compatMode ? '1200k' : '5200k',
    '-bufsize', compatMode ? '2400k' : '10400k',
    '-threads', '2',
    '-force_key_frames',
    `expr:gte(t,n_forced*${safeSeg})`,
    '-sc_threshold',
    '0',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-ar',
    '48000',
    '-ac',
    '2',
    '-b:a',
    compatMode ? '128k' : '160k',
    '-max_muxing_queue_size',
    '1024',
    '-muxdelay',
    '0',
    '-muxpreload',
    '0',
    '-output_ts_offset',
    String(startSeconds),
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
  proc: ChildProcess;
  startSegment: number;
  highestProducedSegment: number;
  alive: boolean;
  exitedCode: number | null;
  stderrTail: string;
}

interface HlsSessionState {
  key: string;
  ticket: string;
  dir: string;
  totalSegments: number;
  audioStreamIndex: number | null;
  compatMode: boolean;
  worker: HlsWorkerRuntime | null;
  lastActivityAt: number;
  activeRequestedSegment: number;
  idleTimer: ReturnType<typeof setTimeout> | null;
  leadMonitorTimer: ReturnType<typeof setInterval> | null;
}

/**
 * Manages per-ticket on-demand rolling FFmpeg HLS transcode sessions with
 * atomic `.ts` segment caching, idle/lead throttling, and deterministic cleanup.
 */
export class DriveHlsSessionManager {
  private readonly queue = new AdmissionQueue(HLS_MAX_CONCURRENT_WORKERS);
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
    ticket: string,
    audioStreamIndex: number | null,
    compatMode: boolean
  ): string {
    const audioTag = audioStreamIndex !== null ? String(audioStreamIndex) : 'def';
    return `${ticket}:a${audioTag}:c${compatMode ? 1 : 0}`;
  }

  private segmentPath(dir: string, segIndex: number): string {
    return path.join(dir, `seg_${segIndex}.ts`);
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
      const files = fs
        .readdirSync(session.dir)
        .filter((f) => /^seg_\d+\.ts$/.test(f));
      if (files.length <= HLS_MAX_CACHED_SEGMENTS_PER_SESSION) return;

      const indices = files.map((name) => Number.parseInt(name.slice(4, -3), 10));
      const indicesToRemove = selectHlsSegmentsToPrune(
        indices,
        anchorSegment,
        HLS_MAX_CACHED_SEGMENTS_PER_SESSION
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
      if (!w.proc.killed) {
        try {
          w.proc.kill('SIGKILL');
        } catch {
          // Ignore already exited proc
        }
      }
      session.worker = null;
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

  private resetIdleTimer(session: HlsSessionState): void {
    session.lastActivityAt = Date.now();
    if (session.idleTimer) {
      clearTimeout(session.idleTimer);
    }
    session.idleTimer = setTimeout(() => {
      session.idleTimer = null;
      this.destroySession(session.key, session);
    }, HLS_WORKER_IDLE_TTL_MS);
  }

  private getOrCreateSession(options: {
    ticket: string;
    audioStreamIndex: number | null;
    compatMode: boolean;
    totalSegments: number;
  }): HlsSessionState {
    const key = this.buildSessionKey(
      options.ticket,
      options.audioStreamIndex,
      options.compatMode
    );
    const existing = this.sessions.get(key);
    if (existing) {
      existing.totalSegments = Math.max(existing.totalSegments, options.totalSegments);
      this.resetIdleTimer(existing);
      return existing;
    }

    // Stop any worker running for another variant of the same ticket (e.g. audio switch)
    for (const s of this.sessions.values()) {
      if (s.ticket === options.ticket && s.key !== key) {
        this.stopWorker(s);
      }
    }

    const dir = path.join(
      os.tmpdir(),
      `replay-hls-${options.ticket.slice(0, 10)}-${randomBytes(4).toString('hex')}`
    );
    fs.mkdirSync(dir, { recursive: true });

    const created: HlsSessionState = {
      key,
      ticket: options.ticket,
      dir,
      totalSegments: options.totalSegments,
      audioStreamIndex: options.audioStreamIndex,
      compatMode: options.compatMode,
      worker: null,
      lastActivityAt: Date.now(),
      activeRequestedSegment: 0,
      idleTimer: null,
      leadMonitorTimer: null,
    };
    this.sessions.set(key, created);
    this.resetIdleTimer(created);
    return created;
  }

  private spawnWorkerAtSegment(options: {
    session: HlsSessionState;
    driveUrl: string;
    accessToken: string;
    startSegment: number;
  }): HlsWorkerRuntime {
    const { session, driveUrl, accessToken, startSegment } = options;
    this.stopWorker(session);
    this.enforceWorkerLimit(session.key);

    const segmentFilePattern = path.join(session.dir, 'seg_%d.ts');
    const playlistFilePath = path.join(session.dir, 'worker.m3u8');

    const args = buildDriveHlsFfmpegArgs({
      driveUrl,
      accessToken,
      startSegment,
      segmentDuration: HLS_SEGMENT_DURATION_SECONDS,
      audioStreamIndex: session.audioStreamIndex,
      compatMode: session.compatMode,
      segmentFilePattern,
      playlistFilePath,
    });

    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    const worker: HlsWorkerRuntime = {
      proc,
      startSegment,
      highestProducedSegment: startSegment - 1,
      alive: true,
      exitedCode: null,
      stderrTail: '',
    };
    session.worker = worker;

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
    });

    // Throttle runaway background transcoding when user pauses or watches slowly
    session.leadMonitorTimer = setInterval(() => {
      if (!worker.alive || session.worker !== worker) return;
      const latest = this.scanHighestProducedFrom(session, worker.startSegment);
      worker.highestProducedSegment = Math.max(worker.highestProducedSegment, latest);
      this.pruneDistantSegments(session, session.activeRequestedSegment);
      if (
        shouldThrottleHlsWorkerLead(
          worker.highestProducedSegment,
          session.activeRequestedSegment,
          HLS_WORKER_MAX_LEAD_SEGMENTS
        )
      ) {
        this.stopWorker(session);
      }
    }, 1500);

    return worker;
  }

  /**
   * Ensures `segIndex` is produced and returns its local file path (or null on abort/failure).
   */
  async ensureSegmentReady(options: {
    ticket: string;
    driveUrl: string;
    accessToken: string;
    audioStreamIndex: number | null;
    compatMode: boolean;
    totalSegments: number;
    segIndex: number;
    signal?: AbortSignal;
    timeoutMs?: number;
  }): Promise<{ filePath: string; fromCache: boolean } | 'busy' | null> {
    const {
      ticket,
      driveUrl,
      accessToken,
      audioStreamIndex,
      compatMode,
      totalSegments,
      segIndex,
      signal,
      timeoutMs = 22_000,
    } = options;

    if (segIndex < 0 || segIndex >= totalSegments) return null;

    const session = this.getOrCreateSession({
      ticket,
      audioStreamIndex,
      compatMode,
      totalSegments,
    });
    // Always track the user's current playback cursor (not monotonic max) so backward seeks
    // still anchor segment pruning and lead throttling around the active position.
    session.activeRequestedSegment = segIndex;

    const targetPath = this.segmentPath(session.dir, segIndex);
    try {
      if (fs.existsSync(targetPath) && fs.statSync(targetPath).size > 0) {
        return { filePath: targetPath, fromCache: true };
      }
    } catch {
      // File may have been pruned concurrently; fall through to worker check
    }

    const deadline = Date.now() + timeoutMs;
    const release = await this.queue.acquire(signal, Math.min(18000, timeoutMs));
    if (!release) return 'busy';
    if (signal?.aborted || this.sessions.get(session.key) !== session) {
      release();
      return null;
    }
    this.outstanding.set(session, (this.outstanding.get(session) ?? 0) + 1);
    try {
      return await this.produce(session, driveUrl, accessToken, segIndex, targetPath, deadline, signal);
    } finally {
      const remaining = (this.outstanding.get(session) ?? 1) - 1;
      if (remaining) this.outstanding.set(session, remaining);
      else this.outstanding.delete(session);
      release();
    }
  }

  private produce(session: HlsSessionState, driveUrl: string, accessToken: string,
    segIndex: number, targetPath: string, deadline: number, signal?: AbortSignal
  ): Promise<{ filePath: string; fromCache: boolean } | null> {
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
        startSegment: segIndex,
      });
    }

    const activeWorker = session.worker;


    return new Promise((resolve) => {
      let settled = false;
      const finish = (result: { filePath: string; fromCache: boolean } | null) => {
        if (settled) return;
        settled = true;
        clearInterval(poll);
        if (signal) {
          signal.removeEventListener('abort', onAbort);
        }
        resolve(result);
      };

      const onAbort = () => finish(null);
      if (signal) {
        if (signal.aborted) {
          finish(null);
          return;
        }
        signal.addEventListener('abort', onAbort, { once: true });
      }

      const checkReady = () => {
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
              finish({ filePath: targetPath, fromCache: false });
              return;
            }
          } catch {
            // File may be mid-rename
          }
        }

        // If another seek replaced our worker while we were waiting, abort cleanly
        if (session.worker && session.worker !== activeWorker) {
          finish(null);
          return;
        }

        if (activeWorker && !activeWorker.alive) {
          // One final check in case FFmpeg renamed the last segment right before exit
          if (fs.existsSync(targetPath)) {
            finish({ filePath: targetPath, fromCache: false });
            return;
          }
          if (activeWorker.stderrTail.trim()) {
            console.warn(
              `[Drive HLS] FFmpeg exited ${activeWorker.exitedCode ?? 'null'} before seg_${segIndex}.ts`
            );
          }
          finish(null);
          return;
        }

        if (Date.now() >= deadline) {
          finish(null);
        }
      };

      const poll = setInterval(checkReady, 35);
      checkReady();
    });
  }

  /**
   * Returns a cached local `.ts` segment file path covering `seconds` for near-instant
   * (~15ms) local scrub thumbnail extraction without hitting Google Drive HTTP.
   */
  getCachedSegmentForTime(
    ticket: string,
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
      if (session.ticket !== ticket) continue;
      const candidate = this.segmentPath(session.dir, segIdx);
      if (fs.existsSync(candidate)) {
        return { filePath: candidate, offsetSeconds };
      }
    }
    return null;
  }

  destroyTicket(ticket: string): void {
    for (const [key, session] of Array.from(this.sessions.entries())) {
      if (session.ticket !== ticket) continue;
      this.destroySession(key, session);
    }
  }

  private destroySession(key: string, session: HlsSessionState): void {
    this.stopWorker(session);
    if (session.idleTimer) {
      clearTimeout(session.idleTimer);
      session.idleTimer = null;
    }
    this.sessions.delete(key);
    try {
      fs.rmSync(session.dir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  }

  destroyAll(): void {
    for (const [key, session] of Array.from(this.sessions.entries())) {
      this.destroySession(key, session);
    }
  }
}

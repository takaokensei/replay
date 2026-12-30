import fs from 'fs';
import os from 'os';
import path from 'path';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import type express from 'express';

export const DRIVE_MEDIA_CACHE_MAX_FILE_BYTES = 1536 * 1024 * 1024; // 1.5 GB per episode
export const DRIVE_MEDIA_CACHE_MAX_TOTAL_BYTES = 3072 * 1024 * 1024; // 3.0 GB total LRU budget
export const DRIVE_MEDIA_CACHE_MAX_FILES = 6;
export const DRIVE_MEDIA_CACHE_TTL_MS = 30 * 60_000;
export const DRIVE_MEDIA_CACHE_MAX_SKIPPED_ENTRIES = 200;
export const DRIVE_MEDIA_CACHE_DOWNLOAD_TIMEOUT_MS = 10 * 60_000;
export const DRIVE_MEDIA_CACHE_STALL_TIMEOUT_MS = 45_000;
/**
 * Cap single 206 Partial Content responses to 8 MiB so Cloud Run's hard 32 MiB
 * non-chunked HTTP/1.1 response ceiling is never breached on open-ended `bytes=0-` requests.
 */
export const MAX_LOCAL_STREAM_RANGE_BYTES = 8 * 1024 * 1024;
const MAX_NON_CHUNKED_FULL_RESPONSE_BYTES = 16 * 1024 * 1024;
const GIB = 1024 * 1024 * 1024;

export interface AdaptiveMediaCacheBudget {
  enabled: boolean;
  maxFileBytes: number;
  maxTotalBytes: number;
  maxFiles: number;
}

/**
 * Cloud Run mounts `/tmp` as RAM-backed tmpfs. Downloading a 1.5 GB episode into `/tmp`
 * on a 512 MiB–1 GiB container triggers an immediate container OOM kill (`500`).
 * Automatically disables background full-file warm caching below 2 GiB total RAM and
 * scales budgets conservatively between 2 GiB and 6 GiB.
 */
export function computeAdaptiveMediaCacheBudget(
  totalMemoryBytes: number
): AdaptiveMediaCacheBudget {
  if (!Number.isFinite(totalMemoryBytes) || totalMemoryBytes < 2 * GIB) {
    return {
      enabled: false,
      maxFileBytes: 0,
      maxTotalBytes: 0,
      maxFiles: 0,
    };
  }
  if (totalMemoryBytes < 6 * GIB) {
    const maxFileBytes = Math.min(450 * 1024 * 1024, Math.floor(totalMemoryBytes * 0.15));
    const maxTotalBytes = Math.min(768 * 1024 * 1024, Math.floor(totalMemoryBytes * 0.25));
    return {
      enabled: true,
      maxFileBytes,
      maxTotalBytes,
      maxFiles: 2,
    };
  }
  return {
    enabled: true,
    maxFileBytes: DRIVE_MEDIA_CACHE_MAX_FILE_BYTES,
    maxTotalBytes: DRIVE_MEDIA_CACHE_MAX_TOTAL_BYTES,
    maxFiles: DRIVE_MEDIA_CACHE_MAX_FILES,
  };
}

export type DriveMediaCacheStatus =
  | 'idle'
  | 'downloading'
  | 'ready'
  | 'skipped'
  | 'error';

export interface ParsedByteRange {
  start: number;
  end: number;
}

/**
 * Parses an HTTP `Range: bytes=start-end` header against a known `fileSize`.
 * Returns `'invalid'` on unsatisfiable/malformed ranges, `null` when absent.
 */
export function parseSingleByteRange(
  rangeHeader: string | undefined | null,
  fileSize: number
): ParsedByteRange | 'invalid' | null {
  if (!rangeHeader || !Number.isFinite(fileSize) || fileSize <= 0) {
    return null;
  }
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return 'invalid';

  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return 'invalid';

  if (!rawStart && rawEnd) {
    const suffixLength = Number.parseInt(rawEnd, 10);
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) return 'invalid';
    const start = Math.max(0, fileSize - suffixLength);
    return { start, end: fileSize - 1 };
  }

  const start = Number.parseInt(rawStart, 10);
  const end = rawEnd ? Math.min(fileSize - 1, Number.parseInt(rawEnd, 10)) : fileSize - 1;
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    start >= fileSize ||
    end < start
  ) {
    return 'invalid';
  }
  return { start, end };
}

export interface CacheEvictionCandidate {
  fileId: string;
  sizeBytes: number;
  lastAccessAt: number;
  protected?: boolean;
}

/**
 * Pure LRU eviction planner keeping cached episodes within both `maxFiles` and
 * `maxTotalBytes` limits while preserving active/protected entries.
 */
export function selectMediaCacheEvictions(
  entries: readonly CacheEvictionCandidate[],
  maxFiles: number = DRIVE_MEDIA_CACHE_MAX_FILES,
  maxTotalBytes: number = DRIVE_MEDIA_CACHE_MAX_TOTAL_BYTES
): string[] {
  const safeMaxFiles = Math.max(1, Math.floor(maxFiles));
  const safeMaxBytes = Math.max(1, Math.floor(maxTotalBytes));

  let totalBytes = entries.reduce((sum, item) => sum + Math.max(0, item.sizeBytes), 0);
  let remainingCount = entries.length;

  if (remainingCount <= safeMaxFiles && totalBytes <= safeMaxBytes) {
    return [];
  }

  const evictable = entries
    .filter((e) => !e.protected)
    .sort((a, b) => a.lastAccessAt - b.lastAccessAt);

  const toEvict: string[] = [];
  for (const item of evictable) {
    if (remainingCount <= safeMaxFiles && totalBytes <= safeMaxBytes) {
      break;
    }
    toEvict.push(item.fileId);
    remainingCount -= 1;
    totalBytes -= Math.max(0, item.sizeBytes);
  }
  return toEvict;
}

interface CachedMediaEntry {
  fileId: string;
  filePath: string;
  sizeBytes: number;
  lastAccessAt: number;
  createdAt: number;
}

interface ActiveDownloadState {
  fileId: string;
  partPath: string;
  controller: AbortController;
  startedAt: number;
  clearTimers?: () => void;
}

export interface DriveMediaCacheOptions {
  baseDir?: string;
  enabled?: boolean;
  maxFileBytes?: number;
  maxTotalBytes?: number;
  maxFiles?: number;
  maxSkippedEntries?: number;
  downloadTimeoutMs?: number;
  stallTimeoutMs?: number;
}

/**
 * Local NVMe/tmpfs read-through cache for active Google Drive anime episodes.
 * Downloads the raw episode file ONCE in the background at datacenter speed and
 * promotes it atomically (`.part` -> `.media`) so HLS transcodes, Byte-Range
 * direct playback, scrubbing thumbnails, subtitle extraction, and audio-assisted
 * translation clips all run at local-disk latency (~1-20ms) with zero Drive HTTPS overhead.
 */
export class DriveMediaCache {
  private readonly dir: string;
  private readonly enabled: boolean;
  private readonly maxFileBytes: number;
  private readonly maxTotalBytes: number;
  private readonly maxFiles: number;
  private readonly maxSkippedEntries: number;
  private readonly downloadTimeoutMs: number;
  private readonly stallTimeoutMs: number;
  private readonly entries = new Map<string, CachedMediaEntry>();
  private readonly skippedFiles = new Set<string>();
  private activeDownload: ActiveDownloadState | null = null;
  private cleanupRegistered = false;

  constructor(options?: DriveMediaCacheOptions) {
    const adaptiveBudget = computeAdaptiveMediaCacheBudget(os.totalmem());
    const hasExplicitBudget =
      options?.maxFileBytes !== undefined ||
      options?.maxTotalBytes !== undefined ||
      options?.maxFiles !== undefined;
    this.dir =
      options?.baseDir ??
      path.join(os.tmpdir(), `replay-media-cache-${process.pid}`);
    this.enabled =
      options?.enabled ?? (hasExplicitBudget ? true : adaptiveBudget.enabled);
    this.maxFileBytes =
      options?.maxFileBytes ??
      (hasExplicitBudget ? DRIVE_MEDIA_CACHE_MAX_FILE_BYTES : adaptiveBudget.maxFileBytes);
    this.maxTotalBytes =
      options?.maxTotalBytes ??
      (hasExplicitBudget ? DRIVE_MEDIA_CACHE_MAX_TOTAL_BYTES : adaptiveBudget.maxTotalBytes);
    this.maxFiles =
      options?.maxFiles ??
      (hasExplicitBudget ? DRIVE_MEDIA_CACHE_MAX_FILES : adaptiveBudget.maxFiles);
    this.maxSkippedEntries = Math.max(
      16,
      options?.maxSkippedEntries ?? DRIVE_MEDIA_CACHE_MAX_SKIPPED_ENTRIES
    );
    this.downloadTimeoutMs = Math.max(
      100,
      options?.downloadTimeoutMs ?? DRIVE_MEDIA_CACHE_DOWNLOAD_TIMEOUT_MS
    );
    this.stallTimeoutMs = Math.max(
      50,
      options?.stallTimeoutMs ?? DRIVE_MEDIA_CACHE_STALL_TIMEOUT_MS
    );
    if (this.enabled) {
      try {
        fs.mkdirSync(this.dir, { recursive: true });
      } catch {
        // Ignore read-only tmpfs environments; cache stays disabled gracefully
      }
    }
    this.registerCleanup();
  }

  private markSkipped(fileId: string): void {
    this.skippedFiles.delete(fileId);
    while (this.skippedFiles.size >= this.maxSkippedEntries) {
      const oldest = this.skippedFiles.values().next().value;
      if (oldest === undefined) break;
      this.skippedFiles.delete(oldest);
    }
    this.skippedFiles.add(fileId);
  }

  private registerCleanup(): void {
    if (this.cleanupRegistered) return;
    this.cleanupRegistered = true;
    process.once('exit', () => {
      this.destroyAll();
    });
  }

  private safeFileBaseName(fileId: string): string {
    return fileId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 96) || 'episode';
  }

  private buildMediaPath(fileId: string): string {
    return path.join(this.dir, `${this.safeFileBaseName(fileId)}.media`);
  }

  getReadyFilePath(fileId: string): string | null {
    const entry = this.entries.get(fileId);
    if (!entry) return null;
    if (Date.now() - entry.lastAccessAt > DRIVE_MEDIA_CACHE_TTL_MS) {
      this.deleteEntry(fileId);
      return null;
    }
    try {
      const stat = fs.statSync(entry.filePath);
      if (stat.size > 0) {
        entry.lastAccessAt = Date.now();
        return entry.filePath;
      }
    } catch {
      this.entries.delete(fileId);
    }
    return null;
  }

  getStatus(fileId: string): DriveMediaCacheStatus {
    if (this.getReadyFilePath(fileId)) return 'ready';
    if (this.activeDownload?.fileId === fileId) return 'downloading';
    if (this.skippedFiles.has(fileId)) return 'skipped';
    return 'idle';
  }

  /**
   * Registers an already-written local file (primarily for unit tests or local handoff).
   */
  registerReadyFileForTest(fileId: string, filePath: string): void {
    const stat = fs.statSync(filePath);
    const now = Date.now();
    this.entries.set(fileId, {
      fileId,
      filePath,
      sizeBytes: stat.size,
      lastAccessAt: now,
      createdAt: now,
    });
    this.enforceLimits(fileId);
  }

  private deleteEntry(fileId: string): void {
    const entry = this.entries.get(fileId);
    if (!entry) return;
    this.entries.delete(fileId);
    try {
      fs.unlinkSync(entry.filePath);
    } catch {
      // Ignore already removed file
    }
  }

  private enforceLimits(protectedFileId?: string): void {
    const candidates: CacheEvictionCandidate[] = Array.from(this.entries.values()).map(
      (entry) => ({
        fileId: entry.fileId,
        sizeBytes: entry.sizeBytes,
        lastAccessAt: entry.lastAccessAt,
        protected: entry.fileId === protectedFileId,
      })
    );
    const evictIds = selectMediaCacheEvictions(
      candidates,
      this.maxFiles,
      this.maxTotalBytes
    );
    for (const id of evictIds) {
      this.deleteEntry(id);
    }
  }

  private cancelActiveDownload(): void {
    if (!this.activeDownload) return;
    const prev = this.activeDownload;
    this.activeDownload = null;
    try {
      prev.clearTimers?.();
    } catch {
      // Ignore timer cleanup errors
    }
    try {
      prev.controller.abort();
    } catch {
      // Ignore abort errors
    }
    try {
      if (fs.existsSync(prev.partPath)) {
        fs.unlinkSync(prev.partPath);
      }
    } catch {
      // Ignore unlink race
    }
  }

  /**
   * Triggers a single-concurrency background download of `fileId` into local disk cache.
   * Safe to call repeatedly (idempotent when already cached or actively downloading).
   */
  ensureWarmDownload(options: {
    fileId: string;
    driveUrl: string;
    accessToken: string;
    priority?: 'active' | 'prefetch';
  }): void {
    const { fileId, driveUrl, accessToken, priority = 'active' } = options;
    if (!this.enabled || this.maxFileBytes <= 0 || this.maxTotalBytes <= 0) return;
    if (!fileId || !driveUrl || !accessToken) return;
    if (this.getReadyFilePath(fileId)) return;
    if (this.skippedFiles.has(fileId)) return;

    if (this.activeDownload) {
      if (this.activeDownload.fileId === fileId) {
        return;
      }
      // Never interrupt an active episode download for a background next-episode prefetch
      if (priority === 'prefetch') {
        return;
      }
      this.cancelActiveDownload();
    }

    const controller = new AbortController();
    const targetPath = this.buildMediaPath(fileId);
    const partPath = `${targetPath}.${Date.now()}.part`;
    const state: ActiveDownloadState = {
      fileId,
      partPath,
      controller,
      startedAt: Date.now(),
    };
    this.activeDownload = state;

    let totalTimer: NodeJS.Timeout | null = null;
    let stallTimer: NodeJS.Timeout | null = null;
    const clearTimers = () => {
      if (totalTimer) {
        clearTimeout(totalTimer);
        totalTimer = null;
      }
      if (stallTimer) {
        clearTimeout(stallTimer);
        stallTimer = null;
      }
    };
    const armStallTimer = () => {
      if (stallTimer) clearTimeout(stallTimer);
      stallTimer = setTimeout(() => {
        controller.abort();
      }, this.stallTimeoutMs);
    };
    totalTimer = setTimeout(() => {
      controller.abort();
    }, this.downloadTimeoutMs);
    armStallTimer();
    state.clearTimers = clearTimers;

    void (async () => {
      try {
        const upstream = await fetch(driveUrl, {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
          redirect: 'follow',
          signal: controller.signal,
        });

        // Warming requests the entire file. A 206 body may begin at any offset.
        if (upstream.status !== 200 || upstream.headers.has('content-range') || !upstream.body) {
          void upstream.body?.cancel().catch(() => {});
          throw new Error(`Drive cache HTTP ${upstream.status}`);
        }

        const contentLengthHeader = upstream.headers.get('content-length');
        const declaredLength = contentLengthHeader
          ? Number.parseInt(contentLengthHeader, 10)
          : NaN;
        if (Number.isFinite(declaredLength) && declaredLength > this.maxFileBytes) {
          this.markSkipped(fileId);
          void upstream.body.cancel().catch(() => {});
          controller.abort();
          return;
        }

        armStallTimer();
        let writtenBytes = 0;
        const maxBytes = this.maxFileBytes;
        const nodeReadable = Readable.fromWeb(
          upstream.body as unknown as import('stream/web').ReadableStream
        );
        const writeStream = fs.createWriteStream(partPath);

        nodeReadable.on('data', (chunk: Buffer) => {
          armStallTimer();
          writtenBytes += chunk.length;
          if (writtenBytes > maxBytes) {
            this.markSkipped(fileId);
            controller.abort();
            nodeReadable.destroy(new Error('File exceeds local media cache limit'));
          }
        });

        await pipeline(nodeReadable, writeStream);

        if (this.activeDownload !== state || controller.signal.aborted) {
          try {
            fs.unlinkSync(partPath);
          } catch {
            // Ignore cleanup race
          }
          return;
        }

        const stat = fs.statSync(partPath);
        if (stat.size <= 0) {
          fs.unlinkSync(partPath);
          return;
        }

        fs.renameSync(partPath, targetPath);
        const now = Date.now();
        this.entries.set(fileId, {
          fileId,
          filePath: targetPath,
          sizeBytes: stat.size,
          lastAccessAt: now,
          createdAt: now,
        });
        this.enforceLimits(fileId);
      } catch {
        try {
          if (fs.existsSync(partPath)) {
            fs.unlinkSync(partPath);
          }
        } catch {
          // Ignore cleanup race
        }
      } finally {
        clearTimers();
        if (this.activeDownload === state) {
          this.activeDownload = null;
        }
      }
    })();
  }

  /**
   * Serves a cached local episode file with full RFC 7233 HTTP Byte-Range support
   * (`206 Partial Content` / `200 OK`) in <5ms without touching Google Drive.
   */
  serveLocalFileRange(
    req: express.Request,
    res: express.Response,
    filePath: string,
    contentType: string
  ): boolean {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(filePath);
    } catch {
      return false;
    }
    const fileSize = stat.size;
    if (fileSize <= 0) return false;

    const rangeHeader =
      typeof req.headers.range === 'string' ? req.headers.range : undefined;
    const parsedRange = parseSingleByteRange(rangeHeader, fileSize);

    if (parsedRange === 'invalid') {
      res.status(416);
      res.setHeader('Content-Range', `bytes */${fileSize}`);
      res.end();
      return true;
    }

    res.setHeader('Content-Type', contentType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('X-Accel-Buffering', 'no');
    res.setHeader('X-Media-Source', 'local-cache');

    const boundedRange = parsedRange
      ? {
          start: parsedRange.start,
          end: Math.min(
            parsedRange.end,
            parsedRange.start + MAX_LOCAL_STREAM_RANGE_BYTES - 1
          ),
        }
      : null;

    const stream = boundedRange
      ? (() => {
          const chunkSize = boundedRange.end - boundedRange.start + 1;
          res.status(206);
          res.setHeader(
            'Content-Range',
            `bytes ${boundedRange.start}-${boundedRange.end}/${fileSize}`
          );
          res.setHeader('Content-Length', String(chunkSize));
          return fs.createReadStream(filePath, {
            start: boundedRange.start,
            end: boundedRange.end,
          });
        })()
      : (() => {
          res.status(200);
          // Omit Content-Length above 16 MiB so Node streams chunked past Cloud Run's 32 MiB limit
          if (fileSize <= MAX_NON_CHUNKED_FULL_RESPONSE_BYTES) {
            res.setHeader('Content-Length', String(fileSize));
          }
          return fs.createReadStream(filePath);
        })();

    stream.on('error', () => {
      if (!res.writableEnded) res.end();
    });
    res.on('close', () => {
      if (!stream.destroyed) stream.destroy();
    });
    stream.pipe(res);
    return true;
  }

  destroyAll(): void {
    this.cancelActiveDownload();
    this.entries.clear();
    this.skippedFiles.clear();
    try {
      fs.rmSync(this.dir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup race
    }
  }
}

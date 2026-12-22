import zlib from 'node:zlib';
import type { NextFunction, Request, Response } from 'express';

export type SupportedEncoding = 'br' | 'gzip';

export interface HttpCompressionOptions {
  /** Minimum uncompressed byte length before applying compression. Defaults to 1024. */
  thresholdBytes?: number;
}

const DEFAULT_THRESHOLD_BYTES = 1024;

const BYPASS_PATH_PREFIXES = [
  '/api/drive/stream',
  '/api/drive/hls',
  '/api/drive/thumb',
  '/api/recap/media-proxy',
];

const COMPRESSIBLE_MIME_RE =
  /^(?:text\/(?!event-stream\b)|application\/(?:javascript|x-javascript|json|xml|manifest\+json|wasm|ld\+json)|image\/svg\+xml)|[+-](?:json|xml)\b/i;

/**
 * Parses an HTTP Accept-Encoding header (including q-values) and picks
 * the best supported encoding (`br` preferred over `gzip` on ties).
 */
export function negotiateContentEncoding(
  acceptEncoding: string | undefined
): SupportedEncoding | null {
  if (!acceptEncoding || typeof acceptEncoding !== 'string') return null;

  let brQuality = -1;
  let gzipQuality = -1;
  let wildcardQuality = -1;

  for (const rawPart of acceptEncoding.split(',')) {
    const part = rawPart.trim();
    if (!part) continue;
    const segments = part.split(';').map((s) => s.trim());
    const coding = segments[0]?.toLowerCase();
    if (!coding) continue;

    let q = 1;
    for (let i = 1; i < segments.length; i += 1) {
      const param = segments[i];
      if (param && param.toLowerCase().startsWith('q=')) {
        const parsed = Number.parseFloat(param.slice(2));
        if (Number.isFinite(parsed)) {
          q = Math.max(0, Math.min(1, parsed));
        }
      }
    }

    if (coding === 'br') brQuality = Math.max(brQuality, q);
    else if (coding === 'gzip' || coding === 'x-gzip') {
      gzipQuality = Math.max(gzipQuality, q);
    } else if (coding === '*') {
      wildcardQuality = Math.max(wildcardQuality, q);
    }
  }

  const resolvedBr = brQuality >= 0 ? brQuality : wildcardQuality;
  const resolvedGzip = gzipQuality >= 0 ? gzipQuality : wildcardQuality;

  if (resolvedBr <= 0 && resolvedGzip <= 0) return null;
  if (resolvedBr >= resolvedGzip && resolvedBr > 0) return 'br';
  if (resolvedGzip > 0) return 'gzip';
  return null;
}

/**
 * Returns true if the MIME type benefits from Brotli/Gzip compression.
 * Explicitly excludes SSE (`text/event-stream`) and already-compressed binary media.
 */
export function isCompressibleContentType(
  contentType: string | number | string[] | undefined
): boolean {
  if (!contentType) return false;
  const raw = Array.isArray(contentType) ? contentType[0] : String(contentType);
  const mime = raw.split(';')[0]?.trim() ?? '';
  if (!mime) return false;
  return COMPRESSIBLE_MIME_RE.test(mime);
}

/**
 * Skips streaming video/HLS/binary proxy endpoints so byte-range seeking and
 * media throughput are never buffered or altered.
 */
export function shouldBypassCompressionPath(reqPath: string): boolean {
  if (!reqPath) return false;
  for (const prefix of BYPASS_PATH_PREFIXES) {
    if (reqPath === prefix || reqPath.startsWith(`${prefix}/`)) {
      return true;
    }
  }
  return false;
}

/**
 * Idempotently appends a header token (e.g. `Accept-Encoding`) to `Vary`
 * without clobbering existing values like `Origin`.
 */
export function appendVaryHeader(
  existing: string | number | string[] | undefined,
  token: string
): string {
  const normalizedToken = token.trim().toLowerCase();
  if (!existing) return token;
  const list = (Array.isArray(existing) ? existing.join(',') : String(existing))
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

  if (list.some((entry) => entry === '*' || entry.toLowerCase() === normalizedToken)) {
    return list.join(', ');
  }
  list.push(token);
  return list.join(', ');
}

function toBuffer(chunk: unknown, encoding?: BufferEncoding): Buffer {
  if (Buffer.isBuffer(chunk)) return chunk;
  if (typeof chunk === 'string') return Buffer.from(chunk, encoding ?? 'utf8');
  if (chunk instanceof Uint8Array) return Buffer.from(chunk);
  return Buffer.from(String(chunk));
}

function hasNoTransformDirective(
  cacheControl: string | number | string[] | undefined
): boolean {
  if (!cacheControl) return false;
  const raw = Array.isArray(cacheControl)
    ? cacheControl.join(',')
    : String(cacheControl);
  return /(?:^|,)\s*no-transform\s*(?:,|$)/i.test(raw);
}

/**
 * Lightweight, zero-dependency Brotli / Gzip HTTP compression middleware using Node's
 * built-in `node:zlib`. Buffers small writes only up to `thresholdBytes` before deciding
 * whether to stream through zlib or pass straight through uncompressed.
 */
export function createHttpCompressionMiddleware(
  options: HttpCompressionOptions = {}
) {
  const thresholdBytes = Math.max(0, options.thresholdBytes ?? DEFAULT_THRESHOLD_BYTES);

  return function httpCompressionMiddleware(
    req: Request,
    res: Response,
    next: NextFunction
  ): void {
    if (
      req.method === 'HEAD' ||
      req.method === 'OPTIONS' ||
      req.headers.range ||
      shouldBypassCompressionPath(req.originalUrl.split('?')[0] || req.path)
    ) {
      next();
      return;
    }

    const encoding = negotiateContentEncoding(
      typeof req.headers['accept-encoding'] === 'string'
        ? req.headers['accept-encoding']
        : undefined
    );
    if (!encoding) {
      next();
      return;
    }

    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);
    const origOn = res.on.bind(res);

    let decided = false;
    let compressor: zlib.BrotliCompress | zlib.Gzip | null = null;
    let bufferedChunks: Buffer[] = [];
    let bufferedBytes = 0;

    const cleanupCompressor = () => {
      if (compressor && !compressor.destroyed) {
        compressor.destroy();
      }
      compressor = null;
    };

    origOn('close', cleanupCompressor);

    const flushUncompressed = () => {
      decided = true;
      for (const buf of bufferedChunks) {
        origWrite(buf);
      }
      bufferedChunks = [];
      bufferedBytes = 0;
    };

    const startCompressor = () => {
      decided = true;
      res.removeHeader('Content-Length');
      res.setHeader('Content-Encoding', encoding);
      res.setHeader('Vary', appendVaryHeader(res.getHeader('Vary'), 'Accept-Encoding'));

      compressor =
        encoding === 'br'
          ? zlib.createBrotliCompress({
              params: {
                [zlib.constants.BROTLI_PARAM_QUALITY]: 4,
              },
            })
          : zlib.createGzip({ level: 6 });

      compressor.on('data', (compressedChunk: Buffer) => {
        if (!res.writableEnded) {
          const ok = origWrite(compressedChunk);
          if (!ok && compressor) {
            compressor.pause();
            res.once('drain', () => {
              if (compressor && !compressor.destroyed) {
                compressor.resume();
              }
            });
          }
        }
      });

      compressor.on('drain', () => {
        if (!res.writableEnded) {
          res.emit('drain');
        }
      });

      compressor.on('end', () => {
        if (!res.writableEnded) {
          origEnd();
        }
      });

      compressor.on('error', () => {
        if (!res.writableEnded) {
          origEnd();
        }
      });

      for (const buf of bufferedChunks) {
        compressor.write(buf);
      }
      bufferedChunks = [];
      bufferedBytes = 0;
    };

    const canCompressCurrentResponse = (totalLength: number): boolean => {
      if (res.headersSent) return false;
      if (res.statusCode < 200 || res.statusCode === 204 || res.statusCode === 304) {
        return false;
      }
      if (res.getHeader('Content-Encoding')) return false;
      if (hasNoTransformDirective(res.getHeader('Cache-Control'))) return false;
      if (!isCompressibleContentType(res.getHeader('Content-Type'))) return false;

      const declaredLength = Number(res.getHeader('Content-Length'));
      if (Number.isFinite(declaredLength) && declaredLength >= 0) {
        return declaredLength >= thresholdBytes;
      }
      return totalLength >= thresholdBytes;
    };

    res.write = ((
      chunk: unknown,
      encodingOrCb?: BufferEncoding | ((error: Error | null | undefined) => void),
      cb?: (error: Error | null | undefined) => void
    ): boolean => {
      const enc = typeof encodingOrCb === 'string' ? encodingOrCb : undefined;
      const callback = typeof encodingOrCb === 'function' ? encodingOrCb : cb;

      if (decided) {
        if (compressor) {
          return compressor.write(toBuffer(chunk, enc), callback);
        }
        return origWrite(chunk as string | Uint8Array, enc as BufferEncoding, callback);
      }

      const buf = toBuffer(chunk, enc);
      bufferedChunks.push(buf);
      bufferedBytes += buf.length;

      // Immediately bypass non-compressible/already-encoded/no-transform streams
      if (
        res.headersSent ||
        res.statusCode === 204 ||
        res.statusCode === 304 ||
        Boolean(res.getHeader('Content-Encoding')) ||
        hasNoTransformDirective(res.getHeader('Cache-Control')) ||
        !isCompressibleContentType(res.getHeader('Content-Type'))
      ) {
        flushUncompressed();
        if (callback) callback(null);
        return true;
      }

      if (bufferedBytes >= thresholdBytes) {
        if (canCompressCurrentResponse(bufferedBytes)) {
          startCompressor();
        } else {
          flushUncompressed();
        }
      }

      if (callback) callback(null);
      return true;
    }) as Response['write'];

    res.end = ((
      chunk?: unknown,
      encodingOrCb?: BufferEncoding | (() => void),
      cb?: () => void
    ): Response => {
      const enc = typeof encodingOrCb === 'string' ? encodingOrCb : undefined;
      const callback =
        typeof chunk === 'function'
          ? (chunk as () => void)
          : typeof encodingOrCb === 'function'
            ? encodingOrCb
            : cb;

      const hasChunk =
        chunk !== undefined && chunk !== null && typeof chunk !== 'function';
      const finalBuf = hasChunk ? toBuffer(chunk, enc) : null;

      if (decided) {
        if (compressor) {
          if (finalBuf) compressor.write(finalBuf);
          if (callback) res.once('finish', callback);
          compressor.end();
          return res;
        }
        if (finalBuf) {
          return origEnd(finalBuf, callback);
        }
        return origEnd(callback);
      }

      if (finalBuf) {
        bufferedChunks.push(finalBuf);
        bufferedBytes += finalBuf.length;
      }

      if (canCompressCurrentResponse(bufferedBytes)) {
        startCompressor();
        if (callback) res.once('finish', callback);
        compressor?.end();
        return res;
      }

      decided = true;
      if (bufferedChunks.length > 0) {
        const combined =
          bufferedChunks.length === 1
            ? bufferedChunks[0]
            : Buffer.concat(bufferedChunks);
        bufferedChunks = [];
        bufferedBytes = 0;
        return origEnd(combined, callback);
      }
      return origEnd(callback);
    }) as Response['end'];

    next();
  };
}

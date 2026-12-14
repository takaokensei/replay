import { spawn, type ChildProcess } from 'child_process';
import { randomBytes } from 'crypto';
import { Readable } from 'stream';
import type express from 'express';
import {
  resolvePlayableVideoMimeType,
  sanitizeSeekStartSeconds,
  shouldPreferLiveTranscode,
} from '../src/lib/player-utils.ts';

interface DriveStreamTicket {
  fileId: string;
  accessToken: string;
  fileName: string;
  mimeType: string;
  expiresAt: number;
}

const DRIVE_STREAM_TICKET_TTL_MS = 20 * 60 * 1000;
const DRIVE_FILE_ID_PATTERN = /^[a-zA-Z0-9_-]{8,128}$/;
const HEADER_INJECTION_PATTERN = /[\r\n]/;
const SAFE_BYTE_RANGE_PATTERN = /^bytes=\d*-\d*(?:,\s*\d*-\d*)*$/i;
const MAX_CONCURRENT_TRANSCODES = 6;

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
  const activeTranscodeProcs = new Map<string, ChildProcess>();
  const driveSubtitleCache = new Map<string, { text: string; expiresAt: number }>();
  const driveThumbCache = new Map<string, { buf: Buffer; expiresAt: number }>();

  function pruneExpiredDriveTickets() {
    const now = Date.now();
    for (const [key, entry] of driveStreamTickets.entries()) {
      if (entry.expiresAt <= now) {
        driveStreamTickets.delete(key);
        const proc = activeTranscodeProcs.get(key);
        if (proc) {
          proc.kill('SIGKILL');
          activeTranscodeProcs.delete(key);
        }
      }
    }
    while (driveStreamTickets.size > 200) {
      const oldest = driveStreamTickets.keys().next().value;
      if (!oldest) break;
      driveStreamTickets.delete(oldest);
      const proc = activeTranscodeProcs.get(oldest);
      if (proc) {
        proc.kill('SIGKILL');
        activeTranscodeProcs.delete(oldest);
      }
    }
  }

  function getValidDriveTicket(ticket: string): DriveStreamTicket | null {
    const entry = driveStreamTickets.get(ticket);
    if (!entry || entry.expiresAt <= Date.now()) {
      driveStreamTickets.delete(ticket);
      return null;
    }
    // Sliding expiration while watching
    entry.expiresAt = Date.now() + DRIVE_STREAM_TICKET_TTL_MS;
    return entry;
  }

  app.post('/api/drive/stream-ticket', (req, res) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Missing Google Drive authorization token.' });
      return;
    }
    const accessToken = authHeader.slice('Bearer '.length).trim();
    const fileId =
      typeof req.body?.fileId === 'string' ? req.body.fileId.trim() : '';
    const fileName =
      typeof req.body?.fileName === 'string'
        ? req.body.fileName.trim().slice(0, 255)
        : '';
    const mimeType =
      typeof req.body?.mimeType === 'string'
        ? req.body.mimeType.trim().slice(0, 120)
        : '';

    if (
      !accessToken ||
      HEADER_INJECTION_PATTERN.test(accessToken) ||
      !DRIVE_FILE_ID_PATTERN.test(fileId)
    ) {
      res.status(400).json({ error: 'Invalid Google Drive file identifier.' });
      return;
    }

    pruneExpiredDriveTickets();
    const ticket = randomBytes(24).toString('hex');
    driveStreamTickets.set(ticket, {
      fileId,
      accessToken,
      fileName,
      mimeType,
      expiresAt: Date.now() + DRIVE_STREAM_TICKET_TTL_MS,
    });

    res.json({
      ticket,
      streamUrl: `/api/drive/stream/${ticket}`,
      transcodeUrl: `/api/drive/transcode/${ticket}`,
      probeUrl: `/api/drive/probe/${ticket}`,
      subtitleBaseUrl: `/api/drive/subtitle/${ticket}`,
      thumbBaseUrl: `/api/drive/thumb/${ticket}`,
    });
  });

  async function handleDriveDirectStream(
    req: express.Request,
    res: express.Response
  ) {
    const ticket = String(req.params.ticket ?? '').trim();
    const entry = getValidDriveTicket(ticket);

    if (!entry) {
      res.status(401).json({ error: 'Stream session expired.' });
      return;
    }

    const controller = new AbortController();
    let nodeStream: Readable | null = null;

    res.on('close', () => {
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
      if (
        typeof req.headers.range === 'string' &&
        req.headers.range.length <= 128 &&
        SAFE_BYTE_RANGE_PATTERN.test(req.headers.range.trim())
      ) {
        upstreamHeaders.Range = req.headers.range.trim();
      }

      const upstream = await fetch(buildDriveMediaDownloadUrl(entry.fileId), {
        headers: upstreamHeaders,
        signal: controller.signal,
      });

      if (!upstream.ok && upstream.status !== 206) {
        if (upstream.status === 401 || upstream.status === 403) {
          driveStreamTickets.delete(ticket);
        }
        res.status(upstream.status).end();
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
      res.setHeader(
        'Accept-Ranges',
        upstream.headers.get('accept-ranges') || 'bytes'
      );
      res.setHeader('Content-Type', playableContentType);

      const contentLength = upstream.headers.get('content-length');
      if (contentLength) res.setHeader('Content-Length', contentLength);
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);

      if (req.method === 'HEAD' || !upstream.body) {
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
      if ((err as Error).name !== 'AbortError') {
        console.error('GET /api/drive/stream/:ticket error:', err);
        if (!res.headersSent) {
          res.status(502).json({ error: 'Unable to stream Google Drive media.' });
        }
      }
    }
  }

  app.head('/api/drive/stream/:ticket', (req, res) => {
    void handleDriveDirectStream(req, res);
  });

  app.get('/api/drive/stream/:ticket', (req, res) => {
    void handleDriveDirectStream(req, res);
  });

  app.get('/api/drive/probe/:ticket', (req, res) => {
    const ticket = String(req.params.ticket ?? '').trim();
    const entry = getValidDriveTicket(ticket);

    if (!entry) {
      res.status(401).json({ error: 'Stream session expired.' });
      return;
    }

    const driveUrl = buildDriveMediaDownloadUrl(entry.fileId);
    const probe = spawn(
      'ffprobe',
      [
        '-v',
        'error',
        '-headers',
        `Authorization: Bearer ${entry.accessToken}\r\n`,
        '-show_entries',
        'format=duration:stream=index,codec_type,codec_name,pix_fmt,channels:stream_tags=language,title',
        '-of',
        'json',
        driveUrl,
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );

    let stdout = '';
    let settled = false;
    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        probe.kill('SIGKILL');
        res.json({
          duration: null,
          videoCodec: null,
          videoPixFmt: null,
          needsTranscode: shouldPreferLiveTranscode(
            null,
            entry.fileName,
            entry.mimeType
          ),
          audioTracks: [],
          subtitleTracks: [],
        });
      }
    }, 9000);

    probe.stdout.on('data', (chunk: Buffer) => {
      if (stdout.length < 65_536) {
        stdout += chunk.toString('utf8');
      }
    });

    probe.on('error', () => {
      clearTimeout(timeout);
      if (!settled) {
        settled = true;
        res.json({
          duration: null,
          videoCodec: null,
          videoPixFmt: null,
          needsTranscode: shouldPreferLiveTranscode(
            null,
            entry.fileName,
            entry.mimeType
          ),
          audioTracks: [],
          subtitleTracks: [],
        });
      }
    });

    probe.on('close', () => {
      clearTimeout(timeout);
      if (settled) return;
      settled = true;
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
          }>;
        };
        const sec = Number(parsed?.format?.duration);
        const streams = Array.isArray(parsed?.streams) ? parsed.streams : [];
        const primaryVideo = streams.find((s) => s.codec_type === 'video');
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
            };
          });
        const needsTranscode = shouldPreferLiveTranscode(
          {
            videoCodec,
            videoPixFmt,
            audioCodecs: audioTracks.map((a) => a.codec),
          },
          entry.fileName,
          entry.mimeType
        );
        res.json({
          duration: Number.isFinite(sec) && sec > 0 ? sec : null,
          videoCodec,
          videoPixFmt,
          needsTranscode,
          audioTracks,
          subtitleTracks,
        });
      } catch {
        res.json({
          duration: null,
          videoCodec: null,
          videoPixFmt: null,
          needsTranscode: shouldPreferLiveTranscode(
            null,
            entry.fileName,
            entry.mimeType
          ),
          audioTracks: [],
          subtitleTracks: [],
        });
      }
    });

    res.on('close', () => {
      if (!res.writableEnded && !settled) {
        settled = true;
        clearTimeout(timeout);
        probe.kill('SIGKILL');
      }
    });
  });

  app.get('/api/drive/subtitle/:ticket/:streamIndex', (req, res) => {
    const ticket = String(req.params.ticket ?? '').trim();
    const entry = getValidDriveTicket(ticket);

    if (!entry) {
      res.status(401).json({ error: 'Stream session expired.' });
      return;
    }

    const streamIndex = Number.parseInt(String(req.params.streamIndex ?? ''), 10);
    if (!Number.isInteger(streamIndex) || streamIndex < 0 || streamIndex > 64) {
      res.status(400).json({ error: 'Invalid subtitle stream index.' });
      return;
    }

    const cacheKey = `${entry.fileId}:${streamIndex}`;
    const cached = driveSubtitleCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.status(200);
      res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
      res.setHeader('Cache-Control', 'private, max-age=600');
      res.send(cached.text);
      return;
    }

    const driveUrl = buildDriveMediaDownloadUrl(entry.fileId);
    const ff = spawn(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-probesize',
        '2M',
        '-analyzeduration',
        '2M',
        '-headers',
        `Authorization: Bearer ${entry.accessToken}\r\n`,
        '-i',
        driveUrl,
        '-vn',
        '-an',
        '-dn',
        '-map',
        `0:${streamIndex}`,
        '-f',
        'webvtt',
        '-flush_packets',
        '1',
        'pipe:1',
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );

    let sentFirstByte = false;
    let collected = '';
    const timeout = setTimeout(() => {
      if (!ff.killed) ff.kill('SIGKILL');
      if (!res.headersSent) {
        res.status(504).end();
      } else if (!res.writableEnded) {
        res.end();
      }
    }, 120_000);

    ff.stdout.on('data', (chunk: Buffer) => {
      if (collected.length < 2_000_000) {
        collected += chunk.toString('utf8');
      }
      if (!sentFirstByte) {
        sentFirstByte = true;
        res.status(200);
        res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
        res.setHeader('Cache-Control', 'private, no-cache');
        res.setHeader('X-Accel-Buffering', 'no');
      }
      if (!res.writableEnded) {
        res.write(chunk);
      }
    });

    ff.on('error', () => {
      clearTimeout(timeout);
      if (!res.headersSent) {
        res.status(502).end();
      } else if (!res.writableEnded) {
        res.end();
      }
    });

    ff.on('close', (code) => {
      clearTimeout(timeout);
      if (code === 0 && collected.length > 12) {
        if (driveSubtitleCache.size >= 40) {
          const oldestKey = driveSubtitleCache.keys().next().value;
          if (oldestKey) driveSubtitleCache.delete(oldestKey);
        }
        driveSubtitleCache.set(cacheKey, {
          text: collected,
          expiresAt: Date.now() + 30 * 60_000,
        });
      }
      if (!sentFirstByte && !res.headersSent) {
        res.status(422).end();
        return;
      }
      if (!res.writableEnded) {
        res.end();
      }
    });

    res.on('close', () => {
      clearTimeout(timeout);
      if (!res.writableEnded && !ff.killed) {
        ff.kill('SIGKILL');
      }
    });
  });

  app.get('/api/drive/thumb/:ticket', (req, res) => {
    const ticket = String(req.params.ticket ?? '').trim();
    const entry = getValidDriveTicket(ticket);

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

    const driveUrl = buildDriveMediaDownloadUrl(entry.fileId);
    const ff = spawn(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-threads',
        '2',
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
        'scale=240:-1',
        '-q:v',
        '5',
        '-f',
        'image2',
        '-vcodec',
        'mjpeg',
        'pipe:1',
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );

    const chunks: Buffer[] = [];
    let totalBytes = 0;

    const timeout = setTimeout(() => {
      if (!ff.killed) ff.kill('SIGKILL');
      if (!res.headersSent) res.status(504).end();
    }, 12_000);

    ff.stdout.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes <= 250_000) {
        chunks.push(chunk);
      }
    });

    ff.on('error', () => {
      clearTimeout(timeout);
      if (!res.headersSent) res.status(502).end();
    });

    ff.on('close', () => {
      clearTimeout(timeout);
      if (res.headersSent) return;
      if (chunks.length === 0) {
        res.status(404).end();
        return;
      }
      const buf = Buffer.concat(chunks);
      if (driveThumbCache.size >= 160) {
        const oldestKey = driveThumbCache.keys().next().value;
        if (oldestKey) driveThumbCache.delete(oldestKey);
      }
      driveThumbCache.set(cacheKey, {
        buf,
        expiresAt: Date.now() + 10 * 60_000,
      });
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Cache-Control', 'private, max-age=600');
      res.send(buf);
    });

    res.on('close', () => {
      clearTimeout(timeout);
      if (!res.writableEnded && !ff.killed) {
        ff.kill('SIGKILL');
      }
    });
  });

  app.get('/api/drive/transcode/:ticket', (req, res) => {
    const ticket = String(req.params.ticket ?? '').trim();
    const entry = getValidDriveTicket(ticket);

    if (!entry) {
      res.status(401).json({ error: 'Stream session expired.' });
      return;
    }

    const startSeconds = sanitizeSeekStartSeconds(req.query.start);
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
    // Enforce global concurrency cap so runaway transcodes cannot exhaust server resources
    while (activeTranscodeProcs.size >= MAX_CONCURRENT_TRANSCODES) {
      const oldestTicket = activeTranscodeProcs.keys().next().value;
      if (!oldestTicket) break;
      const oldestProc = activeTranscodeProcs.get(oldestTicket);
      if (oldestProc && !oldestProc.killed) {
        oldestProc.kill('SIGKILL');
      }
      activeTranscodeProcs.delete(oldestTicket);
    }

    const driveUrl = buildDriveMediaDownloadUrl(entry.fileId);
    const args: string[] = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-fflags',
      '+genpts+discardcorrupt',
      '-reconnect',
      '1',
      '-reconnect_streamed',
      '1',
      '-reconnect_delay_max',
      '4',
      '-headers',
      `Authorization: Bearer ${entry.accessToken}\r\n`,
    ];

    if (startSeconds > 0) {
      args.push('-ss', String(startSeconds));
    }

    const videoFilter = compatMode
      ? "scale='min(1280,trunc(iw/2)*2)':-2:flags=fast_bilinear,format=yuv420p"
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
      '-g',
      '48',
      '-keyint_min',
      '48',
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
      '-avoid_negative_ts',
      'make_zero',
      '-movflags',
      'frag_keyframe+empty_moov+default_base_moof',
      '-frag_duration',
      '1000000',
      '-f',
      'mp4',
      'pipe:1'
    );

    const ff = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    activeTranscodeProcs.set(ticket, ff);

    let sentFirstByte = false;
    let stderrTail = '';

    ff.stderr.on('data', (chunk: Buffer) => {
      if (stderrTail.length < 2048) {
        stderrTail += chunk.toString('utf8');
      }
    });

    ff.stdout.on('data', (chunk: Buffer) => {
      if (!sentFirstByte) {
        sentFirstByte = true;
        res.status(200);
        res.setHeader('Content-Type', 'video/mp4');
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('Content-Disposition', 'inline');
      }
      if (!res.writableEnded) {
        const ok = res.write(chunk);
        if (!ok) {
          ff.stdout.pause();
          res.once('drain', () => {
            if (!ff.killed) ff.stdout.resume();
          });
        }
      }
    });

    ff.on('error', (err) => {
      if (activeTranscodeProcs.get(ticket) === ff) {
        activeTranscodeProcs.delete(ticket);
      }
      console.error('GET /api/drive/transcode/:ticket spawn error:', err);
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
      if (!sentFirstByte && !res.headersSent) {
        if (stderrTail.trim()) {
          console.error(
            'FFmpeg transcode exited before output:',
            code,
            stderrTail.trim()
          );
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
}

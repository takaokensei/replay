import type { Request, Response, NextFunction } from 'express';

/**
 * Defense-in-depth HTTP security headers tailored for REPLAY.
 * Intentionally omits X-Frame-Options / frame-ancestors 'none' so the app
 * continues working inside embedded preview iframes while still locking down
 * unused hardware/sensor permissions and MIME sniffing.
 */
export function securityHeadersMiddleware(
  _req: Request,
  res: Response,
  next: NextFunction
): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=(), payment=(), usb=(), fullscreen=(self)'
  );
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  next();
}

/**
 * Sanitizes and bounds arrays of numeric external IDs (e.g., MAL IDs for batch endpoints)
 * to prevent oversized fan-out requests.
 */
export function sanitizeNumericIdBatch(
  raw: unknown,
  maxItems = 250
): string[] {
  if (!Array.isArray(raw)) return [];
  const cap = Math.max(1, Math.min(1000, Math.floor(maxItems)));
  const seen = new Set<string>();
  const out: string[] = [];

  for (let i = 0; i < raw.length && out.length < cap; i += 1) {
    const val = String(raw[i] ?? '').trim();
    if (!/^\d{1,10}$/.test(val)) continue;
    if (seen.has(val)) continue;
    seen.add(val);
    out.push(val);
  }

  return out;
}

/**
 * Parses a positive integer route parameter safely.
 */
export function parsePositiveIntId(raw: unknown): number | null {
  const str = String(raw ?? '').trim();
  if (!/^\d{1,12}$/.test(str)) return null;
  const num = Number(str);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

/**
 * Narrowing guard for Express JSON bodies so arrays and primitive payloads
 * are rejected cleanly instead of coercing unexpectedly.
 */
export function asPlainObject(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  return raw as Record<string, unknown>;
}

/**
 * Streams an upstream Fetch text response with a strict byte ceiling,
 * cancelling the underlying stream immediately if the payload exceeds `maxBytes`.
 */
export async function readResponseTextWithLimit(
  response: globalThis.Response,
  maxBytes: number
): Promise<string | null> {
  const cap = Math.max(1024, Math.floor(maxBytes));
  const declaredLen = Number(response.headers.get('content-length') || 0);
  if (Number.isFinite(declaredLen) && declaredLen > cap) {
    try {
      await response.body?.cancel();
    } catch {
      // Ignore stream cancellation failures
    }
    return null;
  }

  if (!response.body) {
    const text = await response.text();
    return Buffer.byteLength(text, 'utf8') > cap ? null : text;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > cap) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks, total).toString('utf8');
}

/**
 * Redacts OAuth Bearer tokens and sensitive query parameters from diagnostic
 * log lines (e.g. FFmpeg stderr tails or upstream fetch errors) before logging.
 */
export function redactSensitiveLogText(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/(\/api\/drive\/[\w-]+\/)[^/?#\s"']+/gi, '$1[REDACTED]')
    .replace(/(\/drive\/v\d+\/files\/)[^/?#\s"']+/gi, '$1[REDACTED]')
    .replace(/(Authorization\s*:\s*Bearer\s+)[^\s\r\n"']+/gi, '$1[REDACTED]')
    .replace(/\b(Bearer\s+)[^\s\r\n"']+/gi, '$1[REDACTED]')
    .replace(
      /([?&](?:access_token|token|api_key|key|signature|sig|auth|id|ticket|x-goog-signature|x-goog-credential)=)[^&\s\r\n"']+/gi,
      '$1[REDACTED]'
    );
}

/**
 * Centralized JSON error fallback middleware for Express so malformed JSON payloads
 * or unexpected exceptions never leak stack traces to clients.
 */
export function apiErrorHandler(
  err: unknown,
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (res.headersSent) {
    next(err);
    return;
  }

  const statusErr = err as { status?: number; type?: string } | null;
  if (statusErr?.type === 'entity.parse.failed' || statusErr?.status === 400) {
    res.status(400).json({ error: 'Corpo JSON inválido.' });
    return;
  }
  if (statusErr?.type === 'entity.too.large' || statusErr?.status === 413) {
    res.status(413).json({ error: 'Requisição muito grande.' });
    return;
  }

  // Paths may contain stream tickets and child errors can include OAuth headers.
  console.error('Unhandled API error', { method: req.method, status: 500 });
  res.status(500).json({ error: 'Erro interno inesperado no servidor.' });
}

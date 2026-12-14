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

  console.error(`Unhandled error on ${req.method} ${req.path}:`, err);
  res.status(500).json({ error: 'Erro interno inesperado no servidor.' });
}

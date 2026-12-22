import type { Request, Response, NextFunction } from 'express';

export type ApiRateLimitTier =
  | 'health'
  | 'library'
  | 'metadata'
  | 'media_burst'
  | 'media_strict'
  | 'subtitle_translate'
  | 'import_ai';

export interface RateLimitPolicy {
  tier: ApiRateLimitTier;
  windowMs: number;
  maxRequests: number;
}

export const API_RATE_LIMIT_POLICIES: Record<ApiRateLimitTier, RateLimitPolicy> = {
  health: {
    tier: 'health',
    windowMs: 60_000,
    maxRequests: Number.POSITIVE_INFINITY,
  },
  library: {
    tier: 'library',
    windowMs: 60_000,
    maxRequests: 240,
  },
  metadata: {
    tier: 'metadata',
    windowMs: 60_000,
    maxRequests: 90,
  },
  media_burst: {
    tier: 'media_burst',
    windowMs: 60_000,
    maxRequests: 140,
  },
  media_strict: {
    tier: 'media_strict',
    windowMs: 60_000,
    maxRequests: 72,
  },
  subtitle_translate: {
    tier: 'subtitle_translate',
    windowMs: 60_000,
    maxRequests: 90,
  },
  import_ai: {
    tier: 'import_ai',
    windowMs: 60_000,
    maxRequests: 24,
  },
};

/**
 * Classifies an API route into a rate-limit tier according to upstream/CPU cost.
 */
export function classifyApiRateLimitTier(
  pathname: string,
  method = 'GET'
): ApiRateLimitTier {
  const cleanPath = pathname.split('?')[0].toLowerCase();
  const upperMethod = method.toUpperCase();

  if (upperMethod === 'OPTIONS' || cleanPath === '/health' || cleanPath === '/api/health') {
    return 'health';
  }

  if (
    cleanPath === '/subtitles/translate' ||
    cleanPath === '/api/subtitles/translate'
  ) {
    return 'subtitle_translate';
  }

  if (
    cleanPath.startsWith('/import/') ||
    cleanPath.startsWith('/api/import/') ||
    cleanPath.startsWith('/ai/') ||
    cleanPath.startsWith('/api/ai/') ||
    cleanPath === '/recommendations/query' ||
    cleanPath === '/api/recommendations/query' ||
    cleanPath === '/catalog/resolve-covers' ||
    cleanPath === '/api/catalog/resolve-covers' ||
    cleanPath === '/mal/favorites' ||
    cleanPath === '/api/mal/favorites' ||
    cleanPath === '/auth/mal/sync' ||
    cleanPath === '/api/auth/mal/sync' ||
    cleanPath === '/auth/mal/url' ||
    cleanPath === '/api/auth/mal/url'
  ) {
    return 'import_ai';
  }

  if (
    cleanPath.startsWith('/drive/transcode/') ||
    cleanPath.startsWith('/api/drive/transcode/') ||
    cleanPath === '/drive/stream-ticket' ||
    cleanPath === '/api/drive/stream-ticket' ||
    cleanPath === '/drive/subtitle-autosync' ||
    cleanPath === '/api/drive/subtitle-autosync' ||
    cleanPath.startsWith('/drive/probe/') ||
    cleanPath.startsWith('/api/drive/probe/') ||
    cleanPath.startsWith('/drive/subtitle/') ||
    cleanPath.startsWith('/api/drive/subtitle/')
  ) {
    return 'media_strict';
  }

  if (
    cleanPath.startsWith('/drive/') ||
    cleanPath.startsWith('/api/drive/') ||
    cleanPath.startsWith('/recap/') ||
    cleanPath.startsWith('/api/recap/')
  ) {
    return 'media_burst';
  }

  if (
    cleanPath.startsWith('/games') ||
    cleanPath.startsWith('/api/games') ||
    cleanPath.startsWith('/auth/mal/') ||
    cleanPath.startsWith('/api/auth/mal/')
  ) {
    return 'library';
  }

  return 'metadata';
}

export interface RateLimitDecision {
  allowed: boolean;
  tier: ApiRateLimitTier;
  limit: number;
  remaining: number;
  resetAfterSeconds: number;
}

interface BucketEntry {
  count: number;
  resetAt: number;
}

export interface RateLimiterOptions {
  maxBuckets?: number;
  policies?: Partial<Record<ApiRateLimitTier, RateLimitPolicy>>;
  now?: () => number;
}

/**
 * Bounded-memory fixed-window rate limiter with automatic expired-bucket eviction.
 * Pure stateful evaluator so both Express middleware and node:test suites can run deterministically.
 */
export function createRateLimiterStore(options: RateLimiterOptions = {}) {
  const maxBuckets = Math.max(64, options.maxBuckets ?? 5000);
  const nowFn = options.now ?? (() => Date.now());
  const policies: Record<ApiRateLimitTier, RateLimitPolicy> = {
    ...API_RATE_LIMIT_POLICIES,
  };
  if (options.policies) {
    for (const [tierKey, rawOverride] of Object.entries(options.policies)) {
      if (!rawOverride) continue;
      const tier = tierKey as ApiRateLimitTier;
      const base = API_RATE_LIMIT_POLICIES[tier];
      if (!base) continue;
      const safeWindowMs =
        Number.isFinite(rawOverride.windowMs) && rawOverride.windowMs >= 1000
          ? Math.floor(rawOverride.windowMs)
          : base.windowMs;
      const safeMaxRequests =
        rawOverride.maxRequests === Number.POSITIVE_INFINITY
          ? Number.POSITIVE_INFINITY
          : Number.isFinite(rawOverride.maxRequests)
            ? Math.max(0, Math.floor(rawOverride.maxRequests))
            : base.maxRequests;
      policies[tier] = {
        tier,
        windowMs: safeWindowMs,
        maxRequests: safeMaxRequests,
      };
    }
  }

  const buckets = new Map<string, BucketEntry>();

  const pruneIfNeeded = (now: number) => {
    if (buckets.size < maxBuckets) return;
    for (const [k, entry] of buckets.entries()) {
      if (entry.resetAt <= now) {
        buckets.delete(k);
      }
    }
    while (buckets.size >= maxBuckets) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey === undefined) break;
      buckets.delete(oldestKey);
    }
  };

  const evaluate = (
    clientKey: string,
    pathname: string,
    method = 'GET'
  ): RateLimitDecision => {
    const tier = classifyApiRateLimitTier(pathname, method);
    const policy = policies[tier];

    if (!Number.isFinite(policy.maxRequests)) {
      return {
        allowed: true,
        tier,
        limit: 0,
        remaining: 0,
        resetAfterSeconds: 0,
      };
    }

    if (policy.maxRequests <= 0) {
      return {
        allowed: false,
        tier,
        limit: 0,
        remaining: 0,
        resetAfterSeconds: Math.max(1, Math.ceil(policy.windowMs / 1000)),
      };
    }

    const now = nowFn();
    const bucketKey = `${tier}:${clientKey}`;
    const existing = buckets.get(bucketKey);

    if (!existing || existing.resetAt <= now) {
      pruneIfNeeded(now);
      const resetAt = now + policy.windowMs;
      buckets.set(bucketKey, { count: 1, resetAt });
      return {
        allowed: true,
        tier,
        limit: policy.maxRequests,
        remaining: Math.max(0, policy.maxRequests - 1),
        resetAfterSeconds: Math.max(1, Math.ceil(policy.windowMs / 1000)),
      };
    }

    const resetAfterSeconds = Math.max(
      1,
      Math.ceil((existing.resetAt - now) / 1000)
    );

    if (existing.count >= policy.maxRequests) {
      return {
        allowed: false,
        tier,
        limit: policy.maxRequests,
        remaining: 0,
        resetAfterSeconds,
      };
    }

    existing.count += 1;
    return {
      allowed: true,
      tier,
      limit: policy.maxRequests,
      remaining: Math.max(0, policy.maxRequests - existing.count),
      resetAfterSeconds,
    };
  };

  return {
    evaluate,
    size: () => buckets.size,
    clear: () => buckets.clear(),
  };
}

export function resolveRateLimitClientKey(req: Request): string {
  const ip =
    (typeof req.ip === 'string' && req.ip.trim()) ||
    req.socket?.remoteAddress ||
    'unknown';
  return ip.slice(0, 80);
}

/**
 * Express middleware enforcing tiered API rate limits with standard RateLimit headers.
 */
export function createApiRateLimitMiddleware(options: RateLimiterOptions = {}) {
  const store = createRateLimiterStore(options);

  return (req: Request, res: Response, next: NextFunction): void => {
    const clientKey = resolveRateLimitClientKey(req);
    const decision = store.evaluate(clientKey, req.path, req.method);

    if (decision.limit > 0) {
      res.setHeader('RateLimit-Limit', String(decision.limit));
      res.setHeader('RateLimit-Remaining', String(decision.remaining));
      res.setHeader('RateLimit-Reset', String(decision.resetAfterSeconds));
    }

    if (!decision.allowed) {
      res.setHeader('Retry-After', String(decision.resetAfterSeconds));
      res.status(429).json({
        error:
          'Muitas requisições em sequência. Aguarde alguns segundos e tente novamente.',
        retryAfterSeconds: decision.resetAfterSeconds,
      });
      return;
    }

    next();
  };
}

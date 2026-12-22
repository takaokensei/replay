import type express from 'express';

export type AniSkipSegmentType =
  | 'op'
  | 'ed'
  | 'recap'
  | 'mixed-op'
  | 'mixed-ed';

export interface NormalizedAniSkipSegment {
  skipType: AniSkipSegmentType;
  startSeconds: number;
  endSeconds: number;
  skipId: string;
}

interface SkipTimesCacheEntry {
  source: 'aniskip' | 'none';
  malId: number | null;
  segments: NormalizedAniSkipSegment[];
  expiresAt: number;
}

interface MalLookupCacheEntry {
  malId: number | null;
  expiresAt: number;
}

const VALID_SKIP_TYPES = new Set<AniSkipSegmentType>([
  'op',
  'ed',
  'recap',
  'mixed-op',
  'mixed-ed',
]);

const SKIP_CACHE_HIT_TTL_MS = 6 * 60 * 60 * 1000;
const SKIP_CACHE_MISS_TTL_MS = 45 * 60 * 1000;
const MAL_LOOKUP_TTL_MS = 24 * 60 * 60 * 1000;

function normalizeTitleForMatch(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

async function fetchJsonWithTimeout<T>(
  url: string,
  timeoutMs = 5500
): Promise<{ status: number; data: T | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'REPLAY-Anime-Library/1.0',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      return { status: res.status, data: null };
    }
    const data = (await res.json()) as T;
    return { status: res.status, data };
  } catch {
    return { status: 0, data: null };
  } finally {
    clearTimeout(timer);
  }
}

export function normalizeAniSkipPayload(
  payload: unknown
): NormalizedAniSkipSegment[] {
  if (!payload || typeof payload !== 'object') return [];
  const results = (payload as { results?: unknown }).results;
  if (!Array.isArray(results)) return [];

  const out: NormalizedAniSkipSegment[] = [];
  for (const item of results) {
    if (!item || typeof item !== 'object') continue;
    const rawType = String((item as { skipType?: unknown }).skipType ?? '').trim();
    if (!VALID_SKIP_TYPES.has(rawType as AniSkipSegmentType)) continue;
    const interval = (item as { interval?: { startTime?: unknown; endTime?: unknown } })
      .interval;
    const startSeconds = Number(interval?.startTime);
    const endSeconds = Number(interval?.endTime);
    const spanSeconds = endSeconds - startSeconds;
    const maxSpanSeconds = rawType === 'recap' ? 300 : 210;
    if (
      !Number.isFinite(startSeconds) ||
      !Number.isFinite(endSeconds) ||
      startSeconds < 0 ||
      spanSeconds <= 2 ||
      spanSeconds > maxSpanSeconds
    ) {
      continue;
    }
    const skipId =
      typeof (item as { skipId?: unknown }).skipId === 'string' &&
      (item as { skipId: string }).skipId.trim()
        ? (item as { skipId: string }).skipId.trim()
        : `${rawType}-${Math.round(startSeconds)}`;
    out.push({
      skipType: rawType as AniSkipSegmentType,
      startSeconds: Math.round(startSeconds * 10) / 10,
      endSeconds: Math.round(endSeconds * 10) / 10,
      skipId,
    });
  }

  return out.sort((a, b) => a.startSeconds - b.startSeconds);
}

export function isAniSkipConfirmedStatus(status: number): boolean {
  return (status >= 200 && status < 300) || status === 404;
}

export function shouldCacheAniSkipResult(
  segmentsCount: number,
  upstreamConfirmed: boolean
): boolean {
  return segmentsCount > 0 || upstreamConfirmed;
}

/**
 * Registers crowdsourced anime chapter & intro/outro skip timestamp routes
 * powered by AniSkip v2 (with automatic Jikan MAL ID resolution and
 * episodeLength=0 fallback when local encode durations differ slightly).
 */
export function registerAnimeSkipRoutes(app: express.Express): void {
  const skipCache = new Map<string, SkipTimesCacheEntry>();
  const malLookupCache = new Map<string, MalLookupCacheEntry>();

  async function resolveMalIdByTitle(title: string): Promise<number | null> {
    const normalized = normalizeTitleForMatch(title);
    if (!normalized) return null;

    const cached = malLookupCache.get(normalized);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.malId;
    }

    const scoreCandidate = (titles: Array<string | null | undefined>): number => {
      let score = 0;
      for (const raw of titles) {
        if (typeof raw !== 'string' || !raw.trim()) continue;
        const t = normalizeTitleForMatch(raw);
        if (!t) continue;
        if (t === normalized) {
          score = Math.max(score, 100);
        } else if (t.startsWith(normalized) || normalized.startsWith(t)) {
          score = Math.max(score, 80);
        } else if (t.includes(normalized) || normalized.includes(t)) {
          score = Math.max(score, 60);
        }
      }
      return score;
    };

    let bestId: number | null = null;
    let bestScore = -1;
    let providerRespondedOk = false;

    // Provider 1: Jikan v4 (MyAnimeList mirror)
    const jikanUrl = `https://api.jikan.moe/v4/anime?q=${encodeURIComponent(
      title.trim().slice(0, 120)
    )}&limit=4&sfw=true`;
    const jikanRes = await fetchJsonWithTimeout<{
      data?: Array<{
        mal_id?: number;
        title?: string;
        title_english?: string | null;
        title_synonyms?: string[];
      }>;
    }>(jikanUrl, 4500);

    if (jikanRes.status >= 200 && jikanRes.status < 300) {
      providerRespondedOk = true;
      const candidates = Array.isArray(jikanRes.data?.data)
        ? jikanRes.data.data
        : [];
      for (const cand of candidates) {
        const id = Number(cand?.mal_id);
        if (!Number.isInteger(id) || id <= 0) continue;
        const score = scoreCandidate([
          cand.title,
          cand.title_english,
          ...(Array.isArray(cand.title_synonyms) ? cand.title_synonyms : []),
        ]);
        if (score > bestScore) {
          bestScore = score;
          bestId = id;
        }
      }
      if (bestId === null && candidates[0]?.mal_id) {
        const topId = Number(candidates[0].mal_id);
        if (Number.isInteger(topId) && topId > 0) {
          bestId = topId;
        }
      }
    }

    // Provider 2 fallback: AniList GraphQL (fast, high-availability idMal resolver)
    if (bestId === null) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      try {
        const res = await fetch('https://graphql.anilist.co', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            query:
              'query($s:String){Page(perPage:4){media(search:$s,type:ANIME){idMal title{romaji english} synonyms}}}',
            variables: { s: title.trim().slice(0, 120) },
          }),
          signal: controller.signal,
        });
        if (res.ok) {
          providerRespondedOk = true;
          const json = (await res.json()) as {
            data?: {
              Page?: {
                media?: Array<{
                  idMal?: number | null;
                  title?: { romaji?: string | null; english?: string | null };
                  synonyms?: string[];
                }>;
              };
            };
          };
          const mediaList = Array.isArray(json?.data?.Page?.media)
            ? json.data.Page.media
            : [];
          for (const item of mediaList) {
            const id = Number(item?.idMal);
            if (!Number.isInteger(id) || id <= 0) continue;
            const score = scoreCandidate([
              item.title?.romaji,
              item.title?.english,
              ...(Array.isArray(item.synonyms) ? item.synonyms : []),
            ]);
            if (score > bestScore) {
              bestScore = score;
              bestId = id;
            }
          }
          if (bestId === null) {
            const firstValid = mediaList.find(
              (m) => Number.isInteger(Number(m?.idMal)) && Number(m?.idMal) > 0
            );
            if (firstValid?.idMal) bestId = Number(firstValid.idMal);
          }
        }
      } catch {
        // Ignore transient network failures
      } finally {
        clearTimeout(timer);
      }
    }

    // Only cache confirmed hits (24h) or clean provider misses (10m); never lock in 5xx outages.
    if (bestId !== null || providerRespondedOk) {
      if (malLookupCache.size >= 400) {
        const oldest = malLookupCache.keys().next().value;
        if (oldest) malLookupCache.delete(oldest);
      }
      malLookupCache.set(normalized, {
        malId: bestId,
        expiresAt:
          Date.now() + (bestId !== null ? MAL_LOOKUP_TTL_MS : 10 * 60 * 1000),
      });
    }

    return bestId;
  }

  async function queryAniSkip(
    malId: number,
    episode: number,
    episodeLength: number
  ): Promise<{ segments: NormalizedAniSkipSegment[]; confirmed: boolean }> {
    const queryTypes =
      'types=op&types=ed&types=recap&types=mixed-op&types=mixed-ed';
    const buildUrl = (len: number) =>
      `https://api.aniskip.com/v2/skip-times/${malId}/${episode}?${queryTypes}&episodeLength=${len}`;

    const primaryLen =
      Number.isFinite(episodeLength) && episodeLength >= 60
        ? Math.round(episodeLength)
        : 0;

    const first = await fetchJsonWithTimeout<unknown>(buildUrl(primaryLen), 5500);
    const firstSegments = normalizeAniSkipPayload(first.data);
    if (firstSegments.length > 0) {
      return { segments: firstSegments, confirmed: true };
    }
    let confirmed = isAniSkipConfirmedStatus(first.status);

    // Critical AniSkip fallback: retry with episodeLength=0 when exact duration
    // differs from crowdsourced encode lengths (common on BD/Web/Fansub rips).
    if (primaryLen > 0) {
      const fallback = await fetchJsonWithTimeout<unknown>(buildUrl(0), 5500);
      const fallbackSegments = normalizeAniSkipPayload(fallback.data);
      if (fallbackSegments.length > 0) {
        return { segments: fallbackSegments, confirmed: true };
      }
      confirmed = isAniSkipConfirmedStatus(fallback.status);
    }

    return { segments: [], confirmed };
  }

  app.get('/api/anime/skip-times', async (req, res) => {
    const rawEpisode = Number.parseInt(String(req.query.episode ?? ''), 10);
    if (!Number.isInteger(rawEpisode) || rawEpisode < 1 || rawEpisode > 5000) {
      res.status(400).json({ error: 'Invalid episode number.' });
      return;
    }

    const rawMalId = Number.parseInt(String(req.query.malId ?? ''), 10);
    const parsedMalId =
      Number.isInteger(rawMalId) && rawMalId > 0 && rawMalId < 10_000_000
        ? rawMalId
        : null;
    const rawTitle =
      typeof req.query.title === 'string' ? req.query.title.trim().slice(0, 180) : '';
    const rawDuration = Number(req.query.duration ?? 0);
    const duration =
      Number.isFinite(rawDuration) && rawDuration >= 0 && rawDuration <= 43_200
        ? rawDuration
        : 0;

    let resolvedMalId = parsedMalId;
    if (!resolvedMalId && rawTitle) {
      resolvedMalId = await resolveMalIdByTitle(rawTitle);
    }

    if (!resolvedMalId) {
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.json({ source: 'none', malId: null, segments: [] });
      return;
    }

    const cacheKey = `${resolvedMalId}:${rawEpisode}`;
    const cached = skipCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.setHeader('Cache-Control', 'private, max-age=600');
      res.json({
        source: cached.source,
        malId: cached.malId,
        segments: cached.segments,
      });
      return;
    }

    const { segments, confirmed } = await queryAniSkip(
      resolvedMalId,
      rawEpisode,
      duration
    );
    const source: 'aniskip' | 'none' = segments.length > 0 ? 'aniskip' : 'none';

    if (shouldCacheAniSkipResult(segments.length, confirmed)) {
      const entry: SkipTimesCacheEntry = {
        source,
        malId: resolvedMalId,
        segments,
        expiresAt:
          Date.now() +
          (segments.length > 0 ? SKIP_CACHE_HIT_TTL_MS : SKIP_CACHE_MISS_TTL_MS),
      };

      if (skipCache.size >= 800) {
        const oldest = skipCache.keys().next().value;
        if (oldest) skipCache.delete(oldest);
      }
      skipCache.set(cacheKey, entry);
      res.setHeader('Cache-Control', 'private, max-age=600');
    } else {
      // Transient upstream timeout/429/5xx: never poison server or browser caches.
      res.setHeader('Cache-Control', 'no-store');
    }

    res.json({
      source,
      malId: resolvedMalId,
      segments,
    });
  });

  interface CachedEpisodeListEntry {
    malId: number;
    episodes: Array<{
      number: number;
      title: string;
      titleJapanese: string | null;
      aired: string | null;
      filler: boolean;
      recap: boolean;
    }>;
    expiresAt: number;
  }

  const episodeListCache = new Map<number, CachedEpisodeListEntry>();
  const EPISODE_LIST_TTL_MS = 12 * 60 * 60 * 1000;

  app.get('/api/anime/episodes', async (req, res) => {
    const rawMalId = Number.parseInt(String(req.query.malId ?? ''), 10);
    const parsedMalId =
      Number.isInteger(rawMalId) && rawMalId > 0 && rawMalId < 10_000_000
        ? rawMalId
        : null;
    const rawTitle =
      typeof req.query.title === 'string'
        ? req.query.title.trim().slice(0, 180)
        : '';

    let resolvedMalId = parsedMalId;
    if (!resolvedMalId && rawTitle) {
      resolvedMalId = await resolveMalIdByTitle(rawTitle);
    }

    if (!resolvedMalId) {
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.json({ malId: null, episodes: [] });
      return;
    }

    const cached = episodeListCache.get(resolvedMalId);
    if (cached && cached.expiresAt > Date.now()) {
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.json({ malId: cached.malId, episodes: cached.episodes });
      return;
    }

    const episodeMap = new Map<number, CachedEpisodeListEntry['episodes'][number]>();
    let providerOk = false;

    // Provider 1: AniZip (fast AniDB + TVDB + MAL mapping mirror, reliable when Jikan is down)
    const aniZipRes = await fetchJsonWithTimeout<{
      episodes?: Record<
        string,
        {
          seasonNumber?: number;
          episodeNumber?: number;
          episode?: string;
          title?: Record<string, string | null | undefined>;
          airDate?: string | null;
          airdate?: string | null;
        }
      >;
    }>(`https://api.ani.zip/mappings?mal_id=${resolvedMalId}`, 5000);

    if (aniZipRes.status >= 200 && aniZipRes.status < 300 && aniZipRes.data?.episodes) {
      providerOk = true;
      for (const [key, ep] of Object.entries(aniZipRes.data.episodes)) {
        if (!ep || typeof ep !== 'object') continue;
        // Skip Season 0 specials/recaps/OP-ED entries unless key is purely numeric
        const isNumericKey = /^\d+$/.test(key);
        const seasonNum =
          typeof ep.seasonNumber === 'number' ? ep.seasonNumber : null;
        if (!isNumericKey && (seasonNum === null || seasonNum < 1)) {
          continue;
        }
        const num = isNumericKey
          ? Number.parseInt(key, 10)
          : Number(ep.episodeNumber);
        if (!Number.isInteger(num) || num <= 0 || num > 5000) continue;
        if (episodeMap.has(num)) continue;

        const titleObj = ep.title ?? {};
        const title = String(
          titleObj.en ?? titleObj['x-jat'] ?? titleObj['pt-BR'] ?? titleObj.ja ?? ''
        ).trim();
        if (!title) continue;

        episodeMap.set(num, {
          number: num,
          title,
          titleJapanese:
            typeof titleObj.ja === 'string' && titleObj.ja.trim()
              ? titleObj.ja.trim()
              : null,
          aired:
            typeof ep.airDate === 'string'
              ? ep.airDate
              : typeof ep.airdate === 'string'
                ? ep.airdate
                : null,
          filler: false,
          recap: false,
        });
      }
    }

    // Provider 2: Jikan v4 (MyAnimeList mirror — fills gaps or serves when AniZip misses)
    if (episodeMap.size === 0) {
      for (let page = 1; page <= 2; page += 1) {
        const url = `https://api.jikan.moe/v4/anime/${resolvedMalId}/episodes?page=${page}`;
        const result = await fetchJsonWithTimeout<{
          data?: Array<{
            mal_id?: number;
            title?: string;
            title_japanese?: string | null;
            aired?: string | null;
            filler?: boolean;
            recap?: boolean;
          }>;
          pagination?: { has_next_page?: boolean };
        }>(url, 4500);

        if (result.status < 200 || result.status >= 300 || !result.data) break;
        providerOk = true;
        const rows = Array.isArray(result.data.data) ? result.data.data : [];
        for (const row of rows) {
          const num = Number(row?.mal_id);
          const title = typeof row?.title === 'string' ? row.title.trim() : '';
          if (!Number.isInteger(num) || num <= 0 || !title || episodeMap.has(num)) {
            continue;
          }
          episodeMap.set(num, {
            number: num,
            title,
            titleJapanese:
              typeof row?.title_japanese === 'string' && row.title_japanese.trim()
                ? row.title_japanese.trim()
                : null,
            aired: typeof row?.aired === 'string' ? row.aired : null,
            filler: Boolean(row?.filler),
            recap: Boolean(row?.recap),
          });
        }
        if (!result.data.pagination?.has_next_page) break;
      }
    }

    // Provider 3: AniList GraphQL streamingEpisodes fallback
    if (episodeMap.size === 0) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      try {
        const aniRes = await fetch('https://graphql.anilist.co', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            query:
              'query($idMal:Int){Media(idMal:$idMal,type:ANIME){streamingEpisodes{title}}}',
            variables: { idMal: resolvedMalId },
          }),
          signal: controller.signal,
        });
        if (aniRes.ok) {
          providerOk = true;
          const json = (await aniRes.json()) as {
            data?: {
              Media?: {
                streamingEpisodes?: Array<{ title?: string | null }>;
              };
            };
          };
          const list = Array.isArray(json?.data?.Media?.streamingEpisodes)
            ? json.data.Media.streamingEpisodes
            : [];
          for (const item of list) {
            const raw = typeof item?.title === 'string' ? item.title.trim() : '';
            const match = raw.match(/^(?:Episode|Ep\.?)\s*(\d+)\s*[-–—:]\s*(.+)$/i);
            if (!match) continue;
            const num = Number.parseInt(match[1], 10);
            const cleanTitle = match[2].replace(/\s{2,}/g, ' ').trim();
            if (!Number.isInteger(num) || num <= 0 || !cleanTitle || episodeMap.has(num)) {
              continue;
            }
            episodeMap.set(num, {
              number: num,
              title: cleanTitle,
              titleJapanese: null,
              aired: null,
              filler: false,
              recap: false,
            });
          }
        }
      } catch {
        // Ignore transient fallback errors
      } finally {
        clearTimeout(timer);
      }
    }

    const episodes = Array.from(episodeMap.values()).sort(
      (a, b) => a.number - b.number
    );

    if (episodes.length > 0 || providerOk) {
      if (episodeListCache.size >= 300) {
        const oldestKey = episodeListCache.keys().next().value;
        if (oldestKey !== undefined) episodeListCache.delete(oldestKey);
      }
      episodeListCache.set(resolvedMalId, {
        malId: resolvedMalId,
        episodes,
        expiresAt:
          Date.now() + (episodes.length > 0 ? EPISODE_LIST_TTL_MS : 10 * 60 * 1000),
      });
    }

    res.setHeader('Cache-Control', 'private, max-age=1800');
    res.json({ malId: resolvedMalId, episodes });
  });
}

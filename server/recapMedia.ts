import type { Express, Request, Response } from 'express';
import type {
  RecapStoryMediaAsset,
  RecapStoryThemeTrack,
} from '../src/lib/recap-story.ts';

const ANILIST_GRAPHQL_URL = 'https://graphql.anilist.co';
const CACHE_TTL_MS = 30 * 60 * 1000;

const ALLOWED_MEDIA_HOSTS = new Set<string>([
  'cdn.myanimelist.net',
  's4.anilist.co',
  'audio-ssl.itunes.apple.com',
  'is1-ssl.mzstatic.com',
  'is2-ssl.mzstatic.com',
  'is3-ssl.mzstatic.com',
  'is4-ssl.mzstatic.com',
  'is5-ssl.mzstatic.com',
  'media.kitsu.app',
  'media.kitsu.io',
  'shared.fastly.steamstatic.com',
  'cdn.akamai.steamstatic.com',
  'store-images.s-microsoft.com',
  'images.gog-statics.com',
  'm.media-amazon.com',
]);

const MAX_MEDIA_ASSET_CACHE_ENTRIES = 500;

const mediaAssetCache = new Map<
  string,
  { expiresAt: number; asset: Omit<RecapStoryMediaAsset, 'itemId'> }
>();

const SAFE_MEDIA_CONTENT_TYPES = new Set<string>([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'audio/mpeg',
  'audio/mp4',
  'audio/x-m4a',
  'audio/aac',
  'audio/ogg',
  'audio/webm',
  'audio/wav',
  'video/mp4',
  'application/octet-stream',
]);

export function isAllowedRecapMediaContentType(rawHeader: string | null | undefined): string | null {
  if (!rawHeader) return 'application/octet-stream';
  const normalized = rawHeader.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!normalized) return 'application/octet-stream';
  // Explicitly reject active web documents (HTML, SVG, XML, scripts) to prevent same-origin XSS
  if (
    normalized.includes('html') ||
    normalized.includes('svg') ||
    normalized.includes('xml') ||
    normalized.includes('javascript') ||
    normalized.includes('ecmascript')
  ) {
    return null;
  }
  if (SAFE_MEDIA_CONTENT_TYPES.has(normalized)) {
    return normalized;
  }
  if (normalized.startsWith('audio/')) {
    return normalized;
  }
  return null;
}

export function isAllowedRecapMediaUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    if (ALLOWED_MEDIA_HOSTS.has(host)) return parsed;
    // Allow Deezer official 30s audio preview CDNs (e.g. cdnt-preview.dzcdn.net, cdns-preview-a.dzcdn.net)
    if (/^cdn[a-z0-9-]*-preview[a-z0-9-]*\.dzcdn\.net$/i.test(host)) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export const MAX_RECAP_MEDIA_BYTES = 12 * 1024 * 1024;

export async function readResponseBufferWithLimit(
  response: globalThis.Response,
  maxBytes: number
): Promise<{ ok: true; buffer: Buffer } | { ok: false; reason: 'too-large' }> {
  const declaredLen = Number(response.headers.get('content-length') || 0);
  if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
    try {
      await response.body?.cancel();
    } catch {
      // Ignore cancel errors
    }
    return { ok: false, reason: 'too-large' };
  }

  if (!response.body) {
    const ab = await response.arrayBuffer();
    if (ab.byteLength > maxBytes) {
      return { ok: false, reason: 'too-large' };
    }
    return { ok: true, buffer: Buffer.from(ab) };
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        return { ok: false, reason: 'too-large' };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return { ok: true, buffer: Buffer.concat(chunks, totalBytes) };
}

export function resolveValidatedRedirectUrl(currentUrl: URL, locationHeader: string | null): URL | null {
  if (!locationHeader) return null;
  try {
    const resolved = new URL(locationHeader, currentUrl);
    return isAllowedRecapMediaUrl(resolved.toString());
  } catch {
    return null;
  }
}

export interface ParsedMalTheme {
  title: string;
  japaneseTitle: string | null;
  artist: string;
  japaneseArtist: string | null;
  searchQuery: string;
  rawText: string;
}

function extractParenthetical(raw: string): string | null {
  const match = /\(([^()]{1,80})\)/.exec(raw);
  const val = match?.[1]?.trim();
  if (!val) return null;
  // Ignore episode/season tags mistakenly captured
  if (/^(?:eps?|episodes?|tv\s*size|movie|ova|special)/i.test(val)) return null;
  return val;
}

/**
 * Parses official MyAnimeList v2 theme strings such as:
 *   '#1: "Yuusha (勇者)" by YOASOBI (eps 1-16)'
 *   '"Anytime Anywhere" by milet (eps 1-14, 16-28)'
 *   '#2: "Haru (晴る)" by Yorushika (ヨルシカ) (eps 17-28)'
 */
export function parseMalThemeText(rawText: string): ParsedMalTheme | null {
  const cleaned = rawText.replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;

  const withoutPrefix = cleaned.replace(/^#?[A-Za-z]?\d+\s*:\s*/i, '').trim();
  const withoutEps = withoutPrefix
    .replace(/\(\s*(?:eps?|episodes?|special\s+broadcast|ova|movie)[^)]*\)\s*$/i, '')
    .trim();

  let title = '';
  let artist = '';

  const quotedMatch = /^"([^"]+)"\s+by\s+(.+)$/i.exec(withoutEps);
  if (quotedMatch) {
    title = quotedMatch[1].trim();
    artist = quotedMatch[2].trim();
  } else {
    const bySplit = /^(.+?)\s+by\s+(.+)$/i.exec(withoutEps);
    if (bySplit) {
      title = bySplit[1].replace(/^"|"$/g, '').trim();
      artist = bySplit[2].trim();
    } else {
      title = withoutEps.replace(/^"|"$/g, '').trim();
    }
  }

  const japaneseTitle = extractParenthetical(title);
  const japaneseArtist = extractParenthetical(artist);

  // Strip parenthesized kanji/alternate readings for crisp display & romaji search
  const displayTitle =
    title.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim() || title;
  const displayArtist =
    artist
      .replace(/\s*\([^)]*\)\s*/g, ' ')
      .replace(/\s*\[[^\]]*\]\s*/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || artist;

  if (!displayTitle) return null;

  const searchQuery = [displayTitle, displayArtist].filter(Boolean).join(' ').slice(0, 110);
  return {
    title: displayTitle,
    japaneseTitle,
    artist: displayArtist,
    japaneseArtist,
    searchQuery,
    rawText: cleaned,
  };
}

interface AniListBannerResult {
  malId: number | null;
  bannerUrl: string | null;
  coverUrl: string | null;
}

async function fetchAniListMediaVisuals(params: {
  malId: number | null;
  title: string;
}): Promise<AniListBannerResult> {
  const query = params.malId
    ? `query($idMal: Int) {
        Media(idMal: $idMal, type: ANIME) {
          idMal
          bannerImage
          coverImage { extraLarge large }
        }
      }`
    : `query($search: String) {
        Media(search: $search, type: ANIME, sort: [SEARCH_MATCH, POPULARITY_DESC]) {
          idMal
          bannerImage
          coverImage { extraLarge large }
        }
      }`;

  try {
    const res = await fetch(ANILIST_GRAPHQL_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        query,
        variables: params.malId ? { idMal: params.malId } : { search: params.title },
      }),
      signal: AbortSignal.timeout(5500),
    });
    if (!res.ok) return { malId: params.malId, bannerUrl: null, coverUrl: null };
    const json = (await res.json()) as {
      data?: {
        Media?: {
          idMal?: number | null;
          bannerImage?: string | null;
          coverImage?: { extraLarge?: string | null; large?: string | null } | null;
        } | null;
      };
    };
    const media = json.data?.Media;
    return {
      malId:
        params.malId ??
        (typeof media?.idMal === 'number' && media.idMal > 0 ? media.idMal : null),
      bannerUrl: media?.bannerImage ?? null,
      coverUrl: media?.coverImage?.extraLarge ?? media?.coverImage?.large ?? null,
    };
  } catch {
    return { malId: params.malId, bannerUrl: null, coverUrl: null };
  }
}

async function fetchMalThemesAndPictures(
  malId: number,
  malClientId: string
): Promise<{
  openingsRaw: string[];
  endingsRaw: string[];
  stills: string[];
  coverUrl: string | null;
}> {
  if (!malClientId || !malId) {
    return { openingsRaw: [], endingsRaw: [], stills: [], coverUrl: null };
  }
  try {
    const res = await fetch(
      `https://api.myanimelist.net/v2/anime/${malId}?fields=opening_themes,ending_themes,pictures,main_picture`,
      {
        headers: {
          'X-MAL-CLIENT-ID': malClientId,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(5500),
      }
    );
    if (!res.ok) {
      return { openingsRaw: [], endingsRaw: [], stills: [], coverUrl: null };
    }
    const json = (await res.json()) as {
      main_picture?: { large?: string; medium?: string };
      opening_themes?: Array<{ text?: string }>;
      ending_themes?: Array<{ text?: string }>;
      pictures?: Array<{ large?: string; medium?: string }>;
    };
    const openingsRaw = (json.opening_themes ?? [])
      .map((t) => (typeof t.text === 'string' ? t.text.trim() : ''))
      .filter(Boolean)
      .slice(0, 3);
    const endingsRaw = (json.ending_themes ?? [])
      .map((t) => (typeof t.text === 'string' ? t.text.trim() : ''))
      .filter(Boolean)
      .slice(0, 3);
    const stills = (json.pictures ?? [])
      .map((p) => p.large || p.medium || null)
      .filter((u): u is string => typeof u === 'string' && u.startsWith('https://'))
      .slice(0, 4);
    const coverUrl = json.main_picture?.large || json.main_picture?.medium || null;
    return { openingsRaw, endingsRaw, stills, coverUrl };
  } catch {
    return { openingsRaw: [], endingsRaw: [], stills: [], coverUrl: null };
  }
}

async function queryItunesTrack(
  term: string,
  parsed: ParsedMalTheme,
  country?: 'US' | 'JP'
): Promise<{ previewUrl: string; artworkUrl: string | null; appleMusicUrl: string | null } | null> {
  if (!term.trim()) return null;
  try {
    const url = new URL('https://itunes.apple.com/search');
    url.searchParams.set('term', term.trim().slice(0, 110));
    url.searchParams.set('media', 'music');
    url.searchParams.set('entity', 'song');
    url.searchParams.set('limit', '6');
    if (country) url.searchParams.set('country', country);

    const res = await fetch(url.toString(), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4800),
    });
    if (!res.ok) return null;

    const json = (await res.json()) as {
      results?: Array<{
        trackName?: string;
        artistName?: string;
        previewUrl?: string;
        artworkUrl100?: string;
        trackViewUrl?: string;
      }>;
    };

    const results = (json.results ?? []).filter(
      (r) => typeof r.previewUrl === 'string' && Boolean(isAllowedRecapMediaUrl(r.previewUrl))
    );
    if (results.length === 0) return null;

    const targetTitleLower = parsed.title.toLowerCase();
    const targetJpTitle = parsed.japaneseTitle?.toLowerCase() ?? '';
    const targetArtistLower = parsed.artist.toLowerCase();
    const targetJpArtist = parsed.japaneseArtist?.toLowerCase() ?? '';

    const best =
      results.find((r) => {
        const tn = r.trackName?.toLowerCase() ?? '';
        const an = r.artistName?.toLowerCase() ?? '';
        const titleHit =
          (targetTitleLower.length >= 2 && tn.includes(targetTitleLower)) ||
          (targetJpTitle.length >= 1 && tn.includes(targetJpTitle));
        const artistHit =
          (targetArtistLower.length >= 2 && an.includes(targetArtistLower)) ||
          (targetJpArtist.length >= 1 && an.includes(targetJpArtist));
        return titleHit && artistHit;
      }) ??
      results.find((r) => {
        const tn = r.trackName?.toLowerCase() ?? '';
        const an = r.artistName?.toLowerCase() ?? '';
        return (
          (targetTitleLower.length >= 3 && tn.includes(targetTitleLower)) ||
          (targetJpTitle.length >= 2 && tn.includes(targetJpTitle)) ||
          (targetArtistLower.length >= 3 && an.includes(targetArtistLower))
        );
      }) ??
      results[0];

    if (!best?.previewUrl) return null;
    return {
      previewUrl: best.previewUrl,
      artworkUrl: best.artworkUrl100 ?? null,
      appleMusicUrl: best.trackViewUrl ?? null,
    };
  } catch {
    return null;
  }
}

async function queryDeezerTrack(
  term: string,
  parsed: ParsedMalTheme
): Promise<{ previewUrl: string; artworkUrl: string | null } | null> {
  if (!term.trim()) return null;
  try {
    const url = new URL('https://api.deezer.com/search');
    url.searchParams.set('q', term.trim().slice(0, 110));
    url.searchParams.set('limit', '6');

    const res = await fetch(url.toString(), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4800),
    });
    if (!res.ok) return null;

    const json = (await res.json()) as {
      data?: Array<{
        title?: string;
        artist?: { name?: string };
        album?: { cover_medium?: string };
        preview?: string;
      }>;
    };

    const candidates = (json.data ?? []).filter(
      (d) => typeof d.preview === 'string' && Boolean(isAllowedRecapMediaUrl(d.preview))
    );
    if (candidates.length === 0) return null;

    const targetTitleLower = parsed.title.toLowerCase();
    const targetJpTitle = parsed.japaneseTitle?.toLowerCase() ?? '';
    const targetArtistLower = parsed.artist.toLowerCase();

    const best =
      candidates.find((c) => {
        const tn = c.title?.toLowerCase() ?? '';
        const an = c.artist?.name?.toLowerCase() ?? '';
        return (
          ((targetTitleLower.length >= 2 && tn.includes(targetTitleLower)) ||
            (targetJpTitle.length >= 1 && tn.includes(targetJpTitle))) &&
          (targetArtistLower.length < 2 || an.includes(targetArtistLower))
        );
      }) ??
      candidates.find((c) => {
        const tn = c.title?.toLowerCase() ?? '';
        const an = c.artist?.name?.toLowerCase() ?? '';
        return (
          (targetTitleLower.length >= 3 && tn.includes(targetTitleLower)) ||
          (targetArtistLower.length >= 3 && an.includes(targetArtistLower))
        );
      }) ??
      candidates[0];

    if (!best?.preview) return null;
    return {
      previewUrl: best.preview,
      artworkUrl: best.album?.cover_medium ?? null,
    };
  } catch {
    return null;
  }
}

/**
 * Multi-source audio preview resolver:
 * 1. iTunes US (romaji title + artist)
 * 2. iTunes JP (kanji/Japanese title + artist — catches JP-exclusive releases)
 * 3. Deezer Public Search (30s MP3 previews — catches J-Pop/K-Pop/OST tracks iTunes lacks)
 */
async function resolveAudioPreviewForTheme(
  type: 'OP' | 'ED',
  parsed: ParsedMalTheme
): Promise<RecapStoryThemeTrack> {
  const baseTrack: RecapStoryThemeTrack = {
    type,
    title: parsed.title,
    artist: parsed.artist,
    rawText: parsed.rawText,
    previewUrl: null,
    artworkUrl: null,
    appleMusicUrl: null,
  };

  // 1. iTunes US
  const itunesUs = await queryItunesTrack(parsed.searchQuery, parsed, 'US');
  if (itunesUs) {
    return { ...baseTrack, ...itunesUs };
  }

  // 2. iTunes JP (prefer Japanese Kanji title/artist if available, else romaji)
  const jpTerm = [
    parsed.japaneseTitle || parsed.title,
    parsed.japaneseArtist || parsed.artist,
  ]
    .filter(Boolean)
    .join(' ');
  const itunesJp = await queryItunesTrack(jpTerm, parsed, 'JP');
  if (itunesJp) {
    return { ...baseTrack, ...itunesJp };
  }

  // 3. Deezer fallback (romaji query, then Japanese/title-only query)
  const deezerPrimary = await queryDeezerTrack(parsed.searchQuery, parsed);
  if (deezerPrimary) {
    return {
      ...baseTrack,
      previewUrl: deezerPrimary.previewUrl,
      artworkUrl: deezerPrimary.artworkUrl,
    };
  }

  const altTerm = parsed.japaneseTitle
    ? [parsed.japaneseTitle, parsed.artist].filter(Boolean).join(' ')
    : parsed.title;
  if (altTerm && altTerm !== parsed.searchQuery) {
    const deezerAlt = await queryDeezerTrack(altTerm, parsed);
    if (deezerAlt) {
      return {
        ...baseTrack,
        previewUrl: deezerAlt.previewUrl,
        artworkUrl: deezerAlt.artworkUrl,
      };
    }
  }

  return baseTrack;
}

async function resolveBestThemeFromCandidates(
  type: 'OP' | 'ED',
  rawThemes: string[]
): Promise<RecapStoryThemeTrack | null> {
  let firstMetadataFallback: RecapStoryThemeTrack | null = null;
  for (const raw of rawThemes) {
    const parsed = parseMalThemeText(raw);
    if (!parsed) continue;
    const resolved = await resolveAudioPreviewForTheme(type, parsed);
    if (!firstMetadataFallback) firstMetadataFallback = resolved;
    if (resolved.previewUrl) {
      return resolved;
    }
  }
  return firstMetadataFallback;
}

async function enrichSingleRecapItem(
  item: {
    itemId: number;
    malId?: number | null;
    title: string;
    mediaType?: 'anime' | 'game';
    coverUrl?: string | null;
  },
  malClientId: string
): Promise<RecapStoryMediaAsset> {
  if (item.mediaType === 'game') {
    return {
      itemId: item.itemId,
      malId: null,
      bannerUrl: null,
      coverUrl: item.coverUrl ?? null,
      stills: item.coverUrl ? [item.coverUrl] : [],
      opening: null,
      ending: null,
    };
  }

  const cacheKey = item.malId
    ? `mal:${item.malId}`
    : `title:${item.title.trim().toLowerCase()}`;
  const cached = mediaAssetCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { itemId: item.itemId, ...cached.asset };
  }

  const anilist = await fetchAniListMediaVisuals({
    malId: item.malId ?? null,
    title: item.title,
  });
  const resolvedMalId = item.malId ?? anilist.malId;

  const malData = resolvedMalId
    ? await fetchMalThemesAndPictures(resolvedMalId, malClientId)
    : { openingsRaw: [], endingsRaw: [], stills: [], coverUrl: null };

  const [opening, ending] = await Promise.all([
    resolveBestThemeFromCandidates('OP', malData.openingsRaw),
    resolveBestThemeFromCandidates('ED', malData.endingsRaw),
  ]);

  const assetWithoutId: Omit<RecapStoryMediaAsset, 'itemId'> = {
    malId: resolvedMalId,
    bannerUrl: anilist.bannerUrl,
    coverUrl: anilist.coverUrl || malData.coverUrl || item.coverUrl || null,
    stills: malData.stills,
    opening,
    ending,
  };

  // Only cache entries that resolved cleanly (or shorter TTL if audio missed)
  const ttl = opening?.previewUrl || ending?.previewUrl ? CACHE_TTL_MS : 5 * 60 * 1000;
  if (mediaAssetCache.size >= MAX_MEDIA_ASSET_CACHE_ENTRIES) {
    const now = Date.now();
    for (const [k, v] of mediaAssetCache.entries()) {
      if (v.expiresAt <= now) mediaAssetCache.delete(k);
    }
    while (mediaAssetCache.size >= MAX_MEDIA_ASSET_CACHE_ENTRIES) {
      const oldestKey = mediaAssetCache.keys().next().value;
      if (!oldestKey) break;
      mediaAssetCache.delete(oldestKey);
    }
  }
  mediaAssetCache.set(cacheKey, {
    expiresAt: Date.now() + ttl,
    asset: assetWithoutId,
  });

  return {
    itemId: item.itemId,
    ...assetWithoutId,
  };
}

export function registerRecapMediaRoutes(app: Express): void {
  app.post('/api/recap/story-media', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        items?: Array<{
          itemId?: number;
          malId?: number | null;
          title?: string;
          mediaType?: 'anime' | 'game';
          coverUrl?: string | null;
        }>;
      };

      const rawItems = Array.isArray(body.items) ? body.items : [];
      const sanitized = rawItems
        .filter(
          (i): i is {
            itemId: number;
            malId?: number | null;
            title: string;
            mediaType?: 'anime' | 'game';
            coverUrl?: string | null;
          } =>
            typeof i?.itemId === 'number' &&
            Number.isInteger(i.itemId) &&
            typeof i?.title === 'string' &&
            i.title.trim().length > 0
        )
        .slice(0, 30);

      if (sanitized.length === 0) {
        res.json({ assets: {} });
        return;
      }

      const malClientId = (process.env['MAL_CLIENT_ID'] || '').trim();
      const results: RecapStoryMediaAsset[] = [];
      const CHUNK_SIZE = 5;
      for (let i = 0; i < sanitized.length; i += CHUNK_SIZE) {
        const chunk = sanitized.slice(i, i + CHUNK_SIZE);
        const batch = await Promise.all(
          chunk.map((item) => enrichSingleRecapItem(item, malClientId))
        );
        results.push(...batch);
      }

      const assets: Record<number, RecapStoryMediaAsset> = {};
      for (const asset of results) {
        assets[asset.itemId] = asset;
      }

      res.json({ assets });
    } catch (error) {
      console.error('POST /api/recap/story-media error:', error);
      res.status(500).json({ error: 'Could not enrich recap media right now.' });
    }
  });

  app.get('/api/recap/media-proxy', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const parsed = isAllowedRecapMediaUrl(rawUrl);
    if (!parsed) {
      res.status(400).json({ error: 'Unsupported media URL' });
      return;
    }

    try {
      let currentUrl = parsed;
      let upstream: globalThis.Response | null = null;

      // Strictly re-validate every redirect hop against the HTTPS CDN allowlist (blocks SSRF via 3xx)
      for (let hop = 0; hop <= 2; hop++) {
        upstream = await fetch(currentUrl.toString(), {
          headers: {
            Accept: 'image/*, audio/*, video/mp4;q=0.9',
          },
          redirect: 'manual',
          signal: AbortSignal.timeout(10000),
        });

        if (upstream.status >= 300 && upstream.status < 400) {
          const nextUrl = resolveValidatedRedirectUrl(
            currentUrl,
            upstream.headers.get('location')
          );
          if (!nextUrl || hop === 2) {
            res.status(400).json({ error: 'Blocked redirect destination' });
            return;
          }
          currentUrl = nextUrl;
          continue;
        }
        break;
      }

      if (!upstream || !upstream.ok) {
        res.status(upstream?.status === 404 ? 404 : 502).end();
        return;
      }

      const safeContentType = isAllowedRecapMediaContentType(
        upstream.headers.get('content-type')
      );
      if (!safeContentType) {
        res.status(415).json({ error: 'Unsupported media content type' });
        return;
      }

      const mediaRead = await readResponseBufferWithLimit(
        upstream,
        MAX_RECAP_MEDIA_BYTES
      );
      if (!mediaRead.ok) {
        res.status(413).json({ error: 'Media payload too large' });
        return;
      }

      res.setHeader('Content-Type', safeContentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.status(200).send(mediaRead.buffer);
    } catch {
      res.status(502).end();
    }
  });
}

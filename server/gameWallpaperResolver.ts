import { buildSteamHeroUrl } from '../src/lib/games-logic.ts';
import {
  assessWallpaperQuality,
  type MediaWallpaperSource,
} from '../src/lib/wallpapers.ts';
import {
  buildGameCoverSearchQueries,
  normalizeGameMatchText,
  scoreGameCoverMatch,
  selectBestMicrosoftCandidate,
  selectBestSteamCandidate,
  stripEditionSuffixes,
  type MicrosoftDisplayImage,
  type MicrosoftSuggestProduct,
  type SteamCandidate,
} from './gameCoverResolver.ts';
import {
  buildAnimeTitleAliases,
  buildPrecisionWallhavenQuery,
  evaluateWallhavenCandidate,
  isHighResLandscapeDimensions,
  type WallhavenTagInfo,
} from './wallpaperCurator.ts';
import { setBoundedCache } from './serverUtils.ts';

export interface ResolvedGameWallpaper {
  id: string;
  url: string;
  label: string;
  source: Extract<
    MediaWallpaperSource,
    'steam' | 'microsoft' | 'gog' | 'wallhaven'
  >;
  aspect: 'wide';
  width: number | null;
  height: number | null;
  qualityScore: number;
}

const TRUSTED_GAME_WALLPAPER_HOSTS = new Set([
  'shared.fastly.steamstatic.com',
  'shared.akamai.steamstatic.com',
  'cdn.akamai.steamstatic.com',
  'cdn.cloudflare.steamstatic.com',
  'store-images.s-microsoft.com',
  'images.gog-statics.com',
  'w.wallhaven.cc',
]);

export function isAllowedGameWallpaperUrl(
  rawUrl: string | null | undefined
): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    return TRUSTED_GAME_WALLPAPER_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function normalizeMicrosoftWallpaperUri(
  rawUri: string,
  width?: number | null
): string | null {
  const trimmed = rawUri.trim();
  const normalized = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  if (!isAllowedGameWallpaperUrl(normalized)) return null;
  try {
    const parsed = new URL(normalized);
    // Request crisp compressed 1080p-width JPEG/WebP without altering natural aspect ratio
    const targetW =
      typeof width === 'number' && width > 0 ? Math.min(1920, width) : 1920;
    parsed.searchParams.set('w', String(targetW));
    parsed.searchParams.set('q', '85');
    return parsed.toString();
  } catch {
    return normalized;
  }
}

/**
 * Pure extractor that pulls official widescreen hero art and HD screenshots
 * from Microsoft Store DisplayCatalog image metadata.
 */
export function extractMicrosoftGameWallpapers(
  images: readonly MicrosoftDisplayImage[],
  mediaTitle: string
): ResolvedGameWallpaper[] {
  if (!Array.isArray(images) || images.length === 0) return [];

  const results: ResolvedGameWallpaper[] = [];
  const seen = new Set<string>();

  const purposePriority: Record<
    string,
    { label: string; score: number; order: number }
  > = {
    superheroart: { label: 'Arte Oficial Hero', score: 96, order: 1 },
    titledheroart: { label: 'Banner Oficial', score: 93, order: 2 },
    brandedkeyart: { label: 'Key Art Oficial', score: 90, order: 3 },
    featurepromotionalsquareart: { label: 'Arte Promocional', score: 80, order: 5 },
    screenshot: { label: 'Screenshot Oficial', score: 88, order: 4 },
  };

  const candidates = images
    .map((img, idx) => {
      const purpose = (img?.ImagePurpose ?? '').trim().toLowerCase();
      const meta = purposePriority[purpose];
      if (!meta || !img?.Uri) return null;
      const w =
        typeof img.Width === 'number' && Number.isFinite(img.Width)
          ? img.Width
          : null;
      const h =
        typeof img.Height === 'number' && Number.isFinite(img.Height)
          ? img.Height
          : null;
      if (w && h) {
        const ratio = w / h;
        if (w < 1000 || ratio < 1.38) return null;
      } else if (purpose === 'featurepromotionalsquareart') {
        return null;
      }
      return { img, purpose, meta, w, h, idx };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .sort((a, b) => a.meta.order - b.meta.order || a.idx - b.idx);

  let screenshotCounter = 0;
  for (const entry of candidates) {
    const url = normalizeMicrosoftWallpaperUri(entry.img.Uri!, entry.w);
    if (!url || seen.has(url)) continue;
    seen.add(url);

    let label = entry.meta.label;
    if (entry.purpose === 'screenshot') {
      screenshotCounter += 1;
      if (screenshotCounter > 6) continue;
      label = `${mediaTitle} · Cena ${screenshotCounter}`;
    }

    results.push({
      id: `ms-${entry.purpose}-${results.length + 1}`,
      url,
      label,
      source: 'microsoft',
      aspect: 'wide',
      width: entry.w ?? 1920,
      height: entry.h ?? 1080,
      qualityScore: entry.meta.score,
    });
  }

  return results;
}

export interface GogCatalogWallpaperProduct {
  title?: string;
  coverHorizontal?: string;
  screenshots?: string[];
}

export function extractGogGameWallpapers(
  product: GogCatalogWallpaperProduct,
  mediaTitle: string
): ResolvedGameWallpaper[] {
  const results: ResolvedGameWallpaper[] = [];
  const seen = new Set<string>();

  const pushGog = (rawUrl: string | undefined, label: string, score: number) => {
    if (!rawUrl || typeof rawUrl !== 'string') return;
    const formatted = rawUrl.replace(/\{formatter\}/g, '1600').trim();
    const normalized = formatted.startsWith('//') ? `https:${formatted}` : formatted;
    if (!isAllowedGameWallpaperUrl(normalized) || seen.has(normalized)) return;
    seen.add(normalized);
    results.push({
      id: `gog-${results.length + 1}`,
      url: normalized,
      label,
      source: 'gog',
      aspect: 'wide',
      width: 1600,
      height: 900,
      qualityScore: score,
    });
  };

  pushGog(product.coverHorizontal, 'Banner Oficial (GOG)', 89);
  for (const [idx, shot] of (product.screenshots ?? []).slice(0, 5).entries()) {
    pushGog(shot, `${mediaTitle} · Cena ${idx + 1}`, 86);
  }
  return results;
}

async function fetchSteamWallpapersByAppId(
  appId: number,
  mediaTitle: string
): Promise<ResolvedGameWallpaper[]> {
  const results: ResolvedGameWallpaper[] = [];
  const seen = new Set<string>();

  const pushSteam = (
    url: string | null | undefined,
    label: string,
    score: number,
    width: number | null = 1920,
    height: number | null = 1080
  ) => {
    if (!url || typeof url !== 'string') return;
    const trimmed = url.trim();
    if (!isAllowedGameWallpaperUrl(trimmed) || seen.has(trimmed)) return;
    seen.add(trimmed);
    results.push({
      id: `steam-${results.length + 1}`,
      url: trimmed,
      label,
      source: 'steam',
      aspect: 'wide',
      width,
      height,
      qualityScore: score,
    });
  };

  const heroUrl = buildSteamHeroUrl(appId);
  const [heroHead, detailsRes] = await Promise.allSettled([
    fetch(heroUrl, { method: 'HEAD', signal: AbortSignal.timeout(2800) }),
    fetch(
      `https://store.steampowered.com/api/appdetails?appids=${appId}&l=english`,
      {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(4500),
      }
    ),
  ]);

  if (heroHead.status === 'fulfilled' && heroHead.value.ok) {
    pushSteam(heroUrl, 'Steam Hero Oficial', 95, 1920, 620);
  }

  if (detailsRes.status === 'fulfilled' && detailsRes.value.ok) {
    const json = (await detailsRes.value.json().catch(() => ({}))) as Record<
      string,
      {
        success?: boolean;
        data?: {
          background_raw?: string;
          background?: string;
          screenshots?: Array<{ path_full?: string }>;
        };
      }
    >;
    const d = json[String(appId)]?.data;
    if (d) {
      if (d.background_raw) {
        pushSteam(d.background_raw, 'Backdrop Oficial (Steam)', 90, 1920, 1080);
      } else if (d.background) {
        pushSteam(d.background, 'Backdrop Oficial (Steam)', 85, 1438, 810);
      }
      for (const [idx, shot] of (d.screenshots ?? []).slice(0, 6).entries()) {
        pushSteam(
          shot?.path_full,
          `${mediaTitle} · Screenshot ${idx + 1}`,
          88,
          1920,
          1080
        );
      }
    }
  }

  return results;
}

async function resolveSteamAppIdForWallpapers(
  title: string,
  queries: string[]
): Promise<number | null> {
  // 1. Steam Store Search
  for (const query of queries.slice(0, 2)) {
    try {
      const url = new URL('https://store.steampowered.com/api/storesearch/');
      url.searchParams.set('term', query);
      url.searchParams.set('l', 'english');
      url.searchParams.set('cc', 'US');
      const res = await fetch(url.toString(), {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(3800),
      });
      if (!res.ok) continue;
      const data = (await res.json().catch(() => ({}))) as {
        items?: Array<{ id?: number; name?: string }>;
      };
      const candidates: SteamCandidate[] = (data.items ?? []).filter(
        (item): item is SteamCandidate =>
          typeof item.id === 'number' &&
          Number.isInteger(item.id) &&
          item.id > 0 &&
          typeof item.name === 'string'
      );
      const best = selectBestSteamCandidate(title, candidates);
      if (best) return best.candidate.id;
    } catch {
      // Try next variant
    }
  }

  // 2. Wikidata P1733 for delisted Steam games (e.g. Grid 2)
  for (const query of queries.slice(0, 1)) {
    try {
      const searchUrl = new URL('https://www.wikidata.org/w/api.php');
      searchUrl.searchParams.set('action', 'wbsearchentities');
      searchUrl.searchParams.set('search', query);
      searchUrl.searchParams.set('language', 'en');
      searchUrl.searchParams.set('format', 'json');
      searchUrl.searchParams.set('limit', '4');

      const searchRes = await fetch(searchUrl.toString(), {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'REPLAY-Library/1.0',
        },
        signal: AbortSignal.timeout(3500),
      });
      if (!searchRes.ok) continue;
      const searchData = (await searchRes.json().catch(() => ({}))) as {
        search?: Array<{ id?: string; label?: string; description?: string }>;
      };
      const matched = (searchData.search ?? [])
        .filter((item): item is { id: string; label: string; description?: string } => {
          if (!item.id || !/^Q\d+$/.test(item.id) || !item.label) return false;
          const desc = (item.description ?? '').toLowerCase();
          if (desc && !desc.includes('game') && !desc.includes('software')) {
            return false;
          }
          return scoreGameCoverMatch(title, item.label) >= 72;
        })
        .slice(0, 2);

      if (matched.length === 0) continue;

      const getUrl = new URL('https://www.wikidata.org/w/api.php');
      getUrl.searchParams.set('action', 'wbgetentities');
      getUrl.searchParams.set('ids', matched.map((m) => m.id).join('|'));
      getUrl.searchParams.set('props', 'claims');
      getUrl.searchParams.set('format', 'json');

      const getRes = await fetch(getUrl.toString(), {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'REPLAY-Library/1.0',
        },
        signal: AbortSignal.timeout(3500),
      });
      if (!getRes.ok) continue;
      const entityData = (await getRes.json().catch(() => ({}))) as {
        entities?: Record<
          string,
          {
            claims?: {
              P1733?: Array<{ mainsnak?: { datavalue?: { value?: string } } }>;
            };
          }
        >;
      };
      for (const ref of matched) {
        const raw =
          entityData.entities?.[ref.id]?.claims?.P1733?.[0]?.mainsnak?.datavalue
            ?.value;
        const appId = Number(raw);
        if (Number.isInteger(appId) && appId > 0) {
          return appId;
        }
      }
    } catch {
      // Ignore Wikidata failures
    }
  }

  return null;
}

async function fetchMicrosoftWallpapers(
  title: string,
  queries: string[]
): Promise<ResolvedGameWallpaper[]> {
  for (const query of queries.slice(0, 2)) {
    try {
      const suggestUrl = new URL(
        'https://www.microsoft.com/msstoreapiprod/api/autosuggest'
      );
      suggestUrl.searchParams.set('market', 'en-us');
      suggestUrl.searchParams.set(
        'clientId',
        '7F27B536-CF6B-4C65-8638-A0F8CBDFCA65'
      );
      suggestUrl.searchParams.set('sources', 'DCatAll-Products');
      suggestUrl.searchParams.set('filter', '+ClientType:StoreWeb');
      suggestUrl.searchParams.set('counts', '10,0,0');
      suggestUrl.searchParams.set('query', query);

      const suggestRes = await fetch(suggestUrl.toString(), {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(4000),
      });
      if (!suggestRes.ok) continue;

      const suggestData = (await suggestRes.json().catch(() => ({}))) as {
        ResultSets?: Array<{ Suggests?: MicrosoftSuggestProduct[] }>;
      };
      const products = suggestData.ResultSets?.[0]?.Suggests ?? [];
      const best = selectBestMicrosoftCandidate(title, products);
      if (!best) continue;

      const catUrl = new URL(
        'https://displaycatalog.mp.microsoft.com/v7.0/products'
      );
      catUrl.searchParams.set('bigIds', best.bigId);
      catUrl.searchParams.set('market', 'US');
      catUrl.searchParams.set('languages', 'en-us');
      catUrl.searchParams.set('MS-CV', 'DGU1mcuYo0WMMp+F.1');

      const catRes = await fetch(catUrl.toString(), {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(4200),
      });
      if (!catRes.ok) continue;

      const catData = (await catRes.json().catch(() => ({}))) as {
        Products?: Array<{
          LocalizedProperties?: Array<{ Images?: MicrosoftDisplayImage[] }>;
        }>;
      };
      const images =
        catData.Products?.[0]?.LocalizedProperties?.[0]?.Images ?? [];
      const extracted = extractMicrosoftGameWallpapers(images, title);
      if (extracted.length > 0) return extracted;
    } catch {
      // Try next variant
    }
  }
  return [];
}

async function fetchGogWallpapers(
  title: string,
  queries: string[]
): Promise<ResolvedGameWallpaper[]> {
  for (const query of queries.slice(0, 1)) {
    try {
      const gogUrl = new URL('https://catalog.gog.com/v1/catalog');
      gogUrl.searchParams.set('limit', '5');
      gogUrl.searchParams.set('query', `like:${query}`);
      gogUrl.searchParams.set('productType', 'in:game,pack');

      const res = await fetch(gogUrl.toString(), {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(3800),
      });
      if (!res.ok) continue;

      const data = (await res.json().catch(() => ({}))) as {
        products?: GogCatalogWallpaperProduct[];
      };
      let best: { product: GogCatalogWallpaperProduct; score: number } | null =
        null;
      for (const product of data.products ?? []) {
        if (!product.title) continue;
        const score = scoreGameCoverMatch(title, product.title);
        if (score >= 72 && (!best || score > best.score)) {
          best = { product, score };
        }
      }
      if (best) {
        const extracted = extractGogGameWallpapers(best.product, title);
        if (extracted.length > 0) return extracted;
      }
    } catch {
      // Ignore GOG errors
    }
  }
  return [];
}

async function fetchCuratedWallhavenGameWallpapers(
  title: string
): Promise<ResolvedGameWallpaper[]> {
  const stripped = stripEditionSuffixes(title);
  const precisionQuery = buildPrecisionWallhavenQuery(stripped || title);
  if (precisionQuery.length < 4) return [];

  const titleAliases = buildAnimeTitleAliases({
    english: stripped,
    fallback: title,
  });

  try {
    const searchRes = await fetch(
      `https://wallhaven.cc/api/v1/search?q=${encodeURIComponent(
        precisionQuery
      )}&categories=110&purity=100&atleast=1920x1080&ratios=16x9,16x10,21x9&sorting=relevance`,
      {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'REPLAYLibrary/1.0',
        },
        signal: AbortSignal.timeout(4000),
      }
    );
    if (!searchRes.ok) return [];

    const whJson = (await searchRes.json().catch(() => ({}))) as {
      data?: Array<{
        id?: string;
        path?: string;
        dimension_x?: number;
        dimension_y?: number;
        favorites?: number;
        views?: number;
      }>;
    };

    const rawCandidates = (whJson.data ?? [])
      .filter(
        (
          item
        ): item is Required<Pick<typeof item, 'id' | 'path'>> & typeof item =>
          typeof item?.id === 'string' &&
          /^[a-z0-9]{4,12}$/i.test(item.id) &&
          typeof item?.path === 'string' &&
          isAllowedGameWallpaperUrl(item.path) &&
          isHighResLandscapeDimensions(
            item.dimension_x ?? null,
            item.dimension_y ?? null
          )
      )
      .slice(0, 6);

    if (rawCandidates.length === 0) return [];

    const detailed = await Promise.allSettled(
      rawCandidates.map(async (cand) => {
        const detailRes = await fetch(
          `https://wallhaven.cc/api/v1/w/${encodeURIComponent(cand.id)}`,
          {
            headers: {
              Accept: 'application/json',
              'User-Agent': 'REPLAYLibrary/1.0',
            },
            signal: AbortSignal.timeout(2500),
          }
        );
        if (!detailRes.ok) return null;
        const detailJson = (await detailRes.json().catch(() => ({}))) as {
          data?: { tags?: WallhavenTagInfo[] };
        };
        return {
          candidate: cand,
          tags: Array.isArray(detailJson.data?.tags)
            ? detailJson.data.tags
            : [],
        };
      })
    );

    const curated: ResolvedGameWallpaper[] = [];
    for (const entry of detailed) {
      if (entry.status !== 'fulfilled' || !entry.value) continue;
      const { candidate, tags } = entry.value;
      const w =
        typeof candidate.dimension_x === 'number' ? candidate.dimension_x : null;
      const h =
        typeof candidate.dimension_y === 'number' ? candidate.dimension_y : null;

      const evalResult = evaluateWallhavenCandidate(
        {
          id: candidate.id,
          path: candidate.path,
          width: w,
          height: h,
          tags,
          favorites: candidate.favorites,
          views: candidate.views,
        },
        titleAliases,
        []
      );
      if (!evalResult.accepted) continue;

      curated.push({
        id: `wh-game-${candidate.id}`,
        url: candidate.path,
        label: `Wallpaper HD ${curated.length + 1}${
          w && h ? ` (${w}×${h})` : ''
        }`,
        source: 'wallhaven',
        aspect: 'wide',
        width: w,
        height: h,
        qualityScore: evalResult.relevanceScore,
      });
      if (curated.length >= 4) break;
    }

    return curated;
  } catch {
    return [];
  }
}

const gameWallpapersCache = new Map<
  string,
  { expiresAt: number; wallpapers: ResolvedGameWallpaper[] }
>();

const GAME_WALLPAPERS_TTL_MS = 12 * 60 * 60 * 1000;
const GAME_WALLPAPERS_EMPTY_TTL_MS = 10 * 60 * 1000;

/**
 * Multi-source HD wallpaper resolver for PC/console games.
 * Combines Steam Store (+ Wikidata delisted Steam AppID), Microsoft Store
 * DisplayCatalog (SuperHeroArt, TitledHeroArt, 1080p Screenshots), GOG Catalog,
 * and strict tag-verified Wallhaven HD wallpapers.
 */
export async function resolveGameWallpapers(params: {
  title: string;
  appId?: number | null;
}): Promise<ResolvedGameWallpaper[]> {
  const cleanTitle = params.title.trim();
  const validAppId =
    typeof params.appId === 'number' &&
    Number.isInteger(params.appId) &&
    params.appId > 0
      ? params.appId
      : null;

  if (!cleanTitle && !validAppId) return [];

  const cacheKey = `${validAppId ?? 0}:${normalizeGameMatchText(cleanTitle)}`;
  const cached = gameWallpapersCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.wallpapers;
  }

  const queries = buildGameCoverSearchQueries(cleanTitle);

  // Run Steam resolution + Microsoft Store + Wallhaven in parallel so non-Steam titles
  // like Genshin Impact or Marvel Cosmic Invasion resolve rapidly with rich 1080p/4K art
  const [steamWallpapers, msWallpapers, wallhavenWallpapers] =
    await Promise.all([
      (async () => {
        const resolvedAppId =
          validAppId ??
          (queries.length > 0
            ? await resolveSteamAppIdForWallpapers(cleanTitle, queries)
            : null);
        if (!resolvedAppId) return [];
        return fetchSteamWallpapersByAppId(resolvedAppId, cleanTitle || 'Game');
      })(),
      queries.length > 0
        ? fetchMicrosoftWallpapers(cleanTitle, queries)
        : Promise.resolve([]),
      cleanTitle.length >= 2
        ? fetchCuratedWallhavenGameWallpapers(cleanTitle)
        : Promise.resolve([]),
    ]);

  let gogWallpapers: ResolvedGameWallpaper[] = [];
  if (
    steamWallpapers.length + msWallpapers.length + wallhavenWallpapers.length <
      3 &&
    queries.length > 0
  ) {
    gogWallpapers = await fetchGogWallpapers(cleanTitle, queries);
  }

  const seen = new Set<string>();
  const merged: ResolvedGameWallpaper[] = [];

  for (const list of [
    steamWallpapers,
    msWallpapers,
    wallhavenWallpapers,
    gogWallpapers,
  ]) {
    for (const item of list) {
      if (!isAllowedGameWallpaperUrl(item.url) || seen.has(item.url)) continue;
      const quality = assessWallpaperQuality({
        url: item.url,
        source: item.source,
        aspect: 'wide',
        width: item.width,
        height: item.height,
      });
      if (!quality.isDesktopSafe) continue;
      seen.add(item.url);
      merged.push({
        ...item,
        qualityScore: item.qualityScore || quality.score,
      });
    }
  }

  merged.sort((a, b) => b.qualityScore - a.qualityScore);
  const finalWallpapers = merged.slice(0, 12);

  setBoundedCache(
    gameWallpapersCache,
    cacheKey,
    {
      expiresAt:
        Date.now() +
        (finalWallpapers.length > 0
          ? GAME_WALLPAPERS_TTL_MS
          : GAME_WALLPAPERS_EMPTY_TTL_MS),
      wallpapers: finalWallpapers,
    },
    300
  );

  return finalWallpapers;
}

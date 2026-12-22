import { buildSteamLibraryCoverUrl } from '../src/lib/games-logic.ts';
import { setBoundedCache } from './serverUtils.ts';

export type ResolvedCoverSource = 'steam' | 'wikidata-steam' | 'microsoft' | 'gog';

export interface ResolvedGameCover {
  coverUrl: string;
  source: ResolvedCoverSource;
  steamAppId?: number | null;
  matchedTitle?: string;
}

export interface SteamCandidate {
  id: number;
  name: string;
}

export interface MicrosoftSuggestProduct {
  Title: string;
  Url: string;
  Source?: string;
}

export interface MicrosoftDisplayImage {
  ImagePurpose?: string;
  Uri?: string;
  Width?: number;
  Height?: number;
}

const TRUSTED_COVER_HOSTS = new Set([
  'shared.fastly.steamstatic.com',
  'store-images.s-microsoft.com',
  'images.gog-statics.com',
]);

const DISQUALIFYING_EXTRA_TERMS = [
  'soundtrack',
  'ost',
  'artbook',
  'demo',
  'beta',
  'playtest',
  'trial',
  'season pass',
  'dlc',
  'expansion',
  'upgrade',
  'pack',
  'bundle',
  'points',
  'crystals',
  'chronal nexus',
  'genesis crystal',
  'v-bucks',
  'vbucks',
  'coins',
  'currency',
  'unlock',
  'livery',
  'skin',
  'wallpapers',
  'wallpaper',
  'dedicated server',
  'server',
  'mod tools',
  'sdk',
  'benchmark',
  'companion app',
  'starter kit',
  'booster',
  'costume',
  'weapon set',
  'character pass',
  'fighter pass',
];

const EDITION_SUFFIX_PATTERNS: RegExp[] = [
  /\s*[-–—:]\s*(?:edition of light|reloaded edition|definitive edition|director'?s cut|windows edition|complete edition|goty|game of the year(?: edition)?|remastered|enhanced(?: edition)?|deluxe edition|standard edition|ultimate edition|gold edition|legendary edition|anniversary edition|collector'?s edition|royal edition|special edition|intergrade|hd remaster|hd collection|complete collection|launch edition|digital deluxe(?: edition)?|pc edition|expanded edition|final cut|redux|scholar of the first sin|prepare to die edition)\s*$/i,
  /\s*\((?:pc|windows|steam|gog|epic|remastered|definitive edition|goty|complete edition|deluxe|standard|\d{4})\)\s*$/i,
];

const MICROSOFT_BIGID_PATTERN = /^[A-Za-z0-9]{8,20}$/;

const ROMAN_TO_ARABIC: Record<string, string> = {
  ii: '2',
  iii: '3',
  iv: '4',
  v: '5',
  vi: '6',
  vii: '7',
  viii: '8',
  ix: '9',
  x: '10',
  xi: '11',
  xii: '12',
  xiii: '13',
  xiv: '14',
  xv: '15',
  xvi: '16',
};

const NOISE_EDITION_TOKENS = new Set([
  'edition',
  'light',
  'reloaded',
  'definitive',
  'directors',
  'director',
  'cut',
  'windows',
  'complete',
  'goty',
  'remastered',
  'enhanced',
  'deluxe',
  'standard',
  'ultimate',
  'gold',
  'legendary',
  'anniversary',
  'special',
  'pc',
  'hd',
  's',
  'the',
  'of',
  'an',
  'and',
  'for',
  'to',
  'a',
]);

export function normalizeGameMatchText(raw: string): string {
  return raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[®™©]/g, '')
    .replace(/['’`]/g, '')
    .replace(/&/g, ' and ')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function tokenizeNormalized(normalized: string): string[] {
  return normalized
    .split(/\s+/)
    .filter(Boolean)
    .map((tok) => ROMAN_TO_ARABIC[tok] ?? tok);
}

export function stripEditionSuffixes(rawTitle: string): string {
  let current = rawTitle
    .replace(/[®™©]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  for (let pass = 0; pass < 3; pass += 1) {
    let changed = false;
    for (const pattern of EDITION_SUFFIX_PATTERNS) {
      const next = current.replace(pattern, '').trim();
      if (next.length >= 2 && next !== current) {
        current = next;
        changed = true;
      }
    }
    if (!changed) break;
  }

  return current;
}

/**
 * Generates ordered, deduplicated search queries from a raw Playnite/CSV title:
 * 1. Cleaned full title
 * 2. Edition-stripped title (e.g. removes "- Edition of Light", ": Reloaded Edition")
 * 3. Core franchise title before ':' or ' - ' for long subtitled titles
 */
export function buildGameCoverSearchQueries(rawTitle: string): string[] {
  const cleaned = rawTitle
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[®™©]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length < 2) return [];

  const variants: string[] = [];
  const pushUnique = (q: string) => {
    const trimmed = q.trim();
    if (trimmed.length < 2) return;
    if (!variants.some((v) => v.toLowerCase() === trimmed.toLowerCase())) {
      variants.push(trimmed);
    }
  };

  const stripped = stripEditionSuffixes(cleaned);
  // Prefer stripped first when an edition suffix was removed so Steam/Microsoft match immediately
  if (stripped !== cleaned) {
    pushUnique(stripped);
  }
  pushUnique(cleaned);

  // If the stripped title still has a subtitle after ":" or " - ", add the franchise prefix
  const colonIdx = stripped.indexOf(':');
  if (colonIdx >= 4) {
    const prefix = stripped.slice(0, colonIdx).trim();
    if (prefix.length >= 4 && prefix.split(/\s+/).length >= 2) {
      pushUnique(prefix);
    }
  }

  const dashIdx = stripped.indexOf(' - ');
  if (dashIdx >= 4) {
    const prefix = stripped.slice(0, dashIdx).trim();
    if (prefix.length >= 4) {
      pushUnique(prefix);
    }
  }

  return variants.slice(0, 4);
}

function hasDisqualifyingExtraTerm(
  queryNormalized: string,
  candidateNormalized: string
): boolean {
  for (const term of DISQUALIFYING_EXTRA_TERMS) {
    const pattern = new RegExp(`\\b${term.replace(/\s+/g, '\\s+')}\\b`, 'i');
    if (pattern.test(candidateNormalized) && !pattern.test(queryNormalized)) {
      return true;
    }
  }
  return false;
}

/**
 * Strictly scores how well a store candidate title matches a library game title.
 * Returns 0..100 (scores < 65 should be rejected).
 */
export function scoreGameCoverMatch(
  rawQueryTitle: string,
  rawCandidateTitle: string
): number {
  const queryClean = normalizeGameMatchText(rawQueryTitle);
  const queryStripped = normalizeGameMatchText(stripEditionSuffixes(rawQueryTitle));
  const candidateClean = normalizeGameMatchText(rawCandidateTitle);
  const candidateStripped = normalizeGameMatchText(
    stripEditionSuffixes(rawCandidateTitle)
  );

  if (!queryClean || !candidateClean) return 0;

  if (hasDisqualifyingExtraTerm(queryClean, candidateClean)) {
    return 0;
  }

  if (candidateClean === queryClean || candidateStripped === queryStripped) {
    return 100;
  }

  const queryBase = queryStripped || queryClean;
  const candBase = candidateStripped || candidateClean;

  // Reject when candidate puts unexpected prefix words before a short franchise title
  // e.g. query "grid 2" vs candidate "dg2 defense grid 2"
  const queryTokens = tokenizeNormalized(queryBase);
  const candTokens = tokenizeNormalized(candBase);
  if (queryTokens.length === 0 || candTokens.length === 0) return 0;

  // Check if candidate starts with the full query prefix (e.g. "ghost of tsushima" -> "ghost of tsushima directors cut")
  const candStartsWithQuery =
    candTokens.length >= queryTokens.length &&
    queryTokens.every((t, i) => candTokens[i] === t);
  if (candStartsWithQuery) {
    const extraTokens = candTokens.slice(queryTokens.length);
    const nonNoiseExtra = extraTokens.filter((t) => !NOISE_EDITION_TOKENS.has(t));
    if (nonNoiseExtra.length === 0) return 96;
    if (nonNoiseExtra.length <= 2) return 86;
    // Long extra subtitle (e.g. "Dragon Quest XI" vs "Dragon Quest XI S Echoes of an Elusive Age")
    if (queryTokens.length >= 2) return 78;
    return 60;
  }

  // Check if query starts with the full candidate (e.g. query "dragon quest xi echoes of an elusive age edition of light" vs candidate "dragon quest xi")
  const queryStartsWithCand =
    queryTokens.length >= candTokens.length &&
    candTokens.every((t, i) => queryTokens[i] === t);
  if (queryStartsWithCand) {
    const ratio = candTokens.length / queryTokens.length;
    if (ratio >= 0.5 || candTokens.length >= 2) {
      return Math.round(74 + ratio * 20);
    }
  }

  // Check sequel/number mismatch: if query specifies a numeric token (e.g. "2", "5", "7", "11")
  // and candidate has a different numeric token or lacks it, heavily penalize!
  const queryNumbers = queryTokens.filter((t) => /^\d+$/.test(t));
  const candNumbers = candTokens.filter((t) => /^\d+$/.test(t));
  for (const num of queryNumbers) {
    if (!candNumbers.includes(num)) {
      return 0;
    }
  }
  for (const num of candNumbers) {
    if (!queryNumbers.includes(num)) {
      // Allow edition year numbers like 2024 only if rare, otherwise reject different sequel numbers
      if (num.length <= 2) return 0;
    }
  }

  // Significant token overlap (ignore edition filler words)
  const sigQuery = queryTokens.filter((t) => !NOISE_EDITION_TOKENS.has(t));
  const sigCand = candTokens.filter((t) => !NOISE_EDITION_TOKENS.has(t));
  if (sigQuery.length === 0 || sigCand.length === 0) return 0;

  // Leading-token anchor check: first significant token must match (prevents "Defense Grid 2" matching "Grid 2")
  if (sigQuery[0] !== sigCand[0]) {
    return 0;
  }

  const candSet = new Set(sigCand);
  const querySet = new Set(sigQuery);
  let matchedQuery = 0;
  for (const t of sigQuery) {
    if (candSet.has(t)) matchedQuery += 1;
  }
  let matchedCand = 0;
  for (const t of sigCand) {
    if (querySet.has(t)) matchedCand += 1;
  }

  const recall = matchedQuery / sigQuery.length;
  const precision = matchedCand / sigCand.length;
  if (recall < 0.8 || precision < 0.55) return 0;

  const f1 = (2 * recall * precision) / (recall + precision);
  return Math.round(f1 * 92);
}

export function selectBestSteamCandidate(
  queryTitle: string,
  candidates: SteamCandidate[]
): { candidate: SteamCandidate; score: number } | null {
  let best: { candidate: SteamCandidate; score: number } | null = null;
  for (const cand of candidates) {
    if (!Number.isInteger(cand.id) || cand.id <= 0 || !cand.name.trim()) continue;
    const score = scoreGameCoverMatch(queryTitle, cand.name);
    if (score >= 68 && (!best || score > best.score)) {
      best = { candidate: cand, score };
    }
  }
  return best;
}

export function extractMicrosoftBigId(rawUrl: string): string | null {
  const match = rawUrl.match(/\/p\/[^/]+\/([A-Za-z0-9]{8,20})(?:[/?#]|$)/i);
  if (!match) return null;
  const bigId = match[1];
  return MICROSOFT_BIGID_PATTERN.test(bigId) ? bigId : null;
}

export function selectBestMicrosoftCandidate(
  queryTitle: string,
  products: MicrosoftSuggestProduct[]
): { product: MicrosoftSuggestProduct; bigId: string; score: number } | null {
  let best: {
    product: MicrosoftSuggestProduct;
    bigId: string;
    score: number;
  } | null = null;

  for (const product of products) {
    if (!product || typeof product.Title !== 'string' || typeof product.Url !== 'string') {
      continue;
    }
    const source = (product.Source ?? '').toLowerCase();
    if (source && source !== 'game' && source !== 'games') continue;
    const bigId = extractMicrosoftBigId(product.Url);
    if (!bigId) continue;

    const score = scoreGameCoverMatch(queryTitle, product.Title);
    if (score >= 70 && (!best || score > best.score)) {
      best = { product, bigId, score };
    }
  }

  return best;
}

export function isAllowedResolvedCoverUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    return TRUSTED_COVER_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function normalizeMicrosoftPosterUrl(
  images: MicrosoftDisplayImage[]
): string | null {
  if (!Array.isArray(images) || images.length === 0) return null;

  const pickByPurpose = (purpose: string): MicrosoftDisplayImage | undefined =>
    images.find(
      (img) =>
        img &&
        typeof img.Uri === 'string' &&
        img.ImagePurpose?.toLowerCase() === purpose.toLowerCase()
    );

  // Prefer true 2:3 vertical Poster, then BoxArt
  const chosen = pickByPurpose('Poster') ?? pickByPurpose('BoxArt');
  if (!chosen?.Uri) return null;

  const raw = chosen.Uri.trim();
  const normalized = raw.startsWith('//') ? `https:${raw}` : raw;
  if (!isAllowedResolvedCoverUrl(normalized)) return null;

  // Request crisp 600x900 for vertical Poster images so they load fast and razor-sharp
  if (chosen.ImagePurpose?.toLowerCase() === 'poster') {
    try {
      const parsed = new URL(normalized);
      parsed.searchParams.set('w', '600');
      parsed.searchParams.set('h', '900');
      parsed.searchParams.set('q', '85');
      return parsed.toString();
    } catch {
      return normalized;
    }
  }

  return normalized;
}

async function verifySteamCoverVariant(appId: number): Promise<string | null> {
  if (!Number.isInteger(appId) || appId <= 0) return null;
  const variants = [
    buildSteamLibraryCoverUrl(appId),
    `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/library_600x900.jpg`,
    `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/header.jpg`,
  ];

  for (const candidateUrl of variants) {
    try {
      const res = await fetch(candidateUrl, {
        method: 'HEAD',
        signal: AbortSignal.timeout(3000),
      });
      if (res.ok) {
        return candidateUrl;
      }
    } catch {
      // Try next variant
    }
  }
  return null;
}

async function searchSteamCover(
  originalTitle: string,
  queries: string[]
): Promise<ResolvedGameCover | null> {
  for (const query of queries) {
    try {
      const url = new URL('https://store.steampowered.com/api/storesearch/');
      url.searchParams.set('term', query);
      url.searchParams.set('l', 'english');
      url.searchParams.set('cc', 'US');

      const res = await fetch(url.toString(), {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) continue;

      const data = (await res.json()) as {
        items?: Array<{ id?: number; name?: string }>;
      };
      const candidates: SteamCandidate[] = (data.items ?? []).filter(
        (item): item is SteamCandidate =>
          typeof item.id === 'number' &&
          Number.isInteger(item.id) &&
          item.id > 0 &&
          typeof item.name === 'string'
      );

      const best = selectBestSteamCandidate(originalTitle, candidates);
      if (!best) continue;

      const verifiedUrl = await verifySteamCoverVariant(best.candidate.id);
      if (verifiedUrl) {
        return {
          coverUrl: verifiedUrl,
          source: 'steam',
          steamAppId: best.candidate.id,
          matchedTitle: best.candidate.name,
        };
      }
    } catch {
      // Continue to next query variant
    }
  }
  return null;
}

async function searchWikidataSteamCover(
  originalTitle: string,
  queries: string[]
): Promise<ResolvedGameCover | null> {
  // Try the most concise/stripped query first (delisted Steam titles like "Grid 2")
  const triedQueries = queries.slice(0, 2);
  for (const query of triedQueries) {
    try {
      const searchUrl = new URL('https://www.wikidata.org/w/api.php');
      searchUrl.searchParams.set('action', 'wbsearchentities');
      searchUrl.searchParams.set('search', query);
      searchUrl.searchParams.set('language', 'en');
      searchUrl.searchParams.set('format', 'json');
      searchUrl.searchParams.set('limit', '5');

      const searchRes = await fetch(searchUrl.toString(), {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'REPLAY-Library/1.0',
        },
        signal: AbortSignal.timeout(4500),
      });
      if (!searchRes.ok) continue;

      const searchData = (await searchRes.json()) as {
        search?: Array<{ id?: string; label?: string; description?: string }>;
      };

      const matchedEntities = (searchData.search ?? [])
        .filter((item): item is { id: string; label: string; description?: string } => {
          if (!item.id || !/^Q\d+$/.test(item.id) || !item.label) return false;
          const desc = (item.description ?? '').toLowerCase();
          if (desc && !desc.includes('game') && !desc.includes('software')) {
            return false;
          }
          return scoreGameCoverMatch(originalTitle, item.label) >= 72;
        })
        .slice(0, 3);

      if (matchedEntities.length === 0) continue;

      const getUrl = new URL('https://www.wikidata.org/w/api.php');
      getUrl.searchParams.set('action', 'wbgetentities');
      getUrl.searchParams.set('ids', matchedEntities.map((e) => e.id).join('|'));
      getUrl.searchParams.set('props', 'claims|labels');
      getUrl.searchParams.set('languages', 'en');
      getUrl.searchParams.set('format', 'json');

      const getRes = await fetch(getUrl.toString(), {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'REPLAY-Library/1.0',
        },
        signal: AbortSignal.timeout(4500),
      });
      if (!getRes.ok) continue;

      const entityData = (await getRes.json()) as {
        entities?: Record<
          string,
          {
            labels?: { en?: { value?: string } };
            claims?: {
              P1733?: Array<{ mainsnak?: { datavalue?: { value?: string } } }>;
            };
          }
        >;
      };

      for (const entityRef of matchedEntities) {
        const entity = entityData.entities?.[entityRef.id];
        const steamClaims = entity?.claims?.P1733 ?? [];
        for (const claim of steamClaims) {
          const rawAppId = claim.mainsnak?.datavalue?.value;
          const appId = Number(rawAppId);
          if (!Number.isInteger(appId) || appId <= 0) continue;
          const verifiedUrl = await verifySteamCoverVariant(appId);
          if (verifiedUrl) {
            return {
              coverUrl: verifiedUrl,
              source: 'wikidata-steam',
              steamAppId: appId,
              matchedTitle: entity?.labels?.en?.value ?? entityRef.label,
            };
          }
        }
      }
    } catch {
      // Continue to next query
    }
  }
  return null;
}

async function searchMicrosoftStoreCover(
  originalTitle: string,
  queries: string[]
): Promise<ResolvedGameCover | null> {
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
        signal: AbortSignal.timeout(4500),
      });
      if (!suggestRes.ok) continue;

      const suggestData = (await suggestRes.json()) as {
        ResultSets?: Array<{
          Suggests?: MicrosoftSuggestProduct[];
        }>;
      };

      const products = suggestData.ResultSets?.[0]?.Suggests ?? [];
      const best = selectBestMicrosoftCandidate(originalTitle, products);
      if (!best) continue;

      const catalogUrl = new URL(
        'https://displaycatalog.mp.microsoft.com/v7.0/products'
      );
      catalogUrl.searchParams.set('bigIds', best.bigId);
      catalogUrl.searchParams.set('market', 'US');
      catalogUrl.searchParams.set('languages', 'en-us');
      catalogUrl.searchParams.set('MS-CV', 'DGU1mcuYo0WMMp+F.1');

      const catalogRes = await fetch(catalogUrl.toString(), {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(4500),
      });
      if (!catalogRes.ok) continue;

      const catalogData = (await catalogRes.json()) as {
        Products?: Array<{
          LocalizedProperties?: Array<{
            Images?: MicrosoftDisplayImage[];
          }>;
        }>;
      };

      const images =
        catalogData.Products?.[0]?.LocalizedProperties?.[0]?.Images ?? [];
      const posterUrl = normalizeMicrosoftPosterUrl(images);
      if (posterUrl) {
        return {
          coverUrl: posterUrl,
          source: 'microsoft',
          steamAppId: null,
          matchedTitle: best.product.Title,
        };
      }
    } catch {
      // Try next query
    }
  }
  return null;
}

async function searchGogCatalogCover(
  originalTitle: string,
  queries: string[]
): Promise<ResolvedGameCover | null> {
  for (const query of queries.slice(0, 2)) {
    try {
      const gogUrl = new URL('https://catalog.gog.com/v1/catalog');
      gogUrl.searchParams.set('limit', '5');
      gogUrl.searchParams.set('query', `like:${query}`);
      gogUrl.searchParams.set('productType', 'in:game,pack');

      const res = await fetch(gogUrl.toString(), {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) continue;

      const data = (await res.json()) as {
        products?: Array<{
          title?: string;
          coverVertical?: string;
        }>;
      };

      let best: { title: string; url: string; score: number } | null = null;
      for (const product of data.products ?? []) {
        if (!product.title || !product.coverVertical) continue;
        if (!isAllowedResolvedCoverUrl(product.coverVertical)) continue;
        const score = scoreGameCoverMatch(originalTitle, product.title);
        if (score >= 72 && (!best || score > best.score)) {
          best = { title: product.title, url: product.coverVertical, score };
        }
      }

      if (best) {
        return {
          coverUrl: best.url,
          source: 'gog',
          steamAppId: null,
          matchedTitle: best.title,
        };
      }
    } catch {
      // Try next query
    }
  }
  return null;
}

const resolvedCoverCache = new Map<
  string,
  { expiresAt: number; result: ResolvedGameCover | null }
>();

const COVER_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const NEGATIVE_CACHE_TTL_MS = 20 * 60 * 1000;

export async function resolveGameCoverByTitle(
  rawTitle: string
): Promise<ResolvedGameCover | null> {
  const queries = buildGameCoverSearchQueries(rawTitle);
  if (queries.length === 0) return null;

  const cacheKey = normalizeGameMatchText(rawTitle);
  const cached = resolvedCoverCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.result;
  }

  // Stage 1: Steam Store Search (covers most active PC titles, including edition-stripped names)
  let resolved = await searchSteamCover(rawTitle, queries);

  // Stage 2: Wikidata P1733 Steam AppID lookup (catches delisted Steam titles like Grid 2)
  if (!resolved) {
    resolved = await searchWikidataSteamCover(rawTitle, queries);
  }

  // Stage 3: Microsoft Store DisplayCatalog vertical Poster (catches non-Steam PC/console games like Genshin Impact, Valorant, Fortnite)
  if (!resolved) {
    resolved = await searchMicrosoftStoreCover(rawTitle, queries);
  }

  // Stage 4: GOG Catalog vertical cover fallback for DRM-free classics
  if (!resolved) {
    resolved = await searchGogCatalogCover(rawTitle, queries);
  }

  setBoundedCache(
    resolvedCoverCache,
    cacheKey,
    {
      expiresAt: Date.now() + (resolved ? COVER_CACHE_TTL_MS : NEGATIVE_CACHE_TTL_MS),
      result: resolved,
    },
    800
  );

  return resolved;
}

export interface BatchCoverResolveItem {
  id: number | string;
  title: string;
}

export interface BatchCoverResolveResult {
  id: number | string;
  coverUrl: string;
  source: ResolvedCoverSource;
  steamAppId?: number | null;
}

export async function resolveGameCoversBatch(
  items: BatchCoverResolveItem[],
  concurrency = 4
): Promise<BatchCoverResolveResult[]> {
  const results: BatchCoverResolveResult[] = [];
  const safeConcurrency = Math.max(1, Math.min(6, concurrency));
  let cursor = 0;

  async function worker() {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      const item = items[idx];
      if (!item) continue;
      const resolved = await resolveGameCoverByTitle(item.title);
      if (resolved && isAllowedResolvedCoverUrl(resolved.coverUrl)) {
        results.push({
          id: item.id,
          coverUrl: resolved.coverUrl,
          source: resolved.source,
          steamAppId: resolved.steamAppId ?? null,
        });
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(safeConcurrency, items.length) }, () => worker())
  );

  return results;
}

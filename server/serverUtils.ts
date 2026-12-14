import {
  ANIME_GENRES,
  GENRES,
  type AnimeCatalogSearchResult,
  type GameStatus,
} from '../src/lib/games-logic.ts';

export const MAX_SERVER_CACHE_ENTRIES = 400;
export const USERNAME_PATTERN = /^[a-zA-Z0-9_-]{1,50}$/;

export function setBoundedCache<K, V extends { expiresAt: number }>(
  cache: Map<K, V>,
  key: K,
  value: V,
  maxEntries = MAX_SERVER_CACHE_ENTRIES
): void {
  if (cache.size >= maxEntries && !cache.has(key)) {
    const now = Date.now();
    for (const [k, v] of cache.entries()) {
      if (v.expiresAt <= now) cache.delete(k);
    }
    while (cache.size >= maxEntries) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey === undefined) break;
      cache.delete(oldestKey);
    }
  }
  cache.set(key, value);
}

export function cleanHtmlEntities(raw: string): string {
  return raw
    .replace(/<[^>]*>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .trim();
}

export function mapAnimeGenreToLibrary(rawGenres: string[]): string {
  const joined = rawGenres.join(' ').toLowerCase();
  if (joined.includes('sci-fi') || joined.includes('science fiction'))
    return 'Ficção Científica';
  if (joined.includes('fantasy')) return 'Fantasia';
  if (joined.includes('drama')) return 'Drama';
  if (joined.includes('slice of life')) return 'Slice of Life';
  if (
    joined.includes('mystery') ||
    joined.includes('suspense') ||
    joined.includes('thriller')
  ) {
    return 'Mistério';
  }
  if (joined.includes('comedy')) return 'Comédia';
  if (joined.includes('adventure')) return 'Aventura';
  if (joined.includes('action')) return 'Ação';
  return ANIME_GENRES[0];
}

export function mapMalStatusToLibrary(code: number): GameStatus {
  switch (code) {
    case 1:
      return 'playing';
    case 2:
      return 'completed';
    case 3:
      return 'paused';
    case 4:
      return 'dropped';
    case 6:
    default:
      return 'wishlist';
  }
}

export function mapAniListStatusToLibrary(status?: string): GameStatus {
  switch ((status || '').toUpperCase()) {
    case 'CURRENT':
    case 'REPEATING':
      return 'playing';
    case 'COMPLETED':
      return 'completed';
    case 'PAUSED':
      return 'paused';
    case 'DROPPED':
      return 'dropped';
    case 'PLANNING':
    default:
      return 'wishlist';
  }
}

export function normalizeTenraiAnime(
  raw: Record<string, unknown>
): AnimeCatalogSearchResult | null {
  const malId = Number(raw.mal_id);
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  if (!Number.isInteger(malId) || malId <= 0 || !title) return null;

  const images = raw.images as
    | { jpg?: { large_image_url?: string; image_url?: string } }
    | undefined;
  const rawCover =
    images?.jpg?.large_image_url || images?.jpg?.image_url || '';
  const coverUrl =
    typeof rawCover === 'string' && rawCover.startsWith('https://')
      ? rawCover
      : '';
  if (!coverUrl) return null;

  const studios = Array.isArray(raw.studios)
    ? (raw.studios as Array<{ name?: string }>)
        .map((s) => (typeof s?.name === 'string' ? s.name.trim() : ''))
        .filter(Boolean)
    : [];
  const genres = Array.isArray(raw.genres)
    ? (raw.genres as Array<{ name?: string }>)
        .map((g) => (typeof g?.name === 'string' ? g.name.trim() : ''))
        .filter(Boolean)
    : [];

  const airedProp = raw.aired as
    | { prop?: { from?: { year?: number } }; from?: string }
    | undefined;
  const yearCandidate =
    typeof raw.year === 'number' && raw.year >= 1970 && raw.year <= 2032
      ? raw.year
      : typeof airedProp?.prop?.from?.year === 'number' &&
          airedProp.prop.from.year >= 1970 &&
          airedProp.prop.from.year <= 2032
        ? airedProp.prop.from.year
        : new Date().getFullYear();

  const episodes =
    typeof raw.episodes === 'number' &&
    Number.isInteger(raw.episodes) &&
    raw.episodes > 0
      ? raw.episodes
      : null;

  const score =
    typeof raw.score === 'number' && Number.isFinite(raw.score) && raw.score > 0
      ? Math.round(raw.score * 100) / 100
      : null;

  return {
    malId,
    title: title.slice(0, 120),
    titleJapanese:
      typeof raw.title_japanese === 'string' ? raw.title_japanese.trim() : null,
    coverUrl,
    thumbnailUrl:
      typeof images?.jpg?.image_url === 'string' &&
      images.jpg.image_url.startsWith('https://')
        ? images.jpg.image_url
        : coverUrl,
    studio: studios[0] || 'Anime Studio',
    genre: mapAnimeGenreToLibrary(genres),
    releaseYear: yearCandidate,
    totalEpisodes: episodes,
    score,
    summary: cleanHtmlEntities(
      typeof raw.synopsis === 'string' ? raw.synopsis : ''
    ).slice(0, 260),
    malUrl: `https://myanimelist.net/anime/${malId}`,
  };
}

export function mapSteamGenreToPt(
  rawGenres: Array<{ description?: string }>
): string {
  const joined = rawGenres
    .map((g) => (g.description || '').toLowerCase())
    .join(' ');
  if (joined.includes('rpg')) return 'RPG';
  if (joined.includes('estratégia') || joined.includes('strategy'))
    return 'Estratégia';
  if (joined.includes('aventura') || joined.includes('adventure'))
    return 'Aventura';
  if (joined.includes('ação') || joined.includes('action')) return 'Ação';
  if (joined.includes('indie')) return 'Indie';
  return GENRES[0];
}

export function parseSteamReleaseYear(dateStr?: string): number {
  if (!dateStr) return new Date().getFullYear();
  const match = dateStr.match(/\b(19[7-9]\d|20[0-3]\d)\b/);
  return match ? Number(match[1]) : new Date().getFullYear();
}

export function parseSteamProfileIdentifier(
  rawInput: string
): { kind: 'steamid64' | 'vanity'; value: string } | null {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > 160) return null;

  const profileUrlMatch = trimmed.match(
    /^https?:\/\/(?:www\.)?steamcommunity\.com\/profiles\/(\d{17})\/?/i
  );
  if (profileUrlMatch) {
    return { kind: 'steamid64', value: profileUrlMatch[1] };
  }

  const vanityUrlMatch = trimmed.match(
    /^https?:\/\/(?:www\.)?steamcommunity\.com\/id\/([a-zA-Z0-9_-]{2,40})\/?/i
  );
  if (vanityUrlMatch) {
    return { kind: 'vanity', value: vanityUrlMatch[1] };
  }

  if (/^\d{17}$/.test(trimmed)) {
    return { kind: 'steamid64', value: trimmed };
  }

  if (/^[a-zA-Z0-9_-]{2,40}$/.test(trimmed)) {
    return { kind: 'vanity', value: trimmed };
  }

  return null;
}

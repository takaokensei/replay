import { buildSteamHeroUrl, formatMalScore } from '@/src/lib/games-logic';

export interface HeroBackdropInput {
  selectedWallpaperUrl?: string | null;
  isAnime: boolean;
  animeBannerUrl?: string | null;
  animeWallpapers?: Array<{ url: string; aspect?: 'wide' | 'portrait' }> | null;
  gameWallpapers?: Array<{ url: string; aspect?: 'wide' | 'portrait' }> | null;
  coverUrl?: string | null;
  directSteamAppId?: number | null;
  steamHeroUrl?: string | null;
  steamFirstScreenshotUrl?: string | null;
  steamBackgroundUrl?: string | null;
}

export interface DetailKickerInput {
  developer?: string | null;
  releaseYear?: number | null;
  isAnime: boolean;
  metacriticScore?: number | null;
  malScore?: number | null;
}

export interface DetailKickerSegment {
  id: 'developer' | 'year' | 'metacritic' | 'mal';
  text: string;
  tabular?: boolean;
  testId?: string;
}

function isHttpUrl(url?: string | null): url is string {
  return Boolean(
    url && (url.startsWith('https://') || url.startsWith('http://'))
  );
}

/**
 * Resolves an ordered, deduplicated list of full-bleed hero backdrop candidates
 * for a game or anime detail page. Prioritizes explicit user HD wallpapers,
 * then official widescreen art (AniList banner / Steam library hero / Microsoft
 * Store SuperHeroArt / curated Wallhaven), before falling back to screenshots
 * or softened cover art.
 */
export function resolveHeroBackdropCandidates(
  input: HeroBackdropInput
): string[] {
  const list: string[] = [];
  const pushUnique = (url?: string | null) => {
    if (!url) return;
    const trimmed = url.trim();
    if (!trimmed || list.includes(trimmed)) return;
    list.push(trimmed);
  };

  if (input.selectedWallpaperUrl) {
    pushUnique(input.selectedWallpaperUrl);
  }

  if (input.isAnime) {
    pushUnique(input.animeBannerUrl);
    for (const wp of input.animeWallpapers ?? []) {
      if (wp.aspect !== 'portrait') {
        pushUnique(wp.url);
      }
    }
    if (isHttpUrl(input.coverUrl)) {
      pushUnique(input.coverUrl);
    }
    return list;
  }

  if (input.directSteamAppId) {
    pushUnique(buildSteamHeroUrl(input.directSteamAppId));
  }
  pushUnique(input.steamHeroUrl);
  for (const wp of input.gameWallpapers ?? []) {
    if (wp.aspect !== 'portrait') {
      pushUnique(wp.url);
    }
  }
  pushUnique(input.steamFirstScreenshotUrl);
  pushUnique(input.steamBackgroundUrl);
  if (list.length === 0 && isHttpUrl(input.coverUrl)) {
    pushUnique(input.coverUrl);
  }
  return list;
}

/**
 * Determines whether the currently active hero image is a true widescreen banner
 * (rendered sharp) vs. a portrait cover fallback (softened atmospherically).
 */
export function isWideHeroBackdrop(params: {
  isAnime: boolean;
  activeHeroUrl: string | null;
  selectedWallpaperUrl?: string | null;
  coverUrl?: string | null;
}): boolean {
  if (!params.activeHeroUrl) return false;
  if (
    params.selectedWallpaperUrl &&
    params.activeHeroUrl === params.selectedWallpaperUrl
  ) {
    return true;
  }
  if (params.coverUrl && params.activeHeroUrl === params.coverUrl) {
    return false;
  }
  return true;
}

/**
 * Builds clean, zero-pill editorial kicker metadata segments separated by middle dots.
 */
export function buildDetailKickerSegments(
  input: DetailKickerInput
): DetailKickerSegment[] {
  const segments: DetailKickerSegment[] = [];
  const dev = input.developer?.trim();
  if (dev) {
    segments.push({ id: 'developer', text: dev });
  }
  if (
    typeof input.releaseYear === 'number' &&
    Number.isFinite(input.releaseYear) &&
    input.releaseYear > 0
  ) {
    segments.push({
      id: 'year',
      text: String(input.releaseYear),
      tabular: true,
    });
  }

  if (
    !input.isAnime &&
    typeof input.metacriticScore === 'number' &&
    input.metacriticScore > 0
  ) {
    segments.push({
      id: 'metacritic',
      text: `Metacritic ${Math.round(input.metacriticScore)}`,
      tabular: true,
    });
  } else if (input.isAnime) {
    const malText = formatMalScore(input.malScore);
    if (malText) {
      segments.push({
        id: 'mal',
        text: `MAL ${malText}`,
        tabular: true,
        testId: 'anime-mal-score',
      });
    }
  }

  return segments;
}

/**
 * Safe wrap-around index stepping for fullscreen screenshot / artwork lightbox.
 */
export function stepGalleryIndex(
  currentIndex: number | null,
  delta: number,
  total: number
): number | null {
  if (currentIndex === null || total <= 0) return null;
  const normalized = ((currentIndex + delta) % total + total) % total;
  return normalized;
}

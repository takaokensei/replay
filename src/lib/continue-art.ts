import {
  buildSteamHeaderFallbackUrl,
  buildSteamHeroUrl,
  extractSteamAppId,
  getItemMediaType,
  type GameItem,
} from './games-logic';

export interface ContinueArtworkSources {
  primaryWidescreenUrl: string | null;
  secondaryWidescreenUrl: string | null;
  fallbackCoverUrl: string | null;
}

export interface ResolveContinueArtOptions {
  selectedWallpaperUrl?: string | null;
  animeBannerUrl?: string | null;
}

function normalizeUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith('sleeve:')) return null;
  return trimmed;
}

/**
 * Resolves the prioritized widescreen 16:9 artwork cascade for the unified
 * Apple TV-style Continue Playing / Continue Watching shelf.
 *
 * Priority:
 * 1. User-selected HD wallpaper (if configured for this title)
 * 2. Official widescreen art: AniList/MAL banner (anime) or Steam library_hero.jpg (games)
 * 3. Secondary widescreen fallback: Steam header.jpg (games)
 * 4. Standard coverUrl (framed cleanly with top-weighted crop when no widescreen art exists)
 */
export function resolveContinueWidescreenArt(
  item: Pick<GameItem, 'coverUrl' | 'mediaType'>,
  options: ResolveContinueArtOptions = {}
): ContinueArtworkSources {
  const isAnime = getItemMediaType(item) === 'anime';
  const coverUrl = normalizeUrl(item.coverUrl);
  const selectedWallpaper = normalizeUrl(options.selectedWallpaperUrl);
  const animeBanner = normalizeUrl(options.animeBannerUrl);

  const candidates: string[] = [];
  const pushUnique = (url: string | null) => {
    if (url && !candidates.includes(url)) {
      candidates.push(url);
    }
  };

  pushUnique(selectedWallpaper);

  if (isAnime) {
    pushUnique(animeBanner);
  } else if (coverUrl) {
    const appId = extractSteamAppId(coverUrl);
    if (appId) {
      pushUnique(buildSteamHeroUrl(appId));
      pushUnique(buildSteamHeaderFallbackUrl(coverUrl));
    }
  }

  return {
    primaryWidescreenUrl: candidates[0] ?? null,
    secondaryWidescreenUrl: candidates[1] ?? null,
    fallbackCoverUrl: coverUrl,
  };
}

export interface ContinueProgressSummary {
  /** Bounded 0..100 ratio when a real denominator exists; null when unbounded (never fabricated). */
  percent: number | null;
  /** Completed goals count for games with personal goals. */
  completedGoals: number;
  totalGoals: number;
}

/**
 * Computes honest, deterministic completion progress for Continue shelf cards.
 * Never invents arbitrary percentages when a game has no goals or bounded denominator.
 */
export function computeContinueProgress(
  item: Pick<
    GameItem,
    'mediaType' | 'status' | 'episodesWatched' | 'totalEpisodes' | 'goals'
  >
): ContinueProgressSummary {
  const isAnime = getItemMediaType(item) === 'anime';
  const goals = Array.isArray(item.goals) ? item.goals : [];
  const totalGoals = goals.length;
  const completedGoals = goals.filter((g) => g.completed).length;

  if (isAnime) {
    const watched = Math.max(0, item.episodesWatched ?? 0);
    const total = item.totalEpisodes ?? null;
    if (total && total > 0) {
      const raw = Math.min(100, Math.round((watched / total) * 100));
      const percent = watched > 0 ? Math.max(4, raw) : 0;
      return { percent, completedGoals, totalGoals };
    }
    return { percent: null, completedGoals, totalGoals };
  }

  if (totalGoals > 0) {
    const raw = Math.min(100, Math.round((completedGoals / totalGoals) * 100));
    const percent = completedGoals > 0 ? Math.max(6, raw) : 0;
    return { percent, completedGoals, totalGoals };
  }

  if (item.status === 'completed') {
    return { percent: 100, completedGoals, totalGoals };
  }

  return { percent: null, completedGoals, totalGoals };
}

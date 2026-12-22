/**
 * Pure, deterministic wallpaper curation & relevance filtering for REPLAY.
 *
 * Eliminates multi-anime crossover collages (e.g. "Waifu", all-stars grids),
 * low-resolution thumbnails, portrait crops, and unrelated fanart by inspecting
 * exact title aliases, lead character names, Wallhaven tag metadata, and
 * resolution/aspect constraints.
 */

export interface WallhavenTagInfo {
  name?: string | null;
  alias?: string | null;
  category?: string | null;
}

export interface WallhavenCandidate {
  id: string;
  path: string;
  width: number | null;
  height: number | null;
  tags?: WallhavenTagInfo[];
  favorites?: number;
  views?: number;
}

export interface WallpaperCandidateEvaluation {
  accepted: boolean;
  reason?: string;
  relevanceScore: number;
  matchedTag?: string;
}

const BLOCKED_TAG_PATTERNS: RegExp[] = [
  /\bcrossover\b/i,
  /\bcollage\b/i,
  /\bmashup\b/i,
  /\bwaifu\b/i,
  /\bmeme\b/i,
  /\bparody\b/i,
  /\bcompilation\b/i,
  /\ball[\s-]*stars?\b/i,
  /\bmultiple\s+(?:anime|series|franchises)\b/i,
  /\bvarious\s+anime\b/i,
  /\bwallpaper\s+dump\b/i,
  /\btier\s*list\b/i,
  /\btypography\b/i,
  /\bquote\b/i,
  /\blogo\b/i,
  /\btext\s+only\b/i,
  /\bsimple\s+background\b/i,
  /\bwhite\s+background\b/i,
  /\bmanga\s+cap\b/i,
  /\bmanga\s+panel\b/i,
  /\bscreenshot\s+collage\b/i,
];

const SERIES_CATEGORY_PATTERNS = [
  /anime\s*&\s*manga/i,
  /series/i,
  /franchise/i,
  /games/i,
  /movies/i,
  /tv/i,
];

const GENERIC_NON_SERIES_TAGS = new Set([
  'anime',
  'anime girls',
  'anime boys',
  'anime girl',
  'anime boy',
  'manga',
  'digital art',
  'illustration',
  'artwork',
  'fanart',
  'fan art',
  '2d',
  'cg',
  'hd',
  '4k',
  'landscape',
  'scenery',
  'fantasy',
  'sci fi',
  'action',
  'sword',
  'swords',
  'sky',
  'clouds',
  'sunset',
  'night',
  'city',
  'forest',
  'water',
  'fire',
  'light',
  'glowing',
  'dark',
  'minimalism',
  'original',
  'original characters',
  'long hair',
  'short hair',
  'blonde',
  'brunette',
  'black hair',
  'blue eyes',
  'red eyes',
  'looking at viewer',
  'portrait display',
  'widescreen',
  'ultrawide',
  'wallpaper',
  'visual novel',
  'light novel',
  'ova',
  'movie',
]);

export function normalizeWallpaperToken(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanAnimeSearchTitle(rawTitle: string): string {
  return rawTitle
    .replace(/\b(season|part|cour|ova|ona|movie|special|final season|the movie)\s*\d*/gi, '')
    .replace(/\b(ii|iii|iv|v|2nd|3rd|4th)\b$/gi, '')
    .replace(/[:;!?()[\]–—]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 64);
}

/**
 * Extracts normalized title aliases for an anime so tag verification recognizes
 * English, Romaji, base franchise prefix (before `:`), and official synonyms.
 */
export function buildAnimeTitleAliases(titles: {
  english?: string | null;
  romaji?: string | null;
  native?: string | null;
  synonyms?: Array<string | null | undefined> | null;
  fallback?: string | null;
}): string[] {
  const rawList = [
    titles.english,
    titles.romaji,
    titles.fallback,
    ...(titles.synonyms ?? []),
  ];

  const aliases = new Set<string>();

  for (const raw of rawList) {
    if (!raw || typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;

    const fullNorm = normalizeWallpaperToken(trimmed);
    if (fullNorm.length >= 3) {
      aliases.add(fullNorm);
    }

    const cleaned = normalizeWallpaperToken(cleanAnimeSearchTitle(trimmed));
    if (cleaned.length >= 3) {
      aliases.add(cleaned);
    }

    // Franchise root before colon or dash (e.g. "Sword Art Online: Alicization" -> "sword art online")
    const colonRoot = trimmed.split(/[:–—-]/)[0]?.trim();
    if (colonRoot) {
      const rootNorm = normalizeWallpaperToken(cleanAnimeSearchTitle(colonRoot));
      if (rootNorm.length >= 4) {
        aliases.add(rootNorm);
      }
    }
  }

  return Array.from(aliases);
}

/**
 * Builds a high-precision Wallhaven query with quoted title matching and explicit
 * negative terms that exclude crossover collages, meme edits, and text logos.
 */
export function buildPrecisionWallhavenQuery(primaryTitle: string): string {
  const cleaned = cleanAnimeSearchTitle(primaryTitle).replace(/"+/g, '').trim();
  if (cleaned.length < 2) return '';
  const exclusions =
    '-crossover -collage -mashup -waifu -meme -text -logo -typography -compilation -allstars';
  return `"${cleaned}" ${exclusions}`;
}

/**
 * Verifies desktop widescreen HD+ dimensions (min 1280x720, landscape aspect ratio).
 */
export function isHighResLandscapeDimensions(
  width: number | null | undefined,
  height: number | null | undefined
): boolean {
  if (
    typeof width !== 'number' ||
    typeof height !== 'number' ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return false;
  }
  if (width < 1280 || height < 720) {
    return false;
  }
  const ratio = width / height;
  return ratio >= 1.42 && ratio <= 3.6;
}

function matchesAnyTarget(normalizedText: string, targets: readonly string[]): boolean {
  if (!normalizedText || normalizedText.length < 3) return false;
  for (const target of targets) {
    if (!target || target.length < 3) continue;
    if (normalizedText === target) return true;
    // Allow substring match when the matching phrase is specific (>= 5 chars)
    if (target.length >= 5 && normalizedText.includes(target)) return true;
    if (normalizedText.length >= 5 && target.includes(normalizedText)) return true;
  }
  return false;
}

function isLikelySeriesTag(tag: WallhavenTagInfo, normalizedName: string): boolean {
  if (!normalizedName || GENERIC_NON_SERIES_TAGS.has(normalizedName)) return false;
  const cat = (tag.category ?? '').trim();
  if (!cat) return false;
  return SERIES_CATEGORY_PATTERNS.some((re) => re.test(cat));
}

/**
 * Evaluates a Wallhaven candidate with its tag metadata against the target anime's
 * aliases and lead character names. Hard-rejects low-res images, crossover collages,
 * multi-franchise group walls, and unrelated fanart.
 */
export function evaluateWallhavenCandidate(
  candidate: WallhavenCandidate,
  targetAliases: readonly string[],
  characterNames: readonly string[] = []
): WallpaperCandidateEvaluation {
  if (!isHighResLandscapeDimensions(candidate.width, candidate.height)) {
    return {
      accepted: false,
      reason: 'low_res_or_non_widescreen',
      relevanceScore: 0,
    };
  }

  const normalizedAliases = targetAliases
    .map(normalizeWallpaperToken)
    .filter((t) => t.length >= 3);
  const normalizedChars = characterNames
    .map(normalizeWallpaperToken)
    .filter((t) => t.length >= 4);

  const tags = Array.isArray(candidate.tags) ? candidate.tags : [];

  // Require tag inspection when tags were loaded; reject spam-tagged collages (> 24 tags)
  if (tags.length > 24) {
    return {
      accepted: false,
      reason: 'spam_tagged_collage',
      relevanceScore: 0,
    };
  }

  let matchedSeriesTag: string | undefined;
  let matchedCharacterTag: string | undefined;
  let unrelatedSeriesCount = 0;

  for (const tag of tags) {
    const rawName = (tag.name ?? '').trim();
    const rawAlias = (tag.alias ?? '').trim();
    const combinedRaw = `${rawName} ${rawAlias}`.trim();
    if (!combinedRaw) continue;

    // 1. Hard-block collage / crossover / waifu / meme / text tags
    if (BLOCKED_TAG_PATTERNS.some((re) => re.test(combinedRaw))) {
      return {
        accepted: false,
        reason: `blocked_tag:${rawName || rawAlias}`,
        relevanceScore: 0,
      };
    }

    const normName = normalizeWallpaperToken(rawName);
    const normAlias = normalizeWallpaperToken(rawAlias);

    const hitsTitle =
      matchesAnyTarget(normName, normalizedAliases) ||
      matchesAnyTarget(normAlias, normalizedAliases);
    if (hitsTitle) {
      matchedSeriesTag = matchedSeriesTag ?? (rawName || rawAlias);
      continue;
    }

    const hitsChar =
      matchesAnyTarget(normName, normalizedChars) ||
      matchesAnyTarget(normAlias, normalizedChars);
    if (hitsChar) {
      matchedCharacterTag = matchedCharacterTag ?? (rawName || rawAlias);
      continue;
    }

    // 2. Count unrelated anime/franchise tags (catches multi-anime crossovers!)
    if (isLikelySeriesTag(tag, normName)) {
      unrelatedSeriesCount += 1;
    }
  }

  // Reject any multi-series crossover (2+ unrelated franchises in the same wallpaper)
  if (unrelatedSeriesCount >= 2) {
    return {
      accepted: false,
      reason: 'multi_series_crossover',
      relevanceScore: 0,
    };
  }

  // If tags were inspected and neither the anime title nor any main character matched, reject
  if (tags.length > 0 && !matchedSeriesTag && !matchedCharacterTag) {
    return {
      accepted: false,
      reason: 'no_title_or_character_match',
      relevanceScore: 0,
    };
  }

  // If there is 1 unrelated series tag AND no direct title tag match, reject (false crossover)
  if (unrelatedSeriesCount >= 1 && !matchedSeriesTag) {
    return {
      accepted: false,
      reason: 'unrelated_series_mismatch',
      relevanceScore: 0,
    };
  }

  // Score accepted candidate cleanly
  const width = candidate.width ?? 1920;
  const height = candidate.height ?? 1080;
  const ratio = width / height;

  let score = 68;
  if (matchedSeriesTag) score += 16;
  else if (matchedCharacterTag) score += 8;

  if (width >= 3840 && height >= 2160) score += 12;
  else if (width >= 2560 && height >= 1440) score += 9;
  else if (width >= 1920 && height >= 1080) score += 6;

  if (ratio >= 1.68 && ratio <= 1.88) score += 4;
  if (unrelatedSeriesCount === 1) score -= 12;
  if (tags.length > 14) score -= 6;

  return {
    accepted: true,
    relevanceScore: Math.max(50, Math.min(99, Math.round(score))),
    matchedTag: matchedSeriesTag ?? matchedCharacterTag,
  };
}

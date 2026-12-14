import type { GameItem } from './games-logic.ts';
import type { TasteVibeId, UserTasteProfileSeed } from './onboarding.ts';

export type RecommendationMoodId =
  | 'dna_hidden_gems'
  | 'fresh_contrast'
  | 'short_complete'
  | 'recent_seasonal'
  | 'movies'
  | 'custom';

export type CuratorQuickFilterId =
  | 'no_isekai'
  | 'under_13'
  | 'high_rated'
  | 'classic_era'
  | 'movies_only';

export interface ConciergeFeedbackItem {
  anilistId: number;
  malId?: number | null;
  title: string;
  reason: 'already_watched' | 'not_interested';
  genres?: string[];
  tags?: string[];
  createdAt: string;
}

export interface HardExclusionIndex {
  malIds: Set<number>;
  anilistIds: Set<number>;
  normalizedTitles: Set<string>;
  franchiseRoots: Set<string>;
}

export interface HierarchicalTasteProfile {
  totalAnimeInLibrary: number;
  watchedCount: number;
  enduringDna: {
    topFavorites: Array<{
      title: string;
      malId?: number;
      rating?: number;
      genre: string;
      studio?: string;
    }>;
    weightedGenres: Array<{ genre: string; weight: number }>;
    recurringStudios: string[];
    onboardingVibes: TasteVibeId[];
    pacingPreference: UserTasteProfileSeed['pacingPreference'];
    avoidSpoilers: boolean;
  };
  currentMomentum: Array<{
    title: string;
    malId?: number;
    genre: string;
    episodesWatched?: number;
  }>;
  negativePreferences: {
    droppedTitles: string[];
    dislikedGenres: string[];
    blockedTagsFromFeedback: string[];
  };
}

export interface PromptConstraints {
  includeGenres: string[];
  excludeTags: string[];
  excludeGenres: string[];
  preferredFormat: 'MOVIE' | 'TV' | 'ANY';
  maxEpisodes?: number;
  minYear?: number;
  maxYear?: number;
  minScore?: number;
  referenceTitle?: string;
  preferHiddenGems: boolean;
  wantRecentSeasonal: boolean;
}

export interface AnimeCandidate {
  anilistId: number;
  malId: number | null;
  title: string;
  englishTitle?: string | null;
  nativeTitle?: string | null;
  coverUrl: string;
  bannerUrl?: string | null;
  format?: string | null;
  episodes?: number | null;
  seasonYear?: number | null;
  averageScore?: number | null;
  popularity?: number | null;
  genres: string[];
  tags: Array<{ name: string; rank: number }>;
  studios: string[];
  synopsis: string;
  siteUrl?: string | null;
  graphVoteWeight: number;
  recommendedBySeeds: string[];
  source: 'graph' | 'discovery' | 'web';
}

export interface ScoredAnimeCandidate extends AnimeCandidate {
  hybridScore: number;
}

export interface AiRecommendationPick {
  anilistId: number;
  matchScore: number;
  headline: string;
  whyItFits: string;
  connectedTo: string[];
  vibeTags: string[];
}

export interface VerifiedRecommendationCard {
  anilistId: number;
  malId: number | null;
  title: string;
  coverUrl: string;
  bannerUrl?: string | null;
  format?: string | null;
  episodes?: number | null;
  seasonYear?: number | null;
  averageScore?: number | null;
  genres: string[];
  studios: string[];
  synopsis: string;
  siteUrl?: string | null;
  matchScore: number;
  headline: string;
  whyItFits: string;
  connectedTo: string[];
  vibeTags: string[];
  source: 'graph' | 'discovery' | 'web';
}

const FEEDBACK_STORAGE_PREFIX = 'replay:concierge-feedback:v1:';

export function normalizeAnimeTitleForExclusion(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractFranchiseRootKey(raw: string): string {
  const normalized = normalizeAnimeTitleForExclusion(raw)
    .replace(
      /\b(season\s*\d+|\d+(st|nd|rd|th)\s*season|part\s*\d+|cour\s*\d+|final\s*season|the\s*final|the\s*movie|movie\s*\d*|ova|ona|specials?|recap|ii|iii|iv|v)\b/g,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
  // Only return a franchise root if it has meaningful specificity (>= 5 chars)
  return normalized.length >= 5 ? normalized : '';
}

export function parseAnimeExternalId(
  externalId: string | number | null | undefined
): { source: 'mal' | 'anilist'; id: number } | null {
  if (typeof externalId === 'number' && Number.isInteger(externalId) && externalId > 0) {
    return { source: 'mal', id: externalId };
  }
  if (typeof externalId !== 'string') return null;
  const trimmed = externalId.trim().toLowerCase();
  if (!trimmed) return null;
  const anilistMatch = trimmed.match(/^anilist[:\-_](\d+)$/);
  if (anilistMatch) {
    const id = Number(anilistMatch[1]);
    return Number.isInteger(id) && id > 0 ? { source: 'anilist', id } : null;
  }
  const malMatch = trimmed.match(/^(?:mal[:\-_])?(\d+)$/);
  if (malMatch) {
    const id = Number(malMatch[1]);
    return Number.isInteger(id) && id > 0 ? { source: 'mal', id } : null;
  }
  return null;
}

export function buildHardExclusionIndex(
  library: readonly GameItem[],
  feedback: readonly ConciergeFeedbackItem[] = []
): HardExclusionIndex {
  const malIds = new Set<number>();
  const anilistIds = new Set<number>();
  const normalizedTitles = new Set<string>();
  const franchiseRoots = new Set<string>();

  for (const item of library) {
    if (item.mediaType !== 'anime') continue;
    const parsed = parseAnimeExternalId(item.externalId);
    if (parsed) {
      if (parsed.source === 'anilist') {
        anilistIds.add(parsed.id);
      } else {
        malIds.add(parsed.id);
      }
    }
    const norm = normalizeAnimeTitleForExclusion(item.title);
    if (norm) normalizedTitles.add(norm);
    const root = extractFranchiseRootKey(item.title);
    if (root) franchiseRoots.add(root);
  }

  for (const fb of feedback) {
    if (fb.anilistId > 0) anilistIds.add(fb.anilistId);
    if (fb.malId && fb.malId > 0) malIds.add(fb.malId);
    const norm = normalizeAnimeTitleForExclusion(fb.title);
    if (norm) normalizedTitles.add(norm);
    if (fb.reason === 'already_watched') {
      const root = extractFranchiseRootKey(fb.title);
      if (root) franchiseRoots.add(root);
    }
  }

  return { malIds, anilistIds, normalizedTitles, franchiseRoots };
}

export function buildHierarchicalTasteProfile(
  library: readonly GameItem[],
  onboardingTaste?: UserTasteProfileSeed | null,
  feedback: readonly ConciergeFeedbackItem[] = []
): HierarchicalTasteProfile {
  const animeItems = library.filter((item) => item.mediaType === 'anime');
  const watchedCount = animeItems.filter(
    (item) => item.status === 'completed' || item.status === 'playing'
  ).length;

  // 1. Long-term enduring DNA (favorites + high ratings)
  const positiveItems = animeItems
    .filter(
      (item) =>
        item.isFavorite ||
        (typeof item.rating === 'number' && item.rating >= 4) ||
        (item.status === 'completed' && item.rating == null)
    )
    .sort((a, b) => {
      const scoreA = (a.isFavorite ? 10 : 0) + (a.rating ?? 3.5);
      const scoreB = (b.isFavorite ? 10 : 0) + (b.rating ?? 3.5);
      return scoreB - scoreA;
    });

  const genreWeights = new Map<string, number>();
  const studioCounts = new Map<string, number>();

  for (const item of positiveItems.slice(0, 140)) {
    const weight = (item.isFavorite ? 3 : 1) * ((item.rating ?? 3.5) / 3.5);
    if (item.genre) {
      genreWeights.set(item.genre, (genreWeights.get(item.genre) ?? 0) + weight);
    }
    if (item.developer) {
      const studio = item.developer.trim();
      if (studio && studio.toLowerCase() !== 'myanimelist') {
        studioCounts.set(studio, (studioCounts.get(studio) ?? 0) + weight);
      }
    }
  }

  const weightedGenres = [...genreWeights.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([genre, weight]) => ({ genre, weight: Math.round(weight * 10) / 10 }));

  const recurringStudios = [...studioCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([studio]) => studio);

  const topFavorites = positiveItems.slice(0, 18).map((item) => {
    const parsed = parseAnimeExternalId(item.externalId);
    return {
      title: item.title,
      malId: parsed?.source === 'mal' ? parsed.id : undefined,
      rating: item.rating ?? undefined,
      genre: item.genre,
      studio: item.developer,
    };
  });

  // 2. Short-term momentum (currently watching, most recently updated)
  const currentMomentum = animeItems
    .filter((item) => item.status === 'playing')
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
    .slice(0, 8)
    .map((item) => {
      const parsed = parseAnimeExternalId(item.externalId);
      return {
        title: item.title,
        malId: parsed?.source === 'mal' ? parsed.id : undefined,
        genre: item.genre,
        episodesWatched: item.episodesWatched,
      };
    });

  // 3. Explicit negative preferences (dropped + low ratings + dismissed feedback)
  const negativeItems = animeItems.filter(
    (item) =>
      item.status === 'dropped' ||
      (typeof item.rating === 'number' && item.rating <= 2)
  );
  const droppedTitles = negativeItems.slice(0, 18).map((item) => item.title);

  const negativeGenreCounts = new Map<string, number>();
  for (const item of negativeItems) {
    if (item.genre) {
      negativeGenreCounts.set(item.genre, (negativeGenreCounts.get(item.genre) ?? 0) + 1);
    }
  }

  const blockedTagCounts = new Map<string, number>();
  for (const fb of feedback) {
    if (fb.reason !== 'not_interested') continue;
    for (const g of fb.genres ?? []) {
      negativeGenreCounts.set(g, (negativeGenreCounts.get(g) ?? 0) + 1);
    }
    for (const tag of fb.tags ?? []) {
      blockedTagCounts.set(tag, (blockedTagCounts.get(tag) ?? 0) + 1);
    }
  }

  const topPositiveGenres = new Set(weightedGenres.slice(0, 3).map((g) => g.genre));
  const dislikedGenres = [...negativeGenreCounts.entries()]
    .filter(([g, count]) => count >= 2 && !topPositiveGenres.has(g))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([g]) => g);

  const blockedTagsFromFeedback = [...blockedTagCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([tag]) => tag);

  return {
    totalAnimeInLibrary: animeItems.length,
    watchedCount,
    enduringDna: {
      topFavorites,
      weightedGenres,
      recurringStudios,
      onboardingVibes: onboardingTaste?.favoriteVibes ?? [],
      pacingPreference: onboardingTaste?.pacingPreference ?? 'any',
      avoidSpoilers: onboardingTaste?.avoidSpoilers ?? true,
    },
    currentMomentum,
    negativePreferences: {
      droppedTitles,
      dislikedGenres,
      blockedTagsFromFeedback,
    },
  };
}

const NEGATIVE_TERM_MAP: Array<{ pattern: RegExp; tags: string[]; genres: string[] }> = [
  { pattern: /\b(sem|no|not|without|nada\s+de|evite|evitar)\s+isekai\b/i, tags: ['Isekai'], genres: [] },
  { pattern: /\b(sem|no|not|without|nada\s+de|evite|evitar)\s+(ecchi|fanservice|fan\s*service)\b/i, tags: ['Ecchi'], genres: ['Ecchi'] },
  { pattern: /\b(sem|no|not|without|nada\s+de|evite|evitar)\s+(har[eé]m|harem)\b/i, tags: ['Harem', 'Male Harem', 'Female Harem'], genres: [] },
  { pattern: /\b(sem|no|not|without|nada\s+de|evite|evitar)\s+mecha\b/i, tags: ['Mecha'], genres: ['Mecha'] },
  { pattern: /\b(sem|no|not|without|nada\s+de|evite|evitar)\s+(romance|rom[aâ]ntico)\b/i, tags: ['Romance'], genres: ['Romance'] },
  { pattern: /\b(sem|no|not|without|nada\s+de|evite|evitar)\s+(com[eé]dia|comedy)\b/i, tags: [], genres: ['Comedy'] },
  { pattern: /\b(sem|no|not|without|nada\s+de|evite|evitar)\s+(terror|horror|gore)\b/i, tags: ['Gore'], genres: ['Horror'] },
  { pattern: /\b(sem|no|not|without|nada\s+de|evite|evitar)\s+(esporte|sports?)\b/i, tags: [], genres: ['Sports'] },
  { pattern: /\b(sem|no|not|without|nada\s+de|evite|evitar)\s+(slice\s+of\s+life|escolar|school)\b/i, tags: ['School'], genres: ['Slice of Life'] },
  { pattern: /\b(sem|no|not|without|nada\s+de|evite|evitar)\s+(sh[oō]unen|shonen)\b/i, tags: ['Shounen'], genres: [] },
  { pattern: /\b(sem|no|not|without|nada\s+de|evite|evitar)\s+(melodrama|trag[eé]dia)\b/i, tags: ['Tragedy'], genres: [] },
];

const POSITIVE_GENRE_RULES: Array<{ pattern: RegExp; genres: string[] }> = [
  { pattern: /\b(psicol[oó]gic[oa]|psychological|mind\s*games?)\b/i, genres: ['Psychological'] },
  { pattern: /\b(suspense|thriller|tens[aã]o)\b/i, genres: ['Thriller', 'Mystery'] },
  { pattern: /\b(mist[eé]rio|mystery|detetive|investiga[cç][aã]o|noir)\b/i, genres: ['Mystery'] },
  { pattern: /\b(fantasia|fantasy|medieval|magia|dark\s+fantasy)\b/i, genres: ['Fantasy'] },
  { pattern: /\b(sci-?fi|fic[cç][aã]o\s+cient[ií]fica|cyberpunk|espacial|space\s+opera|futurist[ai])\b/i, genres: ['Sci-Fi'] },
  { pattern: /\b(slice\s+of\s+life|cotidiano|calmo|relaxante|cozy|iyashikei|confort[aá]vel)\b/i, genres: ['Slice of Life'] },
  { pattern: /\b(drama|emocionante|profundo|maduro|introspectivo)\b/i, genres: ['Drama'] },
  { pattern: /\b(romance|rom[aâ]ntic[oa])\b/i, genres: ['Romance'] },
  { pattern: /\b(a[cç][aã]o|action|luta|batalha|sakuga)\b/i, genres: ['Action'] },
  { pattern: /\b(com[eé]dia|comedy|engra[cç]ad[oa]|humor)\b/i, genres: ['Comedy'] },
  { pattern: /\b(terror|horror|sombrio|macabro)\b/i, genres: ['Horror'] },
  { pattern: /\b(esporte|esportes|sports?)\b/i, genres: ['Sports'] },
  { pattern: /\b(aventura|adventure|jornada|explora[cç][aã]o)\b/i, genres: ['Adventure'] },
  { pattern: /\b(m[uú]sica|musical|banda|jazz)\b/i, genres: ['Music'] },
  { pattern: /\b(mecha|rob[oô]s?)\b/i, genres: ['Mecha'] },
  { pattern: /\b(sobrenatural|supernatural|oculto)\b/i, genres: ['Supernatural'] },
];

export function extractReferenceTitleFromPrompt(prompt: string): string | undefined {
  const match =
    /(?:parecid[oa]s?\s+com|similar\s+to|na\s+pegada\s+de|no\s+estilo\s+de|tipo|como|like)\s+["""«]?([^,.;!?()]+?)["""»]?(?=\s+(?:sem|mas|com\s+menos|at[eé]|under|no|without|e\s+sem)\b|[,.;!?()]|$)/i.exec(
      prompt
    );
  if (!match?.[1]) return undefined;
  const cleaned = match[1]
    .replace(/\b(um|uma|o|a|os|as|animes?)\s+/i, '')
    .trim()
    .slice(0, 80);
  return cleaned.length >= 3 ? cleaned : undefined;
}

export function parseNegativeConstraintsFromPrompt(
  prompt: string,
  mood: RecommendationMoodId,
  quickFilters: readonly CuratorQuickFilterId[] = []
): PromptConstraints {
  const excludeTags = new Set<string>();
  const excludeGenres = new Set<string>();

  for (const rule of NEGATIVE_TERM_MAP) {
    if (rule.pattern.test(prompt)) {
      rule.tags.forEach((t) => excludeTags.add(t));
      rule.genres.forEach((g) => excludeGenres.add(g));
    }
  }

  // Strip negated clauses before extracting positive genres so "sem romance" never adds "Romance"
  const positiveText = prompt.replace(
    /\b(sem|no|not|without|nada\s+de|evite|evitar)\s+[a-zA-ZÀ-ÿ\s-]{2,26}/gi,
    ' '
  );
  const includeGenres = new Set<string>();
  for (const rule of POSITIVE_GENRE_RULES) {
    if (rule.pattern.test(positiveText)) {
      for (const genre of rule.genres) {
        if (!excludeGenres.has(genre)) {
          includeGenres.add(genre);
        }
      }
    }
  }

  let preferredFormat: 'MOVIE' | 'TV' | 'ANY' =
    mood === 'movies' ||
    quickFilters.includes('movies_only') ||
    /\b(filme|filmes|longa|longas|movie|movies|cinema)\b/i.test(positiveText)
      ? 'MOVIE'
      : 'ANY';

  let maxEpisodes: number | undefined;
  const explicitEpMatch =
    /\b(?:at[eé]|menos\s+de|under|max|no\s+m[aá]ximo)\s*(\d{1,2})\s*(?:eps?|epis[oó]dios?|episodes?)\b/i.exec(
      prompt
    );
  if (explicitEpMatch) {
    const parsedEp = Number(explicitEpMatch[1]);
    if (Number.isInteger(parsedEp) && parsedEp >= 1 && parsedEp <= 52) {
      maxEpisodes = parsedEp;
    }
  } else if (/\b(1\s*cour|12\s*eps?|13\s*eps?)\b/i.test(prompt)) {
    maxEpisodes = 13;
  } else if (
    mood === 'short_complete' ||
    /\b(curto|curtos|24\s*eps?|fechado|short|mini\s*s[eé]rie|sem\s+shonen\s+longo)\b/i.test(
      prompt
    )
  ) {
    maxEpisodes = 26;
  }

  const wantRecentSeasonal =
    mood === 'recent_seasonal' ||
    /\b(recente|recentes|novo|novos|temporada|2024|2025|2026|estreia|lan[cç]amento|seasonal)\b/i.test(
      prompt
    );

  let minYear: number | undefined = wantRecentSeasonal ? 2023 : undefined;
  let maxYear: number | undefined;

  if (/\b(anos\s*80|80s)\b/i.test(prompt)) {
    minYear = 1980;
    maxYear = 1989;
  } else if (/\b(anos\s*90|90s)\b/i.test(prompt)) {
    minYear = 1990;
    maxYear = 1999;
  } else if (/\b(anos\s*2000|2000s)\b/i.test(prompt)) {
    minYear = 2000;
    maxYear = 2009;
  } else if (/\b(cl[aá]ssic[oa]s?|retr[oô]|old\s*school|antig[oa]s?)\b/i.test(prompt)) {
    maxYear = 2009;
  }

  let minScore: number | undefined =
    /\b(obra[\s-]prima|masterpiece|aclamad[oa]s?|nota\s*(?:alta|8|9)|top\s+rated)\b/i.test(
      prompt
    )
      ? 78
      : undefined;

  // Apply explicit UI quick filters cleanly
  if (quickFilters.includes('no_isekai')) {
    excludeTags.add('Isekai');
  }
  if (quickFilters.includes('under_13')) {
    maxEpisodes = maxEpisodes ? Math.min(maxEpisodes, 13) : 13;
  }
  if (quickFilters.includes('high_rated')) {
    minScore = Math.max(minScore ?? 0, 78);
  }
  if (quickFilters.includes('classic_era')) {
    maxYear = maxYear ? Math.min(maxYear, 2010) : 2010;
    minYear = undefined;
  }
  if (quickFilters.includes('movies_only')) {
    preferredFormat = 'MOVIE';
  }

  const preferHiddenGems =
    mood === 'dna_hidden_gems' ||
    /\b(escondid|obscur|menos\s+conhecid|hidden\s+gem|underrated|cult|fora\s+do\s+radar)\b/i.test(
      prompt
    );

  const referenceTitle = extractReferenceTitleFromPrompt(prompt);

  return {
    includeGenres: [...includeGenres],
    excludeTags: [...excludeTags],
    excludeGenres: [...excludeGenres],
    preferredFormat,
    maxEpisodes,
    minYear,
    maxYear,
    minScore,
    referenceTitle,
    preferHiddenGems,
    wantRecentSeasonal,
  };
}

function isCandidateExcluded(
  candidate: AnimeCandidate,
  exclusionIndex: HardExclusionIndex,
  franchiseBlockedIds: ReadonlySet<number>,
  sessionExcludedIds?: ReadonlySet<number>
): boolean {
  if (exclusionIndex.anilistIds.has(candidate.anilistId)) return true;
  if (franchiseBlockedIds.has(candidate.anilistId)) return true;
  if (sessionExcludedIds?.has(candidate.anilistId)) return true;
  if (candidate.malId && exclusionIndex.malIds.has(candidate.malId)) return true;
  if (candidate.malId && franchiseBlockedIds.has(candidate.malId)) return true;

  const titlesToCheck = [
    candidate.title,
    candidate.englishTitle ?? '',
    candidate.nativeTitle ?? '',
  ];

  for (const title of titlesToCheck) {
    const norm = normalizeAnimeTitleForExclusion(title);
    if (norm && exclusionIndex.normalizedTitles.has(norm)) return true;
    const root = extractFranchiseRootKey(title);
    if (root && exclusionIndex.franchiseRoots.has(root)) return true;
  }

  return false;
}

const PT_TO_EN_GENRE_HINTS: Record<string, string[]> = {
  'Ficção Científica': ['Sci-Fi'],
  Fantasia: ['Fantasy'],
  Drama: ['Drama'],
  'Slice of Life': ['Slice of Life'],
  Mistério: ['Mystery', 'Thriller', 'Psychological'],
  Comédia: ['Comedy'],
  Aventura: ['Adventure'],
  Ação: ['Action'],
};

export function scoreAndFilterCandidates(
  candidates: readonly AnimeCandidate[],
  exclusionIndex: HardExclusionIndex,
  franchiseBlockedIds: ReadonlySet<number>,
  profile: HierarchicalTasteProfile,
  constraints: PromptConstraints,
  sessionExcludedIds?: ReadonlySet<number>
): ScoredAnimeCandidate[] {
  const includedGenresLower = new Set(
    (constraints.includeGenres ?? []).map((g) => g.toLowerCase())
  );
  const excludedTagsLower = new Set(constraints.excludeTags.map((t) => t.toLowerCase()));
  const excludedGenresLower = new Set(constraints.excludeGenres.map((g) => g.toLowerCase()));
  const negativeFeedbackTagsLower = new Set(
    profile.negativePreferences.blockedTagsFromFeedback.map((t) => t.toLowerCase())
  );
  const dislikedGenresLower = new Set(
    profile.negativePreferences.dislikedGenres.flatMap((g) => [
      g.toLowerCase(),
      ...(PT_TO_EN_GENRE_HINTS[g] ?? []).map((x) => x.toLowerCase()),
    ])
  );
  const favoriteStudiosLower = new Set(
    profile.enduringDna.recurringStudios.map((s) => s.toLowerCase())
  );

  const preferredGenresLower = new Map<string, number>();
  for (const { genre, weight } of profile.enduringDna.weightedGenres) {
    preferredGenresLower.set(genre.toLowerCase(), weight);
    for (const mapped of PT_TO_EN_GENRE_HINTS[genre] ?? []) {
      preferredGenresLower.set(
        mapped.toLowerCase(),
        Math.max(preferredGenresLower.get(mapped.toLowerCase()) ?? 0, weight)
      );
    }
  }

  const deduped = new Map<number, ScoredAnimeCandidate>();

  for (const candidate of candidates) {
    if (
      isCandidateExcluded(
        candidate,
        exclusionIndex,
        franchiseBlockedIds,
        sessionExcludedIds
      )
    ) {
      continue;
    }

    // Hard prompt & quick-filter constraint checks
    const candidateGenresLower = candidate.genres.map((g) => g.toLowerCase());
    const candidateTagsLower = candidate.tags
      .filter((t) => t.rank >= 45)
      .map((t) => t.name.toLowerCase());

    if (candidateGenresLower.some((g) => excludedGenresLower.has(g))) {
      continue;
    }
    if (candidateTagsLower.some((t) => excludedTagsLower.has(t))) {
      continue;
    }
    if (constraints.preferredFormat === 'MOVIE' && candidate.format !== 'MOVIE') {
      continue;
    }
    if (
      constraints.maxEpisodes &&
      typeof candidate.episodes === 'number' &&
      candidate.episodes > constraints.maxEpisodes
    ) {
      continue;
    }
    if (
      constraints.minYear &&
      typeof candidate.seasonYear === 'number' &&
      candidate.seasonYear < constraints.minYear
    ) {
      continue;
    }
    if (
      constraints.maxYear &&
      typeof candidate.seasonYear === 'number' &&
      candidate.seasonYear > constraints.maxYear
    ) {
      continue;
    }
    if (
      constraints.minScore &&
      typeof candidate.averageScore === 'number' &&
      candidate.averageScore < constraints.minScore
    ) {
      continue;
    }

    // Hybrid score: Prompt intent match + Graph RAG + DNA + Studio affinity + Quality + Novelty - Anti-patterns
    const graphScore = Math.min(
      36,
      candidate.graphVoteWeight * 3.2 + candidate.recommendedBySeeds.length * 6
    );

    let promptIntentBonus = 0;
    if (includedGenresLower.size > 0) {
      let matchedCount = 0;
      for (const g of candidateGenresLower) {
        if (includedGenresLower.has(g)) matchedCount += 1;
      }
      promptIntentBonus = matchedCount > 0 ? Math.min(28, matchedCount * 14) : -12;
    }

    let dnaGenreScore = 0;
    for (const g of candidateGenresLower) {
      const w = preferredGenresLower.get(g);
      if (w) dnaGenreScore += Math.min(8, w * 1.4);
    }
    dnaGenreScore = Math.min(24, dnaGenreScore);

    const studioBonus = candidate.studios.some((s) =>
      favoriteStudiosLower.has(s.toLowerCase())
    )
      ? 9
      : 0;

    const qualityScore = candidate.averageScore
      ? Math.max(0, (candidate.averageScore - 60) * 0.65)
      : 6;

    // Novelty boost: reward acclaimed hidden gems over ultra-mainstream top-20 mega-hits
    let noveltyBonus = 0;
    if (typeof candidate.popularity === 'number') {
      if (candidate.popularity >= 8000 && candidate.popularity <= 165000) {
        noveltyBonus = constraints.preferHiddenGems ? 14 : 7;
      } else if (candidate.popularity > 450000 && constraints.preferHiddenGems) {
        noveltyBonus = -8;
      }
    }

    let negativePenalty = 0;
    for (const g of candidateGenresLower) {
      if (dislikedGenresLower.has(g)) negativePenalty += 10;
    }
    for (const t of candidateTagsLower) {
      if (negativeFeedbackTagsLower.has(t)) negativePenalty += 9;
    }

    const hybridScore =
      Math.round(
        (graphScore +
          promptIntentBonus +
          dnaGenreScore +
          studioBonus +
          qualityScore +
          noveltyBonus -
          negativePenalty) *
          10
      ) / 10;

    const prev = deduped.get(candidate.anilistId);
    if (!prev || hybridScore > prev.hybridScore) {
      deduped.set(candidate.anilistId, {
        ...candidate,
        hybridScore,
      });
    }
  }

  // Deduplicate unseen franchise roots (keep highest-scoring entry per franchise)
  const sorted = [...deduped.values()].sort((a, b) => b.hybridScore - a.hybridScore);
  const seenFranchises = new Set<string>();
  const franchiseDeduped: ScoredAnimeCandidate[] = [];
  for (const item of sorted) {
    const root = extractFranchiseRootKey(item.title);
    if (root && seenFranchises.has(root)) continue;
    if (root) seenFranchises.add(root);
    franchiseDeduped.push(item);
  }

  return franchiseDeduped;
}

/**
 * Selects a balanced, diverse candidate pool for the LLM reranker so no single
 * studio dominates the shortlist (max 2 picks per primary studio in first pass).
 */
export function selectDiverseTopCandidates(
  scored: readonly ScoredAnimeCandidate[],
  limit = 34,
  maxPerStudio = 2
): ScoredAnimeCandidate[] {
  const chosen: ScoredAnimeCandidate[] = [];
  const overflow: ScoredAnimeCandidate[] = [];
  const studioCounts = new Map<string, number>();

  for (const candidate of scored) {
    if (chosen.length >= limit) break;
    const primaryStudio = (candidate.studios[0] || '').trim().toLowerCase();
    const count = primaryStudio ? studioCounts.get(primaryStudio) ?? 0 : 0;
    if (!primaryStudio || count < maxPerStudio) {
      chosen.push(candidate);
      if (primaryStudio) studioCounts.set(primaryStudio, count + 1);
    } else {
      overflow.push(candidate);
    }
  }

  for (const extra of overflow) {
    if (chosen.length >= limit) break;
    chosen.push(extra);
  }

  return chosen;
}

/**
 * Final deterministic verification pass: guarantees that even if an LLM hallucinates
 * an ID, recommends a watched title, or duplicates a franchise, it is stripped
 * mathematically.
 */
export function verifyZeroRepeatRecommendations(
  picks: readonly AiRecommendationPick[],
  allowedCandidateMap: ReadonlyMap<number, ScoredAnimeCandidate>,
  exclusionIndex: HardExclusionIndex,
  franchiseBlockedIds: ReadonlySet<number>,
  sessionExcludedIds?: ReadonlySet<number>
): VerifiedRecommendationCard[] {
  const seen = new Set<number>();
  const seenFranchises = new Set<string>();
  const verified: VerifiedRecommendationCard[] = [];

  for (const pick of picks) {
    if (!Number.isInteger(pick.anilistId) || seen.has(pick.anilistId)) continue;
    const candidate = allowedCandidateMap.get(pick.anilistId);
    if (!candidate) continue;
    if (
      isCandidateExcluded(
        candidate,
        exclusionIndex,
        franchiseBlockedIds,
        sessionExcludedIds
      )
    ) {
      continue;
    }

    const root = extractFranchiseRootKey(candidate.title);
    if (root && seenFranchises.has(root)) continue;
    if (root) seenFranchises.add(root);

    seen.add(pick.anilistId);
    verified.push({
      anilistId: candidate.anilistId,
      malId: candidate.malId,
      title: candidate.title,
      coverUrl: candidate.coverUrl,
      bannerUrl: candidate.bannerUrl,
      format: candidate.format,
      episodes: candidate.episodes,
      seasonYear: candidate.seasonYear,
      averageScore: candidate.averageScore,
      genres: candidate.genres,
      studios: candidate.studios,
      synopsis: candidate.synopsis,
      siteUrl: candidate.siteUrl,
      matchScore: Math.max(60, Math.min(99, Math.round(pick.matchScore || 86))),
      headline: pick.headline.trim().slice(0, 140),
      whyItFits: pick.whyItFits.trim().slice(0, 420),
      connectedTo: (pick.connectedTo ?? []).filter(Boolean).slice(0, 3),
      vibeTags: (pick.vibeTags ?? []).filter(Boolean).slice(0, 4),
      source: candidate.source,
    });
  }

  return verified;
}

export function loadConciergeFeedback(
  profileId: string,
  storage?: Pick<Storage, 'getItem'>
): ConciergeFeedbackItem[] {
  const target =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) return [];
  try {
    const raw = target.getItem(`${FEEDBACK_STORAGE_PREFIX}${profileId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is ConciergeFeedbackItem =>
          Boolean(item) &&
          typeof item.anilistId === 'number' &&
          typeof item.title === 'string' &&
          (item.reason === 'already_watched' || item.reason === 'not_interested')
      )
      .slice(0, 400);
  } catch {
    return [];
  }
}

export function saveConciergeFeedback(
  profileId: string,
  items: ConciergeFeedbackItem[],
  storage?: Pick<Storage, 'setItem'>
): void {
  const target =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) return;
  try {
    target.setItem(
      `${FEEDBACK_STORAGE_PREFIX}${profileId}`,
      JSON.stringify(items.slice(0, 400))
    );
  } catch {
    // Ignore storage quota errors
  }
}

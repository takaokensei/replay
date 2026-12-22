import type { GameItem } from './games-logic.ts';
import type { TasteVibeId, UserTasteProfileSeed } from './onboarding.ts';

export type RecommendationMoodId =
  | 'dna_hidden_gems'
  | 'free_search'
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
  hasExplicitPrompt?: boolean;
  isFreeSearch?: boolean;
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
  source: 'reference' | 'graph' | 'discovery' | 'web';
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
  source: 'reference' | 'graph' | 'discovery' | 'web';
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

  const hasExplicitPrompt = prompt.trim().length > 0;
  const isFreeSearch = mood === 'free_search';
  const explicitHiddenGemCue =
    /\b(escondid|obscur|menos\s+conhecid|hidden\s+gem|underrated|cult|fora\s+do\s+radar)\b/i.test(
      prompt
    );

  // When the user writes an explicit search (e.g. "romance parecido com Hyouka") or uses Free Search,
  // avoid penalizing acclaimed classic matches just because the DNA Hidden Gems tab is active.
  const preferHiddenGems =
    explicitHiddenGemCue || (mood === 'dna_hidden_gems' && !hasExplicitPrompt);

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
    hasExplicitPrompt,
    isFreeSearch,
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

    const isFreeSearch = Boolean(constraints.isFreeSearch);
    const hasExplicitPrompt = Boolean(constraints.hasExplicitPrompt);
    const isQueryDriven = isFreeSearch || hasExplicitPrompt;
    const hasSpecificPromptIntent =
      hasExplicitPrompt &&
      (includedGenresLower.size > 0 || Boolean(constraints.referenceTitle));

    // Hybrid score: Explicit prompt/reference/web intent FIRST, then Graph RAG + DNA + Quality + Novelty - Anti-patterns
    const rawGraphScore = Math.min(
      36,
      candidate.graphVoteWeight * 3.2 + candidate.recommendedBySeeds.length * 6
    );
    const graphScore =
      candidate.source === 'reference'
        ? rawGraphScore
        : isFreeSearch
          ? candidate.source === 'web'
            ? rawGraphScore
            : 0
          : hasSpecificPromptIntent && candidate.source === 'graph'
            ? rawGraphScore * 0.35
            : rawGraphScore;

    const sourceBonus =
      candidate.source === 'reference'
        ? 42
        : candidate.source === 'web'
          ? isQueryDriven
            ? 32
            : 10
          : 0;

    let promptIntentBonus = 0;
    if (includedGenresLower.size > 0) {
      let matchedCount = 0;
      for (const g of candidateGenresLower) {
        if (includedGenresLower.has(g)) matchedCount += 1;
      }
      if (hasExplicitPrompt) {
        if (matchedCount > 0) {
          promptIntentBonus = Math.min(52, 34 + (matchedCount - 1) * 12);
        } else {
          // Reference/web matches (e.g. Hyouka neighbors with romantic subtext) get gentle leniency;
          // unrelated DNA/discovery entries get pushed well below matching titles.
          promptIntentBonus =
            candidate.source === 'reference' || candidate.source === 'web' ? -6 : -45;
        }
      } else {
        promptIntentBonus = matchedCount > 0 ? Math.min(28, matchedCount * 14) : -12;
      }
    }

    let dnaGenreScore = 0;
    for (const g of candidateGenresLower) {
      const w = preferredGenresLower.get(g);
      if (w) dnaGenreScore += Math.min(8, w * 1.4);
    }
    dnaGenreScore = Math.min(24, dnaGenreScore);
    if (isFreeSearch) {
      dnaGenreScore = 0;
    } else if (hasExplicitPrompt) {
      dnaGenreScore *= 0.25;
    }

    const rawStudioBonus = candidate.studios.some((s) =>
      favoriteStudiosLower.has(s.toLowerCase())
    )
      ? 9
      : 0;
    const studioBonus = isFreeSearch
      ? 0
      : hasExplicitPrompt
        ? rawStudioBonus > 0
          ? 3
          : 0
        : rawStudioBonus;

    const qualityScore = candidate.averageScore
      ? Math.max(0, (candidate.averageScore - 60) * 0.65)
      : 6;

    // Novelty boost: reward acclaimed hidden gems over ultra-mainstream mega-hits (disabled in Free Search)
    let noveltyBonus = 0;
    if (!isFreeSearch && typeof candidate.popularity === 'number') {
      if (candidate.popularity >= 8000 && candidate.popularity <= 165000) {
        noveltyBonus = constraints.preferHiddenGems ? 14 : 7;
      } else if (candidate.popularity > 450000 && constraints.preferHiddenGems) {
        noveltyBonus = -8;
      }
    }

    let negativePenalty = 0;
    if (!isFreeSearch) {
      for (const g of candidateGenresLower) {
        if (dislikedGenresLower.has(g)) negativePenalty += 10;
      }
    }
    for (const t of candidateTagsLower) {
      if (negativeFeedbackTagsLower.has(t)) negativePenalty += 9;
    }

    const hybridScore =
      Math.round(
        (graphScore +
          sourceBonus +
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

export const CURATOR_SYNC_CHANGE_EVENT = 'replay:curator-sync-change';
export const CURATOR_SYNC_HYDRATED_EVENT = 'replay:curator-sync-hydrated';
export const MAX_CLOUD_CURATOR_FEEDBACK = 150;
export const MAX_CLOUD_CURATOR_HISTORY = 12;

function dispatchCuratorWindowEvent(eventName: string, profileId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(eventName, { detail: { profileId } }));
  } catch {
    // Ignore restricted event environments
  }
}

export function notifyCuratorCloudHydrated(profileId?: string): void {
  dispatchCuratorWindowEvent(CURATOR_SYNC_HYDRATED_EVENT, profileId ?? '');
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
  storage?: Pick<Storage, 'setItem'>,
  options?: { silent?: boolean }
): void {
  const target =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) return;
  try {
    target.setItem(
      `${FEEDBACK_STORAGE_PREFIX}${profileId}`,
      JSON.stringify(items.slice(0, 400))
    );
    if (!options?.silent && !storage) {
      dispatchCuratorWindowEvent(CURATOR_SYNC_CHANGE_EVENT, profileId);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export interface CuratorIdentity {
  id:
    | 'fantasy_oracle'
    | 'horizon_navigator'
    | 'enigma_architect'
    | 'seasons_chronicler'
    | 'vanguard_strategist'
    | 'calm_curator'
    | 'grand_archivist'
    | 'personal_curator';
  name: string;
  subtitle: string;
  traitLabel: string;
}

/**
 * Derives a personalized, taste-adaptive Curator Identity from the user's
 * hierarchical anime taste profile so the curation experience feels uniquely
 * theirs (e.g. Fantasy -> "Oráculo da Fantasia", Sci-Fi -> "Navegador do Horizonte").
 */
export function deriveCuratorIdentity(
  profile: HierarchicalTasteProfile,
  locale: 'pt-BR' | 'en' | 'ja' = 'pt-BR'
): CuratorIdentity {
  const weighted = profile.enduringDna.weightedGenres ?? [];
  const totalWeight = weighted.reduce((acc, g) => acc + g.weight, 0);
  const topGenre = weighted[0];
  const topShare = totalWeight > 0 && topGenre ? topGenre.weight / totalWeight : 0;

  let id: CuratorIdentity['id'] = 'personal_curator';

  if (profile.totalAnimeInLibrary >= 180 && topShare > 0 && topShare < 0.28) {
    id = 'grand_archivist';
  } else if (topGenre) {
    const g = topGenre.genre.toLowerCase();
    if (g.includes('fantas')) {
      id = 'fantasy_oracle';
    } else if (
      g.includes('sci-fi') ||
      g.includes('ficção') ||
      g.includes('ficcao') ||
      g.includes('mecha')
    ) {
      id = 'horizon_navigator';
    } else if (
      g.includes('mist') ||
      g.includes('myster') ||
      g.includes('psycholog') ||
      g.includes('thriller') ||
      g.includes('horror')
    ) {
      id = 'enigma_architect';
    } else if (g.includes('drama') || g.includes('romance')) {
      id = 'seasons_chronicler';
    } else if (
      g.includes('ação') ||
      g.includes('acao') ||
      g.includes('action') ||
      g.includes('aventur') ||
      g.includes('adventur') ||
      g.includes('sport')
    ) {
      id = 'vanguard_strategist';
    } else if (
      g.includes('slice') ||
      g.includes('comédia') ||
      g.includes('comedia') ||
      g.includes('comedy') ||
      g.includes('music')
    ) {
      id = 'calm_curator';
    }
  } else if (profile.enduringDna.onboardingVibes.length > 0) {
    const vibe = profile.enduringDna.onboardingVibes[0];
    if (vibe === 'fantasy') id = 'fantasy_oracle';
    else if (vibe === 'scifi') id = 'horizon_navigator';
    else if (vibe === 'thriller' || vibe === 'psychological') id = 'enigma_architect';
    else if (vibe === 'romance' || vibe === 'narrativeRpg') id = 'seasons_chronicler';
    else if (vibe === 'action' || vibe === 'roguelike') id = 'vanguard_strategist';
    else if (vibe === 'sliceOfLife' || vibe === 'indie') id = 'calm_curator';
  }

  const catalog: Record<
    CuratorIdentity['id'],
    Record<'pt-BR' | 'en' | 'ja', { name: string; subtitle: string; traitLabel: string }>
  > = {
    fantasy_oracle: {
      'pt-BR': {
        name: 'Oráculo da Fantasia',
        subtitle:
          'Curadoria calibrada no seu gosto por mundos, mitologias e jornadas — sem spoilers nem obras repetidas.',
        traitLabel: 'Perfil Fantasia',
      },
      en: {
        name: 'Oracle of Fantasy',
        subtitle:
          'Curated around your affinity for world-building, myth, and journeys — spoiler-free and never repeated.',
        traitLabel: 'Fantasy Profile',
      },
      ja: {
        name: '幻想のオラクル',
        subtitle:
          '壮大な世界観やファンタジーの好みに合わせて、未視聴の名作をネタバレなしで厳選します。',
        traitLabel: 'ファンタジー傾向',
      },
    },
    horizon_navigator: {
      'pt-BR': {
        name: 'Navegador do Horizonte',
        subtitle:
          'Curadoria guiada pelo seu interesse em ficção científica, ideias ousadas e futuros possíveis — zero repetições.',
        traitLabel: 'Perfil Sci-Fi',
      },
      en: {
        name: 'Horizon Navigator',
        subtitle:
          'Guided by your taste for sci-fi, bold concepts, and speculative worlds — spoiler-free and always fresh.',
        traitLabel: 'Sci-Fi Profile',
      },
      ja: {
        name: '星海ナビゲーター',
        subtitle:
          'SFや近未来の知的な物語を中心に、あなたの履歴から未視聴の傑作を探索します。',
        traitLabel: 'SF傾向',
      },
    },
    enigma_architect: {
      'pt-BR': {
        name: 'Arquiteto do Enigma',
        subtitle:
          'Curadoria afiada para tramas psicológicas, mistérios densos e narrativas de precisão — sem spoilers.',
        traitLabel: 'Perfil Mistério',
      },
      en: {
        name: 'Enigma Architect',
        subtitle:
          'Tuned for psychological depth, intricate mysteries, and razor-sharp plotting — spoiler-free.',
        traitLabel: 'Mystery Profile',
      },
      ja: {
        name: '謎の設計者',
        subtitle:
          '心理戦や緻密なミステリーの好みに合わせ、未視聴の重厚な作品を厳選します。',
        traitLabel: 'ミステリー傾向',
      },
    },
    seasons_chronicler: {
      'pt-BR': {
        name: 'Cronista das Estações',
        subtitle:
          'Curadoria dedicada a dramas humanos, personagens memoráveis e sensibilidade narrativa — sem repetições.',
        traitLabel: 'Perfil Drama',
      },
      en: {
        name: 'Chronicler of Seasons',
        subtitle:
          'Crafted for character-driven drama, emotional resonance, and thoughtful storytelling — zero repeats.',
        traitLabel: 'Drama Profile',
      },
      ja: {
        name: '季節の年代記',
        subtitle:
          '人間ドラマや繊細な心理描写を愛するあなたへ、未視聴の名作を厳選します。',
        traitLabel: 'ドラマ傾向',
      },
    },
    vanguard_strategist: {
      'pt-BR': {
        name: 'Estrategista da Vanguarda',
        subtitle:
          'Curadoria focada em ação coreografada, ritmo preciso e direção marcante — sem obras já vistas.',
        traitLabel: 'Perfil Ação',
      },
      en: {
        name: 'Vanguard Strategist',
        subtitle:
          'Focused on kinetic direction, sharp pacing, and standout animation — with watched titles blocked.',
        traitLabel: 'Action Profile',
      },
      ja: {
        name: '前線の戦略家',
        subtitle:
          'アクションやダイナミックな演出を好むあなたへ、未視聴の注目作を提案します。',
        traitLabel: 'アクション傾向',
      },
    },
    calm_curator: {
      'pt-BR': {
        name: 'Curador da Calma',
        subtitle:
          'Curadoria dedicada a histórias acolhedoras, cotidiano elegante e humor leve — sempre inéditas.',
        traitLabel: 'Perfil Cotidiano',
      },
      en: {
        name: 'Curator of Calm',
        subtitle:
          'Dedicated to restorative slice-of-life, warmth, and effortless charm — always fresh to your library.',
        traitLabel: 'Slice of Life Profile',
      },
      ja: {
        name: '静穏のキュレーター',
        subtitle:
          '心地よい日常や温かな物語を中心に、あなたのコレクションにない作品を厳選します。',
        traitLabel: '日常系傾向',
      },
    },
    grand_archivist: {
      'pt-BR': {
        name: 'Grande Arquivista',
        subtitle:
          'Curadoria de alta profundidade para bibliotecas extensas — desenterrando joias inéditas fora do óbvio.',
        traitLabel: 'Acervo Extenso',
      },
      en: {
        name: 'Grand Archivist',
        subtitle:
          'Deep-cut curation built for expansive libraries — uncovering unseen gems well beyond the mainstream.',
        traitLabel: 'Deep Library',
      },
      ja: {
        name: '大書庫の司書',
        subtitle:
          '膨大な視聴履歴を踏まえ、定番を超えた未視聴の隠れた名作を掘り起こします。',
        traitLabel: '大コレクション',
      },
    },
    personal_curator: {
      'pt-BR': {
        name: 'Curadoria Pessoal',
        subtitle:
          'Sugestões sem spoilers moldadas ao seu DNA, bloqueando toda sua biblioteca e franquias relacionadas.',
        traitLabel: 'DNA Pessoal',
      },
      en: {
        name: 'Personal Curator',
        subtitle:
          'Spoiler-free picks tailored to your taste DNA with watched titles and related franchises automatically blocked.',
        traitLabel: 'Personal DNA',
      },
      ja: {
        name: 'パーソナル・キュレーター',
        subtitle:
          '視聴済み作品や関連シリーズを自動除外し、あなたの好みからネタバレなしで厳選します。',
        traitLabel: 'パーソナルDNA',
      },
    },
  };

  const localized = catalog[id][locale] ?? catalog[id]['pt-BR'];
  return {
    id,
    name: localized.name,
    subtitle: localized.subtitle,
    traitLabel: localized.traitLabel,
  };
}

export interface CuratorHistoryEntry {
  id: string;
  createdAt: string;
  mood: RecommendationMoodId;
  prompt: string;
  quickFilters: CuratorQuickFilterId[];
  summary: string;
  recommendations: VerifiedRecommendationCard[];
  diagnostics?: {
    excludedLibraryCount: number;
    blockedFranchiseCount: number;
    graphCandidatesScanned: number;
    unseenPoolSize: number;
    referenceMatchedTitle?: string;
  } | null;
  groundingSources?: Array<{ title: string; uri: string }>;
}

const HISTORY_STORAGE_PREFIX = 'replay:curator-history:v1:';
const MAX_HISTORY_ENTRIES = 24;

export function loadCuratorHistory(
  profileId: string,
  storage?: Pick<Storage, 'getItem'>
): CuratorHistoryEntry[] {
  const target =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target || !profileId) return [];
  try {
    const raw = target.getItem(`${HISTORY_STORAGE_PREFIX}${profileId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is CuratorHistoryEntry =>
          Boolean(entry) &&
          typeof entry.id === 'string' &&
          typeof entry.createdAt === 'string' &&
          Array.isArray(entry.recommendations) &&
          entry.recommendations.length > 0
      )
      .slice(0, MAX_HISTORY_ENTRIES);
  } catch {
    return [];
  }
}

export function saveCuratorHistory(
  profileId: string,
  entries: CuratorHistoryEntry[],
  storage?: Pick<Storage, 'setItem'>,
  options?: { silent?: boolean }
): void {
  const target =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target || !profileId) return;
  try {
    target.setItem(
      `${HISTORY_STORAGE_PREFIX}${profileId}`,
      JSON.stringify(entries.slice(0, MAX_HISTORY_ENTRIES))
    );
    if (!options?.silent && !storage) {
      dispatchCuratorWindowEvent(CURATOR_SYNC_CHANGE_EVENT, profileId);
    }
  } catch {
    // Ignore storage quota errors
  }
}

const VALID_CURATOR_MOODS = new Set<RecommendationMoodId>([
  'dna_hidden_gems',
  'free_search',
  'fresh_contrast',
  'short_complete',
  'recent_seasonal',
  'movies',
  'custom',
]);

const VALID_CURATOR_FILTERS = new Set<CuratorQuickFilterId>([
  'no_isekai',
  'under_13',
  'high_rated',
  'classic_era',
  'movies_only',
]);

function sanitizeHttpUrl(raw: unknown, maxLen = 600): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed.slice(0, maxLen);
  }
  return null;
}

function parseIsoTimestampMs(raw: string | undefined): number {
  if (!raw) return 0;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
}

export function sanitizeCuratorFeedbackList(
  items: readonly ConciergeFeedbackItem[] | undefined | null,
  limit = MAX_CLOUD_CURATOR_FEEDBACK
): ConciergeFeedbackItem[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const typedItems: readonly ConciergeFeedbackItem[] = items;
  const byId = new Map<number, ConciergeFeedbackItem>();

  for (const raw of typedItems) {
    if (
      !raw ||
      typeof raw.anilistId !== 'number' ||
      !Number.isInteger(raw.anilistId) ||
      raw.anilistId <= 0 ||
      typeof raw.title !== 'string' ||
      !raw.title.trim() ||
      (raw.reason !== 'already_watched' && raw.reason !== 'not_interested')
    ) {
      continue;
    }

    const sanitized: ConciergeFeedbackItem = {
      anilistId: raw.anilistId,
      ...(typeof raw.malId === 'number' && Number.isInteger(raw.malId) && raw.malId > 0
        ? { malId: raw.malId }
        : {}),
      title: raw.title.trim().slice(0, 160),
      reason: raw.reason,
      ...(Array.isArray(raw.genres) && raw.genres.length > 0
        ? {
            genres: raw.genres
              .filter((g): g is string => typeof g === 'string' && g.trim().length > 0)
              .slice(0, 6)
              .map((g) => g.trim().slice(0, 40)),
          }
        : {}),
      ...(Array.isArray(raw.tags) && raw.tags.length > 0
        ? {
            tags: raw.tags
              .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
              .slice(0, 6)
              .map((t) => t.trim().slice(0, 40)),
          }
        : {}),
      createdAt:
        typeof raw.createdAt === 'string' && raw.createdAt.trim()
          ? raw.createdAt.trim().slice(0, 40)
          : new Date(0).toISOString(),
    };

    const prev = byId.get(sanitized.anilistId);
    if (!prev || parseIsoTimestampMs(sanitized.createdAt) >= parseIsoTimestampMs(prev.createdAt)) {
      byId.set(sanitized.anilistId, sanitized);
    }
  }

  return [...byId.values()]
    .sort((a, b) => parseIsoTimestampMs(b.createdAt) - parseIsoTimestampMs(a.createdAt))
    .slice(0, limit);
}

export function mergeCuratorFeedbackMaps(
  cloudMap: Record<string, ConciergeFeedbackItem[]> | undefined,
  localMap: Record<string, ConciergeFeedbackItem[]> | undefined,
  validProfileIds: readonly string[],
  limit = MAX_CLOUD_CURATOR_FEEDBACK
): Record<string, ConciergeFeedbackItem[]> {
  const result: Record<string, ConciergeFeedbackItem[]> = {};
  for (const pid of validProfileIds) {
    const merged = sanitizeCuratorFeedbackList(
      [...(localMap?.[pid] ?? []), ...(cloudMap?.[pid] ?? [])],
      limit
    );
    if (merged.length > 0) {
      result[pid] = merged;
    }
  }
  return result;
}

function sanitizeVerifiedCardForCloud(
  raw: VerifiedRecommendationCard
): VerifiedRecommendationCard | null {
  if (
    !raw ||
    typeof raw.anilistId !== 'number' ||
    !Number.isInteger(raw.anilistId) ||
    raw.anilistId <= 0 ||
    typeof raw.title !== 'string' ||
    !raw.title.trim()
  ) {
    return null;
  }

  const source =
    raw.source === 'reference' ||
    raw.source === 'graph' ||
    raw.source === 'discovery' ||
    raw.source === 'web'
      ? raw.source
      : 'discovery';

  return {
    anilistId: raw.anilistId,
    malId:
      typeof raw.malId === 'number' && Number.isInteger(raw.malId) && raw.malId > 0
        ? raw.malId
        : null,
    title: raw.title.trim().slice(0, 160),
    coverUrl: sanitizeHttpUrl(raw.coverUrl) ?? '',
    bannerUrl: sanitizeHttpUrl(raw.bannerUrl),
    format: typeof raw.format === 'string' ? raw.format.trim().slice(0, 24) : null,
    episodes:
      typeof raw.episodes === 'number' && Number.isFinite(raw.episodes) && raw.episodes > 0
        ? Math.round(raw.episodes)
        : null,
    seasonYear:
      typeof raw.seasonYear === 'number' && Number.isFinite(raw.seasonYear)
        ? Math.round(raw.seasonYear)
        : null,
    averageScore:
      typeof raw.averageScore === 'number' && Number.isFinite(raw.averageScore)
        ? Math.round(raw.averageScore)
        : null,
    genres: Array.isArray(raw.genres)
      ? raw.genres
          .filter((g): g is string => typeof g === 'string' && g.trim().length > 0)
          .slice(0, 5)
          .map((g) => g.trim().slice(0, 40))
      : [],
    studios: Array.isArray(raw.studios)
      ? raw.studios
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          .slice(0, 3)
          .map((s) => s.trim().slice(0, 80))
      : [],
    synopsis: typeof raw.synopsis === 'string' ? raw.synopsis.trim().slice(0, 260) : '',
    siteUrl: sanitizeHttpUrl(raw.siteUrl),
    matchScore:
      typeof raw.matchScore === 'number' && Number.isFinite(raw.matchScore)
        ? Math.max(60, Math.min(99, Math.round(raw.matchScore)))
        : 86,
    headline: typeof raw.headline === 'string' ? raw.headline.trim().slice(0, 140) : '',
    whyItFits: typeof raw.whyItFits === 'string' ? raw.whyItFits.trim().slice(0, 360) : '',
    connectedTo: Array.isArray(raw.connectedTo)
      ? raw.connectedTo
          .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
          .slice(0, 3)
          .map((c) => c.trim().slice(0, 80))
      : [],
    vibeTags: Array.isArray(raw.vibeTags)
      ? raw.vibeTags
          .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          .slice(0, 4)
          .map((t) => t.trim().slice(0, 40))
      : [],
    source,
  };
}

export function sanitizeCuratorHistoryList(
  entries: readonly CuratorHistoryEntry[] | undefined | null,
  limit = MAX_CLOUD_CURATOR_HISTORY
): CuratorHistoryEntry[] {
  if (!Array.isArray(entries) || entries.length === 0) return [];
  const typedEntries: readonly CuratorHistoryEntry[] = entries;
  const dedupedBySig = new Map<string, CuratorHistoryEntry>();

  for (const raw of typedEntries) {
    if (
      !raw ||
      typeof raw.id !== 'string' ||
      !raw.id.trim() ||
      typeof raw.createdAt !== 'string' ||
      !raw.createdAt.trim() ||
      !Array.isArray(raw.recommendations)
    ) {
      continue;
    }

    const cards = raw.recommendations
      .slice(0, 7)
      .map((card) => sanitizeVerifiedCardForCloud(card))
      .filter((c): c is VerifiedRecommendationCard => c !== null);
    if (cards.length === 0) continue;

    const mood: RecommendationMoodId = VALID_CURATOR_MOODS.has(raw.mood)
      ? raw.mood
      : 'custom';
    const quickFilters = Array.isArray(raw.quickFilters)
      ? raw.quickFilters
          .filter((f): f is CuratorQuickFilterId => VALID_CURATOR_FILTERS.has(f))
          .slice(0, 5)
      : [];

    const groundingSources = Array.isArray(raw.groundingSources)
      ? raw.groundingSources
          .map((src) => {
            const uri = sanitizeHttpUrl(src?.uri, 500);
            if (!uri) return null;
            return {
              title:
                typeof src?.title === 'string' && src.title.trim()
                  ? src.title.trim().slice(0, 120)
                  : uri.slice(0, 120),
              uri,
            };
          })
          .filter((x): x is { title: string; uri: string } => x !== null)
          .slice(0, 5)
      : undefined;

    const diagnostics =
      raw.diagnostics && typeof raw.diagnostics === 'object'
        ? {
            excludedLibraryCount: Math.max(
              0,
              Math.round(Number(raw.diagnostics.excludedLibraryCount) || 0)
            ),
            blockedFranchiseCount: Math.max(
              0,
              Math.round(Number(raw.diagnostics.blockedFranchiseCount) || 0)
            ),
            graphCandidatesScanned: Math.max(
              0,
              Math.round(Number(raw.diagnostics.graphCandidatesScanned) || 0)
            ),
            unseenPoolSize: Math.max(
              0,
              Math.round(Number(raw.diagnostics.unseenPoolSize) || 0)
            ),
            ...(typeof raw.diagnostics.referenceMatchedTitle === 'string' &&
            raw.diagnostics.referenceMatchedTitle.trim()
              ? {
                  referenceMatchedTitle: raw.diagnostics.referenceMatchedTitle
                    .trim()
                    .slice(0, 100),
                }
              : {}),
          }
        : null;

    const entry: CuratorHistoryEntry = {
      id: raw.id.trim().slice(0, 64),
      createdAt: raw.createdAt.trim().slice(0, 40),
      mood,
      prompt: typeof raw.prompt === 'string' ? raw.prompt.trim().slice(0, 300) : '',
      quickFilters,
      summary: typeof raw.summary === 'string' ? raw.summary.trim().slice(0, 360) : '',
      recommendations: cards,
      ...(diagnostics ? { diagnostics } : {}),
      ...(groundingSources && groundingSources.length > 0 ? { groundingSources } : {}),
    };

    const sig = cards.map((c) => c.anilistId).join(',');
    const prev = dedupedBySig.get(sig);
    if (!prev || parseIsoTimestampMs(entry.createdAt) >= parseIsoTimestampMs(prev.createdAt)) {
      dedupedBySig.set(sig, entry);
    }
  }

  return [...dedupedBySig.values()]
    .sort((a, b) => parseIsoTimestampMs(b.createdAt) - parseIsoTimestampMs(a.createdAt))
    .slice(0, limit);
}

export function mergeCuratorHistoryMaps(
  cloudMap: Record<string, CuratorHistoryEntry[]> | undefined,
  localMap: Record<string, CuratorHistoryEntry[]> | undefined,
  validProfileIds: readonly string[],
  limit = MAX_CLOUD_CURATOR_HISTORY
): Record<string, CuratorHistoryEntry[]> {
  const result: Record<string, CuratorHistoryEntry[]> = {};
  for (const pid of validProfileIds) {
    const merged = sanitizeCuratorHistoryList(
      [...(localMap?.[pid] ?? []), ...(cloudMap?.[pid] ?? [])],
      limit
    );
    if (merged.length > 0) {
      result[pid] = merged;
    }
  }
  return result;
}

/**
 * Extracts AniList IDs recommended in previous saved consultations so subsequent
 * consultations do not repeat the same titles across sessions or page reloads.
 */
export function extractHistoryCooldownIds(
  entries: readonly CuratorHistoryEntry[],
  maxIds = 280
): number[] {
  const seen = new Set<number>();
  for (const entry of entries) {
    for (const card of entry.recommendations) {
      if (typeof card.anilistId === 'number' && card.anilistId > 0) {
        seen.add(card.anilistId);
        if (seen.size >= maxIds) return Array.from(seen);
      }
    }
  }
  return Array.from(seen);
}



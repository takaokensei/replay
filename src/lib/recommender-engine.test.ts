import test from 'node:test';
import assert from 'node:assert/strict';
import type { GameItem } from './games-logic.ts';
import {
  buildHardExclusionIndex,
  buildHierarchicalTasteProfile,
  parseNegativeConstraintsFromPrompt,
  scoreAndFilterCandidates,
  verifyZeroRepeatRecommendations,
  type AnimeCandidate,
} from './recommender-engine.ts';

function makeAnime(overrides: Partial<GameItem>): GameItem {
  return {
    id: overrides.id ?? 1,
    mediaType: 'anime',
    title: overrides.title ?? 'Steins;Gate',
    developer: overrides.developer ?? 'White Fox',
    platform: 'MyAnimeList',
    genre: overrides.genre ?? 'Ficção Científica',
    releaseYear: overrides.releaseYear ?? 2011,
    status: overrides.status ?? 'completed',
    rating: overrides.rating ?? null,
    hoursPlayed: 0,
    isFavorite: overrides.isFavorite ?? false,
    coverUrl: overrides.coverUrl ?? null,
    accentTone: overrides.accentTone ?? 'slate',
    summary: overrides.summary ?? '',
    notes: '',
    sessions: overrides.sessions ?? [],
    goals: overrides.goals ?? [],
    achievements: overrides.achievements ?? [],
    externalId: overrides.externalId ?? null,
    createdAt: overrides.createdAt ?? '2025-01-01T00:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

test('buildHardExclusionIndex blocks exact MAL/AniList IDs, titles, franchise roots, and feedback items', () => {
  const library: GameItem[] = [
    makeAnime({ id: 1, title: 'Attack on Titan', externalId: 'mal:16498', status: 'completed' }),
    makeAnime({ id: 2, title: 'Bleach', externalId: '269', status: 'completed' }),
    makeAnime({ id: 3, title: 'Sword Art Online', externalId: 'mal:11757', status: 'dropped' }),
  ];

  const exclusion = buildHardExclusionIndex(library, [
    {
      anilistId: 99999,
      malId: 55555,
      title: 'Monster',
      reason: 'already_watched',
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ]);

  assert.equal(exclusion.malIds.has(16498), true);
  assert.equal(exclusion.malIds.has(11757), true);
  assert.equal(exclusion.anilistIds.has(99999), true);
  assert.equal(exclusion.franchiseRoots.has('attack on titan'), true);
});

test('scoreAndFilterCandidates mathematically blocks watched titles, franchise sequels, and negative prompt tags', () => {
  const library: GameItem[] = [
    makeAnime({
      id: 1,
      title: 'Steins;Gate',
      externalId: 'mal:9253',
      genre: 'Ficção Científica',
      developer: 'White Fox',
      isFavorite: true,
      rating: 5,
    }),
    makeAnime({
      id: 2,
      title: 'Attack on Titan',
      externalId: '16498',
      genre: 'Ação',
      status: 'completed',
    }),
    makeAnime({
      id: 3,
      title: 'Generic Isekai',
      externalId: 'mal:99001',
      genre: 'Fantasia',
      status: 'dropped',
      rating: 1,
    }),
  ];

  const exclusion = buildHardExclusionIndex(library);
  const franchiseBlockedIds = new Set<number>([30484, 25777]); // Steins;Gate 0 + AoT S2
  const profile = buildHierarchicalTasteProfile(library);
  const constraints = parseNegativeConstraintsFromPrompt(
    'Quero suspense psicológico curto, sem isekai e sem ecchi',
    'custom'
  );

  const candidates: AnimeCandidate[] = [
    {
      anilistId: 30484,
      malId: 30484,
      title: 'Steins;Gate 0',
      coverUrl: 'https://example.com/sg0.jpg',
      genres: ['Sci-Fi', 'Thriller'],
      tags: [{ name: 'Time Manipulation', rank: 95 }],
      studios: ['White Fox'],
      synopsis: 'Sequel',
      episodes: 23,
      averageScore: 84,
      popularity: 200000,
      graphVoteWeight: 20,
      recommendedBySeeds: ['Steins;Gate'],
      source: 'graph',
    },
    {
      anilistId: 1001,
      malId: 1001,
      title: 'Attack on Titan Season 3',
      coverUrl: 'https://example.com/aot3.jpg',
      genres: ['Action'],
      tags: [],
      studios: ['Wit Studio'],
      synopsis: 'Sequel caught by franchise root too',
      episodes: 12,
      averageScore: 86,
      popularity: 300000,
      graphVoteWeight: 18,
      recommendedBySeeds: ['Attack on Titan'],
      source: 'graph',
    },
    {
      anilistId: 2002,
      malId: 2002,
      title: 'Overpowered in Another World',
      coverUrl: 'https://example.com/isekai.jpg',
      genres: ['Fantasy', 'Ecchi'],
      tags: [{ name: 'Isekai', rank: 96 }],
      studios: ['Studio X'],
      synopsis: 'Blocked by negative prompt constraints',
      episodes: 12,
      averageScore: 72,
      popularity: 120000,
      graphVoteWeight: 5,
      recommendedBySeeds: [],
      source: 'discovery',
    },
    {
      anilistId: 3003,
      malId: 3003,
      title: 'ID:INVADED',
      coverUrl: 'https://example.com/id.jpg',
      genres: ['Sci-Fi', 'Mystery', 'Psychological'],
      tags: [{ name: 'Detective', rank: 88 }],
      studios: ['NAZ'],
      synopsis: 'Unseen short sci-fi mystery',
      episodes: 13,
      averageScore: 78,
      popularity: 95000,
      graphVoteWeight: 12,
      recommendedBySeeds: ['Steins;Gate'],
      source: 'graph',
    },
  ];

  const scored = scoreAndFilterCandidates(
    candidates,
    exclusion,
    franchiseBlockedIds,
    profile,
    constraints
  );

  assert.equal(scored.length, 1);
  assert.equal(scored[0].title, 'ID:INVADED');
});

test('verifyZeroRepeatRecommendations strips hallucinated or blocked IDs returned by LLM', () => {
  const library: GameItem[] = [
    makeAnime({ id: 1, title: 'Death Note', externalId: 'mal:1535', status: 'completed' }),
  ];
  const exclusion = buildHardExclusionIndex(library);
  const franchiseBlockedIds = new Set<number>([1535]);

  const validCandidate: AnimeCandidate = {
    anilistId: 5005,
    malId: 5005,
    title: 'Odd Taxi',
    coverUrl: 'https://example.com/oddtaxi.jpg',
    genres: ['Mystery', 'Drama'],
    tags: [{ name: 'Ensemble Cast', rank: 90 }],
    studios: ['OLM'],
    synopsis: 'Tightly plotted mystery',
    episodes: 13,
    averageScore: 86,
    popularity: 110000,
    graphVoteWeight: 9,
    recommendedBySeeds: ['Death Note'],
    source: 'graph',
  };

  const allowedMap = new Map([[5005, { ...validCandidate, hybridScore: 74 }]]);
  const verified = verifyZeroRepeatRecommendations(
    [
      {
        anilistId: 1535, // Watched / not in allowedMap -> must be stripped!
        matchScore: 99,
        headline: 'Leak attempt',
        whyItFits: 'Should never appear',
        connectedTo: [],
        vibeTags: [],
      },
      {
        anilistId: 999999, // Hallucinated ID -> must be stripped!
        matchScore: 95,
        headline: 'Hallucination',
        whyItFits: 'Should never appear',
        connectedTo: [],
        vibeTags: [],
      },
      {
        anilistId: 5005,
        matchScore: 94,
        headline: 'Mistério cirúrgico sem gordura',
        whyItFits: 'Conecta cada personagem com a mesma precisão narrativa de thrillers clássicos.',
        connectedTo: ['Death Note'],
        vibeTags: ['Mistério', '13 eps'],
      },
    ],
    allowedMap,
    exclusion,
    franchiseBlockedIds
  );

  assert.equal(verified.length, 1);
  assert.equal(verified[0].anilistId, 5005);
  assert.equal(verified[0].title, 'Odd Taxi');
});

test('parseNegativeConstraintsFromPrompt extracts positive genres, era, format, explicit episodes, reference title, and quick filters', () => {
  const c1 = parseNegativeConstraintsFromPrompt(
    'Quero suspense psicológico dos anos 2000 parecido com Monster sem romance até 12 eps',
    'custom',
    ['no_isekai', 'high_rated']
  );
  assert.equal(c1.includeGenres.includes('Psychological'), true);
  assert.equal(c1.includeGenres.includes('Thriller'), true);
  assert.equal(c1.includeGenres.includes('Romance'), false);
  assert.equal(c1.excludeGenres.includes('Romance'), true);
  assert.equal(c1.excludeTags.includes('Isekai'), true);
  assert.equal(c1.minYear, 2000);
  assert.equal(c1.maxYear, 2009);
  assert.equal(c1.maxEpisodes, 12);
  assert.equal(c1.minScore, 78);
  assert.equal(c1.referenceTitle, 'Monster');

  const c2 = parseNegativeConstraintsFromPrompt('Filme emocionante de fantasia', 'movies');
  assert.equal(c2.preferredFormat, 'MOVIE');
  assert.equal(c2.includeGenres.includes('Fantasy'), true);
  assert.equal(c2.includeGenres.includes('Drama'), true);
});

test('selectDiverseTopCandidates caps studio concentration and sessionExcludedIds prevents batch repeats', async () => {
  const { selectDiverseTopCandidates } = await import('./recommender-engine.ts');
  const library: GameItem[] = [
    makeAnime({ id: 1, title: 'Frieren', externalId: 'mal:52991', genre: 'Fantasia', isFavorite: true, rating: 5 }),
  ];
  const exclusion = buildHardExclusionIndex(library);
  const profile = buildHierarchicalTasteProfile(library);
  const constraints = parseNegativeConstraintsFromPrompt('', 'dna_hidden_gems');

  const makeCand = (id: number, title: string, studio: string, score: number): AnimeCandidate => ({
    anilistId: id,
    malId: id,
    title,
    coverUrl: `https://example.com/${id}.jpg`,
    genres: ['Fantasy', 'Adventure'],
    tags: [],
    studios: [studio],
    synopsis: 'Test',
    episodes: 12,
    averageScore: score,
    popularity: 60000,
    graphVoteWeight: 5,
    recommendedBySeeds: ['Frieren'],
    source: 'graph',
  });

  const candidates = [
    makeCand(10, 'Madhouse Show A', 'Madhouse', 88),
    makeCand(11, 'Madhouse Show B', 'Madhouse', 87),
    makeCand(12, 'Madhouse Show C', 'Madhouse', 86),
    makeCand(13, 'Bones Show D', 'Bones', 84),
    makeCand(14, 'Mushishi', 'Artland', 89),
    makeCand(15, 'Mushishi Season 2', 'Artland', 88), // Duplicate unseen franchise root -> collapsed
  ];

  // Session exclusion drops #10 cleanly
  const scored = scoreAndFilterCandidates(
    candidates,
    exclusion,
    new Set(),
    profile,
    constraints,
    new Set([10])
  );
  assert.equal(scored.some((c) => c.anilistId === 10), false);
  // Duplicate franchise Mushishi Season 2 should be collapsed
  assert.equal(scored.filter((c) => c.title.startsWith('Mushishi')).length, 1);

  const diverse = selectDiverseTopCandidates(scored, 3, 1);
  assert.equal(diverse.length, 3);
  const studios = diverse.map((c) => c.studios[0]);
  assert.equal(new Set(studios).size, 3);
});

test('deriveCuratorIdentity adapts curator name to dominant genre and large eclectic libraries', async () => {
  const { deriveCuratorIdentity } = await import('./recommender-engine.ts');

  const fantasyProfile = buildHierarchicalTasteProfile([
    makeAnime({ id: 1, title: 'Frieren', genre: 'Fantasia', isFavorite: true, rating: 5 }),
    makeAnime({ id: 2, title: 'Dungeon Meshi', genre: 'Fantasia', rating: 5 }),
  ]);
  const fantasyId = deriveCuratorIdentity(fantasyProfile, 'pt-BR');
  assert.equal(fantasyId.id, 'fantasy_oracle');
  assert.equal(fantasyId.name, 'Oráculo da Fantasia');

  const scifiProfile = buildHierarchicalTasteProfile([
    makeAnime({ id: 3, title: 'Steins;Gate', genre: 'Ficção Científica', isFavorite: true, rating: 5 }),
  ]);
  assert.equal(deriveCuratorIdentity(scifiProfile, 'pt-BR').name, 'Navegador do Horizonte');
  assert.equal(deriveCuratorIdentity(scifiProfile, 'en').name, 'Horizon Navigator');

  const mysteryProfile = buildHierarchicalTasteProfile([
    makeAnime({ id: 4, title: 'Monster', genre: 'Mistério', isFavorite: true, rating: 5 }),
  ]);
  assert.equal(deriveCuratorIdentity(mysteryProfile, 'pt-BR').name, 'Arquiteto do Enigma');
});

test('curator consultation history persists per profile and extracts anti-repeat cooldown IDs', async () => {
  const {
    loadCuratorHistory,
    saveCuratorHistory,
    extractHistoryCooldownIds,
  } = await import('./recommender-engine.ts');

  const mem = new Map<string, string>();
  const storage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
  };

  saveCuratorHistory(
    'prof-1',
    [
      {
        id: 'h-1',
        createdAt: '2026-12-14T15:00:00.000Z',
        mood: 'dna_hidden_gems',
        prompt: 'Fantasia profunda',
        quickFilters: [],
        summary: 'Resumo',
        recommendations: [
          {
            anilistId: 901,
            malId: 901,
            title: 'Mushishi',
            coverUrl: 'https://example.com/901.jpg',
            genres: ['Fantasy'],
            studios: ['Artland'],
            synopsis: 'Quiet supernatural journeys',
            matchScore: 95,
            headline: 'Contemplação rara',
            whyItFits: 'Combina com Frieren',
            connectedTo: ['Frieren'],
            vibeTags: ['Fantasia'],
            source: 'graph',
          },
          {
            anilistId: 902,
            malId: 902,
            title: 'Seirei no Moribito',
            coverUrl: 'https://example.com/902.jpg',
            genres: ['Fantasy'],
            studios: ['Production I.G'],
            synopsis: 'Bodyguard fantasy epic',
            matchScore: 93,
            headline: 'Épico contido',
            whyItFits: 'Construção de mundo impecável',
            connectedTo: ['Frieren'],
            vibeTags: ['Fantasia'],
            source: 'graph',
          },
        ],
      },
    ],
    storage
  );

  const loaded = loadCuratorHistory('prof-1', storage);
  assert.equal(loaded.length, 1);
  assert.deepEqual(extractHistoryCooldownIds(loaded), [901, 902]);
});

test('explicit prompt ("anime de romance parecido com Hyouka") dominates over unrelated DNA graph neighbors even on dna_hidden_gems tab', () => {
  const library: GameItem[] = [
    makeAnime({
      id: 1,
      title: 'Attack on Titan',
      externalId: 'mal:16498',
      genre: 'Ação',
      developer: 'MAPPA',
      isFavorite: true,
      rating: 5,
    }),
    makeAnime({
      id: 2,
      title: 'Vinland Saga',
      externalId: 'mal:37521',
      genre: 'Ação',
      developer: 'MAPPA',
      isFavorite: true,
      rating: 5,
    }),
    makeAnime({
      id: 3,
      title: 'Frieren',
      externalId: 'mal:52991',
      genre: 'Fantasia',
      developer: 'Madhouse',
      isFavorite: true,
      rating: 5,
    }),
  ];

  const exclusion = buildHardExclusionIndex(library);
  const profile = buildHierarchicalTasteProfile(library);
  const constraints = parseNegativeConstraintsFromPrompt(
    'anime de romance parecido com Hyouka',
    'dna_hidden_gems'
  );

  assert.equal(constraints.includeGenres.includes('Romance'), true);
  assert.equal(constraints.referenceTitle, 'Hyouka');
  assert.equal(constraints.hasExplicitPrompt, true);
  assert.equal(constraints.preferHiddenGems, false);

  const candidates: AnimeCandidate[] = [
    {
      anilistId: 7001,
      malId: 7001,
      title: 'Unrelated Action DNA Favorite',
      coverUrl: 'https://example.com/dna.jpg',
      genres: ['Action', 'Fantasy'],
      tags: [],
      studios: ['MAPPA'],
      synopsis: 'Generic DNA neighbor that used to hijack the shortlist',
      episodes: 24,
      averageScore: 86,
      popularity: 90000,
      graphVoteWeight: 18,
      recommendedBySeeds: ['Attack on Titan', 'Vinland Saga', 'Frieren'],
      source: 'graph',
    },
    {
      anilistId: 7002,
      malId: 7002,
      title: 'Yahari Ore no Seishun Love Comedy wa Machigatteiru',
      coverUrl: 'https://example.com/oregairu.jpg',
      genres: ['Comedy', 'Drama', 'Romance', 'Slice of Life'],
      tags: [{ name: 'School', rank: 90 }],
      studios: ['feel.'],
      synopsis: 'Cynical high schooler solves club mysteries with slow-burn romance',
      episodes: 13,
      averageScore: 81,
      popularity: 480000,
      graphVoteWeight: 9,
      recommendedBySeeds: ['Hyouka'],
      source: 'reference',
    },
    {
      anilistId: 7003,
      malId: 7003,
      title: 'Kokoro Connect',
      coverUrl: 'https://example.com/kokoro.jpg',
      genres: ['Drama', 'Romance', 'Slice of Life', 'Supernatural'],
      tags: [{ name: 'School Club', rank: 85 }],
      studios: ['SILVER LINK.'],
      synopsis: 'High school club members navigate strange phenomena and feelings',
      episodes: 13,
      averageScore: 76,
      popularity: 180000,
      graphVoteWeight: 6,
      recommendedBySeeds: [],
      source: 'web',
    },
  ];

  const scored = scoreAndFilterCandidates(
    candidates,
    exclusion,
    new Set<number>(),
    profile,
    constraints
  );

  assert.equal(scored[0].title, 'Yahari Ore no Seishun Love Comedy wa Machigatteiru');
  assert.equal(scored[1].title, 'Kokoro Connect');
  assert.equal(scored[2].title, 'Unrelated Action DNA Favorite');
  assert.ok(scored[0].hybridScore > scored[2].hybridScore + 50);
  assert.ok(scored[1].hybridScore > scored[2].hybridScore + 40);
});

test('free_search mode disables DNA genre/studio bias and hidden-gem penalty while still blocking library titles', () => {
  const library: GameItem[] = [
    makeAnime({
      id: 1,
      title: 'Frieren',
      externalId: 'mal:52991',
      genre: 'Fantasia',
      developer: 'Madhouse',
      isFavorite: true,
      rating: 5,
    }),
    makeAnime({
      id: 2,
      title: 'Dropped Romance',
      externalId: 'mal:99901',
      genre: 'Drama',
      status: 'dropped',
      rating: 1,
    }),
  ];

  const exclusion = buildHardExclusionIndex(library);
  const profile = buildHierarchicalTasteProfile(library);
  const constraints = parseNegativeConstraintsFromPrompt('', 'free_search');

  assert.equal(constraints.isFreeSearch, true);
  assert.equal(constraints.preferHiddenGems, false);

  const candidates: AnimeCandidate[] = [
    {
      anilistId: 52991,
      malId: 52991,
      title: 'Frieren',
      coverUrl: 'https://example.com/frieren.jpg',
      genres: ['Fantasy'],
      tags: [],
      studios: ['Madhouse'],
      synopsis: 'Already in library -> must stay blocked',
      episodes: 28,
      averageScore: 91,
      popularity: 500000,
      graphVoteWeight: 10,
      recommendedBySeeds: [],
      source: 'discovery',
    },
    {
      anilistId: 8001,
      malId: 8001,
      title: 'Higher Rated Drama Classic',
      coverUrl: 'https://example.com/drama.jpg',
      genres: ['Drama', 'Romance'],
      tags: [],
      studios: ['Kyoto Animation'],
      synopsis: 'Acclaimed drama outside library DNA',
      episodes: 13,
      averageScore: 88,
      popularity: 520000,
      graphVoteWeight: 0,
      recommendedBySeeds: [],
      source: 'discovery',
    },
    {
      anilistId: 8002,
      malId: 8002,
      title: 'Lower Rated Fantasy DNA Match',
      coverUrl: 'https://example.com/fantasy.jpg',
      genres: ['Fantasy'],
      tags: [],
      studios: ['Madhouse'],
      synopsis: 'Matches library DNA studio & genre but lower quality',
      episodes: 12,
      averageScore: 76,
      popularity: 120000,
      graphVoteWeight: 10,
      recommendedBySeeds: ['Frieren'],
      source: 'graph',
    },
  ];

  const scored = scoreAndFilterCandidates(
    candidates,
    exclusion,
    new Set<number>(),
    profile,
    constraints
  );

  assert.equal(scored.length, 2);
  assert.equal(scored[0].title, 'Higher Rated Drama Classic');
});



import { getItemMediaType, type GameItem } from '@/src/lib/games-logic';
import type { AppLocale } from '@/src/lib/i18n';

export type MilestoneIconKey =
  | 'library'
  | 'episodes'
  | 'clock'
  | 'completed'
  | 'enthusiast'
  | 'mystery'
  | 'romance'
  | 'action'
  | 'fantasy'
  | 'scifi'
  | 'drama';

export type MilestoneShape = 'hexagon' | 'octagon' | 'shield' | 'crest';

export interface LibraryMilestone {
  id: string;
  category: string;
  tierLabel: string;
  tierIndex: number;
  maxTier: number;
  title: string;
  description: string;
  metricValue: string;
  currentValue: number;
  nextThreshold: number | null;
  nextThresholdLabel: string | null;
  progressPercent: number;
  isMax: boolean;
  shape: MilestoneShape;
  icon: MilestoneIconKey;
}

export interface LibraryMilestonesResult {
  current: LibraryMilestone[];
  previous: LibraryMilestone[];
  totalUnlocked: number;
}

interface TierSpec {
  threshold: number;
  tierLabelPt: string;
  tierLabelEn: string;
  titlePt: string;
  titleEn: string;
  descPt: string;
  descEn: string;
}

function getShapeForIcon(icon: MilestoneIconKey): MilestoneShape {
  switch (icon) {
    case 'library':
    case 'fantasy':
      return 'hexagon';
    case 'episodes':
    case 'clock':
    case 'scifi':
      return 'octagon';
    case 'completed':
    case 'enthusiast':
    case 'drama':
      return 'crest';
    case 'mystery':
    case 'romance':
    case 'action':
    default:
      return 'shield';
  }
}

function evaluateTieredChain(
  chainId: string,
  categoryPt: string,
  categoryEn: string,
  icon: MilestoneIconKey,
  value: number,
  metricFormatter: (v: number, isPt: boolean) => string,
  tiers: TierSpec[],
  isPt: boolean
): { current: LibraryMilestone | null; previous: LibraryMilestone[] } {
  const shape = getShapeForIcon(icon);
  const unlocked: LibraryMilestone[] = [];
  for (let idx = 0; idx < tiers.length; idx += 1) {
    const tier = tiers[idx];
    if (value >= tier.threshold) {
      const nextTier = tiers[idx + 1] ?? null;
      const isMax = nextTier === null;
      const progressPercent = isMax
        ? 100
        : Math.max(
            8,
            Math.min(
              99,
              Math.round(
                ((value - tier.threshold) /
                  Math.max(1, nextTier.threshold - tier.threshold)) *
                  100
              )
            )
          );
      unlocked.push({
        id: `${chainId}-t${idx + 1}`,
        category: isPt ? categoryPt : categoryEn,
        tierLabel: isPt ? tier.tierLabelPt : tier.tierLabelEn,
        tierIndex: idx + 1,
        maxTier: tiers.length,
        title: isPt ? tier.titlePt : tier.titleEn,
        description: isPt ? tier.descPt : tier.descEn,
        metricValue: metricFormatter(value, isPt),
        currentValue: value,
        nextThreshold: nextTier ? nextTier.threshold : null,
        nextThresholdLabel: nextTier
          ? metricFormatter(nextTier.threshold, isPt)
          : null,
        progressPercent,
        isMax,
        shape,
        icon,
      });
    }
  }
  if (unlocked.length === 0) return { current: null, previous: [] };
  const current = unlocked[unlocked.length - 1];
  const previous = unlocked.slice(0, -1).reverse();
  return { current, previous };
}

const GENRE_MILESTONE_META: Array<{
  match: string[];
  categoryPt: string;
  categoryEn: string;
  icon: MilestoneIconKey;
  titleBasePt: string;
  titleBaseEn: string;
  descPt: string;
  descEn: string;
}> = [
  {
    match: ['mistério', 'mystery', 'suspense', 'thriller'],
    categoryPt: 'Mistério',
    categoryEn: 'Mystery',
    icon: 'mystery',
    titleBasePt: 'Olhar Investigativo',
    titleBaseEn: 'Sharp Observer',
    descPt: 'Narrativas cheias de pistas e reviravoltas na sua coleção.',
    descEn: 'Stories built on clues, deduction, and unexpected turns.',
  },
  {
    match: ['romance'],
    categoryPt: 'Romance',
    categoryEn: 'Romance',
    icon: 'romance',
    titleBasePt: 'Histórias de Afeto',
    titleBaseEn: 'Hopeless Romantic',
    descPt: 'Coleção marcada por vínculos, encontros e finais memoráveis.',
    descEn: 'A collection rich in relationships and heartfelt arcs.',
  },
  {
    match: ['ação', 'action', 'aventura', 'adventure'],
    categoryPt: 'Ação e Aventura',
    categoryEn: 'Action & Adventure',
    icon: 'action',
    titleBasePt: 'Espírito de Jornada',
    titleBaseEn: 'Trailblazer',
    descPt: 'Grandes arcos, confrontos decisivos e mundos em movimento.',
    descEn: 'Expansive journeys, decisive duels, and worlds in motion.',
  },
  {
    match: ['fantasia', 'fantasy', 'rpg'],
    categoryPt: 'Fantasia e RPG',
    categoryEn: 'Fantasy & RPG',
    icon: 'fantasy',
    titleBasePt: 'Cartógrafo de Mundos',
    titleBaseEn: 'Worldbuilder',
    descPt: 'Múltiplos universos, sistemas de magia e sagas longas.',
    descEn: 'Multiple realms, lore-rich systems, and long-form sagas.',
  },
  {
    match: ['ficção científica', 'sci-fi', 'psicológico', 'psychological'],
    categoryPt: 'Ficção e Psicológico',
    categoryEn: 'Sci-Fi & Psychological',
    icon: 'scifi',
    titleBasePt: 'Além do Horizonte',
    titleBaseEn: 'Beyond the Horizon',
    descPt: 'Obras que desafiam percepção, tempo e escolhas humanas.',
    descEn: 'Works that explore time, mind, and speculative futures.',
  },
  {
    match: ['drama', 'slice of life'],
    categoryPt: 'Drama e Cotidiano',
    categoryEn: 'Drama & Slice of Life',
    icon: 'drama',
    titleBasePt: 'Beleza do Cotidiano',
    titleBaseEn: 'Everyday Resonance',
    descPt: 'Histórias centradas em personagens e momentos genuínos.',
    descEn: 'Character-driven stories anchored in human moments.',
  },
];

/**
 * Computes Apple Music Replay–inspired Library Milestones strictly from real
 * library data (zero fabricated stats). Separates current highest unlocked
 * tiers from previous levels for progressive disclosure inside Profile Drawer.
 */
export function computeLibraryMilestones(
  items: GameItem[],
  locale: AppLocale = 'pt-BR'
): LibraryMilestonesResult {
  const isPt = locale === 'pt-BR';
  const current: LibraryMilestone[] = [];
  const previous: LibraryMilestone[] = [];

  if (items.length === 0) {
    return { current, previous, totalUnlocked: 0 };
  }

  const totalCount = items.length;
  const completedItems = items.filter((i) => i.status === 'completed');
  const completedCount = completedItems.length;
  const totalEpisodes = items.reduce(
    (sum, item) =>
      sum +
      (getItemMediaType(item) === 'anime'
        ? Math.max(0, item.episodesWatched ?? 0)
        : 0),
    0
  );
  const totalHours = items.reduce(
    (sum, item) => sum + Math.max(0, item.hoursPlayed ?? 0),
    0
  );

  const ratedItems = items.filter(
    (i) => typeof i.rating === 'number' && i.rating >= 1 && i.rating <= 5
  );
  const meanRating =
    ratedItems.length > 0
      ? ratedItems.reduce((sum, i) => sum + (i.rating ?? 0), 0) /
        ratedItems.length
      : null;

  // 1. Collection Volume Milestones (25 -> 100 -> 250 -> 500)
  const volumeChain = evaluateTieredChain(
    'volume',
    'Coleção',
    'Collection',
    'library',
    totalCount,
    (v, pt) => (pt ? `${v} títulos` : `${v} titles`),
    [
      {
        threshold: 25,
        tierLabelPt: 'Nível 1',
        tierLabelEn: 'Level 1',
        titlePt: 'Estante em Formação',
        titleEn: 'Growing Shelf',
        descPt: '25 títulos reunidos na sua biblioteca pessoal.',
        descEn: '25 titles gathered in your personal library.',
      },
      {
        threshold: 100,
        tierLabelPt: 'Nível 2',
        tierLabelEn: 'Level 2',
        titlePt: 'Acervo Centenário',
        titleEn: 'Century Archive',
        descPt: '100 obras catalogadas com histórico e progresso.',
        descEn: '100 works catalogued with history and progress.',
      },
      {
        threshold: 250,
        tierLabelPt: 'Nível 3',
        tierLabelEn: 'Level 3',
        titlePt: 'Curador Dedicado',
        titleEn: 'Dedicated Curator',
        descPt: 'Mais de 250 títulos acompanhados de perto.',
        descEn: 'Over 250 titles tracked across your collection.',
      },
      {
        threshold: 500,
        tierLabelPt: 'Marco 500',
        tierLabelEn: '500 Mark',
        titlePt: 'Coleção de Referência',
        titleEn: 'Reference Library',
        descPt: 'Ultrapassou 500 títulos registrados. Lembre de fazer uma pausa.',
        descEn: 'Passed 500 catalogued titles. Remember to stretch between episodes.',
      },
    ],
    isPt
  );
  if (volumeChain.current) current.push(volumeChain.current);
  previous.push(...volumeChain.previous);

  // 2. Episodes Watched Endurance Milestones
  const episodeChain = evaluateTieredChain(
    'episodes',
    'Episódios',
    'Episodes',
    'episodes',
    totalEpisodes,
    (v, pt) => (pt ? `${v.toLocaleString('pt-BR')} ep` : `${v.toLocaleString('en-US')} ep`),
    [
      {
        threshold: 250,
        tierLabelPt: 'Nível 1',
        tierLabelEn: 'Level 1',
        titlePt: 'Ritmo Constante',
        titleEn: 'Steady Pace',
        descPt: '250 episódios assistidos e registrados.',
        descEn: '250 episodes watched and logged.',
      },
      {
        threshold: 1000,
        tierLabelPt: 'Nível 2',
        tierLabelEn: 'Level 2',
        titlePt: 'Maratona de Mil',
        titleEn: 'Thousand-Episode Run',
        descPt: 'Mais de 1.000 episódios acompanhados na sua jornada.',
        descEn: 'Over 1,000 episodes watched along the way.',
      },
      {
        threshold: 3000,
        tierLabelPt: 'Nível 3',
        tierLabelEn: 'Level 3',
        titlePt: 'Resistência Cinematográfica',
        titleEn: 'Endurance Viewer',
        descPt: '3.000 episódios concluídos — consistência digna de veterano.',
        descEn: '3,000 episodes completed — veteran consistency.',
      },
      {
        threshold: 7500,
        tierLabelPt: 'Máximo',
        tierLabelEn: 'Max',
        titlePt: 'Arquivo Vivo',
        titleEn: 'Living Archive',
        descPt: 'Mais de 7.500 episódios assistidos ao longo do tempo.',
        descEn: 'Over 7,500 episodes watched over time.',
      },
    ],
    isPt
  );
  if (episodeChain.current) current.push(episodeChain.current);
  previous.push(...episodeChain.previous);

  // 3. Time Logged Milestones
  const hoursChain = evaluateTieredChain(
    'hours',
    'Tempo',
    'Time',
    'clock',
    totalHours,
    (v) => `${v.toLocaleString(isPt ? 'pt-BR' : 'en-US')} h`,
    [
      {
        threshold: 100,
        tierLabelPt: 'Nível 1',
        tierLabelEn: 'Level 1',
        titlePt: 'Primeiras Cem Horas',
        titleEn: 'First Hundred Hours',
        descPt: '100 horas registradas entre animes e jogos.',
        descEn: '100 hours logged across anime and games.',
      },
      {
        threshold: 500,
        tierLabelPt: 'Nível 2',
        tierLabelEn: 'Level 2',
        titlePt: 'Longa Duração',
        titleEn: 'Long Form',
        descPt: 'Mais de 500 horas dedicadas ao seu catálogo.',
        descEn: 'Over 500 hours spent across your catalog.',
      },
      {
        threshold: 1500,
        tierLabelPt: 'Máximo',
        tierLabelEn: 'Max',
        titlePt: 'Tempo Bem Vivido',
        titleEn: 'Time Well Spent',
        descPt: 'Mais de 1.500 horas registradas no REPLAY.',
        descEn: 'Over 1,500 hours logged in REPLAY.',
      },
    ],
    isPt
  );
  if (hoursChain.current) current.push(hoursChain.current);
  previous.push(...hoursChain.previous);

  // 4. Completionist Milestones
  const completionChain = evaluateTieredChain(
    'completed',
    'Conclusões',
    'Completions',
    'completed',
    completedCount,
    (v, pt) => (pt ? `${v} concluídos` : `${v} completed`),
    [
      {
        threshold: 20,
        tierLabelPt: 'Nível 1',
        tierLabelEn: 'Level 1',
        titlePt: 'Até os Créditos',
        titleEn: 'Through the Credits',
        descPt: '20 títulos concluídos do início ao fim.',
        descEn: '20 titles finished from opening to credits.',
      },
      {
        threshold: 100,
        tierLabelPt: 'Nível 2',
        tierLabelEn: 'Level 2',
        titlePt: 'Cem Finais',
        titleEn: 'Hundred Endings',
        descPt: '100 histórias concluídas com registro completo.',
        descEn: '100 stories finished with complete records.',
      },
      {
        threshold: 300,
        tierLabelPt: 'Máximo',
        tierLabelEn: 'Max',
        titlePt: 'Memória de Catálogo',
        titleEn: 'Completionist',
        descPt: 'Mais de 300 obras concluídas na coleção.',
        descEn: 'Over 300 works completed in your collection.',
      },
    ],
    isPt
  );
  if (completionChain.current) current.push(completionChain.current);
  previous.push(...completionChain.previous);

  // 5. High Mean Rating / Enthusiast Taste (anime.plus homage, refined Apple voice)
  if (ratedItems.length >= 10 && meanRating !== null && meanRating >= 4.4) {
    const formattedMean = meanRating
      .toFixed(2)
      .replace('.', isPt ? ',' : '.');
    current.push({
      id: 'enthusiast-mean',
      category: isPt ? 'Avaliações' : 'Ratings',
      tierLabel: isPt ? 'Média alta' : 'High Mean',
      tierIndex: 1,
      maxTier: 1,
      title: isPt ? 'Entusiasta de Carteirinha' : 'Pure Enthusiast',
      description: isPt
        ? `Média de ${formattedMean} / 5 em ${ratedItems.length} títulos — você sabe escolher o que realmente ama.`
        : `Average of ${formattedMean} / 5 across ${ratedItems.length} titles — you know what you love.`,
      metricValue: `${formattedMean} / 5`,
      currentValue: Number(meanRating.toFixed(2)),
      nextThreshold: null,
      nextThresholdLabel: null,
      progressPercent: 100,
      isMax: true,
      shape: 'crest',
      icon: 'enthusiast',
    });
  }

  // 6. Top Genre Mastery Chains (show up to top 3 unlocked genres so Profile Drawer stays calm & scannable)
  const genreResults: Array<{
    count: number;
    current: LibraryMilestone;
    previous: LibraryMilestone[];
  }> = [];

  for (const spec of GENRE_MILESTONE_META) {
    const count = items.filter((item) => {
      const normalized = (item.genre || '').toLowerCase();
      return spec.match.some((token) => normalized.includes(token));
    }).length;
    if (count < 5) continue;

    const chain = evaluateTieredChain(
      `genre-${spec.categoryEn.toLowerCase().replace(/[^a-z]+/g, '-')}`,
      spec.categoryPt,
      spec.categoryEn,
      spec.icon,
      count,
      (v, pt) => (pt ? `${v} títulos` : `${v} titles`),
      [
        {
          threshold: 5,
          tierLabelPt: 'Nível 1',
          tierLabelEn: 'Level 1',
          titlePt: spec.titleBasePt,
          titleEn: spec.titleBaseEn,
          descPt: spec.descPt,
          descEn: spec.descEn,
        },
        {
          threshold: 15,
          tierLabelPt: 'Nível 2',
          tierLabelEn: 'Level 2',
          titlePt: spec.titleBasePt,
          titleEn: spec.titleBaseEn,
          descPt: spec.descPt,
          descEn: spec.descEn,
        },
        {
          threshold: 35,
          tierLabelPt: 'Nível 3',
          tierLabelEn: 'Level 3',
          titlePt: spec.titleBasePt,
          titleEn: spec.titleBaseEn,
          descPt: spec.descPt,
          descEn: spec.descEn,
        },
        {
          threshold: 75,
          tierLabelPt: 'Máximo',
          tierLabelEn: 'Max',
          titlePt: spec.titleBasePt,
          titleEn: spec.titleBaseEn,
          descPt: spec.descPt,
          descEn: spec.descEn,
        },
      ],
      isPt
    );
    if (chain.current) {
      genreResults.push({
        count,
        current: chain.current,
        previous: chain.previous,
      });
    }
  }

  genreResults
    .sort((a, b) => b.count - a.count)
    .slice(0, 3)
    .forEach((entry) => {
      current.push(entry.current);
      previous.push(...entry.previous);
    });

  return {
    current,
    previous,
    totalUnlocked: current.length + previous.length,
  };
}

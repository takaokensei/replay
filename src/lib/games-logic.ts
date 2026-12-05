export type GameStatus =
  | 'playing'
  | 'completed'
  | 'wishlist'
  | 'paused'
  | 'dropped';

export type SidebarCollection =
  | 'all'
  | 'favorites'
  | 'playing'
  | 'completed'
  | 'wishlist'
  | 'paused'
  | 'dropped';

export type SortOption = 'updated' | 'title' | 'rating' | 'hours' | 'year';

export interface GameSession {
  id: string;
  date: string;
  hours: number;
  note: string;
}

export interface GameGoal {
  id: string;
  text: string;
  completed: boolean;
}

export type AchievementSource =
  | 'steam'
  | 'psn'
  | 'xbox'
  | 'gog'
  | 'retroachievements'
  | 'playnite';

export type AchievementTier =
  | 'platinum'
  | 'gold'
  | 'silver'
  | 'bronze'
  | 'standard';

export interface GameAchievement {
  id: string;
  title: string;
  description?: string;
  source: AchievementSource;
  tier?: AchievementTier;
  unlockedAt?: string;
  rarityPercent?: number;
  iconUrl?: string | null;
}

export const ACHIEVEMENT_SOURCES: readonly AchievementSource[] = [
  'steam',
  'psn',
  'xbox',
  'gog',
  'retroachievements',
  'playnite',
] as const;

export const ACHIEVEMENT_TIERS: readonly AchievementTier[] = [
  'platinum',
  'gold',
  'silver',
  'bronze',
  'standard',
] as const;

export const ACHIEVEMENT_SOURCE_LABELS: Record<AchievementSource, string> = {
  steam: 'Steam',
  psn: 'PlayStation Network',
  xbox: 'Xbox Live',
  gog: 'GOG Galaxy',
  retroachievements: 'RetroAchievements',
  playnite: 'Playnite',
};

export interface GameItem {
  id: number;
  title: string;
  developer: string;
  platform: string;
  genre: string;
  releaseYear: number;
  status: GameStatus;
  rating: number | null;
  hoursPlayed: number;
  isFavorite: boolean;
  coverUrl: string | null;
  accentTone: string;
  summary: string;
  notes: string;
  sessions: GameSession[];
  goals: GameGoal[];
  achievements: GameAchievement[];
  createdAt: string;
  updatedAt: string;
}

export interface GameFormInput {
  title: string;
  developer: string;
  platform: string;
  genre: string;
  releaseYear: number;
  status: GameStatus;
  rating: number | null;
  hoursPlayed: number;
  isFavorite: boolean;
  coverUrl: string | null;
  accentTone?: string;
  summary: string;
  notes: string;
  sessions?: GameSession[];
  goals?: GameGoal[];
  achievements?: GameAchievement[];
}

export interface GameFilterState {
  collection: SidebarCollection;
  query: string;
  platform: string;
  genre: string;
  sortBy: SortOption;
}

export interface GameValidationErrors {
  title?: string;
  developer?: string;
  platform?: string;
  genre?: string;
  releaseYear?: string;
  hoursPlayed?: string;
  rating?: string;
  coverUrl?: string;
}

export const GAME_STATUS_LIST: GameStatus[] = [
  'playing',
  'completed',
  'wishlist',
  'paused',
  'dropped',
];

export const STATUS_META: Record<
  GameStatus,
  {
    label: string;
    shortLabel: string;
    dotClass: string;
    textClass: string;
  }
> = {
  playing: {
    label: 'Jogando',
    shortLabel: 'Jogando',
    dotClass: 'bg-[#0071E3] dark:bg-[#0A84FF]',
    textClass: 'text-[#0071E3] dark:text-[#0A84FF]',
  },
  completed: {
    label: 'Zerado',
    shortLabel: 'Zerado',
    dotClass: 'bg-[#248A3D] dark:bg-[#30D158]',
    textClass: 'text-[#248A3D] dark:text-[#30D158]',
  },
  wishlist: {
    label: 'Quero jogar',
    shortLabel: 'Na fila',
    dotClass: 'bg-[#5856D6] dark:bg-[#7D7AFF]',
    textClass: 'text-[#5856D6] dark:text-[#7D7AFF]',
  },
  paused: {
    label: 'Pausado',
    shortLabel: 'Pausado',
    dotClass: 'bg-[#B25000] dark:bg-[#FF9F0A]',
    textClass: 'text-[#B25000] dark:text-[#FF9F0A]',
  },
  dropped: {
    label: 'Abandonado',
    shortLabel: 'Abandonado',
    dotClass: 'bg-[#D70015] dark:bg-[#FF453A]',
    textClass: 'text-[#D70015] dark:text-[#FF453A]',
  },
};

export const PLATFORMS = [
  'PC',
  'PlayStation 5',
  'Nintendo Switch',
  'Xbox Series X',
  'Steam Deck',
  'macOS',
] as const;

export const GENRES = [
  'RPG',
  'Ação',
  'Aventura',
  'Indie',
  'Roguelike',
  'Estratégia',
  'Plataforma',
  'Mistério',
] as const;

export interface CatalogSearchResult {
  appId: number;
  title: string;
  coverUrl: string;
  fallbackCoverUrl: string;
  thumbnailUrl: string;
}

export interface CatalogScreenshot {
  id: number;
  thumbnail: string;
  full: string;
}

export interface CatalogGameDetails {
  appId: number;
  title: string;
  developer: string;
  publishers: string[];
  genre: string;
  releaseYear: number;
  releaseDate: string;
  summary: string;
  coverUrl: string;
  heroUrl: string;
  backgroundUrl: string | null;
  screenshots: CatalogScreenshot[];
  categories: string[];
  metacriticScore: number | null;
  achievementsTotal: number | null;
  storeUrl: string;
}

export function buildSteamLibraryCoverUrl(appId: number): string {
  return `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/library_600x900_2x.jpg`;
}

export function buildSteamHeroUrl(appId: number): string {
  return `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/library_hero.jpg`;
}

export function extractSteamAppId(coverUrl: string | null | undefined): number | null {
  if (!coverUrl) return null;
  const match = coverUrl.match(/\/steam\/apps\/(\d+)\//);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export function buildSteamHeaderFallbackUrl(coverUrl: string): string | null {
  const appId = extractSteamAppId(coverUrl);
  if (!appId) return null;
  return `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/header.jpg`;
}

export function sanitizeSessions(raw: unknown): GameSession[] {
  if (!Array.isArray(raw)) return [];
  const result: GameSession[] = [];
  for (const item of raw.slice(0, 80)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const note = typeof obj.note === 'string' ? obj.note.trim().slice(0, 400) : '';
    const hours =
      typeof obj.hours === 'number' && Number.isFinite(obj.hours)
        ? Math.max(0, Math.min(200, Math.round(obj.hours * 10) / 10))
        : 0;
    if (!note && hours <= 0) continue;
    const id =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim().slice(0, 64)
        : `s-${result.length + 1}`;
    const date =
      typeof obj.date === 'string' && !Number.isNaN(Date.parse(obj.date))
        ? obj.date
        : new Date().toISOString();
    result.push({ id, date, hours, note });
  }
  return result;
}

export function sanitizeGoals(raw: unknown): GameGoal[] {
  if (!Array.isArray(raw)) return [];
  const result: GameGoal[] = [];
  for (const item of raw.slice(0, 40)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const text = typeof obj.text === 'string' ? obj.text.trim().slice(0, 160) : '';
    if (!text) continue;
    const id =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim().slice(0, 64)
        : `g-${result.length + 1}`;
    result.push({ id, text, completed: Boolean(obj.completed) });
  }
  return result;
}

export function isSafeAchievementIconUrl(
  url: string | null | undefined
): boolean {
  if (!url || !url.trim()) return true;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function inferAchievementSource(
  rawSource: unknown
): AchievementSource | null {
  if (typeof rawSource !== 'string' || !rawSource.trim()) return null;
  const norm = rawSource.trim().toLowerCase();
  if (ACHIEVEMENT_SOURCES.includes(norm as AchievementSource)) {
    return norm as AchievementSource;
  }
  if (norm.includes('steam')) return 'steam';
  if (norm.includes('psn') || norm.includes('playstation') || norm.includes('ps5') || norm.includes('ps4')) {
    return 'psn';
  }
  if (norm.includes('xbox')) return 'xbox';
  if (norm.includes('gog')) return 'gog';
  if (norm.includes('retro')) return 'retroachievements';
  if (norm.includes('playnite')) return 'playnite';
  return null;
}

export function sanitizeAchievements(
  raw: unknown,
  fallbackSource?: AchievementSource | null
): GameAchievement[] {
  if (!Array.isArray(raw)) return [];
  const result: GameAchievement[] = [];
  const seenIds = new Set<string>();

  for (const item of raw.slice(0, 200)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;

    const rawTitle =
      typeof obj.title === 'string'
        ? obj.title
        : typeof obj.name === 'string'
          ? obj.name
          : typeof obj.Name === 'string'
            ? obj.Name
            : '';
    const title = rawTitle.trim().slice(0, 140);
    if (!title) continue;

    // Achievements are strictly allowed only when tied to a supported external platform source
    const source =
      inferAchievementSource(obj.source ?? obj.platform ?? obj.store) ??
      fallbackSource ??
      null;
    if (!source) continue;

    const rawId =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim().slice(0, 80)
        : typeof obj.apiname === 'string' && obj.apiname.trim()
          ? obj.apiname.trim().slice(0, 80)
          : `${source}-${result.length + 1}`;
    if (seenIds.has(rawId)) continue;
    seenIds.add(rawId);

    const rawDesc =
      typeof obj.description === 'string'
        ? obj.description
        : typeof obj.Description === 'string'
          ? obj.Description
          : '';
    const description = rawDesc.trim().slice(0, 300) || undefined;

    const rawTier =
      typeof obj.tier === 'string'
        ? obj.tier.trim().toLowerCase()
        : typeof obj.trophyType === 'string'
          ? obj.trophyType.trim().toLowerCase()
          : '';
    const tier: AchievementTier | undefined = ACHIEVEMENT_TIERS.includes(
      rawTier as AchievementTier
    )
      ? (rawTier as AchievementTier)
      : source === 'psn'
        ? 'bronze'
        : 'standard';

    const rawDate = obj.unlockedAt ?? obj.DateUnlocked ?? obj.unlocktime;
    let unlockedAt: string | undefined;
    if (typeof rawDate === 'string' && !Number.isNaN(Date.parse(rawDate))) {
      unlockedAt = new Date(rawDate).toISOString();
    } else if (
      typeof rawDate === 'number' &&
      Number.isFinite(rawDate) &&
      rawDate > 946684800
    ) {
      const ms = rawDate > 1e12 ? rawDate : rawDate * 1000;
      unlockedAt = new Date(ms).toISOString();
    }

    const rawRarity = obj.rarityPercent ?? obj.rarity ?? obj.percent;
    let rarityPercent: number | undefined;
    if (typeof rawRarity === 'number' && Number.isFinite(rawRarity)) {
      rarityPercent = Math.max(0, Math.min(100, Math.round(rawRarity * 10) / 10));
    }

    const rawIcon =
      typeof obj.iconUrl === 'string'
        ? obj.iconUrl.trim()
        : typeof obj.icon === 'string'
          ? obj.icon.trim()
          : null;
    const iconUrl =
      rawIcon && isSafeAchievementIconUrl(rawIcon) ? rawIcon.slice(0, 500) : null;

    result.push({
      id: rawId,
      title,
      description,
      source,
      tier,
      unlockedAt,
      rarityPercent,
      iconUrl,
    });
  }

  return result;
}

export function parseJsonArraySafe<T>(
  raw: string | null | undefined,
  sanitizer: (value: unknown) => T[]
): T[] {
  if (!raw || typeof raw !== 'string') return [];
  try {
    return sanitizer(JSON.parse(raw));
  } catch {
    return [];
  }
}

export const COVER_PRESETS: Array<{
  id: string;
  label: string;
  value: string;
  accentTone: string;
}> = [
  {
    id: 'sleeve-indigo',
    label: 'Capa Editorial Azul',
    value: 'sleeve:indigo',
    accentTone: 'indigo',
  },
  {
    id: 'sleeve-emerald',
    label: 'Capa Editorial Esmeralda',
    value: 'sleeve:emerald',
    accentTone: 'emerald',
  },
  {
    id: 'sleeve-sepia',
    label: 'Capa Editorial Sépia',
    value: 'sleeve:sepia',
    accentTone: 'stone',
  },
  {
    id: 'sleeve-crimson',
    label: 'Capa Editorial Carmesim',
    value: 'sleeve:crimson',
    accentTone: 'crimson',
  },
];

export const SEED_GAMES: Omit<GameItem, 'id' | 'createdAt' | 'updatedAt'>[] = [
  {
    title: 'Elden Ring',
    developer: 'FromSoftware',
    platform: 'PlayStation 5',
    genre: 'RPG',
    releaseYear: 2022,
    status: 'completed',
    rating: 5,
    hoursPlayed: 118,
    isFavorite: true,
    coverUrl: buildSteamLibraryCoverUrl(1245620),
    accentTone: 'amber',
    summary:
      'Exploração livre pelas Terras Intermédias com direção de arte monumental e combate preciso.',
    notes:
      'Build de Destreza e Fé com a Espada Blasfema. A chegada a Leyndell ao pôr do sol continua sendo um dos momentos mais memoráveis que já joguei. Falta concluir a expansão Shadow of the Erdtree.',
    sessions: [
      {
        id: 'er-1',
        date: '2026-11-22T22:10:00.000Z',
        hours: 3,
        note: 'Derrotei Malenia sem invocações após ajustar o timing da esquiva na Dança das Aves Aquáticas.',
      },
      {
        id: 'er-2',
        date: '2026-11-15T19:40:00.000Z',
        hours: 2.5,
        note: 'Explorei a Árvore Sacra de Miquella inteira e finalizei a quest da Millicent.',
      },
    ],
    goals: [
      { id: 'er-g1', text: 'Completar a campanha principal', completed: true },
      { id: 'er-g2', text: 'Derrotar todos os chefes de lembrança', completed: true },
      { id: 'er-g3', text: 'Concluir Shadow of the Erdtree', completed: false },
    ],
    achievements: [
      {
        id: 'psn-er-plat',
        title: 'Elden Ring',
        description: 'Obtained all trophies.',
        source: 'psn',
        tier: 'platinum',
        unlockedAt: '2026-11-22T22:15:00.000Z',
        rarityPercent: 9.8,
      },
      {
        id: 'psn-er-malenia',
        title: 'Shardbearer Malenia',
        description: 'Defeated Shardbearer Malenia.',
        source: 'psn',
        tier: 'gold',
        unlockedAt: '2026-11-22T22:08:00.000Z',
        rarityPercent: 34.6,
      },
      {
        id: 'psn-er-morgott',
        title: 'Shardbearer Morgott',
        description: 'Defeated Shardbearer Morgott, the Omen King.',
        source: 'psn',
        tier: 'silver',
        unlockedAt: '2026-10-18T20:40:00.000Z',
        rarityPercent: 52.1,
      },
      {
        id: 'psn-er-roundtable',
        title: 'Roundtable Hold',
        description: 'Arrived at Roundtable Hold.',
        source: 'psn',
        tier: 'bronze',
        unlockedAt: '2026-09-02T19:10:00.000Z',
        rarityPercent: 78.4,
      },
    ],
  },
  {
    title: 'Hades II',
    developer: 'Supergiant Games',
    platform: 'PC',
    genre: 'Roguelike',
    releaseYear: 2025,
    status: 'playing',
    rating: 5,
    hoursPlayed: 42,
    isFavorite: true,
    coverUrl: buildSteamLibraryCoverUrl(1145350),
    accentTone: 'crimson',
    summary:
      'Ação ágil no submundo com Melinoë, feitiçaria tática e diálogos sempre inéditos a cada tentativa.',
    notes:
      'Combinação favorita até agora: Irmãs Lâminas com bênçãos de Afrodite e Apolo. Preciso desbloquear o último aspecto oculto do cajado antes de subir o nível de Juramento.',
    sessions: [
      {
        id: 'h2-1',
        date: '2026-11-27T23:00:00.000Z',
        hours: 2,
        note: 'Primeira vitória limpa no caminho da superfície com build de Feitiço de Hera + Apolo.',
      },
      {
        id: 'h2-2',
        date: '2026-11-24T21:15:00.000Z',
        hours: 1.5,
        note: 'Desbloqueei todos os familiares e upei as cartas de Arcano para o nível máximo.',
      },
    ],
    goals: [
      { id: 'h2-g1', text: 'Vencer Cronos no Submundo', completed: true },
      { id: 'h2-g2', text: 'Desbloquear aspecto oculto do cajado', completed: false },
      { id: 'h2-g3', text: 'Completar run com Medo 16', completed: false },
    ],
    achievements: [
      {
        id: 'steam-h2-chronos',
        title: 'Death to Chronos',
        description: 'Vanquish the Titan of Time in the depths of Tartarus.',
        source: 'steam',
        tier: 'gold',
        unlockedAt: '2026-11-27T22:55:00.000Z',
        rarityPercent: 18.4,
      },
      {
        id: 'steam-h2-arcana',
        title: 'Master of Arcana',
        description: 'Upgrade all Arcana Cards at the Altar of Ashes.',
        source: 'steam',
        tier: 'silver',
        unlockedAt: '2026-11-24T21:10:00.000Z',
        rarityPercent: 27.2,
      },
      {
        id: 'steam-h2-surface',
        title: 'Beyond the Rift',
        description: 'Complete a clean surface run with Olympian Boons.',
        source: 'steam',
        tier: 'standard',
        unlockedAt: '2026-11-20T20:05:00.000Z',
        rarityPercent: 41.9,
      },
    ],
  },
  {
    title: 'Hollow Knight: Silksong',
    developer: 'Team Cherry',
    platform: 'Nintendo Switch',
    genre: 'Ação',
    releaseYear: 2025,
    status: 'playing',
    rating: 5,
    hoursPlayed: 19,
    isFavorite: true,
    coverUrl: buildSteamLibraryCoverUrl(1030300),
    accentTone: 'slate',
    summary:
      'Ascensão acrobática por Pharloom com movimentação fluida, trilha sinfônica e chefes precisos.',
    notes:
      'A cadência de combate da Hornet exige bem mais agressividade que o original. Marcar no mapa a porta selada nos Campos Musgosos para voltar depois de conseguir o gancho de seda.',
    sessions: [
      {
        id: 'hk-1',
        date: '2026-11-26T20:30:00.000Z',
        hours: 2,
        note: 'Cheguei à cidadela superior e liberei o novo banco próximo à forja.',
      },
    ],
    goals: [
      { id: 'hk-g1', text: 'Voltar à porta selada nos Campos Musgosos', completed: false },
      { id: 'hk-g2', text: 'Forjar todas as ferramentas de seda', completed: false },
    ],
    achievements: [],
  },
  {
    title: 'Celeste',
    developer: 'Maddy Makes Games',
    platform: 'Steam Deck',
    genre: 'Plataforma',
    releaseYear: 2018,
    status: 'completed',
    rating: 5,
    hoursPlayed: 28,
    isFavorite: true,
    coverUrl: buildSteamLibraryCoverUrl(504230),
    accentTone: 'indigo',
    summary:
      'Plataforma de precisão milimétrica sobre persistência, ritmo e superação na escalada de uma montanha.',
    notes:
      'Todos os Lados B finalizados e 168 morangos coletados. O capítulo Adeus ainda é um teste de paciência brilhante no Steam Deck.',
    sessions: [
      {
        id: 'cel-1',
        date: '2026-11-18T18:00:00.000Z',
        hours: 1.5,
        note: 'Fechei o Lado B do Núcleo com menos de 200 mortes.',
      },
    ],
    goals: [
      { id: 'cel-g1', text: 'Finalizar todos os Lados B', completed: true },
      { id: 'cel-g2', text: 'Pegar o Morango da Lua no capítulo Adeus', completed: false },
    ],
    achievements: [
      {
        id: 'steam-cel-heart',
        title: 'Heart of the Mountain',
        description: 'Complete Chapter 8 B-Side.',
        source: 'steam',
        tier: 'gold',
        unlockedAt: '2026-11-18T17:58:00.000Z',
        rarityPercent: 8.6,
      },
      {
        id: 'steam-cel-berries',
        title: 'Impress Your Friends',
        description: 'Collect 175 Strawberries.',
        source: 'steam',
        tier: 'silver',
        unlockedAt: '2026-11-12T16:30:00.000Z',
        rarityPercent: 14.3,
      },
      {
        id: 'steam-cel-summit',
        title: 'Celeste',
        description: 'Climb Celeste Mountain.',
        source: 'steam',
        tier: 'standard',
        unlockedAt: '2026-10-03T19:45:00.000Z',
        rarityPercent: 46.7,
      },
    ],
  },
  {
    title: 'Disco Elysium',
    developer: 'ZA/UM',
    platform: 'macOS',
    genre: 'RPG',
    releaseYear: 2019,
    status: 'completed',
    rating: 5,
    hoursPlayed: 36,
    isFavorite: true,
    coverUrl: buildSteamLibraryCoverUrl(632470),
    accentTone: 'teal',
    summary:
      'Investigação policial literária em Revachol onde cada pensamento interno molda o caso.',
    notes:
      'Joguei focado em Império Interior e Empatia. A conversa com Kim Kitsuragi na varanda do Whirling-in-Rags vale o jogo inteiro. Quero rejogar com foco em Física e Eletroquímica.',
    sessions: [
      {
        id: 'de-1',
        date: '2026-11-10T23:20:00.000Z',
        hours: 3,
        note: 'Encerrei a investigação na ilha. Momento inesquecível com o Fasmídeo.',
      },
    ],
    goals: [
      { id: 'de-g1', text: 'Finalizar primeira run (Psique / Empatia)', completed: true },
      { id: 'de-g2', text: 'Rejogar com arquétipo Físico', completed: false },
    ],
    achievements: [],
  },
  {
    title: 'Outer Wilds',
    developer: 'Mobius Digital',
    platform: 'PC',
    genre: 'Aventura',
    releaseYear: 2019,
    status: 'paused',
    rating: 5,
    hoursPlayed: 14,
    isFavorite: false,
    coverUrl: buildSteamLibraryCoverUrl(753640),
    accentTone: 'amber',
    summary:
      'Um sistema solar em miniatura preso em um ciclo de 22 minutos guiado apenas pela curiosidade.',
    notes:
      'Já mapeei quase tudo em Vale Incerto e Gêmeos da Ampulheta. Retomar a investigação em Abrolho Sombrio sem consultar nenhum guia.',
    sessions: [],
    goals: [
      { id: 'ow-g1', text: 'Completar o registro de bordo da nave', completed: false },
      { id: 'ow-g2', text: 'Explorar o núcleo de Abrolho Sombrio', completed: false },
    ],
    achievements: [],
  },
  {
    title: 'Balatro',
    developer: 'LocalThunk',
    platform: 'Steam Deck',
    genre: 'Estratégia',
    releaseYear: 2024,
    status: 'playing',
    rating: 4,
    hoursPlayed: 51,
    isFavorite: false,
    coverUrl: buildSteamLibraryCoverUrl(2379780),
    accentTone: 'emerald',
    summary:
      'Deckbuilder hipnótico de pôquer com sinergias exponenciais de curingas, cartas de tarô e planetas.',
    notes:
      'Faltam apenas duas apostas douradas no Baralho Xadrez. Sinergia de Fotografia + Rosto Suspenso continua imbatível no mid-game.',
    sessions: [],
    goals: [
      { id: 'bal-g1', text: 'Vencer Aposta Dourada no Baralho Xadrez', completed: false },
    ],
    achievements: [],
  },
  {
    title: 'Return of the Obra Dinn',
    developer: 'Lucas Pope',
    platform: 'macOS',
    genre: 'Mistério',
    releaseYear: 2018,
    status: 'wishlist',
    rating: null,
    hoursPlayed: 0,
    isFavorite: false,
    coverUrl: buildSteamLibraryCoverUrl(653530),
    accentTone: 'stone',
    summary:
      'Dedução lógica pura em estética monocromática de 1-bit para reconstruir o destino de 60 tripulantes.',
    notes:
      'Separar um fim de semana chuvoso com caderno físico ao lado para anotar sotaques, cabines e uniformes da tripulação.',
    sessions: [],
    goals: [
      { id: 'od-g1', text: 'Identificar todos os 60 tripulantes sem dicas', completed: false },
    ],
    achievements: [],
  },
];

const SEED_BY_TITLE = new Map(SEED_GAMES.map((g) => [g.title, g]));

export function migrateLegacyGameCovers(items: GameItem[]): GameItem[] {
  return items.map((item) => {
    const seed = SEED_BY_TITLE.get(item.title);
    const isLegacyLocalAsset =
      typeof item.coverUrl === 'string' &&
      (item.coverUrl.startsWith('/src/assets/images/') ||
        (item.coverUrl.startsWith('sleeve:') && Boolean(seed?.coverUrl)));

    const nextCover =
      isLegacyLocalAsset && seed?.coverUrl ? seed.coverUrl : item.coverUrl;
    const nextSessions = Array.isArray(item.sessions)
      ? item.sessions
      : seed?.sessions ?? [];
    const nextGoals = Array.isArray(item.goals)
      ? item.goals
      : seed?.goals ?? [];
    const nextAchievements = Array.isArray(item.achievements)
      ? sanitizeAchievements(item.achievements)
      : seed?.achievements ?? [];

    return {
      ...item,
      coverUrl: nextCover,
      sessions: nextSessions,
      goals: nextGoals,
      achievements: nextAchievements,
    };
  });
}

export function createInitialSeedGames(): GameItem[] {
  const baseTime = new Date('2026-11-28T18:00:00.000Z').getTime();
  return SEED_GAMES.map((game, index) => {
    const timestamp = new Date(baseTime - index * 86_400_000).toISOString();
    return {
      ...game,
      id: index + 1,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
  });
}

export function isSafeCoverUrl(url: string | null | undefined): boolean {
  if (!url || !url.trim()) return true;
  const trimmed = url.trim();
  if (trimmed.startsWith('/src/assets/images/')) return true;
  if (trimmed.startsWith('sleeve:')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function validateGameInput(input: GameFormInput): GameValidationErrors {
  const errors: GameValidationErrors = {};

  if (!input.title.trim()) {
    errors.title = 'Informe o nome do jogo.';
  } else if (input.title.trim().length > 120) {
    errors.title = 'Use no máximo 120 caracteres.';
  }

  if (!input.developer.trim()) {
    errors.developer = 'Informe o estúdio ou desenvolvedora.';
  }

  if (!input.platform.trim()) {
    errors.platform = 'Selecione uma plataforma.';
  }

  if (!input.genre.trim()) {
    errors.genre = 'Selecione um gênero.';
  }

  if (
    !Number.isInteger(input.releaseYear) ||
    input.releaseYear < 1970 ||
    input.releaseYear > 2032
  ) {
    errors.releaseYear = 'Ano deve estar entre 1970 e 2032.';
  }

  if (
    !Number.isFinite(input.hoursPlayed) ||
    input.hoursPlayed < 0 ||
    input.hoursPlayed > 99999
  ) {
    errors.hoursPlayed = 'Horas jogadas deve ser um número válido.';
  }

  if (
    input.rating !== null &&
    (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5)
  ) {
    errors.rating = 'A avaliação deve ser entre 1 e 5.';
  }

  if (!isSafeCoverUrl(input.coverUrl)) {
    errors.coverUrl = 'Use uma URL http(s) válida ou escolha uma capa da galeria.';
  }

  return errors;
}

export function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function filterAndSortGames(
  games: GameItem[],
  filters: GameFilterState
): GameItem[] {
  const queryNorm = normalizeText(filters.query);

  const filtered = games.filter((game) => {
    if (filters.collection === 'favorites' && !game.isFavorite) {
      return false;
    }
    if (
      filters.collection !== 'all' &&
      filters.collection !== 'favorites' &&
      game.status !== filters.collection
    ) {
      return false;
    }

    if (filters.platform !== 'all' && game.platform !== filters.platform) {
      return false;
    }

    if (filters.genre !== 'all' && game.genre !== filters.genre) {
      return false;
    }

    if (queryNorm) {
      const searchable = normalizeText(
        `${game.title} ${game.developer} ${game.platform} ${game.genre} ${game.notes} ${game.summary}`
      );
      if (!searchable.includes(queryNorm)) {
        return false;
      }
    }

    return true;
  });

  return [...filtered].sort((a, b) => {
    switch (filters.sortBy) {
      case 'title':
        return a.title.localeCompare(b.title, 'pt-BR', { sensitivity: 'base' });
      case 'rating': {
        const ra = a.rating ?? -1;
        const rb = b.rating ?? -1;
        if (rb !== ra) return rb - ra;
        return a.title.localeCompare(b.title, 'pt-BR');
      }
      case 'hours':
        if (b.hoursPlayed !== a.hoursPlayed) return b.hoursPlayed - a.hoursPlayed;
        return a.title.localeCompare(b.title, 'pt-BR');
      case 'year':
        if (b.releaseYear !== a.releaseYear) return b.releaseYear - a.releaseYear;
        return a.title.localeCompare(b.title, 'pt-BR');
      case 'updated':
      default:
        return (
          new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
        );
    }
  });
}

export interface CollectionCounts {
  all: number;
  favorites: number;
  playing: number;
  completed: number;
  wishlist: number;
  paused: number;
  dropped: number;
  totalHours: number;
}

export function computeCollectionCounts(games: GameItem[]): CollectionCounts {
  const counts: CollectionCounts = {
    all: games.length,
    favorites: 0,
    playing: 0,
    completed: 0,
    wishlist: 0,
    paused: 0,
    dropped: 0,
    totalHours: 0,
  };

  for (const game of games) {
    if (game.isFavorite) counts.favorites += 1;
    counts[game.status] += 1;
    counts.totalHours += game.hoursPlayed;
  }

  return counts;
}

export function getDistinctValues(
  games: GameItem[],
  field: 'platform' | 'genre'
): string[] {
  const set = new Set<string>();
  for (const game of games) {
    if (game[field]) set.add(game[field]);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

export interface PlatformHoursDatum {
  platform: string;
  shortLabel: string;
  hours: number;
  gameCount: number;
  isCurrentPlatform: boolean;
}

export function shortenPlatformLabel(platform: string): string {
  const map: Record<string, string> = {
    'PlayStation 5': 'PS5',
    'Nintendo Switch': 'Switch',
    'Xbox Series X': 'Xbox',
    'Steam Deck': 'Steam Deck',
    macOS: 'macOS',
    PC: 'PC',
  };
  return map[platform] ?? (platform.length > 12 ? `${platform.slice(0, 11)}…` : platform);
}

export function computeHoursByPlatform(
  games: GameItem[],
  highlightPlatform?: string
): PlatformHoursDatum[] {
  const buckets = new Map<string, { hours: number; gameCount: number }>();

  for (const game of games) {
    const key = game.platform?.trim() || 'PC';
    const current = buckets.get(key) ?? { hours: 0, gameCount: 0 };
    current.hours += Math.max(0, Number.isFinite(game.hoursPlayed) ? game.hoursPlayed : 0);
    current.gameCount += 1;
    buckets.set(key, current);
  }

  return Array.from(buckets.entries())
    .map(([platform, stats]) => ({
      platform,
      shortLabel: shortenPlatformLabel(platform),
      hours: Math.round(stats.hours),
      gameCount: stats.gameCount,
      isCurrentPlatform: Boolean(highlightPlatform && platform === highlightPlatform),
    }))
    .filter((entry) => entry.hours > 0 || entry.isCurrentPlatform)
    .sort((a, b) => {
      if (b.hours !== a.hours) return b.hours - a.hours;
      return a.platform.localeCompare(b.platform);
    });
}

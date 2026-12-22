export type MediaType = 'game' | 'anime';

export const MEDIA_TYPES: readonly MediaType[] = ['game', 'anime'] as const;

export type GameStatus =
  | 'playing'
  | 'completed'
  | 'wishlist'
  | 'paused'
  | 'dropped';

export type SidebarCollection =
  | 'all'
  | 'favorites'
  | 'drive'
  | 'playing'
  | 'completed'
  | 'wishlist'
  | 'paused'
  | 'dropped';

export type SortOption =
  | 'updated'
  | 'title'
  | 'mal_score'
  | 'rating'
  | 'hours'
  | 'year';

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
  mediaType?: MediaType;
  episodesWatched?: number;
  totalEpisodes?: number | null;
  externalId?: string | null;
  completedAt?: string | null;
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
  mediaType?: MediaType;
  episodesWatched?: number;
  totalEpisodes?: number | null;
  externalId?: string | null;
  completedAt?: string | null;
}

export interface GameFilterState {
  collection: SidebarCollection;
  query: string;
  platform: string;
  genre: string;
  sortBy: SortOption;
  mediaType?: MediaType | 'all';
  malScores?: Readonly<Record<string, number>>;
  driveAvailableIds?: ReadonlySet<number>;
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
    dotClass: 'bg-[var(--accent)]',
    textClass: 'text-[var(--accent)] font-medium',
  },
  completed: {
    label: 'Zerado',
    shortLabel: 'Zerado',
    dotClass: 'bg-[var(--text-secondary)]',
    textClass: 'text-[var(--text-secondary)]',
  },
  wishlist: {
    label: 'Quero jogar',
    shortLabel: 'Na fila',
    dotClass: 'bg-[var(--text-tertiary)]',
    textClass: 'text-[var(--text-secondary)]',
  },
  paused: {
    label: 'Pausado',
    shortLabel: 'Pausado',
    dotClass: 'bg-[var(--text-tertiary)]',
    textClass: 'text-[var(--text-tertiary)]',
  },
  dropped: {
    label: 'Abandonado',
    shortLabel: 'Abandonado',
    dotClass: 'bg-[var(--text-tertiary)]',
    textClass: 'text-[var(--text-tertiary)]',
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

export const ANIME_PLATFORMS = [
  'Crunchyroll',
  'Netflix',
  'Prime Video',
  'HIDIVE',
  'Blu-ray',
  'MyAnimeList',
  'AniList',
  'IMDb',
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

export const ANIME_GENRES = [
  'Fantasia',
  'Ficção Científica',
  'Drama',
  'Ação',
  'Aventura',
  'Slice of Life',
  'Mistério',
  'Comédia',
] as const;

export interface CatalogSearchResult {
  appId: number;
  title: string;
  coverUrl: string;
  fallbackCoverUrl: string;
  thumbnailUrl: string;
}

export interface AnimeCatalogSearchResult {
  malId: number;
  title: string;
  titleJapanese?: string | null;
  coverUrl: string;
  thumbnailUrl: string;
  studio: string;
  genre: string;
  releaseYear: number;
  totalEpisodes: number | null;
  score: number | null;
  summary: string;
  malUrl: string;
}

export interface AnimeCharacterVoiceActor {
  id: number;
  name: string;
  nativeName: string | null;
  imageUrl: string | null;
  language: string;
}

export interface AnimeCharacterItem {
  id: number;
  favoriteId?: string | null;
  malId?: number | null;
  name: string;
  nativeName?: string | null;
  alternativeNames?: string[];
  role: 'MAIN' | 'SUPPORTING';
  imageUrl: string | null;
  largeImageUrl?: string | null;
  alternatePortraits?: Array<{ url: string; label?: string }>;
  description?: string | null;
  age?: string | null;
  gender?: string | null;
  bloodType?: string | null;
  birthMonth?: number | null;
  birthDay?: number | null;
  favourites?: number | null;
  siteUrl?: string | null;
  voiceActor?: AnimeCharacterVoiceActor | null;
}

export interface ParsedCharacterDescription {
  paragraphs: string[];
  spoilers: string[];
}

/**
 * Safely normalizes AniList markdown/plain character descriptions into clean
 * readable paragraphs and separates `~!spoiler!~` blocks so spoilers are never
 * revealed unexpectedly and no raw HTML is ever injected.
 */
export function parseAniListDescription(
  raw: string | null | undefined
): ParsedCharacterDescription {
  if (!raw || typeof raw !== 'string') {
    return { paragraphs: [], spoilers: [] };
  }

  const spoilers: string[] = [];

  const cleanText = (input: string) =>
    input
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/?[^>]+(>|$)/g, '')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
      .replace(/__(.*?)__/gs, '$1')
      .replace(/\*\*(.*?)\*\*/gs, '$1')
      .replace(/(^|\s)_(.*?)_(?=\s|[.,!?;:]|$)/gs, '$1$2')
      .replace(/(^|\s)\*(.*?)\*(?=\s|[.,!?;:]|$)/gs, '$1$2')
      .replace(/~~(.*?)~~/gs, '$1')
      .replace(/&quot;/g, '"')
      .replace(/&#039;|&apos;/g, "'")
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/\r\n/g, '\n')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

  const withoutSpoilers = raw.replace(/~!([\s\S]*?)!~/g, (_match, inner: string) => {
    const cleaned = cleanText(inner);
    if (cleaned) spoilers.push(cleaned);
    return '\n';
  });

  const mainCleaned = cleanText(withoutSpoilers);
  const paragraphs = mainCleaned
    .split(/\n{2,}/)
    .map((p) => p.replace(/\n/g, ' ').replace(/\s{2,}/g, ' ').trim())
    .filter(Boolean);

  return { paragraphs, spoilers };
}

/**
 * Normalizes a character name for cross-matching MyAnimeList ("Last, First")
 * and AniList ("First Last") character records.
 */
export function normalizeCharacterNameKey(rawName: string): string {
  const cleaned = rawName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/,/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim();
  if (!cleaned) return '';
  return cleaned.split(/\s+/).filter(Boolean).sort().join(' ');
}

/**
 * Sorts characters by official MyAnimeList favorites descending (when matched
 * from Jikan/MAL), gracefully falling back to AniList favorites descending.
 */
export function sortAnimeCharactersByMalFavorites(
  characters: AnimeCharacterItem[],
  malFavoritesByNormalizedName: ReadonlyMap<string, number>,
  limit = 6
): AnimeCharacterItem[] {
  const ranked = characters.map((character, originalIndex) => {
    const key = normalizeCharacterNameKey(character.name);
    const malFav = key ? malFavoritesByNormalizedName.get(key) : undefined;
    return {
      character,
      originalIndex,
      hasMalFav: typeof malFav === 'number',
      malFav: typeof malFav === 'number' ? malFav : -1,
      alFav: typeof character.favourites === 'number' ? character.favourites : -1,
    };
  });

  ranked.sort((a, b) => {
    if (a.hasMalFav && b.hasMalFav && a.malFav !== b.malFav) {
      return b.malFav - a.malFav;
    }
    if (a.hasMalFav !== b.hasMalFav) {
      return a.hasMalFav ? -1 : 1;
    }
    if (a.alFav !== b.alFav) {
      return b.alFav - a.alFav;
    }
    return a.originalIndex - b.originalIndex;
  });

  return ranked.slice(0, limit).map((item) => item.character);
}

export interface AnimeDetailsPayload {
  malId: number;
  bannerUrl: string | null;
  wallpapers?: Array<{
    url: string;
    label: string;
    source: 'anilist' | 'kitsu' | 'wallhaven' | 'mal';
    aspect?: 'wide' | 'portrait';
    width?: number | null;
    height?: number | null;
    qualityScore?: number;
  }>;
  nativeTitle?: string | null;
  studio: string | null;
  releaseYear: number | null;
  season?: string | null;
  format?: string | null;
  durationMinutes?: number | null;
  airingStatus?: string | null;
  nextAiringEpisode?: {
    airingAt: number;
    episode: number;
  } | null;
  sourceMaterial?: string | null;
  summary: string;
  averageScore: number | null;
  malScore?: number | null;
  totalEpisodes: number | null;
  genres: string[];
  characters?: AnimeCharacterItem[];
  malUrl: string;
}

/**
 * Formats a MyAnimeList 0–10 score to two decimal places with comma separator
 * (e.g. 9.2 -> "9,20", 8.74 -> "8,74"). Returns null for invalid/missing values.
 */
export function formatMalScore(score: number | null | undefined): string | null {
  if (typeof score !== 'number' || !Number.isFinite(score) || score <= 0 || score > 10) {
    return null;
  }
  return score.toFixed(2).replace('.', ',');
}

export interface AnimeProgressMetrics {
  watchedEpisodes: number;
  totalEpisodes: number | null;
  remainingEpisodes: number | null;
  percent: number | null;
  minutesPerEpisode: number;
  watchedMinutes: number;
  remainingMinutes: number | null;
  totalMinutes: number | null;
  isComplete: boolean;
}

export function computeAnimeProgressMetrics(params: {
  episodesWatched?: number | null;
  totalEpisodes?: number | null;
  durationMinutes?: number | null;
}): AnimeProgressMetrics {
  const minutesPerEpisode =
    typeof params.durationMinutes === 'number' &&
    Number.isFinite(params.durationMinutes) &&
    params.durationMinutes > 0
      ? Math.round(params.durationMinutes)
      : 24;

  const totalEpisodes =
    typeof params.totalEpisodes === 'number' &&
    Number.isFinite(params.totalEpisodes) &&
    params.totalEpisodes > 0
      ? Math.round(params.totalEpisodes)
      : null;

  const rawWatched =
    typeof params.episodesWatched === 'number' &&
    Number.isFinite(params.episodesWatched) &&
    params.episodesWatched > 0
      ? Math.round(params.episodesWatched)
      : 0;

  const watchedEpisodes =
    totalEpisodes !== null ? Math.min(rawWatched, totalEpisodes) : rawWatched;

  const remainingEpisodes =
    totalEpisodes !== null ? Math.max(0, totalEpisodes - watchedEpisodes) : null;

  const percent =
    totalEpisodes !== null
      ? Math.min(100, Math.round((watchedEpisodes / totalEpisodes) * 100))
      : null;

  const watchedMinutes = watchedEpisodes * minutesPerEpisode;
  const remainingMinutes =
    remainingEpisodes !== null ? remainingEpisodes * minutesPerEpisode : null;
  const totalMinutes =
    totalEpisodes !== null ? totalEpisodes * minutesPerEpisode : null;

  return {
    watchedEpisodes,
    totalEpisodes,
    remainingEpisodes,
    percent,
    minutesPerEpisode,
    watchedMinutes,
    remainingMinutes,
    totalMinutes,
    isComplete: totalEpisodes !== null && watchedEpisodes >= totalEpisodes,
  };
}

export function formatDurationCompact(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  if (safe === 0) return '0 min';
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  if (hours === 0) return `${mins} min`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}min`;
}

/**
 * Parses MyAnimeList date strings such as "01-09-24" (MM-DD-YY), "10-07-11",
 * "2011-10-07", or "Oct 7, 2011" into a valid 4-digit release year.
 */
export function parseMalDateYear(
  raw: string | null | undefined,
  fallbackYear: number = new Date().getFullYear()
): number {
  const value = String(raw ?? '').trim();
  if (!value) return fallbackYear;

  const fourDigit = value.match(/\b(19[7-9]\d|20[0-3]\d)\b/);
  if (fourDigit) return Number(fourDigit[1]);

  // MAL load.json commonly emits "MM-DD-YY" (e.g., "01-09-24" or "10-07-11")
  const shortDate = value.match(/^\d{1,2}[-/]\d{1,2}[-/](\d{2})$/);
  if (shortDate) {
    const yy = Number(shortDate[1]);
    const fullYear = yy <= 32 ? 2000 + yy : 1900 + yy;
    if (fullYear >= 1970 && fullYear <= 2032) {
      return fullYear;
    }
  }

  return fallbackYear;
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

export function buildNextSteamCoverFallbackUrl(coverUrl: string): string | null {
  const appId = extractSteamAppId(coverUrl);
  if (!appId) return null;
  if (coverUrl.includes('/library_600x900_2x.jpg')) {
    return `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/library_600x900.jpg`;
  }
  if (!coverUrl.includes('/header.jpg')) {
    return `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/header.jpg`;
  }
  return null;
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
    mediaType: 'game',
    episodesWatched: 0,
    totalEpisodes: null,
    externalId: null,
  },
];

export const SEED_ANIME: Omit<GameItem, 'id' | 'createdAt' | 'updatedAt'>[] = [
  {
    title: 'Sousou no Frieren',
    developer: 'Madhouse',
    platform: 'Crunchyroll',
    genre: 'Fantasia',
    releaseYear: 2023,
    status: 'completed',
    rating: 5,
    hoursPlayed: 11,
    isFavorite: true,
    coverUrl: 'https://cdn.myanimelist.net/images/anime/1015/138006l.jpg',
    accentTone: 'indigo',
    summary:
      'After a ten-year quest to defeat the Demon King, elven mage Frieren begins a quiet journey to understand human memory and passing time.',
    notes:
      'Evan Call’s score and Keiichiro Saito’s direction make every quiet episode unforgettable. Ready for Season 2.',
    sessions: [
      {
        id: 'fr-1',
        date: '2026-11-21T21:30:00.000Z',
        hours: 2,
        note: 'Finished the First-Class Mage Exam arc — episodes 25 to 28 are peak animation.',
      },
    ],
    goals: [
      { id: 'fr-g1', text: 'Finish Season 1 (28 episodes)', completed: true },
      { id: 'fr-g2', text: 'Rewatch episodes 1–4 with original audio', completed: false },
    ],
    achievements: [],
    mediaType: 'anime',
    episodesWatched: 28,
    totalEpisodes: 28,
    externalId: 'mal:52991',
  },
  {
    title: 'Steins;Gate',
    developer: 'White Fox',
    platform: 'Crunchyroll',
    genre: 'Ficção Científica',
    releaseYear: 2011,
    status: 'completed',
    rating: 5,
    hoursPlayed: 10,
    isFavorite: true,
    coverUrl: 'https://cdn.myanimelist.net/images/anime/1935/127974l.jpg',
    accentTone: 'stone',
    summary:
      'Self-proclaimed mad scientist Rintarou Okabe accidentally builds a microwave capable of sending messages into the past from his Akihabara lab.',
    notes:
      'The tonal turn halfway through still hits harder than almost any sci-fi thriller ever made.',
    sessions: [],
    goals: [
      { id: 'sg-g1', text: 'Watch episode 23β before starting Steins;Gate 0', completed: true },
    ],
    achievements: [],
    mediaType: 'anime',
    episodesWatched: 24,
    totalEpisodes: 24,
    externalId: 'mal:9253',
  },
  {
    title: 'Vinland Saga',
    developer: 'Wit Studio',
    platform: 'Netflix',
    genre: 'Drama',
    releaseYear: 2019,
    status: 'playing',
    rating: 5,
    hoursPlayed: 7,
    isFavorite: true,
    coverUrl: 'https://cdn.myanimelist.net/images/anime/1500/103005l.jpg',
    accentTone: 'emerald',
    summary:
      'Raised on tales of Vinland, young Thorfinn grows up amid Viking raids seeking vengeance before questioning what it truly means to be a warrior.',
    notes:
      'Askeladd is one of the best-written antagonists in anime. Currently midway through the final arc of Season 1.',
    sessions: [
      {
        id: 'vs-1',
        date: '2026-11-26T22:00:00.000Z',
        hours: 1.5,
        note: 'Watched episodes 15–18 back to back.',
      },
    ],
    goals: [
      { id: 'vs-g1', text: 'Complete Season 1 before starting Farmland Arc', completed: false },
    ],
    achievements: [],
    mediaType: 'anime',
    episodesWatched: 18,
    totalEpisodes: 24,
    externalId: 'mal:37521',
  },
  {
    title: 'Dungeon Meshi',
    developer: 'Trigger',
    platform: 'Netflix',
    genre: 'Aventura',
    releaseYear: 2024,
    status: 'wishlist',
    rating: null,
    hoursPlayed: 0,
    isFavorite: false,
    coverUrl: 'https://cdn.myanimelist.net/images/anime/1711/142478l.jpg',
    accentTone: 'amber',
    summary:
      'After losing his sister to a red dragon, adventurer Laios leads his party back into the dungeon—surviving by cooking the monsters they encounter.',
    notes:
      'Queued for weekend binge after finishing Vinland Saga.',
    sessions: [],
    goals: [
      { id: 'dm-g1', text: 'Start episode 1', completed: false },
    ],
    achievements: [],
    mediaType: 'anime',
    episodesWatched: 0,
    totalEpisodes: 24,
    externalId: 'mal:52701',
  },
];

export const ALL_INITIAL_SEEDS: Omit<GameItem, 'id' | 'createdAt' | 'updatedAt'>[] = [
  ...SEED_GAMES.map((g) => ({
    ...g,
    mediaType: 'game' as const,
    episodesWatched: 0,
    totalEpisodes: null,
    externalId: null,
  })),
  ...SEED_ANIME,
];

const SEED_BY_TITLE = new Map(ALL_INITIAL_SEEDS.map((g) => [g.title, g]));

export function getItemMediaType(item: Pick<GameItem, 'mediaType'>): MediaType {
  return item.mediaType === 'anime' ? 'anime' : 'game';
}

export function migrateLegacyGameCovers(items: GameItem[]): GameItem[] {
  if (!Array.isArray(items)) return [];

  const validStatuses = new Set<GameStatus>(GAME_STATUS_LIST);
  const nowIso = new Date().toISOString();

  const validItems = items.filter(
    (entry): entry is GameItem =>
      Boolean(
        entry &&
          typeof entry === 'object' &&
          typeof (entry as Partial<GameItem>).title === 'string' &&
          (entry as Partial<GameItem>).title!.trim().length > 0
      )
  );

  const normalized = validItems.map((item, idx) => {
    const cleanTitle = item.title.trim();
    const seed = SEED_BY_TITLE.get(cleanTitle);
    const isLegacyLocalAsset =
      typeof item.coverUrl === 'string' &&
      (item.coverUrl.startsWith('/src/assets/images/') ||
        (item.coverUrl.startsWith('sleeve:') && Boolean(seed?.coverUrl)));

    const nextCover =
      isLegacyLocalAsset && seed?.coverUrl
        ? seed.coverUrl
        : typeof item.coverUrl === 'string'
          ? item.coverUrl
          : seed?.coverUrl ?? null;
    const nextSessions = Array.isArray(item.sessions)
      ? item.sessions.filter((s) => Boolean(s && typeof s === 'object'))
      : seed?.sessions ?? [];
    const nextGoals = Array.isArray(item.goals)
      ? item.goals.filter((g) => Boolean(g && typeof g === 'object'))
      : seed?.goals ?? [];
    const nextAchievements = Array.isArray(item.achievements)
      ? sanitizeAchievements(item.achievements)
      : seed?.achievements ?? [];

    return {
      ...item,
      id:
        typeof item.id === 'number' && Number.isFinite(item.id)
          ? item.id
          : idx + 1,
      title: cleanTitle,
      developer:
        typeof item.developer === 'string' ? item.developer : seed?.developer ?? '',
      platform:
        typeof item.platform === 'string' && item.platform.trim()
          ? item.platform
          : seed?.platform ?? 'PC',
      genre:
        typeof item.genre === 'string' && item.genre.trim()
          ? item.genre
          : seed?.genre ?? 'RPG',
      releaseYear:
        typeof item.releaseYear === 'number' && Number.isFinite(item.releaseYear)
          ? item.releaseYear
          : seed?.releaseYear ?? new Date().getFullYear(),
      status: validStatuses.has(item.status)
        ? item.status
        : seed?.status ?? 'wishlist',
      rating:
        typeof item.rating === 'number' &&
        Number.isFinite(item.rating) &&
        item.rating >= 1 &&
        item.rating <= 5
          ? Math.round(item.rating)
          : null,
      hoursPlayed:
        typeof item.hoursPlayed === 'number' && Number.isFinite(item.hoursPlayed)
          ? Math.max(0, Math.round(item.hoursPlayed))
          : 0,
      isFavorite: Boolean(item.isFavorite),
      summary: typeof item.summary === 'string' ? item.summary : seed?.summary ?? '',
      notes: typeof item.notes === 'string' ? item.notes : '',
      accentTone:
        typeof item.accentTone === 'string'
          ? item.accentTone
          : seed?.accentTone ?? 'slate',
      createdAt:
        typeof item.createdAt === 'string' && item.createdAt ? item.createdAt : nowIso,
      updatedAt:
        typeof item.updatedAt === 'string' && item.updatedAt ? item.updatedAt : nowIso,
      mediaType: item.mediaType === 'anime' ? ('anime' as const) : ('game' as const),
      episodesWatched:
        typeof item.episodesWatched === 'number' && Number.isFinite(item.episodesWatched)
          ? Math.max(0, Math.round(item.episodesWatched))
          : 0,
      totalEpisodes:
        typeof item.totalEpisodes === 'number' && Number.isFinite(item.totalEpisodes)
          ? Math.max(1, Math.round(item.totalEpisodes))
          : null,
      externalId: typeof item.externalId === 'string' ? item.externalId : null,
      coverUrl: nextCover,
      sessions: nextSessions,
      goals: nextGoals,
      achievements: nextAchievements,
    };
  });

  // Backfill starter anime samples once for existing local demo users who only had games
  const hasAnyAnime = normalized.some((item) => getItemMediaType(item) === 'anime');
  if (!hasAnyAnime && normalized.length > 0) {
    let maxId = normalized.reduce((m, item) => Math.max(m, item.id), 0);
    const baseTime = new Date('2026-11-28T16:00:00.000Z').getTime();
    const seededAnime: GameItem[] = SEED_ANIME.map((anime, idx) => {
      maxId += 1;
      const timestamp = new Date(baseTime - idx * 86_400_000).toISOString();
      return {
        ...anime,
        id: maxId,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
    });
    return [...normalized, ...seededAnime];
  }

  return normalized;
}

export function createInitialSeedGames(): GameItem[] {
  const baseTime = new Date('2026-11-28T18:00:00.000Z').getTime();
  return ALL_INITIAL_SEEDS.map((game, index) => {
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
  if (trimmed.length > 2048 || /[\u0000-\u001f\u007f]/.test(trimmed)) return false;
  if (trimmed.startsWith('/src/assets/images/')) {
    return !trimmed.includes('..') && !trimmed.includes('\\');
  }
  if (trimmed.startsWith('sleeve:')) return trimmed.length <= 160;
  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password) return false;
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
    if (
      filters.mediaType &&
      filters.mediaType !== 'all' &&
      getItemMediaType(game) !== filters.mediaType
    ) {
      return false;
    }

    if (filters.collection === 'favorites' && !game.isFavorite) {
      return false;
    }
    if (
      filters.collection === 'drive' &&
      !(filters.driveAvailableIds && filters.driveAvailableIds.has(game.id))
    ) {
      return false;
    }
    if (
      filters.collection !== 'all' &&
      filters.collection !== 'favorites' &&
      filters.collection !== 'drive' &&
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

  const resolveMalScore = (item: GameItem): number => {
    if (!filters.malScores || !item.externalId) return -1;
    const match = item.externalId.trim().match(/^mal:(\d+)$/);
    if (!match) return -1;
    const score = filters.malScores[match[1]];
    return typeof score === 'number' && Number.isFinite(score) && score > 0
      ? score
      : -1;
  };

  return [...filtered].sort((a, b) => {
    switch (filters.sortBy) {
      case 'title':
        return a.title.localeCompare(b.title, 'pt-BR', { sensitivity: 'base' });
      case 'mal_score': {
        const ma = resolveMalScore(a);
        const mb = resolveMalScore(b);
        if (mb !== ma) return mb - ma;
        const ra = a.rating ?? -1;
        const rb = b.rating ?? -1;
        if (rb !== ra) return rb - ra;
        if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1;
        return a.title.localeCompare(b.title, 'pt-BR');
      }
      case 'rating': {
        const ra = a.rating ?? -1;
        const rb = b.rating ?? -1;
        if (rb !== ra) return rb - ra;
        // Tie-breaker: use exact official MAL score so tied 10/10 (5★) anime rank meaningfully
        const ma = resolveMalScore(a);
        const mb = resolveMalScore(b);
        if (mb !== ma) return mb - ma;
        if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1;
        return a.title.localeCompare(b.title, 'pt-BR');
      }
      case 'hours': {
        const isAnimeSort =
          filters.mediaType === 'anime' ||
          (getItemMediaType(a) === 'anime' && getItemMediaType(b) === 'anime');
        if (isAnimeSort) {
          const epA = a.episodesWatched ?? 0;
          const epB = b.episodesWatched ?? 0;
          if (epB !== epA) return epB - epA;
        }
        if (b.hoursPlayed !== a.hoursPlayed) return b.hoursPlayed - a.hoursPlayed;
        return a.title.localeCompare(b.title, 'pt-BR');
      }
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
  drive: number;
  playing: number;
  completed: number;
  wishlist: number;
  paused: number;
  dropped: number;
  totalHours: number;
  totalEpisodes: number;
}

export function computeCollectionCounts(
  games: GameItem[],
  driveAvailableIds?: ReadonlySet<number>
): CollectionCounts {
  const counts: CollectionCounts = {
    all: games.length,
    favorites: 0,
    drive: 0,
    playing: 0,
    completed: 0,
    wishlist: 0,
    paused: 0,
    dropped: 0,
    totalHours: 0,
    totalEpisodes: 0,
  };

  for (const game of games) {
    if (game.isFavorite) counts.favorites += 1;
    if (driveAvailableIds?.has(game.id)) counts.drive += 1;
    counts[game.status] += 1;
    counts.totalHours += game.hoursPlayed;
    counts.totalEpisodes += Math.max(0, game.episodesWatched ?? 0);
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
    Crunchyroll: 'Crunchyroll',
    Netflix: 'Netflix',
    'Prime Video': 'Prime',
    HIDIVE: 'HIDIVE',
    'Blu-ray': 'Blu-ray',
    MyAnimeList: 'MAL',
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

export interface ProfileStats {
  totalItems: number;
  gamesCount: number;
  animeCount: number;
  gamesCompleted: number;
  animeCompleted: number;
  favoritesCount: number;
  totalHours: number;
  totalEpisodesWatched: number;
  totalAchievements: number;
  averageRating: number | null;
  topPlatform: string | null;
  topStudio: string | null;
  topGenre: string | null;
  recentFavorites: GameItem[];
}

const IGNORED_STUDIO_LABELS = new Set([
  '',
  '-',
  '—',
  'unknown',
  'desconhecido',
  'n/a',
  'myanimelist',
  'anilist',
]);

export function computeProfileStats(items: GameItem[]): ProfileStats {
  let gamesCount = 0;
  let animeCount = 0;
  let gamesCompleted = 0;
  let animeCompleted = 0;
  let favoritesCount = 0;
  let totalHours = 0;
  let totalEpisodesWatched = 0;
  let totalAchievements = 0;
  let ratingSum = 0;
  let ratingCount = 0;

  const platformFreq = new Map<string, number>();
  const studioFreq = new Map<string, number>();
  const genreFreq = new Map<string, number>();

  for (const item of items) {
    const media = getItemMediaType(item);
    if (media === 'anime') {
      animeCount += 1;
      if (item.status === 'completed') animeCompleted += 1;
      totalEpisodesWatched += Math.max(0, item.episodesWatched ?? 0);
      const studio = item.developer?.trim() ?? '';
      if (studio && !IGNORED_STUDIO_LABELS.has(studio.toLowerCase())) {
        studioFreq.set(studio, (studioFreq.get(studio) ?? 0) + 1);
      }
    } else {
      gamesCount += 1;
      if (item.status === 'completed') gamesCompleted += 1;
      totalHours += Math.max(0, item.hoursPlayed);
      const platform = item.platform?.trim() ?? '';
      if (platform && platform.toLowerCase() !== 'myanimelist') {
        platformFreq.set(platform, (platformFreq.get(platform) ?? 0) + 1);
      }
    }

    if (item.isFavorite) favoritesCount += 1;
    totalAchievements += Array.isArray(item.achievements)
      ? item.achievements.length
      : 0;

    if (typeof item.rating === 'number' && item.rating >= 1 && item.rating <= 5) {
      ratingSum += item.rating;
      ratingCount += 1;
    }

    if (item.genre) {
      genreFreq.set(item.genre, (genreFreq.get(item.genre) ?? 0) + 1);
    }
  }

  const pickTop = (map: Map<string, number>): string | null => {
    let bestKey: string | null = null;
    let bestCount = 0;
    for (const [k, v] of map.entries()) {
      if (v > bestCount) {
        bestKey = k;
        bestCount = v;
      }
    }
    return bestKey;
  };

  const recentFavorites = items
    .filter((i) => i.isFavorite)
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
    .slice(0, 4);

  return {
    totalItems: items.length,
    gamesCount,
    animeCount,
    gamesCompleted,
    animeCompleted,
    favoritesCount,
    totalHours: Math.round(totalHours),
    totalEpisodesWatched,
    totalAchievements,
    averageRating:
      ratingCount > 0 ? Math.round((ratingSum / ratingCount) * 10) / 10 : null,
    topPlatform: pickTop(platformFreq),
    topStudio: pickTop(studioFreq),
    topGenre: pickTop(genreFreq),
    recentFavorites,
  };
}

export interface QuickProgressStepResult {
  changed: boolean;
  mediaType: MediaType;
  previousValue: number;
  nextValue: number;
  totalEpisodes: number | null;
  previousStatus: GameStatus;
  nextStatus: GameStatus;
  completedNow: boolean;
  patch: Partial<GameFormInput>;
  undoPatch: Partial<GameFormInput>;
}

/**
 * Pure helper for 1-click "+1 Ep" (anime) or "+1h" (game) quick progress.
 * Automatically promotes wishlist/paused titles into active progress and marks
 * anime as completed on the final episode, while returning an exact undoPatch.
 */
export function computeQuickProgressStep(
  item: GameItem
): QuickProgressStepResult {
  const mediaType = getItemMediaType(item);
  const previousStatus = item.status;

  if (mediaType === 'anime') {
    const previousValue = Math.max(0, Math.round(item.episodesWatched ?? 0));
    const totalEpisodes =
      typeof item.totalEpisodes === 'number' && item.totalEpisodes > 0
        ? Math.round(item.totalEpisodes)
        : null;

    if (totalEpisodes !== null && previousValue >= totalEpisodes) {
      return {
        changed: false,
        mediaType,
        previousValue,
        nextValue: previousValue,
        totalEpisodes,
        previousStatus,
        nextStatus: previousStatus,
        completedNow: false,
        patch: {},
        undoPatch: {},
      };
    }

    const nextValue =
      totalEpisodes !== null
        ? Math.min(totalEpisodes, previousValue + 1)
        : Math.min(99999, previousValue + 1);

    let nextStatus: GameStatus = previousStatus;
    if (totalEpisodes !== null && nextValue >= totalEpisodes) {
      nextStatus = 'completed';
    } else if (previousStatus === 'wishlist' || previousStatus === 'paused') {
      nextStatus = 'playing';
    }

    const completedNow =
      nextStatus === 'completed' && previousStatus !== 'completed';
    const patch: Partial<GameFormInput> = { episodesWatched: nextValue };
    const undoPatch: Partial<GameFormInput> = {
      episodesWatched: previousValue,
    };

    if (nextStatus !== previousStatus) {
      patch.status = nextStatus;
      undoPatch.status = previousStatus;
    }

    return {
      changed: nextValue !== previousValue || nextStatus !== previousStatus,
      mediaType,
      previousValue,
      nextValue,
      totalEpisodes,
      previousStatus,
      nextStatus,
      completedNow,
      patch,
      undoPatch,
    };
  }

  const previousValue = Math.max(0, Math.round(item.hoursPlayed ?? 0));
  const nextValue = Math.min(99999, previousValue + 1);
  const nextStatus: GameStatus =
    previousStatus === 'wishlist' ? 'playing' : previousStatus;

  const patch: Partial<GameFormInput> = { hoursPlayed: nextValue };
  const undoPatch: Partial<GameFormInput> = { hoursPlayed: previousValue };
  if (nextStatus !== previousStatus) {
    patch.status = nextStatus;
    undoPatch.status = previousStatus;
  }

  return {
    changed: nextValue !== previousValue || nextStatus !== previousStatus,
    mediaType,
    previousValue,
    nextValue,
    totalEpisodes: null,
    previousStatus,
    nextStatus,
    completedNow: false,
    patch,
    undoPatch,
  };
}

/**
 * Deterministic recommendation picker for Spotlight "What should I watch/play next?".
 * Prioritizes active in-progress titles (excluding finished episode counts), then
 * high-signal wishlist/paused titles, rotating cleanly when given a seed.
 */
export function pickSmartWatchRecommendation(
  items: readonly GameItem[],
  activeMediaType: MediaType,
  seed = 0
): GameItem | null {
  const scoped = items.filter((item) => getItemMediaType(item) === activeMediaType);
  if (scoped.length === 0) return null;

  const byRecent = (a: GameItem, b: GameItem) =>
    new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();

  const activePool = scoped
    .filter((item) => {
      if (item.status !== 'playing') return false;
      if (activeMediaType === 'anime' && item.totalEpisodes && item.totalEpisodes > 0) {
        return (item.episodesWatched ?? 0) < item.totalEpisodes;
      }
      return true;
    })
    .sort((a, b) => {
      const aFav = a.isFavorite ? 1 : 0;
      const bFav = b.isFavorite ? 1 : 0;
      if (aFav !== bFav) return bFav - aFav;
      return byRecent(a, b);
    });

  const wishlistPool = scoped
    .filter((item) => item.status === 'wishlist')
    .sort((a, b) => {
      const aFav = a.isFavorite ? 1 : 0;
      const bFav = b.isFavorite ? 1 : 0;
      if (aFav !== bFav) return bFav - aFav;
      const aRating = a.rating ?? 0;
      const bRating = b.rating ?? 0;
      if (aRating !== bRating) return bRating - aRating;
      return byRecent(a, b);
    });

  const pausedPool = scoped
    .filter((item) => item.status === 'paused')
    .sort(byRecent);

  const candidates =
    activePool.length > 0
      ? activePool
      : wishlistPool.length > 0
        ? wishlistPool
        : pausedPool.length > 0
          ? pausedPool
          : [...scoped].sort(byRecent);

  const safeIndex = Math.abs(Math.floor(seed)) % candidates.length;
  return candidates[safeIndex] ?? null;
}


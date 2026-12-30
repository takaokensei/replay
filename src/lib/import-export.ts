import {
  ANIME_GENRES,
  ANIME_PLATFORMS,
  buildSteamLibraryCoverUrl,
  GAME_STATUS_LIST,
  GENRES,
  inferAchievementSource,
  isSafeCoverUrl,
  normalizeText,
  PLATFORMS,
  sanitizeAchievements,
  sanitizeGoals,
  sanitizeSessions,
  type GameFormInput,
  type GameItem,
  type GameStatus,
  type MediaType,
} from './games-logic.ts';

export type ImportSourceFormat =
  | 'replay-json'
  | 'playnite-json'
  | 'playnite-csv'
  | 'epic-heroic-json'
  | 'generic-json'
  | 'imdb-csv'
  | 'csv'
  | 'steam-profile';

export type ImportMediaHint = 'auto' | 'game' | 'anime';

const importMessages = {
  size: ['The file exceeds 10 MB.', 'ファイルが 10 MB を超えています。', 'Arquivo muito grande para importação (máximo de 10 MB).'],
  empty: ['This file is empty.', 'ファイルが空です。', 'O arquivo está vazio.'],
  json: ['Invalid JSON. Check the file formatting.', 'JSON 形式を確認してください。', 'Arquivo JSON inválido. Verifique a formatação do arquivo.'],
  structure: ['Choose a REPLAY, Playnite or Heroic backup, or a list of titles.', 'バックアップまたはタイトル一覧を選択してください。', 'Estrutura JSON não reconhecida. Envie um backup REPLAY, Playnite, Heroic/Epic ou lista de títulos.'],
  titles: ['No valid titles found.', '有効なタイトルがありません。', 'Nenhum título válido encontrado.'],
  quotes: ['Line {line} — Check the opening and closing quotes.', '{line} 行目の引用符の対応を確認してください。', 'Linha {line} — Confira as aspas de abertura e fechamento.'],
  header: ['No records found. Include a Title or Name column.', 'Title または Name 列を追加してください。', 'Nenhum registro encontrado. Inclua uma coluna Title, Name ou Nome.'],
  paste: ['Paste JSON or CSV to continue.', 'JSON または CSV を貼り付けてください。', 'Cole ou digite conteúdo JSON ou CSV antes de importar.'],
  spreadsheet: ['Spreadsheet / Playnite (CSV)', '表計算 / Playnite (CSV)', 'Planilha / Playnite (CSV)'],
  anime: ['Anime spreadsheet (CSV)', 'アニメ一覧 (CSV)', 'Planilha de Animes (CSV)'],
  backup: ['REPLAY backup (JSON)', 'REPLAY バックアップ (JSON)', 'Backup REPLAY (JSON)'],
  list: ['Title list (JSON)', 'タイトル一覧 (JSON)', 'Lista de títulos (JSON)'],
  animeList: ['Anime list (JSON)', 'アニメ一覧 (JSON)', 'Lista de animes (JSON)'],
  generic: ['Generic JSON', '汎用 JSON', 'JSON Genérico'],
};

function importMessage(code: keyof typeof importMessages, options?: ParseImportOptions) {
  return importMessages[code][options?.locale === 'en' ? 0 : options?.locale === 'ja' ? 1 : 2];
}

export interface ParseImportOptions {
  locale?: 'en' | 'ja' | 'pt-BR';
  defaultMediaType?: ImportMediaHint;
}

export interface ParsedImportResult {
  format: ImportSourceFormat;
  formatLabel: string;
  games: GameFormInput[];
  skippedCount: number;
}

export interface ReplayExportPayload {
  app: 'REPLAY';
  schemaVersion: 2;
  exportedAt: string;
  totalGames: number;
  games: Array<Omit<GameItem, 'id'>>;
}

const MAX_IMPORT_ROWS = 1000;
const MAX_CSV_PARSED_ROWS = MAX_IMPORT_ROWS + 50;
const MAX_CSV_SCANNED_ROWS = MAX_IMPORT_ROWS * 4;
const DANGEROUS_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
export const MAX_IMPORT_TEXT_CHARS = 10 * 1024 * 1024;
const CSV_FORMULA_PREFIX_PATTERN = /^[\t\r ]*[=+\-@\t\r]/;

export function buildReplayExportPayload(
  games: GameItem[]
): ReplayExportPayload {
  return {
    app: 'REPLAY',
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    totalGames: games.length,
    games: games.map(({ id: _id, ...rest }) => rest),
  };
}

export function sanitizeCsvFormulaCell(value: string): string {
  if (!value) return '';
  return CSV_FORMULA_PREFIX_PATTERN.test(value) ? `'${value}` : value;
}

function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const str = sanitizeCsvFormulaCell(raw);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function serializeGamesToCsv(games: GameItem[]): string {
  const headers = [
    'Title',
    'MediaType',
    'Developer',
    'Platform',
    'Genre',
    'ReleaseYear',
    'Status',
    'Rating',
    'HoursPlayed',
    'EpisodesWatched',
    'TotalEpisodes',
    'Favorite',
    'CoverUrl',
    'Summary',
    'Notes',
  ];
  const rows = games.map((g) =>
    [
      g.title,
      g.mediaType ?? 'game',
      g.developer,
      g.platform,
      g.genre,
      g.releaseYear,
      g.status,
      g.rating ?? '',
      g.hoursPlayed,
      g.episodesWatched ?? 0,
      g.totalEpisodes ?? '',
      g.isFavorite ? 'true' : 'false',
      g.coverUrl ?? '',
      g.summary,
      g.notes,
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return [headers.join(','), ...rows].join('\r\n');
}

export function mapExternalStatus(raw: unknown): GameStatus {
  if (typeof raw !== 'string') return 'wishlist';
  const norm = normalizeText(raw);
  if (GAME_STATUS_LIST.includes(norm as GameStatus)) {
    return norm as GameStatus;
  }
  // Check negative/unplayed statuses FIRST because "not played" contains "played"
  if (
    norm.includes('not played') ||
    norm.includes('nao jogado') ||
    norm.includes('unplayed') ||
    norm.includes('never played') ||
    norm.includes('plan to play') ||
    norm.includes('plan to watch') ||
    norm.includes('quero assistir') ||
    norm.includes('planning') ||
    norm.includes('wishlist') ||
    norm.includes('na fila')
  ) {
    return 'wishlist';
  }
  if (
    norm.includes('completed') ||
    norm.includes('beaten') ||
    norm.includes('zerado') ||
    norm.includes('concluido') ||
    norm.includes('watched') ||
    norm.includes('assistido') ||
    norm.includes('finished') ||
    norm.includes('100%')
  ) {
    return 'completed';
  }
  if (
    norm.includes('hold') ||
    norm.includes('paused') ||
    norm.includes('pausado') ||
    norm.includes('em pausa')
  ) {
    return 'paused';
  }
  if (
    norm.includes('abandoned') ||
    norm.includes('dropped') ||
    norm.includes('abandonado')
  ) {
    return 'dropped';
  }
  if (
    norm.includes('playing') ||
    norm.includes('jogando') ||
    norm.includes('played') ||
    norm.includes('jogado') ||
    norm.includes('watching') ||
    norm.includes('assistindo') ||
    norm.includes('in progress') ||
    norm.includes('current')
  ) {
    return 'playing';
  }
  return 'wishlist';
}

export function mapExternalPlatform(
  raw: unknown,
  mediaType: MediaType = 'game',
  isImdbSource = false
): string {
  if (typeof raw !== 'string' || !raw.trim()) {
    if (mediaType === 'anime') {
      return isImdbSource ? 'IMDb' : 'Crunchyroll';
    }
    return 'PC';
  }

  const norm = normalizeText(raw);
  if (mediaType === 'anime') {
    if (norm.includes('imdb')) return 'IMDb';
    if (norm.includes('crunchyroll')) return 'Crunchyroll';
    if (norm.includes('netflix')) return 'Netflix';
    if (norm.includes('prime') || norm.includes('amazon')) return 'Prime Video';
    if (norm.includes('hidive')) return 'HIDIVE';
    if (norm.includes('blu-ray') || norm.includes('bluray') || norm.includes('bd'))
      return 'Blu-ray';
    if (norm.includes('myanimelist') || norm === 'mal') return 'MyAnimeList';
    if (norm.includes('anilist')) return 'AniList';
    const exactAnime = ANIME_PLATFORMS.find((p) => normalizeText(p) === norm);
    if (exactAnime) return exactAnime;
    return isImdbSource ? 'IMDb' : raw.trim().slice(0, 40);
  }

  if (norm.includes('ps5') || norm.includes('playstation')) return 'PlayStation 5';
  if (norm.includes('switch') || norm.includes('nintendo')) return 'Nintendo Switch';
  if (norm.includes('xbox')) return 'Xbox Series X';
  if (norm.includes('steam deck') || norm.includes('steamdeck')) return 'Steam Deck';
  if (norm.includes('mac') || norm.includes('osx')) return 'macOS';
  if (
    norm.includes('steam') ||
    norm.includes('epic') ||
    norm.includes('gog') ||
    norm.includes('pc') ||
    norm.includes('windows') ||
    norm.includes('heroic')
  ) {
    return 'PC';
  }
  const exact = PLATFORMS.find((p) => normalizeText(p) === norm);
  return exact ?? 'PC';
}

export function mapExternalGenre(
  raw: unknown,
  mediaType: MediaType = 'game'
): string {
  const parts = Array.isArray(raw)
    ? raw.map((v) =>
        typeof v === 'object' && v && 'Name' in v
          ? String((v as { Name: unknown }).Name)
          : String(v)
      )
    : typeof raw === 'string'
      ? raw.split(/[,/|;]+/)
      : [];

  const cleaned = parts.map((p) => normalizeText(p)).filter(Boolean);

  if (mediaType === 'anime') {
    // Skip generic "animation" / "anime" when a more specific genre is present
    const specific = cleaned.filter(
      (g) => g !== 'animation' && g !== 'animacao' && g !== 'anime'
    );
    const searchList = specific.length > 0 ? specific : cleaned;

    for (const g of searchList) {
      if (g.includes('sci-fi') || g.includes('science fiction') || g.includes('ficcao'))
        return 'Ficção Científica';
      if (g.includes('fantasy') || g.includes('fantasia')) return 'Fantasia';
      if (g.includes('slice of life') || g.includes('cotidiano'))
        return 'Slice of Life';
      if (g.includes('comedy') || g.includes('comedia')) return 'Comédia';
      if (g.includes('mystery') || g.includes('misterio') || g.includes('thriller'))
        return 'Mistério';
      if (g.includes('adventure') || g.includes('aventura')) return 'Aventura';
      if (g.includes('action') || g.includes('acao')) return 'Ação';
      if (g.includes('drama') || g.includes('romance')) return 'Drama';
      const exactAnime = ANIME_GENRES.find((ag) => normalizeText(ag) === g);
      if (exactAnime) return exactAnime;
    }
    return 'Fantasia';
  }

  const norm = cleaned.join(' ');
  if (!norm) return 'Indie';
  if (norm.includes('rpg') || norm.includes('role')) return 'RPG';
  if (norm.includes('roguelike') || norm.includes('roguelite')) return 'Roguelike';
  if (norm.includes('estrategia') || norm.includes('strategy') || norm.includes('card'))
    return 'Estratégia';
  if (norm.includes('plataforma') || norm.includes('platform')) return 'Plataforma';
  if (
    norm.includes('misterio') ||
    norm.includes('mystery') ||
    norm.includes('puzzle') ||
    norm.includes('horror') ||
    norm.includes('terror')
  )
    return 'Mistério';
  if (norm.includes('aventura') || norm.includes('adventure')) return 'Aventura';
  if (
    norm.includes('acao') ||
    norm.includes('action') ||
    norm.includes('shooter') ||
    norm.includes('fighting') ||
    norm.includes('luta') ||
    norm.includes('arcade') ||
    norm.includes('hack and slash')
  )
    return 'Ação';
  const exact = GENRES.find((g) => normalizeText(g) === norm);
  return exact ?? 'Indie';
}

function parseYear(raw: unknown): number {
  const current = new Date().getFullYear();
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 1970 && raw <= 2032) {
    return raw;
  }
  if (typeof raw === 'string') {
    const match = raw.match(/\b(19[7-9]\d|20[0-3]\d)\b/);
    if (match) return Number(match[1]);
  }
  return current;
}

function parseRating(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return null;
  // Support Playnite 0-100 UserScore or 1-10 scales (MAL/IMDb) as well as 1-5
  if (num > 10) {
    return Math.max(1, Math.min(5, Math.round(num / 20)));
  }
  if (num > 5) {
    return Math.max(1, Math.min(5, Math.round(num / 2)));
  }
  return Math.max(1, Math.min(5, Math.round(num)));
}

function parseHours(raw: unknown, assumePlayniteSeconds = false): number {
  if (raw === null || raw === undefined || raw === '') return 0;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return 0;
  if (assumePlayniteSeconds) {
    return Math.min(99999, Math.round(num / 3600));
  }
  return Math.min(99999, Math.round(num));
}

function cleanExternalText(raw: string): string {
  return raw
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractStringField(obj: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim()) return val.trim();
    if (Array.isArray(val) && val.length > 0) {
      const first = val[0];
      if (typeof first === 'string' && first.trim()) return first.trim();
      if (first && typeof first === 'object' && 'Name' in first) {
        const name = String((first as { Name: unknown }).Name ?? '').trim();
        if (name) return name;
      }
    }
    if (val && typeof val === 'object' && 'Name' in val) {
      const name = String((val as { Name: unknown }).Name ?? '').trim();
      if (name) return name;
    }
  }
  return '';
}

function looksLikeImdbCsvRecord(raw: Record<string, unknown>): boolean {
  const constVal = extractStringField(raw, ['Const', 'const', 'IMDb ID']);
  if (/^tt\d{5,12}$/i.test(constVal)) return true;
  if ('Title Type' in raw && ('IMDb Rating' in raw || 'URL' in raw || 'Num Votes' in raw)) {
    return true;
  }
  const url = extractStringField(raw, ['URL', 'url']);
  if (url.toLowerCase().includes('imdb.com/title/tt')) return true;
  return false;
}

function looksLikePlayniteCsvRecord(raw: Record<string, unknown>): boolean {
  return (
    'Tempo de jogo' in raw ||
    'Estado de conclusão' in raw ||
    'Estado de conclusao' in raw ||
    'Id do jogo' in raw ||
    'PluginId' in raw ||
    'CompletionStatus' in raw ||
    'Playtime' in raw ||
    'GameId' in raw ||
    'Nome de classificação' in raw ||
    'Local de instalação' in raw
  );
}

function resolveRecordMediaType(
  raw: Record<string, unknown>,
  format: ImportSourceFormat,
  isImdbRecord: boolean,
  defaultMediaType: ImportMediaHint
): MediaType {
  // 1. Explicit mediaType column always wins unless overridden by explicit hint when absent
  const explicitRaw = extractStringField(raw, ['mediaType', 'MediaType']).toLowerCase();
  if (explicitRaw === 'anime') return 'anime';
  if (explicitRaw === 'game' || explicitRaw === 'jogo') return 'game';

  // 2. Explicit non-auto override chosen by the user in the Import dialog
  if (defaultMediaType === 'anime') return 'anime';
  if (defaultMediaType === 'game') return 'game';

  // 3. Auto-detect IMDb CSV rows (TV Series / Animation / Movie vs Video Game)
  if (isImdbRecord || format === 'imdb-csv') {
    const titleType = normalizeText(
      extractStringField(raw, ['Title Type', 'titleType', 'type'])
    );
    if (titleType.includes('video game') || titleType === 'videogame') {
      return 'game';
    }
    const genresNorm = normalizeText(
      String(raw.Genres ?? raw.genres ?? raw.Genre ?? raw.genre ?? '')
    );
    if (
      genresNorm.includes('animation') ||
      genresNorm.includes('animacao') ||
      genresNorm.includes('anime') ||
      titleType.includes('tv') ||
      titleType.includes('series') ||
      titleType.includes('movie') ||
      titleType.includes('ova')
    ) {
      return 'anime';
    }
  }

  // 4. Auto-detect anime-specific fields or platforms in generic JSON / CSV
  const typeField = extractStringField(raw, ['type']).toLowerCase();
  if (typeField === 'anime') return 'anime';

  if (
    raw.episodesWatched !== undefined ||
    raw.EpisodesWatched !== undefined ||
    raw.totalEpisodes !== undefined ||
    raw.TotalEpisodes !== undefined ||
    raw.malId !== undefined ||
    raw.anilistId !== undefined
  ) {
    return 'anime';
  }

  const platNorm = normalizeText(
    extractStringField(raw, ['platform', 'Platform', 'Source', 'source'])
  );
  if (
    platNorm.includes('crunchyroll') ||
    platNorm.includes('myanimelist') ||
    platNorm.includes('anilist') ||
    platNorm.includes('hidive') ||
    platNorm.includes('imdb')
  ) {
    return 'anime';
  }

  return 'game';
}

function normalizeRecordToGameInput(
  raw: Record<string, unknown>,
  format: ImportSourceFormat,
  defaultMediaType: ImportMediaHint = 'auto'
): GameFormInput | null {
  const title = extractStringField(raw, [
    'title',
    'Title',
    'Original Title',
    'Name',
    'name',
    'Nome',
    'nome',
    'Título',
    'Titulo',
    'título',
    'titulo',
    'app_name',
    'game',
  ]);
  if (!title) return null;

  const isImdbRecord = format === 'imdb-csv' || looksLikeImdbCsvRecord(raw);
  const isPlayniteRecord =
    format === 'playnite-json' ||
    format === 'playnite-csv' ||
    looksLikePlayniteCsvRecord(raw);
  const mediaType = resolveRecordMediaType(
    raw,
    format,
    isImdbRecord,
    defaultMediaType
  );

  const developer =
    extractStringField(raw, [
      'developer',
      'Developer',
      'Developers',
      'developers',
      'Desenvolvedores',
      'Desenvolvedor',
      'studio',
      'Studio',
      'Directors',
      'Director',
      'Publisher',
      'Publishers',
      'Distribuidoras',
      'Distribuidora',
    ]) || (isImdbRecord ? 'IMDb' : 'Estúdio não informado');

  const platformRaw = extractStringField(raw, [
    'platform',
    'Platform',
    'Platforms',
    'Plataformas',
    'Plataforma',
    'Source',
    'Sources',
    'source',
    'Fontes',
    'Fonte',
    'store',
    'launcher',
  ]);
  const platform = mapExternalPlatform(platformRaw, mediaType, isImdbRecord);

  const genreRaw =
    raw.genre ??
    raw.Genre ??
    raw.Genres ??
    raw.genres ??
    raw['Gêneros'] ??
    raw['Generos'] ??
    raw['Gênero'] ??
    raw['Genero'] ??
    '';
  const genre = mapExternalGenre(genreRaw, mediaType);

  const releaseYear = parseYear(
    raw.releaseYear ??
      raw.ReleaseYear ??
      raw.ReleaseDate ??
      raw['Release Date'] ??
      raw['Data de lançamento'] ??
      raw['Data de lancamento'] ??
      raw.year ??
      raw.Year ??
      raw['Ano']
  );

  const playtimeRaw =
    raw.hoursPlayed ??
    raw.HoursPlayed ??
    raw.hours ??
    raw.Playtime ??
    raw['Tempo de jogo'] ??
    raw['Tempo de Jogo'] ??
    raw.playtime_forever;
  const usesPlayniteSeconds =
    isPlayniteRecord ||
    raw.Playtime !== undefined ||
    raw['Tempo de jogo'] !== undefined ||
    raw['Tempo de Jogo'] !== undefined;
  const hoursPlayed =
    raw.playtime_forever !== undefined
      ? Math.round(Number(raw.playtime_forever || 0) / 60)
      : parseHours(playtimeRaw, usesPlayniteSeconds);

  const episodesWatched = parseHours(
    raw.episodesWatched ?? raw.EpisodesWatched ?? raw.episodes ?? 0,
    false
  );
  const totalEpNum = Number(
    raw.totalEpisodes ?? raw.TotalEpisodes ?? raw.Episodes ?? ''
  );
  const totalEpisodes =
    mediaType === 'anime' && Number.isFinite(totalEpNum) && totalEpNum > 0
      ? Math.round(totalEpNum)
      : null;

  const yourRating = parseRating(
    raw['Your Rating'] ??
      raw.yourRating ??
      raw.rating ??
      raw.Rating ??
      raw.UserScore ??
      raw['Avaliação do usuário'] ??
      raw['Avaliacao do usuario'] ??
      raw.score
  );

  const explicitStatusRaw =
    raw.status ??
    raw.Status ??
    raw.CompletionStatus ??
    raw['Estado de conclusão'] ??
    raw['Estado de conclusao'];

  const hasExplicitStatus =
    explicitStatusRaw !== undefined &&
    explicitStatusRaw !== null &&
    String(explicitStatusRaw).trim() !== '';

  const statusRaw = hasExplicitStatus
    ? explicitStatusRaw
    : isImdbRecord
      ? yourRating
        ? 'completed'
        : 'wishlist'
      : mediaType === 'anime'
        ? episodesWatched > 0
          ? totalEpisodes && episodesWatched >= totalEpisodes
            ? 'completed'
            : 'playing'
          : 'wishlist'
        : hoursPlayed > 0
          ? 'playing'
          : 'wishlist';

  const status = mapExternalStatus(
    typeof statusRaw === 'object' && statusRaw && 'Name' in statusRaw
      ? (statusRaw as { Name: unknown }).Name
      : statusRaw
  );

  const favRaw = raw.isFavorite ?? raw.Favorite ?? raw.favorite ?? raw['Favorito'] ?? raw['favorito'];
  const favNorm = typeof favRaw === 'string' ? favRaw.trim().toLowerCase() : '';
  const isFavorite =
    favRaw === true ||
    favNorm === 'true' ||
    favNorm === '1' ||
    favNorm === 'yes' ||
    favNorm === 'sim' ||
    favNorm === 'verdadeiro';

  const linksRaw = extractStringField(raw, ['Links', 'links', 'URL', 'url']);
  const steamUrlMatch = linksRaw.match(/store\.steampowered\.com\/app\/(\d{2,10})/i);
  const rawGameId = extractStringField(raw, [
    'appId',
    'appid',
    'steamAppId',
    'GameId',
    'Id do jogo',
    'ID do jogo',
  ]);
  const numericGameId = /^\d{2,10}$/.test(rawGameId) ? Number(rawGameId) : null;
  const sourceMentionsSteam =
    normalizeText(platformRaw).includes('steam') ||
    normalizeText(extractStringField(raw, ['Fontes', 'Fonte', 'Source', 'Sources'])).includes(
      'steam'
    ) ||
    linksRaw.toLowerCase().includes('steampowered.com');

  const resolvedSteamAppId =
    steamUrlMatch
      ? Number(steamUrlMatch[1])
      : numericGameId &&
          (sourceMentionsSteam || raw.appid !== undefined || raw.steamAppId !== undefined)
        ? numericGameId
        : null;

  let coverUrl: string | null = null;
  const rawCover = extractStringField(raw, [
    'coverUrl',
    'CoverUrl',
    'art_cover',
    'cover',
    'CoverImage',
    'image',
    'poster',
  ]);
  if (rawCover && isSafeCoverUrl(rawCover)) {
    coverUrl = rawCover;
  } else if (mediaType === 'game' && resolvedSteamAppId) {
    coverUrl = buildSteamLibraryCoverUrl(resolvedSteamAppId);
  }

  let summary = cleanExternalText(
    extractStringField(raw, [
      'summary',
      'Summary',
      'Description',
      'description',
      'Descrição',
      'Descricao',
    ])
  ).slice(0, 260);

  if (!summary && isImdbRecord) {
    const parts: string[] = [];
    const orig = extractStringField(raw, ['Original Title']);
    const tType = extractStringField(raw, ['Title Type']);
    const imdbRate = extractStringField(raw, ['IMDb Rating']);
    if (orig && orig.toLowerCase() !== title.toLowerCase()) parts.push(orig);
    if (tType) parts.push(tType);
    if (imdbRate) parts.push(`IMDb ${imdbRate}/10`);
    summary = parts.join(' · ').slice(0, 260);
  }

  const notes = cleanExternalText(
    extractStringField(raw, ['notes', 'Notes', 'Notas', 'Nota', 'Comment'])
  ).slice(0, 2000);

  const rawAchievements =
    raw.achievements ?? raw.Achievements ?? raw.trophies ?? raw.Trophies;
  const inferredAchievementSource =
    inferAchievementSource(
      raw.achievementSource ??
        platformRaw ??
        (isPlayniteRecord ? 'playnite' : null)
    ) ?? null;

  const rawImdbId = extractStringField(raw, ['Const', 'const', 'IMDb ID']);
  const externalId =
    extractStringField(raw, ['externalId', 'malId']) ||
    (/^tt\d{5,12}$/i.test(rawImdbId)
      ? `imdb:${rawImdbId.toLowerCase()}`
      : resolvedSteamAppId
        ? `steam:${resolvedSteamAppId}`
        : null);

  return {
    title: title.slice(0, 120),
    developer: developer.slice(0, 100),
    platform,
    genre,
    releaseYear,
    status,
    rating: yourRating,
    hoursPlayed,
    isFavorite,
    coverUrl,
    accentTone:
      typeof raw.accentTone === 'string' && raw.accentTone.trim()
        ? raw.accentTone.trim()
        : 'slate',
    summary,
    notes,
    sessions: sanitizeSessions(raw.sessions),
    goals: sanitizeGoals(raw.goals),
    achievements: sanitizeAchievements(
      rawAchievements,
      inferredAchievementSource
    ),
    mediaType,
    episodesWatched,
    totalEpisodes,
    externalId,
  };
}

function detectCsvDelimiter(normalized: string): '\t' | ';' | ',' {
  let inQuotes = false;
  let tabCount = 0;
  let semiCount = 0;
  let commaCount = 0;

  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (!inQuotes) {
      if (ch === '\n' || ch === '\r') break;
      if (ch === '\t') tabCount += 1;
      else if (ch === ';') semiCount += 1;
      else if (ch === ',') commaCount += 1;
    }
  }

  if (tabCount >= 2 || (tabCount >= 1 && tabCount >= commaCount && tabCount >= semiCount)) {
    return '\t';
  }
  if (semiCount >= 1 && semiCount > commaCount) {
    return ';';
  }
  return ',';
}

export function parseCsvText(csvText: string, options?: ParseImportOptions): Array<Record<string, string>> {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;
  let scannedRows = 0;
  let line = 1;
  let quoteLine = 0;
  let afterQuote = false;

  const quoteError = () =>
    new Error(importMessage('quotes', options).replace('{line}', String(quoteLine)));

  const normalized = csvText.replace(/^\uFEFF/, '');
  const delimiter = detectCsvDelimiter(normalized.trimStart());

  const pushCompletedRow = (): boolean => {
    currentRow.push(currentField);
    scannedRows += 1;
    if (currentRow.some((cell) => cell.trim().length > 0)) {
      rows.push(currentRow);
    }
    currentRow = [];
    currentField = '';
    return rows.length >= MAX_CSV_PARSED_ROWS || scannedRows >= MAX_CSV_SCANNED_ROWS;
  };

  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i];
    const next = normalized[i + 1];
    // Physical lines include blank lines and line breaks inside quoted fields.
    if (ch === '\r' || (ch === '\n' && normalized[i - 1] !== '\r')) line += 1;

    if (afterQuote) {
      if (ch === ' ' || (ch === '\t' && delimiter !== '\t')) continue;
      if (ch !== delimiter && ch !== '\r' && ch !== '\n') throw quoteError();
      afterQuote = false;
    }

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
        afterQuote = true;
      } else {
        currentField += ch;
      }
    } else if (ch === ' ' && currentField.length === 0) {
      continue;
    } else if (ch === '"' && currentField.length === 0) {
      inQuotes = true;
      quoteLine = line;
    } else if (ch === delimiter) {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r' && next === '\n') {
      i += 1;
      if (pushCompletedRow()) break;
    } else if (ch === '\n' || ch === '\r') {
      if (pushCompletedRow()) break;
    } else {
      currentField += ch;
    }
  }

  if (inQuotes) throw quoteError();

  if (
    rows.length < MAX_CSV_PARSED_ROWS &&
    scannedRows < MAX_CSV_SCANNED_ROWS &&
    (currentField.length > 0 || currentRow.length > 0)
  ) {
    pushCompletedRow();
  }

  if (rows.length < 2) return [];

  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).map((row) => {
    const rec: Record<string, string> = Object.create(null);
    headers.forEach((header, idx) => {
      if (header && !DANGEROUS_OBJECT_KEYS.has(header)) {
        rec[header] = (row[idx] ?? '').trim();
      }
    });
    return rec;
  });
}

export function parseImportFileContent(
  content: string,
  fileName = '',
  options?: ParseImportOptions
): ParsedImportResult {
  const trimmed = content.trim();
  if (content.length > MAX_IMPORT_TEXT_CHARS) {
    throw new Error(importMessage('size', options));
  }
  if (!trimmed) {
    throw new Error(importMessage('empty', options));
  }

  const defaultMediaType: ImportMediaHint = options?.defaultMediaType ?? 'auto';
  const lowerName = fileName.toLowerCase();
  const looksJson =
    trimmed.startsWith('{') || trimmed.startsWith('[') || lowerName.endsWith('.json');

  if (looksJson) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new Error(importMessage('json', options));
    }

    let format: ImportSourceFormat = 'generic-json';
    let formatLabel = importMessage('generic', options);
    let rawList: unknown[] = [];

    if (Array.isArray(parsed)) {
      rawList = parsed;
      const first = parsed[0];
      const sample =
        first && typeof first === 'object' && !Array.isArray(first)
          ? (first as Record<string, unknown>)
          : undefined;
      if (
        sample &&
        ('CompletionStatus' in sample || 'Playtime' in sample || 'Source' in sample)
      ) {
        format = 'playnite-json';
        formatLabel = 'Playnite (JSON)';
      } else if (sample && ('app_name' in sample || 'art_cover' in sample)) {
        format = 'epic-heroic-json';
        formatLabel = 'Epic / Heroic (JSON)';
      }
    } else if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      if (obj.app === 'REPLAY' && Array.isArray(obj.games)) {
        format = 'replay-json';
        formatLabel = importMessage('backup', options);
        rawList = obj.games;
      } else if (Array.isArray(obj.games)) {
        rawList = obj.games;
        formatLabel = importMessage('list', options);
      } else if (Array.isArray(obj.animes)) {
        rawList = obj.animes;
        formatLabel = importMessage('animeList', options);
      } else if (Array.isArray(obj.items)) {
        rawList = obj.items;
        formatLabel = importMessage('list', options);
      } else if (Array.isArray(obj.library)) {
        rawList = obj.library;
        format = 'epic-heroic-json';
        formatLabel = 'Epic / Heroic (JSON)';
      } else if (Array.isArray(obj.Games)) {
        rawList = obj.Games;
        format = 'playnite-json';
        formatLabel = 'Playnite (JSON)';
      } else {
        throw new Error(importMessage('structure', options));
      }
    }

    const games: GameFormInput[] = [];
    let skippedCount = 0;

    for (const item of rawList.slice(0, MAX_IMPORT_ROWS)) {
      if (!item || typeof item !== 'object') {
        skippedCount += 1;
        continue;
      }
      const mapped = normalizeRecordToGameInput(
        item as Record<string, unknown>,
        format,
        defaultMediaType
      );
      if (mapped) {
        games.push(mapped);
      } else {
        skippedCount += 1;
      }
    }

    if (games.length === 0) {
      throw new Error(importMessage('titles', options));
    }

    return { format, formatLabel, games, skippedCount };
  }

  // CSV / TSV path (supports IMDb CSV, REPLAY CSV, Playnite CSV/TSV, or generic spreadsheet)
  const records = parseCsvText(content, options);
  if (records.length === 0) {
    throw new Error(importMessage('header', options));
  }

  const isImdbCsv = records.slice(0, 5).some((r) => looksLikeImdbCsvRecord(r));
  const isPlayniteCsv =
    !isImdbCsv && records.slice(0, 5).some((r) => looksLikePlayniteCsvRecord(r));
  const format: ImportSourceFormat = isImdbCsv
    ? 'imdb-csv'
    : isPlayniteCsv
      ? 'playnite-csv'
      : 'csv';

  const games: GameFormInput[] = [];
  let skippedCount = 0;
  for (const rec of records.slice(0, MAX_IMPORT_ROWS)) {
    const mapped = normalizeRecordToGameInput(rec, format, defaultMediaType);
    if (mapped) {
      games.push(mapped);
    } else {
      skippedCount += 1;
    }
  }

  if (games.length === 0) {
    throw new Error(importMessage('titles', options));
  }

  const allAnime = games.every((g) => g.mediaType === 'anime');
  const formatLabel = isImdbCsv
    ? 'IMDb (CSV)'
    : isPlayniteCsv
      ? 'Playnite (CSV/TSV)'
      : allAnime
        ? importMessage('anime', options)
        : importMessage('spreadsheet', options);

  return {
    format,
    formatLabel,
    games,
    skippedCount,
  };
}

export function partitionImportCandidates(
  incoming: GameFormInput[],
  existing: GameItem[]
): {
  fresh: GameFormInput[];
  duplicates: Array<{ incoming: GameFormInput; existing: GameItem }>;
} {
  const existingByKey = new Map<string, GameItem>();
  for (const item of existing) {
    const mt = item.mediaType ?? 'game';
    existingByKey.set(`${mt}:${normalizeText(item.title)}`, item);
  }

  const seenIncoming = new Set<string>();
  const fresh: GameFormInput[] = [];
  const duplicates: Array<{ incoming: GameFormInput; existing: GameItem }> = [];

  for (const candidate of incoming) {
    const mt = candidate.mediaType ?? 'game';
    const normTitle = normalizeText(candidate.title);
    const key = `${mt}:${normTitle}`;
    if (!normTitle || seenIncoming.has(key)) continue;
    seenIncoming.add(key);

    const match = existingByKey.get(key);
    if (match) {
      duplicates.push({ incoming: candidate, existing: match });
    } else {
      fresh.push(candidate);
    }
  }

  return { fresh, duplicates };
}

export type InlineEditorFormat = 'auto' | 'json' | 'csv';

/**
 * Parses JSON or CSV pasted directly into the integrated text editor.
 * Automatically detects JSON vs CSV when `format === 'auto'`.
 */
export function parseRawImportText(
  rawText: string,
  preferredFormat: InlineEditorFormat = 'auto',
  options?: ParseImportOptions
): ParsedImportResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error(importMessage('paste', options));
  }

  const looksLikeJson = trimmed.startsWith('{') || trimmed.startsWith('[');
  const resolvedFormat: 'json' | 'csv' =
    preferredFormat === 'auto'
      ? looksLikeJson
        ? 'json'
        : 'csv'
      : preferredFormat;

  return parseImportFileContent(
    rawText,
    resolvedFormat === 'json' ? 'editor-input.json' : 'editor-input.csv',
    options
  );
}

export function buildSampleImportTemplate(format: 'json' | 'csv'): string {
  if (format === 'csv') {
    return [
      'Title,MediaType,Developer,Platform,Genre,ReleaseYear,Status,Rating,HoursPlayed,EpisodesWatched,TotalEpisodes,Favorite,Summary',
      '"Chrono Trigger",game,"Square",PC,RPG,1995,completed,5,32,0,,true,"JRPG clássico sobre viagens no tempo."',
      '"Sousou no Frieren",anime,"MADHOUSE",Crunchyroll,Fantasy,2023,completed,5,11,28,28,true,"Jornada reflexiva após a derrota do Rei Demônio."',
    ].join('\n');
  }

  return JSON.stringify(
    {
      app: 'REPLAY',
      schemaVersion: 2,
      games: [
        {
          title: 'Chrono Trigger',
          mediaType: 'game',
          developer: 'Square',
          platform: 'PC',
          genre: 'RPG',
          releaseYear: 1995,
          status: 'completed',
          rating: 5,
          hoursPlayed: 32,
          isFavorite: true,
          summary: 'JRPG clássico sobre viagens no tempo.',
        },
        {
          title: 'Fullmetal Alchemist: Brotherhood',
          mediaType: 'anime',
          developer: 'Bones',
          platform: 'Crunchyroll',
          genre: 'Aventura',
          releaseYear: 2009,
          status: 'completed',
          rating: 5,
          episodesWatched: 64,
          totalEpisodes: 64,
          isFavorite: true,
          summary: 'Dois irmãos alquimistas em busca da Pedra Filosofal.',
        },
      ],
    },
    null,
    2
  );
}

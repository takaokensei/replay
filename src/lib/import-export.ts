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
  | 'epic-heroic-json'
  | 'generic-json'
  | 'imdb-csv'
  | 'csv'
  | 'steam-profile';

export type ImportMediaHint = 'auto' | 'game' | 'anime';

export interface ParseImportOptions {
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

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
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
  if (
    norm.includes('playing') ||
    norm.includes('jogando') ||
    norm.includes('watching') ||
    norm.includes('assistindo') ||
    norm.includes('in progress') ||
    norm.includes('current')
  ) {
    return 'playing';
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
    norm.includes('plan to watch') ||
    norm.includes('quero assistir') ||
    norm.includes('planning') ||
    norm.includes('wishlist') ||
    norm.includes('na fila')
  ) {
    return 'wishlist';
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
  if (norm.includes('misterio') || norm.includes('mystery') || norm.includes('puzzle'))
    return 'Mistério';
  if (norm.includes('aventura') || norm.includes('adventure')) return 'Aventura';
  if (norm.includes('acao') || norm.includes('action') || norm.includes('shooter'))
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
  if (assumePlayniteSeconds && num >= 3600) {
    return Math.min(99999, Math.round(num / 3600));
  }
  return Math.min(99999, Math.round(num));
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
    'app_name',
    'game',
  ]);
  if (!title) return null;

  const isImdbRecord = format === 'imdb-csv' || looksLikeImdbCsvRecord(raw);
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
      'studio',
      'Studio',
      'Directors',
      'Director',
      'Publisher',
    ]) || (isImdbRecord ? 'IMDb' : 'Estúdio não informado');

  const platformRaw = extractStringField(raw, [
    'platform',
    'Platform',
    'Platforms',
    'Source',
    'source',
    'store',
    'launcher',
  ]);
  const platform = mapExternalPlatform(platformRaw, mediaType, isImdbRecord);

  const genreRaw = raw.genre ?? raw.Genre ?? raw.Genres ?? raw.genres ?? '';
  const genre = mapExternalGenre(genreRaw, mediaType);

  const releaseYear = parseYear(
    raw.releaseYear ??
      raw.ReleaseYear ??
      raw.ReleaseDate ??
      raw['Release Date'] ??
      raw.year ??
      raw.Year
  );

  const isPlaynite = format === 'playnite-json';
  const playtimeRaw =
    raw.hoursPlayed ??
    raw.HoursPlayed ??
    raw.hours ??
    raw.Playtime ??
    raw.playtime_forever;
  const hoursPlayed =
    raw.playtime_forever !== undefined
      ? Math.round(Number(raw.playtime_forever || 0) / 60)
      : parseHours(playtimeRaw, isPlaynite || raw.Playtime !== undefined);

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
    raw['Your Rating'] ?? raw.yourRating ?? raw.rating ?? raw.Rating ?? raw.UserScore ?? raw.score
  );

  const statusRaw =
    raw.status ??
    raw.Status ??
    raw.CompletionStatus ??
    (isImdbRecord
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
          : 'wishlist');

  const status = mapExternalStatus(
    typeof statusRaw === 'object' && statusRaw && 'Name' in statusRaw
      ? (statusRaw as { Name: unknown }).Name
      : statusRaw
  );

  const favRaw = raw.isFavorite ?? raw.Favorite ?? raw.favorite;
  const isFavorite =
    favRaw === true || favRaw === 'true' || favRaw === '1' || favRaw === 'yes';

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
  } else if (mediaType === 'game') {
    const appIdCandidate = Number(
      raw.appId ?? raw.appid ?? raw.steamAppId ?? raw.GameId
    );
    if (
      Number.isInteger(appIdCandidate) &&
      appIdCandidate > 0 &&
      (normalizeText(platformRaw).includes('steam') ||
        raw.appid !== undefined ||
        raw.steamAppId !== undefined)
    ) {
      coverUrl = buildSteamLibraryCoverUrl(appIdCandidate);
    }
  }

  let summary = extractStringField(raw, [
    'summary',
    'Summary',
    'Description',
    'description',
  ])
    .replace(/<[^>]*>/g, '')
    .slice(0, 260);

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

  const notes = extractStringField(raw, ['notes', 'Notes', 'Comment']).slice(
    0,
    2000
  );

  const rawAchievements =
    raw.achievements ?? raw.Achievements ?? raw.trophies ?? raw.Trophies;
  const inferredAchievementSource =
    inferAchievementSource(
      raw.achievementSource ??
        platformRaw ??
        (format === 'playnite-json' ? 'playnite' : null)
    ) ?? null;

  const rawImdbId = extractStringField(raw, ['Const', 'const', 'IMDb ID']);
  const externalId =
    extractStringField(raw, ['externalId', 'malId']) ||
    (/^tt\d{5,12}$/i.test(rawImdbId) ? `imdb:${rawImdbId.toLowerCase()}` : null);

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

export function parseCsvText(csvText: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  const normalized = csvText.replace(/^\uFEFF/, '');
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i];
    const next = normalized[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',' || ch === ';') {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  const nonEmpty = rows.filter((r) => r.some((cell) => cell.trim().length > 0));
  if (nonEmpty.length < 2) return [];

  const headers = nonEmpty[0].map((h) => h.trim());
  return nonEmpty.slice(1).map((row) => {
    const rec: Record<string, string> = {};
    headers.forEach((header, idx) => {
      if (header) rec[header] = (row[idx] ?? '').trim();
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
  if (!trimmed) {
    throw new Error('O arquivo está vazio.');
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
      throw new Error('Arquivo JSON inválido. Verifique a formatação do arquivo.');
    }

    let format: ImportSourceFormat = 'generic-json';
    let formatLabel = 'JSON Genérico';
    let rawList: unknown[] = [];

    if (Array.isArray(parsed)) {
      rawList = parsed;
      const sample = parsed[0] as Record<string, unknown> | undefined;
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
        formatLabel = 'Backup REPLAY (JSON)';
        rawList = obj.games;
      } else if (Array.isArray(obj.games)) {
        rawList = obj.games;
        formatLabel = 'Lista de títulos (JSON)';
      } else if (Array.isArray(obj.animes)) {
        rawList = obj.animes;
        formatLabel = 'Lista de animes (JSON)';
      } else if (Array.isArray(obj.items)) {
        rawList = obj.items;
        formatLabel = 'Lista de títulos (JSON)';
      } else if (Array.isArray(obj.library)) {
        rawList = obj.library;
        format = 'epic-heroic-json';
        formatLabel = 'Epic / Heroic (JSON)';
      } else if (Array.isArray(obj.Games)) {
        rawList = obj.Games;
        format = 'playnite-json';
        formatLabel = 'Playnite (JSON)';
      } else {
        throw new Error(
          'Estrutura JSON não reconhecida. Envie um backup REPLAY, Playnite, Heroic/Epic ou lista de títulos.'
        );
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
      throw new Error('Nenhum título válido encontrado neste arquivo JSON.');
    }

    return { format, formatLabel, games, skippedCount };
  }

  // CSV path (supports IMDb CSV, REPLAY CSV, Playnite CSV, or generic spreadsheet)
  const records = parseCsvText(trimmed);
  if (records.length === 0) {
    throw new Error(
      'Nenhum registro encontrado no CSV. Inclua cabeçalho com colunas como Title ou Name.'
    );
  }

  const isImdbCsv = records.slice(0, 5).some((r) => looksLikeImdbCsvRecord(r));
  const format: ImportSourceFormat = isImdbCsv ? 'imdb-csv' : 'csv';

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
    throw new Error('Nenhum título válido encontrado nas linhas do CSV.');
  }

  const allAnime = games.every((g) => g.mediaType === 'anime');
  const formatLabel = isImdbCsv
    ? 'IMDb (CSV)'
    : allAnime
      ? 'Planilha de Animes (CSV)'
      : 'Planilha / Playnite (CSV)';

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
    throw new Error('Cole ou digite conteúdo JSON ou CSV antes de importar.');
  }

  const looksLikeJson = trimmed.startsWith('{') || trimmed.startsWith('[');
  const resolvedFormat: 'json' | 'csv' =
    preferredFormat === 'auto'
      ? looksLikeJson
        ? 'json'
        : 'csv'
      : preferredFormat;

  return parseImportFileContent(
    trimmed,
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

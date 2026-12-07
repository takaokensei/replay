import {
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
} from './games-logic.ts';

export type ImportSourceFormat =
  | 'replay-json'
  | 'playnite-json'
  | 'epic-heroic-json'
  | 'generic-json'
  | 'csv'
  | 'steam-profile';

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
    norm.includes('in progress')
  ) {
    return 'playing';
  }
  if (
    norm.includes('completed') ||
    norm.includes('beaten') ||
    norm.includes('zerado') ||
    norm.includes('finished') ||
    norm.includes('100%')
  ) {
    return 'completed';
  }
  if (norm.includes('hold') || norm.includes('paused') || norm.includes('pausado')) {
    return 'paused';
  }
  if (
    norm.includes('abandoned') ||
    norm.includes('dropped') ||
    norm.includes('abandonado')
  ) {
    return 'dropped';
  }
  return 'wishlist';
}

export function mapExternalPlatform(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) return 'PC';
  const norm = normalizeText(raw);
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

export function mapExternalGenre(raw: unknown): string {
  const text = Array.isArray(raw)
    ? raw.map((v) => (typeof v === 'object' && v && 'Name' in v ? String((v as { Name: unknown }).Name) : String(v))).join(' ')
    : typeof raw === 'string'
      ? raw
      : '';
  const norm = normalizeText(text);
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
  // Support Playnite 0-100 UserScore or 1-10 scales as well as 1-5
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

function normalizeRecordToGameInput(
  raw: Record<string, unknown>,
  format: ImportSourceFormat
): GameFormInput | null {
  const title = extractStringField(raw, ['title', 'Title', 'Name', 'name', 'app_name', 'game']);
  if (!title) return null;

  const developer =
    extractStringField(raw, ['developer', 'Developer', 'Developers', 'developers', 'studio', 'Publisher']) ||
    'Estúdio não informado';

  const platformRaw = extractStringField(raw, [
    'platform',
    'Platform',
    'Platforms',
    'Source',
    'source',
    'store',
    'launcher',
  ]);
  const platform = mapExternalPlatform(platformRaw || (format === 'epic-heroic-json' ? 'PC' : 'PC'));

  const genreRaw =
    raw.genre ?? raw.Genre ?? raw.Genres ?? raw.genres ?? '';
  const genre = mapExternalGenre(genreRaw);

  const releaseYear = parseYear(
    raw.releaseYear ?? raw.ReleaseYear ?? raw.ReleaseDate ?? raw.year ?? raw.Year
  );

  const isPlaynite = format === 'playnite-json';
  const playtimeRaw =
    raw.hoursPlayed ?? raw.HoursPlayed ?? raw.hours ?? raw.Playtime ?? raw.playtime_forever;
  const hoursPlayed =
    raw.playtime_forever !== undefined
      ? Math.round(Number(raw.playtime_forever || 0) / 60)
      : parseHours(playtimeRaw, isPlaynite || raw.Playtime !== undefined);

  const statusRaw =
    raw.status ?? raw.Status ?? raw.CompletionStatus ?? (hoursPlayed > 0 ? 'playing' : 'wishlist');
  const status = mapExternalStatus(
    typeof statusRaw === 'object' && statusRaw && 'Name' in statusRaw
      ? (statusRaw as { Name: unknown }).Name
      : statusRaw
  );

  const rating = parseRating(raw.rating ?? raw.Rating ?? raw.UserScore ?? raw.score);
  const favRaw = raw.isFavorite ?? raw.Favorite ?? raw.favorite;
  const isFavorite =
    favRaw === true || favRaw === 'true' || favRaw === '1' || favRaw === 'yes';

  let coverUrl: string | null = null;
  const rawCover = extractStringField(raw, ['coverUrl', 'CoverUrl', 'art_cover', 'cover', 'CoverImage']);
  if (rawCover && isSafeCoverUrl(rawCover)) {
    coverUrl = rawCover;
  } else {
    const appIdCandidate = Number(raw.appId ?? raw.appid ?? raw.steamAppId ?? raw.GameId);
    if (
      Number.isInteger(appIdCandidate) &&
      appIdCandidate > 0 &&
      (normalizeText(platformRaw).includes('steam') || raw.appid !== undefined || raw.steamAppId !== undefined)
    ) {
      coverUrl = buildSteamLibraryCoverUrl(appIdCandidate);
    }
  }

  const summary = extractStringField(raw, ['summary', 'Summary', 'Description', 'description'])
    .replace(/<[^>]*>/g, '')
    .slice(0, 260);
  const notes = extractStringField(raw, ['notes', 'Notes']).slice(0, 2000);

  const rawAchievements =
    raw.achievements ?? raw.Achievements ?? raw.trophies ?? raw.Trophies;
  const inferredAchievementSource =
    inferAchievementSource(
      raw.achievementSource ??
        platformRaw ??
        (format === 'playnite-json' ? 'playnite' : null)
    ) ?? null;

  const rawMedia = extractStringField(raw, ['mediaType', 'MediaType', 'type']).toLowerCase();
  const mediaType = rawMedia === 'anime' ? ('anime' as const) : ('game' as const);
  const episodesWatched = parseHours(raw.episodesWatched ?? raw.EpisodesWatched ?? 0, false);
  const totalEpNum = Number(raw.totalEpisodes ?? raw.TotalEpisodes ?? '');
  const totalEpisodes =
    Number.isFinite(totalEpNum) && totalEpNum > 0 ? Math.round(totalEpNum) : null;
  const externalId = extractStringField(raw, ['externalId', 'malId']) || null;

  return {
    title: title.slice(0, 120),
    developer: developer.slice(0, 100),
    platform,
    genre,
    releaseYear,
    status,
    rating,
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
  fileName = ''
): ParsedImportResult {
  const trimmed = content.trim();
  if (!trimmed) {
    throw new Error('O arquivo está vazio.');
  }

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
      if (sample && ('CompletionStatus' in sample || 'Playtime' in sample || 'Source' in sample)) {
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
        formatLabel = 'Lista de jogos (JSON)';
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
          'Estrutura JSON não reconhecida. Envie um backup REPLAY, Playnite, Heroic/Epic ou lista de jogos.'
        );
      }
    }

    const games: GameFormInput[] = [];
    let skippedCount = 0;

    for (const item of rawList.slice(0, 300)) {
      if (!item || typeof item !== 'object') {
        skippedCount += 1;
        continue;
      }
      const mapped = normalizeRecordToGameInput(
        item as Record<string, unknown>,
        format
      );
      if (mapped) {
        games.push(mapped);
      } else {
        skippedCount += 1;
      }
    }

    if (games.length === 0) {
      throw new Error('Nenhum jogo válido encontrado neste arquivo JSON.');
    }

    return { format, formatLabel, games, skippedCount };
  }

  // CSV path (supports REPLAY CSV, Playnite CSV, or generic spreadsheet)
  const records = parseCsvText(trimmed);
  if (records.length === 0) {
    throw new Error(
      'Nenhum registro encontrado no CSV. Inclua cabeçalho com colunas como Title ou Name.'
    );
  }

  const games: GameFormInput[] = [];
  let skippedCount = 0;
  for (const rec of records.slice(0, 300)) {
    const mapped = normalizeRecordToGameInput(rec, 'csv');
    if (mapped) {
      games.push(mapped);
    } else {
      skippedCount += 1;
    }
  }

  if (games.length === 0) {
    throw new Error('Nenhum jogo válido encontrado nas linhas do CSV.');
  }

  return {
    format: 'csv',
    formatLabel: 'Planilha / Playnite (CSV)',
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
  const existingByTitle = new Map<string, GameItem>();
  for (const item of existing) {
    existingByTitle.set(normalizeText(item.title), item);
  }

  const seenIncoming = new Set<string>();
  const fresh: GameFormInput[] = [];
  const duplicates: Array<{ incoming: GameFormInput; existing: GameItem }> = [];

  for (const candidate of incoming) {
    const key = normalizeText(candidate.title);
    if (!key || seenIncoming.has(key)) continue;
    seenIncoming.add(key);

    const match = existingByTitle.get(key);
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
  preferredFormat: InlineEditorFormat = 'auto'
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
    resolvedFormat === 'json' ? 'editor-input.json' : 'editor-input.csv'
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


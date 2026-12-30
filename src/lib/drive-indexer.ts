import type { GoogleDriveItem, LinkedDriveSource } from './google-drive.ts';
import type { StorageLike } from './player-prefs.ts';

export interface IndexedDriveFolder {
  id: string;
  name: string;
  normalizedName: string;
  tokens: string[];
  seasonNumber?: number | null;
  partNumber?: number | null;
  formatKind?: AnimeFormatKind;
}

export type AnimeFormatKind = 'series' | 'movie' | 'ova' | 'special';

export interface DriveIndexSnapshot {
  rootFolderId: string;
  rootFolderName: string;
  indexedAt: string;
  folders: IndexedDriveFolder[];
}

export interface DriveAnimeMatchResult {
  source: LinkedDriveSource;
  score: number;
  matchKind: 'linked' | 'exact' | 'alias' | 'fuzzy';
  matchedTitle: string;
}

export interface ResolvedLibraryDriveMatch {
  animeDriveKey: string;
  folderId: string;
  folderName: string;
  score: number;
  matchKind: DriveAnimeMatchResult['matchKind'];
  isExplicitlyLinked: boolean;
}

const INDEX_STORAGE_PREFIX = 'replay:drive-index:v1:';
const DRIVE_LINK_PREFIX = 'replay:anime-drive:';

/**
 * High-precision cutoff for automatic Google Drive folder matching.
 * Prefers clean non-matches (user can manually link in 1 click) over false positives
 * on large 500+ anime MAL libraries.
 */
export const MIN_AUTO_MATCH_SCORE = 0.8;

const MATCH_STOPWORDS = new Set([
  'no',
  'wa',
  'wo',
  'ga',
  'ni',
  'de',
  'to',
  'ka',
  'na',
  'the',
  'of',
  'in',
  'and',
  'or',
  'a',
  'an',
  'season',
  'part',
  'cour',
  'ova',
  'ona',
  'oad',
  'tv',
  'movie',
  'film',
  'gekijouban',
  'special',
  'specials',
]);

/**
 * Generic single tokens that appear across dozens of unrelated anime titles and
 * must never trigger a fuzzy/containment match on their own.
 */
const GENERIC_SINGLE_TOKENS = new Set([
  'anime',
  'animes',
  'isekai',
  'tensei',
  'sekai',
  'monogatari',
  'gakuen',
  'mahou',
  'shoujo',
  'shounen',
  'maou',
  'yuusha',
  'kishi',
  'saikyou',
  'kawaii',
  'kanojo',
  'senpai',
  'sensei',
  'dragon',
  'sword',
  'magic',
  'hero',
  'world',
  'story',
  'love',
  'life',
  'zero',
  'dark',
  'blue',
  'star',
  'king',
  'girl',
  'girls',
  'days',
  'gate',
  'over',
  'solo',
  'fate',
  'amnesia',
  'darling',
  'family',
  'slime',
  'memory',
  'chronicle',
  'dungeon',
  'guild',
  'knight',
  'princess',
  'school',
  'summer',
  'winter',
  'angel',
  'demon',
  'blood',
  'black',
  'white',
  'golden',
  'silver',
  'crimson',
  'phantom',
  'reincarnation',
]);

/**
 * Non-anime utility folders commonly placed alongside anime folders inside a Drive root.
 */
const IGNORED_UTILITY_FOLDER_NAMES = new Set([
  'new folder',
  'nova pasta',
  'untitled folder',
  'pasta sem titulo',
  'downloads',
  'download',
  'temp',
  'tmp',
  'legendas',
  'legenda',
  'subtitles',
  'subtitle',
  'subs',
  'sub',
  'extras',
  'extra',
  'bonus',
  'openings',
  'endings',
  'op ed',
  'ost',
  'osts',
  'soundtrack',
  'soundtracks',
  'music',
  'musicas',
  'wallpapers',
  'wallpaper',
  'backup',
  'backups',
  'filmes',
  'movies',
  'ovas',
  'specials',
  'especiais',
  'animes',
  'anime',
  'series',
  'assistidos',
  'watched',
  'completed',
  'completos',
  'em andamento',
  'watching',
  'misc',
  'outros',
  'others',
  'lixo',
  'trash',
]);

/**
 * Curated high-frequency Romaji <-> English alias groups so common anime folders
 * in `Animes/` match immediately even before opening an anime's detail page.
 */
const COMMON_ANIME_ALIAS_GROUPS: readonly (readonly string[])[] = [
  ['sono bisque doll wa koi wo suru', 'my dress up darling', 'bisque doll'],
  ['shigatsu wa kimi no uso', 'your lie in april'],
  ['shingeki no kyojin', 'attack on titan', 'aot', 'snk'],
  ['sousou no frieren', 'frieren beyond journeys end', 'frieren'],
  ['kimetsu no yaiba', 'demon slayer'],
  ['boku no hero academia', 'my hero academia', 'mha'],
  ['kaguya sama wa kokurasetai', 'kaguya sama love is war', 'love is war'],
  ['tensei shitara slime datta ken', 'that time i got reincarnated as a slime', 'tensura'],
  ['mushoku tensei', 'mushoku tensei isekai ittara honki dasu', 'jobless reincarnation'],
  ['oshi no ko'],
  ['jujutsu kaisen', 'jjk'],
  ['kusuriya no hitorigoto', 'the apothecary diaries', 'apothecary diaries'],
  ['tasogare otome x amnesia', 'dusk maiden of amnesia'],
  ['yuukoku no moriarty', 'moriarty the patriot'],
  ['saenai heroine no sodatekata', 'saekano', 'how to raise a boring girlfriend'],
  ['seishun buta yarou wa bunny girl senpai no yume wo minai', 'rascal does not dream of bunny girl senpai', 'bunny girl senpai'],
  ['yahari ore no seishun love comedy wa machigatteiru', 'oregairu', 'my teen romantic comedy snafu'],
  ['fullmetal alchemist brotherhood', 'hagane no renkinjutsushi', 'fmab'],
  ['steins gate', 'steinsgate'],
  ['violet evergarden', 'vaioretto evagaden'],
  ['bocchi the rock', 'bocchi za rokku'],
  ['chainsaw man', 'chenso man'],
  ['spy x family', 'spy family'],
  ['re zero kara hajimeru isekai seikatsu', 're zero', 'rezero'],
  ['kono subarashii sekai ni shukufuku wo', 'konosuba'],
  ['tsuihou sareta tensei juukishi wa game chishiki de musou suru', 'tsuihou sareta tensei juukishi', 'the exiled heavy knight knows how to game the system', 'juukishi'],
  ['sangatsu no lion', '3 gatsu no lion', 'march comes in like a lion'],
  ['ore dake level up na ken', 'solo leveling'],
  ['vinland saga'],
  ['dungeon meshi', 'delicious in dungeon'],
  ['tengoku daimakyou', 'heavenly delusion'],
  ['shingeki no kyojin the final season', 'attack on titan the final season'],
];

function getStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function isUtilityDriveFolder(folderName: string): boolean {
  const normalized = folderName
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (!normalized || normalized.length <= 1) return true;
  if (/^\d{4}$/.test(normalized)) return true; // Year grouping folders like "2024"
  return IGNORED_UTILITY_FOLDER_NAMES.has(normalized);
}

/**
 * Distinguishes main TV series from Movies, OVAs, and Specials/Mini-anime/Recaps
 * so a TV folder never falsely matches spin-off movies, OVAs, or chibi shorts.
 */
export function extractAnimeFormatKind(raw: string): AnimeFormatKind {
  const cleaned = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  if (/\b(gekijouban|the movie|movie|film)\b/.test(cleaned)) {
    return 'movie';
  }
  if (/\b(ova|oad)\b/.test(cleaned)) {
    return 'ova';
  }
  if (
    /\b(special|specials|recap|picture drama|prologue|mini anime|chibi|petit|break time|short|shorts|episode 0|ep\.?\s*0|ncop|nced)\b/.test(
      cleaned
    )
  ) {
    return 'special';
  }
  return 'series';
}

/**
 * Extracts explicit season number from an anime title or Drive folder name
 * (e.g., "Season 2", "2nd Season", "S02", "S2", "Final Season", trailing Roman "II"/"III").
 */
export function extractSeasonNumber(raw: string): number | null {
  const cleaned = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\[[^\]]*]/g, ' ')
    .replace(/\([^)]*\)/g, ' ');

  if (/\bfinal\s+season\b/i.test(cleaned)) {
    return 99;
  }

  const explicit =
    cleaned.match(/\b(?:season|temporada|temp\.?|s)\s*0*(\d{1,2})\b/i) ??
    cleaned.match(/\b(\d{1,2})(?:nd|rd|th)\s+season\b/i);
  if (explicit) {
    const n = Number(explicit[1]);
    if (Number.isInteger(n) && n >= 1 && n <= 20) return n;
  }

  // Trailing Roman numerals for sequels (e.g., "Kaguya-sama II", "Overlord III")
  const romanMatch = cleaned.trim().match(/\s+(ii|iii|iv|v)$/i);
  if (romanMatch) {
    const map: Record<string, number> = { ii: 2, iii: 3, iv: 4, v: 5 };
    return map[romanMatch[1].toLowerCase()] ?? null;
  }

  // Trailing Arabic sequel numeral like "Gintama 2" or "Log Horizon 2" (ignore years & 100/86/0)
  const trailingNum = cleaned.trim().match(/\s+([2-9])$/);
  if (trailingNum && !/\b(?:part|cour|vol|volume|ep|episode)\s*[2-9]$/i.test(cleaned.trim())) {
    const n = Number(trailingNum[1]);
    if (Number.isInteger(n) && n >= 2 && n <= 9) return n;
  }

  return null;
}

/**
 * Extracts explicit Part / Cour number (e.g., "Part 2", "2nd Cour") separately from Season.
 */
export function extractPartNumber(raw: string): number | null {
  const cleaned = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\[[^\]]*]/g, ' ')
    .replace(/\([^)]*\)/g, ' ');

  const match =
    cleaned.match(/\b(?:part|cour)\s*0*(\d{1,2})\b/i) ??
    cleaned.match(/\b(\d{1,2})(?:nd|rd|th)\s+cour\b/i);
  if (match) {
    const n = Number(match[1]);
    if (Number.isInteger(n) && n >= 1 && n <= 10) return n;
  }
  return null;
}

export function normalizeAnimeMatchKey(raw: string): string {
  return raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\[[^\]]*]/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(
      /\b(1080p|720p|480p|2160p|4k|uhd|bd|bdrip|bluray|webrip|web-?dl|dual\s*audio|multi\s*audio|legendado|dublado|completo|complete|remux|10bit|x264|x265|hevc|av1|flac|aac)\b/gi,
      ' '
    )
    .replace(/\bfinal\s+season\b/gi, ' ')
    .replace(/\b(?:season|temporada|temp\.?)\s*0*\d{1,2}\b/gi, ' ')
    .replace(/\b\d{1,2}(?:nd|rd|th)\s+season\b/gi, ' ')
    .replace(/\b(?:part|cour)\s*0*\d{1,2}\b/gi, ' ')
    .replace(/\b\d{1,2}(?:nd|rd|th)\s+cour\b/gi, ' ')
    .replace(/\bs0*\d{1,2}\b/gi, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function tokenizeMatchKey(normalized: string): string[] {
  const all = normalized.split(/\s+/).filter((tok) => tok.length >= 2);
  const meaningful = all.filter((tok) => !MATCH_STOPWORDS.has(tok));
  return meaningful.length > 0 ? meaningful : all;
}

/**
 * Character bigram Sorensen-Dice coefficient (0..1) resilient to Japanese romanization
 * differences (e.g. "kyoujin" vs "kyojin", "juukishi" vs "jukishi", "sousou" vs "soso").
 */
export function computeDiceSimilarity(a: string, b: string): number {
  const left = a.replace(/\s+/g, '');
  const right = b.replace(/\s+/g, '');
  if (!left || !right) return 0;
  if (left === right) return 1;
  if (left.length < 2 || right.length < 2) return 0;

  const leftBigrams = new Map<string, number>();
  for (let i = 0; i < left.length - 1; i += 1) {
    const bg = left.slice(i, i + 2);
    leftBigrams.set(bg, (leftBigrams.get(bg) ?? 0) + 1);
  }

  let intersection = 0;
  for (let i = 0; i < right.length - 1; i += 1) {
    const bg = right.slice(i, i + 2);
    const count = leftBigrams.get(bg) ?? 0;
    if (count > 0) {
      leftBigrams.set(bg, count - 1);
      intersection += 1;
    }
  }

  return (2 * intersection) / (left.length - 1 + (right.length - 1));
}

/**
 * Safe alias expansion: matches ONLY exact alias equality (never loose substring
 * `alias.includes(candidate)` which caused short titles like "Amnesia" or "Slime"
 * to expand into unrelated long aliases).
 */
function expandBuiltInAliases(normalizedCandidate: string): string[] {
  const expanded: string[] = [];
  for (const group of COMMON_ANIME_ALIAS_GROUPS) {
    if (group.some((alias) => normalizedCandidate === alias)) {
      for (const alias of group) {
        if (alias !== normalizedCandidate) expanded.push(alias);
      }
    }
  }
  return expanded;
}

export function buildDriveIndexSnapshot(
  rootFolderId: string,
  rootFolderName: string,
  items: readonly GoogleDriveItem[]
): DriveIndexSnapshot {
  const folders: IndexedDriveFolder[] = items
    .filter((item) => item.isFolder && !isUtilityDriveFolder(item.name))
    .map((folder) => {
      const normalizedName = normalizeAnimeMatchKey(folder.name);
      return {
        id: folder.id,
        name: folder.name,
        normalizedName,
        tokens: tokenizeMatchKey(normalizedName),
        seasonNumber: extractSeasonNumber(folder.name),
        partNumber: extractPartNumber(folder.name),
        formatKind: extractAnimeFormatKind(folder.name),
      };
    })
    .filter((folder) => folder.normalizedName.length >= 2);

  return {
    rootFolderId,
    rootFolderName,
    indexedAt: new Date().toISOString(),
    folders,
  };
}

export function loadDriveIndexSnapshot(
  profileId = 'profile-default',
  storage?: StorageLike | null
): DriveIndexSnapshot | null {
  const store = getStorage(storage);
  if (!store) return null;
  try {
    const raw = store.getItem(`${INDEX_STORAGE_PREFIX}${profileId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DriveIndexSnapshot;
    if (
      !parsed ||
      typeof parsed.rootFolderId !== 'string' ||
      !Array.isArray(parsed.folders)
    ) {
      return null;
    }
    // Hydrate normalizedName/tokens/seasonNumber/partNumber/formatKind & filter utility folders
    const folders: IndexedDriveFolder[] = parsed.folders
      .filter((folder) => folder && typeof folder.name === 'string' && !isUtilityDriveFolder(folder.name))
      .map((folder) => {
        const normalizedName = normalizeAnimeMatchKey(folder.name);
        return {
          ...folder,
          normalizedName,
          tokens: tokenizeMatchKey(normalizedName),
          seasonNumber: extractSeasonNumber(folder.name),
          partNumber: extractPartNumber(folder.name),
          formatKind: extractAnimeFormatKind(folder.name),
        };
      })
      .filter((folder) => folder.normalizedName.length >= 2);
    return { ...parsed, folders };
  } catch {
    return null;
  }
}

export function saveDriveIndexSnapshot(
  snapshot: DriveIndexSnapshot | null,
  profileId = 'profile-default',
  storage?: StorageLike | null
): void {
  const store = getStorage(storage);
  if (!store) return;
  const key = `${INDEX_STORAGE_PREFIX}${profileId}`;
  try {
    if (!snapshot) {
      if (typeof store.removeItem === 'function') {
        store.removeItem(key);
      } else {
        store.setItem(key, '');
      }
      return;
    }
    store.setItem(key, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors
  }
}

export interface ScoreMatchResult {
  score: number;
  kind: 'exact' | 'alias' | 'fuzzy';
}

function isWholeWordPhraseContained(shorter: string, longer: string): boolean {
  if (!shorter || !longer || shorter.length > longer.length) return false;
  const paddedLonger = ` ${longer} `;
  return paddedLonger.includes(` ${shorter} `);
}

/**
 * Computes high-precision lexical + alias similarity (0..1) between an anime title
 * (plus optional alternative titles / English aliases) and a Google Drive folder entry.
 */
export function scoreAnimeFolderMatch(
  animeTitle: string,
  folder: IndexedDriveFolder,
  alternateTitles: readonly string[] = []
): ScoreMatchResult {
  if (isUtilityDriveFolder(folder.name)) return { score: 0, kind: 'fuzzy' };

  const folderNorm = folder.normalizedName || normalizeAnimeMatchKey(folder.name);
  if (!folderNorm || folderNorm.length < 2) return { score: 0, kind: 'fuzzy' };

  const folderTokens =
    folder.tokens.length > 0 ? folder.tokens : tokenizeMatchKey(folderNorm);
  const folderSeason =
    folder.seasonNumber !== undefined
      ? folder.seasonNumber
      : extractSeasonNumber(folder.name);
  const folderPart =
    folder.partNumber !== undefined
      ? folder.partNumber
      : extractPartNumber(folder.name);
  const folderFormat =
    folder.formatKind ?? extractAnimeFormatKind(folder.name);

  const primarySeason = extractSeasonNumber(animeTitle);
  const primaryPart = extractPartNumber(animeTitle);
  const primaryFormat = extractAnimeFormatKind(animeTitle);

  // Format mismatch guard: TV series must never auto-match a Movie/OVA/Special (or vice versa)
  if (primaryFormat !== folderFormat) {
    return { score: 0, kind: 'fuzzy' };
  }

  // Season & Part mismatch guard: prevent Season 1 / Season 2 / Part 2 / Final Season cross-pollution
  let seasonMultiplier = 1;
  if (folderSeason !== null && primarySeason !== null) {
    if (folderSeason !== primarySeason) {
      return { score: 0, kind: 'fuzzy' };
    }
    seasonMultiplier = 1.02;
  } else if (
    (folderSeason !== null && folderSeason >= 2 && primarySeason === null) ||
    (primarySeason !== null && primarySeason >= 2 && folderSeason === null)
  ) {
    return { score: 0, kind: 'fuzzy' };
  }

  if (folderPart !== null && primaryPart !== null) {
    if (folderPart !== primaryPart) {
      return { score: 0, kind: 'fuzzy' };
    }
  } else if (
    (folderPart !== null && folderPart >= 2 && primaryPart === null) ||
    (primaryPart !== null && primaryPart >= 2 && folderPart === null)
  ) {
    return { score: 0, kind: 'fuzzy' };
  }

  const candidatePairs: Array<{ norm: string; isAlias: boolean }> = [];
  const seen = new Set<string>();
  const pushCandidate = (raw: string, isAlias: boolean) => {
    const norm = normalizeAnimeMatchKey(raw);
    if (!norm || seen.has(norm)) return;
    seen.add(norm);
    candidatePairs.push({ norm, isAlias });
  };

  pushCandidate(animeTitle, false);
  for (const alt of alternateTitles) {
    pushCandidate(alt, true);
  }
  for (const existing of [...candidatePairs]) {
    for (const builtIn of expandBuiltInAliases(existing.norm)) {
      pushCandidate(builtIn, true);
    }
  }

  // Also expand aliases of the folder name when folder is a known exact alias (e.g. "Frieren" -> "Sousou no Frieren")
  const folderAliasSet = new Set<string>([folderNorm, ...expandBuiltInAliases(folderNorm)]);

  let bestScore = 0;
  let bestKind: 'exact' | 'alias' | 'fuzzy' = 'fuzzy';

  for (const { norm, isAlias } of candidatePairs) {
    // 1. Exact normalized match (direct or via curated alias group)
    if (norm === folderNorm) {
      const exactScore = Math.min(1, (isAlias ? 0.96 : 0.99) * seasonMultiplier);
      if (exactScore > bestScore) {
        bestScore = exactScore;
        bestKind = isAlias ? 'alias' : 'exact';
      }
      continue;
    }

    if (folderAliasSet.has(norm)) {
      const aliasScore = Math.min(1, 0.95 * seasonMultiplier);
      if (aliasScore > bestScore) {
        bestScore = aliasScore;
        bestKind = 'alias';
      }
      continue;
    }

    const titleTokens = tokenizeMatchKey(norm);
    if (titleTokens.length === 0 || folderTokens.length === 0) continue;

    const titleTokenSet = new Set(titleTokens);
    const folderTokenSet = new Set(folderTokens);
    const lenRatio =
      Math.min(norm.length, folderNorm.length) /
      Math.max(norm.length, folderNorm.length);

    // 2. Strict whole-word phrase containment (requires high length ratio + multi-token or distinctive long token)
    let containmentScore = 0;
    const shorter = norm.length <= folderNorm.length ? norm : folderNorm;
    const longer = norm.length <= folderNorm.length ? folderNorm : norm;
    const shorterTokens = norm.length <= folderNorm.length ? titleTokens : folderTokens;
    const isSingleGeneric =
      shorterTokens.length === 1 &&
      (shorterTokens[0].length < 7 || GENERIC_SINGLE_TOKENS.has(shorterTokens[0]));

    if (
      !isSingleGeneric &&
      lenRatio >= 0.68 &&
      isWholeWordPhraseContained(shorter, longer)
    ) {
      containmentScore = 0.72 + lenRatio * 0.22;
    }

    // 3. Strict dual-sided token overlap (prevents 2 common Japanese tokens from matching unrelated light novels)
    let tokenScore = 0;
    {
      let matchedSum = 0;
      let nonGenericMatched = 0;
      const usedTitleTokens = new Set<string>();

      for (const ft of folderTokens) {
        if (titleTokenSet.has(ft) && !usedTitleTokens.has(ft)) {
          usedTitleTokens.add(ft);
          matchedSum += 1;
          if (!GENERIC_SINGLE_TOKENS.has(ft)) nonGenericMatched += 1;
        } else if (ft.length >= 5) {
          let bestTokDice = 0;
          let bestTok = '';
          for (const tt of titleTokens) {
            if (tt.length < 5 || usedTitleTokens.has(tt)) continue;
            const d = computeDiceSimilarity(ft, tt);
            if (d > bestTokDice) {
              bestTokDice = d;
              bestTok = tt;
            }
          }
          if (bestTok && bestTokDice >= 0.8) {
            usedTitleTokens.add(bestTok);
            matchedSum += bestTokDice;
            if (!GENERIC_SINGLE_TOKENS.has(ft) && !GENERIC_SINGLE_TOKENS.has(bestTok)) {
              nonGenericMatched += 1;
            }
          }
        }
      }

      const unionSize = titleTokenSet.size + folderTokenSet.size - matchedSum;
      const jaccard = unionSize > 0 ? matchedSum / unionSize : 0;
      const maxCount = Math.max(titleTokens.length, folderTokens.length);
      const fullCoverage = maxCount > 0 ? matchedSum / maxCount : 0;

      // Require strong bilateral Jaccard + at least 1 distinctive (non-generic) token matched
      if (
        nonGenericMatched >= 1 &&
        jaccard >= 0.72 &&
        fullCoverage >= 0.72 &&
        lenRatio >= 0.65
      ) {
        tokenScore = Math.min(0.93, jaccard * 0.62 + fullCoverage * 0.34);
      }
    }

    // 4. Whole-string character bigram Dice similarity (catches romanization diffs like "kyojin" vs "kyoujin")
    const rawDice = computeDiceSimilarity(norm, folderNorm);
    const diceScore =
      rawDice >= 0.82 && lenRatio >= 0.74 && norm.length >= 6 && folderNorm.length >= 6
        ? rawDice * 0.94
        : 0;

    const rawBest = Math.max(containmentScore, tokenScore, diceScore);
    const adjusted = Math.min(1, rawBest * seasonMultiplier);

    if (adjusted > bestScore) {
      bestScore = adjusted;
      bestKind = isAlias ? 'alias' : 'fuzzy';
    }
  }

  return { score: bestScore, kind: bestKind };
}

/**
 * Matches a single library anime title (plus optional cached English/Romaji alternative titles)
 * against indexed Drive root subfolders using strict season/format-aware lexical & alias similarity.
 */
export function matchAnimeToIndexedDriveFolderDetailed(
  animeTitle: string,
  snapshot: DriveIndexSnapshot | null,
  alternateTitles: readonly string[] = []
): DriveAnimeMatchResult | null {
  if (!snapshot || snapshot.folders.length === 0) return null;
  if (!animeTitle.trim()) return null;

  let bestFolder: IndexedDriveFolder | null = null;
  let bestScore = 0;
  let bestKind: 'exact' | 'alias' | 'fuzzy' = 'fuzzy';

  for (const folder of snapshot.folders) {
    const result = scoreAnimeFolderMatch(animeTitle, folder, alternateTitles);
    if (result.score > bestScore) {
      bestScore = result.score;
      bestFolder = folder;
      bestKind = result.kind;
    }
  }

  if (bestFolder && bestScore >= MIN_AUTO_MATCH_SCORE) {
    return {
      source: {
        id: bestFolder.id,
        name: bestFolder.name,
        kind: 'folder',
        mimeType: 'application/vnd.google-apps.folder',
        linkedAt: snapshot.indexedAt,
      },
      score: Math.round(bestScore * 100) / 100,
      matchKind: bestKind,
      matchedTitle: bestFolder.name,
    };
  }

  return null;
}

export function matchAnimeToIndexedDriveFolder(
  animeTitle: string,
  snapshot: DriveIndexSnapshot | null,
  alternateTitles: readonly string[] = []
): LinkedDriveSource | null {
  return (
    matchAnimeToIndexedDriveFolderDetailed(animeTitle, snapshot, alternateTitles)
      ?.source ?? null
  );
}

const MATCH_KIND_RANK: Record<'exact' | 'alias' | 'fuzzy', number> = {
  exact: 3,
  alias: 2,
  fuzzy: 1,
};

function extractMalIdLocal(externalId?: string | null): string | null {
  if (!externalId) return null;
  const match = externalId.match(/^mal:(\d+)$/i);
  return match ? match[1] : null;
}

/**
 * Global 1-to-1 Google Drive folder assignment across the entire anime library.
 * - Explicit manual links always take priority.
 * - Each indexed Drive folder can auto-match AT MOST ONE anime (the highest-confidence match),
 *   preventing a single Drive folder from fanning out to 5–15 sequels/movies/spin-offs.
 */
export function resolveDriveMatchesForLibrary<
  T extends { id: number; title: string; externalId?: string | null }
>(
  animeItems: readonly T[],
  snapshot: DriveIndexSnapshot | null,
  explicitLinks: ReadonlyMap<string, LinkedDriveSource> = new Map(),
  alternateTitlesByMalId: Readonly<Record<string, readonly string[]>> = {}
): Map<number, ResolvedLibraryDriveMatch> {
  const matches = new Map<number, ResolvedLibraryDriveMatch>();
  const claimedFolderIds = new Set<string>();
  const assignedItemIds = new Set<number>();

  // Pass 1: Explicit user links always win and claim their folder
  for (const item of animeItems) {
    const malId = extractMalIdLocal(item.externalId);
    const animeDriveKey = malId ? `mal-${malId}` : `item-${item.id}`;
    const explicit = explicitLinks.get(animeDriveKey);
    if (explicit) {
      matches.set(item.id, {
        animeDriveKey,
        folderId: explicit.id,
        folderName: explicit.name,
        score: 1,
        matchKind: 'linked',
        isExplicitlyLinked: true,
      });
      claimedFolderIds.add(explicit.id);
      assignedItemIds.add(item.id);
    }
  }

  if (!snapshot || snapshot.folders.length === 0) {
    return matches;
  }

  // Pass 2: Collect all high-confidence candidate pairs and assign 1-to-1 globally
  interface CandidateEdge {
    itemId: number;
    animeDriveKey: string;
    folderId: string;
    folderName: string;
    score: number;
    kind: 'exact' | 'alias' | 'fuzzy';
    lengthDiff: number;
  }

  const edges: CandidateEdge[] = [];

  for (const item of animeItems) {
    if (assignedItemIds.has(item.id)) continue;
    const malId = extractMalIdLocal(item.externalId);
    const animeDriveKey = malId ? `mal-${malId}` : `item-${item.id}`;
    const altTitles = malId ? alternateTitlesByMalId[malId] ?? [] : [];
    const normTitleLen = normalizeAnimeMatchKey(item.title).length;

    for (const folder of snapshot.folders) {
      if (claimedFolderIds.has(folder.id)) continue;
      const scored = scoreAnimeFolderMatch(item.title, folder, altTitles);
      if (scored.score >= MIN_AUTO_MATCH_SCORE) {
        edges.push({
          itemId: item.id,
          animeDriveKey,
          folderId: folder.id,
          folderName: folder.name,
          score: scored.score,
          kind: scored.kind,
          lengthDiff: Math.abs(normTitleLen - folder.normalizedName.length),
        });
      }
    }
  }

  edges.sort((a, b) => {
    if (Math.abs(b.score - a.score) > 0.005) return b.score - a.score;
    const kindDiff = MATCH_KIND_RANK[b.kind] - MATCH_KIND_RANK[a.kind];
    if (kindDiff !== 0) return kindDiff;
    return a.lengthDiff - b.lengthDiff;
  });

  for (const edge of edges) {
    if (assignedItemIds.has(edge.itemId) || claimedFolderIds.has(edge.folderId)) {
      continue;
    }
    assignedItemIds.add(edge.itemId);
    claimedFolderIds.add(edge.folderId);
    matches.set(edge.itemId, {
      animeDriveKey: edge.animeDriveKey,
      folderId: edge.folderId,
      folderName: edge.folderName,
      score: Math.round(edge.score * 100) / 100,
      matchKind: edge.kind,
      isExplicitlyLinked: false,
    });
  }

  return matches;
}

/**
 * Reads all manually linked Drive anime keys (`replay:anime-drive:<key>`) from localStorage
 * so the "In Drive" filter includes both explicitly linked anime AND auto-matched folders.
 */
export function loadAllLinkedDriveSourcesMap(
  storage?: StorageLike | null
): Map<string, LinkedDriveSource> {
  const result = new Map<string, LinkedDriveSource>();
  const store = getStorage(storage);
  if (!store) return result;

  try {
    // Support both browser window.localStorage and iterable StorageLike adapters
    const keys: string[] = [];
    if (typeof store.length === 'number' && typeof store.key === 'function') {
      for (let i = 0; i < store.length; i += 1) {
        const key = store.key(i);
        if (key && key.startsWith(DRIVE_LINK_PREFIX)) {
          keys.push(key);
        }
      }
    }

    for (const fullKey of keys) {
      try {
        const raw = store.getItem(fullKey);
        if (!raw) continue;
        const parsed = JSON.parse(raw) as Partial<LinkedDriveSource>;
        if (
          parsed &&
          typeof parsed === 'object' &&
          typeof parsed.id === 'string' &&
          parsed.id.trim() &&
          typeof parsed.name === 'string' &&
          parsed.name.trim() &&
          (parsed.kind === 'folder' || parsed.kind === 'video')
        ) {
          const animeKey = fullKey.slice(DRIVE_LINK_PREFIX.length);
          if (!animeKey) continue;
          result.set(animeKey, {
            id: parsed.id,
            name: parsed.name,
            kind: parsed.kind,
            mimeType: typeof parsed.mimeType === 'string' ? parsed.mimeType : '',
            linkedAt:
              typeof parsed.linkedAt === 'string'
                ? parsed.linkedAt
                : new Date().toISOString(),
          });
        }
      } catch {
        // Isolate a single corrupted entry so valid linked folders still load
      }
    }
  } catch {
    // Ignore storage enumeration errors
  }
  return result;
}

export function isSubtitleFilename(name: string): boolean {
  return /\.(vtt|srt|ass|ssa)$/i.test(name.trim());
}

/**
 * Matches sidecar subtitle files in a Drive folder to a specific episode video
 * by exact filename stem or matching episode number.
 */
export function matchSidecarSubtitlesForEpisode(
  episode: { name: string; episodeNumber: number | null },
  subtitleFiles: readonly GoogleDriveItem[]
): GoogleDriveItem[] {
  if (subtitleFiles.length === 0) return [];
  const episodeStem = episode.name.replace(/\.[^.]+$/, '').trim().toLowerCase();

  const exactMatches: GoogleDriveItem[] = [];
  const episodeNumMatches: GoogleDriveItem[] = [];

  for (const sub of subtitleFiles) {
    const subStem = sub.name
      .replace(/\.[^.]+$/, '')
      .replace(/\.(pt-br|pt|por|en|eng|es|spa|ja|jpn)$/i, '')
      .trim()
      .toLowerCase();

    if (subStem === episodeStem || subStem.startsWith(episodeStem)) {
      exactMatches.push(sub);
    } else if (
      episode.episodeNumber !== null &&
      sub.episodeNumber !== null &&
      sub.episodeNumber === episode.episodeNumber
    ) {
      episodeNumMatches.push(sub);
    }
  }

  return exactMatches.length > 0 ? exactMatches : episodeNumMatches;
}

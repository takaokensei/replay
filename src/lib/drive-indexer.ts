import type { GoogleDriveItem, LinkedDriveSource } from './google-drive.ts';
import type { StorageLike } from './player-prefs.ts';

export interface IndexedDriveFolder {
  id: string;
  name: string;
  normalizedName: string;
  tokens: string[];
  seasonNumber?: number | null;
}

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

const INDEX_STORAGE_PREFIX = 'replay:drive-index:v1:';
const DRIVE_LINK_PREFIX = 'replay:anime-drive:';

const MATCH_STOPWORDS = new Set([
  'no',
  'wa',
  'wo',
  'ga',
  'ni',
  'de',
  'to',
  'the',
  'of',
  'in',
  'and',
  'or',
  'season',
  'part',
  'cour',
  'ova',
  'ona',
  'tv',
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
  ['mushoku tensei', 'jobless reincarnation'],
  ['oshi no ko', 'my star'],
  ['jujutsu kaisen', 'jjk'],
  ['kusuriya no hitorigoto', 'the apothecary diaries', 'apothecary diaries'],
  ['tasogare otome x amnesia', 'dusk maiden of amnesia'],
  ['yuukoku no moriarty', 'moriarty the patriot'],
  ['saenai heroine no sodatekata', 'saekano', 'how to raise a boring girlfriend'],
  ['seishun buta yarou', 'rascal does not dream of bunny girl senpai', 'bunny girl senpai'],
  ['yahari ore no seishun love comedy wa machigatteiru', 'oregairu', 'my teen romantic comedy snafu'],
  ['fullmetal alchemist brotherhood', 'hagane no renkinjutsushi', 'fmab'],
  ['steins gate', 'steinsgate'],
  ['violet evergarden', 'vaioretto evagaden'],
  ['bocchi the rock', 'bocchi za rokku'],
  ['chainsaw man', 'chenso man'],
  ['spy x family', 'spy family'],
  ['re zero kara hajimeru isekai seikatsu', 're zero', 'rezero'],
  ['kono subarashii sekai ni shukufuku wo', 'konosuba'],
  ['tsuihou sareta tensei juukishi', 'the exiled heavy knight knows how to game the system', 'juukishi'],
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

/**
 * Extracts explicit season number from an anime title or Drive folder name
 * (e.g., "Season 2", "2nd Season", "S02", "S2", "Part 2", trailing Roman "II"/"III").
 */
export function extractSeasonNumber(raw: string): number | null {
  const cleaned = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\[[^\]]*]/g, ' ')
    .replace(/\([^)]*\)/g, ' ');

  const explicit =
    cleaned.match(/\b(?:season|temporada|temp\.?|s)\s*0*(\d{1,2})\b/i) ??
    cleaned.match(/\b(\d{1,2})(?:nd|rd|th)\s+season\b/i) ??
    cleaned.match(/\b(?:part|cour)\s*0*(\d{1,2})\b/i);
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
      /\b(1080p|720p|480p|2160p|4k|uhd|bd|bdrip|bluray|webrip|web-?dl|dual\s*audio|legendado|dublado|completo|complete|remux|10bit|x264|x265|hevc|flac|aac)\b/gi,
      ' '
    )
    .replace(/\b(?:season|temporada|temp\.?)\s*0*\d{1,2}\b/gi, ' ')
    .replace(/\b\d{1,2}(?:nd|rd|th)\s+season\b/gi, ' ')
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

function expandBuiltInAliases(normalizedCandidate: string): string[] {
  const expanded: string[] = [];
  for (const group of COMMON_ANIME_ALIAS_GROUPS) {
    if (
      group.some(
        (alias) =>
          normalizedCandidate === alias ||
          (alias.length >= 6 &&
            (normalizedCandidate.includes(alias) || alias.includes(normalizedCandidate)))
      )
    ) {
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
    .filter((item) => item.isFolder)
    .map((folder) => {
      const normalizedName = normalizeAnimeMatchKey(folder.name);
      return {
        id: folder.id,
        name: folder.name,
        normalizedName,
        tokens: tokenizeMatchKey(normalizedName),
        seasonNumber: extractSeasonNumber(folder.name),
      };
    });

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
    // Hydrate normalizedName/tokens/seasonNumber for snapshots created by older versions
    const folders: IndexedDriveFolder[] = parsed.folders.map((folder) => {
      const normalizedName = normalizeAnimeMatchKey(folder.name);
      return {
        ...folder,
        normalizedName,
        tokens: tokenizeMatchKey(normalizedName),
        seasonNumber: extractSeasonNumber(folder.name),
      };
    });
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
      store.setItem(key, '');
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

/**
 * Computes lexical + semantic similarity (0..1) between an anime title (plus optional
 * alternative titles / English aliases) and a Google Drive folder entry.
 */
export function scoreAnimeFolderMatch(
  animeTitle: string,
  folder: IndexedDriveFolder,
  alternateTitles: readonly string[] = []
): ScoreMatchResult {
  const folderNorm = folder.normalizedName || normalizeAnimeMatchKey(folder.name);
  if (!folderNorm) return { score: 0, kind: 'fuzzy' };
  const folderTokens =
    folder.tokens.length > 0 ? folder.tokens : tokenizeMatchKey(folderNorm);
  const folderSeason =
    folder.seasonNumber !== undefined
      ? folder.seasonNumber
      : extractSeasonNumber(folder.name);

  const primaryNorm = normalizeAnimeMatchKey(animeTitle);
  const primarySeason = extractSeasonNumber(animeTitle);

  // Season mismatch guard: if one explicitly specifies Season 2+ and the other is Season 1 or different season, penalize strongly
  let seasonMultiplier = 1;
  if (folderSeason !== null && primarySeason !== null) {
    if (folderSeason !== primarySeason) {
      seasonMultiplier = 0.45;
    } else {
      seasonMultiplier = 1.06;
    }
  } else if (
    (folderSeason !== null && folderSeason >= 2 && primarySeason === null) ||
    (primarySeason !== null && primarySeason >= 2 && folderSeason === null)
  ) {
    // Avoid auto-linking Season 1 anime to a "Season 2" folder (or vice versa)
    seasonMultiplier = 0.52;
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

  let bestScore = 0;
  let bestKind: 'exact' | 'alias' | 'fuzzy' = 'fuzzy';

  for (const { norm, isAlias } of candidatePairs) {
    if (norm === folderNorm) {
      const exactScore = Math.min(1, 0.98 * seasonMultiplier);
      if (exactScore > bestScore) {
        bestScore = exactScore;
        bestKind = isAlias ? 'alias' : 'exact';
      }
      continue;
    }

    const titleTokens = tokenizeMatchKey(norm);
    const titleTokenSet = new Set(titleTokens);
    const folderTokenSet = new Set(folderTokens);

    // 1. Substring containment (e.g. folder "Frieren" inside "Sousou no Frieren")
    let containmentScore = 0;
    if (
      folderNorm.length >= 4 &&
      norm.length >= 4 &&
      (norm.includes(folderNorm) || folderNorm.includes(norm))
    ) {
      const lenRatio =
        Math.min(norm.length, folderNorm.length) /
        Math.max(norm.length, folderNorm.length);
      containmentScore = 0.64 + lenRatio * 0.3;
    }

    // 2. Fuzzy token coverage + Jaccard (handles partial romanization diffs inside multi-word titles)
    let tokenScore = 0;
    if (titleTokens.length > 0 && folderTokens.length > 0) {
      let matchedSum = 0;
      for (const ft of folderTokens) {
        if (titleTokenSet.has(ft)) {
          matchedSum += 1;
        } else if (ft.length >= 4) {
          let bestTokDice = 0;
          for (const tt of titleTokens) {
            if (tt.length < 4) continue;
            const d = computeDiceSimilarity(ft, tt);
            if (d > bestTokDice) bestTokDice = d;
          }
          if (bestTokDice >= 0.72) {
            matchedSum += bestTokDice;
          }
        }
      }

      const minCount = Math.min(titleTokens.length, folderTokens.length);
      const maxCount = Math.max(titleTokens.length, folderTokens.length);
      const coverage = minCount > 0 ? matchedSum / minCount : 0;
      const jaccard =
        titleTokenSet.size + folderTokenSet.size - matchedSum > 0
          ? matchedSum / (titleTokenSet.size + folderTokenSet.size - matchedSum)
          : 0;

      if (
        matchedSum >= 1.7 ||
        (matchedSum >= 0.9 && minCount === 1 && maxCount <= 2)
      ) {
        tokenScore = Math.min(0.95, jaccard * 0.55 + coverage * 0.4);
      }
    }

    // 3. Whole-string character bigram Dice similarity (catches typos / romanization variations)
    const rawDice = computeDiceSimilarity(norm, folderNorm);
    const diceScore = rawDice >= 0.68 ? rawDice * 0.92 : 0;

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
 * Matches a library anime title (plus optional cached English/Romaji alternative titles)
 * against indexed Drive root subfolders using season-aware lexical & Dice similarity.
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

  if (bestFolder && bestScore >= 0.56) {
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
    // Support both browser window.localStorage and mock StorageLike
    const keys: string[] = [];
    if (typeof window !== 'undefined' && store === window.localStorage) {
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (key && key.startsWith(DRIVE_LINK_PREFIX)) {
          keys.push(key);
        }
      }
    }
    for (const fullKey of keys) {
      const raw = store.getItem(fullKey);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as Partial<LinkedDriveSource>;
      if (
        typeof parsed?.id === 'string' &&
        parsed.id.trim() &&
        typeof parsed?.name === 'string' &&
        parsed.name.trim() &&
        (parsed.kind === 'folder' || parsed.kind === 'video')
      ) {
        const animeKey = fullKey.slice(DRIVE_LINK_PREFIX.length);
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
    }
  } catch {
    // Ignore storage read errors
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

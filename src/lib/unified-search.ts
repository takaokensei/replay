import {
  getItemMediaType,
  type GameItem,
  type MediaType,
} from './games-logic.ts';
import type { FavoriteCharacterItem } from './mal-favorites.ts';
import type { DriveIndexSnapshot, IndexedDriveFolder } from './drive-indexer.ts';

export interface UnifiedSearchTitleHit {
  kind: 'title';
  id: string;
  item: GameItem;
  mediaType: MediaType;
  score: number;
}

export interface UnifiedSearchCharacterHit {
  kind: 'character';
  id: string;
  character: FavoriteCharacterItem;
  score: number;
}

export interface UnifiedSearchDriveFolderHit {
  kind: 'drive_folder';
  id: string;
  folder: IndexedDriveFolder;
  matchedAnime: GameItem | null;
  score: number;
}

export type UnifiedSearchHit =
  | UnifiedSearchTitleHit
  | UnifiedSearchCharacterHit
  | UnifiedSearchDriveFolderHit;

export interface UnifiedSearchResults {
  titles: UnifiedSearchTitleHit[];
  characters: UnifiedSearchCharacterHit[];
  driveFolders: UnifiedSearchDriveFolderHit[];
  flat: UnifiedSearchHit[];
}

function normalizeSearchToken(raw: string): string {
  return raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function scoreFieldMatch(field: string, needle: string): number {
  const hay = normalizeSearchToken(field);
  if (!hay || !needle) return 0;
  if (hay === needle) return 100;
  if (hay.startsWith(needle)) return 85;
  const wordBoundaryIdx = hay.indexOf(` ${needle}`);
  if (wordBoundaryIdx >= 0) return 75;
  if (hay.includes(needle)) return 55;
  return 0;
}

/**
 * Pure, deterministic Spotlight-style search across:
 * 1. All library titles (both Games and Anime, prioritizing active media tab lightly on ties)
 * 2. Favorite characters saved to the active profile
 * 3. Indexed Google Drive folders (linked to their matched anime when available)
 */
export function buildUnifiedSearchResults(params: {
  query: string;
  allItems: readonly GameItem[];
  activeMediaType: MediaType;
  favoriteCharacters: readonly FavoriteCharacterItem[];
  driveIndexSnapshot: DriveIndexSnapshot | null;
  driveMatchesByItemId?: ReadonlyMap<
    number,
    { folderId: string; folderName: string }
  >;
  limits?: {
    titles?: number;
    characters?: number;
    driveFolders?: number;
  };
}): UnifiedSearchResults {
  const needle = normalizeSearchToken(params.query);
  if (needle.length < 2) {
    return { titles: [], characters: [], driveFolders: [], flat: [] };
  }

  const maxTitles = params.limits?.titles ?? 6;
  const maxCharacters = params.limits?.characters ?? 4;
  const maxDriveFolders = params.limits?.driveFolders ?? 4;

  // 1. Library Titles (cross-media: finds Games AND Anime regardless of active tab)
  const titleHits: UnifiedSearchTitleHit[] = [];
  for (const item of params.allItems) {
    const titleScore = scoreFieldMatch(item.title, needle);
    const devScore = scoreFieldMatch(item.developer, needle) * 0.72;
    const genreScore = scoreFieldMatch(item.genre, needle) * 0.55;
    const platformScore = scoreFieldMatch(item.platform, needle) * 0.5;
    const base = Math.max(titleScore, devScore, genreScore, platformScore);
    if (base <= 0) continue;

    const mediaType = getItemMediaType(item);
    const activeTabBoost = mediaType === params.activeMediaType ? 4 : 0;
    const favoriteBoost = item.isFavorite ? 2 : 0;

    titleHits.push({
      kind: 'title',
      id: `title-${item.id}`,
      item,
      mediaType,
      score: base + activeTabBoost + favoriteBoost,
    });
  }

  titleHits.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.item.title.localeCompare(b.item.title);
  });
  const topTitles = titleHits.slice(0, maxTitles);

  // 2. Favorite Characters
  const charHits: UnifiedSearchCharacterHit[] = [];
  for (const character of params.favoriteCharacters) {
    const nameScore = scoreFieldMatch(character.name, needle);
    const nativeScore = character.nativeName
      ? scoreFieldMatch(character.nativeName, needle) * 0.9
      : 0;
    const animeScore = character.animeTitle
      ? scoreFieldMatch(character.animeTitle, needle) * 0.65
      : 0;
    const best = Math.max(nameScore, nativeScore, animeScore);
    if (best <= 0) continue;

    charHits.push({
      kind: 'character',
      id: `char-${character.id}`,
      character,
      score: best,
    });
  }
  charHits.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.character.name.localeCompare(b.character.name);
  });
  const topCharacters = charHits.slice(0, maxCharacters);

  // 3. Indexed Google Drive Folders
  const folderIdToAnime = new Map<string, GameItem>();
  if (params.driveMatchesByItemId) {
    const itemsById = new Map<number, GameItem>(
      params.allItems.map((item) => [item.id, item])
    );
    for (const [itemId, match] of params.driveMatchesByItemId.entries()) {
      const anime = itemsById.get(itemId);
      if (anime && !folderIdToAnime.has(match.folderId)) {
        folderIdToAnime.set(match.folderId, anime);
      }
    }
  }

  const driveHits: UnifiedSearchDriveFolderHit[] = [];
  if (params.driveIndexSnapshot && params.driveIndexSnapshot.folders.length > 0) {
    for (const folder of params.driveIndexSnapshot.folders) {
      const rawScore = scoreFieldMatch(folder.name, needle);
      const normScore = scoreFieldMatch(folder.normalizedName, needle) * 0.95;
      const best = Math.max(rawScore, normScore);
      if (best <= 0) continue;

      driveHits.push({
        kind: 'drive_folder',
        id: `drive-${folder.id}`,
        folder,
        matchedAnime: folderIdToAnime.get(folder.id) ?? null,
        score: best,
      });
    }
  }
  driveHits.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.folder.name.localeCompare(b.folder.name);
  });
  const topDriveFolders = driveHits.slice(0, maxDriveFolders);

  const flat: UnifiedSearchHit[] = [
    ...topTitles,
    ...topCharacters,
    ...topDriveFolders,
  ];

  return {
    titles: topTitles,
    characters: topCharacters,
    driveFolders: topDriveFolders,
    flat,
  };
}

export interface SpotlightCommandItem {
  id: string;
  label: string;
  subtitle?: string;
  shortcut?: string;
  keywords: readonly string[];
  category: 'quick' | 'navigation' | 'appearance';
}

/**
 * Pure, diacritic-insensitive matcher for Spotlight quick actions.
 * Returns the full curated list when query is empty, or ranked matches otherwise.
 */
export function filterSpotlightCommands<T extends SpotlightCommandItem>(
  commands: readonly T[],
  query: string
): T[] {
  const needle = normalizeSearchToken(query);
  if (!needle) {
    return [...commands];
  }

  const scored: Array<{ command: T; score: number }> = [];
  for (const command of commands) {
    const labelScore = scoreFieldMatch(command.label, needle);
    const subtitleScore = command.subtitle
      ? scoreFieldMatch(command.subtitle, needle) * 0.72
      : 0;
    let keywordScore = 0;
    for (const kw of command.keywords) {
      keywordScore = Math.max(keywordScore, scoreFieldMatch(kw, needle) * 0.85);
    }

    const best = Math.max(labelScore, subtitleScore, keywordScore);
    if (best > 0) {
      scored.push({ command, score: best });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.command.label.localeCompare(b.command.label);
  });

  return scored.map((entry) => entry.command);
}

export const UNIFIED_SEARCH_LISTBOX_ID = 'replay-unified-search-listbox';

/**
 * Deterministic, DOM-safe option id for WAI-ARIA 1.2 combobox `aria-activedescendant`.
 */
export function getUnifiedSearchOptionId(hitId: string): string {
  const safe = hitId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `replay-unified-search-opt-${safe}`;
}

/**
 * Resolves the active option DOM id for `aria-activedescendant`, returning undefined
 * whenever the popover is closed or there are no hits (avoiding dangling IDREFs).
 */
export function resolveUnifiedSearchActiveDescendant(
  flatHits: readonly Pick<UnifiedSearchHit, 'id'>[],
  activeIndex: number,
  isOpen: boolean
): string | undefined {
  if (!isOpen || flatHits.length === 0) return undefined;
  const clamped = Math.min(Math.max(0, activeIndex), flatHits.length - 1);
  return getUnifiedSearchOptionId(flatHits[clamped].id);
}

export type UnifiedSearchNavKey = 'ArrowDown' | 'ArrowUp' | 'Home' | 'End';

/**
 * Pure keyboard navigation step for combobox options (wrapping on Arrow keys,
 * jumping to boundaries on Home/End).
 */
export function stepUnifiedSearchIndex(
  currentIndex: number,
  total: number,
  key: UnifiedSearchNavKey
): number {
  if (total <= 0) return 0;
  const clamped = Math.min(Math.max(0, currentIndex), total - 1);
  switch (key) {
    case 'ArrowDown':
      return (clamped + 1) % total;
    case 'ArrowUp':
      return (clamped - 1 + total) % total;
    case 'Home':
      return 0;
    case 'End':
      return total - 1;
  }
}

/**
 * Concise, polite screen-reader announcement for unified search results.
 */
export function formatUnifiedSearchLiveStatus(
  resultCount: number,
  query: string,
  isPt: boolean
): string {
  const trimmed = query.trim();
  if (trimmed.length < 2) return '';
  if (resultCount === 0) {
    return isPt
      ? `Nenhum resultado rápido para "${trimmed}".`
      : `No quick results for "${trimmed}".`;
  }
  if (isPt) {
    return resultCount === 1
      ? `1 resultado rápido disponível para "${trimmed}".`
      : `${resultCount} resultados rápidos disponíveis para "${trimmed}".`;
  }
  return resultCount === 1
    ? `1 quick result available for "${trimmed}".`
    : `${resultCount} quick results available for "${trimmed}".`;
}

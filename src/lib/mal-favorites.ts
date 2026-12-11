import { getItemMediaType, type GameItem } from './games-logic.ts';
import type { StorageLike } from './player-prefs.ts';

export const MAX_MAL_FAVORITE_ANIME = 10;
export const MAX_MAL_FAVORITE_CHARACTERS = 10;

export interface FavoriteCharacterItem {
  id: string;
  malId?: number | null;
  name: string;
  nativeName?: string | null;
  imageUrl: string | null;
  animeTitle?: string | null;
}

export interface MalFavoritesSyncPayload {
  anime: Array<{
    malId: number;
    title: string;
    imageUrl: string | null;
  }>;
  characters: Array<{
    malId: number;
    name: string;
    imageUrl: string | null;
  }>;
}

const CHAR_FAVS_PREFIX = 'replay:fav-characters:v1:';

function getStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadFavoriteCharacters(
  profileId = 'profile-default',
  storage?: StorageLike | null
): FavoriteCharacterItem[] {
  const store = getStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(`${CHAR_FAVS_PREFIX}${profileId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is FavoriteCharacterItem =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as FavoriteCharacterItem).id === 'string' &&
          typeof (item as FavoriteCharacterItem).name === 'string'
      )
      .slice(0, MAX_MAL_FAVORITE_CHARACTERS);
  } catch {
    return [];
  }
}

export function saveFavoriteCharacters(
  characters: FavoriteCharacterItem[],
  profileId = 'profile-default',
  storage?: StorageLike | null
): FavoriteCharacterItem[] {
  const capped = characters.slice(0, MAX_MAL_FAVORITE_CHARACTERS);
  const store = getStorage(storage);
  if (store) {
    try {
      store.setItem(`${CHAR_FAVS_PREFIX}${profileId}`, JSON.stringify(capped));
    } catch {
      // Ignore quota errors
    }
  }
  return capped;
}

function normalizeCharacterToken(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9fff]+/g, ' ')
    .trim();
}

export function buildCharacterNameVariants(name: string): Set<string> {
  const variants = new Set<string>();
  const trimmed = name.trim();
  if (!trimmed) return variants;

  const full = normalizeCharacterToken(trimmed);
  if (full) variants.add(full);

  if (trimmed.includes(',')) {
    const commaIdx = trimmed.indexOf(',');
    const left = normalizeCharacterToken(trimmed.slice(0, commaIdx));
    const right = normalizeCharacterToken(trimmed.slice(commaIdx + 1));
    if (left && right) {
      variants.add(`${left} ${right}`);
      variants.add(`${right} ${left}`);
    }
  } else {
    const words = full.split(/\s+/).filter(Boolean);
    if (words.length === 2) {
      variants.add(`${words[1]} ${words[0]}`);
    } else if (words.length >= 3) {
      // Handle e.g. "Monkey D. Luffy" <-> "Monkey D., Luffy" and "Luffy Monkey D."
      const last = words[words.length - 1];
      const rest = words.slice(0, -1).join(' ');
      variants.add(`${last} ${rest}`);
      const first = words[0];
      const tail = words.slice(1).join(' ');
      variants.add(`${tail} ${first}`);
    }
  }

  return variants;
}

function characterNamesMatch(a: string, b: string): boolean {
  const variantsA = buildCharacterNameVariants(a);
  if (variantsA.size === 0) return false;
  const variantsB = buildCharacterNameVariants(b);
  for (const token of variantsA) {
    if (variantsB.has(token)) return true;
  }
  return false;
}

function extractNumericCharacterId(id?: string | null): number | null {
  if (!id) return null;
  const match = String(id).match(/(\d+)$/);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function matchesFavoriteCharacter(
  item: FavoriteCharacterItem,
  candidate: { id?: string; malId?: number | null; name: string }
): boolean {
  if (candidate.id && item.id === candidate.id) return true;
  const itemMalId = item.malId ?? extractNumericCharacterId(item.id);
  const candMalId = candidate.malId ?? null;
  if (candMalId && itemMalId && candMalId === itemMalId) return true;
  return characterNamesMatch(item.name, candidate.name);
}

export function toggleFavoriteCharacter(
  current: readonly FavoriteCharacterItem[],
  candidate: FavoriteCharacterItem
): { next: FavoriteCharacterItem[]; added: boolean; limitReached: boolean } {
  const existingIdx = current.findIndex((item) =>
    matchesFavoriteCharacter(item, candidate)
  );
  if (existingIdx >= 0) {
    return {
      next: current.filter((_, idx) => idx !== existingIdx),
      added: false,
      limitReached: false,
    };
  }
  if (current.length >= MAX_MAL_FAVORITE_CHARACTERS) {
    return {
      next: [...current],
      added: false,
      limitReached: true,
    };
  }
  return {
    next: [...current, candidate],
    added: true,
    limitReached: false,
  };
}

export function isCharacterFavorited(
  current: readonly FavoriteCharacterItem[],
  candidate: { id?: string; malId?: number | null; name: string }
): boolean {
  return current.some((item) => matchesFavoriteCharacter(item, candidate));
}

/**
 * Counts how many anime in the user's library are marked as favorites.
 * Games remain uncapped, while Anime follows MyAnimeList's authentic 10-favorite limit.
 */
export function countFavoriteAnime(items: readonly GameItem[]): number {
  let count = 0;
  for (const item of items) {
    if (getItemMediaType(item) === 'anime' && item.isFavorite) {
      count += 1;
    }
  }
  return count;
}

export function canAddFavoriteAnime(
  items: readonly GameItem[],
  targetItem: GameItem
): boolean {
  if (getItemMediaType(targetItem) !== 'anime') return true;
  if (targetItem.isFavorite) return true;
  return countFavoriteAnime(items) < MAX_MAL_FAVORITE_ANIME;
}

export function normalizeMalTitleKey(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9fff]+/g, ' ')
    .trim();
}

/**
 * Computes the exact set of anime IDs whose `isFavorite` boolean must change
 * to match a synced MyAnimeList Top-10 Favorites list.
 */
export function computeMalFavoritePatches(
  items: readonly GameItem[],
  malFavoriteIds: readonly number[],
  malFavoriteTitles: readonly string[] = []
): Array<{ id: number; isFavorite: boolean }> {
  const idSet = new Set(
    malFavoriteIds.slice(0, MAX_MAL_FAVORITE_ANIME).map((id) => `mal:${id}`)
  );
  const exactTitleSet = new Set(
    malFavoriteTitles
      .slice(0, MAX_MAL_FAVORITE_ANIME)
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean)
  );
  const normalizedTitleSet = new Set(
    malFavoriteTitles
      .slice(0, MAX_MAL_FAVORITE_ANIME)
      .map((t) => normalizeMalTitleKey(t))
      .filter((t) => t.length >= 2)
  );

  const patches: Array<{ id: number; isFavorite: boolean }> = [];
  let matchedCount = 0;

  for (const item of items) {
    if (getItemMediaType(item) !== 'anime') continue;
    const ext = (item.externalId ?? '').trim().toLowerCase();
    const exactTitle = item.title.trim().toLowerCase();
    const normTitle = normalizeMalTitleKey(item.title);
    const shouldBeFav =
      matchedCount < MAX_MAL_FAVORITE_ANIME &&
      Boolean(
        (ext && idSet.has(ext)) ||
          (exactTitle && exactTitleSet.has(exactTitle)) ||
          (normTitle && normalizedTitleSet.has(normTitle))
      );

    if (shouldBeFav) {
      matchedCount += 1;
    }

    if (item.isFavorite !== shouldBeFav) {
      patches.push({ id: item.id, isFavorite: shouldBeFav });
    }
  }

  return patches;
}

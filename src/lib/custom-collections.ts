import type { MediaType } from '@/src/lib/games-logic';
import type { StorageLike } from '@/src/lib/player-prefs';

export interface CustomCollection {
  id: string;
  name: string;
  mediaType: MediaType;
  itemIds: number[];
  createdAt: string;
  updatedAt: string;
}

const STORAGE_PREFIX = 'replay:custom-collections:v1:';
const MAX_COLLECTIONS_PER_PROFILE = 40;

function getStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function normalizeCollectionName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').slice(0, 48);
}

export function loadCustomCollections(
  profileId: string,
  storage?: StorageLike | null
): CustomCollection[] {
  const store = getStorage(storage);
  if (!store || !profileId) return [];
  try {
    const raw = store.getItem(`${STORAGE_PREFIX}${profileId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is CustomCollection =>
          Boolean(entry) &&
          typeof entry === 'object' &&
          typeof entry.id === 'string' &&
          typeof entry.name === 'string' &&
          (entry.mediaType === 'game' || entry.mediaType === 'anime') &&
          Array.isArray(entry.itemIds)
      )
      .map((entry) => ({
        id: entry.id,
        name: normalizeCollectionName(entry.name) || 'List',
        mediaType: entry.mediaType,
        itemIds: Array.from(
          new Set(
            entry.itemIds.filter(
              (id: unknown): id is number =>
                typeof id === 'number' && Number.isInteger(id) && id > 0
            )
          )
        ),
        createdAt:
          typeof entry.createdAt === 'string'
            ? entry.createdAt
            : new Date().toISOString(),
        updatedAt:
          typeof entry.updatedAt === 'string'
            ? entry.updatedAt
            : new Date().toISOString(),
      }))
      .slice(0, MAX_COLLECTIONS_PER_PROFILE);
  } catch {
    return [];
  }
}

export function saveCustomCollections(
  profileId: string,
  collections: CustomCollection[],
  storage?: StorageLike | null
): void {
  const store = getStorage(storage);
  if (!store || !profileId) return;
  try {
    store.setItem(
      `${STORAGE_PREFIX}${profileId}`,
      JSON.stringify(collections.slice(0, MAX_COLLECTIONS_PER_PROFILE))
    );
  } catch {
    // Ignore quota errors gracefully
  }
}

export function createCustomCollection(
  collections: CustomCollection[],
  params: { name: string; mediaType: MediaType; initialItemIds?: number[] },
  nowIso: string = new Date().toISOString()
): { collections: CustomCollection[]; created: CustomCollection | null } {
  const cleanName = normalizeCollectionName(params.name);
  if (!cleanName || collections.length >= MAX_COLLECTIONS_PER_PROFILE) {
    return { collections, created: null };
  }

  const created: CustomCollection = {
    id: `list_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    name: cleanName,
    mediaType: params.mediaType,
    itemIds: Array.from(
      new Set(
        (params.initialItemIds ?? []).filter(
          (id) => Number.isInteger(id) && id > 0
        )
      )
    ),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  return {
    collections: [...collections, created],
    created,
  };
}

export function renameCustomCollection(
  collections: CustomCollection[],
  collectionId: string,
  newName: string,
  nowIso: string = new Date().toISOString()
): CustomCollection[] {
  const cleanName = normalizeCollectionName(newName);
  if (!cleanName) return collections;
  return collections.map((col) =>
    col.id === collectionId
      ? { ...col, name: cleanName, updatedAt: nowIso }
      : col
  );
}

export function deleteCustomCollection(
  collections: CustomCollection[],
  collectionId: string
): CustomCollection[] {
  return collections.filter((col) => col.id !== collectionId);
}

export function toggleItemInCollection(
  collections: CustomCollection[],
  collectionId: string,
  itemId: number,
  nowIso: string = new Date().toISOString()
): CustomCollection[] {
  return collections.map((col) => {
    if (col.id !== collectionId) return col;
    const exists = col.itemIds.includes(itemId);
    return {
      ...col,
      itemIds: exists
        ? col.itemIds.filter((id) => id !== itemId)
        : [...col.itemIds, itemId],
      updatedAt: nowIso,
    };
  });
}

export function addItemsToCollection(
  collections: CustomCollection[],
  collectionId: string,
  itemIds: number[],
  nowIso: string = new Date().toISOString()
): CustomCollection[] {
  const validIds = itemIds.filter((id) => Number.isInteger(id) && id > 0);
  if (validIds.length === 0) return collections;
  return collections.map((col) => {
    if (col.id !== collectionId) return col;
    const merged = Array.from(new Set([...col.itemIds, ...validIds]));
    return { ...col, itemIds: merged, updatedAt: nowIso };
  });
}

export function removeItemsFromAllCollections(
  collections: CustomCollection[],
  itemIds: number[],
  nowIso: string = new Date().toISOString()
): CustomCollection[] {
  const removeSet = new Set(itemIds);
  if (removeSet.size === 0) return collections;
  return collections.map((col) => {
    const filtered = col.itemIds.filter((id) => !removeSet.has(id));
    if (filtered.length === col.itemIds.length) return col;
    return { ...col, itemIds: filtered, updatedAt: nowIso };
  });
}

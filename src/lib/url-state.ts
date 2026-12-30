import type { MediaType, SidebarCollection } from './games-logic';

export interface AppUrlNavigationState {
  media?: MediaType;
  collection?: SidebarCollection;
  itemId?: number | null;
  profileOpen?: boolean;
}

const VALID_COLLECTIONS = new Set<SidebarCollection>([
  'all',
  'favorites',
  'drive',
  'playing',
  'completed',
  'wishlist',
  'paused',
  'dropped',
]);

export function parseAppUrlState(search: string): AppUrlNavigationState {
  const params = new URLSearchParams(search);
  const result: AppUrlNavigationState = {};

  const media = params.get('media');
  if (media === 'game' || media === 'anime') {
    result.media = media;
  }

  const collection = params.get('collection');
  if (collection && VALID_COLLECTIONS.has(collection as SidebarCollection)) {
    result.collection = collection as SidebarCollection;
  }

  const view = params.get('view');
  if (view === 'profile') {
    result.profileOpen = true;
    result.itemId = null;
    return result;
  }

  const rawItem = params.get('item');
  if (rawItem !== null && /^\d+$/.test(rawItem)) {
    const parsed = Number(rawItem);
    if (Number.isSafeInteger(parsed) && parsed > 0) {
      result.itemId = parsed;
      result.profileOpen = false;
    }
  } else if (view === 'library') {
    result.profileOpen = false;
    result.itemId = null;
  }

  return result;
}

export function buildAppUrlSearch(
  state: {
    media: MediaType;
    collection: SidebarCollection;
    itemId: number | null;
    profileOpen: boolean;
  },
  currentSearch = ''
): string {
  const params = new URLSearchParams(currentSearch);

  // Clean managed keys first while preserving unrelated params (e.g. autostart)
  params.delete('media');
  params.delete('collection');
  params.delete('item');
  params.delete('view');

  if (state.media === 'anime') {
    params.set('media', 'anime');
  }

  if (state.profileOpen) {
    params.set('view', 'profile');
  } else if (state.itemId !== null && Number.isSafeInteger(state.itemId) && state.itemId > 0) {
    params.set('item', String(state.itemId));
  } else if (state.collection !== 'all') {
    params.set('collection', state.collection);
  }

  const serialized = params.toString();
  return serialized ? `?${serialized}` : '';
}

export function getPrimaryViewSignature(state: {
  profileOpen: boolean;
  itemId: number | null;
}): string {
  if (state.profileOpen) return 'profile';
  if (state.itemId !== null) return `item:${state.itemId}`;
  return 'library';
}

export type HistoryWriteMode = 'none' | 'push' | 'replace';

/**
 * Decides whether a URL state transition should push a new browser history entry
 * (navigating between library, item detail, and profile) or replace in place
 * (initial mount or in-view filter/collection changes).
 */
export function decideHistoryWriteMode(input: {
  nextUrl: string;
  currentUrl: string;
  hasMounted: boolean;
  prevViewSig: string;
  nextViewSig: string;
}): HistoryWriteMode {
  if (input.nextUrl === input.currentUrl) return 'none';
  if (input.hasMounted && input.nextViewSig !== input.prevViewSig) {
    return 'push';
  }
  return 'replace';
}


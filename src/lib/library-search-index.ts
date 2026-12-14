import {
  getItemMediaType,
  normalizeText,
  type GameFilterState,
  type GameItem,
} from './games-logic.ts';

export interface LibrarySearchIndex {
  items: readonly GameItem[];
  byId: Map<number, GameItem>;
  searchableById: Map<number, string>;
  updatedAtMsById: Map<number, number>;
  malIdById: Map<number, string | null>;
}

function extractMalId(externalId: string | null | undefined): string | null {
  if (!externalId) return null;
  const match = externalId.trim().match(/^mal:(\d+)$/);
  return match ? match[1] : null;
}

/**
 * Builds an in-memory normalized search index and O(1) lookup maps for a library collection.
 * Recomputed only when the underlying item list changes — never on each search keystroke.
 */
export function buildLibrarySearchIndex(
  items: readonly GameItem[]
): LibrarySearchIndex {
  const byId = new Map<number, GameItem>();
  const searchableById = new Map<number, string>();
  const updatedAtMsById = new Map<number, number>();
  const malIdById = new Map<number, string | null>();

  for (let i = 0; i < items.length; i += 1) {
    const game = items[i];
    byId.set(game.id, game);
    searchableById.set(
      game.id,
      normalizeText(
        `${game.title} ${game.developer} ${game.platform} ${game.genre} ${game.notes} ${game.summary}`
      )
    );
    const parsedTime = Date.parse(game.updatedAt);
    updatedAtMsById.set(game.id, Number.isFinite(parsedTime) ? parsedTime : 0);
    malIdById.set(game.id, extractMalId(game.externalId));
  }

  return {
    items,
    byId,
    searchableById,
    updatedAtMsById,
    malIdById,
  };
}

/**
 * Filters and sorts a pre-indexed library collection with zero per-keystroke Unicode
 * normalization overhead and zero Date allocations inside the sort comparator.
 */
export function queryLibraryIndex(
  index: LibrarySearchIndex,
  filters: GameFilterState
): GameItem[] {
  const queryNorm = normalizeText(filters.query);
  const tokens = queryNorm ? queryNorm.split(/\s+/).filter(Boolean) : [];
  const filtered: GameItem[] = [];

  for (let i = 0; i < index.items.length; i += 1) {
    const game = index.items[i];

    if (
      filters.mediaType &&
      filters.mediaType !== 'all' &&
      getItemMediaType(game) !== filters.mediaType
    ) {
      continue;
    }

    if (filters.collection === 'favorites' && !game.isFavorite) {
      continue;
    }
    if (
      filters.collection === 'drive' &&
      !(filters.driveAvailableIds && filters.driveAvailableIds.has(game.id))
    ) {
      continue;
    }
    if (
      filters.collection !== 'all' &&
      filters.collection !== 'favorites' &&
      filters.collection !== 'drive' &&
      game.status !== filters.collection
    ) {
      continue;
    }

    if (filters.platform !== 'all' && game.platform !== filters.platform) {
      continue;
    }

    if (filters.genre !== 'all' && game.genre !== filters.genre) {
      continue;
    }

    if (tokens.length > 0) {
      const searchable = index.searchableById.get(game.id) ?? '';
      let matchesAll = true;
      for (let t = 0; t < tokens.length; t += 1) {
        if (!searchable.includes(tokens[t])) {
          matchesAll = false;
          break;
        }
      }
      if (!matchesAll) continue;
    }

    filtered.push(game);
  }

  const resolveMalScore = (item: GameItem): number => {
    if (!filters.malScores) return -1;
    const malId = index.malIdById.get(item.id);
    if (!malId) return -1;
    const score = filters.malScores[malId];
    return typeof score === 'number' && Number.isFinite(score) && score > 0
      ? score
      : -1;
  };

  filtered.sort((a, b) => {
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
      default: {
        const ta = index.updatedAtMsById.get(a.id) ?? 0;
        const tb = index.updatedAtMsById.get(b.id) ?? 0;
        return tb - ta;
      }
    }
  });

  return filtered;
}

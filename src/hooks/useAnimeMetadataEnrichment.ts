import { useEffect, useMemo, useState } from 'react';
import {
  buildStableSortedMalIdsKey,
  extractMalIdFromExternalId,
  fetchAnimeAiringBatch,
  fetchAnimeBannersBatch,
  fetchMalScoresBatch,
  getCachedAnimeBannerMap,
  getCachedMalScoresMap,
  mergeRecordIfChanged,
  type NextAiringInfo,
} from '@/src/lib/anime-details-cache';
import type { GameItem, MediaType } from '@/src/lib/games-logic';

interface UseAnimeMetadataEnrichmentOptions {
  activeMediaType: MediaType;
  mediaScopedItems: GameItem[];
  driveAvailableIds: Set<number>;
  malUsername?: string | null;
}

function isSameAiringInfo(a: NextAiringInfo, b: NextAiringInfo): boolean {
  return a.airingAt === b.airingAt && a.episode === b.episode;
}

export function selectContinueWatchingAnime(
  mediaScopedItems: GameItem[],
  driveAvailableIds: Set<number>,
  limit = 8
): GameItem[] {
  return mediaScopedItems
    .filter((item) => {
      if (item.status === 'completed') return false;
      const watched = item.episodesWatched ?? 0;
      const total = item.totalEpisodes ?? null;
      if (total && total > 0 && watched >= total) return false;
      return item.status === 'playing' || driveAvailableIds.has(item.id);
    })
    .sort((a, b) => {
      const aPlaying = a.status === 'playing' ? 1 : 0;
      const bPlaying = b.status === 'playing' ? 1 : 0;
      if (aPlaying !== bPlaying) return bPlaying - aPlaying;
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    })
    .slice(0, limit);
}

export function useAnimeMetadataEnrichment({
  activeMediaType,
  mediaScopedItems,
  driveAvailableIds,
  malUsername,
}: UseAnimeMetadataEnrichmentOptions) {
  const [animeBannerMap, setAnimeBannerMap] = useState<Record<string, string>>(
    () => getCachedAnimeBannerMap()
  );
  const [malScoresMap, setMalScoresMap] = useState<Record<string, number>>(() =>
    getCachedMalScoresMap()
  );
  const [animeAiringMap, setAnimeAiringMap] = useState<
    Record<string, NextAiringInfo>
  >({});

  const continueWatchingAnime = useMemo(() => {
    if (activeMediaType !== 'anime') return [];
    return selectContinueWatchingAnime(mediaScopedItems, driveAvailableIds, 8);
  }, [activeMediaType, mediaScopedItems, driveAvailableIds]);

  // Fetch Season Airing countdowns for currently watching anime (order-independent key)
  const watchingMalIdsKey = useMemo(() => {
    if (activeMediaType !== 'anime') return '';
    return buildStableSortedMalIdsKey(
      mediaScopedItems
        .filter((item) => item.status === 'playing')
        .map((item) => extractMalIdFromExternalId(item.externalId)),
      30
    );
  }, [activeMediaType, mediaScopedItems]);

  useEffect(() => {
    if (!watchingMalIdsKey) return;
    const watchingMalIds = watchingMalIdsKey.split(',');
    const controller = new AbortController();
    void fetchAnimeAiringBatch(watchingMalIds, fetch, controller.signal).then(
      (map) => {
        if (!controller.signal.aborted && Object.keys(map).length > 0) {
          setAnimeAiringMap((prev) =>
            mergeRecordIfChanged(prev, map, isSameAiringInfo)
          );
        }
      }
    );
    return () => {
      controller.abort();
    };
  }, [watchingMalIdsKey]);

  // Auto-fetch official horizontal 16:9 banners for Continue Watching anime
  const continueWatchingMalKey = useMemo(
    () =>
      buildStableSortedMalIdsKey(
        continueWatchingAnime.map((item) =>
          extractMalIdFromExternalId(item.externalId)
        ),
        24
      ),
    [continueWatchingAnime]
  );

  useEffect(() => {
    if (!continueWatchingMalKey) return;
    const ids = continueWatchingMalKey.split(',');
    const controller = new AbortController();
    void fetchAnimeBannersBatch(ids, fetch, undefined, controller.signal).then(
      (resolved) => {
        if (!controller.signal.aborted) {
          setAnimeBannerMap((prev) => mergeRecordIfChanged(prev, resolved));
        }
      }
    );
    return () => {
      controller.abort();
    };
  }, [continueWatchingMalKey]);

  // Auto-fetch exact 2-decimal official MAL scores for sorting / tie-breaking
  const animeMalIdsKey = useMemo(() => {
    if (activeMediaType !== 'anime') return '';
    return buildStableSortedMalIdsKey(
      mediaScopedItems.map((item) =>
        extractMalIdFromExternalId(item.externalId)
      ),
      200
    );
  }, [activeMediaType, mediaScopedItems]);

  useEffect(() => {
    if (activeMediaType !== 'anime') return;
    const malIds = animeMalIdsKey ? animeMalIdsKey.split(',') : [];
    const username = malUsername?.trim() || null;
    if (!username && malIds.length === 0) return;

    const controller = new AbortController();
    void fetchMalScoresBatch(
      { username, malIds },
      fetch,
      undefined,
      controller.signal
    ).then((scores) => {
      if (!controller.signal.aborted && Object.keys(scores).length > 0) {
        setMalScoresMap((prev) => mergeRecordIfChanged(prev, scores));
      }
    });
    return () => {
      controller.abort();
    };
  }, [activeMediaType, malUsername, animeMalIdsKey]);

  return {
    animeBannerMap,
    malScoresMap,
    animeAiringMap,
    continueWatchingAnime,
  };
}

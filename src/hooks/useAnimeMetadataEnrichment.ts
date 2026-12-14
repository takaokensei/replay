import { useEffect, useMemo, useState } from 'react';
import {
  extractMalIdFromExternalId,
  fetchAnimeAiringBatch,
  fetchAnimeBannersBatch,
  fetchMalScoresBatch,
  getCachedAnimeBannerMap,
  getCachedMalScoresMap,
  type NextAiringInfo,
} from '@/src/lib/anime-details-cache';
import type { GameItem, MediaType } from '@/src/lib/games-logic';

interface UseAnimeMetadataEnrichmentOptions {
  activeMediaType: MediaType;
  mediaScopedItems: GameItem[];
  driveAvailableIds: Set<number>;
  malUsername?: string | null;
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

  // Fetch Season Airing countdowns for currently watching anime
  const watchingMalIdsKey = useMemo(() => {
    if (activeMediaType !== 'anime') return '';
    return mediaScopedItems
      .filter((item) => item.status === 'playing')
      .map((item) => extractMalIdFromExternalId(item.externalId))
      .filter((id): id is string => Boolean(id))
      .join(',');
  }, [activeMediaType, mediaScopedItems]);

  useEffect(() => {
    if (!watchingMalIdsKey) return;
    const watchingMalIds = watchingMalIdsKey.split(',').filter(Boolean);
    let cancelled = false;
    void fetchAnimeAiringBatch(watchingMalIds).then((map) => {
      if (!cancelled && Object.keys(map).length > 0) {
        setAnimeAiringMap((prev) => ({ ...prev, ...map }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [watchingMalIdsKey]);

  // Auto-fetch official horizontal 16:9 banners for Continue Watching anime
  const continueWatchingMalKey = useMemo(
    () =>
      continueWatchingAnime
        .map((item) => extractMalIdFromExternalId(item.externalId))
        .filter((id): id is string => Boolean(id))
        .join(','),
    [continueWatchingAnime]
  );

  useEffect(() => {
    if (!continueWatchingMalKey) return;
    const ids = continueWatchingMalKey.split(',').filter(Boolean);
    let cancelled = false;
    void fetchAnimeBannersBatch(ids).then((resolved) => {
      if (!cancelled) {
        setAnimeBannerMap((prev) => ({ ...prev, ...resolved }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [continueWatchingMalKey]);

  // Auto-fetch exact 2-decimal official MAL scores for sorting / tie-breaking
  const animeMalIdsKey = useMemo(() => {
    if (activeMediaType !== 'anime') return '';
    return mediaScopedItems
      .map((item) => extractMalIdFromExternalId(item.externalId))
      .filter((id): id is string => Boolean(id))
      .slice(0, 200)
      .join(',');
  }, [activeMediaType, mediaScopedItems]);

  useEffect(() => {
    if (activeMediaType !== 'anime') return;
    const malIds = animeMalIdsKey
      ? animeMalIdsKey.split(',').filter(Boolean)
      : [];
    const username = malUsername?.trim() || null;
    if (!username && malIds.length === 0) return;

    let cancelled = false;
    void fetchMalScoresBatch({ username, malIds }).then((scores) => {
      if (!cancelled && Object.keys(scores).length > 0) {
        setMalScoresMap((prev) => ({ ...prev, ...scores }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeMediaType, malUsername, animeMalIdsKey]);

  return {
    animeBannerMap,
    malScoresMap,
    animeAiringMap,
    continueWatchingAnime,
  };
}

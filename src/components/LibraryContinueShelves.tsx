import { memo } from 'react';
import { Cloud, EyeOff, HardDrive, Link2 } from 'lucide-react';
import { useI18n } from '@/src/hooks/useI18n';
import { ContinueShelf } from '@/src/components/ContinueShelf';
import { ContinueWatchingCard } from '@/src/components/ContinueWatchingCard';
import { Button } from '@/src/components/ui/button';
import {
  extractMalIdFromExternalId,
  getCachedAnimeDetails,
  type NextAiringInfo,
} from '@/src/lib/anime-details-cache';
import type {
  DriveIndexSnapshot,
  ResolvedLibraryDriveMatch,
} from '@/src/lib/drive-indexer';
import type { GameItem, MediaType, SidebarCollection } from '@/src/lib/games-logic';
import { formatNextAiringCountdown } from '@/src/lib/library-features';
import {
  buildMediaWallpaperKey,
  getSelectedMediaWallpaperUrl,
} from '@/src/lib/wallpapers';

interface LibraryContinueShelvesProps {
  activeMediaType: MediaType;
  activeCollection: SidebarCollection;
  hasActiveCustomCollection: boolean;
  hasActiveSmartList: boolean;
  hasActiveFilters: boolean;
  loading: boolean;
  showContinueShelf: boolean;
  enableQuickLook: boolean;
  driveIndexSnapshot: DriveIndexSnapshot | null;
  driveAvailableIds: Set<number>;
  driveUnlinkedAutoMatchCount: number;
  driveMatchesByItemId: Map<number, ResolvedLibraryDriveMatch>;
  continueWatchingAnime: GameItem[];
  continuePlayingGames: GameItem[];
  animeBannerMap: Record<string, string>;
  animeAiringMap: Record<string, NextAiringInfo>;
  activeSessionGameId: number | null;
  onAutoLinkAllDriveMatches: () => void;
  onOpenDrivePreferences: () => void;
  onHideContinueShelf: () => void;
  onSelectItem: (item: GameItem) => void;
  onSetEpisodeProgress: (item: GameItem, nextEpisode: number) => void;
  onWatchDrive: (item: GameItem) => void;
  onQuickLook: (item: GameItem) => void;
  onStartSession: (item: GameItem) => void;
  onQuickProgress: (item: GameItem) => void;
}

export const LibraryContinueShelves = memo(function LibraryContinueShelves({
  activeMediaType,
  activeCollection,
  hasActiveCustomCollection,
  hasActiveSmartList,
  hasActiveFilters,
  loading,
  showContinueShelf,
  enableQuickLook,
  driveIndexSnapshot,
  driveAvailableIds,
  driveUnlinkedAutoMatchCount,
  driveMatchesByItemId,
  continueWatchingAnime,
  continuePlayingGames,
  animeBannerMap,
  animeAiringMap,
  activeSessionGameId,
  onAutoLinkAllDriveMatches,
  onOpenDrivePreferences,
  onHideContinueShelf,
  onSelectItem,
  onSetEpisodeProgress,
  onWatchDrive,
  onQuickLook,
  onStartSession,
  onQuickProgress,
}: LibraryContinueShelvesProps) {
  const { locale } = useI18n();
  const isPt = locale === 'pt-BR';

  if (loading) return null;

  const canShowMainContinueShelf =
    activeCollection === 'all' &&
    !hasActiveCustomCollection &&
    !hasActiveSmartList &&
    !hasActiveFilters &&
    showContinueShelf;

  return (
    <>
      {/* Google Drive Streaming Summary Bar when filtering by "No Drive" */}
      {activeMediaType === 'anime' && activeCollection === 'drive' && (
        <section
          data-testid="drive-streaming-banner"
          className="flex flex-col gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/65 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-surface)] text-[var(--accent)] ring-1 ring-inset ring-[var(--border-hairline)]">
              <HardDrive className="h-4 w-4" strokeWidth={1.9} />
            </span>
            <div className="min-w-0">
              <p className="truncate text-[13.5px] font-semibold text-[var(--text-primary)]">
                {driveIndexSnapshot
                  ? `${driveIndexSnapshot.rootFolderName} · ${driveIndexSnapshot.folders.length} ${
                      isPt
                        ? driveIndexSnapshot.folders.length === 1
                          ? 'pasta indexada'
                          : 'pastas indexadas'
                        : driveIndexSnapshot.folders.length === 1
                          ? 'indexed folder'
                          : 'indexed folders'
                    }`
                  : isPt
                    ? 'Google Drive ainda não indexado'
                    : 'Google Drive not indexed yet'}
              </p>
              <p className="text-[12px] text-[var(--text-secondary)] tabular-nums">
                {driveAvailableIds.size > 0
                  ? isPt
                    ? `${driveAvailableIds.size} ${driveAvailableIds.size === 1 ? 'anime detectado' : 'animes detectados'} para streaming direto`
                    : `${driveAvailableIds.size} ${driveAvailableIds.size === 1 ? 'anime detected' : 'anime detected'} for direct streaming`
                  : isPt
                    ? 'Selecione sua pasta raiz de animes (ex.: Animes/) nas preferências para detecção automática.'
                    : 'Select your root anime folder (e.g. Animes/) in Preferences for automatic matching.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {driveUnlinkedAutoMatchCount > 0 && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                data-testid="drive-autolink-all-button"
                onClick={onAutoLinkAllDriveMatches}
                className="h-8.5 rounded-full px-3.5 text-[12.5px]"
              >
                <Link2 className="h-3.5 w-3.5" />
                <span>
                  {isPt
                    ? `Vincular todos (${driveUnlinkedAutoMatchCount})`
                    : `Auto-link all (${driveUnlinkedAutoMatchCount})`}
                </span>
              </Button>
            )}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onOpenDrivePreferences}
              className="h-8.5 rounded-full px-3.5 text-[12.5px]"
            >
              <Cloud className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>{isPt ? 'Gerenciar Drive' : 'Manage Drive'}</span>
            </Button>
          </div>
        </section>
      )}

      {/* Apple TV+ "Up Next" Widescreen Continue Watching Shelf */}
      {activeMediaType === 'anime' &&
        canShowMainContinueShelf &&
        continueWatchingAnime.length > 0 && (
          <section
            aria-label={isPt ? 'Continuar assistindo' : 'Continue Watching'}
            data-testid="continue-watching-shelf"
            className="mb-8 space-y-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <h2 className="apple-display text-[17px] font-semibold tracking-[-0.018em] text-[var(--text-primary)]">
                  {isPt ? 'Continuar assistindo' : 'Continue Watching'}
                </h2>
                <span className="text-[12.5px] font-normal text-[var(--text-tertiary)] tabular-nums">
                  {continueWatchingAnime.length}
                </span>
                {driveIndexSnapshot && (
                  <span className="hidden sm:inline text-[12px] text-[var(--text-tertiary)]">
                    · Drive · {driveIndexSnapshot.rootFolderName}
                  </span>
                )}
              </div>
              <button
                type="button"
                data-testid="continue-shelf-hide-button"
                onClick={onHideContinueShelf}
                className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <EyeOff className="h-3 w-3" strokeWidth={1.9} />
                <span>
                  {isPt ? 'Ocultar' : locale === 'ja' ? '非表示' : 'Hide'}
                </span>
              </button>
            </div>
            <div className="flex items-start gap-4 overflow-x-auto no-scrollbar pb-1.5 -mx-1 px-1 snap-x snap-mandatory">
              {continueWatchingAnime.map((anime, idx) => {
                const malId = extractMalIdFromExternalId(anime.externalId);
                const mediaKey = buildMediaWallpaperKey({
                  id: anime.id,
                  externalId: anime.externalId,
                });
                const widescreenArt =
                  getSelectedMediaWallpaperUrl(mediaKey) ||
                  (malId ? animeBannerMap[malId] : undefined) ||
                  (malId
                    ? getCachedAnimeDetails(malId)?.bannerUrl
                    : undefined) ||
                  null;

                const driveEntry = driveMatchesByItemId.get(anime.id) ?? null;
                const airingInfo = malId
                  ? animeAiringMap[malId] ??
                    getCachedAnimeDetails(malId)?.nextAiringEpisode ??
                    null
                  : null;
                const nextAiringLabel = airingInfo
                  ? formatNextAiringCountdown(
                      airingInfo.airingAt,
                      airingInfo.episode,
                      locale
                    )
                  : null;

                return (
                  <ContinueWatchingCard
                    key={anime.id}
                    index={idx}
                    anime={anime}
                    widescreenArt={widescreenArt}
                    nextAiringLabel={nextAiringLabel}
                    isPt={isPt}
                    driveLinked={Boolean(driveEntry)}
                    onSelect={onSelectItem}
                    onSetEpisodeProgress={onSetEpisodeProgress}
                    onWatchDrive={driveEntry ? onWatchDrive : undefined}
                  />
                );
              })}
            </div>
          </section>
        )}

      {/* Apple-style "Continue Playing" Editorial Shelf for Games */}
      {activeMediaType === 'game' &&
        canShowMainContinueShelf &&
        continuePlayingGames.length > 0 && (
          <ContinueShelf
            items={continuePlayingGames}
            mediaType="game"
            activeSessionGameId={activeSessionGameId}
            onOpenDetail={onSelectItem}
            onQuickLook={enableQuickLook ? onQuickLook : undefined}
            onStartSession={onStartSession}
            onQuickProgress={onQuickProgress}
            onHideShelf={onHideContinueShelf}
          />
        )}
    </>
  );
});

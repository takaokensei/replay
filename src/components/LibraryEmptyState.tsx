import { memo } from 'react';
import { Cloud, ListPlus } from 'lucide-react';
import { motion } from 'motion/react';
import { useI18n } from '@/src/hooks/useI18n';
import { Button } from '@/src/components/ui/button';
import type { CustomCollection } from '@/src/lib/custom-collections';
import type { DriveIndexSnapshot } from '@/src/lib/drive-indexer';
import type { MediaType, SidebarCollection } from '@/src/lib/games-logic';
import { APPLE_EASE } from '@/src/lib/motion';
import { getLibraryGridClass, type GridDensity } from '@/src/lib/ui-prefs';

interface LibraryLoadingSkeletonProps {
  gridDensity: GridDensity;
  sidebarCollapsed: boolean;
}

export const LibraryLoadingSkeleton = memo(function LibraryLoadingSkeleton({
  gridDensity,
  sidebarCollapsed,
}: LibraryLoadingSkeletonProps) {
  const { t } = useI18n();
  return (
    <div
      aria-label={t.library.loadingAria}
      className={getLibraryGridClass(gridDensity, sidebarCollapsed)}
    >
      {Array.from({ length: 10 }).map((_, idx) => (
        <div key={idx} className="space-y-2.5">
          <div className="replay-skeleton-shimmer aspect-[2/3] w-full rounded-[16px]" />
          <div className="space-y-1.5 px-0.5">
            <div className="replay-skeleton-shimmer h-3.5 w-3/4 rounded-full" />
            <div className="replay-skeleton-shimmer h-3 w-1/2 rounded-full" />
          </div>
        </div>
      ))}
    </div>
  );
});

interface LibraryEmptyStateProps {
  activeMediaType: MediaType;
  activeCollection: SidebarCollection;
  activeCustomCollection: CustomCollection | null;
  driveIndexSnapshot: DriveIndexSnapshot | null;
  hasActiveFilters: boolean;
  hasSearchOrFieldFilters: boolean;
  onOpenDrivePreferences: () => void;
  onClearAllFilters: () => void;
  onClearFieldFilters: () => void;
  onOpenCollectionPicker: (collectionId: string) => void;
  onOpenNewGame: () => void;
}

export const LibraryEmptyState = memo(function LibraryEmptyState({
  activeMediaType,
  activeCollection,
  activeCustomCollection,
  driveIndexSnapshot,
  hasActiveFilters,
  hasSearchOrFieldFilters,
  onOpenDrivePreferences,
  onClearAllFilters,
  onClearFieldFilters,
  onOpenCollectionPicker,
  onOpenNewGame,
}: LibraryEmptyStateProps) {
  const { locale, t } = useI18n();
  const noMatchesTitle = activeMediaType === 'anime' ? t.media.emptyAnimeTitle : t.library.emptyTitle;
  const isPt = locale === 'pt-BR';

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: APPLE_EASE }}
      data-testid="library-empty-state"
      className="mx-auto flex max-w-md flex-col items-center justify-center px-6 py-24 text-center"
    >
      {activeMediaType === 'anime' && activeCollection === 'drive' ? (
        <>
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--bg-surface)] text-[var(--accent)] ring-1 ring-inset ring-[var(--border-hairline)]">
            <Cloud className="h-5 w-5" strokeWidth={1.85} />
          </div>
          <h2 className="apple-display text-[19px] font-semibold text-[var(--text-primary)]">
            {isPt
              ? 'Nenhum anime encontrado no Drive'
              : 'No anime matched in Drive'}
          </h2>
          <p className="mt-1.5 max-w-md text-[14px] text-[var(--text-secondary)]">
            {driveIndexSnapshot
              ? isPt
                ? 'Nenhuma pasta de sua raiz indexada corresponde aos filtros atuais. Reindexe sua pasta Animes/ ou limpe os filtros.'
                : 'No folder in your indexed root matches the active filters. Re-index your Animes/ folder or clear filters.'
              : isPt
                ? 'Indexe sua pasta raiz Animes/ do Google Drive para detectar automaticamente quais animes estão prontos para streaming.'
                : 'Index your Google Drive Animes/ root folder to automatically detect which anime are ready to stream.'}
          </p>
          <div className="mt-5 flex items-center gap-2.5">
            <Button
              type="button"
              variant="primary"
              onClick={onOpenDrivePreferences}
            >
              {isPt ? 'Configurar pasta do Drive' : 'Configure Drive Folder'}
            </Button>
            {hasActiveFilters && (
              <Button
                type="button"
                variant="secondary"
                onClick={onClearAllFilters}
              >
                {t.library.contextClearFilters}
              </Button>
            )}
          </div>
        </>
      ) : activeCustomCollection ? (
        <>
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--bg-surface)] text-[var(--text-secondary)] ring-1 ring-inset ring-[var(--border-hairline)]">
            <ListPlus className="h-5 w-5" strokeWidth={1.85} />
          </div>
          <h2 className="apple-display text-[19px] font-semibold text-[var(--text-primary)]">
            {hasSearchOrFieldFilters ? noMatchesTitle : t.customLists.listEmptyTitle}
          </h2>
          <p role="status" className="mt-1.5 max-w-sm text-[14px] text-[var(--text-secondary)]">
            {hasSearchOrFieldFilters
              ? t.library.emptyFilteredDescription
              : t.customLists.listEmptyDescription}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            {hasSearchOrFieldFilters ? (
              <Button
                type="button"
                variant="primary"
                onClick={(event) => {
                  event.currentTarget.closest('main')?.focus({ preventScroll: true });
                  onClearFieldFilters();
                }}
              >
                {t.library.contextClearFilters}
              </Button>
            ) : (
              <Button
                type="button"
                variant="primary"
                data-testid="custom-list-empty-pick-button"
                onClick={() => onOpenCollectionPicker(activeCustomCollection.id)}
              >
                <ListPlus className="h-4 w-4" strokeWidth={2} />
                <span>{t.customLists.addTitlesButton}</span>
              </Button>
            )}
          </div>
        </>
      ) : (
        <>
          <h2 className="apple-display text-[19px] font-semibold text-[var(--text-primary)]">
            {noMatchesTitle}
          </h2>
          <p className="mt-1.5 max-w-sm text-[14px] text-[var(--text-secondary)]">
            {hasActiveFilters
              ? t.library.emptyFilteredDescription
              : activeMediaType === 'anime'
                ? t.media.emptyAnimeDescription
                : t.library.emptyDefaultDescription}
          </p>
          <div className="mt-5 flex items-center gap-2.5">
            {hasActiveFilters && (
              <Button
                type="button"
                variant="secondary"
                onClick={onClearAllFilters}
              >
                {t.library.contextClearFilters}
              </Button>
            )}
            <Button type="button" variant="primary" onClick={onOpenNewGame}>
              {activeMediaType === 'anime'
                ? t.media.addAnime
                : t.library.addGame}
            </Button>
          </div>
        </>
      )}
    </motion.div>
  );
});

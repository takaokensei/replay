import { memo, useEffect, useRef, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  Eye,
  Filter,
  Folder,
  FolderCog,
  FolderPlus,
  Heart,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  Sparkles,
  Star,
  Tag,
  Timer,
  Trash2,
  Unlink,
} from 'lucide-react';
import type { CustomCollection } from '@/src/lib/custom-collections';
import {
  formatAnimeCardWatchDate,
  type AnimeCardWatchDate,
} from '@/src/lib/mal-two-way-sync';
import { FavoriteToggleButton } from '@/src/components/FavoriteToggleButton';
import { GameCover } from '@/src/components/GameCover';
import { QuickEpisodeControl } from '@/src/components/QuickEpisodeControl';
import {
  extractMalIdFromExternalId,
  prefetchAnimeDetails,
} from '@/src/lib/anime-details-cache';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '@/src/components/ui/context-menu';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/src/components/ui/dropdown-menu';
import {
  formatMalScore,
  GAME_STATUS_LIST,
  STATUS_META,
  type GameFormInput,
  type GameItem,
  type GameStatus,
} from '@/src/lib/games-logic';
import { resolveLibraryImageHints } from '@/src/lib/image-cache';
import { useI18n } from '@/src/hooks/useI18n';
import { cn } from '@/src/lib/utils';

interface GameCardDriveInfo {
  folderName: string;
  isExplicitlyLinked: boolean;
}

interface GameCardProps {
  game: GameItem;
  index?: number;
  hasContinueShelf?: boolean;
  malScore?: number | null;
  highlightMalScore?: boolean;
  watchDate?: AnimeCardWatchDate | null;
  driveMatch?: GameCardDriveInfo | null;
  showDriveFolderCaption?: boolean;
  onSelect: (game: GameItem) => void;
  onToggleFavorite: (game: GameItem) => void;
  onEdit?: (game: GameItem) => void;
  onUpdate?: (gameId: number, patch: Partial<GameFormInput>) => Promise<GameItem | null> | void;
  onQuickProgress?: (game: GameItem) => void;
  onSetEpisodeProgress?: (game: GameItem, targetEpisodes: number) => void;
  onStartSession?: (game: GameItem) => void;
  onQuickLook?: (game: GameItem) => void;
  onRequestDelete?: (game: GameItem) => void;
  onFilterPlatform?: (platform: string) => void;
  onFilterGenre?: (genre: string) => void;
  onManageDriveFolder?: (game: GameItem, mode: 'watch' | 'browse') => void;
  onUnlinkDriveFolder?: (game: GameItem) => void;
  selectionMode?: boolean;
  isSelected?: boolean;
  onToggleSelect?: (game: GameItem, shiftKey: boolean) => void;
  customCollections?: CustomCollection[];
  onToggleCustomCollection?: (collectionId: string, gameId: number) => void;
  onDragStartItem?: (game: GameItem, event: React.DragEvent) => void;
  onDragEndItem?: () => void;
}

export const GameCard = memo(function GameCard({
  game,
  index,
  hasContinueShelf = false,
  malScore,
  highlightMalScore = false,
  watchDate = null,
  driveMatch = null,
  showDriveFolderCaption = false,
  onSelect,
  onToggleFavorite,
  onEdit,
  onUpdate,
  onQuickProgress,
  onSetEpisodeProgress,
  onStartSession,
  onQuickLook,
  onRequestDelete,
  onFilterPlatform,
  onFilterGenre,
  onManageDriveFolder,
  onUnlinkDriveFolder,
  selectionMode = false,
  isSelected = false,
  onToggleSelect,
  customCollections = [],
  onToggleCustomCollection,
  onDragStartItem,
  onDragEndItem,
}: GameCardProps) {
  const { locale, t, format, translateGenre } = useI18n();
  const isPt = locale === 'pt-BR';
  const isAnime = game.mediaType === 'anime';
  const malId = isAnime ? extractMalIdFromExternalId(game.externalId) : null;
  const prefetchTimerRef = useRef<number | null>(null);
  const [contextMenuMounted, setContextMenuMounted] = useState(false);
  const [dropdownMounted, setDropdownMounted] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    return () => {
      if (prefetchTimerRef.current !== null) {
        window.clearTimeout(prefetchTimerRef.current);
      }
    };
  }, []);

  const scheduleAnimePrefetch = () => {
    if (!malId) return;
    if (prefetchTimerRef.current !== null) {
      window.clearTimeout(prefetchTimerRef.current);
    }
    prefetchTimerRef.current = window.setTimeout(() => {
      prefetchTimerRef.current = null;
      prefetchAnimeDetails(malId);
    }, 65);
  };

  const cancelAnimePrefetch = () => {
    if (prefetchTimerRef.current !== null) {
      window.clearTimeout(prefetchTimerRef.current);
      prefetchTimerRef.current = null;
    }
  };

  const statusInfo = STATUS_META[game.status];
  const localizedStatus = isAnime
    ? t.animeStatuses[game.status]
    : t.statuses[game.status];
  const localizedGenre = translateGenre(game.genre);
  const primarySubtitle =
    isAnime &&
    game.platform.trim().toLowerCase() === 'myanimelist' &&
    game.developer.trim().length > 0
      ? game.developer
      : game.platform;
  const canQuickManageEpisodes =
    isAnime &&
    game.status === 'playing' &&
    Boolean(onSetEpisodeProgress || onQuickProgress);

  const handleCopyTitle = () => {
    try {
      void navigator.clipboard?.writeText(game.title);
    } catch {
      // Ignore clipboard failures in restricted contexts
    }
  };

  return (
    <ContextMenu
      onOpenChange={(open) => {
        if (open && !contextMenuMounted) setContextMenuMounted(true);
      }}
    >
      <ContextMenuTrigger asChild>
        <article
          draggable={Boolean(onDragStartItem)}
          onDragStart={
            onDragStartItem
              ? (e) => {
                  setIsDragging(true);
                  onDragStartItem(game, e);
                }
              : undefined
          }
          onDragEnd={
            onDragStartItem
              ? () => {
                  setIsDragging(false);
                  onDragEndItem?.();
                }
              : undefined
          }
          onPointerEnter={scheduleAnimePrefetch}
          onPointerLeave={cancelAnimePrefetch}
          onFocus={scheduleAnimePrefetch}
          className={cn(
            'replay-grid-card-cv group relative flex flex-col transition-opacity duration-150',
            isDragging && 'opacity-50'
          )}
        >
          <div className="relative isolate">
            <button
              type="button"
              data-tv-focusable="true"
              data-testid={`game-card-${game.id}`}
              onClick={(e) => {
                if (onToggleSelect && (selectionMode || e.shiftKey)) {
                  e.preventDefault();
                  onToggleSelect(game, e.shiftKey);
                  return;
                }
                onSelect(game);
              }}
              onKeyDown={(e) => {
                if (e.key === ' ' && onQuickLook && !selectionMode) {
                  e.preventDefault();
                  onQuickLook(game);
                }
              }}
              aria-label={format(t.gameActions.openDetailsOf, { title: game.title })}
              aria-pressed={selectionMode ? isSelected : undefined}
              className={cn(
                'replay-hover-lift replay-tv-card block w-full text-left rounded-[16px] cursor-pointer active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)]',
                isSelected &&
                  'ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg-canvas)]'
              )}
            >
              <GameCover
                title={game.title}
                developer={game.developer}
                releaseYear={game.releaseYear}
                coverUrl={game.coverUrl}
                accentTone={game.accentTone}
                loadingMode={
                  resolveLibraryImageHints({
                    surface: 'library-grid',
                    index,
                    hasContinueShelf,
                  }).loadingMode
                }
                className="rounded-[16px]"
              />
            </button>

            {/* Finder / Apple Photos batch selection checkbox */}
            {(selectionMode || isSelected) && onToggleSelect && (
              <button
                type="button"
                data-testid={`game-card-select-${game.id}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleSelect(game, e.shiftKey);
                }}
                aria-label={
                  isSelected
                    ? format(t.batch.selectedCount, { count: 1 })
                    : t.batch.selectButton
                }
                aria-pressed={isSelected}
                className="absolute left-2 top-2 z-20 inline-flex h-7 w-7 items-center justify-center rounded-full backdrop-blur-md transition-[background-color,transform] duration-150 active:scale-90 cursor-pointer"
                style={{
                  backgroundColor: isSelected
                    ? 'var(--accent)'
                    : 'rgba(20, 20, 24, 0.56)',
                  boxShadow: isSelected
                    ? '0 4px 14px rgba(0, 122, 255, 0.45)'
                    : 'inset 0 0 0 1.5px rgba(255,255,255,0.65), 0 4px 12px rgba(0,0,0,0.28)',
                }}
              >
                {isSelected && (
                  <Check className="h-4 w-4 text-white" strokeWidth={2.75} />
                )}
              </button>
            )}

            {/* Quiet favorite button with 44x44 mobile touch target and spring physics */}
            {!selectionMode && (
              <FavoriteToggleButton
                isFavorite={game.isFavorite}
                onToggle={() => onToggleFavorite(game)}
                variant="overlay"
                testId={`game-card-favorite-${game.id}`}
                ariaLabel={
                  game.isFavorite
                    ? format(t.gameActions.unfavoriteGame, { title: game.title })
                    : format(t.gameActions.favoriteGame, { title: game.title })
                }
              />
            )}

            {/* Discreet desktop hover Quick Look glass button (Space shortcut companion) */}
            {!selectionMode && onQuickLook && (
              <button
                type="button"
                data-testid={`game-card-quicklook-${game.id}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onQuickLook(game);
                }}
                aria-label={`${isPt ? 'Visualização rápida' : 'Quick Look'}: ${game.title}`}
                title={`${isPt ? 'Visualização rápida' : 'Quick Look'} (Space)`}
                className="replay-tv-secondary-action hidden lg:inline-flex absolute bottom-2.5 left-2.5 z-20 h-7 w-7 items-center justify-center rounded-full bg-black/48 backdrop-blur-md text-white/95 ring-1 ring-inset ring-white/22 shadow-[0_3px_12px_rgba(0,0,0,0.34)] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-black/68 active:scale-90 transition-[opacity,background-color,transform] duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <Eye className="h-3.5 w-3.5" strokeWidth={2} />
              </button>
            )}

            {/* Apple TV+ / macOS Tahoe Liquid Glass episode progress ring + popover */}
            {canQuickManageEpisodes && (
              <QuickEpisodeControl
                anime={game}
                variant="overlay"
                testIdPrefix="card"
                align="end"
                side="top"
                driveLinked={Boolean(driveMatch)}
                onSetEpisodeProgress={(item, target) => {
                  if (onSetEpisodeProgress) {
                    onSetEpisodeProgress(item, target);
                  } else if (onQuickProgress) {
                    onQuickProgress(item);
                  }
                }}
                onWatchDrive={
                  driveMatch && onManageDriveFolder
                    ? (item) => onManageDriveFolder(item, 'watch')
                    : undefined
                }
                className="absolute bottom-2.5 right-2.5 z-20"
              />
            )}
          </div>

          {/* Unboxed Apple TV / Apple Music editorial metadata below artwork */}
          <div className="mt-2.5 space-y-0.5 px-0.5">
            <div className="flex items-center justify-between gap-1.5">
              <button
                type="button"
                tabIndex={-1}
                onClick={() => onSelect(game)}
                aria-label={format(t.gameActions.viewGame, { title: game.title })}
                className="flex min-h-[24px] -my-[3px] min-w-0 flex-1 items-center text-left cursor-pointer"
              >
                <h2 className="truncate text-[14px] font-semibold leading-[1.32] tracking-[-0.014em] text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors duration-150">
                  {game.title}
                </h2>
              </button>

              {(onEdit || onUpdate || onRequestDelete) && (
                <DropdownMenu
                  onOpenChange={(open) => {
                    if (open && !dropdownMounted) setDropdownMounted(true);
                  }}
                >
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label={format(t.gameActions.moreActionsFor, {
                        title: game.title,
                      })}
                      className="replay-tv-secondary-action inline-flex h-6 w-6 -mr-1 shrink-0 items-center justify-center rounded-full text-[var(--text-tertiary)] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-[opacity,background-color,color] duration-150 cursor-pointer"
                    >
                      <MoreHorizontal className="h-3.5 w-3.5" strokeWidth={2} />
                    </button>
                  </DropdownMenuTrigger>
                  {dropdownMounted && (
                    <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => onSelect(game)}>
                      <Eye className="h-3.5 w-3.5 opacity-80" strokeWidth={1.85} />
                      <span>{t.toolbar.editDetails}</span>
                    </DropdownMenuItem>
                    {onQuickLook && (
                      <DropdownMenuItem
                        data-testid={`card-quick-look-${game.id}`}
                        onSelect={() => onQuickLook(game)}
                      >
                        <Sparkles className="h-3.5 w-3.5 opacity-80" strokeWidth={1.85} />
                        <span>
                          {isPt ? 'Visualização rápida' : 'Quick Look'}
                        </span>
                      </DropdownMenuItem>
                    )}
                    {onEdit && (
                      <DropdownMenuItem onSelect={() => onEdit(game)}>
                        <Pencil className="h-3.5 w-3.5 opacity-80" strokeWidth={1.85} />
                        <span>{t.toolbar.edit}</span>
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onSelect={() => onToggleFavorite(game)}>
                      <Heart
                        className={cn(
                          'h-3.5 w-3.5 opacity-80',
                          game.isFavorite && 'fill-current'
                        )}
                        strokeWidth={1.85}
                      />
                      <span>
                        {game.isFavorite
                          ? t.toolbar.removeFromFavorites
                          : t.toolbar.addToFavorites}
                      </span>
                    </DropdownMenuItem>
                    {(onQuickProgress || onUpdate) && (
                      <DropdownMenuItem
                        onSelect={() => {
                          if (onQuickProgress) {
                            onQuickProgress(game);
                            return;
                          }
                          if (!onUpdate) return;
                          if (isAnime) {
                            void onUpdate(game.id, {
                              episodesWatched: Math.min(
                                game.totalEpisodes ?? 99999,
                                (game.episodesWatched ?? 0) + 1
                              ),
                            });
                          } else {
                            void onUpdate(game.id, {
                              hoursPlayed: Math.min(99999, game.hoursPlayed + 1),
                            });
                          }
                        }}
                      >
                        <Clock className="h-3.5 w-3.5 opacity-80" strokeWidth={1.85} />
                        <span>
                          {isAnime
                            ? t.media.addOneEpisode
                            : t.gameActions.addOneHour}
                        </span>
                      </DropdownMenuItem>
                    )}
                    {isAnime && onManageDriveFolder && (
                      <>
                        <DropdownMenuSeparator />
                        {driveMatch && (
                          <DropdownMenuItem
                            onSelect={() => onManageDriveFolder(game, 'watch')}
                          >
                            <Play className="h-3.5 w-3.5 opacity-80" strokeWidth={1.85} />
                            <span>
                              {isPt ? 'Assistir no Drive' : 'Watch on Drive'}
                            </span>
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem
                          data-testid={`card-drive-folder-action-${game.id}`}
                          onSelect={() => onManageDriveFolder(game, 'browse')}
                        >
                          <FolderCog className="h-3.5 w-3.5 opacity-80" strokeWidth={1.85} />
                          <span>
                            {driveMatch
                              ? isPt
                                ? 'Trocar pasta no Drive…'
                                : 'Change Drive Folder…'
                              : isPt
                                ? 'Vincular pasta do Drive…'
                                : 'Link Drive Folder…'}
                          </span>
                        </DropdownMenuItem>
                        {driveMatch?.isExplicitlyLinked && onUnlinkDriveFolder && (
                          <DropdownMenuItem
                            onSelect={() => onUnlinkDriveFolder(game)}
                          >
                            <Unlink className="h-3.5 w-3.5 opacity-80" strokeWidth={1.85} />
                            <span>
                              {isPt
                                ? 'Desvincular pasta do Drive'
                                : 'Unlink Drive Folder'}
                            </span>
                          </DropdownMenuItem>
                        )}
                      </>
                    )}
                    {onRequestDelete && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          destructive
                          onSelect={() => onRequestDelete(game)}
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.85} />
                          <span>
                            {isAnime ? t.media.deleteAnime : t.toolbar.deleteGame}
                          </span>
                        </DropdownMenuItem>
                      </>
                    )}
                    </DropdownMenuContent>
                  )}
                </DropdownMenu>
              )}
            </div>

            <p className="truncate text-[12px] leading-snug text-[var(--text-secondary)]">
              <span>{primarySubtitle}</span>
              <span aria-hidden="true" className="mx-1 text-[var(--text-tertiary)]">
                ·
              </span>
              <span>{localizedGenre}</span>
            </p>

            <div className="flex items-center justify-between gap-2 pt-0.5 text-[11.5px]">
              <span className={cn('truncate', statusInfo.textClass)}>
                {localizedStatus.shortLabel}
              </span>

              <span className="inline-flex items-center gap-1 text-[var(--text-secondary)] tabular-nums shrink-0">
                {isAnime && highlightMalScore && formatMalScore(malScore) ? (
                  <span
                    data-testid={`card-mal-score-${game.id}`}
                    className="font-medium text-[var(--text-primary)]"
                  >
                    MAL {formatMalScore(malScore)}
                  </span>
                ) : isAnime && (game.episodesWatched ?? 0) > 0 && game.totalEpisodes ? (
                  <span className="text-[var(--text-tertiary)]">
                    {game.episodesWatched}/{game.totalEpisodes} {t.media.episodesShort}
                  </span>
                ) : game.rating !== null && game.rating > 0 ? (
                  <>
                    <Star
                      className="h-3 w-3 fill-[var(--favorite)] text-[var(--favorite)]"
                      strokeWidth={1.5}
                    />
                    <span className="font-medium text-[var(--text-primary)]">
                      {game.rating}
                    </span>
                  </>
                ) : (
                  <span className="text-[var(--text-tertiary)]">
                    {isAnime && game.totalEpisodes
                      ? `${game.totalEpisodes} ${t.media.episodesShort}`
                      : game.hoursPlayed > 0
                        ? `${game.hoursPlayed} ${t.sidebar.hoursShort}`
                        : `${game.releaseYear}`}
                  </span>
                )}
              </span>
            </div>

            {isAnime && watchDate && (
              <p
                data-testid={`card-watch-date-${game.id}`}
                className="truncate text-[11px] leading-tight text-[var(--text-tertiary)] tabular-nums"
              >
                {formatAnimeCardWatchDate(watchDate, locale)}
              </p>
            )}

            {showDriveFolderCaption && driveMatch && (
              <button
                type="button"
                onClick={() => onManageDriveFolder?.(game, 'browse')}
                data-testid={`card-drive-caption-${game.id}`}
                title={driveMatch.folderName}
                className="flex w-full items-center gap-1.5 pt-0.5 text-left text-[11.5px] text-[var(--text-tertiary)] hover:text-[var(--accent)] transition-colors cursor-pointer"
              >
                <Folder className="h-3 w-3 shrink-0 opacity-80" strokeWidth={1.9} />
                <span className="truncate">{driveMatch.folderName}</span>
              </button>
            )}
          </div>
        </article>
      </ContextMenuTrigger>

      {contextMenuMounted && (
        <ContextMenuContent
          aria-label={format(t.sidebar.optionsFor, { label: game.title })}
        >
        <ContextMenuItem onSelect={() => onSelect(game)}>
          <Eye className="h-3.5 w-3.5 shrink-0 opacity-80" strokeWidth={1.85} />
          <span>{format(t.gameActions.viewGame, { title: game.title })}</span>
        </ContextMenuItem>

        {onQuickLook && (
          <ContextMenuItem onSelect={() => onQuickLook(game)}>
            <Sparkles className="h-3.5 w-3.5 shrink-0 opacity-80" strokeWidth={1.85} />
            <span>{isPt ? 'Visualização rápida' : 'Quick Look'}</span>
          </ContextMenuItem>
        )}

        {onEdit && (
          <ContextMenuItem onSelect={() => onEdit(game)}>
            <Pencil className="h-3.5 w-3.5 shrink-0 opacity-80" strokeWidth={1.85} />
            <span>{t.toolbar.editDetails}</span>
          </ContextMenuItem>
        )}

        <ContextMenuSeparator />

        <ContextMenuItem onSelect={() => onToggleFavorite(game)}>
          <Heart
            className={cn(
              'h-3.5 w-3.5 shrink-0 opacity-80',
              game.isFavorite && 'fill-current'
            )}
            strokeWidth={1.85}
          />
          <span>
            {game.isFavorite
              ? t.toolbar.removeFromFavorites
              : t.toolbar.addToFavorites}
          </span>
        </ContextMenuItem>

        {onUpdate && (
          <>
            <ContextMenuSub>
              <ContextMenuSubTrigger>
                <Sparkles className="h-3.5 w-3.5 shrink-0 opacity-80" strokeWidth={1.85} />
                <span>{t.gameActions.changeStatus}</span>
              </ContextMenuSubTrigger>
              <ContextMenuSubContent>
                <ContextMenuRadioGroup
                  value={game.status}
                  onValueChange={(value) =>
                    void onUpdate(game.id, { status: value as GameStatus })
                  }
                >
                  {GAME_STATUS_LIST.map((status) => (
                    <ContextMenuRadioItem key={status} value={status}>
                      <span>
                        {(isAnime ? t.animeStatuses : t.statuses)[status].label}
                      </span>
                    </ContextMenuRadioItem>
                  ))}
                </ContextMenuRadioGroup>
              </ContextMenuSubContent>
            </ContextMenuSub>

            <ContextMenuSub>
              <ContextMenuSubTrigger>
                <Star className="h-3.5 w-3.5 shrink-0 opacity-80" strokeWidth={1.85} />
                <span>{t.gameActions.rating}</span>
              </ContextMenuSubTrigger>
              <ContextMenuSubContent>
                <ContextMenuRadioGroup
                  value={
                    game.rating !== null && game.rating > 0
                      ? String(game.rating)
                      : ''
                  }
                  onValueChange={(value) =>
                    void onUpdate(game.id, {
                      rating: value ? Number(value) : null,
                    })
                  }
                >
                  {[5, 4, 3, 2, 1].map((stars) => (
                    <ContextMenuRadioItem key={stars} value={String(stars)}>
                      <span className="tabular-nums">
                        {stars}{' '}
                        {stars === 1
                          ? t.gameActions.starsSingular
                          : t.gameActions.starsPlural}
                      </span>
                    </ContextMenuRadioItem>
                  ))}
                </ContextMenuRadioGroup>
                {game.rating !== null && game.rating > 0 && (
                  <>
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      onSelect={() => void onUpdate(game.id, { rating: null })}
                    >
                      <span>{t.gameActions.removeRating}</span>
                    </ContextMenuItem>
                  </>
                )}
              </ContextMenuSubContent>
            </ContextMenuSub>

            <ContextMenuItem
              onSelect={() => {
                if (onQuickProgress) {
                  onQuickProgress(game);
                  return;
                }
                if (isAnime) {
                  void onUpdate(game.id, {
                    episodesWatched: Math.min(
                      game.totalEpisodes ?? 99999,
                      (game.episodesWatched ?? 0) + 1
                    ),
                  });
                } else {
                  void onUpdate(game.id, {
                    hoursPlayed: Math.min(99999, game.hoursPlayed + 1),
                  });
                }
              }}
            >
              <Clock className="h-3.5 w-3.5 shrink-0 opacity-80" strokeWidth={1.85} />
              <span>
                {isAnime ? t.media.addOneEpisode : t.gameActions.addOneHour}
              </span>
            </ContextMenuItem>
            {!isAnime && onStartSession && (
              <ContextMenuItem onSelect={() => onStartSession(game)}>
                <Timer className="h-3.5 w-3.5 shrink-0 opacity-80" strokeWidth={1.85} />
                <span>
                  {isPt ? 'Iniciar sessão de jogo' : 'Start Play Session'}
                </span>
              </ContextMenuItem>
            )}
          </>
        )}

        <ContextMenuSeparator />

        {onFilterPlatform && (
          <ContextMenuItem onSelect={() => onFilterPlatform(game.platform)}>
            <Filter className="h-3.5 w-3.5 shrink-0 opacity-80" strokeWidth={1.85} />
            <span className="truncate">{game.platform}</span>
          </ContextMenuItem>
        )}

        {onFilterGenre && (
          <ContextMenuItem onSelect={() => onFilterGenre(game.genre)}>
            <Tag className="h-3.5 w-3.5 shrink-0 opacity-80" strokeWidth={1.85} />
            <span className="truncate">{localizedGenre}</span>
          </ContextMenuItem>
        )}

        {customCollections.length > 0 && onToggleCustomCollection && (
          <ContextMenuSub>
            <ContextMenuSubTrigger>
              <FolderPlus className="h-3.5 w-3.5 shrink-0 opacity-80" strokeWidth={1.85} />
              <span>{t.customLists.addToListSub}</span>
            </ContextMenuSubTrigger>
            <ContextMenuSubContent>
              {customCollections.map((col) => {
                const inList = col.itemIds.includes(game.id);
                return (
                  <ContextMenuItem
                    key={col.id}
                    onSelect={() => onToggleCustomCollection(col.id, game.id)}
                  >
                    <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                      {inList && <Check className="h-3.5 w-3.5 text-[var(--accent)]" strokeWidth={2.4} />}
                    </span>
                    <span className="truncate max-w-[160px]">{col.name}</span>
                  </ContextMenuItem>
                );
              })}
            </ContextMenuSubContent>
          </ContextMenuSub>
        )}

        <ContextMenuItem onSelect={handleCopyTitle}>
          <Copy className="h-3.5 w-3.5 shrink-0 opacity-80" strokeWidth={1.85} />
          <span>{t.gameActions.copyTitle}</span>
        </ContextMenuItem>

        {isAnime && onManageDriveFolder && (
          <>
            <ContextMenuSeparator />
            {driveMatch && (
              <ContextMenuItem onSelect={() => onManageDriveFolder(game, 'watch')}>
                <Play className="h-3.5 w-3.5 shrink-0 opacity-80" strokeWidth={1.85} />
                <span>{isPt ? 'Assistir no Drive' : 'Watch on Drive'}</span>
              </ContextMenuItem>
            )}
            <ContextMenuItem onSelect={() => onManageDriveFolder(game, 'browse')}>
              <FolderCog className="h-3.5 w-3.5 shrink-0 opacity-80" strokeWidth={1.85} />
              <span>
                {driveMatch
                  ? isPt
                    ? 'Trocar pasta no Drive…'
                    : 'Change Drive Folder…'
                  : isPt
                    ? 'Vincular pasta do Drive…'
                    : 'Link Drive Folder…'}
              </span>
            </ContextMenuItem>
            {driveMatch?.isExplicitlyLinked && onUnlinkDriveFolder && (
              <ContextMenuItem onSelect={() => onUnlinkDriveFolder(game)}>
                <Unlink className="h-3.5 w-3.5 shrink-0 opacity-80" strokeWidth={1.85} />
                <span>
                  {isPt ? 'Desvincular pasta do Drive' : 'Unlink Drive Folder'}
                </span>
              </ContextMenuItem>
            )}
          </>
        )}

        {onRequestDelete && (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem
              destructive
              onSelect={() => onRequestDelete(game)}
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.85} />
              <span>
                {isAnime ? t.media.deleteAnime : t.toolbar.deleteGame}
              </span>
            </ContextMenuItem>
          </>
        )}
        </ContextMenuContent>
      )}
    </ContextMenu>
  );
});

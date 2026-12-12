import { memo, useState } from 'react';
import {
  Clock,
  Copy,
  Eye,
  Filter,
  Folder,
  FolderCog,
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
import { FavoriteToggleButton } from '@/src/components/FavoriteToggleButton';
import { GameCover } from '@/src/components/GameCover';
import { QuickEpisodeControl } from '@/src/components/QuickEpisodeControl';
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
import { useI18n } from '@/src/hooks/useI18n';
import { cn } from '@/src/lib/utils';

interface GameListRowDriveInfo {
  folderName: string;
  isExplicitlyLinked: boolean;
}

interface GameListRowProps {
  game: GameItem;
  index?: number;
  malScore?: number | null;
  highlightMalScore?: boolean;
  driveMatch?: GameListRowDriveInfo | null;
  showDriveFolderCaption?: boolean;
  onSelect: (game: GameItem) => void;
  onToggleFavorite: (game: GameItem) => void;
  onEdit?: (game: GameItem) => void;
  onUpdate?: (
    gameId: number,
    patch: Partial<GameFormInput>
  ) => Promise<GameItem | null> | void;
  onQuickProgress?: (game: GameItem) => void;
  onSetEpisodeProgress?: (game: GameItem, targetEpisodes: number) => void;
  onStartSession?: (game: GameItem) => void;
  onQuickLook?: (game: GameItem) => void;
  onRequestDelete?: (game: GameItem) => void;
  onFilterPlatform?: (platform: string) => void;
  onFilterGenre?: (genre: string) => void;
  onManageDriveFolder?: (game: GameItem, mode: 'watch' | 'browse') => void;
  onUnlinkDriveFolder?: (game: GameItem) => void;
  onDragStartItem?: (game: GameItem, event: React.DragEvent) => void;
  onDragEndItem?: () => void;
}

export const GameListRow = memo(function GameListRow({
  game,
  malScore,
  highlightMalScore = false,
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
  onDragStartItem,
  onDragEndItem,
}: GameListRowProps) {
  const { locale, t, format, translateGenre } = useI18n();
  const isPt = locale === 'pt-BR';
  const [contextMenuMounted, setContextMenuMounted] = useState(false);
  const [dropdownMounted, setDropdownMounted] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const isAnime = game.mediaType === 'anime';
  const statusInfo = STATUS_META[game.status];
  const localizedStatus = isAnime
    ? t.animeStatuses[game.status]
    : t.statuses[game.status];
  const localizedGenre = translateGenre(game.genre);

  const handleCopyTitle = () => {
    try {
      void navigator.clipboard?.writeText(game.title);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <ContextMenu
      onOpenChange={(open) => {
        if (open && !contextMenuMounted) setContextMenuMounted(true);
      }}
    >
      <ContextMenuTrigger asChild>
        <div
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
          className={cn(
            'replay-list-row-divider group grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1.7fr)_148px_108px_138px_70px_96px] items-center gap-3 sm:gap-4 rounded-[11px] px-3 py-2.5 transition-[background-color,opacity] duration-150 hover:bg-[var(--bg-hover)]',
            isDragging && 'opacity-50'
          )}
        >
          {/* Cover thumbnail + Title + Studio */}
          <button
            type="button"
            onClick={() => onSelect(game)}
            onKeyDown={(e) => {
              if (e.key === ' ' && onQuickLook) {
                e.preventDefault();
                onQuickLook(game);
              }
            }}
            aria-label={format(t.gameActions.openDetailsOf, { title: game.title })}
            className="flex min-w-0 items-center gap-3.5 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded-[8px]"
          >
            <div className="w-[40px] shrink-0">
              <GameCover
                title={game.title}
                developer={game.developer}
                releaseYear={game.releaseYear}
                coverUrl={game.coverUrl}
                accentTone={game.accentTone}
                compact
                className="rounded-[7px]"
              />
            </div>
            <div className="min-w-0">
              <p className="truncate text-[14px] font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                {game.title}
              </p>
              <p className="truncate text-[12px] text-[var(--text-secondary)]">
                <span>{game.developer}</span>
                <span aria-hidden="true" className="mx-1.5 text-[var(--text-tertiary)]">
                  ·
                </span>
                <span className="tabular-nums">{game.releaseYear}</span>
                {showDriveFolderCaption && driveMatch && (
                  <>
                    <span aria-hidden="true" className="mx-1.5 text-[var(--text-tertiary)]">
                      ·
                    </span>
                    <span className="inline-flex items-center gap-1 text-[var(--text-tertiary)]">
                      <Folder className="inline h-3 w-3 shrink-0" strokeWidth={1.85} />
                      {driveMatch.folderName}
                    </span>
                  </>
                )}
              </p>
            </div>
          </button>

          {/* Platform & Genre (clean genre-first for MAL-imported anime) */}
          <div className="hidden sm:block min-w-0">
            {isAnime &&
            game.platform.trim().toLowerCase() === 'myanimelist' ? (
              <p className="truncate text-[12.5px] text-[var(--text-primary)]/90">
                {localizedGenre}
              </p>
            ) : (
              <>
                <p className="truncate text-[12.5px] text-[var(--text-primary)]/90">
                  {game.platform}
                </p>
                <p className="truncate text-[11.5px] text-[var(--text-tertiary)]">
                  {localizedGenre}
                </p>
              </>
            )}
          </div>

          {/* Status */}
          <div className={cn('hidden sm:block truncate text-[12.5px]', statusInfo.textClass)}>
            {localizedStatus.shortLabel}
          </div>

          {/* Hours or Episodes + Apple QuickEpisodeControl on active anime */}
          <div className="hidden sm:flex items-center justify-end gap-2 text-right text-[12.5px] text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
            <span className="whitespace-nowrap">
              {isAnime
                ? game.totalEpisodes
                  ? `${game.episodesWatched ?? 0}/${game.totalEpisodes} ${t.media.episodesShort}`
                  : (game.episodesWatched ?? 0) > 0
                    ? `${game.episodesWatched} ${t.media.episodesShort}`
                    : '—'
                : game.hoursPlayed > 0
                  ? `${game.hoursPlayed} ${t.sidebar.hoursShort}`
                  : '—'}
            </span>
            {isAnime &&
              game.status === 'playing' &&
              (onSetEpisodeProgress || onQuickProgress) && (
                <QuickEpisodeControl
                  anime={game}
                  variant="inline"
                  testIdPrefix="list"
                  align="end"
                  side="bottom"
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
                />
              )}
          </div>

          {/* Rating */}
          <div className="hidden sm:flex items-center justify-end gap-1 text-[12.5px] tabular-nums">
            {isAnime && highlightMalScore && formatMalScore(malScore) ? (
              <span className="font-medium text-[var(--text-primary)]">
                {formatMalScore(malScore)}
              </span>
            ) : game.rating !== null && game.rating > 0 ? (
              <>
                <Star
                  className="h-3.5 w-3.5 fill-[var(--favorite)] text-[var(--favorite)]"
                  strokeWidth={1.6}
                />
                <span className="font-medium text-[var(--text-primary)]">
                  {game.rating}
                </span>
              </>
            ) : (
              <span className="text-[var(--text-tertiary)]">—</span>
            )}
          </div>

          {/* Right Quick Actions (Quick Look + Favorite + ···) */}
          <div className="flex items-center justify-end gap-0.5 shrink-0">
            {onQuickLook && (
              <button
                type="button"
                data-testid={`game-row-quicklook-${game.id}`}
                onClick={() => onQuickLook(game)}
                aria-label={`${isPt ? 'Visualização rápida' : 'Quick Look'}: ${game.title}`}
                title={`${isPt ? 'Visualização rápida' : 'Quick Look'} (Space)`}
                className="hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-tertiary)] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-[opacity,background-color,color] duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <Eye className="h-3.5 w-3.5" strokeWidth={1.9} />
              </button>
            )}
            <FavoriteToggleButton
              isFavorite={game.isFavorite}
              onToggle={() => onToggleFavorite(game)}
              variant="row"
              testId={`game-row-favorite-${game.id}`}
              ariaLabel={
                game.isFavorite
                  ? format(t.gameActions.unfavoriteGame, { title: game.title })
                  : format(t.gameActions.favoriteGame, { title: game.title })
              }
            />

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
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-tertiary)] opacity-60 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-[opacity,background-color,color] duration-150 cursor-pointer"
                >
                  <MoreHorizontal className="h-4 w-4" strokeWidth={1.9} />
                </button>
              </DropdownMenuTrigger>
              {dropdownMounted && (
                <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => onSelect(game)}>
                  <Eye className="h-3.5 w-3.5 opacity-80" strokeWidth={1.85} />
                  <span>{format(t.gameActions.viewGame, { title: game.title })}</span>
                </DropdownMenuItem>
                {onQuickLook && (
                  <DropdownMenuItem onSelect={() => onQuickLook(game)}>
                    <Sparkles className="h-3.5 w-3.5 opacity-80" strokeWidth={1.85} />
                    <span>{isPt ? 'Visualização rápida' : 'Quick Look'}</span>
                  </DropdownMenuItem>
                )}
                {onEdit && (
                  <DropdownMenuItem onSelect={() => onEdit(game)}>
                    <Pencil className="h-3.5 w-3.5 opacity-80" strokeWidth={1.85} />
                    <span>{t.toolbar.editDetails}</span>
                  </DropdownMenuItem>
                )}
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
                      {isAnime ? t.media.addOneEpisode : t.gameActions.addOneHour}
                    </span>
                  </DropdownMenuItem>
                )}
                {!isAnime && onStartSession && (
                  <DropdownMenuItem onSelect={() => onStartSession(game)}>
                    <Timer className="h-3.5 w-3.5 opacity-80" strokeWidth={1.85} />
                    <span>
                      {isPt ? 'Iniciar sessão de jogo' : 'Start Play Session'}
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
                        <span>{isPt ? 'Assistir no Drive' : 'Watch on Drive'}</span>
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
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
          </div>
        </div>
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
          </>
        )}
        {!isAnime && onStartSession && (
          <ContextMenuItem onSelect={() => onStartSession(game)}>
            <Timer className="h-3.5 w-3.5 shrink-0 opacity-80" strokeWidth={1.85} />
            <span>
              {isPt ? 'Iniciar sessão de jogo' : 'Start Play Session'}
            </span>
          </ContextMenuItem>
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

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowUpDown,
  Check,
  EyeOff,
  LayoutGrid,
  List,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react';
import { AnimatePresence, LayoutGroup, MotionConfig, motion } from 'motion/react';
import { AuthProvider, useAuth } from '@/src/hooks/useAuth';
import { I18nProvider, useI18n } from '@/src/hooks/useI18n';
import { useTheme } from '@/src/hooks/useTheme';
import { useLibrary } from '@/src/hooks/useLibrary';
import { useAppUpdater } from '@/src/hooks/useAppUpdater';
import { Sidebar } from '@/src/components/Sidebar';
import { MobileTabBar } from '@/src/components/MobileTabBar';
import { WindowTitlebar } from '@/src/components/WindowTitlebar';
import { Toolbar, type LibraryViewMode } from '@/src/components/Toolbar';
import { GameCard } from '@/src/components/GameCard';
import { GameListRow } from '@/src/components/GameListRow';
import { GameDetailView } from '@/src/components/GameDetailView';
import { GameFormDialog } from '@/src/components/GameFormDialog';
import { ImportExportDialog } from '@/src/components/ImportExportDialog';
import { ProfileDrawer } from '@/src/components/ProfileDrawer';
import { UpdateDialog } from '@/src/components/UpdateDialog';
import { Button } from '@/src/components/ui/button';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '@/src/components/ui/context-menu';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/src/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/src/components/ui/select';
import {
  computeCollectionCounts,
  filterAndSortGames,
  getDistinctValues,
  getItemMediaType,
  type GameFormInput,
  type GameItem,
  type MediaType,
  type SidebarCollection,
  type SortOption,
} from '@/src/lib/games-logic';
import { shouldShowCustomTrafficLights } from '@/src/lib/api';
import { APPLE_EASE, APPLE_TRANSITION_FAST } from '@/src/lib/motion';

const LIBRARY_PAGE_SIZE = 48;

function ReplayShell() {
  const { t, format, translateGenre } = useI18n();
  const {
    theme,
    toggleTheme,
    reduceTransparency,
    toggleReduceTransparency,
  } = useTheme();
  const updater = useAppUpdater();
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const {
    user,
    authLoading,
    authError,
    signInWithGoogle,
    signOut,
    clearAuthError,
  } = useAuth();
  const {
    games,
    loading,
    error,
    addGame,
    updateGame,
    deleteGame,
    importGames,
    exportLibraryJson,
    exportLibraryCsv,
  } = useLibrary();

  const [activeMediaType, setActiveMediaType] = useState<MediaType>(() => {
    if (typeof window === 'undefined') return 'game';
    try {
      return window.localStorage.getItem('replay_media_type') === 'anime'
        ? 'anime'
        : 'game';
    } catch {
      return 'game';
    }
  });
  const [activeCollection, setActiveCollection] =
    useState<SidebarCollection>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [platformFilter, setPlatformFilter] = useState('all');
  const [genreFilter, setGenreFilter] = useState('all');
  const [sortBy, setSortBy] = useState<SortOption>('updated');

  const [selectedGameId, setSelectedGameId] = useState<number | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formPreset, setFormPreset] = useState<Partial<GameFormInput> | null>(null);
  const [importExportOpen, setImportExportOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [editingGame, setEditingGame] = useState<GameItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<GameItem | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem('replay_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [viewMode, setViewMode] = useState<LibraryViewMode>(() => {
    if (typeof window === 'undefined') return 'grid';
    try {
      return window.localStorage.getItem('replay_view_mode') === 'list'
        ? 'list'
        : 'grid';
    } catch {
      return 'grid';
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(
        'replay_sidebar_collapsed',
        String(sidebarCollapsed)
      );
    } catch {
      // Ignore storage errors
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    try {
      window.localStorage.setItem('replay_view_mode', viewMode);
    } catch {
      // Ignore storage errors
    }
  }, [viewMode]);

  useEffect(() => {
    try {
      window.localStorage.setItem('replay_media_type', activeMediaType);
    } catch {
      // Ignore storage errors
    }
  }, [activeMediaType]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === '\\') {
        e.preventDefault();
        setSidebarCollapsed((prev) => !prev);
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSelectedGameId(null);
        window.requestAnimationFrame(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        });
        return;
      }

      const target = e.target as HTMLElement | null;
      const isEditable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target?.isContentEditable;

      if (e.key === '/' && !isEditable && !formOpen && !importExportOpen) {
        e.preventDefault();
        setSelectedGameId(null);
        window.requestAnimationFrame(() => {
          searchInputRef.current?.focus();
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [formOpen, importExportOpen]);

  const mediaScopedItems = useMemo(
    () => games.filter((item) => getItemMediaType(item) === activeMediaType),
    [games, activeMediaType]
  );

  const counts = useMemo(
    () => computeCollectionCounts(mediaScopedItems),
    [mediaScopedItems]
  );
  const platforms = useMemo(
    () => getDistinctValues(mediaScopedItems, 'platform'),
    [mediaScopedItems]
  );
  const genres = useMemo(
    () => getDistinctValues(mediaScopedItems, 'genre'),
    [mediaScopedItems]
  );

  const visibleGames = useMemo(
    () =>
      filterAndSortGames(mediaScopedItems, {
        collection: activeCollection,
        query: searchQuery,
        platform: platformFilter,
        genre: genreFilter,
        sortBy,
        mediaType: activeMediaType,
      }),
    [
      mediaScopedItems,
      activeCollection,
      searchQuery,
      platformFilter,
      genreFilter,
      sortBy,
      activeMediaType,
    ]
  );

  const [visibleLimit, setVisibleLimit] = useState(LIBRARY_PAGE_SIZE);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setVisibleLimit(LIBRARY_PAGE_SIZE);
  }, [
    activeMediaType,
    activeCollection,
    platformFilter,
    genreFilter,
    sortBy,
    searchQuery,
  ]);

  const pagedGames = useMemo(
    () => visibleGames.slice(0, visibleLimit),
    [visibleGames, visibleLimit]
  );
  const hasMoreGames = visibleGames.length > pagedGames.length;

  useEffect(() => {
    if (!hasMoreGames) return;
    const node = loadMoreSentinelRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleLimit((prev) =>
            Math.min(visibleGames.length, prev + LIBRARY_PAGE_SIZE)
          );
        }
      },
      { rootMargin: '480px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMoreGames, visibleGames.length, viewMode, selectedGameId]);

  const selectedGame = useMemo(
    () => games.find((item) => item.id === selectedGameId) ?? null,
    [games, selectedGameId]
  );

  const isAnimeMedia = activeMediaType === 'anime';
  const collectionLabels = isAnimeMedia ? t.animeCollections : t.collections;
  const sortLabels = isAnimeMedia ? t.animeSort : t.sort;

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    platformFilter !== 'all' ||
    genreFilter !== 'all' ||
    activeCollection !== 'all';

  const handleSelectMediaType = (nextMedia: MediaType) => {
    setActiveMediaType(nextMedia);
    setSelectedGameId(null);
    setPlatformFilter('all');
    setGenreFilter('all');
    setSearchQuery('');
  };

  const handleSelectCollection = (collection: SidebarCollection) => {
    setActiveCollection(collection);
    setSelectedGameId(null);
  };

  const handleClearFilters = () => {
    setSearchQuery('');
    setPlatformFilter('all');
    setGenreFilter('all');
    setActiveCollection('all');
  };

  const handleOpenNewGame = () => {
    setEditingGame(null);
    setFormPreset(null);
    setFormOpen(true);
  };

  const handleOpenNewGameWithPreset = (preset: Partial<GameFormInput>) => {
    setEditingGame(null);
    setFormPreset(preset);
    setFormOpen(true);
  };

  const handleOpenEditGame = (game: GameItem) => {
    setEditingGame(game);
    setFormPreset(null);
    setFormOpen(true);
  };

  const handleSaveForm = async (input: GameFormInput) => {
    if (editingGame) {
      await updateGame(editingGame.id, input);
    } else {
      const created = await addGame(input);
      if (selectedGameId !== null) {
        setSelectedGameId(created.id);
      }
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const idToDelete = deleteTarget.id;
    await deleteGame(idToDelete);
    setDeleteTarget(null);
    if (selectedGameId === idToDelete) {
      setSelectedGameId(null);
    }
  };

  const hasCustomTitlebar = shouldShowCustomTrafficLights();

  return (
    <LayoutGroup>
      <div
        className={
          hasCustomTitlebar
            ? 'flex h-dvh w-full flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]'
            : 'flex min-h-dvh w-full flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]'
        }
      >
        <WindowTitlebar
          subtitle={selectedGame?.title ?? null}
          updateAvailableVersion={updater.availableUpdate?.version ?? null}
          updateDownloading={
            updater.status === 'downloading' || updater.status === 'ready'
          }
          updateDownloadPercent={updater.downloadProgress.percent}
          onOpenUpdateDialog={() => updater.setDialogOpen(true)}
        />

        <div
          className={
            hasCustomTitlebar
              ? 'flex flex-1 min-h-0 min-w-0 w-full overflow-y-auto items-start'
              : 'flex flex-1 min-w-0 w-full'
          }
        >
          <Sidebar
            collapsed={sidebarCollapsed}
            onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
            activeMediaType={activeMediaType}
            onSelectMediaType={handleSelectMediaType}
            activeCollection={activeCollection}
            onSelectCollection={handleSelectCollection}
            counts={counts}
            theme={theme}
            onToggleTheme={toggleTheme}
            onOpenImportExport={() => setImportExportOpen(true)}
            onOpenNewGameWithPreset={(preset) =>
              handleOpenNewGameWithPreset({
                ...preset,
                mediaType: activeMediaType,
              })
            }
          />

          <div className="flex min-w-0 flex-1 flex-col">
            <Toolbar
              sidebarCollapsed={sidebarCollapsed}
              onToggleSidebar={() => setSidebarCollapsed((prev) => !prev)}
              activeMediaType={activeMediaType}
              onSelectMediaType={handleSelectMediaType}
              activeCollection={activeCollection}
              resultCount={visibleGames.length}
              viewMode={viewMode}
              onViewModeChange={setViewMode}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              searchInputRef={searchInputRef}
              onOpenNewGame={handleOpenNewGame}
              onOpenImportExport={() => setImportExportOpen(true)}
              onOpenProfile={() => setProfileOpen(true)}
              theme={theme}
              onToggleTheme={toggleTheme}
              reduceTransparency={reduceTransparency}
              onToggleReduceTransparency={toggleReduceTransparency}
              user={user}
              authLoading={authLoading}
              onSignIn={signInWithGoogle}
              onSignOut={signOut}
              onSelectCollection={handleSelectCollection}
              selectedGame={selectedGame}
              onBackToLibrary={() => setSelectedGameId(null)}
              onToggleFavoriteSelected={
                selectedGame
                  ? () =>
                      void updateGame(selectedGame.id, {
                        isFavorite: !selectedGame.isFavorite,
                      })
                  : undefined
              }
              onEditSelected={
                selectedGame ? () => handleOpenEditGame(selectedGame) : undefined
              }
              onRequestDeleteSelected={
                selectedGame ? () => setDeleteTarget(selectedGame) : undefined
              }
              updateAvailableVersion={
                updater.isDesktopTauri
                  ? updater.availableUpdate?.version ?? null
                  : null
              }
              onCheckForUpdates={
                updater.isDesktopTauri
                  ? () => void updater.checkForUpdates({ manual: true })
                  : undefined
              }
            />

          <main className="flex-1">
            {(error || authError) && (
              <div className="mx-auto max-w-[1440px] px-4 sm:px-7 lg:px-8 pt-4">
                <div
                  role="alert"
                  className="flex items-center justify-between gap-3 rounded-xl border border-[var(--danger)]/25 bg-[var(--danger)]/10 px-4 py-2.5 text-[13px] text-[var(--danger)]"
                >
                  <span>{error || authError}</span>
                  {authError && (
                    <button
                      type="button"
                      onClick={clearAuthError}
                      aria-label={t.library.closeNotice}
                      className="rounded-md p-1 hover:bg-[var(--danger)]/10 cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            )}

            <AnimatePresence mode="wait" initial={false}>
              {selectedGame ? (
                <GameDetailView
                  key={`detail-${selectedGame.id}`}
                  game={selectedGame}
                  allGames={games}
                  onUpdate={updateGame}
                  onEdit={() => handleOpenEditGame(selectedGame)}
                  onRequestDelete={() => setDeleteTarget(selectedGame)}
                />
              ) : (
                <motion.div
                  key="library-view"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={APPLE_TRANSITION_FAST}
                >
                  <ContextMenu>
                    <ContextMenuTrigger asChild>
                      <div className="mx-auto w-full min-h-[calc(100dvh-68px)] max-w-[1440px] px-4 sm:px-7 lg:px-8 pt-1 sm:pt-2 pb-28 lg:pb-16 space-y-5 sm:space-y-7">
                        {/* Mobile Search Input (16px prevents iOS Safari auto-zoom) */}
                        <div className="relative md:hidden">
                          <Search
                            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-tertiary)]"
                            strokeWidth={1.85}
                          />
                          <input
                            type="search"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder={
                              isAnimeMedia
                                ? t.media.searchAnimePlaceholder
                                : t.toolbar.searchPlaceholder
                            }
                            aria-label={t.toolbar.searchAria}
                            className="h-10 w-full rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] pl-10 pr-10 text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:bg-[var(--bg-surface)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/25 focus-visible:outline-none"
                          />
                          {searchQuery && (
                            <button
                              type="button"
                              onClick={() => setSearchQuery('')}
                              aria-label={t.toolbar.clearSearch}
                              className="absolute right-2.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full bg-[var(--text-tertiary)]/20 text-[var(--text-secondary)]"
                            >
                              <X className="h-3.5 w-3.5" strokeWidth={2.3} />
                            </button>
                          )}
                        </div>

                        {/* Apple Music-Style Content Header + Compact macOS 27 Popup Controls */}
                        <div className="flex flex-col gap-3.5 sm:flex-row sm:items-end sm:justify-between">
                          <div className="hidden lg:flex items-baseline gap-2.5 min-w-0">
                            <AnimatePresence mode="wait" initial={false}>
                              <motion.h1
                                key={`${activeMediaType}-${activeCollection}`}
                                initial={{ opacity: 0, y: 5 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -4 }}
                                transition={{ duration: 0.16, ease: APPLE_EASE }}
                                className="apple-display truncate text-[32px] font-bold leading-[1.12] tracking-[-0.03em] text-[var(--text-primary)]"
                              >
                                {collectionLabels[activeCollection]}
                              </motion.h1>
                            </AnimatePresence>
                            <span className="text-[15px] font-medium text-[var(--text-tertiary)] tabular-nums shrink-0">
                              {visibleGames.length}
                            </span>
                          </div>

                          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 pb-0.5 sm:mx-0 sm:px-0 sm:pb-0 sm:overflow-visible sm:flex-wrap sm:justify-end">
                            <div className="shrink-0 sm:w-[144px]">
                              <Select
                                value={platformFilter}
                                onValueChange={setPlatformFilter}
                              >
                                <SelectTrigger
                                  aria-label={
                                    isAnimeMedia
                                      ? t.media.filterService
                                      : t.library.filterPlatform
                                  }
                                  className={
                                    platformFilter !== 'all'
                                      ? 'border-[var(--accent)]/40 bg-[var(--bg-active)] text-[var(--accent)]'
                                      : undefined
                                  }
                                >
                                  <SelectValue
                                    placeholder={
                                      isAnimeMedia
                                        ? t.media.serviceLabel
                                        : t.library.platformPlaceholder
                                    }
                                  />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="all">
                                    {isAnimeMedia
                                      ? t.media.serviceLabel
                                      : t.library.platformPlaceholder}
                                  </SelectItem>
                                  {platforms.map((platform) => (
                                    <SelectItem key={platform} value={platform}>
                                      {platform}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>

                            <div className="shrink-0 sm:w-[132px]">
                              <Select
                                value={genreFilter}
                                onValueChange={setGenreFilter}
                              >
                                <SelectTrigger
                                  aria-label={t.library.filterGenre}
                                  className={
                                    genreFilter !== 'all'
                                      ? 'border-[var(--accent)]/40 bg-[var(--bg-active)] text-[var(--accent)]'
                                      : undefined
                                  }
                                >
                                  <SelectValue
                                    placeholder={t.library.genrePlaceholder}
                                  />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="all">
                                    {t.library.genrePlaceholder}
                                  </SelectItem>
                                  {genres.map((genre) => (
                                    <SelectItem key={genre} value={genre}>
                                      {translateGenre(genre)}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <SlidersHorizontal
                                aria-hidden="true"
                                className="hidden sm:block h-3.5 w-3.5 text-[var(--text-tertiary)]"
                              />
                              <div className="sm:w-[164px]">
                                <Select
                                  value={sortBy}
                                  onValueChange={(value) =>
                                    setSortBy(value as SortOption)
                                  }
                                >
                                  <SelectTrigger
                                    aria-label={
                                      isAnimeMedia
                                        ? t.media.sortAnime
                                        : t.library.sortGames
                                    }
                                    data-testid="library-sort-trigger"
                                  >
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="updated">
                                      {sortLabels.updated}
                                    </SelectItem>
                                    <SelectItem value="title">
                                      {sortLabels.title}
                                    </SelectItem>
                                    <SelectItem value="rating">
                                      {sortLabels.rating}
                                    </SelectItem>
                                    <SelectItem value="hours">
                                      {sortLabels.hours}
                                    </SelectItem>
                                    <SelectItem value="year">
                                      {sortLabels.year}
                                    </SelectItem>
                                  </SelectContent>
                                </Select>
                              </div>
                            </div>

                            <AnimatePresence>
                              {hasActiveFilters && (
                                <motion.div
                                  initial={{ opacity: 0, scale: 0.94 }}
                                  animate={{ opacity: 1, scale: 1 }}
                                  exit={{ opacity: 0, scale: 0.94 }}
                                  transition={{ duration: 0.15, ease: APPLE_EASE }}
                                  className="shrink-0"
                                >
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={handleClearFilters}
                                    className="h-8.5 rounded-full px-3 text-[12.5px] whitespace-nowrap"
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" />
                                    <span>{t.library.clearFilters}</span>
                                  </Button>
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </div>
                        </div>

                  {/* Library Grid / Loading / Empty State */}
                  {loading ? (
                    <div
                      aria-label={t.library.loadingAria}
                      className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-x-3.5 gap-y-6 sm:gap-x-5 sm:gap-y-8"
                    >
                      {Array.from({ length: 8 }).map((_, idx) => (
                        <div key={idx} className="space-y-3 animate-pulse">
                          <div className="aspect-[2/3] w-full rounded-[14px] bg-[var(--bg-subtle)]" />
                          <div className="h-4 w-3/4 rounded bg-[var(--bg-subtle)]" />
                          <div className="h-3 w-1/2 rounded bg-[var(--bg-subtle)]" />
                        </div>
                      ))}
                    </div>
                  ) : visibleGames.length === 0 ? (
                    <motion.div
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.22, ease: APPLE_EASE }}
                      className="flex flex-col items-center justify-center rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/55 px-6 py-20 text-center"
                    >
                      <h2 className="apple-display text-[19px] font-semibold text-[var(--text-primary)]">
                        {activeMediaType === 'anime'
                          ? t.media.emptyAnimeTitle
                          : t.library.emptyTitle}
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
                            onClick={handleClearFilters}
                          >
                            {t.library.contextClearFilters}
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="primary"
                          onClick={handleOpenNewGame}
                        >
                          {activeMediaType === 'anime'
                            ? t.media.addAnime
                            : t.library.addGame}
                        </Button>
                      </div>
                    </motion.div>
                  ) : viewMode === 'list' ? (
                    <div className="space-y-6">
                      <section
                        aria-label={
                          activeMediaType === 'anime'
                            ? t.media.animeListAria
                            : t.library.gamesListAria
                        }
                        data-testid="game-list"
                        className="divide-y divide-[var(--border-hairline)] border-t border-b border-[var(--border-hairline)]"
                      >
                        <div className="hidden sm:grid sm:grid-cols-[minmax(0,1.6fr)_130px_115px_88px_76px_72px] items-center gap-4 px-2.5 py-2 text-[11.5px] font-medium text-[var(--text-tertiary)]">
                          <span>{t.library.tableTitle}</span>
                          <span>
                            {isAnimeMedia
                              ? t.media.serviceLabel
                              : t.library.tablePlatform}
                          </span>
                          <span>{t.library.tableStatus}</span>
                          <span className="text-right">
                            {isAnimeMedia
                              ? t.media.tableEpisodes
                              : t.library.tableTime}
                          </span>
                          <span className="text-right">{t.library.tableRating}</span>
                          <span className="sr-only">{t.library.tableActions}</span>
                        </div>
                        {pagedGames.map((game) => (
                          <GameListRow
                            key={game.id}
                            game={game}
                            onSelect={(item) => setSelectedGameId(item.id)}
                            onToggleFavorite={(item) =>
                              void updateGame(item.id, {
                                isFavorite: !item.isFavorite,
                              })
                            }
                            onEdit={handleOpenEditGame}
                            onUpdate={updateGame}
                            onRequestDelete={(item) => setDeleteTarget(item)}
                            onFilterPlatform={(platform) =>
                              setPlatformFilter(platform)
                            }
                            onFilterGenre={(genre) => setGenreFilter(genre)}
                          />
                        ))}
                      </section>

                      {hasMoreGames && (
                        <div
                          ref={loadMoreSentinelRef}
                          className="flex flex-col items-center justify-center gap-2.5 pt-2"
                        >
                          <p className="text-[12.5px] text-[var(--text-tertiary)] tabular-nums">
                            {format(t.library.showingCount, {
                              shown: pagedGames.length,
                              total: visibleGames.length,
                            })}
                          </p>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              setVisibleLimit((prev) =>
                                Math.min(visibleGames.length, prev + LIBRARY_PAGE_SIZE)
                              )
                            }
                          >
                            {t.library.loadMore}
                          </Button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-8">
                      <section
                        aria-label={
                          activeMediaType === 'anime'
                            ? t.media.animeListAria
                            : t.library.gamesListAria
                        }
                        data-testid="game-grid"
                        className={`grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-x-4 gap-y-7 sm:gap-x-6 sm:gap-y-9 ${
                          sidebarCollapsed
                            ? 'lg:grid-cols-5 xl:grid-cols-6'
                            : 'xl:grid-cols-5'
                        }`}
                      >
                        {pagedGames.map((game) => (
                          <GameCard
                            key={game.id}
                            game={game}
                            onSelect={(item) => setSelectedGameId(item.id)}
                            onToggleFavorite={(item) =>
                              void updateGame(item.id, {
                                isFavorite: !item.isFavorite,
                              })
                            }
                            onEdit={handleOpenEditGame}
                            onUpdate={updateGame}
                            onRequestDelete={(item) => setDeleteTarget(item)}
                            onFilterPlatform={(platform) =>
                              setPlatformFilter(platform)
                            }
                            onFilterGenre={(genre) => setGenreFilter(genre)}
                          />
                        ))}
                      </section>

                      {hasMoreGames && (
                        <div
                          ref={loadMoreSentinelRef}
                          className="flex flex-col items-center justify-center gap-2.5 pt-2"
                        >
                          <p className="text-[12.5px] text-[var(--text-tertiary)] tabular-nums">
                            {format(t.library.showingCount, {
                              shown: pagedGames.length,
                              total: visibleGames.length,
                            })}
                          </p>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              setVisibleLimit((prev) =>
                                Math.min(visibleGames.length, prev + LIBRARY_PAGE_SIZE)
                              )
                            }
                          >
                            {t.library.loadMore}
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                      </div>
                    </ContextMenuTrigger>

                    <ContextMenuContent aria-label={t.sidebar.librarySection}>
                      <ContextMenuItem onSelect={handleOpenNewGame}>
                        <Plus
                          className="h-3.5 w-3.5 shrink-0 opacity-80"
                          strokeWidth={1.85}
                        />
                        <span>
                          {isAnimeMedia
                            ? t.media.contextAddNewAnime
                            : t.library.contextAddNew}
                        </span>
                      </ContextMenuItem>

                      <ContextMenuItem
                        onSelect={() =>
                          setViewMode((prev) =>
                            prev === 'grid' ? 'list' : 'grid'
                          )
                        }
                      >
                        {viewMode === 'grid' ? (
                          <List
                            className="h-3.5 w-3.5 shrink-0 opacity-80"
                            strokeWidth={1.85}
                          />
                        ) : (
                          <LayoutGrid
                            className="h-3.5 w-3.5 shrink-0 opacity-80"
                            strokeWidth={1.85}
                          />
                        )}
                        <span>
                          {viewMode === 'grid'
                            ? t.toolbar.listView
                            : t.toolbar.gridView}
                        </span>
                      </ContextMenuItem>

                      <ContextMenuSub>
                        <ContextMenuSubTrigger>
                          <ArrowUpDown
                            className="h-3.5 w-3.5 shrink-0 opacity-80"
                            strokeWidth={1.85}
                          />
                          <span>{t.library.contextSortBy}</span>
                        </ContextMenuSubTrigger>
                        <ContextMenuSubContent>
                          <ContextMenuRadioGroup
                            value={sortBy}
                            onValueChange={(value) =>
                              setSortBy(value as SortOption)
                            }
                          >
                            <ContextMenuRadioItem value="updated">
                              {sortLabels.updated}
                            </ContextMenuRadioItem>
                            <ContextMenuRadioItem value="title">
                              {sortLabels.title}
                            </ContextMenuRadioItem>
                            <ContextMenuRadioItem value="rating">
                              {sortLabels.rating}
                            </ContextMenuRadioItem>
                            <ContextMenuRadioItem value="hours">
                              {sortLabels.hours}
                            </ContextMenuRadioItem>
                            <ContextMenuRadioItem value="year">
                              {sortLabels.year}
                            </ContextMenuRadioItem>
                          </ContextMenuRadioGroup>
                        </ContextMenuSubContent>
                      </ContextMenuSub>

                      {hasActiveFilters && (
                        <ContextMenuItem onSelect={handleClearFilters}>
                          <RotateCcw
                            className="h-3.5 w-3.5 shrink-0 opacity-80"
                            strokeWidth={1.85}
                          />
                          <span>{t.library.contextClearFilters}</span>
                        </ContextMenuItem>
                      )}

                      <ContextMenuSeparator />

                      <ContextMenuItem
                        onSelect={() => setImportExportOpen(true)}
                      >
                        <ArrowLeftRight
                          className="h-3.5 w-3.5 shrink-0 opacity-80"
                          strokeWidth={1.85}
                        />
                        <span>{t.library.contextImportExport}</span>
                      </ContextMenuItem>

                      <ContextMenuItem onSelect={() => toggleTheme()}>
                        {theme === 'dark' ? (
                          <Sun
                            className="h-3.5 w-3.5 shrink-0 opacity-80"
                            strokeWidth={1.85}
                          />
                        ) : (
                          <Moon
                            className="h-3.5 w-3.5 shrink-0 opacity-80"
                            strokeWidth={1.85}
                          />
                        )}
                        <span>
                          {theme === 'dark'
                            ? t.library.contextSwitchThemeLight
                            : t.library.contextSwitchThemeDark}
                        </span>
                      </ContextMenuItem>

                      <ContextMenuItem onSelect={toggleReduceTransparency}>
                        <EyeOff
                          className="h-3.5 w-3.5 shrink-0 opacity-80"
                          strokeWidth={1.85}
                        />
                        <span className="flex-1">
                          {t.toolbar.reduceTransparency}
                        </span>
                        {reduceTransparency && (
                          <Check
                            aria-hidden="true"
                            className="h-3.5 w-3.5 shrink-0 opacity-90"
                            strokeWidth={2.4}
                          />
                        )}
                      </ContextMenuItem>

                      <ContextMenuItem
                        onSelect={() => setSidebarCollapsed((prev) => !prev)}
                      >
                        {sidebarCollapsed ? (
                          <PanelLeftOpen
                            className="h-3.5 w-3.5 shrink-0 opacity-80"
                            strokeWidth={1.85}
                          />
                        ) : (
                          <PanelLeftClose
                            className="h-3.5 w-3.5 shrink-0 opacity-80"
                            strokeWidth={1.85}
                          />
                        )}
                        <span>
                          {sidebarCollapsed
                            ? t.sidebar.expandSidebar
                            : t.sidebar.collapseSidebar}
                        </span>
                        <ContextMenuShortcut>⌘\</ContextMenuShortcut>
                      </ContextMenuItem>
                    </ContextMenuContent>
                  </ContextMenu>
                </motion.div>
              )}
            </AnimatePresence>
          </main>
          </div>
        </div>

        <MobileTabBar
          activeMediaType={activeMediaType}
          activeCollection={activeCollection}
          onSelectCollection={handleSelectCollection}
        />

        {/* Subtle Apple-style floating update pill on macOS Desktop (Linux/Windows show it in WindowTitlebar) */}
        <AnimatePresence>
          {updater.platform === 'tauri-macos' &&
            updater.availableUpdate &&
            !updater.bannerDismissed &&
            !updater.dialogOpen && (
              <motion.div
                initial={{ opacity: 0, y: 14, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 10, scale: 0.96 }}
                transition={{ duration: 0.22, ease: APPLE_EASE }}
                className="replay-glass-popover fixed bottom-5 right-5 z-40 flex items-center gap-3 rounded-2xl px-4 py-2.5"
              >
                <div className="text-left">
                  <p className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                    {format(t.updater.titleAvailable, {
                      version: updater.availableUpdate.version,
                    })}
                  </p>
                  <p className="text-[11.5px] text-[var(--text-secondary)]">
                    {t.updater.titleReady}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  onClick={() => updater.setDialogOpen(true)}
                >
                  {t.updater.updateAndRestart}
                </Button>
                <button
                  type="button"
                  aria-label={t.library.closeNotice}
                  onClick={updater.dismissBanner}
                  className="rounded-full p-1 text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </motion.div>
            )}
        </AnimatePresence>

        <UpdateDialog
          open={updater.dialogOpen}
          onOpenChange={updater.setDialogOpen}
          isDesktopTauri={updater.isDesktopTauri}
          currentVersion={updater.currentVersion}
          status={updater.status}
          availableUpdate={updater.availableUpdate}
          downloadProgress={updater.downloadProgress}
          errorMessage={updater.errorMessage}
          onCheckAgain={() => void updater.checkForUpdates({ manual: true })}
          onInstallUpdate={() => void updater.installUpdate()}
        />

        <GameFormDialog
          open={formOpen}
          onOpenChange={setFormOpen}
          editingGame={editingGame}
          initialPreset={formPreset}
          defaultMediaType={activeMediaType}
          onSubmit={handleSaveForm}
        />

        <ImportExportDialog
          open={importExportOpen}
          onOpenChange={setImportExportOpen}
          existingGames={games}
          isSignedIn={Boolean(user)}
          onImportGames={importGames}
          onExportJson={exportLibraryJson}
          onExportCsv={exportLibraryCsv}
        />

        <ProfileDrawer
          open={profileOpen}
          onClose={() => setProfileOpen(false)}
          user={user}
          allItems={games}
          reduceTransparency={reduceTransparency}
          theme={theme}
          onToggleTheme={toggleTheme}
          onSelectMediaType={handleSelectMediaType}
          onSelectItem={(item) => setSelectedGameId(item.id)}
          onOpenImportExport={() => setImportExportOpen(true)}
        />

        {/* Delete Confirmation Dialog */}
        <Dialog
          open={Boolean(deleteTarget)}
          onOpenChange={(open) => {
            if (!open) setDeleteTarget(null);
          }}
        >
          <DialogContent className="max-w-[400px]">
            <DialogHeader>
              <DialogTitle>{t.library.deleteDialogTitle}</DialogTitle>
              <DialogDescription>
                {deleteTarget
                  ? format(t.library.deleteDialogDescription, {
                      title: deleteTarget.title,
                    })
                  : ''}
              </DialogDescription>
            </DialogHeader>
            <div className="mt-6 flex items-center justify-end gap-2.5">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setDeleteTarget(null)}
              >
                {t.library.cancel}
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={handleConfirmDelete}
              >
                {t.library.deleteConfirm}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </LayoutGroup>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <I18nProvider>
        <AuthProvider>
          <ReplayShell />
        </AuthProvider>
      </I18nProvider>
    </MotionConfig>
  );
}

import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bookmark,
  Check,
  CheckCircle2,
  ChevronDown,
  CirclePlay,
  Cloud,
  Compass,
  FolderOpen,
  Gamepad2,
  Heart,
  LayoutGrid,
  ListMusic,
  PanelLeftClose,
  PauseCircle,
  Pencil,
  Plus,
  Trash2,
  Tv,
  X,
  XCircle,
} from 'lucide-react';
import type { CustomCollection } from '@/src/lib/custom-collections';
import { ReplayLogo, SidebarToggleIcon } from '@/src/components/ReplayLogo';
import {
  detectAppPlatform,
  formatPlatformShortcut,
  shouldShowCustomTrafficLights,
} from '@/src/lib/api';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from '@/src/components/ui/context-menu';
import {
  type CollectionCounts,
  type GameFormInput,
  type GameStatus,
  type MediaType,
  type SidebarCollection,
} from '@/src/lib/games-logic';
import { useI18n } from '@/src/hooks/useI18n';
import { APPLE_EASE } from '@/src/lib/motion';
import type { ThemeMode, ThemeTransitionOrigin } from '@/src/hooks/useTheme';
import { cn } from '@/src/lib/utils';

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  activeMediaType: MediaType;
  onSelectMediaType: (mediaType: MediaType) => void;
  activeCollection: SidebarCollection;
  onSelectCollection: (collection: SidebarCollection) => void;
  counts: CollectionCounts;
  theme: ThemeMode;
  onToggleTheme: (origin?: ThemeTransitionOrigin) => void;
  onOpenImportExport: () => void;
  onOpenNewGameWithPreset: (preset: Partial<GameFormInput>) => void;
  customCollections?: CustomCollection[];
  activeCustomCollectionId?: string | null;
  onSelectCustomCollection?: (collectionId: string) => void;
  onCreateCustomCollection?: (name: string) => void;
  onRenameCustomCollection?: (collectionId: string, newName: string) => void;
  onDeleteCustomCollection?: (collectionId: string) => void;
  onOpenAiCurator?: () => void;
}

const LIBRARY_ITEMS: Array<{
  id: SidebarCollection;
  icon: typeof LayoutGrid;
  fillWhenActive?: boolean;
}> = [
  { id: 'all', icon: LayoutGrid },
  { id: 'favorites', icon: Heart, fillWhenActive: true },
];

const STATUS_ITEMS: Array<{
  id: SidebarCollection;
  icon: typeof CirclePlay;
  fillWhenActive?: boolean;
}> = [
  { id: 'playing', icon: CirclePlay },
  { id: 'completed', icon: CheckCircle2 },
  { id: 'wishlist', icon: Bookmark, fillWhenActive: true },
  { id: 'paused', icon: PauseCircle },
  { id: 'dropped', icon: XCircle },
];

function getPresetForCollection(id: SidebarCollection): Partial<GameFormInput> {
  if (id === 'all' || id === 'drive') return {};
  if (id === 'favorites') return { isFavorite: true };
  return { status: id as GameStatus };
}

export function Sidebar({
  collapsed,
  onToggleCollapse,
  activeMediaType,
  onSelectMediaType,
  activeCollection,
  onSelectCollection,
  counts,
  onOpenNewGameWithPreset,
  customCollections = [],
  activeCustomCollectionId = null,
  onSelectCustomCollection,
  onCreateCustomCollection,
  onRenameCustomCollection,
  onDeleteCustomCollection,
  onOpenAiCurator,
}: SidebarProps) {
  const { locale, t, format } = useI18n();
  const [statusOpen, setStatusOpen] = useState(true);
  const [listsOpen, setListsOpen] = useState(true);
  const [creatingList, setCreatingList] = useState(false);
  const [newListName, setNewListName] = useState('');
  const [renamingListId, setRenamingListId] = useState<string | null>(null);
  const [renamingListName, setRenamingListName] = useState('');
  const appPlatform = detectAppPlatform();
  const hasCustomTrafficLights = shouldShowCustomTrafficLights(appPlatform);
  const isTauriMacOs = appPlatform === 'tauri-macos';
  const sidebarShortcut = formatPlatformShortcut({ key: '\\', mod: true });
  const collectionLabels =
    activeMediaType === 'anime' ? t.animeCollections : t.collections;
  const mediaCustomCollections = customCollections.filter(
    (col) => col.mediaType === activeMediaType
  );

  const handleSubmitNewList = () => {
    const trimmed = newListName.trim();
    if (trimmed && onCreateCustomCollection) {
      onCreateCustomCollection(trimmed);
    }
    setNewListName('');
    setCreatingList(false);
  };

  const handleSubmitRename = (collectionId: string) => {
    const trimmed = renamingListName.trim();
    if (trimmed && onRenameCustomCollection) {
      onRenameCustomCollection(collectionId, trimmed);
    }
    setRenamingListId(null);
    setRenamingListName('');
  };

  const renderNavItem = (item: {
    id: SidebarCollection;
    icon: typeof LayoutGrid;
    fillWhenActive?: boolean;
  }) => {
    const Icon = item.icon;
    const label = collectionLabels[item.id];
    const isActive = !activeCustomCollectionId && activeCollection === item.id;
    const count = counts[item.id];

    return (
      <li key={item.id}>
        <ContextMenu>
          <ContextMenuTrigger asChild>
            <button
              type="button"
              data-testid={`sidebar-collection-${item.id}`}
              onClick={() => onSelectCollection(item.id)}
              tabIndex={collapsed ? -1 : 0}
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                'group relative flex h-[30px] w-full items-center justify-between gap-2 rounded-[7px] px-2.5 text-[13px] leading-none transition-colors duration-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-inset',
                isActive
                  ? 'bg-[var(--sidebar-item-active)] text-[var(--text-primary)] font-medium'
                  : 'text-[var(--text-primary)]/90 hover:bg-[var(--sidebar-item-hover)] font-normal'
              )}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <Icon
                  className={cn(
                    'h-[15.5px] w-[15.5px] shrink-0 text-[var(--accent)] transition-opacity duration-100',
                    isActive ? 'opacity-100' : 'opacity-90 group-hover:opacity-100',
                    isActive && item.fillWhenActive && 'fill-current'
                  )}
                  strokeWidth={isActive ? 2 : 1.8}
                />
                <span className="truncate">{label}</span>
              </span>
              {count > 0 && (
                <span
                  className={cn(
                    'text-[11.5px] tabular-nums transition-colors duration-100',
                    isActive
                      ? 'text-[var(--text-secondary)] font-medium'
                      : 'text-[var(--text-tertiary)]'
                  )}
                >
                  {count}
                </span>
              )}
            </button>
          </ContextMenuTrigger>

          <ContextMenuContent aria-label={format(t.sidebar.optionsFor, { label })}>
            <ContextMenuItem onSelect={() => onSelectCollection(item.id)}>
              <FolderOpen
                className="h-3.5 w-3.5 shrink-0 opacity-80"
                strokeWidth={1.85}
              />
              <span className="truncate">
                {format(t.sidebar.openCollection, { label })}
              </span>
            </ContextMenuItem>
            <ContextMenuItem
              onSelect={() =>
                onOpenNewGameWithPreset(getPresetForCollection(item.id))
              }
            >
              <Plus
                className="h-3.5 w-3.5 shrink-0 opacity-80"
                strokeWidth={1.85}
              />
              <span className="truncate">
                {item.id === 'all'
                  ? activeMediaType === 'anime'
                    ? t.media.addNewAnime
                    : t.sidebar.addNewGame
                  : format(
                      activeMediaType === 'anime'
                        ? t.media.newAnimeInCollection
                        : t.sidebar.newGameInCollection,
                      { label }
                    )}
              </span>
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem onSelect={onToggleCollapse}>
              <PanelLeftClose
                className="h-3.5 w-3.5 shrink-0 opacity-80"
                strokeWidth={1.85}
              />
              <span>{t.sidebar.collapseSidebar}</span>
              <ContextMenuShortcut>{sidebarShortcut}</ContextMenuShortcut>
            </ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>
      </li>
    );
  };

  return (
    <motion.aside
      aria-label={t.sidebar.navLabel}
      aria-hidden={collapsed}
      initial={false}
      animate={{
        width: collapsed ? 0 : 236,
        opacity: collapsed ? 0 : 1,
      }}
      transition={{ duration: 0.22, ease: APPLE_EASE }}
      className={cn(
        'hidden lg:block lg:shrink-0 lg:sticky lg:top-0 overflow-hidden select-none z-20',
        hasCustomTrafficLights ? 'lg:h-[calc(100dvh-38px)]' : 'lg:h-dvh'
      )}
    >
      {/* Integrated macOS Split-View Source-List Sidebar (Apple Music / Finder / Apple TV) */}
      <div className="replay-macos-sidebar flex h-full w-[236px] flex-col overflow-hidden">
        {/* macOS native overlay traffic-light clearance */}
        {isTauriMacOs && (
          <div
            data-tauri-drag-region
            aria-hidden="true"
            className="h-[24px] shrink-0"
          />
        )}

        {/* Quiet Top Brand Row — height aligned to desktop Toolbar (68px) */}
        <div
          data-tauri-drag-region
          className="flex h-[68px] shrink-0 items-center justify-between gap-2 pl-4 pr-3"
        >
          <button
            type="button"
            onClick={() => onSelectCollection('all')}
            tabIndex={collapsed ? -1 : 0}
            className="inline-flex items-center gap-2 rounded-[7px] py-1 pr-2 text-left transition-opacity hover:opacity-85 active:opacity-70 cursor-pointer"
          >
            <ReplayLogo size={22} />
            <span className="apple-display text-[15px] font-semibold tracking-[-0.02em] text-[var(--text-primary)] whitespace-nowrap">
              REPLAY
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleCollapse}
            tabIndex={collapsed ? -1 : 0}
            aria-label={t.sidebar.collapseSidebar}
            title={`${t.sidebar.collapseSidebar} (${sidebarShortcut})`}
            className="inline-flex h-7 w-7 items-center justify-center rounded-[7px] text-[var(--text-secondary)] hover:bg-[var(--sidebar-item-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            <SidebarToggleIcon collapsed={false} />
          </button>
        </div>

        {/* Native macOS Segmented Control: Games | Anime */}
        <div className="px-3 pb-4 shrink-0">
          <div
            role="tablist"
            aria-label={t.media.switcherAria}
            className="relative grid grid-cols-2 rounded-[8px] bg-black/[0.06] dark:bg-white/[0.075] p-[2px]"
          >
            <span
              aria-hidden="true"
              className={cn(
                'pointer-events-none absolute top-[2px] bottom-[2px] left-[2px] w-[calc(50%-2px)] rounded-[6px] bg-white dark:bg-[#3c3c41] shadow-[0_1px_2px_rgba(0,0,0,0.12),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_3px_rgba(0,0,0,0.42),inset_0_0.5px_0_rgba(255,255,255,0.12)] transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]',
                activeMediaType === 'anime' ? 'translate-x-full' : 'translate-x-0'
              )}
            />
            {(
              [
                { id: 'game' as const, label: t.media.games, icon: Gamepad2 },
                { id: 'anime' as const, label: t.media.anime, icon: Tv },
              ]
            ).map((tab) => {
              const TabIcon = tab.icon;
              const active = activeMediaType === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  data-testid={`media-tab-${tab.id}`}
                  aria-selected={active}
                  tabIndex={collapsed ? -1 : 0}
                  onClick={() => onSelectMediaType(tab.id)}
                  className={cn(
                    'relative inline-flex h-[26px] items-center justify-center gap-1.5 rounded-[6px] text-[12px] font-medium transition-colors cursor-pointer',
                    active
                      ? 'text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  )}
                >
                  <TabIcon
                    className={cn(
                      'relative z-10 h-[13px] w-[13px] shrink-0 transition-opacity',
                      active ? 'opacity-95' : 'opacity-65'
                    )}
                    strokeWidth={1.9}
                  />
                  <span className="relative z-10 truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Source List Groups (Apple HIG: accent-tinted symbols, neutral vibrant selection pills) */}
        <nav className="flex-1 overflow-y-auto px-2.5 pb-4 space-y-5">
          <div>
            <p className="px-2.5 pb-1.5 text-[11px] font-semibold tracking-[0.005em] text-[var(--text-tertiary)]">
              {t.sidebar.librarySection}
            </p>
            <ul className="space-y-[2px]">
              {(activeMediaType === 'anime'
                ? [...LIBRARY_ITEMS, { id: 'drive' as const, icon: Cloud }]
                : LIBRARY_ITEMS
              ).map(renderNavItem)}
              {activeMediaType === 'anime' && onOpenAiCurator && (
                <li>
                  <button
                    type="button"
                    data-testid="sidebar-open-ai-curator"
                    onClick={onOpenAiCurator}
                    tabIndex={collapsed ? -1 : 0}
                    className="group relative flex h-[30px] w-full items-center justify-between gap-2 rounded-[7px] px-2.5 text-[13px] leading-none text-[var(--text-primary)]/90 hover:bg-[var(--sidebar-item-hover)] active:scale-[0.985] font-normal transition-[background-color,transform] duration-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-inset"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Compass
                        className="h-[15.5px] w-[15.5px] shrink-0 text-[var(--accent)] opacity-90 group-hover:opacity-100 transition-opacity duration-100"
                        strokeWidth={1.8}
                      />
                      <span className="truncate">
                        {locale === 'en'
                          ? 'AI Curator'
                          : locale === 'ja'
                            ? 'AI キュレーター'
                            : 'Curadoria IA'}
                      </span>
                    </span>
                  </button>
                </li>
              )}
            </ul>
          </div>

          <div>
            <button
              type="button"
              onClick={() => setStatusOpen((prev) => !prev)}
              tabIndex={collapsed ? -1 : 0}
              aria-expanded={statusOpen}
              className="group flex w-full items-center justify-between rounded-[6px] px-2.5 pb-1.5 pt-0.5 text-[11px] font-semibold tracking-[0.005em] text-[var(--text-tertiary)] hover:text-[var(--text-secondary)] transition-colors cursor-pointer"
            >
              <span>{t.sidebar.statusSection}</span>
              <ChevronDown
                className={cn(
                  'h-3 w-3 opacity-50 group-hover:opacity-95 transition-transform duration-180',
                  !statusOpen && '-rotate-90'
                )}
              />
            </button>
            <AnimatePresence initial={false}>
              {statusOpen && (
                <motion.ul
                  key="sidebar-status-list"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.16, ease: APPLE_EASE }}
                  className="overflow-hidden space-y-[2px]"
                >
                  {STATUS_ITEMS.map(renderNavItem)}
                </motion.ul>
              )}
            </AnimatePresence>
          </div>

          {/* Apple Music-style Custom Lists / Playlists */}
          {onCreateCustomCollection && (
            <div data-testid="sidebar-custom-lists-section">
              <div className="flex items-center justify-between gap-1 px-2.5 pb-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => setListsOpen((prev) => !prev)}
                  tabIndex={collapsed ? -1 : 0}
                  aria-expanded={listsOpen}
                  className="group flex flex-1 items-center gap-1.5 text-left text-[11px] font-semibold tracking-[0.005em] text-[var(--text-tertiary)] hover:text-[var(--text-secondary)] transition-colors cursor-pointer"
                >
                  <span>{t.customLists.sectionTitle}</span>
                  <ChevronDown
                    className={cn(
                      'h-3 w-3 opacity-50 group-hover:opacity-95 transition-transform duration-180',
                      !listsOpen && '-rotate-90'
                    )}
                  />
                </button>
                <button
                  type="button"
                  data-testid="sidebar-new-list-button"
                  onClick={() => {
                    setListsOpen(true);
                    setCreatingList(true);
                  }}
                  tabIndex={collapsed ? -1 : 0}
                  aria-label={t.customLists.newListAria}
                  title={t.customLists.newListAria}
                  className="inline-flex h-5 w-5 items-center justify-center rounded-[5px] text-[var(--text-tertiary)] hover:bg-[var(--sidebar-item-hover)] hover:text-[var(--accent)] transition-colors cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={2.1} />
                </button>
              </div>

              <AnimatePresence initial={false}>
                {listsOpen && (
                  <motion.div
                    key="sidebar-custom-lists-body"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.16, ease: APPLE_EASE }}
                    className="overflow-hidden space-y-[2px]"
                  >
                    {creatingList && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          handleSubmitNewList();
                        }}
                        className="flex items-center gap-1 px-1 py-1"
                      >
                        <input
                          type="text"
                          autoFocus
                          maxLength={48}
                          value={newListName}
                          onChange={(e) => setNewListName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              setCreatingList(false);
                              setNewListName('');
                            }
                          }}
                          data-testid="sidebar-new-list-input"
                          placeholder={t.customLists.placeholder}
                          className="h-7 min-w-0 flex-1 rounded-[7px] border border-[var(--accent)] bg-[var(--bg-surface)] px-2 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none"
                        />
                        <button
                          type="submit"
                          aria-label={t.customLists.create}
                          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] cursor-pointer"
                        >
                          <Check className="h-3.5 w-3.5" strokeWidth={2.4} />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCreatingList(false);
                            setNewListName('');
                          }}
                          aria-label={t.batch.cancelSelect}
                          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] text-[var(--text-secondary)] hover:bg-[var(--sidebar-item-hover)] cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" strokeWidth={2} />
                        </button>
                      </form>
                    )}

                    {mediaCustomCollections.length === 0 && !creatingList ? (
                      <button
                        type="button"
                        data-testid="sidebar-empty-new-list-button"
                        onClick={() => {
                          setListsOpen(true);
                          setCreatingList(true);
                        }}
                        tabIndex={collapsed ? -1 : 0}
                        className="group flex h-[30px] w-full items-center gap-2.5 rounded-[7px] px-2.5 text-[12.5px] leading-none text-[var(--text-tertiary)] hover:bg-[var(--sidebar-item-hover)] hover:text-[var(--text-primary)] transition-colors duration-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-inset"
                      >
                        <Plus
                          className="h-[15px] w-[15px] shrink-0 text-[var(--accent)] opacity-80 group-hover:opacity-100 transition-opacity duration-100"
                          strokeWidth={1.9}
                        />
                        <span className="truncate">{t.customLists.newListAria}</span>
                      </button>
                    ) : (
                      <ul className="space-y-[2px]">
                        {mediaCustomCollections.map((col) => {
                          const isActive = activeCustomCollectionId === col.id;
                          const isRenaming = renamingListId === col.id;
                          return (
                            <li key={col.id}>
                              {isRenaming ? (
                                <form
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    handleSubmitRename(col.id);
                                  }}
                                  className="flex items-center gap-1 px-1 py-0.5"
                                >
                                  <input
                                    type="text"
                                    autoFocus
                                    maxLength={48}
                                    value={renamingListName}
                                    onChange={(e) => setRenamingListName(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Escape') {
                                        setRenamingListId(null);
                                        setRenamingListName('');
                                      }
                                    }}
                                    className="h-7 min-w-0 flex-1 rounded-[7px] border border-[var(--accent)] bg-[var(--bg-surface)] px-2 text-[12.5px] text-[var(--text-primary)] focus:outline-none"
                                  />
                                  <button
                                    type="submit"
                                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] bg-[var(--accent)] text-white cursor-pointer"
                                  >
                                    <Check className="h-3.5 w-3.5" />
                                  </button>
                                </form>
                              ) : (
                                <ContextMenu>
                                  <ContextMenuTrigger asChild>
                                    <button
                                      type="button"
                                      data-testid={`sidebar-custom-list-${col.id}`}
                                      onClick={() => onSelectCustomCollection?.(col.id)}
                                      tabIndex={collapsed ? -1 : 0}
                                      aria-current={isActive ? 'page' : undefined}
                                      className={cn(
                                        'group relative flex h-[30px] w-full items-center justify-between gap-2 rounded-[7px] px-2.5 text-[13px] leading-none transition-colors duration-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-inset',
                                        isActive
                                          ? 'bg-[var(--sidebar-item-active)] text-[var(--text-primary)] font-medium'
                                          : 'text-[var(--text-primary)]/90 hover:bg-[var(--sidebar-item-hover)] font-normal'
                                      )}
                                    >
                                      <span className="flex min-w-0 items-center gap-2.5">
                                        <ListMusic
                                          className={cn(
                                            'h-[15px] w-[15px] shrink-0 text-[var(--accent)] transition-opacity duration-100',
                                            isActive ? 'opacity-100' : 'opacity-85 group-hover:opacity-100'
                                          )}
                                          strokeWidth={isActive ? 2 : 1.8}
                                        />
                                        <span className="truncate">{col.name}</span>
                                      </span>
                                      {col.itemIds.length > 0 && (
                                        <span className="text-[11.5px] text-[var(--text-tertiary)] tabular-nums">
                                          {col.itemIds.length}
                                        </span>
                                      )}
                                    </button>
                                  </ContextMenuTrigger>
                                  <ContextMenuContent>
                                    <ContextMenuItem
                                      onSelect={() => {
                                        setRenamingListId(col.id);
                                        setRenamingListName(col.name);
                                      }}
                                    >
                                      <Pencil className="h-3.5 w-3.5 opacity-80" strokeWidth={1.85} />
                                      <span>{t.customLists.rename}</span>
                                    </ContextMenuItem>
                                    <ContextMenuSeparator />
                                    <ContextMenuItem
                                      destructive
                                      onSelect={() => onDeleteCustomCollection?.(col.id)}
                                    >
                                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.85} />
                                      <span>{t.customLists.deleteList}</span>
                                    </ContextMenuItem>
                                  </ContextMenuContent>
                                </ContextMenu>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}
        </nav>

        {/* Borderless quiet summary caption (no heavy SaaS footer divider, per Apple HIG) */}
        <div className="shrink-0 px-4 py-3">
          <span className="block truncate text-[11px] text-[var(--text-tertiary)]/80 tabular-nums">
            {activeMediaType === 'anime' ? (
              <>
                {counts.all}{' '}
                {counts.all === 1
                  ? t.media.animeUnitSingular
                  : t.media.animeUnitPlural}{' '}
                · {counts.totalEpisodes} {t.media.episodesShort}
              </>
            ) : (
              <>
                {counts.all}{' '}
                {counts.all === 1
                  ? t.sidebar.gamesUnitSingular
                  : t.sidebar.gamesUnitPlural}{' '}
                · {counts.totalHours} {t.sidebar.hoursShort}
              </>
            )}
          </span>
        </div>
      </div>
    </motion.aside>
  );
}

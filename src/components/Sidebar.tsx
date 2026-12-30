import { handleMediaTabKeyDown } from '@/src/lib/media-tab-navigation';
import { memo, useState } from 'react';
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
  Keyboard,
  LayoutGrid,
  ListMusic,
  PanelLeftClose,
  PauseCircle,
  Pencil,
  Plus,
  Settings,
  Trash2,
  Tv,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import type { CustomCollection } from '@/src/lib/custom-collections';
import { getSmartListIconComponent } from '@/src/lib/smart-list-icons';
import {
  isSidebarCollectionDroppable,
  parseLibraryDragPayload,
  REPLAY_DRAG_MIME,
  type LibraryDragPayload,
  type SmartList,
} from '@/src/lib/smart-lists';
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
import { cn } from '@/src/lib/utils';

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  activeMediaType: MediaType;
  onSelectMediaType: (mediaType: MediaType) => void;
  activeCollection: SidebarCollection;
  onSelectCollection: (collection: SidebarCollection) => void;
  counts: CollectionCounts;
  onOpenNewGameWithPreset: (preset: Partial<GameFormInput>) => void;
  customCollections?: CustomCollection[];
  activeCustomCollectionId?: string | null;
  onSelectCustomCollection?: (collectionId: string) => void;
  onCreateCustomCollection?: (name: string) => void;
  onRenameCustomCollection?: (collectionId: string, newName: string) => void;
  onDeleteCustomCollection?: (collectionId: string) => void;
  smartLists?: SmartList[];
  smartListCounts?: Record<string, number>;
  activeSmartListId?: string | null;
  onSelectSmartList?: (smartListId: string) => void;
  onOpenCreateSmartList?: () => void;
  onEditSmartList?: (smartList: SmartList) => void;
  onDeleteSmartList?: (smartListId: string) => void;
  activeDragPayload?: LibraryDragPayload | null;
  onDropOnCollection?: (
    collection: SidebarCollection,
    payload: LibraryDragPayload
  ) => void | Promise<void>;
  onDropOnCustomCollection?: (
    collectionId: string,
    payload: LibraryDragPayload
  ) => void;
  onOpenAiCurator?: () => void;
  curatorLabel?: string;
  communityEnabled?: boolean;
  communityOpen?: boolean;
  pendingGiftsCount?: number;
  onOpenCommunity?: () => void;
  onOpenKeyboardShortcuts?: () => void;
  onOpenSettings?: () => void;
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

export const Sidebar = memo(function Sidebar({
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
  smartLists = [],
  smartListCounts = {},
  activeSmartListId = null,
  onSelectSmartList,
  onOpenCreateSmartList,
  onEditSmartList,
  onDeleteSmartList,
  activeDragPayload = null,
  onDropOnCollection,
  onDropOnCustomCollection,
  onOpenAiCurator,
  curatorLabel,
  communityEnabled = false,
  communityOpen = false,
  pendingGiftsCount = 0,
  onOpenCommunity,
  onOpenKeyboardShortcuts,
  onOpenSettings,
}: SidebarProps) {
  const { locale, t, format } = useI18n();
  const [statusOpen, setStatusOpen] = useState(true);
  const [smartListsOpen, setSmartListsOpen] = useState(true);
  const [listsOpen, setListsOpen] = useState(true);
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);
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

  const extractDropPayload = (
    event: React.DragEvent
  ): LibraryDragPayload | null => {
    const rawMime = event.dataTransfer?.getData(REPLAY_DRAG_MIME);
    const rawText = event.dataTransfer?.getData('text/plain');
    return (
      parseLibraryDragPayload(rawMime) ??
      parseLibraryDragPayload(rawText) ??
      activeDragPayload
    );
  };

  const renderNavItem = (item: {
    id: SidebarCollection;
    icon: typeof LayoutGrid;
    fillWhenActive?: boolean;
  }) => {
    const Icon = item.icon;
    const label = collectionLabels[item.id];
    const isActive =
      !communityOpen &&
      !activeCustomCollectionId &&
      !activeSmartListId &&
      activeCollection === item.id;
    const count = counts[item.id];
    const droppable =
      isSidebarCollectionDroppable(item.id) && Boolean(onDropOnCollection);
    const dropKey = `col:${item.id}`;
    const isDragOver = dragOverKey === dropKey;

    return (
      <li key={item.id}>
        <ContextMenu>
          <ContextMenuTrigger asChild>
            <button
              type="button"
              data-testid={`sidebar-collection-${item.id}`}
              data-drop-active={isDragOver ? 'true' : undefined}
              onClick={() => onSelectCollection(item.id)}
              onDragOver={
                droppable
                  ? (e) => {
                      e.preventDefault();
                      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
                      if (dragOverKey !== dropKey) setDragOverKey(dropKey);
                    }
                  : undefined
              }
              onDragLeave={
                droppable
                  ? () => {
                      if (dragOverKey === dropKey) setDragOverKey(null);
                    }
                  : undefined
              }
              onDrop={
                droppable
                  ? (e) => {
                      e.preventDefault();
                      setDragOverKey(null);
                      const payload = extractDropPayload(e);
                      if (payload && onDropOnCollection) {
                        onDropOnCollection(item.id, payload);
                      }
                    }
                  : undefined
              }
              tabIndex={collapsed ? -1 : 0}
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                'group relative flex h-[32px] w-full items-center justify-between gap-2 rounded-[10px] px-2.5 text-[13px] leading-none transition-[background-color,box-shadow,color,transform] duration-120 active:scale-[0.985] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-inset',
                isDragOver
                  ? 'bg-[var(--accent)]/14 text-[var(--accent)] font-medium ring-2 ring-[var(--accent)] ring-inset scale-[1.01]'
                  : isActive
                    ? 'bg-[var(--sidebar-item-active)] shadow-[inset_0_1px_0_var(--sidebar-item-active-specular)] text-[var(--text-primary)] font-medium'
                    : 'text-[var(--text-primary)]/88 hover:bg-[var(--sidebar-item-hover)] hover:text-[var(--text-primary)] font-normal'
              )}
            >
              <span className="relative z-10 flex min-w-0 items-center gap-2.5">
                <Icon
                  className={cn(
                    'h-[15.5px] w-[15.5px] shrink-0 transition-colors duration-120',
                    isActive || isDragOver
                      ? 'text-[var(--accent)]'
                      : 'text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]',
                    (isActive || isDragOver) && item.fillWhenActive && 'fill-current'
                  )}
                  strokeWidth={isActive || isDragOver ? 2.05 : 1.75}
                />
                <span className="truncate">{label}</span>
              </span>
              {count > 0 && (
                <span
                  className={cn(
                    'relative z-10 text-[11.5px] tabular-nums transition-colors duration-120',
                    isDragOver
                      ? 'text-[var(--accent)] font-semibold'
                      : isActive
                        ? 'text-[var(--text-primary)]/75 font-medium'
                        : 'text-[var(--text-tertiary)] group-hover:text-[var(--text-secondary)]'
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
        width: collapsed ? 0 : 258,
        opacity: collapsed ? 0 : 1,
      }}
      transition={{ duration: 0.22, ease: APPLE_EASE }}
      className={cn(
        'hidden lg:block lg:shrink-0 lg:sticky lg:top-0 overflow-hidden select-none z-20',
        hasCustomTrafficLights ? 'lg:h-[calc(100dvh-38px)]' : 'lg:h-dvh'
      )}
    >
      {/* macOS Tahoe Floating Inset Liquid Glass Rail (Apple Music / Apple TV / Finder 26) */}
      <div className="h-full w-[258px] p-3 pr-1.5">
        <div
          data-testid="tahoe-floating-sidebar"
          className="replay-tahoe-sidebar flex h-full w-full flex-col overflow-hidden"
        >
          {/* macOS native overlay traffic-light clearance */}
          {isTauriMacOs && (
            <div
              data-tauri-drag-region
              aria-hidden="true"
              className="h-[20px] shrink-0"
            />
          )}

          {/* Quiet Top Brand Row — optically aligned to floating Toolbar capsules */}
          <div
            data-tauri-drag-region
            className="flex h-[52px] shrink-0 items-center justify-between gap-2 pl-3.5 pr-2.5"
          >
            <button
              type="button"
              onClick={() => onSelectCollection('all')}
              tabIndex={collapsed ? -1 : 0}
              className="inline-flex items-center gap-2 rounded-[9px] py-1 pr-2 text-left transition-opacity hover:opacity-85 active:opacity-70 cursor-pointer"
            >
              <ReplayLogo size={22} />
              <span className="apple-display text-[15px] font-semibold tracking-[-0.022em] text-[var(--text-primary)] whitespace-nowrap">
                REPLAY
              </span>
            </button>

            <button
              type="button"
              onClick={onToggleCollapse}
              tabIndex={collapsed ? -1 : 0}
              aria-label={t.sidebar.collapseSidebar}
              title={`${t.sidebar.collapseSidebar} (${sidebarShortcut})`}
              className="inline-flex h-7 w-7 items-center justify-center rounded-[8px] text-[var(--text-secondary)] hover:bg-[var(--sidebar-item-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              <SidebarToggleIcon collapsed={false} />
            </button>
          </div>

          {/* Native macOS Tahoe Segmented Control: Games | Anime */}
          <div className="px-2.5 pb-2.5 shrink-0">
            <div
              role="tablist"
              onKeyDown={handleMediaTabKeyDown}
              aria-label={t.media.switcherAria}
              className="relative grid grid-cols-2 rounded-[11px] bg-black/[0.052] dark:bg-white/[0.062] p-[3px] shadow-[inset_0_0.5px_1px_rgba(0,0,0,0.06)] dark:shadow-[inset_0_0.5px_1px_rgba(0,0,0,0.28)]"
            >
              {/* Pure GPU-composited sliding thumb — never drifts vertically on view/scroll restoration */}
              <span
                aria-hidden="true"
                data-testid="sidebar-media-thumb"
                style={{
                  transform:
                    activeMediaType === 'anime'
                      ? 'translate3d(100%, 0, 0)'
                      : 'translate3d(0%, 0, 0)',
                }}
                className="pointer-events-none absolute top-[3px] bottom-[3px] left-[3px] w-[calc(50%-3px)] rounded-[8px] bg-white dark:bg-[#3e3e44] shadow-[0_1px_2.5px_rgba(0,0,0,0.11),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_3px_rgba(0,0,0,0.44),inset_0_0.5px_0_rgba(255,255,255,0.16)] transition-transform duration-220 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform"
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
                    tabIndex={active && !collapsed ? 0 : -1}
                    onClick={() => onSelectMediaType(tab.id)}
                    className={cn(
                      'relative z-10 inline-flex h-[28px] items-center justify-center gap-1.5 rounded-[8px] text-[12px] font-medium transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                      active
                        ? 'text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    )}
                  >
                    <TabIcon
                      className={cn(
                        'h-[13.5px] w-[13.5px] shrink-0 transition-opacity duration-150',
                        active ? 'opacity-95 text-[var(--text-primary)]' : 'opacity-65'
                      )}
                      strokeWidth={active ? 2 : 1.8}
                    />
                    <span className="truncate">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Source List Groups (macOS Tahoe: monochrome default symbols, accent on selection, feathered inner scroll) */}
          <nav className="replay-sidebar-scroll-mask flex-1 overflow-y-auto px-2.5 pt-1.5 pb-4 space-y-4">
            <div>
              <p className="px-2.5 pb-1 text-[11px] font-semibold tracking-[0.01em] text-[var(--text-tertiary)]">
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
                    className="group relative flex h-[32px] w-full items-center justify-between gap-2 rounded-[10px] px-2.5 text-[13px] leading-none text-[var(--text-primary)]/88 hover:bg-[var(--sidebar-item-hover)] hover:text-[var(--text-primary)] active:scale-[0.985] font-normal transition-[background-color,color,transform] duration-120 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-inset"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Compass
                        className="h-[15.5px] w-[15.5px] shrink-0 text-[var(--text-secondary)] group-hover:text-[var(--text-primary)] transition-colors duration-120"
                        strokeWidth={1.75}
                      />
                      <span className="truncate">
                        {curatorLabel ||
                          (locale === 'en'
                            ? 'Personal Curator'
                            : locale === 'ja'
                              ? 'パーソナル・キュレーター'
                              : 'Curadoria Pessoal')}
                      </span>
                    </span>
                  </button>
                </li>
              )}
              {communityEnabled && onOpenCommunity && (
                <li>
                  <button
                    type="button"
                    data-testid="sidebar-open-community"
                    onClick={onOpenCommunity}
                    tabIndex={collapsed ? -1 : 0}
                    aria-current={communityOpen ? 'page' : undefined}
                    className={cn(
                      'group relative flex h-[32px] w-full items-center justify-between gap-2 rounded-[10px] px-2.5 text-[13px] leading-none transition-[background-color,box-shadow,color,transform] duration-120 active:scale-[0.985] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-inset',
                      communityOpen
                        ? 'bg-[var(--sidebar-item-active)] shadow-[inset_0_1px_0_var(--sidebar-item-active-specular)] text-[var(--text-primary)] font-medium'
                        : 'text-[var(--text-primary)]/88 hover:bg-[var(--sidebar-item-hover)] hover:text-[var(--text-primary)] font-normal'
                    )}
                  >
                    <span className="relative z-10 flex min-w-0 items-center gap-2.5">
                      <Users
                        className={cn(
                          'h-[15.5px] w-[15.5px] shrink-0 transition-colors duration-120',
                          communityOpen
                            ? 'text-[var(--accent)]'
                            : 'text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]'
                        )}
                        strokeWidth={communityOpen ? 2.05 : 1.75}
                      />
                      <span className="truncate">
                        {locale === 'en'
                          ? 'Community'
                          : locale === 'ja'
                            ? 'コミュニティ'
                            : 'Comunidade'}
                      </span>
                    </span>
                    {pendingGiftsCount > 0 && (
                      <span
                        data-testid="sidebar-community-gifts-count"
                        className="relative z-10 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--accent-solid)] px-1.5 text-[10.5px] font-semibold text-white tabular-nums"
                      >
                        {pendingGiftsCount}
                      </span>
                    )}
                  </button>
                </li>
              )}
            </ul>
          </div>

          <div className="group/sec">
            <button
              type="button"
              onClick={() => setStatusOpen((prev) => !prev)}
              tabIndex={collapsed ? -1 : 0}
              aria-expanded={statusOpen}
              className="flex min-h-[24px] w-full items-center justify-between gap-1.5 rounded-[7px] px-2.5 text-left text-[11px] font-semibold tracking-[0.01em] text-[var(--text-tertiary)] hover:text-[var(--text-secondary)] transition-colors cursor-pointer"
            >
              <span>{t.sidebar.statusSection}</span>
              <ChevronDown
                className={cn(
                  'h-3 w-3 transition-[transform,opacity] duration-180',
                  statusOpen
                    ? 'opacity-0 group-hover/sec:opacity-70 focus-visible:opacity-70'
                    : '-rotate-90 opacity-60'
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

          {/* macOS Finder / Apple Music Smart Lists (Dynamic Rule-Based Views) */}
          {smartLists.length > 0 && onSelectSmartList && (
            <div data-testid="sidebar-smart-lists-section" className="group/sec">
              <div className="flex items-center justify-between gap-1 pl-2.5 pr-1.5">
                <button
                  type="button"
                  onClick={() => setSmartListsOpen((prev) => !prev)}
                  tabIndex={collapsed ? -1 : 0}
                  aria-expanded={smartListsOpen}
                  className="flex min-h-[24px] flex-1 items-center gap-1.5 rounded-[6px] text-left text-[11px] font-semibold tracking-[0.01em] text-[var(--text-tertiary)] hover:text-[var(--text-secondary)] transition-colors cursor-pointer"
                >
                  <span>
                    {locale === 'en'
                      ? 'Smart Lists'
                      : locale === 'ja'
                        ? 'スマートリスト'
                        : 'Listas Inteligentes'}
                  </span>
                  <ChevronDown
                    className={cn(
                      'h-3 w-3 transition-[transform,opacity] duration-180',
                      smartListsOpen
                        ? 'opacity-0 group-hover/sec:opacity-70'
                        : '-rotate-90 opacity-60'
                    )}
                  />
                </button>
                {onOpenCreateSmartList && (
                  <button
                    type="button"
                    data-testid="sidebar-new-smart-list-button"
                    onClick={() => {
                      setSmartListsOpen(true);
                      onOpenCreateSmartList();
                    }}
                    tabIndex={collapsed ? -1 : 0}
                    aria-label={
                      locale === 'en'
                        ? 'New Smart List'
                        : locale === 'ja'
                          ? '新しいスマートリスト'
                          : 'Nova lista inteligente'
                    }
                    title={
                      locale === 'en'
                        ? 'New Smart List'
                        : locale === 'ja'
                          ? '新しいスマートリスト'
                          : 'Nova lista inteligente'
                    }
                    className="inline-flex h-6 w-6 items-center justify-center rounded-[6px] text-[var(--text-tertiary)] hover:bg-[var(--sidebar-item-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                  </button>
                )}
              </div>

              <AnimatePresence initial={false}>
                {smartListsOpen && (
                  <motion.ul
                    key="sidebar-smart-lists-body"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.16, ease: APPLE_EASE }}
                    className="overflow-hidden space-y-[2px]"
                  >
                    {smartLists.map((list) => {
                      const SmartIcon = getSmartListIconComponent(list.icon);
                      const isActive = !communityOpen && activeSmartListId === list.id;
                      const matchCount = smartListCounts[list.id] ?? 0;

                      const rowButton = (
                        <button
                          type="button"
                          data-testid={`sidebar-smart-list-${list.id}`}
                          onClick={() => onSelectSmartList(list.id)}
                          tabIndex={collapsed ? -1 : 0}
                          aria-current={isActive ? 'page' : undefined}
                          className={cn(
                            'group relative flex h-[32px] w-full items-center justify-between gap-2 rounded-[10px] px-2.5 text-[13px] leading-none transition-[background-color,box-shadow,color,transform] duration-120 active:scale-[0.985] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-inset',
                            isActive
                              ? 'bg-[var(--sidebar-item-active)] shadow-[inset_0_1px_0_var(--sidebar-item-active-specular)] text-[var(--text-primary)] font-medium'
                              : 'text-[var(--text-primary)]/88 hover:bg-[var(--sidebar-item-hover)] hover:text-[var(--text-primary)] font-normal'
                          )}
                        >
                          <span className="relative z-10 flex min-w-0 items-center gap-2.5">
                            <SmartIcon
                              className={cn(
                                'h-[15px] w-[15px] shrink-0 transition-colors duration-120',
                                isActive
                                  ? 'text-[var(--accent)]'
                                  : 'text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]'
                              )}
                              strokeWidth={isActive ? 2.05 : 1.75}
                            />
                            <span className="truncate">{list.name}</span>
                          </span>
                          {matchCount > 0 && (
                            <span
                              data-testid={`sidebar-smart-list-count-${list.id}`}
                              className={cn(
                                'relative z-10 text-[11.5px] tabular-nums transition-colors duration-120',
                                isActive
                                  ? 'text-[var(--text-primary)]/75 font-medium'
                                  : 'text-[var(--text-tertiary)] group-hover:text-[var(--text-secondary)]'
                              )}
                            >
                              {matchCount}
                            </span>
                          )}
                        </button>
                      );

                      if (list.isBuiltIn || (!onEditSmartList && !onDeleteSmartList)) {
                        return <li key={list.id}>{rowButton}</li>;
                      }

                      return (
                        <li key={list.id}>
                          <ContextMenu>
                            <ContextMenuTrigger asChild>{rowButton}</ContextMenuTrigger>
                            <ContextMenuContent>
                              {onEditSmartList && (
                                <ContextMenuItem
                                  onSelect={() => onEditSmartList(list)}
                                >
                                  <Pencil
                                    className="h-3.5 w-3.5 opacity-80"
                                    strokeWidth={1.85}
                                  />
                                  <span>
                                    {locale === 'en'
                                      ? 'Edit Rules'
                                      : locale === 'ja'
                                        ? '条件を編集'
                                        : 'Editar regras'}
                                  </span>
                                </ContextMenuItem>
                              )}
                              {onDeleteSmartList && (
                                <>
                                  <ContextMenuSeparator />
                                  <ContextMenuItem
                                    destructive
                                    onSelect={() => onDeleteSmartList(list.id)}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.85} />
                                    <span>{t.customLists.deleteList}</span>
                                  </ContextMenuItem>
                                </>
                              )}
                            </ContextMenuContent>
                          </ContextMenu>
                        </li>
                      );
                    })}
                  </motion.ul>
                )}
              </AnimatePresence>
            </div>
          )}

          {/* Apple Music-style Custom Lists / Playlists */}
          {onCreateCustomCollection && (
            <div data-testid="sidebar-custom-lists-section" className="group/sec">
              <div className="flex items-center justify-between gap-1 pl-2.5 pr-1.5">
                <button
                  type="button"
                  onClick={() => setListsOpen((prev) => !prev)}
                  tabIndex={collapsed ? -1 : 0}
                  aria-expanded={listsOpen}
                  className="flex min-h-[24px] flex-1 items-center gap-1.5 rounded-[6px] text-left text-[11px] font-semibold tracking-[0.01em] text-[var(--text-tertiary)] hover:text-[var(--text-secondary)] transition-colors cursor-pointer"
                >
                  <span>{t.customLists.sectionTitle}</span>
                  <ChevronDown
                    className={cn(
                      'h-3 w-3 transition-[transform,opacity] duration-180',
                      listsOpen
                        ? 'opacity-0 group-hover/sec:opacity-70'
                        : '-rotate-90 opacity-60'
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
                  className="inline-flex h-6 w-6 items-center justify-center rounded-[6px] text-[var(--text-tertiary)] hover:bg-[var(--sidebar-item-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={2} />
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
                          className="h-7 min-w-0 flex-1 rounded-[7px] border border-[var(--accent)] bg-[var(--bg-surface)] px-2 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/45"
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
                        className="group flex h-[32px] w-full items-center gap-2.5 rounded-[10px] px-2.5 text-[12.5px] leading-none text-[var(--text-tertiary)] hover:bg-[var(--sidebar-item-hover)] hover:text-[var(--text-primary)] active:scale-[0.985] transition-[background-color,color,transform] duration-120 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-inset"
                      >
                        <Plus
                          className="h-[15px] w-[15px] shrink-0 text-[var(--text-secondary)] group-hover:text-[var(--text-primary)] transition-colors duration-120"
                          strokeWidth={1.8}
                        />
                        <span className="truncate">{t.customLists.newListAria}</span>
                      </button>
                    ) : (
                      <ul className="space-y-[2px]">
                        {mediaCustomCollections.map((col) => {
                          const isActive =
                            !communityOpen &&
                            !activeSmartListId &&
                            activeCustomCollectionId === col.id;
                          const isRenaming = renamingListId === col.id;
                          const dropKey = `list:${col.id}`;
                          const isDragOver = dragOverKey === dropKey;
                          const canDrop = Boolean(onDropOnCustomCollection);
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
                                    className="h-7 min-w-0 flex-1 rounded-[7px] border border-[var(--accent)] bg-[var(--bg-surface)] px-2 text-[12.5px] text-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/45"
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
                                      data-drop-active={isDragOver ? 'true' : undefined}
                                      onClick={() => onSelectCustomCollection?.(col.id)}
                                      onDragOver={
                                        canDrop
                                          ? (e) => {
                                              e.preventDefault();
                                              if (e.dataTransfer) {
                                                e.dataTransfer.dropEffect = 'copy';
                                              }
                                              if (dragOverKey !== dropKey) {
                                                setDragOverKey(dropKey);
                                              }
                                            }
                                          : undefined
                                      }
                                      onDragLeave={
                                        canDrop
                                          ? () => {
                                              if (dragOverKey === dropKey) {
                                                setDragOverKey(null);
                                              }
                                            }
                                          : undefined
                                      }
                                      onDrop={
                                        canDrop
                                          ? (e) => {
                                              e.preventDefault();
                                              setDragOverKey(null);
                                              const payload = extractDropPayload(e);
                                              if (payload && onDropOnCustomCollection) {
                                                onDropOnCustomCollection(col.id, payload);
                                              }
                                            }
                                          : undefined
                                      }
                                      tabIndex={collapsed ? -1 : 0}
                                      aria-current={isActive ? 'page' : undefined}
                                      className={cn(
                                        'group relative flex h-[32px] w-full items-center justify-between gap-2 rounded-[10px] px-2.5 text-[13px] leading-none transition-[background-color,box-shadow,color,transform] duration-120 active:scale-[0.985] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-inset',
                                        isDragOver
                                          ? 'bg-[var(--accent)]/14 text-[var(--accent)] font-medium ring-2 ring-[var(--accent)] ring-inset scale-[1.01]'
                                          : isActive
                                            ? 'bg-[var(--sidebar-item-active)] shadow-[inset_0_1px_0_var(--sidebar-item-active-specular)] text-[var(--text-primary)] font-medium'
                                            : 'text-[var(--text-primary)]/88 hover:bg-[var(--sidebar-item-hover)] hover:text-[var(--text-primary)] font-normal'
                                      )}
                                    >
                                      <span className="relative z-10 flex min-w-0 items-center gap-2.5">
                                        <ListMusic
                                          className={cn(
                                            'h-[15px] w-[15px] shrink-0 transition-colors duration-120',
                                            isActive || isDragOver
                                              ? 'text-[var(--accent)]'
                                              : 'text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]'
                                          )}
                                          strokeWidth={isActive || isDragOver ? 2.05 : 1.75}
                                        />
                                        <span className="truncate">{col.name}</span>
                                      </span>
                                      {col.itemIds.length > 0 && (
                                        <span
                                          data-testid={`sidebar-custom-list-count-${col.id}`}
                                          className={cn(
                                            'relative z-10 text-[11.5px] tabular-nums transition-colors duration-120',
                                            isDragOver
                                              ? 'text-[var(--accent)] font-semibold'
                                              : isActive
                                                ? 'text-[var(--text-primary)]/75 font-medium'
                                                : 'text-[var(--text-tertiary)] group-hover:text-[var(--text-secondary)]'
                                          )}
                                        >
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

        {/* Quiet summary caption + discreet keyboard shortcuts & settings triggers */}
        <div className="shrink-0 flex items-center justify-between gap-2 border-t border-[var(--border-hairline)]/65 pl-3.5 pr-2.5 py-2.5">
          <span className="min-w-0 truncate text-[11px] font-medium text-[var(--text-tertiary)] tabular-nums">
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
          <div className="flex items-center gap-0.5 shrink-0">
            {onOpenKeyboardShortcuts && (
              <button
                type="button"
                data-testid="sidebar-shortcuts-button"
                onClick={onOpenKeyboardShortcuts}
                tabIndex={collapsed ? -1 : 0}
                aria-label={
                  locale === 'en'
                    ? 'Keyboard Shortcuts (?)'
                    : locale === 'ja'
                      ? 'キーボードショートカット (?)'
                      : 'Atalhos de teclado (?)'
                }
                title={
                  locale === 'en'
                    ? 'Keyboard Shortcuts (?)'
                    : locale === 'ja'
                      ? 'キーボードショートカット (?)'
                      : 'Atalhos de teclado (?)'
                }
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] text-[var(--text-secondary)] hover:bg-[var(--sidebar-item-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <Keyboard className="h-[14px] w-[14px]" strokeWidth={1.8} />
              </button>
            )}
            {onOpenSettings && (
              <button
                type="button"
                data-testid="sidebar-settings-button"
                onClick={onOpenSettings}
                tabIndex={collapsed ? -1 : 0}
                aria-label={
                  locale === 'en'
                    ? `Settings (${formatPlatformShortcut({ key: ',', mod: true })})`
                    : locale === 'ja'
                      ? `設定 (${formatPlatformShortcut({ key: ',', mod: true })})`
                      : `Ajustes (${formatPlatformShortcut({ key: ',', mod: true })})`
                }
                title={
                  locale === 'en'
                    ? `Settings (${formatPlatformShortcut({ key: ',', mod: true })})`
                    : locale === 'ja'
                      ? `設定 (${formatPlatformShortcut({ key: ',', mod: true })})`
                      : `Ajustes (${formatPlatformShortcut({ key: ',', mod: true })})`
                }
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] text-[var(--text-secondary)] hover:bg-[var(--sidebar-item-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <Settings className="h-[14px] w-[14px]" strokeWidth={1.8} />
              </button>
            )}
          </div>
        </div>
        </div>
      </div>
    </motion.aside>
  );
});

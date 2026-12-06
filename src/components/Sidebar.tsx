import { useState, type MouseEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeftRight,
  Bookmark,
  CheckCircle2,
  ChevronDown,
  CirclePlay,
  FolderOpen,
  Gamepad2,
  Heart,
  LayoutGrid,
  Moon,
  PanelLeftClose,
  PauseCircle,
  Plus,
  Sun,
  Tv,
  XCircle,
} from 'lucide-react';
import { ReplayLogo, SidebarToggleIcon } from '@/src/components/ReplayLogo';
import {
  detectAppPlatform,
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
import { APPLE_EASE, APPLE_SPRING } from '@/src/lib/motion';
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
  if (id === 'all') return {};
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
  theme,
  onToggleTheme,
  onOpenImportExport,
  onOpenNewGameWithPreset,
}: SidebarProps) {
  const { t, format } = useI18n();
  const [statusOpen, setStatusOpen] = useState(true);
  const appPlatform = detectAppPlatform();
  const hasCustomTrafficLights = shouldShowCustomTrafficLights(appPlatform);
  const isTauriMacOs = appPlatform === 'tauri-macos';
  const collectionLabels =
    activeMediaType === 'anime' ? t.animeCollections : t.collections;

  const renderNavItem = (item: {
    id: SidebarCollection;
    icon: typeof LayoutGrid;
    fillWhenActive?: boolean;
  }) => {
    const Icon = item.icon;
    const label = collectionLabels[item.id];
    const isActive = activeCollection === item.id;
    return (
      <li key={item.id}>
        <ContextMenu>
          <ContextMenuTrigger asChild>
            <motion.button
              type="button"
              whileTap={{ scale: 0.985 }}
              onClick={() => onSelectCollection(item.id)}
              tabIndex={collapsed ? -1 : 0}
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                'relative flex w-full items-center justify-between gap-2 rounded-[12px] px-3 py-2 text-[13.5px] transition-colors duration-150 cursor-pointer',
                isActive
                  ? 'text-[var(--accent)] font-medium'
                  : 'text-[var(--text-primary)]/90 hover:bg-[var(--bg-hover)] font-normal'
              )}
            >
              {isActive && (
                <motion.span
                  layoutId="sidebar-active-indicator"
                  transition={APPLE_SPRING}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-[12px] bg-[var(--bg-active)]"
                />
              )}
              <span className="relative z-10 flex items-center gap-2.5 truncate">
                <Icon
                  className={cn(
                    'h-[17px] w-[17px] shrink-0 transition-colors duration-150',
                    isActive
                      ? 'text-[var(--accent)]'
                      : 'text-[var(--text-secondary)]',
                    isActive && item.fillWhenActive && 'fill-current'
                  )}
                  strokeWidth={isActive ? 2.05 : 1.75}
                />
                <span className="truncate">{label}</span>
              </span>
              <span
                className={cn(
                  'relative z-10 text-[12px] tabular-nums transition-colors duration-150',
                  isActive ? 'text-[var(--accent)]' : 'text-[var(--text-tertiary)]'
                )}
              >
                {counts[item.id]}
              </span>
            </motion.button>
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
              <ContextMenuShortcut>⌘\</ContextMenuShortcut>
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
        width: collapsed ? 0 : 272,
        opacity: collapsed ? 0 : 1,
      }}
      transition={{ duration: 0.24, ease: APPLE_EASE }}
      className={cn(
        'hidden lg:block lg:shrink-0 lg:sticky lg:top-0 overflow-hidden select-none z-20',
        hasCustomTrafficLights ? 'lg:h-[calc(100dvh-38px)]' : 'lg:h-dvh'
      )}
    >
      {/* Floating Inset macOS Tahoe Liquid Glass Sidebar Sheet */}
      <div className="h-full w-[272px] p-3 pr-0">
        <div className="replay-glass-sidebar-panel flex h-full w-full flex-col overflow-hidden rounded-[22px]">
          {/* macOS native overlay traffic-light clearance */}
          {isTauriMacOs && (
            <div
              data-tauri-drag-region
              aria-hidden="true"
              className="h-[26px] shrink-0"
            />
          )}

          {/* Brand Header + Collapse Control */}
          <div
            data-tauri-drag-region
            className="flex h-[56px] shrink-0 items-center justify-between gap-2 pl-4 pr-3"
          >
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={() => onSelectCollection('all')}
              tabIndex={collapsed ? -1 : 0}
              className="inline-flex items-center gap-2.5 rounded-xl py-1 pr-2 text-left cursor-pointer"
            >
              <ReplayLogo size={27} />
              <span className="apple-display text-[16.5px] font-semibold tracking-[-0.02em] text-[var(--text-primary)] whitespace-nowrap">
                REPLAY
              </span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={onToggleCollapse}
              tabIndex={collapsed ? -1 : 0}
              aria-label={t.sidebar.collapseSidebar}
              title={`${t.sidebar.collapseSidebar} (⌘\\)`}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              <SidebarToggleIcon collapsed={false} />
            </motion.button>
          </div>

          {/* macOS Segmented Control: Games | Anime */}
          <div className="px-3 pb-2 shrink-0">
            <div
              role="tablist"
              aria-label={t.media.switcherAria}
              className="grid grid-cols-2 rounded-[11px] bg-[var(--bg-hover)] p-0.5 border border-[var(--border-hairline)]"
            >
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
                      'relative inline-flex h-[30px] items-center justify-center gap-1.5 rounded-[9px] text-[12.5px] font-medium transition-colors cursor-pointer',
                      active
                        ? 'text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId="sidebar-media-segment"
                        transition={APPLE_SPRING}
                        aria-hidden="true"
                        className="absolute inset-0 rounded-[9px] bg-[var(--bg-surface)] shadow-[0_1px_3px_rgba(0,0,0,0.09)]"
                      />
                    )}
                    <TabIcon
                      className={cn(
                        'relative z-10 h-3.5 w-3.5 shrink-0',
                        active ? 'text-[var(--accent)]' : 'opacity-75'
                      )}
                      strokeWidth={1.9}
                    />
                    <span className="relative z-10 truncate">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Navigation Lists (Concentric 12px items inside 22px panel) */}
          <nav className="flex-1 overflow-y-auto px-2.5 py-1.5 space-y-5">
            <div>
              <p className="px-3 pb-1.5 text-[11px] font-semibold text-[var(--text-tertiary)]">
                {t.sidebar.librarySection}
              </p>
              <ul className="space-y-0.5">{LIBRARY_ITEMS.map(renderNavItem)}</ul>
            </div>

            <div>
              <button
                type="button"
                onClick={() => setStatusOpen((prev) => !prev)}
                tabIndex={collapsed ? -1 : 0}
                aria-expanded={statusOpen}
                className="group flex w-full items-center justify-between rounded-lg px-3 pb-1.5 pt-0.5 text-[11px] font-semibold text-[var(--text-tertiary)] hover:text-[var(--text-secondary)] transition-colors cursor-pointer"
              >
                <span>{t.sidebar.statusSection}</span>
                <ChevronDown
                  className={cn(
                    'h-3.5 w-3.5 opacity-60 group-hover:opacity-100 transition-transform duration-200',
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
                    transition={{ duration: 0.18, ease: APPLE_EASE }}
                    className="overflow-hidden space-y-0.5"
                  >
                    {STATUS_ITEMS.map(renderNavItem)}
                  </motion.ul>
                )}
              </AnimatePresence>
            </div>
          </nav>

          {/* Serene Bottom Utility Strip */}
          <div className="flex h-[46px] shrink-0 items-center justify-between gap-2 border-t border-[var(--border-hairline)] px-4">
            <span className="truncate text-[11.5px] text-[var(--text-tertiary)] tabular-nums">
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
              <motion.button
                type="button"
                whileTap={{ scale: 0.9 }}
                onClick={onOpenImportExport}
                tabIndex={collapsed ? -1 : 0}
                aria-label={t.sidebar.importExport}
                title={t.sidebar.importExport}
                className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                <ArrowLeftRight className="h-[14.5px] w-[14.5px]" strokeWidth={1.85} />
              </motion.button>

              <motion.button
                type="button"
                whileTap={{ scale: 0.9 }}
                tabIndex={collapsed ? -1 : 0}
                onClick={(e: MouseEvent<HTMLButtonElement>) =>
                  onToggleTheme({
                    clientX: e.clientX,
                    clientY: e.clientY,
                    currentTarget: e.currentTarget,
                  })
                }
                aria-label={
                  theme === 'dark' ? t.sidebar.lightMode : t.sidebar.darkMode
                }
                title={
                  theme === 'dark' ? t.sidebar.lightMode : t.sidebar.darkMode
                }
                className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                {theme === 'dark' ? (
                  <Sun className="h-[14.5px] w-[14.5px]" strokeWidth={1.85} />
                ) : (
                  <Moon className="h-[14.5px] w-[14.5px]" strokeWidth={1.85} />
                )}
              </motion.button>
            </div>
          </div>
        </div>
      </div>
    </motion.aside>
  );
}

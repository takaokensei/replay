import { useState, type MouseEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeftRight,
  Bookmark,
  CheckCircle2,
  ChevronDown,
  CirclePlay,
  FolderOpen,
  Heart,
  LayoutGrid,
  Moon,
  PanelLeftClose,
  PauseCircle,
  Plus,
  Sun,
  XCircle,
} from 'lucide-react';
import { ReplayLogo, SidebarToggleIcon } from '@/src/components/ReplayLogo';
import { WindowTrafficLights } from '@/src/components/WindowTrafficLights';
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
  type SidebarCollection,
} from '@/src/lib/games-logic';
import { APPLE_EASE, APPLE_SPRING } from '@/src/lib/motion';
import type { ThemeMode, ThemeTransitionOrigin } from '@/src/hooks/useTheme';
import { cn } from '@/src/lib/utils';

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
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
  label: string;
  icon: typeof LayoutGrid;
  fillWhenActive?: boolean;
}> = [
  { id: 'all', label: 'Todos os jogos', icon: LayoutGrid },
  { id: 'favorites', label: 'Favoritos', icon: Heart, fillWhenActive: true },
];

const STATUS_ITEMS: Array<{
  id: SidebarCollection;
  label: string;
  icon: typeof CirclePlay;
  fillWhenActive?: boolean;
}> = [
  { id: 'playing', label: 'Jogando', icon: CirclePlay },
  { id: 'completed', label: 'Zerado', icon: CheckCircle2 },
  { id: 'wishlist', label: 'Quero jogar', icon: Bookmark, fillWhenActive: true },
  { id: 'paused', label: 'Pausado', icon: PauseCircle },
  { id: 'dropped', label: 'Abandonado', icon: XCircle },
];

function getPresetForCollection(id: SidebarCollection): Partial<GameFormInput> {
  if (id === 'all') return {};
  if (id === 'favorites') return { isFavorite: true };
  return { status: id as GameStatus };
}

export function Sidebar({
  collapsed,
  onToggleCollapse,
  activeCollection,
  onSelectCollection,
  counts,
  theme,
  onToggleTheme,
  onOpenImportExport,
  onOpenNewGameWithPreset,
}: SidebarProps) {
  const [statusOpen, setStatusOpen] = useState(true);
  const appPlatform = detectAppPlatform();
  const hasCustomTrafficLights = shouldShowCustomTrafficLights(appPlatform);
  const isTauriMacOs = appPlatform === 'tauri-macos';

  const renderNavItem = (item: {
    id: SidebarCollection;
    label: string;
    icon: typeof LayoutGrid;
    fillWhenActive?: boolean;
  }) => {
    const Icon = item.icon;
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
                <span className="truncate">{item.label}</span>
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

          <ContextMenuContent aria-label={`Opções de ${item.label}`}>
            <ContextMenuItem onSelect={() => onSelectCollection(item.id)}>
              <FolderOpen
                className="h-3.5 w-3.5 shrink-0 opacity-80"
                strokeWidth={1.85}
              />
              <span className="truncate">Abrir “{item.label}”</span>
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
                  ? 'Adicionar novo jogo'
                  : `Novo jogo em “${item.label}”`}
              </span>
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem onSelect={onToggleCollapse}>
              <PanelLeftClose
                className="h-3.5 w-3.5 shrink-0 opacity-80"
                strokeWidth={1.85}
              />
              <span>Recolher barra lateral</span>
              <ContextMenuShortcut>⌘\</ContextMenuShortcut>
            </ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>
      </li>
    );
  };

  return (
    <motion.aside
      aria-label="Navegação da biblioteca"
      aria-hidden={collapsed}
      initial={false}
      animate={{
        width: collapsed ? 0 : 272,
        opacity: collapsed ? 0 : 1,
      }}
      transition={{ duration: 0.24, ease: APPLE_EASE }}
      className="hidden lg:block lg:shrink-0 lg:sticky lg:top-0 lg:h-dvh overflow-hidden select-none z-20"
    >
      {/* Floating Inset macOS Tahoe Liquid Glass Sidebar Sheet */}
      <div className="h-full w-[272px] p-3 pr-0">
        <div className="replay-glass-sidebar-panel flex h-full w-full flex-col overflow-hidden rounded-[22px]">
          {/* Native Tauri Desktop Window Controls Row (Linux/Windows custom traffic lights, macOS native inset) */}
          {hasCustomTrafficLights && (
            <div
              data-tauri-drag-region
              className="flex h-[34px] shrink-0 items-center justify-between px-4 pt-1.5"
            >
              <WindowTrafficLights />
            </div>
          )}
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
            className="flex h-[54px] shrink-0 items-center justify-between gap-2 pl-4 pr-3"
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
              aria-label="Recolher barra lateral"
              title="Recolher barra lateral (⌘\)"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              <SidebarToggleIcon collapsed={false} />
            </motion.button>
          </div>

          {/* Navigation Lists (Concentric 12px items inside 22px panel) */}
          <nav className="flex-1 overflow-y-auto px-2.5 py-2 space-y-5">
            <div>
              <p className="px-3 pb-1.5 text-[11px] font-semibold text-[var(--text-tertiary)]">
                Biblioteca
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
                <span>Status</span>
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
              {counts.all} {counts.all === 1 ? 'jogo' : 'jogos'} ·{' '}
              {counts.totalHours} h
            </span>

            <div className="flex items-center gap-0.5 shrink-0">
              <motion.button
                type="button"
                whileTap={{ scale: 0.9 }}
                onClick={onOpenImportExport}
                tabIndex={collapsed ? -1 : 0}
                aria-label="Importar ou exportar biblioteca"
                title="Importar / Exportar"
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
                aria-label={theme === 'dark' ? 'Modo claro' : 'Modo escuro'}
                title={theme === 'dark' ? 'Modo claro' : 'Modo escuro'}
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

import type { RefObject } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeftRight,
  Check,
  ChevronLeft,
  EyeOff,
  Heart,
  LayoutGrid,
  List,
  LogIn,
  LogOut,
  Moon,
  MoreHorizontal,
  PauseCircle,
  Pencil,
  Plus,
  Search,
  Sun,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { ReplayLogo, SidebarToggleIcon } from '@/src/components/ReplayLogo';
import { UserAvatar } from '@/src/components/UserAvatar';
import { WindowTrafficLights } from '@/src/components/WindowTrafficLights';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/src/components/ui/dropdown-menu';
import type { GameItem, SidebarCollection } from '@/src/lib/games-logic';
import { APPLE_EASE, APPLE_SPRING, APPLE_SPRING_SNAPPY } from '@/src/lib/motion';
import type { ThemeMode, ThemeTransitionOrigin } from '@/src/hooks/useTheme';
import { cn } from '@/src/lib/utils';

export type LibraryViewMode = 'grid' | 'list';

export const COLLECTION_TITLES: Record<SidebarCollection, string> = {
  all: 'Todos os jogos',
  favorites: 'Favoritos',
  playing: 'Jogando',
  completed: 'Zerado',
  wishlist: 'Quero jogar',
  paused: 'Pausado',
  dropped: 'Abandonado',
};

interface ToolbarProps {
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  activeCollection: SidebarCollection;
  resultCount: number;
  viewMode: LibraryViewMode;
  onViewModeChange: (mode: LibraryViewMode) => void;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  searchInputRef?: RefObject<HTMLInputElement | null>;
  onOpenNewGame: () => void;
  onOpenImportExport: () => void;
  theme: ThemeMode;
  onToggleTheme: (origin?: ThemeTransitionOrigin) => void;
  reduceTransparency: boolean;
  onToggleReduceTransparency: () => void;
  user: User | null;
  authLoading: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  onSelectCollection: (collection: SidebarCollection) => void;
  selectedGame: GameItem | null;
  onBackToLibrary: () => void;
  onToggleFavoriteSelected?: () => void;
  onEditSelected?: () => void;
  onRequestDeleteSelected?: () => void;
}

export function Toolbar({
  sidebarCollapsed,
  onToggleSidebar,
  activeCollection,
  resultCount,
  viewMode,
  onViewModeChange,
  searchQuery,
  onSearchChange,
  searchInputRef,
  onOpenNewGame,
  onOpenImportExport,
  theme,
  onToggleTheme,
  reduceTransparency,
  onToggleReduceTransparency,
  user,
  authLoading,
  onSignIn,
  onSignOut,
  onSelectCollection,
  selectedGame,
  onBackToLibrary,
  onToggleFavoriteSelected,
  onEditSelected,
  onRequestDeleteSelected,
}: ToolbarProps) {
  const renderAccountMenu = () => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={
            user
              ? `Conta de ${user.displayName || user.email || 'usuário'}`
              : 'Menu da conta e preferências'
          }
          className="replay-glass-pill-interactive inline-flex h-[38px] w-[38px] items-center justify-center rounded-full cursor-pointer"
        >
          <UserAvatar user={user} size="sm" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[236px]">
        {!authLoading && user && (
          <>
            <div className="flex items-center gap-2.5 px-2.5 py-2">
              <UserAvatar user={user} size="sm" />
              <div className="min-w-0">
                <p className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
                  {user.displayName || 'Minha conta'}
                </p>
                <p className="truncate text-[11.5px] text-[var(--text-tertiary)]">
                  {user.email}
                </p>
              </div>
            </div>
            <DropdownMenuSeparator />
          </>
        )}

        {/* Extra status shortcuts on mobile */}
        <div className="lg:hidden">
          <DropdownMenuItem onSelect={() => onSelectCollection('paused')}>
            <PauseCircle className="h-4 w-4" />
            <span>Pausado</span>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onSelectCollection('dropped')}>
            <XCircle className="h-4 w-4" />
            <span>Abandonado</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
        </div>

        <DropdownMenuItem onSelect={onOpenImportExport}>
          <ArrowLeftRight className="h-4 w-4" />
          <span>Importar / Exportar</span>
        </DropdownMenuItem>

        <DropdownMenuItem
          onSelect={(e) => {
            const target = e.target instanceof HTMLElement ? e.target : null;
            onToggleTheme({ currentTarget: target });
          }}
        >
          {theme === 'dark' ? (
            <Sun className="h-4 w-4" />
          ) : (
            <Moon className="h-4 w-4" />
          )}
          <span>{theme === 'dark' ? 'Modo claro' : 'Modo escuro'}</span>
        </DropdownMenuItem>

        <DropdownMenuItem onSelect={onToggleReduceTransparency}>
          <EyeOff className="h-4 w-4" />
          <span className="flex-1">Reduzir transparência</span>
          {reduceTransparency && (
            <Check
              aria-hidden="true"
              className="h-3.5 w-3.5 shrink-0 opacity-90"
              strokeWidth={2.4}
            />
          )}
        </DropdownMenuItem>

        {!authLoading && (
          <>
            <DropdownMenuSeparator />
            {user ? (
              <DropdownMenuItem onSelect={onSignOut}>
                <LogOut className="h-4 w-4" />
                <span>Sair da conta</span>
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onSelect={onSignIn}>
                <LogIn className="h-4 w-4" />
                <span>Entrar com Google</span>
              </DropdownMenuItem>
            )}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  // Detail View: Borderless Full-Bleed Floating Liquid Glass Pills over Steam Hero Artwork
  if (selectedGame) {
    return (
      <header className="sticky top-0 z-30 -mb-[72px] min-h-[72px] pt-[env(safe-area-inset-top,0px)] pointer-events-none">
        <div
          data-tauri-drag-region
          className="mx-auto flex h-[72px] w-full max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-7 lg:px-7 pt-2.5"
        >
          <div className="pointer-events-auto flex items-center gap-2 min-w-0">
            <AnimatePresence initial={false}>
              {sidebarCollapsed && (
                <motion.div
                  key="expand-sidebar-detail"
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  transition={{ duration: 0.18, ease: APPLE_EASE }}
                  className="hidden lg:inline-flex items-center gap-2 shrink-0"
                >
                  <WindowTrafficLights className="replay-glass-pill h-[38px] rounded-full px-3.5" />
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.94 }}
                    onClick={onToggleSidebar}
                    aria-label="Expandir barra lateral"
                    title="Expandir barra lateral (⌘\)"
                    className="replay-glass-pill-interactive inline-flex h-[38px] w-[38px] items-center justify-center rounded-full text-[var(--text-primary)] shrink-0 cursor-pointer"
                  >
                    <SidebarToggleIcon collapsed />
                  </motion.button>
                </motion.div>
              )}
            </AnimatePresence>

            <motion.button
              type="button"
              whileTap={{ scale: 0.96, x: -2 }}
              onClick={onBackToLibrary}
              className="replay-glass-pill-interactive inline-flex h-[38px] items-center gap-1 rounded-full pl-2.5 pr-4 text-[13.5px] font-medium text-[var(--text-primary)] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4 text-[var(--accent)]" strokeWidth={2.3} />
              <span>Biblioteca</span>
            </motion.button>
          </div>

          {/* Floating Liquid Glass Action Group */}
          <div className="pointer-events-auto replay-glass-pill flex h-[38px] items-center gap-0.5 rounded-full p-1 shrink-0">
            <button
              type="button"
              onClick={onToggleFavoriteSelected}
              aria-label={
                selectedGame.isFavorite
                  ? `Remover ${selectedGame.title} dos favoritos`
                  : `Favoritar ${selectedGame.title}`
              }
              aria-pressed={selectedGame.isFavorite}
              className="inline-flex h-[30px] w-[32px] items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              <motion.span
                key={selectedGame.isFavorite ? 'tb-fav-on' : 'tb-fav-off'}
                initial={selectedGame.isFavorite ? { scale: 0.7 } : false}
                animate={{ scale: 1 }}
                transition={APPLE_SPRING_SNAPPY}
                className="inline-flex"
              >
                <Heart
                  className={cn(
                    'h-[16px] w-[16px] transition-colors',
                    selectedGame.isFavorite
                      ? 'fill-[var(--danger)] text-[var(--danger)]'
                      : 'text-[var(--text-primary)]/80'
                  )}
                  strokeWidth={1.9}
                />
              </motion.span>
            </button>

            <span
              aria-hidden="true"
              className="h-4 w-px bg-[var(--border-hairline)]"
            />

            <button
              type="button"
              onClick={onEditSelected}
              className="inline-flex h-[30px] items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Pencil className="h-3.5 w-3.5 opacity-80" strokeWidth={1.85} />
              <span>Editar</span>
            </button>

            <span
              aria-hidden="true"
              className="h-4 w-px bg-[var(--border-hairline)]"
            />

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Mais opções do jogo"
                  className="inline-flex h-[30px] w-[32px] items-center justify-center rounded-full text-[var(--text-primary)]/85 hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                >
                  <MoreHorizontal className="h-4 w-4" strokeWidth={2} />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={onEditSelected}>
                  <Pencil className="h-3.5 w-3.5" />
                  <span>Editar detalhes</span>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={onToggleFavoriteSelected}>
                  <Heart className="h-3.5 w-3.5" />
                  <span>
                    {selectedGame.isFavorite
                      ? 'Remover dos favoritos'
                      : 'Marcar como favorito'}
                  </span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  destructive
                  onSelect={onRequestDeleteSelected}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Excluir jogo</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>
    );
  }

  // Library View: Borderless Floating macOS Tahoe Liquid Glass Capsules (Finder / Apple Music)
  return (
    <header className="replay-toolbar-scrim sticky top-0 z-30 pt-[env(safe-area-inset-top,0px)]">
      <div
        data-tauri-drag-region
        className="mx-auto flex h-[62px] lg:h-[68px] w-full max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-7 lg:px-8"
      >
        {/* Left: Collapsed Sidebar Glass Pill (Desktop) or Brand + Collection (Mobile) */}
        <div className="flex items-center gap-2.5 min-w-0">
          <AnimatePresence initial={false}>
            {sidebarCollapsed && (
              <motion.div
                key="collapsed-brand-pill"
                initial={{ opacity: 0, scale: 0.94 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.94 }}
                transition={{ duration: 0.18, ease: APPLE_EASE }}
                className="replay-glass-pill hidden lg:flex h-[38px] items-center gap-2 rounded-full pl-3 pr-3 shrink-0"
              >
                <WindowTrafficLights className="mr-1" />
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.92 }}
                  onClick={onToggleSidebar}
                  aria-label="Expandir barra lateral"
                  title="Expandir barra lateral (⌘\)"
                  className="inline-flex h-[30px] w-[30px] -ml-1.5 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  <SidebarToggleIcon collapsed />
                </motion.button>
                <ReplayLogo size={22} />
                <span className="apple-display text-[13.5px] font-semibold text-[var(--text-primary)]">
                  REPLAY
                </span>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Mobile Title Row */}
          <div className="flex items-center gap-2 lg:hidden min-w-0">
            <ReplayLogo size={26} />
            <span className="apple-display truncate text-[17px] font-semibold text-[var(--text-primary)]">
              {COLLECTION_TITLES[activeCollection]}
            </span>
            <span className="text-[12.5px] text-[var(--text-tertiary)] tabular-nums shrink-0">
              {resultCount}
            </span>
          </div>
        </div>

        {/* Right: Floating Glass Control Clusters (Finder View Switcher + Search + CTA + Avatar) */}
        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          {/* Finder-style Liquid Glass View Mode Switcher */}
          <div
            role="group"
            aria-label="Modo de exibição"
            className="replay-glass-pill hidden sm:inline-flex h-[38px] items-center rounded-full p-1"
          >
            <button
              type="button"
              onClick={() => onViewModeChange('grid')}
              aria-label="Visualização em grade"
              aria-pressed={viewMode === 'grid'}
              title="Visualização em grade"
              className={cn(
                'relative inline-flex h-[28px] w-[34px] items-center justify-center rounded-full transition-colors cursor-pointer',
                viewMode === 'grid'
                  ? 'text-[var(--text-primary)]'
                  : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
              )}
            >
              {viewMode === 'grid' && (
                <motion.span
                  layoutId="toolbar-view-mode-pill"
                  transition={APPLE_SPRING}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-full bg-[var(--bg-hover)] dark:bg-white/12 shadow-[inset_0_0.5px_0_rgba(255,255,255,0.4)]"
                />
              )}
              <LayoutGrid className="relative z-10 h-[15px] w-[15px]" strokeWidth={1.9} />
            </button>

            <button
              type="button"
              onClick={() => onViewModeChange('list')}
              aria-label="Visualização em lista"
              aria-pressed={viewMode === 'list'}
              title="Visualização em lista"
              className={cn(
                'relative inline-flex h-[28px] w-[34px] items-center justify-center rounded-full transition-colors cursor-pointer',
                viewMode === 'list'
                  ? 'text-[var(--text-primary)]'
                  : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
              )}
            >
              {viewMode === 'list' && (
                <motion.span
                  layoutId="toolbar-view-mode-pill"
                  transition={APPLE_SPRING}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-full bg-[var(--bg-hover)] dark:bg-white/12 shadow-[inset_0_0.5px_0_rgba(255,255,255,0.4)]"
                />
              )}
              <List className="relative z-10 h-[15.5px] w-[15.5px]" strokeWidth={1.9} />
            </button>
          </div>

          {/* Floating Liquid Glass Search Capsule */}
          <div className="relative hidden md:block md:w-[220px] lg:w-[260px] xl:w-[300px]">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 z-10 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-tertiary)]"
              strokeWidth={1.9}
            />
            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Buscar jogos, estúdios ou notas"
              aria-label="Buscar na biblioteca"
              className="replay-glass-pill h-[38px] w-full rounded-full pl-9 pr-11 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] transition-all focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/25 focus-visible:outline-none"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Limpar busca"
                className="absolute right-2.5 top-1/2 z-10 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full bg-[var(--text-tertiary)]/20 text-[var(--text-secondary)] hover:bg-[var(--text-tertiary)]/30 hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                <X className="h-3 w-3" strokeWidth={2.3} />
              </button>
            ) : (
              <kbd
                aria-hidden="true"
                className="pointer-events-none absolute right-3.5 top-1/2 z-10 -translate-y-1/2 text-[11px] font-medium text-[var(--text-tertiary)] select-none"
              >
                ⌘K
              </kbd>
            )}
          </div>

          {/* Luminous Apple Blue Primary Action Capsule */}
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={onOpenNewGame}
            className="replay-primary-pill inline-flex h-[38px] items-center justify-center gap-1.5 rounded-full px-4 text-[13px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4" strokeWidth={2.25} />
            <span className="hidden sm:inline">Novo jogo</span>
            <span className="sm:hidden">Novo</span>
          </motion.button>

          {/* Circular Liquid Glass Account & Preferences Avatar */}
          {renderAccountMenu()}
        </div>
      </div>
    </header>
  );
}

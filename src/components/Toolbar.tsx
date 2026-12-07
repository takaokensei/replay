import { useEffect, useState, type RefObject } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDownCircle,
  ArrowLeftRight,
  Check,
  ChevronLeft,
  EyeOff,
  Gamepad2,
  Globe,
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
  SlidersHorizontal,
  Sun,
  Trash2,
  Tv,
  User as UserIcon,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { ReplayLogo, SidebarToggleIcon } from '@/src/components/ReplayLogo';
import { ProfileAvatarBadge } from '@/src/components/ProfileSwitcherModal';
import type { UserProfile } from '@/src/lib/profiles';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/src/components/ui/dropdown-menu';
import type {
  GameItem,
  MediaType,
  SidebarCollection,
} from '@/src/lib/games-logic';
import type { AppLocale } from '@/src/lib/i18n';
import { useI18n } from '@/src/hooks/useI18n';
import { APPLE_EASE, APPLE_SPRING, APPLE_SPRING_SNAPPY } from '@/src/lib/motion';
import type { ThemeMode, ThemeTransitionOrigin } from '@/src/hooks/useTheme';
import { cn } from '@/src/lib/utils';

export type LibraryViewMode = 'grid' | 'list';

interface ToolbarProps {
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  activeMediaType: MediaType;
  onSelectMediaType: (mediaType: MediaType) => void;
  activeCollection: SidebarCollection;
  resultCount: number;
  viewMode: LibraryViewMode;
  onViewModeChange: (mode: LibraryViewMode) => void;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  searchInputRef?: RefObject<HTMLInputElement | null>;
  onOpenNewGame: () => void;
  onOpenImportExport: () => void;
  onOpenProfile: () => void;
  activeProfile: UserProfile;
  onOpenProfileSwitcher: () => void;
  onOpenProfilePreferences: () => void;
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
  updateAvailableVersion?: string | null;
  onCheckForUpdates?: () => void;
}

export function Toolbar({
  sidebarCollapsed,
  onToggleSidebar,
  activeMediaType,
  onSelectMediaType,
  activeCollection,
  resultCount,
  viewMode,
  onViewModeChange,
  searchQuery,
  onSearchChange,
  searchInputRef,
  onOpenNewGame,
  onOpenImportExport,
  onOpenProfile,
  activeProfile,
  onOpenProfileSwitcher,
  onOpenProfilePreferences,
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
  updateAvailableVersion,
  onCheckForUpdates,
}: ToolbarProps) {
  const { t, locale, setLocale, localeDescriptor, supportedLocales, format } =
    useI18n();
  const isPt = locale === 'pt-BR';
  const [detailScrolled, setDetailScrolled] = useState(false);

  // Apple HIG Liquid Glass Scroll Edge Effect: keep detail header pure over hero at y=0,
  // and fade in a calm top scrim once scrolling past the hero banner so pills never collide with content.
  useEffect(() => {
    if (!selectedGame) {
      setDetailScrolled(false);
      return;
    }
    const readScroll = () => {
      const top =
        window.scrollY ||
        document.documentElement.scrollTop ||
        document.body.scrollTop ||
        0;
      setDetailScrolled(top > 92);
    };
    readScroll();
    window.addEventListener('scroll', readScroll, { passive: true });
    return () => window.removeEventListener('scroll', readScroll);
  }, [selectedGame]);

  const collectionLabels =
    activeMediaType === 'anime' ? t.animeCollections : t.collections;

  const renderLanguagePicker = (className?: string) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-testid="language-switcher-trigger"
          aria-label={`${t.toolbar.language}: ${localeDescriptor.nativeName}`}
          title={`${t.toolbar.language}: ${localeDescriptor.nativeName}`}
          className={cn(
            'replay-glass-pill-interactive inline-flex h-[38px] items-center gap-1.5 rounded-full px-3 text-[12px] font-medium text-[var(--text-primary)] cursor-pointer shrink-0',
            className
          )}
        >
          <Globe className="h-[14.5px] w-[14.5px] text-[var(--text-secondary)]" strokeWidth={1.85} />
          <span className="tabular-nums tracking-[0.02em]">
            {localeDescriptor.shortCode}
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="min-w-[208px] max-h-[300px] overflow-y-auto"
      >
        <div className="px-2.5 py-1.5 text-[11.5px] font-semibold text-[var(--text-tertiary)]">
          {t.toolbar.language}
        </div>
        <DropdownMenuRadioGroup
          value={locale}
          onValueChange={(value) => setLocale(value as AppLocale)}
        >
          {supportedLocales.map((item) => (
            <DropdownMenuRadioItem
              key={item.code}
              value={item.code}
              data-testid={`locale-option-${item.code}`}
            >
              <span className="flex-1 truncate">{item.nativeName}</span>
              <span className="text-[11px] opacity-60 tabular-nums">
                {item.shortCode}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const renderAccountMenu = () => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-testid="account-menu-trigger"
          aria-label={
            user
              ? format(t.toolbar.accountOf, {
                  name: activeProfile.name || user.displayName || user.email || 'user',
                })
              : `${activeProfile.name} · ${t.toolbar.accountMenu}`
          }
          className="replay-glass-pill-interactive inline-flex h-[38px] items-center gap-2 rounded-full pl-1.5 pr-1.5 xl:pr-3 cursor-pointer shrink-0"
        >
          <ProfileAvatarBadge profile={activeProfile} size="xs" />
          <span className="hidden xl:inline max-w-[96px] truncate text-[12.5px] font-medium text-[var(--text-primary)]">
            {activeProfile.name}
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[252px]">
        <div className="flex items-center gap-2.5 px-2.5 py-2">
          <ProfileAvatarBadge profile={activeProfile} size="sm" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
              {activeProfile.name}
            </p>
            <p className="truncate text-[11.5px] text-[var(--text-tertiary)]">
              {!authLoading && user ? user.email : t.toolbar.localDemoMode}
            </p>
          </div>
        </div>
        <DropdownMenuSeparator />

        <DropdownMenuItem
          data-testid="menu-switch-profile"
          onSelect={onOpenProfileSwitcher}
        >
          <Users className="h-4 w-4 text-[var(--accent)]" />
          <span className="flex-1">
            {isPt ? 'Trocar perfil…' : 'Switch Profile…'}
          </span>
          <span className="text-[11px] text-[var(--text-tertiary)] tabular-nums">
            ⌘⇧P
          </span>
        </DropdownMenuItem>

        <DropdownMenuItem
          data-testid="menu-profile-preferences"
          onSelect={onOpenProfilePreferences}
        >
          <SlidersHorizontal className="h-4 w-4" />
          <span>
            {isPt ? 'Preferências e Streaming…' : 'Streaming & Preferences…'}
          </span>
        </DropdownMenuItem>

        <DropdownMenuItem
          data-testid="menu-view-profile"
          onSelect={onOpenProfile}
        >
          <UserIcon className="h-4 w-4" />
          <span>{t.profile.viewProfile}</span>
        </DropdownMenuItem>

        <DropdownMenuSeparator />

        {/* Extra status shortcuts on mobile */}
        <div className="lg:hidden">
          <DropdownMenuItem onSelect={() => onSelectCollection('paused')}>
            <PauseCircle className="h-4 w-4" />
            <span>{collectionLabels.paused}</span>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onSelectCollection('dropped')}>
            <XCircle className="h-4 w-4" />
            <span>{collectionLabels.dropped}</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
        </div>

        <DropdownMenuItem onSelect={onOpenImportExport}>
          <ArrowLeftRight className="h-4 w-4" />
          <span>{t.sidebar.importExport}</span>
        </DropdownMenuItem>

        <DropdownMenuSub>
          <DropdownMenuSubTrigger data-testid="account-language-submenu">
            <Globe className="h-4 w-4" />
            <span className="flex-1">{t.toolbar.language}</span>
            <span className="text-[11.5px] opacity-65 tabular-nums">
              {localeDescriptor.shortCode}
            </span>
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup
              value={locale}
              onValueChange={(value) => setLocale(value as AppLocale)}
            >
              {supportedLocales.map((item) => (
                <DropdownMenuRadioItem
                  key={item.code}
                  value={item.code}
                >
                  <span className="flex-1 truncate">{item.nativeName}</span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>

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
          <span>
            {theme === 'dark' ? t.sidebar.lightMode : t.sidebar.darkMode}
          </span>
        </DropdownMenuItem>

        <DropdownMenuItem onSelect={onToggleReduceTransparency}>
          <EyeOff className="h-4 w-4" />
          <span className="flex-1">{t.toolbar.reduceTransparency}</span>
          {reduceTransparency && (
            <Check
              aria-hidden="true"
              className="h-3.5 w-3.5 shrink-0 opacity-90"
              strokeWidth={2.4}
            />
          )}
        </DropdownMenuItem>

        {onCheckForUpdates && (
          <DropdownMenuItem onSelect={onCheckForUpdates}>
            <ArrowDownCircle className="h-4 w-4" />
            <span className="flex-1">
              {updateAvailableVersion
                ? format(t.titlebar.updateVersionPill, {
                    version: updateAvailableVersion,
                  })
                : t.toolbar.checkForUpdates}
            </span>
            {updateAvailableVersion && (
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full bg-[var(--accent)] shrink-0"
              />
            )}
          </DropdownMenuItem>
        )}

        {!authLoading && (
          <>
            <DropdownMenuSeparator />
            {user ? (
              <DropdownMenuItem onSelect={onSignOut}>
                <LogOut className="h-4 w-4" />
                <span>{t.toolbar.signOut}</span>
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onSelect={onSignIn}>
                <LogIn className="h-4 w-4" />
                <span>{t.toolbar.signInGoogle}</span>
              </DropdownMenuItem>
            )}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  // Detail View: Borderless Full-Bleed Floating Liquid Glass Pills with Scroll Edge Effect
  if (selectedGame) {
    return (
      <header className="sticky top-0 z-30 -mb-[72px] min-h-[72px] pt-[env(safe-area-inset-top,0px)] pointer-events-none">
        <div
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute inset-x-0 top-0 h-[84px] transition-opacity duration-200 ease-out',
            detailScrolled ? 'opacity-100' : 'opacity-0'
          )}
          style={{
            background:
              'linear-gradient(180deg, var(--bg-canvas) 0%, color-mix(in srgb, var(--bg-canvas) 82%, transparent) 58%, transparent 100%)',
          }}
        />
        <div
          data-tauri-drag-region
          className="relative mx-auto flex h-[72px] w-full max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-7 lg:px-7 pt-2.5"
        >
          <div className="pointer-events-auto flex items-center gap-2 min-w-0">
            <AnimatePresence initial={false}>
              {sidebarCollapsed && (
                <motion.button
                  key="expand-sidebar-detail"
                  type="button"
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  transition={{ duration: 0.18, ease: APPLE_EASE }}
                  whileTap={{ scale: 0.94 }}
                  onClick={onToggleSidebar}
                  aria-label={t.sidebar.expandSidebar}
                  title={`${t.sidebar.expandSidebar} (⌘\\)`}
                  className="replay-glass-pill-interactive hidden lg:inline-flex h-[38px] w-[38px] items-center justify-center rounded-full text-[var(--text-primary)] shrink-0 cursor-pointer"
                >
                  <SidebarToggleIcon collapsed />
                </motion.button>
              )}
            </AnimatePresence>

            <motion.button
              type="button"
              whileTap={{ scale: 0.96, x: -2 }}
              onClick={onBackToLibrary}
              className="replay-glass-pill-interactive inline-flex h-[38px] items-center gap-1 rounded-full pl-2.5 pr-4 text-[13.5px] font-medium text-[var(--text-primary)] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4 text-[var(--accent)]" strokeWidth={2.3} />
              <span>{t.toolbar.backToLibrary}</span>
            </motion.button>
          </div>

          {/* Floating Liquid Glass Action Group + Language Switcher */}
          <div className="pointer-events-auto flex items-center gap-2 shrink-0">
            {renderLanguagePicker('hidden sm:inline-flex')}

            <div className="replay-glass-pill flex h-[38px] items-center gap-0.5 rounded-full p-1 shrink-0">
              <button
                type="button"
                onClick={onToggleFavoriteSelected}
                aria-label={
                  selectedGame.isFavorite
                    ? format(t.gameActions.unfavoriteGame, {
                        title: selectedGame.title,
                      })
                    : format(t.gameActions.favoriteGame, {
                        title: selectedGame.title,
                      })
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
                <span>{t.toolbar.edit}</span>
              </button>

              <span
                aria-hidden="true"
                className="h-4 w-px bg-[var(--border-hairline)]"
              />

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label={
                      selectedGame.mediaType === 'anime'
                        ? t.media.moreAnimeOptions
                        : t.toolbar.moreGameOptions
                    }
                    className="inline-flex h-[30px] w-[32px] items-center justify-center rounded-full text-[var(--text-primary)]/85 hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                  >
                    <MoreHorizontal className="h-4 w-4" strokeWidth={2} />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={onEditSelected}>
                    <Pencil className="h-3.5 w-3.5" />
                    <span>{t.toolbar.editDetails}</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={onToggleFavoriteSelected}>
                    <Heart className="h-3.5 w-3.5" />
                    <span>
                      {selectedGame.isFavorite
                        ? t.toolbar.removeFromFavorites
                        : t.toolbar.addToFavorites}
                    </span>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    destructive
                    onSelect={onRequestDeleteSelected}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>
                      {selectedGame.mediaType === 'anime'
                        ? t.media.deleteAnime
                        : t.toolbar.deleteGame}
                    </span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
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
                className="replay-glass-pill hidden lg:flex h-[38px] items-center gap-1.5 rounded-full pl-1.5 pr-3 shrink-0"
              >
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.92 }}
                  onClick={onToggleSidebar}
                  aria-label={t.sidebar.expandSidebar}
                  title={`${t.sidebar.expandSidebar} (⌘\\)`}
                  className="inline-flex h-[30px] w-[30px] items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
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

          {/* Mobile Title + Compact Media Switcher */}
          <div className="flex items-center gap-2 lg:hidden min-w-0">
            <ReplayLogo size={26} />
            <span className="apple-display truncate text-[16.5px] font-semibold text-[var(--text-primary)]">
              {collectionLabels[activeCollection]}
            </span>
            <span className="text-[12.5px] text-[var(--text-tertiary)] tabular-nums shrink-0">
              {resultCount}
            </span>
            <div
              role="tablist"
              aria-label={t.media.switcherAria}
              className="ml-1 inline-flex items-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5 shrink-0"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeMediaType === 'game'}
                aria-label={t.media.games}
                onClick={() => onSelectMediaType('game')}
                className={cn(
                  'inline-flex h-6 w-7 items-center justify-center rounded-full transition-colors cursor-pointer',
                  activeMediaType === 'game'
                    ? 'bg-[var(--bg-surface)] text-[var(--accent)] shadow-xs'
                    : 'text-[var(--text-tertiary)]'
                )}
              >
                <Gamepad2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeMediaType === 'anime'}
                aria-label={t.media.anime}
                onClick={() => onSelectMediaType('anime')}
                className={cn(
                  'inline-flex h-6 w-7 items-center justify-center rounded-full transition-colors cursor-pointer',
                  activeMediaType === 'anime'
                    ? 'bg-[var(--bg-surface)] text-[var(--accent)] shadow-xs'
                    : 'text-[var(--text-tertiary)]'
                )}
              >
                <Tv className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Right: Floating Glass Control Clusters (View Switcher + Search + CTA + Language + Avatar) */}
        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          {/* Finder-style Liquid Glass View Mode Switcher */}
          <div
            role="group"
            aria-label={t.toolbar.viewModeGroup}
            className="replay-glass-pill relative hidden sm:inline-flex h-[38px] items-center rounded-full p-1"
          >
            <span
              aria-hidden="true"
              className={cn(
                'pointer-events-none absolute top-1 left-1 h-[28px] w-[34px] rounded-full bg-[var(--bg-hover)] dark:bg-white/12 shadow-[inset_0_0.5px_0_rgba(255,255,255,0.4)] transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]',
                viewMode === 'list' ? 'translate-x-[34px]' : 'translate-x-0'
              )}
            />
            <button
              type="button"
              onClick={() => onViewModeChange('grid')}
              aria-label={t.toolbar.gridView}
              aria-pressed={viewMode === 'grid'}
              title={t.toolbar.gridView}
              className={cn(
                'relative inline-flex h-[28px] w-[34px] items-center justify-center rounded-full transition-colors cursor-pointer',
                viewMode === 'grid'
                  ? 'text-[var(--text-primary)]'
                  : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
              )}
            >
              <LayoutGrid className="relative z-10 h-[15px] w-[15px]" strokeWidth={1.9} />
            </button>

            <button
              type="button"
              onClick={() => onViewModeChange('list')}
              aria-label={t.toolbar.listView}
              aria-pressed={viewMode === 'list'}
              title={t.toolbar.listView}
              className={cn(
                'relative inline-flex h-[28px] w-[34px] items-center justify-center rounded-full transition-colors cursor-pointer',
                viewMode === 'list'
                  ? 'text-[var(--text-primary)]'
                  : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
              )}
            >
              <List className="relative z-10 h-[15.5px] w-[15.5px]" strokeWidth={1.9} />
            </button>
          </div>

          {/* Floating Liquid Glass Search Capsule */}
          <div className="relative hidden md:block md:w-[210px] lg:w-[248px] xl:w-[290px]">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 z-10 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-tertiary)]"
              strokeWidth={1.9}
            />
            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={
                activeMediaType === 'anime'
                  ? t.media.searchAnimePlaceholder
                  : t.toolbar.searchPlaceholder
              }
              aria-label={t.toolbar.searchAria}
              className="replay-glass-pill h-[38px] w-full rounded-full pl-9 pr-11 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] transition-[border-color,box-shadow,background-color] duration-150 focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/25 focus-visible:outline-none"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label={t.toolbar.clearSearch}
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
            <span className="hidden sm:inline">
              {activeMediaType === 'anime' ? t.media.newAnime : t.toolbar.newGame}
            </span>
            <span className="sm:hidden">{t.toolbar.newGameShort}</span>
          </motion.button>

          {/* Compact Liquid Glass Language Switcher (Desktop/Tablet) */}
          {renderLanguagePicker('hidden sm:inline-flex')}

          {/* Circular Liquid Glass Account & Preferences Avatar */}
          {renderAccountMenu()}
        </div>
      </div>
    </header>
  );
}

import { handleMediaTabKeyDown } from '@/src/lib/media-tab-navigation';
import { memo, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDownCircle,
  ArrowLeftRight,
  Check,
  ChevronLeft,
  Compass,
  Database,
  EyeOff,
  Folder,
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
  RefreshCw,
  Search,
  Settings,
  SlidersHorizontal,
  Sun,
  Trash2,
  Tv,
  User as UserIcon,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import type { User } from '@firebase/auth';
import { FavoriteToggleButton } from '@/src/components/FavoriteToggleButton';
import { PgSyncStatusBadge } from '@/src/components/PgSyncStatusBadge';
import { ReplayLogo, SidebarToggleIcon } from '@/src/components/ReplayLogo';
import { ProfileAvatarBadge } from '@/src/components/ProfileAvatarBadge';
import { PWAInstallMenuItem } from '@/src/components/PWAInstallButton';
import { formatPlatformShortcut } from '@/src/lib/api';
import type { PgSyncSnapshot } from '@/src/lib/pg-offline-queue';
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
import {
  UNIFIED_SEARCH_LISTBOX_ID,
  formatUnifiedSearchLiveStatus,
  getUnifiedSearchOptionId,
  resolveUnifiedSearchActiveDescendant,
  stepUnifiedSearchIndex,
  type UnifiedSearchHit,
  type UnifiedSearchResults,
} from '@/src/lib/unified-search';
import { useI18n } from '@/src/hooks/useI18n';
import {
  APPLE_EASE,
  computeCollapsedTitleProgress,
  computeScrollEdgeProgress,
  getScrollEdgeRange,
  shouldShowSyncBadgeInToolbar,
} from '@/src/lib/motion';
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
  onOpenSettings?: () => void;
  onOpenOnboarding?: () => void;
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
  profileOpen?: boolean;
  onCloseProfile?: () => void;
  onBackToLibrary: () => void;
  onToggleFavoriteSelected?: () => void;
  onEditSelected?: () => void;
  onRequestDeleteSelected?: () => void;
  updateAvailableVersion?: string | null;
  onCheckForUpdates?: () => void;
  unifiedSearchResults?: UnifiedSearchResults;
  onSelectSearchHit?: (hit: UnifiedSearchHit) => void;
  onOpenSpotlight?: () => void;
  collapsedTitle?: string;
  collapsedCount?: number;
  pgSync?: PgSyncSnapshot;
  onSyncPgNow?: () => void;
  onClearPgQueue?: () => void;
}

export const Toolbar = memo(function Toolbar({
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
  onOpenSettings,
  onOpenOnboarding,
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
  profileOpen = false,
  onCloseProfile,
  onBackToLibrary,
  onToggleFavoriteSelected,
  onEditSelected,
  onRequestDeleteSelected,
  updateAvailableVersion,
  onCheckForUpdates,
  unifiedSearchResults,
  onSelectSearchHit,
  onOpenSpotlight,
  collapsedTitle,
  collapsedCount,
  pgSync,
  onSyncPgNow,
  onClearPgQueue,
}: ToolbarProps) {
  const { t, locale, setLocale, localeDescriptor, supportedLocales, format } =
    useI18n();
  const isPt = locale === 'pt-BR';
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeHitIndex, setActiveHitIndex] = useState(0);
  const searchContainerRef = useRef<HTMLDivElement | null>(null);
  const scrollEdgeRef = useRef<HTMLDivElement | null>(null);
  const collapsedTitleRef = useRef<HTMLDivElement | null>(null);
  const showToolbarSyncPill = shouldShowSyncBadgeInToolbar(pgSync);

  const flatHits = unifiedSearchResults?.flat ?? [];
  const showSearchPopover =
    searchOpen &&
    searchQuery.trim().length >= 2 &&
    Boolean(onSelectSearchHit) &&
    flatHits.length > 0;

  const flatIndexById = useMemo(
    () => new Map(flatHits.map((hit, idx) => [hit.id, idx])),
    [flatHits]
  );

  const activeOptionId = resolveUnifiedSearchActiveDescendant(
    flatHits,
    activeHitIndex,
    showSearchPopover
  );

  const searchLiveStatus = formatUnifiedSearchLiveStatus(
    flatHits.length,
    searchQuery,
    isPt
  );

  useEffect(() => {
    setActiveHitIndex(0);
  }, [searchQuery]);

  useEffect(() => {
    if (!showSearchPopover || !activeOptionId) return;
    document
      .getElementById(activeOptionId)
      ?.scrollIntoView({ block: 'nearest' });
  }, [showSearchPopover, activeOptionId]);

  useEffect(() => {
    if (!searchOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(event.target as Node)
      ) {
        setSearchOpen(false);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    return () => window.removeEventListener('mousedown', handlePointerDown);
  }, [searchOpen]);

  // Apple HIG Liquid Glass Scroll Edge Effect (ScrollEdgeEffectStyle.soft):
  // Continuously maps primary vertical scroll to smoothstep opacity via direct DOM ref
  // (0 React re-renders per scroll frame; ignores horizontal carousels, menus, and sidebars).
  useEffect(() => {
    const mode = selectedGame ? 'detail' : profileOpen ? 'profile' : 'library';
    const { startPx, endPx } = getScrollEdgeRange(mode);
    const customScroller = document.querySelector<HTMLElement>(
      '[data-replay-scroll-container="true"]'
    );
    let rafId: number | null = null;

    const applyEdgeOpacity = () => {
      rafId = null;
      const winTop =
        window.scrollY ||
        document.documentElement.scrollTop ||
        document.body.scrollTop ||
        0;
      const customTop = customScroller ? customScroller.scrollTop : 0;
      const scrollTop = Math.max(winTop, customTop);

      const el = scrollEdgeRef.current;
      if (el) {
        const progress = computeScrollEdgeProgress(scrollTop, startPx, endPx);
        el.style.opacity = String(progress);
        el.dataset.scrollProgress = String(progress);
      }

      const titleEl = collapsedTitleRef.current;
      if (titleEl) {
        const titleProgress = computeCollapsedTitleProgress(scrollTop, mode);
        titleEl.style.opacity = String(titleProgress);
        titleEl.style.transform = `translate3d(0, ${(1 - titleProgress) * 5}px, 0)`;
        titleEl.dataset.titleProgress = String(titleProgress);
      }
    };

    const scheduleSync = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(applyEdgeOpacity);
    };

    applyEdgeOpacity();
    window.addEventListener('scroll', scheduleSync, { passive: true });
    window.addEventListener('resize', scheduleSync, { passive: true });
    customScroller?.addEventListener('scroll', scheduleSync, { passive: true });

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener('scroll', scheduleSync);
      window.removeEventListener('resize', scheduleSync);
      customScroller?.removeEventListener('scroll', scheduleSync);
    };
  }, [selectedGame, profileOpen]);

  const collectionLabels =
    activeMediaType === 'anime' ? t.animeCollections : t.collections;
  const spotlightShortcut = formatPlatformShortcut({ key: 'K', mod: true });
  const sidebarShortcut = formatPlatformShortcut({ key: '\\', mod: true });
  const profileSwitcherShortcut = formatPlatformShortcut({
    key: 'P',
    mod: true,
    shift: true,
  });
  const settingsShortcut = formatPlatformShortcut({ key: ',', mod: true });

  const skipAccountMenuCloseFocusRef = useRef(false);
  const selectModalAction = (action: () => void) => () => {
    skipAccountMenuCloseFocusRef.current = true;
    action();
  };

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
          className="replay-glass-pill-interactive inline-flex h-[38px] lg:h-[36px] items-center gap-2 rounded-full pl-1.5 pr-1.5 xl:pr-3 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/75 focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--bg-canvas)]"
        >
          <span aria-hidden="true"><ProfileAvatarBadge profile={activeProfile} size="xs" /></span>
          <span className="hidden xl:inline max-w-[96px] truncate text-[12.5px] font-medium text-[var(--text-primary)]">
            {activeProfile.name}
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="min-w-[260px]"
        onCloseAutoFocus={(event) => {
          if (skipAccountMenuCloseFocusRef.current) {
            skipAccountMenuCloseFocusRef.current = false;
            event.preventDefault();
          }
        }}
      >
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
        {pgSync && (
          <DropdownMenuItem
            data-testid="account-menu-sync-status"
            onSelect={() => {
              if (pgSync.isAuthenticated && onSyncPgNow) {
                onSyncPgNow();
              } else if (!pgSync.isAuthenticated) {
                onSignIn();
              }
            }}
            className="text-[12px]"
          >
            {pgSync.phase === 'syncing' ? (
              <RefreshCw className="h-3.5 w-3.5 text-[var(--accent)] animate-spin" />
            ) : (
              <Database
                className={cn(
                  'h-3.5 w-3.5',
                  pgSync.phase === 'synced' || pgSync.phase === 'queued'
                    ? 'text-[var(--accent)]'
                    : pgSync.phase === 'error'
                      ? 'text-[var(--danger)]'
                      : 'text-[var(--text-tertiary)]'
                )}
              />
            )}
            <span className="flex-1 truncate text-[var(--text-secondary)]">
              {t.pgSync.title}
            </span>
            <span
              className={cn(
                'text-[11px] font-medium tabular-nums shrink-0',
                pgSync.phase === 'error'
                  ? 'text-[var(--danger)]'
                  : pgSync.phase === 'synced' ||
                      pgSync.phase === 'syncing' ||
                      pgSync.phase === 'queued'
                    ? 'text-[var(--accent)]'
                    : 'text-[var(--text-tertiary)]'
              )}
            >
              {pgSync.phase === 'synced'
                ? t.pgSync.syncedBadge
                : pgSync.phase === 'syncing'
                  ? t.pgSync.syncingBadge
                  : pgSync.phase === 'queued'
                    ? format(t.pgSync.queuedBadge, { count: pgSync.pendingCount })
                    : pgSync.phase === 'offline'
                      ? t.pgSync.offlineBadge
                      : pgSync.phase === 'error'
                        ? format(t.pgSync.errorBadge, { count: pgSync.pendingCount })
                        : t.pgSync.localBadge}
            </span>
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />

        <DropdownMenuItem
          data-testid="menu-switch-profile"
          onSelect={selectModalAction(onOpenProfileSwitcher)}
        >
          <Users className="h-4 w-4 text-[var(--accent)]" />
          <span className="flex-1">
            {isPt ? 'Trocar perfil…' : 'Switch Profile…'}
          </span>
          <span className="text-[11px] text-[var(--text-tertiary)] tabular-nums">
            {profileSwitcherShortcut}
          </span>
        </DropdownMenuItem>

        {onOpenSettings && (
          <DropdownMenuItem
            data-testid="menu-open-settings"
            onSelect={selectModalAction(onOpenSettings)}
          >
            <Settings className="h-4 w-4 text-[var(--accent)]" />
            <span className="flex-1">
              {locale === 'pt-BR'
                ? 'Ajustes…'
                : locale === 'ja'
                  ? '設定…'
                  : 'Settings…'}
            </span>
            <span className="text-[11px] text-[var(--text-tertiary)] tabular-nums">
              {settingsShortcut}
            </span>
          </DropdownMenuItem>
        )}

        <DropdownMenuItem
          data-testid="menu-profile-preferences"
          onSelect={selectModalAction(onOpenProfilePreferences)}
        >
          <SlidersHorizontal className="h-4 w-4" />
          <span>
            {isPt ? 'Preferências e Streaming…' : 'Streaming & Preferences…'}
          </span>
        </DropdownMenuItem>

        {onOpenOnboarding && (
          <DropdownMenuItem
            data-testid="menu-open-onboarding"
            onSelect={selectModalAction(onOpenOnboarding)}
          >
            <Compass className="h-4 w-4" />
            <span>
              {locale === 'pt-BR'
                ? 'Guia de boas-vindas…'
                : locale === 'ja'
                  ? '初期設定ガイド…'
                  : 'Welcome Guide…'}
            </span>
          </DropdownMenuItem>
        )}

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

        <PWAInstallMenuItem />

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
          ref={scrollEdgeRef}
          aria-hidden="true"
          data-testid="toolbar-scroll-edge"
          style={{ opacity: 0 }}
          className="replay-scroll-edge-blur pointer-events-none absolute inset-x-0 top-0 h-[84px] sm:h-[90px]"
        />
        <div
          data-tauri-drag-region
          className="relative mx-auto flex h-[68px] w-full max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-7 lg:px-7 pt-2"
        >
          <div className="pointer-events-auto flex items-center gap-2 min-w-0">
            <AnimatePresence initial={false}>
              {sidebarCollapsed && (
                <motion.button
                  key="expand-sidebar-detail"
                  type="button"
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  transition={{ duration: 0.15, ease: APPLE_EASE }}
                  whileTap={{ scale: 0.95 }}
                  onClick={onToggleSidebar}
                  aria-label={t.sidebar.expandSidebar}
                  title={`${t.sidebar.expandSidebar} (${sidebarShortcut})`}
                  className="replay-glass-pill-interactive hidden lg:inline-flex h-[36px] w-[36px] items-center justify-center rounded-full text-[var(--text-primary)] shrink-0 cursor-pointer"
                >
                  <SidebarToggleIcon collapsed />
                </motion.button>
              )}
            </AnimatePresence>

            <motion.button
              type="button"
              whileTap={{ scale: 0.96, x: -2 }}
              onClick={onBackToLibrary}
              className="replay-glass-pill-interactive inline-flex h-[38px] lg:h-[36px] items-center gap-1 rounded-full pl-2.5 pr-3.5 text-[13px] font-medium text-[var(--text-primary)] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4 text-[var(--accent)]" strokeWidth={2.3} />
              <span>{t.toolbar.backToLibrary}</span>
            </motion.button>

            {/* Scroll-linked macOS Tahoe inline title pill (reveals once hero title scrolls past) */}
            <div
              ref={collapsedTitleRef}
              data-testid="toolbar-collapsed-title"
              title={selectedGame.title}
              style={{ opacity: 0, transform: 'translate3d(0, 5px, 0)' }}
              className="replay-glass-pill pointer-events-none hidden sm:inline-flex h-[36px] min-w-0 max-w-[min(42vw,400px)] items-center overflow-hidden rounded-full px-3.5 will-change-[opacity,transform]"
            >
              <span className="apple-display block min-w-0 truncate whitespace-nowrap leading-none text-[13.5px] font-semibold tracking-[-0.018em] text-[var(--text-primary)]">
                {selectedGame.title}
              </span>
            </div>
          </div>

          {/* Floating Liquid Glass Action Group */}
          <div className="pointer-events-auto flex items-center gap-2 shrink-0">
            {showToolbarSyncPill && pgSync && (
              <PgSyncStatusBadge
                sync={pgSync}
                onSyncNow={onSyncPgNow}
                onClearQueue={onClearPgQueue}
                onSignIn={onSignIn}
                compact
                className="hidden sm:inline-flex"
              />
            )}
            <div className="replay-glass-cluster flex h-[38px] lg:h-[36px] items-center gap-0.5 rounded-full p-1 shrink-0">
              <FavoriteToggleButton
                isFavorite={selectedGame.isFavorite}
                onToggle={() => onToggleFavoriteSelected?.()}
                variant="toolbar"
                testId="detail-toolbar-favorite-button"
                ariaLabel={
                  selectedGame.isFavorite
                    ? format(t.gameActions.unfavoriteGame, {
                        title: selectedGame.title,
                      })
                    : format(t.gameActions.favoriteGame, {
                        title: selectedGame.title,
                      })
                }
              />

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

  // Full-Page Profile View: Borderless Floating Liquid Glass Header over Profile Hero
  if (profileOpen) {
    return (
      <header className="sticky top-0 z-30 -mb-[72px] min-h-[72px] pt-[env(safe-area-inset-top,0px)] pointer-events-none">
        <div
          ref={scrollEdgeRef}
          aria-hidden="true"
          data-testid="toolbar-scroll-edge"
          style={{ opacity: 0 }}
          className="replay-scroll-edge-blur pointer-events-none absolute inset-x-0 top-0 h-[84px] sm:h-[90px]"
        />
        <div
          data-tauri-drag-region
          className="relative mx-auto flex h-[68px] w-full max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-7 lg:px-7 pt-2"
        >
          <div className="pointer-events-auto flex items-center gap-2.5 min-w-0">
            <AnimatePresence initial={false}>
              {sidebarCollapsed && (
                <motion.button
                  key="expand-sidebar-profile"
                  type="button"
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  transition={{ duration: 0.15, ease: APPLE_EASE }}
                  whileTap={{ scale: 0.95 }}
                  onClick={onToggleSidebar}
                  aria-label={t.sidebar.expandSidebar}
                  title={`${t.sidebar.expandSidebar} (${sidebarShortcut})`}
                  className="replay-glass-pill-interactive hidden lg:inline-flex h-[36px] w-[36px] items-center justify-center rounded-full text-[var(--text-primary)] shrink-0 cursor-pointer"
                >
                  <SidebarToggleIcon collapsed />
                </motion.button>
              )}
            </AnimatePresence>

            <motion.button
              type="button"
              data-testid="profile-back-to-library"
              whileTap={{ scale: 0.96, x: -2 }}
              onClick={onCloseProfile ?? onBackToLibrary}
              className="replay-glass-pill-interactive inline-flex h-[38px] lg:h-[36px] items-center gap-1 rounded-full pl-2.5 pr-3.5 text-[13px] font-medium text-[var(--text-primary)] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4 text-[var(--accent)]" strokeWidth={2.3} />
              <span>{t.toolbar.backToLibrary}</span>
            </motion.button>

            <div
              ref={collapsedTitleRef}
              data-testid="toolbar-collapsed-title"
              title={activeProfile.name}
              style={{ opacity: 0, transform: 'translate3d(0, 5px, 0)' }}
              className="replay-glass-pill pointer-events-none hidden sm:inline-flex h-[36px] min-w-0 max-w-[240px] items-center overflow-hidden rounded-full px-3.5 will-change-[opacity,transform]"
            >
              <span className="apple-display block min-w-0 truncate whitespace-nowrap leading-none text-[13.5px] font-semibold tracking-[-0.018em] text-[var(--text-primary)]">
                {activeProfile.name}
              </span>
            </div>
          </div>

          <div className="pointer-events-auto flex items-center gap-2 shrink-0">
            {renderAccountMenu()}
          </div>
        </div>
      </header>
    );
  }

  // Library View: Borderless Floating macOS Tahoe Liquid Glass Capsules (Finder / Apple Music)
  return (
    <header className="sticky top-0 z-40 pt-[env(safe-area-inset-top,0px)]">
      <div
        ref={scrollEdgeRef}
        aria-hidden="true"
        data-testid="toolbar-scroll-edge"
        style={{ opacity: 0 }}
        className="replay-scroll-edge-blur pointer-events-none absolute inset-x-0 top-0 h-[84px] lg:h-[92px]"
      />
      <div
        data-tauri-drag-region
        className="relative z-10 mx-auto flex h-[58px] lg:h-[68px] w-full max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-7 lg:px-8 lg:pt-2"
      >
        {/* Left: Collapsed Sidebar Pill + Scroll-Revealed Inline Title Pill (Desktop) or Brand + Switcher (Mobile) */}
        <div className="flex items-center gap-2.5 min-w-0">
          <AnimatePresence initial={false}>
            {sidebarCollapsed && (
              <motion.div
                key="collapsed-brand-pill"
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={{ duration: 0.15, ease: APPLE_EASE }}
                className="replay-glass-pill hidden lg:flex h-[36px] items-center gap-1.5 rounded-full pl-1.5 pr-3 shrink-0"
              >
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.92 }}
                  onClick={onToggleSidebar}
                  aria-label={t.sidebar.expandSidebar}
                  title={`${t.sidebar.expandSidebar} (${sidebarShortcut})`}
                  className="inline-flex h-[28px] w-[28px] items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  <SidebarToggleIcon collapsed />
                </motion.button>
                <ReplayLogo size={20} />
                <span className="apple-display text-[13px] font-semibold text-[var(--text-primary)]">
                  REPLAY
                </span>
              </motion.div>
            )}
          </AnimatePresence>

          {/* macOS Tahoe Scroll-Linked Inline Collection Title Capsule (Desktop — zero re-renders on scroll) */}
          {collapsedTitle && (
            <div
              ref={collapsedTitleRef}
              data-testid="toolbar-collapsed-title"
              title={collapsedTitle}
              style={{ opacity: 0, transform: 'translate3d(0, 5px, 0)' }}
              className="replay-glass-pill pointer-events-none hidden lg:inline-flex h-[36px] min-w-0 max-w-[min(36vw,340px)] items-center gap-2 overflow-hidden rounded-full px-3.5 will-change-[opacity,transform]"
            >
              <span className="apple-display block min-w-0 truncate whitespace-nowrap leading-none text-[13.5px] font-semibold tracking-[-0.018em] text-[var(--text-primary)]">
                {collapsedTitle}
              </span>
              {typeof collapsedCount === 'number' && (
                <span className="text-[12px] font-medium text-[var(--text-tertiary)] tabular-nums shrink-0">
                  {collapsedCount}
                </span>
              )}
            </div>
          )}

          {/* Mobile Compact Brand + Native iOS Liquid Glass Segmented Media Switcher */}
          <div className="flex items-center gap-2 lg:hidden min-w-0">
            <ReplayLogo size={24} />
            <div
              role="tablist"
              onKeyDown={handleMediaTabKeyDown}
              aria-label={t.media.switcherAria}
              className="replay-glass-pill relative inline-flex h-[36px] items-center rounded-full p-1 shrink-0"
            >
              <span
                aria-hidden="true"
                style={{
                  transform:
                    activeMediaType === 'anime'
                      ? 'translate3d(34px, 0, 0)'
                      : 'translate3d(0px, 0, 0)',
                }}
                className="pointer-events-none absolute top-1 bottom-1 left-1 w-[34px] rounded-full bg-[var(--bg-surface)] dark:bg-white/[0.14] shadow-[0_1px_3px_rgba(0,0,0,0.12),inset_0_0.5px_0_rgba(255,255,255,0.7)] dark:shadow-[0_1px_3px_rgba(0,0,0,0.35),inset_0_0.5px_0_rgba(255,255,255,0.18)] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform"
              />
              <button
                type="button"
                role="tab"
                aria-selected={activeMediaType === 'game'}
                tabIndex={activeMediaType === 'game' ? 0 : -1}
                aria-label={t.media.games}
                onClick={() => onSelectMediaType('game')}
                className={cn(
                  'relative z-10 inline-flex h-[28px] w-[34px] items-center justify-center rounded-full transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                  activeMediaType === 'game'
                    ? 'text-[var(--accent)]'
                    : 'text-[var(--text-secondary)]'
                )}
              >
                <Gamepad2 className="h-4 w-4" strokeWidth={2} />
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeMediaType === 'anime'}
                tabIndex={activeMediaType === 'anime' ? 0 : -1}
                aria-label={t.media.anime}
                onClick={() => onSelectMediaType('anime')}
                className={cn(
                  'relative z-10 inline-flex h-[28px] w-[34px] items-center justify-center rounded-full transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                  activeMediaType === 'anime'
                    ? 'text-[var(--accent)]'
                    : 'text-[var(--text-secondary)]'
                )}
              >
                <Tv className="h-4 w-4" strokeWidth={2} />
              </button>
            </div>
          </div>
        </div>

        {/* Right: Calm macOS Tahoe Liquid Glass Control Rhythm */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Active Sync Telemetry Capsule (only shown during syncing/queued/offline/error) */}
          {showToolbarSyncPill && pgSync && (
            <PgSyncStatusBadge
              sync={pgSync}
              onSyncNow={onSyncPgNow}
              onClearQueue={onClearPgQueue}
              onSignIn={onSignIn}
              compact
            />
          )}

          {/* Finder-style Liquid Glass View Mode Switcher */}
          <div
            role="group"
            aria-label={t.toolbar.viewModeGroup}
            className="replay-glass-cluster relative hidden sm:inline-flex h-[38px] lg:h-[36px] items-center rounded-full p-1"
          >
            <span
              aria-hidden="true"
              style={{
                transform:
                  viewMode === 'list'
                    ? 'translate3d(32px, 0, 0)'
                    : 'translate3d(0px, 0, 0)',
              }}
              className="pointer-events-none absolute top-1 bottom-1 left-1 w-[32px] rounded-full bg-[var(--bg-surface)] dark:bg-white/[0.15] shadow-[0_1px_2.5px_rgba(0,0,0,0.11),inset_0_0.5px_0_rgba(255,255,255,0.72)] dark:shadow-[0_1px_3px_rgba(0,0,0,0.36),inset_0_0.5px_0_rgba(255,255,255,0.18)] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform"
            />
            <button
              type="button"
              onClick={() => onViewModeChange('grid')}
              aria-label={t.toolbar.gridView}
              aria-pressed={viewMode === 'grid'}
              title={t.toolbar.gridView}
              className={cn(
                'relative z-10 inline-flex h-[28px] lg:h-[26px] w-[32px] items-center justify-center rounded-full transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                viewMode === 'grid'
                  ? 'text-[var(--text-primary)]'
                  : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
              )}
            >
              <LayoutGrid className="h-[14.5px] w-[14.5px]" strokeWidth={1.95} />
            </button>

            <button
              type="button"
              onClick={() => onViewModeChange('list')}
              aria-label={t.toolbar.listView}
              aria-pressed={viewMode === 'list'}
              title={t.toolbar.listView}
              className={cn(
                'relative z-10 inline-flex h-[28px] lg:h-[26px] w-[32px] items-center justify-center rounded-full transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                viewMode === 'list'
                  ? 'text-[var(--text-primary)]'
                  : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
              )}
            >
              <List className="h-[15px] w-[15px]" strokeWidth={1.95} />
            </button>
          </div>

          {/* Floating Liquid Glass Search Capsule + Calm Spotlight Jump Popover */}
          <div
            ref={searchContainerRef}
            className="relative hidden md:block md:w-[216px] lg:w-[252px] xl:w-[296px]"
          >
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 z-10 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-tertiary)]"
              strokeWidth={1.9}
            />
            <input
              ref={searchInputRef}
              type="search"
              role="combobox"
              aria-expanded={showSearchPopover}
              aria-controls={
                showSearchPopover ? UNIFIED_SEARCH_LISTBOX_ID : undefined
              }
              aria-activedescendant={activeOptionId}
              aria-autocomplete="list"
              value={searchQuery}
              onFocus={() => setSearchOpen(true)}
              onChange={(e) => {
                onSearchChange(e.target.value);
                setSearchOpen(true);
              }}
              onKeyDown={(e) => {
                if (!showSearchPopover) {
                  if (e.key === 'Escape' && searchQuery) {
                    e.preventDefault();
                    onSearchChange('');
                  }
                  return;
                }
                if (
                  e.key === 'ArrowDown' ||
                  e.key === 'ArrowUp' ||
                  e.key === 'Home' ||
                  e.key === 'End'
                ) {
                  e.preventDefault();
                  const navKey = e.key;
                  setActiveHitIndex((prev) =>
                    stepUnifiedSearchIndex(prev, flatHits.length, navKey)
                  );
                } else if (e.key === 'Enter') {
                  const hit = flatHits[activeHitIndex];
                  if (hit && onSelectSearchHit) {
                    e.preventDefault();
                    setSearchOpen(false);
                    onSelectSearchHit(hit);
                  }
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setSearchOpen(false);
                }
              }}
              placeholder={
                activeMediaType === 'anime'
                  ? t.media.searchAnimePlaceholder
                  : t.toolbar.searchPlaceholder
              }
              aria-label={t.toolbar.searchAria}
              className="replay-glass-pill h-[38px] lg:h-[36px] w-full rounded-full pl-9 pr-[60px] text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] transition-[border-color,box-shadow,background-color] duration-150 focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/40 focus-visible:outline-none"
            />
            <div
              role="status"
              aria-live="polite"
              aria-atomic="true"
              className="sr-only"
            >
              {searchOpen ? searchLiveStatus : ''}
            </div>
            {searchQuery ? (
              <button
                type="button"
                onClick={() => {
                  onSearchChange('');
                  setSearchOpen(false);
                }}
                aria-label={t.toolbar.clearSearch}
                className="absolute right-2 top-1/2 z-10 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full bg-[var(--text-tertiary)]/20 text-[var(--text-secondary)] hover:bg-[var(--text-tertiary)]/30 hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                <X className="h-3 w-3" strokeWidth={2.3} />
              </button>
            ) : onOpenSpotlight ? (
              <button
                type="button"
                onClick={onOpenSpotlight}
                data-testid="toolbar-spotlight-trigger"
                aria-label={
                  isPt
                    ? `${spotlightShortcut} · Abrir busca rápida Spotlight`
                    : `${spotlightShortcut} · Open Spotlight Quick Search`
                }
                title={
                  isPt
                    ? `Busca rápida Spotlight (${spotlightShortcut})`
                    : `Spotlight Quick Search (${spotlightShortcut})`
                }
                className="absolute right-2 top-1/2 z-10 inline-flex min-h-[24px] -translate-y-1/2 items-center justify-center rounded-[6px] px-1.5 text-[11px] font-medium text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                {spotlightShortcut}
              </button>
            ) : (
              <kbd
                aria-hidden="true"
                className="pointer-events-none absolute right-3.5 top-1/2 z-10 -translate-y-1/2 text-[11px] font-medium text-[var(--text-tertiary)] select-none"
              >
                {spotlightShortcut}
              </kbd>
            )}

            <AnimatePresence>
              {showSearchPopover && unifiedSearchResults && onSelectSearchHit && (
                <motion.div
                  id={UNIFIED_SEARCH_LISTBOX_ID}
                  role="listbox"
                  aria-label={
                    isPt
                      ? 'Resultados rápidos da busca'
                      : 'Quick search results'
                  }
                  data-testid="unified-search-popover"
                  initial={{ opacity: 0, y: -4, scale: 0.985 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -3, scale: 0.99 }}
                  transition={{ duration: 0.16, ease: APPLE_EASE }}
                  className="replay-glass-popover replay-popover-scroll absolute right-0 top-[calc(100%+8px)] z-50 w-[340px] sm:w-[376px] max-h-[420px] overflow-y-auto overscroll-contain rounded-[16px] p-1.5"
                >
                  {unifiedSearchResults.titles.length > 0 && (
                    <div className="py-1">
                      <div className="px-2.5 pb-1 text-[11px] font-semibold text-[var(--text-tertiary)]">
                        {isPt ? 'Biblioteca' : 'Library'}
                      </div>
                      {unifiedSearchResults.titles.map((hit) => {
                        const flatIdx = flatIndexById.get(hit.id) ?? -1;
                        const active = flatIdx === activeHitIndex;
                        return (
                          <button
                            key={hit.id}
                            id={getUnifiedSearchOptionId(hit.id)}
                            type="button"
                            role="option"
                            aria-selected={active}
                            data-testid={`unified-search-hit-${hit.id}`}
                            onMouseEnter={() => setActiveHitIndex(flatIdx)}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              setSearchOpen(false);
                              onSelectSearchHit(hit);
                            }}
                            className={cn(
                              'flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left transition-colors cursor-pointer',
                              active
                                ? 'bg-[var(--bg-active)] text-[var(--accent)]'
                                : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                            )}
                          >
                            {hit.item.coverUrl ? (
                              <img
                                src={hit.item.coverUrl}
                                alt=""
                                referrerPolicy="no-referrer"
                                className="h-9 w-6 shrink-0 rounded-[4px] object-cover ring-1 ring-inset ring-[var(--cover-ring)]"
                              />
                            ) : (
                              <span className="flex h-9 w-6 shrink-0 items-center justify-center rounded-[4px] bg-[var(--bg-subtle)] text-[var(--text-tertiary)]">
                                {hit.mediaType === 'anime' ? (
                                  <Tv className="h-3.5 w-3.5" />
                                ) : (
                                  <Gamepad2 className="h-3.5 w-3.5" />
                                )}
                              </span>
                            )}
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[13px] font-medium">
                                {hit.item.title}
                              </span>
                              <span className="block truncate text-[11.5px] text-[var(--text-secondary)]">
                                {hit.mediaType === 'anime'
                                  ? t.media.anime
                                  : t.media.games}
                                {' · '}
                                {hit.item.developer}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {unifiedSearchResults.characters.length > 0 && (
                    <div
                      className={cn(
                        'py-1',
                        unifiedSearchResults.titles.length > 0 &&
                          'mt-1 border-t border-[var(--border-hairline)] pt-2'
                      )}
                    >
                      <div className="px-2.5 pb-1 text-[11px] font-semibold text-[var(--text-tertiary)]">
                        {isPt ? 'Personagens favoritos' : 'Favorite Characters'}
                      </div>
                      {unifiedSearchResults.characters.map((hit) => {
                        const flatIdx = flatIndexById.get(hit.id) ?? -1;
                        const active = flatIdx === activeHitIndex;
                        return (
                          <button
                            key={hit.id}
                            id={getUnifiedSearchOptionId(hit.id)}
                            type="button"
                            role="option"
                            aria-selected={active}
                            data-testid={`unified-search-hit-${hit.id}`}
                            onMouseEnter={() => setActiveHitIndex(flatIdx)}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              setSearchOpen(false);
                              onSelectSearchHit(hit);
                            }}
                            className={cn(
                              'flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left transition-colors cursor-pointer',
                              active
                                ? 'bg-[var(--bg-active)] text-[var(--accent)]'
                                : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                            )}
                          >
                            <span className="relative flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--bg-subtle)] text-[var(--text-tertiary)] ring-1 ring-inset ring-[var(--cover-ring)]">
                              <UserIcon className="h-3.5 w-3.5" />
                              {hit.character.imageUrl && (
                                <img
                                  src={hit.character.imageUrl}
                                  alt=""
                                  referrerPolicy="no-referrer"
                                  onError={(e) => {
                                    e.currentTarget.style.display = 'none';
                                  }}
                                  className="absolute inset-0 h-full w-full object-cover object-top"
                                />
                              )}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[13px] font-medium">
                                {hit.character.name}
                              </span>
                              {hit.character.animeTitle && (
                                <span className="block truncate text-[11.5px] text-[var(--text-secondary)]">
                                  {hit.character.animeTitle}
                                </span>
                              )}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {unifiedSearchResults.driveFolders.length > 0 && (
                    <div
                      className={cn(
                        'py-1',
                        (unifiedSearchResults.titles.length > 0 ||
                          unifiedSearchResults.characters.length > 0) &&
                          'mt-1 border-t border-[var(--border-hairline)] pt-2'
                      )}
                    >
                      <div className="px-2.5 pb-1 text-[11px] font-semibold text-[var(--text-tertiary)]">
                        {isPt ? 'Pastas do Google Drive' : 'Google Drive Folders'}
                      </div>
                      {unifiedSearchResults.driveFolders.map((hit) => {
                        const flatIdx = flatIndexById.get(hit.id) ?? -1;
                        const active = flatIdx === activeHitIndex;
                        return (
                          <button
                            key={hit.id}
                            id={getUnifiedSearchOptionId(hit.id)}
                            type="button"
                            role="option"
                            aria-selected={active}
                            data-testid={`unified-search-hit-${hit.id}`}
                            onMouseEnter={() => setActiveHitIndex(flatIdx)}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              setSearchOpen(false);
                              onSelectSearchHit(hit);
                            }}
                            className={cn(
                              'flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left transition-colors cursor-pointer',
                              active
                                ? 'bg-[var(--bg-active)] text-[var(--accent)]'
                                : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                            )}
                          >
                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[var(--bg-subtle)] text-[var(--accent)]">
                              <Folder className="h-3.5 w-3.5" strokeWidth={1.9} />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[13px] font-medium">
                                {hit.folder.name}
                              </span>
                              <span className="block truncate text-[11.5px] text-[var(--text-secondary)]">
                                {hit.matchedAnime
                                  ? hit.matchedAnime.title
                                  : isPt
                                    ? 'Abrir coleção No Drive'
                                    : 'Open In Drive collection'}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Tablet Spotlight Quick Search trigger (phones use the Spotlight button inside mobile search bar) */}
          {onOpenSpotlight && (
            <button
              type="button"
              onClick={onOpenSpotlight}
              data-testid="tablet-spotlight-trigger"
              aria-label={isPt ? 'Abrir busca rápida Spotlight' : 'Open Spotlight Quick Search'}
              className="replay-glass-pill-interactive hidden sm:inline-flex md:hidden h-[38px] w-[38px] items-center justify-center rounded-full text-[var(--text-primary)] shrink-0 active:scale-95 cursor-pointer"
            >
              <Search className="h-4 w-4" strokeWidth={2} />
            </button>
          )}

          {/* Luminous Apple Blue Primary Action Capsule (compact circular + on iPhone to prevent header crowding) */}
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={onOpenNewGame}
            aria-label={
              activeMediaType === 'anime' ? t.media.newAnime : t.toolbar.newGame
            }
            className="replay-primary-pill inline-flex h-[38px] w-[38px] lg:h-[36px] sm:w-auto items-center justify-center gap-1.5 rounded-full px-0 sm:px-3.5 text-[13px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-[17px] w-[17px] sm:h-4 sm:w-4" strokeWidth={2.35} />
            <span className="hidden sm:inline">
              {activeMediaType === 'anime' ? t.media.newAnime : t.toolbar.newGame}
            </span>
          </motion.button>

          {/* Circular Liquid Glass Account & Preferences Avatar */}
          {renderAccountMenu()}
        </div>
      </div>
    </header>
  );
});

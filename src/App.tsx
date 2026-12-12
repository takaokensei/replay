import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowUpDown,
  Check,
  CheckSquare,
  Cloud,
  Copy,
  EyeOff,
  HardDrive,
  Image as ImageIcon,
  LayoutGrid,
  Link2,
  List,
  ListPlus,
  Loader2,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Sun,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { AuthProvider, useAuth } from '@/src/hooks/useAuth';
import { I18nProvider, useI18n } from '@/src/hooks/useI18n';
import { useTheme } from '@/src/hooks/useTheme';
import { useLibrary } from '@/src/hooks/useLibrary';
import { useAppUpdater } from '@/src/hooks/useAppUpdater';
import { useMalOAuth } from '@/src/hooks/useMalOAuth';
import { Sidebar } from '@/src/components/Sidebar';
import { MobileTabBar } from '@/src/components/MobileTabBar';
import { WindowTitlebar } from '@/src/components/WindowTitlebar';
import { Toolbar, type LibraryViewMode } from '@/src/components/Toolbar';
import { GameCard } from '@/src/components/GameCard';
import { GameCover } from '@/src/components/GameCover';
import { GameListRow } from '@/src/components/GameListRow';
import { GameDetailView } from '@/src/components/GameDetailView';
import { GameFormDialog } from '@/src/components/GameFormDialog';
import { ImportExportDialog } from '@/src/components/ImportExportDialog';
import { ProfileView } from '@/src/components/ProfileView';
import { ProfileSwitcherModal } from '@/src/components/ProfileSwitcherModal';
import {
  ProfileVisualStudioDialog,
  type VisualStudioTab,
} from '@/src/components/ProfileVisualStudioDialog';
import { AnimeWatchDriveModal } from '@/src/components/AnimeWatchDriveModal';
import { ActionToast, type AppToastPayload } from '@/src/components/ActionToast';
import { BatchSelectionBar } from '@/src/components/BatchSelectionBar';
import { CustomCollectionPickerDialog } from '@/src/components/CustomCollectionPickerDialog';
import { OfflineIndicator } from '@/src/components/OfflineIndicator';
import { OnboardingWizard } from '@/src/components/OnboardingWizard';
import { SpotlightPalette } from '@/src/components/SpotlightPalette';
import { KeyboardShortcutsDialog } from '@/src/components/KeyboardShortcutsDialog';
import { LiveSessionCapsule } from '@/src/components/LiveSessionCapsule';
import { SystemSettingsDialog } from '@/src/components/SystemSettingsDialog';
import { QuickLookDialog } from '@/src/components/QuickLookDialog';
import { ContinueShelf } from '@/src/components/ContinueShelf';
import { SmartListDialog } from '@/src/components/SmartListDialog';
import { ReplayRecapDialog } from '@/src/components/ReplayRecapDialog';
import { UpdateDialog } from '@/src/components/UpdateDialog';
import type { RecapPeriod } from '@/src/lib/activity-recap';
import { QuickEpisodeControl } from '@/src/components/QuickEpisodeControl';
import {
  createSmartList,
  deleteSmartList,
  describeSmartListRules,
  evaluateSmartList,
  getBuiltInSmartLists,
  loadSmartLists,
  matchesSmartList,
  REPLAY_DRAG_MIME,
  saveSmartLists,
  serializeLibraryDragPayload,
  updateSmartList,
  type LibraryDragPayload,
  type SmartList,
  type SmartListIconId,
  type SmartListRules,
} from '@/src/lib/smart-lists';
import {
  getLibraryGridClass,
  loadUiPreferences,
  saveUiPreferences,
  selectContinueItems,
  type UiPreferences,
} from '@/src/lib/ui-prefs';
import {
  buildLoggedGameSession,
  getElapsedSessionMs,
  isSessionRunning,
  loadLivePlaySession,
  pausePlaySession,
  resumePlaySession,
  saveLivePlaySession,
  startPlaySession,
  type LivePlaySession,
} from '@/src/lib/session-timer';
import {
  buildPlayerPrefsPatchFromOnboarding,
  loadOnboardingState,
  markOnboardingCompleted,
  resolvePreferredMediaType,
  shouldShowFirstRunOnboarding,
  type OnboardingDraft,
} from '@/src/lib/onboarding';
import {
  loadPlayerPreferences,
  savePlayerPreferences,
} from '@/src/lib/player-prefs';
import {
  getCompletionDateKey,
  loadCompletionDates,
  mergeCompletionDates,
  saveCompletionDates,
  type CompletionDateMap,
} from '@/src/lib/completion-dates';
import { Button } from '@/src/components/ui/button';
import { TooltipProvider } from '@/src/components/ui/tooltip';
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
  computeQuickProgressStep,
  filterAndSortGames,
  getDistinctValues,
  getItemMediaType,
  pickSmartWatchRecommendation,
  type AnimeCatalogSearchResult,
  type CatalogGameDetails,
  type CatalogSearchResult,
  type GameFormInput,
  type GameItem,
  type GameStatus,
  type MediaType,
  type SidebarCollection,
  type SortOption,
} from '@/src/lib/games-logic';
import { computeEpisodeTargetUpdate } from '@/src/lib/episode-progress';
import {
  loadAllLinkedDriveSourcesMap,
  loadDriveIndexSnapshot,
  resolveDriveMatchesForLibrary,
  saveDriveIndexSnapshot,
  type DriveIndexSnapshot,
} from '@/src/lib/drive-indexer';
import {
  loadLinkedDriveSource,
  removeLinkedDriveSource,
  saveLinkedDriveSource,
  type LinkedDriveSource,
} from '@/src/lib/google-drive';
import {
  buildUnifiedSearchResults,
  type UnifiedSearchHit,
} from '@/src/lib/unified-search';
import {
  AnimeCinemaPlayer,
  type CinemaEpisodeItem,
} from '@/src/components/AnimeCinemaPlayer';
import {
  EPISODE_RESUME_CHANGE_EVENT,
  loadAllEpisodeResumes,
  replaceAllEpisodeResumes,
} from '@/src/lib/player-prefs';
import {
  computeWorkspaceFingerprint,
  loadUserWorkspaceFromCloud,
  mergeCloudWorkspaceWithLocal,
  saveUserWorkspaceToCloud,
  type CloudWorkspaceData,
} from '@/src/lib/workspace-cloud-sync';
import {
  canAddFavoriteAnime,
  computeMalFavoritePatches,
  loadFavoriteCharacters,
  MAX_MAL_FAVORITE_ANIME,
  MAX_MAL_FAVORITE_CHARACTERS,
  saveFavoriteCharacters,
  toggleFavoriteCharacter,
  type FavoriteCharacterItem,
  type MalFavoritesSyncPayload,
} from '@/src/lib/mal-favorites';
import {
  loadActiveProfileId,
  loadProfiles,
  saveActiveProfileId,
  saveProfiles,
  shouldShowStartupProfileGate,
  type UserProfile,
} from '@/src/lib/profiles';
import { buildAppUrlSearch, parseAppUrlState } from '@/src/lib/url-state';
import {
  addItemsToCollection,
  createCustomCollection,
  deleteCustomCollection,
  loadCustomCollections,
  removeItemsFromAllCollections,
  renameCustomCollection,
  saveCustomCollections,
  toggleItemInCollection,
  type CustomCollection,
} from '@/src/lib/custom-collections';
import {
  buildNonDestructiveQuickSyncPlan,
  computeShiftSelectRange,
  formatNextAiringCountdown,
} from '@/src/lib/library-features';
import {
  extractMalIdFromExternalId,
  fetchAnimeAiringBatch,
  fetchAnimeBannersBatch,
  fetchMalScoresBatch,
  getCachedAnimeAlternateTitlesMap,
  getCachedAnimeBannerMap,
  getCachedAnimeDetails,
  getCachedMalScoresMap,
  type NextAiringInfo,
} from '@/src/lib/anime-details-cache';
import {
  buildMediaWallpaperKey,
  getSelectedMediaWallpaperUrl,
} from '@/src/lib/wallpapers';
import {
  buildApiUrl,
  detectAppPlatform,
  detectOperatingSystem,
  formatPlatformShortcut,
  isAndroidTvDevice,
  shouldShowCustomTrafficLights,
} from '@/src/lib/api';
import { useSpatialNavigation } from '@/src/hooks/useSpatialNavigation';
import { TvRemoteHintBar } from '@/src/components/TvRemoteHintBar';
import { RecommendationConciergeDialog } from '@/src/components/RecommendationConciergeDialog';
import { APPLE_EASE } from '@/src/lib/motion';

const LIBRARY_PAGE_SIZE = 48;

function readScrollOffset(container: HTMLElement | null): number {
  if (container) return container.scrollTop;
  if (typeof window === 'undefined') return 0;
  return (
    window.scrollY ||
    document.documentElement.scrollTop ||
    document.body.scrollTop ||
    0
  );
}

function writeScrollOffset(container: HTMLElement | null, top: number): void {
  const safeTop = Math.max(0, Math.round(top));
  if (container) {
    container.scrollTop = safeTop;
  }
  if (typeof window !== 'undefined') {
    if (document.documentElement) {
      document.documentElement.scrollTop = safeTop;
    }
    if (document.body) {
      document.body.scrollTop = safeTop;
    }
    window.scrollTo({ top: safeTop, left: 0, behavior: 'auto' });
  }
}

function ContinueWatchingCard({
  anime,
  widescreenArt,
  nextAiringLabel,
  isPt,
  driveLinked,
  onSelect,
  onSetEpisodeProgress,
  onWatchDrive,
}: {
  anime: GameItem;
  widescreenArt: string | null;
  nextAiringLabel?: string | null;
  isPt: boolean;
  driveLinked: boolean;
  onSelect: (anime: GameItem) => void;
  onSetEpisodeProgress: (anime: GameItem, targetEpisodes: number) => void;
  onWatchDrive?: (anime: GameItem) => void;
}) {
  const watched = anime.episodesWatched ?? 0;
  const total = anime.totalEpisodes ?? null;
  const pct =
    total && total > 0 ? Math.min(100, Math.round((watched / total) * 100)) : 0;
  const nextEp = total ? Math.min(watched + 1, total) : watched + 1;

  const bannerRef = useRef<HTMLImageElement | null>(null);
  const [bannerLoaded, setBannerLoaded] = useState(false);
  const [coverFailed, setCoverFailed] = useState(false);

  useEffect(() => {
    setCoverFailed(false);
  }, [anime.coverUrl]);

  useEffect(() => {
    if (!widescreenArt) {
      setBannerLoaded(false);
      return;
    }
    const img = bannerRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      setBannerLoaded(true);
    } else {
      setBannerLoaded(false);
    }
  }, [widescreenArt]);

  return (
    <div
      data-testid={`continue-watching-card-${anime.id}`}
      className="group relative flex w-[268px] sm:w-[296px] lg:w-[310px] shrink-0 snap-start flex-col gap-2"
    >
      {/* isolate creates a local stacking context so inner z-30 progress bars never paint over the sticky Toolbar */}
      <div className="replay-cover-frame relative isolate aspect-video w-full overflow-hidden rounded-[14px] bg-[var(--bg-subtle)] transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] group-hover:scale-[1.018]">
        <button
          type="button"
          data-tv-focusable="true"
          onClick={() => onSelect(anime)}
          aria-label={anime.title}
          className="replay-tv-card block h-full w-full text-left rounded-[14px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          {/* Base fallback artwork: cover photo if valid, otherwise styled GameCover (never a blank black box) */}
          {anime.coverUrl && !coverFailed ? (
            <img
              src={anime.coverUrl}
              alt={widescreenArt && bannerLoaded ? '' : anime.title}
              loading="lazy"
              referrerPolicy="no-referrer"
              data-art-kind="fallback-crop"
              onError={() => setCoverFailed(true)}
              className="h-full w-full object-cover object-[center_20%] scale-[1.02]"
            />
          ) : (
            <GameCover
              title={anime.title}
              developer={anime.developer}
              releaseYear={anime.releaseYear}
              coverUrl=""
              accentTone={anime.accentTone}
              compact
              className="h-full w-full !aspect-auto rounded-none"
            />
          )}

          {/* Official horizontal 16:9 widescreen banner crossfading cleanly on load */}
          {widescreenArt && (
            <img
              ref={bannerRef}
              src={widescreenArt}
              alt={anime.title}
              loading="lazy"
              referrerPolicy="no-referrer"
              data-art-kind="widescreen"
              onLoad={() => setBannerLoaded(true)}
              onError={() => setBannerLoaded(false)}
              className={`absolute inset-0 z-10 h-full w-full object-cover object-center transition-opacity duration-300 ease-out ${
                bannerLoaded ? 'opacity-100' : 'opacity-0'
              }`}
            />
          )}

          {/* Subtle cinema bottom scrim for progress bar legibility */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-14 bg-gradient-to-t from-black/68 via-black/22 to-transparent"
          />

          {/* Sleek Apple TV+ bottom inner progress bar */}
          {total && total > 0 && (
            <div className="pointer-events-none absolute inset-x-3 bottom-2.5 z-30 h-[3px] overflow-hidden rounded-full bg-white/24">
              <div
                className="h-full rounded-full bg-white transition-[width] duration-300"
                style={{ width: `${Math.max(pct, watched > 0 ? 4 : 0)}%` }}
              />
            </div>
          )}

          {/* Optical hairline specular rim */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-30 rounded-[inherit] ring-1 ring-inset ring-[var(--cover-ring)] shadow-[inset_0_1px_0_var(--cover-specular)]"
          />
        </button>

        {/* Apple TV+ / macOS Tahoe Liquid Glass episode progress ring + popover */}
        <QuickEpisodeControl
          anime={anime}
          variant="overlay"
          testIdPrefix="continue"
          align="end"
          side="bottom"
          driveLinked={driveLinked}
          onSetEpisodeProgress={onSetEpisodeProgress}
          onWatchDrive={onWatchDrive}
          className="absolute right-2.5 top-2.5 z-30"
        />
      </div>

      <button
        type="button"
        tabIndex={-1}
        onClick={() => onSelect(anime)}
        className="min-w-0 px-0.5 space-y-0.5 text-left cursor-pointer focus-visible:outline-none"
      >
        <p className="truncate text-[14px] font-semibold leading-snug tracking-[-0.012em] text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors duration-150">
          {anime.title}
        </p>
        <p className="truncate text-[12px] text-[var(--text-secondary)] tabular-nums">
          {total
            ? isPt
              ? `Episódio ${nextEp} · ${watched}/${total}`
              : `Episode ${nextEp} · ${watched}/${total}`
            : isPt
              ? `Episódio ${nextEp}`
              : `Episode ${nextEp}`}
          {nextAiringLabel ? (
            <span className="text-[var(--text-secondary)]"> · {nextAiringLabel}</span>
          ) : null}
        </p>
      </button>
    </div>
  );
}

function ReplayShell() {
  const { locale, t, format, translateGenre } = useI18n();
  const isPt = locale === 'pt-BR';
  const {
    theme,
    setTheme,
    toggleTheme,
    reduceTransparency,
    toggleReduceTransparency,
  } = useTheme();
  const updater = useAppUpdater();
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const savedLibraryScrollRef = useRef<number>(0);
  const wasShowingDetailRef = useRef<boolean>(false);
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
    pgSync,
    flushPgQueue,
    clearPgQueue,
    addGame,
    updateGame: rawUpdateGame,
    syncFavoriteStates,
    deleteGame,
    importGames,
    exportLibraryJson,
    exportLibraryCsv,
  } = useLibrary();

  // Multi-profile system (Makimono-inspired, macOS Tahoe calm)
  const [profiles, setProfiles] = useState<UserProfile[]>(() => loadProfiles());
  const [activeProfileId, setActiveProfileId] = useState<string>(() =>
    loadActiveProfileId(loadProfiles())
  );
  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) ?? profiles[0],
    [profiles, activeProfileId]
  );

  const [favoriteCharacters, setFavoriteCharacters] = useState<
    FavoriteCharacterItem[]
  >(() => loadFavoriteCharacters(activeProfile.id));
  const [driveIndexSnapshot, setDriveIndexSnapshot] =
    useState<DriveIndexSnapshot | null>(() =>
      loadDriveIndexSnapshot(activeProfile.id)
    );
  const [driveLinkVersion, setDriveLinkVersion] = useState(0);
  const [profileHubOpen, setProfileHubOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return shouldShowStartupProfileGate(profiles.length, window.location.search);
  });
  const [isStartupProfileGate, setIsStartupProfileGate] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return shouldShowStartupProfileGate(profiles.length, window.location.search);
  });
  const [profileHubMode, setProfileHubMode] =
    useState<'switcher' | 'preferences'>('switcher');
  const [onboardingOpen, setOnboardingOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    if (params.get('onboarding') === '1') return true;
    if (shouldShowStartupProfileGate(profiles.length, window.location.search)) {
      return false;
    }
    return shouldShowFirstRunOnboarding(
      undefined,
      window.location.search,
      activeProfile.id
    );
  });
  const [onboardingState, setOnboardingState] = useState(() =>
    loadOnboardingState(undefined, activeProfile.id)
  );
  const [visualStudioOpen, setVisualStudioOpen] = useState(false);
  const [visualStudioTab, setVisualStudioTab] =
    useState<VisualStudioTab>('wallpaper');
  const [spotlightOpen, setSpotlightOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [recapOpen, setRecapOpen] = useState(false);
  const [recapInitialPeriod, setRecapInitialPeriod] = useState<RecapPeriod>(
    () => new Date().getFullYear()
  );
  const [quickLookItemId, setQuickLookItemId] = useState<number | null>(null);
  const [uiPrefs, setUiPrefs] = useState<UiPreferences>(() =>
    loadUiPreferences(undefined, activeProfile.id)
  );
  const [liveSession, setLiveSession] = useState<LivePlaySession | null>(() =>
    loadLivePlaySession()
  );
  const [aiCuratorOpen, setAiCuratorOpen] = useState(false);

  useEffect(() => {
    setUiPrefs(loadUiPreferences(undefined, activeProfile.id));
  }, [activeProfile.id]);

  const handleUpdateUiPrefs = useCallback(
    (patch: Partial<UiPreferences>) => {
      const next = saveUiPreferences(patch, undefined, activeProfile.id);
      setUiPrefs(next);
    },
    [activeProfile.id]
  );

  const handleSetThemeMode = useCallback(
    (mode: 'light' | 'dark', origin?: Parameters<typeof toggleTheme>[0]) => {
      if (mode !== theme) {
        toggleTheme(origin);
      }
    },
    [theme, toggleTheme]
  );
  const smartPickSeedRef = useRef(0);
  const toastCounterRef = useRef(0);
  const [appToast, setAppToast] = useState<AppToastPayload | null>(null);

  const showToast = useCallback(
    (
      message: string,
      options?: { actionLabel?: string; onAction?: () => void; durationMs?: number }
    ) => {
      toastCounterRef.current += 1;
      setAppToast({
        id: toastCounterRef.current,
        message,
        actionLabel: options?.actionLabel,
        onAction: options?.onAction,
        durationMs: options?.durationMs,
      });
    },
    []
  );

  const dismissToast = useCallback(() => {
    setAppToast(null);
  }, []);

  const initialUrlState = useMemo(
    () =>
      typeof window === 'undefined'
        ? {}
        : parseAppUrlState(window.location.search),
    []
  );

  const [activeMediaType, setActiveMediaType] = useState<MediaType>(() => {
    if (initialUrlState.media) return initialUrlState.media;
    if (typeof window === 'undefined') return 'game';
    try {
      return window.localStorage.getItem('replay_media_type') === 'anime'
        ? 'anime'
        : 'game';
    } catch {
      return 'game';
    }
  });
  const [activeCollection, setActiveCollection] = useState<SidebarCollection>(
    () => initialUrlState.collection ?? 'all'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [platformFilter, setPlatformFilter] = useState('all');
  const [genreFilter, setGenreFilter] = useState('all');
  const [sortBy, setSortBy] = useState<SortOption>('updated');
  const [animeBannerMap, setAnimeBannerMap] = useState<Record<string, string>>(
    () => getCachedAnimeBannerMap()
  );
  const [malScoresMap, setMalScoresMap] = useState<Record<string, number>>(() =>
    getCachedMalScoresMap()
  );
  const [animeAiringMap, setAnimeAiringMap] = useState<
    Record<string, NextAiringInfo>
  >({});

  // Custom Collections / Playlists (Apple Music style, per profile)
  const [customCollections, setCustomCollections] = useState<CustomCollection[]>(
    () => loadCustomCollections(activeProfile.id)
  );
  const [activeCustomCollectionId, setActiveCustomCollectionId] = useState<
    string | null
  >(null);
  const [pickerCollectionId, setPickerCollectionId] = useState<string | null>(null);

  // Smart Lists (macOS Finder / Apple Music dynamic rule views, per profile)
  const [customSmartLists, setCustomSmartLists] = useState<SmartList[]>(() =>
    loadSmartLists(activeProfile.id)
  );
  const [activeSmartListId, setActiveSmartListId] = useState<string | null>(null);
  const [smartListDialogOpen, setSmartListDialogOpen] = useState(false);
  const [editingSmartList, setEditingSmartList] = useState<SmartList | null>(null);
  const [smartListDraft, setSmartListDraft] = useState<{
    name?: string;
    icon?: SmartListIconId;
    rules?: SmartListRules;
  } | null>(null);
  const [activeDragPayload, setActiveDragPayload] =
    useState<LibraryDragPayload | null>(null);

  // Verified completion dates (from MAL OAuth / AniList / local completions)
  const [completionDates, setCompletionDates] = useState<CompletionDateMap>(() =>
    loadCompletionDates(activeProfile.id)
  );
  const malOAuth = useMalOAuth();
  const [copiedMalRedirect, setCopiedMalRedirect] = useState(false);

  useEffect(() => {
    setCustomCollections(loadCustomCollections(activeProfile.id));
    setActiveCustomCollectionId(null);
    setPickerCollectionId(null);
    setCustomSmartLists(loadSmartLists(activeProfile.id));
    setActiveSmartListId(null);
    setCompletionDates(loadCompletionDates(activeProfile.id));
  }, [activeProfile.id]);

  // Wrap rawUpdateGame so local user transitions into 'completed' record today's verified date
  const updateGame = useCallback(
    async (id: number, patch: Partial<GameFormInput>) => {
      if (patch.status === 'completed') {
        const existing = games.find((g) => g.id === id);
        if (existing && existing.status !== 'completed') {
          const todayIso = new Date().toISOString().slice(0, 10);
          const key = getCompletionDateKey(existing);
          setCompletionDates((prev) => {
            const next = mergeCompletionDates(prev, { [key]: todayIso });
            saveCompletionDates(activeProfile.id, next);
            return next;
          });
        }
      }
      return rawUpdateGame(id, patch);
    },
    [games, rawUpdateGame, activeProfile.id]
  );

  // Finder / Apple Photos Batch Selection state
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
  const selectionAnchorRef = useRef<number | null>(null);

  // Quick Sync (AniList / MAL non-destructive sync)
  const [quickSyncOpen, setQuickSyncOpen] = useState(false);
  const [quickSyncProvider, setQuickSyncProvider] = useState<'mal' | 'anilist'>('mal');
  const [quickSyncUsername, setQuickSyncUsername] = useState(
    () => activeProfile.malUsername || ''
  );
  const [quickSyncBusy, setQuickSyncBusy] = useState(false);
  const [quickSyncError, setQuickSyncError] = useState<string | null>(null);

  useEffect(() => {
    if (activeProfile.malUsername) {
      setQuickSyncUsername(activeProfile.malUsername);
    }
  }, [activeProfile.malUsername]);

  const [selectedGameId, setSelectedGameId] = useState<number | null>(
    () => initialUrlState.itemId ?? null
  );
  const [isDetailExiting, setIsDetailExiting] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [formPreset, setFormPreset] = useState<Partial<GameFormInput> | null>(null);
  const [importExportOpen, setImportExportOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState<boolean>(
    () => initialUrlState.profileOpen ?? false
  );
  const isPopstateSyncRef = useRef(false);
  const hasMountedUrlSyncRef = useRef(false);
  const prevPrimaryViewRef = useRef<string>(
    `${initialUrlState.profileOpen ? 'profile' : initialUrlState.itemId ? `item:${initialUrlState.itemId}` : 'library'}`
  );
  const [profileInitialCharacterId, setProfileInitialCharacterId] = useState<
    string | null
  >(null);
  const [quickDriveTarget, setQuickDriveTarget] = useState<{
    game: GameItem;
    mode: 'watch' | 'browse';
  } | null>(null);
  const [editingGame, setEditingGame] = useState<GameItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<GameItem | null>(null);
  const cloudWorkspaceReadyRef = useRef<string | null>(null);
  const cloudWorkspaceDocExistsRef = useRef<boolean>(false);
  const lastCloudFingerprintRef = useRef<string>('');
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

  // Keep URL query parameters & browser Back/Forward history in sync with active navigation view
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const nextSearch = buildAppUrlSearch(
      {
        media: activeMediaType,
        collection: activeCollection,
        itemId: selectedGameId,
        profileOpen,
      },
      window.location.search
    );
    const nextViewSig = profileOpen
      ? 'profile'
      : selectedGameId !== null
        ? `item:${selectedGameId}`
        : 'library';

    if (isPopstateSyncRef.current) {
      isPopstateSyncRef.current = false;
      prevPrimaryViewRef.current = nextViewSig;
      hasMountedUrlSyncRef.current = true;
      return;
    }

    const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;

    if (nextUrl !== currentUrl) {
      try {
        if (
          hasMountedUrlSyncRef.current &&
          nextViewSig !== prevPrimaryViewRef.current
        ) {
          window.history.pushState(null, '', nextUrl);
        } else {
          window.history.replaceState(null, '', nextUrl);
        }
      } catch {
        // Ignore restricted history API contexts
      }
    }

    prevPrimaryViewRef.current = nextViewSig;
    hasMountedUrlSyncRef.current = true;
  }, [activeMediaType, activeCollection, selectedGameId, profileOpen]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      const parsed = parseAppUrlState(window.location.search);
      isPopstateSyncRef.current = true;
      setIsDetailExiting(false);
      setActiveMediaType(parsed.media ?? 'game');
      setActiveCollection(parsed.collection ?? 'all');
      setProfileOpen(Boolean(parsed.profileOpen));
      setSelectedGameId(parsed.profileOpen ? null : (parsed.itemId ?? null));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const [autoDetectedTv] = useState(() => isAndroidTvDevice());
  const spotlightShortcut = formatPlatformShortcut({ key: 'K', mod: true });
  const sidebarShortcut = formatPlatformShortcut({ key: '\\', mod: true });

  const handleSpatialBack = useCallback(() => {
    if (spotlightOpen) {
      setSpotlightOpen(false);
      return true;
    }
    if (visualStudioOpen) {
      setVisualStudioOpen(false);
      return true;
    }
    if (quickDriveTarget) {
      setQuickDriveTarget(null);
      return true;
    }
    if (profileHubOpen) {
      setProfileHubOpen(false);
      return true;
    }
    if (profileOpen) {
      setProfileOpen(false);
      return true;
    }
    if (selectedGameId !== null) {
      setIsDetailExiting(true);
      setSelectedGameId(null);
      return true;
    }
    return false;
  }, [
    spotlightOpen,
    visualStudioOpen,
    quickDriveTarget,
    profileHubOpen,
    profileOpen,
    selectedGameId,
  ]);

  const handleSpatialSwitchMedia = useCallback(() => {
    setActiveMediaType((prev) => (prev === 'game' ? 'anime' : 'game'));
  }, []);

  const { gamepadConnected } = useSpatialNavigation({
    enabled: autoDetectedTv || activeProfile.tvNavigationEnabled,
    onBack: handleSpatialBack,
    onSwitchMedia: handleSpatialSwitchMedia,
  });

  const tvModeActive =
    autoDetectedTv || activeProfile.tvNavigationEnabled || gamepadConnected;

  // Apply active profile surface theme, TV 10-foot mode, and OS/platform dataset attributes
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.surfaceTheme = activeProfile.surfaceTheme;
    document.documentElement.dataset.tvMode = String(tvModeActive);
    document.documentElement.dataset.platform = detectAppPlatform();
    document.documentElement.dataset.os = detectOperatingSystem();
  }, [activeProfile.surfaceTheme, tvModeActive]);

  // Reload profile-scoped favorites & Drive index snapshot whenever active profile switches
  useEffect(() => {
    setFavoriteCharacters(loadFavoriteCharacters(activeProfile.id));
    setDriveIndexSnapshot(loadDriveIndexSnapshot(activeProfile.id));
  }, [activeProfile.id]);

  const buildLocalCloudWorkspaceSnapshot = useCallback((): CloudWorkspaceData => {
    const favoriteCharactersByProfile: Record<string, FavoriteCharacterItem[]> = {};
    const driveIndexByProfile: Record<string, DriveIndexSnapshot> = {};
    for (const p of profiles) {
      const chars =
        p.id === activeProfile.id
          ? favoriteCharacters
          : loadFavoriteCharacters(p.id);
      if (chars.length > 0) {
        favoriteCharactersByProfile[p.id] = chars;
      }
      const idx =
        p.id === activeProfile.id
          ? driveIndexSnapshot
          : loadDriveIndexSnapshot(p.id);
      if (idx) {
        driveIndexByProfile[p.id] = idx;
      }
    }
    const driveLinks = Object.fromEntries(
      loadAllLinkedDriveSourcesMap().entries()
    );
    const episodeResumes = loadAllEpisodeResumes();
    return {
      activeProfileId: activeProfile.id,
      profiles,
      favoriteCharactersByProfile,
      driveLinks,
      driveIndexByProfile,
      episodeResumes,
    };
  }, [profiles, activeProfile.id, favoriteCharacters, driveIndexSnapshot]);

  const [resumeSyncVersion, setResumeSyncVersion] = useState(0);
  const [cinemaPreviewOpen, setCinemaPreviewOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return new URLSearchParams(window.location.search).get('cinemaPreview') === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResumeChange = () => setResumeSyncVersion((v) => v + 1);
    window.addEventListener(EPISODE_RESUME_CHANGE_EVENT, onResumeChange);
    return () =>
      window.removeEventListener(EPISODE_RESUME_CHANGE_EVENT, onResumeChange);
  }, []);

  // Hydrate workspace metadata (profiles, favorite characters, Drive links & index) from Firestore on sign-in
  useEffect(() => {
    if (authLoading) return;
    if (!user?.uid || !user.emailVerified) {
      cloudWorkspaceReadyRef.current = null;
      cloudWorkspaceDocExistsRef.current = false;
      lastCloudFingerprintRef.current = '';
      return;
    }

    let cancelled = false;
    const uid = user.uid;
    void loadUserWorkspaceFromCloud(uid)
      .then((res) => {
        if (cancelled) return;
        if (res.offline) {
          return;
        }
        cloudWorkspaceDocExistsRef.current = res.exists;
        if (res.exists && res.data) {
          const localSnap = buildLocalCloudWorkspaceSnapshot();
          const merged = mergeCloudWorkspaceWithLocal(res.data, localSnap);
          const savedProfiles = saveProfiles(merged.profiles);
          setProfiles(savedProfiles);
          saveActiveProfileId(merged.activeProfileId);
          setActiveProfileId(merged.activeProfileId);
          for (const [pid, chars] of Object.entries(
            merged.favoriteCharactersByProfile
          )) {
            saveFavoriteCharacters(chars, pid);
          }
          for (const [pid, snap] of Object.entries(
            merged.driveIndexByProfile
          )) {
            saveDriveIndexSnapshot(snap, pid);
          }
          for (const [animeKey, src] of Object.entries(merged.driveLinks)) {
            saveLinkedDriveSource(animeKey, src);
          }
          if (merged.episodeResumes) {
            replaceAllEpisodeResumes(merged.episodeResumes);
          }
          setFavoriteCharacters(
            merged.favoriteCharactersByProfile[merged.activeProfileId] ?? []
          );
          setDriveIndexSnapshot(
            merged.driveIndexByProfile[merged.activeProfileId] ?? null
          );
          setDriveLinkVersion((v) => v + 1);
          lastCloudFingerprintRef.current = computeWorkspaceFingerprint(merged);
        }
        cloudWorkspaceReadyRef.current = uid;
      })
      .catch(() => {
        // Keep offline-first local state if Firestore is unreachable
      });

    return () => {
      cancelled = true;
    };
    // Intentionally scoped to authentication identity changes only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, user?.emailVerified, authLoading]);

  // Debounced cloud write when profiles, favorite characters, or Drive links change while authenticated
  useEffect(() => {
    if (authLoading || !user?.uid || !user.emailVerified) return;
    if (cloudWorkspaceReadyRef.current !== user.uid) return;

    const uid = user.uid;
    const snapshot = buildLocalCloudWorkspaceSnapshot();
    const fingerprint = computeWorkspaceFingerprint(snapshot);
    if (fingerprint === lastCloudFingerprintRef.current) return;

    const timer = window.setTimeout(() => {
      void saveUserWorkspaceToCloud(
        uid,
        snapshot,
        cloudWorkspaceDocExistsRef.current
      )
        .then((saved) => {
          if (!saved) return;
          cloudWorkspaceDocExistsRef.current = true;
          lastCloudFingerprintRef.current = fingerprint;
        })
        .catch(() => {
          // Graceful offline fallback; next change will retry
        });
    }, 1500);

    return () => window.clearTimeout(timer);
  }, [
    authLoading,
    user?.uid,
    user?.emailVerified,
    profiles,
    activeProfile.id,
    favoriteCharacters,
    driveIndexSnapshot,
    driveLinkVersion,
    resumeSyncVersion,
    buildLocalCloudWorkspaceSnapshot,
  ]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === '\\') {
        e.preventDefault();
        setSidebarCollapsed((prev) => !prev);
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setSpotlightOpen(false);
        setProfileHubMode('switcher');
        setProfileHubOpen(true);
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault();
        setSpotlightOpen(false);
        setQuickLookItemId(null);
        setSettingsOpen((prev) => !prev);
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (!profileHubOpen) {
          setSpotlightOpen((prev) => !prev);
        }
        return;
      }

      const target = e.target as HTMLElement | null;
      const isEditable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target?.isContentEditable;

      const modalBlocked =
        formOpen ||
        importExportOpen ||
        spotlightOpen ||
        profileHubOpen ||
        shortcutsOpen ||
        settingsOpen ||
        recapOpen ||
        smartListDialogOpen ||
        quickLookItemId !== null;

      if (
        e.key === '?' &&
        !isEditable &&
        !formOpen &&
        !importExportOpen &&
        !spotlightOpen &&
        !profileHubOpen &&
        !settingsOpen &&
        !recapOpen &&
        !smartListDialogOpen &&
        quickLookItemId === null
      ) {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
        return;
      }

      if (e.key === 'Escape' && !isEditable && !modalBlocked) {
        if (selectedGameId !== null) {
          e.preventDefault();
          setSelectedGameId(null);
          return;
        }
        if (profileOpen) {
          e.preventDefault();
          setProfileOpen(false);
          return;
        }
      }

      if (e.key === '/' && !isEditable && !modalBlocked) {
        e.preventDefault();
        if (selectedGameId !== null || profileOpen) {
          setSpotlightOpen(true);
        } else {
          window.requestAnimationFrame(() => {
            searchInputRef.current?.focus();
          });
        }
        return;
      }

      if (!isEditable && !modalBlocked && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (e.key === '1') {
          e.preventDefault();
          setActiveMediaType('game');
          setSelectedGameId(null);
          setProfileOpen(false);
          return;
        }
        if (e.key === '2') {
          e.preventDefault();
          setActiveMediaType('anime');
          setSelectedGameId(null);
          setProfileOpen(false);
          return;
        }
        if (e.key.toLowerCase() === 'n') {
          e.preventDefault();
          setEditingGame(null);
          setFormPreset(null);
          setFormOpen(true);
          return;
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    formOpen,
    importExportOpen,
    spotlightOpen,
    profileHubOpen,
    shortcutsOpen,
    settingsOpen,
    recapOpen,
    smartListDialogOpen,
    quickLookItemId,
    selectedGameId,
    profileOpen,
  ]);

  const mediaScopedItems = useMemo(
    () => games.filter((item) => getItemMediaType(item) === activeMediaType),
    [games, activeMediaType]
  );

  // Compute high-precision 1-to-1 Google Drive streaming matches across all anime items
  const driveMatchesByItemId = useMemo(() => {
    void driveLinkVersion;
    const explicitLinks = loadAllLinkedDriveSourcesMap();
    const alternateTitlesMap = getCachedAnimeAlternateTitlesMap();
    const animeItems = games.filter((item) => getItemMediaType(item) === 'anime');
    return resolveDriveMatchesForLibrary(
      animeItems,
      driveIndexSnapshot,
      explicitLinks,
      alternateTitlesMap
    );
  }, [games, driveIndexSnapshot, driveLinkVersion]);

  const driveAvailableIds = useMemo(
    () => new Set<number>(driveMatchesByItemId.keys()),
    [driveMatchesByItemId]
  );

  const driveUnlinkedAutoMatchCount = useMemo(() => {
    let count = 0;
    for (const entry of driveMatchesByItemId.values()) {
      if (!entry.isExplicitlyLinked) count += 1;
    }
    return count;
  }, [driveMatchesByItemId]);

  const handleAutoLinkAllDriveMatches = useCallback(() => {
    let linkedCount = 0;
    const nowIso = new Date().toISOString();
    for (const entry of driveMatchesByItemId.values()) {
      if (entry.isExplicitlyLinked) continue;
      saveLinkedDriveSource(entry.animeDriveKey, {
        id: entry.folderId,
        name: entry.folderName,
        kind: 'folder',
        mimeType: 'application/vnd.google-apps.folder',
        linkedAt: nowIso,
      });
      linkedCount += 1;
    }
    if (linkedCount > 0) {
      setDriveLinkVersion((v) => v + 1);
      showToast(
        isPt
          ? `${linkedCount} ${linkedCount === 1 ? 'anime vinculado' : 'animes vinculados'} automaticamente ao Google Drive.`
          : `Auto-linked ${linkedCount} anime ${linkedCount === 1 ? 'folder' : 'folders'} from Google Drive.`
      );
    }
  }, [driveMatchesByItemId, isPt, showToast]);

  const handleManageDriveFolder = useCallback(
    (game: GameItem, mode: 'watch' | 'browse') => {
      setQuickDriveTarget({ game, mode });
    },
    []
  );

  const handleUnlinkDriveFolder = useCallback(
    (game: GameItem) => {
      const malId = extractMalIdFromExternalId(game.externalId);
      const animeDriveKey = malId ? `mal-${malId}` : `item-${game.id}`;
      removeLinkedDriveSource(animeDriveKey);
      setDriveLinkVersion((v) => v + 1);
      showToast(
        isPt
          ? `Pasta do Drive desvinculada de ${game.title}.`
          : `Unlinked Google Drive folder from ${game.title}.`
      );
    },
    [isPt, showToast]
  );

  const unifiedSearchResults = useMemo(
    () =>
      buildUnifiedSearchResults({
        query: searchQuery,
        allItems: games,
        activeMediaType,
        favoriteCharacters,
        driveIndexSnapshot,
        driveMatchesByItemId,
      }),
    [
      searchQuery,
      games,
      activeMediaType,
      favoriteCharacters,
      driveIndexSnapshot,
      driveMatchesByItemId,
    ]
  );

  const handleSelectSearchHit = useCallback(
    (hit: UnifiedSearchHit) => {
      if (hit.kind === 'title') {
        if (hit.mediaType !== activeMediaType) {
          setActiveMediaType(hit.mediaType);
        }
        setSearchQuery('');
        setProfileOpen(false);
        setIsDetailExiting(false);
        setSelectedGameId(hit.item.id);
        return;
      }
      if (hit.kind === 'character') {
        setSearchQuery('');
        setSelectedGameId(null);
        setIsDetailExiting(false);
        setProfileInitialCharacterId(hit.character.id);
        setProfileOpen(true);
        return;
      }
      if (hit.kind === 'drive_folder') {
        setSearchQuery('');
        setActiveMediaType('anime');
        if (hit.matchedAnime) {
          setProfileOpen(false);
          setIsDetailExiting(false);
          setSelectedGameId(hit.matchedAnime.id);
        } else {
          setActiveCollection('drive');
          setProfileOpen(false);
          setSelectedGameId(null);
        }
      }
    },
    [activeMediaType]
  );

  const counts = useMemo(
    () =>
      computeCollectionCounts(
        mediaScopedItems,
        activeMediaType === 'anime' ? driveAvailableIds : undefined
      ),
    [mediaScopedItems, activeMediaType, driveAvailableIds]
  );
  const platforms = useMemo(
    () => getDistinctValues(mediaScopedItems, 'platform'),
    [mediaScopedItems]
  );
  const genres = useMemo(
    () => getDistinctValues(mediaScopedItems, 'genre'),
    [mediaScopedItems]
  );

  const activeCustomCollection = useMemo(
    () =>
      activeCustomCollectionId
        ? customCollections.find(
            (c) => c.id === activeCustomCollectionId && c.mediaType === activeMediaType
          ) ?? null
        : null,
    [activeCustomCollectionId, customCollections, activeMediaType]
  );

  const mediaCustomCollections = useMemo(
    () => customCollections.filter((c) => c.mediaType === activeMediaType),
    [customCollections, activeMediaType]
  );

  const mediaSmartLists = useMemo(
    () => [
      ...getBuiltInSmartLists(activeMediaType, locale),
      ...customSmartLists.filter((s) => s.mediaType === activeMediaType),
    ],
    [activeMediaType, locale, customSmartLists]
  );

  const activeSmartList = useMemo(
    () =>
      activeSmartListId
        ? mediaSmartLists.find((s) => s.id === activeSmartListId) ?? null
        : null,
    [activeSmartListId, mediaSmartLists]
  );

  const smartListCounts = useMemo(() => {
    const result: Record<string, number> = {};
    for (const list of mediaSmartLists) {
      result[list.id] = evaluateSmartList(mediaScopedItems, list).length;
    }
    return result;
  }, [mediaSmartLists, mediaScopedItems]);

  const visibleGames = useMemo(() => {
    const base = filterAndSortGames(mediaScopedItems, {
      collection:
        activeCustomCollection || activeSmartList ? 'all' : activeCollection,
      query: searchQuery,
      platform: platformFilter,
      genre: genreFilter,
      sortBy,
      mediaType: activeMediaType,
      malScores: activeMediaType === 'anime' ? malScoresMap : undefined,
      driveAvailableIds:
        activeMediaType === 'anime' ? driveAvailableIds : undefined,
    });
    if (activeSmartList) {
      return base.filter((item) => matchesSmartList(item, activeSmartList));
    }
    if (!activeCustomCollection) return base;
    const allowedIds = new Set(activeCustomCollection.itemIds);
    return base.filter((item) => allowedIds.has(item.id));
  }, [
    mediaScopedItems,
    activeCollection,
    activeCustomCollection,
    activeSmartList,
    searchQuery,
    platformFilter,
    genreFilter,
    sortBy,
    activeMediaType,
    malScoresMap,
    driveAvailableIds,
  ]);

  // Fetch Season Airing countdowns for currently watching anime
  useEffect(() => {
    if (activeMediaType !== 'anime') return;
    const watchingMalIds = mediaScopedItems
      .filter((item) => item.status === 'playing')
      .map((item) => extractMalIdFromExternalId(item.externalId))
      .filter((id): id is string => Boolean(id));
    if (watchingMalIds.length === 0) return;

    let cancelled = false;
    void fetchAnimeAiringBatch(watchingMalIds).then((map) => {
      if (!cancelled && Object.keys(map).length > 0) {
        setAnimeAiringMap((prev) => ({ ...prev, ...map }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeMediaType, mediaScopedItems]);

  const [visibleLimit, setVisibleLimit] = useState(LIBRARY_PAGE_SIZE);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setVisibleLimit(LIBRARY_PAGE_SIZE);
  }, [
    activeMediaType,
    activeCollection,
    activeCustomCollectionId,
    platformFilter,
    genreFilter,
    sortBy,
    searchQuery,
  ]);

  // Reset batch selection cleanly when switching media type
  useEffect(() => {
    setSelectionMode(false);
    setSelectedIds(new Set());
    selectionAnchorRef.current = null;
    setActiveCustomCollectionId(null);
  }, [activeMediaType]);

  const pagedGames = useMemo(
    () => visibleGames.slice(0, visibleLimit),
    [visibleGames, visibleLimit]
  );
  const hasMoreGames = visibleGames.length > pagedGames.length;

  useEffect(() => {
    if (!hasMoreGames || selectedGameId !== null) return;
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
    activeCollection !== 'all' ||
    Boolean(activeCustomCollection) ||
    Boolean(activeSmartList);

  const handleSelectGame = useCallback((item: GameItem) => {
    if (!wasShowingDetailRef.current) {
      savedLibraryScrollRef.current = readScrollOffset(
        scrollContainerRef.current
      );
    }
    setProfileOpen(false);
    setIsDetailExiting(false);
    setSelectedGameId(item.id);
  }, []);

  const handleOpenProfile = useCallback(() => {
    if (!wasShowingDetailRef.current) {
      savedLibraryScrollRef.current = readScrollOffset(
        scrollContainerRef.current
      );
    }
    setSelectedGameId(null);
    setIsDetailExiting(false);
    setProfileOpen(true);
  }, []);

  const handleCloseProfile = useCallback(() => {
    setProfileOpen(false);
  }, []);

  const handleBackToLibrary = useCallback(() => {
    setProfileOpen(false);
    setSelectedGameId((prev) => {
      if (prev !== null) {
        setIsDetailExiting(true);
      }
      return null;
    });
  }, []);

  const handleQuickProgressItem = useCallback(
    (item: GameItem) => {
      const step = computeQuickProgressStep(item);
      if (!step.changed) return;
      void updateGame(item.id, step.patch);

      const message =
        step.mediaType === 'anime'
          ? step.completedNow
            ? isPt
              ? `${item.title} concluído (${step.nextValue}/${step.totalEpisodes} ep)`
              : `Completed ${item.title} (${step.nextValue}/${step.totalEpisodes} ep)`
            : step.totalEpisodes
              ? `${item.title} · Ep. ${step.nextValue}/${step.totalEpisodes}`
              : `${item.title} · Ep. ${step.nextValue}`
          : `${item.title} · ${step.nextValue} h`;

      showToast(message, {
        actionLabel: isPt ? 'Desfazer' : 'Undo',
        onAction: () => {
          void updateGame(item.id, step.undoPatch);
        },
      });
    },
    [updateGame, isPt, showToast]
  );

  const handleSetEpisodeProgress = useCallback(
    (item: GameItem, targetEpisodes: number) => {
      const result = computeEpisodeTargetUpdate(item, targetEpisodes);
      if (!result.changed) return;
      void updateGame(item.id, result.patch);

      const message = result.completedNow
        ? isPt
          ? `${item.title} concluído (${result.nextValue}/${result.totalEpisodes} ep)`
          : `Completed ${item.title} (${result.nextValue}/${result.totalEpisodes} ep)`
        : result.totalEpisodes
          ? `${item.title} · Ep. ${result.nextValue}/${result.totalEpisodes}`
          : `${item.title} · Ep. ${result.nextValue}`;

      showToast(message, {
        actionLabel: isPt ? 'Desfazer' : 'Undo',
        onAction: () => {
          void updateGame(item.id, result.undoPatch);
        },
      });
    },
    [updateGame, isPt, showToast]
  );

  const handleToggleFavoriteItem = useCallback(
    (item: GameItem) => {
      if (!item.isFavorite && !canAddFavoriteAnime(games, item)) {
        showToast(
          isPt
            ? `Máximo de ${MAX_MAL_FAVORITE_ANIME} animes favoritos (padrão MyAnimeList). Remova um para adicionar outro.`
            : `Maximum of ${MAX_MAL_FAVORITE_ANIME} favorite anime (MyAnimeList standard). Remove one to add another.`
        );
        return;
      }
      const nextFav = !item.isFavorite;
      void updateGame(item.id, { isFavorite: nextFav });
      showToast(
        nextFav
          ? isPt
            ? `${item.title} adicionado aos favoritos.`
            : `Added ${item.title} to favorites.`
          : isPt
            ? `${item.title} removido dos favoritos.`
            : `Removed ${item.title} from favorites.`,
        {
          actionLabel: isPt ? 'Desfazer' : 'Undo',
          onAction: () => {
            void updateGame(item.id, { isFavorite: !nextFav });
          },
          durationMs: 3600,
        }
      );
    },
    [games, updateGame, isPt, showToast]
  );

  const handleToggleFavoriteCharacter = useCallback(
    (character: FavoriteCharacterItem) => {
      setFavoriteCharacters((prev) => {
        const result = toggleFavoriteCharacter(prev, character);
        if (result.limitReached) {
          showToast(
            isPt
              ? `Máximo de ${MAX_MAL_FAVORITE_CHARACTERS} personagens favoritos (padrão MyAnimeList).`
              : `Maximum of ${MAX_MAL_FAVORITE_CHARACTERS} favorite characters (MyAnimeList standard).`
          );
          return prev;
        }
        return saveFavoriteCharacters(result.next, activeProfile.id);
      });
    },
    [activeProfile.id, isPt, showToast]
  );

  const handleRemoveFavoriteCharacter = useCallback(
    (characterId: string) => {
      setFavoriteCharacters((prev) =>
        saveFavoriteCharacters(
          prev.filter((c) => c.id !== characterId),
          activeProfile.id
        )
      );
    },
    [activeProfile.id]
  );

  const handleSelectProfile = useCallback((profileId: string) => {
    setActiveProfileId(profileId);
    saveActiveProfileId(profileId);
  }, []);

  const handleCreateProfile = useCallback((created: UserProfile) => {
    setProfiles((prev) => saveProfiles([...prev, created]));
    setActiveProfileId(created.id);
    saveActiveProfileId(created.id);
  }, []);

  const handleUpdateProfile = useCallback(
    (profileId: string, patch: Partial<UserProfile>) => {
      setProfiles((prev) =>
        saveProfiles(
          prev.map((p) => (p.id === profileId ? { ...p, ...patch } : p))
        )
      );
    },
    []
  );

  const handleApplyProfileWallpaper = useCallback(
    (wallpaperUrl: string) => {
      handleUpdateProfile(activeProfile.id, { wallpaperUrl });
      showToast(
        isPt
          ? `Papel de parede aplicado ao perfil ${activeProfile.name}.`
          : `Wallpaper applied to ${activeProfile.name} profile.`
      );
    },
    [activeProfile.id, activeProfile.name, handleUpdateProfile, isPt, showToast]
  );

  const handleOpenSmartRecommendation = useCallback(() => {
    const pick = pickSmartWatchRecommendation(
      games,
      activeMediaType,
      smartPickSeedRef.current
    );
    smartPickSeedRef.current += 1;
    if (!pick) {
      showToast(
        activeMediaType === 'anime'
          ? isPt
            ? 'Adicione animes à biblioteca para receber recomendações.'
            : 'Add anime to your library to get recommendations.'
          : isPt
            ? 'Adicione jogos à biblioteca para receber recomendações.'
            : 'Add games to your library to get recommendations.'
      );
      return;
    }
    handleSelectGame(pick);
    showToast(
      activeMediaType === 'anime'
        ? isPt
          ? `Sugestão para assistir: ${pick.title}`
          : `Recommended to watch: ${pick.title}`
        : isPt
          ? `Sugestão para jogar: ${pick.title}`
          : `Recommended to play: ${pick.title}`
    );
  }, [games, activeMediaType, handleSelectGame, isPt, showToast]);

  const handleAddOnlineAnimeFromSpotlight = useCallback(
    async (result: AnimeCatalogSearchResult) => {
      const created = await addGame({
        mediaType: 'anime',
        title: result.title,
        developer: result.studio || 'Anime Studio',
        platform: 'MyAnimeList',
        genre: result.genre || 'Fantasia',
        releaseYear: result.releaseYear || new Date().getFullYear(),
        status: 'wishlist',
        rating: null,
        hoursPlayed: 0,
        isFavorite: false,
        coverUrl: result.coverUrl || 'sleeve:indigo',
        accentTone: 'indigo',
        summary: result.summary || '',
        notes: '',
        episodesWatched: 0,
        totalEpisodes: result.totalEpisodes,
        externalId: `mal:${result.malId}`,
      });
      setActiveMediaType('anime');
      setProfileOpen(false);
      setIsDetailExiting(false);
      setSelectedGameId(created.id);
      showToast(
        isPt
          ? `${created.title} adicionado à sua biblioteca.`
          : `Added ${created.title} to your library.`
      );
    },
    [addGame, isPt, showToast]
  );

  const handleAddOnlineGameFromSpotlight = useCallback(
    async (result: CatalogSearchResult) => {
      let details: CatalogGameDetails | null = null;
      try {
        const res = await fetch(
          buildApiUrl(`/api/catalog/details?appId=${result.appId}`)
        );
        if (res.ok) {
          details = (await res.json()) as CatalogGameDetails;
        }
      } catch {
        // Fallback cleanly to basic Steam search payload
      }
      const created = await addGame({
        mediaType: 'game',
        title: details?.title || result.title,
        developer: details?.developer || 'Steam',
        platform: 'PC',
        genre: details?.genre || 'Action',
        releaseYear: details?.releaseYear || new Date().getFullYear(),
        status: 'wishlist',
        rating: null,
        hoursPlayed: 0,
        isFavorite: false,
        coverUrl: details?.coverUrl || result.coverUrl || result.fallbackCoverUrl,
        accentTone: 'slate',
        summary: details?.summary || '',
        notes: '',
      });
      setActiveMediaType('game');
      setProfileOpen(false);
      setIsDetailExiting(false);
      setSelectedGameId(created.id);
      showToast(
        isPt
          ? `${created.title} adicionado à sua biblioteca.`
          : `Added ${created.title} to your library.`
      );
    },
    [addGame, isPt, showToast]
  );

  const handleStartPlaySession = useCallback(
    (game: GameItem) => {
      if (getItemMediaType(game) !== 'game') return;
      if (liveSession && liveSession.gameId === game.id) {
        if (!isSessionRunning(liveSession)) {
          const resumed = resumePlaySession(liveSession);
          setLiveSession(resumed);
          saveLivePlaySession(resumed);
        }
        return;
      }
      const started = startPlaySession(game, activeProfile.id);
      setLiveSession(started);
      saveLivePlaySession(started);
      dismissToast();
    },
    [activeProfile.id, dismissToast, liveSession]
  );

  const handleToggleLiveSessionPause = useCallback(() => {
    setLiveSession((prev) => {
      if (!prev) return null;
      const next = isSessionRunning(prev)
        ? pausePlaySession(prev)
        : resumePlaySession(prev);
      saveLivePlaySession(next);
      return next;
    });
  }, []);

  const handleDiscardLiveSession = useCallback(() => {
    setLiveSession(null);
    saveLivePlaySession(null);
    showToast(isPt ? 'Sessão descartada.' : 'Play session discarded.');
  }, [isPt, showToast]);

  const handleFinishLiveSession = useCallback(
    async (options: { hours: number; note: string }) => {
      if (!liveSession) return;
      const targetGame = games.find((g) => g.id === liveSession.gameId) ?? null;
      const elapsedMs = getElapsedSessionMs(liveSession);
      const { session: loggedSession, addedWholeHours } = buildLoggedGameSession({
        elapsedMs,
        overrideHours: options.hours,
        note: options.note,
        defaultNote: t.detail.defaultSessionNote,
      });

      if (targetGame) {
        const existingSessions = Array.isArray(targetGame.sessions)
          ? targetGame.sessions
          : [];
        const nextTotalHours =
          addedWholeHours > 0
            ? Math.min(99999, Math.round(targetGame.hoursPlayed + addedWholeHours))
            : targetGame.hoursPlayed;
        await updateGame(targetGame.id, {
          sessions: [loggedSession, ...existingSessions],
          hoursPlayed: nextTotalHours,
        });
      }

      const loggedTitle = liveSession.gameTitle;
      setLiveSession(null);
      saveLivePlaySession(null);
      showToast(
        isPt
          ? `Sessão registrada no Diário de ${loggedTitle} (${loggedSession.hours} h).`
          : `Logged ${loggedSession.hours} h session for ${loggedTitle}.`
      );
    },
    [games, isPt, liveSession, showToast, t.detail.defaultSessionNote, updateGame]
  );

  const handleDeleteProfile = useCallback(
    (profileId: string) => {
      setProfiles((prev) => {
        if (prev.length <= 1) return prev;
        const remaining = saveProfiles(prev.filter((p) => p.id !== profileId));
        if (activeProfileId === profileId && remaining[0]) {
          setActiveProfileId(remaining[0].id);
          saveActiveProfileId(remaining[0].id);
        }
        return remaining;
      });
    },
    [activeProfileId]
  );

  const handleSaveDriveIndex = useCallback(
    (snapshot: DriveIndexSnapshot | null) => {
      saveDriveIndexSnapshot(snapshot, activeProfile.id);
      setDriveIndexSnapshot(snapshot);
    },
    [activeProfile.id]
  );

  const gamesRef = useRef(games);
  gamesRef.current = games;

  const handleApplyMalFavorites = useCallback(
    async (payload: MalFavoritesSyncPayload, username: string) => {
      const latestGames = gamesRef.current;
      const patches = computeMalFavoritePatches(
        latestGames,
        payload.anime.map((a) => a.malId),
        payload.anime.map((a) => a.title)
      );
      if (patches.length > 0) {
        await syncFavoriteStates(patches);
      }

      const nextChars: FavoriteCharacterItem[] = payload.characters
        .slice(0, MAX_MAL_FAVORITE_CHARACTERS)
        .map((c) => ({
          id: `mal-char-${c.malId}`,
          malId: c.malId,
          name: c.name,
          imageUrl: c.imageUrl,
        }));
      const savedChars = saveFavoriteCharacters(nextChars, activeProfile.id);
      setFavoriteCharacters(savedChars);
      if (activeProfile.malUsername !== username) {
        handleUpdateProfile(activeProfile.id, { malUsername: username });
      }

      const matchedAnime = latestGames.filter((item) => {
        if (getItemMediaType(item) !== 'anime') return false;
        const patched = patches.find((p) => p.id === item.id);
        return patched ? patched.isFavorite : item.isFavorite;
      }).length;

      return { matchedAnime, charactersCount: savedChars.length };
    },
    [syncFavoriteStates, activeProfile.id, activeProfile.malUsername, handleUpdateProfile]
  );

  const continueWatchingAnime = useMemo(() => {
    if (activeMediaType !== 'anime') return [];
    return mediaScopedItems
      .filter((item) => {
        if (item.status === 'completed') return false;
        const watched = item.episodesWatched ?? 0;
        const total = item.totalEpisodes ?? null;
        if (total && total > 0 && watched >= total) return false;
        return item.status === 'playing' || driveAvailableIds.has(item.id);
      })
      .sort((a, b) => {
        const aPlaying = a.status === 'playing' ? 1 : 0;
        const bPlaying = b.status === 'playing' ? 1 : 0;
        if (aPlaying !== bPlaying) return bPlaying - aPlaying;
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      })
      .slice(0, 8);
  }, [activeMediaType, mediaScopedItems, driveAvailableIds]);

  const continuePlayingGames = useMemo(
    () =>
      selectContinueItems(games, 'game', {
        activeSessionGameId: liveSession?.gameId ?? null,
        limit: 6,
      }),
    [games, liveSession?.gameId]
  );

  const quickLookItem = useMemo(() => {
    if (quickLookItemId === null) return null;
    return (
      visibleGames.find((item) => item.id === quickLookItemId) ??
      games.find((item) => item.id === quickLookItemId) ??
      null
    );
  }, [quickLookItemId, visibleGames, games]);

  // Auto-fetch official horizontal 16:9 banners for Continue Watching anime
  const continueWatchingMalKey = useMemo(
    () =>
      continueWatchingAnime
        .map((item) => extractMalIdFromExternalId(item.externalId))
        .filter((id): id is string => Boolean(id))
        .join(','),
    [continueWatchingAnime]
  );

  useEffect(() => {
    if (!continueWatchingMalKey) return;
    const ids = continueWatchingMalKey.split(',').filter(Boolean);
    let cancelled = false;
    void fetchAnimeBannersBatch(ids).then((resolved) => {
      if (!cancelled) {
        setAnimeBannerMap((prev) => ({ ...prev, ...resolved }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [continueWatchingMalKey]);

  // Auto-fetch exact 2-decimal official MAL scores for sorting by MAL Score or tie-breaking Your Rating
  const animeMalIdsKey = useMemo(() => {
    if (activeMediaType !== 'anime') return '';
    return mediaScopedItems
      .map((item) => extractMalIdFromExternalId(item.externalId))
      .filter((id): id is string => Boolean(id))
      .slice(0, 200)
      .join(',');
  }, [activeMediaType, mediaScopedItems]);

  useEffect(() => {
    if (activeMediaType !== 'anime') return;
    const malIds = animeMalIdsKey ? animeMalIdsKey.split(',').filter(Boolean) : [];
    const username = activeProfile.malUsername?.trim() || null;
    if (!username && malIds.length === 0) return;

    let cancelled = false;
    void fetchMalScoresBatch({ username, malIds }).then((scores) => {
      if (!cancelled && Object.keys(scores).length > 0) {
        setMalScoresMap((prev) => ({ ...prev, ...scores }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeMediaType, activeProfile.malUsername, animeMalIdsKey]);

  const handleRequestDeleteItem = useCallback((item: GameItem) => {
    setDeleteTarget(item);
  }, []);

  const handleFilterPlatform = useCallback((platform: string) => {
    setPlatformFilter(platform);
  }, []);

  const handleFilterGenre = useCallback((genre: string) => {
    setGenreFilter(genre);
  }, []);

  const handleSelectMediaType = (nextMedia: MediaType) => {
    savedLibraryScrollRef.current = 0;
    setActiveMediaType(nextMedia);
    setActiveCustomCollectionId(null);
    setActiveSmartListId(null);
    setProfileOpen(false);
    setIsDetailExiting(false);
    setSelectedGameId(null);
    setPlatformFilter('all');
    setGenreFilter('all');
    setSearchQuery('');
    if (nextMedia === 'game') {
      if (sortBy === 'mal_score') setSortBy('rating');
      if (activeCollection === 'drive') setActiveCollection('all');
    }
  };

  const handleSelectCollection = (collection: SidebarCollection) => {
    savedLibraryScrollRef.current = 0;
    setActiveCustomCollectionId(null);
    setActiveSmartListId(null);
    setActiveCollection(collection);
    setProfileOpen(false);
    setIsDetailExiting(false);
    setSelectedGameId(null);
  };

  const handleSelectCustomCollection = (collectionId: string) => {
    savedLibraryScrollRef.current = 0;
    setActiveSmartListId(null);
    setActiveCustomCollectionId(collectionId);
    setActiveCollection('all');
    setProfileOpen(false);
    setIsDetailExiting(false);
    setSelectedGameId(null);
  };

  const handleSelectSmartList = (smartListId: string) => {
    savedLibraryScrollRef.current = 0;
    setActiveCustomCollectionId(null);
    setActiveSmartListId(smartListId);
    setActiveCollection('all');
    setProfileOpen(false);
    setIsDetailExiting(false);
    setSelectedGameId(null);
  };

  const handleOpenCreateSmartList = (draft?: {
    name?: string;
    icon?: SmartListIconId;
    rules?: SmartListRules;
  }) => {
    setEditingSmartList(null);
    setSmartListDraft(draft ?? null);
    setSmartListDialogOpen(true);
  };

  const handleOpenEditSmartList = (list: SmartList) => {
    if (list.isBuiltIn) return;
    setEditingSmartList(list);
    setSmartListDraft(null);
    setSmartListDialogOpen(true);
  };

  const handleSaveSmartList = (payload: {
    id?: string;
    name: string;
    icon: SmartListIconId;
    rules: SmartListRules;
  }) => {
    if (payload.id) {
      const next = updateSmartList(customSmartLists, payload.id, {
        name: payload.name,
        icon: payload.icon,
        rules: payload.rules,
      });
      setCustomSmartLists(next);
      saveSmartLists(activeProfile.id, next);
      showToast(
        isPt
          ? `Lista inteligente “${payload.name}” atualizada.`
          : `Updated Smart List “${payload.name}”.`
      );
      return;
    }

    const { lists: next, created } = createSmartList(customSmartLists, {
      name: payload.name,
      mediaType: activeMediaType,
      icon: payload.icon,
      rules: payload.rules,
    });
    if (!created) return;
    setCustomSmartLists(next);
    saveSmartLists(activeProfile.id, next);
    setActiveCustomCollectionId(null);
    setActiveSmartListId(created.id);
    setActiveCollection('all');
    setPlatformFilter('all');
    setGenreFilter('all');
    setProfileOpen(false);
    setSelectedGameId(null);
    showToast(
      isPt
        ? `Lista inteligente “${created.name}” criada.`
        : `Created Smart List “${created.name}”.`
    );
  };

  const handleDeleteSmartList = (smartListId: string) => {
    const target = customSmartLists.find((item) => item.id === smartListId);
    const next = deleteSmartList(customSmartLists, smartListId);
    setCustomSmartLists(next);
    saveSmartLists(activeProfile.id, next);
    if (activeSmartListId === smartListId) {
      setActiveSmartListId(null);
    }
    if (target) {
      showToast(
        isPt
          ? `Lista inteligente “${target.name}” removida.`
          : `Removed Smart List “${target.name}”.`
      );
    }
  };

  const handleOpenSaveCurrentFiltersAsSmartList = () => {
    const rules: SmartListRules = {};
    const nameParts: string[] = [];
    if (activeCollection === 'favorites') {
      rules.favoritesOnly = true;
      nameParts.push(isPt ? 'Favoritos' : 'Favorites');
    } else if (
      activeCollection === 'playing' ||
      activeCollection === 'completed' ||
      activeCollection === 'wishlist' ||
      activeCollection === 'paused' ||
      activeCollection === 'dropped'
    ) {
      rules.statuses = [activeCollection];
      nameParts.push(collectionLabels[activeCollection]);
    }
    if (platformFilter !== 'all') {
      rules.platform = platformFilter;
      nameParts.push(platformFilter);
    }
    if (genreFilter !== 'all') {
      rules.genre = genreFilter;
      nameParts.push(translateGenre(genreFilter));
    }
    handleOpenCreateSmartList({
      name: nameParts.join(' · ').slice(0, 48),
      icon: 'filter',
      rules,
    });
  };

  const handleDragStartLibraryItem = useCallback(
    (item: GameItem, event: React.DragEvent) => {
      const itemIds =
        selectionMode && selectedIds.has(item.id) && selectedIds.size > 1
          ? Array.from(selectedIds)
          : [item.id];
      const payload: LibraryDragPayload = {
        itemIds,
        mediaType: getItemMediaType(item),
        primaryTitle: item.title,
      };
      setActiveDragPayload(payload);
      if (event.dataTransfer) {
        const serialized = serializeLibraryDragPayload(payload);
        event.dataTransfer.setData(REPLAY_DRAG_MIME, serialized);
        event.dataTransfer.setData('text/plain', serialized);
        event.dataTransfer.effectAllowed = 'copyMove';
      }
    },
    [selectionMode, selectedIds]
  );

  const handleDropOnCustomCollection = useCallback(
    (collectionId: string, payload: LibraryDragPayload) => {
      setActiveDragPayload(null);
      const target = customCollections.find((col) => col.id === collectionId);
      if (!target) return;
      const previousSnapshot = customCollections;
      const next = addItemsToCollection(
        customCollections,
        collectionId,
        payload.itemIds
      );
      setCustomCollections(next);
      saveCustomCollections(activeProfile.id, next);
      const count = payload.itemIds.length;
      const message =
        count === 1
          ? isPt
            ? `“${payload.primaryTitle}” adicionado a ${target.name}`
            : `Added “${payload.primaryTitle}” to ${target.name}`
          : isPt
            ? `${count} títulos adicionados a ${target.name}`
            : `Added ${count} titles to ${target.name}`;
      showToast(message, {
        actionLabel: isPt ? 'Desfazer' : 'Undo',
        onAction: () => {
          setCustomCollections(previousSnapshot);
          saveCustomCollections(activeProfile.id, previousSnapshot);
        },
      });
    },
    [customCollections, activeProfile.id, isPt, showToast]
  );

  const handleDropOnCollection = useCallback(
    async (collection: SidebarCollection, payload: LibraryDragPayload) => {
      setActiveDragPayload(null);
      const targetItems = payload.itemIds
        .map((id) => games.find((g) => g.id === id))
        .filter((g): g is GameItem => Boolean(g));
      if (targetItems.length === 0) return;

      if (collection === 'favorites') {
        const previousStates = targetItems.map((g) => ({
          id: g.id,
          isFavorite: g.isFavorite,
        }));
        await Promise.all(
          targetItems.map((g) => updateGame(g.id, { isFavorite: true }))
        );
        showToast(
          targetItems.length === 1
            ? isPt
              ? `“${targetItems[0].title}” marcado como favorito`
              : `Favorited “${targetItems[0].title}”`
            : isPt
              ? `${targetItems.length} títulos marcados como favoritos`
              : `Favorited ${targetItems.length} titles`,
          {
            actionLabel: isPt ? 'Desfazer' : 'Undo',
            onAction: () => {
              void Promise.all(
                previousStates.map((prev) =>
                  updateGame(prev.id, { isFavorite: prev.isFavorite })
                )
              );
            },
          }
        );
        return;
      }

      if (
        collection === 'playing' ||
        collection === 'completed' ||
        collection === 'wishlist' ||
        collection === 'paused' ||
        collection === 'dropped'
      ) {
        const previousStatuses = targetItems.map((g) => ({
          id: g.id,
          status: g.status,
        }));
        await Promise.all(
          targetItems.map((g) => updateGame(g.id, { status: collection }))
        );
        const destLabel = collectionLabels[collection];
        showToast(
          targetItems.length === 1
            ? isPt
              ? `“${targetItems[0].title}” movido para ${destLabel}`
              : `Moved “${targetItems[0].title}” to ${destLabel}`
            : isPt
              ? `${targetItems.length} títulos movidos para ${destLabel}`
              : `Moved ${targetItems.length} titles to ${destLabel}`,
          {
            actionLabel: isPt ? 'Desfazer' : 'Undo',
            onAction: () => {
              void Promise.all(
                previousStatuses.map((prev) =>
                  updateGame(prev.id, { status: prev.status })
                )
              );
            },
          }
        );
      }
    },
    [games, updateGame, collectionLabels, isPt, showToast]
  );

  const handleCreateCustomCollection = (name: string) => {
    const { collections: next, created } = createCustomCollection(
      customCollections,
      { name, mediaType: activeMediaType }
    );
    if (!created) return;
    setCustomCollections(next);
    saveCustomCollections(activeProfile.id, next);
    setActiveSmartListId(null);
    setActiveCustomCollectionId(created.id);
    setProfileOpen(false);
    setSelectedGameId(null);
    showToast(format(t.customLists.createdToast, { name: created.name }));
  };

  const handleRenameCustomCollection = (collectionId: string, newName: string) => {
    const next = renameCustomCollection(customCollections, collectionId, newName);
    setCustomCollections(next);
    saveCustomCollections(activeProfile.id, next);
  };

  const handleDeleteCustomCollection = (collectionId: string) => {
    const target = customCollections.find((c) => c.id === collectionId);
    const next = deleteCustomCollection(customCollections, collectionId);
    setCustomCollections(next);
    saveCustomCollections(activeProfile.id, next);
    if (activeCustomCollectionId === collectionId) {
      setActiveCustomCollectionId(null);
    }
    if (target) {
      showToast(format(t.customLists.removedToast, { name: target.name }));
    }
  };

  const handleToggleItemInCustomCollection = useCallback(
    (collectionId: string, itemId: number) => {
      setCustomCollections((prev) => {
        const next = toggleItemInCollection(prev, collectionId, itemId);
        saveCustomCollections(activeProfile.id, next);
        return next;
      });
    },
    [activeProfile.id]
  );

  // Batch Selection handlers
  const handleToggleSelectItem = useCallback(
    (item: GameItem, shiftKey: boolean) => {
      setSelectionMode(true);
      setSelectedIds((prev) => {
        if (shiftKey && selectionAnchorRef.current !== null) {
          const orderedIds = pagedGames.map((g) => g.id);
          return computeShiftSelectRange(
            orderedIds,
            selectionAnchorRef.current,
            item.id,
            prev
          );
        }
        const next = new Set(prev);
        if (next.has(item.id)) {
          next.delete(item.id);
        } else {
          next.add(item.id);
        }
        return next;
      });
      selectionAnchorRef.current = item.id;
    },
    [pagedGames]
  );

  const handleClearBatchSelection = useCallback(() => {
    setSelectionMode(false);
    setSelectedIds(new Set());
    selectionAnchorRef.current = null;
  }, []);

  const handleBatchSetStatus = useCallback(
    async (status: GameStatus) => {
      const ids = Array.from(selectedIds);
      if (ids.length === 0) return;
      await Promise.all(ids.map((id) => updateGame(id, { status })));
      showToast(format(t.batch.updatedStatus, { count: ids.length }));
      handleClearBatchSelection();
    },
    [selectedIds, updateGame, showToast, format, t.batch.updatedStatus, handleClearBatchSelection]
  );

  const handleBatchFavorite = useCallback(
    async (isFavorite: boolean) => {
      const ids = Array.from(selectedIds);
      if (ids.length === 0) return;
      await Promise.all(ids.map((id) => updateGame(id, { isFavorite })));
      showToast(format(t.batch.updatedFavorites, { count: ids.length }));
      handleClearBatchSelection();
    },
    [selectedIds, updateGame, showToast, format, t.batch.updatedFavorites, handleClearBatchSelection]
  );

  const handleBatchAddToCollection = useCallback(
    (collectionId: string) => {
      const ids = Array.from(selectedIds);
      if (ids.length === 0) return;
      const target = customCollections.find((c) => c.id === collectionId);
      setCustomCollections((prev) => {
        const next = addItemsToCollection(prev, collectionId, ids);
        saveCustomCollections(activeProfile.id, next);
        return next;
      });
      if (target) {
        showToast(
          format(t.batch.addedToList, { count: ids.length, name: target.name })
        );
      }
      handleClearBatchSelection();
    },
    [selectedIds, customCollections, activeProfile.id, showToast, format, t.batch.addedToList, handleClearBatchSelection]
  );

  const handleBatchCreateCollectionAndAdd = useCallback(
    (name: string) => {
      const ids = Array.from(selectedIds);
      if (ids.length === 0) return;
      const { collections: withCreated, created } = createCustomCollection(
        customCollections,
        { name, mediaType: activeMediaType }
      );
      if (!created) return;
      const next = addItemsToCollection(withCreated, created.id, ids);
      setCustomCollections(next);
      saveCustomCollections(activeProfile.id, next);
      showToast(
        format(t.batch.addedToList, { count: ids.length, name: created.name })
      );
      handleClearBatchSelection();
    },
    [
      selectedIds,
      customCollections,
      activeMediaType,
      activeProfile.id,
      showToast,
      format,
      t.batch.addedToList,
      handleClearBatchSelection,
    ]
  );

  const handleBatchDelete = useCallback(async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    for (const id of ids) {
      await deleteGame(id);
    }
    setCustomCollections((prev) => {
      const next = removeItemsFromAllCollections(prev, ids);
      saveCustomCollections(activeProfile.id, next);
      return next;
    });
    showToast(format(t.batch.deletedItems, { count: ids.length }));
    handleClearBatchSelection();
  }, [selectedIds, deleteGame, activeProfile.id, showToast, format, t.batch.deletedItems, handleClearBatchSelection]);

  // Authenticated MyAnimeList OAuth v2 sync (imports real finish_date timestamps)
  const handleRunMalOAuthSync = useCallback(async () => {
    if (quickSyncBusy) return;
    setQuickSyncBusy(true);
    setQuickSyncError(null);
    try {
      const result = await malOAuth.syncAuthenticatedList();
      if (Object.keys(result.completionDates).length > 0) {
        setCompletionDates((prev) => {
          const next = mergeCompletionDates(prev, result.completionDates);
          saveCompletionDates(activeProfile.id, next);
          return next;
        });
      }
      const plan = buildNonDestructiveQuickSyncPlan(games, result.games);
      for (const u of plan.updates) {
        await rawUpdateGame(u.id, u.patch);
      }
      if (plan.newItems.length > 0) {
        await importGames(plan.newItems, 'skip');
      }
      showToast(
        format(t.quickSync.malDatesSyncedToast, {
          dated: result.datedCount,
          updated: plan.updates.length,
          added: plan.newItems.length,
        })
      );
      setQuickSyncOpen(false);
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : t.quickSync.errorToast;
      setQuickSyncError(msg);
      showToast(msg);
    } finally {
      setQuickSyncBusy(false);
    }
  }, [
    quickSyncBusy,
    malOAuth,
    activeProfile.id,
    games,
    rawUpdateGame,
    importGames,
    showToast,
    format,
    t.quickSync.malDatesSyncedToast,
    t.quickSync.errorToast,
  ]);

  const handleConnectMalOAuth = useCallback(async () => {
    if (!malOAuth.status.configured) {
      setQuickSyncProvider('mal');
      setQuickSyncError(null);
      setQuickSyncOpen(true);
      return;
    }
    setQuickSyncError(null);
    await malOAuth.connect({
      popupBlockedMessage: t.quickSync.malPopupBlocked,
      onConnected: () => {
        void handleRunMalOAuthSync();
      },
    });
  }, [malOAuth, t.quickSync.malPopupBlocked, handleRunMalOAuthSync]);

  // Non-destructive Quick Sync (AniList / MAL public username fallback)
  const handleRunQuickSync = async () => {
    const cleanUser = quickSyncUsername.trim();
    if (!cleanUser || quickSyncBusy) return;
    setQuickSyncBusy(true);
    setQuickSyncError(null);
    try {
      const endpoint =
        quickSyncProvider === 'anilist'
          ? '/api/import/anilist'
          : '/api/import/mal';
      const res = await fetch(buildApiUrl(endpoint), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: cleanUser }),
      });
      if (!res.ok) {
        throw new Error('sync_failed');
      }
      const data = (await res.json()) as {
        games?: GameFormInput[];
        items?: GameFormInput[];
        completionDates?: Record<string, string>;
      };
      const importedItems = Array.isArray(data.games)
        ? data.games
        : Array.isArray(data.items)
          ? data.items
          : [];
      const incomingDates =
        data.completionDates && typeof data.completionDates === 'object'
          ? data.completionDates
          : {};
      const datedCount = Object.keys(incomingDates).length;
      if (datedCount > 0) {
        setCompletionDates((prev) => {
          const next = mergeCompletionDates(prev, incomingDates);
          saveCompletionDates(activeProfile.id, next);
          return next;
        });
      }

      const plan = buildNonDestructiveQuickSyncPlan(games, importedItems);

      if (plan.updates.length === 0 && plan.newItems.length === 0 && datedCount === 0) {
        showToast(t.quickSync.upToDate);
      } else {
        for (const u of plan.updates) {
          await rawUpdateGame(u.id, u.patch);
        }
        if (plan.newItems.length > 0) {
          await importGames(plan.newItems, 'skip');
        }
        showToast(
          datedCount > 0
            ? format(t.quickSync.malDatesSyncedToast, {
                dated: datedCount,
                updated: plan.updates.length,
                added: plan.newItems.length,
              })
            : format(t.quickSync.summaryToast, {
                updated: plan.updates.length,
                added: plan.newItems.length,
              })
        );
      }
      setQuickSyncOpen(false);
    } catch {
      setQuickSyncError(t.quickSync.errorToast);
    } finally {
      setQuickSyncBusy(false);
    }
  };

  const handleClearFilters = () => {
    setSearchQuery('');
    setPlatformFilter('all');
    setGenreFilter('all');
    setActiveCollection('all');
    setActiveCustomCollectionId(null);
    setActiveSmartListId(null);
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

  const handleOpenEditGame = useCallback((game: GameItem) => {
    setEditingGame(game);
    setFormPreset(null);
    setFormOpen(true);
  }, []);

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

  const activeDetailId = selectedGame?.id ?? null;
  const isShowingFullPageOverlay = Boolean(selectedGame) || profileOpen;
  const isLibraryHidden = isShowingFullPageOverlay || isDetailExiting;

  // Safety fallback in case prefers-reduced-motion skips AnimatePresence onExitComplete
  useEffect(() => {
    if (!isDetailExiting) return;
    const timer = window.setTimeout(() => setIsDetailExiting(false), 260);
    return () => window.clearTimeout(timer);
  }, [isDetailExiting]);

  useLayoutEffect(() => {
    const isShowingDetail = activeDetailId !== null || profileOpen;
    const container = hasCustomTitlebar ? scrollContainerRef.current : null;
    let rafId: number | null = null;
    if (isShowingDetail) {
      writeScrollOffset(container, 0);
      rafId = window.requestAnimationFrame(() => {
        writeScrollOffset(container, 0);
      });
      wasShowingDetailRef.current = true;
    } else if (!isLibraryHidden && wasShowingDetailRef.current) {
      const targetTop = savedLibraryScrollRef.current;
      writeScrollOffset(container, targetTop);
      rafId = window.requestAnimationFrame(() => {
        writeScrollOffset(container, targetTop);
      });
      wasShowingDetailRef.current = false;
    }
    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [activeDetailId, profileOpen, isLibraryHidden, hasCustomTitlebar]);

  const isSwitcherCoveringApp = profileHubOpen && profileHubMode === 'switcher';

  return (
      <div
        className={
          hasCustomTitlebar
            ? 'flex h-dvh w-full flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]'
            : 'flex min-h-dvh w-full flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]'
        }
      >
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[200] focus:inline-flex focus:h-9 focus:items-center focus:rounded-full focus:bg-[var(--accent)] focus:px-4 focus:text-[13px] focus:font-semibold focus:text-white focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-white/80"
        >
          {t.library.skipToContent}
        </a>
        <WindowTitlebar
          subtitle={selectedGame?.title ?? null}
          updateAvailableVersion={updater.availableUpdate?.version ?? null}
          updateDownloading={
            updater.status === 'downloading' || updater.status === 'ready'
          }
          updateDownloadPercent={updater.downloadProgress.percent}
          onOpenUpdateDialog={() => updater.setDialogOpen(true)}
        />

        <motion.div
          ref={hasCustomTitlebar ? scrollContainerRef : undefined}
          data-replay-scroll-container={hasCustomTitlebar ? 'true' : undefined}
          aria-hidden={profileHubOpen || undefined}
          inert={profileHubOpen ? true : undefined}
          initial={false}
          animate={
            isSwitcherCoveringApp
              ? { opacity: 0.4, scale: 0.986 }
              : { opacity: 1, scale: 1 }
          }
          transition={{ duration: 0.34, ease: [0.23, 1, 0.32, 1] }}
          style={{ transformOrigin: 'center top' }}
          className={
            hasCustomTitlebar
              ? 'flex flex-1 min-h-0 min-w-0 w-full overflow-y-auto items-start [overflow-anchor:none]'
              : 'flex flex-1 min-w-0 w-full [overflow-anchor:none]'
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
            customCollections={customCollections}
            activeCustomCollectionId={activeCustomCollectionId}
            onSelectCustomCollection={handleSelectCustomCollection}
            onCreateCustomCollection={handleCreateCustomCollection}
            onRenameCustomCollection={handleRenameCustomCollection}
            onDeleteCustomCollection={handleDeleteCustomCollection}
            smartLists={mediaSmartLists}
            smartListCounts={smartListCounts}
            activeSmartListId={activeSmartListId}
            onSelectSmartList={handleSelectSmartList}
            onOpenCreateSmartList={() => handleOpenCreateSmartList()}
            onEditSmartList={handleOpenEditSmartList}
            onDeleteSmartList={handleDeleteSmartList}
            activeDragPayload={activeDragPayload}
            onDropOnCollection={(collection, payload) => {
              void handleDropOnCollection(collection, payload);
            }}
            onDropOnCustomCollection={handleDropOnCustomCollection}
            onOpenAiCurator={() => setAiCuratorOpen(true)}
            onOpenKeyboardShortcuts={() => setShortcutsOpen(true)}
            onOpenSettings={() => setSettingsOpen(true)}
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
              onOpenProfile={handleOpenProfile}
              activeProfile={activeProfile}
              onOpenProfileSwitcher={() => {
                setProfileHubMode('switcher');
                setProfileHubOpen(true);
              }}
              onOpenProfilePreferences={() => {
                setProfileHubMode('preferences');
                setProfileHubOpen(true);
              }}
              onOpenOnboarding={() => setOnboardingOpen(true)}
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
              profileOpen={profileOpen}
              onCloseProfile={handleCloseProfile}
              onBackToLibrary={handleBackToLibrary}
              onToggleFavoriteSelected={
                selectedGame
                  ? () => handleToggleFavoriteItem(selectedGame)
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
              unifiedSearchResults={unifiedSearchResults}
              onSelectSearchHit={handleSelectSearchHit}
              onOpenSpotlight={() => setSpotlightOpen(true)}
              onOpenSettings={() => setSettingsOpen(true)}
              collapsedTitle={
                activeSmartList
                  ? activeSmartList.name
                  : activeCustomCollection
                    ? activeCustomCollection.name
                    : collectionLabels[activeCollection]
              }
              collapsedCount={visibleGames.length}
              pgSync={pgSync}
              onSyncPgNow={() => void flushPgQueue()}
              onClearPgQueue={clearPgQueue}
            />

          <main
            id="main-content"
            tabIndex={-1}
            className="flex-1 [overflow-anchor:none] focus:outline-none"
          >
            {(error || authError) && (
              <div
                className={`mx-auto max-w-[1440px] px-4 sm:px-7 lg:px-8 ${
                  selectedGame ? 'pt-16' : 'pt-4'
                }`}
              >
                <div
                  role="alert"
                  className="flex items-center justify-between gap-3 rounded-xl border border-[var(--danger)]/25 bg-[var(--danger)]/10 px-4 py-2.5 text-[13px] text-[var(--danger)]"
                >
                  <span>{error || authError}</span>
                  {authError && (
                    <button
                      type="button"
                      onClick={() => clearAuthError()}
                      aria-label={t.library.closeNotice}
                      className="rounded-md p-1 hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            )}

            <AnimatePresence
              mode="wait"
              onExitComplete={() => setIsDetailExiting(false)}
            >
              {selectedGame ? (
                <GameDetailView
                  key={`detail-${selectedGame.id}`}
                  game={selectedGame}
                  allGames={games}
                  profileId={activeProfile.id}
                  activeProfileWallpaperUrl={activeProfile.wallpaperUrl}
                  driveIndexSnapshot={driveIndexSnapshot}
                  favoriteCharacters={favoriteCharacters}
                  onToggleFavoriteCharacter={handleToggleFavoriteCharacter}
                  onApplyProfileWallpaper={handleApplyProfileWallpaper}
                  onUpdate={updateGame}
                  activeSessionGameId={liveSession?.gameId ?? null}
                  onStartSession={handleStartPlaySession}
                  onEdit={() => handleOpenEditGame(selectedGame)}
                  onRequestDelete={() => setDeleteTarget(selectedGame)}
                />
              ) : profileOpen ? (
                <ContextMenu key={`profile-${activeProfile.id}`}>
                  <ContextMenuTrigger asChild>
                    <div className="min-h-[calc(100dvh-68px)] w-full">
                      <ProfileView
                        onBack={handleCloseProfile}
                        user={user}
                        activeProfile={activeProfile}
                        allItems={games}
                        favoriteCharacters={favoriteCharacters}
                        driveAvailableAnimeCount={driveAvailableIds.size}
                        driveRootFolderName={
                          driveIndexSnapshot?.rootFolderName ?? null
                        }
                        onToggleFavoriteCharacter={handleToggleFavoriteCharacter}
                        theme={theme}
                        onToggleTheme={toggleTheme}
                        onSelectMediaType={handleSelectMediaType}
                        onOpenDriveCollection={() => {
                          setActiveMediaType('anime');
                          setActiveCollection('drive');
                          setProfileOpen(false);
                          setSelectedGameId(null);
                        }}
                        onSelectItem={handleSelectGame}
                        onOpenImportExport={() => setImportExportOpen(true)}
                        onOpenProfileSwitcher={() => {
                          setProfileHubMode('switcher');
                          setProfileHubOpen(true);
                        }}
                        onOpenPreferences={() => {
                          setProfileHubMode('preferences');
                          setProfileHubOpen(true);
                        }}
                        onOpenVisualStudio={(tab = 'wallpaper') => {
                          setVisualStudioTab(tab);
                          setVisualStudioOpen(true);
                        }}
                        initialCharacterId={profileInitialCharacterId}
                        onConsumeInitialCharacter={() =>
                          setProfileInitialCharacterId(null)
                        }
                        completionDates={completionDates}
                        malOAuthStatus={malOAuth.status}
                        malOAuthBusy={quickSyncBusy || malOAuth.connecting}
                        onConnectMalOAuth={() => void handleConnectMalOAuth()}
                        onSyncMalOAuth={() => void handleRunMalOAuthSync()}
                        onOpenRecap={(yr) => {
                          setRecapInitialPeriod(yr ?? new Date().getFullYear());
                          setRecapOpen(true);
                        }}
                      />
                    </div>
                  </ContextMenuTrigger>
                  <ContextMenuContent
                    data-testid="profile-context-menu"
                    aria-label={t.profile.drawerTitle}
                  >
                    <ContextMenuItem
                      data-testid="profile-ctx-wallpaper"
                      onSelect={() => {
                        setVisualStudioTab('wallpaper');
                        setVisualStudioOpen(true);
                      }}
                    >
                      <ImageIcon className="h-3.5 w-3.5 text-[var(--accent)]" />
                      <span>
                        {isPt
                          ? 'Trocar papel de parede…'
                          : 'Change wallpaper…'}
                      </span>
                    </ContextMenuItem>
                    <ContextMenuItem
                      data-testid="profile-ctx-avatar"
                      onSelect={() => {
                        setVisualStudioTab('avatar');
                        setVisualStudioOpen(true);
                      }}
                    >
                      <UserIcon className="h-3.5 w-3.5 text-[var(--accent)]" />
                      <span>
                        {isPt
                          ? 'Trocar foto de perfil…'
                          : 'Change profile photo…'}
                      </span>
                    </ContextMenuItem>
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      onSelect={() => {
                        setProfileHubMode('switcher');
                        setProfileHubOpen(true);
                      }}
                    >
                      <Users className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                      <span>
                        {isPt ? 'Trocar perfil…' : 'Switch profile…'}
                      </span>
                    </ContextMenuItem>
                    <ContextMenuItem
                      onSelect={() => {
                        setProfileHubMode('preferences');
                        setProfileHubOpen(true);
                      }}
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                      <span>{isPt ? 'Preferências…' : 'Preferences…'}</span>
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={() => setImportExportOpen(true)}>
                      <ArrowLeftRight className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                      <span>{t.sidebar.importExport}</span>
                    </ContextMenuItem>
                    <ContextMenuSeparator />
                    <ContextMenuItem onSelect={() => toggleTheme()}>
                      {theme === 'dark' ? (
                        <Sun className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                      ) : (
                        <Moon className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                      )}
                      <span>
                        {theme === 'dark'
                          ? t.sidebar.lightMode
                          : t.sidebar.darkMode}
                      </span>
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={toggleReduceTransparency}>
                      {reduceTransparency ? (
                        <Check className="h-3.5 w-3.5 text-[var(--accent)]" />
                      ) : (
                        <EyeOff className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                      )}
                      <span>
                        {isPt
                          ? 'Reduzir transparência'
                          : 'Reduce transparency'}
                      </span>
                    </ContextMenuItem>
                    <ContextMenuSeparator />
                    <ContextMenuItem onSelect={handleCloseProfile}>
                      <ArrowLeft className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                      <span>
                        {isPt ? 'Voltar para biblioteca' : 'Back to library'}
                      </span>
                      <ContextMenuShortcut>Esc</ContextMenuShortcut>
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>
              ) : null}
            </AnimatePresence>

            <motion.div
              hidden={isLibraryHidden}
              aria-hidden={isLibraryHidden || undefined}
              initial={false}
              animate={{ opacity: isLibraryHidden ? 0 : 1 }}
              transition={{ duration: 0.18, ease: APPLE_EASE }}
            >
                  <ContextMenu>
                    <ContextMenuTrigger asChild>
                      <div className="mx-auto w-full min-h-[calc(100dvh-68px)] max-w-[1440px] px-4 sm:px-7 lg:px-8 pt-1 sm:pt-2 pb-28 lg:pb-16 space-y-5 sm:space-y-7">
                        {/* iOS Large Title + Inset Search Field on Mobile (matches iOS Contacts / App Store) */}
                        <div className="space-y-3 lg:hidden">
                          <div className="flex items-baseline gap-2.5">
                            <h1 className="apple-display truncate text-[28px] font-bold leading-[1.1] tracking-[-0.03em] text-[var(--text-primary)]">
                              {activeSmartList
                                ? activeSmartList.name
                                : activeCustomCollection
                                  ? activeCustomCollection.name
                                  : collectionLabels[activeCollection]}
                            </h1>
                            <span className="text-[15px] font-medium text-[var(--text-tertiary)] tabular-nums shrink-0">
                              {visibleGames.length}
                            </span>
                          </div>

                          <div className="relative md:hidden">
                            <Search
                              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-tertiary)]"
                              strokeWidth={1.9}
                            />
                            <input
                              type="search"
                              value={searchQuery}
                              onChange={(e) => setSearchQuery(e.target.value)}
                              placeholder={
                                isPt
                                  ? isAnimeMedia
                                    ? 'Buscar animes…'
                                    : 'Buscar jogos…'
                                  : isAnimeMedia
                                    ? 'Search anime…'
                                    : 'Search games…'
                              }
                              aria-label={t.toolbar.searchAria}
                              className="h-10 w-full rounded-[12px] bg-black/[0.055] dark:bg-[#2c2c2e] pl-10 pr-10 text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] transition-[background-color,box-shadow] duration-150 focus:bg-[var(--bg-surface)] focus:ring-2 focus:ring-[var(--accent)]/40 focus-visible:outline-none"
                            />
                            {searchQuery && (
                              <button
                                type="button"
                                onClick={() => setSearchQuery('')}
                                aria-label={t.toolbar.clearSearch}
                                className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-[var(--text-tertiary)]/22 text-[var(--text-secondary)] cursor-pointer"
                              >
                                <X className="h-3.5 w-3.5" strokeWidth={2.3} />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Apple Music-Style Content Header + Compact macOS Tahoe Popup Controls */}
                        <div className="space-y-3">
                          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
                            <div className="hidden lg:flex flex-col gap-0.5 min-w-0">
                              <div className="flex items-baseline gap-2.5 shrink-0 max-w-full">
                                <motion.h1
                                  key={`${activeMediaType}-${activeSmartList ? activeSmartList.id : activeCustomCollection ? activeCustomCollection.id : activeCollection}`}
                                  initial={{ opacity: 0.35, y: 3 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  transition={{ duration: 0.14, ease: APPLE_EASE }}
                                  data-testid="library-heading"
                                  className="apple-display truncate whitespace-nowrap text-[32px] font-bold leading-[1.12] tracking-[-0.03em] text-[var(--text-primary)]"
                                >
                                  {activeSmartList
                                    ? activeSmartList.name
                                    : activeCustomCollection
                                      ? activeCustomCollection.name
                                      : collectionLabels[activeCollection]}
                                </motion.h1>
                                <span
                                  data-testid="library-heading-count"
                                  className="text-[15px] font-medium text-[var(--text-tertiary)] tabular-nums shrink-0"
                                >
                                  {visibleGames.length}
                                </span>
                              </div>
                              {activeSmartList && (
                                <p
                                  data-testid="smart-list-rule-caption"
                                  className="text-[12.5px] text-[var(--text-secondary)] truncate"
                                >
                                  {describeSmartListRules(
                                    activeSmartList.rules,
                                    locale,
                                    {
                                      playing: (isAnimeMedia ? t.animeStatuses : t.statuses).playing.label,
                                      completed: (isAnimeMedia ? t.animeStatuses : t.statuses).completed.label,
                                      wishlist: (isAnimeMedia ? t.animeStatuses : t.statuses).wishlist.label,
                                      paused: (isAnimeMedia ? t.animeStatuses : t.statuses).paused.label,
                                      dropped: (isAnimeMedia ? t.animeStatuses : t.statuses).dropped.label,
                                    }
                                  )}
                                </p>
                              )}
                            </div>

                            <div className="flex flex-wrap lg:flex-nowrap items-center gap-1.5 sm:gap-2 sm:justify-end">
                              {/* Edit Rules action for custom Smart Lists */}
                              {activeSmartList && !activeSmartList.isBuiltIn && (
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  data-testid="smart-list-edit-rules-button"
                                  onClick={() => handleOpenEditSmartList(activeSmartList)}
                                  className="h-8 sm:h-8.5 shrink-0 rounded-full px-3 text-[12px] sm:text-[12.5px] whitespace-nowrap"
                                >
                                  <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" strokeWidth={2} />
                                  <span>
                                    {isPt ? 'Editar regras' : 'Edit Rules'}
                                  </span>
                                </Button>
                              )}

                              {/* Apple Music-style Library Picker for active Custom List */}
                              {activeCustomCollection && (
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  data-testid="custom-list-add-from-library-button"
                                  onClick={() =>
                                    setPickerCollectionId(activeCustomCollection.id)
                                  }
                                  className="h-8 sm:h-8.5 shrink-0 rounded-full px-3 text-[12px] sm:text-[12.5px] whitespace-nowrap"
                                >
                                  <ListPlus className="h-3.5 w-3.5 text-[var(--accent)]" strokeWidth={2} />
                                  <span>{t.customLists.addTitlesButton}</span>
                                </Button>
                              )}

                              {/* Quick Non-Destructive Sync (AniList / MAL) for Anime */}
                              {isAnimeMedia && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  data-testid="quick-sync-trigger"
                                  onClick={() => {
                                    setQuickSyncError(null);
                                    malOAuth.clearError();
                                    setQuickSyncOpen(true);
                                  }}
                                  className="h-8 sm:h-8.5 shrink-0 rounded-full px-2.5 sm:px-3 text-[12px] sm:text-[12.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap"
                                >
                                  <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.9} />
                                  <span>{t.quickSync.buttonLabel}</span>
                                </Button>
                              )}

                              {/* Finder / Apple Photos Select Mode toggle */}
                              {visibleGames.length > 0 && viewMode === 'grid' && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  data-testid="library-select-mode-button"
                                  aria-label={
                                    selectionMode
                                      ? t.batch.done
                                      : t.batch.selectButton
                                  }
                                  title={
                                    selectionMode
                                      ? t.batch.done
                                      : t.batch.selectButton
                                  }
                                  onClick={() => {
                                    if (selectionMode) {
                                      handleClearBatchSelection();
                                    } else {
                                      setSelectionMode(true);
                                    }
                                  }}
                                  className={
                                    selectionMode
                                      ? 'h-8 sm:h-8.5 shrink-0 rounded-full px-2.5 sm:px-3 text-[12px] sm:text-[12.5px] font-semibold text-[var(--accent)] hover:bg-[var(--bg-subtle)] whitespace-nowrap'
                                      : 'h-8 w-8 sm:h-8.5 sm:w-auto shrink-0 rounded-full px-0 sm:px-2.5 text-[12px] sm:text-[12.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap'
                                  }
                                >
                                  {!selectionMode && (
                                    <CheckSquare className="h-3.5 w-3.5" strokeWidth={1.9} />
                                  )}
                                  <span className={selectionMode ? 'inline' : 'hidden sm:inline'}>
                                    {selectionMode
                                      ? t.batch.done
                                      : t.batch.selectButton}
                                  </span>
                                </Button>
                              )}

                              <div className="shrink-0 sm:min-w-[118px] sm:max-w-[144px]">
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
                                        ? 'h-8 sm:h-8.5 px-2.5 sm:px-3 text-[12px] sm:text-[12.5px] border-[var(--accent)]/40 bg-[var(--bg-active)] text-[var(--accent)]'
                                        : 'h-8 sm:h-8.5 px-2.5 sm:px-3 text-[12px] sm:text-[12.5px]'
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

                              <div className="shrink-0 sm:min-w-[108px] sm:max-w-[136px]">
                                <Select
                                  value={genreFilter}
                                  onValueChange={setGenreFilter}
                                >
                                  <SelectTrigger
                                    aria-label={t.library.filterGenre}
                                    className={
                                      genreFilter !== 'all'
                                        ? 'h-8 sm:h-8.5 px-2.5 sm:px-3 text-[12px] sm:text-[12.5px] border-[var(--accent)]/40 bg-[var(--bg-active)] text-[var(--accent)]'
                                        : 'h-8 sm:h-8.5 px-2.5 sm:px-3 text-[12px] sm:text-[12.5px]'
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

                              <div className="shrink-0 sm:min-w-[144px] sm:max-w-[168px]">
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
                                    className="h-8 sm:h-8.5 px-2.5 sm:px-3 text-[12px] sm:text-[12.5px]"
                                  >
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="updated">
                                      {sortLabels.updated}
                                    </SelectItem>
                                    {isAnimeMedia && (
                                      <SelectItem value="mal_score">
                                        {sortLabels.mal_score}
                                      </SelectItem>
                                    )}
                                    <SelectItem value="rating">
                                      {sortLabels.rating}
                                    </SelectItem>
                                    <SelectItem value="title">
                                      {sortLabels.title}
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
                          </div>

                          {/* Clean Active Filters Summary Strip + 1-Click Clear */}
                          <AnimatePresence initial={false}>
                            {(platformFilter !== 'all' ||
                              genreFilter !== 'all' ||
                              searchQuery.trim().length > 0 ||
                              Boolean(activeCustomCollection)) && (
                              <motion.div
                                key="active-filters-strip"
                                data-testid="active-filters-strip"
                                initial={{ opacity: 0, y: -4 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -4 }}
                                transition={{ duration: 0.14, ease: APPLE_EASE }}
                                className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[12.5px]"
                              >
                                {activeCustomCollection && (
                                  <button
                                    type="button"
                                    onClick={() => setActiveCustomCollectionId(null)}
                                    aria-label={format(t.activeFilters.removeFilter, {
                                      label: activeCustomCollection.name,
                                    })}
                                    className="inline-flex h-7 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/80 px-3 text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
                                  >
                                    <span className="text-[var(--text-tertiary)]">
                                      {t.activeFilters.listLabel}:
                                    </span>
                                    <span className="font-medium">
                                      {activeCustomCollection.name}
                                    </span>
                                    <X className="h-3 w-3 text-[var(--text-tertiary)]" />
                                  </button>
                                )}
                                {platformFilter !== 'all' && (
                                  <button
                                    type="button"
                                    onClick={() => setPlatformFilter('all')}
                                    aria-label={format(t.activeFilters.removeFilter, {
                                      label: platformFilter,
                                    })}
                                    className="inline-flex h-7 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/80 px-3 text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
                                  >
                                    <span className="font-medium">{platformFilter}</span>
                                    <X className="h-3 w-3 text-[var(--text-tertiary)]" />
                                  </button>
                                )}
                                {genreFilter !== 'all' && (
                                  <button
                                    type="button"
                                    onClick={() => setGenreFilter('all')}
                                    aria-label={format(t.activeFilters.removeFilter, {
                                      label: translateGenre(genreFilter),
                                    })}
                                    className="inline-flex h-7 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/80 px-3 text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
                                  >
                                    <span className="font-medium">
                                      {translateGenre(genreFilter)}
                                    </span>
                                    <X className="h-3 w-3 text-[var(--text-tertiary)]" />
                                  </button>
                                )}
                                {searchQuery.trim().length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => setSearchQuery('')}
                                    aria-label={format(t.activeFilters.removeFilter, {
                                      label: searchQuery.trim(),
                                    })}
                                    className="inline-flex h-7 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/80 px-3 text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
                                  >
                                    <span className="text-[var(--text-tertiary)]">
                                      {t.activeFilters.searchLabel}:
                                    </span>
                                    <span className="font-medium max-w-[160px] truncate">
                                      “{searchQuery.trim()}”
                                    </span>
                                    <X className="h-3 w-3 text-[var(--text-tertiary)]" />
                                  </button>
                                )}

                                {!activeSmartList &&
                                  !activeCustomCollection &&
                                  (platformFilter !== 'all' ||
                                    genreFilter !== 'all') && (
                                    <button
                                      type="button"
                                      data-testid="save-filters-smart-list-button"
                                      onClick={handleOpenSaveCurrentFiltersAsSmartList}
                                      className="inline-flex h-7 items-center gap-1.5 rounded-full border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-3 text-[12px] font-medium text-[var(--accent)] hover:bg-[var(--accent)]/16 transition-colors cursor-pointer"
                                    >
                                      <Sparkles className="h-3 w-3" strokeWidth={2} />
                                      <span>
                                        {isPt
                                          ? 'Salvar Lista Inteligente'
                                          : 'Save Smart List'}
                                      </span>
                                    </button>
                                  )}

                                <button
                                  type="button"
                                  data-testid="active-filters-clear-all"
                                  onClick={handleClearFilters}
                                  className="inline-flex h-7 items-center gap-1 px-2 text-[12.5px] font-medium text-[var(--accent)] hover:opacity-80 transition-opacity cursor-pointer"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  <span>{t.activeFilters.clearAll}</span>
                                </button>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>

                  {/* Google Drive Streaming Summary Bar when filtering by "No Drive" */}
                  {activeMediaType === 'anime' &&
                    activeCollection === 'drive' &&
                    !loading && (
                      <section
                        data-testid="drive-streaming-banner"
                        className="flex flex-col gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/65 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-surface)] text-[var(--accent)] ring-1 ring-inset ring-[var(--border-hairline)]">
                            <HardDrive className="h-4 w-4" strokeWidth={1.9} />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-[13.5px] font-semibold text-[var(--text-primary)]">
                              {driveIndexSnapshot
                                ? `${driveIndexSnapshot.rootFolderName} · ${driveIndexSnapshot.folders.length} ${
                                    isPt
                                      ? driveIndexSnapshot.folders.length === 1
                                        ? 'pasta indexada'
                                        : 'pastas indexadas'
                                      : driveIndexSnapshot.folders.length === 1
                                        ? 'indexed folder'
                                        : 'indexed folders'
                                  }`
                                : isPt
                                  ? 'Google Drive ainda não indexado'
                                  : 'Google Drive not indexed yet'}
                            </p>
                            <p className="text-[12px] text-[var(--text-secondary)] tabular-nums">
                              {driveAvailableIds.size > 0
                                ? isPt
                                  ? `${driveAvailableIds.size} ${driveAvailableIds.size === 1 ? 'anime detectado' : 'animes detectados'} para streaming direto`
                                  : `${driveAvailableIds.size} ${driveAvailableIds.size === 1 ? 'anime detected' : 'anime detected'} for direct streaming`
                                : isPt
                                  ? 'Selecione sua pasta raiz de animes (ex.: Animes/) nas preferências para detecção automática.'
                                  : 'Select your root anime folder (e.g. Animes/) in Preferences for automatic matching.'}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {driveUnlinkedAutoMatchCount > 0 && (
                            <Button
                              type="button"
                              variant="primary"
                              size="sm"
                              data-testid="drive-autolink-all-button"
                              onClick={handleAutoLinkAllDriveMatches}
                              className="h-8.5 rounded-full px-3.5 text-[12.5px]"
                            >
                              <Link2 className="h-3.5 w-3.5" />
                              <span>
                                {isPt
                                  ? `Vincular todos (${driveUnlinkedAutoMatchCount})`
                                  : `Auto-link all (${driveUnlinkedAutoMatchCount})`}
                              </span>
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setProfileHubMode('preferences');
                              setProfileHubOpen(true);
                            }}
                            className="h-8.5 rounded-full px-3.5 text-[12.5px]"
                          >
                            <Cloud className="h-3.5 w-3.5 text-[var(--accent)]" />
                            <span>
                              {isPt ? 'Gerenciar Drive' : 'Manage Drive'}
                            </span>
                          </Button>
                        </div>
                      </section>
                    )}

                  {/* Apple TV+ "Up Next" Widescreen Continue Watching Shelf */}
                  {activeMediaType === 'anime' &&
                    activeCollection === 'all' &&
                    !activeCustomCollectionId &&
                    !activeSmartListId &&
                    !hasActiveFilters &&
                    !loading &&
                    uiPrefs.showContinueShelf &&
                    continueWatchingAnime.length > 0 && (
                      <section
                        aria-label={
                          isPt ? 'Continuar assistindo' : 'Continue Watching'
                        }
                        data-testid="continue-watching-shelf"
                        className="mb-8 space-y-3.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-baseline gap-2">
                            <h2 className="apple-display text-[17px] font-semibold tracking-[-0.018em] text-[var(--text-primary)]">
                              {isPt ? 'Continuar assistindo' : 'Continue Watching'}
                            </h2>
                            <span className="text-[12.5px] font-normal text-[var(--text-tertiary)] tabular-nums">
                              {continueWatchingAnime.length}
                            </span>
                            {driveIndexSnapshot && (
                              <span className="hidden sm:inline text-[12px] text-[var(--text-tertiary)]">
                                · Drive · {driveIndexSnapshot.rootFolderName}
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            data-testid="continue-shelf-hide-button"
                            onClick={() =>
                              handleUpdateUiPrefs({ showContinueShelf: false })
                            }
                            className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                          >
                            <EyeOff className="h-3 w-3" strokeWidth={1.9} />
                            <span>
                              {isPt ? 'Ocultar' : locale === 'ja' ? '非表示' : 'Hide'}
                            </span>
                          </button>
                        </div>
                        <div className="flex items-start gap-4 overflow-x-auto no-scrollbar pb-1.5 -mx-1 px-1 snap-x snap-mandatory">
                          {continueWatchingAnime.map((anime) => {
                            const malId = extractMalIdFromExternalId(
                              anime.externalId
                            );
                            const mediaKey = buildMediaWallpaperKey({
                              id: anime.id,
                              externalId: anime.externalId,
                            });
                            const widescreenArt =
                              getSelectedMediaWallpaperUrl(mediaKey) ||
                              (malId ? animeBannerMap[malId] : undefined) ||
                              (malId
                                ? getCachedAnimeDetails(malId)?.bannerUrl
                                : undefined) ||
                              null;

                            const driveEntry =
                              driveMatchesByItemId.get(anime.id) ?? null;
                            const airingInfo = malId
                              ? animeAiringMap[malId] ??
                                getCachedAnimeDetails(malId)?.nextAiringEpisode ??
                                null
                              : null;
                            const nextAiringLabel = airingInfo
                              ? formatNextAiringCountdown(
                                  airingInfo.airingAt,
                                  airingInfo.episode,
                                  locale
                                )
                              : null;

                            return (
                              <ContinueWatchingCard
                                key={anime.id}
                                anime={anime}
                                widescreenArt={widescreenArt}
                                nextAiringLabel={nextAiringLabel}
                                isPt={isPt}
                                driveLinked={Boolean(driveEntry)}
                                onSelect={handleSelectGame}
                                onSetEpisodeProgress={handleSetEpisodeProgress}
                                onWatchDrive={
                                  driveEntry
                                    ? (item) => handleManageDriveFolder(item, 'watch')
                                    : undefined
                                }
                              />
                            );
                          })}
                        </div>
                      </section>
                    )}

                  {/* Apple-style "Continue Playing" Editorial Shelf for Games */}
                  {activeMediaType === 'game' &&
                    activeCollection === 'all' &&
                    !activeCustomCollectionId &&
                    !activeSmartListId &&
                    !hasActiveFilters &&
                    !loading &&
                    uiPrefs.showContinueShelf &&
                    continuePlayingGames.length > 0 && (
                      <ContinueShelf
                        items={continuePlayingGames}
                        mediaType="game"
                        activeSessionGameId={liveSession?.gameId ?? null}
                        onOpenDetail={handleSelectGame}
                        onQuickLook={
                          uiPrefs.enableQuickLook
                            ? (item) => setQuickLookItemId(item.id)
                            : undefined
                        }
                        onStartSession={handleStartPlaySession}
                        onQuickProgress={handleQuickProgressItem}
                        onHideShelf={() =>
                          handleUpdateUiPrefs({ showContinueShelf: false })
                        }
                      />
                    )}

                  {/* Library Grid / Loading / Empty State */}
                  {loading ? (
                    <div
                      aria-label={t.library.loadingAria}
                      className={getLibraryGridClass(
                        uiPrefs.gridDensity,
                        sidebarCollapsed
                      )}
                    >
                      {Array.from({ length: 10 }).map((_, idx) => (
                        <div key={idx} className="space-y-2.5">
                          <div className="replay-skeleton-shimmer aspect-[2/3] w-full rounded-[16px]" />
                          <div className="space-y-1.5 px-0.5">
                            <div className="replay-skeleton-shimmer h-3.5 w-3/4 rounded-full" />
                            <div className="replay-skeleton-shimmer h-3 w-1/2 rounded-full" />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : visibleGames.length === 0 ? (
                    <motion.div
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.22, ease: APPLE_EASE }}
                      data-testid="library-empty-state"
                      className="mx-auto flex max-w-md flex-col items-center justify-center px-6 py-24 text-center"
                    >
                      {activeMediaType === 'anime' &&
                      activeCollection === 'drive' ? (
                        <>
                          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--bg-surface)] text-[var(--accent)] ring-1 ring-inset ring-[var(--border-hairline)]">
                            <Cloud className="h-5 w-5" strokeWidth={1.85} />
                          </div>
                          <h2 className="apple-display text-[19px] font-semibold text-[var(--text-primary)]">
                            {isPt
                              ? 'Nenhum anime encontrado no Drive'
                              : 'No anime matched in Drive'}
                          </h2>
                          <p className="mt-1.5 max-w-md text-[14px] text-[var(--text-secondary)]">
                            {driveIndexSnapshot
                              ? isPt
                                ? 'Nenhuma pasta de sua raiz indexada corresponde aos filtros atuais. Reindexe sua pasta Animes/ ou limpe os filtros.'
                                : 'No folder in your indexed root matches the active filters. Re-index your Animes/ folder or clear filters.'
                              : isPt
                                ? 'Indexe sua pasta raiz Animes/ do Google Drive para detectar automaticamente quais animes estão prontos para streaming.'
                                : 'Index your Google Drive Animes/ root folder to automatically detect which anime are ready to stream.'}
                          </p>
                          <div className="mt-5 flex items-center gap-2.5">
                            <Button
                              type="button"
                              variant="primary"
                              onClick={() => {
                                setProfileHubMode('preferences');
                                setProfileHubOpen(true);
                              }}
                            >
                              {isPt
                                ? 'Configurar pasta do Drive'
                                : 'Configure Drive Folder'}
                            </Button>
                            {hasActiveFilters && (
                              <Button
                                type="button"
                                variant="secondary"
                                onClick={handleClearFilters}
                              >
                                {t.library.contextClearFilters}
                              </Button>
                            )}
                          </div>
                        </>
                      ) : activeCustomCollection ? (
                        <>
                          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--bg-surface)] text-[var(--text-secondary)] ring-1 ring-inset ring-[var(--border-hairline)]">
                            <ListPlus className="h-5 w-5" strokeWidth={1.85} />
                          </div>
                          <h2 className="apple-display text-[19px] font-semibold text-[var(--text-primary)]">
                            {t.customLists.listEmptyTitle}
                          </h2>
                          <p className="mt-1.5 max-w-sm text-[14px] text-[var(--text-secondary)]">
                            {t.customLists.listEmptyDescription}
                          </p>
                          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                            <Button
                              type="button"
                              variant="primary"
                              data-testid="custom-list-empty-pick-button"
                              onClick={() =>
                                setPickerCollectionId(activeCustomCollection.id)
                              }
                            >
                              <ListPlus className="h-4 w-4" strokeWidth={2} />
                              <span>{t.customLists.addTitlesButton}</span>
                            </Button>
                            {(searchQuery.trim() !== '' ||
                              platformFilter !== 'all' ||
                              genreFilter !== 'all') && (
                              <Button
                                type="button"
                                variant="secondary"
                                onClick={() => {
                                  setSearchQuery('');
                                  setPlatformFilter('all');
                                  setGenreFilter('all');
                                }}
                              >
                                {t.library.contextClearFilters}
                              </Button>
                            )}
                          </div>
                        </>
                      ) : (
                        <>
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
                        </>
                      )}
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
                        className="space-y-1"
                      >
                        <div className="hidden sm:grid sm:grid-cols-[minmax(0,1.7fr)_148px_108px_138px_70px_96px] items-center gap-4 border-b border-[var(--border-hairline)] px-3 pb-2.5 mb-1 text-[11.5px] font-medium text-[var(--text-tertiary)]">
                          <span>{t.library.tableTitle}</span>
                          <span>
                            {isAnimeMedia
                              ? isPt
                                ? 'Gênero'
                                : 'Genre'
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
                        <div>
                        {pagedGames.map((game) => {
                          const itemMalId = extractMalIdFromExternalId(game.externalId);
                          const driveEntry = driveMatchesByItemId.get(game.id) ?? null;
                          return (
                            <GameListRow
                              key={game.id}
                              game={game}
                              malScore={itemMalId ? malScoresMap[itemMalId] ?? null : null}
                              highlightMalScore={sortBy === 'mal_score'}
                              driveMatch={
                                driveEntry
                                  ? {
                                      folderName: driveEntry.folderName,
                                      isExplicitlyLinked: driveEntry.isExplicitlyLinked,
                                    }
                                  : null
                              }
                              showDriveFolderCaption={activeCollection === 'drive'}
                              onSelect={handleSelectGame}
                              onToggleFavorite={handleToggleFavoriteItem}
                              onEdit={handleOpenEditGame}
                              onUpdate={updateGame}
                              onQuickProgress={handleQuickProgressItem}
                              onSetEpisodeProgress={handleSetEpisodeProgress}
                              onStartSession={
                                !isAnimeMedia ? handleStartPlaySession : undefined
                              }
                              onQuickLook={
                                uiPrefs.enableQuickLook
                                  ? (item) => setQuickLookItemId(item.id)
                                  : undefined
                              }
                              onRequestDelete={handleRequestDeleteItem}
                              onFilterPlatform={handleFilterPlatform}
                              onFilterGenre={handleFilterGenre}
                              onManageDriveFolder={
                                isAnimeMedia ? handleManageDriveFolder : undefined
                              }
                              onUnlinkDriveFolder={
                                isAnimeMedia ? handleUnlinkDriveFolder : undefined
                              }
                              onDragStartItem={handleDragStartLibraryItem}
                              onDragEndItem={() => setActiveDragPayload(null)}
                            />
                          );
                        })}
                        </div>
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
                        className={getLibraryGridClass(
                          uiPrefs.gridDensity,
                          sidebarCollapsed
                        )}
                      >
                        {pagedGames.map((game) => {
                          const itemMalId = extractMalIdFromExternalId(game.externalId);
                          const driveEntry = driveMatchesByItemId.get(game.id) ?? null;
                          return (
                            <GameCard
                              key={game.id}
                              game={game}
                              malScore={itemMalId ? malScoresMap[itemMalId] ?? null : null}
                              highlightMalScore={
                                sortBy === 'mal_score' || sortBy === 'rating'
                              }
                              driveMatch={
                                driveEntry
                                  ? {
                                      folderName: driveEntry.folderName,
                                      isExplicitlyLinked: driveEntry.isExplicitlyLinked,
                                    }
                                  : null
                              }
                              showDriveFolderCaption={activeCollection === 'drive'}
                              onSelect={handleSelectGame}
                              onToggleFavorite={handleToggleFavoriteItem}
                              onEdit={handleOpenEditGame}
                              onUpdate={updateGame}
                              onQuickProgress={handleQuickProgressItem}
                              onSetEpisodeProgress={handleSetEpisodeProgress}
                              onStartSession={
                                !isAnimeMedia ? handleStartPlaySession : undefined
                              }
                              onQuickLook={
                                uiPrefs.enableQuickLook
                                  ? (item) => setQuickLookItemId(item.id)
                                  : undefined
                              }
                              onRequestDelete={handleRequestDeleteItem}
                              onFilterPlatform={handleFilterPlatform}
                              onFilterGenre={handleFilterGenre}
                              onManageDriveFolder={
                                isAnimeMedia ? handleManageDriveFolder : undefined
                              }
                              onUnlinkDriveFolder={
                                isAnimeMedia ? handleUnlinkDriveFolder : undefined
                              }
                              selectionMode={selectionMode}
                              isSelected={selectedIds.has(game.id)}
                              onToggleSelect={handleToggleSelectItem}
                              customCollections={mediaCustomCollections}
                              onToggleCustomCollection={handleToggleItemInCustomCollection}
                              onDragStartItem={handleDragStartLibraryItem}
                              onDragEndItem={() => setActiveDragPayload(null)}
                            />
                          );
                        })}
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
                            {isAnimeMedia && (
                              <ContextMenuRadioItem value="mal_score">
                                {sortLabels.mal_score}
                              </ContextMenuRadioItem>
                            )}
                            <ContextMenuRadioItem value="rating">
                              {sortLabels.rating}
                            </ContextMenuRadioItem>
                            <ContextMenuRadioItem value="title">
                              {sortLabels.title}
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
                        <ContextMenuShortcut>{sidebarShortcut}</ContextMenuShortcut>
                      </ContextMenuItem>
                    </ContextMenuContent>
                  </ContextMenu>
            </motion.div>
          </main>
          </div>
        </motion.div>

        <MobileTabBar
          activeMediaType={activeMediaType}
          activeCollection={activeCollection}
          onSelectCollection={handleSelectCollection}
        />

        <TvRemoteHintBar
          visible={tvModeActive && selectedIds.size === 0 && !aiCuratorOpen}
          gamepadConnected={gamepadConnected}
          canExitManualMode={activeProfile.tvNavigationEnabled && !autoDetectedTv}
          onExitManualMode={() =>
            handleUpdateProfile(activeProfile.id, { tvNavigationEnabled: false })
          }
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
          onMalFavoritesImported={async (favorites, username) => {
            await handleApplyMalFavorites(favorites, username);
          }}
          onExportJson={exportLibraryJson}
          onExportCsv={exportLibraryCsv}
        />

        <ProfileSwitcherModal
          open={profileHubOpen}
          initialMode={profileHubMode}
          isStartupLaunch={isStartupProfileGate}
          onClose={() => {
            setProfileHubOpen(false);
            setIsStartupProfileGate(false);
          }}
          profiles={profiles}
          activeProfile={activeProfile}
          allItems={games}
          favoriteCharacters={favoriteCharacters}
          googlePhotoUrl={user?.photoURL ?? null}
          driveIndexSnapshot={driveIndexSnapshot}
          theme={theme}
          onToggleTheme={toggleTheme}
          reduceTransparency={reduceTransparency}
          onToggleReduceTransparency={toggleReduceTransparency}
          onSelectProfile={handleSelectProfile}
          onCreateProfile={handleCreateProfile}
          onUpdateProfile={handleUpdateProfile}
          onDeleteProfile={handleDeleteProfile}
          onSaveDriveIndex={handleSaveDriveIndex}
          onOpenOnboarding={() => setOnboardingOpen(true)}
          onApplyMalFavorites={handleApplyMalFavorites}
        />

        <OnboardingWizard
          open={onboardingOpen}
          activeProfile={activeProfile}
          initialPlayerPrefs={loadPlayerPreferences(undefined, activeProfile.id)}
          initialMediaHome={onboardingState.preferredMediaHome}
          initialTasteProfile={onboardingState.tasteProfile}
          theme={theme}
          onSelectTheme={setTheme}
          reduceTransparency={reduceTransparency}
          onToggleReduceTransparency={toggleReduceTransparency}
          onUpdateProfile={handleUpdateProfile}
          onComplete={(draft: OnboardingDraft, options?: { openImport?: boolean }) => {
            savePlayerPreferences(
              buildPlayerPrefsPatchFromOnboarding(draft),
              undefined,
              activeProfile.id
            );
            const saved = markOnboardingCompleted(
              {
                preferredMediaHome: draft.preferredMediaHome,
                tasteProfile: draft.tasteProfile,
              },
              undefined,
              activeProfile.id
            );
            setOnboardingState(saved);
            setActiveMediaType((prev) =>
              resolvePreferredMediaType(draft.preferredMediaHome, prev)
            );
            setOnboardingOpen(false);
            if (options?.openImport) {
              setImportExportOpen(true);
            } else {
              showToast(
                locale === 'pt-BR'
                  ? 'Preferências iniciais salvas'
                  : locale === 'ja'
                    ? '初期設定を保存しました'
                    : 'Welcome preferences saved'
              );
            }
          }}
          onSkip={() => {
            const saved = markOnboardingCompleted(
              {
                preferredMediaHome: onboardingState.preferredMediaHome,
                tasteProfile: onboardingState.tasteProfile,
              },
              undefined,
              activeProfile.id
            );
            setOnboardingState(saved);
            setOnboardingOpen(false);
          }}
        />

        <ProfileVisualStudioDialog
          open={visualStudioOpen}
          initialTab={visualStudioTab}
          onOpenChange={setVisualStudioOpen}
          activeProfile={activeProfile}
          allItems={games}
          favoriteCharacters={favoriteCharacters}
          googlePhotoUrl={user?.photoURL ?? null}
          onUpdateProfile={handleUpdateProfile}
        />

        {quickDriveTarget && (
          <AnimeWatchDriveModal
            open={Boolean(quickDriveTarget)}
            onOpenChange={(open) => {
              if (!open) setQuickDriveTarget(null);
            }}
            animeKey={(() => {
              const mid = extractMalIdFromExternalId(
                quickDriveTarget.game.externalId
              );
              return mid ? `mal-${mid}` : `item-${quickDriveTarget.game.id}`;
            })()}
            animeTitle={quickDriveTarget.game.title}
            coverUrl={quickDriveTarget.game.coverUrl}
            backdropUrl={(() => {
              const mid = extractMalIdFromExternalId(
                quickDriveTarget.game.externalId
              );
              return (
                (mid ? animeBannerMap[mid] : null) ??
                quickDriveTarget.game.coverUrl ??
                null
              );
            })()}
            summary={quickDriveTarget.game.notes || null}
            releaseYear={quickDriveTarget.game.releaseYear}
            rating={quickDriveTarget.game.rating}
            studio={quickDriveTarget.game.developer}
            genre={quickDriveTarget.game.genre}
            episodesWatched={quickDriveTarget.game.episodesWatched ?? 0}
            totalEpisodes={quickDriveTarget.game.totalEpisodes ?? null}
            linkedSource={(() => {
              const mid = extractMalIdFromExternalId(
                quickDriveTarget.game.externalId
              );
              const key = mid
                ? `mal-${mid}`
                : `item-${quickDriveTarget.game.id}`;
              return loadLinkedDriveSource(key);
            })()}
            onLinkedSourceChange={(source: LinkedDriveSource | null) => {
              setDriveLinkVersion((v) => v + 1);
              if (source) {
                showToast(
                  isPt
                    ? `Pasta "${source.name}" vinculada a ${quickDriveTarget.game.title}.`
                    : `Linked "${source.name}" to ${quickDriveTarget.game.title}.`
                );
              }
            }}
            onMarkEpisodeWatched={(nextEp) => {
              void updateGame(quickDriveTarget.game.id, {
                episodesWatched: nextEp,
              });
            }}
            profileId={activeProfile.id}
            driveIndexSnapshot={driveIndexSnapshot}
            initialBrowse={quickDriveTarget.mode === 'browse'}
          />
        )}

        {/* Global macOS Spotlight Command Palette (⌘K) */}
        <SpotlightPalette
          open={spotlightOpen}
          onOpenChange={setSpotlightOpen}
          allItems={games}
          activeMediaType={activeMediaType}
          favoriteCharacters={favoriteCharacters}
          driveIndexSnapshot={driveIndexSnapshot}
          driveMatchesByItemId={driveMatchesByItemId}
          theme={theme}
          onSelectHit={handleSelectSearchHit}
          onAddOnlineAnime={handleAddOnlineAnimeFromSpotlight}
          onAddOnlineGame={handleAddOnlineGameFromSpotlight}
          onOpenSmartRecommendation={handleOpenSmartRecommendation}
          onOpenProfile={handleOpenProfile}
          onOpenVisualStudio={() => {
            setVisualStudioTab('wallpaper');
            setVisualStudioOpen(true);
          }}
          onOpenPreferences={() => {
            setProfileHubMode('preferences');
            setProfileHubOpen(true);
          }}
          onOpenProfileSwitcher={() => {
            setProfileHubMode('switcher');
            setProfileHubOpen(true);
          }}
          onOpenNewItem={(mediaType) => {
            setActiveMediaType(mediaType);
            handleOpenNewGameWithPreset({ mediaType });
          }}
          onOpenImportExport={() => setImportExportOpen(true)}
          onOpenKeyboardShortcuts={() => setShortcutsOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenRecap={() => {
            setRecapInitialPeriod(new Date().getFullYear());
            setRecapOpen(true);
          }}
          onToggleTheme={() => toggleTheme()}
          onJumpToCollection={(mediaType, collection) => {
            setActiveMediaType(mediaType);
            setActiveCollection(collection);
            setSelectedGameId(null);
            setProfileOpen(false);
          }}
        />

        {/* Editorial REPLAY Recap Studio & HD PNG Exporter */}
        <ReplayRecapDialog
          open={recapOpen}
          onOpenChange={setRecapOpen}
          allItems={games}
          completionDates={completionDates}
          profileName={
            activeProfile.name ||
            user?.displayName ||
            user?.email?.split('@')[0] ||
            t.profile.localCollector
          }
          appTheme={theme}
          initialPeriod={recapInitialPeriod}
        />

        {/* macOS Desktop Keyboard Shortcuts Reference Sheet (?) */}
        <KeyboardShortcutsDialog
          open={shortcutsOpen}
          onOpenChange={setShortcutsOpen}
        />

        {/* macOS System Settings Window (⌘,) */}
        <SystemSettingsDialog
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          activeProfile={activeProfile}
          theme={theme}
          onSetTheme={handleSetThemeMode}
          reduceTransparency={reduceTransparency}
          onToggleReduceTransparency={toggleReduceTransparency}
          uiPrefs={uiPrefs}
          onUpdateUiPrefs={handleUpdateUiPrefs}
          user={user}
          authLoading={authLoading}
          onSignIn={signInWithGoogle}
          onSignOut={signOut}
          pgSync={pgSync}
          onSyncPgNow={() => void flushPgQueue()}
          onOpenProfileSwitcher={() => {
            setProfileHubMode('switcher');
            setProfileHubOpen(true);
          }}
          onOpenProfilePreferences={() => {
            setProfileHubMode('preferences');
            setProfileHubOpen(true);
          }}
          onOpenImportExport={() => setImportExportOpen(true)}
          onOpenOnboarding={() => setOnboardingOpen(true)}
          onOpenKeyboardShortcuts={() => setShortcutsOpen(true)}
        />

        {/* Finder-style Quick Look Floating Inspector (Space) */}
        <QuickLookDialog
          item={quickLookItem}
          items={visibleGames}
          activeSessionGameId={liveSession?.gameId ?? null}
          onClose={() => setQuickLookItemId(null)}
          onSelectItem={(next) => setQuickLookItemId(next.id)}
          onOpenDetail={(target) => {
            setQuickLookItemId(null);
            handleSelectGame(target);
          }}
          onToggleFavorite={handleToggleFavoriteItem}
          onUpdate={updateGame}
          onQuickProgress={handleQuickProgressItem}
          onStartSession={
            !isAnimeMedia ? handleStartPlaySession : undefined
          }
        />

        {/* macOS Finder / Apple Music Smart List Builder Dialog */}
        <SmartListDialog
          open={smartListDialogOpen}
          onOpenChange={(open) => {
            setSmartListDialogOpen(open);
            if (!open) {
              setEditingSmartList(null);
              setSmartListDraft(null);
            }
          }}
          mediaType={activeMediaType}
          items={mediaScopedItems}
          availablePlatforms={platforms}
          availableGenres={genres}
          editingList={editingSmartList}
          initialDraft={smartListDraft}
          onSave={handleSaveSmartList}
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

        {/* Quick Sync (MyAnimeList OAuth + Public AniList/MAL Sync) Dialog */}
        <Dialog
          open={quickSyncOpen}
          onOpenChange={(open) => {
            if (!quickSyncBusy) setQuickSyncOpen(open);
          }}
        >
          <DialogContent className="max-w-[448px]">
            <DialogHeader>
              <DialogTitle>{t.quickSync.title}</DialogTitle>
              <DialogDescription>{t.quickSync.subtitle}</DialogDescription>
            </DialogHeader>

            <div className="mt-4 space-y-4">
              <div className="grid grid-cols-2 gap-1.5 rounded-[10px] bg-[var(--bg-subtle)] p-1">
                {(['mal', 'anilist'] as const).map((prov) => (
                  <button
                    key={prov}
                    type="button"
                    onClick={() => {
                      setQuickSyncProvider(prov);
                      setQuickSyncError(null);
                      malOAuth.clearError();
                    }}
                    className={`h-8 rounded-[8px] text-[12.5px] font-medium transition-colors cursor-pointer ${
                      quickSyncProvider === prov
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {prov === 'mal' ? 'MyAnimeList' : 'AniList'}
                  </button>
                ))}
              </div>

              {/* Official MyAnimeList OAuth 2.0 (PKCE) section for real completion dates */}
              {quickSyncProvider === 'mal' && (
                <div
                  data-testid="mal-oauth-panel"
                  className="rounded-xl bg-[var(--bg-subtle)]/70 p-3.5 space-y-3"
                >
                  {malOAuth.status.connected ? (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                          {format(t.quickSync.malConnectedAs, {
                            username: malOAuth.status.username || 'MyAnimeList',
                          })}
                        </p>
                        <button
                          type="button"
                          onClick={() => void malOAuth.disconnect()}
                          disabled={quickSyncBusy}
                          data-testid="mal-oauth-disconnect-button"
                          className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--danger)] transition-colors cursor-pointer"
                        >
                          <LogOut className="h-3 w-3" strokeWidth={2} />
                          <span>{t.quickSync.malDisconnect}</span>
                        </button>
                      </div>
                      <Button
                        type="button"
                        variant="primary"
                        disabled={quickSyncBusy}
                        data-testid="mal-oauth-sync-button"
                        onClick={() => void handleRunMalOAuthSync()}
                        className="w-full justify-center"
                      >
                        {quickSyncBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {quickSyncBusy
                            ? t.quickSync.syncing
                            : t.quickSync.malSyncOAuthButton}
                        </span>
                      </Button>
                    </>
                  ) : (
                    <>
                      <p className="text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                        {t.quickSync.malOAuthDescription}
                      </p>
                      {malOAuth.status.configured ? (
                        <Button
                          type="button"
                          variant="primary"
                          disabled={malOAuth.connecting || quickSyncBusy}
                          data-testid="mal-oauth-connect-button"
                          onClick={() => void handleConnectMalOAuth()}
                          className="w-full justify-center"
                        >
                          {malOAuth.connecting && (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          )}
                          <span>
                            {malOAuth.connecting
                              ? t.quickSync.malConnecting
                              : t.quickSync.malConnectButton}
                          </span>
                        </Button>
                      ) : (
                        <div className="space-y-2">
                          <p className="text-[12px] leading-relaxed text-[var(--text-tertiary)]">
                            {t.quickSync.malSetupHint}
                          </p>
                          <div className="flex items-center gap-1.5 rounded-lg bg-[var(--bg-surface)] px-2.5 py-1.5 border border-[var(--border-hairline)]">
                            <code className="min-w-0 flex-1 truncate text-[11px] text-[var(--text-secondary)]">
                              {malOAuth.status.redirectUri}
                            </code>
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard
                                  ?.writeText(malOAuth.status.redirectUri)
                                  .then(() => {
                                    setCopiedMalRedirect(true);
                                    window.setTimeout(
                                      () => setCopiedMalRedirect(false),
                                      1800
                                    );
                                  });
                              }}
                              aria-label="Copy callback URL"
                              className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                            >
                              {copiedMalRedirect ? (
                                <Check className="h-3 w-3" strokeWidth={2.2} />
                              ) : (
                                <Copy className="h-3 w-3" strokeWidth={2} />
                              )}
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* Public username sync (always available for AniList, and fallback for MAL) */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleRunQuickSync();
                }}
                className="space-y-3 pt-1 border-t border-[var(--border-hairline)]"
              >
                <input
                  type="text"
                  value={quickSyncUsername}
                  onChange={(e) => setQuickSyncUsername(e.target.value)}
                  placeholder={t.quickSync.usernamePlaceholder}
                  data-testid="quick-sync-username-input"
                  className="h-10 w-full rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/30"
                />

                {(quickSyncError || malOAuth.error) && (
                  <p role="alert" className="text-[12.5px] text-[var(--danger)]">
                    {quickSyncError || malOAuth.error}
                  </p>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={quickSyncBusy}
                    onClick={() => setQuickSyncOpen(false)}
                  >
                    {t.library.cancel}
                  </Button>
                  <Button
                    type="submit"
                    variant={
                      quickSyncProvider === 'mal' && malOAuth.status.configured
                        ? 'secondary'
                        : 'primary'
                    }
                    disabled={quickSyncBusy || !quickSyncUsername.trim()}
                    data-testid="quick-sync-submit-button"
                  >
                    {quickSyncBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {quickSyncBusy ? t.quickSync.syncing : t.quickSync.syncNow}
                    </span>
                  </Button>
                </div>
              </form>
            </div>
          </DialogContent>
        </Dialog>

        {/* Apple Music-style Library Picker for Custom Lists */}
        <CustomCollectionPickerDialog
          open={pickerCollectionId !== null}
          onOpenChange={(open) => {
            if (!open) setPickerCollectionId(null);
          }}
          collection={
            pickerCollectionId
              ? customCollections.find((c) => c.id === pickerCollectionId) ?? null
              : null
          }
          libraryItems={games.filter((g) => {
            const target = pickerCollectionId
              ? customCollections.find((c) => c.id === pickerCollectionId)
              : null;
            return (
              getItemMediaType(g) === (target?.mediaType ?? activeMediaType)
            );
          })}
          onToggleItem={handleToggleItemInCustomCollection}
        />

        <RecommendationConciergeDialog
          open={aiCuratorOpen}
          onClose={() => setAiCuratorOpen(false)}
          profileId={activeProfile.id}
          library={games}
          onboardingTaste={onboardingState.tasteProfile}
          onAddAnimeToLibrary={async (input) => {
            await addGame(input);
            showToast(
              isPt
                ? `${input.title} adicionado em Quero assistir.`
                : `${input.title} added to Plan to Watch.`
            );
          }}
        />

        {/* Floating Finder / Apple Photos Liquid Glass Batch Selection Bar */}
        <BatchSelectionBar
          selectedCount={selectedIds.size}
          totalVisibleCount={pagedGames.length}
          mediaType={activeMediaType}
          customCollections={mediaCustomCollections}
          onSelectAll={() =>
            setSelectedIds(new Set(pagedGames.map((item) => item.id)))
          }
          onClearSelection={handleClearBatchSelection}
          onBatchSetStatus={(status) => void handleBatchSetStatus(status)}
          onBatchFavorite={(fav) => void handleBatchFavorite(fav)}
          onBatchAddToCollection={handleBatchAddToCollection}
          onBatchCreateCollectionAndAdd={handleBatchCreateCollectionAndAdd}
          onBatchDelete={() => void handleBatchDelete()}
        />

        {/* Floating macOS Tahoe Liquid Glass Live Play Session Capsule */}
        <LiveSessionCapsule
          session={liveSession}
          hasBottomOffset={!selectedGame && !profileOpen}
          onOpenGame={(gameId) => {
            const target = games.find((g) => g.id === gameId);
            if (target) handleSelectGame(target);
          }}
          onTogglePause={handleToggleLiveSessionPause}
          onFinishSession={handleFinishLiveSession}
          onDiscardSession={handleDiscardLiveSession}
          onOpenFinishPopover={dismissToast}
        />

        {/* Sonner-style macOS Liquid Glass Undoable Toast */}
        <ActionToast
          toast={appToast}
          closeLabel={t.library.closeNotice}
          onDismiss={dismissToast}
          elevated={selectedIds.size > 0 || Boolean(liveSession)}
        />

        {/* Calm Offline Status Pill (shown only when navigator.onLine === false) */}
        <OfflineIndicator />

        {cinemaPreviewOpen && (() => {
          const sampleAnime =
            games.find((g) => getItemMediaType(g) === 'anime') ?? games[0] ?? null;
          const previewEpisodes: CinemaEpisodeItem[] = [
            {
              id: 'preview-ep-01',
              name: `${sampleAnime?.title ?? 'Sousou no Frieren'} - Episódio 01.mkv`,
              source: 'local',
              sizeBytes: 1_180_000_000,
              episodeNumber: 1,
              previewDurationSeconds: 1440,
              previewInitialSeconds: 98,
              previewSubtitleLine: isPt
                ? '“A jornada importa tanto quanto o destino.”'
                : '“The journey matters just as much as the destination.”',
            },
            {
              id: 'preview-ep-02',
              name: `${sampleAnime?.title ?? 'Sousou no Frieren'} - Episódio 02.mkv`,
              source: 'local',
              sizeBytes: 1_210_000_000,
              episodeNumber: 2,
              previewDurationSeconds: 1440,
              previewInitialSeconds: 1350,
              previewSubtitleLine: isPt
                ? '“Até nos momentos silenciosos, a memória permanece.”'
                : '“Even in quiet moments, the memory remains.”',
            },
          ];
          return (
            <AnimeCinemaPlayer
              open={cinemaPreviewOpen}
              onClose={() => setCinemaPreviewOpen(false)}
              animeTitle={sampleAnime?.title ?? 'Sousou no Frieren'}
              coverUrl={sampleAnime?.coverUrl ?? null}
              episodes={previewEpisodes}
              activeEpisode={previewEpisodes[0]}
              onSelectEpisode={() => {}}
              driveAccessToken={null}
              profileId={activeProfile.id}
              episodesWatched={sampleAnime?.episodesWatched ?? 0}
              totalEpisodes={sampleAnime?.totalEpisodes ?? 28}
              onMarkEpisodeWatched={() => {}}
            />
          );
        })()}
      </div>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <TooltipProvider delayDuration={300} skipDelayDuration={120}>
        <I18nProvider>
          <AuthProvider>
            <ReplayShell />
          </AuthProvider>
        </I18nProvider>
      </TooltipProvider>
    </MotionConfig>
  );
}

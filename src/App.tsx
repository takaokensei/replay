import {
  Suspense,
  startTransition,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowUpDown,
  Check,
  CheckSquare,
  EyeOff,
  Image as ImageIcon,
  LayoutGrid,
  List,
  ListPlus,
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
import { useQuickSync } from '@/src/hooks/useQuickSync';
import { useBatchSelection } from '@/src/hooks/useBatchSelection';
import { useAnimeMetadataEnrichment } from '@/src/hooks/useAnimeMetadataEnrichment';
import { useCloudWorkspaceSync } from '@/src/hooks/useCloudWorkspaceSync';
import { useGlobalShortcuts } from '@/src/hooks/useGlobalShortcuts';
import { Sidebar } from '@/src/components/Sidebar';
import { MobileTabBar } from '@/src/components/MobileTabBar';
import { WindowTitlebar } from '@/src/components/WindowTitlebar';
import { Toolbar, type LibraryViewMode } from '@/src/components/Toolbar';
import { GameCard } from '@/src/components/GameCard';
import { GameListRow } from '@/src/components/GameListRow';
import { LibraryContinueShelves } from '@/src/components/LibraryContinueShelves';
import {
  LibraryEmptyState,
  LibraryLoadingSkeleton,
} from '@/src/components/LibraryEmptyState';
import type { VisualStudioTab } from '@/src/components/ProfileVisualStudioDialog';
import { ActionToast } from '@/src/components/ActionToast';
import { TrophyUnlockBanner } from '@/src/components/TrophyUnlockBanner';
import { BatchSelectionBar } from '@/src/components/BatchSelectionBar';
import { OfflineIndicator } from '@/src/components/OfflineIndicator';
import { LiveSessionCapsule } from '@/src/components/LiveSessionCapsule';
import type { RecapPeriod } from '@/src/lib/activity-recap';
import type { LibraryMilestone } from '@/src/lib/milestones';
import {
  createAchievementUnlockEvent,
  createMilestoneUnlockEvent,
  type TrophyUnlockEvent,
} from '@/src/lib/trophy-unlock';

import { lazyWithRetry } from '@/src/lib/lazy-retry';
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
import { useAppleUiSound } from '@/src/hooks/useAppleUiSound';
import { useAppMilestoneWatcher } from '@/src/hooks/useAppMilestoneWatcher';
import { useAppToast } from '@/src/hooks/useAppToast';
import { useAppUrlHistorySync } from '@/src/hooks/useAppUrlHistorySync';
import { useLivePlaySession } from '@/src/hooks/useLivePlaySession';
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
  buildAnimeWatchDatesMap,
  getCompletionDateKey,
  loadActivityDates,
  loadCompletionDates,
  mergeCompletionDates,
  saveActivityDates,
  saveCompletionDates,
  type CompletionDateMap,
} from '@/src/lib/completion-dates';
import {
  buildMalPatchFromGameMutation,
  deleteAnimeFromMal,
  extractMalId,
  pushAnimeUpdateToMal,
} from '@/src/lib/mal-two-way-sync';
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
import {
  buildLibrarySearchIndex,
  queryLibraryIndex,
} from '@/src/lib/library-search-index';
import { useVirtualLibraryWindow } from '@/src/hooks/useVirtualLibraryWindow';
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
import { parseAppUrlState, type AppUrlNavigationState } from '@/src/lib/url-state';
import {
  addItemsToCollection,
  createCustomCollection,
  deleteCustomCollection,
  loadCustomCollections,
  renameCustomCollection,
  saveCustomCollections,
  toggleItemInCollection,
  type CustomCollection,
} from '@/src/lib/custom-collections';
import {
  extractMalIdFromExternalId,
  getCachedAnimeAlternateTitlesMap,
  getCachedAnimeDetails,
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
import { APPLE_EASE } from '@/src/lib/motion';
import { useCommunityWorkspace } from '@/src/hooks/useCommunityWorkspace';

const GameDetailView = lazyWithRetry(() =>
  import('@/src/components/GameDetailView').then((m) => ({
    default: m.GameDetailView,
  }))
);
const ProfileView = lazyWithRetry(() =>
  import('@/src/components/ProfileView').then((m) => ({
    default: m.ProfileView,
  }))
);
const GameFormDialog = lazyWithRetry(() =>
  import('@/src/components/GameFormDialog').then((m) => ({
    default: m.GameFormDialog,
  }))
);
const SpotlightPalette = lazyWithRetry(() =>
  import('@/src/components/SpotlightPalette').then((m) => ({
    default: m.SpotlightPalette,
  }))
);
const KeyboardShortcutsDialog = lazyWithRetry(() =>
  import('@/src/components/KeyboardShortcutsDialog').then((m) => ({
    default: m.KeyboardShortcutsDialog,
  }))
);
const QuickLookDialog = lazyWithRetry(() =>
  import('@/src/components/QuickLookDialog').then((m) => ({
    default: m.QuickLookDialog,
  }))
);
const SmartListDialog = lazyWithRetry(() =>
  import('@/src/components/SmartListDialog').then((m) => ({
    default: m.SmartListDialog,
  }))
);
const CustomCollectionPickerDialog = lazyWithRetry(() =>
  import('@/src/components/CustomCollectionPickerDialog').then((m) => ({
    default: m.CustomCollectionPickerDialog,
  }))
);
const UpdateDialog = lazyWithRetry(() =>
  import('@/src/components/UpdateDialog').then((m) => ({
    default: m.UpdateDialog,
  }))
);
const RecommendationConciergeDialog = lazyWithRetry(() =>
  import('@/src/components/RecommendationConciergeDialog').then((m) => ({
    default: m.RecommendationConciergeDialog,
  }))
);
const AnimeCinemaPlayer = lazyWithRetry(() =>
  import('@/src/components/AnimeCinemaPlayer').then((m) => ({
    default: m.AnimeCinemaPlayer,
  }))
);
const ImportExportDialog = lazyWithRetry(() =>
  import('@/src/components/ImportExportDialog').then((m) => ({
    default: m.ImportExportDialog,
  }))
);
const ProfileSwitcherModal = lazyWithRetry(() =>
  import('@/src/components/ProfileSwitcherModal').then((m) => ({
    default: m.ProfileSwitcherModal,
  }))
);
const ProfileVisualStudioDialog = lazyWithRetry(() =>
  import('@/src/components/ProfileVisualStudioDialog').then((m) => ({
    default: m.ProfileVisualStudioDialog,
  }))
);
const AnimeWatchDriveModal = lazyWithRetry(() =>
  import('@/src/components/AnimeWatchDriveModal').then((m) => ({
    default: m.AnimeWatchDriveModal,
  }))
);
const OnboardingWizard = lazyWithRetry(() =>
  import('@/src/components/OnboardingWizard').then((m) => ({
    default: m.OnboardingWizard,
  }))
);
const SystemSettingsDialog = lazyWithRetry(() =>
  import('@/src/components/SystemSettingsDialog').then((m) => ({
    default: m.SystemSettingsDialog,
  }))
);
const ReplayRecapDialog = lazyWithRetry(() =>
  import('@/src/components/ReplayRecapDialog').then((m) => ({
    default: m.ReplayRecapDialog,
  }))
);
const QuickSyncDialog = lazyWithRetry(() =>
  import('@/src/components/QuickSyncDialog').then((m) => ({
    default: m.QuickSyncDialog,
  }))
);
const CinemaPreviewOverlay = lazyWithRetry(() =>
  import('@/src/components/CinemaPreviewOverlay').then((m) => ({
    default: m.CinemaPreviewOverlay,
  }))
);
const CommunityHubView = lazyWithRetry(() =>
  import('@/src/components/CommunityHubView').then((m) => ({
    default: m.CommunityHubView,
  }))
);
const SendAnimeGiftDialog = lazyWithRetry(() =>
  import('@/src/components/SendAnimeGiftDialog').then((m) => ({
    default: m.SendAnimeGiftDialog,
  }))
);
const AppleGiftRevealModal = lazyWithRetry(() =>
  import('@/src/components/AppleGiftRevealModal').then((m) => ({
    default: m.AppleGiftRevealModal,
  }))
);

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
  // Multi-profile system (Makimono-inspired, macOS Tahoe calm)
  const [profiles, setProfiles] = useState<UserProfile[]>(() => loadProfiles());
  const [activeProfileId, setActiveProfileId] = useState<string>(() =>
    loadActiveProfileId(loadProfiles())
  );
  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) ?? profiles[0],
    [profiles, activeProfileId]
  );

  const {
    games,
    loading,
    error,
    pgSync,
    flushPgQueue,
    clearPgQueue,
    addGame: rawAddGame,
    updateGame: rawUpdateGame,
    syncFavoriteStates,
    deleteGame: rawDeleteGame,
    deleteProfileLibrary,
    importGames,
    exportLibraryJson,
    exportLibraryCsv,
  } = useLibrary(activeProfile.id);

  // Floating macOS Liquid Glass Trophy / Milestone Unlock celebration banner
  const [trophyBannerEvent, setTrophyBannerEvent] =
    useState<TrophyUnlockEvent | null>(null);

  const handleCelebrateAchievement = useCallback(
    (achievement: Parameters<typeof createAchievementUnlockEvent>[0], gameTitle: string) => {
      setTrophyBannerEvent(createAchievementUnlockEvent(achievement, gameTitle));
    },
    []
  );

  const handleCelebrateMilestone = useCallback((milestone: LibraryMilestone) => {
    setTrophyBannerEvent(createMilestoneUnlockEvent(milestone));
  }, []);

  useAppMilestoneWatcher({
    profileId: activeProfile.id,
    games,
    loading,
    locale,
    onUnlockMilestone: handleCelebrateMilestone,
  });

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
  const [aiCuratorOpen, setAiCuratorOpen] = useState(false);

  // Opt-in Community overlay visibility (strictly OFF by default — Local-First)
  const [communityOpen, setCommunityOpen] = useState(false);

  useEffect(() => {
    setUiPrefs(loadUiPreferences(undefined, activeProfile.id));
  }, [activeProfile.id]);

  useAppleUiSound(uiPrefs.soundEffectsEnabled);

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
  const { appToast, showToast, dismissToast } = useAppToast();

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
  const [pendingMediaTab, setPendingMediaTab] = useState<MediaType | null>(null);
  const displayedMediaType = pendingMediaTab ?? activeMediaType;
  const [activeCollection, setActiveCollection] = useState<SidebarCollection>(
    () => initialUrlState.collection ?? 'all'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [platformFilter, setPlatformFilter] = useState('all');
  const [genreFilter, setGenreFilter] = useState('all');
  const [sortBy, setSortBy] = useState<SortOption>('updated');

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

  // Verified completion & watch-activity dates (from MAL OAuth / AniList / local tracking)
  const [completionDates, setCompletionDates] = useState<CompletionDateMap>(() =>
    loadCompletionDates(activeProfile.id)
  );
  const [activityDates, setActivityDates] = useState<CompletionDateMap>(() =>
    loadActivityDates(activeProfile.id)
  );
  const malConnectedRef = useRef(false);
  const malRefreshStatusRef = useRef<(() => Promise<unknown>) | null>(null);

  useEffect(() => {
    setCustomCollections(loadCustomCollections(activeProfile.id));
    setActiveCustomCollectionId(null);
    setPickerCollectionId(null);
    setCustomSmartLists(loadSmartLists(activeProfile.id));
    setActiveSmartListId(null);
    setCompletionDates(loadCompletionDates(activeProfile.id));
    setActivityDates(loadActivityDates(activeProfile.id));
  }, [activeProfile.id]);

  // Wrap rawUpdateGame so local progress records dates AND pushes changes back to MAL when connected
  const updateGame = useCallback(
    async (id: number, patch: Partial<GameFormInput>) => {
      const existing = games.find((g) => g.id === id);
      const todayIso = new Date().toISOString().slice(0, 10);

      if (existing) {
        const key = getCompletionDateKey(existing);
        if (patch.status === 'completed' && existing.status !== 'completed') {
          setCompletionDates((prev) => {
            const next = mergeCompletionDates(prev, { [key]: todayIso });
            saveCompletionDates(activeProfile.id, next);
            return next;
          });
          setActivityDates((prev) => {
            const next = mergeCompletionDates(prev, { [key]: todayIso });
            saveActivityDates(activeProfile.id, next);
            return next;
          });
        } else if (
          existing.mediaType === 'anime' &&
          patch.episodesWatched !== undefined &&
          patch.episodesWatched !== existing.episodesWatched &&
          patch.episodesWatched > 0
        ) {
          setActivityDates((prev) => {
            const next = mergeCompletionDates(prev, { [key]: todayIso });
            saveActivityDates(activeProfile.id, next);
            return next;
          });
        }
      }

      const updated = await rawUpdateGame(id, patch);

      if (existing && malConnectedRef.current) {
        const malSync = buildMalPatchFromGameMutation(existing, patch, todayIso);
        if (malSync) {
          void pushAnimeUpdateToMal(malSync.malId, malSync.payload).then((res) => {
            if (res.unauthorized) {
              void malRefreshStatusRef.current?.();
            }
          });
        }
      }

      return updated;
    },
    [games, rawUpdateGame, activeProfile.id]
  );

  // Wrap addGame so newly added MAL anime also sync to MyAnimeList when connected
  const addGame = useCallback(
    async (input: GameFormInput) => {
      const created = await rawAddGame(input);
      const todayIso = new Date().toISOString().slice(0, 10);
      if (input.mediaType === 'anime') {
        const key = getCompletionDateKey(created);
        if (input.status === 'completed') {
          setCompletionDates((prev) => {
            const next = mergeCompletionDates(prev, { [key]: todayIso });
            saveCompletionDates(activeProfile.id, next);
            return next;
          });
        }
        if ((input.episodesWatched ?? 0) > 0) {
          setActivityDates((prev) => {
            const next = mergeCompletionDates(prev, { [key]: todayIso });
            saveActivityDates(activeProfile.id, next);
            return next;
          });
        }
        if (malConnectedRef.current) {
          const malId = extractMalId(input.externalId);
          if (malId) {
            void pushAnimeUpdateToMal(malId, {
              status: input.status,
              episodesWatched: input.episodesWatched ?? 0,
              rating: input.rating ?? null,
              ...(input.status === 'completed' ? { finishDate: todayIso } : {}),
            }).then((res) => {
              if (res.unauthorized) {
                void malRefreshStatusRef.current?.();
              }
            });
          }
        }
      }
      return created;
    },
    [rawAddGame, activeProfile.id]
  );

  // Wrap deleteGame so deleting a MAL anime also removes it from MyAnimeList when connected
  const deleteGame = useCallback(
    async (id: number) => {
      const existing = games.find((g) => g.id === id);
      const deleted = await rawDeleteGame(id);
      if (existing?.mediaType === 'anime' && malConnectedRef.current) {
        const malId = extractMalId(existing.externalId);
        if (malId) {
          void deleteAnimeFromMal(malId).then((res) => {
            if (res.unauthorized) {
              void malRefreshStatusRef.current?.();
            }
          });
        }
      }
      return deleted;
    },
    [games, rawDeleteGame]
  );

  const {
    malOAuth,
    quickSyncOpen,
    setQuickSyncOpen,
    quickSyncProvider,
    setQuickSyncProvider,
    quickSyncUsername,
    setQuickSyncUsername,
    quickSyncBusy,
    quickSyncError,
    setQuickSyncError,
    handleRunMalOAuthSync,
    handleConnectMalOAuth,
    handleRunQuickSync,
  } = useQuickSync({
    activeProfileId: activeProfile.id,
    activeProfileMalUsername: activeProfile.malUsername,
    games,
    rawUpdateGame,
    importGames,
    setCompletionDates,
    setActivityDates,
    showToast,
    format,
    messages: {
      malDatesSyncedToast: t.quickSync.malDatesSyncedToast,
      summaryToast: t.quickSync.summaryToast,
      upToDate: t.quickSync.upToDate,
      errorToast: t.quickSync.errorToast,
      malPopupBlocked: t.quickSync.malPopupBlocked,
    },
  });

  malConnectedRef.current = malOAuth.status.connected;
  malRefreshStatusRef.current = malOAuth.refreshStatus;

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
  const [profileInitialCharacterId, setProfileInitialCharacterId] = useState<
    string | null
  >(null);
  const [quickDriveTarget, setQuickDriveTarget] = useState<{
    game: GameItem;
    mode: 'watch' | 'browse';
  } | null>(null);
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

  // Keep URL query parameters & browser Back/Forward history in sync with active navigation view
  const handlePopStateNavigate = useCallback((parsed: AppUrlNavigationState) => {
    setIsDetailExiting(false);
    setActiveMediaType(parsed.media ?? 'game');
    setActiveCollection(parsed.collection ?? 'all');
    setProfileOpen(Boolean(parsed.profileOpen));
    setSelectedGameId(parsed.profileOpen ? null : (parsed.itemId ?? null));
  }, []);

  useAppUrlHistorySync({
    initialProfileOpen: initialUrlState.profileOpen ?? false,
    initialItemId: initialUrlState.itemId ?? null,
    activeMediaType,
    activeCollection,
    selectedGameId,
    profileOpen,
    onPopStateNavigate: handlePopStateNavigate,
  });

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

  const [cinemaPreviewOpen, setCinemaPreviewOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return new URLSearchParams(window.location.search).get('cinemaPreview') === '1';
    } catch {
      return false;
    }
  });

  const bumpDriveLinkVersion = useCallback(() => {
    setDriveLinkVersion((v) => v + 1);
  }, []);

  useCloudWorkspaceSync({
    userUid: user?.uid,
    userEmailVerified: Boolean(user?.emailVerified),
    authLoading,
    profiles,
    activeProfileId: activeProfile.id,
    favoriteCharacters,
    driveIndexSnapshot,
    driveLinkVersion,
    setProfiles,
    setActiveProfileId,
    setFavoriteCharacters,
    setDriveIndexSnapshot,
    bumpDriveLinkVersion,
  });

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

  const handlePrepareCommunityNavigation = useCallback(() => {
    if (!wasShowingDetailRef.current) {
      savedLibraryScrollRef.current = readScrollOffset(
        scrollContainerRef.current
      );
    }
    setSelectedGameId(null);
    setProfileOpen(false);
    setIsDetailExiting(false);
  }, []);

  const handleFocusGiftedAnime = useCallback((itemId: number) => {
    setActiveMediaType('anime');
    setCommunityOpen(false);
    setProfileOpen(false);
    setSelectedGameId(itemId);
  }, []);

  const {
    communityPref,
    communityLoading,
    communityProfiles,
    communityReviews,
    receivedGifts,
    sentGifts,
    giftDialogState,
    activeGiftReveal,
    setActiveGiftReveal,
    communityDeepLink,
    isCommunityLive,
    currentCommunityUid,
    currentCommunityHandle,
    giftableAnimes,
    pendingReceivedGiftsCount,
    refreshCommunityData,
    handleUpdateCommunityPref,
    handleOpenCommunity,
    handlePreviewGiftReveal,
    handlePublishCommunityReview,
    handleDeleteCommunityReview,
    handleOpenGiftComposer,
    handleCloseGiftComposer,
    handleOpenGiftFromDetail,
    handleSubmitAnimeGift,
    handleMarkGiftOpened,
    handleAcceptAnimeGift,
    handleDeclineAnimeGift,
    handleWatchGiftedAnime,
  } = useCommunityWorkspace({
    activeProfile,
    user,
    games,
    driveMatchesByItemId,
    isPt,
    communityOpen,
    setCommunityOpen,
    onPrepareCommunityNavigation: handlePrepareCommunityNavigation,
    onFocusGiftedAnime: handleFocusGiftedAnime,
    onDriveLinkChanged: bumpDriveLinkVersion,
    addGame,
    showToast,
  });

  const hasBlockingOverlay =
    formOpen ||
    importExportOpen ||
    spotlightOpen ||
    profileHubOpen ||
    settingsOpen ||
    recapOpen ||
    smartListDialogOpen ||
    quickLookItemId !== null ||
    onboardingOpen ||
    visualStudioOpen ||
    quickSyncOpen ||
    aiCuratorOpen ||
    cinemaPreviewOpen ||
    quickDriveTarget !== null ||
    pickerCollectionId !== null ||
    deleteTarget !== null ||
    giftDialogState.open ||
    activeGiftReveal !== null ||
    updater.dialogOpen;

  useGlobalShortcuts({
    state: {
      hasBlockingOverlay,
      shortcutsOpen,
      profileHubOpen,
      cinemaOpen: cinemaPreviewOpen,
      hasSelectedGame: selectedGameId !== null,
      profileOpen,
    },
    onAction: (action) => {
      switch (action) {
        case 'toggleSidebar':
          setSidebarCollapsed((prev) => !prev);
          break;
        case 'openProfileSwitcher':
          setSpotlightOpen(false);
          setProfileHubMode('switcher');
          setProfileHubOpen(true);
          break;
        case 'toggleSettings':
          setSpotlightOpen(false);
          setQuickLookItemId(null);
          setSettingsOpen((prev) => !prev);
          break;
        case 'toggleSpotlight':
          setSpotlightOpen((prev) => !prev);
          break;
        case 'toggleShortcuts':
          setShortcutsOpen((prev) => !prev);
          break;
        case 'closeDetail':
          setSelectedGameId(null);
          break;
        case 'closeProfile':
          setProfileOpen(false);
          break;
        case 'openSpotlightSearch':
          setSpotlightOpen(true);
          break;
        case 'focusSearch':
          window.requestAnimationFrame(() => {
            searchInputRef.current?.focus();
          });
          break;
        case 'switchMediaGames':
          startTransition(() => {
            setActiveMediaType('game');
            setSelectedGameId(null);
            setProfileOpen(false);
            setCommunityOpen(false);
          });
          break;
        case 'switchMediaAnime':
          startTransition(() => {
            setActiveMediaType('anime');
            setSelectedGameId(null);
            setProfileOpen(false);
            setCommunityOpen(false);
          });
          break;
        case 'newItem':
          setEditingGame(null);
          setFormPreset(null);
          setFormOpen(true);
          break;
      }
    },
  });

  const mediaScopedItems = useMemo(
    () => games.filter((item) => getItemMediaType(item) === activeMediaType),
    [games, activeMediaType]
  );

  const driveAvailableIds = useMemo(
    () => new Set<number>(driveMatchesByItemId.keys()),
    [driveMatchesByItemId]
  );

  const {
    animeBannerMap,
    malScoresMap,
    animeAiringMap,
    continueWatchingAnime,
  } = useAnimeMetadataEnrichment({
    activeMediaType,
    mediaScopedItems,
    driveAvailableIds,
    malUsername: activeProfile.malUsername,
  });

  const quickDriveContext = useMemo(() => {
    if (!quickDriveTarget) return null;
    const mid = extractMalIdFromExternalId(quickDriveTarget.game.externalId);
    const animeKey = mid ? `mal-${mid}` : `item-${quickDriveTarget.game.id}`;
    return {
      animeKey,
      backdropUrl:
        (mid ? animeBannerMap[mid] : null) ??
        quickDriveTarget.game.coverUrl ??
        null,
      linkedSource: loadLinkedDriveSource(animeKey),
    };
  }, [animeBannerMap, driveLinkVersion, quickDriveTarget]);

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

  const deferredSearchQuery = useDeferredValue(searchQuery);

  const unifiedSearchResults = useMemo(
    () =>
      buildUnifiedSearchResults({
        query: deferredSearchQuery,
        allItems: games,
        activeMediaType,
        favoriteCharacters,
        driveIndexSnapshot,
        driveMatchesByItemId,
      }),
    [
      deferredSearchQuery,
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
        setCommunityOpen(false);
        setIsDetailExiting(false);
        setSelectedGameId(hit.item.id);
        return;
      }
      if (hit.kind === 'character') {
        setSearchQuery('');
        setSelectedGameId(null);
        setCommunityOpen(false);
        setIsDetailExiting(false);
        setProfileInitialCharacterId(hit.character.id);
        setProfileOpen(true);
        return;
      }
      if (hit.kind === 'drive_folder') {
        setSearchQuery('');
        setActiveMediaType('anime');
        setCommunityOpen(false);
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

  const allGamesById = useMemo(() => {
    const map = new Map<number, GameItem>();
    for (let i = 0; i < games.length; i += 1) {
      map.set(games[i].id, games[i]);
    }
    return map;
  }, [games]);

  const mediaSearchIndex = useMemo(
    () => buildLibrarySearchIndex(mediaScopedItems),
    [mediaScopedItems]
  );

  const driveCardMatchesByItemId = useMemo(() => {
    const map = new Map<
      number,
      { folderName: string; isExplicitlyLinked: boolean }
    >();
    driveMatchesByItemId.forEach((entry, itemId) => {
      map.set(itemId, {
        folderName: entry.folderName,
        isExplicitlyLinked: entry.isExplicitlyLinked,
      });
    });
    return map;
  }, [driveMatchesByItemId]);

  const animeWatchDatesByItemId = useMemo(
    () =>
      activeMediaType === 'anime'
        ? buildAnimeWatchDatesMap(mediaScopedItems, completionDates, activityDates)
        : new Map<number, { isoDate: string; kind: 'completed' | 'watched' }>(),
    [activeMediaType, mediaScopedItems, completionDates, activityDates]
  );

  const handleOpenQuickLook = useCallback((item: GameItem) => {
    setQuickLookItemId(item.id);
  }, []);

  const handleDragEndLibraryItem = useCallback(() => {
    setActiveDragPayload(null);
  }, []);

  const visibleGames = useMemo(() => {
    const base = queryLibraryIndex(mediaSearchIndex, {
      collection:
        activeCustomCollection || activeSmartList ? 'all' : activeCollection,
      query: deferredSearchQuery,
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
    mediaSearchIndex,
    activeCollection,
    activeCustomCollection,
    activeSmartList,
    deferredSearchQuery,
    platformFilter,
    genreFilter,
    sortBy,
    activeMediaType,
    malScoresMap,
    driveAvailableIds,
  ]);

  const {
    selectionMode,
    setSelectionMode,
    selectedIds,
    setSelectedIds,
    handleToggleSelectItem,
    handleClearBatchSelection,
    handleBatchSetStatus,
    handleBatchFavorite,
    handleBatchAddToCollection,
    handleBatchCreateCollectionAndAdd,
    handleBatchDelete,
  } = useBatchSelection({
    activeMediaType,
    activeProfileId: activeProfile.id,
    visibleGames,
    customCollections,
    setCustomCollections,
    updateGame,
    deleteGame,
    showToast,
    format,
    messages: {
      updatedStatus: t.batch.updatedStatus,
      updatedFavorites: t.batch.updatedFavorites,
      addedToList: t.batch.addedToList,
      deletedItems: t.batch.deletedItems,
    },
  });

  // Reset active custom collection cleanly when switching media type
  useEffect(() => {
    setActiveCustomCollectionId(null);
  }, [activeMediaType]);

  const { stageRef: libraryStageRef, slice: virtualWindow } =
    useVirtualLibraryWindow({
      totalItems: visibleGames.length,
      viewMode,
      gridDensity: uiPrefs.gridDensity,
      sidebarCollapsed,
      scrollContainerRef,
      enabled: selectedGameId === null && !profileOpen,
    });

  const windowedGames = useMemo(
    () => visibleGames.slice(virtualWindow.startIndex, virtualWindow.endIndex),
    [visibleGames, virtualWindow.startIndex, virtualWindow.endIndex]
  );

  const selectedGame = useMemo(
    () => (selectedGameId !== null ? allGamesById.get(selectedGameId) ?? null : null),
    [allGamesById, selectedGameId]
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

  const [curatorLabel, setCuratorLabel] = useState<string | undefined>(
    undefined
  );

  useEffect(() => {
    if (activeMediaType !== 'anime') return;
    let cancelled = false;
    void import('@/src/lib/recommender-engine')
      .then(({ buildHierarchicalTasteProfile, deriveCuratorIdentity }) => {
        if (cancelled) return;
        const nextLabel = deriveCuratorIdentity(
          buildHierarchicalTasteProfile(games, onboardingState.tasteProfile),
          locale
        ).name;
        setCuratorLabel(nextLabel);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeMediaType, games, onboardingState.tasteProfile, locale]);

  const handleSelectGame = useCallback((item: GameItem) => {
    if (!wasShowingDetailRef.current) {
      savedLibraryScrollRef.current = readScrollOffset(
        scrollContainerRef.current
      );
    }
    setProfileOpen(false);
    setCommunityOpen(false);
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
    setCommunityOpen(false);
    setIsDetailExiting(false);
    setProfileOpen(true);
  }, []);

  const handleCloseProfile = useCallback(() => {
    setProfileOpen(false);
  }, []);

  const handleBackToLibrary = useCallback(() => {
    setProfileOpen(false);
    setCommunityOpen(false);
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
    setSelectedGameId(null);
    setQuickLookItemId(null);
  }, []);

  const handleCreateProfile = useCallback((created: UserProfile) => {
    setProfiles((prev) => saveProfiles([...prev, created]));
    setActiveProfileId(created.id);
    saveActiveProfileId(created.id);
    setSelectedGameId(null);
    setQuickLookItemId(null);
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

  const {
    liveSession,
    handleStartPlaySession,
    handleToggleLiveSessionPause,
    handleDiscardLiveSession,
    handleFinishLiveSession,
  } = useLivePlaySession({
    activeProfileId: activeProfile.id,
    allGamesById,
    isPt,
    defaultSessionNote: t.detail.defaultSessionNote,
    updateGame,
    showToast,
    dismissToast,
  });

  const handleDeleteProfile = useCallback(
    (profileId: string) => {
      void deleteProfileLibrary(profileId);
      setProfiles((prev) => {
        if (prev.length <= 1) return prev;
        const remaining = saveProfiles(prev.filter((p) => p.id !== profileId));
        if (activeProfileId === profileId && remaining[0]) {
          setActiveProfileId(remaining[0].id);
          saveActiveProfileId(remaining[0].id);
          setSelectedGameId(null);
          setQuickLookItemId(null);
        }
        return remaining;
      });
    },
    [activeProfileId, deleteProfileLibrary]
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

  const continuePlayingGames = useMemo(
    () =>
      selectContinueItems(games, 'game', {
        activeSessionGameId: liveSession?.gameId ?? null,
        limit: 6,
      }),
    [games, liveSession?.gameId]
  );

  const hasMainContinueShelf =
    !loading &&
    activeCollection === 'all' &&
    !activeCustomCollectionId &&
    !activeSmartListId &&
    !hasActiveFilters &&
    uiPrefs.showContinueShelf &&
    (activeMediaType === 'anime'
      ? continueWatchingAnime.length > 0
      : continuePlayingGames.length > 0);

  const quickLookItem = useMemo(() => {
    if (quickLookItemId === null) return null;
    return allGamesById.get(quickLookItemId) ?? null;
  }, [quickLookItemId, allGamesById]);

  const handleRequestDeleteItem = useCallback((item: GameItem) => {
    setDeleteTarget(item);
  }, []);

  const handleFilterPlatform = useCallback((platform: string) => {
    setPlatformFilter(platform);
  }, []);

  const handleFilterGenre = useCallback((genre: string) => {
    setGenreFilter(genre);
  }, []);

  const handleSelectMediaType = useCallback(
    (nextMedia: MediaType) => {
      if (
        nextMedia === activeMediaType &&
        pendingMediaTab === null &&
        !selectedGameId &&
        !profileOpen &&
        !communityOpen
      ) {
        setPendingMediaTab(null);
        return;
      }
      savedLibraryScrollRef.current = 0;
      // Move the segmented thumb immediately on frame 0 while React prepares the library swap smoothly
      setPendingMediaTab(nextMedia);
      startTransition(() => {
        setActiveMediaType(nextMedia);
        setActiveCustomCollectionId(null);
        setActiveSmartListId(null);
        setProfileOpen(false);
        setCommunityOpen(false);
        setIsDetailExiting(false);
        setSelectedGameId(null);
        setPlatformFilter('all');
        setGenreFilter('all');
        setSearchQuery('');
        if (nextMedia === 'game') {
          setSortBy((prev) => (prev === 'mal_score' ? 'rating' : prev));
          setActiveCollection((prev) => (prev === 'drive' ? 'all' : prev));
        }
        setPendingMediaTab(null);
      });
    },
    [activeMediaType, pendingMediaTab, selectedGameId, profileOpen, communityOpen]
  );

  const handleSelectCollection = useCallback((collection: SidebarCollection) => {
    savedLibraryScrollRef.current = 0;
    startTransition(() => {
      setActiveCustomCollectionId(null);
      setActiveSmartListId(null);
      setActiveCollection(collection);
      setProfileOpen(false);
      setCommunityOpen(false);
      setIsDetailExiting(false);
      setSelectedGameId(null);
    });
  }, []);

  const handleSelectCustomCollection = useCallback((collectionId: string) => {
    savedLibraryScrollRef.current = 0;
    startTransition(() => {
      setActiveSmartListId(null);
      setActiveCustomCollectionId(collectionId);
      setActiveCollection('all');
      setProfileOpen(false);
      setCommunityOpen(false);
      setIsDetailExiting(false);
      setSelectedGameId(null);
    });
  }, []);

  const handleSelectSmartList = useCallback((smartListId: string) => {
    savedLibraryScrollRef.current = 0;
    startTransition(() => {
      setActiveCustomCollectionId(null);
      setActiveSmartListId(smartListId);
      setActiveCollection('all');
      setProfileOpen(false);
      setCommunityOpen(false);
      setIsDetailExiting(false);
      setSelectedGameId(null);
    });
  }, []);

  const handlePlatformFilterChange = useCallback((value: string) => {
    startTransition(() => {
      setPlatformFilter(value);
    });
  }, []);

  const handleGenreFilterChange = useCallback((value: string) => {
    startTransition(() => {
      setGenreFilter(value);
    });
  }, []);

  const handleSortByChange = useCallback((value: string) => {
    startTransition(() => {
      setSortBy(value as SortOption);
    });
  }, []);

  const handleOpenCreateSmartList = useCallback(
    (draft?: {
      name?: string;
      icon?: SmartListIconId;
      rules?: SmartListRules;
    }) => {
      setEditingSmartList(null);
      setSmartListDraft(draft ?? null);
      setSmartListDialogOpen(true);
    },
    []
  );

  const handleOpenCreateSmartListBlank = useCallback(() => {
    handleOpenCreateSmartList();
  }, [handleOpenCreateSmartList]);

  const handleOpenEditSmartList = useCallback((list: SmartList) => {
    if (list.isBuiltIn) return;
    setEditingSmartList(list);
    setSmartListDraft(null);
    setSmartListDialogOpen(true);
  }, []);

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

  const handleDeleteSmartList = useCallback(
    (smartListId: string) => {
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
    },
    [customSmartLists, activeProfile.id, activeSmartListId, isPt, showToast]
  );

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

  const handleCreateCustomCollection = useCallback(
    (name: string) => {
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
    },
    [
      customCollections,
      activeMediaType,
      activeProfile.id,
      showToast,
      format,
      t.customLists.createdToast,
    ]
  );

  const handleRenameCustomCollection = useCallback(
    (collectionId: string, newName: string) => {
      setCustomCollections((prev) => {
        const next = renameCustomCollection(prev, collectionId, newName);
        saveCustomCollections(activeProfile.id, next);
        return next;
      });
    },
    [activeProfile.id]
  );

  const handleDeleteCustomCollection = useCallback(
    (collectionId: string) => {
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
    },
    [
      customCollections,
      activeProfile.id,
      activeCustomCollectionId,
      showToast,
      format,
      t.customLists.removedToast,
    ]
  );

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

  const handleOpenDrivePreferences = useCallback(() => {
    setProfileHubMode('preferences');
    setProfileHubOpen(true);
  }, []);

  const handleHideContinueShelf = useCallback(() => {
    handleUpdateUiPrefs({ showContinueShelf: false });
  }, [handleUpdateUiPrefs]);

  const handleWatchDriveItem = useCallback(
    (item: GameItem) => {
      handleManageDriveFolder(item, 'watch');
    },
    [handleManageDriveFolder]
  );

  const handleClearFieldFilters = useCallback(() => {
    setSearchQuery('');
    setPlatformFilter('all');
    setGenreFilter('all');
  }, []);

  const handleClearFilters = () => {
    setSearchQuery('');
    setPlatformFilter('all');
    setGenreFilter('all');
    setActiveCollection('all');
    setActiveCustomCollectionId(null);
    setActiveSmartListId(null);
  };

  const handleOpenNewGame = useCallback(() => {
    setEditingGame(null);
    setFormPreset(null);
    setFormOpen(true);
  }, []);

  const handleOpenNewGameWithPreset = useCallback(
    (preset: Partial<GameFormInput>) => {
      setEditingGame(null);
      setFormPreset(preset);
      setFormOpen(true);
    },
    []
  );

  const handleSidebarNewGameWithPreset = useCallback(
    (preset: Partial<GameFormInput>) => {
      handleOpenNewGameWithPreset({
        ...preset,
        mediaType: activeMediaType,
      });
    },
    [handleOpenNewGameWithPreset, activeMediaType]
  );

  const handleToggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => !prev);
  }, []);

  const handleOpenAiCurator = useCallback(() => {
    setAiCuratorOpen(true);
  }, []);

  const handleOpenKeyboardShortcuts = useCallback(() => {
    setShortcutsOpen(true);
  }, []);

  const handleOpenSettings = useCallback(() => {
    setSettingsOpen(true);
  }, []);

  const handleOpenImportExport = useCallback(() => {
    setImportExportOpen(true);
  }, []);

  const handleOpenProfileSwitcher = useCallback(() => {
    setProfileHubMode('switcher');
    setProfileHubOpen(true);
  }, []);

  const handleOpenOnboarding = useCallback(() => {
    setOnboardingOpen(true);
  }, []);

  const handleOpenSpotlight = useCallback(() => {
    setSpotlightOpen(true);
  }, []);

  const handleSyncPgNow = useCallback(() => {
    void flushPgQueue();
  }, [flushPgQueue]);

  const handleOpenEditGame = useCallback((game: GameItem) => {
    setEditingGame(game);
    setFormPreset(null);
    setFormOpen(true);
  }, []);

  const handleToggleFavoriteSelected = useCallback(() => {
    if (selectedGame) {
      void handleToggleFavoriteItem(selectedGame);
    }
  }, [selectedGame, handleToggleFavoriteItem]);

  const handleEditSelected = useCallback(() => {
    if (selectedGame) {
      handleOpenEditGame(selectedGame);
    }
  }, [selectedGame, handleOpenEditGame]);

  const handleRequestDeleteSelected = useCallback(() => {
    if (selectedGame) {
      setDeleteTarget(selectedGame);
    }
  }, [selectedGame]);

  const handleCheckForUpdates = useCallback(() => {
    void updater.checkForUpdates({ manual: true });
  }, [updater.checkForUpdates]);

  updater.blocked.current = Boolean(
    liveSession || cinemaPreviewOpen || quickDriveTarget || formOpen || smartListDialogOpen ||
    quickSyncOpen || importExportOpen || visualStudioOpen || profileHubOpen || giftDialogState.open ||
    pgSync.phase === 'syncing' || pgSync.pendingCount || loading || authLoading
  );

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

  const returnCardId = useRef<number | null>(null);
  const activeDetailId = selectedGame?.id ?? null;
  const isShowingFullPageOverlay =
    Boolean(selectedGame) || profileOpen || communityOpen;
  const isLibraryHidden = isShowingFullPageOverlay || isDetailExiting;

  // Safety fallback in case prefers-reduced-motion skips AnimatePresence onExitComplete
  useEffect(() => {
    if (!isDetailExiting) return;
    const timer = window.setTimeout(() => setIsDetailExiting(false), 260);
    return () => window.clearTimeout(timer);
  }, [isDetailExiting]);

  useLayoutEffect(() => {
    const isShowingDetail = activeDetailId !== null || profileOpen || communityOpen;
    const container = hasCustomTitlebar ? scrollContainerRef.current : null;
    let rafId: number | null = null;
    if (isShowingDetail) {
      returnCardId.current = activeDetailId;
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
        if (returnCardId.current !== null && !document.querySelector('[role="dialog"]')) {
          const card = document.querySelector<HTMLElement>(`[data-testid="game-card-${returnCardId.current}"]`);
          (card ?? document.getElementById('main-content'))?.focus({ preventScroll: true });
        }
      });
      wasShowingDetailRef.current = false;
    }
    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [activeDetailId, profileOpen, communityOpen, isLibraryHidden, hasCustomTitlebar]);

  const isSwitcherCoveringApp = profileHubOpen && profileHubMode === 'switcher';
  const isShellObscured =
    profileHubOpen || cinemaPreviewOpen || activeGiftReveal !== null;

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
          aria-hidden={isShellObscured || undefined}
          tabIndex={isShellObscured ? -1 : undefined}
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[200] focus:inline-flex focus:h-9 focus:items-center focus:rounded-full focus:bg-[var(--accent)] focus:px-4 focus:text-[13px] focus:font-semibold focus:text-white focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-white/80"
        >
          {t.library.skipToContent}
        </a>
        <WindowTitlebar
          subtitle={selectedGame?.title ?? null}
          updateAvailableVersion={updater.availableUpdate?.version ?? null}
          updateDownloading={
            updater.status === 'downloading'
          }
          updateDownloadPercent={updater.downloadProgress.percent}
          onOpenUpdateDialog={() => updater.setDialogOpen(true)}
        />

        <motion.div
          ref={hasCustomTitlebar ? scrollContainerRef : undefined}
          data-replay-scroll-container={hasCustomTitlebar ? 'true' : undefined}
          aria-hidden={isShellObscured || undefined}
          inert={isShellObscured ? true : undefined}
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
            onToggleCollapse={handleToggleSidebar}
            activeMediaType={displayedMediaType}
            onSelectMediaType={handleSelectMediaType}
            activeCollection={activeCollection}
            onSelectCollection={handleSelectCollection}
            counts={counts}
            onOpenNewGameWithPreset={handleSidebarNewGameWithPreset}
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
            onOpenCreateSmartList={handleOpenCreateSmartListBlank}
            onEditSmartList={handleOpenEditSmartList}
            onDeleteSmartList={handleDeleteSmartList}
            activeDragPayload={activeDragPayload}
            onDropOnCollection={handleDropOnCollection}
            onDropOnCustomCollection={handleDropOnCustomCollection}
            onOpenAiCurator={handleOpenAiCurator}
            curatorLabel={curatorLabel}
            communityEnabled={communityPref.enabled}
            communityOpen={communityOpen}
            pendingGiftsCount={pendingReceivedGiftsCount}
            onOpenCommunity={handleOpenCommunity}
            onOpenKeyboardShortcuts={handleOpenKeyboardShortcuts}
            onOpenSettings={handleOpenSettings}
          />

          <div className="flex min-w-0 flex-1 flex-col">
            <Toolbar
              sidebarCollapsed={sidebarCollapsed}
              onToggleSidebar={handleToggleSidebar}
              activeMediaType={displayedMediaType}
              onSelectMediaType={handleSelectMediaType}
              activeCollection={activeCollection}
              resultCount={visibleGames.length}
              viewMode={viewMode}
              onViewModeChange={setViewMode}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              searchInputRef={searchInputRef}
              onOpenNewGame={handleOpenNewGame}
              onOpenImportExport={handleOpenImportExport}
              onOpenProfile={handleOpenProfile}
              activeProfile={activeProfile}
              onOpenProfileSwitcher={handleOpenProfileSwitcher}
              onOpenProfilePreferences={handleOpenDrivePreferences}
              onOpenOnboarding={handleOpenOnboarding}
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
              profileOpen={profileOpen || communityOpen}
              onCloseProfile={communityOpen ? handleBackToLibrary : handleCloseProfile}
              onBackToLibrary={handleBackToLibrary}
              onToggleFavoriteSelected={
                selectedGame ? handleToggleFavoriteSelected : undefined
              }
              onEditSelected={selectedGame ? handleEditSelected : undefined}
              onRequestDeleteSelected={
                selectedGame ? handleRequestDeleteSelected : undefined
              }
              updateAvailableVersion={
                updater.isDesktopTauri
                  ? updater.availableUpdate?.version ?? null
                  : null
              }
              onCheckForUpdates={
                updater.isDesktopTauri ? handleCheckForUpdates : undefined
              }
              unifiedSearchResults={unifiedSearchResults}
              onSelectSearchHit={handleSelectSearchHit}
              onOpenSpotlight={handleOpenSpotlight}
              onOpenSettings={handleOpenSettings}
              collapsedTitle={
                activeSmartList
                  ? activeSmartList.name
                  : activeCustomCollection
                    ? activeCustomCollection.name
                    : collectionLabels[activeCollection]
              }
              collapsedCount={visibleGames.length}
              pgSync={pgSync}
              onSyncPgNow={handleSyncPgNow}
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
                <div key={`detail-${selectedGame.id}`} className="w-full">
                  <Suspense
                    fallback={
                      <div aria-busy="true" className="replay-detail-layout">
                        <div className="replay-detail-grid">
                          <div className="replay-skeleton-shimmer replay-detail-poster aspect-[2/3] rounded-[18px]" />
                          <div className="replay-detail-copy space-y-5">
                            <div className="replay-skeleton-shimmer h-4 w-1/3 rounded-md" />
                            <div className="replay-skeleton-shimmer h-10 w-2/3 rounded-lg" />
                            <div className="replay-skeleton-shimmer h-10 w-44 rounded-full" />
                            <div className="replay-skeleton-shimmer h-16 rounded-xl" />
                          </div>
                        </div>
                      </div>
                    }
                  >
                    <GameDetailView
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
                      onCelebrateAchievement={handleCelebrateAchievement}
                      onEdit={() => handleOpenEditGame(selectedGame)}
                      onRequestDelete={() => setDeleteTarget(selectedGame)}
                      communityEnabled={communityPref.enabled}
                      communityReviews={communityReviews}
                      communityLoading={communityLoading}
                      communityIsLive={isCommunityLive}
                      currentCommunityUid={currentCommunityUid}
                      onPublishCommunityReview={handlePublishCommunityReview}
                      onDeleteCommunityReview={handleDeleteCommunityReview}
                      onOpenGiftAnime={handleOpenGiftFromDetail}
                    />
                  </Suspense>
                </div>
              ) : communityOpen && communityPref.enabled ? (
                <div key="community-hub-view" className="w-full">
                  <Suspense
                    fallback={
                      <div
                        className="mx-auto max-w-[1200px] space-y-6 px-4 py-8 sm:px-7"
                        aria-busy="true"
                      >
                        <div className="replay-skeleton-shimmer h-14 w-2/3 rounded-xl" />
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                          <div className="replay-skeleton-shimmer h-36 rounded-2xl" />
                          <div className="replay-skeleton-shimmer h-36 rounded-2xl" />
                        </div>
                      </div>
                    }
                  >
                    <CommunityHubView
                      onBack={handleBackToLibrary}
                      currentUserUid={currentCommunityUid}
                      currentUserHandle={currentCommunityHandle}
                      isLiveCloud={isCommunityLive}
                      loading={communityLoading}
                      profiles={communityProfiles}
                      reviews={communityReviews}
                      receivedGifts={receivedGifts}
                      sentGifts={sentGifts}
                      initialTab={communityDeepLink?.tab ?? 'profiles'}
                      initialMemberHandle={communityDeepLink?.memberHandle ?? null}
                      onRefresh={() => void refreshCommunityData()}
                      onOpenGiftComposer={handleOpenGiftComposer}
                      onOpenGiftReveal={(gift) => setActiveGiftReveal(gift)}
                      onPreviewGiftReveal={handlePreviewGiftReveal}
                      onOpenSignIn={signInWithGoogle}
                    />
                  </Suspense>
                </div>
              ) : profileOpen ? (
                <ContextMenu key={`profile-${activeProfile.id}`}>
                  <ContextMenuTrigger asChild>
                    <div className="min-h-[calc(100dvh-68px)] w-full">
                      <Suspense
                        fallback={
                          <div
                            className="mx-auto max-w-[1120px] space-y-6 px-4 py-8 sm:px-7"
                            aria-busy="true"
                          >
                            <div className="replay-skeleton-shimmer h-44 w-full rounded-2xl" />
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                              <div className="replay-skeleton-shimmer h-28 rounded-xl" />
                              <div className="replay-skeleton-shimmer h-28 rounded-xl" />
                              <div className="replay-skeleton-shimmer h-28 rounded-xl" />
                            </div>
                          </div>
                        }
                      >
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
                          onCelebrateMilestone={handleCelebrateMilestone}
                        />
                      </Suspense>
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
                      <div
                        key={`library-stage-${activeMediaType}`}
                        className="replay-media-stage-enter mx-auto w-full min-h-[calc(100dvh-68px)] max-w-[1440px] px-4 sm:px-7 lg:px-8 pt-1 sm:pt-2 pb-28 lg:pb-16 space-y-5 sm:space-y-7"
                      >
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
                                  onValueChange={handlePlatformFilterChange}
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
                                  onValueChange={handleGenreFilterChange}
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
                                  onValueChange={handleSortByChange}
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

                  <LibraryContinueShelves
                    activeMediaType={activeMediaType}
                    activeCollection={activeCollection}
                    hasActiveCustomCollection={Boolean(activeCustomCollectionId)}
                    hasActiveSmartList={Boolean(activeSmartListId)}
                    hasActiveFilters={hasActiveFilters}
                    loading={loading}
                    showContinueShelf={uiPrefs.showContinueShelf}
                    enableQuickLook={uiPrefs.enableQuickLook}
                    driveIndexSnapshot={driveIndexSnapshot}
                    driveAvailableIds={driveAvailableIds}
                    driveUnlinkedAutoMatchCount={driveUnlinkedAutoMatchCount}
                    driveMatchesByItemId={driveMatchesByItemId}
                    continueWatchingAnime={continueWatchingAnime}
                    continuePlayingGames={continuePlayingGames}
                    animeBannerMap={animeBannerMap}
                    animeAiringMap={animeAiringMap}
                    activeSessionGameId={liveSession?.gameId ?? null}
                    onAutoLinkAllDriveMatches={handleAutoLinkAllDriveMatches}
                    onOpenDrivePreferences={handleOpenDrivePreferences}
                    onHideContinueShelf={handleHideContinueShelf}
                    onSelectItem={handleSelectGame}
                    onSetEpisodeProgress={handleSetEpisodeProgress}
                    onWatchDrive={handleWatchDriveItem}
                    onQuickLook={handleOpenQuickLook}
                    onStartSession={handleStartPlaySession}
                    onQuickProgress={handleQuickProgressItem}
                  />

                  {/* Library Grid / Loading / Empty State */}
                  {loading ? (
                    <LibraryLoadingSkeleton
                      gridDensity={uiPrefs.gridDensity}
                      sidebarCollapsed={sidebarCollapsed}
                    />
                  ) : visibleGames.length === 0 ? (
                    <LibraryEmptyState
                      activeMediaType={activeMediaType}
                      activeCollection={activeCollection}
                      activeCustomCollection={activeCustomCollection}
                      driveIndexSnapshot={driveIndexSnapshot}
                      hasActiveFilters={hasActiveFilters}
                      hasSearchOrFieldFilters={
                        searchQuery.trim() !== '' ||
                        platformFilter !== 'all' ||
                        genreFilter !== 'all'
                      }
                      onOpenDrivePreferences={handleOpenDrivePreferences}
                      onClearAllFilters={handleClearFilters}
                      onClearFieldFilters={handleClearFieldFilters}
                      onOpenCollectionPicker={setPickerCollectionId}
                      onOpenNewGame={handleOpenNewGame}
                    />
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
                        <div
                          ref={libraryStageRef}
                          data-virtualized={virtualWindow.isVirtualized ? 'true' : 'false'}
                        >
                          {virtualWindow.topSpacerPx > 0 && (
                            <div
                              aria-hidden="true"
                              style={{ height: `${virtualWindow.topSpacerPx}px` }}
                            />
                          )}
                          {windowedGames.map((game) => {
                            const itemMalId = extractMalIdFromExternalId(game.externalId);
                            const stableDriveMatch =
                              driveCardMatchesByItemId.get(game.id) ?? null;
                            return (
                              <GameListRow
                                key={game.id}
                                game={game}
                                malScore={itemMalId ? malScoresMap[itemMalId] ?? null : null}
                                highlightMalScore={sortBy === 'mal_score'}
                                driveMatch={stableDriveMatch}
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
                                    ? handleOpenQuickLook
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
                                onDragEndItem={handleDragEndLibraryItem}
                              />
                            );
                          })}
                          {virtualWindow.bottomSpacerPx > 0 && (
                            <div
                              aria-hidden="true"
                              style={{ height: `${virtualWindow.bottomSpacerPx}px` }}
                            />
                          )}
                        </div>
                      </section>
                    </div>
                  ) : (
                    <div
                      ref={libraryStageRef}
                      data-virtualized={virtualWindow.isVirtualized ? 'true' : 'false'}
                    >
                      {virtualWindow.topSpacerPx > 0 && (
                        <div
                          aria-hidden="true"
                          style={{ height: `${virtualWindow.topSpacerPx}px` }}
                        />
                      )}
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
                        {windowedGames.map((game, idx) => {
                          const itemMalId = extractMalIdFromExternalId(game.externalId);
                          const stableDriveMatch =
                            driveCardMatchesByItemId.get(game.id) ?? null;
                          const itemWatchDate =
                            animeWatchDatesByItemId.get(game.id) ?? null;
                          return (
                            <GameCard
                              key={game.id}
                              index={virtualWindow.startIndex + idx}
                              hasContinueShelf={hasMainContinueShelf}
                              game={game}
                              malScore={itemMalId ? malScoresMap[itemMalId] ?? null : null}
                              highlightMalScore={
                                sortBy === 'mal_score' || sortBy === 'rating'
                              }
                              watchDate={itemWatchDate}
                              driveMatch={stableDriveMatch}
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
                                  ? handleOpenQuickLook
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
                              onDragEndItem={handleDragEndLibraryItem}
                            />
                          );
                        })}
                      </section>
                      {virtualWindow.bottomSpacerPx > 0 && (
                        <div
                          aria-hidden="true"
                          style={{ height: `${virtualWindow.bottomSpacerPx}px` }}
                        />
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
          {updater.status === 'ready' && !hasBlockingOverlay && !updater.blocked.current &&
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
                  {t.updater.details}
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

        <Suspense fallback={null}>
          {updater.dialogOpen && (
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
              onDownload={() => void updater.downloadUpdate()}
              onExit={updater.onExit}
              setOnExit={updater.setOnExit}
              blocked={updater.blocked.current}
              onInstallUpdate={() => void updater.installUpdate()}
            />
          )}

          {formOpen && (
            <GameFormDialog
              open={formOpen}
              onOpenChange={setFormOpen}
              editingGame={editingGame}
              initialPreset={formPreset}
              defaultMediaType={activeMediaType}
              onSubmit={handleSaveForm}
            />
          )}

          {importExportOpen && (
            <ImportExportDialog
              open={importExportOpen}
              onOpenChange={setImportExportOpen}
              existingGames={games}
              defaultMediaType={activeMediaType}
              isSignedIn={Boolean(user)}
              onImportGames={importGames}
              onMalFavoritesImported={async (favorites, username) => {
                await handleApplyMalFavorites(favorites, username);
              }}
              onExportJson={exportLibraryJson}
              onExportCsv={exportLibraryCsv}
            />
          )}

          {profileHubOpen && (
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
          )}

          {onboardingOpen && (
            <OnboardingWizard
              open={onboardingOpen}
              activeProfile={activeProfile}
              initialPlayerPrefs={loadPlayerPreferences(undefined, activeProfile.id)}
              initialMediaHome={onboardingState.preferredMediaHome}
              initialTasteProfile={onboardingState.tasteProfile}
              initialCommunityEnabled={communityPref.enabled}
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
                if (typeof draft.communityEnabled === 'boolean') {
                  handleUpdateCommunityPref({ enabled: draft.communityEnabled });
                }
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
          )}

          {visualStudioOpen && (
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
          )}

          {quickDriveTarget && quickDriveContext && (
            <AnimeWatchDriveModal
              open={Boolean(quickDriveTarget)}
              onOpenChange={(open) => {
                if (!open) setQuickDriveTarget(null);
              }}
              animeKey={quickDriveContext.animeKey}
              animeTitle={quickDriveTarget.game.title}
              coverUrl={quickDriveTarget.game.coverUrl}
              backdropUrl={quickDriveContext.backdropUrl}
              summary={quickDriveTarget.game.notes || null}
              releaseYear={quickDriveTarget.game.releaseYear}
              rating={quickDriveTarget.game.rating}
              studio={quickDriveTarget.game.developer}
              genre={quickDriveTarget.game.genre}
              episodesWatched={quickDriveTarget.game.episodesWatched ?? 0}
              totalEpisodes={quickDriveTarget.game.totalEpisodes ?? null}
              linkedSource={quickDriveContext.linkedSource}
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
        </Suspense>

        {/* Global macOS Spotlight Command Palette (⌘K) */}
        <Suspense fallback={null}>
          {spotlightOpen && (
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
          )}

          {/* Editorial REPLAY Recap Studio & HD Video Exporter */}
          {recapOpen && (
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
          )}

          {/* macOS Desktop Keyboard Shortcuts Reference Sheet (?) */}
          {shortcutsOpen && (
            <KeyboardShortcutsDialog
              open={shortcutsOpen}
              onOpenChange={setShortcutsOpen}
            />
          )}

          {/* macOS System Settings Window (⌘,) */}
          {settingsOpen && (
            <SystemSettingsDialog
              updater={updater}
              open={settingsOpen}
              onOpenChange={setSettingsOpen}
              activeProfile={activeProfile}
              theme={theme}
              onSetTheme={handleSetThemeMode}
              reduceTransparency={reduceTransparency}
              onToggleReduceTransparency={toggleReduceTransparency}
              uiPrefs={uiPrefs}
              onUpdateUiPrefs={handleUpdateUiPrefs}
              communityPref={communityPref}
              onUpdateCommunityPref={handleUpdateCommunityPref}
              onOpenCommunityHub={handleOpenCommunity}
              onPreviewGiftReveal={handlePreviewGiftReveal}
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
          )}

          {/* Scoped Single-Anime Google Drive Gift Composer (Opt-in Community) */}
          {giftDialogState.open && (
            <SendAnimeGiftDialog
              open={giftDialogState.open}
              onOpenChange={(open) => {
                if (!open) {
                  handleCloseGiftComposer();
                }
              }}
              senderUid={currentCommunityUid}
              recipients={communityProfiles}
              initialRecipientUid={giftDialogState.recipientUid}
              giftableAnimes={giftableAnimes}
              initialAnimeKey={giftDialogState.animeKey}
              onSubmitGift={handleSubmitAnimeGift}
            />
          )}

          {/* Apple-Style Gift Reveal Ceremony Modal */}
          {activeGiftReveal && (
            <AppleGiftRevealModal
              open={Boolean(activeGiftReveal)}
              gift={activeGiftReveal}
              onClose={() => setActiveGiftReveal(null)}
              onMarkOpened={handleMarkGiftOpened}
              onAcceptGift={handleAcceptAnimeGift}
              onDeclineGift={handleDeclineAnimeGift}
              onWatchNow={handleWatchGiftedAnime}
            />
          )}

          {/* Finder-style Quick Look Floating Inspector (Space) */}
          {quickLookItem && (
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
          )}

          {/* macOS Finder / Apple Music Smart List Builder Dialog */}
          {smartListDialogOpen && (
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
          )}
        </Suspense>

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
        <Suspense fallback={null}>
          {quickSyncOpen && (
            <QuickSyncDialog
              open={quickSyncOpen}
              onOpenChange={setQuickSyncOpen}
              provider={quickSyncProvider}
              onProviderChange={setQuickSyncProvider}
              username={quickSyncUsername}
              onUsernameChange={setQuickSyncUsername}
              busy={quickSyncBusy}
              error={quickSyncError}
              onClearError={() => setQuickSyncError(null)}
              onSetError={setQuickSyncError}
              malOAuth={malOAuth}
              onConnectMalOAuth={handleConnectMalOAuth}
              onRunMalOAuthSync={handleRunMalOAuthSync}
              onRunQuickSync={handleRunQuickSync}
            />
          )}
        </Suspense>

        {/* Apple Music-style Library Picker for Custom Lists & AI Concierge */}
        <Suspense fallback={null}>
          {pickerCollectionId !== null && (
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
          )}

          {aiCuratorOpen && (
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
          )}
        </Suspense>

        {/* Floating Finder / Apple Photos Liquid Glass Batch Selection Bar */}
        <BatchSelectionBar
          selectedCount={selectedIds.size}
          totalVisibleCount={visibleGames.length}
          mediaType={activeMediaType}
          customCollections={mediaCustomCollections}
          onSelectAll={() =>
            setSelectedIds(new Set(visibleGames.map((item) => item.id)))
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

        {/* Apple Game Center / macOS Tahoe Trophy & Milestone Unlock Banner */}
        <TrophyUnlockBanner
          event={trophyBannerEvent}
          onDismiss={() => setTrophyBannerEvent(null)}
        />

        {/* Calm Offline Status Pill (shown only when navigator.onLine === false) */}
        <OfflineIndicator />

        {cinemaPreviewOpen && (
          <Suspense fallback={null}>
            <CinemaPreviewOverlay
              open={cinemaPreviewOpen}
              onClose={() => setCinemaPreviewOpen(false)}
              games={games}
              profileId={activeProfile.id}
              isPt={isPt}
              PlayerComponent={AnimeCinemaPlayer}
            />
          </Suspense>
        )}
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

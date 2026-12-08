import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowUpDown,
  Check,
  Cloud,
  EyeOff,
  HardDrive,
  LayoutGrid,
  Link2,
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
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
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
import { ProfileView } from '@/src/components/ProfileView';
import { ProfileSwitcherModal } from '@/src/components/ProfileSwitcherModal';
import { AnimeWatchDriveModal } from '@/src/components/AnimeWatchDriveModal';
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
import {
  loadAllLinkedDriveSourcesMap,
  loadDriveIndexSnapshot,
  matchAnimeToIndexedDriveFolderDetailed,
  saveDriveIndexSnapshot,
  type DriveAnimeMatchResult,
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
  type UserProfile,
} from '@/src/lib/profiles';
import {
  extractMalIdFromExternalId,
  fetchAnimeBannersBatch,
  fetchMalScoresBatch,
  getCachedAnimeAlternateTitlesMap,
  getCachedAnimeBannerMap,
  getCachedAnimeDetails,
  getCachedMalScoresMap,
} from '@/src/lib/anime-details-cache';
import {
  buildMediaWallpaperKey,
  getSelectedMediaWallpaperUrl,
} from '@/src/lib/wallpapers';
import { shouldShowCustomTrafficLights } from '@/src/lib/api';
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

function ReplayShell() {
  const { locale, t, format, translateGenre } = useI18n();
  const isPt = locale === 'pt-BR';
  const {
    theme,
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
    addGame,
    updateGame,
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
    const params = new URLSearchParams(window.location.search);
    return params.get('autostart') !== '1';
  });
  const [isStartupProfileGate, setIsStartupProfileGate] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return params.get('autostart') !== '1';
  });
  const [profileHubMode, setProfileHubMode] =
    useState<'switcher' | 'preferences'>('switcher');
  const [appNotice, setAppNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!appNotice) return;
    const timer = window.setTimeout(() => {
      setAppNotice(null);
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [appNotice]);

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
  const [animeBannerMap, setAnimeBannerMap] = useState<Record<string, string>>(
    () => getCachedAnimeBannerMap()
  );
  const [malScoresMap, setMalScoresMap] = useState<Record<string, number>>(() =>
    getCachedMalScoresMap()
  );

  const [selectedGameId, setSelectedGameId] = useState<number | null>(null);
  const [isDetailExiting, setIsDetailExiting] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [formPreset, setFormPreset] = useState<Partial<GameFormInput> | null>(null);
  const [importExportOpen, setImportExportOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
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

  // Apply active profile surface theme & TV focus dataset attributes
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.surfaceTheme = activeProfile.surfaceTheme;
    document.documentElement.dataset.tvMode = String(
      activeProfile.tvNavigationEnabled
    );
  }, [activeProfile.surfaceTheme, activeProfile.tvNavigationEnabled]);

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
    return {
      activeProfileId: activeProfile.id,
      profiles,
      favoriteCharactersByProfile,
      driveLinks,
      driveIndexByProfile,
    };
  }, [profiles, activeProfile.id, favoriteCharacters, driveIndexSnapshot]);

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
        if (!cancelled) {
          cloudWorkspaceReadyRef.current = uid;
        }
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
        .then(() => {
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
    buildLocalCloudWorkspaceSnapshot,
  ]);

  // Auto-dismiss transient app notices
  useEffect(() => {
    if (!appNotice) return;
    const timer = window.setTimeout(() => setAppNotice(null), 4200);
    return () => window.clearTimeout(timer);
  }, [appNotice]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === '\\') {
        e.preventDefault();
        setSidebarCollapsed((prev) => !prev);
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setProfileHubMode('switcher');
        setProfileHubOpen(true);
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSelectedGameId(null);
        setProfileOpen(false);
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
        setProfileOpen(false);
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

  // Compute Google Drive streaming matches across all anime items (explicit links + lexical/alias root-index matches)
  const driveMatchesByItemId = useMemo(() => {
    void driveLinkVersion;
    const explicitLinks = loadAllLinkedDriveSourcesMap();
    const alternateTitlesMap = getCachedAnimeAlternateTitlesMap();
    const matches = new Map<
      number,
      {
        animeDriveKey: string;
        folderId: string;
        folderName: string;
        score: number;
        matchKind: DriveAnimeMatchResult['matchKind'] | 'linked';
        isExplicitlyLinked: boolean;
      }
    >();

    for (const item of games) {
      if (getItemMediaType(item) !== 'anime') continue;
      const malId = extractMalIdFromExternalId(item.externalId);
      const animeDriveKey = malId ? `mal-${malId}` : `item-${item.id}`;
      const explicit = explicitLinks.get(animeDriveKey);
      if (explicit) {
        matches.set(item.id, {
          animeDriveKey,
          folderId: explicit.id,
          folderName: explicit.name,
          score: 1,
          matchKind: 'linked',
          isExplicitlyLinked: true,
        });
        continue;
      }
      if (!driveIndexSnapshot || driveIndexSnapshot.folders.length === 0) {
        continue;
      }
      const altTitles = malId ? alternateTitlesMap[malId] : undefined;
      const detailed = matchAnimeToIndexedDriveFolderDetailed(
        item.title,
        driveIndexSnapshot,
        altTitles
      );
      if (detailed) {
        matches.set(item.id, {
          animeDriveKey,
          folderId: detailed.source.id,
          folderName: detailed.source.name,
          score: detailed.score,
          matchKind: detailed.matchKind,
          isExplicitlyLinked: false,
        });
      }
    }
    return matches;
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
      setAppNotice(
        isPt
          ? `${linkedCount} ${linkedCount === 1 ? 'anime vinculado' : 'animes vinculados'} automaticamente ao Google Drive.`
          : `Auto-linked ${linkedCount} anime ${linkedCount === 1 ? 'folder' : 'folders'} from Google Drive.`
      );
    }
  }, [driveMatchesByItemId, isPt]);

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
      setAppNotice(
        isPt
          ? `Pasta do Drive desvinculada de ${game.title}.`
          : `Unlinked Google Drive folder from ${game.title}.`
      );
    },
    [isPt]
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

  const visibleGames = useMemo(
    () =>
      filterAndSortGames(mediaScopedItems, {
        collection: activeCollection,
        query: searchQuery,
        platform: platformFilter,
        genre: genreFilter,
        sortBy,
        mediaType: activeMediaType,
        malScores: activeMediaType === 'anime' ? malScoresMap : undefined,
        driveAvailableIds:
          activeMediaType === 'anime' ? driveAvailableIds : undefined,
      }),
    [
      mediaScopedItems,
      activeCollection,
      searchQuery,
      platformFilter,
      genreFilter,
      sortBy,
      activeMediaType,
      malScoresMap,
      driveAvailableIds,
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
    activeCollection !== 'all';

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

  const handleToggleFavoriteItem = useCallback(
    (item: GameItem) => {
      if (!item.isFavorite && !canAddFavoriteAnime(games, item)) {
        setAppNotice(
          isPt
            ? `Máximo de ${MAX_MAL_FAVORITE_ANIME} animes favoritos (padrão MyAnimeList). Remova um para adicionar outro.`
            : `Maximum of ${MAX_MAL_FAVORITE_ANIME} favorite anime (MyAnimeList standard). Remove one to add another.`
        );
        return;
      }
      void updateGame(item.id, { isFavorite: !item.isFavorite });
    },
    [games, updateGame, isPt]
  );

  const handleToggleFavoriteCharacter = useCallback(
    (character: FavoriteCharacterItem) => {
      setFavoriteCharacters((prev) => {
        const result = toggleFavoriteCharacter(prev, character);
        if (result.limitReached) {
          setAppNotice(
            isPt
              ? `Máximo de ${MAX_MAL_FAVORITE_CHARACTERS} personagens favoritos (padrão MyAnimeList).`
              : `Maximum of ${MAX_MAL_FAVORITE_CHARACTERS} favorite characters (MyAnimeList standard).`
          );
          return prev;
        }
        return saveFavoriteCharacters(result.next, activeProfile.id);
      });
    },
    [activeProfile.id, isPt]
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
      setAppNotice(
        isPt
          ? `Papel de parede aplicado ao perfil ${activeProfile.name}.`
          : `Wallpaper applied to ${activeProfile.name} profile.`
      );
    },
    [activeProfile.id, activeProfile.name, handleUpdateProfile, isPt]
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
    setActiveCollection(collection);
    setProfileOpen(false);
    setIsDetailExiting(false);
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
            />

          <main className="flex-1 [overflow-anchor:none]">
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
                  onEdit={() => handleOpenEditGame(selectedGame)}
                  onRequestDelete={() => setDeleteTarget(selectedGame)}
                />
              ) : profileOpen ? (
                <ProfileView
                  key={`profile-${activeProfile.id}`}
                  onBack={handleCloseProfile}
                  user={user}
                  activeProfile={activeProfile}
                  allItems={games}
                  favoriteCharacters={favoriteCharacters}
                  driveAvailableAnimeCount={driveAvailableIds.size}
                  driveRootFolderName={driveIndexSnapshot?.rootFolderName ?? null}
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
                  initialCharacterId={profileInitialCharacterId}
                  onConsumeInitialCharacter={() =>
                    setProfileInitialCharacterId(null)
                  }
                />
              ) : null}
            </AnimatePresence>

            <motion.div
              hidden={isLibraryHidden}
              aria-hidden={isLibraryHidden || undefined}
              initial={false}
              animate={
                isLibraryHidden
                  ? { opacity: 0, scale: 0.988, y: 10 }
                  : { opacity: 1, scale: 1, y: 0 }
              }
              transition={{ duration: 0.24, ease: APPLE_EASE }}
              style={{ transformOrigin: '50% 180px' }}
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
                    !hasActiveFilters &&
                    !loading &&
                    continueWatchingAnime.length > 0 && (
                      <section
                        aria-label={
                          isPt ? 'Continuar assistindo' : 'Continue Watching'
                        }
                        data-testid="continue-watching-shelf"
                        className="space-y-3.5"
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <h2 className="apple-display text-[17px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                            {isPt ? 'Continuar assistindo' : 'Continue Watching'}
                          </h2>
                          {driveIndexSnapshot && (
                            <span className="text-[12px] text-[var(--text-tertiary)]">
                              Drive · {driveIndexSnapshot.rootFolderName}
                            </span>
                          )}
                        </div>
                        <div className="flex gap-4 overflow-x-auto no-scrollbar pb-1">
                          {continueWatchingAnime.map((anime) => {
                            const watched = anime.episodesWatched ?? 0;
                            const total = anime.totalEpisodes ?? null;
                            const pct =
                              total && total > 0
                                ? Math.min(100, Math.round((watched / total) * 100))
                                : 0;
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
                            const nextEp = total
                              ? Math.min(watched + 1, total)
                              : watched + 1;

                            return (
                              <button
                                key={anime.id}
                                type="button"
                                onClick={() => handleSelectGame(anime)}
                                data-testid={`continue-watching-card-${anime.id}`}
                                className="group flex w-[248px] sm:w-[272px] shrink-0 flex-col gap-2 text-left cursor-pointer focus-visible:outline-none"
                              >
                                <div className="relative aspect-video w-full overflow-hidden rounded-[14px] bg-[var(--bg-subtle)] ring-1 ring-inset ring-[var(--cover-ring)] shadow-[0_6px_20px_rgba(0,0,0,0.16)] transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] group-hover:scale-[1.018] group-active:scale-[0.985]">
                                  {widescreenArt ? (
                                    <img
                                      src={widescreenArt}
                                      alt={anime.title}
                                      loading="lazy"
                                      referrerPolicy="no-referrer"
                                      data-art-kind="widescreen"
                                      className="h-full w-full object-cover object-center"
                                    />
                                  ) : anime.coverUrl ? (
                                    <img
                                      src={anime.coverUrl}
                                      alt={anime.title}
                                      loading="lazy"
                                      referrerPolicy="no-referrer"
                                      data-art-kind="fallback-crop"
                                      className="h-full w-full object-cover object-[center_22%] scale-[1.03]"
                                    />
                                  ) : null}

                                  {/* Subtle cinema bottom scrim for progress bar legibility */}
                                  <div
                                    aria-hidden="true"
                                    className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-12 bg-gradient-to-t from-black/70 via-black/25 to-transparent"
                                  />

                                  {/* Sleek Apple TV+ bottom inner progress bar */}
                                  {total && total > 0 && (
                                    <div className="pointer-events-none absolute inset-x-3 bottom-2.5 z-30 h-[3px] overflow-hidden rounded-full bg-white/25">
                                      <div
                                        className="h-full rounded-full bg-white transition-[width] duration-300"
                                        style={{ width: `${Math.max(pct, watched > 0 ? 4 : 0)}%` }}
                                      />
                                    </div>
                                  )}
                                </div>

                                <div className="min-w-0 px-0.5 space-y-0.5">
                                  <p className="truncate text-[13.5px] font-medium leading-snug text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                                    {anime.title}
                                  </p>
                                  <p className="text-[12px] text-[var(--text-secondary)] tabular-nums">
                                    {total
                                      ? isPt
                                        ? `Episódio ${nextEp} · ${watched}/${total}`
                                        : `Episode ${nextEp} · ${watched}/${total}`
                                      : isPt
                                        ? `Episódio ${nextEp}`
                                        : `Episode ${nextEp}`}
                                  </p>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </section>
                    )}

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
                              onRequestDelete={handleRequestDeleteItem}
                              onFilterPlatform={handleFilterPlatform}
                              onFilterGenre={handleFilterGenre}
                              onManageDriveFolder={
                                isAnimeMedia ? handleManageDriveFolder : undefined
                              }
                              onUnlinkDriveFolder={
                                isAnimeMedia ? handleUnlinkDriveFolder : undefined
                              }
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
                              onRequestDelete={handleRequestDeleteItem}
                              onFilterPlatform={handleFilterPlatform}
                              onFilterGenre={handleFilterGenre}
                              onManageDriveFolder={
                                isAnimeMedia ? handleManageDriveFolder : undefined
                              }
                              onUnlinkDriveFolder={
                                isAnimeMedia ? handleUnlinkDriveFolder : undefined
                              }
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
                        <ContextMenuShortcut>⌘\</ContextMenuShortcut>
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
          onApplyMalFavorites={handleApplyMalFavorites}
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
                setAppNotice(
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
        {/* Floating Apple Liquid Glass Toast Notification (never overlaps top nav) */}
        <AnimatePresence>
          {appNotice && (
            <motion.div
              key="app-floating-toast"
              role="status"
              aria-live="polite"
              data-testid="app-floating-toast"
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.97 }}
              transition={{ duration: 0.22, ease: APPLE_EASE }}
              className="fixed bottom-6 left-1/2 z-[120] -translate-x-1/2 pointer-events-auto max-w-[calc(100vw-2rem)]"
            >
              <div className="replay-glass-popover flex items-center gap-2.5 rounded-full px-4 py-2.5 text-[13px] font-medium text-[var(--text-primary)]">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-white">
                  <Check className="h-3 w-3" strokeWidth={2.75} />
                </span>
                <span className="truncate">{appNotice}</span>
                <button
                  type="button"
                  onClick={() => setAppNotice(null)}
                  aria-label={t.library.closeNotice}
                  className="ml-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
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

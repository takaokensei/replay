import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Check,
  ChevronRight,
  Compass,
  Folder,
  FolderOpen,
  Gamepad2,
  HardDrive,
  Heart,
  Languages,
  Laptop,
  Loader2,
  Monitor,
  Moon,
  Palette,
  Pencil,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Smartphone,
  Subtitles,
  Sun,
  Trash2,
  Tv,
  User as UserIcon,
  X,
} from 'lucide-react';
import { Button } from '@/src/components/ui/button';
import {
  ProfileEditorSheet,
  type ProfileEditorDraft,
} from '@/src/components/ProfileEditorSheet';
import { useAuth } from '@/src/hooks/useAuth';
import { useI18n } from '@/src/hooks/useI18n';
import type { ThemeMode, ThemeTransitionOrigin } from '@/src/hooks/useTheme';
import { buildApiUrl } from '@/src/lib/api';
import {
  buildDriveIndexSnapshot,
  loadAllLinkedDriveSourcesMap,
  resolveDriveMatchesForLibrary,
  type DriveIndexSnapshot,
} from '@/src/lib/drive-indexer';
import { getItemMediaType, type GameItem } from '@/src/lib/games-logic';
import {
  GoogleDriveAuthExpiredError,
  listDriveSubfolders,
  type GoogleDriveItem,
} from '@/src/lib/google-drive';
import type {
  FavoriteCharacterItem,
  MalFavoritesSyncPayload,
} from '@/src/lib/mal-favorites';
import {
  loadPlayerPreferences,
  savePlayerPreferences,
  SEEK_INTERVAL_OPTIONS,
  SUBTITLE_COLOR_HEX_MAP,
  SUBTITLE_COLOR_OPTIONS,
  SUBTITLE_FONT_CSS_MAP,
  SUBTITLE_FONT_OPTIONS,
  SUBTITLE_POSITION_OPTIONS,
  SUBTITLE_SIZE_OPTIONS,
  SUBTITLE_STYLE_OPTIONS,
  type PlayerPreferences,
  type SeekIntervalSeconds,
  type SubtitleBottomPosition,
  type SubtitleFontSize,
  type SubtitleTextColor,
  type SubtitleVisualStyle,
} from '@/src/lib/player-prefs';
import {
  createNewUserProfile,
  getProfileInitials,
  getWallpaperPresetCss,
  MAX_PROFILES,
  PROFILE_AVATAR_PRESETS,
  PROFILE_WALLPAPER_PRESETS,
  type ProfileSurfaceTheme,
  type UserProfile,
} from '@/src/lib/profiles';
import {
  getAllCachedAnimeBanners,
  getAllCachedAnimeCharacters,
} from '@/src/lib/anime-details-cache';
import {
  collectReusableLibraryWallpapers,
  type MediaWallpaperItem,
} from '@/src/lib/wallpapers';
import { cn } from '@/src/lib/utils';

const EASE_OUT = [0.23, 1, 0.32, 1] as const;

export type ProfileHubMode = 'switcher' | 'preferences' | 'create-profile' | 'edit-profile';
type PreferencesTab = 'profile' | 'appearance' | 'playback' | 'platforms';

interface ProfileSwitcherModalProps {
  open: boolean;
  initialMode: 'switcher' | 'preferences';
  isStartupLaunch?: boolean;
  onClose: () => void;
  profiles: UserProfile[];
  activeProfile: UserProfile;
  allItems: GameItem[];
  favoriteCharacters: FavoriteCharacterItem[];
  googlePhotoUrl?: string | null;
  driveIndexSnapshot: DriveIndexSnapshot | null;
  theme: ThemeMode;
  onToggleTheme: (origin?: ThemeTransitionOrigin) => void;
  reduceTransparency: boolean;
  onToggleReduceTransparency: () => void;
  onSelectProfile: (profileId: string) => void;
  onCreateProfile: (profile: UserProfile) => void;
  onUpdateProfile: (profileId: string, patch: Partial<UserProfile>) => void;
  onDeleteProfile: (profileId: string) => void;
  onSaveDriveIndex: (snapshot: DriveIndexSnapshot | null) => void;
  onOpenOnboarding?: () => void;
  onApplyMalFavorites: (
    payload: MalFavoritesSyncPayload,
    username: string
  ) => Promise<{ matchedAnime: number; charactersCount: number }>;
}

const SURFACE_THEME_META: Array<{
  id: ProfileSurfaceTheme;
  label: string;
  descPt: string;
  descEn: string;
  lightSwatches: [string, string, string];
  darkSwatches: [string, string, string];
}> = [
  {
    id: 'tahoe',
    label: 'macOS Tahoe',
    descPt: 'Neutro limpo com vidro translúcido',
    descEn: 'Clean neutral surfaces with Liquid Glass',
    lightSwatches: ['#ffffff', '#f5f5f7', '#007aff'],
    darkSwatches: ['#1c1c1e', '#252528', '#0a84ff'],
  },
  {
    id: 'midnight',
    label: 'Midnight Graphite',
    descPt: 'Grafite profundo para sessões noturnas',
    descEn: 'Deep studio graphite for cinema viewing',
    lightSwatches: ['#f8f9fb', '#eff1f5', '#007aff'],
    darkSwatches: ['#141518', '#1c1d21', '#0a84ff'],
  },
  {
    id: 'nord',
    label: 'Nordic Slate',
    descPt: 'Cinza ardósia frio e equilibrado',
    descEn: 'Cool balanced slate-gray palette',
    lightSwatches: ['#f7f9fb', '#edf1f6', '#007aff'],
    darkSwatches: ['#1e232c', '#252b36', '#0a84ff'],
  },
  {
    id: 'stone',
    label: 'Warm Stone',
    descPt: 'Pedra neutra quente de baixo cansaço visual',
    descEn: 'Warm neutral stone for low eye strain',
    lightSwatches: ['#faf9f7', '#f2f0ec', '#007aff'],
    darkSwatches: ['#1d1c1a', '#262522', '#0a84ff'],
  },
];

function getAvatarPreset(presetId: string) {
  return (
    PROFILE_AVATAR_PRESETS.find((p) => p.id === presetId) ??
    PROFILE_AVATAR_PRESETS[0]
  );
}

export function ProfileAvatarBadge({
  profile,
  size = 'md',
  className,
}: {
  profile: UserProfile;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}) {
  const preset = getAvatarPreset(profile.avatarPreset);
  const sizeClass =
    size === 'xs'
      ? 'h-6 w-6 text-[10px]'
      : size === 'sm'
        ? 'h-8 w-8 text-[12px]'
        : size === 'md'
          ? 'h-11 w-11 text-[15px]'
          : size === 'lg'
            ? 'h-16 w-16 text-[20px]'
            : 'h-24 w-24 sm:h-28 sm:w-28 text-[28px]';

  if (profile.avatarUrl) {
    return (
      <span
        className={cn(
          'relative flex shrink-0 overflow-hidden rounded-full bg-[var(--bg-subtle)] ring-1 ring-inset ring-white/15',
          sizeClass,
          className
        )}
      >
        <img
          src={profile.avatarUrl}
          alt={profile.name}
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover object-top"
        />
      </span>
    );
  }

  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center rounded-full font-semibold tracking-tight select-none ring-1 ring-inset ring-white/15',
        sizeClass,
        className
      )}
      style={{ backgroundColor: preset.bg, color: preset.fg }}
    >
      {getProfileInitials(profile.name)}
    </span>
  );
}

export function ProfileSwitcherModal({
  open,
  initialMode,
  isStartupLaunch = false,
  onClose,
  profiles,
  activeProfile,
  allItems,
  favoriteCharacters,
  googlePhotoUrl = null,
  driveIndexSnapshot,
  theme,
  onToggleTheme,
  reduceTransparency,
  onToggleReduceTransparency,
  onSelectProfile,
  onCreateProfile,
  onUpdateProfile,
  onDeleteProfile,
  onSaveDriveIndex,
  onOpenOnboarding,
  onApplyMalFavorites,
}: ProfileSwitcherModalProps) {
  const { locale } = useI18n();
  const isPt = locale === 'pt-BR';
  const prefersReducedMotion = useReducedMotion();
  const { driveAccessToken, connectGoogleDrive, clearDriveAccessToken } =
    useAuth();

  const [mode, setMode] = useState<ProfileHubMode>(initialMode);
  const [editorReturnMode, setEditorReturnMode] = useState<'switcher' | 'preferences'>('switcher');
  const [preferencesReturnTarget, setPreferencesReturnTarget] = useState<'switcher' | 'close'>(
    initialMode === 'switcher' ? 'switcher' : 'close'
  );
  const [activeTab, setActiveTab] = useState<PreferencesTab>('profile');
  const [editingProfileId, setEditingProfileId] = useState<string>(
    activeProfile.id
  );
  const [focusedSwitcherIndex, setFocusedSwitcherIndex] = useState(0);
  const [selectingProfileId, setSelectingProfileId] = useState<string | null>(null);
  const selectTimerRef = useRef<number | null>(null);

  // Editable profile fields (synced to editingProfile)
  const editingProfile = useMemo(
    () => profiles.find((p) => p.id === editingProfileId) ?? activeProfile,
    [profiles, editingProfileId, activeProfile]
  );

  const [malUsernameDraft, setMalUsernameDraft] = useState(
    editingProfile.malUsername ?? ''
  );

  // MAL Favorites Sync state
  const [syncingMal, setSyncingMal] = useState(false);
  const [malSyncStatus, setMalSyncStatus] = useState<string | null>(null);
  const [malSyncError, setMalSyncError] = useState<string | null>(null);

  // Google Drive Root Folder Browser + Auto-Indexer state
  const [driveBrowserOpen, setDriveBrowserOpen] = useState(false);
  const [driveConnecting, setDriveConnecting] = useState(false);
  const [driveLoadingFolders, setDriveLoadingFolders] = useState(false);
  const [driveIndexing, setDriveIndexing] = useState(false);
  const [driveFolderBreadcrumbs, setDriveFolderBreadcrumbs] = useState<
    Array<{ id: string | null; name: string }>
  >([]);
  const [driveSubfolders, setDriveSubfolders] = useState<GoogleDriveItem[]>([]);
  const [driveError, setDriveError] = useState<string | null>(null);

  // Per-profile Player & Subtitle preferences
  const [playerPrefs, setPlayerPrefs] = useState<PlayerPreferences>(() =>
    loadPlayerPreferences(undefined, activeProfile.id)
  );

  const titleByMalId = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of allItems) {
      const m = item.externalId?.match(/^mal:(\d+)$/);
      if (m) map.set(m[1], item.title);
    }
    return map;
  }, [allItems]);

  const reusableGalleryWallpapers = useMemo<MediaWallpaperItem[]>(() => {
    if (!open) return [];
    const cachedBanners: MediaWallpaperItem[] = getAllCachedAnimeBanners().map(
      (b) => ({
        id: `cached-banner-${b.malId}`,
        url: b.url,
        label: titleByMalId.get(b.malId) ?? b.label,
        source: 'anilist',
        mediaTitle: titleByMalId.get(b.malId) ?? b.label,
        aspect: 'wide',
      })
    );
    return collectReusableLibraryWallpapers(cachedBanners);
  }, [open, titleByMalId, editingProfile.wallpaperUrl]);

  const cachedAnimeCharacters = useMemo(() => {
    if (!open) return [];
    return getAllCachedAnimeCharacters(titleByMalId);
  }, [open, titleByMalId]);

  const triggerSelectProfile = useCallback(
    (profileId: string) => {
      if (selectingProfileId) return;
      if (prefersReducedMotion) {
        onSelectProfile(profileId);
        onClose();
        return;
      }
      setSelectingProfileId(profileId);
      if (selectTimerRef.current !== null) {
        window.clearTimeout(selectTimerRef.current);
      }
      selectTimerRef.current = window.setTimeout(() => {
        selectTimerRef.current = null;
        onSelectProfile(profileId);
        onClose();
      }, 150);
    },
    [selectingProfileId, prefersReducedMotion, onSelectProfile, onClose]
  );

  // Clear pending transition timeout on unmount
  useEffect(() => {
    return () => {
      if (selectTimerRef.current !== null) {
        window.clearTimeout(selectTimerRef.current);
      }
    };
  }, []);

  const wasOpenRef = useRef(false);

  // Sync modal state only on false -> true open transition (never wipe status when profiles mutate)
  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!justOpened) return;
    setMode(initialMode);
    setEditorReturnMode(initialMode);
    setPreferencesReturnTarget(initialMode === 'switcher' ? 'switcher' : 'close');
    setEditingProfileId(activeProfile.id);
    setSelectingProfileId(null);
    setMalSyncStatus(null);
    setMalSyncError(null);
    setDriveError(null);
    setDriveBrowserOpen(false);
    const activeIdx = profiles.findIndex((p) => p.id === activeProfile.id);
    setFocusedSwitcherIndex(activeIdx >= 0 ? activeIdx : 0);
  }, [open, initialMode, activeProfile.id, profiles]);

  // Lock background library scroll while modal is open
  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const html = document.documentElement;
    const body = document.body;
    const prevHtmlOverflow = html.style.overflow;
    const prevBodyOverflow = body.style.overflow;
    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    return () => {
      html.style.overflow = prevHtmlOverflow;
      body.style.overflow = prevBodyOverflow;
    };
  }, [open]);

  // Sync drafts when editingProfile changes
  useEffect(() => {
    setMalUsernameDraft(editingProfile.malUsername ?? '');
    setPlayerPrefs(loadPlayerPreferences(undefined, editingProfile.id));
  }, [editingProfile]);

  const handleClosePreferences = useCallback(() => {
    if (preferencesReturnTarget === 'switcher') {
      setMode('switcher');
      return;
    }
    onClose();
  }, [preferencesReturnTarget, onClose]);

  // Keyboard & Android TV D-Pad navigation
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (mode === 'create-profile' || mode === 'edit-profile') {
          setMode(editorReturnMode);
          return;
        }
        if (mode === 'preferences') {
          handleClosePreferences();
          return;
        }
        if (mode === 'switcher' && isStartupLaunch) {
          return;
        }
        onClose();
        return;
      }

      if (mode === 'switcher') {
        const totalSlots =
          profiles.length + (profiles.length < MAX_PROFILES ? 1 : 0);
        if (event.key === 'ArrowRight') {
          event.preventDefault();
          setFocusedSwitcherIndex((prev) => (prev + 1) % totalSlots);
        } else if (event.key === 'ArrowLeft') {
          event.preventDefault();
          setFocusedSwitcherIndex(
            (prev) => (prev - 1 + totalSlots) % totalSlots
          );
        } else if (event.key === 'Enter') {
          const target = event.target as HTMLElement | null;
          if (target && (target.tagName === 'BUTTON' || target.tagName === 'INPUT')) {
            return;
          }
          event.preventDefault();
          if (focusedSwitcherIndex < profiles.length) {
            triggerSelectProfile(profiles[focusedSwitcherIndex].id);
          } else {
            setEditorReturnMode('switcher');
            setMode('create-profile');
          }
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    open,
    mode,
    editorReturnMode,
    isStartupLaunch,
    handleClosePreferences,
    profiles,
    focusedSwitcherIndex,
    triggerSelectProfile,
    onClose,
  ]);

  const previewProfile =
    mode === 'switcher'
      ? profiles[focusedSwitcherIndex] ?? activeProfile
      : editingProfile;

  const backdropKey = previewProfile.wallpaperUrl
    ? `url:${previewProfile.wallpaperUrl.slice(0, 96)}`
    : `preset:${previewProfile.wallpaperPreset}`;

  const animeItems = useMemo(
    () => allItems.filter((item) => getItemMediaType(item) === 'anime'),
    [allItems]
  );

  const matchedIndexedAnimeCount = useMemo(() => {
    if (!driveIndexSnapshot) return 0;
    const explicitLinks = loadAllLinkedDriveSourcesMap();
    return resolveDriveMatchesForLibrary(
      animeItems,
      driveIndexSnapshot,
      explicitLinks
    ).size;
  }, [animeItems, driveIndexSnapshot]);

  const updatePlayerPref = useCallback(
    <K extends keyof PlayerPreferences>(key: K, value: PlayerPreferences[K]) => {
      const next = savePlayerPreferences(
        { [key]: value },
        undefined,
        editingProfile.id
      );
      setPlayerPrefs(next);
    },
    [editingProfile.id]
  );

  const handleSaveEditorDraft = (draft: ProfileEditorDraft) => {
    if (mode === 'create-profile') {
      if (profiles.length >= MAX_PROFILES) return;
      const created = createNewUserProfile(
        {
          name: draft.name,
          avatarUrl: draft.avatarUrl,
          avatarPreset: draft.avatarPreset,
          wallpaperUrl: draft.wallpaperUrl,
          wallpaperPreset: draft.wallpaperPreset,
          surfaceTheme: draft.surfaceTheme,
        },
        profiles
      );
      onCreateProfile(created);
      setEditingProfileId(created.id);
      setFocusedSwitcherIndex(profiles.length);
      setMode(editorReturnMode);
    } else {
      onUpdateProfile(editingProfile.id, {
        name: draft.name,
        avatarUrl: draft.avatarUrl,
        avatarPreset: draft.avatarPreset,
        wallpaperUrl: draft.wallpaperUrl,
        wallpaperPreset: draft.wallpaperPreset,
      });
      setMode(editorReturnMode);
    }
  };

  const handleSyncMalFavorites = async (e: React.FormEvent) => {
    e.preventDefault();
    const username = malUsernameDraft.trim();
    if (!username) return;
    setSyncingMal(true);
    setMalSyncError(null);
    setMalSyncStatus(null);
    try {
      const res = await fetch(buildApiUrl('/api/mal/favorites'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        favorites?: MalFavoritesSyncPayload;
        anime?: MalFavoritesSyncPayload['anime'];
        characters?: MalFavoritesSyncPayload['characters'];
        error?: string;
      };
      const resolvedFavorites: MalFavoritesSyncPayload | null =
        data.favorites ??
        (Array.isArray(data.anime) && Array.isArray(data.characters)
          ? { anime: data.anime, characters: data.characters }
          : null);
      if (!res.ok || !resolvedFavorites) {
        throw new Error(
          data.error ||
            (isPt
              ? 'Não foi possível sincronizar os favoritos do MyAnimeList.'
              : 'Could not sync MyAnimeList favorites.')
        );
      }
      const applied = await onApplyMalFavorites(resolvedFavorites, username);
      if (
        resolvedFavorites.anime.length === 0 &&
        resolvedFavorites.characters.length === 0
      ) {
        setMalSyncStatus(
          isPt
            ? `Nenhum favorito público encontrado em "${username}".`
            : `No public favorites found for "${username}".`
        );
      } else {
        const totalMalAnime = resolvedFavorites.anime.length;
        const animeSummary =
          totalMalAnime > 0
            ? isPt
              ? `${applied.matchedAnime} de ${totalMalAnime} animes na biblioteca`
              : `${applied.matchedAnime} of ${totalMalAnime} anime matched`
            : isPt
              ? '0 animes favoritos no MAL'
              : '0 favorite anime on MAL';
        const charSummary = isPt
          ? `${applied.charactersCount} personagens`
          : `${applied.charactersCount} characters`;
        setMalSyncStatus(`${animeSummary} · ${charSummary}`);
      }
    } catch (err: unknown) {
      setMalSyncError(
        err instanceof Error
          ? err.message
          : isPt
            ? 'Falha ao consultar o MyAnimeList.'
            : 'Failed to fetch MyAnimeList favorites.'
      );
    } finally {
      setSyncingMal(false);
    }
  };

  const loadDriveFolders = useCallback(
    async (parentId: string | null) => {
      if (!driveAccessToken) return;
      setDriveLoadingFolders(true);
      setDriveError(null);
      try {
        const items = await listDriveSubfolders(driveAccessToken, parentId);
        setDriveSubfolders(items);
      } catch (err: unknown) {
        if (err instanceof GoogleDriveAuthExpiredError) {
          clearDriveAccessToken();
          setDriveError(
            isPt
              ? 'Sessão do Google Drive expirou. Conecte novamente.'
              : 'Google Drive session expired. Please reconnect.'
          );
        } else {
          setDriveError(
            isPt
              ? 'Não foi possível listar pastas do Google Drive.'
              : 'Could not list Google Drive folders.'
          );
        }
      } finally {
        setDriveLoadingFolders(false);
      }
    },
    [driveAccessToken, clearDriveAccessToken, isPt]
  );

  const handleOpenDriveRootBrowser = async () => {
    setDriveError(null);
    let token = driveAccessToken;
    if (!token) {
      setDriveConnecting(true);
      try {
        token = await connectGoogleDrive();
      } catch {
        setDriveError(
          isPt
            ? 'Falha ao conectar com o Google Drive.'
            : 'Failed to connect Google Drive.'
        );
      } finally {
        setDriveConnecting(false);
      }
    }
    if (!token) return;
    setDriveBrowserOpen(true);
    setDriveFolderBreadcrumbs([]);
    setDriveLoadingFolders(true);
    try {
      const items = await listDriveSubfolders(token, null);
      setDriveSubfolders(items);
    } catch {
      setDriveError(
        isPt
          ? 'Não foi possível abrir o Google Drive.'
          : 'Could not open Google Drive.'
      );
    } finally {
      setDriveLoadingFolders(false);
    }
  };

  const handleSelectAndIndexDriveRoot = async (folder: {
    id: string;
    name: string;
  }) => {
    if (!driveAccessToken) return;
    setDriveIndexing(true);
    setDriveError(null);
    try {
      const childFolders = await listDriveSubfolders(
        driveAccessToken,
        folder.id
      );
      const snapshot = buildDriveIndexSnapshot(
        folder.id,
        folder.name,
        childFolders
      );
      onUpdateProfile(editingProfile.id, {
        driveRootFolderId: folder.id,
        driveRootFolderName: folder.name,
      });
      onSaveDriveIndex(snapshot);
      setDriveBrowserOpen(false);
    } catch (err: unknown) {
      if (err instanceof GoogleDriveAuthExpiredError) {
        clearDriveAccessToken();
      }
      setDriveError(
        isPt
          ? 'Falha ao indexar subpastas desta pasta.'
          : 'Failed to index subfolders inside this folder.'
      );
    } finally {
      setDriveIndexing(false);
    }
  };

  const subtitlePreviewFontSize =
    playerPrefs.subtitleSize === 'small'
      ? 'text-[14px]'
      : playerPrefs.subtitleSize === 'large'
        ? 'text-[21px]'
        : playerPrefs.subtitleSize === 'xlarge'
          ? 'text-[25px]'
          : 'text-[17px]';

  const subtitlePreviewPosition =
    playerPrefs.subtitleBottomPosition === 'low'
      ? 'bottom-3'
      : playerPrefs.subtitleBottomPosition === 'high'
        ? 'bottom-12'
        : 'bottom-7';

  const subtitlePreviewBoxClass =
    playerPrefs.subtitleStyle === 'high-contrast'
      ? 'bg-black/90 px-3.5 py-1 rounded-[8px]'
      : playerPrefs.subtitleStyle === 'glass'
        ? 'bg-black/55 backdrop-blur-md px-3.5 py-1 rounded-[10px] border border-white/15'
        : 'px-2 py-0.5';

  const subtitlePreviewShadow =
    playerPrefs.subtitleStyle === 'outline'
      ? '-1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000, 0 2px 8px rgba(0,0,0,0.95)'
      : playerPrefs.subtitleStyle === 'shadow'
        ? '0 2px 6px rgba(0,0,0,0.95), 0 0 2px rgba(0,0,0,0.9)'
        : '0 1px 2px rgba(0,0,0,0.7)';

  const editingWallpaperLabel = editingProfile.wallpaperUrl
    ? editingProfile.wallpaperUrl.startsWith('data:image/')
      ? isPt
        ? 'Imagem enviada'
        : 'Uploaded wallpaper'
      : reusableGalleryWallpapers.find(
          (w) => w.url === editingProfile.wallpaperUrl
        )?.mediaTitle ?? (isPt ? 'Papel de parede personalizado' : 'Custom wallpaper')
    : PROFILE_WALLPAPER_PRESETS.find(
        (w) => w.id === editingProfile.wallpaperPreset
      )?.label ?? 'macOS Tahoe Dusk';

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={
            mode === 'switcher'
              ? isPt
                ? 'Selecionar perfil'
                : 'Select profile'
              : mode === 'create-profile'
                ? isPt
                  ? 'Novo perfil'
                  : 'New profile'
                : mode === 'edit-profile'
                  ? isPt
                    ? 'Editar perfil'
                    : 'Edit profile'
                  : isPt
                    ? 'Preferências do REPLAY'
                    : 'REPLAY Preferences'
          }
          data-testid="profile-hub-modal"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={
            prefersReducedMotion
              ? { opacity: 0 }
              : selectingProfileId
                ? { opacity: 0, scale: 1.035 }
                : { opacity: 0 }
          }
          transition={{
            duration: selectingProfileId ? 0.34 : 0.24,
            ease: EASE_OUT,
          }}
          className={cn(
            'fixed inset-0 z-[60] flex items-center justify-center overflow-hidden overscroll-contain transition-colors duration-200',
            mode === 'switcher' || preferencesReturnTarget === 'switcher'
              ? 'bg-[#101114]'
              : 'bg-black/24 dark:bg-black/58 backdrop-blur-md'
          )}
        >
          {/* GPU Layered Crossfading Atmospheric Wallpaper Backdrop (Switcher / Switcher-origin Preferences only) */}
          {(mode === 'switcher' || preferencesReturnTarget === 'switcher') && (
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
              <AnimatePresence mode="sync" initial={false}>
                <motion.div
                  key={backdropKey}
                  initial={
                    prefersReducedMotion
                      ? { opacity: 0 }
                      : { opacity: 0, scale: 1.035 }
                  }
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.28, ease: EASE_OUT }}
                  className="absolute inset-0 bg-cover bg-center will-change-[opacity,transform]"
                  style={{
                    backgroundImage: previewProfile.wallpaperUrl
                      ? `url("${previewProfile.wallpaperUrl}")`
                      : getWallpaperPresetCss(previewProfile.wallpaperPreset),
                  }}
                />
              </AnimatePresence>
              {/* Persistent calm contrast scrim so text stays readable across every crossfade frame */}
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(14,15,18,0.52) 0%, rgba(14,15,18,0.72) 52%, rgba(12,13,16,0.86) 100%)',
                }}
              />
            </div>
          )}

          <AnimatePresence mode="wait" initial={false}>
            {mode === 'switcher' ? (
              /* ================================================================
                 MODE 1: Full-Bleed Atmospheric Profile Switcher ("Quem está assistindo?")
                 ================================================================ */
              <motion.div
                key="switcher-view"
                initial={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, y: 10, scale: 0.97 }
                }
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, scale: 0.97 }
                }
                transition={{ duration: 0.24, ease: EASE_OUT }}
                data-testid="profile-switcher-view"
                className="relative z-10 flex h-full w-full flex-col items-center justify-between px-6 py-8 sm:px-10 sm:py-10 text-white"
              >
                {/* Top Minimal Bar */}
                <div className="flex w-full max-w-[960px] items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <span className="apple-display text-[17px] font-semibold tracking-[-0.02em] text-white/95">
                      REPLAY
                    </span>
                    <span className="text-[12.5px] text-white/55">
                      {isPt ? 'Perfis' : 'Profiles'}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingProfileId(activeProfile.id);
                        setPreferencesReturnTarget('switcher');
                        setMode('preferences');
                      }}
                      data-testid="open-preferences-from-switcher"
                      className="replay-cinema-glass inline-flex h-9 items-center gap-2 rounded-full px-3.5 text-[13px] font-medium text-white/90 hover:text-white transition-colors cursor-pointer"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      <span>{isPt ? 'Preferências' : 'Preferences'}</span>
                    </button>
                    {!isStartupLaunch && (
                      <button
                        type="button"
                        onClick={onClose}
                        aria-label={isPt ? 'Fechar' : 'Close'}
                        data-testid="close-profile-hub"
                        className="replay-cinema-glass inline-flex h-9 w-9 items-center justify-center rounded-full text-white/85 hover:text-white transition-colors cursor-pointer"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Center Stage: Perfectly Concentric Circular Avatars with Stagger */}
                <div className="my-auto flex w-full max-w-[880px] flex-col items-center gap-10 py-6">
                  <h1 className="apple-display text-center text-[30px] sm:text-[38px] font-semibold tracking-[-0.03em] text-white">
                    {isPt ? 'Quem está assistindo?' : 'Who is watching?'}
                  </h1>

                  <div className="flex flex-wrap items-start justify-center gap-7 sm:gap-9">
                    {profiles.map((profile, idx) => {
                      const isActive = profile.id === activeProfile.id;
                      const isFocused = idx === focusedSwitcherIndex;
                      const isBeingSelected = selectingProfileId === profile.id;
                      const isDimmed =
                        selectingProfileId !== null && !isBeingSelected;

                      return (
                        <motion.div
                          key={profile.id}
                          initial={
                            prefersReducedMotion
                              ? { opacity: 0 }
                              : { opacity: 0, y: 10, scale: 0.95 }
                          }
                          animate={{
                            opacity: isDimmed ? 0.35 : 1,
                            y: 0,
                            scale: isBeingSelected
                              ? 1.07
                              : isDimmed
                                ? 0.95
                                : 1,
                          }}
                          transition={{
                            duration: isBeingSelected || isDimmed ? 0.16 : 0.28,
                            delay:
                              selectingProfileId !== null ? 0 : idx * 0.045,
                            ease: EASE_OUT,
                          }}
                          className="group relative flex flex-col items-center"
                          onMouseEnter={() => {
                            if (!selectingProfileId) {
                              setFocusedSwitcherIndex(idx);
                            }
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => triggerSelectProfile(profile.id)}
                            data-testid={`switcher-profile-${profile.id}`}
                            className={cn(
                              'relative flex flex-col items-center gap-3 rounded-3xl p-1.5 transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                              isFocused ? 'scale-[1.035]' : 'hover:scale-[1.03]'
                            )}
                          >
                            {/* Mathematically concentric outer ring (flex center -> 0px baseline offset) */}
                            <span
                              className={cn(
                                'flex items-center justify-center rounded-full p-[4px] transition-[box-shadow] duration-200',
                                isActive || isFocused
                                  ? 'ring-[3px] ring-[#0A84FF] shadow-[0_14px_34px_rgba(10,132,255,0.28)]'
                                  : 'ring-1 ring-white/25 group-hover:ring-white/50'
                              )}
                            >
                              <ProfileAvatarBadge profile={profile} size="xl" />
                            </span>

                            <div className="text-center">
                              <p className="text-[15px] font-medium text-white">
                                {profile.name}
                              </p>
                              <p className="text-[11.5px] text-white/55">
                                {isActive
                                  ? isPt
                                    ? 'Ativo'
                                    : 'Active'
                                  : SURFACE_THEME_META.find(
                                      (t) => t.id === profile.surfaceTheme
                                    )?.label ?? 'macOS Tahoe'}
                              </p>
                            </div>
                          </button>

                          {/* Edit Profile Pencil Button */}
                          <button
                            type="button"
                            onClick={() => {
                              setEditingProfileId(profile.id);
                              setEditorReturnMode('switcher');
                              setMode('edit-profile');
                            }}
                            aria-label={
                              isPt
                                ? `Editar perfil ${profile.name}`
                                : `Edit profile ${profile.name}`
                            }
                            data-testid={`edit-profile-${profile.id}`}
                            className="replay-cinema-glass absolute right-1 top-1 inline-flex h-8 w-8 items-center justify-center rounded-full text-white/85 opacity-80 transition-[opacity,color] duration-150 hover:opacity-100 hover:text-white cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        </motion.div>
                      );
                    })}

                    {/* + New Profile Slot (Opens Apple Split-Screen Creator Sheet) */}
                    {profiles.length < MAX_PROFILES && (
                      <motion.div
                        initial={
                          prefersReducedMotion
                            ? { opacity: 0 }
                            : { opacity: 0, y: 10, scale: 0.95 }
                        }
                        animate={{
                          opacity: selectingProfileId ? 0.35 : 1,
                          y: 0,
                          scale: selectingProfileId ? 0.95 : 1,
                        }}
                        transition={{
                          duration: 0.28,
                          delay:
                            selectingProfileId !== null
                              ? 0
                              : profiles.length * 0.045,
                          ease: EASE_OUT,
                        }}
                        className="flex flex-col items-center"
                        onMouseEnter={() => {
                          if (!selectingProfileId) {
                            setFocusedSwitcherIndex(profiles.length);
                          }
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setEditorReturnMode('switcher');
                            setMode('create-profile');
                          }}
                          data-testid="add-profile-button"
                          className="group flex flex-col items-center gap-3 rounded-3xl p-1.5 transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] hover:scale-[1.03] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                        >
                          <span className="flex items-center justify-center rounded-full p-[4px]">
                            <span className="flex h-24 w-24 sm:h-28 sm:w-28 items-center justify-center rounded-full border border-dashed border-white/30 bg-white/[0.06] text-white/80 transition-colors duration-150 group-hover:border-white/60 group-hover:bg-white/[0.12] group-hover:text-white">
                              <Plus className="h-8 w-8" strokeWidth={1.75} />
                            </span>
                          </span>
                          <span className="text-[14.5px] font-medium text-white/80 group-hover:text-white">
                            {isPt ? 'Novo perfil' : 'New profile'}
                          </span>
                        </button>
                      </motion.div>
                    )}
                  </div>
                </div>

                {/* Subtle spacer to preserve optical vertical centering */}
                <div className="h-4" aria-hidden="true" />
              </motion.div>
            ) : mode === 'create-profile' || mode === 'edit-profile' ? (
              /* ================================================================
                 MODE 2: Apple Split-Screen Profile Creator / Editor Sheet
                 ================================================================ */
              <ProfileEditorSheet
                key={
                  mode === 'create-profile'
                    ? 'editor-create'
                    : `editor-edit-${editingProfile.id}`
                }
                mode={mode === 'create-profile' ? 'create' : 'edit'}
                initialProfile={
                  mode === 'edit-profile' ? editingProfile : undefined
                }
                canDelete={profiles.length > 1}
                googlePhotoUrl={googlePhotoUrl}
                favoriteCharacters={favoriteCharacters}
                cachedCharacters={cachedAnimeCharacters}
                libraryWallpapers={reusableGalleryWallpapers}
                onSave={handleSaveEditorDraft}
                onCancel={() => setMode(editorReturnMode)}
                onDelete={
                  mode === 'edit-profile' && profiles.length > 1
                    ? () => {
                        onDeleteProfile(editingProfile.id);
                        setMode('switcher');
                      }
                    : undefined
                }
                onOpenMalSync={() => {
                  setMode('preferences');
                  setActiveTab('profile');
                }}
              />
            ) : (
              /* ================================================================
                 MODE 3: Categorized Apple System Settings Preferences Hub
                 ================================================================ */
              <motion.div
                key="preferences-view"
                initial={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, y: 10, scale: 0.97 }
                }
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, y: 8, scale: 0.97 }
                }
                transition={{ duration: 0.22, ease: EASE_OUT }}
                data-testid="preferences-hub-view"
                className="relative z-10 mt-auto mx-0 flex h-[92dvh] w-full max-w-[940px] flex-col overflow-hidden rounded-t-[26px] rounded-b-none border border-b-0 border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)] shadow-[0_32px_90px_rgba(0,0,0,0.48)] md:my-auto md:mx-3 md:h-[min(86dvh,720px)] md:flex-row md:rounded-[24px] md:border-b"
              >
                {/* iOS Sheet Grabber Handle (mobile only) */}
                <div
                  aria-hidden="true"
                  className="md:hidden flex shrink-0 justify-center bg-[var(--bg-sidebar)] pt-2.5 pb-0.5"
                >
                  <span className="h-[5px] w-9 rounded-full bg-[var(--text-tertiary)]/35" />
                </div>

                {/* Left Settings Sidebar */}
                <aside className="flex shrink-0 flex-col border-b border-[var(--border-hairline)] bg-[var(--bg-sidebar)] md:w-[244px] md:border-r md:border-b-0">
                  <div className="flex items-center justify-between gap-2 px-4 py-3 md:py-4 border-b border-[var(--border-hairline)]">
                    <button
                      type="button"
                      onClick={() => setMode('switcher')}
                      className="flex min-w-0 items-center gap-2.5 rounded-xl px-1.5 py-1 text-left hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                    >
                      <ProfileAvatarBadge profile={editingProfile} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate text-[13.5px] font-semibold text-[var(--text-primary)]">
                          {editingProfile.name}
                        </p>
                        <p className="truncate text-[11px] text-[var(--accent)]">
                          {isPt ? 'Trocar perfil' : 'Switch profile'}
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={handleClosePreferences}
                      aria-label={
                        preferencesReturnTarget === 'switcher'
                          ? isPt
                            ? 'Voltar aos perfis'
                            : 'Back to profiles'
                          : isPt
                            ? 'Fechar'
                            : 'Close'
                      }
                      className="md:hidden inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-[var(--text-secondary)] active:scale-95 transition-transform cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <nav
                    aria-label={isPt ? 'Categorias' : 'Settings categories'}
                    className="no-scrollbar flex gap-1.5 overflow-x-auto px-3 py-2.5 md:flex-col md:gap-1 md:overflow-visible md:p-2.5"
                  >
                    {(
                      [
                        {
                          id: 'profile',
                          icon: UserIcon,
                          label: isPt ? 'Perfil e Biblioteca' : 'Profile & Library',
                        },
                        {
                          id: 'appearance',
                          icon: Palette,
                          label: isPt ? 'Aparência' : 'Appearance',
                        },
                        {
                          id: 'playback',
                          icon: Subtitles,
                          label: isPt ? 'Player e Legendas' : 'Playback & Subtitles',
                        },
                        {
                          id: 'platforms',
                          icon: Monitor,
                          label: isPt ? 'Plataformas e TV' : 'Platforms & Launcher',
                        },
                      ] as const
                    ).map((item) => {
                      const Icon = item.icon;
                      const active = activeTab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setActiveTab(item.id)}
                          data-testid={`prefs-tab-${item.id}`}
                          className={cn(
                            'flex shrink-0 items-center gap-2 rounded-full px-3.5 py-2 text-[13px] transition-colors cursor-pointer md:gap-2.5 md:rounded-[9px] md:px-2.5 md:py-2',
                            active
                              ? 'bg-[var(--bg-active)] text-[var(--accent)] font-semibold md:bg-[var(--sidebar-item-active)] md:text-[var(--text-primary)] md:font-medium'
                              : 'bg-[var(--bg-subtle)]/70 text-[var(--text-secondary)] md:bg-transparent md:text-[var(--text-primary)]/85 md:hover:bg-[var(--sidebar-item-hover)] font-normal'
                          )}
                        >
                          <Icon
                            className="h-[15.5px] w-[15.5px] shrink-0 text-[var(--accent)]"
                            strokeWidth={active ? 2 : 1.8}
                          />
                          <span className="truncate">{item.label}</span>
                        </button>
                      );
                    })}
                  </nav>

                  {onOpenOnboarding && (
                    <div className="px-2.5 pb-2.5 md:mt-2">
                      <button
                        type="button"
                        data-testid="prefs-run-onboarding"
                        onClick={() => {
                          onClose();
                          onOpenOnboarding();
                        }}
                        className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-2 text-[12.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--sidebar-item-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                      >
                        <Compass className="h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={1.85} />
                        <span className="truncate">
                          {isPt ? 'Guia de boas-vindas…' : 'Run Welcome Guide…'}
                        </span>
                      </button>
                    </div>
                  )}

                  {profiles.length > 1 && (
                    <div className="mt-auto hidden border-t border-[var(--border-hairline)] p-3 md:block">
                      <p className="mb-2 px-1.5 text-[11px] font-medium text-[var(--text-tertiary)]">
                        {isPt ? 'Editando perfil' : 'Editing profile'}
                      </p>
                      <div className="space-y-1">
                        {profiles.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setEditingProfileId(p.id)}
                            className={cn(
                              'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[12.5px] transition-colors cursor-pointer',
                              p.id === editingProfile.id
                                ? 'bg-[var(--bg-active)] font-medium text-[var(--accent)]'
                                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                            )}
                          >
                            <ProfileAvatarBadge profile={p} size="xs" />
                            <span className="truncate">{p.name}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </aside>

                {/* Right Content Pane */}
                <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
                  <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-6 py-4">
                    <h2 className="apple-display text-[19px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                      {activeTab === 'profile'
                        ? isPt
                          ? 'Perfil e Biblioteca'
                          : 'Profile & Library'
                        : activeTab === 'appearance'
                          ? isPt
                            ? 'Aparência'
                            : 'Appearance'
                          : activeTab === 'playback'
                            ? isPt
                              ? 'Player e Legendas'
                              : 'Playback & Subtitles'
                            : isPt
                              ? 'Plataformas e Launcher'
                              : 'Platforms & Launcher'}
                    </h2>

                    <button
                      type="button"
                      onClick={handleClosePreferences}
                      aria-label={
                        preferencesReturnTarget === 'switcher'
                          ? isPt
                            ? 'Voltar aos perfis'
                            : 'Back to profiles'
                          : isPt
                            ? 'Fechar'
                            : 'Close'
                      }
                      title={
                        preferencesReturnTarget === 'switcher'
                          ? isPt
                            ? 'Voltar para seleção de perfis'
                            : 'Back to profile selection'
                          : isPt
                            ? 'Fechar preferências'
                            : 'Close preferences'
                      }
                      data-testid="close-preferences-hub"
                      className="hidden md:inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div
                    data-testid="preferences-scroll-pane"
                    className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 sm:px-6 pt-5 pb-[max(1.75rem,env(safe-area-inset-bottom))] md:py-5"
                  >
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.div
                        key={`prefs-pane-${activeTab}`}
                        initial={
                          prefersReducedMotion
                            ? { opacity: 0 }
                            : { opacity: 0, y: 6 }
                        }
                        animate={{ opacity: 1, y: 0 }}
                        exit={
                          prefersReducedMotion
                            ? { opacity: 0 }
                            : { opacity: 0, y: -4 }
                        }
                        transition={{ duration: 0.16, ease: EASE_OUT }}
                        className="space-y-6"
                      >
                    {/* ==========================================================
                        TAB 1: PROFILE & LIBRARY (Clean Summary Card + Drive + MAL)
                        ========================================================== */}
                    {activeTab === 'profile' && (
                      <>
                        {/* Clean Apple-Style Profile Summary Card (Opens Split-Screen Editor) */}
                        <section className="overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4">
                            <div className="flex min-w-0 items-center gap-3.5">
                              <ProfileAvatarBadge
                                profile={editingProfile}
                                size="lg"
                              />
                              <div className="min-w-0 space-y-0.5">
                                <p className="truncate text-[16px] font-semibold text-[var(--text-primary)]">
                                  {editingProfile.name}
                                </p>
                                <p className="truncate text-[12.5px] text-[var(--text-secondary)]">
                                  {isPt ? 'Papel de parede: ' : 'Wallpaper: '}
                                  {editingWallpaperLabel}
                                </p>
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-2">
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                data-testid="prefs-customize-profile-button"
                                onClick={() => {
                                  setEditorReturnMode('preferences');
                                  setMode('edit-profile');
                                }}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                <span>
                                  {isPt
                                    ? 'Personalizar perfil…'
                                    : 'Customize profile…'}
                                </span>
                              </Button>
                            </div>
                          </div>
                        </section>

                      {/* Google Drive Root Anime Auto-Indexer */}
                      <section className="space-y-3 border-t border-[var(--border-hairline)] pt-5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-2">
                              <HardDrive className="h-4 w-4 text-[var(--accent)]" />
                              <h3 className="text-[14px] font-semibold text-[var(--text-primary)]">
                                {isPt
                                  ? 'Indexador de Animes (Google Drive)'
                                  : 'Google Drive Anime Auto-Indexer'}
                              </h3>
                            </div>
                            <p className="text-[12.5px] text-[var(--text-secondary)]">
                              {isPt
                                ? 'Escolha uma pasta raiz de animes no Drive. O REPLAY indexa as subpastas e vincula episódios e legendas automaticamente.'
                                : 'Pick a root anime folder in Drive. REPLAY indexes subfolders and auto-links episodes and subtitles.'}
                            </p>
                          </div>
                        </div>

                        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 p-4 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-[13px] font-medium text-[var(--text-primary)]">
                                {editingProfile.driveRootFolderName
                                  ? editingProfile.driveRootFolderName
                                  : isPt
                                    ? 'Nenhuma pasta raiz configurada'
                                    : 'No root folder configured'}
                              </p>
                              <p className="text-[12px] text-[var(--text-tertiary)] tabular-nums">
                                {driveIndexSnapshot
                                  ? isPt
                                    ? `${driveIndexSnapshot.folders.length} pastas indexadas · ${matchedIndexedAnimeCount} animes da biblioteca vinculados`
                                    : `${driveIndexSnapshot.folders.length} folders indexed · ${matchedIndexedAnimeCount} library anime matched`
                                  : isPt
                                    ? 'Conecte o Google Drive para mapear sua coleção inteira de uma vez.'
                                    : 'Connect Google Drive to index your whole collection at once.'}
                              </p>
                            </div>

                            <div className="flex items-center gap-2">
                              {editingProfile.driveRootFolderId &&
                                editingProfile.driveRootFolderName &&
                                driveAccessToken && (
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    disabled={driveIndexing}
                                    onClick={() =>
                                      void handleSelectAndIndexDriveRoot({
                                        id: editingProfile.driveRootFolderId!,
                                        name: editingProfile.driveRootFolderName!,
                                      })
                                    }
                                  >
                                    {driveIndexing ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <RefreshCw className="h-3.5 w-3.5" />
                                    )}
                                    <span>
                                      {isPt ? 'Reindexar' : 'Re-index'}
                                    </span>
                                  </Button>
                                )}
                              <Button
                                type="button"
                                variant="primary"
                                size="sm"
                                disabled={driveConnecting}
                                onClick={() => void handleOpenDriveRootBrowser()}
                                data-testid="choose-drive-root-button"
                              >
                                {driveConnecting ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <FolderOpen className="h-3.5 w-3.5" />
                                )}
                                <span>
                                  {editingProfile.driveRootFolderId
                                    ? isPt
                                      ? 'Alterar pasta…'
                                      : 'Change folder…'
                                    : isPt
                                      ? 'Escolher pasta raiz…'
                                      : 'Select root folder…'}
                                </span>
                              </Button>
                            </div>
                          </div>

                          {driveError && (
                            <p className="text-[12px] text-[var(--danger)]">
                              {driveError}
                            </p>
                          )}

                          {driveBrowserOpen && (
                            <div className="space-y-2.5 border-t border-[var(--border-hairline)] pt-3">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                                <div className="flex flex-wrap items-center gap-1 text-[var(--text-secondary)]">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDriveFolderBreadcrumbs([]);
                                      void loadDriveFolders(null);
                                    }}
                                    className="hover:text-[var(--text-primary)] hover:underline cursor-pointer"
                                  >
                                    Meu Drive
                                  </button>
                                  {driveFolderBreadcrumbs.map((b, idx) => (
                                    <span
                                      key={b.id ?? idx}
                                      className="inline-flex items-center gap-1"
                                    >
                                      <ChevronRight className="h-3 w-3" />
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const next =
                                            driveFolderBreadcrumbs.slice(
                                              0,
                                              idx + 1
                                            );
                                          setDriveFolderBreadcrumbs(next);
                                          void loadDriveFolders(b.id);
                                        }}
                                        className="hover:text-[var(--text-primary)] hover:underline cursor-pointer"
                                      >
                                        {b.name}
                                      </button>
                                    </span>
                                  ))}
                                </div>

                                {driveFolderBreadcrumbs.length > 0 && (
                                  <Button
                                    type="button"
                                    variant="primary"
                                    size="sm"
                                    disabled={driveIndexing}
                                    onClick={() => {
                                      const last =
                                        driveFolderBreadcrumbs[
                                          driveFolderBreadcrumbs.length - 1
                                        ];
                                      if (last?.id) {
                                        void handleSelectAndIndexDriveRoot({
                                          id: last.id,
                                          name: last.name,
                                        });
                                      }
                                    }}
                                    className="h-7 px-2.5 text-[12px]"
                                  >
                                    {isPt
                                      ? 'Indexar esta pasta'
                                      : 'Index this folder'}
                                  </Button>
                                )}
                              </div>

                              {driveLoadingFolders ? (
                                <div className="flex items-center justify-center gap-2 py-5 text-[12.5px] text-[var(--text-secondary)]">
                                  <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
                                  <span>
                                    {isPt
                                      ? 'Carregando pastas...'
                                      : 'Loading folders...'}
                                  </span>
                                </div>
                              ) : driveSubfolders.length === 0 ? (
                                <p className="py-4 text-center text-[12.5px] text-[var(--text-tertiary)]">
                                  {isPt
                                    ? 'Nenhuma subpasta encontrada aqui.'
                                    : 'No subfolders found here.'}
                                </p>
                              ) : (
                                <ul className="max-h-[180px] overflow-y-auto divide-y divide-[var(--border-hairline)] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                                  {driveSubfolders.map((folder) => (
                                    <li
                                      key={folder.id}
                                      className="flex items-center justify-between gap-2 px-3 py-2 text-[13px]"
                                    >
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setDriveFolderBreadcrumbs((prev) => [
                                            ...prev,
                                            { id: folder.id, name: folder.name },
                                          ]);
                                          void loadDriveFolders(folder.id);
                                        }}
                                        className="flex min-w-0 flex-1 items-center gap-2 text-left hover:text-[var(--accent)] cursor-pointer"
                                      >
                                        <Folder className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                                        <span className="truncate">
                                          {folder.name}
                                        </span>
                                      </button>
                                      <Button
                                        type="button"
                                        variant="secondary"
                                        size="sm"
                                        disabled={driveIndexing}
                                        onClick={() =>
                                          void handleSelectAndIndexDriveRoot({
                                            id: folder.id,
                                            name: folder.name,
                                          })
                                        }
                                        className="h-7 px-2.5 text-[11.5px]"
                                      >
                                        {isPt ? 'Indexar' : 'Index'}
                                      </Button>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          )}
                        </div>
                      </section>

                      {/* Authentic MyAnimeList Top-10 Favorites Sync (Apple System Settings Inset Group) */}
                      <section className="space-y-2.5 border-t border-[var(--border-hairline)] pt-5">
                        <div className="flex items-center justify-between gap-2 px-0.5">
                          <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
                            MyAnimeList
                          </h3>
                          <span className="text-[12px] text-[var(--text-tertiary)]">
                            {isPt ? 'Favoritos oficiais' : 'Official favorites'}
                          </span>
                        </div>

                        <form
                          onSubmit={handleSyncMalFavorites}
                          className="overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 divide-y divide-[var(--border-hairline)]"
                        >
                          <div className="flex items-center justify-between gap-3 px-4 py-2.5">
                            <label
                              htmlFor="mal-favorites-username-field"
                              className="shrink-0 text-[13.5px] font-medium text-[var(--text-primary)]"
                            >
                              {isPt ? 'Usuário' : 'Username'}
                            </label>
                            <div className="flex min-w-0 flex-1 items-center justify-end gap-2.5">
                              <input
                                id="mal-favorites-username-field"
                                type="text"
                                maxLength={40}
                                value={malUsernameDraft}
                                onChange={(e) => setMalUsernameDraft(e.target.value)}
                                placeholder="oneBlackI"
                                data-testid="mal-favorites-username-input"
                                className="h-8 min-w-[140px] max-w-[220px] flex-1 rounded-lg bg-transparent px-2 text-right text-[13.5px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50"
                              />
                              <Button
                                type="submit"
                                variant="secondary"
                                size="sm"
                                disabled={syncingMal || !malUsernameDraft.trim()}
                                data-testid="sync-mal-favorites-button"
                                className="h-8 shrink-0 rounded-full px-3.5 text-[12.5px]"
                              >
                                {syncingMal ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <RefreshCw className="h-3.5 w-3.5" />
                                )}
                                <span>
                                  {syncingMal
                                    ? isPt
                                      ? 'Sincronizando…'
                                      : 'Syncing…'
                                    : isPt
                                      ? 'Sincronizar'
                                      : 'Sync'}
                                </span>
                              </Button>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
                            <div className="min-w-0 flex-1">
                              {malSyncError ? (
                                <p
                                  role="alert"
                                  data-testid="mal-sync-error"
                                  className="text-[12.5px] text-[var(--danger)]"
                                >
                                  {malSyncError}
                                </p>
                              ) : malSyncStatus ? (
                                <p
                                  data-testid="mal-sync-status"
                                  className="text-[12.5px] font-medium text-[#248A3D] dark:text-[#30D158]"
                                >
                                  {malSyncStatus}
                                </p>
                              ) : (
                                <p className="text-[12.5px] text-[var(--text-secondary)]">
                                  {favoriteCharacters.length > 0
                                    ? isPt
                                      ? `${favoriteCharacters.length} personagens favoritos disponíveis para avatar.`
                                      : `${favoriteCharacters.length} favorite characters ready for avatars.`
                                    : isPt
                                      ? 'Importa até 10 animes e 10 personagens favoritos da sua conta.'
                                      : 'Imports up to 10 favorite anime and 10 characters from your account.'}
                                </p>
                              )}
                            </div>

                            {favoriteCharacters.length > 0 && (
                              <div
                                className="flex shrink-0 -space-x-1.5"
                                aria-label={
                                  isPt
                                    ? 'Personagens favoritos sincronizados'
                                    : 'Synced favorite characters'
                                }
                              >
                                {favoriteCharacters.slice(0, 5).map((char) =>
                                  char.imageUrl ? (
                                    <img
                                      key={char.id}
                                      src={char.imageUrl}
                                      alt={char.name}
                                      title={char.name}
                                      referrerPolicy="no-referrer"
                                      className="h-6 w-6 rounded-full object-cover object-top ring-2 ring-[var(--bg-canvas)]"
                                    />
                                  ) : null
                                )}
                              </div>
                            )}
                          </div>
                        </form>
                      </section>

                      {profiles.length > 1 && (
                        <section className="border-t border-[var(--border-hairline)] pt-4 flex justify-end">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              onDeleteProfile(editingProfile.id);
                              setMode('switcher');
                            }}
                            className="text-[var(--danger)] hover:bg-[var(--danger)]/10"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>
                              {isPt ? 'Excluir este perfil' : 'Delete profile'}
                            </span>
                          </Button>
                        </section>
                      )}
                    </>
                  )}

                  {/* ==========================================================
                      TAB 2: APPEARANCE (Light/Dark + Surface Palettes + Glass)
                      ========================================================== */}
                  {activeTab === 'appearance' && (
                    <div className="space-y-6">
                      {/* Light / Dark Mode */}
                      <section className="space-y-2.5">
                        <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
                          {isPt ? 'Modo de exibição' : 'Appearance mode'}
                        </h3>
                        <div className="grid grid-cols-2 gap-3">
                          {(
                            [
                              {
                                id: 'light' as const,
                                icon: Sun,
                                label: isPt ? 'Claro' : 'Light',
                              },
                              {
                                id: 'dark' as const,
                                icon: Moon,
                                label: isPt ? 'Escuro' : 'Dark',
                              },
                            ] as const
                          ).map((opt) => {
                            const Icon = opt.icon;
                            const active = theme === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={(e) => {
                                  if (!active) {
                                    onToggleTheme({
                                      clientX: e.clientX,
                                      clientY: e.clientY,
                                      currentTarget: e.currentTarget,
                                    });
                                  }
                                }}
                                className={cn(
                                  'flex items-center justify-between rounded-2xl border px-4 py-3 text-left transition-colors cursor-pointer',
                                  active
                                    ? 'border-[var(--accent)] bg-[var(--bg-active)] text-[var(--accent)]'
                                    : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                                )}
                              >
                                <span className="inline-flex items-center gap-2.5 text-[13.5px] font-medium">
                                  <Icon className="h-4 w-4" />
                                  <span>{opt.label}</span>
                                </span>
                                {active && <Check className="h-4 w-4" />}
                              </button>
                            );
                          })}
                        </div>
                      </section>

                      {/* Surface Theme Palettes (Per Profile) */}
                      <section className="space-y-2.5">
                        <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
                          {isPt
                            ? 'Paleta de superfícies do perfil'
                            : 'Profile surface palette'}
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {SURFACE_THEME_META.map((item) => {
                            const selected =
                              editingProfile.surfaceTheme === item.id;
                            const swatches =
                              theme === 'dark'
                                ? item.darkSwatches
                                : item.lightSwatches;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() =>
                                  onUpdateProfile(editingProfile.id, {
                                    surfaceTheme: item.id,
                                  })
                                }
                                data-testid={`surface-theme-${item.id}`}
                                className={cn(
                                  'flex items-center justify-between gap-3 rounded-2xl border p-3.5 text-left transition-[border-color,background-color,box-shadow] duration-150 cursor-pointer',
                                  selected
                                    ? 'border-[var(--accent)] bg-[var(--bg-active)]/70 ring-1 ring-[var(--accent)]/40'
                                    : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 hover:border-[var(--border-strong)]'
                                )}
                              >
                                <div className="min-w-0 space-y-0.5">
                                  <p className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                                    {item.label}
                                  </p>
                                  <p className="text-[12px] text-[var(--text-secondary)]">
                                    {isPt ? item.descPt : item.descEn}
                                  </p>
                                </div>
                                <div className="flex shrink-0 items-center -space-x-1.5">
                                  {swatches.map((hex, i) => (
                                    <span
                                      key={i}
                                      className="h-6 w-6 rounded-full border border-black/15 dark:border-white/20"
                                      style={{ backgroundColor: hex }}
                                    />
                                  ))}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </section>

                      {/* Reduce Transparency — Native iOS / macOS System Settings Inset Row + Spring UISwitch */}
                      <section className="overflow-hidden rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45">
                        <div className="flex min-h-[56px] items-center justify-between gap-4 px-4 py-3.5">
                          <div className="space-y-0.5">
                            <p className="text-[13.5px] font-medium text-[var(--text-primary)]">
                              {isPt
                                ? 'Reduzir transparência (Liquid Glass)'
                                : 'Reduce transparency (Liquid Glass)'}
                            </p>
                            <p className="text-[12px] leading-[1.45] text-[var(--text-secondary)]">
                              {isPt
                                ? 'Usa superfícies sólidas na barra lateral, menus e controles do player.'
                                : 'Uses opaque fallback surfaces on sidebar, menus, and player OSD.'}
                            </p>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={reduceTransparency}
                            onClick={onToggleReduceTransparency}
                            className={cn(
                              'relative inline-flex h-[30px] w-[50px] shrink-0 items-center rounded-full p-[2px] transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)]',
                              reduceTransparency
                                ? 'bg-[var(--accent)]'
                                : 'bg-[var(--separator)] dark:bg-white/18'
                            )}
                          >
                            <motion.span
                              layout
                              transition={
                                prefersReducedMotion
                                  ? { duration: 0.01 }
                                  : {
                                      type: 'spring',
                                      stiffness: 520,
                                      damping: 32,
                                      mass: 0.7,
                                    }
                              }
                              className={cn(
                                'block h-[26px] w-[26px] rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.22),0_0.5px_1px_rgba(0,0,0,0.12)]',
                                reduceTransparency ? 'ml-auto' : 'ml-0'
                              )}
                            />
                          </button>
                        </div>
                      </section>
                    </div>
                  )}

                  {/* ==========================================================
                      TAB 3: PLAYBACK & SUBTITLES (Makimono-grade Live Preview)
                      ========================================================== */}
                  {activeTab === 'playback' && (
                    <div className="space-y-6">
                      {/* Live Cinema Subtitle Preview Stage */}
                      <div
                        data-testid="subtitle-live-preview"
                        className="relative h-40 w-full overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-b from-[#171920] via-[#1f2430] to-[#0f1014] shadow-inner"
                      >
                        <div className="absolute left-3.5 top-3 flex items-center gap-1.5 text-[11px] font-medium text-white/60">
                          <Subtitles className="h-3.5 w-3.5" />
                          <span>
                            {isPt
                              ? 'Pré-visualização em tempo real'
                              : 'Live subtitle preview'}
                          </span>
                        </div>
                        <div
                          className={cn(
                            'pointer-events-none absolute inset-x-4 flex justify-center transition-[bottom] duration-200 ease-out',
                            subtitlePreviewPosition
                          )}
                        >
                          <span
                            data-testid="subtitle-live-preview-text"
                            data-font={playerPrefs.subtitleFontFamily}
                            data-color={playerPrefs.subtitleColor}
                            data-style={playerPrefs.subtitleStyle}
                            className={cn(
                              'max-w-[92%] text-center font-medium leading-[1.35]',
                              subtitlePreviewFontSize,
                              subtitlePreviewBoxClass
                            )}
                            style={{
                              fontFamily:
                                SUBTITLE_FONT_CSS_MAP[
                                  playerPrefs.subtitleFontFamily
                                ],
                              color:
                                SUBTITLE_COLOR_HEX_MAP[
                                  playerPrefs.subtitleColor
                                ],
                              textShadow: subtitlePreviewShadow,
                            }}
                          >
                            {isPt
                              ? '“Eu não sei tudo. Eu só sei o que eu sei.”'
                              : '“I don’t know everything. I just know what I know.”'}
                          </span>
                        </div>
                      </div>

                      {/* Font Family */}
                      <section className="space-y-2">
                        <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                          {isPt ? 'Fonte das legendas' : 'Subtitle font family'}
                        </p>
                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                          {SUBTITLE_FONT_OPTIONS.map((font) => {
                            const active =
                              playerPrefs.subtitleFontFamily === font;
                            const label =
                              font === 'system'
                                ? 'SF Pro'
                                : font === 'rounded'
                                  ? 'Rounded'
                                  : font === 'serif'
                                    ? 'Serif'
                                    : font === 'cinema'
                                      ? 'Cinema'
                                      : 'Mono';
                            return (
                              <button
                                key={font}
                                type="button"
                                onClick={() =>
                                  updatePlayerPref('subtitleFontFamily', font)
                                }
                                data-testid={`prefs-sub-font-${font}`}
                                className={cn(
                                  'rounded-xl border px-3 py-2 text-[13px] font-medium transition-colors cursor-pointer',
                                  active
                                    ? 'border-[var(--accent)] bg-[var(--bg-active)] text-[var(--accent)]'
                                    : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                                )}
                                style={{
                                  fontFamily: SUBTITLE_FONT_CSS_MAP[font],
                                }}
                              >
                                {label}
                              </button>
                            );
                          })}
                        </div>
                      </section>

                      {/* Size & Color Row */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                        <section className="space-y-2">
                          <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                            {isPt ? 'Tamanho' : 'Font size'}
                          </p>
                          <div className="grid grid-cols-4 gap-1.5">
                            {SUBTITLE_SIZE_OPTIONS.map((sz: SubtitleFontSize) => (
                              <button
                                key={sz}
                                type="button"
                                onClick={() =>
                                  updatePlayerPref('subtitleSize', sz)
                                }
                                data-testid={`prefs-sub-size-${sz}`}
                                className={cn(
                                  'rounded-xl border py-2 text-[12.5px] font-medium transition-colors cursor-pointer',
                                  playerPrefs.subtitleSize === sz
                                    ? 'border-[var(--accent)] bg-[var(--bg-active)] text-[var(--accent)]'
                                    : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 text-[var(--text-primary)]'
                                )}
                              >
                                {sz === 'small'
                                  ? isPt
                                    ? 'P'
                                    : 'S'
                                  : sz === 'medium'
                                    ? 'M'
                                    : sz === 'large'
                                      ? isPt
                                        ? 'G'
                                        : 'L'
                                      : isPt
                                        ? 'GG'
                                        : 'XL'}
                              </button>
                            ))}
                          </div>
                        </section>

                        <section className="space-y-2">
                          <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                            {isPt ? 'Cor do texto' : 'Text color'}
                          </p>
                          <div className="grid grid-cols-3 gap-1.5">
                            {SUBTITLE_COLOR_OPTIONS.map(
                              (col: SubtitleTextColor) => (
                                <button
                                  key={col}
                                  type="button"
                                  onClick={() =>
                                    updatePlayerPref('subtitleColor', col)
                                  }
                                  data-testid={`prefs-sub-color-${col}`}
                                  className={cn(
                                    'flex items-center justify-center gap-2 rounded-xl border py-2 text-[12.5px] font-medium transition-colors cursor-pointer',
                                    playerPrefs.subtitleColor === col
                                      ? 'border-[var(--accent)] bg-[var(--bg-active)] text-[var(--accent)]'
                                      : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 text-[var(--text-primary)]'
                                  )}
                                >
                                  <span
                                    className="h-3.5 w-3.5 rounded-full border border-black/25"
                                    style={{
                                      backgroundColor:
                                        SUBTITLE_COLOR_HEX_MAP[col],
                                    }}
                                  />
                                  <span>
                                    {col === 'white'
                                      ? isPt
                                        ? 'Branco'
                                        : 'White'
                                      : col === 'yellow'
                                        ? isPt
                                          ? 'Amarelo'
                                          : 'Yellow'
                                        : 'Ice'}
                                  </span>
                                </button>
                              )
                            )}
                          </div>
                        </section>
                      </div>

                      {/* Style & Position Row */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                        <section className="space-y-2">
                          <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                            {isPt
                              ? 'Contorno / Fundo'
                              : 'Outline / Background'}
                          </p>
                          <div className="grid grid-cols-2 gap-1.5">
                            {SUBTITLE_STYLE_OPTIONS.map(
                              (st: SubtitleVisualStyle) => (
                                <button
                                  key={st}
                                  type="button"
                                  onClick={() =>
                                    updatePlayerPref('subtitleStyle', st)
                                  }
                                  data-testid={`prefs-sub-style-${st}`}
                                  className={cn(
                                    'rounded-xl border px-2.5 py-2 text-[12.5px] font-medium transition-colors cursor-pointer',
                                    playerPrefs.subtitleStyle === st
                                      ? 'border-[var(--accent)] bg-[var(--bg-active)] text-[var(--accent)]'
                                      : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 text-[var(--text-primary)]'
                                  )}
                                >
                                  {st === 'shadow'
                                    ? isPt
                                      ? 'Sombra'
                                      : 'Shadow'
                                    : st === 'outline'
                                      ? isPt
                                        ? 'Contorno'
                                        : 'Outline'
                                      : st === 'glass'
                                        ? 'Glass'
                                        : isPt
                                          ? 'Alto contraste'
                                          : 'High contrast'}
                                </button>
                              )
                            )}
                          </div>
                        </section>

                        <section className="space-y-2">
                          <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                            {isPt ? 'Posição vertical' : 'Vertical position'}
                          </p>
                          <div className="grid grid-cols-3 gap-1.5">
                            {SUBTITLE_POSITION_OPTIONS.map(
                              (pos: SubtitleBottomPosition) => (
                                <button
                                  key={pos}
                                  type="button"
                                  onClick={() =>
                                    updatePlayerPref(
                                      'subtitleBottomPosition',
                                      pos
                                    )
                                  }
                                  data-testid={`prefs-sub-pos-${pos}`}
                                  className={cn(
                                    'rounded-xl border py-2 text-[12.5px] font-medium transition-colors cursor-pointer',
                                    playerPrefs.subtitleBottomPosition === pos
                                      ? 'border-[var(--accent)] bg-[var(--bg-active)] text-[var(--accent)]'
                                      : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 text-[var(--text-primary)]'
                                  )}
                                >
                                  {pos === 'low'
                                    ? isPt
                                      ? 'Baixa'
                                      : 'Low'
                                    : pos === 'high'
                                      ? isPt
                                        ? 'Alta'
                                        : 'High'
                                      : 'Normal'}
                                </button>
                              )
                            )}
                          </div>
                        </section>
                      </div>

                      {/* Playback Behavior Row */}
                      <section className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-[var(--border-hairline)] pt-5">
                        <div className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 px-4 py-3">
                          <div>
                            <p className="text-[13px] font-medium text-[var(--text-primary)]">
                              {isPt ? 'Próximo episódio automático' : 'Autoplay next'}
                            </p>
                            <p className="text-[11.5px] text-[var(--text-tertiary)]">
                              {isPt ? 'Inicia o próximo ao acabar' : 'Queue next episode'}
                            </p>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={playerPrefs.autoplayNext}
                            onClick={() =>
                              updatePlayerPref(
                                'autoplayNext',
                                !playerPrefs.autoplayNext
                              )
                            }
                            className={cn(
                              'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer',
                              playerPrefs.autoplayNext
                                ? 'bg-[var(--accent)]'
                                : 'bg-[var(--separator)]'
                            )}
                          >
                            <span
                              className={cn(
                                'inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform',
                                playerPrefs.autoplayNext
                                  ? 'translate-x-5.5'
                                  : 'translate-x-0.5'
                              )}
                            />
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 px-4 py-3">
                          <span className="text-[13px] font-medium text-[var(--text-primary)]">
                            {isPt ? 'Avanço / Retrocesso' : 'Seek interval'}
                          </span>
                          <div className="flex items-center gap-1">
                            {SEEK_INTERVAL_OPTIONS.map(
                              (sec: SeekIntervalSeconds) => (
                                <button
                                  key={sec}
                                  type="button"
                                  onClick={() =>
                                    updatePlayerPref('seekIntervalSeconds', sec)
                                  }
                                  className={cn(
                                    'rounded-lg px-2.5 py-1 text-[12px] font-medium tabular-nums cursor-pointer',
                                    playerPrefs.seekIntervalSeconds === sec
                                      ? 'bg-[var(--accent)] text-white'
                                      : 'bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                                  )}
                                >
                                  {sec}s
                                </button>
                              )
                            )}
                          </div>
                        </div>
                      </section>
                      {/* Preferred Audio, Subtitle Language & Live Auto-Translate */}
                      <section className="space-y-4 border-t border-[var(--border-hairline)] pt-5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div className="space-y-1.5">
                            <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                              {isPt ? 'Idioma de áudio preferido' : 'Preferred audio language'}
                            </p>
                            <div className="grid grid-cols-2 gap-1.5">
                              {(
                                [
                                  { id: 'jpn', label: isPt ? 'Japonês' : 'Japanese' },
                                  { id: 'por', label: 'Português' },
                                  { id: 'eng', label: 'English' },
                                  { id: 'auto', label: isPt ? 'Auto' : 'Auto' },
                                ] as const
                              ).map((opt) => (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => updatePlayerPref('preferredAudioLang', opt.id)}
                                  className={cn(
                                    'rounded-xl border px-2.5 py-1.5 text-[12px] font-medium transition-colors cursor-pointer',
                                    playerPrefs.preferredAudioLang === opt.id
                                      ? 'border-[var(--accent)] bg-[var(--bg-active)] text-[var(--accent)]'
                                      : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 text-[var(--text-primary)]'
                                  )}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                              {isPt ? 'Idioma de legenda preferido' : 'Preferred subtitle language'}
                            </p>
                            <div className="grid grid-cols-2 gap-1.5">
                              {(
                                [
                                  { id: 'por', label: 'Português (BR)' },
                                  { id: 'eng', label: 'English' },
                                  { id: 'jpn', label: '日本語' },
                                  { id: 'off', label: isPt ? 'Desativada' : 'Off' },
                                ] as const
                              ).map((opt) => (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => updatePlayerPref('preferredSubtitleLang', opt.id)}
                                  className={cn(
                                    'rounded-xl border px-2.5 py-1.5 text-[12px] font-medium transition-colors cursor-pointer',
                                    playerPrefs.preferredSubtitleLang === opt.id
                                      ? 'border-[var(--accent)] bg-[var(--bg-active)] text-[var(--accent)]'
                                      : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 text-[var(--text-primary)]'
                                  )}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-4 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 px-4 py-3">
                          <div className="space-y-0.5 min-w-0">
                            <p className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-primary)]">
                              <Languages className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
                              <span>
                                {isPt
                                  ? 'Tradução simultânea quando faltar meu idioma'
                                  : 'Auto-translate subtitles when my language is missing'}
                              </span>
                            </p>
                            <p className="text-[11.5px] text-[var(--text-tertiary)]">
                              {isPt
                                ? 'Prioriza tradução automática caso o arquivo só tenha legendas em inglês ou japonês.'
                                : 'Prioritizes automatic live translation when only English or Japanese captions are available.'}
                            </p>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={playerPrefs.autoTranslateSubtitles}
                            onClick={() =>
                              updatePlayerPref(
                                'autoTranslateSubtitles',
                                !playerPrefs.autoTranslateSubtitles
                              )
                            }
                            data-testid="prefs-autotranslate-toggle"
                            className={cn(
                              'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer',
                              playerPrefs.autoTranslateSubtitles
                                ? 'bg-[var(--accent)]'
                                : 'bg-[var(--separator)]'
                            )}
                          >
                            <span
                              className={cn(
                                'inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform',
                                playerPrefs.autoTranslateSubtitles
                                  ? 'translate-x-5.5'
                                  : 'translate-x-0.5'
                              )}
                            />
                          </button>
                        </div>
                      </section>
                    </div>
                  )}

                  {/* ==========================================================
                      TAB 4: PLATFORMS & CROSS-PLATFORM LAUNCHER
                      ========================================================== */}
                  {activeTab === 'platforms' && (
                    <div className="space-y-5">
                      <p className="text-[13px] leading-[1.6] text-[var(--text-secondary)]">
                        {isPt
                          ? 'O REPLAY foi estruturado para funcionar como biblioteca unificada, indexador de animes em streaming e launcher de jogos (estilo Playnite) nas principais plataformas.'
                          : 'REPLAY is structured as a unified library, streaming anime indexer, and Playnite-style game launcher across desktop, mobile, and TV.'}
                      </p>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 p-4 space-y-1.5">
                          <div className="flex items-center gap-2 text-[var(--accent)]">
                            <Laptop className="h-4 w-4" />
                            <h3 className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                              Windows · macOS · Linux
                            </h3>
                          </div>
                          <p className="text-[12px] leading-[1.55] text-[var(--text-secondary)]">
                            {isPt
                              ? 'App nativo Tauri + abertura direta via Steam (steam://), Epic, Heroic, Lutris, GOG Galaxy, Xbox ou executável local.'
                              : 'Native Tauri desktop runtime + direct launch via Steam, Epic, Heroic, Lutris, GOG Galaxy, Xbox, or local binary.'}
                          </p>
                        </div>

                        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 p-4 space-y-1.5">
                          <div className="flex items-center gap-2 text-[var(--accent)]">
                            <Smartphone className="h-4 w-4" />
                            <h3 className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                              Android Mobile
                            </h3>
                          </div>
                          <p className="text-[12px] leading-[1.55] text-[var(--text-secondary)]">
                            {isPt
                              ? 'Interface responsiva com barra inferior, player cinema em tela cheia com gestos e sincronização de perfis.'
                              : 'Responsive touch UI with bottom tab bar, fullscreen cinema player, and cloud-synced profiles.'}
                          </p>
                        </div>

                        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 p-4 space-y-1.5">
                          <div className="flex items-center gap-2 text-[var(--accent)]">
                            <Tv className="h-4 w-4" />
                            <h3 className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                              Android TV · 10-Foot UI
                            </h3>
                          </div>
                          <p className="text-[12px] leading-[1.55] text-[var(--text-secondary)]">
                            {isPt
                              ? 'Seletor de perfis em tela cheia, navegação por setas/D-Pad e legendas grandes personalizáveis para leitura no sofá.'
                              : 'Full-bleed profile switcher, D-Pad / arrow navigation, and XL customizable subtitles for couch viewing.'}
                          </p>
                        </div>

                        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 p-4 space-y-1.5">
                          <div className="flex items-center gap-2 text-[var(--accent)]">
                            <Gamepad2 className="h-4 w-4" />
                            <h3 className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                              {isPt ? 'Launcher de Jogos' : 'Game Launcher'}
                            </h3>
                          </div>
                          <p className="text-[12px] leading-[1.55] text-[var(--text-secondary)]">
                            {isPt
                              ? 'Abra qualquer jogo na biblioteca para configurar o provedor ou clicar em Jogar imediatamente.'
                              : 'Open any game detail page to configure its provider or launch it immediately with Play.'}
                          </p>
                        </div>
                      </div>

                      {/* TV D-Pad Navigation Toggle */}
                      <section className="flex items-center justify-between gap-4 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 px-4 py-3.5">
                        <div className="space-y-0.5">
                          <p className="text-[13.5px] font-medium text-[var(--text-primary)]">
                            {isPt
                              ? 'Modo TV 10-Foot · D-Pad e Controle (Android TV)'
                              : '10-Foot TV Mode · D-Pad & Gamepad (Android TV)'}
                          </p>
                          <p className="text-[12px] leading-[1.5] text-[var(--text-secondary)]">
                            {isPt
                              ? 'Ativa navegação espacial 2D (↑↓←→, OK, Voltar e controles Bluetooth/USB), escala de TV e foco luminoso nos posters. Detectado automaticamente no Android TV.'
                              : 'Enables 2D spatial navigation (D-Pad, Select, Back, and Bluetooth/USB gamepads), 10-foot TV scaling, and elevated poster focus. Auto-enabled on Android TV.'}
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={editingProfile.tvNavigationEnabled}
                          onClick={() =>
                            onUpdateProfile(editingProfile.id, {
                              tvNavigationEnabled:
                                !editingProfile.tvNavigationEnabled,
                            })
                          }
                          data-testid="toggle-tv-dpad-mode"
                          className={cn(
                            'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer',
                            editingProfile.tvNavigationEnabled
                              ? 'bg-[var(--accent)]'
                              : 'bg-[var(--separator)]'
                          )}
                        >
                          <span
                            className={cn(
                              'inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform',
                              editingProfile.tvNavigationEnabled
                                ? 'translate-x-5.5'
                                : 'translate-x-0.5'
                            )}
                          />
                        </button>
                      </section>
                    </div>
                  )}
                      </motion.div>
                    </AnimatePresence>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

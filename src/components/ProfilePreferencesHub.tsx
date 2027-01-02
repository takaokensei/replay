import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AudioWaveform,
  Check,
  ChevronRight,
  Compass,
  Folder,
  FolderOpen,
  Gamepad2,
  HardDrive,
  Languages,
  Laptop,
  Loader2,
  Monitor,
  Moon,
  Palette,
  Pencil,
  RefreshCw,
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
  PreferencesOptionGroup,
  PreferencesSwitchRow,
} from '@/src/components/PreferencesControls';
import { ProfileAvatarBadge } from '@/src/components/ProfileAvatarBadge';
import { useAuth } from '@/src/hooks/useAuth';
import { useI18n } from '@/src/hooks/useI18n';
import type { ThemeMode, ThemeTransitionOrigin } from '@/src/hooks/useTheme';
import { buildApiUrl } from '@/src/lib/api';
import {
  createLatestRequestGuard,
  isAbortLikeError,
} from '@/src/lib/async-guard';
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
  resolveSubtitlePreviewStyle,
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
  type SubtitleBottomPosition,
  type SubtitleFontFamily,
  type SubtitleFontSize,
  type SubtitleTextColor,
  type SubtitleVisualStyle,
} from '@/src/lib/player-prefs';
import {
  PROFILE_WALLPAPER_PRESETS,
  SURFACE_THEME_META,
  type ProfileSurfaceTheme,
  type UserProfile,
} from '@/src/lib/profiles';
import type { MediaWallpaperItem } from '@/src/lib/wallpapers';
import { cn } from '@/src/lib/utils';

export { SURFACE_THEME_META };

const EASE_OUT = [0.23, 1, 0.32, 1] as const;

export type PreferencesTab = 'profile' | 'appearance' | 'playback' | 'platforms';

const SUBTITLE_FONT_LABELS: Record<SubtitleFontFamily, string> = {
  system: 'SF Pro',
  rounded: 'Rounded',
  serif: 'Serif',
  cinema: 'Cinema',
  mono: 'Mono',
};

const SUBTITLE_SIZE_LABELS: Record<SubtitleFontSize, { pt: string; en: string }> = {
  small: { pt: 'P', en: 'S' },
  medium: { pt: 'M', en: 'M' },
  large: { pt: 'G', en: 'L' },
  xlarge: { pt: 'GG', en: 'XL' },
};

const SUBTITLE_COLOR_LABELS: Record<SubtitleTextColor, { pt: string; en: string }> = {
  white: { pt: 'Branco', en: 'White' },
  yellow: { pt: 'Amarelo', en: 'Yellow' },
  ice: { pt: 'Ice', en: 'Ice' },
};

const SUBTITLE_STYLE_LABELS: Record<SubtitleVisualStyle, { pt: string; en: string }> = {
  shadow: { pt: 'Sombra', en: 'Shadow' },
  outline: { pt: 'Contorno', en: 'Outline' },
  glass: { pt: 'Glass', en: 'Glass' },
  'high-contrast': { pt: 'Alto contraste', en: 'High contrast' },
};

const SUBTITLE_POSITION_LABELS: Record<
  SubtitleBottomPosition,
  { pt: string; en: string }
> = {
  low: { pt: 'Baixa', en: 'Low' },
  normal: { pt: 'Normal', en: 'Normal' },
  high: { pt: 'Alta', en: 'High' },
};

const PREFERRED_AUDIO_LANG_OPTIONS = ['jpn', 'por', 'eng', 'auto'] as const;
type PreferredAudioLang = (typeof PREFERRED_AUDIO_LANG_OPTIONS)[number];
const PREFERRED_AUDIO_LANG_LABELS: Record<
  PreferredAudioLang,
  { pt: string; en: string }
> = {
  jpn: { pt: 'Japonês', en: 'Japanese' },
  por: { pt: 'Português', en: 'Português' },
  eng: { pt: 'English', en: 'English' },
  auto: { pt: 'Auto', en: 'Auto' },
};

const PREFERRED_SUBTITLE_LANG_OPTIONS = ['por', 'eng', 'jpn', 'off'] as const;
type PreferredSubtitleLang = (typeof PREFERRED_SUBTITLE_LANG_OPTIONS)[number];
const PREFERRED_SUBTITLE_LANG_LABELS: Record<
  PreferredSubtitleLang,
  { pt: string; en: string }
> = {
  por: { pt: 'Português (BR)', en: 'Português (BR)' },
  eng: { pt: 'English', en: 'English' },
  jpn: { pt: '日本語', en: '日本語' },
  off: { pt: 'Desativada', en: 'Off' },
};

interface ProfilePreferencesHubProps {
  activeTab: PreferencesTab;
  onSelectTab: (tab: PreferencesTab) => void;
  profiles: UserProfile[];
  editingProfile: UserProfile;
  onSelectEditingProfile: (profileId: string) => void;
  allItems: GameItem[];
  favoriteCharacters: FavoriteCharacterItem[];
  reusableGalleryWallpapers: MediaWallpaperItem[];
  driveIndexSnapshot: DriveIndexSnapshot | null;
  theme: ThemeMode;
  onToggleTheme: (origin?: ThemeTransitionOrigin) => void;
  reduceTransparency: boolean;
  onToggleReduceTransparency: () => void;
  returnTarget: 'switcher' | 'close';
  onClosePreferences: () => void;
  onCloseModal: () => void;
  onSwitchToSwitcher: () => void;
  onOpenCustomizeProfile: () => void;
  onUpdateProfile: (profileId: string, patch: Partial<UserProfile>) => void;
  onDeleteProfile: (profileId: string) => void;
  onSaveDriveIndex: (snapshot: DriveIndexSnapshot | null) => void;
  onOpenOnboarding?: () => void;
  onApplyMalFavorites: (
    payload: MalFavoritesSyncPayload,
    username: string
  ) => Promise<{ matchedAnime: number; charactersCount: number }>;
  onReady?: () => void;
}

export const ProfilePreferencesHub = memo(function ProfilePreferencesHub({
  activeTab,
  onSelectTab,
  profiles,
  editingProfile,
  onSelectEditingProfile,
  allItems,
  favoriteCharacters,
  reusableGalleryWallpapers,
  driveIndexSnapshot,
  theme,
  onToggleTheme,
  reduceTransparency,
  onToggleReduceTransparency,
  returnTarget,
  onClosePreferences,
  onCloseModal,
  onSwitchToSwitcher,
  onOpenCustomizeProfile,
  onUpdateProfile,
  onDeleteProfile,
  onSaveDriveIndex,
  onOpenOnboarding,
  onApplyMalFavorites,
  onReady,
}: ProfilePreferencesHubProps) {
  useEffect(() => {
    onReady?.();
  }, [onReady]);

  const { locale, t } = useI18n();
  const isPt = locale === 'pt-BR';
  const prefersReducedMotion = useReducedMotion();
  const { driveAccessToken, connectGoogleDrive, clearDriveAccessToken } =
    useAuth();

  // MAL Favorites Sync state (scoped strictly to Preferences Hub)
  const [malUsernameDraft, setMalUsernameDraft] = useState(
    editingProfile.malUsername ?? ''
  );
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
    loadPlayerPreferences(undefined, editingProfile.id)
  );

  // Latest-wins cancellation guards prevent stale async results from overwriting newer profiles/folders
  const malSyncGuardRef = useRef(createLatestRequestGuard());
  const driveFoldersGuardRef = useRef(createLatestRequestGuard());
  const driveIndexGuardRef = useRef(createLatestRequestGuard());

  // Abort any in-flight requests on unmount
  useEffect(() => {
    const malGuard = malSyncGuardRef.current;
    const foldersGuard = driveFoldersGuardRef.current;
    const indexGuard = driveIndexGuardRef.current;
    return () => {
      malGuard.abort();
      foldersGuard.abort();
      indexGuard.abort();
    };
  }, []);

  // Cancel in-flight profile-scoped async work and reset transient banners only when switching profiles
  useEffect(() => {
    malSyncGuardRef.current.abort();
    driveFoldersGuardRef.current.abort();
    driveIndexGuardRef.current.abort();
    setSyncingMal(false);
    setMalSyncStatus(null);
    setMalSyncError(null);
    setDriveLoadingFolders(false);
    setDriveIndexing(false);
    setDriveError(null);
    setDriveBrowserOpen(false);
    setDriveFolderBreadcrumbs([]);
    setDriveSubfolders([]);
    setPlayerPrefs(loadPlayerPreferences(undefined, editingProfile.id));
  }, [editingProfile.id]);

  // Keep MAL username draft synced without clearing sync status feedback on the same profile
  useEffect(() => {
    setMalUsernameDraft(editingProfile.malUsername ?? '');
  }, [editingProfile.id, editingProfile.malUsername]);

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

  const handleSyncMalFavorites = async (e: React.FormEvent) => {
    e.preventDefault();
    const username = malUsernameDraft.trim();
    if (!username) return;
    const req = malSyncGuardRef.current.begin();
    setSyncingMal(true);
    setMalSyncError(null);
    setMalSyncStatus(null);
    try {
      const res = await fetch(buildApiUrl('/api/mal/favorites'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username }),
        signal: req.signal,
      });
      const data = (await res.json().catch(() => ({}))) as {
        favorites?: MalFavoritesSyncPayload;
        anime?: MalFavoritesSyncPayload['anime'];
        characters?: MalFavoritesSyncPayload['characters'];
        error?: string;
      };
      if (!req.isCurrent()) return;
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
      if (!req.isCurrent()) return;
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
      if (!req.isCurrent() || isAbortLikeError(err, req.signal)) return;
      setMalSyncError(
        err instanceof Error
          ? err.message
          : isPt
            ? 'Falha ao consultar o MyAnimeList.'
            : 'Failed to fetch MyAnimeList favorites.'
      );
    } finally {
      if (req.isCurrent()) {
        malSyncGuardRef.current.finish(req);
        setSyncingMal(false);
      }
    }
  };

  const loadDriveFolders = useCallback(
    async (parentId: string | null) => {
      if (!driveAccessToken) return;
      const req = driveFoldersGuardRef.current.begin();
      setDriveLoadingFolders(true);
      setDriveError(null);
      try {
        const items = await listDriveSubfolders(
          driveAccessToken,
          parentId,
          req.signal
        );
        if (!req.isCurrent()) return;
        setDriveSubfolders(items);
      } catch (err: unknown) {
        if (!req.isCurrent() || isAbortLikeError(err, req.signal)) return;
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
        if (req.isCurrent()) {
          driveFoldersGuardRef.current.finish(req);
          setDriveLoadingFolders(false);
        }
      }
    },
    [driveAccessToken, clearDriveAccessToken, isPt]
  );

  const handleOpenDriveRootBrowser = async () => {
    setDriveError(null);
    const req = driveFoldersGuardRef.current.begin();
    let token = driveAccessToken;
    if (!token) {
      setDriveConnecting(true);
      try {
        token = await connectGoogleDrive();
      } catch (error) {
        if (!req.isCurrent()) return;
        setDriveError(error instanceof Error && error.name === 'GoogleAuthError'
          ? error.message
          : t.driveWatch.connectError);
      } finally {
        setDriveConnecting(false);
      }
    }
    if (!token || !req.isCurrent()) return;
    setDriveBrowserOpen(true);
    setDriveFolderBreadcrumbs([]);
    setDriveLoadingFolders(true);
    try {
      const items = await listDriveSubfolders(token, null, req.signal);
      if (!req.isCurrent()) return;
      setDriveSubfolders(items);
    } catch (err: unknown) {
      if (!req.isCurrent() || isAbortLikeError(err, req.signal)) return;
      setDriveError(
        isPt
          ? 'Não foi possível abrir o Google Drive.'
          : 'Could not open Google Drive.'
      );
    } finally {
      if (req.isCurrent()) {
        driveFoldersGuardRef.current.finish(req);
        setDriveLoadingFolders(false);
      }
    }
  };

  const handleSelectAndIndexDriveRoot = async (folder: {
    id: string;
    name: string;
  }) => {
    if (!driveAccessToken) return;
    const targetProfileId = editingProfile.id;
    const req = driveIndexGuardRef.current.begin();
    setDriveIndexing(true);
    setDriveError(null);
    try {
      const childFolders = await listDriveSubfolders(
        driveAccessToken,
        folder.id,
        req.signal
      );
      if (!req.isCurrent()) return;
      const snapshot = buildDriveIndexSnapshot(
        folder.id,
        folder.name,
        childFolders
      );
      onUpdateProfile(targetProfileId, {
        driveRootFolderId: folder.id,
        driveRootFolderName: folder.name,
      });
      onSaveDriveIndex(snapshot);
      setDriveBrowserOpen(false);
    } catch (err: unknown) {
      if (!req.isCurrent() || isAbortLikeError(err, req.signal)) return;
      if (err instanceof GoogleDriveAuthExpiredError) {
        clearDriveAccessToken();
      }
      setDriveError(
        isPt
          ? 'Falha ao indexar subpastas desta pasta.'
          : 'Failed to index subfolders inside this folder.'
      );
    } finally {
      if (req.isCurrent()) {
        driveIndexGuardRef.current.finish(req);
        setDriveIndexing(false);
      }
    }
  };

  const subtitlePreview = useMemo(
    () => resolveSubtitlePreviewStyle(playerPrefs),
    [playerPrefs]
  );

  const editingWallpaperLabel = useMemo(() => {
    if (editingProfile.wallpaperUrl) {
      if (editingProfile.wallpaperUrl.startsWith('data:image/')) {
        return isPt ? 'Imagem enviada' : 'Uploaded wallpaper';
      }
      return (
        reusableGalleryWallpapers.find(
          (w) => w.url === editingProfile.wallpaperUrl
        )?.mediaTitle ??
        (isPt ? 'Papel de parede personalizado' : 'Custom wallpaper')
      );
    }
    return (
      PROFILE_WALLPAPER_PRESETS.find(
        (w) => w.id === editingProfile.wallpaperPreset
      )?.label ?? 'macOS Tahoe Dusk'
    );
  }, [
    editingProfile.wallpaperUrl,
    editingProfile.wallpaperPreset,
    reusableGalleryWallpapers,
    isPt,
  ]);

  const tabItems = useMemo(
    () =>
      [
        {
          id: 'profile' as const,
          icon: UserIcon,
          label: isPt ? 'Perfil e Biblioteca' : 'Profile & Library',
          heading: isPt ? 'Perfil e Biblioteca' : 'Profile & Library',
        },
        {
          id: 'appearance' as const,
          icon: Palette,
          label: isPt ? 'Aparência' : 'Appearance',
          heading: isPt ? 'Aparência' : 'Appearance',
        },
        {
          id: 'playback' as const,
          icon: Subtitles,
          label: isPt ? 'Player e Legendas' : 'Playback & Subtitles',
          heading: isPt ? 'Player e Legendas' : 'Playback & Subtitles',
        },
        {
          id: 'platforms' as const,
          icon: Monitor,
          label: isPt ? 'Plataformas e TV' : 'Platforms & Launcher',
          heading: isPt ? 'Plataformas e Launcher' : 'Platforms & Launcher',
        },
      ] as const,
    [isPt]
  );

  const activeTabHeading =
    tabItems.find((item) => item.id === activeTab)?.heading ??
    tabItems[0].heading;

  const closeLabel =
    returnTarget === 'switcher'
      ? isPt
        ? 'Voltar aos perfis'
        : 'Back to profiles'
      : isPt
        ? 'Fechar'
        : 'Close';

  const closeTitle =
    returnTarget === 'switcher'
      ? isPt
        ? 'Voltar para seleção de perfis'
        : 'Back to profile selection'
      : isPt
        ? 'Fechar preferências'
        : 'Close preferences';

  return (
    <div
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
            onClick={onSwitchToSwitcher}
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
            onClick={onClosePreferences}
            aria-label={closeLabel}
            className="md:hidden inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-[var(--text-secondary)] active:scale-95 transition-transform cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav
          aria-label={isPt ? 'Categorias' : 'Settings categories'}
          className="no-scrollbar flex gap-1.5 overflow-x-auto px-3 py-2.5 md:flex-col md:gap-1 md:overflow-visible md:p-2.5"
        >
          {tabItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => onSelectTab(item.id)}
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
                onCloseModal();
                onOpenOnboarding();
              }}
              className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-2 text-[12.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--sidebar-item-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              <Compass
                className="h-4 w-4 shrink-0 text-[var(--accent)]"
                strokeWidth={1.85}
              />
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
                  aria-current={p.id === editingProfile.id ? 'true' : undefined}
                  onClick={() => onSelectEditingProfile(p.id)}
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
            {activeTabHeading}
          </h2>

          <button
            type="button"
            onClick={onClosePreferences}
            aria-label={closeLabel}
            title={closeTitle}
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
                prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 6 }
              }
              animate={{ opacity: 1, y: 0 }}
              exit={
                prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }
              }
              transition={{ duration: 0.16, ease: EASE_OUT }}
              className="space-y-6"
            >
              {/* TAB 1: PROFILE & LIBRARY (Clean Summary Card + Drive + MAL) */}
              {activeTab === 'profile' && (
                <>
                  {/* Clean Apple-Style Profile Summary Card (Opens Split-Screen Editor) */}
                  <section className="overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4">
                      <div className="flex min-w-0 items-center gap-3.5">
                        <ProfileAvatarBadge profile={editingProfile} size="lg" />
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
                          onClick={onOpenCustomizeProfile}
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
                                <span>{isPt ? 'Reindexar' : 'Re-index'}</span>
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
                                      const next = driveFolderBreadcrumbs.slice(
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
                          onSwitchToSwitcher();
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

              {/* TAB 2: APPEARANCE (Light/Dark + Surface Palettes + Glass) */}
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
                            aria-pressed={active}
                            data-ui-sound={active ? 'none' : 'select'}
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
                        const selected = editingProfile.surfaceTheme === item.id;
                        const swatches =
                          theme === 'dark'
                            ? item.darkSwatches
                            : item.lightSwatches;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            aria-pressed={selected}
                            data-ui-sound={selected ? 'none' : 'select'}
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
                  <PreferencesSwitchRow
                    labelId="prefs-reduce-transparency-label"
                    variant="macos-spring"
                    prefersReducedMotion={Boolean(prefersReducedMotion)}
                    label={
                      isPt
                        ? 'Reduzir transparência (Liquid Glass)'
                        : 'Reduce transparency (Liquid Glass)'
                    }
                    description={
                      isPt
                        ? 'Usa superfícies sólidas na barra lateral, menus e controles do player.'
                        : 'Uses opaque fallback surfaces on sidebar, menus, and player OSD.'
                    }
                    checked={reduceTransparency}
                    onToggle={onToggleReduceTransparency}
                  />
                </div>
              )}

              {/* TAB 3: PLAYBACK & SUBTITLES (Makimono-grade Live Preview) */}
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
                        subtitlePreview.positionClass
                      )}
                    >
                      <span
                        data-testid="subtitle-live-preview-text"
                        data-font={playerPrefs.subtitleFontFamily}
                        data-color={playerPrefs.subtitleColor}
                        data-style={playerPrefs.subtitleStyle}
                        className={cn(
                          'max-w-[92%] text-center font-medium leading-[1.35]',
                          subtitlePreview.fontSizeClass,
                          subtitlePreview.boxClass
                        )}
                        style={{
                          fontFamily: subtitlePreview.fontFamily,
                          color: subtitlePreview.color,
                          textShadow: subtitlePreview.textShadow,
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
                    <PreferencesOptionGroup
                      options={SUBTITLE_FONT_OPTIONS}
                      value={playerPrefs.subtitleFontFamily}
                      onChange={(font) =>
                        updatePlayerPref('subtitleFontFamily', font)
                      }
                      containerClassName="grid grid-cols-2 sm:grid-cols-5 gap-2"
                      buttonClassName="px-3 py-2 text-[13px] hover:border-[var(--border-strong)]"
                      getTestId={(font) => `prefs-sub-font-${font}`}
                      getButtonStyle={(font) => ({
                        fontFamily: SUBTITLE_FONT_CSS_MAP[font],
                      })}
                      renderLabel={(font) => SUBTITLE_FONT_LABELS[font]}
                    />
                  </section>

                  {/* Size & Color Row */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    <section className="space-y-2">
                      <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                        {isPt ? 'Tamanho' : 'Font size'}
                      </p>
                      <PreferencesOptionGroup
                        options={SUBTITLE_SIZE_OPTIONS}
                        value={playerPrefs.subtitleSize}
                        onChange={(sz) => updatePlayerPref('subtitleSize', sz)}
                        containerClassName="grid grid-cols-4 gap-1.5"
                        buttonClassName="py-2 text-[12.5px]"
                        getTestId={(sz) => `prefs-sub-size-${sz}`}
                        renderLabel={(sz) =>
                          isPt
                            ? SUBTITLE_SIZE_LABELS[sz].pt
                            : SUBTITLE_SIZE_LABELS[sz].en
                        }
                      />
                    </section>

                    <section className="space-y-2">
                      <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                        {isPt ? 'Cor do texto' : 'Text color'}
                      </p>
                      <PreferencesOptionGroup
                        options={SUBTITLE_COLOR_OPTIONS}
                        value={playerPrefs.subtitleColor}
                        onChange={(col) =>
                          updatePlayerPref('subtitleColor', col)
                        }
                        containerClassName="grid grid-cols-3 gap-1.5"
                        buttonClassName="flex items-center justify-center gap-2 py-2 text-[12.5px]"
                        getTestId={(col) => `prefs-sub-color-${col}`}
                        renderLabel={(col) => (
                          <>
                            <span
                              className="h-3.5 w-3.5 rounded-full border border-black/25"
                              style={{
                                backgroundColor: SUBTITLE_COLOR_HEX_MAP[col],
                              }}
                            />
                            <span>
                              {isPt
                                ? SUBTITLE_COLOR_LABELS[col].pt
                                : SUBTITLE_COLOR_LABELS[col].en}
                            </span>
                          </>
                        )}
                      />
                    </section>
                  </div>

                  {/* Style & Position Row */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    <section className="space-y-2">
                      <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                        {isPt ? 'Contorno / Fundo' : 'Outline / Background'}
                      </p>
                      <PreferencesOptionGroup
                        options={SUBTITLE_STYLE_OPTIONS}
                        value={playerPrefs.subtitleStyle}
                        onChange={(st) => updatePlayerPref('subtitleStyle', st)}
                        containerClassName="grid grid-cols-2 gap-1.5"
                        buttonClassName="px-2.5 py-2 text-[12.5px]"
                        getTestId={(st) => `prefs-sub-style-${st}`}
                        renderLabel={(st) =>
                          isPt
                            ? SUBTITLE_STYLE_LABELS[st].pt
                            : SUBTITLE_STYLE_LABELS[st].en
                        }
                      />
                    </section>

                    <section className="space-y-2">
                      <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                        {isPt ? 'Posição vertical' : 'Vertical position'}
                      </p>
                      <PreferencesOptionGroup
                        options={SUBTITLE_POSITION_OPTIONS}
                        value={playerPrefs.subtitleBottomPosition}
                        onChange={(pos) =>
                          updatePlayerPref('subtitleBottomPosition', pos)
                        }
                        containerClassName="grid grid-cols-3 gap-1.5"
                        buttonClassName="py-2 text-[12.5px]"
                        getTestId={(pos) => `prefs-sub-pos-${pos}`}
                        renderLabel={(pos) =>
                          isPt
                            ? SUBTITLE_POSITION_LABELS[pos].pt
                            : SUBTITLE_POSITION_LABELS[pos].en
                        }
                      />
                    </section>
                  </div>

                  {/* Playback Behavior Row */}
                  <section className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-[var(--border-hairline)] pt-5">
                    <PreferencesSwitchRow
                      labelId="prefs-autoplay-next-label"
                      label={
                        isPt ? 'Próximo episódio automático' : 'Autoplay next'
                      }
                      description={
                        isPt
                          ? 'Inicia o próximo ao acabar'
                          : 'Queue next episode'
                      }
                      checked={playerPrefs.autoplayNext}
                      onToggle={() =>
                        updatePlayerPref(
                          'autoplayNext',
                          !playerPrefs.autoplayNext
                        )
                      }
                    />

                    <div className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 px-4 py-3">
                      <span className="text-[13px] font-medium text-[var(--text-primary)]">
                        {isPt ? 'Avanço / Retrocesso' : 'Seek interval'}
                      </span>
                      <PreferencesOptionGroup
                        options={SEEK_INTERVAL_OPTIONS}
                        value={playerPrefs.seekIntervalSeconds}
                        onChange={(sec) =>
                          updatePlayerPref('seekIntervalSeconds', sec)
                        }
                        variant="pill"
                        containerClassName="flex items-center gap-1"
                        renderLabel={(sec) => `${sec}s`}
                      />
                    </div>
                  </section>

                  {/* Preferred Audio, Subtitle Language & Live Auto-Translate */}
                  <section className="space-y-4 border-t border-[var(--border-hairline)] pt-5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                          {isPt
                            ? 'Idioma de áudio preferido'
                            : 'Preferred audio language'}
                        </p>
                        <PreferencesOptionGroup
                          options={PREFERRED_AUDIO_LANG_OPTIONS}
                          value={playerPrefs.preferredAudioLang}
                          onChange={(lang) =>
                            updatePlayerPref('preferredAudioLang', lang)
                          }
                          containerClassName="grid grid-cols-2 gap-1.5"
                          buttonClassName="px-2.5 py-1.5 text-[12px]"
                          renderLabel={(lang) =>
                            isPt
                              ? PREFERRED_AUDIO_LANG_LABELS[lang].pt
                              : PREFERRED_AUDIO_LANG_LABELS[lang].en
                          }
                        />
                      </div>

                      <div className="space-y-1.5">
                        <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                          {isPt
                            ? 'Idioma de legenda preferido'
                            : 'Preferred subtitle language'}
                        </p>
                        <PreferencesOptionGroup
                          options={PREFERRED_SUBTITLE_LANG_OPTIONS}
                          value={playerPrefs.preferredSubtitleLang}
                          onChange={(lang) =>
                            updatePlayerPref('preferredSubtitleLang', lang)
                          }
                          containerClassName="grid grid-cols-2 gap-1.5"
                          buttonClassName="px-2.5 py-1.5 text-[12px]"
                          renderLabel={(lang) =>
                            isPt
                              ? PREFERRED_SUBTITLE_LANG_LABELS[lang].pt
                              : PREFERRED_SUBTITLE_LANG_LABELS[lang].en
                          }
                        />
                      </div>
                    </div>

                    <PreferencesSwitchRow
                      labelId="prefs-autotranslate-label"
                      testId="prefs-autotranslate-toggle"
                      className="gap-4"
                      label={
                        <span className="flex items-center gap-1.5">
                          <Languages className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
                          <span>
                            {isPt
                              ? 'Tradução simultânea quando faltar meu idioma'
                              : 'Auto-translate subtitles when my language is missing'}
                          </span>
                        </span>
                      }
                      description={
                        isPt
                          ? 'Prioriza tradução automática caso o arquivo só tenha legendas em inglês ou japonês.'
                          : 'Prioritizes automatic live translation when only English or Japanese captions are available.'
                      }
                      checked={playerPrefs.autoTranslateSubtitles}
                      onToggle={() =>
                        updatePlayerPref(
                          'autoTranslateSubtitles',
                          !playerPrefs.autoTranslateSubtitles
                        )
                      }
                    />

                    <PreferencesSwitchRow
                      labelId="prefs-audio-assisted-translate-label"
                      testId="prefs-audio-assisted-translate-switch"
                      className="gap-4"
                      label={
                        <span className="flex items-center gap-1.5">
                          <AudioWaveform className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
                          <span>
                            {isPt
                              ? 'Ouvir áudio original na tradução IA (Gênero + Entonação)'
                              : 'Listen to original audio in AI translation (Gender + Tone)'}
                          </span>
                        </span>
                      }
                      description={
                        isPt
                          ? 'Opcional (Modo IA + Google Drive): envia trechos curtos do áudio japonês junto com o elenco do anime para acertar concordância de gênero (ex.: “Obrigada” vs “Obrigado”).'
                          : 'Optional (AI Mode + Google Drive): sends short Japanese audio clips alongside the anime cast roster to improve grammatical gender agreement.'
                      }
                      checked={playerPrefs.audioAssistedSubtitleTranslation}
                      onToggle={() =>
                        updatePlayerPref(
                          'audioAssistedSubtitleTranslation',
                          !playerPrefs.audioAssistedSubtitleTranslation
                        )
                      }
                    />
                  </section>
                </div>
              )}

              {/* TAB 4: PLATFORMS & CROSS-PLATFORM LAUNCHER */}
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
                  <PreferencesSwitchRow
                    labelId="prefs-tv-dpad-label"
                    testId="toggle-tv-dpad-mode"
                    density="md"
                    label={
                      isPt
                        ? 'Modo TV 10-Foot · D-Pad e Controle (Android TV)'
                        : '10-Foot TV Mode · D-Pad & Gamepad (Android TV)'
                    }
                    description={
                      isPt
                        ? 'Ativa navegação espacial 2D (↑↓←→, OK, Voltar e controles Bluetooth/USB), escala de TV e foco luminoso nos posters. Detectado automaticamente no Android TV.'
                        : 'Enables 2D spatial navigation (D-Pad, Select, Back, and Bluetooth/USB gamepads), 10-foot TV scaling, and elevated poster focus. Auto-enabled on Android TV.'
                    }
                    checked={editingProfile.tvNavigationEnabled}
                    onToggle={() =>
                      onUpdateProfile(editingProfile.id, {
                        tvNavigationEnabled: !editingProfile.tvNavigationEnabled,
                      })
                    }
                  />
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
});

import { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Heart,
  Image as ImageIcon,
  Link2,
  Sparkles,
  Trash2,
  Upload,
  User as UserIcon,
  X,
} from 'lucide-react';
import { Button } from '@/src/components/ui/button';
import { useI18n } from '@/src/hooks/useI18n';
import type { CachedAnimeCharacterAvatar } from '@/src/lib/anime-details-cache';
import type { FavoriteCharacterItem } from '@/src/lib/mal-favorites';
import {
  getProfileInitials,
  getWallpaperPresetCss,
  isSafeMediaDataOrHttpUrl,
  PROFILE_AVATAR_PRESETS,
  PROFILE_WALLPAPER_PRESETS,
  type ProfileSurfaceTheme,
  type UserProfile,
} from '@/src/lib/profiles';
import {
  assessWallpaperQuality,
  type MediaWallpaperItem,
} from '@/src/lib/wallpapers';
import { cn } from '@/src/lib/utils';

const EASE_OUT = [0.23, 1, 0.32, 1] as const;

type EditorSubView = 'main' | 'avatar' | 'wallpaper';

export interface ProfileEditorDraft {
  name: string;
  avatarUrl: string | null;
  avatarPreset: string;
  wallpaperUrl: string | null;
  wallpaperPreset: string;
  surfaceTheme: ProfileSurfaceTheme;
}

interface ProfileEditorSheetProps {
  mode: 'create' | 'edit';
  initialProfile?: UserProfile;
  canDelete: boolean;
  googlePhotoUrl: string | null;
  favoriteCharacters: FavoriteCharacterItem[];
  cachedCharacters: CachedAnimeCharacterAvatar[];
  libraryWallpapers: MediaWallpaperItem[];
  onSave: (draft: ProfileEditorDraft) => void;
  onCancel: () => void;
  onDelete?: () => void;
  onOpenMalSync?: () => void;
}

function readImageFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Invalid image type'));
      return;
    }
    if (file.size > 1_800_000) {
      reject(new Error('Image too large'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read file'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

function getCleanHttpDraft(url: string | null | undefined): string {
  if (!url) return '';
  return url.startsWith('http://') || url.startsWith('https://') ? url : '';
}

export function ProfileEditorSheet({
  mode,
  initialProfile,
  canDelete,
  googlePhotoUrl,
  favoriteCharacters,
  cachedCharacters,
  libraryWallpapers,
  onSave,
  onCancel,
  onDelete,
  onOpenMalSync,
}: ProfileEditorSheetProps) {
  const { locale } = useI18n();
  const isPt = locale === 'pt-BR';
  const prefersReducedMotion = useReducedMotion();

  const [subView, setSubView] = useState<EditorSubView>('main');
  const [name, setName] = useState(initialProfile?.name ?? '');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(
    initialProfile?.avatarUrl ?? null
  );
  const [avatarPreset, setAvatarPreset] = useState<string>(
    initialProfile?.avatarPreset ?? 'blue'
  );
  const [wallpaperUrl, setWallpaperUrl] = useState<string | null>(
    initialProfile?.wallpaperUrl ?? null
  );
  const [wallpaperPreset, setWallpaperPreset] = useState<string>(
    initialProfile?.wallpaperPreset ?? 'tahoe-dusk'
  );
  const [surfaceTheme] = useState<ProfileSurfaceTheme>(
    initialProfile?.surfaceTheme ?? 'tahoe'
  );

  const [showAvatarUrlInput, setShowAvatarUrlInput] = useState(false);
  const [avatarUrlInput, setAvatarUrlInput] = useState(() =>
    getCleanHttpDraft(initialProfile?.avatarUrl)
  );
  const [showWallpaperUrlInput, setShowWallpaperUrlInput] = useState(false);
  const [wallpaperUrlInput, setWallpaperUrlInput] = useState(() =>
    getCleanHttpDraft(initialProfile?.wallpaperUrl)
  );
  const [mediaNotice, setMediaNotice] = useState<string | null>(null);
  const [rejectedWallpapers, setRejectedWallpapers] = useState<
    Record<string, boolean>
  >({});

  const visibleLibraryWallpapers = useMemo(
    () => libraryWallpapers.filter((wp) => !rejectedWallpapers[wp.url]),
    [libraryWallpapers, rejectedWallpapers]
  );

  const avatarFileRef = useRef<HTMLInputElement | null>(null);
  const wallpaperFileRef = useRef<HTMLInputElement | null>(null);

  const activePresetMeta = useMemo(
    () =>
      PROFILE_AVATAR_PRESETS.find((p) => p.id === avatarPreset) ??
      PROFILE_AVATAR_PRESETS[0],
    [avatarPreset]
  );

  const activeWallpaperPresetMeta = useMemo(
    () =>
      PROFILE_WALLPAPER_PRESETS.find((w) => w.id === wallpaperPreset) ??
      PROFILE_WALLPAPER_PRESETS[0],
    [wallpaperPreset]
  );

  const favoriteCharacterAvatars = useMemo(
    () => favoriteCharacters.filter((c) => Boolean(c.imageUrl)),
    [favoriteCharacters]
  );

  const libraryCharacterAvatars = useMemo(() => {
    const favUrls = new Set(
      favoriteCharacterAvatars.map((c) => c.imageUrl?.trim())
    );
    return cachedCharacters
      .filter((c) => !favUrls.has(c.imageUrl.trim()))
      .slice(0, 18);
  }, [cachedCharacters, favoriteCharacterAvatars]);

  const previewName =
    name.trim() ||
    (mode === 'create'
      ? isPt
        ? 'Novo perfil'
        : 'New profile'
      : initialProfile?.name ?? 'REPLAY');

  const wallpaperLayerKey = wallpaperUrl
    ? `img:${wallpaperUrl.slice(0, 96)}`
    : `preset:${wallpaperPreset}`;

  const handleAvatarUpload = async (file: File | null) => {
    if (!file) return;
    try {
      const dataUrl = await readImageFileAsDataUrl(file);
      setAvatarUrl(dataUrl);
      setAvatarUrlInput('');
      setMediaNotice(null);
    } catch {
      setMediaNotice(
        isPt
          ? 'Use uma imagem PNG/JPG/WebP de até 1,8 MB.'
          : 'Use a PNG/JPG/WebP image up to 1.8 MB.'
      );
    } finally {
      if (avatarFileRef.current) avatarFileRef.current.value = '';
    }
  };

  const handleWallpaperUpload = async (file: File | null) => {
    if (!file) return;
    try {
      const dataUrl = await readImageFileAsDataUrl(file);
      setWallpaperUrl(dataUrl);
      setWallpaperUrlInput('');
      setMediaNotice(null);
    } catch {
      setMediaNotice(
        isPt
          ? 'Use uma imagem PNG/JPG/WebP de até 1,8 MB.'
          : 'Use a PNG/JPG/WebP image up to 1.8 MB.'
      );
    } finally {
      if (wallpaperFileRef.current) wallpaperFileRef.current.value = '';
    }
  };

  const canSubmit = name.trim().length > 0;

  const handleConfirm = () => {
    if (!canSubmit) return;
    onSave({
      name: name.trim().slice(0, 40),
      avatarUrl,
      avatarPreset,
      wallpaperUrl,
      wallpaperPreset,
      surfaceTheme,
    });
  };

  const avatarSummaryLabel = avatarUrl
    ? avatarUrl.startsWith('data:image/')
      ? isPt
        ? 'Imagem enviada'
        : 'Uploaded photo'
      : favoriteCharacterAvatars.find((c) => c.imageUrl === avatarUrl)?.name ??
        libraryCharacterAvatars.find((c) => c.imageUrl === avatarUrl)?.name ??
        (googlePhotoUrl && avatarUrl === googlePhotoUrl
          ? isPt
            ? 'Foto do Google'
            : 'Google photo'
          : isPt
            ? 'Imagem personalizada'
            : 'Custom photo')
    : activePresetMeta.label;

  const wallpaperSummaryLabel = wallpaperUrl
    ? wallpaperUrl.startsWith('data:image/')
      ? isPt
        ? 'Imagem enviada'
        : 'Uploaded image'
      : libraryWallpapers.find((w) => w.url === wallpaperUrl)?.mediaTitle ??
        libraryWallpapers.find((w) => w.url === wallpaperUrl)?.label ??
        (isPt ? 'Imagem personalizada' : 'Custom image')
    : activeWallpaperPresetMeta.label;

  return (
    <motion.div
      key="profile-editor-sheet"
      data-testid="profile-editor-sheet"
      initial={
        prefersReducedMotion
          ? { opacity: 0 }
          : { opacity: 0, scale: 0.96, y: 10 }
      }
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={
        prefersReducedMotion
          ? { opacity: 0 }
          : { opacity: 0, scale: 0.97, y: 8 }
      }
      transition={{ duration: 0.24, ease: EASE_OUT }}
      className="relative z-10 mt-auto mx-0 flex h-[92dvh] w-full max-w-[920px] flex-col overflow-hidden rounded-t-[26px] rounded-b-none border border-b-0 border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_32px_90px_rgba(0,0,0,0.28)] dark:shadow-[0_36px_100px_rgba(0,0,0,0.62)] md:my-auto md:mx-3 md:h-[min(86dvh,640px)] md:flex-row md:rounded-[26px] md:border-b"
    >
      {/* Hidden File Inputs */}
      <input
        ref={avatarFileRef}
        type="file"
        accept="image/*"
        onChange={(e) => void handleAvatarUpload(e.target.files?.[0] ?? null)}
        className="sr-only"
      />
      <input
        ref={wallpaperFileRef}
        type="file"
        accept="image/*"
        onChange={(e) =>
          void handleWallpaperUpload(e.target.files?.[0] ?? null)
        }
        className="sr-only"
      />

      {/* LEFT SPLIT PANE: Live Full-Bleed Atmospheric Wallpaper + Centered Circular Avatar */}
      <div className="relative flex h-[220px] shrink-0 flex-col items-center justify-center overflow-hidden bg-[#101114] md:h-auto md:w-[44%]">
        <AnimatePresence mode="sync" initial={false}>
          <motion.div
            key={wallpaperLayerKey}
            aria-hidden="true"
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 1.04 }
            }
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.28, ease: EASE_OUT }}
            className="absolute inset-0 bg-cover bg-center will-change-[opacity,transform]"
            style={{
              backgroundImage: wallpaperUrl
                ? `url("${wallpaperUrl}")`
                : getWallpaperPresetCss(wallpaperPreset),
            }}
          />
        </AnimatePresence>

        {/* Soft cinema legibility scrim */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/72 via-black/22 to-black/32"
        />

        {/* Centered Concentric Preview Avatar & Profile Name */}
        <div className="relative z-10 flex flex-col items-center gap-3.5 px-6 text-center">
          <div className="flex items-center justify-center rounded-full p-[4px] ring-[2.5px] ring-white/85 shadow-[0_18px_46px_rgba(0,0,0,0.48)]">
            {avatarUrl ? (
              <span className="flex h-28 w-28 sm:h-32 sm:w-32 shrink-0 overflow-hidden rounded-full bg-black/40">
                <img
                  src={avatarUrl}
                  alt={previewName}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover object-top"
                />
              </span>
            ) : (
              <span
                className="flex h-28 w-28 sm:h-32 sm:w-32 shrink-0 items-center justify-center rounded-full text-[34px] font-semibold tracking-tight select-none"
                style={{
                  backgroundColor: activePresetMeta.bg,
                  color: activePresetMeta.fg,
                }}
              >
                {getProfileInitials(previewName)}
              </span>
            )}
          </div>
          <p className="apple-display max-w-[240px] truncate text-[20px] font-semibold tracking-[-0.02em] text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.6)]">
            {previewName}
          </p>
        </div>
      </div>

      {/* RIGHT SPLIT PANE: Calm Apple-Style Grouped Form & Sub-Pickers */}
      <div className="flex min-h-0 flex-1 flex-col bg-[var(--bg-surface)]">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-6 py-4">
          <div className="flex min-w-0 items-center gap-2">
            {subView !== 'main' && (
              <button
                type="button"
                onClick={() => {
                  setSubView('main');
                  setMediaNotice(null);
                }}
                aria-label={isPt ? 'Voltar' : 'Back'}
                data-testid="profile-editor-back"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <ChevronLeft className="h-4.5 w-4.5" strokeWidth={2.2} />
              </button>
            )}
            <h2 className="apple-display truncate text-[21px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
              {subView === 'avatar'
                ? isPt
                  ? 'Escolher avatar'
                  : 'Choose avatar'
                : subView === 'wallpaper'
                  ? isPt
                    ? 'Escolher papel de parede'
                    : 'Choose wallpaper'
                  : mode === 'create'
                    ? isPt
                      ? 'Novo perfil'
                      : 'New profile'
                    : isPt
                      ? 'Preferências do perfil'
                      : 'Profile preferences'}
            </h2>
          </div>

          <button
            type="button"
            onClick={onCancel}
            aria-label={isPt ? 'Fechar' : 'Close'}
            data-testid="profile-editor-close"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body with Smooth Sub-View Transitions */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-5">
          <AnimatePresence mode="wait" initial={false}>
            {subView === 'main' && (
              <motion.div
                key="editor-main"
                initial={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, x: -10 }
                }
                animate={{ opacity: 1, x: 0 }}
                exit={
                  prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: -10 }
                }
                transition={{ duration: 0.18, ease: EASE_OUT }}
                className="space-y-3"
              >
                {/* Row 1: Profile Name */}
                <label className="flex items-center justify-between gap-4 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 px-4 py-3.5 transition-[border-color,background-color,box-shadow] focus-within:border-[var(--accent)] focus-within:bg-[var(--bg-subtle)] focus-within:ring-2 focus-within:ring-[var(--accent)]/35">
                  <span className="shrink-0 text-[14px] font-medium text-[var(--text-primary)]">
                    {isPt ? 'Nome do perfil' : 'Profile name'}
                  </span>
                  <input
                    type="text"
                    autoFocus={mode === 'create'}
                    maxLength={40}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && canSubmit) {
                        e.preventDefault();
                        handleConfirm();
                      }
                    }}
                    placeholder={isPt ? 'Ex: Sala TV' : 'e.g. Living Room'}
                    data-testid="profile-editor-name-input"
                    className="w-full min-w-0 rounded-md bg-transparent text-right text-[14px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/45"
                  />
                </label>

                {/* Row 2: Change Avatar */}
                <button
                  type="button"
                  onClick={() => setSubView('avatar')}
                  data-testid="profile-editor-open-avatar"
                  className="flex w-full items-center justify-between gap-4 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 px-4 py-3.5 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                >
                  <span className="text-[14px] font-medium text-[var(--text-primary)]">
                    {isPt ? 'Mudar avatar' : 'Change avatar'}
                  </span>
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span className="truncate max-w-[150px] text-[13px] text-[var(--text-secondary)]">
                      {avatarSummaryLabel}
                    </span>
                    {avatarUrl ? (
                      <img
                        src={avatarUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="h-7 w-7 shrink-0 rounded-full object-cover object-top ring-1 ring-[var(--cover-ring)]"
                      />
                    ) : (
                      <span
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold ring-1 ring-[var(--cover-ring)]"
                        style={{
                          backgroundColor: activePresetMeta.bg,
                          color: activePresetMeta.fg,
                        }}
                      >
                        {getProfileInitials(previewName)}
                      </span>
                    )}
                    <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-tertiary)]" />
                  </span>
                </button>

                {/* Row 3: Change Wallpaper */}
                <button
                  type="button"
                  onClick={() => setSubView('wallpaper')}
                  data-testid="profile-editor-open-wallpaper"
                  className="flex w-full items-center justify-between gap-4 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 px-4 py-3.5 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                >
                  <span className="text-[14px] font-medium text-[var(--text-primary)]">
                    {isPt ? 'Mudar papel de parede' : 'Change wallpaper'}
                  </span>
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span className="truncate max-w-[150px] text-[13px] text-[var(--text-secondary)]">
                      {wallpaperSummaryLabel}
                    </span>
                    <span
                      className="h-7 w-11 shrink-0 rounded-lg bg-cover bg-center ring-1 ring-[var(--cover-ring)]"
                      style={{
                        backgroundImage: wallpaperUrl
                          ? `url("${wallpaperUrl}")`
                          : getWallpaperPresetCss(wallpaperPreset),
                      }}
                    />
                    <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-tertiary)]" />
                  </span>
                </button>
              </motion.div>
            )}

            {subView === 'avatar' && (
              <motion.div
                key="editor-avatar"
                initial={
                  prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: 12 }
                }
                animate={{ opacity: 1, x: 0 }}
                exit={
                  prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: 12 }
                }
                transition={{ duration: 0.18, ease: EASE_OUT }}
                className="space-y-6"
              >
                {/* Favorite Characters (MAL Top-10 & Library Favorites) */}
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--text-primary)]">
                      <Heart className="h-3.5 w-3.5 fill-[var(--accent)] text-[var(--accent)]" />
                      <span>
                        {isPt
                          ? 'Seus personagens favoritos'
                          : 'Your favorite characters'}
                      </span>
                    </p>
                    {onOpenMalSync && (
                      <button
                        type="button"
                        onClick={onOpenMalSync}
                        className="text-[12px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                      >
                        {isPt ? 'Sincronizar MAL' : 'Sync MAL'}
                      </button>
                    )}
                  </div>

                  {favoriteCharacterAvatars.length > 0 ? (
                    <div
                      data-testid="avatar-favorite-characters-grid"
                      className="grid grid-cols-5 gap-2.5"
                    >
                      {favoriteCharacterAvatars.map((char) => {
                        const selected = avatarUrl === char.imageUrl;
                        return (
                          <button
                            key={char.id}
                            type="button"
                            title={char.name}
                            onClick={() => {
                              setAvatarUrl(char.imageUrl);
                              setAvatarUrlInput(
                                getCleanHttpDraft(char.imageUrl)
                              );
                            }}
                            className="group flex flex-col items-center gap-1.5 cursor-pointer"
                          >
                            <span
                              className={cn(
                                'relative flex h-14 w-14 items-center justify-center rounded-full p-[2px] transition-transform duration-150 replay-group-hover-zoom',
                                selected
                                  ? 'ring-2 ring-[var(--accent)]'
                                  : 'ring-1 ring-[var(--border-strong)] group-hover:ring-[var(--text-secondary)]'
                              )}
                            >
                              <img
                                src={char.imageUrl!}
                                alt={char.name}
                                loading="lazy"
                                referrerPolicy="no-referrer"
                                className="h-full w-full rounded-full object-cover object-top"
                              />
                              {selected && (
                                <span className="absolute -bottom-0.5 -right-0.5 flex h-4.5 w-4.5 items-center justify-center rounded-full bg-[var(--accent)] text-white shadow-sm">
                                  <Check className="h-2.5 w-2.5" strokeWidth={3} />
                                </span>
                              )}
                            </span>
                            <span className="w-full truncate text-center text-[11px] text-[var(--text-secondary)]">
                              {char.name}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60 px-3.5 py-3 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                      {isPt
                        ? 'Favorite personagens no elenco dos seus animes ou sincronize seus favoritos do MyAnimeList para usá-los como foto de perfil.'
                        : 'Favorite characters in any anime Main Cast or sync your MyAnimeList favorites to use them here.'}
                    </div>
                  )}
                </section>

                {/* Characters from Opened Anime Library */}
                {libraryCharacterAvatars.length > 0 && (
                  <section className="space-y-2.5">
                    <p className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--text-primary)]">
                      <Sparkles className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                      <span>
                        {isPt
                          ? 'Elenco dos seus animes'
                          : 'From your anime cast'}
                      </span>
                    </p>
                    <div className="grid grid-cols-5 gap-2.5">
                      {libraryCharacterAvatars.slice(0, 10).map((char) => {
                        const selected = avatarUrl === char.imageUrl;
                        return (
                          <button
                            key={char.id}
                            type="button"
                            title={`${char.name} · ${char.animeTitle}`}
                            onClick={() => {
                              setAvatarUrl(char.imageUrl);
                              setAvatarUrlInput(
                                getCleanHttpDraft(char.imageUrl)
                              );
                            }}
                            className="group flex flex-col items-center gap-1.5 cursor-pointer"
                          >
                            <span
                              className={cn(
                                'relative flex h-14 w-14 items-center justify-center rounded-full p-[2px] transition-transform duration-150 replay-group-hover-zoom',
                                selected
                                  ? 'ring-2 ring-[var(--accent)]'
                                  : 'ring-1 ring-[var(--border-strong)] group-hover:ring-[var(--text-secondary)]'
                              )}
                            >
                              <img
                                src={char.imageUrl}
                                alt={char.name}
                                loading="lazy"
                                referrerPolicy="no-referrer"
                                className="h-full w-full rounded-full object-cover object-top"
                              />
                              {selected && (
                                <span className="absolute -bottom-0.5 -right-0.5 flex h-4.5 w-4.5 items-center justify-center rounded-full bg-[var(--accent)] text-white shadow-sm">
                                  <Check className="h-2.5 w-2.5" strokeWidth={3} />
                                </span>
                              )}
                            </span>
                            <span className="w-full truncate text-center text-[11px] text-[var(--text-secondary)]">
                              {char.name}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* Quick Actions: Upload Photo, Google Account Photo, Link */}
                <section className="space-y-2.5">
                  <p className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                    {isPt ? 'Foto personalizada' : 'Custom photo'}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => avatarFileRef.current?.click()}
                      className="inline-flex h-9 items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3.5 text-[13px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>{isPt ? 'Enviar foto' : 'Upload photo'}</span>
                    </button>

                    {googlePhotoUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setAvatarUrl(googlePhotoUrl);
                          setAvatarUrlInput(googlePhotoUrl);
                        }}
                        className={cn(
                          'inline-flex h-9 items-center gap-2 rounded-xl border px-3 text-[13px] font-medium transition-colors cursor-pointer',
                          avatarUrl === googlePhotoUrl
                            ? 'border-[var(--accent)] bg-[var(--bg-active)] text-[var(--accent)]'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                        )}
                      >
                        <UserIcon className="h-3.5 w-3.5" />
                        <span>{isPt ? 'Foto do Google' : 'Google photo'}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setShowAvatarUrlInput((prev) => !prev)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] px-3 text-[12.5px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <Link2 className="h-3.5 w-3.5" />
                      <span>{isPt ? 'Colar link' : 'Paste URL'}</span>
                    </button>
                  </div>

                  {showAvatarUrlInput && (
                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="url"
                        value={avatarUrlInput}
                        onChange={(e) => setAvatarUrlInput(e.target.value)}
                        placeholder="https://..."
                        className="h-9 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/40"
                      />
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        disabled={!isSafeMediaDataOrHttpUrl(avatarUrlInput)}
                        onClick={() => {
                          if (isSafeMediaDataOrHttpUrl(avatarUrlInput)) {
                            setAvatarUrl(avatarUrlInput.trim());
                            setShowAvatarUrlInput(false);
                          }
                        }}
                      >
                        {isPt ? 'Aplicar' : 'Apply'}
                      </Button>
                    </div>
                  )}

                  {mediaNotice && (
                    <p className="text-[12px] text-[var(--danger)]">{mediaNotice}</p>
                  )}
                </section>

                {/* Monogram / Color Presets */}
                <section className="space-y-2.5">
                  <p className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                    {isPt ? 'Iniciais e cor' : 'Initials & color'}
                  </p>
                  <div className="flex flex-wrap items-center gap-2.5">
                    {PROFILE_AVATAR_PRESETS.map((preset) => {
                      const selected =
                        !avatarUrl && avatarPreset === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          title={preset.label}
                          onClick={() => {
                            setAvatarPreset(preset.id);
                            setAvatarUrl(null);
                            setAvatarUrlInput('');
                          }}
                          className={cn(
                            'flex h-9 w-9 items-center justify-center rounded-full transition-transform cursor-pointer',
                            selected
                              ? 'ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg-surface)] scale-105'
                              : 'opacity-85 hover:opacity-100'
                          )}
                          style={{ backgroundColor: preset.bg }}
                        >
                          {selected && (
                            <Check className="h-4 w-4 text-white" strokeWidth={2.5} />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </section>
              </motion.div>
            )}

            {subView === 'wallpaper' && (
              <motion.div
                key="editor-wallpaper"
                initial={
                  prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: 12 }
                }
                animate={{ opacity: 1, x: 0 }}
                exit={
                  prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: 12 }
                }
                transition={{ duration: 0.18, ease: EASE_OUT }}
                className="space-y-6"
              >
                {/* Atmospheric Native Themes */}
                <section className="space-y-2.5">
                  <p className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                    {isPt ? 'Temas atmosféricos' : 'Atmospheric presets'}
                  </p>
                  <div className="grid grid-cols-2 gap-2.5">
                    {PROFILE_WALLPAPER_PRESETS.map((wp) => {
                      const selected =
                        !wallpaperUrl && wallpaperPreset === wp.id;
                      return (
                        <button
                          key={wp.id}
                          type="button"
                          onClick={() => {
                            setWallpaperPreset(wp.id);
                            setWallpaperUrl(null);
                            setWallpaperUrlInput('');
                          }}
                          className={cn(
                            'relative h-20 overflow-hidden rounded-2xl border text-left transition-[border-color,box-shadow] duration-150 cursor-pointer',
                            selected
                              ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/40'
                              : 'border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                          )}
                          style={{ backgroundImage: wp.cssBackground }}
                        >
                          <span className="absolute inset-x-3 bottom-2 truncate text-[12px] font-medium text-white/92">
                            {wp.label}
                          </span>
                          {selected && (
                            <span className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--accent)] text-white">
                              <Check className="h-3 w-3" strokeWidth={3} />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* Library Anime & Game Artwork (HD Quality Verified) */}
                {visibleLibraryWallpapers.length > 0 && (
                  <section className="space-y-2.5">
                    <p className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                      {isPt
                        ? 'Da galeria dos seus títulos'
                        : 'From your library'}
                    </p>
                    <div className="grid grid-cols-2 gap-2.5">
                      {visibleLibraryWallpapers.slice(0, 12).map((wp) => {
                        const selected = wallpaperUrl === wp.url;
                        return (
                          <button
                            key={wp.id + wp.url}
                            type="button"
                            onClick={() => {
                              setWallpaperUrl(wp.url);
                              setWallpaperUrlInput(getCleanHttpDraft(wp.url));
                            }}
                            className={cn(
                              'group relative h-20 overflow-hidden rounded-2xl border bg-black/40 text-left transition-[border-color,box-shadow] duration-150 cursor-pointer',
                              selected
                                ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/40'
                                : 'border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                            )}
                          >
                            <img
                              src={wp.url}
                              alt={wp.label}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              onLoad={(e) => {
                                const img = e.currentTarget;
                                const assessment = assessWallpaperQuality({
                                  url: wp.url,
                                  source: wp.source,
                                  aspect: wp.aspect,
                                  width: img.naturalWidth,
                                  height: img.naturalHeight,
                                });
                                if (!assessment.isDesktopSafe) {
                                  setRejectedWallpapers((prev) => ({
                                    ...prev,
                                    [wp.url]: true,
                                  }));
                                }
                              }}
                              onError={() =>
                                setRejectedWallpapers((prev) => ({
                                  ...prev,
                                  [wp.url]: true,
                                }))
                              }
                              className="h-full w-full object-cover transition-transform duration-300 replay-group-hover-zoom"
                            />
                            <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent px-2.5 pb-1.5 pt-4 truncate text-[11px] font-medium text-white">
                              {wp.mediaTitle || wp.label}
                            </span>
                            {selected && (
                              <span className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--accent)] text-white">
                                <Check className="h-3 w-3" strokeWidth={3} />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* Upload or Paste URL */}
                <section className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => wallpaperFileRef.current?.click()}
                      className="inline-flex h-9 items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3.5 text-[13px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <ImageIcon className="h-3.5 w-3.5" />
                      <span>{isPt ? 'Enviar imagem' : 'Upload image'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowWallpaperUrlInput((prev) => !prev)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] px-3 text-[12.5px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <Link2 className="h-3.5 w-3.5" />
                      <span>{isPt ? 'Colar link' : 'Paste URL'}</span>
                    </button>
                  </div>

                  {showWallpaperUrlInput && (
                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="url"
                        value={wallpaperUrlInput}
                        onChange={(e) => setWallpaperUrlInput(e.target.value)}
                        placeholder="https://..."
                        className="h-9 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/40"
                      />
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        disabled={!isSafeMediaDataOrHttpUrl(wallpaperUrlInput)}
                        onClick={() => {
                          if (isSafeMediaDataOrHttpUrl(wallpaperUrlInput)) {
                            setWallpaperUrl(wallpaperUrlInput.trim());
                            setShowWallpaperUrlInput(false);
                          }
                        }}
                      >
                        {isPt ? 'Aplicar' : 'Apply'}
                      </Button>
                    </div>
                  )}

                  {mediaNotice && (
                    <p className="text-[12px] text-[var(--danger)]">{mediaNotice}</p>
                  )}
                </section>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Footer Actions */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-[var(--border-hairline)] px-5 sm:px-6 pt-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] md:py-4">
          <div>
            {mode === 'edit' && canDelete && onDelete && (
              <button
                type="button"
                onClick={onDelete}
                data-testid="profile-editor-delete"
                className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-[var(--danger)] transition-colors hover:bg-[var(--danger)]/12 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{isPt ? 'Excluir perfil' : 'Delete profile'}</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex h-9 items-center justify-center rounded-full px-4 text-[13.5px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {isPt ? 'Cancelar' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={!canSubmit}
              onClick={handleConfirm}
              data-testid="profile-editor-save"
              className="inline-flex h-9 items-center justify-center rounded-full bg-[var(--accent)] px-5 text-[13.5px] font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-[var(--accent-hover)] active:scale-[0.97] disabled:opacity-40 cursor-pointer"
            >
              {mode === 'create'
                ? isPt
                  ? 'Criar perfil'
                  : 'Create profile'
                : isPt
                  ? 'Concluído'
                  : 'Done'}
            </button>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Pencil, Plus, SlidersHorizontal, X } from 'lucide-react';
import { ProfileAvatarBadge } from '@/src/components/ProfileAvatarBadge';
import {
  ProfileEditorSheet,
  type ProfileEditorDraft,
} from '@/src/components/ProfileEditorSheet';
import type { PreferencesTab } from '@/src/components/ProfilePreferencesHub';
import { useI18n } from '@/src/hooks/useI18n';
import type { ThemeMode, ThemeTransitionOrigin } from '@/src/hooks/useTheme';
import type { DriveIndexSnapshot } from '@/src/lib/drive-indexer';
import type { GameItem } from '@/src/lib/games-logic';
import { lazyWithRetry } from '@/src/lib/lazy-retry';
import type {
  FavoriteCharacterItem,
  MalFavoritesSyncPayload,
} from '@/src/lib/mal-favorites';
import {
  createNewUserProfile,
  getWallpaperPresetCss,
  MAX_PROFILES,
  SURFACE_THEME_META,
  toSafeCssBackgroundImageUrl,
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
import {
  findVisibleElementBySelector,
  getVisibleFocusableElements,
  resolveRestoreFocusTarget,
  trapFocusKeydown,
} from '@/src/lib/focus-trap';
import { cn } from '@/src/lib/utils';

const EASE_OUT = [0.23, 1, 0.32, 1] as const;

const loadProfilePreferencesHub = () =>
  import('@/src/components/ProfilePreferencesHub').then((m) => ({
    default: m.ProfilePreferencesHub,
  }));

const ProfilePreferencesHub = lazyWithRetry(loadProfilePreferencesHub);

export type ProfileHubMode =
  | 'switcher'
  | 'preferences'
  | 'create-profile'
  | 'edit-profile';

const DIALOG_ARIA_LABELS: Record<ProfileHubMode, { pt: string; en: string }> = {
  switcher: { pt: 'Selecionar perfil', en: 'Select profile' },
  'create-profile': { pt: 'Novo perfil', en: 'New profile' },
  'edit-profile': { pt: 'Editar perfil', en: 'Edit profile' },
  preferences: { pt: 'Preferências do REPLAY', en: 'REPLAY Preferences' },
};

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

  const [mode, setMode] = useState<ProfileHubMode>(initialMode);
  const [editorReturnMode, setEditorReturnMode] = useState<
    'switcher' | 'preferences'
  >('switcher');
  const [preferencesReturnTarget, setPreferencesReturnTarget] = useState<
    'switcher' | 'close'
  >(initialMode === 'switcher' ? 'switcher' : 'close');
  const [activeTab, setActiveTab] = useState<PreferencesTab>('profile');
  const [editingProfileId, setEditingProfileId] = useState<string>(
    activeProfile.id
  );
  const [focusedSwitcherIndex, setFocusedSwitcherIndex] = useState(0);
  const [selectingProfileId, setSelectingProfileId] = useState<string | null>(
    null
  );
  const selectTimerRef = useRef<number | null>(null);

  const editingProfile = useMemo(
    () => profiles.find((p) => p.id === editingProfileId) ?? activeProfile,
    [profiles, editingProfileId, activeProfile]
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
  const modalContainerRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  // Sync modal state only on false -> true open transition (never wipe status when profiles mutate)
  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!justOpened) return;
    if (typeof document !== 'undefined') {
      const activeEl = document.activeElement as HTMLElement | null;
      previousFocusRef.current =
        activeEl && activeEl !== document.body ? activeEl : null;
    }
    setMode(initialMode);
    setEditorReturnMode(initialMode);
    setPreferencesReturnTarget(
      initialMode === 'switcher' ? 'switcher' : 'close'
    );
    setEditingProfileId(activeProfile.id);
    setSelectingProfileId(null);
    const activeIdx = profiles.findIndex((p) => p.id === activeProfile.id);
    setFocusedSwitcherIndex(activeIdx >= 0 ? activeIdx : 0);
  }, [open, initialMode, activeProfile.id, profiles]);

  const focusTimerRef = useRef<number | null>(null);

  const focusDialogContent = useCallback(
    (delayMs = 0) => {
      if (!open || typeof window === 'undefined') return;
      if (focusTimerRef.current !== null) {
        window.clearTimeout(focusTimerRef.current);
      }
      focusTimerRef.current = window.setTimeout(() => {
        focusTimerRef.current = null;
        const container = modalContainerRef.current;
        if (!container) return;
        const activeEl = document.activeElement;
        if (activeEl && activeEl !== container && container.contains(activeEl)) {
          return;
        }
        const preferred =
          mode === 'switcher'
            ? container.querySelector<HTMLElement>(
                `[data-testid="switcher-profile-${activeProfile.id}"]`
              )
            : null;
        const target =
          preferred ?? getVisibleFocusableElements(container)[0] ?? container;
        target.focus({ preventScroll: true });
      }, delayMs);
    },
    [open, mode, activeProfile.id]
  );

  // Move focus into the dialog on open & mode switches; restore focus cleanly on close (WCAG 2.4.3 / 2.4.11)
  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    focusDialogContent();
    return () => {
      if (focusTimerRef.current !== null) {
        window.clearTimeout(focusTimerRef.current);
        focusTimerRef.current = null;
      }
    };
  }, [open, focusDialogContent]);

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    return () => {
      if (focusTimerRef.current !== null) {
        window.clearTimeout(focusTimerRef.current);
        focusTimerRef.current = null;
      }
      const prevEl = previousFocusRef.current;
      previousFocusRef.current = null;
      const attemptRestore = (retriesLeft: number, delayMs: number) => {
        window.setTimeout(() => {
          const fallbackTrigger = findVisibleElementBySelector(
            '[data-testid="account-menu-trigger"]'
          );
          const restoreTarget = resolveRestoreFocusTarget(
            prevEl,
            fallbackTrigger
          );
          if (restoreTarget) {
            restoreTarget.focus({ preventScroll: true });
            if (document.activeElement === restoreTarget) return;
          }
          if (retriesLeft > 0) {
            attemptRestore(retriesLeft - 1, 20);
          }
        }, delayMs);
      };
      attemptRestore(2, 0);
    };
  }, [open]);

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

  const handleClosePreferences = useCallback(() => {
    if (preferencesReturnTarget === 'switcher') {
      setMode('switcher');
      return;
    }
    onClose();
  }, [preferencesReturnTarget, onClose]);

  // Keyboard & Android TV D-Pad navigation + WCAG Tab focus trap
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Tab') {
        trapFocusKeydown(modalContainerRef.current, event);
        return;
      }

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
          if (
            target &&
            (target.tagName === 'BUTTON' || target.tagName === 'INPUT')
          ) {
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

  const backdropBackgroundImage =
    toSafeCssBackgroundImageUrl(previewProfile.wallpaperUrl) ??
    getWallpaperPresetCss(previewProfile.wallpaperPreset);

  const handleSaveEditorDraft = useCallback(
    (draft: ProfileEditorDraft) => {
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
    },
    [
      mode,
      profiles,
      onCreateProfile,
      onUpdateProfile,
      editingProfile.id,
      editorReturnMode,
    ]
  );

  const handleSwitchToSwitcher = useCallback(() => {
    setMode('switcher');
  }, []);

  const handleOpenCustomizeProfile = useCallback(() => {
    setEditorReturnMode('preferences');
    setMode('edit-profile');
  }, []);

  const dialogLabel = isPt
    ? DIALOG_ARIA_LABELS[mode].pt
    : DIALOG_ARIA_LABELS[mode].en;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={modalContainerRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-label={dialogLabel}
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
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden"
            >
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
                  style={{ backgroundImage: backdropBackgroundImage }}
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

          <AnimatePresence
            mode="wait"
            initial={false}
            onExitComplete={() => focusDialogContent(32)}
          >
            {mode === 'switcher' ? (
              /* MODE 1: Full-Bleed Atmospheric Profile Switcher ("Quem está assistindo?") */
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
                      onPointerEnter={() => void loadProfilePreferencesHub()}
                      onFocus={() => void loadProfilePreferencesHub()}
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
              /* MODE 2: Apple Split-Screen Profile Creator / Editor Sheet */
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
              /* MODE 3: Categorized Apple System Settings Preferences Hub */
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
                className="relative z-10 flex h-full w-full items-end justify-center md:items-center"
              >
                <Suspense
                  fallback={
                    <div
                      role="status"
                      aria-live="polite"
                      className="relative z-10 mt-auto mx-0 flex h-[92dvh] w-full max-w-[940px] items-center justify-center rounded-t-[26px] border border-b-0 border-[var(--border-strong)] bg-[var(--bg-canvas)] shadow-[0_32px_90px_rgba(0,0,0,0.48)] md:my-auto md:mx-3 md:h-[min(86dvh,720px)] md:rounded-[24px] md:border-b"
                    >
                      <div className="flex flex-col items-center gap-3">
                        <span
                          aria-hidden="true"
                          className="h-6 w-6 animate-spin rounded-full border-2 border-[var(--border-subtle)] border-t-[var(--accent)]"
                        />
                        <span className="text-[13px] font-medium text-[var(--text-secondary)]">
                          {isPt ? 'Carregando preferências…' : 'Loading preferences…'}
                        </span>
                      </div>
                    </div>
                  }
                >
                  <ProfilePreferencesHub
                    activeTab={activeTab}
                    onSelectTab={setActiveTab}
                    profiles={profiles}
                    editingProfile={editingProfile}
                    onSelectEditingProfile={setEditingProfileId}
                    allItems={allItems}
                    favoriteCharacters={favoriteCharacters}
                    reusableGalleryWallpapers={reusableGalleryWallpapers}
                    driveIndexSnapshot={driveIndexSnapshot}
                    theme={theme}
                    onToggleTheme={onToggleTheme}
                    reduceTransparency={reduceTransparency}
                    onToggleReduceTransparency={onToggleReduceTransparency}
                    returnTarget={preferencesReturnTarget}
                    onClosePreferences={handleClosePreferences}
                    onCloseModal={onClose}
                    onSwitchToSwitcher={handleSwitchToSwitcher}
                    onOpenCustomizeProfile={handleOpenCustomizeProfile}
                    onUpdateProfile={onUpdateProfile}
                    onDeleteProfile={onDeleteProfile}
                    onSaveDriveIndex={onSaveDriveIndex}
                    onOpenOnboarding={onOpenOnboarding}
                    onApplyMalFavorites={onApplyMalFavorites}
                    onReady={focusDialogContent}
                  />
                </Suspense>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

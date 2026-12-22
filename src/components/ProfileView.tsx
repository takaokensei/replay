import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  BarChart3,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import type { User } from '@firebase/auth';
import { ActivityHeatmapSection } from '@/src/components/ActivityHeatmapSection';
import { AnimeCharacterModal } from '@/src/components/AnimeCharacterModal';
import { GameCover } from '@/src/components/GameCover';
import { GenreHoursChart } from '@/src/components/GenreHoursChart';
import { MilestoneMedallion } from '@/src/components/MilestoneMedallion';
import { ProfileAvatarBadge } from '@/src/components/ProfileSwitcherModal';
import { fetchAnimeCharacterDetailsCached } from '@/src/lib/anime-details-cache';
import {
  computeProfileStats,
  getItemMediaType,
  type AnimeCharacterItem,
  type GameItem,
  type GameStatus,
  type MediaType,
} from '@/src/lib/games-logic';
import {
  MAX_MAL_FAVORITE_ANIME,
  MAX_MAL_FAVORITE_CHARACTERS,
  type FavoriteCharacterItem,
} from '@/src/lib/mal-favorites';
import {
  computeLibraryMilestones,
  type LibraryMilestone,
} from '@/src/lib/milestones';
import {
  computeAnnualGoalStats,
  loadAnnualGoals,
  saveAnnualGoals,
  type AnnualGoals,
} from '@/src/lib/library-features';
import type { CompletionDateMap } from '@/src/lib/completion-dates';
import type { MalOAuthStatus } from '@/src/hooks/useMalOAuth';
import {
  getWallpaperPresetCss,
  toSafeCssBackgroundImageUrl,
  type UserProfile,
} from '@/src/lib/profiles';
import { useI18n } from '@/src/hooks/useI18n';
import type { ThemeMode, ThemeTransitionOrigin } from '@/src/hooks/useTheme';
import { APPLE_EASE } from '@/src/lib/motion';
import {
  buildProfileIdentitySegments,
  computeMetricSharePercent,
} from '@/src/lib/sheet-chrome';
import { cn } from '@/src/lib/utils';

interface ProfileViewProps {
  onBack: () => void;
  user: User | null;
  activeProfile: UserProfile;
  allItems: GameItem[];
  favoriteCharacters: FavoriteCharacterItem[];
  driveAvailableAnimeCount: number;
  driveRootFolderName?: string | null;
  onToggleFavoriteCharacter?: (character: FavoriteCharacterItem) => void;
  theme: ThemeMode;
  onToggleTheme: (origin?: ThemeTransitionOrigin) => void;
  onSelectMediaType: (mediaType: MediaType) => void;
  onOpenDriveCollection: () => void;
  onSelectItem: (item: GameItem) => void;
  onOpenImportExport: () => void;
  onOpenProfileSwitcher: () => void;
  onOpenPreferences: () => void;
  onOpenVisualStudio?: (initialTab?: 'wallpaper' | 'avatar') => void;
  initialCharacterId?: string | null;
  onConsumeInitialCharacter?: () => void;
  completionDates?: CompletionDateMap;
  malOAuthStatus?: MalOAuthStatus;
  malOAuthBusy?: boolean;
  onConnectMalOAuth?: () => void;
  onSyncMalOAuth?: () => void;
  onOpenRecap?: (year?: number) => void;
  onCelebrateMilestone?: (milestone: LibraryMilestone) => void;
}

const STATUS_SEGMENT_ORDER: Array<{
  key: GameStatus;
  barClass: string;
  dotClass: string;
}> = [
  {
    key: 'playing',
    barClass: 'bg-[var(--accent)]',
    dotClass: 'bg-[var(--accent)]',
  },
  {
    key: 'completed',
    barClass: 'bg-[var(--text-primary)]/80',
    dotClass: 'bg-[var(--text-primary)]/80',
  },
  {
    key: 'wishlist',
    barClass: 'bg-[var(--text-secondary)]/55',
    dotClass: 'bg-[var(--text-secondary)]/55',
  },
  {
    key: 'paused',
    barClass: 'bg-[var(--text-tertiary)]/45',
    dotClass: 'bg-[var(--text-tertiary)]/45',
  },
  {
    key: 'dropped',
    barClass: 'bg-[var(--text-tertiary)]/25',
    dotClass: 'bg-[var(--text-tertiary)]/25',
  },
];

export function ProfileView({
  onBack,
  user,
  activeProfile,
  allItems,
  favoriteCharacters,
  driveAvailableAnimeCount,
  driveRootFolderName,
  onToggleFavoriteCharacter,
  onSelectMediaType,
  onOpenDriveCollection,
  onSelectItem,
  onOpenProfileSwitcher,
  onOpenPreferences,
  onOpenVisualStudio,
  initialCharacterId = null,
  onConsumeInitialCharacter,
  completionDates = {},
  malOAuthStatus,
  malOAuthBusy = false,
  onConnectMalOAuth,
  onSyncMalOAuth,
  onOpenRecap,
  onCelebrateMilestone,
}: ProfileViewProps) {
  const { locale, t, format, translateGenre } = useI18n();
  const isPt = locale === 'pt-BR';
  const prefersReducedMotion = useReducedMotion();
  const currentYear = useMemo(() => new Date().getFullYear(), []);
  const [selectedGoalYear, setSelectedGoalYear] = useState<number>(currentYear);

  const stats = useMemo(() => computeProfileStats(allItems), [allItems]);
  const milestones = useMemo(
    () => computeLibraryMilestones(allItems, locale),
    [allItems, locale]
  );

  const [annualGoals, setAnnualGoals] = useState<AnnualGoals>(() =>
    loadAnnualGoals(activeProfile.id, currentYear)
  );
  const [editingGoals, setEditingGoals] = useState(false);
  const [draftAnimeTarget, setDraftAnimeTarget] = useState(String(annualGoals.animeTarget));
  const [draftGamesTarget, setDraftGamesTarget] = useState(String(annualGoals.gamesTarget));
  const [hoveredMonthIndex, setHoveredMonthIndex] = useState<number | null>(null);

  useEffect(() => {
    setSelectedGoalYear(currentYear);
  }, [activeProfile.id, currentYear]);

  useEffect(() => {
    const loaded = loadAnnualGoals(activeProfile.id, selectedGoalYear);
    setAnnualGoals(loaded);
    setDraftAnimeTarget(String(loaded.animeTarget));
    setDraftGamesTarget(String(loaded.gamesTarget));
    setEditingGoals(false);
    setHoveredMonthIndex(null);
  }, [activeProfile.id, selectedGoalYear]);

  const annualStats = useMemo(
    () => computeAnnualGoalStats(allItems, annualGoals, completionDates),
    [allItems, annualGoals, completionDates]
  );

  const monthShortLabels = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(locale, { month: 'narrow' });
    const fullFmt = new Intl.DateTimeFormat(locale, { month: 'short' });
    return Array.from({ length: 12 }, (_, idx) => ({
      narrow: fmt.format(new Date(selectedGoalYear, idx, 15)),
      short: fullFmt.format(new Date(selectedGoalYear, idx, 15)),
    }));
  }, [locale, selectedGoalYear]);

  const handleSaveAnnualGoals = () => {
    const next: AnnualGoals = {
      year: selectedGoalYear,
      animeTarget: Math.max(1, Math.min(500, Number(draftAnimeTarget) || 24)),
      gamesTarget: Math.max(1, Math.min(500, Number(draftGamesTarget) || 12)),
    };
    setAnnualGoals(next);
    saveAnnualGoals(activeProfile.id, next);
    setEditingGoals(false);
  };

  const [showPreviousMilestones, setShowPreviousMilestones] = useState(false);
  const [hoveredMilestoneId, setHoveredMilestoneId] = useState<string | null>(
    null
  );
  const [pinnedMilestoneId, setPinnedMilestoneId] = useState<string | null>(
    null
  );
  const [celebratingMilestoneId, setCelebratingMilestoneId] = useState<
    string | null
  >(null);
  const celebrateMilestoneTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (celebrateMilestoneTimerRef.current !== null) {
        window.clearTimeout(celebrateMilestoneTimerRef.current);
      }
    };
  }, []);

  const triggerMilestoneCelebrate = useCallback(
    (milestone: LibraryMilestone) => {
      if (celebrateMilestoneTimerRef.current !== null) {
        window.clearTimeout(celebrateMilestoneTimerRef.current);
      }
      setCelebratingMilestoneId(null);
      window.requestAnimationFrame(() => {
        setCelebratingMilestoneId(milestone.id);
      });
      celebrateMilestoneTimerRef.current = window.setTimeout(() => {
        setCelebratingMilestoneId((prev) =>
          prev === milestone.id ? null : prev
        );
      }, 950);
      onCelebrateMilestone?.(milestone);
    },
    [onCelebrateMilestone]
  );
  const [hoveredStatus, setHoveredStatus] = useState<GameStatus | null>(null);
  const [hoveredGenre, setHoveredGenre] = useState<string | null>(null);
  const [selectedCharIndex, setSelectedCharIndex] = useState<number | null>(
    null
  );
  const [resolvedCharactersMap, setResolvedCharactersMap] = useState<
    Record<string, { character: AnimeCharacterItem; animeTitle: string | null }>
  >({});
  const [loadingCharIds, setLoadingCharIds] = useState<Record<string, boolean>>(
    {}
  );
  const fetchedCharIdsRef = useRef<Set<string>>(new Set());
  const milestonesGridRef = useRef<HTMLDivElement | null>(null);

  const activeMilestoneId = hoveredMilestoneId ?? pinnedMilestoneId;

  // Dismiss any click-pinned milestone cleanly when clicking outside the grid
  useEffect(() => {
    if (!pinnedMilestoneId) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (
        milestonesGridRef.current &&
        event.target instanceof Node &&
        !milestonesGridRef.current.contains(event.target)
      ) {
        setPinnedMilestoneId(null);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [pinnedMilestoneId]);

  useEffect(() => {
    if (!initialCharacterId) return;
    const idx = favoriteCharacters.findIndex((c) => c.id === initialCharacterId);
    if (idx >= 0) {
      setSelectedCharIndex(idx);
    }
    onConsumeInitialCharacter?.();
  }, [initialCharacterId, favoriteCharacters, onConsumeInitialCharacter]);

  const favoriteAnime = useMemo(
    () =>
      allItems
        .filter((item) => getItemMediaType(item) === 'anime' && item.isFavorite)
        .slice(0, MAX_MAL_FAVORITE_ANIME),
    [allItems]
  );

  const favoriteGames = useMemo(
    () =>
      allItems
        .filter((item) => getItemMediaType(item) === 'game' && item.isFavorite)
        .slice(0, 10),
    [allItems]
  );

  // Real status & genre breakdowns for Apple Screen Time-style editorial summary
  const libraryBreakdown = useMemo(() => {
    const statusCounts: Record<GameStatus, number> = {
      playing: 0,
      completed: 0,
      wishlist: 0,
      paused: 0,
      dropped: 0,
    };
    const genreCounts = new Map<string, number>();
    let animePrimary = 0;

    for (const item of allItems) {
      statusCounts[item.status] = (statusCounts[item.status] ?? 0) + 1;
      if (getItemMediaType(item) === 'anime') animePrimary += 1;
      const g = item.genre?.trim();
      if (g) {
        genreCounts.set(g, (genreCounts.get(g) ?? 0) + 1);
      }
    }

    const topGenres = Array.from(genreCounts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 5)
      .map(([genre, count]) => ({ genre, count }));

    const maxGenreCount = topGenres[0]?.count ?? 1;
    const isAnimeDominant = animePrimary >= allItems.length - animePrimary;

    return {
      total: allItems.length,
      statusCounts,
      topGenres,
      maxGenreCount,
      isAnimeDominant,
    };
  }, [allItems]);

  const estimatedAnimeDays = useMemo(() => {
    if (stats.totalEpisodesWatched <= 0) return null;
    const days = (stats.totalEpisodesWatched * 24) / (60 * 24);
    return days >= 10 ? days.toFixed(0) : days.toFixed(1);
  }, [stats.totalEpisodesWatched]);

  // Build AnimeCharacterItem array preserving the clicked portrait as Photo 1
  // and exposing AniList's distinct portrait as Photo 2 (zero jarring image jump).
  const modalCharacters = useMemo<AnimeCharacterItem[]>(
    () =>
      favoriteCharacters.map((fav, idx) => {
        const numericId = Number(
          String(fav.malId ?? fav.id)
            .replace(/^mal(?:-char)?:/, '')
            .replace(/^mal-char-/, '')
        );
        const parsedMalId =
          Number.isFinite(numericId) && numericId > 0 ? numericId : null;
        const enriched = resolvedCharactersMap[fav.id]?.character;
        if (enriched) {
          const primaryPortrait =
            fav.imageUrl ?? enriched.largeImageUrl ?? enriched.imageUrl ?? null;
          const aniListPortrait =
            enriched.largeImageUrl ?? enriched.imageUrl ?? null;
          const alternatePortraits: Array<{ url: string; label?: string }> = [];
          if (
            primaryPortrait &&
            aniListPortrait &&
            primaryPortrait.replace(/^http:\/\//i, 'https://') !==
              aniListPortrait.replace(/^http:\/\//i, 'https://')
          ) {
            alternatePortraits.push({
              url: aniListPortrait,
              label: 'AniList',
            });
          }

          return {
            ...enriched,
            favoriteId: fav.id,
            malId: parsedMalId,
            imageUrl: primaryPortrait,
            largeImageUrl: primaryPortrait,
            alternatePortraits,
          };
        }
        return {
          id: parsedMalId ?? idx + 1,
          favoriteId: fav.id,
          malId: parsedMalId,
          name: fav.name,
          nativeName: fav.nativeName ?? null,
          alternativeNames: [],
          role: 'MAIN',
          imageUrl: fav.imageUrl ?? null,
          largeImageUrl: fav.imageUrl ?? null,
          alternatePortraits: [],
          description: null,
          age: null,
          gender: null,
          bloodType: null,
          birthMonth: null,
          birthDay: null,
          siteUrl: parsedMalId
            ? `https://myanimelist.net/character/${parsedMalId}`
            : null,
          voiceActor: null,
        };
      }),
    [favoriteCharacters, resolvedCharactersMap]
  );

  const selectedFavCharacter =
    selectedCharIndex !== null &&
    selectedCharIndex >= 0 &&
    selectedCharIndex < favoriteCharacters.length
      ? favoriteCharacters[selectedCharIndex]
      : null;

  const selectedCharAnimeTitle =
    (selectedFavCharacter
      ? resolvedCharactersMap[selectedFavCharacter.id]?.animeTitle ??
        selectedFavCharacter.animeTitle
      : null) || (isPt ? 'Personagem favorito' : 'Favorite character');

  const requestCharacterDetails = useCallback((fav: FavoriteCharacterItem) => {
    if (fetchedCharIdsRef.current.has(fav.id)) return;
    fetchedCharIdsRef.current.add(fav.id);
    setLoadingCharIds((prev) => ({ ...prev, [fav.id]: true }));

    const malId = String(fav.malId ?? fav.id)
      .replace(/^mal:/, '')
      .replace(/^mal-char-/, '');

    void fetchAnimeCharacterDetailsCached({
      malId: /^\d+$/.test(malId) ? malId : null,
      name: fav.name,
    })
      .then((payload) => {
        if (!payload) return;
        setResolvedCharactersMap((prev) => ({
          ...prev,
          [fav.id]: payload,
        }));
      })
      .finally(() => {
        setLoadingCharIds((prev) => ({ ...prev, [fav.id]: false }));
      });
  }, []);

  useEffect(() => {
    if (!selectedFavCharacter) return;
    requestCharacterDetails(selectedFavCharacter);
  }, [selectedFavCharacter, requestCharacterDetails]);

  const isSelectedCharLoading = Boolean(
    selectedFavCharacter &&
      !resolvedCharactersMap[selectedFavCharacter.id] &&
      (loadingCharIds[selectedFavCharacter.id] ||
        !fetchedCharIdsRef.current.has(selectedFavCharacter.id))
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (selectedCharIndex !== null) return;
      if (
        document.querySelector(
          '[role="dialog"], [role="alertdialog"], [role="menu"]'
        )
      ) {
        return;
      }
      if (pinnedMilestoneId) {
        e.preventDefault();
        setPinnedMilestoneId(null);
        return;
      }
      e.preventDefault();
      onBack();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onBack, selectedCharIndex, pinnedMilestoneId]);

  const displayName =
    activeProfile.name ||
    user?.displayName ||
    user?.email?.split('@')[0] ||
    t.profile.localCollector;
  const subtitle = user?.email || t.toolbar.localDemoMode;
  const syncLabel = user ? t.profile.syncedAccount : t.toolbar.localDemoMode;
  const identitySegments = useMemo(
    () =>
      buildProfileIdentitySegments({
        subtitle,
        malUsername: activeProfile.malUsername,
        syncLabel,
      }),
    [subtitle, activeProfile.malUsername, syncLabel]
  );

  const wallpaperStyle = {
    backgroundImage:
      toSafeCssBackgroundImageUrl(activeProfile.wallpaperUrl) ??
      getWallpaperPresetCss(activeProfile.wallpaperPreset),
  };

  const statusLabels = libraryBreakdown.isAnimeDominant
    ? t.animeStatuses
    : t.statuses;

  return (
    <>
      <motion.section
        aria-label={t.profile.drawerTitle}
        data-testid="profile-page"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: prefersReducedMotion ? 0.08 : 0.14, ease: APPLE_EASE }}
        className="w-full pb-28 lg:pb-24"
      >
        {/* Atmospheric Apple Music Profile Hero Band (theme-intelligent daylight studio / dark dusk, zero 1px bottom seam) */}
        <div className="relative overflow-hidden bg-[var(--bg-canvas)]">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[320px] sm:h-[372px] overflow-hidden"
          >
            <div
              className="absolute inset-x-0 top-0 bottom-4 overflow-hidden"
              style={{
                maskImage:
                  'linear-gradient(to bottom, #000 0%, #000 28%, rgba(0, 0, 0, 0.4) 60%, transparent 86%, transparent 100%)',
                WebkitMaskImage:
                  'linear-gradient(to bottom, #000 0%, #000 28%, rgba(0, 0, 0, 0.4) 60%, transparent 86%, transparent 100%)',
                maskRepeat: 'no-repeat',
                WebkitMaskRepeat: 'no-repeat',
                maskSize: '100% 100%',
                WebkitMaskSize: '100% 100%',
              }}
            >
              {activeProfile.wallpaperUrl ? (
                <div
                  className="absolute inset-0 bg-cover bg-center opacity-34 dark:opacity-58 scale-[1.03]"
                  style={wallpaperStyle}
                />
              ) : (
                <>
                  {/* Light Mode: Luminous Apple Studio Daylight wash (eliminates muddy gray band) */}
                  <div
                    className="absolute inset-0 dark:hidden"
                    style={{
                      backgroundImage:
                        'radial-gradient(ellipse 75% 65% at 18% 10%, rgba(0, 122, 255, 0.085), transparent 62%), radial-gradient(ellipse 68% 58% at 84% 16%, rgba(0, 0, 0, 0.045), transparent 60%), linear-gradient(180deg, #f2f2f7 0%, rgba(255, 255, 255, 0) 100%)',
                    }}
                  />
                  {/* Dark Mode: Cinematic Tahoe Dusk / selected preset studio lighting */}
                  <div
                    className="hidden dark:block absolute inset-0 bg-cover bg-center opacity-72 scale-[1.03]"
                    style={wallpaperStyle}
                  />
                </>
              )}
            </div>
            <div
              className="absolute inset-x-0 top-0 h-[38%]"
              style={{
                background:
                  'linear-gradient(180deg, color-mix(in srgb, var(--bg-canvas) 22%, transparent) 0%, transparent 100%)',
              }}
            />
            <div
              className="absolute inset-x-0 -bottom-0.5 h-[56%]"
              style={{
                background:
                  'linear-gradient(180deg, transparent 0%, color-mix(in srgb, var(--bg-canvas) 45%, transparent) 44%, var(--bg-canvas) 94%, var(--bg-canvas) 100%)',
              }}
            />
          </div>

          <div className="relative mx-auto w-full max-w-[1160px] px-4 sm:px-7 lg:px-8 pt-24 sm:pt-32 pb-8 space-y-8">
            {/* Editorial Identity Lockup */}
            <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
              <div className="flex items-center gap-4 sm:gap-6 min-w-0">
                {onOpenVisualStudio ? (
                  <button
                    type="button"
                    onClick={() => onOpenVisualStudio('avatar')}
                    data-testid="profile-edit-avatar-button"
                    aria-label={
                      isPt ? 'Alterar foto de perfil' : 'Change profile photo'
                    }
                    className="group/avatar relative shrink-0 rounded-full ring-2 ring-[var(--bg-canvas)] replay-hero-poster-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer"
                  >
                    <ProfileAvatarBadge profile={activeProfile} size="xl" />
                    <span className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-full bg-black/45 opacity-0 transition-opacity duration-200 group-hover/avatar:opacity-100 group-focus-visible/avatar:opacity-100">
                      <Camera className="h-5 w-5 text-white" strokeWidth={2} />
                    </span>
                  </button>
                ) : (
                  <div className="shrink-0 rounded-full ring-2 ring-[var(--bg-canvas)] replay-hero-poster-shadow">
                    <ProfileAvatarBadge profile={activeProfile} size="xl" />
                  </div>
                )}
                <div className="min-w-0 space-y-1.5">
                  <h1 className="apple-display truncate text-[28px] sm:text-[42px] font-bold leading-[1.06] tracking-[-0.032em] text-[var(--text-primary)]">
                    {displayName}
                  </h1>
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13.5px] sm:text-[14px] text-[var(--text-secondary)]">
                    {identitySegments.map((segment, idx) => (
                      <span
                        key={segment.id}
                        className="inline-flex items-center gap-2 min-w-0"
                      >
                        {idx > 0 && (
                          <span
                            aria-hidden="true"
                            className="text-[var(--text-tertiary)]"
                          >
                            ·
                          </span>
                        )}
                        <span
                          className={cn(
                            'truncate',
                            segment.tone === 'primary' &&
                              'font-medium text-[var(--text-primary)]',
                            segment.tone === 'accent' &&
                              'font-medium text-[var(--accent)]'
                          )}
                        >
                          {segment.text}
                        </span>
                      </span>
                    ))}
                  </p>
                </div>
              </div>

              {/* Single Dominant Primary CTA + Unified Tahoe Liquid Glass Action Island */}
              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {onOpenRecap && (
                  <button
                    type="button"
                    onClick={() => onOpenRecap(selectedGoalYear)}
                    data-testid="profile-open-recap-button"
                    className="replay-primary-pill inline-flex h-[40px] sm:h-[38px] items-center gap-1.5 rounded-full px-4.5 text-[13px] font-semibold active:scale-[0.98] transition-[background-color,transform] duration-150 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)]"
                  >
                    <BarChart3 className="h-3.5 w-3.5" strokeWidth={2.1} />
                    <span>REPLAY Recap</span>
                  </button>
                )}

                <div
                  role="group"
                  aria-label={isPt ? 'Ações do perfil' : 'Profile actions'}
                  className="replay-glass-cluster inline-flex max-w-full items-center rounded-full p-1"
                >
                  {onOpenVisualStudio && (
                    <>
                      <button
                        type="button"
                        onClick={() => onOpenVisualStudio('wallpaper')}
                        data-testid="profile-visual-studio-button"
                        className="inline-flex h-8 items-center gap-1 sm:gap-1.5 rounded-full px-2.5 sm:px-3 text-[12px] sm:text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] active:scale-[0.97] transition-[background-color,transform] duration-150 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                      >
                        <ImageIcon
                          className="h-3.5 w-3.5 text-[var(--accent)] shrink-0"
                          strokeWidth={1.95}
                        />
                        <span>{isPt ? 'Personalizar' : 'Customize'}</span>
                      </button>
                      <span
                        aria-hidden="true"
                        className="mx-0.5 h-4 w-px shrink-0 bg-[var(--glass-divider)]"
                      />
                    </>
                  )}
                  <button
                    type="button"
                    onClick={onOpenProfileSwitcher}
                    data-testid="profile-switch-profile-button"
                    className="inline-flex h-8 items-center gap-1 sm:gap-1.5 rounded-full px-2.5 sm:px-3 text-[12px] sm:text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] active:scale-[0.97] transition-[background-color,transform] duration-150 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    <Users
                      className="h-3.5 w-3.5 text-[var(--text-secondary)] shrink-0"
                      strokeWidth={1.95}
                    />
                    <span>{isPt ? 'Trocar perfil' : 'Switch profile'}</span>
                  </button>
                  <span
                    aria-hidden="true"
                    className="mx-0.5 h-4 w-px shrink-0 bg-[var(--glass-divider)]"
                  />
                  <button
                    type="button"
                    onClick={onOpenPreferences}
                    data-testid="profile-preferences-button"
                    className="inline-flex h-8 items-center gap-1 sm:gap-1.5 rounded-full px-2.5 sm:px-3 text-[12px] sm:text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] active:scale-[0.97] transition-[background-color,transform] duration-150 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    <SlidersHorizontal
                      className="h-3.5 w-3.5 text-[var(--text-secondary)] shrink-0"
                      strokeWidth={1.95}
                    />
                    <span>{isPt ? 'Preferências' : 'Preferences'}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Apple Music Replay / Apple Health Editorial Metrics Strip */}
            <div className="replay-editorial-inspector grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 lg:divide-x divide-[var(--border-hairline)] rounded-[20px] overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  onSelectMediaType('anime');
                  onBack();
                }}
                className="group flex flex-col items-start px-5 py-4.5 text-left transition-colors duration-150 hover:bg-[var(--bg-hover)]/75 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)]"
              >
                <span className="text-[12px] font-medium text-[var(--text-secondary)] group-hover:text-[var(--accent)] transition-colors">
                  {t.profile.animeStat}
                </span>
                <p className="mt-2 apple-display text-[32px] font-bold leading-none tracking-[-0.03em] text-[var(--text-primary)] tabular-nums">
                  {stats.animeCount.toLocaleString(locale)}
                </p>
                <span className="mt-1.5 text-[12px] text-[var(--text-tertiary)] tabular-nums">
                  {stats.animeCompleted.toLocaleString(locale)}{' '}
                  {t.profile.completedLabel.toLowerCase()}
                </span>
              </button>

              <div
                data-testid="profile-episodes-card"
                className="flex flex-col items-start px-5 py-4.5"
              >
                <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                  {t.profile.episodesWatched}
                </span>
                <p className="mt-2 apple-display text-[32px] font-bold leading-none tracking-[-0.03em] text-[var(--text-primary)] tabular-nums">
                  {stats.totalEpisodesWatched.toLocaleString(locale)}
                </p>
                <span className="mt-1.5 text-[12px] text-[var(--text-tertiary)] tabular-nums">
                  {estimatedAnimeDays
                    ? isPt
                      ? `~${estimatedAnimeDays} dias assistidos`
                      : `~${estimatedAnimeDays} days watched`
                    : t.media.episodesShort}
                </span>
              </div>

              <button
                type="button"
                data-testid="profile-hours-card"
                onClick={() => {
                  onSelectMediaType('game');
                  onBack();
                }}
                className="group flex flex-col items-start px-5 py-4.5 text-left transition-colors duration-150 hover:bg-[var(--bg-hover)]/75 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)]"
              >
                <span className="text-[12px] font-medium text-[var(--text-secondary)] group-hover:text-[var(--accent)] transition-colors">
                  {t.profile.gamesStat}
                </span>
                <p className="mt-2 apple-display text-[32px] font-bold leading-none tracking-[-0.03em] text-[var(--text-primary)] tabular-nums">
                  {stats.gamesCount.toLocaleString(locale)}
                </p>
                <span className="mt-1.5 text-[12px] text-[var(--text-tertiary)] tabular-nums">
                  {stats.totalHours.toLocaleString(locale)} {t.sidebar.hoursShort}{' '}
                  {isPt ? 'jogadas' : 'logged'}
                </span>
              </button>

              <div className="flex flex-col items-start px-5 py-4.5">
                <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                  {t.profile.averageRating}
                </span>
                <p className="mt-2 apple-display text-[32px] font-bold leading-none tracking-[-0.03em] text-[var(--text-primary)] tabular-nums">
                  {stats.averageRating ? `${stats.averageRating}` : '—'}
                  {stats.averageRating ? (
                    <span className="ml-0.5 text-[15px] font-medium text-[var(--text-tertiary)]">
                      / 5
                    </span>
                  ) : null}
                </p>
                <span className="mt-1.5 max-w-full truncate text-[12px] text-[var(--text-tertiary)]">
                  {stats.topGenre ? translateGenre(stats.topGenre) : '—'}
                </span>
              </div>

              <button
                type="button"
                onClick={onOpenDriveCollection}
                className="group col-span-2 sm:col-span-1 flex flex-col items-start px-5 py-4.5 text-left transition-colors duration-150 hover:bg-[var(--bg-hover)]/75 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)]"
              >
                <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-secondary)] group-hover:text-[var(--accent)] transition-colors">
                  <Cloud className="h-3.5 w-3.5 text-[var(--accent)]" strokeWidth={2} />
                  <span>{isPt ? 'No Drive' : 'In Drive'}</span>
                </span>
                <p className="mt-2 inline-flex items-baseline gap-1 apple-display text-[32px] font-bold leading-none tracking-[-0.03em] text-[var(--text-primary)] tabular-nums">
                  <span>{driveAvailableAnimeCount}</span>
                  <ChevronRight className="h-4 w-4 text-[var(--text-tertiary)] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[var(--accent)]" />
                </p>
                <span className="mt-1.5 max-w-full truncate text-[12px] text-[var(--text-tertiary)]">
                  {driveRootFolderName ||
                    (isPt ? 'Streaming direto' : 'Direct streaming')}
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* Main Content Canvas: Full-Width Art Showcases + Refined Analytical Footer */}
        <div className="mx-auto w-full max-w-[1160px] px-4 sm:px-7 lg:px-8 pt-4 space-y-12">
          {/* 1. Favorite Anime — Full-Width Gallery (authentic MAL 10-slot showcase) */}
          <section
            aria-label={isPt ? 'Animes Favoritos' : 'Favorite Anime'}
            data-testid="profile-favorite-anime-section"
            className="space-y-4"
          >
            <div className="flex items-baseline justify-between gap-3">
              <div className="flex items-baseline gap-2.5">
                <h2 className="apple-display text-[22px] font-bold tracking-[-0.024em] text-[var(--text-primary)]">
                  {isPt ? 'Animes Favoritos' : 'Favorite Anime'}
                </h2>
                <span className="text-[13.5px] font-medium text-[var(--text-tertiary)] tabular-nums">
                  {favoriteAnime.length} / {MAX_MAL_FAVORITE_ANIME}
                </span>
              </div>
              <button
                type="button"
                onClick={onOpenPreferences}
                className="text-[13px] font-medium text-[var(--accent)] hover:opacity-80 transition-opacity cursor-pointer"
              >
                {isPt ? 'Sincronizar MAL' : 'Sync MAL'}
              </button>
            </div>

            {favoriteAnime.length === 0 ? (
              <p className="py-4 text-[14px] text-[var(--text-secondary)]">
                {isPt
                  ? 'Nenhum anime favoritado ainda (limite de 10, igual ao MyAnimeList).'
                  : 'No favorite anime yet (up to 10, matching MyAnimeList).'}
              </p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-x-5 gap-y-6">
                {favoriteAnime.map((fav) => (
                  <button
                    key={fav.id}
                    type="button"
                    onClick={() => {
                      onSelectMediaType('anime');
                      onSelectItem(fav);
                      onBack();
                    }}
                    className="group relative rounded-xl text-left space-y-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)] cursor-pointer"
                  >
                    <div className="replay-hover-lift replay-cover-frame aspect-[2/3] w-full overflow-hidden rounded-[14px] bg-[var(--bg-subtle)] ring-1 ring-inset ring-[var(--cover-ring)] group-focus-visible:ring-2 group-focus-visible:ring-[var(--accent)]">
                      <GameCover
                        coverUrl={fav.coverUrl}
                        title={fav.title}
                        developer={fav.developer}
                        releaseYear={fav.releaseYear}
                        accentTone={fav.accentTone}
                        compact
                        className="h-full w-full rounded-[14px]"
                      />
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <p className="truncate text-[13.5px] font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                        {fav.title}
                      </p>
                      <p className="truncate text-[12px] text-[var(--text-tertiary)] tabular-nums">
                        {fav.developer} · {fav.releaseYear}
                      </p>
                    </div>
                    {fav.title.length > 20 && (
                      <span
                        role="tooltip"
                        className="replay-glass-popover pointer-events-none absolute left-1/2 -top-2 z-20 -translate-x-1/2 -translate-y-full max-w-[230px] rounded-xl px-2.5 py-1.5 text-center text-[11.5px] font-medium leading-snug text-[var(--text-primary)] opacity-0 scale-95 transition-[opacity,transform] duration-150 ease-out group-hover:opacity-100 group-hover:scale-100 group-focus-visible:opacity-100 group-focus-visible:scale-100"
                      >
                        {fav.title}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* 2. Favorite Characters — Full-Width Portrait Showcase (10 slots, clickable inspector + hover prefetch) */}
          <section
            aria-label={isPt ? 'Personagens Favoritos' : 'Favorite Characters'}
            data-testid="profile-favorite-characters-section"
            className="space-y-4"
          >
            <div className="flex items-baseline justify-between gap-3">
              <div className="flex items-baseline gap-2.5">
                <h2 className="apple-display text-[22px] font-bold tracking-[-0.024em] text-[var(--text-primary)]">
                  {isPt ? 'Personagens Favoritos' : 'Favorite Characters'}
                </h2>
                <span className="text-[13.5px] font-medium text-[var(--text-tertiary)] tabular-nums">
                  {favoriteCharacters.length} / {MAX_MAL_FAVORITE_CHARACTERS}
                </span>
              </div>
            </div>

            {favoriteCharacters.length === 0 ? (
              <p className="py-4 text-[14px] text-[var(--text-secondary)]">
                {isPt
                  ? 'Favorite até 10 personagens direto no elenco principal dos animes ou sincronize pelo MyAnimeList.'
                  : 'Favorite up to 10 characters from Main Cast or sync from MyAnimeList.'}
              </p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-x-5 gap-y-6">
                {favoriteCharacters.map((char, idx) => (
                  <button
                    key={char.id}
                    type="button"
                    onClick={() => setSelectedCharIndex(idx)}
                    onPointerEnter={() => requestCharacterDetails(char)}
                    onFocus={() => requestCharacterDetails(char)}
                    aria-label={
                      isPt
                        ? `Ver detalhes de ${char.name}`
                        : `View details for ${char.name}`
                    }
                    data-testid={`profile-favorite-character-${char.id}`}
                    className="group relative rounded-xl text-left space-y-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)] cursor-pointer"
                  >
                    <div className="replay-hover-lift replay-cover-frame aspect-[3/4] w-full overflow-hidden rounded-[14px] bg-[var(--bg-subtle)] ring-1 ring-inset ring-[var(--cover-ring)] group-focus-visible:ring-2 group-focus-visible:ring-[var(--accent)]">
                      {char.imageUrl ? (
                        <img
                          src={char.imageUrl}
                          alt={char.name}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover object-top"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-[20px] font-semibold text-[var(--text-tertiary)]">
                          {char.name.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <p className="truncate text-[13.5px] font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                        {char.name}
                      </p>
                      {char.animeTitle ? (
                        <p className="truncate text-[12px] text-[var(--text-tertiary)]">
                          {char.animeTitle}
                        </p>
                      ) : null}
                    </div>
                    {char.name.length > 17 && (
                      <span
                        role="tooltip"
                        className="replay-glass-popover pointer-events-none absolute left-1/2 -top-2 z-20 -translate-x-1/2 -translate-y-full max-w-[220px] rounded-xl px-2.5 py-1.5 text-center text-[11.5px] font-medium leading-snug text-[var(--text-primary)] opacity-0 scale-95 transition-[opacity,transform] duration-150 ease-out group-hover:opacity-100 group-hover:scale-100 group-focus-visible:opacity-100 group-focus-visible:scale-100"
                      >
                        {char.name}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* 3. Favorite Games — Full-Width Gallery */}
          {favoriteGames.length > 0 && (
            <section
              aria-label={isPt ? 'Jogos Favoritos' : 'Favorite Games'}
              className="space-y-4"
            >
              <div className="flex items-baseline gap-2.5">
                <h2 className="apple-display text-[22px] font-bold tracking-[-0.024em] text-[var(--text-primary)]">
                  {isPt ? 'Jogos Favoritos' : 'Favorite Games'}
                </h2>
                <span className="text-[13.5px] font-medium text-[var(--text-tertiary)] tabular-nums">
                  {favoriteGames.length}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-x-5 gap-y-6">
                {favoriteGames.map((fav) => (
                  <button
                    key={fav.id}
                    type="button"
                    onClick={() => {
                      onSelectMediaType('game');
                      onSelectItem(fav);
                      onBack();
                    }}
                    className="group rounded-xl text-left space-y-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)] cursor-pointer"
                  >
                    <div className="replay-hover-lift replay-cover-frame aspect-[2/3] w-full overflow-hidden rounded-[14px] bg-[var(--bg-subtle)] ring-1 ring-inset ring-[var(--cover-ring)]">
                      <GameCover
                        coverUrl={fav.coverUrl}
                        title={fav.title}
                        developer={fav.developer}
                        releaseYear={fav.releaseYear}
                        accentTone={fav.accentTone}
                        compact
                        className="h-full w-full rounded-[14px]"
                      />
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <p className="truncate text-[13.5px] font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                        {fav.title}
                      </p>
                      <p className="truncate text-[12px] text-[var(--text-tertiary)] tabular-nums">
                        {fav.platform} · {fav.releaseYear}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* 4. Lower Editorial Band: Sculptural Milestones (Apple Fitness Awards) + Library Panorama */}
          <div className="border-t border-[var(--border-hairline)] pt-10 grid grid-cols-1 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-10 lg:gap-14 items-start">
            {/* Milestones — Sculptural Award Medallions with Hover Focus & Liquid Glass Progress Tooltips */}
            {milestones.current.length > 0 && (
              <section
                aria-label={isPt ? 'Marcos da biblioteca' : 'Library Milestones'}
                data-testid="profile-milestones-section"
                className="space-y-5 min-w-0"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="apple-display text-[20px] font-bold tracking-[-0.022em] text-[var(--text-primary)]">
                    {isPt ? 'Marcos' : 'Milestones'}
                  </h2>
                  <span className="text-[13px] font-medium text-[var(--text-tertiary)] tabular-nums">
                    {milestones.totalUnlocked}{' '}
                    {isPt ? 'alcançados' : 'reached'}
                  </span>
                </div>

                <div
                  ref={milestonesGridRef}
                  onMouseLeave={() => {
                    setHoveredMilestoneId(null);
                    setPinnedMilestoneId(null);
                  }}
                  className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-5"
                >
                  {milestones.current.map((milestone, milestoneIdx) => {
                    const isFocused = activeMilestoneId === milestone.id;
                    const isDimmed = Boolean(
                      activeMilestoneId && activeMilestoneId !== milestone.id
                    );
                    const placeBelow = milestoneIdx < 2;
                    return (
                      <div key={milestone.id} className="relative">
                        <button
                          type="button"
                          data-testid={`milestone-item-${milestone.id}`}
                          onMouseEnter={() => {
                            setPinnedMilestoneId(null);
                            setHoveredMilestoneId(milestone.id);
                          }}
                          onMouseLeave={() =>
                            setHoveredMilestoneId((prev) =>
                              prev === milestone.id ? null : prev
                            )
                          }
                          onFocus={() => setHoveredMilestoneId(milestone.id)}
                          onBlur={() => {
                            setHoveredMilestoneId((prev) =>
                              prev === milestone.id ? null : prev
                            );
                            setPinnedMilestoneId((prev) =>
                              prev === milestone.id ? null : prev
                            );
                          }}
                          onClick={() => {
                            const nextPinned =
                              pinnedMilestoneId === milestone.id
                                ? null
                                : milestone.id;
                            setPinnedMilestoneId(nextPinned);
                            if (nextPinned === milestone.id) {
                              triggerMilestoneCelebrate(milestone);
                            }
                          }}
                          aria-expanded={isFocused}
                          className={cn(
                            'group/award flex w-full items-start gap-4 rounded-2xl p-2.5 -m-2.5 text-left transition-[opacity,background-color] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer',
                            isFocused
                              ? 'bg-[var(--bg-subtle)]/65'
                              : 'hover:bg-[var(--bg-subtle)]/50',
                            isDimmed && 'opacity-50'
                          )}
                        >
                          <MilestoneMedallion
                            milestone={milestone}
                            active={isFocused}
                            celebrating={celebratingMilestoneId === milestone.id}
                          />
                          <div className="min-w-0 flex-1 space-y-1 pt-0.5">
                            <div className="flex items-center justify-between gap-2">
                              <p className="truncate text-[14px] font-semibold text-[var(--text-primary)] group-hover/award:text-[var(--accent)] transition-colors">
                                {milestone.title}
                              </p>
                              {milestone.maxTier > 1 && (
                                <span
                                  aria-hidden="true"
                                  className="inline-flex shrink-0 items-center gap-1"
                                >
                                  {Array.from(
                                    { length: milestone.maxTier },
                                    (_, pipIdx) => (
                                      <span
                                        key={pipIdx}
                                        className={cn(
                                          'h-1.5 w-1.5 rounded-full transition-colors',
                                          pipIdx < milestone.tierIndex
                                            ? milestone.isMax
                                              ? 'bg-[var(--accent)]'
                                              : 'bg-[var(--text-primary)]/80'
                                            : 'bg-[var(--border-strong)]'
                                        )}
                                      />
                                    )
                                  )}
                                </span>
                              )}
                            </div>
                            <p className="text-[11.5px] font-medium text-[var(--text-tertiary)] tabular-nums">
                              <span>{milestone.category}</span>
                              <span aria-hidden="true" className="mx-1.5">
                                ·
                              </span>
                              <span
                                className={cn(
                                  milestone.isMax && 'text-[var(--accent)]'
                                )}
                              >
                                {milestone.tierLabel}
                              </span>
                            </p>
                            <p className="text-[12.5px] leading-[1.45] text-[var(--text-secondary)]">
                              {milestone.description}
                            </p>
                          </div>
                        </button>

                        {/* Floating macOS Liquid Glass Award Tooltip */}
                        <AnimatePresence>
                          {isFocused && (
                            <motion.div
                              role="tooltip"
                              data-testid={`milestone-tooltip-${milestone.id}`}
                              initial={
                                prefersReducedMotion
                                  ? { opacity: 0 }
                                  : {
                                      opacity: 0,
                                      y: placeBelow ? -6 : 6,
                                      scale: 0.97,
                                    }
                              }
                              animate={{ opacity: 1, y: 0, scale: 1 }}
                              exit={
                                prefersReducedMotion
                                  ? { opacity: 0 }
                                  : {
                                      opacity: 0,
                                      y: placeBelow ? -4 : 4,
                                      scale: 0.98,
                                    }
                              }
                              transition={{ duration: 0.16, ease: APPLE_EASE }}
                              className={cn(
                                'replay-glass-popover pointer-events-none absolute left-0 z-30 w-[min(264px,calc(100vw-2.5rem))] rounded-2xl px-3.5 py-3',
                                placeBelow
                                  ? 'top-full mt-2.5'
                                  : 'bottom-full mb-2.5'
                              )}
                            >
                              <div className="flex items-baseline justify-between gap-2">
                                <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                                  {milestone.category}
                                </span>
                                <span className="text-[12.5px] font-semibold text-[var(--accent)] tabular-nums">
                                  {milestone.metricValue}
                                </span>
                              </div>
                              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                                <div
                                  style={{
                                    width: `${milestone.progressPercent}%`,
                                  }}
                                  className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-300"
                                />
                              </div>
                              <p className="mt-2 flex items-center gap-1.5 text-[11.5px] text-[var(--text-secondary)] tabular-nums">
                                {milestone.isMax ? (
                                  <>
                                    <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                                    <span>
                                      {isPt
                                        ? 'Nível máximo alcançado'
                                        : 'Maximum tier reached'}
                                    </span>
                                  </>
                                ) : (
                                  <span>
                                    {isPt
                                      ? `Próximo nível em ${milestone.nextThresholdLabel}`
                                      : `Next level at ${milestone.nextThresholdLabel}`}
                                  </span>
                                )}
                              </p>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    );
                  })}
                </div>

                {milestones.previous.length > 0 && (
                  <div className="pt-2 border-t border-[var(--border-hairline)]">
                    <button
                      type="button"
                      onClick={() => setShowPreviousMilestones((prev) => !prev)}
                      aria-expanded={showPreviousMilestones}
                      data-testid="toggle-previous-milestones"
                      className="inline-flex items-center gap-1.5 py-1 text-[13px] font-medium text-[var(--accent)] hover:opacity-80 transition-opacity cursor-pointer"
                    >
                      <span>
                        {showPreviousMilestones
                          ? isPt
                            ? 'Ocultar níveis anteriores'
                            : 'Hide previous levels'
                          : isPt
                            ? `Ver ${milestones.previous.length} marcos de níveis anteriores`
                            : `Show ${milestones.previous.length} previous-level milestones`}
                      </span>
                      <ChevronDown
                        className={cn(
                          'h-3.5 w-3.5 transition-transform duration-200',
                          showPreviousMilestones && 'rotate-180'
                        )}
                      />
                    </button>

                    <AnimatePresence initial={false}>
                      {showPreviousMilestones && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.2, ease: APPLE_EASE }}
                          className="overflow-hidden"
                        >
                          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 pb-1">
                            {milestones.previous.map((prev) => (
                              <div
                                key={prev.id}
                                className="flex items-baseline justify-between gap-2 text-[12.5px]"
                              >
                                <span className="truncate text-[var(--text-secondary)]">
                                  {prev.title}
                                </span>
                                <span className="shrink-0 text-[11.5px] text-[var(--text-tertiary)] tabular-nums">
                                  {prev.tierLabel}
                                </span>
                              </div>
                            ))}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                )}
              </section>
            )}

            {/* Library Panorama — Apple Screen Time / macOS Storage style with interactive hover focus */}
            <section
              aria-label={t.profile.highlightsSection}
              className="space-y-6 min-w-0"
            >
              <h2 className="apple-display text-[20px] font-bold tracking-[-0.022em] text-[var(--text-primary)]">
                {isPt ? 'Panorama da biblioteca' : 'Library overview'}
              </h2>

              {/* Interactive Status Distribution Bar */}
              {libraryBreakdown.total > 0 && (
                <div className="space-y-3">
                  <div className="flex items-baseline justify-between gap-2 text-[12.5px] min-h-[20px]">
                    <span className="font-medium text-[var(--text-secondary)]">
                      {isPt ? 'Distribuição por status' : 'Status breakdown'}
                    </span>
                    {hoveredStatus ? (
                      <span
                        data-testid="status-hover-readout"
                        className="font-medium text-[var(--accent)] tabular-nums"
                      >
                        {statusLabels[hoveredStatus].shortLabel} ·{' '}
                        {libraryBreakdown.statusCounts[hoveredStatus]} (
                        {computeMetricSharePercent(
                          libraryBreakdown.statusCounts[hoveredStatus],
                          libraryBreakdown.total
                        )}
                        %)
                      </span>
                    ) : (
                      <span className="text-[var(--text-tertiary)] tabular-nums">
                        {libraryBreakdown.total.toLocaleString(locale)}{' '}
                        {isPt ? 'títulos' : 'titles'}
                      </span>
                    )}
                  </div>

                  <div
                    role="group"
                    aria-label={
                      isPt
                        ? 'Distribuição de títulos por status'
                        : 'Title distribution by status'
                    }
                    className="flex h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)] gap-[2px]"
                  >
                    {STATUS_SEGMENT_ORDER.map((seg) => {
                      const count = libraryBreakdown.statusCounts[seg.key];
                      if (count <= 0) return null;
                      const pct = (count / libraryBreakdown.total) * 100;
                      const isDimmed = Boolean(
                        hoveredStatus && hoveredStatus !== seg.key
                      );
                      return (
                        <button
                          key={seg.key}
                          type="button"
                          data-testid={`status-segment-${seg.key}`}
                          onMouseEnter={() => setHoveredStatus(seg.key)}
                          onMouseLeave={() => setHoveredStatus(null)}
                          onFocus={() => setHoveredStatus(seg.key)}
                          onBlur={() => setHoveredStatus(null)}
                          aria-label={`${statusLabels[seg.key].shortLabel}: ${count} (${Math.round(pct)}%)`}
                          style={{ width: `${Math.max(pct, 1.8)}%` }}
                          className={cn(
                            'h-full first:rounded-l-full last:rounded-r-full transition-opacity duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer',
                            seg.barClass,
                            isDimmed && 'opacity-30'
                          )}
                        />
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2 pt-0.5">
                    {STATUS_SEGMENT_ORDER.map((seg) => {
                      const count = libraryBreakdown.statusCounts[seg.key];
                      if (count <= 0) return null;
                      const isHighlighted = hoveredStatus === seg.key;
                      const isDimmed = Boolean(
                        hoveredStatus && hoveredStatus !== seg.key
                      );
                      return (
                        <div
                          key={seg.key}
                          onMouseEnter={() => setHoveredStatus(seg.key)}
                          onMouseLeave={() => setHoveredStatus(null)}
                          className={cn(
                            'flex items-center justify-between gap-2 rounded-lg px-1.5 py-0.5 -mx-1.5 text-[12.5px] transition-[opacity,background-color] duration-150',
                            isHighlighted && 'bg-[var(--bg-subtle)]/75',
                            isDimmed && 'opacity-45'
                          )}
                        >
                          <span className="inline-flex items-center gap-2 min-w-0 text-[var(--text-secondary)]">
                            <span
                              aria-hidden="true"
                              className={cn(
                                'h-2 w-2 shrink-0 rounded-full',
                                seg.dotClass
                              )}
                            />
                            <span
                              className={cn(
                                'truncate',
                                isHighlighted &&
                                  'font-medium text-[var(--text-primary)]'
                              )}
                            >
                              {statusLabels[seg.key].shortLabel}
                            </span>
                          </span>
                          <span className="font-medium text-[var(--text-primary)] tabular-nums">
                            {count}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Top Genres Proportional Hairline Bars with Hover Focus & Share */}
              {libraryBreakdown.topGenres.length > 0 && (
                <div className="space-y-3 border-t border-[var(--border-hairline)] pt-5">
                  <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                    {isPt ? 'Gêneros mais presentes' : 'Top genres'}
                  </p>
                  <div className="space-y-2.5">
                    {libraryBreakdown.topGenres.map(({ genre, count }, idx) => {
                      const barPct = Math.max(
                        6,
                        Math.round((count / libraryBreakdown.maxGenreCount) * 100)
                      );
                      const sharePct = computeMetricSharePercent(
                        count,
                        libraryBreakdown.total
                      );
                      const isHovered = hoveredGenre === genre;
                      const isDimmed = Boolean(
                        hoveredGenre && hoveredGenre !== genre
                      );
                      return (
                        <div
                          key={genre}
                          onMouseEnter={() => setHoveredGenre(genre)}
                          onMouseLeave={() => setHoveredGenre(null)}
                          className={cn(
                            'space-y-1 rounded-lg px-1.5 py-1 -mx-1.5 transition-[opacity,background-color] duration-150',
                            isHovered && 'bg-[var(--bg-subtle)]/55',
                            isDimmed && 'opacity-50'
                          )}
                        >
                          <div className="flex items-baseline justify-between gap-2 text-[13px]">
                            <span className="truncate text-[var(--text-primary)]">
                              {translateGenre(genre)}
                            </span>
                            <span className="shrink-0 text-[12px] text-[var(--text-tertiary)] tabular-nums">
                              {isHovered ? (
                                <span className="font-medium text-[var(--accent)]">
                                  {count} · {sharePct}%
                                </span>
                              ) : (
                                count
                              )}
                            </span>
                          </div>
                          <div className="h-[5px] w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                            <div
                              style={{ width: `${barPct}%` }}
                              className={cn(
                                'h-full rounded-full transition-colors duration-150',
                                idx === 0 || isHovered
                                  ? 'bg-[var(--accent)]'
                                  : 'bg-[var(--text-secondary)]/45'
                              )}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Quiet Identity Metadata (Top Studio for Anime + Top Platform strictly for Games) */}
              <div
                data-testid="profile-identity-metadata"
                className="divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)]"
              >
                {stats.topStudio && (
                  <div className="flex items-center justify-between py-2.5 text-[13px]">
                    <span className="text-[var(--text-secondary)]">
                      {isPt ? 'Estúdio favorito' : 'Top Studio'}
                    </span>
                    <span
                      data-testid="profile-top-studio"
                      className="max-w-[200px] truncate font-medium text-[var(--text-primary)]"
                    >
                      {stats.topStudio}
                    </span>
                  </div>
                )}
                {stats.topPlatform && (
                  <div className="flex items-center justify-between py-2.5 text-[13px]">
                    <span className="text-[var(--text-secondary)]">
                      {t.profile.topPlatform}
                    </span>
                    <span
                      data-testid="profile-top-platform"
                      className="max-w-[200px] truncate font-medium text-[var(--text-primary)]"
                    >
                      {stats.topPlatform}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between py-2.5 text-[13px]">
                  <span className="text-[var(--text-secondary)]">
                    {t.profile.favoritesLabel}
                  </span>
                  <span className="font-medium text-[var(--text-primary)] tabular-nums">
                    {stats.favoritesCount}
                  </span>
                </div>
              </div>
            </section>
          </div>

          {/* 4.5. Game Hours by Genre — Apple Health / Screen Time Recharts Breakdown */}
          <GenreHoursChart
            allItems={allItems}
            onSelectGame={(item) => {
              onSelectMediaType('game');
              onSelectItem(item);
              onBack();
            }}
          />

          {/* 4.75. Activity Heatmap Calendar — Apple Health 52-Week Daily Tracker */}
          <ActivityHeatmapSection
            allItems={allItems}
            completionDates={completionDates}
            onSelectItem={onSelectItem}
            onSelectMediaType={onSelectMediaType}
            onBackToLibrary={onBack}
            onOpenRecap={onOpenRecap ? (yr) => onOpenRecap(yr) : undefined}
          />

          {/* 5. Annual Goals & 12-Month Completion Timeline (Apple Health / Screen Time calm aesthetic) */}
          <section
            aria-label={format(t.annualGoals.title, { year: selectedGoalYear })}
            data-testid="profile-annual-goals-section"
            className="border-t border-[var(--border-hairline)] pt-10 space-y-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="apple-display text-[20px] font-bold tracking-[-0.022em] text-[var(--text-primary)]">
                  {format(t.annualGoals.title, { year: selectedGoalYear })}
                </h2>
                <span className="text-[13px] font-medium text-[var(--text-tertiary)] tabular-nums">
                  {annualStats.animeCompleted + annualStats.gamesCompleted}{' '}
                  {t.profile.completedLabel.toLowerCase()}
                </span>
                {annualStats.availableYears.length > 1 && (
                  <label className="relative inline-flex items-center">
                    <span className="sr-only">{t.annualGoals.yearLabel}</span>
                    <select
                      aria-label={t.annualGoals.yearLabel}
                      data-testid="annual-goal-year-select"
                      value={selectedGoalYear}
                      onChange={(e) => setSelectedGoalYear(Number(e.target.value))}
                      className="h-7 appearance-none rounded-[8px] border border-[var(--border-hairline)] bg-black/[0.04] dark:bg-white/[0.06] pl-2.5 pr-6.5 text-[12px] font-medium text-[var(--text-primary)] tabular-nums transition-[border-color,background-color] duration-150 hover:border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/45 cursor-pointer"
                    >
                      {annualStats.availableYears.map((yr) => (
                        <option key={yr} value={yr}>
                          {yr}
                        </option>
                      ))}
                    </select>
                    <ChevronDown
                      aria-hidden="true"
                      className="pointer-events-none absolute right-2 h-3 w-3 text-[var(--text-tertiary)]"
                      strokeWidth={2.2}
                    />
                  </label>
                )}
              </div>

              {editingGoals ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSaveAnnualGoals();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setEditingGoals(false);
                    }
                  }}
                  className="flex flex-wrap items-center gap-2"
                >
                  <label className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-secondary)]">
                    <span>{t.annualGoals.animeGoalLabel}</span>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={draftAnimeTarget}
                      onChange={(e) => setDraftAnimeTarget(e.target.value)}
                      data-testid="annual-goal-anime-input"
                      className="h-7.5 w-16 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-[12.5px] font-medium text-[var(--text-primary)] tabular-nums transition-colors focus:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/45"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-secondary)]">
                    <span>{t.annualGoals.gamesGoalLabel}</span>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={draftGamesTarget}
                      onChange={(e) => setDraftGamesTarget(e.target.value)}
                      data-testid="annual-goal-games-input"
                      className="h-7.5 w-16 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-[12.5px] font-medium text-[var(--text-primary)] tabular-nums transition-colors focus:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/45"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setEditingGoals(false)}
                    className="inline-flex h-7.5 items-center rounded-full px-2.5 text-[12px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    {t.library.cancel}
                  </button>
                  <button
                    type="submit"
                    data-testid="annual-goal-save-button"
                    className="replay-primary-pill inline-flex h-7.5 items-center rounded-full px-3.5 text-[12px] font-semibold active:scale-[0.97] transition-[background-color,transform] duration-150 cursor-pointer"
                  >
                    {t.annualGoals.saveGoal}
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  data-testid="annual-goal-edit-button"
                  onClick={() => setEditingGoals(true)}
                  className="rounded-full px-2.5 py-1 text-[13px] font-medium text-[var(--accent)] hover:bg-[var(--bg-active)]/60 active:scale-[0.97] transition-[background-color,transform] duration-150 cursor-pointer"
                >
                  {t.annualGoals.editGoal}
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)] gap-8 items-start">
              {/* Target progress bars */}
              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="flex items-baseline justify-between gap-2 text-[13px]">
                    <span className="font-medium text-[var(--text-primary)]">
                      {t.annualGoals.animeGoalLabel}
                    </span>
                    <span className="text-[12.5px] text-[var(--text-secondary)] tabular-nums">
                      {format(t.annualGoals.completedOf, {
                        done: annualStats.animeCompleted,
                        target: annualStats.animeTarget,
                      })}{' '}
                      · <strong className="font-semibold text-[var(--accent)]">{annualStats.animePct}%</strong>
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/[0.08]">
                    <div
                      style={{ width: `${annualStats.animePct}%` }}
                      className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-300 ease-[cubic-bezier(0.23,1,0.32,1)]"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-baseline justify-between gap-2 text-[13px]">
                    <span className="font-medium text-[var(--text-primary)]">
                      {t.annualGoals.gamesGoalLabel}
                    </span>
                    <span className="text-[12.5px] text-[var(--text-secondary)] tabular-nums">
                      {format(t.annualGoals.completedOf, {
                        done: annualStats.gamesCompleted,
                        target: annualStats.gamesTarget,
                      })}{' '}
                      · <strong className="font-semibold text-[var(--text-primary)]">{annualStats.gamesPct}%</strong>
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/[0.08]">
                    <div
                      style={{ width: `${annualStats.gamesPct}%` }}
                      className="h-full rounded-full bg-[var(--text-primary)]/80 transition-[width] duration-300 ease-[cubic-bezier(0.23,1,0.32,1)]"
                    />
                  </div>
                </div>
              </div>

              {/* 12-Month Completion Timeline */}
              <div className="space-y-3">
                <div className="flex items-baseline justify-between gap-2 text-[12.5px] min-h-[20px]">
                  <span className="font-medium text-[var(--text-secondary)]">
                    {t.annualGoals.monthlyTimeline}
                  </span>
                  {hoveredMonthIndex !== null ? (
                    <span className="font-medium text-[var(--accent)] tabular-nums">
                      {monthShortLabels[hoveredMonthIndex]?.short} ·{' '}
                      {annualStats.months[hoveredMonthIndex].total}{' '}
                      ({annualStats.months[hoveredMonthIndex].anime}{' '}
                      {t.annualGoals.animeGoalLabel.toLowerCase()},{' '}
                      {annualStats.months[hoveredMonthIndex].games}{' '}
                      {t.annualGoals.gamesGoalLabel.toLowerCase()})
                    </span>
                  ) : annualStats.maxMonthTotal === 0 ? (
                    <span className="text-[var(--text-tertiary)]">
                      {format(t.annualGoals.noCompletionsYet, { year: selectedGoalYear })}
                    </span>
                  ) : null}
                </div>

                <div
                  data-testid="annual-goals-timeline"
                  className="grid grid-cols-12 gap-1.5 sm:gap-2 items-end h-[88px] pt-2"
                >
                  {annualStats.months.map((pt) => {
                    const heightPct =
                      annualStats.maxMonthTotal > 0 && pt.total > 0
                        ? Math.max(14, Math.round((pt.total / annualStats.maxMonthTotal) * 100))
                        : 6;
                    const isHovered = hoveredMonthIndex === pt.monthIndex;
                    return (
                      <button
                        key={pt.monthIndex}
                        type="button"
                        onMouseEnter={() => setHoveredMonthIndex(pt.monthIndex)}
                        onMouseLeave={() => setHoveredMonthIndex(null)}
                        onFocus={() => setHoveredMonthIndex(pt.monthIndex)}
                        onBlur={() => setHoveredMonthIndex(null)}
                        aria-label={`${monthShortLabels[pt.monthIndex]?.short}: ${pt.total}`}
                        className="group flex h-full flex-col items-center justify-end gap-1.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer"
                      >
                        <div className="flex w-full flex-1 items-end justify-center">
                          <span
                            style={{ height: `${heightPct}%` }}
                            className={cn(
                              'w-full max-w-[18px] origin-bottom rounded-full transition-[height,background-color,transform] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]',
                              pt.total > 0
                                ? isHovered
                                  ? 'bg-[var(--accent)] scale-y-105'
                                  : 'bg-[var(--accent)]/80 group-hover:bg-[var(--accent)]'
                                : isHovered
                                  ? 'bg-[var(--border-strong)]'
                                  : 'bg-black/[0.07] dark:bg-white/[0.09]'
                            )}
                          />
                        </div>
                        <span
                          className={cn(
                            'text-[10.5px] font-medium tabular-nums transition-colors duration-150',
                            isHovered
                              ? 'text-[var(--text-primary)] font-semibold'
                              : 'text-[var(--text-tertiary)]'
                          )}
                        >
                          {monthShortLabels[pt.monthIndex]?.narrow}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {annualStats.undatedCompletedAnimeCount > 0 &&
              (onConnectMalOAuth || onSyncMalOAuth) && (
                <div
                  data-testid="annual-goals-undated-banner"
                  className="replay-editorial-inspector flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between rounded-[16px] px-4 py-3"
                >
                  <p className="text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                    {format(t.annualGoals.undatedNotice, {
                      count: annualStats.undatedCompletedAnimeCount,
                    })}
                  </p>
                  {malOAuthStatus?.connected && onSyncMalOAuth ? (
                    <button
                      type="button"
                      disabled={malOAuthBusy}
                      data-testid="annual-goals-sync-mal-button"
                      onClick={onSyncMalOAuth}
                      className="replay-primary-pill inline-flex h-8 shrink-0 items-center gap-1.5 self-start sm:self-auto rounded-full px-3.5 text-[12.5px] font-semibold disabled:opacity-50 active:scale-[0.97] transition-[background-color,transform] duration-150 cursor-pointer"
                    >
                      {malOAuthBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" strokeWidth={2} />
                      )}
                      <span>{t.annualGoals.syncMalDatesNow}</span>
                    </button>
                  ) : onConnectMalOAuth ? (
                    <button
                      type="button"
                      disabled={malOAuthBusy}
                      data-testid="annual-goals-connect-mal-button"
                      onClick={onConnectMalOAuth}
                      className="inline-flex h-8 shrink-0 items-center gap-1.5 self-start sm:self-auto rounded-full px-3 text-[12.5px] font-medium text-[var(--accent)] hover:bg-[var(--bg-surface)] active:scale-[0.97] disabled:opacity-50 transition-[background-color,transform] duration-150 cursor-pointer"
                    >
                      {malOAuthBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      <span>{t.annualGoals.connectMalForDates}</span>
                    </button>
                  ) : null}
                </div>
              )}
          </section>
        </div>
      </motion.section>

      {/* Full Character Inspector Modal when clicking any Favorite Character */}
      <AnimeCharacterModal
        characters={modalCharacters}
        selectedIndex={selectedCharIndex}
        animeTitle={selectedCharAnimeTitle}
        favoriteCharacters={favoriteCharacters}
        onToggleFavoriteCharacter={onToggleFavoriteCharacter}
        onSelectIndex={setSelectedCharIndex}
        loadingDetails={isSelectedCharLoading}
      />
    </>
  );
}

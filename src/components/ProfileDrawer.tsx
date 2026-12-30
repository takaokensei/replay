import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeftRight,
  Award,
  BookOpen,
  ChevronDown,
  Clock,
  Compass,
  Flame,
  Gamepad2,
  Heart,
  Layers,
  Moon,
  SlidersHorizontal,
  Sparkles,
  Star,
  Sun,
  Trophy,
  Tv,
  Users,
  X,
} from 'lucide-react';
import type { User } from '@firebase/auth';
import { AnimeCharacterModal } from '@/src/components/AnimeCharacterModal';
import { GameCover } from '@/src/components/GameCover';
import { ProfileAvatarBadge } from '@/src/components/ProfileSwitcherModal';
import { fetchAnimeCharacterDetailsCached } from '@/src/lib/anime-details-cache';
import {
  computeProfileStats,
  getItemMediaType,
  type AnimeCharacterItem,
  type GameItem,
  type MediaType,
} from '@/src/lib/games-logic';
import {
  MAX_MAL_FAVORITE_ANIME,
  MAX_MAL_FAVORITE_CHARACTERS,
  type FavoriteCharacterItem,
} from '@/src/lib/mal-favorites';
import {
  computeLibraryMilestones,
  type MilestoneIconKey,
} from '@/src/lib/milestones';
import type { UserProfile } from '@/src/lib/profiles';
import { useI18n } from '@/src/hooks/useI18n';
import type { ThemeMode, ThemeTransitionOrigin } from '@/src/hooks/useTheme';
import { APPLE_EASE } from '@/src/lib/motion';
import { cn } from '@/src/lib/utils';

function renderMilestoneIcon(icon: MilestoneIconKey) {
  const cls = 'h-4 w-4 text-[var(--accent)]';
  switch (icon) {
    case 'library':
      return <Layers className={cls} strokeWidth={1.85} />;
    case 'clock':
      return <Clock className={cls} strokeWidth={1.85} />;
    case 'episodes':
      return <Tv className={cls} strokeWidth={1.85} />;
    case 'completed':
      return <Award className={cls} strokeWidth={1.85} />;
    case 'enthusiast':
      return <Sparkles className={cls} strokeWidth={1.85} />;
    case 'mystery':
      return <Compass className={cls} strokeWidth={1.85} />;
    case 'romance':
      return <Heart className={cls} strokeWidth={1.85} />;
    case 'fantasy':
      return <BookOpen className={cls} strokeWidth={1.85} />;
    case 'action':
      return <Flame className={cls} strokeWidth={1.85} />;
    case 'scifi':
      return <Star className={cls} strokeWidth={1.85} />;
    case 'drama':
      return <Trophy className={cls} strokeWidth={1.85} />;
  }
}

interface ProfileDrawerProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  activeProfile: UserProfile;
  allItems: GameItem[];
  favoriteCharacters: FavoriteCharacterItem[];
  onRemoveFavoriteCharacter: (characterId: string) => void;
  onToggleFavoriteCharacter?: (character: FavoriteCharacterItem) => void;
  reduceTransparency: boolean;
  theme: ThemeMode;
  onToggleTheme: (origin?: ThemeTransitionOrigin) => void;
  onSelectMediaType: (mediaType: MediaType) => void;
  onSelectItem: (item: GameItem) => void;
  onOpenImportExport: () => void;
  onOpenProfileSwitcher: () => void;
  onOpenPreferences: () => void;
}

export function ProfileDrawer({
  open,
  onClose,
  user,
  activeProfile,
  allItems,
  favoriteCharacters,
  onRemoveFavoriteCharacter,
  onToggleFavoriteCharacter,
  reduceTransparency,
  theme,
  onToggleTheme,
  onSelectMediaType,
  onSelectItem,
  onOpenImportExport,
  onOpenProfileSwitcher,
  onOpenPreferences,
}: ProfileDrawerProps) {
  const { locale, t, translateGenre } = useI18n();
  const isPt = locale === 'pt-BR';
  const stats = useMemo(() => computeProfileStats(allItems), [allItems]);
  const milestones = useMemo(
    () => computeLibraryMilestones(allItems, locale),
    [allItems, locale]
  );
  const [showPreviousMilestones, setShowPreviousMilestones] = useState(false);
  const [selectedCharIndex, setSelectedCharIndex] = useState<number | null>(
    null
  );
  const [resolvedCharactersMap, setResolvedCharactersMap] = useState<
    Record<string, { character: AnimeCharacterItem; animeTitle: string | null }>
  >({});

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
        .slice(0, 8),
    [allItems]
  );

  // Build AnimeCharacterItem array for AnimeCharacterModal (enriched live on open/step)
  const modalCharacters = useMemo<AnimeCharacterItem[]>(
    () =>
      favoriteCharacters.map((fav, idx) => {
        const enriched = resolvedCharactersMap[fav.id]?.character;
        if (enriched) {
          return {
            ...enriched,
            imageUrl: enriched.imageUrl ?? fav.imageUrl ?? null,
            largeImageUrl:
              enriched.largeImageUrl ??
              enriched.imageUrl ??
              fav.imageUrl ??
              null,
          };
        }
        const numericId = Number(String(fav.id).replace(/^mal:/, ''));
        return {
          id: Number.isFinite(numericId) && numericId > 0 ? numericId : idx + 1,
          name: fav.name,
          nativeName: fav.nativeName ?? null,
          alternativeNames: [],
          role: 'MAIN',
          imageUrl: fav.imageUrl ?? null,
          largeImageUrl: fav.imageUrl ?? null,
          description: null,
          age: null,
          gender: null,
          bloodType: null,
          birthMonth: null,
          birthDay: null,
          siteUrl:
            Number.isFinite(numericId) && numericId > 0
              ? `https://myanimelist.net/character/${numericId}`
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

  useEffect(() => {
    if (!selectedFavCharacter) return;
    if (resolvedCharactersMap[selectedFavCharacter.id]) return;

    let cancelled = false;
    const malId = String(selectedFavCharacter.id).replace(/^mal:/, '');
    void fetchAnimeCharacterDetailsCached({
      malId: /^\d+$/.test(malId) ? malId : null,
      name: selectedFavCharacter.name,
    }).then((payload) => {
      if (cancelled || !payload) return;
      setResolvedCharactersMap((prev) => ({
        ...prev,
        [selectedFavCharacter.id]: payload,
      }));
    });
    return () => {
      cancelled = true;
    };
  }, [selectedFavCharacter, resolvedCharactersMap]);

  useEffect(() => {
    if (!open) {
      setSelectedCharIndex(null);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && selectedCharIndex === null) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, selectedCharIndex]);

  const displayName =
    activeProfile.name ||
    user?.displayName ||
    user?.email?.split('@')[0] ||
    t.profile.localCollector;
  const subtitle = user?.email || t.toolbar.localDemoMode;

  return (
    <>
      <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label={t.profile.drawerAria}
          data-testid="profile-drawer"
        >
          {/* Functional backdrop blur over main library canvas (opaque fallback under Reduce Transparency) */}
          <motion.div
            key="profile-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: APPLE_EASE }}
            onClick={onClose}
            aria-hidden="true"
            className={cn(
              'fixed inset-0 transition-opacity',
              reduceTransparency
                ? 'bg-black/45'
                : 'bg-black/18 dark:bg-black/38 backdrop-blur-[6px]'
            )}
          />

          {/* Floating Inset Right-Side macOS Tahoe Liquid Glass Inspector Drawer */}
          <motion.aside
            key="profile-sheet"
            initial={{ x: '100%', opacity: 0.6 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: '100%', opacity: 0.6 }}
            transition={{ duration: 0.26, ease: APPLE_EASE }}
            className="relative z-10 h-full w-full max-w-[408px] p-2.5 sm:p-3.5"
          >
            <div className="replay-glass-sidebar-panel flex h-full w-full flex-col overflow-hidden rounded-[22px]">
              {/* Top Header */}
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-4">
                <h2 className="apple-display text-[17px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                  {t.profile.drawerTitle}
                </h2>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={t.profile.closeProfile}
                  data-testid="close-profile-drawer"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  <X className="h-4 w-4" strokeWidth={2.1} />
                </button>
              </div>

              {/* Scrollable Profile Inspector Body */}
              <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-5 space-y-6">
                {/* Identity Header + Multi-Profile Switcher & Preferences */}
                <div className="space-y-3">
                  <div className="flex items-center gap-3.5">
                    <ProfileAvatarBadge profile={activeProfile} size="md" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[16px] font-semibold text-[var(--text-primary)]">
                        {displayName}
                      </p>
                      <p className="truncate text-[12.5px] text-[var(--text-secondary)]">
                        {subtitle}
                      </p>
                      <p className="mt-1 inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--accent)]">
                        <span
                          aria-hidden="true"
                          className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]"
                        />
                        <span>
                          {user
                            ? t.profile.syncedAccount
                            : t.toolbar.localDemoMode}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenProfileSwitcher();
                      }}
                      data-testid="drawer-switch-profile-button"
                      className="inline-flex h-8.5 items-center justify-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)]/85 dark:bg-white/[0.06] px-3 text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface)] dark:hover:bg-white/[0.1] transition-colors cursor-pointer"
                    >
                      <Users className="h-3.5 w-3.5 text-[var(--accent)]" />
                      <span>{isPt ? 'Trocar perfil' : 'Switch profile'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenPreferences();
                      }}
                      data-testid="drawer-preferences-button"
                      className="inline-flex h-8.5 items-center justify-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)]/85 dark:bg-white/[0.06] px-3 text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface)] dark:hover:bg-white/[0.1] transition-colors cursor-pointer"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--accent)]" />
                      <span>{isPt ? 'Preferências' : 'Preferences'}</span>
                    </button>
                  </div>
                </div>

                {/* 2x2 Library Overview Metrics */}
                <section aria-label={t.profile.overviewSection} className="space-y-2.5">
                  <h3 className="px-0.5 text-[12px] font-semibold text-[var(--text-secondary)]">
                    {t.profile.overviewSection}
                  </h3>

                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectMediaType('game');
                        onClose();
                      }}
                      className="flex flex-col justify-between rounded-2xl border border-[var(--border-hairline)] dark:border-white/[0.09] bg-[var(--bg-surface)]/85 dark:bg-white/[0.05] p-3.5 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface)] dark:hover:bg-white/[0.08] cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2 text-[var(--text-secondary)]">
                        <span className="min-w-0 truncate text-[12px] font-medium">
                          {t.profile.gamesStat}
                        </span>
                        <Gamepad2 className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                      </div>
                      <p className="mt-2 apple-display text-[24px] font-bold leading-none text-[var(--text-primary)] tabular-nums">
                        {stats.gamesCount}
                      </p>
                      <p className="mt-1 text-[11.5px] text-[var(--text-tertiary)] tabular-nums">
                        {stats.gamesCompleted} {t.profile.completedLabel.toLowerCase()}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onSelectMediaType('anime');
                        onClose();
                      }}
                      className="flex flex-col justify-between rounded-2xl border border-[var(--border-hairline)] dark:border-white/[0.09] bg-[var(--bg-surface)]/85 dark:bg-white/[0.05] p-3.5 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface)] dark:hover:bg-white/[0.08] cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2 text-[var(--text-secondary)]">
                        <span className="min-w-0 truncate text-[12px] font-medium">
                          {t.profile.animeStat}
                        </span>
                        <Tv className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                      </div>
                      <p className="mt-2 apple-display text-[24px] font-bold leading-none text-[var(--text-primary)] tabular-nums">
                        {stats.animeCount}
                      </p>
                      <p className="mt-1 text-[11.5px] text-[var(--text-tertiary)] tabular-nums">
                        {stats.animeCompleted} {t.profile.completedLabel.toLowerCase()}
                      </p>
                    </button>

                    <div
                      data-testid="profile-hours-card"
                      className="flex flex-col justify-between rounded-2xl border border-[var(--border-hairline)] dark:border-white/[0.09] bg-[var(--bg-surface)]/85 dark:bg-white/[0.05] p-3.5"
                    >
                      <div className="flex items-center justify-between gap-1.5 text-[var(--text-secondary)]">
                        <span className="min-w-0 truncate text-[11.5px] font-medium">
                          {t.profile.hoursLogged}
                        </span>
                        <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)]" />
                      </div>
                      <p className="mt-2 apple-display text-[22px] font-bold leading-none text-[var(--text-primary)] tabular-nums">
                        {stats.totalHours}
                        <span className="ml-0.5 text-[13px] font-medium text-[var(--text-tertiary)]">
                          {t.sidebar.hoursShort}
                        </span>
                      </p>
                    </div>

                    <div
                      data-testid="profile-episodes-card"
                      className="flex flex-col justify-between rounded-2xl border border-[var(--border-hairline)] dark:border-white/[0.09] bg-[var(--bg-surface)]/85 dark:bg-white/[0.05] p-3.5"
                    >
                      <div className="flex items-center justify-between gap-1.5 text-[var(--text-secondary)]">
                        <span className="min-w-0 truncate text-[11.5px] font-medium">
                          {t.profile.episodesWatched}
                        </span>
                        <Tv className="h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)]" />
                      </div>
                      <p className="mt-2 apple-display text-[22px] font-bold leading-none text-[var(--text-primary)] tabular-nums">
                        {stats.totalEpisodesWatched}
                        <span className="ml-1 text-[13px] font-medium text-[var(--text-tertiary)]">
                          {t.media.episodesShort}
                        </span>
                      </p>
                    </div>
                  </div>
                </section>

                {/* Apple Grouped Inset Highlights */}
                <section aria-label={t.profile.highlightsSection} className="space-y-2.5">
                  <h3 className="px-0.5 text-[12px] font-semibold text-[var(--text-secondary)]">
                    {t.profile.highlightsSection}
                  </h3>

                  <div className="divide-y divide-[var(--border-hairline)] dark:divide-white/[0.07] rounded-2xl border border-[var(--border-hairline)] dark:border-white/[0.09] bg-[var(--bg-surface)]/85 dark:bg-white/[0.05]">
                    <div className="flex items-center justify-between px-3.5 py-2.5 text-[13px]">
                      <span className="inline-flex items-center gap-2 text-[var(--text-secondary)]">
                        <Star className="h-3.5 w-3.5 text-[var(--favorite)]" />
                        <span>{t.profile.averageRating}</span>
                      </span>
                      <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                        {stats.averageRating !== null
                          ? `${stats.averageRating} / 5`
                          : '—'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between px-3.5 py-2.5 text-[13px]">
                      <span className="inline-flex items-center gap-2 text-[var(--text-secondary)]">
                        <Heart className="h-3.5 w-3.5 text-[var(--danger)]" />
                        <span>{t.profile.favoritesLabel}</span>
                      </span>
                      <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                        {stats.favoritesCount}
                      </span>
                    </div>

                    {stats.totalAchievements > 0 && (
                      <div className="flex items-center justify-between px-3.5 py-2.5 text-[13px]">
                        <span className="inline-flex items-center gap-2 text-[var(--text-secondary)]">
                          <Trophy className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                          <span>{t.profile.trophiesUnlocked}</span>
                        </span>
                        <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                          {stats.totalAchievements}
                        </span>
                      </div>
                    )}

                    {stats.topPlatform && (
                      <div className="flex items-center justify-between px-3.5 py-2.5 text-[13px]">
                        <span className="text-[var(--text-secondary)]">
                          {t.profile.topPlatform}
                        </span>
                        <span className="font-medium text-[var(--text-primary)] truncate max-w-[160px]">
                          {stats.topPlatform}
                        </span>
                      </div>
                    )}

                    {stats.topGenre && (
                      <div className="flex items-center justify-between px-3.5 py-2.5 text-[13px]">
                        <span className="text-[var(--text-secondary)]">
                          {t.profile.topGenre}
                        </span>
                        <span className="font-medium text-[var(--text-primary)] truncate max-w-[160px]">
                          {translateGenre(stats.topGenre)}
                        </span>
                      </div>
                    )}
                  </div>
                </section>

                {/* Authentic MyAnimeList Top-10 Favorite Anime */}
                <section
                  aria-label={isPt ? 'Animes Favoritos' : 'Favorite Anime'}
                  data-testid="profile-favorite-anime-section"
                  className="space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <h3 className="text-[12px] font-semibold text-[var(--text-secondary)]">
                      {isPt ? 'Animes Favoritos' : 'Favorite Anime'}{' '}
                      <span className="tabular-nums text-[var(--text-tertiary)] font-medium">
                        ({favoriteAnime.length} / {MAX_MAL_FAVORITE_ANIME})
                      </span>
                    </h3>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenPreferences();
                      }}
                      className="text-[11px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                    >
                      {isPt ? 'Sincronizar MAL' : 'Sync MAL'}
                    </button>
                  </div>

                  {favoriteAnime.length === 0 ? (
                    <p className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/55 px-3.5 py-3.5 text-[12.5px] text-[var(--text-tertiary)]">
                      {isPt
                        ? 'Nenhum anime favorito ainda (máximo de 10 no padrão MyAnimeList).'
                        : 'No favorite anime yet (up to 10, matching MyAnimeList).'}
                    </p>
                  ) : (
                    <div className="grid grid-cols-5 gap-2">
                      {favoriteAnime.map((fav) => (
                        <button
                          key={fav.id}
                          type="button"
                          onClick={() => {
                            onSelectMediaType(getItemMediaType(fav));
                            onSelectItem(fav);
                            onClose();
                          }}
                          title={fav.title}
                          aria-label={fav.title}
                          className="group text-left focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded-[10px] cursor-pointer"
                        >
                          <GameCover
                            title={fav.title}
                            developer={fav.developer}
                            releaseYear={fav.releaseYear}
                            coverUrl={fav.coverUrl}
                            accentTone={fav.accentTone}
                            compact
                            className="rounded-[9px] transition-transform duration-150 group-hover:-translate-y-0.5"
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </section>

                {/* Authentic MyAnimeList Top-10 Favorite Characters */}
                <section
                  aria-label={
                    isPt ? 'Personagens Favoritos' : 'Favorite Characters'
                  }
                  data-testid="profile-favorite-characters-section"
                  className="space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <h3 className="text-[12px] font-semibold text-[var(--text-secondary)]">
                      {isPt ? 'Personagens Favoritos' : 'Favorite Characters'}{' '}
                      <span className="tabular-nums text-[var(--text-tertiary)] font-medium">
                        ({favoriteCharacters.length} /{' '}
                        {MAX_MAL_FAVORITE_CHARACTERS})
                      </span>
                    </h3>
                  </div>

                  {favoriteCharacters.length === 0 ? (
                    <p className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/55 px-3.5 py-3.5 text-[12.5px] text-[var(--text-tertiary)]">
                      {isPt
                        ? 'Favorite até 10 personagens na ficha do elenco principal ou sincronize do MyAnimeList.'
                        : 'Favorite up to 10 characters from Main Cast or sync from MyAnimeList.'}
                    </p>
                  ) : (
                    <div className="grid grid-cols-5 gap-2">
                      {favoriteCharacters.map((char, idx) => (
                        <button
                          key={char.id}
                          type="button"
                          onClick={() => setSelectedCharIndex(idx)}
                          title={char.name}
                          aria-label={
                            isPt
                              ? `Ver detalhes de ${char.name}`
                              : `View details for ${char.name}`
                          }
                          data-testid={`profile-favorite-character-${char.id}`}
                          className="group flex flex-col gap-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded-[10px] cursor-pointer"
                        >
                          <div className="relative aspect-[3/4] w-full overflow-hidden rounded-[9px] bg-[var(--bg-subtle)] ring-1 ring-inset ring-[var(--cover-ring)] transition-transform duration-150 group-hover:-translate-y-0.5">
                            {char.imageUrl ? (
                              <img
                                src={char.imageUrl}
                                alt={char.name}
                                loading="lazy"
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover object-top"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-[12px] font-semibold text-[var(--text-tertiary)]">
                                {char.name.slice(0, 2).toUpperCase()}
                              </div>
                            )}
                          </div>
                          <p className="truncate text-[10.5px] font-medium text-[var(--text-secondary)] group-hover:text-[var(--text-primary)] transition-colors">
                            {char.name}
                          </p>
                        </button>
                      ))}
                    </div>
                  )}
                </section>

                {/* Apple Music Replay–inspired Library Milestones */}
                {milestones.current.length > 0 && (
                  <section
                    aria-label={isPt ? 'Marcos da Biblioteca' : 'Library Milestones'}
                    data-testid="profile-milestones-section"
                    className="space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2 px-0.5">
                      <h3 className="text-[12px] font-semibold text-[var(--text-secondary)]">
                        {isPt ? 'Marcos' : 'Milestones'}
                      </h3>
                      <span className="text-[11.5px] text-[var(--text-tertiary)] tabular-nums">
                        {isPt
                          ? `${milestones.totalUnlocked} alcançados`
                          : `${milestones.totalUnlocked} reached`}
                      </span>
                    </div>

                    <div className="divide-y divide-[var(--border-hairline)] dark:divide-white/[0.07] rounded-2xl border border-[var(--border-hairline)] dark:border-white/[0.09] bg-[var(--bg-surface)]/85 dark:bg-white/[0.05] overflow-hidden">
                      {milestones.current.map((milestone) => (
                        <div
                          key={milestone.id}
                          data-testid={`milestone-item-${milestone.id}`}
                          className="flex items-start gap-3 px-3.5 py-3"
                        >
                          <span
                            aria-hidden="true"
                            className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-subtle)] dark:bg-white/[0.07]"
                          >
                            {renderMilestoneIcon(milestone.icon)}
                          </span>
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-baseline justify-between gap-2">
                              <p className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
                                {milestone.title}
                              </p>
                              <span className="shrink-0 text-[11px] font-medium text-[var(--text-tertiary)] tabular-nums">
                                {milestone.category} · {milestone.tierLabel}
                              </span>
                            </div>
                            <p className="text-[12px] leading-[1.45] text-[var(--text-secondary)]">
                              {milestone.description}
                            </p>
                          </div>
                        </div>
                      ))}

                      {milestones.previous.length > 0 && (
                        <div>
                          <button
                            type="button"
                            onClick={() =>
                              setShowPreviousMilestones((prev) => !prev)
                            }
                            aria-expanded={showPreviousMilestones}
                            data-testid="toggle-previous-milestones"
                            className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-[12px] font-medium text-[var(--accent)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                          >
                            <span>
                              {showPreviousMilestones
                                ? isPt
                                  ? 'Ocultar níveis anteriores'
                                  : 'Hide previous levels'
                                : isPt
                                  ? `Ver ${milestones.previous.length} marcos de níveis anteriores`
                                  : `Show ${milestones.previous.length} from previous levels`}
                            </span>
                            <ChevronDown
                              className={cn(
                                'h-3.5 w-3.5 transition-transform duration-200',
                                showPreviousMilestones && 'rotate-180'
                              )}
                            />
                          </button>

                          {showPreviousMilestones && (
                            <div className="divide-y divide-[var(--border-hairline)] dark:divide-white/[0.06] border-t border-[var(--border-hairline)] dark:border-white/[0.07] bg-[var(--bg-subtle)]/40 dark:bg-black/15">
                              {milestones.previous.map((milestone) => (
                                <div
                                  key={milestone.id}
                                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[12px]"
                                >
                                  <div className="min-w-0">
                                    <p className="truncate font-medium text-[var(--text-secondary)]">
                                      {milestone.title}
                                    </p>
                                    <p className="truncate text-[11px] text-[var(--text-tertiary)]">
                                      {milestone.category}
                                    </p>
                                  </div>
                                  <span className="shrink-0 text-[11px] text-[var(--text-tertiary)] tabular-nums">
                                    {milestone.tierLabel}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </section>
                )}

                {/* Favorite Games Shelf (when present) */}
                {favoriteGames.length > 0 && (
                  <section
                    aria-label={isPt ? 'Jogos Favoritos' : 'Favorite Games'}
                    className="space-y-2.5"
                  >
                    <h3 className="px-0.5 text-[12px] font-semibold text-[var(--text-secondary)]">
                      {isPt ? 'Jogos Favoritos' : 'Favorite Games'}{' '}
                      <span className="tabular-nums text-[var(--text-tertiary)] font-medium">
                        ({favoriteGames.length})
                      </span>
                    </h3>
                    <div className="grid grid-cols-4 gap-2.5">
                      {favoriteGames.map((fav) => (
                        <button
                          key={fav.id}
                          type="button"
                          onClick={() => {
                            onSelectMediaType('game');
                            onSelectItem(fav);
                            onClose();
                          }}
                          title={fav.title}
                          aria-label={fav.title}
                          className="group text-left focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded-[10px] cursor-pointer"
                        >
                          <GameCover
                            title={fav.title}
                            developer={fav.developer}
                            releaseYear={fav.releaseYear}
                            coverUrl={fav.coverUrl}
                            accentTone={fav.accentTone}
                            compact
                            className="rounded-[10px] transition-transform duration-150 group-hover:-translate-y-0.5"
                          />
                        </button>
                      ))}
                    </div>
                  </section>
                )}
              </div>

              {/* Bottom Quick Actions Footer */}
              <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--border-hairline)] px-4 py-3">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenImportExport();
                  }}
                  className="inline-flex h-8.5 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)]/80 px-3 text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors cursor-pointer"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span>{t.sidebar.importExport}</span>
                </button>

                <button
                  type="button"
                  onClick={(e) =>
                    onToggleTheme({
                      clientX: e.clientX,
                      clientY: e.clientY,
                      currentTarget: e.currentTarget,
                    })
                  }
                  className="inline-flex h-8.5 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)]/80 px-3 text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors cursor-pointer"
                >
                  {theme === 'dark' ? (
                    <Sun className="h-3.5 w-3.5" />
                  ) : (
                    <Moon className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {theme === 'dark' ? t.sidebar.lightMode : t.sidebar.darkMode}
                  </span>
                </button>
              </div>
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>

    {/* Full Character Details Sheet when clicking a Favorite Character in Profile Drawer */}
    <AnimeCharacterModal
      characters={modalCharacters}
      selectedIndex={selectedCharIndex}
      animeTitle={selectedCharAnimeTitle}
      onSelectIndex={setSelectedCharIndex}
      favoriteCharacters={favoriteCharacters}
      onToggleFavoriteCharacter={(char) => {
        if (selectedFavCharacter) {
          onRemoveFavoriteCharacter(selectedFavCharacter.id);
          setSelectedCharIndex(null);
          return;
        }
        onToggleFavoriteCharacter?.(char);
      }}
    />
    </>
  );
}

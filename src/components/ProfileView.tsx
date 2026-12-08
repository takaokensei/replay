import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowLeftRight,
  Award,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Clock,
  Cloud,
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
} from 'lucide-react';
import type { User } from 'firebase/auth';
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
import {
  getWallpaperPresetCss,
  type UserProfile,
} from '@/src/lib/profiles';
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
    case 'sparkles':
      return <Sparkles className={cls} strokeWidth={1.85} />;
    case 'compass':
      return <Compass className={cls} strokeWidth={1.85} />;
    case 'heart':
      return <Heart className={cls} strokeWidth={1.85} />;
    case 'book':
      return <BookOpen className={cls} strokeWidth={1.85} />;
    case 'flame':
      return <Flame className={cls} strokeWidth={1.85} />;
    case 'award':
    default:
      return <Award className={cls} strokeWidth={1.85} />;
  }
}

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
  initialCharacterId?: string | null;
  onConsumeInitialCharacter?: () => void;
}

export function ProfileView({
  onBack,
  user,
  activeProfile,
  allItems,
  favoriteCharacters,
  driveAvailableAnimeCount,
  driveRootFolderName,
  onToggleFavoriteCharacter,
  theme,
  onToggleTheme,
  onSelectMediaType,
  onOpenDriveCollection,
  onSelectItem,
  onOpenImportExport,
  onOpenProfileSwitcher,
  onOpenPreferences,
  initialCharacterId = null,
  onConsumeInitialCharacter,
}: ProfileViewProps) {
  const { locale, t, translateGenre } = useI18n();
  const isPt = locale === 'pt-BR';
  const prefersReducedMotion = useReducedMotion();

  const stats = useMemo(() => computeProfileStats(allItems), [allItems]);
  const milestones = useMemo(
    () => computeLibraryMilestones(allItems, locale),
    [allItems, locale]
  );

  const [showPreviousMilestones, setShowPreviousMilestones] = useState(false);
  const [selectedCharIndex, setSelectedCharIndex] = useState<number | null>(
    null
  );

  useEffect(() => {
    if (!initialCharacterId) return;
    const idx = favoriteCharacters.findIndex((c) => c.id === initialCharacterId);
    if (idx >= 0) {
      setSelectedCharIndex(idx);
    }
    onConsumeInitialCharacter?.();
  }, [initialCharacterId, favoriteCharacters, onConsumeInitialCharacter]);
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
        .slice(0, 10),
    [allItems]
  );

  // Build AnimeCharacterItem array for AnimeCharacterModal (enriched live from AniList)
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
        const numericId = Number(String(fav.id).replace(/^mal(?:-char)?:/, '').replace(/^mal-char-/, ''));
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
    const malId = String(selectedFavCharacter.id)
      .replace(/^mal:/, '')
      .replace(/^mal-char-/, '');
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
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && selectedCharIndex === null) {
        e.preventDefault();
        onBack();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onBack, selectedCharIndex]);

  const displayName =
    activeProfile.name ||
    user?.displayName ||
    user?.email?.split('@')[0] ||
    t.profile.localCollector;
  const subtitle = user?.email || t.toolbar.localDemoMode;
  const syncLabel = user ? t.profile.syncedAccount : t.toolbar.localDemoMode;

  const wallpaperStyle = activeProfile.wallpaperUrl
    ? { backgroundImage: `url("${activeProfile.wallpaperUrl}")` }
    : { backgroundImage: getWallpaperPresetCss(activeProfile.wallpaperPreset) };

  return (
    <>
      <motion.section
        aria-label={t.profile.drawerTitle}
        data-testid="profile-page"
        initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
        transition={{ duration: 0.22, ease: APPLE_EASE }}
        className="w-full pb-28 lg:pb-20"
      >
        {/* Atmospheric Apple Music Profile Hero Band (seamless canvas melt, zero seam line) */}
        <div className="relative overflow-hidden bg-[var(--bg-canvas)]">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[250px] sm:h-[280px] overflow-hidden"
          >
            <div
              className="absolute inset-0 bg-cover bg-center opacity-55 dark:opacity-50 scale-[1.03]"
              style={wallpaperStyle}
            />
            <div
              className="absolute -inset-px"
              style={{
                background:
                  'linear-gradient(180deg, color-mix(in srgb, var(--bg-canvas) 24%, transparent) 0%, color-mix(in srgb, var(--bg-canvas) 68%, transparent) 55%, var(--bg-canvas) 92%, var(--bg-canvas) 100%)',
              }}
            />
            <div className="absolute inset-x-0 -bottom-[2px] h-[4px] bg-[var(--bg-canvas)]" />
          </div>

          {/* Identity Lockup + Editorial Metrics Bar */}
          <div className="relative mx-auto w-full max-w-[1160px] px-4 sm:px-7 lg:px-8 pt-24 sm:pt-28 pb-6 space-y-7">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
              <div className="flex items-center gap-4 sm:gap-5 min-w-0">
                <div className="shrink-0 rounded-full ring-2 ring-[var(--bg-canvas)] shadow-[0_12px_32px_rgba(0,0,0,0.22)]">
                  <ProfileAvatarBadge profile={activeProfile} size="lg" />
                </div>
                <div className="min-w-0 space-y-1">
                  <h1 className="apple-display truncate text-[28px] sm:text-[36px] font-bold leading-[1.08] tracking-[-0.03em] text-[var(--text-primary)]">
                    {displayName}
                  </h1>
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13.5px] text-[var(--text-secondary)]">
                    <span className="truncate">{subtitle}</span>
                    {syncLabel && syncLabel !== subtitle ? (
                      <>
                        <span aria-hidden="true" className="text-[var(--text-tertiary)]">
                          ·
                        </span>
                        <span className="font-medium text-[var(--accent)]">
                          {syncLabel}
                        </span>
                      </>
                    ) : null}
                    {activeProfile.malUsername ? (
                      <>
                        <span aria-hidden="true" className="text-[var(--text-tertiary)]">
                          ·
                        </span>
                        <span className="text-[var(--text-secondary)]">
                          MAL @{activeProfile.malUsername}
                        </span>
                      </>
                    ) : null}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onOpenProfileSwitcher}
                  data-testid="profile-switch-profile-button"
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)]/90 px-4 text-[13px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface)] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Users className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span>{isPt ? 'Trocar perfil' : 'Switch profile'}</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenPreferences}
                  data-testid="profile-preferences-button"
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)]/90 px-4 text-[13px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface)] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span>{isPt ? 'Preferências' : 'Preferences'}</span>
                </button>
              </div>
            </div>

            {/* Clean Single-Elevation Horizontal Summary Ribbon (Apple Music Replay / Fitness style) */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-hairline)] rounded-[20px] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
              <button
                type="button"
                onClick={() => {
                  onSelectMediaType('anime');
                  onBack();
                }}
                className="flex flex-col justify-between px-5 py-4 text-left hover:bg-[var(--bg-hover)]/60 transition-colors rounded-tl-[20px] sm:rounded-l-[20px] cursor-pointer"
              >
                <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                  {t.profile.animeStat}
                </span>
                <p className="mt-1.5 apple-display text-[26px] font-bold leading-none text-[var(--text-primary)] tabular-nums">
                  {stats.animeCount}
                </p>
                <span className="mt-1 text-[11.5px] text-[var(--text-tertiary)] tabular-nums">
                  {stats.animeCompleted} {t.profile.completedLabel.toLowerCase()}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onSelectMediaType('game');
                  onBack();
                }}
                className="flex flex-col justify-between px-5 py-4 text-left hover:bg-[var(--bg-hover)]/60 transition-colors rounded-tr-[20px] sm:rounded-none cursor-pointer"
              >
                <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                  {t.profile.gamesStat}
                </span>
                <p className="mt-1.5 apple-display text-[26px] font-bold leading-none text-[var(--text-primary)] tabular-nums">
                  {stats.gamesCount}
                </p>
                <span className="mt-1 text-[11.5px] text-[var(--text-tertiary)] tabular-nums">
                  {stats.gamesCompleted} {t.profile.completedLabel.toLowerCase()}
                </span>
              </button>

              <div
                data-testid="profile-episodes-card"
                className="flex flex-col justify-between px-5 py-4"
              >
                <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                  {t.profile.episodesWatched}
                </span>
                <p className="mt-1.5 apple-display text-[26px] font-bold leading-none text-[var(--text-primary)] tabular-nums">
                  {stats.totalEpisodesWatched.toLocaleString(locale)}
                </p>
                <span className="mt-1 text-[11.5px] text-[var(--text-tertiary)]">
                  {t.media.episodesShort}
                </span>
              </div>

              <div
                data-testid="profile-hours-card"
                className="flex flex-col justify-between px-5 py-4"
              >
                <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                  {t.profile.hoursLogged}
                </span>
                <p className="mt-1.5 apple-display text-[26px] font-bold leading-none text-[var(--text-primary)] tabular-nums">
                  {stats.totalHours.toLocaleString(locale)}
                  <span className="ml-0.5 text-[14px] font-medium text-[var(--text-tertiary)]">
                    {t.sidebar.hoursShort}
                  </span>
                </p>
                <span className="mt-1 text-[11.5px] text-[var(--text-tertiary)]">
                  {isPt ? 'Total registrado' : 'Total logged'}
                </span>
              </div>

              <div className="col-span-2 sm:col-span-1 flex flex-col justify-between px-5 py-4">
                <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                  {t.profile.averageRating}
                </span>
                <p className="mt-1.5 apple-display text-[26px] font-bold leading-none text-[var(--text-primary)] tabular-nums">
                  {stats.averageRating ? `${stats.averageRating}` : '—'}
                  {stats.averageRating ? (
                    <span className="ml-0.5 text-[14px] font-medium text-[var(--text-tertiary)]">
                      / 5
                    </span>
                  ) : null}
                </p>
                <span className="mt-1 text-[11.5px] text-[var(--text-tertiary)] truncate">
                  {stats.topGenre ? translateGenre(stats.topGenre) : '—'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Main 2-Column Editorial Profile Content */}
        <div className="mx-auto w-full max-w-[1160px] px-4 sm:px-7 lg:px-8 pt-2 grid grid-cols-1 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] gap-8 lg:gap-10 items-start">
          {/* LEFT COLUMN: Art-First Favorite Showcases (Animes 10, Characters 10, Games) */}
          <div className="space-y-9 min-w-0">
            {/* Favorite Anime (authentic MAL 10-slot showcase) */}
            <section
              aria-label={isPt ? 'Animes Favoritos' : 'Favorite Anime'}
              data-testid="profile-favorite-anime-section"
              className="space-y-4"
            >
              <div className="flex items-baseline justify-between gap-3">
                <div className="flex items-baseline gap-2.5">
                  <h2 className="apple-display text-[20px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                    {isPt ? 'Animes Favoritos' : 'Favorite Anime'}
                  </h2>
                  <span className="text-[13px] font-medium text-[var(--text-tertiary)] tabular-nums">
                    {favoriteAnime.length} / {MAX_MAL_FAVORITE_ANIME}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onOpenPreferences}
                  className="text-[13px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                >
                  {isPt ? 'Sincronizar MAL' : 'Sync MAL'}
                </button>
              </div>

              {favoriteAnime.length === 0 ? (
                <div className="rounded-[18px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-5 py-8 text-center">
                  <p className="text-[13.5px] text-[var(--text-secondary)]">
                    {isPt
                      ? 'Nenhum anime favoritado ainda (limite de 10, igual ao MyAnimeList).'
                      : 'No favorite anime yet (up to 10, matching MyAnimeList).'}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-3.5">
                  {favoriteAnime.map((fav) => (
                    <button
                      key={fav.id}
                      type="button"
                      onClick={() => {
                        onSelectMediaType('anime');
                        onSelectItem(fav);
                        onBack();
                      }}
                      className="group text-left space-y-2 focus-visible:outline-none cursor-pointer"
                    >
                      <div className="aspect-[2/3] w-full overflow-hidden rounded-[12px] bg-[var(--bg-subtle)] ring-1 ring-inset ring-[var(--border-hairline)] transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:ring-[var(--accent)]/60">
                        <GameCover
                          coverUrl={fav.coverUrl}
                          title={fav.title}
                          developer={fav.developer}
                          releaseYear={fav.releaseYear}
                          accentTone={fav.accentTone}
                          compact
                          className="h-full w-full"
                        />
                      </div>
                      <p className="truncate text-[12.5px] font-medium text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                        {fav.title}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* Favorite Characters (authentic MAL 10-slot showcase — clickable for full details, zero accidental X button) */}
            <section
              aria-label={isPt ? 'Personagens Favoritos' : 'Favorite Characters'}
              data-testid="profile-favorite-characters-section"
              className="space-y-4"
            >
              <div className="flex items-baseline justify-between gap-3">
                <div className="flex items-baseline gap-2.5">
                  <h2 className="apple-display text-[20px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                    {isPt ? 'Personagens Favoritos' : 'Favorite Characters'}
                  </h2>
                  <span className="text-[13px] font-medium text-[var(--text-tertiary)] tabular-nums">
                    {favoriteCharacters.length} / {MAX_MAL_FAVORITE_CHARACTERS}
                  </span>
                </div>
              </div>

              {favoriteCharacters.length === 0 ? (
                <div className="rounded-[18px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-5 py-8 text-center">
                  <p className="text-[13.5px] text-[var(--text-secondary)]">
                    {isPt
                      ? 'Favorite até 10 personagens direto no elenco principal dos animes ou sincronize pelo MyAnimeList.'
                      : 'Favorite up to 10 characters from Main Cast or sync from MyAnimeList.'}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-3.5">
                  {favoriteCharacters.map((char, idx) => (
                    <button
                      key={char.id}
                      type="button"
                      onClick={() => setSelectedCharIndex(idx)}
                      aria-label={
                        isPt
                          ? `Ver detalhes de ${char.name}`
                          : `View details for ${char.name}`
                      }
                      data-testid={`profile-favorite-character-${char.id}`}
                      className="group text-left space-y-2 focus-visible:outline-none cursor-pointer"
                    >
                      <div className="aspect-[3/4] w-full overflow-hidden rounded-[12px] bg-[var(--bg-subtle)] ring-1 ring-inset ring-[var(--border-hairline)] transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:ring-[var(--accent)]/60">
                        {char.imageUrl ? (
                          <img
                            src={char.imageUrl}
                            alt={char.name}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover object-top"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[18px] font-semibold text-[var(--text-tertiary)]">
                            {char.name.slice(0, 2).toUpperCase()}
                          </div>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-[12.5px] font-medium text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                          {char.name}
                        </p>
                        {char.animeTitle ? (
                          <p className="truncate text-[11px] text-[var(--text-tertiary)]">
                            {char.animeTitle}
                          </p>
                        ) : null}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* Favorite Games */}
            {favoriteGames.length > 0 && (
              <section
                aria-label={isPt ? 'Jogos Favoritos' : 'Favorite Games'}
                className="space-y-4"
              >
                <div className="flex items-baseline gap-2.5">
                  <h2 className="apple-display text-[20px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                    {isPt ? 'Jogos Favoritos' : 'Favorite Games'}
                  </h2>
                  <span className="text-[13px] font-medium text-[var(--text-tertiary)] tabular-nums">
                    {favoriteGames.length}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-3.5">
                  {favoriteGames.map((fav) => (
                    <button
                      key={fav.id}
                      type="button"
                      onClick={() => {
                        onSelectMediaType('game');
                        onSelectItem(fav);
                        onBack();
                      }}
                      className="group text-left space-y-2 focus-visible:outline-none cursor-pointer"
                    >
                      <div className="aspect-[2/3] w-full overflow-hidden rounded-[12px] bg-[var(--bg-subtle)] ring-1 ring-inset ring-[var(--border-hairline)] transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:ring-[var(--accent)]/60">
                        <GameCover
                          coverUrl={fav.coverUrl}
                          title={fav.title}
                          developer={fav.developer}
                          releaseYear={fav.releaseYear}
                          accentTone={fav.accentTone}
                          compact
                          className="h-full w-full"
                        />
                      </div>
                      <p className="truncate text-[12.5px] font-medium text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                        {fav.title}
                      </p>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>

          {/* RIGHT COLUMN: Insights, Milestones & Utilities (Apple System Settings Grouped Lists) */}
          <div className="space-y-8 min-w-0">
            {/* Highlights & Streaming Readiness */}
            <section aria-label={t.profile.highlightsSection} className="space-y-3">
              <h2 className="apple-display text-[18px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                {t.profile.highlightsSection}
              </h2>

              <div className="divide-y divide-[var(--border-hairline)] rounded-[18px] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                <div className="flex items-center justify-between px-4 py-3 text-[13.5px]">
                  <span className="inline-flex items-center gap-2.5 text-[var(--text-secondary)]">
                    <Star className="h-4 w-4 text-[var(--text-tertiary)]" strokeWidth={1.85} />
                    <span>{t.profile.averageRating}</span>
                  </span>
                  <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                    {stats.averageRating ? `${stats.averageRating} / 5` : '—'}
                  </span>
                </div>

                <div className="flex items-center justify-between px-4 py-3 text-[13.5px]">
                  <span className="inline-flex items-center gap-2.5 text-[var(--text-secondary)]">
                    <Heart className="h-4 w-4 text-[var(--text-tertiary)]" strokeWidth={1.85} />
                    <span>{t.profile.favoritesLabel}</span>
                  </span>
                  <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                    {stats.favoritesCount}
                  </span>
                </div>

                <div className="flex items-center justify-between px-4 py-3 text-[13.5px]">
                  <span className="inline-flex items-center gap-2.5 text-[var(--text-secondary)]">
                    <Gamepad2 className="h-4 w-4 text-[var(--text-tertiary)]" strokeWidth={1.85} />
                    <span>{t.profile.topPlatform}</span>
                  </span>
                  <span className="max-w-[180px] truncate font-semibold text-[var(--text-primary)]">
                    {stats.topPlatform ?? '—'}
                  </span>
                </div>

                <div className="flex items-center justify-between px-4 py-3 text-[13.5px]">
                  <span className="inline-flex items-center gap-2.5 text-[var(--text-secondary)]">
                    <Trophy className="h-4 w-4 text-[var(--text-tertiary)]" strokeWidth={1.85} />
                    <span>{t.profile.topGenre}</span>
                  </span>
                  <span className="max-w-[180px] truncate font-semibold text-[var(--text-primary)]">
                    {stats.topGenre ? translateGenre(stats.topGenre) : '—'}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={onOpenDriveCollection}
                  className="flex w-full items-center justify-between px-4 py-3 text-[13.5px] text-left hover:bg-[var(--bg-hover)]/60 transition-colors rounded-b-[18px] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2.5 text-[var(--text-secondary)]">
                    <Cloud className="h-4 w-4 text-[var(--accent)]" strokeWidth={1.85} />
                    <span>
                      {isPt ? 'Animes no Drive' : 'Anime in Drive'}
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)] tabular-nums">
                    <span>
                      {driveAvailableAnimeCount}
                      {driveRootFolderName ? ` · ${driveRootFolderName}` : ''}
                    </span>
                    <ChevronRight className="h-3.5 w-3.5 text-[var(--text-tertiary)]" />
                  </span>
                </button>
              </div>
            </section>

            {/* Milestones (Apple Fitness Awards / Replay style — calm monochrome + Apple Blue) */}
            {milestones.current.length > 0 && (
              <section
                aria-label={isPt ? 'Marcos da biblioteca' : 'Library Milestones'}
                data-testid="profile-milestones-section"
                className="space-y-3"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="apple-display text-[18px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                    {isPt ? 'Marcos' : 'Milestones'}
                  </h2>
                  <span className="text-[12.5px] font-medium text-[var(--text-tertiary)] tabular-nums">
                    {milestones.totalUnlocked}{' '}
                    {isPt ? 'alcançados' : 'reached'}
                  </span>
                </div>

                <div className="divide-y divide-[var(--border-hairline)] rounded-[18px] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                  {milestones.current.map((milestone) => (
                    <div
                      key={milestone.id}
                      data-testid={`milestone-item-${milestone.id}`}
                      className="flex items-start gap-3.5 px-4 py-3.5"
                    >
                      <span
                        aria-hidden="true"
                        className="mt-0.5 inline-flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-full bg-[var(--accent)]/10"
                      >
                        {renderMilestoneIcon(milestone.icon)}
                      </span>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-baseline justify-between gap-2">
                          <p className="truncate text-[13.5px] font-semibold text-[var(--text-primary)]">
                            {milestone.title}
                          </p>
                          <span className="shrink-0 text-[11.5px] font-medium text-[var(--text-tertiary)] tabular-nums">
                            {milestone.category} · {milestone.tierLabel}
                          </span>
                        </div>
                        <p className="text-[12.5px] leading-snug text-[var(--text-secondary)]">
                          {milestone.description}
                        </p>
                      </div>
                    </div>
                  ))}

                  {milestones.previous.length > 0 && (
                    <div className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => setShowPreviousMilestones((prev) => !prev)}
                        aria-expanded={showPreviousMilestones}
                        data-testid="toggle-previous-milestones"
                        className="flex w-full items-center justify-between gap-2 py-1 text-[12.5px] font-medium text-[var(--accent)] hover:opacity-85 transition-opacity cursor-pointer"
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
                            <div className="mt-2 space-y-2 border-t border-[var(--border-hairline)] pt-2.5 pb-1">
                              {milestones.previous.map((prev) => (
                                <div
                                  key={prev.id}
                                  className="flex items-baseline justify-between gap-2 text-[12px]"
                                >
                                  <span className="truncate text-[var(--text-secondary)]">
                                    {prev.title}
                                  </span>
                                  <span className="shrink-0 text-[11px] text-[var(--text-tertiary)] tabular-nums">
                                    {prev.category} · {prev.tierLabel}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* Quick Utilities */}
            <section aria-label={isPt ? 'Ações da conta' : 'Account actions'} className="space-y-3">
              <div className="divide-y divide-[var(--border-hairline)] rounded-[18px] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                <button
                  type="button"
                  onClick={onOpenImportExport}
                  className="flex w-full items-center justify-between px-4 py-3 text-[13.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]/60 transition-colors rounded-t-[18px] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <ArrowLeftRight className="h-4 w-4 text-[var(--text-secondary)]" />
                    <span>{t.sidebar.importExport}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 text-[var(--text-tertiary)]" />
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
                  className="flex w-full items-center justify-between px-4 py-3 text-[13.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]/60 transition-colors rounded-b-[18px] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2.5">
                    {theme === 'dark' ? (
                      <Sun className="h-4 w-4 text-[var(--text-secondary)]" />
                    ) : (
                      <Moon className="h-4 w-4 text-[var(--text-secondary)]" />
                    )}
                    <span>
                      {theme === 'dark' ? t.sidebar.lightMode : t.sidebar.darkMode}
                    </span>
                  </span>
                  <span className="text-[12px] text-[var(--text-tertiary)]">
                    {theme === 'dark'
                      ? isPt
                        ? 'Escuro'
                        : 'Dark'
                      : isPt
                        ? 'Claro'
                        : 'Light'}
                  </span>
                </button>
              </div>
            </section>
          </div>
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
      />
    </>
  );
}

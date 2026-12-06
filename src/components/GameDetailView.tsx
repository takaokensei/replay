import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { isImageUrlLoaded, markImageUrlLoaded } from '@/src/lib/image-cache';
import {
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  Heart,
  Image as ImageIcon,
  Link2,
  ListChecks,
  Maximize2,
  Minus,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { GameCover } from '@/src/components/GameCover';
import { GameAchievementsSection } from '@/src/components/GameAchievementsSection';
import { AnimeDetailInsights } from '@/src/components/AnimeDetailInsights';
import { AnimeWatchDriveModal } from '@/src/components/AnimeWatchDriveModal';
import { PlatformPlaytimeChart } from '@/src/components/PlatformPlaytimeChart';
import {
  loadLinkedDriveSource,
  type LinkedDriveSource,
} from '@/src/lib/google-drive';
import { Button } from '@/src/components/ui/button';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '@/src/components/ui/context-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/src/components/ui/select';
import {
  buildApiUrl,
  isTauriRuntime,
  openExternalUrl,
} from '@/src/lib/api';
import {
  buildSteamHeroUrl,
  extractSteamAppId,
  formatMalScore,
  GAME_STATUS_LIST,
  getItemMediaType,
  STATUS_META,
  type AnimeDetailsPayload,
  type CatalogGameDetails,
  type GameFormInput,
  type GameGoal,
  type GameItem,
  type GameSession,
  type GameStatus,
} from '@/src/lib/games-logic';
import {
  APPLE_EASE,
  APPLE_SPRING_SNAPPY,
  APPLE_TRANSITION_FAST,
  APPLE_TRANSITION_VIEW,
} from '@/src/lib/motion';
import { cn } from '@/src/lib/utils';
import {
  formatLocalizedDate,
  interpolate,
  translateGenre,
} from '@/src/lib/i18n';
import { useI18n } from '@/src/hooks/useI18n';

interface GameDetailViewProps {
  game: GameItem;
  allGames: GameItem[];
  onUpdate: (
    gameId: number,
    patch: Partial<GameFormInput>
  ) => Promise<GameItem | null>;
  onEdit?: () => void;
  onRequestDelete?: () => void;
}

function copyToClipboard(text: string) {
  try {
    void navigator.clipboard?.writeText(text);
  } catch {
    // Ignore clipboard errors in restricted contexts
  }
}

export function GameDetailView({
  game,
  allGames,
  onUpdate,
  onEdit,
  onRequestDelete,
}: GameDetailViewProps) {
  const { locale, t } = useI18n();
  const isAnime = getItemMediaType(game) === 'anime';
  const statusLabels = isAnime ? t.animeStatuses : t.statuses;
  const [notesDraft, setNotesDraft] = useState(game.notes);
  const [hoursDraft, setHoursDraft] = useState(String(game.hoursPlayed));
  const [episodesDraft, setEpisodesDraft] = useState(
    String(game.episodesWatched ?? 0)
  );
  const [hoverStar, setHoverStar] = useState<number | null>(null);
  const [savingNotes, setSavingNotes] = useState(false);
  const [notesSavedFeedback, setNotesSavedFeedback] = useState(false);

  // Personal Play Diary (Sessions)
  const [sessionNote, setSessionNote] = useState('');
  const [sessionHours, setSessionHours] = useState('1');
  const [addingSession, setAddingSession] = useState(false);

  // Personal Goals Checklist
  const [goalDraft, setGoalDraft] = useState('');
  const [addingGoal, setAddingGoal] = useState(false);

  // Enriched Official Media (Steam for games, AniList/Tenrai for anime)
  const [steamDetails, setSteamDetails] = useState<CatalogGameDetails | null>(null);
  const [animeDetails, setAnimeDetails] = useState<AnimeDetailsPayload | null>(null);
  const [loadingMedia, setLoadingMedia] = useState(false);
  const [heroSrcIndex, setHeroSrcIndex] = useState(0);
  const [heroLoaded, setHeroLoaded] = useState(false);
  const heroImgRef = useRef<HTMLImageElement | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [watchModalOpen, setWatchModalOpen] = useState(false);

  const directAppId = useMemo(
    () => (isAnime ? null : extractSteamAppId(game.coverUrl)),
    [game.coverUrl, isAnime]
  );

  const malId = useMemo(() => {
    if (!isAnime || !game.externalId) return null;
    const match = game.externalId.match(/^mal:(\d+)$/);
    return match ? match[1] : null;
  }, [game.externalId, isAnime]);

  const animeDriveKey = malId ? `mal-${malId}` : `item-${game.id}`;
  const [linkedDriveSource, setLinkedDriveSource] =
    useState<LinkedDriveSource | null>(() =>
      isAnime ? loadLinkedDriveSource(animeDriveKey) : null
    );

  const sameMediaItems = useMemo(
    () =>
      allGames.filter(
        (item) => getItemMediaType(item) === (isAnime ? 'anime' : 'game')
      ),
    [allGames, isAnime]
  );

  // Keep inline draft fields synchronized with external updates
  useEffect(() => {
    setNotesDraft(game.notes);
    setHoursDraft(String(game.hoursPlayed));
    setEpisodesDraft(String(game.episodesWatched ?? 0));
  }, [game.id, game.notes, game.hoursPlayed, game.episodesWatched]);

  // Reset transient modals, lightboxes, and linked Drive source only when switching titles
  useEffect(() => {
    setNotesSavedFeedback(false);
    setSessionNote('');
    setSessionHours('1');
    setGoalDraft('');
    setLightboxIndex(null);
    setWatchModalOpen(false);
    setLinkedDriveSource(
      isAnime ? loadLinkedDriveSource(animeDriveKey) : null
    );
  }, [game.id, isAnime, animeDriveKey]);

  // Fetch rich Steam metadata (games) or AniList/Tenrai banner & studio (anime)
  useEffect(() => {
    setSteamDetails(null);
    setAnimeDetails(null);
    setHeroSrcIndex(0);
    setHeroLoaded(false);

    const controller = new AbortController();

    if (isAnime) {
      setLoadingMedia(false);
      if (!malId) return;

      (async () => {
        try {
          const res = await fetch(buildApiUrl(`/api/anime/details/${malId}`), {
            signal: controller.signal,
          });
          if (res.ok) {
            const data = (await res.json()) as {
              details?: AnimeDetailsPayload;
            };
            if (data.details && !controller.signal.aborted) {
              setAnimeDetails(data.details);
              setHeroSrcIndex(0);
            }
          }
        } catch {
          // Graceful fallback if offline or aborted
        }
      })();

      return () => controller.abort();
    }

    setLoadingMedia(true);

    (async () => {
      try {
        let resolvedAppId = directAppId;

        if (!resolvedAppId && game.title.trim().length >= 2) {
          const searchRes = await fetch(
            buildApiUrl(
              `/api/catalog/search?q=${encodeURIComponent(game.title.trim())}`
            ),
            { signal: controller.signal }
          );
          if (searchRes.ok) {
            const searchData = (await searchRes.json()) as {
              results?: Array<{ appId: number; title: string }>;
            };
            resolvedAppId = searchData.results?.[0]?.appId ?? null;
          }
        }

        if (!resolvedAppId) {
          setLoadingMedia(false);
          return;
        }

        const detailsRes = await fetch(
          buildApiUrl(`/api/catalog/details/${resolvedAppId}`),
          {
            signal: controller.signal,
          }
        );
        if (detailsRes.ok) {
          const data = (await detailsRes.json()) as {
            details?: CatalogGameDetails;
          };
          if (data.details) {
            setSteamDetails(data.details);
          }
        }
      } catch {
        // Silent graceful degradation if offline or aborted
      } finally {
        if (!controller.signal.aborted) {
          setLoadingMedia(false);
        }
      }
    })();

    return () => controller.abort();
  }, [game.id, game.title, directAppId, isAnime, malId]);

  // Lightbox keyboard navigation
  useEffect(() => {
    if (lightboxIndex === null || !steamDetails?.screenshots.length) return;
    const total = steamDetails.screenshots.length;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxIndex(null);
      if (e.key === 'ArrowRight')
        setLightboxIndex((prev) => (prev === null ? null : (prev + 1) % total));
      if (e.key === 'ArrowLeft')
        setLightboxIndex((prev) =>
          prev === null ? null : (prev - 1 + total) % total
        );
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxIndex, steamDetails?.screenshots.length]);

  const hasWideAnimeBanner = Boolean(isAnime && animeDetails?.bannerUrl);

  const heroCandidates = useMemo(() => {
    const list: string[] = [];
    if (isAnime) {
      if (animeDetails?.bannerUrl) {
        list.push(animeDetails.bannerUrl);
      }
      if (
        game.coverUrl &&
        (game.coverUrl.startsWith('https://') || game.coverUrl.startsWith('http://'))
      ) {
        list.push(game.coverUrl);
      }
      return list;
    }
    if (directAppId) list.push(buildSteamHeroUrl(directAppId));
    if (steamDetails?.heroUrl && !list.includes(steamDetails.heroUrl)) {
      list.push(steamDetails.heroUrl);
    }
    if (steamDetails?.screenshots?.[0]?.full) {
      list.push(steamDetails.screenshots[0].full);
    }
    if (steamDetails?.backgroundUrl) {
      list.push(steamDetails.backgroundUrl);
    }
    return list;
  }, [animeDetails?.bannerUrl, directAppId, game.coverUrl, isAnime, steamDetails]);

  const activeHeroUrl = heroCandidates[heroSrcIndex] ?? null;
  const usingWideBanner = !isAnime || (hasWideAnimeBanner && heroSrcIndex === 0);

  const resolvedDeveloper =
    isAnime &&
    animeDetails?.studio &&
    (game.developer === 'MyAnimeList' || game.developer === 'AniList')
      ? animeDetails.studio
      : game.developer;
  const resolvedYear =
    isAnime && animeDetails?.releaseYear ? animeDetails.releaseYear : game.releaseYear;
  const resolvedSummary =
    game.summary || (isAnime ? animeDetails?.summary : steamDetails?.summary) || '';

  useLayoutEffect(() => {
    if (!activeHeroUrl) {
      setHeroLoaded(false);
      return;
    }
    if (isImageUrlLoaded(activeHeroUrl)) {
      setHeroLoaded(true);
      return;
    }
    const img = heroImgRef.current;
    if (img && img.complete && img.naturalWidth > 0 && img.currentSrc === activeHeroUrl) {
      markImageUrlLoaded(activeHeroUrl);
      setHeroLoaded(true);
      return;
    }
    setHeroLoaded(false);
  }, [activeHeroUrl]);

  const notesDirty = notesDraft.trim() !== game.notes.trim();
  const statusInfo = STATUS_META[game.status];
  const sessions = Array.isArray(game.sessions) ? game.sessions : [];
  const goals = Array.isArray(game.goals) ? game.goals : [];
  const completedGoalsCount = goals.filter((g) => g.completed).length;

  const handleStatusChange = async (value: string) => {
    await onUpdate(game.id, { status: value as GameStatus });
  };

  const handleRatingSelect = async (star: number) => {
    const nextRating = game.rating === star ? null : star;
    await onUpdate(game.id, { rating: nextRating });
  };

  const handleHoursCommit = async (nextHours: number) => {
    const clamped = Math.max(0, Math.min(99999, Math.round(nextHours)));
    setHoursDraft(String(clamped));
    if (clamped !== game.hoursPlayed) {
      await onUpdate(game.id, { hoursPlayed: clamped });
    }
  };

  const handleEpisodesCommit = async (nextEpisodes: number) => {
    const resolvedTotal =
      typeof game.totalEpisodes === 'number' && game.totalEpisodes > 0
        ? game.totalEpisodes
        : animeDetails?.totalEpisodes ?? null;
    const maxEpisodes = resolvedTotal ?? 99999;
    const clamped = Math.max(0, Math.min(maxEpisodes, Math.round(nextEpisodes)));
    setEpisodesDraft(String(clamped));
    if (clamped !== (game.episodesWatched ?? 0)) {
      const minutesPerEp = animeDetails?.durationMinutes ?? 24;
      const estimatedHours = Math.round((clamped * minutesPerEp) / 60);
      const nextStatus: GameStatus =
        resolvedTotal && clamped >= resolvedTotal
          ? 'completed'
          : clamped > 0 && game.status === 'wishlist'
            ? 'playing'
            : game.status;
      await onUpdate(game.id, {
        episodesWatched: clamped,
        hoursPlayed: estimatedHours,
        status: nextStatus,
      });
    }
  };

  const handleSaveNotes = async () => {
    setSavingNotes(true);
    try {
      await onUpdate(game.id, { notes: notesDraft.trim() });
      setNotesSavedFeedback(true);
      window.setTimeout(() => setNotesSavedFeedback(false), 2200);
    } finally {
      setSavingNotes(false);
    }
  };

  const handleAddSession = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedNote = sessionNote.trim();
    const parsedHours = Math.max(
      0,
      Math.min(200, Math.round((Number(sessionHours) || 0) * 10) / 10)
    );
    if (!cleanedNote && parsedHours <= 0) return;

    setAddingSession(true);
    try {
      const nextSession: GameSession = {
        id: `s-${Date.now()}`,
        date: new Date().toISOString(),
        hours: parsedHours,
        note: cleanedNote || t.detail.defaultSessionNote,
      };
      const nextSessions = [nextSession, ...sessions];
      const nextTotalHours =
        parsedHours > 0
          ? Math.min(99999, Math.round(game.hoursPlayed + parsedHours))
          : game.hoursPlayed;

      await onUpdate(game.id, {
        sessions: nextSessions,
        hoursPlayed: nextTotalHours,
      });
      setSessionNote('');
      setSessionHours('1');
    } finally {
      setAddingSession(false);
    }
  };

  const handleDeleteSession = async (sessionId: string) => {
    await onUpdate(game.id, {
      sessions: sessions.filter((s) => s.id !== sessionId),
    });
  };

  const handleAddGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = goalDraft.trim();
    if (!text) return;

    setAddingGoal(true);
    try {
      const nextGoal: GameGoal = {
        id: `g-${Date.now()}`,
        text: text.slice(0, 160),
        completed: false,
      };
      await onUpdate(game.id, { goals: [...goals, nextGoal] });
      setGoalDraft('');
    } finally {
      setAddingGoal(false);
    }
  };

  const handleToggleGoal = async (goalId: string) => {
    const nextGoals = goals.map((g) =>
      g.id === goalId ? { ...g, completed: !g.completed } : g
    );
    await onUpdate(game.id, { goals: nextGoals });
  };

  const handleDeleteGoal = async (goalId: string) => {
    await onUpdate(game.id, {
      goals: goals.filter((g) => g.id !== goalId),
    });
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={APPLE_TRANSITION_FAST}
      className="relative w-full pb-28 lg:pb-20"
    >
      {/* Concentric macOS Tahoe Atmospheric Hero Backdrop behind floating Liquid Glass pills */}
      <div className="lg:px-3 lg:pt-3">
        <div
          aria-hidden="true"
          className="relative h-[238px] sm:h-[312px] w-full overflow-hidden bg-[var(--bg-subtle)] lg:rounded-t-[22px]"
        >
        {activeHeroUrl && (
          <img
            ref={heroImgRef}
            src={activeHeroUrl}
            alt=""
            onLoad={() => {
              markImageUrlLoaded(activeHeroUrl);
              setHeroLoaded(true);
            }}
            onError={() => {
              setHeroLoaded(false);
              setHeroSrcIndex((idx) => idx + 1);
            }}
            className={cn(
              'h-full w-full object-cover object-center transition-opacity duration-500 ease-out',
              usingWideBanner ? 'scale-[1.01]' : 'scale-105 blur-md',
              heroLoaded
                ? usingWideBanner
                  ? 'opacity-55 dark:opacity-55'
                  : 'opacity-22 dark:opacity-28'
                : 'opacity-0'
            )}
          />
        )}
        {/* Multi-stop editorial dissolve into canvas for crisp contrast */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, color-mix(in srgb, var(--bg-canvas) 12%, transparent) 0%, color-mix(in srgb, var(--bg-canvas) 38%, transparent) 46%, color-mix(in srgb, var(--bg-canvas) 88%, transparent) 82%, var(--bg-canvas) 100%)',
          }}
        />
        </div>
      </div>

      {/* Main Content Container overlapping the hero dissolve cleanly */}
      <div className="relative z-10 mx-auto w-full max-w-[1060px] -mt-[118px] sm:-mt-[158px] px-4 sm:px-8 space-y-8 sm:space-y-10">
        {/* Top Hero Split: Shared-Element Artwork + Core Identity */}
        <div className="grid grid-cols-1 md:grid-cols-[232px_1fr] gap-6 md:gap-7 lg:gap-11 items-start">
          <div className="mx-auto w-full max-w-[178px] sm:max-w-[232px] md:mx-0 space-y-3.5">
            <ContextMenu>
              <ContextMenuTrigger asChild>
                <div className="rounded-[18px]">
                  <GameCover
                    layoutId={`game-cover-${game.id}`}
                    title={game.title}
                    developer={game.developer}
                    releaseYear={game.releaseYear}
                    coverUrl={game.coverUrl}
                    accentTone={game.accentTone}
                    className="rounded-[18px] shadow-[0_18px_42px_rgba(0,0,0,0.18)] dark:shadow-[0_22px_50px_rgba(0,0,0,0.6)]"
                  />
                </div>
              </ContextMenuTrigger>

              <ContextMenuContent
                aria-label={interpolate(t.detail.coverOptionsAria, {
                  title: game.title,
                })}
              >
                {onEdit && (
                  <ContextMenuItem onSelect={onEdit}>
                    <Pencil
                      className="h-3.5 w-3.5 shrink-0 opacity-80"
                      strokeWidth={1.85}
                    />
                    <span>{t.toolbar.editDetails}</span>
                  </ContextMenuItem>
                )}

                <ContextMenuItem
                  onSelect={() =>
                    void onUpdate(game.id, { isFavorite: !game.isFavorite })
                  }
                >
                  <Heart
                    className={cn(
                      'h-3.5 w-3.5 shrink-0 opacity-80',
                      game.isFavorite && 'fill-current'
                    )}
                    strokeWidth={1.85}
                  />
                  <span>
                    {game.isFavorite
                      ? t.toolbar.removeFromFavorites
                      : t.toolbar.addToFavorites}
                  </span>
                </ContextMenuItem>

                <ContextMenuSub>
                  <ContextMenuSubTrigger>
                    <Sparkles
                      className="h-3.5 w-3.5 shrink-0 opacity-80"
                      strokeWidth={1.85}
                    />
                    <span>{t.gameActions.changeStatus}</span>
                  </ContextMenuSubTrigger>
                  <ContextMenuSubContent>
                    <ContextMenuRadioGroup
                      value={game.status}
                      onValueChange={(value) => void handleStatusChange(value)}
                    >
                      {GAME_STATUS_LIST.map((status) => (
                        <ContextMenuRadioItem key={status} value={status}>
                          <span
                            aria-hidden="true"
                            className={cn(
                              'h-1.5 w-1.5 rounded-full shrink-0',
                              STATUS_META[status].dotClass
                            )}
                          />
                          <span>{statusLabels[status].label}</span>
                        </ContextMenuRadioItem>
                      ))}
                    </ContextMenuRadioGroup>
                  </ContextMenuSubContent>
                </ContextMenuSub>

                <ContextMenuItem
                  onSelect={() =>
                    void (isAnime
                      ? handleEpisodesCommit((game.episodesWatched ?? 0) + 1)
                      : handleHoursCommit(game.hoursPlayed + 1))
                  }
                >
                  <Clock
                    className="h-3.5 w-3.5 shrink-0 opacity-80"
                    strokeWidth={1.85}
                  />
                  <span>
                    {isAnime ? t.media.addOneEpisode : t.gameActions.addOneHour}
                  </span>
                </ContextMenuItem>

                <ContextMenuSeparator />

                <ContextMenuItem onSelect={() => copyToClipboard(game.title)}>
                  <Copy
                    className="h-3.5 w-3.5 shrink-0 opacity-80"
                    strokeWidth={1.85}
                  />
                  <span>{t.gameActions.copyTitle}</span>
                </ContextMenuItem>

                {onRequestDelete && (
                  <>
                    <ContextMenuSeparator />
                    <ContextMenuItem destructive onSelect={onRequestDelete}>
                      <Trash2
                        className="h-3.5 w-3.5 shrink-0"
                        strokeWidth={1.85}
                      />
                      <span>
                        {isAnime ? t.media.deleteAnime : t.toolbar.deleteGame}
                      </span>
                    </ContextMenuItem>
                  </>
                )}
              </ContextMenuContent>
            </ContextMenu>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.26, delay: 0.04, ease: APPLE_EASE }}
            className="min-w-0 md:pt-12 space-y-6"
          >
            <div className="space-y-2 text-center md:text-left">
              <p className="text-[13px] font-medium text-[var(--text-secondary)]">
                <span>{resolvedDeveloper}</span>
                <span
                  aria-hidden="true"
                  className="mx-2 text-[var(--text-tertiary)]"
                >
                  ·
                </span>
                <span className="tabular-nums">{resolvedYear}</span>
                {!isAnime && steamDetails?.metacriticScore ? (
                  <>
                    <span
                      aria-hidden="true"
                      className="mx-2 text-[var(--text-tertiary)]"
                    >
                      ·
                    </span>
                    <span className="tabular-nums text-[var(--text-secondary)]">
                      Metacritic {steamDetails.metacriticScore}
                    </span>
                  </>
                ) : isAnime && formatMalScore(animeDetails?.malScore) ? (
                  <>
                    <span
                      aria-hidden="true"
                      className="mx-2 text-[var(--text-tertiary)]"
                    >
                      ·
                    </span>
                    <span
                      data-testid="anime-mal-score"
                      className="tabular-nums text-[var(--text-secondary)]"
                    >
                      MAL {formatMalScore(animeDetails?.malScore)}
                    </span>
                  </>
                ) : null}
              </p>

              <h1 className="apple-display text-[28px] sm:text-[38px] font-semibold leading-[1.1] text-[var(--text-primary)]">
                {game.title}
              </h1>

              {isAnime &&
                animeDetails?.nativeTitle &&
                animeDetails.nativeTitle !== game.title && (
                  <p className="text-[13.5px] text-[var(--text-tertiary)]">
                    {animeDetails.nativeTitle}
                  </p>
                )}

              <p className="text-[14px] text-[var(--text-secondary)]">
                <span>{game.platform}</span>
                <span
                  aria-hidden="true"
                  className="mx-2 text-[var(--text-tertiary)]"
                >
                  ·
                </span>
                <span>{translateGenre(game.genre, locale)}</span>
                <span
                  aria-hidden="true"
                  className="mx-2 text-[var(--text-tertiary)]"
                >
                  ·
                </span>
                <span className={cn('font-medium', statusInfo.textClass)}>
                  {statusLabels[game.status].label}
                </span>
              </p>
            </div>

            {resolvedSummary && (
              <p className="mx-auto md:mx-0 max-w-[64ch] text-center md:text-left text-[15px] leading-[1.6] text-[var(--text-secondary)]">
                {resolvedSummary}
              </p>
            )}

            {isAnime && (
              <div className="flex flex-wrap items-center justify-center md:justify-start gap-3">
                <Button
                  type="button"
                  variant="primary"
                  onClick={() => setWatchModalOpen(true)}
                  data-testid="anime-watch-button"
                  className="h-10 px-5 text-[14px] font-medium"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>
                    {linkedDriveSource &&
                    (game.totalEpisodes === null ||
                      game.totalEpisodes === undefined ||
                      (game.episodesWatched ?? 0) < game.totalEpisodes)
                      ? interpolate(t.driveWatch.watchEpisodeButton, {
                          episode: (game.episodesWatched ?? 0) + 1,
                        })
                      : t.driveWatch.watchButton}
                  </span>
                </Button>

                {linkedDriveSource && (
                  <span className="text-[12.5px] text-[var(--text-tertiary)] truncate max-w-[260px]">
                    {interpolate(t.driveWatch.linkedToDriveCaption, {
                      name: linkedDriveSource.name,
                    })}
                  </span>
                )}
              </div>
            )}

            <hr className="border-0 border-t border-[var(--border-hairline)]" />

            {/* Interactive Tracking Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
              {/* Status */}
              <div className="space-y-2">
                <label
                  htmlFor="detail-status-select"
                  className="block text-[12px] font-medium text-[var(--text-secondary)]"
                >
                  {t.detail.libraryStatus}
                </label>
                <Select value={game.status} onValueChange={handleStatusChange}>
                  <SelectTrigger
                    id="detail-status-select"
                    aria-label={
                      isAnime ? t.media.animeStatusAria : t.detail.gameStatusAria
                    }
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {GAME_STATUS_LIST.map((status) => (
                      <SelectItem key={status} value={status}>
                        {statusLabels[status].label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Rating */}
              <div className="space-y-2">
                <span className="block text-[12px] font-medium text-[var(--text-secondary)]">
                  {t.detail.yourRating}
                </span>
                <div
                  className="flex h-9 items-center gap-0.5"
                  role="group"
                  aria-label={t.detail.ratingGroupAria}
                  onMouseLeave={() => setHoverStar(null)}
                >
                  {[1, 2, 3, 4, 5].map((star) => {
                    const activeValue = hoverStar ?? game.rating ?? 0;
                    const filled = activeValue >= star;
                    return (
                      <motion.button
                        key={star}
                        type="button"
                        whileHover={{ scale: 1.14 }}
                        whileTap={{ scale: 0.88 }}
                        transition={APPLE_SPRING_SNAPPY}
                        onMouseEnter={() => setHoverStar(star)}
                        onClick={() => handleRatingSelect(star)}
                        aria-label={interpolate(t.detail.rateWith, {
                          count: star,
                          unit:
                            star === 1
                              ? t.gameActions.starsSingular
                              : t.gameActions.starsPlural,
                        })}
                        aria-pressed={game.rating === star}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                      >
                        <Star
                          className={cn(
                            'h-[18px] w-[18px] transition-colors duration-150',
                            filled
                              ? 'fill-[var(--favorite)] text-[var(--favorite)]'
                              : 'text-[var(--text-tertiary)]'
                          )}
                          strokeWidth={1.7}
                        />
                      </motion.button>
                    );
                  })}
                  {game.rating !== null && (
                    <span className="ml-1.5 text-[12.5px] font-medium text-[var(--text-secondary)] tabular-nums">
                      {game.rating}/5
                    </span>
                  )}
                </div>
              </div>

              {/* Hours Played (Games) or Episodes Watched (Anime) */}
              {isAnime ? (
                <div className="space-y-2">
                  <label
                    htmlFor="detail-episodes-input"
                    className="block text-[12px] font-medium text-[var(--text-secondary)]"
                  >
                    {t.media.episodeCountLabel}
                  </label>
                  <div className="flex h-9 items-center rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1">
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.86 }}
                      onClick={() =>
                        void handleEpisodesCommit((game.episodesWatched ?? 0) - 1)
                      }
                      aria-label={t.media.decreaseEpisode}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </motion.button>
                    <div className="flex flex-1 items-center justify-center gap-1">
                      <input
                        id="detail-episodes-input"
                        type="number"
                        min={0}
                        max={game.totalEpisodes ?? 99999}
                        value={episodesDraft}
                        onChange={(e) => setEpisodesDraft(e.target.value)}
                        onBlur={() => {
                          const parsed = Number(episodesDraft);
                          if (Number.isFinite(parsed)) {
                            void handleEpisodesCommit(parsed);
                          } else {
                            setEpisodesDraft(String(game.episodesWatched ?? 0));
                          }
                        }}
                        className="w-11 bg-transparent text-center text-[13px] font-medium text-[var(--text-primary)] tabular-nums focus:outline-none"
                      />
                      <span className="text-[12px] text-[var(--text-tertiary)] tabular-nums">
                        {game.totalEpisodes
                          ? `/ ${game.totalEpisodes} ${t.media.episodesShort}`
                          : t.media.episodesShort}
                      </span>
                    </div>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.86 }}
                      onClick={() =>
                        void handleEpisodesCommit((game.episodesWatched ?? 0) + 1)
                      }
                      aria-label={t.media.increaseEpisode}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </motion.button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <label
                    htmlFor="detail-hours-input"
                    className="block text-[12px] font-medium text-[var(--text-secondary)]"
                  >
                    {t.detail.playtimeHours}
                  </label>
                  <div className="flex h-9 items-center rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1">
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.86 }}
                      onClick={() => handleHoursCommit(game.hoursPlayed - 1)}
                      aria-label={t.detail.decreaseHour}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </motion.button>
                    <div className="flex flex-1 items-center justify-center gap-1">
                      <input
                        id="detail-hours-input"
                        type="number"
                        min={0}
                        max={99999}
                        value={hoursDraft}
                        onChange={(e) => setHoursDraft(e.target.value)}
                        onBlur={() => {
                          const parsed = Number(hoursDraft);
                          if (Number.isFinite(parsed)) {
                            void handleHoursCommit(parsed);
                          } else {
                            setHoursDraft(String(game.hoursPlayed));
                          }
                        }}
                        className="w-12 bg-transparent text-center text-[13px] font-medium text-[var(--text-primary)] tabular-nums focus:outline-none"
                      />
                      <span className="text-[12px] text-[var(--text-tertiary)]">
                        h
                      </span>
                    </div>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.86 }}
                      onClick={() => handleHoursCommit(game.hoursPlayed + 1)}
                      aria-label={t.detail.increaseHour}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </motion.button>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </div>

        <hr className="border-0 border-t border-[var(--border-hairline)]" />

        {/* Two-Column Personal Editorial Workspace */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, delay: 0.08, ease: APPLE_EASE }}
          className="grid grid-cols-1 lg:grid-cols-[1fr_300px] gap-10 lg:gap-12 items-start"
        >
          {/* Left Main Column: Personal Diary, Notes & Official Media */}
          <div className="min-w-0 space-y-10">
            {/* 1. Imported Achievements & Trophies (Games only — shown when imported from Steam, PSN, Xbox, etc.) */}
            {!isAnime && (
              <GameAchievementsSection achievements={game.achievements ?? []} />
            )}

            {/* 2. Games: Playtime by Platform Bar Chart | Anime: Episode Progress, Runtime & Main Cast */}
            {isAnime ? (
              <AnimeDetailInsights
                anime={game}
                animeDetails={animeDetails}
                onSetEpisodes={handleEpisodesCommit}
              />
            ) : (
              <PlatformPlaytimeChart
                games={sameMediaItems}
                currentPlatform={game.platform}
                mediaType="game"
              />
            )}

            {/* 3. Personal Play Diary (Sessions — Games only) */}
            {!isAnime && (
            <section aria-labelledby="diary-heading" className="space-y-4">
              <div className="flex items-baseline justify-between gap-4">
                <div className="flex items-center gap-2">
                  <BookOpen
                    className="h-4 w-4 text-[var(--text-secondary)]"
                    strokeWidth={1.85}
                  />
                  <h2
                    id="diary-heading"
                    className="apple-display text-[18px] font-semibold text-[var(--text-primary)]"
                  >
                    {t.detail.playDiaryTitle}
                  </h2>
                </div>
                {sessions.length > 0 && (
                  <span className="text-[12.5px] text-[var(--text-tertiary)] tabular-nums">
                    {sessions.length}{' '}
                    {sessions.length === 1
                      ? t.detail.recordSingular
                      : t.detail.recordPlural}
                  </span>
                )}
              </div>

              <form
                onSubmit={handleAddSession}
                className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 p-3.5 space-y-3"
              >
                <input
                  id="session-note-input"
                  type="text"
                  value={sessionNote}
                  onChange={(e) => setSessionNote(e.target.value)}
                  placeholder={
                    isAnime
                      ? t.detail.animeDiaryPlaceholder
                      : t.detail.diaryPlaceholder
                  }
                  aria-label={t.detail.diaryInputAria}
                  maxLength={400}
                  className="w-full bg-transparent text-[16px] sm:text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]">
                  <div className="flex items-center gap-2 text-[12.5px] text-[var(--text-secondary)]">
                    <Clock className="h-3.5 w-3.5 text-[var(--text-tertiary)]" />
                    <label htmlFor="session-hours-input" className="sr-only">
                      {t.detail.sessionDurationAria}
                    </label>
                    <input
                      id="session-hours-input"
                      type="number"
                      min={0}
                      max={48}
                      step={0.5}
                      value={sessionHours}
                      onChange={(e) => setSessionHours(e.target.value)}
                      className="h-7 w-14 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-center text-[12.5px] font-medium text-[var(--text-primary)] tabular-nums"
                    />
                    <span className="text-[12px] text-[var(--text-tertiary)]">
                      {t.detail.hoursAddedHint}
                    </span>
                  </div>
                  <Button
                    type="submit"
                    variant="secondary"
                    size="sm"
                    disabled={
                      addingSession ||
                      (!sessionNote.trim() && (Number(sessionHours) || 0) <= 0)
                    }
                    className="h-8 px-3"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{t.detail.logSession}</span>
                  </Button>
                </div>
              </form>

              {sessions.length === 0 ? (
                <p className="text-[13.5px] text-[var(--text-tertiary)] px-1">
                  {isAnime
                    ? t.detail.animeNoSessionsYet
                    : t.detail.noSessionsYet}
                </p>
              ) : (
                <ol className="divide-y divide-[var(--border-hairline)] border-t border-b border-[var(--border-hairline)]">
                  <AnimatePresence initial={false}>
                    {sessions.map((entry) => (
                      <motion.li
                        key={entry.id}
                        initial={{ opacity: 0, y: -6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.2, ease: APPLE_EASE }}
                      >
                        <ContextMenu>
                          <ContextMenuTrigger asChild>
                            <div className="group flex items-start justify-between gap-4 py-3.5">
                              <div className="min-w-0 space-y-1">
                                <div className="flex items-center gap-2 text-[12px] text-[var(--text-tertiary)] tabular-nums">
                                  <span>
                                    {formatLocalizedDate(entry.date, locale, 'short')}
                                  </span>
                                  {entry.hours > 0 && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-medium text-[var(--text-secondary)]">
                                        +{entry.hours}h
                                      </span>
                                    </>
                                  )}
                                </div>
                                <p className="text-[14px] leading-[1.55] text-[var(--text-primary)]">
                                  {entry.note}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => void handleDeleteSession(entry.id)}
                                aria-label={t.detail.removeSessionAria}
                                className="opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--danger)] transition-all cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </ContextMenuTrigger>

                          <ContextMenuContent aria-label={t.detail.sessionOptionsAria}>
                            <ContextMenuItem
                              onSelect={() => copyToClipboard(entry.note)}
                            >
                              <Copy
                                className="h-3.5 w-3.5 shrink-0 opacity-80"
                                strokeWidth={1.85}
                              />
                              <span>{t.detail.copyEntry}</span>
                            </ContextMenuItem>
                            <ContextMenuSeparator />
                            <ContextMenuItem
                              destructive
                              onSelect={() => void handleDeleteSession(entry.id)}
                            >
                              <Trash2
                                className="h-3.5 w-3.5 shrink-0"
                                strokeWidth={1.85}
                              />
                              <span>{t.detail.removeEntry}</span>
                            </ContextMenuItem>
                          </ContextMenuContent>
                        </ContextMenu>
                      </motion.li>
                    ))}
                  </AnimatePresence>
                </ol>
              )}
            </section>
            )}

            {/* 4. Personal Notes */}
            <section
              aria-labelledby="personal-notes-heading"
              className="space-y-3"
            >
              <div className="flex items-center justify-between gap-4 min-h-[32px]">
                <h2
                  id="personal-notes-heading"
                  className="apple-display text-[18px] font-semibold text-[var(--text-primary)]"
                >
                  {t.detail.personalNotesTitle}
                </h2>

                <div className="flex items-center gap-2">
                  <AnimatePresence mode="wait">
                    {notesSavedFeedback && !notesDirty && (
                      <motion.span
                        key="saved-badge"
                        initial={{ opacity: 0, y: 4, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -3 }}
                        transition={APPLE_TRANSITION_FAST}
                        className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#248A3D] dark:text-[#30D158]"
                      >
                        <Check className="h-3.5 w-3.5" />
                        {t.detail.notesSaved}
                      </motion.span>
                    )}
                    {notesDirty && (
                      <motion.div
                        key="save-btn"
                        initial={{ opacity: 0, scale: 0.94 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.94 }}
                        transition={APPLE_TRANSITION_FAST}
                      >
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          onClick={handleSaveNotes}
                          disabled={savingNotes}
                        >
                          {savingNotes ? t.detail.saving : t.detail.saveNotes}
                        </Button>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>

              <textarea
                id="detail-notes-textarea"
                aria-label={
                  isAnime
                    ? t.media.animeNotesTextareaAria
                    : t.detail.notesTextareaAria
                }
                value={notesDraft}
                onChange={(e) => setNotesDraft(e.target.value)}
                rows={5}
                placeholder={
                  isAnime
                    ? t.detail.animeNotesPlaceholder
                    : t.detail.notesPlaceholder
                }
                className="w-full resize-y rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 p-4 text-[16px] sm:text-[14.5px] leading-[1.65] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] transition-colors focus:bg-[var(--bg-surface)] focus:border-[var(--accent)]"
              />
            </section>

            {/* 5. Official Gallery (Steam Screenshots) */}
            {(loadingMedia || (steamDetails?.screenshots?.length ?? 0) > 0) && (
              <section aria-labelledby="gallery-heading" className="space-y-3.5">
                <div className="flex items-center gap-2">
                  <ImageIcon
                    className="h-4 w-4 text-[var(--text-secondary)]"
                    strokeWidth={1.85}
                  />
                  <h2
                    id="gallery-heading"
                    className="apple-display text-[18px] font-semibold text-[var(--text-primary)]"
                  >
                    {t.detail.officialGalleryTitle}
                  </h2>
                </div>

                {loadingMedia && !steamDetails ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {[0, 1, 2].map((i) => (
                      <div
                        key={i}
                        className="aspect-video rounded-xl bg-[var(--bg-subtle)] animate-pulse"
                      />
                    ))}
                  </div>
                ) : steamDetails?.screenshots?.length ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {steamDetails.screenshots.map((shot, idx) => (
                      <ContextMenu key={shot.id}>
                        <ContextMenuTrigger asChild>
                          <motion.button
                            type="button"
                            whileHover={{ scale: 1.02 }}
                            whileTap={{ scale: 0.985 }}
                            transition={APPLE_SPRING_SNAPPY}
                            onClick={() => setLightboxIndex(idx)}
                            aria-label={`${t.detail.enlargeShot} ${idx + 1}`}
                            className="group relative aspect-video overflow-hidden rounded-xl bg-[var(--bg-subtle)] ring-1 ring-inset ring-[var(--cover-ring)] cursor-pointer"
                          >
                            <img
                              src={shot.thumbnail}
                              alt={`${game.title} screenshot ${idx + 1}`}
                              loading="lazy"
                              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                            />
                          </motion.button>
                        </ContextMenuTrigger>

                        <ContextMenuContent aria-label={t.detail.officialGalleryTitle}>
                          <ContextMenuItem
                            onSelect={() => setLightboxIndex(idx)}
                          >
                            <Maximize2
                              className="h-3.5 w-3.5 shrink-0 opacity-80"
                              strokeWidth={1.85}
                            />
                            <span>{t.detail.enlargeShot}</span>
                          </ContextMenuItem>
                          <ContextMenuItem
                            onSelect={() => copyToClipboard(shot.full)}
                          >
                            <Link2
                              className="h-3.5 w-3.5 shrink-0 opacity-80"
                              strokeWidth={1.85}
                            />
                            <span>{t.detail.copyShotLink}</span>
                          </ContextMenuItem>
                        </ContextMenuContent>
                      </ContextMenu>
                    ))}
                  </div>
                ) : null}
              </section>
            )}
          </div>

          {/* Right Quiet Sidebar Column: Personal Goals (Games only) + Apple Technical Info Table */}
          <aside className="space-y-8">
            {/* Personal Goals (Playthrough Checklist — Games only) */}
            {!isAnime && (
            <section aria-labelledby="goals-heading" className="space-y-3.5">
              <div className="flex items-baseline justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ListChecks
                    className="h-4 w-4 text-[var(--text-secondary)]"
                    strokeWidth={1.85}
                  />
                  <h2
                    id="goals-heading"
                    className="apple-display text-[16px] font-semibold text-[var(--text-primary)]"
                  >
                    {t.detail.personalGoalsTitle}
                  </h2>
                </div>
                {goals.length > 0 && (
                  <span className="text-[12px] text-[var(--text-tertiary)] tabular-nums">
                    {completedGoalsCount}/{goals.length}
                  </span>
                )}
              </div>

              <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/55 p-3.5 space-y-3">
                {goals.length > 0 && (
                  <ul className="space-y-1.5">
                    <AnimatePresence initial={false}>
                      {goals.map((goal) => (
                        <motion.li
                          key={goal.id}
                          initial={{ opacity: 0, y: -4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.16, ease: APPLE_EASE }}
                        >
                          <ContextMenu>
                            <ContextMenuTrigger asChild>
                              <div className="group flex items-start gap-2.5 rounded-lg py-1">
                                <motion.button
                                  type="button"
                                  whileTap={{ scale: 0.85 }}
                                  onClick={() => void handleToggleGoal(goal.id)}
                                  aria-pressed={goal.completed}
                                  aria-label={
                                    goal.completed
                                      ? `${t.detail.uncheckGoal}: ${goal.text}`
                                      : `${t.detail.completeGoal}: ${goal.text}`
                                  }
                                  className={cn(
                                    'mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border transition-colors cursor-pointer',
                                    goal.completed
                                      ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                                      : 'border-[var(--border-strong)] bg-[var(--bg-surface)] hover:border-[var(--accent)]'
                                  )}
                                >
                                  {goal.completed && (
                                    <Check className="h-3 w-3" strokeWidth={2.6} />
                                  )}
                                </motion.button>
                                <span
                                  className={cn(
                                    'flex-1 text-[13.5px] leading-[1.4] transition-colors',
                                    goal.completed
                                      ? 'line-through text-[var(--text-tertiary)]'
                                      : 'text-[var(--text-primary)]'
                                  )}
                                >
                                  {goal.text}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteGoal(goal.id)}
                                  aria-label={`${t.detail.removeGoal}: ${goal.text}`}
                                  className="opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 inline-flex h-7 w-7 sm:h-6 sm:w-6 shrink-0 items-center justify-center rounded-md text-[var(--text-tertiary)] hover:text-[var(--danger)] transition-opacity cursor-pointer"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </ContextMenuTrigger>

                            <ContextMenuContent aria-label={t.detail.goalOptionsAria}>
                              <ContextMenuItem
                                onSelect={() => void handleToggleGoal(goal.id)}
                              >
                                {goal.completed ? (
                                  <RotateCcw
                                    className="h-3.5 w-3.5 shrink-0 opacity-80"
                                    strokeWidth={1.85}
                                  />
                                ) : (
                                  <Check
                                    className="h-3.5 w-3.5 shrink-0 opacity-80"
                                    strokeWidth={2}
                                  />
                                )}
                                <span>
                                  {goal.completed
                                    ? t.detail.reopenGoal
                                    : t.detail.completeGoal}
                                </span>
                              </ContextMenuItem>
                              <ContextMenuItem
                                onSelect={() => copyToClipboard(goal.text)}
                              >
                                <Copy
                                  className="h-3.5 w-3.5 shrink-0 opacity-80"
                                  strokeWidth={1.85}
                                />
                                <span>{t.detail.copyGoal}</span>
                              </ContextMenuItem>
                              <ContextMenuSeparator />
                              <ContextMenuItem
                                destructive
                                onSelect={() => void handleDeleteGoal(goal.id)}
                              >
                                <Trash2
                                  className="h-3.5 w-3.5 shrink-0"
                                  strokeWidth={1.85}
                                />
                                <span>{t.detail.removeGoal}</span>
                              </ContextMenuItem>
                            </ContextMenuContent>
                          </ContextMenu>
                        </motion.li>
                      ))}
                    </AnimatePresence>
                  </ul>
                )}

                <form onSubmit={handleAddGoal} className="flex items-center gap-2">
                  <input
                    id="new-goal-input"
                    type="text"
                    value={goalDraft}
                    onChange={(e) => setGoalDraft(e.target.value)}
                    placeholder={t.detail.addGoalPlaceholder}
                    aria-label={t.detail.addGoalAria}
                    maxLength={160}
                    className="h-9 sm:h-8 flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[16px] sm:text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent)]"
                  />
                  <Button
                    type="submit"
                    variant="secondary"
                    size="icon"
                    disabled={addingGoal || !goalDraft.trim()}
                    aria-label={t.detail.saveGoalAria}
                    className="h-8 w-8 shrink-0"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </Button>
                </form>
              </div>
            </section>
            )}

            {/* Technical Information Table */}
            <section aria-labelledby="specs-heading" className="space-y-3">
              <h2
                id="specs-heading"
                className="apple-display text-[16px] font-semibold text-[var(--text-primary)]"
              >
                {t.detail.informationTitle}
              </h2>

              <dl className="divide-y divide-[var(--border-hairline)] border-t border-b border-[var(--border-hairline)] text-[13px]">
                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <dt className="shrink-0 whitespace-nowrap text-[var(--text-tertiary)]">
                    {isAnime ? t.media.studioLabel : t.detail.developer}
                  </dt>
                  <dd className="text-right font-medium text-[var(--text-primary)]">
                    {resolvedDeveloper}
                  </dd>
                </div>

                {steamDetails?.publishers?.length ? (
                  <div className="flex items-baseline justify-between gap-4 py-2.5">
                    <dt className="shrink-0 whitespace-nowrap text-[var(--text-tertiary)]">
                      {t.detail.publisher}
                    </dt>
                    <dd className="text-right text-[var(--text-primary)]">
                      {steamDetails.publishers.join(', ')}
                    </dd>
                  </div>
                ) : null}

                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <dt className="shrink-0 whitespace-nowrap text-[var(--text-tertiary)]">
                    {t.detail.release}
                  </dt>
                  <dd className="text-right tabular-nums text-[var(--text-primary)]">
                    {!isAnime && steamDetails?.releaseDate
                      ? steamDetails.releaseDate
                      : resolvedYear}
                  </dd>
                </div>

                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <dt className="shrink-0 whitespace-nowrap text-[var(--text-tertiary)]">
                    {isAnime ? t.media.serviceLabel : t.detail.platform}
                  </dt>
                  <dd className="text-right text-[var(--text-primary)]">
                    {game.platform}
                  </dd>
                </div>

                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <dt className="shrink-0 whitespace-nowrap text-[var(--text-tertiary)]">
                    {t.detail.genre}
                  </dt>
                  <dd className="text-right text-[var(--text-primary)]">
                    {translateGenre(game.genre, locale)}
                  </dd>
                </div>

                {isAnime && (
                  <div className="flex items-baseline justify-between gap-4 py-2.5">
                    <dt className="shrink-0 whitespace-nowrap text-[var(--text-tertiary)]">
                      {t.media.episodeCountLabel}
                    </dt>
                    <dd className="text-right tabular-nums text-[var(--text-primary)]">
                      {game.totalEpisodes || animeDetails?.totalEpisodes
                        ? interpolate(t.media.episodesProgress, {
                            watched: game.episodesWatched ?? 0,
                            total:
                              game.totalEpisodes ||
                              animeDetails?.totalEpisodes ||
                              0,
                          })
                        : `${game.episodesWatched ?? 0} ${t.media.episodesShort}`}
                    </dd>
                  </div>
                )}

                {isAnime && animeDetails?.season && (
                  <div className="flex items-baseline justify-between gap-4 py-2.5">
                    <dt className="shrink-0 whitespace-nowrap text-[var(--text-tertiary)]">
                      {t.animeInsights.seasonLabel}
                    </dt>
                    <dd className="text-right tabular-nums text-[var(--text-primary)]">
                      {`${
                        t.animeInsights.seasons[
                          animeDetails.season as keyof typeof t.animeInsights.seasons
                        ] ?? animeDetails.season
                      } ${resolvedYear}`}
                    </dd>
                  </div>
                )}

                {isAnime && animeDetails?.format && (
                  <div className="flex items-baseline justify-between gap-4 py-2.5">
                    <dt className="shrink-0 whitespace-nowrap text-[var(--text-tertiary)]">
                      {t.animeInsights.formatLabel}
                    </dt>
                    <dd className="text-right text-[var(--text-primary)]">
                      {t.animeInsights.formats[
                        animeDetails.format as keyof typeof t.animeInsights.formats
                      ] ?? animeDetails.format}
                    </dd>
                  </div>
                )}

                {isAnime && animeDetails?.sourceMaterial && (
                  <div className="flex items-baseline justify-between gap-4 py-2.5">
                    <dt className="shrink-0 whitespace-nowrap text-[var(--text-tertiary)]">
                      {t.animeInsights.sourceLabel}
                    </dt>
                    <dd className="text-right text-[var(--text-primary)]">
                      {t.animeInsights.sources[
                        animeDetails.sourceMaterial as keyof typeof t.animeInsights.sources
                      ] ?? animeDetails.sourceMaterial}
                    </dd>
                  </div>
                )}

                {isAnime && animeDetails?.durationMinutes && (
                  <div className="flex items-baseline justify-between gap-4 py-2.5">
                    <dt className="shrink-0 whitespace-nowrap text-[var(--text-tertiary)]">
                      {t.animeInsights.durationLabel}
                    </dt>
                    <dd className="text-right tabular-nums text-[var(--text-primary)]">
                      {interpolate(t.animeInsights.perEpisodeCaption, {
                        minutes: animeDetails.durationMinutes,
                      })}
                    </dd>
                  </div>
                )}

                {steamDetails?.categories?.length ? (
                  <div className="flex items-baseline justify-between gap-4 py-2.5">
                    <dt className="shrink-0 whitespace-nowrap text-[var(--text-tertiary)]">
                      {t.detail.modes}
                    </dt>
                    <dd className="text-right text-[var(--text-primary)]">
                      {steamDetails.categories.slice(0, 3).join(' · ')}
                    </dd>
                  </div>
                ) : null}

                {steamDetails?.achievementsTotal ? (
                  <div className="flex items-baseline justify-between gap-4 py-2.5">
                    <dt className="shrink-0 whitespace-nowrap text-[var(--text-tertiary)]">
                      {t.detail.achievementsLabel}
                    </dt>
                    <dd className="text-right tabular-nums text-[var(--text-primary)]">
                      {steamDetails.achievementsTotal} {t.detail.onSteam}
                    </dd>
                  </div>
                ) : null}

                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <dt className="shrink-0 whitespace-nowrap text-[var(--text-tertiary)]">
                    {t.detail.updated}
                  </dt>
                  <dd className="text-right text-[var(--text-secondary)]">
                    {formatLocalizedDate(game.updatedAt, locale, 'long')}
                  </dd>
                </div>
              </dl>

              {!isAnime && steamDetails?.storeUrl && (
                <a
                  href={steamDetails.storeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => {
                    if (isTauriRuntime() && steamDetails.storeUrl) {
                      e.preventDefault();
                      void openExternalUrl(steamDetails.storeUrl);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--accent)] hover:underline"
                >
                  <span>{t.detail.viewOnSteam}</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}

              {isAnime && malId && (
                <a
                  href={`https://myanimelist.net/anime/${malId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => {
                    if (isTauriRuntime()) {
                      e.preventDefault();
                      void openExternalUrl(`https://myanimelist.net/anime/${malId}`);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--accent)] hover:underline"
                >
                  <span>{t.media.viewOnMal}</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </section>
          </aside>
        </motion.div>
      </div>

      {/* Screenshot Lightbox */}
      <AnimatePresence>
        {lightboxIndex !== null && steamDetails?.screenshots[lightboxIndex] && (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={`${game.title} ${lightboxIndex + 1}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: APPLE_EASE }}
            onClick={() => setLightboxIndex(null)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 sm:p-8"
          >
            <button
              type="button"
              onClick={() => setLightboxIndex(null)}
              aria-label={t.detail.closeLightbox}
              className="absolute right-5 top-5 inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 transition-colors cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>

            {steamDetails.screenshots.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setLightboxIndex(
                      (lightboxIndex - 1 + steamDetails.screenshots.length) %
                        steamDetails.screenshots.length
                    );
                  }}
                  aria-label={t.detail.prevShot}
                  className="absolute left-4 sm:left-6 inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 transition-colors cursor-pointer"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setLightboxIndex(
                      (lightboxIndex + 1) % steamDetails.screenshots.length
                    );
                  }}
                  aria-label={t.detail.nextShot}
                  className="absolute right-4 sm:right-6 inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 transition-colors cursor-pointer"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              </>
            )}

            <motion.img
              key={steamDetails.screenshots[lightboxIndex].full}
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.2, ease: APPLE_EASE }}
              src={steamDetails.screenshots[lightboxIndex].full}
              alt={`${game.title} screenshot ${lightboxIndex + 1}`}
              onClick={(e) => e.stopPropagation()}
              className="max-h-[82dvh] max-w-[92vw] rounded-2xl object-contain shadow-2xl"
            />

            <p className="absolute bottom-5 text-[12.5px] font-medium text-white/80 tabular-nums">
              {lightboxIndex + 1} {t.detail.ofWord} {steamDetails.screenshots.length}
            </p>
          </motion.div>
        )}
      </AnimatePresence>
      {/* Google Drive Anime Watch Modal */}
      {isAnime && (
        <AnimeWatchDriveModal
          open={watchModalOpen}
          onOpenChange={setWatchModalOpen}
          animeKey={animeDriveKey}
          animeTitle={game.title}
          coverUrl={game.coverUrl}
          episodesWatched={game.episodesWatched ?? 0}
          totalEpisodes={
            game.totalEpisodes ?? animeDetails?.totalEpisodes ?? null
          }
          linkedSource={linkedDriveSource}
          onLinkedSourceChange={setLinkedDriveSource}
          onMarkEpisodeWatched={handleEpisodesCommit}
        />
      )}
    </motion.div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { Check, Clapperboard, Heart, Plus, Users } from 'lucide-react';
import { Button } from '@/src/components/ui/button';
import {
  computeAnimeProgressMetrics,
  formatDurationCompact,
  type AnimeCharacterItem,
  type AnimeDetailsPayload,
  type GameItem,
} from '@/src/lib/games-logic';
import {
  isCharacterFavorited,
  type FavoriteCharacterItem,
} from '@/src/lib/mal-favorites';
import { interpolate } from '@/src/lib/i18n';
import { useI18n } from '@/src/hooks/useI18n';
import { cn } from '@/src/lib/utils';

import { AnimeCharacterModal } from '@/src/components/AnimeCharacterModal';

interface AnimeDetailInsightsProps {
  anime: GameItem;
  animeDetails: AnimeDetailsPayload | null;
  loadingDetails?: boolean;
  onSetEpisodes: (nextEpisodes: number) => Promise<void> | void;
  favoriteCharacters?: FavoriteCharacterItem[];
  onToggleFavoriteCharacter?: (character: FavoriteCharacterItem) => void;
}

function CharacterPortrait({
  character,
  isFavorited = false,
  onSelect,
}: {
  character: AnimeCharacterItem;
  isFavorited?: boolean;
  onSelect: () => void;
}) {
  const { t } = useI18n();
  const [imgFailed, setImgFailed] = useState(false);

  const initials = useMemo(() => {
    const parts = character.name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }, [character.name]);

  const roleLabel =
    character.role === 'MAIN'
      ? t.animeInsights.roleMain
      : t.animeInsights.roleSupporting;

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-label={interpolate(t.animeInsights.viewCharacterAria, {
        name: character.name,
      })}
      className="group flex w-full min-w-0 flex-col items-stretch justify-start gap-2 text-left rounded-[14px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)]"
    >
      <div className="replay-cover-frame relative aspect-[3/4] w-full shrink-0 overflow-hidden rounded-[12px] bg-[var(--bg-subtle)] ring-1 ring-inset ring-[var(--cover-ring)]">
        {character.imageUrl && !imgFailed ? (
          <img
            src={character.imageUrl}
            alt={character.name}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="replay-group-hover-zoom h-full w-full object-cover object-top transition-transform duration-200 ease-out"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-[15px] font-semibold tracking-tight text-[var(--text-tertiary)]">
            {initials}
          </div>
        )}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[12px]"
          style={{
            boxShadow: 'inset 0 1px 0 var(--cover-specular)',
          }}
        />
        {isFavorited && (
          <span
            aria-hidden="true"
            className="absolute right-1.5 top-1.5 inline-flex h-6 w-6 items-center justify-center rounded-full bg-black/48 text-white ring-1 ring-inset ring-white/24 backdrop-blur-md"
          >
            <Heart className="h-3 w-3 fill-current" />
          </span>
        )}
      </div>

      <div className="min-w-0 space-y-0.5">
        <p className="line-clamp-2 text-[12.5px] font-semibold leading-[1.3] tracking-[-0.01em] text-[var(--text-primary)] transition-colors duration-150 group-hover:text-[var(--accent)]">
          {character.name}
        </p>
        <p className="truncate text-[11.5px] text-[var(--text-tertiary)]">
          {roleLabel}
        </p>
      </div>
    </button>
  );
}

export function AnimeDetailInsights({
  anime,
  animeDetails,
  loadingDetails = false,
  onSetEpisodes,
  favoriteCharacters = [],
  onToggleFavoriteCharacter,
}: AnimeDetailInsightsProps) {
  const { t } = useI18n();
  const [selectedCharacterIndex, setSelectedCharacterIndex] = useState<
    number | null
  >(null);

  useEffect(() => {
    setSelectedCharacterIndex(null);
  }, [anime.id]);

  const resolvedTotalEpisodes =
    anime.totalEpisodes && anime.totalEpisodes > 0
      ? anime.totalEpisodes
      : animeDetails?.totalEpisodes ?? null;

  const metrics = useMemo(
    () =>
      computeAnimeProgressMetrics({
        episodesWatched: anime.episodesWatched ?? 0,
        totalEpisodes: resolvedTotalEpisodes,
        durationMinutes: animeDetails?.durationMinutes ?? null,
      }),
    [anime.episodesWatched, resolvedTotalEpisodes, animeDetails?.durationMinutes]
  );

  const showEpisodeGrid =
    metrics.totalEpisodes !== null &&
    metrics.totalEpisodes >= 1 &&
    metrics.totalEpisodes <= 36;

  const characters = animeDetails?.characters ?? [];

  const handleEpisodeClick = (episodeNumber: number) => {
    // Clicking the currently last-watched episode steps back by 1 for effortless corrections
    const next =
      episodeNumber === metrics.watchedEpisodes
        ? episodeNumber - 1
        : episodeNumber;
    void onSetEpisodes(Math.max(0, next));
  };

  return (
    <div className="space-y-10" data-testid="anime-detail-insights">
      {/* 1. Open Editorial Episode Progress & Per-Anime Runtime */}
      <section aria-labelledby="anime-progress-heading" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Clapperboard
              className="h-4 w-4 text-[var(--text-tertiary)] shrink-0"
              strokeWidth={1.85}
            />
            <h2
              id="anime-progress-heading"
              className="apple-display text-[19px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]"
            >
              {t.animeInsights.progressTitle}
            </h2>
          </div>

          <span className="text-[12.5px] font-medium text-[var(--text-tertiary)] tabular-nums">
            {metrics.totalEpisodes !== null
              ? metrics.isComplete
                ? interpolate(t.animeInsights.completedSummary, {
                    total: metrics.totalEpisodes,
                  })
                : interpolate(t.animeInsights.progressSummary, {
                    watched: metrics.watchedEpisodes,
                    total: metrics.totalEpisodes,
                    percent: metrics.percent ?? 0,
                  })
              : interpolate(t.animeInsights.watchedOnlySummary, {
                  watched: metrics.watchedEpisodes,
                })}
          </span>
        </div>

        <div className="space-y-4">
          {/* Clean Apple-style linear progress bar */}
          {metrics.totalEpisodes !== null && (
            <div className="space-y-2.5">
              <div
                role="progressbar"
                aria-label={t.animeInsights.progressTitle}
                aria-valuemin={0}
                aria-valuemax={metrics.totalEpisodes}
                aria-valuenow={metrics.watchedEpisodes}
                className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-hover)]"
              >
                <div
                  className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-300 ease-out"
                  style={{ width: `${metrics.percent ?? 0}%` }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-[var(--text-secondary)]">
                <span>
                  {showEpisodeGrid
                    ? t.animeInsights.episodeGridHint
                    : metrics.isComplete
                      ? t.animeInsights.allEpisodesWatched
                      : interpolate(t.animeInsights.nextUpEpisode, {
                          next: metrics.watchedEpisodes + 1,
                        })}
                </span>

                {!metrics.isComplete && (
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        void onSetEpisodes(metrics.watchedEpisodes + 1)
                      }
                      className="h-7.5 rounded-full px-3 text-[12px]"
                    >
                      <Plus className="h-3 w-3" />
                      <span>
                        {interpolate(t.animeInsights.markNextEpisode, {
                          next: metrics.watchedEpisodes + 1,
                        })}
                      </span>
                    </Button>

                    {!showEpisodeGrid && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          void onSetEpisodes(metrics.totalEpisodes ?? 0)
                        }
                        className="h-7.5 rounded-full px-3 text-[12px]"
                      >
                        <Check className="h-3 w-3" />
                        <span>{t.animeInsights.markAllComplete}</span>
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Clickable Episode Grid for standard seasonal anime (1–36 episodes) */}
          {showEpisodeGrid && metrics.totalEpisodes !== null && (
            <div
              role="group"
              aria-label={t.animeInsights.episodeTrackAria}
              className="grid grid-cols-6 sm:grid-cols-8 md:grid-cols-12 gap-1.5"
            >
              {Array.from({ length: metrics.totalEpisodes }, (_, idx) => {
                const ep = idx + 1;
                const watched = ep <= metrics.watchedEpisodes;
                const isNext = ep === metrics.watchedEpisodes + 1;

                return (
                  <button
                    key={ep}
                    type="button"
                    onClick={() => handleEpisodeClick(ep)}
                    aria-pressed={watched}
                    aria-label={interpolate(t.animeInsights.episodeTileAria, {
                      episode: ep,
                    })}
                    title={interpolate(t.animeInsights.episodeTileAria, {
                      episode: ep,
                    })}
                    className={cn(
                      'inline-flex h-8.5 items-center justify-center rounded-[9px] text-[12px] font-medium tabular-nums transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                      watched
                        ? 'border border-[var(--text-primary)]/[0.12] bg-[var(--text-primary)]/[0.08] text-[var(--text-primary)] hover:border-[var(--accent)]/45 hover:bg-[var(--text-primary)]/[0.13]'
                        : isNext
                          ? 'border border-[var(--accent)] bg-[var(--accent)]/12 text-[var(--accent)] font-semibold hover:bg-[var(--accent)]/20'
                          : 'border border-[var(--border-hairline)] bg-[var(--bg-inset)]/65 text-[var(--text-tertiary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                    )}
                  >
                    {ep}
                  </button>
                );
              })}
            </div>
          )}

          {/* Quick-step row when total episodes is unknown */}
          {metrics.totalEpisodes === null && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12.5px] text-[var(--text-secondary)]">
                {t.animeInsights.ongoingHint}
              </span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void onSetEpisodes(metrics.watchedEpisodes + 1)}
                className="h-8 rounded-full px-3 text-[12px]"
              >
                <Plus className="h-3 w-3" />
                <span>{t.media.addOneEpisode}</span>
              </Button>
            </div>
          )}

          {/* Unboxed Editorial Runtime Metrics (Strictly for THIS anime) */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-6 pt-4 border-t border-[var(--border-hairline)]">
            <div className="space-y-0.5">
              <p className="text-[11.5px] text-[var(--text-tertiary)]">
                {t.animeInsights.watchedTimeLabel}
              </p>
              <p className="apple-display text-[18px] font-semibold text-[var(--text-primary)] tabular-nums">
                {formatDurationCompact(metrics.watchedMinutes)}
              </p>
              <p className="text-[11.5px] text-[var(--text-tertiary)] tabular-nums">
                {interpolate(t.animeInsights.episodesCountCaption, {
                  count: metrics.watchedEpisodes,
                })}
              </p>
            </div>

            <div className="space-y-0.5">
              <p className="text-[11.5px] text-[var(--text-tertiary)]">
                {t.animeInsights.remainingTimeLabel}
              </p>
              <p className="apple-display text-[18px] font-semibold text-[var(--text-primary)] tabular-nums">
                {metrics.remainingMinutes === null
                  ? '—'
                  : metrics.isComplete
                    ? t.animeInsights.doneValue
                    : formatDurationCompact(metrics.remainingMinutes)}
              </p>
              <p className="text-[11.5px] text-[var(--text-tertiary)] tabular-nums">
                {metrics.remainingEpisodes === null
                  ? t.animeInsights.totalUnknown
                  : metrics.isComplete
                    ? t.animeInsights.allEpisodesWatched
                    : interpolate(t.animeInsights.remainingEpisodesCaption, {
                        count: metrics.remainingEpisodes,
                      })}
              </p>
            </div>

            <div className="space-y-0.5 col-span-2 sm:col-span-1">
              <p className="text-[11.5px] text-[var(--text-tertiary)]">
                {t.animeInsights.runtimeLabel}
              </p>
              <p className="apple-display text-[18px] font-semibold text-[var(--text-primary)] tabular-nums">
                {metrics.totalMinutes !== null
                  ? formatDurationCompact(metrics.totalMinutes)
                  : `${metrics.minutesPerEpisode} min`}
              </p>
              <p className="text-[11.5px] text-[var(--text-tertiary)] tabular-nums">
                {interpolate(t.animeInsights.perEpisodeCaption, {
                  minutes: metrics.minutesPerEpisode,
                })}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Apple TV+ Style Main Cast Strip (with calm shimmer skeleton while loading) */}
      {(characters.length > 0 || loadingDetails) && (
        <section
          aria-labelledby="anime-cast-heading"
          className="space-y-4 border-t border-[var(--border-hairline)] pt-8"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Users
                className="h-4 w-4 text-[var(--text-tertiary)] shrink-0"
                strokeWidth={1.85}
              />
              <h2
                id="anime-cast-heading"
                className="apple-display text-[19px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]"
              >
                {t.animeInsights.castTitle}
              </h2>
            </div>

            {characters.length > 0 && (
              <span className="text-[12px] text-[var(--text-tertiary)]">
                {t.animeInsights.castHint}
              </span>
            )}
          </div>

          {characters.length > 0 ? (
            <div
              data-testid="anime-main-cast-grid"
              className="grid grid-cols-3 sm:grid-cols-6 items-start gap-3.5 sm:gap-4"
            >
              {characters.map((character, idx) => (
                <CharacterPortrait
                  key={character.id}
                  character={character}
                  isFavorited={isCharacterFavorited(favoriteCharacters, {
                    id: String(character.id),
                    name: character.name,
                  })}
                  onSelect={() => setSelectedCharacterIndex(idx)}
                />
              ))}
            </div>
          ) : (
            <div
              aria-hidden="true"
              data-testid="anime-main-cast-skeleton"
              className="grid grid-cols-3 sm:grid-cols-6 items-start gap-3.5 sm:gap-4"
            >
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="flex flex-col gap-2">
                  <div className="replay-skeleton-shimmer aspect-[3/4] w-full rounded-[12px] ring-1 ring-inset ring-[var(--border-hairline)]" />
                  <div className="space-y-1.5 pt-0.5">
                    <div className="replay-skeleton-shimmer h-3 w-4/5 rounded" />
                    <div className="replay-skeleton-shimmer h-2.5 w-1/2 rounded" />
                  </div>
                </div>
              ))}
            </div>
          )}

          <AnimeCharacterModal
            characters={characters}
            selectedIndex={selectedCharacterIndex}
            animeTitle={anime.title}
            onSelectIndex={setSelectedCharacterIndex}
            favoriteCharacters={favoriteCharacters}
            onToggleFavoriteCharacter={onToggleFavoriteCharacter}
          />
        </section>
      )}
    </div>
  );
}

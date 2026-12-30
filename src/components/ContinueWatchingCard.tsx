import { memo, useEffect, useRef, useState } from 'react';
import { GameCover } from '@/src/components/GameCover';
import { QuickEpisodeControl } from '@/src/components/QuickEpisodeControl';
import type { GameItem } from '@/src/lib/games-logic';
import {
  isImageUrlLoaded,
  markImageUrlLoaded,
  resolveLibraryImageHints,
} from '@/src/lib/image-cache';

export interface ContinueWatchingCardProps {
  anime: GameItem;
  index?: number;
  widescreenArt: string | null;
  nextAiringLabel?: string | null;
  isPt: boolean;
  driveLinked: boolean;
  onSelect: (anime: GameItem) => void;
  onSetEpisodeProgress: (anime: GameItem, targetEpisodes: number) => void;
  onWatchDrive?: (anime: GameItem) => void;
}

export const ContinueWatchingCard = memo(function ContinueWatchingCard({
  anime,
  index,
  widescreenArt,
  nextAiringLabel,
  isPt,
  driveLinked,
  onSelect,
  onSetEpisodeProgress,
  onWatchDrive,
}: ContinueWatchingCardProps) {
  const imgHints = resolveLibraryImageHints({
    surface: 'continue-shelf',
    index,
  });
  const watched = anime.episodesWatched ?? 0;
  const total = anime.totalEpisodes ?? null;
  const pct =
    total && total > 0 ? Math.min(100, Math.round((watched / total) * 100)) : 0;
  const nextEp = total ? Math.min(watched + 1, total) : watched + 1;

  const bannerRef = useRef<HTMLImageElement | null>(null);
  const isCachedBanner = Boolean(widescreenArt && isImageUrlLoaded(widescreenArt));
  const [bannerLoaded, setBannerLoaded] = useState(isCachedBanner);
  const [animateBannerFade, setAnimateBannerFade] = useState(!isCachedBanner);
  const [bannerFailed, setBannerFailed] = useState(false);
  const [coverFailed, setCoverFailed] = useState(false);

  useEffect(() => {
    setCoverFailed(false);
  }, [anime.coverUrl]);

  useEffect(() => {
    setBannerFailed(false);
    if (!widescreenArt) {
      setBannerLoaded(false);
      setAnimateBannerFade(false);
      return;
    }
    if (isImageUrlLoaded(widescreenArt)) {
      setBannerLoaded(true);
      setAnimateBannerFade(false);
      return;
    }
    const img = bannerRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      markImageUrlLoaded(widescreenArt);
      setBannerLoaded(true);
      setAnimateBannerFade(false);
    } else {
      setBannerLoaded(false);
      setAnimateBannerFade(true);
    }
  }, [widescreenArt]);

  const showWidescreen = Boolean(widescreenArt && !bannerFailed);

  return (
    <div
      data-testid={`continue-watching-card-${anime.id}`}
      className="group relative flex min-w-0 w-[268px] sm:w-[296px] lg:w-[calc((100%-2rem)/3)] lg:max-w-[310px] shrink-0 snap-start flex-col gap-2"
    >
      {/* isolate creates a local stacking context so inner z-30 progress bars never paint over the sticky Toolbar */}
      <div className="replay-cover-frame relative isolate aspect-video w-full overflow-hidden rounded-[14px] bg-[var(--bg-subtle)] has-[:focus-visible.replay-tv-card]:ring-2 has-[:focus-visible.replay-tv-card]:ring-[var(--accent)] transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] group-hover:scale-[1.018]">
        <button
          type="button"
          data-tv-focusable="true"
          onClick={() => onSelect(anime)}
          aria-label={anime.title}
          className="replay-tv-card block h-full w-full text-left rounded-[14px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          {/* Single-layer artwork: render widescreen art directly; fall back to cover only if widescreen art is unavailable or fails */}
          {showWidescreen && widescreenArt ? (
            <img
              ref={bannerRef}
              src={widescreenArt}
              alt={anime.title}
              width={640}
              height={360}
              loading={imgHints.loading}
              fetchPriority={imgHints.fetchPriority}
              decoding="async"
              referrerPolicy="no-referrer"
              data-art-kind="widescreen"
              onLoad={() => {
                markImageUrlLoaded(widescreenArt);
                setBannerLoaded(true);
              }}
              onError={() => {
                setBannerLoaded(false);
                setBannerFailed(true);
              }}
              className={`h-full w-full object-cover object-center ${
                animateBannerFade ? 'transition-opacity duration-200 ease-out ' : ''
              }${bannerLoaded || isCachedBanner ? 'opacity-100' : 'opacity-0'}`}
            />
          ) : anime.coverUrl && !coverFailed ? (
            <img
              src={anime.coverUrl}
              alt={anime.title}
              width={640}
              height={360}
              loading={imgHints.loading}
              fetchPriority={imgHints.fetchPriority}
              decoding="async"
              referrerPolicy="no-referrer"
              data-art-kind="fallback-crop"
              onError={() => setCoverFailed(true)}
              className="h-full w-full object-cover object-[center_20%] scale-[1.02]"
            />
          ) : (
            <GameCover
              title={anime.title}
              developer={anime.developer}
              releaseYear={anime.releaseYear}
              coverUrl=""
              accentTone={anime.accentTone}
              compact
              className="h-full w-full !aspect-auto rounded-none"
            />
          )}

          {/* Subtle cinema bottom scrim for progress bar legibility */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-14 bg-gradient-to-t from-black/68 via-black/22 to-transparent"
          />

          {/* Sleek Apple TV+ bottom inner progress bar */}
          {total && total > 0 && (
            <div className="pointer-events-none absolute inset-x-3 bottom-2.5 z-30 h-[3px] overflow-hidden rounded-full bg-white/24">
              <div
                className="h-full rounded-full bg-white transition-[width] duration-300"
                style={{ width: `${Math.max(pct, watched > 0 ? 4 : 0)}%` }}
              />
            </div>
          )}

          {/* Optical hairline specular rim */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-30 rounded-[inherit] ring-1 ring-inset ring-[var(--cover-ring)] shadow-[inset_0_1px_0_var(--cover-specular)]"
          />
        </button>

        {/* Apple TV+ / macOS Tahoe Liquid Glass episode progress ring + popover */}
        <QuickEpisodeControl
          anime={anime}
          variant="overlay"
          testIdPrefix="continue"
          align="end"
          side="bottom"
          driveLinked={driveLinked}
          onSetEpisodeProgress={onSetEpisodeProgress}
          onWatchDrive={onWatchDrive}
          className="absolute right-2.5 top-2.5 z-30"
        />
      </div>

      <button
        type="button"
        tabIndex={-1}
        onClick={() => onSelect(anime)}
        className="min-w-0 px-0.5 space-y-0.5 text-left cursor-pointer focus-visible:outline-none focus-visible:rounded-md focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
      >
        <p className="truncate text-[14px] font-semibold leading-snug tracking-[-0.012em] text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors duration-150">
          {anime.title}
        </p>
        <p className="truncate text-[12px] text-[var(--text-secondary)] tabular-nums">
          {total
            ? isPt
              ? `Episódio ${nextEp} · ${watched}/${total}`
              : `Episode ${nextEp} · ${watched}/${total}`
            : isPt
              ? `Episódio ${nextEp}`
              : `Episode ${nextEp}`}
          {nextAiringLabel ? (
            <span className="text-[var(--text-secondary)]"> · {nextAiringLabel}</span>
          ) : null}
        </p>
      </button>
    </div>
  );
});

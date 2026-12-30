import { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, EyeOff, Plus, Timer } from 'lucide-react';
import { GameCover } from '@/src/components/GameCover';
import {
  computeContinueProgress,
  resolveContinueWidescreenArt,
} from '@/src/lib/continue-art';
import {
  getItemMediaType,
  type GameItem,
  type MediaType,
} from '@/src/lib/games-logic';
import {
  buildMediaWallpaperKey,
  getSelectedMediaWallpaperUrl,
} from '@/src/lib/wallpapers';
import {
  isImageUrlLoaded,
  markImageUrlLoaded,
  resolveLibraryImageHints,
} from '@/src/lib/image-cache';
import { useI18n } from '@/src/hooks/useI18n';
import { cn } from '@/src/lib/utils';

interface ContinueShelfProps {
  items: readonly GameItem[];
  mediaType: MediaType;
  activeSessionGameId?: number | null;
  onOpenDetail: (item: GameItem) => void;
  onQuickLook?: (item: GameItem) => void;
  onStartSession?: (item: GameItem) => void;
  onQuickProgress: (item: GameItem) => void;
  onHideShelf: () => void;
}

interface ContinueWidescreenCardProps {
  item: GameItem;
  index: number;
  isSessionActive: boolean;
  onOpenDetail: (item: GameItem) => void;
  onQuickLook?: (item: GameItem) => void;
  onStartSession?: (item: GameItem) => void;
  onQuickProgress: (item: GameItem) => void;
}

function ContinueWidescreenCard({
  item,
  index,
  isSessionActive,
  onOpenDetail,
  onQuickLook,
  onStartSession,
  onQuickProgress,
}: ContinueWidescreenCardProps) {
  const imgHints = resolveLibraryImageHints({
    surface: 'continue-shelf',
    index,
  });
  const { locale, t } = useI18n();
  const isPt = locale === 'pt-BR';
  const isJa = locale === 'ja';
  const itemIsAnime = getItemMediaType(item) === 'anime';

  const mediaKey = buildMediaWallpaperKey({
    id: item.id,
    externalId: item.externalId,
  });
  const selectedWallpaperUrl = getSelectedMediaWallpaperUrl(mediaKey);

  const artSources = useMemo(
    () =>
      resolveContinueWidescreenArt(item, {
        selectedWallpaperUrl,
      }),
    [item, selectedWallpaperUrl]
  );

  // Ordered cascade of widescreen hero candidates: primary -> secondary -> cover fallback
  const widescreenCandidates = useMemo(() => {
    const list: string[] = [];
    if (artSources.primaryWidescreenUrl) {
      list.push(artSources.primaryWidescreenUrl);
    }
    if (artSources.secondaryWidescreenUrl) {
      list.push(artSources.secondaryWidescreenUrl);
    }
    return list;
  }, [artSources.primaryWidescreenUrl, artSources.secondaryWidescreenUrl]);

  const [candidateIndex, setCandidateIndex] = useState(0);
  const activeHeroUrl = widescreenCandidates[candidateIndex] ?? null;
  const isCachedHero = Boolean(activeHeroUrl && isImageUrlLoaded(activeHeroUrl));
  const [heroLoaded, setHeroLoaded] = useState(isCachedHero);
  const [animateHeroFade, setAnimateHeroFade] = useState(!isCachedHero);
  const [coverFailed, setCoverFailed] = useState(false);
  const heroImgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setCandidateIndex(0);
    setCoverFailed(false);
  }, [item.id, item.coverUrl, selectedWallpaperUrl]);

  useEffect(() => {
    if (!activeHeroUrl) {
      setHeroLoaded(false);
      setAnimateHeroFade(false);
      return;
    }
    if (isImageUrlLoaded(activeHeroUrl)) {
      setHeroLoaded(true);
      setAnimateHeroFade(false);
      return;
    }
    const img = heroImgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      markImageUrlLoaded(activeHeroUrl);
      setHeroLoaded(true);
      setAnimateHeroFade(false);
    } else {
      setHeroLoaded(false);
      setAnimateHeroFade(true);
    }
  }, [activeHeroUrl]);

  const progress = computeContinueProgress(item);
  const watched = item.episodesWatched ?? 0;
  const total = item.totalEpisodes ?? null;

  const goalsCaption =
    !itemIsAnime && progress.totalGoals > 0
      ? isPt
        ? `${progress.completedGoals}/${progress.totalGoals} metas`
        : isJa
          ? `目標 ${progress.completedGoals}/${progress.totalGoals}`
          : `${progress.completedGoals}/${progress.totalGoals} goals`
      : null;

  const subtitle = itemIsAnime
    ? total
      ? `Ep. ${watched} / ${total}`
      : `${watched} ${t.media.episodesShort}`
    : isSessionActive
      ? isPt
        ? `Sessão ativa · ${item.hoursPlayed} ${t.sidebar.hoursShort}`
        : isJa
          ? `計測中 · ${item.hoursPlayed} ${t.sidebar.hoursShort}`
          : `Session active · ${item.hoursPlayed} ${t.sidebar.hoursShort}`
      : goalsCaption
        ? `${item.hoursPlayed} ${t.sidebar.hoursShort} · ${goalsCaption}`
        : `${item.hoursPlayed} ${t.sidebar.hoursShort} · ${item.platform}`;

  const quickLookLabel = isPt
    ? `Visualização rápida: ${item.title}`
    : isJa
      ? `クイックルック: ${item.title}`
      : `Quick Look: ${item.title}`;

  return (
    <div
      data-testid={`continue-card-${item.id}`}
      className="group relative flex w-[268px] sm:w-[296px] lg:w-[calc((100%-2rem)/3)] lg:max-w-[310px] shrink-0 snap-start flex-col gap-2"
    >
      {/* Apple TV+ 16:9 Widescreen Cinema Stage (100% sharp artwork, zero box chrome) */}
      <div
        className={cn(
          'replay-cover-frame relative isolate aspect-video w-full overflow-hidden rounded-[14px] bg-[var(--bg-subtle)] transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] group-hover:scale-[1.018]',
          isSessionActive &&
            'ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg-canvas)]'
        )}
      >
        <button
          type="button"
          data-tv-focusable="true"
          onClick={() => onOpenDetail(item)}
          onKeyDown={(e) => {
            if (e.key === ' ' && onQuickLook) {
              e.preventDefault();
              onQuickLook(item);
            }
          }}
          aria-label={item.title}
          className="replay-tv-card block h-full w-full text-left rounded-[14px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          {/* Single-layer artwork: show widescreen hero directly when available (zero double-exposure flicker), falling back cleanly to portrait cover only if no widescreen candidate exists or all fail */}
          {activeHeroUrl ? (
            <img
              ref={heroImgRef}
              src={activeHeroUrl}
              alt={item.title}
              width={640}
              height={360}
              loading={imgHints.loading}
              fetchPriority={imgHints.fetchPriority}
              decoding="async"
              referrerPolicy="no-referrer"
              data-art-kind="widescreen"
              onLoad={() => {
                markImageUrlLoaded(activeHeroUrl);
                setHeroLoaded(true);
              }}
              onError={() => {
                setHeroLoaded(false);
                setCandidateIndex((prev) => prev + 1);
              }}
              className={cn(
                'h-full w-full object-cover object-center',
                animateHeroFade && 'transition-opacity duration-200 ease-out',
                heroLoaded || isCachedHero ? 'opacity-100' : 'opacity-0'
              )}
            />
          ) : artSources.fallbackCoverUrl && !coverFailed ? (
            <img
              src={artSources.fallbackCoverUrl}
              alt={item.title}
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
              title={item.title}
              developer={item.developer}
              releaseYear={item.releaseYear}
              coverUrl=""
              accentTone={item.accentTone}
              compact
              className="h-full w-full !aspect-auto rounded-none"
            />
          )}

          {/* Measured bottom cinema scrim — keeps progress track & controls legible without darkening art */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-14 bg-gradient-to-t from-black/68 via-black/22 to-transparent"
          />

          {/* Ultra-thin Apple TV bottom progress track (only rendered when honest bounded progress or live session exists) */}
          {(progress.percent !== null || isSessionActive) && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-3 bottom-2.5 z-30 h-[3px] overflow-hidden rounded-full bg-white/24"
            >
              <div
                style={{
                  width: `${
                    isSessionActive && progress.percent === null
                      ? 100
                      : (progress.percent ?? 0)
                  }%`,
                }}
                className={cn(
                  'h-full rounded-full transition-[width] duration-300',
                  isSessionActive ? 'bg-[var(--accent)]' : 'bg-white'
                )}
              />
            </div>
          )}

          {/* Hairline optical specular rim */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-30 rounded-[inherit] ring-1 ring-inset ring-[var(--cover-ring)] shadow-[inset_0_1px_0_var(--cover-specular)]"
          />
        </button>

        {/* Top-right floating Liquid Glass action (Start Session / +1 Episode) */}
        {itemIsAnime ? (
          <button
            type="button"
            data-testid={`continue-action-${item.id}`}
            onClick={(e) => {
              e.stopPropagation();
              onQuickProgress(item);
            }}
            aria-label={`${t.media.addOneEpisode}: ${item.title}`}
            title={t.media.addOneEpisode}
            className="replay-tv-secondary-action absolute right-2.5 top-2.5 z-30 inline-flex h-8 items-center gap-1 rounded-full bg-black/52 backdrop-blur-md px-2.5 text-[11.5px] font-medium text-white ring-1 ring-inset ring-white/24 shadow-[0_4px_14px_rgba(0,0,0,0.34)] hover:bg-black/72 active:scale-95 transition-[background-color,transform] cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3 w-3" strokeWidth={2.3} />
            <span>1 ep</span>
          </button>
        ) : onStartSession ? (
          <button
            type="button"
            data-testid={`continue-action-${item.id}`}
            onClick={(e) => {
              e.stopPropagation();
              onStartSession(item);
            }}
            aria-label={
              isSessionActive
                ? `${item.title}`
                : `${isPt ? 'Iniciar sessão' : 'Start Session'}: ${item.title}`
            }
            title={
              isSessionActive
                ? isPt
                  ? 'Sessão em andamento'
                  : 'Session active'
                : isPt
                  ? 'Iniciar sessão'
                  : 'Start Session'
            }
            className={cn(
              'replay-tv-secondary-action absolute right-2.5 top-2.5 z-30 inline-flex h-8 items-center justify-center rounded-full backdrop-blur-md transition-[opacity,background-color,transform] duration-150 active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
              isSessionActive
                ? 'gap-1.5 bg-[var(--accent)] px-2.5 text-[11.5px] font-semibold text-white ring-1 ring-inset ring-white/30 shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_4px_14px_rgba(0,113,227,0.42)] opacity-100'
                : 'w-8 bg-black/48 text-white/95 ring-1 ring-inset ring-white/24 shadow-[0_4px_14px_rgba(0,0,0,0.32)] hover:bg-black/68 opacity-90 lg:opacity-0 lg:group-hover:opacity-100 focus-visible:opacity-100'
            )}
          >
            <Timer className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
            {isSessionActive && (
              <span className="whitespace-nowrap">
                {isPt ? 'Ativa' : isJa ? '計測中' : 'Active'}
              </span>
            )}
          </button>
        ) : null}

        {/* Discreet hover Quick Look button (bottom-left, desktop hover / keyboard focus) */}
        {onQuickLook && (
          <button
            type="button"
            data-testid={`continue-quick-look-${item.id}`}
            onClick={(e) => {
              e.stopPropagation();
              onQuickLook(item);
            }}
            aria-label={quickLookLabel}
            title={quickLookLabel}
            className="replay-tv-secondary-action hidden lg:inline-flex absolute left-2.5 top-2.5 z-30 h-8 w-8 items-center justify-center rounded-full bg-black/48 backdrop-blur-md text-white/95 ring-1 ring-inset ring-white/24 shadow-[0_4px_14px_rgba(0,0,0,0.32)] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-black/68 active:scale-95 transition-[opacity,background-color,transform] duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <Eye className="h-3.5 w-3.5" strokeWidth={2} />
          </button>
        )}
      </div>

      {/* Unboxed Apple TV Editorial Caption below 16:9 frame */}
      <button
        type="button"
        tabIndex={-1}
        onClick={() => onOpenDetail(item)}
        className="min-w-0 px-0.5 text-left space-y-0.5 cursor-pointer"
      >
        <p className="truncate text-[14px] font-semibold leading-snug tracking-[-0.012em] text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors duration-150">
          {item.title}
        </p>
        <p
          className={cn(
            'truncate text-[12px] tabular-nums',
            isSessionActive
              ? 'font-medium text-[var(--accent)]'
              : 'text-[var(--text-secondary)]'
          )}
        >
          {subtitle}
        </p>
      </button>
    </div>
  );
}

/**
 * Unified Apple TV+ "Up Next / Continue" widescreen 16:9 cinema shelf.
 * Elevates active games and anime with full-bleed widescreen artwork,
 * optical framing, honest progress tracks, and unboxed editorial captions.
 */
export function ContinueShelf({
  items,
  mediaType,
  activeSessionGameId = null,
  onOpenDetail,
  onQuickLook,
  onStartSession,
  onQuickProgress,
  onHideShelf,
}: ContinueShelfProps) {
  const { locale } = useI18n();
  const isPt = locale === 'pt-BR';
  const isJa = locale === 'ja';

  if (items.length === 0) return null;

  const isAnime = mediaType === 'anime';
  const heading = isPt
    ? isAnime
      ? 'Continuar assistindo'
      : 'Continuar jogando'
    : isJa
      ? isAnime
        ? '視聴を続ける'
        : 'プレイを続ける'
      : isAnime
        ? 'Continue Watching'
        : 'Continue Playing';

  const hideLabel = isPt ? 'Ocultar' : isJa ? '非表示' : 'Hide';

  return (
    <section
      aria-label={heading}
      data-testid="continue-shelf"
      className="mb-8 space-y-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <h2 className="apple-display text-[17px] font-semibold tracking-[-0.018em] text-[var(--text-primary)]">
            {heading}
          </h2>
          <span className="text-[12.5px] font-normal text-[var(--text-tertiary)] tabular-nums">
            {items.length}
          </span>
        </div>

        <button
          type="button"
          data-testid="continue-shelf-hide-button"
          onClick={onHideShelf}
          className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
        >
          <EyeOff className="h-3 w-3" strokeWidth={1.9} />
          <span>{hideLabel}</span>
        </button>
      </div>

      <div className="flex items-start gap-4 overflow-x-auto no-scrollbar pb-1.5 -mx-1 px-1 snap-x snap-mandatory">
        {items.map((item, idx) => {
          const itemIsAnime = getItemMediaType(item) === 'anime';
          const isSessionActive =
            !itemIsAnime && activeSessionGameId === item.id;

          return (
            <ContinueWidescreenCard
              key={item.id}
              item={item}
              index={idx}
              isSessionActive={isSessionActive}
              onOpenDetail={onOpenDetail}
              onQuickLook={onQuickLook}
              onStartSession={onStartSession}
              onQuickProgress={onQuickProgress}
            />
          );
        })}
      </div>
    </section>
  );
}

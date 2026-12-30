import { memo, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Film, Play, X } from 'lucide-react';
import { useI18n } from '@/src/hooks/useI18n';
import { interpolate } from '@/src/lib/i18n';
import { formatDriveFileSize } from '@/src/lib/google-drive';
import {
  computeEpisodeResumeMetrics,
  formatEpisodePlayingNowLabel,
} from '@/src/lib/cinema-a11y';
import { getVisibleFocusableElements } from '@/src/lib/focus-trap';
import { APPLE_EASE } from '@/src/lib/motion';
import { type EpisodeResumeEntry } from '@/src/lib/player-prefs';
import { formatCleanEpisodeTitle, formatVideoTime } from '@/src/lib/player-utils';
import { cn } from '@/src/lib/utils';

export interface CinemaDrawerEpisode {
  id: string;
  name: string;
  source: 'drive' | 'local';
  driveFileId?: string;
  sizeBytes: number | null;
  episodeNumber: number | null;
  thumbnailUrl?: string | null;
}

interface CinemaEpisodesDrawerProps<TEpisode extends CinemaDrawerEpisode> {
  open: boolean;
  animeTitle: string;
  coverUrl?: string | null;
  episodes: TEpisode[];
  activeEpisodeId: string;
  episodesWatched: number;
  resumeSnapshot: Record<string, EpisodeResumeEntry>;
  getEpisodeResumeKey: (episode: TEpisode, animeTitle: string) => string;
  prefersReducedMotion: boolean;
  onClose: () => void;
  onSelectEpisode: (episode: TEpisode) => void;
  onPointerOverChange: (over: boolean) => void;
}

function CinemaEpisodesDrawerInner<TEpisode extends CinemaDrawerEpisode>({
  open,
  animeTitle,
  coverUrl,
  episodes,
  activeEpisodeId,
  episodesWatched,
  resumeSnapshot,
  getEpisodeResumeKey,
  prefersReducedMotion,
  onClose,
  onSelectEpisode,
  onPointerOverChange,
}: CinemaEpisodesDrawerProps<TEpisode>) {
  const { t, locale } = useI18n();
  const drawerRef = useRef<HTMLElement | null>(null);
  const [failedThumbIds, setFailedThumbIds] = useState<Record<string, boolean>>({});

  // Focus the active episode row (or first focusable control) whenever the drawer opens.
  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(() => {
      const drawer = drawerRef.current;
      if (!drawer) return;
      const currentRow = drawer.querySelector<HTMLElement>('[aria-current="true"]');
      if (currentRow) {
        currentRow.focus({ preventScroll: true });
        return;
      }
      const focusables = getVisibleFocusableElements(drawer);
      focusables[0]?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  return (
    <AnimatePresence>
      {open && (
        <motion.aside
          ref={drawerRef}
          role="dialog"
          aria-label={t.cinemaPlayer.episodesDrawerTitle}
          data-cinema-control="true"
          data-testid="cinema-episodes-drawer"
          initial={prefersReducedMotion ? { opacity: 0 } : { x: '100%', opacity: 0.6 }}
          animate={prefersReducedMotion ? { opacity: 1 } : { x: 0, opacity: 1 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { x: '100%', opacity: 0.6 }}
          transition={
            prefersReducedMotion
              ? { duration: 0.01 }
              : { duration: 0.24, ease: APPLE_EASE }
          }
          onMouseEnter={() => onPointerOverChange(true)}
          onMouseLeave={() => onPointerOverChange(false)}
          className="replay-cinema-popover absolute inset-y-0 right-0 z-40 flex w-[392px] max-w-[92vw] flex-col border-y-0 border-r-0"
        >
          <div className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
            <div className="flex min-w-0 items-center gap-3">
              {coverUrl && (
                <img
                  src={coverUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="h-11 w-8 shrink-0 rounded-md object-cover ring-1 ring-white/15"
                />
              )}
              <div className="min-w-0">
                <p className="truncate text-[11.5px] font-medium text-white/68">
                  {animeTitle}
                </p>
                <h3 className="flex items-baseline gap-2 text-[16px] font-semibold text-white">
                  <span>{t.cinemaPlayer.episodesDrawerTitle}</span>
                  <span className="text-[12.5px] font-medium text-white/68 tabular-nums">
                    {episodes.length}
                  </span>
                </h3>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t.updater.close}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/70 hover:bg-white/12 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <ul className="replay-popover-scroll overscroll-contain flex-1 overflow-y-auto space-y-1.5 p-3">
            {episodes.map((ep, idx) => {
              const isCurrent = ep.id === activeEpisodeId;
              const epWatched =
                ep.episodeNumber !== null && ep.episodeNumber <= episodesWatched;
              const sizeLabel = formatDriveFileSize(ep.sizeBytes);
              const savedEntry = resumeSnapshot[getEpisodeResumeKey(ep, animeTitle)];
              const { resumePercent, remainingSeconds } =
                computeEpisodeResumeMetrics(savedEntry);
              const cleanSubTitle = formatCleanEpisodeTitle(
                ep.name,
                animeTitle,
                ep.episodeNumber
              );
              const resolvedThumb =
                ep.thumbnailUrl && !failedThumbIds[ep.id] ? ep.thumbnailUrl : null;

              let statusLine = sizeLabel ?? '';
              if (isCurrent) {
                statusLine = formatEpisodePlayingNowLabel(locale);
              } else if (remainingSeconds > 0) {
                statusLine = interpolate(t.cinemaPlayer.remainingTimeLeft, {
                  time: formatVideoTime(remainingSeconds),
                });
              }

              return (
                <li key={ep.id}>
                  <button
                    type="button"
                    aria-current={isCurrent ? 'true' : undefined}
                    data-testid={`cinema-episode-row-${ep.id}`}
                    onClick={() => onSelectEpisode(ep)}
                    className={cn(
                      'group/ep flex w-full items-center gap-3 rounded-xl p-2 text-left transition-colors cursor-pointer',
                      isCurrent
                        ? 'bg-white/14 text-white ring-1 ring-white/18'
                        : 'text-white/88 hover:bg-white/8'
                    )}
                  >
                    {/* 16:9 Episode Thumbnail */}
                    <div className="relative aspect-video w-[112px] shrink-0 overflow-hidden rounded-lg bg-white/8 ring-1 ring-white/12">
                      {resolvedThumb ? (
                        <img
                          src={resolvedThumb}
                          alt=""
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedThumbIds((prev) => ({
                              ...prev,
                              [ep.id]: true,
                            }))
                          }
                          className="h-full w-full object-cover transition-transform duration-200 group-hover/ep:scale-[1.04]"
                        />
                      ) : coverUrl ? (
                        <img
                          src={coverUrl}
                          alt=""
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover opacity-55 blur-[1px] scale-105"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-white/6 text-white/35">
                          <Film className="h-5 w-5" />
                        </div>
                      )}

                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent"
                      />

                      <span
                        className={cn(
                          'absolute inset-0 flex items-center justify-center transition-opacity duration-150',
                          isCurrent
                            ? 'opacity-100'
                            : 'opacity-0 group-hover/ep:opacity-100'
                        )}
                      >
                        <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white backdrop-blur-md ring-1 ring-white/25">
                          <Play className="h-3 w-3 fill-current translate-x-[0.5px]" />
                        </span>
                      </span>

                      {ep.episodeNumber !== null && (
                        <span className="absolute left-1.5 bottom-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-white/92 backdrop-blur-xs tabular-nums">
                          E{ep.episodeNumber}
                        </span>
                      )}

                      {epWatched && !isCurrent && (
                        <span
                          aria-hidden="true"
                          className="absolute right-1.5 top-1.5 inline-flex h-4.5 w-4.5 items-center justify-center rounded-full bg-[#0070E0]/95 text-white shadow-xs"
                        >
                          <Check className="h-2.5 w-2.5" strokeWidth={3} />
                        </span>
                      )}

                      {resumePercent > 0 && (
                        <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/20">
                          <div
                            style={{ width: `${resumePercent}%` }}
                            className="h-full bg-[#0A84FF]"
                          />
                        </div>
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-[13.5px] font-semibold">
                          {ep.episodeNumber
                            ? interpolate(t.animeInsights.episodeTileAria, {
                                episode: ep.episodeNumber,
                              })
                            : `${t.driveWatch.videoLabel} ${idx + 1}`}
                        </p>
                      </div>
                      {cleanSubTitle && (
                        <p className="line-clamp-1 text-[12px] text-white/70">
                          {cleanSubTitle}
                        </p>
                      )}
                      <p className="truncate text-[11px] text-white/65 tabular-nums">
                        {statusLine}
                      </p>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

export const CinemaEpisodesDrawer = memo(
  CinemaEpisodesDrawerInner
) as typeof CinemaEpisodesDrawerInner;

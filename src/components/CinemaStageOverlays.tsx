import { memo } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, Cloud, FastForward, Play, RefreshCw, X } from 'lucide-react';
import { useI18n } from '@/src/hooks/useI18n';
import { interpolate } from '@/src/lib/i18n';
import { formatSkipChapterLabel } from '@/src/lib/cinema-a11y';
import { APPLE_EASE } from '@/src/lib/motion';
import { formatCleanEpisodeTitle } from '@/src/lib/player-utils';

interface CinemaErrorOverlayProps {
  open: boolean;
  canTryLiveTranscode: boolean;
  canSwitchToCloudPlayer: boolean;
  onRetry: () => void;
  onTryLiveTranscode: () => void;
  onSwitchToCloudPlayer: () => void;
}

export const CinemaErrorOverlay = memo(function CinemaErrorOverlay({
  open,
  canTryLiveTranscode,
  canSwitchToCloudPlayer,
  onRetry,
  onTryLiveTranscode,
  onSwitchToCloudPlayer,
}: CinemaErrorOverlayProps) {
  const { t } = useI18n();

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          data-cinema-control="true"
          data-testid="cinema-error-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="pointer-events-auto absolute inset-0 z-25 flex items-center justify-center bg-black/70 p-6"
        >
          <div className="replay-cinema-popover w-full max-w-[380px] rounded-2xl p-6 text-center space-y-4">
            <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full bg-white/10 text-white/90">
              <AlertTriangle className="h-6 w-6" strokeWidth={1.8} />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-[16px] font-semibold text-white">
                {t.cinemaPlayer.playbackErrorTitle}
              </h3>
              <p className="text-[13px] leading-relaxed text-white/65">
                {t.cinemaPlayer.playbackErrorSubtitle}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#0070E0] px-4 text-[13px] font-semibold text-white hover:bg-[#005EC4] cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{t.cinemaPlayer.retryPlayback}</span>
              </button>
              {canTryLiveTranscode && (
                <button
                  type="button"
                  onClick={onTryLiveTranscode}
                  className="replay-cinema-glass inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-[13px] font-medium text-white hover:bg-white/16 cursor-pointer"
                >
                  <span>{t.cinemaPlayer.tryLiveTranscode}</span>
                </button>
              )}
              {canSwitchToCloudPlayer && (
                <button
                  type="button"
                  onClick={onSwitchToCloudPlayer}
                  className="replay-cinema-glass inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-[13px] font-medium text-white hover:bg-white/16 cursor-pointer"
                >
                  <Cloud className="h-3.5 w-3.5" />
                  <span>{t.cinemaPlayer.switchToCloudPlayer}</span>
                </button>
              )}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
});

interface CinemaSkipChapterPillProps {
  open: boolean;
  chapterKind: string | null | undefined;
  prefersReducedMotion: boolean;
  onSkip: () => void;
  onDismiss: () => void;
}

export const CinemaSkipChapterPill = memo(function CinemaSkipChapterPill({
  open,
  chapterKind,
  prefersReducedMotion,
  onSkip,
  onDismiss,
}: CinemaSkipChapterPillProps) {
  const { t, locale } = useI18n();
  const skipLabel = formatSkipChapterLabel(
    chapterKind,
    locale,
    t.cinemaPlayer.skipIntro
  );

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          data-cinema-control="true"
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
          animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
          transition={
            prefersReducedMotion
              ? { duration: 0.01 }
              : { duration: 0.2, ease: APPLE_EASE }
          }
          className="replay-cinema-glass pointer-events-auto absolute right-4 bottom-[148px] sm:right-7 sm:bottom-[156px] z-20 inline-flex items-center rounded-full p-1 text-white"
        >
          <button
            type="button"
            onClick={onSkip}
            data-testid="cinema-skip-intro-button"
            className="inline-flex min-h-[34px] items-center gap-2 rounded-full px-3.5 py-1.5 text-[13px] font-semibold text-white transition-colors hover:bg-white hover:text-black cursor-pointer"
          >
            <span>{skipLabel}</span>
            <FastForward className="h-3.5 w-3.5" strokeWidth={2.1} />
          </button>
          <button
            type="button"
            onClick={onDismiss}
            aria-label={t.updater.close}
            data-testid="cinema-skip-intro-dismiss"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-white/65 hover:bg-white/14 hover:text-white transition-colors cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
});

interface CinemaUpNextCardProps {
  open: boolean;
  animeTitle: string;
  coverUrl?: string | null;
  nextEpisodeName: string;
  nextEpisodeNumber: number | null;
  autoPlayCountdown: number | null;
  prefersReducedMotion: boolean;
  onPlayNext: () => void;
  onCancel: () => void;
}

export const CinemaUpNextCard = memo(function CinemaUpNextCard({
  open,
  animeTitle,
  coverUrl,
  nextEpisodeName,
  nextEpisodeNumber,
  autoPlayCountdown,
  prefersReducedMotion,
  onPlayNext,
  onCancel,
}: CinemaUpNextCardProps) {
  const { t } = useI18n();

  const nextEpisodeHeadline = nextEpisodeNumber
    ? interpolate(t.animeInsights.episodeTileAria, {
        episode: nextEpisodeNumber,
      })
    : formatCleanEpisodeTitle(nextEpisodeName, animeTitle) || nextEpisodeName;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          data-cinema-control="true"
          data-testid="cinema-up-next-card"
          initial={
            prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.97 }
          }
          animate={
            prefersReducedMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }
          }
          exit={
            prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.97 }
          }
          transition={
            prefersReducedMotion
              ? { duration: 0.01 }
              : { duration: 0.22, ease: APPLE_EASE }
          }
          className="replay-cinema-popover pointer-events-auto absolute right-4 bottom-[148px] sm:right-7 sm:bottom-[156px] z-20 w-[332px] max-w-[88vw] rounded-2xl p-4 text-left space-y-3.5"
        >
          <div className="flex items-start gap-3">
            {coverUrl && (
              <img
                src={coverUrl}
                alt=""
                referrerPolicy="no-referrer"
                className="h-14 w-10 shrink-0 rounded-lg object-cover ring-1 ring-white/14"
              />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-[11.5px] font-semibold text-white/65 tabular-nums">
                {autoPlayCountdown !== null
                  ? interpolate(t.cinemaPlayer.upNextCountdown, {
                      seconds: autoPlayCountdown,
                    })
                  : t.cinemaPlayer.upNextLabel}
              </p>
              <p className="mt-0.5 truncate text-[14.5px] font-semibold text-white">
                {nextEpisodeHeadline}
              </p>
              <p className="truncate text-[12px] text-white/65">{animeTitle}</p>
            </div>
            <button
              type="button"
              onClick={onCancel}
              aria-label={t.cinemaPlayer.cancelAutoPlay}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/65 hover:bg-white/14 hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onPlayNext}
              className="inline-flex flex-1 h-10 sm:h-9 items-center justify-center gap-1.5 rounded-full bg-white px-4 text-[13px] font-semibold text-black hover:bg-white/90 transition-colors cursor-pointer"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              <span>{t.cinemaPlayer.playNextNow}</span>
            </button>
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex h-10 sm:h-9 items-center justify-center rounded-full border border-white/16 bg-white/8 px-3.5 text-[12.5px] font-medium text-white/85 hover:bg-white/16 transition-colors cursor-pointer"
            >
              {t.cinemaPlayer.cancelAutoPlay}
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
});

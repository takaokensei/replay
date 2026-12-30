import { memo } from 'react';
import {
  Check,
  Cloud,
  Maximize2,
  Minimize2,
  PictureInPicture2,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { AspectFillIcon, AspectFitIcon } from '@/src/components/CinemaIcons';
import { CinemaVolumeCapsule } from '@/src/components/CinemaVolumeCapsule';
import { cn } from '@/src/lib/utils';

export interface CinemaTopBarProps {
  osdVisible: boolean;
  isNativeOsdMode: boolean;
  isFullscreen: boolean;
  canUsePiP: boolean;
  videoFitMode: 'contain' | 'cover';
  showSwitchToDirect: boolean;
  volume: number;
  isMuted: boolean;
  markableEpisodeNumber: number | null;
  isCurrentEpisodeWatched: boolean;
  prefersReducedMotion: boolean;
  labels: {
    closePlayer: string;
    enterFullscreen: string;
    exitFullscreen: string;
    pictureInPicture: string;
    fitOriginal: string;
    fitFill: string;
    switchToDirectPlayer: string;
    mute: string;
    unmute: string;
    volumeAria: string;
    markWatchedLabel: string;
  };
  onPointerEnterControls: () => void;
  onPointerLeaveControls: () => void;
  onExitPlayer: () => void;
  onToggleFullscreen: () => void;
  onTogglePictureInPicture: () => void;
  onToggleVideoFit: () => void;
  onToggleStreamMode: () => void;
  onChangeVolume: (nextVolume: number) => void;
  onToggleMute: () => void;
  onMarkEpisodeWatched: () => void;
}

/**
 * Memoized top floating Apple TV / macOS Tahoe capsule bar for AnimeCinemaPlayer.
 * Receives zero high-frequency playback time props so 60fps progress ticks and
 * timeline hover scrubs never re-render top window/volume/watched controls.
 */
export const CinemaTopBar = memo(function CinemaTopBar({
  osdVisible,
  isNativeOsdMode,
  isFullscreen,
  canUsePiP,
  videoFitMode,
  showSwitchToDirect,
  volume,
  isMuted,
  markableEpisodeNumber,
  isCurrentEpisodeWatched,
  prefersReducedMotion,
  labels,
  onPointerEnterControls,
  onPointerLeaveControls,
  onExitPlayer,
  onToggleFullscreen,
  onTogglePictureInPicture,
  onToggleVideoFit,
  onToggleStreamMode,
  onChangeVolume,
  onToggleMute,
  onMarkEpisodeWatched,
}: CinemaTopBarProps) {
  const fullscreenLabel = isFullscreen
    ? labels.exitFullscreen
    : labels.enterFullscreen;
  const fitLabel =
    videoFitMode === 'cover' ? labels.fitOriginal : labels.fitFill;

  return (
    <div
      data-cinema-control="true"
      onMouseEnter={onPointerEnterControls}
      onMouseLeave={onPointerLeaveControls}
      className={cn(
        'absolute inset-x-0 top-0 z-30 flex items-center justify-between gap-3 px-4 pt-4 sm:px-7 sm:pt-6 transition-[opacity,transform] duration-200 ease-out',
        osdVisible
          ? 'pointer-events-auto opacity-100 translate-y-0'
          : 'pointer-events-none opacity-0 -translate-y-2'
      )}
    >
      {/* Top-Left Floating Liquid Glass Window/Stage Control Pill */}
      <div className="replay-cinema-glass inline-flex h-11 sm:h-10 items-center gap-0.5 rounded-full p-1 text-white">
        <motion.button
          type="button"
          whileTap={prefersReducedMotion ? undefined : { scale: 0.9 }}
          onClick={onExitPlayer}
          aria-label={labels.closePlayer}
          title={labels.closePlayer}
          data-testid="cinema-close-button"
          className="inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-full text-white/92 transition-colors hover:bg-white/15 cursor-pointer"
        >
          <X className="h-[17px] w-[17px]" strokeWidth={2.2} />
        </motion.button>

        {isNativeOsdMode && (
          <>
            <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-white/16" />

            <button
              type="button"
              onClick={onToggleFullscreen}
              aria-label={fullscreenLabel}
              title={fullscreenLabel}
              data-testid="cinema-fullscreen-button"
              className="replay-cinema-press inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-full text-white/90 hover:bg-white/15 hover:text-white cursor-pointer"
            >
              {isFullscreen ? (
                <Minimize2 className="h-[15.5px] w-[15.5px]" strokeWidth={2.1} />
              ) : (
                <Maximize2 className="h-[15.5px] w-[15.5px]" strokeWidth={2.1} />
              )}
            </button>

            {canUsePiP && (
              <button
                type="button"
                onClick={onTogglePictureInPicture}
                aria-label={labels.pictureInPicture}
                title={labels.pictureInPicture}
                className="replay-cinema-press hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-full text-white/85 hover:bg-white/15 hover:text-white cursor-pointer"
              >
                <PictureInPicture2 className="h-[16px] w-[16px]" strokeWidth={1.95} />
              </button>
            )}

            <button
              type="button"
              onClick={onToggleVideoFit}
              aria-label={fitLabel}
              title={fitLabel}
              data-testid="cinema-fit-toggle"
              className={cn(
                'replay-cinema-press hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-full cursor-pointer',
                videoFitMode === 'cover'
                  ? 'bg-white/22 text-white'
                  : 'text-white/85 hover:bg-white/15 hover:text-white'
              )}
            >
              {videoFitMode === 'cover' ? (
                <AspectFitIcon className="h-[17px] w-[17px]" />
              ) : (
                <AspectFillIcon className="h-[17px] w-[17px]" />
              )}
            </button>
          </>
        )}
      </div>

      {/* Top-Right Floating Liquid Glass Volume Capsule + Watched CTA */}
      <div className="flex shrink-0 items-center gap-2">
        {showSwitchToDirect && (
          <button
            type="button"
            onClick={onToggleStreamMode}
            className="replay-cinema-glass replay-cinema-press inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-medium text-white/92 hover:bg-white/16 whitespace-nowrap cursor-pointer"
          >
            <Cloud className="h-3.5 w-3.5 text-white/75" />
            <span>{labels.switchToDirectPlayer}</span>
          </button>
        )}

        {isNativeOsdMode && (
          <CinemaVolumeCapsule
            volume={volume}
            isMuted={isMuted}
            onChangeVolume={onChangeVolume}
            onToggleMute={onToggleMute}
            muteLabel={labels.mute}
            unmuteLabel={labels.unmute}
            sliderAriaLabel={labels.volumeAria}
          />
        )}

        {markableEpisodeNumber !== null && (
          <button
            type="button"
            onClick={onMarkEpisodeWatched}
            data-testid="cinema-mark-watched-button"
            className={cn(
              'replay-cinema-press inline-flex h-11 sm:h-10 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-medium whitespace-nowrap cursor-pointer',
              isCurrentEpisodeWatched
                ? 'replay-cinema-glass text-white/85 hover:bg-white/16 hover:text-white'
                : 'bg-[#0070E0] text-white shadow-[0_8px_24px_rgba(0,112,224,0.44),inset_0_1px_0_rgba(255,255,255,0.28)] hover:bg-[#005EC4]'
            )}
          >
            <Check
              className={cn(
                'h-3.5 w-3.5',
                isCurrentEpisodeWatched && 'text-white/85'
              )}
              strokeWidth={2.5}
            />
            <span className="hidden sm:inline">{labels.markWatchedLabel}</span>
            <span className="sm:hidden">Ep {markableEpisodeNumber}</span>
          </button>
        )}
      </div>
    </div>
  );
});

import { memo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Volume1, Volume2, VolumeX } from 'lucide-react';
import { computeVolumeSliderKeyTarget } from '@/src/lib/cinema-a11y';
import { clampVolume } from '@/src/lib/player-utils';
import { cn } from '@/src/lib/utils';

interface CinemaVolumeCapsuleProps {
  volume: number;
  isMuted: boolean;
  onChangeVolume: (nextVolume: number) => void;
  onToggleMute: () => void;
  muteLabel: string;
  unmuteLabel: string;
  sliderAriaLabel: string;
}

/**
 * macOS Tahoe Apple TV+ Top-Right Liquid Glass Volume Capsule.
 * Replaces raw browser `<input type="range">` with a precision pill track
 * supporting pointer-capture drag, scroll-wheel fine adjustments, and keyboard.
 */
export const CinemaVolumeCapsule = memo(function CinemaVolumeCapsule({
  volume,
  isMuted,
  onChangeVolume,
  onToggleMute,
  muteLabel,
  unmuteLabel,
  sliderAriaLabel,
}: CinemaVolumeCapsuleProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragPointer, setDragPointer] = useState<number | null>(null);

  const effectiveVolume = isMuted ? 0 : volume;
  const percent = Math.round(effectiveVolume * 100);

  const updateFromClientX = (clientX: number) => {
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = (clientX - rect.left) / rect.width;
    onChangeVolume(clampVolume(ratio));
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !e.isPrimary || dragPointer !== null) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragPointer(e.pointerId);
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragPointer !== e.pointerId || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    updateFromClientX(e.clientX);
  };

  const finishDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    // The browser releases capture on pointerup and pointercancel.
    if (dragPointer === e.pointerId) setDragPointer(null);
  };

  return (
    <div
      data-cinema-control="true"
      onWheel={(e) => {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.05 : -0.05;
        onChangeVolume(clampVolume(effectiveVolume + delta));
      }}
      className="replay-cinema-glass group/vol inline-flex h-11 w-11 sm:h-10 sm:w-auto items-center justify-center sm:justify-start gap-1 rounded-full p-0 sm:pl-1.5 sm:pr-3.5 text-white"
    >
      <button
        type="button"
        onClick={onToggleMute}
        aria-label={isMuted || volume === 0 ? unmuteLabel : muteLabel}
        data-testid="cinema-mute-button"
        className="inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-full text-white/92 transition-colors hover:bg-white/14 cursor-pointer"
      >
        {isMuted || volume === 0 ? (
          <VolumeX className="h-[17px] w-[17px]" strokeWidth={1.95} />
        ) : volume < 0.5 ? (
          <Volume1 className="h-[17px] w-[17px]" strokeWidth={1.95} />
        ) : (
          <Volume2 className="h-[17px] w-[17px]" strokeWidth={1.95} />
        )}
      </button>

      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={sliderAriaLabel}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={`${percent}%`}
        data-testid="cinema-volume-slider"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onLostPointerCapture={finishDrag}
        onKeyDown={(e) => {
          const nextVol = computeVolumeSliderKeyTarget(e.key, effectiveVolume);
          if (nextVol === null) return;
          e.preventDefault();
          e.stopPropagation();
          onChangeVolume(nextVol);
        }}
        className="hidden sm:flex touch-none h-7 w-[76px] items-center cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--accent)] focus-visible:outline-offset-2 rounded-full"
      >
        <div
          className={cn(
            'relative w-full overflow-hidden rounded-full bg-white/24 transition-[height] duration-150',
            dragPointer !== null ? 'h-[7px]' : 'h-[5px] group-hover/vol:h-[7px]'
          )}
        >
          <div
            style={{ width: `${percent}%` }}
            className="absolute inset-y-0 left-0 rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.4)]"
          />
        </div>
      </div>
    </div>
  );
});

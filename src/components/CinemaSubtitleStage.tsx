import { memo, useEffect, useRef } from 'react';
import {
  SUBTITLE_COLOR_HEX_MAP,
  SUBTITLE_FONT_CSS_MAP,
  type SubtitleBottomPosition,
  type SubtitleFontFamily,
  type SubtitleFontSize,
  type SubtitleTextColor,
  type SubtitleVisualStyle,
} from '@/src/lib/player-prefs';
import { doesScrubPreviewOverlapSubtitle } from '@/src/lib/player-utils';
import { type PartitionedActiveSubtitleCues } from '@/src/lib/subtitles';
import { cn } from '@/src/lib/utils';

const SUBTITLE_FONT_CLASS_MAP: Record<SubtitleFontSize, string> = {
  small: 'text-[15.5px] sm:text-[18px]',
  medium: 'text-[19px] sm:text-[23px]',
  large: 'text-[23px] sm:text-[29px]',
  xlarge: 'text-[27px] sm:text-[35px]',
};

const SUBTITLE_BOX_CLASS_MAP: Record<SubtitleVisualStyle, string> = {
  shadow: '[text-shadow:0_2px_6px_rgba(0,0,0,0.95),0_0_16px_rgba(0,0,0,0.85)]',
  glass: 'replay-cinema-glass rounded-2xl px-4 py-1.5',
  'high-contrast': 'rounded-lg bg-black/92 px-3.5 py-1',
  outline:
    '[text-shadow:-1.5px_-1.5px_0_#000,1.5px_-1.5px_0_#000,-1.5px_1.5px_0_#000,1.5px_1.5px_0_#000,0_3px_10px_rgba(0,0,0,0.92)]',
};

const SUBTITLE_RESTING_BOTTOM_PX_MAP: Record<SubtitleBottomPosition, number> = {
  low: 24,
  normal: 44,
  high: 84,
};

const ESTIMATED_CHAR_PX_MAP: Record<SubtitleFontSize, number> = {
  small: 9.5,
  medium: 11.5,
  large: 14,
  xlarge: 16,
};

interface CinemaSubtitleStageProps {
  partitionedCues: PartitionedActiveSubtitleCues;
  osdVisible: boolean;
  isScrubPreviewActive: boolean;
  hoverPercent: number;
  stageWidth: number;
  subtitleSize: SubtitleFontSize;
  subtitleFontFamily: SubtitleFontFamily;
  subtitleColor: SubtitleTextColor;
  subtitleStyle: SubtitleVisualStyle;
  subtitleBottomPosition: SubtitleBottomPosition;
}

export const CinemaSubtitleStage = memo(function CinemaSubtitleStage({
  partitionedCues,
  osdVisible,
  isScrubPreviewActive,
  hoverPercent,
  stageWidth,
  subtitleSize,
  subtitleFontFamily,
  subtitleColor,
  subtitleStyle,
  subtitleBottomPosition,
}: CinemaSubtitleStageProps) {
  const subtitleOverlayRef = useRef<HTMLDivElement | null>(null);
  const measuredSubtitleWidthRef = useRef(0);

  const { positioned: positionedCues, top: topCues, bottom: bottomCues } = partitionedCues;

  // Measure rendered bottom subtitle width post-paint (never during React render)
  // so scrubber hover collision checks stay free of synchronous layout thrashing.
  useEffect(() => {
    const overlayEl = subtitleOverlayRef.current;
    if (!overlayEl || bottomCues.length === 0) {
      measuredSubtitleWidthRef.current = 0;
      return;
    }
    let maxWidth = 0;
    for (const child of Array.from(overlayEl.children)) {
      const width = (child as HTMLElement).getBoundingClientRect().width;
      if (width > maxWidth) maxWidth = width;
    }
    measuredSubtitleWidthRef.current = maxWidth;
  }, [bottomCues, subtitleSize, subtitleFontFamily, stageWidth]);

  if (positionedCues.length === 0 && topCues.length === 0 && bottomCues.length === 0) {
    return null;
  }

  const subtitleFontClass = SUBTITLE_FONT_CLASS_MAP[subtitleSize];
  const subtitleBoxClass = SUBTITLE_BOX_CLASS_MAP[subtitleStyle];
  const subtitleRestingBottomPx = SUBTITLE_RESTING_BOTTOM_PX_MAP[subtitleBottomPosition];
  const osdRestingBottomPx = Math.max(176, subtitleRestingBottomPx + 132);

  let shouldLiftForPreview = false;
  if (bottomCues.length > 0 && isScrubPreviewActive && osdRestingBottomPx < 224) {
    const effectiveStageWidth = stageWidth > 0 ? stageWidth : 1280;
    let measuredSubWidth = measuredSubtitleWidthRef.current;
    if (measuredSubWidth <= 0) {
      const longestChars = bottomCues.reduce(
        (max, cue) =>
          Math.max(max, ...cue.lines.map((line) => line.trim().length)),
        0
      );
      const charPx = ESTIMATED_CHAR_PX_MAP[subtitleSize];
      measuredSubWidth = Math.min(effectiveStageWidth * 0.8, longestChars * charPx + 24);
    }
    shouldLiftForPreview = doesScrubPreviewOverlapSubtitle({
      stageWidth: effectiveStageWidth,
      subtitleWidth: measuredSubWidth,
      hoverPercent,
    });
  }

  const bottomOffsetPx = shouldLiftForPreview
    ? 236
    : osdVisible
      ? osdRestingBottomPx
      : subtitleRestingBottomPx;

  return (
    <>
      {/* Layer 1: Positioned ASS Signs & Typesetting (\pos / \move) */}
      {positionedCues.length > 0 && (
        <div
          aria-live="off"
          data-testid="cinema-positioned-subtitles"
          className="pointer-events-none absolute inset-0 z-[14] overflow-hidden"
        >
          {positionedCues.map((item, idx) => (
            <div
              key={`${item.cue.id}-${idx}`}
              data-testid="cinema-positioned-cue"
              style={{
                left: `${item.leftPercent}%`,
                top: `${item.topPercent}%`,
                transform: item.transform,
                textAlign: item.textAlign,
                fontFamily: SUBTITLE_FONT_CSS_MAP[subtitleFontFamily],
              }}
              className="pointer-events-none absolute max-w-[36%] rounded-md bg-black/68 px-2 py-0.5 text-[12px] sm:text-[13px] md:text-[15px] font-medium leading-[1.24] tracking-[-0.005em] text-white/95 shadow-[0_2px_8px_rgba(0,0,0,0.65)] ring-1 ring-white/10"
            >
              {item.cue.lines.map((line, i) => (
                <p key={`${item.cue.id}-${idx}-${i}`} className="m-0">
                  {line}
                </p>
              ))}
            </div>
          ))}
        </div>
      )}

      {/* Layer 2: Top-Aligned Cues (\an7 / \an8 / \an9 without explicit \pos) */}
      {topCues.length > 0 && (
        <div
          aria-live="off"
          data-testid="cinema-top-subtitles"
          style={{
            top: osdVisible ? '76px' : '24px',
          }}
          className="pointer-events-none absolute inset-x-6 sm:inset-x-16 z-[15] flex flex-col items-center gap-1 text-center transition-[top] duration-200 ease-out"
        >
          {topCues.map((cue, idx) => (
            <div
              key={`${cue.id}-${idx}`}
              style={{
                fontFamily: SUBTITLE_FONT_CSS_MAP[subtitleFontFamily],
                color: SUBTITLE_COLOR_HEX_MAP[subtitleColor],
              }}
              className={cn(
                'max-w-[74ch] font-medium leading-[1.35] tracking-[-0.005em]',
                subtitleFontClass,
                subtitleBoxClass
              )}
            >
              {cue.lines.map((line, i) => (
                <p key={`${cue.id}-${idx}-${i}`} className="m-0">
                  {line}
                </p>
              ))}
            </div>
          ))}
        </div>
      )}

      {/* Layer 3: Standard Bottom Dialogue Cues */}
      {bottomCues.length > 0 && (
        <div
          ref={subtitleOverlayRef}
          aria-live="off"
          data-testid="cinema-subtitle-overlay"
          data-subtitle-font={subtitleFontFamily}
          data-subtitle-color={subtitleColor}
          data-subtitle-style={subtitleStyle}
          style={{
            bottom: `${bottomOffsetPx}px`,
          }}
          className="pointer-events-none absolute inset-x-6 sm:inset-x-16 z-[15] flex flex-col items-center gap-1.5 text-center transition-[bottom] duration-200 ease-out"
        >
          {bottomCues.map((cue, idx) => (
            <div
              key={`${cue.id}-${idx}`}
              style={{
                fontFamily: SUBTITLE_FONT_CSS_MAP[subtitleFontFamily],
                color: SUBTITLE_COLOR_HEX_MAP[subtitleColor],
              }}
              className={cn(
                'max-w-[78ch] font-medium leading-[1.38] tracking-[-0.005em]',
                subtitleFontClass,
                subtitleBoxClass
              )}
            >
              {cue.lines.map((line, i) => (
                <p key={`${cue.id}-${idx}-${i}`} className="m-0">
                  {line}
                </p>
              ))}
            </div>
          ))}
        </div>
      )}
    </>
  );
});

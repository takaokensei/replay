import { useLayoutEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { buildNextSteamCoverFallbackUrl } from '@/src/lib/games-logic';
import {
  isImageUrlLoaded,
  markImageUrlLoaded,
  type ImageLoadingMode,
} from '@/src/lib/image-cache';
import { APPLE_SPRING_GENTLE } from '@/src/lib/motion';
import { useI18n } from '@/src/hooks/useI18n';
import { cn } from '@/src/lib/utils';

interface GameCoverProps {
  title: string;
  developer: string;
  releaseYear: number;
  coverUrl: string | null;
  accentTone?: string;
  className?: string;
  layoutId?: string;
  compact?: boolean;
  /** Above-the-fold LCP cover: loads eagerly with fetchPriority="high". */
  priority?: boolean;
  /** Fine-grained loading tier: 'priority' (eager+high), 'eager' (eager), or 'lazy'. */
  loadingMode?: ImageLoadingMode;
}

const SLEEVE_PALETTES: Record<
  string,
  {
    bg: string;
    ink: string;
    muted: string;
    stroke: string;
    accent: string;
    motif: 'diamonds' | 'compass' | 'rings';
  }
> = {
  emerald: {
    bg: '#163026',
    ink: '#F3EFE6',
    muted: 'rgba(243, 239, 230, 0.68)',
    stroke: 'rgba(243, 239, 230, 0.22)',
    accent: '#D8B26E',
    motif: 'diamonds',
  },
  stone: {
    bg: '#23201C',
    ink: '#ECE5D8',
    muted: 'rgba(236, 229, 216, 0.68)',
    stroke: 'rgba(236, 229, 216, 0.22)',
    accent: '#C9B596',
    motif: 'compass',
  },
  slate: {
    bg: '#1E242B',
    ink: '#F2F4F7',
    muted: 'rgba(242, 244, 247, 0.65)',
    stroke: 'rgba(242, 244, 247, 0.2)',
    accent: '#8FA7C4',
    motif: 'rings',
  },
  amber: {
    bg: '#292118',
    ink: '#F5EEE3',
    muted: 'rgba(245, 238, 227, 0.65)',
    stroke: 'rgba(245, 238, 227, 0.2)',
    accent: '#D9A85B',
    motif: 'rings',
  },
  crimson: {
    bg: '#2B191D',
    ink: '#F7EFEF',
    muted: 'rgba(247, 239, 239, 0.65)',
    stroke: 'rgba(247, 239, 239, 0.2)',
    accent: '#D97B73',
    motif: 'diamonds',
  },
  indigo: {
    bg: '#1D2233',
    ink: '#F0F2FA',
    muted: 'rgba(240, 242, 250, 0.65)',
    stroke: 'rgba(240, 242, 250, 0.2)',
    accent: '#91A3D8',
    motif: 'rings',
  },
  teal: {
    bg: '#19292B',
    ink: '#EDF4F5',
    muted: 'rgba(237, 244, 245, 0.65)',
    stroke: 'rgba(237, 244, 245, 0.2)',
    accent: '#7FB3B8',
    motif: 'compass',
  },
};

export function GameCover({
  title,
  developer,
  releaseYear,
  coverUrl,
  accentTone = 'slate',
  className,
  layoutId,
  compact = false,
  priority = false,
  loadingMode,
}: GameCoverProps) {
  const effectiveLoadingMode: ImageLoadingMode =
    loadingMode ?? (priority ? 'priority' : 'lazy');
  const { locale } = useI18n();
  const officialCoverAlt =
    locale === 'pt-BR'
      ? `Capa oficial de ${title}`
      : locale === 'ja'
        ? `${title}の公式カバー`
        : `Official cover of ${title}`;
  const editorialCoverLabel =
    locale === 'pt-BR'
      ? `Capa editorial de ${title}`
      : locale === 'ja'
        ? `${title}のカバー`
        : `Editorial cover of ${title}`;
  const [activeSrc, setActiveSrc] = useState<string | null>(coverUrl);
  const [imageFailed, setImageFailed] = useState(false);
  const [imageLoaded, setImageLoaded] = useState<boolean>(() =>
    isImageUrlLoaded(coverUrl)
  );
  const prevCoverUrlRef = useRef<string | null>(coverUrl);
  const imgRef = useRef<HTMLImageElement | null>(null);

  // Sync only when coverUrl prop genuinely changes (never clobber loaded state on mount)
  if (prevCoverUrlRef.current !== coverUrl) {
    prevCoverUrlRef.current = coverUrl;
    setActiveSrc(coverUrl);
    setImageFailed(false);
    setImageLoaded(isImageUrlLoaded(coverUrl));
  }

  const isEditorialSleeve =
    !activeSrc || activeSrc.startsWith('sleeve:') || imageFailed;

  const sleeveKey =
    coverUrl && coverUrl.startsWith('sleeve:')
      ? coverUrl.replace('sleeve:', '')
      : accentTone;
  const palette =
    SLEEVE_PALETTES[sleeveKey === 'sepia' ? 'stone' : sleeveKey] ??
    SLEEVE_PALETTES.slate;

  const handleImageError = () => {
    if (activeSrc) {
      const steamFallback = buildNextSteamCoverFallbackUrl(activeSrc);
      if (steamFallback && steamFallback !== activeSrc) {
        setActiveSrc(steamFallback);
        setImageLoaded(isImageUrlLoaded(steamFallback));
        return;
      }
    }
    setImageFailed(true);
  };

  // Detect already-cached images immediately after DOM commit so remounts (e.g. post-login) never stay grey
  useLayoutEffect(() => {
    const img = imgRef.current;
    if (!img || !activeSrc || isEditorialSleeve) return;
    if (img.complete) {
      if (img.naturalWidth > 0) {
        markImageUrlLoaded(activeSrc);
        setImageLoaded(true);
      } else {
        handleImageError();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSrc, isEditorialSleeve]);

  const frameClassName = cn(
    'replay-cover-frame relative aspect-[2/3] w-full overflow-hidden rounded-[14px] bg-[var(--bg-subtle)] select-none',
    className
  );

  const innerContent = (
    <>
      {!isEditorialSleeve && activeSrc ? (
        <>
          {!imageLoaded && (
            <div
              aria-hidden="true"
              className="replay-skeleton-shimmer absolute inset-0"
            />
          )}
          <img
            ref={imgRef}
            src={activeSrc}
            alt={officialCoverAlt}
            width={400}
            height={600}
            referrerPolicy="no-referrer"
            loading={effectiveLoadingMode === 'lazy' ? 'lazy' : 'eager'}
            fetchPriority={effectiveLoadingMode === 'priority' ? 'high' : undefined}
            decoding="async"
            onLoad={() => {
              markImageUrlLoaded(activeSrc);
              setImageLoaded(true);
            }}
            onError={handleImageError}
            className={cn(
              'replay-cover-img-zoom h-full w-full object-cover transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.23,1,0.32,1)]',
              imageLoaded ? 'opacity-100' : 'opacity-0'
            )}
          />
        </>
      ) : (
        <div
          className={cn(
            'relative flex h-full w-full flex-col justify-between',
            compact ? 'p-2.5' : 'p-4 sm:p-5'
          )}
          style={{ backgroundColor: palette.bg, color: palette.ink }}
          aria-label={editorialCoverLabel}
        >
          <svg
            viewBox="0 0 240 360"
            fill="none"
            className="pointer-events-none absolute inset-0 h-full w-full"
            aria-hidden="true"
          >
            <rect
              x="14"
              y="14"
              width="212"
              height="332"
              rx="6"
              stroke={palette.stroke}
              strokeWidth="1"
            />
            {palette.motif === 'diamonds' && (
              <g>
                <polygon
                  points="120,82 164,156 120,230 76,156"
                  stroke={palette.accent}
                  strokeWidth="1.4"
                  fill="none"
                />
                <polygon
                  points="120,108 148,156 120,204 92,156"
                  fill={palette.accent}
                  fillOpacity="0.16"
                />
                <circle cx="120" cy="156" r="5" fill={palette.accent} />
                <line
                  x1="44"
                  y1="156"
                  x2="196"
                  y2="156"
                  stroke={palette.stroke}
                  strokeWidth="0.9"
                />
              </g>
            )}
            {palette.motif === 'compass' && (
              <g>
                <circle
                  cx="120"
                  cy="152"
                  r="58"
                  stroke={palette.stroke}
                  strokeWidth="1"
                />
                <circle
                  cx="120"
                  cy="152"
                  r="40"
                  stroke={palette.accent}
                  strokeWidth="1.2"
                  strokeDasharray="3 4"
                />
                <line
                  x1="120"
                  y1="78"
                  x2="120"
                  y2="226"
                  stroke={palette.stroke}
                  strokeWidth="1"
                />
                <line
                  x1="46"
                  y1="152"
                  x2="194"
                  y2="152"
                  stroke={palette.stroke}
                  strokeWidth="1"
                />
                <polygon
                  points="120,106 128,152 120,198 112,152"
                  fill={palette.accent}
                  fillOpacity="0.28"
                  stroke={palette.accent}
                  strokeWidth="1"
                />
              </g>
            )}
            {palette.motif === 'rings' && (
              <g>
                <circle
                  cx="120"
                  cy="152"
                  r="56"
                  stroke={palette.stroke}
                  strokeWidth="1"
                />
                <circle
                  cx="120"
                  cy="152"
                  r="34"
                  stroke={palette.accent}
                  strokeWidth="1.3"
                />
                <circle
                  cx="120"
                  cy="152"
                  r="10"
                  fill={palette.accent}
                  fillOpacity="0.35"
                />
              </g>
            )}
          </svg>

          {/* Keep top-right clear for card favorite button; scale cleanly when compact */}
          <div
            className={cn(
              'relative z-10 flex items-center font-medium tracking-wide tabular-nums',
              compact ? 'text-[9px]' : 'pr-9 text-[11px]'
            )}
          >
            <span style={{ color: palette.accent }}>{releaseYear}</span>
          </div>

          <div className={cn('relative z-10', compact ? 'space-y-0.5' : 'space-y-1')}>
            <p
              className={cn(
                'apple-display font-semibold leading-tight tracking-tight',
                compact
                  ? 'text-[11.5px] line-clamp-2'
                  : 'text-[16px] sm:text-[18px] line-clamp-3'
              )}
            >
              {title}
            </p>
            {!compact && (
              <p
                style={{ color: palette.muted }}
                className="truncate text-[11px] font-medium"
              >
                {developer}
              </p>
            )}
          </div>
        </div>
      )}

      <div
        className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-inset ring-[var(--cover-ring)] shadow-[inset_0_1px_0_var(--cover-specular)]"
        aria-hidden="true"
      />
    </>
  );

  if (layoutId) {
    return (
      <motion.div
        layoutId={layoutId}
        transition={APPLE_SPRING_GENTLE}
        className={frameClassName}
      >
        {innerContent}
      </motion.div>
    );
  }

  return <div className={frameClassName}>{innerContent}</div>;
}

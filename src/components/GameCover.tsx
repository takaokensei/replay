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

export function GameCover({
  title,
  developer,
  releaseYear,
  coverUrl,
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

  // Derive a compact title mark, including non-Latin titles, without repeating
  // the full caption directly below the artwork.
  const words = title.match(/[\p{L}\p{N}]+/gu) ?? [];
  const mark = words.length > 1
    ? words.slice(0, 3).map(word => Array.from(word)[0]).join('')
    : Array.from(words[0] ?? '•').slice(0, 2).join('');
  const tone = Array.from(title).reduce((sum, c) => sum + c.codePointAt(0)!, 0) % 4;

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
            key={activeSrc}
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
              'replay-cover-img-zoom h-full w-full object-cover motion-safe:transition-[opacity,transform] motion-safe:duration-[140ms,220ms] ease-[cubic-bezier(0.23,1,0.32,1)]',
              imageLoaded ? 'opacity-100' : 'opacity-0'
            )}
          />
        </>
      ) : (
        <div
          role="img"
          aria-label={editorialCoverLabel}
          className={cn('replay-sleeve', compact && 'replay-sleeve-wide')}
          data-tone={tone}
        >
          <span aria-hidden="true" className="tabular-nums">{releaseYear}</span>
          <span aria-hidden="true" className="replay-sleeve-mark">{mark}</span>
          {!compact && <span aria-hidden="true" className="truncate">{developer}</span>}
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

import { useEffect, useRef, useState } from 'react';
import { buildDriveThumbUrl, formatVideoTime } from '@/src/lib/player-utils';

interface CinemaScrubberPreviewProps {
  hoverTime: number | null;
  hoverPercent: number;
  duration: number;
  directVideoSrc: string | null;
  driveThumbBaseUrl: string | null;
  playbackMode: 'direct' | 'transcode' | 'cloud';
  hoverChapterTitle?: string | null;
}

/**
 * Apple TV+ / Netflix 16:9 Live Video Frame Thumbnail Preview floating above
 * the timeline scrubber. Uses an offscreen `<video>` + `<canvas>` frame sampler
 * for direct/local streams (cached per 2s bucket) and debounced, preloaded
 * server FFmpeg keyframes for Drive transcoded streams.
 *
 * Critically: NEVER displays an empty solid black rectangle while a remote
 * thumbnail is loading or unavailable — falls back cleanly to the sleek Apple
 * TV+ timecode pill until a real decoded frame (`naturalWidth > 0`) is ready.
 */
export function CinemaScrubberPreview({
  hoverTime,
  hoverPercent,
  duration,
  directVideoSrc,
  driveThumbBaseUrl,
  playbackMode,
  hoverChapterTitle = null,
}: CinemaScrubberPreviewProps) {
  const [displayedSrc, setDisplayedSrc] = useState<string | null>(null);

  const offscreenVideoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cacheRef = useRef<Map<number, string>>(new Map());
  const driveLoadedCacheRef = useRef<Map<number, string>>(new Map());
  const pendingBucketRef = useRef<number | null>(null);
  const seekingRef = useRef(false);
  const driveRequestIdRef = useRef(0);

  const canSampleLocal =
    playbackMode === 'direct' && Boolean(directVideoSrc);

  // Initialize hidden offscreen <video> sampler when source changes
  useEffect(() => {
    cacheRef.current.clear();
    driveLoadedCacheRef.current.clear();
    setDisplayedSrc(null);
    pendingBucketRef.current = null;
    seekingRef.current = false;
    driveRequestIdRef.current += 1;

    if (!canSampleLocal || !directVideoSrc || typeof document === 'undefined') {
      return;
    }

    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'metadata';
    v.crossOrigin = 'anonymous';
    v.src = directVideoSrc;
    offscreenVideoRef.current = v;

    if (!canvasRef.current) {
      const c = document.createElement('canvas');
      c.width = 192;
      c.height = 108;
      canvasRef.current = c;
    }

    const captureCurrent = () => {
      seekingRef.current = false;
      const bucket = Math.floor(v.currentTime / 2) * 2;
      const canvas = canvasRef.current;
      if (canvas && v.videoWidth > 0 && v.videoHeight > 0) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          try {
            ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.68);
            if (cacheRef.current.size >= 60) {
              const firstKey = cacheRef.current.keys().next().value;
              if (firstKey !== undefined) cacheRef.current.delete(firstKey);
            }
            cacheRef.current.set(bucket, dataUrl);
            setDisplayedSrc(dataUrl);
          } catch {
            // Tainted canvas fallback: keep timestamp-only preview cleanly
          }
        }
      }

      if (
        pendingBucketRef.current !== null &&
        pendingBucketRef.current !== bucket
      ) {
        const nextBucket = pendingBucketRef.current;
        pendingBucketRef.current = null;
        if (cacheRef.current.has(nextBucket)) {
          setDisplayedSrc(cacheRef.current.get(nextBucket) ?? null);
        } else {
          seekingRef.current = true;
          v.currentTime = nextBucket;
        }
      }
    };

    v.addEventListener('seeked', captureCurrent);

    return () => {
      v.removeEventListener('seeked', captureCurrent);
      v.pause();
      v.removeAttribute('src');
      v.load();
      offscreenVideoRef.current = null;
    };
  }, [canSampleLocal, directVideoSrc, driveThumbBaseUrl, playbackMode]);

  // Sample frame for current hoverTime bucket
  useEffect(() => {
    if (hoverTime === null || duration <= 0) return;

    if (canSampleLocal) {
      const bucket = Math.max(0, Math.floor(hoverTime / 2) * 2);
      const cached = cacheRef.current.get(bucket);
      if (cached) {
        setDisplayedSrc(cached);
        return;
      }

      const v = offscreenVideoRef.current;
      if (!v || v.readyState < 1) return;

      if (seekingRef.current) {
        pendingBucketRef.current = bucket;
      } else {
        seekingRef.current = true;
        try {
          v.currentTime = Math.min(bucket, Math.max(0, (v.duration || duration) - 0.25));
        } catch {
          seekingRef.current = false;
        }
      }
      return;
    }

    if (playbackMode === 'transcode' && driveThumbBaseUrl) {
      const bucket = Math.max(0, Math.floor(hoverTime / 4) * 4);
      const cachedUrl = driveLoadedCacheRef.current.get(bucket);
      if (cachedUrl) {
        setDisplayedSrc(cachedUrl);
        return;
      }

      // Debounce remote FFmpeg keyframe extraction and preload offscreen so we
      // never show an empty black placeholder box while scrubbing or on error.
      const reqId = ++driveRequestIdRef.current;
      const timer = window.setTimeout(() => {
        const thumbUrl = buildDriveThumbUrl(driveThumbBaseUrl, bucket);
        const probe = new Image();
        probe.onload = () => {
          if (probe.naturalWidth > 0 && probe.naturalHeight > 0) {
            if (driveLoadedCacheRef.current.size >= 64) {
              const oldest = driveLoadedCacheRef.current.keys().next().value;
              if (oldest !== undefined) driveLoadedCacheRef.current.delete(oldest);
            }
            driveLoadedCacheRef.current.set(bucket, thumbUrl);
            if (driveRequestIdRef.current === reqId) {
              setDisplayedSrc(thumbUrl);
            }
          }
        };
        probe.onerror = () => {
          // Leave timestamp-only pill cleanly without any black box
        };
        probe.src = thumbUrl;
      }, 150);

      return () => {
        window.clearTimeout(timer);
      };
    }
  }, [canSampleLocal, driveThumbBaseUrl, duration, hoverTime, playbackMode]);

  if (hoverTime === null || duration <= 0) return null;

  const clampedLeft = Math.max(8, Math.min(92, hoverPercent));

  return (
    <div
      style={{ left: `${clampedLeft}%` }}
      data-testid="cinema-scrubber-preview"
      className="pointer-events-none absolute bottom-9 z-30 -translate-x-1/2 flex flex-col items-center gap-1.5 transition-[opacity,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]"
    >
      {displayedSrc && (
        <div className="replay-cinema-glass overflow-hidden rounded-[13px] p-1 shadow-[0_14px_38px_rgba(0,0,0,0.68)]">
          <img
            src={displayedSrc}
            alt=""
            onError={() => setDisplayedSrc(null)}
            className="block h-[90px] w-[160px] rounded-[9px] object-cover ring-1 ring-inset ring-white/12"
          />
        </div>
      )}
      <span className="replay-cinema-glass inline-flex max-w-[260px] items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold tracking-[0.01em] text-white tabular-nums shadow-[0_6px_18px_rgba(0,0,0,0.45)]">
        <span className="shrink-0">{formatVideoTime(hoverTime)}</span>
        {hoverChapterTitle && (
          <>
            <span aria-hidden="true" className="text-white/40">
              ·
            </span>
            <span
              data-testid="cinema-scrubber-chapter-label"
              className="truncate font-medium text-white/85"
            >
              {hoverChapterTitle}
            </span>
          </>
        )}
      </span>
    </div>
  );
}

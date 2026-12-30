import { memo, useEffect, useRef, useState } from 'react';
import {
  buildDriveThumbUrl,
  formatVideoTime,
  resolveFreshScrubberFrame,
} from '@/src/lib/player-utils';

interface CinemaScrubberPreviewProps {
  hoverTime: number | null;
  hoverPercent: number;
  duration: number;
  directVideoSrc: string | null;
  driveThumbBaseUrl: string | null;
  playbackMode: 'direct' | 'transcode' | 'cloud';
  hoverChapterTitle?: string | null;
}

interface DisplayedThumbFrame {
  bucket: number;
  src: string;
}

/**
 * Apple TV+ / Netflix 16:9 Live Video Frame Thumbnail Preview floating above
 * the timeline scrubber.
 * - Direct/local streams: offscreen `<video>` + `<canvas>` frame sampler (cached per 2s bucket).
 * - Drive transcoded/HLS streams: AbortController-backed `fetch()` -> Blob URLs with
 *   150ms hover debounce so moving the pointer immediately cancels stale server FFmpeg jobs.
 * - Strict freshness invariant: NEVER stays stuck showing a stale frame from minutes away
 *   when hovering a new timestamp; shows a subtle 16:9 glass loading skeleton while fetching.
 */
export const CinemaScrubberPreview = memo(function CinemaScrubberPreview({
  hoverTime,
  hoverPercent,
  duration,
  directVideoSrc,
  driveThumbBaseUrl,
  playbackMode,
  hoverChapterTitle = null,
}: CinemaScrubberPreviewProps) {
  const [displayedFrame, setDisplayedFrame] = useState<DisplayedThumbFrame | null>(null);
  const [loadingRemoteThumb, setLoadingRemoteThumb] = useState(false);

  const offscreenVideoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const localCacheRef = useRef<Map<number, string>>(new Map());
  const driveBlobCacheRef = useRef<Map<number, string>>(new Map());
  const displayedFrameRef = useRef<DisplayedThumbFrame | null>(null);
  const pendingBucketRef = useRef<number | null>(null);
  const seekingRef = useRef(false);
  const driveRequestIdRef = useRef(0);

  displayedFrameRef.current = displayedFrame;

  const canSampleLocal =
    playbackMode === 'direct' && Boolean(directVideoSrc);
  const canFetchDriveThumbs =
    playbackMode === 'transcode' && Boolean(driveThumbBaseUrl);

  const revokeAllDriveBlobs = () => {
    for (const blobUrl of driveBlobCacheRef.current.values()) {
      if (blobUrl.startsWith('blob:')) {
        URL.revokeObjectURL(blobUrl);
      }
    }
    driveBlobCacheRef.current.clear();
  };

  // Initialize hidden offscreen <video> sampler when source changes & revoke old blob URLs
  useEffect(() => {
    localCacheRef.current.clear();
    revokeAllDriveBlobs();
    setDisplayedFrame(null);
    setLoadingRemoteThumb(false);
    pendingBucketRef.current = null;
    seekingRef.current = false;
    driveRequestIdRef.current += 1;

    if (!canSampleLocal || !directVideoSrc || typeof document === 'undefined') {
      return () => {
        revokeAllDriveBlobs();
      };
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
            if (localCacheRef.current.size >= 60) {
              const firstKey = localCacheRef.current.keys().next().value;
              if (firstKey !== undefined) localCacheRef.current.delete(firstKey);
            }
            localCacheRef.current.set(bucket, dataUrl);
            setDisplayedFrame({ bucket, src: dataUrl });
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
        const cachedNext = localCacheRef.current.get(nextBucket);
        if (cachedNext) {
          setDisplayedFrame({ bucket: nextBucket, src: cachedNext });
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
      revokeAllDriveBlobs();
    };
  }, [canSampleLocal, directVideoSrc, driveThumbBaseUrl, playbackMode]);

  // Sample frame for current hoverTime bucket
  useEffect(() => {
    if (hoverTime === null || duration <= 0) {
      setLoadingRemoteThumb(false);
      return;
    }

    if (canSampleLocal) {
      const bucket = Math.max(0, Math.floor(hoverTime / 2) * 2);
      const fresh = resolveFreshScrubberFrame(
        bucket,
        localCacheRef.current,
        displayedFrameRef.current,
        2
      );
      setDisplayedFrame(fresh);

      if (localCacheRef.current.has(bucket)) {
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

    if (canFetchDriveThumbs && driveThumbBaseUrl) {
      const bucket = Math.max(0, Math.floor(hoverTime / 4) * 4);
      const exactCached = driveBlobCacheRef.current.get(bucket);
      if (exactCached) {
        setDisplayedFrame({ bucket, src: exactCached });
        setLoadingRemoteThumb(false);
        return;
      }

      // Immediately evict any stale frame from a different scene (>4s away) so we NEVER
      // lie by showing an old scene while hovering a completely different timestamp.
      const nearby = resolveFreshScrubberFrame(
        bucket,
        driveBlobCacheRef.current,
        displayedFrameRef.current,
        4
      );
      setDisplayedFrame(nearby);
      setLoadingRemoteThumb(true);

      const reqId = ++driveRequestIdRef.current;
      const controller = new AbortController();

      // Snappy 150ms debounce + real AbortController fetch cancellation so Express
      // terminates superseded FFmpeg thumb workers immediately on pointer movement.
      const timer = window.setTimeout(() => {
        const thumbUrl = buildDriveThumbUrl(driveThumbBaseUrl, bucket);
        void fetch(thumbUrl, { signal: controller.signal })
          .then(async (res) => {
            if (!res.ok) return null;
            const blob = await res.blob();
            if (!blob || blob.size < 128) return null;
            return URL.createObjectURL(blob);
          })
          .then((objectUrl) => {
            if (!objectUrl) {
              if (driveRequestIdRef.current === reqId) {
                setLoadingRemoteThumb(false);
              }
              return;
            }
            if (controller.signal.aborted) {
              URL.revokeObjectURL(objectUrl);
              return;
            }
            if (driveBlobCacheRef.current.size >= 80) {
              const oldest = driveBlobCacheRef.current.keys().next().value;
              if (oldest !== undefined) {
                const oldUrl = driveBlobCacheRef.current.get(oldest);
                if (oldUrl && oldUrl.startsWith('blob:')) {
                  URL.revokeObjectURL(oldUrl);
                }
                driveBlobCacheRef.current.delete(oldest);
              }
            }
            driveBlobCacheRef.current.set(bucket, objectUrl);
            if (driveRequestIdRef.current === reqId) {
              setDisplayedFrame({ bucket, src: objectUrl });
              setLoadingRemoteThumb(false);
            }
          })
          .catch(() => {
            if (driveRequestIdRef.current === reqId) {
              setLoadingRemoteThumb(false);
            }
          });
      }, 150);

      return () => {
        window.clearTimeout(timer);
        controller.abort();
      };
    }
  }, [canFetchDriveThumbs, canSampleLocal, driveThumbBaseUrl, duration, hoverTime]);

  if (hoverTime === null || duration <= 0) return null;

  const clampedLeft = Math.max(8, Math.min(92, hoverPercent));
  const showCardShell = Boolean(displayedFrame?.src) || (canFetchDriveThumbs && loadingRemoteThumb);

  return (
    <div
      style={{ left: `${clampedLeft}%` }}
      data-testid="cinema-scrubber-preview"
      data-thumb-bucket={displayedFrame ? String(displayedFrame.bucket) : ''}
      className="pointer-events-none absolute bottom-9 z-30 -translate-x-1/2 flex flex-col items-center gap-1.5 transition-[opacity,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]"
    >
      {showCardShell && (
        <div className="replay-cinema-glass overflow-hidden rounded-[13px] p-1 shadow-[0_14px_38px_rgba(0,0,0,0.68)]">
          {displayedFrame?.src ? (
            <img
              src={displayedFrame.src}
              alt=""
              data-testid="cinema-scrubber-preview-img"
              onError={() => setDisplayedFrame(null)}
              className="block h-[90px] w-[160px] rounded-[9px] object-cover ring-1 ring-inset ring-white/12"
            />
          ) : (
            <div
              aria-hidden="true"
              data-testid="cinema-scrubber-preview-loading"
              className="flex h-[90px] w-[160px] items-center justify-center rounded-[9px] bg-white/[0.08] ring-1 ring-inset ring-white/12 animate-pulse"
            />
          )}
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
});

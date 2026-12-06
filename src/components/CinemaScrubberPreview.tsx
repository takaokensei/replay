import { useEffect, useRef, useState } from 'react';
import { buildDriveThumbUrl, formatVideoTime } from '@/src/lib/player-utils';

interface CinemaScrubberPreviewProps {
  hoverTime: number | null;
  hoverPercent: number;
  duration: number;
  directVideoSrc: string | null;
  driveThumbBaseUrl: string | null;
  playbackMode: 'direct' | 'transcode' | 'cloud';
}

/**
 * Apple TV+ / Netflix 16:9 Live Video Frame Thumbnail Preview floating above
 * the timeline scrubber. Uses an offscreen `<video>` + `<canvas>` frame sampler
 * for direct/local streams (cached per 2s bucket) and server FFmpeg thumbnails
 * for Drive transcoded streams.
 */
export function CinemaScrubberPreview({
  hoverTime,
  hoverPercent,
  duration,
  directVideoSrc,
  driveThumbBaseUrl,
  playbackMode,
}: CinemaScrubberPreviewProps) {
  const [frameSrc, setFrameSrc] = useState<string | null>(null);
  const [driveThumbFailed, setDriveThumbFailed] = useState(false);

  const offscreenVideoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cacheRef = useRef<Map<number, string>>(new Map());
  const pendingBucketRef = useRef<number | null>(null);
  const seekingRef = useRef(false);

  const canSampleLocal =
    playbackMode === 'direct' && Boolean(directVideoSrc);

  // Initialize hidden offscreen <video> sampler when source changes
  useEffect(() => {
    cacheRef.current.clear();
    setFrameSrc(null);
    setDriveThumbFailed(false);
    pendingBucketRef.current = null;
    seekingRef.current = false;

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
            setFrameSrc(dataUrl);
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
          setFrameSrc(cacheRef.current.get(nextBucket) ?? null);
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
  }, [canSampleLocal, directVideoSrc]);

  // Sample frame for current hoverTime bucket
  useEffect(() => {
    if (hoverTime === null || duration <= 0) return;

    if (canSampleLocal) {
      const bucket = Math.max(0, Math.floor(hoverTime / 2) * 2);
      const cached = cacheRef.current.get(bucket);
      if (cached) {
        setFrameSrc(cached);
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
      setDriveThumbFailed(false);
      setFrameSrc(buildDriveThumbUrl(driveThumbBaseUrl, hoverTime));
    }
  }, [canSampleLocal, driveThumbBaseUrl, duration, hoverTime, playbackMode]);

  if (hoverTime === null || duration <= 0) return null;

  const clampedLeft = Math.max(8, Math.min(92, hoverPercent));
  const showImage = Boolean(frameSrc) && !driveThumbFailed;

  return (
    <div
      style={{ left: `${clampedLeft}%` }}
      data-testid="cinema-scrubber-preview"
      className="pointer-events-none absolute bottom-9 z-30 -translate-x-1/2 flex flex-col items-center gap-1.5"
    >
      {showImage && (
        <div className="replay-cinema-glass overflow-hidden rounded-xl p-1 shadow-[0_14px_38px_rgba(0,0,0,0.68)]">
          <img
            src={frameSrc!}
            alt=""
            onError={() => setDriveThumbFailed(true)}
            className="block h-[90px] w-[160px] rounded-lg object-cover bg-black"
          />
        </div>
      )}
      <span className="replay-cinema-glass rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold tracking-[0.01em] text-white tabular-nums">
        {formatVideoTime(hoverTime)}
      </span>
    </div>
  );
}

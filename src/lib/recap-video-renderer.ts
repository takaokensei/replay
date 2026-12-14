import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { buildApiUrl } from '@/src/lib/api';
import type { RecapCardTheme } from '@/src/lib/activity-recap';
import type { AppLocale } from '@/src/lib/i18n';
import {
  computeRecapExportProfile,
  findSceneAtTime,
  getRecapVideoDimensions,
  type RecapStoryMediaAsset,
  type RecapStoryScene,
  type RecapStoryThemeTrack,
  type RecapStoryTimeline,
  type RecapVideoFormat,
  type StoryHighlightMetrics,
} from '@/src/lib/recap-story';

export type RecapSoundtrackMode = 'auto' | 'op' | 'ed';

export interface RecapFilmLoadedMedia {
  coversByItemId: Map<number, HTMLImageElement>;
  bannersByItemId: Map<number, HTMLImageElement>;
  audioBuffersByUrl: Map<string, AudioBuffer>;
}

export interface RecapFilmRenderState {
  timeline: RecapStoryTimeline;
  assetsByItemId: Readonly<Record<number, RecapStoryMediaAsset>>;
  loadedMedia: RecapFilmLoadedMedia;
  format: RecapVideoFormat;
  cardTheme: RecapCardTheme;
  soundtrackMode: RecapSoundtrackMode;
  locale: AppLocale;
  reducedMotion?: boolean;
  audioActive?: boolean;
}

export interface ExportRecapVideoOptions extends RecapFilmRenderState {
  fps?: number;
  includeAudio?: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: number) => void;
}

export interface ExportRecapVideoResult {
  blob: Blob;
  mimeType: string;
  extension: 'mp4' | 'webm';
}

interface RecapRenderPalette {
  bg: string;
  surface: string;
  surfaceSoft: string;
  chipBg: string;
  border: string;
  gridLine: string;
  textPrimary: string;
  textSecondary: string;
  textTertiary: string;
  accent: string;
  accentSoft: string;
  barIdle: string;
}

const FONT_STACK =
  '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Helvetica Neue", system-ui, sans-serif';

export const SCENE_CROSSFADE_MS = 440;

export function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

export function easeOutExpo(t: number): number {
  const x = clamp01(t);
  return x === 1 ? 1 : 1 - Math.pow(2, -10 * x);
}

export function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

/**
 * Resolves the OP or ED soundtrack track for a given scene, honoring user
 * soundtrack preference while always preferring a track that actually has
 * a playable audio preview over a metadata-only silent track.
 */
export function resolveSceneThemeTrack(
  scene: RecapStoryScene,
  assetsByItemId: Readonly<Record<number, RecapStoryMediaAsset>>,
  soundtrackMode: RecapSoundtrackMode
): RecapStoryThemeTrack | null {
  const itemId = scene.highlight?.itemId;
  if (typeof itemId !== 'number') return null;
  const asset = assetsByItemId[itemId];
  if (!asset) return null;

  const preferEd =
    soundtrackMode === 'ed' ||
    (soundtrackMode === 'auto' && scene.preferredThemeType === 'ED');

  const primary = preferEd ? asset.ending : asset.opening;
  const secondary = preferEd ? asset.opening : asset.ending;

  if (primary?.previewUrl) return primary;
  if (secondary?.previewUrl) return secondary;
  return primary ?? secondary ?? null;
}

export interface SceneCrossfadeLayer {
  scene: RecapStoryScene;
  localTimeMs: number;
  localProgress: number;
  alpha: number;
  backdropAlpha: number;
  foregroundAlpha: number;
}

/**
 * Computes phase-staggered outgoing/incoming cross-dissolve weights at any playback timestamp.
 * Backdrops cross-dissolve smoothly across the full transition window while foreground
 * typography/posters exit completely before incoming foreground enters — preventing ghosted
 * double-exposed titles between chapters.
 */
export function computeSceneCrossfadeWeights(
  timeline: RecapStoryTimeline,
  timeMs: number,
  reducedMotion = false
): {
  current: SceneCrossfadeLayer;
  outgoing: SceneCrossfadeLayer | null;
} {
  const resolved = findSceneAtTime(timeline, timeMs);
  const { scene, localTimeMs, localProgress } = resolved;

  if (scene.index === 0) {
    const enterAlpha = reducedMotion ? 1 : easeOutCubic(localTimeMs / 340);
    const clamped = clamp01(enterAlpha);
    return {
      current: {
        scene,
        localTimeMs,
        localProgress,
        alpha: clamped,
        backdropAlpha: clamped,
        foregroundAlpha: clamped,
      },
      outgoing: null,
    };
  }

  if (!reducedMotion && localTimeMs < SCENE_CROSSFADE_MS) {
    const prevScene = timeline.scenes[scene.index - 1];
    if (prevScene) {
      const progress = clamp01(localTimeMs / SCENE_CROSSFADE_MS);
      const mix = easeInOutCubic(progress);
      // Outgoing text & poster exit cleanly in first 36%; incoming enters after 38% (zero overlap!)
      const outForeground = clamp01(1 - progress / 0.36);
      const inForeground = easeOutCubic(clamp01((progress - 0.38) / 0.62));
      return {
        outgoing: {
          scene: prevScene,
          localTimeMs: prevScene.durationMs,
          localProgress: 1,
          alpha: clamp01(1 - mix),
          backdropAlpha: clamp01(1 - mix),
          foregroundAlpha: outForeground,
        },
        current: {
          scene,
          localTimeMs,
          localProgress,
          alpha: clamp01(mix),
          backdropAlpha: clamp01(mix),
          foregroundAlpha: inForeground,
        },
      };
    }
  }

  return {
    current: {
      scene,
      localTimeMs,
      localProgress,
      alpha: 1,
      backdropAlpha: 1,
      foregroundAlpha: 1,
    },
    outgoing: null,
  };
}

/**
 * Formats crisp metadata spec chips for a milestone highlight (zero fluff, max 4 chips).
 */
export function buildMilestoneSpecChips(
  highlight: StoryHighlightMetrics,
  locale: AppLocale
): string[] {
  const chips: string[] = [];

  if (highlight.mediaType === 'anime' && highlight.episodesWatched > 0) {
    chips.push(
      locale === 'ja'
        ? `${highlight.episodesWatched}話`
        : `${highlight.episodesWatched} eps`
    );
  } else if (highlight.hoursInPeriod > 0) {
    chips.push(`${highlight.hoursInPeriod} h`);
  }

  if (highlight.isFastBinge && highlight.episodesPerDay) {
    chips.push(
      locale === 'en'
        ? `${highlight.episodesPerDay} eps/day`
        : locale === 'ja'
          ? `${highlight.episodesPerDay}話/日`
          : `${highlight.episodesPerDay} eps/dia`
    );
  } else if (highlight.isFastBinge && highlight.bingeSpanDays) {
    chips.push(
      locale === 'en'
        ? `${highlight.bingeSpanDays}d sprint`
        : locale === 'ja'
          ? `${highlight.bingeSpanDays}日完走`
          : `${highlight.bingeSpanDays}d maratona`
    );
  }

  if (highlight.genre) {
    chips.push(highlight.genre);
  }

  if (highlight.releaseYear >= 1970 && highlight.releaseYear <= 2035) {
    chips.push(String(highlight.releaseYear));
  }

  return chips.slice(0, 4);
}

/**
 * Formats the clean editorial studio/binge line displayed directly beneath the
 * star rating row on Milestone chapters, avoiding repetition of the rating stars
 * or episode count already shown in the rating row and spec chips.
 */
export function buildMilestoneEditorialSubline(
  highlight: StoryHighlightMetrics,
  locale: AppLocale,
  fallbackSubline: string
): string {
  const parts: string[] = [];
  if (highlight.developer) {
    parts.push(highlight.developer);
  }
  if (highlight.isFastBinge && highlight.bingeSpanDays !== null) {
    parts.push(
      locale === 'en'
        ? `Finished in ${highlight.bingeSpanDays} ${highlight.bingeSpanDays === 1 ? 'day' : 'days'}`
        : locale === 'ja'
          ? `${highlight.bingeSpanDays}日で完走`
          : `Maratona em ${highlight.bingeSpanDays} ${highlight.bingeSpanDays === 1 ? 'dia' : 'dias'}`
    );
  } else if (highlight.completedInPeriod && highlight.monthIndex !== null) {
    const monthName = new Intl.DateTimeFormat(locale, {
      month: 'long',
      timeZone: 'UTC',
    }).format(new Date(Date.UTC(2026, highlight.monthIndex, 15)));
    const capMonth = monthName.charAt(0).toUpperCase() + monthName.slice(1);
    parts.push(
      locale === 'en'
        ? `Completed in ${capMonth}`
        : locale === 'ja'
          ? `${capMonth}に完了`
          : `Concluído em ${capMonth}`
    );
  }
  if (parts.length > 0) {
    return parts.join(' · ');
  }
  return fallbackSubline.replace(/^\d+(?:\.\d+)?★\s*·\s*/, '');
}

export function selectSupportedVideoMimeType(
  isTypeSupported?: (mime: string) => boolean
): { mimeType: string; extension: 'mp4' | 'webm' } {
  const check =
    isTypeSupported ??
    ((mime: string) =>
      typeof MediaRecorder !== 'undefined' &&
      typeof MediaRecorder.isTypeSupported === 'function' &&
      MediaRecorder.isTypeSupported(mime));

  const candidates: Array<{ mimeType: string; extension: 'mp4' | 'webm' }> = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', extension: 'mp4' },
    { mimeType: 'video/mp4', extension: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9,opus', extension: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', extension: 'webm' },
    { mimeType: 'video/webm;codecs=vp9', extension: 'webm' },
    { mimeType: 'video/webm', extension: 'webm' },
  ];

  for (const candidate of candidates) {
    if (check(candidate.mimeType)) {
      return candidate;
    }
  }
  return { mimeType: '', extension: 'webm' };
}

export function buildRecapMediaProxyUrl(rawUrl: string): string {
  if (/^https:\/\//i.test(rawUrl)) {
    return buildApiUrl(`/api/recap/media-proxy?url=${encodeURIComponent(rawUrl)}`);
  }
  return rawUrl;
}

function loadCorsImage(src: string, timeoutMs = 4200): Promise<HTMLImageElement | null> {
  if (typeof window === 'undefined' || !src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    const timer = window.setTimeout(() => resolve(null), timeoutMs);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

async function loadImageViaProxy(rawUrl: string | null | undefined): Promise<HTMLImageElement | null> {
  if (!rawUrl) return null;
  const proxied = buildRecapMediaProxyUrl(rawUrl);
  const img = await loadCorsImage(proxied, 4600);
  if (img && img.naturalWidth > 0) return img;
  if (proxied !== rawUrl) {
    const direct = await loadCorsImage(rawUrl, 2400);
    if (direct && direct.naturalWidth > 0) return direct;
  }
  return null;
}

async function fetchDecodedAudioBuffer(
  previewUrl: string,
  decodeCtx: AudioContext
): Promise<AudioBuffer | null> {
  try {
    const proxied = buildRecapMediaProxyUrl(previewUrl);
    const res = await fetch(proxied, { signal: AbortSignal.timeout(10_500) });
    if (!res.ok) return null;
    const arrayBuffer = await res.arrayBuffer();
    if (arrayBuffer.byteLength < 1024) return null;
    return await decodeCtx.decodeAudioData(arrayBuffer.slice(0));
  } catch {
    return null;
  }
}

export function createEmptyLoadedMedia(): RecapFilmLoadedMedia {
  return {
    coversByItemId: new Map(),
    bannersByItemId: new Map(),
    audioBuffersByUrl: new Map(),
  };
}

/**
 * Preloads proxied covers/banners and decodes OP/ED audio previews in controlled
 * parallel batches so even full-year 40+ highlight recaps hydrate cleanly without
 * saturating browser network connections.
 */
export async function preloadRecapFilmMedia(
  timeline: RecapStoryTimeline,
  assetsByItemId: Readonly<Record<number, RecapStoryMediaAsset>>,
  options?: {
    existing?: RecapFilmLoadedMedia;
    decodeAudio?: boolean;
    signal?: AbortSignal;
  }
): Promise<RecapFilmLoadedMedia> {
  const coversByItemId = new Map<number, HTMLImageElement>(
    options?.existing?.coversByItemId
  );
  const bannersByItemId = new Map<number, HTMLImageElement>(
    options?.existing?.bannersByItemId
  );
  const audioBuffersByUrl = new Map<string, AudioBuffer>(
    options?.existing?.audioBuffersByUrl
  );

  // Load covers & widescreen banners in batches of 12
  const imageBatchSize = 12;
  for (let i = 0; i < timeline.highlights.length; i += imageBatchSize) {
    if (options?.signal?.aborted) break;
    const chunk = timeline.highlights.slice(i, i + imageBatchSize);
    await Promise.all(
      chunk.map(async (highlight) => {
        if (options?.signal?.aborted) return;
        const asset = assetsByItemId[highlight.itemId];
        const coverSrc = asset?.coverUrl || highlight.coverUrl;
        const bannerSrc = asset?.bannerUrl || asset?.stills?.[0] || null;

        const [coverImg, bannerImg] = await Promise.all([
          coversByItemId.has(highlight.itemId)
            ? Promise.resolve(coversByItemId.get(highlight.itemId) ?? null)
            : loadImageViaProxy(coverSrc),
          bannersByItemId.has(highlight.itemId)
            ? Promise.resolve(bannersByItemId.get(highlight.itemId) ?? null)
            : loadImageViaProxy(bannerSrc),
        ]);

        if (coverImg) coversByItemId.set(highlight.itemId, coverImg);
        if (bannerImg) bannersByItemId.set(highlight.itemId, bannerImg);
      })
    );
  }

  // Decode audio tracks in batches of 6 if requested and Web Audio API is available
  if (
    options?.decodeAudio !== false &&
    typeof window !== 'undefined' &&
    !options?.signal?.aborted
  ) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;

    if (AudioCtx) {
      const uniqueAudioUrls = new Set<string>();
      for (const highlight of timeline.highlights) {
        const asset = assetsByItemId[highlight.itemId];
        if (asset?.opening?.previewUrl) uniqueAudioUrls.add(asset.opening.previewUrl);
        if (asset?.ending?.previewUrl) uniqueAudioUrls.add(asset.ending.previewUrl);
      }

      const missingUrls = [...uniqueAudioUrls].filter(
        (u) => !audioBuffersByUrl.has(u)
      );

      if (missingUrls.length > 0) {
        let decodeCtx: AudioContext | null = null;
        try {
          decodeCtx = new AudioCtx();
          const audioBatchSize = 6;
          for (let i = 0; i < missingUrls.length; i += audioBatchSize) {
            if (options?.signal?.aborted || !decodeCtx) break;
            const batch = missingUrls.slice(i, i + audioBatchSize);
            await Promise.all(
              batch.map(async (url) => {
                if (options?.signal?.aborted || !decodeCtx) return;
                const decoded = await fetchDecodedAudioBuffer(url, decodeCtx);
                if (decoded) audioBuffersByUrl.set(url, decoded);
              })
            );
          }
        } catch {
          // Audio decode failed gracefully — live streaming fallback remains active
        } finally {
          if (decodeCtx && decodeCtx.state !== 'closed') {
            void decodeCtx.close().catch(() => {});
          }
        }
      }
    }
  }

  return {
    coversByItemId,
    bannersByItemId,
    audioBuffersByUrl,
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let clipped = text;
  while (clipped.length > 1 && ctx.measureText(`${clipped}…`).width > maxWidth) {
    clipped = clipped.slice(0, -1);
  }
  return `${clipped.trimEnd()}…`;
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        if (lines.length === maxLines - 1) {
          const rest = words.slice(i).join(' ');
          lines.push(truncateText(ctx, rest, maxWidth));
          return lines;
        }
        current = word;
      } else {
        lines.push(truncateText(ctx, word, maxWidth));
        if (lines.length === maxLines) return lines;
        current = '';
      }
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(truncateText(ctx, current, maxWidth));
  }
  return lines;
}

function drawCoverImageCropped(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  zoom = 1,
  panX = 0,
  panY = 0
) {
  const baseScale = Math.max(w / img.naturalWidth, h / img.naturalHeight) * zoom;
  const drawW = img.naturalWidth * baseScale;
  const drawH = img.naturalHeight * baseScale;
  const dx = x + (w - drawW) / 2 + panX;
  const dy = y + (h - drawH) / 2 + panY;
  ctx.drawImage(img, dx, dy, drawW, drawH);
}

function drawPosterFallback(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  title: string,
  isDark: boolean
) {
  ctx.fillStyle = isDark ? '#242428' : '#E5E5EA';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = isDark ? 'rgba(245,245,247,0.75)' : 'rgba(29,29,31,0.72)';
  ctx.font = `700 ${Math.round(w * 0.22)}px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const initials = title
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
  ctx.fillText(initials || 'R', x + w / 2, y + h / 2);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

function drawPosterCard(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  title: string,
  isDark: boolean,
  ringColor: string,
  innerZoom = 1
) {
  // Deep ambient studio contact shadow
  ctx.save();
  ctx.shadowColor = isDark ? 'rgba(0, 0, 0, 0.62)' : 'rgba(0, 0, 0, 0.20)';
  ctx.shadowBlur = 52;
  ctx.shadowOffsetY = 22;
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.fillStyle = isDark ? '#1C1C1F' : '#E8E8ED';
  ctx.fill();
  ctx.restore();

  // Crisp unblurred artwork clipped to rounded frame
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.clip();

  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    try {
      drawCoverImageCropped(ctx, img, x, y, w, h, innerZoom);
    } catch {
      drawPosterFallback(ctx, x, y, w, h, title, isDark);
    }
  } else {
    drawPosterFallback(ctx, x, y, w, h, title, isDark);
  }

  // Subtle 1px studio specular top edge highlight (strictly neutral white)
  ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.20)' : 'rgba(255, 255, 255, 0.68)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x + radius, y + 1);
  ctx.lineTo(x + w - radius, y + 1);
  ctx.stroke();
  ctx.restore();

  // Crisp hairline perimeter ring
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.strokeStyle = ringColor;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

function drawVectorStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  fillStyle: string
) {
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? outerR : innerR;
    const px = cx + Math.cos(angle) * r;
    const py = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = fillStyle;
  ctx.fill();
  ctx.restore();
}

function drawRatingRow(
  ctx: CanvasRenderingContext2D,
  rating: number,
  x: number,
  y: number,
  palette: RecapRenderPalette,
  isDark: boolean,
  starRadius = 11
) {
  const clamped = Math.max(0, Math.min(5, rating));
  const filledStars = Math.round(clamped);
  const gap = starRadius * 2.55;
  const emptyColor = isDark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(0, 0, 0, 0.13)';

  for (let i = 0; i < 5; i++) {
    drawVectorStar(
      ctx,
      x + starRadius + i * gap,
      y - starRadius * 0.6,
      starRadius,
      starRadius * 0.46,
      i < filledStars ? palette.accent : emptyColor
    );
  }

  ctx.save();
  ctx.fillStyle = palette.textSecondary;
  ctx.font = `600 22px ${FONT_STACK}`;
  ctx.fillText(clamped.toFixed(1), x + 5 * gap + 8, y);
  ctx.restore();
}

function drawSpecChips(
  ctx: CanvasRenderingContext2D,
  chips: readonly string[],
  startX: number,
  y: number,
  maxWidth: number,
  palette: RecapRenderPalette
) {
  if (chips.length === 0) return;
  const chipH = 44;
  const padX = 18;
  const gap = 12;
  let cursorX = startX;

  ctx.save();
  ctx.font = `500 20px ${FONT_STACK}`;

  for (const label of chips) {
    const textW = ctx.measureText(label).width;
    const chipW = Math.round(textW + padX * 2);
    if (cursorX + chipW > startX + maxWidth) break;

    drawRoundedRect(ctx, cursorX, y, chipW, chipH, 12);
    ctx.fillStyle = palette.chipBg;
    ctx.fill();
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = palette.textSecondary;
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cursorX + padX, y + chipH / 2 + 1);
    ctx.textBaseline = 'alphabetic';

    cursorX += chipW + gap;
  }
  ctx.restore();
}

function drawReplayEmblem(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  accentColor: string
) {
  ctx.save();
  drawRoundedRect(ctx, x, y, size, size, Math.round(size * 0.26));
  ctx.fillStyle = accentColor;
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.moveTo(x + size * 0.37, y + size * 0.28);
  ctx.lineTo(x + size * 0.72, y + size * 0.5);
  ctx.lineTo(x + size * 0.37, y + size * 0.72);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

interface LiquidGlassBackdropRef {
  img: HTMLImageElement | null;
  canvasW: number;
  canvasH: number;
  zoom?: number;
  panX?: number;
  panY?: number;
}

/**
 * Draws a calm macOS Tahoe Liquid Glass panel on canvas:
 * subtle ambient contact shadow, blurred backdrop refraction clipped inside the rounded surface,
 * neutral frosted translucent fill, top specular highlight, and hairline rim.
 * Used exclusively on functional chrome & reading surfaces — never over posters.
 */
function drawLiquidGlassSurface(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  isDark: boolean,
  backdrop?: LiquidGlassBackdropRef,
  fillAlphaOverride?: number
) {
  // 1. Soft neutral elevation shadow
  ctx.save();
  ctx.shadowColor = isDark ? 'rgba(0, 0, 0, 0.36)' : 'rgba(0, 0, 0, 0.13)';
  ctx.shadowBlur = isDark ? 34 : 38;
  ctx.shadowOffsetY = isDark ? 12 : 14;
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.fillStyle = isDark ? 'rgba(20, 20, 24, 0.55)' : 'rgba(255, 255, 255, 0.22)';
  ctx.fill();
  ctx.restore();

  // 2. Clipped frosted refraction + neutral translucent glass fill
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.clip();

  if (backdrop?.img && backdrop.img.naturalWidth > 0 && backdrop.img.naturalHeight > 0) {
    ctx.save();
    try {
      ctx.filter = isDark
        ? 'blur(22px) saturate(1.16) brightness(0.84)'
        : 'blur(30px) saturate(1.26) brightness(1.06)';
      drawCoverImageCropped(
        ctx,
        backdrop.img,
        0,
        0,
        backdrop.canvasW,
        backdrop.canvasH,
        backdrop.zoom ?? 1.04,
        backdrop.panX ?? 0,
        backdrop.panY ?? 0
      );
    } catch {
      // Fallback gracefully if canvas filter is unsupported
    }
    ctx.restore();
  }

  const fillAlpha = fillAlphaOverride ?? (isDark ? 0.68 : 0.54);
  ctx.fillStyle = isDark
    ? `rgba(24, 24, 28, ${fillAlpha})`
    : `rgba(255, 255, 255, ${fillAlpha})`;
  ctx.fillRect(x, y, w, h);

  // Subtle neutral top-to-bottom glass reflection
  const sheen = ctx.createLinearGradient(x, y, x, y + h);
  if (isDark) {
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.10)');
    sheen.addColorStop(0.42, 'rgba(255, 255, 255, 0.02)');
    sheen.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
  } else {
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.26)');
    sheen.addColorStop(0.45, 'rgba(255, 255, 255, 0.06)');
    sheen.addColorStop(1, 'rgba(245, 245, 247, 0.04)');
  }
  ctx.fillStyle = sheen;
  ctx.fillRect(x, y, w, h);

  // Crisp top specular edge
  ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.22)' : 'rgba(255, 255, 255, 0.90)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x + radius, y + 1);
  ctx.lineTo(x + w - radius, y + 1);
  ctx.stroke();
  ctx.restore();

  // 3. Hairline glass perimeter border
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(0, 0, 0, 0.09)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
}

function drawSoundtrackBadge(
  ctx: CanvasRenderingContext2D,
  track: RecapStoryThemeTrack,
  x: number,
  y: number,
  maxWidth: number,
  isDark: boolean,
  accentColor: string,
  timeMs: number,
  audioActive: boolean,
  reducedMotion: boolean,
  alignRight: boolean,
  backdrop?: LiquidGlassBackdropRef
) {
  const badgeH = 60;
  const padX = 20;
  const labelText = track.artist
    ? `${track.type} · ${track.title} — ${track.artist}`
    : `${track.type} · ${track.title}`;

  ctx.save();
  ctx.font = `600 21px ${FONT_STACK}`;
  const eqWidth = 34;
  const textMaxW = Math.max(160, maxWidth - padX * 2 - eqWidth - 14);
  const clipped = truncateText(ctx, labelText, textMaxW);
  const textW = ctx.measureText(clipped).width;
  const totalW = Math.min(maxWidth, padX * 2 + eqWidth + 14 + textW);
  const drawX = alignRight ? x - totalW : x;

  if (!isDark) {
    drawLiquidGlassSurface(
      ctx,
      drawX,
      y,
      totalW,
      badgeH,
      18,
      false,
      backdrop,
      0.58
    );
  } else {
    drawRoundedRect(ctx, drawX, y, totalW, badgeH, 16);
    ctx.fillStyle = 'rgba(28, 28, 31, 0.86)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // Subtle 4-bar equalizer synced to playback clock
  const barW = 4;
  const barGap = 4;
  const eqStartX = drawX + padX;
  const eqBaseY = y + badgeH / 2 + 10;
  for (let i = 0; i < 4; i++) {
    const phase = (timeMs / 240) * (1 + i * 0.27) + i * 1.3;
    const heightNorm =
      audioActive && !reducedMotion
        ? 0.32 + 0.68 * Math.abs(Math.sin(phase))
        : 0.35 + (i % 2) * 0.22;
    const bh = Math.round(20 * heightNorm);
    ctx.fillStyle = accentColor;
    drawRoundedRect(ctx, eqStartX + i * (barW + barGap), eqBaseY - bh, barW, bh, 2);
    ctx.fill();
  }

  ctx.fillStyle = isDark ? '#F5F5F7' : '#1D1D1F';
  ctx.font = `600 20px ${FONT_STACK}`;
  ctx.textBaseline = 'middle';
  ctx.fillText(clipped, eqStartX + eqWidth + 12, y + badgeH / 2 + 1);
  ctx.textBaseline = 'alphabetic';
  ctx.restore();
}

/**
 * Editorial 12-Month Jan → Dec ribbon header that scales gracefully from 5 up to 120 highlights
 * without crowding, framed in a Liquid Glass toolbar capsule in Light mode so legibility stays
 * razor-sharp over vivid anime backdrops.
 */
function drawChronologicalHeaderTrack(
  ctx: CanvasRenderingContext2D,
  timeline: RecapStoryTimeline,
  activeScene: RecapStoryScene,
  x: number,
  y: number,
  w: number,
  isDark: boolean,
  locale: AppLocale,
  palette: RecapRenderPalette,
  backdrop?: LiquidGlassBackdropRef
) {
  const milestones = timeline.scenes.filter((s) => s.kind === 'milestone');
  const activeMilestonePosition = milestones.findIndex((m) => m.id === activeScene.id);

  ctx.save();

  const innerPadX = !isDark ? 24 : 0;
  if (!isDark) {
    drawLiquidGlassSurface(
      ctx,
      x - 6,
      y - 38,
      w + 12,
      62,
      20,
      false,
      backdrop,
      0.52
    );
  }

  const leftX = x + innerPadX;
  const rightEdge = x + w - innerPadX;

  // Quiet brand mark on the left
  ctx.fillStyle = !isDark ? palette.textPrimary : palette.textSecondary;
  ctx.font = `600 22px ${FONT_STACK}`;
  const brandText = `REPLAY · ${timeline.periodLabel}`;
  ctx.fillText(brandText, leftX, y);

  // Chapter counter right after brand mark when on a milestone
  if (activeMilestonePosition >= 0 && milestones.length > 0) {
    const brandW = ctx.measureText(brandText).width;
    const counterText = `${String(activeMilestonePosition + 1).padStart(2, '0')} / ${String(milestones.length).padStart(2, '0')}`;
    ctx.fillStyle = !isDark ? palette.textSecondary : palette.textTertiary;
    ctx.font = `600 20px ${FONT_STACK}`;
    ctx.fillText(counterText, leftX + brandW + 24, y);
  }

  // Right-aligned 12-Month Editorial Ribbon (J F M A M J J A S O N D)
  const monthFmt = new Intl.DateTimeFormat(locale, {
    month: 'narrow',
    timeZone: 'UTC',
  });
  const activeMonths = new Set<number>();
  for (const h of timeline.highlights) {
    if (h.monthIndex !== null) activeMonths.add(h.monthIndex);
  }
  let currentMonth = activeScene.highlight?.monthIndex ?? null;
  if (activeScene.kind === 'rhythm' && timeline.recap.maxMonthlyScore > 0) {
    currentMonth = timeline.recap.monthlyActivity.reduce(
      (best, bucket) =>
        bucket.score > (timeline.recap.monthlyActivity[best]?.score ?? -1)
          ? bucket.monthIndex
          : best,
      0
    );
  }

  const ribbonW = Math.min(480, Math.round((w - innerPadX * 2) * 0.44));
  const slotW = ribbonW / 12;
  const ribbonX = rightEdge - ribbonW;
  const ribbonY = y - 4;

  // Baseline hairline under ribbon
  ctx.fillStyle = palette.border;
  ctx.fillRect(ribbonX, ribbonY + 14, ribbonW, 1.5);

  for (let m = 0; m < 12; m++) {
    const cx = ribbonX + m * slotW + slotW / 2;
    const isCurrent = currentMonth === m;
    const hasActivity =
      activeMonths.has(m) || (timeline.recap.monthlyActivity[m]?.score ?? 0) > 0;
    const label = monthFmt.format(new Date(Date.UTC(2026, m, 15)));

    if (isCurrent) {
      drawRoundedRect(ctx, cx - 16, ribbonY - 22, 32, 30, 9);
      ctx.fillStyle = palette.accent;
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `700 18px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText(label, cx, ribbonY - 1);
    } else {
      ctx.fillStyle = hasActivity
        ? palette.textPrimary
        : isDark
          ? 'rgba(255, 255, 255, 0.24)'
          : 'rgba(0, 0, 0, 0.30)';
      ctx.font = `${hasActivity ? '600' : '500'} 17px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText(label, cx, ribbonY - 1);

      if (hasActivity) {
        ctx.beginPath();
        ctx.arc(cx, ribbonY + 14.5, 3, 0, Math.PI * 2);
        ctx.fillStyle = isDark
          ? 'rgba(255, 255, 255, 0.42)'
          : 'rgba(0, 0, 0, 0.38)';
        ctx.fill();
      }
    }
  }
  ctx.textAlign = 'left';
  ctx.restore();
}

/**
 * Draws the staggered 3-poster editorial fan for the Intro chapter (crisp unblurred covers).
 */
function drawIntroPosterTriptych(
  ctx: CanvasRenderingContext2D,
  highlights: readonly StoryHighlightMetrics[],
  loadedMedia: RecapFilmLoadedMedia,
  centerX: number,
  centerY: number,
  centerW: number,
  isDark: boolean,
  palette: RecapRenderPalette,
  localTimeMs: number,
  reducedMotion: boolean
) {
  const sample = highlights.slice(0, 3);
  if (sample.length === 0) return;

  const centerH = Math.round(centerW * 1.48);
  const sideW = Math.round(centerW * 0.82);
  const sideH = Math.round(sideW * 1.48);
  const fanOffsetX = Math.round(centerW * 0.62);
  const fanOffsetY = Math.round(centerH * 0.05);

  const renderTiltedCard = (
    item: StoryHighlightMetrics,
    offsetX: number,
    offsetY: number,
    w: number,
    h: number,
    angleRad: number,
    delayMs: number
  ) => {
    const enter = reducedMotion
      ? 1
      : easeOutExpo(clamp01((localTimeMs - delayMs) / 760));
    const lift = reducedMotion ? 0 : (1 - enter) * 34;
    const scale = reducedMotion ? 1 : 0.94 + 0.06 * enter;

    ctx.save();
    ctx.globalAlpha *= enter;
    ctx.translate(centerX + offsetX, centerY + offsetY + lift);
    ctx.rotate(angleRad * enter);
    ctx.scale(scale, scale);
    drawPosterCard(
      ctx,
      loadedMedia.coversByItemId.get(item.itemId) ?? null,
      -w / 2,
      -h / 2,
      w,
      h,
      24,
      item.title,
      isDark,
      palette.border
    );
    ctx.restore();
  };

  if (sample[1]) {
    renderTiltedCard(sample[1], -fanOffsetX, fanOffsetY, sideW, sideH, -0.095, 160);
  }
  if (sample[2]) {
    renderTiltedCard(sample[2], fanOffsetX, fanOffsetY, sideW, sideH, 0.095, 220);
  }
  renderTiltedCard(sample[0], 0, 0, centerW, centerH, 0, 60);
}

/**
 * Draws a single scene layer with independent backdrop & foreground opacities so
 * backdrops cross-dissolve seamlessly while foreground posters & text exit completely
 * before the next chapter enters (zero text ghosting).
 */
function renderSingleRecapScene(
  ctx: CanvasRenderingContext2D,
  state: RecapFilmRenderState,
  scene: RecapStoryScene,
  localTimeMs: number,
  localProgress: number,
  globalTimeMs: number,
  backdropAlpha: number,
  foregroundAlpha: number,
  palette: RecapRenderPalette
): void {
  const {
    timeline,
    assetsByItemId,
    loadedMedia,
    format,
    cardTheme,
    soundtrackMode,
    locale,
    reducedMotion = false,
    audioActive = false,
  } = state;

  const { width, height } = getRecapVideoDimensions(format);
  const isVertical = format === 'vertical';
  const isDark = cardTheme === 'dark';

  const motionEase = reducedMotion ? 1 : easeOutExpo(clamp01(localTimeMs / 780));
  const subtleLift = reducedMotion ? 0 : (1 - motionEase) * 24;

  const sceneHighlight = scene.highlight ?? timeline.highlights[0];
  const backdropImg =
    (sceneHighlight &&
      (loadedMedia.bannersByItemId.get(sceneHighlight.itemId) ||
        loadedMedia.coversByItemId.get(sceneHighlight.itemId))) ||
    null;

  const bgAlpha = clamp01(backdropAlpha);
  const fgAlpha = clamp01(foregroundAlpha);

  ctx.save();

  // ── 1. INTRO SCENE ──────────────────────────────────────────────────────────
  if (scene.kind === 'intro') {
    const zoom = reducedMotion ? 1.04 : 1.02 + localProgress * 0.05;
    const backdropRef: LiquidGlassBackdropRef = {
      img: backdropImg,
      canvasW: width,
      canvasH: height,
      zoom,
    };

    if (backdropImg && bgAlpha > 0.005) {
      ctx.save();
      ctx.globalAlpha = bgAlpha * (isDark ? 0.34 : 0.64);
      drawCoverImageCropped(ctx, backdropImg, 0, 0, width, height, zoom);
      ctx.restore();
    }

    // Architectural studio scrim (delicate light veil so backdrop shines behind Liquid Glass)
    if (bgAlpha > 0.005) {
      ctx.save();
      ctx.globalAlpha = bgAlpha;
      const scrim = isVertical
        ? ctx.createLinearGradient(0, 0, 0, height)
        : ctx.createLinearGradient(0, 0, width, 0);
      if (isDark) {
        scrim.addColorStop(0, 'rgba(14, 14, 16, 0.90)');
        scrim.addColorStop(0.55, 'rgba(14, 14, 16, 0.78)');
        scrim.addColorStop(1, 'rgba(14, 14, 16, 0.68)');
      } else {
        scrim.addColorStop(0, 'rgba(245, 245, 247, 0.28)');
        scrim.addColorStop(0.55, 'rgba(245, 245, 247, 0.16)');
        scrim.addColorStop(1, 'rgba(245, 245, 247, 0.24)');
      }
      ctx.fillStyle = scrim;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }

    if (fgAlpha <= 0.005) {
      ctx.restore();
      return;
    }

    ctx.globalAlpha = fgAlpha;

    const hasPosters = timeline.highlights.length > 0;
    const countCaption =
      timeline.highlights.length > 0
        ? locale === 'en'
          ? `${timeline.highlights.length} standout chapters`
          : locale === 'ja'
            ? `${timeline.highlights.length}作品のハイライト`
            : `${timeline.highlights.length} destaques do ano`
        : '';

    const janLabel = locale === 'ja' ? '1月' : 'Jan';
    const decLabel = locale === 'en' ? 'Dec' : locale === 'ja' ? '12月' : 'Dez';
    const sweep = reducedMotion ? 1 : easeInOutCubic(clamp01((localTimeMs - 260) / 1350));

    if (isVertical) {
      const centerX = width / 2;
      const emblemSize = 72;
      drawReplayEmblem(ctx, centerX - emblemSize / 2, 148 + subtleLift * 0.3, emblemSize, palette.accent);

      ctx.textAlign = 'center';
      ctx.fillStyle = palette.accent;
      ctx.font = `600 30px ${FONT_STACK}`;
      ctx.fillText(scene.kicker, centerX, 266 + subtleLift * 0.4);

      if (hasPosters) {
        drawIntroPosterTriptych(
          ctx,
          timeline.highlights,
          loadedMedia,
          centerX,
          576,
          306,
          isDark,
          palette,
          localTimeMs,
          reducedMotion
        );
      }

      const headlineTopY = hasPosters ? 930 : 720;
      const headlineSize = 80;
      ctx.font = `700 ${headlineSize}px ${FONT_STACK}`;
      const lines = wrapTextLines(ctx, scene.headline, width * 0.76, 2);
      const subY = headlineTopY + lines.length * (headlineSize * 1.1) + 26;
      const ruleW = 460;
      const ruleY = subY + 76;

      if (!isDark) {
        drawLiquidGlassSurface(
          ctx,
          64,
          headlineTopY - 82 + subtleLift * 0.7,
          width - 128,
          ruleY + 64 - (headlineTopY - 82),
          32,
          false,
          backdropRef,
          0.74
        );
      }

      ctx.fillStyle = palette.textPrimary;
      ctx.font = `700 ${headlineSize}px ${FONT_STACK}`;
      lines.forEach((line, idx) => {
        ctx.fillText(line, centerX, headlineTopY + idx * (headlineSize * 1.1) + subtleLift);
      });

      ctx.fillStyle = palette.textSecondary;
      ctx.font = `500 30px ${FONT_STACK}`;
      ctx.fillText(truncateText(ctx, scene.subline, width * 0.76), centerX, subY + subtleLift);

      ctx.fillStyle = palette.border;
      drawRoundedRect(ctx, centerX - ruleW / 2, ruleY, ruleW, 4, 2);
      ctx.fill();
      ctx.fillStyle = palette.accent;
      drawRoundedRect(ctx, centerX - ruleW / 2, ruleY, Math.max(10, ruleW * sweep), 4, 2);
      ctx.fill();

      ctx.font = `600 22px ${FONT_STACK}`;
      ctx.fillStyle = palette.textSecondary;
      ctx.textAlign = 'left';
      ctx.fillText(janLabel, centerX - ruleW / 2, ruleY + 34);
      ctx.textAlign = 'center';
      if (countCaption) {
        ctx.fillText(countCaption, centerX, ruleY + 34);
      }
      ctx.textAlign = 'right';
      ctx.fillText(decLabel, centerX + ruleW / 2, ruleY + 34);
      ctx.textAlign = 'left';
    } else if (hasPosters) {
      // Landscape 16:9 Editorial Split: Crisp Typography (in Liquid Glass on Light) + Staggered 3-Poster Fan Right
      const padX = 112;

      if (!isDark) {
        drawLiquidGlassSurface(ctx, padX - 18, 96, 224, 84, 22, false, backdropRef, 0.54);
      }
      drawReplayEmblem(ctx, padX, 112, 52, palette.accent);
      ctx.fillStyle = palette.textPrimary;
      ctx.font = `700 30px ${FONT_STACK}`;
      ctx.fillText('REPLAY', padX + 68, 148);

      const leftMaxW = 790;
      const baseMidY = height / 2 - 46;
      const headlineSize = 82;
      ctx.font = `700 ${headlineSize}px ${FONT_STACK}`;
      const lines = wrapTextLines(ctx, scene.headline, leftMaxW, 2);
      const subY = baseMidY + 32 + lines.length * (headlineSize * 1.1) + 20;
      const ruleW = 480;
      const ruleY = subY + 72;

      if (!isDark) {
        const cardX = padX - 36;
        const cardY = baseMidY - 114 + subtleLift * 0.5;
        const cardW = leftMaxW + 72;
        const cardH = ruleY + 68 - (baseMidY - 114);
        drawLiquidGlassSurface(ctx, cardX, cardY, cardW, cardH, 34, false, backdropRef, 0.56);
      }

      ctx.fillStyle = palette.accent;
      ctx.font = `600 28px ${FONT_STACK}`;
      ctx.fillText(scene.kicker, padX, baseMidY - 58 + subtleLift * 0.5);

      ctx.fillStyle = palette.textPrimary;
      ctx.font = `700 ${headlineSize}px ${FONT_STACK}`;
      lines.forEach((line, idx) => {
        ctx.fillText(line, padX, baseMidY + 32 + idx * (headlineSize * 1.1) + subtleLift);
      });

      ctx.fillStyle = palette.textSecondary;
      ctx.font = `500 29px ${FONT_STACK}`;
      ctx.fillText(truncateText(ctx, scene.subline, leftMaxW), padX, subY + subtleLift);

      // Animated Jan -> Dec timeline bar on left
      ctx.fillStyle = palette.border;
      drawRoundedRect(ctx, padX, ruleY, ruleW, 4, 2);
      ctx.fill();
      ctx.fillStyle = palette.accent;
      drawRoundedRect(ctx, padX, ruleY, Math.max(10, ruleW * sweep), 4, 2);
      ctx.fill();

      ctx.font = `600 21px ${FONT_STACK}`;
      ctx.fillStyle = !isDark ? palette.textSecondary : palette.textTertiary;
      ctx.fillText(janLabel, padX, ruleY + 34);
      if (countCaption) {
        ctx.textAlign = 'center';
        ctx.fillText(countCaption, padX + ruleW / 2, ruleY + 34);
      }
      ctx.textAlign = 'right';
      ctx.fillText(decLabel, padX + ruleW, ruleY + 34);
      ctx.textAlign = 'left';

      // Right-column 3-poster editorial fan (always crisp, outside glass)
      drawIntroPosterTriptych(
        ctx,
        timeline.highlights,
        loadedMedia,
        1440,
        height / 2 - 8,
        304,
        isDark,
        palette,
        localTimeMs,
        reducedMotion
      );
    } else {
      // Fallback centered intro when library has no highlights yet
      const centerX = width / 2;
      const centerY = height / 2 - 12;
      drawReplayEmblem(ctx, centerX - 43, centerY - 210, 86, palette.accent);
      ctx.textAlign = 'center';
      ctx.fillStyle = palette.accent;
      ctx.font = `600 28px ${FONT_STACK}`;
      ctx.fillText(scene.kicker, centerX, centerY - 76 + subtleLift * 0.6);
      ctx.fillStyle = palette.textPrimary;
      ctx.font = `700 92px ${FONT_STACK}`;
      ctx.fillText(truncateText(ctx, scene.headline, width * 0.8), centerX, centerY + 28 + subtleLift);
      ctx.fillStyle = palette.textSecondary;
      ctx.font = `500 30px ${FONT_STACK}`;
      ctx.fillText(truncateText(ctx, scene.subline, width * 0.8), centerX, centerY + 96 + subtleLift);
      ctx.textAlign = 'left';
    }

    const introTrack = resolveSceneThemeTrack(scene, assetsByItemId, soundtrackMode);
    if (introTrack) {
      drawSoundtrackBadge(
        ctx,
        introTrack,
        width - (isVertical ? 72 : 112),
        height - (isVertical ? 118 : 104),
        isVertical ? width - 144 : 680,
        isDark,
        palette.accent,
        globalTimeMs,
        audioActive,
        reducedMotion,
        true,
        backdropRef
      );
    }
  }

  // ── 2. MILESTONE SCENE (Chronological Standout Anime / Game) ───────────────
  else if (scene.kind === 'milestone' && sceneHighlight) {
    const coverImg = loadedMedia.coversByItemId.get(sceneHighlight.itemId) ?? null;
    const bannerImg = loadedMedia.bannersByItemId.get(sceneHighlight.itemId) ?? coverImg;
    const zoom = reducedMotion ? 1.04 : 1.03 + localProgress * 0.07;
    const panX = reducedMotion ? 0 : (localProgress - 0.5) * -28;
    const backdropRef: LiquidGlassBackdropRef = {
      img: bannerImg,
      canvasW: width,
      canvasH: height,
      zoom,
      panX,
    };

    // Full-bleed slow Ken Burns ambient banner (vivid in Light mode behind Liquid Glass!)
    if (bannerImg && bgAlpha > 0.005) {
      ctx.save();
      ctx.globalAlpha = bgAlpha * (isDark ? 0.54 : 0.84);
      drawCoverImageCropped(ctx, bannerImg, 0, 0, width, height, zoom, panX, 0);
      ctx.restore();
    }

    // Directional editorial scrim (Dark mode keeps deep studio gradient; Light mode stays airy & clear)
    if (bgAlpha > 0.005) {
      ctx.save();
      ctx.globalAlpha = bgAlpha;
      const scrim = isVertical
        ? ctx.createLinearGradient(0, 0, 0, height)
        : ctx.createLinearGradient(0, 0, width, 0);
      if (isDark) {
        scrim.addColorStop(0, 'rgba(14, 14, 16, 0.92)');
        scrim.addColorStop(0.55, 'rgba(14, 14, 16, 0.74)');
        scrim.addColorStop(1, 'rgba(14, 14, 16, 0.54)');
      } else {
        scrim.addColorStop(0, 'rgba(245, 245, 247, 0.18)');
        scrim.addColorStop(0.55, 'rgba(245, 245, 247, 0.12)');
        scrim.addColorStop(1, 'rgba(245, 245, 247, 0.22)');
      }
      ctx.fillStyle = scrim;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }

    if (fgAlpha <= 0.005) {
      ctx.restore();
      return;
    }

    ctx.globalAlpha = fgAlpha;

    const padX = isVertical ? 76 : 112;
    const padY = isVertical ? 148 : 136;

    drawChronologicalHeaderTrack(
      ctx,
      timeline,
      scene,
      padX,
      padY,
      width - padX * 2,
      isDark,
      locale,
      palette,
      backdropRef
    );

    const specChips = buildMilestoneSpecChips(sceneHighlight, locale);
    const posterParallaxX = reducedMotion ? 0 : (localProgress - 0.5) * 10;
    const posterInnerZoom = reducedMotion ? 1 : 1.03 - motionEase * 0.03;
    const posterRing = isDark ? palette.border : 'rgba(255, 255, 255, 0.72)';

    if (isVertical) {
      // Vertical 9:16 composition: crisp centered poster above Liquid Glass editorial reading card
      const posterW = 472;
      const posterH = Math.round(posterW * 1.48);
      const posterX = Math.round((width - posterW) / 2 + posterParallaxX * 0.5);
      const posterY = 204 + subtleLift * 0.7;

      drawPosterCard(
        ctx,
        coverImg,
        posterX,
        posterY,
        posterW,
        posterH,
        28,
        sceneHighlight.title,
        isDark,
        posterRing,
        posterInnerZoom
      );

      const glassPadX = !isDark ? 36 : 0;
      const textX = padX + glassPadX;
      const textMaxW = width - padX * 2 - glassPadX * 2;
      const textTopY = posterY + posterH + (!isDark ? 92 : 84);

      const titleLen = sceneHighlight.title.length;
      const titleFont = titleLen > 42 ? 52 : titleLen > 26 ? 62 : 72;
      ctx.font = `700 ${titleFont}px ${FONT_STACK}`;
      const titleLines = wrapTextLines(ctx, sceneHighlight.title, textMaxW, 3);
      const hasRating = typeof sceneHighlight.rating === 'number' && sceneHighlight.rating > 0;
      const contentBottomY =
        textTopY +
        70 +
        titleLines.length * (titleFont * 1.12) +
        22 +
        (hasRating ? 46 : 0) +
        36 +
        (specChips.length > 0 ? 52 : 8);

      if (!isDark) {
        drawLiquidGlassSurface(
          ctx,
          padX,
          textTopY - 56 + subtleLift * 0.6,
          width - padX * 2,
          contentBottomY - (textTopY - 56) + 28,
          30,
          false,
          backdropRef,
          0.56
        );
      }

      ctx.fillStyle = palette.accent;
      ctx.font = `600 30px ${FONT_STACK}`;
      ctx.fillText(scene.kicker, textX, textTopY + subtleLift * 0.6);

      ctx.fillStyle = palette.textPrimary;
      ctx.font = `700 ${titleFont}px ${FONT_STACK}`;
      titleLines.forEach((line, idx) => {
        ctx.fillText(
          line,
          textX,
          textTopY + 70 + idx * (titleFont * 1.12) + subtleLift
        );
      });

      let cursorY = textTopY + 70 + titleLines.length * (titleFont * 1.12) + 22;

      if (hasRating && typeof sceneHighlight.rating === 'number') {
        drawRatingRow(ctx, sceneHighlight.rating, textX, cursorY + 8 + subtleLift, palette, isDark, 12);
        cursorY += 46;
      }

      const editorialSubline = buildMilestoneEditorialSubline(
        sceneHighlight,
        locale,
        scene.subline
      );
      ctx.fillStyle = palette.textSecondary;
      ctx.font = `500 29px ${FONT_STACK}`;
      ctx.fillText(
        truncateText(ctx, editorialSubline, textMaxW),
        textX,
        cursorY + 6 + subtleLift
      );
      cursorY += 36;

      drawSpecChips(ctx, specChips, textX, cursorY + subtleLift, textMaxW, palette);
    } else {
      // Landscape 16:9 composition: crisp 2:3 poster left + Liquid Glass editorial panel right
      const posterW = 400;
      const posterH = Math.round(posterW * 1.48);
      const posterX = padX + posterParallaxX;
      const posterY = Math.round((height - posterH) / 2) + 12 + subtleLift * 0.6;

      drawPosterCard(
        ctx,
        coverImg,
        posterX,
        posterY,
        posterW,
        posterH,
        24,
        sceneHighlight.title,
        isDark,
        posterRing,
        posterInnerZoom
      );

      const panelX = padX + posterW + 64;
      const panelW = width - panelX - padX;
      const glassPadX = !isDark ? 44 : 32;
      const textX = panelX + glassPadX;
      const textMaxW = panelW - glassPadX * 2;

      const titleLen = sceneHighlight.title.length;
      const titleFont = titleLen > 44 ? 54 : titleLen > 28 ? 66 : 78;
      ctx.font = `700 ${titleFont}px ${FONT_STACK}`;
      const titleLines = wrapTextLines(ctx, sceneHighlight.title, textMaxW, 3);
      const hasRating = typeof sceneHighlight.rating === 'number' && sceneHighlight.rating > 0;
      const blockHeight =
        34 + // kicker
        22 +
        titleLines.length * (titleFont * 1.1) +
        18 +
        (hasRating ? 46 : 0) +
        34 +
        (specChips.length > 0 ? 48 : 0);

      const blockTopY = Math.round((height - blockHeight) / 2) + 8;

      if (!isDark) {
        drawLiquidGlassSurface(
          ctx,
          panelX,
          blockTopY - 40 + subtleLift * 0.5,
          panelW,
          blockHeight + 80,
          32,
          false,
          backdropRef,
          0.56
        );
      }

      ctx.fillStyle = palette.accent;
      ctx.font = `600 28px ${FONT_STACK}`;
      ctx.fillText(scene.kicker, textX, blockTopY + 26 + subtleLift * 0.5);

      ctx.fillStyle = palette.textPrimary;
      ctx.font = `700 ${titleFont}px ${FONT_STACK}`;
      titleLines.forEach((line, idx) => {
        ctx.fillText(
          line,
          textX,
          blockTopY + 96 + idx * (titleFont * 1.1) + subtleLift
        );
      });

      let cursorY = blockTopY + 96 + titleLines.length * (titleFont * 1.1) + 18;

      if (hasRating && typeof sceneHighlight.rating === 'number') {
        drawRatingRow(ctx, sceneHighlight.rating, textX, cursorY + 10 + subtleLift, palette, isDark, 11);
        cursorY += 46;
      }

      const editorialSubline = buildMilestoneEditorialSubline(
        sceneHighlight,
        locale,
        scene.subline
      );
      ctx.fillStyle = palette.textSecondary;
      ctx.font = `500 27px ${FONT_STACK}`;
      ctx.fillText(
        truncateText(ctx, editorialSubline, textMaxW),
        textX,
        cursorY + 4 + subtleLift
      );
      cursorY += 34;

      drawSpecChips(ctx, specChips, textX, cursorY + subtleLift, textMaxW, palette);
    }

    const track = resolveSceneThemeTrack(scene, assetsByItemId, soundtrackMode);
    if (track) {
      drawSoundtrackBadge(
        ctx,
        track,
        isVertical ? padX : width - padX,
        height - (isVertical ? 124 : 104),
        isVertical ? width - padX * 2 : 760,
        isDark,
        palette.accent,
        globalTimeMs,
        audioActive,
        reducedMotion,
        !isVertical,
        backdropRef
      );
    }
  }

  // ── 3. RHYTHM SCENE (12-Month Activity Curve + KPI Panel) ──────────────────
  else if (scene.kind === 'rhythm') {
    const backdropRef: LiquidGlassBackdropRef = {
      img: backdropImg,
      canvasW: width,
      canvasH: height,
      zoom: 1.06,
    };

    if (backdropImg && bgAlpha > 0.005) {
      ctx.save();
      ctx.globalAlpha = bgAlpha * (isDark ? 0.16 : 0.48);
      drawCoverImageCropped(ctx, backdropImg, 0, 0, width, height, 1.06);
      ctx.restore();
    }

    if (!isDark && bgAlpha > 0.005) {
      ctx.save();
      ctx.globalAlpha = bgAlpha;
      const veil = ctx.createLinearGradient(0, 0, 0, height);
      veil.addColorStop(0, 'rgba(245, 245, 247, 0.56)');
      veil.addColorStop(0.42, 'rgba(245, 245, 247, 0.36)');
      veil.addColorStop(1, 'rgba(245, 245, 247, 0.28)');
      ctx.fillStyle = veil;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }

    if (fgAlpha <= 0.005) {
      ctx.restore();
      return;
    }

    ctx.globalAlpha = fgAlpha;

    const padX = isVertical ? 76 : 120;
    const padY = isVertical ? 148 : 136;
    drawChronologicalHeaderTrack(
      ctx,
      timeline,
      scene,
      padX,
      padY,
      width - padX * 2,
      isDark,
      locale,
      palette,
      backdropRef
    );

    const headerY = isVertical ? 268 : 224;
    ctx.fillStyle = palette.accent;
    ctx.font = `600 ${isVertical ? 30 : 26}px ${FONT_STACK}`;
    ctx.fillText(scene.kicker, padX, headerY + subtleLift * 0.5);

    ctx.fillStyle = palette.textPrimary;
    const hSize = isVertical ? 68 : 72;
    ctx.font = `700 ${hSize}px ${FONT_STACK}`;
    const hLines = wrapTextLines(ctx, scene.headline, width - padX * 2, 2);
    hLines.forEach((line, idx) => {
      ctx.fillText(line, padX, headerY + 70 + idx * (hSize * 1.12) + subtleLift);
    });

    const subY = headerY + 70 + hLines.length * (hSize * 1.12) + 16;
    ctx.fillStyle = palette.textSecondary;
    ctx.font = `500 ${isVertical ? 28 : 26}px ${FONT_STACK}`;
    ctx.fillText(truncateText(ctx, scene.subline, width - padX * 2), padX, subY + subtleLift);

    // 12-Month Vertical Bar Chart inside Architectural Studio / Liquid Glass Panel
    const chartX = padX;
    const chartW = width - padX * 2;
    const chartTop = isVertical ? subY + 88 : subY + 42;
    const bottomReserve = isVertical ? 196 : 134;
    const panelH = isVertical
      ? Math.min(780, height - bottomReserve - chartTop)
      : Math.max(360, Math.min(476, height - bottomReserve - chartTop));

    if (!isDark) {
      drawLiquidGlassSurface(ctx, chartX, chartTop, chartW, panelH, 32, false, backdropRef, 0.62);
    } else {
      ctx.save();
      drawRoundedRect(ctx, chartX, chartTop, chartW, panelH, 32);
      ctx.fillStyle = palette.surface;
      ctx.fill();
      ctx.strokeStyle = palette.border;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    const innerPad = isVertical ? 44 : 60;

    // Top Panel Summary KPI Strip (3 crisp stats separated by hairlines)
    const peakIdx = timeline.recap.monthlyActivity.reduce(
      (best, b) =>
        b.score > (timeline.recap.monthlyActivity[best]?.score ?? -1)
          ? b.monthIndex
          : best,
      0
    );
    const peakBucket = timeline.recap.monthlyActivity[peakIdx];
    const peakMonthFull =
      peakBucket && peakBucket.score > 0
        ? new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(
            new Date(Date.UTC(2026, peakIdx, 15))
          )
        : '—';
    const peakMonthClean =
      peakMonthFull.charAt(0).toUpperCase() + peakMonthFull.slice(1);

    const kpiCopy =
      locale === 'en'
        ? { peak: 'Peak month', completed: 'Completed', streak: 'Best streak', days: 'd' }
        : locale === 'ja'
          ? { peak: 'ピーク月', completed: '完了作品', streak: '最長連続', days: '日' }
          : { peak: 'Mês pico', completed: 'Concluídos', streak: 'Sequência', days: 'd' };

    const panelStats = [
      { label: kpiCopy.peak, value: peakMonthClean },
      { label: kpiCopy.completed, value: timeline.recap.completedCount.toLocaleString(locale) },
      {
        label: kpiCopy.streak,
        value:
          timeline.recap.longestStreakDays > 0
            ? `${timeline.recap.longestStreakDays}${kpiCopy.days}`
            : timeline.recap.averageRating
              ? `${timeline.recap.averageRating}★`
              : '—',
      },
    ];

    const kpiStripH = isVertical ? 96 : 84;
    const colW = (chartW - innerPad * 2) / 3;
    panelStats.forEach((stat, idx) => {
      const sx = chartX + innerPad + idx * colW;
      ctx.fillStyle = palette.textTertiary;
      ctx.font = `500 ${isVertical ? 20 : 18}px ${FONT_STACK}`;
      ctx.fillText(stat.label, sx, chartTop + 38);

      ctx.fillStyle = idx === 0 ? palette.accent : palette.textPrimary;
      ctx.font = `700 ${isVertical ? 32 : 28}px ${FONT_STACK}`;
      ctx.fillText(truncateText(ctx, stat.value, colW - 24), sx, chartTop + (isVertical ? 76 : 70));

      if (idx < 2) {
        ctx.fillStyle = palette.border;
        ctx.fillRect(sx + colW - 14, chartTop + 24, 1.5, kpiStripH - 32);
      }
    });

    // Hairline separating KPI strip from 12-month bars
    ctx.fillStyle = palette.border;
    ctx.fillRect(chartX + innerPad, chartTop + kpiStripH + 8, chartW - innerPad * 2, 1.5);

    const barsX = chartX + innerPad;
    const barsW = chartW - innerPad * 2;
    const barsTop = chartTop + kpiStripH + 56;
    const barsH = Math.max(140, panelH - kpiStripH - 126);
    const slotW = barsW / 12;
    const barW = Math.min(isVertical ? 44 : 56, slotW * 0.46);
    const maxScore = Math.max(1, timeline.recap.maxMonthlyScore);

    // Subtle horizontal reference gridlines (25%, 50%, 75%)
    ctx.save();
    ctx.strokeStyle = palette.gridLine;
    ctx.lineWidth = 1.5;
    for (const ratio of [0.25, 0.5, 0.75]) {
      const gy = Math.round(barsTop + barsH * (1 - ratio)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(barsX, gy);
      ctx.lineTo(barsX + barsW, gy);
      ctx.stroke();
    }
    ctx.restore();

    const monthFmt = new Intl.DateTimeFormat(locale, {
      month: 'narrow',
      timeZone: 'UTC',
    });

    timeline.recap.monthlyActivity.forEach((bucket, idx) => {
      const delayMs = reducedMotion ? 0 : 120 + idx * 50;
      const barGrowth = reducedMotion
        ? 1
        : easeOutExpo(clamp01((localTimeMs - delayMs) / 720));
      const targetRatio =
        bucket.score > 0 ? Math.max(0.14, bucket.score / maxScore) : 0.06;
      const bh = Math.max(12, Math.round(barsH * targetRatio * barGrowth));
      const bx = barsX + idx * slotW + (slotW - barW) / 2;
      const by = barsTop + (barsH - bh);

      const isPeak = bucket.score > 0 && idx === peakIdx;
      ctx.save();
      drawRoundedRect(ctx, bx, by, barW, bh, barW / 2);
      ctx.fillStyle =
        bucket.score > 0
          ? isPeak
            ? palette.accent
            : palette.accentSoft
          : palette.barIdle;
      ctx.fill();
      ctx.restore();

      // Floating numeric callout above tallest peak bar
      if (isPeak && barGrowth > 0.45) {
        const peakLabel =
          bucket.completions > 0
            ? `${bucket.completions}`
            : `${Math.round(bucket.score)}`;
        ctx.save();
        ctx.globalAlpha = fgAlpha * clamp01((barGrowth - 0.45) / 0.55);
        ctx.fillStyle = palette.accent;
        ctx.font = `700 ${isVertical ? 22 : 20}px ${FONT_STACK}`;
        ctx.textAlign = 'center';
        ctx.fillText(peakLabel, bx + barW / 2, by - 12);
        ctx.restore();
      }

      // Month initial label
      const label = monthFmt.format(new Date(Date.UTC(2026, idx, 15)));
      ctx.fillStyle = isPeak ? palette.textPrimary : palette.textTertiary;
      ctx.font = `${isPeak ? '700' : '500'} ${isVertical ? 23 : 21}px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.fillText(label, bx + barW / 2, barsTop + barsH + 42);
    });
    ctx.textAlign = 'left';

    const track = resolveSceneThemeTrack(scene, assetsByItemId, soundtrackMode);
    if (track) {
      drawSoundtrackBadge(
        ctx,
        track,
        isVertical ? padX : width - padX,
        height - (isVertical ? 118 : 90),
        isVertical ? width - padX * 2 : 700,
        isDark,
        palette.accent,
        globalTimeMs,
        audioActive,
        reducedMotion,
        !isVertical,
        backdropRef
      );
    }
  }

  // ── 4. FINALE SCENE (Editorial Closing Summary Poster) ──────────────────────
  else if (scene.kind === 'finale') {
    const backdropRef: LiquidGlassBackdropRef = {
      img: backdropImg,
      canvasW: width,
      canvasH: height,
      zoom: 1.05,
    };

    if (backdropImg && bgAlpha > 0.005) {
      ctx.save();
      ctx.globalAlpha = bgAlpha * (isDark ? 0.24 : 0.46);
      drawCoverImageCropped(ctx, backdropImg, 0, 0, width, height, 1.05);
      ctx.restore();
    }

    if (fgAlpha <= 0.005) {
      ctx.restore();
      return;
    }

    ctx.globalAlpha = fgAlpha;

    const padX = isVertical ? 76 : 112;
    const sheetM = isVertical ? 54 : 60;
    const sheetW = width - sheetM * 2;
    const sheetH = height - sheetM * 2;

    // Single-plane studio sheet (frosted Liquid Glass in Light mode so anime atmosphere glows around edges)
    if (!isDark) {
      drawLiquidGlassSurface(ctx, sheetM, sheetM, sheetW, sheetH, 44, false, backdropRef, 0.68);
    } else {
      ctx.save();
      drawRoundedRect(ctx, sheetM, sheetM, sheetW, sheetH, 44);
      ctx.fillStyle = palette.surface;
      ctx.fill();
      ctx.strokeStyle = palette.border;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    const innerX = sheetM + (isVertical ? 58 : 84);
    const innerY = sheetM + (isVertical ? 60 : 66);
    const innerW = sheetW - (isVertical ? 116 : 168);

    // Header Row
    drawReplayEmblem(ctx, innerX, innerY, 46, palette.accent);
    ctx.fillStyle = palette.textPrimary;
    ctx.font = `700 29px ${FONT_STACK}`;
    ctx.fillText('REPLAY', innerX + 62, innerY + 33);

    ctx.fillStyle = palette.textSecondary;
    ctx.font = `500 25px ${FONT_STACK}`;
    ctx.textAlign = 'right';
    ctx.fillText(
      truncateText(ctx, `${timeline.profileName} · ${timeline.periodLabel}`, innerW * 0.56),
      innerX + innerW,
      innerY + 33
    );
    ctx.textAlign = 'left';

    ctx.fillStyle = palette.border;
    ctx.fillRect(innerX, innerY + 70, innerW, 2);

    const recap = timeline.recap;
    const preferAnimeEpisodes =
      timeline.mediaScope === 'anime' &&
      recap.episodesWatched > 0 &&
      recap.totalHours < 10;
    const heroValue = preferAnimeEpisodes
      ? `${recap.episodesWatched.toLocaleString(locale)} ep`
      : recap.totalHours > 0
        ? `${recap.totalHours.toLocaleString(locale)} h`
        : recap.episodesWatched > 0
          ? `${recap.episodesWatched.toLocaleString(locale)} ep`
          : recap.totalTitles.toLocaleString(locale);

    const labels =
      locale === 'en'
        ? {
            completed: 'Completed',
            episodes: 'Episodes',
            activeDays: 'Active days',
            avgRating: 'Avg. rating',
          }
        : locale === 'ja'
          ? {
              completed: '完了作品',
              episodes: '視聴話数',
              activeDays: 'アクティブ日数',
              avgRating: '平均評価',
            }
          : {
              completed: 'Concluídos',
              episodes: 'Episódios',
              activeDays: 'Dias ativos',
              avgRating: 'Nota média',
            };

    const kpis = [
      { label: labels.completed, value: recap.completedCount.toLocaleString(locale) },
      { label: labels.episodes, value: recap.episodesWatched.toLocaleString(locale) },
      { label: labels.activeDays, value: recap.activeDaysCount.toLocaleString(locale) },
      {
        label: labels.avgRating,
        value: recap.averageRating ? `${recap.averageRating} / 5` : '—',
      },
    ];

    const maxFinalePosters = isVertical
      ? timeline.highlights.length >= 5
        ? 6
        : 3
      : Math.min(6, Math.max(4, timeline.highlights.length));
    const finaleHighlights = timeline.highlights.slice(0, maxFinalePosters);

    if (isVertical) {
      const useTwoRows = finaleHighlights.length >= 5;
      const heroY = innerY + (useTwoRows ? 124 : 146);
      ctx.fillStyle = palette.accent;
      ctx.font = `600 26px ${FONT_STACK}`;
      ctx.fillText(timeline.periodLabel, innerX, heroY);

      ctx.fillStyle = palette.textPrimary;
      ctx.font = `700 ${useTwoRows ? 102 : 122}px ${FONT_STACK}`;
      ctx.fillText(heroValue, innerX, heroY + (useTwoRows ? 104 : 122) + subtleLift * 0.5);

      ctx.fillStyle = palette.textSecondary;
      ctx.font = `500 ${useTwoRows ? 26 : 30}px ${FONT_STACK}`;
      const sigLines = wrapTextLines(ctx, recap.signatureLine, innerW, useTwoRows ? 1 : 2);
      sigLines.forEach((line, idx) => {
        ctx.fillText(line, innerX, heroY + (useTwoRows ? 152 : 182) + idx * 40);
      });

      // 2x2 KPIs
      const gridY = heroY + (useTwoRows ? 192 : 292);
      const cellGap = useTwoRows ? 16 : 22;
      const cellW = (innerW - cellGap) / 2;
      const cellH = useTwoRows ? 116 : 144;
      kpis.forEach((kpi, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const cx = innerX + col * (cellW + cellGap);
        const cy = gridY + row * (cellH + cellGap);
        ctx.save();
        drawRoundedRect(ctx, cx, cy, cellW, cellH, 22);
        ctx.fillStyle = palette.surfaceSoft;
        ctx.fill();
        ctx.restore();

        ctx.fillStyle = palette.textSecondary;
        ctx.font = `500 ${useTwoRows ? 20 : 22}px ${FONT_STACK}`;
        ctx.fillText(kpi.label, cx + 24, cy + (useTwoRows ? 38 : 46));
        ctx.fillStyle = palette.textPrimary;
        ctx.font = `700 ${useTwoRows ? 38 : 44}px ${FONT_STACK}`;
        ctx.fillText(kpi.value, cx + 24, cy + (useTwoRows ? 90 : 104));
      });

      // Standout Posters Gallery (3-up row OR 3x2 grid when >= 5 highlights)
      const rowY = gridY + cellH * 2 + cellGap + (useTwoRows ? 36 : 56);
      const cols = 3;
      const gapX = 24;
      const gapY = 56;
      const pW = Math.floor((innerW - gapX * (cols - 1)) / cols);
      const pH = Math.round(pW * (useTwoRows ? 1.40 : 1.48));

      finaleHighlights.forEach((h, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const stagger = reducedMotion
          ? 1
          : easeOutExpo(clamp01((localTimeMs - 100 - idx * 65) / 620));
        const tx = innerX + col * (pW + gapX);
        const ty = rowY + row * (pH + gapY) + (1 - stagger) * 22;
        ctx.save();
        ctx.globalAlpha = fgAlpha * stagger;
        drawPosterCard(
          ctx,
          loadedMedia.coversByItemId.get(h.itemId) ?? null,
          tx,
          ty,
          pW,
          pH,
          18,
          h.title,
          isDark,
          palette.border
        );
        ctx.fillStyle = palette.textPrimary;
        ctx.font = `600 20px ${FONT_STACK}`;
        ctx.fillText(truncateText(ctx, h.title, pW), tx, ty + pH + 30);
        ctx.restore();
      });
    } else {
      // Landscape 16:9 finale: Top metric + KPI strip above a sleek 4–6 poster museum gallery
      const topY = innerY + 126;
      ctx.fillStyle = palette.accent;
      ctx.font = `600 25px ${FONT_STACK}`;
      ctx.fillText(timeline.periodLabel, innerX, topY);

      ctx.fillStyle = palette.textPrimary;
      ctx.font = `700 104px ${FONT_STACK}`;
      ctx.fillText(heroValue, innerX, topY + 102 + subtleLift * 0.5);

      ctx.fillStyle = palette.textSecondary;
      ctx.font = `500 25px ${FONT_STACK}`;
      ctx.fillText(
        truncateText(ctx, recap.signatureLine, innerW * 0.50),
        innerX,
        topY + 148
      );

      // Right-aligned 2x2 KPIs next to hero metric
      const kpiBlockW = 680;
      const kpiStartX = innerX + innerW - kpiBlockW;
      const cellW = (kpiBlockW - 20) / 2;
      const cellH = 86;
      kpis.forEach((kpi, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const cx = kpiStartX + col * (cellW + 20);
        const cy = topY - 18 + row * (cellH + 16);
        ctx.save();
        drawRoundedRect(ctx, cx, cy, cellW, cellH, 18);
        ctx.fillStyle = palette.surfaceSoft;
        ctx.fill();
        ctx.restore();

        ctx.fillStyle = palette.textSecondary;
        ctx.font = `500 19px ${FONT_STACK}`;
        ctx.fillText(kpi.label, cx + 22, cy + 32);
        ctx.fillStyle = palette.textPrimary;
        ctx.font = `700 32px ${FONT_STACK}`;
        ctx.fillText(kpi.value, cx + 22, cy + 68);
      });

      // Standout Posters Gallery (up to 6 crisp posters)
      const galleryY = topY + 210;
      const count = Math.max(1, finaleHighlights.length);
      const gap = count >= 6 ? 24 : 30;
      const maxPHeight = sheetM + sheetH - galleryY - 116;
      const widthByCols = (innerW - gap * (count - 1)) / count;
      const widthByHeight = maxPHeight / 1.46;
      const pW = Math.floor(Math.min(246, widthByCols, widthByHeight));
      const pH = Math.round(pW * 1.46);
      const totalRowW = count * pW + (count - 1) * gap;
      const startRowX = innerX + (innerW - totalRowW) / 2;

      finaleHighlights.forEach((h, idx) => {
        const stagger = reducedMotion
          ? 1
          : easeOutExpo(clamp01((localTimeMs - 110 - idx * 70) / 640));
        const tx = startRowX + idx * (pW + gap);
        const ty = galleryY + (1 - stagger) * 24;
        ctx.save();
        ctx.globalAlpha = fgAlpha * stagger;
        drawPosterCard(
          ctx,
          loadedMedia.coversByItemId.get(h.itemId) ?? null,
          tx,
          ty,
          pW,
          pH,
          18,
          h.title,
          isDark,
          palette.border
        );
        ctx.fillStyle = palette.textPrimary;
        ctx.font = `600 ${count >= 6 ? 20 : 22}px ${FONT_STACK}`;
        ctx.fillText(truncateText(ctx, h.title, pW), tx, ty + pH + 32);
        ctx.fillStyle = palette.textSecondary;
        ctx.font = `500 ${count >= 6 ? 17 : 18}px ${FONT_STACK}`;
        const subMetric =
          typeof h.rating === 'number' && h.rating > 0
            ? `${h.rating}★${h.isFastBinge && h.bingeSpanDays ? ` · ${h.bingeSpanDays}d` : ''}`
            : h.developer || h.genre;
        ctx.fillText(truncateText(ctx, subMetric, pW), tx, ty + pH + 56);
        ctx.restore();
      });
    }

    const track = resolveSceneThemeTrack(scene, assetsByItemId, soundtrackMode);
    if (track && isVertical) {
      drawSoundtrackBadge(
        ctx,
        track,
        padX,
        sheetM + sheetH - 96,
        width - padX * 2,
        isDark,
        palette.accent,
        globalTimeMs,
        audioActive,
        reducedMotion,
        false
      );
    }
  }

  ctx.restore();
}

/**
 * Pure deterministic Apple-HIG frame renderer for REPLAY Recap Film.
 * Supports smooth cross-dissolves between chapters and is used identically for
 * both the live interactive `<canvas>` preview AND fast non-real-time HD MP4 export.
 */
export function renderRecapFilmFrame(
  ctx: CanvasRenderingContext2D,
  state: RecapFilmRenderState,
  timeMs: number
): void {
  const { timeline, format, cardTheme, reducedMotion = false } = state;
  const { width, height } = getRecapVideoDimensions(format);
  const isDark = cardTheme === 'dark';

  const palette: RecapRenderPalette = isDark
    ? {
        bg: '#0E0E10',
        surface: '#1C1C1F',
        surfaceSoft: '#252529',
        chipBg: 'rgba(28, 28, 31, 0.72)',
        border: 'rgba(255, 255, 255, 0.13)',
        gridLine: 'rgba(255, 255, 255, 0.08)',
        textPrimary: '#F5F5F7',
        textSecondary: '#A1A1A6',
        textTertiary: '#6E6E73',
        accent: '#0A84FF',
        accentSoft: 'rgba(10, 132, 255, 0.56)',
        barIdle: 'rgba(255, 255, 255, 0.14)',
      }
    : {
        bg: '#F5F5F7',
        surface: '#FFFFFF',
        surfaceSoft: '#EFEFF4',
        chipBg: 'rgba(255, 255, 255, 0.84)',
        border: 'rgba(0, 0, 0, 0.09)',
        gridLine: 'rgba(0, 0, 0, 0.07)',
        textPrimary: '#1D1D1F',
        textSecondary: '#6E6E73',
        textTertiary: '#86868B',
        accent: '#007AFF',
        accentSoft: 'rgba(0, 122, 255, 0.54)',
        barIdle: 'rgba(0, 0, 0, 0.10)',
      };

  // Clear solid neutral studio backdrop
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, width, height);

  if (timeline.scenes.length === 0) return;

  const { current, outgoing } = computeSceneCrossfadeWeights(
    timeline,
    timeMs,
    reducedMotion
  );

  if (outgoing && (outgoing.backdropAlpha > 0.005 || outgoing.foregroundAlpha > 0.005)) {
    renderSingleRecapScene(
      ctx,
      state,
      outgoing.scene,
      outgoing.localTimeMs,
      outgoing.localProgress,
      timeMs,
      outgoing.backdropAlpha,
      outgoing.foregroundAlpha,
      palette
    );
  }

  renderSingleRecapScene(
    ctx,
    state,
    current.scene,
    current.localTimeMs,
    current.localProgress,
    timeMs,
    current.backdropAlpha,
    current.foregroundAlpha,
    palette
  );
}

/**
 * Deterministically renders the complete OP/ED soundtrack with crossfades in
 * milliseconds using `OfflineAudioContext` (no real-time wait).
 */
async function mixRecapSoundtrackOffline(
  timeline: RecapStoryTimeline,
  assetsByItemId: Readonly<Record<number, RecapStoryMediaAsset>>,
  loadedMedia: RecapFilmLoadedMedia,
  soundtrackMode: RecapSoundtrackMode,
  sampleRate = 48_000
): Promise<AudioBuffer | null> {
  if (
    typeof OfflineAudioContext === 'undefined' ||
    loadedMedia.audioBuffersByUrl.size === 0
  ) {
    return null;
  }

  const totalSec = Math.max(1, timeline.totalDurationMs / 1000);
  const totalSamples = Math.ceil(totalSec * sampleRate);
  const offlineCtx = new OfflineAudioContext(2, totalSamples, sampleRate);
  const masterGain = offlineCtx.createGain();
  masterGain.gain.value = 0.85;
  masterGain.connect(offlineCtx.destination);

  let scheduledCount = 0;

  for (const scene of timeline.scenes) {
    const track = resolveSceneThemeTrack(scene, assetsByItemId, soundtrackMode);
    const buffer = track?.previewUrl
      ? loadedMedia.audioBuffersByUrl.get(track.previewUrl)
      : undefined;
    if (!buffer) continue;

    const startSec = scene.startMs / 1000;
    const durSec = scene.durationMs / 1000;
    const fadeSec = Math.min(0.6, durSec * 0.18);
    const offsetSec = buffer.duration > 18 ? 4.0 : 0;

    const src = offlineCtx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const gain = offlineCtx.createGain();
    gain.gain.setValueAtTime(0.0001, startSec);
    gain.gain.linearRampToValueAtTime(1.0, startSec + fadeSec);
    gain.gain.setValueAtTime(
      1.0,
      Math.max(startSec + fadeSec, startSec + durSec - fadeSec)
    );
    gain.gain.linearRampToValueAtTime(0.0001, startSec + durSec);

    src.connect(gain);
    gain.connect(masterGain);
    src.start(startSec, offsetSec, durSec + 0.06);
    scheduledCount += 1;
  }

  if (scheduledCount === 0) return null;
  return offlineCtx.startRendering();
}

interface SupportedVideoEncoderSpec {
  muxerCodec: 'avc' | 'vp9';
  config: VideoEncoderConfig;
}

interface SupportedAudioEncoderSpec {
  muxerCodec: 'aac' | 'opus';
  config: AudioEncoderConfig;
}

async function resolveFastVideoEncoderSpec(
  width: number,
  height: number,
  fps: number,
  bitrate: number
): Promise<SupportedVideoEncoderSpec | null> {
  if (
    typeof VideoEncoder === 'undefined' ||
    typeof VideoFrame === 'undefined' ||
    typeof VideoEncoder.isConfigSupported !== 'function'
  ) {
    return null;
  }

  const candidates: Array<{ muxerCodec: 'avc' | 'vp9'; codec: string }> = [
    { muxerCodec: 'avc', codec: 'avc1.640028' },
    { muxerCodec: 'avc', codec: 'avc1.4d0028' },
    { muxerCodec: 'avc', codec: 'avc1.42001f' },
    { muxerCodec: 'vp9', codec: 'vp09.00.31.08' },
  ];

  // Try hardware-accelerated realtime encoding first (5–10× faster on macOS/Windows/Linux GPUs),
  // then fall back gracefully to default realtime/software encoding.
  const accelModes: Array<HardwareAcceleration | undefined> = [
    'prefer-hardware',
    undefined,
  ];

  for (const hardwareAcceleration of accelModes) {
    for (const candidate of candidates) {
      const config: VideoEncoderConfig = {
        codec: candidate.codec,
        width,
        height,
        bitrate,
        framerate: fps,
        latencyMode: 'realtime',
        ...(hardwareAcceleration ? { hardwareAcceleration } : {}),
        ...(candidate.muxerCodec === 'avc' ? { avc: { format: 'avc' } } : {}),
      };
      try {
        const support = await VideoEncoder.isConfigSupported(config);
        if (support.supported) {
          return { muxerCodec: candidate.muxerCodec, config: support.config ?? config };
        }
      } catch {
        // Try next codec candidate
      }
    }
  }
  return null;
}

async function resolveFastAudioEncoderSpec(
  sampleRate: number,
  bitrate: number
): Promise<SupportedAudioEncoderSpec | null> {
  if (
    typeof AudioEncoder === 'undefined' ||
    typeof AudioData === 'undefined' ||
    typeof AudioEncoder.isConfigSupported !== 'function'
  ) {
    return null;
  }

  const candidates: Array<{ muxerCodec: 'aac' | 'opus'; codec: string }> = [
    { muxerCodec: 'aac', codec: 'mp4a.40.2' },
    { muxerCodec: 'opus', codec: 'opus' },
  ];

  for (const candidate of candidates) {
    const config: AudioEncoderConfig = {
      codec: candidate.codec,
      numberOfChannels: 2,
      sampleRate,
      bitrate,
    };
    try {
      const support = await AudioEncoder.isConfigSupported(config);
      if (support.supported) {
        return { muxerCodec: candidate.muxerCodec, config: support.config ?? config };
      }
    } catch {
      // Try next audio codec
    }
  }
  return null;
}

/**
 * Blazing-fast non-real-time HD MP4 export via WebCodecs (`VideoEncoder` + `AudioEncoder`)
 * and `mp4-muxer`. Renders a 35–50s 1280×720 / 720×1280 film in seconds instead of
 * waiting wall-clock duration, targeting ~10 MB output size.
 */
async function exportRecapVideoViaWebCodecs(
  options: ExportRecapVideoOptions
): Promise<ExportRecapVideoResult | null> {
  const {
    timeline,
    assetsByItemId,
    loadedMedia,
    format,
    soundtrackMode,
    includeAudio = true,
    signal,
    onProgress,
  } = options;

  const totalMs = Math.max(1000, timeline.totalDurationMs);
  const profile = computeRecapExportProfile(totalMs, format);
  const fps = options.fps ?? profile.fps;

  const videoSpec = await resolveFastVideoEncoderSpec(
    profile.width,
    profile.height,
    fps,
    profile.videoBitsPerSecond
  );
  if (!videoSpec) return null;

  if (signal?.aborted) {
    throw new DOMException('Video export cancelled', 'AbortError');
  }

  const audioSampleRate = 48_000;
  let mixedAudio: AudioBuffer | null = null;
  let audioSpec: SupportedAudioEncoderSpec | null = null;

  if (includeAudio && loadedMedia.audioBuffersByUrl.size > 0) {
    audioSpec = await resolveFastAudioEncoderSpec(
      audioSampleRate,
      profile.audioBitsPerSecond
    );
    if (audioSpec) {
      try {
        mixedAudio = await mixRecapSoundtrackOffline(
          timeline,
          assetsByItemId,
          loadedMedia,
          soundtrackMode,
          audioSampleRate
        );
      } catch {
        mixedAudio = null;
      }
    }
  }

  const hasAudio = Boolean(mixedAudio && audioSpec);
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: videoSpec.muxerCodec,
      width: profile.width,
      height: profile.height,
      frameRate: fps,
    },
    ...(hasAudio && audioSpec
      ? {
          audio: {
            codec: audioSpec.muxerCodec,
            numberOfChannels: 2,
            sampleRate: audioSampleRate,
          },
        }
      : {}),
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });

  let encoderError: Error | null = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => {
      muxer.addVideoChunk(chunk, meta);
    },
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });
  videoEncoder.configure(videoSpec.config);

  let audioEncoder: AudioEncoder | null = null;
  if (hasAudio && audioSpec) {
    audioEncoder = new AudioEncoder({
      output: (chunk, meta) => {
        muxer.addAudioChunk(chunk, meta);
      },
      error: (err) => {
        encoderError = err instanceof Error ? err : new Error(String(err));
      },
    });
    audioEncoder.configure(audioSpec.config);
  }

  const canvas = document.createElement('canvas');
  canvas.width = profile.width;
  canvas.height = profile.height;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    videoEncoder.close();
    audioEncoder?.close();
    throw new Error('Canvas 2D context unavailable for video export.');
  }

  const totalFrames = Math.max(1, Math.ceil((totalMs / 1000) * fps));
  const frameDurationUs = Math.round(1_000_000 / fps);
  const keyFrameInterval = fps * 2;

  try {
    // 1. Encode stereo OP/ED audio track offline (fast: ~50–180ms total)
    if (audioEncoder && mixedAudio) {
      const left = mixedAudio.getChannelData(0);
      const right =
        mixedAudio.numberOfChannels > 1 ? mixedAudio.getChannelData(1) : left;
      // Opus native 20ms frame at 48kHz = 960 samples; AAC-LC frame = 1024 samples
      const chunkSize = audioSpec?.muxerCodec === 'opus' ? 960 : 1024;
      for (let offset = 0; offset < left.length; offset += chunkSize) {
        if (signal?.aborted) {
          throw new DOMException('Video export cancelled', 'AbortError');
        }
        if (encoderError) throw encoderError;

        const frames = Math.min(chunkSize, left.length - offset);
        const planar = new Float32Array(frames * 2);
        planar.set(left.subarray(offset, offset + frames), 0);
        planar.set(right.subarray(offset, offset + frames), frames);

        const audioData = new AudioData({
          format: 'f32-planar',
          sampleRate: audioSampleRate,
          numberOfFrames: frames,
          numberOfChannels: 2,
          timestamp: Math.round((offset / audioSampleRate) * 1_000_000),
          data: planar,
        });
        audioEncoder.encode(audioData);
        audioData.close();

        if (audioEncoder.encodeQueueSize > 16) {
          await new Promise((r) => window.setTimeout(r, 2));
        }
      }
      onProgress?.(0.06);
    }

    // 2. Render & encode video frames as fast as hardware/CPU allows
    const renderState: RecapFilmRenderState = {
      ...options,
      audioActive: hasAudio,
    };

    for (let i = 0; i < totalFrames; i++) {
      if (signal?.aborted) {
        throw new DOMException('Video export cancelled', 'AbortError');
      }
      if (encoderError) throw encoderError;

      while (videoEncoder.encodeQueueSize > 8) {
        if (signal?.aborted) {
          throw new DOMException('Video export cancelled', 'AbortError');
        }
        await new Promise((r) => window.setTimeout(r, 4));
      }

      const timeMs = Math.min(totalMs, (i / fps) * 1000);
      ctx.save();
      ctx.setTransform(profile.scale, 0, 0, profile.scale, 0, 0);
      renderRecapFilmFrame(ctx, renderState, timeMs);
      ctx.restore();

      const timestampUs = Math.round((i * 1_000_000) / fps);
      const frame = new VideoFrame(canvas, {
        timestamp: timestampUs,
        duration: frameDurationUs,
      });
      videoEncoder.encode(frame, { keyFrame: i % keyFrameInterval === 0 });
      frame.close();

      if (i % 6 === 0 || i === totalFrames - 1) {
        const videoProgress = (i + 1) / totalFrames;
        const base = hasAudio ? 0.06 : 0;
        onProgress?.(Math.min(0.96, base + videoProgress * (0.96 - base)));
        await new Promise((r) => window.setTimeout(r, 0));
      }
    }

    if (signal?.aborted) {
      throw new DOMException('Video export cancelled', 'AbortError');
    }

    await videoEncoder.flush();
    if (audioEncoder) {
      await audioEncoder.flush();
    }
    if (encoderError) throw encoderError;

    muxer.finalize();
    const blob = new Blob([target.buffer], { type: 'video/mp4' });
    if (blob.size === 0) {
      throw new Error('Encoded MP4 video was empty.');
    }
    onProgress?.(1);
    return {
      blob,
      mimeType: 'video/mp4',
      extension: 'mp4',
    };
  } finally {
    try {
      if (videoEncoder.state !== 'closed') videoEncoder.close();
    } catch {
      // Ignore cleanup errors
    }
    try {
      if (audioEncoder && audioEncoder.state !== 'closed') audioEncoder.close();
    } catch {
      // Ignore cleanup errors
    }
  }
}

/**
 * Fallback real-time MediaRecorder export for browsers without WebCodecs support,
 * also using the adaptive 1280×720 / ~10 MB profile.
 */
async function exportRecapVideoViaMediaRecorder(
  options: ExportRecapVideoOptions
): Promise<ExportRecapVideoResult> {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') {
    throw new Error('Video recording is not supported in this browser.');
  }

  const {
    timeline,
    assetsByItemId,
    loadedMedia,
    format,
    soundtrackMode,
    includeAudio = true,
    signal,
    onProgress,
  } = options;

  const totalMs = Math.max(1000, timeline.totalDurationMs);
  const profile = computeRecapExportProfile(totalMs, format);
  const fps = options.fps ?? profile.fps;

  const canvas = document.createElement('canvas');
  canvas.width = profile.width;
  canvas.height = profile.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable for video export.');
  }

  if (typeof canvas.captureStream !== 'function') {
    throw new Error('Canvas captureStream is not supported in this browser.');
  }

  const videoStream = canvas.captureStream(fps);
  const combinedTracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];

  let exportAudioCtx: AudioContext | null = null;
  let hasScheduledAudio = false;
  const activeNodes: AudioBufferSourceNode[] = [];

  if (includeAudio && loadedMedia.audioBuffersByUrl.size > 0) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;

    if (AudioCtx) {
      try {
        exportAudioCtx = new AudioCtx();
        if (exportAudioCtx.state === 'suspended') {
          await exportAudioCtx.resume();
        }
        const dest = exportAudioCtx.createMediaStreamDestination();
        const masterGain = exportAudioCtx.createGain();
        masterGain.gain.value = 0.85;
        masterGain.connect(dest);

        const baseAudioTime = exportAudioCtx.currentTime + 0.08;

        for (const scene of timeline.scenes) {
          const track = resolveSceneThemeTrack(scene, assetsByItemId, soundtrackMode);
          const buffer = track?.previewUrl
            ? loadedMedia.audioBuffersByUrl.get(track.previewUrl)
            : undefined;
          if (!buffer) continue;

          const startSec = baseAudioTime + scene.startMs / 1000;
          const durSec = scene.durationMs / 1000;
          const fadeSec = Math.min(0.6, durSec * 0.18);
          const offsetSec = buffer.duration > 18 ? 4.0 : 0;

          const src = exportAudioCtx.createBufferSource();
          src.buffer = buffer;
          src.loop = true;

          const gain = exportAudioCtx.createGain();
          gain.gain.setValueAtTime(0.0001, startSec);
          gain.gain.linearRampToValueAtTime(1.0, startSec + fadeSec);
          gain.gain.setValueAtTime(
            1.0,
            Math.max(startSec + fadeSec, startSec + durSec - fadeSec)
          );
          gain.gain.linearRampToValueAtTime(0.0001, startSec + durSec);

          src.connect(gain);
          gain.connect(masterGain);
          src.start(startSec, offsetSec, durSec + 0.08);
          activeNodes.push(src);
          hasScheduledAudio = true;
        }

        if (hasScheduledAudio) {
          combinedTracks.push(...dest.stream.getAudioTracks());
        }
      } catch {
        // Proceed smoothly with video-only stream if audio destination fails
      }
    }
  }

  const combinedStream = new MediaStream(combinedTracks);
  const { mimeType, extension } = selectSupportedVideoMimeType();
  const recorderOptions: MediaRecorderOptions = {
    videoBitsPerSecond: profile.videoBitsPerSecond,
    ...(hasScheduledAudio ? { audioBitsPerSecond: profile.audioBitsPerSecond } : {}),
    ...(mimeType ? { mimeType } : {}),
  };

  const recorder = new MediaRecorder(combinedStream, recorderOptions);
  const chunks: BlobPart[] = [];

  recorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) {
      chunks.push(event.data);
    }
  };

  const cleanup = () => {
    for (const node of activeNodes) {
      try {
        node.stop();
      } catch {
        // Already stopped
      }
    }
    for (const track of combinedStream.getTracks()) {
      try {
        track.stop();
      } catch {
        // Ignore
      }
    }
    if (exportAudioCtx && exportAudioCtx.state !== 'closed') {
      void exportAudioCtx.close().catch(() => {});
    }
  };

  const drawScaledFrame = (tMs: number) => {
    ctx.save();
    ctx.setTransform(profile.scale, 0, 0, profile.scale, 0, 0);
    renderRecapFilmFrame(ctx, { ...options, audioActive: hasScheduledAudio }, tMs);
    ctx.restore();
  };

  drawScaledFrame(0);

  return new Promise<ExportRecapVideoResult>((resolve, reject) => {
    let rafId = 0;
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      window.cancelAnimationFrame(rafId);
      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch {
        // Ignore
      }
      cleanup();
      reject(err);
    };

    if (signal) {
      if (signal.aborted) {
        fail(new DOMException('Video export cancelled', 'AbortError'));
        return;
      }
      signal.addEventListener(
        'abort',
        () => fail(new DOMException('Video export cancelled', 'AbortError')),
        { once: true }
      );
    }

    recorder.onerror = () => {
      fail(new Error('MediaRecorder encountered an encoding error.'));
    };

    recorder.onstop = () => {
      if (settled) return;
      settled = true;
      window.cancelAnimationFrame(rafId);
      cleanup();
      const finalMime = recorder.mimeType || mimeType || 'video/webm';
      const blob = new Blob(chunks, { type: finalMime });
      if (blob.size === 0) {
        reject(new Error('Recorded video was empty.'));
        return;
      }
      onProgress?.(1);
      resolve({
        blob,
        mimeType: finalMime,
        extension: finalMime.includes('mp4') ? 'mp4' : extension,
      });
    };

    const startPerf = performance.now();
    recorder.start(250);

    const tick = () => {
      if (settled) return;
      const elapsedMs = performance.now() - startPerf;
      const clampedMs = Math.min(totalMs, elapsedMs);
      drawScaledFrame(clampedMs);
      onProgress?.(Math.min(0.99, clampedMs / totalMs));

      if (elapsedMs >= totalMs) {
        if (recorder.state !== 'inactive') {
          recorder.stop();
        }
        return;
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
  });
}

/**
 * Exports the complete animated REPLAY Recap film as an HD video Blob.
 * Uses non-real-time WebCodecs + MP4 muxing for ~5–10× faster rendering (~10 MB),
 * falling back seamlessly to MediaRecorder when WebCodecs is unavailable.
 */
export async function exportRecapVideoBlob(
  options: ExportRecapVideoOptions
): Promise<ExportRecapVideoResult> {
  if (typeof window === 'undefined') {
    throw new Error('Video export is only available in the browser.');
  }

  try {
    const fastResult = await exportRecapVideoViaWebCodecs(options);
    if (fastResult) return fastResult;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    // Fall back cleanly to MediaRecorder if a browser's WebCodecs encoder rejects the stream
  }

  return exportRecapVideoViaMediaRecorder(options);
}

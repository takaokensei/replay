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
import type { RecapPersonaId } from '@/src/lib/recap-insights';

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
 * Restrained Apple-style spring settle curve (gentle ~2.6% overshoot, zero cartoon bounce).
 */
export function easeOutBackSoft(t: number): number {
  const x = clamp01(t);
  if (x === 0 || x === 1) return x;
  const c1 = 0.62;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

/**
 * Deterministic count-up helper for hero metrics and KPI numbers.
 * Collapses immediately to the final value when reducedMotion is enabled.
 */
export function interpolateAnimatedCount(
  target: number,
  progress: number,
  reducedMotion = false
): number {
  if (!Number.isFinite(target)) return 0;
  if (reducedMotion || progress >= 1) return Math.round(target);
  if (progress <= 0) return 0;
  return Math.round(target * easeOutExpo(progress));
}

/**
 * Gentle continuous breathing drift for featured posters and emblems so long chapters
 * feel alive without distraction. Collapses to zero when reducedMotion is enabled.
 */
export function computeAmbientFloat(
  globalTimeMs: number,
  phaseOffset = 0,
  amplitudePx = 5,
  reducedMotion = false
): { dy: number; tiltRad: number } {
  if (reducedMotion) return { dy: 0, tiltRad: 0 };
  const phase = globalTimeMs / 1850 + phaseOffset;
  return {
    dy: Math.sin(phase) * amplitudePx,
    tiltRad: Math.cos(phase * 0.72) * 0.0045,
  };
}

/**
 * Subtle spatial camera-cut scale factor during chapter cross-dissolves.
 */
export function computeSceneTransitionScale(
  progress: number,
  direction: 'in' | 'out',
  reducedMotion = false
): number {
  if (reducedMotion) return 1;
  const p = clamp01(progress);
  if (direction === 'in') {
    return 0.986 + 0.014 * easeOutCubic(p);
  }
  return 1 + 0.012 * easeInOutCubic(p);
}

/**
 * Draws a crisp Apple-keynote masked baseline rise for a single line of display typography.
 */
function drawClippedLineReveal(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  baselineY: number,
  fontSize: number,
  progress: number,
  align: CanvasTextAlign = 'left',
  maxWidth?: number
) {
  const p = clamp01(progress);
  if (p <= 0.004) return;
  const eased = easeOutExpo(p);
  const rise = (1 - eased) * Math.round(fontSize * 0.56);
  const clipTop = baselineY - Math.round(fontSize * 1.06);
  const clipH = Math.round(fontSize * 1.44);

  ctx.save();
  ctx.beginPath();
  if (align === 'center') {
    const w = maxWidth ?? 1600;
    ctx.rect(x - w / 2 - 20, clipTop, w + 40, clipH);
  } else if (align === 'right') {
    const w = maxWidth ?? 1600;
    ctx.rect(x - w - 20, clipTop, w + 40, clipH);
  } else {
    const w = maxWidth ?? 1800;
    ctx.rect(x - 20, clipTop, w + 40, clipH);
  }
  ctx.clip();
  ctx.globalAlpha *= clamp01(p * 1.65);
  ctx.textAlign = align;
  ctx.fillText(text, x, baselineY + rise);
  ctx.restore();
}

/**
 * Subtle neutral studio light field drifting behind scenes for photographic depth.
 * Strictly neutral monochrome luminance — zero neon or decorative color.
 */
function drawAmbientStudioLight(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  isDark: boolean,
  globalTimeMs: number,
  alpha: number,
  reducedMotion: boolean
) {
  if (alpha <= 0.01) return;
  const driftX = reducedMotion ? 0 : Math.sin(globalTimeMs / 4600) * width * 0.08;
  const driftY = reducedMotion ? 0 : Math.cos(globalTimeMs / 5400) * height * 0.06;
  const cx = width * 0.62 + driftX;
  const cy = height * 0.36 + driftY;
  const r = Math.max(width, height) * 0.62;

  ctx.save();
  ctx.globalAlpha = alpha;
  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  if (isDark) {
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.065)');
    grad.addColorStop(0.45, 'rgba(10, 132, 255, 0.035)');
    grad.addColorStop(1, 'rgba(14, 14, 16, 0)');
  } else {
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.34)');
    grad.addColorStop(0.5, 'rgba(255, 255, 255, 0.08)');
    grad.addColorStop(1, 'rgba(245, 245, 247, 0)');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}

/**
 * Calm concentric Apple Blue halo rings emanating gently from the Persona emblem.
 */
function drawAmbientHaloRings(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  baseRadius: number,
  isDark: boolean,
  globalTimeMs: number,
  reducedMotion: boolean
) {
  if (reducedMotion) {
    ctx.save();
    ctx.strokeStyle = isDark ? 'rgba(10, 132, 255, 0.22)' : 'rgba(0, 122, 255, 0.18)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, baseRadius * 1.24, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    return;
  }

  ctx.save();
  const period = 2800;
  for (let i = 0; i < 2; i++) {
    const phase = ((globalTimeMs + i * (period / 2)) % period) / period;
    const radius = baseRadius * (0.98 + phase * 0.68);
    const ringAlpha = Math.sin(phase * Math.PI) * (isDark ? 0.34 : 0.26);
    if (ringAlpha <= 0.01) continue;
    ctx.strokeStyle = isDark
      ? `rgba(10, 132, 255, ${ringAlpha.toFixed(3)})`
      : `rgba(0, 122, 255, ${ringAlpha.toFixed(3)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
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

  // Deduplicate all items whose covers/banners appear in milestones, Top 5, or Seasonal Eras
  const itemsToPreloadMap = new Map<number, StoryHighlightMetrics>();
  for (const h of timeline.highlights) itemsToPreloadMap.set(h.itemId, h);
  for (const r of timeline.topRanked) itemsToPreloadMap.set(r.highlight.itemId, r.highlight);
  for (const era of timeline.seasonalEras) {
    if (era.featured) itemsToPreloadMap.set(era.featured.itemId, era.featured);
  }
  const itemsToPreload = Array.from(itemsToPreloadMap.values());

  // Load covers & widescreen banners in batches of 12
  const imageBatchSize = 12;
  for (let i = 0; i < itemsToPreload.length; i += imageBatchSize) {
    if (options?.signal?.aborted) break;
    const chunk = itemsToPreload.slice(i, i + imageBatchSize);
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
  innerZoom = 1,
  specularSweepProgress = -1
) {
  // Deep ambient studio contact shadow
  ctx.save();
  ctx.shadowColor = isDark ? 'rgba(0, 0, 0, 0.66)' : 'rgba(0, 0, 0, 0.22)';
  ctx.shadowBlur = 54;
  ctx.shadowOffsetY = 24;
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

  // Delicate diagonal studio specular light sweep on entrance (pure neutral white, crisp artwork intact)
  if (specularSweepProgress > 0 && specularSweepProgress < 1) {
    const sweepEased = easeInOutCubic(specularSweepProgress);
    const bandCenter = x - w * 0.4 + sweepEased * (w * 1.9);
    const sheenAlpha = Math.sin(specularSweepProgress * Math.PI) * (isDark ? 0.22 : 0.28);
    const sheenGrad = ctx.createLinearGradient(
      bandCenter - w * 0.28,
      y,
      bandCenter + w * 0.28,
      y + h * 0.65
    );
    sheenGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
    sheenGrad.addColorStop(0.5, `rgba(255, 255, 255, ${sheenAlpha.toFixed(3)})`);
    sheenGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = sheenGrad;
    ctx.fillRect(x, y, w, h);
  }

  // Subtle 1px studio specular top edge highlight (strictly neutral white)
  ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.24)' : 'rgba(255, 255, 255, 0.72)';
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
  starRadius = 11,
  localTimeMs = 2000,
  reducedMotion = true
) {
  const clamped = Math.max(0, Math.min(5, rating));
  const filledStars = Math.round(clamped);
  const gap = starRadius * 2.55;
  const emptyColor = isDark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(0, 0, 0, 0.13)';

  for (let i = 0; i < 5; i++) {
    const starProgress = reducedMotion
      ? 1
      : clamp01((localTimeMs - 170 - i * 50) / 280);
    if (starProgress <= 0.01) continue;
    const scale = reducedMotion ? 1 : easeOutBackSoft(starProgress);
    const cx = x + starRadius + i * gap;
    const cy = y - starRadius * 0.6;
    ctx.save();
    ctx.globalAlpha *= clamp01(starProgress * 1.45);
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    drawVectorStar(
      ctx,
      0,
      0,
      starRadius,
      starRadius * 0.46,
      i < filledStars ? palette.accent : emptyColor
    );
    ctx.restore();
  }

  const labelProgress = reducedMotion ? 1 : easeOutCubic(clamp01((localTimeMs - 340) / 260));
  if (labelProgress > 0.01) {
    ctx.save();
    ctx.globalAlpha *= labelProgress;
    ctx.fillStyle = palette.textSecondary;
    ctx.font = `600 22px ${FONT_STACK}`;
    ctx.fillText(clamped.toFixed(1), x + 5 * gap + 8, y);
    ctx.restore();
  }
}

function drawSpecChips(
  ctx: CanvasRenderingContext2D,
  chips: readonly string[],
  startX: number,
  y: number,
  maxWidth: number,
  palette: RecapRenderPalette,
  localTimeMs = 2000,
  reducedMotion = true
) {
  if (chips.length === 0) return;
  const chipH = 44;
  const padX = 18;
  const gap = 12;
  let cursorX = startX;

  ctx.save();
  ctx.font = `500 20px ${FONT_STACK}`;

  chips.forEach((label, idx) => {
    const textW = ctx.measureText(label).width;
    const chipW = Math.round(textW + padX * 2);
    if (cursorX + chipW > startX + maxWidth) return;

    const progress = reducedMotion
      ? 1
      : easeOutExpo(clamp01((localTimeMs - 250 - idx * 56) / 360));
    if (progress > 0.01) {
      const slideY = reducedMotion ? 0 : (1 - progress) * 14;
      ctx.save();
      ctx.globalAlpha *= progress;
      drawRoundedRect(ctx, cursorX, y + slideY, chipW, chipH, 12);
      ctx.fillStyle = palette.chipBg;
      ctx.fill();
      ctx.strokeStyle = palette.border;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = palette.textSecondary;
      ctx.textBaseline = 'middle';
      ctx.fillText(label, cursorX + padX, y + slideY + chipH / 2 + 1);
      ctx.textBaseline = 'alphabetic';
      ctx.restore();
    }

    cursorX += chipW + gap;
  });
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

/**
 * Draws a crisp, minimalist geometric insignia for each REPLAY Recap Persona
 * strictly using Apple Blue + neutral monochrome geometry (zero emoji/clipart).
 */
function drawPersonaEmblem(
  ctx: CanvasRenderingContext2D,
  personaId: RecapPersonaId,
  x: number,
  y: number,
  size: number,
  accentColor: string
) {
  ctx.save();
  drawRoundedRect(ctx, x, y, size, size, Math.round(size * 0.28));
  ctx.fillStyle = accentColor;
  ctx.fill();

  const cx = x + size / 2;
  const cy = y + size / 2;
  const u = size * 0.24;

  ctx.strokeStyle = '#FFFFFF';
  ctx.fillStyle = '#FFFFFF';
  ctx.lineWidth = Math.max(3, size * 0.065);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (personaId === 'binge_sprinter') {
    // Double fast-forward chevrons
    for (const shift of [-u * 0.55, u * 0.45]) {
      ctx.beginPath();
      ctx.moveTo(cx + shift - u * 0.36, cy - u * 0.62);
      ctx.lineTo(cx + shift + u * 0.36, cy);
      ctx.lineTo(cx + shift - u * 0.36, cy + u * 0.62);
      ctx.stroke();
    }
  } else if (personaId === 'discerning_curator') {
    // Precision 5-point editorial star
    drawVectorStar(ctx, cx, cy, u * 1.05, u * 0.46, '#FFFFFF');
  } else if (personaId === 'genre_explorer') {
    // Minimal compass diamond + center dot
    ctx.beginPath();
    ctx.moveTo(cx, cy - u * 1.05);
    ctx.lineTo(cx + u * 0.68, cy);
    ctx.lineTo(cx, cy + u * 1.05);
    ctx.lineTo(cx - u * 0.68, cy);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, u * 0.22, 0, Math.PI * 2);
    ctx.fill();
  } else if (personaId === 'saga_devotee') {
    // Stacked horizontal chapter bars
    for (const dy of [-u * 0.62, 0, u * 0.62]) {
      ctx.beginPath();
      ctx.moveTo(cx - u * 0.82, cy + dy);
      ctx.lineTo(cx + u * 0.82, cy + dy);
      ctx.stroke();
    }
  } else if (personaId === 'steady_chronicler') {
    // Concentric rhythm rings
    ctx.beginPath();
    ctx.arc(cx, cy, u * 0.92, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, u * 0.34, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Clean geometric play triangle
    ctx.beginPath();
    ctx.moveTo(x + size * 0.37, y + size * 0.28);
    ctx.lineTo(x + size * 0.72, y + size * 0.5);
    ctx.lineTo(x + size * 0.37, y + size * 0.72);
    ctx.closePath();
    ctx.fill();
  }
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
  ctx.shadowColor = isDark ? 'rgba(0, 0, 0, 0.48)' : 'rgba(0, 0, 0, 0.14)';
  ctx.shadowBlur = isDark ? 42 : 40;
  ctx.shadowOffsetY = isDark ? 16 : 14;
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.fillStyle = isDark ? 'rgba(18, 18, 22, 0.52)' : 'rgba(255, 255, 255, 0.24)';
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
        ? 'blur(26px) saturate(1.28) brightness(0.92)'
        : 'blur(30px) saturate(1.28) brightness(1.06)';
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

  const fillAlpha = fillAlphaOverride ?? (isDark ? 0.64 : 0.54);
  ctx.fillStyle = isDark
    ? `rgba(22, 22, 26, ${fillAlpha})`
    : `rgba(255, 255, 255, ${fillAlpha})`;
  ctx.fillRect(x, y, w, h);

  // Subtle neutral top-to-bottom glass specular reflection
  const sheen = ctx.createLinearGradient(x, y, x, y + h);
  if (isDark) {
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.12)');
    sheen.addColorStop(0.36, 'rgba(255, 255, 255, 0.03)');
    sheen.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
  } else {
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.30)');
    sheen.addColorStop(0.45, 'rgba(255, 255, 255, 0.07)');
    sheen.addColorStop(1, 'rgba(245, 245, 247, 0.04)');
  }
  ctx.fillStyle = sheen;
  ctx.fillRect(x, y, w, h);

  // Crisp top specular edge
  ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.25)' : 'rgba(255, 255, 255, 0.92)';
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

  drawLiquidGlassSurface(
    ctx,
    drawX,
    y,
    totalW,
    badgeH,
    18,
    isDark,
    backdrop,
    isDark ? 0.66 : 0.58
  );

  // Subtle 4-bar equalizer synced to playback clock (alive even with subtle idle wave when not reducedMotion)
  const barW = 4;
  const barGap = 4;
  const eqStartX = drawX + padX;
  const eqBaseY = y + badgeH / 2 + 10;
  for (let i = 0; i < 4; i++) {
    const speed = audioActive ? 220 : 520;
    const phase = (timeMs / speed) * (1 + i * 0.29) + i * 1.3;
    const heightNorm = reducedMotion
      ? 0.36 + (i % 2) * 0.24
      : audioActive
        ? 0.28 + 0.72 * Math.abs(Math.sin(phase))
        : 0.30 + 0.34 * Math.abs(Math.sin(phase));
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
 * without crowding, framed in a Liquid Glass toolbar capsule in both Dark and Light appearances
 * so legibility stays razor-sharp over vivid anime backdrops.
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

  const innerPadX = 24;
  drawLiquidGlassSurface(
    ctx,
    x - 6,
    y - 38,
    w + 12,
    62,
    20,
    isDark,
    backdrop,
    isDark ? 0.56 : 0.52
  );

  const leftX = x + innerPadX;
  const rightEdge = x + w - innerPadX;

  // Quiet brand mark on the left
  ctx.fillStyle = palette.textPrimary;
  ctx.font = `600 22px ${FONT_STACK}`;
  const brandText = `REPLAY · ${timeline.periodLabel}`;
  ctx.fillText(brandText, leftX, y);

  // Chapter counter right after brand mark when on a milestone
  if (activeMilestonePosition >= 0 && milestones.length > 0) {
    const brandW = ctx.measureText(brandText).width;
    const counterText = `${String(activeMilestonePosition + 1).padStart(2, '0')} / ${String(milestones.length).padStart(2, '0')}`;
    ctx.fillStyle = palette.textSecondary;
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
 * Draws the staggered 3-poster editorial fan for the Intro chapter (crisp unblurred covers)
 * with spring entrance, continuous gentle breathing drift, and a studio specular sweep on #1.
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
  globalTimeMs: number,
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
    delayMs: number,
    phaseOffset: number,
    isHeroCenter: boolean
  ) => {
    const rawProgress = reducedMotion ? 1 : clamp01((localTimeMs - delayMs) / 780);
    const enter = reducedMotion ? 1 : easeOutExpo(rawProgress);
    const springScale = reducedMotion ? 1 : 0.92 + 0.08 * easeOutBackSoft(rawProgress);
    const lift = reducedMotion ? 0 : (1 - enter) * 38;
    const float = computeAmbientFloat(
      globalTimeMs,
      phaseOffset,
      isHeroCenter ? 5.5 : 4,
      reducedMotion
    );
    const sweep =
      isHeroCenter && !reducedMotion
        ? clamp01((localTimeMs - 560) / 960)
        : -1;

    ctx.save();
    ctx.globalAlpha *= enter;
    ctx.translate(centerX + offsetX, centerY + offsetY + lift + float.dy);
    ctx.rotate(angleRad * enter + float.tiltRad);
    ctx.scale(springScale, springScale);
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
      isDark ? 'rgba(255, 255, 255, 0.18)' : 'rgba(255, 255, 255, 0.78)',
      reducedMotion ? 1 : 1.03 - enter * 0.03,
      sweep > 0 && sweep < 1 ? sweep : -1
    );
    ctx.restore();
  };

  if (sample[1]) {
    renderTiltedCard(sample[1], -fanOffsetX, fanOffsetY, sideW, sideH, -0.095, 170, 1.4, false);
  }
  if (sample[2]) {
    renderTiltedCard(sample[2], fanOffsetX, fanOffsetY, sideW, sideH, 0.095, 240, 2.8, false);
  }
  renderTiltedCard(sample[0], 0, 0, centerW, centerH, 0, 50, 0, true);
}

export type RecapMotionArchetype =
  | 'kinetic'
  | 'ethereal'
  | 'noir'
  | 'lyrical'
  | 'upbeat'
  | 'editorial';

export interface SceneMotionProfile {
  archetype: RecapMotionArchetype;
  layoutSide: 'left' | 'right';
  zoomStart: number;
  zoomEnd: number;
  panXSpan: number;
  panYSpan: number;
  enterOffsetX: number;
  enterOffsetY: number;
  enterTiltRad: number;
  floatAmplitude: number;
  enterDurationMs: number;
  shutterReveal: boolean;
}

/**
 * Deterministically selects a genre- and mood-adaptive animation choreography
 * for each Recap chapter so consecutive anime/game scenes feel distinct instead
 * of repeating the same motion template. Automatically collapses kinetic deltas
 * when `reducedMotion` is enabled.
 */
export function resolveSceneMotionProfile(
  highlight: { genre?: string; title?: string; mediaType?: string } | null | undefined,
  sceneIndex: number,
  reducedMotion = false
): SceneMotionProfile {
  const layoutSide: 'left' | 'right' = sceneIndex % 2 === 1 ? 'left' : 'right';
  const rawGenre = (highlight?.genre ?? '').toLowerCase();

  let archetype: RecapMotionArchetype = 'editorial';
  if (
    rawGenre.includes('ação') ||
    rawGenre.includes('acao') ||
    rawGenre.includes('action') ||
    rawGenre.includes('aventur') ||
    rawGenre.includes('adventur') ||
    rawGenre.includes('sport') ||
    rawGenre.includes('esport') ||
    rawGenre.includes('mecha') ||
    rawGenre.includes('shooter') ||
    rawGenre.includes('fighting')
  ) {
    archetype = 'kinetic';
  } else if (
    rawGenre.includes('fantas') ||
    rawGenre.includes('sci-fi') ||
    rawGenre.includes('ficção') ||
    rawGenre.includes('ficcao') ||
    rawGenre.includes('supernatural') ||
    rawGenre.includes('sobrenatural') ||
    rawGenre.includes('rpg')
  ) {
    archetype = 'ethereal';
  } else if (
    rawGenre.includes('mist') ||
    rawGenre.includes('myster') ||
    rawGenre.includes('thriller') ||
    rawGenre.includes('psycholog') ||
    rawGenre.includes('psicol') ||
    rawGenre.includes('horror') ||
    rawGenre.includes('terror') ||
    rawGenre.includes('suspense')
  ) {
    archetype = 'noir';
  } else if (
    rawGenre.includes('drama') ||
    rawGenre.includes('romance') ||
    rawGenre.includes('slice') ||
    rawGenre.includes('music') ||
    rawGenre.includes('música') ||
    rawGenre.includes('musica')
  ) {
    archetype = 'lyrical';
  } else if (
    rawGenre.includes('coméd') ||
    rawGenre.includes('comed') ||
    rawGenre.includes('school') ||
    rawGenre.includes('escolar') ||
    rawGenre.includes('platform')
  ) {
    archetype = 'upbeat';
  }

  if (reducedMotion) {
    return {
      archetype,
      layoutSide,
      zoomStart: 1.04,
      zoomEnd: 1.04,
      panXSpan: 0,
      panYSpan: 0,
      enterOffsetX: 0,
      enterOffsetY: 0,
      enterTiltRad: 0,
      floatAmplitude: 0,
      enterDurationMs: 1,
      shutterReveal: false,
    };
  }

  const sideDir = layoutSide === 'left' ? -1 : 1;

  switch (archetype) {
    case 'kinetic':
      return {
        archetype,
        layoutSide,
        zoomStart: 1.04,
        zoomEnd: 1.155,
        panXSpan: -44 * sideDir,
        panYSpan: -8,
        enterOffsetX: 56 * sideDir,
        enterOffsetY: 8,
        enterTiltRad: 0.022 * sideDir,
        floatAmplitude: 3.2,
        enterDurationMs: 520,
        shutterReveal: false,
      };
    case 'ethereal':
      return {
        archetype,
        layoutSide,
        zoomStart: 1.125,
        zoomEnd: 1.03,
        panXSpan: 24 * sideDir,
        panYSpan: -18,
        enterOffsetX: 0,
        enterOffsetY: 34,
        enterTiltRad: -0.012 * sideDir,
        floatAmplitude: 6.2,
        enterDurationMs: 820,
        shutterReveal: false,
      };
    case 'noir':
      return {
        archetype,
        layoutSide,
        zoomStart: 1.02,
        zoomEnd: 1.11,
        panXSpan: -16 * sideDir,
        panYSpan: 14,
        enterOffsetX: 0,
        enterOffsetY: 14,
        enterTiltRad: 0,
        floatAmplitude: 2.0,
        enterDurationMs: 740,
        shutterReveal: true,
      };
    case 'lyrical':
      return {
        archetype,
        layoutSide,
        zoomStart: 1.045,
        zoomEnd: 1.095,
        panXSpan: -36 * sideDir,
        panYSpan: -6,
        enterOffsetX: 18 * sideDir,
        enterOffsetY: 22,
        enterTiltRad: 0.008 * sideDir,
        floatAmplitude: 5.0,
        enterDurationMs: 760,
        shutterReveal: false,
      };
    case 'upbeat':
      return {
        archetype,
        layoutSide,
        zoomStart: 1.035,
        zoomEnd: 1.115,
        panXSpan: 28 * sideDir,
        panYSpan: -14,
        enterOffsetX: 22 * sideDir,
        enterOffsetY: 36,
        enterTiltRad: -0.036 * sideDir,
        floatAmplitude: 5.4,
        enterDurationMs: 600,
        shutterReveal: false,
      };
    case 'editorial':
    default:
      return {
        archetype: 'editorial',
        layoutSide,
        zoomStart: 1.03,
        zoomEnd: 1.115,
        panXSpan: -30 * sideDir,
        panYSpan: -12,
        enterOffsetX: 28 * sideDir,
        enterOffsetY: 18,
        enterTiltRad: 0,
        floatAmplitude: 4.2,
        enterDurationMs: 680,
        shutterReveal: false,
      };
  }
}

/**
 * Draws restrained, genre-matched atmospheric choreography motifs in strictly
 * neutral monochrome + Apple Blue (honoring AGENTS.md: zero neon/rainbow/clutter).
 */
function drawGenreAmbientMotif(
  ctx: CanvasRenderingContext2D,
  profile: SceneMotionProfile,
  width: number,
  height: number,
  isDark: boolean,
  accentColor: string,
  localTimeMs: number,
  globalTimeMs: number,
  alpha: number,
  reducedMotion: boolean
) {
  if (reducedMotion || alpha <= 0.01) return;

  ctx.save();
  ctx.globalAlpha = alpha;
  const tSec = globalTimeMs / 1000;
  const lineNeutral = isDark
    ? 'rgba(255, 255, 255, 0.09)'
    : 'rgba(29, 29, 31, 0.08)';
  const accentSoft = isDark
    ? 'rgba(10, 132, 255, 0.24)'
    : 'rgba(0, 122, 255, 0.18)';

  if (profile.archetype === 'kinetic') {
    // Crisp angled studio velocity streaks gliding smoothly across the stage
    const dir = profile.layoutSide === 'left' ? 1 : -1;
    ctx.lineCap = 'round';
    for (let i = 0; i < 5; i++) {
      const yBase = height * (0.18 + i * 0.16);
      const speed = 120 + i * 32;
      const travel = ((tSec * speed + i * 240) % (width + 420)) - 210;
      const xStart = dir > 0 ? travel : width - travel;
      const len = 110 + (i % 3) * 65;
      ctx.strokeStyle = i === 2 ? accentSoft : lineNeutral;
      ctx.lineWidth = i === 2 ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.moveTo(xStart, yBase);
      ctx.lineTo(xStart + len * dir, yBase - 14);
      ctx.stroke();
    }
  } else if (profile.archetype === 'ethereal') {
    // Soft monochrome & Apple Blue studio bokeh motes drifting upward
    for (let i = 0; i < 8; i++) {
      const seed = i * 1.618;
      const cx =
        width * (0.1 + ((i * 0.13 + Math.sin(tSec * 0.35 + seed) * 0.03) % 0.85));
      const rawY = height - (((tSec * (18 + (i % 3) * 9) + i * 130) % (height + 160)) - 80);
      const radius = 10 + (i % 4) * 9;
      const grad = ctx.createRadialGradient(cx, rawY, 0, cx, rawY, radius * 2.4);
      const isBlueMote = i % 3 === 0;
      grad.addColorStop(
        0,
        isBlueMote
          ? isDark
            ? 'rgba(10, 132, 255, 0.22)'
            : 'rgba(0, 122, 255, 0.16)'
          : isDark
            ? 'rgba(255, 255, 255, 0.14)'
            : 'rgba(255, 255, 255, 0.45)'
      );
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, rawY, radius * 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (profile.archetype === 'noir') {
    // Architectural diagonal monochrome studio spotlight sweeping gently
    const sweep = Math.sin(tSec * 0.55) * width * 0.12;
    const beamX = width * (profile.layoutSide === 'left' ? 0.68 : 0.32) + sweep;
    const grad = ctx.createLinearGradient(beamX - 240, 0, beamX + 240, height);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0)');
    grad.addColorStop(
      0.5,
      isDark ? 'rgba(255, 255, 255, 0.065)' : 'rgba(29, 29, 31, 0.05)'
    );
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(beamX - 180, 0);
    ctx.lineTo(beamX + 120, 0);
    ctx.lineTo(beamX + 340, height);
    ctx.lineTo(beamX + 20, height);
    ctx.closePath();
    ctx.fill();
  } else if (profile.archetype === 'lyrical') {
    // Serene drifting horizontal cadence waves with subtle Apple Blue horizon cue
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 3; i++) {
      const baseY = height * (0.28 + i * 0.22);
      ctx.strokeStyle = i === 1 ? accentSoft : lineNeutral;
      ctx.beginPath();
      for (let x = 0; x <= width; x += 48) {
        const y = baseY + Math.sin(x * 0.0045 + tSec * 0.9 + i * 1.4) * 14;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  } else if (profile.archetype === 'upbeat') {
    // Minimalist rhythmic cadence bars pulsing quietly in the corner margin
    const anchorX = profile.layoutSide === 'left' ? width - 168 : 112;
    const baseY = height - 132;
    const barCount = 5;
    const pulseEntrance = easeOutExpo(clamp01((localTimeMs - 140) / 480));
    for (let i = 0; i < barCount; i++) {
      const h = (14 + Math.abs(Math.sin(tSec * 4.2 + i * 0.9)) * 28) * pulseEntrance;
      ctx.fillStyle = i === 2 ? accentColor : lineNeutral;
      drawRoundedRect(ctx, anchorX + i * 11, baseY - h, 5, h, 2.5);
      ctx.fill();
    }
  }

  ctx.restore();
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
    const zoom = reducedMotion ? 1.04 : 1.02 + localProgress * 0.06;
    const panX = reducedMotion ? 0 : (localProgress - 0.5) * -22;
    const panY = reducedMotion ? 0 : Math.sin(globalTimeMs / 4200) * 6;
    const backdropRef: LiquidGlassBackdropRef = {
      img: backdropImg,
      canvasW: width,
      canvasH: height,
      zoom,
      panX,
      panY,
    };

    if (backdropImg && bgAlpha > 0.005) {
      ctx.save();
      ctx.globalAlpha = bgAlpha * (isDark ? 0.44 : 0.68);
      drawCoverImageCropped(ctx, backdropImg, 0, 0, width, height, zoom, panX, panY);
      ctx.restore();
    }

    // Architectural studio scrim (delicate veil so artwork breathes softly behind Liquid Glass)
    if (bgAlpha > 0.005) {
      ctx.save();
      ctx.globalAlpha = bgAlpha;
      const scrim = isVertical
        ? ctx.createLinearGradient(0, 0, 0, height)
        : ctx.createLinearGradient(0, 0, width, 0);
      if (isDark) {
        scrim.addColorStop(0, 'rgba(14, 14, 16, 0.84)');
        scrim.addColorStop(0.55, 'rgba(14, 14, 16, 0.66)');
        scrim.addColorStop(1, 'rgba(14, 14, 16, 0.56)');
      } else {
        scrim.addColorStop(0, 'rgba(245, 245, 247, 0.28)');
        scrim.addColorStop(0.55, 'rgba(245, 245, 247, 0.16)');
        scrim.addColorStop(1, 'rgba(245, 245, 247, 0.24)');
      }
      ctx.fillStyle = scrim;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
      drawAmbientStudioLight(ctx, width, height, isDark, globalTimeMs, bgAlpha, reducedMotion);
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
    const sweep = reducedMotion ? 1 : easeInOutCubic(clamp01((localTimeMs - 260) / 1400));
    const kickerReveal = reducedMotion ? 1 : easeOutCubic(clamp01((localTimeMs - 60) / 480));
    const subReveal = reducedMotion ? 1 : easeOutCubic(clamp01((localTimeMs - 280) / 540));

    if (isVertical) {
      const centerX = width / 2;
      const emblemSize = 72;
      const emblemSpring = reducedMotion ? 1 : easeOutBackSoft(clamp01(localTimeMs / 540));
      ctx.save();
      ctx.translate(centerX, 148 + emblemSize / 2 + subtleLift * 0.3);
      ctx.scale(emblemSpring, emblemSpring);
      drawReplayEmblem(ctx, -emblemSize / 2, -emblemSize / 2, emblemSize, palette.accent);
      ctx.restore();

      ctx.save();
      ctx.globalAlpha = fgAlpha * kickerReveal;
      ctx.textAlign = 'center';
      ctx.fillStyle = palette.accent;
      ctx.font = `600 30px ${FONT_STACK}`;
      ctx.fillText(scene.kicker, centerX, 266 + (1 - kickerReveal) * 14);
      ctx.restore();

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
          globalTimeMs,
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

      drawLiquidGlassSurface(
        ctx,
        64,
        headlineTopY - 82 + subtleLift * 0.5,
        width - 128,
        ruleY + 64 - (headlineTopY - 82),
        32,
        isDark,
        backdropRef,
        isDark ? 0.64 : 0.72
      );

      ctx.fillStyle = palette.textPrimary;
      ctx.font = `700 ${headlineSize}px ${FONT_STACK}`;
      lines.forEach((line, idx) => {
        const lineProg = reducedMotion
          ? 1
          : clamp01((localTimeMs - 110 - idx * 95) / 620);
        drawClippedLineReveal(
          ctx,
          line,
          centerX,
          headlineTopY + idx * (headlineSize * 1.1),
          headlineSize,
          lineProg,
          'center',
          width * 0.8
        );
      });

      ctx.save();
      ctx.globalAlpha = fgAlpha * subReveal;
      ctx.textAlign = 'center';
      ctx.fillStyle = palette.textSecondary;
      ctx.font = `500 30px ${FONT_STACK}`;
      ctx.fillText(
        truncateText(ctx, scene.subline, width * 0.76),
        centerX,
        subY + (1 - subReveal) * 14
      );
      ctx.restore();

      ctx.fillStyle = palette.border;
      drawRoundedRect(ctx, centerX - ruleW / 2, ruleY, ruleW, 4, 2);
      ctx.fill();
      const fillW = Math.max(10, ruleW * sweep);
      ctx.fillStyle = palette.accent;
      drawRoundedRect(ctx, centerX - ruleW / 2, ruleY, fillW, 4, 2);
      ctx.fill();
      if (sweep > 0.04) {
        ctx.beginPath();
        ctx.arc(centerX - ruleW / 2 + fillW, ruleY + 2, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = palette.accent;
        ctx.fill();
      }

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
      // Landscape 16:9 Editorial Split: Liquid Glass Typography Panel Left + Floating 3-Poster Fan Right
      const padX = 112;

      drawLiquidGlassSurface(
        ctx,
        padX - 18,
        96,
        224,
        84,
        22,
        isDark,
        backdropRef,
        isDark ? 0.56 : 0.54
      );
      const emblemSpring = reducedMotion ? 1 : easeOutBackSoft(clamp01(localTimeMs / 520));
      ctx.save();
      ctx.translate(padX + 26, 138);
      ctx.scale(emblemSpring, emblemSpring);
      drawReplayEmblem(ctx, -26, -26, 52, palette.accent);
      ctx.restore();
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

      const cardX = padX - 36;
      const cardY = baseMidY - 114 + subtleLift * 0.45;
      const cardW = leftMaxW + 72;
      const cardH = ruleY + 68 - (baseMidY - 114);
      drawLiquidGlassSurface(
        ctx,
        cardX,
        cardY,
        cardW,
        cardH,
        34,
        isDark,
        backdropRef,
        isDark ? 0.58 : 0.56
      );

      ctx.save();
      ctx.globalAlpha = fgAlpha * kickerReveal;
      ctx.fillStyle = palette.accent;
      ctx.font = `600 28px ${FONT_STACK}`;
      ctx.fillText(scene.kicker, padX, baseMidY - 58 + (1 - kickerReveal) * 14);
      ctx.restore();

      ctx.fillStyle = palette.textPrimary;
      ctx.font = `700 ${headlineSize}px ${FONT_STACK}`;
      lines.forEach((line, idx) => {
        const lineProg = reducedMotion
          ? 1
          : clamp01((localTimeMs - 110 - idx * 95) / 620);
        drawClippedLineReveal(
          ctx,
          line,
          padX,
          baseMidY + 32 + idx * (headlineSize * 1.1),
          headlineSize,
          lineProg,
          'left',
          leftMaxW
        );
      });

      ctx.save();
      ctx.globalAlpha = fgAlpha * subReveal;
      ctx.fillStyle = palette.textSecondary;
      ctx.font = `500 29px ${FONT_STACK}`;
      ctx.fillText(
        truncateText(ctx, scene.subline, leftMaxW),
        padX,
        subY + (1 - subReveal) * 14
      );
      ctx.restore();

      // Animated Jan -> Dec timeline bar on left with glowing leading Apple Blue point
      ctx.fillStyle = palette.border;
      drawRoundedRect(ctx, padX, ruleY, ruleW, 4, 2);
      ctx.fill();
      const fillW = Math.max(10, ruleW * sweep);
      ctx.fillStyle = palette.accent;
      drawRoundedRect(ctx, padX, ruleY, fillW, 4, 2);
      ctx.fill();
      if (sweep > 0.04) {
        ctx.beginPath();
        ctx.arc(padX + fillW, ruleY + 2, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = palette.accent;
        ctx.fill();
      }

      ctx.font = `600 21px ${FONT_STACK}`;
      ctx.fillStyle = palette.textSecondary;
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
        globalTimeMs,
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
      drawClippedLineReveal(
        ctx,
        truncateText(ctx, scene.headline, width * 0.8),
        centerX,
        centerY + 28,
        92,
        reducedMotion ? 1 : clamp01((localTimeMs - 100) / 620),
        'center',
        width * 0.84
      );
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

  // ── 2. MILESTONE SCENE (Dynamic Genre-Adaptive Chronological Chapter) ──────
  else if (scene.kind === 'milestone' && sceneHighlight) {
    const coverImg = loadedMedia.coversByItemId.get(sceneHighlight.itemId) ?? null;
    const bannerImg = loadedMedia.bannersByItemId.get(sceneHighlight.itemId) ?? coverImg;
    const motionProfile = resolveSceneMotionProfile(
      sceneHighlight,
      scene.index,
      reducedMotion
    );
    const zoom = reducedMotion
      ? 1.04
      : motionProfile.zoomStart +
        (motionProfile.zoomEnd - motionProfile.zoomStart) * localProgress;
    const panX = reducedMotion
      ? 0
      : (localProgress - 0.5) * motionProfile.panXSpan;
    const panY = reducedMotion
      ? 0
      : (localProgress - 0.5) * motionProfile.panYSpan;
    const backdropRef: LiquidGlassBackdropRef = {
      img: bannerImg,
      canvasW: width,
      canvasH: height,
      zoom,
      panX,
      panY,
    };

    // Full-bleed living Ken Burns ambient banner (tailored zoom/pan per genre archetype)
    if (bannerImg && bgAlpha > 0.005) {
      ctx.save();
      ctx.globalAlpha = bgAlpha * (isDark ? 0.62 : 0.84);
      drawCoverImageCropped(ctx, bannerImg, 0, 0, width, height, zoom, panX, panY);
      ctx.restore();
    }

    // Directional editorial scrim (mirrors smoothly with left/right chapter staging)
    if (bgAlpha > 0.005) {
      ctx.save();
      ctx.globalAlpha = bgAlpha;
      const isRightPoster = !isVertical && motionProfile.layoutSide === 'right';
      const scrim = isVertical
        ? ctx.createLinearGradient(0, 0, 0, height)
        : isRightPoster
          ? ctx.createLinearGradient(width, 0, 0, 0)
          : ctx.createLinearGradient(0, 0, width, 0);
      if (isDark) {
        scrim.addColorStop(0, 'rgba(14, 14, 16, 0.84)');
        scrim.addColorStop(0.55, 'rgba(14, 14, 16, 0.64)');
        scrim.addColorStop(1, 'rgba(14, 14, 16, 0.46)');
      } else {
        scrim.addColorStop(0, 'rgba(245, 245, 247, 0.18)');
        scrim.addColorStop(0.55, 'rgba(245, 245, 247, 0.12)');
        scrim.addColorStop(1, 'rgba(245, 245, 247, 0.22)');
      }
      ctx.fillStyle = scrim;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
      drawAmbientStudioLight(ctx, width, height, isDark, globalTimeMs, bgAlpha * 0.85, reducedMotion);
      drawGenreAmbientMotif(
        ctx,
        motionProfile,
        width,
        height,
        isDark,
        palette.accent,
        localTimeMs,
        globalTimeMs,
        bgAlpha * 0.9,
        reducedMotion
      );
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
    const enterProg = reducedMotion
      ? 1
      : clamp01(localTimeMs / motionProfile.enterDurationMs);
    const enterEase =
      motionProfile.archetype === 'upbeat'
        ? easeOutBackSoft(enterProg)
        : motionProfile.archetype === 'noir'
          ? easeOutCubic(enterProg)
          : easeOutExpo(enterProg);
    const posterParallaxX = reducedMotion
      ? 0
      : (localProgress - 0.5) * (motionProfile.layoutSide === 'left' ? 12 : -12);
    const posterEnterX = reducedMotion ? 0 : (1 - enterEase) * motionProfile.enterOffsetX;
    const posterEnterY = reducedMotion ? 0 : (1 - enterEase) * motionProfile.enterOffsetY;
    const posterEnterTilt = reducedMotion ? 0 : (1 - enterEase) * motionProfile.enterTiltRad;
    const posterSpring = reducedMotion
      ? 1
      : motionProfile.archetype === 'noir'
        ? 0.97 + 0.03 * enterEase
        : 0.93 + 0.07 * easeOutBackSoft(enterProg);
    const posterFloat = computeAmbientFloat(
      globalTimeMs,
      scene.index * 1.35,
      motionProfile.floatAmplitude,
      reducedMotion
    );
    const posterInnerZoom = reducedMotion ? 1 : 1.04 - motionEase * 0.04;
    const posterRing = isDark ? 'rgba(255, 255, 255, 0.18)' : 'rgba(255, 255, 255, 0.78)';
    const posterGlint = reducedMotion ? -1 : clamp01((localTimeMs - 340) / 880);
    const kickerReveal = reducedMotion ? 1 : easeOutCubic(clamp01((localTimeMs - 40) / 420));
    const accentRuleW = Math.round(28 * (reducedMotion ? 1 : easeOutExpo(clamp01((localTimeMs - 60) / 480))));
    const sublineReveal = reducedMotion ? 1 : easeOutCubic(clamp01((localTimeMs - 310) / 480));

    if (isVertical) {
      // Vertical 9:16 composition: floating crisp poster above Liquid Glass editorial reading card
      const posterW = 472;
      const posterH = Math.round(posterW * 1.48);
      const posterX = Math.round((width - posterW) / 2 + posterParallaxX * 0.5 + posterEnterX * 0.4);
      const posterY = 204 + posterEnterY * 0.65 + posterFloat.dy;

      ctx.save();
      ctx.translate(posterX + posterW / 2, posterY + posterH / 2);
      ctx.rotate(posterEnterTilt + posterFloat.tiltRad * 0.7);
      ctx.scale(posterSpring, posterSpring);
      if (motionProfile.shutterReveal && enterProg < 0.99) {
        const clipH = posterH * easeOutExpo(enterProg);
        ctx.beginPath();
        ctx.rect(-posterW / 2 - 40, -clipH / 2, posterW + 80, clipH);
        ctx.clip();
      }
      drawPosterCard(
        ctx,
        coverImg,
        -posterW / 2,
        -posterH / 2,
        posterW,
        posterH,
        28,
        sceneHighlight.title,
        isDark,
        posterRing,
        posterInnerZoom,
        posterGlint > 0 && posterGlint < 1 ? posterGlint : -1
      );
      ctx.restore();

      const glassPadX = 36;
      const textX = padX + glassPadX;
      const textMaxW = width - padX * 2 - glassPadX * 2;
      const textTopY = 204 + posterH + 92;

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

      drawLiquidGlassSurface(
        ctx,
        padX,
        textTopY - 56 + subtleLift * 0.45,
        width - padX * 2,
        contentBottomY - (textTopY - 56) + 28,
        30,
        isDark,
        backdropRef,
        isDark ? 0.62 : 0.56
      );

      // Animated Apple Blue accent rule + kicker
      ctx.save();
      ctx.globalAlpha = fgAlpha * kickerReveal;
      if (accentRuleW > 2) {
        drawRoundedRect(ctx, textX, textTopY - 12 + (1 - kickerReveal) * 10, accentRuleW, 4, 2);
        ctx.fillStyle = palette.accent;
        ctx.fill();
      }
      ctx.fillStyle = palette.accent;
      ctx.font = `600 30px ${FONT_STACK}`;
      ctx.fillText(scene.kicker, textX + accentRuleW + 12, textTopY + (1 - kickerReveal) * 10);
      ctx.restore();

      // Masked line-by-line title reveal
      ctx.fillStyle = palette.textPrimary;
      ctx.font = `700 ${titleFont}px ${FONT_STACK}`;
      titleLines.forEach((line, idx) => {
        const lineProg = reducedMotion
          ? 1
          : clamp01((localTimeMs - 100 - idx * 85) / 580);
        drawClippedLineReveal(
          ctx,
          line,
          textX,
          textTopY + 70 + idx * (titleFont * 1.12),
          titleFont,
          lineProg,
          'left',
          textMaxW
        );
      });

      let cursorY = textTopY + 70 + titleLines.length * (titleFont * 1.12) + 22;

      if (hasRating && typeof sceneHighlight.rating === 'number') {
        drawRatingRow(
          ctx,
          sceneHighlight.rating,
          textX,
          cursorY + 8,
          palette,
          isDark,
          12,
          localTimeMs,
          reducedMotion
        );
        cursorY += 46;
      }

      const editorialSubline = buildMilestoneEditorialSubline(
        sceneHighlight,
        locale,
        scene.subline
      );
      ctx.save();
      ctx.globalAlpha = fgAlpha * sublineReveal;
      ctx.fillStyle = palette.textSecondary;
      ctx.font = `500 29px ${FONT_STACK}`;
      ctx.fillText(
        truncateText(ctx, editorialSubline, textMaxW),
        textX,
        cursorY + 6 + (1 - sublineReveal) * 12
      );
      ctx.restore();
      cursorY += 36;

      drawSpecChips(ctx, specChips, textX, cursorY, textMaxW, palette, localTimeMs, reducedMotion);
    } else {
      // Landscape 16:9 composition: dynamically alternates poster-left / poster-right across chapters!
      const posterW = 400;
      const posterH = Math.round(posterW * 1.48);
      const isRightPoster = motionProfile.layoutSide === 'right';
      const panelW = width - padX * 2 - posterW - 64;
      const panelX = isRightPoster ? padX : padX + posterW + 64;
      const basePosterX = isRightPoster ? padX + panelW + 64 : padX;
      const posterX = basePosterX + posterParallaxX + posterEnterX;
      const posterY = Math.round((height - posterH) / 2) + 12 + posterEnterY + posterFloat.dy;

      ctx.save();
      ctx.translate(posterX + posterW / 2, posterY + posterH / 2);
      ctx.rotate(posterEnterTilt + posterFloat.tiltRad * 0.7);
      ctx.scale(posterSpring, posterSpring);
      if (motionProfile.shutterReveal && enterProg < 0.99) {
        const clipH = posterH * easeOutExpo(enterProg);
        ctx.beginPath();
        ctx.rect(-posterW / 2 - 40, -clipH / 2, posterW + 80, clipH);
        ctx.clip();
      }
      drawPosterCard(
        ctx,
        coverImg,
        -posterW / 2,
        -posterH / 2,
        posterW,
        posterH,
        24,
        sceneHighlight.title,
        isDark,
        posterRing,
        posterInnerZoom,
        posterGlint > 0 && posterGlint < 1 ? posterGlint : -1
      );
      ctx.restore();

      const glassPadX = 44;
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
      const panelSlideX = reducedMotion
        ? 0
        : (1 - enterEase) * (isRightPoster ? -18 : 18);

      drawLiquidGlassSurface(
        ctx,
        panelX + panelSlideX,
        blockTopY - 40 + subtleLift * 0.45,
        panelW,
        blockHeight + 80,
        32,
        isDark,
        backdropRef,
        isDark ? 0.60 : 0.56
      );

      const panelTextX = textX + panelSlideX;

      // Animated Apple Blue accent rule + kicker
      ctx.save();
      ctx.globalAlpha = fgAlpha * kickerReveal;
      if (accentRuleW > 2) {
        drawRoundedRect(
          ctx,
          panelTextX,
          blockTopY + 14 + (1 - kickerReveal) * 10,
          accentRuleW,
          4,
          2
        );
        ctx.fillStyle = palette.accent;
        ctx.fill();
      }
      ctx.fillStyle = palette.accent;
      ctx.font = `600 28px ${FONT_STACK}`;
      ctx.fillText(
        scene.kicker,
        panelTextX + accentRuleW + 12,
        blockTopY + 26 + (1 - kickerReveal) * 10
      );
      ctx.restore();

      // Masked line-by-line title reveal
      ctx.fillStyle = palette.textPrimary;
      ctx.font = `700 ${titleFont}px ${FONT_STACK}`;
      titleLines.forEach((line, idx) => {
        const lineProg = reducedMotion
          ? 1
          : clamp01((localTimeMs - 100 - idx * 85) / 580);
        drawClippedLineReveal(
          ctx,
          line,
          panelTextX,
          blockTopY + 96 + idx * (titleFont * 1.1),
          titleFont,
          lineProg,
          'left',
          textMaxW
        );
      });

      let cursorY = blockTopY + 96 + titleLines.length * (titleFont * 1.1) + 18;

      if (hasRating && typeof sceneHighlight.rating === 'number') {
        drawRatingRow(
          ctx,
          sceneHighlight.rating,
          panelTextX,
          cursorY + 10,
          palette,
          isDark,
          11,
          localTimeMs,
          reducedMotion
        );
        cursorY += 46;
      }

      const editorialSubline = buildMilestoneEditorialSubline(
        sceneHighlight,
        locale,
        scene.subline
      );
      ctx.save();
      ctx.globalAlpha = fgAlpha * sublineReveal;
      ctx.fillStyle = palette.textSecondary;
      ctx.font = `500 27px ${FONT_STACK}`;
      ctx.fillText(
        truncateText(ctx, editorialSubline, textMaxW),
        panelTextX,
        cursorY + 4 + (1 - sublineReveal) * 12
      );
      ctx.restore();
      cursorY += 34;

      drawSpecChips(ctx, specChips, panelTextX, cursorY, textMaxW, palette, localTimeMs, reducedMotion);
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

  // ── 2B. SEASONAL ERAS SCENE (YouTube Recap–Inspired Quarterly Chapters) ────
  else if (scene.kind === 'eras') {
    const activeEras = timeline.seasonalEras.filter((era) => era.featured !== null);
    const leadEra = activeEras[0]?.featured ?? sceneHighlight;
    const eraBackdrop =
      (leadEra &&
        (loadedMedia.bannersByItemId.get(leadEra.itemId) ||
          loadedMedia.coversByItemId.get(leadEra.itemId))) ||
      backdropImg;

    const zoom = reducedMotion ? 1.06 : 1.04 + localProgress * 0.06;
    const panX = reducedMotion ? 0 : (localProgress - 0.5) * -20;
    const backdropRef: LiquidGlassBackdropRef = {
      img: eraBackdrop,
      canvasW: width,
      canvasH: height,
      zoom,
      panX,
    };

    if (eraBackdrop && bgAlpha > 0.005) {
      ctx.save();
      ctx.globalAlpha = bgAlpha * (isDark ? 0.34 : 0.58);
      drawCoverImageCropped(ctx, eraBackdrop, 0, 0, width, height, zoom, panX, 0);
      ctx.restore();
    }

    if (bgAlpha > 0.005) {
      ctx.save();
      ctx.globalAlpha = bgAlpha;
      const veil = ctx.createLinearGradient(0, 0, 0, height);
      if (isDark) {
        veil.addColorStop(0, 'rgba(14, 14, 16, 0.84)');
        veil.addColorStop(1, 'rgba(14, 14, 16, 0.70)');
      } else {
        veil.addColorStop(0, 'rgba(245, 245, 247, 0.44)');
        veil.addColorStop(1, 'rgba(245, 245, 247, 0.26)');
      }
      ctx.fillStyle = veil;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
      drawAmbientStudioLight(ctx, width, height, isDark, globalTimeMs, bgAlpha * 0.75, reducedMotion);
    }

    if (fgAlpha <= 0.005) {
      ctx.restore();
      return;
    }

    ctx.globalAlpha = fgAlpha;

    const padX = isVertical ? 68 : 112;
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

    const headerY = isVertical ? 256 : 226;
    ctx.fillStyle = palette.accent;
    ctx.font = `600 ${isVertical ? 28 : 26}px ${FONT_STACK}`;
    ctx.fillText(scene.kicker, padX, headerY + subtleLift * 0.4);

    ctx.fillStyle = palette.textPrimary;
    const hSize = isVertical ? 60 : 66;
    ctx.font = `700 ${hSize}px ${FONT_STACK}`;
    const hLines = wrapTextLines(ctx, scene.headline, width - padX * 2, 2);
    hLines.forEach((line, idx) => {
      const lineProg = reducedMotion
        ? 1
        : clamp01((localTimeMs - 70 - idx * 80) / 560);
      drawClippedLineReveal(
        ctx,
        line,
        padX,
        headerY + 64 + idx * (hSize * 1.12),
        hSize,
        lineProg,
        'left',
        width - padX * 2
      );
    });

    const cardsTopY = headerY + 64 + hLines.length * (hSize * 1.12) + (isVertical ? 42 : 34);
    const itemsWord = (n: number) =>
      locale === 'en'
        ? `${n} ${n === 1 ? 'title' : 'titles'}`
        : locale === 'ja'
          ? `${n}作品`
          : `${n} ${n === 1 ? 'título' : 'títulos'}`;

    const displayEras = activeEras.slice(0, 4);

    if (isVertical) {
      const cols = 2;
      const gap = 28;
      const cardW = Math.floor((width - padX * 2 - gap) / cols);
      const cardH = Math.min(620, Math.floor((height - cardsTopY - 170 - gap) / 2));

      displayEras.forEach((era, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const rawStagger = reducedMotion ? 1 : clamp01((localTimeMs - 100 - idx * 105) / 680);
        const stagger = reducedMotion ? 1 : easeOutExpo(rawStagger);
        const cardScale = reducedMotion ? 1 : 0.94 + 0.06 * easeOutBackSoft(rawStagger);
        const cx = padX + col * (cardW + gap);
        const cy = cardsTopY + row * (cardH + gap) + (1 - stagger) * 26;

        ctx.save();
        ctx.globalAlpha = fgAlpha * stagger;
        ctx.translate(cx + cardW / 2, cy + cardH / 2);
        ctx.scale(cardScale, cardScale);
        ctx.translate(-(cx + cardW / 2), -(cy + cardH / 2));

        drawLiquidGlassSurface(
          ctx,
          cx,
          cy,
          cardW,
          cardH,
          28,
          isDark,
          backdropRef,
          isDark ? 0.64 : 0.62
        );

        const inner = 22;
        ctx.fillStyle = palette.accent;
        ctx.font = `600 20px ${FONT_STACK}`;
        ctx.fillText(era.monthRange, cx + inner, cy + 36);

        ctx.fillStyle = palette.textTertiary;
        ctx.font = `500 18px ${FONT_STACK}`;
        ctx.textAlign = 'right';
        ctx.fillText(itemsWord(era.itemCount), cx + cardW - inner, cy + 36);
        ctx.textAlign = 'left';

        const posterAvailH = cardH - 156;
        const posterW = Math.min(cardW - inner * 2, Math.round(posterAvailH / 1.44));
        const posterH = Math.round(posterW * 1.44);
        const posterX = cx + Math.round((cardW - posterW) / 2);
        const posterFloat = computeAmbientFloat(globalTimeMs, idx * 1.4, 2.5, reducedMotion);
        const posterY = cy + 56 + posterFloat.dy;
        const glint =
          idx === 0 && !reducedMotion
            ? clamp01((localTimeMs - 480) / 860)
            : -1;

        if (era.featured) {
          drawPosterCard(
            ctx,
            loadedMedia.coversByItemId.get(era.featured.itemId) ?? null,
            posterX,
            posterY,
            posterW,
            posterH,
            16,
            era.featured.title,
            isDark,
            palette.border,
            1,
            glint > 0 && glint < 1 ? glint : -1
          );
          ctx.fillStyle = palette.textPrimary;
          ctx.font = `600 22px ${FONT_STACK}`;
          ctx.fillText(
            truncateText(ctx, era.featured.title, cardW - inner * 2),
            cx + inner,
            cy + 56 + posterH + 34
          );
          ctx.fillStyle = palette.textSecondary;
          ctx.font = `500 19px ${FONT_STACK}`;
          ctx.fillText(
            truncateText(ctx, era.dominantGenre ?? era.label, cardW - inner * 2),
            cx + inner,
            cy + 56 + posterH + 62
          );
        }
        ctx.restore();
      });
    } else {
      const count = Math.max(1, displayEras.length);
      const gap = 28;
      const totalAvailW = width - padX * 2;
      const cardW = Math.min(404, Math.floor((totalAvailW - gap * (count - 1)) / count));
      const cardH = Math.min(590, height - cardsTopY - 128);
      const rowTotalW = count * cardW + (count - 1) * gap;
      const startX = Math.round((width - rowTotalW) / 2);

      // Subtle animated seasonal progression line sweeping above the cards
      if (count > 1) {
        const lineY = cardsTopY - 16;
        const lineSweep = reducedMotion ? 1 : easeInOutCubic(clamp01((localTimeMs - 140) / 900));
        ctx.fillStyle = palette.border;
        drawRoundedRect(ctx, startX, lineY, rowTotalW, 3, 1.5);
        ctx.fill();
        ctx.fillStyle = palette.accent;
        drawRoundedRect(ctx, startX, lineY, Math.max(8, rowTotalW * lineSweep), 3, 1.5);
        ctx.fill();
      }

      displayEras.forEach((era, idx) => {
        const rawStagger = reducedMotion ? 1 : clamp01((localTimeMs - 100 - idx * 105) / 680);
        const stagger = reducedMotion ? 1 : easeOutExpo(rawStagger);
        const cardScale = reducedMotion ? 1 : 0.94 + 0.06 * easeOutBackSoft(rawStagger);
        const cx = startX + idx * (cardW + gap);
        const cy = cardsTopY + (1 - stagger) * 28;

        ctx.save();
        ctx.globalAlpha = fgAlpha * stagger;
        ctx.translate(cx + cardW / 2, cy + cardH / 2);
        ctx.scale(cardScale, cardScale);
        ctx.translate(-(cx + cardW / 2), -(cy + cardH / 2));

        drawLiquidGlassSurface(
          ctx,
          cx,
          cy,
          cardW,
          cardH,
          28,
          isDark,
          backdropRef,
          isDark ? 0.64 : 0.62
        );

        const inner = 26;
        ctx.fillStyle = palette.accent;
        ctx.font = `600 21px ${FONT_STACK}`;
        ctx.fillText(era.monthRange, cx + inner, cy + 40);

        ctx.fillStyle = palette.textTertiary;
        ctx.font = `500 19px ${FONT_STACK}`;
        ctx.textAlign = 'right';
        ctx.fillText(itemsWord(era.itemCount), cx + cardW - inner, cy + 40);
        ctx.textAlign = 'left';

        const posterAvailH = cardH - 168;
        const posterW = Math.min(cardW - inner * 2, Math.round(posterAvailH / 1.44));
        const posterH = Math.round(posterW * 1.44);
        const posterX = cx + Math.round((cardW - posterW) / 2);
        const posterFloat = computeAmbientFloat(globalTimeMs, idx * 1.35, 3, reducedMotion);
        const posterY = cy + 62 + posterFloat.dy;
        const glint =
          idx === 0 && !reducedMotion
            ? clamp01((localTimeMs - 480) / 860)
            : -1;

        if (era.featured) {
          drawPosterCard(
            ctx,
            loadedMedia.coversByItemId.get(era.featured.itemId) ?? null,
            posterX,
            posterY,
            posterW,
            posterH,
            18,
            era.featured.title,
            isDark,
            palette.border,
            1,
            glint > 0 && glint < 1 ? glint : -1
          );
          ctx.fillStyle = palette.textPrimary;
          ctx.font = `600 23px ${FONT_STACK}`;
          ctx.fillText(
            truncateText(ctx, era.featured.title, cardW - inner * 2),
            cx + inner,
            cy + 62 + posterH + 38
          );
          ctx.fillStyle = palette.textSecondary;
          ctx.font = `500 19px ${FONT_STACK}`;
          ctx.fillText(
            truncateText(ctx, era.dominantGenre ?? era.label, cardW - inner * 2),
            cx + inner,
            cy + 62 + posterH + 66
          );
        }
        ctx.restore();
      });
    }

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

  // ── 2C. TOP 5 RANKED LIST SCENE (YouTube Music Recap Countdown Keepsake) ───
  else if (scene.kind === 'top_list') {
    const ranked = timeline.topRanked.slice(0, 5);
    const leader = ranked[0]?.highlight ?? sceneHighlight;
    const topBackdrop =
      (leader &&
        (loadedMedia.bannersByItemId.get(leader.itemId) ||
          loadedMedia.coversByItemId.get(leader.itemId))) ||
      backdropImg;

    const zoom = reducedMotion ? 1.05 : 1.03 + localProgress * 0.065;
    const panX = reducedMotion ? 0 : (localProgress - 0.5) * -22;
    const backdropRef: LiquidGlassBackdropRef = {
      img: topBackdrop,
      canvasW: width,
      canvasH: height,
      zoom,
      panX,
    };

    if (topBackdrop && bgAlpha > 0.005) {
      ctx.save();
      ctx.globalAlpha = bgAlpha * (isDark ? 0.36 : 0.60);
      drawCoverImageCropped(ctx, topBackdrop, 0, 0, width, height, zoom, panX, 0);
      ctx.restore();
    }

    if (bgAlpha > 0.005) {
      ctx.save();
      ctx.globalAlpha = bgAlpha;
      const veil = ctx.createLinearGradient(0, 0, width, 0);
      if (isDark) {
        veil.addColorStop(0, 'rgba(14, 14, 16, 0.86)');
        veil.addColorStop(1, 'rgba(14, 14, 16, 0.68)');
      } else {
        veil.addColorStop(0, 'rgba(245, 245, 247, 0.42)');
        veil.addColorStop(1, 'rgba(245, 245, 247, 0.24)');
      }
      ctx.fillStyle = veil;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
      drawAmbientStudioLight(ctx, width, height, isDark, globalTimeMs, bgAlpha * 0.8, reducedMotion);
    }

    if (fgAlpha <= 0.005) {
      ctx.restore();
      return;
    }

    ctx.globalAlpha = fgAlpha;

    const padX = isVertical ? 68 : 112;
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

    const headerY = isVertical ? 256 : 224;
    ctx.fillStyle = palette.accent;
    ctx.font = `600 ${isVertical ? 28 : 26}px ${FONT_STACK}`;
    ctx.fillText(scene.kicker, padX, headerY + subtleLift * 0.4);

    ctx.fillStyle = palette.textPrimary;
    const hSize = isVertical ? 64 : 68;
    ctx.font = `700 ${hSize}px ${FONT_STACK}`;
    drawClippedLineReveal(
      ctx,
      truncateText(ctx, scene.headline, width - padX * 2),
      padX,
      headerY + 68,
      hSize,
      reducedMotion ? 1 : clamp01((localTimeMs - 60) / 560),
      'left',
      width - padX * 2
    );

    const contentTop = headerY + 110;
    const heroRaw = reducedMotion ? 1 : clamp01((localTimeMs - 260) / 680);
    const heroEnter = reducedMotion ? 1 : easeOutExpo(heroRaw);
    const heroSpring = reducedMotion ? 1 : 0.94 + 0.06 * easeOutBackSoft(heroRaw);
    const heroFloat = computeAmbientFloat(globalTimeMs, 0.5, 4, reducedMotion);
    const heroGlint = reducedMotion ? -1 : clamp01((localTimeMs - 640) / 860);

    if (isVertical) {
      // Vertical 9:16: #1 Hero Row + #2..#5 Countdown Sheet
      const first = ranked[0];
      let listTopY = contentTop;
      if (first) {
        const heroCardH = 336;
        ctx.save();
        ctx.globalAlpha = fgAlpha * heroEnter;
        ctx.translate(padX + (width - padX * 2) / 2, contentTop + heroCardH / 2 + (1 - heroEnter) * 18);
        ctx.scale(heroSpring, heroSpring);
        ctx.translate(-(padX + (width - padX * 2) / 2), -(contentTop + heroCardH / 2));

        drawLiquidGlassSurface(
          ctx,
          padX,
          contentTop,
          width - padX * 2,
          heroCardH,
          30,
          isDark,
          backdropRef,
          isDark ? 0.64 : 0.64
        );

        const pH = heroCardH - 56;
        const pW = Math.round(pH / 1.46);
        drawPosterCard(
          ctx,
          loadedMedia.coversByItemId.get(first.highlight.itemId) ?? null,
          padX + 28,
          contentTop + 28 + heroFloat.dy * 0.5,
          pW,
          pH,
          18,
          first.highlight.title,
          isDark,
          palette.border,
          1,
          heroGlint > 0 && heroGlint < 1 ? heroGlint : -1
        );

        const infoX = padX + 28 + pW + 30;
        const infoW = width - padX * 2 - (28 + pW + 30 + 28);
        drawRoundedRect(ctx, infoX, contentTop + 44, 52, 42, 12);
        ctx.fillStyle = palette.accent;
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.font = `700 24px ${FONT_STACK}`;
        ctx.textAlign = 'center';
        ctx.fillText('#1', infoX + 26, contentTop + 73);
        ctx.textAlign = 'left';

        ctx.fillStyle = palette.textPrimary;
        ctx.font = `700 38px ${FONT_STACK}`;
        const tLines = wrapTextLines(ctx, first.highlight.title, infoW, 2);
        tLines.forEach((line, idx) => {
          ctx.fillText(line, infoX, contentTop + 132 + idx * 44);
        });

        ctx.fillStyle = palette.textSecondary;
        ctx.font = `500 24px ${FONT_STACK}`;
        ctx.fillText(
          truncateText(ctx, first.metricLabel, infoW),
          infoX,
          contentTop + 132 + tLines.length * 44 + 14
        );
        ctx.restore();

        listTopY = contentTop + heroCardH + 28;
      }

      const rest = ranked.slice(1);
      if (rest.length > 0) {
        const rowH = 196;
        const sheetH = rest.length * rowH + 24;
        drawLiquidGlassSurface(
          ctx,
          padX,
          listTopY,
          width - padX * 2,
          sheetH,
          30,
          isDark,
          backdropRef,
          isDark ? 0.62 : 0.62
        );

        rest.forEach((entry, idx) => {
          // Countdown cadence: #05 enters first, then #04, #03, #02
          const reverseOrder = rest.length - 1 - idx;
          const stagger = reducedMotion
            ? 1
            : easeOutExpo(clamp01((localTimeMs - 70 - reverseOrder * 85) / 520));
          const slideX = reducedMotion ? 0 : (1 - stagger) * 28;
          const ry = listTopY + 12 + idx * rowH;
          ctx.save();
          ctx.globalAlpha = fgAlpha * stagger;

          if (idx > 0) {
            ctx.fillStyle = palette.border;
            ctx.fillRect(padX + 28, ry, width - padX * 2 - 56, 1.5);
          }

          ctx.fillStyle = palette.accent;
          ctx.font = `700 34px ${FONT_STACK}`;
          ctx.fillText(`0${entry.rank}`, padX + 32 + slideX, ry + rowH / 2 + 12);

          const thumbH = 148;
          const thumbW = Math.round(thumbH / 1.46);
          const thumbX = padX + 102 + slideX;
          const thumbY = ry + Math.round((rowH - thumbH) / 2);
          drawPosterCard(
            ctx,
            loadedMedia.coversByItemId.get(entry.highlight.itemId) ?? null,
            thumbX,
            thumbY,
            thumbW,
            thumbH,
            14,
            entry.highlight.title,
            isDark,
            palette.border
          );

          const tx = thumbX + thumbW + 26;
          const tw = Math.max(80, width - padX - 28 - tx);
          ctx.fillStyle = palette.textPrimary;
          ctx.font = `600 30px ${FONT_STACK}`;
          ctx.fillText(truncateText(ctx, entry.highlight.title, tw), tx, ry + rowH / 2 - 6);

          ctx.fillStyle = palette.textSecondary;
          ctx.font = `500 23px ${FONT_STACK}`;
          ctx.fillText(truncateText(ctx, entry.metricLabel, tw), tx, ry + rowH / 2 + 30);
          ctx.restore();
        });
      }
    } else {
      // Landscape 16:9: Left #1 Hero Spotlight + Right #2..#5 Countdown Tracklist
      const first = ranked[0];
      const leftW = 460;
      const rightX = padX + leftW + 56;
      const rightW = width - rightX - padX;
      const availH = height - contentTop - 122;

      if (first) {
        const posterH = Math.min(462, availH - 122);
        const posterW = Math.round(posterH / 1.46);
        const posterX = padX;
        const posterY = contentTop + 4 + (1 - heroEnter) * 20 + heroFloat.dy;

        ctx.save();
        ctx.globalAlpha = fgAlpha * heroEnter;
        ctx.translate(posterX + posterW / 2, posterY + posterH / 2);
        ctx.rotate(heroFloat.tiltRad * 0.6);
        ctx.scale(heroSpring, heroSpring);
        drawPosterCard(
          ctx,
          loadedMedia.coversByItemId.get(first.highlight.itemId) ?? null,
          -posterW / 2,
          -posterH / 2,
          posterW,
          posterH,
          22,
          first.highlight.title,
          isDark,
          isDark ? 'rgba(255, 255, 255, 0.22)' : 'rgba(255, 255, 255, 0.78)',
          1,
          heroGlint > 0 && heroGlint < 1 ? heroGlint : -1
        );

        // Crisp #1 corner badge inside transformed hero poster
        drawRoundedRect(ctx, -posterW / 2 + 16, -posterH / 2 + 16, 56, 44, 12);
        ctx.fillStyle = palette.accent;
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.font = `700 24px ${FONT_STACK}`;
        ctx.textAlign = 'center';
        ctx.fillText('#1', -posterW / 2 + 44, -posterH / 2 + 46);
        ctx.textAlign = 'left';
        ctx.restore();

        const captionY = contentTop + 4 + posterH + 40;
        ctx.save();
        ctx.globalAlpha = fgAlpha * heroEnter;
        drawLiquidGlassSurface(
          ctx,
          posterX - 10,
          captionY - 34,
          leftW + 10,
          108,
          22,
          isDark,
          backdropRef,
          isDark ? 0.62 : 0.58
        );
        ctx.fillStyle = palette.textPrimary;
        ctx.font = `700 32px ${FONT_STACK}`;
        ctx.fillText(truncateText(ctx, first.highlight.title, leftW - 22), posterX + 10, captionY + 2);

        ctx.fillStyle = palette.textSecondary;
        ctx.font = `500 22px ${FONT_STACK}`;
        ctx.fillText(truncateText(ctx, first.metricLabel, leftW - 22), posterX + 10, captionY + 38);
        ctx.restore();
      }

      const rest = ranked.slice(1);
      if (rest.length > 0) {
        const panelH = Math.min(580, availH);
        drawLiquidGlassSurface(
          ctx,
          rightX,
          contentTop,
          rightW,
          panelH,
          30,
          isDark,
          backdropRef,
          isDark ? 0.62 : 0.62
        );

        const rowH = Math.floor((panelH - 28) / rest.length);
        rest.forEach((entry, idx) => {
          // Countdown cadence: #05 glides in first, building up to #02 & #1
          const reverseOrder = rest.length - 1 - idx;
          const stagger = reducedMotion
            ? 1
            : easeOutExpo(clamp01((localTimeMs - 70 - reverseOrder * 85) / 520));
          const slideX = reducedMotion ? 0 : (1 - stagger) * 32;
          const ry = contentTop + 14 + idx * rowH;

          ctx.save();
          ctx.globalAlpha = fgAlpha * stagger;
          if (idx > 0) {
            ctx.fillStyle = palette.border;
            ctx.fillRect(rightX + 34, ry, rightW - 68, 1.5);
          }

          ctx.fillStyle = palette.accent;
          ctx.font = `700 32px ${FONT_STACK}`;
          ctx.fillText(`0${entry.rank}`, rightX + 36 + slideX, ry + rowH / 2 + 11);

          const thumbH = Math.min(104, rowH - 26);
          const thumbW = Math.round(thumbH / 1.46);
          const thumbX = rightX + 108 + slideX;
          const thumbY = ry + Math.round((rowH - thumbH) / 2);
          drawPosterCard(
            ctx,
            loadedMedia.coversByItemId.get(entry.highlight.itemId) ?? null,
            thumbX,
            thumbY,
            thumbW,
            thumbH,
            12,
            entry.highlight.title,
            isDark,
            palette.border
          );

          const tx = thumbX + thumbW + 26;
          const tw = Math.max(80, rightX + rightW - 36 - tx);
          ctx.fillStyle = palette.textPrimary;
          ctx.font = `600 27px ${FONT_STACK}`;
          ctx.fillText(truncateText(ctx, entry.highlight.title, tw), tx, ry + rowH / 2 - 4);

          ctx.fillStyle = palette.textSecondary;
          ctx.font = `500 21px ${FONT_STACK}`;
          ctx.fillText(truncateText(ctx, entry.metricLabel, tw), tx, ry + rowH / 2 + 28);
          ctx.restore();
        });
      }
    }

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

  // ── 2D. PERSONA SCENE (YouTube Recap–Inspired Viewing Identity & Genre DNA) ─
  else if (scene.kind === 'persona') {
    const persona = timeline.persona;
    const genreShares = timeline.genreShares.slice(0, 4);

    const zoom = reducedMotion ? 1.06 : 1.04 + localProgress * 0.06;
    const panX = reducedMotion ? 0 : (localProgress - 0.5) * -18;
    const backdropRef: LiquidGlassBackdropRef = {
      img: backdropImg,
      canvasW: width,
      canvasH: height,
      zoom,
      panX,
    };

    if (backdropImg && bgAlpha > 0.005) {
      ctx.save();
      ctx.globalAlpha = bgAlpha * (isDark ? 0.34 : 0.56);
      drawCoverImageCropped(ctx, backdropImg, 0, 0, width, height, zoom, panX, 0);
      ctx.restore();
    }

    if (bgAlpha > 0.005) {
      ctx.save();
      ctx.globalAlpha = bgAlpha;
      const veil = ctx.createLinearGradient(0, 0, 0, height);
      if (isDark) {
        veil.addColorStop(0, 'rgba(14, 14, 16, 0.84)');
        veil.addColorStop(1, 'rgba(14, 14, 16, 0.70)');
      } else {
        veil.addColorStop(0, 'rgba(245, 245, 247, 0.42)');
        veil.addColorStop(1, 'rgba(245, 245, 247, 0.24)');
      }
      ctx.fillStyle = veil;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
      drawAmbientStudioLight(ctx, width, height, isDark, globalTimeMs, bgAlpha * 0.8, reducedMotion);
    }

    if (fgAlpha <= 0.005) {
      ctx.restore();
      return;
    }

    ctx.globalAlpha = fgAlpha;

    const padX = isVertical ? 68 : 112;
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

    const cardX = padX;
    const cardY = isVertical ? 236 : 210;
    const cardW = width - padX * 2;
    const cardH = isVertical ? height - cardY - 178 : height - cardY - 126;

    drawLiquidGlassSurface(
      ctx,
      cardX,
      cardY,
      cardW,
      cardH,
      36,
      isDark,
      backdropRef,
      isDark ? 0.66 : 0.66
    );

    const innerPad = isVertical ? 56 : 76;
    const ix = cardX + innerPad;
    const iw = cardW - innerPad * 2;
    const emblemSize = isVertical ? 96 : 84;
    const emblemCx = ix + emblemSize / 2;
    const emblemCy = cardY + innerPad + emblemSize / 2;
    const emblemSpring = reducedMotion ? 1 : easeOutBackSoft(clamp01((localTimeMs - 40) / 560));

    // Calm concentric Apple Blue halo rings behind the persona insignia
    drawAmbientHaloRings(
      ctx,
      emblemCx,
      emblemCy,
      emblemSize * 0.56,
      isDark,
      globalTimeMs,
      reducedMotion
    );

    ctx.save();
    ctx.translate(emblemCx, emblemCy);
    ctx.scale(emblemSpring, emblemSpring);
    drawPersonaEmblem(
      ctx,
      persona.id,
      -emblemSize / 2,
      -emblemSize / 2,
      emblemSize,
      palette.accent
    );
    ctx.restore();

    const kickerY = isVertical ? cardY + innerPad + emblemSize + 52 : cardY + innerPad + 30;
    const titleX = isVertical ? ix : ix + emblemSize + 34;
    const titleMaxW = isVertical ? iw : iw - emblemSize - 34;

    ctx.fillStyle = palette.accent;
    ctx.font = `600 ${isVertical ? 28 : 26}px ${FONT_STACK}`;
    ctx.fillText(scene.kicker, titleX, kickerY + subtleLift * 0.35);

    const pTitleSize = isVertical ? 68 : 74;
    ctx.fillStyle = palette.textPrimary;
    ctx.font = `700 ${pTitleSize}px ${FONT_STACK}`;
    const pTitleLines = wrapTextLines(ctx, persona.title, titleMaxW, 2);
    pTitleLines.forEach((line, idx) => {
      const lineProg = reducedMotion
        ? 1
        : clamp01((localTimeMs - 90 - idx * 85) / 560);
      drawClippedLineReveal(
        ctx,
        line,
        titleX,
        kickerY + 72 + idx * (pTitleSize * 1.1),
        pTitleSize,
        lineProg,
        'left',
        titleMaxW
      );
    });

    const tagReveal = reducedMotion ? 1 : easeOutCubic(clamp01((localTimeMs - 220) / 520));
    const tagY =
      kickerY + 72 + pTitleLines.length * (pTitleSize * 1.1) + (isVertical ? 22 : 14);
    ctx.save();
    ctx.globalAlpha = fgAlpha * tagReveal;
    ctx.fillStyle = palette.textSecondary;
    ctx.font = `500 ${isVertical ? 30 : 27}px ${FONT_STACK}`;
    const tagLines = wrapTextLines(ctx, persona.tagline, iw, 3);
    tagLines.forEach((line, idx) => {
      ctx.fillText(line, ix, tagY + idx * (isVertical ? 42 : 38) + (1 - tagReveal) * 14);
    });
    ctx.restore();

    // Factual 3-column trait strip with staggered reveal
    const traitsY = tagY + tagLines.length * (isVertical ? 42 : 38) + (isVertical ? 58 : 44);
    const ruleReveal = reducedMotion ? 1 : easeOutExpo(clamp01((localTimeMs - 240) / 560));
    ctx.fillStyle = palette.border;
    ctx.fillRect(ix, traitsY, Math.round(iw * ruleReveal), 1.5);

    const traits = persona.traits.slice(0, 3);
    if (traits.length > 0) {
      if (isVertical) {
        const rowPitch = 148;
        traits.forEach((tr, idx) => {
          const trProg = reducedMotion
            ? 1
            : easeOutExpo(clamp01((localTimeMs - 280 - idx * 100) / 520));
          const rowY = traitsY + 62 + idx * rowPitch + (1 - trProg) * 18;
          ctx.save();
          ctx.globalAlpha = fgAlpha * trProg;
          if (idx > 0) {
            ctx.fillStyle = palette.border;
            ctx.fillRect(ix, traitsY + 62 + idx * rowPitch - 46, iw, 1.5);
          }
          ctx.fillStyle = palette.textSecondary;
          ctx.font = `600 26px ${FONT_STACK}`;
          ctx.fillText(tr.label, ix, rowY);
          ctx.fillStyle = idx === 0 ? palette.accent : palette.textPrimary;
          ctx.font = `700 46px ${FONT_STACK}`;
          ctx.fillText(truncateText(ctx, tr.value, iw), ix, rowY + 56);
          ctx.restore();
        });
      } else {
        const colW = iw / traits.length;
        traits.forEach((tr, idx) => {
          const trProg = reducedMotion
            ? 1
            : easeOutExpo(clamp01((localTimeMs - 280 - idx * 105) / 540));
          const sx = ix + idx * colW;
          const liftY = (1 - trProg) * 18;
          ctx.save();
          ctx.globalAlpha = fgAlpha * trProg;
          if (idx > 0) {
            ctx.fillStyle = palette.border;
            ctx.fillRect(sx - 20, traitsY + 28, 1.5, Math.round(92 * trProg));
          }
          ctx.fillStyle = palette.textSecondary;
          ctx.font = `500 22px ${FONT_STACK}`;
          ctx.fillText(tr.label, sx, traitsY + 54 + liftY);
          ctx.fillStyle = idx === 0 ? palette.accent : palette.textPrimary;
          ctx.font = `700 36px ${FONT_STACK}`;
          ctx.fillText(truncateText(ctx, tr.value, colW - 36), sx, traitsY + 104 + liftY);
          ctx.restore();
        });
      }
    }

    // Proportional Genre DNA bar (monochrome + Apple Blue tonal scale — zero rainbow/neon)
    if (genreShares.length > 0) {
      const dnaY = cardY + cardH - innerPad - (isVertical ? 156 : 112);
      ctx.fillStyle = palette.border;
      ctx.fillRect(ix, dnaY - 32, Math.round(iw * ruleReveal), 1.5);

      const dnaLabel =
        locale === 'en'
          ? 'Genre balance'
          : locale === 'ja'
            ? 'ジャンル構成'
            : 'DNA de gêneros';
      ctx.fillStyle = palette.textSecondary;
      ctx.font = `600 ${isVertical ? 26 : 22}px ${FONT_STACK}`;
      ctx.fillText(dnaLabel, ix, dnaY + 12);

      const barY = dnaY + 38;
      const barH = isVertical ? 22 : 18;
      const sumPct = genreShares.reduce((s, g) => s + g.percent, 0) || 100;
      const segColors = isDark
        ? ['#0A84FF', 'rgba(10, 132, 255, 0.56)', 'rgba(245, 245, 247, 0.36)', 'rgba(245, 245, 247, 0.18)']
        : ['#007AFF', 'rgba(0, 122, 255, 0.52)', 'rgba(29, 29, 31, 0.34)', 'rgba(29, 29, 31, 0.16)'];

      const barRaw = reducedMotion ? 1 : clamp01((localTimeMs - 220) / 660);
      const barReveal = reducedMotion ? 1 : easeOutExpo(barRaw);
      let bx = ix;
      const gapSeg = 6;
      const usableW = iw - gapSeg * Math.max(0, genreShares.length - 1);

      genreShares.forEach((g, idx) => {
        const sw = Math.max(14, Math.round((g.percent / sumPct) * usableW * barReveal));
        drawRoundedRect(ctx, bx, barY, sw, barH, barH / 2);
        ctx.fillStyle = segColors[idx] ?? segColors[3];
        ctx.fill();
        bx += sw + gapSeg;
      });

      // Clean unboxed legend below bar with animated count-up percentages
      const legendText = genreShares
        .map(
          (g) =>
            `${g.name} ${interpolateAnimatedCount(g.percent, barRaw, reducedMotion)}%`
        )
        .join('  ·  ');
      ctx.fillStyle = palette.textSecondary;
      ctx.font = `500 ${isVertical ? 25 : 21}px ${FONT_STACK}`;
      ctx.fillText(truncateText(ctx, legendText, iw), ix, barY + barH + 42);
    }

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

  // ── 3. RHYTHM SCENE (12-Month Activity Curve + KPI Panel) ──────────────────
  else if (scene.kind === 'rhythm') {
    const zoom = reducedMotion ? 1.06 : 1.04 + localProgress * 0.06;
    const panX = reducedMotion ? 0 : (localProgress - 0.5) * -18;
    const backdropRef: LiquidGlassBackdropRef = {
      img: backdropImg,
      canvasW: width,
      canvasH: height,
      zoom,
      panX,
    };

    if (backdropImg && bgAlpha > 0.005) {
      ctx.save();
      ctx.globalAlpha = bgAlpha * (isDark ? 0.30 : 0.52);
      drawCoverImageCropped(ctx, backdropImg, 0, 0, width, height, zoom, panX, 0);
      ctx.restore();
    }

    if (bgAlpha > 0.005) {
      ctx.save();
      ctx.globalAlpha = bgAlpha;
      const veil = ctx.createLinearGradient(0, 0, 0, height);
      if (isDark) {
        veil.addColorStop(0, 'rgba(14, 14, 16, 0.84)');
        veil.addColorStop(1, 'rgba(14, 14, 16, 0.72)');
      } else {
        veil.addColorStop(0, 'rgba(245, 245, 247, 0.56)');
        veil.addColorStop(0.42, 'rgba(245, 245, 247, 0.36)');
        veil.addColorStop(1, 'rgba(245, 245, 247, 0.28)');
      }
      ctx.fillStyle = veil;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
      drawAmbientStudioLight(ctx, width, height, isDark, globalTimeMs, bgAlpha * 0.75, reducedMotion);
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
    ctx.fillText(scene.kicker, padX, headerY + subtleLift * 0.45);

    ctx.fillStyle = palette.textPrimary;
    const hSize = isVertical ? 68 : 72;
    ctx.font = `700 ${hSize}px ${FONT_STACK}`;
    const hLines = wrapTextLines(ctx, scene.headline, width - padX * 2, 2);
    hLines.forEach((line, idx) => {
      const lineProg = reducedMotion
        ? 1
        : clamp01((localTimeMs - 70 - idx * 80) / 560);
      drawClippedLineReveal(
        ctx,
        line,
        padX,
        headerY + 70 + idx * (hSize * 1.12),
        hSize,
        lineProg,
        'left',
        width - padX * 2
      );
    });

    const subY = headerY + 70 + hLines.length * (hSize * 1.12) + 16;
    ctx.fillStyle = palette.textSecondary;
    ctx.font = `500 ${isVertical ? 28 : 26}px ${FONT_STACK}`;
    ctx.fillText(truncateText(ctx, scene.subline, width - padX * 2), padX, subY + subtleLift);

    // 12-Month Vertical Bar Chart inside Architectural Liquid Glass Panel (both Dark & Light)
    const chartX = padX;
    const chartW = width - padX * 2;
    const chartTop = isVertical ? subY + 88 : subY + 42;
    const bottomReserve = isVertical ? 196 : 134;
    const panelH = isVertical
      ? Math.min(780, height - bottomReserve - chartTop)
      : Math.max(360, Math.min(476, height - bottomReserve - chartTop));

    drawLiquidGlassSurface(
      ctx,
      chartX,
      chartTop,
      chartW,
      panelH,
      32,
      isDark,
      backdropRef,
      isDark ? 0.64 : 0.62
    );

    const innerPad = isVertical ? 44 : 60;

    // Top Panel Summary KPI Strip (3 crisp stats separated by hairlines with numeric count-ups)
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

    const kpiCountProgress = reducedMotion ? 1 : clamp01((localTimeMs - 140) / 760);
    const animCompleted = interpolateAnimatedCount(
      timeline.recap.completedCount,
      kpiCountProgress,
      reducedMotion
    );
    const animStreak = interpolateAnimatedCount(
      timeline.recap.longestStreakDays,
      kpiCountProgress,
      reducedMotion
    );

    const panelStats = [
      { label: kpiCopy.peak, value: peakMonthClean },
      { label: kpiCopy.completed, value: animCompleted.toLocaleString(locale) },
      {
        label: kpiCopy.streak,
        value:
          timeline.recap.longestStreakDays > 0
            ? `${animStreak}${kpiCopy.days}`
            : timeline.recap.averageRating
              ? `${timeline.recap.averageRating}★`
              : '—',
      },
    ];

    const kpiStripH = isVertical ? 96 : 84;
    const colW = (chartW - innerPad * 2) / 3;
    panelStats.forEach((stat, idx) => {
      const statReveal = reducedMotion
        ? 1
        : easeOutExpo(clamp01((localTimeMs - 100 - idx * 80) / 520));
      const sx = chartX + innerPad + idx * colW;
      ctx.save();
      ctx.globalAlpha = fgAlpha * statReveal;
      ctx.fillStyle = palette.textTertiary;
      ctx.font = `500 ${isVertical ? 20 : 18}px ${FONT_STACK}`;
      ctx.fillText(stat.label, sx, chartTop + 38 + (1 - statReveal) * 10);

      ctx.fillStyle = idx === 0 ? palette.accent : palette.textPrimary;
      ctx.font = `700 ${isVertical ? 32 : 28}px ${FONT_STACK}`;
      ctx.fillText(
        truncateText(ctx, stat.value, colW - 24),
        sx,
        chartTop + (isVertical ? 76 : 70) + (1 - statReveal) * 10
      );
      ctx.restore();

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
      const delayMs = reducedMotion ? 0 : 120 + idx * 48;
      const barRaw = reducedMotion ? 1 : clamp01((localTimeMs - delayMs) / 720);
      const isPeak = bucket.score > 0 && idx === peakIdx;
      const barGrowth = reducedMotion
        ? 1
        : isPeak
          ? Math.min(1.03, easeOutBackSoft(barRaw))
          : easeOutExpo(barRaw);
      const targetRatio =
        bucket.score > 0 ? Math.max(0.14, bucket.score / maxScore) : 0.06;
      const bh = Math.max(12, Math.round(barsH * targetRatio * barGrowth));
      const bx = barsX + idx * slotW + (slotW - barW) / 2;
      const by = barsTop + (barsH - bh);

      ctx.save();
      drawRoundedRect(ctx, bx, by, barW, bh, barW / 2);
      ctx.fillStyle =
        bucket.score > 0
          ? isPeak
            ? palette.accent
            : palette.accentSoft
          : palette.barIdle;
      ctx.fill();
      if (isPeak && bh > 28) {
        // Delicate specular highlight near top of peak bar
        ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
        drawRoundedRect(ctx, bx + 4, by + 4, barW - 8, Math.min(16, bh * 0.22), (barW - 8) / 2);
        ctx.fill();
      }
      ctx.restore();

      // Floating animated count-up callout above tallest peak bar
      if (isPeak && barRaw > 0.35) {
        const targetPeakNum = bucket.completions > 0 ? bucket.completions : Math.round(bucket.score);
        const animPeakNum = interpolateAnimatedCount(
          targetPeakNum,
          clamp01((barRaw - 0.25) / 0.75),
          reducedMotion
        );
        ctx.save();
        ctx.globalAlpha = fgAlpha * clamp01((barRaw - 0.35) / 0.45);
        ctx.fillStyle = palette.accent;
        ctx.font = `700 ${isVertical ? 22 : 20}px ${FONT_STACK}`;
        ctx.textAlign = 'center';
        ctx.fillText(String(animPeakNum), bx + barW / 2, by - 12);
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
    const zoom = reducedMotion ? 1.05 : 1.03 + localProgress * 0.06;
    const panX = reducedMotion ? 0 : (localProgress - 0.5) * -18;
    const backdropRef: LiquidGlassBackdropRef = {
      img: backdropImg,
      canvasW: width,
      canvasH: height,
      zoom,
      panX,
    };

    if (backdropImg && bgAlpha > 0.005) {
      ctx.save();
      ctx.globalAlpha = bgAlpha * (isDark ? 0.36 : 0.48);
      drawCoverImageCropped(ctx, backdropImg, 0, 0, width, height, zoom, panX, 0);
      ctx.restore();
      drawAmbientStudioLight(ctx, width, height, isDark, globalTimeMs, bgAlpha * 0.75, reducedMotion);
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

    // Single-plane Liquid Glass closing poster sheet (both Dark & Light)
    drawLiquidGlassSurface(
      ctx,
      sheetM,
      sheetM,
      sheetW,
      sheetH,
      44,
      isDark,
      backdropRef,
      isDark ? 0.68 : 0.68
    );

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
    const heroCountProg = reducedMotion ? 1 : clamp01((localTimeMs - 80) / 860);
    const preferAnimeEpisodes =
      timeline.mediaScope === 'anime' &&
      recap.episodesWatched > 0 &&
      recap.totalHours < 10;

    const heroValue = preferAnimeEpisodes
      ? `${interpolateAnimatedCount(recap.episodesWatched, heroCountProg, reducedMotion).toLocaleString(locale)} ep`
      : recap.totalHours > 0
        ? `${interpolateAnimatedCount(recap.totalHours, heroCountProg, reducedMotion).toLocaleString(locale)} h`
        : recap.episodesWatched > 0
          ? `${interpolateAnimatedCount(recap.episodesWatched, heroCountProg, reducedMotion).toLocaleString(locale)} ep`
          : interpolateAnimatedCount(recap.totalTitles, heroCountProg, reducedMotion).toLocaleString(locale);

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
      {
        label: labels.completed,
        value: interpolateAnimatedCount(
          recap.completedCount,
          clamp01((localTimeMs - 140) / 760),
          reducedMotion
        ).toLocaleString(locale),
      },
      {
        label: labels.episodes,
        value: interpolateAnimatedCount(
          recap.episodesWatched,
          clamp01((localTimeMs - 200) / 760),
          reducedMotion
        ).toLocaleString(locale),
      },
      {
        label: labels.activeDays,
        value: interpolateAnimatedCount(
          recap.activeDaysCount,
          clamp01((localTimeMs - 260) / 760),
          reducedMotion
        ).toLocaleString(locale),
      },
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
      const heroFont = useTwoRows ? 102 : 122;
      ctx.font = `700 ${heroFont}px ${FONT_STACK}`;
      drawClippedLineReveal(
        ctx,
        heroValue,
        innerX,
        heroY + (useTwoRows ? 104 : 122),
        heroFont,
        reducedMotion ? 1 : clamp01((localTimeMs - 50) / 560),
        'left',
        innerW
      );

      ctx.fillStyle = palette.textSecondary;
      ctx.font = `500 ${useTwoRows ? 26 : 30}px ${FONT_STACK}`;
      const sigLines = wrapTextLines(ctx, recap.signatureLine, innerW, useTwoRows ? 1 : 2);
      sigLines.forEach((line, idx) => {
        ctx.fillText(line, innerX, heroY + (useTwoRows ? 152 : 182) + idx * 40);
      });

      // 2x2 KPIs with staggered cascade
      const gridY = heroY + (useTwoRows ? 192 : 292);
      const cellGap = useTwoRows ? 16 : 22;
      const cellW = (innerW - cellGap) / 2;
      const cellH = useTwoRows ? 116 : 144;
      kpis.forEach((kpi, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const kpiStagger = reducedMotion
          ? 1
          : easeOutExpo(clamp01((localTimeMs - 120 - idx * 70) / 520));
        const cx = innerX + col * (cellW + cellGap);
        const cy = gridY + row * (cellH + cellGap) + (1 - kpiStagger) * 16;
        ctx.save();
        ctx.globalAlpha = fgAlpha * kpiStagger;
        drawRoundedRect(ctx, cx, cy, cellW, cellH, 22);
        ctx.fillStyle = isDark ? 'rgba(255, 255, 255, 0.06)' : palette.surfaceSoft;
        ctx.fill();
        ctx.strokeStyle = palette.border;
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = palette.textSecondary;
        ctx.font = `500 ${useTwoRows ? 20 : 22}px ${FONT_STACK}`;
        ctx.fillText(kpi.label, cx + 24, cy + (useTwoRows ? 38 : 46));
        ctx.fillStyle = palette.textPrimary;
        ctx.font = `700 ${useTwoRows ? 38 : 44}px ${FONT_STACK}`;
        ctx.fillText(kpi.value, cx + 24, cy + (useTwoRows ? 90 : 104));
        ctx.restore();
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
        const rawStagger = reducedMotion ? 1 : clamp01((localTimeMs - 140 - idx * 70) / 620);
        const stagger = reducedMotion ? 1 : easeOutExpo(rawStagger);
        const pScale = reducedMotion ? 1 : 0.94 + 0.06 * easeOutBackSoft(rawStagger);
        const pFloat = computeAmbientFloat(globalTimeMs, idx * 1.15, 2.5, reducedMotion);
        const tx = innerX + col * (pW + gapX);
        const ty = rowY + row * (pH + gapY) + (1 - stagger) * 22;
        const glint =
          idx === 0 && !reducedMotion
            ? clamp01((localTimeMs - 560) / 860)
            : -1;
        ctx.save();
        ctx.globalAlpha = fgAlpha * stagger;
        ctx.translate(tx + pW / 2, ty + pH / 2 + pFloat.dy);
        ctx.scale(pScale, pScale);
        drawPosterCard(
          ctx,
          loadedMedia.coversByItemId.get(h.itemId) ?? null,
          -pW / 2,
          -pH / 2,
          pW,
          pH,
          18,
          h.title,
          isDark,
          palette.border,
          1,
          glint > 0 && glint < 1 ? glint : -1
        );
        ctx.restore();
        ctx.save();
        ctx.globalAlpha = fgAlpha * stagger;
        ctx.fillStyle = palette.textPrimary;
        ctx.font = `600 20px ${FONT_STACK}`;
        ctx.fillText(truncateText(ctx, h.title, pW), tx, ty + pH + 30);
        ctx.restore();
      });
    } else {
      // Landscape 16:9 finale: Animated hero metric + KPI strip above a living 4–6 poster museum gallery
      const topY = innerY + 126;
      ctx.fillStyle = palette.accent;
      ctx.font = `600 25px ${FONT_STACK}`;
      ctx.fillText(timeline.periodLabel, innerX, topY);

      ctx.fillStyle = palette.textPrimary;
      ctx.font = `700 104px ${FONT_STACK}`;
      drawClippedLineReveal(
        ctx,
        heroValue,
        innerX,
        topY + 102,
        104,
        reducedMotion ? 1 : clamp01((localTimeMs - 50) / 560),
        'left',
        innerW * 0.54
      );

      ctx.fillStyle = palette.textSecondary;
      ctx.font = `500 25px ${FONT_STACK}`;
      ctx.fillText(
        truncateText(ctx, recap.signatureLine, innerW * 0.50),
        innerX,
        topY + 148
      );

      // Right-aligned 2x2 KPIs next to hero metric with staggered cascade
      const kpiBlockW = 680;
      const kpiStartX = innerX + innerW - kpiBlockW;
      const cellW = (kpiBlockW - 20) / 2;
      const cellH = 86;
      kpis.forEach((kpi, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const kpiStagger = reducedMotion
          ? 1
          : easeOutExpo(clamp01((localTimeMs - 120 - idx * 70) / 520));
        const cx = kpiStartX + col * (cellW + 20);
        const cy = topY - 18 + row * (cellH + 16) + (1 - kpiStagger) * 16;
        ctx.save();
        ctx.globalAlpha = fgAlpha * kpiStagger;
        drawRoundedRect(ctx, cx, cy, cellW, cellH, 18);
        ctx.fillStyle = isDark ? 'rgba(255, 255, 255, 0.06)' : palette.surfaceSoft;
        ctx.fill();
        ctx.strokeStyle = palette.border;
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = palette.textSecondary;
        ctx.font = `500 19px ${FONT_STACK}`;
        ctx.fillText(kpi.label, cx + 22, cy + 32);
        ctx.fillStyle = palette.textPrimary;
        ctx.font = `700 32px ${FONT_STACK}`;
        ctx.fillText(kpi.value, cx + 22, cy + 68);
        ctx.restore();
      });

      // Standout Posters Gallery (up to 6 crisp floating posters)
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
        const rawStagger = reducedMotion ? 1 : clamp01((localTimeMs - 140 - idx * 72) / 640);
        const stagger = reducedMotion ? 1 : easeOutExpo(rawStagger);
        const pScale = reducedMotion ? 1 : 0.94 + 0.06 * easeOutBackSoft(rawStagger);
        const pFloat = computeAmbientFloat(globalTimeMs, idx * 1.1, 3, reducedMotion);
        const tx = startRowX + idx * (pW + gap);
        const ty = galleryY + (1 - stagger) * 24;
        const glint =
          idx === 0 && !reducedMotion
            ? clamp01((localTimeMs - 560) / 860)
            : -1;
        ctx.save();
        ctx.globalAlpha = fgAlpha * stagger;
        ctx.translate(tx + pW / 2, ty + pH / 2 + pFloat.dy);
        ctx.scale(pScale, pScale);
        drawPosterCard(
          ctx,
          loadedMedia.coversByItemId.get(h.itemId) ?? null,
          -pW / 2,
          -pH / 2,
          pW,
          pH,
          18,
          h.title,
          isDark,
          palette.border,
          1,
          glint > 0 && glint < 1 ? glint : -1
        );
        ctx.restore();

        ctx.save();
        ctx.globalAlpha = fgAlpha * stagger;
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
        false,
        backdropRef
      );
    }
  }

  ctx.restore();
}

/**
 * Pure deterministic Apple-HIG frame renderer for REPLAY Recap Film.
 * Supports smooth spatial camera-cut cross-dissolves between chapters and is used identically for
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
        chipBg: 'rgba(255, 255, 255, 0.08)',
        border: 'rgba(255, 255, 255, 0.14)',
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

  const isTransitioning = Boolean(outgoing && !reducedMotion);
  const transitionProgress = isTransitioning
    ? clamp01(current.localTimeMs / SCENE_CROSSFADE_MS)
    : 1;

  if (outgoing && (outgoing.backdropAlpha > 0.005 || outgoing.foregroundAlpha > 0.005)) {
    const outScale = computeSceneTransitionScale(transitionProgress, 'out', reducedMotion);
    ctx.save();
    if (outScale !== 1) {
      ctx.translate(width / 2, height / 2);
      ctx.scale(outScale, outScale);
      ctx.translate(-width / 2, -height / 2);
    }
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
    ctx.restore();
  }

  const inScale = isTransitioning
    ? computeSceneTransitionScale(transitionProgress, 'in', reducedMotion)
    : 1;
  ctx.save();
  if (inScale !== 1) {
    ctx.translate(width / 2, height / 2);
    ctx.scale(inScale, inScale);
    ctx.translate(-width / 2, -height / 2);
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
  ctx.restore();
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

/**
 * Resolves a settled timestamp inside the active scene so single-card PNG
 * keepsakes never capture a half-faded cross-dissolve or un-entered poster.
 */
export function computeSettledSnapshotTimeMs(
  timeline: RecapStoryTimeline,
  timeMs: number
): number {
  const { scene, localTimeMs } = findSceneAtTime(timeline, timeMs);
  const settleOffset = Math.min(
    Math.round(scene.durationMs * 0.62),
    SCENE_CROSSFADE_MS + 950
  );
  if (localTimeMs < settleOffset) {
    return scene.startMs + settleOffset;
  }
  return Math.max(scene.startMs, Math.min(scene.endMs - 50, timeMs));
}

/**
 * Renders the currently active REPLAY Recap story chapter at full native HD
 * (1920×1080 Widescreen or 1080×1920 Stories) as a shareable PNG keepsake Blob.
 */
export async function renderRecapSceneSnapshotPngBlob(
  state: RecapFilmRenderState,
  timeMs: number
): Promise<Blob> {
  if (typeof window === 'undefined') {
    throw new Error('Canvas snapshot export is only available in the browser.');
  }
  const { width, height } = getRecapVideoDimensions(state.format);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable for slide snapshot.');
  }

  const settledMs = computeSettledSnapshotTimeMs(state.timeline, timeMs);
  renderRecapFilmFrame(
    ctx,
    {
      ...state,
      reducedMotion: true,
    },
    settledMs
  );

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to encode Recap chapter snapshot PNG.'));
    }, 'image/png');
  });
}


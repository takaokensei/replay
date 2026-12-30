export interface HlsErrorData {
  fatal?: boolean;
  type?: string;
  details?: string;
  response?: { code?: number };
}

export interface HlsInstanceLike {
  attachMedia: (media: HTMLMediaElement) => void;
  loadSource: (url: string) => void;
  on: (event: string, listener: (event: string, data: HlsErrorData) => void) => void;
  recoverMediaError: () => void;
  swapAudioCodec?: () => void;
  startLoad: (startPosition?: number) => void;
  destroy: () => void;
}

export interface HlsConstructorLike {
  new (config?: Record<string, unknown>): HlsInstanceLike;
  isSupported: () => boolean;
  Events: {
    MEDIA_ATTACHED: string;
    MANIFEST_PARSED: string;
    ERROR: string;
  };
  ErrorTypes: {
    MEDIA_ERROR: string;
    NETWORK_ERROR: string;
  };
}

export const HLS_CDN_URLS = [
  'https://cdn.jsdelivr.net/npm/hls.js@1.5.20/dist/hls.light.min.js',
  'https://unpkg.com/hls.js@1.5.20/dist/hls.light.min.js',
] as const;

let cachedHlsPromise: Promise<HlsConstructorLike | null> | null = null;

/**
 * Checks whether the current browser can play HLS either via native MediaSource
 * (for hls.js MSE playback) or native Safari/WebKit HLS support.
 */
export function isMseHlsCapable(): boolean {
  if (typeof window === 'undefined') return false;
  const mse =
    (window as unknown as { MediaSource?: { isTypeSupported?: (t: string) => boolean } })
      .MediaSource ??
    (window as unknown as { ManagedMediaSource?: { isTypeSupported?: (t: string) => boolean } })
      .ManagedMediaSource;
  if (!mse || typeof mse.isTypeSupported !== 'function') return false;
  try {
    return (
      mse.isTypeSupported('video/mp4; codecs="avc1.42E01E,mp4a.40.2"') ||
      mse.isTypeSupported('video/mp4')
    );
  } catch {
    return false;
  }
}

export function canPlayNativeHls(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    return Boolean(
      document.createElement('video').canPlayType('application/vnd.apple.mpegurl')
    );
  } catch {
    return false;
  }
}

function getGlobalHlsConstructor(): HlsConstructorLike | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as unknown as { Hls?: unknown }).Hls;
  if (
    typeof candidate === 'function' &&
    typeof (candidate as HlsConstructorLike).isSupported === 'function'
  ) {
    return candidate as HlsConstructorLike;
  }
  return null;
}

function loadScriptFromUrl(url: string, timeoutMs = 10_000): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof document === 'undefined') {
      reject(new Error('No document'));
      return;
    }
    const script = document.createElement('script');
    script.src = url;
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.referrerPolicy = 'no-referrer';

    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      script.remove();
      reject(new Error(`Timeout loading ${url}`));
    }, timeoutMs);

    script.onload = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve();
    };
    script.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      script.remove();
      reject(new Error(`Failed loading ${url}`));
    };
    document.head.appendChild(script);
  });
}

export async function loadHlsFromMirrors(
  urls: readonly string[],
  loadScript: (url: string) => Promise<void>,
  readGlobal: () => HlsConstructorLike | null
): Promise<HlsConstructorLike | null> {
  const existing = readGlobal();
  if (existing) return existing;

  for (const url of urls) {
    try {
      await loadScript(url);
      const loaded = readGlobal();
      if (loaded) return loaded;
    } catch {
      // Try next CDN mirror
    }
  }
  return null;
}

export interface HlsPreloadCheckInput {
  open: boolean;
  source: 'drive' | 'local' | null | undefined;
  hasDriveFileId: boolean;
  hasAccessToken: boolean;
  isPreview?: boolean;
  mseCapable: boolean;
}

/**
 * Pure decision helper for kicking off the hls.light.min.js CDN preload in
 * parallel with Drive session creation & ffprobe so HLS playback starts without
 * a sequential CDN round-trip waterfall.
 */
export function shouldPreloadHlsRuntime(input: HlsPreloadCheckInput): boolean {
  if (!input.open || input.isPreview) return false;
  if (input.source !== 'drive') return false;
  if (!input.hasDriveFileId || !input.hasAccessToken) return false;
  return input.mseCapable;
}

/**
 * Lazily loads hls.light.min.js from CDN mirrors on first HLS playback so the
 * 32 MB hls.js npm package and 500+ KB bundle do not bloat the production build.
 * Returns null cleanly when offline so the player seamlessly degrades to fMP4.
 */
export function loadHlsConstructor(): Promise<HlsConstructorLike | null> {
  const existing = getGlobalHlsConstructor();
  if (existing) return Promise.resolve(existing);

  if (!cachedHlsPromise) {
    cachedHlsPromise = loadHlsFromMirrors(
      HLS_CDN_URLS,
      (url) => loadScriptFromUrl(url),
      getGlobalHlsConstructor
    ).then((ctor) => {
      if (!ctor) {
        // Allow retry on subsequent playback attempts if user reconnects
        cachedHlsPromise = null;
      }
      return ctor;
    });
  }
  return cachedHlsPromise;
}

/**
 * Idempotent fire-and-forget preloader for the HLS runtime. Shares the exact
 * singleton promise with loadHlsConstructor() so repeated calls are free.
 */
export function preloadHlsConstructor(): void {
  if (!isMseHlsCapable()) return;
  void loadHlsConstructor();
}


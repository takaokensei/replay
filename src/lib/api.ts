/**
 * Centralized API & Tauri 2.0 runtime helper.
 *
 * - In Web / Cloud Run deployments, API calls stay root-relative (`/api/...`)
 *   unless `VITE_API_BASE_URL` is explicitly configured.
 * - In Tauri 2.0 Desktop (macOS/Windows/Linux) and Mobile (Android/iOS) bundles,
 *   the frontend runs from a local WebView origin (`tauri://localhost` or
 *   `http://tauri.localhost`) and targets the hosted REPLAY backend configured
 *   via `VITE_API_BASE_URL` or the official installed build default.
 */

import { classifyLaunchTarget } from './game-launcher.ts';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '10.0.2.2']);

export function isTauriRuntime(
  win: (Window & { __TAURI_INTERNALS__?: unknown }) | undefined =
    typeof window !== 'undefined'
      ? (window as Window & { __TAURI_INTERNALS__?: unknown })
      : undefined
): boolean {
  return Boolean(win && '__TAURI_INTERNALS__' in win && win.__TAURI_INTERNALS__);
}

export function normalizeApiBaseUrl(raw?: string | null): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';

  try {
    const parsed = new URL(trimmed);
    const isHttps = parsed.protocol === 'https:';
    const isLocalHttp =
      parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(parsed.hostname);

    if (!isHttps && !isLocalHttp) {
      return '';
    }

    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return '';
  }
}

declare const __REPLAY_OFFICIAL_BUILD__: boolean;

export function resolveApiBaseUrl(raw: string, official: boolean, tauri: boolean, url: string): string {
  // A malformed explicit setting must never redirect a custom deployment to REPLAY.
  if (raw.trim()) return normalizeApiBaseUrl(raw);
  if (!official || !tauri || !/^(?:tauri:\/\/localhost|https?:\/\/tauri\.localhost)\//.test(url)) return '';
  return 'https://replay-it-1054476492339.us-west1.run.app';
}

export function getConfiguredApiBaseUrl(): string {
  const envBase =
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    typeof import.meta.env.VITE_API_BASE_URL === 'string'
      ? import.meta.env.VITE_API_BASE_URL
      : '';
  return resolveApiBaseUrl(
    envBase,
    typeof __REPLAY_OFFICIAL_BUILD__ !== 'undefined' && __REPLAY_OFFICIAL_BUILD__,
    isTauriRuntime(),
    typeof window === 'undefined' ? '' : window.location.href
  );
}

export function buildApiUrl(path: string, overrideBaseUrl?: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base =
    overrideBaseUrl !== undefined
      ? normalizeApiBaseUrl(overrideBaseUrl)
      : getConfiguredApiBaseUrl();

  if (!base) {
    return normalizedPath;
  }

  return `${base}${normalizedPath}`;
}

export function getPublicApiOrigin(
  overrideBaseUrl?: string,
  fallbackOrigin?: string
): string {
  const base =
    overrideBaseUrl !== undefined
      ? normalizeApiBaseUrl(overrideBaseUrl)
      : getConfiguredApiBaseUrl();

  if (base) return base;
  if (fallbackOrigin) return fallbackOrigin.replace(/\/+$/, '');
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return '';
}

export function parseAllowedCorsOrigins(
  envList?: string,
  appUrl?: string
): Set<string> {
  const allowed = new Set<string>([
    // Tauri 2.0 WebView origins (macOS/iOS, Android, Windows)
    'tauri://localhost',
    'https://tauri.localhost',
    'http://tauri.localhost',
    // Local dev servers (Express/Vite + Tauri dev)
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:1420',
    'http://127.0.0.1:1420',
  ]);

  const candidates = [
    ...(envList ? envList.split(',') : []),
    ...(appUrl ? [appUrl] : []),
  ];

  for (const raw of candidates) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'tauri:') {
        allowed.add(parsed.origin === 'null' ? `${parsed.protocol}//${parsed.host}` : parsed.origin);
      }
    } catch {
      // Ignore invalid origin entries
    }
  }

  return allowed;
}

export async function openExternalUrl(url: string): Promise<void> {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return;
    }

    if (isTauriRuntime()) {
      const { openUrl } = await import('@tauri-apps/plugin-opener');
      await openUrl(parsed.toString());
      return;
    }

    const link = document.createElement('a');
    link.href = parsed.toString();
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    link.remove();
  } catch {
    // Ignore invalid URLs
  }
}

export type GameLaunchOutcome =
  | 'launched'
  | 'copy-local-path'
  | 'failed'
  | 'invalid';

/**
 * Launches a validated game URI (steam://, heroic://, lutris:..., https://...)
 * or desktop executable path across Tauri Desktop and Web browsers without
 * widening `openExternalUrl` beyond HTTP(S).
 */
export async function openGameLaunchTarget(
  rawTarget: string,
  deps?: {
    isTauri?: boolean;
    openTauriUrl?: (url: string) => Promise<void>;
    openTauriPath?: (path: string) => Promise<void>;
    triggerWebUri?: (uri: string) => void;
  }
): Promise<GameLaunchOutcome> {
  const classified = classifyLaunchTarget(rawTarget);
  if (classified.kind === 'invalid') {
    return 'invalid';
  }

  const runningTauri = deps?.isTauri ?? isTauriRuntime();

  if (classified.kind === 'uri') {
    if (runningTauri) {
      try {
        if (deps?.openTauriUrl) {
          await deps.openTauriUrl(classified.target);
        } else {
          const { openUrl } = await import('@tauri-apps/plugin-opener');
          await openUrl(classified.target);
        }
        return 'launched';
      } catch {
        return 'failed';
      }
    }

    try {
      if (deps?.triggerWebUri) {
        deps.triggerWebUri(classified.target);
      } else {
        const anchor = document.createElement('a');
        anchor.href = classified.target;
        anchor.rel = 'noopener noreferrer';
        anchor.style.display = 'none';
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
      }
      return 'launched';
    } catch {
      return 'failed';
    }
  }

  // classified.kind === 'local-path'
  if (runningTauri) {
    try {
      if (deps?.openTauriPath) {
        await deps.openTauriPath(classified.target);
      } else {
        const { openPath } = await import('@tauri-apps/plugin-opener');
        await openPath(classified.target);
      }
      return 'launched';
    } catch {
      return 'copy-local-path';
    }
  }

  return 'copy-local-path';
}

export type AppPlatform =
  | 'tauri-macos'
  | 'tauri-windows'
  | 'tauri-linux'
  | 'tauri-mobile'
  | 'web';

export function detectAppPlatform(
  opts?: { isTauri?: boolean; userAgent?: string; platform?: string }
): AppPlatform {
  const runningTauri = opts?.isTauri ?? isTauriRuntime();
  if (!runningTauri) return 'web';

  const ua = (
    opts?.userAgent ??
    (typeof navigator !== 'undefined' ? navigator.userAgent : '')
  ).toLowerCase();
  const plat = (
    opts?.platform ??
    (typeof navigator !== 'undefined' ? navigator.platform : '')
  ).toLowerCase();

  if (/android|iphone|ipad|ipod/.test(ua)) {
    return 'tauri-mobile';
  }
  if (plat.includes('win') || ua.includes('windows')) {
    return 'tauri-windows';
  }
  if (plat.includes('mac') || ua.includes('macintosh') || ua.includes('mac os')) {
    return 'tauri-macos';
  }
  return 'tauri-linux';
}

export function shouldShowCustomTrafficLights(
  platform: AppPlatform = detectAppPlatform()
): boolean {
  return platform === 'tauri-linux' || platform === 'tauri-windows';
}

export function shouldDefaultReducedTransparency(opts?: {
  platform?: AppPlatform;
  prefersReducedTransparency?: boolean;
  deviceMemoryGb?: number;
}): boolean {
  const prefersReduced =
    opts?.prefersReducedTransparency ??
    (typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-transparency: reduce)').matches);
  if (prefersReduced) return true;

  const memory =
    opts?.deviceMemoryGb ??
    (typeof navigator !== 'undefined' &&
    'deviceMemory' in navigator &&
    typeof (navigator as Navigator & { deviceMemory?: number }).deviceMemory ===
      'number'
      ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory
      : undefined);

  if (typeof memory === 'number' && memory <= 4) {
    return true;
  }

  const platform = opts?.platform ?? detectAppPlatform();
  // WebKitGTK on Linux (especially WSL/software EGL) composites large blur layers on CPU
  // and Android TV GPUs benefit from crisp opaque surfaces when memory is constrained
  if (platform === 'tauri-linux') {
    return true;
  }

  return false;
}

export type OperatingSystem =
  | 'macos'
  | 'windows'
  | 'linux'
  | 'android'
  | 'ios'
  | 'unknown';

const TV_USER_AGENT_PATTERN =
  /android\s*tv|googletv|leanback|smart-?tv|smarttv|bravia|shield|aft[a-z0-9]{2,}|mibox|crkey|web0s|webos|tizen|viera|netcast|appletv|tvos|roku|xbox|playstation/i;

export function detectOperatingSystem(opts?: {
  userAgent?: string;
  platform?: string;
}): OperatingSystem {
  const ua = (
    opts?.userAgent ??
    (typeof navigator !== 'undefined' ? navigator.userAgent : '')
  ).toLowerCase();
  const plat = (
    opts?.platform ??
    (typeof navigator !== 'undefined' ? navigator.platform : '')
  ).toLowerCase();

  if (ua.includes('android')) return 'android';
  if (/iphone|ipad|ipod/.test(ua) || (plat === 'macintel' && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1 && opts === undefined)) {
    return 'ios';
  }
  if (plat.includes('mac') || ua.includes('macintosh') || ua.includes('mac os')) {
    return 'macos';
  }
  if (plat.includes('win') || ua.includes('windows')) {
    return 'windows';
  }
  if (plat.includes('linux') || ua.includes('linux') || ua.includes('x11')) {
    return 'linux';
  }
  return 'unknown';
}

export function isAppleOperatingSystem(opts?: {
  userAgent?: string;
  platform?: string;
}): boolean {
  const os = detectOperatingSystem(opts);
  return os === 'macos' || os === 'ios';
}

export function isAndroidTvDevice(opts?: {
  userAgent?: string;
  search?: string;
  maxTouchPoints?: number;
  screenWidth?: number;
  screenHeight?: number;
}): boolean {
  const search =
    opts?.search ??
    (typeof window !== 'undefined' ? window.location.search : '');

  if (search) {
    try {
      const params = new URLSearchParams(search);
      const tvParam = params.get('tv')?.toLowerCase();
      if (tvParam === '1' || tvParam === 'true') return true;
      if (tvParam === '0' || tvParam === 'false') return false;
    } catch {
      // Ignore malformed query strings
    }
  }

  const ua =
    opts?.userAgent ??
    (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  if (TV_USER_AGENT_PATTERN.test(ua)) {
    return true;
  }

  // Android without "Mobile" token + non-touch landscape display is typically an Android TV / TV Box
  const lowerUa = ua.toLowerCase();
  if (lowerUa.includes('android') && !lowerUa.includes('mobile')) {
    const touchPoints =
      opts?.maxTouchPoints ??
      (typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 1);
    const width =
      opts?.screenWidth ??
      (typeof window !== 'undefined' ? window.screen?.width ?? window.innerWidth : 0);
    const height =
      opts?.screenHeight ??
      (typeof window !== 'undefined' ? window.screen?.height ?? window.innerHeight : 0);
    if (touchPoints === 0 && width >= 960 && width > height) {
      return true;
    }
  }

  return false;
}

/**
 * Platform-aware default for tactile UI sound effects:
 * - Desktop (Windows, macOS, Linux): OFF by default (physical mouse/trackpad already clicks).
 * - Mobile (iOS / iPadOS, Android) & TV (tvOS, Android TV, Smart TV): ON by default.
 */
export function shouldDefaultUiSoundsEnabled(opts?: {
  userAgent?: string;
  platform?: string;
  search?: string;
  maxTouchPoints?: number;
  screenWidth?: number;
  screenHeight?: number;
}): boolean {
  if (isAndroidTvDevice(opts)) {
    return true;
  }
  const os = detectOperatingSystem(opts);
  return os === 'ios' || os === 'android';
}

export interface ShortcutCombo {
  key: string;
  mod?: boolean;
  shift?: boolean;
  alt?: boolean;
}

export function formatPlatformShortcut(
  combo: ShortcutCombo,
  opts?: { userAgent?: string; platform?: string }
): string {
  const apple = isAppleOperatingSystem(opts);
  if (apple) {
    const parts: string[] = [];
    if (combo.mod) parts.push('⌘');
    if (combo.alt) parts.push('⌥');
    if (combo.shift) parts.push('⇧');
    parts.push(combo.key);
    return parts.join('');
  }

  const parts: string[] = [];
  if (combo.mod) parts.push('Ctrl');
  if (combo.alt) parts.push('Alt');
  if (combo.shift) parts.push('Shift');
  parts.push(combo.key);
  return parts.join('+');
}



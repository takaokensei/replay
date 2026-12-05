/**
 * Centralized API & Tauri 2.0 runtime helper.
 *
 * - In Web / Cloud Run deployments, API calls stay root-relative (`/api/...`)
 *   unless `VITE_API_BASE_URL` is explicitly configured.
 * - In Tauri 2.0 Desktop (macOS/Windows/Linux) and Mobile (Android/iOS) bundles,
 *   the frontend runs from a local WebView origin (`tauri://localhost` or
 *   `http://tauri.localhost`) and targets the hosted REPLAY backend configured
 *   via `VITE_API_BASE_URL`.
 */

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

export function getConfiguredApiBaseUrl(): string {
  const envBase =
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    typeof import.meta.env.VITE_API_BASE_URL === 'string'
      ? import.meta.env.VITE_API_BASE_URL
      : '';
  return normalizeApiBaseUrl(envBase);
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
  if (platform === 'tauri-linux') {
    return true;
  }

  return false;
}


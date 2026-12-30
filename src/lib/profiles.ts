import type { StorageLike } from './player-prefs.ts';

export const PROFILE_SURFACE_THEMES = [
  'tahoe',
  'midnight',
  'nord',
  'stone',
] as const;

export type ProfileSurfaceTheme = (typeof PROFILE_SURFACE_THEMES)[number];

export interface ProfileWallpaperPreset {
  id: string;
  label: string;
  /** Subtle neutral atmospheric CSS gradient for switcher/preferences backdrop */
  cssBackground: string;
}

export interface ProfileAvatarPreset {
  id: string;
  label: string;
  initials: string;
  bg: string;
  fg: string;
}

export interface UserProfile {
  id: string;
  name: string;
  avatarUrl: string | null;
  avatarPreset: string;
  wallpaperUrl: string | null;
  wallpaperPreset: string;
  surfaceTheme: ProfileSurfaceTheme;
  driveRootFolderId: string | null;
  driveRootFolderName: string | null;
  malUsername: string;
  tvNavigationEnabled: boolean;
  createdAt: string;
}

export const PROFILE_WALLPAPER_PRESETS: readonly ProfileWallpaperPreset[] = [
  {
    id: 'tahoe-dusk',
    label: 'macOS Tahoe Dusk',
    cssBackground:
      'radial-gradient(ellipse 80% 60% at 20% 15%, rgba(10, 132, 255, 0.24), transparent 62%), radial-gradient(ellipse 70% 55% at 82% 80%, rgba(120, 130, 150, 0.22), transparent 60%), linear-gradient(160deg, #16181e 0%, #1c1d22 52%, #131417 100%)',
  },
  {
    id: 'nordic-mist',
    label: 'Nordic Mist',
    cssBackground:
      'radial-gradient(ellipse 75% 60% at 75% 18%, rgba(136, 192, 208, 0.18), transparent 60%), radial-gradient(ellipse 65% 55% at 15% 85%, rgba(94, 129, 172, 0.2), transparent 58%), linear-gradient(155deg, #1b2029 0%, #232934 55%, #171b22 100%)',
  },
  {
    id: 'studio-graphite',
    label: 'Studio Graphite',
    cssBackground:
      'radial-gradient(ellipse 85% 55% at 50% 0%, rgba(255, 255, 255, 0.08), transparent 65%), linear-gradient(180deg, #1f1f23 0%, #17171a 100%)',
  },
  {
    id: 'warm-slate',
    label: 'Warm Cinema Stone',
    cssBackground:
      'radial-gradient(ellipse 75% 60% at 25% 20%, rgba(196, 175, 148, 0.14), transparent 60%), linear-gradient(160deg, #1f1d1b 0%, #171615 100%)',
  },
] as const;

export const PROFILE_AVATAR_PRESETS: readonly ProfileAvatarPreset[] = [
  { id: 'blue', label: 'Apple Blue', initials: 'R', bg: '#0070E0', fg: '#FFFFFF' },
  { id: 'graphite', label: 'Graphite', initials: 'G', bg: '#3A3A3C', fg: '#F5F5F7' },
  { id: 'slate', label: 'Nord Slate', initials: 'N', bg: '#4C566A', fg: '#ECEFF4' },
  { id: 'stone', label: 'Warm Stone', initials: 'S', bg: '#57534E', fg: '#FAFAF9' },
  { id: 'ink', label: 'Deep Ink', initials: 'I', bg: '#1D2233', fg: '#F0F2FA' },
  { id: 'silver', label: 'Silver Mist', initials: 'M', bg: '#636366', fg: '#FFFFFF' },
] as const;

const PROFILES_STORAGE_KEY = 'replay:profiles:v1';
const ACTIVE_PROFILE_STORAGE_KEY = 'replay:active-profile:v1';
export const MAX_PROFILES = 6;

function getStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export const MAX_UPLOADED_IMAGE_BYTES = 1_800_000;
export const ALLOWED_RASTER_IMAGE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif',
] as const;
export const RASTER_IMAGE_FILE_ACCEPT = ALLOWED_RASTER_IMAGE_MIME_TYPES.join(',');

const SAFE_RASTER_DATA_URL_PATTERN =
  /^data:image\/(png|jpeg|jpg|webp|gif|avif);base64,[A-Za-z0-9+/=\s]+$/i;
const UNSAFE_MEDIA_URL_CHAR_PATTERN = /[\u0000-\u001F\u007F"'\\]/;
const MAX_MEDIA_HTTP_URL_LENGTH = 2048;

export function isAllowedRasterImageMimeType(mimeType: string | null | undefined): boolean {
  if (!mimeType) return false;
  const normalized = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  return (ALLOWED_RASTER_IMAGE_MIME_TYPES as readonly string[]).includes(normalized);
}

export function isSafeMediaDataOrHttpUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.toLowerCase().startsWith('data:')) {
    return trimmed.length <= 2_500_000 && SAFE_RASTER_DATA_URL_PATTERN.test(trimmed);
  }
  if (
    trimmed.length > MAX_MEDIA_HTTP_URL_LENGTH ||
    UNSAFE_MEDIA_URL_CHAR_PATTERN.test(trimmed)
  ) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    if (parsed.username || parsed.password) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function toSafeCssBackgroundImageUrl(
  url: string | null | undefined
): string | undefined {
  if (!isSafeMediaDataOrHttpUrl(url)) return undefined;
  const safe = (url ?? '').trim().replace(/["\\]/g, (ch) => encodeURIComponent(ch));
  return `url("${safe}")`;
}

export function readRasterImageFileAsDataUrl(
  file: File,
  maxBytes = MAX_UPLOADED_IMAGE_BYTES
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!isAllowedRasterImageMimeType(file.type)) {
      reject(new Error('invalid_type'));
      return;
    }
    if (!Number.isFinite(file.size) || file.size <= 0 || file.size > maxBytes) {
      reject(new Error(file.size > maxBytes ? 'too_large' : 'invalid_type'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && isSafeMediaDataOrHttpUrl(reader.result)) {
        resolve(reader.result);
      } else {
        reject(new Error('read_failed'));
      }
    };
    reader.onerror = () => reject(new Error('read_failed'));
    reader.readAsDataURL(file);
  });
}

export function createDefaultProfile(name = 'Principal'): UserProfile {
  return {
    id: 'profile-default',
    name,
    avatarUrl: null,
    avatarPreset: 'blue',
    wallpaperUrl: null,
    wallpaperPreset: 'tahoe-dusk',
    surfaceTheme: 'tahoe',
    driveRootFolderId: null,
    driveRootFolderName: null,
    malUsername: '',
    tvNavigationEnabled: false,
    createdAt: new Date().toISOString(),
  };
}

export function sanitizeUserProfile(raw: unknown, fallbackIndex = 0): UserProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id =
    typeof obj.id === 'string' && obj.id.trim()
      ? obj.id.trim().slice(0, 64)
      : `profile-${fallbackIndex + 1}`;
  const name =
    typeof obj.name === 'string' && obj.name.trim()
      ? obj.name.trim().slice(0, 40)
      : `Perfil ${fallbackIndex + 1}`;
  const rawAvatarUrl = typeof obj.avatarUrl === 'string' ? obj.avatarUrl.trim() : '';
  const avatarUrl = isSafeMediaDataOrHttpUrl(rawAvatarUrl) ? rawAvatarUrl : null;
  const rawWallpaperUrl =
    typeof obj.wallpaperUrl === 'string' ? obj.wallpaperUrl.trim() : '';
  const wallpaperUrl = isSafeMediaDataOrHttpUrl(rawWallpaperUrl)
    ? rawWallpaperUrl
    : null;
  const rawTheme = typeof obj.surfaceTheme === 'string' ? obj.surfaceTheme : '';
  const surfaceTheme = (PROFILE_SURFACE_THEMES as readonly string[]).includes(rawTheme)
    ? (rawTheme as ProfileSurfaceTheme)
    : 'tahoe';
  const avatarPreset =
    typeof obj.avatarPreset === 'string' &&
    PROFILE_AVATAR_PRESETS.some((p) => p.id === obj.avatarPreset)
      ? obj.avatarPreset
      : 'blue';
  const wallpaperPreset =
    typeof obj.wallpaperPreset === 'string' &&
    PROFILE_WALLPAPER_PRESETS.some((p) => p.id === obj.wallpaperPreset)
      ? obj.wallpaperPreset
      : 'tahoe-dusk';

  return {
    id,
    name,
    avatarUrl,
    avatarPreset,
    wallpaperUrl,
    wallpaperPreset,
    surfaceTheme,
    driveRootFolderId:
      typeof obj.driveRootFolderId === 'string' && obj.driveRootFolderId.trim()
        ? obj.driveRootFolderId.trim().slice(0, 128)
        : null,
    driveRootFolderName:
      typeof obj.driveRootFolderName === 'string' && obj.driveRootFolderName.trim()
        ? obj.driveRootFolderName.trim().slice(0, 120)
        : null,
    malUsername:
      typeof obj.malUsername === 'string' ? obj.malUsername.trim().slice(0, 40) : '',
    tvNavigationEnabled: Boolean(obj.tvNavigationEnabled),
    createdAt:
      typeof obj.createdAt === 'string' && obj.createdAt
        ? obj.createdAt
        : new Date().toISOString(),
  };
}

export function loadProfiles(storage?: StorageLike | null): UserProfile[] {
  const store = getStorage(storage);
  if (!store) return [createDefaultProfile()];
  try {
    const raw = store.getItem(PROFILES_STORAGE_KEY);
    if (!raw) return [createDefaultProfile()];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [createDefaultProfile()];
    const sanitized = parsed
      .map((entry, idx) => sanitizeUserProfile(entry, idx))
      .filter((entry): entry is UserProfile => entry !== null)
      .slice(0, MAX_PROFILES);
    return sanitized.length > 0 ? sanitized : [createDefaultProfile()];
  } catch {
    return [createDefaultProfile()];
  }
}

export function saveProfiles(
  profiles: UserProfile[],
  storage?: StorageLike | null
): UserProfile[] {
  const next = profiles.slice(0, MAX_PROFILES);
  const store = getStorage(storage);
  if (store) {
    try {
      store.setItem(PROFILES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
  }
  return next;
}

export function loadActiveProfileId(
  profiles: readonly UserProfile[],
  storage?: StorageLike | null
): string {
  const fallback = profiles[0]?.id ?? 'profile-default';
  const store = getStorage(storage);
  if (!store) return fallback;
  try {
    const saved = store.getItem(ACTIVE_PROFILE_STORAGE_KEY);
    if (saved && profiles.some((p) => p.id === saved)) {
      return saved;
    }
    return fallback;
  } catch {
    return fallback;
  }
}

export function saveActiveProfileId(
  profileId: string,
  storage?: StorageLike | null
): void {
  const store = getStorage(storage);
  if (!store) return;
  try {
    store.setItem(ACTIVE_PROFILE_STORAGE_KEY, profileId);
  } catch {
    // Ignore quota errors
  }
}

export function createNewUserProfile(
  input: {
    name: string;
    avatarUrl?: string | null;
    avatarPreset?: string;
    wallpaperUrl?: string | null;
    wallpaperPreset?: string;
    surfaceTheme?: ProfileSurfaceTheme;
  },
  existing: readonly UserProfile[]
): UserProfile {
  const presetIndex = existing.length % PROFILE_AVATAR_PRESETS.length;
  const wallpaperIndex = existing.length % PROFILE_WALLPAPER_PRESETS.length;
  return {
    id: `profile-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: input.name.trim().slice(0, 40) || `Perfil ${existing.length + 1}`,
    avatarUrl: isSafeMediaDataOrHttpUrl(input.avatarUrl)
      ? input.avatarUrl!.trim()
      : null,
    avatarPreset:
      input.avatarPreset ?? PROFILE_AVATAR_PRESETS[presetIndex].id,
    wallpaperUrl: isSafeMediaDataOrHttpUrl(input.wallpaperUrl)
      ? input.wallpaperUrl!.trim()
      : null,
    wallpaperPreset:
      input.wallpaperPreset ?? PROFILE_WALLPAPER_PRESETS[wallpaperIndex].id,
    surfaceTheme: input.surfaceTheme ?? 'tahoe',
    driveRootFolderId: null,
    driveRootFolderName: null,
    malUsername: '',
    tvNavigationEnabled: false,
    createdAt: new Date().toISOString(),
  };
}

export function getProfileInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'R';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function getWallpaperPresetCss(presetId: string): string {
  return (
    PROFILE_WALLPAPER_PRESETS.find((p) => p.id === presetId)?.cssBackground ??
    PROFILE_WALLPAPER_PRESETS[0].cssBackground
  );
}

/**
 * Apple HIG (launching.md): launch directly into content when there is only a single profile,
 * reserving the full-screen profile gate for multi-profile households (unless explicitly overridden).
 */
export function shouldShowStartupProfileGate(
  profilesCount: number,
  search = ''
): boolean {
  const params = new URLSearchParams(search);
  if (params.get('autostart') === '1') return false;
  if (params.get('profiles') === '1') return true;
  return profilesCount > 1;
}

export const SURFACE_THEME_META: Array<{
  id: ProfileSurfaceTheme;
  label: string;
  descPt: string;
  descEn: string;
  lightSwatches: [string, string, string];
  darkSwatches: [string, string, string];
}> = [
  {
    id: 'tahoe',
    label: 'macOS Tahoe',
    descPt: 'Neutro limpo com vidro translúcido',
    descEn: 'Clean neutral surfaces with Liquid Glass',
    lightSwatches: ['#ffffff', '#f5f5f7', '#007aff'],
    darkSwatches: ['#1c1c1e', '#252528', '#0a84ff'],
  },
  {
    id: 'midnight',
    label: 'Midnight Graphite',
    descPt: 'Grafite profundo para sessões noturnas',
    descEn: 'Deep studio graphite for cinema viewing',
    lightSwatches: ['#f8f9fb', '#eff1f5', '#007aff'],
    darkSwatches: ['#141518', '#1c1d21', '#0a84ff'],
  },
  {
    id: 'nord',
    label: 'Nordic Slate',
    descPt: 'Cinza ardósia frio e equilibrado',
    descEn: 'Cool balanced slate-gray palette',
    lightSwatches: ['#f7f9fb', '#edf1f6', '#007aff'],
    darkSwatches: ['#1e232c', '#252b36', '#0a84ff'],
  },
  {
    id: 'stone',
    label: 'Warm Stone',
    descPt: 'Pedra neutra quente de baixo cansaço visual',
    descEn: 'Warm neutral stone for low eye strain',
    lightSwatches: ['#faf9f7', '#f2f0ec', '#007aff'],
    darkSwatches: ['#1d1c1a', '#262522', '#0a84ff'],
  },
];


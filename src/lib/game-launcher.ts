import { extractSteamAppId, type GameItem } from './games-logic.ts';
import type { StorageLike } from './player-prefs.ts';

export const GAME_LAUNCHER_PROVIDERS = [
  'steam',
  'epic',
  'heroic',
  'lutris',
  'gog',
  'xbox',
  'custom',
] as const;

export type GameLauncherProvider = (typeof GAME_LAUNCHER_PROVIDERS)[number];

export interface GameLaunchConfig {
  provider: GameLauncherProvider;
  /** URI protocol (steam://..., heroic://..., lutris:...) or native executable path on Desktop */
  launchTarget: string;
  installDir?: string;
  updatedAt: string;
}

const LAUNCH_STORAGE_KEY = 'replay:game-launch-configs:v1';

const SAFE_LAUNCH_PROTOCOLS = new Set([
  'steam:',
  'com.epicgames.launcher:',
  'heroic:',
  'lutris:',
  'goggalaxy:',
  'ms-xbl-multiplayer:',
  'xbox:',
  'playnite:',
  'https:',
  'http:',
]);

const VALID_LAUNCHER_PROVIDERS = new Set<string>(GAME_LAUNCHER_PROVIDERS);
const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;
const UNSAFE_URI_CHARS_REGEX = /[\s<>"'`]/;
const UNSAFE_LOCAL_PATH_CHARS_REGEX = /[;&|`$<>"'%^!*?]/;
const PATH_TRAVERSAL_SEGMENT_REGEX = /(?:^|[\\/])\.\.(?:[\\/]|$)/;

function getStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export type ClassifiedLaunchTarget =
  | { kind: 'uri'; target: string; scheme: string }
  | { kind: 'local-path'; target: string }
  | { kind: 'invalid' };

/**
 * Classifies and validates a game launch target in a single semantic pass:
 * Windows drive paths (C:\...) and POSIX paths are checked before URI schemes
 * so drive letters are never misclassified as 1-letter URI protocols.
 */
export function classifyLaunchTarget(raw: string): ClassifiedLaunchTarget {
  if (typeof raw !== 'string') return { kind: 'invalid' };
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 512) return { kind: 'invalid' };
  if (CONTROL_CHAR_REGEX.test(trimmed)) return { kind: 'invalid' };

  // Reject UNC / network share paths (//server/share or \\server\share)
  if (trimmed.startsWith('//') || trimmed.startsWith('\\\\')) {
    return { kind: 'invalid' };
  }

  // Allow desktop local paths (Windows C:\..., macOS /Applications/..., Linux /usr/...)
  if (/^[a-zA-Z]:[\\/]/.test(trimmed) || trimmed.startsWith('/')) {
    if (UNSAFE_LOCAL_PATH_CHARS_REGEX.test(trimmed)) return { kind: 'invalid' };
    if (PATH_TRAVERSAL_SEGMENT_REGEX.test(trimmed)) return { kind: 'invalid' };
    return { kind: 'local-path', target: trimmed };
  }

  // Allow safe URI schemes (no whitespace, embedded credentials, or HTML/CSS breakout chars)
  const schemeMatch = trimmed.match(/^([a-z][a-z0-9+.-]*):/i);
  if (schemeMatch) {
    const scheme = `${schemeMatch[1].toLowerCase()}:`;
    if (!SAFE_LAUNCH_PROTOCOLS.has(scheme)) return { kind: 'invalid' };
    if (UNSAFE_URI_CHARS_REGEX.test(trimmed)) return { kind: 'invalid' };

    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== scheme) return { kind: 'invalid' };
      if (parsed.username || parsed.password) return { kind: 'invalid' };
      if (scheme === 'https:' || scheme === 'http:') {
        if (
          !trimmed.toLowerCase().startsWith(`${scheme}//`) ||
          parsed.hostname.length === 0
        ) {
          return { kind: 'invalid' };
        }
        return { kind: 'uri', target: trimmed, scheme };
      }
      const remainder = trimmed.slice(scheme.length).replace(/^\/+/, '');
      if (remainder.length === 0) return { kind: 'invalid' };
      return { kind: 'uri', target: trimmed, scheme };
    } catch {
      return { kind: 'invalid' };
    }
  }

  return { kind: 'invalid' };
}

export function isSafeLaunchTarget(raw: string): boolean {
  return classifyLaunchTarget(raw).kind !== 'invalid';
}

export function buildProviderLaunchUri(
  provider: GameLauncherProvider,
  identifier: string
): string {
  if (typeof identifier !== 'string') return '';
  const id = identifier.trim();
  if (!id || id.length > 512 || CONTROL_CHAR_REGEX.test(id)) return '';

  const isWindowsDrivePath = /^[a-zA-Z]:[\\/]/.test(id);

  // If the caller supplied a full URI (not a Windows drive path), allow it only if safe
  if (!isWindowsDrivePath && /^[a-z][a-z0-9+.-]*:/i.test(id)) {
    return isSafeLaunchTarget(id) ? id : '';
  }

  if (provider !== 'custom' && id.length > 256) {
    return '';
  }

  let candidate = '';
  switch (provider) {
    case 'steam':
      candidate = /^\d{1,12}$/.test(id) ? `steam://rungameid/${id}` : '';
      break;
    case 'epic':
      candidate = `com.epicgames.launcher://apps/${encodeURIComponent(id)}?action=launch&silent=true`;
      break;
    case 'heroic':
      candidate = `heroic://launch/${encodeURIComponent(id)}`;
      break;
    case 'lutris':
      candidate = `lutris:rungame/${encodeURIComponent(id)}`;
      break;
    case 'gog':
      candidate = `goggalaxy://openGameView/${encodeURIComponent(id)}`;
      break;
    case 'xbox':
      candidate = `xbox://game/${encodeURIComponent(id)}`;
      break;
    case 'custom':
    default:
      candidate = id;
      break;
  }

  return candidate && isSafeLaunchTarget(candidate) ? candidate : '';
}

export function resolveDefaultLaunchConfig(
  game: Pick<GameItem, 'externalId' | 'coverUrl' | 'platform'>
): GameLaunchConfig | null {
  const ext = (game.externalId ?? '').trim();
  const steamMatch = ext.match(/^steam:(\d+)$/i);
  const appId = steamMatch?.[1] ?? extractSteamAppId(game.coverUrl);

  if (appId) {
    return {
      provider: 'steam',
      launchTarget: `steam://rungameid/${appId}`,
      updatedAt: '',
    };
  }

  return null;
}

function readConfigMap(
  storage?: StorageLike | null
): Record<string, GameLaunchConfig> {
  const store = getStorage(storage);
  if (!store) return {};
  try {
    const raw = store.getItem(LAUNCH_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return parsed as Record<string, GameLaunchConfig>;
  } catch {
    return {};
  }
}

export function loadGameLaunchConfig(
  game: Pick<GameItem, 'id' | 'externalId' | 'coverUrl' | 'platform'>,
  storage?: StorageLike | null
): GameLaunchConfig | null {
  const map = readConfigMap(storage);
  const saved = map[String(game.id)];
  if (
    saved &&
    VALID_LAUNCHER_PROVIDERS.has(saved.provider) &&
    isSafeLaunchTarget(saved.launchTarget)
  ) {
    return saved;
  }
  return resolveDefaultLaunchConfig(game);
}

export function saveGameLaunchConfig(
  gameId: number,
  config: GameLaunchConfig | null,
  storage?: StorageLike | null
): boolean {
  const store = getStorage(storage);
  if (!store) return false;
  if (
    config &&
    (!VALID_LAUNCHER_PROVIDERS.has(config.provider) ||
      !isSafeLaunchTarget(config.launchTarget))
  ) {
    return false;
  }
  const map = readConfigMap(storage);
  if (!config) {
    delete map[String(gameId)];
  } else {
    map[String(gameId)] = {
      ...config,
      launchTarget: config.launchTarget.trim(),
    };
  }
  try {
    store.setItem(LAUNCH_STORAGE_KEY, JSON.stringify(map));
    return true;
  } catch {
    // Ignore storage quota errors
    return false;
  }
}

export const LAUNCHER_PROVIDER_LABELS: Record<GameLauncherProvider, string> = {
  steam: 'Steam',
  epic: 'Epic Games',
  heroic: 'Heroic (macOS / Linux)',
  lutris: 'Lutris (Linux)',
  gog: 'GOG Galaxy',
  xbox: 'Xbox / Game Pass',
  custom: 'Custom URI / Executable',
};

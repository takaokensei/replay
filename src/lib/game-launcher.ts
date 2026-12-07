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

function getStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function isSafeLaunchTarget(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 512) return false;
  // Allow safe URI schemes
  const schemeMatch = trimmed.match(/^([a-z][a-z0-9+.-]*):/i);
  if (schemeMatch) {
    return SAFE_LAUNCH_PROTOCOLS.has(`${schemeMatch[1].toLowerCase()}:`);
  }
  // Allow desktop local paths (Windows C:\..., macOS /Applications/..., Linux /usr/...)
  if (/^[a-zA-Z]:[\\/]/.test(trimmed) || trimmed.startsWith('/')) {
    return !/[;&|`$<>]/.test(trimmed);
  }
  return false;
}

export function buildProviderLaunchUri(
  provider: GameLauncherProvider,
  identifier: string
): string {
  const id = identifier.trim();
  if (!id) return '';
  if (/^[a-z][a-z0-9+.-]*:/i.test(id)) return id;

  switch (provider) {
    case 'steam':
      return /^\d+$/.test(id) ? `steam://rungameid/${id}` : '';
    case 'epic':
      return `com.epicgames.launcher://apps/${encodeURIComponent(id)}?action=launch&silent=true`;
    case 'heroic':
      return `heroic://launch/${encodeURIComponent(id)}`;
    case 'lutris':
      return `lutris:rungame/${encodeURIComponent(id)}`;
    case 'gog':
      return `goggalaxy://openGameView/${encodeURIComponent(id)}`;
    case 'xbox':
      return `xbox://game/${encodeURIComponent(id)}`;
    case 'custom':
    default:
      return id;
  }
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
  if (saved && isSafeLaunchTarget(saved.launchTarget)) {
    return saved;
  }
  return resolveDefaultLaunchConfig(game);
}

export function saveGameLaunchConfig(
  gameId: number,
  config: GameLaunchConfig | null,
  storage?: StorageLike | null
): void {
  const store = getStorage(storage);
  if (!store) return;
  const map = readConfigMap(storage);
  if (!config) {
    delete map[String(gameId)];
  } else {
    map[String(gameId)] = config;
  }
  try {
    store.setItem(LAUNCH_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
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

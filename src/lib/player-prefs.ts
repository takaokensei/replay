import {
  PLAYBACK_SPEEDS,
  clampVolume,
  type PlaybackSpeed,
} from './player-utils.ts';

export const SEEK_INTERVAL_OPTIONS = [5, 10, 15] as const;
export type SeekIntervalSeconds = (typeof SEEK_INTERVAL_OPTIONS)[number];

export const SUBTITLE_SIZE_OPTIONS = ['small', 'medium', 'large', 'xlarge'] as const;
export type SubtitleFontSize = (typeof SUBTITLE_SIZE_OPTIONS)[number];

export const SUBTITLE_STYLE_OPTIONS = [
  'shadow',
  'outline',
  'glass',
  'high-contrast',
] as const;
export type SubtitleVisualStyle = (typeof SUBTITLE_STYLE_OPTIONS)[number];

export const SUBTITLE_FONT_OPTIONS = [
  'system',
  'rounded',
  'serif',
  'cinema',
  'mono',
] as const;
export type SubtitleFontFamily = (typeof SUBTITLE_FONT_OPTIONS)[number];

export const SUBTITLE_COLOR_OPTIONS = ['white', 'yellow', 'ice'] as const;
export type SubtitleTextColor = (typeof SUBTITLE_COLOR_OPTIONS)[number];

export const SUBTITLE_POSITION_OPTIONS = ['low', 'normal', 'high'] as const;
export type SubtitleBottomPosition = (typeof SUBTITLE_POSITION_OPTIONS)[number];

export const VIDEO_FIT_OPTIONS = ['contain', 'cover'] as const;
export type VideoFitMode = (typeof VIDEO_FIT_OPTIONS)[number];

export const SUBTITLE_TRANSLATION_MODE_OPTIONS = ['smart', 'fast', 'off'] as const;
export type SubtitleTranslationMode =
  (typeof SUBTITLE_TRANSLATION_MODE_OPTIONS)[number];

export interface PlayerPreferences {
  volume: number;
  muted: boolean;
  playbackRate: PlaybackSpeed;
  autoplayNext: boolean;
  seekIntervalSeconds: SeekIntervalSeconds;
  subtitleSize: SubtitleFontSize;
  subtitleStyle: SubtitleVisualStyle;
  subtitleFontFamily: SubtitleFontFamily;
  subtitleColor: SubtitleTextColor;
  subtitleBottomPosition: SubtitleBottomPosition;
  videoFitMode: VideoFitMode;
  preferredAudioLang: string;
  preferredSubtitleLang: string;
  autoTranslateSubtitles: boolean;
  subtitleTranslationMode: SubtitleTranslationMode;
}

export interface EpisodeResumeEntry {
  positionSeconds: number;
  durationSeconds: number;
  updatedAt: number;
}

export interface MediaTrackSummary {
  streamIndex: number;
  language: string | null;
  title: string | null;
  codec: string | null;
  channels?: number | null;
  isTextBased?: boolean;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

const PREFS_STORAGE_KEY = 'replay:player-prefs:v1';
const RESUME_STORAGE_KEY = 'replay:player-resume:v1';
const SUBTITLE_OFFSET_STORAGE_KEY = 'replay:subtitle-offsets:v1';
export const EPISODE_RESUME_CHANGE_EVENT = 'replay:episode-resume-changed';
const MAX_RESUME_ENTRIES = 120;
const MAX_SUBTITLE_OFFSET_ENTRIES = 160;
const MIN_RESUME_SECONDS = 8;
const COMPLETION_RATIO_THRESHOLD = 0.92;

export const DEFAULT_PLAYER_PREFERENCES: PlayerPreferences = {
  volume: 1,
  muted: false,
  playbackRate: 1,
  autoplayNext: true,
  seekIntervalSeconds: 10,
  subtitleSize: 'medium',
  subtitleStyle: 'shadow',
  subtitleFontFamily: 'system',
  subtitleColor: 'white',
  subtitleBottomPosition: 'normal',
  videoFitMode: 'contain',
  preferredAudioLang: 'auto',
  preferredSubtitleLang: 'auto',
  autoTranslateSubtitles: true,
  subtitleTranslationMode: 'smart',
};

export const SUBTITLE_FONT_CSS_MAP: Record<SubtitleFontFamily, string> = {
  system:
    '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", system-ui, sans-serif',
  rounded:
    '"SF Pro Rounded", ui-rounded, "Nunito", "Segoe UI", system-ui, sans-serif',
  serif: 'Georgia, "New York", "Times New Roman", serif',
  cinema: '"Trebuchet MS", "Avenir Next", "Helvetica Neue", sans-serif',
  mono: '"SF Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
};

export const SUBTITLE_COLOR_HEX_MAP: Record<SubtitleTextColor, string> = {
  white: '#FFFFFF',
  yellow: '#FDE047',
  ice: '#E0F2FE',
};

function getBrowserStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function getPrefsStorageKey(profileId?: string): string {
  const clean = profileId?.trim();
  if (!clean || clean === 'profile-default') return PREFS_STORAGE_KEY;
  return `${PREFS_STORAGE_KEY}:${clean}`;
}

export function sanitizePlayerPreferences(
  raw: unknown
): PlayerPreferences {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_PLAYER_PREFERENCES };
  }
  const obj = raw as Record<string, unknown>;
  const rawRate = Number(obj.playbackRate);
  const playbackRate = (PLAYBACK_SPEEDS as readonly number[]).includes(rawRate)
    ? (rawRate as PlaybackSpeed)
    : DEFAULT_PLAYER_PREFERENCES.playbackRate;

  const rawSeek = Number(obj.seekIntervalSeconds);
  const seekIntervalSeconds = (SEEK_INTERVAL_OPTIONS as readonly number[]).includes(rawSeek)
    ? (rawSeek as SeekIntervalSeconds)
    : DEFAULT_PLAYER_PREFERENCES.seekIntervalSeconds;

  const rawSubSize = typeof obj.subtitleSize === 'string' ? obj.subtitleSize : '';
  const subtitleSize = (SUBTITLE_SIZE_OPTIONS as readonly string[]).includes(rawSubSize)
    ? (rawSubSize as SubtitleFontSize)
    : DEFAULT_PLAYER_PREFERENCES.subtitleSize;

  const rawSubStyle = typeof obj.subtitleStyle === 'string' ? obj.subtitleStyle : '';
  const subtitleStyle = (SUBTITLE_STYLE_OPTIONS as readonly string[]).includes(rawSubStyle)
    ? (rawSubStyle as SubtitleVisualStyle)
    : DEFAULT_PLAYER_PREFERENCES.subtitleStyle;

  const rawSubFont =
    typeof obj.subtitleFontFamily === 'string' ? obj.subtitleFontFamily : '';
  const subtitleFontFamily = (SUBTITLE_FONT_OPTIONS as readonly string[]).includes(
    rawSubFont
  )
    ? (rawSubFont as SubtitleFontFamily)
    : DEFAULT_PLAYER_PREFERENCES.subtitleFontFamily;

  const rawSubColor =
    typeof obj.subtitleColor === 'string' ? obj.subtitleColor : '';
  const subtitleColor = (SUBTITLE_COLOR_OPTIONS as readonly string[]).includes(
    rawSubColor
  )
    ? (rawSubColor as SubtitleTextColor)
    : DEFAULT_PLAYER_PREFERENCES.subtitleColor;

  const rawSubPos =
    typeof obj.subtitleBottomPosition === 'string'
      ? obj.subtitleBottomPosition
      : '';
  const subtitleBottomPosition = (
    SUBTITLE_POSITION_OPTIONS as readonly string[]
  ).includes(rawSubPos)
    ? (rawSubPos as SubtitleBottomPosition)
    : DEFAULT_PLAYER_PREFERENCES.subtitleBottomPosition;

  const rawFitMode = typeof obj.videoFitMode === 'string' ? obj.videoFitMode : '';
  const videoFitMode = (VIDEO_FIT_OPTIONS as readonly string[]).includes(rawFitMode)
    ? (rawFitMode as VideoFitMode)
    : DEFAULT_PLAYER_PREFERENCES.videoFitMode;

  const rawTransMode =
    typeof obj.subtitleTranslationMode === 'string'
      ? obj.subtitleTranslationMode
      : '';
  const subtitleTranslationMode = (
    SUBTITLE_TRANSLATION_MODE_OPTIONS as readonly string[]
  ).includes(rawTransMode)
    ? (rawTransMode as SubtitleTranslationMode)
    : DEFAULT_PLAYER_PREFERENCES.subtitleTranslationMode;

  return {
    volume:
      typeof obj.volume === 'number'
        ? clampVolume(obj.volume)
        : DEFAULT_PLAYER_PREFERENCES.volume,
    muted:
      typeof obj.muted === 'boolean'
        ? obj.muted
        : DEFAULT_PLAYER_PREFERENCES.muted,
    playbackRate,
    autoplayNext:
      typeof obj.autoplayNext === 'boolean'
        ? obj.autoplayNext
        : DEFAULT_PLAYER_PREFERENCES.autoplayNext,
    seekIntervalSeconds,
    subtitleSize,
    subtitleStyle,
    subtitleFontFamily,
    subtitleColor,
    subtitleBottomPosition,
    videoFitMode,
    preferredAudioLang:
      typeof obj.preferredAudioLang === 'string' && obj.preferredAudioLang.trim()
        ? obj.preferredAudioLang.trim().slice(0, 24)
        : DEFAULT_PLAYER_PREFERENCES.preferredAudioLang,
    preferredSubtitleLang:
      typeof obj.preferredSubtitleLang === 'string' && obj.preferredSubtitleLang.trim()
        ? obj.preferredSubtitleLang.trim().slice(0, 24)
        : DEFAULT_PLAYER_PREFERENCES.preferredSubtitleLang,
    autoTranslateSubtitles:
      typeof obj.autoTranslateSubtitles === 'boolean'
        ? obj.autoTranslateSubtitles
        : DEFAULT_PLAYER_PREFERENCES.autoTranslateSubtitles,
    subtitleTranslationMode,
  };
}

export function loadPlayerPreferences(
  storage?: StorageLike | null,
  profileId?: string
): PlayerPreferences {
  const store = getBrowserStorage(storage);
  if (!store) return { ...DEFAULT_PLAYER_PREFERENCES };
  try {
    const key = getPrefsStorageKey(profileId);
    const raw =
      store.getItem(key) ??
      (key !== PREFS_STORAGE_KEY ? store.getItem(PREFS_STORAGE_KEY) : null);
    if (!raw) return { ...DEFAULT_PLAYER_PREFERENCES };
    return sanitizePlayerPreferences(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_PLAYER_PREFERENCES };
  }
}

export function savePlayerPreferences(
  patch: Partial<PlayerPreferences>,
  storage?: StorageLike | null,
  profileId?: string
): PlayerPreferences {
  const current = loadPlayerPreferences(storage, profileId);
  const next = sanitizePlayerPreferences({ ...current, ...patch });
  const store = getBrowserStorage(storage);
  if (store) {
    try {
      store.setItem(getPrefsStorageKey(profileId), JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
  }
  return next;
}

export function computeResumablePosition(
  entry: EpisodeResumeEntry | null | undefined
): number {
  if (!entry) return 0;
  const pos = Number(entry.positionSeconds);
  const dur = Number(entry.durationSeconds);
  if (!Number.isFinite(pos) || pos < MIN_RESUME_SECONDS) return 0;
  if (Number.isFinite(dur) && dur > 0) {
    const ratio = pos / dur;
    if (ratio >= COMPLETION_RATIO_THRESHOLD) return 0;
    if (dur > 60 && dur - pos < 15) return 0;
    return Math.min(Math.floor(pos), Math.max(0, Math.floor(dur - 5)));
  }
  return Math.floor(pos);
}

function readResumeMap(
  storage?: StorageLike | null
): Record<string, EpisodeResumeEntry> {
  const store = getBrowserStorage(storage);
  if (!store) return {};
  try {
    const raw = store.getItem(RESUME_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return parsed as Record<string, EpisodeResumeEntry>;
  } catch {
    return {};
  }
}

function writeResumeMap(
  map: Record<string, EpisodeResumeEntry>,
  storage?: StorageLike | null,
  notify = true
): void {
  const store = getBrowserStorage(storage);
  if (!store) return;

  // Enforce capped LRU by updatedAt descending
  const entries = Object.entries(map)
    .sort((a, b) => (b[1]?.updatedAt ?? 0) - (a[1]?.updatedAt ?? 0))
    .slice(0, MAX_RESUME_ENTRIES);

  try {
    store.setItem(RESUME_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
    if (notify && storage === undefined && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(EPISODE_RESUME_CHANGE_EVENT));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function loadAllEpisodeResumes(
  storage?: StorageLike | null
): Record<string, EpisodeResumeEntry> {
  return readResumeMap(storage);
}

export function replaceAllEpisodeResumes(
  map: Record<string, EpisodeResumeEntry>,
  storage?: StorageLike | null
): void {
  writeResumeMap(map, storage, false);
}

export function loadEpisodeResume(
  episodeKey: string,
  storage?: StorageLike | null
): number {
  if (!episodeKey.trim()) return 0;
  const map = readResumeMap(storage);
  return computeResumablePosition(map[episodeKey]);
}

export function saveEpisodeResume(
  episodeKey: string,
  positionSeconds: number,
  durationSeconds: number,
  storage?: StorageLike | null,
  now = Date.now()
): void {
  if (!episodeKey.trim() || !Number.isFinite(positionSeconds)) return;
  const map = readResumeMap(storage);
  const candidate: EpisodeResumeEntry = {
    positionSeconds: Math.max(0, Math.floor(positionSeconds)),
    durationSeconds:
      Number.isFinite(durationSeconds) && durationSeconds > 0
        ? Math.floor(durationSeconds)
        : 0,
    updatedAt: now,
  };

  if (computeResumablePosition(candidate) <= 0) {
    if (episodeKey in map) {
      delete map[episodeKey];
      writeResumeMap(map, storage);
    }
    return;
  }

  map[episodeKey] = candidate;
  writeResumeMap(map, storage);
}

export function clearEpisodeResume(
  episodeKey: string,
  storage?: StorageLike | null
): void {
  if (!episodeKey.trim()) return;
  const map = readResumeMap(storage);
  if (episodeKey in map) {
    delete map[episodeKey];
    writeResumeMap(map, storage);
  }
}

interface StoredSubtitleOffsetEntry {
  offsetSeconds: number;
  updatedAt: number;
}

function readSubtitleOffsetMap(
  storage?: StorageLike | null
): Record<string, StoredSubtitleOffsetEntry> {
  const store = getBrowserStorage(storage);
  if (!store) return {};
  try {
    const raw = store.getItem(SUBTITLE_OFFSET_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return parsed as Record<string, StoredSubtitleOffsetEntry>;
  } catch {
    return {};
  }
}

export function loadEpisodeSubtitleOffset(
  episodeKey: string,
  storage?: StorageLike | null
): number {
  if (!episodeKey.trim()) return 0;
  const entry = readSubtitleOffsetMap(storage)[episodeKey];
  const val = Number(entry?.offsetSeconds);
  if (!Number.isFinite(val)) return 0;
  const clamped = Math.max(-15, Math.min(15, Math.round(val * 20) / 20));
  return Object.is(clamped, -0) ? 0 : clamped;
}

export function saveEpisodeSubtitleOffset(
  episodeKey: string,
  offsetSeconds: number,
  storage?: StorageLike | null,
  now = Date.now()
): void {
  if (!episodeKey.trim() || !Number.isFinite(offsetSeconds)) return;
  const store = getBrowserStorage(storage);
  if (!store) return;

  const map = readSubtitleOffsetMap(storage);
  const rounded = Math.max(-15, Math.min(15, Math.round(offsetSeconds * 20) / 20));
  const clean = Object.is(rounded, -0) ? 0 : rounded;

  if (Math.abs(clean) < 0.01) {
    if (episodeKey in map) {
      delete map[episodeKey];
    }
  } else {
    map[episodeKey] = { offsetSeconds: clean, updatedAt: now };
  }

  const entries = Object.entries(map)
    .sort((a, b) => (b[1]?.updatedAt ?? 0) - (a[1]?.updatedAt ?? 0))
    .slice(0, MAX_SUBTITLE_OFFSET_ENTRIES);

  try {
    store.setItem(
      SUBTITLE_OFFSET_STORAGE_KEY,
      JSON.stringify(Object.fromEntries(entries))
    );
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Converts a standard SubRip (.srt) file into a valid WebVTT (.vtt) string
 * playable directly inside HTML5 <video><track kind="subtitles" /></video>.
 */
export function convertSrtToWebVtt(rawSrt: string): string {
  const cleaned = rawSrt
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();

  if (!cleaned) return 'WEBVTT\n\n';
  if (/^WEBVTT\b/i.test(cleaned)) {
    return `${cleaned}\n`;
  }

  const normalizedTimestamps = cleaned.replace(
    /(\d{1,2}:\d{2}:\d{2}),(\d{3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}),(\d{3})/g,
    '$1.$2 --> $3.$4'
  );

  return `WEBVTT\n\n${normalizedTimestamps}\n`;
}

const LANGUAGE_LABELS: Record<string, string> = {
  jpn: 'Japanese',
  ja: 'Japanese',
  eng: 'English',
  en: 'English',
  por: 'Português',
  pt: 'Português',
  pob: 'Português (BR)',
  spa: 'Español',
  es: 'Español',
  fre: 'Français',
  fra: 'Français',
  ger: 'Deutsch',
  deu: 'Deutsch',
  ita: 'Italiano',
  kor: 'Korean',
  chi: 'Chinese',
  zho: 'Chinese',
  und: 'Original',
};

export function formatMediaTrackLabel(
  track: MediaTrackSummary,
  fallbackIndex: number
): string {
  const langKey = (track.language ?? '').trim().toLowerCase();
  const langLabel = langKey ? LANGUAGE_LABELS[langKey] ?? langKey.toUpperCase() : '';
  const title = (track.title ?? '').trim();

  let primary = '';
  if (title && langLabel && !title.toLowerCase().includes(langLabel.toLowerCase())) {
    primary = `${langLabel} · ${title}`;
  } else if (title) {
    primary = title;
  } else if (langLabel) {
    primary = langLabel;
  } else {
    primary = `Track ${fallbackIndex + 1}`;
  }

  const extras: string[] = [];
  if (track.channels && track.channels >= 6) {
    extras.push('5.1');
  } else if (track.channels === 2) {
    extras.push('2.0');
  }
  if (track.codec && !title.toLowerCase().includes(track.codec.toLowerCase())) {
    extras.push(track.codec.toUpperCase());
  }

  return extras.length > 0 ? `${primary} (${extras.join(' · ')})` : primary;
}

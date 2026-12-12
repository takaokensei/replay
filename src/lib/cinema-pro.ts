import type { AppLocale } from './i18n.ts';
import {
  computeResumablePosition,
  type EpisodeResumeEntry,
  type PlayerPreferences,
  type StorageLike,
  type SubtitleBottomPosition,
  type SubtitleFontFamily,
  type SubtitleFontSize,
  type SubtitleTextColor,
  type SubtitleVisualStyle,
} from './player-prefs.ts';

export type CaptionPresetId =
  | 'apple-classic'
  | 'cinema-glass'
  | 'large-text'
  | 'high-contrast'
  | 'warm-cinema';

export interface CaptionStylePatch {
  subtitleSize: SubtitleFontSize;
  subtitleStyle: SubtitleVisualStyle;
  subtitleFontFamily: SubtitleFontFamily;
  subtitleColor: SubtitleTextColor;
  subtitleBottomPosition: SubtitleBottomPosition;
}

export interface AppleCaptionPreset {
  id: CaptionPresetId;
  labels: Record<AppLocale, string>;
  descriptions: Record<AppLocale, string>;
  patch: CaptionStylePatch;
}

export const APPLE_CAPTION_PRESETS: readonly AppleCaptionPreset[] = [
  {
    id: 'apple-classic',
    labels: {
      'pt-BR': 'Apple Clássico',
      en: 'Apple Classic',
      ja: 'Apple クラシック',
    },
    descriptions: {
      'pt-BR': 'SF Pro branco com sombra sutil',
      en: 'Crisp SF Pro white with soft shadow',
      ja: '柔らかな影付きの標準ホワイト',
    },
    patch: {
      subtitleSize: 'medium',
      subtitleStyle: 'shadow',
      subtitleFontFamily: 'system',
      subtitleColor: 'white',
      subtitleBottomPosition: 'normal',
    },
  },
  {
    id: 'cinema-glass',
    labels: {
      'pt-BR': 'Vidro Cinema',
      en: 'Cinema Glass',
      ja: 'シネマグラス',
    },
    descriptions: {
      'pt-BR': 'Cápsula translúcida estilo Apple TV+',
      en: 'Translucent Apple TV+ glass backdrop',
      ja: '半透明グラス背景のシネマ表示',
    },
    patch: {
      subtitleSize: 'medium',
      subtitleStyle: 'glass',
      subtitleFontFamily: 'cinema',
      subtitleColor: 'white',
      subtitleBottomPosition: 'normal',
    },
  },
  {
    id: 'large-text',
    labels: {
      'pt-BR': 'Texto Grande',
      en: 'Large Text',
      ja: '大きな文字',
    },
    descriptions: {
      'pt-BR': 'Leitura confortável à distância na TV',
      en: 'Easy sofa-distance legibility with crisp edge',
      ja: 'テレビ視聴向けの大きめ縁取り字幕',
    },
    patch: {
      subtitleSize: 'large',
      subtitleStyle: 'outline',
      subtitleFontFamily: 'rounded',
      subtitleColor: 'white',
      subtitleBottomPosition: 'normal',
    },
  },
  {
    id: 'high-contrast',
    labels: {
      'pt-BR': 'Alto Contraste',
      en: 'High Contrast',
      ja: 'ハイコントラスト',
    },
    descriptions: {
      'pt-BR': 'Caixa escura opaca para máxima nitidez',
      en: 'Solid dark matte box for accessibility',
      ja: '視認性重視の不透明ブラック背景',
    },
    patch: {
      subtitleSize: 'large',
      subtitleStyle: 'high-contrast',
      subtitleFontFamily: 'system',
      subtitleColor: 'white',
      subtitleBottomPosition: 'normal',
    },
  },
  {
    id: 'warm-cinema',
    labels: {
      'pt-BR': 'Cinema 35mm',
      en: 'Warm Cinema',
      ja: 'クラシック映画',
    },
    descriptions: {
      'pt-BR': 'Amarelo clássico serifado com contorno',
      en: 'Warm yellow serif with crisp outline',
      ja: '映画館風のクラシックなイエロー明朝',
    },
    patch: {
      subtitleSize: 'medium',
      subtitleStyle: 'outline',
      subtitleFontFamily: 'serif',
      subtitleColor: 'yellow',
      subtitleBottomPosition: 'low',
    },
  },
] as const;

export function getCaptionPresetById(
  presetId: CaptionPresetId
): AppleCaptionPreset {
  return (
    APPLE_CAPTION_PRESETS.find((preset) => preset.id === presetId) ??
    APPLE_CAPTION_PRESETS[0]
  );
}

export function detectActiveCaptionPreset(
  prefs: Pick<
    PlayerPreferences,
    | 'subtitleSize'
    | 'subtitleStyle'
    | 'subtitleFontFamily'
    | 'subtitleColor'
    | 'subtitleBottomPosition'
  >
): CaptionPresetId | null {
  for (const preset of APPLE_CAPTION_PRESETS) {
    const p = preset.patch;
    if (
      prefs.subtitleSize === p.subtitleSize &&
      prefs.subtitleStyle === p.subtitleStyle &&
      prefs.subtitleFontFamily === p.subtitleFontFamily &&
      prefs.subtitleColor === p.subtitleColor &&
      prefs.subtitleBottomPosition === p.subtitleBottomPosition
    ) {
      return preset.id;
    }
  }
  return null;
}

export type CinemaChapterKind =
  | 'cold-open'
  | 'intro'
  | 'episode'
  | 'outro'
  | 'preview'
  | 'custom';

export interface CustomChapterMark {
  id: string;
  title: string;
  startSeconds: number;
  createdAt: number;
}

export interface RawContainerChapter {
  title: string;
  startSeconds: number;
  endSeconds?: number;
}

export interface CinemaChapter {
  id: string;
  kind: CinemaChapterKind;
  title: string;
  startSeconds: number;
  endSeconds: number;
  skippable: boolean;
  isCustom: boolean;
}

const CHAPTER_LABELS: Record<
  Exclude<CinemaChapterKind, 'custom'>,
  Record<AppLocale, string>
> = {
  'cold-open': {
    'pt-BR': 'Prólogo',
    en: 'Cold Open',
    ja: 'アバン',
  },
  intro: {
    'pt-BR': 'Abertura (OP)',
    en: 'Opening (OP)',
    ja: 'オープニング (OP)',
  },
  episode: {
    'pt-BR': 'Episódio principal',
    en: 'Main Episode',
    ja: '本編',
  },
  outro: {
    'pt-BR': 'Encerramento (ED)',
    en: 'Ending (ED)',
    ja: 'エンディング (ED)',
  },
  preview: {
    'pt-BR': 'Prévia do próximo',
    en: 'Next Episode Preview',
    ja: '次回予告',
  },
};

function classifyContainerChapter(title: string): {
  kind: CinemaChapterKind;
  skippable: boolean;
} {
  const clean = title.trim().toLowerCase();
  if (
    /\b(op|opening|intro|abertura|theme song)\b/.test(clean) ||
    clean.includes('オープニング')
  ) {
    return { kind: 'intro', skippable: true };
  }
  if (
    /\b(ed|ending|outro|credits|encerramento)\b/.test(clean) ||
    clean.includes('エンディング')
  ) {
    return { kind: 'outro', skippable: true };
  }
  if (/\b(preview|teaser|pr[ée]via|next episode)\b/.test(clean) || clean.includes('予告')) {
    return { kind: 'preview', skippable: false };
  }
  if (/\b(prologue|cold open|recap|pr[óo]logo|avant)\b/.test(clean) || clean.includes('アバン')) {
    return { kind: 'cold-open', skippable: false };
  }
  return { kind: 'episode', skippable: false };
}

/**
 * Builds deterministic interactive chapters for an episode timeline.
 * Supports real parsed MKV/MP4 container chapters when available, falls back
 * to standard anime episode structure (Cold Open / OP / Main / ED / Preview)
 * for full episodes (>= 15 min) or compact 3-part layout (>= 3 min), and
 * merges user-saved custom scene bookmarks chronologically.
 */
export function buildEpisodeChapters(
  durationSeconds: number,
  locale: AppLocale,
  options?: {
    customMarks?: CustomChapterMark[];
    rawChapters?: RawContainerChapter[];
  }
): CinemaChapter[] {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return [];
  }

  const dur = Math.floor(durationSeconds);
  const baseChapters: CinemaChapter[] = [];

  const validRaw = (options?.rawChapters ?? [])
    .filter(
      (c) =>
        c &&
        typeof c.title === 'string' &&
        c.title.trim().length > 0 &&
        Number.isFinite(c.startSeconds) &&
        c.startSeconds >= 0 &&
        c.startSeconds < dur
    )
    .sort((a, b) => a.startSeconds - b.startSeconds);

  if (validRaw.length >= 2) {
    for (let i = 0; i < validRaw.length; i += 1) {
      const curr = validRaw[i];
      const nextStart = i + 1 < validRaw.length ? validRaw[i + 1].startSeconds : dur;
      const end =
        typeof curr.endSeconds === 'number' &&
        Number.isFinite(curr.endSeconds) &&
        curr.endSeconds > curr.startSeconds
          ? Math.min(dur, Math.floor(curr.endSeconds))
          : Math.floor(nextStart);
      if (end <= curr.startSeconds) continue;
      const meta = classifyContainerChapter(curr.title);
      baseChapters.push({
        id: `container-${i}`,
        kind: meta.kind,
        title: curr.title.trim().slice(0, 64),
        startSeconds: Math.floor(curr.startSeconds),
        endSeconds: end,
        skippable: meta.skippable,
        isCustom: false,
      });
    }
  } else if (dur >= 900) {
    // Standard 20–25 minute anime episode structure
    const opStart = 75;
    const opEnd = 165;
    const edDuration = 90;
    const previewDuration = 15;
    const edStart = Math.max(opEnd + 60, dur - edDuration - previewDuration);
    const edEnd = Math.min(dur, edStart + edDuration);

    baseChapters.push(
      {
        id: 'auto-cold-open',
        kind: 'cold-open',
        title: CHAPTER_LABELS['cold-open'][locale],
        startSeconds: 0,
        endSeconds: opStart,
        skippable: false,
        isCustom: false,
      },
      {
        id: 'auto-intro',
        kind: 'intro',
        title: CHAPTER_LABELS.intro[locale],
        startSeconds: opStart,
        endSeconds: opEnd,
        skippable: true,
        isCustom: false,
      },
      {
        id: 'auto-episode',
        kind: 'episode',
        title: CHAPTER_LABELS.episode[locale],
        startSeconds: opEnd,
        endSeconds: edStart,
        skippable: false,
        isCustom: false,
      },
      {
        id: 'auto-outro',
        kind: 'outro',
        title: CHAPTER_LABELS.outro[locale],
        startSeconds: edStart,
        endSeconds: edEnd,
        skippable: true,
        isCustom: false,
      }
    );

    if (dur - edEnd >= 8) {
      baseChapters.push({
        id: 'auto-preview',
        kind: 'preview',
        title: CHAPTER_LABELS.preview[locale],
        startSeconds: edEnd,
        endSeconds: dur,
        skippable: false,
        isCustom: false,
      });
    }
  } else if (dur >= 180) {
    // Shorter OVA / mini-episode structure
    const opEnd = 85;
    const edStart = Math.max(opEnd + 30, dur - 30);
    baseChapters.push(
      {
        id: 'auto-intro',
        kind: 'intro',
        title: CHAPTER_LABELS.intro[locale],
        startSeconds: 0,
        endSeconds: opEnd,
        skippable: true,
        isCustom: false,
      },
      {
        id: 'auto-episode',
        kind: 'episode',
        title: CHAPTER_LABELS.episode[locale],
        startSeconds: opEnd,
        endSeconds: edStart,
        skippable: false,
        isCustom: false,
      },
      {
        id: 'auto-outro',
        kind: 'outro',
        title: CHAPTER_LABELS.outro[locale],
        startSeconds: edStart,
        endSeconds: dur,
        skippable: true,
        isCustom: false,
      }
    );
  }

  const validMarks = (options?.customMarks ?? [])
    .filter(
      (m) =>
        m &&
        typeof m.id === 'string' &&
        m.id.trim().length > 0 &&
        Number.isFinite(m.startSeconds) &&
        m.startSeconds >= 0 &&
        m.startSeconds < dur
    )
    .map((m) => ({
      id: m.id,
      kind: 'custom' as const,
      title: m.title.trim().slice(0, 64),
      startSeconds: Math.floor(m.startSeconds),
      endSeconds: dur,
      skippable: false,
      isCustom: true,
    }));

  if (validMarks.length === 0) {
    return baseChapters;
  }

  // Merge base chapters and custom scene marks in chronological order.
  // Custom marks get bounded endSeconds up to the next chapter start without
  // breaking OP/ED skip boundaries.
  const combined = [...baseChapters, ...validMarks].sort((a, b) => {
    if (a.startSeconds !== b.startSeconds) {
      return a.startSeconds - b.startSeconds;
    }
    return a.isCustom === b.isCustom ? 0 : a.isCustom ? 1 : -1;
  });

  return combined.map((ch, idx) => {
    if (!ch.isCustom) return ch;
    const nextStart =
      idx + 1 < combined.length ? combined[idx + 1].startSeconds : dur;
    return {
      ...ch,
      endSeconds: Math.max(ch.startSeconds + 1, nextStart),
    };
  });
}

export function getActiveChapter(
  chapters: readonly CinemaChapter[],
  currentTime: number
): CinemaChapter | null {
  if (!Number.isFinite(currentTime) || chapters.length === 0) return null;
  const t = Math.max(0, currentTime);

  // Prefer the latest chapter whose startSeconds <= t (so a custom bookmark
  // inside Main Episode becomes active once reached).
  let active: CinemaChapter | null = null;
  for (const ch of chapters) {
    if (t >= ch.startSeconds && t < ch.endSeconds) {
      active = ch;
    }
  }
  if (active) return active;

  // Fallback for exact end-of-video boundary
  const last = chapters[chapters.length - 1];
  if (last && t >= last.startSeconds) return last;
  return chapters[0] ?? null;
}

export function findNextChapter(
  chapters: readonly CinemaChapter[],
  currentTime: number
): CinemaChapter | null {
  if (!Number.isFinite(currentTime) || chapters.length === 0) return null;
  for (const ch of chapters) {
    if (ch.startSeconds > currentTime + 0.5) {
      return ch;
    }
  }
  return null;
}

/**
 * AVPlayer / Apple Music chapter-back rule:
 * If more than 3.5 seconds into the current chapter, jump back to the start of
 * the current chapter; otherwise jump to the previous chapter.
 */
export function findPreviousChapter(
  chapters: readonly CinemaChapter[],
  currentTime: number
): CinemaChapter | null {
  if (!Number.isFinite(currentTime) || chapters.length === 0) return null;
  const active = getActiveChapter(chapters, currentTime);
  if (!active) return chapters[0] ?? null;

  if (currentTime - active.startSeconds > 3.5) {
    return active;
  }

  const idx = chapters.findIndex((c) => c.id === active.id);
  if (idx > 0) {
    return chapters[idx - 1];
  }
  return chapters[0] ?? null;
}

export function getSkippableChapter(
  chapters: readonly CinemaChapter[],
  currentTime: number,
  dismissedIds: ReadonlySet<string> | readonly string[] = []
): CinemaChapter | null {
  if (!Number.isFinite(currentTime) || chapters.length === 0) return null;
  const dismissed =
    dismissedIds instanceof Set ? dismissedIds : new Set(dismissedIds);

  for (const ch of chapters) {
    if (!ch.skippable || dismissed.has(ch.id)) continue;
    if (currentTime >= ch.startSeconds && currentTime < ch.endSeconds - 2) {
      return ch;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Per-Episode Custom Scene Bookmarks (Local Persistence)
// ---------------------------------------------------------------------------

const CUSTOM_CHAPTERS_STORAGE_KEY = 'replay:cinema-chapters:v1';
const MAX_MARKS_PER_EPISODE = 12;
const MAX_TRACKED_CHAPTER_EPISODES = 80;

function getBrowserStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function readAllCustomChapterMarks(
  storage?: StorageLike | null
): Record<string, CustomChapterMark[]> {
  const store = getBrowserStorage(storage);
  if (!store) return {};
  try {
    const raw = store.getItem(CUSTOM_CHAPTERS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return parsed as Record<string, CustomChapterMark[]>;
  } catch {
    return {};
  }
}

function writeAllCustomChapterMarks(
  map: Record<string, CustomChapterMark[]>,
  storage?: StorageLike | null
): void {
  const store = getBrowserStorage(storage);
  if (!store) return;

  const entries = Object.entries(map)
    .filter(([, marks]) => Array.isArray(marks) && marks.length > 0)
    .sort((a, b) => {
      const aLatest = Math.max(...a[1].map((m) => m.createdAt || 0), 0);
      const bLatest = Math.max(...b[1].map((m) => m.createdAt || 0), 0);
      return bLatest - aLatest;
    })
    .slice(0, MAX_TRACKED_CHAPTER_EPISODES);

  try {
    store.setItem(
      CUSTOM_CHAPTERS_STORAGE_KEY,
      JSON.stringify(Object.fromEntries(entries))
    );
  } catch {
    // Ignore quota errors
  }
}

export function loadCustomChapterMarks(
  episodeKey: string,
  storage?: StorageLike | null
): CustomChapterMark[] {
  if (!episodeKey.trim()) return [];
  const all = readAllCustomChapterMarks(storage);
  const list = all[episodeKey];
  if (!Array.isArray(list)) return [];
  return list
    .filter(
      (m) =>
        m &&
        typeof m.id === 'string' &&
        typeof m.title === 'string' &&
        Number.isFinite(m.startSeconds) &&
        m.startSeconds >= 0
    )
    .sort((a, b) => a.startSeconds - b.startSeconds);
}

export function addCustomChapterMark(
  episodeKey: string,
  startSeconds: number,
  title: string,
  storage?: StorageLike | null,
  now = Date.now()
): CustomChapterMark[] {
  if (!episodeKey.trim() || !Number.isFinite(startSeconds) || startSeconds < 0) {
    return [];
  }
  const cleanSecond = Math.floor(startSeconds);
  const cleanTitle = title.trim().slice(0, 64) || 'Cena marcada';
  const all = readAllCustomChapterMarks(storage);
  const existing = loadCustomChapterMarks(episodeKey, storage);

  // Replace if another custom mark exists within 3 seconds of the same timestamp
  const filtered = existing.filter(
    (m) => Math.abs(m.startSeconds - cleanSecond) > 3
  );
  const nextMark: CustomChapterMark = {
    id: `mark-${cleanSecond}-${now}`,
    title: cleanTitle,
    startSeconds: cleanSecond,
    createdAt: now,
  };

  const next = [...filtered, nextMark]
    .sort((a, b) => a.startSeconds - b.startSeconds)
    .slice(0, MAX_MARKS_PER_EPISODE);

  all[episodeKey] = next;
  writeAllCustomChapterMarks(all, storage);
  return next;
}

export function removeCustomChapterMark(
  episodeKey: string,
  markId: string,
  storage?: StorageLike | null
): CustomChapterMark[] {
  if (!episodeKey.trim() || !markId.trim()) return [];
  const all = readAllCustomChapterMarks(storage);
  const next = loadCustomChapterMarks(episodeKey, storage).filter(
    (m) => m.id !== markId
  );
  if (next.length === 0) {
    delete all[episodeKey];
  } else {
    all[episodeKey] = next;
  }
  writeAllCustomChapterMarks(all, storage);
  return next;
}

// ---------------------------------------------------------------------------
// Cross-Device Episode Resume Sync (Bounded & Conflict-Free)
// ---------------------------------------------------------------------------

export const MAX_CLOUD_EPISODE_RESUMES = 80;

export function sanitizeEpisodeResumeMap(
  raw: unknown,
  maxEntries = MAX_CLOUD_EPISODE_RESUMES
): Record<string, EpisodeResumeEntry> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const validEntries: Array<[string, EpisodeResumeEntry]> = [];
  for (const [rawKey, rawVal] of Object.entries(raw as Record<string, unknown>)) {
    const key = rawKey.trim().slice(0, 160);
    if (!key || !rawVal || typeof rawVal !== 'object') continue;
    const obj = rawVal as Record<string, unknown>;
    const positionSeconds = Math.floor(Number(obj.positionSeconds));
    const durationSeconds = Math.floor(Number(obj.durationSeconds));
    const updatedAt = Math.floor(Number(obj.updatedAt));
    if (
      !Number.isFinite(positionSeconds) ||
      !Number.isFinite(durationSeconds) ||
      !Number.isFinite(updatedAt) ||
      updatedAt <= 0
    ) {
      continue;
    }
    const candidate: EpisodeResumeEntry = {
      positionSeconds: Math.max(0, positionSeconds),
      durationSeconds: Math.max(0, durationSeconds),
      updatedAt,
    };
    if (computeResumablePosition(candidate) <= 0) continue;
    validEntries.push([key, candidate]);
  }

  validEntries.sort((a, b) => b[1].updatedAt - a[1].updatedAt);
  return Object.fromEntries(validEntries.slice(0, maxEntries));
}

/**
 * Conflict-free cross-device resume merge: for each episode key, keeps the
 * entry with the newest `updatedAt` timestamp and caps to MAX_CLOUD_EPISODE_RESUMES.
 */
export function mergeEpisodeResumeMaps(
  cloud: Record<string, EpisodeResumeEntry> | undefined,
  local: Record<string, EpisodeResumeEntry> | undefined,
  maxEntries = MAX_CLOUD_EPISODE_RESUMES
): Record<string, EpisodeResumeEntry> {
  const safeCloud = sanitizeEpisodeResumeMap(cloud ?? {}, maxEntries * 2);
  const safeLocal = sanitizeEpisodeResumeMap(local ?? {}, maxEntries * 2);
  const merged: Record<string, EpisodeResumeEntry> = { ...safeLocal };

  for (const [key, cloudEntry] of Object.entries(safeCloud)) {
    const localEntry = merged[key];
    if (!localEntry || cloudEntry.updatedAt > localEntry.updatedAt) {
      merged[key] = cloudEntry;
    }
  }

  return sanitizeEpisodeResumeMap(merged, maxEntries);
}

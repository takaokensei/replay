import type { MediaType } from './games-logic.ts';
import type { AppLocale } from './i18n.ts';
import type {
  PlayerPreferences,
  StorageLike,
  SubtitleBottomPosition,
  SubtitleFontFamily,
  SubtitleFontSize,
  SubtitleTextColor,
  SubtitleVisualStyle,
} from './player-prefs.ts';

export const ONBOARDING_VERSION = 1;

export type PreferredMediaHome = 'anime' | 'game' | 'both';
export type PreferredAudioLanguage = 'auto' | 'jpn' | 'por' | 'eng';
export type PreferredSubtitleLanguage = 'auto' | 'por' | 'eng' | 'jpn' | 'off';
export type SubtitleTranslationMode = 'smart' | 'fast' | 'off';
export type PacingPreference = 'any' | 'short' | 'long';

export const TASTE_VIBE_IDS = [
  'psychological',
  'fantasy',
  'scifi',
  'sliceOfLife',
  'thriller',
  'action',
  'romance',
  'narrativeRpg',
  'indie',
  'roguelike',
] as const;

export type TasteVibeId = (typeof TASTE_VIBE_IDS)[number];

export interface UserTasteProfileSeed {
  favoriteVibes: TasteVibeId[];
  pacingPreference: PacingPreference;
  avoidSpoilers: boolean;
}

export interface OnboardingState {
  completed: boolean;
  version: number;
  completedAt: string | null;
  preferredMediaHome: PreferredMediaHome;
  tasteProfile: UserTasteProfileSeed;
}

export interface OnboardingDraft {
  locale: AppLocale;
  preferredMediaHome: PreferredMediaHome;
  preferredAudioLang: PreferredAudioLanguage;
  preferredSubtitleLang: PreferredSubtitleLanguage;
  autoTranslateSubtitles: boolean;
  subtitleTranslationMode: SubtitleTranslationMode;
  subtitleStyle: SubtitleVisualStyle;
  subtitleSize: SubtitleFontSize;
  subtitleFontFamily: SubtitleFontFamily;
  subtitleColor: SubtitleTextColor;
  subtitleBottomPosition: SubtitleBottomPosition;
  tasteProfile: UserTasteProfileSeed;
  /** Strictly false by default (local-first private). Opt-in before starting. */
  communityEnabled?: boolean;
}

const ONBOARDING_STORAGE_KEY = 'replay:onboarding:v1';

export const DEFAULT_TASTE_PROFILE: UserTasteProfileSeed = {
  favoriteVibes: [],
  pacingPreference: 'any',
  avoidSpoilers: true,
};

export const DEFAULT_ONBOARDING_STATE: OnboardingState = {
  completed: false,
  version: ONBOARDING_VERSION,
  completedAt: null,
  preferredMediaHome: 'anime',
  tasteProfile: { ...DEFAULT_TASTE_PROFILE },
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

function getOnboardingStorageKey(profileId?: string): string {
  const clean = profileId?.trim();
  if (!clean || clean === 'profile-default') return ONBOARDING_STORAGE_KEY;
  return `${ONBOARDING_STORAGE_KEY}:${clean}`;
}

export function sanitizeTasteProfile(raw: unknown): UserTasteProfileSeed {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_TASTE_PROFILE };
  }
  const obj = raw as Record<string, unknown>;
  const validVibes = Array.isArray(obj.favoriteVibes)
    ? Array.from(
        new Set(
          obj.favoriteVibes.filter(
            (v): v is TasteVibeId =>
              typeof v === 'string' &&
              (TASTE_VIBE_IDS as readonly string[]).includes(v)
          )
        )
      ).slice(0, 6)
    : [];

  const rawPacing = typeof obj.pacingPreference === 'string' ? obj.pacingPreference : '';
  const pacingPreference: PacingPreference =
    rawPacing === 'short' || rawPacing === 'long' || rawPacing === 'any'
      ? rawPacing
      : 'any';

  return {
    favoriteVibes: validVibes,
    pacingPreference,
    avoidSpoilers:
      typeof obj.avoidSpoilers === 'boolean'
        ? obj.avoidSpoilers
        : DEFAULT_TASTE_PROFILE.avoidSpoilers,
  };
}

export function sanitizeOnboardingState(raw: unknown): OnboardingState {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_ONBOARDING_STATE,
      tasteProfile: { ...DEFAULT_TASTE_PROFILE },
    };
  }
  const obj = raw as Record<string, unknown>;
  const rawHome = typeof obj.preferredMediaHome === 'string' ? obj.preferredMediaHome : '';
  const preferredMediaHome: PreferredMediaHome =
    rawHome === 'anime' || rawHome === 'game' || rawHome === 'both'
      ? rawHome
      : 'anime';

  return {
    completed: Boolean(obj.completed),
    version:
      typeof obj.version === 'number' && Number.isFinite(obj.version)
        ? obj.version
        : ONBOARDING_VERSION,
    completedAt:
      typeof obj.completedAt === 'string' && obj.completedAt.trim()
        ? obj.completedAt.trim().slice(0, 40)
        : null,
    preferredMediaHome,
    tasteProfile: sanitizeTasteProfile(obj.tasteProfile),
  };
}

export function loadOnboardingState(
  storage?: StorageLike | null,
  profileId?: string
): OnboardingState {
  const store = getBrowserStorage(storage);
  if (!store) {
    return {
      ...DEFAULT_ONBOARDING_STATE,
      tasteProfile: { ...DEFAULT_TASTE_PROFILE },
    };
  }
  try {
    const key = getOnboardingStorageKey(profileId);
    const raw =
      store.getItem(key) ??
      (key !== ONBOARDING_STORAGE_KEY ? store.getItem(ONBOARDING_STORAGE_KEY) : null);
    if (!raw) {
      return {
        ...DEFAULT_ONBOARDING_STATE,
        tasteProfile: { ...DEFAULT_TASTE_PROFILE },
      };
    }
    return sanitizeOnboardingState(JSON.parse(raw));
  } catch {
    return {
      ...DEFAULT_ONBOARDING_STATE,
      tasteProfile: { ...DEFAULT_TASTE_PROFILE },
    };
  }
}

export function saveOnboardingState(
  patch: Partial<OnboardingState>,
  storage?: StorageLike | null,
  profileId?: string
): OnboardingState {
  const current = loadOnboardingState(storage, profileId);
  const next = sanitizeOnboardingState({
    ...current,
    ...patch,
    tasteProfile: patch.tasteProfile
      ? { ...current.tasteProfile, ...patch.tasteProfile }
      : current.tasteProfile,
  });
  const store = getBrowserStorage(storage);
  if (store) {
    try {
      store.setItem(getOnboardingStorageKey(profileId), JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}

export function markOnboardingCompleted(
  input: {
    preferredMediaHome: PreferredMediaHome;
    tasteProfile: UserTasteProfileSeed;
  },
  storage?: StorageLike | null,
  profileId?: string,
  nowIso = new Date().toISOString()
): OnboardingState {
  return saveOnboardingState(
    {
      completed: true,
      version: ONBOARDING_VERSION,
      completedAt: nowIso,
      preferredMediaHome: input.preferredMediaHome,
      tasteProfile: sanitizeTasteProfile(input.tasteProfile),
    },
    storage,
    profileId
  );
}

/**
 * Determines whether the first-run onboarding assistant should open automatically.
 * - `?onboarding=1` forces it open (useful for testing or deep links).
 * - `?autostart=1` always skips directly into the main library.
 * - Otherwise opens once for brand-new users who have not yet completed onboarding.
 */
export function shouldShowFirstRunOnboarding(
  storage?: StorageLike | null,
  search = '',
  profileId?: string
): boolean {
  const params = new URLSearchParams(search);
  if (params.get('onboarding') === '1') return true;
  if (params.get('autostart') === '1') return false;
  const state = loadOnboardingState(storage, profileId);
  return !state.completed;
}

export function mapLocaleToDefaultSubtitleLang(
  locale: AppLocale
): PreferredSubtitleLanguage {
  if (locale === 'pt-BR') return 'por';
  if (locale === 'ja') return 'jpn';
  return 'eng';
}

export function resolvePreferredMediaType(
  home: PreferredMediaHome,
  current: MediaType
): MediaType {
  if (home === 'anime') return 'anime';
  if (home === 'game') return 'game';
  return current;
}

/**
 * Maps a user's preferred subtitle language preference into normalized
 * track-matching tokens used by AnimeCinemaPlayer for auto-selection.
 */
export function resolveSubtitleMatchTokens(
  preferredSubtitleLang: string,
  appLocale: AppLocale
): string[] {
  const normalized = preferredSubtitleLang.trim().toLowerCase();
  if (normalized === 'off') return [];
  if (normalized === 'por' || normalized === 'pt' || normalized === 'pt-br' || normalized === 'pob') {
    return ['pob', 'pt-br', 'pt_br', 'por', 'pt', 'português', 'portuguese'];
  }
  if (normalized === 'eng' || normalized === 'en' || normalized === 'en-us') {
    return ['eng', 'en-us', 'en', 'english'];
  }
  if (normalized === 'jpn' || normalized === 'ja' || normalized === 'ja-jp') {
    return ['jpn', 'ja-jp', 'ja', 'japanese', '日本語'];
  }
  if (normalized !== 'auto' && normalized.length > 0) {
    return [normalized];
  }
  if (appLocale === 'pt-BR') {
    return ['pob', 'pt-br', 'por', 'pt', 'português', 'eng', 'en'];
  }
  if (appLocale === 'ja') {
    return ['jpn', 'ja', 'japanese', 'eng', 'en'];
  }
  return ['eng', 'en', 'english', 'por', 'pt'];
}

export function buildPlayerPrefsPatchFromOnboarding(
  draft: OnboardingDraft
): Partial<PlayerPreferences> {
  return {
    preferredAudioLang: draft.preferredAudioLang,
    preferredSubtitleLang: draft.preferredSubtitleLang,
    autoTranslateSubtitles:
      draft.preferredSubtitleLang === 'off' ? false : draft.autoTranslateSubtitles,
    subtitleTranslationMode:
      draft.preferredSubtitleLang === 'off' || !draft.autoTranslateSubtitles
        ? 'off'
        : draft.subtitleTranslationMode,
    subtitleStyle: draft.subtitleStyle,
    subtitleSize: draft.subtitleSize,
    subtitleFontFamily: draft.subtitleFontFamily,
    subtitleColor: draft.subtitleColor,
    subtitleBottomPosition: draft.subtitleBottomPosition,
  };
}

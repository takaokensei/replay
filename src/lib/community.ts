import type { StorageLike } from './player-prefs.ts';
import type { GameItem } from './games-logic.ts';
import type { LinkedDriveSource } from './google-drive.ts';
import { extractMalIdFromExternalId } from './anime-details-cache.ts';

export type CommunityMode = 'local' | 'community';
export type AnimeGiftStatus = 'pending' | 'opened' | 'accepted' | 'declined';

export interface CommunityPreference {
  /** Strictly false by default — REPLAY is local-first & private until opted in. */
  enabled: boolean;
  handle: string;
  bio: string;
}

export interface CommunityProfile {
  uid: string;
  handle: string;
  displayName: string;
  bio: string;
  avatarUrl: string;
  accentPreset: string;
  favoriteAnimeTitles: string[];
  animeCount: number;
  gamesCount: number;
  episodesWatched: number;
  isPublic: boolean;
  createdAt?: string;
  updatedAt?: string;
  isDemo?: boolean;
}

export interface AnimeReview {
  id: string;
  animeKey: string;
  animeTitle: string;
  animeCoverUrl: string;
  authorUid: string;
  authorHandle: string;
  authorName: string;
  authorAvatarUrl: string;
  /** 1..10 MAL-style score, or 0 for a general comment without numeric rating */
  rating: number;
  body: string;
  spoiler: boolean;
  /** 0 for series-wide review, > 0 for specific episode comment */
  episodeNumber: number;
  isPublic: boolean;
  createdAt: string;
  updatedAt: string;
  isDemo?: boolean;
}

export interface AnimeGift {
  id: string;
  animeKey: string;
  animeTitle: string;
  animeCoverUrl: string;
  malId: number;
  driveFolderId: string;
  driveFolderName: string;
  driveKind: 'folder' | 'video';
  driveMimeType: string;
  episodeCount: number;
  personalNote: string;
  senderUid: string;
  senderHandle: string;
  senderName: string;
  recipientUid: string;
  recipientHandle: string;
  status: AnimeGiftStatus;
  createdAt: string;
  updatedAt: string;
  isDemo?: boolean;
}

export const DEFAULT_COMMUNITY_PREFERENCE: CommunityPreference = {
  enabled: false,
  handle: '',
  bio: '',
};

const COMMUNITY_PREF_STORAGE_KEY = 'replay:community-pref:v1';
const LOCAL_COMMUNITY_REVIEWS_KEY = 'replay:community-local-reviews:v1';
const LOCAL_COMMUNITY_GIFTS_KEY = 'replay:community-local-gifts:v1';

const HANDLE_REGEX = /^[a-z0-9_]{3,32}$/;
const DOC_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

function getStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function getScopedKey(base: string, profileId?: string): string {
  const clean = profileId?.trim();
  if (!clean || clean === 'profile-default') return base;
  return `${base}:${clean}`;
}

/**
 * Normalizes any display name or raw handle into a Firestore-safe lowercase
 * handle matching `^[a-z0-9_]{3,32}$`.
 */
export function sanitizeCommunityHandle(raw: string, fallbackSeed = 'collector'): string {
  const cleaned = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);

  if (HANDLE_REGEX.test(cleaned)) {
    return cleaned;
  }

  const seed = fallbackSeed
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');

  const combined = `${cleaned || seed || 'replay'}_member`.slice(0, 32);
  return HANDLE_REGEX.test(combined) ? combined : 'replay_member';
}

export function isValidCommunityHandle(handle: string): boolean {
  return HANDLE_REGEX.test(handle);
}

export function sanitizeCommunityPreference(raw: unknown): CommunityPreference {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_COMMUNITY_PREFERENCE };
  }
  const obj = raw as Record<string, unknown>;
  const enabled = obj.enabled === true;
  const rawHandle = typeof obj.handle === 'string' ? obj.handle.trim() : '';
  const handle = rawHandle ? sanitizeCommunityHandle(rawHandle) : '';
  const bio = typeof obj.bio === 'string' ? obj.bio.trim().slice(0, 240) : '';
  return { enabled, handle, bio };
}

export function loadCommunityPreference(
  storage?: StorageLike | null,
  profileId?: string
): CommunityPreference {
  const store = getStorage(storage);
  if (!store) return { ...DEFAULT_COMMUNITY_PREFERENCE };
  try {
    const raw = store.getItem(getScopedKey(COMMUNITY_PREF_STORAGE_KEY, profileId));
    if (!raw) return { ...DEFAULT_COMMUNITY_PREFERENCE };
    return sanitizeCommunityPreference(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_COMMUNITY_PREFERENCE };
  }
}

export function saveCommunityPreference(
  patch: Partial<CommunityPreference>,
  storage?: StorageLike | null,
  profileId?: string
): CommunityPreference {
  const current = loadCommunityPreference(storage, profileId);
  const next = sanitizeCommunityPreference({ ...current, ...patch });
  const store = getStorage(storage);
  if (store) {
    try {
      store.setItem(
        getScopedKey(COMMUNITY_PREF_STORAGE_KEY, profileId),
        JSON.stringify(next)
      );
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}

export function buildAnimeCommunityKey(
  item: Pick<GameItem, 'id' | 'externalId' | 'title'>
): string {
  const rawMalId = extractMalIdFromExternalId(item.externalId);
  const malId = rawMalId ? Number.parseInt(String(rawMalId), 10) : 0;
  if (Number.isFinite(malId) && malId > 0) {
    return `mal-${malId}`;
  }
  if (item.externalId && DOC_ID_REGEX.test(item.externalId)) {
    return item.externalId.slice(0, 80);
  }
  const slug = item.title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return slug ? `anime-${slug}` : `anime-${item.id}`;
}

export function sanitizeHttpsMediaUrl(url: string | null | undefined): string {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed.slice(0, 1200);
  }
  return '';
}

export function validateAnimeReviewDraft(input: {
  animeKey: string;
  animeTitle: string;
  body: string;
  rating: number;
  episodeNumber?: number;
  spoiler?: boolean;
}): { ok: true } | { ok: false; reason: 'empty_body' | 'too_long' | 'invalid_rating' | 'invalid_anime' } {
  const key = input.animeKey.trim();
  const title = input.animeTitle.trim();
  if (!key || key.length > 80 || !title || title.length > 160) {
    return { ok: false, reason: 'invalid_anime' };
  }
  const body = input.body.trim();
  if (body.length < 1) {
    return { ok: false, reason: 'empty_body' };
  }
  if (body.length > 1500) {
    return { ok: false, reason: 'too_long' };
  }
  if (!Number.isInteger(input.rating) || input.rating < 0 || input.rating > 10) {
    return { ok: false, reason: 'invalid_rating' };
  }
  return { ok: true };
}

export function validateAnimeGiftDraft(input: {
  senderUid: string;
  recipientUid: string;
  recipientHandle: string;
  animeKey: string;
  animeTitle: string;
  driveFolderId: string;
  driveFolderName: string;
  personalNote: string;
}):
  | { ok: true }
  | {
      ok: false;
      reason:
        | 'self_gift'
        | 'missing_recipient'
        | 'missing_drive_source'
        | 'note_too_long'
        | 'invalid_anime';
    } {
  if (!input.recipientUid.trim() || !isValidCommunityHandle(input.recipientHandle)) {
    return { ok: false, reason: 'missing_recipient' };
  }
  if (input.senderUid.trim() && input.senderUid.trim() === input.recipientUid.trim()) {
    return { ok: false, reason: 'self_gift' };
  }
  if (!input.animeKey.trim() || !input.animeTitle.trim()) {
    return { ok: false, reason: 'invalid_anime' };
  }
  if (!input.driveFolderId.trim() || !input.driveFolderName.trim()) {
    return { ok: false, reason: 'missing_drive_source' };
  }
  if (input.personalNote.trim().length > 320) {
    return { ok: false, reason: 'note_too_long' };
  }
  return { ok: true };
}

/**
 * Mirrors `isValidGiftTransition` in `firestore.rules` verbatim.
 * Terminal states (`accepted`, `declined`) cannot transition further.
 */
export function canTransitionGiftStatus(
  currentStatus: AnimeGiftStatus,
  nextStatus: AnimeGiftStatus
): boolean {
  if (currentStatus === 'pending') {
    return (
      nextStatus === 'opened' ||
      nextStatus === 'accepted' ||
      nextStatus === 'declined'
    );
  }
  if (currentStatus === 'opened') {
    return nextStatus === 'accepted' || nextStatus === 'declined';
  }
  return false;
}

/**
 * Converts a single accepted AnimeGift into a strictly scoped LinkedDriveSource
 * granting access ONLY to that gifted anime's Drive folder or movie file.
 */
export function buildLinkedDriveSourceFromGift(
  gift: Pick<AnimeGift, 'driveFolderId' | 'driveFolderName' | 'driveKind' | 'driveMimeType'>,
  nowIso = new Date().toISOString()
): LinkedDriveSource {
  return {
    id: gift.driveFolderId.trim().slice(0, 160),
    name: gift.driveFolderName.trim().slice(0, 200),
    kind: gift.driveKind === 'video' ? 'video' : 'folder',
    mimeType:
      gift.driveMimeType.trim().slice(0, 120) ||
      (gift.driveKind === 'video'
        ? 'video/x-matroska'
        : 'application/vnd.google-apps.folder'),
    linkedAt: nowIso,
  };
}

export function buildDriveShareUrl(
  driveId: string,
  kind: 'folder' | 'video' = 'folder'
): string {
  const safeId = encodeURIComponent(driveId.trim());
  return kind === 'video'
    ? `https://drive.google.com/file/d/${safeId}/view?usp=sharing`
    : `https://drive.google.com/drive/folders/${safeId}?usp=sharing`;
}

export function generateCommunityDocId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'doc';
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  return `${cleanPrefix}_${rand}`.slice(0, 80);
}

/**
 * Deterministic preview fixtures used when exploring opt-in Community mode
 * offline/signed-out or via `?giftPreview=1`, clearly marked with `isDemo: true`.
 */
export function buildPreviewCommunityProfiles(): CommunityProfile[] {
  return [
    {
      uid: 'demo_hana_k',
      handle: 'hana_cinema',
      displayName: 'Hana Kobayashi',
      bio: 'Colecionando filmes da Kyoto Animation, seinen contemplativos e trilhas sonoras lossless.',
      avatarUrl: '',
      accentPreset: 'graphite',
      favoriteAnimeTitles: [
        'Frieren: Beyond Journey’s End',
        'Bakemonogatari',
        'Violet Evergarden',
      ],
      animeCount: 142,
      gamesCount: 38,
      episodesWatched: 2410,
      isPublic: true,
      updatedAt: '2026-12-20T18:30:00.000Z',
      isDemo: true,
    },
    {
      uid: 'demo_lucas_m',
      handle: 'lucas_archive',
      displayName: 'Lucas M.',
      bio: 'Arquivista de BD-Remux no Drive. Sempre revisando clássicos de ficção científica dos anos 90 e 2000.',
      avatarUrl: '',
      accentPreset: 'slate',
      favoriteAnimeTitles: [
        'Steins;Gate',
        'Cowboy Bebop',
        'Monster',
        'Vinland Saga',
      ],
      animeCount: 214,
      gamesCount: 96,
      episodesWatched: 3890,
      isPublic: true,
      updatedAt: '2026-12-22T21:15:00.000Z',
      isDemo: true,
    },
    {
      uid: 'demo_ren_t',
      handle: 'ren_takahashi',
      displayName: 'Ren Takahashi',
      bio: 'RPGs táticos no fim de semana e episódios com legenda limpa em tela cheia.',
      avatarUrl: '',
      accentPreset: 'stone',
      favoriteAnimeTitles: ['Ping Pong the Animation', 'Odd Taxi', 'Mushishi'],
      animeCount: 89,
      gamesCount: 124,
      episodesWatched: 1320,
      isPublic: true,
      updatedAt: '2026-12-24T14:00:00.000Z',
      isDemo: true,
    },
  ];
}

export function buildPreviewCommunityReviews(): AnimeReview[] {
  return [
    {
      id: 'demo_rev_frieren',
      animeKey: 'mal-52991',
      animeTitle: 'Sousou no Frieren',
      animeCoverUrl: '',
      authorUid: 'demo_hana_k',
      authorHandle: 'hana_cinema',
      authorName: 'Hana Kobayashi',
      authorAvatarUrl: '',
      rating: 10,
      body: 'A direção respira com calma rara. Cada episódio transforma pequenas memórias em peso emocional real sem nunca apressar a cena.',
      spoiler: false,
      episodeNumber: 0,
      isPublic: true,
      createdAt: '2026-12-21T20:10:00.000Z',
      updatedAt: '2026-12-21T20:10:00.000Z',
      isDemo: true,
    },
    {
      id: 'demo_rev_bake',
      animeKey: 'mal-5081',
      animeTitle: 'Bakemonogatari',
      animeCoverUrl: '',
      authorUid: 'demo_lucas_m',
      authorHandle: 'lucas_archive',
      authorName: 'Lucas M.',
      authorAvatarUrl: '',
      rating: 9,
      body: 'Tipografia, cortes rápidos e diálogos afiados. No episódio 3 o arco da Mayoi já mostra como a série mistura humor seco com melancolia.',
      spoiler: false,
      episodeNumber: 3,
      isPublic: true,
      createdAt: '2026-12-23T19:45:00.000Z',
      updatedAt: '2026-12-23T19:45:00.000Z',
      isDemo: true,
    },
  ];
}

export function buildPreviewReceivedGift(
  recipientUid = 'local_preview_user',
  recipientHandle = 'voce',
  featuredAnime?: Pick<GameItem, 'id' | 'externalId' | 'title' | 'coverUrl' | 'totalEpisodes'> | null
): AnimeGift {
  const title = featuredAnime?.title || 'Sousou no Frieren';
  const animeKey = featuredAnime
    ? buildAnimeCommunityKey(featuredAnime)
    : 'mal-52991';
  const rawMalId = featuredAnime
    ? extractMalIdFromExternalId(featuredAnime.externalId)
    : null;
  const parsedMalId = rawMalId ? Number.parseInt(String(rawMalId), 10) : 0;
  const malId = Number.isFinite(parsedMalId) && parsedMalId > 0 ? parsedMalId : 52991;

  return {
    id: 'demo_gift_frieren',
    animeKey,
    animeTitle: title,
    animeCoverUrl: featuredAnime?.coverUrl ?? '',
    malId,
    driveFolderId: 'demo-shared-folder-frieren-bd',
    driveFolderName: `${title} [BD 1080p Dual-Audio]`,
    driveKind: 'folder',
    driveMimeType: 'application/vnd.google-apps.folder',
    episodeCount: featuredAnime?.totalEpisodes ?? 28,
    personalNote:
      'Separei minha pasta completa em 1080p com legendas limpas só desse anime para você assistir no Cinema Player. Aproveite cada episódio!',
    senderUid: 'demo_hana_k',
    senderHandle: 'hana_cinema',
    senderName: 'Hana Kobayashi',
    recipientUid,
    recipientHandle: sanitizeCommunityHandle(recipientHandle, 'voce'),
    status: 'pending',
    createdAt: '2026-12-25T16:00:00.000Z',
    updatedAt: '2026-12-25T16:00:00.000Z',
    isDemo: true,
  };
}

export function loadLocalCommunityReviews(
  storage?: StorageLike | null,
  profileId?: string
): AnimeReview[] {
  const store = getStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(getScopedKey(LOCAL_COMMUNITY_REVIEWS_KEY, profileId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AnimeReview[]).slice(0, 80) : [];
  } catch {
    return [];
  }
}

export function saveLocalCommunityReviews(
  reviews: AnimeReview[],
  storage?: StorageLike | null,
  profileId?: string
): void {
  const store = getStorage(storage);
  if (!store) return;
  try {
    store.setItem(
      getScopedKey(LOCAL_COMMUNITY_REVIEWS_KEY, profileId),
      JSON.stringify(reviews.slice(0, 80))
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalCommunityGifts(
  storage?: StorageLike | null,
  profileId?: string
): AnimeGift[] {
  const store = getStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(getScopedKey(LOCAL_COMMUNITY_GIFTS_KEY, profileId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AnimeGift[]).slice(0, 50) : [];
  } catch {
    return [];
  }
}

export function saveLocalCommunityGifts(
  gifts: AnimeGift[],
  storage?: StorageLike | null,
  profileId?: string
): void {
  const store = getStorage(storage);
  if (!store) return;
  try {
    store.setItem(
      getScopedKey(LOCAL_COMMUNITY_GIFTS_KEY, profileId),
      JSON.stringify(gifts.slice(0, 50))
    );
  } catch {
    // Ignore storage quota errors
  }
}

export interface CommunityDeepLink {
  open: boolean;
  tab: 'profiles' | 'reviews' | 'gifts';
  memberHandle: string | null;
}

/**
 * Parses opt-in `?community=...` query parameters (`?community=1`, `?community=reviews`,
 * `?community=gifts`, or `?community=@handle`). Consumers MUST still respect the user's
 * opt-in Community preference before opening Community views.
 */
export function parseCommunityDeepLink(search: string): CommunityDeepLink | null {
  if (!search) return null;
  try {
    const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
    const raw = params.get('community')?.trim();
    if (!raw) return null;
    const lowered = raw.toLowerCase();
    if (lowered === '1' || lowered === 'true' || lowered === 'profiles' || lowered === 'members') {
      return { open: true, tab: 'profiles', memberHandle: null };
    }
    if (lowered === 'reviews') {
      return { open: true, tab: 'reviews', memberHandle: null };
    }
    if (lowered === 'gifts') {
      return { open: true, tab: 'gifts', memberHandle: null };
    }
    const stripped = raw.replace(/^@+/, '').trim();
    if (!stripped) return null;
    const handle = sanitizeCommunityHandle(stripped, '');
    if (!handle || handle === 'member') return null;
    return { open: true, tab: 'profiles', memberHandle: handle };
  } catch {
    return null;
  }
}

export function buildCommunityProfileShareUrl(origin: string, handle: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const cleanHandle = sanitizeCommunityHandle(handle);
  return `${cleanOrigin}/?community=@${encodeURIComponent(cleanHandle)}`;
}

/**
 * Computes the current user's public Community profile snapshot from their
 * local library items and opt-in Community preferences.
 */
export function buildOwnCommunityProfileSnapshot(input: {
  uid: string;
  handle: string;
  displayName: string;
  bio: string;
  avatarUrl: string;
  accentPreset: string;
  isPublic: boolean;
  items: ReadonlyArray<
    Pick<GameItem, 'mediaType' | 'title' | 'episodesWatched' | 'isFavorite'>
  >;
}): Omit<CommunityProfile, 'createdAt' | 'updatedAt' | 'isDemo'> {
  let animeCount = 0;
  let gamesCount = 0;
  let episodesWatched = 0;
  const favoriteAnimeTitles: string[] = [];

  for (const item of input.items) {
    if (item.mediaType === 'anime') {
      animeCount += 1;
      episodesWatched += Math.max(0, item.episodesWatched ?? 0);
      if (item.isFavorite && favoriteAnimeTitles.length < 6) {
        favoriteAnimeTitles.push(item.title);
      }
    } else {
      gamesCount += 1;
    }
  }

  return {
    uid: input.uid,
    handle: input.handle,
    displayName: input.displayName,
    bio: input.bio,
    avatarUrl: input.avatarUrl,
    accentPreset: input.accentPreset,
    favoriteAnimeTitles,
    animeCount,
    gamesCount,
    episodesWatched,
    isPublic: input.isPublic,
  };
}

/**
 * Merges the current user's profile snapshot with fetched live profiles,
 * falling back to clearly-marked demo profiles only when fewer than 2 live
 * profiles are present so the directory never feels empty on initial setup.
 */
export function mergeCommunityProfiles(
  ownSnapshot: Omit<CommunityProfile, 'createdAt' | 'updatedAt' | 'isDemo'>,
  liveProfiles: ReadonlyArray<CommunityProfile>,
  demoProfiles: ReadonlyArray<CommunityProfile>,
  nowIso = new Date().toISOString()
): CommunityProfile[] {
  const merged = new Map<string, CommunityProfile>();
  merged.set(ownSnapshot.uid, {
    ...ownSnapshot,
    updatedAt: nowIso,
  });
  for (const profile of liveProfiles) {
    merged.set(profile.uid, profile);
  }
  if (merged.size < 2) {
    for (const demo of demoProfiles) {
      if (!merged.has(demo.uid)) {
        merged.set(demo.uid, demo);
      }
    }
  }
  return Array.from(merged.values());
}

/**
 * Locates an existing anime item in the user's library corresponding to a
 * received AnimeGift by canonical community key or normalized title.
 */
export function findMatchingAnimeForGift<
  T extends Pick<GameItem, 'id' | 'mediaType' | 'externalId' | 'title'>,
>(items: ReadonlyArray<T>, gift: Pick<AnimeGift, 'animeKey' | 'animeTitle'>): T | undefined {
  const normalizedGiftTitle = gift.animeTitle.trim().toLowerCase();
  return items.find(
    (item) =>
      item.mediaType === 'anime' &&
      (buildAnimeCommunityKey(item) === gift.animeKey ||
        item.title.trim().toLowerCase() === normalizedGiftTitle)
  );
}

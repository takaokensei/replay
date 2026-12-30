import { getLoadedFirebaseAuth, loadFirebaseAuth } from './firebase.ts';
import {
  deleteFirestoreDocument,
  getFirestoreDocument,
  runFirestoreQuery,
  SERVER_TIMESTAMP_SENTINEL,
  writeFirestoreDocument,
} from './firestore-rest.ts';
import {
  handleFirestoreError,
  isFirestoreOfflineError,
  OperationType,
} from './workspace-cloud-sync.ts';
import {
  generateCommunityDocId,
  sanitizeCommunityHandle,
  sanitizeHttpsMediaUrl,
  type AnimeGift,
  type AnimeGiftStatus,
  type AnimeReview,
  type CommunityProfile,
} from './community.ts';

async function resolveVerifiedAuthSession(): Promise<{
  uid: string;
  idToken: string;
} | null> {
  const auth = getLoadedFirebaseAuth() ?? (await loadFirebaseAuth()).auth;
  const currentUser = auth.currentUser;
  if (!currentUser) return null;
  const idToken = await currentUser.getIdToken().catch(() => null);
  if (!idToken) return null;
  return { uid: currentUser.uid, idToken };
}

function parseProfileDoc(id: string, raw: Record<string, unknown>): CommunityProfile {
  const favs = Array.isArray(raw.favoriteAnimeTitles)
    ? raw.favoriteAnimeTitles
        .filter((item): item is string => typeof item === 'string')
        .slice(0, 6)
    : [];

  return {
    uid: typeof raw.uid === 'string' && raw.uid ? raw.uid : id,
    handle:
      typeof raw.handle === 'string'
        ? sanitizeCommunityHandle(raw.handle)
        : sanitizeCommunityHandle(id),
    displayName:
      typeof raw.displayName === 'string' && raw.displayName.trim()
        ? raw.displayName.trim().slice(0, 60)
        : 'REPLAY Member',
    bio: typeof raw.bio === 'string' ? raw.bio.slice(0, 240) : '',
    avatarUrl: sanitizeHttpsMediaUrl(
      typeof raw.avatarUrl === 'string' ? raw.avatarUrl : ''
    ),
    accentPreset:
      typeof raw.accentPreset === 'string' ? raw.accentPreset.slice(0, 24) : 'graphite',
    favoriteAnimeTitles: favs,
    animeCount:
      typeof raw.animeCount === 'number' && Number.isFinite(raw.animeCount)
        ? Math.max(0, Math.round(raw.animeCount))
        : 0,
    gamesCount:
      typeof raw.gamesCount === 'number' && Number.isFinite(raw.gamesCount)
        ? Math.max(0, Math.round(raw.gamesCount))
        : 0,
    episodesWatched:
      typeof raw.episodesWatched === 'number' && Number.isFinite(raw.episodesWatched)
        ? Math.max(0, Math.round(raw.episodesWatched))
        : 0,
    isPublic: raw.isPublic === true,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : undefined,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
  };
}

function parseReviewDoc(id: string, raw: Record<string, unknown>): AnimeReview {
  return {
    id,
    animeKey: typeof raw.animeKey === 'string' ? raw.animeKey : '',
    animeTitle: typeof raw.animeTitle === 'string' ? raw.animeTitle : '',
    animeCoverUrl: sanitizeHttpsMediaUrl(
      typeof raw.animeCoverUrl === 'string' ? raw.animeCoverUrl : ''
    ),
    authorUid: typeof raw.authorUid === 'string' ? raw.authorUid : '',
    authorHandle:
      typeof raw.authorHandle === 'string'
        ? sanitizeCommunityHandle(raw.authorHandle)
        : 'member',
    authorName:
      typeof raw.authorName === 'string' && raw.authorName.trim()
        ? raw.authorName.trim()
        : 'REPLAY Member',
    authorAvatarUrl: sanitizeHttpsMediaUrl(
      typeof raw.authorAvatarUrl === 'string' ? raw.authorAvatarUrl : ''
    ),
    rating:
      typeof raw.rating === 'number' && Number.isFinite(raw.rating)
        ? Math.max(0, Math.min(10, Math.round(raw.rating)))
        : 0,
    body: typeof raw.body === 'string' ? raw.body : '',
    spoiler: raw.spoiler === true,
    episodeNumber:
      typeof raw.episodeNumber === 'number' && Number.isFinite(raw.episodeNumber)
        ? Math.max(0, Math.round(raw.episodeNumber))
        : 0,
    isPublic: raw.isPublic !== false,
    createdAt:
      typeof raw.createdAt === 'string'
        ? raw.createdAt
        : new Date().toISOString(),
    updatedAt:
      typeof raw.updatedAt === 'string'
        ? raw.updatedAt
        : new Date().toISOString(),
  };
}

function parseGiftDoc(id: string, raw: Record<string, unknown>): AnimeGift {
  const rawStatus = typeof raw.status === 'string' ? raw.status : 'pending';
  const status: AnimeGiftStatus =
    rawStatus === 'opened' || rawStatus === 'accepted' || rawStatus === 'declined'
      ? rawStatus
      : 'pending';

  return {
    id,
    animeKey: typeof raw.animeKey === 'string' ? raw.animeKey : '',
    animeTitle: typeof raw.animeTitle === 'string' ? raw.animeTitle : '',
    animeCoverUrl: sanitizeHttpsMediaUrl(
      typeof raw.animeCoverUrl === 'string' ? raw.animeCoverUrl : ''
    ),
    malId:
      typeof raw.malId === 'number' && Number.isFinite(raw.malId)
        ? Math.max(0, Math.round(raw.malId))
        : 0,
    driveFolderId: typeof raw.driveFolderId === 'string' ? raw.driveFolderId : '',
    driveFolderName:
      typeof raw.driveFolderName === 'string' ? raw.driveFolderName : '',
    driveKind: raw.driveKind === 'video' ? 'video' : 'folder',
    driveMimeType:
      typeof raw.driveMimeType === 'string' ? raw.driveMimeType : '',
    episodeCount:
      typeof raw.episodeCount === 'number' && Number.isFinite(raw.episodeCount)
        ? Math.max(0, Math.round(raw.episodeCount))
        : 0,
    personalNote:
      typeof raw.personalNote === 'string' ? raw.personalNote.slice(0, 320) : '',
    senderUid: typeof raw.senderUid === 'string' ? raw.senderUid : '',
    senderHandle:
      typeof raw.senderHandle === 'string'
        ? sanitizeCommunityHandle(raw.senderHandle)
        : 'member',
    senderName:
      typeof raw.senderName === 'string' && raw.senderName.trim()
        ? raw.senderName.trim()
        : 'REPLAY Member',
    recipientUid: typeof raw.recipientUid === 'string' ? raw.recipientUid : '',
    recipientHandle:
      typeof raw.recipientHandle === 'string'
        ? sanitizeCommunityHandle(raw.recipientHandle)
        : 'member',
    status,
    createdAt:
      typeof raw.createdAt === 'string'
        ? raw.createdAt
        : new Date().toISOString(),
    updatedAt:
      typeof raw.updatedAt === 'string'
        ? raw.updatedAt
        : new Date().toISOString(),
  };
}

export async function syncOwnCommunityProfile(
  profile: Omit<CommunityProfile, 'createdAt' | 'updatedAt' | 'isDemo'>
): Promise<boolean> {
  const session = await resolveVerifiedAuthSession();
  if (!session || session.uid !== profile.uid) return false;
  const path = `communityProfiles/${session.uid}`;

  try {
    const existing = await getFirestoreDocument(
      ['communityProfiles', session.uid],
      session.idToken
    );

    const safePayload = {
      handle: sanitizeCommunityHandle(profile.handle, profile.displayName),
      displayName: profile.displayName.trim().slice(0, 60) || 'REPLAY Member',
      bio: profile.bio.trim().slice(0, 240),
      avatarUrl: sanitizeHttpsMediaUrl(profile.avatarUrl),
      accentPreset: (profile.accentPreset || 'graphite').slice(0, 24),
      favoriteAnimeTitles: profile.favoriteAnimeTitles
        .map((t) => t.trim().slice(0, 160))
        .filter(Boolean)
        .slice(0, 6),
      animeCount: Math.max(0, Math.min(50000, Math.round(profile.animeCount))),
      gamesCount: Math.max(0, Math.min(50000, Math.round(profile.gamesCount))),
      episodesWatched: Math.max(
        0,
        Math.min(500000, Math.round(profile.episodesWatched))
      ),
      isPublic: Boolean(profile.isPublic),
    };

    if (existing.exists) {
      await writeFirestoreDocument(
        ['communityProfiles', session.uid],
        {
          ...safePayload,
          updatedAt: SERVER_TIMESTAMP_SENTINEL,
        },
        { idToken: session.idToken, mode: 'update' }
      );
    } else {
      await writeFirestoreDocument(
        ['communityProfiles', session.uid],
        {
          uid: session.uid,
          ...safePayload,
          createdAt: SERVER_TIMESTAMP_SENTINEL,
          updatedAt: SERVER_TIMESTAMP_SENTINEL,
        },
        { idToken: session.idToken, mode: 'set' }
      );
    }
    return true;
  } catch (error) {
    if (isFirestoreOfflineError(error)) return false;
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listPublicCommunityProfiles(
  maxResults = 40
): Promise<CommunityProfile[]> {
  const session = await resolveVerifiedAuthSession();
  if (!session) return [];
  const path = 'communityProfiles';
  try {
    const docs = await runFirestoreQuery('communityProfiles', {
      where: [{ field: 'isPublic', op: 'EQUAL', value: true }],
      limit: Math.min(60, Math.max(1, maxResults)),
      idToken: session.idToken,
    });
    return docs
      .map((doc) => parseProfileDoc(doc.id, doc.data))
      .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
  } catch (error) {
    if (isFirestoreOfflineError(error)) return [];
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listCommunityReviews(options?: {
  animeKey?: string;
  limit?: number;
}): Promise<AnimeReview[]> {
  const session = await resolveVerifiedAuthSession();
  if (!session) return [];
  const path = 'animeReviews';
  try {
    const where: Array<{ field: string; op: 'EQUAL'; value: unknown }> = [
      { field: 'isPublic', op: 'EQUAL', value: true },
    ];
    if (options?.animeKey) {
      where.push({ field: 'animeKey', op: 'EQUAL', value: options.animeKey });
    }
    const docs = await runFirestoreQuery('animeReviews', {
      where,
      limit: Math.min(50, Math.max(1, options?.limit ?? 30)),
      idToken: session.idToken,
    });
    return docs
      .map((doc) => parseReviewDoc(doc.id, doc.data))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    if (isFirestoreOfflineError(error)) return [];
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createCommunityAnimeReview(input: {
  animeKey: string;
  animeTitle: string;
  animeCoverUrl: string;
  authorHandle: string;
  authorName: string;
  authorAvatarUrl: string;
  rating: number;
  body: string;
  spoiler: boolean;
  episodeNumber: number;
}): Promise<AnimeReview | null> {
  const session = await resolveVerifiedAuthSession();
  if (!session) return null;
  const reviewId = generateCommunityDocId('rev');
  const path = `animeReviews/${reviewId}`;
  const nowIso = new Date().toISOString();

  const payload = {
    animeKey: input.animeKey.trim().slice(0, 80),
    animeTitle: input.animeTitle.trim().slice(0, 160),
    animeCoverUrl: sanitizeHttpsMediaUrl(input.animeCoverUrl),
    authorUid: session.uid,
    authorHandle: sanitizeCommunityHandle(input.authorHandle, input.authorName),
    authorName: input.authorName.trim().slice(0, 60) || 'REPLAY Member',
    authorAvatarUrl: sanitizeHttpsMediaUrl(input.authorAvatarUrl),
    rating: Math.max(0, Math.min(10, Math.round(input.rating))),
    body: input.body.trim().slice(0, 1500),
    spoiler: Boolean(input.spoiler),
    episodeNumber: Math.max(0, Math.min(5000, Math.round(input.episodeNumber))),
    isPublic: true,
    createdAt: SERVER_TIMESTAMP_SENTINEL,
    updatedAt: SERVER_TIMESTAMP_SENTINEL,
  };

  try {
    await writeFirestoreDocument(['animeReviews', reviewId], payload, {
      idToken: session.idToken,
      mode: 'set',
    });
    return {
      id: reviewId,
      animeKey: payload.animeKey,
      animeTitle: payload.animeTitle,
      animeCoverUrl: payload.animeCoverUrl,
      authorUid: payload.authorUid,
      authorHandle: payload.authorHandle,
      authorName: payload.authorName,
      authorAvatarUrl: payload.authorAvatarUrl,
      rating: payload.rating,
      body: payload.body,
      spoiler: payload.spoiler,
      episodeNumber: payload.episodeNumber,
      isPublic: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  } catch (error) {
    if (isFirestoreOfflineError(error)) return null;
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteCommunityAnimeReview(reviewId: string): Promise<boolean> {
  const session = await resolveVerifiedAuthSession();
  if (!session) return false;
  const path = `animeReviews/${reviewId}`;
  try {
    await deleteFirestoreDocument(['animeReviews', reviewId], session.idToken);
    return true;
  } catch (error) {
    if (isFirestoreOfflineError(error)) return false;
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listUserAnimeGifts(): Promise<{
  received: AnimeGift[];
  sent: AnimeGift[];
}> {
  const session = await resolveVerifiedAuthSession();
  if (!session) return { received: [], sent: [] };
  const path = 'animeGifts';
  try {
    const [receivedDocs, sentDocs] = await Promise.all([
      runFirestoreQuery('animeGifts', {
        where: [{ field: 'recipientUid', op: 'EQUAL', value: session.uid }],
        limit: 40,
        idToken: session.idToken,
      }),
      runFirestoreQuery('animeGifts', {
        where: [{ field: 'senderUid', op: 'EQUAL', value: session.uid }],
        limit: 40,
        idToken: session.idToken,
      }),
    ]);

    return {
      received: receivedDocs
        .map((doc) => parseGiftDoc(doc.id, doc.data))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      sent: sentDocs
        .map((doc) => parseGiftDoc(doc.id, doc.data))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    };
  } catch (error) {
    if (isFirestoreOfflineError(error)) return { received: [], sent: [] };
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function sendCommunityAnimeGift(input: {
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
  senderHandle: string;
  senderName: string;
  recipientUid: string;
  recipientHandle: string;
}): Promise<AnimeGift | null> {
  const session = await resolveVerifiedAuthSession();
  if (!session) return null;
  const giftId = generateCommunityDocId('gift');
  const path = `animeGifts/${giftId}`;
  const nowIso = new Date().toISOString();

  const payload = {
    animeKey: input.animeKey.trim().slice(0, 80),
    animeTitle: input.animeTitle.trim().slice(0, 160),
    animeCoverUrl: sanitizeHttpsMediaUrl(input.animeCoverUrl),
    malId: Math.max(0, Math.min(10000000, Math.round(input.malId || 0))),
    driveFolderId: input.driveFolderId.trim().slice(0, 160),
    driveFolderName: input.driveFolderName.trim().slice(0, 200),
    driveKind: input.driveKind === 'video' ? ('video' as const) : ('folder' as const),
    driveMimeType: input.driveMimeType.trim().slice(0, 120),
    episodeCount: Math.max(0, Math.min(5000, Math.round(input.episodeCount || 0))),
    personalNote: input.personalNote.trim().slice(0, 320),
    senderUid: session.uid,
    senderHandle: sanitizeCommunityHandle(input.senderHandle, input.senderName),
    senderName: input.senderName.trim().slice(0, 60) || 'REPLAY Member',
    recipientUid: input.recipientUid.trim().slice(0, 128),
    recipientHandle: sanitizeCommunityHandle(input.recipientHandle),
    status: 'pending' as const,
    createdAt: SERVER_TIMESTAMP_SENTINEL,
    updatedAt: SERVER_TIMESTAMP_SENTINEL,
  };

  try {
    await writeFirestoreDocument(['animeGifts', giftId], payload, {
      idToken: session.idToken,
      mode: 'set',
    });
    return {
      id: giftId,
      animeKey: payload.animeKey,
      animeTitle: payload.animeTitle,
      animeCoverUrl: payload.animeCoverUrl,
      malId: payload.malId,
      driveFolderId: payload.driveFolderId,
      driveFolderName: payload.driveFolderName,
      driveKind: payload.driveKind,
      driveMimeType: payload.driveMimeType,
      episodeCount: payload.episodeCount,
      personalNote: payload.personalNote,
      senderUid: payload.senderUid,
      senderHandle: payload.senderHandle,
      senderName: payload.senderName,
      recipientUid: payload.recipientUid,
      recipientHandle: payload.recipientHandle,
      status: 'pending',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  } catch (error) {
    if (isFirestoreOfflineError(error)) return null;
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCommunityGiftStatus(
  giftId: string,
  nextStatus: Exclude<AnimeGiftStatus, 'pending'>
): Promise<boolean> {
  const session = await resolveVerifiedAuthSession();
  if (!session) return false;
  const path = `animeGifts/${giftId}`;
  try {
    await writeFirestoreDocument(
      ['animeGifts', giftId],
      {
        status: nextStatus,
        updatedAt: SERVER_TIMESTAMP_SENTINEL,
      },
      { idToken: session.idToken, mode: 'update' }
    );
    return true;
  } catch (error) {
    if (isFirestoreOfflineError(error)) return false;
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

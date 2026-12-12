import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { auth, getFirestoreDb } from './firebase.ts';
import {
  MAX_PROFILES,
  sanitizeUserProfile,
  type UserProfile,
} from './profiles.ts';
import {
  MAX_MAL_FAVORITE_CHARACTERS,
  type FavoriteCharacterItem,
} from './mal-favorites.ts';
import type { DriveIndexSnapshot, IndexedDriveFolder } from './drive-indexer.ts';
import type { LinkedDriveSource } from './google-drive.ts';
import type { EpisodeResumeEntry } from './player-prefs.ts';
import {
  MAX_CLOUD_EPISODE_RESUMES,
  mergeEpisodeResumeMaps,
  sanitizeEpisodeResumeMap,
} from './cinema-pro.ts';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export interface CloudWorkspaceData {
  activeProfileId: string;
  profiles: UserProfile[];
  favoriteCharactersByProfile: Record<string, FavoriteCharacterItem[]>;
  driveLinks: Record<string, LinkedDriveSource>;
  driveIndexByProfile: Record<string, DriveIndexSnapshot>;
  episodeResumes?: Record<string, EpisodeResumeEntry>;
}

const MAX_CLOUD_DATA_URL_LENGTH = 48_000;
const MAX_CLOUD_DRIVE_LINKS = 300;
const MAX_CLOUD_INDEX_FOLDERS = 200;

function sanitizeCloudMediaUrl(url: string | null | undefined): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('data:image/')) {
    return trimmed.length <= MAX_CLOUD_DATA_URL_LENGTH ? trimmed : null;
  }
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed.slice(0, 1200);
  }
  return null;
}

/**
 * Prepares a strictly bounded, Firestore-safe payload (<= 1MB, native Maps & Lists,
 * matching every size/type guard in firestore.rules).
 */
export function prepareWorkspaceForCloudSync(
  input: CloudWorkspaceData
): CloudWorkspaceData {
  const sanitizedProfiles = input.profiles
    .map((p, idx) => sanitizeUserProfile(p, idx))
    .filter((p): p is UserProfile => p !== null)
    .slice(0, MAX_PROFILES)
    .map((p) => ({
      ...p,
      avatarUrl: sanitizeCloudMediaUrl(p.avatarUrl),
      wallpaperUrl: sanitizeCloudMediaUrl(p.wallpaperUrl),
    }));

  const safeProfiles =
    sanitizedProfiles.length > 0
      ? sanitizedProfiles
      : [sanitizeUserProfile({ id: 'profile-default', name: 'Principal' }, 0)!];

  const validProfileIds = new Set(safeProfiles.map((p) => p.id));
  const activeProfileId = validProfileIds.has(input.activeProfileId)
    ? input.activeProfileId
    : safeProfiles[0].id;

  const favoriteCharactersByProfile: Record<string, FavoriteCharacterItem[]> = {};
  for (const profile of safeProfiles) {
    const rawList = input.favoriteCharactersByProfile[profile.id];
    if (!Array.isArray(rawList) || rawList.length === 0) continue;
    favoriteCharactersByProfile[profile.id] = rawList
      .filter((c) => c && typeof c.id === 'string' && typeof c.name === 'string')
      .slice(0, MAX_MAL_FAVORITE_CHARACTERS)
      .map((c) => ({
        id: c.id.slice(0, 80),
        malId: typeof c.malId === 'number' ? c.malId : undefined,
        name: c.name.slice(0, 120),
        nativeName:
          typeof c.nativeName === 'string' ? c.nativeName.slice(0, 120) : null,
        imageUrl: sanitizeCloudMediaUrl(c.imageUrl),
        animeTitle:
          typeof c.animeTitle === 'string' ? c.animeTitle.slice(0, 160) : null,
      }));
  }

  const driveLinks: Record<string, LinkedDriveSource> = {};
  const linkEntries = Object.entries(input.driveLinks).slice(
    0,
    MAX_CLOUD_DRIVE_LINKS
  );
  for (const [key, src] of linkEntries) {
    if (
      !key ||
      !src ||
      typeof src.id !== 'string' ||
      !src.id.trim() ||
      typeof src.name !== 'string' ||
      !src.name.trim()
    ) {
      continue;
    }
    driveLinks[key.slice(0, 80)] = {
      id: src.id.slice(0, 160),
      name: src.name.slice(0, 200),
      kind: src.kind === 'video' ? 'video' : 'folder',
      mimeType: typeof src.mimeType === 'string' ? src.mimeType.slice(0, 120) : '',
      linkedAt:
        typeof src.linkedAt === 'string'
          ? src.linkedAt.slice(0, 40)
          : new Date().toISOString(),
    };
  }

  const driveIndexByProfile: Record<string, DriveIndexSnapshot> = {};
  for (const profile of safeProfiles) {
    const snap = input.driveIndexByProfile[profile.id];
    if (
      !snap ||
      typeof snap.rootFolderId !== 'string' ||
      !snap.rootFolderId.trim() ||
      !Array.isArray(snap.folders)
    ) {
      continue;
    }
    const folders: IndexedDriveFolder[] = snap.folders
      .filter((f) => f && typeof f.id === 'string' && typeof f.name === 'string')
      .slice(0, MAX_CLOUD_INDEX_FOLDERS)
      .map((f) => ({
        id: f.id.slice(0, 160),
        name: f.name.slice(0, 200),
        normalizedName:
          typeof f.normalizedName === 'string'
            ? f.normalizedName.slice(0, 200)
            : '',
        tokens: Array.isArray(f.tokens)
          ? f.tokens
              .filter((t): t is string => typeof t === 'string')
              .slice(0, 20)
              .map((t) => t.slice(0, 40))
          : [],
        seasonNumber:
          typeof f.seasonNumber === 'number' ? f.seasonNumber : null,
      }));
    driveIndexByProfile[profile.id] = {
      rootFolderId: snap.rootFolderId.slice(0, 160),
      rootFolderName:
        typeof snap.rootFolderName === 'string'
          ? snap.rootFolderName.slice(0, 140)
          : 'Animes',
      indexedAt:
        typeof snap.indexedAt === 'string'
          ? snap.indexedAt.slice(0, 40)
          : new Date().toISOString(),
      folders,
    };
  }

  const episodeResumes = sanitizeEpisodeResumeMap(
    input.episodeResumes ?? {},
    MAX_CLOUD_EPISODE_RESUMES
  );

  return {
    activeProfileId,
    profiles: safeProfiles,
    favoriteCharactersByProfile,
    driveLinks,
    driveIndexByProfile,
    episodeResumes,
  };
}

/**
 * Merges cloud workspace data into local state while preserving any local-only
 * inline data:image/ custom uploads that were skipped from cloud sync for size limits.
 */
export function mergeCloudWorkspaceWithLocal(
  cloud: CloudWorkspaceData,
  local: CloudWorkspaceData
): CloudWorkspaceData {
  const localProfileMap = new Map(local.profiles.map((p) => [p.id, p]));
  const mergedProfiles = cloud.profiles.map((cp) => {
    const lp = localProfileMap.get(cp.id);
    if (!lp) return cp;
    return {
      ...cp,
      avatarUrl:
        cp.avatarUrl ??
        (lp.avatarUrl?.startsWith('data:image/') ? lp.avatarUrl : null),
      wallpaperUrl:
        cp.wallpaperUrl ??
        (lp.wallpaperUrl?.startsWith('data:image/') ? lp.wallpaperUrl : null),
    };
  });

  const mergedDriveLinks: Record<string, LinkedDriveSource> = {
    ...local.driveLinks,
    ...cloud.driveLinks,
  };

  return {
    activeProfileId: cloud.activeProfileId,
    profiles: mergedProfiles.length > 0 ? mergedProfiles : local.profiles,
    favoriteCharactersByProfile: {
      ...local.favoriteCharactersByProfile,
      ...cloud.favoriteCharactersByProfile,
    },
    driveLinks: mergedDriveLinks,
    driveIndexByProfile: {
      ...local.driveIndexByProfile,
      ...cloud.driveIndexByProfile,
    },
    episodeResumes: mergeEpisodeResumeMaps(
      cloud.episodeResumes,
      local.episodeResumes,
      MAX_CLOUD_EPISODE_RESUMES
    ),
  };
}

export function computeWorkspaceFingerprint(data: CloudWorkspaceData): string {
  return JSON.stringify(prepareWorkspaceForCloudSync(data));
}

export function isFirestoreOfflineError(error: unknown): boolean {
  if (!error) return false;
  const code =
    typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code ?? '').toLowerCase()
      : '';
  if (code === 'unavailable') return true;

  const message = (
    error instanceof Error ? error.message : String(error)
  ).toLowerCase();
  return (
    message.includes('client is offline') ||
    message.includes('could not reach cloud firestore backend') ||
    message.includes('network error')
  );
}

export async function loadUserWorkspaceFromCloud(
  uid: string
): Promise<{ exists: boolean; data: CloudWorkspaceData | null; offline?: boolean }> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(getFirestoreDb(), 'users', uid));
    if (!snap.exists()) {
      return { exists: false, data: null };
    }
    const raw = snap.data() as Record<string, unknown>;
    const prepared = prepareWorkspaceForCloudSync({
      activeProfileId:
        typeof raw.activeProfileId === 'string'
          ? raw.activeProfileId
          : 'profile-default',
      profiles: Array.isArray(raw.profiles)
        ? (raw.profiles as UserProfile[])
        : [],
      favoriteCharactersByProfile:
        raw.favoriteCharactersByProfile &&
        typeof raw.favoriteCharactersByProfile === 'object'
          ? (raw.favoriteCharactersByProfile as Record<
              string,
              FavoriteCharacterItem[]
            >)
          : {},
      driveLinks:
        raw.driveLinks && typeof raw.driveLinks === 'object'
          ? (raw.driveLinks as Record<string, LinkedDriveSource>)
          : {},
      driveIndexByProfile:
        raw.driveIndexByProfile && typeof raw.driveIndexByProfile === 'object'
          ? (raw.driveIndexByProfile as Record<string, DriveIndexSnapshot>)
          : {},
      episodeResumes:
        raw.episodeResumes && typeof raw.episodeResumes === 'object'
          ? (raw.episodeResumes as Record<string, EpisodeResumeEntry>)
          : {},
    });
    return { exists: true, data: prepared };
  } catch (error) {
    if (isFirestoreOfflineError(error)) {
      return { exists: false, data: null, offline: true };
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveUserWorkspaceToCloud(
  uid: string,
  workspace: CloudWorkspaceData,
  documentExists: boolean
): Promise<boolean> {
  const path = `users/${uid}`;
  const prepared = prepareWorkspaceForCloudSync(workspace);
  const docRef = doc(getFirestoreDb(), 'users', uid);

  try {
    if (documentExists) {
      await updateDoc(docRef, {
        activeProfileId: prepared.activeProfileId,
        profiles: prepared.profiles,
        favoriteCharactersByProfile: prepared.favoriteCharactersByProfile,
        driveLinks: prepared.driveLinks,
        driveIndexByProfile: prepared.driveIndexByProfile,
        episodeResumes: prepared.episodeResumes ?? {},
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(docRef, {
        ownerId: uid,
        activeProfileId: prepared.activeProfileId,
        profiles: prepared.profiles,
        favoriteCharactersByProfile: prepared.favoriteCharactersByProfile,
        driveLinks: prepared.driveLinks,
        driveIndexByProfile: prepared.driveIndexByProfile,
        episodeResumes: prepared.episodeResumes ?? {},
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return true;
  } catch (error) {
    if (isFirestoreOfflineError(error)) {
      return false;
    }
    handleFirestoreError(
      error,
      documentExists ? OperationType.UPDATE : OperationType.CREATE,
      path
    );
  }
}

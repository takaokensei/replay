import type { GoogleDriveItem, LinkedDriveSource } from './google-drive.ts';
import type { StorageLike } from './player-prefs.ts';

export interface IndexedDriveFolder {
  id: string;
  name: string;
  normalizedName: string;
  tokens: string[];
}

export interface DriveIndexSnapshot {
  rootFolderId: string;
  rootFolderName: string;
  indexedAt: string;
  folders: IndexedDriveFolder[];
}

const INDEX_STORAGE_PREFIX = 'replay:drive-index:v1:';

function getStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function normalizeAnimeMatchKey(raw: string): string {
  return raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\[[^\]]*]/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b(1080p|720p|480p|2160p|4k|bd|bluray|webrip|dual\s*audio|legendado|dublado|completo|complete)\b/gi, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function tokenizeMatchKey(normalized: string): string[] {
  return normalized
    .split(/\s+/)
    .filter((tok) => tok.length >= 2);
}

export function buildDriveIndexSnapshot(
  rootFolderId: string,
  rootFolderName: string,
  items: readonly GoogleDriveItem[]
): DriveIndexSnapshot {
  const folders: IndexedDriveFolder[] = items
    .filter((item) => item.isFolder)
    .map((folder) => {
      const normalizedName = normalizeAnimeMatchKey(folder.name);
      return {
        id: folder.id,
        name: folder.name,
        normalizedName,
        tokens: tokenizeMatchKey(normalizedName),
      };
    });

  return {
    rootFolderId,
    rootFolderName,
    indexedAt: new Date().toISOString(),
    folders,
  };
}

export function loadDriveIndexSnapshot(
  profileId = 'profile-default',
  storage?: StorageLike | null
): DriveIndexSnapshot | null {
  const store = getStorage(storage);
  if (!store) return null;
  try {
    const raw = store.getItem(`${INDEX_STORAGE_PREFIX}${profileId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DriveIndexSnapshot;
    if (!parsed || typeof parsed.rootFolderId !== 'string' || !Array.isArray(parsed.folders)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveDriveIndexSnapshot(
  snapshot: DriveIndexSnapshot | null,
  profileId = 'profile-default',
  storage?: StorageLike | null
): void {
  const store = getStorage(storage);
  if (!store) return;
  const key = `${INDEX_STORAGE_PREFIX}${profileId}`;
  try {
    if (!snapshot) {
      store.setItem(key, '');
      return;
    }
    store.setItem(key, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Matches a library anime title against indexed Drive root subfolders using
 * exact normalization, substring containment, and token Jaccard overlap.
 */
export function matchAnimeToIndexedDriveFolder(
  animeTitle: string,
  snapshot: DriveIndexSnapshot | null
): LinkedDriveSource | null {
  if (!snapshot || snapshot.folders.length === 0) return null;
  const normTitle = normalizeAnimeMatchKey(animeTitle);
  if (!normTitle) return null;
  const titleTokens = tokenizeMatchKey(normTitle);
  const titleTokenSet = new Set(titleTokens);

  let bestFolder: IndexedDriveFolder | null = null;
  let bestScore = 0;

  for (const folder of snapshot.folders) {
    if (!folder.normalizedName) continue;

    // Exact match
    if (folder.normalizedName === normTitle) {
      return {
        id: folder.id,
        name: folder.name,
        kind: 'folder',
        mimeType: 'application/vnd.google-apps.folder',
        linkedAt: snapshot.indexedAt,
      };
    }

    let score = 0;
    if (
      folder.normalizedName.length >= 4 &&
      (normTitle.includes(folder.normalizedName) ||
        folder.normalizedName.includes(normTitle))
    ) {
      const lenRatio =
        Math.min(normTitle.length, folder.normalizedName.length) /
        Math.max(normTitle.length, folder.normalizedName.length);
      score = 0.65 + lenRatio * 0.3;
    } else if (titleTokens.length > 0 && folder.tokens.length > 0) {
      let overlap = 0;
      for (const tok of folder.tokens) {
        if (titleTokenSet.has(tok)) overlap += 1;
      }
      const union = new Set([...titleTokens, ...folder.tokens]).size;
      const jaccard = union > 0 ? overlap / union : 0;
      if (overlap >= 2 || (overlap === 1 && titleTokens.length === 1 && folder.tokens.length === 1)) {
        score = jaccard;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestFolder = folder;
    }
  }

  if (bestFolder && bestScore >= 0.52) {
    return {
      id: bestFolder.id,
      name: bestFolder.name,
      kind: 'folder',
      mimeType: 'application/vnd.google-apps.folder',
      linkedAt: snapshot.indexedAt,
    };
  }

  return null;
}

export function isSubtitleFilename(name: string): boolean {
  return /\.(vtt|srt|ass|ssa)$/i.test(name.trim());
}

/**
 * Matches sidecar subtitle files in a Drive folder to a specific episode video
 * by exact filename stem or matching episode number.
 */
export function matchSidecarSubtitlesForEpisode(
  episode: { name: string; episodeNumber: number | null },
  subtitleFiles: readonly GoogleDriveItem[]
): GoogleDriveItem[] {
  if (subtitleFiles.length === 0) return [];
  const episodeStem = episode.name.replace(/\.[^.]+$/, '').trim().toLowerCase();

  const exactMatches: GoogleDriveItem[] = [];
  const episodeNumMatches: GoogleDriveItem[] = [];

  for (const sub of subtitleFiles) {
    const subStem = sub.name
      .replace(/\.[^.]+$/, '')
      .replace(/\.(pt-br|pt|por|en|eng|es|spa|ja|jpn)$/i, '')
      .trim()
      .toLowerCase();

    if (subStem === episodeStem || subStem.startsWith(episodeStem)) {
      exactMatches.push(sub);
    } else if (
      episode.episodeNumber !== null &&
      sub.episodeNumber !== null &&
      sub.episodeNumber === episode.episodeNumber
    ) {
      episodeNumMatches.push(sub);
    }
  }

  return exactMatches.length > 0 ? exactMatches : episodeNumMatches;
}

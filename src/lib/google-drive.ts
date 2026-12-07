import { buildApiUrl } from './api.ts';

export interface GoogleDriveItem {
  id: string;
  name: string;
  mimeType: string;
  isFolder: boolean;
  sizeBytes: number | null;
  modifiedTime: string | null;
  thumbnailUrl: string | null;
  webViewLink: string | null;
  episodeNumber: number | null;
}

export interface LinkedDriveSource {
  id: string;
  name: string;
  kind: 'folder' | 'video';
  mimeType: string;
  linkedAt: string;
}

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';
const STORAGE_PREFIX = 'replay:anime-drive:';

export class GoogleDriveAuthExpiredError extends Error {
  constructor() {
    super('Google Drive access token expired or unauthorized');
    this.name = 'GoogleDriveAuthExpiredError';
  }
}

/**
 * Extracts a likely episode number from common anime video filenames such as:
 * - "[SubsPlease] Vinland Saga - 19 (1080p).mkv"
 * - "Sousou.no.Frieren.S01E07.1080p.mp4"
 * - "EP12 - Finale.mkv"
 * - "03.mp4"
 */
export function parseEpisodeNumberFromFilename(filename: string): number | null {
  const base = filename
    .replace(/\.[^.]+$/, '')
    .replace(/\[[^\]]*]/g, ' ')
    .replace(/\([^)]*(?:1080p|720p|480p|2160p|4k|x264|x265|hevc|flac|aac|web|bd|bluray)[^)]*\)/gi, ' ')
    .replace(/\b(?:1080p|720p|480p|2160p|4k|x264|x265|h264|h265|10bit|8bit)\b/gi, ' ')
    .trim();

  // S01E12 or 1x12
  const seasonEp = base.match(/\bS\d{1,2}\s*E(\d{1,4})\b/i) ?? base.match(/\b\d{1,2}x(\d{1,4})\b/i);
  if (seasonEp) {
    const n = Number(seasonEp[1]);
    return Number.isFinite(n) && n > 0 ? n : null;
  }

  // EP 12, Ep.04, Episode 7, Episódio 3
  const epWord = base.match(/\b(?:episode|epis[oó]dio|ep\.?)\s*#?\s*(\d{1,4})\b/i);
  if (epWord) {
    const n = Number(epWord[1]);
    return Number.isFinite(n) && n > 0 ? n : null;
  }

  // "Title - 19" or "Title - 04v2"
  const dashEp = base.match(/(?:^|\s)[-–—]\s*(\d{1,4})(?:v\d+)?(?:\s|$)/i);
  if (dashEp) {
    const n = Number(dashEp[1]);
    return Number.isFinite(n) && n > 0 ? n : null;
  }

  // Leading episode number like "03 - Title" or "12"
  const leading = base.match(/^0*(\d{1,4})(?:\s*[-–—._]|\s|$)/);
  if (leading) {
    const n = Number(leading[1]);
    return Number.isFinite(n) && n > 0 ? n : null;
  }

  return null;
}

export function sortDriveEpisodes(items: GoogleDriveItem[]): GoogleDriveItem[] {
  return [...items].sort((a, b) => {
    if (a.isFolder !== b.isFolder) return a.isFolder ? -1 : 1;
    if (a.episodeNumber !== null && b.episodeNumber !== null) {
      if (a.episodeNumber !== b.episodeNumber) {
        return a.episodeNumber - b.episodeNumber;
      }
    } else if (a.episodeNumber !== null) {
      return -1;
    } else if (b.episodeNumber !== null) {
      return 1;
    }
    return a.name.localeCompare(b.name, undefined, {
      numeric: true,
      sensitivity: 'base',
    });
  });
}

export function buildDrivePreviewUrl(fileId: string): string {
  return `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/preview`;
}

export function buildDriveWebViewUrl(fileId: string, isFolder = false): string {
  return isFolder
    ? `https://drive.google.com/drive/folders/${encodeURIComponent(fileId)}`
    : `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view`;
}

export interface DriveStreamSession {
  streamUrl: string;
  transcodeUrl: string;
  probeUrl: string;
  subtitleBaseUrl: string;
  thumbBaseUrl: string;
}

export interface DriveAudioTrack {
  streamIndex: number;
  language: string | null;
  title: string | null;
  codec: string | null;
  channels: number | null;
}

export interface DriveSubtitleTrack {
  streamIndex: number;
  language: string | null;
  title: string | null;
  codec: string | null;
  isTextBased: boolean;
}

export interface DriveMediaProbeResult {
  duration: number | null;
  audioTracks: DriveAudioTrack[];
  subtitleTracks: DriveSubtitleTrack[];
}

/**
 * Mints a short-lived opaque stream ticket via the local proxy so HTML5 <video>
 * can stream Google Drive files with full HTTP Range seeking (and automatic
 * live FFmpeg browser-format transcoding if needed) without ever placing OAuth
 * access tokens in URLs.
 */
export async function requestDriveStreamSession(
  accessToken: string,
  options: {
    fileId: string;
    fileName?: string;
    mimeType?: string;
    signal?: AbortSignal;
  }
): Promise<DriveStreamSession> {
  const response = await fetch(buildApiUrl('/api/drive/stream-ticket'), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      fileId: options.fileId,
      fileName: options.fileName ?? '',
      mimeType: options.mimeType ?? '',
    }),
    signal: options.signal,
  });

  if (response.status === 401 || response.status === 403) {
    throw new GoogleDriveAuthExpiredError();
  }

  if (!response.ok) {
    throw new Error(`Unable to initialize stream (${response.status})`);
  }

  const data = (await response.json()) as {
    streamUrl?: string;
    transcodeUrl?: string;
    probeUrl?: string;
    subtitleBaseUrl?: string;
    thumbBaseUrl?: string;
  };
  if (!data.streamUrl) {
    throw new Error('Invalid stream ticket response');
  }

  return {
    streamUrl: buildApiUrl(data.streamUrl),
    transcodeUrl: buildApiUrl(data.transcodeUrl ?? data.streamUrl),
    probeUrl: data.probeUrl ? buildApiUrl(data.probeUrl) : '',
    subtitleBaseUrl: data.subtitleBaseUrl ? buildApiUrl(data.subtitleBaseUrl) : '',
    thumbBaseUrl: data.thumbBaseUrl ? buildApiUrl(data.thumbBaseUrl) : '',
  };
}

export async function requestDriveStreamUrl(
  accessToken: string,
  fileId: string,
  signal?: AbortSignal
): Promise<string> {
  const session = await requestDriveStreamSession(accessToken, { fileId, signal });
  return session.streamUrl;
}

export async function probeDriveMediaInfo(
  probeUrl: string,
  signal?: AbortSignal
): Promise<DriveMediaProbeResult> {
  if (!probeUrl) {
    return { duration: null, audioTracks: [], subtitleTracks: [] };
  }
  try {
    const res = await fetch(probeUrl, {
      headers: { Accept: 'application/json' },
      signal,
    });
    if (!res.ok) {
      return { duration: null, audioTracks: [], subtitleTracks: [] };
    }
    const data = (await res.json()) as Partial<DriveMediaProbeResult>;
    return {
      duration:
        typeof data.duration === 'number' &&
        Number.isFinite(data.duration) &&
        data.duration > 0
          ? data.duration
          : null,
      audioTracks: Array.isArray(data.audioTracks) ? data.audioTracks : [],
      subtitleTracks: Array.isArray(data.subtitleTracks) ? data.subtitleTracks : [],
    };
  } catch {
    return { duration: null, audioTracks: [], subtitleTracks: [] };
  }
}

export async function probeDriveStreamDuration(
  probeUrl: string,
  signal?: AbortSignal
): Promise<number | null> {
  const info = await probeDriveMediaInfo(probeUrl, signal);
  return info.duration;
}

export function formatDriveFileSize(bytes: number | null): string | null {
  if (bytes === null || !Number.isFinite(bytes) || bytes <= 0) return null;
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  if (bytes >= 1024 * 1024) {
    return `${Math.round(bytes / (1024 * 1024))} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function escapeDriveQueryValue(raw: string): string {
  return raw.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function normalizeDriveFile(raw: Record<string, unknown>): GoogleDriveItem | null {
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  const mimeType = typeof raw.mimeType === 'string' ? raw.mimeType : '';
  if (!id || !name) return null;

  const isFolder = mimeType === DRIVE_FOLDER_MIME;
  const parsedSize =
    typeof raw.size === 'string' || typeof raw.size === 'number'
      ? Number(raw.size)
      : NaN;
  const thumbnailRaw =
    typeof raw.thumbnailLink === 'string' && raw.thumbnailLink.startsWith('https://')
      ? raw.thumbnailLink
      : null;
  const webViewRaw =
    typeof raw.webViewLink === 'string' && raw.webViewLink.startsWith('https://')
      ? raw.webViewLink
      : buildDriveWebViewUrl(id, isFolder);

  return {
    id,
    name,
    mimeType,
    isFolder,
    sizeBytes: Number.isFinite(parsedSize) && parsedSize > 0 ? parsedSize : null,
    modifiedTime: typeof raw.modifiedTime === 'string' ? raw.modifiedTime : null,
    thumbnailUrl: thumbnailRaw,
    webViewLink: webViewRaw,
    episodeNumber: isFolder ? null : parseEpisodeNumberFromFilename(name),
  };
}

async function fetchDriveFiles(
  accessToken: string,
  queryParts: string[],
  pageSize = 60,
  signal?: AbortSignal
): Promise<GoogleDriveItem[]> {
  const url = new URL(DRIVE_API_BASE);
  url.searchParams.set('q', queryParts.join(' and '));
  url.searchParams.set(
    'fields',
    'files(id,name,mimeType,size,modifiedTime,thumbnailLink,webViewLink)'
  );
  url.searchParams.set('pageSize', String(Math.min(100, Math.max(1, pageSize))));
  url.searchParams.set('orderBy', 'folder,name_natural');
  url.searchParams.set('supportsAllDrives', 'true');
  url.searchParams.set('includeItemsFromAllDrives', 'true');

  const response = await fetch(url.toString(), {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
    signal,
  });

  if (response.status === 401 || response.status === 403) {
    throw new GoogleDriveAuthExpiredError();
  }

  if (!response.ok) {
    throw new Error(`Google Drive request failed (${response.status})`);
  }

  const payload = (await response.json()) as {
    files?: Array<Record<string, unknown>>;
  };

  const normalized = (payload.files ?? [])
    .map(normalizeDriveFile)
    .filter((item): item is GoogleDriveItem => item !== null);

  return sortDriveEpisodes(normalized);
}

/**
 * Lists folders and video files inside a specific Google Drive folder, or
 * searches across Drive when `query` is provided.
 */
export async function searchDriveAnimeMedia(
  accessToken: string,
  options: {
    query?: string;
    folderId?: string | null;
    signal?: AbortSignal;
  } = {}
): Promise<GoogleDriveItem[]> {
  const mediaClause = `(mimeType = '${DRIVE_FOLDER_MIME}' or mimeType contains 'video/')`;
  const parts: string[] = ['trashed = false', mediaClause];

  const trimmedQuery = options.query?.trim() ?? '';
  if (trimmedQuery) {
    parts.push(`name contains '${escapeDriveQueryValue(trimmedQuery)}'`);
  } else if (options.folderId) {
    parts.push(`'${escapeDriveQueryValue(options.folderId)}' in parents`);
  }

  return fetchDriveFiles(accessToken, parts, 60, options.signal);
}

/**
 * Lists video episodes inside a linked Google Drive anime folder.
 */
export async function listDriveFolderVideos(
  accessToken: string,
  folderId: string,
  signal?: AbortSignal
): Promise<GoogleDriveItem[]> {
  const parts = [
    'trashed = false',
    `mimeType contains 'video/'`,
    `'${escapeDriveQueryValue(folderId)}' in parents`,
  ];
  return fetchDriveFiles(accessToken, parts, 100, signal);
}

/**
 * Lists sidecar subtitle files (.srt, .vtt, .ass, .ssa) inside a Google Drive folder
 * so fansub external subtitles load automatically alongside episodes.
 */
export async function listDriveFolderSubtitles(
  accessToken: string,
  folderId: string,
  signal?: AbortSignal
): Promise<GoogleDriveItem[]> {
  const parts = [
    'trashed = false',
    `(name contains '.srt' or name contains '.vtt' or name contains '.ass' or name contains '.ssa')`,
    `'${escapeDriveQueryValue(folderId)}' in parents`,
  ];
  const items = await fetchDriveFiles(accessToken, parts, 100, signal);
  return items.filter((item) => !item.isFolder && /\.(vtt|srt|ass|ssa)$/i.test(item.name));
}

/**
 * Fetches raw UTF-8 text of a sidecar subtitle file from Google Drive.
 */
export async function fetchDriveSubtitleText(
  accessToken: string,
  fileId: string,
  signal?: AbortSignal
): Promise<string> {
  const url = `${DRIVE_API_BASE}/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`;
  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    signal,
  });

  if (response.status === 401 || response.status === 403) {
    throw new GoogleDriveAuthExpiredError();
  }

  if (!response.ok) {
    throw new Error(`Subtitle download failed (${response.status})`);
  }

  return response.text();
}

/**
 * Lists subfolders inside a Google Drive directory (or root Drive folders when parentId is null)
 * for selecting and indexing the user's Root Anime Library folder.
 */
export async function listDriveSubfolders(
  accessToken: string,
  parentId?: string | null,
  signal?: AbortSignal
): Promise<GoogleDriveItem[]> {
  const parts = [
    'trashed = false',
    `mimeType = '${DRIVE_FOLDER_MIME}'`,
  ];
  if (parentId) {
    parts.push(`'${escapeDriveQueryValue(parentId)}' in parents`);
  } else {
    parts.push(`'root' in parents`);
  }
  return fetchDriveFiles(accessToken, parts, 100, signal);
}

function getStorageKey(animeKey: string): string {
  return `${STORAGE_PREFIX}${animeKey}`;
}

export function loadLinkedDriveSource(animeKey: string): LinkedDriveSource | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(getStorageKey(animeKey));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LinkedDriveSource>;
    if (
      typeof parsed?.id === 'string' &&
      parsed.id.trim() &&
      typeof parsed?.name === 'string' &&
      parsed.name.trim() &&
      (parsed.kind === 'folder' || parsed.kind === 'video')
    ) {
      return {
        id: parsed.id,
        name: parsed.name,
        kind: parsed.kind,
        mimeType: typeof parsed.mimeType === 'string' ? parsed.mimeType : '',
        linkedAt:
          typeof parsed.linkedAt === 'string'
            ? parsed.linkedAt
            : new Date().toISOString(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveLinkedDriveSource(
  animeKey: string,
  source: LinkedDriveSource
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getStorageKey(animeKey), JSON.stringify(source));
  } catch {
    // Ignore storage quota errors
  }
}

export function removeLinkedDriveSource(animeKey: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(getStorageKey(animeKey));
  } catch {
    // Ignore storage errors
  }
}

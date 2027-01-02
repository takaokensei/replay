import { decodeSubtitleBytes } from './subtitles.ts';
import { buildApiUrl } from './api.ts';
import { extractSmartEpisodeNumber } from './drive-episodes.ts';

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
  parentIds?: string[];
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

export class MediaCapacityError extends Error {}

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
  return extractSmartEpisodeNumber(filename);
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

export interface DriveStreamCapabilities {
  directStream: boolean;
  transcode: boolean;
  hls: boolean;
  probe: boolean;
}

export interface DriveStreamSession {
  ticket?: string;
  streamUrl: string;
  transcodeUrl?: string;
  hlsPlaylistUrl?: string;
  transcodeTimingUrl?: string;
  probeUrl: string;
  subtitleBaseUrl: string;
  thumbBaseUrl: string;
  subtitleAutoSyncUrl?: string;
  capabilities?: DriveStreamCapabilities;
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
  isDefault?: boolean;
  isForced?: boolean;
}

export interface DriveMediaChapter {
  title: string;
  startSeconds: number;
  endSeconds?: number;
}

export interface DriveMediaProbeResult {
  duration: number | null;
  videoCodec?: string | null;
  videoPixFmt?: string | null;
  needsTranscode?: boolean;
  audioTracks: DriveAudioTrack[];
  subtitleTracks: DriveSubtitleTrack[];
  chapters: DriveMediaChapter[];
  /** The file could not be read, so empty track lists mean unknown, not absent. */
  failed?: boolean;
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
    priority?: 'active' | 'prefetch';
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
      ...(options.priority ? { priority: options.priority } : {}),
    }),
    signal: options.signal,
  });

  if (response.status === 401 || response.status === 403) {
    throw new GoogleDriveAuthExpiredError();
  }

  if (response.status === 429 || response.status === 503) throw new MediaCapacityError();
  if (!response.ok) {
    throw new Error(`Unable to initialize stream (${response.status})`);
  }

  const data = (await response.json()) as {
    ticket?: string;
    streamUrl?: string;
    transcodeUrl?: string;
    hlsPlaylistUrl?: string;
    transcodeTimingUrl?: string;
    probeUrl?: string;
    subtitleBaseUrl?: string;
    thumbBaseUrl?: string;
    subtitleAutoSyncUrl?: string;
    capabilities?: Partial<DriveStreamCapabilities>;
  };
  if (!data.streamUrl) {
    throw new Error('Invalid stream ticket response');
  }

  const capabilities: DriveStreamCapabilities = {
    directStream: data.capabilities?.directStream ?? true,
    transcode: data.capabilities?.transcode ?? Boolean(data.transcodeUrl),
    hls: data.capabilities?.hls ?? Boolean(data.hlsPlaylistUrl),
    probe: data.capabilities?.probe ?? Boolean(data.probeUrl),
  };

  return {
    ticket: data.ticket,
    streamUrl: buildApiUrl(data.streamUrl),
    transcodeUrl:
      capabilities.transcode && data.transcodeUrl
        ? buildApiUrl(data.transcodeUrl)
        : undefined,
    hlsPlaylistUrl:
      capabilities.hls && data.hlsPlaylistUrl
        ? buildApiUrl(data.hlsPlaylistUrl)
        : undefined,
    transcodeTimingUrl: data.transcodeTimingUrl
      ? buildApiUrl(data.transcodeTimingUrl)
      : undefined,
    probeUrl:
      capabilities.probe && data.probeUrl ? buildApiUrl(data.probeUrl) : '',
    subtitleBaseUrl:
      capabilities.transcode && data.subtitleBaseUrl
        ? buildApiUrl(data.subtitleBaseUrl)
        : '',
    thumbBaseUrl:
      capabilities.transcode && data.thumbBaseUrl
        ? buildApiUrl(data.thumbBaseUrl)
        : '',
    subtitleAutoSyncUrl:
      capabilities.transcode && data.subtitleAutoSyncUrl
        ? buildApiUrl(data.subtitleAutoSyncUrl)
        : capabilities.transcode
          ? buildApiUrl('/api/drive/subtitle-autosync')
          : undefined,
    capabilities,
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
  const emptyResult: DriveMediaProbeResult = {
    duration: null,
    videoCodec: null,
    videoPixFmt: null,
    needsTranscode: false,
    audioTracks: [],
    subtitleTracks: [],
    chapters: [],
    failed: true,
  };
  if (!probeUrl) {
    return emptyResult;
  }
  try {
    const res = await fetch(probeUrl, {
      headers: { Accept: 'application/json' },
      signal,
    });
    if (!res.ok) {
      return emptyResult;
    }
    const data = (await res.json()) as Partial<DriveMediaProbeResult>;
    return {
      duration:
        typeof data.duration === 'number' &&
        Number.isFinite(data.duration) &&
        data.duration > 0
          ? data.duration
          : null,
      videoCodec: typeof data.videoCodec === 'string' ? data.videoCodec : null,
      videoPixFmt: typeof data.videoPixFmt === 'string' ? data.videoPixFmt : null,
      needsTranscode: Boolean(data.needsTranscode),
      audioTracks: Array.isArray(data.audioTracks) ? data.audioTracks : [],
      subtitleTracks: Array.isArray(data.subtitleTracks) ? data.subtitleTracks : [],
      chapters: Array.isArray(data.chapters) ? data.chapters : [],
    };
  } catch {
    return emptyResult;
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

const DRIVE_VIDEO_EXTENSION_PATTERN =
  /\.(mp4|mkv|webm|mov|m4v|avi|ts|m2ts|mts|flv|ogv|wmv|mpg|mpeg)$/i;

/**
 * Recognizes video files even when Google Drive classifies `.mkv`, `.ts`, or
 * fansub releases as `application/octet-stream` or `application/x-matroska`.
 */
export function isDriveVideoItem(item: {
  name?: string | null;
  mimeType?: string | null;
}): boolean {
  const mime = (item.mimeType || '').toLowerCase();
  if (mime === DRIVE_FOLDER_MIME) return false;
  if (
    mime.startsWith('video/') ||
    mime === 'application/x-matroska' ||
    mime === 'application/vnd.rn-realmedia'
  ) {
    return true;
  }
  const name = (item.name || '').trim();
  return DRIVE_VIDEO_EXTENSION_PATTERN.test(name);
}

function upgradeDriveThumbnailUrl(rawUrl: string | null): string | null {
  if (!rawUrl) return null;
  if (/=s\d+(-[a-z0-9-]+)?$/i.test(rawUrl)) {
    return rawUrl.replace(/=s\d+(-[a-z0-9-]+)?$/i, '=s640');
  }
  return rawUrl;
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
      ? upgradeDriveThumbnailUrl(raw.thumbnailLink)
      : null;
  const webViewRaw =
    typeof raw.webViewLink === 'string' && raw.webViewLink.startsWith('https://')
      ? raw.webViewLink
      : buildDriveWebViewUrl(id, isFolder);
  const parentIds = Array.isArray(raw.parents)
    ? raw.parents.filter((p): p is string => typeof p === 'string' && p.length > 0)
    : undefined;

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
    parentIds,
  };
}

async function fetchDriveFilesPage(
  accessToken: string,
  queryParts: string[],
  pageSize = 100,
  signal?: AbortSignal,
  pageToken?: string | null
): Promise<{ items: GoogleDriveItem[]; nextPageToken: string | null }> {
  const url = new URL(DRIVE_API_BASE);
  url.searchParams.set('q', queryParts.join(' and '));
  url.searchParams.set(
    'fields',
    'nextPageToken,files(id,name,mimeType,size,modifiedTime,thumbnailLink,webViewLink,parents)'
  );
  url.searchParams.set('pageSize', String(Math.min(200, Math.max(1, pageSize))));
  url.searchParams.set('orderBy', 'folder,name_natural');
  url.searchParams.set('supportsAllDrives', 'true');
  url.searchParams.set('includeItemsFromAllDrives', 'true');
  if (pageToken) {
    url.searchParams.set('pageToken', pageToken);
  }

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
    nextPageToken?: string;
  };

  const normalized = (payload.files ?? [])
    .map(normalizeDriveFile)
    .filter((item): item is GoogleDriveItem => item !== null);

  return {
    items: normalized,
    nextPageToken:
      typeof payload.nextPageToken === 'string' ? payload.nextPageToken : null,
  };
}

async function fetchDriveFiles(
  accessToken: string,
  queryParts: string[],
  pageSize = 100,
  signal?: AbortSignal,
  maxPages = 3
): Promise<GoogleDriveItem[]> {
  const collected: GoogleDriveItem[] = [];
  let pageToken: string | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    const res = await fetchDriveFilesPage(
      accessToken,
      queryParts,
      pageSize,
      signal,
      pageToken
    );
    collected.push(...res.items);
    if (!res.nextPageToken) break;
    pageToken = res.nextPageToken;
  }
  return sortDriveEpisodes(collected);
}

/**
 * Lists folders and video files inside a specific Google Drive folder, or
 * searches across Drive when `query` is provided. Recognizes `.mkv`/`.ts` files
 * even when Drive reports `application/octet-stream`.
 */
export async function searchDriveAnimeMedia(
  accessToken: string,
  options: {
    query?: string;
    folderId?: string | null;
    signal?: AbortSignal;
  } = {}
): Promise<GoogleDriveItem[]> {
  const trimmedQuery = options.query?.trim() ?? '';
  if (trimmedQuery) {
    const mediaClause = `(mimeType = '${DRIVE_FOLDER_MIME}' or mimeType contains 'video/' or name contains '.mkv' or name contains '.mp4' or name contains '.webm')`;
    const parts: string[] = [
      'trashed = false',
      mediaClause,
      `name contains '${escapeDriveQueryValue(trimmedQuery)}'`,
    ];
    const items = await fetchDriveFiles(accessToken, parts, 80, options.signal, 1);
    return items.filter((item) => item.isFolder || isDriveVideoItem(item));
  }

  if (options.folderId) {
    const parts: string[] = [
      'trashed = false',
      `'${escapeDriveQueryValue(options.folderId)}' in parents`,
    ];
    const items = await fetchDriveFiles(accessToken, parts, 150, options.signal, 3);
    return items.filter((item) => item.isFolder || isDriveVideoItem(item));
  }

  const mediaClause = `(mimeType = '${DRIVE_FOLDER_MIME}' or mimeType contains 'video/' or name contains '.mkv' or name contains '.mp4')`;
  const items = await fetchDriveFiles(
    accessToken,
    ['trashed = false', mediaClause],
    80,
    options.signal,
    1
  );
  return items.filter((item) => item.isFolder || isDriveVideoItem(item));
}

/**
 * Lists all video episodes inside a linked Google Drive anime folder, including
 * `.mkv`/`.ts` files Drive stores as `application/octet-stream` and 1-level
 * season subfolders when the anime folder groups episodes inside subdirectories.
 */
export async function listDriveFolderVideos(
  accessToken: string,
  folderId: string,
  signal?: AbortSignal
): Promise<GoogleDriveItem[]> {
  const parts = [
    'trashed = false',
    `'${escapeDriveQueryValue(folderId)}' in parents`,
  ];
  const allEntries = await fetchDriveFiles(accessToken, parts, 150, signal, 4);
  const directVideos = allEntries.filter(
    (item) => !item.isFolder && isDriveVideoItem(item)
  );
  const subfolders = allEntries.filter((item) => item.isFolder);

  // If the linked folder wraps episodes inside season subfolders, scan 1 level deep
  if (directVideos.length <= 1 && subfolders.length > 0) {
    const nested: GoogleDriveItem[] = [...directVideos];
    const seen = new Set(directVideos.map((v) => v.id));
    for (const sub of subfolders.slice(0, 6)) {
      if (signal?.aborted) break;
      try {
        const subEntries = await fetchDriveFiles(
          accessToken,
          [
            'trashed = false',
            `'${escapeDriveQueryValue(sub.id)}' in parents`,
            `mimeType != '${DRIVE_FOLDER_MIME}'`,
          ],
          150,
          signal,
          2
        );
        for (const item of subEntries) {
          if (isDriveVideoItem(item) && !seen.has(item.id)) {
            seen.add(item.id);
            nested.push(item);
          }
        }
      } catch {
        // Ignore individual subfolder access failures
      }
    }
    return sortDriveEpisodes(nested);
  }

  return sortDriveEpisodes(directVideos);
}

/**
 * Given a single Google Drive video file ID, fetches sibling video episodes from
 * its parent folder so the Cinema Episodes Drawer displays the full season list.
 */
export async function listSiblingDriveVideos(
  accessToken: string,
  fileId: string,
  knownParentId?: string | null,
  signal?: AbortSignal
): Promise<{ parentFolderId: string | null; videos: GoogleDriveItem[] }> {
  let parentId = knownParentId?.trim() || null;

  if (!parentId) {
    const url = `${DRIVE_API_BASE}/${encodeURIComponent(fileId)}?fields=parents&supportsAllDrives=true`;
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
      signal,
    });
    if (res.status === 401 || res.status === 403) {
      throw new GoogleDriveAuthExpiredError();
    }
    if (res.ok) {
      const data = (await res.json()) as { parents?: string[] };
      parentId =
        Array.isArray(data.parents) && typeof data.parents[0] === 'string'
          ? data.parents[0]
          : null;
    }
  }

  if (!parentId) {
    return { parentFolderId: null, videos: [] };
  }

  const videos = await listDriveFolderVideos(accessToken, parentId, signal);
  return { parentFolderId: parentId, videos };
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

  return decodeSubtitleBytes(await response.arrayBuffer());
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

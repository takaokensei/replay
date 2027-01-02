import { OfflineEpisode } from './OfflineEpisode';
import { nativeMediaEnabled } from '@/src/lib/native-media';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronRight,
  Cloud,
  ExternalLink,
  Film,
  Folder,
  FolderOpen,
  HardDrive,
  Loader2,
  MoreHorizontal,
  Play,
  RefreshCw,
  Search,
  Tv,
  Unlink,
  Upload,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/src/components/ui/dialog';
import { Button } from '@/src/components/ui/button';
import {
  AnimeCinemaPlayer,
  type CinemaEpisodeItem,
} from '@/src/components/AnimeCinemaPlayer';
import { useAuth } from '@/src/hooks/useAuth';
import { useI18n } from '@/src/hooks/useI18n';
import { buildApiUrl, isTauriRuntime, openExternalUrl } from '@/src/lib/api';
import {
  GoogleDriveAuthExpiredError,
  buildDriveWebViewUrl,
  formatDriveFileSize,
  listDriveFolderSubtitles,
  listDriveFolderVideos,
  listSiblingDriveVideos,
  parseEpisodeNumberFromFilename,
  removeLinkedDriveSource,
  saveLinkedDriveSource,
  searchDriveAnimeMedia,
  type GoogleDriveItem,
  type LinkedDriveSource,
} from '@/src/lib/google-drive';
import {
  organizeDriveEpisodes,
  type ClassifiedDriveEpisode,
  type OfficialAnimeEpisodeMeta,
} from '@/src/lib/drive-episodes';
import {
  matchAnimeToIndexedDriveFolder,
  type DriveIndexSnapshot,
} from '@/src/lib/drive-indexer';
import { loadAllEpisodeResumes } from '@/src/lib/player-prefs';
import { formatCleanEpisodeTitle, formatVideoTime } from '@/src/lib/player-utils';
import { interpolate } from '@/src/lib/i18n';
import { cn } from '@/src/lib/utils';

interface AnimeWatchDriveModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  animeKey: string;
  animeTitle: string;
  alternateTitles?: string[];
  coverUrl?: string | null;
  backdropUrl?: string | null;
  summary?: string | null;
  releaseYear?: number | null;
  rating?: number | null;
  studio?: string | null;
  genre?: string | null;
  episodesWatched: number;
  totalEpisodes: number | null;
  linkedSource: LinkedDriveSource | null;
  onLinkedSourceChange: (source: LinkedDriveSource | null) => void;
  onMarkEpisodeWatched: (nextEpisode: number) => Promise<void> | void;
  profileId?: string;
  driveIndexSnapshot?: DriveIndexSnapshot | null;
  initialBrowse?: boolean;
}

interface BreadcrumbNode {
  id: string | null;
  name: string;
}

function GoogleSignInMaterialButton({
  label,
  loading,
  onClick,
}: {
  label: string;
  loading: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={loading}
      className="gsi-material-button inline-flex items-center justify-center gap-3 rounded-[10px] border border-[#747775]/40 bg-white px-4 py-2.5 text-[14px] font-medium text-[#1F1F1F] shadow-xs transition-colors hover:bg-[#F7F8F8] active:bg-[#EFEFEF] disabled:opacity-60 cursor-pointer dark:border-[#8E918F]/45 dark:bg-[#131314] dark:text-[#E3E3E3] dark:hover:bg-[#1E1F20]"
    >
      <span className="h-[18px] w-[18px] shrink-0" aria-hidden="true">
        {loading ? (
          <Loader2 className="h-[18px] w-[18px] animate-spin text-[var(--accent)]" />
        ) : (
          <svg
            version="1.1"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 48 48"
            className="block h-full w-full"
          >
            <path
              fill="#EA4335"
              d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
            />
            <path
              fill="#4285F4"
              d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
            />
            <path
              fill="#FBBC05"
              d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
            />
            <path
              fill="#34A853"
              d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
            />
            <path fill="none" d="M0 0h48v48H0z" />
          </svg>
        )}
      </span>
      <span className="whitespace-nowrap">{label}</span>
    </button>
  );
}

function toCinemaDriveEpisode(
  item: GoogleDriveItem,
  officialMeta?: OfficialAnimeEpisodeMeta | null
): CinemaEpisodeItem {
  return {
    id: item.id,
    name: item.name,
    source: 'drive',
    driveFileId: item.id,
    mimeType: item.mimeType,
    sizeBytes: item.sizeBytes,
    episodeNumber: item.episodeNumber,
    thumbnailUrl: item.thumbnailUrl,
    officialTitle: officialMeta?.title ?? null,
  };
}

type EpisodeCategoryTab = 'episodes' | 'specials' | 'extras' | 'duplicates' | 'all';

export function AnimeWatchDriveModal({
  open,
  onOpenChange,
  animeKey,
  animeTitle,
  alternateTitles,
  coverUrl,
  backdropUrl = null,
  summary = null,
  releaseYear = null,
  rating = null,
  studio = null,
  genre = null,
  episodesWatched,
  totalEpisodes,
  linkedSource,
  onLinkedSourceChange,
  onMarkEpisodeWatched,
  profileId,
  driveIndexSnapshot = null,
  initialBrowse = false,
}: AnimeWatchDriveModalProps) {
  const { t, locale } = useI18n();
  const isPt = locale === 'pt-BR';
  const { user, driveAccessToken, connectGoogleDrive, clearDriveAccessToken } = useAuth();
  const localFileInputRef = useRef<HTMLInputElement | null>(null);
  const localObjectUrlsRef = useRef<string[]>([]);
  const [failedEpisodeThumbIds, setFailedEpisodeThumbIds] = useState<
    Record<string, boolean>
  >({});

  const effectiveLinkedSource = useMemo(
    () =>
      linkedSource ??
      matchAnimeToIndexedDriveFolder(
        animeTitle,
        driveIndexSnapshot,
        alternateTitles
      ),
    [linkedSource, animeTitle, driveIndexSnapshot, alternateTitles]
  );

  const [connecting, setConnecting] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  const [searchQuery, setSearchQuery] = useState(animeTitle);
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbNode[]>([]);
  const [driveItems, setDriveItems] = useState<GoogleDriveItem[]>([]);
  const [folderVideos, setFolderVideos] = useState<GoogleDriveItem[]>([]);
  const [folderSubtitles, setFolderSubtitles] = useState<GoogleDriveItem[]>([]);
  const [activeVideo, setActiveVideo] = useState<GoogleDriveItem | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const dialogContentRef = useRef<HTMLDivElement | null>(null);

  // Integrated Apple TV+ / Netflix Cinema OSD Player state
  const [cinemaOpen, setCinemaOpen] = useState(false);
  const [cinemaEpisodes, setCinemaEpisodes] = useState<CinemaEpisodeItem[]>([]);
  const [cinemaActiveEpisode, setCinemaActiveEpisode] =
    useState<CinemaEpisodeItem | null>(null);
  const [cinemaInitialMode, setCinemaInitialMode] = useState<'auto' | 'osd' | 'cloud'>('auto');

  // Official MAL episode metadata + organized view tabs + right-click context menu
  const [officialEpisodes, setOfficialEpisodes] = useState<OfficialAnimeEpisodeMeta[]>([]);
  const [episodeTab, setEpisodeTab] = useState<EpisodeCategoryTab>('episodes');
  const [episodeFilterQuery, setEpisodeFilterQuery] = useState('');
  const [episodeContextMenu, setEpisodeContextMenu] = useState<{
    entry: ClassifiedDriveEpisode;
    x: number;
    y: number;
  } | null>(null);

  const resolvedMalId = useMemo(() => {
    const match = /^mal-(\d+)$/i.exec(animeKey.trim());
    return match ? Number(match[1]) : null;
  }, [animeKey]);

  const officialEpisodesByNumber = useMemo(() => {
    const map = new Map<number, OfficialAnimeEpisodeMeta>();
    for (const ep of officialEpisodes) {
      map.set(ep.number, ep);
    }
    return map;
  }, [officialEpisodes]);

  const organizedEpisodes = useMemo(
    () =>
      organizeDriveEpisodes(
        folderVideos,
        animeTitle,
        officialEpisodesByNumber,
        locale
      ),
    [folderVideos, animeTitle, officialEpisodesByNumber, locale]
  );

  const currentFolder = breadcrumbs.length
    ? breadcrumbs[breadcrumbs.length - 1]
    : null;

  const revokeLocalObjectUrls = useCallback(() => {
    for (const url of localObjectUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    localObjectUrlsRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      revokeLocalObjectUrls();
    };
  }, [revokeLocalObjectUrls]);

  // Reset search query & local UI state when opening for a new anime
  useEffect(() => {
    if (!open) {
      setCinemaOpen(false);
      setEpisodeContextMenu(null);
      return;
    }
    setSearchQuery(animeTitle);
    setBreadcrumbs([]);
    setErrorMsg(null);
    setEpisodeTab('episodes');
    setEpisodeFilterQuery('');
    setEpisodeContextMenu(null);
    setBrowsing(Boolean(initialBrowse) || !effectiveLinkedSource);
  }, [open, animeTitle, effectiveLinkedSource, initialBrowse]);

  // Fetch official MAL episode titles once per anime when modal opens
  useEffect(() => {
    if (!open || (!resolvedMalId && !animeTitle.trim())) return;
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (resolvedMalId) params.set('malId', String(resolvedMalId));
    if (animeTitle.trim()) params.set('title', animeTitle.trim());

    fetch(buildApiUrl(`/api/anime/episodes?${params.toString()}`), {
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { episodes?: OfficialAnimeEpisodeMeta[] } | null) => {
        if (controller.signal.aborted) return;
        if (Array.isArray(data?.episodes)) {
          setOfficialEpisodes(data.episodes);
        } else {
          setOfficialEpisodes([]);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setOfficialEpisodes([]);
        }
      });

    return () => controller.abort();
  }, [open, resolvedMalId, animeTitle]);

  // Keep activeVideo aligned with the deduplicated primary episode list once organized
  useEffect(() => {
    if (organizedEpisodes.primaryPlaylist.length === 0) return;
    const nextEpNumber = episodesWatched + 1;
    const currentInPrimary = activeVideo
      ? organizedEpisodes.primaryPlaylist.find((e) => e.item.id === activeVideo.id)
      : null;
    if (currentInPrimary) {
      if (activeVideo && activeVideo.episodeNumber !== currentInPrimary.item.episodeNumber) {
        setActiveVideo(currentInPrimary.item);
      }
      return;
    }
    const preferred =
      organizedEpisodes.episodes.find((e) => e.episodeNumber === nextEpNumber) ??
      organizedEpisodes.episodes[
        Math.min(episodesWatched, Math.max(0, organizedEpisodes.episodes.length - 1))
      ] ??
      organizedEpisodes.primaryPlaylist[0];
    if (preferred) {
      setActiveVideo(preferred.item);
    }
  }, [organizedEpisodes, episodesWatched, activeVideo]);

  // Close episode context menu on window resize or scroll
  useEffect(() => {
    if (!episodeContextMenu) return;
    const closeMenu = () => setEpisodeContextMenu(null);
    window.addEventListener('resize', closeMenu);
    return () => window.removeEventListener('resize', closeMenu);
  }, [episodeContextMenu]);

  const handleDriveError = useCallback(
    (err: unknown) => {
      if (err instanceof GoogleDriveAuthExpiredError) {
        clearDriveAccessToken();
        setErrorMsg(t.driveWatch.sessionExpired);
        return;
      }
      setErrorMsg(t.driveWatch.loadError);
    },
    [clearDriveAccessToken, t.driveWatch.loadError, t.driveWatch.sessionExpired]
  );

  // Load browse results when browsing Drive
  const runBrowse = useCallback(
    async (
      token: string,
      opts: { query?: string; folderId?: string | null },
      signal?: AbortSignal
    ) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const items = await searchDriveAnimeMedia(token, {
          query: opts.query,
          folderId: opts.folderId,
          signal,
        });
        if (!signal?.aborted) {
          setDriveItems(items);
        }
      } catch (err) {
        if (!signal?.aborted) {
          handleDriveError(err);
        }
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [handleDriveError]
  );

  // When linked (or auto-indexed) to a folder or single file and not browsing, load ALL episodes & sidecar subtitles
  useEffect(() => {
    if (!open || !driveAccessToken || browsing || !effectiveLinkedSource) return;

    const controller = new AbortController();
    setLoading(true);
    setErrorMsg(null);

    if (effectiveLinkedSource.kind === 'video') {
      const singleVideo: GoogleDriveItem = {
        id: effectiveLinkedSource.id,
        name: effectiveLinkedSource.name,
        mimeType: effectiveLinkedSource.mimeType,
        isFolder: false,
        sizeBytes: null,
        modifiedTime: null,
        thumbnailUrl: null,
        webViewLink: buildDriveWebViewUrl(effectiveLinkedSource.id, false),
        episodeNumber: parseEpisodeNumberFromFilename(effectiveLinkedSource.name),
      };
      // Automatically discover sibling episodes in the same parent folder so Ep 1..N all appear
      void listSiblingDriveVideos(
        driveAccessToken,
        effectiveLinkedSource.id,
        null,
        controller.signal
      )
        .then(async ({ parentFolderId, videos }) => {
          if (controller.signal.aborted) return;
          const resolvedVideos =
            videos.length > 0 ? videos : [singleVideo];
          setFolderVideos(resolvedVideos);
          const matchedActive =
            resolvedVideos.find((v) => v.id === effectiveLinkedSource.id) ??
            resolvedVideos[0];
          setActiveVideo(matchedActive);

          if (parentFolderId) {
            try {
              const subs = await listDriveFolderSubtitles(
                driveAccessToken,
                parentFolderId,
                controller.signal
              );
              if (!controller.signal.aborted) {
                setFolderSubtitles(subs);
              }
            } catch {
              // Ignore sidecar subtitle fetch failures
            }
          } else {
            setFolderSubtitles([]);
          }
        })
        .catch((err) => {
          if (controller.signal.aborted) return;
          if (err instanceof GoogleDriveAuthExpiredError) {
            handleDriveError(err);
            return;
          }
          setFolderVideos([singleVideo]);
          setFolderSubtitles([]);
          setActiveVideo(singleVideo);
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setLoading(false);
          }
        });

      return () => controller.abort();
    }

    void Promise.allSettled([
      listDriveFolderVideos(driveAccessToken, effectiveLinkedSource.id, controller.signal),
      listDriveFolderSubtitles(driveAccessToken, effectiveLinkedSource.id, controller.signal),
    ])
      .then(([videosRes, subsRes]) => {
        if (controller.signal.aborted) return;
        if (videosRes.status === 'rejected') {
          handleDriveError(videosRes.reason);
          return;
        }
        const videos = videosRes.value;
        const subs = subsRes.status === 'fulfilled' ? subsRes.value : [];
        setFolderVideos(videos);
        setFolderSubtitles(subs);
        if (videos.length === 0) {
          setActiveVideo(null);
          return;
        }
        const nextEpNumber = episodesWatched + 1;
        const matchedNext =
          videos.find((v) => v.episodeNumber === nextEpNumber) ??
          videos[Math.min(episodesWatched, videos.length - 1)] ??
          videos[0];
        setActiveVideo(matchedNext);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [
    open,
    driveAccessToken,
    browsing,
    effectiveLinkedSource,
    episodesWatched,
    handleDriveError,
  ]);

  // Trigger initial Drive browse when connected and in browse mode
  useEffect(() => {
    if (!open || !driveAccessToken || !browsing) return;
    const controller = new AbortController();
    void runBrowse(
      driveAccessToken,
      currentFolder
        ? { folderId: currentFolder.id }
        : { query: searchQuery.trim() || undefined },
      controller.signal
    );
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, driveAccessToken, browsing, currentFolder?.id]);

  const handleConnect = async () => {
    setConnecting(true);
    setErrorMsg(null);
    try {
      const token = await connectGoogleDrive();
      if (!token) {
        setErrorMsg(t.driveWatch.connectCancelled);
      }
    } catch (error) {
      setErrorMsg(error instanceof Error && error.name === 'GoogleAuthError' ? error.message : t.driveWatch.connectError);
    } finally {
      setConnecting(false);
    }
  };

  const handleLaunchDriveCinema = (
    targetVideo: GoogleDriveItem,
    allVideos: GoogleDriveItem[],
    playbackMode: 'auto' | 'osd' | 'cloud' = 'auto'
  ) => {
    const mapped = allVideos.map((v) =>
      toCinemaDriveEpisode(
        v,
        v.episodeNumber !== null
          ? officialEpisodesByNumber.get(v.episodeNumber) ?? null
          : null
      )
    );
    const chosen =
      mapped.find((ep) => ep.id === targetVideo.id) ??
      toCinemaDriveEpisode(
        targetVideo,
        targetVideo.episodeNumber !== null
          ? officialEpisodesByNumber.get(targetVideo.episodeNumber) ?? null
          : null
      );
    const finalEpisodes = mapped.some((ep) => ep.id === chosen.id)
      ? mapped
      : [chosen, ...mapped];
    setEpisodeContextMenu(null);
    setCinemaInitialMode(playbackMode);
    setCinemaEpisodes(finalEpisodes);
    setCinemaActiveEpisode(chosen);
    setCinemaOpen(true);
  };

  const openEpisodeContextMenuAt = useCallback(
    (entry: ClassifiedDriveEpisode, clientX: number, clientY: number) => {
      const container = dialogContentRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const menuWidth = 264;
      const menuHeight =
        entry.episodeNumber && entry.episodeNumber > episodesWatched ? 252 : 206;
      const relX = clientX - rect.left;
      const relY = clientY - rect.top;
      const clampedX = Math.max(12, Math.min(relX, rect.width - menuWidth - 12));
      const clampedY = Math.max(12, Math.min(relY, rect.height - menuHeight - 12));
      setEpisodeContextMenu({ entry, x: clampedX, y: clampedY });
    },
    [episodesWatched]
  );

  const handleLocalFilesSelected = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    revokeLocalObjectUrls();

    const mapped: CinemaEpisodeItem[] = Array.from(files)
      .map((file, idx) => {
        const objectUrl = URL.createObjectURL(file);
        localObjectUrlsRef.current.push(objectUrl);
        return {
          id: `local-${idx}-${file.name}`,
          name: file.name,
          source: 'local' as const,
          localUrl: objectUrl,
          mimeType: file.type,
          sizeBytes: file.size || null,
          episodeNumber: parseEpisodeNumberFromFilename(file.name),
        };
      })
      .sort((a, b) => {
        if (a.episodeNumber !== null && b.episodeNumber !== null) {
          if (a.episodeNumber !== b.episodeNumber) {
            return a.episodeNumber - b.episodeNumber;
          }
        } else if (a.episodeNumber !== null) {
          return -1;
        } else if (b.episodeNumber !== null) {
          return 1;
        }
        return a.name.localeCompare(b.name, undefined, { numeric: true });
      });

    if (mapped.length === 0) return;

    const nextEpNumber = episodesWatched + 1;
    const initial =
      mapped.find((ep) => ep.episodeNumber === nextEpNumber) ?? mapped[0];
    setCinemaEpisodes(mapped);
    setCinemaActiveEpisode(initial);
    setCinemaOpen(true);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!driveAccessToken) return;
    setBreadcrumbs([]);
    void runBrowse(driveAccessToken, { query: searchQuery.trim() || undefined });
  };

  const handleShowAllFolders = () => {
    if (!driveAccessToken) return;
    setSearchQuery('');
    setBreadcrumbs([]);
    void runBrowse(driveAccessToken, {});
  };

  const handleOpenFolder = (folder: GoogleDriveItem) => {
    setSearchQuery('');
    setBreadcrumbs((prev) => [...prev, { id: folder.id, name: folder.name }]);
  };

  const handleLinkSource = (item: GoogleDriveItem) => {
    const nextSource: LinkedDriveSource = {
      id: item.id,
      name: item.name,
      kind: item.isFolder ? 'folder' : 'video',
      mimeType: item.mimeType,
      linkedAt: new Date().toISOString(),
    };
    saveLinkedDriveSource(animeKey, nextSource);
    onLinkedSourceChange(nextSource);
    if (!item.isFolder) {
      const siblingVideosInView = driveItems.filter((d) => !d.isFolder);
      const playlist =
        siblingVideosInView.length > 1 &&
        siblingVideosInView.some((d) => d.id === item.id)
          ? siblingVideosInView
          : [item];
      setActiveVideo(item);
      setFolderVideos(playlist);
      handleLaunchDriveCinema(item, playlist);
    }
    setBrowsing(false);
  };

  const handleUnlink = () => {
    removeLinkedDriveSource(animeKey);
    onLinkedSourceChange(null);
    setActiveVideo(null);
    setFolderVideos([]);
    setBrowsing(true);
  };

  const handleOpenExternal = (e: React.MouseEvent, url: string) => {
    if (isTauriRuntime()) {
      e.preventDefault();
      void openExternalUrl(url);
    }
  };

  const nextMarkableEpisode = useMemo(() => {
    if (activeVideo?.episodeNumber && activeVideo.episodeNumber > episodesWatched) {
      return activeVideo.episodeNumber;
    }
    const candidate = episodesWatched + 1;
    if (totalEpisodes && candidate > totalEpisodes) return null;
    return candidate;
  }, [activeVideo?.episodeNumber, episodesWatched, totalEpisodes]);

  const showPlayerView = Boolean(driveAccessToken && effectiveLinkedSource && !browsing);
  const resumeSnapshot = useMemo(
    () => (open ? loadAllEpisodeResumes() : {}),
    [open, cinemaOpen]
  );

  const heroArtUrl =
    backdropUrl ||
    activeVideo?.thumbnailUrl ||
    folderVideos[0]?.thumbnailUrl ||
    coverUrl ||
    null;

  const activeResumeEntry = activeVideo
    ? resumeSnapshot[`drive:${activeVideo.id}`] ?? null
    : null;

  return (
    <>
      <input
        ref={localFileInputRef}
        type="file"
        accept="video/*"
        multiple
        data-testid="local-video-file-input"
        onChange={(e) => {
          handleLocalFilesSelected(e.target.files);
          e.target.value = '';
        }}
        className="sr-only"
      />

      {/* Suspend the source dialog’s focus trap while Cinema owns the keyboard. */}
      <Dialog open={open && !cinemaOpen} onOpenChange={onOpenChange}>
        <DialogContent
          ref={dialogContentRef}
          flush
          onEscapeKeyDown={(e) => {
            if (episodeContextMenu) {
              e.preventDefault();
              setEpisodeContextMenu(null);
              return;
            }
            if (cinemaOpen) e.preventDefault();
          }}
          onPointerDownOutside={(e) => {
            if (cinemaOpen) e.preventDefault();
          }}
          onInteractOutside={(e) => {
            if (cinemaOpen) e.preventDefault();
          }}
          className={cn(
            showPlayerView
              ? 'sm:max-w-[920px] bg-[#0B0C10] text-white border-white/12'
              : 'sm:max-w-[620px]'
          )}
          data-testid="anime-watch-drive-modal"
        >
          {/* Compact Header (hidden in Cinema Streaming Hub mode so the full-bleed hero breathes) */}
          {!showPlayerView && (
            <div className="shrink-0 border-b border-[var(--border-hairline)] px-5 pt-4 pb-4 sm:px-6 sm:pt-5">
              <DialogHeader>
                <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-tertiary)]">
                  <HardDrive className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span>Google Drive</span>
                  {effectiveLinkedSource && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="truncate text-[var(--text-secondary)]">
                        {effectiveLinkedSource.name}
                      </span>
                    </>
                  )}
                </div>
                <DialogTitle className="text-[19px] sm:text-[21px]">
                  {interpolate(t.driveWatch.modalTitle, { title: animeTitle })}
                </DialogTitle>
                <DialogDescription>{t.driveWatch.pickerSubtitle}</DialogDescription>
              </DialogHeader>
            </div>
          )}

          {/* Body */}
          <div
            className={cn(
              'flex-1 overflow-y-auto overscroll-contain',
              showPlayerView ? 'p-0' : 'px-5 py-5 sm:px-6 space-y-5'
            )}
          >
            {!driveAccessToken ? (
              /* 1. Google Sign-In / Drive Permission Screen + Local Cinema Player Option */
              <div className="flex flex-col items-center justify-center text-center py-4 sm:py-6 space-y-5">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--bg-subtle)] text-[var(--accent)] ring-1 ring-inset ring-[var(--border-hairline)]">
                  <HardDrive className="h-6 w-6" strokeWidth={1.7} />
                </div>

                <div className="max-w-[42ch] space-y-1.5">
                  <h3 className="text-[16px] font-semibold text-[var(--text-primary)]">
                    {t.driveWatch.connectHeading}
                  </h3>
                  <p className="text-[13.5px] leading-[1.55] text-[var(--text-secondary)]">
                    {t.driveWatch.connectDescription}
                  </p>
                </div>

                {errorMsg && (
                  <p
                    role="alert"
                    className="text-[12.5px] font-medium text-[var(--danger)]"
                  >
                    {errorMsg}
                  </p>
                )}

                <GoogleSignInMaterialButton
                  label={t.driveWatch.signInWithGoogle}
                  loading={connecting}
                  onClick={() => void handleConnect()}
                />

                <p className="text-[11.5px] text-[var(--text-tertiary)] max-w-[44ch]">
                  {t.driveWatch.readOnlyNotice}
                </p>

                {/* Divider + Direct Local Video Playback in Cinema OSD Player */}
                <div className="w-full max-w-[420px] pt-2 space-y-3">
                  <div className="flex items-center gap-3 text-[11.5px] text-[var(--text-tertiary)]">
                    <span className="h-px flex-1 bg-[var(--border-hairline)]" />
                    <span>{t.driveWatch.orDivider}</span>
                    <span className="h-px flex-1 bg-[var(--border-hairline)]" />
                  </div>

                  <button
                    type="button"
                    onClick={() => localFileInputRef.current?.click()}
                    data-testid="open-local-video-button"
                    className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 px-4 py-3 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-surface)] text-[var(--text-primary)] ring-1 ring-inset ring-[var(--border-hairline)]">
                        <Upload className="h-4 w-4 text-[var(--accent)]" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-[13.5px] font-medium text-[var(--text-primary)]">
                          {t.driveWatch.openLocalVideo}
                        </p>
                        <p className="text-[11.5px] leading-snug text-[var(--text-tertiary)]">
                          {t.driveWatch.openLocalVideoHint}
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-tertiary)]" />
                  </button>
                </div>
              </div>
            ) : showPlayerView ? (
              /* 2. Apple TV+ / Netflix-Inspired Cinema Streaming Hub */
              <div data-testid="streaming-preview-hub" className="bg-[#0B0C10] text-white">
                {/* Hidden accessible dialog header for screen readers */}
                <DialogHeader className="sr-only">
                  <DialogTitle>{animeTitle}</DialogTitle>
                  <DialogDescription>{t.driveWatch.playerSubtitle}</DialogDescription>
                </DialogHeader>

                {/* Full-Bleed Widescreen Hero Stage */}
                <div className="relative min-h-[290px] sm:min-h-[340px] w-full overflow-hidden flex flex-col justify-end">
                  {heroArtUrl ? (
                    <img
                      src={heroArtUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center scale-[1.03] opacity-75"
                    />
                  ) : (
                    <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-[#191C26] to-[#0B0C10]" />
                  )}

                  {/* Measured cinema readability scrims */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0B0C10] via-[#0B0C10]/78 to-[#0B0C10]/20"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0B0C10] via-[#0B0C10]/35 to-black/35"
                  />

                  <div className="relative z-10 px-6 pt-12 pb-6 sm:px-8 sm:pb-7 max-w-[780px] space-y-3.5">
                    {/* Quiet editorial metadata row (clean truncated source name + zero orphan dots) */}
                    {(() => {
                      const rawSourceName = effectiveLinkedSource?.name?.trim() ?? '';
                      const looksLikeVideoFile =
                        effectiveLinkedSource?.kind === 'video' ||
                        /\.(mkv|mp4|webm|avi|mov)$/i.test(rawSourceName) ||
                        /^\[[^\]]+\]/.test(rawSourceName);
                      const cleanSourceName = looksLikeVideoFile
                        ? formatCleanEpisodeTitle(rawSourceName, animeTitle) ||
                          (isPt ? 'Google Drive' : 'Google Drive')
                        : rawSourceName || 'Google Drive';
                      const metaSegments: string[] = [];
                      if (releaseYear) metaSegments.push(String(releaseYear));
                      if (studio) metaSegments.push(studio);
                      const mainEpisodeCount =
                        organizedEpisodes.episodes.length > 0
                          ? organizedEpisodes.episodes.length
                          : folderVideos.length;
                      if (mainEpisodeCount > 0) {
                        metaSegments.push(
                          isPt
                            ? `${mainEpisodeCount} ${mainEpisodeCount === 1 ? 'episódio' : 'episódios'}`
                            : `${mainEpisodeCount} ${mainEpisodeCount === 1 ? 'episode' : 'episodes'}`
                        );
                      }
                      if (rating && rating > 0) {
                        metaSegments.push(`${rating.toFixed(1)} / 5`);
                      }

                      return (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] font-medium text-white/68 tabular-nums pr-8">
                          <span
                            title={rawSourceName || undefined}
                            className="inline-flex max-w-[260px] items-center gap-1.5 text-[#5AC8FA]"
                          >
                            <HardDrive className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">{cleanSourceName}</span>
                          </span>
                          {metaSegments.map((seg, idx) => (
                            <span key={`${seg}-${idx}`} className="inline-flex items-center gap-2 whitespace-nowrap">
                              <span aria-hidden="true" className="text-white/35">·</span>
                              <span>{seg}</span>
                            </span>
                          ))}
                        </div>
                      );
                    })()}

                    <h2 className="apple-display text-[26px] sm:text-[34px] font-bold leading-[1.08] tracking-[-0.03em] text-white text-balance">
                      {animeTitle}
                    </h2>

                    {summary ? (
                      <p className="line-clamp-3 text-[13.5px] leading-[1.58] text-white/74 max-w-[56ch]">
                        {summary}
                      </p>
                    ) : genre ? (
                      <p className="text-[13px] text-white/62">{genre}</p>
                    ) : null}

                    {errorMsg && (
                      <p
                        role="alert"
                        className="rounded-xl border border-[#FF453A]/35 bg-[#FF453A]/12 px-3.5 py-2 text-[12.5px] text-[#FF6961]"
                      >
                        {errorMsg}
                      </p>
                    )}

                    {/* Primary Cinema Actions — single balanced row on desktop */}
                    <div className="pt-1 flex flex-wrap items-center gap-2.5">
                      {loading ? (
                        <div className="inline-flex h-10 sm:h-11 items-center gap-2.5 rounded-full bg-white/12 px-5 text-[13.5px] font-medium text-white/85 backdrop-blur-md">
                          <Loader2 className="h-4 w-4 animate-spin text-[#0A84FF]" />
                          <span>{t.driveWatch.loadingEpisodes}</span>
                        </div>
                      ) : activeVideo ? (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              handleLaunchDriveCinema(
                                activeVideo,
                                organizedEpisodes.primaryPlaylist.map((e) => e.item),
                                'osd'
                              )
                            }
                            data-testid="launch-drive-cinema-button"
                            className="inline-flex h-10 sm:h-11 items-center gap-2 rounded-full bg-white px-5 text-[13.5px] font-semibold text-black shadow-[0_10px_28px_rgba(0,0,0,0.45)] transition-transform duration-150 hover:bg-white/92 active:scale-[0.98] whitespace-nowrap cursor-pointer"
                          >
                            <Play className="h-4 w-4 fill-current shrink-0" />
                            <span>
                              {activeResumeEntry && activeResumeEntry.positionSeconds > 15
                                ? isPt
                                  ? `Continuar Ep. ${activeVideo.episodeNumber ?? 1} · ${formatVideoTime(activeResumeEntry.positionSeconds)}`
                                  : `Resume Ep. ${activeVideo.episodeNumber ?? 1} · ${formatVideoTime(activeResumeEntry.positionSeconds)}`
                                : activeVideo.episodeNumber
                                  ? isPt
                                    ? `Assistir Episódio ${activeVideo.episodeNumber}`
                                    : `Play Episode ${activeVideo.episodeNumber}`
                                  : t.driveWatch.watchNow}
                            </span>
                          </button>

                          {nextMarkableEpisode !== null && (
                            <button
                              type="button"
                              onClick={() =>
                                void onMarkEpisodeWatched(nextMarkableEpisode)
                              }
                              className="inline-flex h-10 sm:h-11 items-center gap-2 rounded-full border border-white/16 bg-white/10 px-4 text-[13px] font-medium text-white backdrop-blur-md transition-colors hover:bg-white/16 whitespace-nowrap cursor-pointer"
                            >
                              <Check className="h-3.5 w-3.5 text-[#30D158] shrink-0" />
                              <span>
                                {interpolate(t.driveWatch.markEpisodeWatched, {
                                  episode: nextMarkableEpisode,
                                })}
                              </span>
                            </button>
                          )}

                          {activeVideo.webViewLink && (
                            <a
                              href={activeVideo.webViewLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) =>
                                activeVideo.webViewLink &&
                                handleOpenExternal(e, activeVideo.webViewLink)
                              }
                              className="inline-flex h-10 sm:h-11 items-center gap-1.5 rounded-full border border-white/14 bg-white/6 px-3.5 text-[13px] font-medium text-white/85 transition-colors hover:bg-white/14 hover:text-white whitespace-nowrap"
                            >
                              <span>{t.driveWatch.openInDrive}</span>
                              <ExternalLink className="h-3.5 w-3.5 opacity-70 shrink-0" />
                            </a>
                          )}
                        </>
                      ) : null}
                    </div>
                  </div>
                </div>

                {/* Episodes Grid with 16:9 Thumbnails */}
                <div className="px-6 py-6 sm:px-8 space-y-4 border-t border-white/10">
                  {loading ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {[0, 1, 2].map((i) => (
                        <div key={i} className="space-y-2">
                          <div className="aspect-video w-full rounded-xl bg-white/8 animate-pulse" />
                          <div className="h-3.5 w-2/3 rounded-full bg-white/8 animate-pulse" />
                        </div>
                      ))}
                    </div>
                  ) : folderVideos.length === 0 ? (
                    <div className="rounded-2xl border border-white/10 bg-white/4 p-6 text-center space-y-2">
                      <p className="text-[14px] font-medium text-white">
                        {t.driveWatch.noVideosInFolder}
                      </p>
                      <p className="text-[12.5px] text-white/60">
                        {t.driveWatch.noVideosInFolderHint}
                      </p>
                    </div>
                  ) : (
                    (() => {
                      const hasCategories =
                        organizedEpisodes.specials.length > 0 ||
                        organizedEpisodes.extras.length > 0 ||
                        organizedEpisodes.duplicates.length > 0;
                      const activeTabKey: EpisodeCategoryTab =
                        episodeTab === 'episodes' && organizedEpisodes.episodes.length === 0
                          ? 'all'
                          : episodeTab;
                      const baseList: ClassifiedDriveEpisode[] =
                        activeTabKey === 'episodes'
                          ? organizedEpisodes.episodes
                          : activeTabKey === 'specials'
                            ? organizedEpisodes.specials
                            : activeTabKey === 'extras'
                              ? organizedEpisodes.extras
                              : activeTabKey === 'duplicates'
                                ? organizedEpisodes.duplicates
                                : organizedEpisodes.all;

                      const needle = episodeFilterQuery.trim().toLowerCase();
                      const visibleEntries = needle
                        ? baseList.filter(
                            (e) =>
                              e.displayTitle.toLowerCase().includes(needle) ||
                              e.item.name.toLowerCase().includes(needle) ||
                              (e.episodeNumber !== null &&
                                (`ep ${e.episodeNumber}` === needle ||
                                  String(e.episodeNumber).includes(needle)))
                          )
                        : baseList;

                      const playlistForTab = (
                        activeTabKey === 'episodes' || activeTabKey === 'specials'
                          ? organizedEpisodes.primaryPlaylist
                          : visibleEntries
                      ).map((e) => e.item);

                      const tabs: Array<{
                        id: EpisodeCategoryTab;
                        label: string;
                        count: number;
                      }> = [
                        {
                          id: 'episodes',
                          label: isPt ? 'Episódios' : 'Episodes',
                          count: organizedEpisodes.episodes.length,
                        },
                        ...(organizedEpisodes.specials.length > 0
                          ? [
                              {
                                id: 'specials' as const,
                                label: isPt ? 'Especiais' : 'Specials',
                                count: organizedEpisodes.specials.length,
                              },
                            ]
                          : []),
                        ...(organizedEpisodes.extras.length > 0
                          ? [
                              {
                                id: 'extras' as const,
                                label: isPt ? 'Extras' : 'Extras',
                                count: organizedEpisodes.extras.length,
                              },
                            ]
                          : []),
                        ...(organizedEpisodes.duplicates.length > 0
                          ? [
                              {
                                id: 'duplicates' as const,
                                label: isPt ? 'Duplicatas' : 'Duplicates',
                                count: organizedEpisodes.duplicates.length,
                              },
                            ]
                          : []),
                        ...(hasCategories
                          ? [
                              {
                                id: 'all' as const,
                                label: isPt ? 'Todos' : 'All',
                                count: organizedEpisodes.all.length,
                              },
                            ]
                          : []),
                      ];

                      return (
                        <>
                          <div className="flex flex-wrap items-center justify-between gap-2.5">
                            <div className="flex items-baseline gap-2.5">
                              <h3 className="apple-display text-[17px] font-semibold tracking-tight text-white">
                                {t.driveWatch.episodesInFolder}
                              </h3>
                              <span className="text-[12px] text-white/45">
                                {isPt
                                  ? 'Botão direito para escolher o player'
                                  : 'Right-click to choose player'}
                              </span>
                            </div>

                            {folderVideos.length > 12 && (
                              <div className="relative w-full sm:w-52">
                                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/40" />
                                <input
                                  type="search"
                                  value={episodeFilterQuery}
                                  onChange={(e) => setEpisodeFilterQuery(e.target.value)}
                                  placeholder={
                                    isPt ? 'Filtrar episódio...' : 'Filter episodes...'
                                  }
                                  aria-label={
                                    isPt ? 'Filtrar episódio' : 'Filter episodes'
                                  }
                                  className="h-8 w-full rounded-lg border border-white/12 bg-white/[0.06] pl-8 pr-2.5 text-[12.5px] text-white placeholder:text-white/40 focus:border-[#0A84FF] focus:bg-white/[0.1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A84FF]/60"
                                />
                              </div>
                            )}
                          </div>

                          {/* Segmented macOS Category Filter Bar */}
                          {hasCategories && (
                            <div
                              role="tablist"
                              aria-label={
                                isPt ? 'Categorias da pasta' : 'Folder categories'
                              }
                              className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-white/[0.06] p-1 ring-1 ring-inset ring-white/10"
                            >
                              {tabs.map((tab) => {
                                const selected = activeTabKey === tab.id;
                                return (
                                  <button
                                    key={tab.id}
                                    type="button"
                                    role="tab"
                                    aria-selected={selected}
                                    data-testid={`episode-tab-${tab.id}`}
                                    onClick={() => {
                                      setEpisodeTab(tab.id);
                                      setEpisodeContextMenu(null);
                                    }}
                                    className={cn(
                                      'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] font-medium transition-colors cursor-pointer',
                                      selected
                                        ? 'bg-[#0A84FF] text-white shadow-xs'
                                        : 'text-white/70 hover:bg-white/[0.08] hover:text-white'
                                    )}
                                  >
                                    <span>{tab.label}</span>
                                    <span
                                      className={cn(
                                        'tabular-nums text-[11px]',
                                        selected ? 'text-white/85' : 'text-white/45'
                                      )}
                                    >
                                      {tab.count}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {visibleEntries.length === 0 ? (
                            <p className="py-6 text-center text-[13px] text-white/55">
                              {isPt
                                ? 'Nenhum episódio corresponde ao filtro.'
                                : 'No episodes match this filter.'}
                            </p>
                          ) : (
                            <div
                              onScroll={() => {
                                if (episodeContextMenu) setEpisodeContextMenu(null);
                              }}
                              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 max-h-[340px] overflow-y-auto pr-1"
                            >
                              {visibleEntries.map((entry, idx) => {
                                const video = entry.item;
                                const isCurrent = activeVideo?.id === video.id;
                                const isWatched =
                                  entry.category === 'episode' &&
                                  entry.episodeNumber !== null &&
                                  entry.episodeNumber <= episodesWatched;
                                const saved = resumeSnapshot[`drive:${video.id}`];
                                const resumePct =
                                  saved && saved.durationSeconds > 0
                                    ? Math.min(
                                        100,
                                        Math.round(
                                          (saved.positionSeconds / saved.durationSeconds) *
                                            100
                                        )
                                      )
                                    : 0;
                                const thumb =
                                  video.thumbnailUrl && !failedEpisodeThumbIds[video.id]
                                    ? video.thumbnailUrl
                                    : null;
                                const badgeLabel =
                                  entry.category === 'episode' &&
                                  entry.episodeNumber !== null
                                    ? `Ep ${entry.episodeNumber}`
                                    : entry.specialLabel ??
                                      (entry.category === 'special'
                                        ? isPt
                                          ? 'Especial'
                                          : 'Special'
                                        : entry.category === 'extra'
                                          ? 'Extra'
                                          : `#${idx + 1}`);
                                const primaryHeading =
                                  entry.category === 'episode' &&
                                  entry.episodeNumber !== null &&
                                  entry.officialMeta?.title
                                    ? `${entry.episodeNumber}. ${entry.officialMeta.title}`
                                    : entry.displayTitle;
                                const metaLine = [
                                  entry.subtitleLine,
                                  formatDriveFileSize(video.sizeBytes),
                                  entry.isDuplicateCopy
                                    ? isPt
                                      ? `Cópia ${entry.copyNumber ?? 1}`
                                      : `Copy ${entry.copyNumber ?? 1}`
                                    : null,
                                ]
                                  .filter(Boolean)
                                  .join(' · ');

                                return (
                                  <div
                                    key={video.id}
                                    data-testid={`hub-episode-card-${video.id}`}
                                    onContextMenu={(e) => {
                                      e.preventDefault();
                                      setActiveVideo(video);
                                      openEpisodeContextMenuAt(
                                        entry,
                                        e.clientX,
                                        e.clientY
                                      );
                                    }}
                                    className={cn(
                                      'group/epcard relative flex flex-col text-left rounded-xl p-1.5 transition-colors',
                                      isCurrent
                                        ? 'bg-white/10 ring-1 ring-white/22'
                                        : 'hover:bg-white/6'
                                    )}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActiveVideo(video);
                                        handleLaunchDriveCinema(
                                          video,
                                          playlistForTab,
                                          'osd'
                                        );
                                      }}
                                      className="flex flex-col text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0A84FF] rounded-lg"
                                    >
                                      <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-white/8 ring-1 ring-white/10">
                                        {thumb ? (
                                          <img
                                            src={thumb}
                                            alt=""
                                            loading="lazy"
                                            referrerPolicy="no-referrer"
                                            onError={() =>
                                              setFailedEpisodeThumbIds((prev) => ({
                                                ...prev,
                                                [video.id]: true,
                                              }))
                                            }
                                            className="h-full w-full object-cover transition-transform duration-200 ease-out group-hover/epcard:scale-[1.04]"
                                          />
                                        ) : coverUrl ? (
                                          <img
                                            src={coverUrl}
                                            alt=""
                                            loading="lazy"
                                            referrerPolicy="no-referrer"
                                            className="h-full w-full object-cover opacity-55 scale-105"
                                          />
                                        ) : (
                                          <div className="flex h-full w-full items-center justify-center text-white/30">
                                            <Film className="h-6 w-6" />
                                          </div>
                                        )}

                                        <div
                                          aria-hidden="true"
                                          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent"
                                        />

                                        <span className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-150 group-hover/epcard:opacity-100">
                                          <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-black/65 text-white backdrop-blur-md ring-1 ring-white/25 shadow-lg">
                                            <Play className="h-4 w-4 fill-current translate-x-[0.5px]" />
                                          </span>
                                        </span>

                                        <span className="absolute left-2 bottom-2 rounded bg-black/75 px-1.5 py-0.5 text-[10.5px] font-semibold text-white/92 backdrop-blur-xs tabular-nums">
                                          {badgeLabel}
                                        </span>

                                        {isWatched && (
                                          <span
                                            aria-hidden="true"
                                            className="absolute left-2 top-2 inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#30D158] text-black shadow-xs"
                                          >
                                            <Check className="h-3 w-3" strokeWidth={3} />
                                          </span>
                                        )}

                                        {resumePct > 0 && (
                                          <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/22">
                                            <div
                                              style={{ width: `${resumePct}%` }}
                                              className="h-full bg-[#0A84FF]"
                                            />
                                          </div>
                                        )}
                                      </div>

                                      <div className="mt-2 px-1 space-y-0.5">
                                        <p
                                          title={primaryHeading}
                                          className="truncate text-[13px] font-semibold text-white group-hover/epcard:text-[#0A84FF] transition-colors"
                                        >
                                          {primaryHeading}
                                        </p>
                                        <p
                                          title={video.name}
                                          className="truncate text-[11.5px] text-white/52 tabular-nums"
                                        >
                                          {metaLine || video.name}
                                        </p>
                                      </div>
                                    </button>

                                    {/* Accessible player-options trigger (mirrors right-click menu) */}
                                    <button
                                      type="button"
                                      data-testid={`hub-episode-menu-btn-${video.id}`}
                                      aria-label={
                                        isPt
                                          ? `Opções de player para ${primaryHeading}`
                                          : `Player options for ${primaryHeading}`
                                      }
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setActiveVideo(video);
                                        const rect = e.currentTarget.getBoundingClientRect();
                                        openEpisodeContextMenuAt(
                                          entry,
                                          rect.left,
                                          rect.bottom + 6
                                        );
                                      }}
                                      className="absolute right-3 top-3 inline-flex h-7 w-7 items-center justify-center rounded-full bg-black/68 text-white/85 ring-1 ring-white/18 backdrop-blur-md opacity-0 transition-opacity group-hover/epcard:opacity-100 focus-visible:opacity-100 hover:bg-black/85 hover:text-white cursor-pointer"
                                    >
                                      <MoreHorizontal className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </>
                      );
                    })()
                  )}
                </div>
              </div>
            ) : (
              /* 3. Google Drive Folder & Video Browser */
              <div className="space-y-4">
                <form
                  onSubmit={handleSearchSubmit}
                  className="flex items-center gap-2"
                >
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-tertiary)]" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={t.driveWatch.searchPlaceholder}
                      aria-label={t.driveWatch.searchPlaceholder}
                      className="h-9 w-full rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] pl-8.5 pr-3 text-[13.5px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent)] focus:bg-[var(--bg-surface)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/40"
                    />
                  </div>
                  <Button
                    type="submit"
                    variant="secondary"
                    size="sm"
                    className="h-9 px-3.5"
                  >
                    {t.driveWatch.searchButton}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleShowAllFolders}
                    className="h-9 px-2.5 text-[12.5px]"
                  >
                    {t.driveWatch.allDrive}
                  </Button>
                </form>

                {/* Breadcrumbs */}
                {breadcrumbs.length > 0 && (
                  <nav
                    aria-label="Drive path"
                    className="flex flex-wrap items-center gap-1 text-[12.5px] text-[var(--text-secondary)]"
                  >
                    <button
                      type="button"
                      onClick={handleShowAllFolders}
                      className="hover:text-[var(--text-primary)] hover:underline cursor-pointer"
                    >
                      {t.driveWatch.myDrive}
                    </button>
                    {breadcrumbs.map((crumb, idx) => (
                      <span
                        key={crumb.id ?? idx}
                        className="inline-flex items-center gap-1"
                      >
                        <ChevronRight className="h-3.5 w-3.5 text-[var(--text-tertiary)]" />
                        <button
                          type="button"
                          onClick={() =>
                            setBreadcrumbs((prev) => prev.slice(0, idx + 1))
                          }
                          className={cn(
                            'cursor-pointer hover:underline',
                            idx === breadcrumbs.length - 1
                              ? 'font-medium text-[var(--text-primary)]'
                              : 'hover:text-[var(--text-primary)]'
                          )}
                        >
                          {crumb.name}
                        </button>
                      </span>
                    ))}
                  </nav>
                )}

                {errorMsg && (
                  <p
                    role="alert"
                    className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger)]/10 px-3.5 py-2.5 text-[13px] text-[var(--danger)]"
                  >
                    {errorMsg}
                  </p>
                )}

                {loading ? (
                  <div className="flex items-center justify-center gap-2.5 py-10 text-[13px] text-[var(--text-secondary)]">
                    <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
                    <span>{t.driveWatch.searchingDrive}</span>
                  </div>
                ) : driveItems.length === 0 ? (
                  <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 px-5 py-8 text-center space-y-2">
                    <p className="text-[14px] font-medium text-[var(--text-primary)]">
                      {t.driveWatch.emptyResults}
                    </p>
                    <p className="text-[12.5px] text-[var(--text-secondary)]">
                      {t.driveWatch.emptyResultsHint}
                    </p>
                  </div>
                ) : (
                  <ul className="max-h-[320px] overflow-y-auto divide-y divide-[var(--border-hairline)] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/35">
                    {driveItems.map((item) => (
                      <li
                        key={item.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-[var(--bg-hover)]/70 transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            item.isFolder
                              ? handleOpenFolder(item)
                              : handleLinkSource(item)
                          }
                          className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
                        >
                          {item.isFolder ? (
                            <Folder className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                          ) : (
                            <Film className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[13.5px] font-medium text-[var(--text-primary)]">
                              {item.name}
                            </p>
                            <p className="text-[11.5px] text-[var(--text-tertiary)] tabular-nums">
                              {item.isFolder
                                ? t.driveWatch.folderLabel
                                : [
                                    item.episodeNumber
                                      ? interpolate(
                                          t.animeInsights.episodeTileAria,
                                          { episode: item.episodeNumber }
                                        )
                                      : t.driveWatch.videoLabel,
                                    formatDriveFileSize(item.sizeBytes),
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                            </p>
                          </div>
                        </button>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {item.isFolder ? (
                            <>
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => handleLinkSource(item)}
                                className="h-7.5 px-2.5 text-[12px]"
                              >
                                {t.driveWatch.linkFolder}
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => handleOpenFolder(item)}
                                aria-label={item.name}
                                className="h-7.5 w-7.5"
                              >
                                <ChevronRight className="h-4 w-4" />
                              </Button>
                            </>
                          ) : (
                            <Button
                              type="button"
                              variant="primary"
                              size="sm"
                              onClick={() => handleLinkSource(item)}
                              className="h-7.5 px-2.5 text-[12px]"
                            >
                              <Play className="h-3 w-3 fill-current" />
                              <span>{t.driveWatch.watchNow}</span>
                            </Button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          {open && nativeMediaEnabled() && user?.uid && profileId && typeof navigator.storage?.getDirectory === 'function' && (
            <OfflineEpisode
              key={JSON.stringify([user.uid, profileId, animeKey])}
              scope={JSON.stringify([user.uid, profileId, animeKey])}
              video={showPlayerView ? activeVideo : null}
              token={driveAccessToken}
              locale={locale}
              play={(file) => {
                const selection = new DataTransfer();
                selection.items.add(file);
                handleLocalFilesSelected(selection.files);
              }}
            />
          )}
          {/* Footer */}
          {driveAccessToken && (
            <div
              className={cn(
                'shrink-0 flex flex-wrap items-center justify-between gap-2 border-t px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6',
                showPlayerView
                  ? 'border-white/10 bg-[#0B0C10] text-white'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-surface)]'
              )}
            >
              <div className="flex flex-wrap items-center gap-2">
                {showPlayerView ? (
                  <>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => setBrowsing(true)}
                      className="h-8 px-3 text-[12.5px] bg-white/[0.1] border-white/15 text-white hover:bg-white/[0.16]"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      <span>{t.driveWatch.changeSource}</span>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={handleUnlink}
                      className="h-8 px-2.5 text-[12.5px] text-white/65 hover:bg-white/[0.08] hover:text-[#FF453A]"
                    >
                      <Unlink className="h-3.5 w-3.5" />
                      <span>{t.driveWatch.unlinkSource}</span>
                    </Button>
                  </>
                ) : linkedSource ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setBrowsing(false)}
                    className="h-8 px-2.5 text-[12.5px]"
                  >
                    {t.driveWatch.backToPlayer}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => localFileInputRef.current?.click()}
                    className="h-8 px-2.5 text-[12.5px]"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>{t.driveWatch.openLocalVideo}</span>
                  </Button>
                )}
              </div>

              {showPlayerView && effectiveLinkedSource?.kind === 'folder' && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setBrowsing(false);
                    if (driveAccessToken && effectiveLinkedSource) {
                      setLoading(true);
                      void Promise.allSettled([
                        listDriveFolderVideos(driveAccessToken, effectiveLinkedSource.id),
                        listDriveFolderSubtitles(driveAccessToken, effectiveLinkedSource.id),
                      ])
                        .then(([vidsRes, subsRes]) => {
                          if (vidsRes.status === 'fulfilled') {
                            setFolderVideos(vidsRes.value);
                            if (!activeVideo && vidsRes.value.length > 0) {
                              setActiveVideo(vidsRes.value[0]);
                            }
                          } else {
                            handleDriveError(vidsRes.reason);
                          }
                          if (subsRes.status === 'fulfilled') {
                            setFolderSubtitles(subsRes.value);
                          }
                        })
                        .finally(() => setLoading(false));
                    }
                  }}
                  className="h-8 px-2.5 text-[12.5px] text-white/75 hover:bg-white/[0.08] hover:text-white"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>{t.driveWatch.refreshFolder}</span>
                </Button>
              )}
            </div>
          )}
          {/* macOS Liquid Glass Right-Click / Options Context Menu for Episode Player Selection */}
          {episodeContextMenu && (
            <>
              <div
                aria-hidden="true"
                onClick={() => setEpisodeContextMenu(null)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setEpisodeContextMenu(null);
                }}
                className="absolute inset-0 z-40"
              />
              <div
                role="menu"
                data-testid="episode-context-menu"
                aria-label={
                  isPt ? 'Escolher player para o episódio' : 'Choose episode player'
                }
                style={{
                  left: `${episodeContextMenu.x}px`,
                  top: `${episodeContextMenu.y}px`,
                }}
                className="absolute z-50 w-[264px] rounded-2xl border border-white/18 bg-[#1C1D22]/92 p-1.5 text-white shadow-[0_20px_48px_rgba(0,0,0,0.65)] backdrop-blur-2xl"
              >
                <div className="px-2.5 py-1.5 text-[11px] font-medium text-white/48 truncate border-b border-white/10 mb-1">
                  {episodeContextMenu.entry.episodeNumber !== null
                    ? `Ep ${episodeContextMenu.entry.episodeNumber} · ${episodeContextMenu.entry.displayTitle}`
                    : episodeContextMenu.entry.displayTitle}
                </div>

                <button
                  type="button"
                  role="menuitem"
                  data-testid="context-play-osd"
                  onClick={() => {
                    const target = episodeContextMenu.entry.item;
                    setActiveVideo(target);
                    handleLaunchDriveCinema(
                      target,
                      organizedEpisodes.primaryPlaylist.map((e) => e.item),
                      'osd'
                    );
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-[#0A84FF] hover:text-white focus-visible:bg-[#0A84FF] focus-visible:outline-none cursor-pointer group/mi"
                >
                  <Tv className="h-4 w-4 shrink-0 text-[#0A84FF] group-hover/mi:text-white" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-medium leading-tight">
                      {isPt ? 'Player OSD' : 'OSD Player'}
                    </p>
                    <p className="text-[11px] text-white/55 group-hover/mi:text-white/85 truncate">
                      {isPt
                        ? 'Cinema, tradução e auto sync'
                        : 'Cinema, translation & auto sync'}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  data-testid="context-play-drive-integrated"
                  onClick={() => {
                    const target = episodeContextMenu.entry.item;
                    setActiveVideo(target);
                    handleLaunchDriveCinema(
                      target,
                      organizedEpisodes.primaryPlaylist.map((e) => e.item),
                      'cloud'
                    );
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-[#0A84FF] hover:text-white focus-visible:bg-[#0A84FF] focus-visible:outline-none cursor-pointer group/mi"
                >
                  <Cloud className="h-4 w-4 shrink-0 text-white/75 group-hover/mi:text-white" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-medium leading-tight">
                      {isPt
                        ? 'Player integrado (Google Drive)'
                        : 'Integrated Drive Player'}
                    </p>
                    <p className="text-[11px] text-white/55 group-hover/mi:text-white/85 truncate">
                      {isPt
                        ? 'Reprodutor nativo na nuvem'
                        : 'Native cloud streaming preview'}
                    </p>
                  </div>
                </button>

                <div className="my-1 h-px bg-white/10" role="separator" />

                {episodeContextMenu.entry.item.webViewLink && (
                  <a
                    role="menuitem"
                    href={episodeContextMenu.entry.item.webViewLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => {
                      if (episodeContextMenu.entry.item.webViewLink) {
                        handleOpenExternal(e, episodeContextMenu.entry.item.webViewLink);
                      }
                      setEpisodeContextMenu(null);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-[12.5px] text-white/85 transition-colors hover:bg-white/12 hover:text-white"
                  >
                    <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-75" />
                    <span>{t.driveWatch.openInDrive}</span>
                  </a>
                )}

                {episodeContextMenu.entry.episodeNumber !== null &&
                  episodeContextMenu.entry.episodeNumber > episodesWatched && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        const num = episodeContextMenu.entry.episodeNumber;
                        setEpisodeContextMenu(null);
                        if (num !== null) {
                          void onMarkEpisodeWatched(num);
                        }
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-[12.5px] text-white/85 transition-colors hover:bg-white/12 hover:text-white cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5 shrink-0 text-[#30D158]" />
                      <span>
                        {interpolate(t.driveWatch.markEpisodeWatched, {
                          episode: episodeContextMenu.entry.episodeNumber,
                        })}
                      </span>
                    </button>
                  )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Fullscreen Apple TV+ / Netflix Cinema Streaming OSD Player */}
      <AnimeCinemaPlayer
        open={cinemaOpen}
        onClose={() => setCinemaOpen(false)}
        onChooseLocal={() => localFileInputRef.current?.click()}
        animeTitle={animeTitle}
        malId={resolvedMalId}
        coverUrl={coverUrl}
        episodes={cinemaEpisodes}
        activeEpisode={cinemaActiveEpisode}
        onSelectEpisode={(episode) => setCinemaActiveEpisode(episode)}
        accountId={user?.uid}
        driveAccessToken={driveAccessToken}
        sidecarSubtitles={folderSubtitles}
        profileId={profileId}
        episodesWatched={episodesWatched}
        totalEpisodes={totalEpisodes}
        onMarkEpisodeWatched={onMarkEpisodeWatched}
        onDriveAuthExpired={clearDriveAccessToken}
        initialPlaybackMode={cinemaInitialMode}
      />
    </>
  );
}

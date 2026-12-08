import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronRight,
  ExternalLink,
  Film,
  Folder,
  FolderOpen,
  HardDrive,
  Loader2,
  Play,
  RefreshCw,
  Search,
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
import { isTauriRuntime, openExternalUrl } from '@/src/lib/api';
import {
  GoogleDriveAuthExpiredError,
  buildDriveWebViewUrl,
  formatDriveFileSize,
  listDriveFolderSubtitles,
  listDriveFolderVideos,
  parseEpisodeNumberFromFilename,
  removeLinkedDriveSource,
  saveLinkedDriveSource,
  searchDriveAnimeMedia,
  type GoogleDriveItem,
  type LinkedDriveSource,
} from '@/src/lib/google-drive';
import {
  matchAnimeToIndexedDriveFolder,
  type DriveIndexSnapshot,
} from '@/src/lib/drive-indexer';
import { interpolate } from '@/src/lib/i18n';
import { cn } from '@/src/lib/utils';

interface AnimeWatchDriveModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  animeKey: string;
  animeTitle: string;
  alternateTitles?: string[];
  coverUrl?: string | null;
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

function toCinemaDriveEpisode(item: GoogleDriveItem): CinemaEpisodeItem {
  return {
    id: item.id,
    name: item.name,
    source: 'drive',
    driveFileId: item.id,
    mimeType: item.mimeType,
    sizeBytes: item.sizeBytes,
    episodeNumber: item.episodeNumber,
  };
}

export function AnimeWatchDriveModal({
  open,
  onOpenChange,
  animeKey,
  animeTitle,
  alternateTitles,
  coverUrl,
  episodesWatched,
  totalEpisodes,
  linkedSource,
  onLinkedSourceChange,
  onMarkEpisodeWatched,
  profileId,
  driveIndexSnapshot = null,
  initialBrowse = false,
}: AnimeWatchDriveModalProps) {
  const { t } = useI18n();
  const { driveAccessToken, connectGoogleDrive, clearDriveAccessToken } = useAuth();
  const localFileInputRef = useRef<HTMLInputElement | null>(null);
  const localObjectUrlsRef = useRef<string[]>([]);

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

  // Integrated Apple TV+ / Netflix Cinema OSD Player state
  const [cinemaOpen, setCinemaOpen] = useState(false);
  const [cinemaEpisodes, setCinemaEpisodes] = useState<CinemaEpisodeItem[]>([]);
  const [cinemaActiveEpisode, setCinemaActiveEpisode] =
    useState<CinemaEpisodeItem | null>(null);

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

  // Reset search query when opening for a new anime
  useEffect(() => {
    if (!open) {
      setCinemaOpen(false);
      return;
    }
    setSearchQuery(animeTitle);
    setBreadcrumbs([]);
    setErrorMsg(null);
    setBrowsing(Boolean(initialBrowse) || !effectiveLinkedSource);
  }, [open, animeTitle, effectiveLinkedSource, initialBrowse]);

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

  // When linked (or auto-indexed) to a folder and not browsing, load episodes & sidecar subtitles
  useEffect(() => {
    if (!open || !driveAccessToken || browsing || !effectiveLinkedSource) return;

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
      setFolderVideos([singleVideo]);
      setFolderSubtitles([]);
      setActiveVideo(singleVideo);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setErrorMsg(null);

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
    } catch {
      setErrorMsg(t.driveWatch.connectError);
    } finally {
      setConnecting(false);
    }
  };

  const handleLaunchDriveCinema = (targetVideo: GoogleDriveItem, allVideos: GoogleDriveItem[]) => {
    const mapped = allVideos.map(toCinemaDriveEpisode);
    const chosen = mapped.find((ep) => ep.id === targetVideo.id) ?? toCinemaDriveEpisode(targetVideo);
    setCinemaEpisodes(mapped.length ? mapped : [chosen]);
    setCinemaActiveEpisode(chosen);
    setCinemaOpen(true);
  };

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
      setActiveVideo(item);
      setFolderVideos([item]);
      handleLaunchDriveCinema(item, [item]);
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

      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          flush
          onEscapeKeyDown={(e) => {
            if (cinemaOpen) e.preventDefault();
          }}
          onPointerDownOutside={(e) => {
            if (cinemaOpen) e.preventDefault();
          }}
          onInteractOutside={(e) => {
            if (cinemaOpen) e.preventDefault();
          }}
          className={cn(
            showPlayerView ? 'sm:max-w-[760px]' : 'sm:max-w-[620px]'
          )}
          data-testid="anime-watch-drive-modal"
        >
          {/* Header */}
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
              <DialogDescription>
                {showPlayerView
                  ? t.driveWatch.playerSubtitle
                  : t.driveWatch.pickerSubtitle}
              </DialogDescription>
            </DialogHeader>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6 space-y-5">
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
              /* 2. Linked Google Drive Folder / Episode Hub -> Launches Integrated Cinema Player */
              <div className="space-y-4">
                {errorMsg && (
                  <p
                    role="alert"
                    className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger)]/10 px-3.5 py-2.5 text-[13px] text-[var(--danger)]"
                  >
                    {errorMsg}
                  </p>
                )}

                {loading ? (
                  <div className="flex aspect-[16/7] w-full flex-col items-center justify-center gap-2.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 text-[13px] text-[var(--text-secondary)]">
                    <Loader2 className="h-5 w-5 animate-spin text-[var(--accent)]" />
                    <span>{t.driveWatch.loadingEpisodes}</span>
                  </div>
                ) : activeVideo ? (
                  <>
                    {/* Apple TV+ Style Cinema Launch Stage Card */}
                    <div className="relative overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[#0A0A0C] text-white p-5 sm:p-6">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="min-w-0 space-y-1">
                          <p className="text-[12px] font-medium text-white/60 tabular-nums">
                            {[
                              activeVideo.episodeNumber
                                ? interpolate(t.animeInsights.episodeTileAria, {
                                    episode: activeVideo.episodeNumber,
                                  })
                                : t.driveWatch.videoLabel,
                              formatDriveFileSize(activeVideo.sizeBytes),
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                          <p className="truncate text-[16px] sm:text-[18px] font-semibold tracking-[-0.015em] text-white">
                            {activeVideo.name}
                          </p>
                          <p className="text-[12px] text-white/50">
                            {t.cinemaPlayer.shortcutsCaption}
                          </p>
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                          <Button
                            type="button"
                            variant="primary"
                            onClick={() =>
                              handleLaunchDriveCinema(activeVideo, folderVideos)
                            }
                            data-testid="launch-drive-cinema-button"
                            className="h-10 px-5 text-[13.5px] font-semibold"
                          >
                            <Play className="h-4 w-4 fill-current" />
                            <span>{t.driveWatch.watchNow}</span>
                          </Button>
                        </div>
                      </div>
                    </div>

                    {/* Quick Progress & External Drive Actions */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {nextMarkableEpisode !== null ? (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            void onMarkEpisodeWatched(nextMarkableEpisode)
                          }
                          className="h-8 px-3 text-[12.5px]"
                        >
                          <Check className="h-3.5 w-3.5 text-[var(--accent)]" />
                          <span>
                            {interpolate(t.driveWatch.markEpisodeWatched, {
                              episode: nextMarkableEpisode,
                            })}
                          </span>
                        </Button>
                      ) : (
                        <span />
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
                          className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors whitespace-nowrap"
                        >
                          <span>{t.driveWatch.openInDrive}</span>
                          <ExternalLink className="h-3.5 w-3.5 text-[var(--text-tertiary)]" />
                        </a>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 p-6 text-center space-y-2">
                    <p className="text-[14px] font-medium text-[var(--text-primary)]">
                      {t.driveWatch.noVideosInFolder}
                    </p>
                    <p className="text-[12.5px] text-[var(--text-secondary)]">
                      {t.driveWatch.noVideosInFolderHint}
                    </p>
                  </div>
                )}

                {/* Episode List inside Linked Folder */}
                {folderVideos.length > 1 && (
                  <div className="space-y-2 pt-2 border-t border-[var(--border-hairline)]">
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
                        {t.driveWatch.episodesInFolder}
                      </h3>
                      <span className="text-[12px] text-[var(--text-tertiary)] tabular-nums">
                        {folderVideos.length}
                      </span>
                    </div>

                    <ul className="max-h-[240px] overflow-y-auto divide-y divide-[var(--border-hairline)] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/35">
                      {folderVideos.map((video) => {
                        const isCurrent = activeVideo?.id === video.id;
                        const isWatched =
                          video.episodeNumber !== null &&
                          video.episodeNumber <= episodesWatched;
                        return (
                          <li key={video.id}>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveVideo(video);
                                handleLaunchDriveCinema(video, folderVideos);
                              }}
                              className={cn(
                                'flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors cursor-pointer',
                                isCurrent
                                  ? 'bg-[var(--bg-active)] text-[var(--accent)]'
                                  : 'hover:bg-[var(--bg-hover)] text-[var(--text-primary)]'
                              )}
                            >
                              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[var(--bg-surface)] text-[11.5px] font-medium tabular-nums ring-1 ring-inset ring-[var(--border-hairline)]">
                                {isCurrent ? (
                                  <Play className="h-3 w-3 fill-current" />
                                ) : isWatched ? (
                                  <Check className="h-3 w-3 text-[var(--accent)]" />
                                ) : video.episodeNumber ? (
                                  video.episodeNumber
                                ) : (
                                  <Film className="h-3 w-3 text-[var(--text-tertiary)]" />
                                )}
                              </span>
                              <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
                                {video.name}
                              </span>
                              {formatDriveFileSize(video.sizeBytes) && (
                                <span className="shrink-0 text-[11.5px] text-[var(--text-tertiary)] tabular-nums">
                                  {formatDriveFileSize(video.sizeBytes)}
                                </span>
                              )}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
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
                      className="h-9 w-full rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] pl-8.5 pr-3 text-[13.5px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent)] focus:bg-[var(--bg-surface)] focus:outline-none"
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

          {/* Footer */}
          {driveAccessToken && (
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
              <div className="flex flex-wrap items-center gap-2">
                {showPlayerView ? (
                  <>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => setBrowsing(true)}
                      className="h-8 px-3 text-[12.5px]"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      <span>{t.driveWatch.changeSource}</span>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={handleUnlink}
                      className="h-8 px-2.5 text-[12.5px] text-[var(--text-secondary)] hover:text-[var(--danger)]"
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
                  className="h-8 px-2.5 text-[12.5px]"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>{t.driveWatch.refreshFolder}</span>
                </Button>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Fullscreen Apple TV+ / Netflix Cinema Streaming OSD Player */}
      <AnimeCinemaPlayer
        open={cinemaOpen}
        onClose={() => setCinemaOpen(false)}
        animeTitle={animeTitle}
        coverUrl={coverUrl}
        episodes={cinemaEpisodes}
        activeEpisode={cinemaActiveEpisode}
        onSelectEpisode={(episode) => setCinemaActiveEpisode(episode)}
        driveAccessToken={driveAccessToken}
        sidecarSubtitles={folderSubtitles}
        profileId={profileId}
        episodesWatched={episodesWatched}
        totalEpisodes={totalEpisodes}
        onMarkEpisodeWatched={onMarkEpisodeWatched}
        onDriveAuthExpired={clearDriveAccessToken}
      />
    </>
  );
}

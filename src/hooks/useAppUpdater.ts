import { useCallback, useEffect, useRef, useState } from 'react';
import type { Update } from '@tauri-apps/plugin-updater';
import { detectAppPlatform } from '@/src/lib/api';
import {
  computeDownloadPercent,
  mapUpdaterErrorToPt,
} from '@/src/lib/updater';

export type UpdaterStatus =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'error';

export interface AvailableUpdateInfo {
  version: string;
  currentVersion: string;
  date?: string;
  body?: string;
}

export interface UpdateDownloadProgress {
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number;
}

const FALLBACK_VERSION = '1.0.0';

export function useAppUpdater() {
  const [platform] = useState(() => detectAppPlatform());
  const isDesktopTauri =
    platform === 'tauri-linux' ||
    platform === 'tauri-windows' ||
    platform === 'tauri-macos';

  const [currentVersion, setCurrentVersion] = useState(FALLBACK_VERSION);
  const [status, setStatus] = useState<UpdaterStatus>('idle');
  const [availableUpdate, setAvailableUpdate] =
    useState<AvailableUpdateInfo | null>(null);
  const [downloadProgress, setDownloadProgress] =
    useState<UpdateDownloadProgress>({
      downloadedBytes: 0,
      totalBytes: null,
      percent: 0,
    });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);

  const pendingUpdateRef = useRef<Update | null>(null);
  const initialCheckTriggeredRef = useRef(false);

  // Read native app version in Tauri Desktop
  useEffect(() => {
    if (!isDesktopTauri) return;
    let active = true;
    void (async () => {
      try {
        const { getVersion } = await import('@tauri-apps/api/app');
        const ver = await getVersion();
        if (active && ver) setCurrentVersion(ver);
      } catch {
        // Keep fallback version
      }
    })();
    return () => {
      active = false;
    };
  }, [isDesktopTauri]);

  const checkForUpdates = useCallback(
    async (options?: { manual?: boolean }) => {
      const manual = Boolean(options?.manual);
      if (manual) {
        setDialogOpen(true);
      }

      if (!isDesktopTauri) {
        setErrorMessage(null);
        setAvailableUpdate(null);
        setStatus('up-to-date');
        return;
      }

      setStatus('checking');
      setErrorMessage(null);

      try {
        const { check } = await import('@tauri-apps/plugin-updater');
        const update = await check();

        if (update) {
          pendingUpdateRef.current = update;
          setAvailableUpdate({
            version: update.version,
            currentVersion: update.currentVersion || currentVersion,
            date: update.date,
            body: update.body,
          });
          setBannerDismissed(false);
          setStatus('available');
        } else {
          pendingUpdateRef.current = null;
          setAvailableUpdate(null);
          setStatus('up-to-date');
        }
      } catch (error: unknown) {
        // Stay completely silent on automatic background startup checks
        if (!manual) {
          setStatus('idle');
          return;
        }
        setErrorMessage(mapUpdaterErrorToPt(error));
        setStatus('error');
      }
    },
    [isDesktopTauri, currentVersion]
  );

  // Silent Apple-style background update check shortly after desktop launch
  useEffect(() => {
    if (!isDesktopTauri || initialCheckTriggeredRef.current) return;
    initialCheckTriggeredRef.current = true;
    const timer = window.setTimeout(() => {
      void checkForUpdates({ manual: false });
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [isDesktopTauri, checkForUpdates]);

  const installUpdate = useCallback(async () => {
    const pending = pendingUpdateRef.current;
    if (!pending) return;

    setStatus('downloading');
    setErrorMessage(null);
    let totalBytes: number | null = null;
    let downloadedBytes = 0;

    setDownloadProgress({
      downloadedBytes: 0,
      totalBytes: null,
      percent: 0,
    });

    try {
      await pending.downloadAndInstall((event) => {
        if (event.event === 'Started') {
          totalBytes = event.data.contentLength ?? null;
          setDownloadProgress({
            downloadedBytes: 0,
            totalBytes,
            percent: 0,
          });
        } else if (event.event === 'Progress') {
          downloadedBytes += event.data.chunkLength;
          setDownloadProgress({
            downloadedBytes,
            totalBytes,
            percent: computeDownloadPercent(downloadedBytes, totalBytes),
          });
        } else if (event.event === 'Finished') {
          setDownloadProgress({
            downloadedBytes: totalBytes ?? downloadedBytes,
            totalBytes,
            percent: 100,
          });
        }
      });

      setStatus('ready');
      const { relaunch } = await import('@tauri-apps/plugin-process');
      await relaunch();
    } catch (error: unknown) {
      setErrorMessage(mapUpdaterErrorToPt(error));
      setStatus('error');
    }
  }, []);

  const dismissBanner = useCallback(() => {
    setBannerDismissed(true);
  }, []);

  return {
    platform,
    isDesktopTauri,
    currentVersion,
    status,
    availableUpdate,
    downloadProgress,
    errorMessage,
    dialogOpen,
    setDialogOpen,
    bannerDismissed,
    dismissBanner,
    checkForUpdates,
    installUpdate,
  };
}

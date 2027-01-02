import { useCallback, useEffect, useRef, useState } from 'react';
import type { Update } from '@tauri-apps/plugin-updater';
import { detectAppPlatform } from '@/src/lib/api';
import {
  canStartUpdaterAction,
  computeDownloadPercent,
  mapUpdaterErrorToPt,
  type UpdaterStatus,
} from '@/src/lib/updater';

export type { UpdaterStatus };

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

const FALLBACK_VERSION = import.meta.env.VITE_REPLAY_VERSION;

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
  const currentVersionRef = useRef(FALLBACK_VERSION);
  const statusRef = useRef<UpdaterStatus>('idle');
  const checkInFlightRef = useRef(false);
  const installInFlightRef = useRef(false);
  const mountedRef = useRef(true);

  currentVersionRef.current = currentVersion;
  statusRef.current = status;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Read native app version in Tauri Desktop
  useEffect(() => {
    if (!isDesktopTauri) return;
    let active = true;
    void (async () => {
      try {
        const { getVersion } = await import('@tauri-apps/api/app');
        const ver = await getVersion();
        if (active && ver) {
          currentVersionRef.current = ver;
          setCurrentVersion(ver);
        }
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

      if (
        checkInFlightRef.current ||
        !canStartUpdaterAction(
          statusRef.current,
          'check',
          Boolean(pendingUpdateRef.current)
        )
      ) {
        return;
      }

      checkInFlightRef.current = true;
      setStatus('checking');
      setErrorMessage(null);

      try {
        const { check } = await import('@tauri-apps/plugin-updater');
        const update = await check();
        if (!mountedRef.current) return;

        if (update) {
          pendingUpdateRef.current = update;
          setAvailableUpdate({
            version: update.version,
            currentVersion: update.currentVersion || currentVersionRef.current,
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
        if (!mountedRef.current) return;
        // Stay completely silent on automatic background startup checks
        if (!manual) {
          setStatus('idle');
          return;
        }
        setErrorMessage(mapUpdaterErrorToPt(error));
        setStatus('error');
      } finally {
        checkInFlightRef.current = false;
      }
    },
    [isDesktopTauri]
  );

  // Silent Apple-style background update check shortly after desktop launch
  useEffect(() => {
    if (!isDesktopTauri || initialCheckTriggeredRef.current) return;
    const timer = window.setTimeout(() => {
      if (!mountedRef.current || initialCheckTriggeredRef.current) return;
      initialCheckTriggeredRef.current = true;
      void checkForUpdates({ manual: false });
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [isDesktopTauri, checkForUpdates]);

  const installUpdate = useCallback(async () => {
    const pending = pendingUpdateRef.current;
    if (
      !pending ||
      installInFlightRef.current ||
      !canStartUpdaterAction(statusRef.current, 'install', true)
    ) {
      return;
    }

    installInFlightRef.current = true;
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
        if (!mountedRef.current) return;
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

      if (!mountedRef.current) return;
      setStatus('ready');
      const { relaunch } = await import('@tauri-apps/plugin-process');
      await relaunch();
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      setErrorMessage(mapUpdaterErrorToPt(error));
      setStatus('error');
    } finally {
      installInFlightRef.current = false;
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

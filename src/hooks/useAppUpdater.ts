import { useCallback, useEffect, useRef, useState } from 'react';
import type { Update } from '@tauri-apps/plugin-updater';
import { detectAppPlatform } from '@/src/lib/api';
import {
  updatePreferences, mayDownload, updaterIssue, type Connection,
  computeDownloadPercent,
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

import { useI18n } from './useI18n';

const key = 'replay.updates.v1';
const empty = { downloadedBytes: 0, totalBytes: null, percent: 0 };
const lastKey = (preview: boolean) => key + (preview ? '.preview' : '.stable');

function loadPreferences() {
  try { return updatePreferences(JSON.parse(localStorage.getItem(key) ?? '{}')); }
  catch { return updatePreferences(null); }
}

export function useAppUpdater() {
  const { t } = useI18n();
  const [platform] = useState(() => detectAppPlatform());
  const isDesktopTauri = ['tauri-linux', 'tauri-windows', 'tauri-macos'].includes(platform);
  const currentVersion = import.meta.env.VITE_REPLAY_VERSION;
  const [preferences, setPreferences] = useState(loadPreferences);
  const [lastCheck, setLastCheck] = useState(() => {
    try { return localStorage.getItem(lastKey(preferences.preview)); } catch { return null; }
  });
  const [status, setStatus] = useState<UpdaterStatus>('idle');
  const [availableUpdate, setAvailableUpdate] = useState<AvailableUpdateInfo | null>(null);
  const [downloadProgress, setProgress] = useState<UpdateDownloadProgress>(empty);
  const [issue, setIssue] = useState<ReturnType<typeof updaterIssue> | 'busy' | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [onExit, setOnExit] = useState(false);
  const pending = useRef<Update | null>(null);
  const busy = useRef(false);
  const mounted = useRef(false);
  const blocked = useRef(false);
  const ready = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      void pending.current?.close().catch(() => {});
    };
  }, []);

  const changePreferences = (patch: Partial<typeof preferences>) => {
    if (busy.current) return;
    const next = { ...preferences, ...patch };
    if (next.preview !== preferences.preview) {
      void pending.current?.close().catch(() => {});
      pending.current = null;
      ready.current = false;
      setOnExit(false);
      setAvailableUpdate(null);
      setStatus('idle');
      setIssue(null);
      setProgress(empty);
      try { setLastCheck(localStorage.getItem(lastKey(next.preview))); } catch { setLastCheck(null); }
    }
    setPreferences(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* session only */ }
  };

  const downloadUpdate = useCallback(async () => {
    const update = pending.current;
    if (!update || busy.current || ready.current) return;
    busy.current = true;
    setStatus('downloading');
    setIssue(null);
    setProgress(empty);
    let totalBytes: number | null = null;
    let downloadedBytes = 0;
    try {
      await update.download(event => {
        if (!mounted.current || !busy.current || ready.current) return;
        if (event.event === 'Started') totalBytes = event.data.contentLength ?? null;
        if (event.event === 'Progress') downloadedBytes += event.data.chunkLength;
        setProgress({ downloadedBytes, totalBytes, percent: computeDownloadPercent(downloadedBytes, totalBytes) });
      }, { timeout: 600_000 });
      // Finished only indicates transfer completion. Wait for Tauri's signature check.
      if (!mounted.current) return;
      ready.current = true;
      setStatus('ready');
      setBannerDismissed(false);
    } catch (error) {
      setIssue(updaterIssue(error));
      setStatus('error');
    } finally {
      busy.current = false;
    }
  }, []);

  const checkForUpdates = useCallback(async (options?: { manual?: boolean }) => {
    if (!isDesktopTauri) return;
    if (options?.manual) setDialogOpen(true);
    if (busy.current || ready.current) return;
    if (!options?.manual && (!navigator.onLine || !preferences.automatic)) return;
    busy.current = true;
    setStatus('checking');
    setIssue(null);
    setAvailableUpdate(null);
    const previous = pending.current;
    pending.current = null;
    try {
      await previous?.close();
      const { invoke } = await import('@tauri-apps/api/core');
      const { Update } = await import('@tauri-apps/plugin-updater');
      const metadata = await invoke<ConstructorParameters<typeof Update>[0] | null>(
        'check_desktop_update', { preview: preferences.preview }
      );
      const update = metadata && new Update(metadata);
      if (!mounted.current) { await update?.close(); return; }
      const now = new Date().toISOString();
      setLastCheck(now);
      try { localStorage.setItem(lastKey(preferences.preview), now); } catch { /* session only */ }
      pending.current = update;
      setAvailableUpdate(update);
      setBannerDismissed(false);
      setStatus(update ? 'available' : 'up-to-date');
    } catch (error) {
      setIssue(updaterIssue(error));
      setStatus('error');
    } finally {
      busy.current = false;
    }
    const network = (navigator as Navigator & { connection?: Connection }).connection;
    if (!options?.manual && preferences.background && !blocked.current && mayDownload(network)) {
      await downloadUpdate();
    }
  }, [isDesktopTauri, preferences, downloadUpdate]);

  useEffect(() => {
    if (!isDesktopTauri || !preferences.automatic) return;
    const run = () => void checkForUpdates();
    const timer = window.setTimeout(run, 2500);
    const interval = window.setInterval(run, 6 * 3600_000);
    window.addEventListener('online', run);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
      window.removeEventListener('online', run);
    };
  }, [checkForUpdates, isDesktopTauri, preferences.automatic]);

  const installUpdate = useCallback(async (exit = false) => {
    if (!ready.current || busy.current || !pending.current) return;
    if (blocked.current) { setIssue('busy'); return; }
    busy.current = true;
    setIssue(null);
    setStatus('installing');
    try {
      await pending.current.install({ restartAfterInstall: !exit });
      ready.current = false;
      if (exit) {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        await getCurrentWindow().destroy();
      } else {
        const { relaunch } = await import('@tauri-apps/plugin-process');
        await relaunch();
      }
    } catch (error) {
      setIssue(updaterIssue(error));
      setStatus('error');
      setOnExit(false);
      ready.current = false;
      setDialogOpen(true);
    } finally { busy.current = false; }
  }, []);

  useEffect(() => {
    if (!onExit || !isDesktopTauri) return;
    let active = true;
    const listener = import('@tauri-apps/api/window').then(({getCurrentWindow}) =>
      getCurrentWindow().onCloseRequested(event => {
        if (!active || !ready.current) return;
        event.preventDefault();
        if (blocked.current) { setOnExit(false); setIssue('busy'); return; }
        void installUpdate(true);
      }));
    return () => { active = false; void listener.then(stop => stop()); };
  }, [onExit, installUpdate, isDesktopTauri]);

  return {
    platform, isDesktopTauri, currentVersion, status, availableUpdate, downloadProgress,
    errorMessage: issue && t.updater[issue], dialogOpen, setDialogOpen, bannerDismissed,
    dismissBanner: () => setBannerDismissed(true), checkForUpdates, downloadUpdate, installUpdate,
    lastCheck, preferences, changePreferences, onExit, setOnExit, blocked,
  };
}

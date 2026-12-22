import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  FolderOpen,
  Minus,
  Moon,
  RotateCcw,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { ReplayLogo } from '@/src/components/ReplayLogo';
import { APPLE_EASE, APPLE_SPRING, APPLE_SPRING_SNAPPY } from '@/src/lib/motion';
import {
  DEFAULT_WINDOWS_INSTALL_DIR,
  INSTALLER_COPY,
  detectInstallerLocale,
  formatBytes,
  getInstallSteps,
  getStepStatus,
  parseInstallerQuery,
  validateWindowsInstallPath,
  type InstallerContext,
  type InstallerLocale,
  type InstallerMode,
  type InstallerPhase,
  type InstallerProgressEvent,
} from '@/src/lib/installer-logic';
import { cn } from '@/src/lib/utils';

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

const DEFAULT_VERSION = '1.3.0';
const DEFAULT_PAYLOAD_BYTES = 48 * 1024 * 1024;

function isRunningInTauri(): boolean {
  return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__);
}

function AppleToggle({
  checked,
  onChange,
  disabled,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  ariaLabel: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-[24px] w-[42px] shrink-0 cursor-pointer items-center rounded-full p-[2px] transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50',
        checked
          ? 'bg-[var(--accent)]'
          : 'bg-black/14 dark:bg-white/18'
      )}
    >
      <motion.span
        layout
        transition={APPLE_SPRING_SNAPPY}
        className={cn(
          'block h-[20px] w-[20px] rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.28)]',
          checked ? 'translate-x-[18px]' : 'translate-x-0'
        )}
      />
    </button>
  );
}

export function ReplayInstallerView() {
  const native = useMemo(() => isRunningInTauri(), []);
  const query = useMemo(
    () =>
      typeof window !== 'undefined'
        ? parseInstallerQuery(window.location.search)
        : { mode: null, theme: null, locale: null },
    []
  );

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (query.theme) return query.theme;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches) {
      return 'light';
    }
    return 'dark';
  });

  const [locale, setLocale] = useState<InstallerLocale>(() => {
    if (query.locale) return query.locale;
    if (typeof navigator !== 'undefined') return detectInstallerLocale(navigator.language);
    return 'pt-BR';
  });

  const [context, setContext] = useState<InstallerContext>(() => ({
    version: DEFAULT_VERSION,
    arch: 'x64',
    mode: query.mode ?? 'install',
    silent: false,
    passive: query.mode === 'update',
    autoRelaunch: query.mode === 'update',
    defaultInstallDir: DEFAULT_WINDOWS_INSTALL_DIR,
    installedVersion: query.mode === 'update' ? '1.1.0' : null,
    payloadBytes: DEFAULT_PAYLOAD_BYTES,
    isTauriNative: native,
  }));

  const [installDir, setInstallDir] = useState<string>(DEFAULT_WINDOWS_INSTALL_DIR);
  const [showFolderOptions, setShowFolderOptions] = useState<boolean>(false);
  const [createDesktopShortcut, setCreateDesktopShortcut] = useState<boolean>(true);
  const [launchOnFinish, setLaunchOnFinish] = useState<boolean>(true);
  const [removeUserData, setRemoveUserData] = useState<boolean>(false);

  const [phase, setPhase] = useState<InstallerPhase>('idle');
  const [percent, setPercent] = useState<number>(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [resolvedInstallDir, setResolvedInstallDir] = useState<string>(DEFAULT_WINDOWS_INSTALL_DIR);

  const autoStartedRef = useRef<boolean>(false);
  const timersRef = useRef<number[]>([]);

  const copy = INSTALLER_COPY[locale];

  // Apply light/dark root class for Tailwind + CSS custom properties
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    document.title = copy.windowTitle;
  }, [theme, copy.windowTitle]);

  // Follow OS theme changes when not overridden by preview query
  useEffect(() => {
    if (query.theme || typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent) => {
      setTheme(event.matches ? 'dark' : 'light');
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [query.theme]);

  const clearSimulationTimers = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  }, []);

  useEffect(() => clearSimulationTimers, [clearSimulationTimers]);

  // Hydrate context and subscribe to progress events when running inside native Tauri window
  useEffect(() => {
    if (!native) return;
    let unlisten: (() => void) | undefined;

    (async () => {
      try {
        const [{ invoke }, { listen }] = await Promise.all([
          import('@tauri-apps/api/core'),
          import('@tauri-apps/api/event'),
        ]);

        const ctx = await invoke<Omit<InstallerContext, 'isTauriNative'>>('get_installer_context');
        setContext({ ...ctx, isTauriNative: true });
        if (ctx.defaultInstallDir) {
          setInstallDir(ctx.defaultInstallDir);
          setResolvedInstallDir(ctx.defaultInstallDir);
        }

        unlisten = await listen<InstallerProgressEvent>('installer-progress', (event) => {
          const payload = event.payload;
          setPhase(payload.phase);
          setPercent(Math.max(0, Math.min(100, Math.round(payload.percent))));
        });
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : String(err));
        setPhase('error');
      }
    })();

    return () => {
      if (unlisten) unlisten();
    };
  }, [native]);

  const pathValidation = useMemo(() => validateWindowsInstallPath(installDir), [installDir]);

  const runSimulation = useCallback(
    (mode: InstallerMode, targetDir: string, shouldLaunch: boolean) => {
      clearSimulationTimers();
      setErrorMessage(null);
      setResolvedInstallDir(targetDir);

      const timeline: Array<{ delay: number; phase: InstallerPhase; percent: number }> =
        mode === 'update'
          ? [
              { delay: 40, phase: 'closing_app', percent: 18 },
              { delay: 480, phase: 'extracting', percent: 54 },
              { delay: 1020, phase: 'extracting', percent: 84 },
              { delay: 1420, phase: 'registering', percent: 95 },
              { delay: 1780, phase: 'complete', percent: 100 },
            ]
          : mode === 'uninstall'
            ? [
                { delay: 40, phase: 'closing_app', percent: 24 },
                { delay: 520, phase: 'removing_files', percent: 68 },
                { delay: 1050, phase: 'cleaning_data', percent: 92 },
                { delay: 1420, phase: 'complete', percent: 100 },
              ]
            : [
                { delay: 40, phase: 'preparing', percent: 16 },
                { delay: 460, phase: 'extracting', percent: 48 },
                { delay: 980, phase: 'extracting', percent: 76 },
                { delay: 1380, phase: 'shortcuts', percent: 88 },
                { delay: 1740, phase: 'registering', percent: 96 },
                { delay: 2080, phase: 'complete', percent: 100 },
              ];

      for (const step of timeline) {
        const id = window.setTimeout(() => {
          setPhase(step.phase);
          setPercent(step.percent);
          if (step.phase === 'complete' && shouldLaunch && mode === 'update') {
            // In preview mode, remain cleanly on the completed state so the user can inspect it
          }
        }, step.delay);
        timersRef.current.push(id);
      }
    },
    [clearSimulationTimers]
  );

  const handleStartInstall = useCallback(async () => {
    if (!pathValidation.ok) {
      setShowFolderOptions(true);
      return;
    }

    setErrorMessage(null);
    setPercent(6);
    setPhase(context.mode === 'update' ? 'closing_app' : 'preparing');

    if (!native) {
      runSimulation(context.mode, pathValidation.normalized, launchOnFinish || context.autoRelaunch);
      return;
    }

    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const finalPath = await invoke<string>('run_install', {
        options: {
          installDir: pathValidation.normalized,
          createDesktopShortcut: context.mode === 'update' ? false : createDesktopShortcut,
          launchOnFinish: context.mode === 'update' ? context.autoRelaunch : launchOnFinish,
          isUpdate: context.mode === 'update',
        },
      });
      setResolvedInstallDir(finalPath);
      setPercent(100);
      setPhase('complete');

      if (context.mode === 'update' && (context.passive || context.autoRelaunch)) {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        window.setTimeout(() => {
          void getCurrentWindow().close();
        }, 650);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
      setPhase('error');
    }
  }, [
    context.autoRelaunch,
    context.mode,
    context.passive,
    createDesktopShortcut,
    launchOnFinish,
    native,
    pathValidation.normalized,
    pathValidation.ok,
    runSimulation,
  ]);

  const handleStartUninstall = useCallback(async () => {
    setErrorMessage(null);
    setPercent(10);
    setPhase('closing_app');

    if (!native) {
      runSimulation('uninstall', resolvedInstallDir, false);
      return;
    }

    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('run_uninstall', {
        options: {
          installDir: resolvedInstallDir,
          removeUserData,
        },
      });
      setPercent(100);
      setPhase('complete');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
      setPhase('error');
    }
  }, [native, removeUserData, resolvedInstallDir, runSimulation]);

  // Passive update mode (`/P /UPDATE /R` or preview `?mode=update`) runs automatically with zero clicks
  useEffect(() => {
    if (context.mode === 'update' && phase === 'idle' && !autoStartedRef.current) {
      autoStartedRef.current = true;
      void handleStartInstall();
    }
  }, [context.mode, handleStartInstall, phase]);

  const handlePickFolder = useCallback(async () => {
    if (!native) {
      setInstallDir('C:\\Users\\Takao\\AppData\\Local\\Programs\\REPLAY');
      return;
    }
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const picked = await invoke<string | null>('pick_install_dir', {
        initialDir: installDir,
      });
      if (picked && picked.trim()) {
        setInstallDir(picked.trim());
      }
    } catch {
      // User dismissed native folder picker
    }
  }, [installDir, native]);

  const handleLaunchApp = useCallback(async () => {
    if (!native) {
      window.location.href = '/';
      return;
    }
    try {
      const [{ invoke }, { getCurrentWindow }] = await Promise.all([
        import('@tauri-apps/api/core'),
        import('@tauri-apps/api/window'),
      ]);
      await invoke('launch_installed_app', { installDir: resolvedInstallDir });
      await getCurrentWindow().close();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
      setPhase('error');
    }
  }, [native, resolvedInstallDir]);

  const handleMinimizeWindow = useCallback(async () => {
    if (!native) return;
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().minimize();
  }, [native]);

  const handleCloseWindow = useCallback(async () => {
    if (!native) {
      window.location.href = '/';
      return;
    }
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().close();
  }, [native]);

  const switchPreviewMode = useCallback(
    (nextMode: InstallerMode) => {
      clearSimulationTimers();
      autoStartedRef.current = false;
      setErrorMessage(null);
      setPhase('idle');
      setPercent(0);
      setShowFolderOptions(false);
      setContext((prev) => ({
        ...prev,
        mode: nextMode,
        passive: nextMode === 'update',
        autoRelaunch: nextMode === 'update',
        installedVersion: nextMode === 'update' ? '1.1.0' : null,
      }));
    },
    [clearSimulationTimers]
  );

  const isWorking =
    phase !== 'idle' && phase !== 'complete' && phase !== 'error';
  const steps = useMemo(() => getInstallSteps(context.mode), [context.mode]);

  const headingText = useMemo(() => {
    if (phase === 'error') return copy.errorHeading;
    if (phase === 'complete') {
      if (context.mode === 'update') return copy.updateDoneHeading;
      if (context.mode === 'uninstall') return copy.uninstallDoneHeading;
      return copy.installDoneHeading;
    }
    if (isWorking) {
      if (context.mode === 'update') return copy.updatingHeading;
      if (context.mode === 'uninstall') return copy.uninstallingHeading;
      return copy.installingHeading;
    }
    if (context.mode === 'update') return copy.updateHeading;
    if (context.mode === 'uninstall') return copy.uninstallHeading;
    return copy.installHeading;
  }, [context.mode, copy, isWorking, phase]);

  return (
    <div
      className={cn(
        'min-h-dvh w-full bg-[var(--bg-canvas)] text-[var(--text-primary)] selection:bg-[var(--accent)]/20',
        native
          ? 'h-dvh overflow-hidden'
          : 'flex flex-col items-center justify-center px-4 py-8 sm:py-12'
      )}
    >
      {/* Main Native Installer Surface (480x540 proportions in preview; full-bleed inside frameless Tauri window) */}
      <main
        className={cn(
          'relative flex w-full flex-col overflow-hidden bg-[var(--bg-canvas)]',
          native
            ? 'h-full'
            : 'max-w-[480px] min-h-[540px] rounded-[22px] border border-[var(--border-hairline)] shadow-[0_24px_64px_-16px_rgba(0,0,0,0.22),0_2px_8px_rgba(0,0,0,0.06)] dark:shadow-[0_28px_72px_-14px_rgba(0,0,0,0.68),0_0_0_0.5px_rgba(255,255,255,0.08)]'
        )}
      >
        {/* Frameless Draggable Header */}
        <header
          data-tauri-drag-region
          className="flex h-12 shrink-0 items-center justify-between px-4 select-none"
        >
          <div
            data-tauri-drag-region
            className="flex items-center gap-2 text-[12px] font-medium tracking-[0.04em] text-[var(--text-tertiary)]"
          >
            <span>REPLAY</span>
            <span aria-hidden="true" className="opacity-45">
              ·
            </span>
            <span className="tabular-nums">v{context.version}</span>
          </div>

          <div className="flex items-center gap-1">
            {/* Compact Locale Switcher */}
            <div
              role="group"
              aria-label="Language"
              className="mr-1 flex items-center rounded-full bg-[var(--bg-subtle)] p-0.5 text-[11px] font-medium"
            >
              {(
                [
                  ['pt-BR', 'PT'],
                  ['en', 'EN'],
                  ['ja', 'JA'],
                ] as const
              ).map(([code, label]) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setLocale(code)}
                  className={cn(
                    'rounded-full px-2 py-0.5 transition-colors duration-150',
                    locale === code
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.12)]'
                      : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            {!native && (
              <button
                type="button"
                onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
                aria-label={theme === 'dark' ? copy.themeLightAria : copy.themeDarkAria}
                className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-95"
              >
                {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              </button>
            )}

            {native && (
              <button
                type="button"
                onClick={handleMinimizeWindow}
                aria-label={copy.minimizeAria}
                className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-95"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={handleCloseWindow}
              disabled={isWorking}
              aria-label={copy.closeAria}
              className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-95 disabled:opacity-35"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        {/* Body */}
        <div className="flex flex-1 flex-col justify-between px-7 pt-1 pb-5">
          {/* Hero Emblem + Title */}
          <div className="flex flex-col items-center text-center">
            <div className="relative mb-3 flex h-[68px] w-[68px] items-center justify-center">
              <AnimatePresence mode="wait">
                {phase === 'complete' ? (
                  <motion.div
                    key="done-badge"
                    initial={{ scale: 0.72, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.85, opacity: 0 }}
                    transition={APPLE_SPRING}
                    className={cn(
                      'flex h-16 w-16 items-center justify-center rounded-full text-white shadow-[0_8px_24px_rgba(0,122,255,0.34)]',
                      context.mode === 'uninstall' ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)] shadow-none border border-[var(--border-hairline)]' : 'bg-[var(--accent)]'
                    )}
                  >
                    <Check className="h-7 w-7 stroke-[2.5]" />
                  </motion.div>
                ) : phase === 'error' ? (
                  <motion.div
                    key="err-badge"
                    initial={{ scale: 0.8, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={APPLE_SPRING}
                    className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--danger)]/14 text-[var(--danger)]"
                  >
                    <AlertCircle className="h-7 w-7" />
                  </motion.div>
                ) : (
                  <motion.div
                    key="logo"
                    initial={{ scale: 0.94, opacity: 0 }}
                    animate={{ scale: isWorking ? 0.94 : 1, opacity: 1 }}
                    transition={{ duration: 0.22, ease: APPLE_EASE }}
                  >
                    <ReplayLogo size={68} />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <h1 className="apple-display text-[23px] font-semibold leading-tight text-[var(--text-primary)]">
              {headingText}
            </h1>

            <p className="mt-1.5 text-[13px] text-[var(--text-secondary)]">
              {phase === 'idle' && context.mode === 'install' && (
                <>
                  <span>v{context.version}</span>
                  <span className="mx-1.5 opacity-45">·</span>
                  <span>{copy.metaArch}</span>
                  <span className="mx-1.5 opacity-45">·</span>
                  <span>{copy.metaLocalInstall}</span>
                </>
              )}
              {phase === 'idle' && context.mode === 'uninstall' && copy.uninstallIntro}
              {isWorking && (
                <span className="inline-flex items-center gap-2">
                  <span>{context.mode === 'update' ? copy.updatePassiveSubtitle : copy.phases[phase]}</span>
                  <span className="tabular-nums font-medium text-[var(--text-primary)]">{percent}%</span>
                </span>
              )}
              {phase === 'complete' && context.mode === 'install' && (
                <span className="block max-w-[360px] truncate" title={resolvedInstallDir}>
                  {copy.installDoneBody} {resolvedInstallDir}
                </span>
              )}
              {phase === 'complete' && context.mode === 'update' && copy.updateDoneBody}
              {phase === 'complete' && context.mode === 'uninstall' && copy.uninstallDoneBody}
              {phase === 'error' && (errorMessage || copy.phases.error)}
            </p>
          </div>

          {/* Center Panel */}
          <div className="my-3.5 flex-1 flex flex-col justify-center">
            <AnimatePresence mode="wait">
              {/* INSTALL IDLE OPTIONS */}
              {phase === 'idle' && context.mode === 'install' && (
                <motion.section
                  key="install-options"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.2, ease: APPLE_EASE }}
                  className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
                >
                  <div className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-medium text-[var(--text-primary)]">
                        {copy.desktopShortcutLabel}
                      </div>
                      <div className="text-[12px] text-[var(--text-tertiary)]">
                        {copy.desktopShortcutHint}
                      </div>
                    </div>
                    <AppleToggle
                      checked={createDesktopShortcut}
                      onChange={setCreateDesktopShortcut}
                      ariaLabel={copy.desktopShortcutLabel}
                    />
                  </div>

                  <div className="mx-4 border-t border-[var(--border-hairline)]" />

                  <div className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-medium text-[var(--text-primary)]">
                        {copy.launchAfterLabel}
                      </div>
                      <div className="text-[12px] text-[var(--text-tertiary)]">
                        {copy.launchAfterHint}
                      </div>
                    </div>
                    <AppleToggle
                      checked={launchOnFinish}
                      onChange={setLaunchOnFinish}
                      ariaLabel={copy.launchAfterLabel}
                    />
                  </div>

                  <div className="mx-4 border-t border-[var(--border-hairline)]" />

                  <div className="px-4 py-2.5">
                    <button
                      type="button"
                      onClick={() => setShowFolderOptions((prev) => !prev)}
                      aria-expanded={showFolderOptions}
                      className="flex w-full items-center justify-between gap-3 py-0.5 text-left"
                    >
                      <span className="shrink-0 whitespace-nowrap text-[12.5px] font-medium text-[var(--text-secondary)]">
                        {copy.installFolderLabel}
                      </span>
                      <span className="flex min-w-0 items-center gap-1.5 text-[12px] text-[var(--text-tertiary)]">
                        <span className="truncate font-mono text-[11.5px]">
                          {installDir}
                        </span>
                        <ChevronDown
                          className={cn(
                            'h-3.5 w-3.5 shrink-0 transition-transform duration-200',
                            showFolderOptions && 'rotate-180'
                          )}
                        />
                      </span>
                    </button>

                    <AnimatePresence initial={false}>
                      {showFolderOptions && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.18, ease: APPLE_EASE }}
                          className="overflow-hidden"
                        >
                          <div className="mt-2.5 flex items-center gap-2 pb-1">
                            <input
                              type="text"
                              value={installDir}
                              onChange={(e) => setInstallDir(e.target.value)}
                              aria-label={copy.installFolderLabel}
                              spellCheck={false}
                              className={cn(
                                'h-8 min-w-0 flex-1 rounded-lg border bg-[var(--bg-subtle)] px-2.5 font-mono text-[11.5px] text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/40',
                                pathValidation.ok
                                  ? 'border-[var(--border-hairline)]'
                                  : 'border-[var(--danger)]'
                              )}
                            />
                            <button
                              type="button"
                              onClick={handlePickFolder}
                              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 text-[12px] font-medium text-[var(--text-primary)] transition-colors duration-150 hover:bg-[var(--bg-hover)] active:scale-[0.97]"
                            >
                              <FolderOpen className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                              <span>{copy.chooseFolder}</span>
                            </button>
                          </div>
                          {!pathValidation.ok && pathValidation.errorCode && (
                            <p className="mt-1 text-[11.5px] text-[var(--danger)]">
                              {copy.pathErrors[pathValidation.errorCode]}
                            </p>
                          )}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </motion.section>
              )}

              {/* UNINSTALL IDLE OPTIONS */}
              {phase === 'idle' && context.mode === 'uninstall' && (
                <motion.section
                  key="uninstall-options"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.2, ease: APPLE_EASE }}
                  className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-medium text-[var(--text-primary)]">
                        {copy.removeDataLabel}
                      </div>
                      <div className="mt-0.5 text-[12px] leading-relaxed text-[var(--text-tertiary)]">
                        {copy.removeDataHint}
                      </div>
                    </div>
                    <AppleToggle
                      checked={removeUserData}
                      onChange={setRemoveUserData}
                      ariaLabel={copy.removeDataLabel}
                    />
                  </div>
                </motion.section>
              )}

              {/* WORKING PROGRESS & PHASE CHECKLIST */}
              {isWorking && (
                <motion.section
                  key="progress-panel"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.2, ease: APPLE_EASE }}
                  className="space-y-4"
                >
                  {/* Determinate Progress Track */}
                  <div
                    role="progressbar"
                    aria-valuenow={percent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className="h-[5px] w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/12"
                  >
                    <motion.div
                      className="h-full rounded-full bg-[var(--accent)]"
                      initial={{ width: '4%' }}
                      animate={{ width: `${Math.max(4, percent)}%` }}
                      transition={{ duration: 0.28, ease: APPLE_EASE }}
                    />
                  </div>

                  {/* Calm Step List */}
                  <ul className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-2">
                    {steps.map((stepKey) => {
                      const status = getStepStatus(stepKey, phase, context.mode);
                      return (
                        <li
                          key={stepKey}
                          className="flex items-center gap-3 py-2 text-[12.5px]"
                        >
                          <span
                            className={cn(
                              'flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full transition-colors duration-200',
                              status === 'done'
                                ? 'bg-[var(--accent)] text-white'
                                : status === 'active'
                                  ? 'border-2 border-[var(--accent)]'
                                  : 'border border-[var(--border-strong)]'
                            )}
                          >
                            {status === 'done' && <Check className="h-3 w-3 stroke-[2.8]" />}
                            {status === 'active' && (
                              <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
                            )}
                          </span>
                          <span
                            className={cn(
                              'transition-colors duration-150',
                              status === 'pending'
                                ? 'text-[var(--text-tertiary)]'
                                : 'font-medium text-[var(--text-primary)]'
                            )}
                          >
                            {copy.phases[stepKey]}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </motion.section>
              )}

              {/* COMPLETE SUMMARY */}
              {phase === 'complete' && (
                <motion.div
                  key="complete-summary"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2, ease: APPLE_EASE }}
                  className="space-y-3"
                >
                  {context.mode !== 'uninstall' && (
                    <dl className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-1 text-[12.5px]">
                      <div className="flex items-center justify-between gap-3 py-2.5">
                        <dt className="text-[var(--text-secondary)]">{copy.summaryAppLabel}</dt>
                        <dd className="tabular-nums font-medium text-[var(--text-primary)]">
                          REPLAY v{context.version}
                        </dd>
                      </div>
                      <div className="border-t border-[var(--border-hairline)]" />
                      <div className="flex items-center justify-between gap-3 py-2.5">
                        <dt className="text-[var(--text-secondary)]">{copy.summaryShortcutLabel}</dt>
                        <dd className="font-medium text-[var(--text-primary)]">
                          {copy.summaryShortcutAdded}
                        </dd>
                      </div>
                      <div className="border-t border-[var(--border-hairline)]" />
                      <div className="flex items-center justify-between gap-3 py-2.5">
                        <dt className="text-[var(--text-secondary)]">{copy.summaryRegistryLabel}</dt>
                        <dd className="font-medium text-[var(--text-primary)]">
                          {copy.summaryRegistryAdded}
                        </dd>
                      </div>
                    </dl>
                  )}

                  {!native && (
                    <div className="text-center">
                      <button
                        type="button"
                        onClick={() => switchPreviewMode(context.mode)}
                        className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>{copy.previewReplay}</span>
                      </button>
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Primary Action Footer */}
          <footer className="space-y-2.5">
            {phase === 'idle' && context.mode === 'install' && (
              <>
                <button
                  type="button"
                  onClick={handleStartInstall}
                  disabled={!pathValidation.ok}
                  className="replay-primary-pill flex h-11 w-full cursor-pointer items-center justify-center rounded-full text-[14px] font-medium disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {copy.installCta}
                </button>
                <p className="text-center text-[11.5px] text-[var(--text-tertiary)]">
                  <span>{copy.noAdminFootnote}</span>
                  <span className="mx-1.5 opacity-45">·</span>
                  <span className="tabular-nums">~{formatBytes(context.payloadBytes, locale)}</span>
                </p>
              </>
            )}

            {phase === 'idle' && context.mode === 'uninstall' && (
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleCloseWindow}
                  className="flex h-10 flex-1 cursor-pointer items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[13.5px] font-medium text-[var(--text-primary)] transition-colors duration-150 hover:bg-[var(--bg-hover)] active:scale-[0.98]"
                >
                  {copy.cancel}
                </button>
                <button
                  type="button"
                  onClick={handleStartUninstall}
                  className="flex h-10 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[var(--danger)] text-[13.5px] font-medium text-white shadow-[0_2px_10px_rgba(215,0,21,0.28)] transition-opacity duration-150 hover:opacity-92 active:scale-[0.98]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{copy.uninstallCta}</span>
                </button>
              </div>
            )}

            {phase === 'complete' && context.mode !== 'uninstall' && (
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleCloseWindow}
                  className="flex h-10 flex-1 cursor-pointer items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[13.5px] font-medium text-[var(--text-primary)] transition-colors duration-150 hover:bg-[var(--bg-hover)] active:scale-[0.98]"
                >
                  {copy.closeCta}
                </button>
                <button
                  type="button"
                  onClick={handleLaunchApp}
                  className="replay-primary-pill flex h-10 flex-[1.5] cursor-pointer items-center justify-center rounded-full text-[13.5px] font-medium"
                >
                  {copy.launchAppCta}
                </button>
              </div>
            )}

            {phase === 'complete' && context.mode === 'uninstall' && (
              <button
                type="button"
                onClick={handleCloseWindow}
                className="flex h-10 w-full cursor-pointer items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[13.5px] font-medium text-[var(--text-primary)] transition-colors duration-150 hover:bg-[var(--bg-hover)] active:scale-[0.98]"
              >
                {copy.closeCta}
              </button>
            )}

            {phase === 'error' && (
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleCloseWindow}
                  className="flex h-10 flex-1 cursor-pointer items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[13.5px] font-medium text-[var(--text-primary)] transition-colors duration-150 hover:bg-[var(--bg-hover)] active:scale-[0.98]"
                >
                  {copy.closeCta}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPhase('idle');
                    setErrorMessage(null);
                  }}
                  className="replay-primary-pill flex h-10 flex-1 cursor-pointer items-center justify-center rounded-full text-[13.5px] font-medium"
                >
                  {copy.retryCta}
                </button>
              </div>
            )}
          </footer>
        </div>
      </main>

      {/* Browser-Only Preview Mode Switcher (never rendered inside the native Windows .exe) */}
      {!native && (
        <nav
          aria-label={copy.previewBarLabel}
          className="mt-5 flex flex-wrap items-center justify-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-1 text-[12px] shadow-[0_2px_10px_rgba(0,0,0,0.06)]"
        >
          {(
            [
              ['install', copy.previewModeInstall],
              ['update', copy.previewModeUpdate],
              ['uninstall', copy.previewModeUninstall],
            ] as const
          ).map(([modeKey, label]) => (
            <button
              key={modeKey}
              type="button"
              onClick={() => switchPreviewMode(modeKey)}
              className={cn(
                'rounded-full px-3 py-1 font-medium transition-colors duration-150',
                context.mode === modeKey
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              )}
            >
              {label}
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}

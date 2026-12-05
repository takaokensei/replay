import { useEffect, useState, type MouseEvent } from 'react';
import { ArrowDownCircle, Loader2 } from 'lucide-react';
import { motion } from 'motion/react';
import { WindowTrafficLights } from '@/src/components/WindowTrafficLights';
import { shouldShowCustomTrafficLights } from '@/src/lib/api';
import { useI18n } from '@/src/hooks/useI18n';
import { APPLE_SPRING_SNAPPY } from '@/src/lib/motion';

interface WindowTitlebarProps {
  subtitle?: string | null;
  updateAvailableVersion?: string | null;
  updateDownloading?: boolean;
  updateDownloadPercent?: number;
  onOpenUpdateDialog?: () => void;
}

/**
 * Custom macOS-style frameless window titlebar for Tauri 2.0 Desktop (Linux & Windows).
 *
 * Uses Tauri 2.0's Window API (data-tauri-drag-region, startDragging, toggleMaximize,
 * minimize, close, onFocusChanged) to deliver native window dragging, double-click zoom,
 * and macOS Tahoe traffic-light controls at the top edge of the desktop window.
 */
export function WindowTitlebar({
  subtitle,
  updateAvailableVersion,
  updateDownloading = false,
  updateDownloadPercent = 0,
  onOpenUpdateDialog,
}: WindowTitlebarProps) {
  const { t, format } = useI18n();
  const [visible] = useState(() => shouldShowCustomTrafficLights());
  const [focused, setFocused] = useState(true);

  useEffect(() => {
    if (!visible) return;
    let unlisten: (() => void) | undefined;

    const onFocus = () => setFocused(true);
    const onBlur = () => setFocused(false);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);

    void (async () => {
      try {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        unlisten = await getCurrentWindow().onFocusChanged(({ payload }) => {
          setFocused(payload);
        });
      } catch {
        // Fallback to DOM focus/blur
      }
    })();

    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
      unlisten?.();
    };
  }, [visible]);

  if (!visible) return null;

  const handleMouseDown = (e: MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || e.detail >= 2) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, [role="button"]')) return;
    void (async () => {
      try {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        await getCurrentWindow().startDragging();
      } catch {
        // Ignore outside Tauri runtime
      }
    })();
  };

  const handleDoubleClick = (e: MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, [role="button"]')) return;
    void (async () => {
      try {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        await getCurrentWindow().toggleMaximize();
      } catch {
        // Ignore outside Tauri runtime
      }
    })();
  };

  return (
    <div
      role="banner"
      aria-label={t.titlebar.windowTitlebarAria}
      data-tauri-drag-region
      onMouseDown={handleMouseDown}
      onDoubleClick={handleDoubleClick}
      className="relative z-40 flex h-[38px] w-full shrink-0 select-none items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 transition-colors"
    >
      {/* Left: Authentic macOS Traffic-Light Window Controls */}
      <div className="flex items-center gap-3 min-w-[96px]">
        <WindowTrafficLights windowFocused={focused} />
      </div>

      {/* Center: Calm macOS Window Title */}
      <div
        data-tauri-drag-region
        className="pointer-events-none flex min-w-0 items-center justify-center gap-1.5 px-4"
      >
        <span
          className={`apple-display truncate text-[12.5px] font-semibold tracking-[-0.015em] transition-opacity ${
            focused
              ? 'text-[var(--text-primary)]/90'
              : 'text-[var(--text-tertiary)]'
          }`}
        >
          REPLAY
        </span>
        {subtitle && (
          <>
            <span
              aria-hidden="true"
              className="text-[11px] text-[var(--text-tertiary)]"
            >
              —
            </span>
            <span className="truncate text-[12px] font-medium text-[var(--text-secondary)] max-w-[260px]">
              {subtitle}
            </span>
          </>
        )}
      </div>

      {/* Right: Discreet Apple-style Update Available Pill (only when an update is found) */}
      <div className="flex min-w-[96px] items-center justify-end">
        {(updateAvailableVersion || updateDownloading) && onOpenUpdateDialog && (
          <motion.button
            type="button"
            initial={{ opacity: 0, scale: 0.92 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={APPLE_SPRING_SNAPPY}
            onClick={onOpenUpdateDialog}
            onMouseDown={(e) => e.stopPropagation()}
            className="inline-flex h-[24px] items-center gap-1.5 rounded-full bg-[var(--accent)]/14 px-2.5 text-[11.5px] font-medium text-[var(--accent)] hover:bg-[var(--accent)]/22 transition-colors cursor-pointer"
          >
            {updateDownloading ? (
              <>
                <Loader2 className="h-3 w-3 animate-spin" />
                <span className="tabular-nums">
                  {format(t.titlebar.downloadingPercent, {
                    percent: updateDownloadPercent,
                  })}
                </span>
              </>
            ) : (
              <>
                <ArrowDownCircle className="h-3.5 w-3.5" strokeWidth={2} />
                <span className="tabular-nums">
                  {format(t.titlebar.updateVersionPill, {
                    version: updateAvailableVersion ?? '',
                  })}
                </span>
              </>
            )}
          </motion.button>
        )}
      </div>
    </div>
  );
}

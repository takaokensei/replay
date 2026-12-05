import { useEffect, useState } from 'react';
import { shouldShowCustomTrafficLights } from '@/src/lib/api';
import { useI18n } from '@/src/hooks/useI18n';
import { cn } from '@/src/lib/utils';

interface WindowTrafficLightsProps {
  className?: string;
  windowFocused?: boolean;
}

/**
 * Authentic macOS-style window traffic-light controls (Close, Minimize, Zoom)
 * powered by Tauri 2.0's Window API (@tauri-apps/api/window).
 *
 * Rendered ONLY inside Tauri 2.0 Desktop builds on Linux and Windows where
 * native OS decorations are disabled. Never rendered in browsers, mobile apps,
 * or macOS (which displays genuine OS-level overlay traffic lights).
 */
export function WindowTrafficLights({
  className,
  windowFocused: controlledFocus,
}: WindowTrafficLightsProps) {
  const { t } = useI18n();
  const [visible] = useState(() => shouldShowCustomTrafficLights());
  const [internalFocused, setInternalFocused] = useState(true);
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    if (!visible || controlledFocus !== undefined) return;
    let unlisten: (() => void) | undefined;

    const onFocus = () => setInternalFocused(true);
    const onBlur = () => setInternalFocused(false);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);

    void (async () => {
      try {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        unlisten = await getCurrentWindow().onFocusChanged(({ payload }) => {
          setInternalFocused(payload);
        });
      } catch {
        // Fallback to standard DOM focus/blur events
      }
    })();

    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
      unlisten?.();
    };
  }, [visible, controlledFocus]);

  if (!visible) return null;

  const isFocused = controlledFocus ?? internalFocused;

  const runWindowAction = async (
    action: 'close' | 'minimize' | 'toggleMaximize'
  ) => {
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      const win = getCurrentWindow();
      if (action === 'close') await win.close();
      if (action === 'minimize') await win.minimize();
      if (action === 'toggleMaximize') await win.toggleMaximize();
    } catch {
      // Ignore outside native Tauri desktop runtime
    }
  };

  const activeColors = isFocused || hovered;

  return (
    <div
      role="group"
      aria-label={t.titlebar.windowTitlebarAria}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onMouseDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className={cn('inline-flex items-center gap-[8px] shrink-0', className)}
    >
      {/* Close */}
      <button
        type="button"
        aria-label={t.titlebar.closeWindow}
        title={t.titlebar.closeWindow}
        onClick={() => void runWindowAction('close')}
        className={cn(
          'relative flex h-[12px] w-[12px] items-center justify-center rounded-full transition-colors duration-150 cursor-pointer focus-visible:outline-offset-1',
          activeColors
            ? 'bg-[#FF5F57] ring-[0.5px] ring-inset ring-black/15'
            : 'bg-black/15 dark:bg-white/20 ring-[0.5px] ring-inset ring-black/10 dark:ring-white/10'
        )}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 8 8"
          className={cn(
            'h-[7px] w-[7px] transition-opacity duration-100',
            hovered ? 'opacity-100' : 'opacity-0'
          )}
        >
          <path
            d="M1.6 1.6L6.4 6.4M6.4 1.6L1.6 6.4"
            stroke="#4D0000"
            strokeWidth="1.25"
            strokeLinecap="round"
          />
        </svg>
      </button>

      {/* Minimize */}
      <button
        type="button"
        aria-label={t.titlebar.minimizeWindow}
        title={t.titlebar.minimizeWindow}
        onClick={() => void runWindowAction('minimize')}
        className={cn(
          'relative flex h-[12px] w-[12px] items-center justify-center rounded-full transition-colors duration-150 cursor-pointer focus-visible:outline-offset-1',
          activeColors
            ? 'bg-[#FEBC2E] ring-[0.5px] ring-inset ring-black/15'
            : 'bg-black/15 dark:bg-white/20 ring-[0.5px] ring-inset ring-black/10 dark:ring-white/10'
        )}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 8 8"
          className={cn(
            'h-[7px] w-[7px] transition-opacity duration-100',
            hovered ? 'opacity-100' : 'opacity-0'
          )}
        >
          <path
            d="M1.4 4H6.6"
            stroke="#995700"
            strokeWidth="1.3"
            strokeLinecap="round"
          />
        </svg>
      </button>

      {/* Maximize / Restore */}
      <button
        type="button"
        aria-label={t.titlebar.maximizeWindow}
        title={t.titlebar.maximizeWindow}
        onClick={() => void runWindowAction('toggleMaximize')}
        className={cn(
          'relative flex h-[12px] w-[12px] items-center justify-center rounded-full transition-colors duration-150 cursor-pointer focus-visible:outline-offset-1',
          activeColors
            ? 'bg-[#28C840] ring-[0.5px] ring-inset ring-black/15'
            : 'bg-black/15 dark:bg-white/20 ring-[0.5px] ring-inset ring-black/10 dark:ring-white/10'
        )}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 8 8"
          className={cn(
            'h-[7px] w-[7px] transition-opacity duration-100',
            hovered ? 'opacity-100' : 'opacity-0'
          )}
        >
          <path
            d="M1.7 4.7V1.7H4.7M6.3 3.3V6.3H3.3"
            fill="none"
            stroke="#006500"
            strokeWidth="1.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
    </div>
  );
}

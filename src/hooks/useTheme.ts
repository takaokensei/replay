import { useCallback, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { detectAppPlatform, shouldDefaultReducedTransparency } from '@/src/lib/api';

export type ThemeMode = 'light' | 'dark';

export interface ThemeTransitionOrigin {
  clientX?: number;
  clientY?: number;
  currentTarget?: EventTarget | null;
}

const STORAGE_KEY = 'replay_theme_mode';
const REDUCE_TRANSPARENCY_KEY = 'replay_reduce_transparency';

function readPreference(key: string) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function savePreference(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // The in-memory selection still works when storage is blocked.
  }
}

function applyThemeToDom(next: ThemeMode) {
  const root = document.documentElement;
  if (next === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  const themeColor = next === 'dark' ? '#1c1c1e' : '#ffffff';
  const themeColorMetas = document.querySelectorAll<HTMLMetaElement>(
    'meta[name="theme-color"]'
  );
  themeColorMetas.forEach((meta) => {
    meta.content = themeColor;
  });
  root.style.backgroundColor = themeColor;
  document.body.style.backgroundColor = themeColor;
}

export function useTheme() {
  const [themeChoice, setThemeChoice] = useState<ThemeMode | null>(() => {
    const saved = readPreference(STORAGE_KEY);
    return saved === 'light' || saved === 'dark' ? saved : null;
  });
  const [transparencyChoice, setTransparencyChoice] = useState<boolean | null>(() => {
    const saved = readPreference(REDUCE_TRANSPARENCY_KEY);
    return saved === 'true' || saved === 'false' ? saved === 'true' : null;
  });
  const [systemDark, setSystemDark] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
  );
  const [systemReduced, setSystemReduced] = useState(() => shouldDefaultReducedTransparency());

  useEffect(() => {
    const color = window.matchMedia('(prefers-color-scheme: dark)');
    const transparency = window.matchMedia('(prefers-reduced-transparency: reduce)');
    const sync = () => {
      setSystemDark(color.matches);
      setSystemReduced(shouldDefaultReducedTransparency());
    };
    sync();
    color.addEventListener('change', sync);
    transparency.addEventListener('change', sync);
    return () => {
      color.removeEventListener('change', sync);
      transparency.removeEventListener('change', sync);
    };
  }, []);

  const theme = themeChoice ?? (systemDark ? 'dark' : 'light');
  const reduceTransparency = transparencyChoice ?? systemReduced;

  useEffect(() => {
    applyThemeToDom(theme);
    if (themeChoice !== null) savePreference(STORAGE_KEY, themeChoice);
  }, [theme, themeChoice]);

  useEffect(() => {
    document.documentElement.dataset.reduceTransparency = String(reduceTransparency);
    if (transparencyChoice !== null) {
      savePreference(REDUCE_TRANSPARENCY_KEY, String(transparencyChoice));
    }
  }, [reduceTransparency, transparencyChoice]);

  const toggleReduceTransparency = useCallback(() => {
    setTransparencyChoice((prev) => !(prev ?? systemReduced));
  }, [systemReduced]);

  const toggleTheme = useCallback(
    (origin?: ThemeTransitionOrigin | Event) => {
      const next: ThemeMode = theme === 'dark' ? 'light' : 'dark';

      const docWithTransition = document as Document & {
        startViewTransition?: (callback: () => void) => {
          ready: Promise<void>;
        };
      };

      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      // WebKitGTK can crash the installed process while snapshotting the reveal.
      if (!docWithTransition.startViewTransition || prefersReducedMotion || detectAppPlatform() === 'tauri-linux') {
        applyThemeToDom(next);
        setThemeChoice(next);
        return;
      }

      // Determine circular reveal origin: pointer click point or trigger center
      let x = window.innerWidth / 2;
      let y = window.innerHeight / 2;

      if (
        origin &&
        'clientX' in origin &&
        typeof origin.clientX === 'number' &&
        origin.clientX > 0
      ) {
        x = origin.clientX;
        y = typeof origin.clientY === 'number' ? origin.clientY : y;
      } else if (
        origin &&
        'currentTarget' in origin &&
        origin.currentTarget instanceof HTMLElement
      ) {
        const rect = origin.currentTarget.getBoundingClientRect();
        x = rect.left + rect.width / 2;
        y = rect.top + rect.height / 2;
      }

      const maxRadius = Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y)
      );

      const transition = docWithTransition.startViewTransition(() => {
        applyThemeToDom(next);
        flushSync(() => {
          setThemeChoice(next);
        });
      });

      transition.ready
        .then(() => {
          document.documentElement.animate(
            {
              clipPath: [
                `circle(0px at ${x}px ${y}px)`,
                `circle(${maxRadius}px at ${x}px ${y}px)`,
              ],
            },
            {
              duration: 260,
              easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
              pseudoElement: '::view-transition-new(root)',
            }
          );
        })
        .catch(() => {
          // Graceful fallback if transition is interrupted
        });
    },
    [theme]
  );

  return {
    theme,
    setTheme: setThemeChoice,
    toggleTheme,
    reduceTransparency,
    setReduceTransparency: setTransparencyChoice,
    toggleReduceTransparency,
  };
}

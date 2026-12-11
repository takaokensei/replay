import { useCallback, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { shouldDefaultReducedTransparency } from '@/src/lib/api';

export type ThemeMode = 'light' | 'dark';

export interface ThemeTransitionOrigin {
  clientX?: number;
  clientY?: number;
  currentTarget?: EventTarget | null;
}

const STORAGE_KEY = 'replay_theme_mode';
const REDUCE_TRANSPARENCY_KEY = 'replay_reduce_transparency';

function resolveInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
    return window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  } catch {
    return 'light';
  }
}

function resolveInitialReduceTransparency(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const saved = window.localStorage.getItem(REDUCE_TRANSPARENCY_KEY);
    if (saved === 'true') return true;
    if (saved === 'false') return false;
    return shouldDefaultReducedTransparency();
  } catch {
    return false;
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
  try {
    window.localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

function applyReduceTransparencyToDom(reduced: boolean) {
  const root = document.documentElement;
  root.dataset.reduceTransparency = reduced ? 'true' : 'false';
  try {
    window.localStorage.setItem(REDUCE_TRANSPARENCY_KEY, String(reduced));
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

export function useTheme() {
  const [theme, setTheme] = useState<ThemeMode>(resolveInitialTheme);
  const [reduceTransparency, setReduceTransparency] = useState<boolean>(
    resolveInitialReduceTransparency
  );

  useEffect(() => {
    applyThemeToDom(theme);
  }, [theme]);

  useEffect(() => {
    applyReduceTransparencyToDom(reduceTransparency);
  }, [reduceTransparency]);

  const toggleReduceTransparency = useCallback(() => {
    setReduceTransparency((prev) => !prev);
  }, []);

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

      if (!docWithTransition.startViewTransition || prefersReducedMotion) {
        applyThemeToDom(next);
        setTheme(next);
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
          setTheme(next);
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
    setTheme,
    toggleTheme,
    reduceTransparency,
    setReduceTransparency,
    toggleReduceTransparency,
  };
}

/**
 * Pure modal focus-trap utilities (WCAG 2.1 / WAI-ARIA Dialog pattern).
 * Decoupled from React so keyboard cycling math is deterministically unit-tested.
 */

export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  '[role="slider"]:not([aria-disabled="true"])',
].join(', ');

/**
 * Computes the next focusable element index when trapping Tab / Shift+Tab inside a dialog.
 * Returns `null` if the browser's default Tab order should proceed naturally, or the exact
 * target index to focus (with `e.preventDefault()`) when wrapping or pulling stray focus in.
 */
export function computeNextTrapFocusIndex(
  totalFocusable: number,
  currentIndex: number,
  shiftKey: boolean
): number | null {
  if (!Number.isInteger(totalFocusable) || totalFocusable <= 0) {
    return null;
  }

  // Single focusable element: always hold focus on it
  if (totalFocusable === 1) {
    return 0;
  }

  // Focus escaped outside the modal (e.g. body or background element): pull it back inside
  if (currentIndex < 0 || currentIndex >= totalFocusable) {
    return shiftKey ? totalFocusable - 1 : 0;
  }

  if (shiftKey && currentIndex === 0) {
    return totalFocusable - 1;
  }

  if (!shiftKey && currentIndex === totalFocusable - 1) {
    return 0;
  }

  return null;
}

/**
 * Returns currently visible, interactive focusable elements inside `container`
 * in DOM order, excluding `aria-hidden`, `inert`, `sr-only`, or invisible overlays.
 */
export function getVisibleFocusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  const candidates = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return candidates.filter((el) => {
    if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') {
      return false;
    }
    if (el.tabIndex < 0) return false;
    if (el.classList.contains('sr-only')) return false;
    if (el.closest('[aria-hidden="true"], [inert]')) return false;
    if (typeof window !== 'undefined') {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none') {
        return false;
      }
      if (Number(style.opacity) === 0) {
        return false;
      }
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });
}

/**
 * Handles a `Tab` keydown event inside a modal container.
 * Returns `true` if focus was wrapped/captured (and `preventDefault()` was called).
 */
export function trapFocusKeydown(
  container: HTMLElement | null,
  event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'preventDefault'>
): boolean {
  if (event.key !== 'Tab' || !container) return false;
  const focusables = getVisibleFocusableElements(container);
  if (focusables.length === 0) return false;

  const active = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
  const currentIndex = active ? focusables.indexOf(active) : -1;
  const targetIndex = computeNextTrapFocusIndex(focusables.length, currentIndex, event.shiftKey);

  if (targetIndex === null) return false;

  event.preventDefault();
  focusables[targetIndex]?.focus({ preventScroll: true });
  return true;
}

export interface FocusableTargetLike {
  isConnected?: boolean;
  tagName?: string;
  tabIndex?: number;
  hasAttribute?: (name: string) => boolean;
  getAttribute?: (name: string) => string | null;
  closest?: (selector: string) => unknown;
  getBoundingClientRect?: () => { width: number; height: number };
  focus: (options?: { preventScroll?: boolean }) => void;
}

function isUsableRestoreTarget(
  el: FocusableTargetLike | null | undefined
): el is FocusableTargetLike {
  if (!el) return false;
  if (el.isConnected === false) return false;
  const tag = el.tagName?.toUpperCase();
  if (tag === 'BODY' || tag === 'HTML') return false;
  if (el.hasAttribute?.('disabled') || el.getAttribute?.('aria-disabled') === 'true') {
    return false;
  }
  const role = el.getAttribute?.('role');
  if (
    role === 'menuitem' ||
    role === 'menuitemcheckbox' ||
    role === 'menuitemradio' ||
    role === 'option'
  ) {
    return false;
  }
  if (
    el.closest?.(
      '[aria-hidden="true"], [inert], [role="menu"], [data-radix-popper-content-wrapper]'
    )
  ) {
    return false;
  }
  if (typeof el.getBoundingClientRect === 'function') {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return false;
    }
  }
  return true;
}

/**
 * Picks the safest element to restore focus to when a modal closes.
 * If the originally focused element was a transient Radix DropdownMenuItem
 * that already unmounted (isConnected === false) or was document.body,
 * cleanly falls back to a durable trigger such as the toolbar menu button.
 */
export function resolveRestoreFocusTarget<T extends FocusableTargetLike>(
  previous: T | null | undefined,
  fallback: T | null | undefined
): T | null {
  if (isUsableRestoreTarget(previous)) {
    return previous;
  }
  if (isUsableRestoreTarget(fallback)) {
    return fallback;
  }
  return null;
}

/**
 * Queries all elements matching `selector` and returns the first one that is
 * actually visible in layout (skipping hidden responsive duplicates such as
 * mobile `lg:hidden` buttons so `.focus()` never silently no-ops).
 */
export function findVisibleElementBySelector(selector: string): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const candidates = Array.from(document.querySelectorAll<HTMLElement>(selector));
  for (const el of candidates) {
    if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') {
      continue;
    }
    if (el.closest('[aria-hidden="true"], [inert]')) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      return el;
    }
  }
  return null;
}



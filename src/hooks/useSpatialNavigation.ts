import { useEffect, useState } from 'react';
import {
  findNextSpatialCandidate,
  resolveGamepadAction,
  resolveTvKeyAction,
  type SpatialCandidate,
  type SpatialDirection,
  type TvInputAction,
} from '@/src/lib/spatial-nav';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[role="button"]:not([aria-disabled="true"])',
  '[role="tab"]:not([aria-disabled="true"])',
  '[role="menuitem"]:not([aria-disabled="true"])',
  '[role="option"]:not([aria-disabled="true"])',
  '[role="switch"]:not([aria-disabled="true"])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function isElementVisibleAndFocusable(el: HTMLElement): boolean {
  if (el.hidden) return false;
  if (el.getAttribute('aria-hidden') === 'true') return false;
  if (el.tabIndex < 0) return false;
  if (el.closest('[inert], [hidden], [aria-hidden="true"]')) return false;

  const style = window.getComputedStyle(el);
  if (
    style.display === 'none' ||
    style.visibility === 'hidden' ||
    Number.parseFloat(style.opacity) === 0 ||
    style.pointerEvents === 'none'
  ) {
    return false;
  }

  const rect = el.getBoundingClientRect();
  return rect.width >= 4 && rect.height >= 4;
}

function getActiveFocusRoot(): HTMLElement {
  const dialogs = Array.from(
    document.querySelectorAll<HTMLElement>(
      '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]'
    )
  ).filter((node) => {
    if (node.closest('[inert], [hidden], [aria-hidden="true"]')) return false;
    const rect = node.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });

  if (dialogs.length > 0) {
    return dialogs[dialogs.length - 1];
  }
  return document.body;
}

function collectFocusableCandidates(root: HTMLElement): SpatialCandidate<HTMLElement>[] {
  const elements = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  const candidates: SpatialCandidate<HTMLElement>[] = [];

  for (const el of elements) {
    if (!isElementVisibleAndFocusable(el)) continue;
    const domRect = el.getBoundingClientRect();
    candidates.push({
      id: el,
      rect: {
        left: domRect.left,
        top: domRect.top,
        right: domRect.right,
        bottom: domRect.bottom,
        width: domRect.width,
        height: domRect.height,
      },
    });
  }

  return candidates;
}

function focusElementWithOverscan(el: HTMLElement): void {
  el.focus({ preventScroll: true });
  try {
    el.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'auto'
        : 'smooth',
      block: 'nearest',
      inline: 'nearest',
    });
  } catch {
    el.scrollIntoView();
  }
}

function isTextEntryElement(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLElement && el.isContentEditable) return true;
  if (el instanceof HTMLInputElement) {
    const nonTextTypes = new Set(['button', 'checkbox', 'radio', 'submit', 'reset', 'range']);
    return !nonTextTypes.has(el.type);
  }
  return false;
}

interface UseSpatialNavigationOptions {
  enabled: boolean;
  onBack?: () => boolean;
  onSwitchMedia?: (direction: 'prev' | 'next') => void;
  onGamepadActivity?: () => void;
}

/**
 * Enables 10-foot Android TV D-pad & Gamepad spatial navigation across the entire app.
 *
 * - Automatically scopes focus to the topmost open dialog/popover/menu when present.
 * - Yields arrow/media controls to the Cinema Player when full-screen playback is active.
 * - Polls connected Gamepads at zero idle cost (rAF loop runs only while a gamepad is connected).
 */
export function useSpatialNavigation({
  enabled,
  onBack,
  onSwitchMedia,
  onGamepadActivity,
}: UseSpatialNavigationOptions): { gamepadConnected: boolean } {
  const [gamepadConnected, setGamepadConnected] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const syncGamepadState = () => {
      try {
        const pads = navigator.getGamepads?.() ?? [];
        const hasPad = Array.from(pads).some((pad) => Boolean(pad && pad.connected));
        setGamepadConnected(hasPad);
      } catch {
        setGamepadConnected(false);
      }
    };

    syncGamepadState();
    window.addEventListener('gamepadconnected', syncGamepadState);
    window.addEventListener('gamepaddisconnected', syncGamepadState);
    return () => {
      window.removeEventListener('gamepadconnected', syncGamepadState);
      window.removeEventListener('gamepaddisconnected', syncGamepadState);
    };
  }, []);

  const active = enabled || gamepadConnected;

  useEffect(() => {
    if (!active || typeof window === 'undefined') return;

    const moveSpatialFocus = (direction: SpatialDirection): boolean => {
      const root = getActiveFocusRoot();
      const candidates = collectFocusableCandidates(root);
      if (candidates.length === 0) return false;

      const current = document.activeElement as HTMLElement | null;
      const currentInRoot =
        current &&
        current !== document.body &&
        root.contains(current) &&
        isElementVisibleAndFocusable(current);

      if (!currentInRoot) {
        // Pick the first prominent card or primary button inside the active view
        const preferred =
          root.querySelector<HTMLElement>(
            '[data-tv-initial-focus="true"], [data-testid^="game-card-"] button, button[aria-current="page"]'
          ) ?? candidates[0].id;
        if (preferred && isElementVisibleAndFocusable(preferred)) {
          focusElementWithOverscan(preferred);
          return true;
        }
        focusElementWithOverscan(candidates[0].id);
        return true;
      }

      const domRect = current.getBoundingClientRect();
      const originRect = {
        left: domRect.left,
        top: domRect.top,
        right: domRect.right,
        bottom: domRect.bottom,
        width: domRect.width,
        height: domRect.height,
      };

      const next = findNextSpatialCandidate(originRect, candidates, direction);
      if (next) {
        focusElementWithOverscan(next.id);
        return true;
      }
      return false;
    };

    const dispatchAction = (action: TvInputAction, fromGamepad = false): boolean => {
      // Yield to Cinema Player when it owns full-screen video controls
      if (document.querySelector('[data-cinema-player="true"]')) {
        return false;
      }

      if (action === 'up' || action === 'down' || action === 'left' || action === 'right') {
        return moveSpatialFocus(action);
      }

      if (action === 'confirm') {
        const current = document.activeElement as HTMLElement | null;
        if (current && current !== document.body && isElementVisibleAndFocusable(current)) {
          current.click();
          return true;
        }
        return moveSpatialFocus('down');
      }

      if (action === 'back') {
        const current = document.activeElement as HTMLElement | null;
        if (isTextEntryElement(current)) {
          (current as HTMLElement).blur();
          return true;
        }
        if (fromGamepad) {
          // Synthesize Escape for open Radix dialogs/popovers first
          const hasOpenModal = Boolean(
            document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')
          );
          if (hasOpenModal) {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            return true;
          }
        }
        if (onBack?.()) {
          return true;
        }
        return false;
      }

      if (action === 'prevTab') {
        onSwitchMedia?.('prev');
        return true;
      }

      if (action === 'nextTab') {
        onSwitchMedia?.('next');
        return true;
      }

      return false;
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }

      // Let Cinema Player, Spotlight, or Radix menus handle their own arrows
      if (document.querySelector('[data-cinema-player="true"]')) return;
      const activeEl = document.activeElement as HTMLElement | null;
      if (
        activeEl?.closest(
          '[role="menu"], [role="listbox"], [data-spotlight-palette="true"]'
        )
      ) {
        return;
      }

      const action = resolveTvKeyAction({
        key: event.key,
        keyCode: event.keyCode,
        code: event.code,
      });
      if (!action) return;

      // Don't hijack cursor movement while typing inside inputs/textareas
      if (isTextEntryElement(activeEl)) {
        if (action === 'left' || action === 'right' || action === 'confirm') {
          return;
        }
        if (
          activeEl instanceof HTMLTextAreaElement &&
          (action === 'up' || action === 'down')
        ) {
          return;
        }
      }

      if (
        action === 'up' ||
        action === 'down' ||
        action === 'left' ||
        action === 'right'
      ) {
        const moved = dispatchAction(action, false);
        if (moved) {
          event.preventDefault();
        }
        return;
      }

      // Only intercept dedicated Android TV DPAD_CENTER / Back hardware keys (keep regular Enter/Escape native)
      if (
        action === 'confirm' &&
        (event.key === 'Select' || event.key === 'DPAD_CENTER' || event.keyCode === 23)
      ) {
        if (dispatchAction('confirm', false)) {
          event.preventDefault();
        }
        return;
      }

      if (
        action === 'back' &&
        event.key !== 'Escape' &&
        (event.key === 'GoBack' ||
          event.key === 'BrowserBack' ||
          event.key === 'XF86Back' ||
          event.keyCode === 4 ||
          event.keyCode === 461 ||
          event.keyCode === 10009)
      ) {
        if (dispatchAction('back', false)) {
          event.preventDefault();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);

    // Gamepad polling loop — runs ONLY when a controller is actually connected
    let rafId: number | null = null;
    let lastAction: TvInputAction | null = null;
    let lastRepeatTime = 0;

    const pollGamepads = (now: number) => {
      try {
        const pads = navigator.getGamepads?.() ?? [];
        let detectedAction: TvInputAction | null = null;
        for (const pad of pads) {
          if (!pad || !pad.connected) continue;
          detectedAction = resolveGamepadAction(pad.buttons, pad.axes);
          if (detectedAction) break;
        }

        if (detectedAction) {
          const isDirectional =
            detectedAction === 'up' ||
            detectedAction === 'down' ||
            detectedAction === 'left' ||
            detectedAction === 'right';
          const repeatDelay = isDirectional ? 185 : 320;
          if (detectedAction !== lastAction || now - lastRepeatTime >= repeatDelay) {
            lastAction = detectedAction;
            lastRepeatTime = now;
            onGamepadActivity?.();
            dispatchAction(detectedAction, true);
          }
        } else {
          lastAction = null;
        }
      } catch {
        // Ignore restricted Gamepad API contexts
      }

      rafId = window.requestAnimationFrame(pollGamepads);
    };

    if (gamepadConnected) {
      rafId = window.requestAnimationFrame(pollGamepads);
    }

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [active, gamepadConnected, onBack, onSwitchMedia, onGamepadActivity]);

  return { gamepadConnected };
}

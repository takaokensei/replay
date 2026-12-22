import { useEffect, useRef, type RefObject } from 'react';
import {
  isCinemaShortcutEditableTarget,
  resolveCinemaShortcutAction,
  type CinemaShortcutAction,
  type CinemaShortcutState,
} from '@/src/lib/cinema-shortcuts';
import { trapFocusKeydown } from '@/src/lib/focus-trap';

type CinemaShortcutHookState = Omit<
  CinemaShortcutState,
  'isEditableTarget' | 'isSliderTarget' | 'isButtonTarget'
>;

interface UseCinemaKeyboardShortcutsOptions {
  open: boolean;
  containerRef: RefObject<HTMLDivElement | null>;
  state: CinemaShortcutHookState;
  onAction: (action: CinemaShortcutAction) => void;
}

/**
 * Registers a single stable capture-phase `keydown` listener while the Cinema
 * Player is open, keeping focus trapping and shortcut dispatch free from
 * listener re-subscription churn during playback and OSD updates.
 */
export function useCinemaKeyboardShortcuts({
  open,
  containerRef,
  state,
  onAction,
}: UseCinemaKeyboardShortcutsOptions): void {
  const stateRef = useRef(state);
  const onActionRef = useRef(onAction);
  stateRef.current = state;
  onActionRef.current = onAction;

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Tab') {
        trapFocusKeydown(containerRef.current, event);
        return;
      }

      const target = event.target as HTMLElement | null;
      const action = resolveCinemaShortcutAction(
        {
          key: event.key,
          keyCode: event.keyCode,
          metaKey: event.metaKey,
          ctrlKey: event.ctrlKey,
          shiftKey: event.shiftKey,
          altKey: event.altKey,
        },
        {
          ...stateRef.current,
          isEditableTarget: isCinemaShortcutEditableTarget(target),
          isSliderTarget: target?.getAttribute('role') === 'slider',
          isButtonTarget: target instanceof HTMLButtonElement,
        }
      );

      if (!action) return;
      event.preventDefault();
      if ('stopImmediatePropagation' in action && action.stopImmediatePropagation) {
        event.stopImmediatePropagation();
      }
      onActionRef.current(action);
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, containerRef]);
}

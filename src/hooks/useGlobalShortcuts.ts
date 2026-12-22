import { useEffect, useRef } from 'react';
import {
  resolveGlobalShortcutAction,
  type GlobalShortcutAction,
  type GlobalShortcutState,
} from '@/src/lib/global-shortcuts';

interface UseGlobalShortcutsOptions {
  state: Omit<GlobalShortcutState, 'isEditable'>;
  onAction: (action: GlobalShortcutAction) => void;
}

/**
 * Registers a single stable window `keydown` listener for REPLAY's global
 * desktop shortcuts without re-subscribing on every modal toggle.
 */
export function useGlobalShortcuts({
  state,
  onAction,
}: UseGlobalShortcutsOptions): void {
  const stateRef = useRef(state);
  const onActionRef = useRef(onAction);
  stateRef.current = state;
  onActionRef.current = onAction;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        Boolean(target?.isContentEditable);

      const action = resolveGlobalShortcutAction(
        {
          key: event.key,
          metaKey: event.metaKey,
          ctrlKey: event.ctrlKey,
          shiftKey: event.shiftKey,
          altKey: event.altKey,
        },
        {
          ...stateRef.current,
          isEditable,
        }
      );

      if (!action) return;
      event.preventDefault();
      onActionRef.current(action);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}

import { useEffect, useRef } from 'react';
import {
  classifyInteractiveAudioTarget,
  classifyKeyboardAudioEvent,
  isTouchTapWithinSlop,
  suspendSharedUiAudioContext,
  triggerAppleUiSound,
  type AudioTargetLike,
} from '@/src/lib/ui-sound';

const DISABLE_SUSPEND_GRACE_MS = 160;

/**
 * Global capture-phase tactile UI sound listener.
 *
 * - Completely inactive when `enabled` is false (default on Windows/macOS/Linux
 *   desktop, so AudioContext is never even instantiated unless the user enables it).
 * - Enabled by default on iOS, Android, and TV devices, providing crisp physical
 *   ticks on button taps, switch toggles, card selections, combobox navigation,
 *   and TV D-pad navigation without firing phantom sounds during touch scrolling.
 */
export function useAppleUiSound(enabled: boolean): void {
  const wasEnabledRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    if (!enabled) {
      // Allow a brief grace window if the user just flipped the Sound Effects switch OFF
      // so the soft `toggleOff` confirmation tone finishes before suspending the audio thread.
      if (wasEnabledRef.current) {
        wasEnabledRef.current = false;
        const timerId = window.setTimeout(() => {
          suspendSharedUiAudioContext();
        }, DISABLE_SUSPEND_GRACE_MS);
        return () => window.clearTimeout(timerId);
      }
      return;
    }

    wasEnabledRef.current = true;

    let pendingTouch: {
      pointerId: number;
      x: number;
      y: number;
      target: AudioTargetLike | null;
    } | null = null;

    const handlePointerDown = (event: PointerEvent) => {
      // Only primary touch/pen/mouse button interactions
      if (event.button > 0) return;
      const target = event.target as AudioTargetLike | null;

      // Defer touch feedback until pointerup so vertical/horizontal scrolling over cards stays silent
      if (event.pointerType === 'touch') {
        pendingTouch = {
          pointerId: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          target,
        };
        return;
      }

      pendingTouch = null;
      const kind = classifyInteractiveAudioTarget(target);
      if (kind) {
        triggerAppleUiSound(kind, true);
      }
    };

    const handlePointerUp = (event: PointerEvent) => {
      if (event.pointerType !== 'touch' || !pendingTouch) return;
      if (event.pointerId !== pendingTouch.pointerId) return;
      const tap = pendingTouch;
      pendingTouch = null;
      if (!isTouchTapWithinSlop(tap.x, tap.y, event.clientX, event.clientY)) {
        return;
      }
      const kind = classifyInteractiveAudioTarget(tap.target);
      if (kind) {
        triggerAppleUiSound(kind, true);
      }
    };

    const handlePointerCancel = (event: PointerEvent) => {
      if (pendingTouch && event.pointerId === pendingTouch.pointerId) {
        pendingTouch = null;
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      const kind = classifyKeyboardAudioEvent({
        key: event.key,
        repeat: event.repeat,
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        altKey: event.altKey,
        target: event.target as AudioTargetLike | null,
      });
      if (kind) {
        triggerAppleUiSound(kind, true);
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        pendingTouch = null;
        suspendSharedUiAudioContext();
      }
    };

    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('pointerup', handlePointerUp, true);
    window.addEventListener('pointercancel', handlePointerCancel, true);
    window.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('pointerup', handlePointerUp, true);
      window.removeEventListener('pointercancel', handlePointerCancel, true);
      window.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [enabled]);
}

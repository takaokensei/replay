import { useEffect } from 'react';
import {
  classifyInteractiveAudioTarget,
  triggerAppleUiSound,
  type AudioTargetLike,
} from '@/src/lib/ui-sound';

/**
 * Global capture-phase tactile UI sound listener.
 *
 * - Completely inactive when `enabled` is false (default on Windows/macOS/Linux
 *   desktop, so AudioContext is never even instantiated unless the user enables it).
 * - Enabled by default on iOS, Android, and TV devices, providing crisp physical
 *   ticks on button taps, switch toggles, card selections, and TV D-pad navigation.
 */
export function useAppleUiSound(enabled: boolean): void {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    const handlePointerDown = (event: PointerEvent) => {
      // Only primary touch/pen/mouse button interactions
      if (event.button > 0) return;
      const target = event.target as AudioTargetLike | null;
      const kind = classifyInteractiveAudioTarget(target);
      if (kind) {
        triggerAppleUiSound(kind, true);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      const target = event.target as AudioTargetLike | null;

      // Activation keys on focused controls (Enter / Space)
      if (event.key === 'Enter' || event.key === ' ') {
        const kind = classifyInteractiveAudioTarget(target);
        if (kind) {
          triggerAppleUiSound(kind, true);
        }
        return;
      }

      // 10-foot TV / Gamepad-emulated D-pad focus movement on focusable cards
      if (
        (event.key === 'ArrowUp' ||
          event.key === 'ArrowDown' ||
          event.key === 'ArrowLeft' ||
          event.key === 'ArrowRight') &&
        target?.closest?.('[data-tv-focusable="true"]')
      ) {
        triggerAppleUiSound('select', true);
      }
    };

    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [enabled]);
}

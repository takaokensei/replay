import { useCallback, useRef, useState } from 'react';
import type { AppToastPayload } from '@/src/components/ActionToast';

export interface ShowToastOptions {
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
}

/**
 * Isolated notification toast controller hook.
 */
export function useAppToast() {
  const toastCounterRef = useRef(0);
  const [appToast, setAppToast] = useState<AppToastPayload | null>(null);

  const showToast = useCallback((message: string, options?: ShowToastOptions) => {
    toastCounterRef.current += 1;
    setAppToast({
      id: toastCounterRef.current,
      message,
      actionLabel: options?.actionLabel,
      onAction: options?.onAction,
      durationMs: options?.durationMs,
    });
  }, []);

  const dismissToast = useCallback(() => {
    setAppToast(null);
  }, []);

  return {
    appToast,
    showToast,
    dismissToast,
  };
}

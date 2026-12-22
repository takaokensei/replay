import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check, RotateCcw, X } from 'lucide-react';
import { APPLE_EASE } from '@/src/lib/motion';

export interface AppToastPayload {
  id: number;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
}

interface ActionToastProps {
  toast: AppToastPayload | null;
  closeLabel: string;
  onDismiss: () => void;
  elevated?: boolean;
}

/**
 * Calm macOS Tahoe Liquid Glass floating toast following Sonner ergonomics:
 * - Pauses auto-dismiss while hovered or keyboard-focused
 * - Supports 1-click Undo / quick action with tactile scale feedback
 * - Clears MobileTabBar on narrow viewports (bottom-20 on mobile, bottom-6 on desktop)
 * - Replaces slide/scale with a quiet cross-fade under prefers-reduced-motion
 */
export function ActionToast({
  toast,
  closeLabel,
  onDismiss,
  elevated = false,
}: ActionToastProps) {
  const prefersReducedMotion = useReducedMotion();
  const [paused, setPaused] = useState(false);
  const remainingRef = useRef<number>(4400);
  const startedAtRef = useRef<number>(0);

  useEffect(() => {
    if (!toast) return;
    remainingRef.current = toast.durationMs ?? (toast.onAction ? 5400 : 4200);
    setPaused(false);
  }, [toast]);

  useEffect(() => {
    if (!toast || paused) return;
    startedAtRef.current = Date.now();
    const delay = Math.max(250, remainingRef.current);
    const timer = window.setTimeout(() => {
      onDismiss();
    }, delay);

    return () => {
      window.clearTimeout(timer);
      const elapsed = Date.now() - startedAtRef.current;
      remainingRef.current = Math.max(0, remainingRef.current - elapsed);
    };
  }, [toast, paused, onDismiss]);

  return (
    <AnimatePresence>
      {toast && (
        <motion.div
          key="replay-active-toast"
          role="status"
          aria-live="polite"
          aria-atomic="true"
          data-testid="app-floating-toast"
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.97 }}
          transition={{ duration: prefersReducedMotion ? 0.1 : 0.18, ease: APPLE_EASE }}
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onFocus={() => setPaused(true)}
          onBlur={() => setPaused(false)}
          className={`fixed left-1/2 z-[120] -translate-x-1/2 pointer-events-auto max-w-[calc(100vw-1.5rem)] transition-[bottom] duration-200 ${
            elevated ? 'bottom-[138px] lg:bottom-[84px]' : 'bottom-[78px] lg:bottom-6'
          }`}
        >
          <div className="replay-glass-popover flex items-center gap-2.5 rounded-full pl-3.5 pr-2.5 py-2 text-[13px] font-medium text-[var(--text-primary)] shadow-[0_14px_38px_rgba(0,0,0,0.22)] dark:shadow-[0_18px_46px_rgba(0,0,0,0.58)]">
            <span
              aria-hidden="true"
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-solid)] text-white"
            >
              <Check className="h-3 w-3" strokeWidth={2.75} />
            </span>

            <motion.span
              key={toast.id}
              initial={prefersReducedMotion ? { opacity: 0.6 } : { opacity: 0.4, y: 2 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: prefersReducedMotion ? 0.08 : 0.13, ease: APPLE_EASE }}
              className="truncate max-w-[240px] sm:max-w-[380px]"
            >
              {toast.message}
            </motion.span>

            {toast.actionLabel && toast.onAction && (
              <button
                type="button"
                data-testid="app-toast-undo-button"
                onClick={() => {
                  const fn = toast.onAction;
                  onDismiss();
                  fn?.();
                }}
                className="ml-0.5 inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-[var(--bg-active)] px-2.5 text-[12px] font-semibold text-[var(--accent)] transition-[background-color,transform] duration-150 hover:bg-[var(--accent)]/18 active:scale-95 cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" strokeWidth={2.2} />
                <span>{toast.actionLabel}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onDismiss}
              aria-label={closeLabel}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-95 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

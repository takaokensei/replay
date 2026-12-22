import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import {
  getLocalizedDialogCloseLabel,
  restoreFocusTargetSafely,
  shouldRestoreFocusOnDialogUnmount,
} from '@/src/lib/a11y-focus';
import { cn } from '@/src/lib/utils';

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogPortal = DialogPrimitive.Portal;
export const DialogClose = DialogPrimitive.Close;

export const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      'apple-overlay fixed inset-0 z-50 bg-black/38 dark:bg-black/62 backdrop-blur-[6px]',
      className
    )}
    {...props}
  />
));
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

export interface DialogContentProps
  extends React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> {
  /** Removes default padding and outer scroll so children can implement Apple-style sticky header + body + sticky footer sheets */
  flush?: boolean;
  /** Hides the default floating close button when the dialog renders its own header bar close control */
  hideCloseButton?: boolean;
}

export const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  DialogContentProps
>(({ className, children, flush = false, hideCloseButton = false, ...props }, ref) => {
  const previousActiveElementRef = React.useRef<Element | null>(
    typeof document !== 'undefined' ? document.activeElement : null
  );
  const contentNodeRef = React.useRef<HTMLDivElement | null>(null);

  const setMergedRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      contentNodeRef.current = node;
      if (typeof ref === 'function') {
        ref(node);
      } else if (ref) {
        ref.current = node;
      }
    },
    [ref]
  );

  React.useEffect(() => {
    const returnTarget = previousActiveElementRef.current;
    return () => {
      if (typeof window === 'undefined' || !returnTarget) return;
      const closingContainer = contentNodeRef.current;
      window.requestAnimationFrame(() => {
        if (
          shouldRestoreFocusOnDialogUnmount(
            document.activeElement,
            closingContainer,
            document.body
          )
        ) {
          restoreFocusTargetSafely(returnTarget);
        }
      });
    };
  }, []);

  const closeLabel = getLocalizedDialogCloseLabel(
    typeof document !== 'undefined' ? document.documentElement.lang : undefined
  );

  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Content
        ref={setMergedRef}
        className={cn(
          'apple-dialog replay-tahoe-sheet fixed z-50 text-[var(--text-primary)] focus:outline-none',
          // Mobile: native iOS bottom sheet
          'inset-x-0 bottom-0 top-auto w-full max-h-[92dvh] rounded-t-[26px] rounded-b-none border-b-0',
          // Desktop: centered macOS Tahoe sheet
          'sm:inset-auto sm:left-1/2 sm:top-1/2 sm:w-[calc(100%-2rem)] sm:max-w-[560px] sm:max-h-[88dvh] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[22px] sm:border-b',
          flush
            ? 'flex flex-col overflow-hidden p-0'
            : 'overflow-y-auto overscroll-contain px-5 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:p-6',
          className
        )}
        {...props}
      >
        {/* iOS Sheet Grabber Handle (mobile only) */}
        <div
          aria-hidden="true"
          className={cn(
            'sm:hidden flex justify-center shrink-0',
            flush ? 'pt-2.5 pb-1' : 'pb-3.5'
          )}
        >
          <span className="h-[5px] w-9 rounded-full bg-[var(--text-tertiary)]/35" />
        </div>

        {children}

        {!hideCloseButton && (
          <DialogPrimitive.Close
            aria-label={closeLabel}
            className="absolute right-4 top-4 z-20 inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--bg-subtle)]/90 sm:bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-95 transition-[background-color,color,transform] duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <X className="h-4 w-4" strokeWidth={2} />
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  );
});
DialogContent.displayName = DialogPrimitive.Content.displayName;

export function DialogHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('space-y-1 pr-8', className)} {...props} />;
}

export const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn('apple-display text-[19px] font-semibold text-[var(--text-primary)]', className)}
    {...props}
  />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

export const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn('text-[13px] text-[var(--text-secondary)]', className)}
    {...props}
  />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;

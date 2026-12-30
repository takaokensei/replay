/**
 * Pure accessibility helpers for dialog focus restoration and locale-aware labels.
 */

export interface FocusTargetLike {
  isConnected?: boolean;
  tagName?: string;
  hasAttribute?: (name: string) => boolean;
  closest?: (selector: string) => unknown;
  focus?: (options?: FocusOptions) => void;
}

export interface ContainerLike<TNode = Node> {
  contains?: (node: TNode | null) => boolean;
}

/**
 * Returns true when an element is safe and meaningful to receive restored keyboard focus
 * after a modal dialog unmounts (connected, not document body/html, not disabled,
 * and not inside an inert or aria-hidden subtree).
 */
export function isRestorableFocusTarget(
  target: FocusTargetLike | null | undefined
): target is FocusTargetLike & { focus: (options?: FocusOptions) => void } {
  if (!target || typeof target.focus !== 'function') return false;
  if (target.isConnected === false) return false;

  const tag = (target.tagName ?? '').toUpperCase();
  if (tag === 'BODY' || tag === 'HTML') return false;

  if (target.hasAttribute?.('disabled')) return false;
  if (target.closest?.('[inert], [aria-hidden="true"]')) return false;

  return true;
}

/**
 * Determines whether focus should be restored to the previously focused trigger after a
 * dialog unmounts. Restores only when focus was lost to `body`/`null` or remained inside
 * the unmounting dialog container, avoiding stealing focus if the user deliberately moved
 * focus into another control or stacked modal.
 */
export function shouldRestoreFocusOnDialogUnmount<TNode = Node>(
  activeElement: TNode | null,
  dialogContainer: ContainerLike<TNode> | null | undefined,
  body: TNode | null
): boolean {
  if (!activeElement || activeElement === body) return true;
  if (dialogContainer?.contains?.(activeElement)) return true;
  return false;
}

/**
 * Restores keyboard focus safely without jumping the viewport scroll position.
 */
export function restoreFocusTargetSafely(
  target: FocusTargetLike | null | undefined
): boolean {
  if (!isRestorableFocusTarget(target)) return false;
  try {
    target.focus({ preventScroll: true });
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolves a localized accessible label for the generic Dialog close button
 * from the active document language (without requiring a context subscription).
 */
export function getLocalizedDialogCloseLabel(lang?: string | null): string {
  const normalized = (lang ?? '').trim().toLowerCase();
  if (normalized.startsWith('pt')) return 'Fechar janela';
  if (normalized.startsWith('ja')) return '閉じる';
  return 'Close dialog';
}

export const FOCUSABLE_CONTROL_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Resolves the next element to focus when Tab or Shift+Tab is pressed inside a modal dialog.
 * Returns null if normal browser Tab order should proceed without wrapping.
 */
export function resolveFocusTrapNavigation<T>(
  focusable: readonly T[],
  activeElement: T | null,
  shiftKey: boolean
): T | null {
  if (focusable.length === 0) return null;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const currentIndex = activeElement ? focusable.indexOf(activeElement) : -1;

  if (currentIndex === -1) {
    return shiftKey ? last : first;
  }
  if (shiftKey && currentIndex === 0) {
    return last;
  }
  if (!shiftKey && currentIndex === focusable.length - 1) {
    return first;
  }
  return null;
}

/**
 * WAI-ARIA Tabs Pattern keyboard index resolver (ArrowLeft/ArrowRight/Home/End).
 * Returns null when the key is not a tablist navigation key.
 */
export function resolveRovingTabIndex(
  currentIndex: number,
  total: number,
  key: string
): number | null {
  if (total <= 0) return null;
  const safeCurrent = ((currentIndex % total) + total) % total;
  switch (key) {
    case 'ArrowRight':
      return (safeCurrent + 1) % total;
    case 'ArrowLeft':
      return (safeCurrent - 1 + total) % total;
    case 'Home':
      return 0;
    case 'End':
      return total - 1;
    default:
      return null;
  }
}


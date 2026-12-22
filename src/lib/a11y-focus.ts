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

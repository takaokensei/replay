export interface GlobalShortcutKeyInput {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

export interface GlobalShortcutState {
  isEditable: boolean;
  /** True when any modal/dialog/overlay OTHER than the shortcuts sheet is open. */
  hasBlockingOverlay: boolean;
  shortcutsOpen: boolean;
  profileHubOpen: boolean;
  cinemaOpen: boolean;
  hasSelectedGame: boolean;
  profileOpen: boolean;
}

export type GlobalShortcutAction =
  | 'toggleSidebar'
  | 'openProfileSwitcher'
  | 'toggleSettings'
  | 'toggleSpotlight'
  | 'toggleShortcuts'
  | 'closeDetail'
  | 'closeProfile'
  | 'focusSearch'
  | 'openSpotlightSearch'
  | 'switchMediaGames'
  | 'switchMediaAnime'
  | 'newItem';

/**
 * Pure dispatcher for REPLAY's global desktop keyboard shortcuts.
 * Keeps modal-blocking rules centralized so single-key shortcuts never leak
 * behind dialogs, onboarding, or the full-screen Cinema Player.
 */
export function resolveGlobalShortcutAction(
  event: GlobalShortcutKeyInput,
  state: GlobalShortcutState
): GlobalShortcutAction | null {
  const hasPrimaryModifier = event.metaKey || event.ctrlKey;
  const lowerKey = event.key.toLowerCase();

  if (hasPrimaryModifier && event.key === '\\') {
    return 'toggleSidebar';
  }

  if (hasPrimaryModifier && event.shiftKey && lowerKey === 'p') {
    return 'openProfileSwitcher';
  }

  if (hasPrimaryModifier && event.key === ',') {
    return 'toggleSettings';
  }

  if (hasPrimaryModifier && lowerKey === 'k') {
    if (state.profileHubOpen || state.cinemaOpen) {
      return null;
    }
    return 'toggleSpotlight';
  }

  if (state.isEditable) {
    return null;
  }

  if (event.key === '?' && !state.hasBlockingOverlay) {
    return 'toggleShortcuts';
  }

  const modalBlocked = state.hasBlockingOverlay || state.shortcutsOpen;
  if (modalBlocked) {
    return null;
  }

  if (event.key === 'Escape') {
    if (state.hasSelectedGame) return 'closeDetail';
    if (state.profileOpen) return 'closeProfile';
    return null;
  }

  if (event.key === '/') {
    if (state.hasSelectedGame || state.profileOpen) {
      return 'openSpotlightSearch';
    }
    return 'focusSearch';
  }

  if (!hasPrimaryModifier && !event.altKey) {
    if (event.key === '1') return 'switchMediaGames';
    if (event.key === '2') return 'switchMediaAnime';
    if (lowerKey === 'n') return 'newItem';
  }

  return null;
}

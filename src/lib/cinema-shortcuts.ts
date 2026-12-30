export interface CinemaShortcutKeyInput {
  key: string;
  keyCode?: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

export interface CinemaShortcutState {
  isEditableTarget: boolean;
  isSliderTarget: boolean;
  isButtonTarget: boolean;
  shortcutsOpen: boolean;
  settingsOpen: boolean;
  settingsView: string;
  chaptersOpen: boolean;
  episodesOpen: boolean;
  hasActiveSubtitle: boolean;
  hasEpisodes: boolean;
  hasNextEpisode: boolean;
  hasPreviousEpisode: boolean;
  canUsePiP: boolean;
  isPlaying: boolean;
  isNativeOsdMode: boolean;
  duration: number;
}

export type CinemaShortcutAction =
  | { type: 'closeShortcuts'; stopImmediatePropagation: true }
  | { type: 'settingsBackToRoot'; stopImmediatePropagation: true }
  | { type: 'closeSettings'; stopImmediatePropagation: true }
  | { type: 'closeChapters'; stopImmediatePropagation: true }
  | { type: 'closeEpisodes'; stopImmediatePropagation: true }
  | { type: 'exitPlayer'; stopImmediatePropagation: true }
  | { type: 'toggleShortcuts' }
  | { type: 'togglePlay' }
  | { type: 'jumpChapter'; direction: -1 | 1 }
  | { type: 'seekRelative'; direction: -1 | 1 }
  | { type: 'adjustVolume'; delta: number }
  | { type: 'toggleMute' }
  | { type: 'toggleSubtitles' }
  | { type: 'toggleLiveTranslate' }
  | { type: 'toggleChapters' }
  | { type: 'bookmarkMoment' }
  | { type: 'toggleVideoFit' }
  | { type: 'toggleFullscreen' }
  | { type: 'skipActiveChapter' }
  | { type: 'toggleEpisodes' }
  | { type: 'playNextEpisode' }
  | { type: 'playPreviousEpisode' }
  | { type: 'togglePictureInPicture' }
  | { type: 'toggleOsd' }
  | { type: 'stepSpeed'; direction: -1 | 1 }
  | { type: 'stepFrame'; direction: -1 | 1 }
  | { type: 'seekPercentDigit'; digit: number };

const SLIDER_OWNED_KEYS = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'PageUp',
  'PageDown',
]);

/**
 * Pure dispatcher for Cinema Player keyboard & TV remote shortcuts.
 * Preserves OS/browser modifier combos (Cmd/Ctrl/Alt), respects editable
 * inputs and WAI-ARIA sliders, and enforces deterministic overlay close order.
 */
export function resolveCinemaShortcutAction(
  event: CinemaShortcutKeyInput,
  state: CinemaShortcutState
): CinemaShortcutAction | null {
  if (state.isEditableTarget) {
    return null;
  }

  if (state.isSliderTarget && SLIDER_OWNED_KEYS.has(event.key)) {
    return null;
  }

  const keyCode = event.keyCode ?? 0;
  const isTvBackKey =
    event.key === 'Escape' ||
    event.key === 'GoBack' ||
    event.key === 'BrowserBack' ||
    event.key === 'XF86Back' ||
    keyCode === 4 ||
    keyCode === 461 ||
    keyCode === 10009;

  if (isTvBackKey) {
    if (state.shortcutsOpen) {
      return { type: 'closeShortcuts', stopImmediatePropagation: true };
    }
    if (state.settingsOpen && state.settingsView !== 'root') {
      return { type: 'settingsBackToRoot', stopImmediatePropagation: true };
    }
    if (state.settingsOpen) {
      return { type: 'closeSettings', stopImmediatePropagation: true };
    }
    if (state.chaptersOpen) {
      return { type: 'closeChapters', stopImmediatePropagation: true };
    }
    if (state.episodesOpen) {
      return { type: 'closeEpisodes', stopImmediatePropagation: true };
    }
    return { type: 'exitPlayer', stopImmediatePropagation: true };
  }

  // Never hijack OS/browser shortcuts like Cmd+C, Cmd+F, Ctrl+P, Cmd+T, Cmd+H, Cmd+M.
  const hasSystemModifier = event.metaKey || event.ctrlKey || event.altKey;
  if (hasSystemModifier) {
    return null;
  }

  if (event.key === '?') {
    return { type: 'toggleShortcuts' };
  }

  const lower = event.key.toLowerCase();
  const isTvSelectKey =
    event.key === 'DPAD_CENTER' || event.key === 'Select' || keyCode === 23;
  const isPlayPauseKey =
    event.key === ' ' ||
    lower === 'k' ||
    event.key === 'MediaPlayPause' ||
    isTvSelectKey ||
    keyCode === 85 ||
    keyCode === 179;

  if (isPlayPauseKey) {
    // Let the focused button handle native Space and TV selection itself.
    if ((event.key === ' ' || isTvSelectKey) && state.isButtonTarget) {
      return null;
    }
    return { type: 'togglePlay' };
  }

  if (event.shiftKey && event.key === 'ArrowLeft') {
    return { type: 'jumpChapter', direction: -1 };
  }
  if (event.shiftKey && event.key === 'ArrowRight') {
    return { type: 'jumpChapter', direction: 1 };
  }

  if (
    event.key === 'ArrowLeft' ||
    event.key === 'DPAD_LEFT' ||
    event.key === 'MediaRewind' ||
    keyCode === 21 ||
    lower === 'j'
  ) {
    return { type: 'seekRelative', direction: -1 };
  }

  if (
    event.key === 'ArrowRight' ||
    event.key === 'DPAD_RIGHT' ||
    event.key === 'MediaFastForward' ||
    keyCode === 22 ||
    lower === 'l'
  ) {
    return { type: 'seekRelative', direction: 1 };
  }

  if (event.key === 'ArrowUp' || event.key === 'DPAD_UP' || keyCode === 19) {
    return { type: 'adjustVolume', delta: 0.1 };
  }

  if (event.key === 'ArrowDown' || event.key === 'DPAD_DOWN' || keyCode === 20) {
    return { type: 'adjustVolume', delta: -0.1 };
  }

  if (lower === 'm') {
    return { type: 'toggleMute' };
  }

  if (lower === 'c') {
    return { type: 'toggleSubtitles' };
  }

  if (lower === 't' && state.hasActiveSubtitle) {
    return { type: 'toggleLiveTranslate' };
  }

  if (lower === 'g') {
    return { type: 'toggleChapters' };
  }

  if (event.shiftKey && lower === 'b') {
    return { type: 'bookmarkMoment' };
  }

  if (lower === 'z') {
    return { type: 'toggleVideoFit' };
  }

  if (lower === 'f') {
    return { type: 'toggleFullscreen' };
  }

  if (lower === 's') {
    return { type: 'skipActiveChapter' };
  }

  if (lower === 'e' && state.hasEpisodes) {
    return { type: 'toggleEpisodes' };
  }

  if (lower === 'n' && state.hasNextEpisode) {
    return { type: 'playNextEpisode' };
  }

  if (
    ((!event.shiftKey && lower === 'b') || (event.shiftKey && lower === 'p')) &&
    state.hasPreviousEpisode
  ) {
    return { type: 'playPreviousEpisode' };
  }

  if (lower === 'p' && !event.shiftKey && state.canUsePiP) {
    return { type: 'togglePictureInPicture' };
  }

  if (lower === 'h') {
    return { type: 'toggleOsd' };
  }

  if (event.key === '[') {
    return { type: 'stepSpeed', direction: -1 };
  }

  if (event.key === ']') {
    return { type: 'stepSpeed', direction: 1 };
  }

  if ((event.key === ',' || event.key === '.') && !state.isPlaying && state.isNativeOsdMode) {
    return { type: 'stepFrame', direction: event.key === '.' ? 1 : -1 };
  }

  if (/^[0-9]$/.test(event.key) && state.isNativeOsdMode && state.duration > 0) {
    return { type: 'seekPercentDigit', digit: Number(event.key) };
  }

  return null;
}

export interface CinemaEditableTargetLike {
  tagName?: string;
  type?: string;
  isContentEditable?: boolean;
}

/**
 * Determines whether a DOM event target is an editable control whose typing
 * keys must not be intercepted by Cinema Player shortcuts.
 * Range inputs remain interactive with player shortcuts.
 */
export function isCinemaShortcutEditableTarget(
  target: EventTarget | CinemaEditableTargetLike | null
): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as CinemaEditableTargetLike;
  if (el.isContentEditable) return true;
  const tag = el.tagName?.toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    return el.type?.toLowerCase() !== 'range';
  }
  return false;
}

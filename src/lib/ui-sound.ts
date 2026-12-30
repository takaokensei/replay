/**
 * Subtle Apple-style UI audio feedback engine (Web Audio API).
 *
 * Restored clean, rounded sine/triangle oscillator micro-tones (zero noise static):
 * - Warm low-passed envelopes with smooth click-free 1.5ms attack & exponential decay.
 * - Defaults OFF on desktop (Windows/macOS/Linux) and ON on mobile (iOS/Android) & TV,
 *   toggleable in System Settings -> Appearance -> Tactile sound effects.
 * - Zero external audio files; lazy gesture-unlocked AudioContext; fails silently.
 */

export type UiSoundKind = 'click' | 'select' | 'toggleOn' | 'toggleOff' | 'confirm';

export interface AudioTargetLike {
  tagName?: string;
  disabled?: boolean;
  getAttribute?: (name: string) => string | null;
  closest?: (selector: string) => AudioTargetLike | null;
}

export interface AudioParamLike {
  setValueAtTime: (value: number, startTime: number) => void;
  exponentialRampToValueAtTime: (value: number, endTime: number) => void;
  linearRampToValueAtTime?: (value: number, endTime: number) => void;
}

export interface AudioNodeLike {
  connect: (destination: unknown) => unknown;
  disconnect?: () => void;
}

export interface OscillatorLike extends AudioNodeLike {
  type: OscillatorType;
  frequency: AudioParamLike;
  start: (when?: number) => void;
  stop: (when?: number) => void;
  onended?: (() => void) | null;
}

export interface GainNodeLike extends AudioNodeLike {
  gain: AudioParamLike;
}

export interface BiquadFilterLike extends AudioNodeLike {
  type: BiquadFilterType;
  frequency: AudioParamLike;
  Q: AudioParamLike;
}

export interface AudioContextLike {
  currentTime: number;
  state: AudioContextState | string;
  destination: unknown;
  resume: () => Promise<void> | void;
  suspend?: () => Promise<void> | void;
  createOscillator: () => OscillatorLike;
  createGain: () => GainNodeLike;
  createBiquadFilter: () => BiquadFilterLike;
}

export interface UiSoundPlayOptions {
  /** Gain multiplier (e.g. 0.72 during rapid navigation ducking). */
  gainScale?: number;
}

export const UI_SOUND_MIN_COOLDOWN_MS = 45;
export const UI_SOUND_RAPID_WINDOW_MS = 115;
export const UI_SOUND_TOUCH_TAP_SLOP_PX = 10;

export function isTouchTapWithinSlop(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  maxSlopPx = UI_SOUND_TOUCH_TAP_SLOP_PX
): boolean {
  const dx = endX - startX;
  const dy = endY - startY;
  return Math.hypot(dx, dy) < maxSlopPx;
}

export function shouldPlayUiSound(
  enabled: boolean,
  nowMs: number,
  lastPlayedMs: number,
  cooldownMs = UI_SOUND_MIN_COOLDOWN_MS
): boolean {
  if (!enabled) return false;
  if (lastPlayedMs > 0 && nowMs - lastPlayedMs < cooldownMs) {
    return false;
  }
  return true;
}

export function computeRapidNavigationGainScale(
  nowMs: number,
  lastPlayedMs: number
): number {
  if (lastPlayedMs <= 0) return 1;
  const elapsed = nowMs - lastPlayedMs;
  if (elapsed < UI_SOUND_RAPID_WINDOW_MS) {
    return 0.72;
  }
  return 1;
}

function isElementDisabled(el: AudioTargetLike): boolean {
  if (el.disabled) return true;
  if (el.getAttribute?.('aria-disabled') === 'true') return true;
  if (el.getAttribute?.('disabled') !== null && el.getAttribute?.('disabled') !== undefined) {
    return true;
  }
  return false;
}

/**
 * Classifies an interactive DOM target into a subtle Apple-style UI sound kind,
 * or returns null for non-interactive, disabled, text-input, or opted-out elements.
 */
export function classifyInteractiveAudioTarget(
  target: AudioTargetLike | null | undefined
): UiSoundKind | null {
  if (!target || typeof target.closest !== 'function') return null;

  const tag = (target.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'OPTION') {
    return null;
  }

  if (target.closest('[data-no-ui-sound="true"]')) return null;

  const interactive = target.closest(
    'button, [role="button"], [role="tab"], [role="switch"], [role="menuitem"], [role="option"], [role="radio"], [data-ui-sound]'
  );
  if (!interactive) return null;
  if (isElementDisabled(interactive)) return null;

  const explicit = interactive.getAttribute?.('data-ui-sound');
  if (explicit === 'none') return null;
  if (
    explicit === 'click' ||
    explicit === 'select' ||
    explicit === 'toggleOn' ||
    explicit === 'toggleOff' ||
    explicit === 'confirm'
  ) {
    return explicit;
  }

  const role = interactive.getAttribute?.('role');
  if (role === 'switch' || role === 'checkbox') {
    const currentlyChecked = interactive.getAttribute?.('aria-checked') === 'true';
    return currentlyChecked ? 'toggleOff' : 'toggleOn';
  }

  if (role === 'radio') {
    const currentlyChecked = interactive.getAttribute?.('aria-checked') === 'true';
    return currentlyChecked ? null : 'select';
  }

  const ariaPressed = interactive.getAttribute?.('aria-pressed');
  if (ariaPressed === 'true') {
    return 'toggleOff';
  }
  if (ariaPressed === 'false') {
    return 'toggleOn';
  }

  if (interactive.getAttribute?.('type') === 'submit') {
    return 'confirm';
  }

  if (
    role === 'tab' ||
    role === 'option' ||
    interactive.closest?.(
      'article, [data-testid^="game-card-"], [data-testid^="continue-card-"], [data-testid^="continue-watching-card-"], [data-testid^="list-row-"], aside nav'
    )
  ) {
    return 'select';
  }

  return 'click';
}

export interface KeyboardAudioEventLike {
  key: string;
  repeat?: boolean;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  target: AudioTargetLike | null | undefined;
}

/**
 * Classifies a keyboard event into a tactile UI sound kind:
 * - Expanded combobox inputs (Spotlight / Unified Search): Arrow/Home/End -> 'select', Enter -> 'confirm'
 *   (regular typing and Spacebar remain strictly silent).
 * - Focused interactive controls: Enter / Space -> classified target sound.
 * - 10-foot TV / Gamepad focusable cards: Arrow keys -> 'select'.
 */
export function classifyKeyboardAudioEvent(
  event: KeyboardAudioEventLike
): UiSoundKind | null {
  if (event.repeat) return null;
  if (event.metaKey || event.ctrlKey || event.altKey) return null;

  const target = event.target;
  if (!target || typeof target.closest !== 'function') return null;
  if (target.closest('[data-no-ui-sound="true"]')) return null;

  const role = target.getAttribute?.('role');
  if (
    role === 'combobox' &&
    target.getAttribute?.('aria-expanded') === 'true' &&
    Boolean(target.getAttribute?.('aria-activedescendant'))
  ) {
    if (
      event.key === 'ArrowDown' ||
      event.key === 'ArrowUp' ||
      event.key === 'Home' ||
      event.key === 'End'
    ) {
      return 'select';
    }
    if (event.key === 'Enter') {
      return 'confirm';
    }
    return null;
  }

  if (event.key === 'Enter' || event.key === ' ') {
    return classifyInteractiveAudioTarget(target);
  }

  if (
    (event.key === 'ArrowUp' ||
      event.key === 'ArrowDown' ||
      event.key === 'ArrowLeft' ||
      event.key === 'ArrowRight') &&
    target.closest('[data-tv-focusable="true"]')
  ) {
    return 'select';
  }

  return null;
}

interface ToneStage {
  type: OscillatorType;
  startHz: number;
  endHz: number;
  delaySec: number;
  durationSec: number;
  gain: number;
  lowpassHz: number;
}

const SOUND_RECIPES: Record<UiSoundKind, ToneStage[]> = {
  // Subtle rounded Apple-style button tap
  click: [
    {
      type: 'triangle',
      startHz: 880,
      endHz: 460,
      delaySec: 0,
      durationSec: 0.026,
      gain: 0.046,
      lowpassHz: 2400,
    },
  ],

  // Warm, softer card / tab selection pop
  select: [
    {
      type: 'sine',
      startHz: 620,
      endHz: 410,
      delaySec: 0,
      durationSec: 0.034,
      gain: 0.044,
      lowpassHz: 1900,
    },
  ],

  // Clean ascending soft switch ON tone
  toggleOn: [
    {
      type: 'sine',
      startHz: 520,
      endHz: 780,
      delaySec: 0,
      durationSec: 0.042,
      gain: 0.048,
      lowpassHz: 2800,
    },
  ],

  // Soft descending switch OFF tone
  toggleOff: [
    {
      type: 'sine',
      startHz: 640,
      endHz: 430,
      delaySec: 0,
      durationSec: 0.038,
      gain: 0.042,
      lowpassHz: 2200,
    },
  ],

  // Subtle two-note harmonic confirmation
  confirm: [
    {
      type: 'sine',
      startHz: 660,
      endHz: 660,
      delaySec: 0,
      durationSec: 0.055,
      gain: 0.045,
      lowpassHz: 3000,
    },
    {
      type: 'sine',
      startHz: 880,
      endHz: 880,
      delaySec: 0.034,
      durationSec: 0.068,
      gain: 0.036,
      lowpassHz: 3200,
    },
  ],
};

/** Safe exponential-ramp floor (-60 dB; never ramp exponentially to 0). */
export const UI_SOUND_GAIN_FLOOR = 0.001;
/** Post-envelope oscillator stop padding (>= 10ms prevents stop-transient clicks). */
export const UI_SOUND_STOP_PADDING_SEC = 0.012;

function scheduleUiSoundStages(
  ctx: AudioContextLike,
  stages: ToneStage[],
  gainScale: number
): void {
  if (ctx.state === 'closed') return;
  const now = ctx.currentTime;

  for (const stage of stages) {
    const t0 = now + stage.delaySec;
    const tEnd = t0 + stage.durationSec;
    const attackEnd = Math.min(t0 + 0.0015, t0 + stage.durationSec * 0.4);

    const osc = ctx.createOscillator();
    osc.type = stage.type;
    osc.frequency.setValueAtTime(stage.startHz, t0);
    if (stage.endHz !== stage.startHz) {
      osc.frequency.exponentialRampToValueAtTime(stage.endHz, tEnd);
    }

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(stage.lowpassHz, t0);
    filter.Q.setValueAtTime(0.7, t0);

    const gain = ctx.createGain();
    const peak = Math.max(UI_SOUND_GAIN_FLOOR + 0.001, Math.min(0.8, stage.gain * gainScale));
    gain.gain.setValueAtTime(UI_SOUND_GAIN_FLOOR, t0);
    gain.gain.exponentialRampToValueAtTime(peak, attackEnd);
    gain.gain.exponentialRampToValueAtTime(UI_SOUND_GAIN_FLOOR, tEnd);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc.onended = () => {
      try {
        osc.disconnect?.();
        filter.disconnect?.();
        gain.disconnect?.();
      } catch {
        // Ignore already-disconnected nodes
      }
    };

    osc.start(t0);
    osc.stop(tEnd + UI_SOUND_STOP_PADDING_SEC);
  }
}

/**
 * Synthesizes a subtle, clean Apple-style UI sound on the provided AudioContext.
 * If the context is suspended and resumes asynchronously, defers node scheduling
 * until `resume()` resolves so the first user gesture is never clipped or dropped.
 */
export function playAppleUiSound(
  ctx: AudioContextLike | null | undefined,
  kind: UiSoundKind,
  options: UiSoundPlayOptions = {}
): boolean {
  if (!ctx || ctx.state === 'closed') return false;
  try {
    const stages = SOUND_RECIPES[kind];
    const gainScale = Math.max(0.1, Math.min(1.2, options.gainScale ?? 1));

    if (ctx.state === 'suspended') {
      const resumeResult = ctx.resume();
      if (ctx.state === 'suspended' && resumeResult && typeof resumeResult.then === 'function') {
        void resumeResult
          .then(() => {
            if (ctx.state !== 'closed') {
              scheduleUiSoundStages(ctx, stages, gainScale);
            }
          })
          .catch(() => {});
        return true;
      }
      void Promise.resolve(resumeResult).catch(() => {});
    }

    scheduleUiSoundStages(ctx, stages, gainScale);
    return true;
  } catch {
    return false;
  }
}

// Lazy browser singleton AudioContext (never created while UI sounds are disabled)
let sharedAudioContext: AudioContextLike | null = null;
let lastPlayedTimestampMs = 0;

function getBrowserAudioContext(): AudioContextLike | null {
  if (typeof window === 'undefined') return null;
  if (sharedAudioContext && sharedAudioContext.state !== 'closed') {
    return sharedAudioContext;
  }
  sharedAudioContext = null;
  try {
    const win = window as unknown as {
      AudioContext?: new () => AudioContextLike;
      webkitAudioContext?: new () => AudioContextLike;
    };
    const AudioCtx = win.AudioContext ?? win.webkitAudioContext;
    if (!AudioCtx) return null;
    sharedAudioContext = new AudioCtx();
    return sharedAudioContext;
  } catch {
    return null;
  }
}

export function triggerAppleUiSound(
  kind: UiSoundKind,
  enabled = true
): boolean {
  if (!enabled) return false;
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
    return false;
  }
  const nowMs = Date.now();
  if (!shouldPlayUiSound(enabled, nowMs, lastPlayedTimestampMs)) {
    return false;
  }
  const gainScale = computeRapidNavigationGainScale(nowMs, lastPlayedTimestampMs);
  const ctx = getBrowserAudioContext();
  if (!ctx) return false;
  lastPlayedTimestampMs = nowMs;
  return playAppleUiSound(ctx, kind, { gainScale });
}

/**
 * Suspends the shared AudioContext when running so disabled sound settings
 * or hidden tabs do not keep a hardware audio output stream alive.
 */
export function suspendSharedUiAudioContext(
  ctx: AudioContextLike | null | undefined = sharedAudioContext
): boolean {
  if (!ctx || ctx.state !== 'running' || typeof ctx.suspend !== 'function') {
    return false;
  }
  try {
    void Promise.resolve(ctx.suspend()).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

export function resetUiSoundRuntimeForTests(): void {
  sharedAudioContext = null;
  lastPlayedTimestampMs = 0;
}

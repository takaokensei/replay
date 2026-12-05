// Motion primitives inspired by Apple WWDC Fluid Interfaces & emilkowalski/skills (animate / apple-design).
// Principles: compositor-only properties (transform, opacity), swift-out easing, interruptible springs, < 300ms feel.

export const APPLE_EASE = [0.23, 1, 0.32, 1] as const;

export const APPLE_SPRING = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 36,
  mass: 0.9,
};

export const APPLE_SPRING_GENTLE = {
  type: 'spring' as const,
  stiffness: 340,
  damping: 32,
  mass: 0.95,
};

export const APPLE_SPRING_SNAPPY = {
  type: 'spring' as const,
  stiffness: 560,
  damping: 38,
  mass: 0.75,
};

export const APPLE_TRANSITION_FAST = {
  duration: 0.18,
  ease: APPLE_EASE,
} as const;

export const APPLE_TRANSITION_VIEW = {
  duration: 0.24,
  ease: APPLE_EASE,
} as const;

# REPLAY — Design Guardrails

## Design intent
REPLAY is a premium personal game library for desktop. It should feel calm, precise, content-first and at home in the macOS ecosystem, while maintaining its own identity.

Use macOS Tahoe, Apple Music, Finder and System Settings as design references. Do not copy an Apple app literally. Do not produce a generic SaaS dashboard or gaming launcher.

## Liquid Glass
- Use Liquid Glass only for functional navigation and controls.
- Suitable areas: toolbar, sidebar, menus, popovers and transient controls.
- Keep game covers, game cards, notes and main content surfaces clear.
- Never add blur or transparency just for decoration.
- Keep contrast and text legibility stable over changing backgrounds.
- Provide opaque fallbacks and a reduced-transparency option.
- Treat CSS blur as an approximation, not native Liquid Glass.

## Color
- Use neutral black, white and gray surfaces.
- Reserve blue for primary actions, selection and focus.
- Do not use neon, cyan, purple, gold, orange or decorative gradients.
- Avoid making every dark surface pure black.
- Maintain accessible contrast in all interaction states.

## Typography
- Prefer the native system font stack.
- Define and reuse a restrained type scale.
- Keep metadata discreet but readable.
- Avoid arbitrary font weights, all-caps labels and inconsistent line heights.

## Layout
- Prefer generous, intentional spacing.
- Keep sidebar, toolbar, headings and game grid aligned.
- Use consistent card ratios and grid gaps.
- Use separators sparingly; do not outline every component.
- Avoid turning every component into a rounded card.
- Keep controls compact and group toolbar actions logically.

## Desktop behavior
- Prioritize keyboard and pointer interaction.
- Support window resizing and sensible desktop breakpoints.
- Implement clear keyboard focus states and shortcuts where appropriate.
- Do not fake macOS window chrome inside a browser page.
- Preserve the existing app architecture and functionality.

## Implementation discipline
- Inspect the existing code before changing it.
- Reuse existing components and dependencies where sensible.
- Centralize color, spacing, radius, shadow and material tokens.
- Do not add dependencies without a concrete need.
- Support light and dark appearances.
- Respect reduced-motion preferences and offer reduced transparency.

## Visual QA — required before completion
1. Run the application and inspect the rendered UI.
2. Capture screenshots at 1440x900 and a narrower desktop size.
3. Review both light and dark appearances.
4. Check typography, alignment, spacing and grid consistency.
5. Check hover, selected, focus, disabled and empty states.
6. Test keyboard navigation and accessibility.
7. Compare screenshots against approved baselines.
8. Fix visible regressions and repeat the review.
9. Never claim visual completion based only on source-code inspection.

## Autonomous parallel agent runs

For an independent, user-visible improvement in a separate PR, follow [AUTONOMOUS-AGENT-PROMPT.md](AUTONOMOUS-AGENT-PROMPT.md). Assign each concurrent run a distinct mission. Agents must inspect open PR path claims before editing and reserve narrow paths in a draft PR. Path claims reduce collisions but are not atomic, so use a coordinator for high concurrency. Repository checks and this file remain authoritative.

## Visual polish round

For visual or UX polish, take one free task from [PLANO-POLIMENTO.md](PLANO-POLIMENTO.md). Usability defects (wave 0) come before appearance. It has the measured problems, the scales, the order and how to use generated mockups as a reference.

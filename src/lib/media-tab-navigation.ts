import type { KeyboardEvent } from 'react';
import { resolveRovingTabIndex } from './a11y-focus';

export function handleMediaTabKeyDown(event: KeyboardEvent<HTMLDivElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

  const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  const current = tabs.findIndex((tab) => tab === event.target);
  if (current < 0) return;

  const next = resolveRovingTabIndex(current, tabs.length, event.key);
  if (next === null) return;
  event.preventDefault();
  tabs[next].focus();
  if (next !== current) tabs[next].click();
}

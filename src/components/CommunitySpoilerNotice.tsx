import { Eye, EyeOff } from 'lucide-react';

interface CommunitySpoilerNoticeProps {
  message: string;
  revealLabel: string;
  onReveal: () => void;
}

/**
 * Shared spoiler gate for Community reviews (both Hub feed and Anime Detail).
 * Keeps touch target >= 28px and clear keyboard focus rings per WCAG 2.2 AA.
 */
export function CommunitySpoilerNotice({
  message,
  revealLabel,
  onReveal,
}: CommunitySpoilerNoticeProps) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 px-3 py-2 text-[12.5px] text-[var(--text-secondary)]">
      <span className="inline-flex items-center gap-1.5">
        <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{message}</span>
      </span>
      <button
        type="button"
        onClick={onReveal}
        className="inline-flex min-h-[28px] items-center gap-1 rounded-full px-2.5 font-medium text-[var(--accent)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
      >
        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{revealLabel}</span>
      </button>
    </div>
  );
}

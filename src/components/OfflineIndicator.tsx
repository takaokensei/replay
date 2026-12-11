import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '@/src/hooks/useOnlineStatus';
import { useI18n } from '@/src/hooks/useI18n';

/**
 * Calm macOS-native floating indicator shown ONLY when the browser goes offline.
 */
export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  const { t } = useI18n();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="offline-indicator"
      className="fixed bottom-4 right-4 z-50"
    >
      <div className="replay-glass-pill flex items-center gap-2 rounded-full px-3.5 py-2 text-[12.5px] font-medium text-[var(--text-primary)]">
        <WifiOff className="h-3.5 w-3.5 text-[var(--text-secondary)] shrink-0" strokeWidth={2} />
        <span>{t.pwa.offlineBadge}</span>
        <span className="hidden sm:inline text-[var(--text-tertiary)]">
          · {t.pwa.offlineDescription}
        </span>
      </div>
    </div>
  );
}

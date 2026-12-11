import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '@/src/hooks/usePWAInstall';
import { useI18n } from '@/src/hooks/useI18n';
import { DropdownMenuItem } from '@/src/components/ui/dropdown-menu';
import { isTauriRuntime } from '@/src/lib/api';

/**
 * In-app PWA install menu item for the Toolbar account menu (Chromium native
 * beforeinstallprompt + iOS Safari Add to Home Screen instructions). Hidden
 * automatically in standalone PWA mode and Tauri native builds.
 */
export function PWAInstallMenuItem() {
  const { canInstall, isIOS, isInstalled, promptInstall } = usePWAInstall();
  const { t } = useI18n();
  const [showIOSDialog, setShowIOSDialog] = useState(false);

  if (isInstalled || isTauriRuntime() || (!canInstall && !isIOS)) {
    return null;
  }

  return (
    <>
      <DropdownMenuItem
        data-testid="pwa-install-menu-item"
        onSelect={(e) => {
          if (canInstall) {
            void promptInstall();
          } else if (isIOS) {
            e.preventDefault();
            setShowIOSDialog(true);
          }
        }}
      >
        {isIOS ? (
          <Share className="h-4 w-4 text-[var(--accent)]" />
        ) : (
          <Download className="h-4 w-4 text-[var(--accent)]" />
        )}
        <span>{t.pwa.installApp}</span>
      </DropdownMenuItem>

      {showIOSDialog && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t.pwa.installHintIosTitle}
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
          onClick={() => setShowIOSDialog(false)}
        >
          <div
            className="replay-glass-popover w-full max-w-[340px] rounded-2xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <h3 className="apple-display text-[16px] font-semibold text-[var(--text-primary)]">
                {t.pwa.installHintIosTitle}
              </h3>
              <button
                type="button"
                onClick={() => setShowIOSDialog(false)}
                aria-label={t.pwa.installGotIt}
                className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <ol className="space-y-2 text-[13.5px] text-[var(--text-secondary)] list-decimal pl-5">
              <li>{t.pwa.installHintIosStep1}</li>
              <li>{t.pwa.installHintIosStep2}</li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSDialog(false)}
              className="w-full h-9 rounded-full bg-[var(--accent)] text-[13px] font-medium text-white hover:bg-[var(--accent-hover)] transition-colors cursor-pointer"
            >
              {t.pwa.installGotIt}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

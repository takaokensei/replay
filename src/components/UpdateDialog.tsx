import { motion } from 'motion/react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { ReplayLogo } from '@/src/components/ReplayLogo';
import { Button } from '@/src/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/src/components/ui/dialog';
import type {
  AvailableUpdateInfo,
  UpdateDownloadProgress,
  UpdaterStatus,
} from '@/src/hooks/useAppUpdater';
import { formatBytesPt, parseReleaseNotes } from '@/src/lib/updater';
import { useI18n } from '@/src/hooks/useI18n';
import { APPLE_SPRING_GENTLE } from '@/src/lib/motion';

interface UpdateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isDesktopTauri: boolean;
  currentVersion: string;
  status: UpdaterStatus;
  availableUpdate: AvailableUpdateInfo | null;
  downloadProgress: UpdateDownloadProgress;
  errorMessage: string | null;
  onCheckAgain: () => void;
  onDownload: () => void;
  onExit: boolean;
  setOnExit: (value: boolean) => void;
  blocked: boolean;
  onInstallUpdate: () => void;
}

/**
 * Apple macOS Software Update / Sparkle-inspired update sheet.
 * Calm hierarchy, inset release notes card, smooth progress bar, and zero clutter.
 */
export function UpdateDialog({
  open,
  onOpenChange,
  isDesktopTauri,
  currentVersion,
  status,
  availableUpdate,
  downloadProgress,
  errorMessage,
  onCheckAgain,
  onDownload, onExit, setOnExit, blocked, onInstallUpdate,
}: UpdateDialogProps) {
  const { t, format, formatDate } = useI18n();
  const notes = parseReleaseNotes(availableUpdate?.body);
  const releaseDate = formatDate(availableUpdate?.date, 'long');
  const isDownloading = status === 'downloading' || status === 'installing';

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (status === 'installing') return;
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-[440px] max-h-[85dvh] overflow-y-auto break-words">
        <div className="flex flex-col items-center text-center pt-1">
          <div className="mb-3.5 rounded-[18px] p-1 shadow-[0_8px_24px_rgba(0,122,255,0.18)]">
            <ReplayLogo size={54} />
          </div>

          <DialogHeader className="items-center text-center space-y-1">
            <DialogTitle className="text-[19px] font-semibold tracking-[-0.02em]">
              {status === 'available' && availableUpdate
                ? format(t.updater.titleAvailable, {
                    version: availableUpdate.version,
                  })
                : status === 'downloading' && availableUpdate
                  ? format(t.updater.titleDownloading, {
                      version: availableUpdate.version,
                    })
                  : status === 'ready'
                    ? t.updater.titleReady
                    : status === 'installing' ? t.updater.restarting : status === 'checking'
                      ? t.updater.titleChecking
                      : status === 'error'
                        ? t.updater.titleError
                        : t.updater.titleUpToDate}
            </DialogTitle>
            <DialogDescription className="text-[13px] text-[var(--text-secondary)]">
              {status === 'available' && availableUpdate ? (
                <>
                  {format(t.updater.currentVersion, {
                    version: availableUpdate.currentVersion,
                  })}
                  {releaseDate
                    ? ` · ${format(t.updater.publishedOn, { date: releaseDate })}`
                    : ''}
                </>
              ) : (
                <>
                  {format(t.updater.currentVersion, { version: currentVersion })}
                  {isDesktopTauri ? ' · GitHub Releases' : ''}
                </>
              )}
            </DialogDescription>
          </DialogHeader>
        </div>

        {/* Status Body */}
        <div className="mt-5">
          {status === 'checking' && (
            <div className="flex items-center justify-center gap-2.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 px-4 py-5 text-[13px] text-[var(--text-secondary)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
              <span>{t.updater.checkingMessage}</span>
            </div>
          )}

          {status === 'up-to-date' && (
            <div className="flex items-center justify-center gap-2.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 px-4 py-4 text-[13px] text-[var(--text-secondary)]">
              <CheckCircle2
                className="h-4 w-4 shrink-0 text-[#28A745] dark:text-[#30D158]"
                strokeWidth={2}
              />
              <span>{t.updater.upToDateMessage}</span>
            </div>
          )}

          {status === 'error' && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-[var(--danger)]/20 bg-[var(--danger)]/8 px-4 py-3.5 text-left text-[12.5px] leading-relaxed text-[var(--danger)]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMessage || t.updater.titleError}</span>
            </div>
          )}

          {(status === 'available' || status === 'downloading' || status === 'ready' || status === 'installing') && (
            <div className="space-y-4">
              {(notes.summary || notes.highlights.length > 0) && (
                <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/75 px-4 py-3.5 text-left space-y-2">
                  <p className="text-[11.5px] font-semibold text-[var(--text-tertiary)]">
                    {t.updater.whatsNew}
                  </p>
                  {notes.summary && (
                    <p className="text-[13px] leading-relaxed text-[var(--text-primary)]">
                      {notes.summary}
                    </p>
                  )}
                  {notes.highlights.length > 0 && (
                    <ul className="space-y-1.5 text-[12.5px] leading-snug text-[var(--text-secondary)]">
                      {notes.highlights.map((item, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span
                            aria-hidden="true"
                            className="mt-[6px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]"
                          />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {isDownloading && (
                <div className="space-y-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 px-4 py-3.5">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="font-medium text-[var(--text-primary)]">
                      {status === 'installing'
                        ? t.updater.restarting
                        : format(t.titlebar.downloadingPercent, {
                            percent: downloadProgress.percent,
                          })}
                    </span>
                    <span className="tabular-nums text-[var(--text-secondary)]">
                      {downloadProgress.percent}%
                    </span>
                  </div>

                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--border-hairline)]">
                    <motion.div
                      className="h-full rounded-full bg-[var(--accent)]"
                      initial={{ width: '0%' }}
                      animate={{ width: `${Math.max(4, downloadProgress.percent)}%` }}
                      transition={APPLE_SPRING_GENTLE}
                    />
                  </div>

                  {downloadProgress.totalBytes ? (
                    <p className="text-right text-[11px] tabular-nums text-[var(--text-tertiary)]">
                      {formatBytesPt(downloadProgress.downloadedBytes)} /{' '}
                      {formatBytesPt(downloadProgress.totalBytes)}
                    </p>
                  ) : null}
                </div>
              )}
            </div>
          )}
        </div>

        {status === 'ready' && (
          <div className="space-y-2 text-[13px]">
            {blocked && <p role="status">{t.updater.busy}</p>}
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={onExit} onChange={e => setOnExit(e.target.checked)} />
              {t.updater.onExit}
            </label>
          </div>
        )}
        {/* Actions */}
        <div className="mt-6 flex items-center justify-end gap-2">
          {status === 'available' || status === 'ready' ? (
            <>
              <Button
                type="button"
                variant="secondary"
                onClick={() => onOpenChange(false)}
              >
                {t.updater.notNow}
              </Button>
              <Button
                type="button"
                variant="primary"
                disabled={status === 'ready' && blocked}
                onClick={status === 'ready' ? onInstallUpdate : onDownload}
              >
                <Download className="h-3.5 w-3.5" />
                <span>{status === 'ready' ? t.updater.updateAndRestart : t.updater.download}</span>
              </Button>
            </>
          ) : status === 'downloading' ? (
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>{t.updater.close}</Button>
          ) : status === 'installing' ? (
            <Button type="button" variant="secondary" disabled>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>{t.updater.restarting}</span>
            </Button>
          ) : (
            <>
              {isDesktopTauri && status !== 'checking' && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={onCheckAgain}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>{t.updater.tryAgain}</span>
                </Button>
              )}
              <Button
                type="button"
                variant="primary"
                onClick={() => onOpenChange(false)}
              >
                {t.updater.close}
              </Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

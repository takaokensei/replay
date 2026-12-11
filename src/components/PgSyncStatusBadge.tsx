import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useAnimationControls,
  useReducedMotion,
} from 'motion/react';
import {
  AlertCircle,
  Check,
  CloudOff,
  CloudUpload,
  Database,
  LogIn,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/src/components/ui/popover';
import { useI18n } from '@/src/hooks/useI18n';
import type { PgSyncSnapshot } from '@/src/lib/pg-offline-queue';
import { APPLE_EASE } from '@/src/lib/motion';
import { cn } from '@/src/lib/utils';

const SYNC_ICON_SPRING = {
  type: 'spring' as const,
  stiffness: 520,
  damping: 20,
  mass: 0.65,
};

const SYNC_LABEL_SPRING = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 28,
  mass: 0.6,
};

const SYNC_TAP_SPRING = {
  type: 'spring' as const,
  stiffness: 540,
  damping: 26,
  mass: 0.55,
};

interface PgSyncStatusBadgeProps {
  sync: PgSyncSnapshot;
  onSyncNow?: () => void;
  onClearQueue?: () => void;
  onSignIn?: () => void;
  compact?: boolean;
  className?: string;
}

function formatLastSyncedTime(
  iso: string | null,
  locale: string,
  neverLabel: string
): string {
  if (!iso) return neverLabel;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return neverLabel;
  try {
    return new Intl.DateTimeFormat(locale, {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: 'short',
    }).format(date);
  } catch {
    return date.toLocaleTimeString();
  }
}

/**
 * Calm macOS Tahoe Liquid Glass top-bar indicator badge for PostgreSQL offline queue sync status.
 * Uses icon + concise label + tabular-nums count with spring physics feedback on live status updates.
 */
export function PgSyncStatusBadge({
  sync,
  onSyncNow,
  onClearQueue,
  onSignIn,
  compact = false,
  className,
}: PgSyncStatusBadgeProps) {
  const { t, locale, format } = useI18n();
  const prefersReducedMotion = Boolean(useReducedMotion());
  const capsuleControls = useAnimationControls();

  const prevStateRef = useRef({
    phase: sync.phase,
    pendingCount: sync.pendingCount,
  });
  const [updatePulse, setUpdatePulse] = useState(0);

  useEffect(() => {
    const prev = prevStateRef.current;
    const changed =
      prev.phase !== sync.phase || prev.pendingCount !== sync.pendingCount;
    prevStateRef.current = {
      phase: sync.phase,
      pendingCount: sync.pendingCount,
    };

    if (!changed) return;

    setUpdatePulse((n) => n + 1);

    if (!prefersReducedMotion) {
      void capsuleControls
        .start({
          scale: 1.05,
          transition: {
            type: 'spring',
            stiffness: 580,
            damping: 19,
            mass: 0.55,
          },
        })
        .then(() =>
          capsuleControls.start({
            scale: 1,
            transition: {
              type: 'spring',
              stiffness: 420,
              damping: 22,
              mass: 0.65,
            },
          })
        );
    }
  }, [sync.phase, sync.pendingCount, prefersReducedMotion, capsuleControls]);

  const presentation = useMemo(() => {
    switch (sync.phase) {
      case 'syncing':
        return {
          icon: RefreshCw,
          spin: true,
          label: t.pgSync.syncingBadge,
          description: t.pgSync.syncingDescription,
          iconClass: 'text-[var(--accent)]',
          haloClass: 'border-[var(--accent)]/60',
          badgeTone:
            'border-[var(--accent)]/35 bg-[var(--bg-active)] text-[var(--text-primary)]',
        };
      case 'offline':
        return {
          icon: CloudOff,
          spin: false,
          label:
            sync.pendingCount > 0
              ? `${t.pgSync.offlineBadge} · ${sync.pendingCount}`
              : t.pgSync.offlineBadge,
          description:
            sync.pendingCount > 0
              ? format(t.pgSync.offlineWithQueueDescription, {
                  count: sync.pendingCount,
                })
              : t.pgSync.offlineDescription,
          iconClass: 'text-[var(--text-secondary)]',
          haloClass: 'border-[var(--text-secondary)]/45',
          badgeTone: 'text-[var(--text-primary)]',
        };
      case 'error':
        return {
          icon: AlertCircle,
          spin: false,
          label: format(t.pgSync.errorBadge, { count: sync.pendingCount }),
          description: sync.lastError
            ? `${t.pgSync.errorDescription} (${sync.lastError})`
            : t.pgSync.errorDescription,
          iconClass: 'text-[var(--danger)]',
          haloClass: 'border-[var(--danger)]/60',
          badgeTone:
            'border-[var(--danger)]/35 text-[var(--text-primary)]',
        };
      case 'queued':
        return {
          icon: CloudUpload,
          spin: false,
          label: format(t.pgSync.queuedBadge, { count: sync.pendingCount }),
          description: format(t.pgSync.queuedDescription, {
            count: sync.pendingCount,
          }),
          iconClass: 'text-[var(--accent)]',
          haloClass: 'border-[var(--accent)]/60',
          badgeTone:
            'border-[var(--accent)]/35 text-[var(--text-primary)]',
        };
      case 'synced':
        return {
          icon: Database,
          spin: false,
          label: t.pgSync.syncedBadge,
          description: t.pgSync.syncedDescription,
          iconClass: 'text-[var(--accent)]',
          haloClass: 'border-[var(--accent)]/65',
          badgeTone: 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
        };
      case 'local':
      default:
        return {
          icon: Database,
          spin: false,
          label: t.pgSync.localBadge,
          description: t.pgSync.localDescription,
          iconClass: 'text-[var(--text-tertiary)]',
          haloClass: 'border-[var(--text-tertiary)]/40',
          badgeTone: 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
        };
    }
  }, [sync, t.pgSync, format]);

  const Icon = presentation.icon;
  const formattedLastSync = formatLastSyncedTime(
    sync.lastSyncedAt,
    locale,
    t.pgSync.neverSynced
  );
  const showCountPill =
    sync.pendingCount > 0 &&
    (sync.phase === 'queued' || sync.phase === 'offline' || sync.phase === 'error');

  return (
    <Popover>
      <PopoverTrigger asChild>
        <motion.button
          type="button"
          data-testid="pg-sync-status-badge"
          data-sync-phase={sync.phase}
          data-pending-count={sync.pendingCount}
          data-sync-pulse={updatePulse}
          aria-label={`${t.pgSync.ariaLabel}: ${presentation.label}`}
          title={`${t.pgSync.title} — ${presentation.label}`}
          animate={capsuleControls}
          whileTap={prefersReducedMotion ? undefined : { scale: 0.96 }}
          transition={SYNC_TAP_SPRING}
          className={cn(
            'replay-glass-pill-interactive relative inline-flex h-[38px] items-center justify-center gap-1.5 rounded-full whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
            compact
              ? sync.phase === 'queued' || sync.phase === 'syncing' || sync.phase === 'error'
                ? 'w-[38px] px-0 md:w-auto md:px-3'
                : 'w-[38px] px-0 xl:w-auto xl:px-3'
              : 'px-3',
            presentation.badgeTone,
            className
          )}
        >
          {/* Single-shot status-confirmation ring on live updates (compositor-only, never loops) */}
          {!prefersReducedMotion && updatePulse > 0 && (
            <motion.span
              key={`sync-halo-${updatePulse}`}
              aria-hidden="true"
              initial={{ scale: 0.95, opacity: 0.6 }}
              animate={{ scale: 1.16, opacity: 0 }}
              transition={{ duration: 0.52, ease: APPLE_EASE }}
              className={cn(
                'pointer-events-none absolute inset-0 rounded-full border-[1.5px]',
                presentation.haloClass
              )}
            />
          )}

          <motion.span
            key={updatePulse > 0 ? `sync-icon-${sync.phase}-${updatePulse}` : 'sync-icon-init'}
            initial={
              prefersReducedMotion || updatePulse === 0
                ? false
                : { scale: 0.74, opacity: 0.7 }
            }
            animate={{ scale: 1, opacity: 1 }}
            transition={SYNC_ICON_SPRING}
            className="relative inline-flex items-center justify-center"
          >
            <Icon
              className={cn(
                'h-[14.5px] w-[14.5px] shrink-0 transition-colors duration-150',
                presentation.iconClass,
                presentation.spin && !prefersReducedMotion && 'animate-spin'
              )}
              strokeWidth={1.95}
              aria-hidden="true"
            />
            <AnimatePresence initial={false}>
              {sync.phase === 'synced' ? (
                <motion.span
                  key="synced-check"
                  aria-hidden="true"
                  initial={
                    prefersReducedMotion ? false : { scale: 0, opacity: 0 }
                  }
                  animate={{ scale: 1, opacity: 1 }}
                  exit={prefersReducedMotion ? undefined : { scale: 0, opacity: 0 }}
                  transition={{
                    type: 'spring',
                    stiffness: 560,
                    damping: 18,
                    mass: 0.55,
                  }}
                  className="absolute -bottom-0.5 -right-1 inline-flex h-2.5 w-2.5 items-center justify-center rounded-full bg-[var(--accent)] text-white ring-[1.5px] ring-[var(--bg-canvas)]"
                >
                  <Check className="h-[7px] w-[7px]" strokeWidth={3.2} />
                </motion.span>
              ) : (
                !showCountPill && (
                  <motion.span
                    key={`status-dot-${sync.phase}`}
                    aria-hidden="true"
                    data-testid="pg-sync-status-dot"
                    initial={prefersReducedMotion ? false : { scale: 0, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={prefersReducedMotion ? undefined : { scale: 0, opacity: 0 }}
                    transition={SYNC_ICON_SPRING}
                    className={cn(
                      'absolute -bottom-0.5 -right-1 inline-block h-[7px] w-[7px] rounded-full ring-[1.5px] ring-[var(--bg-canvas)]',
                      sync.phase === 'syncing'
                        ? 'bg-[var(--accent)]'
                        : sync.phase === 'error'
                          ? 'bg-[var(--danger)]'
                          : sync.phase === 'offline'
                            ? 'bg-[var(--text-secondary)]'
                            : 'bg-[var(--text-tertiary)]/75'
                    )}
                  />
                )
              )}
            </AnimatePresence>
          </motion.span>

          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={`${sync.phase}-${sync.pendingCount}`}
              initial={
                prefersReducedMotion
                  ? false
                  : { opacity: 0, y: 4, scale: 0.94 }
              }
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={
                prefersReducedMotion
                  ? undefined
                  : { opacity: 0, y: -4, scale: 0.94 }
              }
              transition={prefersReducedMotion ? { duration: 0.01 } : SYNC_LABEL_SPRING}
              className={cn(
                'text-[12px] font-medium leading-none tabular-nums',
                compact
                  ? sync.phase === 'queued' || sync.phase === 'syncing' || sync.phase === 'error'
                    ? 'hidden md:inline'
                    : 'hidden xl:inline'
                  : 'hidden xl:inline'
              )}
            >
              {presentation.label}
            </motion.span>
          </AnimatePresence>

          <AnimatePresence initial={false}>
            {showCountPill && (
              <motion.span
                key={`count-${sync.pendingCount}`}
                aria-hidden="true"
                data-testid="pg-sync-pending-count"
                initial={
                  prefersReducedMotion ? false : { scale: 0.65, opacity: 0 }
                }
                animate={{ scale: 1, opacity: 1 }}
                exit={prefersReducedMotion ? undefined : { scale: 0.65, opacity: 0 }}
                transition={SYNC_ICON_SPRING}
                className={cn(
                  'inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10.5px] font-semibold leading-none tabular-nums',
                  sync.phase === 'error'
                    ? 'bg-[var(--danger)] text-white'
                    : 'bg-[var(--accent)] text-white',
                  compact ? 'md:hidden absolute -top-0.5 -right-0.5' : 'xl:hidden'
                )}
              >
                {sync.pendingCount}
              </motion.span>
            )}
          </AnimatePresence>
        </motion.button>
      </PopoverTrigger>

      <PopoverContent
        align="end"
        data-testid="pg-sync-status-popover"
        className="w-[292px] p-3.5 space-y-3"
      >
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-[var(--bg-subtle)]">
            <Icon
              className={cn(
                'h-4 w-4',
                presentation.iconClass,
                presentation.spin && !prefersReducedMotion && 'animate-spin'
              )}
              strokeWidth={1.95}
              aria-hidden="true"
            />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[13px] font-semibold text-[var(--text-primary)] truncate">
                {t.pgSync.title}
              </p>
              <span
                role="status"
                aria-live="polite"
                className={cn(
                  'text-[11px] font-semibold tabular-nums shrink-0',
                  sync.phase === 'error'
                    ? 'text-[var(--danger)]'
                    : sync.phase === 'synced' ||
                        sync.phase === 'queued' ||
                        sync.phase === 'syncing'
                      ? 'text-[var(--accent)]'
                      : 'text-[var(--text-tertiary)]'
                )}
              >
                {presentation.label}
              </span>
            </div>
            <p className="mt-1 text-[12px] leading-[1.45] text-[var(--text-secondary)]">
              {presentation.description}
            </p>
          </div>
        </div>

        {/* Hairline grouped telemetry summary (Apple Settings inset list aesthetic) */}
        <div className="divide-y divide-[var(--border-hairline)] rounded-[11px] bg-[var(--bg-subtle)]/75 px-3 text-[12px]">
          <div className="flex items-center justify-between py-2">
            <span className="text-[var(--text-secondary)]">
              {t.pgSync.pendingChangesLabel}
            </span>
            <span className="font-semibold text-[var(--text-primary)] tabular-nums">
              {sync.pendingCount}
            </span>
          </div>
          <div className="flex items-center justify-between py-2">
            <span className="text-[var(--text-secondary)]">
              {t.pgSync.lastSyncedLabel}
            </span>
            <span className="font-medium text-[var(--text-primary)] tabular-nums">
              {formattedLastSync}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {sync.isAuthenticated ? (
            <>
              {onSyncNow && (
                <button
                  type="button"
                  data-testid="pg-sync-now-button"
                  disabled={!sync.isOnline || sync.phase === 'syncing'}
                  onClick={onSyncNow}
                  className={cn(
                    'inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-[12px] font-medium transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)]',
                    sync.pendingCount > 0
                      ? 'bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)]'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                  )}
                >
                  <RefreshCw
                    className={cn(
                      'h-3.5 w-3.5',
                      sync.phase === 'syncing' &&
                        !prefersReducedMotion &&
                        'animate-spin'
                    )}
                    strokeWidth={2}
                  />
                  <span>
                    {sync.phase === 'error'
                      ? t.pgSync.retrySyncButton
                      : t.pgSync.syncNowButton}
                  </span>
                </button>
              )}
              {sync.pendingCount > 0 && onClearQueue && (
                <button
                  type="button"
                  data-testid="pg-sync-clear-queue-button"
                  onClick={onClearQueue}
                  aria-label={t.pgSync.clearQueueButton}
                  title={t.pgSync.clearQueueButton}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--danger)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)]"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.9} />
                </button>
              )}
            </>
          ) : (
            onSignIn && (
              <button
                type="button"
                data-testid="pg-sync-signin-button"
                onClick={onSignIn}
                className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-full bg-[var(--accent)] px-3 text-[12px] font-medium text-white hover:bg-[var(--accent-hover)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)]"
              >
                <LogIn className="h-3.5 w-3.5" strokeWidth={2} />
                <span className="truncate">{t.pgSync.signInToSyncButton}</span>
              </button>
            )
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check, Pause, Play, Square, Trash2, X } from 'lucide-react';
import {
  computeSessionLogHours,
  formatSessionClock,
  getElapsedSessionMs,
  isSessionRunning,
  type LivePlaySession,
} from '@/src/lib/session-timer';
import { APPLE_EASE, APPLE_SPRING_SNAPPY } from '@/src/lib/motion';
import { useI18n } from '@/src/hooks/useI18n';
import { cn } from '@/src/lib/utils';

interface LiveSessionCapsuleProps {
  session: LivePlaySession | null;
  hasBottomOffset?: boolean;
  onOpenGame: (gameId: number) => void;
  onTogglePause: () => void;
  onFinishSession: (options: { hours: number; note: string }) => Promise<void>;
  onDiscardSession: () => void;
  onOpenFinishPopover?: () => void;
}

/**
 * macOS Tahoe / iOS Live Activity floating Liquid Glass capsule for active play sessions.
 * Uses neutral Liquid Glass + Apple Blue accent, tabular clock numerals, and an inline
 * finish popover to save directly into the game's Play Diary.
 */
export function LiveSessionCapsule({
  session,
  hasBottomOffset = false,
  onOpenGame,
  onTogglePause,
  onFinishSession,
  onDiscardSession,
  onOpenFinishPopover,
}: LiveSessionCapsuleProps) {
  const { locale } = useI18n();
  const prefersReducedMotion = useReducedMotion();
  const isPt = locale === 'pt-BR';
  const isJa = locale === 'ja';

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [finishOpen, setFinishOpen] = useState(false);
  const [hoursDraft, setHoursDraft] = useState('0.1');
  const [noteDraft, setNoteDraft] = useState('');
  const [saving, setSaving] = useState(false);

  const running = isSessionRunning(session);

  useEffect(() => {
    if (!session) {
      setFinishOpen(false);
      setNoteDraft('');
      return;
    }
    setNowMs(Date.now());
    if (!running) return;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [session, running]);

  useEffect(() => {
    if (!finishOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        setFinishOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [finishOpen]);

  if (!session) return null;

  const elapsedMs = getElapsedSessionMs(session, nowMs);
  const formattedClock = formatSessionClock(elapsedMs);

  const labels = isPt
    ? {
        region: 'Sessão de jogo ativa',
        paused: 'Pausada',
        pause: 'Pausar sessão',
        resume: 'Retomar sessão',
        finish: 'Encerrar e registrar',
        finishTitle: 'Registrar no Diário',
        hoursLabel: 'Horas',
        notePlaceholder: 'Nota da sessão (opcional)',
        save: 'Salvar sessão',
        discard: 'Descartar',
        cancel: 'Voltar',
      }
    : isJa
      ? {
          region: 'プレイ中のセッション',
          paused: '一時停止中',
          pause: '一時停止',
          resume: '再開',
          finish: '終了して記録',
          finishTitle: 'プレイ日記に記録',
          hoursLabel: '時間',
          notePlaceholder: 'セッションメモ（任意）',
          save: '保存する',
          discard: '破棄',
          cancel: '戻る',
        }
      : {
          region: 'Active play session',
          paused: 'Paused',
          pause: 'Pause session',
          resume: 'Resume session',
          finish: 'Finish & log',
          finishTitle: 'Log to Play Diary',
          hoursLabel: 'Hours',
          notePlaceholder: 'Session note (optional)',
          save: 'Save session',
          discard: 'Discard',
          cancel: 'Back',
        };

  const handleOpenFinish = () => {
    const computedHours = computeSessionLogHours(
      getElapsedSessionMs(session, Date.now())
    );
    setHoursDraft(String(computedHours));
    onOpenFinishPopover?.();
    setFinishOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const parsed = Number(hoursDraft);
    const safeHours =
      Number.isFinite(parsed) && parsed >= 0
        ? Math.min(200, Math.round(parsed * 10) / 10)
        : computeSessionLogHours(elapsedMs);
    setSaving(true);
    try {
      await onFinishSession({
        hours: safeHours,
        note: noteDraft.trim(),
      });
      setFinishOpen(false);
      setNoteDraft('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="region"
      aria-label={labels.region}
      data-testid="live-session-capsule"
      className={cn(
        'fixed left-1/2 -translate-x-1/2 px-3 w-full max-w-[440px] pointer-events-none',
        finishOpen ? 'z-[125]' : 'z-[75]',
        hasBottomOffset
          ? 'bottom-[calc(88px+env(safe-area-inset-bottom,0px))] md:bottom-5'
          : 'bottom-5'
      )}
    >
      <div className="flex flex-col items-center gap-2.5">
        {/* Inline Finish & Log Liquid Glass Popover */}
        <AnimatePresence>
          {finishOpen && (
            <motion.form
              onSubmit={(e) => void handleSave(e)}
              data-testid="live-session-finish-popover"
              initial={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, y: 10, scale: 0.96 }
              }
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, y: 8, scale: 0.97 }
              }
              transition={
                prefersReducedMotion
                  ? { duration: 0.12 }
                  : { duration: 0.2, ease: APPLE_EASE }
              }
              className="pointer-events-auto replay-glass-popover w-full max-w-[380px] rounded-[20px] border border-[var(--border-strong)] p-4 shadow-[0_22px_56px_rgba(0,0,0,0.28)] dark:shadow-[0_24px_64px_rgba(0,0,0,0.68)] space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[13.5px] font-semibold text-[var(--text-primary)] truncate">
                    {labels.finishTitle}
                  </p>
                  <p className="text-[12px] text-[var(--text-secondary)] truncate tabular-nums">
                    {session.gameTitle} · {formattedClock}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setFinishOpen(false)}
                  aria-label={labels.cancel}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={2} />
                </button>
              </div>

              <div className="flex items-center gap-2">
                <label className="sr-only" htmlFor="live-session-hours-input">
                  {labels.hoursLabel}
                </label>
                <div className="flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 h-9 shrink-0">
                  <input
                    id="live-session-hours-input"
                    data-testid="live-session-hours-input"
                    type="number"
                    min="0"
                    max="200"
                    step="0.1"
                    value={hoursDraft}
                    onChange={(e) => setHoursDraft(e.target.value)}
                    className="w-14 rounded-md bg-transparent text-[13px] font-semibold text-[var(--text-primary)] tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/45"
                  />
                  <span className="text-[11.5px] text-[var(--text-tertiary)]">
                    h
                  </span>
                </div>

                <label className="sr-only" htmlFor="live-session-note-input">
                  {labels.notePlaceholder}
                </label>
                <input
                  id="live-session-note-input"
                  data-testid="live-session-note-input"
                  type="text"
                  maxLength={180}
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  placeholder={labels.notePlaceholder}
                  className="h-9 min-w-0 flex-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/45"
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <button
                  type="button"
                  data-testid="live-session-discard-button"
                  onClick={() => {
                    setFinishOpen(false);
                    onDiscardSession();
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium text-[var(--danger)] hover:bg-[var(--danger-soft)] transition-colors cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.9} />
                  <span>{labels.discard}</span>
                </button>

                <button
                  type="submit"
                  disabled={saving}
                  data-testid="live-session-save-button"
                  className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-[12.5px] font-medium text-white shadow-[0_6px_18px_rgba(0,122,255,0.32)] hover:opacity-92 disabled:opacity-50 transition-opacity cursor-pointer"
                >
                  <Check className="h-3.5 w-3.5" strokeWidth={2.4} />
                  <span>{labels.save}</span>
                </button>
              </div>
            </motion.form>
          )}
        </AnimatePresence>

        {/* Floating Liquid Glass Live Activity Capsule */}
        <motion.div
          layout={!prefersReducedMotion}
          initial={
            prefersReducedMotion
              ? { opacity: 0 }
              : { opacity: 0, y: 18, scale: 0.94 }
          }
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={
            prefersReducedMotion
              ? { opacity: 0 }
              : { opacity: 0, y: 14, scale: 0.95 }
          }
          transition={
            prefersReducedMotion ? { duration: 0.14 } : APPLE_SPRING_SNAPPY
          }
          className="pointer-events-auto replay-glass-toolbar inline-flex max-w-full items-center gap-2.5 rounded-full border border-[var(--border-strong)] ring-1 ring-inset ring-white/45 dark:ring-white/10 py-1.5 pl-2 pr-2 shadow-[0_14px_38px_rgba(0,0,0,0.22)] dark:shadow-[0_18px_48px_rgba(0,0,0,0.62)]"
        >
          {/* Clickable Game Mini Cover + Title */}
          <button
            type="button"
            onClick={() => onOpenGame(session.gameId)}
            className="flex min-w-0 items-center gap-2.5 rounded-full pr-1 text-left transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer"
          >
            {session.coverUrl && !session.coverUrl.startsWith('sleeve:') ? (
              <img
                src={session.coverUrl}
                alt=""
                referrerPolicy="no-referrer"
                className="h-8 w-6 shrink-0 rounded-[6px] object-cover ring-1 ring-inset ring-[var(--cover-ring)]"
              />
            ) : (
              <span className="flex h-8 w-6 shrink-0 items-center justify-center rounded-[6px] bg-[var(--bg-subtle)] text-[10px] font-semibold text-[var(--text-secondary)]">
                {session.gameTitle.slice(0, 1).toUpperCase()}
              </span>
            )}
            <div className="min-w-0 max-w-[140px] sm:max-w-[180px]">
              <p className="truncate text-[12.5px] font-semibold leading-tight text-[var(--text-primary)]">
                {session.gameTitle}
              </p>
              <p className="flex items-center gap-1.5 text-[11px] font-medium leading-tight text-[var(--text-secondary)] tabular-nums">
                {running ? (
                  <>
                    <span
                      aria-hidden="true"
                      className={cn(
                        'h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]',
                        !prefersReducedMotion && 'animate-pulse'
                      )}
                    />
                    <span
                      data-testid="live-session-clock"
                      className="text-[var(--accent)]"
                    >
                      {formattedClock}
                    </span>
                  </>
                ) : (
                  <span data-testid="live-session-clock">
                    {formattedClock} · {labels.paused}
                  </span>
                )}
              </p>
            </div>
          </button>

          <span
            aria-hidden="true"
            className="h-5 w-px shrink-0 bg-[var(--border-hairline)]"
          />

          {/* Pause / Resume Button */}
          <button
            type="button"
            data-testid="live-session-pause-button"
            onClick={onTogglePause}
            aria-label={running ? labels.pause : labels.resume}
            title={running ? labels.pause : labels.resume}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] active:scale-95 transition-[background-color,transform] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer"
          >
            {running ? (
              <Pause className="h-3.5 w-3.5 fill-current" strokeWidth={1.8} />
            ) : (
              <Play
                className="h-3.5 w-3.5 translate-x-[0.5px] fill-current text-[var(--accent)]"
                strokeWidth={1.8}
              />
            )}
          </button>

          {/* Finish & Log Button */}
          <button
            type="button"
            data-testid="live-session-finish-button"
            onClick={() =>
              finishOpen ? setFinishOpen(false) : handleOpenFinish()
            }
            aria-label={labels.finish}
            aria-expanded={finishOpen}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent)] px-3 text-[12px] font-medium text-white hover:opacity-92 active:scale-95 transition-[opacity,transform] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-1 cursor-pointer whitespace-nowrap"
          >
            <Square className="h-2.5 w-2.5 fill-current" strokeWidth={2} />
            <span>{labels.finish}</span>
          </button>
        </motion.div>
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Check,
  Cloud,
  ExternalLink,
  Film,
  Gift,
  Lock,
  Play,
  X,
} from 'lucide-react';
import { ReplayLogo } from '@/src/components/ReplayLogo';
import { GameCover } from '@/src/components/GameCover';
import { useI18n } from '@/src/hooks/useI18n';
import {
  FOCUSABLE_CONTROL_SELECTOR,
  resolveFocusTrapNavigation,
  restoreFocusTargetSafely,
} from '@/src/lib/a11y-focus';
import {
  buildDriveShareUrl,
  type AnimeGift,
} from '@/src/lib/community';
import { APPLE_EASE, APPLE_SPRING_SNAPPY } from '@/src/lib/motion';

interface AppleGiftRevealModalProps {
  open: boolean;
  gift: AnimeGift | null;
  onClose: () => void;
  onMarkOpened?: (gift: AnimeGift) => void | Promise<void>;
  onAcceptGift: (gift: AnimeGift) => void | Promise<void>;
  onDeclineGift?: (gift: AnimeGift) => void | Promise<void>;
  onWatchNow?: (gift: AnimeGift) => void;
}

/**
 * Apple-style Gift Reveal Ceremony for scoped single-anime Google Drive gifts.
 * Follows macOS Tahoe Liquid Glass guardrails: monochrome obsidian/silver/white
 * materials with Apple Blue reserved strictly for the primary action & focus ring.
 */
export function AppleGiftRevealModal({
  open,
  gift,
  onClose,
  onMarkOpened,
  onAcceptGift,
  onDeclineGift,
  onWatchNow,
}: AppleGiftRevealModalProps) {
  const { locale } = useI18n();
  const isPt = locale === 'pt-BR';
  const isJa = locale === 'ja';
  const prefersReducedMotion = Boolean(useReducedMotion());

  const [stage, setStage] = useState<'sealed' | 'unwrapping' | 'revealed'>('sealed');
  const [accepting, setAccepting] = useState(false);
  const [acceptedNow, setAcceptedNow] = useState(false);

  const dialogSurfaceRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const unwrapTimerRef = useRef<number | null>(null);

  const giftId = gift?.id ?? null;
  const giftStatus = gift?.status ?? null;

  useEffect(() => {
    if (!open || !giftId) return;
    if (unwrapTimerRef.current !== null) {
      window.clearTimeout(unwrapTimerRef.current);
      unwrapTimerRef.current = null;
    }
    setAccepting(false);
    const alreadyAccepted = giftStatus === 'accepted';
    setAcceptedNow(alreadyAccepted);
    setStage(alreadyAccepted ? 'revealed' : 'sealed');
    // Intentionally scoped to open + giftId so status updates ('pending' -> 'opened')
    // never cancel the in-flight unwrap animation or snap the modal back to sealed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, giftId]);

  useEffect(() => {
    if (giftStatus === 'accepted') {
      setAcceptedNow(true);
    }
  }, [giftStatus]);

  useEffect(() => {
    return () => {
      if (unwrapTimerRef.current !== null) {
        window.clearTimeout(unwrapTimerRef.current);
        unwrapTimerRef.current = null;
      }
    };
  }, []);

  // Capture trigger focus on open and restore safely on close
  useEffect(() => {
    if (!open) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      const target = previousFocusRef.current;
      previousFocusRef.current = null;
      window.requestAnimationFrame(() => {
        restoreFocusTargetSafely(target);
      });
    };
  }, [open]);

  // Focus sealed CTA on initial open (revealed CTA focuses via mount ref after AnimatePresence exit)
  useEffect(() => {
    if (!open || !giftId || stage !== 'sealed') return;
    const rafId = window.requestAnimationFrame(() => {
      const container = dialogSurfaceRef.current;
      if (!container) return;
      const preferred = container.querySelector<HTMLElement>(
        '[data-testid="gift-reveal-open-button"]'
      );
      const fallback = container.querySelector<HTMLElement>(FOCUSABLE_CONTROL_SELECTOR);
      (preferred ?? fallback)?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [open, giftId, stage]);

  // Keyboard modal focus trap (Tab / Shift+Tab) + Escape dismiss
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === 'Tab') {
        const container = dialogSurfaceRef.current;
        if (!container) return;
        const focusables = Array.from(
          container.querySelectorAll<HTMLElement>(FOCUSABLE_CONTROL_SELECTOR)
        ).filter((el) => el.offsetParent !== null || el.getClientRects().length > 0);
        if (focusables.length === 0) {
          event.preventDefault();
          return;
        }
        const active =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const next = resolveFocusTrapNavigation(focusables, active, event.shiftKey);
        if (next) {
          event.preventDefault();
          next.focus({ preventScroll: true });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  if (!gift) return null;

  const handleUnwrap = () => {
    if (stage !== 'sealed') return;
    if (gift.status === 'pending' && onMarkOpened) {
      void onMarkOpened(gift);
    }
    if (prefersReducedMotion) {
      setStage('revealed');
      return;
    }
    setStage('unwrapping');
    if (unwrapTimerRef.current !== null) {
      window.clearTimeout(unwrapTimerRef.current);
    }
    unwrapTimerRef.current = window.setTimeout(() => {
      unwrapTimerRef.current = null;
      setStage('revealed');
    }, 340);
  };

  const handleAccept = async () => {
    if (accepting || acceptedNow) return;
    setAccepting(true);
    try {
      await onAcceptGift(gift);
      setAcceptedNow(true);
    } finally {
      setAccepting(false);
    }
  };

  const handleDecline = async () => {
    if (onDeclineGift) {
      await onDeclineGift(gift);
    }
    onClose();
  };

  const copy = isPt
    ? {
        eyebrow: 'Presente da Comunidade REPLAY',
        fromPrefix: 'De',
        sealedHeadline: 'Você recebeu um anime da biblioteca do Drive',
        sealedSub:
          'Toque para abrir o envelope e visualizar o anime compartilhado exclusivamente com você.',
        openCta: 'Abrir presente',
        closeAria: 'Fechar presente',
        scopedNote: 'Acesso exclusivo a esta pasta do Drive · o restante da biblioteca permanece privado',
        episodes: (n: number) => `${n} ${n === 1 ? 'episódio' : 'episódios'}`,
        acceptCta: 'Adicionar à minha biblioteca',
        acceptingCta: 'Vinculando pasta…',
        acceptedBadge: 'Adicionado à sua biblioteca',
        watchNow: 'Abrir no Player',
        openDriveFolder: 'Ver pasta no Drive',
        decline: 'Agora não',
        demoHint: 'Demonstração interativa da cerimônia de presente',
      }
    : isJa
      ? {
          eyebrow: 'REPLAY コミュニティギフト',
          fromPrefix: '贈り主',
          sealedHeadline: 'Drive ライブラリからアニメが届きました',
          sealedSub: 'タップして開封し、あなただけに共有された作品を確認しましょう。',
          openCta: 'ギフトを開ける',
          closeAria: '閉じる',
          scopedNote: 'この作品の Drive フォルダのみに限定共有されます',
          episodes: (n: number) => `全 ${n} 話`,
          acceptCta: 'ライブラリに追加する',
          acceptingCta: 'リンク中…',
          acceptedBadge: 'ライブラリに追加されました',
          watchNow: 'プレーヤーで開く',
          openDriveFolder: 'Drive フォルダを開く',
          decline: 'あとで',
          demoHint: 'ギフト開封アニメーションのプレビュー',
        }
      : {
          eyebrow: 'REPLAY Community Gift',
          fromPrefix: 'From',
          sealedHeadline: 'You received a Drive anime library gift',
          sealedSub:
            'Open the package to reveal the anime shared exclusively with you.',
          openCta: 'Open Gift',
          closeAria: 'Close gift',
          scopedNote: 'Scoped strictly to this anime folder · sender’s other Drive files stay private',
          episodes: (n: number) => `${n} ${n === 1 ? 'episode' : 'episodes'}`,
          acceptCta: 'Add to My Library',
          acceptingCta: 'Linking folder…',
          acceptedBadge: 'Added to your library',
          watchNow: 'Open in Player',
          openDriveFolder: 'Open in Drive',
          decline: 'Not now',
          demoHint: 'Interactive preview of the Gift Reveal Ceremony',
        };

  const liveAnnouncement =
    stage === 'revealed'
      ? acceptedNow
        ? isPt
          ? `${gift.animeTitle} foi adicionado à sua biblioteca.`
          : isJa
            ? `${gift.animeTitle} をライブラリに追加しました。`
            : `${gift.animeTitle} was added to your library.`
        : isPt
          ? `Presente aberto: ${gift.animeTitle}, enviado por ${gift.senderName}.`
          : isJa
            ? `ギフトを開封しました：${gift.senderName} からの ${gift.animeTitle}。`
            : `Gift revealed: ${gift.animeTitle}, from ${gift.senderName}.`
      : '';

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="gift-reveal-heading"
          data-testid="gift-reveal-modal"
          data-stage={stage}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: prefersReducedMotion ? 0.01 : 0.24, ease: APPLE_EASE }}
          onClick={onClose}
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/58 dark:bg-black/76 backdrop-blur-xl p-4 sm:p-6"
        >
          <span
            role="status"
            aria-live="polite"
            aria-atomic="true"
            data-testid="gift-reveal-live-status"
            className="sr-only"
          >
            {liveAnnouncement}
          </span>
          <motion.div
            ref={dialogSurfaceRef}
            onClick={(e) => e.stopPropagation()}
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.94, y: 18 }
            }
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.96, y: 12 }
            }
            transition={
              prefersReducedMotion
                ? { duration: 0.01 }
                : { type: 'spring', stiffness: 280, damping: 26, mass: 0.9 }
            }
            className="relative w-full max-w-[500px] overflow-hidden rounded-[28px] border border-white/18 bg-[var(--bg-canvas)]/94 dark:bg-[#17181c]/94 text-[var(--text-primary)] shadow-[0_36px_110px_rgba(0,0,0,0.52),inset_0_1px_0_rgba(255,255,255,0.16)]"
          >
            {/* Subtle monochrome top luminance bloom */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-44"
              style={{
                background:
                  stage === 'revealed'
                    ? 'radial-gradient(ellipse 80% 70% at 50% 0%, rgba(10, 132, 255, 0.14), transparent 72%)'
                    : 'radial-gradient(ellipse 75% 65% at 50% 0%, rgba(255, 255, 255, 0.12), transparent 70%)',
              }}
            />

            {/* Top bar */}
            <div className="relative z-10 flex items-center justify-between px-5 pt-4 pb-2">
              <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--text-secondary)]">
                <ReplayLogo size={18} />
                <span>{copy.eyebrow}</span>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label={copy.closeAria}
                data-testid="gift-reveal-close-button"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="relative z-10 px-6 pb-6 pt-2">
              <AnimatePresence mode="wait" initial={false}>
                {stage !== 'revealed' ? (
                  <motion.div
                    key="gift-sealed-stage"
                    initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
                    animate={
                      stage === 'unwrapping' && !prefersReducedMotion
                        ? { opacity: 0, scale: 1.06, y: -12 }
                        : { opacity: 1, scale: 1, y: 0 }
                    }
                    exit={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, scale: 1.05, y: -10 }
                    }
                    transition={{
                      duration: prefersReducedMotion ? 0.01 : 0.3,
                      ease: APPLE_EASE,
                    }}
                    className="flex flex-col items-center text-center py-3"
                  >
                    {/* Tactile Apple-style Precision Gift Box (Monochrome Titanium + Apple Blue Seal) */}
                    <motion.button
                      type="button"
                      onClick={handleUnwrap}
                      whileHover={prefersReducedMotion ? undefined : { scale: 1.025, y: -2 }}
                      whileTap={prefersReducedMotion ? undefined : { scale: 0.975 }}
                      transition={APPLE_SPRING_SNAPPY}
                      aria-label={copy.openCta}
                      className="group relative my-4 flex h-[196px] w-[196px] items-center justify-center rounded-[32px] border border-black/10 dark:border-white/16 bg-gradient-to-b from-white to-[#eceef2] dark:from-[#26282e] dark:to-[#1a1b20] shadow-[0_24px_56px_rgba(0,0,0,0.22),inset_0_1px_0_rgba(255,255,255,0.55)] dark:shadow-[0_24px_64px_rgba(0,0,0,0.58),inset_0_1px_0_rgba(255,255,255,0.14)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-4 focus-visible:ring-offset-[var(--bg-canvas)]"
                    >
                      {/* Precision satin cross-ribbons */}
                      <motion.span
                        aria-hidden="true"
                        animate={
                          stage === 'unwrapping' && !prefersReducedMotion
                            ? { scaleY: 0, opacity: 0 }
                            : { scaleY: 1, opacity: 1 }
                        }
                        transition={{ duration: 0.24, ease: APPLE_EASE }}
                        className="pointer-events-none absolute inset-y-0 left-1/2 w-[18px] -translate-x-1/2 bg-black/[0.06] dark:bg-white/[0.08] border-x border-black/[0.05] dark:border-white/[0.08]"
                      />
                      <motion.span
                        aria-hidden="true"
                        animate={
                          stage === 'unwrapping' && !prefersReducedMotion
                            ? { scaleX: 0, opacity: 0 }
                            : { scaleX: 1, opacity: 1 }
                        }
                        transition={{ duration: 0.24, ease: APPLE_EASE }}
                        className="pointer-events-none absolute inset-x-0 top-1/2 h-[18px] -translate-y-1/2 bg-black/[0.06] dark:bg-white/[0.08] border-y border-black/[0.05] dark:border-white/[0.08]"
                      />

                      {/* Central Apple Blue Tactile Medallion Seal */}
                      <motion.span
                        animate={
                          stage === 'unwrapping' && !prefersReducedMotion
                            ? { scale: 1.35, opacity: 0 }
                            : { scale: 1, opacity: 1 }
                        }
                        transition={APPLE_SPRING_SNAPPY}
                        className="relative z-10 flex h-16 w-16 items-center justify-center rounded-full bg-[#0070E0] text-white shadow-[0_10px_28px_rgba(0,112,224,0.42),inset_0_1px_0_rgba(255,255,255,0.35)] transition-transform duration-200 group-hover:scale-105"
                      >
                        <Gift className="h-7 w-7" strokeWidth={1.9} />
                      </motion.span>
                    </motion.button>

                    <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                      {copy.fromPrefix}{' '}
                      <span className="font-semibold text-[var(--text-primary)]">
                        {gift.senderName}
                      </span>{' '}
                      <span className="text-[var(--text-tertiary)]">
                        · @{gift.senderHandle}
                      </span>
                    </p>

                    <h2
                      id="gift-reveal-heading"
                      className="mt-1.5 apple-display text-[22px] font-semibold tracking-[-0.025em] text-[var(--text-primary)]"
                    >
                      {copy.sealedHeadline}
                    </h2>
                    <p className="mt-1.5 max-w-[380px] text-[13.5px] leading-[1.5] text-[var(--text-secondary)]">
                      {copy.sealedSub}
                    </p>

                    <div className="mt-6 flex items-center justify-center gap-2.5">
                      <button
                        type="button"
                        onClick={handleUnwrap}
                        data-testid="gift-reveal-open-button"
                        className="replay-primary-pill inline-flex h-10 items-center gap-2 rounded-full px-6 text-[13.5px] font-semibold cursor-pointer"
                      >
                        <Gift className="h-4 w-4" strokeWidth={2} />
                        <span>{copy.openCta}</span>
                      </button>
                    </div>

                    {gift.isDemo && (
                      <p className="mt-4 text-[11.5px] text-[var(--text-tertiary)]">
                        {copy.demoHint}
                      </p>
                    )}
                  </motion.div>
                ) : (
                  <motion.div
                    key="gift-revealed-stage"
                    data-testid="gift-reveal-unwrapped"
                    onAnimationStart={() => {
                      window.requestAnimationFrame(() => {
                        const container = dialogSurfaceRef.current;
                        if (!container) return;
                        const target = container.querySelector<HTMLElement>(
                          acceptedNow
                            ? '[data-testid="gift-reveal-watch-button"], [data-testid="gift-reveal-close-button"]'
                            : '[data-testid="gift-reveal-accept-button"]'
                        );
                        target?.focus({ preventScroll: true });
                      });
                    }}
                    initial={
                      prefersReducedMotion
                        ? { opacity: 0 }
                        : { opacity: 0, y: 18, scale: 0.96 }
                    }
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={
                      prefersReducedMotion
                        ? { duration: 0.01 }
                        : { type: 'spring', stiffness: 260, damping: 24, mass: 0.85 }
                    }
                    className="space-y-5 pt-1"
                  >
                    {/* Crisp Unwrapped Anime Card (Clear cover surface — no glass blur over artwork) */}
                    <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4 rounded-[20px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 p-4">
                      <motion.div
                        initial={
                          prefersReducedMotion
                            ? false
                            : { opacity: 0, y: 16, scale: 0.92 }
                        }
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        transition={
                          prefersReducedMotion
                            ? { duration: 0.01 }
                            : { delay: 0.06, type: 'spring', stiffness: 250, damping: 24 }
                        }
                        className="w-[104px] shrink-0 overflow-hidden rounded-[12px] shadow-[0_12px_30px_rgba(0,0,0,0.28)]"
                      >
                        <GameCover
                          title={gift.animeTitle}
                          developer={`@${gift.senderHandle}`}
                          releaseYear={new Date().getFullYear()}
                          coverUrl={gift.animeCoverUrl || null}
                          compact
                        />
                      </motion.div>

                      <div className="min-w-0 flex-1 text-center sm:text-left">
                        <p className="text-[12px] font-medium text-[var(--text-secondary)]">
                          {copy.fromPrefix} {gift.senderName} · @{gift.senderHandle}
                        </p>
                        <h2
                          id="gift-reveal-heading"
                          className="mt-1 apple-display text-[20px] font-semibold leading-tight tracking-[-0.02em] text-[var(--text-primary)]"
                        >
                          {gift.animeTitle}
                        </h2>

                        <div className="mt-2 flex flex-wrap items-center justify-center sm:justify-start gap-x-3 gap-y-1 text-[12px] text-[var(--text-secondary)]">
                          <span className="inline-flex items-center gap-1">
                            <Cloud className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                            <span className="truncate max-w-[210px]">
                              {gift.driveFolderName}
                            </span>
                          </span>
                          {gift.episodeCount > 0 && (
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Film className="h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)]" />
                              {copy.episodes(gift.episodeCount)}
                            </span>
                          )}
                        </div>

                        {gift.personalNote && (
                          <blockquote className="mt-3 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/80 px-3 py-2.5 text-[12.5px] leading-[1.5] text-[var(--text-primary)] text-left">
                            “{gift.personalNote}”
                          </blockquote>
                        )}
                      </div>
                    </div>

                    {/* Scoped Access Guarantee */}
                    <div className="flex items-start gap-2 rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/35 px-3.5 py-2.5 text-[12px] text-[var(--text-secondary)]">
                      <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                      <span>{copy.scopedNote}</span>
                    </div>

                    {/* Action Row */}
                    <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                      {!acceptedNow ? (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleDecline()}
                            className="inline-flex h-10 items-center justify-center rounded-full px-4 text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                          >
                            {copy.decline}
                          </button>

                          <button
                            type="button"
                            disabled={accepting}
                            onClick={() => void handleAccept()}
                            data-testid="gift-reveal-accept-button"
                            className="replay-primary-pill inline-flex h-10 items-center gap-2 rounded-full px-5 text-[13.5px] font-semibold cursor-pointer disabled:opacity-60"
                          >
                            <Check className="h-4 w-4" strokeWidth={2.4} />
                            <span>
                              {accepting ? copy.acceptingCta : copy.acceptCta}
                            </span>
                          </button>
                        </>
                      ) : (
                        <>
                          <div
                            data-testid="gift-reveal-accepted-badge"
                            className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--accent)]"
                          >
                            <Check className="h-4 w-4" strokeWidth={2.6} />
                            <span>{copy.acceptedBadge}</span>
                          </div>

                          <div className="flex items-center gap-2">
                            {!gift.isDemo && (
                              <a
                                href={buildDriveShareUrl(
                                  gift.driveFolderId,
                                  gift.driveKind
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3.5 text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                                <span>{copy.openDriveFolder}</span>
                              </a>
                            )}
                            {onWatchNow && (
                              <button
                                type="button"
                                onClick={() => {
                                  onWatchNow(gift);
                                  onClose();
                                }}
                                data-testid="gift-reveal-watch-button"
                                className="replay-primary-pill inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-[12.5px] font-semibold cursor-pointer"
                              >
                                <Play className="h-3.5 w-3.5 fill-current" />
                                <span>{copy.watchNow}</span>
                              </button>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

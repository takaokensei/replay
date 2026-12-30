import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Keyboard, X } from 'lucide-react';
import { useI18n } from '@/src/hooks/useI18n';
import { trapFocusKeydown } from '@/src/lib/focus-trap';
import { APPLE_EASE } from '@/src/lib/motion';

interface CinemaShortcutsSheetProps {
  open: boolean;
  onClose: () => void;
  seekIntervalSeconds: number;
  prefersReducedMotion: boolean;
}

export function CinemaShortcutsSheet({
  open,
  onClose,
  seekIntervalSeconds,
  prefersReducedMotion,
}: CinemaShortcutsSheetProps) {
  const { locale, t } = useI18n();
  const isPt = locale === 'pt-BR';
  const isJa = locale === 'ja';
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(() => {
      closeButtonRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  const groups: Array<{
    title: string;
    rows: Array<{ keys: string[]; label: string }>;
  }> = [
    {
      title: isPt ? 'Reprodução' : isJa ? '再生コントロール' : 'Playback',
      rows: [
        { keys: ['Space', 'K'], label: `${t.cinemaPlayer.play} / ${t.cinemaPlayer.pause}` },
        { keys: ['←', '→'], label: `±${seekIntervalSeconds}s` },
        {
          keys: ['Shift', '←/→'],
          label: isPt
            ? 'Capítulo anterior / próximo'
            : isJa
              ? '前/次のチャプター'
              : 'Previous / next chapter',
        },
        { keys: ['0–9'], label: isPt ? 'Ir para 0%–90%' : isJa ? '0%〜90%へ移動' : 'Jump to 0%–90%' },
        { keys: ['[', ']'], label: t.cinemaPlayer.playbackSpeed },
        { keys: [',', '.'], label: isPt ? 'Avançar / voltar 1 frame' : isJa ? '1フレーム移動' : 'Frame step (paused)' },
        {
          keys: ['S'],
          label: isPt
            ? 'Pular abertura / encerramento'
            : isJa
              ? 'OP / ED をスキップ'
              : 'Skip Opening / Ending',
        },
        { keys: ['B', 'N'], label: isPt ? 'Episódio anterior / próximo' : isJa ? '前/次のエピソード' : 'Previous / next episode' },
      ],
    },
    {
      title: isPt ? 'Tela e OSD' : isJa ? '画面・OSD' : 'Display & OSD',
      rows: [
        { keys: ['↑', '↓'], label: t.cinemaPlayer.volumeAria },
        { keys: ['M'], label: `${t.cinemaPlayer.mute} / ${t.cinemaPlayer.unmute}` },
        { keys: ['C'], label: t.cinemaPlayer.subtitles },
        {
          keys: ['T'],
          label: isPt
            ? 'Tradução simultânea'
            : isJa
              ? '同時字幕翻訳'
              : 'Live subtitle translation',
        },
        { keys: ['G'], label: isPt ? 'Capítulos' : isJa ? 'チャプター' : 'Chapters' },
        {
          keys: ['Shift', 'B'],
          label: isPt ? 'Marcar cena atual' : isJa ? '現在のシーンを保存' : 'Bookmark current scene',
        },
        { keys: ['H'], label: isPt ? 'Ocultar / exibir OSD' : isJa ? 'OSD を表示/非表示' : 'Show / hide OSD' },
        { keys: ['Z'], label: `${t.cinemaPlayer.fitOriginal} / ${t.cinemaPlayer.fitFill}` },
        { keys: ['E'], label: t.cinemaPlayer.episodesButton },
        { keys: ['P'], label: t.cinemaPlayer.pictureInPicture },
        { keys: ['F'], label: t.cinemaPlayer.enterFullscreen },
      ],
    },
  ];

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          data-cinema-control="true"
          data-testid="cinema-shortcuts-sheet"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={prefersReducedMotion ? { duration: 0.01 } : { duration: 0.16 }}
          onClick={onClose}
          className="absolute inset-0 z-40 flex items-center justify-center bg-black/55 p-4"
        >
          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={t.cinemaPlayer.shortcutsTitle}
            onKeyDown={(e) => {
              if (e.key === 'Tab') {
                e.stopPropagation();
                trapFocusKeydown(dialogRef.current, e);
              }
            }}
            initial={
              prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 8 }
            }
            animate={
              prefersReducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }
            }
            exit={
              prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 8 }
            }
            transition={
              prefersReducedMotion
                ? { duration: 0.01 }
                : { duration: 0.18, ease: APPLE_EASE }
            }
            onClick={(e) => e.stopPropagation()}
            className="replay-cinema-popover replay-popover-scroll overscroll-contain w-full max-w-[600px] max-h-[84dvh] overflow-y-auto rounded-[20px] p-5 text-white"
          >
            <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3.5">
              <div className="flex items-center gap-2.5">
                <Keyboard className="h-4.5 w-4.5 text-[#409CFF]" strokeWidth={2} />
                <h3 className="text-[15.5px] font-semibold tracking-[-0.015em]">
                  {t.cinemaPlayer.shortcutsTitle}
                </h3>
              </div>
              <button
                ref={closeButtonRef}
                type="button"
                onClick={onClose}
                aria-label={t.updater.close}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-white/75 hover:bg-white/12 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-6">
              {groups.map((group) => (
                <section key={group.title} className="space-y-2">
                  <h4 className="px-2 text-[11px] font-semibold text-white/68">
                    {group.title}
                  </h4>
                  <div className="space-y-1">
                    {group.rows.map((row) => (
                      <div
                        key={row.label}
                        className="flex items-center justify-between gap-3 rounded-lg px-2 py-1 text-[12.5px]"
                      >
                        <span className="text-white/88 truncate">{row.label}</span>
                        <span className="flex items-center gap-1 shrink-0">
                          {row.keys.map((key) => (
                            <kbd
                              key={key}
                              className="inline-flex min-w-[24px] items-center justify-center rounded-md border border-white/18 bg-white/10 px-1.5 py-0.5 text-[11px] font-semibold text-white/95 tabular-nums shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]"
                            >
                              {key}
                            </kbd>
                          ))}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>

            <p className="mt-4 border-t border-white/10 pt-3 text-center text-[12px] text-white/68">
              {t.cinemaPlayer.shortcutsHintHoldSpeed}
            </p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

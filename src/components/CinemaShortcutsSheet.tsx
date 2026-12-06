import { AnimatePresence, motion } from 'motion/react';
import { Keyboard, X } from 'lucide-react';
import { useI18n } from '@/src/hooks/useI18n';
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
  const { t } = useI18n();

  const shortcuts: Array<{ keys: string[]; label: string }> = [
    { keys: ['Space', 'K'], label: `${t.cinemaPlayer.play} / ${t.cinemaPlayer.pause}` },
    { keys: ['←', '→'], label: `±${seekIntervalSeconds}s` },
    { keys: ['↑', '↓'], label: t.cinemaPlayer.volumeAria },
    { keys: ['M'], label: `${t.cinemaPlayer.mute} / ${t.cinemaPlayer.unmute}` },
    { keys: ['C'], label: t.cinemaPlayer.subtitles },
    { keys: ['S'], label: `${t.cinemaPlayer.skipIntro} (+85s)` },
    { keys: ['Z'], label: `${t.cinemaPlayer.fitOriginal} / ${t.cinemaPlayer.fitFill}` },
    { keys: ['E'], label: t.cinemaPlayer.episodesButton },
    { keys: ['N'], label: t.cinemaPlayer.nextEpisode },
    { keys: ['F'], label: t.cinemaPlayer.enterFullscreen },
    { keys: ['?'], label: t.cinemaPlayer.shortcutsTitle },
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
            role="dialog"
            aria-label={t.cinemaPlayer.shortcutsTitle}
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
            className="replay-cinema-popover w-full max-w-[420px] rounded-2xl p-5 text-white"
          >
            <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3.5">
              <div className="flex items-center gap-2.5">
                <Keyboard className="h-4.5 w-4.5 text-white/75" strokeWidth={1.9} />
                <h3 className="text-[15.5px] font-semibold tracking-[-0.01em]">
                  {t.cinemaPlayer.shortcutsTitle}
                </h3>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label={t.updater.close}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-white/70 hover:bg-white/12 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-1.5">
              {shortcuts.map((row) => (
                <div
                  key={row.label}
                  className="flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-[13px]"
                >
                  <span className="text-white/82">{row.label}</span>
                  <span className="flex items-center gap-1 shrink-0">
                    {row.keys.map((key) => (
                      <kbd
                        key={key}
                        className="inline-flex min-w-[26px] items-center justify-center rounded-md border border-white/18 bg-white/10 px-1.5 py-0.5 text-[11.5px] font-semibold text-white/95 tabular-nums shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]"
                      >
                        {key}
                      </kbd>
                    ))}
                  </span>
                </div>
              ))}
            </div>

            <p className="mt-3.5 border-t border-white/10 pt-3 text-center text-[12px] text-white/55">
              {t.cinemaPlayer.shortcutsHintHoldSpeed}
            </p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

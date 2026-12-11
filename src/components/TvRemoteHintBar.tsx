import { Gamepad2, Tv, X } from 'lucide-react';
import { useI18n } from '@/src/hooks/useI18n';

interface TvRemoteHintBarProps {
  visible: boolean;
  gamepadConnected: boolean;
  canExitManualMode: boolean;
  onExitManualMode?: () => void;
}

/**
 * Unobtrusive Apple TV / Android TV Leanback remote legend pill.
 * Shown ONLY while 10-foot TV / D-Pad mode is active; buttons use tabIndex={-1}
 * so the legend never interrupts spatial D-pad traversal.
 */
export function TvRemoteHintBar({
  visible,
  gamepadConnected,
  canExitManualMode,
  onExitManualMode,
}: TvRemoteHintBarProps) {
  const { locale } = useI18n();
  if (!visible) return null;

  const isPt = locale === 'pt-BR';
  const isJa = locale === 'ja';

  const labels = isJa
    ? {
        mode: gamepadConnected ? 'コントローラー' : 'TV モード',
        move: '移動',
        select: '決定',
        back: '戻る',
        switchTab: '切替',
        exit: 'TV モード終了',
      }
    : isPt
      ? {
          mode: gamepadConnected ? 'Controle' : 'Modo TV',
          move: 'Navegar',
          select: 'Abrir',
          back: 'Voltar',
          switchTab: 'Jogos / Animes',
          exit: 'Sair do modo TV',
        }
      : {
          mode: gamepadConnected ? 'Gamepad' : 'TV Mode',
          move: 'Navigate',
          select: 'Select',
          back: 'Back',
          switchTab: 'Games / Anime',
          exit: 'Exit TV Mode',
        };

  return (
    <aside
      aria-label={labels.mode}
      data-testid="tv-remote-hint-bar"
      className="pointer-events-none fixed bottom-5 right-6 z-40 hidden md:flex items-center"
    >
      <div className="replay-glass-pill pointer-events-auto inline-flex items-center gap-3.5 rounded-full px-4 py-2 text-[12px] text-[var(--text-secondary)]">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
          {gamepadConnected ? (
            <Gamepad2 className="h-3.5 w-3.5 text-[var(--accent)]" strokeWidth={2} />
          ) : (
            <Tv className="h-3.5 w-3.5 text-[var(--accent)]" strokeWidth={2} />
          )}
          <span>{labels.mode}</span>
        </span>

        <span className="h-3.5 w-px bg-[var(--border-hairline)]" aria-hidden="true" />

        <span className="inline-flex items-center gap-1.5">
          <kbd className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--text-primary)] border border-[var(--border-hairline)]">
            ↑↓←→
          </kbd>
          <span>{labels.move}</span>
        </span>

        <span className="inline-flex items-center gap-1.5">
          <kbd className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--text-primary)] border border-[var(--border-hairline)]">
            {gamepadConnected ? 'A' : 'OK'}
          </kbd>
          <span>{labels.select}</span>
        </span>

        <span className="inline-flex items-center gap-1.5">
          <kbd className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--text-primary)] border border-[var(--border-hairline)]">
            {gamepadConnected ? 'B' : 'Esc'}
          </kbd>
          <span>{labels.back}</span>
        </span>

        {gamepadConnected && (
          <span className="inline-flex items-center gap-1.5">
            <kbd className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--text-primary)] border border-[var(--border-hairline)]">
              LB/RB
            </kbd>
            <span>{labels.switchTab}</span>
          </span>
        )}

        {canExitManualMode && onExitManualMode && (
          <>
            <span className="h-3.5 w-px bg-[var(--border-hairline)]" aria-hidden="true" />
            <button
              type="button"
              tabIndex={-1}
              onClick={onExitManualMode}
              title={labels.exit}
              aria-label={labels.exit}
              className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              <X className="h-3 w-3" strokeWidth={2.2} />
            </button>
          </>
        )}
      </div>
    </aside>
  );
}

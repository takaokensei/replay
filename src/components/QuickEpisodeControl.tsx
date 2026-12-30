import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import {
  Check,
  CheckCheck,
  ChevronDown,
  Minus,
  Play,
  Plus,
} from 'lucide-react';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/src/components/ui/popover';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/src/components/ui/tooltip';
import {
  formatRemainingDuration,
  getEpisodeProgressMeta,
} from '@/src/lib/episode-progress';
import type { GameItem } from '@/src/lib/games-logic';
import { useI18n } from '@/src/hooks/useI18n';
import { cn } from '@/src/lib/utils';

interface QuickEpisodeControlProps {
  anime: GameItem;
  variant: 'overlay' | 'inline';
  testIdPrefix: 'card' | 'continue' | 'list';
  className?: string;
  align?: 'start' | 'center' | 'end';
  side?: 'top' | 'bottom' | 'left' | 'right';
  driveLinked?: boolean;
  onSetEpisodeProgress: (anime: GameItem, targetEpisodes: number) => void;
  onWatchDrive?: (anime: GameItem) => void;
}

const RING_RADIUS = 8;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function QuickEpisodeControl({
  anime,
  variant,
  testIdPrefix,
  className,
  align = 'end',
  side = 'bottom',
  driveLinked = false,
  onSetEpisodeProgress,
  onWatchDrive,
}: QuickEpisodeControlProps) {
  const { locale } = useI18n();
  const isPt = locale === 'pt-BR';
  const isJa = locale === 'ja';

  const meta = useMemo(() => getEpisodeProgressMeta(anime), [anime]);

  const [open, setOpen] = useState(false);
  const [justMarked, setJustMarked] = useState(false);
  const [draftValue, setDraftValue] = useState<number>(meta.watched);
  const [inputText, setInputText] = useState<string>(String(meta.watched));
  const [isScrubbing, setIsScrubbing] = useState(false);

  const confirmTimerRef = useRef<number | null>(null);
  const openedByKeyboard = useRef(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const pendingInputTextRef = useRef<string>(String(meta.watched));

  useEffect(() => {
    if (!isScrubbing) {
      setDraftValue(meta.watched);
      const nextText = String(meta.watched);
      setInputText(nextText);
      pendingInputTextRef.current = nextText;
    }
  }, [meta.watched, isScrubbing]);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current !== null) {
        window.clearTimeout(confirmTimerRef.current);
      }
    };
  }, []);

  const triggerConfirmationPulse = useCallback(() => {
    if (confirmTimerRef.current !== null) {
      window.clearTimeout(confirmTimerRef.current);
    }
    setJustMarked(true);
    confirmTimerRef.current = window.setTimeout(() => {
      confirmTimerRef.current = null;
      setJustMarked(false);
    }, 820);
  }, []);

  const commitTarget = useCallback(
    (target: number, withPulse = false) => {
      const upper = meta.total ?? 99999;
      const clamped = Math.max(0, Math.min(upper, Math.round(target)));
      setDraftValue(clamped);
      const text = String(clamped);
      setInputText(text);
      pendingInputTextRef.current = text;
      if (clamped !== meta.watched) {
        onSetEpisodeProgress(anime, clamped);
        if (withPulse) {
          triggerConfirmationPulse();
        }
      }
    },
    [anime, meta.total, meta.watched, onSetEpisodeProgress, triggerConfirmationPulse]
  );

  const commitPendingInput = useCallback(() => {
    const raw = pendingInputTextRef.current.trim();
    if (!raw) {
      const reset = String(meta.watched);
      setInputText(reset);
      pendingInputTextRef.current = reset;
      setDraftValue(meta.watched);
      return;
    }
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed) || Number.isNaN(parsed)) {
      const reset = String(meta.watched);
      setInputText(reset);
      pendingInputTextRef.current = reset;
      setDraftValue(meta.watched);
      return;
    }
    commitTarget(parsed, false);
  }, [commitTarget, meta.watched]);

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen) {
        // Apple HIG popovers.md: Always save work when automatically closing a nonmodal popover
        commitPendingInput();
        setIsScrubbing(false);
      }
      setOpen(nextOpen);
    },
    [commitPendingInput]
  );

  const handlePrimaryMarkClick = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (!meta.canIncrement) {
      openedByKeyboard.current = e.detail === 0;
      setOpen(true);
      return;
    }
    const step = e.shiftKey ? meta.shiftStep : 1;
    commitTarget(meta.watched + step, true);
  };

  const handleStep = (direction: -1 | 1, shiftKey: boolean) => {
    const step = shiftKey ? meta.shiftStep : 1;
    commitTarget(draftValue + direction * step, false);
  };

  const handleInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitPendingInput();
      setOpen(false);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      handleStep(1, e.shiftKey);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      handleStep(-1, e.shiftKey);
    }
  };

  const previewPercent =
    meta.total !== null && meta.total > 0
      ? Math.round((Math.min(draftValue, meta.total) / meta.total) * 100)
      : 0;
  const previewRemaining =
    meta.total !== null ? Math.max(0, meta.total - draftValue) : null;
  const previewRemainingDuration = formatRemainingDuration(
    previewRemaining !== null && previewRemaining > 0
      ? previewRemaining * 24
      : null,
    locale
  );

  const ringOffset =
    meta.total !== null
      ? RING_CIRCUMFERENCE * (1 - Math.max(0, Math.min(1, meta.ratio)))
      : RING_CIRCUMFERENCE * 0.28;

  const markWatchedTooltip = meta.canIncrement
    ? isJa
      ? `第${meta.nextEpisode}話を視聴済みにする`
      : isPt
        ? `Marcar Ep. ${meta.nextEpisode} como assistido`
        : `Mark Ep. ${meta.nextEpisode} watched`
    : isJa
      ? 'エピソード進捗を調整'
      : isPt
        ? 'Ajustar episódios'
        : 'Adjust episodes';

  const shiftHint =
    meta.canIncrement &&
    (meta.remaining === null || meta.remaining >= meta.shiftStep)
      ? isJa
        ? `Shift + クリックで +${meta.shiftStep}`
        : isPt
          ? `Shift + clique para +${meta.shiftStep}`
          : `Shift-click for +${meta.shiftStep}`
      : null;

  const adjustLabel = isJa
    ? `${anime.title}のエピソード進捗を調整`
    : isPt
      ? `Ajustar progresso de ${anime.title}`
      : `Adjust episode progress for ${anime.title}`;

  const markAriaLabel = meta.canIncrement
    ? isJa
      ? `${anime.title}の第${meta.nextEpisode}話を視聴済みにする`
      : isPt
        ? `Marcar episódio ${meta.nextEpisode} de ${anime.title} como assistido`
        : `Mark episode ${meta.nextEpisode} of ${anime.title} watched`
    : adjustLabel;

  const isOverlay = variant === 'overlay';
  const pinned = open || justMarked;

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <div
        data-pinned={pinned ? 'true' : undefined}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        className={cn(
          'inline-flex items-center rounded-full select-none',
          isOverlay
            ? 'replay-tv-secondary-action replay-card-hover-control replay-media-glass h-8 p-[2px] text-white'
            : 'h-7 bg-[var(--bg-subtle)] p-[2px] ring-1 ring-inset ring-[var(--border-hairline)] text-[var(--text-secondary)] transition-colors duration-150',
          className
        )}
      >
        {/* Primary 1-click "Mark Ep N Watched" circular determinate progress ring */}
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              data-testid={`${testIdPrefix}-quick-ep-${anime.id}`}
              onClick={handlePrimaryMarkClick}
              aria-label={markAriaLabel}
              className={cn(
                'relative inline-flex items-center justify-center rounded-full transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.92] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                isOverlay ? 'h-7 w-7' : 'h-6 w-6',
                justMarked
                  ? 'bg-[var(--accent)] text-white shadow-[0_1px_6px_rgba(0,122,255,0.45)]'
                  : isOverlay
                    ? 'text-white/95 hover:bg-white/16'
                    : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
              )}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                className={cn(
                  'pointer-events-none absolute inset-0 m-auto -rotate-90',
                  isOverlay ? 'h-[21px] w-[21px]' : 'h-[19px] w-[19px]'
                )}
              >
                <circle
                  cx="10"
                  cy="10"
                  r={RING_RADIUS}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.65"
                  className={
                    justMarked
                      ? 'opacity-30'
                      : isOverlay
                        ? 'opacity-25'
                        : 'opacity-18'
                  }
                />
                <circle
                  cx="10"
                  cy="10"
                  r={RING_RADIUS}
                  fill="none"
                  stroke={
                    justMarked
                      ? '#ffffff'
                      : isOverlay
                        ? '#ffffff'
                        : 'var(--accent)'
                  }
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeDasharray={
                    meta.total === null
                      ? '3 3.4'
                      : `${RING_CIRCUMFERENCE} ${RING_CIRCUMFERENCE}`
                  }
                  strokeDashoffset={meta.total === null ? 0 : ringOffset}
                  className="transition-[stroke-dashoffset,stroke] duration-250 ease-[cubic-bezier(0.23,1,0.32,1)]"
                />
              </svg>
              <Check
                aria-hidden="true"
                className={cn(
                  'relative z-10 transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]',
                  isOverlay ? 'h-[10.5px] w-[10.5px]' : 'h-[9.5px] w-[9.5px]',
                  justMarked && 'scale-110'
                )}
                strokeWidth={2.6}
              />
            </button>
          </TooltipTrigger>
          {!open && (
            <TooltipContent side="top">
              <p className="font-medium tabular-nums">{markWatchedTooltip}</p>
              {shiftHint && (
                <p className="mt-0.5 text-[10.5px] text-[var(--text-tertiary)] tabular-nums">
                  {shiftHint}
                </p>
              )}
            </TooltipContent>
          )}
        </Tooltip>

        {/* Hairline capsule divider */}
        <span
          aria-hidden="true"
          className={cn(
            'mx-[1px] w-px shrink-0',
            isOverlay ? 'h-3.5 bg-white/22' : 'h-3 bg-[var(--border-hairline)]'
          )}
        />

        {/* Secondary precision episode popover trigger */}
        <Tooltip>
          <TooltipTrigger asChild>
            <PopoverTrigger asChild>
              <button
                type="button"
                data-testid={`${testIdPrefix}-ep-popover-trigger-${anime.id}`}
                aria-label={adjustLabel}
                onClick={(event) => {
                  openedByKeyboard.current = event.detail === 0;
                }}
                aria-expanded={open}
                className={cn(
                  'inline-flex items-center justify-center rounded-full transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.92] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                  isOverlay
                    ? 'h-7 w-[26px] text-white/85 hover:bg-white/16 hover:text-white data-[state=open]:bg-white/20 data-[state=open]:text-white'
                    : 'h-6 w-[22px] text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] data-[state=open]:bg-[var(--bg-hover)] data-[state=open]:text-[var(--text-primary)]'
                )}
              >
                <ChevronDown
                  aria-hidden="true"
                  className={cn(
                    'transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]',
                    isOverlay ? 'h-3.5 w-3.5' : 'h-3 w-3',
                    open && 'rotate-180'
                  )}
                  strokeWidth={2.1}
                />
              </button>
            </PopoverTrigger>
          </TooltipTrigger>
          {!open && (
            <TooltipContent side="top">
              <span className="font-medium">
                {isJa
                  ? 'エピソード進捗を調整'
                  : isPt
                    ? 'Ajustar episódios'
                    : 'Adjust episodes'}
              </span>
            </TooltipContent>
          )}
        </Tooltip>
      </div>

      {/* Origin-aware macOS Tahoe Regular Liquid Glass Episode Progress Popover */}
      <PopoverContent
        align={align}
        side={side}
        data-testid="episode-progress-popover"
        aria-label={adjustLabel}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          if (openedByKeyboard.current) {
            inputRef.current?.focus({ preventScroll: true });
            inputRef.current?.select();
          }
        }}
      >
        {/* Header: Title + Determinate Tabular Readout */}
        <div className="space-y-0.5">
          <p className="truncate text-[13.5px] font-semibold leading-snug text-[var(--text-primary)]">
            {anime.title}
          </p>
          <p className="flex flex-wrap items-center gap-x-1.5 text-[12px] text-[var(--text-secondary)] tabular-nums">
            {meta.total !== null ? (
              <>
                <span className="font-medium text-[var(--text-primary)]">
                  {isJa
                    ? `${draftValue} / ${meta.total}話`
                    : isPt
                      ? `Ep. ${draftValue} de ${meta.total}`
                      : `Ep. ${draftValue} of ${meta.total}`}
                </span>
                <span aria-hidden="true" className="text-[var(--text-tertiary)]">
                  ·
                </span>
                {draftValue >= meta.total ? (
                  <span className="font-medium text-[var(--accent)]">
                    {isJa ? '視聴完了' : isPt ? 'Concluído' : 'Completed'}
                  </span>
                ) : (
                  <>
                    <span>{previewPercent}%</span>
                    {previewRemainingDuration && (
                      <>
                        <span
                          aria-hidden="true"
                          className="text-[var(--text-tertiary)]"
                        >
                          ·
                        </span>
                        <span className="text-[var(--text-tertiary)]">
                          {previewRemainingDuration}
                        </span>
                      </>
                    )}
                  </>
                )}
              </>
            ) : (
              <span>
                {isJa
                  ? `${draftValue}話 視聴済み`
                  : isPt
                    ? `${draftValue} ${draftValue === 1 ? 'episódio assistido' : 'episódios assistidos'}`
                    : `${draftValue} ${draftValue === 1 ? 'episode watched' : 'episodes watched'}`}
              </span>
            )}
          </p>
        </div>

        {/* Interactive Determinate Progress Track (when total episodes known) */}
        {meta.total !== null && meta.total > 0 && (
          <div className="mt-3.5">
            <div className="relative flex h-5 items-center">
              <div className="pointer-events-none relative h-[6px] w-full overflow-hidden rounded-full bg-[var(--bg-subtle)] ring-1 ring-inset ring-[var(--border-hairline)]">
                <div
                  className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-150 ease-out"
                  style={{
                    width:
                      draftValue <= 0
                        ? '0%'
                        : draftValue >= meta.total
                          ? '100%'
                          : `calc(${(draftValue / meta.total) * 100}% + ${(0.5 - draftValue / meta.total) * 15}px)`,
                  }}
                />
              </div>
              <input
                type="range"
                min={0}
                max={meta.total}
                step={1}
                value={draftValue}
                aria-label={
                  isJa
                    ? '視聴済みエピソード'
                    : isPt
                      ? 'Episódios assistidos'
                      : 'Episodes watched'
                }
                data-testid="episode-popover-slider"
                onPointerDown={() => setIsScrubbing(true)}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setDraftValue(val);
                  const text = String(val);
                  setInputText(text);
                  pendingInputTextRef.current = text;
                }}
                onPointerUp={(e) => {
                  setIsScrubbing(false);
                  commitTarget(Number(e.currentTarget.value), false);
                }}
                onKeyUp={(e) => {
                  if (
                    e.key === 'ArrowLeft' ||
                    e.key === 'ArrowRight' ||
                    e.key === 'ArrowUp' ||
                    e.key === 'ArrowDown' ||
                    e.key === 'PageUp' ||
                    e.key === 'PageDown' ||
                    e.key === 'Home' ||
                    e.key === 'End'
                  ) {
                    commitTarget(Number(e.currentTarget.value), false);
                  }
                }}
                className="replay-episode-slider absolute inset-0 h-full w-full focus-visible:outline-none"
              />
            </div>
          </div>
        )}

        {/* Paired Direct Numeric Field + Two-Segment macOS Stepper (Apple HIG steppers.md) */}
        <div className="mt-3 flex items-center gap-2">
          <label className="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-[9px] bg-[var(--bg-subtle)] px-2.5 ring-1 ring-inset ring-[var(--border-hairline)] focus-within:ring-[var(--accent)] transition-shadow">
            <span className="text-[11.5px] font-medium text-[var(--text-tertiary)] select-none">
              {isJa ? '話数' : 'Ep.'}
            </span>
            <input
              ref={inputRef}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              value={inputText}
              data-testid="episode-popover-input"
              aria-label={
                isJa
                  ? 'エピソード番号を入力'
                  : isPt
                    ? 'Número do episódio assistido'
                    : 'Watched episode number'
              }
              onChange={(e) => {
                const digitsOnly = e.target.value.replace(/[^\d]/g, '').slice(0, 5);
                setInputText(digitsOnly);
                pendingInputTextRef.current = digitsOnly;
                const parsed = Number.parseInt(digitsOnly, 10);
                if (!Number.isNaN(parsed)) {
                  const upper = meta.total ?? 99999;
                  setDraftValue(Math.max(0, Math.min(upper, parsed)));
                }
              }}
              onBlur={commitPendingInput}
              onKeyDown={handleInputKeyDown}
              className="w-full min-w-0 rounded-md bg-transparent text-[13px] font-semibold text-[var(--text-primary)] tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/45"
            />
            {meta.total !== null && (
              <span className="shrink-0 text-[11.5px] text-[var(--text-tertiary)] tabular-nums select-none">
                / {meta.total}
              </span>
            )}
          </label>

          {/* Native macOS Two-Segment Stepper */}
          <div
            role="group"
            aria-label={
              isJa
                ? 'エピソード増減'
                : isPt
                  ? 'Ajustar episódio'
                  : 'Step episodes'
            }
            className="inline-flex h-8 shrink-0 items-center overflow-hidden rounded-[9px] bg-[var(--bg-subtle)] ring-1 ring-inset ring-[var(--border-hairline)]"
          >
            <button
              type="button"
              data-testid="episode-popover-dec"
              disabled={draftValue <= 0}
              onClick={(e) => handleStep(-1, e.shiftKey)}
              aria-label={
                isJa
                  ? '1話戻す'
                  : isPt
                    ? 'Voltar 1 episódio'
                    : 'Decrease 1 episode'
              }
              title={
                isPt
                  ? `-1 episódio (Shift: -${meta.shiftStep})`
                  : `-1 episode (Shift: -${meta.shiftStep})`
              }
              className="inline-flex h-full w-9 items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-hover)] active:scale-[0.94] disabled:pointer-events-none disabled:opacity-35 transition-[background-color,transform] duration-120 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)] focus-visible:bg-[var(--bg-active)]"
            >
              <Minus className="h-3.5 w-3.5" strokeWidth={2.2} />
            </button>
            <span
              aria-hidden="true"
              className="h-4 w-px bg-[var(--border-hairline)]"
            />
            <button
              type="button"
              data-testid="episode-popover-inc"
              disabled={meta.total !== null && draftValue >= meta.total}
              onClick={(e) => handleStep(1, e.shiftKey)}
              aria-label={
                isJa
                  ? '1話進める'
                  : isPt
                    ? 'Avançar 1 episódio'
                    : 'Increase 1 episode'
              }
              title={
                isPt
                  ? `+1 episódio (Shift: +${meta.shiftStep})`
                  : `+1 episode (Shift: +${meta.shiftStep})`
              }
              className="inline-flex h-full w-9 items-center justify-center text-[var(--text-primary)] hover:bg-[var(--bg-hover)] active:scale-[0.94] disabled:pointer-events-none disabled:opacity-35 transition-[background-color,transform] duration-120 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)] focus-visible:bg-[var(--bg-active)]"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2.2} />
            </button>
          </div>
        </div>

        {/* Smart Quick Jumps + Season Completion (Monochrome neutral pills, zero rainbow) */}
        {(meta.quickDeltas.length > 0 ||
          (meta.total !== null && draftValue < meta.total)) && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {meta.quickDeltas.map((delta) => (
              <button
                key={delta}
                type="button"
                data-testid={`episode-popover-jump-${delta}`}
                onClick={() => commitTarget(draftValue + delta, false)}
                className="inline-flex h-7 items-center justify-center rounded-[8px] bg-[var(--bg-subtle)] px-2.5 text-[12px] font-medium text-[var(--text-primary)] ring-1 ring-inset ring-[var(--border-hairline)] hover:bg-[var(--bg-hover)] active:scale-[0.96] transition-[background-color,transform] duration-120 cursor-pointer tabular-nums"
              >
                +{delta}
              </button>
            ))}

            {meta.total !== null && draftValue < meta.total && (
              <button
                type="button"
                data-testid="episode-popover-complete"
                onClick={() => {
                  commitTarget(meta.total!, true);
                  setOpen(false);
                }}
                className="ml-auto inline-flex h-7 items-center gap-1.5 rounded-[8px] bg-[var(--bg-active)] px-2.5 text-[12px] font-medium text-[var(--accent-solid-hover)] dark:text-[#66b2ff] hover:bg-[var(--accent-solid)] hover:text-white dark:hover:text-white active:scale-[0.96] transition-[background-color,color,transform] duration-150 cursor-pointer"
              >
                <CheckCheck className="h-3.5 w-3.5" strokeWidth={2} />
                <span>
                  {isJa ? '完了' : isPt ? 'Concluir' : 'Complete'}
                </span>
              </button>
            )}
          </div>
        )}

        {/* Contextual Watch Action when Google Drive folder is linked */}
        {driveLinked && onWatchDrive && (
          <>
            <div className="my-2.5 h-px bg-[var(--border-hairline)]" />
            <button
              type="button"
              data-testid="episode-popover-watch"
              onClick={() => {
                setOpen(false);
                onWatchDrive(anime);
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-[9px] bg-[var(--accent)] px-3 py-1.5 text-[12.5px] font-medium text-white hover:bg-[var(--accent-hover)] active:scale-[0.98] transition-[background-color,transform] duration-150 cursor-pointer tabular-nums"
            >
              <Play className="h-3.5 w-3.5 fill-current" strokeWidth={1.8} />
              <span>
                {isJa
                  ? `第${meta.nextEpisode}話を再生`
                  : isPt
                    ? `Assistir Ep. ${meta.nextEpisode}`
                    : `Watch Ep. ${meta.nextEpisode}`}
              </span>
            </button>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}

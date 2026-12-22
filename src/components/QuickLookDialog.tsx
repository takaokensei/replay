import { useEffect } from 'react';
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Clock,
  Play,
  Plus,
  Star,
  Timer,
  X,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/src/components/ui/dialog';
import { FavoriteToggleButton } from '@/src/components/FavoriteToggleButton';
import { GameCover } from '@/src/components/GameCover';
import {
  GAME_STATUS_LIST,
  getItemMediaType,
  type GameFormInput,
  type GameItem,
  type GameStatus,
} from '@/src/lib/games-logic';
import { resolveQuickLookNeighbor } from '@/src/lib/ui-prefs';
import { useI18n } from '@/src/hooks/useI18n';
import { cn } from '@/src/lib/utils';

interface QuickLookDialogProps {
  item: GameItem | null;
  items: readonly GameItem[];
  activeSessionGameId?: number | null;
  onClose: () => void;
  onSelectItem: (item: GameItem) => void;
  onOpenDetail: (item: GameItem) => void;
  onToggleFavorite: (item: GameItem) => void;
  onUpdate: (
    itemId: number,
    patch: Partial<GameFormInput>
  ) => Promise<GameItem | null> | void;
  onQuickProgress: (item: GameItem) => void;
  onStartSession?: (item: GameItem) => void;
}

/**
 * Finder-inspired Quick Look floating inspector (`Space` key).
 * Lets users peek at cover, metadata, status, rating, progress, and notes
 * and step between neighboring items with Left/Right arrows without losing grid scroll.
 */
export function QuickLookDialog({
  item,
  items,
  activeSessionGameId = null,
  onClose,
  onSelectItem,
  onOpenDetail,
  onToggleFavorite,
  onUpdate,
  onQuickProgress,
  onStartSession,
}: QuickLookDialogProps) {
  const { locale, t, format, translateGenre } = useI18n();
  const isPt = locale === 'pt-BR';
  const isJa = locale === 'ja';

  const prevItem = item ? resolveQuickLookNeighbor(items, item.id, -1) : null;
  const nextItem = item ? resolveQuickLookNeighbor(items, item.id, 1) : null;
  const currentIndex = item
    ? items.findIndex((candidate) => candidate.id === item.id)
    : -1;

  useEffect(() => {
    if (!item) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isInteractiveControl =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT');
      if (isInteractiveControl) return;

      if (event.key === 'ArrowLeft' && prevItem) {
        event.preventDefault();
        onSelectItem(prevItem);
      } else if (event.key === 'ArrowRight' && nextItem) {
        event.preventDefault();
        onSelectItem(nextItem);
      } else if (event.key === ' ' && target?.tagName !== 'BUTTON') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [item, prevItem, nextItem, onSelectItem, onClose]);

  if (!item) return null;

  const isAnime = getItemMediaType(item) === 'anime';
  const statusLabels = isAnime ? t.animeStatuses : t.statuses;
  const isSessionActive = !isAnime && activeSessionGameId === item.id;
  const progressText = isAnime
    ? item.totalEpisodes
      ? `${item.episodesWatched ?? 0} / ${item.totalEpisodes} ${t.media.episodesShort}`
      : `${item.episodesWatched ?? 0} ${t.media.episodesShort}`
    : `${item.hoursPlayed} ${t.sidebar.hoursShort}`;

  const copy = isPt
    ? {
        prev: 'Item anterior',
        next: 'Próximo item',
        close: 'Fechar visualização rápida',
        status: 'Status',
        rating: 'Sua avaliação',
        progress: isAnime ? 'Progresso' : 'Tempo jogado',
        notes: 'Notas pessoais',
        noNotes: 'Nenhuma nota registrada ainda.',
        openDetails: 'Abrir detalhes',
        startSession: isSessionActive ? 'Sessão ativa' : 'Iniciar sessão',
        watch: 'Abrir e assistir',
        hint: 'Use ← → para navegar · Espaço ou Esc para fechar',
      }
    : isJa
      ? {
          prev: '前の作品',
          next: '次の作品',
          close: 'クイックルックを閉じる',
          status: 'ステータス',
          rating: '評価',
          progress: isAnime ? '視聴進捗' : 'プレイ時間',
          notes: 'メモ',
          noNotes: 'メモはまだありません。',
          openDetails: '詳細を開く',
          startSession: isSessionActive ? '計測中' : 'セッション開始',
          watch: '開いて視聴',
          hint: '← → で移動 · Space / Esc で閉じる',
        }
      : {
          prev: 'Previous title',
          next: 'Next title',
          close: 'Close Quick Look',
          status: 'Status',
          rating: 'Your rating',
          progress: isAnime ? 'Progress' : 'Playtime',
          notes: 'Personal notes',
          noNotes: 'No notes recorded yet.',
          openDetails: 'Open Details',
          startSession: isSessionActive ? 'Session Active' : 'Start Session',
          watch: 'Open & Watch',
          hint: 'Use ← → to browse · Space or Esc to close',
        };

  return (
    <Dialog open={Boolean(item)} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        flush
        hideCloseButton
        data-testid="quick-look-dialog"
        className="sm:max-w-[680px]"
      >
        {/* Lightweight Finder Quick Look Header */}
        <div
          data-scrolled="true"
          className="replay-sheet-chrome-top flex items-center justify-between gap-2 px-4 py-3"
        >
          <div className="flex items-center gap-2 min-w-0">
            <div className="replay-glass-cluster inline-flex items-center rounded-full p-0.5 shrink-0">
              <button
                type="button"
                data-testid="quick-look-prev"
                disabled={!prevItem}
                onClick={() => prevItem && onSelectItem(prevItem)}
                aria-label={copy.prev}
                className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <ChevronLeft className="h-4 w-4" strokeWidth={2} />
              </button>
              <button
                type="button"
                data-testid="quick-look-next"
                disabled={!nextItem}
                onClick={() => nextItem && onSelectItem(nextItem)}
                aria-label={copy.next}
                className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <ChevronRight className="h-4 w-4" strokeWidth={2} />
              </button>
            </div>

            {currentIndex >= 0 && items.length > 1 && (
              <span
                aria-live="polite"
                aria-atomic="true"
                className="pl-0.5 text-[11.5px] font-medium text-[var(--text-tertiary)] tabular-nums shrink-0"
              >
                {currentIndex + 1} / {items.length}
                <span className="sr-only"> — {item.title}</span>
              </span>
            )}
          </div>

          <DialogHeader className="sr-only">
            <DialogTitle>{item.title}</DialogTitle>
            <DialogDescription>
              {item.platform} · {translateGenre(item.genre)}
            </DialogDescription>
          </DialogHeader>

          <div className="flex items-center gap-1 shrink-0">
            <FavoriteToggleButton
              isFavorite={item.isFavorite}
              onToggle={() => onToggleFavorite(item)}
              variant="toolbar"
              testId="quick-look-favorite-button"
              ariaLabel={
                item.isFavorite
                  ? format(t.gameActions.unfavoriteGame, { title: item.title })
                  : format(t.gameActions.favoriteGame, { title: item.title })
              }
            />
            <button
              type="button"
              onClick={onClose}
              aria-label={copy.close}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" strokeWidth={2} />
            </button>
          </div>
        </div>

        {/* Main Content Preview */}
        <div className="grid grid-cols-1 sm:grid-cols-[192px_minmax(0,1fr)] gap-5 p-5">
          {/* Crisp Cover Poster */}
          <div className="mx-auto w-[156px] sm:w-full shrink-0">
            <div className="replay-cover-frame replay-hero-poster-shadow relative aspect-[2/3] overflow-hidden rounded-[14px] bg-[var(--bg-subtle)]">
              <GameCover
                title={item.title}
                developer={item.developer}
                releaseYear={item.releaseYear}
                coverUrl={item.coverUrl}
                accentTone={item.accentTone}
              />
            </div>
          </div>

          {/* Editorial Details & Inline Quick Controls */}
          <div className="min-w-0 flex flex-col justify-between gap-4">
            <div className="space-y-3.5">
              <div>
                <h2
                  data-testid="quick-look-title"
                  className="apple-display text-[21px] font-semibold leading-tight tracking-[-0.02em] text-[var(--text-primary)] text-balance"
                >
                  {item.title}
                </h2>
                <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
                  <span>{item.platform}</span>
                  <span aria-hidden="true"> · </span>
                  <span>{translateGenre(item.genre)}</span>
                  {item.releaseYear ? (
                    <>
                      <span aria-hidden="true"> · </span>
                      <span className="tabular-nums">{item.releaseYear}</span>
                    </>
                  ) : null}
                  {item.developer ? (
                    <>
                      <span aria-hidden="true"> · </span>
                      <span>{item.developer}</span>
                    </>
                  ) : null}
                </p>
              </div>

              {/* Status + Rating + Quick Progress Row */}
              <div className="replay-editorial-inspector grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-[16px] p-3.5">
                <div className="space-y-1">
                  <label
                    htmlFor="quick-look-status-select"
                    className="block text-[11px] font-medium text-[var(--text-tertiary)]"
                  >
                    {copy.status}
                  </label>
                  <select
                    id="quick-look-status-select"
                    data-testid="quick-look-status-select"
                    value={item.status}
                    onChange={(e) =>
                      void onUpdate(item.id, {
                        status: e.target.value as GameStatus,
                      })
                    }
                    className="h-8 w-full rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[12.5px] font-medium text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/45 cursor-pointer"
                  >
                    {GAME_STATUS_LIST.map((status) => (
                      <option key={status} value={status}>
                        {statusLabels[status].label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <span
                    id="quick-look-rating-label"
                    className="block text-[11px] font-medium text-[var(--text-tertiary)]"
                  >
                    {copy.rating}
                  </span>
                  <div
                    role="group"
                    aria-labelledby="quick-look-rating-label"
                    className="flex h-8 items-center gap-0.5"
                  >
                    {[1, 2, 3, 4, 5].map((star) => {
                      const currentRating = item.rating ?? 0;
                      const filled = currentRating >= star;
                      const isSelected = currentRating === star;
                      return (
                        <button
                          key={star}
                          type="button"
                          onClick={() =>
                            void onUpdate(item.id, {
                              rating: isSelected ? null : star,
                            })
                          }
                          aria-label={`${star} / 5`}
                          aria-pressed={isSelected}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-full hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                        >
                          <Star
                            aria-hidden="true"
                            className={cn(
                              'h-4 w-4 transition-colors',
                              filled
                                ? 'fill-[var(--accent)] text-[var(--accent)]'
                                : 'text-[var(--text-tertiary)]/55'
                            )}
                            strokeWidth={1.8}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="sm:col-span-2 flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2.5">
                  <div className="flex items-center gap-1.5 text-[12.5px] text-[var(--text-secondary)]">
                    <Clock className="h-3.5 w-3.5 text-[var(--text-tertiary)]" />
                    <span>{copy.progress}:</span>
                    <span
                      data-testid="quick-look-progress-value"
                      className="font-semibold text-[var(--text-primary)] tabular-nums"
                    >
                      {progressText}
                    </span>
                  </div>
                  <button
                    type="button"
                    data-testid="quick-look-increment-button"
                    onClick={() => onQuickProgress(item)}
                    className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] active:scale-95 transition-[background-color,transform] cursor-pointer"
                  >
                    <Plus className="h-3 w-3 text-[var(--accent)]" strokeWidth={2.4} />
                    <span>{isAnime ? '1 ep' : '1 h'}</span>
                  </button>
                </div>
              </div>

              {/* Quiet Personal Notes Peek */}
              <div className="space-y-1">
                <p className="text-[11.5px] font-medium text-[var(--text-tertiary)]">
                  {copy.notes}
                </p>
                <p className="line-clamp-3 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                  {item.notes?.trim() ? item.notes : copy.noNotes}
                </p>
              </div>
            </div>

            {/* Primary & Secondary Action Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-[var(--border-hairline)]">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="quick-look-open-detail-button"
                  onClick={() => {
                    onClose();
                    onOpenDetail(item);
                  }}
                  className="replay-primary-pill inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-[13px] font-medium active:scale-[0.98] transition-[background-color,transform] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  <span>{isAnime ? copy.watch : copy.openDetails}</span>
                  <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={2.2} />
                </button>

                {!isAnime && onStartSession && (
                  <button
                    type="button"
                    data-testid="quick-look-session-button"
                    onClick={() => onStartSession(item)}
                    className={cn(
                      'inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[12.5px] font-medium transition-colors cursor-pointer',
                      isSessionActive
                        ? 'border-[var(--accent)]/40 bg-[var(--bg-active)] text-[var(--accent)]'
                        : 'border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                    )}
                  >
                    {isSessionActive ? (
                      <Play className="h-3.5 w-3.5 fill-current" />
                    ) : (
                      <Timer className="h-3.5 w-3.5" strokeWidth={1.9} />
                    )}
                    <span>{copy.startSession}</span>
                  </button>
                )}
              </div>

              <span className="hidden sm:inline text-[11px] text-[var(--text-tertiary)]">
                {copy.hint}
              </span>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

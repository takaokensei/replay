import { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  CheckCircle2,
  Heart,
  ListPlus,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/src/components/ui/dropdown-menu';
import type { CustomCollection } from '@/src/lib/custom-collections';
import {
  GAME_STATUS_LIST,
  type GameStatus,
  type MediaType,
} from '@/src/lib/games-logic';
import { useI18n } from '@/src/hooks/useI18n';
import { APPLE_EASE, APPLE_SPRING_SNAPPY } from '@/src/lib/motion';

interface BatchSelectionBarProps {
  selectedCount: number;
  totalVisibleCount: number;
  mediaType: MediaType;
  customCollections: CustomCollection[];
  onSelectAll: () => void;
  onClearSelection: () => void;
  onBatchSetStatus: (status: GameStatus) => void;
  onBatchFavorite: (isFavorite: boolean) => void;
  onBatchAddToCollection: (collectionId: string) => void;
  onBatchCreateCollectionAndAdd?: (name: string) => void;
  onBatchDelete: () => void;
}

export function BatchSelectionBar({
  selectedCount,
  totalVisibleCount,
  mediaType,
  customCollections,
  onSelectAll,
  onClearSelection,
  onBatchSetStatus,
  onBatchFavorite,
  onBatchAddToCollection,
  onBatchCreateCollectionAndAdd,
  onBatchDelete,
}: BatchSelectionBarProps) {
  const { locale, t, format } = useI18n();
  const prefersReducedMotion = useReducedMotion();
  const [creatingList, setCreatingList] = useState(false);
  const [draftListName, setDraftListName] = useState('');
  const statusLabels = mediaType === 'anime' ? t.animeStatuses : t.statuses;
  const selectedCountLabel =
    selectedCount === 1 && locale === 'pt-BR'
      ? '1 selecionado'
      : format(t.batch.selectedCount, { count: selectedCount });

  const handleSubmitNewList = () => {
    const clean = draftListName.trim();
    if (!clean || !onBatchCreateCollectionAndAdd) return;
    onBatchCreateCollectionAndAdd(clean);
    setDraftListName('');
    setCreatingList(false);
  };

  return (
    <AnimatePresence>
      {selectedCount > 0 && (
        <motion.div
          role="toolbar"
          aria-label={t.batch.barAria}
          data-testid="batch-selection-bar"
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.98 }}
          animate={{
            opacity: 1,
            y: 0,
            scale: 1,
            transition: prefersReducedMotion ? { duration: 0.01 } : APPLE_SPRING_SNAPPY,
          }}
          exit={
            prefersReducedMotion
              ? { opacity: 0, transition: { duration: 0.01 } }
              : {
                  opacity: 0,
                  y: 10,
                  scale: 0.985,
                  transition: { duration: 0.14, ease: APPLE_EASE },
                }
          }
          className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] lg:bottom-6 left-1/2 -translate-x-1/2 z-50 max-w-[calc(100vw-24px)]"
        >
          <div className="liquid-glass-elevated flex items-center gap-0.5 sm:gap-1 rounded-full px-2.5 sm:px-3 py-1.5">
            <span
              data-testid="batch-selected-count"
              aria-live="polite"
              aria-atomic="true"
              className="pl-2 pr-1 text-[13px] font-semibold tracking-[-0.01em] text-[var(--text-primary)] whitespace-nowrap tabular-nums"
            >
              {selectedCountLabel}
            </span>

            {totalVisibleCount > selectedCount && (
              <button
                type="button"
                onClick={onSelectAll}
                data-testid="batch-select-all-button"
                className="inline-flex h-8 items-center rounded-full px-2.5 text-[12.5px] font-medium text-[var(--accent)] hover:bg-[var(--bg-hover)] active:scale-[0.97] transition-[background-color,transform] duration-150 cursor-pointer whitespace-nowrap"
              >
                {t.batch.selectAll}
              </button>
            )}

            <span aria-hidden="true" className="mx-1 h-4 w-px bg-[var(--border-hairline)] shrink-0" />

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  data-testid="batch-status-button"
                  className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] active:scale-[0.97] transition-[background-color,transform] duration-150 cursor-pointer whitespace-nowrap"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-[var(--text-secondary)]" strokeWidth={1.9} />
                  <span>{t.batch.status}</span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="center" sideOffset={10}>
                {GAME_STATUS_LIST.map((st) => (
                  <DropdownMenuItem
                    key={st}
                    onSelect={() => onBatchSetStatus(st)}
                  >
                    {statusLabels[st].label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            <button
              type="button"
              onClick={() => onBatchFavorite(true)}
              data-testid="batch-favorite-button"
              aria-label={t.batch.favorite}
              title={t.batch.favorite}
              className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] active:scale-[0.97] transition-[background-color,transform] duration-150 cursor-pointer whitespace-nowrap"
            >
              <Heart className="h-3.5 w-3.5 text-[var(--text-secondary)]" strokeWidth={1.9} />
              <span className="hidden sm:inline">{t.batch.favorite}</span>
            </button>

            <DropdownMenu
              onOpenChange={(open) => {
                if (!open) {
                  setCreatingList(false);
                  setDraftListName('');
                }
              }}
            >
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  data-testid="batch-add-to-list-button"
                  aria-label={t.batch.addToList}
                  title={t.batch.addToList}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] active:scale-[0.97] transition-[background-color,transform] duration-150 cursor-pointer whitespace-nowrap"
                >
                  <ListPlus className="h-3.5 w-3.5 text-[var(--text-secondary)]" strokeWidth={1.9} />
                  <span className="hidden sm:inline">{t.batch.addToList}</span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="center" sideOffset={10} className="min-w-[216px]">
                {customCollections.map((col) => (
                  <DropdownMenuItem
                    key={col.id}
                    onSelect={() => onBatchAddToCollection(col.id)}
                  >
                    <span className="truncate flex-1">{col.name}</span>
                    <span className="ml-2 text-[11px] text-[var(--text-tertiary)] tabular-nums">
                      {col.itemIds.length}
                    </span>
                  </DropdownMenuItem>
                ))}
                {customCollections.length > 0 && onBatchCreateCollectionAndAdd && (
                  <DropdownMenuSeparator />
                )}
                {onBatchCreateCollectionAndAdd &&
                  (creatingList ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleSubmitNewList();
                      }}
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => e.stopPropagation()}
                      className="flex items-center gap-1.5 p-1.5"
                    >
                      <input
                        type="text"
                        value={draftListName}
                        onChange={(e) => setDraftListName(e.target.value)}
                        placeholder={t.customLists.placeholder}
                        autoFocus
                        data-testid="batch-new-list-input"
                        className="h-7 min-w-0 flex-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/45"
                      />
                      <button
                        type="submit"
                        disabled={!draftListName.trim()}
                        className="inline-flex h-7 shrink-0 items-center rounded-md bg-[var(--accent)] px-2.5 text-[12px] font-medium text-white disabled:opacity-40 active:scale-[0.97] transition-transform duration-150 cursor-pointer"
                      >
                        {t.customLists.create}
                      </button>
                    </form>
                  ) : (
                    <DropdownMenuItem
                      onSelect={(e) => {
                        e.preventDefault();
                        setCreatingList(true);
                      }}
                      data-testid="batch-create-list-item"
                      className="text-[var(--accent)] focus:text-[var(--accent)]"
                    >
                      <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                      <span>{t.batch.newListAction}</span>
                    </DropdownMenuItem>
                  ))}
              </DropdownMenuContent>
            </DropdownMenu>

            <button
              type="button"
              onClick={onBatchDelete}
              data-testid="batch-delete-button"
              aria-label={t.batch.delete}
              title={t.batch.delete}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--danger)]/12 hover:text-[var(--danger)] active:scale-[0.95] transition-[background-color,color,transform] duration-150 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.9} />
            </button>

            <span aria-hidden="true" className="mx-1 h-4 w-px bg-[var(--border-hairline)] shrink-0" />

            <button
              type="button"
              onClick={onClearSelection}
              data-testid="batch-clear-button"
              className="replay-primary-pill inline-flex h-8 items-center rounded-full px-3.5 text-[12.5px] font-medium cursor-pointer whitespace-nowrap"
            >
              {t.batch.done}
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

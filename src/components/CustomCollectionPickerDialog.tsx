import { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Check, Search, X } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/src/components/ui/dialog';
import { GameCover } from '@/src/components/GameCover';
import type { CustomCollection } from '@/src/lib/custom-collections';
import type { GameItem } from '@/src/lib/games-logic';
import { APPLE_SPRING_SNAPPY } from '@/src/lib/motion';
import { useI18n } from '@/src/hooks/useI18n';
import { cn } from '@/src/lib/utils';

interface CustomCollectionPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  collection: CustomCollection | null;
  libraryItems: GameItem[];
  onToggleItem: (collectionId: string, itemId: number) => void;
}

export function CustomCollectionPickerDialog({
  open,
  onOpenChange,
  collection,
  libraryItems,
  onToggleItem,
}: CustomCollectionPickerDialogProps) {
  const { t, format } = useI18n();
  const prefersReducedMotion = useReducedMotion() ?? false;
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'in_list'>('all');

  const memberSet = useMemo(
    () => new Set(collection?.itemIds ?? []),
    [collection]
  );

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return libraryItems
      .filter((item) => {
        if (filterMode === 'in_list' && !memberSet.has(item.id)) return false;
        if (!q) return true;
        return (
          item.title.toLowerCase().includes(q) ||
          item.developer.toLowerCase().includes(q) ||
          item.genre.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [libraryItems, filterMode, memberSet, query]);

  if (!collection) return null;

  const inListCount = libraryItems.reduce(
    (sum, item) => sum + (memberSet.has(item.id) ? 1 : 0),
    0
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          setQuery('');
          setFilterMode('all');
        }
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent
        data-testid="custom-collection-picker-dialog"
        className="flex max-h-[82dvh] max-w-[560px] flex-col overflow-hidden p-0 rounded-[22px] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_28px_80px_rgba(0,0,0,0.62)]"
      >
        <div className="border-b border-[var(--border-hairline)] px-5 pt-5 pb-4 space-y-3.5">
          <DialogHeader className="space-y-1 text-left">
            <DialogTitle className="apple-display text-[18px] font-semibold tracking-[-0.022em]">
              {format(t.customLists.pickerTitle, { name: collection.name })}
            </DialogTitle>
            <DialogDescription className="text-[13px]">
              {t.customLists.pickerSubtitle}
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-tertiary)]"
                strokeWidth={2}
              />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.customLists.pickerSearchPlaceholder}
                data-testid="custom-collection-picker-search"
                autoFocus
                className="h-9 w-full rounded-[10px] border border-[var(--border-hairline)] bg-black/[0.04] dark:bg-white/[0.06] pl-8.5 pr-8 text-[13.5px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] transition-[border-color,background-color] duration-150 focus:border-[var(--accent)] focus:bg-[var(--bg-surface)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/45"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label={t.toolbar.clearSearch}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 flex h-4.5 w-4.5 items-center justify-center rounded-full bg-[var(--text-tertiary)]/22 text-[var(--text-primary)] hover:bg-[var(--text-tertiary)]/35 transition-colors cursor-pointer"
                >
                  <X className="h-3 w-3" strokeWidth={2.4} />
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-0.5 rounded-[9px] bg-black/[0.055] dark:bg-white/[0.075] p-[3px] shrink-0">
              {(
                [
                  { id: 'all', label: t.customLists.pickerAllFilter },
                  {
                    id: 'in_list',
                    label: format(t.customLists.pickerInListFilter, {
                      count: inListCount,
                    }),
                  },
                ] as const
              ).map((tab) => {
                const active = filterMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFilterMode(tab.id)}
                    className={cn(
                      'relative flex h-[30px] items-center justify-center rounded-[6.5px] px-3 text-[12px] font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap tabular-nums',
                      active
                        ? 'text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId={
                          prefersReducedMotion
                            ? undefined
                            : 'collection-picker-filter-indicator'
                        }
                        transition={
                          prefersReducedMotion
                            ? { duration: 0.01 }
                            : APPLE_SPRING_SNAPPY
                        }
                        aria-hidden="true"
                        className="absolute inset-0 rounded-[6.5px] bg-[var(--bg-surface)] dark:bg-[#3a3a3f] shadow-[0_1px_2px_rgba(0,0,0,0.12),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_3px_rgba(0,0,0,0.42),inset_0_0.5px_0_rgba(255,255,255,0.12)]"
                      />
                    )}
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-2.5 py-2">
          {filteredItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-14 px-6 text-center">
              <p className="text-[13.5px] text-[var(--text-secondary)]">
                {t.customLists.pickerEmptyLibrary}
              </p>
            </div>
          ) : (
            <div className="space-y-0.5">
              {filteredItems.map((item) => {
                const isMember = memberSet.has(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="checkbox"
                    aria-checked={isMember}
                    data-testid={`picker-item-${item.id}`}
                    onClick={() => onToggleItem(collection.id, item.id)}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-[12px] px-3 py-2 text-left transition-[background-color,transform] duration-150 active:scale-[0.985] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                      isMember
                        ? 'bg-[var(--bg-active)]/75'
                        : 'hover:bg-[var(--bg-hover)]'
                    )}
                  >
                    <div className="replay-cover-frame h-12 w-9 shrink-0 overflow-hidden rounded-[6px]">
                      <GameCover
                        title={item.title}
                        developer={item.developer}
                        releaseYear={item.releaseYear}
                        coverUrl={item.coverUrl}
                        accentTone={item.accentTone}
                        compact
                        className="h-full w-full !aspect-auto rounded-none"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13.5px] font-medium text-[var(--text-primary)]">
                        {item.title}
                      </p>
                      <p className="truncate text-[12px] text-[var(--text-secondary)] tabular-nums">
                        {[
                          item.releaseYear,
                          item.developer,
                          item.totalEpisodes
                            ? `${item.episodesWatched ?? 0}/${item.totalEpisodes} ep`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    <span
                      aria-hidden="true"
                      className={cn(
                        'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-[background-color,border-color,color,transform] duration-150',
                        isMember
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-white scale-100'
                          : 'border-[var(--border-strong)] bg-transparent text-transparent scale-95'
                      )}
                    >
                      <Check className="h-3 w-3" strokeWidth={2.7} />
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/65 px-5 py-3">
          <span className="text-[12.5px] font-medium text-[var(--text-secondary)] tabular-nums">
            {format(t.customLists.pickerCount, { count: inListCount })}
          </span>
          <button
            type="button"
            data-testid="custom-collection-picker-done"
            onClick={() => onOpenChange(false)}
            className="replay-primary-pill inline-flex h-8.5 items-center justify-center rounded-full px-4 text-[13px] font-semibold active:scale-[0.97] transition-[background-color,transform] duration-150 cursor-pointer"
          >
            {t.customLists.pickerDone}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

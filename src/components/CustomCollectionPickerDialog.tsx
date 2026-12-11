import { useMemo, useState } from 'react';
import { Check, Search, X } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/src/components/ui/dialog';
import { Button } from '@/src/components/ui/button';
import { GameCover } from '@/src/components/GameCover';
import type { CustomCollection } from '@/src/lib/custom-collections';
import type { GameItem } from '@/src/lib/games-logic';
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
        className="flex max-h-[82dvh] max-w-[560px] flex-col overflow-hidden p-0"
      >
        <div className="border-b border-[var(--border-hairline)] px-5 pt-5 pb-4 space-y-3.5">
          <DialogHeader className="space-y-1 text-left">
            <DialogTitle className="text-[18px] font-semibold tracking-[-0.02em]">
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
                className="h-9 w-full rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/75 pl-8.5 pr-8 text-[13.5px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent)] focus:bg-[var(--bg-surface)] focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label={t.toolbar.clearSearch}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={2} />
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-1 rounded-[9px] bg-[var(--bg-subtle)] p-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setFilterMode('all')}
                className={cn(
                  'h-8 rounded-[7px] px-2.5 text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                  filterMode === 'all'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                )}
              >
                {t.customLists.pickerAllFilter}
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('in_list')}
                className={cn(
                  'h-8 rounded-[7px] px-2.5 text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap tabular-nums',
                  filterMode === 'in_list'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                )}
              >
                {format(t.customLists.pickerInListFilter, { count: inListCount })}
              </button>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-2 py-2">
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
                      'flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                      isMember
                        ? 'bg-[var(--bg-active)]/70'
                        : 'hover:bg-[var(--bg-subtle)]/75'
                    )}
                  >
                    <div className="h-12 w-9 shrink-0 overflow-hidden rounded-[6px] ring-1 ring-inset ring-[var(--cover-ring)]">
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
                        'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors',
                        isMember
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                          : 'border-[var(--border-strong)] bg-transparent text-transparent'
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

        <div className="flex items-center justify-between border-t border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/60 px-5 py-3">
          <span className="text-[12.5px] font-medium text-[var(--text-secondary)] tabular-nums">
            {format(t.customLists.pickerCount, { count: inListCount })}
          </span>
          <Button
            type="button"
            variant="primary"
            size="sm"
            data-testid="custom-collection-picker-done"
            onClick={() => onOpenChange(false)}
          >
            {t.customLists.pickerDone}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

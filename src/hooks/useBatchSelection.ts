import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import {
  addItemsToCollection,
  createCustomCollection,
  removeItemsFromAllCollections,
  saveCustomCollections,
  type CustomCollection,
} from '@/src/lib/custom-collections';
import type {
  GameFormInput,
  GameItem,
  GameStatus,
  MediaType,
} from '@/src/lib/games-logic';
import { computeShiftSelectRange } from '@/src/lib/library-features';

interface BatchMessages {
  updatedStatus: string;
  updatedFavorites: string;
  addedToList: string;
  deletedItems: string;
}

interface UseBatchSelectionOptions {
  activeMediaType: MediaType;
  activeProfileId: string;
  visibleGames: GameItem[];
  customCollections: CustomCollection[];
  setCustomCollections: Dispatch<SetStateAction<CustomCollection[]>>;
  updateGame: (id: number, patch: Partial<GameFormInput>) => Promise<unknown>;
  deleteGame: (id: number) => Promise<unknown>;
  showToast: (message: string) => void;
  format: (template: string, values: Record<string, string | number>) => string;
  messages: BatchMessages;
}

export function useBatchSelection({
  activeMediaType,
  activeProfileId,
  visibleGames,
  customCollections,
  setCustomCollections,
  updateGame,
  deleteGame,
  showToast,
  format,
  messages,
}: UseBatchSelectionOptions) {
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
  const selectionAnchorRef = useRef<number | null>(null);

  // Reset batch selection cleanly when switching media type
  useEffect(() => {
    setSelectionMode(false);
    setSelectedIds(new Set());
    selectionAnchorRef.current = null;
  }, [activeMediaType]);

  const handleToggleSelectItem = useCallback(
    (item: GameItem, shiftKey: boolean) => {
      setSelectionMode(true);
      setSelectedIds((prev) => {
        if (shiftKey && selectionAnchorRef.current !== null) {
          const orderedIds = visibleGames.map((g) => g.id);
          return computeShiftSelectRange(
            orderedIds,
            selectionAnchorRef.current,
            item.id,
            prev
          );
        }
        const next = new Set(prev);
        if (next.has(item.id)) {
          next.delete(item.id);
        } else {
          next.add(item.id);
        }
        return next;
      });
      selectionAnchorRef.current = item.id;
    },
    [visibleGames]
  );

  const handleClearBatchSelection = useCallback(() => {
    setSelectionMode(false);
    setSelectedIds(new Set());
    selectionAnchorRef.current = null;
  }, []);

  const handleBatchSetStatus = useCallback(
    async (status: GameStatus) => {
      const ids = Array.from(selectedIds);
      if (ids.length === 0) return;
      await Promise.all(ids.map((id) => updateGame(id, { status })));
      showToast(format(messages.updatedStatus, { count: ids.length }));
      handleClearBatchSelection();
    },
    [
      selectedIds,
      updateGame,
      showToast,
      format,
      messages.updatedStatus,
      handleClearBatchSelection,
    ]
  );

  const handleBatchFavorite = useCallback(
    async (isFavorite: boolean) => {
      const ids = Array.from(selectedIds);
      if (ids.length === 0) return;
      await Promise.all(ids.map((id) => updateGame(id, { isFavorite })));
      showToast(format(messages.updatedFavorites, { count: ids.length }));
      handleClearBatchSelection();
    },
    [
      selectedIds,
      updateGame,
      showToast,
      format,
      messages.updatedFavorites,
      handleClearBatchSelection,
    ]
  );

  const handleBatchAddToCollection = useCallback(
    (collectionId: string) => {
      const ids = Array.from(selectedIds);
      if (ids.length === 0) return;
      const target = customCollections.find((c) => c.id === collectionId);
      setCustomCollections((prev) => {
        const next = addItemsToCollection(prev, collectionId, ids);
        saveCustomCollections(activeProfileId, next);
        return next;
      });
      if (target) {
        showToast(
          format(messages.addedToList, { count: ids.length, name: target.name })
        );
      }
      handleClearBatchSelection();
    },
    [
      selectedIds,
      customCollections,
      setCustomCollections,
      activeProfileId,
      showToast,
      format,
      messages.addedToList,
      handleClearBatchSelection,
    ]
  );

  const handleBatchCreateCollectionAndAdd = useCallback(
    (name: string) => {
      const ids = Array.from(selectedIds);
      if (ids.length === 0) return;
      const { collections: withCreated, created } = createCustomCollection(
        customCollections,
        { name, mediaType: activeMediaType }
      );
      if (!created) return;
      const next = addItemsToCollection(withCreated, created.id, ids);
      setCustomCollections(next);
      saveCustomCollections(activeProfileId, next);
      showToast(
        format(messages.addedToList, { count: ids.length, name: created.name })
      );
      handleClearBatchSelection();
    },
    [
      selectedIds,
      customCollections,
      activeMediaType,
      setCustomCollections,
      activeProfileId,
      showToast,
      format,
      messages.addedToList,
      handleClearBatchSelection,
    ]
  );

  const handleBatchDelete = useCallback(async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    for (const id of ids) {
      await deleteGame(id);
    }
    setCustomCollections((prev) => {
      const next = removeItemsFromAllCollections(prev, ids);
      saveCustomCollections(activeProfileId, next);
      return next;
    });
    showToast(format(messages.deletedItems, { count: ids.length }));
    handleClearBatchSelection();
  }, [
    selectedIds,
    deleteGame,
    setCustomCollections,
    activeProfileId,
    showToast,
    format,
    messages.deletedItems,
    handleClearBatchSelection,
  ]);

  return {
    selectionMode,
    setSelectionMode,
    selectedIds,
    setSelectedIds,
    handleToggleSelectItem,
    handleClearBatchSelection,
    handleBatchSetStatus,
    handleBatchFavorite,
    handleBatchAddToCollection,
    handleBatchCreateCollectionAndAdd,
    handleBatchDelete,
  };
}

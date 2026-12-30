import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  Check,
  Cloud,
  CornerDownLeft,
  Folder,
  Gamepad2,
  Heart,
  Image as ImageIcon,
  Keyboard,
  Loader2,
  Moon,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Tv,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { buildApiUrl, formatPlatformShortcut } from '@/src/lib/api';
import { extractMalIdFromExternalId } from '@/src/lib/anime-details-cache';
import {
  extractSteamAppId,
  getItemMediaType,
  type AnimeCatalogSearchResult,
  type CatalogSearchResult,
  type GameItem,
  type MediaType,
} from '@/src/lib/games-logic';
import type { FavoriteCharacterItem } from '@/src/lib/mal-favorites';
import type { DriveIndexSnapshot } from '@/src/lib/drive-indexer';
import {
  buildUnifiedSearchResults,
  filterSpotlightCommands,
  type SpotlightCommandItem,
  type UnifiedSearchHit,
} from '@/src/lib/unified-search';
import { useI18n } from '@/src/hooks/useI18n';
import type { ThemeMode } from '@/src/hooks/useTheme';
import { trapFocusKeydown } from '@/src/lib/focus-trap';
import { cn } from '@/src/lib/utils';

export interface SpotlightAction extends SpotlightCommandItem {
  icon: ReactNode;
  onSelect: () => void;
}

interface SpotlightPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  allItems: readonly GameItem[];
  activeMediaType: MediaType;
  favoriteCharacters: readonly FavoriteCharacterItem[];
  driveIndexSnapshot: DriveIndexSnapshot | null;
  driveMatchesByItemId: ReadonlyMap<
    number,
    { folderId: string; folderName: string }
  >;
  theme: ThemeMode;
  onSelectHit: (hit: UnifiedSearchHit) => void;
  onAddOnlineAnime: (result: AnimeCatalogSearchResult) => Promise<void>;
  onAddOnlineGame?: (result: CatalogSearchResult) => Promise<void>;
  onOpenSmartRecommendation: () => void;
  onOpenProfile: () => void;
  onOpenVisualStudio: () => void;
  onOpenPreferences: () => void;
  onOpenProfileSwitcher: () => void;
  onOpenNewItem: (mediaType: MediaType) => void;
  onOpenImportExport: () => void;
  onOpenSettings?: () => void;
  onOpenKeyboardShortcuts?: () => void;
  onOpenRecap?: () => void;
  onToggleTheme: () => void;
  onJumpToCollection: (
    mediaType: MediaType,
    collection: 'favorites' | 'drive'
  ) => void;
}

type FlatSpotlightEntry =
  | { kind: 'hit'; id: string; hit: UnifiedSearchHit }
  | { kind: 'command'; id: string; action: SpotlightAction }
  | {
      kind: 'online_anime';
      id: string;
      result: AnimeCatalogSearchResult;
      existingItem: GameItem | null;
    }
  | {
      kind: 'online_game';
      id: string;
      result: CatalogSearchResult;
      existingItem: GameItem | null;
    };

/**
 * macOS Spotlight global command palette (⌘K / Ctrl+K).
 * Follows Emil Kowalski's high-frequency interaction rule: zero open/close
 * animation so frequent invocations feel instantaneous and native.
 */
export function SpotlightPalette({
  open,
  onOpenChange,
  allItems,
  activeMediaType,
  favoriteCharacters,
  driveIndexSnapshot,
  driveMatchesByItemId,
  theme,
  onSelectHit,
  onAddOnlineAnime,
  onAddOnlineGame,
  onOpenSmartRecommendation,
  onOpenProfile,
  onOpenVisualStudio,
  onOpenPreferences,
  onOpenProfileSwitcher,
  onOpenNewItem,
  onOpenImportExport,
  onOpenSettings,
  onOpenKeyboardShortcuts,
  onOpenRecap,
  onToggleTheme,
  onJumpToCollection,
}: SpotlightPaletteProps) {
  const { locale, t } = useI18n();
  const isPt = locale === 'pt-BR';
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [onlineResults, setOnlineResults] = useState<
    AnimeCatalogSearchResult[]
  >([]);
  const [onlineGameResults, setOnlineGameResults] = useState<
    CatalogSearchResult[]
  >([]);
  const [catalogUnavailable, setCatalogUnavailable] = useState(false);
  const [onlineLoading, setOnlineLoading] = useState(false);
  const [addingMalId, setAddingMalId] = useState<number | null>(null);
  const [addingSteamAppId, setAddingSteamAppId] = useState<number | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const pointerMovedRef = useRef(false);

  const closePalette = useCallback(() => {
    onOpenChange(false);
  }, [onOpenChange]);
  const closePaletteRef = useRef(closePalette);
  closePaletteRef.current = closePalette;

  // Reset, focus instantly on open, trap Tab focus, handle Escape anywhere in dialog, and restore previous focus on close
  useEffect(() => {
    if (!open) {
      setQuery('');
      setOnlineResults([]);
      setOnlineGameResults([]);
      setOnlineLoading(false);
      setActiveIndex(0);
      pointerMovedRef.current = false;
      return;
    }
    const previouslyFocused =
      typeof document !== 'undefined'
        ? (document.activeElement as HTMLElement | null)
        : null;

    setActiveIndex(0);
    pointerMovedRef.current = false;
    const rafId = window.requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closePaletteRef.current();
        return;
      }
      if (e.key === 'Tab') {
        trapFocusKeydown(dialogRef.current, e);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown, true);
      if (previouslyFocused && previouslyFocused.isConnected) {
        try {
          previouslyFocused.focus({ preventScroll: true });
        } catch {
          // Ignore unfocusable elements
        }
      }
    };
  }, [open]);

  // Live debounced online catalog search when query >= 3 characters
  // Searches Steam in Games mode and MyAnimeList/Tenrai in Anime mode
  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    setCatalogUnavailable(false);
    setOnlineResults([]);
    setOnlineGameResults([]);
    if (trimmed.length < 3) {
      setOnlineLoading(false);
      return;
    }

    const controller = new AbortController();
    setOnlineLoading(true);

    const timer = window.setTimeout(async () => {
      try {
        if (activeMediaType === 'game' && onAddOnlineGame) {
          const res = await fetch(
            buildApiUrl(`/api/catalog/search?q=${encodeURIComponent(trimmed)}`),
            { signal: controller.signal }
          );
          if (!res.ok) {
            if (!controller.signal.aborted) setCatalogUnavailable(true);
            setOnlineGameResults([]);
            return;
          }
          const data = (await res.json()) as {
            results?: CatalogSearchResult[];
          };
          setOnlineGameResults((data.results ?? []).slice(0, 5));
        } else {
          const res = await fetch(
            buildApiUrl(`/api/anime/search?q=${encodeURIComponent(trimmed)}`),
            { signal: controller.signal }
          );
          if (!res.ok) {
            if (!controller.signal.aborted) setCatalogUnavailable(true);
            setOnlineResults([]);
            return;
          }
          const data = (await res.json()) as {
            results?: AnimeCatalogSearchResult[];
          };
          setOnlineResults((data.results ?? []).slice(0, 5));
        }
      } catch (err) {
        if (!controller.signal.aborted && (err as Error).name !== 'AbortError') {
          setCatalogUnavailable(true);
          setOnlineResults([]);
          setOnlineGameResults([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setOnlineLoading(false);
        }
      }
    }, 240);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, query, activeMediaType, onAddOnlineGame]);

  const actions = useMemo<SpotlightAction[]>(
    () => [
      {
        id: 'cmd-smart-pick',
        label:
          activeMediaType === 'anime'
            ? isPt
              ? 'O que assistir agora?'
              : 'What should I watch next?'
            : isPt
              ? 'O que jogar agora?'
              : 'What should I play next?',
        subtitle:
          activeMediaType === 'anime'
            ? isPt
              ? 'Escolhe um anime em andamento ou da sua lista'
              : 'Picks an in-progress or queued anime for you'
            : isPt
              ? 'Escolhe um jogo em andamento ou da sua lista'
              : 'Picks an in-progress or queued game for you',
        keywords: [
          'assistir',
          'recomendar',
          'sugestao',
          'watch',
          'play',
          'next',
          'aleatorio',
          'random',
          'jogar',
        ],
        category: 'quick',
        icon: <Sparkles className="h-4 w-4 text-[var(--accent)]" strokeWidth={1.9} />,
        onSelect: () => {
          closePalette();
          onOpenSmartRecommendation();
        },
      },
      {
        id: 'cmd-open-profile',
        label: isPt ? 'Ver perfil e marcos' : 'View profile & milestones',
        subtitle: isPt
          ? 'Conquistas, personagens favoritos e estatísticas'
          : 'Achievements, favorite characters and stats',
        keywords: ['perfil', 'profile', 'conquistas', 'marcos', 'personagens', 'stats'],
        category: 'navigation',
        icon: <UserIcon className="h-4 w-4" strokeWidth={1.9} />,
        onSelect: () => {
          closePalette();
          onOpenProfile();
        },
      },
      ...(onOpenRecap
        ? [
            {
              id: 'cmd-open-recap',
              label: 'REPLAY Recap',
              subtitle: isPt
                ? 'Cartão editorial anual e geral com exportação PNG HD'
                : 'Annual & all-time editorial summary with HD PNG export',
              keywords: [
                'recap',
                'retrospectiva',
                'resumo',
                'anual',
                'wrapped',
                'estatisticas',
                'export',
                'png',
              ],
              category: 'navigation' as const,
              icon: <BarChart3 className="h-4 w-4" strokeWidth={1.9} />,
              onSelect: () => {
                closePalette();
                onOpenRecap();
              },
            },
          ]
        : []),
      {
        id: 'cmd-visual-studio',
        label: isPt ? 'Personalizar wallpaper e foto' : 'Customize wallpaper & avatar',
        subtitle: isPt
          ? 'Buscar artes oficiais e avatares de animes'
          : 'Browse official anime wallpapers and avatars',
        keywords: ['wallpaper', 'papel de parede', 'foto', 'avatar', 'capa', 'visual'],
        category: 'appearance',
        icon: <ImageIcon className="h-4 w-4" strokeWidth={1.9} />,
        onSelect: () => {
          closePalette();
          onOpenVisualStudio();
        },
      },
      {
        id: 'cmd-in-drive',
        label: isPt ? 'Ir para No Drive' : 'Go to In Drive',
        subtitle: isPt
          ? 'Animes prontos para streaming direto'
          : 'Anime ready for direct streaming',
        keywords: ['drive', 'streaming', 'assistir', 'pasta', 'cloud', 'episodios'],
        category: 'navigation',
        icon: <Cloud className="h-4 w-4" strokeWidth={1.9} />,
        onSelect: () => {
          closePalette();
          onJumpToCollection('anime', 'drive');
        },
      },
      {
        id: 'cmd-favorites',
        label: isPt ? 'Ir para Favoritos' : 'Go to Favorites',
        subtitle:
          activeMediaType === 'anime'
            ? isPt
              ? 'Seus animes favoritos'
              : 'Your favorite anime'
            : isPt
              ? 'Seus jogos favoritos'
              : 'Your favorite games',
        keywords: ['favoritos', 'favorites', 'coracao', 'top', 'melhores'],
        category: 'navigation',
        icon: <Heart className="h-4 w-4" strokeWidth={1.9} />,
        onSelect: () => {
          closePalette();
          onJumpToCollection(activeMediaType, 'favorites');
        },
      },
      {
        id: 'cmd-new-anime',
        label: isPt ? 'Adicionar novo anime' : 'Add new anime',
        subtitle: isPt
          ? 'Pesquisar no MyAnimeList ou cadastrar manualmente'
          : 'Search MyAnimeList or add manually',
        keywords: ['novo', 'adicionar', 'anime', 'new', 'add', 'criar'],
        category: 'quick',
        icon: <Tv className="h-4 w-4" strokeWidth={1.9} />,
        onSelect: () => {
          closePalette();
          onOpenNewItem('anime');
        },
      },
      {
        id: 'cmd-new-game',
        label: isPt ? 'Adicionar novo jogo' : 'Add new game',
        subtitle: isPt
          ? 'Pesquisar na Steam ou cadastrar manualmente'
          : 'Search Steam or add manually',
        keywords: ['novo', 'adicionar', 'jogo', 'game', 'new', 'add', 'steam'],
        category: 'quick',
        icon: <Gamepad2 className="h-4 w-4" strokeWidth={1.9} />,
        onSelect: () => {
          closePalette();
          onOpenNewItem('game');
        },
      },
      {
        id: 'cmd-toggle-theme',
        label:
          theme === 'dark'
            ? isPt
              ? 'Alternar para modo claro'
              : 'Switch to Light Mode'
            : isPt
              ? 'Alternar para modo escuro'
              : 'Switch to Dark Mode',
        subtitle: isPt ? 'Aparência da interface' : 'Interface appearance',
        keywords: ['tema', 'theme', 'claro', 'escuro', 'light', 'dark', 'aparencia'],
        category: 'appearance',
        icon:
          theme === 'dark' ? (
            <Sun className="h-4 w-4" strokeWidth={1.9} />
          ) : (
            <Moon className="h-4 w-4" strokeWidth={1.9} />
          ),
        onSelect: () => {
          closePalette();
          onToggleTheme();
        },
      },
      {
        id: 'cmd-switch-profile',
        label: isPt ? 'Trocar perfil' : 'Switch profile',
        shortcut: formatPlatformShortcut({ key: 'P', mod: true, shift: true }),
        keywords: ['trocar', 'perfil', 'switch', 'conta', 'profile', 'usuarios'],
        category: 'navigation',
        icon: <Users className="h-4 w-4" strokeWidth={1.9} />,
        onSelect: () => {
          closePalette();
          onOpenProfileSwitcher();
        },
      },
      {
        id: 'cmd-preferences',
        label: isPt ? 'Preferências e Streaming' : 'Streaming & Preferences',
        keywords: ['preferencias', 'configuracoes', 'settings', 'drive', 'mal', 'sync'],
        category: 'navigation',
        icon: <SlidersHorizontal className="h-4 w-4" strokeWidth={1.9} />,
        onSelect: () => {
          closePalette();
          onOpenPreferences();
        },
      },
      {
        id: 'cmd-import-export',
        label: t.sidebar.importExport,
        keywords: ['importar', 'exportar', 'backup', 'json', 'mal', 'steam', 'xml'],
        category: 'quick',
        icon: <ArrowLeftRight className="h-4 w-4" strokeWidth={1.9} />,
        onSelect: () => {
          closePalette();
          onOpenImportExport();
        },
      },
      ...(onOpenSettings
        ? [
            {
              id: 'cmd-open-settings',
              label: isPt ? 'Ajustes do REPLAY' : 'REPLAY Settings',
              subtitle: isPt
                ? 'Aparência, densidade da grade, player e sincronização'
                : 'Appearance, grid density, player & sync',
              shortcut: formatPlatformShortcut({ key: ',', mod: true }),
              keywords: [
                'ajustes',
                'settings',
                'configuracoes',
                'preferencias',
                'densidade',
                'legenda',
                'player',
                'tema',
              ],
              category: 'navigation' as const,
              icon: <Settings className="h-4 w-4" strokeWidth={1.9} />,
              onSelect: () => {
                closePalette();
                onOpenSettings();
              },
            },
          ]
        : []),
      ...(onOpenKeyboardShortcuts
        ? [
            {
              id: 'cmd-keyboard-shortcuts',
              label: isPt ? 'Atalhos de teclado' : 'Keyboard Shortcuts',
              subtitle: isPt
                ? 'Ver todos os atalhos de navegação'
                : 'View all desktop navigation shortcuts',
              shortcut: '?',
              keywords: [
                'atalhos',
                'teclado',
                'shortcuts',
                'keyboard',
                'keys',
                'ajuda',
                'help',
              ],
              category: 'navigation' as const,
              icon: <Keyboard className="h-4 w-4" strokeWidth={1.9} />,
              onSelect: () => {
                closePalette();
                onOpenKeyboardShortcuts();
              },
            },
          ]
        : []),
    ],
    [
      activeMediaType,
      closePalette,
      isPt,
      onJumpToCollection,
      onOpenImportExport,
      onOpenKeyboardShortcuts,
      onOpenSettings,
      onOpenNewItem,
      onOpenPreferences,
      onOpenProfile,
      onOpenProfileSwitcher,
      onOpenRecap,
      onOpenSmartRecommendation,
      onOpenVisualStudio,
      onToggleTheme,
      t.sidebar.importExport,
      theme,
    ]
  );

  const localResults = useMemo(
    () =>
      buildUnifiedSearchResults({
        query,
        allItems,
        activeMediaType,
        favoriteCharacters,
        driveIndexSnapshot,
        driveMatchesByItemId,
        limits: { titles: 6, characters: 4, driveFolders: 4 },
      }),
    [
      query,
      allItems,
      activeMediaType,
      favoriteCharacters,
      driveIndexSnapshot,
      driveMatchesByItemId,
    ]
  );

  const filteredCommands = useMemo(
    () => filterSpotlightCommands(actions, query).slice(0, query.trim() ? 5 : 8),
    [actions, query]
  );

  const existingAnimeByMalId = useMemo(() => {
    const map = new Map<string, GameItem>();
    for (const item of allItems) {
      if (getItemMediaType(item) !== 'anime') continue;
      const malId = extractMalIdFromExternalId(item.externalId);
      if (malId) map.set(malId, item);
    }
    return map;
  }, [allItems]);

  const existingGameLookup = useMemo(() => {
    const byAppId = new Map<number, GameItem>();
    const byTitle = new Map<string, GameItem>();
    for (const item of allItems) {
      if (getItemMediaType(item) !== 'game') continue;
      const appId = extractSteamAppId(item.coverUrl);
      if (appId) byAppId.set(appId, item);
      byTitle.set(item.title.trim().toLowerCase(), item);
    }
    return { byAppId, byTitle };
  }, [allItems]);

  const flatEntries = useMemo<FlatSpotlightEntry[]>(() => {
    const list: FlatSpotlightEntry[] = [];
    for (const hit of localResults.titles) {
      list.push({ kind: 'hit', id: hit.id, hit });
    }
    for (const action of filteredCommands) {
      list.push({ kind: 'command', id: action.id, action });
    }
    for (const hit of localResults.characters) {
      list.push({ kind: 'hit', id: hit.id, hit });
    }
    for (const hit of localResults.driveFolders) {
      list.push({ kind: 'hit', id: hit.id, hit });
    }
    if (query.trim().length >= 3) {
      for (const result of onlineGameResults) {
        const existingItem =
          existingGameLookup.byAppId.get(result.appId) ??
          existingGameLookup.byTitle.get(result.title.trim().toLowerCase()) ??
          null;
        list.push({
          kind: 'online_game',
          id: `online-steam-${result.appId}`,
          result,
          existingItem,
        });
      }
      for (const result of onlineResults) {
        const existingItem =
          existingAnimeByMalId.get(String(result.malId)) ?? null;
        list.push({
          kind: 'online_anime',
          id: `online-mal-${result.malId}`,
          result,
          existingItem,
        });
      }
    }
    return list;
  }, [
    localResults.titles,
    localResults.characters,
    localResults.driveFolders,
    filteredCommands,
    onlineGameResults,
    onlineResults,
    existingGameLookup,
    existingAnimeByMalId,
    query,
  ]);

  useEffect(() => {
    setActiveIndex(0);
    pointerMovedRef.current = false;
  }, [query, flatEntries.length]);

  const handleHoverIndex = useCallback((idx: number) => {
    if (pointerMovedRef.current) {
      setActiveIndex(idx);
    }
  }, []);

  const executeEntry = useCallback(
    async (entry: FlatSpotlightEntry) => {
      if (entry.kind === 'hit') {
        closePalette();
        onSelectHit(entry.hit);
        return;
      }
      if (entry.kind === 'command') {
        entry.action.onSelect();
        return;
      }
      if (entry.kind === 'online_game') {
        if (entry.existingItem) {
          closePalette();
          onSelectHit({
            kind: 'title',
            id: `title-${entry.existingItem.id}`,
            item: entry.existingItem,
            mediaType: 'game',
            score: 100,
          });
          return;
        }
        if (!onAddOnlineGame || addingSteamAppId === entry.result.appId) return;
        setAddingSteamAppId(entry.result.appId);
        try {
          await onAddOnlineGame(entry.result);
          closePalette();
        } finally {
          setAddingSteamAppId(null);
        }
        return;
      }
      if (entry.existingItem) {
        closePalette();
        onSelectHit({
          kind: 'title',
          id: `title-${entry.existingItem.id}`,
          item: entry.existingItem,
          mediaType: 'anime',
          score: 100,
        });
        return;
      }
      if (addingMalId === entry.result.malId) return;
      setAddingMalId(entry.result.malId);
      try {
        await onAddOnlineAnime(entry.result);
        closePalette();
      } finally {
        setAddingMalId(null);
      }
    },
    [
      addingMalId,
      addingSteamAppId,
      closePalette,
      onAddOnlineAnime,
      onAddOnlineGame,
      onSelectHit,
    ]
  );

  // Scroll active keyboard option into view smoothly
  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(
      `[data-spotlight-index="${activeIndex}"]`
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  if (!open) return null;

  const trimmedQuery = query.trim();
  const hasAnyResults = flatEntries.length > 0;
  const showEmptyState =
    trimmedQuery.length >= 2 && !hasAnyResults && !onlineLoading;

  const findFlatIndex = (id: string) =>
    flatEntries.findIndex((entry) => entry.id === id);

  const activeDescendantId =
    flatEntries.length > 0 && activeIndex >= 0 && activeIndex < flatEntries.length
      ? `spotlight-opt-${activeIndex}`
      : undefined;

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={isPt ? 'Busca rápida Spotlight' : 'Spotlight Quick Search'}
      data-testid="spotlight-palette"
      data-spotlight-palette="true"
      className="fixed inset-0 z-[110] flex items-start justify-center px-4 pt-[10vh] sm:pt-[13vh]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          closePalette();
        }
      }}
    >
      {/* Calm macOS modal scrim */}
      <div
        aria-hidden="true"
        onClick={closePalette}
        className="fixed inset-0 bg-black/38 dark:bg-black/62 backdrop-blur-[6px]"
      />

      {/* Instant Liquid Glass Spotlight surface (zero entrance animation by design) */}
      <div className="replay-tahoe-sheet replay-glass-popover relative z-10 flex w-full max-w-[630px] flex-col overflow-hidden rounded-[22px]">
        {/* Search Input Row */}
        <div className="flex items-center gap-3 border-b border-[var(--border-hairline)] focus-within:border-b-[var(--accent)] px-4 py-4 transition-colors">
          <Search
            className="h-[19px] w-[19px] shrink-0 text-[var(--text-tertiary)]"
            strokeWidth={2}
          />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="replay-spotlight-listbox"
            aria-activedescendant={activeDescendantId}
            aria-autocomplete="list"
            data-testid="spotlight-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                closePalette();
                return;
              }
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (flatEntries.length > 0) {
                  setActiveIndex((prev) => (prev + 1) % flatEntries.length);
                }
                return;
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (flatEntries.length > 0) {
                  setActiveIndex(
                    (prev) =>
                      (prev - 1 + flatEntries.length) % flatEntries.length
                  );
                }
                return;
              }
              if (e.key === 'Enter') {
                const target = flatEntries[activeIndex];
                if (target) {
                  e.preventDefault();
                  void executeEntry(target);
                }
              }
            }}
            placeholder={
              isPt
                ? 'Buscar na biblioteca, personagens, comandos ou catálogo…'
                : 'Search library, characters, commands, or catalog…'
            }
            className="min-w-0 flex-1 bg-transparent text-[16px] font-normal text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none"
          />

          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              aria-label={t.toolbar.clearSearch}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--text-tertiary)]/20 text-[var(--text-secondary)] hover:bg-[var(--text-tertiary)]/30 hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              <X className="h-3.5 w-3.5" strokeWidth={2.2} />
            </button>
          )}

          <button
            type="button"
            onClick={closePalette}
            aria-label={isPt ? 'Fechar Spotlight' : 'Close Spotlight'}
            className="hidden sm:inline-flex h-6 items-center rounded-[6px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 text-[11px] font-medium text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            Esc
          </button>
        </div>

        {/* Screen-reader live count announcement */}
        <div role="status" aria-live="polite" className="sr-only">
          {trimmedQuery.length > 0
            ? isPt
              ? `${flatEntries.length} ${flatEntries.length === 1 ? 'resultado' : 'resultados'}`
              : `${flatEntries.length} ${flatEntries.length === 1 ? 'result' : 'results'}`
            : ''}
        </div>

        {/* Results List */}
        <div
          ref={listRef}
          id="replay-spotlight-listbox"
          role="listbox"
          aria-label={isPt ? 'Resultados da busca rápida' : 'Quick search results'}
          onPointerMove={() => {
            pointerMovedRef.current = true;
          }}
          className="replay-popover-scroll max-h-[min(62vh,470px)] overflow-y-auto overscroll-contain p-2 space-y-2"
        >
          {/* 1. Library Titles */}
          {localResults.titles.length > 0 && (
            <div>
              <div className="px-2.5 pb-1 text-[11px] font-semibold text-[var(--text-tertiary)]">
                {isPt ? 'Biblioteca' : 'Library'}
              </div>
              {localResults.titles.map((hit) => {
                const idx = findFlatIndex(hit.id);
                const active = idx === activeIndex;
                const hasDrive = driveMatchesByItemId.has(hit.item.id);
                const subtitleSource =
                  hit.mediaType === 'anime' &&
                  hit.item.developer &&
                  hit.item.platform.toLowerCase() === 'myanimelist'
                    ? hit.item.developer
                    : hit.item.platform;
                return (
                  <button
                    key={hit.id}
                    id={`spotlight-opt-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={active}
                    data-spotlight-index={idx}
                    data-testid={`spotlight-hit-${hit.id}`}
                    onMouseEnter={() => handleHoverIndex(idx)}
                    onClick={() =>
                      void executeEntry({ kind: 'hit', id: hit.id, hit })
                    }
                    className={cn(
                      'flex w-full items-center gap-3 rounded-[10px] px-2.5 py-2 text-left cursor-pointer',
                      active
                        ? 'bg-[var(--accent)] text-white'
                        : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                    )}
                  >
                    {hit.item.coverUrl ? (
                      <img
                        src={hit.item.coverUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="h-10 w-7 shrink-0 rounded-[5px] object-cover ring-1 ring-inset ring-[var(--cover-ring)]"
                      />
                    ) : (
                      <span
                        className={cn(
                          'flex h-10 w-7 shrink-0 items-center justify-center rounded-[5px]',
                          active
                            ? 'bg-white/20 text-white'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-tertiary)]'
                        )}
                      >
                        {hit.mediaType === 'anime' ? (
                          <Tv className="h-3.5 w-3.5" />
                        ) : (
                          <Gamepad2 className="h-3.5 w-3.5" />
                        )}
                      </span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium">
                        {hit.item.title}
                      </span>
                      <span
                        className={cn(
                          'block truncate text-[12px]',
                          active ? 'text-white/80' : 'text-[var(--text-secondary)]'
                        )}
                      >
                        {hit.mediaType === 'anime' ? t.media.anime : t.media.games}
                        {subtitleSource ? ` · ${subtitleSource}` : ''}
                        {hit.mediaType === 'anime' && hit.item.totalEpisodes
                          ? ` · ${hit.item.episodesWatched ?? 0}/${hit.item.totalEpisodes} ep`
                          : ''}
                      </span>
                    </span>
                    {hasDrive && (
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 pr-0.5 text-[11.5px] font-medium shrink-0',
                          active
                            ? 'text-white/90'
                            : 'text-[var(--text-secondary)]'
                        )}
                      >
                        <Cloud
                          className={cn(
                            'h-3.5 w-3.5',
                            active ? 'text-white' : 'text-[var(--accent)]'
                          )}
                        />
                        <span>Drive</span>
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* 2. Quick Actions */}
          {filteredCommands.length > 0 && (
            <div
              className={cn(
                localResults.titles.length > 0 &&
                  'border-t border-[var(--border-hairline)] pt-2'
              )}
            >
              <div className="px-2.5 pb-1 text-[11px] font-semibold text-[var(--text-tertiary)]">
                {isPt ? 'Ações rápidas' : 'Quick Actions'}
              </div>
              {filteredCommands.map((action) => {
                const idx = findFlatIndex(action.id);
                const active = idx === activeIndex;
                return (
                  <button
                    key={action.id}
                    id={`spotlight-opt-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={active}
                    data-spotlight-index={idx}
                    data-testid={`spotlight-${action.id}`}
                    onMouseEnter={() => handleHoverIndex(idx)}
                    onClick={() =>
                      void executeEntry({
                        kind: 'command',
                        id: action.id,
                        action,
                      })
                    }
                    className={cn(
                      'flex w-full items-center gap-3 rounded-[10px] px-2.5 py-2 text-left cursor-pointer',
                      active
                        ? 'bg-[var(--accent)] text-white'
                        : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                    )}
                  >
                    <span
                      className={cn(
                        'flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px]',
                        active
                          ? 'bg-white/20 text-white [&>svg]:text-white'
                          : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                      )}
                    >
                      {action.icon}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium">
                        {action.label}
                      </span>
                      {action.subtitle && (
                        <span
                          className={cn(
                            'block truncate text-[11.5px]',
                            active ? 'text-white/80' : 'text-[var(--text-secondary)]'
                          )}
                        >
                          {action.subtitle}
                        </span>
                      )}
                    </span>
                    {action.shortcut && (
                      <kbd
                        className={cn(
                          'rounded-[6px] border px-1.5 py-0.5 text-[11px] font-medium tabular-nums shrink-0',
                          active
                            ? 'border-white/25 bg-white/15 text-white'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-tertiary)]'
                        )}
                      >
                        {action.shortcut}
                      </kbd>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* 3. Favorite Characters */}
          {localResults.characters.length > 0 && (
            <div className="border-t border-[var(--border-hairline)] pt-2">
              <div className="px-2.5 pb-1 text-[11px] font-semibold text-[var(--text-tertiary)]">
                {isPt ? 'Personagens favoritos' : 'Favorite Characters'}
              </div>
              {localResults.characters.map((hit) => {
                const idx = findFlatIndex(hit.id);
                const active = idx === activeIndex;
                return (
                  <button
                    key={hit.id}
                    id={`spotlight-opt-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={active}
                    data-spotlight-index={idx}
                    onMouseEnter={() => handleHoverIndex(idx)}
                    onClick={() =>
                      void executeEntry({ kind: 'hit', id: hit.id, hit })
                    }
                    className={cn(
                      'flex w-full items-center gap-3 rounded-[10px] px-2.5 py-2 text-left cursor-pointer',
                      active
                        ? 'bg-[var(--accent)] text-white'
                        : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                    )}
                  >
                    <span className="relative flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--bg-subtle)] text-[var(--text-tertiary)] ring-1 ring-inset ring-[var(--cover-ring)]">
                      <UserIcon className="h-3.5 w-3.5" />
                      {hit.character.imageUrl && (
                        <img
                          src={hit.character.imageUrl}
                          alt=""
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            e.currentTarget.style.display = 'none';
                          }}
                          className="absolute inset-0 h-full w-full object-cover object-top"
                        />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium">
                        {hit.character.name}
                      </span>
                      {hit.character.animeTitle && (
                        <span
                          className={cn(
                            'block truncate text-[11.5px]',
                            active ? 'text-white/80' : 'text-[var(--text-secondary)]'
                          )}
                        >
                          {hit.character.animeTitle}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* 4. Indexed Google Drive Folders */}
          {localResults.driveFolders.length > 0 && (
            <div className="border-t border-[var(--border-hairline)] pt-2">
              <div className="px-2.5 pb-1 text-[11px] font-semibold text-[var(--text-tertiary)]">
                {isPt ? 'Pastas do Google Drive' : 'Google Drive Folders'}
              </div>
              {localResults.driveFolders.map((hit) => {
                const idx = findFlatIndex(hit.id);
                const active = idx === activeIndex;
                return (
                  <button
                    key={hit.id}
                    id={`spotlight-opt-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={active}
                    data-spotlight-index={idx}
                    onMouseEnter={() => handleHoverIndex(idx)}
                    onClick={() =>
                      void executeEntry({ kind: 'hit', id: hit.id, hit })
                    }
                    className={cn(
                      'flex w-full items-center gap-3 rounded-[10px] px-2.5 py-2 text-left cursor-pointer',
                      active
                        ? 'bg-[var(--accent)] text-white'
                        : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                    )}
                  >
                    <span
                      className={cn(
                        'flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px]',
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-[var(--bg-subtle)] text-[var(--accent)]'
                      )}
                    >
                      <Folder className="h-4 w-4" strokeWidth={1.9} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium">
                        {hit.folder.name}
                      </span>
                      <span
                        className={cn(
                          'block truncate text-[11.5px]',
                          active ? 'text-white/80' : 'text-[var(--text-secondary)]'
                        )}
                      >
                        {hit.matchedAnime
                          ? hit.matchedAnime.title
                          : isPt
                            ? 'Abrir coleção No Drive'
                            : 'Open In Drive collection'}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* 5. Live Online Catalog Discovery (Steam in Games mode, MyAnimeList in Anime mode) */}
          {trimmedQuery.length >= 3 &&
            (onlineLoading ||
              onlineGameResults.length > 0 ||
              onlineResults.length > 0) && (
            <div className="border-t border-[var(--border-hairline)] pt-2">
              <div className="flex items-center justify-between px-2.5 pb-1">
                <span className="text-[11px] font-semibold text-[var(--text-tertiary)]">
                  {activeMediaType === 'game' && onAddOnlineGame
                    ? isPt
                      ? 'Descobrir na Steam'
                      : 'Discover on Steam'
                    : isPt
                      ? 'Descobrir no catálogo'
                      : 'Discover in Catalog'}
                </span>
                {onlineLoading && (
                  <Loader2 className="h-3 w-3 animate-spin text-[var(--text-tertiary)]" />
                )}
              </div>

              {onlineLoading &&
              onlineGameResults.length === 0 &&
              onlineResults.length === 0 ? (
                <div className="space-y-1.5 px-2 py-1">
                  {[0, 1].map((row) => (
                    <div
                      key={row}
                      className="flex items-center gap-3 rounded-[11px] px-1 py-1.5 animate-pulse"
                    >
                      <div className="h-10 w-7 rounded-[5px] bg-[var(--bg-subtle)]" />
                      <div className="flex-1 space-y-1.5">
                        <div className="h-3.5 w-40 rounded bg-[var(--bg-subtle)]" />
                        <div className="h-2.5 w-24 rounded bg-[var(--bg-subtle)]" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : onlineGameResults.length > 0 ? (
                onlineGameResults.map((result) => {
                  const id = `online-steam-${result.appId}`;
                  const idx = findFlatIndex(id);
                  const active = idx === activeIndex;
                  const existingItem =
                    existingGameLookup.byAppId.get(result.appId) ??
                    existingGameLookup.byTitle.get(
                      result.title.trim().toLowerCase()
                    ) ??
                    null;
                  const isAdding = addingSteamAppId === result.appId;
                  return (
                    <button
                      key={id}
                      id={`spotlight-opt-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={active}
                      data-spotlight-index={idx}
                      data-testid={`spotlight-online-game-${result.appId}`}
                      onMouseEnter={() => handleHoverIndex(idx)}
                      onClick={() =>
                        void executeEntry({
                          kind: 'online_game',
                          id,
                          result,
                          existingItem,
                        })
                      }
                      className={cn(
                        'flex w-full items-center gap-3 rounded-[10px] px-2.5 py-2 text-left cursor-pointer',
                        active
                          ? 'bg-[var(--accent)] text-white'
                          : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                      )}
                    >
                      <span
                        className={cn(
                          'relative flex h-10 w-7 shrink-0 items-center justify-center overflow-hidden rounded-[5px] ring-1 ring-inset ring-[var(--cover-ring)]',
                          active
                            ? 'bg-white/20 text-white'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-tertiary)]'
                        )}
                      >
                        <Gamepad2 className="h-3.5 w-3.5" />
                        {(result.coverUrl || result.thumbnailUrl) && (
                          <img
                            src={result.coverUrl || result.thumbnailUrl}
                            alt=""
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              e.currentTarget.style.display = 'none';
                            }}
                            className="absolute inset-0 h-full w-full object-cover"
                          />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13.5px] font-medium">
                          {result.title}
                        </span>
                        <span
                          className={cn(
                            'block truncate text-[12px] tabular-nums',
                            active
                              ? 'text-white/80'
                              : 'text-[var(--text-secondary)]'
                          )}
                        >
                          Steam · App {result.appId}
                        </span>
                      </span>
                      {existingItem ? (
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 pr-0.5 text-[11.5px] font-medium shrink-0',
                            active
                              ? 'text-white/90'
                              : 'text-[var(--text-secondary)]'
                          )}
                        >
                          <Check
                            className={cn(
                              'h-3.5 w-3.5',
                              active ? 'text-white' : 'text-[var(--accent)]'
                            )}
                          />
                          <span>{isPt ? 'Na biblioteca' : 'In Library'}</span>
                        </span>
                      ) : (
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-semibold shrink-0',
                            active
                              ? 'bg-white/22 text-white'
                              : 'bg-[var(--accent)]/12 text-[var(--accent)]'
                          )}
                        >
                          {isAdding ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Plus className="h-3 w-3" strokeWidth={2.4} />
                          )}
                          <span>{isPt ? 'Adicionar' : 'Add'}</span>
                        </span>
                      )}
                    </button>
                  );
                })
              ) : (
                onlineResults.map((result) => {
                  const id = `online-mal-${result.malId}`;
                  const idx = findFlatIndex(id);
                  const active = idx === activeIndex;
                  const existingItem =
                    existingAnimeByMalId.get(String(result.malId)) ?? null;
                  const isAdding = addingMalId === result.malId;
                  return (
                    <button
                      key={id}
                      id={`spotlight-opt-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={active}
                      data-spotlight-index={idx}
                      data-testid={`spotlight-online-${result.malId}`}
                      onMouseEnter={() => handleHoverIndex(idx)}
                      onClick={() =>
                        void executeEntry({
                          kind: 'online_anime',
                          id,
                          result,
                          existingItem,
                        })
                      }
                      className={cn(
                        'flex w-full items-center gap-3 rounded-[10px] px-2.5 py-2 text-left cursor-pointer',
                        active
                          ? 'bg-[var(--accent)] text-white'
                          : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                      )}
                    >
                      <span
                        className={cn(
                          'relative flex h-10 w-7 shrink-0 items-center justify-center overflow-hidden rounded-[5px] ring-1 ring-inset ring-[var(--cover-ring)]',
                          active
                            ? 'bg-white/20 text-white'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-tertiary)]'
                        )}
                      >
                        <Tv className="h-3.5 w-3.5" />
                        {result.coverUrl && (
                          <img
                            src={result.coverUrl}
                            alt=""
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              e.currentTarget.style.display = 'none';
                            }}
                            className="absolute inset-0 h-full w-full object-cover"
                          />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13.5px] font-medium">
                          {result.title}
                        </span>
                        <span
                          className={cn(
                            'block truncate text-[12px] tabular-nums',
                            active ? 'text-white/80' : 'text-[var(--text-secondary)]'
                          )}
                        >
                          {[
                            result.studio || null,
                            result.releaseYear || null,
                            result.totalEpisodes
                              ? `${result.totalEpisodes} ep`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </span>
                      {existingItem ? (
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 pr-0.5 text-[11.5px] font-medium shrink-0',
                            active
                              ? 'text-white/90'
                              : 'text-[var(--text-secondary)]'
                          )}
                        >
                          <Check
                            className={cn(
                              'h-3.5 w-3.5',
                              active ? 'text-white' : 'text-[var(--accent)]'
                            )}
                          />
                          <span>{isPt ? 'Na biblioteca' : 'In Library'}</span>
                        </span>
                      ) : (
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-semibold shrink-0',
                            active
                              ? 'bg-white/22 text-white'
                              : 'bg-[var(--accent)]/12 text-[var(--accent)]'
                          )}
                        >
                          {isAdding ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Plus className="h-3 w-3" strokeWidth={2.4} />
                          )}
                          <span>{isPt ? 'Adicionar' : 'Add'}</span>
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          )}

          {catalogUnavailable && (
            <p role="status" className="px-4 py-3 text-[13px] text-[var(--text-secondary)]">
              {isPt ? 'Catálogo indisponível. Pesquisando apenas na sua biblioteca.'
                : locale === 'ja' ? 'カタログを利用できないため、ライブラリ内のみを検索しています。'
                : 'Catalog unavailable. Showing local results only.'}
            </p>
          )}
          {showEmptyState && !catalogUnavailable && (
            <div className="px-4 py-10 text-center">
              <p className="text-[13.5px] font-medium text-[var(--text-primary)]">
                {isPt
                  ? `Nenhum resultado para "${trimmedQuery}"`
                  : `No results for "${trimmedQuery}"`}
              </p>
              <p className="mt-1 text-[12px] text-[var(--text-tertiary)]">
                {isPt
                  ? 'Tente outro termo ou pressione Esc para fechar.'
                  : 'Try another query or press Esc to close.'}
              </p>
            </div>
          )}
        </div>

        {/* Quiet macOS Keyboard Hints Footer */}
        <div
          data-scrolled="true"
          className="replay-sheet-chrome-bottom hidden sm:flex items-center justify-between px-4 py-2 text-[11px] text-[var(--text-tertiary)]"
        >
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1 py-0.5 text-[10px]">
                ↑↓
              </kbd>
              <span>{isPt ? 'navegar' : 'navigate'}</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="inline-flex items-center rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1 py-0.5 text-[10px]">
                <CornerDownLeft className="h-2.5 w-2.5" />
              </kbd>
              <span>{isPt ? 'selecionar' : 'select'}</span>
            </span>
          </div>
          <span>REPLAY Spotlight</span>
        </div>
      </div>
    </div>
  );
}

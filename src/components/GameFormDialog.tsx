import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  Heart,
  Loader2,
  Search,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/src/components/ui/dialog';
import { Button } from '@/src/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/src/components/ui/select';
import { GameCover } from '@/src/components/GameCover';
import { buildApiUrl } from '@/src/lib/api';
import {
  ANIME_GENRES,
  ANIME_PLATFORMS,
  COVER_PRESETS,
  GAME_STATUS_LIST,
  GENRES,
  PLATFORMS,
  validateGameInput,
  type AnimeCatalogSearchResult,
  type CatalogGameDetails,
  type CatalogSearchResult,
  type GameFormInput,
  type GameItem,
  type GameStatus,
  type GameValidationErrors,
  type MediaType,
} from '@/src/lib/games-logic';
import {
  APPLE_EASE,
  APPLE_SPRING_SNAPPY,
  APPLE_TRANSITION_FAST,
} from '@/src/lib/motion';
import { useI18n } from '@/src/hooks/useI18n';
import { interpolate, translateGenre } from '@/src/lib/i18n';
import { cn } from '@/src/lib/utils';

interface GameFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingGame: GameItem | null;
  initialPreset?: Partial<GameFormInput> | null;
  defaultMediaType?: MediaType;
  onSubmit: (input: GameFormInput) => Promise<void>;
}

type SheetMode = 'search' | 'details';

const QUICK_SEARCH_SUGGESTIONS = [
  'Elden Ring',
  'Cyberpunk 2077',
  'Hollow Knight',
  'Portal 2',
];

const QUICK_ANIME_SUGGESTIONS = [
  'Frieren',
  'Steins;Gate',
  'Cowboy Bebop',
  'Mob Psycho 100',
];

const DEFAULT_FORM: GameFormInput = {
  title: '',
  developer: '',
  platform: 'PC',
  genre: 'RPG',
  releaseYear: new Date().getFullYear(),
  status: 'wishlist',
  rating: null,
  hoursPlayed: 0,
  isFavorite: false,
  coverUrl: 'sleeve:indigo',
  accentTone: 'indigo',
  summary: '',
  notes: '',
  mediaType: 'game',
  episodesWatched: 0,
  totalEpisodes: null,
  externalId: null,
};

export function GameFormDialog({
  open,
  onOpenChange,
  editingGame,
  initialPreset,
  defaultMediaType = 'game',
  onSubmit,
}: GameFormDialogProps) {
  const { t, locale } = useI18n();
  const reduceMotion = useReducedMotion();
  const tabId = React.useId();
  const searchTab = useRef<HTMLButtonElement>(null);
  const detailsTab = useRef<HTMLButtonElement>(null);
  const [mode, setMode] = useState<SheetMode>('search');
  const [form, setForm] = useState<GameFormInput>(DEFAULT_FORM);
  const [errors, setErrors] = useState<GameValidationErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [showMoreDetails, setShowMoreDetails] = useState(false);
  const [selectedFromSteam, setSelectedFromSteam] = useState(false);

  // Live Steam / Tenrai (MyAnimeList) real catalog search state
  const [catalogQuery, setCatalogQuery] = useState('');
  const [catalogResults, setCatalogResults] = useState<CatalogSearchResult[]>([]);
  const [animeResults, setAnimeResults] = useState<AnimeCatalogSearchResult[]>([]);
  const [searchingCatalog, setSearchingCatalog] = useState(false);
  const [loadingDetailsId, setLoadingDetailsId] = useState<number | null>(null);
  const [catalogMessage, setCatalogMessage] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const isAnime = form.mediaType === 'anime';

  useEffect(() => {
    if (!open) return;
    if (editingGame) {
      setForm({
        title: editingGame.title,
        developer: editingGame.developer,
        platform: editingGame.platform,
        genre: editingGame.genre,
        releaseYear: editingGame.releaseYear,
        status: editingGame.status,
        rating: editingGame.rating,
        hoursPlayed: editingGame.hoursPlayed,
        isFavorite: editingGame.isFavorite,
        coverUrl: editingGame.coverUrl,
        accentTone: editingGame.accentTone,
        summary: editingGame.summary,
        notes: editingGame.notes,
        mediaType: editingGame.mediaType ?? 'game',
        episodesWatched: editingGame.episodesWatched ?? 0,
        totalEpisodes: editingGame.totalEpisodes ?? null,
        externalId: editingGame.externalId ?? null,
      });
      setMode('details');
      setShowMoreDetails(false);
      setSelectedFromSteam(false);
    } else {
      const targetMedia = initialPreset?.mediaType ?? defaultMediaType;
      const baseDefaults: GameFormInput =
        targetMedia === 'anime'
          ? {
              ...DEFAULT_FORM,
              mediaType: 'anime',
              platform: 'Crunchyroll',
              genre: 'Fantasia',
            }
          : DEFAULT_FORM;
      setForm(initialPreset ? { ...baseDefaults, ...initialPreset } : baseDefaults);
      setMode('search');
      setShowMoreDetails(false);
      setSelectedFromSteam(false);
    }
    setErrors({});
    setSubmitError(null);
    setCatalogQuery('');
    setCatalogResults([]);
    setAnimeResults([]);
    setCatalogMessage(null);
    setLoadingDetailsId(null);
  }, [open, editingGame, initialPreset, defaultMediaType]);

  useEffect(() => {
    if (!open) return;
    const trimmed = catalogQuery.trim();
    if (trimmed.length < 2) {
      setCatalogResults([]);
      setAnimeResults([]);
      setCatalogMessage(null);
      setSearchingCatalog(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearchingCatalog(true);
      setCatalogMessage(null);
      try {
        if (isAnime) {
          const res = await fetch(
            buildApiUrl(`/api/anime/search?q=${encodeURIComponent(trimmed)}`),
            { signal: controller.signal }
          );
          if (!res.ok) throw new Error(t.gameForm.catalogSearchError);
          const data = (await res.json()) as {
            results?: AnimeCatalogSearchResult[];
          };
          const items = data.results ?? [];
          setAnimeResults(items);
          setCatalogResults([]);
          if (items.length === 0) {
            setCatalogMessage(t.gameForm.emptyAnimeCatalog);
          }
        } else {
          const res = await fetch(
            buildApiUrl(`/api/catalog/search?q=${encodeURIComponent(trimmed)}`),
            { signal: controller.signal }
          );
          if (!res.ok) throw new Error(t.gameForm.catalogSearchError);
          const data = (await res.json()) as { results?: CatalogSearchResult[] };
          const items = data.results ?? [];
          setCatalogResults(items);
          setAnimeResults([]);
          if (items.length === 0) {
            setCatalogMessage(t.gameForm.emptySteamCatalog);
          }
        }
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setCatalogMessage(t.gameForm.catalogUnavailable);
        }
      } finally {
        setSearchingCatalog(false);
      }
    }, 260);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [catalogQuery, open, isAnime, t]);

  const handleSelectAnimeResult = (result: AnimeCatalogSearchResult) => {
    setErrors((prev) => ({ ...prev, title: undefined, developer: undefined }));
    setForm((prev) => ({
      ...prev,
      mediaType: 'anime',
      title: result.title,
      developer: result.studio || prev.developer,
      genre: result.genre || prev.genre,
      releaseYear: result.releaseYear || prev.releaseYear,
      summary: result.summary || prev.summary,
      coverUrl: result.coverUrl || prev.coverUrl,
      totalEpisodes: result.totalEpisodes,
      externalId: `mal:${result.malId}`,
    }));
    setCatalogQuery('');
    setAnimeResults([]);
    setSelectedFromSteam(true);
    setMode('details');
  };

  const handleSelectCatalogGame = async (result: CatalogSearchResult) => {
    setLoadingDetailsId(result.appId);
    setErrors((prev) => ({ ...prev, title: undefined, developer: undefined }));

    setForm((prev) => ({
      ...prev,
      title: result.title,
      coverUrl: result.coverUrl,
    }));

    try {
      const res = await fetch(
        buildApiUrl(`/api/catalog/details/${result.appId}`)
      );
      if (res.ok) {
        const data = (await res.json()) as { details?: CatalogGameDetails };
        if (data.details) {
          const d = data.details;
          setForm((prev) => ({
            ...prev,
            title: d.title || prev.title,
            developer: d.developer || prev.developer,
            genre: d.genre || prev.genre,
            releaseYear: d.releaseYear || prev.releaseYear,
            summary: d.summary || prev.summary,
            coverUrl: d.coverUrl || prev.coverUrl,
          }));
        }
      }
    } finally {
      setLoadingDetailsId(null);
      setCatalogQuery('');
      setCatalogResults([]);
      setSelectedFromSteam(true);
      setMode('details');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateGameInput(form);
    if (Object.keys(validation).length > 0) {
      setErrors(validation);
      setMode('details');
      if (validation.releaseYear || validation.hoursPlayed || validation.coverUrl) {
        setShowMoreDetails(true);
      }
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      await onSubmit(form);
      onOpenChange(false);
    } catch (err: unknown) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : t.gameForm.saveErrorFallback
      );
    } finally {
      setSubmitting(false);
    }
  };

  const hasExtraInfo =
    Boolean(form.summary.trim()) ||
    Boolean(form.notes.trim()) ||
    form.hoursPlayed > 0;

  const inputBaseClass =
    'h-10 sm:h-9 w-full rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 text-[16px] sm:text-[13.5px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] transition-colors hover:border-[var(--border-strong)] focus:bg-[var(--bg-surface)] focus:border-[var(--accent)]';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent flush className="sm:max-w-[520px]">
        {/* Sticky Apple Sheet Header */}
        <div className="shrink-0 border-b border-[var(--border-hairline)] px-5 pt-2 pb-4 sm:px-6 sm:pt-5 space-y-3.5">
          <DialogHeader>
            <DialogTitle>
              {editingGame
                ? isAnime
                  ? t.gameForm.titleEditAnime
                  : t.gameForm.titleEditGame
                : isAnime
                  ? t.gameForm.titleAddAnime
                  : t.gameForm.titleAddGame}
            </DialogTitle>
            <DialogDescription>
              {editingGame
                ? t.gameForm.descEdit
                : mode === 'search'
                  ? isAnime
                    ? t.gameForm.descSearchAnime
                    : t.gameForm.descSearchGame
                  : t.gameForm.descDetails}
            </DialogDescription>
          </DialogHeader>

          {/* Apple Segmented Control: Search | Details (GPU-only sliding thumb) */}
          <div
            role="tablist"
            aria-label={t.gameForm.modeTablistAria}
            className="relative grid grid-cols-2 rounded-[11px] bg-[var(--bg-subtle)] p-1 border border-[var(--border-hairline)]"
          >
            <span
              aria-hidden="true"
              className={cn(
                'pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-[8px] bg-[var(--bg-surface)] shadow-[0_1px_3px_rgba(0,0,0,0.08)] transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]',
                mode === 'details' ? 'translate-x-full' : 'translate-x-0'
              )}
            />
            {(
              [
                {
                  id: 'search',
                  label: editingGame
                    ? t.gameForm.tabSearchCover
                    : isAnime
                      ? t.gameForm.tabSearchAnime
                      : t.gameForm.tabSearchSteam,
                },
                {
                  id: 'details',
                  label: editingGame
                    ? t.gameForm.tabDetailsEdit
                    : t.gameForm.tabDetailsNew,
                },
              ] as const
            ).map((tab) => {
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  ref={tab.id === 'search' ? searchTab : detailsTab}
                  id={`${tabId}-${tab.id}`}
                  aria-controls={`${tabId}-panel`}
                  aria-selected={active}
                  tabIndex={active ? 0 : -1}
                  onKeyDown={(event) => {
                    const { key } = event;
                    if (event.altKey || event.ctrlKey || event.metaKey) return;
                    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) return;
                    event.preventDefault();
                    const toSearch = key === 'Home' || (key !== 'End' && tab.id === 'details');
                    setMode(toSearch ? 'search' : 'details');
                    (toSearch ? searchTab : detailsTab).current?.focus();
                  }}
                  onClick={() => setMode(tab.id)}
                  className={cn(
                    'relative z-10 h-8 rounded-[8px] text-[13px] font-medium transition-colors cursor-pointer',
                    active
                      ? 'text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  )}
                >
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Sheet Body */}
        <div
          id={`${tabId}-panel`}
          role="tabpanel"
          aria-labelledby={`${tabId}-${mode}`}
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6"
        >
          {mode === 'search' ? (
            <motion.div
              key="sheet-mode-search"
              initial={reduceMotion ? false : { opacity: 0.8 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.14, ease: APPLE_EASE }}
              className="space-y-4"
            >
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-tertiary)]"
                    strokeWidth={1.9}
                  />
                  <input
                    ref={searchInputRef}
                    id="catalog-search-input"
                    type="search"
                    value={catalogQuery}
                    onChange={(e) => setCatalogQuery(e.target.value)}
                    placeholder={
                      isAnime
                        ? t.gameForm.searchAnimePlaceholder
                        : t.gameForm.searchGamePlaceholder
                    }
                    aria-label={
                      isAnime
                        ? t.gameForm.searchAnimeAria
                        : t.gameForm.searchGameAria
                    }
                    className="h-11 w-full rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] pl-10 pr-10 text-[16px] sm:text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] transition-colors hover:border-[var(--border-strong)] focus:bg-[var(--bg-surface)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/25 focus-visible:outline-none"
                  />
                  {searchingCatalog ? (
                    <Loader2 className="absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-[var(--text-tertiary)]" />
                  ) : catalogQuery ? (
                    <button
                      type="button"
                      onClick={() => setCatalogQuery('')}
                      aria-label={t.gameForm.clearSearchAria}
                      className="absolute right-3 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full bg-[var(--text-tertiary)]/20 text-[var(--text-secondary)] hover:bg-[var(--text-tertiary)]/30 hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                    >
                      <X className="h-3 w-3" strokeWidth={2.3} />
                    </button>
                  ) : null}
                </div>

                {isAnime && animeResults.length > 0 ? (
                  <ul
                    role="listbox"
                    aria-label={t.gameForm.resultsAnimeAria}
                    className="divide-y divide-[var(--border-hairline)] overflow-hidden rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45"
                  >
                    {animeResults.map((item) => (
                      <li key={item.malId}>
                        <button
                          type="button"
                          onClick={() => handleSelectAnimeResult(item)}
                          className="flex w-full items-center gap-3.5 px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--bg-hover)] active:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <img
                            src={item.thumbnailUrl}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="h-12 w-9 shrink-0 rounded-md object-cover bg-[var(--bg-subtle)] ring-1 ring-inset ring-[var(--cover-ring)]"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[14px] font-medium text-[var(--text-primary)]">
                              {item.title}
                            </p>
                            <p className="truncate text-[12px] text-[var(--text-tertiary)] tabular-nums">
                              {item.studio} · {item.releaseYear}
                              {item.totalEpisodes ? ` · ${item.totalEpisodes} ${t.media.episodesShort}` : ''}
                              {item.score ? ` · ★ ${item.score}` : ''}
                            </p>
                          </div>
                          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-active)] px-2.5 py-1 text-[12px] font-medium text-[var(--accent)] shrink-0">
                            {t.gameForm.chooseAction}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : !isAnime && catalogResults.length > 0 ? (
                  <ul
                    role="listbox"
                    aria-label={t.gameForm.resultsSteamAria}
                    className="divide-y divide-[var(--border-hairline)] overflow-hidden rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45"
                  >
                    {catalogResults.map((item) => (
                      <li key={item.appId}>
                        <button
                          type="button"
                          onClick={() => void handleSelectCatalogGame(item)}
                          className="flex w-full items-center gap-3.5 px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--bg-hover)] active:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <img
                            src={item.thumbnailUrl}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="h-10 w-[72px] shrink-0 rounded-lg object-cover bg-[var(--bg-subtle)] ring-1 ring-inset ring-[var(--cover-ring)]"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[14px] font-medium text-[var(--text-primary)]">
                              {item.title}
                            </p>
                            <p className="text-[12px] text-[var(--text-tertiary)]">
                              {t.gameForm.officialSteamCover}
                            </p>
                          </div>
                          {loadingDetailsId === item.appId ? (
                            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--accent)]" />
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-active)] px-2.5 py-1 text-[12px] font-medium text-[var(--accent)] shrink-0">
                              {t.gameForm.chooseAction}
                            </span>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : catalogMessage ? (
                  <div className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 px-4 py-6 text-center space-y-2">
                    <p className="text-[13.5px] text-[var(--text-secondary)]">
                      {catalogMessage}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        if (catalogQuery.trim() && !form.title) {
                          setForm((prev) => ({
                            ...prev,
                            title: catalogQuery.trim(),
                          }));
                        }
                        setMode('details');
                      }}
                      className="inline-flex items-center gap-1 text-[13px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                    >
                      <span>
                        {interpolate(t.gameForm.addManuallyPrompt, {
                          query: catalogQuery.trim(),
                        })}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/35 px-4 py-6 text-center space-y-4">
                    <div className="space-y-1">
                      <p className="text-[14px] font-medium text-[var(--text-primary)]">
                        {t.gameForm.autoFillTitle}
                      </p>
                      <p className="mx-auto max-w-[34ch] text-[13px] leading-relaxed text-[var(--text-secondary)]">
                        {isAnime
                          ? t.gameForm.autoFillAnimeHint
                          : t.gameForm.autoFillGameHint}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-center gap-1.5">
                      {(isAnime
                        ? QUICK_ANIME_SUGGESTIONS
                        : QUICK_SEARCH_SUGGESTIONS
                      ).map((suggestion) => (
                        <button
                          key={suggestion}
                          type="button"
                          onClick={() => {
                            setCatalogQuery(suggestion);
                            searchInputRef.current?.focus();
                          }}
                          className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          {suggestion}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
            </motion.div>
          ) : (
            <motion.form
              id="replay-game-form"
              key="sheet-mode-details"
              initial={reduceMotion ? false : { opacity: 0.8 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.14, ease: APPLE_EASE }}
              onSubmit={handleSubmit}
              noValidate
              className="space-y-5"
            >
                {submitError && (
                  <div
                    role="alert"
                    className="rounded-xl border border-[var(--danger)]/25 bg-[var(--danger)]/10 px-3.5 py-2.5 text-[13px] text-[var(--danger)]"
                  >
                    {submitError}
                  </div>
                )}

                {selectedFromSteam && !editingGame && (
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--bg-active)] px-3.5 py-2 text-[12.5px] text-[var(--accent)]">
                    <span className="inline-flex items-center gap-1.5 font-medium truncate">
                      <Sparkles className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">
                        {isAnime
                          ? t.gameForm.filledFromMal
                          : t.gameForm.filledFromSteam}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setMode('search')}
                      className="shrink-0 font-medium underline underline-offset-2 cursor-pointer"
                    >
                      {t.gameForm.changeSelection}
                    </button>
                  </div>
                )}

                {/* 1. Hero Identity: Cover Preview + Title & Developer */}
                <div className="flex items-start gap-4">
                  <div className="w-[80px] sm:w-[88px] shrink-0">
                    <GameCover
                      title={
                        form.title ||
                        (isAnime
                          ? t.gameForm.newAnimeFallback
                          : t.gameForm.newGameFallback)
                      }
                      developer={form.developer || 'REPLAY'}
                      releaseYear={form.releaseYear}
                      coverUrl={form.coverUrl}
                      accentTone={form.accentTone}
                      compact
                      className="rounded-[10px] shadow-[0_6px_18px_rgba(0,0,0,0.14)]"
                    />
                  </div>

                  <div className="min-w-0 flex-1 space-y-3">
                    <div className="space-y-1">
                      <label
                        htmlFor="game-title-input"
                        className="block text-[12px] font-medium text-[var(--text-secondary)]"
                      >
                        {isAnime
                          ? t.gameForm.titleLabelAnime
                          : t.gameForm.titleLabelGame}
                      </label>
                      <input
                        id="game-title-input"
                        type="text"
                        value={form.title}
                        onChange={(e) => {
                          setForm((prev) => ({
                            ...prev,
                            title: e.target.value,
                          }));
                          if (errors.title)
                            setErrors((prev) => ({ ...prev, title: undefined }));
                        }}
                        placeholder={
                          isAnime
                            ? t.gameForm.titlePlaceholderAnime
                            : t.gameForm.titlePlaceholderGame
                        }
                        aria-invalid={Boolean(errors.title)}
                        className={inputBaseClass}
                      />
                      {errors.title && (
                        <p className="text-[12px] text-[var(--danger)]">
                          {errors.title}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor="game-developer-input"
                        className="block text-[12px] font-medium text-[var(--text-secondary)]"
                      >
                        {isAnime
                          ? t.gameForm.developerLabelAnime
                          : t.gameForm.developerLabelGame}
                      </label>
                      <input
                        id="game-developer-input"
                        type="text"
                        value={form.developer}
                        onChange={(e) => {
                          setForm((prev) => ({
                            ...prev,
                            developer: e.target.value,
                          }));
                          if (errors.developer)
                            setErrors((prev) => ({
                              ...prev,
                              developer: undefined,
                            }));
                        }}
                        placeholder={
                          isAnime
                            ? t.gameForm.developerPlaceholderAnime
                            : t.gameForm.developerPlaceholderGame
                        }
                        aria-invalid={Boolean(errors.developer)}
                        className={inputBaseClass}
                      />
                      {errors.developer && (
                        <p className="text-[12px] text-[var(--danger)]">
                          {errors.developer}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* 2. Apple Grouped Inset List: Core Library Organization */}
                <div className="space-y-1.5">
                  <p className="px-1 text-[11.5px] font-semibold text-[var(--text-tertiary)]">
                    {t.gameForm.inYourLibrary}
                  </p>
                  <div className="divide-y divide-[var(--border-hairline)] rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40">
                    {/* Status Row */}
                    <div className="flex items-center justify-between gap-4 px-3.5 py-2.5">
                      <label
                        htmlFor="game-status-select"
                        className="text-[13.5px] font-medium text-[var(--text-primary)]"
                      >
                        {t.gameForm.statusLabel}
                      </label>
                      <div className="w-[178px] sm:w-[196px]">
                        <Select
                          value={form.status}
                          onValueChange={(value) =>
                            setForm((prev) => ({
                              ...prev,
                              status: value as GameStatus,
                            }))
                          }
                        >
                          <SelectTrigger
                            id="game-status-select"
                            className="bg-[var(--bg-surface)]"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {GAME_STATUS_LIST.map((status) => (
                              <SelectItem key={status} value={status}>
                                {(isAnime ? t.animeStatuses : t.statuses)[status].label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    {/* Platform Row */}
                    <div className="flex items-center justify-between gap-4 px-3.5 py-2.5">
                      <label
                        htmlFor="game-platform-select"
                        className="text-[13.5px] font-medium text-[var(--text-primary)]"
                      >
                        {isAnime
                          ? t.gameForm.platformLabelAnime
                          : t.gameForm.platformLabelGame}
                      </label>
                      <div className="w-[178px] sm:w-[196px]">
                        <Select
                          value={form.platform}
                          onValueChange={(value) =>
                            setForm((prev) => ({ ...prev, platform: value }))
                          }
                        >
                          <SelectTrigger
                            id="game-platform-select"
                            className="bg-[var(--bg-surface)]"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {(isAnime ? ANIME_PLATFORMS : PLATFORMS).map((platform) => (
                              <SelectItem key={platform} value={platform}>
                                {platform}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    {/* Genre Row */}
                    <div className="flex items-center justify-between gap-4 px-3.5 py-2.5">
                      <label
                        htmlFor="game-genre-select"
                        className="text-[13.5px] font-medium text-[var(--text-primary)]"
                      >
                        {t.gameForm.genreLabel}
                      </label>
                      <div className="w-[178px] sm:w-[196px]">
                        <Select
                          value={form.genre}
                          onValueChange={(value) =>
                            setForm((prev) => ({ ...prev, genre: value }))
                          }
                        >
                          <SelectTrigger
                            id="game-genre-select"
                            className="bg-[var(--bg-surface)]"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {(isAnime ? ANIME_GENRES : GENRES).map((genre) => (
                              <SelectItem key={genre} value={genre}>
                                {translateGenre(genre, locale)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    {/* Rating & Favorite Row */}
                    <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                      <div className="flex items-center gap-0.5">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <motion.button
                            key={star}
                            type="button"
                            whileTap={{ scale: 0.86 }}
                            transition={APPLE_SPRING_SNAPPY}
                            onClick={() =>
                              setForm((prev) => ({
                                ...prev,
                                rating: prev.rating === star ? null : star,
                              }))
                            }
                            aria-label={interpolate(t.gameForm.starsAria, {
                              count: star,
                            })}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer"
                          >
                            <Star
                              className={cn(
                                'h-[18px] w-[18px] transition-colors',
                                (form.rating ?? 0) >= star
                                  ? 'fill-[var(--favorite)] text-[var(--favorite)]'
                                  : 'text-[var(--text-tertiary)]'
                              )}
                              strokeWidth={1.7}
                            />
                          </motion.button>
                        ))}
                      </div>

                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.94 }}
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            isFavorite: !prev.isFavorite,
                          }))
                        }
                        aria-pressed={form.isFavorite}
                        className={cn(
                          'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-medium transition-colors cursor-pointer shrink-0',
                          form.isFavorite
                            ? 'border-[var(--danger)]/35 bg-[var(--danger)]/10 text-[var(--danger)]'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        )}
                      >
                        <Heart
                          className={cn(
                            'h-3.5 w-3.5',
                            form.isFavorite && 'fill-current'
                          )}
                        />
                        <span>{t.gameForm.favoriteLabel}</span>
                      </motion.button>
                    </div>
                  </div>
                </div>

                {/* 3. Progressive Disclosure: Optional Secondary Fields */}
                <div className="overflow-hidden rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/30">
                  <button
                    type="button"
                    aria-expanded={showMoreDetails}
                    onClick={() => setShowMoreDetails((prev) => !prev)}
                    className="flex w-full items-center justify-between gap-3 px-3.5 py-3 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-medium text-[var(--text-primary)]">
                        {t.gameForm.moreDetailsTitle}
                      </p>
                      <p className="truncate text-[12px] text-[var(--text-tertiary)]">
                        {hasExtraInfo
                          ? t.gameForm.moreDetailsFilled
                          : t.gameForm.moreDetailsOptional}
                      </p>
                    </div>
                    <ChevronDown
                      className={cn(
                        'h-4 w-4 shrink-0 text-[var(--text-secondary)] transition-transform duration-200',
                        showMoreDetails && 'rotate-180'
                      )}
                    />
                  </button>

                  <AnimatePresence initial={false}>
                    {showMoreDetails && (
                      <motion.div
                        key="optional-fields"
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={APPLE_TRANSITION_FAST}
                        className="overflow-hidden"
                      >
                        <div className="space-y-4 border-t border-[var(--border-hairline)] px-3.5 py-4">
                          {/* Year & Hours */}
                          <div className="grid grid-cols-2 gap-3">
                            <div className="space-y-1">
                              <label
                                htmlFor="game-year-input"
                                className="block text-[12px] font-medium text-[var(--text-secondary)]"
                              >
                                {t.gameForm.releaseYearLabel}
                              </label>
                              <input
                                id="game-year-input"
                                type="number"
                                min={1970}
                                max={2032}
                                value={form.releaseYear}
                                onChange={(e) =>
                                  setForm((prev) => ({
                                    ...prev,
                                    releaseYear: Number(e.target.value),
                                  }))
                                }
                                className={cn(inputBaseClass, 'tabular-nums')}
                              />
                              {errors.releaseYear && (
                                <p className="text-[12px] text-[var(--danger)]">
                                  {errors.releaseYear}
                                </p>
                              )}
                            </div>

                            {isAnime ? (
                              <div className="grid grid-cols-2 gap-2">
                                <div className="space-y-1">
                                  <label
                                    htmlFor="anime-ep-watched-input"
                                    className="block text-[12px] font-medium text-[var(--text-secondary)]"
                                  >
                                    {t.gameForm.episodesWatchedLabel}
                                  </label>
                                  <input
                                    id="anime-ep-watched-input"
                                    type="number"
                                    min={0}
                                    max={99999}
                                    value={form.episodesWatched ?? 0}
                                    onChange={(e) =>
                                      setForm((prev) => ({
                                        ...prev,
                                        episodesWatched: Math.max(
                                          0,
                                          Number(e.target.value) || 0
                                        ),
                                      }))
                                    }
                                    className={cn(inputBaseClass, 'tabular-nums')}
                                  />
                                </div>
                                <div className="space-y-1">
                                  <label
                                    htmlFor="anime-ep-total-input"
                                    className="block text-[12px] font-medium text-[var(--text-secondary)]"
                                  >
                                    {t.gameForm.totalEpisodesLabel}
                                  </label>
                                  <input
                                    id="anime-ep-total-input"
                                    type="number"
                                    min={1}
                                    max={99999}
                                    value={form.totalEpisodes ?? ''}
                                    onChange={(e) => {
                                      const val = e.target.value.trim();
                                      setForm((prev) => ({
                                        ...prev,
                                        totalEpisodes: val
                                          ? Math.max(1, Number(val) || 1)
                                          : null,
                                      }));
                                    }}
                                    placeholder="24"
                                    className={cn(inputBaseClass, 'tabular-nums')}
                                  />
                                </div>
                              </div>
                            ) : (
                              <div className="space-y-1">
                                <label
                                  htmlFor="game-hours-input"
                                  className="block text-[12px] font-medium text-[var(--text-secondary)]"
                                >
                                  {t.gameForm.hoursPlayedLabel}
                                </label>
                                <input
                                  id="game-hours-input"
                                  type="number"
                                  min={0}
                                  max={99999}
                                  value={form.hoursPlayed}
                                  onChange={(e) =>
                                    setForm((prev) => ({
                                      ...prev,
                                      hoursPlayed: Number(e.target.value),
                                    }))
                                  }
                                  className={cn(inputBaseClass, 'tabular-nums')}
                                />
                                {errors.hoursPlayed && (
                                  <p className="text-[12px] text-[var(--danger)]">
                                    {errors.hoursPlayed}
                                  </p>
                                )}
                              </div>
                            )}
                          </div>

                          {/* Custom Cover URL & Editorial Sleeves */}
                          <div className="space-y-2">
                            <label
                              htmlFor="game-cover-url-input"
                              className="block text-[12px] font-medium text-[var(--text-secondary)]"
                            >
                              {t.gameForm.coverUrlLabel}
                            </label>
                            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                              <input
                                id="game-cover-url-input"
                                type="url"
                                value={
                                  form.coverUrl &&
                                  !form.coverUrl.startsWith('sleeve:')
                                    ? form.coverUrl
                                    : ''
                                }
                                onChange={(e) => {
                                  const val = e.target.value.trim();
                                  setForm((prev) => ({
                                    ...prev,
                                    coverUrl: val || 'sleeve:indigo',
                                  }));
                                  if (errors.coverUrl)
                                    setErrors((prev) => ({
                                      ...prev,
                                      coverUrl: undefined,
                                    }));
                                }}
                                placeholder="https://…"
                                className={cn(inputBaseClass, 'flex-1')}
                              />

                              <div className="flex items-center gap-1.5 shrink-0">
                                {COVER_PRESETS.map((preset) => {
                                  const selected =
                                    form.coverUrl === preset.value;
                                  const bg =
                                    preset.accentTone === 'emerald'
                                      ? '#163026'
                                      : preset.accentTone === 'indigo'
                                        ? '#1D2233'
                                        : preset.accentTone === 'crimson'
                                          ? '#2B191D'
                                          : '#23201C';
                                  return (
                                    <button
                                      key={preset.id}
                                      type="button"
                                      onClick={() =>
                                        setForm((prev) => ({
                                          ...prev,
                                          coverUrl: preset.value,
                                          accentTone: preset.accentTone,
                                        }))
                                      }
                                      aria-label={interpolate(
                                        t.gameForm.chooseCoverAria,
                                        { label: preset.label }
                                      )}
                                      aria-pressed={selected}
                                      className={cn(
                                        'h-9 w-7 rounded-md transition-transform cursor-pointer',
                                        selected
                                          ? 'ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg-surface)]'
                                          : 'opacity-80 hover:opacity-100'
                                      )}
                                      style={{ backgroundColor: bg }}
                                    />
                                  );
                                })}
                              </div>
                            </div>
                            {errors.coverUrl && (
                              <p className="text-[12px] text-[var(--danger)]">
                                {errors.coverUrl}
                              </p>
                            )}
                          </div>

                          {/* Brief Summary */}
                          <div className="space-y-1">
                            <label
                              htmlFor="game-summary-input"
                              className="block text-[12px] font-medium text-[var(--text-secondary)]"
                            >
                              {t.gameForm.summaryLabel}
                            </label>
                            <input
                              id="game-summary-input"
                              type="text"
                              value={form.summary}
                              onChange={(e) =>
                                setForm((prev) => ({
                                  ...prev,
                                  summary: e.target.value,
                                }))
                              }
                              placeholder={
                                isAnime
                                  ? t.gameForm.summaryPlaceholderAnime
                                  : t.gameForm.summaryPlaceholderGame
                              }
                              className={inputBaseClass}
                            />
                          </div>

                          {/* Personal Notes */}
                          <div className="space-y-1">
                            <label
                              htmlFor="game-notes-input"
                              className="block text-[12px] font-medium text-[var(--text-secondary)]"
                            >
                              {t.gameForm.notesLabel}
                            </label>
                            <textarea
                              id="game-notes-input"
                              rows={3}
                              value={form.notes}
                              onChange={(e) =>
                                setForm((prev) => ({
                                  ...prev,
                                  notes: e.target.value,
                                }))
                              }
                              placeholder={t.gameForm.notesPlaceholder}
                              className="w-full resize-none rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3 text-[16px] sm:text-[13.5px] leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:bg-[var(--bg-surface)] focus:border-[var(--accent)]"
                            />
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </motion.form>
            )}
        </div>

        {/* Sticky Apple Sheet Footer */}
        <div className="shrink-0 flex items-center justify-between sm:justify-end gap-2.5 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] px-5 pt-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-4">
          <Button
            type="button"
            variant="secondary"
            onClick={() => onOpenChange(false)}
            className="flex-1 sm:flex-none"
          >
            {t.gameForm.cancel}
          </Button>

          {mode === 'search' ? (
            <Button
              type="button"
              variant="primary"
              onClick={() => setMode('details')}
              className="flex-1 sm:flex-none"
            >
              <span>
                {editingGame
                  ? t.gameForm.backToDetails
                  : t.gameForm.fillManually}
              </span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          ) : (
            <Button
              type="submit"
              form="replay-game-form"
              variant="primary"
              disabled={submitting}
              className="flex-1 sm:flex-none"
            >
              {submitting
                ? t.gameForm.saving
                : editingGame
                  ? t.gameForm.saveChanges
                  : isAnime
                    ? t.gameForm.addAnimeAction
                    : t.gameForm.addGameAction}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  FileJson,
  FileSpreadsheet,
  Film,
  Gamepad2,
  Loader2,
  Sparkles,
  Trash2,
  Tv,
  Upload,
} from 'lucide-react';
import { Button } from '@/src/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/src/components/ui/dialog';
import { GameCover } from '@/src/components/GameCover';
import { buildApiUrl, getPublicApiOrigin } from '@/src/lib/api';
import {
  type GameFormInput,
  type GameItem,
  type GameStatus,
  type MediaType,
} from '@/src/lib/games-logic';
import {
  buildReplayExportPayload,
  buildSampleImportTemplate,
  parseImportFileContent,
  parseRawImportText,
  partitionImportCandidates,
  serializeGamesToCsv,
  type ImportMediaHint,
  type InlineEditorFormat,
} from '@/src/lib/import-export';
import type { MalFavoritesSyncPayload } from '@/src/lib/mal-favorites';
import { useI18n } from '@/src/hooks/useI18n';
import { interpolate } from '@/src/lib/i18n';
import { cn } from '@/src/lib/utils';

interface ImportExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingGames: GameItem[];
  defaultMediaType?: MediaType;
  isSignedIn: boolean;
  onImportGames: (
    candidates: GameFormInput[],
    duplicateStrategy: 'skip' | 'update-hours'
  ) => Promise<{ added: number; updated: number }>;
  onMalFavoritesImported?: (
    favorites: MalFavoritesSyncPayload,
    username: string
  ) => Promise<void> | void;
  onExportJson: () => Promise<void>;
  onExportCsv: () => void | Promise<void>;
}

type ModalTab = 'import' | 'export';
type ImportMode = 'file' | 'editor' | 'imdb' | 'steam' | 'mal' | 'anilist';

export function ImportExportDialog({
  open,
  onOpenChange,
  existingGames,
  defaultMediaType = 'game',
  isSignedIn,
  onImportGames,
  onMalFavoritesImported,
  onExportJson,
  onExportCsv,
}: ImportExportDialogProps) {
  const { t, locale } = useI18n();
  const isPt = locale === 'pt-BR';
  const ie = t.importExport;
  const [activeTab, setActiveTab] = useState<ModalTab>('import');
  const [importMode, setImportMode] = useState<ImportMode>('file');
  const [targetMediaHint, setTargetMediaHint] = useState<ImportMediaHint>(
    defaultMediaType === 'anime' ? 'anime' : 'auto'
  );
  const [lastLoadedFile, setLastLoadedFile] = useState<{
    text: string;
    name: string;
  } | null>(null);
  const [editorFormat, setEditorFormat] = useState<InlineEditorFormat>('auto');
  const [editorText, setEditorText] = useState('');
  const [copiedEditor, setCopiedEditor] = useState(false);
  const [previewLabel, setPreviewLabel] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<GameFormInput[]>([]);
  const [pendingMalFavorites, setPendingMalFavorites] = useState<{
    username: string;
    favorites: MalFavoritesSyncPayload;
  } | null>(null);
  const [duplicateStrategy, setDuplicateStrategy] = useState<
    'skip' | 'update-hours'
  >('skip');
  const [steamProfileInput, setSteamProfileInput] = useState('');
  const [animeUsernameInput, setAnimeUsernameInput] = useState('');
  const [imdbInput, setImdbInput] = useState('');
  const [imdbDefaultStatus, setImdbDefaultStatus] =
    useState<GameStatus>('wishlist');
  const [loadingSteam, setLoadingSteam] = useState(false);
  const [loadingAnimeAccount, setLoadingAnimeAccount] = useState(false);
  const [loadingImdb, setLoadingImdb] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [copiedEndpoint, setCopiedEndpoint] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Sync default import target whenever dialog opens from Games vs Animes library
  useEffect(() => {
    if (open) {
      setTargetMediaHint(defaultMediaType === 'anime' ? 'anime' : 'auto');
    }
  }, [open, defaultMediaType]);

  // Re-parse currently loaded file live if user toggles Auto / Animes / Jogos
  useEffect(() => {
    if (importMode !== 'file' || !lastLoadedFile) return;
    try {
      const parsed = parseImportFileContent(
        lastLoadedFile.text,
        lastLoadedFile.name,
        { locale, defaultMediaType: targetMediaHint }
      );
      setCandidates(parsed.games);
      setPreviewLabel(parsed.formatLabel);
      setError(null);
    } catch (err: unknown) {
      setCandidates([]);
      setPreviewLabel(null);
      setError(err instanceof Error ? err.message : ie.fileReadError);
    }
  }, [targetMediaHint, importMode, lastLoadedFile, locale, ie.fileReadError]);

  const editorParseState = useMemo(() => {
    const trimmed = editorText.trim();
    if (!trimmed) {
      return { status: 'empty' as const };
    }
    try {
      const parsed = parseRawImportText(editorText, editorFormat, {
        locale, defaultMediaType: targetMediaHint,
      });
      const part = partitionImportCandidates(parsed.games, existingGames);
      return {
        status: 'valid' as const,
        parsed,
        freshCount: part.fresh.length,
        duplicateCount: part.duplicates.length,
      };
    } catch (err: unknown) {
      return {
        status: 'invalid' as const,
        error: err instanceof Error ? err.message : ie.editorInvalidFormat,
      };
    }
  }, [
    editorText,
    editorFormat,
    targetMediaHint,
    existingGames,
    locale,
    ie.editorInvalidFormat,
  ]);

  const partition = useMemo(
    () => partitionImportCandidates(candidates, existingGames),
    [candidates, existingGames]
  );

  const isAnimeBatch = useMemo(
    () =>
      importMode === 'mal' ||
      importMode === 'anilist' ||
      (candidates.length > 0 &&
        candidates.every((item) => item.mediaType === 'anime')),
    [importMode, candidates]
  );

  const isMixedBatch = useMemo(
    () =>
      !isAnimeBatch && candidates.some((item) => item.mediaType === 'anime'),
    [isAnimeBatch, candidates]
  );

  const unitSingular = isAnimeBatch
    ? ie.unitAnimeSingular
    : isMixedBatch
      ? ie.unitTitleSingular
      : ie.unitGameSingular;
  const unitPlural = isAnimeBatch
    ? ie.unitAnimePlural
    : isMixedBatch
      ? ie.unitTitlePlural
      : ie.unitGamePlural;

  const resetPreview = () => {
    setCandidates([]);
    setLastLoadedFile(null);
    setPendingMalFavorites(null);
    setPreviewLabel(null);
    setError(null);
    setSuccessMessage(null);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      resetPreview();
      setSteamProfileInput('');
      setAnimeUsernameInput('');
      setImdbInput('');
      setEditorText('');
    }
    onOpenChange(nextOpen);
  };

  const handleLoadLibraryIntoEditor = (format: 'json' | 'csv') => {
    setError(null);
    setSuccessMessage(null);
    setActiveTab('import');
    setImportMode('editor');
    setEditorFormat(format);
    if (format === 'csv') {
      setEditorText(serializeGamesToCsv(existingGames));
    } else {
      setEditorText(
        JSON.stringify(buildReplayExportPayload(existingGames), null, 2)
      );
    }
  };

  const handleInsertSampleTemplate = () => {
    const targetFmt: 'json' | 'csv' = editorFormat === 'csv' ? 'csv' : 'json';
    setError(null);
    setSuccessMessage(null);
    setEditorFormat(targetFmt);
    setEditorText(buildSampleImportTemplate(targetFmt));
  };

  const handlePrettyFormatEditor = () => {
    const trimmed = editorText.trim();
    if (!trimmed) return;
    try {
      const parsed = JSON.parse(trimmed);
      setEditorText(JSON.stringify(parsed, null, 2));
      setEditorFormat('json');
      setError(null);
    } catch {
      setError(ie.editorFormatJsonError);
    }
  };

  const handleCopyEditorText = async () => {
    if (!editorText.trim()) return;
    try {
      await navigator.clipboard.writeText(editorText);
      setCopiedEditor(true);
      window.setTimeout(() => setCopiedEditor(false), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handlePreviewEditorText = () => {
    setError(null);
    setSuccessMessage(null);
    try {
      const parsed = parseRawImportText(editorText, editorFormat, {
        locale, defaultMediaType: targetMediaHint,
      });
      setCandidates(parsed.games);
      setPreviewLabel(parsed.formatLabel);
    } catch (err: unknown) {
      setCandidates([]);
      setPreviewLabel(null);
      setError(err instanceof Error ? err.message : ie.editorParseError);
    }
  };

  const handleImportDirectlyFromEditor = async () => {
    setError(null);
    setSuccessMessage(null);
    let parsed: ReturnType<typeof parseRawImportText>;
    try {
      parsed = parseRawImportText(editorText, editorFormat, {
        locale, defaultMediaType: targetMediaHint,
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : ie.editorParseError);
      return;
    }

    setImporting(true);
    try {
      const result = await onImportGames(parsed.games, duplicateStrategy);
      const parts: string[] = [];
      if (result.added > 0) {
        parts.push(
          interpolate(
            result.added === 1 ? ie.importedSingular : ie.importedPlural,
            {
              count: result.added,
              unit:
                result.added === 1 ? ie.unitTitleSingular : ie.unitTitlePlural,
            }
          )
        );
      }
      if (result.updated > 0) {
        parts.push(
          interpolate(
            result.updated === 1 ? ie.updatedSingular : ie.updatedPlural,
            {
              count: result.updated,
              unit:
                result.updated === 1
                  ? ie.unitTitleSingular
                  : ie.unitTitlePlural,
            }
          )
        );
      }
      setSuccessMessage(
        parts.length > 0
          ? interpolate(ie.importSuccess, {
              summary: parts.join(ie.joinAnd),
            })
          : interpolate(ie.allAlreadyInLibrary, { unit: ie.unitTitlePlural })
      );
      setCandidates([]);
      setPreviewLabel(null);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : interpolate(ie.importFailed, { unit: ie.unitTitlePlural })
      );
    } finally {
      setImporting(false);
    }
  };

  const handleFileSelected = async (file: File | null) => {
    if (!file) return;
    setError(null);
    setSuccessMessage(null);

    if (file.size > 5 * 1024 * 1024) {
      setError(ie.fileTooLarge);
      return;
    }

    try {
      const text = await file.text();
      setLastLoadedFile({ text, name: file.name });
      const parsed = parseImportFileContent(text, file.name, {
        locale, defaultMediaType: targetMediaHint,
      });
      setCandidates(parsed.games);
      setPreviewLabel(parsed.formatLabel);
    } catch (err: unknown) {
      setLastLoadedFile(null);
      setCandidates([]);
      setPreviewLabel(null);
      setError(err instanceof Error ? err.message : ie.fileReadError);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleFetchImdb = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = imdbInput.trim();
    if (!trimmed) return;
    setError(null);
    setSuccessMessage(null);
    setLoadingImdb(true);

    try {
      const res = await fetch(buildApiUrl('/api/import/imdb'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: trimmed,
          mediaType: targetMediaHint,
          defaultStatus: imdbDefaultStatus,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        games?: GameFormInput[];
        listName?: string;
        authorUsername?: string | null;
        totalFound?: number;
        error?: string;
      };
      if (!res.ok || !Array.isArray(data.games)) {
        throw new Error(
          data.error ||
            (isPt
              ? 'Não foi possível importar esta lista do IMDb.'
              : 'Could not import this IMDb list.')
        );
      }
      setCandidates(data.games);
      const authorSuffix = data.authorUsername ? ` · @${data.authorUsername}` : '';
      const countText = `${data.totalFound ?? data.games.length}`;
      setPreviewLabel(
        `IMDb · ${data.listName || 'Lista'}${authorSuffix} (${countText})`
      );
    } catch (err: unknown) {
      setCandidates([]);
      setPreviewLabel(null);
      setError(
        err instanceof Error
          ? err.message
          : isPt
            ? 'Erro ao consultar o IMDb.'
            : 'Failed to reach IMDb.'
      );
    } finally {
      setLoadingImdb(false);
    }
  };

  const handleFetchSteamProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = steamProfileInput.trim();
    if (!trimmed) return;
    setError(null);
    setSuccessMessage(null);
    setLoadingSteam(true);

    try {
      const res = await fetch(buildApiUrl('/api/import/steam'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile: trimmed }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        games?: GameFormInput[];
        totalFound?: number;
        error?: string;
      };
      if (!res.ok || !Array.isArray(data.games)) {
        throw new Error(data.error || ie.steamFetchError);
      }
      setCandidates(data.games);
      setPreviewLabel(
        interpolate(ie.steamProfileLabel, {
          count: data.totalFound ?? data.games.length,
        })
      );
    } catch (err: unknown) {
      setCandidates([]);
      setPreviewLabel(null);
      setError(err instanceof Error ? err.message : ie.steamGenericError);
    } finally {
      setLoadingSteam(false);
    }
  };

  const handleFetchAnimeAccount = async (
    e: React.FormEvent,
    provider: 'mal' | 'anilist'
  ) => {
    e.preventDefault();
    const trimmed = animeUsernameInput.trim();
    if (!trimmed) return;
    setError(null);
    setSuccessMessage(null);
    setLoadingAnimeAccount(true);

    try {
      const providerName = provider === 'anilist' ? 'AniList' : 'MyAnimeList';
      const endpoint =
        provider === 'anilist' ? '/api/import/anilist' : '/api/import/mal';
      const res = await fetch(buildApiUrl(endpoint), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: trimmed }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        games?: GameFormInput[];
        totalFound?: number;
        favorites?: MalFavoritesSyncPayload;
        error?: string;
      };
      if (!res.ok || !Array.isArray(data.games)) {
        throw new Error(
          data.error ||
            interpolate(ie.animeFetchError, { provider: providerName })
        );
      }
      setCandidates(data.games);
      if (provider === 'mal' && data.favorites) {
        setPendingMalFavorites({ username: trimmed, favorites: data.favorites });
      } else {
        setPendingMalFavorites(null);
      }
      setPreviewLabel(
        interpolate(ie.animePreviewLabel, {
          provider: providerName,
          count: data.totalFound ?? data.games.length,
        })
      );
    } catch (err: unknown) {
      setCandidates([]);
      setPendingMalFavorites(null);
      setPreviewLabel(null);
      setError(err instanceof Error ? err.message : ie.animeGenericError);
    } finally {
      setLoadingAnimeAccount(false);
    }
  };

  const handleConfirmImport = async () => {
    if (candidates.length === 0) return;
    setImporting(true);
    setError(null);
    try {
      const result = await onImportGames(candidates, duplicateStrategy);
      if (pendingMalFavorites && onMalFavoritesImported) {
        await onMalFavoritesImported(
          pendingMalFavorites.favorites,
          pendingMalFavorites.username
        );
      }
      const parts: string[] = [];
      if (result.added > 0) {
        parts.push(
          interpolate(
            result.added === 1 ? ie.importedSingular : ie.importedPlural,
            {
              count: result.added,
              unit: result.added === 1 ? unitSingular : unitPlural,
            }
          )
        );
      }
      if (result.updated > 0) {
        parts.push(
          interpolate(
            result.updated === 1 ? ie.updatedSingular : ie.updatedPlural,
            {
              count: result.updated,
              unit: result.updated === 1 ? unitSingular : unitPlural,
            }
          )
        );
      }
      setSuccessMessage(
        parts.length > 0
          ? interpolate(ie.importSuccess, {
              summary: parts.join(ie.joinAnd),
            })
          : interpolate(ie.allAlreadyInLibrary, { unit: unitPlural })
      );
      setCandidates([]);
      setLastLoadedFile(null);
      setPendingMalFavorites(null);
      setPreviewLabel(null);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : interpolate(ie.importFailed, { unit: unitPlural })
      );
    } finally {
      setImporting(false);
    }
  };

  const publicOrigin = getPublicApiOrigin();
  const exportEndpointUrl = publicOrigin
    ? `${publicOrigin}/api/games/export`
    : '/api/games/export';

  const handleCopyEndpoint = async () => {
    try {
      await navigator.clipboard.writeText(exportEndpointUrl);
      setCopiedEndpoint(true);
      window.setTimeout(() => setCopiedEndpoint(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const mediaTargetSelector = (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 px-3 py-2">
      <span className="text-[12px] font-medium text-[var(--text-secondary)]">
        {isPt ? 'Importar como' : 'Import as'}
      </span>
      <div
        role="group"
        aria-label={isPt ? 'Tipo de mídia na importação' : 'Import media type'}
        className="inline-flex rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-0.5"
      >
        {(
          [
            { id: 'auto', label: isPt ? 'Automático' : 'Auto' },
            { id: 'anime', label: isPt ? 'Animes' : 'Anime' },
            { id: 'game', label: isPt ? 'Jogos' : 'Games' },
          ] as const
        ).map((opt) => (
          <button
            key={opt.id}
            type="button"
            data-testid={`import-media-target-${opt.id}`}
            onClick={() => setTargetMediaHint(opt.id)}
            className={cn(
              'rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors cursor-pointer',
              targetMediaHint === opt.id
                ? 'bg-[var(--accent)] text-white'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            )}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className={cn(
          'transition-[max-width] duration-200',
          activeTab === 'import' && importMode === 'editor'
            ? 'max-w-[780px]'
            : 'max-w-[600px]'
        )}
      >
        <DialogHeader>
          <DialogTitle>{ie.dialogTitle}</DialogTitle>
          <DialogDescription>
            {isPt
              ? 'Traga jogos ou animes de arquivos JSON/CSV, IMDb, Steam, MyAnimeList e AniList, ou faça backup da sua coleção.'
              : 'Bring games or anime from JSON/CSV files, IMDb, Steam, MyAnimeList, and AniList, or back up your collection.'}
          </DialogDescription>
        </DialogHeader>

        {/* Apple Segmented Control (GPU-only sliding thumb) */}
        <div
          role="tablist"
          aria-label={ie.transferModeAria}
          className="relative mt-5 grid grid-cols-2 rounded-[11px] bg-[var(--bg-subtle)] p-1 border border-[var(--border-hairline)]"
        >
          <span
            aria-hidden="true"
            className={cn(
              'pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-[8px] bg-[var(--bg-surface)] shadow-[0_1px_3px_rgba(0,0,0,0.08)] transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]',
              activeTab === 'export' ? 'translate-x-full' : 'translate-x-0'
            )}
          />
          {(
            [
              { id: 'import', label: ie.tabImport },
              { id: 'export', label: ie.tabExport },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setActiveTab(tab.id);
                  setError(null);
                  setSuccessMessage(null);
                }}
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

        {activeTab === 'import' ? (
          <div className="mt-5 space-y-4">
            {/* Import Source Switcher */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="import-source-file"
                onClick={() => {
                  setImportMode('file');
                  resetPreview();
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-colors cursor-pointer',
                  importMode === 'file'
                    ? 'bg-[var(--bg-active)] text-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                )}
              >
                <Upload className="h-3.5 w-3.5" />
                <span>{ie.sourceFile}</span>
              </button>

              <button
                type="button"
                data-testid="import-source-editor"
                onClick={() => {
                  setImportMode('editor');
                  resetPreview();
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-colors cursor-pointer',
                  importMode === 'editor'
                    ? 'bg-[var(--bg-active)] text-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                )}
              >
                <Code2 className="h-3.5 w-3.5" />
                <span>{ie.sourceEditor}</span>
              </button>

              <button
                type="button"
                data-testid="import-source-imdb"
                onClick={() => {
                  setImportMode('imdb');
                  resetPreview();
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-colors cursor-pointer',
                  importMode === 'imdb'
                    ? 'bg-[var(--bg-active)] text-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                )}
              >
                <Film className="h-3.5 w-3.5" />
                <span>IMDb</span>
              </button>

              <button
                type="button"
                data-testid="import-source-mal"
                onClick={() => {
                  setImportMode('mal');
                  resetPreview();
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-colors cursor-pointer',
                  importMode === 'mal'
                    ? 'bg-[var(--bg-active)] text-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                )}
              >
                <Tv className="h-3.5 w-3.5" />
                <span>{ie.sourceMal}</span>
              </button>

              <button
                type="button"
                data-testid="import-source-anilist"
                onClick={() => {
                  setImportMode('anilist');
                  resetPreview();
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-colors cursor-pointer',
                  importMode === 'anilist'
                    ? 'bg-[var(--bg-active)] text-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                )}
              >
                <Tv className="h-3.5 w-3.5" />
                <span>{ie.sourceAniList}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setImportMode('steam');
                  resetPreview();
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-colors cursor-pointer',
                  importMode === 'steam'
                    ? 'bg-[var(--bg-active)] text-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                )}
              >
                <Gamepad2 className="h-3.5 w-3.5" />
                <span>{ie.sourceSteam}</span>
              </button>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-[var(--danger)]/25 bg-[var(--danger)]/10 px-3.5 py-2.5 text-[13px] text-[var(--danger)]"
              >
                {error}
              </div>
            )}

            {successMessage && (
              <div
                role="status"
                className="flex items-center gap-2 rounded-xl border border-[#248A3D]/25 bg-[#248A3D]/10 px-3.5 py-2.5 text-[13px] text-[#248A3D] dark:text-[#30D158]"
              >
                <Check className="h-4 w-4 shrink-0" />
                <span>{successMessage}</span>
              </div>
            )}

            {importMode === 'file' ? (
              <div className="space-y-3">
                {mediaTargetSelector}
                <input
                  ref={fileInputRef}
                  id="library-import-file-input"
                  type="file"
                  accept=".json,.csv,.tsv,.txt,application/json,text/csv,text/tab-separated-values,text/plain"
                  onChange={(e) =>
                    void handleFileSelected(e.target.files?.[0] ?? null)
                  }
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    void handleFileSelected(e.dataTransfer.files?.[0] ?? null);
                  }}
                  className="flex w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)]/55 px-5 py-6 text-center transition-colors hover:border-[var(--accent)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                >
                  <Upload className="h-5 w-5 text-[var(--text-secondary)]" />
                  <div className="space-y-0.5">
                    <p className="text-[13.5px] font-medium text-[var(--text-primary)]">
                      {ie.fileDropTitle}
                    </p>
                    <p className="text-[12px] text-[var(--text-tertiary)]">
                      {isPt
                        ? 'Compatível com REPLAY, IMDb (CSV), Playnite (JSON/CSV/TSV), Epic/Heroic e planilhas de animes ou jogos'
                        : 'Supports REPLAY, IMDb (CSV), Playnite (JSON/CSV/TSV), Epic/Heroic, and anime or game spreadsheets'}
                    </p>
                  </div>
                </button>
                <div className="flex items-center justify-center">
                  <button
                    type="button"
                    onClick={() => {
                      setImportMode('editor');
                      resetPreview();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12.5px] font-medium text-[var(--accent)] hover:bg-[var(--bg-active)] transition-colors cursor-pointer"
                  >
                    <Code2 className="h-3.5 w-3.5" />
                    <span>{ie.orEditInApp}</span>
                  </button>
                </div>
              </div>
            ) : importMode === 'editor' ? (
              <div className="space-y-3" data-testid="inline-import-editor-panel">
                {mediaTargetSelector}
                {/* Editor Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div
                    role="group"
                    aria-label={ie.editorFormatAria}
                    className="inline-flex rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5"
                  >
                    {(
                      [
                        { id: 'auto', label: 'Auto' },
                        { id: 'json', label: 'JSON' },
                        { id: 'csv', label: 'CSV' },
                      ] as const
                    ).map((fmt) => (
                      <button
                        key={fmt.id}
                        type="button"
                        onClick={() => setEditorFormat(fmt.id)}
                        className={cn(
                          'rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors cursor-pointer',
                          editorFormat === fmt.id
                            ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        )}
                      >
                        {fmt.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        handleLoadLibraryIntoEditor(
                          editorFormat === 'csv' ? 'csv' : 'json'
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
                    >
                      <span>{ie.loadLibrary}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleInsertSampleTemplate}
                      data-testid="import-editor-sample-button"
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>{ie.sampleTemplate}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handlePrettyFormatEditor}
                      disabled={!editorText.trim()}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40 transition-colors cursor-pointer"
                    >
                      <span>{ie.formatJson}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopyEditorText()}
                      disabled={!editorText.trim()}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40 transition-colors cursor-pointer"
                      aria-label={ie.copyTextAria}
                    >
                      {copiedEditor ? (
                        <Check className="h-3 w-3 text-[#248A3D] dark:text-[#30D158]" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                    </button>
                    {editorText && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditorText('');
                          resetPreview();
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-1 text-[11.5px] font-medium text-[var(--text-tertiary)] hover:text-[var(--danger)] transition-colors cursor-pointer"
                        aria-label={ie.clearEditorAria}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Integrated Monospace Code Editor */}
                <div className="overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 focus-within:border-[var(--accent)] focus-within:bg-[var(--bg-surface)] transition-colors">
                  <textarea
                    value={editorText}
                    onChange={(e) => {
                      setEditorText(e.target.value);
                      resetPreview();
                    }}
                    spellCheck={false}
                    data-testid="import-text-editor"
                    aria-label={ie.editorTextareaAria}
                    aria-invalid={editorParseState.status === 'invalid'}
                    aria-describedby="import-editor-status"
                    placeholder={ie.editorPlaceholder}
                    className="h-[220px] sm:h-[250px] w-full resize-y bg-transparent p-3.5 font-mono text-[12.5px] leading-[1.55] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)]/45"
                  />
                  {/* Live Validation Footer Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/65 px-3.5 py-2 text-[11.5px]">
                    <div id="import-editor-status" role="status" className="min-w-0 flex-1">
                      {editorParseState.status === 'empty' ? (
                        <span className="text-[var(--text-tertiary)]">
                          {ie.editorAutoReady}
                        </span>
                      ) : editorParseState.status === 'valid' ? (
                        <span
                          data-testid="import-editor-valid-status"
                          className="font-medium text-[#248A3D] dark:text-[#30D158]"
                        >
                          ✓ {editorParseState.parsed.formatLabel} ·{' '}
                          {editorParseState.parsed.games.length}{' '}
                          {editorParseState.parsed.games.length === 1
                            ? ie.unitTitleSingular
                            : ie.unitTitlePlural}{' '}
                          ({editorParseState.freshCount} {ie.newCountLabel}
                          {editorParseState.duplicateCount > 0
                            ? `, ${editorParseState.duplicateCount} ${ie.existingCountLabel}`
                            : ''}
                          )
                        </span>
                      ) : (
                        <span
                          data-testid="import-editor-error-status"
                          className="text-[var(--danger)]"
                        >
                          {editorParseState.error}
                        </span>
                      )}
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-[var(--text-tertiary)] tabular-nums">
                      {editorText
                        ? `${editorText.split('\n').length} ${ie.editorLinesShort}`
                        : `0 ${ie.editorLinesShort}`}
                    </span>
                  </div>
                </div>

                {/* Duplicate Strategy + Action Buttons */}
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <label className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={duplicateStrategy === 'update-hours'}
                      onChange={(e) =>
                        setDuplicateStrategy(
                          e.target.checked ? 'update-hours' : 'skip'
                        )
                      }
                      className="h-3.5 w-3.5 rounded accent-[var(--accent)]"
                    />
                    <span>{ie.updateDuplicatesInline}</span>
                  </label>

                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={handlePreviewEditorText}
                      disabled={editorParseState.status !== 'valid'}
                    >
                      {ie.previewButton}
                    </Button>
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      onClick={() => void handleImportDirectlyFromEditor()}
                      disabled={importing || editorParseState.status !== 'valid'}
                      data-testid="import-editor-save-button"
                    >
                      {importing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : null}
                      <span>{importing ? ie.saving : ie.importAndSave}</span>
                    </Button>
                  </div>
                </div>
              </div>
            ) : importMode === 'imdb' ? (
              <form
                onSubmit={(e) => void handleFetchImdb(e)}
                className="space-y-3"
                data-testid="import-imdb-panel"
              >
                {mediaTargetSelector}
                <div className="space-y-1.5">
                  <label
                    htmlFor="imdb-source-input"
                    className="block text-[12.5px] font-medium text-[var(--text-primary)]"
                  >
                    {isPt
                      ? 'URL de lista pública do IMDb ou ID de usuário'
                      : 'Public IMDb list URL or user ID'}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="imdb-source-input"
                      data-testid="import-imdb-input"
                      type="text"
                      value={imdbInput}
                      onChange={(e) => setImdbInput(e.target.value)}
                      placeholder="https://www.imdb.com/pt/list/ls599752691/ ou ur..."
                      className="h-10 sm:h-9 flex-1 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 text-[16px] sm:text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:bg-[var(--bg-surface)] focus:border-[var(--accent)]"
                    />
                    <Button
                      type="submit"
                      variant="secondary"
                      size="md"
                      data-testid="import-imdb-submit"
                      disabled={loadingImdb || !imdbInput.trim()}
                      className="h-9 shrink-0"
                    >
                      {loadingImdb ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <span>{ie.searchButton}</span>
                      )}
                    </Button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 px-3 py-2">
                  <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                    {isPt ? 'Status inicial dos títulos' : 'Initial status'}
                  </span>
                  <div className="inline-flex rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-0.5">
                    {(
                      [
                        {
                          id: 'wishlist',
                          label:
                            targetMediaHint === 'game'
                              ? t.statuses.wishlist.shortLabel
                              : t.animeStatuses.wishlist.shortLabel,
                        },
                        {
                          id: 'completed',
                          label:
                            targetMediaHint === 'game'
                              ? t.statuses.completed.shortLabel
                              : t.animeStatuses.completed.shortLabel,
                        },
                        {
                          id: 'playing',
                          label:
                            targetMediaHint === 'game'
                              ? t.statuses.playing.shortLabel
                              : t.animeStatuses.playing.shortLabel,
                        },
                      ] as const
                    ).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setImdbDefaultStatus(st.id)}
                        className={cn(
                          'rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors cursor-pointer',
                          imdbDefaultStatus === st.id
                            ? 'bg-[var(--bg-active)] text-[var(--accent)]'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        )}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>

                <p className="text-[12px] leading-relaxed text-[var(--text-tertiary)]">
                  {isPt
                    ? 'Aceita links de listas públicas (ls...), links de perfil/watchlist pública (ur...) e importa capas, gêneros, anos e episódios. Para listas privadas, exporte o CSV no IMDb e envie pela aba Arquivo.'
                    : 'Supports public IMDb list links (ls...) and public user watchlists (ur...) with covers, genres, years, and episode counts. For private lists, export CSV from IMDb and use the File tab.'}
                </p>
              </form>
            ) : importMode === 'steam' ? (
              <form onSubmit={handleFetchSteamProfile} className="space-y-2.5">
                <label
                  htmlFor="steam-profile-input"
                  className="block text-[12.5px] font-medium text-[var(--text-primary)]"
                >
                  {ie.steamLabel}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="steam-profile-input"
                    type="text"
                    value={steamProfileInput}
                    onChange={(e) => setSteamProfileInput(e.target.value)}
                    placeholder={ie.steamPlaceholder}
                    className="h-10 sm:h-9 flex-1 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 text-[16px] sm:text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:bg-[var(--bg-surface)] focus:border-[var(--accent)]"
                  />
                  <Button
                    type="submit"
                    variant="secondary"
                    size="md"
                    disabled={loadingSteam || !steamProfileInput.trim()}
                    className="h-9 shrink-0"
                  >
                    {loadingSteam ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <span>{ie.searchButton}</span>
                    )}
                  </Button>
                </div>
                <p className="text-[12px] text-[var(--text-tertiary)]">
                  {ie.steamHint}
                </p>
              </form>
            ) : (
              <form
                onSubmit={(e) =>
                  void handleFetchAnimeAccount(
                    e,
                    importMode === 'anilist' ? 'anilist' : 'mal'
                  )
                }
                className="space-y-2.5"
              >
                <label
                  htmlFor="anime-account-input"
                  className="block text-[12.5px] font-medium text-[var(--text-primary)]"
                >
                  {importMode === 'anilist' ? ie.anilistLabel : ie.malLabel}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="anime-account-input"
                    type="text"
                    value={animeUsernameInput}
                    onChange={(e) => setAnimeUsernameInput(e.target.value)}
                    placeholder={
                      importMode === 'anilist'
                        ? ie.anilistPlaceholder
                        : ie.malPlaceholder
                    }
                    className="h-10 sm:h-9 flex-1 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 text-[16px] sm:text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:bg-[var(--bg-surface)] focus:border-[var(--accent)]"
                  />
                  <Button
                    type="submit"
                    variant="secondary"
                    size="md"
                    disabled={loadingAnimeAccount || !animeUsernameInput.trim()}
                    className="h-9 shrink-0"
                  >
                    {loadingAnimeAccount ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <span>{ie.searchButton}</span>
                    )}
                  </Button>
                </div>
                <p className="text-[12px] text-[var(--text-tertiary)]">
                  {importMode === 'anilist' ? ie.anilistHint : ie.malHint}
                </p>
              </form>
            )}

            {/* Preview of Parsed Items */}
            {candidates.length > 0 && (
              <div
                data-testid="import-preview-card"
                className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/55 p-4 space-y-3.5"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-[13px] font-semibold text-[var(--text-primary)]">
                    {previewLabel}
                  </p>
                  <p className="text-[12px] text-[var(--text-secondary)] tabular-nums">
                    {interpolate(ie.previewSummary, {
                      fresh: partition.fresh.length,
                      duplicates: partition.duplicates.length,
                    })}
                  </p>
                </div>

                <ul className="max-h-44 overflow-y-auto divide-y divide-[var(--border-hairline)] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                  {candidates.slice(0, 25).map((item, idx) => (
                    <li
                      key={`${item.title}-${idx}`}
                      className="flex items-center gap-3 px-3 py-2"
                    >
                      <div className="w-7 shrink-0">
                        <GameCover
                          title={item.title}
                          developer={item.developer}
                          releaseYear={item.releaseYear}
                          coverUrl={item.coverUrl}
                          accentTone={item.accentTone}
                          compact
                          className="rounded-[5px]"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                            {item.title}
                          </p>
                          <span className="shrink-0 rounded-md bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                            {item.mediaType === 'anime'
                              ? isPt
                                ? 'Anime'
                                : 'Anime'
                              : isPt
                                ? 'Jogo'
                                : 'Game'}
                          </span>
                        </div>
                        <p className="truncate text-[11.5px] text-[var(--text-tertiary)]">
                          {item.platform} ·{' '}
                          {item.mediaType === 'anime'
                            ? t.animeStatuses[item.status].shortLabel
                            : t.statuses[item.status].shortLabel}
                          {item.mediaType === 'anime'
                            ? item.totalEpisodes
                              ? ` · ${item.episodesWatched ?? 0}/${item.totalEpisodes} ${t.media.episodesShort}`
                              : (item.episodesWatched ?? 0) > 0
                                ? ` · ${item.episodesWatched} ${t.media.episodesShort}`
                                : ''
                            : item.hoursPlayed > 0
                              ? ` · ${item.hoursPlayed}h`
                              : ''}
                        </p>
                      </div>
                    </li>
                  ))}
                  {candidates.length > 25 && (
                    <li className="px-3 py-2 text-center text-[12px] text-[var(--text-tertiary)]">
                      {interpolate(ie.additionalItems, {
                        count: candidates.length - 25,
                        unit: unitPlural,
                      })}
                    </li>
                  )}
                </ul>

                {partition.duplicates.length > 0 && (
                  <label className="flex items-center gap-2 text-[12.5px] text-[var(--text-secondary)] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={duplicateStrategy === 'update-hours'}
                      onChange={(e) =>
                        setDuplicateStrategy(
                          e.target.checked ? 'update-hours' : 'skip'
                        )
                      }
                      className="h-3.5 w-3.5 rounded accent-[var(--accent)]"
                    />
                    <span>
                      {interpolate(ie.updateDuplicatesPreview, {
                        metric: isAnimeBatch
                          ? ie.metricEpisodes
                          : ie.metricHours,
                        count: partition.duplicates.length,
                        unit: unitPlural,
                      })}
                    </span>
                  </label>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={resetPreview}
                  >
                    {ie.cancel}
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    data-testid="import-confirm-button"
                    onClick={handleConfirmImport}
                    disabled={
                      importing ||
                      (partition.fresh.length === 0 &&
                        duplicateStrategy === 'skip')
                    }
                  >
                    {(() => {
                      const count =
                        duplicateStrategy === 'update-hours'
                          ? partition.fresh.length + partition.duplicates.length
                          : partition.fresh.length;
                      const label = count === 1 ? unitSingular : unitPlural;
                      return interpolate(
                        importing ? ie.importingCount : ie.importCount,
                        { count, unit: label }
                      );
                    })()}
                  </Button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex flex-col items-start gap-2.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 p-4 text-left">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--accent)]">
                  <FileJson className="h-4.5 w-4.5" />
                </div>
                <div className="space-y-0.5">
                  <p className="text-[14px] font-semibold text-[var(--text-primary)]">
                    {ie.exportJsonTitle}
                  </p>
                  <p className="text-[12px] leading-relaxed text-[var(--text-secondary)]">
                    {interpolate(ie.exportJsonDesc, {
                      count: existingGames.length,
                    })}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 pt-0.5">
                  <button
                    type="button"
                    onClick={() => void onExportJson()}
                    className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{ie.downloadJson}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleLoadLibraryIntoEditor('json')}
                    className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <Code2 className="h-3.5 w-3.5" />
                    <span>{ie.openInEditor}</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-col items-start gap-2.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 p-4 text-left">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-primary)]">
                  <FileSpreadsheet className="h-4.5 w-4.5" />
                </div>
                <div className="space-y-0.5">
                  <p className="text-[14px] font-semibold text-[var(--text-primary)]">
                    {ie.exportCsvTitle}
                  </p>
                  <p className="text-[12px] leading-relaxed text-[var(--text-secondary)]">
                    {ie.exportCsvDesc}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 pt-0.5">
                  <button
                    type="button"
                    onClick={onExportCsv}
                    className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{ie.downloadCsv}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleLoadLibraryIntoEditor('csv')}
                    className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <Code2 className="h-3.5 w-3.5" />
                    <span>{ie.openInEditor}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Quiet API Endpoint Info */}
            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/55 p-3.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[12px] font-medium text-[var(--text-secondary)]">
                  {ie.apiEndpointTitle}
                </p>
                <button
                  type="button"
                  onClick={() => void handleCopyEndpoint()}
                  className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                >
                  {copiedEndpoint ? (
                    <>
                      <Check className="h-3 w-3" />
                      <span>{ie.copied}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>{ie.copyUrl}</span>
                    </>
                  )}
                </button>
              </div>
              <p className="truncate font-mono text-[11.5px] text-[var(--text-tertiary)]">
                GET {exportEndpointUrl}
              </p>
              <p className="text-[11.5px] text-[var(--text-tertiary)]">
                {isSignedIn ? ie.apiSignedInHint : ie.apiSignedOutHint}
              </p>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

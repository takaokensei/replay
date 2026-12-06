import { useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileJson,
  FileSpreadsheet,
  Gamepad2,
  Loader2,
  Tv,
  Upload,
} from 'lucide-react';
import { motion } from 'motion/react';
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
} from '@/src/lib/games-logic';
import {
  parseImportFileContent,
  partitionImportCandidates,
} from '@/src/lib/import-export';
import { useI18n } from '@/src/hooks/useI18n';
import { APPLE_SPRING } from '@/src/lib/motion';
import { cn } from '@/src/lib/utils';

interface ImportExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingGames: GameItem[];
  isSignedIn: boolean;
  onImportGames: (
    candidates: GameFormInput[],
    duplicateStrategy: 'skip' | 'update-hours'
  ) => Promise<{ added: number; updated: number }>;
  onExportJson: () => Promise<void>;
  onExportCsv: () => void;
}

type ModalTab = 'import' | 'export';
type ImportMode = 'file' | 'steam' | 'mal' | 'anilist';

export function ImportExportDialog({
  open,
  onOpenChange,
  existingGames,
  isSignedIn,
  onImportGames,
  onExportJson,
  onExportCsv,
}: ImportExportDialogProps) {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<ModalTab>('import');
  const [importMode, setImportMode] = useState<ImportMode>('file');
  const [previewLabel, setPreviewLabel] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<GameFormInput[]>([]);
  const [duplicateStrategy, setDuplicateStrategy] = useState<
    'skip' | 'update-hours'
  >('skip');
  const [steamProfileInput, setSteamProfileInput] = useState('');
  const [animeUsernameInput, setAnimeUsernameInput] = useState('');
  const [loadingSteam, setLoadingSteam] = useState(false);
  const [loadingAnimeAccount, setLoadingAnimeAccount] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [copiedEndpoint, setCopiedEndpoint] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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
    ? 'anime'
    : isMixedBatch
      ? 'título'
      : 'jogo';
  const unitPlural = isAnimeBatch
    ? 'animes'
    : isMixedBatch
      ? 'títulos'
      : 'jogos';

  const resetPreview = () => {
    setCandidates([]);
    setPreviewLabel(null);
    setError(null);
    setSuccessMessage(null);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      resetPreview();
      setSteamProfileInput('');
      setAnimeUsernameInput('');
    }
    onOpenChange(nextOpen);
  };

  const handleFileSelected = async (file: File | null) => {
    if (!file) return;
    setError(null);
    setSuccessMessage(null);

    if (file.size > 2 * 1024 * 1024) {
      setError('O arquivo excede o limite de 2 MB.');
      return;
    }

    try {
      const text = await file.text();
      const parsed = parseImportFileContent(text, file.name);
      setCandidates(parsed.games);
      setPreviewLabel(parsed.formatLabel);
    } catch (err: unknown) {
      setCandidates([]);
      setPreviewLabel(null);
      setError(
        err instanceof Error ? err.message : 'Não foi possível ler o arquivo.'
      );
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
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
        throw new Error(
          data.error || 'Não foi possível carregar jogos deste perfil Steam.'
        );
      }
      setCandidates(data.games);
      setPreviewLabel(
        `Perfil Steam (${data.totalFound ?? data.games.length} jogos encontrados)`
      );
    } catch (err: unknown) {
      setCandidates([]);
      setPreviewLabel(null);
      setError(
        err instanceof Error ? err.message : 'Erro ao consultar a Steam.'
      );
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
        error?: string;
      };
      if (!res.ok || !Array.isArray(data.games)) {
        throw new Error(
          data.error ||
            `Não foi possível carregar animes desta conta ${
              provider === 'anilist' ? 'AniList' : 'MyAnimeList'
            }.`
        );
      }
      setCandidates(data.games);
      setPreviewLabel(
        `${provider === 'anilist' ? 'AniList' : 'MyAnimeList'} (${data.totalFound ?? data.games.length} animes encontrados)`
      );
    } catch (err: unknown) {
      setCandidates([]);
      setPreviewLabel(null);
      setError(
        err instanceof Error ? err.message : 'Erro ao consultar conta de anime.'
      );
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
      const parts: string[] = [];
      if (result.added > 0) {
        parts.push(
          `${result.added} ${
            result.added === 1
              ? `${unitSingular} importado`
              : `${unitPlural} importados`
          }`
        );
      }
      if (result.updated > 0) {
        parts.push(
          `${result.updated} ${
            result.updated === 1
              ? `${unitSingular} atualizado`
              : `${unitPlural} atualizados`
          }`
        );
      }
      setSuccessMessage(
        parts.length > 0
          ? `${parts.join(' e ')} com sucesso.`
          : `Todos os ${unitPlural} desta lista já estavam na biblioteca.`
      );
      setCandidates([]);
      setPreviewLabel(null);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : `Falha ao importar ${unitPlural}.`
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

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-[580px]">
        <DialogHeader>
          <DialogTitle>Importar e exportar biblioteca</DialogTitle>
          <DialogDescription>
            Traga sua coleção do Playnite, Steam, MyAnimeList, AniList ou faça
            backup em JSON e CSV.
          </DialogDescription>
        </DialogHeader>

        {/* Apple Segmented Control */}
        <div
          role="tablist"
          aria-label="Modo de transferência"
          className="mt-5 grid grid-cols-2 rounded-[11px] bg-[var(--bg-subtle)] p-1 border border-[var(--border-hairline)]"
        >
          {(
            [
              { id: 'import', label: 'Importar' },
              { id: 'export', label: 'Exportar' },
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
                  'relative h-8 rounded-[8px] text-[13px] font-medium transition-colors cursor-pointer',
                  active
                    ? 'text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                )}
              >
                {active && (
                  <motion.span
                    layoutId="import-export-segment"
                    transition={APPLE_SPRING}
                    className="absolute inset-0 rounded-[8px] bg-[var(--bg-surface)] shadow-[0_1px_3px_rgba(0,0,0,0.08)]"
                  />
                )}
                <span className="relative z-10">{tab.label}</span>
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
                <span>Arquivo (JSON/CSV)</span>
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
                <span>Steam</span>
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
                <span>MyAnimeList</span>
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
                <span>AniList</span>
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
                <input
                  ref={fileInputRef}
                  id="library-import-file-input"
                  type="file"
                  accept=".json,.csv,application/json,text/csv"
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
                  className="flex w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)]/55 px-5 py-7 text-center transition-colors hover:border-[var(--accent)] hover:bg-[var(--bg-subtle)] cursor-pointer"
                >
                  <Upload className="h-5 w-5 text-[var(--text-secondary)]" />
                  <div className="space-y-0.5">
                    <p className="text-[13.5px] font-medium text-[var(--text-primary)]">
                      Clique para selecionar ou arraste um arquivo .json ou .csv
                    </p>
                    <p className="text-[12px] text-[var(--text-tertiary)]">
                      Compatível com REPLAY, Playnite (JSON/CSV), Epic/Heroic e
                      planilhas
                    </p>
                  </div>
                </button>
              </div>
            ) : importMode === 'steam' ? (
              <form onSubmit={handleFetchSteamProfile} className="space-y-2.5">
                <label
                  htmlFor="steam-profile-input"
                  className="block text-[12.5px] font-medium text-[var(--text-primary)]"
                >
                  SteamID64, nome personalizado ou link do perfil
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="steam-profile-input"
                    type="text"
                    value={steamProfileInput}
                    onChange={(e) => setSteamProfileInput(e.target.value)}
                    placeholder="Ex: steamcommunity.com/id/seu_perfil"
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
                      <span>Buscar</span>
                    )}
                  </Button>
                </div>
                <p className="text-[12px] text-[var(--text-tertiary)]">
                  O perfil Steam precisa estar com “Detalhes dos jogos” definido
                  como Público nas configurações de privacidade.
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
                  {importMode === 'anilist'
                    ? 'Nome de usuário do AniList'
                    : 'Nome de usuário do MyAnimeList'}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="anime-account-input"
                    type="text"
                    value={animeUsernameInput}
                    onChange={(e) => setAnimeUsernameInput(e.target.value)}
                    placeholder={
                      importMode === 'anilist'
                        ? 'Ex: seu_usuario_anilist'
                        : 'Ex: seu_usuario_mal'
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
                      <span>Buscar</span>
                    )}
                  </Button>
                </div>
                <p className="text-[12px] text-[var(--text-tertiary)]">
                  {importMode === 'anilist'
                    ? 'Importa capas, sinopses, episódios assistidos e notas diretamente da API pública do AniList.'
                    : 'Importa sua lista pública do MyAnimeList com capas em alta resolução e progresso de episódios.'}
                </p>
              </form>
            )}

            {/* Preview of Parsed Games */}
            {candidates.length > 0 && (
              <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/55 p-4 space-y-3.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-[13px] font-semibold text-[var(--text-primary)]">
                    {previewLabel}
                  </p>
                  <p className="text-[12px] text-[var(--text-secondary)] tabular-nums">
                    {partition.fresh.length} novos ·{' '}
                    {partition.duplicates.length} já na biblioteca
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
                        <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                          {item.title}
                        </p>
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
                      + {candidates.length - 25} {unitPlural} adicionais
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
                      Atualizar{' '}
                      {isAnimeBatch ? 'episódios assistidos' : 'horas jogadas'}{' '}
                      dos {partition.duplicates.length} {unitPlural} já
                      existentes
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
                    Cancelar
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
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
                      return importing
                        ? `Importando ${count} ${label}...`
                        : `Importar ${count} ${label}`;
                    })()}
                  </Button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => void onExportJson()}
                className="flex flex-col items-start gap-2.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 p-4 text-left transition-colors hover:border-[var(--accent)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--accent)]">
                  <FileJson className="h-4.5 w-4.5" />
                </div>
                <div className="space-y-0.5">
                  <p className="text-[14px] font-semibold text-[var(--text-primary)]">
                    Backup completo (.json)
                  </p>
                  <p className="text-[12px] leading-relaxed text-[var(--text-secondary)]">
                    Inclui notas, diário de sessões, objetivos, avaliações e
                    capas ({existingGames.length} títulos).
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[var(--accent)]">
                  <Download className="h-3.5 w-3.5" />
                  Baixar JSON
                </span>
              </button>

              <button
                type="button"
                onClick={onExportCsv}
                className="flex flex-col items-start gap-2.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 p-4 text-left transition-colors hover:border-[var(--accent)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-primary)]">
                  <FileSpreadsheet className="h-4.5 w-4.5" />
                </div>
                <div className="space-y-0.5">
                  <p className="text-[14px] font-semibold text-[var(--text-primary)]">
                    Planilha (.csv)
                  </p>
                  <p className="text-[12px] leading-relaxed text-[var(--text-secondary)]">
                    Formato universal compatível com Apple Numbers, Excel,
                    Notion e Playnite.
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[var(--accent)]">
                  <Download className="h-3.5 w-3.5" />
                  Baixar CSV
                </span>
              </button>
            </div>

            {/* Quiet API Endpoint Info */}
            <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/55 p-3.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[12px] font-medium text-[var(--text-secondary)]">
                  Endpoint autenticado de exportação
                </p>
                <button
                  type="button"
                  onClick={() => void handleCopyEndpoint()}
                  className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
                >
                  {copiedEndpoint ? (
                    <>
                      <Check className="h-3 w-3" />
                      <span>Copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>Copiar URL</span>
                    </>
                  )}
                </button>
              </div>
              <p className="truncate font-mono text-[11.5px] text-[var(--text-tertiary)]">
                GET {exportEndpointUrl}
              </p>
              <p className="text-[11.5px] text-[var(--text-tertiary)]">
                {isSignedIn
                  ? 'Sua conta está conectada: o download JSON usa diretamente este endpoint.'
                  : 'Conecte sua conta Google para sincronizar na nuvem e consultar este endpoint com token Bearer.'}
              </p>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

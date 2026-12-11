import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Check,
  Compass,
  EyeOff,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  ThumbsDown,
  X,
} from 'lucide-react';
import { useI18n } from '@/src/hooks/useI18n';
import { buildApiUrl } from '@/src/lib/api';
import { ANIME_GENRES, type GameItem, type GameFormInput } from '@/src/lib/games-logic';
import { APPLE_EASE } from '@/src/lib/motion';
import type { UserTasteProfileSeed } from '@/src/lib/onboarding';
import {
  buildHardExclusionIndex,
  buildHierarchicalTasteProfile,
  loadConciergeFeedback,
  saveConciergeFeedback,
  type ConciergeFeedbackItem,
  type RecommendationMoodId,
  type VerifiedRecommendationCard,
} from '@/src/lib/recommender-engine';
import { cn } from '@/src/lib/utils';

interface RecommendationConciergeDialogProps {
  open: boolean;
  onClose: () => void;
  profileId: string;
  library: GameItem[];
  onboardingTaste?: UserTasteProfileSeed | null;
  onAddAnimeToLibrary: (input: GameFormInput) => Promise<void> | void;
}

interface ConciergeResponsePayload {
  summary?: string;
  recommendations?: VerifiedRecommendationCard[];
  diagnostics?: {
    excludedLibraryCount: number;
    blockedFranchiseCount: number;
    graphCandidatesScanned: number;
    unseenPoolSize: number;
  };
  groundingSources?: Array<{ title: string; uri: string }>;
  error?: string;
}

function mapAniListGenresToLibraryGenre(genres: string[]): string {
  const joined = genres.join(' ').toLowerCase();
  if (joined.includes('sci-fi') || joined.includes('science fiction'))
    return 'Ficção Científica';
  if (joined.includes('fantasy')) return 'Fantasia';
  if (joined.includes('drama')) return 'Drama';
  if (joined.includes('slice of life')) return 'Slice of Life';
  if (joined.includes('mystery') || joined.includes('thriller') || joined.includes('psychological'))
    return 'Mistério';
  if (joined.includes('comedy')) return 'Comédia';
  if (joined.includes('adventure')) return 'Aventura';
  if (joined.includes('action')) return 'Ação';
  return ANIME_GENRES[0];
}

export function RecommendationConciergeDialog({
  open,
  onClose,
  profileId,
  library,
  onboardingTaste,
  onAddAnimeToLibrary,
}: RecommendationConciergeDialogProps) {
  const { locale } = useI18n();
  const prefersReducedMotion = Boolean(useReducedMotion());

  const [mood, setMood] = useState<RecommendationMoodId>('dna_hidden_gems');
  const [prompt, setPrompt] = useState('');
  const [includeWebSearch, setIncludeWebSearch] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<string>('');
  const [cards, setCards] = useState<VerifiedRecommendationCard[]>([]);
  const [diagnostics, setDiagnostics] = useState<ConciergeResponsePayload['diagnostics'] | null>(
    null
  );
  const [groundingSources, setGroundingSources] = useState<Array<{ title: string; uri: string }>>(
    []
  );
  const [addedIds, setAddedIds] = useState<Record<number, boolean>>({});
  const [feedback, setFeedback] = useState<ConciergeFeedbackItem[]>(() =>
    loadConciergeFeedback(profileId)
  );

  useEffect(() => {
    setFeedback(loadConciergeFeedback(profileId));
  }, [profileId]);

  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const copy = useMemo(() => {
    if (locale === 'en') {
      return {
        title: 'AI Curator',
        subtitle:
          'Zero-repeat anime recommendations powered by franchise graph blocking, Graph RAG, and your negative preferences.',
        placeholder:
          'Describe what you want (e.g., tight psychological mystery under 24 eps, no isekai, no ecchi)…',
        searchBtn: 'Curate recommendations',
        searching: 'Analyzing DNA & blocking watched franchises…',
        webToggle: 'Include live web search',
        moods: [
          { id: 'dna_hidden_gems' as const, label: 'Hidden gems in my DNA' },
          { id: 'fresh_contrast' as const, label: 'Break my current bubble' },
          { id: 'short_complete' as const, label: 'Short & complete (≤ 24 eps)' },
          { id: 'recent_seasonal' as const, label: 'Recent releases (2024–2026)' },
        ],
        guardrail: (libCount: number, feedbackCount: number) =>
          `${libCount} library titles + related franchises blocked${feedbackCount > 0 ? ` · ${feedbackCount} taste adjustments` : ''}`,
        diagnosticsLine: (blockedFranchises: number, scanned: number) =>
          `${blockedFranchises} franchise entries blocked · ${scanned} graph candidates evaluated · 0 already-watched`,
        addToList: 'Plan to Watch',
        added: 'In Library',
        alreadySeen: 'Already seen',
        notInterested: 'Not for me',
        connectedLabel: 'Linked to',
        matchLabel: 'match',
        emptyHint:
          'Pick a mood or describe what you feel like watching. Your watched list, sequels, spin-offs, and dropped patterns are excluded automatically.',
        sourcesLabel: 'Web sources',
        closeAria: 'Close AI Curator',
        dnaSummaryLabel: 'Active DNA',
      };
    }
    if (locale === 'ja') {
      return {
        title: 'AI キュレーター',
        subtitle:
          '視聴済み作品・関連フランチャイズを完全除外し、あなたの好みと苦手な傾向から高精度におすすめを厳選します。',
        placeholder:
          '気分や条件を入力（例：24話以内の心理サスペンス、異世界・お色気なし）…',
        searchBtn: 'おすすめを探す',
        searching: '視聴履歴と関連作を除外して分析中…',
        webToggle: 'Web 検索を含める',
        moods: [
          { id: 'dna_hidden_gems' as const, label: '隠れた名作 (DNA 一致)' },
          { id: 'fresh_contrast' as const, label: 'いつもと違う切り口' },
          { id: 'short_complete' as const, label: '短期完結 (24話以内)' },
          { id: 'recent_seasonal' as const, label: '最新・話題作 (2024–2026)' },
        ],
        guardrail: (libCount: number, feedbackCount: number) =>
          `ライブラリ ${libCount} 作品と関連作を除外済み${feedbackCount > 0 ? ` · フィードバック ${feedbackCount} 件` : ''}`,
        diagnosticsLine: (blockedFranchises: number, scanned: number) =>
          `関連フランチャイズ ${blockedFranchises} 件を除外 · 候補 ${scanned} 件を解析 · 重複 0 件`,
        addToList: '見たいリストに追加',
        added: '追加済み',
        alreadySeen: '視聴済み',
        notInterested: '興味なし',
        connectedLabel: '関連するお気に入り',
        matchLabel: '一致',
        emptyHint:
          'ムードを選ぶか条件を入力してください。視聴済み・続編・スピンオフ・視聴中止の傾向は自動で除外されます。',
        sourcesLabel: '参照元',
        closeAria: 'AI キュレーターを閉じる',
        dnaSummaryLabel: '現在の傾向',
      };
    }
    return {
      title: 'Curadoria IA',
      subtitle:
        'Recomendações sem repetições com bloqueio de franquias já vistas, Graph RAG e preferências negativas.',
      placeholder:
        'Descreva o que busca (ex: suspense psicológico fechado em até 24 eps, sem isekai e sem ecchi)…',
      searchBtn: 'Curar recomendações',
      searching: 'Analisando seu DNA e bloqueando franquias já vistas…',
      webToggle: 'Incluir busca ao vivo na Web',
      moods: [
        { id: 'dna_hidden_gems' as const, label: 'Joias escondidas no meu DNA' },
        { id: 'fresh_contrast' as const, label: 'Sair da minha bolha' },
        { id: 'short_complete' as const, label: 'Curto e fechado (≤ 24 eps)' },
        { id: 'recent_seasonal' as const, label: 'Estreias recentes (2024–2026)' },
      ],
      guardrail: (libCount: number, feedbackCount: number) =>
        `${libCount} títulos da biblioteca + franquias relacionadas bloqueados${feedbackCount > 0 ? ` · ${feedbackCount} ajustes de gosto` : ''}`,
      diagnosticsLine: (blockedFranchises: number, scanned: number) =>
        `${blockedFranchises} entradas de franquias bloqueadas · ${scanned} candidatos no grafo analisados · 0 já vistos`,
      addToList: 'Quero assistir',
      added: 'Na biblioteca',
      alreadySeen: 'Já vi',
      notInterested: 'Não me interessa',
      connectedLabel: 'Conectado a',
      matchLabel: 'afinidade',
      emptyHint:
        'Escolha um foco ou escreva o que quer assistir (incluindo o que evitar). Toda sua biblioteca, continuações, OVAs e padrões abandonados são filtrados automaticamente.',
      sourcesLabel: 'Fontes da Web',
      closeAria: 'Fechar Curadoria IA',
      dnaSummaryLabel: 'Seu DNA ativo',
    };
  }, [locale]);

  const exclusionIndex = useMemo(
    () => buildHardExclusionIndex(library, feedback),
    [library, feedback]
  );

  const tasteProfile = useMemo(
    () => buildHierarchicalTasteProfile(library, onboardingTaste, feedback),
    [library, onboardingTaste, feedback]
  );

  const runCuratorQuery = useCallback(
    async (overrideMood?: RecommendationMoodId, overridePrompt?: string) => {
      const effectiveMood = overrideMood ?? mood;
      const effectivePrompt = (overridePrompt ?? prompt).trim();

      setLoading(true);
      setError(null);

      try {
        const seedMalIds = tasteProfile.enduringDna.topFavorites
          .map((item) => item.malId)
          .filter((id): id is number => typeof id === 'number' && id > 0)
          .slice(0, 14);

        const res = await fetch(buildApiUrl('/api/recommendations/query'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: effectivePrompt,
            mood: effectiveMood,
            locale,
            includeWebSearch: includeWebSearch || effectiveMood === 'recent_seasonal',
            excludedMalIds: [...exclusionIndex.malIds],
            excludedAnilistIds: [...exclusionIndex.anilistIds],
            excludedTitles: library
              .filter((g) => g.mediaType === 'anime')
              .map((g) => g.title)
              .concat(feedback.map((f) => f.title)),
            seedMalIds,
            tasteProfile,
          }),
        });

        const payload = (await res.json().catch(() => ({}))) as ConciergeResponsePayload;
        if (!res.ok) {
          setError(
            payload.error ||
              (locale === 'en'
                ? 'Could not fetch AI recommendations right now.'
                : 'Não foi possível gerar recomendações agora.')
          );
          return;
        }

        setSummary(payload.summary ?? '');
        setCards(payload.recommendations ?? []);
        setDiagnostics(payload.diagnostics ?? null);
        setGroundingSources(payload.groundingSources ?? []);
      } catch {
        setError(
          locale === 'en'
            ? 'Network error contacting the AI Curator.'
            : 'Erro de conexão com a Curadoria IA.'
        );
      } finally {
        setLoading(false);
      }
    },
    [exclusionIndex, feedback, includeWebSearch, library, locale, mood, prompt, tasteProfile]
  );

  const handleFeedback = useCallback(
    (card: VerifiedRecommendationCard, reason: 'already_watched' | 'not_interested') => {
      const nextEntry: ConciergeFeedbackItem = {
        anilistId: card.anilistId,
        malId: card.malId,
        title: card.title,
        reason,
        genres: card.genres,
        tags: card.vibeTags,
        createdAt: new Date().toISOString(),
      };
      setFeedback((prev) => {
        const updated = [
          nextEntry,
          ...prev.filter((item) => item.anilistId !== card.anilistId),
        ];
        saveConciergeFeedback(profileId, updated);
        return updated;
      });
      setCards((prev) => prev.filter((item) => item.anilistId !== card.anilistId));
    },
    [profileId]
  );

  const handleAddCard = useCallback(
    async (card: VerifiedRecommendationCard) => {
      setAddedIds((prev) => ({ ...prev, [card.anilistId]: true }));
      await onAddAnimeToLibrary({
        mediaType: 'anime',
        title: card.title,
        developer: card.studios[0] || 'Estúdio independente',
        platform: 'MyAnimeList',
        genre: mapAniListGenresToLibraryGenre(card.genres),
        releaseYear: card.seasonYear ?? new Date().getFullYear(),
        status: 'wishlist',
        rating: null,
        hoursPlayed: 0,
        isFavorite: false,
        coverUrl: card.coverUrl || null,
        summary: card.whyItFits,
        notes: card.whyItFits,
        episodesWatched: 0,
        totalEpisodes: card.episodes ?? null,
        externalId: card.malId ? `mal:${card.malId}` : `anilist:${card.anilistId}`,
      });
    },
    [onAddAnimeToLibrary]
  );

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={copy.title}
          data-testid="ai-curator-dialog"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: prefersReducedMotion ? 0.01 : 0.2, ease: APPLE_EASE }}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
          className="fixed inset-0 z-[65] flex items-center justify-center bg-black/48 dark:bg-black/68 backdrop-blur-md p-3 sm:p-6"
        >
          <motion.div
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 14, scale: 0.98 }
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 10, scale: 0.985 }
            }
            transition={{ duration: prefersReducedMotion ? 0.01 : 0.24, ease: APPLE_EASE }}
            className="relative flex max-h-[min(92dvh,860px)] w-full max-w-[960px] flex-col overflow-hidden rounded-[24px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)] shadow-[0_32px_90px_rgba(0,0,0,0.45)]"
          >
            {/* Header */}
            <div className="shrink-0 border-b border-[var(--border-hairline)] px-5 py-4 sm:px-7">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-[var(--accent)]/14 text-[var(--accent)]">
                      <Compass className="h-4.5 w-4.5" strokeWidth={2} />
                    </span>
                    <h2 className="apple-display text-[20px] sm:text-[22px] font-semibold tracking-[-0.025em] text-[var(--text-primary)]">
                      {copy.title}
                    </h2>
                  </div>
                  <p className="mt-1 text-[13px] leading-[1.45] text-[var(--text-secondary)]">
                    {copy.subtitle}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label={copy.closeAria}
                  data-testid="ai-curator-close-button"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Guardrail Status Line */}
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] text-[var(--text-secondary)]">
                <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                  <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent)]" strokeWidth={2} />
                  <span>
                    {copy.guardrail(tasteProfile.totalAnimeInLibrary, feedback.length)}
                  </span>
                </span>
                {tasteProfile.enduringDna.weightedGenres.length > 0 && (
                  <span className="text-[var(--text-tertiary)] truncate">
                    {copy.dnaSummaryLabel}:{' '}
                    {tasteProfile.enduringDna.weightedGenres
                      .slice(0, 3)
                      .map((g) => g.genre)
                      .join(' · ')}
                  </span>
                )}
              </div>
            </div>

            {/* Query Controls */}
            <div className="shrink-0 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/35 px-5 py-4 sm:px-7 space-y-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runCuratorQuery();
                }}
                className="flex flex-col sm:flex-row gap-2"
              >
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-tertiary)]" />
                  <input
                    type="text"
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder={copy.placeholder}
                    data-testid="ai-curator-prompt-input"
                    className="h-10 w-full rounded-[12px] border border-[var(--border-strong)] bg-[var(--bg-surface)] pl-10 pr-3.5 text-[13.5px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  data-testid="ai-curator-submit-button"
                  className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-[12px] bg-[var(--accent)] px-4 text-[13.5px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {loading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" strokeWidth={2} />
                  )}
                  <span>{copy.searchBtn}</span>
                </button>
              </form>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {copy.moods.map((item) => {
                    const active = mood === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setMood(item.id);
                          if (cards.length > 0 || !prompt.trim()) {
                            void runCuratorQuery(item.id, prompt);
                          }
                        }}
                        data-testid={`ai-curator-mood-${item.id}`}
                        className={cn(
                          'rounded-full border px-3 py-1 text-[12px] font-medium transition-colors cursor-pointer',
                          active
                            ? 'border-[var(--accent)] bg-[var(--bg-active)] text-[var(--accent)]'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                        )}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={includeWebSearch}
                  onClick={() => setIncludeWebSearch((prev) => !prev)}
                  data-testid="ai-curator-web-toggle"
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-medium transition-colors cursor-pointer',
                    includeWebSearch
                      ? 'border-[var(--accent)] bg-[var(--bg-active)] text-[var(--accent)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  )}
                >
                  <Globe className="h-3.5 w-3.5" />
                  <span>{copy.webToggle}</span>
                </button>
              </div>
            </div>

            {/* Results Viewport */}
            <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-7">
              {loading && (
                <div
                  data-testid="ai-curator-loading"
                  className="flex flex-col items-center justify-center py-16 text-center"
                >
                  <Loader2 className="h-7 w-7 animate-spin text-[var(--accent)]" />
                  <p className="mt-3 text-[14px] font-medium text-[var(--text-primary)]">
                    {copy.searching}
                  </p>
                </div>
              )}

              {!loading && error && (
                <div
                  role="alert"
                  data-testid="ai-curator-error"
                  className="rounded-[16px] border border-[var(--danger)]/30 bg-[var(--danger)]/8 px-4 py-3.5 text-[13px] text-[var(--danger)] flex items-center justify-between gap-3"
                >
                  <span>{error}</span>
                  <button
                    type="button"
                    onClick={() => void runCuratorQuery()}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--danger)]/35 px-3 py-1 text-[12px] font-medium hover:bg-[var(--danger)]/10 cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>{locale === 'en' ? 'Retry' : 'Tentar novamente'}</span>
                  </button>
                </div>
              )}

              {!loading && !error && cards.length === 0 && (
                <div
                  data-testid="ai-curator-empty"
                  className="flex flex-col items-center justify-center py-14 text-center max-w-[520px] mx-auto"
                >
                  <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--bg-subtle)] text-[var(--accent)]">
                    <Sparkles className="h-6 w-6" strokeWidth={1.8} />
                  </span>
                  <p className="mt-4 text-[14px] leading-[1.6] text-[var(--text-secondary)]">
                    {summary || copy.emptyHint}
                  </p>
                </div>
              )}

              {!loading && !error && cards.length > 0 && (
                <div className="space-y-5">
                  {(summary || diagnostics) && (
                    <div className="rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 px-4 py-3 space-y-1">
                      {summary && (
                        <p
                          data-testid="ai-curator-summary"
                          className="text-[13.5px] leading-[1.55] text-[var(--text-primary)]"
                        >
                          {summary}
                        </p>
                      )}
                      {diagnostics && (
                        <p className="text-[11.5px] text-[var(--text-tertiary)] tabular-nums">
                          {copy.diagnosticsLine(
                            diagnostics.blockedFranchiseCount,
                            diagnostics.graphCandidatesScanned
                          )}
                        </p>
                      )}
                    </div>
                  )}

                  <div
                    data-testid="ai-curator-results-grid"
                    className="grid grid-cols-1 md:grid-cols-2 gap-4"
                  >
                    <AnimatePresence initial={false}>
                      {cards.map((card) => {
                        const isAdded = Boolean(addedIds[card.anilistId]);
                        return (
                          <motion.article
                            key={card.anilistId}
                            layout={!prefersReducedMotion}
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.96 }}
                            transition={{ duration: 0.2, ease: APPLE_EASE }}
                            data-testid={`ai-curator-card-${card.anilistId}`}
                            className="flex gap-3.5 rounded-[18px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5 shadow-[0_2px_10px_rgba(0,0,0,0.04)]"
                          >
                            <div className="h-[138px] w-[96px] shrink-0 overflow-hidden rounded-[11px] bg-[var(--bg-subtle)] ring-1 ring-[var(--cover-ring)]">
                              <img
                                src={card.coverUrl}
                                alt={card.title}
                                loading="lazy"
                                className="h-full w-full object-cover"
                              />
                            </div>

                            <div className="flex min-w-0 flex-1 flex-col justify-between gap-2.5">
                              <div className="space-y-1">
                                <div className="flex items-start justify-between gap-2">
                                  <h3 className="line-clamp-1 text-[14.5px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                                    {card.title}
                                  </h3>
                                  <span className="shrink-0 rounded-full bg-[var(--bg-active)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)] tabular-nums">
                                    {card.matchScore}% {copy.matchLabel}
                                  </span>
                                </div>

                                <p className="text-[11.5px] text-[var(--text-tertiary)] truncate tabular-nums">
                                  {[
                                    card.seasonYear,
                                    card.episodes ? `${card.episodes} eps` : card.format,
                                    card.studios[0],
                                    card.averageScore
                                      ? `${(card.averageScore / 10).toFixed(1)}★`
                                      : null,
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </p>

                                <p className="text-[12.5px] font-medium text-[var(--text-primary)] line-clamp-1">
                                  {card.headline}
                                </p>
                                <p className="text-[12px] leading-[1.45] text-[var(--text-secondary)] line-clamp-3">
                                  {card.whyItFits}
                                </p>

                                {card.connectedTo.length > 0 && (
                                  <p className="text-[11px] text-[var(--text-tertiary)] truncate">
                                    {copy.connectedLabel}: {card.connectedTo.join(', ')}
                                  </p>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                <button
                                  type="button"
                                  disabled={isAdded}
                                  onClick={() => void handleAddCard(card)}
                                  data-testid={`ai-curator-add-${card.anilistId}`}
                                  className={cn(
                                    'inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-medium transition-colors cursor-pointer',
                                    isAdded
                                      ? 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] cursor-default'
                                      : 'bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)]'
                                  )}
                                >
                                  {isAdded ? (
                                    <Check className="h-3 w-3" strokeWidth={2.4} />
                                  ) : (
                                    <Plus className="h-3 w-3" strokeWidth={2.4} />
                                  )}
                                  <span>{isAdded ? copy.added : copy.addToList}</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleFeedback(card, 'already_watched')}
                                  data-testid={`ai-curator-seen-${card.anilistId}`}
                                  className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--border-hairline)] px-2.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                                >
                                  <EyeOff className="h-3 w-3" />
                                  <span>{copy.alreadySeen}</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleFeedback(card, 'not_interested')}
                                  data-testid={`ai-curator-dislike-${card.anilistId}`}
                                  className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--border-hairline)] px-2.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:border-[var(--danger)]/40 hover:text-[var(--danger)] transition-colors cursor-pointer"
                                >
                                  <ThumbsDown className="h-3 w-3" />
                                  <span>{copy.notInterested}</span>
                                </button>
                              </div>
                            </div>
                          </motion.article>
                        );
                      })}
                    </AnimatePresence>
                  </div>

                  {groundingSources.length > 0 && (
                    <div className="border-t border-[var(--border-hairline)] pt-3 flex flex-wrap items-center gap-2 text-[11.5px] text-[var(--text-tertiary)]">
                      <span className="font-medium">{copy.sourcesLabel}:</span>
                      {groundingSources
                        .filter((src) => /^https?:\/\//i.test(src.uri))
                        .map((src) => (
                          <a
                            key={src.uri}
                            href={src.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="rounded-full border border-[var(--border-hairline)] px-2.5 py-0.5 text-[var(--accent)] hover:bg-[var(--bg-subtle)] truncate max-w-[220px]"
                          >
                            {src.title}
                          </a>
                        ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

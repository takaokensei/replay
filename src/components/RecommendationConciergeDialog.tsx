import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowUpRight,
  Check,
  ChevronRight,
  EyeOff,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  ThumbsDown,
  X,
} from 'lucide-react';
import { GameCover } from '@/src/components/GameCover';
import { RecommendationAnimeDetailView } from '@/src/components/RecommendationAnimeDetailView';
import { useI18n } from '@/src/hooks/useI18n';
import { prefetchAnimeDetails } from '@/src/lib/anime-details-cache';
import { buildApiUrl } from '@/src/lib/api';
import { ANIME_GENRES, type GameItem, type GameFormInput } from '@/src/lib/games-logic';
import { APPLE_EASE, APPLE_SPRING_SNAPPY } from '@/src/lib/motion';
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

interface LastDismissedState {
  card: VerifiedRecommendationCard;
  index: number;
  reason: 'already_watched' | 'not_interested';
}

function mapAniListGenresToLibraryGenre(genres: string[]): string {
  const joined = genres.join(' ').toLowerCase();
  if (joined.includes('sci-fi') || joined.includes('science fiction'))
    return 'Ficção Científica';
  if (joined.includes('fantasy')) return 'Fantasia';
  if (joined.includes('drama')) return 'Drama';
  if (joined.includes('slice of life')) return 'Slice of Life';
  if (
    joined.includes('mystery') ||
    joined.includes('thriller') ||
    joined.includes('psychological')
  )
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
  const [loadingStageIndex, setLoadingStageIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<string>('');
  const [cards, setCards] = useState<VerifiedRecommendationCard[]>([]);
  const [diagnostics, setDiagnostics] =
    useState<ConciergeResponsePayload['diagnostics'] | null>(null);
  const [groundingSources, setGroundingSources] = useState<
    Array<{ title: string; uri: string }>
  >([]);
  const [addedIds, setAddedIds] = useState<Record<number, boolean>>({});
  const [selectedCard, setSelectedCard] =
    useState<VerifiedRecommendationCard | null>(null);
  const [lastDismissed, setLastDismissed] = useState<LastDismissedState | null>(null);
  const [hasScrolled, setHasScrolled] = useState(false);
  const [feedback, setFeedback] = useState<ConciergeFeedbackItem[]>(() =>
    loadConciergeFeedback(profileId)
  );
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setFeedback(loadConciergeFeedback(profileId));
  }, [profileId]);

  useEffect(() => {
    if (!open) {
      setSelectedCard(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (selectedCard) {
          setSelectedCard(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose, selectedCard]);

  // Cycle contextual progress stages while curating (Apple HIG Generative AI feedback)
  useEffect(() => {
    if (!loading) {
      setLoadingStageIndex(0);
      return;
    }
    const timer = window.setInterval(() => {
      setLoadingStageIndex((prev) => (prev < 2 ? prev + 1 : prev));
    }, 2200);
    return () => window.clearInterval(timer);
  }, [loading]);

  const copy = useMemo(() => {
    if (locale === 'en') {
      return {
        title: 'AI Curator',
        subtitle:
          'Spoiler-free anime recommendations filtered against your watched history, sequels, and taste profile.',
        placeholder:
          'Describe what you want (e.g., psychological mystery under 24 eps, no isekai)…',
        searchBtn: 'Curate',
        searchingBtn: 'Curating',
        loadingStages: [
          'Blocking watched titles and related franchises…',
          'Cross-checking MyAnimeList IDs with the AniList graph…',
          'Selecting unseen matches without spoilers…',
        ],
        webToggle: 'Web search',
        moods: [
          { id: 'dna_hidden_gems' as const, label: 'DNA Gems' },
          { id: 'fresh_contrast' as const, label: 'New Horizons' },
          { id: 'short_complete' as const, label: 'Short (≤ 24 ep)' },
          { id: 'recent_seasonal' as const, label: 'Recent (24–26)' },
        ],
        moodGroupAria: 'Curation mode',
        guardrail: (libCount: number, feedbackCount: number) =>
          `${libCount} library titles & franchises excluded${feedbackCount > 0 ? ` · ${feedbackCount} ${feedbackCount === 1 ? 'taste note' : 'taste notes'}` : ''}`,
        diagnosticsLine: (blockedFranchises: number, scanned: number) =>
          `${blockedFranchises} franchise entries blocked · ${scanned} candidates evaluated · 0 repeats`,
        addToList: 'Plan to Watch',
        added: 'In Library',
        alreadySeen: 'Seen',
        alreadySeenTitle: 'Mark as already seen',
        notInterested: 'Skip',
        notInterestedTitle: 'Not for me',
        viewDetails: 'Details',
        connectedLabel: 'Because you liked',
        matchSuffix: '% match',
        emptyTitle: 'Ready to discover something new',
        emptyHint:
          'Pick a mode above or describe a mood, pacing, or themes to avoid. Every watched entry, sequel, spin-off, and dropped pattern is excluded automatically.',
        quickPrompts: [
          'Tight psychological thriller under 24 eps',
          'Atmospheric fantasy with mature writing',
          'Quiet slice of life, no melodrama',
        ],
        sourcesLabel: 'Web sources',
        closeAria: 'Close AI Curator',
        clearPromptAria: 'Clear prompt',
        dnaSummaryLabel: 'DNA',
        undoDismissed: (title: string, reason: 'already_watched' | 'not_interested') =>
          reason === 'already_watched'
            ? `“${title}” marked as already seen`
            : `“${title}” hidden from future recommendations`,
        undoAction: 'Undo',
        retry: 'Try again',
        aiDisclosure:
          'AI-generated suggestions cross-referencing your library (MyAnimeList IDs) with the AniList recommendation graph and MyAnimeList details · May occasionally contain inaccuracies.',
      };
    }
    if (locale === 'ja') {
      return {
        title: 'AI キュレーター',
        subtitle:
          '視聴済み作品や関連シリーズを自動除外し、あなたの好みからネタバレなしで厳選します。',
        placeholder:
          '気分や条件を入力（例：24話以内の心理サスペンス、異世界なし）…',
        searchBtn: '探す',
        searchingBtn: '分析中',
        loadingStages: [
          '視聴済み作品と関連シリーズを除外しています…',
          'MyAnimeList ID と AniList 推薦グラフを照合しています…',
          '未視聴の作品をネタバレなしで厳選しています…',
        ],
        webToggle: 'Web 検索',
        moods: [
          { id: 'dna_hidden_gems' as const, label: '隠れた名作' },
          { id: 'fresh_contrast' as const, label: '新しい切り口' },
          { id: 'short_complete' as const, label: '短期完結' },
          { id: 'recent_seasonal' as const, label: '最新作' },
        ],
        moodGroupAria: 'キュレーションモード',
        guardrail: (libCount: number, feedbackCount: number) =>
          `${libCount} 作品と関連作を除外済み${feedbackCount > 0 ? ` · 調整 ${feedbackCount} 件` : ''}`,
        diagnosticsLine: (blockedFranchises: number, scanned: number) =>
          `関連作 ${blockedFranchises} 件を除外 · 候補 ${scanned} 件を解析 · 重複 0 件`,
        addToList: '見たいに追加',
        added: 'ライブラリ済み',
        alreadySeen: '視聴済み',
        alreadySeenTitle: '視聴済みとして除外',
        notInterested: '除外',
        notInterestedTitle: '興味なし',
        viewDetails: '詳細を見る',
        connectedLabel: '関連作品',
        matchSuffix: '% 一致',
        emptyTitle: 'まだ見ぬ作品を見つけましょう',
        emptyHint:
          'モードを選ぶか見たい気分を入力してください。視聴済み・続編・スピンオフ・視聴中止の傾向は自動で除外されます。',
        quickPrompts: [
          '24話以内で完結する心理サスペンス',
          '世界観が深い大人向けファンタジー',
          '落ち着いた雰囲気の日常作品',
        ],
        sourcesLabel: '参照元',
        closeAria: 'AI キュレーターを閉じる',
        clearPromptAria: '入力をクリア',
        dnaSummaryLabel: '傾向',
        undoDismissed: (title: string, reason: 'already_watched' | 'not_interested') =>
          reason === 'already_watched'
            ? `「${title}」を視聴済みとして除外しました`
            : `「${title}」を今後の候補から除外しました`,
        undoAction: '元に戻す',
        retry: '再試行',
        aiDisclosure:
          'ライブラリの MyAnimeList ID と AniList の推薦グラフ・MyAnimeList 作品データを照合した AI 提案です。内容に誤りが含まれる場合があります。',
      };
    }
    return {
      title: 'Curadoria IA',
      subtitle:
        'Recomendações sem spoilers com bloqueio automático de franquias já assistidas e respeito ao seu DNA.',
      placeholder:
        'Descreva o que busca (ex: suspense psicológico até 24 eps, sem isekai)…',
      searchBtn: 'Curar',
      searchingBtn: 'Curando',
      loadingStages: [
        'Bloqueando títulos da biblioteca e franquias relacionadas…',
        'Cruzando IDs do MyAnimeList com o grafo do AniList…',
        'Selecionando obras inéditas sem spoilers…',
      ],
      webToggle: 'Busca web',
      moods: [
        { id: 'dna_hidden_gems' as const, label: 'Joias do DNA' },
        { id: 'fresh_contrast' as const, label: 'Fora da bolha' },
        { id: 'short_complete' as const, label: 'Curtos (≤ 24)' },
        { id: 'recent_seasonal' as const, label: 'Recentes' },
      ],
      moodGroupAria: 'Modo de curadoria',
      guardrail: (libCount: number, feedbackCount: number) =>
        `${libCount} títulos e franquias excluídos${feedbackCount > 0 ? ` · ${feedbackCount} ${feedbackCount === 1 ? 'ajuste' : 'ajustes'}` : ''}`,
      diagnosticsLine: (blockedFranchises: number, scanned: number) =>
        `${blockedFranchises} franquias bloqueadas · ${scanned} candidatos analisados · 0 repetições`,
      addToList: 'Quero assistir',
      added: 'Na biblioteca',
      alreadySeen: 'Já vi',
      alreadySeenTitle: 'Marcar como já assistido',
      notInterested: 'Ignorar',
      notInterestedTitle: 'Não me interessa',
      viewDetails: 'Ver detalhes',
      connectedLabel: 'Relacionado a',
      matchSuffix: '% compatível',
      emptyTitle: 'Descubra sua próxima história',
      emptyHint:
        'Escolha um modo acima ou descreva o clima e o que prefere evitar. Sua biblioteca inteira, continuações, OVAs e padrões abandonados são filtrados automaticamente.',
      quickPrompts: [
        'Suspense psicológico fechado em até 24 eps',
        'Fantasia atmosférica com roteiro maduro',
        'Slice of life calmo sem melodrama',
      ],
      sourcesLabel: 'Fontes',
      closeAria: 'Fechar Curadoria IA',
      clearPromptAria: 'Limpar busca',
      dnaSummaryLabel: 'DNA',
      undoDismissed: (title: string, reason: 'already_watched' | 'not_interested') =>
        reason === 'already_watched'
          ? `“${title}” marcado como já assistido`
          : `“${title}” ocultado de futuras curadorias`,
      undoAction: 'Desfazer',
      retry: 'Tentar novamente',
      aiDisclosure:
        'Sugestões geradas por IA cruzando sua biblioteca (IDs do MyAnimeList) com o grafo de recomendações do AniList e fichas do MyAnimeList · Podem conter imprecisões.',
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
      setLoadingStageIndex(0);
      setError(null);
      setSelectedCard(null);
      setLastDismissed(null);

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
      const cardIndex = cards.findIndex((item) => item.anilistId === card.anilistId);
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
      setLastDismissed({
        card,
        index: cardIndex >= 0 ? cardIndex : 0,
        reason,
      });
    },
    [cards, profileId]
  );

  const handleUndoDismiss = useCallback(() => {
    if (!lastDismissed) return;
    const { card, index } = lastDismissed;
    setFeedback((prev) => {
      const updated = prev.filter((item) => item.anilistId !== card.anilistId);
      saveConciergeFeedback(profileId, updated);
      return updated;
    });
    setCards((prev) => {
      if (prev.some((item) => item.anilistId === card.anilistId)) return prev;
      const next = [...prev];
      next.splice(Math.min(index, next.length), 0, card);
      return next;
    });
    setLastDismissed(null);
  }, [lastDismissed, profileId]);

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
          transition={{ duration: prefersReducedMotion ? 0.01 : 0.18, ease: APPLE_EASE }}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
          className="fixed inset-0 z-[65] flex items-end sm:items-center justify-center bg-black/42 dark:bg-black/64 backdrop-blur-md p-0 sm:p-6"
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
                : { opacity: 0, y: 8, scale: 0.985 }
            }
            transition={{
              duration: prefersReducedMotion ? 0.01 : 0.22,
              ease: APPLE_EASE,
            }}
            className="relative flex max-h-[92dvh] sm:max-h-[min(88dvh,840px)] w-full max-w-[920px] flex-col overflow-hidden rounded-t-[24px] sm:rounded-[22px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)] shadow-[0_28px_84px_rgba(0,0,0,0.28)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_32px_90px_rgba(0,0,0,0.62)]"
          >
            {selectedCard ? (
              <RecommendationAnimeDetailView
                card={selectedCard}
                isAdded={Boolean(addedIds[selectedCard.anilistId])}
                onBack={() => setSelectedCard(null)}
                onClose={onClose}
                onAdd={handleAddCard}
                onFeedback={handleFeedback}
              />
            ) : (
            <>
            {/* macOS Tahoe Sheet Header + Controls */}
            <header
              className={cn(
                'shrink-0 px-5 pt-5 pb-4 sm:px-7 sm:pt-6 transition-[border-color,box-shadow] duration-150',
                hasScrolled
                  ? 'border-b border-[var(--border-strong)] shadow-[0_6px_18px_-12px_rgba(0,0,0,0.25)]'
                  : 'border-b border-[var(--border-hairline)]'
              )}
            >
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="apple-display text-[22px] sm:text-[24px] font-bold tracking-[-0.028em] text-[var(--text-primary)] leading-tight">
                    {copy.title}
                  </h2>
                  <p className="mt-1 text-[13px] leading-[1.45] text-[var(--text-secondary)] max-w-[66ch]">
                    {copy.subtitle}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label={copy.closeAria}
                  data-testid="ai-curator-close-button"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--bg-subtle)]/80 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-[0.95] transition-[background-color,color,transform] duration-150 cursor-pointer"
                >
                  <X className="h-4 w-4" strokeWidth={2} />
                </button>
              </div>

              {/* macOS Tahoe Capsule Search Prompt + Single Primary CTA */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runCuratorQuery();
                }}
                className="mt-4 flex flex-col sm:flex-row gap-2.5"
              >
                <div className="relative flex-1">
                  <Search
                    className="pointer-events-none absolute left-4 top-1/2 h-[15px] w-[15px] -translate-y-1/2 text-[var(--text-tertiary)]"
                    strokeWidth={2}
                  />
                  <input
                    ref={inputRef}
                    type="text"
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder={copy.placeholder}
                    data-testid="ai-curator-prompt-input"
                    className="h-[40px] w-full rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/75 pl-10 pr-9 text-[13.5px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent)] focus:bg-[var(--bg-surface)] focus:ring-2 focus:ring-[var(--accent)]/20 focus:outline-none transition-[border-color,background-color,box-shadow] duration-150"
                  />
                  {prompt.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setPrompt('');
                        inputRef.current?.focus();
                      }}
                      aria-label={copy.clearPromptAria}
                      className="absolute right-3 top-1/2 -translate-y-1/2 inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--text-tertiary)]/20 text-[var(--text-secondary)] hover:bg-[var(--text-tertiary)]/35 hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                    >
                      <X className="h-3 w-3" strokeWidth={2.4} />
                    </button>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  data-testid="ai-curator-submit-button"
                  className="replay-primary-pill inline-flex h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-full px-5 text-[13.5px] font-semibold disabled:opacity-60 active:scale-[0.98] transition-[background-color,transform] duration-150 cursor-pointer whitespace-nowrap"
                >
                  {loading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={2.2} />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" strokeWidth={2} />
                  )}
                  <span>{loading ? copy.searchingBtn : copy.searchBtn}</span>
                </button>
              </form>

              {/* Native macOS Segmented Mode Control + Quiet Web Switch */}
              <div className="mt-3 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                <div
                  role="group"
                  aria-label={copy.moodGroupAria}
                  className="grid grid-cols-2 sm:grid-cols-4 gap-0.5 rounded-[9px] bg-black/[0.055] dark:bg-white/[0.075] p-[3px]"
                >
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
                          'relative flex h-[28px] items-center justify-center rounded-[7px] px-3 text-[12px] font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap',
                          active
                            ? 'text-[var(--text-primary)]'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        )}
                      >
                        {active && (
                          <motion.span
                            layoutId={
                              prefersReducedMotion ? undefined : 'ai-curator-mood-indicator'
                            }
                            transition={
                              prefersReducedMotion
                                ? { duration: 0.01 }
                                : APPLE_SPRING_SNAPPY
                            }
                            aria-hidden="true"
                            className="absolute inset-0 rounded-[7px] bg-[var(--bg-surface)] dark:bg-[#3a3a3f] shadow-[0_1px_2px_rgba(0,0,0,0.12),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_3px_rgba(0,0,0,0.42),inset_0_0.5px_0_rgba(255,255,255,0.12)]"
                          />
                        )}
                        <span className="relative z-10 truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Native macOS Inline Switch */}
                <button
                  type="button"
                  role="switch"
                  aria-checked={includeWebSearch}
                  onClick={() => setIncludeWebSearch((prev) => !prev)}
                  data-testid="ai-curator-web-toggle"
                  className="inline-flex items-center justify-between md:justify-end gap-2.5 self-start md:self-auto rounded-[8px] py-1 text-[12.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors duration-150 cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <Globe
                      className={cn(
                        'h-3.5 w-3.5 transition-colors duration-150',
                        includeWebSearch
                          ? 'text-[var(--accent)]'
                          : 'text-[var(--text-tertiary)]'
                      )}
                      strokeWidth={1.9}
                    />
                    <span>{copy.webToggle}</span>
                  </span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      'relative inline-flex h-[18px] w-[32px] shrink-0 items-center rounded-full transition-colors duration-150',
                      includeWebSearch
                        ? 'bg-[var(--accent)]'
                        : 'bg-black/[0.16] dark:bg-white/[0.18]'
                    )}
                  >
                    <span
                      className={cn(
                        'inline-block h-[14px] w-[14px] rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.28)] transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]',
                        includeWebSearch ? 'translate-x-[16px]' : 'translate-x-[2px]'
                      )}
                    />
                  </span>
                </button>
              </div>

              {/* Quiet Unboxed Guardrail Status Line */}
              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[var(--text-tertiary)] tabular-nums">
                <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                  <ShieldCheck
                    className="h-3.5 w-3.5 text-[var(--accent)] shrink-0"
                    strokeWidth={2}
                  />
                  <span>
                    {copy.guardrail(tasteProfile.totalAnimeInLibrary, feedback.length)}
                  </span>
                </span>
                {tasteProfile.enduringDna.weightedGenres.length > 0 && (
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <span aria-hidden="true" className="hidden sm:inline">·</span>
                    <span className="truncate">
                      {copy.dnaSummaryLabel}:{' '}
                      {tasteProfile.enduringDna.weightedGenres
                        .slice(0, 3)
                        .map((g) => g.genre)
                        .join(' · ')}
                    </span>
                  </span>
                )}
              </div>
            </header>

            {/* Results Viewport */}
            <div
              onScroll={(e) => {
                const scrolled = e.currentTarget.scrollTop > 4;
                if (scrolled !== hasScrolled) setHasScrolled(scrolled);
              }}
              className="flex-1 overflow-y-auto px-5 py-5 sm:px-7"
            >
              {/* Inline Undo Toast Strip for Feedback Revisions (Apple HIG Generative AI Agency) */}
              <AnimatePresence initial={false}>
                {lastDismissed && !loading && (
                  <motion.div
                    key={`undo-${lastDismissed.card.anilistId}`}
                    initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                    transition={{ duration: 0.16, ease: APPLE_EASE }}
                    data-testid="ai-curator-undo-banner"
                    className="mb-4 flex items-center justify-between gap-3 rounded-[12px] bg-[var(--bg-subtle)]/85 px-3.5 py-2.5 text-[12.5px] text-[var(--text-secondary)]"
                  >
                    <span className="truncate">
                      {copy.undoDismissed(lastDismissed.card.title, lastDismissed.reason)}
                    </span>
                    <button
                      type="button"
                      onClick={handleUndoDismiss}
                      data-testid="ai-curator-undo-button"
                      className="inline-flex shrink-0 items-center gap-1 rounded-[7px] px-2.5 py-1 text-[12px] font-semibold text-[var(--accent)] hover:bg-[var(--bg-active)] active:scale-[0.97] transition-[background-color,transform] duration-150 cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3" strokeWidth={2.2} />
                      <span>{copy.undoAction}</span>
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Staged Contextual Loading + Geometry-Matched Calm Skeletons */}
              {loading && (
                <div data-testid="ai-curator-loading" className="space-y-5">
                  <div className="flex items-center gap-2.5 text-[13px] text-[var(--text-secondary)]">
                    <Loader2
                      className="h-4 w-4 shrink-0 animate-spin text-[var(--accent)]"
                      strokeWidth={2.2}
                    />
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.span
                        key={loadingStageIndex}
                        initial={
                          prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 3 }
                        }
                        animate={{ opacity: 1, y: 0 }}
                        exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -3 }}
                        transition={{ duration: 0.16, ease: APPLE_EASE }}
                        className="font-medium text-[var(--text-primary)]"
                      >
                        {copy.loadingStages[loadingStageIndex]}
                      </motion.span>
                    </AnimatePresence>
                  </div>

                  <div
                    aria-hidden="true"
                    className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-5"
                  >
                    {[0, 1, 2, 3].map((slot) => (
                      <div
                        key={slot}
                        className="flex gap-4 border-b border-[var(--border-hairline)] pb-5"
                      >
                        <div className="h-[138px] w-[92px] shrink-0 rounded-[10px] bg-[var(--bg-subtle)] animate-pulse" />
                        <div className="flex flex-1 flex-col justify-between py-0.5">
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-3">
                              <div className="h-4 w-3/5 rounded bg-[var(--bg-subtle)] animate-pulse" />
                              <div className="h-3.5 w-16 rounded bg-[var(--bg-subtle)] animate-pulse" />
                            </div>
                            <div className="h-3 w-2/5 rounded bg-[var(--bg-subtle)]/80 animate-pulse" />
                            <div className="h-3.5 w-4/5 rounded bg-[var(--bg-subtle)]/90 animate-pulse pt-1" />
                            <div className="h-3 w-full rounded bg-[var(--bg-subtle)]/70 animate-pulse" />
                            <div className="h-3 w-5/6 rounded bg-[var(--bg-subtle)]/70 animate-pulse" />
                          </div>
                          <div className="flex items-center gap-2 pt-2">
                            <div className="h-7 w-28 rounded-[8px] bg-[var(--bg-subtle)] animate-pulse" />
                            <div className="h-7 w-14 rounded-[8px] bg-[var(--bg-subtle)]/70 animate-pulse" />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Error State */}
              {!loading && error && (
                <div
                  role="alert"
                  data-testid="ai-curator-error"
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-[14px] border border-[var(--danger)]/28 bg-[var(--danger)]/[0.07] px-4 py-3.5 text-[13px] text-[var(--danger)]"
                >
                  <span>{error}</span>
                  <button
                    type="button"
                    onClick={() => void runCuratorQuery()}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 self-start sm:self-auto rounded-[8px] border border-[var(--danger)]/35 px-3 py-1.5 text-[12px] font-medium hover:bg-[var(--danger)]/10 active:scale-[0.97] transition-[background-color,transform] duration-150 cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>{copy.retry}</span>
                  </button>
                </div>
              )}

              {/* Calm Empty State with Direct Prompt Starters */}
              {!loading && !error && cards.length === 0 && (
                <div
                  data-testid="ai-curator-empty"
                  className="mx-auto flex max-w-[540px] flex-col items-center justify-center py-10 sm:py-12 text-center"
                >
                  <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-[var(--accent)] ring-1 ring-[var(--border-hairline)]">
                    <Sparkles className="h-5 w-5" strokeWidth={1.9} />
                  </div>
                  <h3 className="apple-display text-[18px] font-semibold tracking-[-0.022em] text-[var(--text-primary)]">
                    {copy.emptyTitle}
                  </h3>
                  <p className="mt-2 text-[13.5px] leading-[1.58] text-[var(--text-secondary)]">
                    {summary || copy.emptyHint}
                  </p>

                  <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
                    {copy.quickPrompts.map((starter) => (
                      <button
                        key={starter}
                        type="button"
                        onClick={() => {
                          setPrompt(starter);
                          void runCuratorQuery(mood, starter);
                        }}
                        className="group/starter inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/65 px-3.5 py-1.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-[0.98] transition-[border-color,background-color,color,transform] duration-150 cursor-pointer"
                      >
                        <span>{starter}</span>
                        <ArrowUpRight
                          className="h-3.5 w-3.5 text-[var(--text-tertiary)] group-hover/starter:text-[var(--accent)] transition-colors"
                          strokeWidth={2}
                        />
                      </button>
                    ))}
                  </div>

                  <p className="mt-7 text-[11.5px] leading-[1.45] text-[var(--text-tertiary)] max-w-[52ch]">
                    {copy.aiDisclosure}
                  </p>
                </div>
              )}

              {/* Editorial Results Grid (Zero-Pill Metadata, No Cards-within-Cards) */}
              {!loading && !error && cards.length > 0 && (
                <div className="space-y-5">
                  {(summary || diagnostics) && (
                    <div className="border-b border-[var(--border-hairline)] pb-4 space-y-1">
                      {summary && (
                        <p
                          data-testid="ai-curator-summary"
                          className="text-[13.5px] leading-[1.55] text-[var(--text-primary)] max-w-[74ch]"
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
                    className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-5"
                  >
                    <AnimatePresence initial={false}>
                      {cards.map((card, idx) => {
                        const isAdded = Boolean(addedIds[card.anilistId]);
                        const metaParts = [
                          card.seasonYear,
                          card.episodes ? `${card.episodes} ep` : card.format,
                          card.studios[0],
                          card.averageScore
                            ? `${(card.averageScore / 10).toFixed(1)}★`
                            : null,
                        ].filter(Boolean);

                        return (
                          <motion.article
                            key={card.anilistId}
                            layout={!prefersReducedMotion}
                            initial={
                              prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 6 }
                            }
                            animate={{ opacity: 1, y: 0 }}
                            exit={
                              prefersReducedMotion
                                ? { opacity: 0 }
                                : { opacity: 0, scale: 0.97 }
                            }
                            transition={{
                              duration: prefersReducedMotion ? 0.01 : 0.2,
                              delay: prefersReducedMotion ? 0 : Math.min(idx * 0.03, 0.14),
                              ease: APPLE_EASE,
                            }}
                            data-testid={`ai-curator-card-${card.anilistId}`}
                            onMouseEnter={() => {
                              if (card.malId) prefetchAnimeDetails(String(card.malId));
                            }}
                            className="group flex gap-4 border-b border-[var(--border-hairline)] pb-5"
                          >
                            {/* Crisp 2:3 Poster Artwork — Clickable to Open Native Detail & Gallery */}
                            <button
                              type="button"
                              onClick={() => setSelectedCard(card)}
                              onFocus={() => {
                                if (card.malId) prefetchAnimeDetails(String(card.malId));
                              }}
                              aria-label={`${copy.viewDetails}: ${card.title}`}
                              data-testid={`ai-curator-open-detail-cover-${card.anilistId}`}
                              className="replay-cover-frame replay-hover-lift h-[126px] w-[84px] sm:h-[144px] sm:w-[96px] shrink-0 overflow-hidden rounded-[12px] bg-[var(--bg-subtle)] ring-1 ring-[var(--cover-ring)] transition-[transform,box-shadow] duration-200 hover:shadow-[0_10px_24px_rgba(0,0,0,0.2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer text-left"
                            >
                              <GameCover
                                coverUrl={card.coverUrl}
                                title={card.title}
                                developer={card.studios[0] || ''}
                                releaseYear={card.seasonYear ?? new Date().getFullYear()}
                                compact
                                className="h-full w-full rounded-[12px]"
                              />
                            </button>

                            <div className="flex min-w-0 flex-1 flex-col justify-between gap-2.5">
                              <button
                                type="button"
                                onClick={() => setSelectedCard(card)}
                                onFocus={() => {
                                  if (card.malId) prefetchAnimeDetails(String(card.malId));
                                }}
                                data-testid={`ai-curator-open-detail-${card.anilistId}`}
                                className="group/info block w-full text-left space-y-1 focus-visible:outline-none cursor-pointer"
                              >
                                <div className="flex items-baseline justify-between gap-2">
                                  <h3 className="line-clamp-1 text-[14.5px] sm:text-[15px] font-semibold tracking-[-0.015em] text-[var(--text-primary)] group-hover/info:text-[var(--accent)] transition-colors">
                                    {card.title}
                                  </h3>
                                  <span className="shrink-0 text-[12px] font-semibold text-[var(--accent)] tabular-nums whitespace-nowrap">
                                    {card.matchScore}
                                    {copy.matchSuffix}
                                  </span>
                                </div>

                                <p className="truncate text-[12px] text-[var(--text-tertiary)] tabular-nums">
                                  {metaParts.join(' · ')}
                                </p>

                                <p className="pt-0.5 text-[12.5px] font-medium text-[var(--text-primary)] line-clamp-1">
                                  {card.headline}
                                </p>
                                <p className="text-[12.5px] leading-[1.48] text-[var(--text-secondary)] line-clamp-3">
                                  {card.whyItFits}
                                </p>

                                <div className="flex items-center justify-between gap-2 pt-0.5">
                                  {card.connectedTo.length > 0 ? (
                                    <p className="truncate text-[11.5px] text-[var(--text-tertiary)]">
                                      {copy.connectedLabel}: {card.connectedTo.join(', ')}
                                    </p>
                                  ) : (
                                    <span />
                                  )}
                                  <span className="inline-flex shrink-0 items-center gap-0.5 text-[11.5px] font-medium text-[var(--accent)] opacity-85 group-hover/info:opacity-100">
                                    <span>{copy.viewDetails}</span>
                                    <ChevronRight className="h-3 w-3 transition-transform duration-150 group-hover/info:translate-x-0.5" />
                                  </span>
                                </div>
                              </button>

                              {/* Clean Single-Row Action Bar (No Duplicate Primary Blue Buttons) */}
                              <div className="flex items-center justify-between gap-2 pt-0.5">
                                <button
                                  type="button"
                                  disabled={isAdded}
                                  onClick={() => void handleAddCard(card)}
                                  data-testid={`ai-curator-add-${card.anilistId}`}
                                  className={cn(
                                    'inline-flex h-[30px] items-center gap-1.5 rounded-full px-3 text-[12px] font-medium transition-[background-color,color,transform] duration-150 whitespace-nowrap',
                                    isAdded
                                      ? 'bg-transparent px-1 text-[var(--text-secondary)] cursor-default'
                                      : 'bg-[var(--bg-active)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white active:scale-[0.97] cursor-pointer'
                                  )}
                                >
                                  {isAdded ? (
                                    <Check className="h-3.5 w-3.5 text-[var(--accent)]" strokeWidth={2.4} />
                                  ) : (
                                    <Plus className="h-3.5 w-3.5" strokeWidth={2.2} />
                                  )}
                                  <span>{isAdded ? copy.added : copy.addToList}</span>
                                </button>

                                <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => handleFeedback(card, 'already_watched')}
                                    data-testid={`ai-curator-seen-${card.anilistId}`}
                                    title={copy.alreadySeenTitle}
                                    aria-label={`${copy.alreadySeenTitle}: ${card.title}`}
                                    className="inline-flex h-[30px] min-w-[30px] items-center justify-center gap-1 rounded-full px-2 text-[12px] font-medium text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-[0.97] transition-[background-color,color,transform] duration-150 cursor-pointer whitespace-nowrap"
                                  >
                                    <EyeOff className="h-3.5 w-3.5 shrink-0" strokeWidth={1.85} />
                                    <span className="hidden sm:inline">{copy.alreadySeen}</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleFeedback(card, 'not_interested')}
                                    data-testid={`ai-curator-dislike-${card.anilistId}`}
                                    title={copy.notInterestedTitle}
                                    aria-label={`${copy.notInterestedTitle}: ${card.title}`}
                                    className="inline-flex h-[30px] min-w-[30px] items-center justify-center gap-1 rounded-full px-2 text-[12px] font-medium text-[var(--text-tertiary)] hover:bg-[var(--danger)]/10 hover:text-[var(--danger)] active:scale-[0.97] transition-[background-color,color,transform] duration-150 cursor-pointer whitespace-nowrap"
                                  >
                                    <ThumbsDown className="h-3.5 w-3.5 shrink-0" strokeWidth={1.85} />
                                    <span className="hidden sm:inline">{copy.notInterested}</span>
                                  </button>
                                </div>
                              </div>
                            </div>
                          </motion.article>
                        );
                      })}
                    </AnimatePresence>
                  </div>

                  {/* Grounding Sources + Quiet AI Transparency Note */}
                  <footer className="space-y-2 pt-1 text-[11.5px] text-[var(--text-tertiary)]">
                    {groundingSources.length > 0 && (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="font-medium text-[var(--text-secondary)]">
                          {copy.sourcesLabel}:
                        </span>
                        {groundingSources
                          .filter((src) => /^https?:\/\//i.test(src.uri))
                          .map((src) => (
                            <a
                              key={src.uri}
                              href={src.uri}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[var(--accent)] hover:underline underline-offset-2 truncate max-w-[240px]"
                            >
                              {src.title}
                            </a>
                          ))}
                      </div>
                    )}
                    <p className="leading-[1.45]">{copy.aiDisclosure}</p>
                  </footer>
                </div>
              )}
            </div>
            </>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

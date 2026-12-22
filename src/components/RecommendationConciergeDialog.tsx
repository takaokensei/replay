import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowUp,
  ArrowUpRight,
  Check,
  ChevronRight,
  EyeOff,
  Globe,
  History,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  ThumbsDown,
  Trash2,
  X,
} from 'lucide-react';
import { GameCover } from '@/src/components/GameCover';
import { RecommendationAnimeDetailView } from '@/src/components/RecommendationAnimeDetailView';
import { useI18n } from '@/src/hooks/useI18n';
import { prefetchAnimeDetails } from '@/src/lib/anime-details-cache';
import { buildApiUrl } from '@/src/lib/api';
import { ANIME_GENRES, type GameItem, type GameFormInput } from '@/src/lib/games-logic';
import { APPLE_EASE } from '@/src/lib/motion';
import type { UserTasteProfileSeed } from '@/src/lib/onboarding';
import {
  CURATOR_SYNC_HYDRATED_EVENT,
  buildHardExclusionIndex,
  buildHierarchicalTasteProfile,
  deriveCuratorIdentity,
  extractHistoryCooldownIds,
  loadConciergeFeedback,
  loadCuratorHistory,
  saveConciergeFeedback,
  saveCuratorHistory,
  type ConciergeFeedbackItem,
  type CuratorHistoryEntry,
  type CuratorQuickFilterId,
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

interface ConciergeDiagnostics {
  excludedLibraryCount: number;
  blockedFranchiseCount: number;
  graphCandidatesScanned: number;
  unseenPoolSize: number;
  referenceMatchedTitle?: string;
}

interface ConciergeResponsePayload {
  summary?: string;
  recommendations?: VerifiedRecommendationCard[];
  curatorSessionId?: string | null;
  conversationTurn?: number;
  statefulMemoryUsed?: boolean;
  diagnostics?: ConciergeDiagnostics;
  groundingSources?: Array<{ title: string; uri: string }>;
  error?: string;
}

interface LastDismissedState {
  card: VerifiedRecommendationCard;
  index: number;
  reason: 'already_watched' | 'not_interested';
}

interface CuratorSessionSnapshot {
  mood: RecommendationMoodId;
  prompt: string;
  quickFilters: CuratorQuickFilterId[];
  includeWebSearch: boolean;
  summary: string;
  cards: VerifiedRecommendationCard[];
  diagnostics: ConciergeDiagnostics | null;
  groundingSources: Array<{ title: string; uri: string }>;
  sessionSeenIds: number[];
  curatorSessionId: string | null;
  conversationTurn: number;
  refinementTrail: string[];
}

const CURATOR_SESSION_CACHE = new Map<string, CuratorSessionSnapshot>();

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

function formatFormatLabel(format: string | null | undefined, locale: string): string | null {
  if (!format) return null;
  if (format === 'MOVIE') {
    if (locale === 'en') return 'Film';
    if (locale === 'ja') return '映画';
    return 'Filme';
  }
  return format;
}

export function RecommendationConciergeDialog({
  open,
  onClose,
  profileId,
  library,
  onboardingTaste,
  onAddAnimeToLibrary,
}: RecommendationConciergeDialogProps) {
  const { locale, translateGenre } = useI18n();
  const prefersReducedMotion = Boolean(useReducedMotion());

  const initialSession = CURATOR_SESSION_CACHE.get(profileId);
  const [mood, setMood] = useState<RecommendationMoodId>(
    initialSession?.mood ?? 'dna_hidden_gems'
  );
  const [prompt, setPrompt] = useState(initialSession?.prompt ?? '');
  const [quickFilters, setQuickFilters] = useState<CuratorQuickFilterId[]>(
    initialSession?.quickFilters ?? []
  );
  const [includeWebSearch, setIncludeWebSearch] = useState(
    initialSession?.includeWebSearch ?? true
  );
  const [loading, setLoading] = useState(false);
  const [loadingStageIndex, setLoadingStageIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<string>(initialSession?.summary ?? '');
  const [cards, setCards] = useState<VerifiedRecommendationCard[]>(
    initialSession?.cards ?? []
  );
  const [diagnostics, setDiagnostics] = useState<ConciergeDiagnostics | null>(
    initialSession?.diagnostics ?? null
  );
  const [groundingSources, setGroundingSources] = useState<
    Array<{ title: string; uri: string }>
  >(initialSession?.groundingSources ?? []);
  const [sessionSeenIds, setSessionSeenIds] = useState<number[]>(
    initialSession?.sessionSeenIds ?? []
  );
  const [curatorSessionId, setCuratorSessionId] = useState<string | null>(
    initialSession?.curatorSessionId ?? null
  );
  const [conversationTurn, setConversationTurn] = useState<number>(
    initialSession?.conversationTurn ?? 0
  );
  const [refinementTrail, setRefinementTrail] = useState<string[]>(
    initialSession?.refinementTrail ?? []
  );
  const [refinementInput, setRefinementInput] = useState('');
  const [addedIds, setAddedIds] = useState<Record<number, boolean>>({});
  const [selectedCardId, setSelectedCardId] = useState<number | null>(null);
  const [lastDismissed, setLastDismissed] = useState<LastDismissedState | null>(null);
  const [showFeedbackManager, setShowFeedbackManager] = useState(false);
  const [showHistoryDrawer, setShowHistoryDrawer] = useState(false);
  const [explorationOffset, setExplorationOffset] = useState(0);
  const [hasScrolled, setHasScrolled] = useState(false);
  const [feedback, setFeedback] = useState<ConciergeFeedbackItem[]>(() =>
    loadConciergeFeedback(profileId)
  );
  const [history, setHistory] = useState<CuratorHistoryEntry[]>(() =>
    loadCuratorHistory(profileId)
  );

  const inputRef = useRef<HTMLInputElement | null>(null);
  const refinementInputRef = useRef<HTMLInputElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Sync profile-specific feedback, saved history & cached session on profile switch
  useEffect(() => {
    setFeedback(loadConciergeFeedback(profileId));
    setHistory(loadCuratorHistory(profileId));
    const cached = CURATOR_SESSION_CACHE.get(profileId);
    setMood(cached?.mood ?? 'dna_hidden_gems');
    setPrompt(cached?.prompt ?? '');
    setQuickFilters(cached?.quickFilters ?? []);
    setIncludeWebSearch(cached?.includeWebSearch ?? true);
    setSummary(cached?.summary ?? '');
    setCards(cached?.cards ?? []);
    setDiagnostics(cached?.diagnostics ?? null);
    setGroundingSources(cached?.groundingSources ?? []);
    setSessionSeenIds(cached?.sessionSeenIds ?? []);
    setCuratorSessionId(cached?.curatorSessionId ?? null);
    setConversationTurn(cached?.conversationTurn ?? 0);
    setRefinementTrail(cached?.refinementTrail ?? []);
    setRefinementInput('');
    setExplorationOffset(0);
    setSelectedCardId(null);
    setLastDismissed(null);
    setShowFeedbackManager(false);
    setShowHistoryDrawer(false);
    setError(null);
  }, [profileId]);

  // Refresh local feedback & history when cloud sync hydrates from Firestore
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onHydrated = () => {
      setFeedback(loadConciergeFeedback(profileId));
      setHistory(loadCuratorHistory(profileId));
    };
    window.addEventListener(CURATOR_SYNC_HYDRATED_EVENT, onHydrated);
    return () => window.removeEventListener(CURATOR_SYNC_HYDRATED_EVENT, onHydrated);
  }, [profileId]);

  // Persist session snapshot in memory while dialog is mounted
  useEffect(() => {
    CURATOR_SESSION_CACHE.set(profileId, {
      mood,
      prompt,
      quickFilters,
      includeWebSearch,
      summary,
      cards,
      diagnostics,
      groundingSources,
      sessionSeenIds,
      curatorSessionId,
      conversationTurn,
      refinementTrail,
    });
  }, [
    cards,
    conversationTurn,
    curatorSessionId,
    diagnostics,
    groundingSources,
    includeWebSearch,
    mood,
    profileId,
    prompt,
    quickFilters,
    refinementTrail,
    sessionSeenIds,
    summary,
  ]);

  useEffect(() => {
    if (open) {
      setFeedback(loadConciergeFeedback(profileId));
      setHistory(loadCuratorHistory(profileId));
    } else {
      setSelectedCardId(null);
      setShowFeedbackManager(false);
    }
  }, [open, profileId]);

  // Abort any in-flight request on unmount
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const selectedIndex = useMemo(
    () =>
      selectedCardId === null
        ? -1
        : cards.findIndex((item) => item.anilistId === selectedCardId),
    [cards, selectedCardId]
  );
  const selectedCard = selectedIndex >= 0 ? cards[selectedIndex] ?? null : null;

  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (selectedCardId !== null) {
          setSelectedCardId(null);
        } else if (showFeedbackManager) {
          setShowFeedbackManager(false);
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
  }, [open, onClose, selectedCardId, showFeedbackManager]);

  useEffect(() => {
    if (!loading) {
      setLoadingStageIndex(0);
      return;
    }
    const timer = window.setInterval(() => {
      setLoadingStageIndex((prev) => (prev < 2 ? prev + 1 : prev));
    }, 2100);
    return () => window.clearInterval(timer);
  }, [loading]);

  const exclusionIndex = useMemo(
    () => buildHardExclusionIndex(library, feedback),
    [library, feedback]
  );

  const tasteProfile = useMemo(
    () => buildHierarchicalTasteProfile(library, onboardingTaste, feedback),
    [library, onboardingTaste, feedback]
  );

  const curatorIdentity = useMemo(
    () => deriveCuratorIdentity(tasteProfile, locale),
    [tasteProfile, locale]
  );

  const copy = useMemo(() => {
    const topFavoriteTitle = tasteProfile.enduringDna.topFavorites[0]?.title;

    if (locale === 'en') {
      const quickPrompts = [
        ...(topFavoriteTitle
          ? [`Similar to ${topFavoriteTitle}, no spoilers`]
          : []),
        'Tight psychological mystery under 12 eps',
        'Atmospheric fantasy, no isekai',
        'Acclaimed standalone anime film',
      ].slice(0, 4);

      return {
        title: 'AI Curator',
        subtitle:
          'Spoiler-free picks tailored to your taste DNA with watched titles and related franchises automatically blocked.',
        placeholder:
          'Describe a mood or reference (e.g., like Steins;Gate, mystery under 12 eps, no isekai)…',
        searchBtn: 'Curate',
        searchingBtn: 'Curating',
        freshBatchBtn: 'Fresh batch',
        freshBatchTitle: 'Generate a new set without repeating these picks',
        loadingStages: [
          'Blocking watched titles and franchise relations…',
          'Traversing your taste DNA on the AniList graph…',
          'Ranking unseen matches without spoilers…',
        ],
        webToggle: 'Web search',
        moods: [
          { id: 'dna_hidden_gems' as const, label: 'DNA Gems' },
          { id: 'free_search' as const, label: 'Free Search' },
          { id: 'fresh_contrast' as const, label: 'New Horizons' },
          { id: 'short_complete' as const, label: 'Short' },
          { id: 'recent_seasonal' as const, label: 'Recent' },
          { id: 'movies' as const, label: 'Films' },
        ],
        quickFilterOptions: [
          { id: 'no_isekai' as const, label: 'No isekai' },
          { id: 'under_13' as const, label: '≤ 13 eps' },
          { id: 'high_rated' as const, label: 'Score ≥ 8' },
          { id: 'classic_era' as const, label: 'Classics' },
        ],
        moodGroupAria: 'Curation mode',
        filtersGroupAria: 'Quick filters',
        guardrail: (libCount: number) =>
          `${libCount} library titles & franchises blocked`,
        adjustmentsBtn: (count: number) =>
          `Adjustments (${count})`,
        adjustmentsTitle: 'Saved curation adjustments',
        adjustmentsResetAll: 'Clear all',
        adjustmentsSeenTag: 'Already seen',
        adjustmentsSkipTag: 'Skipped',
        removeAdjustmentAria: (title: string) => `Remove ${title} from adjustments`,
        diagnosticsLine: (
          blockedFranchises: number,
          scanned: number,
          refTitle?: string
        ) =>
          `${refTitle ? `Anchor: ${refTitle} · ` : ''}${blockedFranchises} franchise entries blocked · ${scanned} evaluated · 0 repeats`,
        spotlightKicker: 'Top Curator Match',
        addToList: 'Plan to Watch',
        added: 'In Library',
        alreadySeen: 'Seen',
        alreadySeenTitle: 'Mark as already seen',
        notInterested: 'Skip',
        notInterestedTitle: 'Not for me',
        viewDetails: 'Details',
        connectedLabel: 'Because you liked',
        matchSuffix: '% match',
        emptyTitle: 'Discover your next favorite',
        emptyHint:
          'Pick a mode, combine quick filters, or ask for something like a title you love. Every watched anime, sequel, spin-off, and dropped pattern is filtered out automatically.',
        dnaGenresLabel: 'Top genres',
        dnaStudiosLabel: 'Recurring studios',
        dnaMomentumLabel: 'Watching now',
        dnaEmptyFallback: 'Import or rate titles to refine',
        quickPrompts,
        sourcesLabel: 'Web sources',
        closeAria: 'Close AI Curator',
        clearPromptAria: 'Clear prompt',
        undoDismissed: (title: string, reason: 'already_watched' | 'not_interested') =>
          reason === 'already_watched'
            ? `“${title}” marked as already seen`
            : `“${title}” hidden from future recommendations`,
        undoAction: 'Undo',
        retry: 'Try again',
        aiDisclosure:
          'AI-curated suggestions cross-referencing your MyAnimeList IDs with the AniList graph · May occasionally contain inaccuracies.',
      };
    }

    if (locale === 'ja') {
      const quickPrompts = [
        ...(topFavoriteTitle ? [`${topFavoriteTitle}に似た雰囲気の作品`] : []),
        '12話以内で完結する心理ミステリー',
        '異世界なしで世界観が深いファンタジー',
        '評価の高い劇場版アニメ',
      ].slice(0, 4);

      return {
        title: 'AI キュレーター',
        subtitle:
          '視聴済み作品や関連シリーズを自動除外し、あなたの好みからネタバレなしで厳選します。',
        placeholder:
          '気分や参考作品を入力（例：Steins;Gate風、12話以内、異世界なし）…',
        searchBtn: '探す',
        searchingBtn: '分析中',
        freshBatchBtn: '別の候補',
        freshBatchTitle: '今回の候補を除外して新しい作品を提案',
        loadingStages: [
          '視聴済み作品と関連シリーズを除外しています…',
          'AniList 推薦グラフから候補を探索しています…',
          '未視聴の作品をネタバレなしで厳選しています…',
        ],
        webToggle: 'Web 検索',
        moods: [
          { id: 'dna_hidden_gems' as const, label: '隠れた名作' },
          { id: 'free_search' as const, label: 'フリー検索' },
          { id: 'fresh_contrast' as const, label: '新しい切り口' },
          { id: 'short_complete' as const, label: '短期完結' },
          { id: 'recent_seasonal' as const, label: '最新作' },
          { id: 'movies' as const, label: '劇場版' },
        ],
        quickFilterOptions: [
          { id: 'no_isekai' as const, label: '異世界なし' },
          { id: 'under_13' as const, label: '13話以内' },
          { id: 'high_rated' as const, label: '高評価' },
          { id: 'classic_era' as const, label: '名作年代' },
        ],
        moodGroupAria: 'キュレーションモード',
        filtersGroupAria: 'クイックフィルター',
        guardrail: (libCount: number) => `${libCount} 作品と関連作を除外済み`,
        adjustmentsBtn: (count: number) => `調整 (${count})`,
        adjustmentsTitle: '保存済みの除外・調整',
        adjustmentsResetAll: 'すべて解除',
        adjustmentsSeenTag: '視聴済み',
        adjustmentsSkipTag: '除外',
        removeAdjustmentAria: (title: string) => `${title}の調整を解除`,
        diagnosticsLine: (
          blockedFranchises: number,
          scanned: number,
          refTitle?: string
        ) =>
          `${refTitle ? `基準: ${refTitle} · ` : ''}関連作 ${blockedFranchises} 件を除外 · 候補 ${scanned} 件を解析 · 重複 0 件`,
        spotlightKicker: '最有力のおすすめ',
        addToList: '見たいに追加',
        added: 'ライブラリ済み',
        alreadySeen: '視聴済み',
        alreadySeenTitle: '視聴済みとして除外',
        notInterested: '除外',
        notInterestedTitle: '興味なし',
        viewDetails: '詳細を見る',
        connectedLabel: '関連作品',
        matchSuffix: '% 一致',
        emptyTitle: 'まだ見ぬ名作を見つけましょう',
        emptyHint:
          'モードやフィルターを選ぶか、好きな作品に似た条件を入力してください。視聴済み・続編・スピンオフは自動で除外されます。',
        dnaGenresLabel: '好みのジャンル',
        dnaStudiosLabel: 'よく見るスタジオ',
        dnaMomentumLabel: '視聴中',
        dnaEmptyFallback: '作品を登録・評価すると精度が上がります',
        quickPrompts,
        sourcesLabel: '参照元',
        closeAria: 'AI キュレーターを閉じる',
        clearPromptAria: '入力をクリア',
        undoDismissed: (title: string, reason: 'already_watched' | 'not_interested') =>
          reason === 'already_watched'
            ? `「${title}」を視聴済みとして除外しました`
            : `「${title}」を今後の候補から除外しました`,
        undoAction: '元に戻す',
        retry: '再試行',
        aiDisclosure:
          'ライブラリの MyAnimeList ID と AniList 推薦グラフを照合した AI 提案です。内容に誤りが含まれる場合があります。',
      };
    }

    const quickPrompts = [
      ...(topFavoriteTitle
        ? [`Parecido com ${topFavoriteTitle}, sem spoilers`]
        : []),
      'Suspense psicológico fechado em até 12 eps',
      'Fantasia atmosférica madura, sem isekai',
      'Filme de animação marcante e fechado',
    ].slice(0, 4);

    return {
      title: 'Curadoria IA',
      subtitle:
        'Recomendações sem spoilers alinhadas ao seu DNA, com bloqueio automático da sua biblioteca e franquias.',
      placeholder:
        'Descreva o clima ou referência (ex: parecido com Steins;Gate, até 12 eps, sem isekai)…',
      searchBtn: 'Curar',
      searchingBtn: 'Curando',
      freshBatchBtn: 'Nova leva',
      freshBatchTitle: 'Gerar novas opções sem repetir os títulos atuais',
      loadingStages: [
        'Bloqueando biblioteca e relações de franquia…',
        'Cruzando seu DNA com o grafo do AniList…',
        'Selecionando obras inéditas sem spoilers…',
      ],
      webToggle: 'Busca web',
      moods: [
        { id: 'dna_hidden_gems' as const, label: 'Joias do DNA' },
        { id: 'free_search' as const, label: 'Busca livre' },
        { id: 'fresh_contrast' as const, label: 'Fora da bolha' },
        { id: 'short_complete' as const, label: 'Curtos' },
        { id: 'recent_seasonal' as const, label: 'Recentes' },
        { id: 'movies' as const, label: 'Filmes' },
      ],
      quickFilterOptions: [
        { id: 'no_isekai' as const, label: 'Sem isekai' },
        { id: 'under_13' as const, label: '≤ 13 eps' },
        { id: 'high_rated' as const, label: 'Nota ≥ 8' },
        { id: 'classic_era' as const, label: 'Clássicos' },
      ],
      moodGroupAria: 'Modo de curadoria',
      filtersGroupAria: 'Filtros rápidos',
      guardrail: (libCount: number) =>
        `${libCount} títulos e franquias bloqueados`,
      adjustmentsBtn: (count: number) => `Ajustes (${count})`,
      adjustmentsTitle: 'Ajustes salvos da curadoria',
      adjustmentsResetAll: 'Limpar tudo',
      adjustmentsSeenTag: 'Já assistido',
      adjustmentsSkipTag: 'Ignorado',
      removeAdjustmentAria: (title: string) => `Remover ${title} dos ajustes`,
      diagnosticsLine: (
        blockedFranchises: number,
        scanned: number,
        refTitle?: string
      ) =>
        `${refTitle ? `Âncora: ${refTitle} · ` : ''}${blockedFranchises} franquias bloqueadas · ${scanned} candidatos analisados · 0 repetições`,
      spotlightKicker: 'Destaque da curadoria',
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
        'Escolha um modo, combine filtros rápidos ou peça algo parecido com um favorito. Toda a sua biblioteca, continuações, OVAs e padrões abandonados são filtrados automaticamente.',
      dnaGenresLabel: 'Gêneros fortes',
      dnaStudiosLabel: 'Estúdios recorrentes',
      dnaMomentumLabel: 'Assistindo agora',
      dnaEmptyFallback: 'Importe ou avalie animes para refinar',
      quickPrompts,
      sourcesLabel: 'Fontes',
      closeAria: 'Fechar Curadoria IA',
      clearPromptAria: 'Limpar busca',
      undoDismissed: (title: string, reason: 'already_watched' | 'not_interested') =>
        reason === 'already_watched'
          ? `“${title}” marcado como já assistido`
          : `“${title}” ocultado de futuras curadorias`,
      undoAction: 'Desfazer',
      retry: 'Tentar novamente',
      aiDisclosure:
        'Sugestões geradas por IA cruzando seus IDs do MyAnimeList com o grafo de recomendações do AniList · Podem conter imprecisões.',
    };
  }, [locale, tasteProfile.enduringDna.topFavorites]);

  const runCuratorQuery = useCallback(
    async (options?: {
      mood?: RecommendationMoodId;
      prompt?: string;
      quickFilters?: CuratorQuickFilterId[];
      freshBatch?: boolean;
      refinementInstruction?: string;
      resetSession?: boolean;
    }) => {
      const effectiveMood = options?.mood ?? mood;
      const effectivePrompt = (options?.prompt ?? prompt).trim();
      const effectiveFilters = options?.quickFilters ?? quickFilters;
      const effectiveRefinement = (options?.refinementInstruction ?? '').trim();
      const isFollowUp = Boolean(effectiveRefinement) || Boolean(options?.freshBatch);
      const shouldResetSession =
        Boolean(options?.resetSession) || (!isFollowUp && Boolean(options?.prompt !== undefined || !effectiveRefinement));
      const activeSessionIdToSend = shouldResetSession ? null : curatorSessionId;
      const previousCardTitles = isFollowUp
        ? cards.map((c) => c.title).slice(0, 7)
        : [];

      // Never wipe anti-repeat memory across queries: combine sessionSeenIds + persistent history cooldown
      const mergedSessionSeen = Array.from(
        new Set([...sessionSeenIds, ...cards.map((c) => c.anilistId)])
      ).slice(-160);
      if (mergedSessionSeen.length !== sessionSeenIds.length) {
        setSessionSeenIds(mergedSessionSeen);
      }

      const historyCooldownIds = extractHistoryCooldownIds(history, 280);
      const nextOffset =
        options?.freshBatch || effectiveRefinement
          ? (explorationOffset + 1) % 10
          : explorationOffset;
      if (options?.freshBatch || effectiveRefinement) {
        setExplorationOffset(nextOffset);
      }

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setLoading(true);
      setLoadingStageIndex(0);
      setError(null);
      setSelectedCardId(null);
      setLastDismissed(null);
      setShowFeedbackManager(false);
      setShowHistoryDrawer(false);
      if (effectiveRefinement) {
        setRefinementInput('');
      }

      try {
        const seedMalIds = tasteProfile.enduringDna.topFavorites
          .map((item) => item.malId)
          .filter((id): id is number => typeof id === 'number' && id > 0)
          .slice(0, 20);

        const res = await fetch(buildApiUrl('/api/recommendations/query'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            prompt: effectivePrompt,
            mood: effectiveMood,
            quickFilters: effectiveFilters,
            locale,
            includeWebSearch: includeWebSearch || effectiveMood === 'recent_seasonal',
            excludedMalIds: [...exclusionIndex.malIds],
            excludedAnilistIds: [...exclusionIndex.anilistIds],
            sessionExcludedAnilistIds: mergedSessionSeen,
            historyExcludedAnilistIds: historyCooldownIds,
            explorationOffset: nextOffset,
            curatorIdentityName: curatorIdentity.name,
            ...(activeSessionIdToSend ? { curatorSessionId: activeSessionIdToSend } : {}),
            ...(effectiveRefinement ? { refinementInstruction: effectiveRefinement } : {}),
            ...(previousCardTitles.length > 0 ? { previousCardTitles } : {}),
            excludedTitles: library
              .filter((g) => g.mediaType === 'anime')
              .map((g) => g.title)
              .concat(feedback.map((f) => f.title)),
            seedMalIds,
            tasteProfile,
          }),
        });

        if (controller.signal.aborted) return;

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

        const nextCards = payload.recommendations ?? [];
        const nextSummary = payload.summary ?? '';
        const nextDiagnostics = payload.diagnostics ?? null;
        const nextSources = payload.groundingSources ?? [];

        setSummary(nextSummary);
        setCards(nextCards);
        setDiagnostics(nextDiagnostics);
        setGroundingSources(nextSources);
        setCuratorSessionId(payload.curatorSessionId ?? null);
        setConversationTurn(
          typeof payload.conversationTurn === 'number' && payload.conversationTurn > 0
            ? payload.conversationTurn
            : 1
        );
        if (effectiveRefinement) {
          setRefinementTrail((prev) => [...prev.slice(-2), effectiveRefinement]);
        } else if (shouldResetSession) {
          setRefinementTrail([]);
        }

        if (nextCards.length > 0) {
          const historyLabel = effectiveRefinement
            ? effectivePrompt
              ? `${effectivePrompt} · ${effectiveRefinement}`
              : effectiveRefinement
            : effectivePrompt;
          const entry: CuratorHistoryEntry = {
            id: `cur-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            createdAt: new Date().toISOString(),
            mood: effectiveMood,
            prompt: historyLabel,
            quickFilters: effectiveFilters,
            summary: nextSummary,
            recommendations: nextCards,
            diagnostics: nextDiagnostics,
            groundingSources: nextSources,
          };
          setHistory((prev) => {
            const sig = nextCards.map((c) => c.anilistId).join(',');
            const deduped = prev.filter(
              (item) => item.recommendations.map((c) => c.anilistId).join(',') !== sig
            );
            const updated = [entry, ...deduped].slice(0, 24);
            saveCuratorHistory(profileId, updated);
            return updated;
          });
        }

        scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(
          locale === 'en'
            ? 'Network error contacting the curator.'
            : 'Erro de conexão com a curadoria.'
        );
      } finally {
        if (abortControllerRef.current === controller) {
          setLoading(false);
        }
      }
    },
    [
      cards,
      curatorIdentity.name,
      curatorSessionId,
      exclusionIndex,
      explorationOffset,
      feedback,
      history,
      includeWebSearch,
      library,
      locale,
      mood,
      profileId,
      prompt,
      quickFilters,
      sessionSeenIds,
      tasteProfile,
    ]
  );

  const handleResetConversationSession = useCallback(() => {
    setCuratorSessionId(null);
    setConversationTurn(0);
    setRefinementTrail([]);
    setRefinementInput('');
    setCards([]);
    setSummary('');
    setDiagnostics(null);
    setGroundingSources([]);
    setError(null);
    inputRef.current?.focus();
  }, []);

  const handleRestoreHistoryEntry = useCallback((entry: CuratorHistoryEntry) => {
    setMood(entry.mood);
    setPrompt(entry.prompt);
    setQuickFilters(entry.quickFilters ?? []);
    setSummary(entry.summary);
    setCards(entry.recommendations);
    setDiagnostics(entry.diagnostics ?? null);
    setGroundingSources(entry.groundingSources ?? []);
    setCuratorSessionId(null);
    setConversationTurn(1);
    setRefinementTrail([]);
    setSelectedCardId(null);
    setShowHistoryDrawer(false);
    setError(null);
    scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleDeleteHistoryEntry = useCallback(
    (entryId: string) => {
      setHistory((prev) => {
        const updated = prev.filter((item) => item.id !== entryId);
        saveCuratorHistory(profileId, updated);
        if (updated.length === 0) setShowHistoryDrawer(false);
        return updated;
      });
    },
    [profileId]
  );

  const handleClearHistory = useCallback(() => {
    setHistory([]);
    setSessionSeenIds([]);
    setExplorationOffset(0);
    saveCuratorHistory(profileId, []);
    setShowHistoryDrawer(false);
  }, [profileId]);

  const toggleQuickFilter = useCallback(
    (filterId: CuratorQuickFilterId) => {
      setQuickFilters((prev) =>
        prev.includes(filterId)
          ? prev.filter((f) => f !== filterId)
          : [...prev, filterId]
      );
    },
    []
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

  const handleRemoveFeedbackItem = useCallback(
    (anilistId: number) => {
      setFeedback((prev) => {
        const updated = prev.filter((item) => item.anilistId !== anilistId);
        saveConciergeFeedback(profileId, updated);
        if (updated.length === 0) setShowFeedbackManager(false);
        return updated;
      });
    },
    [profileId]
  );

  const handleResetAllFeedback = useCallback(() => {
    setFeedback([]);
    saveConciergeFeedback(profileId, []);
    setShowFeedbackManager(false);
  }, [profileId]);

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
      try {
        await onAddAnimeToLibrary({
          mediaType: 'anime',
          title: card.title,
          developer: card.studios?.[0] || 'Estúdio independente',
          platform: 'MyAnimeList',
          genre: mapAniListGenresToLibraryGenre(card.genres ?? []),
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
      } catch {
        setAddedIds((prev) => {
          const next = { ...prev };
          delete next[card.anilistId];
          return next;
        });
      }
    },
    [onAddAnimeToLibrary]
  );

  const spotlightCard = cards[0] ?? null;
  const secondaryCards = cards.slice(1);

  const dnaTopGenres = useMemo(
    () =>
      tasteProfile.enduringDna.weightedGenres
        .slice(0, 3)
        .map((g) => translateGenre(g.genre)),
    [tasteProfile.enduringDna.weightedGenres, translateGenre]
  );
  const dnaStudios = tasteProfile.enduringDna.recurringStudios.slice(0, 3);
  const dnaMomentum = tasteProfile.currentMomentum.slice(0, 2).map((m) => m.title);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={curatorIdentity.name}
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
            className="relative flex max-h-[92dvh] sm:max-h-[min(88dvh,860px)] w-full max-w-[940px] flex-col overflow-hidden rounded-t-[24px] sm:rounded-[22px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)] shadow-[0_28px_84px_rgba(0,0,0,0.28)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_32px_90px_rgba(0,0,0,0.62)]"
          >
            {selectedCard ? (
              <RecommendationAnimeDetailView
                card={selectedCard}
                isAdded={Boolean(addedIds[selectedCard.anilistId])}
                positionLabel={
                  cards.length > 1 ? `${selectedIndex + 1} / ${cards.length}` : undefined
                }
                onPrev={
                  selectedIndex > 0
                    ? () => setSelectedCardId(cards[selectedIndex - 1].anilistId)
                    : undefined
                }
                onNext={
                  selectedIndex >= 0 && selectedIndex < cards.length - 1
                    ? () => setSelectedCardId(cards[selectedIndex + 1].anilistId)
                    : undefined
                }
                onBack={() => setSelectedCardId(null)}
                onClose={onClose}
                onAdd={handleAddCard}
                onFeedback={(card, reason) => {
                  handleFeedback(card, reason);
                  setSelectedCardId(null);
                }}
              />
            ) : (
              <>
                {/* macOS Tahoe Sheet Header + Controls */}
                <header
                  className={cn(
                    'shrink-0 px-5 pt-4 pb-3 sm:px-7 sm:pt-5 sm:pb-3.5 transition-[border-color,box-shadow] duration-150',
                    hasScrolled
                      ? 'border-b border-[var(--border-strong)] shadow-[0_6px_18px_-12px_rgba(0,0,0,0.25)]'
                      : 'border-b border-[var(--border-hairline)]'
                  )}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <h2
                        data-testid="ai-curator-identity-title"
                        className="apple-display text-[22px] sm:text-[24px] font-bold tracking-[-0.028em] text-[var(--text-primary)] leading-tight"
                      >
                        {curatorIdentity.name}
                      </h2>
                      <p className="mt-1 text-[13px] leading-[1.45] text-[var(--text-secondary)] max-w-[66ch]">
                        {curatorIdentity.subtitle}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={onClose}
                      aria-label={copy.closeAria}
                      data-testid="ai-curator-close-button"
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--bg-subtle)]/80 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-[0.95] transition-[background-color,color,transform] duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    >
                      <X className="h-4 w-4" strokeWidth={2} />
                    </button>
                  </div>

                  {/* Capsule Search Prompt + Single Primary CTA */}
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

                  {/* 6-Mode macOS Segmented Control */}
                  <div className="mt-3">
                    <div
                      role="group"
                      aria-label={copy.moodGroupAria}
                      className="grid grid-cols-3 sm:grid-cols-6 gap-0.5 rounded-[10px] bg-black/[0.055] dark:bg-white/[0.075] p-[3px]"
                    >
                      {copy.moods.map((item) => {
                        const active = mood === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setMood(item.id)}
                            data-testid={`ai-curator-mood-${item.id}`}
                            className={cn(
                              'flex h-[28px] items-center justify-center rounded-[7px] px-2 text-[12px] font-medium transition-[background-color,color,box-shadow] duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                              active
                                ? 'bg-[var(--bg-surface)] dark:bg-[#3a3a3f] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.12),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_3px_rgba(0,0,0,0.42),inset_0_0.5px_0_rgba(255,255,255,0.12)]'
                                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                            )}
                          >
                            <span className="truncate">{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Quick-Filter Toggles + Web Search Switch */}
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2.5">
                    <div
                      role="group"
                      aria-label={copy.filtersGroupAria}
                      className="flex flex-wrap items-center gap-1.5"
                    >
                      {copy.quickFilterOptions.map((option) => {
                        const active = quickFilters.includes(option.id);
                        return (
                          <button
                            key={option.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => toggleQuickFilter(option.id)}
                            data-testid={`ai-curator-filter-${option.id}`}
                            className={cn(
                              'inline-flex h-[26px] items-center gap-1 rounded-full border px-2.5 text-[11.5px] font-medium transition-[background-color,border-color,color] duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                              active
                                ? 'border-[var(--accent)]/40 bg-[var(--bg-active)] text-[var(--accent)]'
                                : 'border-[var(--border-hairline)] bg-transparent text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                            )}
                          >
                            {active && <Check className="h-3 w-3 shrink-0" strokeWidth={2.5} />}
                            <span>{option.label}</span>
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
                      className="inline-flex items-center gap-2 rounded-[8px] py-0.5 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors duration-150 cursor-pointer"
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

                  {/* Quiet Guardrail Status Line + History & Feedback Triggers */}
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11.5px] text-[var(--text-tertiary)] tabular-nums">
                    <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                      <ShieldCheck
                        className="h-3.5 w-3.5 text-[var(--accent)] shrink-0"
                        strokeWidth={2}
                      />
                      <span>
                        {copy.guardrail(tasteProfile.totalAnimeInLibrary)}
                        {history.length > 0 && (
                          <>
                            {' · '}
                            {extractHistoryCooldownIds(history).length}{' '}
                            {locale === 'en'
                              ? 'in memory'
                              : locale === 'ja'
                                ? '履歴記憶'
                                : 'na memória'}
                          </>
                        )}
                      </span>
                    </span>

                    <div className="flex items-center gap-1.5">
                      {history.length > 0 && (
                        <button
                          type="button"
                          aria-expanded={showHistoryDrawer}
                          onClick={() => {
                            setShowHistoryDrawer((prev) => !prev);
                            setShowFeedbackManager(false);
                          }}
                          data-testid="ai-curator-history-button"
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-[7px] px-2 py-0.5 text-[11.5px] font-medium transition-colors cursor-pointer',
                            showHistoryDrawer
                              ? 'bg-[var(--bg-active)] text-[var(--accent)]'
                              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                          )}
                        >
                          <History className="h-3 w-3" strokeWidth={2} />
                          <span>
                            {locale === 'en'
                              ? `History (${history.length})`
                              : locale === 'ja'
                                ? `履歴 (${history.length})`
                                : `Histórico (${history.length})`}
                          </span>
                        </button>
                      )}

                      {feedback.length > 0 && (
                        <button
                          type="button"
                          aria-expanded={showFeedbackManager}
                          onClick={() => {
                            setShowFeedbackManager((prev) => !prev);
                            setShowHistoryDrawer(false);
                          }}
                          data-testid="ai-curator-adjustments-button"
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-[7px] px-2 py-0.5 text-[11.5px] font-medium transition-colors cursor-pointer',
                            showFeedbackManager
                              ? 'bg-[var(--bg-active)] text-[var(--accent)]'
                              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                          )}
                        >
                          <SlidersHorizontal className="h-3 w-3" strokeWidth={2} />
                          <span>{copy.adjustmentsBtn(feedback.length)}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </header>

                {/* Scrollable Content Viewport */}
                <div
                  ref={scrollRef}
                  onScroll={(e) => {
                    const scrolled = e.currentTarget.scrollTop > 4;
                    if (scrolled !== hasScrolled) setHasScrolled(scrolled);
                  }}
                  className="flex-1 overflow-y-auto px-5 py-5 sm:px-7"
                >
                  {/* Collapsible Saved Consultation History Drawer */}
                  <AnimatePresence initial={false}>
                    {showHistoryDrawer && history.length > 0 && (
                      <motion.section
                        aria-label={
                          locale === 'en'
                            ? 'Saved consultation history'
                            : locale === 'ja'
                              ? '保存された検索履歴'
                              : 'Histórico de consultas'
                        }
                        data-testid="ai-curator-history-panel"
                        initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                        transition={{ duration: 0.16, ease: APPLE_EASE }}
                        className="mb-5 rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60 px-4 py-3"
                      >
                        <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
                          <h3 className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                            {locale === 'en'
                              ? 'Saved Consultations'
                              : locale === 'ja'
                                ? '保存された履歴'
                                : 'Consultas salvas'}
                          </h3>
                          <button
                            type="button"
                            onClick={handleClearHistory}
                            data-testid="ai-curator-clear-history-button"
                            className="inline-flex items-center gap-1 rounded-[7px] px-2 py-0.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--danger)] transition-colors cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" strokeWidth={2} />
                            <span>
                              {locale === 'en'
                                ? 'Clear history'
                                : locale === 'ja'
                                  ? '履歴を消去'
                                  : 'Limpar histórico'}
                            </span>
                          </button>
                        </div>

                        <ul className="mt-2 divide-y divide-[var(--border-hairline)]/60 max-h-[240px] overflow-y-auto">
                          {history.map((entry) => {
                            const moodLabel =
                              copy.moods.find((m) => m.id === entry.mood)?.label ??
                              entry.mood;
                            const dateStr = (() => {
                              try {
                                return new Intl.DateTimeFormat(locale, {
                                  day: '2-digit',
                                  month: 'short',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                }).format(new Date(entry.createdAt));
                              } catch {
                                return '';
                              }
                            })();
                            const previewTitles = entry.recommendations
                              .slice(0, 3)
                              .map((r) => r.title)
                              .join(', ');
                            return (
                              <li
                                key={entry.id}
                                className="flex items-center justify-between gap-3 py-2 first:pt-1 last:pb-0.5"
                              >
                                <button
                                  type="button"
                                  onClick={() => handleRestoreHistoryEntry(entry)}
                                  className="min-w-0 flex-1 text-left group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded-[6px]"
                                >
                                  <p className="truncate text-[12.5px] font-medium text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                                    {entry.prompt || moodLabel}
                                  </p>
                                  <p className="truncate text-[11.5px] text-[var(--text-tertiary)] tabular-nums">
                                    {dateStr} · {entry.recommendations.length}{' '}
                                    {locale === 'en'
                                      ? 'picks'
                                      : locale === 'ja'
                                        ? '件'
                                        : 'títulos'}
                                    {previewTitles ? ` · ${previewTitles}` : ''}
                                  </p>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteHistoryEntry(entry.id)}
                                  aria-label={
                                    locale === 'en'
                                      ? 'Remove consultation'
                                      : 'Remover consulta'
                                  }
                                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--danger)] transition-colors cursor-pointer"
                                >
                                  <X className="h-3.5 w-3.5" strokeWidth={2} />
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      </motion.section>
                    )}
                  </AnimatePresence>

                  {/* Collapsible Saved Feedback Adjustments Drawer */}
                  <AnimatePresence initial={false}>
                    {showFeedbackManager && feedback.length > 0 && (
                      <motion.section
                        aria-label={copy.adjustmentsTitle}
                        data-testid="ai-curator-adjustments-panel"
                        initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                        transition={{ duration: 0.16, ease: APPLE_EASE }}
                        className="mb-5 rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60 px-4 py-3"
                      >
                        <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
                          <h3 className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                            {copy.adjustmentsTitle}
                          </h3>
                          <button
                            type="button"
                            onClick={handleResetAllFeedback}
                            data-testid="ai-curator-adjustments-reset"
                            className="inline-flex items-center gap-1 rounded-[6px] px-2 py-0.5 text-[11.5px] font-medium text-[var(--danger)] hover:bg-[var(--danger)]/10 transition-colors cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" strokeWidth={2} />
                            <span>{copy.adjustmentsResetAll}</span>
                          </button>
                        </div>
                        <ul className="mt-2 max-h-[140px] overflow-y-auto divide-y divide-[var(--border-hairline)]">
                          {feedback.map((item) => (
                            <li
                              key={item.anilistId}
                              className="flex items-center justify-between gap-3 py-1.5 text-[12px]"
                            >
                              <div className="min-w-0 flex items-center gap-2">
                                <span className="truncate font-medium text-[var(--text-primary)]">
                                  {item.title}
                                </span>
                                <span className="shrink-0 text-[11px] text-[var(--text-tertiary)]">
                                  ·{' '}
                                  {item.reason === 'already_watched'
                                    ? copy.adjustmentsSeenTag
                                    : copy.adjustmentsSkipTag}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleRemoveFeedbackItem(item.anilistId)}
                                aria-label={copy.removeAdjustmentAria(item.title)}
                                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                              >
                                <X className="h-3.5 w-3.5" strokeWidth={2} />
                              </button>
                            </li>
                          ))}
                        </ul>
                      </motion.section>
                    )}
                  </AnimatePresence>

                  {/* Inline Undo Toast Strip for Feedback Revisions */}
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

                  {/* Staged Contextual Loading + Geometry-Matched Spotlight & Grid Skeletons */}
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

                      {/* Spotlight Skeleton */}
                      <div
                        aria-hidden="true"
                        className="flex flex-col sm:flex-row gap-4 sm:gap-5 rounded-[18px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 p-4 sm:p-5"
                      >
                        <div className="h-[168px] w-[112px] sm:h-[180px] sm:w-[120px] shrink-0 rounded-[12px] bg-[var(--bg-subtle)] animate-pulse" />
                        <div className="flex flex-1 flex-col justify-between gap-3 py-0.5">
                          <div className="space-y-2">
                            <div className="h-3 w-36 rounded bg-[var(--bg-subtle)] animate-pulse" />
                            <div className="h-5 w-2/3 rounded bg-[var(--bg-subtle)] animate-pulse" />
                            <div className="h-3.5 w-1/2 rounded bg-[var(--bg-subtle)]/80 animate-pulse" />
                            <div className="h-3.5 w-full rounded bg-[var(--bg-subtle)]/70 animate-pulse" />
                            <div className="h-3.5 w-5/6 rounded bg-[var(--bg-subtle)]/70 animate-pulse" />
                          </div>
                          <div className="flex items-center gap-2">
                            <div className="h-8 w-32 rounded-full bg-[var(--bg-subtle)] animate-pulse" />
                            <div className="h-8 w-24 rounded-full bg-[var(--bg-subtle)]/75 animate-pulse" />
                          </div>
                        </div>
                      </div>

                      {/* Secondary 2-Column Skeleton */}
                      <div
                        aria-hidden="true"
                        className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-5"
                      >
                        {[0, 1, 2, 3].map((slot) => (
                          <div
                            key={slot}
                            className="flex gap-4 border-b border-[var(--border-hairline)] pb-5"
                          >
                            <div className="h-[138px] w-[92px] shrink-0 rounded-[12px] bg-[var(--bg-subtle)] animate-pulse" />
                            <div className="flex flex-1 flex-col justify-between py-0.5">
                              <div className="space-y-2">
                                <div className="flex items-center justify-between gap-3">
                                  <div className="h-4 w-3/5 rounded bg-[var(--bg-subtle)] animate-pulse" />
                                  <div className="h-3.5 w-16 rounded bg-[var(--bg-subtle)] animate-pulse" />
                                </div>
                                <div className="h-3 w-2/5 rounded bg-[var(--bg-subtle)]/80 animate-pulse" />
                                <div className="h-3.5 w-4/5 rounded bg-[var(--bg-subtle)]/90 animate-pulse pt-1" />
                                <div className="h-3 w-full rounded bg-[var(--bg-subtle)]/70 animate-pulse" />
                              </div>
                              <div className="flex items-center gap-2 pt-2">
                                <div className="h-7 w-28 rounded-full bg-[var(--bg-subtle)] animate-pulse" />
                                <div className="h-7 w-14 rounded-full bg-[var(--bg-subtle)]/70 animate-pulse" />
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

                  {/* Calm Editorial Empty State with Live Taste DNA Overview */}
                  {!loading && !error && cards.length === 0 && (
                    <div
                      data-testid="ai-curator-empty"
                      className="mx-auto flex max-w-[660px] flex-col items-center justify-center py-6 sm:py-8 text-center"
                    >
                      <div className="mb-3.5 flex h-11 w-11 items-center justify-center rounded-full bg-[var(--bg-subtle)] text-[var(--accent)] ring-1 ring-[var(--border-hairline)]">
                        <Sparkles className="h-5 w-5" strokeWidth={1.9} />
                      </div>
                      <h3 className="apple-display text-[19px] font-semibold tracking-[-0.022em] text-[var(--text-primary)]">
                        {copy.emptyTitle}
                      </h3>
                      <p className="mt-1.5 text-[13.5px] leading-[1.55] text-[var(--text-secondary)] max-w-[58ch]">
                        {summary || copy.emptyHint}
                      </p>

                      {/* Quiet Single-Surface Taste DNA Strip */}
                      {tasteProfile.totalAnimeInLibrary > 0 && (
                        <div
                          data-testid="ai-curator-dna-strip"
                          className="mt-6 grid w-full grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-hairline)] rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 text-left"
                        >
                          <div className="px-4 py-3">
                            <p className="text-[11px] font-medium text-[var(--text-tertiary)]">
                              {copy.dnaGenresLabel}
                            </p>
                            <p className="mt-1 text-[12.5px] font-medium text-[var(--text-primary)] leading-snug">
                              {dnaTopGenres.length > 0
                                ? dnaTopGenres.join(' · ')
                                : copy.dnaEmptyFallback}
                            </p>
                          </div>
                          <div className="px-4 py-3">
                            <p className="text-[11px] font-medium text-[var(--text-tertiary)]">
                              {copy.dnaStudiosLabel}
                            </p>
                            <p className="mt-1 text-[12.5px] font-medium text-[var(--text-primary)] leading-snug line-clamp-2">
                              {dnaStudios.length > 0
                                ? dnaStudios.join(' · ')
                                : copy.dnaEmptyFallback}
                            </p>
                          </div>
                          <div className="px-4 py-3">
                            <p className="text-[11px] font-medium text-[var(--text-tertiary)]">
                              {copy.dnaMomentumLabel}
                            </p>
                            <p className="mt-1 text-[12.5px] font-medium text-[var(--text-primary)] leading-snug line-clamp-2">
                              {dnaMomentum.length > 0
                                ? dnaMomentum.join(' · ')
                                : tasteProfile.enduringDna.topFavorites[0]?.title ||
                                  copy.dnaEmptyFallback}
                            </p>
                          </div>
                        </div>
                      )}

                      {/* Library-Aware Starter Prompts */}
                      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                        {copy.quickPrompts.map((starter) => (
                          <button
                            key={starter}
                            type="button"
                            onClick={() => {
                              setPrompt(starter);
                              void runCuratorQuery({ mood, prompt: starter });
                            }}
                            className="group/starter inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/65 px-3.5 py-1.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-[0.98] transition-[border-color,background-color,color,transform] duration-150 cursor-pointer"
                          >
                            <span className="max-w-[320px] truncate">{starter}</span>
                            <ArrowUpRight
                              className="h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)] group-hover/starter:text-[var(--accent)] transition-colors"
                              strokeWidth={2}
                            />
                          </button>
                        ))}
                      </div>

                      <p className="mt-6 text-[11.5px] leading-[1.45] text-[var(--text-tertiary)] max-w-[56ch]">
                        {copy.aiDisclosure}
                      </p>
                    </div>
                  )}

                  {/* Editorial Results: Curator Bar + #1 Spotlight + 2-Column Hairline Grid */}
                  {!loading && !error && cards.length > 0 && (
                    <div className="space-y-6">
                      {/* Curator Summary + Fresh Batch Action */}
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-[var(--border-hairline)] pb-4">
                        <div className="min-w-0 space-y-1">
                          {summary && (
                            <p
                              data-testid="ai-curator-summary"
                              className="text-[13.5px] leading-[1.55] text-[var(--text-primary)] max-w-[72ch]"
                            >
                              {summary}
                            </p>
                          )}
                          {diagnostics && (
                            <p className="text-[11.5px] text-[var(--text-tertiary)] tabular-nums">
                              {copy.diagnosticsLine(
                                diagnostics.blockedFranchiseCount,
                                diagnostics.graphCandidatesScanned,
                                diagnostics.referenceMatchedTitle
                              )}
                            </p>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => void runCuratorQuery({ freshBatch: true })}
                          title={copy.freshBatchTitle}
                          data-testid="ai-curator-fresh-batch"
                          className="inline-flex h-[32px] shrink-0 items-center gap-1.5 self-start rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/75 px-3 text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] active:scale-[0.97] transition-[border-color,background-color,transform] duration-150 cursor-pointer whitespace-nowrap"
                        >
                          <RefreshCw className="h-3.5 w-3.5 text-[var(--accent)]" strokeWidth={2} />
                          <span>{copy.freshBatchBtn}</span>
                        </button>
                      </div>

                      {/* Conversational Multi-Turn Refinement Strip (macOS Tahoe Spotlight style) */}
                      <section
                        aria-label={
                          locale === 'en'
                            ? 'Refine this curation'
                            : locale === 'ja'
                              ? 'この提案をさらに調整'
                              : 'Refinar esta curadoria'
                        }
                        data-testid="ai-curator-refinement-bar"
                        className="rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 px-3.5 py-3 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--text-tertiary)]">
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]"
                              aria-hidden="true"
                            />
                            <span className="font-medium text-[var(--text-secondary)] tabular-nums">
                              {locale === 'en'
                                ? conversationTurn > 1
                                  ? `Active session · Turn ${conversationTurn}`
                                  : 'Follow-up refinement'
                                : locale === 'ja'
                                  ? conversationTurn > 1
                                    ? `対話セッション · ターン ${conversationTurn}`
                                    : '条件を追加して絞り込む'
                                  : conversationTurn > 1
                                    ? `Sessão ativa · Turno ${conversationTurn}`
                                    : 'Refinar esta seleção'}
                            </span>
                            {refinementTrail.length > 0 && (
                              <span className="truncate text-[var(--text-tertiary)]">
                                · {refinementTrail[refinementTrail.length - 1]}
                              </span>
                            )}
                          </div>

                          {conversationTurn > 1 && (
                            <button
                              type="button"
                              onClick={handleResetConversationSession}
                              data-testid="ai-curator-reset-session"
                              className="inline-flex items-center gap-1 rounded-[7px] px-2 py-0.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                            >
                              <RotateCcw className="h-3 w-3" strokeWidth={2} />
                              <span>
                                {locale === 'en'
                                  ? 'New session'
                                  : locale === 'ja'
                                    ? '新しいセッション'
                                    : 'Nova sessão'}
                              </span>
                            </button>
                          )}
                        </div>

                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (!refinementInput.trim() || loading) return;
                            void runCuratorQuery({
                              refinementInstruction: refinementInput.trim(),
                            });
                          }}
                          className="flex items-center gap-2"
                        >
                          <input
                            ref={refinementInputRef}
                            type="text"
                            value={refinementInput}
                            onChange={(e) => setRefinementInput(e.target.value)}
                            placeholder={
                              locale === 'en'
                                ? 'Refine these picks (e.g., shorter under 12 eps, darker tone, closer to #1)…'
                                : locale === 'ja'
                                  ? 'さらに調整（例：12話以内で短め、もう少しシリアス、1位に近い作品）…'
                                  : 'Peça um ajuste (ex: mais curtos até 12 eps, clima mais sério, parecido com o #1)…'
                            }
                            data-testid="ai-curator-refinement-input"
                            className="h-[34px] flex-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/90 px-3.5 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/20 focus:outline-none transition-[border-color,box-shadow] duration-150"
                          />
                          <button
                            type="submit"
                            disabled={!refinementInput.trim() || loading}
                            aria-label={
                              locale === 'en'
                                ? 'Apply refinement'
                                : locale === 'ja'
                                  ? '調整を適用'
                                  : 'Aplicar refinamento'
                            }
                            data-testid="ai-curator-refinement-submit"
                            className="inline-flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-white disabled:opacity-40 hover:opacity-95 active:scale-[0.96] transition-[opacity,transform] duration-150 cursor-pointer disabled:cursor-default"
                          >
                            <ArrowUp className="h-4 w-4" strokeWidth={2.3} />
                          </button>
                        </form>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {(locale === 'en'
                            ? [
                                {
                                  label: 'Shorter (≤ 12 eps)',
                                  instruction: 'Keep only short series with up to 12 episodes',
                                },
                                {
                                  label: 'Darker tone',
                                  instruction: 'Shift toward a more serious, mature, atmospheric tone',
                                },
                                ...(spotlightCard
                                  ? [
                                      {
                                        label: `Closer to #1`,
                                        instruction: `Find more unseen anime closely similar to ${spotlightCard.title}`,
                                      },
                                    ]
                                  : []),
                                {
                                  label: 'Films only',
                                  instruction: 'Switch to standalone acclaimed anime films only',
                                },
                              ]
                            : locale === 'ja'
                              ? [
                                  {
                                    label: '12話以内',
                                    instruction: '12話以内で完結する短編のみに絞って',
                                  },
                                  {
                                    label: 'よりシリアスに',
                                    instruction: 'もっと落ち着いた大人向けのシリアスな雰囲気にして',
                                  },
                                  ...(spotlightCard
                                    ? [
                                        {
                                          label: '1位に近く',
                                          instruction: `${spotlightCard.title}に近い雰囲気の未視聴作をもっと提案して`,
                                        },
                                      ]
                                    : []),
                                  {
                                    label: '劇場版のみ',
                                    instruction: '単発で完結する評価の高い劇場版アニメのみにして',
                                  },
                                ]
                              : [
                                  {
                                    label: 'Mais curtos (≤ 12 eps)',
                                    instruction: 'Troque por animes curtos fechados em até 12 episódios',
                                  },
                                  {
                                    label: 'Clima mais sério',
                                    instruction: 'Deixe a seleção mais madura, séria e atmosférica',
                                  },
                                  ...(spotlightCard
                                    ? [
                                        {
                                          label: 'Mais parecido com o #1',
                                          instruction: `Traga mais opções inéditas bem parecidas com ${spotlightCard.title}`,
                                        },
                                      ]
                                    : []),
                                  {
                                    label: 'Só filmes fechados',
                                    instruction: 'Mude para apenas filmes de animação aclamados e fechados',
                                  },
                                ]
                          ).map((chip) => (
                            <button
                              key={chip.label}
                              type="button"
                              disabled={loading}
                              onClick={() =>
                                void runCuratorQuery({
                                  refinementInstruction: chip.instruction,
                                })
                              }
                              className="inline-flex h-[26px] items-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/75 px-2.5 text-[11.5px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-[0.98] transition-[border-color,background-color,color,transform] duration-150 cursor-pointer disabled:opacity-50"
                            >
                              {chip.label}
                            </button>
                          ))}
                        </div>
                      </section>

                      {/* #1 Top Match Editorial Spotlight */}
                      {spotlightCard && (() => {
                        const isAdded = Boolean(addedIds[spotlightCard.anilistId]);
                        const spotlightMeta = [
                          spotlightCard.seasonYear,
                          spotlightCard.episodes
                            ? `${spotlightCard.episodes} ep`
                            : formatFormatLabel(spotlightCard.format, locale),
                          spotlightCard.studios?.[0],
                          spotlightCard.averageScore
                            ? `${(spotlightCard.averageScore / 10).toFixed(1)}★`
                            : null,
                          ...(spotlightCard.genres ?? []).slice(0, 2).map((g) => translateGenre(g)),
                        ].filter(Boolean);

                        return (
                          <motion.article
                            key={`spotlight-${spotlightCard.anilistId}`}
                            initial={
                              prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 6 }
                            }
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: prefersReducedMotion ? 0.01 : 0.2, ease: APPLE_EASE }}
                            data-testid={`ai-curator-spotlight-${spotlightCard.anilistId}`}
                            onMouseEnter={() => {
                              if (spotlightCard.malId) {
                                prefetchAnimeDetails(String(spotlightCard.malId));
                              }
                            }}
                            className="group flex flex-col sm:flex-row gap-4 sm:gap-5 rounded-[18px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 p-4 sm:p-5"
                          >
                            <button
                              type="button"
                              onClick={() => setSelectedCardId(spotlightCard.anilistId)}
                              onFocus={() => {
                                if (spotlightCard.malId) {
                                  prefetchAnimeDetails(String(spotlightCard.malId));
                                }
                              }}
                              aria-label={`${copy.viewDetails}: ${spotlightCard.title}`}
                              data-testid={`ai-curator-open-detail-cover-${spotlightCard.anilistId}`}
                              className="replay-cover-frame replay-hover-lift h-[168px] w-[112px] sm:h-[180px] sm:w-[120px] shrink-0 overflow-hidden rounded-[12px] bg-[var(--bg-subtle)] ring-1 ring-[var(--cover-ring)] transition-[transform,box-shadow] duration-200 hover:shadow-[0_12px_28px_rgba(0,0,0,0.22)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer text-left"
                            >
                              <GameCover
                                coverUrl={spotlightCard.coverUrl}
                                title={spotlightCard.title}
                                developer={spotlightCard.studios?.[0] || ''}
                                releaseYear={
                                  spotlightCard.seasonYear ?? new Date().getFullYear()
                                }
                                compact
                                className="h-full w-full rounded-[12px]"
                              />
                            </button>

                            <div className="flex min-w-0 flex-1 flex-col justify-between gap-3">
                              <button
                                type="button"
                                onClick={() => setSelectedCardId(spotlightCard.anilistId)}
                                onFocus={() => {
                                  if (spotlightCard.malId) {
                                    prefetchAnimeDetails(String(spotlightCard.malId));
                                  }
                                }}
                                data-testid={`ai-curator-open-detail-${spotlightCard.anilistId}`}
                                className="group/info block w-full rounded-lg text-left space-y-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer"
                              >
                                <p className="text-[11.5px] font-semibold text-[var(--accent)] tabular-nums">
                                  {copy.spotlightKicker} · {spotlightCard.matchScore}
                                  {copy.matchSuffix}
                                </p>

                                <h3 className="apple-display text-[18px] sm:text-[20px] font-bold tracking-[-0.022em] leading-[1.18] text-[var(--text-primary)] group-hover/info:text-[var(--accent)] transition-colors">
                                  {spotlightCard.title}
                                </h3>

                                <p className="truncate text-[12px] text-[var(--text-tertiary)] tabular-nums">
                                  {spotlightMeta.join(' · ')}
                                </p>

                                <p className="pt-0.5 text-[13.5px] font-semibold text-[var(--text-primary)] leading-snug">
                                  {spotlightCard.headline}
                                </p>
                                <p className="text-[13px] leading-[1.55] text-[var(--text-secondary)] line-clamp-3">
                                  {spotlightCard.whyItFits}
                                </p>

                                {(spotlightCard.connectedTo?.length ?? 0) > 0 && (
                                  <p className="pt-0.5 truncate text-[12px] text-[var(--text-tertiary)]">
                                    {copy.connectedLabel}:{' '}
                                    <span className="font-medium text-[var(--text-secondary)]">
                                      {spotlightCard.connectedTo.join(', ')}
                                    </span>
                                  </p>
                                )}
                              </button>

                              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={isAdded}
                                    onClick={() => void handleAddCard(spotlightCard)}
                                    data-testid={`ai-curator-add-${spotlightCard.anilistId}`}
                                    className={cn(
                                      'inline-flex h-[34px] items-center gap-1.5 rounded-full px-4 text-[12.5px] font-semibold transition-[background-color,color,transform] duration-150 whitespace-nowrap',
                                      isAdded
                                        ? 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] cursor-default'
                                        : 'replay-primary-pill active:scale-[0.97] cursor-pointer'
                                    )}
                                  >
                                    {isAdded ? (
                                      <Check
                                        className="h-3.5 w-3.5 text-[var(--accent)]"
                                        strokeWidth={2.5}
                                      />
                                    ) : (
                                      <Plus className="h-3.5 w-3.5" strokeWidth={2.3} />
                                    )}
                                    <span>{isAdded ? copy.added : copy.addToList}</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => setSelectedCardId(spotlightCard.anilistId)}
                                    className="inline-flex h-[34px] items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 px-3.5 text-[12.5px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] active:scale-[0.97] transition-[border-color,background-color,transform] duration-150 cursor-pointer whitespace-nowrap"
                                  >
                                    <span>{copy.viewDetails}</span>
                                    <ChevronRight className="h-3.5 w-3.5 text-[var(--text-tertiary)]" />
                                  </button>
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleFeedback(spotlightCard, 'already_watched')
                                    }
                                    data-testid={`ai-curator-seen-${spotlightCard.anilistId}`}
                                    title={copy.alreadySeenTitle}
                                    aria-label={`${copy.alreadySeenTitle}: ${spotlightCard.title}`}
                                    className="inline-flex h-[32px] items-center gap-1 rounded-full px-2.5 text-[12px] font-medium text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-[0.97] transition-[background-color,color,transform] duration-150 cursor-pointer whitespace-nowrap"
                                  >
                                    <EyeOff className="h-3.5 w-3.5 shrink-0" strokeWidth={1.85} />
                                    <span>{copy.alreadySeen}</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleFeedback(spotlightCard, 'not_interested')
                                    }
                                    data-testid={`ai-curator-dislike-${spotlightCard.anilistId}`}
                                    title={copy.notInterestedTitle}
                                    aria-label={`${copy.notInterestedTitle}: ${spotlightCard.title}`}
                                    className="inline-flex h-[32px] items-center gap-1 rounded-full px-2.5 text-[12px] font-medium text-[var(--text-tertiary)] hover:bg-[var(--danger)]/10 hover:text-[var(--danger)] active:scale-[0.97] transition-[background-color,color,transform] duration-150 cursor-pointer whitespace-nowrap"
                                  >
                                    <ThumbsDown
                                      className="h-3.5 w-3.5 shrink-0"
                                      strokeWidth={1.85}
                                    />
                                    <span>{copy.notInterested}</span>
                                  </button>
                                </div>
                              </div>
                            </div>
                          </motion.article>
                        );
                      })()}

                      {/* Secondary 2-Column Editorial Grid */}
                      {secondaryCards.length > 0 && (
                        <div
                          data-testid="ai-curator-results-grid"
                          className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-5"
                        >
                          <AnimatePresence initial={false}>
                            {secondaryCards.map((card, idx) => {
                              const isAdded = Boolean(addedIds[card.anilistId]);
                              const metaParts = [
                                card.seasonYear,
                                card.episodes
                                  ? `${card.episodes} ep`
                                  : formatFormatLabel(card.format, locale),
                                card.studios?.[0],
                                card.averageScore
                                  ? `${(card.averageScore / 10).toFixed(1)}★`
                                  : null,
                              ].filter(Boolean);

                              return (
                                <motion.article
                                  key={card.anilistId}
                                  layout={!prefersReducedMotion}
                                  initial={
                                    prefersReducedMotion
                                      ? { opacity: 0 }
                                      : { opacity: 0, y: 6 }
                                  }
                                  animate={{ opacity: 1, y: 0 }}
                                  exit={
                                    prefersReducedMotion
                                      ? { opacity: 0 }
                                      : { opacity: 0, scale: 0.97 }
                                  }
                                  transition={{
                                    duration: prefersReducedMotion ? 0.01 : 0.2,
                                    delay: prefersReducedMotion
                                      ? 0
                                      : Math.min(idx * 0.03, 0.14),
                                    ease: APPLE_EASE,
                                  }}
                                  data-testid={`ai-curator-card-${card.anilistId}`}
                                  onMouseEnter={() => {
                                    if (card.malId) prefetchAnimeDetails(String(card.malId));
                                  }}
                                  className="group flex gap-4 border-b border-[var(--border-hairline)] pb-5"
                                >
                                  {/* Crisp 2:3 Poster Artwork */}
                                  <button
                                    type="button"
                                    onClick={() => setSelectedCardId(card.anilistId)}
                                    onFocus={() => {
                                      if (card.malId) prefetchAnimeDetails(String(card.malId));
                                    }}
                                    aria-label={`${copy.viewDetails}: ${card.title}`}
                                    data-testid={`ai-curator-open-detail-cover-${card.anilistId}`}
                                    className="replay-cover-frame replay-hover-lift h-[126px] w-[84px] sm:h-[138px] sm:w-[92px] shrink-0 overflow-hidden rounded-[12px] bg-[var(--bg-subtle)] ring-1 ring-[var(--cover-ring)] transition-[transform,box-shadow] duration-200 hover:shadow-[0_10px_24px_rgba(0,0,0,0.2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer text-left"
                                  >
                                    <GameCover
                                      coverUrl={card.coverUrl}
                                      title={card.title}
                                      developer={card.studios?.[0] || ''}
                                      releaseYear={card.seasonYear ?? new Date().getFullYear()}
                                      compact
                                      className="h-full w-full rounded-[12px]"
                                    />
                                  </button>

                                  <div className="flex min-w-0 flex-1 flex-col justify-between gap-2.5">
                                    <button
                                      type="button"
                                      onClick={() => setSelectedCardId(card.anilistId)}
                                      onFocus={() => {
                                        if (card.malId) prefetchAnimeDetails(String(card.malId));
                                      }}
                                      data-testid={`ai-curator-open-detail-${card.anilistId}`}
                                      className="group/info block w-full rounded-lg text-left space-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer"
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
                                        {(card.connectedTo?.length ?? 0) > 0 ? (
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
                                          <Check
                                            className="h-3.5 w-3.5 text-[var(--accent)]"
                                            strokeWidth={2.4}
                                          />
                                        ) : (
                                          <Plus className="h-3.5 w-3.5" strokeWidth={2.2} />
                                        )}
                                        <span>{isAdded ? copy.added : copy.addToList}</span>
                                      </button>

                                      <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleFeedback(card, 'already_watched')
                                          }
                                          data-testid={`ai-curator-seen-${card.anilistId}`}
                                          title={copy.alreadySeenTitle}
                                          aria-label={`${copy.alreadySeenTitle}: ${card.title}`}
                                          className="inline-flex h-[30px] min-w-[30px] items-center justify-center gap-1 rounded-full px-2 text-[12px] font-medium text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-[0.97] transition-[background-color,color,transform] duration-150 cursor-pointer whitespace-nowrap"
                                        >
                                          <EyeOff
                                            className="h-3.5 w-3.5 shrink-0"
                                            strokeWidth={1.85}
                                          />
                                          <span className="hidden sm:inline">
                                            {copy.alreadySeen}
                                          </span>
                                        </button>

                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleFeedback(card, 'not_interested')
                                          }
                                          data-testid={`ai-curator-dislike-${card.anilistId}`}
                                          title={copy.notInterestedTitle}
                                          aria-label={`${copy.notInterestedTitle}: ${card.title}`}
                                          className="inline-flex h-[30px] min-w-[30px] items-center justify-center gap-1 rounded-full px-2 text-[12px] font-medium text-[var(--text-tertiary)] hover:bg-[var(--danger)]/10 hover:text-[var(--danger)] active:scale-[0.97] transition-[background-color,color,transform] duration-150 cursor-pointer whitespace-nowrap"
                                        >
                                          <ThumbsDown
                                            className="h-3.5 w-3.5 shrink-0"
                                            strokeWidth={1.85}
                                          />
                                          <span className="hidden sm:inline">
                                            {copy.notInterested}
                                          </span>
                                        </button>
                                      </div>
                                    </div>
                                  </div>
                                </motion.article>
                              );
                            })}
                          </AnimatePresence>
                        </div>
                      )}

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

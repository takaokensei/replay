import { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  Clock,
  Filter,
  Flame,
  Heart,
  Sparkles,
  Star,
  Trophy,
  X,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/src/components/ui/dialog';
import { Button } from '@/src/components/ui/button';
import {
  GAME_STATUS_LIST,
  type GameItem,
  type GameStatus,
  type MediaType,
} from '@/src/lib/games-logic';
import {
  describeSmartListRules,
  evaluateSmartList,
  hasAnySmartRule,
  SMART_LIST_ICON_OPTIONS,
  type SmartList,
  type SmartListIconId,
  type SmartListRules,
} from '@/src/lib/smart-lists';
import { useI18n } from '@/src/hooks/useI18n';
import { cn } from '@/src/lib/utils';

export function getSmartListIconComponent(icon: SmartListIconId) {
  switch (icon) {
    case 'star':
      return Star;
    case 'clock':
      return Clock;
    case 'flame':
      return Flame;
    case 'heart':
      return Heart;
    case 'filter':
      return Filter;
    case 'bookmark':
      return Bookmark;
    case 'trophy':
      return Trophy;
    case 'sparkles':
    default:
      return Sparkles;
  }
}

interface SmartListDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mediaType: MediaType;
  items: readonly GameItem[];
  availablePlatforms: string[];
  availableGenres: string[];
  editingList?: SmartList | null;
  initialDraft?: {
    name?: string;
    icon?: SmartListIconId;
    rules?: SmartListRules;
  } | null;
  onSave: (payload: {
    id?: string;
    name: string;
    icon: SmartListIconId;
    rules: SmartListRules;
  }) => void;
}

export function SmartListDialog({
  open,
  onOpenChange,
  mediaType,
  items,
  availablePlatforms,
  availableGenres,
  editingList = null,
  initialDraft = null,
  onSave,
}: SmartListDialogProps) {
  const { locale, t, translateGenre } = useI18n();
  const isPt = locale === 'pt-BR';
  const isJa = locale === 'ja';
  const isAnime = mediaType === 'anime';

  const [name, setName] = useState('');
  const [icon, setIcon] = useState<SmartListIconId>('sparkles');
  const [statuses, setStatuses] = useState<GameStatus[]>([]);
  const [ratingMode, setRatingMode] = useState<'any' | '4' | '5' | 'unrated'>('any');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [hasNotes, setHasNotes] = useState(false);
  const [minHours, setMinHours] = useState('');
  const [maxHours, setMaxHours] = useState('');
  const [maxEpisodes, setMaxEpisodes] = useState('');
  const [updatedWithinDays, setUpdatedWithinDays] = useState<number | null>(null);
  const [platform, setPlatform] = useState('');
  const [genre, setGenre] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const sourceRules = editingList?.rules ?? initialDraft?.rules ?? {};
    setName(editingList?.name ?? initialDraft?.name ?? '');
    setIcon(editingList?.icon ?? initialDraft?.icon ?? 'sparkles');
    setStatuses(sourceRules.statuses ? [...sourceRules.statuses] : []);
    if (sourceRules.unratedOnly) {
      setRatingMode('unrated');
    } else if (sourceRules.minRating === 5) {
      setRatingMode('5');
    } else if (sourceRules.minRating && sourceRules.minRating >= 4) {
      setRatingMode('4');
    } else {
      setRatingMode('any');
    }
    setFavoritesOnly(Boolean(sourceRules.favoritesOnly));
    setHasNotes(Boolean(sourceRules.hasNotes));
    setMinHours(sourceRules.minHours ? String(sourceRules.minHours) : '');
    setMaxHours(sourceRules.maxHours ? String(sourceRules.maxHours) : '');
    setMaxEpisodes(sourceRules.maxEpisodes ? String(sourceRules.maxEpisodes) : '');
    setUpdatedWithinDays(sourceRules.updatedWithinDays ?? null);
    setPlatform(sourceRules.platform ?? '');
    setGenre(sourceRules.genre ?? '');
    setErrorMessage(null);
  }, [open, editingList, initialDraft]);

  const draftRules = useMemo<SmartListRules>(() => {
    const next: SmartListRules = {};
    if (statuses.length > 0) next.statuses = statuses;
    if (ratingMode === '5') next.minRating = 5;
    else if (ratingMode === '4') next.minRating = 4;
    else if (ratingMode === 'unrated') next.unratedOnly = true;
    if (favoritesOnly) next.favoritesOnly = true;
    if (hasNotes) next.hasNotes = true;
    const parsedMinH = Number(minHours);
    if (!isAnime && minHours.trim() && Number.isFinite(parsedMinH) && parsedMinH > 0) {
      next.minHours = parsedMinH;
    }
    const parsedMaxH = Number(maxHours);
    if (!isAnime && maxHours.trim() && Number.isFinite(parsedMaxH) && parsedMaxH > 0) {
      next.maxHours = parsedMaxH;
    }
    const parsedMaxEp = Number(maxEpisodes);
    if (isAnime && maxEpisodes.trim() && Number.isFinite(parsedMaxEp) && parsedMaxEp > 0) {
      next.maxEpisodes = Math.round(parsedMaxEp);
    }
    if (updatedWithinDays && updatedWithinDays > 0) {
      next.updatedWithinDays = updatedWithinDays;
    }
    if (!isAnime && platform.trim()) next.platform = platform.trim();
    if (genre.trim()) next.genre = genre.trim();
    return next;
  }, [
    statuses,
    ratingMode,
    favoritesOnly,
    hasNotes,
    minHours,
    maxHours,
    maxEpisodes,
    updatedWithinDays,
    platform,
    genre,
    isAnime,
  ]);

  const matchedItems = useMemo(
    () => evaluateSmartList(items, { mediaType, rules: draftRules }),
    [items, mediaType, draftRules]
  );

  const statusMeta = isAnime ? t.animeStatuses : t.statuses;
  const statusLabelMap = useMemo(
    () => ({
      playing: statusMeta.playing.label,
      completed: statusMeta.completed.label,
      wishlist: statusMeta.wishlist.label,
      paused: statusMeta.paused.label,
      dropped: statusMeta.dropped.label,
    }),
    [statusMeta]
  );

  const ruleSummary = useMemo(
    () => describeSmartListRules(draftRules, locale, statusLabelMap),
    [draftRules, locale, statusLabelMap]
  );

  const copy = isPt
    ? {
        titleNew: 'Nova Lista Inteligente',
        titleEdit: 'Editar Lista Inteligente',
        subtitle:
          'Atualiza automaticamente conforme sua biblioteca muda.',
        nameLabel: 'Nome da lista',
        namePlaceholder: isAnime ? 'Ex: Favoritos curtos' : 'Ex: RPGs 5 estrelas',
        iconLabel: 'Ícone',
        statusLabel: 'Status',
        ratingLabel: 'Avaliação',
        ratingAny: 'Qualquer',
        rating4: '4★+',
        rating5: '5★',
        ratingUnrated: 'Sem nota',
        favoritesOnly: 'Apenas favoritos',
        hasNotes: 'Apenas com notas pessoais',
        minHours: 'Horas mínimas',
        maxHours: 'Horas máximas',
        maxEpisodes: 'Máximo de episódios',
        recentLabel: 'Atualizados recentemente',
        recentAny: 'Qualquer data',
        platformLabel: 'Plataforma',
        platformAny: 'Todas',
        genreLabel: 'Gênero',
        genreAny: 'Todos',
        matchCount:
          matchedItems.length === 1
            ? '1 título corresponde'
            : `${matchedItems.length} títulos correspondem`,
        errName: 'Digite um nome para a lista inteligente.',
        errRule: 'Escolha pelo menos uma regra para filtrar a biblioteca.',
        cancel: 'Cancelar',
        save: editingList ? 'Salvar alterações' : 'Criar Lista',
        close: 'Fechar',
      }
    : isJa
      ? {
          titleNew: '新しいスマートリスト',
          titleEdit: 'スマートリストを編集',
          subtitle: 'ライブラリの変化に合わせて自動で更新されます。',
          nameLabel: 'リスト名',
          namePlaceholder: isAnime ? '例: 短期お気に入り' : '例: ★5 RPG',
          iconLabel: 'アイコン',
          statusLabel: 'ステータス',
          ratingLabel: '評価',
          ratingAny: 'すべて',
          rating4: '4★+',
          rating5: '5★',
          ratingUnrated: '未評価',
          favoritesOnly: 'お気に入りのみ',
          hasNotes: 'メモありのみ',
          minHours: '最小プレイ時間',
          maxHours: '最大プレイ時間',
          maxEpisodes: '最大話数',
          recentLabel: '最近の更新',
          recentAny: 'すべての期間',
          platformLabel: 'プラットフォーム',
          platformAny: 'すべて',
          genreLabel: 'ジャンル',
          genreAny: 'すべて',
          matchCount: `${matchedItems.length}件が一致`,
          errName: 'リスト名を入力してください。',
          errRule: '少なくとも1つの条件を選択してください。',
          cancel: 'キャンセル',
          save: editingList ? '変更を保存' : 'リストを作成',
          close: '閉じる',
        }
      : {
          titleNew: 'New Smart List',
          titleEdit: 'Edit Smart List',
          subtitle: 'Automatically updates as your library changes.',
          nameLabel: 'List name',
          namePlaceholder: isAnime ? 'e.g. Short Favorites' : 'e.g. 5-Star RPGs',
          iconLabel: 'Icon',
          statusLabel: 'Status',
          ratingLabel: 'Rating',
          ratingAny: 'Any',
          rating4: '4★+',
          rating5: '5★',
          ratingUnrated: 'Unrated',
          favoritesOnly: 'Favorites only',
          hasNotes: 'Has personal notes',
          minHours: 'Min hours',
          maxHours: 'Max hours',
          maxEpisodes: 'Max episodes',
          recentLabel: 'Recently updated',
          recentAny: 'Any time',
          platformLabel: 'Platform',
          platformAny: 'All',
          genreLabel: 'Genre',
          genreAny: 'All',
          matchCount:
            matchedItems.length === 1
              ? '1 title matches'
              : `${matchedItems.length} titles match`,
          errName: 'Enter a name for this Smart List.',
          errRule: 'Select at least one rule to filter your library.',
          cancel: 'Cancel',
          save: editingList ? 'Save Changes' : 'Create Smart List',
          close: 'Close',
        };

  const toggleStatus = (status: GameStatus) => {
    setStatuses((prev) =>
      prev.includes(status)
        ? prev.filter((item) => item !== status)
        : [...prev, status]
    );
    setErrorMessage(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      setErrorMessage(copy.errName);
      return;
    }
    if (!hasAnySmartRule(draftRules)) {
      setErrorMessage(copy.errRule);
      return;
    }
    onSave({
      id: editingList?.id,
      name: cleanName,
      icon,
      rules: draftRules,
    });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        flush
        hideCloseButton
        data-testid="smart-list-dialog"
        className="sm:max-w-[560px] sm:max-h-[86dvh]"
      >
        {/* Sticky Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-5 py-3.5 shrink-0">
          <DialogHeader className="space-y-0.5 pr-0 text-left">
            <DialogTitle className="flex items-center gap-2 text-[16px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
              <Sparkles className="h-4 w-4 text-[var(--accent)]" strokeWidth={2} />
              <span>{editingList ? copy.titleEdit : copy.titleNew}</span>
            </DialogTitle>
            <DialogDescription className="text-[12px] text-[var(--text-secondary)]">
              {copy.subtitle}
            </DialogDescription>
          </DialogHeader>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label={copy.close}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
            {/* Name & Icon */}
            <div className="space-y-3">
              <div>
                <label
                  htmlFor="smart-list-name"
                  className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1.5"
                >
                  {copy.nameLabel}
                </label>
                <input
                  id="smart-list-name"
                  data-testid="smart-list-name-input"
                  type="text"
                  maxLength={48}
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  placeholder={copy.namePlaceholder}
                  className="h-9 w-full rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-[13.5px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/20"
                />
              </div>

              <div>
                <span className="block text-[12px] font-medium text-[var(--text-secondary)] mb-1.5">
                  {copy.iconLabel}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {SMART_LIST_ICON_OPTIONS.map((iconId) => {
                    const IconComp = getSmartListIconComponent(iconId);
                    const selected = icon === iconId;
                    return (
                      <button
                        key={iconId}
                        type="button"
                        onClick={() => setIcon(iconId)}
                        aria-label={iconId}
                        aria-pressed={selected}
                        className={cn(
                          'inline-flex h-8 w-8 items-center justify-center rounded-[9px] border transition-colors cursor-pointer',
                          selected
                            ? 'border-[var(--accent)] bg-[var(--accent)]/12 text-[var(--accent)]'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                        )}
                      >
                        <IconComp className="h-4 w-4" strokeWidth={1.9} />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Rules Card */}
            <div className="divide-y divide-[var(--border-hairline)] rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/35 overflow-hidden">
              {/* Status Multi-Select */}
              <div className="p-3.5 space-y-2">
                <span className="block text-[12px] font-medium text-[var(--text-secondary)]">
                  {copy.statusLabel}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {GAME_STATUS_LIST.map((st) => {
                    const active = statuses.includes(st);
                    return (
                      <button
                        key={st}
                        type="button"
                        data-testid={`smart-rule-status-${st}`}
                        aria-pressed={active}
                        onClick={() => toggleStatus(st)}
                        className={cn(
                          'inline-flex h-7 items-center rounded-full border px-2.5 text-[12px] font-medium transition-colors cursor-pointer',
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        )}
                      >
                        {statusLabelMap[st]}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Rating Segmented Control */}
              <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 p-3.5">
                <span className="text-[13px] font-medium text-[var(--text-primary)]">
                  {copy.ratingLabel}
                </span>
                <div className="inline-flex rounded-[9px] bg-black/[0.06] dark:bg-white/[0.08] p-[2.5px]">
                  {(
                    [
                      { id: 'any' as const, label: copy.ratingAny },
                      { id: '4' as const, label: copy.rating4 },
                      { id: '5' as const, label: copy.rating5 },
                      { id: 'unrated' as const, label: copy.ratingUnrated },
                    ]
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`smart-rule-rating-${opt.id}`}
                      onClick={() => {
                        setRatingMode(opt.id);
                        setErrorMessage(null);
                      }}
                      className={cn(
                        'h-7 rounded-[7px] px-2.5 text-[12px] font-medium transition-colors cursor-pointer',
                        ratingMode === opt.id
                          ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.12)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Boolean Toggles */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5">
                <label className="inline-flex items-center gap-2 text-[13px] text-[var(--text-primary)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    data-testid="smart-rule-favorites"
                    checked={favoritesOnly}
                    onChange={(e) => {
                      setFavoritesOnly(e.target.checked);
                      setErrorMessage(null);
                    }}
                    className="h-4 w-4 rounded accent-[var(--accent)] cursor-pointer"
                  />
                  <span>{copy.favoritesOnly}</span>
                </label>

                <label className="inline-flex items-center gap-2 text-[13px] text-[var(--text-primary)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    data-testid="smart-rule-notes"
                    checked={hasNotes}
                    onChange={(e) => {
                      setHasNotes(e.target.checked);
                      setErrorMessage(null);
                    }}
                    className="h-4 w-4 rounded accent-[var(--accent)] cursor-pointer"
                  />
                  <span>{copy.hasNotes}</span>
                </label>
              </div>

              {/* Hours / Episodes + Recency */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5">
                {isAnime ? (
                  <div>
                    <label
                      htmlFor="smart-rule-max-episodes"
                      className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1"
                    >
                      {copy.maxEpisodes}
                    </label>
                    <input
                      id="smart-rule-max-episodes"
                      type="number"
                      min={1}
                      max={2000}
                      placeholder="13"
                      value={maxEpisodes}
                      onChange={(e) => {
                        setMaxEpisodes(e.target.value);
                        setErrorMessage(null);
                      }}
                      className="h-8 w-full rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[12.5px] tabular-nums text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label
                        htmlFor="smart-rule-min-hours"
                        className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1"
                      >
                        {copy.minHours}
                      </label>
                      <input
                        id="smart-rule-min-hours"
                        type="number"
                        min={0}
                        max={5000}
                        placeholder="0"
                        value={minHours}
                        onChange={(e) => {
                          setMinHours(e.target.value);
                          setErrorMessage(null);
                        }}
                        className="h-8 w-full rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[12.5px] tabular-nums text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="smart-rule-max-hours"
                        className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1"
                      >
                        {copy.maxHours}
                      </label>
                      <input
                        id="smart-rule-max-hours"
                        type="number"
                        min={1}
                        max={5000}
                        placeholder="20"
                        value={maxHours}
                        onChange={(e) => {
                          setMaxHours(e.target.value);
                          setErrorMessage(null);
                        }}
                        className="h-8 w-full rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[12.5px] tabular-nums text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="smart-rule-recent"
                    className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1"
                  >
                    {copy.recentLabel}
                  </label>
                  <select
                    id="smart-rule-recent"
                    value={updatedWithinDays ? String(updatedWithinDays) : ''}
                    onChange={(e) => {
                      setUpdatedWithinDays(
                        e.target.value ? Number(e.target.value) : null
                      );
                      setErrorMessage(null);
                    }}
                    className="h-8 w-full rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[12.5px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none cursor-pointer"
                  >
                    <option value="">{copy.recentAny}</option>
                    <option value="7">7d</option>
                    <option value="30">30d</option>
                    <option value="90">90d</option>
                  </select>
                </div>
              </div>

              {/* Genre + Platform */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5">
                <div>
                  <label
                    htmlFor="smart-rule-genre"
                    className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1"
                  >
                    {copy.genreLabel}
                  </label>
                  <select
                    id="smart-rule-genre"
                    data-testid="smart-rule-genre-select"
                    value={genre}
                    onChange={(e) => {
                      setGenre(e.target.value);
                      setErrorMessage(null);
                    }}
                    className="h-8 w-full rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[12.5px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none cursor-pointer"
                  >
                    <option value="">{copy.genreAny}</option>
                    {availableGenres.map((g) => (
                      <option key={g} value={g}>
                        {translateGenre(g)}
                      </option>
                    ))}
                  </select>
                </div>

                {!isAnime && (
                  <div>
                    <label
                      htmlFor="smart-rule-platform"
                      className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1"
                    >
                      {copy.platformLabel}
                    </label>
                    <select
                      id="smart-rule-platform"
                      data-testid="smart-rule-platform-select"
                      value={platform}
                      onChange={(e) => {
                        setPlatform(e.target.value);
                        setErrorMessage(null);
                      }}
                      className="h-8 w-full rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[12.5px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none cursor-pointer"
                    >
                      <option value="">{copy.platformAny}</option>
                      {availablePlatforms.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </div>

            {/* Live Match Summary */}
            <div className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p
                  data-testid="smart-list-live-count"
                  className="text-[12.5px] font-semibold text-[var(--accent)] tabular-nums"
                >
                  {copy.matchCount}
                </p>
                <p className="truncate text-[11.5px] text-[var(--text-secondary)]">
                  {ruleSummary}
                </p>
              </div>
            </div>

            {errorMessage && (
              <p
                role="alert"
                className="text-[12.5px] font-medium text-red-600 dark:text-red-400"
              >
                {errorMessage}
              </p>
            )}
          </div>

          {/* Sticky Footer */}
          <div className="flex items-center justify-end gap-2 border-t border-[var(--border-hairline)] px-5 py-3.5 shrink-0">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => onOpenChange(false)}
            >
              {copy.cancel}
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              data-testid="smart-list-save-button"
            >
              {copy.save}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

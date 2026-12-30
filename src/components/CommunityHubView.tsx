import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Cloud,
  Film,
  Gamepad2,
  Gift,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Tv,
  Users,
} from 'lucide-react';
import { useI18n } from '@/src/hooks/useI18n';
import { resolveRovingTabIndex } from '@/src/lib/a11y-focus';
import type {
  AnimeGift,
  AnimeReview,
  CommunityProfile,
} from '@/src/lib/community';
import { CommunitySpoilerNotice } from '@/src/components/CommunitySpoilerNotice';
import { cn } from '@/src/lib/utils';

export type CommunityHubTab = 'profiles' | 'reviews' | 'gifts';

interface CommunityHubViewProps {
  onBack: () => void;
  currentUserUid: string;
  currentUserHandle: string;
  isLiveCloud: boolean;
  loading: boolean;
  profiles: CommunityProfile[];
  reviews: AnimeReview[];
  receivedGifts: AnimeGift[];
  sentGifts: AnimeGift[];
  initialTab?: CommunityHubTab;
  initialMemberHandle?: string | null;
  onRefresh: () => void;
  onOpenGiftComposer: (recipientUid?: string | null) => void;
  onOpenGiftReveal: (gift: AnimeGift) => void;
  onPreviewGiftReveal: () => void;
  onOpenSignIn?: () => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'R';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function CommunityHubView({
  onBack: _onBack,
  currentUserUid,
  currentUserHandle,
  isLiveCloud,
  loading,
  profiles,
  reviews,
  receivedGifts,
  sentGifts,
  initialTab = 'profiles',
  initialMemberHandle = null,
  onRefresh,
  onOpenGiftComposer,
  onOpenGiftReveal,
  onPreviewGiftReveal,
  onOpenSignIn,
}: CommunityHubViewProps) {
  const { locale } = useI18n();
  const isPt = locale === 'pt-BR';
  const isJa = locale === 'ja';

  const [activeTab, setActiveTab] = useState<CommunityHubTab>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedMemberUid, setSelectedMemberUid] = useState<string | null>(null);
  const [revealedSpoilers, setRevealedSpoilers] = useState<Record<string, boolean>>({});
  const tabButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const deepLinkAppliedRef = useRef<string | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  // Apply `?community=@handle` deep-link once matching profile loads
  useEffect(() => {
    const normalized = initialMemberHandle?.trim().toLowerCase().replace(/^@+/, '') ?? '';
    if (!normalized || deepLinkAppliedRef.current === normalized) return;
    const match = profiles.find((p) => p.handle.toLowerCase() === normalized);
    if (match) {
      deepLinkAppliedRef.current = normalized;
      setActiveTab('profiles');
      setSelectedMemberUid(match.uid);
    }
  }, [initialMemberHandle, profiles]);

  const pendingGiftsCount = useMemo(
    () => receivedGifts.filter((g) => g.status === 'pending' || g.status === 'opened').length,
    [receivedGifts]
  );

  const filteredProfiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase().replace(/^@+/, '');
    if (!q) return profiles;
    return profiles.filter(
      (p) =>
        p.handle.toLowerCase().includes(q) ||
        p.displayName.toLowerCase().includes(q) ||
        p.bio.toLowerCase().includes(q) ||
        p.favoriteAnimeTitles.some((t) => t.toLowerCase().includes(q))
    );
  }, [profiles, searchQuery]);

  const selectedMember = useMemo(
    () => profiles.find((p) => p.uid === selectedMemberUid) ?? null,
    [profiles, selectedMemberUid]
  );

  // Escape dismisses open member detail panel cleanly and restores focus to its card
  useEffect(() => {
    if (!selectedMember) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('[role="dialog"]')) return;
      event.preventDefault();
      const handle = selectedMember.handle;
      setSelectedMemberUid(null);
      window.requestAnimationFrame(() => {
        document
          .querySelector<HTMLElement>(`[data-testid="community-member-card-${handle}"]`)
          ?.focus({ preventScroll: true });
      });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedMember]);

  const copy = isPt
    ? {
        back: 'Voltar à biblioteca',
        title: 'Comunidade REPLAY',
        subtitle:
          'Explore perfis públicos estilo MAL, leia reviews de animes e compartilhe presentes pontuais da sua biblioteca do Drive.',
        tabProfiles: 'Membros',
        tabReviews: 'Reviews',
        tabGifts: 'Presentes Drive',
        searchPlaceholder: 'Buscar por @handle, nome ou anime favorito…',
        sendGiftCta: 'Presentear anime',
        previewCeremony: 'Testar animação de presente',
        receivedHeading: 'Presentes recebidos',
        sentHeading: 'Presentes enviados',
        openGiftCta: 'Abrir presente',
        viewGiftCta: 'Ver presente',
        emptyReceived: 'Nenhum presente recebido ainda.',
        emptySent: 'Você ainda não presenteou nenhum anime do seu Drive.',
        localBanner:
          'Você está no modo prévia local da Comunidade. Entre com Google para sincronizar perfis, publicar reviews reais e enviar presentes entre contas.',
        signIn: 'Entrar com Google',
        giftMember: 'Presentear anime do Drive',
        statusPending: 'Novo presente',
        statusOpened: 'Aberto · aguardando aceite',
        statusAccepted: 'Adicionado à biblioteca',
        statusDeclined: 'Recusado',
      }
    : isJa
      ? {
          back: 'ライブラリへ戻る',
          title: 'REPLAY コミュニティ',
          subtitle:
            '公開プロフィール閲覧、アニメレビュー、Google Drive 作品の個別ギフト送受信。',
          tabProfiles: 'メンバー',
          tabReviews: 'レビュー',
          tabGifts: 'Drive ギフト',
          searchPlaceholder: '@handle、名前、好きな作品で検索…',
          sendGiftCta: 'アニメを贈る',
          previewCeremony: '開封アニメーションを試す',
          receivedHeading: '届いたギフト',
          sentHeading: '贈ったギフト',
          openGiftCta: 'ギフトを開ける',
          viewGiftCta: '詳細を見る',
          emptyReceived: 'まだ届いたギフトはありません。',
          emptySent: 'まだ贈ったギフトはありません。',
          localBanner:
            '現在はローカルプレビュー表示です。Google でログインするとリアルタイムのコミュニティ同期とギフト送信が有効になります。',
          signIn: 'Google でログイン',
          giftMember: 'このメンバーにアニメを贈る',
          statusPending: '未開封ギフト',
          statusOpened: '開封済み',
          statusAccepted: 'ライブラリに追加済み',
          statusDeclined: '辞退済み',
        }
      : {
          back: 'Back to library',
          title: 'REPLAY Community',
          subtitle:
            'Explore MAL-style public member profiles, read anime reviews, and send scoped Google Drive anime gifts.',
          tabProfiles: 'Members',
          tabReviews: 'Reviews',
          tabGifts: 'Drive Gifts',
          searchPlaceholder: 'Search by @handle, name, or favorite anime…',
          sendGiftCta: 'Gift an anime',
          previewCeremony: 'Preview gift ceremony',
          receivedHeading: 'Received gifts',
          sentHeading: 'Sent gifts',
          openGiftCta: 'Open gift',
          viewGiftCta: 'View gift',
          emptyReceived: 'No anime gifts received yet.',
          emptySent: 'You haven’t gifted a Drive anime yet.',
          localBanner:
            'Viewing local Community preview. Sign in with Google to publish live profiles, reviews, and multi-user Drive gifts.',
          signIn: 'Sign in with Google',
          giftMember: 'Gift a Drive anime',
          statusPending: 'New gift',
          statusOpened: 'Opened · awaiting accept',
          statusAccepted: 'Added to library',
          statusDeclined: 'Declined',
        };

  const formatGiftStatus = (status: AnimeGift['status']) => {
    if (status === 'accepted') return copy.statusAccepted;
    if (status === 'declined') return copy.statusDeclined;
    if (status === 'opened') return copy.statusOpened;
    return copy.statusPending;
  };

  return (
    <div
      data-testid="community-hub-view"
      className="mx-auto w-full max-w-[1160px] px-4 sm:px-7 lg:px-8 pt-[72px] sm:pt-[76px] pb-16 space-y-6"
    >
      {/* Header + Primary Actions (clears floating Toolbar capsules) */}
      <header className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h1 className="apple-display text-[28px] sm:text-[32px] font-semibold tracking-[-0.025em] text-[var(--text-primary)]">
                {copy.title}
              </h1>
              <span className="text-[12.5px] font-medium text-[var(--text-tertiary)]">
                @{currentUserHandle}
              </span>
            </div>
            <p className="mt-1 max-w-[660px] text-[14px] leading-[1.55] text-[var(--text-secondary)]">
              {copy.subtitle}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={onRefresh}
              aria-label={isPt ? 'Atualizar comunidade' : 'Refresh community'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
            </button>

            <button
              type="button"
              onClick={() => onOpenGiftComposer(null)}
              data-testid="community-send-gift-button"
              className="replay-primary-pill inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold cursor-pointer"
            >
              <Gift className="h-3.5 w-3.5" strokeWidth={2.1} />
              <span>{copy.sendGiftCta}</span>
            </button>
          </div>
        </div>

        {!isLiveCloud && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 px-4 py-3 text-[12.5px] text-[var(--text-secondary)]">
            <span>{copy.localBanner}</span>
            {onOpenSignIn && (
              <button
                type="button"
                onClick={onOpenSignIn}
                className="inline-flex h-8 shrink-0 items-center rounded-full bg-[var(--accent-solid)] px-3.5 text-[12px] font-medium text-white hover:bg-[var(--accent-solid-hover)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)]"
              >
                {copy.signIn}
              </button>
            )}
          </div>
        )}
      </header>

      {/* Native macOS Segmented Navigation (WAI-ARIA Tabs Pattern) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label={copy.title}
          className="inline-flex rounded-[11px] bg-black/[0.052] dark:bg-white/[0.068] p-[3px]"
        >
          {(
            [
              { id: 'profiles' as const, label: copy.tabProfiles, icon: Users, count: profiles.length },
              { id: 'reviews' as const, label: copy.tabReviews, icon: MessageSquare, count: reviews.length },
              {
                id: 'gifts' as const,
                label: copy.tabGifts,
                icon: Gift,
                count: pendingGiftsCount > 0 ? pendingGiftsCount : receivedGifts.length,
              },
            ] as const
          ).map((tab, index, allTabs) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabButtonRefs.current[index] = el;
                }}
                id={`community-tab-${tab.id}`}
                type="button"
                role="tab"
                tabIndex={active ? 0 : -1}
                aria-selected={active}
                aria-controls={`community-tabpanel-${tab.id}`}
                data-testid={`community-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(event) => {
                  const nextIdx = resolveRovingTabIndex(index, allTabs.length, event.key);
                  if (nextIdx === null) return;
                  event.preventDefault();
                  const nextTab = allTabs[nextIdx];
                  if (nextTab) {
                    setActiveTab(nextTab.id);
                    tabButtonRefs.current[nextIdx]?.focus();
                  }
                }}
                className={cn(
                  'inline-flex h-[32px] items-center gap-1.5 rounded-[8px] px-3.5 text-[12.5px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                  active
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_1px_2.5px_rgba(0,0,0,0.12)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                )}
              >
                <Icon className="h-3.5 w-3.5" strokeWidth={1.9} aria-hidden="true" />
                <span>{tab.label}</span>
                {tab.count > 0 && (
                  <span className="text-[11.5px] tabular-nums text-[var(--text-tertiary)]">
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {activeTab === 'profiles' && (
          <div className="relative w-full sm:w-[290px]">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-tertiary)]"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label={copy.searchPlaceholder}
              placeholder={copy.searchPlaceholder}
              data-testid="community-profile-search"
              className="h-9 w-full rounded-full border border-[var(--border-strong)] bg-[var(--bg-subtle)]/65 pl-8 pr-3.5 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/35"
            />
          </div>
        )}
      </div>

      {/* TAB 1: PUBLIC PROFILES DIRECTORY (MAL-style) */}
      {activeTab === 'profiles' && (
        <div
          id="community-tabpanel-profiles"
          role="tabpanel"
          aria-labelledby="community-tab-profiles"
          className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start"
        >
          <div
            className={cn(
              'grid grid-cols-1 sm:grid-cols-2 gap-3.5',
              selectedMember ? 'lg:col-span-7' : 'lg:col-span-12 sm:grid-cols-2 lg:grid-cols-3'
            )}
          >
            {filteredProfiles.length === 0 ? (
              <div
                data-testid="community-profiles-empty"
                className="col-span-full flex flex-col items-center justify-center gap-3 rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-6 py-10 text-center"
              >
                <p className="text-[13.5px] text-[var(--text-secondary)]">
                  {isPt
                    ? `Nenhum membro encontrado para “${searchQuery.trim()}”.`
                    : isJa
                      ? `「${searchQuery.trim()}」に一致するメンバーは見つかりませんでした。`
                      : `No members found matching “${searchQuery.trim()}”.`}
                </p>
                {searchQuery.trim() && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="inline-flex h-8 items-center rounded-full border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3.5 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    {isPt ? 'Limpar busca' : isJa ? '検索をクリア' : 'Clear search'}
                  </button>
                )}
              </div>
            ) : (
              filteredProfiles.map((member) => {
                const isSelected = selectedMember?.uid === member.uid;
                const isSelf = member.uid === currentUserUid;
                return (
                  <button
                    key={member.uid}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedMemberUid(member.uid)}
                    data-testid={`community-member-card-${member.handle}`}
                    className={cn(
                      'flex flex-col items-start gap-3 rounded-[16px] border p-4 text-left transition-[border-color,background-color] duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                      isSelected
                        ? 'border-[var(--accent)] bg-[var(--bg-active)]/55 ring-1 ring-[var(--accent)]/30'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
                    )}
                  >
                    <div className="flex w-full items-center gap-3 min-w-0">
                      {member.avatarUrl ? (
                        <img
                          src={member.avatarUrl}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="h-11 w-11 shrink-0 rounded-full object-cover border border-[var(--border-hairline)]"
                        />
                      ) : (
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[13px] font-semibold text-[var(--text-primary)]">
                          {getInitials(member.displayName)}
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14.5px] font-semibold text-[var(--text-primary)]">
                          {member.displayName}
                          {isSelf && (
                            <span className="ml-1.5 text-[11.5px] font-medium text-[var(--accent)]">
                              · {isPt ? 'Você' : 'You'}
                            </span>
                          )}
                        </p>
                        <p className="truncate text-[12px] text-[var(--text-tertiary)]">
                          @{member.handle}
                        </p>
                      </div>
                    </div>

                    {member.bio && (
                      <p className="line-clamp-2 text-[12.5px] leading-[1.45] text-[var(--text-secondary)]">
                        {member.bio}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-[var(--text-secondary)] tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <Tv className="h-3.5 w-3.5 text-[var(--text-tertiary)]" aria-hidden="true" />
                        {member.animeCount} animes
                      </span>
                      <span aria-hidden="true" className="text-[var(--text-tertiary)]">
                        ·
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Film className="h-3.5 w-3.5 text-[var(--text-tertiary)]" aria-hidden="true" />
                        {member.episodesWatched} eps
                      </span>
                      <span aria-hidden="true" className="text-[var(--text-tertiary)]">
                        ·
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Gamepad2 className="h-3.5 w-3.5 text-[var(--text-tertiary)]" aria-hidden="true" />
                        {member.gamesCount}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Public Member Detail Panel */}
          {selectedMember && (
            <aside
              aria-label={selectedMember.displayName}
              data-testid="community-member-detail-panel"
              className="lg:col-span-5 rounded-[20px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 space-y-5 sticky top-20"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex h-13 w-13 shrink-0 items-center justify-center rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[15px] font-semibold text-[var(--text-primary)]">
                    {getInitials(selectedMember.displayName)}
                  </span>
                  <div className="min-w-0">
                    <h2 className="truncate text-[18px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                      {selectedMember.displayName}
                    </h2>
                    <p className="text-[12.5px] text-[var(--text-secondary)]">
                      @{selectedMember.handle}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedMemberUid(null)}
                  data-testid="community-member-close-button"
                  className="inline-flex min-h-[28px] shrink-0 items-center justify-center rounded-full px-2.5 text-[12px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  {isPt ? 'Fechar' : isJa ? '閉じる' : 'Close'}
                </button>
              </div>

              {selectedMember.bio && (
                <p className="text-[13.5px] leading-[1.55] text-[var(--text-secondary)]">
                  {selectedMember.bio}
                </p>
              )}

              {/* Clean Stats Row */}
              <div className="grid grid-cols-3 divide-x divide-[var(--border-hairline)] rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 py-3 text-center">
                <div>
                  <p className="text-[18px] font-semibold text-[var(--text-primary)] tabular-nums">
                    {selectedMember.animeCount}
                  </p>
                  <p className="text-[11.5px] text-[var(--text-secondary)]">Animes</p>
                </div>
                <div>
                  <p className="text-[18px] font-semibold text-[var(--text-primary)] tabular-nums">
                    {selectedMember.episodesWatched}
                  </p>
                  <p className="text-[11.5px] text-[var(--text-secondary)]">
                    {isPt ? 'Episódios' : 'Episodes'}
                  </p>
                </div>
                <div>
                  <p className="text-[18px] font-semibold text-[var(--text-primary)] tabular-nums">
                    {selectedMember.gamesCount}
                  </p>
                  <p className="text-[11.5px] text-[var(--text-secondary)]">
                    {isPt ? 'Jogos' : 'Games'}
                  </p>
                </div>
              </div>

              {/* Favorite Animes */}
              {selectedMember.favoriteAnimeTitles.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-[12px] font-semibold text-[var(--text-secondary)]">
                    {isPt ? 'Animes favoritos' : 'Favorite anime'}
                  </h3>
                  <ul className="divide-y divide-[var(--border-hairline)] rounded-[12px] border border-[var(--border-hairline)]">
                    {selectedMember.favoriteAnimeTitles.map((title) => (
                      <li
                        key={title}
                        className="px-3.5 py-2 text-[13px] font-medium text-[var(--text-primary)]"
                      >
                        {title}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {selectedMember.uid !== currentUserUid && (
                <button
                  type="button"
                  onClick={() => onOpenGiftComposer(selectedMember.uid)}
                  data-testid="community-member-gift-cta"
                  className="replay-primary-pill inline-flex h-10 w-full items-center justify-center gap-2 rounded-full px-4 text-[13px] font-semibold cursor-pointer"
                >
                  <Gift className="h-4 w-4" strokeWidth={2} />
                  <span>{copy.giftMember}</span>
                </button>
              )}
            </aside>
          )}
        </div>
      )}

      {/* TAB 2: COMMUNITY REVIEWS FEED */}
      {activeTab === 'reviews' && (
        <div
          id="community-tabpanel-reviews"
          role="tabpanel"
          aria-labelledby="community-tab-reviews"
          className="divide-y divide-[var(--border-hairline)] rounded-[18px] border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
        >
          {reviews.length === 0 ? (
            <div className="p-8 text-center text-[13.5px] text-[var(--text-secondary)]">
              {isPt
                ? 'Nenhuma review publicada ainda. Abra qualquer anime da sua biblioteca para deixar a primeira!'
                : 'No reviews yet. Open any anime in your library to publish the first review!'}
            </div>
          ) : (
            reviews.map((review) => {
              const hidden = review.spoiler && !revealedSpoilers[review.id];
              return (
                <article key={review.id} className="p-5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-x-2 text-[13px]">
                      <span className="font-semibold text-[var(--text-primary)]">
                        {review.animeTitle}
                      </span>
                      <span aria-hidden="true" className="text-[var(--text-tertiary)]">
                        ·
                      </span>
                      <span className="text-[var(--text-secondary)]">
                        {review.authorName} (@{review.authorHandle})
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-[12.5px] tabular-nums">
                      {review.episodeNumber > 0 && (
                        <span className="text-[var(--text-secondary)]">
                          Ep {review.episodeNumber}
                        </span>
                      )}
                      {review.rating > 0 && (
                        <span className="font-semibold text-[var(--accent)]">
                          {review.rating}/10
                        </span>
                      )}
                    </div>
                  </div>
                  {hidden ? (
                    <CommunitySpoilerNotice
                      message={
                        isPt
                          ? 'Spoiler oculto'
                          : isJa
                            ? 'ネタバレを非表示中'
                            : 'Spoiler hidden'
                      }
                      revealLabel={isPt ? 'Revelar' : isJa ? '表示' : 'Reveal'}
                      onReveal={() =>
                        setRevealedSpoilers((prev) => ({
                          ...prev,
                          [review.id]: true,
                        }))
                      }
                    />
                  ) : (
                    <p className="text-[13.5px] leading-[1.55] text-[var(--text-primary)]">
                      {review.body}
                    </p>
                  )}
                </article>
              );
            })
          )}
        </div>
      )}

      {/* TAB 3: SCOPED DRIVE ANIME GIFTS INBOX */}
      {activeTab === 'gifts' && (
        <div
          id="community-tabpanel-gifts"
          role="tabpanel"
          aria-labelledby="community-tab-gifts"
          className="space-y-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 px-4 py-3.5">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent)]/12 text-[var(--accent)]">
                <Sparkles className="h-4 w-4" />
              </span>
              <div>
                <p className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                  {isPt
                    ? 'Presentes pontuais da biblioteca do Drive'
                    : 'Scoped Google Drive Anime Gifts'}
                </p>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  {isPt
                    ? 'Cada presente dá acesso somente à pasta daquele anime específico, com animação de abertura estilo Apple.'
                    : 'Each gift grants access strictly to that single anime folder with an Apple-style reveal ceremony.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onPreviewGiftReveal}
              data-testid="community-preview-gift-ceremony"
              className="inline-flex h-8.5 items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
            >
              <Gift className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>{copy.previewCeremony}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Received Gifts */}
            <section className="space-y-2.5">
              <h2 className="text-[13px] font-semibold text-[var(--text-secondary)]">
                {copy.receivedHeading}
              </h2>
              {receivedGifts.length === 0 ? (
                <p className="rounded-[16px] border border-[var(--border-hairline)] p-5 text-[13px] text-[var(--text-secondary)]">
                  {copy.emptyReceived}
                </p>
              ) : (
                <div className="divide-y divide-[var(--border-hairline)] rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                  {receivedGifts.map((gift) => {
                    const isUnopened =
                      gift.status === 'pending' || gift.status === 'opened';
                    return (
                      <div
                        key={gift.id}
                        data-testid={`community-received-gift-${gift.id}`}
                        className="flex items-center justify-between gap-3 p-4"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[14px] font-semibold text-[var(--text-primary)]">
                            {gift.animeTitle}
                          </p>
                          <p className="mt-0.5 truncate text-[12px] text-[var(--text-secondary)]">
                            {isPt ? 'De' : 'From'} {gift.senderName} (@{gift.senderHandle}) ·{' '}
                            {formatGiftStatus(gift.status)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenGiftReveal(gift)}
                          data-testid={`community-open-gift-${gift.id}`}
                          className={cn(
                            'inline-flex h-8.5 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[12px] font-semibold cursor-pointer transition-colors',
                            isUnopened
                              ? 'replay-primary-pill'
                              : 'border border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                          )}
                        >
                          {gift.status === 'accepted' ? (
                            <Check className="h-3.5 w-3.5 text-[var(--accent)]" />
                          ) : (
                            <Gift className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {isUnopened ? copy.openGiftCta : copy.viewGiftCta}
                          </span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Sent Gifts */}
            <section className="space-y-2.5">
              <h2 className="text-[13px] font-semibold text-[var(--text-secondary)]">
                {copy.sentHeading}
              </h2>
              {sentGifts.length === 0 ? (
                <p className="rounded-[16px] border border-[var(--border-hairline)] p-5 text-[13px] text-[var(--text-secondary)]">
                  {copy.emptySent}
                </p>
              ) : (
                <div className="divide-y divide-[var(--border-hairline)] rounded-[16px] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                  {sentGifts.map((gift) => (
                    <div
                      key={gift.id}
                      className="flex items-center justify-between gap-3 p-4"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-[14px] font-semibold text-[var(--text-primary)]">
                          {gift.animeTitle}
                        </p>
                        <p className="mt-0.5 truncate text-[12px] text-[var(--text-secondary)]">
                          {isPt ? 'Para' : 'To'} @{gift.recipientHandle} ·{' '}
                          <Cloud className="inline h-3 w-3 mr-0.5" />
                          {gift.driveFolderName}
                        </p>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1 text-[12px] font-medium text-[var(--text-secondary)]">
                        <Send className="h-3 w-3 text-[var(--text-tertiary)]" />
                        {formatGiftStatus(gift.status)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import {
  buildLinkedDriveSourceFromGift,
  buildOwnCommunityProfileSnapshot,
  buildPreviewCommunityProfiles,
  buildPreviewCommunityReviews,
  buildPreviewReceivedGift,
  canTransitionGiftStatus,
  findMatchingAnimeForGift,
  generateCommunityDocId,
  loadCommunityPreference,
  loadLocalCommunityGifts,
  loadLocalCommunityReviews,
  mergeCommunityProfiles,
  parseCommunityDeepLink,
  sanitizeCommunityHandle,
  saveCommunityPreference,
  saveLocalCommunityGifts,
  saveLocalCommunityReviews,
  type AnimeGift,
  type AnimeReview,
  type CommunityDeepLink,
  type CommunityPreference,
  type CommunityProfile,
} from '@/src/lib/community';
import {
  getItemMediaType,
  type GameFormInput,
  type GameItem,
} from '@/src/lib/games-logic';
import {
  loadLinkedDriveSource,
  saveLinkedDriveSource,
  type LinkedDriveSource,
} from '@/src/lib/google-drive';
import type { UserProfile } from '@/src/lib/profiles';
import type { GiftableAnimeOption } from '@/src/components/SendAnimeGiftDialog';

interface DriveMatchSummary {
  animeDriveKey: string;
  folderId: string;
  folderName: string;
}

interface CommunityAuthUser {
  uid: string;
  emailVerified?: boolean;
  displayName?: string | null;
  photoURL?: string | null;
}

export interface GiftDialogState {
  open: boolean;
  recipientUid: string | null;
  animeKey: string | null;
}

export interface UseCommunityWorkspaceParams {
  activeProfile: Pick<
    UserProfile,
    'id' | 'name' | 'malUsername' | 'avatarUrl' | 'avatarPreset'
  >;
  user: CommunityAuthUser | null;
  games: GameItem[];
  driveMatchesByItemId: ReadonlyMap<number, DriveMatchSummary>;
  isPt: boolean;
  communityOpen: boolean;
  setCommunityOpen: Dispatch<SetStateAction<boolean>>;
  onPrepareCommunityNavigation: () => void;
  onFocusGiftedAnime: (itemId: number) => void;
  onDriveLinkChanged: () => void;
  addGame: (input: GameFormInput) => Promise<unknown>;
  showToast: (message: string) => void;
}

/**
 * Encapsulates opt-in Community profiles, MAL-style anime reviews, and scoped
 * Google Drive anime gifting. Keeps `community-firestore.ts` strictly lazy-loaded
 * so cold boot incurs zero Community network or bundle cost while disabled.
 */
export function useCommunityWorkspace({
  activeProfile,
  user,
  games,
  driveMatchesByItemId,
  isPt,
  setCommunityOpen,
  onPrepareCommunityNavigation,
  onFocusGiftedAnime,
  onDriveLinkChanged,
  addGame,
  showToast,
}: UseCommunityWorkspaceParams) {
  const [communityPref, setCommunityPref] = useState<CommunityPreference>(() =>
    loadCommunityPreference(undefined, activeProfile.id)
  );
  const [communityLoading, setCommunityLoading] = useState(false);
  const [communityProfiles, setCommunityProfiles] = useState<CommunityProfile[]>([]);
  const [communityReviews, setCommunityReviews] = useState<AnimeReview[]>([]);
  const [receivedGifts, setReceivedGifts] = useState<AnimeGift[]>([]);
  const [sentGifts, setSentGifts] = useState<AnimeGift[]>([]);
  const [giftDialogState, setGiftDialogState] = useState<GiftDialogState>({
    open: false,
    recipientUid: null,
    animeKey: null,
  });
  const [activeGiftReveal, setActiveGiftReveal] = useState<AnimeGift | null>(null);

  const giftPreviewInitializedRef = useRef(false);
  const communityDeepLinkRef = useRef<CommunityDeepLink | null>(
    typeof window === 'undefined' ? null : parseCommunityDeepLink(window.location.search)
  );
  const communityDeepLinkAppliedRef = useRef(false);

  // Reload per-profile opt-in preference when switching local profiles
  useEffect(() => {
    setCommunityPref(loadCommunityPreference(undefined, activeProfile.id));
    setCommunityOpen(false);
  }, [activeProfile.id, setCommunityOpen]);

  const isCommunityLive = Boolean(communityPref.enabled && user?.emailVerified);
  const currentCommunityUid = user?.uid ?? `local_${activeProfile.id}`;
  const currentCommunityHandle = useMemo(
    () =>
      sanitizeCommunityHandle(
        communityPref.handle || activeProfile.malUsername || activeProfile.name,
        activeProfile.name || 'collector'
      ),
    [communityPref.handle, activeProfile.malUsername, activeProfile.name]
  );
  const currentCommunityDisplayName =
    activeProfile.name?.trim() || user?.displayName?.trim() || 'REPLAY Member';

  const ownCommunityProfileSnapshot = useMemo(
    () =>
      buildOwnCommunityProfileSnapshot({
        uid: currentCommunityUid,
        handle: currentCommunityHandle,
        displayName: currentCommunityDisplayName,
        bio: communityPref.bio || '',
        avatarUrl: activeProfile.avatarUrl || user?.photoURL || '',
        accentPreset: activeProfile.avatarPreset || 'graphite',
        isPublic: communityPref.enabled,
        items: games,
      }),
    [
      games,
      currentCommunityUid,
      currentCommunityHandle,
      currentCommunityDisplayName,
      communityPref.bio,
      communityPref.enabled,
      activeProfile.avatarUrl,
      activeProfile.avatarPreset,
      user?.photoURL,
    ]
  );

  const buildFeaturedPreviewGift = useCallback(() => {
    const firstAnime =
      games.find((g) => getItemMediaType(g) === 'anime' && g.coverUrl) ??
      games.find((g) => getItemMediaType(g) === 'anime') ??
      null;
    return buildPreviewReceivedGift(
      currentCommunityUid,
      currentCommunityHandle,
      firstAnime
    );
  }, [games, currentCommunityUid, currentCommunityHandle]);

  const refreshCommunityData = useCallback(async () => {
    if (!communityPref.enabled) return;
    setCommunityLoading(true);
    try {
      const localReviews = loadLocalCommunityReviews(undefined, activeProfile.id);
      const localGifts = loadLocalCommunityGifts(undefined, activeProfile.id);
      const demoProfiles = buildPreviewCommunityProfiles();
      const demoReviews = buildPreviewCommunityReviews();
      const demoReceivedGift = buildFeaturedPreviewGift();

      if (user?.emailVerified) {
        const firestoreMod = await import('@/src/lib/community-firestore');
        await firestoreMod
          .syncOwnCommunityProfile(ownCommunityProfileSnapshot)
          .catch(() => false);
        const [liveProfiles, liveReviews, liveGifts] = await Promise.all([
          firestoreMod.listPublicCommunityProfiles(40).catch(() => []),
          firestoreMod.listCommunityReviews({ limit: 40 }).catch(() => []),
          firestoreMod.listUserAnimeGifts().catch(() => ({ received: [], sent: [] })),
        ]);

        setCommunityProfiles(
          mergeCommunityProfiles(ownCommunityProfileSnapshot, liveProfiles, demoProfiles)
        );
        setCommunityReviews(
          liveReviews.length > 0 ? liveReviews : [...localReviews, ...demoReviews]
        );
        setReceivedGifts(
          liveGifts.received.length > 0 ? liveGifts.received : [demoReceivedGift]
        );
        setSentGifts(liveGifts.sent);
      } else {
        const localSelfProfile: CommunityProfile = {
          ...ownCommunityProfileSnapshot,
          isPublic: true,
          updatedAt: new Date().toISOString(),
        };
        setCommunityProfiles([localSelfProfile, ...demoProfiles]);
        setCommunityReviews([...localReviews, ...demoReviews]);
        const localSent = localGifts.filter((g) => g.senderUid === currentCommunityUid);
        const localReceived = localGifts.filter(
          (g) => g.recipientUid === currentCommunityUid
        );
        setReceivedGifts(
          localReceived.length > 0 ? localReceived : [demoReceivedGift]
        );
        setSentGifts(localSent);
      }
    } finally {
      setCommunityLoading(false);
    }
  }, [
    communityPref.enabled,
    activeProfile.id,
    user?.emailVerified,
    ownCommunityProfileSnapshot,
    currentCommunityUid,
    buildFeaturedPreviewGift,
  ]);

  useEffect(() => {
    if (!communityPref.enabled) return;
    void refreshCommunityData();
  }, [communityPref.enabled, user?.uid, user?.emailVerified, refreshCommunityData]);

  // Support `?giftPreview=1` to immediately showcase the Apple-style Gift Reveal Ceremony
  useEffect(() => {
    if (giftPreviewInitializedRef.current || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('giftPreview') === '1') {
      giftPreviewInitializedRef.current = true;
      setActiveGiftReveal(buildFeaturedPreviewGift());
    }
  }, [buildFeaturedPreviewGift]);

  // Opt-in `?community=@handle|reviews|gifts` deep-link (strictly inert while Community is OFF)
  useEffect(() => {
    const link = communityDeepLinkRef.current;
    if (!link || communityDeepLinkAppliedRef.current || !communityPref.enabled) return;
    communityDeepLinkAppliedRef.current = true;
    onPrepareCommunityNavigation();
    setCommunityOpen(true);
  }, [communityPref.enabled, onPrepareCommunityNavigation, setCommunityOpen]);

  const handleUpdateCommunityPref = useCallback(
    (patch: Partial<CommunityPreference>) => {
      const prevEnabled = communityPref.enabled;
      const next = saveCommunityPreference(patch, undefined, activeProfile.id);
      setCommunityPref(next);
      if (!next.enabled) {
        setCommunityOpen(false);
        if (prevEnabled && user?.emailVerified) {
          void import('@/src/lib/community-firestore').then((mod) =>
            mod
              .syncOwnCommunityProfile({
                ...ownCommunityProfileSnapshot,
                isPublic: false,
              })
              .catch(() => false)
          );
        }
      }
    },
    [
      communityPref.enabled,
      activeProfile.id,
      user?.emailVerified,
      ownCommunityProfileSnapshot,
      setCommunityOpen,
    ]
  );

  const handleOpenCommunity = useCallback(() => {
    if (!communityPref.enabled) return;
    onPrepareCommunityNavigation();
    setCommunityOpen(true);
  }, [communityPref.enabled, onPrepareCommunityNavigation, setCommunityOpen]);

  const handlePreviewGiftReveal = useCallback(() => {
    setActiveGiftReveal(buildFeaturedPreviewGift());
  }, [buildFeaturedPreviewGift]);

  const giftableAnimes = useMemo<GiftableAnimeOption[]>(() => {
    if (!giftDialogState.open) return [];
    const options: GiftableAnimeOption[] = [];
    for (const item of games) {
      if (getItemMediaType(item) !== 'anime') continue;
      const match = driveMatchesByItemId.get(item.id);
      if (!match) continue;
      const explicitSource = loadLinkedDriveSource(match.animeDriveKey);
      const source: LinkedDriveSource = explicitSource ?? {
        id: match.folderId,
        name: match.folderName,
        kind: 'folder',
        mimeType: 'application/vnd.google-apps.folder',
        linkedAt: new Date().toISOString(),
      };
      options.push({
        game: item,
        animeKey: match.animeDriveKey,
        source,
      });
    }
    return options;
  }, [giftDialogState.open, games, driveMatchesByItemId]);

  const pendingReceivedGiftsCount = useMemo(
    () =>
      communityPref.enabled
        ? receivedGifts.filter(
            (g) => g.status === 'pending' || g.status === 'opened'
          ).length
        : 0,
    [communityPref.enabled, receivedGifts]
  );

  const handlePublishCommunityReview = useCallback(
    async (draft: {
      animeKey: string;
      animeTitle: string;
      animeCoverUrl: string;
      rating: number;
      body: string;
      spoiler: boolean;
      episodeNumber: number;
    }): Promise<boolean> => {
      if (user?.emailVerified) {
        try {
          const mod = await import('@/src/lib/community-firestore');
          const created = await mod.createCommunityAnimeReview({
            ...draft,
            authorHandle: currentCommunityHandle,
            authorName: currentCommunityDisplayName,
            authorAvatarUrl: activeProfile.avatarUrl || user.photoURL || '',
          });
          if (created) {
            setCommunityReviews((prev) => [created, ...prev]);
            showToast(
              isPt ? 'Review publicada na Comunidade.' : 'Review published to Community.'
            );
            return true;
          }
        } catch {
          showToast(
            isPt
              ? 'Não foi possível publicar agora. Tente novamente.'
              : 'Could not publish right now. Please try again.'
          );
          return false;
        }
      }

      const nowIso = new Date().toISOString();
      const localCreated: AnimeReview = {
        id: generateCommunityDocId('rev'),
        animeKey: draft.animeKey,
        animeTitle: draft.animeTitle,
        animeCoverUrl: draft.animeCoverUrl,
        authorUid: currentCommunityUid,
        authorHandle: currentCommunityHandle,
        authorName: currentCommunityDisplayName,
        authorAvatarUrl: activeProfile.avatarUrl || '',
        rating: draft.rating,
        body: draft.body,
        spoiler: draft.spoiler,
        episodeNumber: draft.episodeNumber,
        isPublic: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      const prevLocal = loadLocalCommunityReviews(undefined, activeProfile.id);
      saveLocalCommunityReviews([localCreated, ...prevLocal], undefined, activeProfile.id);
      setCommunityReviews((prev) => [localCreated, ...prev]);
      showToast(
        isPt
          ? 'Review salva localmente (entre com Google para sincronizar).'
          : 'Review saved locally (sign in with Google to sync).'
      );
      return true;
    },
    [
      user?.emailVerified,
      user?.photoURL,
      currentCommunityUid,
      currentCommunityHandle,
      currentCommunityDisplayName,
      activeProfile.avatarUrl,
      activeProfile.id,
      isPt,
      showToast,
    ]
  );

  const handleDeleteCommunityReview = useCallback(
    async (reviewId: string) => {
      if (user?.emailVerified) {
        const mod = await import('@/src/lib/community-firestore');
        await mod.deleteCommunityAnimeReview(reviewId).catch(() => false);
      }
      const nextLocal = loadLocalCommunityReviews(undefined, activeProfile.id).filter(
        (r) => r.id !== reviewId
      );
      saveLocalCommunityReviews(nextLocal, undefined, activeProfile.id);
      setCommunityReviews((prev) => prev.filter((r) => r.id !== reviewId));
      showToast(isPt ? 'Review removida.' : 'Review deleted.');
    },
    [user?.emailVerified, activeProfile.id, isPt, showToast]
  );

  const handleOpenGiftComposer = useCallback((recipientUid?: string | null) => {
    setGiftDialogState({
      open: true,
      recipientUid: recipientUid ?? null,
      animeKey: null,
    });
  }, []);

  const handleCloseGiftComposer = useCallback(() => {
    setGiftDialogState({ open: false, recipientUid: null, animeKey: null });
  }, []);

  const handleOpenGiftFromDetail = useCallback(
    (animeKey: string, _game: GameItem, source: LinkedDriveSource | null) => {
      if (!source) {
        showToast(
          isPt
            ? 'Vincule a pasta do Google Drive deste anime antes de presentear.'
            : 'Link this anime’s Google Drive folder before gifting it.'
        );
        return;
      }
      setGiftDialogState({
        open: true,
        recipientUid: null,
        animeKey,
      });
    },
    [isPt, showToast]
  );

  const handleSubmitAnimeGift = useCallback(
    async (payload: {
      animeKey: string;
      animeTitle: string;
      animeCoverUrl: string;
      malId: number;
      driveFolderId: string;
      driveFolderName: string;
      driveKind: 'folder' | 'video';
      driveMimeType: string;
      episodeCount: number;
      personalNote: string;
      recipientUid: string;
      recipientHandle: string;
    }): Promise<boolean> => {
      const targetProfile = communityProfiles.find(
        (p) => p.uid === payload.recipientUid
      );
      if (user?.emailVerified && !targetProfile?.isDemo) {
        try {
          const mod = await import('@/src/lib/community-firestore');
          const created = await mod.sendCommunityAnimeGift({
            ...payload,
            senderHandle: currentCommunityHandle,
            senderName: currentCommunityDisplayName,
          });
          if (created) {
            setSentGifts((prev) => [created, ...prev]);
            showToast(
              isPt
                ? `Presente de ${payload.animeTitle} enviado para @${payload.recipientHandle}.`
                : `Sent ${payload.animeTitle} gift to @${payload.recipientHandle}.`
            );
            return true;
          }
        } catch {
          showToast(
            isPt
              ? 'Não foi possível enviar o presente. Verifique se o destinatário está ativo na Comunidade.'
              : 'Could not send gift. Verify the recipient is active in Community.'
          );
          return false;
        }
      }

      const nowIso = new Date().toISOString();
      const localGift: AnimeGift = {
        id: generateCommunityDocId('gift'),
        ...payload,
        senderUid: currentCommunityUid,
        senderHandle: currentCommunityHandle,
        senderName: currentCommunityDisplayName,
        status: 'pending',
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      const prevLocal = loadLocalCommunityGifts(undefined, activeProfile.id);
      saveLocalCommunityGifts([localGift, ...prevLocal], undefined, activeProfile.id);
      setSentGifts((prev) => [localGift, ...prev]);
      showToast(
        isPt
          ? `Presente de ${payload.animeTitle} preparado para @${payload.recipientHandle}.`
          : `Prepared ${payload.animeTitle} gift for @${payload.recipientHandle}.`
      );
      return true;
    },
    [
      communityProfiles,
      user?.emailVerified,
      currentCommunityUid,
      currentCommunityHandle,
      currentCommunityDisplayName,
      activeProfile.id,
      isPt,
      showToast,
    ]
  );

  const handleMarkGiftOpened = useCallback(
    async (gift: AnimeGift) => {
      if (!canTransitionGiftStatus(gift.status, 'opened')) return;
      if (user?.emailVerified && !gift.isDemo) {
        const mod = await import('@/src/lib/community-firestore');
        await mod.updateCommunityGiftStatus(gift.id, 'opened').catch(() => false);
      }
      setReceivedGifts((prev) =>
        prev.map((item) =>
          item.id === gift.id ? { ...item, status: 'opened' } : item
        )
      );
      setActiveGiftReveal((prev) =>
        prev && prev.id === gift.id ? { ...prev, status: 'opened' } : prev
      );
    },
    [user?.emailVerified]
  );

  const handleAcceptAnimeGift = useCallback(
    async (gift: AnimeGift) => {
      const scopedSource = buildLinkedDriveSourceFromGift(gift);
      saveLinkedDriveSource(gift.animeKey, scopedSource);
      onDriveLinkChanged();

      const existingAnime = findMatchingAnimeForGift(games, gift);
      if (!existingAnime) {
        await addGame({
          mediaType: 'anime',
          title: gift.animeTitle,
          developer: `@${gift.senderHandle} (Drive)`,
          platform: 'Google Drive',
          genre: 'Anime',
          releaseYear: new Date().getFullYear(),
          status: 'wishlist',
          rating: null,
          hoursPlayed: 0,
          isFavorite: false,
          coverUrl: gift.animeCoverUrl || 'sleeve:slate',
          accentTone: 'slate',
          summary: gift.personalNote || '',
          notes: gift.personalNote
            ? `${isPt ? 'Presente de' : 'Gift from'} @${gift.senderHandle}: ${gift.personalNote}`
            : '',
          episodesWatched: 0,
          totalEpisodes: gift.episodeCount > 0 ? gift.episodeCount : null,
          externalId: gift.malId > 0 ? `mal:${gift.malId}` : undefined,
        });
      }

      if (
        user?.emailVerified &&
        !gift.isDemo &&
        canTransitionGiftStatus(gift.status, 'accepted')
      ) {
        const mod = await import('@/src/lib/community-firestore');
        await mod.updateCommunityGiftStatus(gift.id, 'accepted').catch(() => false);
      }

      setReceivedGifts((prev) =>
        prev.map((item) =>
          item.id === gift.id ? { ...item, status: 'accepted' } : item
        )
      );
      setActiveGiftReveal((prev) =>
        prev && prev.id === gift.id ? { ...prev, status: 'accepted' } : prev
      );
      showToast(
        isPt
          ? `${gift.animeTitle} adicionado com acesso exclusivo à pasta presenteada.`
          : `Added ${gift.animeTitle} with scoped access to the gifted Drive folder.`
      );
    },
    [games, addGame, onDriveLinkChanged, user?.emailVerified, isPt, showToast]
  );

  const handleDeclineAnimeGift = useCallback(
    async (gift: AnimeGift) => {
      if (
        user?.emailVerified &&
        !gift.isDemo &&
        canTransitionGiftStatus(gift.status, 'declined')
      ) {
        const mod = await import('@/src/lib/community-firestore');
        await mod.updateCommunityGiftStatus(gift.id, 'declined').catch(() => false);
      }
      setReceivedGifts((prev) =>
        prev.map((item) =>
          item.id === gift.id ? { ...item, status: 'declined' } : item
        )
      );
      setActiveGiftReveal(null);
    },
    [user?.emailVerified]
  );

  const handleWatchGiftedAnime = useCallback(
    (gift: AnimeGift) => {
      const target = findMatchingAnimeForGift(games, gift);
      setActiveGiftReveal(null);
      if (target) {
        onFocusGiftedAnime(target.id);
      }
    },
    [games, onFocusGiftedAnime]
  );

  return {
    communityPref,
    communityLoading,
    communityProfiles,
    communityReviews,
    receivedGifts,
    sentGifts,
    giftDialogState,
    activeGiftReveal,
    setActiveGiftReveal,
    communityDeepLink: communityDeepLinkRef.current,
    isCommunityLive,
    currentCommunityUid,
    currentCommunityHandle,
    giftableAnimes,
    pendingReceivedGiftsCount,
    refreshCommunityData,
    handleUpdateCommunityPref,
    handleOpenCommunity,
    handlePreviewGiftReveal,
    handlePublishCommunityReview,
    handleDeleteCommunityReview,
    handleOpenGiftComposer,
    handleCloseGiftComposer,
    handleOpenGiftFromDetail,
    handleSubmitAnimeGift,
    handleMarkGiftOpened,
    handleAcceptAnimeGift,
    handleDeclineAnimeGift,
    handleWatchGiftedAnime,
  };
}

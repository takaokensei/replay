import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Image as ImageIcon,
  Link2,
  Loader2,
  Search,
  Upload,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/src/components/ui/dialog';
import { ProfileAvatarBadge } from '@/src/components/ProfileSwitcherModal';
import { useI18n } from '@/src/hooks/useI18n';
import { buildApiUrl } from '@/src/lib/api';
import {
  extractMalIdFromExternalId,
  fetchAnimeDetailsCached,
  getCachedAnimeDetails,
} from '@/src/lib/anime-details-cache';
import {
  getItemMediaType,
  type AnimeCatalogSearchResult,
  type AnimeCharacterItem,
  type GameItem,
} from '@/src/lib/games-logic';
import type { FavoriteCharacterItem } from '@/src/lib/mal-favorites';
import {
  getWallpaperPresetCss,
  isSafeMediaDataOrHttpUrl,
  PROFILE_AVATAR_PRESETS,
  PROFILE_WALLPAPER_PRESETS,
  type UserProfile,
} from '@/src/lib/profiles';
import {
  getCachedAnimeWallpapers,
  rankAndFilterWallpapers,
  saveCachedAnimeWallpapers,
  type MediaWallpaperItem,
} from '@/src/lib/wallpapers';
import { cn } from '@/src/lib/utils';

export type VisualStudioTab = 'wallpaper' | 'avatar';

interface SelectedAnimeSource {
  malId: string;
  title: string;
  coverUrl?: string | null;
}

interface ProfileVisualStudioDialogProps {
  open: boolean;
  initialTab?: VisualStudioTab;
  onOpenChange: (open: boolean) => void;
  activeProfile: UserProfile;
  allItems: GameItem[];
  favoriteCharacters: FavoriteCharacterItem[];
  googlePhotoUrl?: string | null;
  onUpdateProfile: (
    profileId: string,
    patch: Partial<
      Pick<
        UserProfile,
        'avatarUrl' | 'avatarPreset' | 'wallpaperUrl' | 'wallpaperPreset'
      >
    >
  ) => void;
}

function readImageAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('invalid_type'));
      return;
    }
    if (file.size > 1_800_000) {
      reject(new Error('too_large'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('read_failed'));
      }
    };
    reader.onerror = () => reject(new Error('read_failed'));
    reader.readAsDataURL(file);
  });
}

export function ProfileVisualStudioDialog({
  open,
  initialTab = 'wallpaper',
  onOpenChange,
  activeProfile,
  allItems,
  favoriteCharacters,
  googlePhotoUrl,
  onUpdateProfile,
}: ProfileVisualStudioDialogProps) {
  const { locale } = useI18n();
  const isPt = locale === 'pt-BR';

  const [activeTab, setActiveTab] = useState<VisualStudioTab>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [remoteSearchResults, setRemoteSearchResults] = useState<
    AnimeCatalogSearchResult[]
  >([]);
  const [searchingRemote, setSearchingRemote] = useState(false);

  const [selectedAnime, setSelectedAnime] =
    useState<SelectedAnimeSource | null>(null);

  const [animeWallpapers, setAnimeWallpapers] = useState<MediaWallpaperItem[]>(
    []
  );
  const [loadingWallpapers, setLoadingWallpapers] = useState(false);
  const [brokenWallpaperUrls, setBrokenWallpaperUrls] = useState<
    Record<string, boolean>
  >({});

  const [animeCharacters, setAnimeCharacters] = useState<AnimeCharacterItem[]>(
    []
  );
  const [loadingCharacters, setLoadingCharacters] = useState(false);

  const [customUrlOpen, setCustomUrlOpen] = useState(false);
  const [customUrlDraft, setCustomUrlDraft] = useState('');
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackSaved, setFeedbackSaved] = useState<string | null>(null);

  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const savedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open) return;
    setActiveTab(initialTab);
    setFeedbackError(null);
    setFeedbackSaved(null);
    setCustomUrlOpen(false);
    setCustomUrlDraft('');
  }, [open, initialTab]);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current !== null) {
        window.clearTimeout(savedTimerRef.current);
      }
    };
  }, []);

  const flashSaved = (message: string) => {
    setFeedbackError(null);
    setFeedbackSaved(message);
    if (savedTimerRef.current !== null) {
      window.clearTimeout(savedTimerRef.current);
    }
    savedTimerRef.current = window.setTimeout(() => {
      setFeedbackSaved(null);
      savedTimerRef.current = null;
    }, 2200);
  };

  // Library anime that have a MAL ID (favorites first, then highest rated/recent)
  const libraryAnimeQuickPicks = useMemo<SelectedAnimeSource[]>(() => {
    const seen = new Set<string>();
    const items = allItems
      .filter((item) => getItemMediaType(item) === 'anime')
      .sort(
        (a, b) =>
          Number(b.isFavorite) - Number(a.isFavorite) ||
          (b.rating ?? 0) - (a.rating ?? 0) ||
          b.updatedAt.localeCompare(a.updatedAt)
      );

    const picks: SelectedAnimeSource[] = [];
    for (const item of items) {
      const malId = extractMalIdFromExternalId(item.externalId);
      if (!malId || seen.has(malId)) continue;
      seen.add(malId);
      picks.push({
        malId,
        title: item.title,
        coverUrl: item.coverUrl,
      });
      if (picks.length >= 12) break;
    }
    return picks;
  }, [allItems]);

  // Local instant matches while user types an anime title
  const localMatches = useMemo<SelectedAnimeSource[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length < 2) return [];
    const seen = new Set<string>();
    const matches: SelectedAnimeSource[] = [];
    for (const item of allItems) {
      if (getItemMediaType(item) !== 'anime') continue;
      if (!item.title.toLowerCase().includes(q)) continue;
      const malId = extractMalIdFromExternalId(item.externalId);
      if (!malId || seen.has(malId)) continue;
      seen.add(malId);
      matches.push({
        malId,
        title: item.title,
        coverUrl: item.coverUrl,
      });
      if (matches.length >= 6) break;
    }
    return matches;
  }, [allItems, searchQuery]);

  // Live debounced search against /api/anime/search
  useEffect(() => {
    const q = searchQuery.trim();
    if (!open || q.length < 2) {
      setRemoteSearchResults([]);
      setSearchingRemote(false);
      return;
    }

    let cancelled = false;
    setSearchingRemote(true);
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const res = await fetch(
            buildApiUrl(`/api/anime/search?q=${encodeURIComponent(q)}`)
          );
          if (!res.ok) {
            if (!cancelled) setRemoteSearchResults([]);
            return;
          }
          const data = (await res.json()) as {
            results?: AnimeCatalogSearchResult[];
          };
          if (!cancelled && Array.isArray(data.results)) {
            setRemoteSearchResults(data.results);
          }
        } catch {
          if (!cancelled) setRemoteSearchResults([]);
        } finally {
          if (!cancelled) setSearchingRemote(false);
        }
      })();
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, searchQuery]);

  // Combined de-duplicated search suggestions
  const mergedSearchSuggestions = useMemo<SelectedAnimeSource[]>(() => {
    const map = new Map<string, SelectedAnimeSource>();
    for (const item of localMatches) {
      map.set(item.malId, item);
    }
    for (const remote of remoteSearchResults) {
      const id = String(remote.malId);
      if (!map.has(id)) {
        map.set(id, {
          malId: id,
          title: remote.title,
          coverUrl: remote.coverUrl || remote.thumbnailUrl,
        });
      }
    }
    return Array.from(map.values()).slice(0, 8);
  }, [localMatches, remoteSearchResults]);

  // Fetch HD wallpapers whenever an anime is selected and Wallpaper tab is active
  useEffect(() => {
    if (!open || !selectedAnime || activeTab !== 'wallpaper') return;
    const malId = selectedAnime.malId;
    const cached = getCachedAnimeWallpapers(malId);
    if (cached && cached.length > 0) {
      setAnimeWallpapers(
        rankAndFilterWallpapers(cached, { desktopOnly: true, minScore: 45 })
      );
      setLoadingWallpapers(false);
      return;
    }

    let cancelled = false;
    setAnimeWallpapers([]);
    setLoadingWallpapers(true);
    void (async () => {
      try {
        const res = await fetch(buildApiUrl(`/api/anime/wallpapers/${malId}`));
        if (!res.ok) return;
        const data = (await res.json()) as {
          wallpapers?: MediaWallpaperItem[];
        };
        if (!cancelled && Array.isArray(data.wallpapers)) {
          const decorated = data.wallpapers.map((item) => ({
            ...item,
            mediaTitle: selectedAnime.title,
          }));
          saveCachedAnimeWallpapers(malId, decorated);
          setAnimeWallpapers(
            rankAndFilterWallpapers(decorated, {
              desktopOnly: true,
              minScore: 45,
            })
          );
        }
      } catch {
        // Silent graceful degradation
      } finally {
        if (!cancelled) setLoadingWallpapers(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, selectedAnime, activeTab]);

  // Fetch official characters whenever an anime is selected and Avatar tab is active
  useEffect(() => {
    if (!open || !selectedAnime || activeTab !== 'avatar') return;
    const malId = selectedAnime.malId;
    const cached = getCachedAnimeDetails(malId);
    const cachedChars = cached?.characters ?? [];
    if (cachedChars.length > 0) {
      setAnimeCharacters(
        cachedChars.filter((c) => Boolean(c.largeImageUrl || c.imageUrl))
      );
      setLoadingCharacters(false);
      return;
    }

    let cancelled = false;
    setAnimeCharacters([]);
    setLoadingCharacters(true);
    void fetchAnimeDetailsCached(malId)
      .then((details) => {
        if (cancelled) return;
        const chars = (details?.characters ?? []).filter((c) =>
          Boolean(c.largeImageUrl || c.imageUrl)
        );
        setAnimeCharacters(chars);
      })
      .finally(() => {
        if (!cancelled) setLoadingCharacters(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, selectedAnime, activeTab]);

  const visibleWallpapers = useMemo(
    () => animeWallpapers.filter((item) => !brokenWallpaperUrls[item.url]),
    [animeWallpapers, brokenWallpaperUrls]
  );

  const handleApplyWallpaperUrl = (url: string) => {
    onUpdateProfile(activeProfile.id, { wallpaperUrl: url });
    flashSaved(isPt ? 'Papel de parede atualizado' : 'Wallpaper updated');
  };

  const handleApplyWallpaperPreset = (presetId: string) => {
    onUpdateProfile(activeProfile.id, {
      wallpaperUrl: null,
      wallpaperPreset: presetId,
    });
    flashSaved(isPt ? 'Papel de parede aplicado' : 'Wallpaper applied');
  };

  const handleApplyAvatarUrl = (url: string) => {
    onUpdateProfile(activeProfile.id, { avatarUrl: url });
    flashSaved(isPt ? 'Foto de perfil atualizada' : 'Profile photo updated');
  };

  const handleApplyAvatarPreset = (presetId: string) => {
    onUpdateProfile(activeProfile.id, {
      avatarUrl: null,
      avatarPreset: presetId,
    });
    flashSaved(isPt ? 'Monograma aplicado' : 'Monogram applied');
  };

  const handleApplyCustomUrl = () => {
    const trimmed = customUrlDraft.trim();
    if (!isSafeMediaDataOrHttpUrl(trimmed)) {
      setFeedbackError(
        isPt
          ? 'Informe uma URL https:// válida de imagem.'
          : 'Enter a valid https:// image URL.'
      );
      return;
    }
    if (activeTab === 'wallpaper') {
      handleApplyWallpaperUrl(trimmed);
    } else {
      handleApplyAvatarUrl(trimmed);
    }
    setCustomUrlDraft('');
    setCustomUrlOpen(false);
  };

  const handleUploadFile = async (file: File | undefined) => {
    if (!file) return;
    setFeedbackError(null);
    try {
      const dataUrl = await readImageAsDataUrl(file);
      if (activeTab === 'wallpaper') {
        handleApplyWallpaperUrl(dataUrl);
      } else {
        handleApplyAvatarUrl(dataUrl);
      }
    } catch (err) {
      const code = err instanceof Error ? err.message : 'read_failed';
      setFeedbackError(
        code === 'too_large'
          ? isPt
            ? 'Use uma imagem de até 1,8 MB.'
            : 'Please use an image up to 1.8 MB.'
          : isPt
            ? 'Não foi possível ler este arquivo de imagem.'
            : 'Could not read this image file.'
      );
    } finally {
      if (uploadInputRef.current) uploadInputRef.current.value = '';
    }
  };

  const previewWallpaperStyle = activeProfile.wallpaperUrl
    ? { backgroundImage: `url("${activeProfile.wallpaperUrl}")` }
    : { backgroundImage: getWallpaperPresetCss(activeProfile.wallpaperPreset) };

  const hasSearchQuery = searchQuery.trim().length >= 2;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="profile-visual-studio-dialog"
        className="w-[calc(100vw-1.5rem)] sm:max-w-[740px] max-h-[88dvh] overflow-hidden p-0 flex flex-col gap-0 [&>button[type=button]]:text-white/80 [&>button[type=button]]:hover:text-white [&>button[type=button]]:hover:bg-white/15"
      >
        <input
          ref={uploadInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/avif"
          className="hidden"
          onChange={(e) => void handleUploadFile(e.target.files?.[0])}
        />

        {/* Compact Live Profile Banner + Avatar Preview */}
        <div className="relative shrink-0 overflow-hidden border-b border-[var(--border-hairline)]">
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-cover bg-center transition-[background-image] duration-300"
            style={previewWallpaperStyle}
          />
          <div
            aria-hidden="true"
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(180deg, rgba(11,12,16,0.42) 0%, rgba(11,12,16,0.72) 100%)',
            }}
          />

          <div className="relative px-5 pt-5 pb-4 sm:px-6 space-y-4">
            <div className="flex items-start justify-between gap-4 pr-8">
              <DialogHeader className="space-y-0.5 text-left">
                <DialogTitle className="text-[18px] font-semibold tracking-[-0.02em] text-white">
                  {isPt ? 'Personalizar perfil' : 'Customize profile'}
                </DialogTitle>
                <DialogDescription className="text-[12.5px] text-white/75">
                  {isPt
                    ? 'Escolha um anime para buscar wallpapers em alta definição ou retratos oficiais.'
                    : 'Pick any anime to browse HD wallpapers or official character portraits.'}
                </DialogDescription>
              </DialogHeader>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="shrink-0 rounded-full ring-2 ring-white/25 shadow-[0_8px_24px_rgba(0,0,0,0.45)]">
                  <ProfileAvatarBadge profile={activeProfile} size="md" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-semibold text-white">
                    {activeProfile.name}
                  </p>
                  <p className="text-[12px] text-white/70">
                    {feedbackSaved ? (
                      <span
                        data-testid="visual-studio-saved-status"
                        className="inline-flex items-center gap-1 font-medium text-[#64D2FF]"
                      >
                        <Check className="h-3.5 w-3.5" />
                        {feedbackSaved}
                      </span>
                    ) : activeTab === 'wallpaper' ? (
                      isPt
                        ? 'Visualização do papel de parede'
                        : 'Wallpaper live preview'
                    ) : isPt ? (
                      'Visualização da foto de perfil'
                    ) : (
                      'Profile photo live preview'
                    )}
                  </p>
                </div>
              </div>

              {/* Apple Segmented Control: Wallpaper | Profile Photo */}
              <div
                role="tablist"
                aria-label={isPt ? 'Personalização visual' : 'Visual customization'}
                className="inline-flex items-center rounded-full bg-black/45 p-1 backdrop-blur-xl ring-1 ring-white/15"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'wallpaper'}
                  data-testid="visual-studio-tab-wallpaper"
                  onClick={() => {
                    setActiveTab('wallpaper');
                    setFeedbackError(null);
                  }}
                  className={cn(
                    'inline-flex h-7.5 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-medium transition-colors cursor-pointer',
                    activeTab === 'wallpaper'
                      ? 'bg-[#0A84FF] text-white shadow-sm'
                      : 'text-white/75 hover:text-white'
                  )}
                >
                  <ImageIcon className="h-3.5 w-3.5" />
                  <span>{isPt ? 'Papel de parede' : 'Wallpaper'}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'avatar'}
                  data-testid="visual-studio-tab-avatar"
                  onClick={() => {
                    setActiveTab('avatar');
                    setFeedbackError(null);
                  }}
                  className={cn(
                    'inline-flex h-7.5 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-medium transition-colors cursor-pointer',
                    activeTab === 'avatar'
                      ? 'bg-[#0A84FF] text-white shadow-sm'
                      : 'text-white/75 hover:text-white'
                  )}
                >
                  <UserIcon className="h-3.5 w-3.5" />
                  <span>{isPt ? 'Foto de perfil' : 'Profile photo'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Search Bar + Quick Actions Strip */}
        <div className="shrink-0 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-5 py-3 sm:px-6 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-tertiary)]"
                strokeWidth={1.85}
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (selectedAnime) setSelectedAnime(null);
                }}
                data-testid="visual-studio-anime-search"
                placeholder={
                  activeTab === 'wallpaper'
                    ? isPt
                      ? 'Buscar anime para wallpapers (ex.: Frieren, One Piece)...'
                      : 'Search anime for wallpapers (e.g. Frieren, One Piece)...'
                    : isPt
                      ? 'Buscar anime para personagens (ex.: Bakemonogatari, Bleach)...'
                      : 'Search anime for characters (e.g. Bakemonogatari, Bleach)...'
                }
                className="h-9 w-full rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] pl-9 pr-8 text-[13.5px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent)] focus:bg-[var(--bg-surface)] focus:ring-2 focus:ring-[var(--accent)]/25 focus-visible:outline-none"
              />
              {(searchQuery || searchingRemote) && (
                <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
                  {searchingRemote ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--text-tertiary)]" />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label={isPt ? 'Limpar busca' : 'Clear search'}
                      className="rounded-full p-0.5 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => uploadInputRef.current?.click()}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 text-[12.5px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
              <span>{isPt ? 'Enviar foto' : 'Upload'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setCustomUrlOpen((prev) => !prev);
                setFeedbackError(null);
              }}
              className={cn(
                'inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-medium transition-colors cursor-pointer',
                customUrlOpen
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:border-[var(--border-strong)]'
              )}
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>URL</span>
            </button>
          </div>

          {customUrlOpen && (
            <div className="flex items-center gap-2 pt-0.5">
              <input
                type="url"
                value={customUrlDraft}
                onChange={(e) => setCustomUrlDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleApplyCustomUrl();
                  }
                }}
                placeholder="https://..."
                className="h-8.5 flex-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/45"
              />
              <button
                type="button"
                onClick={handleApplyCustomUrl}
                className="h-8.5 rounded-xl bg-[var(--accent)] px-3.5 text-[12.5px] font-medium text-white hover:opacity-90 transition-opacity cursor-pointer"
              >
                {isPt ? 'Aplicar' : 'Apply'}
              </button>
            </div>
          )}

          {feedbackError && (
            <p className="text-[12px] font-medium text-[var(--danger)]">
              {feedbackError}
            </p>
          )}
        </div>

        {/* Scrollable Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6 space-y-5">
          {/* 1. Selected Anime Asset Browser (Wallpapers or Characters) */}
          {selectedAnime ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedAnime(null)}
                  className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--accent)] hover:opacity-80 transition-opacity cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>{isPt ? 'Voltar' : 'Back'}</span>
                </button>
                <p className="truncate text-[13.5px] font-semibold text-[var(--text-primary)]">
                  {selectedAnime.title}
                </p>
              </div>

              {activeTab === 'wallpaper' ? (
                loadingWallpapers ? (
                  <div
                    data-testid="visual-studio-loading"
                    className="grid grid-cols-1 sm:grid-cols-2 gap-3"
                  >
                    {Array.from({ length: 4 }, (_, idx) => (
                      <div
                        key={idx}
                        className="aspect-video w-full rounded-xl bg-[var(--bg-subtle)] animate-pulse"
                      />
                    ))}
                  </div>
                ) : visibleWallpapers.length === 0 ? (
                  <p className="py-8 text-center text-[13.5px] text-[var(--text-secondary)]">
                    {isPt
                      ? 'Nenhum wallpaper panorâmico em alta definição encontrado para este anime.'
                      : 'No high-definition widescreen wallpapers found for this anime.'}
                  </p>
                ) : (
                  <div
                    data-testid="visual-studio-wallpaper-results"
                    className="grid grid-cols-1 sm:grid-cols-2 gap-3"
                  >
                    {visibleWallpapers.map((wp) => {
                      const isSelected = activeProfile.wallpaperUrl === wp.url;
                      return (
                        <button
                          key={wp.url}
                          type="button"
                          onClick={() => handleApplyWallpaperUrl(wp.url)}
                          className={cn(
                            'group relative aspect-video w-full overflow-hidden rounded-xl bg-[var(--bg-subtle)] ring-1 transition-[box-shadow,border-color,opacity] duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                            isSelected
                              ? 'ring-2 ring-[var(--accent)]'
                              : 'ring-[var(--border-hairline)] hover:ring-[var(--accent)]/60'
                          )}
                        >
                          <img
                            src={wp.url}
                            alt={wp.label || selectedAnime.title}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setBrokenWallpaperUrls((prev) => ({
                                ...prev,
                                [wp.url]: true,
                              }))
                            }
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                          />
                          {isSelected && (
                            <span className="absolute right-2.5 top-2.5 inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#0A84FF] text-white shadow-md">
                              <Check className="h-3.5 w-3.5" strokeWidth={2.4} />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )
              ) : loadingCharacters ? (
                <div
                  data-testid="visual-studio-loading"
                  className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3"
                >
                  {Array.from({ length: 10 }, (_, idx) => (
                    <div key={idx} className="space-y-2">
                      <div className="aspect-square w-full rounded-full bg-[var(--bg-subtle)] animate-pulse" />
                      <div className="mx-auto h-3 w-16 rounded-full bg-[var(--bg-subtle)] animate-pulse" />
                    </div>
                  ))}
                </div>
              ) : animeCharacters.length === 0 ? (
                <p className="py-8 text-center text-[13.5px] text-[var(--text-secondary)]">
                  {isPt
                    ? 'Nenhum personagem com retrato encontrado para este anime.'
                    : 'No character portraits found for this anime.'}
                </p>
              ) : (
                <div
                  data-testid="visual-studio-character-results"
                  className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3.5"
                >
                  {animeCharacters.map((char) => {
                    const portraitUrl = char.largeImageUrl || char.imageUrl;
                    if (!portraitUrl) return null;
                    const isSelected = activeProfile.avatarUrl === portraitUrl;
                    return (
                      <button
                        key={char.id}
                        type="button"
                        onClick={() => handleApplyAvatarUrl(portraitUrl)}
                        className="group flex flex-col items-center gap-2 rounded-2xl p-1 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer"
                      >
                        <div
                          className={cn(
                            'relative h-20 w-20 overflow-hidden rounded-full bg-[var(--bg-subtle)] ring-2 transition-[transform,box-shadow] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]',
                            isSelected
                              ? 'ring-[var(--accent)] scale-[1.03]'
                              : 'ring-transparent group-hover:ring-[var(--border-strong)]'
                          )}
                        >
                          <img
                            src={portraitUrl}
                            alt={char.name}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover object-top"
                          />
                          {isSelected && (
                            <span className="absolute inset-0 flex items-center justify-center bg-black/35 text-white">
                              <Check className="h-5 w-5" strokeWidth={2.5} />
                            </span>
                          )}
                        </div>
                        <span className="w-full truncate text-[12px] font-medium text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                          {char.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : hasSearchQuery ? (
            /* 2. Anime Search Results Picker */
            <div className="space-y-3">
              <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                {isPt
                  ? 'Selecione um anime'
                  : 'Select an anime'}
              </p>

              {searchingRemote && mergedSearchSuggestions.length === 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {Array.from({ length: 4 }, (_, idx) => (
                    <div
                      key={idx}
                      className="flex items-center gap-3 rounded-xl border border-[var(--border-hairline)] p-2.5"
                    >
                      <div className="h-12 w-9 shrink-0 rounded-lg bg-[var(--bg-subtle)] animate-pulse" />
                      <div className="flex-1 space-y-2">
                        <div className="h-3.5 w-3/4 rounded-full bg-[var(--bg-subtle)] animate-pulse" />
                        <div className="h-2.5 w-1/3 rounded-full bg-[var(--bg-subtle)] animate-pulse" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : mergedSearchSuggestions.length === 0 ? (
                <p className="py-8 text-center text-[13.5px] text-[var(--text-secondary)]">
                  {isPt
                    ? 'Nenhum anime encontrado para essa busca.'
                    : 'No anime matched your search.'}
                </p>
              ) : (
                <div
                  data-testid="visual-studio-search-results"
                  className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
                >
                  {mergedSearchSuggestions.map((item) => (
                    <button
                      key={item.malId}
                      type="button"
                      onClick={() => setSelectedAnime(item)}
                      className="group flex items-center gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 p-2 text-left hover:border-[var(--accent)]/60 hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
                    >
                      <div className="h-12 w-9 shrink-0 overflow-hidden rounded-lg bg-[var(--bg-subtle)]">
                        {item.coverUrl ? (
                          <img
                            src={item.coverUrl}
                            alt={item.title}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : null}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                          {item.title}
                        </p>
                        <p className="text-[11.5px] text-[var(--text-tertiary)]">
                          {activeTab === 'wallpaper'
                            ? isPt
                              ? 'Ver wallpapers em HD'
                              : 'Browse HD wallpapers'
                            : isPt
                              ? 'Ver personagens'
                              : 'Browse characters'}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : activeTab === 'wallpaper' ? (
            /* 3. Default Wallpaper Home: Library Anime Quick Shelf + macOS Presets */
            <div className="space-y-6">
              {libraryAnimeQuickPicks.length > 0 && (
                <section className="space-y-2.5">
                  <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                    {isPt
                      ? 'Wallpapers dos seus animes'
                      : 'Wallpapers from your anime'}
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {libraryAnimeQuickPicks.slice(0, 6).map((anime) => (
                      <button
                        key={anime.malId}
                        type="button"
                        onClick={() => setSelectedAnime(anime)}
                        className="group flex items-center gap-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 p-2 text-left hover:border-[var(--accent)]/60 hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
                      >
                        <div className="h-10 w-7.5 shrink-0 overflow-hidden rounded-md bg-[var(--bg-subtle)]">
                          {anime.coverUrl ? (
                            <img
                              src={anime.coverUrl}
                              alt={anime.title}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : null}
                        </div>
                        <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                          {anime.title}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              <section className="space-y-2.5">
                <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                  {isPt ? 'Fundos nativos macOS' : 'Native macOS backdrops'}
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {PROFILE_WALLPAPER_PRESETS.map((preset) => {
                    const isSelected =
                      !activeProfile.wallpaperUrl &&
                      activeProfile.wallpaperPreset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleApplyWallpaperPreset(preset.id)}
                        className={cn(
                          'group relative aspect-[16/10] overflow-hidden rounded-xl ring-1 transition-[box-shadow,opacity] duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                          isSelected
                            ? 'ring-2 ring-[var(--accent)]'
                            : 'ring-[var(--border-hairline)] hover:ring-[var(--border-strong)]'
                        )}
                        style={{ backgroundImage: preset.cssBackground }}
                      >
                        <span className="absolute inset-x-2 bottom-2 truncate text-left text-[11.5px] font-medium text-white/90 drop-shadow">
                          {preset.label}
                        </span>
                        {isSelected && (
                          <span className="absolute right-2 top-2 inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#0A84FF] text-white">
                            <Check className="h-3 w-3" strokeWidth={2.5} />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>
            </div>
          ) : (
            /* 4. Default Avatar Home: Favorite Characters + Anime Cast + Google Photo + Monograms */
            <div className="space-y-6">
              {favoriteCharacters.length > 0 && (
                <section className="space-y-2.5">
                  <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                    {isPt
                      ? 'Seus personagens favoritos'
                      : 'Your favorite characters'}
                  </p>
                  <div className="grid grid-cols-4 sm:grid-cols-5 gap-3">
                    {favoriteCharacters.map((char) => {
                      if (!char.imageUrl) return null;
                      const isSelected = activeProfile.avatarUrl === char.imageUrl;
                      return (
                        <button
                          key={char.id}
                          type="button"
                          onClick={() => handleApplyAvatarUrl(char.imageUrl!)}
                          className="group flex flex-col items-center gap-1.5 rounded-2xl p-1 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer"
                        >
                          <div
                            className={cn(
                              'relative h-16 w-16 overflow-hidden rounded-full bg-[var(--bg-subtle)] ring-2 transition-[transform,box-shadow] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]',
                              isSelected
                                ? 'ring-[var(--accent)] scale-[1.03]'
                                : 'ring-transparent group-hover:ring-[var(--border-strong)]'
                            )}
                          >
                            <img
                              src={char.imageUrl}
                              alt={char.name}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover object-top"
                            />
                            {isSelected && (
                              <span className="absolute inset-0 flex items-center justify-center bg-black/35 text-white">
                                <Check className="h-4 w-4" strokeWidth={2.5} />
                              </span>
                            )}
                          </div>
                          <span className="w-full truncate text-[11.5px] font-medium text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                            {char.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {libraryAnimeQuickPicks.length > 0 && (
                <section className="space-y-2.5">
                  <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                    {isPt
                      ? 'Escolher personagem de um anime'
                      : 'Pick a character from an anime'}
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {libraryAnimeQuickPicks.slice(0, 6).map((anime) => (
                      <button
                        key={anime.malId}
                        type="button"
                        onClick={() => setSelectedAnime(anime)}
                        className="group flex items-center gap-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 p-2 text-left hover:border-[var(--accent)]/60 hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
                      >
                        <div className="h-10 w-7.5 shrink-0 overflow-hidden rounded-md bg-[var(--bg-subtle)]">
                          {anime.coverUrl ? (
                            <img
                              src={anime.coverUrl}
                              alt={anime.title}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : null}
                        </div>
                        <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
                          {anime.title}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              <section className="space-y-2.5">
                <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                  {isPt ? 'Monogramas e conta' : 'Monograms & account'}
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  {googlePhotoUrl && (
                    <button
                      type="button"
                      onClick={() => handleApplyAvatarUrl(googlePhotoUrl)}
                      className={cn(
                        'relative h-12 w-12 overflow-hidden rounded-full ring-2 transition-[transform,box-shadow] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] cursor-pointer',
                        activeProfile.avatarUrl === googlePhotoUrl
                          ? 'ring-[var(--accent)] scale-105'
                          : 'ring-[var(--border-hairline)] hover:ring-[var(--border-strong)]'
                      )}
                      title={isPt ? 'Foto do Google' : 'Google photo'}
                    >
                      <img
                        src={googlePhotoUrl}
                        alt="Google"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    </button>
                  )}

                  {PROFILE_AVATAR_PRESETS.map((preset) => {
                    const isSelected =
                      !activeProfile.avatarUrl &&
                      activeProfile.avatarPreset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleApplyAvatarPreset(preset.id)}
                        aria-label={preset.label}
                        title={preset.label}
                        style={{
                          backgroundColor: preset.bg,
                          color: preset.fg,
                        }}
                        className={cn(
                          'relative flex h-12 w-12 items-center justify-center rounded-full text-[13px] font-semibold ring-2 transition-[transform,box-shadow] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] cursor-pointer',
                          isSelected
                            ? 'ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg-surface)] scale-105'
                            : 'ring-transparent hover:scale-105'
                        )}
                      >
                        {isSelected ? (
                          <Check className="h-4 w-4" strokeWidth={2.4} />
                        ) : (
                          preset.initials
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

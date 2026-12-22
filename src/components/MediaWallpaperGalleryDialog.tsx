import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Image as ImageIcon,
  Loader2,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  User as UserIcon,
} from 'lucide-react';
import { Button } from '@/src/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/src/components/ui/dialog';
import { useI18n } from '@/src/hooks/useI18n';
import { buildApiUrl } from '@/src/lib/api';
import {
  isSafeMediaDataOrHttpUrl,
  RASTER_IMAGE_FILE_ACCEPT,
  readRasterImageFileAsDataUrl,
} from '@/src/lib/profiles';
import {
  addCustomMediaWallpaper,
  assessWallpaperQuality,
  getCachedAnimeWallpapers,
  getCachedGameWallpapers,
  getMediaWallpaperRecord,
  mergeMediaWallpapers,
  normalizeGameWallpaperCacheKey,
  rankAndFilterWallpapers,
  removeCustomMediaWallpaper,
  saveCachedAnimeWallpapers,
  saveCachedGameWallpapers,
  setSelectedMediaWallpaper,
  type MediaWallpaperItem,
  type MediaWallpaperRecord,
} from '@/src/lib/wallpapers';
import { cn } from '@/src/lib/utils';

interface MediaWallpaperGalleryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mediaKey: string;
  mediaTitle: string;
  isAnime: boolean;
  malId?: string | null;
  steamAppId?: number | null;
  seedWallpapers: MediaWallpaperItem[];
  activeBannerUrl: string | null;
  activeProfileWallpaperUrl?: string | null;
  onSelectedWallpaperChange: (url: string | null) => void;
  onApplyProfileWallpaper?: (url: string) => void;
}

export function MediaWallpaperGalleryDialog({
  open,
  onOpenChange,
  mediaKey,
  mediaTitle,
  isAnime,
  malId,
  steamAppId = null,
  seedWallpapers,
  activeBannerUrl,
  activeProfileWallpaperUrl,
  onSelectedWallpaperChange,
  onApplyProfileWallpaper,
}: MediaWallpaperGalleryDialogProps) {
  const { locale } = useI18n();
  const isPt = locale === 'pt-BR';
  const gameCacheKey = useMemo(
    () =>
      !isAnime ? normalizeGameWallpaperCacheKey(mediaTitle, steamAppId) : null,
    [isAnime, mediaTitle, steamAppId]
  );
  const [record, setRecord] = useState<MediaWallpaperRecord | null>(() =>
    getMediaWallpaperRecord(mediaKey)
  );
  const [remoteWallpapers, setRemoteWallpapers] = useState<MediaWallpaperItem[]>(
    () =>
      isAnime && malId
        ? getCachedAnimeWallpapers(malId) ?? []
        : !isAnime && gameCacheKey
          ? getCachedGameWallpapers(gameCacheKey) ?? []
          : []
  );
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [customUrlDraft, setCustomUrlDraft] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [brokenUrls, setBrokenUrls] = useState<Record<string, boolean>>({});
  const [dimensionsByUrl, setDimensionsByUrl] = useState<
    Record<string, { w: number; h: number }>
  >({});
  const [appliedProfileUrl, setAppliedProfileUrl] = useState<string | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setRecord(getMediaWallpaperRecord(mediaKey));
    setErrorMessage(null);
    setAppliedProfileUrl(null);
    setBrokenUrls({});
  }, [open, mediaKey]);

  useEffect(() => {
    if (!open) return;

    if (isAnime) {
      if (!malId) {
        setRemoteWallpapers([]);
        setLoadingRemote(false);
        return;
      }
      const cached = getCachedAnimeWallpapers(malId);
      if (cached && cached.length > 0) {
        setRemoteWallpapers(cached);
        setLoadingRemote(false);
        return;
      }

      let cancelled = false;
      setRemoteWallpapers([]);
      setLoadingRemote(true);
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
              mediaTitle,
            }));
            saveCachedAnimeWallpapers(malId, decorated);
            setRemoteWallpapers(decorated);
          }
        } catch {
          // Silent graceful degradation
        } finally {
          if (!cancelled) setLoadingRemote(false);
        }
      })();

      return () => {
        cancelled = true;
      };
    }

    // Games: fetch multi-source HD wallpapers (Steam + Wikidata + Microsoft Store + GOG + Wallhaven)
    if (!mediaTitle.trim() && !steamAppId) {
      setRemoteWallpapers([]);
      setLoadingRemote(false);
      return;
    }

    const cachedGame = gameCacheKey
      ? getCachedGameWallpapers(gameCacheKey)
      : null;
    if (cachedGame && cachedGame.length > 0) {
      setRemoteWallpapers(cachedGame);
      setLoadingRemote(false);
      return;
    }

    let cancelled = false;
    setRemoteWallpapers([]);
    setLoadingRemote(true);
    void (async () => {
      try {
        const params = new URLSearchParams();
        if (mediaTitle.trim()) params.set('title', mediaTitle.trim());
        if (steamAppId && steamAppId > 0) params.set('appId', String(steamAppId));
        const res = await fetch(
          buildApiUrl(`/api/catalog/wallpapers?${params.toString()}`)
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          wallpapers?: MediaWallpaperItem[];
        };
        if (!cancelled && Array.isArray(data.wallpapers)) {
          const decorated = data.wallpapers.map((item) => ({
            ...item,
            mediaTitle,
          }));
          if (gameCacheKey && decorated.length > 0) {
            saveCachedGameWallpapers(gameCacheKey, decorated);
          }
          setRemoteWallpapers(decorated);
        }
      } catch {
        // Silent graceful degradation
      } finally {
        if (!cancelled) setLoadingRemote(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, isAnime, malId, mediaTitle, steamAppId, gameCacheKey]);

  const galleryItems = useMemo(() => {
    const merged = mergeMediaWallpapers([
      record?.customItems ?? [],
      seedWallpapers,
      remoteWallpapers,
    ]);
    const ranked = rankAndFilterWallpapers(merged, {
      desktopOnly: true,
      minScore: 50,
    });
    return ranked.filter((item) => !brokenUrls[item.url]);
  }, [record?.customItems, seedWallpapers, remoteWallpapers, brokenUrls]);

  const handleSelectBanner = (item: MediaWallpaperItem) => {
    const next = setSelectedMediaWallpaper({
      mediaKey,
      mediaTitle,
      url: item.url,
      label: item.label,
      source: item.source,
    });
    setRecord(next);
    onSelectedWallpaperChange(next.selectedUrl);
  };

  const handleResetDefault = () => {
    const next = setSelectedMediaWallpaper({
      mediaKey,
      mediaTitle,
      url: null,
    });
    setRecord(next);
    onSelectedWallpaperChange(null);
  };

  const handleAddCustomUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customUrlDraft.trim();
    if (!trimmed) return;
    if (!isSafeMediaDataOrHttpUrl(trimmed)) {
      setErrorMessage(
        isPt
          ? 'Informe uma URL de imagem válida começando com https://.'
          : 'Enter a valid image URL starting with https://.'
      );
      return;
    }
    const next = addCustomMediaWallpaper({
      mediaKey,
      mediaTitle,
      url: trimmed,
      label: isPt ? 'Personalizado' : 'Custom',
      source: 'custom',
      selectImmediately: true,
    });
    if (next) {
      setRecord(next);
      onSelectedWallpaperChange(next.selectedUrl);
      setCustomUrlDraft('');
      setErrorMessage(null);
    }
  };

  const handleUploadFile = async (file: File | null) => {
    if (!file) return;
    setErrorMessage(null);
    try {
      const dataUrl = await readRasterImageFileAsDataUrl(file);
      const next = addCustomMediaWallpaper({
        mediaKey,
        mediaTitle,
        url: dataUrl,
        label: file.name.replace(/\.[^.]+$/, '').slice(0, 32) || mediaTitle,
        source: 'upload',
        selectImmediately: true,
      });
      if (next) {
        setRecord(next);
        onSelectedWallpaperChange(next.selectedUrl);
      }
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      setErrorMessage(
        code === 'too_large'
          ? isPt
            ? 'A imagem excede o limite de 1,8 MB.'
            : 'Image exceeds the 1.8 MB limit.'
          : isPt
            ? 'Não foi possível ler esta imagem.'
            : 'Could not read this image.'
      );
    } finally {
      if (uploadInputRef.current) uploadInputRef.current.value = '';
    }
  };

  const handleRemoveCustom = (url: string) => {
    const next = removeCustomMediaWallpaper(mediaKey, url);
    if (next) {
      setRecord(next);
      onSelectedWallpaperChange(next.selectedUrl);
    }
  };

  const handleApplyToProfile = (item: MediaWallpaperItem) => {
    // Also persist in media record if not yet stored so it appears in Profile Preferences gallery
    if (!record?.customItems.some((entry) => entry.url === item.url)) {
      const updated = addCustomMediaWallpaper({
        mediaKey,
        mediaTitle,
        url: item.url,
        label: item.label || mediaTitle,
        source: 'custom',
        selectImmediately: false,
      });
      if (updated) setRecord(updated);
    }
    onApplyProfileWallpaper?.(item.url);
    setAppliedProfileUrl(item.url);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-[760px]"
        data-testid="media-wallpaper-gallery-dialog"
      >
        <DialogHeader>
          <DialogTitle>
            {isPt
              ? `Galeria de Wallpapers · ${mediaTitle}`
              : `Wallpaper Gallery · ${mediaTitle}`}
          </DialogTitle>
          <DialogDescription>
            {isPt
              ? 'Escolha o banner deste título, adicione imagens próprias ou aplique qualquer arte como papel de parede do seu perfil.'
              : 'Choose this title’s hero banner, add custom artwork, or apply any wallpaper to your active profile.'}
          </DialogDescription>
        </DialogHeader>

        {/* Add Custom URL or Upload Toolbar */}
        <form
          onSubmit={handleAddCustomUrl}
          className="mt-4 flex flex-wrap items-center gap-2"
        >
          <input
            type="url"
            value={customUrlDraft}
            onChange={(e) => setCustomUrlDraft(e.target.value)}
            placeholder={
              isPt
                ? 'Cole uma URL de wallpaper (https://...)'
                : 'Paste a wallpaper image URL (https://...)'
            }
            data-testid="wallpaper-custom-url-input"
            className="h-9 min-w-[220px] flex-1 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:bg-[var(--bg-surface)] focus:border-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/40"
          />
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={!customUrlDraft.trim()}
            data-testid="wallpaper-add-url-button"
            className="h-9 px-3.5"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{isPt ? 'Adicionar' : 'Add'}</span>
          </Button>

          <input
            ref={uploadInputRef}
            type="file"
            accept={RASTER_IMAGE_FILE_ACCEPT}
            onChange={(e) => void handleUploadFile(e.target.files?.[0] ?? null)}
            className="sr-only"
          />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => uploadInputRef.current?.click()}
            className="h-9 px-3"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{isPt ? 'Enviar imagem' : 'Upload'}</span>
          </Button>

          {record?.selectedUrl && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleResetDefault}
              className="h-9 px-2.5 text-[12.5px]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{isPt ? 'Padrão' : 'Reset'}</span>
            </Button>
          )}
        </form>

        {errorMessage && (
          <p
            role="alert"
            className="mt-2.5 text-[12.5px] text-[var(--danger)]"
          >
            {errorMessage}
          </p>
        )}

        {/* Gallery Grid */}
        <div className="mt-4 max-h-[420px] overflow-y-auto pr-0.5">
          {loadingRemote && galleryItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-14 text-[var(--text-secondary)]">
              <Loader2 className="h-5 w-5 animate-spin text-[var(--accent)]" />
              <p className="text-[13px]">
                {isPt
                  ? 'Buscando artes e banners oficiais...'
                  : 'Loading official artwork & banners...'}
              </p>
            </div>
          ) : galleryItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 px-6 py-12 text-center">
              <ImageIcon className="h-6 w-6 text-[var(--text-tertiary)]" />
              <p className="text-[13.5px] font-medium text-[var(--text-primary)]">
                {isPt
                  ? 'Nenhum wallpaper encontrado ainda'
                  : 'No wallpapers available yet'}
              </p>
              <p className="max-w-sm text-[12.5px] text-[var(--text-secondary)]">
                {isPt
                  ? 'Cole uma URL acima ou envie uma imagem do seu computador para criar a galeria deste título.'
                  : 'Paste an image URL above or upload a local file to build this title’s wallpaper gallery.'}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {loadingRemote && (
                <div className="flex items-center gap-2 text-[12px] text-[var(--text-tertiary)]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>
                    {isPt
                      ? 'Carregando mais artes da galeria...'
                      : 'Loading more gallery artworks...'}
                  </span>
                </div>
              )}
              <div
                className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3"
                data-testid="wallpaper-gallery-grid"
              >
                {galleryItems.map((item) => {
                  const isBannerActive =
                    record?.selectedUrl === item.url ||
                    (!record?.selectedUrl && activeBannerUrl === item.url);
                  const isProfileActive =
                    appliedProfileUrl === item.url ||
                    activeProfileWallpaperUrl === item.url;
                  const isCustom =
                    record?.customItems.some((c) => c.url === item.url) ?? false;

                  return (
                    <div
                      key={item.id + item.url}
                      className={cn(
                        'group overflow-hidden rounded-2xl border bg-[var(--bg-subtle)]/40 transition-[border-color,box-shadow] duration-150',
                        isBannerActive
                          ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/30'
                          : 'border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => handleSelectBanner(item)}
                        className="relative block aspect-[16/9] w-full overflow-hidden bg-[var(--bg-subtle)] cursor-pointer text-left"
                        aria-label={
                          isPt
                            ? `Definir ${item.label} como banner`
                            : `Set ${item.label} as banner`
                        }
                      >
                        <img
                          src={item.url}
                          alt={item.label}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          onLoad={(e) => {
                            const img = e.currentTarget;
                            const w = img.naturalWidth;
                            const h = img.naturalHeight;
                            if (w > 0 && h > 0) {
                              setDimensionsByUrl((prev) =>
                                prev[item.url]?.w === w && prev[item.url]?.h === h
                                  ? prev
                                  : { ...prev, [item.url]: { w, h } }
                              );
                              if (!isCustom) {
                                const check = assessWallpaperQuality({
                                  url: item.url,
                                  source: item.source,
                                  aspect: item.aspect,
                                  width: w,
                                  height: h,
                                });
                                if (!check.isDesktopSafe) {
                                  setBrokenUrls((prev) => ({
                                    ...prev,
                                    [item.url]: true,
                                  }));
                                }
                              }
                            }
                          }}
                          onError={() =>
                            setBrokenUrls((prev) => ({
                              ...prev,
                              [item.url]: true,
                            }))
                          }
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                        {isBannerActive && (
                          <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-2 py-0.5 text-[11px] font-medium text-white shadow-sm">
                            <Check className="h-3 w-3" strokeWidth={2.5} />
                            <span>{isPt ? 'Banner ativo' : 'Active'}</span>
                          </span>
                        )}
                      </button>

                      <div className="p-2.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                              {item.label}
                            </p>
                            {(() => {
                              const measured = dimensionsByUrl[item.url];
                              const w = measured?.w ?? item.width;
                              const h = measured?.h ?? item.height;
                              if (!w || !h) return null;
                              return (
                                <p className="text-[10.5px] text-[var(--text-tertiary)] tabular-nums">
                                  {w} × {h}
                                </p>
                              );
                            })()}
                          </div>
                          {isCustom && (
                            <button
                              type="button"
                              onClick={() => handleRemoveCustom(item.url)}
                              aria-label={
                                isPt ? 'Remover wallpaper' : 'Remove wallpaper'
                              }
                              className="rounded-md p-1 text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--danger)] cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleSelectBanner(item)}
                            className={cn(
                              'flex-1 whitespace-nowrap rounded-lg px-2 py-1 text-[11.5px] font-medium transition-colors cursor-pointer',
                              isBannerActive
                                ? 'bg-[var(--bg-active)] text-[var(--accent)]'
                                : 'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                            )}
                          >
                            {isBannerActive
                              ? isPt
                                ? 'Ativo'
                                : 'Selected'
                              : 'Banner'}
                          </button>

                          {onApplyProfileWallpaper && (
                            <button
                              type="button"
                              onClick={() => handleApplyToProfile(item)}
                              data-testid="wallpaper-apply-profile-button"
                              className={cn(
                                'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1 text-[11.5px] font-medium transition-colors cursor-pointer',
                                isProfileActive
                                  ? 'bg-[var(--bg-active)] text-[var(--accent)]'
                                  : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-hairline)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                              )}
                              title={
                                isPt
                                  ? 'Usar como papel de parede do perfil'
                                  : 'Use as profile wallpaper'
                              }
                            >
                              {isProfileActive ? (
                                <Check className="h-3 w-3" />
                              ) : (
                                <UserIcon className="h-3 w-3" />
                              )}
                              <span>{isPt ? 'Perfil' : 'Profile'}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

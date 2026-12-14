import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  EyeOff,
  Images,
  Plus,
  Sparkles,
  Star,
  ThumbsDown,
  X,
} from 'lucide-react';
import { useI18n } from '@/src/hooks/useI18n';
import {
  fetchAnimeDetailsCached,
  getCachedAnimeDetails,
} from '@/src/lib/anime-details-cache';
import { openExternalUrl } from '@/src/lib/api';
import {
  formatMalScore,
  type AnimeDetailsPayload,
} from '@/src/lib/games-logic';
import { APPLE_EASE } from '@/src/lib/motion';
import type { VerifiedRecommendationCard } from '@/src/lib/recommender-engine';
import { cn } from '@/src/lib/utils';

interface RecommendationAnimeDetailViewProps {
  card: VerifiedRecommendationCard;
  isAdded: boolean;
  positionLabel?: string;
  onPrev?: () => void;
  onNext?: () => void;
  onBack: () => void;
  onClose: () => void;
  onAdd: (card: VerifiedRecommendationCard) => Promise<void> | void;
  onFeedback: (
    card: VerifiedRecommendationCard,
    reason: 'already_watched' | 'not_interested'
  ) => void;
}

interface GalleryItem {
  url: string;
  label: string;
  sourceLabel: string;
  aspect: 'wide' | 'portrait';
}

function cleanSynopsisText(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?[^>]+(>|$)/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function formatSourceLabel(source: 'anilist' | 'kitsu' | 'wallhaven' | 'mal'): string {
  switch (source) {
    case 'mal':
      return 'MyAnimeList';
    case 'anilist':
      return 'AniList';
    case 'kitsu':
      return 'Kitsu';
    case 'wallhaven':
      return 'Wallhaven';
  }
}

/**
 * Native Apple TV+ / App Store–inspired in-app detail preview for AI Curator recommendations.
 * Fetches official MyAnimeList + AniList metadata, artwork gallery, and main cast on demand,
 * while preserving the user's generated recommendations list behind `< Back`.
 */
export function RecommendationAnimeDetailView({
  card,
  isAdded,
  positionLabel,
  onPrev,
  onNext,
  onBack,
  onClose,
  onAdd,
  onFeedback,
}: RecommendationAnimeDetailViewProps) {
  const { locale, translateGenre } = useI18n();
  const prefersReducedMotion = Boolean(useReducedMotion());

  const malIdKey = card.malId ? String(card.malId) : null;
  const [details, setDetails] = useState<AnimeDetailsPayload | null>(() =>
    getCachedAnimeDetails(malIdKey)
  );
  const [loadingDetails, setLoadingDetails] = useState<boolean>(
    Boolean(malIdKey && !getCachedAnimeDetails(malIdKey))
  );
  const [selectedGalleryIndex, setSelectedGalleryIndex] = useState<number | null>(
    null
  );
  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});

  const markUrlFailed = (url: string) => {
    setFailedUrls((prev) => (prev[url] ? prev : { ...prev, [url]: true }));
  };

  useEffect(() => {
    setSelectedGalleryIndex(null);
    if (!malIdKey) {
      setDetails(null);
      setLoadingDetails(false);
      return;
    }

    const cached = getCachedAnimeDetails(malIdKey);
    if (cached) {
      setDetails(cached);
      setLoadingDetails(false);
      return;
    }

    let cancelled = false;
    setDetails(null);
    setLoadingDetails(true);
    void fetchAnimeDetailsCached(malIdKey)
      .then((payload) => {
        if (!cancelled && payload) {
          setDetails(payload);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingDetails(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [malIdKey]);

  const copy = useMemo(() => {
    if (locale === 'en') {
      return {
        back: 'Recommendations',
        closeAria: 'Close AI Curator',
        matchSuffix: '% match',
        whyTitle: 'Why it fits your library',
        connectedLabel: 'Connected to',
        synopsisTitle: 'Synopsis',
        synopsisFallback: 'No synopsis available for this title yet.',
        galleryTitle: 'Artwork & Gallery',
        castTitle: 'Main Cast',
        addToList: 'Plan to Watch',
        added: 'In Library',
        alreadySeen: 'Seen',
        notInterested: 'Skip',
        openMal: 'MyAnimeList',
        openAniList: 'AniList',
        officialBanner: 'Official Banner',
        officialPoster: 'Official Poster',
        episodesSuffix: 'episodes',
        minutesShort: 'min',
        closePreview: 'Close preview',
        prevImage: 'Previous artwork',
        nextImage: 'Next artwork',
        prevPick: 'Previous recommendation',
        nextPick: 'Next recommendation',
      };
    }
    if (locale === 'ja') {
      return {
        back: 'おすすめ一覧',
        closeAria: 'AI キュレーターを閉じる',
        matchSuffix: '% 一致',
        whyTitle: 'あなたにおすすめの理由',
        connectedLabel: '関連作品',
        synopsisTitle: 'あらすじ',
        synopsisFallback: 'この作品のあらすじはまだありません。',
        galleryTitle: 'アートワーク・ギャラリー',
        castTitle: 'メインキャスト',
        addToList: '見たいに追加',
        added: 'ライブラリ済み',
        alreadySeen: '視聴済み',
        notInterested: '除外',
        openMal: 'MyAnimeList',
        openAniList: 'AniList',
        officialBanner: '公式バナー',
        officialPoster: '公式キービジュアル',
        episodesSuffix: '話',
        minutesShort: '分',
        closePreview: 'プレビューを閉じる',
        prevImage: '前の画像',
        nextImage: '次の画像',
        prevPick: '前のおすすめ',
        nextPick: '次のおすすめ',
      };
    }
    return {
      back: 'Recomendações',
      closeAria: 'Fechar Curadoria IA',
      matchSuffix: '% compatível',
      whyTitle: 'Por que combina com sua biblioteca',
      connectedLabel: 'Relacionado a',
      synopsisTitle: 'Sinopse',
      synopsisFallback: 'Sinopse ainda indisponível para este título.',
      galleryTitle: 'Galeria e artes oficiais',
      castTitle: 'Elenco principal',
      addToList: 'Quero assistir',
      added: 'Na biblioteca',
      alreadySeen: 'Já vi',
      notInterested: 'Ignorar',
      openMal: 'MyAnimeList',
      openAniList: 'AniList',
      officialBanner: 'Banner oficial',
      officialPoster: 'Pôster oficial',
      episodesSuffix: 'episódios',
      minutesShort: 'min',
      closePreview: 'Fechar prévia',
      prevImage: 'Imagem anterior',
      nextImage: 'Próxima imagem',
      prevPick: 'Recomendação anterior',
      nextPick: 'Próxima recomendação',
    };
  }, [locale]);

  const galleryItems = useMemo<GalleryItem[]>(() => {
    const seen = new Set<string>();
    const list: GalleryItem[] = [];
    const pushItem = (
      url: string | null | undefined,
      label: string,
      sourceLabel: string,
      aspect: 'wide' | 'portrait'
    ) => {
      const clean = url?.trim();
      if (!clean || !/^https?:\/\//i.test(clean)) return;
      const norm = clean.replace(/^http:\/\//i, 'https://');
      if (seen.has(norm)) return;
      seen.add(norm);
      list.push({ url: clean, label, sourceLabel, aspect });
    };

    for (const wp of details?.wallpapers ?? []) {
      pushItem(
        wp.url,
        wp.label || copy.officialBanner,
        formatSourceLabel(wp.source),
        wp.aspect === 'portrait' ? 'portrait' : 'wide'
      );
    }

    pushItem(details?.bannerUrl, copy.officialBanner, 'AniList', 'wide');
    pushItem(card.bannerUrl, copy.officialBanner, 'AniList', 'wide');
    pushItem(card.coverUrl, copy.officialPoster, 'MyAnimeList / AniList', 'portrait');

    return list.filter((item) => !failedUrls[item.url]).slice(0, 8);
  }, [
    details,
    card.bannerUrl,
    card.coverUrl,
    copy.officialBanner,
    copy.officialPoster,
    failedUrls,
  ]);

  const heroBannerUrl =
    [
      details?.bannerUrl,
      card.bannerUrl,
      galleryItems.find((item) => item.aspect === 'wide')?.url,
    ].find((url) => typeof url === 'string' && url.trim() && !failedUrls[url]) ||
    null;

  const malUrl =
    details?.malUrl ||
    (card.malId ? `https://myanimelist.net/anime/${card.malId}` : null);
  const anilistUrl =
    card.siteUrl || `https://anilist.co/anime/${card.anilistId}`;

  const formattedMalScore = formatMalScore(details?.malScore);
  const anilistScore =
    typeof details?.averageScore === 'number' && details.averageScore > 0
      ? details.averageScore
      : card.averageScore;

  const studio = details?.studio || card.studios[0] || null;
  const releaseYear = details?.releaseYear ?? card.seasonYear ?? null;
  const totalEpisodes = details?.totalEpisodes ?? card.episodes ?? null;
  const formatLabel = details?.format || card.format || null;
  const durationMinutes = details?.durationMinutes ?? null;
  const synopsisText = cleanSynopsisText(details?.summary || card.synopsis);

  const genresList = useMemo(() => {
    const raw = (details?.genres?.length ? details.genres : card.genres) ?? [];
    return raw.slice(0, 5).map((g) => translateGenre(g));
  }, [details?.genres, card.genres, translateGenre]);

  const castList = useMemo(
    () => (details?.characters ?? []).slice(0, 6),
    [details?.characters]
  );

  const metaLine = [
    releaseYear ? String(releaseYear) : null,
    totalEpisodes ? `${totalEpisodes} ${copy.episodesSuffix}` : null,
    durationMinutes ? `${durationMinutes} ${copy.minutesShort}` : null,
    formatLabel,
    studio,
  ].filter(Boolean);

  const selectedGalleryItem =
    selectedGalleryIndex !== null ? galleryItems[selectedGalleryIndex] ?? null : null;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (selectedGalleryIndex !== null) {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          setSelectedGalleryIndex(null);
          return;
        }
        if (galleryItems.length > 1 && event.key === 'ArrowLeft') {
          event.preventDefault();
          setSelectedGalleryIndex((idx) =>
            idx === null ? 0 : (idx - 1 + galleryItems.length) % galleryItems.length
          );
          return;
        }
        if (galleryItems.length > 1 && event.key === 'ArrowRight') {
          event.preventDefault();
          setSelectedGalleryIndex((idx) =>
            idx === null ? 0 : (idx + 1) % galleryItems.length
          );
          return;
        }
        return;
      }

      if (event.key === 'ArrowLeft' && onPrev) {
        event.preventDefault();
        onPrev();
      } else if (event.key === 'ArrowRight' && onNext) {
        event.preventDefault();
        onNext();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [galleryItems.length, onNext, onPrev, selectedGalleryIndex]);

  return (
    <motion.div
      key={`detail-${card.anilistId}`}
      data-testid="ai-curator-detail-view"
      initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: 14 }}
      animate={{ opacity: 1, x: 0 }}
      exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: 10 }}
      transition={{ duration: prefersReducedMotion ? 0.01 : 0.2, ease: APPLE_EASE }}
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
    >
      {/* Top Sheet Navigation Bar */}
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/92 px-5 py-3.5 sm:px-7 backdrop-blur-md">
        <button
          type="button"
          onClick={onBack}
          data-testid="ai-curator-detail-back"
          className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--bg-subtle)]/85 px-3 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] active:scale-[0.97] transition-[background-color,transform] duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          <ArrowLeft className="h-3.5 w-3.5 text-[var(--accent)]" strokeWidth={2.2} />
          <span>{copy.back}</span>
        </button>

        <div className="flex items-center gap-2">
          {(onPrev || onNext) && (
            <div className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-subtle)]/80 p-0.5">
              <button
                type="button"
                onClick={onPrev}
                disabled={!onPrev}
                aria-label={copy.prevPick}
                data-testid="ai-curator-detail-prev"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-35 disabled:pointer-events-none active:scale-[0.95] transition-[background-color,color,transform] duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <ChevronLeft className="h-4 w-4" strokeWidth={2} />
              </button>
              {positionLabel && (
                <span className="px-1.5 text-[11.5px] font-medium text-[var(--text-tertiary)] tabular-nums select-none">
                  {positionLabel}
                </span>
              )}
              <button
                type="button"
                onClick={onNext}
                disabled={!onNext}
                aria-label={copy.nextPick}
                data-testid="ai-curator-detail-next"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-35 disabled:pointer-events-none active:scale-[0.95] transition-[background-color,color,transform] duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <ChevronRight className="h-4 w-4" strokeWidth={2} />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label={copy.closeAria}
            data-testid="ai-curator-detail-close"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--bg-subtle)]/80 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] active:scale-[0.95] transition-[background-color,color,transform] duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <X className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>
      </header>

      {/* Scrollable Detail Canvas */}
      <div className="flex-1 overflow-y-auto">
        {/* Atmospheric Banner + Crisp Poster Editorial Hero */}
        <div className="relative overflow-hidden">
          {heroBannerUrl ? (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[210px] sm:h-[235px] overflow-hidden"
            >
              <img
                src={heroBannerUrl}
                alt=""
                referrerPolicy="no-referrer"
                onError={() => markUrlFailed(heroBannerUrl)}
                className="h-full w-full object-cover object-center opacity-32 dark:opacity-45 scale-[1.03]"
              />
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'linear-gradient(180deg, color-mix(in srgb, var(--bg-canvas) 24%, transparent) 0%, color-mix(in srgb, var(--bg-canvas) 74%, transparent) 66%, var(--bg-canvas) 100%)',
                }}
              />
            </div>
          ) : null}

          <div className="relative px-5 pt-6 pb-6 sm:px-7 sm:pt-8">
            <div className="flex flex-col sm:flex-row gap-5 sm:gap-6 items-start">
              {/* Crisp 2:3 Official Poster — Zero Blur, Zero Overlays */}
              <div className="replay-hero-poster-shadow h-[186px] w-[124px] sm:h-[216px] sm:w-[144px] shrink-0 overflow-hidden rounded-[14px] bg-[var(--bg-subtle)] ring-1 ring-[var(--cover-ring)]">
                <img
                  src={card.coverUrl}
                  alt={card.title}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              </div>

              {/* Editorial Title, Scores & Action Cluster */}
              <div className="min-w-0 flex-1 space-y-3 pt-0.5">
                <div className="space-y-1">
                  <h3 className="apple-display text-[22px] sm:text-[26px] font-bold tracking-[-0.028em] leading-[1.12] text-[var(--text-primary)]">
                    {card.title}
                  </h3>
                  {details?.nativeTitle && details.nativeTitle !== card.title && (
                    <p className="text-[13px] text-[var(--text-tertiary)] truncate">
                      {details.nativeTitle}
                    </p>
                  )}
                </div>

                {metaLine.length > 0 && (
                  <p className="text-[13px] text-[var(--text-secondary)] tabular-nums">
                    {metaLine.join(' · ')}
                  </p>
                )}

                {/* Transparent Scores Row (Match + Official MAL + AniList) */}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12.5px] tabular-nums">
                  <span className="inline-flex items-center gap-1 font-semibold text-[var(--accent)]">
                    <Sparkles className="h-3.5 w-3.5" strokeWidth={2} />
                    <span>
                      {card.matchScore}
                      {copy.matchSuffix}
                    </span>
                  </span>

                  {formattedMalScore && (
                    <span className="inline-flex items-center gap-1 font-medium text-[var(--text-primary)]">
                      <Star className="h-3.5 w-3.5 fill-current text-[var(--text-secondary)]" />
                      <span>MAL {formattedMalScore}</span>
                    </span>
                  )}

                  {typeof anilistScore === 'number' && anilistScore > 0 && (
                    <span className="text-[var(--text-secondary)]">
                      AniList {anilistScore}%
                    </span>
                  )}

                  {genresList.length > 0 && (
                    <span className="text-[var(--text-tertiary)]">
                      {genresList.join(' · ')}
                    </span>
                  )}
                </div>

                {/* Primary CTA + External Catalog Links + Feedback */}
                <div className="flex flex-wrap items-center gap-2 pt-1.5">
                  <button
                    type="button"
                    disabled={isAdded}
                    onClick={() => void onAdd(card)}
                    data-testid="ai-curator-detail-add"
                    className={cn(
                      'inline-flex h-[36px] items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold transition-[background-color,color,transform] duration-150 whitespace-nowrap',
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

                  {malUrl && (
                    <button
                      type="button"
                      onClick={() => void openExternalUrl(malUrl)}
                      data-testid="ai-curator-detail-open-mal"
                      className="replay-glass-pill-interactive inline-flex h-[36px] items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-medium text-[var(--text-primary)] cursor-pointer whitespace-nowrap"
                    >
                      <span>{copy.openMal}</span>
                      <ExternalLink
                        className="h-3 w-3 text-[var(--text-tertiary)]"
                        strokeWidth={2}
                      />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void openExternalUrl(anilistUrl)}
                    data-testid="ai-curator-detail-open-anilist"
                    className="replay-glass-pill-interactive inline-flex h-[36px] items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer whitespace-nowrap"
                  >
                    <span>{copy.openAniList}</span>
                    <ExternalLink
                      className="h-3 w-3 text-[var(--text-tertiary)]"
                      strokeWidth={2}
                    />
                  </button>

                  <div className="flex items-center gap-1 ml-auto">
                    <button
                      type="button"
                      onClick={() => {
                        onFeedback(card, 'already_watched');
                        onBack();
                      }}
                      data-testid="ai-curator-detail-seen"
                      className="inline-flex h-[34px] items-center gap-1.5 rounded-full px-3 text-[12px] font-medium text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                    >
                      <EyeOff className="h-3.5 w-3.5" strokeWidth={1.9} />
                      <span>{copy.alreadySeen}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onFeedback(card, 'not_interested');
                        onBack();
                      }}
                      data-testid="ai-curator-detail-dislike"
                      className="inline-flex h-[34px] items-center gap-1.5 rounded-full px-3 text-[12px] font-medium text-[var(--text-tertiary)] hover:bg-[var(--danger)]/10 hover:text-[var(--danger)] transition-colors cursor-pointer"
                    >
                      <ThumbsDown className="h-3.5 w-3.5" strokeWidth={1.9} />
                      <span>{copy.notInterested}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Body Sections */}
        <div className="px-5 pb-7 sm:px-7 space-y-6">
          {/* Why It Fits Callout */}
          <section
            aria-label={copy.whyTitle}
            className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 px-4 py-3.5 space-y-1.5"
          >
            <p className="text-[11.5px] font-semibold text-[var(--accent)]">
              {copy.whyTitle}
            </p>
            <p className="text-[14px] font-semibold text-[var(--text-primary)] leading-snug">
              {card.headline}
            </p>
            <p className="text-[13px] leading-[1.58] text-[var(--text-secondary)]">
              {card.whyItFits}
            </p>
            {card.connectedTo.length > 0 && (
              <p className="pt-1 text-[12px] text-[var(--text-tertiary)]">
                {copy.connectedLabel}:{' '}
                <span className="font-medium text-[var(--text-secondary)]">
                  {card.connectedTo.join(' · ')}
                </span>
              </p>
            )}
          </section>

          {/* Full Synopsis */}
          <section aria-label={copy.synopsisTitle} className="space-y-2">
            <h4 className="apple-display text-[15px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
              {copy.synopsisTitle}
            </h4>
            {loadingDetails && !synopsisText ? (
              <div aria-hidden="true" className="space-y-2 pt-1">
                <div className="replay-skeleton-shimmer h-3.5 w-full rounded" />
                <div className="replay-skeleton-shimmer h-3.5 w-11/12 rounded" />
                <div className="replay-skeleton-shimmer h-3.5 w-3/4 rounded" />
              </div>
            ) : (
              <p className="text-[13.5px] leading-[1.62] text-[var(--text-secondary)] whitespace-pre-line max-w-[74ch]">
                {synopsisText || copy.synopsisFallback}
              </p>
            )}
          </section>

          {/* Artwork & Gallery */}
          <section
            aria-label={copy.galleryTitle}
            data-testid="ai-curator-detail-gallery"
            className="space-y-3 border-t border-[var(--border-hairline)] pt-5"
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="apple-display inline-flex items-center gap-2 text-[15px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                <Images
                  className="h-4 w-4 text-[var(--text-tertiary)]"
                  strokeWidth={1.9}
                />
                <span>{copy.galleryTitle}</span>
              </h4>
              {galleryItems.length > 0 && !loadingDetails && (
                <span className="text-[12px] text-[var(--text-tertiary)] tabular-nums">
                  {galleryItems.length}
                </span>
              )}
            </div>

            {/* Inline Expanded Preview Stage */}
            <AnimatePresence initial={false}>
              {selectedGalleryItem && selectedGalleryIndex !== null && (
                <motion.div
                  key={selectedGalleryItem.url}
                  initial={
                    prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 6 }
                  }
                  animate={{ opacity: 1, y: 0 }}
                  exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                  transition={{ duration: 0.18, ease: APPLE_EASE }}
                  data-testid="ai-curator-gallery-stage"
                  className="relative overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]"
                >
                  <div className="flex max-h-[340px] w-full items-center justify-center bg-black/[0.04] dark:bg-black/35">
                    <img
                      src={selectedGalleryItem.url}
                      alt={selectedGalleryItem.label}
                      referrerPolicy="no-referrer"
                      className="max-h-[340px] w-auto max-w-full object-contain"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-3 border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]/92 px-3.5 py-2 text-[12px]">
                    <span className="truncate text-[var(--text-secondary)]">
                      {selectedGalleryItem.label}{' '}
                      <span className="text-[var(--text-tertiary)]">
                        · {selectedGalleryItem.sourceLabel}
                      </span>
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      {galleryItems.length > 1 && (
                        <>
                          <button
                            type="button"
                            aria-label={copy.prevImage}
                            onClick={() =>
                              setSelectedGalleryIndex((idx) =>
                                idx === null
                                  ? 0
                                  : (idx - 1 + galleryItems.length) %
                                    galleryItems.length
                              )
                            }
                            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            <ChevronLeft className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            aria-label={copy.nextImage}
                            onClick={() =>
                              setSelectedGalleryIndex((idx) =>
                                idx === null ? 0 : (idx + 1) % galleryItems.length
                              )
                            }
                            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            <ChevronRight className="h-4 w-4" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        aria-label={copy.closePreview}
                        onClick={() => setSelectedGalleryIndex(null)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Gallery Thumbnails or Calm Skeletons while Loading */}
            {loadingDetails && galleryItems.length <= 1 ? (
              <div
                aria-hidden="true"
                className="grid grid-cols-2 sm:grid-cols-3 gap-3"
              >
                {[0, 1, 2].map((slot) => (
                  <div
                    key={slot}
                    className="replay-skeleton-shimmer aspect-[16/9] rounded-[12px]"
                  />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {galleryItems.map((item, idx) => {
                  const isSelected = selectedGalleryIndex === idx;
                  return (
                    <button
                      key={item.url}
                      type="button"
                      onClick={() =>
                        setSelectedGalleryIndex((prev) =>
                          prev === idx ? null : idx
                        )
                      }
                      aria-label={`${item.label} (${item.sourceLabel})`}
                      className={cn(
                        'group relative aspect-[16/10] overflow-hidden rounded-[12px] bg-[var(--bg-subtle)] ring-1 transition-[transform,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer',
                        isSelected
                          ? 'ring-2 ring-[var(--accent)]'
                          : 'ring-[var(--cover-ring)] hover:scale-[1.015]'
                      )}
                    >
                      <img
                        src={item.url}
                        alt={item.label}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={() => markUrlFailed(item.url)}
                        className={cn(
                          'h-full w-full object-cover',
                          item.aspect === 'portrait' && 'object-top'
                        )}
                      />
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Main Cast Strip (when enriched from MyAnimeList + AniList) */}
          {castList.length > 0 && (
            <section
              aria-label={copy.castTitle}
              className="space-y-3 border-t border-[var(--border-hairline)] pt-5"
            >
              <h4 className="apple-display text-[15px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                {copy.castTitle}
              </h4>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-5 gap-y-3.5">
                {castList.map((char) => (
                  <div
                    key={char.id}
                    className="flex items-center gap-3 py-1"
                  >
                    <div className="h-11 w-11 shrink-0 overflow-hidden rounded-full bg-[var(--bg-subtle)] ring-1 ring-[var(--cover-ring)]">
                      {char.imageUrl && !failedUrls[char.imageUrl] ? (
                        <img
                          src={char.imageUrl}
                          alt={char.name}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          onError={() => {
                            if (char.imageUrl) markUrlFailed(char.imageUrl);
                          }}
                          className="h-full w-full object-cover object-top"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-[11px] font-semibold text-[var(--text-tertiary)]">
                          {char.name.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-[12.5px] font-semibold text-[var(--text-primary)]">
                        {char.name}
                      </p>
                      {char.voiceActor?.name && (
                        <p className="truncate text-[11.5px] text-[var(--text-tertiary)]">
                          {char.voiceActor.name}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </motion.div>
  );
}

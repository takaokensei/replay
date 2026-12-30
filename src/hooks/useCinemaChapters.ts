import { useCallback, useEffect, useMemo, useState } from 'react';
import { buildApiUrl } from '@/src/lib/api';
import {
  addCustomChapterMark,
  buildEpisodeChapters,
  findNextChapter,
  findPreviousChapter,
  getActiveChapter,
  getSkippableChapter,
  isVerifiedChapter,
  loadCustomChapterMarks,
  removeCustomChapterMark,
  type AniSkipSegment,
  type CinemaChapter,
  type CustomChapterMark,
  type RawContainerChapter,
} from '@/src/lib/cinema-pro';
import {
  SKIP_INTRO_SECONDS,
  shouldShowSkipIntro,
  formatVideoTime,
} from '@/src/lib/player-utils';
import type { AppLocale } from '@/src/lib/i18n';

interface UseCinemaChaptersOptions {
  open: boolean;
  episodeId: string | null;
  episodeNumber: number | null;
  episodeResumeKey: string;
  animeTitle: string;
  malId?: number | null;
  probedChapters: RawContainerChapter[];
  duration: number;
  currentTime: number;
  hoverTime: number | null;
  locale: AppLocale;
  hasNextEpisode: boolean;
  seekToTime: (seconds: number) => void;
  seekBy: (deltaSeconds: number, label?: string, side?: 'left' | 'right') => void;
  playNextEpisode: () => void;
  showTransientFeedback: (
    label: string,
    options?: {
      kind?: 'volume' | 'muted' | 'speed' | 'subtitles' | 'hide' | 'info';
      meterPercent?: number;
    }
  ) => void;
  revealOsd: () => void;
  onDismissFallbackIntro: () => void;
}

export interface CinemaChaptersState {
  chapters: CinemaChapter[];
  activeChapter: CinemaChapter | null;
  verifiedActiveChapter: CinemaChapter | null;
  hoverChapter: CinemaChapter | null;
  verifiedHoverChapter: CinemaChapter | null;
  skippableChapter: CinemaChapter | null;
  customChapterMarks: CustomChapterMark[];
  dismissSkippableChapter: () => void;
  handleJumpRelativeChapter: (direction: -1 | 1) => void;
  handleBookmarkCurrentMoment: (customTitle?: string) => void;
  handleDeleteCustomChapter: (chapterId: string) => void;
  handleSkipActiveChapter: () => void;
}

/**
 * Encapsulates Cinema Player chapter composition (container chapters + AniSkip
 * v2 segments + user bookmarks), AniSkip fetching, and chapter/skip actions.
 */
export function useCinemaChapters({
  open,
  episodeId,
  episodeNumber,
  episodeResumeKey,
  animeTitle,
  malId,
  probedChapters,
  duration,
  currentTime,
  hoverTime,
  locale,
  hasNextEpisode,
  seekToTime,
  seekBy,
  playNextEpisode,
  showTransientFeedback,
  revealOsd,
  onDismissFallbackIntro,
}: UseCinemaChaptersOptions): CinemaChaptersState {
  const [customChapterMarks, setCustomChapterMarks] = useState<CustomChapterMark[]>([]);
  const [aniSkipSegments, setAniSkipSegments] = useState<AniSkipSegment[]>([]);
  const [dismissedSkipChapterIds, setDismissedSkipChapterIds] = useState<string[]>([]);

  // Reset per-episode chapter bookmarks, skip dismissals, and AniSkip segments on episode change
  useEffect(() => {
    if (!open || !episodeId) return;
    setDismissedSkipChapterIds([]);
    setCustomChapterMarks(loadCustomChapterMarks(episodeResumeKey));
    setAniSkipSegments([]);
  }, [open, episodeId, episodeResumeKey]);

  const chapters = useMemo(
    () =>
      buildEpisodeChapters(duration, locale, {
        customMarks: customChapterMarks,
        rawChapters: probedChapters,
        skipSegments: aniSkipSegments,
      }).filter((chapter) => chapter.source !== 'estimated'),
    [duration, locale, customChapterMarks, probedChapters, aniSkipSegments]
  );

  const activeChapter = useMemo(
    () => getActiveChapter(chapters, currentTime),
    [chapters, currentTime]
  );

  const verifiedActiveChapter = useMemo(
    () => (isVerifiedChapter(activeChapter) ? activeChapter : null),
    [activeChapter]
  );

  const hoverChapter = useMemo(
    () => (hoverTime !== null ? getActiveChapter(chapters, hoverTime) : null),
    [chapters, hoverTime]
  );

  const verifiedHoverChapter = useMemo(
    () => (isVerifiedChapter(hoverChapter) ? hoverChapter : null),
    [hoverChapter]
  );

  const skippableChapter = useMemo(() => {
    const candidate = getSkippableChapter(
      chapters,
      currentTime,
      dismissedSkipChapterIds
    );
    return isVerifiedChapter(candidate) ? candidate : null;
  }, [chapters, currentTime, dismissedSkipChapterIds]);

  const hasDuration = duration > 0;

  // Fetch verified crowdsourced OP / ED / Recap chapter timestamps via AniSkip v2
  useEffect(() => {
    if (!open || !episodeId || !episodeNumber || episodeNumber <= 0) return;

    const controller = new AbortController();
    const params = new URLSearchParams({
      episode: String(episodeNumber),
    });
    if (malId && Number.isInteger(malId) && malId > 0) {
      params.set('malId', String(malId));
    }
    if (animeTitle.trim()) {
      params.set('title', animeTitle.trim());
    }
    if (Number.isFinite(duration) && duration >= 60) {
      params.set('duration', String(Math.round(duration)));
    }

    void fetch(buildApiUrl(`/api/anime/skip-times?${params.toString()}`), {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { segments?: AniSkipSegment[] } | null) => {
        if (controller.signal.aborted) return;
        if (data && Array.isArray(data.segments) && data.segments.length > 0) {
          setAniSkipSegments(data.segments);
        }
      })
      .catch(() => {
        // Ignore network/abort errors — container chapters or fallback remain available
      });

    return () => controller.abort();
  }, [open, episodeId, episodeNumber, malId, animeTitle, hasDuration]);

  const dismissSkippableChapter = useCallback(() => {
    if (skippableChapter) {
      setDismissedSkipChapterIds((prev) =>
        prev.includes(skippableChapter.id) ? prev : [...prev, skippableChapter.id]
      );
    } else {
      onDismissFallbackIntro();
    }
  }, [onDismissFallbackIntro, skippableChapter]);

  const handleJumpRelativeChapter = useCallback(
    (direction: -1 | 1) => {
      if (chapters.length === 0) return;
      const target =
        direction === 1
          ? findNextChapter(chapters, currentTime)
          : findPreviousChapter(chapters, currentTime);
      if (!target) return;
      seekToTime(target.startSeconds);
      showTransientFeedback(`${target.title} · ${formatVideoTime(target.startSeconds)}`);
      revealOsd();
    },
    [chapters, currentTime, revealOsd, seekToTime, showTransientFeedback]
  );

  const handleBookmarkCurrentMoment = useCallback(
    (customTitle?: string) => {
      if (!episodeResumeKey || duration <= 0) return;
      const defaultTitle =
        locale === 'pt-BR'
          ? `Cena ${formatVideoTime(currentTime)}`
          : locale === 'ja'
            ? `シーン ${formatVideoTime(currentTime)}`
            : `Scene ${formatVideoTime(currentTime)}`;
      const finalTitle = customTitle?.trim() || defaultTitle;
      const updated = addCustomChapterMark(
        episodeResumeKey,
        currentTime,
        finalTitle
      );
      setCustomChapterMarks(updated);
      showTransientFeedback(
        locale === 'pt-BR'
          ? `Marcado · ${finalTitle}`
          : locale === 'ja'
            ? `保存 · ${finalTitle}`
            : `Bookmarked · ${finalTitle}`
      );
      revealOsd();
    },
    [currentTime, duration, episodeResumeKey, locale, revealOsd, showTransientFeedback]
  );

  const handleDeleteCustomChapter = useCallback(
    (chapterId: string) => {
      if (!episodeResumeKey) return;
      const updated = removeCustomChapterMark(episodeResumeKey, chapterId);
      setCustomChapterMarks(updated);
    },
    [episodeResumeKey]
  );

  const handleSkipActiveChapter = useCallback(() => {
    if (skippableChapter) {
      setDismissedSkipChapterIds((prev) =>
        prev.includes(skippableChapter.id) ? prev : [...prev, skippableChapter.id]
      );
      if (
        skippableChapter.kind === 'outro' &&
        duration > 0 &&
        skippableChapter.endSeconds >= duration - 5 &&
        hasNextEpisode
      ) {
        playNextEpisode();
        return;
      }
      seekToTime(skippableChapter.endSeconds);
      showTransientFeedback(
        skippableChapter.kind === 'outro'
          ? locale === 'pt-BR'
            ? 'Encerramento pulado'
            : locale === 'ja'
              ? 'エンディングをスキップ'
              : 'Skipped Ending'
          : locale === 'pt-BR'
            ? 'Abertura pulada'
            : locale === 'ja'
              ? 'オープニングをスキップ'
              : 'Skipped Opening'
      );
      revealOsd();
      return;
    }
    // The keyboard shortcut must respect the same window as the estimated skip button.
    if (chapters.length > 0 || !shouldShowSkipIntro(currentTime, duration)) return;
    onDismissFallbackIntro();
    seekToTime(SKIP_INTRO_SECONDS);
  }, [
    chapters.length,
    duration,
    hasNextEpisode,
    locale,
    onDismissFallbackIntro,
    playNextEpisode,
    revealOsd,
    currentTime,
    seekToTime,
    showTransientFeedback,
    skippableChapter,
  ]);

  return {
    chapters,
    activeChapter,
    verifiedActiveChapter,
    hoverChapter,
    verifiedHoverChapter,
    skippableChapter,
    customChapterMarks,
    dismissSkippableChapter,
    handleJumpRelativeChapter,
    handleBookmarkCurrentMoment,
    handleDeleteCustomChapter,
    handleSkipActiveChapter,
  };
}

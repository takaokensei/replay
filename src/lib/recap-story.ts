import {
  getItemMediaType,
  type GameItem,
  type MediaType,
} from '@/src/lib/games-logic';
import {
  normalizeIsoDate,
  resolveVerifiedCompletionDate,
  type CompletionDateMap,
} from '@/src/lib/completion-dates';
import {
  buildReplayRecap,
  type RecapMediaScope,
  type RecapPeriod,
  type ReplayRecapData,
} from '@/src/lib/activity-recap';
import type { AppLocale } from '@/src/lib/i18n';
import {
  computeRecapGenreShare,
  computeRecapPersona,
  computeRecapSeasonalEras,
  computeRecapTopRanked,
  type RecapGenreShare,
  type RecapPersonaProfile,
  type RecapRankedHighlight,
  type RecapSeasonalEra,
} from '@/src/lib/recap-insights';

export type StoryHighlightReason =
  | 'year_opener'
  | 'fastest_binge'
  | 'top_favorite'
  | 'season_highlight'
  | 'year_closer';

export type RecapStorySceneKind =
  | 'intro'
  | 'milestone'
  | 'eras'
  | 'top_list'
  | 'persona'
  | 'rhythm'
  | 'finale';

export type RecapVideoFormat = 'landscape' | 'vertical';

export const RECAP_LENGTH_PRESETS = [5, 10, 20] as const;
export type RecapLengthLimit = number | 'all';

export const MAX_RECAP_ALL_HIGHLIGHTS = 120;

export interface StoryHighlightMetrics {
  itemId: number;
  title: string;
  developer: string;
  genre: string;
  mediaType: MediaType;
  malId: number | null;
  coverUrl: string | null;
  accentTone: string;
  releaseYear: number;
  rating: number | null;
  isFavorite: boolean;
  episodesWatched: number;
  totalEpisodes: number | null;
  hoursInPeriod: number;
  sessionsCount: number;
  completedInPeriod: boolean;
  anchorDate: string | null; // YYYY-MM-DD (real date for chronological order)
  monthIndex: number | null; // 0..11
  bingeSpanDays: number | null;
  episodesPerDay: number | null;
  isFastBinge: boolean;
  passionScore: number;
}

export interface RecapStoryThemeTrack {
  type: 'OP' | 'ED';
  title: string;
  artist: string;
  rawText: string;
  previewUrl: string | null;
  artworkUrl: string | null;
  appleMusicUrl: string | null;
}

export interface RecapStoryMediaAsset {
  itemId: number;
  malId: number | null;
  bannerUrl: string | null;
  coverUrl: string | null;
  stills: string[];
  opening: RecapStoryThemeTrack | null;
  ending: RecapStoryThemeTrack | null;
}

export interface RecapStoryScene {
  id: string;
  index: number;
  kind: RecapStorySceneKind;
  startMs: number;
  durationMs: number;
  endMs: number;
  kicker: string;
  headline: string;
  subline: string;
  monthLabel: string | null;
  reason?: StoryHighlightReason;
  preferredThemeType?: 'OP' | 'ED';
  highlight?: StoryHighlightMetrics;
}

export interface RecapStoryTimeline {
  period: RecapPeriod;
  periodLabel: string;
  mediaScope: RecapMediaScope;
  profileName: string;
  sourceMode: 'dated_period' | 'library_fallback' | 'empty';
  totalDurationMs: number;
  recap: ReplayRecapData;
  highlights: StoryHighlightMetrics[];
  persona: RecapPersonaProfile;
  seasonalEras: RecapSeasonalEra[];
  topRanked: RecapRankedHighlight[];
  genreShares: RecapGenreShare[];
  scenes: RecapStoryScene[];
}

export interface RecapExportVideoProfile {
  width: number;
  height: number;
  scale: number;
  fps: number;
  videoBitsPerSecond: number;
  audioBitsPerSecond: number;
}

export function extractMalIdFromExternalId(externalId?: string | null): number | null {
  if (!externalId) return null;
  const match = /^mal:(\d+)$/i.exec(externalId.trim());
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function parseUtcDayMs(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

function formatMonthName(monthIndex: number, locale: AppLocale): string {
  const raw = new Intl.DateTimeFormat(locale, {
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(2026, monthIndex, 15)));
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

/** Virtual layout coordinate dimensions used consistently by the canvas renderer. */
export function getRecapVideoDimensions(format: RecapVideoFormat): {
  width: number;
  height: number;
} {
  return format === 'vertical'
    ? { width: 1080, height: 1920 }
    : { width: 1920, height: 1080 };
}

/**
 * Computes crisp HD export dimensions (1280×720 / 720×1280) and adaptive bitrate
 * targeting ~9–11 MB regardless of whether the user picks 5, 8, 12, or 15 titles,
 * while encoding dramatically faster than 1080p.
 */
export function computeRecapExportProfile(
  totalDurationMs: number,
  format: RecapVideoFormat
): RecapExportVideoProfile {
  const scale = 2 / 3;
  const virtual = getRecapVideoDimensions(format);
  const width = Math.round((virtual.width * scale) / 2) * 2; // even H.264 dimension (1280 or 720)
  const height = Math.round((virtual.height * scale) / 2) * 2; // even H.264 dimension (720 or 1280)
  const fps = 24;
  const durationSec = Math.max(8, totalDurationMs / 1000);
  const audioBitsPerSecond = 128_000;
  // Target ~10 MB for concise recaps while preserving crisp 720p quality floor for multi-minute films
  const targetTotalBits = 10.2 * 1024 * 1024 * 8;
  const rawVideoBps = Math.round(targetTotalBits / durationSec) - audioBitsPerSecond;
  const videoBitsPerSecond = Math.max(1_250_000, Math.min(3_200_000, rawVideoBps));

  return {
    width,
    height,
    scale,
    fps,
    videoBitsPerSecond,
    audioBitsPerSecond,
  };
}

/**
 * Generous musical chapter pacing (~12s per highlight) so each opening/ending
 * chorus has room to breathe; viewers can skip ahead anytime with arrow keys or Next.
 */
export function computeMilestoneDurationMs(highlightCount: number): number {
  if (highlightCount <= 8) return 12_500;
  if (highlightCount <= 20) return 12_000;
  return 11_000;
}

/**
 * Counts how many candidate titles are available for the selected Recap period
 * and media scope, driving the concise variable "Todos (N)" control.
 */
export function countRecapCandidateHighlights(
  items: readonly GameItem[],
  options: {
    period?: RecapPeriod;
    mediaScope?: RecapMediaScope;
    completionDates?: Readonly<CompletionDateMap>;
  } = {}
): { totalAvailable: number; isFallback: boolean } {
  const currentYear = new Date().getUTCFullYear();
  const period: RecapPeriod = options.period ?? currentYear;
  const mediaScope: RecapMediaScope = options.mediaScope ?? 'all';
  const completionDates = options.completionDates ?? {};
  const isYearScoped = typeof period === 'number';

  const scopedItems = items.filter((item) =>
    mediaScope === 'all' ? true : getItemMediaType(item) === mediaScope
  );
  const evaluated = scopedItems.map((item) =>
    evaluateStoryHighlight(item, { period, completionDates })
  );
  const datedPool = evaluated.filter(
    (h) => !isYearScoped || h.anchorDate !== null || h.completedInPeriod || h.sessionsCount > 0
  );
  if (datedPool.length > 0) {
    return {
      totalAvailable: Math.min(MAX_RECAP_ALL_HIGHLIGHTS, datedPool.length),
      isFallback: false,
    };
  }
  return {
    totalAvailable: Math.min(MAX_RECAP_ALL_HIGHLIGHTS, evaluated.length),
    isFallback: evaluated.length > 0,
  };
}

/**
 * Computes concise, adaptive Recap length choices for the control bar:
 * shows only numeric presets strictly below `totalAvailable`, followed by `'all'`.
 */
export function getRecapLengthOptions(totalAvailable: number): RecapLengthLimit[] {
  if (totalAvailable <= 5) {
    return ['all'];
  }
  const presets = RECAP_LENGTH_PRESETS.filter((n) => n < totalAvailable);
  return [...presets, 'all'];
}

/**
 * Evaluates passion & binge velocity for an item in the requested period.
 * Deliberately weights high ratings, favorites, and rapid binge completions
 * far above raw episode counts so a 12-ep 5★ favorite devoured in 2 days
 * outranks a casually watched 300-ep show.
 */
export function evaluateStoryHighlight(
  item: GameItem,
  options: {
    period: RecapPeriod;
    completionDates: Readonly<CompletionDateMap>;
  }
): StoryHighlightMetrics {
  const { period, completionDates } = options;
  const isYearScoped = typeof period === 'number';
  const mediaType = getItemMediaType(item);
  const verifiedCompletion = resolveVerifiedCompletionDate(item, completionDates);
  const completedYear = verifiedCompletion ? Number(verifiedCompletion.slice(0, 4)) : null;
  const completedInPeriod = isYearScoped
    ? completedYear === period
    : item.status === 'completed';

  const periodSessionDates: string[] = [];
  let hoursInPeriod = 0;
  let sessionsCount = 0;

  if (Array.isArray(item.sessions)) {
    for (const s of item.sessions) {
      const dk = normalizeIsoDate(s.date);
      if (!dk) continue;
      const yr = Number(dk.slice(0, 4));
      if (!isYearScoped || yr === period) {
        periodSessionDates.push(dk);
        sessionsCount += 1;
        if (typeof s.hours === 'number' && Number.isFinite(s.hours) && s.hours > 0) {
          hoursInPeriod += s.hours;
        }
      }
    }
  }

  periodSessionDates.sort();
  const earliestSession = periodSessionDates[0] ?? null;
  const latestSession =
    periodSessionDates.length > 0
      ? periodSessionDates[periodSessionDates.length - 1]
      : null;

  // Determine chronological anchor date within the period
  const anchorDate =
    (completedInPeriod && verifiedCompletion) ||
    latestSession ||
    earliestSession ||
    null;

  const monthIndex = anchorDate
    ? Math.max(0, Math.min(11, Number(anchorDate.slice(5, 7)) - 1))
    : null;

  // Estimate binge span in days using real session bounds (or createdAt -> completedAt when both are in same period)
  let bingeSpanDays: number | null = null;
  const createdDate = normalizeIsoDate(item.createdAt);
  const endDateForSpan =
    (completedInPeriod && verifiedCompletion) || latestSession || null;
  const startDateForSpan =
    earliestSession ||
    (createdDate &&
    endDateForSpan &&
    createdDate <= endDateForSpan &&
    (!isYearScoped || Number(createdDate.slice(0, 4)) === period)
      ? createdDate
      : null);

  if (startDateForSpan && endDateForSpan) {
    const diffDays = Math.round(
      (parseUtcDayMs(endDateForSpan) - parseUtcDayMs(startDateForSpan)) / 86_400_000
    );
    if (diffDays >= 0 && diffDays <= 365) {
      bingeSpanDays = diffDays + 1; // inclusive calendar days (same day = 1 day)
    }
  }

  const episodesWatched =
    mediaType === 'anime' ? Math.max(0, item.episodesWatched ?? 0) : 0;
  const effectiveHours =
    hoursInPeriod > 0
      ? Math.round(hoursInPeriod * 10) / 10
      : completedInPeriod
        ? Math.max(0, item.hoursPlayed ?? 0)
        : 0;

  let episodesPerDay: number | null = null;
  let isFastBinge = false;

  const hasMultiDayStartEvidence =
    periodSessionDates.length >= 2 ||
    (startDateForSpan !== null &&
      endDateForSpan !== null &&
      startDateForSpan < endDateForSpan);

  if (mediaType === 'anime' && episodesWatched >= 6 && bingeSpanDays !== null) {
    const spanIsReliable =
      hasMultiDayStartEvidence || (bingeSpanDays === 1 && episodesWatched <= 16);
    if (spanIsReliable) {
      episodesPerDay = Math.round((episodesWatched / bingeSpanDays) * 10) / 10;
      if (episodesPerDay >= 4 || (episodesWatched >= 10 && bingeSpanDays <= 3)) {
        isFastBinge = true;
      }
    }
  } else if (mediaType === 'game' && effectiveHours >= 10 && bingeSpanDays !== null) {
    const hoursPerDay = effectiveHours / bingeSpanDays;
    if (
      (hasMultiDayStartEvidence && hoursPerDay >= 3.2) ||
      (sessionsCount >= 3 && effectiveHours / sessionsCount >= 3)
    ) {
      isFastBinge = true;
    }
  }

  // Passion-first score: ratings + favorites + binge velocity + completion + logarithmic depth
  const ratingScore =
    typeof item.rating === 'number' && item.rating > 0
      ? item.rating >= 5
        ? 44
        : item.rating >= 4
          ? 28
          : item.rating >= 3
            ? 14
            : 4
      : 0;
  const favoriteScore = item.isFavorite ? 26 : 0;
  const completionScore = completedInPeriod ? 14 : 0;
  const bingeBonus = isFastBinge
    ? Math.min(30, 18 + Math.round((episodesPerDay ?? 4) * 1.6))
    : 0;
  const depthScore =
    mediaType === 'anime'
      ? Math.min(16, Math.log2(episodesWatched + 1) * 2.8)
      : Math.min(18, Math.log2(effectiveHours + 1) * 3.1);
  const activityBonus = Math.min(10, sessionsCount * 2);

  const passionScore =
    Math.round(
      (ratingScore +
        favoriteScore +
        completionScore +
        bingeBonus +
        depthScore +
        activityBonus) *
        10
    ) / 10;

  return {
    itemId: item.id,
    title: item.title,
    developer: item.developer,
    genre: item.genre,
    mediaType,
    malId: extractMalIdFromExternalId(item.externalId),
    coverUrl: item.coverUrl,
    accentTone: item.accentTone,
    releaseYear: item.releaseYear,
    rating: item.rating,
    isFavorite: item.isFavorite,
    episodesWatched,
    totalEpisodes: item.totalEpisodes ?? null,
    hoursInPeriod: effectiveHours,
    sessionsCount,
    completedInPeriod,
    anchorDate,
    monthIndex,
    bingeSpanDays,
    episodesPerDay,
    isFastBinge,
    passionScore,
  };
}

function buildHighlightCaption(
  h: StoryHighlightMetrics,
  reason: StoryHighlightReason,
  locale: AppLocale
): { kicker: string; subline: string } {
  const monthLabel =
    h.monthIndex !== null ? formatMonthName(h.monthIndex, locale) : null;

  const bits: string[] = [];
  if (typeof h.rating === 'number' && h.rating > 0) {
    bits.push(`${h.rating}★`);
  }
  if (h.isFastBinge && h.bingeSpanDays !== null) {
    if (h.mediaType === 'anime' && h.episodesWatched > 0) {
      bits.push(
        locale === 'en'
          ? `${h.episodesWatched} eps in ${h.bingeSpanDays}d`
          : locale === 'ja'
            ? `${h.bingeSpanDays}日で${h.episodesWatched}話完走`
            : `${h.episodesWatched} eps em ${h.bingeSpanDays} ${h.bingeSpanDays === 1 ? 'dia' : 'dias'}`
      );
    } else if (h.hoursInPeriod > 0) {
      bits.push(
        locale === 'en'
          ? `${h.hoursInPeriod}h in ${h.bingeSpanDays}d`
          : locale === 'ja'
            ? `${h.bingeSpanDays}日で${h.hoursInPeriod}時間`
            : `${h.hoursInPeriod}h em ${h.bingeSpanDays}d`
      );
    }
  } else if (h.mediaType === 'anime' && h.episodesWatched > 0) {
    bits.push(locale === 'ja' ? `${h.episodesWatched}話` : `${h.episodesWatched} eps`);
  } else if (h.hoursInPeriod > 0) {
    bits.push(`${h.hoursInPeriod} h`);
  }
  if (h.developer) {
    bits.push(h.developer);
  }

  const subline = bits.join(' · ');

  if (locale === 'en') {
    const kickerByReason: Record<StoryHighlightReason, string> = {
      year_opener: monthLabel ? `Opening the year · ${monthLabel}` : 'Opening chapter',
      fastest_binge: 'Fastest binge',
      top_favorite: 'Standout masterpiece',
      season_highlight: monthLabel ? `${monthLabel} highlight` : 'Year highlight',
      year_closer: monthLabel ? `Closing the year · ${monthLabel}` : 'Closing highlight',
    };
    return { kicker: kickerByReason[reason], subline };
  }

  if (locale === 'ja') {
    const kickerByReason: Record<StoryHighlightReason, string> = {
      year_opener: monthLabel ? `一年の始まり · ${monthLabel}` : '最初のハイライト',
      fastest_binge: '一気見ハイライト',
      top_favorite: '今年の最高評価',
      season_highlight: monthLabel ? `${monthLabel}のハイライト` : '注目の作品',
      year_closer: monthLabel ? `一年の締めくくり · ${monthLabel}` : 'フィナーレ作品',
    };
    return { kicker: kickerByReason[reason], subline };
  }

  const kickerByReason: Record<StoryHighlightReason, string> = {
    year_opener: monthLabel ? `Início do ano · ${monthLabel}` : 'Abertura do ano',
    fastest_binge: 'Maratona relâmpago',
    top_favorite: 'Obra-prima do ano',
    season_highlight: monthLabel ? `Destaque de ${monthLabel}` : 'Destaque do ano',
    year_closer: monthLabel ? `Fechando o ano · ${monthLabel}` : 'Encerramento do ano',
  };
  return { kicker: kickerByReason[reason], subline };
}

/**
 * Builds the full Apple Photos Memories / Apple Music Replay–inspired chronological
 * storyboard timeline for the animated video montage and interactive film player.
 * Supports variable highlight counts (3..15) with adaptive musical pacing.
 */
export function buildRecapStoryTimeline(
  items: readonly GameItem[],
  options: {
    period?: RecapPeriod;
    mediaScope?: RecapMediaScope;
    completionDates?: Readonly<CompletionDateMap>;
    profileName?: string;
    locale?: AppLocale;
    translateGenre?: (genre: string) => string;
    maxHighlights?: RecapLengthLimit;
  } = {}
): RecapStoryTimeline {
  const currentYear = new Date().getUTCFullYear();
  const period: RecapPeriod = options.period ?? currentYear;
  const mediaScope: RecapMediaScope = options.mediaScope ?? 'all';
  const completionDates = options.completionDates ?? {};
  const profileName = options.profileName?.trim() || 'REPLAY';
  const locale: AppLocale = options.locale ?? 'pt-BR';
  const maxHighlights =
    options.maxHighlights === 'all'
      ? MAX_RECAP_ALL_HIGHLIGHTS
      : Math.max(3, Math.min(MAX_RECAP_ALL_HIGHLIGHTS, options.maxHighlights ?? 10));

  const recap = buildReplayRecap(items, {
    period,
    mediaScope,
    completionDates,
    locale,
    translateGenre: options.translateGenre,
  });

  const scopedItems = items.filter((item) =>
    mediaScope === 'all' ? true : getItemMediaType(item) === mediaScope
  );

  const evaluated = scopedItems.map((item) =>
    evaluateStoryHighlight(item, { period, completionDates })
  );

  const isYearScoped = typeof period === 'number';
  const datedPool = evaluated.filter(
    (h) => !isYearScoped || h.anchorDate !== null || h.completedInPeriod || h.sessionsCount > 0
  );

  let sourceMode: RecapStoryTimeline['sourceMode'] = 'dated_period';
  let selectionPool = datedPool;
  if (selectionPool.length === 0 && evaluated.length > 0) {
    sourceMode = 'library_fallback';
    selectionPool = evaluated;
  } else if (selectionPool.length === 0) {
    sourceMode = 'empty';
  }

  // Pick top standout highlights by passionScore (ensuring fastest binge & #1 favorite are included)
  const rankedByPassion = [...selectionPool].sort(
    (a, b) =>
      b.passionScore - a.passionScore ||
      (b.rating ?? 0) - (a.rating ?? 0) ||
      a.title.localeCompare(b.title)
  );

  const chosen: StoryHighlightMetrics[] = [];
  const chosenIds = new Set<number>();

  const addHighlight = (entry: StoryHighlightMetrics | undefined) => {
    if (!entry || chosenIds.has(entry.itemId) || chosen.length >= maxHighlights) return;
    chosenIds.add(entry.itemId);
    chosen.push(entry);
  };

  // 1. Absolute #1 passion / highest-rated masterpiece
  addHighlight(rankedByPassion[0]);

  // 2. Fastest binge champion (if distinct)
  const bingeChamp = [...selectionPool]
    .filter((h) => h.isFastBinge)
    .sort(
      (a, b) =>
        (b.episodesPerDay ?? 0) - (a.episodesPerDay ?? 0) ||
        b.passionScore - a.passionScore
    )[0];
  addHighlight(bingeChamp);

  // 3. Spread across remaining top-passion titles (preferring distinct months when available)
  const usedMonths = new Set<number>(
    chosen.map((h) => h.monthIndex).filter((m): m is number => m !== null)
  );
  for (const candidate of rankedByPassion) {
    if (chosen.length >= maxHighlights) break;
    if (chosenIds.has(candidate.itemId)) continue;
    if (candidate.monthIndex !== null && !usedMonths.has(candidate.monthIndex)) {
      usedMonths.add(candidate.monthIndex);
      addHighlight(candidate);
    }
  }
  for (const candidate of rankedByPassion) {
    if (chosen.length >= maxHighlights) break;
    addHighlight(candidate);
  }

  // Order chosen highlights chronologically from beginning of the year -> end of the year
  const highlights = [...chosen].sort((a, b) => {
    if (a.anchorDate && b.anchorDate) {
      return a.anchorDate.localeCompare(b.anchorDate) || b.passionScore - a.passionScore;
    }
    if (a.anchorDate && !b.anchorDate) return -1;
    if (!a.anchorDate && b.anchorDate) return 1;
    return b.passionScore - a.passionScore;
  });

  // Identify canonical roles among the chronologically ordered highlights
  const topPassionId = rankedByPassion[0]?.itemId ?? null;
  const fastestBingeId = bingeChamp?.itemId ?? null;

  const scenes: RecapStoryScene[] = [];
  let cursorMs = 0;

  const pushScene = (
    scene: Omit<RecapStoryScene, 'index' | 'startMs' | 'endMs'>
  ) => {
    const startMs = cursorMs;
    const endMs = startMs + scene.durationMs;
    scenes.push({
      ...scene,
      index: scenes.length,
      startMs,
      endMs,
    });
    cursorMs = endMs;
  };

  // Scene 0: Intro Title Card
  const introHeadline =
    locale === 'en'
      ? `Your ${recap.periodLabel} in motion`
      : locale === 'ja'
        ? `${recap.periodLabel}のハイライト`
        : `Seu ${recap.periodLabel} em movimento`;

  const introSubline =
    recap.episodesWatched > 0 && recap.completedCount > 0
      ? locale === 'en'
        ? `${recap.completedCount} completed · ${recap.episodesWatched} episodes · ${profileName}`
        : locale === 'ja'
          ? `${recap.completedCount}本完了 · ${recap.episodesWatched}話視聴 · ${profileName}`
          : `${recap.completedCount} concluídos · ${recap.episodesWatched} episódios · ${profileName}`
      : recap.episodesWatched > 0
        ? locale === 'en'
          ? `${recap.episodesWatched} episodes · ${profileName}`
          : locale === 'ja'
            ? `${recap.episodesWatched}話視聴 · ${profileName}`
            : `${recap.episodesWatched} episódios · ${profileName}`
        : recap.totalHours > 0
          ? `${recap.totalHours.toLocaleString(locale)} h · ${profileName}`
          : profileName;

  pushScene({
    id: 'intro',
    kind: 'intro',
    durationMs: 4200,
    kicker: `REPLAY · ${recap.periodLabel}`,
    headline: introHeadline,
    subline: introSubline,
    monthLabel: null,
    preferredThemeType: 'OP',
    highlight: highlights[0],
  });

  // Scenes 1..N: Chronological Highlights (Jan -> Dec) with adaptive pacing
  const milestoneDurationMs = computeMilestoneDurationMs(highlights.length);
  highlights.forEach((h, idx) => {
    let reason: StoryHighlightReason = 'season_highlight';
    if (h.itemId === fastestBingeId) {
      reason = 'fastest_binge';
    } else if (h.itemId === topPassionId) {
      reason = 'top_favorite';
    } else if (idx === 0 && highlights.length >= 2) {
      reason = 'year_opener';
    } else if (idx === highlights.length - 1 && highlights.length >= 3) {
      reason = 'year_closer';
    }

    const { kicker, subline } = buildHighlightCaption(h, reason, locale);
    const preferredThemeType: 'OP' | 'ED' =
      reason === 'year_closer' || (idx > 0 && idx % 2 === 1 && reason !== 'fastest_binge')
        ? 'ED'
        : 'OP';

    pushScene({
      id: `milestone-${h.itemId}`,
      kind: 'milestone',
      durationMs: milestoneDurationMs,
      kicker,
      headline: h.title,
      subline,
      monthLabel: h.monthIndex !== null ? formatMonthName(h.monthIndex, locale) : null,
      reason,
      preferredThemeType,
      highlight: h,
    });
  });

  // Compute YouTube-Recap-inspired analytical keepsake layers from full period pool
  const insightPool = selectionPool.length > 0 ? selectionPool : highlights;
  const translateGenreFn = options.translateGenre ?? ((g: string) => g);
  const persona = computeRecapPersona(recap, insightPool, locale, translateGenreFn);
  const seasonalEras = computeRecapSeasonalEras(insightPool, locale, translateGenreFn);
  const topRanked = computeRecapTopRanked(insightPool, locale, 5);
  const genreShares = computeRecapGenreShare(insightPool, translateGenreFn);

  // Seasonal Eras Chapter (when user has dated highlights across >= 2 quarters)
  const activeEras = seasonalEras.filter((era) => era.featured !== null);
  if (activeEras.length >= 2) {
    const erasKicker =
      locale === 'en'
        ? 'Seasonal eras'
        : locale === 'ja'
          ? '季節ごとの軌跡'
          : 'Fases do ano';
    const erasHeadline =
      locale === 'en'
        ? `${activeEras.length} distinct chapters of ${recap.periodLabel}`
        : locale === 'ja'
          ? `${recap.periodLabel}を彩った${activeEras.length}つの季節`
          : `Suas ${activeEras.length} fases em ${recap.periodLabel}`;
    const erasSubline = activeEras
      .map((era) => `${era.monthRange}: ${era.featured?.title ?? era.label}`)
      .slice(0, 2)
      .join(' · ');

    pushScene({
      id: 'eras',
      kind: 'eras',
      durationMs: 7500,
      kicker: erasKicker,
      headline: erasHeadline,
      subline: erasSubline,
      monthLabel: null,
      preferredThemeType: 'OP',
      highlight: activeEras[0]?.featured ?? highlights[0],
    });
  }

  // Top 5 Ranked Countdown Chapter (when >= 3 standout highlights exist)
  if (topRanked.length >= 3) {
    const topCount = topRanked.length;
    const topKicker =
      locale === 'en'
        ? `Top ${topCount} · ${recap.periodLabel}`
        : locale === 'ja'
          ? `ベスト ${topCount} · ${recap.periodLabel}`
          : `Top ${topCount} · ${recap.periodLabel}`;
    const topHeadline =
      locale === 'en'
        ? `Your Top ${topCount} of ${recap.periodLabel}`
        : locale === 'ja'
          ? `${recap.periodLabel}のトップ${topCount}`
          : `Seu Top ${topCount} em ${recap.periodLabel}`;
    const topSubline = topRanked[0]
      ? locale === 'en'
        ? `#1 ${topRanked[0].highlight.title} led the year`
        : locale === 'ja'
          ? `1位は「${topRanked[0].highlight.title}」`
          : `#1 ${topRanked[0].highlight.title} liderou o ano`
      : recap.signatureLine;

    pushScene({
      id: 'top-list',
      kind: 'top_list',
      durationMs: 8000,
      kicker: topKicker,
      headline: topHeadline,
      subline: topSubline,
      monthLabel: null,
      preferredThemeType: 'OP',
      highlight: topRanked[0]?.highlight ?? highlights[0],
    });
  }

  // Viewing / Playing Persona Chapter (when >= 2 highlights exist)
  if (highlights.length >= 2) {
    const personaKicker =
      locale === 'en'
        ? `Your ${recap.periodLabel} persona`
        : locale === 'ja'
          ? `${recap.periodLabel}の視聴スタイル`
          : `Seu arquétipo em ${recap.periodLabel}`;

    pushScene({
      id: 'persona',
      kind: 'persona',
      durationMs: 7500,
      kicker: personaKicker,
      headline: persona.title,
      subline: persona.tagline,
      monthLabel: null,
      preferredThemeType: 'ED',
      highlight: topRanked[0]?.highlight ?? highlights[0],
    });
  }

  // Rhythm Chapter: 12-Month Activity Curve + Top Genre / Studio
  const peakMonthIdx = recap.monthlyActivity.reduce(
    (best, bucket) =>
      bucket.score > (recap.monthlyActivity[best]?.score ?? -1)
        ? bucket.monthIndex
        : best,
    0
  );
  const peakMonthName =
    recap.maxMonthlyScore > 0 ? formatMonthName(peakMonthIdx, locale) : null;

  const rhythmKicker =
    locale === 'en'
      ? 'Monthly rhythm'
      : locale === 'ja'
        ? '月間リズム'
        : 'Ritmo do ano';

  const rhythmHeadline = peakMonthName
    ? locale === 'en'
      ? `${peakMonthName} led your year`
      : locale === 'ja'
        ? `${peakMonthName}が最も充実`
        : `${peakMonthName} puxou seu ritmo`
    : recap.topGenre
      ? locale === 'en'
        ? `Guided by ${recap.topGenre.name}`
        : locale === 'ja'
          ? `${recap.topGenre.name}が中心`
          : `Guiado por ${recap.topGenre.name}`
      : recap.signatureLine;

  const rhythmSublineParts: string[] = [];
  if (recap.topGenre) rhythmSublineParts.push(recap.topGenre.name);
  if (recap.topStudio) rhythmSublineParts.push(recap.topStudio.name);
  if (recap.longestStreakDays > 1) {
    rhythmSublineParts.push(
      locale === 'en'
        ? `${recap.longestStreakDays}-day streak`
        : locale === 'ja'
          ? `最長${recap.longestStreakDays}日連続`
          : `Sequência de ${recap.longestStreakDays} dias`
    );
  }
  if (recap.averageRating) {
    rhythmSublineParts.push(`${recap.averageRating}★`);
  }

  pushScene({
    id: 'rhythm',
    kind: 'rhythm',
    durationMs: 6000,
    kicker: rhythmKicker,
    headline: rhythmHeadline,
    subline: rhythmSublineParts.join(' · ') || recap.signatureLine,
    monthLabel: peakMonthName,
    preferredThemeType: 'ED',
    highlight: highlights[highlights.length - 1],
  });

  // Finale Chapter: Editorial Closing Summary Poster
  pushScene({
    id: 'finale',
    kind: 'finale',
    durationMs: 6500,
    kicker: `REPLAY · ${recap.periodLabel}`,
    headline: profileName,
    subline: recap.signatureLine,
    monthLabel: null,
    preferredThemeType: 'ED',
    highlight: highlights[highlights.length - 1] ?? highlights[0],
  });

  return {
    period,
    periodLabel: recap.periodLabel,
    mediaScope,
    profileName,
    sourceMode,
    totalDurationMs: cursorMs,
    recap,
    highlights,
    persona,
    seasonalEras,
    topRanked,
    genreShares,
    scenes,
  };
}

export function findSceneAtTime(
  timeline: RecapStoryTimeline,
  timeMs: number
): { scene: RecapStoryScene; localTimeMs: number; localProgress: number } {
  const clamped = Math.max(0, Math.min(timeline.totalDurationMs, timeMs));
  for (const scene of timeline.scenes) {
    if (clamped < scene.endMs || scene.index === timeline.scenes.length - 1) {
      const localTimeMs = Math.max(0, Math.min(scene.durationMs, clamped - scene.startMs));
      const localProgress =
        scene.durationMs > 0 ? localTimeMs / scene.durationMs : 1;
      return { scene, localTimeMs, localProgress };
    }
  }
  const fallback = timeline.scenes[0];
  return { scene: fallback, localTimeMs: 0, localProgress: 0 };
}

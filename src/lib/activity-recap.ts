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
import type { AppLocale } from '@/src/lib/i18n';

export type RecapMediaScope = 'all' | MediaType;
export type RecapPeriod = 'all' | number;
export type RecapCardFormat = 'poster' | 'landscape';
export type RecapCardTheme = 'dark' | 'light';

export type ActivityEventKind = 'session' | 'completion' | 'achievement';

export interface ActivityEvent {
  id: string;
  date: string; // YYYY-MM-DD
  kind: ActivityEventKind;
  itemId: number;
  itemTitle: string;
  mediaType: MediaType;
  coverUrl: string | null;
  hours?: number;
  note?: string;
  achievementTitle?: string;
  achievementTier?: string;
}

export interface ActivityDayCell {
  date: string; // YYYY-MM-DD
  inYear: boolean;
  level: 0 | 1 | 2 | 3 | 4;
  score: number;
  hours: number;
  sessionCount: number;
  completionCount: number;
  achievementCount: number;
  events: ActivityEvent[];
}

export interface ActivityMonthMarker {
  monthIndex: number; // 0..11
  weekIndex: number;
}

export interface ActivityCalendarData {
  year: number;
  mediaScope: RecapMediaScope;
  weeks: ActivityDayCell[][]; // 52-53 columns x 7 rows (Sun..Sat)
  dayMap: Record<string, ActivityDayCell>;
  monthMarkers: ActivityMonthMarker[];
  availableYears: number[];
  totalActiveDays: number;
  totalHoursLogged: number;
  totalSessions: number;
  totalCompletions: number;
  totalAchievements: number;
  longestStreakDays: number;
  currentStreakDays: number;
  busiestMonthIndex: number | null;
  busiestWeekdayIndex: number | null;
  peakDay: {
    date: string;
    score: number;
    hours: number;
    eventCount: number;
  } | null;
  latestActiveDate: string | null;
}

export interface RecapTopTitle {
  id: number;
  title: string;
  subtitle: string;
  mediaType: MediaType;
  coverUrl: string | null;
  accentTone: string;
  releaseYear: number;
  developer: string;
  rating: number | null;
  metricValue: number;
  metricLabel: string;
  isFavorite: boolean;
}

export interface RecapMonthlyBucket {
  monthIndex: number; // 0..11
  hours: number;
  completions: number;
  sessions: number;
  score: number;
}

export interface ReplayRecapData {
  period: RecapPeriod;
  periodLabel: string;
  mediaScope: RecapMediaScope;
  availableYears: number[];
  totalTitles: number;
  completedCount: number;
  gamesCompleted: number;
  animeCompleted: number;
  totalHours: number;
  sessionHours: number;
  episodesWatched: number;
  estimatedAnimeDays: number;
  sessionsCount: number;
  achievementsCount: number;
  activeDaysCount: number;
  longestStreakDays: number;
  averageRating: number | null;
  ratedCount: number;
  fiveStarCount: number;
  topGenre: { name: string; count: number } | null;
  topStudio: { name: string; count: number } | null;
  topPlatform: { name: string; count: number } | null;
  topTitles: RecapTopTitle[];
  monthlyActivity: RecapMonthlyBucket[];
  maxMonthlyScore: number;
  signatureLine: string;
  hasAnyActivity: boolean;
}

function formatUtcDateKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseUtcDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

function addUtcDays(date: Date, days: number): Date {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

function computeActivityLevel(score: number, maxScore: number): 0 | 1 | 2 | 3 | 4 {
  if (score <= 0) return 0;
  if (maxScore <= 1.5) return score >= 1 ? 3 : 2;
  const ratio = score / maxScore;
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.52) return 2;
  if (ratio <= 0.78) return 3;
  return 4;
}

function collectRawEvents(
  items: readonly GameItem[],
  completionDates: Readonly<CompletionDateMap>,
  mediaScope: RecapMediaScope
): { events: ActivityEvent[]; years: Set<number> } {
  const events: ActivityEvent[] = [];
  const years = new Set<number>();

  for (const item of items) {
    const mediaType = getItemMediaType(item);
    if (mediaScope !== 'all' && mediaType !== mediaScope) continue;

    // 1. Logged play / watch sessions
    if (Array.isArray(item.sessions)) {
      for (const session of item.sessions) {
        const dateKey = normalizeIsoDate(session.date);
        if (!dateKey) continue;
        const year = Number(dateKey.slice(0, 4));
        years.add(year);
        const safeHours =
          typeof session.hours === 'number' &&
          Number.isFinite(session.hours) &&
          session.hours > 0
            ? roundOneDecimal(session.hours)
            : 0;
        events.push({
          id: `session:${item.id}:${session.id}`,
          date: dateKey,
          kind: 'session',
          itemId: item.id,
          itemTitle: item.title,
          mediaType,
          coverUrl: item.coverUrl,
          hours: safeHours,
          note: session.note?.trim() || undefined,
        });
      }
    }

    // 2. Verified completion dates (never fabricates for bulk-imported undated MAL anime)
    const verifiedCompletion = resolveVerifiedCompletionDate(item, completionDates);
    if (verifiedCompletion) {
      const year = Number(verifiedCompletion.slice(0, 4));
      years.add(year);
      events.push({
        id: `completion:${item.id}:${verifiedCompletion}`,
        date: verifiedCompletion,
        kind: 'completion',
        itemId: item.id,
        itemTitle: item.title,
        mediaType,
        coverUrl: item.coverUrl,
      });
    }

    // 3. Unlocked achievements / trophies with explicit unlockedAt timestamps
    if (Array.isArray(item.achievements)) {
      for (const achievement of item.achievements) {
        const dateKey = normalizeIsoDate(achievement.unlockedAt);
        if (!dateKey) continue;
        const year = Number(dateKey.slice(0, 4));
        years.add(year);
        events.push({
          id: `achievement:${item.id}:${achievement.id}`,
          date: dateKey,
          kind: 'achievement',
          itemId: item.id,
          itemTitle: item.title,
          mediaType,
          coverUrl: item.coverUrl,
          achievementTitle: achievement.title,
          achievementTier: achievement.tier,
        });
      }
    }
  }

  return { events, years };
}

/**
 * Pure aggregator that builds a full 52/53-week Apple Health–grade Activity Calendar
 * strictly from real sessions, verified completion dates, and timestamped achievements.
 */
export function buildActivityCalendar(
  items: readonly GameItem[],
  options: {
    year?: number;
    mediaScope?: RecapMediaScope;
    completionDates?: Readonly<CompletionDateMap>;
    referenceDateKey?: string;
  } = {}
): ActivityCalendarData {
  const now = new Date();
  const currentYear = now.getUTCFullYear();
  const year = options.year ?? currentYear;
  const mediaScope: RecapMediaScope = options.mediaScope ?? 'all';
  const completionDates = options.completionDates ?? {};
  const referenceDateKey =
    options.referenceDateKey ??
    formatUtcDateKey(
      new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()))
    );

  const { events, years } = collectRawEvents(items, completionDates, mediaScope);
  years.add(currentYear);
  years.add(year);

  // Also collect available years across all media so the year selector doesn't jump unexpectedly
  const allMediaYears =
    mediaScope === 'all'
      ? years
      : collectRawEvents(items, completionDates, 'all').years;
  allMediaYears.add(currentYear);
  allMediaYears.add(year);
  const availableYears = Array.from(allMediaYears).sort((a, b) => b - a);

  const buckets = new Map<
    string,
    {
      hours: number;
      sessionCount: number;
      completionCount: number;
      achievementCount: number;
      score: number;
      events: ActivityEvent[];
    }
  >();

  let totalHoursLogged = 0;
  let totalSessions = 0;
  let totalCompletions = 0;
  let totalAchievements = 0;
  const monthScores = new Array<number>(12).fill(0);
  const weekdayCounts = new Array<number>(7).fill(0);

  for (const ev of events) {
    const evYear = Number(ev.date.slice(0, 4));
    if (evYear !== year) continue;

    let bucket = buckets.get(ev.date);
    if (!bucket) {
      bucket = {
        hours: 0,
        sessionCount: 0,
        completionCount: 0,
        achievementCount: 0,
        score: 0,
        events: [],
      };
      buckets.set(ev.date, bucket);
    }

    bucket.events.push(ev);
    const monthIdx = Number(ev.date.slice(5, 7)) - 1;
    let deltaScore = 0;

    if (ev.kind === 'session') {
      const h = ev.hours ?? 0;
      bucket.hours = roundOneDecimal(bucket.hours + h);
      bucket.sessionCount += 1;
      totalHoursLogged += h;
      totalSessions += 1;
      deltaScore = Math.max(1, h);
    } else if (ev.kind === 'completion') {
      bucket.completionCount += 1;
      totalCompletions += 1;
      deltaScore = 2.2;
    } else {
      bucket.achievementCount += 1;
      totalAchievements += 1;
      deltaScore = 0.65;
    }

    bucket.score = roundOneDecimal(bucket.score + deltaScore);
    if (monthIdx >= 0 && monthIdx < 12) {
      monthScores[monthIdx] += deltaScore;
    }
  }

  let maxDayScore = 0;
  let peakDay: ActivityCalendarData['peakDay'] = null;
  const activeDatesSorted: string[] = [];

  for (const [dateKey, bucket] of buckets.entries()) {
    activeDatesSorted.push(dateKey);
    const weekday = parseUtcDateKey(dateKey).getUTCDay();
    weekdayCounts[weekday] += 1;
    if (bucket.score > maxDayScore) {
      maxDayScore = bucket.score;
      peakDay = {
        date: dateKey,
        score: bucket.score,
        hours: bucket.hours,
        eventCount: bucket.events.length,
      };
    }
  }

  activeDatesSorted.sort();
  const latestActiveDate =
    activeDatesSorted.length > 0
      ? activeDatesSorted[activeDatesSorted.length - 1]
      : null;

  // Compute longest streak & current streak strictly from active days in `year`
  let longestStreakDays = 0;
  let running = 0;
  let prevDayTime: number | null = null;

  for (const dateKey of activeDatesSorted) {
    const t = parseUtcDateKey(dateKey).getTime();
    if (prevDayTime !== null && t - prevDayTime === 86_400_000) {
      running += 1;
    } else {
      running = 1;
    }
    if (running > longestStreakDays) {
      longestStreakDays = running;
    }
    prevDayTime = t;
  }

  // Current streak: count backwards from referenceDateKey (or yesterday if today has no entry yet)
  let currentStreakDays = 0;
  const activeSet = new Set(activeDatesSorted);
  if (Number(referenceDateKey.slice(0, 4)) === year) {
    let cursor = parseUtcDateKey(referenceDateKey);
    if (!activeSet.has(formatUtcDateKey(cursor))) {
      cursor = addUtcDays(cursor, -1);
    }
    while (
      cursor.getUTCFullYear() === year &&
      activeSet.has(formatUtcDateKey(cursor))
    ) {
      currentStreakDays += 1;
      cursor = addUtcDays(cursor, -1);
    }
  }

  // Build Sunday-to-Saturday weeks spanning Jan 1 .. Dec 31 of `year`
  const jan1 = new Date(Date.UTC(year, 0, 1));
  const dec31 = new Date(Date.UTC(year, 11, 31));
  const gridStart = addUtcDays(jan1, -jan1.getUTCDay());
  const gridEnd = addUtcDays(dec31, 6 - dec31.getUTCDay());

  const weeks: ActivityDayCell[][] = [];
  const dayMap: Record<string, ActivityDayCell> = {};
  const monthSeen = new Set<number>();
  const monthMarkers: ActivityMonthMarker[] = [];

  let cursor = gridStart;
  let weekIdx = 0;
  while (cursor.getTime() <= gridEnd.getTime()) {
    const week: ActivityDayCell[] = [];
    for (let dow = 0; dow < 7; dow += 1) {
      const dateKey = formatUtcDateKey(cursor);
      const inYear = cursor.getUTCFullYear() === year;
      const monthIdx = cursor.getUTCMonth();

      if (inYear && !monthSeen.has(monthIdx) && cursor.getUTCDate() <= 7) {
        monthSeen.add(monthIdx);
        monthMarkers.push({ monthIndex: monthIdx, weekIndex: weekIdx });
      }

      const bucket = inYear ? buckets.get(dateKey) : undefined;
      const cell: ActivityDayCell = {
        date: dateKey,
        inYear,
        level: bucket ? computeActivityLevel(bucket.score, maxDayScore) : 0,
        score: bucket?.score ?? 0,
        hours: bucket?.hours ?? 0,
        sessionCount: bucket?.sessionCount ?? 0,
        completionCount: bucket?.completionCount ?? 0,
        achievementCount: bucket?.achievementCount ?? 0,
        events: bucket
          ? [...bucket.events].sort((a, b) => {
              const order: Record<ActivityEventKind, number> = {
                completion: 0,
                session: 1,
                achievement: 2,
              };
              return order[a.kind] - order[b.kind] || a.itemTitle.localeCompare(b.itemTitle);
            })
          : [],
      };
      week.push(cell);
      if (inYear) {
        dayMap[dateKey] = cell;
      }
      cursor = addUtcDays(cursor, 1);
    }
    weeks.push(week);
    weekIdx += 1;
  }

  let busiestMonthIndex: number | null = null;
  let bestMonthScore = 0;
  for (let m = 0; m < 12; m += 1) {
    if (monthScores[m] > bestMonthScore) {
      bestMonthScore = monthScores[m];
      busiestMonthIndex = m;
    }
  }

  let busiestWeekdayIndex: number | null = null;
  let bestWeekdayCount = 0;
  for (let d = 0; d < 7; d += 1) {
    if (weekdayCounts[d] > bestWeekdayCount) {
      bestWeekdayCount = weekdayCounts[d];
      busiestWeekdayIndex = d;
    }
  }

  return {
    year,
    mediaScope,
    weeks,
    dayMap,
    monthMarkers,
    availableYears,
    totalActiveDays: activeDatesSorted.length,
    totalHoursLogged: roundOneDecimal(totalHoursLogged),
    totalSessions,
    totalCompletions,
    totalAchievements,
    longestStreakDays,
    currentStreakDays,
    busiestMonthIndex,
    busiestWeekdayIndex,
    peakDay,
    latestActiveDate,
  };
}

/**
 * Pure aggregator for the editorial Apple Music Replay–inspired Recap Card.
 * Supports both a specific year (e.g. 2026) and `'all'` (All-Time Collection Recap).
 */
export function buildReplayRecap(
  items: readonly GameItem[],
  options: {
    period?: RecapPeriod;
    mediaScope?: RecapMediaScope;
    completionDates?: Readonly<CompletionDateMap>;
    locale?: AppLocale;
    translateGenre?: (genre: string) => string;
  } = {}
): ReplayRecapData {
  const currentYear = new Date().getUTCFullYear();
  const period: RecapPeriod = options.period ?? currentYear;
  const mediaScope: RecapMediaScope = options.mediaScope ?? 'all';
  const completionDates = options.completionDates ?? {};
  const locale: AppLocale = options.locale ?? 'pt-BR';
  const translateGenre = options.translateGenre ?? ((g: string) => g);

  const scopedItems = items.filter((item) =>
    mediaScope === 'all' ? true : getItemMediaType(item) === mediaScope
  );

  // Collect available years across the library
  const allEventsBundle = collectRawEvents(items, completionDates, 'all');
  allEventsBundle.years.add(currentYear);
  if (typeof period === 'number') {
    allEventsBundle.years.add(period);
  }
  const availableYears = Array.from(allEventsBundle.years).sort((a, b) => b - a);

  const isYearScoped = typeof period === 'number';
  const calendar = isYearScoped
    ? buildActivityCalendar(items, {
        year: period,
        mediaScope,
        completionDates,
      })
    : null;

  const monthlyActivity: RecapMonthlyBucket[] = Array.from(
    { length: 12 },
    (_, monthIndex) => ({
      monthIndex,
      hours: 0,
      completions: 0,
      sessions: 0,
      score: 0,
    })
  );

  // Populate monthly activity bars
  if (calendar) {
    for (const cell of Object.values(calendar.dayMap)) {
      if (cell.score <= 0) continue;
      const monthIdx = Number(cell.date.slice(5, 7)) - 1;
      if (monthIdx < 0 || monthIdx > 11) continue;
      monthlyActivity[monthIdx].hours = roundOneDecimal(
        monthlyActivity[monthIdx].hours + cell.hours
      );
      monthlyActivity[monthIdx].completions += cell.completionCount;
      monthlyActivity[monthIdx].sessions += cell.sessionCount;
      monthlyActivity[monthIdx].score = roundOneDecimal(
        monthlyActivity[monthIdx].score + cell.score
      );
    }
  } else {
    // All-time monthly rhythm aggregates across all years by calendar month
    const scopedEvents = collectRawEvents(items, completionDates, mediaScope).events;
    for (const ev of scopedEvents) {
      const monthIdx = Number(ev.date.slice(5, 7)) - 1;
      if (monthIdx < 0 || monthIdx > 11) continue;
      if (ev.kind === 'session') {
        const h = ev.hours ?? 0;
        monthlyActivity[monthIdx].hours = roundOneDecimal(
          monthlyActivity[monthIdx].hours + h
        );
        monthlyActivity[monthIdx].sessions += 1;
        monthlyActivity[monthIdx].score = roundOneDecimal(
          monthlyActivity[monthIdx].score + Math.max(1, h)
        );
      } else if (ev.kind === 'completion') {
        monthlyActivity[monthIdx].completions += 1;
        monthlyActivity[monthIdx].score = roundOneDecimal(
          monthlyActivity[monthIdx].score + 2.2
        );
      } else {
        monthlyActivity[monthIdx].score = roundOneDecimal(
          monthlyActivity[monthIdx].score + 0.65
        );
      }
    }
  }

  // Per-item engagement accumulator for ranking top titles & year-scoped totals
  const perItemYearStats = new Map<
    number,
    { hours: number; sessions: number; completedInYear: boolean; achievements: number }
  >();

  let totalHours = 0;
  let sessionHours = 0;
  let episodesWatched = 0;
  let completedCount = 0;
  let gamesCompleted = 0;
  let animeCompleted = 0;
  let sessionsCount = 0;
  let achievementsCount = 0;

  const activeItemsForMetadata: GameItem[] = [];

  for (const item of scopedItems) {
    const mediaType = getItemMediaType(item);
    const verifiedCompletion = resolveVerifiedCompletionDate(item, completionDates);
    const completedYear = verifiedCompletion ? Number(verifiedCompletion.slice(0, 4)) : null;

    let itemYearHours = 0;
    let itemYearSessions = 0;
    let itemYearAchievements = 0;

    if (Array.isArray(item.sessions)) {
      for (const s of item.sessions) {
        const dk = normalizeIsoDate(s.date);
        const h =
          typeof s.hours === 'number' && Number.isFinite(s.hours) && s.hours > 0
            ? s.hours
            : 0;
        if (!isYearScoped || (dk && Number(dk.slice(0, 4)) === period)) {
          itemYearHours += h;
          itemYearSessions += 1;
        }
      }
    }

    if (Array.isArray(item.achievements)) {
      for (const ach of item.achievements) {
        const dk = normalizeIsoDate(ach.unlockedAt);
        if (!isYearScoped || (dk && Number(dk.slice(0, 4)) === period)) {
          if (dk || !isYearScoped) {
            itemYearAchievements += 1;
          }
        }
      }
    }

    const completedInPeriod = isYearScoped
      ? completedYear === period
      : item.status === 'completed';

    perItemYearStats.set(item.id, {
      hours: roundOneDecimal(itemYearHours),
      sessions: itemYearSessions,
      completedInYear: completedInPeriod,
      achievements: itemYearAchievements,
    });

    sessionHours += itemYearHours;
    sessionsCount += itemYearSessions;
    achievementsCount += itemYearAchievements;

    if (completedInPeriod) {
      completedCount += 1;
      if (mediaType === 'anime') animeCompleted += 1;
      else gamesCompleted += 1;
    }

    const touchedInYear =
      !isYearScoped ||
      itemYearSessions > 0 ||
      completedInPeriod ||
      itemYearAchievements > 0;

    if (touchedInYear) {
      activeItemsForMetadata.push(item);
      if (mediaType === 'anime') {
        episodesWatched += Math.max(0, item.episodesWatched ?? 0);
      }
      if (!isYearScoped) {
        totalHours += Math.max(0, item.hoursPlayed ?? 0);
      }
    }
  }

  // For year-scoped recap, prefer logged session hours; if sessions are sparse but items
  // were completed in that year with hoursPlayed, use max(sessionHours, completed items' hours)
  // while keeping sessionHours exact.
  if (isYearScoped) {
    let completedHoursFallback = 0;
    for (const item of activeItemsForMetadata) {
      const yStats = perItemYearStats.get(item.id);
      if (yStats && yStats.hours > 0) {
        completedHoursFallback += yStats.hours;
      } else if (yStats?.completedInYear && item.hoursPlayed > 0) {
        completedHoursFallback += item.hoursPlayed;
      }
    }
    totalHours = roundOneDecimal(Math.max(sessionHours, completedHoursFallback));
  } else {
    totalHours = roundOneDecimal(totalHours);
  }
  sessionHours = roundOneDecimal(sessionHours);

  // Ratings & metadata breakdowns strictly from activeItemsForMetadata (fallback to scopedItems if year has zero events)
  const metadataPool =
    activeItemsForMetadata.length > 0 ? activeItemsForMetadata : scopedItems;

  let ratingSum = 0;
  let ratedCount = 0;
  let fiveStarCount = 0;
  const genreCounts = new Map<string, number>();
  const studioCounts = new Map<string, number>();
  const platformCounts = new Map<string, number>();

  for (const item of metadataPool) {
    if (typeof item.rating === 'number' && item.rating >= 1 && item.rating <= 5) {
      ratingSum += item.rating;
      ratedCount += 1;
      if (item.rating === 5) fiveStarCount += 1;
    }

    const g = item.genre?.trim();
    if (g) {
      genreCounts.set(g, (genreCounts.get(g) ?? 0) + 1);
    }

    const mt = getItemMediaType(item);
    const dev = item.developer?.trim();
    if (mt === 'anime' && dev) {
      studioCounts.set(dev, (studioCounts.get(dev) ?? 0) + 1);
    }
    const plat = item.platform?.trim();
    if (mt === 'game' && plat) {
      platformCounts.set(plat, (platformCounts.get(plat) ?? 0) + 1);
    }
  }

  const pickTop = (map: Map<string, number>): { name: string; count: number } | null => {
    const entries = Array.from(map.entries()).sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0])
    );
    return entries.length > 0 ? { name: entries[0][0], count: entries[0][1] } : null;
  };

  const topGenreRaw = pickTop(genreCounts);
  const topGenre = topGenreRaw
    ? { name: translateGenre(topGenreRaw.name), count: topGenreRaw.count }
    : null;
  const topStudio = pickTop(studioCounts);
  const topPlatform = pickTop(platformCounts);

  // Rank top standout titles deterministically
  const rankedPool = activeItemsForMetadata.length > 0 ? activeItemsForMetadata : [];
  const topTitles: RecapTopTitle[] = rankedPool
    .map((item) => {
      const mediaType = getItemMediaType(item);
      const yStats = perItemYearStats.get(item.id);
      const engagedHours = isYearScoped
        ? yStats && yStats.hours > 0
          ? yStats.hours
          : item.hoursPlayed ?? 0
        : item.hoursPlayed ?? 0;
      const eps = mediaType === 'anime' ? Math.max(0, item.episodesWatched ?? 0) : 0;
      const rankScore =
        engagedHours * 1.4 +
        Math.min(18, Math.log2(eps + 1) * 3.1) +
        (item.rating ?? 0) * 9 +
        (item.isFavorite ? 18 : 0) +
        (yStats?.completedInYear ? 12 : 0) +
        (yStats?.sessions ?? 0) * 3;

      let metricValue = engagedHours;
      let metricLabel = `${roundOneDecimal(engagedHours)} h`;
      if (mediaType === 'anime' && eps > 0) {
        metricValue = eps;
        metricLabel =
          locale === 'ja' ? `${eps} 話` : `${eps} ep`;
      } else if (engagedHours <= 0 && item.rating) {
        metricValue = item.rating;
        metricLabel = `${item.rating} / 5`;
      }

      return {
        rankScore,
        entry: {
          id: item.id,
          title: item.title,
          subtitle:
            mediaType === 'anime'
              ? item.developer || item.genre
              : item.platform || item.developer,
          mediaType,
          coverUrl: item.coverUrl,
          accentTone: item.accentTone,
          releaseYear: item.releaseYear,
          developer: item.developer,
          rating: item.rating,
          metricValue,
          metricLabel,
          isFavorite: item.isFavorite,
        } satisfies RecapTopTitle,
      };
    })
    .sort((a, b) => b.rankScore - a.rankScore || a.entry.title.localeCompare(b.entry.title))
    .slice(0, 5)
    .map((x) => x.entry);

  // Active days & longest streak for all-time
  let activeDaysCount = calendar?.totalActiveDays ?? 0;
  let longestStreakDays = calendar?.longestStreakDays ?? 0;
  if (!calendar) {
    const allDates = Array.from(
      new Set(collectRawEvents(items, completionDates, mediaScope).events.map((e) => e.date))
    ).sort();
    activeDaysCount = allDates.length;
    let run = 0;
    let prev: number | null = null;
    for (const dk of allDates) {
      const t = parseUtcDateKey(dk).getTime();
      run = prev !== null && t - prev === 86_400_000 ? run + 1 : 1;
      if (run > longestStreakDays) longestStreakDays = run;
      prev = t;
    }
  }

  const averageRating =
    ratedCount > 0 ? Math.round((ratingSum / ratedCount) * 10) / 10 : null;
  const estimatedAnimeDays =
    episodesWatched > 0
      ? roundOneDecimal((episodesWatched * 24) / (60 * 24))
      : 0;
  const maxMonthlyScore = monthlyActivity.reduce(
    (max, m) => Math.max(max, m.score),
    0
  );

  const periodLabel =
    period === 'all'
      ? locale === 'pt-BR'
        ? 'Acervo Completo'
        : locale === 'ja'
          ? '全期間'
          : 'All-Time'
      : String(period);

  const hasAnyActivity =
    activeItemsForMetadata.length > 0 &&
    (totalHours > 0 ||
      completedCount > 0 ||
      episodesWatched > 0 ||
      sessionsCount > 0 ||
      achievementsCount > 0);

  // Calm, grounded editorial signature line (zero invented hype or AI scores)
  const signatureLine = buildSignatureLine({
    locale,
    period,
    hasAnyActivity,
    topGenre: topGenre?.name ?? null,
    fiveStarCount,
    completedCount,
    activeDaysCount,
  });

  return {
    period,
    periodLabel,
    mediaScope,
    availableYears,
    totalTitles: isYearScoped ? activeItemsForMetadata.length : scopedItems.length,
    completedCount,
    gamesCompleted,
    animeCompleted,
    totalHours,
    sessionHours,
    episodesWatched,
    estimatedAnimeDays,
    sessionsCount,
    achievementsCount,
    activeDaysCount,
    longestStreakDays,
    averageRating,
    ratedCount,
    fiveStarCount,
    topGenre,
    topStudio,
    topPlatform,
    topTitles,
    monthlyActivity,
    maxMonthlyScore,
    signatureLine,
    hasAnyActivity,
  };
}

function buildSignatureLine(params: {
  locale: AppLocale;
  period: RecapPeriod;
  hasAnyActivity: boolean;
  topGenre: string | null;
  fiveStarCount: number;
  completedCount: number;
  activeDaysCount: number;
}): string {
  const {
    locale,
    period,
    hasAnyActivity,
    topGenre,
    fiveStarCount,
    completedCount,
    activeDaysCount,
  } = params;

  if (!hasAnyActivity) {
    if (locale === 'en') {
      return period === 'all'
        ? 'Add titles or log a session to build your personal REPLAY story.'
        : `No recorded sessions or completions in ${period} yet.`;
    }
    if (locale === 'ja') {
      return period === 'all'
        ? '作品を追加またはセッションを記録して、あなただけのREPLAYを作成しましょう。'
        : `${period}年の記録されたセッションや完了作品はまだありません。`;
    }
    return period === 'all'
      ? 'Adicione títulos ou registre uma sessão para construir seu REPLAY.'
      : `Nenhuma sessão ou conclusão registrada em ${period} ainda.`;
  }

  if (locale === 'en') {
    const scopeWord = period === 'all' ? 'A collection' : `A ${period}`;
    if (topGenre && fiveStarCount > 0) {
      return `${scopeWord} defined by ${topGenre} and ${fiveStarCount} five-star ${fiveStarCount === 1 ? 'favorite' : 'favorites'}.`;
    }
    if (topGenre && completedCount > 0) {
      return `${scopeWord} led by ${topGenre} with ${completedCount} completed ${completedCount === 1 ? 'title' : 'titles'}.`;
    }
    return `${activeDaysCount} active ${activeDaysCount === 1 ? 'day' : 'days'} recorded across your library.`;
  }

  if (locale === 'ja') {
    const scopeWord = period === 'all' ? 'ライブラリ全体で' : `${period}年は`;
    if (topGenre && fiveStarCount > 0) {
      return `${scopeWord}${topGenre}と★5評価${fiveStarCount}本が際立つ記録です。`;
    }
    if (topGenre) {
      return `${scopeWord}${topGenre}を中心に${completedCount}本を完了しました。`;
    }
    return `合計 ${activeDaysCount} 日間のアクティビティを記録しました。`;
  }

  const scopeWord = period === 'all' ? 'Um acervo' : `Um ${period}`;
  if (topGenre && fiveStarCount > 0) {
    return `${scopeWord} marcado por ${topGenre} e ${fiveStarCount} ${fiveStarCount === 1 ? 'título nota 5★' : 'títulos nota 5★'}.`;
  }
  if (topGenre && completedCount > 0) {
    return `${scopeWord} guiado por ${topGenre}, com ${completedCount} ${completedCount === 1 ? 'título concluído' : 'títulos concluídos'}.`;
  }
  return `${activeDaysCount} ${activeDaysCount === 1 ? 'dia ativo registrado' : 'dias ativos registrados'} na sua coleção.`;
}

export function getRecapExportDimensions(format: RecapCardFormat): {
  width: number;
  height: number;
} {
  return format === 'poster'
    ? { width: 2160, height: 2700 }
    : { width: 2560, height: 1440 };
}

/**
 * Formats a clean plain-text summary suitable for clipboard sharing.
 */
export function formatRecapPlainText(
  recap: ReplayRecapData,
  profileName: string,
  locale: AppLocale
): string {
  const header = `REPLAY · ${recap.periodLabel} — ${profileName}`;
  const lines: string[] = [header, recap.signatureLine, ''];

  if (locale === 'en') {
    lines.push(
      `Hours: ${recap.totalHours}h · Completed: ${recap.completedCount} · Active days: ${recap.activeDaysCount}`
    );
    if (recap.episodesWatched > 0) {
      lines.push(`Episodes watched: ${recap.episodesWatched}`);
    }
  } else if (locale === 'ja') {
    lines.push(
      `プレイ時間: ${recap.totalHours}h · 完了: ${recap.completedCount} · アクティブ日数: ${recap.activeDaysCount}`
    );
    if (recap.episodesWatched > 0) {
      lines.push(`視聴エピソード: ${recap.episodesWatched} 話`);
    }
  } else {
    lines.push(
      `Horas: ${recap.totalHours}h · Concluídos: ${recap.completedCount} · Dias ativos: ${recap.activeDaysCount}`
    );
    if (recap.episodesWatched > 0) {
      lines.push(`Episódios assistidos: ${recap.episodesWatched}`);
    }
  }

  if (recap.topTitles.length > 0) {
    lines.push('');
    lines.push(locale === 'en' ? 'Top Titles:' : locale === 'ja' ? 'ベスト作品:' : 'Destaques:');
    recap.topTitles.forEach((item, idx) => {
      lines.push(`${idx + 1}. ${item.title} (${item.metricLabel})`);
    });
  }

  return lines.join('\n');
}

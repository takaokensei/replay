export type RecommendationMoodId =
  | 'dna_hidden_gems'
  | 'free_search'
  | 'fresh_contrast'
  | 'short_complete'
  | 'recent_seasonal'
  | 'movies'
  | 'custom';

export type CuratorQuickFilterId =
  | 'no_isekai'
  | 'under_13'
  | 'high_rated'
  | 'classic_era'
  | 'movies_only';

export interface ConciergeFeedbackItem {
  anilistId: number;
  malId?: number | null;
  title: string;
  reason: 'already_watched' | 'not_interested';
  genres?: string[];
  tags?: string[];
  createdAt: string;
}

export interface VerifiedRecommendationCard {
  anilistId: number;
  malId: number | null;
  title: string;
  coverUrl: string;
  bannerUrl?: string | null;
  format?: string | null;
  episodes?: number | null;
  seasonYear?: number | null;
  averageScore?: number | null;
  genres: string[];
  studios: string[];
  synopsis: string;
  siteUrl?: string | null;
  matchScore: number;
  headline: string;
  whyItFits: string;
  connectedTo: string[];
  vibeTags: string[];
  source: 'reference' | 'graph' | 'discovery' | 'web';
}

export interface CuratorHistoryEntry {
  id: string;
  createdAt: string;
  mood: RecommendationMoodId;
  prompt: string;
  quickFilters: CuratorQuickFilterId[];
  summary: string;
  recommendations: VerifiedRecommendationCard[];
  diagnostics?: {
    excludedLibraryCount: number;
    blockedFranchiseCount: number;
    graphCandidatesScanned: number;
    unseenPoolSize: number;
    referenceMatchedTitle?: string;
  } | null;
  groundingSources?: Array<{ title: string; uri: string }>;
}

const FEEDBACK_STORAGE_PREFIX = 'replay:concierge-feedback:v1:';
const HISTORY_STORAGE_PREFIX = 'replay:curator-history:v1:';
const MAX_HISTORY_ENTRIES = 24;

export const CURATOR_SYNC_CHANGE_EVENT = 'replay:curator-sync-change';
export const CURATOR_SYNC_HYDRATED_EVENT = 'replay:curator-sync-hydrated';
export const MAX_CLOUD_CURATOR_FEEDBACK = 150;
export const MAX_CLOUD_CURATOR_HISTORY = 12;

function dispatchCuratorWindowEvent(eventName: string, profileId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(eventName, { detail: { profileId } }));
  } catch {
    // Ignore restricted event environments
  }
}

export function notifyCuratorCloudHydrated(profileId?: string): void {
  dispatchCuratorWindowEvent(CURATOR_SYNC_HYDRATED_EVENT, profileId ?? '');
}

export function loadConciergeFeedback(
  profileId: string,
  storage?: Pick<Storage, 'getItem'>
): ConciergeFeedbackItem[] {
  const target =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) return [];
  try {
    const raw = target.getItem(`${FEEDBACK_STORAGE_PREFIX}${profileId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is ConciergeFeedbackItem =>
          Boolean(item) &&
          typeof item.anilistId === 'number' &&
          typeof item.title === 'string' &&
          (item.reason === 'already_watched' || item.reason === 'not_interested')
      )
      .slice(0, 400);
  } catch {
    return [];
  }
}

export function saveConciergeFeedback(
  profileId: string,
  items: ConciergeFeedbackItem[],
  storage?: Pick<Storage, 'setItem'>,
  options?: { silent?: boolean }
): void {
  const target =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) return;
  try {
    target.setItem(
      `${FEEDBACK_STORAGE_PREFIX}${profileId}`,
      JSON.stringify(items.slice(0, 400))
    );
    if (!options?.silent && !storage) {
      dispatchCuratorWindowEvent(CURATOR_SYNC_CHANGE_EVENT, profileId);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCuratorHistory(
  profileId: string,
  storage?: Pick<Storage, 'getItem'>
): CuratorHistoryEntry[] {
  const target =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target || !profileId) return [];
  try {
    const raw = target.getItem(`${HISTORY_STORAGE_PREFIX}${profileId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is CuratorHistoryEntry =>
          Boolean(entry) &&
          typeof entry.id === 'string' &&
          typeof entry.createdAt === 'string' &&
          Array.isArray(entry.recommendations) &&
          entry.recommendations.length > 0
      )
      .slice(0, MAX_HISTORY_ENTRIES);
  } catch {
    return [];
  }
}

export function saveCuratorHistory(
  profileId: string,
  entries: CuratorHistoryEntry[],
  storage?: Pick<Storage, 'setItem'>,
  options?: { silent?: boolean }
): void {
  const target =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target || !profileId) return;
  try {
    target.setItem(
      `${HISTORY_STORAGE_PREFIX}${profileId}`,
      JSON.stringify(entries.slice(0, MAX_HISTORY_ENTRIES))
    );
    if (!options?.silent && !storage) {
      dispatchCuratorWindowEvent(CURATOR_SYNC_CHANGE_EVENT, profileId);
    }
  } catch {
    // Ignore storage quota errors
  }
}

const VALID_CURATOR_MOODS = new Set<RecommendationMoodId>([
  'dna_hidden_gems',
  'free_search',
  'fresh_contrast',
  'short_complete',
  'recent_seasonal',
  'movies',
  'custom',
]);

const VALID_CURATOR_FILTERS = new Set<CuratorQuickFilterId>([
  'no_isekai',
  'under_13',
  'high_rated',
  'classic_era',
  'movies_only',
]);

function sanitizeHttpUrl(raw: unknown, maxLen = 600): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed.slice(0, maxLen);
  }
  return null;
}

function parseIsoTimestampMs(raw: string | undefined): number {
  if (!raw) return 0;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
}

export function sanitizeCuratorFeedbackList(
  items: readonly ConciergeFeedbackItem[] | undefined | null,
  limit = MAX_CLOUD_CURATOR_FEEDBACK
): ConciergeFeedbackItem[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const typedItems: readonly ConciergeFeedbackItem[] = items;
  const byId = new Map<number, ConciergeFeedbackItem>();

  for (const raw of typedItems) {
    if (
      !raw ||
      typeof raw.anilistId !== 'number' ||
      !Number.isInteger(raw.anilistId) ||
      raw.anilistId <= 0 ||
      typeof raw.title !== 'string' ||
      !raw.title.trim() ||
      (raw.reason !== 'already_watched' && raw.reason !== 'not_interested')
    ) {
      continue;
    }

    const sanitized: ConciergeFeedbackItem = {
      anilistId: raw.anilistId,
      ...(typeof raw.malId === 'number' && Number.isInteger(raw.malId) && raw.malId > 0
        ? { malId: raw.malId }
        : {}),
      title: raw.title.trim().slice(0, 160),
      reason: raw.reason,
      ...(Array.isArray(raw.genres) && raw.genres.length > 0
        ? {
            genres: raw.genres
              .filter((g): g is string => typeof g === 'string' && g.trim().length > 0)
              .slice(0, 6)
              .map((g) => g.trim().slice(0, 40)),
          }
        : {}),
      ...(Array.isArray(raw.tags) && raw.tags.length > 0
        ? {
            tags: raw.tags
              .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
              .slice(0, 6)
              .map((t) => t.trim().slice(0, 40)),
          }
        : {}),
      createdAt:
        typeof raw.createdAt === 'string' && raw.createdAt.trim()
          ? raw.createdAt.trim().slice(0, 40)
          : new Date(0).toISOString(),
    };

    const prev = byId.get(sanitized.anilistId);
    if (!prev || parseIsoTimestampMs(sanitized.createdAt) >= parseIsoTimestampMs(prev.createdAt)) {
      byId.set(sanitized.anilistId, sanitized);
    }
  }

  return [...byId.values()]
    .sort((a, b) => parseIsoTimestampMs(b.createdAt) - parseIsoTimestampMs(a.createdAt))
    .slice(0, limit);
}

export function mergeCuratorFeedbackMaps(
  cloudMap: Record<string, ConciergeFeedbackItem[]> | undefined,
  localMap: Record<string, ConciergeFeedbackItem[]> | undefined,
  validProfileIds: readonly string[],
  limit = MAX_CLOUD_CURATOR_FEEDBACK
): Record<string, ConciergeFeedbackItem[]> {
  const result: Record<string, ConciergeFeedbackItem[]> = {};
  for (const pid of validProfileIds) {
    const merged = sanitizeCuratorFeedbackList(
      [...(localMap?.[pid] ?? []), ...(cloudMap?.[pid] ?? [])],
      limit
    );
    if (merged.length > 0) {
      result[pid] = merged;
    }
  }
  return result;
}

function sanitizeVerifiedCardForCloud(
  raw: VerifiedRecommendationCard
): VerifiedRecommendationCard | null {
  if (
    !raw ||
    typeof raw.anilistId !== 'number' ||
    !Number.isInteger(raw.anilistId) ||
    raw.anilistId <= 0 ||
    typeof raw.title !== 'string' ||
    !raw.title.trim()
  ) {
    return null;
  }

  const source =
    raw.source === 'reference' ||
    raw.source === 'graph' ||
    raw.source === 'discovery' ||
    raw.source === 'web'
      ? raw.source
      : 'discovery';

  return {
    anilistId: raw.anilistId,
    malId:
      typeof raw.malId === 'number' && Number.isInteger(raw.malId) && raw.malId > 0
        ? raw.malId
        : null,
    title: raw.title.trim().slice(0, 160),
    coverUrl: sanitizeHttpUrl(raw.coverUrl) ?? '',
    bannerUrl: sanitizeHttpUrl(raw.bannerUrl),
    format: typeof raw.format === 'string' ? raw.format.trim().slice(0, 24) : null,
    episodes:
      typeof raw.episodes === 'number' && Number.isFinite(raw.episodes) && raw.episodes > 0
        ? Math.round(raw.episodes)
        : null,
    seasonYear:
      typeof raw.seasonYear === 'number' && Number.isFinite(raw.seasonYear)
        ? Math.round(raw.seasonYear)
        : null,
    averageScore:
      typeof raw.averageScore === 'number' && Number.isFinite(raw.averageScore)
        ? Math.round(raw.averageScore)
        : null,
    genres: Array.isArray(raw.genres)
      ? raw.genres
          .filter((g): g is string => typeof g === 'string' && g.trim().length > 0)
          .slice(0, 5)
          .map((g) => g.trim().slice(0, 40))
      : [],
    studios: Array.isArray(raw.studios)
      ? raw.studios
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          .slice(0, 3)
          .map((s) => s.trim().slice(0, 80))
      : [],
    synopsis: typeof raw.synopsis === 'string' ? raw.synopsis.trim().slice(0, 260) : '',
    siteUrl: sanitizeHttpUrl(raw.siteUrl),
    matchScore:
      typeof raw.matchScore === 'number' && Number.isFinite(raw.matchScore)
        ? Math.max(60, Math.min(99, Math.round(raw.matchScore)))
        : 86,
    headline: typeof raw.headline === 'string' ? raw.headline.trim().slice(0, 140) : '',
    whyItFits: typeof raw.whyItFits === 'string' ? raw.whyItFits.trim().slice(0, 360) : '',
    connectedTo: Array.isArray(raw.connectedTo)
      ? raw.connectedTo
          .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
          .slice(0, 3)
          .map((c) => c.trim().slice(0, 80))
      : [],
    vibeTags: Array.isArray(raw.vibeTags)
      ? raw.vibeTags
          .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          .slice(0, 4)
          .map((t) => t.trim().slice(0, 40))
      : [],
    source,
  };
}

export function sanitizeCuratorHistoryList(
  entries: readonly CuratorHistoryEntry[] | undefined | null,
  limit = MAX_CLOUD_CURATOR_HISTORY
): CuratorHistoryEntry[] {
  if (!Array.isArray(entries) || entries.length === 0) return [];
  const typedEntries: readonly CuratorHistoryEntry[] = entries;
  const dedupedBySig = new Map<string, CuratorHistoryEntry>();

  for (const raw of typedEntries) {
    if (
      !raw ||
      typeof raw.id !== 'string' ||
      !raw.id.trim() ||
      typeof raw.createdAt !== 'string' ||
      !raw.createdAt.trim() ||
      !Array.isArray(raw.recommendations)
    ) {
      continue;
    }

    const cards = raw.recommendations
      .slice(0, 7)
      .map((card) => sanitizeVerifiedCardForCloud(card))
      .filter((c): c is VerifiedRecommendationCard => c !== null);
    if (cards.length === 0) continue;

    const mood: RecommendationMoodId = VALID_CURATOR_MOODS.has(raw.mood)
      ? raw.mood
      : 'custom';
    const quickFilters = Array.isArray(raw.quickFilters)
      ? raw.quickFilters
          .filter((f): f is CuratorQuickFilterId => VALID_CURATOR_FILTERS.has(f))
          .slice(0, 5)
      : [];

    const groundingSources = Array.isArray(raw.groundingSources)
      ? raw.groundingSources
          .map((src) => {
            const uri = sanitizeHttpUrl(src?.uri, 500);
            if (!uri) return null;
            return {
              title:
                typeof src?.title === 'string' && src.title.trim()
                  ? src.title.trim().slice(0, 120)
                  : uri.slice(0, 120),
              uri,
            };
          })
          .filter((x): x is { title: string; uri: string } => x !== null)
          .slice(0, 5)
      : undefined;

    const diagnostics =
      raw.diagnostics && typeof raw.diagnostics === 'object'
        ? {
            excludedLibraryCount: Math.max(
              0,
              Math.round(Number(raw.diagnostics.excludedLibraryCount) || 0)
            ),
            blockedFranchiseCount: Math.max(
              0,
              Math.round(Number(raw.diagnostics.blockedFranchiseCount) || 0)
            ),
            graphCandidatesScanned: Math.max(
              0,
              Math.round(Number(raw.diagnostics.graphCandidatesScanned) || 0)
            ),
            unseenPoolSize: Math.max(
              0,
              Math.round(Number(raw.diagnostics.unseenPoolSize) || 0)
            ),
            ...(typeof raw.diagnostics.referenceMatchedTitle === 'string' &&
            raw.diagnostics.referenceMatchedTitle.trim()
              ? {
                  referenceMatchedTitle: raw.diagnostics.referenceMatchedTitle
                    .trim()
                    .slice(0, 100),
                }
              : {}),
          }
        : null;

    const entry: CuratorHistoryEntry = {
      id: raw.id.trim().slice(0, 64),
      createdAt: raw.createdAt.trim().slice(0, 40),
      mood,
      prompt: typeof raw.prompt === 'string' ? raw.prompt.trim().slice(0, 300) : '',
      quickFilters,
      summary: typeof raw.summary === 'string' ? raw.summary.trim().slice(0, 360) : '',
      recommendations: cards,
      ...(diagnostics ? { diagnostics } : {}),
      ...(groundingSources && groundingSources.length > 0 ? { groundingSources } : {}),
    };

    const sig = cards.map((c) => c.anilistId).join(',');
    const prev = dedupedBySig.get(sig);
    if (!prev || parseIsoTimestampMs(entry.createdAt) >= parseIsoTimestampMs(prev.createdAt)) {
      dedupedBySig.set(sig, entry);
    }
  }

  return [...dedupedBySig.values()]
    .sort((a, b) => parseIsoTimestampMs(b.createdAt) - parseIsoTimestampMs(a.createdAt))
    .slice(0, limit);
}

export function mergeCuratorHistoryMaps(
  cloudMap: Record<string, CuratorHistoryEntry[]> | undefined,
  localMap: Record<string, CuratorHistoryEntry[]> | undefined,
  validProfileIds: readonly string[],
  limit = MAX_CLOUD_CURATOR_HISTORY
): Record<string, CuratorHistoryEntry[]> {
  const result: Record<string, CuratorHistoryEntry[]> = {};
  for (const pid of validProfileIds) {
    const merged = sanitizeCuratorHistoryList(
      [...(localMap?.[pid] ?? []), ...(cloudMap?.[pid] ?? [])],
      limit
    );
    if (merged.length > 0) {
      result[pid] = merged;
    }
  }
  return result;
}

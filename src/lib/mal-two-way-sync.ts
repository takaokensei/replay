import { buildApiUrl } from './api.ts';
import type { GameFormInput, GameItem, GameStatus } from './games-logic.ts';

export interface MalWriteBackPayload {
  status?: GameStatus;
  episodesWatched?: number;
  rating?: number | null;
  startDate?: string | null;
  finishDate?: string | null;
}

export interface AnimeCardWatchDate {
  isoDate: string;
  kind: 'completed' | 'watched';
}

const MAL_EXT_ID_RE = /^mal:(\d+)$/i;

export function extractMalId(externalId?: string | null): number | null {
  if (typeof externalId !== 'string') return null;
  const match = MAL_EXT_ID_RE.exec(externalId.trim());
  if (!match) return null;
  const id = Number(match[1]);
  return Number.isInteger(id) && id > 0 && id <= 10_000_000 ? id : null;
}

/**
 * Computes the minimal MyAnimeList v2 write-back payload when a user edits an anime
 * inside REPLAY (episode +1, manual episode target, status change, star rating).
 * Returns null if the change does not affect any MAL-synced field or if the item
 * has no MAL ID.
 */
export function buildMalPatchFromGameMutation(
  existing: Pick<
    GameItem,
    'mediaType' | 'externalId' | 'status' | 'episodesWatched' | 'rating'
  >,
  patch: Partial<GameFormInput>,
  todayIso: string = new Date().toISOString().slice(0, 10)
): { malId: number; payload: MalWriteBackPayload } | null {
  if (existing.mediaType !== 'anime') return null;
  const malId = extractMalId(patch.externalId ?? existing.externalId);
  if (!malId) return null;

  const payload: MalWriteBackPayload = {};
  let hasRelevantChange = false;

  if (patch.status !== undefined && patch.status !== existing.status) {
    payload.status = patch.status;
    hasRelevantChange = true;
    if (patch.status === 'completed') {
      payload.finishDate = todayIso;
    } else if (
      patch.status === 'playing' &&
      (existing.episodesWatched ?? 0) === 0
    ) {
      payload.startDate = todayIso;
    }
  }

  if (
    patch.episodesWatched !== undefined &&
    patch.episodesWatched !== existing.episodesWatched
  ) {
    payload.episodesWatched = Math.max(0, Math.round(patch.episodesWatched));
    hasRelevantChange = true;
    if ((existing.episodesWatched ?? 0) === 0 && payload.episodesWatched > 0) {
      payload.startDate = payload.startDate ?? todayIso;
    }
  }

  if (patch.rating !== undefined && patch.rating !== existing.rating) {
    payload.rating = patch.rating;
    hasRelevantChange = true;
  }

  if (!hasRelevantChange) return null;
  return { malId, payload };
}

/**
 * Formats an anime's verified watch or completion date into a discreet,
 * localized single-line caption suitable for library cards.
 */
export function formatAnimeCardWatchDate(
  dateInfo: AnimeCardWatchDate | null | undefined,
  locale: 'pt-BR' | 'en' | 'ja' = 'pt-BR',
  referenceYear: number = new Date().getFullYear()
): string | null {
  if (!dateInfo?.isoDate) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateInfo.isoDate.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const dateObj = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  const includeYear = year !== referenceYear;

  try {
    const formatted = new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'short',
      ...(includeYear ? { year: 'numeric' } : {}),
      timeZone: 'UTC',
    })
      .format(dateObj)
      .replace(/\.$/, '');

    if (dateInfo.kind === 'completed') {
      if (locale === 'en') return `Finished ${formatted}`;
      if (locale === 'ja') return `完了 ${formatted}`;
      return `Concluído em ${formatted}`;
    }
    if (locale === 'en') return `Watched ${formatted}`;
    if (locale === 'ja') return `視聴 ${formatted}`;
    return `Visto em ${formatted}`;
  } catch {
    return dateInfo.isoDate;
  }
}

export interface MalPushResult {
  ok: boolean;
  unauthorized?: boolean;
  error?: string;
}

export async function pushAnimeUpdateToMal(
  malId: number,
  payload: MalWriteBackPayload
): Promise<MalPushResult> {
  try {
    const res = await fetch(buildApiUrl(`/api/auth/mal/list/${malId}`), {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.status === 401) {
      return { ok: false, unauthorized: true };
    }
    if (!res.ok) {
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      return { ok: false, error: json.error || 'MAL sync error' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Network error syncing to MAL' };
  }
}

export async function deleteAnimeFromMal(malId: number): Promise<MalPushResult> {
  try {
    const res = await fetch(buildApiUrl(`/api/auth/mal/list/${malId}`), {
      method: 'DELETE',
      credentials: 'include',
    });
    if (res.status === 401) {
      return { ok: false, unauthorized: true };
    }
    if (!res.ok) {
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      return { ok: false, error: json.error || 'MAL delete error' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Network error removing from MAL' };
  }
}

import type { GoogleDriveItem } from './google-drive.ts';
import { formatCleanEpisodeTitle } from './player-utils.ts';

export type DriveEpisodeCategory = 'episode' | 'special' | 'extra';

export interface OfficialAnimeEpisodeMeta {
  number: number;
  title: string;
  titleJapanese?: string | null;
  aired?: string | null;
  filler?: boolean;
  recap?: boolean;
}

export interface ClassifiedDriveEpisode {
  item: GoogleDriveItem;
  category: DriveEpisodeCategory;
  episodeNumber: number | null;
  seasonNumber: number | null;
  specialLabel: string | null;
  qualityBadge: string | null;
  versionTag: string | null;
  /** True when the file is a Google Drive duplicate copy (e.g. ` (1)`) and another copy of the same episode exists */
  isDuplicateCopy: boolean;
  copyNumber: number | null;
  displayTitle: string;
  subtitleLine: string | null;
  officialMeta: OfficialAnimeEpisodeMeta | null;
}

export interface OrganizedDriveEpisodeCollection {
  episodes: ClassifiedDriveEpisode[];
  specials: ClassifiedDriveEpisode[];
  extras: ClassifiedDriveEpisode[];
  duplicates: ClassifiedDriveEpisode[];
  /** Primary watchable playlist ordered cleanly (deduplicated main episodes first, then specials) */
  primaryPlaylist: ClassifiedDriveEpisode[];
  /** Every item classified and sorted */
  all: ClassifiedDriveEpisode[];
}

const EXTRA_PATTERN =
  /(?:^|[\s._\-[(\]])(ncop|nced|creditless|textless|clean\s*(?:op|ed|opening|ending)|opening\s*\d*|ending\s*\d*|pv\s*\d*|cm\s*\d*|trailer|teaser|commercial|promo|menu|bd\s*menu|preview|next\s*episode\s*preview|web\s*preview|audio\s*commentary|commentary|behind\s*the\s*scenes|interview|making\s*of|bonus|extras?)(?:$|[\s._\-\])])/i;

const SPECIAL_PATTERN =
  /(?:^|[\s._\-[(\]])(ova|oad|ona|special|specials|sp\s*\d+|ex\s*\d+|recap|summary|prologue|epilogue|episode\s*0|ep\.?\s*0\b|00\b|movie|film|picture\s*drama|mini\s*anime|chibi|short|omake|digest)(?:$|[\s._\-\])])/i;

/**
 * Extracts technical release tags (resolution + source like `1080p Blu-Ray`, `4K UHD`, `720p WEB`)
 * as a clean compact badge.
 */
export function extractQualityBadge(filename: string): string | null {
  const resMatch =
    filename.match(/\b(2160p|4k|uhd)\b/i) ??
    filename.match(/\b1920\s*[x×]\s*1080\b|\b(1080p)\b/i) ??
    filename.match(/\b1280\s*[x×]\s*720\b|\b(720p)\b/i) ??
    filename.match(/\b(480p)\b/i);

  let res: string | null = null;
  if (resMatch) {
    const raw = resMatch[0].toLowerCase();
    if (raw.includes('2160') || raw.includes('4k') || raw.includes('uhd')) res = '4K';
    else if (raw.includes('1080')) res = '1080p';
    else if (raw.includes('720')) res = '720p';
    else if (raw.includes('480')) res = '480p';
  }

  const isBluray = /\b(blu-?ray|bdrip|bdremux|bd)\b/i.test(filename);
  const isWeb = /\b(web-?dl|webrip)\b/i.test(filename);
  const source = isBluray ? 'Blu-Ray' : isWeb ? 'WEB' : null;

  if (res && source) return `${res} ${source}`;
  return res ?? source;
}

/**
 * Detects Google Drive duplicate suffixes like ` (1)`, ` (2)` appended when
 * identical filenames were uploaded more than once.
 */
export function extractDriveCopyNumber(filename: string): number | null {
  const stem = filename.replace(/\.[^.]+$/, '').trim();
  const match = stem.match(/\s*\((\d{1,2})\)$/);
  if (!match) return null;
  const n = Number(match[1]);
  return Number.isInteger(n) && n >= 1 && n <= 20 ? n : null;
}

/**
 * Strips release tags, dimensions (`1920x1080`), checksums (`[A1B2C3D4]`),
 * Google Drive duplicate suffixes (` (1)`), and known anime title prefixes
 * to robustly identify the episode number of virtually any anime release.
 */
export function extractSmartEpisodeNumber(
  filename: string,
  animeTitle?: string
): number | null {
  // Never misclassify NCOP/NCED/PV/CM/Menu extras as main episode numbers
  if (EXTRA_PATTERN.test(filename)) {
    return null;
  }

  let stem = filename
    .replace(/\.[^.]+$/, '')
    .replace(/\s*\(\d{1,2}\)$/, '') // strip Google Drive duplicate suffix " (1)"
    .replace(/\[[^\]]*]/g, ' ')
    .replace(
      /\([^)]*(?:1920x1080|1280x720|3840x2160|1080p|720p|480p|2160p|4k|uhd|x264|x265|h264|h265|hevc|av1|flac|aac|opus|ac3|dts|web-?dl|webrip|bdrip|bd|blu-?ray|remux|10bit|8bit|dual|multi|sub|dub|eng|jpn|por|pt-br)[^)]*\)/gi,
      ' '
    )
    .replace(/\b(?:1920x1080|1280x720|3840x2160|1080p|720p|480p|2160p|4k|x264|x265|h264|h265|hevc|10bit|8bit|blu-?ray)\b/gi, ' ')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Remove empty leftover parentheses
  stem = stem.replace(/\(\s*\)/g, ' ').replace(/\s+/g, ' ').trim();

  // 1. Explicit S01E02 or 1x02
  const seasonEp =
    stem.match(/\bS\d{1,2}\s*E(\d{1,4})(?:v\d+)?\b/i) ??
    stem.match(/\b(\d{1,2})x(\d{1,4})(?:v\d+)?\b/i);
  if (seasonEp) {
    const rawNum = seasonEp[2] ?? seasonEp[1];
    const n = Number(rawNum);
    if (Number.isInteger(n) && n > 0 && n <= 3000) return n;
  }

  // 2. Explicit Ep / Episode / Episódio / #02
  const epWord = stem.match(
    /\b(?:episode|epis[oó]dio|ep\.?|cap\.?)\s*#?\s*0*(\d{1,4})(?:v\d+)?\b/i
  );
  if (epWord) {
    const n = Number(epWord[1]);
    if (Number.isInteger(n) && n > 0 && n <= 3000) return n;
  }

  // 3. Dash-separated number: "Bakemonogatari - 01", "Title - 04v2"
  const dashEp = stem.match(/(?:^|\s)[-–—]\s*0*(\d{1,4})(?:v\d+)?(?:\s|$)/i);
  if (dashEp) {
    const n = Number(dashEp[1]);
    if (Number.isInteger(n) && n > 0 && n <= 3000) return n;
  }

  // 4. Leading number: "01", "01 - Hitagi Crab", "02 (1920x1080 Blu-Ray )"
  const leading = stem.match(/^0*(\d{1,4})(?:v\d+)?(?:\s*[-–—._]|\s|$)/i);
  if (leading) {
    const n = Number(leading[1]);
    if (Number.isInteger(n) && n > 0 && n <= 3000 && !(n >= 1950 && n <= 2035)) {
      return n;
    }
  }

  // 5. Strip anime title prefix if provided (handles "Bakemonogatari 01", "Frieren 12")
  if (animeTitle && animeTitle.trim()) {
    const cleanTitleTokens = animeTitle
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter((t) => t.length >= 2);
    if (cleanTitleTokens.length > 0) {
      const normalizedStem = stem
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
      const prefixPhrase = cleanTitleTokens.join(' ');
      if (normalizedStem.startsWith(prefixPhrase)) {
        const rest = normalizedStem.slice(prefixPhrase.length).trim();
        const afterTitle = rest.match(/^0*(\d{1,4})(?:v\d+)?(?:\s|$)/i);
        if (afterTitle) {
          const n = Number(afterTitle[1]);
          if (Number.isInteger(n) && n > 0 && n <= 3000 && !(n >= 1950 && n <= 2035)) {
            return n;
          }
        }
      }
    }
  }

  // 6. Trailing standalone episode number like "Bakemonogatari 01" or "Nisekoi 14v2"
  const trailing = stem.match(/\s+0*(\d{1,4})(?:v\d+)?$/i);
  if (trailing) {
    const n = Number(trailing[1]);
    // Avoid mistaking release years (1980..2035) for episode numbers
    if (Number.isInteger(n) && n > 0 && n <= 1900) {
      return n;
    }
  }

  return null;
}

function extractSpecialTag(filename: string): string | null {
  const match = filename.match(
    /\b(ncop\s*\d*|nced\s*\d*|ova\s*\d*|oad\s*\d*|special\s*\d*|sp\s*\d+|pv\s*\d*|cm\s*\d*|recap\s*\d*|prologue|epilogue|menu|trailer|preview|commentary|omake|bonus)\b/i
  );
  if (!match) return null;
  return match[1].replace(/\s+/g, ' ').trim().toUpperCase();
}

function extractSeasonTag(filename: string): number | null {
  const match =
    filename.match(/\bS0*(\d{1,2})\s*E\d{1,4}\b/i) ??
    filename.match(/\b(?:season|temporada)\s*0*(\d{1,2})\b/i);
  if (!match) return null;
  const n = Number(match[1]);
  return Number.isInteger(n) && n >= 1 && n <= 25 ? n : null;
}

function extractVersionTag(filename: string): string | null {
  const match = filename.match(/\b\d{1,4}(v[2-9])\b/i);
  return match ? match[1].toLowerCase() : null;
}

export function classifyDriveEpisode(
  item: GoogleDriveItem,
  animeTitle: string,
  officialEpisodesByNumber?: ReadonlyMap<number, OfficialAnimeEpisodeMeta>,
  locale: 'pt-BR' | 'en' | 'ja' = 'pt-BR'
): ClassifiedDriveEpisode {
  const qualityBadge = extractQualityBadge(item.name);
  const copyNumber = extractDriveCopyNumber(item.name);
  const versionTag = extractVersionTag(item.name);
  const seasonNumber = extractSeasonTag(item.name);
  const specialLabel = extractSpecialTag(item.name);

  let category: DriveEpisodeCategory = 'episode';
  if (EXTRA_PATTERN.test(item.name)) {
    category = 'extra';
  } else if (SPECIAL_PATTERN.test(item.name)) {
    category = 'special';
  }

  const parsedNum =
    category === 'extra'
      ? null
      : extractSmartEpisodeNumber(item.name, animeTitle) ?? item.episodeNumber;

  // If it's classified as 'episode' but has no episode number AND has a special/extra label, reclassify
  if (category === 'episode' && parsedNum === null && specialLabel) {
    category = 'extra';
  }

  const officialMeta =
    category === 'episode' && parsedNum !== null
      ? officialEpisodesByNumber?.get(parsedNum) ?? null
      : null;

  const cleanFileSub = formatCleanEpisodeTitle(item.name, animeTitle, parsedNum);

  let displayTitle: string;
  if (category === 'episode' && parsedNum !== null) {
    if (officialMeta?.title) {
      displayTitle = officialMeta.title;
    } else if (
      cleanFileSub &&
      !/^\d{1,3}\s*(?:\(|$)/.test(cleanFileSub) &&
      !/^\(?1920x1080|blu-?ray\)?$/i.test(cleanFileSub)
    ) {
      displayTitle = cleanFileSub;
    } else {
      displayTitle =
        locale === 'pt-BR'
          ? `Episódio ${parsedNum}`
          : locale === 'ja'
            ? `第${parsedNum}話`
            : `Episode ${parsedNum}`;
    }
  } else if (category === 'special') {
    displayTitle =
      cleanFileSub ||
      specialLabel ||
      (locale === 'pt-BR' ? 'Especial' : locale === 'ja' ? 'スペシャル' : 'Special');
  } else {
    displayTitle =
      cleanFileSub ||
      specialLabel ||
      item.name.replace(/\.[^.]+$/, '');
  }

  const subtitleParts: string[] = [];
  if (qualityBadge) subtitleParts.push(qualityBadge);
  if (versionTag) subtitleParts.push(versionTag.toUpperCase());
  if (officialMeta?.filler) {
    subtitleParts.push(locale === 'pt-BR' ? 'Filler' : 'Filler');
  } else if (officialMeta?.recap) {
    subtitleParts.push(locale === 'pt-BR' ? 'Resumo' : 'Recap');
  }

  return {
    item: {
      ...item,
      episodeNumber: category === 'episode' ? parsedNum : null,
    },
    category,
    episodeNumber: parsedNum,
    seasonNumber,
    specialLabel,
    qualityBadge,
    versionTag,
    isDuplicateCopy: false,
    copyNumber,
    displayTitle,
    subtitleLine: subtitleParts.length > 0 ? subtitleParts.join(' · ') : null,
    officialMeta,
  };
}

/**
 * Organizes a raw Google Drive folder listing into clean, deduplicated, numerically
 * ordered Episodes, Specials/OVAs, Extras (NCOP/NCED/PV/Menus), and Duplicate Copies.
 *
 * When a folder has both `01 (1920x1080 Blu-Ray ).mkv` AND `01 (1920x1080 Blu-Ray ) (1).mkv`,
 * keeps the cleaner/primary version in `episodes` and moves the duplicate copy into `duplicates`
 * so the user sees a clean 1..15 episode grid instead of 36 cluttered entries.
 */
export function organizeDriveEpisodes(
  items: readonly GoogleDriveItem[],
  animeTitle: string,
  officialEpisodesByNumber?: ReadonlyMap<number, OfficialAnimeEpisodeMeta>,
  locale: 'pt-BR' | 'en' | 'ja' = 'pt-BR'
): OrganizedDriveEpisodeCollection {
  const classified = items.map((item) =>
    classifyDriveEpisode(item, animeTitle, officialEpisodesByNumber, locale)
  );

  // Sort chronologically/numerically before deduplicating so the best primary copy wins
  const compareEntries = (a: ClassifiedDriveEpisode, b: ClassifiedDriveEpisode) => {
    if (a.category !== b.category) {
      const rank: Record<DriveEpisodeCategory, number> = {
        episode: 0,
        special: 1,
        extra: 2,
      };
      return rank[a.category] - rank[b.category];
    }
    if (a.seasonNumber !== null && b.seasonNumber !== null && a.seasonNumber !== b.seasonNumber) {
      return a.seasonNumber - b.seasonNumber;
    }
    if (a.episodeNumber !== null && b.episodeNumber !== null && a.episodeNumber !== b.episodeNumber) {
      return a.episodeNumber - b.episodeNumber;
    }
    if (a.episodeNumber !== null && b.episodeNumber === null) return -1;
    if (a.episodeNumber === null && b.episodeNumber !== null) return 1;

    // Prefer non-copy (copyNumber === null) over Google Drive "(1)" copies
    const copyA = a.copyNumber ?? 0;
    const copyB = b.copyNumber ?? 0;
    if (copyA !== copyB) return copyA - copyB;

    // Prefer higher version tag (v2 > v1) or larger file size (higher quality encode)
    const sizeA = a.item.sizeBytes ?? 0;
    const sizeB = b.item.sizeBytes ?? 0;
    if (sizeA !== sizeB) return sizeB - sizeA;

    return a.item.name.localeCompare(b.item.name, undefined, {
      numeric: true,
      sensitivity: 'base',
    });
  };

  classified.sort(compareEntries);

  const episodes: ClassifiedDriveEpisode[] = [];
  const specials: ClassifiedDriveEpisode[] = [];
  const extras: ClassifiedDriveEpisode[] = [];
  const duplicates: ClassifiedDriveEpisode[] = [];

  const seenEpisodeKeys = new Set<string>();

  for (const entry of classified) {
    if (entry.category === 'episode' && entry.episodeNumber !== null) {
      const epKey = `${entry.seasonNumber ?? 0}:${entry.episodeNumber}`;
      if (seenEpisodeKeys.has(epKey)) {
        entry.isDuplicateCopy = true;
        duplicates.push(entry);
        continue;
      }
      seenEpisodeKeys.add(epKey);
      episodes.push(entry);
    } else if (entry.category === 'special') {
      specials.push(entry);
    } else if (entry.category === 'extra') {
      extras.push(entry);
    } else {
      // Unnumbered video that didn't match special/extra -> keep in episodes if few episodes exist, else extras
      episodes.push(entry);
    }
  }

  const primaryPlaylist = [...episodes, ...specials];
  const all = [...episodes, ...specials, ...extras, ...duplicates];

  return {
    episodes,
    specials,
    extras,
    duplicates,
    primaryPlaylist: primaryPlaylist.length > 0 ? primaryPlaylist : all,
    all,
  };
}

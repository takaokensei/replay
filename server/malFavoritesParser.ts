export interface MalFavoriteAnimeEntry {
  malId: number;
  title: string;
  imageUrl: string | null;
}

export interface MalFavoriteCharacterEntry {
  malId: number;
  name: string;
  imageUrl: string | null;
}

export interface MalFavoritesPayload {
  anime: MalFavoriteAnimeEntry[];
  characters: MalFavoriteCharacterEntry[];
}

function cleanHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

function normalizeMalImage(
  rawUrl: string | null | undefined,
  isSafeUrl: (url: string) => boolean
): string | null {
  if (!rawUrl) return null;
  if (/spacer\.gif|qm_50|icon-banned|questionmark/i.test(rawUrl)) return null;
  const upgraded = rawUrl.replace(/\/r\/\d+x\d+\//, '/').split('?')[0];
  return isSafeUrl(upgraded) ? upgraded : null;
}

function extractImgFromSnippet(
  snippet: string,
  isSafeUrl: (url: string) => boolean
): string | null {
  const patterns = [
    /data-src="(https:\/\/cdn\.myanimelist\.net\/(?:r\/\d+x\d+\/)?images\/[^"]+)"/i,
    /data-bg="(https:\/\/cdn\.myanimelist\.net\/(?:r\/\d+x\d+\/)?images\/[^"]+)"/i,
    /url\(['"]?(https:\/\/cdn\.myanimelist\.net\/(?:r\/\d+x\d+\/)?images\/[^'")]+)['"]?\)/i,
    /\bsrc="(https:\/\/cdn\.myanimelist\.net\/(?:r\/\d+x\d+\/)?images\/[^"]+)"/i,
  ];
  for (const regex of patterns) {
    const match = snippet.match(regex);
    const candidate = normalizeMalImage(match?.[1], isSafeUrl);
    if (candidate) return candidate;
  }
  return null;
}

function extractBalancedUlAfterMarker(html: string, markerRegex: RegExp): string | null {
  const marker = markerRegex.exec(html);
  if (!marker) return null;
  const tail = html.slice(marker.index);
  const ulMatch = /<ul\b[^>]*>[\s\S]*?<\/ul>/i.exec(tail);
  return ulMatch ? ulMatch[0] : null;
}

function parseFavEntriesFromListHtml(
  sectionHtml: string,
  kind: 'anime' | 'character',
  limit: number,
  isSafeUrl: (url: string) => boolean
): Array<{ id: number; name: string; imageUrl: string | null }> {
  const items: Array<{ id: number; name: string; imageUrl: string | null }> = [];
  const seen = new Set<number>();

  // Strategy A: standard <li> items inside <ul class="fav-slide"> or <ul class="favorites-list">
  const liRegex = /<li\b[^>]*>[\s\S]*?<\/li>/gi;
  let liMatch: RegExpExecArray | null;
  while ((liMatch = liRegex.exec(sectionHtml)) !== null && items.length < limit) {
    const block = liMatch[0];
    const linkMatch =
      kind === 'anime'
        ? block.match(
            /href="(?:https?:\/\/myanimelist\.net)?\/anime\/(\d+)(?:\/[^"]*)?"/i
          )
        : block.match(
            /href="(?:https?:\/\/myanimelist\.net)?\/character\/(\d+)(?:\/[^"]*)?"/i
          );
    if (!linkMatch) continue;
    const id = Number(linkMatch[1]);
    if (!id || seen.has(id)) continue;

    const spanTitleMatch = block.match(
      /<(?:span|div|a)[^>]*class="[^"]*(?:title|name)[^"]*"[^>]*>([\s\S]*?)<\/(?:span|div|a)>/i
    );
    const titleAttrMatch = block.match(/(?:data-title|title)="([^"]{1,180})"/i);
    const imgAltMatch = block.match(/alt="([^"]{1,180})"/i);
    const rawTitle = (
      spanTitleMatch?.[1] ??
      titleAttrMatch?.[1] ??
      imgAltMatch?.[1] ??
      ''
    )
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!rawTitle) continue;

    seen.add(id);
    items.push({
      id,
      name: cleanHtmlEntities(rawTitle),
      imageUrl: extractImgFromSnippet(block, isSafeUrl),
    });
  }

  return items;
}

function parseFavBoxesFromFavoritesPage(
  html: string,
  kind: 'anime' | 'character',
  limit: number,
  isSafeUrl: (url: string) => boolean
): Array<{ id: number; name: string; imageUrl: string | null }> {
  const headingRegex =
    kind === 'anime'
      ? /<div[^>]*class="[^"]*boxlist-container[^"]*anime[^"]*"[^>]*>|<h2[^>]*>\s*Anime\b/i
      : /<div[^>]*class="[^"]*boxlist-container[^"]*character[^"]*"[^>]*>|<h2[^>]*>\s*Characters?\b/i;

  const startMatch = headingRegex.exec(html);
  if (!startMatch) return [];

  const sliceAfter = html.slice(startMatch.index, startMatch.index + 32_000);
  // Stop before the next major section heading if present
  const nextSectionIdx = sliceAfter.slice(24).search(/<h2\b|<div[^>]*class="[^"]*boxlist-container/i);
  const scope = nextSectionIdx > 0 ? sliceAfter.slice(0, nextSectionIdx + 24) : sliceAfter;

  const items: Array<{ id: number; name: string; imageUrl: string | null }> = [];
  const seen = new Set<number>();

  // Dedicated /profile/{user}/favorites renders `.boxlist` cards
  const cardRegex = /<div\b[^>]*class="[^"]*boxlist\b[^"]*"[^>]*>[\s\S]*?(?=<div\b[^>]*class="[^"]*boxlist\b|$)/gi;
  let match: RegExpExecArray | null;
  while ((match = cardRegex.exec(scope)) !== null && items.length < limit) {
    const block = match[0];
    const linkMatch =
      kind === 'anime'
        ? block.match(
            /href="(?:https?:\/\/myanimelist\.net)?\/anime\/(\d+)(?:\/[^"]*)?"/i
          )
        : block.match(
            /href="(?:https?:\/\/myanimelist\.net)?\/character\/(\d+)(?:\/[^"]*)?"/i
          );
    if (!linkMatch) continue;
    const id = Number(linkMatch[1]);
    if (!id || seen.has(id)) continue;

    const anchorTitle = block.match(
      kind === 'anime'
        ? /<a[^>]*href="(?:https?:\/\/myanimelist\.net)?\/anime\/\d+[^"]*"[^>]*class="[^"]*title[^"]*"[^>]*>([\s\S]*?)<\/a>/i
        : /<a[^>]*href="(?:https?:\/\/myanimelist\.net)?\/character\/\d+[^"]*"[^>]*class="[^"]*title[^"]*"[^>]*>([\s\S]*?)<\/a>/i
    );
    const titleAttrMatch = block.match(/(?:data-title|title)="([^"]{1,180})"/i);
    const imgAltMatch = block.match(/alt="([^"]{1,180})"/i);
    const rawTitle = (
      anchorTitle?.[1] ??
      titleAttrMatch?.[1] ??
      imgAltMatch?.[1] ??
      ''
    )
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!rawTitle) continue;

    seen.add(id);
    items.push({
      id,
      name: cleanHtmlEntities(rawTitle),
      imageUrl: extractImgFromSnippet(block, isSafeUrl),
    });
  }

  return items;
}

/**
 * Parses MyAnimeList public favorites from either `/profile/{username}` (slider markup
 * with `#anime_favorites` / `#character_favorites`) or `/profile/{username}/favorites`
 * (`boxlist-container` markup).
 */
export function parseMalFavoritesHtml(
  html: string,
  isSafeUrl: (url: string) => boolean = (u) => u.startsWith('https://')
): MalFavoritesPayload {
  const anime: MalFavoriteAnimeEntry[] = [];
  const characters: MalFavoriteCharacterEntry[] = [];
  const seenAnime = new Set<number>();
  const seenChars = new Set<number>();

  // 1. Primary MAL profile slider blocks: <div id="anime_favorites"> ... <ul class="fav-slide">...</ul>
  const animeUl =
    extractBalancedUlAfterMarker(html, /id=["']anime_favorites["']/i) ??
    extractBalancedUlAfterMarker(html, /class=["'][^"']*favorites-list[^"']*anime[^"']*["']/i);
  if (animeUl) {
    for (const item of parseFavEntriesFromListHtml(animeUl, 'anime', 10, isSafeUrl)) {
      if (!seenAnime.has(item.id)) {
        seenAnime.add(item.id);
        anime.push({ malId: item.id, title: item.name, imageUrl: item.imageUrl });
      }
    }
  }

  const charUl =
    extractBalancedUlAfterMarker(html, /id=["']character_favorites["']/i) ??
    extractBalancedUlAfterMarker(
      html,
      /class=["'][^"']*favorites-list[^"']*characters?[^"']*["']/i
    );
  if (charUl) {
    for (const item of parseFavEntriesFromListHtml(charUl, 'character', 10, isSafeUrl)) {
      if (!seenChars.has(item.id)) {
        seenChars.add(item.id);
        characters.push({ malId: item.id, name: item.name, imageUrl: item.imageUrl });
      }
    }
  }

  // 2. Fallback: dedicated `/profile/{username}/favorites` boxlist markup
  if (anime.length === 0) {
    for (const item of parseFavBoxesFromFavoritesPage(html, 'anime', 10, isSafeUrl)) {
      if (!seenAnime.has(item.id)) {
        seenAnime.add(item.id);
        anime.push({ malId: item.id, title: item.name, imageUrl: item.imageUrl });
      }
    }
  }
  if (characters.length === 0) {
    for (const item of parseFavBoxesFromFavoritesPage(html, 'character', 10, isSafeUrl)) {
      if (!seenChars.has(item.id)) {
        seenChars.add(item.id);
        characters.push({ malId: item.id, name: item.name, imageUrl: item.imageUrl });
      }
    }
  }

  return { anime, characters };
}

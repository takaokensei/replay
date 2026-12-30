import type express from 'express';
import {
  buildSteamHeroUrl,
  buildSteamLibraryCoverUrl,
  isSafeCoverUrl,
  normalizeCharacterNameKey,
  sortAnimeCharactersByMalFavorites,
  type AnimeCatalogSearchResult,
  type AnimeDetailsPayload,
  type CatalogGameDetails,
  type CatalogSearchResult,
} from '../src/lib/games-logic.ts';
import { assessWallpaperQuality } from '../src/lib/wallpapers.ts';
import {
  buildAnimeTitleAliases,
  buildPrecisionWallhavenQuery,
  evaluateWallhavenCandidate,
  isHighResLandscapeDimensions,
  type WallhavenTagInfo,
} from './wallpaperCurator.ts';
import {
  cleanHtmlEntities,
  mapSteamGenreToPt,
  normalizeTenraiAnime,
  parseSteamReleaseYear,
  setBoundedCache,
  USERNAME_PATTERN,
} from './serverUtils.ts';
import { asPlainObject, readResponseTextWithLimit } from './apiSecurity.ts';
import {
  resolveGameCoversBatch,
  type BatchCoverResolveItem,
} from './gameCoverResolver.ts';
import { resolveGameWallpapers } from './gameWallpaperResolver.ts';

async function verifyHighResYoutubeThumb(videoId: string): Promise<string | null> {
  const cleanId = videoId.trim();
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(cleanId)) return null;
  const candidate = `https://i.ytimg.com/vi/${cleanId}/maxresdefault.jpg`;
  try {
    const head = await fetch(candidate, {
      method: 'HEAD',
      signal: AbortSignal.timeout(2200),
    });
    if (!head.ok) return null;
    const len = Number(head.headers.get('content-length') ?? '0');
    // YouTube's 120x90 grey fallback placeholder is ~1KB; real 1280x720 HD stills are > 45KB
    if (Number.isFinite(len) && len > 0 && len < 45_000) return null;
    return candidate;
  } catch {
    return null;
  }
}

type ServerWallpaperEntry = {
  id: string;
  url: string;
  label: string;
  source: 'anilist' | 'kitsu' | 'wallhaven' | 'mal';
  aspect: 'wide' | 'portrait';
  width?: number | null;
  height?: number | null;
  qualityScore: number;
};

/**
 * Registers Game & Anime catalog search, details, wallpapers, batch banners,
 * MAL official community scores, character bio lookup, and next airing schedules.
 */
export function registerCatalogRoutes(app: express.Express): void {
  const catalogSearchCache = new Map<
    string,
    { expiresAt: number; results: CatalogSearchResult[] }
  >();
  const catalogDetailsCache = new Map<
    number,
    { expiresAt: number; details: CatalogGameDetails }
  >();
  const animeSearchCache = new Map<
    string,
    { expiresAt: number; results: AnimeCatalogSearchResult[] }
  >();
  const animeDetailsCache = new Map<
    number,
    { expiresAt: number; details: AnimeDetailsPayload }
  >();
  const animeWallpapersCache = new Map<
    number,
    { expiresAt: number; wallpapers: ServerWallpaperEntry[] }
  >();
  const animeBannerBatchCache = new Map<
    number,
    { url: string | null; expiresAt: number }
  >();
  const malUserScoresCache = new Map<
    string,
    { scores: Record<string, number>; expiresAt: number }
  >();
  const characterDetailCache = new Map<
    string,
    {
      character: AnimeDetailsPayload['characters'] extends
        | Array<infer T>
        | undefined
        ? T & { animeTitle?: string | null }
        : never;
      expiresAt: number;
    }
  >();
  const animeAiringBatchCache = new Map<
    number,
    | { airingAt: number; episode: number; expiresAt: number }
    | { none: true; expiresAt: number }
  >();

  app.get('/api/catalog/search', async (req, res) => {
    try {
      const rawQuery = String(req.query.q ?? '').trim();
      if (rawQuery.length < 2 || rawQuery.length > 80) {
        res.json({ results: [] });
        return;
      }

      const cacheKey = rawQuery.toLowerCase();
      const cached = catalogSearchCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        res.json({ results: cached.results });
        return;
      }

      const url = new URL('https://store.steampowered.com/api/storesearch/');
      url.searchParams.set('term', rawQuery);
      url.searchParams.set('l', 'brazilian');
      url.searchParams.set('cc', 'BR');

      const response = await fetch(url.toString(), {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(6000),
      });

      if (!response.ok) {
        res.status(502).json({ error: 'Catálogo indisponível no momento.' });
        return;
      }

      const data = (await response.json()) as {
        items?: Array<{ id?: number; name?: string; tiny_image?: string }>;
      };

      const results: CatalogSearchResult[] = (data.items ?? [])
        .filter(
          (item): item is { id: number; name: string; tiny_image?: string } =>
            typeof item.id === 'number' &&
            Number.isInteger(item.id) &&
            item.id > 0 &&
            typeof item.name === 'string' &&
            item.name.trim().length > 0
        )
        .slice(0, 8)
        .map((item) => ({
          appId: item.id,
          title: item.name.trim(),
          coverUrl: buildSteamLibraryCoverUrl(item.id),
          fallbackCoverUrl: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${item.id}/header.jpg`,
          thumbnailUrl:
            typeof item.tiny_image === 'string' &&
            item.tiny_image.startsWith('https://')
              ? item.tiny_image
              : `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${item.id}/header.jpg`,
        }));

      setBoundedCache(catalogSearchCache, cacheKey, {
        expiresAt: Date.now() + 5 * 60_000,
        results,
      });

      res.json({ results });
    } catch (error) {
      console.error('GET /api/catalog/search error:', error);
      res.status(500).json({ error: 'Não foi possível buscar no catálogo.' });
    }
  });

  app.post('/api/catalog/resolve-covers', async (req, res) => {
    try {
      const body = asPlainObject(req.body);
      if (!body) {
        res.status(400).json({ error: 'Corpo JSON inválido.' });
        return;
      }
      const rawItems = body.items;
      if (!Array.isArray(rawItems) || rawItems.length === 0) {
        res.json({ resolved: [] });
        return;
      }

      const sanitized: BatchCoverResolveItem[] = [];
      for (const entry of rawItems.slice(0, 24)) {
        if (!entry || typeof entry !== 'object') continue;
        const obj = entry as { id?: unknown; title?: unknown };
        const validId =
          (typeof obj.id === 'number' && Number.isInteger(obj.id) && obj.id > 0) ||
          (typeof obj.id === 'string' && obj.id.trim().length > 0 && obj.id.trim().length <= 64);
        if (!validId) continue;
        if (typeof obj.title !== 'string') continue;
        const cleanTitle = obj.title
          .replace(/[\u0000-\u001f\u007f]/g, ' ')
          .trim()
          .slice(0, 140);
        if (cleanTitle.length < 2) continue;
        sanitized.push({
          id: typeof obj.id === 'string' ? obj.id.trim() : (obj.id as number),
          title: cleanTitle,
        });
      }

      if (sanitized.length === 0) {
        res.json({ resolved: [] });
        return;
      }

      const resolved = await resolveGameCoversBatch(sanitized, 4);
      res.json({ resolved });
    } catch (error) {
      console.error('POST /api/catalog/resolve-covers error:', error);
      res.status(500).json({ error: 'Não foi possível resolver as capas dos jogos.' });
    }
  });

  app.get('/api/catalog/wallpapers', async (req, res) => {
    try {
      const rawTitle = String(req.query.title ?? '')
        .replace(/[\u0000-\u001f\u007f]/g, ' ')
        .trim()
        .slice(0, 140);
      const rawAppId = Number(req.query.appId);
      const appId =
        Number.isInteger(rawAppId) && rawAppId > 0 ? rawAppId : null;

      if (rawTitle.length < 2 && !appId) {
        res.json({ wallpapers: [] });
        return;
      }

      const wallpapers = await resolveGameWallpapers({
        title: rawTitle,
        appId,
      });
      res.setHeader('Cache-Control', 'public, max-age=1800');
      res.json({ wallpapers });
    } catch (error) {
      console.error('GET /api/catalog/wallpapers error:', error);
      res
        .status(500)
        .json({ error: 'Não foi possível carregar os wallpapers do jogo.' });
    }
  });

  app.get('/api/catalog/details/:appId', async (req, res) => {
    try {
      const appId = Number(req.params.appId);
      if (!Number.isInteger(appId) || appId <= 0) {
        res.status(400).json({ error: 'Identificador do jogo inválido.' });
        return;
      }

      const cached = catalogDetailsCache.get(appId);
      if (cached && cached.expiresAt > Date.now()) {
        res.json({ details: cached.details });
        return;
      }

      const url = new URL('https://store.steampowered.com/api/appdetails');
      url.searchParams.set('appids', String(appId));
      url.searchParams.set('l', 'brazilian');

      const response = await fetch(url.toString(), {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(7000),
      });

      if (!response.ok) {
        res.status(502).json({ error: 'Detalhes indisponíveis no momento.' });
        return;
      }

      const json = (await response.json()) as Record<
        string,
        {
          success?: boolean;
          data?: {
            name?: string;
            developers?: string[];
            publishers?: string[];
            genres?: Array<{ description?: string }>;
            categories?: Array<{ description?: string }>;
            release_date?: { date?: string };
            short_description?: string;
            background_raw?: string;
            background?: string;
            metacritic?: { score?: number };
            achievements?: { total?: number };
            screenshots?: Array<{
              id?: number;
              path_thumbnail?: string;
              path_full?: string;
            }>;
          };
        }
      >;

      const entry = json[String(appId)];
      if (!entry?.success || !entry.data) {
        res.status(404).json({ error: 'Jogo não encontrado no catálogo.' });
        return;
      }

      const d = entry.data;
      const screenshots = (d.screenshots ?? [])
        .filter(
          (s): s is { id: number; path_thumbnail: string; path_full: string } =>
            typeof s.path_thumbnail === 'string' &&
            s.path_thumbnail.startsWith('https://') &&
            typeof s.path_full === 'string' &&
            s.path_full.startsWith('https://')
        )
        .slice(0, 6)
        .map((s, idx) => ({
          id: typeof s.id === 'number' ? s.id : idx,
          thumbnail: s.path_thumbnail,
          full: s.path_full,
        }));

      const rawBg = d.background_raw || d.background || null;
      const backgroundUrl =
        typeof rawBg === 'string' && rawBg.startsWith('https://')
          ? rawBg
          : null;

      const details: CatalogGameDetails = {
        appId,
        title: d.name?.trim() || '',
        developer: d.developers?.[0]?.trim() || 'Desenvolvedora desconhecida',
        publishers: (d.publishers ?? [])
          .map((p) => p.trim())
          .filter(Boolean)
          .slice(0, 2),
        genre: mapSteamGenreToPt(d.genres ?? []),
        releaseYear: parseSteamReleaseYear(d.release_date?.date),
        releaseDate: d.release_date?.date?.trim() || '',
        summary: cleanHtmlEntities(d.short_description || '').slice(0, 240),
        coverUrl: buildSteamLibraryCoverUrl(appId),
        heroUrl: buildSteamHeroUrl(appId),
        backgroundUrl,
        screenshots,
        categories: (d.categories ?? [])
          .map((c) => c.description?.trim() || '')
          .filter(Boolean)
          .slice(0, 4),
        metacriticScore:
          typeof d.metacritic?.score === 'number' ? d.metacritic.score : null,
        achievementsTotal:
          typeof d.achievements?.total === 'number'
            ? d.achievements.total
            : null,
        storeUrl: `https://store.steampowered.com/app/${appId}`,
      };

      setBoundedCache(catalogDetailsCache, appId, {
        expiresAt: Date.now() + 15 * 60_000,
        details,
      });

      res.json({ details });
    } catch (error) {
      console.error('GET /api/catalog/details error:', error);
      res.status(500).json({ error: 'Não foi possível carregar os detalhes.' });
    }
  });

  app.get('/api/anime/search', async (req, res) => {
    try {
      const rawQuery = String(req.query.q ?? '').trim();
      if (rawQuery.length < 2 || rawQuery.length > 100) {
        res.json({ results: [] });
        return;
      }

      const cacheKey = rawQuery.toLowerCase();
      const cached = animeSearchCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        res.json({ results: cached.results });
        return;
      }

      const tenraiKey = process.env.TENRAI_SERVER_KEY?.trim();
      const tenraiHeaders: Record<string, string> = {
        Accept: 'application/json',
      };
      if (tenraiKey) {
        tenraiHeaders['X-Server-Key'] = tenraiKey;
      }

      const tenraiUrl = new URL('https://api.tenrai.org/v1/anime');
      tenraiUrl.searchParams.set('q', rawQuery);
      tenraiUrl.searchParams.set('limit', '8');
      tenraiUrl.searchParams.set('sfw', 'true');

      let payload: { data?: Array<Record<string, unknown>> } | null = null;
      try {
        const response = await fetch(tenraiUrl.toString(), {
          headers: tenraiHeaders,
          signal: AbortSignal.timeout(6500),
        });
        if (response.ok) {
          payload = (await response.json()) as {
            data?: Array<Record<string, unknown>>;
          };
        }
      } catch {
        // Fallback to Jikan v4 below
      }

      if (!payload) {
        const jikanUrl = new URL('https://api.jikan.moe/v4/anime');
        jikanUrl.searchParams.set('q', rawQuery);
        jikanUrl.searchParams.set('limit', '8');
        jikanUrl.searchParams.set('sfw', 'true');
        const jikanRes = await fetch(jikanUrl.toString(), {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(6500),
        });
        if (!jikanRes.ok) {
          res
            .status(502)
            .json({ error: 'Catálogo de animes indisponível no momento.' });
          return;
        }
        payload = (await jikanRes.json()) as {
          data?: Array<Record<string, unknown>>;
        };
      }

      const results = (payload.data ?? [])
        .map(normalizeTenraiAnime)
        .filter((item): item is AnimeCatalogSearchResult => item !== null)
        .slice(0, 8);

      setBoundedCache(animeSearchCache, cacheKey, {
        expiresAt: Date.now() + 5 * 60_000,
        results,
      });

      res.json({ results });
    } catch (error) {
      console.error('GET /api/anime/search error:', error);
      res
        .status(500)
        .json({ error: 'Não foi possível buscar animes no momento.' });
    }
  });

  app.get('/api/anime/details/:malId', async (req, res) => {
    try {
      const malId = Number(req.params.malId);
      if (!Number.isInteger(malId) || malId <= 0 || malId > 10_000_000) {
        res.status(400).json({ error: 'ID de anime inválido.' });
        return;
      }

      const cached = animeDetailsCache.get(malId);
      if (cached && cached.expiresAt > Date.now()) {
        res.setHeader('Cache-Control', 'public, max-age=600');
        res.json({ details: cached.details });
        return;
      }

      let details: AnimeDetailsPayload | null = null;

      const fetchMalScore = async (): Promise<number | null> => {
        const fromTenrai = (async (): Promise<number> => {
          const tenraiKey = process.env.TENRAI_SERVER_KEY?.trim();
          const headers: Record<string, string> = {
            Accept: 'application/json',
          };
          if (tenraiKey) headers['X-Server-Key'] = tenraiKey;
          const tenraiRes = await fetch(
            `https://api.tenrai.org/v1/anime/${malId}`,
            {
              headers,
              signal: AbortSignal.timeout(3000),
            }
          );
          if (!tenraiRes.ok) throw new Error('tenrai_not_ok');
          const json = (await tenraiRes.json().catch(() => ({}))) as {
            data?: Record<string, unknown>;
          };
          const normalized = json.data ? normalizeTenraiAnime(json.data) : null;
          if (
            normalized?.score &&
            Number.isFinite(normalized.score) &&
            normalized.score > 0 &&
            normalized.score <= 10
          ) {
            return Math.round(normalized.score * 100) / 100;
          }
          throw new Error('tenrai_no_score');
        })();

        const fromJikan = (async (): Promise<number> => {
          const jikanRes = await fetch(
            `https://api.jikan.moe/v4/anime/${malId}`,
            {
              headers: { Accept: 'application/json' },
              signal: AbortSignal.timeout(3000),
            }
          );
          if (!jikanRes.ok) throw new Error('jikan_not_ok');
          const jikanJson = (await jikanRes.json().catch(() => ({}))) as {
            data?: { score?: number | null };
          };
          const rawScore = Number(jikanJson.data?.score);
          if (Number.isFinite(rawScore) && rawScore > 0 && rawScore <= 10) {
            return Math.round(rawScore * 100) / 100;
          }
          throw new Error('jikan_no_score');
        })();

        const fromMalHtml = (async (): Promise<number> => {
          const malRes = await fetch(`https://myanimelist.net/anime/${malId}`, {
            headers: {
              Accept: 'text/html',
              'User-Agent':
                'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            },
            signal: AbortSignal.timeout(3500),
          });
          if (!malRes.ok) throw new Error('mal_html_not_ok');
          const html = await readResponseTextWithLimit(malRes, 2 * 1024 * 1024);
          if (!html) throw new Error('mal_html_too_large');
          const match = html.match(
            /class="score-label[^"]*"[^>]*>(\d+(?:\.\d{1,2})?)</i
          );
          const parsed = match ? Number(match[1]) : NaN;
          if (Number.isFinite(parsed) && parsed > 0 && parsed <= 10) {
            return Math.round(parsed * 100) / 100;
          }
          throw new Error('mal_html_no_score');
        })();

        try {
          return await Promise.any([fromTenrai, fromJikan, fromMalHtml]);
        } catch {
          return null;
        }
      };

      try {
        const [alRes, malFavMap, malScore] = await Promise.all([
          fetch('https://graphql.anilist.co', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: JSON.stringify({
              query: `
                query ($idMal: Int) {
                  Media(idMal: $idMal, type: ANIME) {
                    title { native }
                    bannerImage
                    coverImage { extraLarge large }
                    trailer { id site thumbnail }
                    format
                    season
                    seasonYear
                    startDate { year }
                    duration
                    status
                    nextAiringEpisode { airingAt episode }
                    source
                    averageScore
                    episodes
                    genres
                    description(asHtml: false)
                    studios(isMain: true) { nodes { name } }
                    characters(sort: [FAVOURITES_DESC, ROLE], perPage: 12) {
                      edges {
                        role
                        voiceActors(language: JAPANESE, sort: [RELEVANCE, FAVOURITES_DESC]) {
                          id
                          name { full native }
                          image { medium }
                          languageV2
                        }
                        node {
                          id
                          name { full native alternative }
                          image { large medium }
                          description(asHtml: false)
                          age
                          gender
                          bloodType
                          dateOfBirth { month day }
                          favourites
                          siteUrl
                        }
                      }
                    }
                  }
                }
              `,
              variables: { idMal: malId },
            }),
            signal: AbortSignal.timeout(5500),
          }),
          (async (): Promise<Map<string, number>> => {
            const map = new Map<string, number>();
            try {
              const jikanCharsRes = await fetch(
                `https://api.jikan.moe/v4/anime/${malId}/characters`,
                {
                  headers: { Accept: 'application/json' },
                  signal: AbortSignal.timeout(750),
                }
              );
              if (!jikanCharsRes.ok) return map;
              const jikanJson = (await jikanCharsRes
                .json()
                .catch(() => ({}))) as {
                data?: Array<{
                  character?: { name?: string };
                  favorites?: number;
                }>;
              };
              for (const entry of jikanJson.data ?? []) {
                const name = entry?.character?.name?.trim() || '';
                const favs = Number(entry?.favorites);
                if (!name || !Number.isFinite(favs) || favs < 0) continue;
                const key = normalizeCharacterNameKey(name);
                if (key && (!map.has(key) || (map.get(key) ?? -1) < favs)) {
                  map.set(key, favs);
                }
              }
            } catch {
              // Silent graceful fallback to AniList favorites ordering
            }
            return map;
          })(),
          fetchMalScore(),
        ]);

        if (alRes.ok) {
          const alJson = (await alRes.json().catch(() => ({}))) as {
            data?: {
              Media?: {
                title?: { native?: string | null };
                bannerImage?: string | null;
                coverImage?: {
                  extraLarge?: string | null;
                  large?: string | null;
                };
                trailer?: {
                  id?: string | null;
                  site?: string | null;
                  thumbnail?: string | null;
                } | null;
                format?: string | null;
                season?: string | null;
                seasonYear?: number | null;
                startDate?: { year?: number | null };
                duration?: number | null;
                status?: string | null;
                nextAiringEpisode?: {
                  airingAt?: number | null;
                  episode?: number | null;
                } | null;
                source?: string | null;
                averageScore?: number | null;
                episodes?: number | null;
                genres?: string[];
                description?: string | null;
                studios?: { nodes?: Array<{ name?: string }> };
                characters?: {
                  edges?: Array<{
                    role?: string | null;
                    voiceActors?: Array<{
                      id?: number;
                      name?: { full?: string | null; native?: string | null };
                      image?: { medium?: string | null };
                      languageV2?: string | null;
                    }>;
                    node?: {
                      id?: number;
                      name?: {
                        full?: string | null;
                        native?: string | null;
                        alternative?: Array<string | null> | null;
                      };
                      image?: {
                        large?: string | null;
                        medium?: string | null;
                      };
                      description?: string | null;
                      age?: string | null;
                      gender?: string | null;
                      bloodType?: string | null;
                      dateOfBirth?: {
                        month?: number | null;
                        day?: number | null;
                      } | null;
                      favourites?: number | null;
                      siteUrl?: string | null;
                    };
                  }>;
                };
              };
            };
          };
          const m = alJson.data?.Media;
          if (m) {
            const sanitizeHttpsImage = (url: string | null | undefined) =>
              typeof url === 'string' &&
              url.startsWith('https://') &&
              isSafeCoverUrl(url)
                ? url
                : null;

            const rawBanner = sanitizeHttpsImage(m.bannerImage);
            const ytTrailerId =
              m.trailer?.site?.toLowerCase() === 'youtube' &&
              typeof m.trailer?.id === 'string' &&
              /^[A-Za-z0-9_-]{6,20}$/.test(m.trailer.id.trim())
                ? m.trailer.id.trim()
                : null;

            const verifiedYoutubeHd = ytTrailerId
              ? await verifyHighResYoutubeThumb(ytTrailerId)
              : null;

            const initialWallpapers: Array<{
              url: string;
              label: string;
              source: 'anilist' | 'kitsu' | 'wallhaven' | 'mal';
              aspect?: 'wide' | 'portrait';
              width?: number | null;
              height?: number | null;
              qualityScore?: number;
            }> = [];
            if (rawBanner) {
              initialWallpapers.push({
                url: rawBanner,
                label: 'Banner oficial (AniList)',
                source: 'anilist',
                aspect: 'wide',
                qualityScore: assessWallpaperQuality({
                  url: rawBanner,
                  source: 'anilist',
                  aspect: 'wide',
                }).score,
              });
            }
            if (verifiedYoutubeHd) {
              initialWallpapers.push({
                url: verifiedYoutubeHd,
                label: 'Cena promocional HD',
                source: 'anilist',
                aspect: 'wide',
                width: 1280,
                height: 720,
                qualityScore: assessWallpaperQuality({
                  url: verifiedYoutubeHd,
                  source: 'anilist',
                  aspect: 'wide',
                  width: 1280,
                  height: 720,
                }).score,
              });
            }
            const trailerThumb = verifiedYoutubeHd;

            const yearCandidate = m.seasonYear ?? m.startDate?.year ?? null;
            const releaseYear =
              typeof yearCandidate === 'number' &&
              yearCandidate >= 1970 &&
              yearCandidate <= 2032
                ? yearCandidate
                : null;

            const characters = Array.isArray(m.characters?.edges)
              ? m.characters.edges
                  .map((edge) => {
                    const node = edge?.node;
                    const id = Number(node?.id);
                    const name = node?.name?.full?.trim() || '';
                    if (!Number.isInteger(id) || id <= 0 || !name) return null;

                    const imageUrl = sanitizeHttpsImage(node?.image?.medium);
                    const largeImageUrl =
                      sanitizeHttpsImage(node?.image?.large) ?? imageUrl;

                    const alternativeNames = Array.isArray(
                      node?.name?.alternative
                    )
                      ? node.name.alternative
                          .map((item) =>
                            typeof item === 'string' ? item.trim() : ''
                          )
                          .filter((item) => item.length > 0 && item !== name)
                          .slice(0, 3)
                      : [];

                    const rawVa = Array.isArray(edge?.voiceActors)
                      ? edge.voiceActors[0]
                      : null;
                    const vaId = Number(rawVa?.id);
                    const vaName = rawVa?.name?.full?.trim() || '';
                    const voiceActor =
                      Number.isInteger(vaId) && vaId > 0 && vaName
                        ? {
                            id: vaId,
                            name: vaName,
                            nativeName: rawVa?.name?.native?.trim() || null,
                            imageUrl: sanitizeHttpsImage(rawVa?.image?.medium),
                            language: rawVa?.languageV2?.trim() || 'Japanese',
                          }
                        : null;

                    const rawSiteUrl = node?.siteUrl;
                    const siteUrl =
                      typeof rawSiteUrl === 'string' &&
                      rawSiteUrl.startsWith('https://anilist.co/')
                        ? rawSiteUrl
                        : `https://anilist.co/character/${id}`;

                    const birthMonth =
                      typeof node?.dateOfBirth?.month === 'number' &&
                      node.dateOfBirth.month >= 1 &&
                      node.dateOfBirth.month <= 12
                        ? node.dateOfBirth.month
                        : null;
                    const birthDay =
                      typeof node?.dateOfBirth?.day === 'number' &&
                      node.dateOfBirth.day >= 1 &&
                      node.dateOfBirth.day <= 31
                        ? node.dateOfBirth.day
                        : null;

                    return {
                      id,
                      name,
                      nativeName: node?.name?.native?.trim() || null,
                      alternativeNames,
                      role:
                        edge?.role === 'MAIN'
                          ? ('MAIN' as const)
                          : ('SUPPORTING' as const),
                      imageUrl,
                      largeImageUrl,
                      description:
                        typeof node?.description === 'string'
                          ? node.description.slice(0, 3000)
                          : null,
                      age:
                        typeof node?.age === 'string' && node.age.trim()
                          ? node.age.trim().slice(0, 40)
                          : null,
                      gender:
                        typeof node?.gender === 'string' && node.gender.trim()
                          ? node.gender.trim().slice(0, 40)
                          : null,
                      bloodType:
                        typeof node?.bloodType === 'string' &&
                        node.bloodType.trim()
                          ? node.bloodType.trim().slice(0, 12)
                          : null,
                      birthMonth,
                      birthDay,
                      favourites:
                        typeof node?.favourites === 'number' &&
                        node.favourites >= 0
                          ? node.favourites
                          : null,
                      siteUrl,
                      voiceActor,
                    };
                  })
                  .filter(
                    (item): item is NonNullable<typeof item> => item !== null
                  )
              : [];

            const sortedCharacters = sortAnimeCharactersByMalFavorites(
              characters,
              malFavMap,
              6
            );

            details = {
              malId,
              bannerUrl: rawBanner ?? trailerThumb ?? null,
              wallpapers: initialWallpapers,
              nativeTitle: m.title?.native?.trim() || null,
              studio: m.studios?.nodes?.[0]?.name?.trim() || null,
              releaseYear,
              season: typeof m.season === 'string' ? m.season : null,
              format: typeof m.format === 'string' ? m.format : null,
              durationMinutes:
                typeof m.duration === 'number' &&
                m.duration > 0 &&
                m.duration <= 600
                  ? Math.round(m.duration)
                  : null,
              airingStatus: typeof m.status === 'string' ? m.status : null,
              nextAiringEpisode:
                m.nextAiringEpisode &&
                typeof m.nextAiringEpisode.airingAt === 'number' &&
                typeof m.nextAiringEpisode.episode === 'number'
                  ? {
                      airingAt: m.nextAiringEpisode.airingAt,
                      episode: m.nextAiringEpisode.episode,
                    }
                  : null,
              sourceMaterial: typeof m.source === 'string' ? m.source : null,
              summary: cleanHtmlEntities(m.description || '').slice(0, 320),
              averageScore:
                typeof m.averageScore === 'number' ? m.averageScore : null,
              malScore,
              totalEpisodes:
                typeof m.episodes === 'number' && m.episodes > 0
                  ? m.episodes
                  : null,
              genres: Array.isArray(m.genres) ? m.genres.slice(0, 4) : [],
              characters: sortedCharacters,
              malUrl: `https://myanimelist.net/anime/${malId}`,
            };
          }
        }
      } catch {
        // Fall through to Tenrai lookup below
      }

      if (!details) {
        try {
          const tenraiKey = process.env.TENRAI_SERVER_KEY?.trim();
          const headers: Record<string, string> = {
            Accept: 'application/json',
          };
          if (tenraiKey) headers['X-Server-Key'] = tenraiKey;

          const tenraiRes = await fetch(
            `https://api.tenrai.org/v1/anime/${malId}`,
            {
              headers,
              signal: AbortSignal.timeout(5500),
            }
          );
          if (tenraiRes.ok) {
            const json = (await tenraiRes.json().catch(() => ({}))) as {
              data?: Record<string, unknown>;
            };
            const normalized = json.data
              ? normalizeTenraiAnime(json.data)
              : null;
            if (normalized) {
              details = {
                malId,
                bannerUrl: null,
                studio: normalized.studio || null,
                releaseYear: normalized.releaseYear || null,
                summary: normalized.summary,
                averageScore: normalized.score
                  ? Math.round(normalized.score * 10)
                  : null,
                malScore: normalized.score ?? null,
                totalEpisodes: normalized.totalEpisodes,
                genres: normalized.genre ? [normalized.genre] : [],
                malUrl: normalized.malUrl,
              };
            }
          }
        } catch {
          // Silent fallback
        }
      }

      if (!details) {
        res.status(404).json({ error: 'Detalhes do anime não encontrados.' });
        return;
      }

      setBoundedCache(animeDetailsCache, malId, {
        expiresAt: Date.now() + 60 * 60_000,
        details,
      });

      res.setHeader('Cache-Control', 'public, max-age=600');
      res.json({ details });
    } catch (error) {
      console.error('GET /api/anime/details error:', error);
      res.status(500).json({ error: 'Não foi possível carregar os detalhes.' });
    }
  });

  app.get('/api/anime/wallpapers/:malId', async (req, res) => {
    try {
      const malId = Number(req.params.malId);
      if (!Number.isInteger(malId) || malId <= 0 || malId > 10_000_000) {
        res.status(400).json({ error: 'ID de anime inválido.' });
        return;
      }

      const cached = animeWallpapersCache.get(malId);
      if (cached && cached.expiresAt > Date.now()) {
        res.setHeader('Cache-Control', 'public, max-age=1800');
        res.json({ wallpapers: cached.wallpapers });
        return;
      }

      const seen = new Set<string>();
      const wallpapers: ServerWallpaperEntry[] = [];

      const pushWallpaper = (
        url: string | null | undefined,
        label: string,
        source: ServerWallpaperEntry['source'],
        aspect: 'wide' | 'portrait',
        width?: number | null,
        height?: number | null,
        scoreOverride?: number | null
      ) => {
        if (!url || typeof url !== 'string') return;
        const trimmed = url.trim();
        if (!trimmed.startsWith('https://') || !isSafeCoverUrl(trimmed)) return;
        if (seen.has(trimmed)) return;
        const quality = assessWallpaperQuality({
          url: trimmed,
          source,
          aspect,
          width: width ?? null,
          height: height ?? null,
        });
        if (!quality.isDesktopSafe) return;
        seen.add(trimmed);
        wallpapers.push({
          id: `${source}-${wallpapers.length + 1}`,
          url: trimmed,
          label,
          source,
          aspect,
          width: width ?? null,
          height: height ?? null,
          qualityScore:
            typeof scoreOverride === 'number' && Number.isFinite(scoreOverride)
              ? scoreOverride
              : quality.score,
        });
      };

      const cachedDetails = animeDetailsCache.get(malId)?.details;
      if (cachedDetails?.bannerUrl) {
        pushWallpaper(
          cachedDetails.bannerUrl,
          'Banner oficial',
          'anilist',
          'wide',
          null,
          null,
          96
        );
      }
      for (const wp of cachedDetails?.wallpapers ?? []) {
        pushWallpaper(
          wp.url,
          wp.label,
          wp.source,
          wp.aspect ?? 'wide',
          wp.width ?? null,
          wp.height ?? null
        );
      }

      const [alRes, videosRes, kitsuMappingRes] = await Promise.allSettled([
        fetch('https://graphql.anilist.co', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            query: `
              query ($idMal: Int) {
                Media(idMal: $idMal, type: ANIME) {
                  title { romaji english native }
                  synonyms
                  bannerImage
                  trailer { id site }
                  characters(sort: [ROLE, FAVOURITES_DESC], perPage: 6) {
                    nodes {
                      name { full }
                    }
                  }
                }
              }
            `,
            variables: { idMal: malId },
          }),
          signal: AbortSignal.timeout(4000),
        }),
        fetch(`https://api.jikan.moe/v4/anime/${malId}/videos`, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(3500),
        }),
        fetch(
          `https://kitsu.io/api/edge/mappings?filter[externalSite]=myanimelist/anime&filter[externalId]=${malId}&include=item`,
          {
            headers: { Accept: 'application/vnd.api+json' },
            signal: AbortSignal.timeout(3500),
          }
        ),
      ]);

      let searchTitle = '';
      let titleAliases: string[] = [];
      let leadCharacterNames: string[] = [];
      const youtubeCandidateIds = new Set<string>();

      if (alRes.status === 'fulfilled' && alRes.value?.ok) {
        const json = (await alRes.value.json().catch(() => ({}))) as {
          data?: {
            Media?: {
              title?: {
                romaji?: string | null;
                english?: string | null;
                native?: string | null;
              };
              synonyms?: Array<string | null>;
              bannerImage?: string | null;
              trailer?: { id?: string | null; site?: string | null };
              characters?: {
                nodes?: Array<{ name?: { full?: string | null } | null }>;
              };
            };
          };
        };
        const m = json.data?.Media;
        if (m) {
          searchTitle = (m.title?.english || m.title?.romaji || '').trim();
          titleAliases = buildAnimeTitleAliases({
            english: m.title?.english,
            romaji: m.title?.romaji,
            native: m.title?.native,
            synonyms: m.synonyms,
          });
          leadCharacterNames = (m.characters?.nodes ?? [])
            .map((node) => node?.name?.full?.trim() || '')
            .filter(Boolean);
          pushWallpaper(
            m.bannerImage,
            'Banner oficial (AniList)',
            'anilist',
            'wide',
            null,
            null,
            97
          );
          if (
            m.trailer?.site?.toLowerCase() === 'youtube' &&
            typeof m.trailer?.id === 'string' &&
            /^[A-Za-z0-9_-]{6,20}$/.test(m.trailer.id.trim())
          ) {
            youtubeCandidateIds.add(m.trailer.id.trim());
          }
        }
      }

      // Exact Kitsu MAL-ID mapping (never fuzzy text matching)
      if (kitsuMappingRes.status === 'fulfilled' && kitsuMappingRes.value?.ok) {
        const kitsuJson = (await kitsuMappingRes.value.json().catch(() => ({}))) as {
          included?: Array<{
            type?: string;
            attributes?: {
              canonicalTitle?: string | null;
              coverImage?: {
                original?: string | null;
                large?: string | null;
                meta?: {
                  dimensions?: {
                    original?: {
                      width?: number | null;
                      height?: number | null;
                    };
                  };
                };
              };
            };
          }>;
        };
        for (const entry of kitsuJson.included ?? []) {
          if (entry.type !== 'anime') continue;
          if (!searchTitle && entry.attributes?.canonicalTitle) {
            searchTitle = entry.attributes.canonicalTitle.trim();
            titleAliases = buildAnimeTitleAliases({
              fallback: searchTitle,
            });
          }
          const cover = entry.attributes?.coverImage;
          const origUrl = cover?.original ?? cover?.large ?? null;
          const dims = cover?.meta?.dimensions?.original;
          const w = dims?.width ?? 1680;
          const h = dims?.height ?? 500;
          if (origUrl && w >= 1200) {
            pushWallpaper(
              origUrl,
              'Banner oficial (Kitsu)',
              'kitsu',
              'wide',
              w,
              h,
              95
            );
          }
        }
      }

      if (videosRes.status === 'fulfilled' && videosRes.value.ok) {
        const videosJson = (await videosRes.value.json().catch(() => ({}))) as {
          data?: {
            promo?: Array<{
              title?: string;
              trailer?: {
                youtube_id?: string | null;
                images?: {
                  maximum_image_url?: string | null;
                };
              };
            }>;
          };
        };
        for (const promo of (videosJson.data?.promo ?? []).slice(0, 4)) {
          if (
            typeof promo.trailer?.youtube_id === 'string' &&
            /^[A-Za-z0-9_-]{6,20}$/.test(promo.trailer.youtube_id.trim())
          ) {
            youtubeCandidateIds.add(promo.trailer.youtube_id.trim());
          } else if (
            promo.trailer?.images?.maximum_image_url &&
            /maxresdefault\.jpg/i.test(promo.trailer.images.maximum_image_url)
          ) {
            const match = promo.trailer.images.maximum_image_url.match(
              /\/vi\/([A-Za-z0-9_-]{6,20})\//
            );
            if (match?.[1]) youtubeCandidateIds.add(match[1]);
          }
        }
      }

      const precisionQuery = buildPrecisionWallhavenQuery(searchTitle);

      const [wallhavenRes, ...ytVerified] = await Promise.allSettled([
        precisionQuery.length >= 4
          ? fetch(
              `https://wallhaven.cc/api/v1/search?q=${encodeURIComponent(
                precisionQuery
              )}&categories=010&purity=100&atleast=1920x1080&ratios=16x9,16x10,21x9&sorting=relevance`,
              {
                headers: {
                  Accept: 'application/json',
                  'User-Agent': 'REPLAYLibrary/1.0',
                },
                signal: AbortSignal.timeout(4000),
              }
            )
          : Promise.resolve(null),
        ...Array.from(youtubeCandidateIds)
          .slice(0, 3)
          .map((id) => verifyHighResYoutubeThumb(id)),
      ]);

      if (wallhavenRes.status === 'fulfilled' && wallhavenRes.value?.ok) {
        const whJson = (await wallhavenRes.value.json().catch(() => ({}))) as {
          data?: Array<{
            id?: string;
            path?: string;
            dimension_x?: number;
            dimension_y?: number;
            resolution?: string;
            favorites?: number;
            views?: number;
          }>;
        };
        const rawCandidates = (whJson.data ?? [])
          .filter(
            (item): item is Required<Pick<typeof item, 'id' | 'path'>> & typeof item =>
              typeof item?.id === 'string' &&
              /^[a-z0-9]{4,12}$/i.test(item.id) &&
              typeof item?.path === 'string' &&
              isHighResLandscapeDimensions(
                item.dimension_x ?? null,
                item.dimension_y ?? null
              )
          )
          .slice(0, 8);

        // Fetch tag metadata for top candidates in parallel to strictly block crossovers/collages
        const detailedCandidates = await Promise.allSettled(
          rawCandidates.map(async (cand) => {
            const detailRes = await fetch(
              `https://wallhaven.cc/api/v1/w/${encodeURIComponent(cand.id)}`,
              {
                headers: {
                  Accept: 'application/json',
                  'User-Agent': 'REPLAYLibrary/1.0',
                },
                signal: AbortSignal.timeout(2600),
              }
            );
            if (!detailRes.ok) return null;
            const detailJson = (await detailRes.json().catch(() => ({}))) as {
              data?: {
                tags?: WallhavenTagInfo[];
              };
            };
            return {
              candidate: cand,
              tags: Array.isArray(detailJson.data?.tags)
                ? detailJson.data.tags
                : [],
            };
          })
        );

        let verifiedCount = 0;
        for (const entry of detailedCandidates) {
          if (entry.status !== 'fulfilled' || !entry.value) continue;
          const { candidate, tags } = entry.value;
          const w =
            typeof candidate.dimension_x === 'number'
              ? candidate.dimension_x
              : null;
          const h =
            typeof candidate.dimension_y === 'number'
              ? candidate.dimension_y
              : null;
          const evalResult = evaluateWallhavenCandidate(
            {
              id: candidate.id,
              path: candidate.path,
              width: w,
              height: h,
              tags,
              favorites: candidate.favorites,
              views: candidate.views,
            },
            titleAliases,
            leadCharacterNames
          );
          if (!evalResult.accepted) continue;
          verifiedCount += 1;
          const resLabel = w && h ? `${w} × ${h}` : candidate.resolution || 'HD';
          const tierTag = w && w >= 3840 ? '4K' : w && w >= 2560 ? 'QHD' : 'HD';
          pushWallpaper(
            candidate.path,
            `Wallpaper ${tierTag} ${verifiedCount} (${resLabel})`,
            'wallhaven',
            'wide',
            w,
            h,
            evalResult.relevanceScore
          );
        }
      }

      ytVerified.forEach((resEntry, idx) => {
        if (resEntry.status === 'fulfilled' && resEntry.value) {
          pushWallpaper(
            resEntry.value,
            `Cena oficial HD ${idx + 1} (1280 × 720)`,
            'anilist',
            'wide',
            1280,
            720,
            78
          );
        }
      });

      wallpapers.sort((a, b) => b.qualityScore - a.qualityScore);
      const result = wallpapers.slice(0, 16);
      setBoundedCache(animeWallpapersCache, malId, {
        expiresAt: Date.now() + 60 * 60_000,
        wallpapers: result,
      });

      res.setHeader('Cache-Control', 'public, max-age=1800');
      res.json({ wallpapers: result });
    } catch (error) {
      console.error('GET /api/anime/wallpapers error:', error);
      res
        .status(500)
        .json({ error: 'Não foi possível carregar a galeria de wallpapers.' });
    }
  });

  app.post('/api/anime/banners', async (req, res) => {
    try {
      const body = asPlainObject(req.body);
      if (!body) {
        res.status(400).json({ error: 'Corpo JSON inválido.' });
        return;
      }
      const rawIds: unknown[] = Array.isArray(body.malIds)
        ? body.malIds
        : [];
      const malIds = Array.from(
        new Set(
          rawIds
            .map((id) => Number(id))
            .filter((id) => Number.isInteger(id) && id > 0 && id <= 10_000_000)
        )
      ).slice(0, 24);

      if (malIds.length === 0) {
        res.json({ banners: {} });
        return;
      }

      const now = Date.now();
      const banners: Record<string, string> = {};
      const missing: number[] = [];

      for (const id of malIds) {
        const hit = animeBannerBatchCache.get(id);
        if (hit && hit.expiresAt > now) {
          if (hit.url) banners[String(id)] = hit.url;
        } else {
          missing.push(id);
        }
      }

      if (missing.length > 0) {
        const titlesByMalId = new Map<number, string>();
        const ytByMalId = new Map<number, string>();

        try {
          const alRes = await fetch('https://graphql.anilist.co', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: JSON.stringify({
              query: `
                query ($ids: [Int]) {
                  Page(perPage: 25) {
                    media(idMal_in: $ids, type: ANIME) {
                      idMal
                      title { romaji english }
                      bannerImage
                      trailer { id site }
                    }
                  }
                }
              `,
              variables: { ids: missing },
            }),
            signal: AbortSignal.timeout(5500),
          });
          if (alRes.ok) {
            const alJson = (await alRes.json().catch(() => ({}))) as {
              data?: {
                Page?: {
                  media?: Array<{
                    idMal?: number;
                    title?: { romaji?: string | null; english?: string | null };
                    bannerImage?: string | null;
                    trailer?: {
                      id?: string | null;
                      site?: string | null;
                    } | null;
                  }>;
                };
              };
            };
            for (const item of alJson.data?.Page?.media ?? []) {
              if (!item.idMal) continue;
              const title =
                item.title?.romaji?.trim() || item.title?.english?.trim() || '';
              if (title) titlesByMalId.set(item.idMal, title);
              if (
                item.trailer?.site === 'youtube' &&
                item.trailer.id &&
                /^[A-Za-z0-9_-]{6,20}$/.test(item.trailer.id)
              ) {
                ytByMalId.set(item.idMal, item.trailer.id);
              }
              if (item.bannerImage && isSafeCoverUrl(item.bannerImage)) {
                banners[String(item.idMal)] = item.bannerImage;
                setBoundedCache(
                  animeBannerBatchCache,
                  item.idMal,
                  {
                    url: item.bannerImage,
                    expiresAt: now + 6 * 60 * 60_000,
                  },
                  1200
                );
              }
            }
          }
        } catch {
          // Continue to Kitsu / YouTube HD fallbacks below
        }

        const stillMissing = missing
          .filter((id) => !banners[String(id)])
          .slice(0, 8);
        await Promise.all(
          stillMissing.map(async (malId) => {
            let resolved: string | null = null;

            const searchTitle = titlesByMalId.get(malId);
            if (searchTitle) {
              try {
                const kitsuRes = await fetch(
                  `https://kitsu.io/api/edge/anime?filter[text]=${encodeURIComponent(
                    searchTitle
                  )}&page[limit]=2`,
                  {
                    headers: { Accept: 'application/vnd.api+json' },
                    signal: AbortSignal.timeout(3500),
                  }
                );
                if (kitsuRes.ok) {
                  const kitsuJson = (await kitsuRes
                    .json()
                    .catch(() => ({}))) as {
                    data?: Array<{
                      attributes?: {
                        coverImage?: { original?: string; large?: string };
                      };
                    }>;
                  };
                  const kitsuCover =
                    kitsuJson.data?.[0]?.attributes?.coverImage?.original ||
                    kitsuJson.data?.[0]?.attributes?.coverImage?.large ||
                    null;
                  if (kitsuCover && isSafeCoverUrl(kitsuCover)) {
                    resolved = kitsuCover;
                  }
                }
              } catch {
                // Silent fallback
              }
            }

            if (!resolved) {
              const ytId = ytByMalId.get(malId);
              if (ytId) {
                const verifiedYt = await verifyHighResYoutubeThumb(ytId);
                if (verifiedYt && isSafeCoverUrl(verifiedYt)) {
                  resolved = verifiedYt;
                }
              }
            }

            setBoundedCache(
              animeBannerBatchCache,
              malId,
              {
                url: resolved,
                expiresAt: now + (resolved ? 6 * 60 * 60_000 : 30 * 60_000),
              },
              1200
            );
            if (resolved) {
              banners[String(malId)] = resolved;
            }
          })
        );
      }

      res.setHeader('Cache-Control', 'public, max-age=600');
      res.json({ banners });
    } catch (error) {
      console.error('POST /api/anime/banners error:', error);
      res.status(500).json({ error: 'Falha ao carregar banners horizontais.' });
    }
  });

  app.post('/api/mal/scores', async (req, res) => {
    try {
      const body = asPlainObject(req.body);
      if (!body) {
        res.status(400).json({ error: 'Corpo JSON inválido.' });
        return;
      }
      const username =
        typeof body.username === 'string' ? body.username.trim() : '';
      const rawIds: unknown[] = Array.isArray(body.malIds)
        ? body.malIds
        : [];
      const malIds = Array.from(
        new Set(
          rawIds
            .map((id) => Number(id))
            .filter((id) => Number.isInteger(id) && id > 0 && id <= 10_000_000)
        )
      ).slice(0, 200);

      const scores: Record<string, number> = {};
      const now = Date.now();

      if (username && USERNAME_PATTERN.test(username)) {
        const cacheKey = username.toLowerCase();
        const cached = malUserScoresCache.get(cacheKey);
        if (cached && cached.expiresAt > now) {
          Object.assign(scores, cached.scores);
        } else {
          const fetchedScores: Record<string, number> = {};
          const maxPages = 10;
          for (let page = 0; page < maxPages; page += 1) {
            const offset = page * 300;
            try {
              const listRes = await fetch(
                `https://myanimelist.net/animelist/${encodeURIComponent(
                  username
                )}/load.json?offset=${offset}&status=7`,
                {
                  headers: {
                    Accept: 'application/json',
                    'User-Agent':
                      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
                  },
                  signal: AbortSignal.timeout(7000),
                }
              );
              if (!listRes.ok) break;
              const rows = (await listRes.json().catch(() => null)) as Array<{
                anime_id?: number;
                anime_score_val?: number;
              }> | null;
              if (!Array.isArray(rows) || rows.length === 0) break;
              for (const row of rows) {
                const id = Number(row.anime_id);
                const val = Number(row.anime_score_val);
                if (
                  Number.isInteger(id) &&
                  id > 0 &&
                  Number.isFinite(val) &&
                  val > 0 &&
                  val <= 10
                ) {
                  fetchedScores[String(id)] = Math.round(val * 100) / 100;
                }
              }
              if (rows.length < 300) break;
            } catch {
              break;
            }
          }
          if (Object.keys(fetchedScores).length > 0) {
            setBoundedCache(
              malUserScoresCache,
              cacheKey,
              {
                scores: fetchedScores,
                expiresAt: now + 60 * 60_000,
              },
              120
            );
            Object.assign(scores, fetchedScores);
          }
        }
      }

      const missing = malIds.filter((id) => scores[String(id)] === undefined);
      if (missing.length > 0 && missing.length <= 15) {
        await Promise.all(
          missing.map(async (id) => {
            try {
              const tenraiKey = process.env.TENRAI_SERVER_KEY?.trim();
              const headers: Record<string, string> = {
                Accept: 'application/json',
              };
              if (tenraiKey) headers['X-Server-Key'] = tenraiKey;
              const tenraiRes = await fetch(
                `https://api.tenrai.org/v1/anime/${id}`,
                {
                  headers,
                  signal: AbortSignal.timeout(3000),
                }
              );
              if (tenraiRes.ok) {
                const json = (await tenraiRes.json().catch(() => ({}))) as {
                  data?: { score?: number };
                };
                const val = Number(json.data?.score);
                if (Number.isFinite(val) && val > 0 && val <= 10) {
                  scores[String(id)] = Math.round(val * 100) / 100;
                  return;
                }
              }
            } catch {
              // Fall through to Jikan
            }
            try {
              const jikanRes = await fetch(
                `https://api.jikan.moe/v4/anime/${id}`,
                {
                  headers: { Accept: 'application/json' },
                  signal: AbortSignal.timeout(3500),
                }
              );
              if (jikanRes.ok) {
                const jData = (await jikanRes.json().catch(() => ({}))) as {
                  data?: { score?: number };
                };
                const val = Number(jData.data?.score);
                if (Number.isFinite(val) && val > 0 && val <= 10) {
                  scores[String(id)] = Math.round(val * 100) / 100;
                  return;
                }
              }
            } catch {
              // Fall through to MAL HTML
            }
            try {
              const htmlRes = await fetch(
                `https://myanimelist.net/anime/${id}`,
                {
                  headers: {
                    Accept: 'text/html',
                    'User-Agent':
                      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
                  },
                  signal: AbortSignal.timeout(3500),
                }
              );
              if (htmlRes.ok) {
                const html = await readResponseTextWithLimit(
                  htmlRes,
                  2 * 1024 * 1024
                );
                if (html) {
                  const match = html.match(
                    /score-label[^>]*>\s*([0-9]+\.[0-9]{2})\s*</i
                  );
                  const parsed = match ? Number.parseFloat(match[1]) : NaN;
                  if (Number.isFinite(parsed) && parsed > 0 && parsed <= 10) {
                    scores[String(id)] = Math.round(parsed * 100) / 100;
                  }
                }
              }
            } catch {
              // Silent
            }
          })
        );
      } else if (missing.length > 15) {
        const chunks: number[][] = [];
        for (let i = 0; i < missing.length; i += 50) {
          chunks.push(missing.slice(i, i + 50));
        }
        await Promise.all(
          chunks.slice(0, 4).map(async (chunk) => {
            try {
              const alRes = await fetch('https://graphql.anilist.co', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Accept: 'application/json',
                },
                body: JSON.stringify({
                  query: `
                    query ($ids: [Int]) {
                      Page(perPage: 50) {
                        media(idMal_in: $ids, type: ANIME) {
                          idMal
                          meanScore
                          averageScore
                        }
                      }
                    }
                  `,
                  variables: { ids: chunk },
                }),
                signal: AbortSignal.timeout(5500),
              });
              if (!alRes.ok) return;
              const alJson = (await alRes.json().catch(() => ({}))) as {
                data?: {
                  Page?: {
                    media?: Array<{
                      idMal?: number;
                      meanScore?: number | null;
                      averageScore?: number | null;
                    }>;
                  };
                };
              };
              for (const m of alJson.data?.Page?.media ?? []) {
                const raw = m.meanScore ?? m.averageScore;
                if (
                  m.idMal &&
                  typeof raw === 'number' &&
                  raw > 0 &&
                  raw <= 100
                ) {
                  scores[String(m.idMal)] = Math.round(raw * 10) / 100;
                }
              }
            } catch {
              // Silent
            }
          })
        );
      }

      res.setHeader('Cache-Control', 'public, max-age=600');
      res.json({ scores });
    } catch (error) {
      console.error('POST /api/mal/scores error:', error);
      res
        .status(500)
        .json({ error: 'Falha ao carregar notas oficiais do MyAnimeList.' });
    }
  });

  app.get('/api/anime/character', async (req, res) => {
    try {
      const rawName =
        typeof req.query.name === 'string' ? req.query.name.trim() : '';
      const rawMalId =
        typeof req.query.malId === 'string' ? req.query.malId.trim() : '';
      if (!rawName && !rawMalId) {
        res.status(400).json({ error: 'Informe o nome ou ID do personagem.' });
        return;
      }

      const cacheKey = `${rawMalId || 'name'}:${rawName.toLowerCase()}`;
      const hit = characterDetailCache.get(cacheKey);
      if (hit && hit.expiresAt > Date.now()) {
        res.setHeader('Cache-Control', 'public, max-age=600');
        res.json({
          character: hit.character,
          animeTitle: hit.character.animeTitle ?? null,
        });
        return;
      }

      const searchCandidates: string[] = [];
      if (rawName.includes(',')) {
        const [last, first] = rawName.split(',').map((s) => s.trim());
        if (first && last) searchCandidates.push(`${first} ${last}`);
      }
      if (rawName) searchCandidates.push(rawName);

      let resolved: {
        id: number;
        name: string;
        nativeName: string | null;
        alternativeNames: string[];
        role: 'MAIN' | 'SUPPORTING';
        imageUrl: string | null;
        largeImageUrl: string | null;
        description: string | null;
        age: string | null;
        gender: string | null;
        bloodType: string | null;
        birthMonth: number | null;
        birthDay: number | null;
        siteUrl: string | null;
        voiceActor: {
          id: number;
          name: string;
          nativeName: string | null;
          imageUrl: string | null;
          language: string;
        } | null;
        animeTitle?: string | null;
      } | null = null;

      for (const search of searchCandidates) {
        try {
          const alRes = await fetch('https://graphql.anilist.co', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: JSON.stringify({
              query: `
                query ($search: String) {
                  Character(search: $search) {
                    id
                    name { full native alternative }
                    image { large medium }
                    description(asHtml: false)
                    age
                    gender
                    bloodType
                    dateOfBirth { month day }
                    siteUrl
                    media(sort: POPULARITY_DESC, type: ANIME, perPage: 1) {
                      edges {
                        characterRole
                        voiceActors(language: JAPANESE, sort: [RELEVANCE, FAVOURITES_DESC]) {
                          id
                          name { full native }
                          image { medium }
                          languageV2
                        }
                        node {
                          title { romaji english }
                        }
                      }
                    }
                  }
                }
              `,
              variables: { search },
            }),
            signal: AbortSignal.timeout(5000),
          });
          if (!alRes.ok) continue;
          const json = (await alRes.json().catch(() => ({}))) as {
            data?: {
              Character?: {
                id?: number;
                name?: {
                  full?: string | null;
                  native?: string | null;
                  alternative?: string[] | null;
                };
                image?: { large?: string | null; medium?: string | null };
                description?: string | null;
                age?: string | null;
                gender?: string | null;
                bloodType?: string | null;
                dateOfBirth?: {
                  month?: number | null;
                  day?: number | null;
                } | null;
                siteUrl?: string | null;
                media?: {
                  edges?: Array<{
                    characterRole?: string | null;
                    voiceActors?: Array<{
                      id?: number;
                      name?: { full?: string | null; native?: string | null };
                      image?: { medium?: string | null };
                      languageV2?: string | null;
                    }>;
                    node?: {
                      title?: {
                        romaji?: string | null;
                        english?: string | null;
                      };
                    };
                  }>;
                };
              };
            };
          };
          const ch = json.data?.Character;
          if (!ch?.id || !ch.name?.full) continue;

          const topEdge = ch.media?.edges?.[0];
          const va = topEdge?.voiceActors?.[0];
          const largeImg =
            ch.image?.large && isSafeCoverUrl(ch.image.large)
              ? ch.image.large
              : null;
          const medImg =
            ch.image?.medium && isSafeCoverUrl(ch.image.medium)
              ? ch.image.medium
              : null;

          resolved = {
            id: ch.id,
            name: ch.name.full.trim(),
            nativeName: ch.name.native?.trim() || null,
            alternativeNames: (ch.name.alternative ?? [])
              .map((s) => s.trim())
              .filter(Boolean)
              .slice(0, 6),
            role: topEdge?.characterRole === 'MAIN' ? 'MAIN' : 'SUPPORTING',
            imageUrl: medImg ?? largeImg,
            largeImageUrl: largeImg ?? medImg,
            description: ch.description?.trim() || null,
            age: ch.age?.trim() || null,
            gender: ch.gender?.trim() || null,
            bloodType: ch.bloodType?.trim() || null,
            birthMonth:
              typeof ch.dateOfBirth?.month === 'number'
                ? ch.dateOfBirth.month
                : null,
            birthDay:
              typeof ch.dateOfBirth?.day === 'number'
                ? ch.dateOfBirth.day
                : null,
            siteUrl:
              ch.siteUrl?.trim() ||
              (rawMalId
                ? `https://myanimelist.net/character/${rawMalId}`
                : null),
            voiceActor:
              va?.id && va.name?.full
                ? {
                    id: va.id,
                    name: va.name.full.trim(),
                    nativeName: va.name.native?.trim() || null,
                    imageUrl:
                      va.image?.medium && isSafeCoverUrl(va.image.medium)
                        ? va.image.medium
                        : null,
                    language: va.languageV2?.trim() || 'Japanese',
                  }
                : null,
            animeTitle:
              topEdge?.node?.title?.romaji?.trim() ||
              topEdge?.node?.title?.english?.trim() ||
              null,
          };
          break;
        } catch {
          // Try next candidate
        }
      }

      if (resolved) {
        setBoundedCache(
          characterDetailCache,
          cacheKey,
          {
            character: resolved,
            expiresAt: Date.now() + 6 * 60 * 60_000,
          },
          600
        );
        res.setHeader('Cache-Control', 'public, max-age=600');
        res.json({
          character: resolved,
          animeTitle: resolved.animeTitle ?? null,
        });
        return;
      }

      res
        .status(404)
        .json({ error: 'Detalhes do personagem não encontrados.' });
    } catch (error) {
      console.error('GET /api/anime/character error:', error);
      res
        .status(500)
        .json({ error: 'Falha ao carregar detalhes do personagem.' });
    }
  });

  app.post('/api/anime/airing', async (req, res) => {
    try {
      const body = asPlainObject(req.body);
      if (!body) {
        res.status(400).json({ error: 'Corpo JSON inválido.' });
        return;
      }
      const rawIds = Array.isArray(body.malIds) ? body.malIds : [];
      const malIds: number[] = Array.from(
        new Set<number>(
          rawIds
            .map((n: unknown) => Number(n))
            .filter(
              (n: number) => Number.isInteger(n) && n > 0 && n <= 10_000_000
            )
        )
      ).slice(0, 30);

      const now = Date.now();
      const airing: Record<string, { airingAt: number; episode: number }> = {};
      const missing: number[] = [];

      for (const id of malIds) {
        const hit = animeAiringBatchCache.get(id);
        if (hit && hit.expiresAt > now) {
          if (!('none' in hit) && hit.airingAt * 1000 > now) {
            airing[String(id)] = {
              airingAt: hit.airingAt,
              episode: hit.episode,
            };
          }
        } else {
          missing.push(id);
        }
      }

      if (missing.length > 0) {
        const alRes = await fetch('https://graphql.anilist.co', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            query: `
              query ($ids: [Int]) {
                Page(page: 1, perPage: 30) {
                  media(idMal_in: $ids, type: ANIME) {
                    idMal
                    nextAiringEpisode { airingAt episode }
                  }
                }
              }
            `,
            variables: { ids: missing },
          }),
          signal: AbortSignal.timeout(5000),
        });

        if (alRes.ok) {
          const json = (await alRes.json().catch(() => ({}))) as {
            data?: {
              Page?: {
                media?: Array<{
                  idMal?: number | null;
                  nextAiringEpisode?: {
                    airingAt?: number;
                    episode?: number;
                  } | null;
                }>;
              };
            };
          };
          const returnedIds = new Set<number>();
          for (const m of json.data?.Page?.media ?? []) {
            if (!m.idMal) continue;
            returnedIds.add(m.idMal);
            if (
              m.nextAiringEpisode &&
              typeof m.nextAiringEpisode.airingAt === 'number' &&
              typeof m.nextAiringEpisode.episode === 'number'
            ) {
              const entry = {
                airingAt: m.nextAiringEpisode.airingAt,
                episode: m.nextAiringEpisode.episode,
                expiresAt: now + 15 * 60_000,
              };
              setBoundedCache(animeAiringBatchCache, m.idMal, entry, 600);
              if (entry.airingAt * 1000 > now) {
                airing[String(m.idMal)] = {
                  airingAt: entry.airingAt,
                  episode: entry.episode,
                };
              }
            } else {
              setBoundedCache(
                animeAiringBatchCache,
                m.idMal,
                {
                  none: true,
                  expiresAt: now + 30 * 60_000,
                },
                600
              );
            }
          }
          for (const id of missing) {
            if (!returnedIds.has(id)) {
              setBoundedCache(
                animeAiringBatchCache,
                id,
                {
                  none: true,
                  expiresAt: now + 15 * 60_000,
                },
                600
              );
            }
          }
        }
      }

      res.json({ airing });
    } catch {
      res.json({ airing: {} });
    }
  });
}

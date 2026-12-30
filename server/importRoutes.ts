import type express from 'express';
import {
  buildSteamLibraryCoverUrl,
  isSafeCoverUrl,
  parseMalDateYear,
  sanitizeAchievements,
  type GameAchievement,
  type GameFormInput,
} from '../src/lib/games-logic.ts';
import { parseMalFavoritesHtml } from './malFavoritesParser.ts';
import { parseMalPublicFinishDate } from './malOAuth.ts';
import {
  cleanHtmlEntities,
  mapAniListStatusToLibrary,
  mapAnimeGenreToLibrary,
  mapMalStatusToLibrary,
  parseSteamProfileIdentifier,
  USERNAME_PATTERN,
} from './serverUtils.ts';
import { readResponseTextWithLimit } from './apiSecurity.ts';

const MAX_MAL_PROFILE_HTML_BYTES = 3 * 1024 * 1024;
const MAX_STEAM_PROFILE_HTML_BYTES = 5 * 1024 * 1024;

type MalFavoritesPayload = {
  anime: Array<{ malId: number; title: string; imageUrl: string | null }>;
  characters: Array<{ malId: number; name: string; imageUrl: string | null }>;
};

async function fetchMalUserFavorites(username: string): Promise<MalFavoritesPayload> {
  const empty: MalFavoritesPayload = { anime: [], characters: [] };
  const clean = username.trim();
  if (!USERNAME_PATTERN.test(clean)) return empty;

  const mapJikanFavorites = (
    raw:
      | {
          anime?: Array<{
            mal_id?: number;
            title?: string;
            images?: { jpg?: { image_url?: string }; webp?: { image_url?: string } };
          }>;
          characters?: Array<{
            mal_id?: number;
            name?: string;
            images?: { jpg?: { image_url?: string }; webp?: { image_url?: string } };
          }>;
        }
      | null
      | undefined
  ): MalFavoritesPayload => {
    const anime = (raw?.anime ?? [])
      .filter(
        (a) =>
          typeof a.mal_id === 'number' &&
          a.mal_id > 0 &&
          typeof a.title === 'string'
      )
      .slice(0, 10)
      .map((a) => {
        const img =
          a.images?.jpg?.image_url ?? a.images?.webp?.image_url ?? null;
        return {
          malId: a.mal_id!,
          title: a.title!.trim(),
          imageUrl: img && isSafeCoverUrl(img) ? img : null,
        };
      });
    const characters = (raw?.characters ?? [])
      .filter(
        (c) =>
          typeof c.mal_id === 'number' &&
          c.mal_id > 0 &&
          typeof c.name === 'string'
      )
      .slice(0, 10)
      .map((c) => {
        const img =
          c.images?.jpg?.image_url ?? c.images?.webp?.image_url ?? null;
        return {
          malId: c.mal_id!,
          name: c.name!.trim(),
          imageUrl: img && isSafeCoverUrl(img) ? img : null,
        };
      });
    return { anime, characters };
  };

  // Primary source: fetch MyAnimeList public profile & favorites pages directly (<1s, authoritative).
  // Keep headers minimal (Chrome/131 UA) and strictly require HTTP 200 (HTTP 202 is an AWS WAF challenge).
  const malPageUrls = [
    `https://myanimelist.net/profile/${encodeURIComponent(clean)}`,
    `https://myanimelist.net/profile/${encodeURIComponent(clean)}/favorites`,
  ];
  for (const pageUrl of malPageUrls) {
    try {
      const profileRes = await fetch(pageUrl, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        },
        signal: AbortSignal.timeout(7000),
      });
      if (profileRes.status === 200) {
        const html = await readResponseTextWithLimit(
          profileRes,
          MAX_MAL_PROFILE_HTML_BYTES
        );
        if (html) {
          const parsed = parseMalFavoritesHtml(html, isSafeCoverUrl);
          if (parsed.anime.length > 0 || parsed.characters.length > 0) {
            return parsed;
          }
        }
      }
    } catch {
      // Try next page URL or Jikan v4 fallback below
    }
  }

  // Fallback source: Jikan v4 user favorites API (with brief retry backoff on 429)
  const jikanEndpoints = [
    `https://api.jikan.moe/v4/users/${encodeURIComponent(clean)}/favorites`,
    `https://api.jikan.moe/v4/users/${encodeURIComponent(clean)}/full`,
  ];

  for (const endpoint of jikanEndpoints) {
    try {
      let jikanRes: Response | null = null;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        jikanRes = await fetch(endpoint, {
          headers: {
            Accept: 'application/json',
            'User-Agent': 'REPLAYLibrary/1.0',
          },
          signal: AbortSignal.timeout(4500),
        });
        if (jikanRes.status !== 429) break;
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
      }
      if (jikanRes?.ok) {
        const payload = (await jikanRes.json().catch(() => null)) as {
          data?: {
            anime?: Array<{
              mal_id?: number;
              title?: string;
              images?: {
                jpg?: { image_url?: string };
                webp?: { image_url?: string };
              };
            }>;
            characters?: Array<{
              mal_id?: number;
              name?: string;
              images?: {
                jpg?: { image_url?: string };
                webp?: { image_url?: string };
              };
            }>;
            favorites?: {
              anime?: Array<{
                mal_id?: number;
                title?: string;
                images?: {
                  jpg?: { image_url?: string };
                  webp?: { image_url?: string };
                };
              }>;
              characters?: Array<{
                mal_id?: number;
                name?: string;
                images?: {
                  jpg?: { image_url?: string };
                  webp?: { image_url?: string };
                };
              }>;
            };
          };
        } | null;
        const mapped = mapJikanFavorites(
          payload?.data?.favorites ?? payload?.data
        );
        if (mapped.anime.length > 0 || mapped.characters.length > 0) {
          return mapped;
        }
      }
    } catch {
      // Try next endpoint
    }
  }

  return empty;
}

/**
 * Registers public library import routes:
 * - POST /api/import/anilist
 * - POST /api/mal/favorites
 * - POST /api/import/mal
 * - POST /api/import/steam
 */
export function registerImportRoutes(app: express.Express): void {
  app.post('/api/import/anilist', async (req, res) => {
    try {
      const username =
        typeof req.body?.username === 'string' ? req.body.username.trim() : '';
      if (!USERNAME_PATTERN.test(username)) {
        res.status(400).json({
          error:
            'Informe um nome de usuário válido do AniList (letras, números, _ ou -).',
        });
        return;
      }

      const query = `
        query ($userName: String) {
          MediaListCollection(userName: $userName, type: ANIME) {
            lists {
              entries {
                status
                score(format: POINT_10)
                progress
                notes
                startedAt { year month day }
                completedAt { year month day }
                updatedAt
                media {
                  id
                  idMal
                  title { romaji english }
                  episodes
                  seasonYear
                  startDate { year }
                  genres
                  description(asHtml: false)
                  coverImage { extraLarge large }
                  studios(isMain: true) { nodes { name } }
                }
              }
            }
          }
        }
      `;

      const response = await fetch('https://graphql.anilist.co', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ query, variables: { userName: username } }),
        signal: AbortSignal.timeout(9000),
      });

      const json = (await response.json().catch(() => ({}))) as {
        data?: {
          MediaListCollection?: {
            lists?: Array<{
              entries?: Array<{
                status?: string;
                score?: number;
                progress?: number;
                notes?: string | null;
                startedAt?: {
                  year?: number | null;
                  month?: number | null;
                  day?: number | null;
                } | null;
                completedAt?: {
                  year?: number | null;
                  month?: number | null;
                  day?: number | null;
                } | null;
                updatedAt?: number | null;
                media?: {
                  id?: number;
                  idMal?: number | null;
                  title?: { romaji?: string; english?: string };
                  episodes?: number | null;
                  seasonYear?: number | null;
                  startDate?: { year?: number | null };
                  genres?: string[];
                  description?: string | null;
                  coverImage?: { extraLarge?: string; large?: string };
                  studios?: { nodes?: Array<{ name?: string }> };
                };
              }>;
            }>;
          };
        };
        errors?: Array<{ message?: string }>;
      };

      if (!response.ok || !json.data?.MediaListCollection) {
        res.status(404).json({
          error:
            'Perfil AniList não encontrado ou privado. Verifique o nome de usuário e tente novamente.',
        });
        return;
      }

      const currentYear = new Date().getFullYear();
      const mapped: GameFormInput[] = [];
      const completionDates: Record<string, string> = {};
      const seen = new Set<string>();

      for (const list of json.data.MediaListCollection.lists ?? []) {
        for (const entry of list.entries ?? []) {
          const m = entry.media;
          if (!m) continue;
          const title = (m.title?.english || m.title?.romaji || '').trim();
          if (!title) continue;
          const dedupeKey = title.toLowerCase();
          if (seen.has(dedupeKey)) continue;
          seen.add(dedupeKey);

          const rawCover =
            m.coverImage?.extraLarge || m.coverImage?.large || null;
          const coverUrl =
            rawCover && isSafeCoverUrl(rawCover) ? rawCover : null;
          const episodesWatched = Math.max(0, Math.round(entry.progress ?? 0));
          const totalEpisodes =
            typeof m.episodes === 'number' && m.episodes > 0
              ? m.episodes
              : null;
          const yearCandidate =
            m.seasonYear ?? m.startDate?.year ?? currentYear;
          const releaseYear =
            Number.isInteger(yearCandidate) &&
            yearCandidate >= 1970 &&
            yearCandidate <= 2032
              ? yearCandidate
              : currentYear;
          const rawScore = Number(entry.score ?? 0);
          const rating =
            Number.isFinite(rawScore) && rawScore > 0
              ? Math.max(1, Math.min(5, Math.round(rawScore / 2)))
              : null;
          const estimatedHours = Math.round((episodesWatched * 24) / 60);
          const status = mapAniListStatusToLibrary(entry.status);
          const externalId = m.idMal
            ? `mal:${m.idMal}`
            : `anilist:${m.id ?? ''}`;

          let completedAt: string | null = null;
          if (status === 'completed') {
            const c = entry.completedAt;
            if (
              c &&
              typeof c.year === 'number' &&
              c.year >= 1970 &&
              c.year <= 2035
            ) {
              const mo =
                typeof c.month === 'number' && c.month >= 1 && c.month <= 12
                  ? c.month
                  : 6;
              const dy =
                typeof c.day === 'number' && c.day >= 1 && c.day <= 31
                  ? c.day
                  : 15;
              completedAt = `${String(c.year).padStart(4, '0')}-${String(
                mo
              ).padStart(2, '0')}-${String(dy).padStart(2, '0')}`;
            } else if (
              typeof entry.updatedAt === 'number' &&
              entry.updatedAt > 0
            ) {
              const d = new Date(entry.updatedAt * 1000);
              if (!Number.isNaN(d.getTime())) {
                completedAt = d.toISOString().slice(0, 10);
              }
            }
            if (completedAt) {
              completionDates[externalId.toLowerCase()] = completedAt;
            }
          }

          mapped.push({
            title: title.slice(0, 120),
            developer: m.studios?.nodes?.[0]?.name?.trim() || 'AniList',
            platform: 'Crunchyroll',
            genre: mapAnimeGenreToLibrary(m.genres ?? []),
            releaseYear,
            status,
            rating,
            hoursPlayed: estimatedHours,
            isFavorite: false,
            coverUrl,
            accentTone: 'indigo',
            summary: cleanHtmlEntities(m.description || '').slice(0, 260),
            notes: (entry.notes || '').trim().slice(0, 1500),
            sessions: [],
            goals: [],
            achievements: [],
            mediaType: 'anime',
            episodesWatched,
            totalEpisodes,
            externalId,
            completedAt,
          });

          if (mapped.length >= 2000) break;
        }
        if (mapped.length >= 2000) break;
      }

      if (mapped.length === 0) {
        res.status(404).json({
          error: 'Nenhum anime público encontrado nesta conta AniList.',
        });
        return;
      }

      res.json({ games: mapped, completionDates, totalFound: mapped.length });
    } catch (error) {
      console.error('POST /api/import/anilist error:', error);
      res.status(500).json({
        error: 'Não foi possível consultar o AniList neste momento.',
      });
    }
  });

  app.post('/api/mal/favorites', async (req, res) => {
    try {
      const username =
        typeof req.body?.username === 'string' ? req.body.username.trim() : '';
      if (!USERNAME_PATTERN.test(username)) {
        res.status(400).json({
          error:
            'Informe um nome de usuário válido do MyAnimeList (letras, números, _ ou -).',
        });
        return;
      }
      const favorites = await fetchMalUserFavorites(username);
      res.json({
        favorites,
        anime: favorites.anime,
        characters: favorites.characters,
      });
    } catch (error) {
      console.error('POST /api/mal/favorites error:', error);
      res.status(500).json({
        error:
          'Não foi possível carregar os favoritos do MyAnimeList neste momento.',
      });
    }
  });

  app.post('/api/import/mal', async (req, res) => {
    try {
      const username =
        typeof req.body?.username === 'string' ? req.body.username.trim() : '';
      if (!USERNAME_PATTERN.test(username)) {
        res.status(400).json({
          error:
            'Informe um nome de usuário válido do MyAnimeList (letras, números, _ ou -).',
        });
        return;
      }

      type MalRow = {
        status?: number;
        score?: number;
        num_watched_episodes?: number;
        anime_id?: number;
        anime_title?: string;
        anime_num_episodes?: number;
        anime_image_path?: string;
        anime_start_date_string?: string;
        finish_date_string?: string | null;
        start_date_string?: string | null;
        updated_at?: number | null;
        genres?: Array<{ name?: string }>;
        studios?: Array<{ name?: string }>;
      };

      const favoritesPromise = fetchMalUserFavorites(username);

      const PAGE_SIZE = 300;
      const MAX_PAGES = 8; // Up to 2,400 anime entries cleanly paginated
      const allRows: MalRow[] = [];

      for (let page = 0; page < MAX_PAGES; page += 1) {
        const offset = page * PAGE_SIZE;
        const malUrl = `https://myanimelist.net/animelist/${encodeURIComponent(
          username
        )}/load.json?offset=${offset}&status=7`;
        const response = await fetch(malUrl, {
          headers: {
            Accept: 'application/json',
            'User-Agent': 'Mozilla/5.0 (compatible; REPLAYLibrary/1.0)',
          },
          signal: AbortSignal.timeout(9000),
        });

        if (!response.ok) {
          if (page === 0) {
            res.status(404).json({
              error:
                'Lista pública do MyAnimeList não encontrada ou privada. Verifique o nome de usuário ou tente importar pelo AniList.',
            });
            return;
          }
          break;
        }

        const pageRows = (await response.json().catch(() => null)) as
          | MalRow[]
          | null;
        if (!Array.isArray(pageRows) || pageRows.length === 0) {
          break;
        }

        allRows.push(...pageRows);
        if (pageRows.length < PAGE_SIZE) {
          break;
        }
      }

      if (allRows.length === 0) {
        res.status(404).json({
          error: 'Nenhum anime público encontrado nesta conta MyAnimeList.',
        });
        return;
      }

      const favorites = await favoritesPromise;
      const favoriteAnimeIds = new Set(favorites.anime.map((f) => f.malId));

      const currentYear = new Date().getFullYear();
      const seen = new Set<string>();
      const mapped: GameFormInput[] = [];
      const completionDates: Record<string, string> = {};
      const activityDates: Record<string, string> = {};

      for (const r of allRows) {
        if (typeof r.anime_title !== 'string' || !r.anime_title.trim())
          continue;
        const title = r.anime_title.trim();
        const dedupeKey =
          typeof r.anime_id === 'number' && r.anime_id > 0
            ? `mal:${r.anime_id}`
            : title.toLowerCase();
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);

        const watched = Math.max(0, Math.round(r.num_watched_episodes ?? 0));
        const total =
          typeof r.anime_num_episodes === 'number' && r.anime_num_episodes > 0
            ? r.anime_num_episodes
            : null;
        const score = Number(r.score ?? 0);
        const rating =
          Number.isFinite(score) && score > 0
            ? Math.max(1, Math.min(5, Math.round(score / 2)))
            : null;

        let coverUrl: string | null = null;
        if (
          typeof r.anime_image_path === 'string' &&
          r.anime_image_path.startsWith('https://')
        ) {
          const upgraded = r.anime_image_path.replace(/\/r\/\d+x\d+\//, '/');
          coverUrl = isSafeCoverUrl(upgraded) ? upgraded : null;
        }

        const releaseYear = parseMalDateYear(
          r.anime_start_date_string,
          currentYear
        );
        const genreNames = (r.genres ?? [])
          .map((g) => g?.name || '')
          .filter(Boolean);
        const mappedStatus = mapMalStatusToLibrary(Number(r.status ?? 6));
        const externalId =
          typeof r.anime_id === 'number' && r.anime_id > 0
            ? `mal:${r.anime_id}`
            : null;

        if (externalId) {
          const normKey = externalId.toLowerCase();
          if (mappedStatus === 'completed') {
            const finished = parseMalPublicFinishDate(
              r.finish_date_string,
              r.updated_at
            );
            if (finished) {
              completionDates[normKey] = finished;
              activityDates[normKey] = finished;
            }
          } else if (watched > 0 || r.updated_at) {
            const activity = parseMalPublicFinishDate(null, r.updated_at);
            if (activity) {
              activityDates[normKey] = activity;
            }
          }
        }

        mapped.push({
          title: title.slice(0, 120),
          developer: r.studios?.[0]?.name?.trim() || 'MyAnimeList',
          platform: 'MyAnimeList',
          genre: mapAnimeGenreToLibrary(genreNames),
          releaseYear,
          status: mappedStatus,
          rating,
          hoursPlayed: Math.round((watched * 24) / 60),
          isFavorite:
            typeof r.anime_id === 'number' && favoriteAnimeIds.has(r.anime_id),
          coverUrl,
          accentTone: 'indigo',
          summary: '',
          notes: '',
          sessions: [],
          goals: [],
          achievements: [],
          mediaType: 'anime' as const,
          episodesWatched: watched,
          totalEpisodes: total,
          externalId,
        });

        if (mapped.length >= 2000) break;
      }

      res.json({
        games: mapped,
        totalFound: mapped.length,
        completionDates,
        activityDates,
        datedCount: Object.keys(completionDates).length,
        favorites,
      });
    } catch (error) {
      console.error('POST /api/import/mal error:', error);
      res.status(500).json({
        error: 'Não foi possível consultar o MyAnimeList neste momento.',
      });
    }
  });

  app.post('/api/import/steam', async (req, res) => {
    try {
      const rawProfile =
        typeof req.body?.profile === 'string' ? req.body.profile : '';
      const identifier = parseSteamProfileIdentifier(rawProfile);
      if (!identifier) {
        res.status(400).json({
          error:
            'Informe um SteamID64 (17 dígitos), nome personalizado ou URL pública da Steam.',
        });
        return;
      }

      const steamApiKey = process.env.STEAM_API_KEY?.trim();
      let parsedGames: Array<{ appid: number; name: string; hours: number }> =
        [];

      // 1. Optional official Steam Web API path when STEAM_API_KEY is configured
      if (steamApiKey) {
        let steamId64 =
          identifier.kind === 'steamid64' ? identifier.value : null;
        if (!steamId64) {
          const resolveUrl = new URL(
            'https://api.steampowered.com/ISteamUser/ResolveVanityURL/v0001/'
          );
          resolveUrl.searchParams.set('key', steamApiKey);
          resolveUrl.searchParams.set('vanityurl', identifier.value);
          const resolveRes = await fetch(resolveUrl.toString(), {
            signal: AbortSignal.timeout(6000),
          });
          if (resolveRes.ok) {
            const resolveJson = (await resolveRes.json()) as {
              response?: { success?: number; steamid?: string };
            };
            if (
              resolveJson.response?.success === 1 &&
              resolveJson.response.steamid
            ) {
              steamId64 = resolveJson.response.steamid;
            }
          }
        }

        if (steamId64) {
          const ownedUrl = new URL(
            'https://api.steampowered.com/IPlayerService/GetOwnedGames/v0001/'
          );
          ownedUrl.searchParams.set('key', steamApiKey);
          ownedUrl.searchParams.set('steamid', steamId64);
          ownedUrl.searchParams.set('include_appinfo', 'true');
          ownedUrl.searchParams.set('include_played_free_games', 'true');
          ownedUrl.searchParams.set('format', 'json');
          const ownedRes = await fetch(ownedUrl.toString(), {
            signal: AbortSignal.timeout(8000),
          });
          if (ownedRes.ok) {
            const ownedJson = (await ownedRes.json()) as {
              response?: {
                games?: Array<{
                  appid?: number;
                  name?: string;
                  playtime_forever?: number;
                }>;
              };
            };
            parsedGames = (ownedJson.response?.games ?? [])
              .filter(
                (
                  g
                ): g is {
                  appid: number;
                  name: string;
                  playtime_forever?: number;
                } =>
                  typeof g.appid === 'number' &&
                  g.appid > 0 &&
                  typeof g.name === 'string' &&
                  g.name.trim().length > 0
              )
              .map((g) => ({
                appid: g.appid,
                name: g.name.trim(),
                hours: Math.round((g.playtime_forever ?? 0) / 60),
              }));
          }
        }
      }

      // 2. Keyless public Steam Community fallback (requires public "Game details")
      if (parsedGames.length === 0) {
        const basePath =
          identifier.kind === 'steamid64'
            ? `https://steamcommunity.com/profiles/${identifier.value}/games/?tab=all`
            : `https://steamcommunity.com/id/${identifier.value}/games/?tab=all`;

        const pageRes = await fetch(basePath, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; REPLAYLibrary/1.0)',
            Accept: 'text/html,application/xhtml+xml',
          },
          signal: AbortSignal.timeout(8000),
        });

        if (pageRes.ok) {
          const html = await readResponseTextWithLimit(
            pageRes,
            MAX_STEAM_PROFILE_HTML_BYTES
          );
          const configMatch = html ? html.match(/data-profile-gameslist="([^"]+)"/) : null;
          if (configMatch) {
            const decoded = configMatch[1]
              .replace(/&quot;/g, '"')
              .replace(/&amp;/g, '&');
            try {
              const parsed = JSON.parse(decoded) as {
                rgGames?: Array<{
                  appid?: number;
                  name?: string;
                  playtime_forever?: number;
                }>;
              };
              parsedGames = (parsed.rgGames ?? [])
                .filter(
                  (
                    g
                  ): g is {
                    appid: number;
                    name: string;
                    playtime_forever?: number;
                  } =>
                    typeof g.appid === 'number' &&
                    g.appid > 0 &&
                    typeof g.name === 'string' &&
                    g.name.trim().length > 0
                )
                .map((g) => ({
                  appid: g.appid,
                  name: g.name.trim(),
                  hours: Math.round((g.playtime_forever ?? 0) / 60),
                }));
            } catch {
              // Fall through to helpful privacy notice
            }
          }
        }
      }

      if (parsedGames.length === 0) {
        res.status(404).json({
          error:
            'Nenhum jogo público encontrado neste perfil Steam. Verifique se "Detalhes dos jogos" está definido como Público nas configurações de privacidade da Steam, ou importe via arquivo JSON/CSV (Playnite/REPLAY).',
        });
        return;
      }

      const currentYear = new Date().getFullYear();
      const topGames = parsedGames
        .sort((a, b) => b.hours - a.hours)
        .slice(0, 120);

      // Best-effort Steam unlocked achievements fetch when STEAM_API_KEY + steamid64 are available
      const achievementsByAppId = new Map<number, GameAchievement[]>();
      if (steamApiKey && identifier.kind === 'steamid64') {
        const topPlayedForAchievements = topGames
          .filter((g) => g.hours > 0)
          .slice(0, 8);
        await Promise.allSettled(
          topPlayedForAchievements.map(async (g) => {
            try {
              const achUrl = new URL(
                'https://api.steampowered.com/ISteamUserStats/GetPlayerAchievements/v0001/'
              );
              achUrl.searchParams.set('appid', String(g.appid));
              achUrl.searchParams.set('key', steamApiKey);
              achUrl.searchParams.set('steamid', identifier.value);
              achUrl.searchParams.set('l', 'english');
              const achRes = await fetch(achUrl.toString(), {
                signal: AbortSignal.timeout(4000),
              });
              if (!achRes.ok) return;
              const achJson = (await achRes.json()) as {
                playerstats?: {
                  success?: boolean;
                  achievements?: Array<{
                    apiname?: string;
                    achieved?: number;
                    unlocktime?: number;
                    name?: string;
                    description?: string;
                  }>;
                };
              };
              const unlocked = (achJson.playerstats?.achievements ?? [])
                .filter((a) => a.achieved === 1)
                .slice(0, 60)
                .map((a) => ({
                  id: a.apiname || '',
                  title: a.name || a.apiname || '',
                  description: a.description || '',
                  source: 'steam' as const,
                  tier: 'standard' as const,
                  unlockedAt: a.unlocktime,
                }));
              const sanitized = sanitizeAchievements(unlocked, 'steam');
              if (sanitized.length > 0) {
                achievementsByAppId.set(g.appid, sanitized);
              }
            } catch {
              // Gracefully ignore games without public achievements
            }
          })
        );
      }

      const sorted = topGames.map(
        (g): GameFormInput => ({
          title: g.name.slice(0, 120),
          developer: 'Steam Library',
          platform: 'PC',
          genre: 'Ação',
          releaseYear: currentYear,
          status: g.hours >= 2 ? 'playing' : 'wishlist',
          rating: null,
          hoursPlayed: Math.max(0, Math.min(99999, g.hours)),
          isFavorite: false,
          coverUrl: buildSteamLibraryCoverUrl(g.appid),
          accentTone: 'slate',
          summary: '',
          notes: '',
          sessions: [],
          goals: [],
          achievements: achievementsByAppId.get(g.appid) ?? [],
        })
      );

      res.json({ games: sorted, totalFound: parsedGames.length });
    } catch (error) {
      console.error('POST /api/import/steam error:', error);
      res.status(500).json({
        error: 'Não foi possível consultar o perfil Steam neste momento.',
      });
    }
  });
}

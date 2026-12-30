import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_PROFILES,
  createNewUserProfile,
  getProfileInitials,
  isAllowedRasterImageMimeType,
  isSafeMediaDataOrHttpUrl,
  loadActiveProfileId,
  loadProfiles,
  saveActiveProfileId,
  saveProfiles,
  toSafeCssBackgroundImageUrl,
} from './profiles.ts';
import {
  MAX_MAL_FAVORITE_ANIME,
  MAX_MAL_FAVORITE_CHARACTERS,
  canAddFavoriteAnime,
  computeMalFavoritePatches,
  countFavoriteAnime,
  isCharacterFavorited,
  normalizeMalTitleKey,
  toggleFavoriteCharacter,
  type FavoriteCharacterItem,
} from './mal-favorites.ts';
import {
  buildDriveIndexSnapshot,
  isSubtitleFilename,
  matchAnimeToIndexedDriveFolder,
  matchSidecarSubtitlesForEpisode,
} from './drive-indexer.ts';
import {
  buildProviderLaunchUri,
  classifyLaunchTarget,
  isSafeLaunchTarget,
  loadGameLaunchConfig,
  resolveDefaultLaunchConfig,
  saveGameLaunchConfig,
} from './game-launcher.ts';
import { openGameLaunchTarget } from './api.ts';
import type { StorageLike } from './player-prefs.ts';
import type { GameItem } from './games-logic.ts';
import type { GoogleDriveItem } from './google-drive.ts';

function createMemoryStorage(): StorageLike {
  const data = new Map<string, string>();
  return {
    getItem(key) {
      return data.has(key) ? data.get(key)! : null;
    },
    setItem(key, value) {
      data.set(key, value);
    },
  };
}

function makeAnime(id: number, title: string, isFavorite = false, externalId?: string): GameItem {
  return {
    id,
    title,
    mediaType: 'anime',
    developer: 'Shaft',
    platform: 'MyAnimeList',
    genre: 'Drama',
    status: 'completed',
    rating: 5,
    hoursPlayed: 5,
    episodesWatched: 12,
    totalEpisodes: 12,
    releaseYear: 2009,
    coverUrl: '',
    accentTone: '#007AFF',
    summary: '',
    notes: '',
    sessions: [],
    goals: [],
    achievements: [],
    isFavorite,
    externalId,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

test('profiles persist, validate URLs, enforce max count, and track active profile', () => {
  const store = createMemoryStorage();
  const initial = loadProfiles(store);
  assert.equal(initial.length, 1);
  assert.equal(loadActiveProfileId(initial, store), initial[0].id);

  const second = createNewUserProfile(
    { name: 'Gabriel TV', surfaceTheme: 'nord', wallpaperPreset: 'nordic-mist' },
    initial
  );
  const saved = saveProfiles([...initial, second], store);
  assert.equal(saved.length, 2);
  saveActiveProfileId(second.id, store);

  const reloaded = loadProfiles(store);
  assert.equal(reloaded.length, 2);
  assert.equal(loadActiveProfileId(reloaded, store), second.id);
  assert.equal(getProfileInitials('Gabriel Silva'), 'GS');

  assert.equal(isSafeMediaDataOrHttpUrl('https://example.com/bg.jpg'), true);
  assert.equal(isSafeMediaDataOrHttpUrl('data:image/png;base64,abc'), true);
  assert.equal(isSafeMediaDataOrHttpUrl('data:image/webp;base64,UklGRg=='), true);
  assert.equal(isSafeMediaDataOrHttpUrl('javascript:alert(1)'), false);
  // Active SVG data URLs, embedded credentials, and CSS url() breakout characters must be rejected
  assert.equal(
    isSafeMediaDataOrHttpUrl('data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+'),
    false
  );
  assert.equal(isSafeMediaDataOrHttpUrl('data:image/svg+xml,<svg onload=alert(1)>'), false);
  assert.equal(isSafeMediaDataOrHttpUrl('https://user:secret@example.com/bg.jpg'), false);
  assert.equal(isSafeMediaDataOrHttpUrl('https://example.com/bg.jpg");color:red'), false);
  assert.equal(isSafeMediaDataOrHttpUrl(`https://example.com/${'a'.repeat(2100)}.jpg`), false);

  assert.equal(isAllowedRasterImageMimeType('image/png'), true);
  assert.equal(isAllowedRasterImageMimeType('image/webp'), true);
  assert.equal(isAllowedRasterImageMimeType('image/svg+xml'), false);
  assert.equal(isAllowedRasterImageMimeType('text/html'), false);

  assert.equal(
    toSafeCssBackgroundImageUrl('https://example.com/bg.jpg'),
    'url("https://example.com/bg.jpg")'
  );
  assert.equal(
    toSafeCssBackgroundImageUrl('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='),
    undefined
  );
  assert.equal(toSafeCssBackgroundImageUrl('https://example.com/x");background:red'), undefined);

  const oversized = Array.from({ length: 10 }, (_, idx) =>
    createNewUserProfile({ name: `P${idx}` }, [])
  );
  assert.equal(saveProfiles(oversized, store).length, MAX_PROFILES);
});

test('MAL favorites enforce 10-anime cap, 10-character cap, and compute exact patches', () => {
  const library = Array.from({ length: 12 }, (_, idx) =>
    makeAnime(idx + 1, `Anime ${idx + 1}`, idx < 10, `mal:${100 + idx}`)
  );

  assert.equal(countFavoriteAnime(library), MAX_MAL_FAVORITE_ANIME);
  // Cannot add 11th anime favorite, but can toggle off existing favorite
  assert.equal(canAddFavoriteAnime(library, library[10]), false);
  assert.equal(canAddFavoriteAnime(library, library[0]), true);

  // Syncing from MAL resets favorites cleanly to matched MAL IDs
  const patches = computeMalFavoritePatches(library, [100, 111], []);
  const turnedOn = patches.filter((p) => p.isFavorite).map((p) => p.id);
  const turnedOff = patches.filter((p) => !p.isFavorite).map((p) => p.id);
  assert.deepEqual(turnedOn, [12]);
  assert.equal(turnedOff.length, 9);

  // Character favorites cap at 10
  let chars: FavoriteCharacterItem[] = [];
  for (let i = 0; i < MAX_MAL_FAVORITE_CHARACTERS; i += 1) {
    const res = toggleFavoriteCharacter(chars, {
      id: `char-${i}`,
      malId: 1000 + i,
      name: `Character ${i}`,
      imageUrl: null,
    });
    assert.equal(res.added, true);
    assert.equal(res.limitReached, false);
    chars = res.next;
  }
  const eleventh = toggleFavoriteCharacter(chars, {
    id: 'char-10',
    malId: 1010,
    name: 'Character 10',
    imageUrl: null,
  });
  assert.equal(eleventh.limitReached, true);
  assert.equal(eleventh.next.length, MAX_MAL_FAVORITE_CHARACTERS);
  assert.equal(isCharacterFavorited(chars, { name: 'Character 3' }), true);
});

test('favorite character matcher normalizes MAL "Last, First" against AniList "First Last" names', () => {
  const malFavorites: FavoriteCharacterItem[] = [
    { id: 'mal-char-23602', malId: 23602, name: 'Oshino, Shinobu', imageUrl: null },
    { id: 'mal-char-22037', malId: 22037, name: 'Senjougahara, Hitagi', imageUrl: null },
    { id: 'mal-char-40', malId: 40, name: 'Monkey D., Luffy', imageUrl: null },
    ...Array.from({ length: 7 }, (_, i) => ({
      id: `mal-char-${100 + i}`,
      malId: 100 + i,
      name: `Extra, Char${i}`,
      imageUrl: null,
    })),
  ];

  // Even with a different AniList ID and reversed Western name order, it must stay favorited
  assert.equal(
    isCharacterFavorited(malFavorites, { id: '23602', name: 'Shinobu Oshino' }),
    true
  );
  assert.equal(
    isCharacterFavorited(malFavorites, { id: '999999', name: 'Hitagi Senjougahara' }),
    true
  );
  assert.equal(
    isCharacterFavorited(malFavorites, { id: '40', name: 'Monkey D. Luffy' }),
    true
  );
  // Toggling an existing favorite at 10/10 removes it cleanly instead of hitting the cap
  const removed = toggleFavoriteCharacter(malFavorites, {
    id: '999999',
    name: 'Shinobu Oshino',
    imageUrl: null,
  });
  assert.equal(removed.limitReached, false);
  assert.equal(removed.added, false);
  assert.equal(removed.next.length, 9);
});

test('MAL favorites matcher handles punctuation, diacritics, and missing externalId', () => {
  assert.equal(normalizeMalTitleKey('Steins;Gate 0!'), 'steins gate 0');
  assert.equal(normalizeMalTitleKey('Kaguya-sama: Love is War'), 'kaguya sama love is war');

  const libraryWithoutIds = [
    makeAnime(1, 'Steins;Gate', false),
    makeAnime(2, 'Kaguya-sama: Love is War', false),
    makeAnime(3, 'Fullmetal Alchemist: Brotherhood', true, 'mal:5114'),
  ];

  const patches = computeMalFavoritePatches(
    libraryWithoutIds,
    [9253, 37999],
    ['Steins Gate', 'Kaguya sama Love is War']
  );

  assert.deepEqual(
    patches.sort((a, b) => a.id - b.id),
    [
      { id: 1, isFavorite: true },
      { id: 2, isFavorite: true },
      { id: 3, isFavorite: false },
    ]
  );
});

test('Drive root indexer matches anime folders and sidecar subtitles accurately', () => {
  const driveFolders: GoogleDriveItem[] = [
    {
      id: 'fld-1',
      name: '[BD 1080p] Bakemonogatari (Dual Audio)',
      mimeType: 'application/vnd.google-apps.folder',
      isFolder: true,
      sizeBytes: null,
      modifiedTime: null,
      thumbnailUrl: null,
      webViewLink: null,
      episodeNumber: null,
    },
    {
      id: 'fld-2',
      name: 'Sousou no Frieren',
      mimeType: 'application/vnd.google-apps.folder',
      isFolder: true,
      sizeBytes: null,
      modifiedTime: null,
      thumbnailUrl: null,
      webViewLink: null,
      episodeNumber: null,
    },
  ];

  const snapshot = buildDriveIndexSnapshot('root-anime', 'Animes', driveFolders);
  const matched = matchAnimeToIndexedDriveFolder('Bakemonogatari', snapshot);
  assert.equal(matched?.id, 'fld-1');
  const matched2 = matchAnimeToIndexedDriveFolder('Sousou no Frieren', snapshot);
  assert.equal(matched2?.id, 'fld-2');
  const unmatched = matchAnimeToIndexedDriveFolder('Cowboy Bebop', snapshot);
  assert.equal(unmatched, null);

  assert.equal(isSubtitleFilename('Ep01.pt-br.ass'), true);
  assert.equal(isSubtitleFilename('Ep01.mkv'), false);

  const sidecars: GoogleDriveItem[] = [
    {
      id: 'sub-1',
      name: 'Bakemonogatari - 01.pt-br.ass',
      mimeType: 'text/plain',
      isFolder: false,
      sizeBytes: 12000,
      modifiedTime: null,
      thumbnailUrl: null,
      webViewLink: null,
      episodeNumber: 1,
    },
    {
      id: 'sub-2',
      name: 'Bakemonogatari - 02.srt',
      mimeType: 'text/plain',
      isFolder: false,
      sizeBytes: 9000,
      modifiedTime: null,
      thumbnailUrl: null,
      webViewLink: null,
      episodeNumber: 2,
    },
  ];
  const matchedSubs = matchSidecarSubtitlesForEpisode(
    { name: 'Bakemonogatari - 01.mkv', episodeNumber: 1 },
    sidecars
  );
  assert.equal(matchedSubs.length, 1);
  assert.equal(matchedSubs[0].id, 'sub-1');
});

test('Playnite-style game launcher resolves Steam URIs, validates targets, and persists overrides', () => {
  const store = createMemoryStorage();
  const steamDefault = resolveDefaultLaunchConfig({
    externalId: 'steam:1245620',
    coverUrl: '',
    platform: 'PC (Steam)',
  });
  assert.equal(steamDefault?.provider, 'steam');
  assert.equal(steamDefault?.launchTarget, 'steam://rungameid/1245620');

  assert.equal(buildProviderLaunchUri('heroic', 'elden-ring'), 'heroic://launch/elden-ring');
  assert.equal(buildProviderLaunchUri('lutris', 'hollow-knight'), 'lutris:rungame/hollow-knight');
  assert.equal(isSafeLaunchTarget('steam://rungameid/1245620'), true);
  assert.equal(isSafeLaunchTarget('https://store.steampowered.com/app/1245620'), true);
  assert.equal(isSafeLaunchTarget('/Applications/Hades.app'), true);
  assert.equal(isSafeLaunchTarget('C:\\Games\\Hades\\Hades.exe'), true);

  // Reject unsafe URI schemes, credentials, control chars, whitespace, and empty targets
  assert.equal(isSafeLaunchTarget('javascript:alert(1)'), false);
  assert.equal(isSafeLaunchTarget('file:///etc/passwd'), false);
  assert.equal(isSafeLaunchTarget('https://user:secret@example.com/game'), false);
  assert.equal(isSafeLaunchTarget('steam://rungameid/12345\r\n--evil'), false);
  assert.equal(isSafeLaunchTarget('steam://rungameid/12345 --arg'), false);
  assert.equal(isSafeLaunchTarget('steam://'), false);
  assert.equal(isSafeLaunchTarget('https:not-a-host'), false);

  // Reject UNC network shares, path traversal segments, and shell metacharacters
  assert.equal(isSafeLaunchTarget('//attacker.example/share/game.exe'), false);
  assert.equal(isSafeLaunchTarget('\\\\attacker.example\\share\\game.exe'), false);
  assert.equal(isSafeLaunchTarget('/Applications/../bin/sh'), false);
  assert.equal(isSafeLaunchTarget('C:\\Games\\..\\Windows\\System32\\cmd.exe'), false);
  assert.equal(isSafeLaunchTarget('/bin/sh; rm -rf /'), false);
  assert.equal(isSafeLaunchTarget('C:\\Games\\%COMSPEC%\\run.exe'), false);
  assert.equal(isSafeLaunchTarget('/Applications/"Hades".app'), false);

  // Safe-by-construction URI builder never echoes disallowed schemes or unsafe custom targets
  assert.equal(buildProviderLaunchUri('steam', 'javascript:alert(1)'), '');
  assert.equal(buildProviderLaunchUri('custom', 'file:///etc/passwd'), '');
  assert.equal(buildProviderLaunchUri('custom', '//evil.example/share/run.exe'), '');
  assert.equal(buildProviderLaunchUri('heroic', 'bad\nid'), '');
  assert.equal(buildProviderLaunchUri('steam', 'steam://rungameid/1245620'), 'steam://rungameid/1245620');
  assert.equal(buildProviderLaunchUri('custom', 'C:\\Games\\Hades\\Hades.exe'), 'C:\\Games\\Hades\\Hades.exe');

  // saveGameLaunchConfig rejects unsafe targets or unknown providers without overwriting valid entries
  assert.equal(
    saveGameLaunchConfig(
      42,
      {
        provider: 'heroic',
        launchTarget: '  heroic://launch/cyberpunk  ',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      store
    ),
    true
  );
  assert.equal(
    saveGameLaunchConfig(
      42,
      {
        provider: 'custom',
        launchTarget: 'javascript:alert(1)',
        updatedAt: '2026-01-02T00:00:00.000Z',
      },
      store
    ),
    false
  );
  const loaded = loadGameLaunchConfig(
    { id: 42, externalId: null, coverUrl: '', platform: 'PC' },
    store
  );
  assert.equal(loaded?.provider, 'heroic');
  assert.equal(loaded?.launchTarget, 'heroic://launch/cyberpunk');
});

test('classifyLaunchTarget & openGameLaunchTarget route URIs and Windows/POSIX paths accurately on Tauri and Web', async () => {
  // Windows drive path must classify as local-path (never misread as 1-letter URI scheme "c:")
  assert.deepEqual(classifyLaunchTarget('C:\\Games\\Hades\\Hades.exe'), {
    kind: 'local-path',
    target: 'C:\\Games\\Hades\\Hades.exe',
  });
  assert.deepEqual(classifyLaunchTarget('/Applications/Hades.app'), {
    kind: 'local-path',
    target: '/Applications/Hades.app',
  });
  assert.deepEqual(classifyLaunchTarget('steam://rungameid/1145350'), {
    kind: 'uri',
    target: 'steam://rungameid/1145350',
    scheme: 'steam:',
  });
  assert.deepEqual(classifyLaunchTarget('javascript:alert(1)'), { kind: 'invalid' });

  // Tauri Desktop launches steam:// via openUrl instead of silently dropping non-HTTP schemes
  const tauriUrls: string[] = [];
  const tauriPaths: string[] = [];
  assert.equal(
    await openGameLaunchTarget('steam://rungameid/1145350', {
      isTauri: true,
      openTauriUrl: async (u) => {
        tauriUrls.push(u);
      },
    }),
    'launched'
  );
  assert.deepEqual(tauriUrls, ['steam://rungameid/1145350']);

  // Tauri Desktop launches local executables via openPath and falls back to copy on rejection
  assert.equal(
    await openGameLaunchTarget('C:\\Games\\Hades\\Hades.exe', {
      isTauri: true,
      openTauriPath: async (p) => {
        tauriPaths.push(p);
      },
    }),
    'launched'
  );
  assert.deepEqual(tauriPaths, ['C:\\Games\\Hades\\Hades.exe']);

  assert.equal(
    await openGameLaunchTarget('/Applications/Hades.app', {
      isTauri: true,
      openTauriPath: async () => {
        throw new Error('denied');
      },
    }),
    'copy-local-path'
  );

  // Web routes URIs via triggerWebUri and local Windows paths to copy-local-path
  const webUris: string[] = [];
  assert.equal(
    await openGameLaunchTarget('heroic://launch/hades2', {
      isTauri: false,
      triggerWebUri: (u) => {
        webUris.push(u);
      },
    }),
    'launched'
  );
  assert.deepEqual(webUris, ['heroic://launch/hades2']);

  assert.equal(
    await openGameLaunchTarget('C:\\Games\\Hades\\Hades.exe', {
      isTauri: false,
      triggerWebUri: () => {
        throw new Error('should not treat Windows drive path as web URI');
      },
    }),
    'copy-local-path'
  );

  assert.equal(await openGameLaunchTarget('javascript:alert(1)', { isTauri: true }), 'invalid');
});


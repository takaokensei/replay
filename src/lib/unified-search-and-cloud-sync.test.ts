import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUnifiedSearchResults,
  filterSpotlightCommands,
  type SpotlightCommandItem,
} from './unified-search.ts';
import {
  computeWorkspaceFingerprint,
  isFirestoreOfflineError,
  mergeCloudWorkspaceWithLocal,
  prepareWorkspaceForCloudSync,
  type CloudWorkspaceData,
} from './workspace-cloud-sync.ts';
import type { GameItem } from './games-logic.ts';
import type { DriveIndexSnapshot } from './drive-indexer.ts';
import type { FavoriteCharacterItem } from './mal-favorites.ts';
import { createDefaultProfile } from './profiles.ts';

function makeItem(overrides: Partial<GameItem> & { id: number; title: string }): GameItem {
  return {
    developer: 'Studio',
    platform: 'PC',
    genre: 'Ação',
    releaseYear: 2024,
    status: 'playing',
    rating: 5,
    hoursPlayed: 10,
    isFavorite: false,
    coverUrl: null,
    accentTone: 'slate',
    summary: '',
    notes: '',
    sessions: [],
    goals: [],
    achievements: [],
    mediaType: 'game',
    episodesWatched: 0,
    totalEpisodes: null,
    externalId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

test('buildUnifiedSearchResults returns empty for queries shorter than 2 chars', () => {
  const res = buildUnifiedSearchResults({
    query: 'f',
    allItems: [makeItem({ id: 1, title: 'Frieren', mediaType: 'anime' })],
    activeMediaType: 'game',
    favoriteCharacters: [],
    driveIndexSnapshot: null,
  });
  assert.equal(res.flat.length, 0);
});

test('buildUnifiedSearchResults finds cross-media titles, favorite characters, and Drive folders', () => {
  const frierenAnime = makeItem({
    id: 10,
    title: 'Sousou no Frieren',
    developer: 'Madhouse',
    genre: 'Fantasia',
    mediaType: 'anime',
    externalId: 'mal:52991',
  });
  const hadesGame = makeItem({
    id: 11,
    title: 'Hades II',
    developer: 'Supergiant Games',
    mediaType: 'game',
  });
  const chars: FavoriteCharacterItem[] = [
    {
      id: 'mal-char-184313',
      malId: 184313,
      name: 'Frieren',
      animeTitle: 'Sousou no Frieren',
      imageUrl: 'https://cdn.myanimelist.net/images/characters/1.jpg',
    },
  ];
  const driveSnap: DriveIndexSnapshot = {
    rootFolderId: 'root-animes',
    rootFolderName: 'Animes',
    indexedAt: '2026-12-08T00:00:00.000Z',
    folders: [
      {
        id: 'folder-frieren',
        name: 'Sousou no Frieren (1080p)',
        normalizedName: 'sousou no frieren',
        tokens: ['sousou', 'frieren'],
        seasonNumber: null,
      },
    ],
  };

  const driveMap = new Map<number, { folderId: string; folderName: string }>([
    [10, { folderId: 'folder-frieren', folderName: 'Sousou no Frieren (1080p)' }],
  ]);

  const res = buildUnifiedSearchResults({
    query: 'frieren',
    allItems: [hadesGame, frierenAnime],
    activeMediaType: 'game',
    favoriteCharacters: chars,
    driveIndexSnapshot: driveSnap,
    driveMatchesByItemId: driveMap,
  });

  assert.equal(res.titles.length, 1);
  assert.equal(res.titles[0].item.id, 10);
  assert.equal(res.titles[0].mediaType, 'anime');

  assert.equal(res.characters.length, 1);
  assert.equal(res.characters[0].character.name, 'Frieren');

  assert.equal(res.driveFolders.length, 1);
  assert.equal(res.driveFolders[0].matchedAnime?.id, 10);
  assert.equal(res.flat.length, 3);
});

test('prepareWorkspaceForCloudSync enforces bounds and strips oversized data URLs', () => {
  const bigDataUrl = `data:image/png;base64,${'A'.repeat(60_000)}`;
  const raw: CloudWorkspaceData = {
    activeProfileId: 'missing-id',
    profiles: Array.from({ length: 8 }, (_, idx) => ({
      ...createDefaultProfile(`Perfil ${idx + 1}`),
      id: `p-${idx + 1}`,
      avatarUrl: idx === 0 ? bigDataUrl : 'https://example.com/avatar.jpg',
      wallpaperUrl: idx === 0 ? bigDataUrl : 'https://example.com/wall.jpg',
    })),
    favoriteCharactersByProfile: {
      'p-1': Array.from({ length: 14 }, (_, idx) => ({
        id: `c-${idx}`,
        name: `Char ${idx}`,
        imageUrl: 'https://example.com/c.jpg',
      })),
    },
    driveLinks: Object.fromEntries(
      Array.from({ length: 5 }, (_, idx) => [
        `mal-${idx}`,
        {
          id: `f-${idx}`,
          name: `Anime ${idx}`,
          kind: 'folder' as const,
          mimeType: 'application/vnd.google-apps.folder',
          linkedAt: '2026-12-08T00:00:00.000Z',
        },
      ])
    ),
    driveIndexByProfile: {},
  };

  const prepared = prepareWorkspaceForCloudSync(raw);
  assert.equal(prepared.profiles.length, 6);
  assert.equal(prepared.activeProfileId, 'p-1');
  assert.equal(prepared.profiles[0].avatarUrl, null);
  assert.equal(prepared.profiles[0].wallpaperUrl, null);
  assert.equal(prepared.profiles[1].avatarUrl, 'https://example.com/avatar.jpg');
  assert.equal(prepared.favoriteCharactersByProfile['p-1'].length, 10);
  assert.equal(Object.keys(prepared.driveLinks).length, 5);
});

test('mergeCloudWorkspaceWithLocal preserves local custom data URLs and stabilizes fingerprint', () => {
  const localProfile = {
    ...createDefaultProfile('Principal'),
    id: 'profile-default',
    avatarUrl: 'data:image/png;base64,LOCALDATA',
  };
  const cloudProfile = {
    ...createDefaultProfile('Principal'),
    id: 'profile-default',
    avatarUrl: null,
    malUsername: 'caua_mal',
  };

  const local: CloudWorkspaceData = {
    activeProfileId: 'profile-default',
    profiles: [localProfile],
    favoriteCharactersByProfile: {},
    driveLinks: {
      'mal-1': {
        id: 'local-f1',
        name: 'Local Folder',
        kind: 'folder',
        mimeType: 'application/vnd.google-apps.folder',
        linkedAt: '2026-12-08T00:00:00.000Z',
      },
    },
    driveIndexByProfile: {},
    episodeResumes: {
      'drive:ep-1': { positionSeconds: 200, durationSeconds: 1440, updatedAt: 1000 },
      'drive:ep-2': { positionSeconds: 450, durationSeconds: 1440, updatedAt: 9000 },
    },
  };

  const cloud: CloudWorkspaceData = {
    activeProfileId: 'profile-default',
    profiles: [cloudProfile],
    favoriteCharactersByProfile: {
      'profile-default': [{ id: 'mal-char-1', name: 'Luffy', imageUrl: null }],
    },
    driveLinks: {
      'mal-2': {
        id: 'cloud-f2',
        name: 'Cloud Folder',
        kind: 'folder',
        mimeType: 'application/vnd.google-apps.folder',
        linkedAt: '2026-12-08T00:00:00.000Z',
      },
    },
    driveIndexByProfile: {},
    episodeResumes: {
      'drive:ep-1': { positionSeconds: 615, durationSeconds: 1440, updatedAt: 5000 },
      'drive:ep-2': { positionSeconds: 100, durationSeconds: 1440, updatedAt: 2000 },
    },
  };

  const merged = mergeCloudWorkspaceWithLocal(cloud, local);
  assert.equal(merged.profiles[0].malUsername, 'caua_mal');
  assert.equal(merged.profiles[0].avatarUrl, 'data:image/png;base64,LOCALDATA');
  assert.equal(merged.favoriteCharactersByProfile['profile-default'].length, 1);
  assert.ok(merged.driveLinks['mal-1']);
  assert.ok(merged.driveLinks['mal-2']);
  assert.equal(merged.episodeResumes?.['drive:ep-1']?.positionSeconds, 615);
  assert.equal(merged.episodeResumes?.['drive:ep-2']?.positionSeconds, 450);

  const fp1 = computeWorkspaceFingerprint(merged);
  const fp2 = computeWorkspaceFingerprint(merged);
  assert.equal(fp1, fp2);
});

test('filterSpotlightCommands matches diacritic-insensitive labels and keywords', () => {
  const commands: SpotlightCommandItem[] = [
    {
      id: 'smart',
      label: 'O que assistir agora?',
      subtitle: 'Sugestão inteligente',
      keywords: ['assistir', 'recomendar', 'watch'],
      category: 'quick',
    },
    {
      id: 'theme',
      label: 'Alternar para modo claro',
      keywords: ['tema', 'light', 'aparencia'],
      category: 'appearance',
    },
    {
      id: 'prefs',
      label: 'Preferências e Streaming',
      keywords: ['configuracoes', 'drive'],
      category: 'navigation',
    },
  ];

  assert.equal(filterSpotlightCommands(commands, '').length, 3);
  assert.equal(filterSpotlightCommands(commands, 'preferencias')[0]?.id, 'prefs');
  assert.equal(filterSpotlightCommands(commands, 'watch')[0]?.id, 'smart');
  assert.equal(filterSpotlightCommands(commands, 'claro')[0]?.id, 'theme');
  assert.equal(filterSpotlightCommands(commands, 'zzzzzz').length, 0);
});

test('isFirestoreOfflineError detects offline/unavailable errors without masking permission denials', () => {
  assert.equal(
    isFirestoreOfflineError(new Error('Failed to get document because the client is offline.')),
    true
  );
  assert.equal(
    isFirestoreOfflineError({ code: 'unavailable', message: 'Backend unreachable' }),
    true
  );
  assert.equal(
    isFirestoreOfflineError({ code: 'permission-denied', message: 'Missing or insufficient permissions.' }),
    false
  );
  assert.equal(isFirestoreOfflineError(null), false);
});



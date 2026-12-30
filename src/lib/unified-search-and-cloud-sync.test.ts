import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUnifiedSearchResults,
  filterSpotlightCommands,
  formatUnifiedSearchLiveStatus,
  getUnifiedSearchOptionId,
  resolveUnifiedSearchActiveDescendant,
  stepUnifiedSearchIndex,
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

test('prepareWorkspaceForCloudSync and mergeCloudWorkspaceWithLocal bound and merge AI Curator feedback and history', () => {
  const baseProfile = {
    ...createDefaultProfile('Principal'),
    id: 'profile-default',
  };

  const makeCard = (anilistId: number, title: string) => ({
    anilistId,
    malId: anilistId + 1000,
    title,
    coverUrl: 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/1.jpg',
    bannerUrl: 'javascript:alert(1)',
    format: 'TV',
    episodes: 12,
    seasonYear: 2024,
    averageScore: 84,
    genres: ['Mystery', 'Drama'],
    studios: ['Madhouse'],
    synopsis: 'A tight atmospheric mystery.',
    siteUrl: 'https://anilist.co/anime/1',
    matchScore: 93,
    headline: 'High-conviction pick',
    whyItFits: 'Fits your psychological mystery DNA.',
    connectedTo: ['Steins;Gate'],
    vibeTags: ['Mystery'],
    source: 'graph' as const,
  });

  const local: CloudWorkspaceData = {
    activeProfileId: 'profile-default',
    profiles: [baseProfile],
    favoriteCharactersByProfile: {},
    driveLinks: {},
    driveIndexByProfile: {},
    curatorFeedbackByProfile: {
      'profile-default': [
        {
          anilistId: 101,
          title: 'Local Seen Anime',
          reason: 'already_watched',
          createdAt: '2026-12-10T10:00:00.000Z',
        },
        {
          anilistId: 202,
          title: 'Shared Conflict Anime',
          reason: 'not_interested',
          createdAt: '2026-12-12T12:00:00.000Z',
        },
      ],
      'orphan-profile': [
        {
          anilistId: 999,
          title: 'Orphan',
          reason: 'not_interested',
          createdAt: '2026-12-10T10:00:00.000Z',
        },
      ],
    },
    curatorHistoryByProfile: {
      'profile-default': [
        {
          id: 'cur-local-1',
          createdAt: '2026-12-11T09:00:00.000Z',
          mood: 'dna_hidden_gems',
          prompt: 'Mistério curto',
          quickFilters: ['under_13'],
          summary: 'Seleção local',
          recommendations: [makeCard(501, 'Odd Taxi')],
        },
      ],
    },
  };

  const cloud: CloudWorkspaceData = {
    activeProfileId: 'profile-default',
    profiles: [baseProfile],
    favoriteCharactersByProfile: {},
    driveLinks: {},
    driveIndexByProfile: {},
    curatorFeedbackByProfile: {
      'profile-default': [
        {
          anilistId: 202,
          title: 'Shared Conflict Anime',
          reason: 'already_watched',
          createdAt: '2026-12-10T08:00:00.000Z',
        },
        {
          anilistId: 303,
          title: 'Cloud Skipped Anime',
          reason: 'not_interested',
          createdAt: '2026-12-11T08:00:00.000Z',
        },
      ],
    },
    curatorHistoryByProfile: {
      'profile-default': [
        {
          id: 'cur-cloud-1',
          createdAt: '2026-12-12T09:00:00.000Z',
          mood: 'movies',
          prompt: 'Filme fechado',
          quickFilters: [],
          summary: 'Seleção nuvem',
          recommendations: [makeCard(601, 'Perfect Blue')],
        },
      ],
    },
  };

  const preparedLocal = prepareWorkspaceForCloudSync(local);
  assert.equal(preparedLocal.curatorFeedbackByProfile?.['orphan-profile'], undefined);
  assert.equal(
    preparedLocal.curatorHistoryByProfile?.['profile-default']?.[0]?.recommendations[0]?.bannerUrl,
    null
  );

  const merged = mergeCloudWorkspaceWithLocal(cloud, local);
  const mergedFb = merged.curatorFeedbackByProfile?.['profile-default'] ?? [];
  assert.equal(mergedFb.length, 3);
  const conflict = mergedFb.find((f) => f.anilistId === 202);
  assert.equal(conflict?.reason, 'not_interested'); // newer local timestamp wins

  const mergedHist = merged.curatorHistoryByProfile?.['profile-default'] ?? [];
  assert.equal(mergedHist.length, 2);
  assert.equal(mergedHist[0].id, 'cur-cloud-1'); // sorted newest first
  assert.equal(mergedHist[1].id, 'cur-local-1');
});

test('unified search combobox helpers sanitize option ids and avoid dangling aria-activedescendant', () => {
  assert.equal(
    getUnifiedSearchOptionId('title-42'),
    'replay-unified-search-opt-title-42'
  );
  assert.equal(
    getUnifiedSearchOptionId('drive-abc/123:x'),
    'replay-unified-search-opt-drive-abc_123_x'
  );

  const hits = [{ id: 'title-1' }, { id: 'char-2' }, { id: 'drive-3' }];
  // Closed popover MUST yield undefined so aria-activedescendant is never dangling
  assert.equal(resolveUnifiedSearchActiveDescendant(hits, 0, false), undefined);
  assert.equal(resolveUnifiedSearchActiveDescendant([], 0, true), undefined);
  // Open popover resolves valid index and clamps out-of-range indices safely
  assert.equal(
    resolveUnifiedSearchActiveDescendant(hits, 1, true),
    'replay-unified-search-opt-char-2'
  );
  assert.equal(
    resolveUnifiedSearchActiveDescendant(hits, 99, true),
    'replay-unified-search-opt-drive-3'
  );
  assert.equal(
    resolveUnifiedSearchActiveDescendant(hits, -5, true),
    'replay-unified-search-opt-title-1'
  );
});

test('stepUnifiedSearchIndex wraps ArrowUp/ArrowDown and jumps to Home/End boundaries', () => {
  assert.equal(stepUnifiedSearchIndex(0, 3, 'ArrowDown'), 1);
  assert.equal(stepUnifiedSearchIndex(2, 3, 'ArrowDown'), 0);
  assert.equal(stepUnifiedSearchIndex(0, 3, 'ArrowUp'), 2);
  assert.equal(stepUnifiedSearchIndex(2, 3, 'ArrowUp'), 1);
  assert.equal(stepUnifiedSearchIndex(2, 3, 'Home'), 0);
  assert.equal(stepUnifiedSearchIndex(0, 3, 'End'), 2);
  assert.equal(stepUnifiedSearchIndex(0, 0, 'ArrowDown'), 0);
});

test('formatUnifiedSearchLiveStatus returns polite PT/EN result summaries for >=2 char queries', () => {
  assert.equal(formatUnifiedSearchLiveStatus(0, 'e', true), '');
  assert.equal(
    formatUnifiedSearchLiveStatus(0, 'xyz', false),
    'No quick results for "xyz".'
  );
  assert.equal(
    formatUnifiedSearchLiveStatus(1, 'Elden', false),
    '1 quick result available for "Elden".'
  );
  assert.equal(
    formatUnifiedSearchLiveStatus(4, 'Elden', true),
    '4 resultados rápidos disponíveis para "Elden".'
  );
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { computeVideoStageBounds } from './player-utils';
import {
  buildDriveIndexSnapshot,
  computeDiceSimilarity,
  extractSeasonNumber,
  matchAnimeToIndexedDriveFolderDetailed,
} from './drive-indexer';
import {
  computeCollectionCounts,
  filterAndSortGames,
  type GameItem,
} from './games-logic';

test('computeVideoStageBounds frames 16:9 anime cleanly inside 21:9 ultrawide viewport', () => {
  const bounds = computeVideoStageBounds(2560, 1080, 1920, 1080, 'contain');
  assert.equal(bounds.width, 1920);
  assert.equal(bounds.height, 1080);
  assert.equal(bounds.left, 320);
  assert.equal(bounds.top, 0);
  assert.equal(bounds.hasPillarbox, true);
  assert.equal(bounds.hasLetterbox, false);
});

test('computeVideoStageBounds uses full viewport in cover mode and on matching 16:9 screens', () => {
  const cover = computeVideoStageBounds(2560, 1080, 1920, 1080, 'cover');
  assert.equal(cover.left, 0);
  assert.equal(cover.width, 2560);
  assert.equal(cover.hasPillarbox, false);

  const exact = computeVideoStageBounds(1920, 1080, 1920, 1080, 'contain');
  assert.equal(exact.left, 0);
  assert.equal(exact.top, 0);
  assert.equal(exact.width, 1920);
  assert.equal(exact.height, 1080);
  assert.equal(exact.hasPillarbox, false);
});

test('computeVideoStageBounds handles 4:3 classic anime on 16:9 monitor without horizontal overflow', () => {
  const bounds = computeVideoStageBounds(1920, 1080, 1440, 1080, 'contain');
  assert.equal(bounds.width, 1440);
  assert.equal(bounds.left, 240);
  assert.equal(bounds.hasPillarbox, true);
});

test('extractSeasonNumber distinguishes sequels cleanly', () => {
  assert.equal(extractSeasonNumber('Spy x Family'), null);
  assert.equal(extractSeasonNumber('Spy x Family Season 2'), 2);
  assert.equal(extractSeasonNumber('Spy x Family 2nd Season'), 2);
  assert.equal(extractSeasonNumber('Jujutsu Kaisen S02 (1080p)'), 2);
  assert.equal(extractSeasonNumber('Overlord III'), 3);
});

test('computeDiceSimilarity tolerates romanization spelling differences', () => {
  const sim = computeDiceSimilarity('shingeki no kyojin', 'shingeki no kyoujin');
  assert.ok(sim > 0.9, `expected > 0.9, got ${sim}`);
});

test('matchAnimeToIndexedDriveFolderDetailed matches English aliases, romanization diffs, and guards seasons', () => {
  const snapshot = buildDriveIndexSnapshot('root-1', 'Animes', [
    {
      id: 'f-bisque',
      name: 'My Dress-Up Darling (1080p) Dual Audio',
      mimeType: 'application/vnd.google-apps.folder',
      isFolder: true,
      sizeBytes: null,
      modifiedTime: null,
      thumbnailUrl: null,
      webViewLink: null,
      episodeNumber: null,
    },
    {
      id: 'f-aot',
      name: '[SubsPlease] Shingeki no Kyoujin',
      mimeType: 'application/vnd.google-apps.folder',
      isFolder: true,
      sizeBytes: null,
      modifiedTime: null,
      thumbnailUrl: null,
      webViewLink: null,
      episodeNumber: null,
    },
    {
      id: 'f-spy-s1',
      name: 'Spy x Family',
      mimeType: 'application/vnd.google-apps.folder',
      isFolder: true,
      sizeBytes: null,
      modifiedTime: null,
      thumbnailUrl: null,
      webViewLink: null,
      episodeNumber: null,
    },
    {
      id: 'f-spy-s2',
      name: 'Spy x Family Season 2',
      mimeType: 'application/vnd.google-apps.folder',
      isFolder: true,
      sizeBytes: null,
      modifiedTime: null,
      thumbnailUrl: null,
      webViewLink: null,
      episodeNumber: null,
    },
    {
      id: 'f-frieren',
      name: 'Frieren',
      mimeType: 'application/vnd.google-apps.folder',
      isFolder: true,
      sizeBytes: null,
      modifiedTime: null,
      thumbnailUrl: null,
      webViewLink: null,
      episodeNumber: null,
    },
  ]);

  const bisque = matchAnimeToIndexedDriveFolderDetailed(
    'Sono Bisque Doll wa Koi wo Suru',
    snapshot
  );
  assert.equal(bisque?.source.id, 'f-bisque');
  assert.equal(bisque?.matchKind, 'alias');

  const aot = matchAnimeToIndexedDriveFolderDetailed('Shingeki no Kyojin', snapshot);
  assert.equal(aot?.source.id, 'f-aot');

  const spyS1 = matchAnimeToIndexedDriveFolderDetailed('Spy x Family', snapshot);
  assert.equal(spyS1?.source.id, 'f-spy-s1');

  const spyS2 = matchAnimeToIndexedDriveFolderDetailed(
    'Spy x Family 2nd Season',
    snapshot
  );
  assert.equal(spyS2?.source.id, 'f-spy-s2');

  const frieren = matchAnimeToIndexedDriveFolderDetailed(
    'Sousou no Frieren',
    snapshot
  );
  assert.equal(frieren?.source.id, 'f-frieren');

  const unrelated = matchAnimeToIndexedDriveFolderDetailed(
    'Cowboy Bebop',
    snapshot
  );
  assert.equal(unrelated, null);
});

test('filterAndSortGames and computeCollectionCounts support In Drive streaming collection', () => {
  const base: GameItem = {
    id: 1,
    mediaType: 'anime',
    title: 'Sousou no Frieren',
    developer: 'Madhouse',
    platform: 'MyAnimeList',
    genre: 'Fantasia',
    releaseYear: 2023,
    status: 'completed',
    rating: 5,
    hoursPlayed: 11,
    episodesWatched: 28,
    totalEpisodes: 28,
    isFavorite: true,
    coverUrl: null,
    accentTone: 'slate',
    notes: '',
    summary: '',
    sessions: [],
    goals: [],
    achievements: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
  };
  const items: GameItem[] = [
    base,
    { ...base, id: 2, title: 'Cowboy Bebop', isFavorite: false },
  ];
  const driveAvailableIds = new Set<number>([1]);

  const counts = computeCollectionCounts(items, driveAvailableIds);
  assert.equal(counts.drive, 1);

  const onlyDrive = filterAndSortGames(items, {
    collection: 'drive',
    query: '',
    platform: 'all',
    genre: 'all',
    sortBy: 'updated',
    mediaType: 'anime',
    driveAvailableIds,
  });
  assert.deepEqual(
    onlyDrive.map((x) => x.id),
    [1]
  );
});

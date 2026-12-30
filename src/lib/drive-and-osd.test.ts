import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeNumberKeySeekTarget,
  computeVideoStageBounds,
  formatEndsAtClock,
  stepPlaybackSpeed,
} from './player-utils';
import {
  buildDriveIndexSnapshot,
  computeDiceSimilarity,
  extractSeasonNumber,
  loadAllLinkedDriveSourcesMap,
  loadDriveIndexSnapshot,
  matchAnimeToIndexedDriveFolderDetailed,
  resolveDriveMatchesForLibrary,
  saveDriveIndexSnapshot,
} from './drive-indexer';
import {
  computeCollectionCounts,
  filterAndSortGames,
  type GameItem,
} from './games-logic';

test('stepPlaybackSpeed steps cleanly across speed presets and clamps at edges', () => {
  assert.equal(stepPlaybackSpeed(1, 1), 1.25);
  assert.equal(stepPlaybackSpeed(1, -1), 0.75);
  assert.equal(stepPlaybackSpeed(2, 1), 2);
  assert.equal(stepPlaybackSpeed(0.5, -1), 0.5);
});

test('computeNumberKeySeekTarget maps 0-9 keys to 0%-90% of video duration', () => {
  assert.equal(computeNumberKeySeekTarget(0, 1400), 0);
  assert.equal(computeNumberKeySeekTarget(5, 1400), 700);
  assert.equal(computeNumberKeySeekTarget(9, 1000), 900);
  assert.equal(computeNumberKeySeekTarget(10, 1000), null);
  assert.equal(computeNumberKeySeekTarget(3, 0), null);
});

test('formatEndsAtClock accounts for remaining time and playback speed', () => {
  const fixedNow = Date.UTC(2026, 5, 1, 12, 0, 0);
  const at1x = formatEndsAtClock(0, 1800, 1, fixedNow, 'pt-BR');
  const at2x = formatEndsAtClock(0, 1800, 2, fixedNow, 'pt-BR');
  assert.ok(at1x && at1x.length >= 4);
  assert.ok(at2x && at2x.length >= 4);
  assert.notEqual(at1x, at2x);
  assert.equal(formatEndsAtClock(1798, 1800, 1, fixedNow, 'en'), null);
  assert.equal(formatEndsAtClock(0, 0, 1, fixedNow, 'en'), null);
});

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
  const folder = (id: string, name: string) => ({
    id,
    name,
    mimeType: 'application/vnd.google-apps.folder',
    isFolder: true,
    sizeBytes: null,
    modifiedTime: null,
    thumbnailUrl: null,
    webViewLink: null,
    episodeNumber: null,
  });

  const snapshot = buildDriveIndexSnapshot('root-1', 'Animes', [
    folder('f-bisque', 'My Dress-Up Darling (1080p) Dual Audio'),
    folder('f-aot', '[SubsPlease] Shingeki no Kyoujin'),
    folder('f-spy-s1', 'Spy x Family'),
    folder('f-spy-s2', 'Spy x Family Season 2'),
    folder('f-frieren', 'Frieren'),
    folder('f-steins', 'Steins;Gate'),
    folder('f-tasogare', 'Tasogare Otome x Amnesia'),
    folder('f-slime', 'Tensei Shitara Slime Datta Ken'),
    folder('f-konosuba', 'Kono Subarashii Sekai ni Shukufuku wo'),
    folder('f-util', 'Legendas'),
    folder('f-year', '2024'),
  ]);

  // Utility & year folders are excluded from index
  assert.equal(
    snapshot.folders.some((f) => f.id === 'f-util' || f.id === 'f-year'),
    false
  );

  // True positives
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

  // Strict false-positive guards (common issues in real 600+ anime MAL libraries)
  assert.equal(matchAnimeToIndexedDriveFolderDetailed('Cowboy Bebop', snapshot), null);
  assert.equal(matchAnimeToIndexedDriveFolderDetailed('Gate', snapshot), null);
  assert.equal(matchAnimeToIndexedDriveFolderDetailed('Amnesia', snapshot), null);
  assert.equal(
    matchAnimeToIndexedDriveFolderDetailed('Tensei Shitara Ken Deshita', snapshot),
    null
  );
  assert.equal(
    matchAnimeToIndexedDriveFolderDetailed('Kono Sekai wa Fukanzen Sugiru', snapshot),
    null
  );
  assert.equal(
    matchAnimeToIndexedDriveFolderDetailed('Spy x Family Part 2', snapshot),
    null
  );
  assert.equal(
    matchAnimeToIndexedDriveFolderDetailed('Spy x Family Movie: Code White', snapshot),
    null
  );
  assert.equal(
    matchAnimeToIndexedDriveFolderDetailed('Sousou no Frieren: Mini Anime', snapshot),
    null
  );
  assert.equal(
    matchAnimeToIndexedDriveFolderDetailed('Shingeki no Kyojin: The Final Season', snapshot),
    null
  );
  assert.equal(
    matchAnimeToIndexedDriveFolderDetailed('Shingeki no Kyojin Season 3', snapshot),
    null
  );
});

test('resolveDriveMatchesForLibrary enforces global 1-to-1 folder matching without fan-out', () => {
  const snapshot = buildDriveIndexSnapshot('root-1', 'Animes', [
    {
      id: 'f-frieren',
      name: 'Sousou no Frieren',
      mimeType: 'application/vnd.google-apps.folder',
      isFolder: true,
      sizeBytes: null,
      modifiedTime: null,
      thumbnailUrl: null,
      webViewLink: null,
      episodeNumber: null,
    },
    {
      id: 'f-spy',
      name: 'Spy x Family',
      mimeType: 'application/vnd.google-apps.folder',
      isFolder: true,
      sizeBytes: null,
      modifiedTime: null,
      thumbnailUrl: null,
      webViewLink: null,
      episodeNumber: null,
    },
  ]);

  const library = [
    { id: 1, title: 'Sousou no Frieren', externalId: 'mal:52991' },
    { id: 2, title: 'Sousou no Frieren: Mini Anime', externalId: 'mal:56805' },
    { id: 3, title: 'Spy x Family', externalId: 'mal:50265' },
    { id: 4, title: 'Spy x Family Part 2', externalId: 'mal:50602' },
    { id: 5, title: 'Spy x Family Season 2', externalId: 'mal:53887' },
    { id: 6, title: 'Spy x Family Movie: Code White', externalId: 'mal:53888' },
    { id: 7, title: 'Amnesia', externalId: 'mal:15085' },
  ];

  const resolved = resolveDriveMatchesForLibrary(library, snapshot);
  assert.deepEqual([...resolved.keys()].sort((a, b) => a - b), [1, 3]);
  assert.equal(resolved.get(1)?.folderId, 'f-frieren');
  assert.equal(resolved.get(3)?.folderId, 'f-spy');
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

test('loadAllLinkedDriveSourcesMap isolates corrupted JSON entries and saveDriveIndexSnapshot(null) removes stale keys', () => {
  const backing = new Map<string, string>();
  let removeCalls = 0;
  const store = {
    get length() {
      return backing.size;
    },
    key(index: number) {
      return Array.from(backing.keys())[index] ?? null;
    },
    getItem(key: string) {
      return backing.has(key) ? backing.get(key)! : null;
    },
    setItem(key: string, value: string) {
      backing.set(key, value);
    },
    removeItem(key: string) {
      removeCalls += 1;
      backing.delete(key);
    },
  };

  store.setItem(
    'replay:anime-drive:mal-1',
    JSON.stringify({
      id: 'folder-1',
      name: 'Cowboy Bebop',
      kind: 'folder',
      mimeType: 'application/vnd.google-apps.folder',
      linkedAt: '2026-12-24T00:00:00.000Z',
    })
  );
  // Corrupt middle entry must NOT abort loading subsequent valid links
  store.setItem('replay:anime-drive:mal-999', '{broken-json');
  store.setItem(
    'replay:anime-drive:mal-2',
    JSON.stringify({
      id: 'folder-2',
      name: 'Sousou no Frieren',
      kind: 'folder',
      mimeType: 'application/vnd.google-apps.folder',
      linkedAt: '2026-12-24T00:00:00.000Z',
    })
  );

  const loaded = loadAllLinkedDriveSourcesMap(store);
  assert.equal(loaded.size, 2);
  assert.equal(loaded.get('mal-1')?.id, 'folder-1');
  assert.equal(loaded.get('mal-2')?.id, 'folder-2');
  assert.equal(loaded.has('mal-999'), false);

  const snap = buildDriveIndexSnapshot('root-1', 'Animes', []);
  saveDriveIndexSnapshot(snap, 'profile-test', store);
  assert.ok(loadDriveIndexSnapshot('profile-test', store));
  saveDriveIndexSnapshot(null, 'profile-test', store);
  assert.equal(removeCalls, 1);
  assert.equal(loadDriveIndexSnapshot('profile-test', store), null);
});


import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyDriveEpisode,
  extractDriveCopyNumber,
  extractQualityBadge,
  extractSmartEpisodeNumber,
  organizeDriveEpisodes,
  type OfficialAnimeEpisodeMeta,
} from './drive-episodes.ts';
import type { GoogleDriveItem } from './google-drive.ts';

function makeDriveItem(
  id: string,
  name: string,
  sizeBytes = 1_200_000_000
): GoogleDriveItem {
  return {
    id,
    name,
    mimeType: 'video/x-matroska',
    isFolder: false,
    sizeBytes,
    modifiedTime: null,
    thumbnailUrl: null,
    webViewLink: `https://drive.google.com/file/d/${id}/view`,
    episodeNumber: null,
  };
}

test('extractSmartEpisodeNumber handles Bakemonogatari Blu-Ray filenames and Drive (1) copies', () => {
  assert.equal(
    extractSmartEpisodeNumber('01 (1920x1080 Blu-Ray ) (1).mkv', 'Bakemonogatari'),
    1
  );
  assert.equal(
    extractSmartEpisodeNumber('02 (1920x1080 Blu-Ray ).mkv', 'Bakemonogatari'),
    2
  );
  assert.equal(
    extractSmartEpisodeNumber('Bakemonogatari 15 (1920x1080 Blu-Ray ) (1).mkv', 'Bakemonogatari'),
    15
  );
  assert.equal(
    extractSmartEpisodeNumber('[Coalgirls]_Bakemonogatari_03_(1920x1080_Blu-Ray_FLAC)_[ABCD1234].mkv', 'Bakemonogatari'),
    3
  );
  assert.equal(
    extractSmartEpisodeNumber('Sousou.no.Frieren.S01E28.1080p.WEB-DL.mkv', 'Sousou no Frieren'),
    28
  );
  // Extras must NOT be misclassified as main episode numbers
  assert.equal(
    extractSmartEpisodeNumber('Bakemonogatari NCOP 01 (1920x1080 Blu-Ray).mkv', 'Bakemonogatari'),
    null
  );
  assert.equal(
    extractSmartEpisodeNumber('Bakemonogatari PV 02.mkv', 'Bakemonogatari'),
    null
  );
});

test('extractQualityBadge and extractDriveCopyNumber extract clean release metadata', () => {
  assert.equal(
    extractQualityBadge('01 (1920x1080 Blu-Ray ) (1).mkv'),
    '1080p Blu-Ray'
  );
  assert.equal(
    extractQualityBadge('[SubsPlease] Frieren - 12 (1080p WEB-DL).mkv'),
    '1080p WEB'
  );
  assert.equal(extractDriveCopyNumber('01 (1920x1080 Blu-Ray ) (1).mkv'), 1);
  assert.equal(extractDriveCopyNumber('01 (1920x1080 Blu-Ray ).mkv'), null);
});

test('organizeDriveEpisodes deduplicates Drive copies, separates extras/specials, and enriches MAL titles', () => {
  const officialMap = new Map<number, OfficialAnimeEpisodeMeta>([
    [1, { number: 1, title: 'Hitagi Crab, Part 1', filler: false, recap: false }],
    [2, { number: 2, title: 'Hitagi Crab, Part 2', filler: false, recap: false }],
    [3, { number: 3, title: 'Mayoi Snail, Part 1', filler: false, recap: false }],
  ]);

  const rawItems: GoogleDriveItem[] = [
    makeDriveItem('dup-1', '01 (1920x1080 Blu-Ray ) (1).mkv', 1_100_000_000),
    makeDriveItem('main-2', '02 (1920x1080 Blu-Ray ).mkv', 1_250_000_000),
    makeDriveItem('extra-op', 'Bakemonogatari NCOP 01 (1920x1080 Blu-Ray).mkv', 120_000_000),
    makeDriveItem('main-1', '01 (1920x1080 Blu-Ray ).mkv', 1_240_000_000),
    makeDriveItem('dup-2', '02 (1920x1080 Blu-Ray ) (1).mkv', 1_250_000_000),
    makeDriveItem('spec-1', 'Bakemonogatari Recap Special 5.5.mkv', 400_000_000),
    makeDriveItem('main-3', '03 (1920x1080 Blu-Ray ) (1).mkv', 1_200_000_000),
  ];

  const organized = organizeDriveEpisodes(rawItems, 'Bakemonogatari', officialMap, 'pt-BR');

  assert.equal(organized.episodes.length, 3);
  assert.deepEqual(
    organized.episodes.map((e) => e.episodeNumber),
    [1, 2, 3]
  );
  // Primary non-copy wins over "(1)" copy when both exist
  assert.equal(organized.episodes[0].item.id, 'main-1');
  assert.equal(organized.episodes[0].displayTitle, 'Hitagi Crab, Part 1');
  assert.equal(organized.episodes[0].qualityBadge, '1080p Blu-Ray');
  // When only "(1)" exists (ep 3), it stays in main episodes
  assert.equal(organized.episodes[2].item.id, 'main-3');
  assert.equal(organized.episodes[2].displayTitle, 'Mayoi Snail, Part 1');

  assert.equal(organized.duplicates.length, 2);
  assert.equal(organized.duplicates[0].isDuplicateCopy, true);
  assert.equal(organized.specials.length, 1);
  assert.equal(organized.extras.length, 1);
  assert.equal(organized.primaryPlaylist.length, 4); // 3 episodes + 1 special
});

test('classifyDriveEpisode falls back to localized Episode N title when MAL metadata is absent', () => {
  const entry = classifyDriveEpisode(
    makeDriveItem('x1', '04 (1920x1080 Blu-Ray ) (1).mkv'),
    'Bakemonogatari',
    undefined,
    'pt-BR'
  );
  assert.equal(entry.episodeNumber, 4);
  assert.equal(entry.displayTitle, 'Episódio 4');
  assert.equal(entry.subtitleLine, '1080p Blu-Ray');
});

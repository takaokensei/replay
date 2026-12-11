import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDrivePreviewUrl,
  buildDriveWebViewUrl,
  formatDriveFileSize,
  isDriveVideoItem,
  parseEpisodeNumberFromFilename,
  sortDriveEpisodes,
  type GoogleDriveItem,
} from './google-drive';

test('isDriveVideoItem recognizes MKV/TS/MP4 episodes even when Drive reports application/octet-stream', () => {
  assert.equal(
    isDriveVideoItem({
      name: '[SubsPlease] Black Clover - 02 (1080p).mkv',
      mimeType: 'application/octet-stream',
    }),
    true
  );
  assert.equal(
    isDriveVideoItem({
      name: 'Episode 09.mkv',
      mimeType: 'application/x-matroska',
    }),
    true
  );
  assert.equal(
    isDriveVideoItem({
      name: 'Episode 01.mp4',
      mimeType: 'video/mp4',
    }),
    true
  );
  assert.equal(
    isDriveVideoItem({
      name: 'Episode 01.pt-BR.ass',
      mimeType: 'application/octet-stream',
    }),
    false
  );
  assert.equal(
    isDriveVideoItem({
      name: 'Season 2',
      mimeType: 'application/vnd.google-apps.folder',
    }),
    false
  );
});

test('parseEpisodeNumberFromFilename extracts episode numbers from common anime naming conventions', () => {
  assert.equal(
    parseEpisodeNumberFromFilename('[SubsPlease] Vinland Saga - 19 (1080p) [ABC123].mkv'),
    19
  );
  assert.equal(
    parseEpisodeNumberFromFilename('Sousou.no.Frieren.S01E07.1080p.WEB-DL.mp4'),
    7
  );
  assert.equal(parseEpisodeNumberFromFilename('EP 04 - The Journey.mkv'), 4);
  assert.equal(parseEpisodeNumberFromFilename('Episódio 12.mp4'), 12);
  assert.equal(parseEpisodeNumberFromFilename('03 - Prologue.mp4'), 3);
  assert.equal(parseEpisodeNumberFromFilename('Bonus Interview.mp4'), null);
});

test('sortDriveEpisodes orders folders first then video episodes numerically', () => {
  const items: GoogleDriveItem[] = [
    {
      id: 'ep10',
      name: 'Anime - 10.mkv',
      mimeType: 'video/x-matroska',
      isFolder: false,
      sizeBytes: 420_000_000,
      modifiedTime: null,
      thumbnailUrl: null,
      webViewLink: null,
      episodeNumber: 10,
    },
    {
      id: 'ep2',
      name: 'Anime - 02.mkv',
      mimeType: 'video/x-matroska',
      isFolder: false,
      sizeBytes: 410_000_000,
      modifiedTime: null,
      thumbnailUrl: null,
      webViewLink: null,
      episodeNumber: 2,
    },
    {
      id: 'folder1',
      name: 'Season 2',
      mimeType: 'application/vnd.google-apps.folder',
      isFolder: true,
      sizeBytes: null,
      modifiedTime: null,
      thumbnailUrl: null,
      webViewLink: null,
      episodeNumber: null,
    },
  ];

  const sorted = sortDriveEpisodes(items);
  assert.deepEqual(
    sorted.map((i) => i.id),
    ['folder1', 'ep2', 'ep10']
  );
});

test('Drive URL builders and size formatting handle edge cases safely', () => {
  assert.equal(
    buildDrivePreviewUrl('abc_123'),
    'https://drive.google.com/file/d/abc_123/preview'
  );
  assert.equal(
    buildDriveWebViewUrl('fld_9', true),
    'https://drive.google.com/drive/folders/fld_9'
  );
  assert.equal(formatDriveFileSize(1_500_000_000), '1.40 GB');
  assert.equal(formatDriveFileSize(350 * 1024 * 1024), '350 MB');
  assert.equal(formatDriveFileSize(null), null);
});

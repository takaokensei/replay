import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialSeedGames } from './games-logic.ts';
import {
  buildReplayExportPayload,
  parseImportFileContent,
  partitionImportCandidates,
  serializeGamesToCsv,
} from './import-export.ts';

test('REPLAY JSON export roundtrips cleanly through import parser', () => {
  const seed = createInitialSeedGames();
  const payload = buildReplayExportPayload(seed);
  const json = JSON.stringify(payload);

  const parsed = parseImportFileContent(json, 'replay-biblioteca.json');
  assert.equal(parsed.format, 'replay-json');
  assert.equal(parsed.games.length, seed.length);
  assert.equal(parsed.games[0].title, 'Elden Ring');
  assert.ok((parsed.games[0].sessions?.length ?? 0) >= 1);
  assert.ok((parsed.games[0].goals?.length ?? 0) >= 1);
  assert.ok((parsed.games[0].achievements?.length ?? 0) >= 1);
  assert.equal(parsed.games[0].achievements?.[0].source, 'psn');
});

test('Playnite JSON converts seconds to hours, CompletionStatus, UserScore, and external achievements', () => {
  const playniteExport = JSON.stringify([
    {
      Name: 'Red Dead Redemption 2',
      Developers: [{ Name: 'Rockstar Games' }],
      Playtime: 216000, // 60 hours in seconds
      CompletionStatus: { Name: 'Completed' },
      Source: { Name: 'Steam' },
      GameId: '1174180',
      Genres: [{ Name: 'Action-Adventure' }],
      ReleaseYear: 2019,
      UserScore: 95,
      Achievements: [
        {
          title: 'Legend of the West',
          description: 'Unlock all other achievements.',
          tier: 'gold',
        },
      ],
    },
  ]);

  const parsed = parseImportFileContent(playniteExport, 'playnite.json');
  assert.equal(parsed.format, 'playnite-json');
  assert.equal(parsed.games.length, 1);
  const game = parsed.games[0];
  assert.equal(game.title, 'Red Dead Redemption 2');
  assert.equal(game.developer, 'Rockstar Games');
  assert.equal(game.hoursPlayed, 60);
  assert.equal(game.status, 'completed');
  assert.equal(game.rating, 5);
  assert.ok(game.coverUrl?.includes('/1174180/library_600x900_2x.jpg'));
  assert.equal(game.achievements?.length, 1);
  assert.equal(game.achievements?.[0].source, 'steam');
  assert.equal(game.achievements?.[0].title, 'Legend of the West');
});

test('CSV export and import preserve quotes, commas, and partition duplicates accurately', () => {
  const seed = createInitialSeedGames();
  const csv = serializeGamesToCsv(seed.slice(0, 2));
  const parsed = parseImportFileContent(csv, 'biblioteca.csv');

  assert.equal(parsed.format, 'csv');
  assert.equal(parsed.games.length, 2);
  assert.equal(parsed.games[0].title, 'Elden Ring');

  const partition = partitionImportCandidates(
    [
      ...parsed.games,
      {
        title: 'Metaphor: ReFantazio',
        developer: 'Atlus',
        platform: 'PC',
        genre: 'RPG',
        releaseYear: 2024,
        status: 'wishlist',
        rating: null,
        hoursPlayed: 0,
        isFavorite: false,
        coverUrl: null,
        summary: '',
        notes: '',
      },
    ],
    seed
  );

  assert.equal(partition.duplicates.length, 2);
  assert.equal(partition.fresh.length, 1);
  assert.equal(partition.fresh[0].title, 'Metaphor: ReFantazio');
});

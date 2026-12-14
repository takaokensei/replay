import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialSeedGames } from './games-logic.ts';
import {
  buildReplayExportPayload,
  parseImportFileContent,
  parseRawImportText,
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

test('IMDb CSV export automatically imports anime rows as anime instead of PC games', () => {
  const imdbCsv = [
    'Position,Const,Created,Modified,Description,Title,Original Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres,Num Votes,Release Date,Directors,Your Rating',
    '1,tt1355642,2024-01-01,2024-01-01,,Fullmetal Alchemist: Brotherhood,Hagane no renkinjutsushi,https://www.imdb.com/title/tt1355642/,TV Series,9.1,24,2009,"Animation, Action, Adventure, Fantasy",200000,2009-04-05,,10',
    '2,tt0112159,2024-01-01,2024-01-01,,Neon Genesis Evangelion,Shinseiki Evangelion,https://www.imdb.com/title/tt0112159/,TV Series,8.5,24,1995,"Animation, Action, Drama, Sci-Fi",90000,1995-10-04,,',
    '3,tt21265038,2024-01-01,2024-01-01,,NieR: Automata Ver 1.1a,NieR: Automata Ver1.1a,https://www.imdb.com/title/tt21265038/,TV Series,7.4,24,2023,"Animation, Action, Sci-Fi",4000,2023-01-08,,',
  ].join('\n');

  const parsed = parseImportFileContent(imdbCsv, 'imdb-animes.csv');
  assert.equal(parsed.format, 'imdb-csv');
  assert.equal(parsed.formatLabel, 'IMDb (CSV)');
  assert.equal(parsed.games.length, 3);

  assert.equal(parsed.games[0].mediaType, 'anime');
  assert.equal(parsed.games[0].platform, 'IMDb');
  assert.equal(parsed.games[0].genre, 'Ação');
  assert.equal(parsed.games[0].rating, 5);
  assert.equal(parsed.games[0].status, 'completed');
  assert.equal(parsed.games[0].externalId, 'imdb:tt1355642');

  assert.equal(parsed.games[1].mediaType, 'anime');
  assert.equal(parsed.games[1].platform, 'IMDb');
  assert.equal(parsed.games[1].status, 'wishlist');
  assert.equal(parsed.games[2].title, 'NieR: Automata Ver 1.1a');
  assert.equal(parsed.games[2].mediaType, 'anime');
});

test('generic anime CSV honors defaultMediaType=anime and imports >300 rows without truncation', () => {
  const header = 'Title,Genre,Year,Status';
  const rows = Array.from({ length: 360 }, (_, idx) =>
    `"Anime Title #${idx + 1}",Fantasy,2024,Watching`
  );
  const parsed = parseRawImportText([header, ...rows].join('\n'), 'csv', {
    defaultMediaType: 'anime',
  });

  assert.equal(parsed.games.length, 360);
  assert.equal(parsed.games[0].mediaType, 'anime');
  assert.equal(parsed.games[0].platform, 'Crunchyroll');
  assert.equal(parsed.games[0].genre, 'Fantasia');
  assert.equal(parsed.games[0].status, 'playing');
});

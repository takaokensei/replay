import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialSeedGames } from './games-logic.ts';
import {
  buildReplayExportPayload,
  MAX_IMPORT_TEXT_CHARS,
  parseCsvText,
  parseImportFileContent,
  parseRawImportText,
  partitionImportCandidates,
  sanitizeCsvFormulaCell,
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

test('Playnite Portuguese TAB-delimited export parses developers, playtime seconds, statuses, stripped HTML, and Steam covers', () => {
  const header = [
    'Nome',
    'Nome de classificação',
    'Classificação indicativa',
    'Categorias',
    'Descrição',
    'Desenvolvedores',
    'Distribuidoras',
    'Favorito',
    'Oculto',
    'Características',
    'Id do jogo',
    'Gêneros',
    'Local de instalação',
    'Tamanho da Instalação',
    'Instalado',
    'Data de lançamento',
    'Adicionado',
    'Última sessão',
    'Data de modificação',
    'Atividade Recente',
    'Roms',
    'Estado de conclusão',
    'Links',
    'Manual',
    'Notas',
    'Plataformas',
    'Vezes jogado',
    'Tempo de jogo',
    'PluginId',
    'Fontes',
    'Regiões',
    'Série',
    'Marcadores',
    'Avaliação da comunidade',
    'Avaliação da crítica',
    'Avaliação do usuário',
    'Versão',
    'Id',
    '',
    '',
  ].join('\t');

  const row1 = [
    'Bleach: Rebirth of Souls',
    '',
    '',
    '',
    'Awaken the blade within you and reverse your fate in BLEACH Rebirth of Souls!',
    'Tamsoft',
    'Bandai Namco Entertainment',
    'False',
    'False',
    'Multiplayer, Single Player',
    '617db6b1-9eab-4708-b670-eaf6d5d4c4d4',
    'Fighting',
    'L:\\gaymes\\BLEACH - Rebirth of Souls',
    '77905281024',
    'False',
    '21/03/2025',
    '22/03/2025 12:30:36',
    '15/12/2025 03:54:22',
    '15/12/2025 04:01:03',
    '15/12/2025 03:54:22',
    '',
    'Played',
    'Steam:https://store.steampowered.com/app/1689620/BLEACH_Rebirth_of_Souls/',
    '',
    '',
    '',
    '114',
    '97446',
    '00000000-0000-0000-0000-000000000000',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '600430a3-ccbc-477d-88ec-862aa4540cc9',
    '',
    '',
  ].join('\t');

  const row2 = [
    'Brawlhalla',
    '',
    'PEGI 7',
    '',
    '<img class="bb_img" src="https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/291550/extras/1.gif?t=1731092134" /><br><img class="bb_img" src="https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/291550/extras/2.gif?t=1731092134" />',
    'Blue Mammoth Games',
    'Blue Mammoth Games',
    'False',
    'False',
    'Co-Operative, Multiplayer, Single Player',
    '291550',
    'Arcade, Fighting, Indie, Platform',
    'L:\\SteamLibrary\\steamapps\\common\\Brawlhalla',
    '1610334208',
    'True',
    '30/04/2014',
    '29/11/2024 23:40:32',
    '09/12/2026 15:39:23',
    '29/11/2024 23:40:39',
    '09/12/2026 15:39:23',
    '',
    'Played',
    'Twitter:https://twitter.com/brawlhalla, Steam:https://store.steampowered.com/app/291550, Wikipedia:https://en.wikipedia.org/wiki/Brawlhalla',
    '',
    '',
    'PC (Windows)',
    '4',
    '4980',
    'cb91dfc9-b977-43bf-8e70-55f46e410fab',
    'Steam',
    '',
    '',
    '',
    '66',
    '75',
    '',
    '',
    'a6bec68f-379f-4a75-bfea-28915f5b39c9',
    '',
    '',
  ].join('\t');

  const row3 = [
    'Crimson Snow',
    '',
    '',
    '',
    'Story driven horror game with Christmas theme. It has a dialogue system and multiple endings.',
    'Steppe Hare Studio',
    'Steppe Hare Studio',
    'False',
    'False',
    'Single Player',
    '207d6e38-6e20-4aea-90ea-0b6022cb8710',
    'Adventure, Indie',
    'L:\\gaymes\\Crimson Snow',
    '10526474240',
    'False',
    '07/12/2022',
    '24/01/2025 18:51:19',
    '',
    '15/12/2025 03:26:52',
    '24/01/2025 18:51:19',
    '',
    'Not Played',
    'Steam:https://store.steampowered.com/app/2067790/Crimson_Snow, Twitter:https://twitter.com/steppehare',
    '',
    '',
    '',
    '0',
    '5400',
    '00000000-0000-0000-0000-000000000000',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '940f4095-13f8-44d9-bf32-7192485f7ca2',
  ].join('\t');

  const tsv = [header, row1, row2, row3].join('\n');
  const parsed = parseImportFileContent(tsv, 'playnite-export.csv');

  assert.equal(parsed.format, 'playnite-csv');
  assert.equal(parsed.formatLabel, 'Playnite (CSV/TSV)');
  assert.equal(parsed.games.length, 3);

  const [bleach, brawlhalla, crimson] = parsed.games;

  assert.equal(bleach.title, 'Bleach: Rebirth of Souls');
  assert.equal(bleach.developer, 'Tamsoft');
  assert.equal(bleach.genre, 'Ação');
  assert.equal(bleach.releaseYear, 2025);
  assert.equal(bleach.status, 'playing');
  assert.equal(bleach.hoursPlayed, 27);
  assert.equal(bleach.externalId, 'steam:1689620');
  assert.ok(bleach.coverUrl?.includes('/1689620/library_600x900_2x.jpg'));

  assert.equal(brawlhalla.title, 'Brawlhalla');
  assert.equal(brawlhalla.developer, 'Blue Mammoth Games');
  assert.equal(brawlhalla.platform, 'PC');
  assert.equal(brawlhalla.releaseYear, 2014);
  assert.equal(brawlhalla.status, 'playing');
  assert.equal(brawlhalla.hoursPlayed, 1);
  assert.equal(brawlhalla.summary, '');
  assert.equal(brawlhalla.rating, null);
  assert.equal(brawlhalla.externalId, 'steam:291550');
  assert.ok(brawlhalla.coverUrl?.includes('/291550/library_600x900_2x.jpg'));

  assert.equal(crimson.title, 'Crimson Snow');
  assert.equal(crimson.developer, 'Steppe Hare Studio');
  assert.equal(crimson.genre, 'Aventura');
  assert.equal(crimson.releaseYear, 2022);
  assert.equal(crimson.status, 'wishlist');
  assert.equal(crimson.hoursPlayed, 2);
  assert.equal(crimson.externalId, 'steam:2067790');
  assert.ok(crimson.coverUrl?.includes('/2067790/library_600x900_2x.jpg'));
});

test('CSV export neutralizes spreadsheet formula triggers and import parser enforces max text size', () => {
  assert.equal(sanitizeCsvFormulaCell('=HYPERLINK("https://evil.example")'), '\'=HYPERLINK("https://evil.example")');
  assert.equal(sanitizeCsvFormulaCell('+1+1'), '\'+1+1');
  assert.equal(sanitizeCsvFormulaCell('-2+3'), '\'-2+3');
  assert.equal(sanitizeCsvFormulaCell('@SUM(A1:A2)'), '\'@SUM(A1:A2)');
  assert.equal(sanitizeCsvFormulaCell('   =CMD()'), '\'   =CMD()');
  assert.equal(sanitizeCsvFormulaCell('Elden Ring'), 'Elden Ring');

  const seed = createInitialSeedGames()[0];
  const csv = serializeGamesToCsv([
    {
      ...seed,
      title: '=HYPERLINK("https://evil.example","Click")',
      notes: '+cmd|\' /C calc\'!A0',
    },
  ]);
  assert.ok(csv.includes('"\'=HYPERLINK(""https://evil.example"",""Click"")"'));
  assert.ok(csv.includes('\'+cmd|\' /C calc\'!A0'));

  assert.throws(
    () => parseImportFileContent('a'.repeat(MAX_IMPORT_TEXT_CHARS + 1), 'huge.json'),
    /muito grande/i
  );
});

test('CSV parser ignores prototype-polluting headers, uses null-prototype records, and bounds oversized row counts', () => {
  const craftedCsv = [
    'Title,__proto__,constructor,prototype,Genre',
    'Hollow Knight,polluted,bad,bad,Metroidvania',
  ].join('\n');

  const records = parseCsvText(craftedCsv);
  assert.equal(records.length, 1);
  assert.equal(Object.getPrototypeOf(records[0]), null);
  assert.equal(records[0].Title, 'Hollow Knight');
  assert.equal(records[0].Genre, 'Metroidvania');
  assert.equal(Object.prototype.hasOwnProperty.call(records[0], '__proto__'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(records[0], 'constructor'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(records[0], 'prototype'), false);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);

  const manyRowsCsv = [
    'Title,Genre',
    ...Array.from({ length: 5000 }, (_, i) => `Game #${i + 1},Action`),
  ].join('\n');
  const boundedRecords = parseCsvText(manyRowsCsv);
  assert.ok(boundedRecords.length <= 1050, `expected bounded CSV parse, got ${boundedRecords.length}`);
  assert.equal(boundedRecords[0].Title, 'Game #1');
});

test('JSON import rejects primitive arrays cleanly instead of throwing a TypeError', () => {
  assert.throws(
    () => parseImportFileContent('[1, 2, 3]', 'primitive.json'),
    (err: unknown) =>
      err instanceof Error &&
      !(err instanceof TypeError) &&
      /nenhum título válido/i.test(err.message)
  );

  assert.throws(
    () => parseImportFileContent('["only-strings"]', 'strings.json'),
    (err: unknown) =>
      err instanceof Error &&
      !(err instanceof TypeError) &&
      /nenhum título válido/i.test(err.message)
  );
});




test('import errors respect the active language', () => {
  for (const [locale, match] of [['en', /Invalid JSON/], ['pt-BR', /JSON inválido/], ['ja', /形式/]] as const) {
    assert.throws(() => parseImportFileContent('{', 'sample.json', { locale }), match);
    assert.throws(() => parseImportFileContent('', 'empty.csv', { locale }), /empty|vazio|空/);
    assert.equal(parseImportFileContent('Title,Platform\nTest,PC', 'test.csv', { locale }).games.length, 1);
  }
});

test('CSV errors identify the opening line even after blank and multiline rows', () => {
  const csv = '\r\n  "Title";Notes\r\nOne;"first\r\nsecond"\r\nTwo;"oops\r\nThree;ok';
  for (const [locale, message] of [
    ['en', /Line 5.*quote/],
    ['pt-BR', /Linha 5.*aspas/],
    ['ja', /5 行目.*引用符/],
  ] as const) {
    assert.throws(() => parseImportFileContent(csv, 'list.csv', { locale }), message);
    assert.throws(() => parseRawImportText(csv, 'auto', { locale }), message);
  }
});

test('a later quoted title cannot silently close a malformed CSV field', () => {
  assert.throws(
    () => parseRawImportText('Title,Notes\nOne,"oops\n"Two",ok', 'csv', { locale: 'en' }),
    /Line 2.*quote/
  );
});

test('correcting a quoted TSV field restores both titles and preserves escapes', () => {
  const text = 'Title\tNotes\rOne\t"first\rsecond ""part"""\r"Two"\tok';
  const parsed = parseRawImportText(text, 'csv');
  assert.deepEqual(parsed.games.map(game => game.title), ['One', 'Two']);
  assert.equal(parsed.games[0].notes, 'first second "part"');
});

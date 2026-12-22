import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  mapImdbGenresToReplayGenre,
  mapImdbTitleNodeToLibraryInput,
  optimizeImdbPosterUrl,
  parseImdbTarget,
} from './imdbImport.ts';

describe('IMDb import target parser & mapper', () => {
  it('parses localized IMDb list URLs, user URLs, and raw IDs safely', () => {
    assert.deepEqual(
      parseImdbTarget('https://www.imdb.com/pt/list/ls599752691/'),
      { kind: 'list', id: 'ls599752691' }
    );
    assert.deepEqual(
      parseImdbTarget('https://m.imdb.com/list/ls599752691/?sort=list_order,asc'),
      { kind: 'list', id: 'ls599752691' }
    );
    assert.deepEqual(parseImdbTarget('ls599752691'), {
      kind: 'list',
      id: 'ls599752691',
    });
    assert.deepEqual(
      parseImdbTarget('https://www.imdb.com/user/ur203927702/watchlist'),
      { kind: 'user-watchlist', id: 'ur203927702' }
    );
    assert.deepEqual(parseImdbTarget('ur203927702'), {
      kind: 'user-watchlist',
      id: 'ur203927702',
    });
  });

  it('rejects non-IMDb hosts and malformed SSRF inputs', () => {
    assert.equal(parseImdbTarget('http://127.0.0.1:3000/list/ls599752691'), null);
    assert.equal(
      parseImdbTarget('https://evil.example.com/imdb.com/list/ls599752691'),
      null
    );
    assert.equal(parseImdbTarget('file:///etc/passwd'), null);
    assert.equal(parseImdbTarget('not-an-imdb-id'), null);
  });

  it('optimizes IMDb poster URLs and maps anime titles accurately', () => {
    assert.equal(
      optimizeImdbPosterUrl('https://m.media-amazon.com/images/M/ABC._V1_.jpg'),
      'https://m.media-amazon.com/images/M/ABC._V1_QL75_UX480_.jpg'
    );
    assert.equal(optimizeImdbPosterUrl('http://m.media-amazon.com/images/M/ABC.jpg'), null);
    assert.equal(optimizeImdbPosterUrl('https://user:pass@m.media-amazon.com/a.jpg'), null);
    assert.equal(optimizeImdbPosterUrl('javascript:alert(1)'), null);
    assert.equal(
      mapImdbGenresToReplayGenre(['Animation', 'Sci-Fi', 'Drama'], 'anime'),
      'Ficção Científica'
    );

    const mapped = mapImdbTitleNodeToLibraryInput(
      {
        id: 'tt1355642',
        titleText: { text: 'Fullmetal Alchemist: Brotherhood' },
        originalTitleText: { text: 'Hagane no renkinjutsushi' },
        releaseYear: { year: 2009 },
        titleType: { id: 'tvSeries', text: 'TV Series' },
        ratingsSummary: { aggregateRating: 9.1 },
        primaryImage: {
          url: 'https://m.media-amazon.com/images/M/MV5B._V1_.jpg',
        },
        titleGenres: {
          genres: [
            { genre: { text: 'Animation' } },
            { genre: { text: 'Fantasy' } },
          ],
        },
        episodes: { episodes: { total: 64 } },
      },
      {
        targetMedia: 'auto',
        defaultStatus: 'completed',
        listName: 'Animes',
      }
    );

    assert.ok(mapped);
    assert.equal(mapped.mediaType, 'anime');
    assert.equal(mapped.platform, 'IMDb');
    assert.equal(mapped.genre, 'Fantasia');
    assert.equal(mapped.status, 'completed');
    assert.equal(mapped.episodesWatched, 64);
    assert.equal(mapped.totalEpisodes, 64);
    assert.equal(mapped.externalId, 'imdb:tt1355642');
    assert.ok(mapped.coverUrl?.includes('UX480'));
  });
});

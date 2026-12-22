import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildMalPatchFromGameMutation,
  extractMalId,
  formatAnimeCardWatchDate,
} from './mal-two-way-sync.ts';

describe('src/lib/mal-two-way-sync', () => {
  it('extracts valid MAL IDs and ignores non-MAL external IDs', () => {
    assert.equal(extractMalId('mal:11757'), 11757);
    assert.equal(extractMalId('MAL:52991'), 52991);
    assert.equal(extractMalId('steam:1245620'), null);
    assert.equal(extractMalId('mal:0'), null);
    assert.equal(extractMalId(null), null);
  });

  it('builds minimal MAL write-back payloads for episode progress, completion, and rating', () => {
    const baseAnime = {
      mediaType: 'anime' as const,
      externalId: 'mal:52991',
      status: 'playing' as const,
      episodesWatched: 0,
      rating: null,
    };

    const epPatch = buildMalPatchFromGameMutation(
      baseAnime,
      { episodesWatched: 1 },
      '2026-12-14'
    );
    assert.ok(epPatch);
    assert.equal(epPatch.malId, 52991);
    assert.equal(epPatch.payload.episodesWatched, 1);
    assert.equal(epPatch.payload.startDate, '2026-12-14');

    const completePatch = buildMalPatchFromGameMutation(
      { ...baseAnime, episodesWatched: 27 },
      { status: 'completed', episodesWatched: 28, rating: 5 },
      '2026-12-14'
    );
    assert.ok(completePatch);
    assert.equal(completePatch.payload.status, 'completed');
    assert.equal(completePatch.payload.finishDate, '2026-12-14');
    assert.equal(completePatch.payload.rating, 5);

    // Non-MAL edits (e.g. notes/favorite only) return null so no redundant network request fires
    const notesOnly = buildMalPatchFromGameMutation(baseAnime, {
      notes: 'Amazing soundtrack',
    });
    assert.equal(notesOnly, null);

    // Video games never trigger MAL sync
    const gameEdit = buildMalPatchFromGameMutation(
      { ...baseAnime, mediaType: 'game' },
      { status: 'completed' }
    );
    assert.equal(gameEdit, null);
  });

  it('formats watch and completion dates cleanly across locales', () => {
    const completedPt = formatAnimeCardWatchDate(
      { isoDate: '2025-11-14', kind: 'completed' },
      'pt-BR',
      2026
    );
    assert.ok(completedPt?.startsWith('Concluído em '));
    assert.ok(completedPt?.includes('2025'));

    const watchedSameYear = formatAnimeCardWatchDate(
      { isoDate: '2026-12-14', kind: 'watched' },
      'pt-BR',
      2026
    );
    assert.ok(watchedSameYear?.startsWith('Visto em '));
    assert.equal(watchedSameYear?.includes('2026'), false);

    const completedEn = formatAnimeCardWatchDate(
      { isoDate: '2026-04-02', kind: 'completed' },
      'en',
      2026
    );
    assert.ok(completedEn?.startsWith('Finished '));
  });
});

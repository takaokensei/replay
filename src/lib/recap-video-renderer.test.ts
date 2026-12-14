import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { GameItem } from '@/src/lib/games-logic';
import { buildRecapStoryTimeline } from '@/src/lib/recap-story';
import {
  buildMilestoneSpecChips,
  computeSceneCrossfadeWeights,
  SCENE_CROSSFADE_MS,
  selectSupportedVideoMimeType,
} from '@/src/lib/recap-video-renderer';

function makeAnime(id: number, overrides: Partial<GameItem> = {}): GameItem {
  return {
    id,
    title: `Anime ${id}`,
    platform: 'MyAnimeList',
    genre: 'Fantasia',
    status: 'completed',
    rating: 5,
    hoursPlayed: 0,
    releaseYear: 2024,
    developer: 'Madhouse',
    summary: '',
    notes: '',
    sessions: [],
    goals: [],
    achievements: [],
    coverUrl: null,
    accentTone: 'slate',
    isFavorite: true,
    mediaType: 'anime',
    episodesWatched: 24,
    totalEpisodes: 24,
    createdAt: '2026-01-10',
    updatedAt: '2026-12-01',
    completedAt: '2026-01-12',
    ...overrides,
  };
}

describe('recap-video-renderer helpers', () => {
  it('computes phase-staggered cross-dissolve weights so outgoing and incoming text never overlap', () => {
    const items = [
      makeAnime(1, { title: 'Frieren', completedAt: '2026-01-18' }),
      makeAnime(2, { title: 'Dandadan', completedAt: '2026-05-12' }),
    ];
    const timeline = buildRecapStoryTimeline(items, { period: 2026, maxHighlights: 5 });
    const secondScene = timeline.scenes[1];

    // Sweep every 20ms across the entire crossfade: outgoing & incoming foreground must NEVER both be > 0
    for (let dt = 0; dt <= SCENE_CROSSFADE_MS; dt += 20) {
      const frame = computeSceneCrossfadeWeights(timeline, secondScene.startMs + dt, false);
      const outFg = frame.outgoing?.foregroundAlpha ?? 0;
      const inFg = frame.current.foregroundAlpha;
      assert.ok(
        !(outFg > 0 && inFg > 0),
        `Foreground text ghosting detected at dt=${dt}ms (outFg=${outFg}, inFg=${inFg})`
      );
    }

    const midFade = computeSceneCrossfadeWeights(
      timeline,
      secondScene.startMs + Math.round(SCENE_CROSSFADE_MS / 2),
      false
    );
    assert.ok(midFade.outgoing, 'Should provide outgoing scene during cross-dissolve');
    assert.equal(midFade.outgoing?.scene.index, 0);
    assert.equal(midFade.current.scene.index, 1);
    assert.ok(
      Math.abs(midFade.current.backdropAlpha + (midFade.outgoing?.backdropAlpha ?? 0) - 1) < 0.01,
      'Backdrop cross-dissolve alphas should sum to 1'
    );

    const steady = computeSceneCrossfadeWeights(
      timeline,
      secondScene.startMs + SCENE_CROSSFADE_MS + 100,
      false
    );
    assert.equal(steady.outgoing, null);
    assert.equal(steady.current.alpha, 1);
    assert.equal(steady.current.foregroundAlpha, 1);

    const reduced = computeSceneCrossfadeWeights(
      timeline,
      secondScene.startMs + 50,
      true
    );
    assert.equal(reduced.outgoing, null);
    assert.equal(reduced.current.alpha, 1);
  });

  it('resolveSceneThemeTrack prefers a playable OP/ED preview over a silent metadata-only track', async () => {
    const { resolveSceneThemeTrack } = await import('@/src/lib/recap-video-renderer');
    const items = [makeAnime(1, { title: 'Kill Ao', completedAt: '2026-08-10' })];
    const timeline = buildRecapStoryTimeline(items, { period: 2026, maxHighlights: 5 });
    const milestone = timeline.scenes[1];

    const resolved = resolveSceneThemeTrack(
      milestone,
      {
        1: {
          itemId: 1,
          malId: 99999,
          bannerUrl: null,
          coverUrl: null,
          stills: [],
          opening: {
            type: 'OP',
            title: 'Silent OP',
            artist: 'Unknown',
            rawText: '#1: "Silent OP"',
            previewUrl: null,
            artworkUrl: null,
            appleMusicUrl: null,
          },
          ending: {
            type: 'ED',
            title: 'ATTITUDE',
            artist: 'aespa',
            rawText: '#1: "ATTITUDE" by aespa',
            previewUrl: 'https://cdnt-preview.dzcdn.net/api/1/demo.mp3',
            artworkUrl: null,
            appleMusicUrl: null,
          },
        },
      },
      'op'
    );

    assert.ok(resolved);
    assert.equal(resolved.type, 'ED');
    assert.equal(resolved.previewUrl, 'https://cdnt-preview.dzcdn.net/api/1/demo.mp3');
  });

  it('builds restrained spec chips for anime milestones including binge velocity', () => {
    const items = [
      makeAnime(1, {
        title: 'Frieren',
        episodesWatched: 28,
        genre: 'Fantasia',
        releaseYear: 2023,
        createdAt: '2026-02-01',
        completedAt: '2026-02-04',
      }),
    ];
    const timeline = buildRecapStoryTimeline(items, { period: 2026, locale: 'pt-BR' });
    const chips = buildMilestoneSpecChips(timeline.highlights[0], 'pt-BR');
    assert.ok(chips.includes('28 eps'));
    assert.ok(chips.some((c) => c.includes('eps/dia')));
    assert.ok(chips.includes('Fantasia'));
    assert.ok(chips.includes('2023'));
    assert.ok(chips.length <= 4);
  });

  it('builds non-redundant editorial subline for milestone chapters', async () => {
    const { buildMilestoneEditorialSubline } = await import(
      '@/src/lib/recap-video-renderer'
    );
    const items = [
      makeAnime(1, {
        title: 'Sousou no Frieren',
        developer: 'Madhouse',
        episodesWatched: 28,
        rating: 5,
        createdAt: '2026-01-01',
        completedAt: '2026-01-18',
      }),
    ];
    const timeline = buildRecapStoryTimeline(items, { period: 2026, locale: 'pt-BR' });
    const subline = buildMilestoneEditorialSubline(
      timeline.highlights[0],
      'pt-BR',
      timeline.scenes[1].subline
    );
    assert.ok(subline.includes('Madhouse'));
    assert.ok(!subline.includes('5★'), 'Should not repeat star rating shown in rating row');
    assert.ok(!subline.includes('28 eps'), 'Should not repeat episode count shown in spec chips');
  });

  it('prefers MP4 over WebM when supported by MediaRecorder fallback', () => {
    const mp4 = selectSupportedVideoMimeType((m) => m.startsWith('video/mp4'));
    assert.equal(mp4.extension, 'mp4');
    const webm = selectSupportedVideoMimeType((m) => m.includes('vp9'));
    assert.equal(webm.extension, 'webm');
  });
});

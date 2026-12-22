import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { GameItem } from '@/src/lib/games-logic';
import { buildRecapStoryTimeline } from '@/src/lib/recap-story';
import {
  buildMilestoneSpecChips,
  computeAmbientFloat,
  computeSceneCrossfadeWeights,
  computeSceneTransitionScale,
  easeOutBackSoft,
  interpolateAnimatedCount,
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

  it('computeSettledSnapshotTimeMs advances early crossfade timestamps to a settled chapter frame', async () => {
    const { computeSettledSnapshotTimeMs } = await import('@/src/lib/recap-video-renderer');
    const items = [
      makeAnime(1, { title: 'Frieren', completedAt: '2026-01-18' }),
      makeAnime(2, { title: 'Dandadan', completedAt: '2026-05-12' }),
      makeAnime(3, { title: 'Steins;Gate', completedAt: '2026-10-08' }),
    ];
    const timeline = buildRecapStoryTimeline(items, { period: 2026, maxHighlights: 5 });
    const personaScene = timeline.scenes.find((s) => s.kind === 'persona');
    assert.ok(personaScene, 'Expected persona scene in multi-title timeline');

    const earlySnap = computeSettledSnapshotTimeMs(timeline, personaScene.startMs + 50);
    assert.ok(
      earlySnap >= personaScene.startMs + SCENE_CROSSFADE_MS,
      'Early snapshot timestamp should skip past crossfade transition'
    );
    assert.ok(earlySnap < personaScene.endMs, 'Snapshot timestamp should stay inside active scene');

    const alreadySettled = personaScene.startMs + Math.round(personaScene.durationMs * 0.75);
    assert.equal(computeSettledSnapshotTimeMs(timeline, alreadySettled), alreadySettled);
  });

  it('easeOutBackSoft starts at 0, settles at 1, and produces a subtle Apple spring overshoot', () => {
    assert.equal(easeOutBackSoft(0), 0);
    assert.equal(easeOutBackSoft(1), 1);
    const mid = easeOutBackSoft(0.72);
    assert.ok(mid > 1 && mid < 1.08, `Expected gentle spring overshoot at t=0.72, got ${mid}`);
    assert.equal(easeOutBackSoft(-0.2), 0);
    assert.equal(easeOutBackSoft(1.5), 1);
  });

  it('interpolateAnimatedCount smoothly counts up and settles immediately under reducedMotion', () => {
    assert.equal(interpolateAnimatedCount(100, 0, false), 0);
    assert.equal(interpolateAnimatedCount(100, 1, false), 100);
    const early = interpolateAnimatedCount(100, 0.25, false);
    const late = interpolateAnimatedCount(100, 0.75, false);
    assert.ok(early > 0 && early < late && late < 100, `Expected monotonic count-up: ${early} -> ${late}`);
    assert.equal(interpolateAnimatedCount(100, 0.1, true), 100);
    assert.equal(interpolateAnimatedCount(0, 0.5, false), 0);
  });

  it('computeAmbientFloat oscillates gently when enabled and returns zero under reducedMotion', () => {
    const activeA = computeAmbientFloat(1200, 0, 6, false);
    const activeB = computeAmbientFloat(2800, 0, 6, false);
    assert.notEqual(activeA.dy, activeB.dy);
    assert.ok(Math.abs(activeA.dy) <= 6.001);
    assert.ok(Math.abs(activeA.tiltRad) <= 0.015);

    const reduced = computeAmbientFloat(1200, 1.3, 6, true);
    assert.deepEqual(reduced, { dy: 0, tiltRad: 0 });
  });

  it('computeSceneTransitionScale applies subtle camera-cut scaling and disables under reducedMotion', () => {
    assert.ok(computeSceneTransitionScale(0, 'in', false) < 1);
    assert.equal(computeSceneTransitionScale(1, 'in', false), 1);
    assert.equal(computeSceneTransitionScale(0, 'out', false), 1);
    assert.ok(computeSceneTransitionScale(1, 'out', false) > 1);
    assert.equal(computeSceneTransitionScale(0.3, 'in', true), 1);
    assert.equal(computeSceneTransitionScale(0.7, 'out', true), 1);
  });

  it('resolveSceneMotionProfile adapts animation archetype by genre, alternates layout sides, and collapses under reducedMotion', async () => {
    const { resolveSceneMotionProfile } = await import('@/src/lib/recap-video-renderer');

    const actionScene = resolveSceneMotionProfile(
      { genre: 'Ação', title: 'Vinland Saga', mediaType: 'anime' },
      1,
      false
    );
    const fantasyScene = resolveSceneMotionProfile(
      { genre: 'Fantasia', title: 'Sousou no Frieren', mediaType: 'anime' },
      2,
      false
    );
    const mysteryScene = resolveSceneMotionProfile(
      { genre: 'Mistério', title: 'Monster', mediaType: 'anime' },
      3,
      false
    );
    const dramaScene = resolveSceneMotionProfile(
      { genre: 'Drama', title: 'Violet Evergarden', mediaType: 'anime' },
      4,
      false
    );
    const comedyScene = resolveSceneMotionProfile(
      { genre: 'Comédia', title: 'Bocchi the Rock!', mediaType: 'anime' },
      5,
      false
    );

    assert.equal(actionScene.archetype, 'kinetic');
    assert.equal(actionScene.layoutSide, 'left');
    assert.ok(actionScene.zoomEnd > actionScene.zoomStart);

    assert.equal(fantasyScene.archetype, 'ethereal');
    assert.equal(fantasyScene.layoutSide, 'right');
    assert.ok(fantasyScene.zoomStart > fantasyScene.zoomEnd, 'Ethereal scenes gently pull back');

    assert.equal(mysteryScene.archetype, 'noir');
    assert.equal(mysteryScene.shutterReveal, true);
    assert.equal(mysteryScene.layoutSide, 'left');

    assert.equal(dramaScene.archetype, 'lyrical');
    assert.equal(dramaScene.layoutSide, 'right');

    assert.equal(comedyScene.archetype, 'upbeat');
    assert.notEqual(comedyScene.enterTiltRad, 0);

    const reduced = resolveSceneMotionProfile(
      { genre: 'Ação', title: 'Vinland Saga', mediaType: 'anime' },
      1,
      true
    );
    assert.equal(reduced.enterOffsetX, 0);
    assert.equal(reduced.enterOffsetY, 0);
    assert.equal(reduced.floatAmplitude, 0);
    assert.equal(reduced.shutterReveal, false);
    assert.equal(reduced.zoomStart, reduced.zoomEnd);
  });
});


import test from 'node:test';
import assert from 'node:assert/strict';
import type { LibraryMilestone, LibraryMilestonesResult } from './milestones.ts';
import {
  createAchievementUnlockEvent,
  createManualGameAchievement,
  createMilestoneUnlockEvent,
  diffNewlyUnlockedMilestones,
  inferDefaultAchievementSource,
} from './trophy-unlock.ts';

function makeMilestone(overrides: Partial<LibraryMilestone>): LibraryMilestone {
  return {
    id: overrides.id ?? 'volume-t1',
    category: 'Coleção',
    tierLabel: 'Nível 1',
    tierIndex: 1,
    maxTier: 4,
    title: 'Estante em Formação',
    description: '25 títulos reunidos.',
    metricValue: '25 títulos',
    currentValue: 25,
    nextThreshold: 100,
    nextThresholdLabel: '100 títulos',
    progressPercent: 25,
    isMax: false,
    shape: 'hexagon',
    icon: 'library',
    ...overrides,
  };
}

test('inferDefaultAchievementSource maps gaming platforms accurately', () => {
  assert.equal(inferDefaultAchievementSource('PlayStation 5'), 'psn');
  assert.equal(inferDefaultAchievementSource('PS4'), 'psn');
  assert.equal(inferDefaultAchievementSource('Xbox Series X'), 'xbox');
  assert.equal(inferDefaultAchievementSource('GOG Galaxy'), 'gog');
  assert.equal(inferDefaultAchievementSource('SNES'), 'retroachievements');
  assert.equal(inferDefaultAchievementSource('PC'), 'steam');
  assert.equal(inferDefaultAchievementSource(undefined), 'steam');
});

test('createManualGameAchievement validates non-empty titles and builds clean records', () => {
  assert.equal(createManualGameAchievement({ title: '   ' }), null);

  const created = createManualGameAchievement({
    title: '  Elden   Lord  ',
    description: '  Achieved the Elden Lord ending.  ',
    source: 'psn',
    tier: 'platinum',
    unlockedAt: '2026-12-15T12:00:00.000Z',
  });

  assert.ok(created);
  assert.equal(created.title, 'Elden Lord');
  assert.equal(created.description, 'Achieved the Elden Lord ending.');
  assert.equal(created.source, 'psn');
  assert.equal(created.tier, 'platinum');
  assert.equal(created.unlockedAt, '2026-12-15T12:00:00.000Z');
  assert.ok(created.id.startsWith('ach-'));
});

test('diffNewlyUnlockedMilestones detects both brand-new milestones and tier level-ups', () => {
  const prev: LibraryMilestonesResult = {
    current: [makeMilestone({ id: 'volume-t1', tierIndex: 1 })],
    previous: [],
    totalUnlocked: 1,
  };
  const next: LibraryMilestonesResult = {
    current: [
      makeMilestone({ id: 'volume-t2', tierIndex: 2, title: 'Acervo Centenário' }),
      makeMilestone({ id: 'hours-t1', category: 'Tempo', title: 'Primeiras Cem Horas' }),
    ],
    previous: [makeMilestone({ id: 'volume-t1', tierIndex: 1 })],
    totalUnlocked: 3,
  };

  const unlocked = diffNewlyUnlockedMilestones(prev, next);
  assert.deepEqual(
    unlocked.map((m) => m.id),
    ['volume-t2', 'hours-t1']
  );

  // Re-running with identical state produces no duplicate unlocks
  assert.deepEqual(diffNewlyUnlockedMilestones(next, next), []);
});

test('event factories build structured TrophyUnlockEvent payloads for achievements and milestones', () => {
  const ach = createManualGameAchievement({
    title: 'First Clear',
    source: 'steam',
    tier: 'gold',
  })!;
  const achEvent = createAchievementUnlockEvent(ach, 'Genshin Impact');
  assert.equal(achEvent.kind, 'achievement');
  assert.equal(achEvent.title, 'First Clear');
  assert.equal(achEvent.subtitle, 'Genshin Impact');
  assert.equal(achEvent.tier, 'gold');

  const msEvent = createMilestoneUnlockEvent(
    makeMilestone({ id: 'hours-t1', title: 'Primeiras Cem Horas', tierLabel: 'Nível 1' })
  );
  assert.equal(msEvent.kind, 'milestone');
  assert.equal(msEvent.title, 'Primeiras Cem Horas');
  assert.equal(msEvent.tierLabel, 'Nível 1');
});

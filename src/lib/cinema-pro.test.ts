import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APPLE_CAPTION_PRESETS,
  addCustomChapterMark,
  buildEpisodeChapters,
  detectActiveCaptionPreset,
  findNextChapter,
  findPreviousChapter,
  getActiveChapter,
  getCaptionPresetById,
  getSkippableChapter,
  loadCustomChapterMarks,
  mergeEpisodeResumeMaps,
  removeCustomChapterMark,
  sanitizeEpisodeResumeMap,
} from './cinema-pro.ts';
import type { StorageLike } from './player-prefs.ts';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

test('Apple TV caption presets detect active preset and return null on custom overrides', () => {
  for (const preset of APPLE_CAPTION_PRESETS) {
    assert.equal(detectActiveCaptionPreset(preset.patch), preset.id);
  }

  const glass = getCaptionPresetById('cinema-glass');
  assert.equal(
    detectActiveCaptionPreset({
      ...glass.patch,
      subtitleColor: 'ice',
    }),
    null
  );
});

test('buildEpisodeChapters produces standard 5-segment anime chapters for 24m episodes', () => {
  const chapters = buildEpisodeChapters(1440, 'pt-BR');
  assert.equal(chapters.length, 5);
  assert.deepEqual(
    chapters.map((c) => c.kind),
    ['cold-open', 'intro', 'episode', 'outro', 'preview']
  );
  assert.equal(chapters[1].skippable, true);
  assert.equal(chapters[1].startSeconds, 75);
  assert.equal(chapters[1].endSeconds, 165);
  assert.equal(chapters[3].skippable, true);
  assert.equal(chapters[3].startSeconds, 1335);
  assert.equal(chapters[3].endSeconds, 1425);
});

test('buildEpisodeChapters respects probed container chapters and auto-tags OP/ED as skippable', () => {
  const chapters = buildEpisodeChapters(1420, 'en', {
    rawChapters: [
      { title: 'Prologue', startSeconds: 0 },
      { title: 'Opening Theme', startSeconds: 90 },
      { title: 'Part A', startSeconds: 180 },
      { title: 'Ending Credits', startSeconds: 1300 },
    ],
  });
  assert.equal(chapters.length, 4);
  assert.equal(chapters[0].kind, 'cold-open');
  assert.equal(chapters[1].kind, 'intro');
  assert.equal(chapters[1].skippable, true);
  assert.equal(chapters[2].kind, 'episode');
  assert.equal(chapters[3].kind, 'outro');
  assert.equal(chapters[3].skippable, true);
  assert.equal(chapters[0].source, 'container');
});

test('buildEpisodeChapters uses AniSkip v2 segments and never invents a Prologue when OP starts at 0:00 (Teogonia)', () => {
  const chapters = buildEpisodeChapters(1425, 'pt-BR', {
    skipSegments: [
      { skipType: 'op', startSeconds: 0.4, endSeconds: 90.2, skipId: 'teogonia-op' },
      { skipType: 'ed', startSeconds: 1320, endSeconds: 1410, skipId: 'teogonia-ed' },
    ],
  });

  assert.deepEqual(
    chapters.map((c) => c.kind),
    ['intro', 'episode', 'outro', 'preview']
  );
  assert.equal(chapters[0].startSeconds, 0);
  assert.equal(chapters[0].endSeconds, 91);
  assert.equal(chapters[0].skippable, true);
  assert.equal(chapters[0].source, 'aniskip');
  assert.equal(getActiveChapter(chapters, 12)?.kind, 'intro');
  assert.equal(getSkippableChapter(chapters, 12)?.kind, 'intro');
});

test('buildEpisodeChapters builds skippable Recap + Cold Open + OP from AniSkip and enriches generic MKV chapters', () => {
  const withRecap = buildEpisodeChapters(1440, 'pt-BR', {
    skipSegments: [
      { skipType: 'recap', startSeconds: 20, endSeconds: 75 },
      { skipType: 'op', startSeconds: 75, endSeconds: 165 },
    ],
  });
  assert.deepEqual(
    withRecap.map((c) => c.kind),
    ['cold-open', 'recap', 'intro', 'episode']
  );
  assert.equal(withRecap[1].skippable, true);

  const enrichedMkv = buildEpisodeChapters(1420, 'pt-BR', {
    rawChapters: [
      { title: 'Chapter 1', startSeconds: 0, endSeconds: 90 },
      { title: 'Chapter 2', startSeconds: 90, endSeconds: 1320 },
      { title: 'Chapter 3', startSeconds: 1320, endSeconds: 1410 },
    ],
    skipSegments: [
      { skipType: 'op', startSeconds: 0, endSeconds: 89.5 },
      { skipType: 'ed', startSeconds: 1320.2, endSeconds: 1410 },
    ],
  });
  assert.equal(enrichedMkv[0].kind, 'intro');
  assert.equal(enrichedMkv[0].title, 'Abertura (OP)');
  assert.equal(enrichedMkv[0].skippable, true);
  assert.equal(enrichedMkv[0].source, 'container');
  assert.equal(enrichedMkv[2].kind, 'outro');
  assert.equal(enrichedMkv[2].skippable, true);
});

test('buildEpisodeChapters NEVER lets a 90s AniSkip OP hijack a 20-minute Episode container chapter (Bakemonogatari Ep 3 BD)', () => {
  const chapters = buildEpisodeChapters(1558, 'pt-BR', {
    rawChapters: [
      { title: 'Prologue', startSeconds: 0, endSeconds: 75 },
      { title: 'Intro', startSeconds: 75, endSeconds: 110 },
      { title: 'Episode', startSeconds: 110, endSeconds: 1335 },
      { title: 'Ending', startSeconds: 1335, endSeconds: 1425 },
      { title: 'Preview', startSeconds: 1425, endSeconds: 1558 },
    ],
    // Real AniSkip v2 payload for Bakemonogatari Ep 3 (5081/3): 81.6s -> 171.6s
    // Overlaps 61.6s of the 20-minute "Episode" chapter [110..1335]
    skipSegments: [
      { skipType: 'op', startSeconds: 81.6, endSeconds: 171.6, skipId: 'bake-ep3-op' },
    ],
  });

  const epChapter = chapters.find((c) => c.title === 'Episode');
  assert.ok(epChapter, 'Episode chapter must exist');
  assert.equal(epChapter.kind, 'episode');
  assert.equal(epChapter.skippable, false);

  // At 1:56 (116s) and 10:00 (600s) inside the main episode, Skip Opening MUST NOT appear!
  assert.equal(getSkippableChapter(chapters, 116), null);
  assert.equal(getSkippableChapter(chapters, 600), null);

  // Even a mislabeled 20-minute container chapter called "Opening" must never become skippable
  const brokenMux = buildEpisodeChapters(1500, 'pt-BR', {
    rawChapters: [
      { title: 'Opening', startSeconds: 0, endSeconds: 1200 },
      { title: 'Ending', startSeconds: 1200, endSeconds: 1290 },
    ],
  });
  assert.equal(brokenMux[0].kind, 'episode');
  assert.equal(brokenMux[0].skippable, false);
  assert.equal(getSkippableChapter(brokenMux, 300), null);
  assert.equal(brokenMux[1].kind, 'outro');
  assert.equal(brokenMux[1].skippable, true);
});

test('chapter navigation (next, previous with 3.5s AVPlayer rewind rule, and skippable OP/ED)', () => {
  const chapters = buildEpisodeChapters(1440, 'pt-BR');

  assert.equal(getActiveChapter(chapters, 100)?.kind, 'intro');
  assert.equal(findNextChapter(chapters, 100)?.kind, 'episode');

  // Within first 3.5s of Main Episode (starts at 165s): jumps to previous chapter (OP)
  assert.equal(findPreviousChapter(chapters, 167)?.kind, 'intro');
  // Beyond 3.5s into Main Episode: rewinds to start of Main Episode
  assert.equal(findPreviousChapter(chapters, 210)?.kind, 'episode');

  // Skippable OP detection and dismissal
  const op = getSkippableChapter(chapters, 110);
  assert.equal(op?.kind, 'intro');
  assert.equal(getSkippableChapter(chapters, 110, [op!.id]), null);

  // Skippable ED detection
  const ed = getSkippableChapter(chapters, 1350);
  assert.equal(ed?.kind, 'outro');
  // Disappears in final 2 seconds of chapter
  assert.equal(getSkippableChapter(chapters, 1424), null);
});

test('custom scene bookmark marks persist, deduplicate nearby timestamps, and merge cleanly', () => {
  const store = createMemoryStorage();
  const key = 'drive:ep-01';

  addCustomChapterMark(key, 420.6, 'Luta na floresta', store, 1000);
  addCustomChapterMark(key, 422.1, 'Luta épica na floresta', store, 2000);
  addCustomChapterMark(key, 810, 'Revelação final', store, 3000);

  const marks = loadCustomChapterMarks(key, store);
  assert.equal(marks.length, 2);
  assert.equal(marks[0].title, 'Luta épica na floresta');
  assert.equal(marks[0].startSeconds, 422);

  const mergedChapters = buildEpisodeChapters(1440, 'pt-BR', { customMarks: marks });
  assert.equal(mergedChapters.length, 7);
  assert.equal(getActiveChapter(mergedChapters, 425)?.isCustom, true);
  assert.equal(getActiveChapter(mergedChapters, 425)?.title, 'Luta épica na floresta');

  const remaining = removeCustomChapterMark(key, marks[0].id, store);
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].startSeconds, 810);
});

test('mergeEpisodeResumeMaps keeps newest updatedAt per episode and enforces bounds', () => {
  const local = {
    'drive:ep-1': { positionSeconds: 300, durationSeconds: 1440, updatedAt: 5000 },
    'drive:ep-2': { positionSeconds: 120, durationSeconds: 1440, updatedAt: 9000 },
    'drive:done': { positionSeconds: 1435, durationSeconds: 1440, updatedAt: 9500 },
  };
  const cloud = {
    'drive:ep-1': { positionSeconds: 640, durationSeconds: 1440, updatedAt: 8000 },
    'drive:ep-2': { positionSeconds: 45, durationSeconds: 1440, updatedAt: 4000 },
    'drive:ep-3': { positionSeconds: 512, durationSeconds: 1440, updatedAt: 7000 },
  };

  const merged = mergeEpisodeResumeMaps(cloud, local);
  assert.equal(merged['drive:ep-1']?.positionSeconds, 640);
  assert.equal(merged['drive:ep-2']?.positionSeconds, 120);
  assert.equal(merged['drive:ep-3']?.positionSeconds, 512);
  assert.equal(merged['drive:done'], undefined);

  // Enforce maxEntries cap by most recent updatedAt
  const huge: Record<string, { positionSeconds: number; durationSeconds: number; updatedAt: number }> = {};
  for (let i = 0; i < 120; i += 1) {
    huge[`drive:ep-${i}`] = {
      positionSeconds: 120,
      durationSeconds: 1440,
      updatedAt: 1000 + i,
    };
  }
  const bounded = sanitizeEpisodeResumeMap(huge, 80);
  assert.equal(Object.keys(bounded).length, 80);
  assert.ok(bounded['drive:ep-119']);
  assert.equal(bounded['drive:ep-0'], undefined);
});

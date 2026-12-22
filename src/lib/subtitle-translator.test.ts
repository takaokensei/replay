import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyTranslatedBatchToCurrentCues,
  buildContextualSourceCacheKey,
  buildCueEquivalenceClasses,
  buildSourceKeyedTranslationCache,
  buildSubtitleTranslationCacheKey,
  clusterContinuationCues,
  extractStatisticalAnimeGlossary,
  hydrateCachedTranslationsForCues,
  inferSourceTrackCode,
  isContextSensitiveSubtitleCue,
  isNonTranslatableCueText,
  isPlausibleSubtitleTranslation,
  loadCachedTranslatedCues,
  loadCachedTranslatedCuesBySource,
  maskGlossaryTerms,
  mergeTranslatedCues,
  polishAnimeSubtitleTranslation,
  preserveQuestionPunctuation,
  remapTranslatedCuesAfterMerge,
  resolveTranslationTargetLang,
  saveCachedTranslatedCues,
  saveCachedTranslatedCuesBySource,
  selectNextTranslationBatch,
  shouldAutoTranslateSubtitleTrack,
  splitTranslatedClusterProportionally,
  unmaskGlossaryTerms,
} from './subtitle-translator.ts';
import type { SubtitleCue } from './subtitles.ts';

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

const SAMPLE_CUES: SubtitleCue[] = [
  { id: 'c0', startSeconds: 0, endSeconds: 3, lines: ['Line zero.'] },
  { id: 'c1', startSeconds: 3.5, endSeconds: 6, lines: ['Line one.'] },
  { id: 'c2', startSeconds: 6.5, endSeconds: 9, lines: ['Line two.'] },
  { id: 'c3', startSeconds: 10, endSeconds: 13, lines: ['Line three.'] },
  { id: 'c4', startSeconds: 14, endSeconds: 17, lines: ['Line four.'] },
  { id: 'c5', startSeconds: 18, endSeconds: 21, lines: ['Line five.'] },
];

test('shouldAutoTranslateSubtitleTrack triggers only when track language mismatches user preference', () => {
  const enTrack = { id: 'sub-en', label: 'English (US)', language: 'eng' };
  const ptTrack = { id: 'sub-pt', label: 'Português (BR)', language: 'pob' };

  assert.equal(shouldAutoTranslateSubtitleTrack(enTrack, 'por', 'pt-BR', true), true);
  assert.equal(shouldAutoTranslateSubtitleTrack(ptTrack, 'por', 'pt-BR', true), false);
  assert.equal(shouldAutoTranslateSubtitleTrack(enTrack, 'por', 'pt-BR', false), false);
  assert.equal(shouldAutoTranslateSubtitleTrack(enTrack, 'off', 'pt-BR', true), false);
});

test('resolveTranslationTargetLang and inferSourceTrackCode map language tags reliably', () => {
  assert.equal(resolveTranslationTargetLang('por', 'en'), 'pt-BR');
  assert.equal(resolveTranslationTargetLang('auto', 'pt-BR'), 'pt-BR');
  assert.equal(resolveTranslationTargetLang('auto', 'ja'), 'ja');
  assert.equal(resolveTranslationTargetLang('eng', 'pt-BR'), 'en');
  assert.equal(inferSourceTrackCode({ id: '1', label: 'English [CC]', language: 'eng' }), 'EN');
  assert.equal(inferSourceTrackCode({ id: '2', label: 'Japanese', language: 'jpn' }), 'JA');
});

test('selectNextTranslationBatch prioritizes playhead after seek and attaches sliding-window context', () => {
  const translated: Record<number, string> = {
    0: 'Linha zero.',
    1: 'Linha um.',
  };

  // Playhead jumped to 10.5s -> should start at cue 3 and include cues 1-2 as context
  const batch = selectNextTranslationBatch(SAMPLE_CUES, translated, 10.5, 2, 2);
  assert.ok(batch);
  assert.deepEqual(batch.indices, [3, 4]);
  assert.deepEqual(
    batch.items.map((x) => x.text),
    ['Line three.', 'Line four.']
  );
  // Cue 1 uses already translated text, cue 2 uses original text as sliding context
  assert.deepEqual(batch.previousContext, ['Linha um.', 'Line two.']);
  assert.equal(batch.inPlayheadHorizon, true);
});

test('selectNextTranslationBatch wraps back to earlier untranslated cues once tail is complete', () => {
  const translated: Record<number, string> = {
    3: 'Linha três.',
    4: 'Linha quatro.',
    5: 'Linha cinco.',
  };
  const batch = selectNextTranslationBatch(SAMPLE_CUES, translated, 15, 3, 2);
  assert.ok(batch);
  assert.deepEqual(batch.indices, [0, 1, 2]);
});

test('deduplication equivalence classes collapse repeated ASS signs, music notes, and vector drawings', () => {
  assert.equal(isNonTranslatableCueText('♪ ♫ ~'), true);
  assert.equal(isNonTranslatableCueText('...'), true);
  assert.equal(isNonTranslatableCueText('m 0 0 l 120 0 120 40 0 40'), true);
  assert.equal(isNonTranslatableCueText('Wait for me!'), false);

  const assCues: SubtitleCue[] = [
    { id: '0', startSeconds: 0, endSeconds: 1, lines: ['♪'] },
    { id: '1', startSeconds: 1, endSeconds: 2, lines: ['Episode 1: The Beginning of the Journey'] },
    { id: '2', startSeconds: 2, endSeconds: 3, lines: ['Episode 1: The Beginning of the Journey'] },
    { id: '3', startSeconds: 3, endSeconds: 4, lines: ['Episode 1: The Beginning of the Journey'] },
    { id: '4', startSeconds: 5, endSeconds: 7, lines: ['We should head back to the station now.'] },
    { id: '5', startSeconds: 8, endSeconds: 9, lines: ['We should head back to the station now.'] },
  ];

  const partition = buildCueEquivalenceClasses(assCues);
  assert.equal(partition.nonTranslatable[0], '♪');
  assert.equal(partition.uniqueTranslatableCount, 2);

  const batch = selectNextTranslationBatch(assCues, {}, 0, 10, 2, { deduplicate: true });
  assert.ok(batch);
  // Only 2 unique self-contained representatives sent instead of 6 raw cues!
  assert.deepEqual(batch.indices, [1, 4]);
  assert.deepEqual(batch.duplicateFanOut[1], [1, 2, 3]);
  assert.deepEqual(batch.duplicateFanOut[4], [4, 5]);
});

test('statistical anime glossary extracts character names and honorifics without translating common words', () => {
  const cues: SubtitleCue[] = [
    { id: '0', startSeconds: 0, endSeconds: 2, lines: ['Hey, Fern-san, wait for us!'] },
    { id: '1', startSeconds: 3, endSeconds: 5, lines: ['I told Fern that Stark is already ahead.'] },
    { id: '2', startSeconds: 6, endSeconds: 8, lines: ['Where did Stark go this time?'] },
    { id: '3', startSeconds: 9, endSeconds: 11, lines: ['Please tell Kai to hurry up, Monday is coming.'] },
    { id: '4', startSeconds: 12, endSeconds: 14, lines: ['We must protect Kai before nightfall.'] },
  ];

  const glossary = extractStatisticalAnimeGlossary(cues, 'Sousou no Frieren');
  assert.ok(glossary.includes('Fern-san'));
  assert.ok(glossary.includes('Fern'));
  assert.ok(glossary.includes('Stark'));
  assert.ok(glossary.includes('Kai'));
  assert.equal(glossary.includes('Monday'), false);
  assert.equal(glossary.includes('Please'), false);

  const { masked, tokens } = maskGlossaryTerms('Hold on, Fern-san! Where is Stark?', glossary);
  assert.ok(!masked.includes('Fern-san'));
  assert.ok(!masked.includes('Stark'));
  assert.ok(masked.includes('QZ0ZQ'));

  const restored = unmaskGlossaryTerms('Espere, qz0zq! Onde está QZ1ZQ?', tokens);
  assert.equal(restored, 'Espere, Fern-san! Onde está Stark?');
});

test('discourse temporal clustering merges broken continuation cues and re-splits proportionally at clause boundaries', () => {
  const clusters = clusterContinuationCues([
    { index: 10, text: 'Even if the Demon King attacks,', startSeconds: 10, endSeconds: 12 },
    { index: 11, text: 'we will protect the village together.', startSeconds: 12.2, endSeconds: 14.5 },
    { index: 12, text: 'Are you ready?', startSeconds: 15.0, endSeconds: 16.5 },
  ]);

  assert.equal(clusters.length, 2);
  assert.equal(clusters[0].items.length, 2);
  assert.equal(
    clusters[0].mergedText,
    'Even if the Demon King attacks, we will protect the village together.'
  );
  assert.equal(clusters[1].items.length, 1);

  const split = splitTranslatedClusterProportionally(
    'Mesmo que o Rei Demônio ataque, nós protegeremos a aldeia juntos.',
    clusters[0].weights
  );
  assert.equal(split.length, 2);
  assert.equal(split[0], 'Mesmo que o Rei Demônio ataque,');
  assert.equal(split[1], 'nós protegeremos a aldeia juntos.');
});

test('polishAnimeSubtitleTranslation normalizes PT-BR subtitle typography cleanly', () => {
  assert.equal(
    polishAnimeSubtitleTranslation('O que ? Não acredito ....', 'pt-BR'),
    'O quê? Não acredito...'
  );
});

test('mergeTranslatedCues preserves exact original start/end timing grid', () => {
  const merged = mergeTranslatedCues(SAMPLE_CUES, { 1: 'Linha um traduzida.' });
  assert.equal(merged[1].startSeconds, 3.5);
  assert.equal(merged[1].endSeconds, 6);
  assert.deepEqual(merged[1].lines, ['Linha um traduzida.']);
  assert.deepEqual(merged[0].lines, ['Line zero.']);
});

test('subtitle translation cache saves and reloads translated maps cleanly', () => {
  const storage = makeMemoryStorage();
  const key = buildSubtitleTranslationCacheKey('anime-1:ep-4', 'embedded:0', 'pt-BR');
  saveCachedTranslatedCues(key, 'pt-BR', { 0: 'Olá', 2: 'Tudo bem?' }, storage);
  const loaded = loadCachedTranslatedCues(key, storage);
  assert.deepEqual(loaded, { 0: 'Olá', 2: 'Tudo bem?' });
});

test('remapTranslatedCuesAfterMerge preserves translated cues without index shift when full episode prepends earlier lines', () => {
  const playheadCues: SubtitleCue[] = [
    { id: 'w0', startSeconds: 948.03, endSeconds: 951.0, lines: ['What happened?'] },
    { id: 'w1', startSeconds: 952.0, endSeconds: 955.0, lines: ['Wait for me!'] },
  ];
  const fullCues: SubtitleCue[] = [
    { id: 'f0', startSeconds: 2.0, endSeconds: 5.0, lines: ['Opening line.'] },
    { id: 'f1', startSeconds: 10.0, endSeconds: 13.0, lines: ['Wait for me!'] },
    { id: 'f2', startSeconds: 948.0, endSeconds: 951.0, lines: ['What happened?'] },
    { id: 'f3', startSeconds: 952.0, endSeconds: 955.0, lines: ['Wait for me!'] },
  ];

  const remapped = remapTranslatedCuesAfterMerge(
    playheadCues,
    fullCues,
    { 0: 'O que aconteceu?', 1: 'Espere por mim!' },
    { 0: 'Linha de abertura.' }
  );

  assert.equal(remapped[0], 'Linha de abertura.');
  assert.equal(remapped[1], 'Espere por mim!');
  assert.equal(remapped[2], 'O que aconteceu?');
  assert.equal(remapped[3], 'Espere por mim!');
});

test('applyTranslatedBatchToCurrentCues never corrupts indices when progressive cues merge while fetch is in flight', () => {
  // Batch sent from seek-window cues at indices 0 and 1
  const sentItems = [
    {
      index: 0,
      text: 'Without going empty-handed, I cannot fight freely in the event of an emergency.',
      startSeconds: 954,
      endSeconds: 958,
    },
    {
      index: 1,
      text: "Don't be mistaken.",
      startSeconds: 996,
      endSeconds: 998,
    },
  ];

  // Before the fetch returns, full-episode backfill prepends OP credits, shifting indices!
  const shiftedCurrentCues: SubtitleCue[] = [
    { id: 'op0', startSeconds: 90, endSeconds: 93, lines: ['Animation'] },
    { id: 'op1', startSeconds: 94, endSeconds: 97, lines: ['Director'] },
    {
      id: 'd0',
      startSeconds: 954,
      endSeconds: 958,
      lines: [
        'Without going empty-handed, I cannot fight freely in the event of an emergency.',
      ],
    },
    { id: 'd1', startSeconds: 996, endSeconds: 998, lines: ["Don't be mistaken."] },
    { id: 'd2', startSeconds: 1120, endSeconds: 1122, lines: ["Don't be mistaken."] },
  ];

  const incoming = [
    {
      index: 0,
      text: 'Sem ir de mãos vazias, não posso lutar livremente em caso de emergência.',
    },
    {
      index: 1,
      text: 'Não se engane.',
    },
  ];

  const nextMap = applyTranslatedBatchToCurrentCues(
    shiftedCurrentCues,
    {},
    sentItems,
    incoming
  );

  // Index 0 ("Animation") MUST remain untouched!
  assert.equal(nextMap[0], undefined);
  assert.equal(nextMap[1], undefined);
  // Shifted dialogue lines receive their exact translations (including identical duplicates)
  assert.equal(
    nextMap[2],
    'Sem ir de mãos vazias, não posso lutar livremente em caso de emergência.'
  );
  assert.equal(nextMap[3], 'Não se engane.');
  assert.equal(nextMap[4], 'Não se engane.');
});

test('content-addressed v3 translation cache hydrates strictly by source text with zero index drift', () => {
  const storage = makeMemoryStorage();
  const key = buildSubtitleTranslationCacheKey('drive:bake-01', 'embedded:0', 'pt-BR');

  const partialCues: SubtitleCue[] = [
    { id: 'p0', startSeconds: 954, endSeconds: 958, lines: ["Don't be mistaken."] },
  ];
  const bySource = buildSourceKeyedTranslationCache(partialCues, {
    0: 'Não se engane.',
  });
  saveCachedTranslatedCuesBySource(key, 'pt-BR', bySource, storage);

  const fullCues: SubtitleCue[] = [
    { id: 'f0', startSeconds: 90, endSeconds: 93, lines: ['Animation'] },
    { id: 'f1', startSeconds: 954, endSeconds: 958, lines: ["Don't be mistaken."] },
  ];
  const loaded = loadCachedTranslatedCuesBySource(key, storage);
  const hydrated = hydrateCachedTranslationsForCues(fullCues, loaded);

  assert.equal(hydrated[0], undefined);
  assert.equal(hydrated[1], 'Não se engane.');
});

test('isPlausibleSubtitleTranslation rejects shifted single-word credits assigned to long sentences', () => {
  assert.equal(
    isPlausibleSubtitleTranslation(
      'Without going empty-handed, I cannot fight freely in the event of an emergency.',
      'Animação',
      'pt-BR'
    ),
    false
  );
  assert.equal(
    isPlausibleSubtitleTranslation(
      'Without going empty-handed, I cannot fight freely in the event of an emergency.',
      'Sem estar de mãos vazias, não consigo lutar livremente em caso de emergência.',
      'pt-BR'
    ),
    true
  );
  assert.equal(
    isPlausibleSubtitleTranslation("Don't be mistaken.", 'Não se engane.', 'pt-BR'),
    true
  );
  assert.equal(
    isPlausibleSubtitleTranslation('Animation', 'Animação', 'pt-BR'),
    true
  );
});

test('isContextSensitiveSubtitleCue isolates elliptical echo questions while keeping long sentences deduplicable', () => {
  assert.equal(isContextSensitiveSubtitleCue('Get along?'), true);
  assert.equal(isContextSensitiveSubtitleCue('Care about me?'), true);
  assert.equal(isContextSensitiveSubtitleCue('Wait...'), true);
  assert.equal(isContextSensitiveSubtitleCue('Normal?'), true);
  assert.equal(
    isContextSensitiveSubtitleCue('I think it would be nice if we could get along from now on.'),
    false
  );
  assert.equal(isContextSensitiveSubtitleCue('- Hey!\n- Wait up!'), false);
});

test('selectNextTranslationBatch attaches previousContextSource and nextContext and keeps context-sensitive lines scene-scoped', () => {
  const cues: SubtitleCue[] = [
    { id: '0', startSeconds: 1, endSeconds: 3, lines: ['I hope we can get along.'] },
    { id: '1', startSeconds: 3.2, endSeconds: 5, lines: ['Get along?'] },
    { id: '2', startSeconds: 5.2, endSeconds: 7, lines: ['Yes, like normal classmates.'] },
    { id: '3', startSeconds: 100, endSeconds: 103, lines: ['Do you two get along?'] },
    { id: '4', startSeconds: 103.5, endSeconds: 105, lines: ['Get along?'] },
    { id: '5', startSeconds: 105.5, endSeconds: 108, lines: ['Not really, we barely talk.'] },
  ];

  // Cue 0 already translated in PT-BR, requesting batch starting at cue 1
  const batch = selectNextTranslationBatch(
    cues,
    { 0: 'Espero que possamos nos dar bem.' },
    3.5,
    4,
    2
  );
  assert.ok(batch);
  // Both "Get along?" occurrences stay in batch instead of collapsing into one!
  assert.deepEqual(batch.indices, [1, 2, 3, 4]);
  assert.deepEqual(batch.previousContext, ['Espero que possamos nos dar bem.']);
  assert.deepEqual(batch.previousContextSource, ['I hope we can get along.']);
  assert.deepEqual(batch.nextContext, ['Not really, we barely talk.']);
});

test('scene-scoped v4 cache and writeback preserve distinct translations for identical short cues across different scenes', () => {
  const cues: SubtitleCue[] = [
    { id: '0', startSeconds: 1, endSeconds: 3, lines: ['I hope we can get along.'] },
    { id: '1', startSeconds: 3.2, endSeconds: 5, lines: ['Get along?'] },
    { id: '2', startSeconds: 100, endSeconds: 103, lines: ['Do you two get along at school?'] },
    { id: '3', startSeconds: 103.5, endSeconds: 105, lines: ['Get along?'] },
  ];

  const keySceneA = buildContextualSourceCacheKey(cues, 1);
  const keySceneB = buildContextualSourceCacheKey(cues, 3);
  assert.notEqual(keySceneA, keySceneB);

  const afterSceneA = applyTranslatedBatchToCurrentCues(
    cues,
    {},
    [{ index: 1, text: 'Get along?', startSeconds: 3.2, endSeconds: 5 }],
    [{ index: 1, text: 'Se dar bem?' }],
    { targetLang: 'pt-BR' }
  );
  assert.equal(afterSceneA[1], 'Se dar bem?');
  assert.equal(afterSceneA[3], undefined);

  const afterSceneB = applyTranslatedBatchToCurrentCues(
    cues,
    afterSceneA,
    [{ index: 3, text: 'Get along?', startSeconds: 103.5, endSeconds: 105 }],
    [{ index: 3, text: 'Nos darmos bem?' }],
    { targetLang: 'pt-BR' }
  );
  assert.equal(afterSceneB[1], 'Se dar bem?');
  assert.equal(afterSceneB[3], 'Nos darmos bem?');

  const storage = makeMemoryStorage();
  const cacheKey = buildSubtitleTranslationCacheKey('bake-ep3', 'embedded:0', 'pt-BR');
  const bySource = buildSourceKeyedTranslationCache(cues, afterSceneB, undefined, {
    sourceCode: 'EN',
    targetLang: 'pt-BR',
  });
  saveCachedTranslatedCuesBySource(cacheKey, 'pt-BR', bySource, storage);
  const hydrated = hydrateCachedTranslationsForCues(
    cues,
    loadCachedTranslatedCuesBySource(cacheKey, storage),
    undefined,
    { sourceCode: 'EN', targetLang: 'pt-BR' }
  );
  assert.equal(hydrated[1], 'Se dar bem?');
  assert.equal(hydrated[3], 'Nos darmos bem?');
});

test('preserveQuestionPunctuation restores missing trailing question mark on translated questions', () => {
  assert.equal(preserveQuestionPunctuation('Get along?', 'Se dar bem', 'pt-BR'), 'Se dar bem?');
  assert.equal(preserveQuestionPunctuation('Get along?', 'Se dar bem.', 'pt-BR'), 'Se dar bem?');
  assert.equal(preserveQuestionPunctuation('Get along?', 'Se dar bem?', 'pt-BR'), 'Se dar bem?');
  assert.equal(preserveQuestionPunctuation('Get along?', 'Se dar bem?!', 'pt-BR'), 'Se dar bem?!');
});




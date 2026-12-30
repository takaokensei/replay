import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyKnownAddresseeGenderInflection,
  applyKnownSpeakerGenderInflection,
  applyTranslatedBatchToCurrentCues,
  buildContextualSourceCacheKey,
  buildCueEquivalenceClasses,
  buildSourceKeyedTranslationCache,
  buildSubtitleStoryContextFromDetails,
  buildSubtitleTranslationCacheKey,
  clusterContinuationCues,
  computeBatchAudioWindow,
  computeRemainingRateLimitCooldownMs,
  extractCastGlossaryNames,
  extractLeadingStutter,
  extractStatisticalAnimeGlossary,
  hydrateCachedTranslationsForCues,
  inferSourceTrackCode,
  isContextSensitiveSubtitleCue,
  isGenderSensitiveSubtitleCue,
  isNonTranslatableCueText,
  isPlausibleSubtitleTranslation,
  loadCachedTranslatedCues,
  loadCachedTranslatedCuesBySource,
  maskGlossaryTerms,
  mergeTranslatedCues,
  polishAnimeSubtitleTranslation,
  preserveQuestionPunctuation,
  reapplyLocalizedStutter,
  remapTranslatedCuesAfterMerge,
  repairMismatchedStutterInTranslation,
  resolveSpeakerGenderFromCast,
  resolveTranslationTargetLang,
  saveCachedTranslatedCues,
  saveCachedTranslatedCuesBySource,
  selectNextTranslationBatch,
  shouldAutoTranslateSubtitleTrack,
  shouldCommitTranslationBatchResult,
  splitTranslatedClusterProportionally,
  stripLeadingStutterForMt,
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

test('saveCachedTranslatedCuesBySource evicts oldest tracked episodes on QuotaExceededError and recovers from corrupt index', () => {
  // Simulate a tight storage quota (~420 chars total across all values)
  const map = new Map<string, string>();
  const MAX_CHARS = 420;
  const totalSize = () => Array.from(map.values()).reduce((sum, v) => sum + v.length, 0);
  const quotaStorage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      const prevLen = map.get(k)?.length ?? 0;
      if (totalSize() - prevLen + v.length > MAX_CHARS) {
        const err = new Error('QuotaExceededError');
        err.name = 'QuotaExceededError';
        throw err;
      }
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };

  const k1 = buildSubtitleTranslationCacheKey('ep-1', 't0', 'pt-BR');
  const k2 = buildSubtitleTranslationCacheKey('ep-2', 't0', 'pt-BR');
  const k3 = buildSubtitleTranslationCacheKey('ep-3', 't0', 'pt-BR');

  saveCachedTranslatedCuesBySource(k1, 'pt-BR', { 'Line A': 'Linha A '.repeat(8).trim() }, quotaStorage);
  saveCachedTranslatedCuesBySource(k2, 'pt-BR', { 'Line B': 'Linha B '.repeat(8).trim() }, quotaStorage);
  assert.equal(loadCachedTranslatedCuesBySource(k1, quotaStorage)['Line A'], 'Linha A '.repeat(8).trim());

  // Third write exceeds quota -> must evict oldest (k1) and still persist k3 cleanly!
  saveCachedTranslatedCuesBySource(k3, 'pt-BR', { 'Line C': 'Linha C '.repeat(8).trim() }, quotaStorage);
  assert.equal(loadCachedTranslatedCuesBySource(k3, quotaStorage)['Line C'], 'Linha C '.repeat(8).trim());
  assert.equal(map.has(k1), false);

  // Corrupt index JSON (non-array) should heal cleanly without throwing
  const corruptStorage = makeMemoryStorage();
  corruptStorage.setItem('replay:sub-translate:index:v1', '{"broken":true}');
  saveCachedTranslatedCuesBySource(k3, 'pt-BR', { 'Hello.': 'Olá.' }, corruptStorage);
  assert.equal(loadCachedTranslatedCuesBySource(k3, corruptStorage)['Hello.'], 'Olá.');
});

test('Stage 1 stutter localization strips English stammering for MT, reapplies localized PT-BR initial, and repairs mismatches like B-Mas', () => {
  const info = extractLeadingStutter('B-But then it says that he was taken in by this "master,"');
  assert.ok(info);
  assert.equal(info.stutterOnset, 'B');
  assert.equal(info.isCapitalized, true);

  // Legitimate English compounds must NOT be treated as stutters
  assert.equal(extractLeadingStutter('X-ray vision is cool.'), null);
  assert.equal(extractLeadingStutter('T-shirt weather today.'), null);

  const strippedResult = stripLeadingStutterForMt(
    'B-But then it says that he was taken in by this "master,"'
  );
  assert.equal(
    strippedResult.stripped,
    'But then it says that he was taken in by this "master,"'
  );
  assert.ok(strippedResult.stutter);

  const reapplied = reapplyLocalizedStutter(
    'Mas aí diz que ele foi acolhido por esse "mestre",',
    strippedResult.stutter,
    'pt-BR'
  );
  assert.equal(reapplied, 'M-Mas aí diz que ele foi acolhido por esse "mestre",');

  // Repair catches leaked foreign stutter prefixes from any engine (GTX / Gemini / cache)
  assert.equal(
    repairMismatchedStutterInTranslation(
      'B-But then it says that he was taken in by this "master,"',
      'B-Mas aí diz que ele foi acolhido por esse "mestre",',
      'pt-BR'
    ),
    'M-Mas aí diz que ele foi acolhido por esse "mestre",'
  );
  assert.equal(
    repairMismatchedStutterInTranslation('W-What?!', 'W-O quê?!', 'pt-BR'),
    'O-O quê?!'
  );
  assert.equal(
    repairMismatchedStutterInTranslation('S-Sorry!', 'S-Desculpa!', 'pt-BR'),
    'D-Desculpa!'
  );
  // Already localized PT-BR stutter remains untouched
  assert.equal(
    repairMismatchedStutterInTranslation('B-But wait!', 'M-Mas espera!', 'pt-BR'),
    'M-Mas espera!'
  );
});

test('Stage 1 continuation clustering merges mid-sentence comma-before-quote cues and never merges across distinct speakers', () => {
  const clusters = clusterContinuationCues([
    {
      index: 0,
      text: 'B-But then it says that he was taken in by this "master,"',
      startSeconds: 60.0,
      endSeconds: 63.0,
      speaker: 'Michiru',
    },
    {
      index: 1,
      text: 'and spent years training in the mountains.',
      startSeconds: 63.1,
      endSeconds: 66.0,
      speaker: 'Michiru',
    },
    {
      index: 2,
      text: 'Wait, really?',
      startSeconds: 66.2,
      endSeconds: 67.5,
      speaker: 'Yumiko',
    },
  ]);

  assert.equal(clusters.length, 2);
  assert.equal(clusters[0].items.length, 2);
  assert.match(clusters[0].mergedText, /"master," and spent years training/);
  assert.equal(clusters[1].items.length, 1);

  // Even without terminal punctuation, a speaker change forces a new cluster
  const speakerBreak = clusterContinuationCues([
    {
      index: 10,
      text: 'If you really want to know,',
      startSeconds: 10,
      endSeconds: 12,
      speaker: 'Senjougahara',
    },
    {
      index: 11,
      text: 'I can tell you right now.',
      startSeconds: 12.1,
      endSeconds: 14,
      speaker: 'Araragi',
    },
  ]);
  assert.equal(speakerBreak.length, 2);
});

test('Stage 1+2 gender-sensitive detection, cast storyContext hydration, speaker gender resolution, and speaker-scoped v5 cache isolation', () => {
  assert.equal(isGenderSensitiveSubtitleCue('Thank you.'), true);
  assert.equal(isGenderSensitiveSubtitleCue("I'm tired."), true);
  assert.equal(isContextSensitiveSubtitleCue('Thank you.'), true);
  assert.equal(isGenderSensitiveSubtitleCue('The train arrives at seven o clock.'), false);

  const storyContext = buildSubtitleStoryContextFromDetails({
    summary: 'Koyomi Araragi encounters oddities alongside Hitagi Senjougahara.',
    characters: [
      {
        id: 1,
        name: 'Hitagi Senjougahara',
        alternativeNames: ['Senjougahara', 'Gahara-san'],
        role: 'MAIN',
        gender: 'Female',
        imageUrl: null,
      },
      {
        id: 2,
        name: 'Koyomi Araragi',
        alternativeNames: ['Araragi'],
        role: 'MAIN',
        gender: 'Male',
        imageUrl: null,
      },
    ],
  });

  assert.ok(storyContext?.cast && storyContext.cast.length === 2);
  assert.equal(resolveSpeakerGenderFromCast('Senjougahara', storyContext.cast), 'female');
  assert.equal(resolveSpeakerGenderFromCast('Hitagi', storyContext.cast), 'female');
  assert.equal(resolveSpeakerGenderFromCast('Araragi', storyContext.cast), 'male');
  assert.equal(resolveSpeakerGenderFromCast('Unknown', storyContext.cast), 'unknown');
  assert.ok(extractCastGlossaryNames(storyContext.cast).includes('Hitagi Senjougahara'));

  // selectNextTranslationBatch attaches speakerGender and speaker-labeled previousContext
  const dialogueCues: SubtitleCue[] = [
    { id: 'd0', startSeconds: 1, endSeconds: 3, lines: ['Here is your umbrella.'], speaker: 'Araragi' },
    { id: 'd1', startSeconds: 3.5, endSeconds: 5, lines: ['Thank you.'], speaker: 'Senjougahara' },
    { id: 'd2', startSeconds: 6, endSeconds: 8, lines: ['Thank you.'], speaker: 'Araragi' },
  ];
  const batch = selectNextTranslationBatch(
    dialogueCues,
    { 0: 'Aqui está seu guarda-chuva.' },
    3.5,
    10,
    6,
    { deduplicate: true, cast: storyContext.cast }
  );
  assert.ok(batch);
  assert.equal(batch.items.length, 2); // Both cues kept separate because speakers differ!
  assert.equal(batch.items[0].speaker, 'Senjougahara');
  assert.equal(batch.items[0].speakerGender, 'female');
  assert.equal(batch.items[1].speaker, 'Araragi');
  assert.equal(batch.items[1].speakerGender, 'male');
  assert.match(batch.previousContext[0], /^\[Araragi \(M\)\]:/);

  // Speaker-scoped v5 cache preserves Obrigada vs Obrigado for identical "Thank you." cues
  const storage = makeMemoryStorage();
  const textKey = buildSubtitleTranslationCacheKey('ep-monogatari-1', 't0', 'pt-BR');
  const audioKey = buildSubtitleTranslationCacheKey('ep-monogatari-1', 't0', 'pt-BR', {
    audioAssisted: true,
  });
  assert.notEqual(textKey, audioKey);

  const bySource = buildSourceKeyedTranslationCache(
    dialogueCues,
    { 0: 'Aqui está seu guarda-chuva.', 1: 'Obrigada.', 2: 'Obrigado.' },
    undefined,
    { sourceCode: 'EN', targetLang: 'pt-BR' }
  );
  saveCachedTranslatedCuesBySource(textKey, 'pt-BR', bySource, storage);
  const hydrated = hydrateCachedTranslationsForCues(
    dialogueCues,
    loadCachedTranslatedCuesBySource(textKey, storage),
    undefined,
    { sourceCode: 'EN', targetLang: 'pt-BR' }
  );
  assert.equal(hydrated[1], 'Obrigada.');
  assert.equal(hydrated[2], 'Obrigado.');
});

test('Stage 3 computeBatchAudioWindow pads and clamps batch timestamps cleanly', () => {
  const win = computeBatchAudioWindow([
    { index: 0, text: 'Line 1', startSeconds: 60.0, endSeconds: 62.5 },
    { index: 1, text: 'Line 2', startSeconds: 63.0, endSeconds: 70.0 },
  ]);
  assert.ok(win);
  assert.equal(win.startSeconds, 59.4);
  assert.ok(win.durationSeconds >= 4 && win.durationSeconds <= 32);

  // Contiguous wide span clamps to maxSpanSeconds (30s)
  const clamped = computeBatchAudioWindow([
    { index: 0, text: 'Early', startSeconds: 10, endSeconds: 12 },
    { index: 1, text: 'Mid', startSeconds: 55, endSeconds: 60 },
  ]);
  assert.ok(clamped);
  assert.equal(clamped.durationSeconds, 30);

  // Widely scattered outlier cues anchor tightly around the leading cluster
  const scattered = computeBatchAudioWindow([
    { index: 0, text: 'Early', startSeconds: 10, endSeconds: 12 },
    { index: 1, text: 'Far later', startSeconds: 120, endSeconds: 125 },
  ]);
  assert.ok(scattered);
  assert.ok(scattered.durationSeconds >= 4 && scattered.durationSeconds <= 8);

  // Missing timestamps return null
  assert.equal(computeBatchAudioWindow([{ index: 0, text: 'No time' }]), null);
});

test('Stage 1+2 applyKnownSpeakerGenderInflection inflects unambiguous PT-BR 1st-person cues cleanly while guarding 3rd-person mentions', () => {
  assert.equal(
    applyKnownSpeakerGenderInflection('Obrigado.', 'female', 'pt-BR'),
    'Obrigada.'
  );
  assert.equal(
    applyKnownSpeakerGenderInflection('Muito obrigado, Araragi!', 'female', 'pt-BR'),
    'Muito obrigada, Araragi!'
  );
  assert.equal(
    applyKnownSpeakerGenderInflection('Estou muito cansado e fiquei surpreso.', 'female', 'pt-BR'),
    'Estou muito cansada e fiquei surpresa.'
  );
  // Third-person mention must stay untouched
  assert.equal(
    applyKnownSpeakerGenderInflection('Ele disse obrigado.', 'female', 'pt-BR'),
    'Ele disse obrigado.'
  );
  // Male speaker preserves masculine / corrects accidental feminine
  assert.equal(
    applyKnownSpeakerGenderInflection('Obrigada.', 'male', 'pt-BR'),
    'Obrigado.'
  );
  // Unknown speaker never forces a gender change
  assert.equal(
    applyKnownSpeakerGenderInflection('Obrigado.', 'unknown', 'pt-BR'),
    'Obrigado.'
  );
  // Mid-sentence female gratitude still inflects cleanly
  assert.equal(
    applyKnownSpeakerGenderInflection('Eu não estou perdida! Obrigado por se preocupar.', 'female', 'pt-BR'),
    'Eu não estou perdida! Obrigada por se preocupar.'
  );
});

test('applyKnownAddresseeGenderInflection inflects 2nd-person PT-BR predicates to match the listener gender', () => {
  // Exact Araragi (male) -> Mayoi (female) dialogue case
  assert.equal(
    applyKnownAddresseeGenderInflection(
      'Não. Como eu estava dizendo, você está perdido, não está?',
      'female',
      'pt-BR'
    ),
    'Não. Como eu estava dizendo, você está perdida, não está?'
  );
  // Adverbs and contractions
  assert.equal(
    applyKnownAddresseeGenderInflection(
      'Você parece muito cansado e cê ficou sozinho aqui.',
      'female',
      'pt-BR'
    ),
    'Você parece muito cansada e cê ficou sozinha aqui.'
  );
  // Male addressee corrects accidental feminine
  assert.equal(
    applyKnownAddresseeGenderInflection(
      'Você ainda está perdida ou já ficou pronta?',
      'male',
      'pt-BR'
    ),
    'Você ainda está perdido ou já ficou pronto?'
  );
  // Unknown addressee leaves text untouched
  assert.equal(
    applyKnownAddresseeGenderInflection(
      'Não. Como eu estava dizendo, você está perdido, não está?',
      'unknown',
      'pt-BR'
    ),
    'Não. Como eu estava dizendo, você está perdido, não está?'
  );
  // 2nd-person gendered lines are marked gender-sensitive so they never collide across listeners in cache/TM
  assert.equal(
    isGenderSensitiveSubtitleCue("No. Like I was saying, you're lost, aren't you?"),
    true
  );
});

test('shouldCommitTranslationBatchResult rejects stale mode/track/episode batches and computeRemainingRateLimitCooldownMs preserves Retry-After', () => {
  const base = {
    requestEpisodeKey: 'drive:ep-03',
    currentEpisodeKey: 'drive:ep-03',
    requestTrackId: 'embedded:2',
    currentTrackId: 'embedded:2',
    requestAudioAssisted: false,
    currentAudioAssisted: false,
  };
  assert.equal(shouldCommitTranslationBatchResult(base), true);
  // User toggled AI+Audio ON while text-only batch was in flight -> reject so audio cache is never poisoned
  assert.equal(
    shouldCommitTranslationBatchResult({ ...base, currentAudioAssisted: true }),
    false
  );
  // User switched subtitle track or episode mid-flight -> reject
  assert.equal(
    shouldCommitTranslationBatchResult({ ...base, currentTrackId: 'embedded:3' }),
    false
  );
  assert.equal(
    shouldCommitTranslationBatchResult({ ...base, currentEpisodeKey: 'drive:ep-04' }),
    false
  );

  const now = 1_700_000_000_000;
  assert.equal(computeRemainingRateLimitCooldownMs(now + 6500, now), 6500);
  assert.equal(computeRemainingRateLimitCooldownMs(now - 500, now), 0);
  assert.equal(computeRemainingRateLimitCooldownMs(now + 120_000, now), 30_000);
  assert.equal(computeRemainingRateLimitCooldownMs(Number.NaN, now), 0);
});




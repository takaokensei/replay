import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSubtitleTranslationCacheKey,
  inferSourceTrackCode,
  loadCachedTranslatedCues,
  mergeTranslatedCues,
  resolveTranslationTargetLang,
  saveCachedTranslatedCues,
  selectNextTranslationBatch,
  shouldAutoTranslateSubtitleTrack,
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

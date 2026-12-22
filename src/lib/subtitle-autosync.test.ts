import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_SYNC_FRAME_MS,
  AUTO_SYNC_SAMPLE_RATE,
  buildSubtitleSpeechActivity,
  computeSnapToDialogueOffset,
  computeSubtitleAutoSyncOffset,
  extractAudioVoiceActivityFromFloat32,
  extractAudioVoiceActivityFromPcm16,
  fftInPlace,
  selectAutoSyncAnalysisWindow,
  type AutoSyncCueWindowItem,
} from './subtitle-autosync.ts';
import type { SubtitleCue } from './subtitles.ts';

function synthesizeDialoguePcm16(
  durationSeconds: number,
  speechSegments: ReadonlyArray<[number, number]>,
  sampleRate = AUTO_SYNC_SAMPLE_RATE
): Int16Array {
  const totalSamples = Math.floor(durationSeconds * sampleRate);
  const pcm = new Int16Array(totalSamples);
  // Deterministic low-level ambient noise + speech-band formant tones inside segments
  let seed = 1337;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };

  for (let i = 0; i < totalSamples; i += 1) {
    const t = i / sampleRate;
    let sample = nextRand() * 0.012;
    for (let s = 0; s < speechSegments.length; s += 1) {
      const [start, end] = speechSegments[s];
      if (t >= start && t <= end) {
        const envelope =
          0.65 + 0.35 * Math.sin(2 * Math.PI * 5.2 * (t - start));
        const speechTone =
          0.34 * Math.sin(2 * Math.PI * 520 * t) +
          0.22 * Math.sin(2 * Math.PI * 1180 * t) +
          0.12 * nextRand();
        sample += speechTone * envelope;
        break;
      }
    }
    const clamped = Math.max(-0.98, Math.min(0.98, sample));
    pcm[i] = Math.round(clamped * 32767);
  }
  return pcm;
}

test('fftInPlace round-trips a complex signal accurately', () => {
  const original = [1, -2.5, 3.25, 0.5, -1.75, 4, 0, -0.25];
  const re = Float64Array.from(original);
  const im = new Float64Array(original.length);

  fftInPlace(re, im, false);
  fftInPlace(re, im, true);

  for (let i = 0; i < original.length; i += 1) {
    assert.ok(
      Math.abs(re[i] - original[i]) < 1e-9,
      `index ${i}: expected ${original[i]}, got ${re[i]}`
    );
    assert.ok(Math.abs(im[i]) < 1e-9);
  }
});

test('extractAudioVoiceActivityFromPcm16 separates speech bursts from silence', () => {
  const pcm = synthesizeDialoguePcm16(12, [
    [2.0, 4.0],
    [7.0, 9.5],
  ]);
  const vad = extractAudioVoiceActivityFromPcm16(
    pcm,
    AUTO_SYNC_SAMPLE_RATE,
    AUTO_SYNC_FRAME_MS
  );
  assert.equal(vad.length, Math.floor((12 * 1000) / AUTO_SYNC_FRAME_MS));

  const frameAt = (sec: number) => Math.floor((sec * 1000) / AUTO_SYNC_FRAME_MS);
  assert.ok(vad[frameAt(0.8)] < 0.2, 'quiet interval should stay low');
  assert.ok(vad[frameAt(3.0)] > 0.7, 'active speech interval should stay high');
  assert.ok(vad[frameAt(5.5)] < 0.2, 'gap between lines should drop back down');
  assert.ok(vad[frameAt(8.2)] > 0.7, 'second speech burst should stay high');
});

test('computeSubtitleAutoSyncOffset recovers positive (+2.35s) and negative (-3.60s) subtitle shifts', () => {
  const baseCues: AutoSyncCueWindowItem[] = [
    { startSeconds: 10.0, endSeconds: 12.2, text: 'Wait up, Senjougahara!' },
    { startSeconds: 14.5, endSeconds: 16.0, text: 'Why are you running?' },
    { startSeconds: 19.2, endSeconds: 22.8, text: 'Hold up... Come to think of it...' },
    { startSeconds: 25.0, endSeconds: 26.7, text: 'That crab was heavy.' },
    { startSeconds: 31.4, endSeconds: 34.1, text: 'Oshino is waiting at the cram school.' },
    { startSeconds: 38.0, endSeconds: 40.5, text: 'Let us go right now.' },
    { startSeconds: 46.2, endSeconds: 49.0, text: 'Do not look back.' },
    { startSeconds: 52.5, endSeconds: 54.4, text: 'Understood.' },
  ];

  // Positive shift: speech happens 2.35s AFTER subtitle timestamp -> offsetSeconds ≈ +2.35s
  const posShift = 2.35;
  const posSpeech = baseCues.map(
    (c): [number, number] => [c.startSeconds + posShift, c.endSeconds + posShift]
  );
  const posVad = extractAudioVoiceActivityFromPcm16(
    synthesizeDialoguePcm16(70, posSpeech)
  );
  const posResult = computeSubtitleAutoSyncOffset({
    audioVad: posVad,
    cues: baseCues,
    windowStartSeconds: 0,
  });

  assert.equal(posResult.reliable, true);
  assert.ok(posResult.confidence >= 0.6, `expected strong confidence, got ${posResult.confidence}`);
  assert.ok(
    Math.abs(posResult.offsetSeconds - posShift) <= 0.1,
    `expected ~${posShift}s, got ${posResult.offsetSeconds}s`
  );

  // Negative shift: speech happens 3.60s BEFORE subtitle timestamp -> offsetSeconds ≈ -3.60s
  const negShift = -3.6;
  const negSpeech = baseCues.map(
    (c): [number, number] => [c.startSeconds + negShift, c.endSeconds + negShift]
  );
  const negVad = extractAudioVoiceActivityFromPcm16(
    synthesizeDialoguePcm16(70, negSpeech)
  );
  const negResult = computeSubtitleAutoSyncOffset({
    audioVad: negVad,
    cues: baseCues,
    windowStartSeconds: 0,
  });

  assert.equal(negResult.reliable, true);
  assert.ok(
    Math.abs(negResult.offsetSeconds - negShift) <= 0.1,
    `expected ~${negShift}s, got ${negResult.offsetSeconds}s`
  );
});

test('extractAudioVoiceActivityFromFloat32 works for local Web Audio decoding and rejects pure silence', () => {
  const sampleRate = 48000;
  const duration = 20;
  const samples = new Float32Array(sampleRate * duration);
  // Inject speech-like oscillation at [4s..7s] and [12s..15s]
  for (let i = 0; i < samples.length; i += 1) {
    const t = i / sampleRate;
    if ((t >= 4 && t <= 7) || (t >= 12 && t <= 15)) {
      samples[i] = 0.45 * Math.sin(2 * Math.PI * 640 * t);
    }
  }
  const vad = extractAudioVoiceActivityFromFloat32(samples, sampleRate);
  assert.ok(vad.length > 900);

  // Pure silence yields zero-energy unreliable auto-sync
  const silentVad = new Float64Array(1500);
  const cues: AutoSyncCueWindowItem[] = [
    { startSeconds: 5, endSeconds: 7, text: 'Hello' },
    { startSeconds: 11, endSeconds: 13, text: 'World' },
  ];
  const silentResult = computeSubtitleAutoSyncOffset({
    audioVad: silentVad,
    cues,
    windowStartSeconds: 0,
  });
  assert.equal(silentResult.reliable, false);
  assert.equal(silentResult.offsetSeconds, 0);
});

test('buildSubtitleSpeechActivity filters out pure musical symbols', () => {
  const { cuesInWindow } = buildSubtitleSpeechActivity(
    [
      { startSeconds: 1, endSeconds: 3, text: '♪ ♫ ♪' },
      { startSeconds: 5, endSeconds: 7, text: 'Actual spoken line.' },
    ],
    0,
    500,
    20
  );
  assert.equal(cuesInWindow, 1);
});

test('selectAutoSyncAnalysisWindow chooses a dialogue-dense window instead of an empty OP', () => {
  // Dialogue starts at 120s (after a 2-minute cold OP with no dialogue)
  const cues: AutoSyncCueWindowItem[] = Array.from({ length: 24 }, (_, idx) => ({
    startSeconds: 120 + idx * 4,
    endSeconds: 122 + idx * 4,
    text: `Dialogue line ${idx + 1}`,
  }));

  const win = selectAutoSyncAnalysisWindow(cues, 15, 1440, 90);
  assert.ok(
    win.startSeconds >= 100 && win.startSeconds <= 140,
    `expected window near dialogue start ~115s, got ${win.startSeconds}s`
  );
  assert.equal(win.durationSeconds, 90);
});

test('computeSnapToDialogueOffset aligns nearest spoken dialogue cue and ignores ASS signs', () => {
  const cues: SubtitleCue[] = [
    { id: 'c1', startSeconds: 10.0, endSeconds: 12.0, lines: ['First line'] },
    { id: 'sign1', startSeconds: 21.5, endSeconds: 25.0, lines: ['Emergency Exit'], isSign: true },
    { id: 'c2', startSeconds: 20.0, endSeconds: 22.5, lines: ['Second line'] },
    { id: 'c3', startSeconds: 35.0, endSeconds: 37.0, lines: ['Third line'] },
  ];

  // User hears "Second line" at t=21.75s — ignores closer sign at 21.5s and snaps to dialogue at 20.0s -> +1.75s
  const snapped = computeSnapToDialogueOffset(cues, 21.75, 0, 12);
  assert.equal(snapped, 1.75);

  // Far away from any cue (>12s) returns null
  assert.equal(computeSnapToDialogueOffset(cues, 95, 0, 12), null);
});

test('buildSubtitleSpeechActivity and computeSubtitleAutoSyncOffset ignore ASS wall signs and handle loud sustained BGM beds', () => {
  const dialogueCues: AutoSyncCueWindowItem[] = [
    { startSeconds: 8.0, endSeconds: 10.4, text: 'Hold on, Senjougahara.' },
    { startSeconds: 14.0, endSeconds: 16.5, text: 'Where are we going?' },
    { startSeconds: 21.0, endSeconds: 24.0, text: 'To the abandoned cram school.' },
    { startSeconds: 29.0, endSeconds: 31.2, text: 'Oshino is waiting inside.' },
    { startSeconds: 36.5, endSeconds: 39.0, text: 'Do not touch the posters.' },
    { startSeconds: 44.0, endSeconds: 46.5, text: 'Let us go.' },
  ];
  const heavySignFlood: AutoSyncCueWindowItem[] = Array.from({ length: 18 }, (_, i) => ({
    startSeconds: 3 + i * 2.5,
    endSeconds: 5 + i * 2.5,
    text: `Wall Sign ${i + 1}`,
    isSign: true,
  }));

  const { cuesInWindow } = buildSubtitleSpeechActivity(
    [...dialogueCues, ...heavySignFlood],
    0,
    2800,
    20
  );
  assert.equal(cuesInWindow, dialogueCues.length);

  // Synthesize speech shifted by +1.85s over a heavy sustained BGM soundtrack bed (amplitude 0.14)
  const shift = 1.85;
  const basePcm = synthesizeDialoguePcm16(
    58,
    dialogueCues.map((c): [number, number] => [c.startSeconds + shift, c.endSeconds + shift])
  );
  const bgmMixed = new Int16Array(basePcm.length);
  for (let i = 0; i < basePcm.length; i += 1) {
    const t = i / AUTO_SYNC_SAMPLE_RATE;
    // Continuous music bed rises in volume in the second half of the clip
    const bgmAmp = t > 25 ? 0.16 : 0.08;
    const bgm =
      bgmAmp * (0.6 * Math.sin(2 * Math.PI * 390 * t) + 0.4 * Math.sin(2 * Math.PI * 780 * t));
    const mixed = Math.max(-0.98, Math.min(0.98, basePcm[i] / 32768 + bgm));
    bgmMixed[i] = Math.round(mixed * 32767);
  }

  const vad = extractAudioVoiceActivityFromPcm16(bgmMixed);
  const res = computeSubtitleAutoSyncOffset({
    audioVad: vad,
    cues: [...dialogueCues, ...heavySignFlood],
    windowStartSeconds: 0,
  });

  assert.equal(res.reliable, true);
  assert.equal(res.cuesAnalyzed, dialogueCues.length);
  assert.ok(
    Math.abs(res.offsetSeconds - shift) <= 0.15,
    `expected ~${shift}s over BGM + signs, got ${res.offsetSeconds}s`
  );
});

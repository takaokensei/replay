import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assignClusterTranslationsToCues,
  buildGeminiSubtitleTranslationPrompt,
  buildSubtitleTmKey,
  packClustersForContextualLineBatch,
  packClustersForDelimiterBatch,
  parseContextualLineBatchTranslation,
  parseDelimiterPackedTranslation,
  resolveWithTimeout,
} from './subtitleTranslateRoutes.ts';
import {
  buildDriveAudioClipFfmpegArgs,
  buildDriveAutoSyncFfmpegArgs,
  buildDriveSubtitleFfmpegArgs,
  buildDriveTranscodeFfmpegArgs,
  parseFramecrcInitialOffsetSeconds,
} from './driveStreamRoutes.ts';
import { buildTranscodeStreamUrl } from '../src/lib/player-utils.ts';
import { stripLeadingStutterForMt } from '../src/lib/subtitle-translator.ts';

test('packClustersForDelimiterBatch encodes multi-speaker line breaks and respects chunk limits', () => {
  const chunks = packClustersForDelimiterBatch([
    { id: 0, text: '- Hey!\n- Wait up!' },
    { id: 1, text: 'Hold on, QZ0ZQ!' },
  ]);

  assert.equal(chunks.length, 1);
  assert.equal(chunks[0][0].text, '- Hey! QZBRZQ - Wait up!');
  assert.equal(chunks[0][1].text, 'Hold on, QZ0ZQ!');
});

test('parseDelimiterPackedTranslation recovers QZID, legacy <<<N>>>, and localized «N» cue IDs', () => {
  const raw = [
    'QZID0ZQ - Ei! QZBRZQ - Espera aí!',
    '<<< 1 >>> Espere, QZ0ZQ!',
    '«2» Mesmo que o Rei Demônio ataque, nós protegeremos a vila.',
    'QZID103ZQ Espere aí... Pensando bem...',
  ].join('\n\n');

  const parsed = parseDelimiterPackedTranslation(raw);
  assert.equal(parsed.get(0), '- Ei!\n- Espera aí!');
  assert.equal(parsed.get(1), 'Espere, QZ0ZQ!');
  assert.equal(
    parsed.get(2),
    'Mesmo que o Rei Demônio ataque, nós protegeremos a vila.'
  );
  assert.equal(parsed.get(103), 'Espere aí... Pensando bem...');
});

test('assignClusterTranslationsToCues strips leaked numeric cluster ID prefix without touching legitimate numbers', () => {
  const out = assignClusterTranslationsToCues(
    [
      {
        id: 103,
        cluster: {
          items: [{ index: 103, text: 'Hold up... Come to think of it...' }],
          mergedText: 'Hold up... Come to think of it...',
          weights: [33],
        },
        tokens: [],
      },
      {
        id: 104,
        cluster: {
          items: [{ index: 104, text: '104 yen is all I have.' }],
          mergedText: '104 yen is all I have.',
          weights: [22],
        },
        tokens: [],
      },
    ],
    new Map([
      [103, '103 Espere aí... Pensando bem...'],
      [104, '104 ienes é tudo o que tenho.'],
    ]),
    'pt-BR'
  );

  assert.equal(out.get(103), 'Espere aí... Pensando bem...');
  assert.equal(out.get(104), '104 ienes é tudo o que tenho.');
});

test('assignClusterTranslationsToCues never omits any cue index even when proportional split leaves empty tail', () => {
  const out = assignClusterTranslationsToCues(
    [
      {
        id: 0,
        cluster: {
          items: [
            { index: 10, text: 'Even if you run,' },
            { index: 11, text: 'now.' },
          ],
          mergedText: 'Even if you run, now.',
          weights: [16, 4],
        },
        tokens: [],
      },
    ],
    new Map([[0, 'Corra!']]),
    'pt-BR'
  );

  assert.equal(out.has(10), true);
  assert.equal(out.has(11), true);
  assert.ok((out.get(10) ?? '').length > 0);
  assert.ok((out.get(11) ?? '').length > 0);
});

test('buildDriveTranscodeFfmpegArgs uses -noaccurate_seek before -ss for keyframe copy and Blu-Ray safe probe size', () => {
  const copyArgs = buildDriveTranscodeFfmpegArgs({
    driveUrl: 'https://example.com/file.mkv',
    accessToken: 'tok_123',
    startSeconds: 95,
    audioStreamIndex: 1,
    compatMode: false,
    canCopyVideo: true,
  });

  const noAccIdx = copyArgs.indexOf('-noaccurate_seek');
  const ssIdx = copyArgs.indexOf('-ss');
  const inputIdx = copyArgs.indexOf('-i');
  assert.ok(noAccIdx > -1 && ssIdx > noAccIdx && inputIdx > ssIdx);
  assert.equal(copyArgs[copyArgs.indexOf('-probesize') + 1], '2M');
  assert.equal(copyArgs[copyArgs.indexOf('-analyzeduration') + 1], '1500000');
  assert.ok(copyArgs.includes('-start_at_zero'));
  assert.equal(copyArgs[copyArgs.indexOf('-c:v') + 1], 'copy');

  const reencodeArgs = buildDriveTranscodeFfmpegArgs({
    driveUrl: 'https://example.com/file.mkv',
    accessToken: 'tok_123',
    startSeconds: 95,
    audioStreamIndex: null,
    compatMode: true,
    canCopyVideo: false,
  });
  assert.equal(reencodeArgs.includes('-noaccurate_seek'), false);
  assert.equal(reencodeArgs[reencodeArgs.indexOf('-c:v') + 1], 'libx264');
});

test('buildTranscodeStreamUrl appends seekNonce cache-buster when positive integer is supplied', () => {
  assert.equal(
    buildTranscodeStreamUrl('/api/drive/transcode/abc', 95, 1, true, 3),
    '/api/drive/transcode/abc?start=95&audio=1&compat=1&r=3'
  );
  assert.equal(
    buildTranscodeStreamUrl('/api/drive/transcode/abc', 95, null, false, 0),
    '/api/drive/transcode/abc?start=95'
  );
});

test('buildDriveAutoSyncFfmpegArgs configures 300-3400Hz voice bandpass mono 8kHz PCM extraction', () => {
  const args = buildDriveAutoSyncFfmpegArgs({
    driveUrl: 'https://example.com/bakemonogatari.mkv',
    accessToken: 'tok_abc',
    windowStartSeconds: 120,
    windowDurationSeconds: 90,
    audioStreamIndex: 1,
  });

  assert.equal(args[args.indexOf('-ss') + 1], '120');
  assert.equal(args[args.indexOf('-t') + 1], '90');
  assert.equal(args[args.indexOf('-map') + 1], '0:1');
  assert.equal(args[args.indexOf('-af') + 1], 'highpass=f=300,lowpass=f=3400');
  assert.equal(args[args.indexOf('-ac') + 1], '1');
  assert.equal(args[args.indexOf('-ar') + 1], '8000');
  assert.equal(args[args.indexOf('-f') + 1], 's16le');
});

test('buildDriveSubtitleFfmpegArgs copies native ASS tracks without losing PlayRes or \\pos tags', () => {
  const assArgs = buildDriveSubtitleFfmpegArgs({
    driveUrl: 'https://example.com/bakemonogatari.mkv',
    accessToken: 'tok_abc',
    streamIndex: 2,
    startSeconds: 900,
    format: 'ass',
  });
  assert.equal(assArgs[assArgs.indexOf('-c:s') + 1], 'copy');
  assert.equal(assArgs[assArgs.indexOf('-f') + 1], 'ass');
  assert.ok(assArgs.includes('-copyts'));
  assert.equal(assArgs[assArgs.indexOf('-ss') + 1], '900');

  const vttArgs = buildDriveSubtitleFfmpegArgs({
    driveUrl: 'https://example.com/bakemonogatari.mkv',
    accessToken: 'tok_abc',
    streamIndex: 2,
    startSeconds: 0,
    format: 'webvtt',
  });
  assert.equal(vttArgs.includes('-c:s'), false);
  assert.equal(vttArgs[vttArgs.indexOf('-f') + 1], 'webvtt');
});

test('buildDriveTranscodeFfmpegArgs emits pipe:3 framecrc PTS telemetry on stream-copy seeks and parses offset accurately', () => {
  const copyArgs = buildDriveTranscodeFfmpegArgs({
    driveUrl: 'https://example.com/file.mkv',
    accessToken: 'tok_123',
    startSeconds: 95,
    audioStreamIndex: 1,
    compatMode: false,
    canCopyVideo: true,
    reportInitialPtsFd: 3,
  });
  assert.equal(copyArgs.includes('framecrc'), true);
  assert.equal(copyArgs.includes('pipe:3'), true);

  const sampleFramecrc = `#extradata 0:       47, 0x400c0fb4
#software: Lavf58.76.100
#tb 0: 1/1000
#media_type 0: video
0,      -3062,      -2979,       41,     5159, 0xbadb21fc
`;
  assert.equal(parseFramecrcInitialOffsetSeconds(sampleFramecrc), -2.979);
  assert.equal(parseFramecrcInitialOffsetSeconds('#tb 0: 1/1000\n'), null);
});

test('resolveWithTimeout returns value promptly and falls back to null when upstream stalls', async () => {
  const fast = await resolveWithTimeout(Promise.resolve('ok'), 200);
  assert.equal(fast, 'ok');

  const stalled = await resolveWithTimeout(
    new Promise<string>(() => {
      // intentionally never resolves
    }),
    60
  );
  assert.equal(stalled, null);
});

test('packClustersForContextualLineBatch and parseContextualLineBatchTranslation frame dialogue cleanly and reject line drift', () => {
  const chunk = [
    { id: 0, text: 'Get along?' },
    { id: 1, text: '- Hey! QZBRZQ - Wait up!' },
  ];
  const packed = packClustersForContextualLineBatch(
    chunk,
    ['I hope we can get along.'],
    ['Yeah, like normal classmates.']
  );

  assert.equal(packed.prefixCount, 1);
  assert.equal(packed.suffixCount, 1);
  assert.equal(packed.expectedLineCount, 4);
  assert.equal(
    packed.payloadText,
    'I hope we can get along.\nGet along?\n- Hey! QZBRZQ - Wait up!\nYeah, like normal classmates.'
  );

  const aligned = parseContextualLineBatchTranslation(
    'Espero que possamos nos dar bem.\nSe dar bem?\n- Ei! QZBRZQ - Espera aí!\nSim, como colegas normais.',
    chunk,
    packed.prefixCount,
    packed.suffixCount
  );
  assert.ok(aligned);
  assert.equal(aligned.get(0), 'Se dar bem?');
  assert.equal(aligned.get(1), '- Ei!\n- Espera aí!');

  // Line-count drift must return null so the route safely falls back to QZID delimiter mode
  const drifted = parseContextualLineBatchTranslation(
    'Espero que possamos nos dar bem.\nSe dar bem? - Ei!',
    chunk,
    packed.prefixCount,
    packed.suffixCount
  );
  assert.equal(drifted, null);
});

test('buildSubtitleTmKey separates smart vs fast modes and scopes short context-sensitive lines by previous cue', () => {
  const fastKey = buildSubtitleTmKey({
    normSourceLang: 'en',
    targetLang: 'pt-BR',
    mode: 'fast',
    cueText: 'Without going empty-handed, I cannot fight freely.',
  });
  const smartKey = buildSubtitleTmKey({
    normSourceLang: 'en',
    targetLang: 'pt-BR',
    mode: 'smart',
    cueText: 'Without going empty-handed, I cannot fight freely.',
  });
  assert.notEqual(fastKey, smartKey);

  // Ambiguous short cue with NO preceding dialogue bypasses global TM completely
  assert.equal(
    buildSubtitleTmKey({
      normSourceLang: 'en',
      targetLang: 'pt-BR',
      mode: 'smart',
      cueText: 'Get along?',
      previousSourceText: '',
    }),
    null
  );

  // With preceding context, different preceding lines yield distinct TM keys
  const ctxA = buildSubtitleTmKey({
    normSourceLang: 'en',
    targetLang: 'pt-BR',
    mode: 'smart',
    cueText: 'Get along?',
    previousSourceText: 'I hope we can get along.',
  });
  const ctxB = buildSubtitleTmKey({
    normSourceLang: 'en',
    targetLang: 'pt-BR',
    mode: 'smart',
    cueText: 'Get along?',
    previousSourceText: 'Do you two get along?',
  });
  assert.ok(ctxA && ctxB);
  assert.notEqual(ctxA, ctxB);
});

test('buildGeminiSubtitleTranslationPrompt includes previousContextSource, nextContext, and elliptical echo guidance', () => {
  const prompt = buildGeminiSubtitleTranslationPrompt({
    items: [{ index: 10, text: 'Get along?' }],
    sourceLang: 'EN',
    targetLang: 'pt-BR',
    animeTitle: 'Bakemonogatari',
    previousContext: ['Espero que possamos nos dar bem.'],
    previousContextSource: ['I hope we can get along.'],
    nextContext: ['Yeah, like normal classmates.'],
    glossary: ['Senjougahara'],
  });

  assert.match(prompt.systemInstruction, /Se dar bem\?/);
  assert.match(prompt.systemInstruction, /previousContextSource/);
  assert.match(prompt.systemInstruction, /nextContext/);
  assert.match(prompt.input, /I hope we can get along\./);
  assert.match(prompt.input, /Yeah, like normal classmates\./);
});

test('Stage 1 assignClusterTranslationsToCues localizes stripped leading stutter and repairs B-Mas mismatches', () => {
  const src = 'B-But then it says that he was taken in by this "master,"';
  const stripped = stripLeadingStutterForMt(src);
  const out = assignClusterTranslationsToCues(
    [
      {
        id: 0,
        cluster: {
          items: [{ index: 5, text: src }],
          mergedText: src,
          weights: [src.length],
        },
        tokens: [],
        leadingStutter: stripped.stutter,
      },
    ],
    new Map([[0, 'Mas aí diz que ele foi acolhido por esse "mestre",']]),
    'pt-BR'
  );
  assert.equal(out.get(5), 'M-Mas aí diz que ele foi acolhido por esse "mestre",');
});

test('Stage 2+3 buildSubtitleTmKey scopes by speaker, speakerGender, and audioAssisted mode', () => {
  const femaleKey = buildSubtitleTmKey({
    normSourceLang: 'en',
    targetLang: 'pt-BR',
    mode: 'smart',
    cueText: 'Thank you.',
    previousSourceText: 'Here is your umbrella.',
    speaker: 'Senjougahara',
    speakerGender: 'female',
  });
  const maleKey = buildSubtitleTmKey({
    normSourceLang: 'en',
    targetLang: 'pt-BR',
    mode: 'smart',
    cueText: 'Thank you.',
    previousSourceText: 'Here is your umbrella.',
    speaker: 'Araragi',
    speakerGender: 'male',
  });
  const audioFemaleKey = buildSubtitleTmKey({
    normSourceLang: 'en',
    targetLang: 'pt-BR',
    mode: 'smart',
    cueText: 'Thank you.',
    previousSourceText: 'Here is your umbrella.',
    speaker: 'Senjougahara',
    speakerGender: 'female',
    audioAssisted: true,
  });

  assert.ok(femaleKey && maleKey && audioFemaleKey);
  assert.notEqual(femaleKey, maleKey);
  assert.notEqual(femaleKey, audioFemaleKey);
});

test('Stage 2+3 buildGeminiSubtitleTranslationPrompt injects storyContext cast genders, stutter rules, and relative audio clip offsets', () => {
  const prompt = buildGeminiSubtitleTranslationPrompt({
    items: [
      {
        index: 0,
        text: 'Thank you.',
        startSeconds: 61.5,
        endSeconds: 63.0,
        speaker: 'Senjougahara',
        speakerGender: 'female',
      },
    ],
    sourceLang: 'EN',
    targetLang: 'pt-BR',
    animeTitle: 'Bakemonogatari',
    previousContext: ['[Araragi (M)]: Aqui está.'],
    previousContextSource: ['Here you go.'],
    glossary: ['Senjougahara'],
    storyContext: {
      synopsis: 'Koyomi Araragi helps classmates afflicted by oddities.',
      cast: [
        { name: 'Hitagi Senjougahara', gender: 'female', role: 'main', aliases: ['Senjougahara'] },
        { name: 'Koyomi Araragi', gender: 'male', role: 'main', aliases: ['Araragi'] },
      ],
    },
    audioClip: { startSeconds: 60.0, durationSeconds: 12.0 },
  });

  assert.match(prompt.systemInstruction, /Obrigada/);
  assert.match(prompt.systemInstruction, /você está perdida/);
  assert.match(prompt.systemInstruction, /`spk`/);
  assert.match(prompt.systemInstruction, /`to`/);
  assert.match(prompt.systemInstruction, /cafonice/);
  assert.match(prompt.systemInstruction, /M-Mas/);
  assert.match(prompt.systemInstruction, /clipStart\/clipEnd/);
  assert.match(prompt.input, /Hitagi Senjougahara/);
  assert.match(prompt.input, /"speakerGender":"female"/);
  assert.match(prompt.input, /"clipStart":1\.5/);
  assert.match(prompt.input, /"clipEnd":3/);
});

test('Stage 3 buildDriveAudioClipFfmpegArgs enforces 16kHz mono 32kbps MP3 and clamps duration & indices safely', () => {
  const args = buildDriveAudioClipFfmpegArgs({
    driveUrl: 'https://www.googleapis.com/drive/v3/files/abc12345?alt=media',
    accessToken: 'tok_xyz',
    startSeconds: 61.24,
    durationSeconds: 999,
    audioStreamIndex: 1,
  });

  assert.equal(args[args.indexOf('-ss') + 1], '61.2');
  assert.equal(args[args.indexOf('-t') + 1], '34');
  assert.equal(args[args.indexOf('-map') + 1], '0:1');
  assert.equal(args[args.indexOf('-c:a') + 1], 'libmp3lame');
  assert.equal(args[args.indexOf('-ac') + 1], '1');
  assert.equal(args[args.indexOf('-ar') + 1], '16000');
  assert.equal(args[args.indexOf('-b:a') + 1], '32k');
  assert.equal(args[args.indexOf('-f') + 1], 'mp3');

  // Out-of-range audioStreamIndex falls back to default audio stream 0:a:0? and minimum duration 4s
  const fallbackArgs = buildDriveAudioClipFfmpegArgs({
    driveUrl: 'https://www.googleapis.com/drive/v3/files/abc12345?alt=media',
    accessToken: 'tok_xyz',
    startSeconds: -10,
    durationSeconds: 1,
    audioStreamIndex: 999,
  });
  assert.equal(fallbackArgs.includes('-ss'), false);
  assert.equal(fallbackArgs[fallbackArgs.indexOf('-t') + 1], '4');
  assert.equal(fallbackArgs[fallbackArgs.indexOf('-map') + 1], '0:a:0?');
});

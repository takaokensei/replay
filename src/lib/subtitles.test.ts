import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_SUBTITLE_CUES,
  MAX_SUBTITLE_FILE_BYTES,
  decodeSubtitleBytes,
  findActiveSubtitleCues,
  getAssAlignmentLayout,
  getSubtitleCueKey,
  getSubtitleCueListSignature,
  isRawAssDrawingPath,
  mergeSubtitleCueLists,
  parseAssToCues,
  parseSubtitlesToCues,
  parseVttTimestamp,
  partitionActiveSubtitleCues,
  pickSubtitleOption,
  sanitizeAssSpeakerName,
  sanitizeSubtitleLine,
  sliceCompleteSubtitleChunk,
  validateExternalSubtitleFile,
} from './subtitles.ts';

test('parseVttTimestamp parses MM:SS.mmm and HH:MM:SS.mmm timestamps cleanly', () => {
  assert.equal(parseVttTimestamp('00:01:02.500'), 62.5);
  assert.equal(parseVttTimestamp('02:15,250'), 135.25);
  assert.equal(parseVttTimestamp('invalid'), null);
});

test('sanitizeSubtitleLine strips ASS override tags and HTML cleanly', () => {
  assert.equal(
    sanitizeSubtitleLine('{\\an8}<i>Hello &amp; welcome</i>'),
    'Hello & welcome'
  );
});

test('parseSubtitlesToCues parses SRT and WebVTT blocks and applies sync offset', () => {
  const srt = `1
00:00:01,000 --> 00:00:04,500
Line one
<i>Line two</i>

2
00:00:06,000 --> 00:00:09,000
Second cue`;

  const cues = parseSubtitlesToCues(srt);
  assert.equal(cues.length, 2);
  assert.deepEqual(cues[0].lines, ['Line one', 'Line two']);
  assert.equal(cues[0].startSeconds, 1);
  assert.equal(cues[0].endSeconds, 4.5);

  assert.equal(findActiveSubtitleCues(cues, 2.5, 0).length, 1);
  assert.equal(findActiveSubtitleCues(cues, 5.0, 0).length, 0);

  // Positive +1.5s offset delays cue 1 to [2.5s .. 6.0s]
  assert.equal(findActiveSubtitleCues(cues, 5.0, 1.5).length, 1);
  assert.equal(findActiveSubtitleCues(cues, 1.5, 1.5).length, 0);

  // Negative -1.0s offset advances cue 2 to [5.0s .. 8.0s]
  assert.equal(findActiveSubtitleCues(cues, 5.5, -1.0)[0]?.lines[0], 'Second cue');
});

test('parseSubtitlesToCues parses ASS/SSA fansub Dialogue lines, PlayRes positioning, styles, and filters symbol/drawing artifacts', () => {
  const ass = `[Script Info]
Title: Bakemonogatari Ep 01
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,54,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,0,2,10,10,20,1
Style: Signs,Helvetica,44,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,0,5,10,10,20,1
Style: BoxGlyph,Wingdings,44,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,0,5,10,10,20,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:02.50,0:00:06.25,Default,,0,0,0,,{\\an8\\i1}Senjougahara, hello!\\NWatch your step.
Dialogue: 0,0:00:08.00,0:00:10.00,Signs,,0,0,0,,{\\p1}m 0 0 l 100 0 100 100{\\p0}
Dialogue: 0,0:00:08.00,0:00:10.00,BoxGlyph,,0,0,0,,{\\pos(960,540)}A
Dialogue: 0,0:00:08.00,0:00:10.00,Signs,,0,0,0,,{\\pos(960,540)\\fnWebdings}n
Dialogue: 0,0:00:08.00,0:00:10.00,Signs,,0,0,0,,{\\pos(960,540)}A
Dialogue: 0,0:00:08.00,0:00:10.00,Signs,,0,0,0,,{\\alpha&HFF&\\pos(500,500)}Hidden layer
Dialogue: 0,0:00:10.00,0:00:14.00,Signs,,0,0,0,,{\\pos(1440,270)}Emergency Exit
Dialogue: 0,0:00:10.00,0:00:14.00,Signs,,0,0,0,,{\\move(384,540,576,540)}Do Not Enter
Dialogue: 0,0:00:12.10,0:00:15.40,Default,,0,0,0,,Second line, with a comma inside.`;

  const cues = parseSubtitlesToCues(ass);
  assert.equal(cues.length, 4);

  // Cue 0: top-aligned dialogue
  assert.equal(cues[0].startSeconds, 2.5);
  assert.equal(cues[0].alignment, 8);
  assert.equal(cues[0].isSign, undefined);
  assert.deepEqual(cues[0].lines, ['Senjougahara, hello!', 'Watch your step.']);

  // Cue 1: positioned sign at (75%, 25%) with style alignment 5
  assert.equal(cues[1].lines[0], 'Emergency Exit');
  assert.equal(cues[1].posXPercent, 75);
  assert.equal(cues[1].posYPercent, 25);
  assert.equal(cues[1].alignment, 5);
  assert.equal(cues[1].isSign, true);

  // Cue 2: moving sign anchored at midpoint ((384+576)/2 / 1920 = 25%, 50%)
  assert.equal(cues[2].lines[0], 'Do Not Enter');
  assert.equal(cues[2].posXPercent, 25);
  assert.equal(cues[2].posYPercent, 50);
  assert.equal(cues[2].isSign, true);

  // Cue 3: standard bottom dialogue
  assert.deepEqual(cues[3].lines, ['Second line, with a comma inside.']);
  assert.equal(cues[3].isSign, undefined);
  assert.equal(cues[3].posXPercent, undefined);
});

test('partitionActiveSubtitleCues separates positioned signs, top notes, and bottom dialogue while collapsing multi-layer duplicates', () => {
  const active = [
    {
      id: 's1-blur',
      startSeconds: 10,
      endSeconds: 14,
      lines: ['Emergency Exit'],
      posXPercent: 75,
      posYPercent: 25,
      alignment: 5 as const,
      isSign: true,
    },
    {
      id: 's1-fill',
      startSeconds: 10,
      endSeconds: 14,
      lines: ['Emergency Exit'],
      posXPercent: 75.5,
      posYPercent: 25.2,
      alignment: 5 as const,
      isSign: true,
    },
    {
      id: 'top1',
      startSeconds: 10,
      endSeconds: 14,
      lines: ['TL Note: Cram school'],
      alignment: 8 as const,
      isSign: true,
    },
    {
      id: 'dlg1',
      startSeconds: 10,
      endSeconds: 14,
      lines: ['I will protect it. Hand it over.'],
    },
  ];

  const partitioned = partitionActiveSubtitleCues(active);
  assert.equal(partitioned.positioned.length, 1);
  assert.equal(partitioned.positioned[0].leftPercent, 75);
  assert.equal(partitioned.positioned[0].transform, 'translate(-50%, -50%)');
  assert.equal(partitioned.top.length, 1);
  assert.equal(partitioned.top[0].id, 'top1');
  assert.equal(partitioned.bottom.length, 1);
  assert.equal(partitioned.bottom[0].id, 'dlg1');

  assert.deepEqual(getAssAlignmentLayout(7), {
    transform: 'translate(0%, 0%)',
    textAlign: 'left',
  });
  assert.deepEqual(getAssAlignmentLayout(3), {
    transform: 'translate(-100%, -100%)',
    textAlign: 'right',
  });
});

test('mergeSubtitleCueLists merges playhead-first cues with full backfill and preserves distinct sign positions', () => {
  const playheadWindow = [
    { id: 'w0', startSeconds: 948.02, endSeconds: 951.0, lines: ['What happened to you?'] },
    { id: 'w1', startSeconds: 952.5, endSeconds: 955.0, lines: ['Nothing much.'] },
  ];
  const fullBackfill = [
    { id: 'f0', startSeconds: 5.0, endSeconds: 8.0, lines: ['Opening line.'] },
    { id: 'f1', startSeconds: 948.0, endSeconds: 951.0, lines: ['What happened to you?'] },
    { id: 'f2', startSeconds: 952.53, endSeconds: 955.0, lines: ['Nothing much.'] },
    { id: 'f3', startSeconds: 1200.0, endSeconds: 1203.0, lines: ['Ending line.'] },
    { id: 's-left', startSeconds: 1000.0, endSeconds: 1004.0, lines: ['Keep Out'], posXPercent: 20, posYPercent: 30, isSign: true },
    { id: 's-right', startSeconds: 1000.0, endSeconds: 1004.0, lines: ['Keep Out'], posXPercent: 80, posYPercent: 30, isSign: true },
  ];

  const merged = mergeSubtitleCueLists(playheadWindow, fullBackfill);
  assert.equal(merged.length, 6);
  assert.equal(merged.filter((c) => c.lines[0] === 'Keep Out').length, 2);
  assert.equal(merged[1].id, 'f1');
  assert.equal(getSubtitleCueKey(playheadWindow[0]), getSubtitleCueKey(fullBackfill[1]));
});

test('validateExternalSubtitleFile rejects unsupported extensions, empty files, and oversized files', () => {
  assert.deepEqual(
    validateExternalSubtitleFile({ name: 'episode01.srt', size: 12_400 }),
    { ok: true }
  );
  assert.deepEqual(
    validateExternalSubtitleFile({ name: 'Episode02.ASS', size: MAX_SUBTITLE_FILE_BYTES }),
    { ok: true }
  );
  assert.deepEqual(
    validateExternalSubtitleFile({ name: 'video.mkv', size: 12_400 }),
    { ok: false, reason: 'invalid_extension' }
  );
  assert.deepEqual(
    validateExternalSubtitleFile({ name: 'payload.svg', size: 512 }),
    { ok: false, reason: 'invalid_extension' }
  );
  assert.deepEqual(
    validateExternalSubtitleFile({ name: 'empty.vtt', size: 0 }),
    { ok: false, reason: 'empty' }
  );
  assert.deepEqual(
    validateExternalSubtitleFile({
      name: 'huge.ass',
      size: MAX_SUBTITLE_FILE_BYTES + 1,
    }),
    { ok: false, reason: 'too_large' }
  );
});

test('parseSubtitlesToCues enforces MAX_SUBTITLE_CUES cap for both SRT and ASS payloads', () => {
  const srtBlocks: string[] = [];
  for (let i = 0; i < MAX_SUBTITLE_CUES + 100; i += 1) {
    const startSec = i;
    const endSec = i + 0.5;
    const fmt = (s: number) => {
      const hrs = String(Math.floor(s / 3600)).padStart(2, '0');
      const mins = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
      const secs = String(Math.floor(s % 60)).padStart(2, '0');
      const ms = String(Math.round((s % 1) * 1000)).padStart(3, '0');
      return `${hrs}:${mins}:${secs},${ms}`;
    };
    srtBlocks.push(`${i + 1}\n${fmt(startSec)} --> ${fmt(endSec)}\nLine ${i}`);
  }
  const srtCues = parseSubtitlesToCues(srtBlocks.join('\n\n'));
  assert.equal(srtCues.length, MAX_SUBTITLE_CUES);

  const assLines = [
    '[Script Info]',
    'ScriptType: v4.00+',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
  for (let i = 0; i < MAX_SUBTITLE_CUES + 50; i += 1) {
    const mins = String(Math.floor(i / 60) % 60).padStart(2, '0');
    const hrs = Math.floor(i / 3600);
    const secs = String(i % 60).padStart(2, '0');
    assLines.push(
      `Dialogue: 0,${hrs}:${mins}:${secs}.00,${hrs}:${mins}:${secs}.50,Default,,0,0,0,,Cue ${i}`
    );
  }
  const assCues = parseSubtitlesToCues(assLines.join('\n'));
  assert.equal(assCues.length, MAX_SUBTITLE_CUES);
});

test('parseSubtitlesToCues extracts ASS Name/Actor speaker metadata, filters generic placeholders, and preserves speaker across merges', () => {
  assert.equal(sanitizeAssSpeakerName('Senjougahara'), 'Senjougahara');
  assert.equal(sanitizeAssSpeakerName('Hitagi Senjougahara'), 'Hitagi Senjougahara');
  assert.equal(sanitizeAssSpeakerName('Default'), undefined);
  assert.equal(sanitizeAssSpeakerName('Signs'), undefined);
  assert.equal(sanitizeAssSpeakerName('Top'), undefined);
  assert.equal(sanitizeAssSpeakerName('SFX'), undefined);
  assert.equal(sanitizeAssSpeakerName(''), undefined);

  const ass = `[Script Info]
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080

[Events]
Format: Layer, Start, End, Style, Actor, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:01.00,0:00:03.00,Default,Senjougahara,0,0,0,,Thank you.
Dialogue: 0,0:00:04.00,0:00:06.00,Default,Araragi,0,0,0,,No problem.
Dialogue: 0,0:00:07.00,0:00:09.00,Default,Default,0,0,0,,Generic narrator line.
Dialogue: 0,0:00:10.00,0:00:12.00,Signs,SignTitle,0,0,0,,{\\pos(960,120)}Chapter 1`;

  const cues = parseSubtitlesToCues(ass);
  assert.equal(cues.length, 4);
  assert.equal(cues[0].speaker, 'Senjougahara');
  assert.equal(cues[1].speaker, 'Araragi');
  assert.equal(cues[2].speaker, undefined);
  // Signs should not receive a speaker tag
  assert.equal(cues[3].isSign, true);
  assert.equal(cues[3].speaker, undefined);

  // Merging an incoming replacement cue without speaker preserves the existing speaker
  const merged = mergeSubtitleCueLists(
    [{ id: 'a0', startSeconds: 1.0, endSeconds: 3.0, lines: ['Thank you.'], speaker: 'Senjougahara' }],
    [{ id: 'b0', startSeconds: 1.02, endSeconds: 3.0, lines: ['Thank you.'] }]
  );
  assert.equal(merged.length, 1);
  assert.equal(merged[0].speaker, 'Senjougahara');
});

test('findActiveSubtitleCues uses half-open [start, end) intervals and getSubtitleCueListSignature detects changes', () => {
  const cues = [
    { id: 'c1', startSeconds: 10.0, endSeconds: 12.0, lines: ['First line.'] },
    { id: 'c2', startSeconds: 12.0, endSeconds: 14.0, lines: ['Second line.'] },
  ];

  // Immediately before boundary: only c1
  assert.deepEqual(
    findActiveSubtitleCues(cues, 11.999, 0).map((c) => c.id),
    ['c1']
  );
  // At exact boundary 12.0: c1 has exited and only c2 is active (zero end-of-line overhang)
  assert.deepEqual(
    findActiveSubtitleCues(cues, 12.0, 0).map((c) => c.id),
    ['c2']
  );
  // At exact end of c2 (14.0): cue exits cleanly
  assert.equal(findActiveSubtitleCues(cues, 14.0, 0).length, 0);

  // Cue list signature detects entry, translation change, and exit
  const sigEmpty = getSubtitleCueListSignature([]);
  const sigEn = getSubtitleCueListSignature([cues[0]]);
  const sigPt = getSubtitleCueListSignature([{ ...cues[0], lines: ['Primeira fala.'] }]);
  assert.equal(sigEmpty, '');
  assert.notEqual(sigEn, sigEmpty);
  assert.notEqual(sigEn, sigPt);
  assert.equal(sigEn, getSubtitleCueListSignature([{ ...cues[0] }]));
});

test('findActiveSubtitleCues indexed binary search matches linear scan on dense overlapping ASS tracks and handles unsorted input safely', () => {
  // Build 120 sorted cues including a long-spanning sign (0..90s) and overlapping dialogue
  const denseCues = Array.from({ length: 120 }, (_, i) => ({
    id: `c-${i}`,
    startSeconds: i * 1.5,
    endSeconds: i === 2 ? 90 : i * 1.5 + (i % 7 === 0 ? 6.5 : 2.0),
    lines: [`Line ${i}`],
  }));

  const naiveScan = (t: number, offset = 0) => {
    const adj = t - offset;
    if (adj < 0) return [];
    return denseCues.filter((c) => adj >= c.startSeconds && adj < c.endSeconds).map((c) => c.id);
  };

  for (const probe of [0, 1.5, 3.0, 10.5, 45.2, 89.99, 90.0, 179.9, 250.0]) {
    assert.deepEqual(
      findActiveSubtitleCues(denseCues, probe, 0).map((c) => c.id),
      naiveScan(probe, 0),
      `Mismatch at t=${probe}`
    );
  }

  // Positive/negative subtitle sync offsets preserve exact order & boundaries
  assert.deepEqual(
    findActiveSubtitleCues(denseCues, 20.0, 2.5).map((c) => c.id),
    naiveScan(20.0, 2.5)
  );
  assert.deepEqual(
    findActiveSubtitleCues(denseCues, 20.0, -1.5).map((c) => c.id),
    naiveScan(20.0, -1.5)
  );

  // Unsorted array (>16 cues) falls back safely and still finds all active cues
  const unsorted = [...denseCues.slice(0, 25)].reverse();
  const unsortedIds = findActiveSubtitleCues(unsorted, 10.5, 0)
    .map((c) => c.id)
    .sort();
  assert.deepEqual(unsortedIds, naiveScan(10.5, 0).sort());
});

test('isRawAssDrawingPath detects ASS vector commands in linear time without backtracking on adversarial payloads', () => {
  assert.equal(isRawAssDrawingPath('m 0 0 l 100 0 100 100'), true);
  assert.equal(isRawAssDrawingPath('M 12.5 -4.2 b 10 20 30 40 50 60 c'), true);
  assert.equal(isRawAssDrawingPath('m 0 0 l 10 10 m 20 20 l 30 30'), true);
  assert.equal(isRawAssDrawingPath('Maybe later, let us meet at 10.'), false);
  assert.equal(isRawAssDrawingPath('m 0 0'), false);
  assert.equal(isRawAssDrawingPath('m 0 0 l'), false);
  assert.equal(isRawAssDrawingPath('m 0 0 l 10 20 !'), false);

  // Formerly caused >10s exponential backtracking at n=18; must complete in milliseconds at n=2500
  const adversarial = 'm 0 0' + ' l 1  '.repeat(2500) + '!';
  const startedAt = performance.now();
  assert.equal(isRawAssDrawingPath(adversarial), false);
  const elapsedMs = performance.now() - startedAt;
  assert.ok(elapsedMs < 100, `Expected linear-time evaluation (<100ms), took ${elapsedMs.toFixed(2)}ms`);

  const assPayload = `[Script Info]
ScriptType: v4.00+
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,m 0 0 l 100 0 100 100
Dialogue: 0,0:00:04.00,0:00:06.00,Default,,0,0,0,,${adversarial}`;
  const parsed = parseAssToCues(assPayload);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].lines[0], adversarial);
});

test('sliceCompleteSubtitleChunk defers incomplete trailing ASS lines and WebVTT blocks until terminated', () => {
  const assChunk1 = `[Script Info]
ScriptType: v4.00+

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:40.00,0:00:43.00,Default,,0,0,0,,First complete line.
Dialogue: 0,0:00:44.41,0:00:47.00,Default,,0,0,0,,Hello, Ara`;

  const assChunk2 = `${assChunk1}ragi!\n`;

  const partialSlice = sliceCompleteSubtitleChunk(assChunk1);
  const cuesPartial = parseSubtitlesToCues(partialSlice);
  assert.equal(cuesPartial.length, 1);
  assert.deepEqual(cuesPartial[0].lines, ['First complete line.']);

  const cuesComplete = parseSubtitlesToCues(sliceCompleteSubtitleChunk(assChunk2));
  assert.equal(cuesComplete.length, 2);
  assert.deepEqual(cuesComplete[1].lines, ['Hello, Araragi!']);

  // Merging chunk 1 and chunk 2 must never leave a truncated ghost cue or duplicate ID
  const mergedProgressive = mergeSubtitleCueLists(cuesPartial, cuesComplete);
  assert.equal(mergedProgressive.length, 2);
  assert.deepEqual(
    mergedProgressive.map((c) => c.lines[0]),
    ['First complete line.', 'Hello, Araragi!']
  );

  // WebVTT mid-block chunk waits until blank line separates blocks
  const vttPartial = `WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nComplete cue.\n\n00:00:04.000 --> 00:00:06.000\nHalf-arrived`;
  const vttCuesPartial = parseSubtitlesToCues(sliceCompleteSubtitleChunk(vttPartial));
  assert.equal(vttCuesPartial.length, 1);
  assert.deepEqual(vttCuesPartial[0].lines, ['Complete cue.']);
});

test('mergeSubtitleCueLists guarantees strictly unique cue IDs when distinct cues collide on line index and timestamp', () => {
  // Exact collision scenario from error report: two distinct active cues sharing id "ass-68-44410"
  const windowA = [
    {
      id: 'ass-68-44410',
      startSeconds: 44.41,
      endSeconds: 47.0,
      lines: ['Namishiro Park'],
      posXPercent: 62,
      posYPercent: 28,
      isSign: true,
    },
  ];
  const windowB = [
    {
      id: 'ass-68-44410',
      startSeconds: 44.41,
      endSeconds: 47.2,
      lines: ['Are you lost?'],
    },
    {
      id: 'ass-68-44410',
      startSeconds: 44.41,
      endSeconds: 46.8,
      lines: ['Chapter 3'],
      alignment: 8 as const,
    },
  ];

  const merged = mergeSubtitleCueLists(windowA, windowB);
  assert.equal(merged.length, 3);
  const ids = merged.map((c) => c.id);
  assert.equal(new Set(ids).size, 3, `Expected 3 unique IDs, got: ${ids.join(', ')}`);
  assert.equal(ids[0], 'ass-68-44410');

  // Empty-existing fast path must also disambiguate duplicate IDs
  const singlePass = mergeSubtitleCueLists([], windowB);
  assert.equal(singlePass.length, 2);
  assert.equal(new Set(singlePass.map((c) => c.id)).size, 2);
});




test('indented blank lines separate SRT and streamed WebVTT without leaking timestamps', () => {
  const first = '1\r\n00:00:01,000 --> 00:00:03,000\r\nOlá\r\n  \t\r\n';
  const second = '2\r\n00:00:04,000 --> 00:00:06,000\r\n日本語';
  const srt = parseSubtitlesToCues(first + second);
  assert.deepEqual(srt.map(cue => cue.lines), [['Olá'], ['日本語']]);
  const vtt = 'WEBVTT\n \n' + (first + second).replaceAll(',', '.');
  const complete = parseSubtitlesToCues(sliceCompleteSubtitleChunk(vtt));
  assert.deepEqual(complete.map(cue => cue.lines), [['Olá']]);
  assert.equal(parseSubtitlesToCues(vtt)[1].startSeconds, 4);
});

test('decodeSubtitleBytes reads UTF-8, UTF-16, Windows-1252 and Shift_JIS files', () => {
  const text = '1\n00:00:01,000 --> 00:00:03,000\nCoração, ação e “avó”\n';
  const utf16 = Buffer.from(text, 'utf16le');
  const cp1252 = Buffer.from(
    text.replace('“', '\x93').replace('”', '\x94'),
    'latin1'
  );
  assert.equal(decodeSubtitleBytes(Buffer.from(text)), text);
  assert.equal(decodeSubtitleBytes(utf16), text);
  assert.equal(decodeSubtitleBytes(Buffer.concat([Buffer.from([0xff, 0xfe]), utf16])), text);
  assert.equal(
    decodeSubtitleBytes(Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(utf16).swap16()])),
    text
  );
  assert.equal(decodeSubtitleBytes(cp1252), text);
  // "こんにちは" in Shift_JIS
  const sjis = Buffer.from('82b182f182c982bf82cd', 'hex');
  assert.equal(decodeSubtitleBytes(sjis), 'こんにちは');
});

test('pickSubtitleOption prefers a complete track over signs and forced ones', () => {
  const pick = (options: Parameters<typeof pickSubtitleOption>[0], tokens = ['por', 'eng']) =>
    pickSubtitleOption(options, tokens)?.label;
  const signs = { label: 'English · Signs & Songs', language: 'eng' };
  const full = { label: 'English · Full Subtitles', language: 'eng', isDefault: true };
  const forced = { label: 'Português', language: 'por', isForced: true };

  assert.equal(pick([signs, full]), full.label);
  assert.equal(pick([forced, full]), full.label);
  assert.equal(pick([signs]), signs.label);
  assert.equal(pick([]), undefined);
  assert.equal(
    pick([signs, { label: 'English · Dialogue, Signs & Songs', language: 'eng' }]),
    'English · Dialogue, Signs & Songs'
  );
  // Language order wins over the default flag.
  assert.equal(pick([full, { label: 'Português (SRT)', language: 'por' }]), 'Português (SRT)');
  // "en" is not inside "Legendas", nor "pt" inside "Captions".
  assert.equal(pick([{ label: 'Legendas' }, { label: 'Track 2', language: 'eng' }], ['en']), 'Track 2');
});

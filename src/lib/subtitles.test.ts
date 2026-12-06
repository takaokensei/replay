import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findActiveSubtitleCues,
  parseSubtitlesToCues,
  parseVttTimestamp,
  sanitizeSubtitleLine,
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

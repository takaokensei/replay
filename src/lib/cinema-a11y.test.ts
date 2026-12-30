import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeEpisodeResumeMetrics,
  computeVolumeSliderKeyTarget,
  formatCinemaLiveAnnouncement,
  formatEpisodePlayingNowLabel,
  formatSkipChapterLabel,
} from './cinema-a11y';

test('formatCinemaLiveAnnouncement prioritizes hold-speed, HUD feedback, seek burst, and fallback notices cleanly', () => {
  assert.equal(formatCinemaLiveAnnouncement({}), '');
  assert.equal(
    formatCinemaLiveAnnouncement({
      holdSpeedActive: true,
      holdSpeedLabel: '2×',
      hudLabel: 'Volume 80%',
    }),
    '2×'
  );
  assert.equal(
    formatCinemaLiveAnnouncement({
      hudLabel: '  Legendas: Português  ',
      seekBurstDelta: 10,
    }),
    'Legendas: Português'
  );
  assert.equal(
    formatCinemaLiveAnnouncement({ seekBurstDelta: 10 }),
    '+10s'
  );
  assert.equal(
    formatCinemaLiveAnnouncement({ seekBurstDelta: -20 }),
    '-20s'
  );
  assert.equal(
    formatCinemaLiveAnnouncement({ fallbackNotice: 'Conversão ao vivo ativada' }),
    'Conversão ao vivo ativada'
  );
});

test('computeVolumeSliderKeyTarget supports arrows, PageUp/PageDown, Home/End, and bounds [0, 1]', () => {
  assert.equal(computeVolumeSliderKeyTarget('ArrowUp', 0.5), 0.55);
  assert.equal(computeVolumeSliderKeyTarget('ArrowRight', 0.98), 1);
  assert.equal(computeVolumeSliderKeyTarget('ArrowDown', 0.5), 0.45);
  assert.equal(computeVolumeSliderKeyTarget('ArrowLeft', 0.02), 0);
  assert.equal(computeVolumeSliderKeyTarget('PageUp', 0.5), 0.6);
  assert.equal(computeVolumeSliderKeyTarget('PageDown', 0.5), 0.4);
  assert.equal(computeVolumeSliderKeyTarget('Home', 0.7), 0);
  assert.equal(computeVolumeSliderKeyTarget('End', 0.2), 1);
  assert.equal(computeVolumeSliderKeyTarget('Enter', 0.5), null);
});

test('formatSkipChapterLabel and formatEpisodePlayingNowLabel localize intro/outro/recap and playing-now cleanly across locales', () => {
  assert.equal(formatSkipChapterLabel('intro', 'pt-BR', 'Skip'), 'Pular abertura (OP)');
  assert.equal(formatSkipChapterLabel('outro', 'en', 'Skip'), 'Skip Ending (ED)');
  assert.equal(formatSkipChapterLabel('recap', 'ja', 'Skip'), 'あらすじをスキップ');
  assert.equal(formatSkipChapterLabel(undefined, 'en', 'Skip Intro'), 'Skip Intro');

  assert.equal(formatEpisodePlayingNowLabel('pt-BR'), 'Reproduzindo agora');
  assert.equal(formatEpisodePlayingNowLabel('ja'), '再生中');
  assert.equal(formatEpisodePlayingNowLabel('en'), 'Playing now');
});

test('computeEpisodeResumeMetrics clamps percentages and guards invalid or zero durations', () => {
  assert.deepEqual(computeEpisodeResumeMetrics(null), {
    resumePercent: 0,
    remainingSeconds: 0,
  });
  assert.deepEqual(
    computeEpisodeResumeMetrics({ positionSeconds: 300, durationSeconds: 1200 }),
    { resumePercent: 25, remainingSeconds: 900 }
  );
  assert.deepEqual(
    computeEpisodeResumeMetrics({ positionSeconds: 1500, durationSeconds: 1200 }),
    { resumePercent: 100, remainingSeconds: 0 }
  );
  assert.deepEqual(
    computeEpisodeResumeMetrics({ positionSeconds: 10, durationSeconds: 0 }),
    { resumePercent: 0, remainingSeconds: 0 }
  );
});


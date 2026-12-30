import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { contrastRatioHex } from './a11y-contrast.ts';
import { PROFILE_AVATAR_PRESETS } from './profiles.ts';

function extractCssBlockTokens(css: string, selector: string): Record<string, string> {
  const idx = css.indexOf(`${selector} {`);
  assert.ok(idx >= 0, `Expected CSS block for ${selector}`);
  const end = css.indexOf('\n}', idx);
  assert.ok(end > idx, `Expected closing brace for ${selector}`);
  const block = css.slice(idx, end);
  const tokens: Record<string, string> = {};
  for (const match of block.matchAll(/(--[a-z0-9-]+):\s*(#[0-9a-fA-F]{3,6})\s*;/g)) {
    tokens[match[1]] = match[2];
  }
  return tokens;
}

test('core Light and Dark REPLAY tokens in src/index.css meet WCAG 2.2 AA (>= 4.5:1)', () => {
  const css = fs.readFileSync(
    path.resolve(process.cwd(), 'src/index.css'),
    'utf8'
  );
  const light = extractCssBlockTokens(css, ':root');
  const dark = extractCssBlockTokens(css, '.dark');

  const pairs: Array<[string, string, string, number]> = [
    ['light primary text on canvas', light['--text-primary'], light['--bg-canvas'], 4.5],
    ['light secondary text on canvas', light['--text-secondary'], light['--bg-canvas'], 4.5],
    ['light tertiary text on canvas', light['--text-tertiary'], light['--bg-canvas'], 4.5],
    ['light accent text on canvas', light['--accent'], light['--bg-canvas'], 4.5],
    ['light accent text on sidebar', light['--accent'], light['--bg-sidebar'], 4.5],
    ['light solid primary pill', light['--accent-foreground'], light['--accent-solid'], 4.5],
    ['dark primary text on canvas', dark['--text-primary'], dark['--bg-canvas'], 4.5],
    ['dark secondary text on canvas', dark['--text-secondary'], dark['--bg-canvas'], 4.5],
    ['dark tertiary text on canvas', dark['--text-tertiary'], dark['--bg-canvas'], 4.5],
    ['dark accent text on canvas', dark['--accent'], dark['--bg-canvas'], 4.5],
    ['dark solid primary pill', dark['--accent-foreground'], dark['--accent-solid'], 4.5],
  ];

  for (const [label, fg, bg, minRatio] of pairs) {
    assert.ok(fg && bg, `Missing CSS token for ${label}`);
    const ratio = contrastRatioHex(fg, bg);
    assert.ok(
      ratio >= minRatio,
      `${label} (${fg} on ${bg}) contrast ${ratio.toFixed(2)}:1 is below ${minRatio}:1`
    );
  }
});

test('all PROFILE_AVATAR_PRESETS meet WCAG 2.2 AA (>= 4.5:1) initials contrast', () => {
  for (const preset of PROFILE_AVATAR_PRESETS) {
    const ratio = contrastRatioHex(preset.fg, preset.bg);
    assert.ok(
      ratio >= 4.5,
      `Avatar preset "${preset.id}" (${preset.fg} on ${preset.bg}) contrast ${ratio.toFixed(2)}:1 is below 4.5:1`
    );
  }
});

test('Cinema OSD CSS provides prefers-contrast and prefers-reduced-transparency fallbacks and avoids low-contrast solid #0A84FF white-text buttons', () => {
  const css = fs.readFileSync(
    path.resolve(process.cwd(), 'src/index.css'),
    'utf8'
  );
  const contrastIdx = css.indexOf('@media (prefers-contrast: more)');
  assert.ok(contrastIdx >= 0, 'Expected @media (prefers-contrast: more) block');
  const contrastBlock = css.slice(contrastIdx, css.indexOf('/* ===', contrastIdx));
  assert.ok(
    contrastBlock.includes('.replay-cinema-glass') &&
      contrastBlock.includes('.replay-cinema-popover'),
    'Expected .replay-cinema-glass and .replay-cinema-popover fallbacks inside @media (prefers-contrast: more)'
  );

  // Verify accessible Cinema solid Apple Blue (#0070E0) meets WCAG 2.2 AA with white text
  assert.ok(contrastRatioHex('#ffffff', '#0070e0') >= 4.5);

  // Guard against regressions introducing solid bg-[#0A84FF] with white text in Cinema OSD components
  const cinemaFiles = [
    'src/components/AnimeCinemaPlayer.tsx',
    'src/components/CinemaSettingsMenu.tsx',
    'src/components/CinemaChaptersMenu.tsx',
    'src/components/CinemaEpisodesDrawer.tsx',
    'src/components/CinemaStageOverlays.tsx',
  ];
  for (const relPath of cinemaFiles) {
    const src = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
    const badMatches = src.match(/bg-\[#0A84FF\](?!\/)[^'"\n`]*text-white/g);
    assert.equal(
      badMatches,
      null,
      `Found low-contrast solid bg-[#0A84FF] white-text button in ${relPath}: ${badMatches?.join(', ')}`
    );
  }
});

test('Community and Gifting components avoid low-contrast dark-mode bg-[var(--accent)] / bg-[#0A84FF] white-text pills', () => {
  const communityFiles = [
    'src/components/CommunityHubView.tsx',
    'src/components/AppleGiftRevealModal.tsx',
    'src/components/SendAnimeGiftDialog.tsx',
    'src/components/AnimeCommunityReviewsSection.tsx',
  ];
  for (const relPath of communityFiles) {
    const src = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
    const badAccentMatches = src.match(
      /bg-\[(?:var\(--accent\)|#0A84FF)\](?!\/)[^'"\n`]*text-white/g
    );
    assert.equal(
      badAccentMatches,
      null,
      `Found low-contrast solid white-text pill in ${relPath} (use --accent-solid or .replay-primary-pill): ${badAccentMatches?.join(', ')}`
    );
  }
});



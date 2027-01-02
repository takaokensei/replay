import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canStartUpdaterAction,
  compareSemver,
  computeDownloadPercent,
  formatBytesPt,
  mapUpdaterErrorToPt,
  parseReleaseNotes,
} from './updater';

test('compareSemver compares versions with or without v prefix', () => {
  assert.equal(compareSemver('1.0.0', '1.1.0'), 1);
  assert.equal(compareSemver('v1.2.3', '1.2.3'), 0);
  assert.equal(compareSemver('2.0.0', '1.9.9'), -1);
  assert.equal(compareSemver('1.0.0', '1.0.1-beta.1'), 1);
  assert.equal(compareSemver('invalid', '1.0.0'), 0);
});

test('computeDownloadPercent and formatBytesPt handle edge cases safely', () => {
  assert.equal(computeDownloadPercent(50, 100), 50);
  assert.equal(computeDownloadPercent(150, 100), 100);
  assert.equal(computeDownloadPercent(10, 0), 0);
  assert.equal(computeDownloadPercent(-5, 100), 0);

  assert.equal(formatBytesPt(0), '0 KB');
  assert.equal(formatBytesPt(256 * 1024), '256 KB');
  assert.equal(formatBytesPt(12.5 * 1024 * 1024), '12,5 MB');
});

test('parseReleaseNotes extracts summary and plain-text markdown bullets cleanly', () => {
  const parsed = parseReleaseNotes(`
## Novidades da versão 1.1.0
Melhorias de desempenho e visual macOS Tahoe.
- **Barra de título nativa** no Linux e Windows
- Novo fluxo de \`atualização automática\` via GitHub Releases
* Correção de contraste no modo escuro
  `);

  assert.equal(parsed.summary, 'Melhorias de desempenho e visual macOS Tahoe.');
  assert.deepEqual(parsed.highlights, [
    'Barra de título nativa no Linux e Windows',
    'Novo fluxo de atualização automática via GitHub Releases',
    'Correção de contraste no modo escuro',
  ]);
});

test('mapUpdaterErrorToPt maps common updater setup and network errors clearly', () => {
  assert.match(
    mapUpdaterErrorToPt(new Error('invalid pubkey base64')),
    /chave pública/i
  );
  assert.match(
    mapUpdaterErrorToPt(new Error('Could not fetch a valid release JSON (404)')),
    /latest\.json/i
  );
  assert.match(
    mapUpdaterErrorToPt(new Error('network request timed out')),
    /conexão/i
  );
});

test('canStartUpdaterAction prevents overlapping checks and duplicate installs', () => {
  assert.equal(canStartUpdaterAction('idle', 'check', false), true);
  assert.equal(canStartUpdaterAction('up-to-date', 'check', false), true);
  assert.equal(canStartUpdaterAction('error', 'check', false), true);
  assert.equal(canStartUpdaterAction('available', 'check', true), true);
  assert.equal(canStartUpdaterAction('checking', 'check', false), false);
  assert.equal(canStartUpdaterAction('downloading', 'check', true), false);
  assert.equal(canStartUpdaterAction('ready', 'check', true), false);

  assert.equal(canStartUpdaterAction('available', 'install', true), true);
  assert.equal(canStartUpdaterAction('error', 'install', true), true);
  assert.equal(canStartUpdaterAction('available', 'install', false), false);
  assert.equal(canStartUpdaterAction('downloading', 'install', true), false);
  assert.equal(canStartUpdaterAction('ready', 'install', true), false);
  assert.equal(canStartUpdaterAction('checking', 'install', true), false);
});


import { updatePreferences, mayDownload, updaterIssue } from './updater';
test('preview and background transfers require explicit compatible preferences', () => {
  assert.equal(updatePreferences({ preview: 'true' }).preview, false);
  assert.equal(updatePreferences(null).automatic, true);
  assert.equal(updatePreferences({preview:true}).preview, true);
  for (const connection of [{saveData:true},{type:'cellular'},{effectiveType:'2g'},{metered:true}]) {
    assert.equal(mayDownload(connection), false);
  }
  assert.equal(mayDownload({type:'wifi'}), true);
});
test('update failures are classified without echoing transport details', () => {
  assert.equal(updaterIssue('invalid signature'), 'signature');
  assert.equal(updaterIssue('os error 112'), 'disk');
  assert.equal(updaterIssue('manifest'), 'manifest');
  assert.equal(updaterIssue('error sending request for url'), 'network');
  assert.equal(updaterIssue('file in use'), 'installFailed');
});

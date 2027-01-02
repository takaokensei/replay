import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildDesktopGoogleAuthRequest,
  generateDesktopAuthNonce,
  describeSignInError,
  isDesktopAuthCancelledError,
  shouldUseDesktopGoogleHandoff,
} from './desktop-auth';

test('shouldUseDesktopGoogleHandoff enables loopback OAuth only for desktop Tauri runtimes', () => {
  assert.equal(shouldUseDesktopGoogleHandoff({ isTauri: false, platform: 'web' }), false);
  assert.equal(shouldUseDesktopGoogleHandoff({ isTauri: true, platform: 'tauri-mobile' }), false);
  assert.equal(shouldUseDesktopGoogleHandoff({ isTauri: true, platform: 'tauri-windows' }), true);
  assert.equal(shouldUseDesktopGoogleHandoff({ isTauri: true, platform: 'tauri-macos' }), true);
  assert.equal(shouldUseDesktopGoogleHandoff({ isTauri: true, platform: 'tauri-linux' }), true);
});

test('generateDesktopAuthNonce produces 48-char random hex strings', () => {
  const a = generateDesktopAuthNonce();
  const b = generateDesktopAuthNonce();
  assert.match(a, /^[0-9a-f]{48}$/);
  assert.notEqual(a, b);
});

test('buildDesktopGoogleAuthRequest trims config, validates required fields, and preserves Drive flag', () => {
  const req = buildDesktopGoogleAuthRequest(
    {
      apiKey: ' AIzaTest ',
      authDomain: ' test.firebaseapp.com ',
      projectId: ' test-proj ',
      appId: ' 1:123:web:abc ',
    },
    { includeDrive: true, locale: 'pt-BR', state: 'fixed-state' }
  );
  assert.equal(req.apiKey, 'AIzaTest');
  assert.equal(req.authDomain, 'test.firebaseapp.com');
  assert.equal(req.includeDrive, true);
  assert.equal(req.state, 'fixed-state');

  assert.throws(() =>
    buildDesktopGoogleAuthRequest(
      { apiKey: '', authDomain: 'a', projectId: 'b', appId: 'c' },
      { includeDrive: false }
    )
  );
});

test('isDesktopAuthCancelledError identifies string and Error cancellations', () => {
  assert.equal(isDesktopAuthCancelledError('cancelled'), true);
  assert.equal(isDesktopAuthCancelledError(new Error('User cancelled login')), true);
  assert.equal(isDesktopAuthCancelledError(new Error('timeout')), false);
  const denied = Object.assign(new Error('Firebase: auth/user-cancelled'), { code: 'auth/user-cancelled' });
  assert.equal(isDesktopAuthCancelledError(denied), false);
});

test('src-installer config embeds frontendDist with custom-protocol and no localhost devUrl', () => {
  const installerCargo = fs.readFileSync(
    path.resolve(process.cwd(), 'src-installer/Cargo.toml'),
    'utf8'
  );
  const installerConf = JSON.parse(
    fs.readFileSync(
      path.resolve(process.cwd(), 'src-installer/tauri.conf.json'),
      'utf8'
    )
  ) as { build?: { devUrl?: string; frontendDist?: string } };

  assert.match(installerCargo, /default\s*=\s*\["custom-protocol"\]/);
  assert.match(installerCargo, /custom-protocol\s*=\s*\["tauri\/custom-protocol"\]/);
  assert.equal(installerConf.build?.devUrl, undefined);
  assert.equal(installerConf.build?.frontendDist, '../dist-installer');
});

test('desktop login keeps Drive opt-in and uses localized recovery without developer instructions', () => {
  const request = buildDesktopGoogleAuthRequest(
    { apiKey: 'key', authDomain: 'test.local', projectId: 'test', appId: 'test' },
    { includeDrive: false, locale: 'en' }
  );
  assert.equal(request.includeDrive, false);
  assert.match(describeSignInError('pt-BR', true, false), /expirou/);
  assert.match(describeSignInError('en', false, false), /connection/);
  assert.match(describeSignInError('ja', false, false), /接続/);
  for (const locale of ['en', 'pt-BR', 'ja']) {
    assert.doesNotMatch(describeSignInError(locale, false, true), /TAURI|[.]md/);
  }
});

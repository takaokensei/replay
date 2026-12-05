import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildApiUrl,
  detectAppPlatform,
  isTauriRuntime,
  normalizeApiBaseUrl,
  parseAllowedCorsOrigins,
  shouldDefaultReducedTransparency,
  shouldShowCustomTrafficLights,
} from './api';

test('normalizeApiBaseUrl accepts https and loopback http, rejects unsafe schemes', () => {
  assert.equal(
    normalizeApiBaseUrl('https://replay.example.com/'),
    'https://replay.example.com'
  );
  assert.equal(
    normalizeApiBaseUrl('https://replay.example.com/v1///'),
    'https://replay.example.com/v1'
  );
  assert.equal(
    normalizeApiBaseUrl('http://localhost:3000/'),
    'http://localhost:3000'
  );
  assert.equal(
    normalizeApiBaseUrl('http://10.0.2.2:3000'),
    'http://10.0.2.2:3000'
  );
  // Reject non-loopback plain HTTP and dangerous schemes
  assert.equal(normalizeApiBaseUrl('http://evil.example.com'), '');
  assert.equal(normalizeApiBaseUrl('javascript:alert(1)'), '');
  assert.equal(normalizeApiBaseUrl('data:text/html,hi'), '');
  assert.equal(normalizeApiBaseUrl('not a url'), '');
});

test('buildApiUrl keeps relative paths on web and prefixes valid hosted URLs for Tauri', () => {
  assert.equal(buildApiUrl('/api/games', ''), '/api/games');
  assert.equal(buildApiUrl('api/games', ''), '/api/games');
  assert.equal(
    buildApiUrl('/api/games', 'https://replay-api.run.app/'),
    'https://replay-api.run.app/api/games'
  );
  assert.equal(
    buildApiUrl('/api/catalog/search?q=hades', 'http://10.0.2.2:3000'),
    'http://10.0.2.2:3000/api/catalog/search?q=hades'
  );
});

test('isTauriRuntime detects Tauri 2.0 internals safely', () => {
  assert.equal(isTauriRuntime(undefined), false);
  assert.equal(isTauriRuntime({} as Window & { __TAURI_INTERNALS__?: unknown }), false);
  assert.equal(
    isTauriRuntime({ __TAURI_INTERNALS__: {} } as Window & {
      __TAURI_INTERNALS__?: unknown;
    }),
    true
  );
});

test('parseAllowedCorsOrigins includes Tauri desktop/mobile origins and custom allowlist', () => {
  const origins = parseAllowedCorsOrigins(
    'https://app.replay.dev, invalid-url, https://custom.run.app/path',
    'https://replay-it.run.app'
  );
  assert.equal(origins.has('tauri://localhost'), true);
  assert.equal(origins.has('https://tauri.localhost'), true);
  assert.equal(origins.has('http://tauri.localhost'), true);
  assert.equal(origins.has('https://app.replay.dev'), true);
  assert.equal(origins.has('https://custom.run.app'), true);
  assert.equal(origins.has('https://replay-it.run.app'), true);
  assert.equal(origins.has('*'), false);
});

test('detectAppPlatform and shouldShowCustomTrafficLights enable traffic lights only on Tauri Linux/Windows', () => {
  assert.equal(detectAppPlatform({ isTauri: false }), 'web');
  assert.equal(
    detectAppPlatform({
      isTauri: true,
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15',
      platform: 'Linux x86_64',
    }),
    'tauri-linux'
  );
  assert.equal(
    detectAppPlatform({
      isTauri: true,
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      platform: 'Win32',
    }),
    'tauri-windows'
  );
  assert.equal(
    detectAppPlatform({
      isTauri: true,
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0)',
      platform: 'MacIntel',
    }),
    'tauri-macos'
  );
  assert.equal(
    detectAppPlatform({
      isTauri: true,
      userAgent: 'Mozilla/5.0 (Linux; Android 14)',
      platform: 'Linux armv8l',
    }),
    'tauri-mobile'
  );

  assert.equal(shouldShowCustomTrafficLights('tauri-linux'), true);
  assert.equal(shouldShowCustomTrafficLights('tauri-windows'), true);
  assert.equal(shouldShowCustomTrafficLights('tauri-macos'), false);
  assert.equal(shouldShowCustomTrafficLights('tauri-mobile'), false);
  assert.equal(shouldShowCustomTrafficLights('web'), false);
});

test('shouldDefaultReducedTransparency activates on <=4GB RAM devices and Linux Tauri WebKitGTK', () => {
  assert.equal(
    shouldDefaultReducedTransparency({
      platform: 'web',
      prefersReducedTransparency: false,
      deviceMemoryGb: 8,
    }),
    false
  );
  assert.equal(
    shouldDefaultReducedTransparency({
      platform: 'tauri-mobile',
      prefersReducedTransparency: false,
      deviceMemoryGb: 4,
    }),
    true
  );
  assert.equal(
    shouldDefaultReducedTransparency({
      platform: 'tauri-linux',
      prefersReducedTransparency: false,
      deviceMemoryGb: 16,
    }),
    true
  );
  assert.equal(
    shouldDefaultReducedTransparency({
      platform: 'tauri-macos',
      prefersReducedTransparency: false,
      deviceMemoryGb: 16,
    }),
    false
  );
});

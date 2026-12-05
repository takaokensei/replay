import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildApiUrl,
  isTauriRuntime,
  normalizeApiBaseUrl,
  parseAllowedCorsOrigins,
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

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isAllowedRecapMediaContentType,
  isAllowedRecapMediaUrl,
  parseMalThemeText,
  resolveValidatedRedirectUrl,
} from './recapMedia';

test('parseMalThemeText extracts clean song title, artist, Japanese kanji hints, and search query from MAL v2 strings', () => {
  const op1 = parseMalThemeText('#1: "Yuusha (勇者)" by YOASOBI (eps 1-16)');
  assert.ok(op1);
  assert.equal(op1.title, 'Yuusha');
  assert.equal(op1.artist, 'YOASOBI');
  assert.equal(op1.japaneseTitle, '勇者');
  assert.equal(op1.searchQuery, 'Yuusha YOASOBI');

  const op2 = parseMalThemeText('#2: "Haru (晴る)" by Yorushika (ヨルシカ) (eps 17-28)');
  assert.ok(op2);
  assert.equal(op2.title, 'Haru');
  assert.equal(op2.artist, 'Yorushika');
  assert.equal(op2.japaneseTitle, '晴る');
  assert.equal(op2.japaneseArtist, 'ヨルシカ');

  const ed1 = parseMalThemeText('#1: "Anytime Anywhere" by milet (eps 1-14, 16-28)');
  assert.ok(ed1);
  assert.equal(ed1.title, 'Anytime Anywhere');
  assert.equal(ed1.artist, 'milet');
  assert.equal(ed1.japaneseTitle, null);

  const special = parseMalThemeText('#S1: "bliss" by milet (eps Special Broadcast: 1-4)');
  assert.ok(special);
  assert.equal(special.title, 'bliss');
  assert.equal(special.artist, 'milet');
});

test('isAllowedRecapMediaUrl strictly enforces HTTPS and allowlisted anime/audio CDNs against SSRF', () => {
  assert.ok(
    isAllowedRecapMediaUrl(
      'https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview221/v4/demo.m4a'
    )
  );
  assert.ok(
    isAllowedRecapMediaUrl(
      'https://cdnt-preview.dzcdn.net/api/1/1/9/c/2/0/9c242ab3d95bf5b7d2.mp3'
    )
  );
  assert.ok(
    isAllowedRecapMediaUrl('https://cdn.myanimelist.net/images/anime/1015/138006l.jpg')
  );
  assert.ok(
    isAllowedRecapMediaUrl('https://s4.anilist.co/file/anilistcdn/media/anime/banner/154587.jpg')
  );

  // Reject non-HTTPS, credentials-in-URL, localhost, metadata IPs, and untrusted lookalike domains
  assert.equal(isAllowedRecapMediaUrl('http://cdn.myanimelist.net/images/a.jpg'), null);
  assert.equal(isAllowedRecapMediaUrl('https://user:pass@cdn.myanimelist.net/images/a.jpg'), null);
  assert.equal(isAllowedRecapMediaUrl('http://169.254.169.254/latest/meta-data/'), null);
  assert.equal(isAllowedRecapMediaUrl('https://localhost:3000/api/games'), null);
  assert.equal(isAllowedRecapMediaUrl('https://evil.example.com/payload.mp3'), null);
  assert.equal(isAllowedRecapMediaUrl('https://evil-dzcdn.net/api/track.mp3'), null);
});

test('resolveValidatedRedirectUrl blocks 3xx SSRF redirects while allowing safe CDN hops', () => {
  const origin = new URL('https://cdn.myanimelist.net/images/anime/1015/138006l.jpg');
  assert.ok(resolveValidatedRedirectUrl(origin, '/images/anime/1015/138006.webp'));
  assert.ok(
    resolveValidatedRedirectUrl(
      origin,
      'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/154587.jpg'
    )
  );
  assert.equal(
    resolveValidatedRedirectUrl(origin, 'http://169.254.169.254/latest/meta-data/'),
    null
  );
  assert.equal(
    resolveValidatedRedirectUrl(origin, 'https://127.0.0.1:3000/api/health'),
    null
  );
  assert.equal(resolveValidatedRedirectUrl(origin, 'https://evil.example.com/x.jpg'), null);
});

test('isAllowedRecapMediaContentType blocks HTML/SVG/JS XSS payloads and allows binary media', () => {
  assert.equal(isAllowedRecapMediaContentType('image/jpeg; charset=binary'), 'image/jpeg');
  assert.equal(isAllowedRecapMediaContentType('audio/mp4'), 'audio/mp4');
  assert.equal(isAllowedRecapMediaContentType('audio/mpeg'), 'audio/mpeg');
  assert.equal(isAllowedRecapMediaContentType('image/webp'), 'image/webp');
  assert.equal(isAllowedRecapMediaContentType('text/html; charset=utf-8'), null);
  assert.equal(isAllowedRecapMediaContentType('image/svg+xml'), null);
  assert.equal(isAllowedRecapMediaContentType('application/javascript'), null);
  assert.equal(isAllowedRecapMediaContentType('application/xhtml+xml'), null);
});

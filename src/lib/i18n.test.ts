import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
  getLoadedLocaleDictionary,
  getLocaleDescriptor,
  interpolate,
  isLocaleDictionaryLoaded,
  loadLocaleDictionary,
  resolveLocale,
  translateGenre,
} from './i18n.ts';

function collectLeafKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [key, value] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      keys.push(...collectLeafKeys(value as Record<string, unknown>, full));
    } else {
      keys.push(full);
    }
  }
  return keys.sort();
}

test('DEFAULT_LOCALE is English and SUPPORTED_LOCALES ships EN, JA, and PT-BR', () => {
  assert.equal(DEFAULT_LOCALE, 'en');
  assert.equal(isLocaleDictionaryLoaded('en'), true);
  assert.deepEqual(
    SUPPORTED_LOCALES.map((item) => item.code),
    ['en', 'ja', 'pt-BR']
  );
  assert.equal(getLocaleDescriptor('ja').nativeName, '日本語');
  assert.equal(getLocaleDescriptor('pt-BR').shortCode, 'PT');
});

test('resolveLocale handles BCP-47 tags and falls back safely to English', () => {
  assert.equal(resolveLocale('en'), 'en');
  assert.equal(resolveLocale('en-GB'), 'en');
  assert.equal(resolveLocale('ja'), 'ja');
  assert.equal(resolveLocale('ja-JP'), 'ja');
  assert.equal(resolveLocale('pt'), 'pt-BR');
  assert.equal(resolveLocale('pt-BR'), 'pt-BR');
  assert.equal(resolveLocale('pt-PT'), 'pt-BR');
  assert.equal(resolveLocale('fr-FR'), 'en');
  assert.equal(resolveLocale(undefined), 'en');
  assert.equal(resolveLocale(''), 'en');
});

test('all lazily loaded locale dictionaries have exact recursive key parity and cache cleanly', async () => {
  const enDict = await loadLocaleDictionary('en');
  const enKeys = collectLeafKeys(enDict as unknown as Record<string, unknown>);
  assert.ok(enKeys.length > 80);

  for (const descriptor of SUPPORTED_LOCALES) {
    const dict = await loadLocaleDictionary(descriptor.code);
    assert.equal(isLocaleDictionaryLoaded(descriptor.code), true);
    assert.equal(getLoadedLocaleDictionary(descriptor.code), dict);

    const keys = collectLeafKeys(dict as unknown as Record<string, unknown>);
    assert.deepEqual(
      keys,
      enKeys,
      `Translation keys mismatch for locale ${descriptor.code}`
    );
    assert.ok(dict.media.anime.length > 0);
    assert.ok(dict.profile.viewProfile.length > 0);
    assert.ok(dict.animeStatuses.playing.label.length > 0);
  }
});

test('interpolate and translateGenre produce expected localized outputs even synchronously', () => {
  assert.equal(
    interpolate('Imported from {source}', { source: 'Steam' }),
    'Imported from Steam'
  );
  assert.equal(translateGenre('Ação', 'en'), 'Action');
  assert.equal(translateGenre('Ação', 'ja'), 'アクション');
  assert.equal(translateGenre('Ação', 'pt-BR'), 'Ação');
  assert.equal(translateGenre('Soulslike', 'en'), 'Soulslike');
});

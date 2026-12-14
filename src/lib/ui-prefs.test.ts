import test from 'node:test';
import assert from 'node:assert/strict';
import type { GameItem } from './games-logic.ts';
import type { StorageLike } from './player-prefs.ts';
import {
  DEFAULT_UI_PREFERENCES,
  getLibraryGridClass,
  loadUiPreferences,
  resolveQuickLookNeighbor,
  sanitizeUiPreferences,
  saveUiPreferences,
  selectContinueItems,
} from './ui-prefs.ts';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

function makeItem(overrides: Partial<GameItem> & { id: number }): GameItem {
  return {
    id: overrides.id,
    mediaType: overrides.mediaType ?? 'game',
    title: overrides.title ?? `Title ${overrides.id}`,
    platform: overrides.platform ?? 'PC',
    genre: overrides.genre ?? 'RPG',
    status: overrides.status ?? 'playing',
    rating: overrides.rating ?? 4,
    hoursPlayed: overrides.hoursPlayed ?? 12,
    episodesWatched: overrides.episodesWatched ?? 0,
    totalEpisodes: overrides.totalEpisodes ?? null,
    releaseYear: overrides.releaseYear ?? 2024,
    developer: overrides.developer ?? 'Studio',
    coverUrl: overrides.coverUrl ?? null,
    accentTone: overrides.accentTone ?? 'slate',
    summary: overrides.summary ?? '',
    notes: overrides.notes ?? '',
    sessions: overrides.sessions ?? [],
    goals: overrides.goals ?? [],
    achievements: overrides.achievements ?? [],
    isFavorite: overrides.isFavorite ?? false,
    createdAt: overrides.createdAt ?? '2026-01-01T00:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-01-01T00:00:00.000Z',
  };
}

test('sanitizeUiPreferences validates fields and falls back safely', () => {
  assert.deepEqual(sanitizeUiPreferences(null), DEFAULT_UI_PREFERENCES);
  assert.deepEqual(
    sanitizeUiPreferences({
      gridDensity: 'ultra-dense',
      showContinueShelf: false,
      enableQuickLook: 'yes',
      soundEffectsEnabled: 'yes',
    }),
    {
      gridDensity: 'comfortable',
      showContinueShelf: false,
      enableQuickLook: true,
      soundEffectsEnabled: false,
    }
  );
  assert.deepEqual(
    sanitizeUiPreferences({
      gridDensity: 'compact',
      showContinueShelf: true,
      enableQuickLook: false,
      soundEffectsEnabled: true,
    }),
    {
      gridDensity: 'compact',
      showContinueShelf: true,
      enableQuickLook: false,
      soundEffectsEnabled: true,
    }
  );
});

test('saveUiPreferences and loadUiPreferences persist per profile with fallback', () => {
  const storage = createMemoryStorage();
  saveUiPreferences(
    { gridDensity: 'spacious', showContinueShelf: false, soundEffectsEnabled: true },
    storage
  );
  assert.deepEqual(loadUiPreferences(storage), {
    gridDensity: 'spacious',
    showContinueShelf: false,
    enableQuickLook: true,
    soundEffectsEnabled: true,
  });

  // Profile-specific overrides stay isolated
  saveUiPreferences(
    { gridDensity: 'compact', soundEffectsEnabled: false },
    storage,
    'profile-2'
  );
  assert.equal(loadUiPreferences(storage, 'profile-2').gridDensity, 'compact');
  assert.equal(loadUiPreferences(storage, 'profile-2').soundEffectsEnabled, false);
  assert.equal(loadUiPreferences(storage).gridDensity, 'spacious');
  assert.equal(loadUiPreferences(storage).soundEffectsEnabled, true);
});

test('getLibraryGridClass maps each density and sidebar state to distinct column layouts', () => {
  const compact = getLibraryGridClass('compact', false);
  const comfortable = getLibraryGridClass('comfortable', false);
  const spacious = getLibraryGridClass('spacious', false);
  const compactCollapsed = getLibraryGridClass('compact', true);

  assert.match(compact, /xl:grid-cols-6/);
  assert.match(comfortable, /xl:grid-cols-5/);
  assert.match(spacious, /xl:grid-cols-4/);
  assert.match(compactCollapsed, /xl:grid-cols-7/);
});

test('selectContinueItems hoists active live session and orders playing titles by recency', () => {
  const items: GameItem[] = [
    makeItem({ id: 1, status: 'completed', updatedAt: '2026-05-01T00:00:00.000Z' }),
    makeItem({ id: 2, status: 'playing', updatedAt: '2026-03-01T00:00:00.000Z' }),
    makeItem({ id: 3, status: 'playing', updatedAt: '2026-06-01T00:00:00.000Z' }),
    makeItem({ id: 4, mediaType: 'anime', status: 'playing', updatedAt: '2026-07-01T00:00:00.000Z' }),
    makeItem({ id: 5, status: 'paused', updatedAt: '2026-02-01T00:00:00.000Z' }),
  ];

  // Without live session: only playing games sorted newest first
  const gamesDefault = selectContinueItems(items, 'game');
  assert.deepEqual(
    gamesDefault.map((i) => i.id),
    [3, 2]
  );

  // With active live session on paused game 5: game 5 hoisted to front
  const gamesWithSession = selectContinueItems(items, 'game', {
    activeSessionGameId: 5,
  });
  assert.deepEqual(
    gamesWithSession.map((i) => i.id),
    [5, 3, 2]
  );

  // Anime mode ignores game live sessions and only includes playing anime
  const animeContinue = selectContinueItems(items, 'anime', {
    activeSessionGameId: 5,
  });
  assert.deepEqual(
    animeContinue.map((i) => i.id),
    [4]
  );
});

test('resolveQuickLookNeighbor navigates clamped or wrapped neighbors reliably', () => {
  const list = [makeItem({ id: 10 }), makeItem({ id: 20 }), makeItem({ id: 30 })];

  assert.equal(resolveQuickLookNeighbor(list, 10, -1)?.id ?? null, null);
  assert.equal(resolveQuickLookNeighbor(list, 10, 1)?.id, 20);
  assert.equal(resolveQuickLookNeighbor(list, 20, 1)?.id, 30);
  assert.equal(resolveQuickLookNeighbor(list, 30, 1)?.id ?? null, null);
  assert.equal(resolveQuickLookNeighbor(list, 30, 1, true)?.id, 10);
  assert.equal(resolveQuickLookNeighbor(list, 10, -1, true)?.id, 30);
  assert.equal(resolveQuickLookNeighbor(list, 999, 1), null);
});

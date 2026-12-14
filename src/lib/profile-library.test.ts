import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LIBRARY_PROFILE_ID,
  LOCAL_LIBRARY_BASE_KEY,
  buildCloudLibraryScopeKey,
  buildLocalLibraryStorageKey,
  deleteLocalLibraryForProfile,
  loadLocalLibraryForProfile,
  sanitizeProfileId,
  saveLocalLibraryForProfile,
} from './profile-library.ts';
import type { GameItem } from './games-logic.ts';
import type { StorageLike } from './player-prefs.ts';

function createMemoryStorage(): StorageLike & { dump: () => Record<string, string> } {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => (map.has(key) ? map.get(key)! : null),
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
    dump: () => Object.fromEntries(map.entries()),
  };
}

function makeSampleAnime(id: number, title: string): GameItem {
  const now = '2026-01-01T00:00:00.000Z';
  return {
    id,
    title,
    developer: 'Bones',
    platform: 'Crunchyroll',
    genre: 'Ação',
    releaseYear: 2009,
    status: 'completed',
    rating: 5,
    hoursPlayed: 25,
    isFavorite: true,
    coverUrl: null,
    accentTone: 'slate',
    summary: '',
    notes: '',
    sessions: [],
    goals: [],
    achievements: [],
    mediaType: 'anime',
    episodesWatched: 64,
    totalEpisodes: 64,
    externalId: 'imdb:tt1355642',
    createdAt: now,
    updatedAt: now,
  };
}

describe('profile-library isolation', () => {
  it('sanitizes profile IDs and preserves default key compatibility', () => {
    assert.equal(sanitizeProfileId(undefined), DEFAULT_LIBRARY_PROFILE_ID);
    assert.equal(sanitizeProfileId('../etc/passwd'), DEFAULT_LIBRARY_PROFILE_ID);
    assert.equal(sanitizeProfileId('profile_alice-2'), 'profile_alice-2');
    assert.equal(
      buildLocalLibraryStorageKey(DEFAULT_LIBRARY_PROFILE_ID),
      LOCAL_LIBRARY_BASE_KEY
    );
    assert.equal(
      buildLocalLibraryStorageKey('profile-alice'),
      `${LOCAL_LIBRARY_BASE_KEY}:profile-alice`
    );
    assert.equal(
      buildCloudLibraryScopeKey('uid-123', DEFAULT_LIBRARY_PROFILE_ID),
      'uid-123'
    );
    assert.equal(
      buildCloudLibraryScopeKey('uid-123', 'profile-alice'),
      'uid-123:profile-alice'
    );
  });

  it('starts new secondary profiles completely empty without sharing default library', () => {
    const store = createMemoryStorage();
    const defaultItems = loadLocalLibraryForProfile(DEFAULT_LIBRARY_PROFILE_ID, store);
    assert.ok(defaultItems.length > 0, 'default profile loads starter seeds');

    const secondaryItems = loadLocalLibraryForProfile('profile-guest-1', store);
    assert.deepEqual(
      secondaryItems,
      [],
      'new secondary profile must start empty and never inherit default items'
    );
  });

  it('keeps edits in one profile completely isolated from every other profile', () => {
    const store = createMemoryStorage();
    const animeA = makeSampleAnime(1, 'Fullmetal Alchemist: Brotherhood');
    const animeB = makeSampleAnime(2, 'Neon Genesis Evangelion');

    saveLocalLibraryForProfile([animeA], DEFAULT_LIBRARY_PROFILE_ID, store);
    saveLocalLibraryForProfile([animeB], 'profile-b', store);

    const loadedA = loadLocalLibraryForProfile(DEFAULT_LIBRARY_PROFILE_ID, store);
    const loadedB = loadLocalLibraryForProfile('profile-b', store);
    const loadedC = loadLocalLibraryForProfile('profile-c', store);

    assert.deepEqual(
      loadedA.map((x) => x.title),
      ['Fullmetal Alchemist: Brotherhood']
    );
    assert.deepEqual(
      loadedB.map((x) => x.title),
      ['Neon Genesis Evangelion']
    );
    assert.deepEqual(loadedC, []);
  });

  it('deletes secondary profile storage cleanly while protecting default profile', () => {
    const store = createMemoryStorage();
    saveLocalLibraryForProfile(
      [makeSampleAnime(1, 'Frieren')],
      DEFAULT_LIBRARY_PROFILE_ID,
      store
    );
    saveLocalLibraryForProfile(
      [makeSampleAnime(2, 'Steins;Gate')],
      'profile-temp',
      store
    );

    deleteLocalLibraryForProfile('profile-temp', store);
    deleteLocalLibraryForProfile(DEFAULT_LIBRARY_PROFILE_ID, store);

    assert.equal(loadLocalLibraryForProfile('profile-temp', store).length, 0);
    assert.equal(
      loadLocalLibraryForProfile(DEFAULT_LIBRARY_PROFILE_ID, store).length,
      1
    );
  });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addItemsToCollection,
  createCustomCollection,
  deleteCustomCollection,
  loadCustomCollections,
  removeItemsFromAllCollections,
  renameCustomCollection,
  saveCustomCollections,
  toggleItemInCollection,
} from './custom-collections.ts';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

test('create, rename, toggle, batch-add, and delete custom collections cleanly', () => {
  const { collections: c1, created } = createCustomCollection([], {
    name: '  Obras-primas  ',
    mediaType: 'anime',
    initialItemIds: [10, 10, 22],
  });

  assert.ok(created);
  assert.equal(created.name, 'Obras-primas');
  assert.deepEqual(created.itemIds, [10, 22]);

  const c2 = renameCustomCollection(c1, created.id, 'Top Obras-primas');
  assert.equal(c2[0].name, 'Top Obras-primas');

  const c3 = toggleItemInCollection(c2, created.id, 10);
  assert.deepEqual(c3[0].itemIds, [22]);

  const c4 = addItemsToCollection(c3, created.id, [22, 45, 88]);
  assert.deepEqual(c4[0].itemIds, [22, 45, 88]);

  const c5 = removeItemsFromAllCollections(c4, [45]);
  assert.deepEqual(c5[0].itemIds, [22, 88]);

  const c6 = deleteCustomCollection(c5, created.id);
  assert.equal(c6.length, 0);
});

test('custom collections persist per profile without cross-profile leakage', () => {
  const storage = createMemoryStorage();
  const { collections } = createCustomCollection([], {
    name: 'Co-op Weekend',
    mediaType: 'game',
    initialItemIds: [1, 2],
  });
  saveCustomCollections('profile-a', collections, storage);

  assert.equal(loadCustomCollections('profile-a', storage).length, 1);
  assert.equal(loadCustomCollections('profile-b', storage).length, 0);
});

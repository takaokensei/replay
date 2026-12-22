import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeFirestoreValue,
  encodeFirestoreValue,
} from './firestore-rest.ts';

test('Firestore REST value encoding and decoding roundtrips nested workspace objects', () => {
  const sample = {
    activeProfileId: 'profile-default',
    profiles: [
      {
        id: 'profile-default',
        name: 'Principal',
        accent: 'blue',
        avatarUrl: null,
        score: 9.5,
        count: 42,
        active: true,
      },
    ],
    emptyMap: {},
    emptyList: [],
  };

  const encoded = encodeFirestoreValue(sample);
  const decoded = decodeFirestoreValue(encoded);

  assert.deepEqual(decoded, sample);
});

test('Firestore REST value encoder distinguishes integers, floats, booleans, and nulls', () => {
  assert.deepEqual(encodeFirestoreValue(42), { integerValue: '42' });
  assert.deepEqual(encodeFirestoreValue(7.25), { doubleValue: 7.25 });
  assert.deepEqual(encodeFirestoreValue(true), { booleanValue: true });
  assert.deepEqual(encodeFirestoreValue(null), { nullValue: null });
  assert.deepEqual(encodeFirestoreValue(Number.NaN), { nullValue: null });
});

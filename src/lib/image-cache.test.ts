import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isImageUrlLoaded,
  markImageUrlLoaded,
  resolveLibraryImageHints,
} from './image-cache.ts';

test('markImageUrlLoaded tracks loaded URLs safely', () => {
  assert.equal(isImageUrlLoaded(null), false);
  assert.equal(isImageUrlLoaded('https://example.com/a.jpg'), false);
  markImageUrlLoaded('https://example.com/a.jpg');
  assert.equal(isImageUrlLoaded('https://example.com/a.jpg'), true);
});

test('resolveLibraryImageHints prioritizes Continue Shelf heroes and defers offscreen cards', () => {
  assert.deepEqual(
    resolveLibraryImageHints({ surface: 'continue-shelf', index: 0 }),
    { loading: 'eager', fetchPriority: 'high', loadingMode: 'priority' }
  );
  assert.deepEqual(
    resolveLibraryImageHints({ surface: 'continue-shelf', index: 1 }),
    { loading: 'eager', fetchPriority: 'high', loadingMode: 'priority' }
  );
  assert.deepEqual(
    resolveLibraryImageHints({ surface: 'continue-shelf', index: 2 }),
    { loading: 'eager', loadingMode: 'eager' }
  );
  assert.deepEqual(
    resolveLibraryImageHints({ surface: 'continue-shelf', index: 3 }),
    { loading: 'eager', loadingMode: 'eager' }
  );
  assert.deepEqual(
    resolveLibraryImageHints({ surface: 'continue-shelf', index: 4 }),
    { loading: 'lazy', loadingMode: 'lazy' }
  );
});

test('resolveLibraryImageHints prevents Library Grid from stealing fetchPriority when Continue Shelf is visible', () => {
  assert.deepEqual(
    resolveLibraryImageHints({
      surface: 'library-grid',
      index: 0,
      hasContinueShelf: true,
    }),
    { loading: 'eager', loadingMode: 'eager' }
  );
  assert.deepEqual(
    resolveLibraryImageHints({
      surface: 'library-grid',
      index: 4,
      hasContinueShelf: true,
    }),
    { loading: 'eager', loadingMode: 'eager' }
  );
  assert.deepEqual(
    resolveLibraryImageHints({
      surface: 'library-grid',
      index: 5,
      hasContinueShelf: true,
    }),
    { loading: 'lazy', loadingMode: 'lazy' }
  );
});

test('resolveLibraryImageHints promotes top Library Grid cards when Continue Shelf is absent and handles invalid indices', () => {
  assert.deepEqual(
    resolveLibraryImageHints({
      surface: 'library-grid',
      index: 0,
      hasContinueShelf: false,
    }),
    { loading: 'eager', fetchPriority: 'high', loadingMode: 'priority' }
  );
  assert.deepEqual(
    resolveLibraryImageHints({
      surface: 'library-grid',
      index: 1,
      hasContinueShelf: false,
    }),
    { loading: 'eager', fetchPriority: 'high', loadingMode: 'priority' }
  );
  assert.deepEqual(
    resolveLibraryImageHints({
      surface: 'library-grid',
      index: 2,
      hasContinueShelf: false,
    }),
    { loading: 'eager', loadingMode: 'eager' }
  );
  assert.deepEqual(
    resolveLibraryImageHints({ surface: 'library-grid', index: undefined }),
    { loading: 'lazy', loadingMode: 'lazy' }
  );
  assert.deepEqual(
    resolveLibraryImageHints({ surface: 'continue-shelf', index: -1 }),
    { loading: 'lazy', loadingMode: 'lazy' }
  );
});

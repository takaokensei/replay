import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeVirtualWindow,
  estimateGridRowPitch,
  resolveGridColumns,
  VIRTUAL_LIST_ROW_HEIGHT_PX,
} from './library-virtualizer.ts';

test('resolveGridColumns matches responsive breakpoints across densities and sidebar state', () => {
  assert.equal(resolveGridColumns(1440, 'comfortable', false), 5);
  assert.equal(resolveGridColumns(1440, 'comfortable', true), 6);
  assert.equal(resolveGridColumns(1440, 'compact', false), 6);
  assert.equal(resolveGridColumns(1440, 'compact', true), 7);
  assert.equal(resolveGridColumns(1440, 'spacious', false), 4);
  assert.equal(resolveGridColumns(1024, 'comfortable', false), 4);
  assert.equal(resolveGridColumns(390, 'comfortable', false), 2);
});

test('computeVirtualWindow bypasses virtualization below threshold', () => {
  const slice = computeVirtualWindow({
    totalItems: 32,
    columns: 5,
    rowPitchPx: 360,
    scrollTop: 0,
    viewportHeight: 900,
  });

  assert.equal(slice.isVirtualized, false);
  assert.equal(slice.startIndex, 0);
  assert.equal(slice.endIndex, 32);
  assert.equal(slice.topSpacerPx, 0);
  assert.equal(slice.bottomSpacerPx, 0);
});

test('computeVirtualWindow keeps mounted card count bounded for 750+ anime libraries', () => {
  const columns = resolveGridColumns(1440, 'comfortable', false);
  const rowPitchPx = estimateGridRowPitch(1120, 1440, columns, 'comfortable');

  const topSlice = computeVirtualWindow({
    totalItems: 750,
    columns,
    rowPitchPx,
    scrollTop: 0,
    viewportHeight: 900,
    listTopOffset: 180,
  });

  assert.equal(topSlice.isVirtualized, true);
  assert.equal(topSlice.startIndex, 0);
  assert.ok(
    topSlice.endIndex - topSlice.startIndex <= 45,
    `Expected <= 45 mounted cards at top, got ${topSlice.endIndex - topSlice.startIndex}`
  );
  assert.ok(topSlice.bottomSpacerPx > 10_000);

  // Scroll midway into the 750-anime library
  const midScroll = Math.round(topSlice.totalHeightPx * 0.5);
  const midSlice = computeVirtualWindow({
    totalItems: 750,
    columns,
    rowPitchPx,
    scrollTop: midScroll,
    viewportHeight: 900,
    listTopOffset: 180,
  });

  assert.equal(midSlice.isVirtualized, true);
  assert.ok(midSlice.startIndex > 200);
  assert.ok(midSlice.endIndex < 550);
  assert.ok(midSlice.topSpacerPx > 0);
  assert.ok(midSlice.bottomSpacerPx > 0);
  assert.ok(midSlice.endIndex - midSlice.startIndex <= 60);

  // Scroll all the way to the bottom
  const endSlice = computeVirtualWindow({
    totalItems: 750,
    columns,
    rowPitchPx,
    scrollTop: topSlice.totalHeightPx + 500,
    viewportHeight: 900,
    listTopOffset: 180,
  });

  assert.equal(endSlice.endIndex, 750);
  assert.equal(endSlice.bottomSpacerPx, 0);
});

test('computeVirtualWindow works cleanly for 1-column list view', () => {
  const slice = computeVirtualWindow({
    totalItems: 600,
    columns: 1,
    rowPitchPx: VIRTUAL_LIST_ROW_HEIGHT_PX,
    scrollTop: 4000,
    viewportHeight: 900,
  });

  assert.equal(slice.isVirtualized, true);
  assert.ok(slice.endIndex - slice.startIndex <= 25);
  assert.ok(slice.topSpacerPx > 0);
  assert.ok(slice.bottomSpacerPx > 0);
});

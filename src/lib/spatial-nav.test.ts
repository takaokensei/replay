import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findNextSpatialCandidate,
  resolveGamepadAction,
  resolveTvKeyAction,
  type SpatialCandidate,
  type SpatialRect,
} from './spatial-nav';

function rect(left: number, top: number, width: number, height: number): SpatialRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
  };
}

test('findNextSpatialCandidate navigates cleanly across a 3x2 poster grid', () => {
  const cards: SpatialCandidate<string>[] = [
    { id: 'r1c1', rect: rect(0, 0, 180, 270) },
    { id: 'r1c2', rect: rect(200, 0, 180, 270) },
    { id: 'r1c3', rect: rect(400, 0, 180, 270) },
    { id: 'r2c1', rect: rect(0, 300, 180, 270) },
    { id: 'r2c2', rect: rect(200, 300, 180, 270) },
    { id: 'r2c3', rect: rect(400, 300, 180, 270) },
  ];

  assert.equal(findNextSpatialCandidate(cards[0].rect, cards, 'right')?.id, 'r1c2');
  assert.equal(findNextSpatialCandidate(cards[1].rect, cards, 'right')?.id, 'r1c3');
  assert.equal(findNextSpatialCandidate(cards[2].rect, cards, 'right'), null);
  assert.equal(findNextSpatialCandidate(cards[1].rect, cards, 'left')?.id, 'r1c1');
  assert.equal(findNextSpatialCandidate(cards[0].rect, cards, 'down')?.id, 'r2c1');
  assert.equal(findNextSpatialCandidate(cards[1].rect, cards, 'down')?.id, 'r2c2');
  assert.equal(findNextSpatialCandidate(cards[4].rect, cards, 'up')?.id, 'r1c2');
  assert.equal(findNextSpatialCandidate(cards[0].rect, cards, 'up'), null);
});

test('findNextSpatialCandidate prefers direct corridor over closer off-axis elements and skips hidden rects', () => {
  const sidebar: SpatialCandidate<string> = { id: 'sidebar', rect: rect(0, 120, 220, 36) };
  const hidden: SpatialCandidate<string> = { id: 'hidden', rect: rect(240, 120, 0, 0) };
  const cardTop: SpatialCandidate<string> = { id: 'card-top', rect: rect(260, 0, 180, 100) };
  const cardDirect: SpatialCandidate<string> = { id: 'card-direct', rect: rect(280, 110, 180, 100) };

  const candidates = [sidebar, hidden, cardTop, cardDirect];
  assert.equal(
    findNextSpatialCandidate(sidebar.rect, candidates, 'right')?.id,
    'card-direct'
  );
  assert.equal(
    findNextSpatialCandidate(cardDirect.rect, candidates, 'left')?.id,
    'sidebar'
  );
});

test('resolveTvKeyAction maps Android TV DPAD keyCodes, Back buttons, and standard arrows', () => {
  assert.equal(resolveTvKeyAction({ key: 'ArrowUp' }), 'up');
  assert.equal(resolveTvKeyAction({ key: 'Unidentified', keyCode: 19 }), 'up');
  assert.equal(resolveTvKeyAction({ key: 'Unidentified', keyCode: 20 }), 'down');
  assert.equal(resolveTvKeyAction({ key: 'Unidentified', keyCode: 21 }), 'left');
  assert.equal(resolveTvKeyAction({ key: 'Unidentified', keyCode: 22 }), 'right');
  assert.equal(resolveTvKeyAction({ key: 'DPAD_CENTER', keyCode: 23 }), 'confirm');
  assert.equal(resolveTvKeyAction({ key: 'Select' }), 'confirm');
  assert.equal(resolveTvKeyAction({ key: 'GoBack' }), 'back');
  assert.equal(resolveTvKeyAction({ key: 'XF86Back' }), 'back');
  assert.equal(resolveTvKeyAction({ key: 'Unidentified', keyCode: 4 }), 'back');
  assert.equal(resolveTvKeyAction({ key: 'Unidentified', keyCode: 461 }), 'back');
  assert.equal(resolveTvKeyAction({ key: 'Unidentified', keyCode: 10009 }), 'back');
  assert.equal(resolveTvKeyAction({ key: 'MediaPlayPause' }), 'playPause');
  assert.equal(resolveTvKeyAction({ key: 'a' }), null);
});

test('resolveGamepadAction handles D-pad, analog stick deadzone, confirm/back, and shoulder tabs', () => {
  const emptyButtons = Array.from({ length: 16 }, () => ({ pressed: false }));
  const press = (index: number) =>
    emptyButtons.map((b, i) => ({ pressed: i === index }));

  assert.equal(resolveGamepadAction(press(12), [0, 0]), 'up');
  assert.equal(resolveGamepadAction(press(13), [0, 0]), 'down');
  assert.equal(resolveGamepadAction(press(14), [0, 0]), 'left');
  assert.equal(resolveGamepadAction(press(15), [0, 0]), 'right');
  assert.equal(resolveGamepadAction(press(0), [0, 0]), 'confirm');
  assert.equal(resolveGamepadAction(press(1), [0, 0]), 'back');
  assert.equal(resolveGamepadAction(press(4), [0, 0]), 'prevTab');
  assert.equal(resolveGamepadAction(press(5), [0, 0]), 'nextTab');

  // Analog stick respects deadzone
  assert.equal(resolveGamepadAction(emptyButtons, [0.2, -0.3]), null);
  assert.equal(resolveGamepadAction(emptyButtons, [0.85, 0.1]), 'right');
  assert.equal(resolveGamepadAction(emptyButtons, [-0.85, 0.1]), 'left');
  assert.equal(resolveGamepadAction(emptyButtons, [0.1, 0.9]), 'down');
  assert.equal(resolveGamepadAction(emptyButtons, [0.1, -0.9]), 'up');
});

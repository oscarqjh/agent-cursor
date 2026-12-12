import assert from 'node:assert/strict';
import test from 'node:test';
import { generatePath, SystemCursor, WebCursor } from 'agent-cursor';

function fakePointer() {
  const events = [];
  let position = [0, 0];
  return {
    events,
    position: () => [...position],
    move(x, y) {
      position = [x, y];
      events.push(['move', x, y]);
    },
    down: (button, count) => events.push(['down', button, count]),
    up: (button, count) => events.push(['up', button, count]),
  };
}

test('generates deterministic straight and curved paths with exact endpoints', () => {
  const from = [-20, 0];
  const to = [20, 0];
  assert.deepEqual(generatePath(from, to, { steps: 2 }), [from, [0, 0], to]);
  assert.deepEqual(generatePath(from, to, { steps: 2, controlPoint: [0, 30] }),
    [from, [0, 15], to]);
  assert.throws(() => generatePath(from, to, { steps: 0 }), /steps/);
  assert.throws(() => generatePath(from, [Infinity, 0]), /finite numbers/);
});

test('serializes operations and computes offsets from the resulting position', async () => {
  const adapter = fakePointer();
  const cursor = new SystemCursor({ adapter });
  const options = { duration: 0 };
  await Promise.all([
    cursor.clickOn([-10, 20], { ...options, clicks: 2, button: 'right' }),
    cursor.moveByOffset(3, -4, options),
  ]);
  assert.deepEqual(adapter.events, [
    ['move', -10, 20],
    ['down', 'right', 1], ['up', 'right', 1],
    ['down', 'right', 2], ['up', 'right', 2],
    ['move', -7, 16],
  ]);
  assert.deepEqual(await cursor.position(), [-7, 16]);
});

test('releases the button after a failed drag and accepts later work', async () => {
  const adapter = fakePointer();
  const cursor = new SystemCursor({ adapter });
  const options = { duration: 0 };
  const drag = cursor.dragAndDrop([2, 5], [NaN, 7], { fromOptions: options, toOptions: options });
  const next = cursor.moveTo([6, 7], options);
  await assert.rejects(drag, /finite numbers/);
  await next;
  assert.deepEqual(adapter.events, [
    ['move', 2, 5],
    ['down', 'left', 1], ['up', 'left', 1],
    ['move', 6, 7],
  ]);
});

test('resolves web targets, scrollbar fractions, and wheel input', async () => {
  const events = [];
  const locator = {
    scrollIntoViewIfNeeded: () => events.push(['into-view']),
    boundingBox: () => ({ x: 10, y: 20, width: 80, height: 40 }),
  };
  const page = {
    locator: () => locator,
    mouse: {
      move: (x, y) => events.push(['move', x, y]),
      down: ({ button }) => events.push(['down', button]),
      up: ({ button }) => events.push(['up', button]),
      wheel: (x, y) => events.push(['wheel', x, y]),
    },
  };
  const cursor = new WebCursor(page);
  await cursor.moveTo(locator, { relativePosition: [0.25, 0.75], duration: 0 });
  await cursor.controlScrollBar('#track', 0.25, { orientation: 'vertical', duration: 0 });
  await cursor.scroll(2, 8);
  assert.deepEqual(events, [
    ['into-view'], ['move', 30, 50],
    ['into-view'], ['move', 50, 30], ['down', 'left'], ['up', 'left'],
    ['wheel', 2, 8],
  ]);
});

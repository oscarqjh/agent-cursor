import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AgentMouseTrajectory, BezierCalculator, SystemCursor, WebAdjuster, WebCursor,
  calculate_absolute_offset, generate_random_curve_parameters,
} from 'agent-cursor';
import { renderRecordedScript } from '../src/recorder/agent-cursor-recorder.js';
import { createPortablePointer } from '../src/portable-pointer.js';

test('generates the expected samples with fixed knots and distortion', () => {
  class FixedKnots extends AgentMouseTrajectory {
    generate_internal_knots() {
      return [[1, 8], [11, -7]];
    }
  }
  const expected = [
    [-4, 9], [-1.7665185185185188, 7.926814814814817], [0.8011851851851848, 5.801185185185187],
    [3.5040000000000004, 3.064], [6.142814814814814, 0.1561481481481487], [7.376, -1.224],
    [9.545481481481481, -3.5611851851851846], [10.432000000000002, -4.408000000000001],
    [11.153185185185187, -4.966814814814815], [11.684148148148148, -5.182518518518519],
    [11.684148148148148, -5.182518518518519], [11.684148148148148, -5.182518518518519], [12, -5],
  ];
  for (const distortion_frequency of [0, 1]) {
    const trajectory = new FixedKnots([-4, 9], [12, -5], {
      distortion_frequency, distortion_mean: 3, distortion_st_dev: 0,
      target_points: 13, random: () => 0.25,
    });
    assert.equal(trajectory.points.length, expected.length);
    for (const [index, [x, y]] of trajectory.points.entries()) {
      const shift = index > 0 && index < expected.length - 1 ? 3 * distortion_frequency : 0;
      assert.ok(Math.abs(x - expected[index][0]) < 1e-12);
      assert.ok(Math.abs(y - expected[index][1] - shift) < 1e-12);
    }
  }
});

test('the curve helpers preserve control points, bounds, and edge parameter selection', () => {
  assert.equal(BezierCalculator.binomial(6, 2), 15);
  assert.equal(BezierCalculator.bernstein_polynomial_point(0.5, 1, 2), 0.5);
  assert.deepEqual(BezierCalculator.bernstein_polynomial([[0, 0], [2, 10], [4, 0]])(0.5), [2, 5]);
  const curve = new AgentMouseTrajectory([0, 0], [10, 10], { random: () => 0.5 });
  assert.deepEqual(curve.generate_internal_knots(10, 20, 30, 40, 2), [[15, 35], [15, 35]]);
  assert.equal(curve.check_if_list_of_points([[1, 2], ['3', 4]]), false);
  assert.throws(() => curve.tween_points([[0, 0]], p => p, 1), /target_points/);
  assert.deepEqual(calculate_absolute_offset({ size: { width: 75, height: 25 } }, [0.5, 0.5]), [37, 12]);
  const parameters = generate_random_curve_parameters({ size: [100, 100], web: true }, [1, 1], [90, 80], () => 0);
  assert.deepEqual(parameters.slice(0, 6), [1, 1, 1, 0.8, 0.85, 0.25]);
  assert.equal(parameters[7], 35);
  assert.equal(generate_random_curve_parameters({ size: [100, 100] }, [20, 20], [23, 24], () => 0)[7], 5);
});

test('desktop positional movement sends every supplied sample and the final destination', async () => {
  const events = [];
  const cursor = new SystemCursor({
    adapter: {
      position: () => [10, 10],
      move: (x, y) => events.push([x, y]),
      down() {},
      up() {},
    },
  });
  assert.equal(await cursor.move_to([15, 17], 0, { points: [[10, 10], [12.8, 13.7]] }), undefined);
  assert.deepEqual(events, [[10, 10], [12, 13], [15, 17]]);
});

test('web adjustment carries fractional offset remainders between moves', async () => {
  const events = [];
  const adjuster = new WebAdjuster({
    locator() {},
    mouse: { move: (x, y) => events.push([x, y]) },
  });
  const agentCurve = { points: [[0, 0], [1.6, 2.6], [3.2, 5.2], [4.8, 6.8]] };
  const origin = [0, 0];
  assert.deepEqual(await adjuster.move_to([4.8, 6.8], origin, false, null, agentCurve), [4, 6]);
  assert.deepEqual(origin, [4.8, 6.8]);
  assert.deepEqual(events, [[0, 0], [1, 2], [2, 3], [3, 5], [4, 6], [4, 6]]);
});

test('curve utilities accept driver dimensions and preserve boundary and validation cases', async () => {
  const selenium = {
    manage: () => ({ window: () => ({ getRect: async () => ({ width: 100, height: 100 }) }) }),
  };
  const parameters = await generate_random_curve_parameters(selenium, [20, 20], [55, 70], () => 0);
  assert.deepEqual(parameters.slice(0, 3), [20, 20, 1]);
  assert.equal(parameters.at(-1), 35);
  assert.deepEqual(await calculate_absolute_offset({ getRect: async () => ({ width: 21, height: 19 }) }, [0.5, 0.5]),
    [10, 9]);
  const curve = new AgentMouseTrajectory([0, 0], [10, 10], { random: () => 0.5 });
  assert.deepEqual(curve.generate_internal_knots(10, 10, 20, 20, 1), [[5, 10]]);
  assert.throws(() => curve.generate_internal_knots(10.5, 10.5, 20, 20, 1), /empty boundary range/);
  assert.equal(curve.check_if_list_of_points([new Float64Array([1, 2])]), true);
  assert.equal(curve.check_if_list_of_points(Array(1)), false);
  assert.throws(() => curve.distort_points([[0, 0], [1, 1]], 0, 1, NaN), /frequency/);
  assert.throws(() => curve.tween_points([[0, 0]], () => NaN, 2), /invalid point index/);
});

test('Selenium submits a positional click sequence with holds and pauses in one action', async () => {
  const calls = [];
  const actions = {
    press(button) { calls.push(['press', button]); return this; },
    release(button) { calls.push(['release', button]); return this; },
    pause(ms) { calls.push(['pause', ms]); return this; },
    perform() { calls.push(['perform']); },
  };
  const cursor = new WebCursor({ actions: () => actions, executeScript() {} });
  assert.equal(await cursor.click(2, 0.025), true);
  assert.equal(await cursor.click(-1), true);
  assert.deepEqual(calls.map(([type]) => type),
    ['press', 'pause', 'release', 'pause', 'press', 'pause', 'release', 'pause', 'perform']);
  assert.deepEqual(calls[1], ['pause', 25]);
  assert.deepEqual(calls[5], ['pause', 25]);
  for (const index of [3, 7]) assert.ok(calls[index][1] >= 170 && calls[index][1] <= 280);
});

test('a browser curve that leaves the viewport falls back to the visible center of its element', async () => {
  const element = {
    boundingBox: () => ({ x: 80, y: 30, width: 40, height: 30 }),
    scrollIntoViewIfNeeded() {},
  };
  const moves = [];
  const adjuster = new WebAdjuster({
    locator: () => element,
    viewportSize: () => ({ width: 100, height: 100 }),
    mouse: { move: (x, y) => moves.push([x, y]) },
  });
  const curve = { points: [[0, 0], [120, 45], [90, 45]] };
  assert.deepEqual(await adjuster.move_to(element, null, false, [0.2, 0.5], curve), [90, 45]);
  assert.deepEqual(moves, [[0, 0], [90, 45]]);
});

test('the positional desktop fail-safe stops movement and releases a held button', async () => {
  let held = false;
  const events = [];
  const cursor = new SystemCursor({
    adapter: {
      position: () => [10, 10],
      atPrimaryCorner: () => held,
      move() {},
      down() { held = true; events.push('down'); },
      up() { held = false; events.push('up'); },
    },
  });
  await assert.rejects(cursor.drag_and_drop([10, 10], [20, 20], [0, 0]), { name: 'FailSafeError' });
  assert.deepEqual(events, ['down', 'up']);
  assert.equal(held, false);
});

test('the portable backend maps mouse actions and display corners to the native provider', async () => {
  const events = [];
  const mouse = {
    getPosition: () => ({ x: 0, y: 49 }),
    setPosition: ({ x, y }) => events.push(['move', x, y]),
    pressButton: (button) => events.push(['down', button]),
    releaseButton: (button) => events.push(['up', button]),
    scrollLeft: (amount) => events.push(['left', amount]),
    scrollDown: (amount) => events.push(['downward', amount]),
  };
  const pointer = createPortablePointer(async () => ({
    mouse,
    screen: { width: () => 100, height: () => 50 },
    Point: class { constructor(x, y) { Object.assign(this, { x, y }); } },
    Button: { LEFT: 0 },
  }));
  assert.deepEqual(await pointer.position(), [0, 49]);
  assert.equal(await pointer.atPrimaryCorner(), true);
  await pointer.move(11, 16);
  await pointer.down('left');
  await pointer.up('left');
  await pointer.scroll(-120, 240);
  assert.deepEqual(events, [['move', 11, 16], ['down', 0], ['up', 0], ['left', 1], ['downward', 2]]);
  pointer.close();
  await assert.rejects(pointer.position(), /closed/);
});

test('the recorder exports a script for moves, clicks, and drags in order', () => {
  const script = renderRecordedScript([
    { type: 'move', from: [1, 2] },
    { type: 'click', from: [3, 4] },
    { type: 'drag', from: [5, 6], to: [7, 8] },
  ]);
  assert.match(script, /await cursor\.move_to\(\[1,2\]\);\n  await cursor\.click_on\(\[3,4\]\);/);
  assert.match(script, /await cursor\.drag_and_drop\(\[5,6\], \[7,8\]\);\n} finally {/);
  assert.match(script, /await cursor\.close\(\);/);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AgentMouseTrajectory, BezierCalculator, SystemCursor, WebAdjuster,
  calculate_absolute_offset, generate_random_curve_parameters,
} from 'agent-cursor';
import { renderRecordedScript } from '../src/recorder/agent-cursor-recorder.js';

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
  assert.deepEqual(await adjuster.move_to([4.8, 6.8], null, false, null, agentCurve), [4, 6]);
  assert.deepEqual(events, [[0, 0], [1, 2], [2, 3], [3, 5], [4, 6], [4, 6]]);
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

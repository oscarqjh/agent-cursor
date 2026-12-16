const inOut = (input) => (progress) =>
  progress < 0.5 ? input(progress * 2) / 2 : 1 - input(2 - progress * 2) / 2;
const easeInExpo = (n) => n === 0 ? 0 : 2 ** (10 * (n - 1));
const easeInCirc = (n) => 1 - Math.sqrt(1 - n ** 2);
const tweens = [
  (n) => n === 1 ? 1 : 1 - 2 ** (-10 * n),
  inOut((n) => n ** 5),
  (n) => (1 - Math.cos(Math.PI * n)) / 2,
  inOut((n) => n ** 4),
  inOut(easeInExpo),
  inOut((n) => n ** 3),
  inOut(easeInCirc),
  (n) => n,
  (n) => Math.sin(Math.PI * n / 2),
  (n) => 1 - (1 - n) ** 4,
  (n) => 1 - (1 - n) ** 5,
  (n) => 1 - (1 - n) ** 3,
  (n) => Math.sqrt(1 - (n - 1) ** 2),
];

export function calculate_absolute_offset(element, [x, y]) {
  if (typeof element.getRect === 'function') {
    return element.getRect().then((bounds) => calculate_absolute_offset(bounds, [x, y]));
  }
  if (typeof element.boundingBox === 'function') {
    return element.boundingBox().then((bounds) => calculate_absolute_offset(bounds, [x, y]));
  }
  const { width, height } = element.size ?? element;
  return [Math.trunc(width * x), Math.trunc(height * y)];
}

export function randomInteger(min, max, random = Math.random) {
  return min + Math.floor(random() * (max - min));
}

function chooseWeighted(values, weights, random) {
  let threshold = random() * weights.reduce((sum, weight) => sum + weight, 0);
  for (const [index, item] of values.entries()) {
    threshold -= weights[index];
    if (threshold < 0) return item;
  }
  return values.at(-1);
}

export function generate_random_curve_parameters(driver, pre_origin, post_destination, random = Math.random) {
  const { size, web = false } = driver;
  const tween = tweens[randomInteger(0, tweens.length, random)];
  const boundaries = [[20, 45], [45, 75], [75, 100]];
  const boundaryWeights = [0.2, 0.65, 15];
  let offset_boundary_x = randomInteger(...chooseWeighted(boundaries, boundaryWeights, random), random);
  let offset_boundary_y = randomInteger(...chooseWeighted(boundaries, boundaryWeights, random), random);
  let knots_count = chooseWeighted(
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    [0.15, 0.36, 0.17, 0.12, 0.08, 0.04, 0.03, 0.02, 0.015, 0.005],
    random,
  );
  const distortion_mean = randomInteger(80, 110, random) / 100;
  const distortion_st_dev = randomInteger(85, 110, random) / 100;
  const distortion_frequency = randomInteger(25, 70, random) / 100;
  const target_points = web
    ? randomInteger(...chooseWeighted([[35, 45], [45, 60], [60, 80]], [0.53, 0.32, 0.15], random), random)
    : Math.max(Math.trunc(Math.hypot(pre_origin[0] - post_destination[0], pre_origin[1] - post_destination[1])), 2);

  if (size?.every(Number.isFinite)) {
    const nearEdge = (point) => point.some((coordinate, axis) =>
      coordinate < size[axis] * 0.15 || coordinate > size[axis] * 0.85);
    if (nearEdge(pre_origin) || nearEdge(post_destination)) {
      offset_boundary_x = offset_boundary_y = knots_count = 1;
    }
  }
  return [
    offset_boundary_x, offset_boundary_y, knots_count, distortion_mean,
    distortion_st_dev, distortion_frequency, tween, target_points,
  ];
}

export function trajectoryOptions(driver, from, to, steady) {
  const [offsetX, offsetY, knots_count, mean, deviation, frequency, tween, target_points] =
    generate_random_curve_parameters(driver, from, to);
  return {
    offset_boundary_x: steady ? 10 : offsetX,
    offset_boundary_y: steady ? 10 : offsetY,
    knots_count,
    distortion_mean: steady ? 1.2 : mean,
    distortion_st_dev: steady ? 1.2 : deviation,
    distortion_frequency: steady ? 1 : frequency,
    // The cursor call sites pass tween; the generator's explicit override is tweening.
    tween,
    target_points,
  };
}

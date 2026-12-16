const inOutPower = (degree) => (progress) => {
  const n = progress * 2;
  if (n < 1) return 0.5 * n ** degree;
  const secondHalf = (n - 2) ** degree;
  return degree % 2 ? 0.5 * (secondHalf + 2) : -0.5 * (secondHalf - 2);
};
const tweens = [
  (n) => n === 1 ? 1 : 1 - 2 ** (-10 * n),
  inOutPower(5),
  (n) => -0.5 * (Math.cos(Math.PI * n) - 1),
  inOutPower(4),
  (n) => {
    if (n === 0 || n === 1) return n;
    n *= 2;
    return n < 1 ? 0.5 * 2 ** (10 * (n - 1)) : 0.5 * (-1 * 2 ** (-10 * (n - 1)) + 2);
  },
  inOutPower(3),
  (n) => {
    n *= 2;
    return n < 1 ? -0.5 * (Math.sqrt(1 - n ** 2) - 1) : 0.5 * (Math.sqrt(1 - (n - 2) ** 2) + 1);
  },
  (n) => n,
  (n) => Math.sin(n * Math.PI / 2),
  (n) => -((n - 1) ** 4 - 1),
  (n) => (n - 1) ** 5 + 1,
  (n) => (n - 1) ** 3 + 1,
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
  const calculate = (size, web) => makeParameters(size, web, pre_origin, post_destination, random);
  if (typeof driver.manage === 'function') {
    return driver.manage().window().getRect().then(({ width, height }) => calculate([width, height], true));
  }
  if (typeof driver.viewportSize === 'function') {
    const bounds = driver.viewportSize();
    if (bounds) return calculate([bounds.width, bounds.height], true);
    return driver.evaluate(() => [innerWidth, innerHeight]).then(size => calculate(size, true));
  }
  if (typeof driver.size === 'function') {
    const size = driver.size();
    return typeof size?.then === 'function' ? size.then(value => calculate(value, driver.web)) : calculate(size, driver.web);
  }
  return calculate(driver.size, driver.web);
}

function makeParameters(size, web, pre_origin, post_destination, random) {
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
  const [dx, dy] = pre_origin.map((coordinate, axis) => coordinate - post_destination[axis]);
  const target_points = web
    ? randomInteger(...chooseWeighted([[35, 45], [45, 60], [60, 80]], [0.53, 0.32, 0.15], random), random)
    : Math.max(Math.trunc(Math.sqrt(dx ** 2 + dy ** 2)), 2);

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

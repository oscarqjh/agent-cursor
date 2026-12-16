const easeOutQuad = (progress) => -progress * (progress - 2);

export class AgentMouseTrajectory {
  constructor(from_point, to_point, options = {}) {
    this.from_point = from_point;
    this.to_point = to_point;
    this.random = options.random ?? Math.random;
    this.points = this.generate_curve(options);
  }

  generate_curve({
    offset_boundary_x = 80,
    offset_boundary_y = 80,
    left_boundary = Math.min(this.from_point[0], this.to_point[0]),
    right_boundary = Math.max(this.from_point[0], this.to_point[0]),
    down_boundary = Math.min(this.from_point[1], this.to_point[1]),
    up_boundary = Math.max(this.from_point[1], this.to_point[1]),
    knots_count = 2,
    distortion_mean = 1,
    distortion_st_dev = 1,
    distortion_frequency = 0.5,
    tweening = easeOutQuad,
    target_points = 100,
  } = {}) {
    const knots = this.generate_internal_knots(
      left_boundary - offset_boundary_x, right_boundary + offset_boundary_x,
      down_boundary - offset_boundary_y, up_boundary + offset_boundary_y, knots_count,
    );
    const points = this.generate_points(knots);
    const distorted = this.distort_points(points, distortion_mean, distortion_st_dev, distortion_frequency);
    return this.tween_points(distorted, tweening, target_points);
  }

  generate_internal_knots(left, right, down, up, count) {
    if (![left, right, down, up].every(AgentMouseTrajectory.check_if_numeric)) {
      throw new TypeError('Boundaries must be numeric values');
    }
    if (!Number.isInteger(count) || count < 0) count = 0;
    if (left > right || down > up) throw new RangeError('Lower boundaries must not exceed upper boundaries');

    const sample = (minimum, maximum, integerBounds) => {
      minimum = Math.trunc(minimum);
      maximum = Math.trunc(maximum);
      if (minimum === maximum && integerBounds && minimum > 0) minimum = 0;
      if (count > 0 && minimum === maximum) throw new RangeError('Cannot sample an empty boundary range');
      return Array.from({ length: count }, () =>
        minimum + Math.floor(this.random() * (maximum - minimum)));
    };
    const integerBounds = [left, right, down, up].every(Number.isInteger);
    const xs = sample(left, right, integerBounds);
    const ys = sample(down, up, integerBounds);
    return xs.map((x, index) => [x, ys[index]]);
  }

  generate_points(knots) {
    if (!this.check_if_list_of_points(knots)) throw new TypeError('knots must be valid list of points');
    const [fromX, fromY] = this.from_point;
    const [toX, toY] = this.to_point;
    const count = Math.trunc(Math.max(Math.abs(fromX - toX), Math.abs(fromY - toY), 2));
    return BezierCalculator.calculate_points_in_curve(count, [this.from_point, ...knots, this.to_point]);
  }

  distort_points(points, mean, deviation, frequency) {
    if (![mean, deviation, frequency].every(AgentMouseTrajectory.check_if_numeric)) {
      throw new TypeError('Distortions must be numeric');
    }
    if (!this.check_if_list_of_points(points) || points.length === 0) {
      throw new TypeError('points must be valid list of points');
    }
    if (frequency < 0 || frequency > 1) throw new RangeError('distortion_frequency must be in range [0,1]');
    if (deviation < 0) throw new RangeError('distortion_st_dev must be nonnegative');

    const interior = points.slice(1, -1).map(([x, y]) => {
      if (this.random() >= frequency) return [x, y];
      const normal = Math.sqrt(-2 * Math.log(1 - this.random())) * Math.cos(2 * Math.PI * this.random());
      return [x, y + (mean + deviation * normal)];
    });
    return [points[0], ...interior, points.at(-1)];
  }

  tween_points(points, tween, count) {
    if (!this.check_if_list_of_points(points) || points.length === 0) {
      throw new TypeError('List of points not valid');
    }
    if (!Number.isInteger(count) || count < 2) {
      throw new RangeError('target_points must be an integer greater or equal to 2');
    }
    return Array.from({ length: count }, (_, index) => {
      const sample = Math.trunc(tween(index / (count - 1)) * (points.length - 1));
      const point = points.at(sample);
      if (!point) throw new RangeError('Tween produced an invalid point index');
      return point;
    });
  }

  static check_if_numeric(value) {
    return typeof value === 'number';
  }

  check_if_list_of_points(points) {
    return Array.isArray(points) && points.every(point =>
      Array.isArray(point) && point.length === 2 && point.every(AgentMouseTrajectory.check_if_numeric));
  }
}

export class BezierCalculator {
  static binomial(n, k) {
    if (!Number.isInteger(n) || !Number.isInteger(k) || k < 0 || k > n) {
      throw new RangeError('Expected integers with 0 <= k <= n');
    }
    const terms = Math.min(k, n - k);
    let result = 1;
    for (let index = 1; index <= terms; index += 1) {
      result = result * (n - index + 1) / index;
    }
    return result;
  }

  static bernstein_polynomial_point(x, i, n) {
    return BezierCalculator.binomial(n, i) * x ** i * (1 - x) ** (n - i);
  }

  static bernstein_polynomial(points) {
    const degree = points.length - 1;
    const coefficients = points.map((_, index) => BezierCalculator.binomial(degree, index));
    return (progress) => {
      let x = 0;
      let y = 0;
      for (const [index, point] of points.entries()) {
        const weight = coefficients[index] * progress ** index * (1 - progress) ** (degree - index);
        x += point[0] * weight;
        y += point[1] * weight;
      }
      return [x, y];
    };
  }

  static calculate_points_in_curve(count, points) {
    if (count === 1) throw new RangeError('A curve requires at least two samples');
    const bernstein = BezierCalculator.bernstein_polynomial(points);
    return Array.from({ length: count }, (_, index) => bernstein(index / (count - 1)));
  }
}

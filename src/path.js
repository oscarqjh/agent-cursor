export function readPoint(value, label = 'point') {
  if (!Array.isArray(value) || value.length !== 2 ||
      !Number.isFinite(value[0]) || !Number.isFinite(value[1])) {
    throw new TypeError(`${label} must be an [x, y] pair of finite numbers`);
  }
  return [...value];
}

// Blend a straight or quadratic Bézier path with smoothstep easing.
export function generatePath(from, to, { steps = 12, controlPoint } = {}) {
  const start = readPoint(from, 'from');
  const end = readPoint(to, 'to');
  const control = controlPoint === undefined ? undefined : readPoint(controlPoint, 'controlPoint');
  if (!Number.isSafeInteger(steps) || steps < 1 || steps > 10_000) {
    throw new RangeError('steps must be an integer from 1 to 10000');
  }
  return Array.from({ length: steps + 1 }, (_, index) => {
    if (index === 0) return start;
    if (index === steps) return end;

    const progress = index / steps;
    const t = progress ** 2 * (3 - 2 * progress);
    const u = 1 - t;
    return start.map((coordinate, axis) => control
      ? u ** 2 * coordinate + 2 * u * t * control[axis] + t ** 2 * end[axis]
      : u * coordinate + t * end[axis]);
  });
}

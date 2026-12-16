import { setTimeout as delay } from 'node:timers/promises';
import { generatePath, readPoint } from './path.js';
import { AgentMouseTrajectory } from './utilities/agent-curve-generator.js';
import { trajectoryOptions } from './utilities/calculate-and-randomize.js';

function milliseconds(value, name) {
  if (!Number.isFinite(value) || value < 0 || value > 2 ** 31 - 1) {
    throw new RangeError(`${name} must be a nonnegative duration in milliseconds`);
  }
}

function checkButton(button) {
  if (!['left', 'middle', 'right'].includes(button)) {
    throw new RangeError('button must be left, middle, or right');
  }
}

export class Cursor {
  #pending = Promise.resolve();

  constructor(pointer) {
    for (const method of ['position', 'move', 'down', 'up']) {
      if (typeof pointer?.[method] !== 'function') {
        throw new TypeError(`pointer must implement ${method}()`);
      }
    }
    this.pointer = pointer;
  }

  enqueue(action) {
    const result = this.#pending.then(action);
    this.#pending = result.catch(() => {});
    return result;
  }

  async resolveTarget(target, { absoluteOffset = false }, origin) {
    const point = readPoint(target, 'target');
    if (!absoluteOffset) return point;
    const [x, y] = origin;
    return [x + point[0], y + point[1]];
  }

  async curvePoints(origin, destination, { agentCurve, steady = false } = {}) {
    if (agentCurve) return agentCurve.points;
    const geometry = { size: await this.pointer.size?.(), web: this.pointer.web };
    return new AgentMouseTrajectory(
      origin, destination, trajectoryOptions(geometry, origin, destination, steady),
    ).points;
  }

  async move(target, options) {
    const { duration = 160, steps, controlPoint, agentCurve } = options;
    milliseconds(duration, 'duration');
    const origin = await this.pointer.position();
    const destination = await this.resolveTarget(target, options, origin);
    const manualPath = !agentCurve && (steps !== undefined || controlPoint !== undefined || duration === 0);
    if (origin[0] === destination[0] && origin[1] === destination[1] && !agentCurve && controlPoint === undefined) {
      return destination;
    }
    const path = manualPath
      ? generatePath(origin, destination, { steps: steps ?? (duration === 0 ? 1 : undefined), controlPoint })
      : await this.curvePoints(origin, destination, options);
    await this.movePath(path.slice(1), duration);
    return destination;
  }

  async movePath(path, duration) {
    milliseconds(duration, 'duration');
    const startedAt = performance.now();
    const stepDuration = duration / path.length;
    for (const [index, point] of path.entries()) {
      const remaining = startedAt + stepDuration * (index + 1) - performance.now();
      if (remaining >= 1) await delay(remaining);
      await this.pointer.move(...point);
    }
  }

  position() {
    return this.enqueue(() => this.pointer.position());
  }

  moveTo(target, options = {}) {
    return this.enqueue(() => this.move(target, options));
  }

  moveByOffset(x, y, options = {}) {
    return this.moveTo([x, y], { ...options, absoluteOffset: true });
  }

  async press({
    button = 'left', clicks = 1, clickDuration = 0, pauseAfterClick, incrementClickCount = true,
  } = {}) {
    checkButton(button);
    milliseconds(clickDuration, 'clickDuration');
    if (!Number.isSafeInteger(clicks) || clicks < 0) {
      throw new RangeError('clicks must be a nonnegative integer');
    }

    for (let count = 1; count <= clicks; count += 1) {
      const clickCount = incrementClickCount ? count : 1;
      await this.pointer.down(button, clickCount);
      try {
        if (clickDuration > 0) await delay(clickDuration);
      } finally {
        await this.pointer.up(button, clickCount);
      }
      if (pauseAfterClick) await delay(pauseAfterClick());
    }
  }

  click(options = {}) {
    return this.enqueue(() => this.press(options));
  }

  clickOn(target, options = {}) {
    return this.enqueue(async () => {
      await this.move(target, options);
      await this.press(options);
    });
  }

  dragAndDrop(from, to, options = {}) {
    return this.enqueue(async () => {
      const { button = 'left', fromOptions = {}, toOptions = {} } = options;
      await this.move(from, fromOptions);
      await this.withButtonHeld(button, () => this.move(to, toOptions));
    });
  }

  async withButtonHeld(button, action) {
    checkButton(button);
    await this.pointer.down(button, 1);
    try {
      await action();
    } finally {
      await this.pointer.up(button, 1);
    }
  }

  scroll(deltaX, deltaY) {
    return this.enqueue(async () => {
      readPoint([deltaX, deltaY], 'scroll delta');
      if (typeof this.pointer.scroll !== 'function') {
        throw new Error('This pointer adapter does not support scrolling');
      }
      await this.pointer.scroll(deltaX, deltaY);
    });
  }
}

import { setTimeout as delay } from 'node:timers/promises';
import { generatePath, readPoint } from './path.js';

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

  async move(target, options) {
    const { duration = 160, steps = duration === 0 ? 1 : undefined, controlPoint } = options;
    milliseconds(duration, 'duration');
    const origin = await this.pointer.position();
    const destination = await this.resolveTarget(target, options, origin);
    const path = generatePath(origin, destination, { steps, controlPoint });
    if (origin[0] === destination[0] && origin[1] === destination[1] && controlPoint === undefined) {
      return destination;
    }
    const startedAt = performance.now();
    const stepDuration = duration / (path.length - 1);
    for (let index = 1; index < path.length; index += 1) {
      const remaining = startedAt + stepDuration * index - performance.now();
      if (remaining >= 1) await delay(remaining);
      await this.pointer.move(...path[index]);
    }
    return destination;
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

  async press({ button = 'left', clicks = 1, clickDuration = 0 } = {}) {
    checkButton(button);
    milliseconds(clickDuration, 'clickDuration');
    if (!Number.isSafeInteger(clicks) || clicks < 1) {
      throw new RangeError('clicks must be a positive integer');
    }

    for (let count = 1; count <= clicks; count += 1) {
      await this.pointer.down(button, count);
      try {
        if (clickDuration > 0) await delay(clickDuration);
      } finally {
        await this.pointer.up(button, count);
      }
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
      checkButton(button);
      await this.move(from, fromOptions);
      await this.pointer.down(button, 1);
      try {
        await this.move(to, toOptions);
      } finally {
        await this.pointer.up(button, 1);
      }
    });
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

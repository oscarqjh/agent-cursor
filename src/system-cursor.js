import { setTimeout as delay } from 'node:timers/promises';
import { Cursor } from './cursor.js';
import { WindowsPointer } from './windows-pointer.js';
import { createPortablePointer } from './portable-pointer.js';
import { readPoint } from './path.js';

export class SystemCursor extends Cursor {
  #failSafe;
  #positionalPause = 0;

  constructor({ adapter, failSafe = true } = {}) {
    super(adapter ?? (process.platform === 'win32' ? new WindowsPointer() : createPortablePointer()));
    this.#failSafe = failSafe;
  }

  static async move_to(point, duration = null, agent_curve = null, steady = false) {
    const cursor = new SystemCursor();
    try {
      return await cursor.move_to(point, duration, agent_curve, steady);
    } finally {
      await cursor.close();
    }
  }

  async #checkFailSafe() {
    if (!this.#failSafe) return;
    const atCorner = await this.pointer.atPrimaryCorner?.();
    if (atCorner) {
      const error = new Error('The pointer reached a corner of the primary display');
      error.name = 'FailSafeError';
      throw error;
    }
  }

  async #moveInSeconds(point, duration, agent_curve, steady) {
    const destination = readPoint(point);
    const origin = await this.pointer.position();
    const path = await this.curvePoints(origin, destination, { agentCurve: agent_curve, steady });
    const seconds = duration ?? (0.5 + Math.random() * 1.5);
    const milliseconds = seconds * 1000;
    if (!Number.isFinite(milliseconds) || milliseconds < 0 || milliseconds > 2 ** 31 - 1) {
      throw new RangeError('duration must be a nonnegative number of seconds');
    }
    if (!path.length) throw new RangeError('agent_curve must contain at least one point');
    this.#positionalPause = milliseconds / path.length;
    const start = performance.now();
    for (const [index, sample] of [...path, destination].entries()) {
      await this.#checkFailSafe();
      await this.pointer.move(...sample.map(Math.trunc));
      const remaining = start + this.#positionalPause * (index + 1) - performance.now();
      if (remaining >= 1) await delay(remaining);
    }
  }

  move_to(point, duration = null, agent_curve = null, steady = false) {
    return this.enqueue(() => this.#moveInSeconds(point, duration, agent_curve, steady));
  }

  click_on(point, clicks = 1, click_duration = 0, steady = false) {
    return this.enqueue(async () => {
      await this.#moveInSeconds(point, null, null, steady);
      if (!Number.isInteger(clicks)) throw new TypeError('clicks must be an integer');
      const hold = click_duration * 1000;
      if (clicks > 0 && (!Number.isFinite(hold) || hold < 0 || hold > 2 ** 31 - 1)) {
        throw new RangeError('click_duration must be a nonnegative number of seconds');
      }
      for (let count = 0; count < clicks; count += 1) {
        await this.#withPositionalButtonHeld(async () => {
          if (hold > 0) await delay(hold);
        });
        await delay(170 + Math.random() * 110);
      }
    });
  }

  async #pauseAfterInput() {
    if (this.#positionalPause > 0) await delay(this.#positionalPause);
  }

  async #withPositionalButtonHeld(action) {
    await this.#checkFailSafe();
    await this.pointer.down('left', 1);
    try {
      await this.#pauseAfterInput();
      await action();
      await this.#checkFailSafe();
    } finally {
      await this.pointer.up('left', 1);
      await this.#pauseAfterInput();
    }
  }

  drag_and_drop(from_point, to_point, duration = null, steady = false) {
    return this.enqueue(async () => {
      if (Array.isArray(duration) && duration.length !== 2) {
        throw new RangeError('drag duration must contain two values');
      }
      const halves = typeof duration === 'number' ? duration / 2 : null;
      const [first, second] = Array.isArray(duration) ? duration : [halves, halves];
      await this.#moveInSeconds(from_point, first, null, false);
      await this.#withPositionalButtonHeld(() => this.#moveInSeconds(to_point, second, null, steady));
    });
  }

  close() {
    return this.enqueue(() => this.pointer.close?.());
  }
}

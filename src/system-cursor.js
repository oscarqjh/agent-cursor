import { Cursor } from './cursor.js';
import { WindowsPointer } from './windows-pointer.js';
import { readPoint } from './path.js';

export class SystemCursor extends Cursor {
  constructor({ adapter } = {}) {
    super(adapter ?? new WindowsPointer());
  }

  static async move_to(point, duration = null, agent_curve = null, steady = false) {
    const cursor = new SystemCursor();
    try {
      return await cursor.move_to(point, duration, agent_curve, steady);
    } finally {
      await cursor.close();
    }
  }

  async #moveInSeconds(point, duration, agent_curve, steady) {
    const destination = readPoint(point);
    const origin = await this.pointer.position();
    const path = await this.curvePoints(origin, destination, { agentCurve: agent_curve, steady });
    const seconds = duration ?? (0.5 + Math.random() * 1.5);
    await this.movePath([...path, destination].map((point) => point.map(Math.trunc)), seconds * 1000);
  }

  move_to(point, duration = null, agent_curve = null, steady = false) {
    return this.enqueue(() => this.#moveInSeconds(point, duration, agent_curve, steady));
  }

  click_on(point, clicks = 1, click_duration = 0, steady = false) {
    return this.enqueue(async () => {
      await this.#moveInSeconds(point, null, null, steady);
      await this.press({
        clicks, clickDuration: click_duration * 1000, incrementClickCount: false,
        pauseAfterClick: () => 170 + Math.random() * 110,
      });
    });
  }

  drag_and_drop(from_point, to_point, duration = null, steady = false) {
    return this.enqueue(async () => {
      const [first, second] = Array.isArray(duration) ? duration : [duration / 2, duration / 2];
      await this.#moveInSeconds(from_point, duration === null ? null : first, null, false);
      await this.withButtonHeld('left', () =>
        this.#moveInSeconds(to_point, duration === null ? null : second, null, steady));
    });
  }

  close() {
    return this.enqueue(() => this.pointer.close?.());
  }
}

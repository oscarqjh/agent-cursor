import { Cursor } from './cursor.js';
import { readPoint } from './path.js';
import { randomInteger } from './utilities/calculate-and-randomize.js';
import { createWebPointer, WebAdjuster } from './utilities/web-adjuster.js';

export class WebCursor extends Cursor {
  constructor(driver, { initialPosition = [0, 0] } = {}) {
    const pointer = createWebPointer(driver, initialPosition);
    super(pointer);
    this.agent = new WebAdjuster(driver, { initialPosition, pointer });
    this.origin_coordinates = [...initialPosition];
  }

  #element(target) {
    const element = this.agent.element(target);
    if (!element) throw new TypeError('target must be a web element, selector, or [x, y]');
    return element;
  }

  async resolveTarget(target, options, origin) {
    if (Array.isArray(target)) return super.resolveTarget(target, options, origin);
    const { relativePosition = [0.5, 0.5], timeout } = options;
    const [x, y] = readPoint(relativePosition, 'relativePosition');
    if ([x, y].some((fraction) => fraction < 0 || fraction > 1)) {
      throw new RangeError('relativePosition values must be between 0 and 1');
    }
    const element = this.#element(target);
    await this.pointer.scrollIntoView(element, { timeout });
    const bounds = await this.pointer.bounds(element, { timeout });
    if (!bounds || bounds.width <= 0 || bounds.height <= 0) {
      throw new Error('Target element has no visible bounds');
    }
    // Keep the far edge inside the element while accepting values up to 1.
    return [
      bounds.x + Math.min(x * bounds.width, bounds.width - Math.min(1, bounds.width / 2)),
      bounds.y + Math.min(y * bounds.height, bounds.height - Math.min(1, bounds.height / 2)),
    ];
  }

  async move(target, options) {
    const destination = await super.move(target, options);
    this.origin_coordinates = this.pointer.position();
    this.agent.origin_coordinate = [...this.origin_coordinates];
    return destination;
  }

  scrollIntoViewOfElement(target, { timeout } = {}) {
    return this.enqueue(() => this.pointer.scrollIntoView(this.#element(target), { timeout }));
  }

  async controlScrollBar(target, amount, { orientation = 'horizontal', ...options } = {}) {
    if (!Number.isFinite(amount) || amount < 0 || amount > 1) {
      throw new RangeError('amount must be between 0 and 1');
    }
    if (!['horizontal', 'vertical'].includes(orientation)) {
      throw new RangeError('orientation must be horizontal or vertical');
    }
    const relativePosition = orientation === 'horizontal' ? [amount, 0.5] : [0.5, amount];
    return this.clickOn(this.#element(target), { ...options, relativePosition });
  }

  showCursor() {
    return this.enqueue(() => this.pointer.evaluate(() => {
      const installed = Symbol.for('agent-cursor-marker');
      if (document[installed]) return;
      document[installed] = true;
      let dot;
      document.addEventListener('mousemove', ({ clientX, clientY }) => {
        if (!dot) {
          dot = document.createElement('div');
          dot.setAttribute('data-agent-cursor', '');
          dot.setAttribute('aria-hidden', 'true');
          Object.assign(dot.style, {
            position: 'fixed',
            width: '5px',
            height: '5px',
            borderRadius: '50%',
            background: 'red',
            pointerEvents: 'none',
            zIndex: '2147483647',
          });
          document.body.append(dot);
        }
        dot.style.left = `${clientX}px`;
        dot.style.top = `${clientY}px`;
      });
    }));
  }

  async #scroll(target) {
    if (Array.isArray(target)) return true;
    if (!target) {
      console.log('Incorrect element or coordinate values');
      return false;
    }
    const scrollIntoView = this.pointer.scrollIntoViewPositional ?? this.pointer.scrollIntoView;
    await scrollIntoView.call(this.pointer, target);
    return true;
  }

  async #moveTo(element, relative_position, absolute_offset, origin_coordinates, steady) {
    const target = Array.isArray(element) ? element : this.agent.element(element);
    if (!await this.#scroll(target)) return false;
    this.origin_coordinates = await this.agent.move_to(
      target, origin_coordinates ?? this.origin_coordinates, absolute_offset, relative_position, null, steady,
    );
    return this.origin_coordinates;
  }

  move_to(element, relative_position = null, absolute_offset = false, origin_coordinates = null, steady = false) {
    return this.enqueue(() =>
      this.#moveTo(element, relative_position, absolute_offset, origin_coordinates, steady));
  }

  async #click(number_of_clicks, click_duration) {
    if (!Number.isInteger(number_of_clicks)) throw new TypeError('number_of_clicks must be an integer');
    const clicks = Math.max(0, number_of_clicks);
    const clickDuration = click_duration * 1000;
    const pause = () => randomInteger(170, 281);
    if (clicks === 0) return true;
    if (!Number.isFinite(clickDuration) || clickDuration < 0 || clickDuration > 2 ** 31 - 1) {
      throw new RangeError('click_duration must be a nonnegative number of seconds');
    }
    if (this.pointer.clickSequence) await this.pointer.clickSequence(clicks, clickDuration, pause);
    else await this.press({ clicks, clickDuration, incrementClickCount: false, pauseAfterClick: pause });
    return true;
  }

  click(number_of_clicks = 1, click_duration = 0) {
    if (typeof number_of_clicks === 'object') return super.click(number_of_clicks);
    return this.enqueue(() => this.#click(number_of_clicks, click_duration));
  }

  click_on(
    element, number_of_clicks = 1, click_duration = 0, relative_position = null,
    absolute_offset = false, origin_coordinates = null, steady = false,
  ) {
    return this.enqueue(async () => {
      await this.#moveTo(element, relative_position, absolute_offset, origin_coordinates, steady);
      return this.#click(number_of_clicks, click_duration);
    });
  }

  move_by_offset(x, y, steady = false) {
    return this.enqueue(async () => {
      this.origin_coordinates = await this.agent.move_to([x, y], null, true, null, null, steady);
      return true;
    });
  }

  drag_and_drop(from, to, fromRelative = null, toRelative = null, steady = false) {
    return this.enqueue(async () => {
      await this.#moveTo(from, fromRelative);
      if (to == null) {
        await this.press();
      } else {
        await this.withButtonHeld('left', () => this.#moveTo(to, toRelative, false, null, steady));
      }
      return true;
    });
  }

  control_scroll_bar(element, amount_by_percentage, orientation = 'horizontal', steady = false) {
    return this.enqueue(async () => {
      await this.#moveTo(element);
      await this.withButtonHeld('left', async () => {
        const offset = randomInteger(0, 101) / 100;
        const target = orientation === 'horizontal' ? [amount_by_percentage, offset] : [offset, amount_by_percentage];
        await this.#moveTo(element, target, false, null, steady);
      });
      return true;
    });
  }

  scroll_into_view_of_element(element) {
    return this.enqueue(() => this.#scroll(Array.isArray(element) ? element : this.agent.element(element)));
  }

  show_cursor() {
    return this.showCursor();
  }
}

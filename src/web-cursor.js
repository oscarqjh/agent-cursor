import { Cursor } from './cursor.js';
import { readPoint } from './path.js';

function makePointer(page, initialPosition) {
  if (!page?.mouse || typeof page.locator !== 'function') {
    throw new TypeError('WebCursor requires a Playwright Page');
  }
  let position = readPoint(initialPosition, 'initialPosition');
  return {
    position: () => [...position],
    async move(x, y) {
      await page.mouse.move(x, y);
      position = [x, y];
    },
    down: (button, clickCount) => page.mouse.down({ button, clickCount }),
    up: (button, clickCount) => page.mouse.up({ button, clickCount }),
    scroll: (x, y) => page.mouse.wheel(x, y),
  };
}

export class WebCursor extends Cursor {
  #page;

  constructor(page, { initialPosition = [0, 0] } = {}) {
    super(makePointer(page, initialPosition));
    this.#page = page;
  }

  #element(target) {
    const element = typeof target === 'string' ? this.#page.locator(target) : target;
    if (typeof element?.scrollIntoViewIfNeeded !== 'function' ||
        typeof element?.boundingBox !== 'function') {
      throw new TypeError('target must be a Playwright locator, element handle, selector, or [x, y]');
    }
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
    await element.scrollIntoViewIfNeeded({ timeout });
    const bounds = await element.boundingBox({ timeout });
    if (!bounds || bounds.width <= 0 || bounds.height <= 0) {
      throw new Error('Target element has no visible bounds');
    }
    // Keep the far edge inside the element while accepting values up to 1.
    return [
      bounds.x + Math.min(x * bounds.width, bounds.width - Math.min(1, bounds.width / 2)),
      bounds.y + Math.min(y * bounds.height, bounds.height - Math.min(1, bounds.height / 2)),
    ];
  }

  scrollIntoViewOfElement(target, { timeout } = {}) {
    return this.enqueue(() => this.#element(target).scrollIntoViewIfNeeded({ timeout }));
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
    return this.enqueue(() => this.#page.evaluate(() => {
      if (document.querySelector('[data-agent-cursor]')) return;
      const dot = document.createElement('div');
      dot.setAttribute('data-agent-cursor', '');
      dot.setAttribute('aria-hidden', 'true');
      Object.assign(dot.style, {
        position: 'fixed',
        top: '0',
        left: '0',
        width: '8px',
        height: '8px',
        borderRadius: '50%',
        background: 'red',
        pointerEvents: 'none',
        zIndex: '2147483647',
        visibility: 'hidden',
      });
      document.documentElement.append(dot);
      document.addEventListener('mousemove', ({ clientX, clientY }) => {
        dot.style.transform = `translate(${clientX - 4}px, ${clientY - 4}px)`;
        dot.style.visibility = 'visible';
      });
    }));
  }
}

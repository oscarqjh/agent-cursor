import { setTimeout as delay } from 'node:timers/promises';
import { readPoint } from '../path.js';
import { AgentMouseTrajectory } from './agent-curve-generator.js';
import { calculate_absolute_offset, randomInteger, trajectoryOptions } from './calculate-and-randomize.js';

function scrollElementToCenter(element) {
  const { top, left, bottom, right } = element.getBoundingClientRect();
  const document = element.ownerDocument;
  const window = document.defaultView;
  const width = window.innerWidth || document.documentElement.clientWidth;
  const height = window.innerHeight || document.documentElement.clientHeight;
  if (top >= 0 && left >= 0 && bottom <= height && right <= width) return false;
  element.scrollIntoView({ behavior: 'smooth', block: 'center' });
  return true;
}

export function createWebPointer(driver, initialPosition) {
  let position = readPoint(initialPosition, 'initialPosition');
  const track = {
    web: true,
    position: () => [...position],
  };

  if (driver?.mouse && typeof driver.locator === 'function') {
    const size = async () => {
      const bounds = driver.viewportSize?.() ?? await driver.evaluate?.(() => ({
        width: innerWidth, height: innerHeight,
      }));
      return bounds && [bounds.width, bounds.height];
    };
    return {
      ...track,
      size,
      viewport: size,
      async move(x, y) {
        await driver.mouse.move(x, y);
        position = [x, y];
      },
      down: (button, clickCount) => driver.mouse.down({ button, clickCount }),
      up: (button, clickCount) => driver.mouse.up({ button, clickCount }),
      scroll: (x, y) => driver.mouse.wheel(x, y),
      element: (target) => typeof target === 'string' ? driver.locator(target) : target,
      bounds: (target, options) => target.boundingBox(options),
      scrollIntoView: (target, options) => target.scrollIntoViewIfNeeded(options),
      async scrollIntoViewPositional(target) {
        if (typeof target.evaluate !== 'function') return target.scrollIntoViewIfNeeded();
        if (await target.evaluate(scrollElementToCenter)) await delay(800 + Math.random() * 600);
      },
      isElement: (target) => typeof target?.boundingBox === 'function' &&
        typeof target?.scrollIntoViewIfNeeded === 'function',
      evaluate: (callback) => driver.evaluate(callback),
    };
  }

  if (typeof driver?.actions !== 'function' || typeof driver.executeScript !== 'function') {
    throw new TypeError('Expected a Selenium WebDriver or Playwright Page');
  }
  const buttons = { left: 0, middle: 1, right: 2 };
  let duration;
  const moveDuration = async () => duration ??=
    (await driver.getCapabilities()).getBrowserName() === 'firefox' ? 1 : 0;
  return {
    ...track,
    async size() {
      const { width, height } = await driver.manage().window().getRect();
      return [width, height];
    },
    viewport: () => driver.executeScript(() => [innerWidth, innerHeight]),
    async move(x, y) {
      const action = driver.actions();
      const coordinates = [Math.trunc(x), Math.trunc(y)];
      action.move({ x: coordinates[0], y: coordinates[1], origin: 'viewport', duration: await moveDuration() });
      await action.perform();
      position = coordinates;
    },
    async moveOffsets(offsets) {
      const action = driver.actions();
      const duration = await moveDuration();
      for (const [x, y] of offsets) {
        action.move({ x, y, origin: 'pointer', duration });
      }
      await action.perform();
      for (const [x, y] of offsets) position = [position[0] + x, position[1] + y];
    },
    down: (button) => driver.actions().press(buttons[button]).perform(),
    up: (button) => driver.actions().release(buttons[button]).perform(),
    async clickSequence(count, duration, pause) {
      if (!count) return;
      const actions = driver.actions();
      for (let index = 0; index < count; index += 1) {
        actions.press(buttons.left);
        if (duration > 0) actions.pause(Math.trunc(duration));
        actions.release(buttons.left).pause(pause());
      }
      await actions.perform();
    },
    scroll: (x, y) => driver.actions().scroll(...position, Math.trunc(x), Math.trunc(y), 'viewport', 0).perform(),
    element: (target) => typeof target === 'string' ? driver.findElement({ css: target }) : target,
    bounds: (target) => driver.executeScript(function (element) {
      const { left, top, width, height } = element.getBoundingClientRect();
      return { x: left, y: top, width, height };
    }, target),
    async positionalBounds(target) {
      const [position, { width, height }] = await Promise.all([
        driver.executeScript(function (element) {
          const { left, top } = element.getBoundingClientRect();
          return { x: left, y: top };
        }, target),
        target.getRect(),
      ]);
      return { ...position, width, height };
    },
    async scrollIntoView(target) {
      const scrolled = await driver.executeScript(scrollElementToCenter, target);
      if (scrolled) await delay(800 + Math.random() * 600);
    },
    isElement: (target) => typeof target?.getRect === 'function',
    evaluate: (callback) => driver.executeScript(callback),
  };
}

export class WebAdjuster {
  constructor(driver, { initialPosition = [0, 0], pointer } = {}) {
    this.pointer = pointer ?? createWebPointer(driver, initialPosition);
    this.origin_coordinate = readPoint(initialPosition, 'initialPosition');
  }

  element(target) {
    const element = this.pointer.element(target);
    return this.pointer.isElement(element) || (typeof target === 'string' && element) ? element : null;
  }

  async move_to(
    element_or_pos, origin_coordinates = null, absolute_offset = false,
    relative_position = null, agent_curve = null, steady = false,
  ) {
    const originState = origin_coordinates ?? this.origin_coordinate;
    const origin = readPoint(originState, 'origin_coordinates');
    let element;
    let destination;
    if (Array.isArray(element_or_pos)) {
      const coordinates = readPoint(element_or_pos);
      destination = absolute_offset ? coordinates.map((value, axis) => value + origin[axis]) : coordinates;
    } else {
      element = this.element(element_or_pos);
      if (!element) throw new TypeError('Expected a web element or [x, y]');
      const getBounds = this.pointer.positionalBounds ?? this.pointer.bounds;
      const bounds = await getBounds.call(this.pointer, element);
      if (!bounds) throw new Error('Target element has no visible bounds');
      const offset = relative_position === null
        ? [bounds.width, bounds.height].map((size) => size * (randomInteger(20, 80) / 100))
        : calculate_absolute_offset(bounds, readPoint(relative_position, 'relative_position'));
      destination = [Math.round(bounds.x) + offset[0], Math.round(bounds.y) + offset[1]];
    }

    const size = await this.pointer.size();
    const curve = agent_curve ?? new AgentMouseTrajectory(
      origin, destination, trajectoryOptions({ size, web: true }, origin, destination, steady),
    );
    const offsets = [];
    const remainder = [0, 0];
    let previous = origin;
    for (const point of curve.points) {
      const delta = point.map((value, axis) => value - previous[axis]);
      const integer = delta.map(Math.trunc);
      for (const axis of [0, 1]) remainder[axis] += delta[axis] - integer[axis];
      const carry = remainder.map((value) => Math.abs(value) > 1 ? Math.trunc(value) : 0);
      if (carry.some(Boolean)) {
        offsets.push(carry);
        for (const axis of [0, 1]) remainder[axis] -= carry[axis];
      }
      offsets.push(integer);
      previous = point;
    }
    [originState[0], originState[1]] = previous;
    offsets.push(remainder.map(Math.trunc));

    try {
      if (this.pointer.moveOffsets) await this.pointer.moveOffsets(offsets);
      else await this.#moveOffsets(offsets, size);
    } catch (error) {
      if (error.name !== 'MoveTargetOutOfBoundsError') throw error;
      if (!element && !this.pointer.moveOffsets && size &&
          destination.some((coordinate, axis) => coordinate < 0 || coordinate >= size[axis])) throw error;
      await this.#moveToFallback(element, destination);
      this.origin_coordinate = this.pointer.position();
      return [...this.origin_coordinate];
    }
    this.origin_coordinate = offsets.reduce(
      (result, offset) => result.map((value, axis) => value + offset[axis]), origin,
    );
    return [...this.origin_coordinate];
  }

  async #moveOffsets(offsets, viewport) {
    let position = this.pointer.position();
    for (const offset of offsets) {
      position = position.map((coordinate, axis) => coordinate + offset[axis]);
      if (viewport && position.some((coordinate, axis) => coordinate < 0 || coordinate >= viewport[axis])) {
        const error = new RangeError('Pointer target lies outside the viewport');
        error.name = 'MoveTargetOutOfBoundsError';
        throw error;
      }
      await this.pointer.move(...position);
    }
  }

  async #moveToFallback(element, destination) {
    if (!element) return this.pointer.move(...destination);
    const bounds = await this.pointer.bounds(element);
    const viewport = await this.pointer.viewport?.();
    const center = ['x', 'y'].map((axis, index) => {
      const start = Math.max(0, bounds[axis]);
      const end = bounds[axis] + bounds[index === 0 ? 'width' : 'height'];
      return Math.floor((start + Math.min(end, viewport?.[index] ?? Infinity)) / 2);
    });
    return this.pointer.move(...center);
  }
}

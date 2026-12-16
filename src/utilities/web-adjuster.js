import { setTimeout as delay } from 'node:timers/promises';
import { readPoint } from '../path.js';
import { AgentMouseTrajectory } from './agent-curve-generator.js';
import { calculate_absolute_offset, randomInteger, trajectoryOptions } from './calculate-and-randomize.js';

export function createWebPointer(driver, initialPosition) {
  let position = readPoint(initialPosition, 'initialPosition');
  const track = {
    web: true,
    position: () => [...position],
  };

  if (driver?.mouse && typeof driver.locator === 'function') {
    const viewport = () => driver.viewportSize?.() ?? driver.evaluate?.(() => ({
      width: innerWidth, height: innerHeight,
    }));
    return {
      ...track,
      async size() {
        const bounds = await viewport();
        return bounds && [bounds.width, bounds.height];
      },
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
    scroll: (x, y) => driver.actions().scroll(...position, Math.trunc(x), Math.trunc(y), 'viewport', 0).perform(),
    element: (target) => typeof target === 'string' ? driver.findElement({ css: target }) : target,
    bounds: (target) => driver.executeScript(function (element) {
      const { left, top, width, height } = element.getBoundingClientRect();
      return { x: left, y: top, width, height };
    }, target),
    async scrollIntoView(target) {
      const scrolled = await driver.executeScript(function (element) {
        const rect = element.getBoundingClientRect();
        if (rect.top >= 0 && rect.left >= 0 && rect.bottom <= innerHeight && rect.right <= innerWidth) {
          return false;
        }
        element.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return true;
      }, target);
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
    const origin = readPoint(origin_coordinates ?? this.origin_coordinate, 'origin_coordinates');
    let destination;
    if (Array.isArray(element_or_pos)) {
      const coordinates = readPoint(element_or_pos);
      destination = absolute_offset ? coordinates.map((value, axis) => value + origin[axis]) : coordinates;
    } else {
      const element = this.element(element_or_pos);
      if (!element) throw new TypeError('Expected a web element or [x, y]');
      const bounds = await this.pointer.bounds(element);
      if (!bounds) throw new Error('Target element has no visible bounds');
      const offset = relative_position === null
        ? [bounds.width, bounds.height].map((size) => size * randomInteger(20, 80) / 100)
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
    offsets.push(remainder.map(Math.trunc));

    let physical = this.pointer.position();
    const rendered = offsets.map((offset) => {
      physical = physical.map((coordinate, axis) => coordinate + offset[axis]);
      return physical;
    });
    try {
      if (this.pointer.moveOffsets) await this.pointer.moveOffsets(offsets);
      else for (const point of rendered) await this.pointer.move(...point);
    } catch (error) {
      if (error.name !== 'MoveTargetOutOfBoundsError') throw error;
      await this.pointer.move(...destination);
      this.origin_coordinate = this.pointer.position();
      return [...this.origin_coordinate];
    }
    this.origin_coordinate = offsets.reduce(
      (result, offset) => result.map((value, axis) => value + offset[axis]), origin,
    );
    return [...this.origin_coordinate];
  }
}

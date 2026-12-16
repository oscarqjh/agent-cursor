# Agent Cursor

`agent-cursor` is a Node.js library that gives software agents control of browser and desktop pointers. It supports coordinate and element targeting, eased movement, clicks, drags, and scrolling.

## Install locally

Requires Node.js 20 or later. From the project that will use the library:

```powershell
npm install 'C:\Users\User\Documents\NTU_WORK\agent-cursor'
```

## Browser

`WebCursor` accepts a Selenium WebDriver or a Playwright `Page`. Install the driver in the calling project. The example uses `npm install playwright` and `npx playwright install chromium`.

```js
import { chromium } from 'playwright';
import { WebCursor } from 'agent-cursor';

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent('<button onclick="this.textContent = \'Saved\'">Save</button>');

  const cursor = new WebCursor(page);
  await cursor.showCursor();
  await cursor.clickOn(page.getByRole('button', { name: 'Save' }));
} finally {
  await browser.close();
}
```

Targets can be `[x, y]` in viewport CSS pixels, a CSS selector, a Playwright locator, or an element handle. Element targets scroll into view and use their center by default. Set `relativePosition: [0.25, 0.75]` to target a fraction of the way across and down the element.

- `scrollIntoViewOfElement(target, { timeout })` scrolls an element into view without moving the pointer.
- `controlScrollBar(target, amount, options)` clicks a track at a fraction between 0 and 1. Pass `orientation: 'vertical'` for a top-to-bottom track. Use `dragAndDrop` with a thumb and a track position for controls that require dragging.
- `showCursor()` adds a pointer marker to the current document. Call it again after navigation.
- `scroll(deltaX, deltaY)` sends wheel input in CSS pixels. Positive values scroll right or down.

Use one cursor per page and route pointer moves through it to keep its position current. If the page pointer was already moved, pass `{ initialPosition: [x, y] }` to the constructor.

## Desktop

`SystemCursor` controls the active desktop pointer. The default Windows adapter uses physical screen pixels and supports negative coordinates on monitors to the left of or above the primary display. On macOS or Linux with X11, install the optional `@nut-tree-fork/nut-js` provider. macOS requires Accessibility access for the controlling application.

```js
import { SystemCursor } from 'agent-cursor';

const cursor = new SystemCursor();
try {
  const [x, y] = await cursor.position();
  await cursor.moveTo([x + 20, y], { duration: 200 });
} finally {
  await cursor.close();
}
```

To supply your own desktop backend, pass `new SystemCursor({ adapter })`. The adapter implements `position()` returning `[x, y]`, `move(x, y)`, `down(button, clickCount)`, and `up(button, clickCount)`. Optional methods are `size()`, `atPrimaryCorner()`, `scroll(deltaX, deltaY)`, and `close()`. Adapter methods may return promises. The default desktop adapters use 120 wheel units per standard notch. Positive values scroll right or down.

## Shared API

| Method | Options and behavior |
| --- | --- |
| `position()` | Returns the current `[x, y]`. |
| `moveTo(target, options)` | Moves along an eased path and returns the destination. |
| `moveByOffset(x, y, options)` | Moves by a delta from the current position. |
| `click(options)` | Clicks at the current position. |
| `clickOn(target, options)` | Moves to the target and clicks. Accepts movement and click options. |
| `dragAndDrop(from, to, options)` | Accepts `button`, `fromOptions`, and `toOptions`. Each leg takes its own movement options. |
| `generatePath(from, to, options)` | Standalone export that returns the start, interpolated points, and destination. Takes `steps` and an optional `controlPoint`. |

Movement options include `duration` (160 ms by default), `steady`, `agentCurve` (a trajectory with a `points` array), and `absoluteOffset` (interpret a coordinate target as a delta). Pass `steps` or `controlPoint` to select the deterministic `generatePath` path. At zero duration with no curve options, the pointer moves directly to the target. Click options include `button` (`left`, `middle`, or `right`), `clicks` (default 1), and `clickDuration` (hold time in milliseconds, default 0).

## Positional API

The positional signatures are available alongside the options-object methods above. Positional durations and holds use seconds.

| Browser method | Positional arguments |
| --- | --- |
| `move_to` | `element, relative_position = null, absolute_offset = false, origin_coordinates = null, steady = false` |
| `click_on` | `element, number_of_clicks = 1, click_duration = 0, relative_position = null, absolute_offset = false, origin_coordinates = null, steady = false` |
| `click` | `number_of_clicks = 1, click_duration = 0` |
| `move_by_offset` | `x, y, steady = false` |
| `drag_and_drop` | `from, to, from_relative_position = null, to_relative_position = null, steady = false` |
| `control_scroll_bar` | `element, amount_by_percentage, orientation = 'horizontal', steady = false` |
| `scroll_into_view_of_element` | `element` |
| `show_cursor` | No arguments |

The positional browser methods pick a point between 20% and 79% of each element axis when no relative position is supplied. `control_scroll_bar` holds the button while moving along the track. For a native range input that responds to track clicks, use `controlScrollBar` to select a value directly. Passing `null` as the drop target makes `drag_and_drop` click the source.

| Desktop method | Positional arguments |
| --- | --- |
| `move_to` | `point, duration = null, agent_curve = null, steady = false` |
| `click_on` | `point, clicks = 1, click_duration = 0, steady = false` |
| `drag_and_drop` | `from_point, to_point, duration = null, steady = false` |

A desktop drag accepts either the total duration or `[approachSeconds, dragSeconds]`. Desktop movements without a duration choose a duration between 0.5 and 2 seconds. The positional methods abort with `FailSafeError` at a primary display corner when the adapter implements corner detection. `SystemCursor.move_to(...)` is also available for a single operation.

## Trajectory utilities

`AgentMouseTrajectory` generates the curve by sampling control points, evaluating a Bézier curve, applying vertical distortion, and selecting samples with a tween. The positional cursor methods use this trajectory generator by default.

```js
import { AgentMouseTrajectory, SystemCursor } from 'agent-cursor';

const path = new AgentMouseTrajectory([100, 150], [250, 300], {
  knots_count: 2,
  distortion_frequency: 0.5,
  target_points: 40,
});
await SystemCursor.move_to([250, 300], 0.8, path);
```

`AgentMouseTrajectory` and `BezierCalculator` are also available from `agent-cursor/utilities/agent-curve-generator`. The generator accepts `offset_boundary_x`, `offset_boundary_y`, `left_boundary`, `right_boundary`, `down_boundary`, `up_boundary`, `knots_count`, `distortion_mean`, `distortion_st_dev`, `distortion_frequency`, `tweening`, and `target_points`. The `WebAdjuster`, `calculate_absolute_offset`, and `generate_random_curve_parameters` exports are available from the package root. The parameter helper accepts a driver or `{ size: [width, height], web: boolean }` followed by the start and destination. Use `await` when passing a live browser driver or element to either helper.

## Recorder and demos

On Windows, run `npx agent-cursor-recorder` from a project with the library installed. Choose a destination, turn recording on, and press **Z** to record a move or left **Ctrl** to record a click. Hold left **Ctrl** for more than half a second and move the pointer to record a drag. **Finish** writes a runnable `.mjs` file. Run the file from a folder with access to the installed package. For programmatic access, `agent-cursor/recorder` exports `recordActions()`, `launchRecorder()`, and `renderRecordedScript(actions)`.

`agent-cursor/demos` exports `start_sys_demo()` and `start_web_demo(driver)`. The browser demo runs against a self-contained page. Pass a Selenium driver to keep control of its session, or omit it to open and close a Chrome session with the installed `selenium-webdriver` package.

Run the test suite with `npm test`.

## License

MIT. See [LICENSE](LICENSE).

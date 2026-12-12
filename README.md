# Agent Cursor

`agent-cursor` is a Node.js library that gives software agents control of browser and desktop pointers. It supports coordinate and element targeting, eased movement, clicks, drags, and scrolling.

## Install locally

Requires Node.js 20 or later. From the project that will use the library:

```powershell
npm install 'C:\Users\User\Documents\NTU_WORK\agent-cursor'
```

## Browser

`WebCursor` takes a Playwright `Page`. If your project does not already use Playwright, run `npm install playwright` and `npx playwright install chromium`.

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

## Windows desktop

`SystemCursor` controls the active desktop pointer in physical screen pixels. Negative coordinates are supported on monitors to the left of or above the primary display. The built-in adapter uses Windows PowerShell.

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

To supply your own desktop backend, pass `new SystemCursor({ adapter })`. The adapter implements `position()` returning `[x, y]`, `move(x, y)`, `down(button, clickCount)`, and `up(button, clickCount)`. It can also implement `scroll(deltaX, deltaY)` and `close()`. Adapter methods may return promises. Windows wheel deltas use native units, with 120 units per standard notch. Positive values scroll right or down.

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

Movement options include `duration` (160 ms by default), `steps` (12 by default, or 1 at zero duration), `controlPoint` (an optional `[x, y]` Bézier control point), and `absoluteOffset` (interpret a coordinate target as a delta). Click options include `button` (`left`, `middle`, or `right`), `clicks` (default 1), and `clickDuration` (hold time in milliseconds, default 0).

Run the test suite with `npm test`.

## License

MIT. See [LICENSE](LICENSE).

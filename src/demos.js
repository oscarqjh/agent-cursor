import { setTimeout as delay } from 'node:timers/promises';
import { SystemCursor } from './system-cursor.js';
import { WebCursor } from './web-cursor.js';

export async function start_sys_demo(cursor = new SystemCursor()) {
  try {
    for (let round = 0; round < 2; round += 1) {
      for (const point of [[200, 200], [800, 200], [500, 800], [1400, 800]]) {
        await cursor.move_to(point);
      }
    }
  } finally {
    await cursor.close();
  }
}

export async function start_web_demo(driver) {
  const ownsDriver = !driver;
  if (ownsDriver) {
    const { Builder } = await import('selenium-webdriver');
    driver = await new Builder().forBrowser('chrome').build();
  }
  const demo = `<!doctype html>
    <title>Agent Cursor Demo</title>
    <style>body{padding:60px}button{margin:12px;padding:12px}</style>
    <button id="start">Start</button><main></main>
    <script>
      const panel = document.querySelector('main');
      function setupRound() {
        panel.innerHTML = '<button data-step="2">2</button><button data-step="1">1</button>' +
          '<button data-step="3">3</button><button id="next">Continue</button>';
        for (const button of panel.querySelectorAll('[data-step]')) {
          button.onclick = () => { button.disabled = true; };
        }
        document.querySelector('#next').onclick = setupRound;
      }
      document.querySelector('#start').onclick = setupRound;
    </script>`;
  try {
    await driver.get(`data:text/html,${encodeURIComponent(demo)}`);
    await driver.manage().window().maximize();
    const cursor = new WebCursor(driver);
    await cursor.show_cursor();
    await delay(1500);
    await cursor.click_on('#start');
    await delay(1200);
    for (let round = 0; round < 5; round += 1) {
      const elements = await driver.findElements({ css: '[data-step]' });
      const sorted = await Promise.all(elements.map(async (element) => [
        Number(await element.getAttribute('data-step')), element,
      ]));
      sorted.sort(([a], [b]) => a - b);
      for (const [, element] of sorted) await cursor.click_on(element);
      await cursor.click_on('#next');
    }
    await delay(3000);
  } finally {
    if (ownsDriver) await driver.quit();
  }
}

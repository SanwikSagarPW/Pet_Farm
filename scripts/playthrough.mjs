/**
 * Plays the real game in a real browser (with a fake camera) and checks what unit tests can't:
 * every pet loads and eats, nothing throws, the 3D stays within its draw-call budget, and Camera
 * Play slows down only while nothing happens.
 *
 *   npm run playthrough
 *
 * Uses the installed Edge or Chrome. Set BROWSER_CHANNEL to pick one.
 */
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

/** Draw calls per picture. Raise these only on purpose: each extra one costs phones real time. */
const BUDGET = { menu: 8, idle: 12, busy: 20 };
const PETS = [
  { name: /Coco/, short: 'Coco' },
  { name: /Mimi/, short: 'Mimi' },
  { name: /Buddy/, short: 'Buddy' },
  { name: /Chick/, short: 'Chick' },
];

// Plain HTTP on localhost is a secure page too, so the camera works without a certificate.
const server = await createServer({ mode: 'test', logLevel: 'error', server: { port: 5188 } });
await server.listen();
const base = server.resolvedUrls.local[0];

async function launch() {
  const args = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'];
  const channels = process.env.BROWSER_CHANNEL ? [process.env.BROWSER_CHANNEL] : ['msedge', 'chrome'];
  for (const channel of channels) {
    try {
      return await chromium.launch({ channel, headless: true, args });
    } catch (e) {
      console.log(`No ${channel}: ${e.message.split('\n')[0]}`);
    }
  }
  throw new Error('No Edge or Chrome found');
}

const problems = [];
const check = (ok, message) => ok || problems.push(message);
const rows = {};
let browser;

try {
  browser = await launch();
  for (const pet of PETS) {
    const context = await browser.newContext({ viewport: { width: 420, height: 860 }, permissions: ['camera'] });
    const page = await context.newPage();
    page.on('pageerror', (e) => problems.push(`${pet.short}: ${e.message}`));
    // Counts what is drawn on the canvases that are on the page (not the hidden card renderer).
    await page.addInitScript(() => {
      localStorage.setItem('feedlearn.settings.v1', JSON.stringify({ tutorialSeen: true }));
      const n = (window.__n = { draws: 0, pictures: 0 });
      const gl = WebGL2RenderingContext.prototype;
      for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'clear']) {
        const original = gl[name];
        gl[name] = function (...args) {
          // A new picture clears the colour; clearing depth alone (the pet's front layer) is not one.
          if (this.canvas.isConnected && (name !== 'clear' || args[0] & this.COLOR_BUFFER_BIT)) n[name === 'clear' ? 'pictures' : 'draws']++;
          return original.apply(this, args);
        };
      }
    });
    const measure = async (ms = 1000) => {
      const a = await page.evaluate(() => ({ ...window.__n }));
      await page.waitForTimeout(ms);
      const b = await page.evaluate(() => ({ ...window.__n }));
      const pictures = b.pictures - a.pictures;
      return { calls: pictures ? (b.draws - a.draws) / pictures : NaN, perSecond: (pictures * 1000) / ms };
    };
    const budget = (screen, got, limit) => {
      check(got.calls <= limit, `${pet.short} ${screen}: ${got.calls.toFixed(1)} draw calls (limit ${limit}, or nothing was drawn)`);
      (rows[pet.short] ??= {})[screen] = +got.calls.toFixed(1);
    };
    const act = (name) => page.waitForFunction((n) => window.__feedLearn?.act() === n, name, { timeout: 40_000, polling: 16 });

    try {
      await page.goto(`${base}?quality=mid&stats`);
      await page.getByRole('button', { name: pet.name }).first().click();
      await page.waitForTimeout(2500);
      budget('menu', await measure(), BUDGET.menu);

      await page.getByRole('button', { name: 'Play', exact: true }).click();
      await page.getByRole('button', { name: `Go to ${pet.short}` }).click();
      await act('idle');
      await page.waitForTimeout(3000); // the last tap's full-rate time runs out
      const idle = await measure();
      budget('idle', idle, BUDGET.idle);
      check(await page.locator('#stats').isVisible(), `${pet.short}: no ?stats overlay`);

      await page.mouse.click(5, 300);
      const touched = await measure();
      // A slow machine may not reach full rate at all, so compare rather than expect 60 and 30.
      check(idle.perSecond < touched.perSecond * 0.75, `${pet.short}: idle draws ${idle.perSecond} pictures/s, after a touch ${touched.perSecond}`);
      rows[pet.short]['idle fps'] = Math.round(idle.perSecond);
      rows[pet.short]['touch fps'] = Math.round(touched.perSecond);

      const food = page.locator('[data-basket] button[aria-label*="drag up"]').first();
      await food.click(); // the first tap puts it down, the next one feeds
      await page.waitForTimeout(600);
      check((await page.evaluate(() => window.__feedLearn.foodMode())) === 'spawn', `${pet.short}: the first tap did not just put the food down`);
      if (pet.short === 'Mimi') await page.mouse.click(210, 300); // anywhere will do
      else await food.click();
      check((await page.evaluate(() => window.__feedLearn.foodMode())) === 'fly', `${pet.short}: the next tap did not feed`);
      budget('food', await measure(500), BUDGET.busy);
      await page.waitForFunction(() => ['eat', 'refuse'].includes(window.__feedLearn.act()), null, { timeout: 20_000, polling: 16 });
      budget('eating', await measure(500), BUDGET.busy);
      await act('idle');
    } catch (e) {
      problems.push(`${pet.short}: ${e.message.split('\n')[0]}`);
    }
    await context.close();
  }
} finally {
  await browser?.close();
  await server.close();
}

console.table(rows);
if (problems.length) {
  console.error(`✖ ${problems.join('\n✖ ')}`);
  process.exit(1);
}
console.log('✔ playthrough passed');

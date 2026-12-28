/**
 * Renders the pictures behind the menus (public/assets/scenes) from the 3D sets in scripts/backdrops.
 *
 *   npm run backdrops                       all of them
 *   npm run backdrops -- meadow --draft     one of them, quickly
 */
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const args = process.argv.slice(2);
const draft = args.includes('--draft');
const only = args.filter((a) => !a.startsWith('--'));
const server = await createServer({ mode: 'test', logLevel: 'error', server: { port: 5191 } });
await server.listen();
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge', headless: true, args: ['--ignore-gpu-blocklist'] });
try {
  for (const name of ['meadow', 'livingRoom', 'backyard', 'farmyard'].filter((n) => !only.length || only.includes(n)))
    for (const [shape, w, h] of [['tall', 900, 1700], ['wide', 1920, 1080]]) {
      const page = await browser.newPage();
      page.on('pageerror', (e) => console.error(name, e.message));
      page.on('console', (m) => m.type() === 'error' && console.error(name, m.text().slice(0, 600)));
      await page.goto(`${server.resolvedUrls.local[0]}scripts/backdrops/index.html`);
      await page.waitForFunction(() => !!window.renderBackdrop);
      const url = await page.evaluate(([n, x, y, s]) => window.renderBackdrop(n, x, y, s), [name, w, h, draft ? 24 : 320]);
      const data = Buffer.from(url.split(',')[1], 'base64');
      writeFileSync(new URL(`../public/assets/scenes/${name}-${shape}.webp`, import.meta.url), data);
      console.log(`${name}-${shape}.webp ${Math.round(data.length / 1024)} kB`);
      await page.close();
    }
} finally {
  await browser.close();
  await server.close();
}

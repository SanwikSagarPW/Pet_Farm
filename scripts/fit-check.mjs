/**
 * Opens every screen at many sizes, with the longest texts, and checks that everything fits:
 * nothing scrolls, and no button or text is cut off by the edge of the screen.
 *
 *   npm run fit-check
 *
 * Set SHOTS to a folder to keep a picture of every screen.
 */
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const SIZES = [[280, 653], [320, 480], [320, 568], [360, 640], [390, 844], [768, 1024], [480, 320], [568, 320], [667, 375], [844, 390], [1024, 600], [1024, 768], [1366, 650], [1920, 1080]];
/** Smaller than this, text gets hard to read. */
const MIN_SCALE = 0.62;

const server = await createServer({ mode: 'test', logLevel: 'error', server: { port: 5192 } });
await server.listen();
const args = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'];
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge', headless: true, args });
const problems = [];

/** Runs in the page. */
function inspect(minScale) {
  const dialog = document.querySelector('[role=dialog]');
  const found = [], W = innerWidth, H = innerHeight;
  const name = (el) => `${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30)}"`;
  for (const el of document.querySelectorAll('#root *')) {
    const style = getComputedStyle(el);
    if (/auto|scroll/.test(style.overflowY + style.overflowX)) found.push(`${name(el)} can scroll`);
    if (el.dataset?.fit && +el.dataset.fit < minScale) found.push(`content shrunk to ${el.dataset.fit}`);
    const ownText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!(ownText || el.matches('button, input')) || el.closest('.sr-only, [aria-hidden=true]') || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const r = el.getBoundingClientRect();
    if (r.width && (r.left < -1 || r.top < -1 || r.right > W + 1 || r.bottom > H + 1)) found.push(`${name(el)} is cut off (${[r.left, r.top, r.right, r.bottom].map(Math.round)})`);
    if (el.matches('button') && (r.width < 30 || r.height < 30) && !el.className.includes('underline')) found.push(`${name(el)} is too small (${Math.round(r.width)}x${Math.round(r.height)})`);
    if (el.matches('button') && (!dialog || dialog.contains(el))) {
      const top = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
      if (!el.contains(top)) found.push(`${name(el)} is covered by ${top ? name(top) : 'nothing'}`);
    }
  }
  const stage = document.querySelector('.pet-stage');
  if (stage && stage.clientHeight < 80) found.push(`pet has only ${stage.clientHeight}px`);
  return found;
}

try {
  for (const [width, height] of SIZES) {
    const context = await browser.newContext({ viewport: { width, height }, permissions: ['camera'] });
    const page = await context.newPage();
    const size = `${width}x${height}`;
    page.on('pageerror', (e) => problems.push(`${size}: ${e.message}`));
    const check = async (screen) => {
      await page.waitForTimeout(500);
      // Panels slide in, which can take a while on a slow machine.
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect.getTiming().iterations === Infinity));
      for (const p of new Set(await page.evaluate(inspect, MIN_SCALE))) problems.push(`${size} ${screen}: ${p}`);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${size}-${screen}.png` });
    };
    const button = (name) => page.getByRole('button', { name, exact: true });
    const set = (fn) => page.evaluate(`(async () => {
      const [{ useGame }, { feed }, c] = await Promise.all([import('/src/game/store.ts'), import('/src/game/FeedingSystem.ts'), import('/src/game/content.ts')]);
      (${fn})(useGame, feed, c);
    })()`);

    await page.goto(`${server.resolvedUrls.local[0]}?quality=low`);
    // New players start with the tutorial.
    await button('Next').waitFor();
    for (let n = 1; ; n++) {
      await page.waitForTimeout(700);
      await check(`tutorial${n}`);
      if (await button("Let's play!").count()) break;
      await button('Next').click();
    }
    await button("Let's play!").click();
    await button('Play').waitFor();
    await page.reload();
    await button('Play').waitFor(); // it opens by itself only once
    await button('Help').click();
    await button('Skip').click();
    await set((g) => g.getState().selectAnimal('cat')); // the longest greeting
    await check('home');
    await button('Awards').click();
    await check('awards');
    await button('Close').click();
    await button('Settings').click();
    await check('settings');
    await button('Close').click();
    await button('Play').click();
    await button('Go to Mimi').waitFor();
    await check('foods');
    await set((g) => g.getState().selectFood('spinach'));
    await check('food');
    await button('More').click();
    await check('nutrition');
    await page.getByText('For grown-ups').click();
    await check('grown-ups');
    await button('Feed Mimi!').click();
    await page.locator('[data-basket]').waitFor({ timeout: 40_000 });
    await check('feeding');
    await button('Pet controls').click();
    await check('controls');
    await set((g, feed, c) => {
      g.getState().selectAnimal('chicken');
      g.setState({ phase: 'feedback', reactionDone: true, round: { ...g.getState().round, outcome: feed(c.getAnimal('chicken'), c.getFood('chick_feed')) } });
    });
    await check('feedback');
    await set((g, feed, c) => {
      const long = (q) => q.question.length + q.explain.length + q.options.reduce((n, o) => n + o.text.length + (o.foodId ? 20 : 0), 0);
      const question = [...c.questions].sort((a, b) => long(b) - long(a))[0];
      const ids = ['hay', 'chocolate', 'milk', 'chick_feed'];
      const outcome = feed(c.getAnimal('chicken'), c.getFood('chick_feed'));
      g.setState({ phase: 'quiz', round: { ...g.getState().round, question, outcome, eaten: outcome, attempts: ids.map((id) => ({ foodId: id, cls: c.getRule('chicken', id).class })), stars: { completed: true, goodChoice: true, quizCorrect: true } } });
    });
    await check('quiz');
    await set((g) => g.getState().answerQuiz(g.getState().round.question.answer));
    await check('answer');
    await button('See my stars').click();
    await button('Choose another pet').waitFor();
    await page.waitForTimeout(1200); // stars pop in
    await check('results');
    await context.close();
    console.log(`${size} done`);
  }
} finally {
  await browser.close();
  await server.close();
}

if (problems.length) {
  console.error(`✖ ${problems.join('\n✖ ')}`);
  process.exit(1);
}
console.log('✔ everything fits');

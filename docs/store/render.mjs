/**
 * Renders the Chrome Web Store images from templates/ (uses the canary's Playwright).
 *   node docs/store/render.mjs
 * popup-light.png / popup-dark.png are real screenshots of the built extension's popup.
 * Also renders the website's before/after feed mockups (templates/feed.html) into apps/web/src/img/.
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from '../../tools/canary/node_modules/playwright/index.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const jobs = [
  ['1-hero', 1280, 800],
  ['2-before-after', 1280, 800],
  ['3-switches', 1280, 800],
  ['4-privacy', 1280, 800],
  ['promo-small', 440, 280],
];
const browser = await chromium.launch();
for (const [name, width, height] of jobs) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.goto(pathToFileURL(join(here, 'templates', `${name}.html`)).href);
  await page.waitForTimeout(300);
  const out = name.startsWith('promo') ? `${name}-440x280.png` : `screenshot-${name}-1280x800.png`;
  await page.screenshot({ path: join(here, out) });
  await page.close();
}
// Website before/after phones: transparent background, 2x for sharp screens.
{
  const page = await browser.newPage({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 2 });
  await page.goto(pathToFileURL(join(here, 'templates', 'feed.html')).href);
  await page.waitForTimeout(300);
  for (const id of ['before', 'after']) {
    const png = await page.locator(`#${id}`).screenshot({ omitBackground: true });
    // Re-encode as WebP (keeps the transparent corners, ~5x smaller) using the browser's own encoder.
    const webp = await page.evaluate(async (b64) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
      c.getContext('2d').drawImage(img, 0, 0);
      return c.toDataURL('image/webp', 0.86).split(',')[1];
    }, png.toString('base64'));
    writeFileSync(join(here, '..', '..', 'apps', 'web', 'src', 'img', `feed-${id}.webp`), Buffer.from(webp, 'base64'));
  }
  await page.close();
}
await browser.close();
console.log(`rendered ${jobs.length} images`);

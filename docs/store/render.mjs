/**
 * Renders the Chrome Web Store images from templates/ (uses the canary's Playwright).
 *   node docs/store/render.mjs
 * popup-light.png / popup-dark.png are real screenshots of the built extension's popup.
 */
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
await browser.close();
console.log(`rendered ${jobs.length} images`);

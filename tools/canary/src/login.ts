/**
 * One-time (and after any "verify it's you" prompt): open the canary browser profile so you can
 * log in to the TEST Instagram account by hand. Nothing is typed or stored by this script; the
 * login lives only in the profile folder outside the repo.
 */
import { launch } from './browser.ts';
import { IG, PROFILE_DIR } from './config.ts';

const { context, page } = await launch({ withExtension: false });
console.log(`
ScrollDetox canary login
  Profile folder: ${PROFILE_DIR}

  1. Log in with the TEST Instagram account (never your personal one).
  2. Complete any verification Instagram asks for.
  3. Close the browser window when the home feed shows.
`);
await page.goto(`${IG}/accounts/login/`);
await new Promise<void>((resolve) => context.on('close', () => resolve()));
console.log('Saved. Run `pnpm canary` to check ScrollDetox against Instagram.');

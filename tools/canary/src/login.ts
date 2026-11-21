/**
 * One-time per platform (and after any "verify it's you" prompt): open that platform's canary
 * browser profile so you can log in to its TEST account by hand. Nothing is typed or stored by this
 * script; the login lives only in the profile folder outside the repo.
 *
 *   pnpm canary:login instagram
 */
import { launch } from './browser.ts';
import { profileDir } from './config.ts';
import { CANARY_PLATFORMS } from './platforms/index.ts';

const id = process.argv[2] ?? (CANARY_PLATFORMS.length === 1 ? CANARY_PLATFORMS[0]!.id : undefined);
const p = CANARY_PLATFORMS.find((x) => x.id === id);
if (!p) {
  console.error(`Usage: pnpm canary:login <platform>   (known: ${CANARY_PLATFORMS.map((x) => x.id).join(', ')})`);
  process.exit(1);
}

const dir = profileDir(p.id);
const { context, page } = await launch({ profileDir: dir, withExtension: false });
console.log(`
ScrollDetox canary login: ${p.name}
  Profile folder: ${dir}

  1. Log in with the ${p.name} TEST account (never your personal one).
  2. Complete any verification ${p.name} asks for.
  3. Close the browser window when the home feed shows.
`);
await page.goto(p.origin + p.loginPath);
await new Promise<void>((resolve) => context.on('close', () => resolve()));
console.log(`Saved. Run \`pnpm canary --platform ${p.id}\` to check ScrollDetox against ${p.name}.`);

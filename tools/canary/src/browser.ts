import { chromium, type BrowserContext, type Page, type Worker } from 'playwright';
import { EXTENSION_DIR, PROFILE_DIR, VIEWPORT } from './config.ts';

export interface Session {
  context: BrowserContext;
  page: Page;
  worker: Worker;
}

/**
 * Playwright's bundled Chromium with the canary build of the extension. Branded Chrome no longer
 * allows side-loading extensions from the command line, so the bundled build is required.
 * Headed by default: it's your own laptop once a day, and headless is likelier to draw checks.
 */
export async function launch(opts: { headless?: boolean; withExtension?: boolean } = {}): Promise<Session> {
  const withExtension = opts.withExtension ?? true;
  const context = await chromium.launchPersistentContext(PROFILE_DIR, {
    channel: 'chromium',
    headless: opts.headless ?? false,
    viewport: VIEWPORT,
    locale: 'en-US',
    args: withExtension ? [`--disable-extensions-except=${EXTENSION_DIR}`, `--load-extension=${EXTENSION_DIR}`] : [],
  });
  let worker: Worker | undefined;
  if (withExtension) {
    [worker] = context.serviceWorkers();
    worker ??= await context.waitForEvent('serviceworker', { timeout: 20_000 });
  }
  const page = context.pages()[0] ?? (await context.newPage());
  return { context, page, worker: worker as Worker };
}

/** MV3 service workers get suspended when idle; an in-flight call can fail once. Retry it. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function inWorker(worker: Worker, fn: (arg: any) => Promise<void>, arg: unknown) {
  try {
    await worker.evaluate(fn, arg);
  } catch (e) {
    if (!/Service worker restarted|Target closed|Execution context was destroyed/i.test(String(e))) throw e;
    await worker.evaluate(fn, arg);
  }
}

type ChromeStorage = { chrome: { storage: Record<'sync' | 'local', { set(v: object): Promise<void>; remove(k: string): Promise<void> }> } };

/** Write extension settings the same way the popup does; unspecified keys use defaults. */
export async function setSettings(worker: Worker, settings: Record<string, boolean>) {
  await inWorker(worker, async (s) => {
    await (globalThis as unknown as ChromeStorage).chrome.storage.sync.set({ settings: s });
  }, settings);
}

/** Simulate a published rules download (what the background script stores), or clear it with null. */
export async function setRemoteRules(worker: Worker, rules: object | null) {
  await inWorker(worker, async (r) => {
    const local = (globalThis as unknown as ChromeStorage).chrome.storage.local;
    if (r === null) await local.remove('remoteRules');
    else await local.set({ remoteRules: r });
  }, rules);
}

/**
 * Navigate, tolerating the extension's own redirects (e.g. / → /?variant=following), which make
 * Playwright report the original navigation as aborted.
 */
export async function goto(page: Page, url: string, settleMs = 4000) {
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
  } catch (e) {
    if (!/ERR_ABORTED|interrupted by another navigation|frame was detached/i.test(String(e))) throw e;
  }
  await page.waitForLoadState('domcontentloaded').catch(() => {});
  await page.waitForTimeout(settleMs);
}

/**
 * Logged in = Instagram's Messages link is on the page. Logged out / checkpoint = a password field
 * or a login/challenge URL. Checked by content, not by form field names, which Instagram changes.
 */
export async function loginState(page: Page): Promise<'in' | 'out'> {
  if (/\/accounts\/login|\/challenge\/|\/checkpoint|\/accounts\/suspended|\/auth_platform/.test(page.url())) return 'out';
  const marker = await page
    .waitForSelector('a[href="/direct/inbox/"], input[type="password"]', { timeout: 15_000 })
    .catch(() => null);
  if (!marker) return 'out';
  return (await marker.getAttribute('type')) === 'password' ? 'out' : 'in';
}

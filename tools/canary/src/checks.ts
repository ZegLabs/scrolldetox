import type { Page, Worker } from 'playwright';
import { readFileSync } from 'node:fs';
import { goto, setRemoteRules, setSettings } from './browser.ts';
import { IG, RULES_FILE } from './config.ts';

export type Status = 'pass' | 'fail' | 'inconclusive';

export interface Check {
  name: string;
  status: Status;
  detail: string;
}

export interface ScenarioResult {
  scenario: string;
  checks: Check[];
  metrics: Record<string, unknown>;
}

/**
 * Independent oracle labels: what a human would recognise as junk in the English UI.
 * Deliberately NOT read from rules.json, so a broken rule can't hide its own failure.
 */
const ORACLE_JUNK = ['Ad', 'Sponsored', 'Suggested for you', 'Suggested posts'];

const pass = (name: string, detail = ''): Check => ({ name, status: 'pass', detail });
const fail = (name: string, detail: string): Check => ({ name, status: 'fail', detail });
const unsure = (name: string, detail: string): Check => ({ name, status: 'inconclusive', detail });
const check = (name: string, ok: boolean, detail: string) => (ok ? pass(name, detail) : fail(name, detail));

const open = (page: Page, path: string) => goto(page, IG + path);

async function engineState(page: Page) {
  return page.evaluate(() => ({
    active: document.documentElement.hasAttribute('data-sd-active'),
    rules: document.documentElement.getAttribute('data-sd-rules'),
    tripped: document.documentElement.getAttribute('data-sd-tripped'),
  }));
}

/** Is any element matching `sel` actually visible on screen? */
function visibleCount(page: Page, sel: string) {
  return page.evaluate((s) => {
    return Array.from(document.querySelectorAll(s)).filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden';
    }).length;
  }, sel);
}
const count = (page: Page, sel: string) => page.evaluate((s) => document.querySelectorAll(s).length, sel);

// ---------------------------------------------------------------------------------------------

/** Following-only feed: redirect works, feed is chronological, nothing over-hidden. */
export async function followingFeed(page: Page, worker: Worker): Promise<ScenarioResult> {
  await setSettings(worker, {});
  await open(page, '/');
  const url = page.url();
  await page.waitForFunction(() => document.querySelectorAll('article').length >= 3, null, { timeout: 15_000 }).catch(() => {});
  const m = await page.evaluate(() => {
    const posts = Array.from(document.querySelectorAll('article'));
    const shown = posts.filter((p) => !p.hasAttribute('data-sd-hide'));
    const times = shown
      .map((p) => p.querySelector('time[datetime]')?.getAttribute('datetime'))
      .filter((t): t is string => !!t)
      .map((t) => Date.parse(t));
    let inversions = 0;
    for (let i = 1; i < times.length; i++) if (times[i]! > times[i - 1]!) inversions++;
    return { posts: posts.length, shown: shown.length, timestamps: times.length, inversions };
  });
  const st = await engineState(page);
  return {
    scenario: 'following-feed',
    metrics: { url, ...m, ...st },
    checks: [
      check('extension active', st.active, `rules version ${st.rules}`),
      check('home redirects to the Following feed', /[?&]variant=following/.test(url), url),
      check('feed shows posts', m.shown >= 3, `${m.shown} of ${m.posts} posts visible`),
      m.timestamps >= 3
        ? check('feed is chronological', m.inversions <= 1, `${m.inversions} out-of-order of ${m.timestamps}`)
        : unsure('feed is chronological', `only ${m.timestamps} timestamps found`),
      check('no guard tripped', !st.tripped, st.tripped ?? 'none'),
    ],
  };
}

/** Algorithmic home feed: ads + suggested hidden, stories toggle, sidebar, Reels link, smooth scrolling. */
export async function homeFeed(page: Page, worker: Worker): Promise<ScenarioResult> {
  const checks: Check[] = [];

  // Stories: present when allowed (positive control) ...
  await setSettings(worker, { followingFeed: false, hideStories: false });
  await open(page, '/');
  const url = page.url();
  checks.push(check('stays on the normal feed when Following only is off', !/variant=following/.test(url), url));
  const storySel = '[aria-label^="Story by"]';
  const storiesShown = await visibleCount(page, storySel);
  const reelsLinks = await count(page, 'a[href="/reels/"]');
  const reelsVisible = await visibleCount(page, 'a[href="/reels/"]');
  checks.push(
    reelsLinks
      ? check('Reels nav link hidden', reelsVisible === 0, `${reelsVisible}/${reelsLinks} visible`)
      : unsure('Reels nav link hidden', 'no Reels link found on the page'),
  );
  const seeAll = await count(page, 'a[href="/explore/people/"]');
  const seeAllVisible = await visibleCount(page, 'a[href="/explore/people/"]');
  checks.push(
    seeAll
      ? check('sidebar suggestions hidden', seeAllVisible === 0, `${seeAllVisible}/${seeAll} visible`)
      : unsure('sidebar suggestions hidden', 'no sidebar suggestions on the page'),
  );

  // ... and gone when hidden.
  await setSettings(worker, { followingFeed: false, hideStories: true });
  await open(page, '/');
  const storiesExist = await count(page, storySel);
  const storiesVisible = await visibleCount(page, storySel);
  if (!storiesShown && !storiesExist) checks.push(unsure('stories bar', 'no stories found (test account follows nobody with stories?)'));
  else checks.push(check('stories hidden when "Hide stories" is on', storiesVisible === 0, `${storiesVisible}/${storiesExist} visible`));

  // Scroll the algorithmic feed while recording what was hidden and how scrolling behaved.
  await setSettings(worker, { followingFeed: false, hideStories: false });
  await open(page, '/');
  await page.evaluate((oracle) => {
    const w = window as unknown as { __sd: Record<string, unknown> };
    const seen = new Map<string, string>();
    const rec = { jumps: 0, blank: 0, samples: 0, oracleVisible: [] as string[] };
    w.__sd = { seen, rec };
    let last = scrollY;
    addEventListener('scroll', () => {
      if (scrollY < last - 600) rec.jumps++;
      last = scrollY;
    });
    const header = (p: Element) => {
      const out: string[] = [];
      for (const el of Array.from(p.querySelectorAll('*'))) {
        if (out.length >= 14) break;
        if (out.length && (el.tagName === 'IMG' || el.tagName === 'VIDEO')) break;
        if (el.childElementCount === 0 && el.textContent?.trim()) out.push(el.textContent.trim());
      }
      return out;
    };
    setInterval(() => {
      rec.samples++;
      const e = document.elementFromPoint(innerWidth / 2 - 150, innerHeight / 2);
      if (e && !e.closest('article') && e.closest('main')) rec.blank++;
      for (const p of Array.from(document.querySelectorAll('article'))) {
        const rendered = !!p.querySelector('img, video') && p.querySelectorAll('[role="button"], button').length >= 3;
        if (!rendered) continue;
        const key = p.querySelector('a[href^="/p/"], a[href^="/reel"]')?.getAttribute('href') ?? header(p).slice(0, 4).join('|');
        const verdict = p.getAttribute('data-sd-hide') ?? 'shown';
        seen.set(key, verdict);
        const h = header(p);
        if (verdict === 'shown' && p.getBoundingClientRect().height > 0) {
          const junk = h.find((t) => oracle.includes(t));
          if (junk && !rec.oracleVisible.includes(key)) rec.oracleVisible.push(key);
        }
      }
    }, 300);
  }, ORACLE_JUNK);

  for (let i = 0; i < 15; i++) {
    await page.mouse.move(700, 450);
    await page.mouse.wheel(0, 2200);
    await page.waitForTimeout(1300);
  }
  await page.waitForTimeout(1500);

  const m = await page.evaluate(() => {
    type Rec = { jumps: number; blank: number; samples: number; oracleVisible: string[] };
    const { seen, rec } = (window as unknown as { __sd: { seen: Map<string, string>; rec: Rec } }).__sd;
    const tally: Record<string, number> = {};
    for (const v of seen.values()) tally[v] = (tally[v] ?? 0) + 1;
    return { posts: seen.size, tally, jumps: rec.jumps, blank: rec.blank, samples: rec.samples, oracleVisible: rec.oracleVisible };
  });
  const st = await engineState(page);
  const t = m.tally;
  const blankRatio = m.blank / Math.max(1, m.samples);

  if (m.posts < 15) {
    checks.push(unsure('enough posts to judge', `only ${m.posts} posts rendered while scrolling`));
  } else {
    checks.push(pass('enough posts to judge', `${m.posts} posts`));
    checks.push(check('ads are hidden (at least one caught)', (t.ad ?? 0) >= 1, `${t.ad ?? 0} ads hidden in ${m.posts} posts`));
    checks.push(check('suggested posts are hidden (at least one caught)', (t.suggested ?? 0) >= 1, `${t.suggested ?? 0} hidden`));
  }
  const oracle = m.oracleVisible;
  checks.push(check('no visible post labelled Ad/Sponsored/Suggested', oracle.length === 0, `${oracle.length} visible`));
  checks.push(check('feed not over-hidden', (t.shown ?? 0) >= 2, `${t.shown ?? 0} posts visible`));
  checks.push(check('no guard tripped', !st.tripped, st.tripped ?? 'none'));
  checks.push(check('scrolling never jumps back', m.jumps === 0, `${m.jumps} jumps`));
  checks.push(check('no blank screens while scrolling', blankRatio <= 0.25, `${Math.round(blankRatio * 100)}% blank samples`));

  return { scenario: 'home-feed', checks, metrics: { url, ...m, blankRatio, ...st } };
}

/** Reels tab is blocked. */
export async function reels(page: Page, worker: Worker): Promise<ScenarioResult> {
  await setSettings(worker, {});
  await open(page, '/reels/');
  const path = new URL(page.url()).pathname;
  return {
    scenario: 'reels',
    metrics: { finalUrl: page.url() },
    checks: [check('Reels tab redirects away', !path.startsWith('/reels'), page.url())],
  };
}

/** Explore grid hidden, search still usable. */
export async function explore(page: Page, worker: Worker): Promise<ScenarioResult> {
  await setSettings(worker, {});
  await open(page, '/explore/');
  const tileSel = 'main a[href^="/p/"], main a[href^="/reel/"], main a[href^="/reels/"]';
  const tiles = await count(page, tileSel);
  const tilesVisible = await visibleCount(page, tileSel);
  const searchSel = 'input[placeholder="Search"], input[aria-label="Search input"]';
  const search = await count(page, searchSel);
  const searchVisible = await visibleCount(page, searchSel);
  return {
    scenario: 'explore',
    metrics: { tiles, tilesVisible, search, searchVisible },
    checks: [
      tiles >= 3
        ? check('Explore grid hidden', tilesVisible === 0, `${tilesVisible}/${tiles} tiles visible`)
        : unsure('Explore grid hidden', `only ${tiles} tiles in the page`),
      search ? check('search box still visible', searchVisible > 0, `${searchVisible}/${search}`) : unsure('search box still visible', 'no search box on this layout'),
    ],
  };
}

/** DMs are never touched. */
export async function directMessages(page: Page, worker: Worker): Promise<ScenarioResult> {
  await setSettings(worker, {});
  await open(page, '/direct/inbox/');
  // The Reels nav link is hidden on every page by design; anything else in DMs is a bug.
  const marks = await count(page, 'main [data-sd-hide]:not([data-sd-hide="reels"])');
  const st = await engineState(page);
  return {
    scenario: 'direct-messages',
    metrics: { marks, ...st },
    checks: [check('nothing hidden in DMs', marks === 0, `${marks} hidden elements`)],
  };
}

/**
 * The update path that makes fixes instant: published rules must be picked up by open tabs and on
 * reload, and rules the gate rejects must fall back to the built-in copy.
 */
export async function remoteRules(page: Page, worker: Worker): Promise<ScenarioResult> {
  const bundled = JSON.parse(readFileSync(RULES_FILE, 'utf8'));
  const v = bundled.version as number;
  const active = () => page.evaluate(() => document.documentElement.getAttribute('data-sd-rules'));
  const waitFor = (want: number) =>
    page
      .waitForFunction((w) => document.documentElement.getAttribute('data-sd-rules') === String(w), want, { timeout: 8000 })
      .then(() => true)
      .catch(() => false);

  await setSettings(worker, {});
  await setRemoteRules(worker, null);
  await open(page, '/direct/inbox/');
  const before = await active();

  await setRemoteRules(worker, { ...bundled, version: v + 1 });
  const live = await waitFor(v + 1);
  await open(page, '/direct/inbox/');
  const afterReload = await active();

  const broken = { ...bundled, version: v + 2, selectors: { ...bundled.selectors, post: '*' } };
  await setRemoteRules(worker, broken);
  const fellBack = await waitFor(v);

  await setRemoteRules(worker, null);
  return {
    scenario: 'remote-rules',
    metrics: { bundled: v, before, afterReload },
    checks: [
      check('starts on the built-in rules', before === String(v), `active ${before}`),
      check('open tabs switch to newly published rules', live, `expected ${v + 1}`),
      check('published rules survive a reload', afterReload === String(v + 1), `active ${afterReload}`),
      check('unsafe published rules are rejected (falls back to built-in)', fellBack, `expected ${v}`),
    ],
  };
}

export const SCENARIOS = { remoteRules, followingFeed, homeFeed, reels, explore, directMessages };

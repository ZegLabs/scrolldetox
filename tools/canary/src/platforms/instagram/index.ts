/**
 * Instagram's live checks. Only Instagram knowledge lives here; the runner, browser, reporting,
 * anonymizer and the shared checks (remote rules) are generic.
 */
import type { Page } from 'playwright';
import { check, count, engineState, fail, pass, unsure, visibleCount, warn, type CanaryPlatform, type Check, type ScenarioContext, type ScenarioResult } from '../../types.ts';

/**
 * Independent oracle labels: what a human would recognise as junk in the English UI.
 * Deliberately NOT read from rules.json, so a broken rule can't hide its own failure.
 */
const ORACLE_JUNK = ['Ad', 'Sponsored', 'Suggested for you', 'Suggested posts'];

/** Following-only feed: redirect works, feed is chronological, nothing over-hidden. */
async function followingFeed({ page, open, settings }: ScenarioContext): Promise<ScenarioResult> {
  await settings();
  await open('/');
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
      check('extension active', st.active && st.platform === 'instagram', `platform ${st.platform}, rules ${st.rules}`),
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
async function homeFeed({ page, open, settings, disable }: ScenarioContext): Promise<ScenarioResult> {
  const checks: Check[] = [];

  // Stories: present when allowed (positive control) ...
  await settings({ followingFeed: false, hideStories: false });
  await open('/');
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

  // ... and gone (with its arrow buttons) when hidden.
  await settings({ followingFeed: false, hideStories: true });
  await open('/');
  const storiesExist = await count(page, storySel);
  const storiesVisible = await visibleCount(page, storySel);
  const arrowsVisible = await page.evaluate((sel) => {
    const bubble = document.querySelector(sel);
    if (!bubble) return 0;
    // Arrow buttons near the (hidden) stories list must be hidden too.
    let box: Element | null = bubble;
    for (let i = 0; i < 8 && box; i++) box = box.parentElement;
    return box
      ? Array.from(box.querySelectorAll('button[aria-label="Next"], button[aria-label="Go back"]')).filter(
          (b) => b.getBoundingClientRect().height > 0 && !b.closest('article'),
        ).length
      : 0;
  }, storySel);
  if (!storiesShown && !storiesExist) checks.push(unsure('stories bar', 'no stories found (test account follows nobody with stories?)'));
  else {
    checks.push(check('stories hidden when "Hide stories" is on', storiesVisible === 0, `${storiesVisible}/${storiesExist} visible`));
    checks.push(check('stories arrows hidden too', arrowsVisible === 0, `${arrowsVisible} visible`));
  }

  // Scrolling: measure Instagram alone first, then with ScrollDetox, and compare. Fast scripted
  // scrolling makes Instagram itself stutter, so fixed thresholds would flag Instagram, not us.
  await disable();
  await open('/');
  const base = await scrollRun(page);
  await settings({ followingFeed: false, hideStories: false });
  await open('/');
  const m = await scrollRun(page);
  const st = await engineState(page);
  const t = m.tally;

  if (m.posts < 15) {
    checks.push(unsure('enough posts to judge', `only ${m.posts} posts rendered while scrolling`));
  } else {
    checks.push(pass('enough posts to judge', `${m.posts} posts`));
    checks.push(check('ads are hidden (at least one caught)', (t.ad ?? 0) >= 1, `${t.ad ?? 0} ads hidden in ${m.posts} posts`));
    checks.push(check('suggested posts are hidden (at least one caught)', (t.suggested ?? 0) >= 1, `${t.suggested ?? 0} hidden`));
  }
  checks.push(check('no visible post labelled Ad/Sponsored/Suggested', m.oracleVisible.length === 0, `${m.oracleVisible.length} visible`));
  checks.push(check('feed not over-hidden', (t.shown ?? 0) >= 2, `${t.shown ?? 0} posts visible`));
  checks.push(check('no guard tripped', !st.tripped, st.tripped ?? 'none'));

  // Broken: thrown back near the top, or the feed stops loading. Worse-but-working: warnings.
  checks.push(
    check('never thrown back to the top', m.pulledToTop <= base.pulledToTop, `${m.pulledToTop} (Instagram alone: ${base.pulledToTop})`),
  );
  const progress = base.posts ? m.posts / base.posts : 1;
  const progressDetail = `${m.posts} posts loaded vs ${base.posts} with Instagram alone`;
  if (progress < 0.4) checks.push(fail('feed keeps loading while scrolling', progressDetail));
  else if (progress < 0.7) checks.push(warn('feed keeps loading while scrolling', progressDetail));
  else checks.push(pass('feed keeps loading while scrolling', progressDetail));
  const extraBlank = m.blankRatio - base.blankRatio;
  const blankDetail = `${Math.round(m.blankRatio * 100)}% blank samples vs ${Math.round(base.blankRatio * 100)}% with Instagram alone`;
  if (extraBlank > 0.5) checks.push(fail('no long blank stretches', blankDetail));
  else if (extraBlank > 0.15) checks.push(warn('no long blank stretches', blankDetail));
  else checks.push(pass('no long blank stretches', blankDetail));

  return { scenario: 'home-feed', checks, metrics: { url, scrollDetox: m, instagramAlone: base, ...st } };
}

/**
 * Scroll the current feed like a fast human flick (15 × 2200px) while recording what was hidden,
 * blank screens, and being thrown back near the top. Same procedure with and without ScrollDetox.
 */
async function scrollRun(page: Page) {
  await page.evaluate((oracle) => {
    const w = window as unknown as { __sd: Record<string, unknown> };
    const seen = new Map<string, string>();
    const rec = { pulledToTop: 0, blank: 0, samples: 0, oracleVisible: [] as string[] };
    w.__sd = { seen, rec };
    let last = scrollY;
    addEventListener('scroll', () => {
      if (last > 4000 && scrollY < 1500) rec.pulledToTop++;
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
        if (verdict === 'shown' && p.getBoundingClientRect().height > 0) {
          const junk = header(p).find((t) => oracle.includes(t));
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

  return page.evaluate(() => {
    type Rec = { pulledToTop: number; blank: number; samples: number; oracleVisible: string[] };
    const { seen, rec } = (window as unknown as { __sd: { seen: Map<string, string>; rec: Rec } }).__sd;
    const tally: Record<string, number> = {};
    for (const v of seen.values()) tally[v] = (tally[v] ?? 0) + 1;
    return { posts: seen.size, tally, pulledToTop: rec.pulledToTop, blankRatio: rec.blank / Math.max(1, rec.samples), oracleVisible: rec.oracleVisible };
  });
}

/** Reels tab is blocked. */
async function reels({ page, open, settings }: ScenarioContext): Promise<ScenarioResult> {
  await settings();
  await open('/reels/');
  const path = new URL(page.url()).pathname;
  return {
    scenario: 'reels',
    metrics: { finalUrl: page.url() },
    checks: [check('Reels tab redirects away', !path.startsWith('/reels'), page.url())],
  };
}

/** Explore grid hidden, search still usable. */
async function explore({ page, open, settings }: ScenarioContext): Promise<ScenarioResult> {
  await settings();
  await open('/explore/');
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
async function directMessages({ page, open, settings }: ScenarioContext): Promise<ScenarioResult> {
  await settings();
  await open('/direct/inbox/');
  // Nav links to endless feeds (Reels) are hidden on every page by design; anything else in DMs is a bug.
  const marks = await count(page, 'main [data-sd-hide]:not([data-sd-hide="nav"])');
  const st = await engineState(page);
  return {
    scenario: 'direct-messages',
    metrics: { marks, ...st },
    checks: [check('nothing hidden in DMs', marks === 0, `${marks} hidden elements`)],
  };
}

export const instagram: CanaryPlatform = {
  id: 'instagram',
  name: 'Instagram',
  origin: 'https://www.instagram.com',
  loginPath: '/accounts/login/',
  quietPath: '/direct/inbox/',

  /** Logged in = the Messages link exists; logged out / checkpoint = password field or a login URL. */
  async loginState(page: Page) {
    if (/\/accounts\/login|\/challenge\/|\/checkpoint|\/accounts\/suspended|\/auth_platform/.test(page.url())) return 'out';
    const marker = await page.waitForSelector('a[href="/direct/inbox/"], input[type="password"]', { timeout: 15_000 }).catch(() => null);
    if (!marker) return 'out';
    return (await marker.getAttribute('type')) === 'password' ? 'out' : 'in';
  },

  scenarios: { followingFeed, homeFeed, reels, explore, directMessages },

  fixtures: [
    { name: 'live-following', path: '/', settings: {} },
    { name: 'live-home', path: '/', settings: { followingFeed: false } },
    { name: 'live-explore', path: '/explore/', settings: {} },
  ],

  keepTexts: (rules) => {
    const l = rules.labels as Record<string, string[]>;
    return [
      ...l.ad!, ...l.suggested!, ...l.follow!,
      'Search', 'Following', 'See all', 'Verified', 'More options', 'Original audio', 'Learn more', 'Shop now', 'Book now',
      'Install now', 'Sign up', 'Like', 'Comment', 'Share', 'Save', 'Home', 'Reels', 'Messages', 'Explore',
    ];
  },
  ariaPrefixes: (rules) => (rules.labels as Record<string, string[]>).storyPrefixes!,
};

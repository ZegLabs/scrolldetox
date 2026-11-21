/**
 * Snapshot tests over anonymized copies of Instagram's real page structure.
 *
 * Fixtures live in test/fixtures/*.html. The canary writes new ones when a live run passes.
 * Each file starts with a metadata comment:
 *   <!-- sd-fixture {"path":"/","search":"","settings":{...},"rulesVersion":1,"capturedAt":"..."} -->
 * Elements the live extension hid carry data-expect-hide="<reason>".
 *
 * Two kinds of checks:
 *  1. Verdicts: the engine must hide exactly what it hid live when the capture was taken.
 *  2. Invariants that must hold for any fixture, so new snapshots drop in without edits.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyDom, createGuardState, HIDE_ATTR } from '@scrolldetox/core';
import { BUNDLED_RULES, instagram, on } from './helpers';

// Vitest runs from the package root.
const DIR = join(process.cwd(), 'test', 'fixtures');
const files = readdirSync(DIR).filter((f) => f.endsWith('.html'));

interface Meta {
  path: string;
  search?: string;
  /** Instagram feature overrides active when the snapshot was taken. */
  settings?: Record<string, boolean>;
}

function load(file: string): Meta {
  const html = readFileSync(join(DIR, file), 'utf8');
  const m = html.match(/<!--\s*sd-fixture\s+(\{[\s\S]*?\})\s*-->/);
  if (!m) throw new Error(`${file}: missing sd-fixture metadata comment`);
  document.documentElement.removeAttribute('data-sd-tripped');
  document.body.innerHTML = html.replace(m[0], '');
  return JSON.parse(m[1]!) as Meta;
}

function run(meta: Meta) {
  const settings = on(meta.settings ?? {});
  applyDom(document, instagram, settings, BUNDLED_RULES, { pathname: meta.path, search: meta.search ?? '' }, createGuardState());
  return settings.features;
}

/** Same header definition as the engine, written independently. */
function headerLeaves(post: Element): string[] {
  const out: string[] = [];
  for (const el of Array.from(post.querySelectorAll('*'))) {
    if (out.length >= 14) break;
    if (out.length && (el.tagName === 'IMG' || el.tagName === 'VIDEO')) break;
    if (el.childElementCount === 0 && el.textContent?.trim()) out.push(el.textContent.trim());
  }
  return out;
}

describe.each(files)('fixture %s', (file) => {
  it('engine hides exactly what it hid live', () => {
    const meta = load(file);
    run(meta);
    const mismatches: string[] = [];
    document.body.querySelectorAll(`[data-expect-hide], [${HIDE_ATTR}]`).forEach((el) => {
      const want = el.getAttribute('data-expect-hide');
      const got = el.getAttribute(HIDE_ATTR);
      if (want !== got) mismatches.push(`<${el.tagName.toLowerCase()}> expected ${want ?? 'visible'}, got ${got ?? 'visible'}`);
    });
    expect(mismatches).toEqual([]);
  });

  it('invariants: ads hidden, plain posts from followed accounts kept, navigation and DMs untouched', () => {
    const meta = load(file);
    const settings = run(meta);
    const posts = Array.from(document.querySelectorAll(BUNDLED_RULES.selectors.post));
    const onFeed = meta.path === '/';

    for (const post of posts) {
      const reason = post.getAttribute(HIDE_ATTR);
      if (!onFeed) {
        expect(reason, 'posts outside the home feed are never hidden').toBeNull();
        continue;
      }
      const header = headerLeaves(post);
      if (settings.hideAds && header.some((t) => BUNDLED_RULES.labels.ad.includes(t))) {
        expect(reason, 'a post labelled as an ad must be hidden').toBe('ad');
      }
      const plain =
        post.querySelector('time[datetime]') &&
        post.querySelector('a[href^="/p/"], a[href^="/reel/"], a[href^="/reels/"]') &&
        !header.some((t) => BUNDLED_RULES.labels.ad.includes(t) || BUNDLED_RULES.labels.suggested.includes(t)) &&
        !Array.from(post.querySelectorAll('button, [role="button"]')).some((b) =>
          BUNDLED_RULES.labels.follow.includes(b.textContent?.trim() ?? ''),
        );
      if (plain && !(settings.hideFeedVideos && post.querySelector('video, a[href^="/reel"]'))) {
        expect(reason, 'a plain post from a followed account must stay visible').toBeNull();
      }
    }

    if (onFeed && posts.length) {
      expect(posts.some((p) => !p.hasAttribute(HIDE_ATTR)), 'the feed must never be completely hidden').toBe(true);
    }

    // Navigation stays usable (the Reels link is the only nav item we may hide).
    document.querySelectorAll('a[href="/"], a[href="/direct/inbox/"], a[href="/explore/"]').forEach((a) => {
      expect(a.closest(`[${HIDE_ATTR}]`), `nav link ${a.getAttribute('href')} must stay visible`).toBeNull();
    });
    if (meta.path.startsWith('/direct/')) {
      expect(document.querySelectorAll(`main [${HIDE_ATTR}]:not([${HIDE_ATTR}="nav"])`).length, 'nothing in DMs is hidden').toBe(0);
    }
  });
});

it('has at least one fixture', () => {
  expect(files.length).toBeGreaterThan(0);
});

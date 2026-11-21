import { beforeEach, describe, expect, it } from 'vitest';
import { applyDom, createGuardState, HIDE_ATTR } from '@scrolldetox/core';
import { BUNDLED_RULES, instagram, on } from './helpers';

// Synthetic markup only. "Rendered" posts have media plus at least 3 action buttons.
const actions = '<div role="button">Like</div><div role="button">Comment</div><div role="button">Share</div>';
const organic = (i: number) => `
  <article><div><a href="/u${i}/"><span>user${i}</span></a><time datetime="2026-01-01T00:00:00Z">1h</time></div>
  <div><a href="/p/P${i}/"><img alt=""></a></div>${actions}</article>`;
/** What every post would look like if Instagram dropped timestamps and permalinks. */
const bare = (i: number) => `
  <article><div><a href="/u${i}/"><span>user${i}</span></a></div><div><img alt=""></div>${actions}</article>`;
const realAd = `
  <article><div><a href="https://example.com/"><span>brand</span></a><span>Ad</span></div><div><img alt=""></div>${actions}</article>`;
const withFollow = (i: number) => organic(i).replace('</time>', '</time><div role="button">Follow</div>');

const S = on();
const hidden = (reason: string) => document.querySelectorAll(`article[${HIDE_ATTR}="${reason}"]`).length;
const tripped = () => document.documentElement.getAttribute('data-sd-tripped');

describe('over-hiding guards', () => {
  beforeEach(() => {
    document.documentElement.removeAttribute('data-sd-tripped');
  });

  it('switches off the structural ad rule when it matches almost every post', () => {
    document.body.innerHTML = `<main>${Array.from({ length: 10 }, (_, i) => bare(i)).join('')}</main>`;
    const guard = createGuardState();
    applyDom(document, instagram, S, BUNDLED_RULES, '/', guard);
    expect(tripped()).toBe('structuralAd');
    expect(hidden('ad')).toBe(0); // feed stays visible instead of going empty
  });

  it('still hides labelled ads after the structural rule trips', () => {
    document.body.innerHTML = `<main>${Array.from({ length: 10 }, (_, i) => bare(i)).join('')}${realAd}</main>`;
    applyDom(document, instagram, S, BUNDLED_RULES, '/', createGuardState());
    expect(tripped()).toBe('structuralAd');
    expect(hidden('ad')).toBe(1);
  });

  it('does not trip on a normal feed with a few ads', () => {
    document.body.innerHTML = `<main>${Array.from({ length: 10 }, (_, i) => organic(i)).join('')}${realAd}${realAd}</main>`;
    applyDom(document, instagram, S, BUNDLED_RULES, '/', createGuardState());
    expect(tripped()).toBeNull();
    expect(hidden('ad')).toBe(2);
  });

  it('switches off the Follow-button rule on the Following feed if it matches too much', () => {
    document.body.innerHTML = `<main>${Array.from({ length: 10 }, (_, i) => withFollow(i)).join('')}</main>`;
    applyDom(document, instagram, S, BUNDLED_RULES, { pathname: '/', search: '?variant=following' }, createGuardState());
    expect(tripped()).toBe('followButton');
    expect(hidden('suggested')).toBe(0);
  });

  it('never guards suggested posts on the algorithmic feed (they can legitimately be ~100%)', () => {
    document.body.innerHTML = `<main>${Array.from({ length: 10 }, (_, i) => withFollow(i)).join('')}</main>`;
    applyDom(document, instagram, S, BUNDLED_RULES, '/', createGuardState());
    expect(tripped()).toBeNull();
    expect(hidden('suggested')).toBe(10);
  });

  it('waits for enough rendered posts before judging', () => {
    document.body.innerHTML = `<main>${Array.from({ length: 4 }, (_, i) => bare(i)).join('')}</main>`;
    applyDom(document, instagram, S, BUNDLED_RULES, '/', createGuardState());
    expect(tripped()).toBeNull();
  });

  it('respects kill switches from rules.json', () => {
    const rules = { ...BUNDLED_RULES, signals: { ...BUNDLED_RULES.signals, labelledAd: false, structuralAd: false } };
    document.body.innerHTML = `<main>${organic(1)}${realAd}</main>`;
    applyDom(document, instagram, S, rules, '/', createGuardState());
    expect(hidden('ad')).toBe(0);
  });
});

describe('page-level blocks can never swallow the page', () => {
  const page = `
    <nav><a href="/">Home</a><a href="/direct/inbox/">Messages</a></nav>
    <main>
      <div class="tray"><div aria-label="Story by a"></div></div>
      ${organic(1)}${organic(2)}
      <div class="side"><span>Suggested for you</span><a href="/explore/people/">See all</a></div>
    </main>`;

  it('a sidebar boundary that matches nothing does not hide the feed', () => {
    document.body.innerHTML = page;
    const rules = { ...BUNDLED_RULES, selectors: { ...BUNDLED_RULES.selectors, sidebarBoundary: 'a[href="/nothing/"]' } };
    applyDom(document, instagram, S, rules, '/', createGuardState());
    expect(document.querySelector('main')!.hasAttribute(HIDE_ATTR)).toBe(false);
    expect(document.querySelectorAll(`article[${HIDE_ATTR}]`).length).toBe(0);
    expect(document.querySelector('nav')!.closest(`[${HIDE_ATTR}]`)).toBeNull();
  });

  it('a single story bubble whose parent holds the feed does not hide the feed', () => {
    document.body.innerHTML = `<main><div aria-label="Story by a"></div>${organic(1)}</main>`;
    applyDom(document, instagram, on({ hideStories: true }), BUNDLED_RULES, '/', createGuardState());
    expect(document.querySelector('main')!.hasAttribute(HIDE_ATTR)).toBe(false);
  });

  it('an Explore grid that would include the search box is never hidden as a block', () => {
    document.body.innerHTML = `<main><div class="wrap"><input placeholder="Search"><a href="/p/A/"><img></a><a href="/p/B/"><img></a></div></main>`;
    applyDom(document, instagram, S, BUNDLED_RULES, '/explore/', createGuardState());
    expect(document.querySelector('.wrap')!.hasAttribute(HIDE_ATTR)).toBe(false);
    expect(document.querySelector('input')!.closest(`[${HIDE_ATTR}]`)).toBeNull();
  });
});

describe('stories bar', () => {
  // Mirrors Instagram's structure: the list sits in wrappers; the arrow buttons are siblings.
  const tray = `
    <div class="tray-outer"><div class="tray">
      <div role="presentation"><div><ul>
        <li><div aria-label="Story by a, not seen"></div></li><li><div aria-label="Story by b, not seen"></div></li>
      </ul></div></div>
      <button aria-label="Go back"></button><button aria-label="Next"></button>
    </div></div>`;

  it('hides the whole bar including its arrow buttons, but not the feed', () => {
    document.body.innerHTML = `<main><div class="column">${tray}<div class="feed">${organic(1)}</div></div></main>`;
    applyDom(document, instagram, on({ hideStories: true }), BUNDLED_RULES, '/', createGuardState());
    expect(document.querySelector('.tray-outer')!.getAttribute(HIDE_ATTR)).toBe('stories');
    expect(document.querySelector('button[aria-label="Next"]')!.closest(`[${HIDE_ATTR}]`)).not.toBeNull();
    expect(document.querySelector('.column')!.hasAttribute(HIDE_ATTR)).toBe(false);
    expect(document.querySelector('article')!.closest(`[${HIDE_ATTR}]`)).toBeNull();
  });

  it('stops before the feed column even when no posts are mounted', () => {
    document.body.innerHTML = `<main><div class="column">${tray}<div class="feed"></div></div></main>`;
    applyDom(document, instagram, on({ hideStories: true }), BUNDLED_RULES, '/', createGuardState());
    expect(document.querySelector('.tray-outer')!.getAttribute(HIDE_ATTR)).toBe('stories');
    expect(document.querySelector('.column')!.hasAttribute(HIDE_ATTR)).toBe(false);
  });
});

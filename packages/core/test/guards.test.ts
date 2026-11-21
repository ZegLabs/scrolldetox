import { beforeEach, describe, expect, it } from 'vitest';
import { applyDom, BUNDLED_RULES, createGuardState, DEFAULT_SETTINGS, HIDE_ATTR } from '../src';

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

const S = DEFAULT_SETTINGS;
const hidden = (reason: string) => document.querySelectorAll(`article[${HIDE_ATTR}="${reason}"]`).length;
const tripped = () => document.documentElement.getAttribute('data-sd-tripped');

describe('over-hiding guards', () => {
  beforeEach(() => {
    document.documentElement.removeAttribute('data-sd-tripped');
  });

  it('switches off the structural ad rule when it matches almost every post', () => {
    document.body.innerHTML = `<main>${Array.from({ length: 10 }, (_, i) => bare(i)).join('')}</main>`;
    const guard = createGuardState();
    applyDom(document, S, BUNDLED_RULES, '/', guard);
    expect(tripped()).toBe('structuralAd');
    expect(hidden('ad')).toBe(0); // feed stays visible instead of going empty
  });

  it('still hides labelled ads after the structural rule trips', () => {
    document.body.innerHTML = `<main>${Array.from({ length: 10 }, (_, i) => bare(i)).join('')}${realAd}</main>`;
    applyDom(document, S, BUNDLED_RULES, '/', createGuardState());
    expect(tripped()).toBe('structuralAd');
    expect(hidden('ad')).toBe(1);
  });

  it('does not trip on a normal feed with a few ads', () => {
    document.body.innerHTML = `<main>${Array.from({ length: 10 }, (_, i) => organic(i)).join('')}${realAd}${realAd}</main>`;
    applyDom(document, S, BUNDLED_RULES, '/', createGuardState());
    expect(tripped()).toBeNull();
    expect(hidden('ad')).toBe(2);
  });

  it('switches off the Follow-button rule on the Following feed if it matches too much', () => {
    document.body.innerHTML = `<main>${Array.from({ length: 10 }, (_, i) => withFollow(i)).join('')}</main>`;
    applyDom(document, S, BUNDLED_RULES, { pathname: '/', search: '?variant=following' }, createGuardState());
    expect(tripped()).toBe('followButton');
    expect(hidden('suggested')).toBe(0);
  });

  it('never guards suggested posts on the algorithmic feed (they can legitimately be ~100%)', () => {
    document.body.innerHTML = `<main>${Array.from({ length: 10 }, (_, i) => withFollow(i)).join('')}</main>`;
    applyDom(document, S, BUNDLED_RULES, '/', createGuardState());
    expect(tripped()).toBeNull();
    expect(hidden('suggested')).toBe(10);
  });

  it('waits for enough rendered posts before judging', () => {
    document.body.innerHTML = `<main>${Array.from({ length: 4 }, (_, i) => bare(i)).join('')}</main>`;
    applyDom(document, S, BUNDLED_RULES, '/', createGuardState());
    expect(tripped()).toBeNull();
  });

  it('respects kill switches from rules.json', () => {
    const rules = { ...BUNDLED_RULES, signals: { ...BUNDLED_RULES.signals, labelledAd: false, structuralAd: false } };
    document.body.innerHTML = `<main>${organic(1)}${realAd}</main>`;
    applyDom(document, S, rules, '/', createGuardState());
    expect(hidden('ad')).toBe(0);
  });
});

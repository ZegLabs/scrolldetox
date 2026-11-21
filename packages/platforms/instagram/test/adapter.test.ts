import { applyDom, HIDE_ATTR } from '@scrolldetox/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { BUNDLED_RULES, DEFAULTS, instagram, off, on, route } from './helpers';

const post = (i: number) => document.querySelectorAll('article')[i]!;
const run = (path: string, s = on()) => applyDom(document, instagram, s, BUNDLED_RULES, path);

describe('routes', () => {
  it('sends home to the following feed', () => {
    expect(route('https://www.instagram.com/')).toEqual({ action: 'redirect', to: '/?variant=following' });
    expect(route('https://www.instagram.com/?variant=following')).toEqual({ action: 'allow' });
    expect(route('https://www.instagram.com/?variant=favorites')).toEqual({ action: 'allow' });
    expect(route('https://www.instagram.com/', { followingFeed: false })).toEqual({ action: 'allow' });
  });

  it('blocks the reels tab and viewer but allows single reels', () => {
    expect(route('https://www.instagram.com/reels/')).toEqual({ action: 'redirect', to: '/?variant=following' });
    expect(route('https://www.instagram.com/reels/ABC123/')).toEqual({ action: 'redirect', to: '/reel/ABC123/' });
    expect(route('https://www.instagram.com/reel/ABC123/')).toEqual({ action: 'allow' });
    const strict = { allowSingleReels: false };
    expect(route('https://www.instagram.com/reels/ABC123/', strict)).toEqual({ action: 'redirect', to: '/?variant=following' });
    expect(route('https://www.instagram.com/reel/ABC123/', strict)).toEqual({ action: 'redirect', to: '/?variant=following' });
  });

  it('keeps search reachable, blocks suggested people', () => {
    expect(route('https://www.instagram.com/explore/')).toEqual({ action: 'allow' });
    expect(route('https://www.instagram.com/explore/search/')).toEqual({ action: 'allow' });
    expect(route('https://www.instagram.com/explore/people/')).toEqual({ action: 'redirect', to: '/?variant=following' });
  });

  it('never touches DMs or profiles', () => {
    expect(route('https://www.instagram.com/direct/inbox/')).toEqual({ action: 'allow' });
    expect(route('https://www.instagram.com/some.user/')).toEqual({ action: 'allow' });
  });

  describe('when settings change', () => {
    const F = new URL('https://www.instagram.com/?variant=following');
    const change = (url: URL, prev: object | null, next: object | null) =>
      instagram.decideRouteOnChange!(url, prev && { ...DEFAULTS, ...prev }, next && { ...DEFAULTS, ...next }, BUNDLED_RULES);
    it('leaves the Following feed when the option or ScrollDetox is turned off', () => {
      expect(change(F, {}, { followingFeed: false })).toEqual({ action: 'redirect', to: '/' });
      expect(change(F, {}, null)).toEqual({ action: 'redirect', to: '/' });
    });
    it('does not move the user for unrelated changes or other pages', () => {
      expect(change(F, {}, { hideAds: false })).toBeNull();
      expect(change(new URL('https://www.instagram.com/direct/inbox/'), {}, { followingFeed: false })).toBeNull();
    });
  });
});

// Synthetic markup that mirrors the structure observed on instagram.com (no real data).
const organic = (user: string, extra = '') => `
  <article>
    <div><a href="/${user}/"><span>${user}</span></a><span>•</span><time datetime="2026-01-01T00:00:00Z">1h</time>${extra}</div>
    <div><a href="/p/POST_${user}/"><img src="x.jpg" alt=""></a></div>
    <section><span>Liked by someone</span></section>
  </article>`;
const ad = `
  <article>
    <div><a href="https://example.com/brand"><span>brand</span></a><span>Ad</span></div>
    <div><img src="ad.jpg" alt=""></div>
    <a href="https://example.com/buy"><span>Shop now</span></a>
  </article>`;
const unlabelledAd = `
  <article>
    <div><a href="https://example.com/brand"><span>brand</span></a><span>Publicité</span></div>
    <div><img src="ad.jpg" alt=""></div>
  </article>`;
const suggested = organic('stranger', '<div><span>Suggested for you</span></div><div role="button">Follow</div>');
const videoPost = `
  <article>
    <div><a href="/creator/"><span>creator</span></a><time datetime="2026-01-01T00:00:00Z">2h</time></div>
    <div><a href="/reels/VID1/"><video></video></a></div>
  </article>`;
const captionSaysAd = organic('friend').replace('Liked by someone', 'Ad');

describe('signals', () => {
  const sig = (html: string) => {
    const d = document.createElement('div');
    d.innerHTML = html;
    return instagram.signals(d.firstElementChild!, BUNDLED_RULES);
  };
  it('detects labelled and structural ads', () => {
    expect(sig(ad).labelledAd).toBe(true);
    expect(sig(unlabelledAd)).toMatchObject({ labelledAd: false, structuralAd: true });
    expect(sig(organic('friend'))).toMatchObject({ labelledAd: false, structuralAd: false });
  });
  it('detects suggested posts and videos', () => {
    expect(sig(suggested)).toMatchObject({ labelledSuggested: true, followButton: true });
    expect(sig(organic('friend'))).toMatchObject({ labelledSuggested: false, followButton: false });
    expect(sig(videoPost).video).toBe(true);
  });
});

describe('page', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <nav><a href="/reels/">Reels</a><a href="/direct/inbox/">Messages</a></nav>
      <main>
        <div class="tray"><div aria-label="Story by a, not seen"></div><div aria-label="Story by b, not seen"></div></div>
        <div class="feed">${organic('friend')}${ad}${suggested}${videoPost}</div>
        <aside><div class="sugg"><span>Suggested for you</span><a href="/explore/people/">See all</a><div role="button">Follow</div></div>
          <footer><a href="/legal/privacy/">Privacy</a></footer></aside>
      </main>`;
  });
  const hidden = () => Array.from(document.querySelectorAll(`[${HIDE_ATTR}]`)).map((e) => e.getAttribute(HIDE_ATTR));

  it('hides ads and suggested posts, keeps friends', () => {
    run('/');
    expect(post(0).hasAttribute(HIDE_ATTR)).toBe(false);
    expect(post(1).getAttribute(HIDE_ATTR)).toBe('ad');
    expect(post(2).getAttribute(HIDE_ATTR)).toBe('suggested');
    expect(post(3).hasAttribute(HIDE_ATTR)).toBe(false); // feed videos allowed by default
    expect(document.querySelector('.sugg')!.getAttribute(HIDE_ATTR)).toBe('suggested');
    expect(document.querySelector('a[href="/reels/"]')!.getAttribute(HIDE_ATTR)).toBe('nav');
    expect(document.querySelector('footer')!.hasAttribute(HIDE_ATTR)).toBe(false);
    expect(document.documentElement.getAttribute('data-sd-flags')).toBe('hide-reels');
    expect(document.documentElement.getAttribute('data-sd-platform')).toBe('instagram');
  });

  it('leaves posts alone outside the home feed', () => {
    run('/p/SOMEPOST/');
    expect(document.querySelectorAll(`article[${HIDE_ATTR}]`).length).toBe(0);
  });

  it('does not hide a friend whose caption is just "Ad"', () => {
    document.querySelector('.feed')!.innerHTML = captionSaysAd;
    run('/');
    expect(hidden()).not.toContain('ad');
  });

  it('honours optional toggles and is reversible', () => {
    run('/', on({ hideStories: true, hideFeedVideos: true }));
    expect(document.querySelector('.tray')!.getAttribute(HIDE_ATTR)).toBe('stories');
    expect(post(3).getAttribute(HIDE_ATTR)).toBe('short-video');

    run('/', on({ hideStories: false }));
    expect(document.querySelector('.tray')!.hasAttribute(HIDE_ATTR)).toBe(false);
    expect(post(3).hasAttribute(HIDE_ATTR)).toBe(false);

    run('/', off);
    expect(hidden()).toEqual([]);
    expect(document.documentElement.hasAttribute('data-sd-flags')).toBe(false);
  });

  it('hides the explore grid but keeps the search box', () => {
    document.body.innerHTML = `<main><div><div class="search"><input placeholder="Search"></div>
      <div class="grid"><a href="/p/A/"><img></a><a href="/reel/B/"><img></a><a href="/p/C/"><img></a></div></div></main>`;
    run('/explore/');
    expect(document.querySelector('.grid')!.getAttribute(HIDE_ATTR)).toBe('discover');
    expect(document.querySelector('.search')!.hasAttribute(HIDE_ATTR)).toBe(false);
    run('/some.user/');
    expect(document.querySelector('.grid')!.hasAttribute(HIDE_ATTR)).toBe(false);
  });
});

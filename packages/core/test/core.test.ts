import { beforeEach, describe, expect, it } from 'vitest';
import { applyDom, classifyPost, decideRoute, decideRouteOnChange, DEFAULT_CONFIG, DEFAULT_SETTINGS, HIDE_ATTR, normalizeSettings } from '../src';

const S = DEFAULT_SETTINGS;
const post = (i: number) => document.querySelectorAll('article')[i]!;

describe('decideRoute', () => {
  const go = (href: string, s = S) => decideRoute(href, s);

  it('sends home to the following feed', () => {
    expect(go('https://www.instagram.com/')).toEqual({ action: 'redirect', to: '/?variant=following' });
    expect(go('https://www.instagram.com/?variant=following')).toEqual({ action: 'allow' });
    expect(go('https://www.instagram.com/?variant=favorites')).toEqual({ action: 'allow' });
    expect(go('https://www.instagram.com/', { ...S, followingFeed: false })).toEqual({ action: 'allow' });
  });

  it('blocks the reels tab and viewer but allows single reels', () => {
    expect(go('https://www.instagram.com/reels/')).toEqual({ action: 'redirect', to: '/?variant=following' });
    expect(go('https://www.instagram.com/reels/ABC123/')).toEqual({ action: 'redirect', to: '/reel/ABC123/' });
    expect(go('https://www.instagram.com/reel/ABC123/')).toEqual({ action: 'allow' });
    const strict = { ...S, allowSingleReels: false };
    expect(go('https://www.instagram.com/reels/ABC123/', strict)).toEqual({ action: 'redirect', to: '/?variant=following' });
    expect(go('https://www.instagram.com/reel/ABC123/', strict)).toEqual({ action: 'redirect', to: '/?variant=following' });
  });

  it('keeps search reachable, blocks suggested people', () => {
    expect(go('https://www.instagram.com/explore/')).toEqual({ action: 'allow' });
    expect(go('https://www.instagram.com/explore/search/')).toEqual({ action: 'allow' });
    expect(go('https://www.instagram.com/explore/people/')).toEqual({ action: 'redirect', to: '/?variant=following' });
  });

  it('never touches DMs, profiles, or anything when disabled', () => {
    expect(go('https://www.instagram.com/direct/inbox/')).toEqual({ action: 'allow' });
    expect(go('https://www.instagram.com/some.user/')).toEqual({ action: 'allow' });
    expect(go('https://www.instagram.com/reels/', { ...S, enabled: false })).toEqual({ action: 'allow' });
  });
});

describe('decideRouteOnChange', () => {
  const F = 'https://www.instagram.com/?variant=following';
  it('leaves the Following feed when the option or the extension is turned off', () => {
    expect(decideRouteOnChange(F, S, { ...S, followingFeed: false })).toEqual({ action: 'redirect', to: '/' });
    expect(decideRouteOnChange(F, S, { ...S, enabled: false })).toEqual({ action: 'redirect', to: '/' });
  });
  it('goes to the Following feed when the option is turned on', () => {
    const off = { ...S, followingFeed: false };
    expect(decideRouteOnChange('https://www.instagram.com/', off, S)).toEqual({ action: 'redirect', to: '/?variant=following' });
  });
  it('does not move the user for unrelated changes or other pages', () => {
    expect(decideRouteOnChange(F, S, { ...S, hideAds: false })).toEqual({ action: 'allow' });
    expect(decideRouteOnChange('https://www.instagram.com/direct/inbox/', S, { ...S, followingFeed: false })).toEqual({ action: 'allow' });
  });
});

describe('normalizeSettings', () => {
  it('fills defaults and ignores junk', () => {
    expect(normalizeSettings({ hideAds: false, bogus: 1, hideReels: 'yes' })).toEqual({ ...S, hideAds: false });
    expect(normalizeSettings(null)).toEqual(S);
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

describe('classifyPost', () => {
  const el = (html: string) => {
    const d = document.createElement('div');
    d.innerHTML = html;
    return d.firstElementChild!;
  };
  it('detects labelled and structural ads', () => {
    expect(classifyPost(el(ad), DEFAULT_CONFIG).ad).toBe(true);
    expect(classifyPost(el(unlabelledAd), DEFAULT_CONFIG).ad).toBe(true);
    expect(classifyPost(el(organic('friend')), DEFAULT_CONFIG).ad).toBe(false);
  });
  it('detects suggested posts and videos', () => {
    expect(classifyPost(el(suggested), DEFAULT_CONFIG).suggested).toBe(true);
    expect(classifyPost(el(organic('friend')), DEFAULT_CONFIG).suggested).toBe(false);
    expect(classifyPost(el(videoPost), DEFAULT_CONFIG).video).toBe(true);
  });
});

describe('applyDom', () => {
  beforeEach(() => {
    document.documentElement.removeAttribute('data-sd-reels');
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
    applyDom(document, S, DEFAULT_CONFIG, '/');
    const posts = [0, 1, 2, 3].map(post);
    expect(posts[0]!.hasAttribute(HIDE_ATTR)).toBe(false);
    expect(posts[1]!.getAttribute(HIDE_ATTR)).toBe('ad');
    expect(posts[2]!.getAttribute(HIDE_ATTR)).toBe('suggested');
    expect(posts[3]!.hasAttribute(HIDE_ATTR)).toBe(false); // feed videos allowed by default
    expect(document.querySelector('.sugg')!.getAttribute(HIDE_ATTR)).toBe('sidebar');
    expect(document.querySelector('footer')!.hasAttribute(HIDE_ATTR)).toBe(false);
    expect(document.documentElement.hasAttribute('data-sd-reels')).toBe(true);
  });

  it('leaves posts alone outside the home feed', () => {
    applyDom(document, S, DEFAULT_CONFIG, '/p/SOMEPOST/');
    expect(hidden().filter((r) => r === 'ad' || r === 'suggested')).toEqual([]);
  });

  it('does not hide a friend whose caption is just "Ad"', () => {
    document.querySelector('.feed')!.innerHTML = captionSaysAd;
    applyDom(document, S, DEFAULT_CONFIG, '/');
    expect(hidden()).not.toContain('ad');
  });

  it('honours optional toggles and is reversible', () => {
    applyDom(document, { ...S, hideStories: true, hideFeedVideos: true }, DEFAULT_CONFIG, '/');
    expect(document.querySelector('.tray')!.getAttribute(HIDE_ATTR)).toBe('stories');
    expect(post(3).getAttribute(HIDE_ATTR)).toBe('video');

    applyDom(document, { ...S, hideStories: false }, DEFAULT_CONFIG, '/');
    expect(document.querySelector('.tray')!.hasAttribute(HIDE_ATTR)).toBe(false);
    expect(post(3).hasAttribute(HIDE_ATTR)).toBe(false);

    applyDom(document, { ...S, enabled: false }, DEFAULT_CONFIG, '/');
    expect(hidden()).toEqual([]);
    expect(document.documentElement.hasAttribute('data-sd-reels')).toBe(false);
  });

  it('hides the explore grid but keeps the search box', () => {
    document.body.innerHTML = `<main><div><div class="search"><input placeholder="Search"></div>
      <div class="grid"><a href="/p/A/"><img></a><a href="/reel/B/"><img></a><a href="/p/C/"><img></a></div></div></main>`;
    applyDom(document, S, DEFAULT_CONFIG, '/explore/');
    expect(document.querySelector('.grid')!.getAttribute(HIDE_ATTR)).toBe('explore');
    expect(document.querySelector('.search')!.hasAttribute(HIDE_ATTR)).toBe(false);
    applyDom(document, S, DEFAULT_CONFIG, '/some.user/');
    expect(document.querySelector('.grid')!.hasAttribute(HIDE_ATTR)).toBe(false);
  });
});

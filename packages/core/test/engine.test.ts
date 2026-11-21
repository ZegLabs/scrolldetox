/**
 * Engine tests with a made-up platform ("Example"). Nothing here knows about Instagram: if a new
 * platform can be expressed as an adapter like this one, it plugs in without engine changes.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import {
  acceptRules,
  activeSettings,
  applyDom,
  createGuardState,
  HIDE_ATTR,
  KIND_ATTR,
  normalizeSettings,
  startDetox,
  type BaseRules,
  type PlatformAdapter,
} from '../src';

interface ExampleRules extends BaseRules {
  selectors: { item: string; promoBadge: string; trendingBar: string };
}

const rules: ExampleRules = {
  platform: 'example',
  version: 1,
  minEngine: 1,
  selectors: { item: '.card', promoBadge: '.promo', trendingBar: '.trending' },
  signals: { promo: true, noAuthor: true },
  guards: { minItems: 4, limits: [{ signal: 'noAuthor', maxRatio: 0.5 }] },
};

const example: PlatformAdapter<ExampleRules> = {
  id: 'example',
  name: 'Example',
  hosts: ['example.test'],
  matches: ['*://example.test/*'],
  features: [
    { key: 'hidePromos', group: 'Feed', default: true, label: 'Hide promos', hint: '' },
    { key: 'hideTrending', group: 'Feed', default: false, label: 'Hide trending', hint: '' },
    { key: 'homeIsLatest', group: 'Feed', default: true, label: 'Latest first', hint: '' },
  ],
  bundledRules: rules,
  validateRules: (r) => (typeof (r.selectors as Record<string, unknown>)?.item === 'string' ? null : 'selectors.item missing'),
  protectedSelector: () => 'main, nav',
  decideRoute: (url, f) =>
    f.homeIsLatest && url.pathname === '/' && !url.searchParams.has('sort') ? { action: 'redirect', to: '/?sort=latest' } : { action: 'allow' },
  decideRouteOnChange: (url, prev, next) =>
    prev?.homeIsLatest && !next?.homeIsLatest && url.searchParams.get('sort') === 'latest' ? { action: 'redirect', to: '/' } : null,
  scope: (loc) => (loc.pathname === '/' ? 'feed' : null),
  items: (doc, r) => Array.from(doc.querySelectorAll(r.selectors.item)),
  isRendered: () => true,
  signals: (item, r) => ({ promo: !!item.querySelector(r.selectors.promoBadge), noAuthor: !item.querySelector('.author') }),
  decide: (s, f) => (f.hidePromos && (s.promo || s.noAuthor) ? 'ad' : null),
  blocks: (doc, _loc, f, r) => {
    const el = doc.querySelector(r.selectors.trendingBar);
    return f.hideTrending && el ? [{ el, reason: 'discover', widen: true }] : [];
  },
};

const on = (f: Record<string, boolean> = {}) => ({ enabled: true, features: { hidePromos: true, hideTrending: false, homeIsLatest: true, ...f } });
const card = (promo = false) => `<div class="card"><span class="author">a</span>${promo ? '<b class="promo">Promo</b>' : ''}</div>`;
const anon = '<div class="card"><span>?</span></div>';

describe('settings', () => {
  it('fills defaults per platform and ignores junk', () => {
    const s = normalizeSettings({ platforms: { example: { features: { hideTrending: true, bogus: true, hidePromos: 'no' } } } }, [example]);
    expect(s).toEqual({ enabled: true, platforms: { example: { enabled: true, features: { hidePromos: true, hideTrending: true, homeIsLatest: true } } } });
    expect(normalizeSettings(null, [example]).platforms.example!.features.hidePromos).toBe(true);
  });

  it('migrates the old flat Instagram-only format', () => {
    const fakeIg = { ...example, id: 'instagram', features: [{ key: 'hideAds', group: 'g', default: true, label: '', hint: '' }] };
    const s = normalizeSettings({ enabled: false, hideAds: false }, [fakeIg]);
    expect(s).toEqual({ enabled: false, platforms: { instagram: { enabled: true, features: { hideAds: false } } } });
  });

  it('folds the master switch and the platform switch together', () => {
    const s = normalizeSettings({ enabled: true, platforms: { example: { enabled: false } } }, [example]);
    expect(activeSettings(s, example).enabled).toBe(false);
    expect(activeSettings({ ...s, enabled: false, platforms: { example: { enabled: true, features: {} } } }, example).enabled).toBe(false);
  });
});

describe('rules gate (shared envelope)', () => {
  it('accepts valid rules and checks platform, versions, signals and guards', () => {
    expect(acceptRules(rules, example).ok).toBe(true);
    expect(acceptRules({ ...rules, platform: 'other' }, example).ok).toBe(false);
    expect(acceptRules({ ...rules, minEngine: 999 }, example).ok).toBe(false);
    expect(acceptRules(rules, example, { newerThan: 1 }).ok).toBe(false);
    expect(acceptRules({ ...rules, signals: { promo: 'yes' } }, example).ok).toBe(false);
    expect(acceptRules({ ...rules, guards: { minItems: 4, limits: [{ signal: 'x', maxRatio: 2 }] } }, example).ok).toBe(false);
    expect(acceptRules({ ...rules, selectors: {} }, example)).toEqual({ ok: false, reason: 'selectors.item missing' });
  });
});

describe('applyDom with a second platform', () => {
  beforeEach(() => {
    document.documentElement.removeAttribute('data-sd-tripped');
  });

  it('collapses feed items (zero height kind) and hides blocks (display none kind)', () => {
    document.body.innerHTML = `<nav></nav><main><div class="row"><div class="trending"></div><button>›</button></div>${card()}${card(true)}</main>`;
    applyDom(document, example, on({ hideTrending: true }), rules, '/');
    const cards = document.querySelectorAll('.card');
    expect(cards[0]!.hasAttribute(HIDE_ATTR)).toBe(false);
    expect(cards[1]!.getAttribute(HIDE_ATTR)).toBe('ad');
    expect(cards[1]!.getAttribute(KIND_ATTR)).toBe('item');
    // widened to include its button, but never into <main>
    expect(document.querySelector('.row')!.getAttribute(HIDE_ATTR)).toBe('discover');
    expect(document.querySelector('.row')!.getAttribute(KIND_ATTR)).toBe('block');
    expect(document.querySelector('main')!.hasAttribute(HIDE_ATTR)).toBe(false);
    expect(document.documentElement.getAttribute('data-sd-platform')).toBe('example');
  });

  it('leaves items alone outside a feed scope', () => {
    document.body.innerHTML = `<main>${card(true)}</main>`;
    applyDom(document, example, on(), rules, '/item/1');
    expect(document.querySelector('.card')!.hasAttribute(HIDE_ATTR)).toBe(false);
  });

  it('trips a guarded signal that matches almost everything, and honours kill switches', () => {
    document.body.innerHTML = `<main>${anon.repeat(6)}</main>`;
    applyDom(document, example, on(), rules, '/', createGuardState());
    expect(document.documentElement.getAttribute('data-sd-tripped')).toBe('noAuthor');
    expect(document.querySelectorAll(`[${HIDE_ATTR}]`).length).toBe(0);

    document.body.innerHTML = `<main>${card(true)}</main>`;
    applyDom(document, example, on(), { ...rules, signals: { promo: false, noAuthor: true } }, '/', createGuardState());
    expect(document.querySelector('.card')!.hasAttribute(HIDE_ATTR)).toBe(false);
  });

  it('never hides a block that contains protected content', () => {
    document.body.innerHTML = `<div class="trending"><main>${card()}</main></div>`;
    applyDom(document, example, on({ hideTrending: true }), rules, '/');
    expect(document.querySelector('.trending')!.hasAttribute(HIDE_ATTR)).toBe(false);
  });

  it('clears everything when switched off', () => {
    document.body.innerHTML = `<main>${card(true)}</main>`;
    applyDom(document, example, on(), rules, '/');
    applyDom(document, example, { enabled: false, features: on().features }, rules, '/');
    expect(document.querySelectorAll(`[${HIDE_ATTR}]`).length).toBe(0);
    expect(document.documentElement.hasAttribute('data-sd-active')).toBe(false);
  });
});

describe('runtime routing', () => {
  it('redirects on start, undoes the redirect when switched off, and does nothing while disabled', () => {
    const replaced: string[] = [];
    let href = 'https://example.test/';
    const win = {
      document,
      location: {
        get href() { return href; },
        get pathname() { return new URL(href).pathname; },
        get search() { return new URL(href).search; },
        replace: (to: string) => { replaced.push(to); href = new URL(to, href).href; },
      },
      MutationObserver,
      setInterval: () => 0,
      clearInterval: () => {},
      setTimeout: () => 0,
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as Window;

    const ctl = startDetox(win, example, on(), rules);
    expect(replaced).toEqual(['/?sort=latest']);
    ctl.update(on({ homeIsLatest: false }));
    expect(replaced).toEqual(['/?sort=latest', '/']);
    ctl.update({ enabled: false, features: on().features });
    expect(replaced).toHaveLength(2);
    ctl.stop();
  });
});

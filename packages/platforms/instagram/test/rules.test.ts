import { acceptRules, ENGINE_VERSION } from '@scrolldetox/core';
import { describe, expect, it } from 'vitest';
import { BUNDLED_RULES, instagram, type InstagramRules } from '../src';

const clone = (): InstagramRules => JSON.parse(JSON.stringify(BUNDLED_RULES));

describe('rules/rules.json', () => {
  it('passes the exact gate the extension uses for downloaded rules', () => {
    // If this fails, a published rules.json would be silently ignored by every user.
    const r = acceptRules(BUNDLED_RULES, instagram, { newerThan: BUNDLED_RULES.version - 1, doc: document });
    expect(r).toEqual({ ok: true, rules: BUNDLED_RULES });
  });

  it('is readable by this engine', () => {
    expect(BUNDLED_RULES.minEngine).toBeLessThanOrEqual(ENGINE_VERSION);
  });
});

describe('the gate rejects unsafe or broken Instagram rules', () => {
  const reject = (mutate: (r: InstagramRules) => void, opts: { newerThan?: number; doc?: Document } = { doc: document }) => {
    const r = clone();
    mutate(r);
    const res = acceptRules(r, instagram, opts);
    expect(res.ok).toBe(false);
    return res.ok ? '' : res.reason;
  };

  it('rejects non-objects, missing sections and rules for another platform', () => {
    expect(acceptRules(null, instagram).ok).toBe(false);
    expect(acceptRules('rules', instagram).ok).toBe(false);
    expect(acceptRules([], instagram).ok).toBe(false);
    reject((r) => delete (r as Partial<InstagramRules>).labels);
    reject((r) => delete (r as Partial<InstagramRules>).guards);
    expect(reject((r) => ((r as { platform: string }).platform = 'tiktok'))).toMatch(/platform/);
  });

  it('rejects versions that are not newer, and rules for a newer engine', () => {
    expect(reject(() => {}, { newerThan: BUNDLED_RULES.version })).toBe('not newer');
    expect(reject((r) => (r.minEngine = ENGINE_VERSION + 1))).toMatch(/needs engine/);
    reject((r) => (r.version = 0));
    reject((r) => ((r as { version: unknown }).version = '2'));
  });

  it('rejects empty or dangerous label lists', () => {
    reject((r) => (r.labels.ad = []));
    reject((r) => (r.labels.follow = ['']));
    // An empty story prefix would match every aria-label on the page.
    reject((r) => (r.labels.storyPrefixes = ['']));
    reject((r) => (r.labels.storyPrefixes = ['S']));
    reject((r) => ((r.labels as { ad: unknown }).ad = 'Ad'));
  });

  it('rejects selectors that do not parse', () => {
    expect(reject((r) => (r.selectors.post = 'article['))).toMatch(/does not parse/);
    reject((r) => (r.selectors.postTime = ''));
  });

  it('rejects hiding selectors that would match generic layout', () => {
    for (const bad of ['*', 'div', 'main', 'nav', 'a', 'a[href]', 'section, article', 'li']) {
      expect(reject((r) => (r.selectors.post = bad))).toMatch(/too broad/);
    }
    reject((r) => (r.selectors.exploreTile = 'a'));
    reject((r) => (r.selectors.reelsNavLink = 'a[href^="/"]'));
  });

  it('rejects bad routes, switches and guard values', () => {
    reject((r) => (r.routes.followingVariant = 'following&x=1'));
    reject((r) => ((r.signals as Record<string, unknown>).structuralAd = 'yes'));
    reject((r) => (r.guards.limits[0]!.maxRatio = 1));
    reject((r) => (r.guards.limits[0]!.maxRatio = 0));
    reject((r) => (r.guards.minItems = 1));
  });

  it('accepts a valid newer version', () => {
    const r = clone();
    r.version = BUNDLED_RULES.version + 1;
    r.labels.ad = [...r.labels.ad, 'Promoted'];
    expect(acceptRules(r, instagram, { newerThan: BUNDLED_RULES.version, doc: document }).ok).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { acceptRules, BUNDLED_RULES, ENGINE_VERSION, type Rules } from '../src';

const clone = (): Rules => JSON.parse(JSON.stringify(BUNDLED_RULES));

describe('rules.json', () => {
  it('passes the exact gate the extension uses for remote rules', () => {
    // If this fails, a deployed rules.json would be silently ignored by every user.
    const r = acceptRules(BUNDLED_RULES, { newerThan: BUNDLED_RULES.version - 1, doc: document });
    expect(r).toEqual({ ok: true, rules: BUNDLED_RULES });
  });

  it('is readable by this engine', () => {
    expect(BUNDLED_RULES.minEngine).toBeLessThanOrEqual(ENGINE_VERSION);
  });
});

describe('acceptRules rejects unsafe or broken rules', () => {
  const reject = (mutate: (r: Rules) => void, opts: Parameters<typeof acceptRules>[1] = { doc: document }) => {
    const r = clone();
    mutate(r);
    const res = acceptRules(r, opts);
    expect(res.ok).toBe(false);
    return res.ok ? '' : res.reason;
  };

  it('rejects non-objects and missing sections', () => {
    expect(acceptRules(null).ok).toBe(false);
    expect(acceptRules('rules').ok).toBe(false);
    expect(acceptRules([]).ok).toBe(false);
    reject((r) => delete (r as Partial<Rules>).labels);
    reject((r) => delete (r as Partial<Rules>).guards);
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
    reject((r) => (r.guards.structuralAdMaxRatio = 1));
    reject((r) => (r.guards.structuralAdMaxRatio = 0));
    reject((r) => (r.guards.minPosts = 1));
  });

  it('accepts a valid newer version', () => {
    const r = clone();
    r.version = BUNDLED_RULES.version + 1;
    r.labels.ad = [...r.labels.ad, 'Promoted'];
    expect(acceptRules(r, { newerThan: BUNDLED_RULES.version, doc: document }).ok).toBe(true);
  });
});

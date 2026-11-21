import bundled from '../rules/rules.json';

/**
 * Rules = everything the engine knows about Instagram's page, as plain data.
 *
 * This is the ONLY thing the automated repair pipeline may change and deploy remotely.
 * Behaviour that must never be altered remotely (the zero-height collapse that keeps the
 * virtualized feed working, home-feed-only scoping, never touching DMs/profiles, route
 * blocking for Reels) lives in code and ships only through a reviewed store release.
 */
export interface Rules {
  /** Increases with every published change. Remote rules must be newer than the bundled copy. */
  version: number;
  /** Lowest ENGINE_VERSION that understands this file. */
  minEngine: number;
  labels: {
    /** Exact leaf texts that mark a sponsored post (per locale). */
    ad: string[];
    /** Exact leaf texts that mark a recommended post from a non-followed account. */
    suggested: string[];
    /** Exact text of the "Follow" button on posts from accounts you don't follow. */
    follow: string[];
    /** aria-label prefixes on story bubbles. */
    storyPrefixes: string[];
  };
  selectors: {
    post: string;
    postTime: string;
    /** Links that only organic posts have (permalink). */
    postPermalink: string;
    reelsNavLink: string;
    suggestedSeeAll: string;
    /** Things that mark the edge of the right-hand sidebar suggestion block. */
    sidebarBoundary: string;
    searchInput: string;
    exploreTile: string;
  };
  routes: {
    /** Value of `?variant=` for Instagram's chronological following-only feed. */
    followingVariant: string;
  };
  /** Kill switches: turn off a detection signal without a code release. */
  signals: {
    labelledAd: boolean;
    structuralAd: boolean;
    labelledSuggested: boolean;
    followButton: boolean;
    stories: boolean;
    sidebar: boolean;
    explore: boolean;
  };
  /** Over-hiding protection, see GuardState in dom.ts. */
  guards: {
    minPosts: number;
    structuralAdMaxRatio: number;
    followButtonMaxRatioOnFollowingFeed: number;
  };
}

/** Bump when the engine learns to read new rule fields. */
export const ENGINE_VERSION = 1;

export const BUNDLED_RULES: Rules = bundled as Rules;

export type AcceptResult = { ok: true; rules: Rules } | { ok: false; reason: string };

const SELECTOR_KEYS: (keyof Rules['selectors'])[] = [
  'post', 'postTime', 'postPermalink', 'reelsNavLink', 'suggestedSeeAll', 'sidebarBoundary', 'searchInput', 'exploreTile',
];
const SIGNAL_KEYS: (keyof Rules['signals'])[] = [
  'labelledAd', 'structuralAd', 'labelledSuggested', 'followButton', 'stories', 'sidebar', 'explore',
];
/** Selectors that decide what gets hidden; they must never match generic layout elements. */
const HIDING_SELECTORS: (keyof Rules['selectors'])[] = ['post', 'exploreTile', 'suggestedSeeAll', 'reelsNavLink'];

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function stringList(v: unknown, min: number, minLen: number): string[] | null {
  if (!Array.isArray(v) || v.length < min || v.length > 100) return null;
  for (const s of v) if (typeof s !== 'string' || s.trim().length < minLen || s.length > 80) return null;
  return v as string[];
}

/**
 * The single gate for rules. Used by the extension for remote rules and by the test suite for
 * the repo's rules.json, so a change that would be rejected in the field also fails CI.
 *
 * @param candidate parsed JSON
 * @param opts.newerThan only accept rules with a higher version (remote updates)
 * @param opts.doc a Document used to check that selectors parse and aren't over-broad
 */
export function acceptRules(
  candidate: unknown,
  opts: { newerThan?: number; doc?: Document } = {},
): AcceptResult {
  const fail = (reason: string): AcceptResult => ({ ok: false, reason });
  if (!isObj(candidate)) return fail('not an object');
  const c = candidate;

  if (!Number.isInteger(c.version) || (c.version as number) < 1) return fail('bad version');
  if (!Number.isInteger(c.minEngine) || (c.minEngine as number) < 1) return fail('bad minEngine');
  if ((c.minEngine as number) > ENGINE_VERSION) return fail(`needs engine ${c.minEngine}, have ${ENGINE_VERSION}`);
  if (opts.newerThan !== undefined && (c.version as number) <= opts.newerThan) return fail('not newer');

  if (!isObj(c.labels)) return fail('labels missing');
  if (!stringList(c.labels.ad, 1, 1)) return fail('labels.ad invalid');
  if (!stringList(c.labels.suggested, 1, 3)) return fail('labels.suggested invalid');
  if (!stringList(c.labels.follow, 1, 2)) return fail('labels.follow invalid');
  // An empty or tiny prefix would match every aria-label on the page.
  if (!stringList(c.labels.storyPrefixes, 1, 3)) return fail('labels.storyPrefixes invalid');

  if (!isObj(c.selectors)) return fail('selectors missing');
  for (const k of SELECTOR_KEYS) {
    const v = c.selectors[k];
    if (typeof v !== 'string' || !v.trim() || v.length > 500) return fail(`selectors.${k} invalid`);
  }

  if (!isObj(c.routes) || typeof c.routes.followingVariant !== 'string' || !/^[a-z_]{1,30}$/.test(c.routes.followingVariant)) {
    return fail('routes.followingVariant invalid');
  }

  if (!isObj(c.signals)) return fail('signals missing');
  for (const k of SIGNAL_KEYS) if (typeof c.signals[k] !== 'boolean') return fail(`signals.${k} invalid`);

  if (!isObj(c.guards)) return fail('guards missing');
  const g = c.guards;
  if (!Number.isInteger(g.minPosts) || (g.minPosts as number) < 3 || (g.minPosts as number) > 100) return fail('guards.minPosts invalid');
  for (const k of ['structuralAdMaxRatio', 'followButtonMaxRatioOnFollowingFeed'] as const) {
    const v = g[k];
    if (typeof v !== 'number' || !(v > 0 && v < 1)) return fail(`guards.${k} invalid`);
  }

  if (opts.doc) {
    const reason = checkSelectors(c.selectors as Rules['selectors'], opts.doc);
    if (reason) return fail(reason);
  }
  return { ok: true, rules: candidate as unknown as Rules };
}

/** Selectors must parse, and hiding selectors must not match plain layout elements. */
function checkSelectors(sel: Rules['selectors'], doc: Document): string | null {
  const probe = doc.createElement('div');
  probe.innerHTML =
    '<main></main><nav></nav><section></section><header></header><div></div><span></span><a href="/"></a><a href="/direct/inbox/"></a><ul><li></li></ul>';
  for (const k of SELECTOR_KEYS) {
    try {
      probe.querySelector(sel[k]);
    } catch {
      return `selectors.${k} does not parse`;
    }
  }
  for (const k of HIDING_SELECTORS) {
    if (probe.querySelector(sel[k])) return `selectors.${k} is too broad`;
  }
  return null;
}

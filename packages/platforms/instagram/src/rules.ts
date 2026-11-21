import { checkSelectors, isObj, stringList, type BaseRules } from '@scrolldetox/core';
import bundled from '../rules/rules.json';

/**
 * Everything ScrollDetox knows about Instagram's page, as plain data (rules/rules.json).
 * The automated repair pipeline may change and publish this file; it can't change any code.
 */
export interface InstagramRules extends BaseRules {
  platform: 'instagram';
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
}

export const BUNDLED_RULES = bundled as InstagramRules;

const SELECTOR_KEYS = [
  'post', 'postTime', 'postPermalink', 'reelsNavLink', 'suggestedSeeAll', 'sidebarBoundary', 'searchInput', 'exploreTile',
] as const;
/** Selectors that decide what gets hidden; they must never match generic layout elements. */
const HIDING_KEYS = ['post', 'exploreTile', 'suggestedSeeAll', 'reelsNavLink'] as const;

/** Instagram-specific part of the rules gate (the engine checks the shared envelope). */
export function validateInstagramRules(c: Record<string, unknown>, doc?: Document): string | null {
  if (!isObj(c.labels)) return 'labels missing';
  if (!stringList(c.labels.ad, 1, 1)) return 'labels.ad invalid';
  if (!stringList(c.labels.suggested, 1, 3)) return 'labels.suggested invalid';
  if (!stringList(c.labels.follow, 1, 2)) return 'labels.follow invalid';
  // An empty or tiny prefix would match every aria-label on the page.
  if (!stringList(c.labels.storyPrefixes, 1, 3)) return 'labels.storyPrefixes invalid';

  const sel = checkSelectors(c.selectors, SELECTOR_KEYS, HIDING_KEYS, doc);
  if (sel) return sel;

  if (!isObj(c.routes) || typeof c.routes.followingVariant !== 'string' || !/^[a-z_]{1,30}$/.test(c.routes.followingVariant)) {
    return 'routes.followingVariant invalid';
  }
  return null;
}

import { BUNDLED_RULES, type Rules } from './rules';
import type { DetoxSettings } from './settings';

export type RouteDecision = { action: 'allow' } | { action: 'redirect'; to: string };

const ALLOW: RouteDecision = { action: 'allow' };

/**
 * Decide what to do with a URL on instagram.com. Pure function, easy to unit test.
 * Returned `to` is a path+query relative to the same origin.
 */
export function decideRoute(href: string, s: DetoxSettings, rules: Rules = BUNDLED_RULES): RouteDecision {
  if (!s.enabled) return ALLOW;
  let url: URL;
  try {
    url = new URL(href, 'https://www.instagram.com');
  } catch {
    return ALLOW;
  }
  const path = url.pathname;
  const variant = rules.routes.followingVariant;
  const home = s.followingFeed ? `/?variant=${variant}` : '/';

  // Home feed -> chronological feed of accounts you follow.
  if (s.followingFeed && path === '/' && url.searchParams.get('variant') !== variant) {
    // Keep the other variants the user explicitly picked (e.g. favorites).
    if (!url.searchParams.has('variant')) return { action: 'redirect', to: home };
  }

  if (s.hideReels) {
    // The Reels tab and the endless Reels viewer (/reels/<id>/ lets you swipe forever).
    if (path === '/reels' || path.startsWith('/reels/')) {
      const id = path.split('/')[2];
      if (id && s.allowSingleReels) return { action: 'redirect', to: `/reel/${id}/` };
      return { action: 'redirect', to: home };
    }
    // Single reel permalink (what DMs link to).
    if (path.startsWith('/reel/') && !s.allowSingleReels) return { action: 'redirect', to: home };
  }

  if (s.hideExplore) {
    // Suggested people list. Note: /explore/ itself hosts search, so it is handled in the DOM layer.
    if (path === '/explore/people/' || path.startsWith('/explore/people/')) return { action: 'redirect', to: home };
  }

  return ALLOW;
}

/**
 * Where to go when the user changes settings while on a page. Normal routing only *adds*
 * restrictions; this handles *removing* them, e.g. leaving the Following feed we sent the user to.
 */
export function decideRouteOnChange(
  href: string,
  prev: DetoxSettings,
  next: DetoxSettings,
  rules: Rules = BUNDLED_RULES,
): RouteDecision {
  const wasFollowing = prev.enabled && prev.followingFeed;
  const isFollowing = next.enabled && next.followingFeed;
  if (wasFollowing && !isFollowing) {
    try {
      const url = new URL(href, 'https://www.instagram.com');
      if (url.pathname === '/' && url.searchParams.get('variant') === rules.routes.followingVariant) {
        return { action: 'redirect', to: '/' };
      }
    } catch {
      /* fall through */
    }
  }
  return decideRoute(href, next, rules);
}

export function isExploreGrid(pathname: string): boolean {
  return pathname === '/explore/' || pathname === '/explore';
}

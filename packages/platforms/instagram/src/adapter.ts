import { commonAncestor, type BlockCandidate, type Features, type HideReason, type PlatformAdapter, type RouteDecision } from '@scrolldetox/core';
import { FEATURES } from './features';
import { BUNDLED_RULES, validateInstagramRules, type InstagramRules } from './rules';

/** How many leading text leaves of a post count as its "header" (author, label, follow button). */
const HEADER_LEAVES = 14;

/**
 * Text leaves of the post header: everything before the main media. The avatar image comes
 * before any text, so the first img/video *after* some text marks the end of the header.
 * This keeps captions (which come after the media) out of label matching.
 */
export function headerTexts(root: Element, limit = HEADER_LEAVES): string[] {
  const out: string[] = [];
  const all = root.querySelectorAll('*');
  for (let i = 0; i < all.length && out.length < limit; i++) {
    const el = all[i]!;
    if (out.length && (el.tagName === 'IMG' || el.tagName === 'VIDEO')) break;
    if (el.childElementCount !== 0) continue;
    const t = (el.textContent || '').trim();
    if (t) out.push(t);
  }
  return out;
}

function decideRoute(url: URL, f: Features, rules: InstagramRules): RouteDecision {
  const path = url.pathname;
  const variant = rules.routes.followingVariant;
  const home = f.followingFeed ? `/?variant=${variant}` : '/';

  // Home feed -> chronological feed of accounts you follow. Other variants the user picked
  // explicitly (e.g. favorites) are kept.
  if (f.followingFeed && path === '/' && !url.searchParams.has('variant')) return { action: 'redirect', to: home };

  if (f.hideReels) {
    // The Reels tab and the endless Reels viewer (/reels/<id>/ lets you swipe forever).
    if (path === '/reels' || path.startsWith('/reels/')) {
      const id = path.split('/')[2];
      if (id && f.allowSingleReels) return { action: 'redirect', to: `/reel/${id}/` };
      return { action: 'redirect', to: home };
    }
    // Single reel permalink (what DMs link to).
    if (path.startsWith('/reel/') && !f.allowSingleReels) return { action: 'redirect', to: home };
  }

  // Suggested people list. /explore/ itself hosts search, so the grid is handled as a block.
  if (f.hideExplore && path.startsWith('/explore/people')) return { action: 'redirect', to: home };

  return { action: 'allow' };
}

/** Leaving the Following feed we sent the user to when they switch it (or ScrollDetox) off. */
function decideRouteOnChange(url: URL, prev: Features | null, next: Features | null, rules: InstagramRules): RouteDecision | null {
  const was = !!prev?.followingFeed;
  const now = !!next?.followingFeed;
  if (was && !now && url.pathname === '/' && url.searchParams.get('variant') === rules.routes.followingVariant) {
    return { action: 'redirect', to: '/' };
  }
  return null;
}

function blocks(doc: Document, loc: { pathname: string }, f: Features, rules: InstagramRules): BlockCandidate[] {
  const out: BlockCandidate[] = [];
  const on = (signal: string) => rules.signals[signal] !== false;

  // The Reels nav link. CSS (below) covers the known selector before scripts run;
  // this covers a selector updated through rules.json.
  if (f.hideReels) doc.querySelectorAll(rules.selectors.reelsNavLink).forEach((el) => out.push({ el, reason: 'nav' }));

  if (f.hideStories && on('stories')) {
    const bubbles = Array.from(doc.querySelectorAll('[aria-label]')).filter((el) => {
      const l = el.getAttribute('aria-label') || '';
      return rules.labels.storyPrefixes.some((p) => l.startsWith(p));
    });
    const list = bubbles.length > 1 ? commonAncestor(bubbles) : bubbles[0] ?? null;
    // widen: include the bar's ◀ ▶ buttons, which sit beside the list.
    if (list) out.push({ el: list, reason: 'stories', widen: true });
  }

  if (f.hideSuggested && on('sidebar')) {
    const seeAll = doc.querySelector(rules.selectors.suggestedSeeAll);
    if (seeAll) {
      let block: Element = seeAll;
      while (
        block.parentElement &&
        block.parentElement !== doc.body &&
        !block.parentElement.querySelector(rules.selectors.sidebarBoundary)
      ) {
        block = block.parentElement;
      }
      if (block !== seeAll) out.push({ el: block, reason: 'suggested' });
    }
  }

  if (f.hideExplore && on('explore') && (loc.pathname === '/explore/' || loc.pathname === '/explore')) {
    const main = doc.querySelector('main') || doc.body;
    const tiles = Array.from(main.querySelectorAll(rules.selectors.exploreTile));
    const search = doc.querySelector(rules.selectors.searchInput);
    const grid = commonAncestor(tiles);
    if (grid && grid !== main && !(search && grid.contains(search))) out.push({ el: grid, reason: 'discover' });
    else tiles.forEach((el) => out.push({ el, reason: 'discover' }));
    // The "load more" spinner under the (now hidden) grid.
    main.querySelectorAll('[role="progressbar"]').forEach((el) => out.push({ el, reason: 'discover' }));
  }
  return out;
}

export const instagram: PlatformAdapter<InstagramRules> = {
  id: 'instagram',
  name: 'Instagram',
  hosts: ['www.instagram.com'],
  matches: ['*://www.instagram.com/*'],
  features: FEATURES,
  bundledRules: BUNDLED_RULES,
  validateRules: validateInstagramRules,

  css: `html[data-sd-flags~="hide-reels"] a[href="/reels/"] { display: none !important; }`,
  flags: (f) => (f.hideReels ? ['hide-reels'] : []),
  protectedSelector: (rules) =>
    `main, nav, article, a[href="/direct/inbox/"], a[href="/"], ${rules.selectors.searchInput}`,

  decideRoute,
  decideRouteOnChange,

  // Only the home feed is filtered. A post opened directly (search, profile, DM) was chosen
  // by the user and stays visible even if it has a "Follow" button.
  scope: (loc, rules) => {
    if (loc.pathname !== '/') return null;
    return new URLSearchParams(loc.search).get('variant') === rules.routes.followingVariant ? 'following' : 'feed';
  },
  items: (doc, rules) => Array.from(doc.querySelectorAll(rules.selectors.post)),
  isRendered: (post) => !!post.querySelector('img, video') && post.querySelectorAll('button, [role="button"]').length >= 3,

  signals(post, rules) {
    const header = headerTexts(post);
    const hasMedia = !!post.querySelector('img, video');
    return {
      labelledAd: header.some((t) => rules.labels.ad.includes(t)),
      // Language-independent: ads have no timestamp and no permalink to a post.
      structuralAd:
        hasMedia && !post.querySelector(rules.selectors.postTime) && !post.querySelector(rules.selectors.postPermalink),
      labelledSuggested: header.some((t) => rules.labels.suggested.includes(t)),
      followButton: Array.from(post.querySelectorAll('button, [role="button"]')).some((b) =>
        rules.labels.follow.includes((b.textContent || '').trim()),
      ),
      video: !!post.querySelector('video, a[href^="/reel/"], a[href^="/reels/"]'),
    };
  },

  decide(s, f): HideReason | null {
    if (f.hideAds && (s.labelledAd || s.structuralAd)) return 'ad';
    if (f.hideSuggested && (s.labelledSuggested || s.followButton)) return 'suggested';
    if (f.hideFeedVideos && s.video) return 'short-video';
    return null;
  },

  blocks,
};

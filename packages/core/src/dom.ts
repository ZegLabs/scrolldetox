import type { Rules } from './rules';
import type { DetoxSettings } from './settings';
import { isExploreGrid } from './routes';

/** Attribute used to hide nodes. We never remove nodes React owns; we only hide them via CSS. */
export const HIDE_ATTR = 'data-sd-hide';
/** Attributes on <html> used for CSS switches and for the canary to read engine state. */
export const FLAG_ATTRS = ['data-sd-reels', 'data-sd-active', 'data-sd-rules', 'data-sd-tripped'] as const;

/**
 * Feed posts are collapsed to zero height instead of `display: none`.
 * Instagram's home feed is virtualized and loads more posts when the last rendered post
 * intersects the viewport. A `display: none` post never intersects, so hiding many posts in a
 * row stalls loading and makes the feed jump back up or show long blank gaps. A zero-height
 * box still intersects, so the feed keeps working. Non-feed blocks can safely use display: none.
 *
 * Deliberately in code, not in rules.json: remote rule updates must not be able to change it.
 */
export const BASE_CSS = `
[${HIDE_ATTR}]:not(article) { display: none !important; }
article[${HIDE_ATTR}] {
  display: block !important;
  height: 0 !important;
  min-height: 0 !important;
  margin: 0 !important;
  padding: 0 !important;
  border: 0 !important;
  overflow: hidden !important;
}
html[data-sd-reels] a[href="/reels/"] { display: none !important; }
`;

export type HideReason = 'ad' | 'suggested' | 'video' | 'stories' | 'sidebar' | 'explore' | 'reels';
export type GuardedSignal = 'structuralAd' | 'followButton';

export interface PostSignals {
  labelledAd: boolean;
  structuralAd: boolean;
  labelledSuggested: boolean;
  followButton: boolean;
  video: boolean;
}

export interface PostClassification {
  ad: boolean;
  suggested: boolean;
  video: boolean;
}

export interface PageLocation {
  pathname: string;
  search: string;
}

/**
 * Over-hiding protection, kept per page session.
 *
 * Two signals could start matching *every* post if Instagram changes its markup:
 * - structuralAd ("no timestamp and no permalink") if timestamps disappear from posts
 * - followButton on the Following feed, where legitimate non-follower posts are ~0
 * When either crosses its ratio, it is switched off for the session (the content comes back
 * rather than the feed going empty) and <html data-sd-tripped> tells the canary.
 * Suggested posts in the algorithmic feed are NOT guarded: deep in that feed they can
 * legitimately be close to 100%.
 */
export interface GuardState {
  counted: WeakSet<Element>;
  posts: number;
  structuralAd: number;
  followingPosts: number;
  followOnFollowing: number;
  tripped: Set<GuardedSignal>;
}

export function createGuardState(): GuardState {
  return { counted: new WeakSet(), posts: 0, structuralAd: 0, followingPosts: 0, followOnFollowing: 0, tripped: new Set() };
}

/** How many leading text leaves of a post count as its "header" (author, label, follow button). */
const HEADER_LEAVES = 14;

/**
 * Text leaves of the post header: everything before the main media. The avatar image comes
 * before any text, so the first img/video *after* some text marks the end of the header.
 * This keeps captions (which come after the media) out of label matching.
 */
function headerTexts(root: Element, limit: number): string[] {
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

/** Raw detection signals for one post, before kill switches and guards are applied. */
export function postSignals(post: Element, rules: Rules): PostSignals {
  const header = headerTexts(post, HEADER_LEAVES);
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
}

export function classifyPost(post: Element, rules: Rules, tripped: ReadonlySet<GuardedSignal> = new Set()): PostClassification {
  const sig = postSignals(post, rules);
  const on = rules.signals;
  return {
    ad: (on.labelledAd && sig.labelledAd) || (on.structuralAd && !tripped.has('structuralAd') && sig.structuralAd),
    suggested:
      (on.labelledSuggested && sig.labelledSuggested) || (on.followButton && !tripped.has('followButton') && sig.followButton),
    video: sig.video,
  };
}

export function postHideReason(c: PostClassification, s: DetoxSettings): HideReason | null {
  if (s.hideAds && c.ad) return 'ad';
  if (s.hideSuggested && c.suggested) return 'suggested';
  if (s.hideFeedVideos && c.video) return 'video';
  return null;
}

const PAGE_LEVEL = new Set(['stories', 'sidebar', 'explore', 'reels']);

/**
 * Hard limit for page-level blocks (stories tray, sidebar, Explore grid), in code so no rules
 * update can bypass it: never hide a container that holds the feed, navigation, search or DMs.
 * Protects against a bad selector or a layout change making a "climb to the block" walk too far.
 */
function safeToHideBlock(el: Element, doc: Document, rules: Rules): boolean {
  if (el === doc.body || el === doc.documentElement) return false;
  if (el.matches('main, nav') || el.querySelector('main, nav, article, a[href="/direct/inbox/"], a[href="/"]')) return false;
  try {
    if (el.querySelector(rules.selectors.searchInput)) return false;
  } catch {
    return false;
  }
  return true;
}

/**
 * Grow a block to include the controls that belong to it, e.g. the stories list's ◀ ▶ buttons,
 * which sit beside the list inside wrapper divs. Climbs while every other child of the parent is a
 * button, and stops at the first parent holding anything else (such as the feed). Structural, so
 * it works even when the virtualized feed has no posts mounted.
 */
function widenToControls(el: Element, doc: Document): Element {
  let block = el;
  for (let p = block.parentElement; p && p !== doc.body && p !== doc.documentElement; p = block.parentElement) {
    const others = Array.from(p.children).filter((c) => c !== block);
    if (!others.every((c) => c.matches('button, [role="button"]'))) break;
    block = p;
  }
  return block;
}

/** Lowest common ancestor of a set of nodes. */
export function commonAncestor(nodes: Element[]): Element | null {
  if (!nodes.length) return null;
  let a: Element | null = nodes[0] ?? null;
  while (a && !nodes.every((n) => a!.contains(n))) a = a.parentElement;
  return a;
}

function mark(el: Element | null, reason: HideReason) {
  if (el && el.getAttribute(HIDE_ATTR) !== reason) el.setAttribute(HIDE_ATTR, reason);
}

export function clearMarks(doc: Document) {
  doc.querySelectorAll(`[${HIDE_ATTR}]`).forEach((el) => el.removeAttribute(HIDE_ATTR));
  for (const a of FLAG_ATTRS) doc.documentElement.removeAttribute(a);
}

function setAttr(doc: Document, name: (typeof FLAG_ATTRS)[number], value: string | null) {
  const html = doc.documentElement;
  if (value === null) {
    if (html.hasAttribute(name)) html.removeAttribute(name);
  } else if (html.getAttribute(name) !== value) html.setAttribute(name, value);
}

/** A post counts towards the guards once it has rendered (media plus its action buttons). */
function isRendered(post: Element): boolean {
  return !!post.querySelector('img, video') && post.querySelectorAll('button, [role="button"]').length >= 3;
}

function updateGuards(posts: Element[], rules: Rules, guard: GuardState, onFollowingFeed: boolean): boolean {
  let changed = false;
  for (const post of posts) {
    if (guard.counted.has(post) || !isRendered(post)) continue;
    guard.counted.add(post);
    const sig = postSignals(post, rules);
    guard.posts++;
    if (sig.structuralAd) guard.structuralAd++;
    if (onFollowingFeed) {
      guard.followingPosts++;
      if (sig.followButton) guard.followOnFollowing++;
    }
  }
  const g = rules.guards;
  if (!guard.tripped.has('structuralAd') && guard.posts >= g.minPosts && guard.structuralAd / guard.posts > g.structuralAdMaxRatio) {
    guard.tripped.add('structuralAd');
    changed = true;
  }
  if (
    !guard.tripped.has('followButton') &&
    guard.followingPosts >= g.minPosts &&
    guard.followOnFollowing / guard.followingPosts > g.followButtonMaxRatioOnFollowingFeed
  ) {
    guard.tripped.add('followButton');
    changed = true;
  }
  return changed;
}

/** One idempotent pass over the page. Safe to call on every mutation batch. */
export function applyDom(
  doc: Document,
  s: DetoxSettings,
  rules: Rules,
  location: string | PageLocation,
  guard: GuardState = createGuardState(),
) {
  if (!s.enabled) {
    clearMarks(doc);
    return;
  }
  const loc = typeof location === 'string' ? { pathname: location, search: '' } : location;
  const pathname = loc.pathname;

  setAttr(doc, 'data-sd-active', '');
  setAttr(doc, 'data-sd-reels', s.hideReels ? '' : null);
  setAttr(doc, 'data-sd-rules', String(rules.version));

  // Feed posts. Only on the home feed: a post opened directly (e.g. from search or a DM)
  // was chosen by the user and must stay visible even if it has a "Follow" button.
  const onFeed = pathname === '/';
  const posts = Array.from(doc.querySelectorAll(rules.selectors.post));
  if (onFeed) {
    const onFollowingFeed = new URLSearchParams(loc.search).get('variant') === rules.routes.followingVariant;
    updateGuards(posts, rules, guard, onFollowingFeed);
  }
  setAttr(doc, 'data-sd-tripped', guard.tripped.size ? Array.from(guard.tripped).sort().join(' ') : null);

  for (const post of posts) {
    const reason = onFeed ? postHideReason(classifyPost(post, rules, guard.tripped), s) : null;
    if (reason) {
      mark(post, reason);
      // Collapsed posts can still autoplay; keep them silent and paused.
      post.querySelectorAll('video').forEach((v) => {
        v.muted = true;
        if (!v.paused) v.pause();
      });
    } else if (post.hasAttribute(HIDE_ATTR)) post.removeAttribute(HIDE_ATTR);
  }

  // Page-level blocks are recomputed each pass.
  const marked = new Set<Element>();

  // The Reels nav link. A CSS rule (BASE_CSS) covers the known selector before scripts run;
  // this covers a selector updated through rules.json.
  if (s.hideReels) {
    doc.querySelectorAll(rules.selectors.reelsNavLink).forEach((a) => {
      mark(a, 'reels');
      marked.add(a);
    });
  }

  if (s.hideStories && rules.signals.stories) {
    const bubbles = Array.from(doc.querySelectorAll('[aria-label]')).filter((el) => {
      const l = el.getAttribute('aria-label') || '';
      return rules.labels.storyPrefixes.some((p) => l.startsWith(p));
    });
    const list = bubbles.length > 1 ? commonAncestor(bubbles) : bubbles[0] ?? null;
    const tray = list ? widenToControls(list, doc) : null;
    if (tray && safeToHideBlock(tray, doc, rules)) {
      mark(tray, 'stories');
      marked.add(tray);
    }
  }

  if (s.hideSuggested && rules.signals.sidebar) {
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
      if (block !== seeAll && safeToHideBlock(block, doc, rules)) {
        mark(block, 'sidebar');
        marked.add(block);
      }
    }
  }

  if (s.hideExplore && rules.signals.explore && isExploreGrid(pathname)) {
    const main = doc.querySelector('main') || doc.body;
    const tiles = Array.from(main.querySelectorAll(rules.selectors.exploreTile));
    const search = doc.querySelector(rules.selectors.searchInput);
    const grid = commonAncestor(tiles);
    if (grid && grid !== main && !(search && grid.contains(search)) && safeToHideBlock(grid, doc, rules)) {
      mark(grid, 'explore');
      marked.add(grid);
    } else {
      tiles.forEach((t) => {
        mark(t, 'explore');
        marked.add(t);
      });
    }
    // The "load more" spinner under the (now hidden) grid.
    main.querySelectorAll('[role="progressbar"]').forEach((p) => {
      mark(p, 'explore');
      marked.add(p);
    });
  }

  // Un-hide page-level blocks that no longer qualify (e.g. setting switched off, navigated away).
  doc.querySelectorAll(`[${HIDE_ATTR}]`).forEach((el) => {
    const r = el.getAttribute(HIDE_ATTR);
    if (r && PAGE_LEVEL.has(r) && !marked.has(el)) el.removeAttribute(HIDE_ATTR);
  });
}

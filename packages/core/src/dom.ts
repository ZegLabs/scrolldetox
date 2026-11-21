import type { SelectorConfig } from './config';
import type { DetoxSettings } from './settings';
import { isExploreGrid } from './routes';

/** Attribute used to hide nodes. We never remove nodes React owns; we only hide them via CSS. */
export const HIDE_ATTR = 'data-sd-hide';
/** Attributes on <html> that switch on pure-CSS rules. */
export const FLAG_ATTRS = ['data-sd-reels', 'data-sd-active'] as const;

/**
 * Feed posts are collapsed to zero height instead of `display: none`.
 * Instagram's home feed is virtualized and loads more posts when the last rendered post
 * intersects the viewport. A `display: none` post never intersects, so hiding many posts in a
 * row stalls loading and makes the feed jump back up or show long blank gaps. A zero-height
 * box still intersects, so the feed keeps working. Non-feed blocks can safely use display: none.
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

export type HideReason = 'ad' | 'suggested' | 'video' | 'stories' | 'sidebar' | 'explore';

export interface PostClassification {
  ad: boolean;
  suggested: boolean;
  video: boolean;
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

export function classifyPost(post: Element, cfg: SelectorConfig): PostClassification {
  const header = headerTexts(post, HEADER_LEAVES);
  const hasMedia = !!post.querySelector('img, video');

  const labelledAd = header.some((t) => cfg.adLabels.includes(t));
  // Language-independent signal: ads have no timestamp and no permalink to a post.
  const structuralAd =
    hasMedia && !post.querySelector(cfg.selectors.postTime) && !post.querySelector(cfg.selectors.postPermalink);

  const labelledSuggested = header.some((t) => cfg.suggestedLabels.includes(t));
  const followButton = Array.from(post.querySelectorAll('button, [role="button"]')).some((b) =>
    cfg.followLabels.includes((b.textContent || '').trim()),
  );

  const video = !!post.querySelector('video, a[href^="/reel/"], a[href^="/reels/"]');

  return { ad: labelledAd || structuralAd, suggested: labelledSuggested || followButton, video };
}

export function postHideReason(c: PostClassification, s: DetoxSettings): HideReason | null {
  if (s.hideAds && c.ad) return 'ad';
  if (s.hideSuggested && c.suggested) return 'suggested';
  if (s.hideFeedVideos && c.video) return 'video';
  return null;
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

function setFlag(doc: Document, name: (typeof FLAG_ATTRS)[number], on: boolean) {
  const html = doc.documentElement;
  if (on) {
    if (!html.hasAttribute(name)) html.setAttribute(name, '');
  } else if (html.hasAttribute(name)) html.removeAttribute(name);
}

/** One idempotent pass over the page. Safe to call on every mutation batch. */
export function applyDom(doc: Document, s: DetoxSettings, cfg: SelectorConfig, pathname: string) {
  if (!s.enabled) {
    clearMarks(doc);
    return;
  }
  setFlag(doc, 'data-sd-active', true);
  setFlag(doc, 'data-sd-reels', s.hideReels);

  // Feed posts. Only on the home feed: a post opened directly (e.g. from search or a DM)
  // was chosen by the user and must stay visible even if it has a "Follow" button.
  const onFeed = pathname === '/';
  doc.querySelectorAll(cfg.selectors.post).forEach((post) => {
    const reason = onFeed ? postHideReason(classifyPost(post, cfg), s) : null;
    if (reason) {
      mark(post, reason);
      // Collapsed posts can still autoplay; keep them silent and paused.
      post.querySelectorAll('video').forEach((v) => {
        v.muted = true;
        if (!v.paused) v.pause();
      });
    }
    else if (post.hasAttribute(HIDE_ATTR)) post.removeAttribute(HIDE_ATTR);
  });

  // Page-level blocks are recomputed each pass.
  const marked = new Set<Element>();

  if (s.hideStories) {
    const bubbles = Array.from(doc.querySelectorAll('[aria-label]')).filter((el) => {
      const l = el.getAttribute('aria-label') || '';
      return cfg.storyLabelPrefixes.some((p) => l.startsWith(p));
    });
    const tray = bubbles.length > 1 ? commonAncestor(bubbles) : bubbles[0] ?? null;
    if (tray && !tray.querySelector(cfg.selectors.post) && tray !== doc.body) {
      mark(tray, 'stories');
      marked.add(tray);
    }
  }

  if (s.hideSuggested) {
    const seeAll = doc.querySelector(cfg.selectors.suggestedSeeAll);
    if (seeAll) {
      let block: Element = seeAll;
      while (block.parentElement && block.parentElement !== doc.body && !block.parentElement.querySelector(cfg.selectors.sidebarBoundary)) {
        block = block.parentElement;
      }
      if (block !== seeAll) {
        mark(block, 'sidebar');
        marked.add(block);
      }
    }
  }

  if (s.hideExplore && isExploreGrid(pathname)) {
    const main = doc.querySelector('main') || doc.body;
    const tiles = Array.from(main.querySelectorAll(cfg.selectors.exploreTile));
    const search = doc.querySelector(cfg.selectors.searchInput);
    const grid = commonAncestor(tiles);
    if (grid && grid !== main && !(search && grid.contains(search))) {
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
    if ((r === 'stories' || r === 'sidebar' || r === 'explore') && !marked.has(el)) el.removeAttribute(HIDE_ATTR);
  });
}

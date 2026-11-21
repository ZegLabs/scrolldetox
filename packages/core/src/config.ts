/**
 * Selector / text config. Instagram's class names are obfuscated and change often,
 * so we only rely on stable hooks: hrefs, aria-labels, semantic tags and visible labels.
 *
 * This object is plain JSON on purpose: later it can be served from our API
 * ("remote selector config") so breakages are fixed without a store review.
 */
export interface SelectorConfig {
  version: number;
  /** Exact leaf texts that mark a sponsored post (per locale). */
  adLabels: string[];
  /** Exact leaf texts that mark a recommended post from a non-followed account. */
  suggestedLabels: string[];
  /** Exact texts of the "Follow" button shown on posts from accounts you don't follow. */
  followLabels: string[];
  /** aria-label prefixes on story bubbles. */
  storyLabelPrefixes: string[];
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
}

export const DEFAULT_CONFIG: SelectorConfig = {
  version: 1,
  // English is verified against the live site. Other locales are best effort; extend via remote config.
  adLabels: ['Ad', 'Sponsored', 'Gesponsert', 'Sponsorisé', 'Patrocinado', 'Publicidad', 'Sponsorizzato', 'Anúncio', 'Annonce', 'Anzeige', 'Reklam', 'Iklan', 'Bersponsor'],
  suggestedLabels: ['Suggested for you', 'Suggested posts', 'Recommended for you'],
  followLabels: ['Follow'],
  storyLabelPrefixes: ['Story by'],
  selectors: {
    post: 'article',
    postTime: 'time[datetime]',
    postPermalink: 'a[href^="/p/"], a[href^="/reel/"], a[href^="/reels/"]',
    reelsNavLink: 'a[href="/reels/"]',
    suggestedSeeAll: 'a[href="/explore/people/"]',
    sidebarBoundary: 'a[href="/legal/privacy/"], article, nav, [role="navigation"]',
    searchInput: 'input[placeholder="Search"], input[aria-label="Search input"]',
    exploreTile: 'a[href^="/p/"], a[href^="/reel/"], a[href^="/reels/"]',
  },
};

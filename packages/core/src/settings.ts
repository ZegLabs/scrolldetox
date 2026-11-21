/** Single source of truth for the product name, so a rename is a one-line change. */
export const PRODUCT_NAME = 'ScrollDetox';

export interface DetoxSettings {
  /** Master switch. */
  enabled: boolean;
  /** Send the home feed to the chronological "Following" feed (accounts you follow only). */
  followingFeed: boolean;
  /** Hide the Reels tab and block the endless Reels viewer. */
  hideReels: boolean;
  /** Still allow a single reel to open (e.g. one a friend sent in DMs). */
  allowSingleReels: boolean;
  /** Hide the Explore grid (search keeps working). */
  hideExplore: boolean;
  /** Hide sponsored posts. */
  hideAds: boolean;
  /** Hide "Suggested for you" posts and sidebar suggestions (non-followers). */
  hideSuggested: boolean;
  /** Hide the stories tray. */
  hideStories: boolean;
  /** Hide video / reel posts inside the feed. */
  hideFeedVideos: boolean;
}

export const DEFAULT_SETTINGS: DetoxSettings = {
  enabled: true,
  followingFeed: true,
  hideReels: true,
  allowSingleReels: true,
  hideExplore: true,
  hideAds: true,
  hideSuggested: true,
  hideStories: false,
  hideFeedVideos: false,
};

/** Merge partial / stale stored settings with defaults (forward compatible with new keys). */
export function normalizeSettings(stored: unknown): DetoxSettings {
  const out: DetoxSettings = { ...DEFAULT_SETTINGS };
  if (stored && typeof stored === 'object') {
    for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof DetoxSettings)[]) {
      const v = (stored as Record<string, unknown>)[key];
      if (typeof v === 'boolean') out[key] = v;
    }
  }
  return out;
}

/**
 * The contract between the platform-independent engine and a platform (Instagram, TikTok, ...).
 *
 * The engine owns everything that must behave the same everywhere and must never change through a
 * remote rules update: how things are hidden (zero-height collapse for feed items), over-hiding
 * guards, never hiding containers that hold the feed/navigation/messages, routing mechanics,
 * settings storage, and the rules gate. An adapter only answers platform questions.
 */

/** Shared hide categories, so stats and future features (limits, insights) work across platforms. */
export type HideReason =
  | 'ad' // sponsored content
  | 'suggested' // content from accounts the user doesn't follow (posts or suggestion blocks)
  | 'short-video' // Reels / Shorts / short videos inside a feed
  | 'stories' // stories / fleets bars
  | 'discover' // Explore / For You / discovery grids
  | 'nav'; // navigation entry points to endless feeds (e.g. a Reels tab link)

export interface PageLocation {
  pathname: string;
  search: string;
}

export type RouteDecision = { action: 'allow' } | { action: 'redirect'; to: string };

/** A user-facing toggle. The popup is generated from these. */
export interface FeatureDef {
  key: string;
  label: string;
  hint: string;
  default: boolean;
  group: string;
  /** Only meaningful when this other feature is on. */
  dependsOn?: string;
  /** Not meaningful when this other feature is on; shows `offHint` instead. */
  unavailableWhen?: string;
  offHint?: string;
}

export type Features = Record<string, boolean>;

/** What the engine itself reads from every platform's rules file. */
export interface BaseRules {
  platform: string;
  /** Increases with every published change. Remote rules must be newer than the bundled copy. */
  version: number;
  /** Lowest ENGINE_VERSION that understands this file. */
  minEngine: number;
  /** Kill switches for detection signals; a missing key means "on". */
  signals: Record<string, boolean>;
  guards: {
    /** Rendered items to see in a scope before judging. */
    minItems: number;
    /** Switch a signal off for the session if it matches more than maxRatio of items. */
    limits: { signal: string; scope?: string; maxRatio: number }[];
  };
}

/** A page-level area to hide (stories bar, suggestion sidebar, discovery grid, nav link). */
export interface BlockCandidate {
  el: Element;
  reason: HideReason;
  /** Grow the block to include sibling buttons (e.g. carousel arrows). */
  widen?: boolean;
}

export interface PlatformAdapter<R extends BaseRules = BaseRules> {
  /** Stable id, used in settings, rules file names and storage keys. */
  id: string;
  /** Display name. */
  name: string;
  /** Hostnames this adapter runs on. */
  hosts: string[];
  /** Extension match patterns for the content script. */
  matches: string[];
  features: FeatureDef[];
  bundledRules: R;

  /** Platform-specific part of the rules gate. Return a reason to reject, or null. */
  validateRules(rules: Record<string, unknown>, doc?: Document): string | null;

  /** Static CSS that must apply before scripts run (e.g. hide a nav link instantly). Code, not rules. */
  css?: string;
  /** Values for <html data-sd-flags>, used by `css`. */
  flags?(features: Features): string[];
  /** Containers that must never be hidden as a block (feed, navigation, messages, search). */
  protectedSelector(rules: R): string;

  decideRoute(url: URL, features: Features, rules: R): RouteDecision;
  /** Undo a redirect when a feature is switched off (e.g. leave the Following feed). */
  decideRouteOnChange?(url: URL, prev: Features | null, next: Features | null, rules: R): RouteDecision | null;

  /** The feed scope of this page ('feed', 'following', ...), or null if feed items must be left alone. */
  scope(loc: PageLocation, rules: R): string | null;
  /** Feed items (posts/videos) currently in the page. */
  items(doc: Document, rules: R): Element[];
  /** Item has finished rendering (counts towards guards). */
  isRendered(item: Element): boolean;
  /** Raw detection signals for one item. */
  signals(item: Element, rules: R): Record<string, boolean>;
  /** Decide from the ACTIVE signals (kill switches and tripped guards already removed). */
  decide(active: Record<string, boolean>, features: Features): HideReason | null;

  /** Page-level areas to hide on this page. */
  blocks(doc: Document, loc: PageLocation, features: Features, rules: R): BlockCandidate[];
}

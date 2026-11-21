import type { ActiveSettings } from './settings';
import type { BaseRules, Features, HideReason, PageLocation, PlatformAdapter } from './types';

/** Attribute used to hide nodes. We never remove nodes the site's framework owns; CSS hides them. */
export const HIDE_ATTR = 'data-sd-hide';
/** Marks feed items (collapsed) as opposed to page-level blocks (display: none). */
export const KIND_ATTR = 'data-sd-kind';
/** Attributes on <html> for CSS switches and for the canary to read engine state. */
export const HTML_ATTRS = ['data-sd-active', 'data-sd-platform', 'data-sd-rules', 'data-sd-tripped', 'data-sd-flags'] as const;

/**
 * Feed items are collapsed to zero height instead of `display: none`.
 * Virtualized feeds (Instagram's, and most infinite feeds) load more content when the last rendered
 * item intersects the viewport. A `display: none` item never intersects, so hiding many items in a
 * row stalls loading and makes the feed jump back up or show long blank gaps. A zero-height box
 * still intersects, so the feed keeps working. Page-level blocks can safely use display: none.
 *
 * Deliberately in the engine, not in any rules file: remote updates must not be able to change it.
 */
export const ENGINE_CSS = `
[${HIDE_ATTR}]:not([${KIND_ATTR}="item"]) { display: none !important; }
[${HIDE_ATTR}][${KIND_ATTR}="item"] {
  display: block !important;
  height: 0 !important;
  min-height: 0 !important;
  margin: 0 !important;
  padding: 0 !important;
  border: 0 !important;
  overflow: hidden !important;
}
`;

/**
 * Over-hiding protection, kept per page.
 *
 * Some signals could start matching *every* item if a platform changes its markup (e.g. "no
 * timestamp means ad" once timestamps disappear). The rules declare limits per signal; when a
 * signal crosses its limit in a scope it is switched off for the session, so content comes back
 * instead of the feed going empty, and <html data-sd-tripped> tells the canary.
 */
export interface GuardState {
  counted: WeakSet<Element>;
  /** scope -> number of rendered items seen */
  items: Map<string, number>;
  /** scope -> signal -> matches */
  hits: Map<string, Map<string, number>>;
  tripped: Set<string>;
}

export function createGuardState(): GuardState {
  return { counted: new WeakSet(), items: new Map(), hits: new Map(), tripped: new Set() };
}

function updateGuards(adapter: PlatformAdapter, rules: BaseRules, items: Element[], scope: string, guard: GuardState) {
  for (const item of items) {
    if (guard.counted.has(item) || !adapter.isRendered(item)) continue;
    guard.counted.add(item);
    guard.items.set(scope, (guard.items.get(scope) ?? 0) + 1);
    const hits = guard.hits.get(scope) ?? new Map<string, number>();
    guard.hits.set(scope, hits);
    for (const [sig, on] of Object.entries(adapter.signals(item, rules))) if (on) hits.set(sig, (hits.get(sig) ?? 0) + 1);
  }
  for (const limit of rules.guards.limits) {
    if (guard.tripped.has(limit.signal)) continue;
    const scopes = limit.scope ? [limit.scope] : Array.from(guard.items.keys());
    let n = 0;
    let hit = 0;
    for (const s of scopes) {
      n += guard.items.get(s) ?? 0;
      hit += guard.hits.get(s)?.get(limit.signal) ?? 0;
    }
    if (n >= rules.guards.minItems && hit / n > limit.maxRatio) guard.tripped.add(limit.signal);
  }
}

/** Signals after kill switches (rules.signals) and tripped guards are applied. */
export function activeSignals(raw: Record<string, boolean>, rules: BaseRules, tripped: ReadonlySet<string>) {
  const out: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(raw)) out[k] = v && rules.signals[k] !== false && !tripped.has(k);
  return out;
}

/**
 * Hard limit for page-level blocks, in the engine so no rules update can bypass it: never hide
 * the page itself or a container holding something the adapter protects (feed, nav, messages...).
 */
function safeToHideBlock(el: Element, doc: Document, protectedSelector: string): boolean {
  if (el === doc.body || el === doc.documentElement) return false;
  try {
    if (el.matches(protectedSelector) || el.querySelector(protectedSelector)) return false;
  } catch {
    return false;
  }
  return true;
}

/**
 * Grow a block to include the controls that belong to it, e.g. a carousel's ◀ ▶ buttons that sit
 * beside the list inside wrapper elements. Climbs while every other child of the parent is a
 * button; stops at the first parent holding anything else (such as the feed). Structural, so it
 * works even when a virtualized feed has no items mounted.
 */
export function widenToControls(el: Element, doc: Document): Element {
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

function mark(el: Element, reason: HideReason, kind: 'item' | 'block') {
  if (el.getAttribute(HIDE_ATTR) !== reason) el.setAttribute(HIDE_ATTR, reason);
  if (el.getAttribute(KIND_ATTR) !== kind) el.setAttribute(KIND_ATTR, kind);
}

function unmark(el: Element) {
  el.removeAttribute(HIDE_ATTR);
  el.removeAttribute(KIND_ATTR);
}

export function clearMarks(doc: Document) {
  doc.querySelectorAll(`[${HIDE_ATTR}]`).forEach(unmark);
  for (const a of HTML_ATTRS) doc.documentElement.removeAttribute(a);
}

function setHtmlAttr(doc: Document, name: (typeof HTML_ATTRS)[number], value: string | null) {
  const html = doc.documentElement;
  if (value === null) {
    if (html.hasAttribute(name)) html.removeAttribute(name);
  } else if (html.getAttribute(name) !== value) html.setAttribute(name, value);
}

/** One idempotent pass over the page. Safe to call on every mutation batch. */
export function applyDom<R extends BaseRules>(
  doc: Document,
  adapter: PlatformAdapter<R>,
  settings: ActiveSettings,
  rules: R,
  location: string | PageLocation,
  guard: GuardState = createGuardState(),
) {
  if (!settings.enabled) {
    clearMarks(doc);
    return;
  }
  const loc = typeof location === 'string' ? { pathname: location, search: '' } : location;
  const f: Features = settings.features;

  setHtmlAttr(doc, 'data-sd-active', '');
  setHtmlAttr(doc, 'data-sd-platform', adapter.id);
  setHtmlAttr(doc, 'data-sd-rules', String(rules.version));
  const flags = adapter.flags?.(f) ?? [];
  setHtmlAttr(doc, 'data-sd-flags', flags.length ? flags.join(' ') : null);

  // Feed items: only where the adapter says this page is a feed. Content opened directly
  // (a single post, a profile, messages) was chosen by the user and is never touched.
  const scope = adapter.scope(loc, rules);
  const items = adapter.items(doc, rules);
  if (scope) updateGuards(adapter, rules, items, scope, guard);
  setHtmlAttr(doc, 'data-sd-tripped', guard.tripped.size ? Array.from(guard.tripped).sort().join(' ') : null);

  for (const item of items) {
    const reason = scope ? adapter.decide(activeSignals(adapter.signals(item, rules), rules, guard.tripped), f) : null;
    if (reason) {
      mark(item, reason, 'item');
      // Collapsed items can still autoplay; keep them silent and paused.
      item.querySelectorAll('video').forEach((v) => {
        v.muted = true;
        if (!v.paused) v.pause();
      });
    } else if (item.hasAttribute(HIDE_ATTR)) unmark(item);
  }

  // Page-level blocks are recomputed each pass.
  const marked = new Set<Element>();
  const protectedSel = adapter.protectedSelector(rules);
  for (const b of adapter.blocks(doc, loc, f, rules)) {
    const el = b.widen ? widenToControls(b.el, doc) : b.el;
    if (!safeToHideBlock(el, doc, protectedSel)) continue;
    mark(el, b.reason, 'block');
    marked.add(el);
  }
  // Un-hide blocks that no longer qualify (setting switched off, navigated away).
  doc.querySelectorAll(`[${KIND_ATTR}="block"]`).forEach((el) => {
    if (!marked.has(el)) unmark(el);
  });
}

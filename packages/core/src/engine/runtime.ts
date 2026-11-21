import { applyDom, clearMarks, createGuardState, ENGINE_CSS } from './dom';
import type { ActiveSettings } from './settings';
import type { BaseRules, Features, PlatformAdapter, RouteDecision } from './types';

const STYLE_ID = 'sd-style';

export interface DetoxController<R extends BaseRules = BaseRules> {
  /** Apply new settings for this platform (master switch already folded in). */
  update(settings: ActiveSettings): void;
  /** Swap in new (already accepted) rules, e.g. after a remote update. */
  setRules(rules: R): void;
  stop(): void;
}

/**
 * Starts the detox engine for one platform on the current page.
 * Uses only standard DOM APIs, so the same bundle runs in a browser extension, an Android
 * WebView or an iOS WKWebView user script.
 */
export function startDetox<R extends BaseRules>(
  win: Window,
  adapter: PlatformAdapter<R>,
  initial: ActiveSettings,
  initialRules: R = adapter.bundledRules,
): DetoxController<R> {
  const doc = win.document;
  let settings = initial;
  let rules = initialRules;
  let guard = createGuardState();
  let guardPage = '';
  let scheduled = false;
  let lastHref = '';
  let stopped = false;

  function ensureStyle() {
    if (doc.getElementById(STYLE_ID)) return;
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = ENGINE_CSS + (adapter.css ?? '');
    (doc.head || doc.documentElement).appendChild(style);
  }

  const featuresOf = (s: ActiveSettings): Features | null => (s.enabled ? s.features : null);

  /** Returns true if we navigated away (no point touching the DOM then). */
  function checkRoute(prev?: ActiveSettings): boolean {
    const href = win.location.href;
    if (href === lastHref) return false;
    lastHref = href;
    let url: URL;
    try {
      url = new URL(href);
    } catch {
      return false;
    }
    let d: RouteDecision | null = null;
    if (prev) d = adapter.decideRouteOnChange?.(url, featuresOf(prev), featuresOf(settings), rules) ?? null;
    if (!d && settings.enabled) d = adapter.decideRoute(url, settings.features, rules);
    if (d?.action === 'redirect') {
      const current = win.location.pathname + win.location.search;
      if (d.to !== current) {
        win.location.replace(d.to);
        return true;
      }
    }
    return false;
  }

  function pass() {
    scheduled = false;
    if (stopped) return;
    ensureStyle();
    if (checkRoute()) return;
    // Guards measure one page at a time (e.g. a following-only feed vs an algorithmic feed).
    const page = win.location.pathname + win.location.search;
    if (page !== guardPage) {
      guardPage = page;
      guard = createGuardState();
    }
    applyDom(doc, adapter, settings, rules, { pathname: win.location.pathname, search: win.location.search }, guard);
  }

  function schedule() {
    if (scheduled || stopped) return;
    scheduled = true;
    // rAF batches bursts of mutations; the timeout covers tabs where rAF is paused.
    const raf = win.requestAnimationFrame?.bind(win);
    let done = false;
    const run = () => {
      if (done) return;
      done = true;
      pass();
    };
    if (raf) raf(run);
    win.setTimeout(run, 120);
  }

  const MO = (win as Window & typeof globalThis).MutationObserver;
  const observer = new MO(schedule);
  observer.observe(doc.documentElement, { childList: true, subtree: true });
  // Single-page apps don't always mutate the DOM immediately on navigation; poll the URL cheaply.
  const urlTimer = win.setInterval(() => {
    if (win.location.href !== lastHref) schedule();
  }, 400);
  win.addEventListener('popstate', schedule);

  pass();

  return {
    update(next) {
      const prev = settings;
      settings = next;
      lastHref = ''; // re-evaluate the route under the new settings
      clearMarks(doc);
      ensureStyle();
      if (checkRoute(prev)) return;
      pass();
    },
    setRules(next) {
      rules = next;
      guard = createGuardState();
      clearMarks(doc);
      pass();
    },
    stop() {
      stopped = true;
      observer.disconnect();
      win.clearInterval(urlTimer);
      win.removeEventListener('popstate', schedule);
      clearMarks(doc);
      doc.getElementById(STYLE_ID)?.remove();
    },
  };
}

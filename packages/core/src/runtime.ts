import { applyDom, BASE_CSS, clearMarks, createGuardState } from './dom';
import { BUNDLED_RULES, type Rules } from './rules';
import { decideRoute, decideRouteOnChange } from './routes';
import { normalizeSettings, type DetoxSettings } from './settings';

const STYLE_ID = 'sd-style';

export interface DetoxController {
  update(settings: Partial<DetoxSettings>): void;
  /** Swap in new (already accepted) rules, e.g. after a remote update. */
  setRules(rules: Rules): void;
  stop(): void;
}

/**
 * Starts the detox engine on an instagram.com page.
 * Uses only standard DOM APIs, so the same bundle can run in a browser extension,
 * an Android WebView or an iOS WKWebView user script.
 */
export function startDetox(
  win: Window,
  initial: Partial<DetoxSettings> = {},
  initialRules: Rules = BUNDLED_RULES,
): DetoxController {
  const doc = win.document;
  let settings = normalizeSettings(initial);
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
    style.textContent = BASE_CSS;
    (doc.head || doc.documentElement).appendChild(style);
  }

  /** Returns true if we navigated away (no point touching the DOM then). */
  function checkRoute(prev?: DetoxSettings): boolean {
    const href = win.location.href;
    if (href === lastHref) return false;
    lastHref = href;
    const d = prev ? decideRouteOnChange(href, prev, settings, rules) : decideRoute(href, settings, rules);
    if (d.action === 'redirect') {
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
    // Guards measure one page at a time (Following feed vs algorithmic feed behave differently).
    const page = win.location.pathname + win.location.search;
    if (page !== guardPage) {
      guardPage = page;
      guard = createGuardState();
    }
    applyDom(doc, settings, rules, { pathname: win.location.pathname, search: win.location.search }, guard);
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
  // SPA navigations don't always mutate the DOM immediately; poll the URL cheaply.
  const urlTimer = win.setInterval(() => {
    if (win.location.href !== lastHref) schedule();
  }, 400);
  win.addEventListener('popstate', schedule);

  pass();

  return {
    update(next) {
      const prev = settings;
      settings = normalizeSettings({ ...settings, ...next });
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

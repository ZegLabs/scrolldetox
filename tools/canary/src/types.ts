import type { Page, Worker } from 'playwright';

/**
 * pass / fail (broken: may trigger automated repair) / inconclusive (couldn't judge) /
 * warn (works, but worse than the platform alone; needs a human, never automated repair).
 */
export type Status = 'pass' | 'fail' | 'inconclusive' | 'warn';

export interface Check {
  name: string;
  status: Status;
  detail: string;
}

export interface ScenarioResult {
  scenario: string;
  checks: Check[];
  metrics: Record<string, unknown>;
}

/** What a scenario gets: the page, and helpers already bound to its platform. */
export interface ScenarioContext {
  page: Page;
  worker: Worker;
  /** Open a path on the platform's site. */
  open(path: string, settleMs?: number): Promise<void>;
  /** Set this platform's feature overrides (others use defaults). */
  settings(features?: Record<string, boolean>): Promise<void>;
  /** Switch ScrollDetox off entirely (for baseline measurements of the platform alone). */
  disable(): Promise<void>;
  /** Simulate a published rules download for this platform, or clear it (null). */
  remoteRules(rules: object | null): Promise<void>;
  /** This platform's rules file from the working tree. */
  rules: Record<string, unknown> & { version: number };
}

export type Scenario = (ctx: ScenarioContext) => Promise<ScenarioResult>;

/** A platform's live checks. Lives in src/platforms/<id>/ next to nothing else. */
export interface CanaryPlatform {
  /** Same id as the platform module (packages/platforms/<id>). */
  id: string;
  name: string;
  origin: string;
  loginPath: string;
  /** A page where the extension runs but no feed is filtered (used by the generic checks). */
  quietPath: string;
  /** Logged in / logged out (or a verification wall), judged from the page. */
  loginState(page: Page): Promise<'in' | 'out'>;
  scenarios: Record<string, Scenario>;
  /** Pages to snapshot as anonymized fixtures after a clean pass. */
  fixtures: { name: string; path: string; settings: Record<string, boolean> }[];
  /** Texts the anonymizer may keep (labels the platform module reads). */
  keepTexts(rules: Record<string, unknown>): string[];
  /** aria-label prefixes to keep in shape (names stripped). */
  ariaPrefixes(rules: Record<string, unknown>): string[];
}

// ---- check helpers ----------------------------------------------------------------------------

export const pass = (name: string, detail = ''): Check => ({ name, status: 'pass', detail });
export const fail = (name: string, detail: string): Check => ({ name, status: 'fail', detail });
export const unsure = (name: string, detail: string): Check => ({ name, status: 'inconclusive', detail });
export const warn = (name: string, detail: string): Check => ({ name, status: 'warn', detail });
export const check = (name: string, ok: boolean, detail: string) => (ok ? pass(name, detail) : fail(name, detail));

export async function engineState(page: Page) {
  return page.evaluate(() => ({
    active: document.documentElement.hasAttribute('data-sd-active'),
    platform: document.documentElement.getAttribute('data-sd-platform'),
    rules: document.documentElement.getAttribute('data-sd-rules'),
    tripped: document.documentElement.getAttribute('data-sd-tripped'),
  }));
}

/** How many elements matching `sel` are actually visible on screen. */
export function visibleCount(page: Page, sel: string) {
  return page.evaluate((s) => {
    return Array.from(document.querySelectorAll(s)).filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden';
    }).length;
  }, sel);
}
export const count = (page: Page, sel: string) => page.evaluate((s) => document.querySelectorAll(s).length, sel);

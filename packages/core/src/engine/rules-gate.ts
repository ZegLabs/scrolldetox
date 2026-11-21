import type { BaseRules, PlatformAdapter } from './types';

/** Bump when the engine learns to read new rule fields. Rules with a higher minEngine are refused. */
export const ENGINE_VERSION = 2;

export type AcceptResult<R extends BaseRules = BaseRules> = { ok: true; rules: R } | { ok: false; reason: string };

export const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * The single gate for rules. Used by the extension for downloaded rules and by the test suite for
 * the repo's rules files, so a change that would be rejected in the field also fails CI.
 * Checks the shared envelope here, then hands the rest to the platform adapter.
 */
export function acceptRules<R extends BaseRules>(
  candidate: unknown,
  adapter: PlatformAdapter<R>,
  opts: { newerThan?: number; doc?: Document } = {},
): AcceptResult<R> {
  const fail = (reason: string): AcceptResult<R> => ({ ok: false, reason });
  if (!isObj(candidate)) return fail('not an object');
  const c = candidate;

  if (c.platform !== adapter.id) return fail(`platform is ${String(c.platform)}, expected ${adapter.id}`);
  if (!Number.isInteger(c.version) || (c.version as number) < 1) return fail('bad version');
  if (!Number.isInteger(c.minEngine) || (c.minEngine as number) < 1) return fail('bad minEngine');
  if ((c.minEngine as number) > ENGINE_VERSION) return fail(`needs engine ${c.minEngine}, have ${ENGINE_VERSION}`);
  if (opts.newerThan !== undefined && (c.version as number) <= opts.newerThan) return fail('not newer');

  if (!isObj(c.signals)) return fail('signals missing');
  for (const [k, v] of Object.entries(c.signals)) if (typeof v !== 'boolean') return fail(`signals.${k} invalid`);

  if (!isObj(c.guards)) return fail('guards missing');
  const g = c.guards;
  if (!Number.isInteger(g.minItems) || (g.minItems as number) < 3 || (g.minItems as number) > 100) {
    return fail('guards.minItems invalid');
  }
  if (!Array.isArray(g.limits) || g.limits.length > 20) return fail('guards.limits invalid');
  for (const l of g.limits as unknown[]) {
    if (!isObj(l) || typeof l.signal !== 'string' || !l.signal) return fail('guards.limits entry invalid');
    if (l.scope !== undefined && typeof l.scope !== 'string') return fail('guards.limits scope invalid');
    if (typeof l.maxRatio !== 'number' || !(l.maxRatio > 0 && l.maxRatio < 1)) return fail('guards.limits maxRatio invalid');
  }

  const reason = adapter.validateRules(c, opts.doc);
  if (reason) return fail(reason);
  return { ok: true, rules: candidate as unknown as R };
}

// ---- helpers for adapters' validateRules ---------------------------------------------------------

export function stringList(v: unknown, min: number, minLen: number): string[] | null {
  if (!Array.isArray(v) || v.length < min || v.length > 100) return null;
  for (const s of v) if (typeof s !== 'string' || s.trim().length < minLen || s.length > 80) return null;
  return v as string[];
}

/** Generic elements that a hiding selector must never match. */
const PROBE_HTML =
  '<main></main><nav></nav><section></section><header></header><div></div><span></span>' +
  '<a href="/"></a><a href="/direct/inbox/"></a><a href="/messages"></a><ul><li></li></ul><video></video><img>';

/**
 * Every selector must be a non-empty string that parses; selectors that decide what gets hidden
 * must not match plain layout elements (e.g. "*", "div", "a").
 */
export function checkSelectors(
  selectors: unknown,
  keys: readonly string[],
  hidingKeys: readonly string[],
  doc?: Document,
): string | null {
  if (!isObj(selectors)) return 'selectors missing';
  for (const k of keys) {
    const v = selectors[k];
    if (typeof v !== 'string' || !v.trim() || v.length > 500) return `selectors.${k} invalid`;
  }
  if (!doc) return null;
  const probe = doc.createElement('div');
  probe.innerHTML = PROBE_HTML;
  for (const k of keys) {
    try {
      probe.querySelector(selectors[k] as string);
    } catch {
      return `selectors.${k} does not parse`;
    }
  }
  for (const k of hidingKeys) if (probe.querySelector(selectors[k] as string)) return `selectors.${k} is too broad`;
  return null;
}

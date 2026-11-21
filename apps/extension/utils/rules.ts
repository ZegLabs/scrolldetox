import { acceptRules, BUNDLED_RULES, type Rules } from '@scrolldetox/core';

/** Where published rules live. Empty disables remote updates (used by the canary build). */
export const RULES_URL: string = import.meta.env.WXT_RULES_URL ?? '';
export const REMOTE_RULES_KEY = 'remoteRules';

/**
 * Pick the rules to run with: the remote copy if it passes the same gate the test suite uses
 * and is newer than the built-in copy, otherwise the built-in copy. Needs a Document to check
 * selectors, so it runs in the content script / popup, not the service worker.
 */
export async function activeRules(doc: Document): Promise<{ rules: Rules; source: 'remote' | 'bundled'; reason?: string }> {
  const stored = await browser.storage.local.get(REMOTE_RULES_KEY);
  const remote = stored[REMOTE_RULES_KEY];
  if (remote === undefined) return { rules: BUNDLED_RULES, source: 'bundled' };
  const res = acceptRules(remote, { newerThan: BUNDLED_RULES.version, doc });
  return res.ok ? { rules: res.rules, source: 'remote' } : { rules: BUNDLED_RULES, source: 'bundled', reason: res.reason };
}

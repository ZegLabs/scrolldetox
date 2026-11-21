import { acceptRules, type BaseRules, type PlatformAdapter } from '@scrolldetox/core';

/**
 * Where published rules live: <base><platform>.json, e.g. .../rules/v1/instagram.json.
 * Empty disables remote updates (used by the canary build).
 */
export const RULES_BASE: string = import.meta.env.WXT_RULES_BASE ?? '';
export const remoteRulesKey = (platformId: string) => `remoteRules:${platformId}`;

/**
 * Pick a platform's rules: the downloaded copy if it passes the same gate the test suite uses and
 * is newer than the built-in copy, otherwise the built-in copy. Needs a Document to check
 * selectors, so it runs in the content script / popup, not the service worker.
 */
export async function activeRules(
  adapter: PlatformAdapter,
  doc: Document,
): Promise<{ rules: BaseRules; source: 'remote' | 'bundled'; reason?: string }> {
  const key = remoteRulesKey(adapter.id);
  const remote = (await browser.storage.local.get(key))[key];
  if (remote === undefined) return { rules: adapter.bundledRules, source: 'bundled' };
  const res = acceptRules(remote, adapter, { newerThan: adapter.bundledRules.version, doc });
  return res.ok
    ? { rules: res.rules, source: 'remote' }
    : { rules: adapter.bundledRules, source: 'bundled', reason: res.reason };
}
